import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import express, { type Request, type Response } from 'express';
import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node';
import { bearer } from 'better-auth/plugins';
import {
  buildRedditComposerUrl,
  DEFAULT_SELECTOR_CONFIGS,
  isSupportedPlatform,
  PLATFORM_COMPOSER_URLS,
} from './shared/defaultSelectors';
import {
  AI_PROVIDER_PRESETS,
  defaultAiSettingsPublic,
  isAiProviderId,
  runDeepSeekAiAssist,
  testAiModelConnection,
  validateAiAssistRequest,
  validateAiSettingsInput,
  type AiProviderId,
  type AiSettingsPublic,
} from './shared/deepseekAssist';
import { decryptAiSecret, encryptAiSecret, maskAiApiKey } from './shared/aiCrypto';
import { fetchNewsFeed, validateFeedFetchRequest } from './shared/newsFeeds';
import { runFeedCurationPipeline, validateFeedCurateRequest } from './shared/feedCuration';
import {
  buildAnalyticsStats,
  generateSiteKey,
  isBotUserAgent,
  isOriginAllowedForSite,
  normalizeAnalyticsRange,
  normalizeSiteDomain,
  parseUserAgent,
  resolveGeoFromRequest,
  sanitizeReferrerHost,
  sanitizeSiteName,
  validateBeaconPayload,
  type AnalyticsEventRow,
  type AnalyticsSite,
} from './shared/analytics';
import {
  DEFAULT_PAYMENT_CACHE_TTL_MINUTES,
  computeNextAutoRefreshAt,
  extractCreemWebhookSubscription,
  fetchCreemMetricsSnapshot,
  fetchStripeMetricsSnapshot,
  isPaymentSnapshotStale,
  normalizeCacheTtlMinutes,
  sanitizePaymentId,
  validatePaymentConnectionInput,
  verifyCreemWebhookSignature,
  type PaymentConnectionPublic,
  type PaymentMetricsSnapshot,
  type PaymentMode,
  type PaymentProvider,
  type PaymentSettingsPublic,
  type StoredSubscriptionRecord,
} from './shared/payments';
import {
  REDDIT_SEARCH_PROVIDERS,
  REDDIT_SOFT_DAILY_LIMIT,
  REDDIT_SOFT_SUBREDDIT_LIMIT,
  analyzeRedditThreadWithAi,
  buildCampaignSearchQueries,
  buildRedditDmUrl,
  currentUsageMonth,
  draftRedditReplyWithAi,
  isRedditSearchProvider,
  normalizeRedditHandle,
  normalizeSubredditName,
  runExaRedditSearch,
  runTavilyRedditSearch,
  sanitizeRedditId,
  sanitizeRedditThreadUrl,
  sanitizeSafeHttpUrl,
  scoreRedditMetadataWithAi,
  testRedditSearchApiKey,
  validateCampaignInput,
  validateThreadSnapshotInput,
  type RedditCampaign,
  type RedditCommentItem,
  type RedditLead,
  type RedditLeadStatus,
  type RedditOpportunity,
  type RedditOpportunityStatus,
  type RedditPacingStats,
  type RedditPromoPolicy,
  type RedditReplyDraft,
  type RedditReplySurface,
  type RedditReplyTone,
  type RedditSearchKeyPublic,
  type RedditSearchProvider,
  type RedditSearchProviderDiagnostic,
  type RedditSubredditConfig,
} from './shared/redditCampaigns';
import { buildZipBuffer, type ZipEntry } from './shared/zip';
import { fetchGithubStats } from './shared/githubStats';
import {
  ADMIN_STACK_INFO,
  ALLOWED_MEDIA_MIME_TYPES,
  DEMO_EMAIL,
  DEMO_NAME,
  MAX_MEDIA_BYTES,
  getMediaTypeFromMime,
  isBlockedSignupPath,
  isDemoEnabled,
  isSignupDisabled,
  mapMediaRow,
  normalizeRole,
  parseAdminEmails,
  parseExternalVideoUrl,
  parseMediaMime,
  sanitizeFilename,
  sanitizeVideoTitle,
  userWorkspaceId,
  validateAndSanitizeWorkspaceState,
  validateAvatarImage,
  type UserRole,
} from './shared/serverCommon';

function readCliArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefix = `${flag}=`;
  const eqArg = process.argv.find((a) => a.startsWith(prefix));
  return eqArg ? eqArg.slice(prefix.length) : undefined;
}
const cliPort = Number(readCliArg('--port'));
const PORT = Number.isInteger(cliPort) && cliPort > 0 ? cliPort : Number(process.env.PORT || 3000);
const HOST = readCliArg('--host') || '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';
const APP_URL = process.env.APP_URL?.trim();
const IS_HTTPS = Boolean(APP_URL && APP_URL.startsWith('https://'));
const ENV_DEMO_LOGIN_DEFAULT = isDemoEnabled(process.env.DEMO_LOGIN_ENABLED, true);
const ENV_SIGNUP_ENABLED_DEFAULT = !isSignupDisabled(process.env.DISABLE_SIGNUP);
const ADMIN_EMAILS = parseAdminEmails(process.env.ADMIN_EMAILS);

// Initialize SQLite database via Node 22 built-in node:sqlite (zero native compilation).
const dataDir = path.resolve(process.cwd(), 'data');
const mediaDir = path.resolve(dataDir, 'media');
fs.mkdirSync(mediaDir, { recursive: true });

// Read signing secret from environment; persist a local random secret in data/ for preview so restarts keep sessions valid.
const authSecret = (() => {
  const fromEnv = process.env.BETTER_AUTH_SECRET?.trim();
  if (fromEnv) return fromEnv;
  const secretPath = path.resolve(dataDir, '.auth-secret');
  try {
    const existing = fs.readFileSync(secretPath, 'utf8').trim();
    if (existing.length >= 32) return existing;
  } catch {
    // create below
  }
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    fs.writeFileSync(secretPath, generated, { mode: 0o600 });
  } catch {
    // fall back to in-memory secret if disk is read-only
  }
  return generated;
})();

const dbPath = path.resolve(dataDir, 'postrouter.sqlite');
const sqlite = new DatabaseSync(dbPath);
sqlite.exec('PRAGMA foreign_keys = ON;');

function resolveSafeMediaPath(objectKey: string): string | null {
  const candidate = path.resolve(mediaDir, objectKey);
  if (!candidate.startsWith(mediaDir + path.sep)) return null;
  return candidate;
}

let localMediaSchemaReady = false;
const knownLocalWorkspaceIds = new Set<string>();
const MAX_KNOWN_WORKSPACES_CACHE = 2000;

function ensureLocalMediaSchemaAndWorkspace(user: { id: string; name: string; role: UserRole }): string {
  if (!localMediaSchemaReady) {
    sqlite.exec(`
      CREATE TABLE IF NOT EXISTS workspaces (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        owner_name TEXT NOT NULL DEFAULT '',
        owner_role TEXT NOT NULL DEFAULT 'Marketing Manager',
        timezone TEXT NOT NULL DEFAULT 'UTC',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      CREATE TABLE IF NOT EXISTS media_assets (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        storage_provider TEXT NOT NULL DEFAULT 'r2' CHECK (storage_provider IN ('r2', 'oss', 'cos')),
        object_key TEXT NOT NULL UNIQUE,
        original_filename TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        media_type TEXT NOT NULL CHECK (media_type IN ('image', 'video', 'document')),
        byte_size INTEGER NOT NULL,
        width INTEGER,
        height INTEGER,
        duration_sec REAL,
        sha256 TEXT,
        external_provider TEXT CHECK (external_provider IS NULL OR external_provider IN ('youtube', 'bilibili')),
        external_url TEXT,
        deleted_at TEXT,
        storage_deleted_at TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
    `);
    const cols = sqlite.prepare('PRAGMA table_info("media_assets")').all() as Array<{ name: string }>;
    const colNames = new Set(cols.map((c) => c.name));
    if (!colNames.has('external_provider')) {
      sqlite.exec('ALTER TABLE media_assets ADD COLUMN external_provider TEXT;');
    }
    if (!colNames.has('external_url')) {
      sqlite.exec('ALTER TABLE media_assets ADD COLUMN external_url TEXT;');
    }
    sqlite.exec(`
      CREATE TABLE IF NOT EXISTS workspace_snapshots (
        workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
        state_json TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      CREATE TABLE IF NOT EXISTS handoff_sessions (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        variant_id TEXT NOT NULL,
        post_id TEXT,
        platform TEXT,
        token_hash TEXT NOT NULL UNIQUE,
        payload_json TEXT NOT NULL DEFAULT '{}',
        media_token_hash TEXT UNIQUE,
        media_expires_at TEXT,
        last_event_type TEXT,
        last_event_note TEXT,
        last_event_at TEXT,
        expires_at TEXT NOT NULL,
        consumed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      CREATE TABLE IF NOT EXISTS handoff_events (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        handoff_id TEXT NOT NULL,
        variant_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        meta_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      CREATE TABLE IF NOT EXISTS workspace_ai_settings (
        workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
        provider TEXT NOT NULL DEFAULT 'deepseek' CHECK (provider IN ('deepseek', 'openai', 'claude', 'gemini', 'custom')),
        base_url TEXT NOT NULL DEFAULT 'https://api.deepseek.com/chat/completions',
        model TEXT NOT NULL DEFAULT 'deepseek-flash',
        api_key_encrypted TEXT,
        api_key_hint TEXT,
        updated_by TEXT,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      CREATE INDEX IF NOT EXISTS idx_media_assets_ws_deleted_created
        ON media_assets(workspace_id, deleted_at, created_at);
      CREATE INDEX IF NOT EXISTS idx_handoff_sessions_ws_consumed_expires
        ON handoff_sessions(workspace_id, consumed_at, expires_at);
      CREATE INDEX IF NOT EXISTS idx_handoff_events_handoff_id
        ON handoff_events(handoff_id);
      CREATE TABLE IF NOT EXISTS analytics_sites (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        domain TEXT NOT NULL,
        site_key TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      CREATE INDEX IF NOT EXISTS idx_analytics_sites_workspace
        ON analytics_sites(workspace_id, created_at DESC);
      CREATE TABLE IF NOT EXISTS analytics_events (
        id TEXT PRIMARY KEY,
        site_id TEXT NOT NULL REFERENCES analytics_sites(id) ON DELETE CASCADE,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        session_id TEXT NOT NULL,
        path TEXT NOT NULL,
        referrer_host TEXT NOT NULL DEFAULT '',
        country TEXT NOT NULL DEFAULT 'XX',
        region TEXT NOT NULL DEFAULT '',
        city TEXT NOT NULL DEFAULT '',
        device_type TEXT NOT NULL DEFAULT 'desktop' CHECK (device_type IN ('desktop', 'mobile', 'tablet')),
        browser TEXT NOT NULL DEFAULT 'Other',
        os TEXT NOT NULL DEFAULT 'Other',
        duration_sec INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      CREATE INDEX IF NOT EXISTS idx_analytics_events_site_created
        ON analytics_events(site_id, created_at DESC);
      CREATE TABLE IF NOT EXISTS workspace_payment_settings (
        workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
        cache_ttl_minutes INTEGER NOT NULL DEFAULT 120 CHECK (cache_ttl_minutes >= 0 AND cache_ttl_minutes <= 1440),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      CREATE TABLE IF NOT EXISTS payment_connections (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        project_id TEXT,
        site_id TEXT REFERENCES analytics_sites(id) ON DELETE SET NULL,
        provider TEXT NOT NULL CHECK (provider IN ('stripe', 'creem')),
        mode TEXT NOT NULL DEFAULT 'live' CHECK (mode IN ('live', 'test')),
        label TEXT NOT NULL DEFAULT '',
        product_filter TEXT NOT NULL DEFAULT '',
        api_key_encrypted TEXT,
        api_key_hint TEXT,
        webhook_secret_encrypted TEXT,
        webhook_secret_hint TEXT,
        snapshot_json TEXT,
        last_synced_at TEXT,
        last_error TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      CREATE INDEX IF NOT EXISTS idx_payment_connections_workspace
        ON payment_connections(workspace_id, created_at DESC);
      CREATE TABLE IF NOT EXISTS payment_webhook_subscriptions (
        id TEXT PRIMARY KEY,
        connection_id TEXT NOT NULL REFERENCES payment_connections(id) ON DELETE CASCADE,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        provider TEXT NOT NULL CHECK (provider IN ('stripe', 'creem')),
        external_sub_id TEXT NOT NULL,
        product_id TEXT NOT NULL DEFAULT '',
        product_name TEXT NOT NULL DEFAULT '',
        customer_email TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active',
        amount_cents INTEGER NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'USD',
        interval_unit TEXT NOT NULL DEFAULT 'month',
        interval_count INTEGER NOT NULL DEFAULT 1,
        current_period_end TEXT,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        UNIQUE (connection_id, external_sub_id)
      );
      CREATE INDEX IF NOT EXISTS idx_payment_webhook_subs_conn
        ON payment_webhook_subscriptions(connection_id, status);
      CREATE TABLE IF NOT EXISTS reddit_search_keys (
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        provider TEXT NOT NULL CHECK (provider IN ('tavily', 'exa')),
        api_key_encrypted TEXT,
        api_key_hint TEXT,
        monthly_searches_used INTEGER NOT NULL DEFAULT 0,
        usage_month TEXT NOT NULL DEFAULT '',
        last_tested_at TEXT,
        last_error TEXT,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        PRIMARY KEY (workspace_id, provider)
      );
      CREATE TABLE IF NOT EXISTS reddit_campaigns (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        project_id TEXT,
        name TEXT NOT NULL,
        product_summary TEXT NOT NULL DEFAULT '',
        product_url TEXT NOT NULL DEFAULT '',
        target_audience TEXT NOT NULL DEFAULT '',
        keywords_json TEXT NOT NULL DEFAULT '[]',
        competitors_json TEXT NOT NULL DEFAULT '[]',
        subreddits_json TEXT NOT NULL DEFAULT '[]',
        time_range TEXT NOT NULL DEFAULT 'month' CHECK (time_range IN ('day', 'week', 'month', 'year')),
        min_meta_score INTEGER NOT NULL DEFAULT 60 CHECK (min_meta_score >= 0 AND min_meta_score <= 100),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      CREATE INDEX IF NOT EXISTS idx_reddit_campaigns_workspace
        ON reddit_campaigns(workspace_id, created_at DESC);
      CREATE TABLE IF NOT EXISTS reddit_opportunities (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        campaign_id TEXT REFERENCES reddit_campaigns(id) ON DELETE SET NULL,
        canonical_post_id TEXT NOT NULL,
        url TEXT NOT NULL,
        subreddit TEXT NOT NULL,
        promo_policy TEXT NOT NULL DEFAULT 'unknown' CHECK (promo_policy IN ('promo_friendly', 'moderate', 'strict', 'unknown')),
        source_engine TEXT NOT NULL CHECK (source_engine IN ('tavily', 'exa', 'google', 'manual')),
        discovery_source TEXT NOT NULL DEFAULT '',
        hit_type TEXT NOT NULL DEFAULT 'thread' CHECK (hit_type IN ('thread', 'comment')),
        target_comment_id TEXT,
        title TEXT NOT NULL,
        snippet TEXT NOT NULL DEFAULT '',
        author_handle TEXT NOT NULL DEFAULT '',
        published_at TEXT,
        meta_score INTEGER,
        meta_verdict TEXT CHECK (meta_verdict IS NULL OR meta_verdict IN ('keep', 'skip')),
        meta_reason TEXT NOT NULL DEFAULT '',
        intent_tags_json TEXT NOT NULL DEFAULT '[]',
        deep_fetched_at TEXT,
        deep_body TEXT NOT NULL DEFAULT '',
        deep_score INTEGER,
        deep_verdict TEXT CHECK (deep_verdict IS NULL OR deep_verdict IN ('keep', 'skip')),
        deep_summary TEXT NOT NULL DEFAULT '',
        promo_warning TEXT NOT NULL DEFAULT '',
        recommended_angle TEXT NOT NULL DEFAULT '',
        subreddit_rules TEXT NOT NULL DEFAULT '',
        upvotes INTEGER,
        comment_count INTEGER,
        is_locked INTEGER NOT NULL DEFAULT 0 CHECK (is_locked IN (0, 1)),
        is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
        status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'shortlisted', 'deep_read', 'drafted', 'filled', 'published', 'skipped')),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        UNIQUE (workspace_id, canonical_post_id)
      );
      CREATE INDEX IF NOT EXISTS idx_reddit_opps_workspace
        ON reddit_opportunities(workspace_id, status, updated_at DESC);
      CREATE TABLE IF NOT EXISTS reddit_comments (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        opportunity_id TEXT NOT NULL REFERENCES reddit_opportunities(id) ON DELETE CASCADE,
        comment_id TEXT NOT NULL,
        author_handle TEXT NOT NULL DEFAULT '',
        body TEXT NOT NULL,
        score INTEGER,
        permalink TEXT NOT NULL DEFAULT '',
        intent_score INTEGER,
        intent_reason TEXT NOT NULL DEFAULT '',
        is_highlighted INTEGER NOT NULL DEFAULT 0 CHECK (is_highlighted IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        UNIQUE (opportunity_id, comment_id)
      );
      CREATE INDEX IF NOT EXISTS idx_reddit_comments_opp
        ON reddit_comments(opportunity_id, is_highlighted DESC);
      CREATE TABLE IF NOT EXISTS reddit_leads (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        author_handle TEXT NOT NULL,
        seen_count INTEGER NOT NULL DEFAULT 1,
        top_intent_score INTEGER,
        pain_summary TEXT NOT NULL DEFAULT '',
        last_opportunity_id TEXT REFERENCES reddit_opportunities(id) ON DELETE SET NULL,
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'discovered' CHECK (status IN ('discovered', 'queued', 'contacted', 'replied', 'ignored')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        UNIQUE (workspace_id, author_handle)
      );
      CREATE INDEX IF NOT EXISTS idx_reddit_leads_workspace
        ON reddit_leads(workspace_id, top_intent_score DESC);
      CREATE TABLE IF NOT EXISTS reddit_reply_drafts (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        opportunity_id TEXT REFERENCES reddit_opportunities(id) ON DELETE SET NULL,
        comment_id TEXT,
        lead_handle TEXT NOT NULL DEFAULT '',
        surface TEXT NOT NULL DEFAULT 'comment' CHECK (surface IN ('comment', 'dm')),
        tone TEXT NOT NULL DEFAULT 'helpful_peer' CHECK (tone IN ('helpful_peer', 'transparent_founder', 'technical_answer')),
        body TEXT NOT NULL,
        target_url TEXT NOT NULL DEFAULT '',
        subreddit TEXT NOT NULL DEFAULT '',
        filled_at TEXT,
        published_at TEXT,
        published_url TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      CREATE INDEX IF NOT EXISTS idx_reddit_drafts_workspace
        ON reddit_reply_drafts(workspace_id, updated_at DESC);
    `);
    try {
      sqlite.exec("ALTER TABLE reddit_opportunities ADD COLUMN discovery_source TEXT NOT NULL DEFAULT ''");
    } catch {
      // column already exists
    }
    const aiTableRow = sqlite
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'workspace_ai_settings'")
      .get() as { sql?: string | null } | undefined;
    if (aiTableRow?.sql && !aiTableRow.sql.includes("'claude'")) {
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS workspace_ai_settings_v2 (
          workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
          provider TEXT NOT NULL DEFAULT 'deepseek' CHECK (provider IN ('deepseek', 'openai', 'claude', 'gemini', 'custom')),
          base_url TEXT NOT NULL DEFAULT 'https://api.deepseek.com/chat/completions',
          model TEXT NOT NULL DEFAULT 'deepseek-flash',
          api_key_encrypted TEXT,
          api_key_hint TEXT,
          updated_by TEXT,
          updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );
        INSERT OR IGNORE INTO workspace_ai_settings_v2
          (workspace_id, provider, base_url, model, api_key_encrypted, api_key_hint, updated_by, updated_at)
        SELECT workspace_id, provider, base_url, model, api_key_encrypted, api_key_hint, updated_by, updated_at
        FROM workspace_ai_settings;
        DROP TABLE workspace_ai_settings;
        ALTER TABLE workspace_ai_settings_v2 RENAME TO workspace_ai_settings;
      `);
    }
    localMediaSchemaReady = true;
  }
  const wsId = userWorkspaceId(user.id);
  if (!knownLocalWorkspaceIds.has(wsId)) {
    sqlite
      .prepare(
        'INSERT OR IGNORE INTO workspaces (id, name, owner_name, owner_role, timezone) VALUES (?, ?, ?, ?, ?)'
      )
      .run(wsId, '', user.name, user.role === 'admin' ? 'Admin' : 'Member', 'UTC');
    if (knownLocalWorkspaceIds.size >= MAX_KNOWN_WORKSPACES_CACHE) {
      knownLocalWorkspaceIds.clear();
    }
    knownLocalWorkspaceIds.add(wsId);
  }
  return wsId;
}

const baseTrustedOrigins = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  ...(APP_URL ? [APP_URL.replace(/\/+$/, '')] : []),
];

function isSameHostOrigin(originHeader: string | undefined, hostHeader: string | undefined): boolean {
  if (!originHeader || !hostHeader) return false;
  try {
    const originUrl = new URL(originHeader);
    return originUrl.host === hostHeader;
  } catch {
    return false;
  }
}

export const auth = betterAuth({
  database: sqlite,
  secret: authSecret,
  user: {
    additionalFields: {
      role: {
        type: 'string',
        required: false,
        defaultValue: 'user',
        input: false,
      },
    },
  },
  baseURL: {
    allowedHosts: [
      'localhost:3000',
      '127.0.0.1:3000',
      ...(APP_URL ? [new URL(APP_URL).host] : []),
      '*.run.app',
    ],
    protocol: IS_HTTPS ? 'https' : 'auto',
    fallback: APP_URL || `http://localhost:${PORT}`,
  },
  trustedOrigins: (request) => {
    const origins = new Set(baseTrustedOrigins);
    if (request) {
      const origin = request.headers.get('origin');
      const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
      if (origin && host && isSameHostOrigin(origin, host)) {
        origins.add(origin);
      }
    }
    return Array.from(origins);
  },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  plugins: [bearer()],
  advanced: {
    cookiePrefix: 'postrouter',
    useSecureCookies: IS_HTTPS,
    defaultCookieAttributes:
      IS_HTTPS && Boolean(APP_URL && new URL(APP_URL).hostname.toLowerCase().endsWith('.run.app'))
        ? {
            httpOnly: true,
            secure: true,
            sameSite: 'none',
            partitioned: true,
          }
        : {
            httpOnly: true,
            secure: IS_HTTPS,
            sameSite: 'lax',
          },
  },
});

function resolveAndSyncUserRole(userId: string, email: string, currentRole?: unknown): UserRole {
  const emailLower = email.toLowerCase();
  if (ADMIN_EMAILS.has(emailLower) && currentRole !== 'admin') {
    sqlite
      .prepare('UPDATE "user" SET "role" = ?, "updatedAt" = ? WHERE "id" = ?')
      .run('admin', new Date().toISOString(), userId);
    return 'admin';
  }
  const row = sqlite
    .prepare('SELECT "role" FROM "user" WHERE "id" = ?')
    .get(userId) as { role?: string } | undefined;
  return normalizeRole(row?.role ?? currentRole);
}

// Ephemeral random password for the sandbox demo user; never hardcoded or exposed to clients.
let demoInternalPassword = crypto.randomBytes(24).toString('base64url');

let appSettingsTableReady = false;
function ensureAppSettingsTable(): void {
  if (appSettingsTableReady) return;
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_by TEXT,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);
  appSettingsTableReady = true;
}

interface BooleanSettingState {
  enabled: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
}

function getBooleanAppSetting(key: string, defaultValue: boolean): BooleanSettingState {
  ensureAppSettingsTable();
  const row = sqlite
    .prepare('SELECT value_json, updated_by, updated_at FROM app_settings WHERE key = ?')
    .get(key) as
    | { value_json: string; updated_by: string | null; updated_at: string | null }
    | undefined;
  if (!row) {
    return {
      enabled: defaultValue,
      updatedBy: null,
      updatedAt: null,
    };
  }
  try {
    const parsed = JSON.parse(row.value_json) as { enabled?: unknown };
    if (typeof parsed.enabled === 'boolean') {
      return {
        enabled: parsed.enabled,
        updatedBy: row.updated_by ?? null,
        updatedAt: row.updated_at ?? null,
      };
    }
  } catch {
    // ignore malformed row and fall back to env default
  }
  return {
    enabled: defaultValue,
    updatedBy: null,
    updatedAt: null,
  };
}

function setBooleanAppSetting(
  key: string,
  enabled: boolean,
  updatedBy: string
): BooleanSettingState {
  ensureAppSettingsTable();
  const now = new Date().toISOString();
  sqlite
    .prepare(
      `INSERT INTO app_settings (key, value_json, updated_by, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value_json = excluded.value_json,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`
    )
    .run(key, JSON.stringify({ enabled }), updatedBy, now);
  return {
    enabled,
    updatedBy,
    updatedAt: now,
  };
}

function getDemoAccessState(): BooleanSettingState {
  return getBooleanAppSetting('demo_login_enabled', ENV_DEMO_LOGIN_DEFAULT);
}

function getSignupAccessState(): BooleanSettingState {
  return getBooleanAppSetting('signup_enabled', ENV_SIGNUP_ENABLED_DEFAULT);
}

function setSignupAccessEnabled(enabled: boolean, updatedBy: string): BooleanSettingState {
  return setBooleanAppSetting('signup_enabled', enabled, updatedBy);
}

async function ensureDemoUserProvisioned(): Promise<void> {
  const existing = sqlite
    .prepare('SELECT id, email, role FROM "user" WHERE email = ?')
    .get(DEMO_EMAIL) as { id: string; email: string; role?: string } | undefined;

  if (!existing) {
    const created = await auth.api.signUpEmail({
      body: {
        email: DEMO_EMAIL,
        password: demoInternalPassword,
        name: DEMO_NAME,
      },
    });
    resolveAndSyncUserRole(created.user.id, created.user.email, 'user');
  } else {
    // Rotate demo credential hash on boot/enable to match ephemeral in-memory secret.
    const ctx = await auth.$context;
    const hashed = await ctx.password.hash(demoInternalPassword);
    await ctx.internalAdapter.updatePassword(existing.id, hashed);
    resolveAndSyncUserRole(existing.id, existing.email, existing.role);
  }
}

async function setDemoAccessEnabled(
  enabled: boolean,
  updatedBy: string
): Promise<BooleanSettingState> {
  const next = setBooleanAppSetting('demo_login_enabled', enabled, updatedBy);

  if (enabled) {
    await ensureDemoUserProvisioned();
  } else {
    sqlite
      .prepare('DELETE FROM "session" WHERE "userId" IN (SELECT "id" FROM "user" WHERE LOWER("email") = ?)')
      .run(DEMO_EMAIL);
  }

  return next;
}

async function ensureAuthReady(): Promise<void> {
  const { runMigrations } = await getMigrations(auth.options);
  await runMigrations();

  // Ensure pre-existing SQLite databases also receive the role column cleanly.
  const cols = sqlite.prepare('PRAGMA table_info("user")').all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === 'role')) {
    sqlite.exec('ALTER TABLE "user" ADD COLUMN "role" TEXT NOT NULL DEFAULT \'user\';');
  }

  for (const adminEmail of ADMIN_EMAILS) {
    sqlite
      .prepare('UPDATE "user" SET "role" = ?, "updatedAt" = ? WHERE LOWER("email") = ?')
      .run('admin', new Date().toISOString(), adminEmail);
  }

  ensureAppSettingsTable();
  if (!getDemoAccessState().enabled) return;

  await ensureDemoUserProvisioned();
}

function appendSetCookies(res: Response, headers: Headers): void {
  const maybeGetSetCookie = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof maybeGetSetCookie.getSetCookie === 'function') {
    const cookies = maybeGetSetCookie.getSetCookie();
    if (cookies.length > 0) {
      res.setHeader('Set-Cookie', cookies);
      return;
    }
  }
  const single = headers.get('set-cookie');
  if (single) {
    res.setHeader('Set-Cookie', single);
  }
}

function verifyMutationOrigin(req: Request): boolean {
  const customHeader = req.get('x-requested-with');
  if (customHeader === 'PostRouter') return true;
  const origin = req.get('origin');
  const host = req.get('x-forwarded-host') || req.get('host');
  return isSameHostOrigin(origin, host);
}

interface AuthedContext {
  user: {
    id: string;
    name: string;
    email: string;
    image: string | null;
    role: UserRole;
    emailVerified: boolean;
  };
  sessionId: string;
  expiresAt: Date;
}

async function getAuthedContext(req: Request): Promise<AuthedContext | null> {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });
    if (!session) return null;
    if (!getDemoAccessState().enabled && session.user.email.toLowerCase() === DEMO_EMAIL) {
      return null;
    }
    const role = resolveAndSyncUserRole(
      session.user.id,
      session.user.email,
      (session.user as { role?: unknown }).role
    );
    const row = sqlite
      .prepare('SELECT "id", "name", "email", "image", "emailVerified" FROM "user" WHERE "id" = ?')
      .get(session.user.id) as {
      id: string;
      name: string;
      email: string;
      image: string | null;
      emailVerified: number;
    } | undefined;
    if (!row) return null;
    return {
      user: {
        id: row.id,
        name: row.name,
        email: row.email,
        image: row.image ?? null,
        role,
        emailVerified: Boolean(row.emailVerified),
      },
      sessionId: session.session.id,
      expiresAt: session.session.expiresAt,
    };
  } catch {
    return null;
  }
}

async function startServer(): Promise<void> {
  let authReady = false;
  const authReadyPromise = ensureAuthReady()
    .then(() => {
      authReady = true;
    })
    .catch((err) => {
      console.error('Failed to initialize auth database:', err);
      process.exit(1);
    });

  const app = express();
  app.set('trust proxy', 1);

  // Single early health check so startup probes succeed immediately during auth migrations.
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      app: 'PostRouter',
      runtime: 'node-express',
      auth: 'better-auth',
      initializing: !authReady,
      ...(authReady
        ? {
            demoLoginEnabled: getDemoAccessState().enabled,
            signupEnabled: getSignupAccessState().enabled,
          }
        : {}),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api', (req, res, next) => {
    if (req.path === '/health') {
      next();
      return;
    }
    authReadyPromise.then(() => next(), next);
  });

  // Public auth status endpoint for login page UI (never reveals secrets or credentials)
  app.get('/api/auth/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const demoEnabled = getDemoAccessState().enabled;
    res.json({
      provider: 'better-auth',
      demoLoginEnabled: demoEnabled,
      signupEnabled: getSignupAccessState().enabled,
      demoEmail: demoEnabled ? DEMO_EMAIL : null,
      demoName: demoEnabled ? DEMO_NAME : null,
    });
  });

  // One-click demo sign-in backed by a real Better Auth database session.
  app.post('/api/auth/demo', async (req, res) => {
    if (!getDemoAccessState().enabled) {
      res.status(403).json({ error: 'Demo login is disabled by an administrator.' });
      return;
    }
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    try {
      const result = await auth.api.signInEmail({
        body: {
          email: DEMO_EMAIL,
          password: demoInternalPassword,
        },
        returnHeaders: true,
      });

      const role = resolveAndSyncUserRole(
        result.response.user.id,
        result.response.user.email,
        (result.response.user as { role?: unknown }).role
      );

      appendSetCookies(res, result.headers);
      const token = result.headers.get('set-auth-token') || result.response.token || null;
      if (token) {
        res.setHeader('set-auth-token', token);
      }

      res.json({
        user: {
          ...result.response.user,
          role,
        },
        token,
      });
    } catch (err) {
      console.error('Demo sign-in failed:', err instanceof Error ? err.message : 'Unknown error');
      res.status(500).json({ error: 'Unable to start demo session.' });
    }
  });

  // Mount Better Auth handler BEFORE global express.json() so it receives the raw request stream.
  const authHandler = toNodeHandler(auth);
  app.all('/api/auth/*', (req, res) => {
    if (!getSignupAccessState().enabled && isBlockedSignupPath(req.path)) {
      res.status(403).json({ error: 'Public registration is disabled by an administrator.' });
      return;
    }
    return authHandler(req, res);
  });

  // Creem Webhook endpoint mounted BEFORE express.json() so HMAC-SHA256 verifies exact raw payload bytes
  app.post(
    '/api/payments/webhook/creem/:id',
    express.raw({ type: '*/*', limit: '256kb' }),
    async (req, res) => {
      const connId = sanitizePaymentId(req.params.id);
      if (!connId) {
        res.status(400).json({ error: 'Invalid connection ID.' });
        return;
      }
      const rawBody = Buffer.isBuffer(req.body)
        ? req.body.toString('utf8')
        : typeof req.body === 'string'
          ? req.body
          : '';
      if (!rawBody) {
        res.status(400).json({ error: 'Empty webhook payload.' });
        return;
      }
      let conn:
        | {
            id: string;
            workspace_id: string;
            provider: string;
            webhook_secret_encrypted: string | null;
          }
        | undefined;
      try {
        conn = sqlite
          .prepare(
            'SELECT id, workspace_id, provider, webhook_secret_encrypted FROM payment_connections WHERE id = ?'
          )
          .get(connId) as typeof conn;
      } catch {
        conn = undefined;
      }
      if (!conn || conn.provider !== 'creem') {
        res.status(404).json({ error: 'Creem payment connection not found.' });
        return;
      }
      if (!conn.webhook_secret_encrypted) {
        res.status(400).json({ error: 'Webhook signing secret is not configured for this connection.' });
        return;
      }
      const secret = await decryptAiSecret(conn.webhook_secret_encrypted, authSecret);
      if (!secret) {
        res.status(500).json({ error: 'Unable to verify webhook secret.' });
        return;
      }
      const sigHeader = req.header('creem-signature') ?? req.header('x-creem-signature') ?? null;
      const validSig = await verifyCreemWebhookSignature(rawBody, sigHeader, secret);
      if (!validSig) {
        res.status(401).json({ error: 'Invalid webhook signature.' });
        return;
      }
      let payload: unknown;
      try {
        payload = JSON.parse(rawBody);
      } catch {
        res.status(400).json({ error: 'Malformed JSON payload.' });
        return;
      }
      const sub = extractCreemWebhookSubscription(payload);
      if (sub) {
        const subRowId = `pws_${crypto.randomBytes(8).toString('hex')}`;
        sqlite
          .prepare(
            `INSERT INTO payment_webhook_subscriptions
              (id, connection_id, workspace_id, provider, external_sub_id, product_id, product_name, customer_email, status, amount_cents, currency, interval_unit, interval_count, current_period_end, updated_at)
             VALUES (?, ?, ?, 'creem', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(connection_id, external_sub_id) DO UPDATE SET
              product_id = excluded.product_id,
              product_name = excluded.product_name,
              customer_email = excluded.customer_email,
              status = excluded.status,
              amount_cents = excluded.amount_cents,
              currency = excluded.currency,
              interval_unit = excluded.interval_unit,
              interval_count = excluded.interval_count,
              current_period_end = excluded.current_period_end,
              updated_at = excluded.updated_at`
          )
          .run(
            subRowId,
            conn.id,
            conn.workspace_id,
            sub.externalSubId,
            sub.productId,
            sub.productName,
            sub.customerEmail,
            sub.status,
            sub.amountCents,
            sub.currency,
            sub.intervalUnit,
            sub.intervalCount,
            sub.currentPeriodEnd,
            sub.updatedAt
          );
        // Mark snapshot stale by resetting last_synced_at to null? Better: leave snapshot until next read/refresh OR update updated_at.
        // Force next GET within cache to see fresh subscription state by invalidating last_synced_at:
        sqlite
          .prepare('UPDATE payment_connections SET last_synced_at = NULL, updated_at = ? WHERE id = ?')
          .run(new Date().toISOString(), conn.id);
      }
      res.json({ ok: true });
    }
  );

  app.use(express.json({ limit: '2mb' }));

  // Authenticated profile endpoint returning authoritative server-side role.
  app.get('/api/me', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    res.json({
      user: ctx.user,
      session: {
        id: ctx.sessionId,
        expiresAt: ctx.expiresAt,
      },
    });
  });

  // Update the signed-in user's display name and avatar (role cannot be modified here).
  app.patch('/api/profile', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const body = (req.body ?? {}) as { name?: unknown; image?: unknown };
    const nextName =
      typeof body.name === 'string' ? body.name.trim() : ctx.user.name;

    if (nextName.length < 1 || nextName.length > 80) {
      res.status(400).json({ error: 'Display name must be between 1 and 80 characters.' });
      return;
    }

    let nextImage = ctx.user.image;
    if ('image' in body) {
      const validated = validateAvatarImage(body.image);
      if (!validated.ok) {
        res.status(400).json({ error: validated.error });
        return;
      }
      nextImage = validated.value;
    }

    sqlite
      .prepare('UPDATE "user" SET "name" = ?, "image" = ?, "updatedAt" = ? WHERE "id" = ?')
      .run(nextName, nextImage, new Date().toISOString(), ctx.user.id);

    res.json({
      user: {
        ...ctx.user,
        name: nextName,
        image: nextImage,
      },
    });
  });

  // Admin-only deployment infrastructure metadata (never exposed to non-admin users).
  app.get('/api/admin/stack', async (req, res) => {
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (ctx.user.role !== 'admin') {
      res.status(403).json({ error: 'Admin access required.' });
      return;
    }
    res.json(ADMIN_STACK_INFO);
  });

  // Admin-only demo account access control (read + toggle persisted in app_settings).
  app.get('/api/admin/demo-access', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (ctx.user.role !== 'admin') {
      res.status(403).json({ error: 'Admin access required.' });
      return;
    }
    const state = getDemoAccessState();
    res.json({
      enabled: state.enabled,
      demoEmail: DEMO_EMAIL,
      updatedBy: state.updatedBy,
      updatedAt: state.updatedAt,
    });
  });

  app.patch('/api/admin/demo-access', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (ctx.user.role !== 'admin') {
      res.status(403).json({ error: 'Admin access required.' });
      return;
    }
    const body = (req.body ?? {}) as { enabled?: unknown };
    if (typeof body.enabled !== 'boolean') {
      res.status(400).json({ error: 'enabled must be a boolean.' });
      return;
    }
    if (ctx.user.email.toLowerCase() === DEMO_EMAIL && body.enabled === false) {
      res.status(400).json({
        error: 'Sign in with a personal admin account before disabling the demo account.',
      });
      return;
    }
    const state = await setDemoAccessEnabled(body.enabled, ctx.user.email);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      enabled: state.enabled,
      demoEmail: DEMO_EMAIL,
      updatedBy: state.updatedBy,
      updatedAt: state.updatedAt,
    });
  });

  // Admin-only public registration control (read + toggle persisted in app_settings).
  app.get('/api/admin/signup-access', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (ctx.user.role !== 'admin') {
      res.status(403).json({ error: 'Admin access required.' });
      return;
    }
    const state = getSignupAccessState();
    res.json({
      enabled: state.enabled,
      updatedBy: state.updatedBy,
      updatedAt: state.updatedAt,
    });
  });

  app.patch('/api/admin/signup-access', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (ctx.user.role !== 'admin') {
      res.status(403).json({ error: 'Admin access required.' });
      return;
    }
    const body = (req.body ?? {}) as { enabled?: unknown };
    if (typeof body.enabled !== 'boolean') {
      res.status(400).json({ error: 'enabled must be a boolean.' });
      return;
    }
    const state = setSignupAccessEnabled(body.enabled, ctx.user.email);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      enabled: state.enabled,
      updatedBy: state.updatedBy,
      updatedAt: state.updatedAt,
    });
  });

  // Admin-only user list for role management.
  app.get('/api/admin/users', async (req, res) => {
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (ctx.user.role !== 'admin') {
      res.status(403).json({ error: 'Admin access required.' });
      return;
    }
    const rows = sqlite
      .prepare(
        'SELECT "id", "name", "email", "image", "role", "createdAt" FROM "user" ORDER BY "createdAt" ASC LIMIT 100'
      )
      .all() as Array<{
      id: string;
      name: string;
      email: string;
      image: string | null;
      role: string;
      createdAt: string;
    }>;
    res.json({
      users: rows.map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        image: row.image ?? null,
        role: normalizeRole(row.role),
        createdAt: row.createdAt,
      })),
    });
  });

  // Admin-only role assignment endpoint (blocks self-demotion).
  app.patch('/api/admin/users/:userId/role', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (ctx.user.role !== 'admin') {
      res.status(403).json({ error: 'Admin access required.' });
      return;
    }
    const targetUserId = req.params.userId;
    const requestedRole = (req.body as { role?: unknown } | undefined)?.role;
    if (requestedRole !== 'user' && requestedRole !== 'admin') {
      res.status(400).json({ error: 'Role must be "user" or "admin".' });
      return;
    }
    if (targetUserId === ctx.user.id && requestedRole !== 'admin') {
      res.status(400).json({ error: 'You cannot remove your own admin access.' });
      return;
    }
    const existing = sqlite
      .prepare('SELECT "id" FROM "user" WHERE "id" = ?')
      .get(targetUserId) as { id: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    sqlite
      .prepare('UPDATE "user" SET "role" = ?, "updatedAt" = ? WHERE "id" = ?')
      .run(requestedRole, new Date().toISOString(), targetUserId);
    res.json({ ok: true, id: targetUserId, role: requestedRole });
  });

  // List authenticated user's media assets
  app.get('/api/media', async (req, res) => {
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const rawStatus = typeof req.query.status === 'string' ? req.query.status : undefined;
    const hasPaginationParams =
      rawStatus !== undefined || req.query.limit !== undefined || req.query.offset !== undefined;

    type MediaDbRow = {
      id: string;
      storage_provider: string;
      object_key: string;
      original_filename: string;
      mime_type: string;
      media_type: string;
      byte_size: number;
      width: number | null;
      height: number | null;
      duration_sec: number | null;
      sha256: string | null;
      external_provider: string | null;
      external_url: string | null;
      deleted_at: string | null;
      storage_deleted_at: string | null;
      created_at: string;
    };

    if (!hasPaginationParams) {
      const rows = sqlite
        .prepare(
          `SELECT id, storage_provider, object_key, original_filename, mime_type, media_type,
                  byte_size, width, height, duration_sec, sha256, external_provider, external_url,
                  deleted_at, storage_deleted_at, created_at
           FROM media_assets
           WHERE workspace_id = ? AND storage_deleted_at IS NULL
           ORDER BY created_at DESC
           LIMIT 200`
        )
        .all(wsId) as MediaDbRow[];
      res.json({ assets: rows.map(mapMediaRow) });
      return;
    }

    const statusFilter = rawStatus === 'active' || rawStatus === 'trash' ? rawStatus : 'all';
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.trunc(rawLimit)), 100) : 24;
    const rawOffset = Number(req.query.offset);
    const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.trunc(rawOffset)) : 0;

    const summaryRow = sqlite
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END), 0) AS active_count,
           COALESCE(SUM(CASE WHEN deleted_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS trash_count,
           COALESCE(SUM(CASE WHEN deleted_at IS NULL THEN byte_size ELSE 0 END), 0) AS total_bytes,
           COALESCE(SUM(CASE WHEN deleted_at IS NULL AND external_url IS NOT NULL AND external_url != '' THEN 1 ELSE 0 END), 0) AS linked_video_count
         FROM media_assets
         WHERE workspace_id = ? AND storage_deleted_at IS NULL`
      )
      .get(wsId) as {
      active_count: number;
      trash_count: number;
      total_bytes: number;
      linked_video_count: number;
    };

    const statusClause =
      statusFilter === 'active'
        ? 'AND deleted_at IS NULL'
        : statusFilter === 'trash'
          ? 'AND deleted_at IS NOT NULL'
          : '';
    const total =
      statusFilter === 'active'
        ? summaryRow.active_count
        : statusFilter === 'trash'
          ? summaryRow.trash_count
          : summaryRow.active_count + summaryRow.trash_count;

    const rows = sqlite
      .prepare(
        `SELECT id, storage_provider, object_key, original_filename, mime_type, media_type,
                byte_size, width, height, duration_sec, sha256, external_provider, external_url,
                deleted_at, storage_deleted_at, created_at
         FROM media_assets
         WHERE workspace_id = ? AND storage_deleted_at IS NULL ${statusClause}
         ORDER BY created_at DESC
         LIMIT ? OFFSET ?`
      )
      .all(wsId, limit, offset) as MediaDbRow[];

    res.json({
      assets: rows.map(mapMediaRow),
      total,
      summary: {
        activeCount: summaryRow.active_count,
        trashCount: summaryRow.trash_count,
        totalBytes: summaryRow.total_bytes,
        linkedVideoCount: summaryRow.linked_video_count,
      },
    });
  });

  // Register an external long-video link (YouTube or Bilibili)
  app.post('/api/media/external', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const body = (req.body ?? {}) as { url?: unknown; title?: unknown; durationSec?: unknown };
    const parsedVideo = parseExternalVideoUrl(body.url);
    if (!parsedVideo) {
      res.status(400).json({
        error: 'Please paste a full YouTube (youtube.com / youtu.be) or Bilibili (bilibili.com/video/BV...) URL.',
      });
      return;
    }
    let durationSec: number | null = null;
    if (body.durationSec !== undefined && body.durationSec !== null && body.durationSec !== '') {
      const num = Number(body.durationSec);
      if (!Number.isFinite(num) || num <= 0 || num > 86_400) {
        res.status(400).json({ error: 'Duration must be between 1 second and 24 hours.' });
        return;
      }
      durationSec = Math.round(num);
    }
    const defaultTitle =
      parsedVideo.provider === 'youtube'
        ? `YouTube Video (${parsedVideo.videoId})`
        : `Bilibili Video (${parsedVideo.videoId})`;
    const title = sanitizeVideoTitle(body.title, defaultTitle);
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const id = `med_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const objectKey = `external/${wsId}/${id}-${parsedVideo.provider}-${parsedVideo.videoId}`;
    const now = new Date().toISOString();

    sqlite
      .prepare(
        `INSERT INTO media_assets (
          id, workspace_id, storage_provider, object_key, original_filename,
          mime_type, media_type, byte_size, duration_sec, external_provider, external_url, created_at
        ) VALUES (?, ?, 'r2', ?, ?, 'video/external', 'video', 0, ?, ?, ?, ?)`
      )
      .run(id, wsId, objectKey, title, durationSec, parsedVideo.provider, parsedVideo.canonicalUrl, now);

    res.status(201).json({
      asset: mapMediaRow({
        id,
        storage_provider: 'r2',
        object_key: objectKey,
        original_filename: title,
        mime_type: 'video/external',
        media_type: 'video',
        byte_size: 0,
        width: null,
        height: null,
        duration_sec: durationSec,
        sha256: null,
        external_provider: parsedVideo.provider,
        external_url: parsedVideo.canonicalUrl,
        deleted_at: null,
        storage_deleted_at: null,
        created_at: now,
      }),
    });
  });

  // Upload media asset (raw binary with Content-Type and X-File-Name)
  app.post(
    '/api/media',
    express.raw({ type: () => true, limit: '25mb' }),
    async (req, res) => {
      if (!verifyMutationOrigin(req)) {
        res.status(403).json({ error: 'Invalid request origin.' });
        return;
      }
      const ctx = await getAuthedContext(req);
      if (!ctx) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const mimeType = parseMediaMime(req.get('content-type'));
      if (!ALLOWED_MEDIA_MIME_TYPES.has(mimeType)) {
        res.status(400).json({
          error: 'Unsupported file type. Allowed: PNG, JPEG, WebP, GIF, MP4, WebM, MOV, PDF.',
        });
        return;
      }
      const bodyBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (bodyBuffer.length === 0) {
        res.status(400).json({ error: 'Uploaded file is empty.' });
        return;
      }
      if (bodyBuffer.length > MAX_MEDIA_BYTES) {
        res.status(400).json({ error: 'File exceeds the 25 MB upload limit.' });
        return;
      }

      let rawName = req.get('x-file-name') || 'upload';
      try {
        rawName = decodeURIComponent(rawName);
      } catch {
        // keep raw fallback
      }
      const originalFilename = sanitizeFilename(rawName);
      const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
      const id = `med_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const month = new Date().toISOString().slice(0, 7);
      const safeKeyName = originalFilename.toLowerCase().replace(/[^a-z0-9._-]+/g, '-') || 'file';
      const objectKey = `${wsId}/${month}/${id}-${safeKeyName}`;
      const filePath = resolveSafeMediaPath(objectKey);
      if (!filePath) {
        res.status(400).json({ error: 'Invalid storage path.' });
        return;
      }
      const sha256 = crypto.createHash('sha256').update(bodyBuffer).digest('hex');
      const mediaType = getMediaTypeFromMime(mimeType);
      const now = new Date().toISOString();

      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, bodyBuffer);

      try {
        sqlite
          .prepare(
            `INSERT INTO media_assets (
              id, workspace_id, storage_provider, object_key, original_filename,
              mime_type, media_type, byte_size, sha256, created_at
            ) VALUES (?, ?, 'r2', ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(id, wsId, objectKey, originalFilename, mimeType, mediaType, bodyBuffer.length, sha256, now);
      } catch (err) {
        try {
          fs.unlinkSync(filePath);
        } catch {
          // ignore
        }
        console.error('Failed to record media metadata:', err instanceof Error ? err.message : String(err));
        res.status(500).json({ error: 'Failed to save media record.' });
        return;
      }

      res.status(201).json({
        asset: mapMediaRow({
          id,
          storage_provider: 'r2',
          object_key: objectKey,
          original_filename: originalFilename,
          mime_type: mimeType,
          media_type: mediaType,
          byte_size: bodyBuffer.length,
          width: null,
          height: null,
          sha256,
          deleted_at: null,
          storage_deleted_at: null,
          created_at: now,
        }),
      });
    }
  );

  // Serve authenticated user's media object
  app.get('/api/media/:mediaId/file', async (req, res) => {
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const row = sqlite
      .prepare(
        `SELECT workspace_id, object_key, mime_type, original_filename, sha256, external_url, storage_deleted_at
         FROM media_assets WHERE id = ?`
      )
      .get(req.params.mediaId) as {
      workspace_id: string;
      object_key: string;
      mime_type: string;
      original_filename: string;
      sha256: string | null;
      external_url: string | null;
      storage_deleted_at: string | null;
    } | undefined;
    if (!row || row.storage_deleted_at) {
      res.status(404).json({ error: 'Media asset not found.' });
      return;
    }
    if (row.workspace_id !== wsId && ctx.user.role !== 'admin') {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    if (row.external_url) {
      res.status(404).json({ error: 'External video links do not have a stored file.' });
      return;
    }
    const filePath = resolveSafeMediaPath(row.object_key);
    if (!filePath) {
      res.status(404).json({ error: 'Media file missing.' });
      return;
    }
    let stat: fs.Stats;
    try {
      stat = fs.statSync(filePath);
    } catch {
      res.status(404).json({ error: 'Media file missing.' });
      return;
    }
    if (!stat.isFile()) {
      res.status(404).json({ error: 'Media file missing.' });
      return;
    }
    const etag = row.sha256 ? `"${row.sha256}"` : `"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
    const ifNoneMatch = req.headers['if-none-match'];
    const cacheHeaders = {
      'Cache-Control': 'private, max-age=86400, immutable',
      ETag: etag,
      Vary: 'Authorization, Cookie',
    };
    if (
      typeof ifNoneMatch === 'string' &&
      ifNoneMatch
        .split(',')
        .map((s) => s.trim().replace(/^W\//, ''))
        .some((candidate) => candidate === '*' || candidate === etag)
    ) {
      res.set(cacheHeaders);
      res.status(304).end();
      return;
    }
    const safeName = sanitizeFilename(row.original_filename).replace(/[^a-zA-Z0-9._-]+/g, '-');
    const rawMime = parseMediaMime(row.mime_type);
    const ext = (row.original_filename.split('.').pop() || '').toLowerCase();
    const extMimeMap: Record<string, string> = {
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      webp: 'image/webp',
      gif: 'image/gif',
      mp4: 'video/mp4',
      webm: 'video/webm',
      mov: 'video/quicktime',
      pdf: 'application/pdf',
    };
    const contentType =
      rawMime && rawMime !== 'application/octet-stream' && rawMime !== 'binary/octet-stream'
        ? rawMime
        : extMimeMap[ext] || 'application/octet-stream';
    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.set(cacheHeaders);
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    res.sendFile(filePath, { etag: false });
  });

  // Soft-delete or restore a media asset (owner or admin)
  app.patch('/api/media/:mediaId', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const action = (req.body as { action?: unknown } | undefined)?.action;
    if (action !== 'soft_delete' && action !== 'restore') {
      res.status(400).json({ error: 'Action must be "soft_delete" or "restore".' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const row = sqlite
      .prepare('SELECT id, workspace_id, storage_deleted_at FROM media_assets WHERE id = ?')
      .get(req.params.mediaId) as { id: string; workspace_id: string; storage_deleted_at: string | null } | undefined;
    if (!row || row.storage_deleted_at) {
      res.status(404).json({ error: 'Media asset not found.' });
      return;
    }
    if (row.workspace_id !== wsId && ctx.user.role !== 'admin') {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const deletedAt = action === 'soft_delete' ? new Date().toISOString() : null;
    sqlite.prepare('UPDATE media_assets SET deleted_at = ? WHERE id = ?').run(deletedAt, req.params.mediaId);
    res.json({ ok: true, id: req.params.mediaId, deletedAt });
  });

  // Admin-only immediate cleanup for soft-deleted assets
  app.post('/api/media/cleanup', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (ctx.user.role !== 'admin') {
      res.status(403).json({ error: 'Admin access required.' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const stale = sqlite
      .prepare(
        `SELECT id, object_key, external_url FROM media_assets
         WHERE workspace_id = ? AND deleted_at IS NOT NULL AND storage_deleted_at IS NULL
         LIMIT 50`
      )
      .all(wsId) as Array<{ id: string; object_key: string; external_url: string | null }>;
    const now = new Date().toISOString();
    for (const item of stale) {
      if (!item.external_url) {
        const filePath = resolveSafeMediaPath(item.object_key);
        if (filePath && fs.existsSync(filePath)) {
          try {
            fs.unlinkSync(filePath);
          } catch {
            // ignore
          }
        }
      }
      sqlite.prepare('UPDATE media_assets SET storage_deleted_at = ? WHERE id = ?').run(now, item.id);
    }
    res.json({ ok: true, deletedCount: stale.length });
  });

  // Per-user workspace persistence (strictly isolated by ws_<userId>)
  app.get('/api/workspace', async (req, res) => {
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const row = sqlite
      .prepare('SELECT state_json, updated_at FROM workspace_snapshots WHERE workspace_id = ?')
      .get(wsId) as { state_json: string; updated_at: string } | undefined;
    let state: Record<string, unknown> | null = null;
    if (row?.state_json) {
      try {
        state = JSON.parse(row.state_json) as Record<string, unknown>;
      } catch {
        state = null;
      }
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      state,
      isDemo: ctx.user.email.toLowerCase() === DEMO_EMAIL,
      updatedAt: row?.updated_at ?? null,
    });
  });

  app.put('/api/workspace', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const validated = validateAndSanitizeWorkspaceState(
      (req.body as { state?: unknown } | undefined)?.state,
      ctx.user
    );
    if (!validated.ok) {
      res.status(validated.status).json({ error: validated.error });
      return;
    }
    const { sanitized, stateJson } = validated;
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const now = new Date().toISOString();
    sqlite
      .prepare(
        `INSERT INTO workspace_snapshots (workspace_id, state_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(workspace_id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`
      )
      .run(wsId, stateJson, now);
    sqlite
      .prepare('UPDATE workspaces SET name = ?, owner_name = ?, owner_role = ?, timezone = ? WHERE id = ?')
      .run(
        (sanitized.workspaceName as string) || '',
        sanitized.ownerName as string,
        sanitized.ownerRole as string,
        sanitized.timezone as string,
        wsId
      );
    res.json({ ok: true, updatedAt: now });
  });

  app.post('/api/workspace/reset', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const isDemo = ctx.user.email.toLowerCase() === DEMO_EMAIL;
    if (!isDemo) {
      res.status(403).json({ error: 'Reset Demo Data is only available for the sandbox demo account.' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    sqlite.prepare('DELETE FROM workspace_snapshots WHERE workspace_id = ?').run(wsId);
    res.json({ ok: true, isDemo: true });
  });

  // Create a real single-use 5-minute extension handoff token (SHA-256 hash stored only)
  app.post('/api/extension/handoffs', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const platform = body.platform;
    if (!isSupportedPlatform(platform)) {
      res.status(400).json({ error: 'Unsupported platform.' });
      return;
    }
    const variantId = typeof body.variantId === 'string' ? body.variantId.trim().slice(0, 120) : '';
    const postId = typeof body.postId === 'string' ? body.postId.trim().slice(0, 120) : '';
    if (!variantId) {
      res.status(400).json({ error: 'variantId is required.' });
      return;
    }
    const title = typeof body.title === 'string' ? body.title.slice(0, 300) : '';
    const postBody = typeof body.body === 'string' ? body.body.slice(0, 65000) : '';
    const subreddit = typeof body.subreddit === 'string' ? body.subreddit.trim().slice(0, 80) : '';
    const rawTargetUrl = typeof body.targetUrl === 'string' ? body.targetUrl.trim().slice(0, 1000) : '';
    let targetUrl = '';
    if (rawTargetUrl) {
      try {
        const parsed = new URL(rawTargetUrl);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          targetUrl = parsed.toString();
        }
      } catch {
        res.status(400).json({ error: 'Invalid targetUrl.' });
        return;
      }
    }
    const hashtags = Array.isArray(body.hashtags)
      ? body.hashtags
          .filter((t): t is string => typeof t === 'string')
          .map((t) => t.replace(/^#/, '').trim().slice(0, 64))
          .filter(Boolean)
          .slice(0, 30)
      : [];
    const aiDisclosureRequired = Boolean(body.aiDisclosureRequired);

    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const rawMedia = Array.isArray(body.media) ? body.media.slice(0, 10) : [];
    const normalizedMedia: Array<{
      id: string;
      name: string;
      mimeType: string;
      mediaType: 'image' | 'video' | 'document';
      source: 'asset' | 'static' | 'external';
      url: string | null;
      externalProvider: 'youtube' | 'bilibili' | null;
    }> = [];

    for (const item of rawMedia) {
      if (!item || typeof item !== 'object') continue;
      const m = item as Record<string, unknown>;
      const id = typeof m.id === 'string' ? m.id.trim().slice(0, 120) : '';
      const source = m.source;
      if (!id) continue;

      if (source === 'asset') {
        const assetRow = sqlite
          .prepare(
            `SELECT id, workspace_id, original_filename, mime_type, media_type, external_url, storage_deleted_at
             FROM media_assets WHERE id = ?`
          )
          .get(id) as
          | {
              id: string;
              workspace_id: string;
              original_filename: string;
              mime_type: string;
              media_type: 'image' | 'video' | 'document';
              external_url: string | null;
              storage_deleted_at: string | null;
            }
          | undefined;
        if (
          assetRow &&
          assetRow.workspace_id === wsId &&
          !assetRow.storage_deleted_at &&
          !assetRow.external_url
        ) {
          normalizedMedia.push({
            id: assetRow.id,
            name: sanitizeFilename(assetRow.original_filename),
            mimeType: assetRow.mime_type,
            mediaType: assetRow.media_type,
            source: 'asset',
            url: `/api/extension/media/${encodeURIComponent(assetRow.id)}`,
            externalProvider: null,
          });
        }
      } else if (source === 'static') {
        const staticUrl = typeof m.url === 'string' ? m.url.trim() : '';
        if (
          staticUrl.startsWith('/src/assets/images/') &&
          !staticUrl.includes('..') &&
          /^\/src\/assets\/images\/[a-zA-Z0-9._-]+$/.test(staticUrl)
        ) {
          const name = sanitizeFilename(typeof m.name === 'string' ? m.name : 'image.jpg');
          const mimeType =
            typeof m.mimeType === 'string' && ALLOWED_MEDIA_MIME_TYPES.has(m.mimeType)
              ? m.mimeType
              : 'image/jpeg';
          normalizedMedia.push({
            id,
            name,
            mimeType,
            mediaType: getMediaTypeFromMime(mimeType),
            source: 'static',
            url: staticUrl,
            externalProvider: null,
          });
        }
      } else if (source === 'external') {
        const parsedExt = parseExternalVideoUrl(m.url);
        if (parsedExt) {
          normalizedMedia.push({
            id,
            name: sanitizeVideoTitle(m.name, parsedExt.videoId),
            mimeType: 'text/uri-list',
            mediaType: 'video',
            source: 'external',
            url: parsedExt.canonicalUrl,
            externalProvider: parsedExt.provider,
          });
        }
      }
    }

    const rawToken = `pr_ho_${crypto.randomBytes(32).toString('base64url')}`;
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const now = new Date();
    const createdAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + 5 * 60 * 1000).toISOString();
    const handoffId = `ho_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

    const fillPayload = {
      handoffId,
      postId,
      variantId,
      platform,
      title,
      body: postBody,
      hashtags,
      targetUrl,
      subreddit,
      aiDisclosureRequired,
      composerUrl:
        platform === 'reddit' ? buildRedditComposerUrl(subreddit) : PLATFORM_COMPOSER_URLS[platform],
      autoClickPublish: false,
      media: normalizedMedia,
    };

    try {
      sqlite
        .prepare(
          `INSERT INTO handoff_sessions (
            id, workspace_id, variant_id, post_id, platform, token_hash, payload_json, expires_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          handoffId,
          wsId,
          variantId,
          postId || null,
          platform,
          tokenHash,
          JSON.stringify(fillPayload),
          expiresAt,
          createdAt
        );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Database insert failed.';
      res.status(500).json({ error: `Could not persist handoff token: ${msg}` });
      return;
    }

    res.status(201).json({
      handoff: {
        id: handoffId,
        variantId,
        tokenPreview: `${rawToken.slice(0, 12)}...`,
        tokenHash,
        expiresAt,
        consumedAt: null,
        createdAt,
      },
      token: rawToken,
      payload: fillPayload,
    });
  });

  // Exchange single-use handoff token atomically for FillPayload + 2-minute scoped mediaToken
  app.post('/api/extension/handoffs/exchange', (req, res) => {
    const rawToken = typeof (req.body as { token?: unknown } | undefined)?.token === 'string'
      ? ((req.body as { token: string }).token).trim()
      : '';
    if (!rawToken.startsWith('pr_ho_') || rawToken.length > 128) {
      res.status(400).json({ error: 'Invalid handoff token.' });
      return;
    }
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const mediaToken = `pr_mt_${crypto.randomBytes(24).toString('base64url')}`;
    const mediaTokenHash = crypto.createHash('sha256').update(mediaToken).digest('hex');
    const now = new Date();
    const nowIso = now.toISOString();
    const mediaExpiresAt = new Date(now.getTime() + 2 * 60 * 1000).toISOString();

    try {
      sqlite
        .prepare(
          `UPDATE handoff_sessions
           SET consumed_at = ?, media_token_hash = ?, media_expires_at = ?
           WHERE token_hash = ? AND consumed_at IS NULL AND expires_at > ?`
        )
        .run(nowIso, mediaTokenHash, mediaExpiresAt, tokenHash, nowIso);
    } catch {
      res.status(409).json({ error: 'Handoff token is invalid, expired, or already used.' });
      return;
    }

    const row = sqlite
      .prepare(
        `SELECT id, workspace_id, platform, payload_json
         FROM handoff_sessions
         WHERE token_hash = ? AND media_token_hash = ?`
      )
      .get(tokenHash, mediaTokenHash) as
      | { id: string; workspace_id: string; platform: string | null; payload_json: string }
      | undefined;

    if (!row) {
      res.status(409).json({ error: 'Handoff token is invalid, expired, or already used.' });
      return;
    }

    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(row.payload_json) as Record<string, unknown>;
    } catch {
      payload = {};
    }
    const platform = isSupportedPlatform(row.platform) ? row.platform : 'linkedin';
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      handoffId: row.id,
      payload,
      mediaToken,
      mediaExpiresAt,
      selectors: DEFAULT_SELECTOR_CONFIGS[platform],
    });
  });

  // Stream an attached media file strictly authorized by a scoped 2-minute extension mediaToken
  app.get('/api/extension/media/:mediaId', (req, res) => {
    const authHeader = req.headers.authorization || '';
    const rawMediaToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!rawMediaToken.startsWith('pr_mt_') || rawMediaToken.length > 128) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const mediaTokenHash = crypto.createHash('sha256').update(rawMediaToken).digest('hex');
    const nowIso = new Date().toISOString();
    const handoff = sqlite
      .prepare(
        `SELECT workspace_id, payload_json FROM handoff_sessions
         WHERE media_token_hash = ? AND media_expires_at > ?`
      )
      .get(mediaTokenHash, nowIso) as { workspace_id: string; payload_json: string } | undefined;
    if (!handoff) {
      res.status(401).json({ error: 'Media token invalid or expired.' });
      return;
    }
    const mediaId = req.params.mediaId;
    let allowedIds = new Set<string>();
    try {
      const parsed = JSON.parse(handoff.payload_json) as { media?: Array<{ id?: string; source?: string }> };
      allowedIds = new Set(
        (parsed.media ?? [])
          .filter((m) => m.source === 'asset' && typeof m.id === 'string')
          .map((m) => m.id as string)
      );
    } catch {
      allowedIds = new Set();
    }
    if (!allowedIds.has(mediaId)) {
      res.status(403).json({ error: 'Media asset is not attached to this handoff.' });
      return;
    }
    const row = sqlite
      .prepare(
        `SELECT workspace_id, object_key, mime_type, original_filename, external_url, storage_deleted_at
         FROM media_assets WHERE id = ?`
      )
      .get(mediaId) as
      | {
          workspace_id: string;
          object_key: string;
          mime_type: string;
          original_filename: string;
          external_url: string | null;
          storage_deleted_at: string | null;
        }
      | undefined;
    if (!row || row.storage_deleted_at || row.workspace_id !== handoff.workspace_id || row.external_url) {
      res.status(404).json({ error: 'Media asset not found.' });
      return;
    }
    const filePath = resolveSafeMediaPath(row.object_key);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Media file missing.' });
      return;
    }
    const safeName = sanitizeFilename(row.original_filename).replace(/[^a-zA-Z0-9._-]+/g, '-');
    res.setHeader('Content-Type', row.mime_type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    res.sendFile(filePath);
  });

  // Extension reports fill_succeeded / fill_fallback / publish_captured using its scoped mediaToken
  app.post('/api/extension/handoffs/event', (req, res) => {
    const authHeader = req.headers.authorization || '';
    const rawMediaToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!rawMediaToken.startsWith('pr_mt_') || rawMediaToken.length > 128) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const body = (req.body ?? {}) as {
      eventType?: unknown;
      note?: unknown;
      publishedUrl?: unknown;
      account?: unknown;
    };
    const eventType = body.eventType;
    if (
      eventType !== 'fill_succeeded' &&
      eventType !== 'fill_fallback' &&
      eventType !== 'publish_captured'
    ) {
      res.status(400).json({ error: 'Invalid eventType.' });
      return;
    }
    let publishedUrl: string | null = null;
    let capturedAccount: {
      handle?: string;
      displayName?: string;
      profileUrl?: string;
      creatorUrl?: string;
    } | null = null;
    if (eventType === 'publish_captured') {
      if (typeof body.publishedUrl !== 'string' || body.publishedUrl.trim().length > 500) {
        res.status(400).json({ error: 'Valid HTTPS publishedUrl is required.' });
        return;
      }
      try {
        const parsed = new URL(body.publishedUrl.trim());
        if (parsed.protocol !== 'https:') {
          res.status(400).json({ error: 'publishedUrl must use HTTPS.' });
          return;
        }
        publishedUrl = parsed.toString();
      } catch {
        res.status(400).json({ error: 'Invalid publishedUrl.' });
        return;
      }
      if (body.account && typeof body.account === 'object' && !Array.isArray(body.account)) {
        const rawAcc = body.account as Record<string, unknown>;
        const safeStr = (val: unknown, maxLen: number) =>
          typeof val === 'string' && val.trim() ? val.trim().slice(0, maxLen) : undefined;
        const safeHttps = (val: unknown) => {
          if (typeof val !== 'string' || !val.trim()) return undefined;
          try {
            const p = new URL(val.trim());
            return p.protocol === 'https:' ? p.toString().slice(0, 500) : undefined;
          } catch {
            return undefined;
          }
        };
        const handle = safeStr(rawAcc.handle, 120);
        const displayName = safeStr(rawAcc.displayName, 120);
        const profileUrl = safeHttps(rawAcc.profileUrl);
        const creatorUrl = safeHttps(rawAcc.creatorUrl);
        if (handle || displayName) {
          capturedAccount = {
            ...(handle ? { handle } : {}),
            ...(displayName ? { displayName } : {}),
            ...(profileUrl ? { profileUrl } : {}),
            ...(creatorUrl ? { creatorUrl } : {}),
          };
        }
      }
    }
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : '';
    const mediaTokenHash = crypto.createHash('sha256').update(rawMediaToken).digest('hex');
    const now = new Date();
    const nowIso = now.toISOString();
    const captureCutoffIso = new Date(now.getTime() - 30 * 60 * 1000).toISOString();
    const handoff = sqlite
      .prepare(
        eventType === 'publish_captured'
          ? `SELECT id, workspace_id, variant_id FROM handoff_sessions
             WHERE media_token_hash = ? AND consumed_at IS NOT NULL AND consumed_at > ?`
          : `SELECT id, workspace_id, variant_id FROM handoff_sessions
             WHERE media_token_hash = ? AND media_expires_at > ?`
      )
      .get(mediaTokenHash, eventType === 'publish_captured' ? captureCutoffIso : nowIso) as
      | { id: string; workspace_id: string; variant_id: string }
      | undefined;
    if (!handoff) {
      res.status(401).json({ error: 'Media token invalid or expired.' });
      return;
    }
    sqlite
      .prepare(
        `UPDATE handoff_sessions
         SET last_event_type = ?, last_event_note = ?, last_event_at = ?
         WHERE id = ?`
      )
      .run(eventType, note, nowIso, handoff.id);
    sqlite
      .prepare(
        `INSERT INTO handoff_events (id, workspace_id, handoff_id, variant_id, event_type, meta_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        `evt_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        handoff.workspace_id,
        handoff.id,
        handoff.variant_id,
        eventType,
        JSON.stringify(
          publishedUrl
            ? { note, publishedUrl, ...(capturedAccount ? { account: capturedAccount } : {}) }
            : { note }
        ),
        nowIso
      );
    res.json({ ok: true, publishedUrl, account: capturedAccount });
  });

  // Authenticated user polls handoff status so the dashboard reflects real extension outcome & captured URL
  app.get('/api/extension/handoffs/:handoffId/status', async (req, res) => {
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const row = sqlite
      .prepare(
        `SELECT id, workspace_id, consumed_at, last_event_type, last_event_note, last_event_at, expires_at
         FROM handoff_sessions WHERE id = ?`
      )
      .get(req.params.handoffId) as
      | {
          id: string;
          workspace_id: string;
          consumed_at: string | null;
          last_event_type: string | null;
          last_event_note: string | null;
          last_event_at: string | null;
          expires_at: string;
        }
      | undefined;
    if (!row || (row.workspace_id !== wsId && ctx.user.role !== 'admin')) {
      res.status(404).json({ error: 'Handoff not found.' });
      return;
    }
    let publishedUrl: string | null = null;
    let publishedCapturedAt: string | null = null;
    let publishedAccount: {
      handle?: string;
      displayName?: string;
      profileUrl?: string;
      creatorUrl?: string;
    } | null = null;
    const capRow = sqlite
      .prepare(
        `SELECT meta_json, created_at FROM handoff_events
         WHERE handoff_id = ? AND event_type = 'publish_captured'
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(row.id) as { meta_json: string; created_at: string } | undefined;
    if (capRow) {
      try {
        const meta = JSON.parse(capRow.meta_json) as {
          publishedUrl?: unknown;
          account?: {
            handle?: unknown;
            displayName?: unknown;
            profileUrl?: unknown;
            creatorUrl?: unknown;
          } | null;
        };
        if (typeof meta.publishedUrl === 'string' && meta.publishedUrl.startsWith('https://')) {
          publishedUrl = meta.publishedUrl;
          publishedCapturedAt = capRow.created_at;
        }
        if (meta.account && typeof meta.account === 'object') {
          const handle = typeof meta.account.handle === 'string' ? meta.account.handle : undefined;
          const displayName =
            typeof meta.account.displayName === 'string' ? meta.account.displayName : undefined;
          const profileUrl =
            typeof meta.account.profileUrl === 'string' ? meta.account.profileUrl : undefined;
          const creatorUrl =
            typeof meta.account.creatorUrl === 'string' ? meta.account.creatorUrl : undefined;
          if (handle || displayName) {
            publishedAccount = { handle, displayName, profileUrl, creatorUrl };
          }
        }
      } catch {
        // ignore malformed meta
      }
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      id: row.id,
      consumedAt: row.consumed_at,
      lastEventType: row.last_event_type,
      lastEventNote: row.last_event_note,
      lastEventAt: row.last_event_at,
      expiresAt: row.expires_at,
      publishedUrl,
      publishedCapturedAt,
      publishedAccount,
    });
  });

  // Default declarative selector configs
  app.get('/api/extension/selectors', (req, res) => {
    const platform = req.query.platform;
    if (!isSupportedPlatform(platform)) {
      res.status(400).json({ error: 'Missing or unsupported platform query param' });
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json(DEFAULT_SELECTOR_CONFIGS[platform]);
  });

  // Download packaged Chrome MV3 companion extension zip (built dynamically from ./extension)
  app.get('/api/extension/download', (_req, res) => {
    const extDir = path.resolve(process.cwd(), 'extension');
    if (!fs.existsSync(extDir)) {
      res.status(404).json({ error: 'Extension folder not found.' });
      return;
    }
    const entries: ZipEntry[] = [];
    const walk = (dir: string, prefix = '') => {
      for (const dirent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, dirent.name);
        const rel = prefix ? `${prefix}/${dirent.name}` : dirent.name;
        if (dirent.isDirectory()) {
          walk(full, rel);
        } else if (dirent.isFile()) {
          entries.push({ name: `postrouter-extension/${rel}`, data: new Uint8Array(fs.readFileSync(full)) });
        }
      }
    };
    walk(extDir);
    const zipBytes = buildZipBuffer(entries);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="postrouter-extension.zip"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(Buffer.from(zipBytes));
  });

  // Per-workspace AI model settings (stored encrypted in SQLite; never exposes raw API keys)
  app.get('/api/ai/settings', async (req, res) => {
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const row = sqlite
      .prepare(
        `SELECT provider, base_url, model, api_key_encrypted, api_key_hint, updated_at
         FROM workspace_ai_settings WHERE workspace_id = ?`
      )
      .get(wsId) as
      | {
          provider: string;
          base_url: string;
          model: string;
          api_key_encrypted: string | null;
          api_key_hint: string | null;
          updated_at: string;
        }
      | undefined;
    res.setHeader('Cache-Control', 'no-store');
    if (!row) {
      res.json(defaultAiSettingsPublic());
      return;
    }
    const provider: AiProviderId = isAiProviderId(row.provider) ? row.provider : 'deepseek';
    const hasApiKey = Boolean(row.api_key_encrypted);
    const publicSettings: AiSettingsPublic = {
      configured: hasApiKey,
      provider,
      baseUrl:
        provider === 'custom'
          ? row.base_url
          : AI_PROVIDER_PRESETS[provider].endpointUrl,
      model: row.model || AI_PROVIDER_PRESETS[provider].defaultModel,
      hasApiKey,
      apiKeyMasked: hasApiKey ? row.api_key_hint || '••••••••' : null,
      updatedAt: row.updated_at ?? null,
    };
    res.json(publicSettings);
  });

  app.put('/api/ai/settings', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const validated = validateAiSettingsInput(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const existing = sqlite
      .prepare('SELECT api_key_encrypted, api_key_hint FROM workspace_ai_settings WHERE workspace_id = ?')
      .get(wsId) as { api_key_encrypted: string | null; api_key_hint: string | null } | undefined;

    let nextEncrypted = existing?.api_key_encrypted ?? null;
    let nextHint = existing?.api_key_hint ?? null;
    if (validated.data.clearApiKey) {
      nextEncrypted = null;
      nextHint = null;
    } else if (validated.data.apiKey) {
      nextEncrypted = await encryptAiSecret(validated.data.apiKey, authSecret);
      nextHint = maskAiApiKey(validated.data.apiKey);
    }

    const now = new Date().toISOString();
    sqlite
      .prepare(
        `INSERT INTO workspace_ai_settings
          (workspace_id, provider, base_url, model, api_key_encrypted, api_key_hint, updated_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(workspace_id) DO UPDATE SET
          provider = excluded.provider,
          base_url = excluded.base_url,
          model = excluded.model,
          api_key_encrypted = excluded.api_key_encrypted,
          api_key_hint = excluded.api_key_hint,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at`
      )
      .run(
        wsId,
        validated.data.provider,
        validated.data.baseUrl,
        validated.data.model,
        nextEncrypted,
        nextHint,
        ctx.user.id,
        now
      );

    const hasApiKey = Boolean(nextEncrypted);
    const publicSettings: AiSettingsPublic = {
      configured: hasApiKey,
      provider: validated.data.provider,
      baseUrl: validated.data.baseUrl,
      model: validated.data.model,
      hasApiKey,
      apiKeyMasked: hasApiKey ? nextHint || '••••••••' : null,
      updatedAt: now,
    };
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, settings: publicSettings });
  });

  app.delete('/api/ai/settings', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    sqlite.prepare('DELETE FROM workspace_ai_settings WHERE workspace_id = ?').run(wsId);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, settings: defaultAiSettingsPublic() });
  });

  app.post('/api/ai/settings/test', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const validated = validateAiSettingsInput(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    let apiKey = validated.data.apiKey;
    if (!apiKey && !validated.data.clearApiKey) {
      const existing = sqlite
        .prepare('SELECT api_key_encrypted FROM workspace_ai_settings WHERE workspace_id = ?')
        .get(wsId) as { api_key_encrypted: string | null } | undefined;
      if (existing?.api_key_encrypted) {
        apiKey = (await decryptAiSecret(existing.api_key_encrypted, authSecret)) ?? undefined;
      }
    }
    const testOut = await testAiModelConnection({
      apiKey,
      provider: validated.data.provider,
      baseUrl: validated.data.baseUrl,
      model: validated.data.model,
    });
    res.setHeader('Cache-Control', 'no-store');
    if (!testOut.ok) {
      res.status(testOut.status).json({ ok: false, error: testOut.error });
      return;
    }
    res.json({ ok: true, model: testOut.model });
  });

  // Server-side AI content generation, editing & translation proxy using Settings-configured model & key
  app.post('/api/ai/assist', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const parsed = validateAiAssistRequest(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const settingsRow = sqlite
      .prepare(
        'SELECT provider, base_url, model, api_key_encrypted FROM workspace_ai_settings WHERE workspace_id = ?'
      )
      .get(wsId) as
      | {
          provider: string;
          base_url: string;
          model: string;
          api_key_encrypted: string | null;
        }
      | undefined;
    const provider: AiProviderId =
      settingsRow && isAiProviderId(settingsRow.provider) ? settingsRow.provider : 'deepseek';
    const decryptedKey = settingsRow?.api_key_encrypted
      ? await decryptAiSecret(settingsRow.api_key_encrypted, authSecret)
      : null;
    const out = await runDeepSeekAiAssist({
      apiKey: decryptedKey ?? undefined,
      provider,
      baseUrl: settingsRow?.base_url,
      model: settingsRow?.model,
      input: parsed.data,
    });
    res.setHeader('Cache-Control', 'no-store');
    if (!out.ok) {
      res.status(out.status).json({ error: out.error });
      return;
    }
    res.json({ ok: true, ...out.result });
  });

  // Allowlisted server-side news feed fetcher (WSJ, Bloomberg, Hacker News, Google Trends, GitHub Trending)
  app.post('/api/feeds/fetch', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const parsed = validateFeedFetchRequest(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const results = await Promise.all(parsed.subscriptions.map((sub) => fetchNewsFeed(sub)));
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, results });
  });

  // Horizon-inspired slim 2-pass feed curation (scoring, event deduplication, creator angles & daily briefing)
  app.post('/api/feeds/curate', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const parsed = validateFeedCurateRequest(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const settingsRow = sqlite
      .prepare(
        'SELECT provider, base_url, model, api_key_encrypted FROM workspace_ai_settings WHERE workspace_id = ?'
      )
      .get(wsId) as
      | {
          provider: string;
          base_url: string;
          model: string;
          api_key_encrypted: string | null;
        }
      | undefined;
    const provider: AiProviderId =
      settingsRow && isAiProviderId(settingsRow.provider) ? settingsRow.provider : 'deepseek';
    const decryptedKey = settingsRow?.api_key_encrypted
      ? await decryptAiSecret(settingsRow.api_key_encrypted, authSecret)
      : null;
    const out = await runFeedCurationPipeline({
      apiKey: decryptedKey ?? undefined,
      provider,
      baseUrl: settingsRow?.base_url,
      model: settingsRow?.model,
      input: parsed.data,
    });
    res.setHeader('Cache-Control', 'no-store');
    if (!out.ok) {
      res.status(out.status).json({ error: out.error });
      return;
    }
    res.json({ ok: true, ...out.result });
  });

  // -------------------------------------------------------------------------
  // Lightweight Website Analytics (public beacon + authenticated workspace APIs)
  // -------------------------------------------------------------------------
  app.options('/api/analytics/collect', (req, res) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.setHeader('Vary', 'Origin');
    if (origin && /^https?:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
    }
    res.status(204).end();
  });

  app.post(
    '/api/analytics/collect',
    express.text({ type: 'text/*', limit: '8kb' }),
    (req, res) => {
      const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
      if (isBotUserAgent(ua)) {
        res.status(204).end();
        return;
      }
      let parsedBody: unknown = req.body;
      if (typeof req.body === 'string') {
        if (!req.body || req.body.length > 8192) {
          res.status(req.body ? 413 : 400).end();
          return;
        }
        try {
          parsedBody = JSON.parse(req.body);
        } catch {
          res.status(400).end();
          return;
        }
      }
      const validated = validateBeaconPayload(parsedBody);
      if (!validated.ok) {
        res.status(400).end();
        return;
      }
      const beacon = validated.data;
      let siteRow: { id: string; workspace_id: string; domain: string } | undefined;
      try {
        siteRow = sqlite
          .prepare('SELECT id, workspace_id, domain FROM analytics_sites WHERE site_key = ?')
          .get(beacon.siteKey) as { id: string; workspace_id: string; domain: string } | undefined;
      } catch {
        res.status(204).end();
        return;
      }
      if (!siteRow) {
        res.status(404).end();
        return;
      }
      const originRaw = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
      const refererRaw = typeof req.headers.referer === 'string' ? req.headers.referer : undefined;
      if (!isOriginAllowedForSite(originRaw || refererRaw, siteRow.domain)) {
        res.status(403).end();
        return;
      }
      res.setHeader('Vary', 'Origin');
      if (originRaw && isOriginAllowedForSite(originRaw, siteRow.domain)) {
        res.setHeader('Access-Control-Allow-Origin', originRaw);
      }

      const eventRowId = `${siteRow.id}:${beacon.eventId}`;
      if (beacon.type === 'duration') {
        sqlite
          .prepare(
            `UPDATE analytics_events
             SET duration_sec = CASE WHEN ? > duration_sec THEN ? ELSE duration_sec END
             WHERE id = ? AND site_id = ?`
          )
          .run(beacon.durationSec, beacon.durationSec, eventRowId, siteRow.id);
        res.status(204).end();
        return;
      }

      const geo = resolveGeoFromRequest(null, (name) => {
        const val = req.headers[name.toLowerCase()];
        return typeof val === 'string' ? val : null;
      });
      const { deviceType, browser, os } = parseUserAgent(ua, beacon.screenWidth);
      const refHost = sanitizeReferrerHost(beacon.referrerHost, siteRow.domain);
      const nowIso = new Date().toISOString();

      sqlite
        .prepare(
          `INSERT OR IGNORE INTO analytics_events
            (id, site_id, workspace_id, session_id, path, referrer_host, country, region, city, device_type, browser, os, duration_sec, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          eventRowId,
          siteRow.id,
          siteRow.workspace_id,
          beacon.sessionId,
          beacon.path,
          refHost,
          geo.country,
          geo.region,
          geo.city,
          deviceType,
          browser,
          os,
          beacon.durationSec,
          nowIso
        );
      res.status(204).end();
    }
  );

  app.get('/api/github/stats', async (req, res) => {
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const rawUsername = typeof req.query.username === 'string' ? req.query.username : '';
    const force = req.query.refresh === '1';
    const result = await fetchGithubStats(rawUsername, {
      token: process.env.GITHUB_TOKEN,
      force,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.json({ stats: result.stats });
  });

  app.get('/api/analytics/sites', async (req, res) => {
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const rows = sqlite
      .prepare(
        `SELECT s.id, s.name, s.domain, s.site_key, s.created_at, s.updated_at,
                COUNT(e.id) AS pageviews_24h,
                COUNT(DISTINCT e.session_id) AS visitors_24h
         FROM analytics_sites s
         LEFT JOIN analytics_events e
           ON e.site_id = s.id AND e.created_at >= ?
         WHERE s.workspace_id = ?
         GROUP BY s.id
         ORDER BY s.created_at DESC`
      )
      .all(since24h, wsId) as Array<{
      id: string;
      name: string;
      domain: string;
      site_key: string;
      created_at: string;
      updated_at: string;
      pageviews_24h: number;
      visitors_24h: number;
    }>;
    const sites: AnalyticsSite[] = rows.map((r) => ({
      id: r.id,
      name: r.name,
      domain: r.domain,
      siteKey: r.site_key,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      visitors24h: Number(r.visitors_24h) || 0,
      pageviews24h: Number(r.pageviews_24h) || 0,
    }));
    res.setHeader('Cache-Control', 'no-store');
    res.json({ sites });
  });

  app.post('/api/analytics/sites', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const body = (req.body ?? {}) as { name?: unknown; domain?: unknown };
    const name = sanitizeSiteName(body.name);
    const domain = normalizeSiteDomain(body.domain);
    if (!name) {
      res.status(400).json({ error: 'Please enter a valid site name.' });
      return;
    }
    if (!domain) {
      res.status(400).json({ error: 'Please enter a valid domain (e.g. matrixmenu.simplecoder.dev).' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const countRow = sqlite
      .prepare('SELECT COUNT(*) AS cnt FROM analytics_sites WHERE workspace_id = ?')
      .get(wsId) as { cnt: number } | undefined;
    if ((countRow?.cnt ?? 0) >= 30) {
      res.status(400).json({ error: 'Maximum of 30 analytics sites reached.' });
      return;
    }
    const now = new Date().toISOString();
    const id = `as_${crypto.randomBytes(8).toString('hex')}`;
    const siteKey = generateSiteKey();
    sqlite
      .prepare(
        `INSERT INTO analytics_sites (id, workspace_id, name, domain, site_key, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, wsId, name, domain, siteKey, now, now);
    const site: AnalyticsSite = {
      id,
      name,
      domain,
      siteKey,
      createdAt: now,
      updatedAt: now,
      visitors24h: 0,
      pageviews24h: 0,
    };
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({ site });
  });

  app.delete('/api/analytics/sites/:id', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const siteId = String(req.params.id || '').trim();
    if (!/^[A-Za-z0-9_-]+$/.test(siteId)) {
      res.status(400).json({ error: 'Invalid site ID.' });
      return;
    }
    sqlite.prepare('DELETE FROM analytics_sites WHERE id = ? AND workspace_id = ?').run(siteId, wsId);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  app.get('/api/analytics/stats', async (req, res) => {
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const siteId = typeof req.query.siteId === 'string' ? req.query.siteId.trim() : '';
    if (!siteId) {
      res.status(400).json({ error: 'siteId is required.' });
      return;
    }
    const siteRow = sqlite
      .prepare(
        `SELECT id, name, domain, site_key, created_at, updated_at
         FROM analytics_sites WHERE id = ? AND workspace_id = ?`
      )
      .get(siteId, wsId) as
      | {
          id: string;
          name: string;
          domain: string;
          site_key: string;
          created_at: string;
          updated_at: string;
        }
      | undefined;
    if (!siteRow) {
      res.status(404).json({ error: 'Site not found.' });
      return;
    }
    const startParam = typeof req.query.start === 'string' ? req.query.start : null;
    const endParam = typeof req.query.end === 'string' ? req.query.end : null;
    const range = normalizeAnalyticsRange(startParam, endParam);
    const eventRows = sqlite
      .prepare(
        `SELECT session_id, path, referrer_host, country, region, city, device_type, browser, os, duration_sec, created_at
         FROM analytics_events
         WHERE site_id = ? AND workspace_id = ? AND created_at >= ? AND created_at < ?
         ORDER BY created_at DESC
         LIMIT 50000`
      )
      .all(siteRow.id, wsId, range.startIso, range.endIsoExclusive) as unknown as AnalyticsEventRow[];
    const site: AnalyticsSite = {
      id: siteRow.id,
      name: siteRow.name,
      domain: siteRow.domain,
      siteKey: siteRow.site_key,
      createdAt: siteRow.created_at,
      updatedAt: siteRow.updated_at,
    };
    res.setHeader('Cache-Control', 'no-store');
    res.json(buildAnalyticsStats(site, range, eventRows));
  });

  // Payment Gateway Integration Routes (Stripe & Creem with 2h configurable cache snapshot)
  interface LocalPaymentConnRow {
    id: string;
    workspace_id: string;
    project_id: string | null;
    site_id: string | null;
    provider: PaymentProvider;
    mode: PaymentMode;
    label: string;
    product_filter: string;
    api_key_encrypted: string | null;
    api_key_hint: string | null;
    webhook_secret_encrypted: string | null;
    webhook_secret_hint: string | null;
    snapshot_json: string | null;
    last_synced_at: string | null;
    last_error: string | null;
    created_at: string;
    updated_at: string;
  }

  const getLocalPaymentSettings = (wsId: string): PaymentSettingsPublic => {
    const row = sqlite
      .prepare('SELECT cache_ttl_minutes, updated_at FROM workspace_payment_settings WHERE workspace_id = ?')
      .get(wsId) as { cache_ttl_minutes: number; updated_at: string } | undefined;
    return {
      cacheTtlMinutes: row ? Number(row.cache_ttl_minutes) : DEFAULT_PAYMENT_CACHE_TTL_MINUTES,
      updatedAt: row?.updated_at ?? null,
    };
  };

  const toPublicPaymentConn = (
    row: LocalPaymentConnRow,
    cacheTtlMinutes: number,
    fromCache: boolean
  ): PaymentConnectionPublic => {
    let snapshot: PaymentMetricsSnapshot | null = null;
    if (row.snapshot_json) {
      try {
        snapshot = JSON.parse(row.snapshot_json) as PaymentMetricsSnapshot;
      } catch {
        snapshot = null;
      }
    }
    return {
      id: row.id,
      projectId: row.project_id ?? null,
      siteId: row.site_id ?? null,
      provider: row.provider,
      mode: row.mode,
      label: row.label,
      productFilter: row.product_filter ?? '',
      hasApiKey: Boolean(row.api_key_encrypted),
      apiKeyMasked: row.api_key_encrypted ? row.api_key_hint || '••••••••' : null,
      hasWebhookSecret: Boolean(row.webhook_secret_encrypted),
      webhookSecretMasked: row.webhook_secret_encrypted ? row.webhook_secret_hint || '••••••••' : null,
      snapshot,
      lastSyncedAt: row.last_synced_at,
      nextAutoRefreshAt: computeNextAutoRefreshAt(row.last_synced_at, cacheTtlMinutes),
      fromCache,
      lastError: row.last_error,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  };

  const refreshLocalPaymentConnection = async (
    row: LocalPaymentConnRow
  ): Promise<{ row: LocalPaymentConnRow; syncOk: boolean; error?: string }> => {
    if (!row.api_key_encrypted) {
      return { row, syncOk: false, error: 'No API key configured.' };
    }
    const apiKey = await decryptAiSecret(row.api_key_encrypted, authSecret);
    if (!apiKey) {
      return { row, syncOk: false, error: 'Unable to decrypt stored API key.' };
    }
    const now = new Date().toISOString();
    if (row.provider === 'stripe') {
      const result = await fetchStripeMetricsSnapshot({
        apiKey,
        productFilter: row.product_filter,
      });
      if (!result.ok) {
        sqlite
          .prepare('UPDATE payment_connections SET last_error = ?, updated_at = ? WHERE id = ? AND workspace_id = ?')
          .run(result.error, now, row.id, row.workspace_id);
        return {
          row: { ...row, last_error: result.error, updated_at: now },
          syncOk: false,
          error: result.error,
        };
      }
      const snapJson = JSON.stringify(result.snapshot);
      sqlite
        .prepare(
          'UPDATE payment_connections SET snapshot_json = ?, last_synced_at = ?, last_error = NULL, updated_at = ? WHERE id = ? AND workspace_id = ?'
        )
        .run(snapJson, now, now, row.id, row.workspace_id);
      return {
        row: {
          ...row,
          snapshot_json: snapJson,
          last_synced_at: now,
          last_error: null,
          updated_at: now,
        },
        syncOk: true,
      };
    }

    const storedSubRows = sqlite
      .prepare(
        `SELECT external_sub_id, product_id, product_name, customer_email, status, amount_cents, currency, interval_unit, interval_count, current_period_end, updated_at
         FROM payment_webhook_subscriptions WHERE connection_id = ? AND workspace_id = ?`
      )
      .all(row.id, row.workspace_id) as Array<{
      external_sub_id: string;
      product_id: string;
      product_name: string;
      customer_email: string;
      status: string;
      amount_cents: number;
      currency: string;
      interval_unit: StoredSubscriptionRecord['intervalUnit'];
      interval_count: number;
      current_period_end: string | null;
      updated_at: string;
    }>;

    const storedSubscriptions: StoredSubscriptionRecord[] = storedSubRows.map((s) => ({
      externalSubId: s.external_sub_id,
      productId: s.product_id,
      productName: s.product_name,
      customerEmail: s.customer_email,
      status: s.status,
      amountCents: Number(s.amount_cents) || 0,
      currency: s.currency || 'USD',
      intervalUnit: s.interval_unit || 'month',
      intervalCount: Number(s.interval_count) || 1,
      currentPeriodEnd: s.current_period_end ?? null,
      updatedAt: s.updated_at,
    }));

    const result = await fetchCreemMetricsSnapshot({
      apiKey,
      mode: row.mode,
      productFilter: row.product_filter,
      storedSubscriptions,
    });
    if (!result.ok) {
      sqlite
        .prepare('UPDATE payment_connections SET last_error = ?, updated_at = ? WHERE id = ? AND workspace_id = ?')
        .run(result.error, now, row.id, row.workspace_id);
      return {
        row: { ...row, last_error: result.error, updated_at: now },
        syncOk: false,
        error: result.error,
      };
    }

    const upsertSub = sqlite.prepare(
      `INSERT INTO payment_webhook_subscriptions
        (id, connection_id, workspace_id, provider, external_sub_id, product_id, product_name, customer_email, status, amount_cents, currency, interval_unit, interval_count, current_period_end, updated_at)
       VALUES (?, ?, ?, 'creem', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(connection_id, external_sub_id) DO UPDATE SET
        product_id = excluded.product_id,
        product_name = excluded.product_name,
        customer_email = excluded.customer_email,
        status = excluded.status,
        amount_cents = excluded.amount_cents,
        currency = excluded.currency,
        interval_unit = excluded.interval_unit,
        interval_count = excluded.interval_count,
        current_period_end = excluded.current_period_end,
        updated_at = excluded.updated_at`
    );
    for (const sub of result.discoveredSubscriptions) {
      upsertSub.run(
        `pws_${crypto.randomBytes(8).toString('hex')}`,
        row.id,
        row.workspace_id,
        sub.externalSubId,
        sub.productId,
        sub.productName,
        sub.customerEmail,
        sub.status,
        sub.amountCents,
        sub.currency,
        sub.intervalUnit,
        sub.intervalCount,
        sub.currentPeriodEnd,
        sub.updatedAt
      );
    }

    const snapJson = JSON.stringify(result.snapshot);
    sqlite
      .prepare(
        'UPDATE payment_connections SET snapshot_json = ?, last_synced_at = ?, last_error = NULL, updated_at = ? WHERE id = ? AND workspace_id = ?'
      )
      .run(snapJson, now, now, row.id, row.workspace_id);
    return {
      row: {
        ...row,
        snapshot_json: snapJson,
        last_synced_at: now,
        last_error: null,
        updated_at: now,
      },
      syncOk: true,
    };
  };

  app.get('/api/payments/settings', async (req, res) => {
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ settings: getLocalPaymentSettings(wsId) });
  });

  app.put('/api/payments/settings', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const body = (req.body ?? {}) as { cacheTtlMinutes?: unknown };
    const minutes = normalizeCacheTtlMinutes(body.cacheTtlMinutes);
    if (minutes === null) {
      res.status(400).json({ error: 'Cache interval must be an integer between 0 and 1440 minutes.' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const now = new Date().toISOString();
    sqlite
      .prepare(
        `INSERT INTO workspace_payment_settings (workspace_id, cache_ttl_minutes, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(workspace_id) DO UPDATE SET
          cache_ttl_minutes = excluded.cache_ttl_minutes,
          updated_at = excluded.updated_at`
      )
      .run(wsId, minutes, now);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, settings: { cacheTtlMinutes: minutes, updatedAt: now } });
  });

  app.get('/api/payments/connections', async (req, res) => {
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const settings = getLocalPaymentSettings(wsId);
    const projectIdFilter =
      typeof req.query.projectId === 'string' ? sanitizePaymentId(req.query.projectId) : null;
    const siteIdFilter =
      typeof req.query.siteId === 'string' ? sanitizePaymentId(req.query.siteId) : null;
    const autoRefresh = req.query.autoRefresh !== '0' && req.query.autoRefresh !== 'false';

    let rows = sqlite
      .prepare(
        `SELECT id, workspace_id, project_id, site_id, provider, mode, label, product_filter,
                api_key_encrypted, api_key_hint, webhook_secret_encrypted, webhook_secret_hint,
                snapshot_json, last_synced_at, last_error, created_at, updated_at
         FROM payment_connections WHERE workspace_id = ? ORDER BY created_at DESC`
      )
      .all(wsId) as unknown as LocalPaymentConnRow[];

    if (projectIdFilter && siteIdFilter) {
      rows = rows.filter((r) => r.project_id === projectIdFilter || r.site_id === siteIdFilter);
    } else if (projectIdFilter) {
      rows = rows.filter((r) => r.project_id === projectIdFilter);
    } else if (siteIdFilter) {
      rows = rows.filter((r) => r.site_id === siteIdFilter);
    }

    const results: PaymentConnectionPublic[] = [];
    for (const row of rows) {
      const stale = isPaymentSnapshotStale(
        row.last_synced_at,
        Boolean(row.snapshot_json),
        settings.cacheTtlMinutes
      );
      if (autoRefresh && stale && row.api_key_encrypted) {
        const refreshed = await refreshLocalPaymentConnection(row);
        results.push(toPublicPaymentConn(refreshed.row, settings.cacheTtlMinutes, false));
      } else {
        results.push(toPublicPaymentConn(row, settings.cacheTtlMinutes, Boolean(row.snapshot_json)));
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json({ connections: results, settings });
  });

  app.post('/api/payments/connections', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const validated = validatePaymentConnectionInput(req.body, { isCreate: true });
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const countRow = sqlite
      .prepare('SELECT COUNT(*) AS cnt FROM payment_connections WHERE workspace_id = ?')
      .get(wsId) as { cnt: number } | undefined;
    if ((countRow?.cnt ?? 0) >= 30) {
      res.status(400).json({ error: 'Maximum of 30 payment gateway connections reached.' });
      return;
    }

    const d = validated.data;
    if (d.siteId) {
      const siteOwned = sqlite
        .prepare('SELECT id FROM analytics_sites WHERE id = ? AND workspace_id = ?')
        .get(d.siteId, wsId);
      if (!siteOwned) {
        res.status(400).json({ error: 'Selected analytics site does not exist in your workspace.' });
        return;
      }
    }

    // Verify key & gather initial snapshot before storing
    let initialSnapshotJson: string | null = null;
    let initialSyncAt: string | null = null;
    let initialCreemSubs: StoredSubscriptionRecord[] = [];
    if (d.provider === 'stripe' && d.apiKey) {
      const testRes = await fetchStripeMetricsSnapshot({
        apiKey: d.apiKey,
        productFilter: d.productFilter,
      });
      if (!testRes.ok) {
        res.status(400).json({ error: testRes.error });
        return;
      }
      initialSnapshotJson = JSON.stringify(testRes.snapshot);
      initialSyncAt = testRes.snapshot.fetchedAt;
    } else if (d.provider === 'creem' && d.apiKey) {
      const testRes = await fetchCreemMetricsSnapshot({
        apiKey: d.apiKey,
        mode: d.mode,
        productFilter: d.productFilter,
        storedSubscriptions: [],
      });
      if (!testRes.ok) {
        res.status(400).json({ error: testRes.error });
        return;
      }
      initialSnapshotJson = JSON.stringify(testRes.snapshot);
      initialSyncAt = testRes.snapshot.fetchedAt;
      initialCreemSubs = testRes.discoveredSubscriptions;
    }

    const apiKeyEnc = d.apiKey ? await encryptAiSecret(d.apiKey, authSecret) : null;
    const apiKeyHint = d.apiKey ? maskAiApiKey(d.apiKey) : null;
    const webhookEnc = d.webhookSecret ? await encryptAiSecret(d.webhookSecret, authSecret) : null;
    const webhookHint = d.webhookSecret ? maskAiApiKey(d.webhookSecret) : null;
    const now = new Date().toISOString();
    const id = `pay_${crypto.randomBytes(8).toString('hex')}`;

    sqlite
      .prepare(
        `INSERT INTO payment_connections
          (id, workspace_id, project_id, site_id, provider, mode, label, product_filter, api_key_encrypted, api_key_hint, webhook_secret_encrypted, webhook_secret_hint, snapshot_json, last_synced_at, last_error, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
      )
      .run(
        id,
        wsId,
        d.projectId,
        d.siteId,
        d.provider,
        d.mode,
        d.label,
        d.productFilter,
        apiKeyEnc,
        apiKeyHint,
        webhookEnc,
        webhookHint,
        initialSnapshotJson,
        initialSyncAt,
        now,
        now
      );

    if (initialCreemSubs.length > 0) {
      const upsertSub = sqlite.prepare(
        `INSERT INTO payment_webhook_subscriptions
          (id, connection_id, workspace_id, provider, external_sub_id, product_id, product_name, customer_email, status, amount_cents, currency, interval_unit, interval_count, current_period_end, updated_at)
         VALUES (?, ?, ?, 'creem', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(connection_id, external_sub_id) DO UPDATE SET
          product_id = excluded.product_id,
          product_name = excluded.product_name,
          customer_email = excluded.customer_email,
          status = excluded.status,
          amount_cents = excluded.amount_cents,
          currency = excluded.currency,
          interval_unit = excluded.interval_unit,
          interval_count = excluded.interval_count,
          current_period_end = excluded.current_period_end,
          updated_at = excluded.updated_at`
      );
      for (const sub of initialCreemSubs) {
        upsertSub.run(
          `pws_${crypto.randomBytes(8).toString('hex')}`,
          id,
          wsId,
          sub.externalSubId,
          sub.productId,
          sub.productName,
          sub.customerEmail,
          sub.status,
          sub.amountCents,
          sub.currency,
          sub.intervalUnit,
          sub.intervalCount,
          sub.currentPeriodEnd,
          sub.updatedAt
        );
      }
    }
    const row = sqlite
      .prepare(
        `SELECT id, workspace_id, project_id, site_id, provider, mode, label, product_filter,
                api_key_encrypted, api_key_hint, webhook_secret_encrypted, webhook_secret_hint,
                snapshot_json, last_synced_at, last_error, created_at, updated_at
         FROM payment_connections WHERE id = ? AND workspace_id = ?`
      )
      .get(id, wsId) as unknown as LocalPaymentConnRow;

    const settings = getLocalPaymentSettings(wsId);
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({ connection: toPublicPaymentConn(row, settings.cacheTtlMinutes, false) });
  });

  app.put('/api/payments/connections/:id', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const connId = sanitizePaymentId(req.params.id);
    if (!connId) {
      res.status(400).json({ error: 'Invalid connection ID.' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const existing = sqlite
      .prepare(
        `SELECT id, workspace_id, project_id, site_id, provider, mode, label, product_filter,
                api_key_encrypted, api_key_hint, webhook_secret_encrypted, webhook_secret_hint,
                snapshot_json, last_synced_at, last_error, created_at, updated_at
         FROM payment_connections WHERE id = ? AND workspace_id = ?`
      )
      .get(connId, wsId) as unknown as LocalPaymentConnRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Payment connection not found.' });
      return;
    }

    const validated = validatePaymentConnectionInput(req.body, { isCreate: false });
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }
    const d = validated.data;
    if (d.siteId) {
      const siteOwned = sqlite
        .prepare('SELECT id FROM analytics_sites WHERE id = ? AND workspace_id = ?')
        .get(d.siteId, wsId);
      if (!siteOwned) {
        res.status(400).json({ error: 'Selected analytics site does not exist in your workspace.' });
        return;
      }
    }

    let nextApiKeyEnc = existing.api_key_encrypted;
    let nextApiKeyHint = existing.api_key_hint;
    if (d.clearApiKey) {
      nextApiKeyEnc = null;
      nextApiKeyHint = null;
    } else if (d.apiKey) {
      nextApiKeyEnc = await encryptAiSecret(d.apiKey, authSecret);
      nextApiKeyHint = maskAiApiKey(d.apiKey);
    }

    let nextWebhookEnc = existing.webhook_secret_encrypted;
    let nextWebhookHint = existing.webhook_secret_hint;
    if (d.clearWebhookSecret) {
      nextWebhookEnc = null;
      nextWebhookHint = null;
    } else if (d.webhookSecret) {
      nextWebhookEnc = await encryptAiSecret(d.webhookSecret, authSecret);
      nextWebhookHint = maskAiApiKey(d.webhookSecret);
    }

    const now = new Date().toISOString();
    sqlite
      .prepare(
        `UPDATE payment_connections SET
          project_id = ?, site_id = ?, provider = ?, mode = ?, label = ?, product_filter = ?,
          api_key_encrypted = ?, api_key_hint = ?, webhook_secret_encrypted = ?, webhook_secret_hint = ?,
          updated_at = ?
         WHERE id = ? AND workspace_id = ?`
      )
      .run(
        d.projectId,
        d.siteId,
        d.provider,
        d.mode,
        d.label,
        d.productFilter,
        nextApiKeyEnc,
        nextApiKeyHint,
        nextWebhookEnc,
        nextWebhookHint,
        now,
        connId,
        wsId
      );

    const updatedRow = sqlite
      .prepare(
        `SELECT id, workspace_id, project_id, site_id, provider, mode, label, product_filter,
                api_key_encrypted, api_key_hint, webhook_secret_encrypted, webhook_secret_hint,
                snapshot_json, last_synced_at, last_error, created_at, updated_at
         FROM payment_connections WHERE id = ? AND workspace_id = ?`
      )
      .get(connId, wsId) as unknown as LocalPaymentConnRow;

    const synced = updatedRow.api_key_encrypted
      ? await refreshLocalPaymentConnection(updatedRow)
      : { row: updatedRow, syncOk: true };
    if (!synced.syncOk && d.apiKey) {
      // Revert key if newly supplied key failed verification
      sqlite
        .prepare(
          'UPDATE payment_connections SET api_key_encrypted = ?, api_key_hint = ?, last_error = ? WHERE id = ? AND workspace_id = ?'
        )
        .run(
          existing.api_key_encrypted,
          existing.api_key_hint,
          synced.error || 'Key verification failed',
          connId,
          wsId
        );
      res.status(400).json({ error: synced.error || 'API key verification failed.' });
      return;
    }

    const settings = getLocalPaymentSettings(wsId);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ connection: toPublicPaymentConn(synced.row, settings.cacheTtlMinutes, false) });
  });

  app.post('/api/payments/connections/:id/refresh', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const connId = sanitizePaymentId(req.params.id);
    if (!connId) {
      res.status(400).json({ error: 'Invalid connection ID.' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const row = sqlite
      .prepare(
        `SELECT id, workspace_id, project_id, site_id, provider, mode, label, product_filter,
                api_key_encrypted, api_key_hint, webhook_secret_encrypted, webhook_secret_hint,
                snapshot_json, last_synced_at, last_error, created_at, updated_at
         FROM payment_connections WHERE id = ? AND workspace_id = ?`
      )
      .get(connId, wsId) as unknown as LocalPaymentConnRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Payment connection not found.' });
      return;
    }
    const synced = await refreshLocalPaymentConnection(row);
    const settings = getLocalPaymentSettings(wsId);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: synced.syncOk,
      error: synced.error ?? null,
      connection: toPublicPaymentConn(synced.row, settings.cacheTtlMinutes, false),
    });
  });

  app.delete('/api/payments/connections/:id', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const connId = sanitizePaymentId(req.params.id);
    if (!connId) {
      res.status(400).json({ error: 'Invalid connection ID.' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    sqlite
      .prepare('DELETE FROM payment_connections WHERE id = ? AND workspace_id = ?')
      .run(connId, wsId);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  // --- Reddit Campaigns (Tavily + Exa free search APIs + BYO AI 2-stage filter + Extension read/fill) ---
  function safeJsonParseArray<T>(raw: unknown): T[] {
    if (typeof raw !== 'string' || !raw.trim()) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }

  function mapLocalRedditCampaign(row: Record<string, unknown>): RedditCampaign {
    return {
      id: String(row.id),
      projectId: row.project_id ? String(row.project_id) : null,
      name: String(row.name || ''),
      productSummary: String(row.product_summary || ''),
      productUrl: String(row.product_url || ''),
      targetAudience: String(row.target_audience || ''),
      keywords: safeJsonParseArray<string>(row.keywords_json),
      competitors: safeJsonParseArray<string>(row.competitors_json),
      subreddits: safeJsonParseArray<RedditSubredditConfig>(row.subreddits_json),
      timeRange:
        row.time_range === 'day' || row.time_range === 'week' || row.time_range === 'year'
          ? row.time_range
          : 'month',
      minMetaScore: Number(row.min_meta_score ?? 60),
      createdAt: String(row.created_at || ''),
      updatedAt: String(row.updated_at || ''),
    };
  }

  function mapLocalRedditOpportunity(row: Record<string, unknown>): RedditOpportunity {
    return {
      id: String(row.id),
      campaignId: row.campaign_id ? String(row.campaign_id) : null,
      canonicalPostId: String(row.canonical_post_id || ''),
      url: String(row.url || ''),
      subreddit: String(row.subreddit || ''),
      promoPolicy: (row.promo_policy as RedditPromoPolicy) || 'unknown',
      sourceEngine:
        row.discovery_source === 'google' || row.source_engine === 'google'
          ? 'google'
          : (row.source_engine as RedditSearchProvider | 'google' | 'manual') || 'manual',
      hitType: row.hit_type === 'comment' ? 'comment' : 'thread',
      targetCommentId: row.target_comment_id ? String(row.target_comment_id) : null,
      title: String(row.title || ''),
      snippet: String(row.snippet || ''),
      authorHandle: String(row.author_handle || ''),
      publishedAt: row.published_at ? String(row.published_at) : null,
      metaScore: row.meta_score === null || row.meta_score === undefined ? null : Number(row.meta_score),
      metaVerdict: row.meta_verdict === 'keep' || row.meta_verdict === 'skip' ? row.meta_verdict : null,
      metaReason: String(row.meta_reason || ''),
      intentTags: safeJsonParseArray<string>(row.intent_tags_json),
      deepFetchedAt: row.deep_fetched_at ? String(row.deep_fetched_at) : null,
      deepBody: String(row.deep_body || ''),
      deepScore: row.deep_score === null || row.deep_score === undefined ? null : Number(row.deep_score),
      deepVerdict: row.deep_verdict === 'keep' || row.deep_verdict === 'skip' ? row.deep_verdict : null,
      deepSummary: String(row.deep_summary || ''),
      promoWarning: String(row.promo_warning || ''),
      recommendedAngle: String(row.recommended_angle || ''),
      subredditRules: String(row.subreddit_rules || ''),
      upvotes: row.upvotes === null || row.upvotes === undefined ? null : Number(row.upvotes),
      commentCount:
        row.comment_count === null || row.comment_count === undefined ? null : Number(row.comment_count),
      isLocked: Number(row.is_locked) === 1,
      isArchived: Number(row.is_archived) === 1,
      status: (row.status as RedditOpportunityStatus) || 'new',
      createdAt: String(row.created_at || ''),
      updatedAt: String(row.updated_at || ''),
    };
  }

  function mapLocalRedditComment(row: Record<string, unknown>): RedditCommentItem {
    return {
      id: String(row.id),
      opportunityId: String(row.opportunity_id || ''),
      commentId: String(row.comment_id || ''),
      authorHandle: String(row.author_handle || ''),
      body: String(row.body || ''),
      score: row.score === null || row.score === undefined ? null : Number(row.score),
      permalink: String(row.permalink || ''),
      intentScore:
        row.intent_score === null || row.intent_score === undefined ? null : Number(row.intent_score),
      intentReason: String(row.intent_reason || ''),
      isHighlighted: Number(row.is_highlighted) === 1,
      createdAt: String(row.created_at || ''),
    };
  }

  function mapLocalRedditLead(row: Record<string, unknown>): RedditLead {
    return {
      id: String(row.id),
      authorHandle: String(row.author_handle || ''),
      seenCount: Number(row.seen_count ?? 1),
      topIntentScore:
        row.top_intent_score === null || row.top_intent_score === undefined
          ? null
          : Number(row.top_intent_score),
      painSummary: String(row.pain_summary || ''),
      lastOpportunityId: row.last_opportunity_id ? String(row.last_opportunity_id) : null,
      notes: String(row.notes || ''),
      status: (row.status as RedditLeadStatus) || 'discovered',
      updatedAt: String(row.updated_at || ''),
    };
  }

  function mapLocalRedditDraft(row: Record<string, unknown>): RedditReplyDraft {
    return {
      id: String(row.id),
      opportunityId: row.opportunity_id ? String(row.opportunity_id) : null,
      commentId: row.comment_id ? String(row.comment_id) : null,
      leadHandle: String(row.lead_handle || ''),
      surface: row.surface === 'dm' ? 'dm' : 'comment',
      tone:
        row.tone === 'transparent_founder' || row.tone === 'technical_answer'
          ? row.tone
          : 'helpful_peer',
      body: String(row.body || ''),
      targetUrl: String(row.target_url || ''),
      subreddit: String(row.subreddit || ''),
      filledAt: row.filled_at ? String(row.filled_at) : null,
      publishedAt: row.published_at ? String(row.published_at) : null,
      publishedUrl: row.published_url ? String(row.published_url) : null,
      createdAt: String(row.created_at || ''),
      updatedAt: String(row.updated_at || ''),
    };
  }

  function buildLocalRedditSearchKeysPublic(wsId: string): RedditSearchKeyPublic[] {
    const month = currentUsageMonth();
    const rows = sqlite
      .prepare(
        `SELECT provider, api_key_encrypted, api_key_hint, monthly_searches_used, usage_month,
                last_tested_at, last_error, updated_at
         FROM reddit_search_keys WHERE workspace_id = ?`
      )
      .all(wsId) as Array<Record<string, unknown>>;
    const byProvider = new Map(rows.map((r) => [String(r.provider), r]));
    return REDDIT_SEARCH_PROVIDERS.map((provider) => {
      const row = byProvider.get(provider);
      const rowMonth = row ? String(row.usage_month || '') : month;
      const used = row && rowMonth === month ? Number(row.monthly_searches_used || 0) : 0;
      return {
        provider,
        hasApiKey: Boolean(row?.api_key_encrypted),
        apiKeyMasked: row?.api_key_hint ? String(row.api_key_hint) : null,
        monthlySearchesUsed: used,
        usageMonth: month,
        lastTestedAt: row?.last_tested_at ? String(row.last_tested_at) : null,
        lastError: row?.last_error ? String(row.last_error) : null,
        updatedAt: row?.updated_at ? String(row.updated_at) : null,
      };
    });
  }

  async function resolveLocalAiConfig(wsId: string): Promise<{
    apiKey?: string;
    provider: AiProviderId;
    baseUrl?: string;
    model?: string;
  }> {
    const settingsRow = sqlite
      .prepare(
        'SELECT provider, base_url, model, api_key_encrypted FROM workspace_ai_settings WHERE workspace_id = ?'
      )
      .get(wsId) as
      | {
          provider: string;
          base_url: string;
          model: string;
          api_key_encrypted: string | null;
        }
      | undefined;
    const provider: AiProviderId =
      settingsRow && isAiProviderId(settingsRow.provider) ? settingsRow.provider : 'deepseek';
    const decryptedKey = settingsRow?.api_key_encrypted
      ? await decryptAiSecret(settingsRow.api_key_encrypted, authSecret)
      : null;
    return {
      apiKey: decryptedKey ?? undefined,
      provider,
      baseUrl: settingsRow?.base_url,
      model: settingsRow?.model,
    };
  }

  function computeLocalRedditPacing(drafts: RedditReplyDraft[]): RedditPacingStats {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    let replies24h = 0;
    let filled24h = 0;
    const perSubreddit24h: Record<string, number> = {};
    for (const d of drafts) {
      const pubTime = d.publishedAt ? Date.parse(d.publishedAt) : Number.NaN;
      const fillTime = d.filledAt ? Date.parse(d.filledAt) : Number.NaN;
      if (!Number.isNaN(pubTime) && pubTime >= cutoff) {
        replies24h += 1;
        const sub = d.subreddit.toLowerCase();
        if (sub) perSubreddit24h[sub] = (perSubreddit24h[sub] || 0) + 1;
      } else if (!Number.isNaN(fillTime) && fillTime >= cutoff) {
        filled24h += 1;
      }
    }
    return {
      replies24h,
      filled24h,
      perSubreddit24h,
      dailySoftLimit: REDDIT_SOFT_DAILY_LIMIT,
      subredditSoftLimit: REDDIT_SOFT_SUBREDDIT_LIMIT,
    };
  }

  function upsertLocalRedditLead(
    wsId: string,
    rawHandle: string,
    opportunityId: string,
    score?: number | null,
    painSummary?: string
  ) {
    const handle = normalizeRedditHandle(rawHandle);
    if (!handle) return;
    const now = new Date().toISOString();
    const existing = sqlite
      .prepare(
        'SELECT id, seen_count, top_intent_score, pain_summary FROM reddit_leads WHERE workspace_id = ? AND author_handle = ?'
      )
      .get(wsId, handle) as
      | { id: string; seen_count: number; top_intent_score: number | null; pain_summary: string }
      | undefined;
    if (existing) {
      const nextScore =
        typeof score === 'number'
          ? Math.max(existing.top_intent_score ?? 0, score)
          : existing.top_intent_score;
      const nextPain = painSummary?.trim() ? painSummary.trim().slice(0, 320) : existing.pain_summary;
      sqlite
        .prepare(
          `UPDATE reddit_leads SET
            seen_count = seen_count + 1,
            top_intent_score = ?,
            pain_summary = ?,
            last_opportunity_id = ?,
            updated_at = ?
           WHERE id = ? AND workspace_id = ?`
        )
        .run(nextScore, nextPain, opportunityId, now, existing.id, wsId);
    } else {
      sqlite
        .prepare(
          `INSERT INTO reddit_leads
            (id, workspace_id, author_handle, seen_count, top_intent_score, pain_summary, last_opportunity_id, status, updated_at)
           VALUES (?, ?, ?, 1, ?, ?, ?, 'discovered', ?)`
        )
        .run(
          crypto.randomUUID(),
          wsId,
          handle,
          typeof score === 'number' ? score : null,
          painSummary?.trim().slice(0, 320) || '',
          opportunityId,
          now
        );
    }
  }

  app.get('/api/reddit/overview', async (req, res) => {
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const searchKeys = buildLocalRedditSearchKeysPublic(wsId);
    const campaigns = (
      sqlite
        .prepare('SELECT * FROM reddit_campaigns WHERE workspace_id = ? ORDER BY created_at DESC')
        .all(wsId) as Array<Record<string, unknown>>
    ).map(mapLocalRedditCampaign);
    const opportunities = (
      sqlite
        .prepare(
          'SELECT * FROM reddit_opportunities WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 300'
        )
        .all(wsId) as Array<Record<string, unknown>>
    ).map(mapLocalRedditOpportunity);
    const comments = (
      sqlite
        .prepare(
          'SELECT * FROM reddit_comments WHERE workspace_id = ? ORDER BY is_highlighted DESC, intent_score DESC, created_at DESC LIMIT 400'
        )
        .all(wsId) as Array<Record<string, unknown>>
    ).map(mapLocalRedditComment);
    const leads = (
      sqlite
        .prepare(
          'SELECT * FROM reddit_leads WHERE workspace_id = ? ORDER BY COALESCE(top_intent_score, -1) DESC, updated_at DESC LIMIT 200'
        )
        .all(wsId) as Array<Record<string, unknown>>
    ).map(mapLocalRedditLead);
    const drafts = (
      sqlite
        .prepare('SELECT * FROM reddit_reply_drafts WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 200')
        .all(wsId) as Array<Record<string, unknown>>
    ).map(mapLocalRedditDraft);

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      searchKeys,
      campaigns,
      opportunities,
      comments,
      leads,
      drafts,
      pacing: computeLocalRedditPacing(drafts),
    });
  });

  app.put('/api/reddit/keys/:provider', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const provider = req.params.provider;
    if (!isRedditSearchProvider(provider)) {
      res.status(400).json({ error: 'Invalid search provider. Use tavily or exa.' });
      return;
    }
    const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
    if (!apiKey || apiKey.length < 8 || apiKey.length > 300) {
      res.status(400).json({ error: 'Please provide a valid API key.' });
      return;
    }
    const shouldTest = Boolean(req.body?.test);
    let lastTestedAt: string | null = null;
    let lastError: string | null = null;
    if (shouldTest) {
      const check = await testRedditSearchApiKey(provider, apiKey);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      lastTestedAt = new Date().toISOString();
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const enc = await encryptAiSecret(apiKey, authSecret);
    const hint = maskAiApiKey(apiKey);
    const now = new Date().toISOString();
    const month = currentUsageMonth();
    sqlite
      .prepare(
        `INSERT INTO reddit_search_keys
          (workspace_id, provider, api_key_encrypted, api_key_hint, monthly_searches_used, usage_month, last_tested_at, last_error, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)
         ON CONFLICT(workspace_id, provider) DO UPDATE SET
          api_key_encrypted = excluded.api_key_encrypted,
          api_key_hint = excluded.api_key_hint,
          last_tested_at = COALESCE(excluded.last_tested_at, reddit_search_keys.last_tested_at),
          last_error = excluded.last_error,
          updated_at = excluded.updated_at`
      )
      .run(wsId, provider, enc, hint, month, lastTestedAt, lastError, now);

    res.setHeader('Cache-Control', 'no-store');
    res.json({ searchKeys: buildLocalRedditSearchKeysPublic(wsId) });
  });

  app.post('/api/reddit/keys/:provider/test', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const provider = req.params.provider;
    if (!isRedditSearchProvider(provider)) {
      res.status(400).json({ error: 'Invalid search provider.' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const row = sqlite
      .prepare('SELECT api_key_encrypted FROM reddit_search_keys WHERE workspace_id = ? AND provider = ?')
      .get(wsId, provider) as { api_key_encrypted: string | null } | undefined;
    if (!row?.api_key_encrypted) {
      res.status(400).json({ error: `No ${provider} API key saved yet.` });
      return;
    }
    const apiKey = await decryptAiSecret(row.api_key_encrypted, authSecret);
    if (!apiKey) {
      res.status(500).json({ error: 'Failed to decrypt saved API key.' });
      return;
    }
    const check = await testRedditSearchApiKey(provider, apiKey);
    const now = new Date().toISOString();
    sqlite
      .prepare(
        'UPDATE reddit_search_keys SET last_tested_at = ?, last_error = ?, updated_at = ? WHERE workspace_id = ? AND provider = ?'
      )
      .run(now, check.ok ? null : check.error, now, wsId, provider);

    res.setHeader('Cache-Control', 'no-store');
    if (!check.ok) {
      res.status(400).json({ error: check.error, searchKeys: buildLocalRedditSearchKeysPublic(wsId) });
      return;
    }
    res.json({ ok: true, searchKeys: buildLocalRedditSearchKeysPublic(wsId) });
  });

  app.delete('/api/reddit/keys/:provider', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const provider = req.params.provider;
    if (!isRedditSearchProvider(provider)) {
      res.status(400).json({ error: 'Invalid search provider.' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    sqlite
      .prepare('DELETE FROM reddit_search_keys WHERE workspace_id = ? AND provider = ?')
      .run(wsId, provider);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, searchKeys: buildLocalRedditSearchKeysPublic(wsId) });
  });

  app.post('/api/reddit/campaigns', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const parsed = validateCampaignInput(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const d = parsed.data;
    sqlite
      .prepare(
        `INSERT INTO reddit_campaigns
          (id, workspace_id, project_id, name, product_summary, product_url, target_audience,
           keywords_json, competitors_json, subreddits_json, time_range, min_meta_score, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        wsId,
        d.projectId,
        d.name,
        d.productSummary,
        d.productUrl,
        d.targetAudience,
        JSON.stringify(d.keywords),
        JSON.stringify(d.competitors),
        JSON.stringify(d.subreddits),
        d.timeRange,
        d.minMetaScore,
        now,
        now
      );
    const row = sqlite
      .prepare('SELECT * FROM reddit_campaigns WHERE id = ? AND workspace_id = ?')
      .get(id, wsId) as Record<string, unknown>;
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({ campaign: mapLocalRedditCampaign(row) });
  });

  app.put('/api/reddit/campaigns/:id', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const id = sanitizeRedditId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid campaign ID.' });
      return;
    }
    const parsed = validateCampaignInput(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const existing = sqlite
      .prepare('SELECT id FROM reddit_campaigns WHERE id = ? AND workspace_id = ?')
      .get(id, wsId);
    if (!existing) {
      res.status(404).json({ error: 'Campaign not found.' });
      return;
    }
    const now = new Date().toISOString();
    const d = parsed.data;
    sqlite
      .prepare(
        `UPDATE reddit_campaigns SET
          project_id = ?, name = ?, product_summary = ?, product_url = ?, target_audience = ?,
          keywords_json = ?, competitors_json = ?, subreddits_json = ?, time_range = ?, min_meta_score = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ?`
      )
      .run(
        d.projectId,
        d.name,
        d.productSummary,
        d.productUrl,
        d.targetAudience,
        JSON.stringify(d.keywords),
        JSON.stringify(d.competitors),
        JSON.stringify(d.subreddits),
        d.timeRange,
        d.minMetaScore,
        now,
        id,
        wsId
      );
    const row = sqlite
      .prepare('SELECT * FROM reddit_campaigns WHERE id = ? AND workspace_id = ?')
      .get(id, wsId) as Record<string, unknown>;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ campaign: mapLocalRedditCampaign(row) });
  });

  app.delete('/api/reddit/campaigns/:id', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const id = sanitizeRedditId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid campaign ID.' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    sqlite.prepare('DELETE FROM reddit_campaigns WHERE id = ? AND workspace_id = ?').run(id, wsId);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  app.post('/api/reddit/campaigns/:id/search', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const campaignId = sanitizeRedditId(req.params.id);
    if (!campaignId) {
      res.status(400).json({ error: 'Invalid campaign ID.' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const campaignRow = sqlite
      .prepare('SELECT * FROM reddit_campaigns WHERE id = ? AND workspace_id = ?')
      .get(campaignId, wsId) as Record<string, unknown> | undefined;
    if (!campaignRow) {
      res.status(404).json({ error: 'Campaign not found.' });
      return;
    }
    const campaign = mapLocalRedditCampaign(campaignRow);
    const queries = buildCampaignSearchQueries(campaign);
    if (queries.length === 0) {
      res.status(400).json({ error: 'Add at least one keyword or subreddit to your campaign first.' });
      return;
    }
    const requestedProviders: RedditSearchProvider[] = Array.isArray(req.body?.providers)
      ? (req.body.providers as unknown[]).filter(isRedditSearchProvider)
      : [...REDDIT_SEARCH_PROVIDERS];
    if (requestedProviders.length === 0) {
      res.status(400).json({ error: 'Select at least one search provider (tavily or exa).' });
      return;
    }

    const keyRows = sqlite
      .prepare(
        'SELECT provider, api_key_encrypted, monthly_searches_used, usage_month FROM reddit_search_keys WHERE workspace_id = ?'
      )
      .all(wsId) as Array<{
      provider: string;
      api_key_encrypted: string | null;
      monthly_searches_used: number;
      usage_month: string;
    }>;
    const activeProviders: Array<{ provider: RedditSearchProvider; apiKey: string }> = [];
    for (const provider of requestedProviders) {
      const row = keyRows.find((r) => r.provider === provider);
      if (!row?.api_key_encrypted) continue;
      const decrypted = await decryptAiSecret(row.api_key_encrypted, authSecret);
      if (decrypted) activeProviders.push({ provider, apiKey: decrypted });
    }
    if (activeProviders.length === 0) {
      res.status(400).json({
        error: 'Configure a Tavily or Exa AI API key in Campaign Settings before running search.',
      });
      return;
    }

    const policyBySub = new Map<string, RedditPromoPolicy>(
      campaign.subreddits.map((s) => [normalizeSubredditName(s.name).toLowerCase(), s.promoPolicy])
    );
    const errors: string[] = [];
    const diagnostics: RedditSearchProviderDiagnostic[] = [];
    let addedCount = 0;
    let duplicateCount = 0;
    let totalQueriesRun = 0;
    const month = currentUsageMonth();
    const now = new Date().toISOString();

    for (const { provider, apiKey } of activeProviders) {
      let providerCalls = 0;
      let providerError: string | null = null;
      const diag: RedditSearchProviderDiagnostic = {
        provider,
        timeRange: campaign.timeRange,
        queriesRun: 0,
        rawCount: 0,
        keptCount: 0,
        droppedCount: 0,
        duplicateCount: 0,
        addedCount: 0,
        usedQuery: '',
        sampleDroppedUrls: [],
        notes: [],
        error: null,
      };
      for (const q of queries) {
        totalQueriesRun += 1;
        diag.queriesRun += 1;
        const allowFallbackProbes = diag.queriesRun === 1;
        const result =
          provider === 'tavily'
            ? await runTavilyRedditSearch({
                apiKey,
                query: q.query,
                timeRange: campaign.timeRange,
                maxResults: 10,
                allowFallbackProbes,
              })
            : await runExaRedditSearch({
                apiKey,
                query: q.query,
                timeRange: campaign.timeRange,
                maxResults: 10,
                allowFallbackProbes,
              });
        providerCalls += result.callsMade ?? 1;
        if (result.notes && diag.notes) {
          for (const n of result.notes) {
            if (diag.notes.length < 6 && !diag.notes.includes(n)) {
              diag.notes.push(n);
            }
          }
        }
        if (!result.ok) {
          providerError = result.error;
          diag.error = result.error;
          errors.push(`${provider}: ${result.error}`);
          break;
        }
        diag.rawCount += result.rawCount;
        diag.keptCount += result.candidates.length;
        diag.droppedCount += result.droppedCount;
        if (!diag.usedQuery) diag.usedQuery = result.usedQuery;
        for (const u of result.sampleDroppedUrls) {
          if (diag.sampleDroppedUrls.length < 3 && !diag.sampleDroppedUrls.includes(u)) {
            diag.sampleDroppedUrls.push(u);
          }
        }
        for (const cand of result.candidates) {
          const existing = sqlite
            .prepare('SELECT id FROM reddit_opportunities WHERE workspace_id = ? AND canonical_post_id = ?')
            .get(wsId, cand.canonicalPostId);
          if (existing) {
            duplicateCount += 1;
            diag.duplicateCount += 1;
            continue;
          }
          const promoPolicy = policyBySub.get(cand.subreddit.toLowerCase()) || 'unknown';
          sqlite
            .prepare(
              `INSERT OR IGNORE INTO reddit_opportunities
                (id, workspace_id, campaign_id, canonical_post_id, url, subreddit, promo_policy,
                 source_engine, hit_type, target_comment_id, title, snippet, published_at, status, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)`
            )
            .run(
              crypto.randomUUID(),
              wsId,
              campaignId,
              cand.canonicalPostId,
              cand.url,
              cand.subreddit,
              promoPolicy,
              cand.sourceEngine,
              cand.hitType,
              cand.targetCommentId,
              cand.title,
              cand.snippet,
              cand.publishedAt,
              now,
              now
            );
          addedCount += 1;
          diag.addedCount += 1;
        }
      }
      diagnostics.push(diag);
      sqlite
        .prepare(
          `UPDATE reddit_search_keys SET
            monthly_searches_used = CASE WHEN usage_month = ? THEN monthly_searches_used + ? ELSE ? END,
            usage_month = ?,
            last_error = ?,
            updated_at = ?
           WHERE workspace_id = ? AND provider = ?`
        )
        .run(month, providerCalls, providerCalls, month, providerError, now, wsId, provider);
    }

    const opportunities = (
      sqlite
        .prepare(
          'SELECT * FROM reddit_opportunities WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 300'
        )
        .all(wsId) as Array<Record<string, unknown>>
    ).map(mapLocalRedditOpportunity);

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      addedCount,
      duplicateCount,
      queriesRun: totalQueriesRun,
      errors,
      diagnostics,
      searchKeys: buildLocalRedditSearchKeysPublic(wsId),
      opportunities,
    });
  });

  app.post('/api/reddit/campaigns/:id/import-search-results', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const campaignId = sanitizeRedditId(req.params.id);
    if (!campaignId) {
      res.status(400).json({ error: 'Invalid campaign ID.' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const campaignRow = sqlite
      .prepare('SELECT * FROM reddit_campaigns WHERE id = ? AND workspace_id = ?')
      .get(campaignId, wsId) as Record<string, unknown> | undefined;
    if (!campaignRow) {
      res.status(404).json({ error: 'Campaign not found.' });
      return;
    }
    const campaign = mapLocalRedditCampaign(campaignRow);
    const rawItems = Array.isArray(req.body?.items) ? (req.body.items as unknown[]).slice(0, 40) : [];
    const policyBySub = new Map<string, RedditPromoPolicy>(
      campaign.subreddits.map((s) => [normalizeSubredditName(s.name).toLowerCase(), s.promoPolicy])
    );

    let addedCount = 0;
    let duplicateCount = 0;
    let droppedCount = 0;
    let keptCount = 0;
    const sampleDroppedUrls: string[] = [];
    const now = new Date().toISOString();

    for (const raw of rawItems) {
      if (!raw || typeof raw !== 'object') {
        droppedCount += 1;
        continue;
      }
      const item = raw as Record<string, unknown>;
      const parsed = sanitizeRedditThreadUrl(item.url);
      if (!parsed) {
        droppedCount += 1;
        if (typeof item.url === 'string' && sampleDroppedUrls.length < 3) {
          sampleDroppedUrls.push(item.url.slice(0, 120));
        }
        continue;
      }
      keptCount += 1;
      const existing = sqlite
        .prepare(
          'SELECT id, source_engine, discovery_source FROM reddit_opportunities WHERE workspace_id = ? AND canonical_post_id = ?'
        )
        .get(wsId, parsed.canonicalPostId) as
        | { id: string; source_engine: string; discovery_source?: string | null }
        | undefined;
      if (existing) {
        if (existing.source_engine === 'manual' && !existing.discovery_source) {
          sqlite
            .prepare("UPDATE reddit_opportunities SET discovery_source = 'google', updated_at = ? WHERE id = ? AND workspace_id = ?")
            .run(now, existing.id, wsId);
        }
        duplicateCount += 1;
        continue;
      }
      const promoPolicy = policyBySub.get(parsed.subreddit.toLowerCase()) || 'unknown';
      const title =
        typeof item.title === 'string' && item.title.trim()
          ? item.title.replace(/\s+/g, ' ').trim().slice(0, 280)
          : `r/${parsed.subreddit} thread`;
      const snippet =
        typeof item.snippet === 'string' ? item.snippet.replace(/\s+/g, ' ').trim().slice(0, 650) : '';
      const id = crypto.randomUUID();
      const insertWithEngine = (engine: 'google' | 'manual') =>
        sqlite
          .prepare(
            `INSERT INTO reddit_opportunities
              (id, workspace_id, campaign_id, canonical_post_id, url, subreddit, promo_policy,
               source_engine, discovery_source, hit_type, target_comment_id, title, snippet, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'google', ?, ?, ?, ?, 'new', ?, ?)`
          )
          .run(
            id,
            wsId,
            campaignId,
            parsed.canonicalPostId,
            parsed.url,
            parsed.subreddit,
            promoPolicy,
            engine,
            parsed.hitType,
            parsed.targetCommentId,
            title,
            snippet,
            now,
            now
          );
      try {
        const resInsert = insertWithEngine('google');
        if (Number(resInsert?.changes ?? 0) > 0) {
          addedCount += 1;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (/CHECK constraint/i.test(msg)) {
          try {
            const fallbackInsert = insertWithEngine('manual');
            if (Number(fallbackInsert?.changes ?? 0) > 0) {
              addedCount += 1;
            }
          } catch (fbErr) {
            const fbMsg = fbErr instanceof Error ? fbErr.message : '';
            if (/UNIQUE constraint/i.test(fbMsg)) {
              duplicateCount += 1;
            } else {
              throw fbErr;
            }
          }
        } else if (/UNIQUE constraint/i.test(msg)) {
          duplicateCount += 1;
        } else {
          throw err;
        }
      }
    }

    const opportunities = (
      sqlite
        .prepare(
          'SELECT * FROM reddit_opportunities WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 300'
        )
        .all(wsId) as Array<Record<string, unknown>>
    ).map(mapLocalRedditOpportunity);

    const diag: RedditSearchProviderDiagnostic = {
      provider: 'google',
      timeRange: campaign.timeRange,
      queriesRun: Math.max(1, Math.min(3, Number(req.body?.queriesRun || 1) || 1)),
      rawCount: Math.max(rawItems.length, Number(req.body?.rawCount || 0) || 0),
      keptCount,
      droppedCount,
      duplicateCount,
      addedCount,
      usedQuery: typeof req.body?.query === 'string' ? req.body.query.slice(0, 180) : '',
      sampleDroppedUrls,
      notes: ['via Chrome extension (Google site:reddit.com)'],
      error: null,
    };

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      addedCount,
      duplicateCount,
      droppedCount,
      diagnostics: [diag],
      opportunities,
    });
  });

  app.post('/api/reddit/opportunities/score-meta', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const campaignId = sanitizeRedditId(req.body?.campaignId);
    const autoSkip = Boolean(req.body?.autoSkip);
    const ids = Array.isArray(req.body?.ids)
      ? (req.body.ids as unknown[]).map(sanitizeRedditId).filter((v): v is string => Boolean(v))
      : [];

    let campaign: RedditCampaign | null = null;
    if (campaignId) {
      const cRow = sqlite
        .prepare('SELECT * FROM reddit_campaigns WHERE id = ? AND workspace_id = ?')
        .get(campaignId, wsId) as Record<string, unknown> | undefined;
      if (cRow) campaign = mapLocalRedditCampaign(cRow);
    }
    if (!campaign) {
      const firstRow = sqlite
        .prepare('SELECT * FROM reddit_campaigns WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 1')
        .get(wsId) as Record<string, unknown> | undefined;
      if (firstRow) campaign = mapLocalRedditCampaign(firstRow);
    }
    if (!campaign) {
      res.status(400).json({ error: 'Create a campaign first so AI knows your product context.' });
      return;
    }

    let rows: Array<Record<string, unknown>>;
    if (ids.length > 0) {
      const placeholders = ids.slice(0, 20).map(() => '?').join(',');
      rows = sqlite
        .prepare(
          `SELECT * FROM reddit_opportunities WHERE workspace_id = ? AND id IN (${placeholders}) LIMIT 20`
        )
        .all(wsId, ...ids.slice(0, 20)) as Array<Record<string, unknown>>;
    } else if (campaignId) {
      rows = sqlite
        .prepare(
          'SELECT * FROM reddit_opportunities WHERE workspace_id = ? AND campaign_id = ? AND meta_score IS NULL ORDER BY created_at DESC LIMIT 20'
        )
        .all(wsId, campaignId) as Array<Record<string, unknown>>;
    } else {
      rows = sqlite
        .prepare(
          'SELECT * FROM reddit_opportunities WHERE workspace_id = ? AND meta_score IS NULL ORDER BY created_at DESC LIMIT 20'
        )
        .all(wsId) as Array<Record<string, unknown>>;
    }

    if (rows.length === 0) {
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, scoredCount: 0, opportunities: [] });
      return;
    }

    const aiCfg = await resolveLocalAiConfig(wsId);
    const result = await scoreRedditMetadataWithAi({
      ...aiCfg,
      campaign,
      items: rows.map((r) => ({
        id: String(r.id),
        subreddit: String(r.subreddit || ''),
        title: String(r.title || ''),
        snippet: String(r.snippet || ''),
        url: String(r.url || ''),
        publishedAt: r.published_at ? String(r.published_at) : null,
      })),
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    const now = new Date().toISOString();
    const rowById = new Map(rows.map((r) => [String(r.id), r]));
    for (const s of result.scores) {
      const orig = rowById.get(s.id);
      const currentStatus = String(orig?.status || 'new');
      let nextStatus = currentStatus;
      if (currentStatus === 'new') {
        if (s.metaVerdict === 'keep') nextStatus = 'shortlisted';
        else if (autoSkip && s.metaVerdict === 'skip') nextStatus = 'skipped';
      }
      sqlite
        .prepare(
          `UPDATE reddit_opportunities SET
            meta_score = ?, meta_verdict = ?, meta_reason = ?, intent_tags_json = ?, status = ?, updated_at = ?
           WHERE id = ? AND workspace_id = ?`
        )
        .run(
          s.metaScore,
          s.metaVerdict,
          s.metaReason,
          JSON.stringify(s.intentTags),
          nextStatus,
          now,
          s.id,
          wsId
        );
    }

    const opportunities = (
      sqlite
        .prepare(
          'SELECT * FROM reddit_opportunities WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 300'
        )
        .all(wsId) as Array<Record<string, unknown>>
    ).map(mapLocalRedditOpportunity);

    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, scoredCount: result.scores.length, model: result.model, opportunities });
  });

  app.post('/api/reddit/opportunities/clip', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const parsedUrl = sanitizeRedditThreadUrl(req.body?.url);
    if (!parsedUrl) {
      res.status(400).json({ error: 'Please paste a valid reddit.com thread or comment URL.' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const campaignId = sanitizeRedditId(req.body?.campaignId);
    const title =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 280)
        : `r/${parsedUrl.subreddit} thread`;
    const snippet = typeof req.body?.snippet === 'string' ? req.body.snippet.trim().slice(0, 800) : '';
    const promoPolicy: RedditPromoPolicy =
      req.body?.promoPolicy === 'promo_friendly' ||
      req.body?.promoPolicy === 'moderate' ||
      req.body?.promoPolicy === 'strict'
        ? req.body.promoPolicy
        : 'unknown';
    const now = new Date().toISOString();

    const existing = sqlite
      .prepare('SELECT * FROM reddit_opportunities WHERE workspace_id = ? AND canonical_post_id = ?')
      .get(wsId, parsedUrl.canonicalPostId) as Record<string, unknown> | undefined;
    if (existing) {
      res.setHeader('Cache-Control', 'no-store');
      res.json({ opportunity: mapLocalRedditOpportunity(existing), duplicate: true });
      return;
    }
    const id = crypto.randomUUID();
    sqlite
      .prepare(
        `INSERT INTO reddit_opportunities
          (id, workspace_id, campaign_id, canonical_post_id, url, subreddit, promo_policy,
           source_engine, hit_type, target_comment_id, title, snippet, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?, ?, ?, 'shortlisted', ?, ?)`
      )
      .run(
        id,
        wsId,
        campaignId,
        parsedUrl.canonicalPostId,
        parsedUrl.url,
        parsedUrl.subreddit,
        promoPolicy,
        parsedUrl.hitType,
        parsedUrl.targetCommentId,
        title,
        snippet,
        now,
        now
      );
    const row = sqlite
      .prepare('SELECT * FROM reddit_opportunities WHERE id = ? AND workspace_id = ?')
      .get(id, wsId) as Record<string, unknown>;
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({ opportunity: mapLocalRedditOpportunity(row), duplicate: false });
  });

  app.post('/api/reddit/opportunities/:id/snapshot', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const oppId = sanitizeRedditId(req.params.id);
    if (!oppId) {
      res.status(400).json({ error: 'Invalid opportunity ID.' });
      return;
    }
    const parsed = validateThreadSnapshotInput(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const existing = sqlite
      .prepare('SELECT * FROM reddit_opportunities WHERE id = ? AND workspace_id = ?')
      .get(oppId, wsId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Opportunity not found.' });
      return;
    }
    const d = parsed.data;
    const now = new Date().toISOString();
    const curStatus = String(existing.status || 'new');
    const nextStatus = curStatus === 'new' || curStatus === 'shortlisted' ? 'deep_read' : curStatus;
    sqlite
      .prepare(
        `UPDATE reddit_opportunities SET
          title = COALESCE(NULLIF(?, ''), title),
          deep_fetched_at = ?,
          deep_body = ?,
          author_handle = COALESCE(NULLIF(?, ''), author_handle),
          subreddit_rules = ?,
          upvotes = ?,
          comment_count = ?,
          is_locked = ?,
          is_archived = ?,
          status = ?,
          updated_at = ?
         WHERE id = ? AND workspace_id = ?`
      )
      .run(
        d.title || '',
        now,
        d.body,
        d.authorHandle,
        d.subredditRules,
        d.upvotes,
        d.commentCount,
        d.isLocked ? 1 : 0,
        d.isArchived ? 1 : 0,
        nextStatus,
        now,
        oppId,
        wsId
      );

    for (const c of d.comments) {
      sqlite
        .prepare(
          `INSERT INTO reddit_comments
            (id, workspace_id, opportunity_id, comment_id, author_handle, body, score, permalink, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(opportunity_id, comment_id) DO UPDATE SET
            body = excluded.body,
            score = excluded.score,
            author_handle = CASE WHEN excluded.author_handle != '' THEN excluded.author_handle ELSE reddit_comments.author_handle END,
            permalink = CASE WHEN excluded.permalink != '' THEN excluded.permalink ELSE reddit_comments.permalink END`
        )
        .run(
          crypto.randomUUID(),
          wsId,
          oppId,
          c.commentId,
          c.authorHandle,
          c.body,
          c.score,
          c.permalink,
          now
        );
      if (c.authorHandle) {
        upsertLocalRedditLead(wsId, c.authorHandle, oppId);
      }
    }
    if (d.authorHandle) {
      upsertLocalRedditLead(wsId, d.authorHandle, oppId);
    }

    const oppRow = sqlite
      .prepare('SELECT * FROM reddit_opportunities WHERE id = ? AND workspace_id = ?')
      .get(oppId, wsId) as Record<string, unknown>;
    const comments = (
      sqlite
        .prepare(
          'SELECT * FROM reddit_comments WHERE workspace_id = ? AND opportunity_id = ? ORDER BY is_highlighted DESC, intent_score DESC, score DESC'
        )
        .all(wsId, oppId) as Array<Record<string, unknown>>
    ).map(mapLocalRedditComment);
    const leads = (
      sqlite
        .prepare(
          'SELECT * FROM reddit_leads WHERE workspace_id = ? ORDER BY COALESCE(top_intent_score, -1) DESC, updated_at DESC LIMIT 200'
        )
        .all(wsId) as Array<Record<string, unknown>>
    ).map(mapLocalRedditLead);

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      opportunity: mapLocalRedditOpportunity(oppRow),
      comments,
      leads,
    });
  });

  app.post('/api/reddit/opportunities/:id/analyze', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const oppId = sanitizeRedditId(req.params.id);
    if (!oppId) {
      res.status(400).json({ error: 'Invalid opportunity ID.' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const oppRow = sqlite
      .prepare('SELECT * FROM reddit_opportunities WHERE id = ? AND workspace_id = ?')
      .get(oppId, wsId) as Record<string, unknown> | undefined;
    if (!oppRow) {
      res.status(404).json({ error: 'Opportunity not found.' });
      return;
    }
    const opp = mapLocalRedditOpportunity(oppRow);
    if (!opp.deepBody && !opp.snippet) {
      res.status(400).json({ error: 'Read the thread with the extension (or paste text) first.' });
      return;
    }

    let campaign: RedditCampaign | null = null;
    if (opp.campaignId) {
      const cRow = sqlite
        .prepare('SELECT * FROM reddit_campaigns WHERE id = ? AND workspace_id = ?')
        .get(opp.campaignId, wsId) as Record<string, unknown> | undefined;
      if (cRow) campaign = mapLocalRedditCampaign(cRow);
    }
    if (!campaign) {
      const cRow = sqlite
        .prepare('SELECT * FROM reddit_campaigns WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 1')
        .get(wsId) as Record<string, unknown> | undefined;
      if (cRow) campaign = mapLocalRedditCampaign(cRow);
    }
    if (!campaign) {
      res.status(400).json({ error: 'Create a campaign first so AI knows your product context.' });
      return;
    }

    const commentRows = (
      sqlite
        .prepare(
          'SELECT * FROM reddit_comments WHERE workspace_id = ? AND opportunity_id = ? ORDER BY score DESC LIMIT 30'
        )
        .all(wsId, oppId) as Array<Record<string, unknown>>
    ).map(mapLocalRedditComment);

    const aiCfg = await resolveLocalAiConfig(wsId);
    const result = await analyzeRedditThreadWithAi({
      ...aiCfg,
      campaign,
      thread: {
        subreddit: opp.subreddit,
        promoPolicy: opp.promoPolicy,
        title: opp.title,
        body: opp.deepBody || opp.snippet,
        authorHandle: opp.authorHandle,
        subredditRules: opp.subredditRules,
        isLocked: opp.isLocked,
        isArchived: opp.isArchived,
      },
      comments: commentRows.map((c) => ({
        commentId: c.commentId,
        authorHandle: c.authorHandle,
        body: c.body,
        score: c.score,
      })),
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    const a = result.analysis;
    const now = new Date().toISOString();
    sqlite
      .prepare(
        `UPDATE reddit_opportunities SET
          deep_score = ?, deep_verdict = ?, deep_summary = ?, promo_warning = ?, recommended_angle = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ?`
      )
      .run(
        a.deepScore,
        a.deepVerdict,
        a.deepSummary,
        a.promoWarning,
        a.recommendedAngle,
        now,
        oppId,
        wsId
      );

    for (const h of a.commentHighlights) {
      sqlite
        .prepare(
          `UPDATE reddit_comments SET intent_score = ?, intent_reason = ?, is_highlighted = ?
           WHERE workspace_id = ? AND opportunity_id = ? AND comment_id = ?`
        )
        .run(h.intentScore, h.intentReason, h.isHighlighted ? 1 : 0, wsId, oppId, h.commentId);
      const comment = commentRows.find((c) => c.commentId === h.commentId);
      if (comment?.authorHandle && h.intentScore >= 60) {
        upsertLocalRedditLead(wsId, comment.authorHandle, oppId, h.intentScore, h.intentReason);
      }
    }
    if (opp.authorHandle) {
      upsertLocalRedditLead(wsId, opp.authorHandle, oppId, a.deepScore, a.painSummaryForAuthor);
    }

    const updatedOpp = sqlite
      .prepare('SELECT * FROM reddit_opportunities WHERE id = ? AND workspace_id = ?')
      .get(oppId, wsId) as Record<string, unknown>;
    const updatedComments = (
      sqlite
        .prepare(
          'SELECT * FROM reddit_comments WHERE workspace_id = ? AND opportunity_id = ? ORDER BY is_highlighted DESC, intent_score DESC, score DESC'
        )
        .all(wsId, oppId) as Array<Record<string, unknown>>
    ).map(mapLocalRedditComment);
    const leads = (
      sqlite
        .prepare(
          'SELECT * FROM reddit_leads WHERE workspace_id = ? ORDER BY COALESCE(top_intent_score, -1) DESC, updated_at DESC LIMIT 200'
        )
        .all(wsId) as Array<Record<string, unknown>>
    ).map(mapLocalRedditLead);

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      model: result.model,
      opportunity: mapLocalRedditOpportunity(updatedOpp),
      comments: updatedComments,
      leads,
    });
  });

  app.post('/api/reddit/opportunities/:id/draft', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const oppId = sanitizeRedditId(req.params.id);
    if (!oppId) {
      res.status(400).json({ error: 'Invalid opportunity ID.' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const oppRow = sqlite
      .prepare('SELECT * FROM reddit_opportunities WHERE id = ? AND workspace_id = ?')
      .get(oppId, wsId) as Record<string, unknown> | undefined;
    if (!oppRow) {
      res.status(404).json({ error: 'Opportunity not found.' });
      return;
    }
    const opp = mapLocalRedditOpportunity(oppRow);
    let campaign: RedditCampaign | null = null;
    if (opp.campaignId) {
      const cRow = sqlite
        .prepare('SELECT * FROM reddit_campaigns WHERE id = ? AND workspace_id = ?')
        .get(opp.campaignId, wsId) as Record<string, unknown> | undefined;
      if (cRow) campaign = mapLocalRedditCampaign(cRow);
    }
    if (!campaign) {
      const cRow = sqlite
        .prepare('SELECT * FROM reddit_campaigns WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 1')
        .get(wsId) as Record<string, unknown> | undefined;
      if (cRow) campaign = mapLocalRedditCampaign(cRow);
    }
    if (!campaign) {
      res.status(400).json({ error: 'Create a campaign first.' });
      return;
    }

    const surface: RedditReplySurface = req.body?.surface === 'dm' ? 'dm' : 'comment';
    const tone: RedditReplyTone =
      req.body?.tone === 'transparent_founder' || req.body?.tone === 'technical_answer'
        ? req.body.tone
        : 'helpful_peer';
    const language: 'en' | 'zh' = req.body?.language === 'zh' ? 'zh' : 'en';
    const targetCommentId =
      typeof req.body?.commentId === 'string' && req.body.commentId.trim()
        ? req.body.commentId.trim()
        : null;

    let targetComment: RedditCommentItem | null = null;
    if (targetCommentId) {
      const cmRow = sqlite
        .prepare(
          'SELECT * FROM reddit_comments WHERE workspace_id = ? AND opportunity_id = ? AND (id = ? OR comment_id = ?)'
        )
        .get(wsId, oppId, targetCommentId, targetCommentId) as Record<string, unknown> | undefined;
      if (cmRow) targetComment = mapLocalRedditComment(cmRow);
    }

    const aiCfg = await resolveLocalAiConfig(wsId);
    const drafted = await draftRedditReplyWithAi({
      ...aiCfg,
      surface,
      tone,
      language,
      campaign,
      context: {
        subreddit: opp.subreddit,
        promoPolicy: opp.promoPolicy,
        promoWarning: opp.promoWarning,
        recommendedAngle: opp.recommendedAngle,
        threadTitle: opp.title,
        threadBody: opp.deepBody || opp.snippet,
        targetCommentBody: targetComment?.body,
        targetAuthor: targetComment?.authorHandle || opp.authorHandle,
      },
    });
    if (!drafted.ok) {
      res.status(drafted.status).json({ error: drafted.error });
      return;
    }

    const now = new Date().toISOString();
    const draftId = crypto.randomUUID();
    const leadHandle = targetComment?.authorHandle || opp.authorHandle || '';
    const targetUrl =
      surface === 'dm'
        ? buildRedditDmUrl(leadHandle, drafted.draft)
        : targetComment?.permalink || opp.url;
    sqlite
      .prepare(
        `INSERT INTO reddit_reply_drafts
          (id, workspace_id, opportunity_id, comment_id, lead_handle, surface, tone, body, target_url, subreddit, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        draftId,
        wsId,
        oppId,
        targetComment?.commentId || null,
        leadHandle,
        surface,
        tone,
        drafted.draft,
        targetUrl,
        opp.subreddit,
        now,
        now
      );

    if (opp.status === 'new' || opp.status === 'shortlisted' || opp.status === 'deep_read') {
      sqlite
        .prepare("UPDATE reddit_opportunities SET status = 'drafted', updated_at = ? WHERE id = ? AND workspace_id = ?")
        .run(now, oppId, wsId);
    }

    const draftRow = sqlite
      .prepare('SELECT * FROM reddit_reply_drafts WHERE id = ? AND workspace_id = ?')
      .get(draftId, wsId) as Record<string, unknown>;
    const updatedOpp = sqlite
      .prepare('SELECT * FROM reddit_opportunities WHERE id = ? AND workspace_id = ?')
      .get(oppId, wsId) as Record<string, unknown>;
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      model: drafted.model,
      draft: mapLocalRedditDraft(draftRow),
      opportunity: mapLocalRedditOpportunity(updatedOpp),
    });
  });

  app.patch('/api/reddit/opportunities/:id', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const oppId = sanitizeRedditId(req.params.id);
    if (!oppId) {
      res.status(400).json({ error: 'Invalid opportunity ID.' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const existing = sqlite
      .prepare('SELECT * FROM reddit_opportunities WHERE id = ? AND workspace_id = ?')
      .get(oppId, wsId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Opportunity not found.' });
      return;
    }
    const allowedStatuses = new Set([
      'new',
      'shortlisted',
      'deep_read',
      'drafted',
      'filled',
      'published',
      'skipped',
    ]);
    const allowedPolicies = new Set(['promo_friendly', 'moderate', 'strict', 'unknown']);
    const nextStatus =
      typeof req.body?.status === 'string' && allowedStatuses.has(req.body.status)
        ? req.body.status
        : String(existing.status);
    const nextPolicy =
      typeof req.body?.promoPolicy === 'string' && allowedPolicies.has(req.body.promoPolicy)
        ? req.body.promoPolicy
        : String(existing.promo_policy);
    const now = new Date().toISOString();
    sqlite
      .prepare(
        'UPDATE reddit_opportunities SET status = ?, promo_policy = ?, updated_at = ? WHERE id = ? AND workspace_id = ?'
      )
      .run(nextStatus, nextPolicy, now, oppId, wsId);
    const updated = sqlite
      .prepare('SELECT * FROM reddit_opportunities WHERE id = ? AND workspace_id = ?')
      .get(oppId, wsId) as Record<string, unknown>;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ opportunity: mapLocalRedditOpportunity(updated) });
  });

  app.delete('/api/reddit/opportunities/:id', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const oppId = sanitizeRedditId(req.params.id);
    if (!oppId) {
      res.status(400).json({ error: 'Invalid opportunity ID.' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    sqlite
      .prepare('DELETE FROM reddit_opportunities WHERE id = ? AND workspace_id = ?')
      .run(oppId, wsId);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  app.post('/api/reddit/drafts', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const body = typeof req.body?.body === 'string' ? req.body.body.trim().slice(0, 8000) : '';
    if (!body) {
      res.status(400).json({ error: 'Draft body cannot be empty.' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const oppId = sanitizeRedditId(req.body?.opportunityId);
    const commentId = typeof req.body?.commentId === 'string' ? req.body.commentId.trim().slice(0, 60) : null;
    const leadHandle = normalizeRedditHandle(req.body?.leadHandle);
    const surface: RedditReplySurface = req.body?.surface === 'dm' ? 'dm' : 'comment';
    const tone: RedditReplyTone =
      req.body?.tone === 'transparent_founder' || req.body?.tone === 'technical_answer'
        ? req.body.tone
        : 'helpful_peer';
    const rawTargetUrl = req.body?.targetUrl;
    const targetUrl =
      surface === 'dm'
        ? buildRedditDmUrl(leadHandle, body)
        : sanitizeSafeHttpUrl(rawTargetUrl) || '';
    const subreddit = normalizeSubredditName(req.body?.subreddit);
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    sqlite
      .prepare(
        `INSERT INTO reddit_reply_drafts
          (id, workspace_id, opportunity_id, comment_id, lead_handle, surface, tone, body, target_url, subreddit, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, wsId, oppId, commentId, leadHandle, surface, tone, body, targetUrl, subreddit, now, now);
    const row = sqlite
      .prepare('SELECT * FROM reddit_reply_drafts WHERE id = ? AND workspace_id = ?')
      .get(id, wsId) as Record<string, unknown>;
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({ draft: mapLocalRedditDraft(row) });
  });

  app.patch('/api/reddit/drafts/:id', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const id = sanitizeRedditId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid draft ID.' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const existing = sqlite
      .prepare('SELECT * FROM reddit_reply_drafts WHERE id = ? AND workspace_id = ?')
      .get(id, wsId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Draft not found.' });
      return;
    }
    const nextBody =
      typeof req.body?.body === 'string' && req.body.body.trim()
        ? req.body.body.trim().slice(0, 8000)
        : String(existing.body || '');
    const now = new Date().toISOString();
    const markFilled = Boolean(req.body?.markFilled);
    const markPublished = Boolean(req.body?.markPublished);
    const nextFilledAt = markFilled ? now : existing.filled_at ? String(existing.filled_at) : null;
    const nextPublishedAt = markPublished
      ? now
      : existing.published_at
        ? String(existing.published_at)
        : null;
    let nextPublishedUrl = existing.published_url ? String(existing.published_url) : null;
    if (typeof req.body?.publishedUrl === 'string' && req.body.publishedUrl.trim()) {
      const safe = sanitizeSafeHttpUrl(req.body.publishedUrl);
      if (!safe) {
        res.status(400).json({ error: 'Published URL must be a valid http/https URL.' });
        return;
      }
      nextPublishedUrl = safe;
    }

    sqlite
      .prepare(
        `UPDATE reddit_reply_drafts SET
          body = ?, filled_at = ?, published_at = ?, published_url = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ?`
      )
      .run(nextBody, nextFilledAt, nextPublishedAt, nextPublishedUrl, now, id, wsId);

    const linkedOppId = existing.opportunity_id ? String(existing.opportunity_id) : null;
    if (linkedOppId && (markPublished || markFilled)) {
      const oppStatus = markPublished ? 'published' : 'filled';
      sqlite
        .prepare('UPDATE reddit_opportunities SET status = ?, updated_at = ? WHERE id = ? AND workspace_id = ?')
        .run(oppStatus, now, linkedOppId, wsId);
    }

    const updated = sqlite
      .prepare('SELECT * FROM reddit_reply_drafts WHERE id = ? AND workspace_id = ?')
      .get(id, wsId) as Record<string, unknown>;
    const allDrafts = (
      sqlite
        .prepare('SELECT * FROM reddit_reply_drafts WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 200')
        .all(wsId) as Array<Record<string, unknown>>
    ).map(mapLocalRedditDraft);

    res.setHeader('Cache-Control', 'no-store');
    res.json({ draft: mapLocalRedditDraft(updated), pacing: computeLocalRedditPacing(allDrafts) });
  });

  app.patch('/api/reddit/leads/:id', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const ctx = await getAuthedContext(req);
    if (!ctx) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const id = sanitizeRedditId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid lead ID.' });
      return;
    }
    const wsId = ensureLocalMediaSchemaAndWorkspace(ctx.user);
    const existing = sqlite
      .prepare('SELECT * FROM reddit_leads WHERE id = ? AND workspace_id = ?')
      .get(id, wsId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    const allowedStatuses = new Set(['discovered', 'queued', 'contacted', 'replied', 'ignored']);
    const nextStatus =
      typeof req.body?.status === 'string' && allowedStatuses.has(req.body.status)
        ? req.body.status
        : String(existing.status);
    const nextNotes =
      typeof req.body?.notes === 'string'
        ? req.body.notes.trim().slice(0, 1000)
        : String(existing.notes || '');
    const now = new Date().toISOString();
    sqlite
      .prepare('UPDATE reddit_leads SET status = ?, notes = ?, updated_at = ? WHERE id = ? AND workspace_id = ?')
      .run(nextStatus, nextNotes, now, id, wsId);
    const updated = sqlite
      .prepare('SELECT * FROM reddit_leads WHERE id = ? AND workspace_id = ?')
      .get(id, wsId) as Record<string, unknown>;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ lead: mapLocalRedditLead(updated) });
  });

  // API 404 fallback
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  if (!IS_PROD) {
    const viteReadyPromise = (async () => {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      return vite.middlewares;
    })().catch((err) => {
      console.error('Failed to initialize Vite dev middleware:', err);
      process.exit(1);
    });

    app.use((req, res, next) => {
      viteReadyPromise.then((middlewares) => middlewares(req, res, next), next);
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const assetsDir = path.resolve(distDir, 'assets');
    app.use(
      '/assets',
      express.static(assetsDir, {
        maxAge: '365d',
        immutable: true,
      })
    );
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`PostRouter server listening on http://localhost:${PORT} (better-auth ready)`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PostRouter server:', err);
  process.exit(1);
});
