// PostRouter — Cloudflare Worker Entry (D1 + R2 + KV + Static Assets + Cron)
// Uses minimal structural interfaces so `tsc --noEmit` works cleanly without global Workers types.
import { betterAuth } from 'better-auth';
import { bearer } from 'better-auth/plugins';
import {
  buildRedditComposerUrl,
  DEFAULT_SELECTOR_CONFIGS,
  isSupportedPlatform,
  PLATFORM_COMPOSER_URLS,
} from '../shared/defaultSelectors';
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
} from '../shared/deepseekAssist';
import { decryptAiSecret, encryptAiSecret, maskAiApiKey } from '../shared/aiCrypto';
import { fetchNewsFeed, validateFeedFetchRequest } from '../shared/newsFeeds';
import { runFeedCurationPipeline, validateFeedCurateRequest } from '../shared/feedCuration';
import {
  ANALYTICS_RETENTION_DAYS,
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
} from '../shared/analytics';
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
} from '../shared/payments';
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
} from '../shared/redditCampaigns';
import { fetchGithubStats } from '../shared/githubStats';
import {
  ADMIN_STACK_INFO,
  ALLOWED_MEDIA_MIME_TYPES,
  DEMO_EMAIL,
  DEMO_NAME,
  MAX_MEDIA_BYTES,
  MAX_WORKSPACE_BYTES,
  getMediaTypeFromMime,
  isBlockedSignupPath,
  isDemoEnabled as isSharedDemoEnabled,
  isEmailAuthPath,
  isSignupDisabled,
  mapMediaRow,
  normalizeRole,
  parseAdminEmails,
  parseExternalVideoUrl,
  parseMediaMime,
  resolveServedMediaContentType,
  sanitizeFilename,
  sanitizeVideoTitle,
  userWorkspaceId,
  validateAndSanitizeWorkspaceState,
  validateAvatarImage,
  type UserRole,
} from '../shared/serverCommon';

const isDemoEnabled = (value?: string): boolean => isSharedDemoEnabled(value, false);

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  all<T = unknown>(): Promise<{ results: T[] }>;
  first<T = unknown>(): Promise<T | null>;
  run(): Promise<{ success: boolean }>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

interface R2Bucket {
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | ReadableStream | string,
    options?: {
      httpMetadata?: { contentType?: string; contentDisposition?: string };
      customMetadata?: Record<string, string>;
    }
  ): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
  get(key: string): Promise<{ body: ReadableStream | null; httpEtag?: string; httpMetadata?: { contentType?: string } } | null>;
}

interface KVNamespace {
  get(key: string, type: 'text'): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

interface ScheduledController {
  cron: string;
  scheduledTime: number;
}

export interface Env {
  APP_NAME: string;
  DB?: D1Database;
  MEDIA_BUCKET?: R2Bucket;
  SELECTORS_KV?: KVNamespace;
  ASSETS: AssetsBinding;
  CRON_SECRET?: string;
  BETTER_AUTH_SECRET?: string;
  APP_URL?: string;
  DEMO_LOGIN_ENABLED?: string;
  DISABLE_SIGNUP?: string;
  ADMIN_EMAILS?: string;
  GITHUB_TOKEN?: string;
}

const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_PREFIX = 'pbkdf2-sha256';

let mediaSchemaReady = false;
const knownWorkerWorkspaceIds = new Set<string>();
const MAX_KNOWN_WORKSPACES_CACHE = 2000;

async function ensureWorkerMediaSchemaAndWorkspace(
  db: D1Database,
  user: { id: string; name: string; role: UserRole }
): Promise<string> {
  if (!mediaSchemaReady) {
    await db.prepare(
      `CREATE TABLE IF NOT EXISTS workspaces (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        owner_name TEXT NOT NULL DEFAULT '',
        owner_role TEXT NOT NULL DEFAULT 'Marketing Manager',
        timezone TEXT NOT NULL DEFAULT 'UTC',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`
    ).run();
    await db.prepare(
      `CREATE TABLE IF NOT EXISTS media_assets (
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
      )`
    ).run();
    // Idempotently upgrade pre-existing D1 media_assets tables with external video columns.
    const cols = await db
      .prepare("SELECT name FROM pragma_table_info('media_assets')")
      .all<{ name: string }>();
    const colNames = new Set(cols.results.map((c) => c.name));
    if (!colNames.has('external_provider')) {
      await db.prepare('ALTER TABLE media_assets ADD COLUMN external_provider TEXT').run();
    }
    if (!colNames.has('external_url')) {
      await db.prepare('ALTER TABLE media_assets ADD COLUMN external_url TEXT').run();
    }
    await db.prepare(
      `CREATE TABLE IF NOT EXISTS workspace_snapshots (
        workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
        state_json TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`
    ).run();
    await db.prepare(
      `CREATE TABLE IF NOT EXISTS handoff_sessions (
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
      )`
    ).run();
    await db.prepare(
      `CREATE TABLE IF NOT EXISTS handoff_events (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        handoff_id TEXT NOT NULL,
        variant_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        meta_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`
    ).run();
    await db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_media_assets_ws_deleted_created
       ON media_assets(workspace_id, deleted_at, created_at)`
    ).run();
    await db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_handoff_sessions_ws_consumed_expires
       ON handoff_sessions(workspace_id, consumed_at, expires_at)`
    ).run();
    await db.prepare(
      `CREATE TABLE IF NOT EXISTS workspace_ai_settings (
        workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
        provider TEXT NOT NULL DEFAULT 'deepseek' CHECK (provider IN ('deepseek', 'openai', 'claude', 'gemini', 'custom')),
        base_url TEXT NOT NULL DEFAULT 'https://api.deepseek.com/chat/completions',
        model TEXT NOT NULL DEFAULT 'deepseek-flash',
        api_key_encrypted TEXT,
        api_key_hint TEXT,
        updated_by TEXT,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`
    ).run();
    const aiTableRow = await db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'workspace_ai_settings'")
      .first<{ sql: string | null }>();
    if (aiTableRow?.sql && !aiTableRow.sql.includes("'claude'")) {
      await db.prepare(
        `CREATE TABLE IF NOT EXISTS workspace_ai_settings_v2 (
          workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
          provider TEXT NOT NULL DEFAULT 'deepseek' CHECK (provider IN ('deepseek', 'openai', 'claude', 'gemini', 'custom')),
          base_url TEXT NOT NULL DEFAULT 'https://api.deepseek.com/chat/completions',
          model TEXT NOT NULL DEFAULT 'deepseek-flash',
          api_key_encrypted TEXT,
          api_key_hint TEXT,
          updated_by TEXT,
          updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        )`
      ).run();
      await db.prepare(
        `INSERT OR IGNORE INTO workspace_ai_settings_v2
          (workspace_id, provider, base_url, model, api_key_encrypted, api_key_hint, updated_by, updated_at)
         SELECT workspace_id, provider, base_url, model, api_key_encrypted, api_key_hint, updated_by, updated_at
         FROM workspace_ai_settings`
      ).run();
      await db.prepare('DROP TABLE workspace_ai_settings').run();
      await db.prepare('ALTER TABLE workspace_ai_settings_v2 RENAME TO workspace_ai_settings').run();
    }
    await db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_handoff_events_handoff_id
       ON handoff_events(handoff_id)`
    ).run();
    await db.prepare(
      `CREATE TABLE IF NOT EXISTS analytics_sites (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        domain TEXT NOT NULL,
        site_key TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`
    ).run();
    await db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_analytics_sites_workspace
       ON analytics_sites(workspace_id, created_at DESC)`
    ).run();
    await db.prepare(
      `CREATE TABLE IF NOT EXISTS analytics_events (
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
      )`
    ).run();
    await db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_analytics_events_site_created
       ON analytics_events(site_id, created_at DESC)`
    ).run();
    await db.prepare(
      `CREATE TABLE IF NOT EXISTS workspace_payment_settings (
        workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
        cache_ttl_minutes INTEGER NOT NULL DEFAULT 120 CHECK (cache_ttl_minutes >= 0 AND cache_ttl_minutes <= 1440),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`
    ).run();
    await db.prepare(
      `CREATE TABLE IF NOT EXISTS payment_connections (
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
      )`
    ).run();
    await db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_payment_connections_workspace
       ON payment_connections(workspace_id, created_at DESC)`
    ).run();
    await db.prepare(
      `CREATE TABLE IF NOT EXISTS payment_webhook_subscriptions (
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
      )`
    ).run();
    await db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_payment_webhook_subs_conn
       ON payment_webhook_subscriptions(connection_id, status)`
    ).run();
    await db.prepare(
      `CREATE TABLE IF NOT EXISTS reddit_search_keys (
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
      )`
    ).run();
    await db.prepare(
      `CREATE TABLE IF NOT EXISTS reddit_campaigns (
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
      )`
    ).run();
    await db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_reddit_campaigns_workspace
       ON reddit_campaigns(workspace_id, created_at DESC)`
    ).run();
    await db.prepare(
      `CREATE TABLE IF NOT EXISTS reddit_opportunities (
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
      )`
    ).run();
    await db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_reddit_opps_workspace
       ON reddit_opportunities(workspace_id, status, updated_at DESC)`
    ).run();
    await db.prepare(
      `CREATE TABLE IF NOT EXISTS reddit_comments (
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
      )`
    ).run();
    await db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_reddit_comments_opp
       ON reddit_comments(opportunity_id, is_highlighted DESC)`
    ).run();
    await db.prepare(
      `CREATE TABLE IF NOT EXISTS reddit_leads (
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
      )`
    ).run();
    await db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_reddit_leads_workspace
       ON reddit_leads(workspace_id, top_intent_score DESC)`
    ).run();
    await db.prepare(
      `CREATE TABLE IF NOT EXISTS reddit_reply_drafts (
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
      )`
    ).run();
    await db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_reddit_drafts_workspace
       ON reddit_reply_drafts(workspace_id, updated_at DESC)`
    ).run();
    try {
      await db.prepare(
        "ALTER TABLE reddit_opportunities ADD COLUMN discovery_source TEXT NOT NULL DEFAULT ''"
      ).run();
    } catch {
      // column already exists
    }
    mediaSchemaReady = true;
  }
  const wsId = userWorkspaceId(user.id);
  if (!knownWorkerWorkspaceIds.has(wsId)) {
    await db
      .prepare(
        'INSERT OR IGNORE INTO workspaces (id, name, owner_name, owner_role, timezone) VALUES (?1, ?2, ?3, ?4, ?5)'
      )
      .bind(wsId, '', user.name, user.role === 'admin' ? 'Admin' : 'Member', 'UTC')
      .run();
    if (knownWorkerWorkspaceIds.size >= MAX_KNOWN_WORKSPACES_CACHE) {
      knownWorkerWorkspaceIds.clear();
    }
    knownWorkerWorkspaceIds.add(wsId);
  }
  return wsId;
}

let handoffSchemaReady = false;

async function ensureWorkerHandoffSchema(db: D1Database, force = false): Promise<void> {
  if (handoffSchemaReady && !force) return;
  await db.prepare(
    `CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      owner_name TEXT NOT NULL DEFAULT '',
      owner_role TEXT NOT NULL DEFAULT 'Marketing Manager',
      timezone TEXT NOT NULL DEFAULT 'UTC',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )`
  ).run();
  await db.prepare(
    `CREATE TABLE IF NOT EXISTS handoff_sessions (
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
    )`
  ).run();
  await db.prepare(
    `CREATE TABLE IF NOT EXISTS handoff_events (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      handoff_id TEXT NOT NULL,
      variant_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      meta_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )`
  ).run();
  handoffSchemaReady = true;
}



let roleColumnReady = false;

async function ensureWorkerRoleColumn(db: D1Database): Promise<void> {
  if (roleColumnReady) return;
  const cols = await db
    .prepare("SELECT name FROM pragma_table_info('user')")
    .all<{ name: string }>();
  if (cols.results.length === 0) {
    throw new Error('no such table: user');
  }
  const hasRole = cols.results.some((c) => c.name === 'role');
  if (!hasRole) {
    await db
      .prepare('ALTER TABLE "user" ADD COLUMN "role" TEXT NOT NULL DEFAULT \'user\'')
      .run();
  }
  roleColumnReady = true;
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

function normalizeOrigin(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function isSameHostOrigin(request: Request, url: URL): boolean {
  if (request.headers.get('x-requested-with') === 'PostRouter') return true;
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try {
    return new URL(origin).host === url.host;
  } catch {
    return false;
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) return null;
  const buffer = new ArrayBuffer(hex.length / 2);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < a.byteLength; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function derivePbkdf2Bits(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number
): Promise<Uint8Array<ArrayBuffer>> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password.normalize('NFKC')),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return new Uint8Array(bits);
}

// Native Web Crypto PBKDF2-SHA256 keeps password hashing fast and low-memory inside Workers isolates.
async function hashPasswordWebCrypto(password: string): Promise<string> {
  const salt = new Uint8Array(new ArrayBuffer(16));
  crypto.getRandomValues(salt);
  const derived = await derivePbkdf2Bits(password, salt, PBKDF2_ITERATIONS);
  return `${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(derived)}`;
}

async function verifyPasswordWebCrypto({
  hash,
  password,
}: {
  hash: string;
  password: string;
}): Promise<boolean> {
  const parts = hash.split('$');
  if (parts.length !== 4 || parts[0] !== PBKDF2_PREFIX) return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > PBKDF2_ITERATIONS) {
    return false;
  }
  const salt = hexToBytes(parts[2]);
  const expected = hexToBytes(parts[3]);
  if (!salt || !expected) return false;
  const actual = await derivePbkdf2Bits(password, salt, iterations);
  return constantTimeEqual(actual, expected);
}

async function deriveDemoPassword(secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`postrouter-demo:${DEMO_EMAIL}`));
  return bytesToHex(new Uint8Array(sig));
}

function createWorkerAuth(env: Env, url: URL) {
  const configuredOrigin = normalizeOrigin(env.APP_URL);
  const trustedOrigins = configuredOrigin && configuredOrigin !== url.origin
    ? [url.origin, configuredOrigin]
    : [url.origin];
  const isHttps = url.protocol === 'https:';
  // Only use SameSite=None; Partitioned inside cross-site preview iframes (*.run.app).
  // First-party HTTPS domains (e.g. postrouter.simplecoder.dev) should use SameSite=Lax
  // so cookies reliably persist across refreshes in all browsers and privacy modes.
  const isEmbeddedPreview = isHttps && url.hostname.toLowerCase().endsWith('.run.app');

  return betterAuth({
    database: env.DB as unknown as Parameters<typeof betterAuth>[0]['database'],
    secret: env.BETTER_AUTH_SECRET,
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
    baseURL: configuredOrigin || url.origin,
    trustedOrigins,
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      password: {
        hash: hashPasswordWebCrypto,
        verify: verifyPasswordWebCrypto,
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    plugins: [bearer()],
    advanced: {
      cookiePrefix: 'postrouter',
      useSecureCookies: isHttps,
      defaultCookieAttributes: isEmbeddedPreview
        ? {
            httpOnly: true,
            secure: true,
            sameSite: 'none',
            partitioned: true,
          }
        : {
            httpOnly: true,
            secure: isHttps,
            sameSite: 'lax',
          },
    },
  });
}

async function resolveAndSyncWorkerRole(
  env: Env,
  userId: string,
  email: string,
  currentRole?: unknown
): Promise<UserRole> {
  const adminEmails = parseAdminEmails(env.ADMIN_EMAILS);
  const emailLower = email.toLowerCase();
  if (env.DB && adminEmails.has(emailLower) && currentRole !== 'admin') {
    await env.DB.prepare('UPDATE "user" SET "role" = ?1, "updatedAt" = ?2 WHERE "id" = ?3')
      .bind('admin', new Date().toISOString(), userId)
      .run();
    return 'admin';
  }
  if (!env.DB) return normalizeRole(currentRole);
  const row = await env.DB.prepare('SELECT "role" FROM "user" WHERE "id" = ?1')
    .bind(userId)
    .first<{ role?: string }>();
  return normalizeRole(row?.role ?? currentRole);
}

interface WorkerAuthedContext {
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

interface WorkerBooleanSettingState {
  enabled: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
}

let workerAppSettingsReady = false;
async function ensureWorkerAppSettingsTable(db: D1Database): Promise<void> {
  if (workerAppSettingsReady) return;
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_by TEXT,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`
    )
    .run();
  workerAppSettingsReady = true;
}

async function getWorkerBooleanSetting(
  env: Env,
  key: string,
  envDefault: boolean
): Promise<WorkerBooleanSettingState> {
  if (!env.DB) {
    return { enabled: envDefault, updatedBy: null, updatedAt: null };
  }
  await ensureWorkerAppSettingsTable(env.DB);
  const row = await env.DB.prepare(
    'SELECT value_json, updated_by, updated_at FROM app_settings WHERE key = ?1'
  )
    .bind(key)
    .first<{ value_json: string; updated_by: string | null; updated_at: string | null }>();
  if (!row) {
    return { enabled: envDefault, updatedBy: null, updatedAt: null };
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
    // ignore malformed value_json and fall back to env default
  }
  return { enabled: envDefault, updatedBy: null, updatedAt: null };
}

async function setWorkerBooleanSetting(
  db: D1Database,
  key: string,
  enabled: boolean,
  updatedBy: string
): Promise<WorkerBooleanSettingState> {
  await ensureWorkerAppSettingsTable(db);
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO app_settings (key, value_json, updated_by, updated_at)
       VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT(key) DO UPDATE SET
         value_json = excluded.value_json,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`
    )
    .bind(key, JSON.stringify({ enabled }), updatedBy, now)
    .run();
  return {
    enabled,
    updatedBy,
    updatedAt: now,
  };
}

async function getWorkerDemoAccessState(env: Env): Promise<WorkerBooleanSettingState> {
  return getWorkerBooleanSetting(env, 'demo_login_enabled', isDemoEnabled(env.DEMO_LOGIN_ENABLED));
}

async function getWorkerSignupAccessState(env: Env): Promise<WorkerBooleanSettingState> {
  return getWorkerBooleanSetting(env, 'signup_enabled', !isSignupDisabled(env.DISABLE_SIGNUP));
}

async function setWorkerSignupAccessEnabled(
  db: D1Database,
  enabled: boolean,
  updatedBy: string
): Promise<WorkerBooleanSettingState> {
  return setWorkerBooleanSetting(db, 'signup_enabled', enabled, updatedBy);
}

async function setWorkerDemoAccessEnabled(
  db: D1Database,
  enabled: boolean,
  updatedBy: string
): Promise<WorkerBooleanSettingState> {
  const next = await setWorkerBooleanSetting(db, 'demo_login_enabled', enabled, updatedBy);

  if (!enabled) {
    await db
      .prepare('DELETE FROM "session" WHERE "userId" IN (SELECT "id" FROM "user" WHERE LOWER("email") = ?1)')
      .bind(DEMO_EMAIL)
      .run();
  }

  return next;
}

async function getWorkerAuthedContext(
  request: Request,
  env: Env,
  url: URL
): Promise<WorkerAuthedContext | null> {
  if (!env.DB || !env.BETTER_AUTH_SECRET) return null;
  try {
    await ensureWorkerRoleColumn(env.DB);
    const auth = createWorkerAuth(env, url);
    const session = await auth.api.getSession({ headers: request.headers });
    if (!session) return null;
    if (session.user.email.toLowerCase() === DEMO_EMAIL) {
      const demoState = await getWorkerDemoAccessState(env);
      if (!demoState.enabled) {
        return null;
      }
    }
    const role = await resolveAndSyncWorkerRole(
      env,
      session.user.id,
      session.user.email,
      (session.user as { role?: unknown }).role
    );
    const row = await env.DB.prepare(
      'SELECT "id", "name", "email", "image", "emailVerified" FROM "user" WHERE "id" = ?1'
    )
      .bind(session.user.id)
      .first<{
        id: string;
        name: string;
        email: string;
        image: string | null;
        emailVerified: number;
      }>();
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
  } catch (err) {
    console.error('getWorkerAuthedContext failed:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

function buildAuthSessionResponse(result: {
  headers: Headers;
  response: { user: Record<string, unknown>; token?: string | null };
}, roleOverride?: UserRole): Response {
  const outHeaders = new Headers({
    'content-type': 'application/json; charset=utf-8',
  });
  const maybeGetSetCookie = result.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof maybeGetSetCookie.getSetCookie === 'function') {
    for (const c of maybeGetSetCookie.getSetCookie()) {
      outHeaders.append('set-cookie', c);
    }
  } else {
    const single = result.headers.get('set-cookie');
    if (single) outHeaders.append('set-cookie', single);
  }
  const token = result.headers.get('set-auth-token') || result.response.token || null;
  if (token) {
    outHeaders.set('set-auth-token', token);
  }
  const userPayload = roleOverride
    ? { ...result.response.user, role: roleOverride }
    : result.response.user;
  return new Response(
    JSON.stringify({ user: userPayload, token }),
    { status: 200, headers: outHeaders }
  );
}

function classifyAuthError(err: unknown): { status: number; error: string; code: string } {
  const message = err instanceof Error ? err.message : String(err);
  const lower = message.toLowerCase();
  if (lower.includes('no such table') || lower.includes('missing table')) {
    return {
      status: 503,
      code: 'D1_SCHEMA_MISSING',
      error: 'Database tables are missing in D1. Run `bun run db:migrate:remote` and retry.',
    };
  }
  if (
    lower.includes('schema mismatch') ||
    lower.includes('no such column') ||
    lower.includes('has no column named') ||
    lower.includes('missing column')
  ) {
    return {
      status: 503,
      code: 'D1_SCHEMA_MISMATCH',
      error: 'Database schema is out of date in D1. Run `bun run db:migrate:remote` and retry.',
    };
  }
  if (lower.includes('secret')) {
    return {
      status: 500,
      code: 'AUTH_SECRET_ERROR',
      error: 'Auth secret configuration error. Verify BETTER_AUTH_SECRET in Cloudflare.',
    };
  }
  if (lower.includes('failed to create user')) {
    return {
      status: 500,
      code: 'FAILED_TO_CREATE_USER',
      error: 'Unable to create demo user in D1. Verify `db/schema.sql` is applied.',
    };
  }
  if (lower.includes('invalid email or password')) {
    return {
      status: 500,
      code: 'INVALID_DEMO_CREDENTIALS',
      error: 'Demo credentials could not be verified. Check BETTER_AUTH_SECRET and D1.',
    };
  }
  if (lower.includes('pbkdf2') || lower.includes('subtle') || lower.includes('derivebits')) {
    return {
      status: 500,
      code: 'CRYPTO_ERROR',
      error: 'Web Crypto password hashing failed in Worker runtime.',
    };
  }
  if (lower.includes('origin')) {
    return {
      status: 403,
      code: 'ORIGIN_ERROR',
      error: 'Request origin mismatch. Check APP_URL in Cloudflare.',
    };
  }
  const name = err instanceof Error && /^[A-Za-z0-9_]+$/.test(err.name) ? err.name : 'DEMO_AUTH_ERROR';
  return {
    status: 500,
    code: name,
    error: 'Unable to start demo session. Check Worker logs for details.',
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Better Auth routes backed by Cloudflare D1
    if (url.pathname.startsWith('/api/auth/')) {
      const [demoAccess, signupAccess] = await Promise.all([
        getWorkerDemoAccessState(env),
        getWorkerSignupAccessState(env),
      ]);
      const demoLoginEnabled = demoAccess.enabled;
      const signupEnabled = signupAccess.enabled;

      if (url.pathname === '/api/auth/config') {
        return jsonResponse(
          {
            provider: 'better-auth',
            demoLoginEnabled,
            signupEnabled,
            demoEmail: demoLoginEnabled ? DEMO_EMAIL : null,
            demoName: demoLoginEnabled ? DEMO_NAME : null,
          },
          200,
          { 'cache-control': 'no-store' }
        );
      }

      if (!signupEnabled && isBlockedSignupPath(url.pathname)) {
        return jsonResponse(
          { error: 'Public registration is disabled by an administrator.' },
          403
        );
      }

      if (!demoLoginEnabled && request.method === 'POST' && isEmailAuthPath(url.pathname)) {
        const contentType = request.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          try {
            const body = (await request.clone().json()) as { email?: unknown };
            if (typeof body?.email === 'string' && body.email.trim().toLowerCase() === DEMO_EMAIL) {
              return jsonResponse({ error: 'Demo login is disabled in this environment.' }, 403);
            }
          } catch {
            // Let Better Auth handle malformed JSON payloads.
          }
        }
      }

      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse(
          { error: 'Configure D1 binding (DB) and BETTER_AUTH_SECRET to enable Worker auth.' },
          503
        );
      }

      const auth = createWorkerAuth(env, url);

      if (url.pathname === '/api/auth/demo' && request.method === 'POST') {
        if (!demoLoginEnabled) {
          return jsonResponse({ error: 'Demo login is disabled in this environment.' }, 403);
        }
        if (!isSameHostOrigin(request, url)) {
          return jsonResponse({ error: 'Invalid request origin.' }, 403);
        }
        try {
          await ensureWorkerRoleColumn(env.DB);
          const demoPassword = await deriveDemoPassword(env.BETTER_AUTH_SECRET);
          const existing = await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1')
            .bind(DEMO_EMAIL)
            .first<{ id: string }>();

          if (!existing) {
            try {
              const created = await auth.api.signUpEmail({
                body: {
                  email: DEMO_EMAIL,
                  password: demoPassword,
                  name: DEMO_NAME,
                },
                returnHeaders: true,
              });
              const role = await resolveAndSyncWorkerRole(
                env,
                created.response.user.id,
                created.response.user.email,
                (created.response.user as { role?: unknown }).role
              );
              return buildAuthSessionResponse(
                created as { headers: Headers; response: { user: Record<string, unknown>; token?: string | null } },
                role
              );
            } catch (signupErr) {
              // If a concurrent request just created the demo user, fall through to sign-in.
              const retryRow = await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1')
                .bind(DEMO_EMAIL)
                .first<{ id: string }>();
              if (!retryRow) throw signupErr;
            }
          }

          let result;
          try {
            result = await auth.api.signInEmail({
              body: { email: DEMO_EMAIL, password: demoPassword },
              returnHeaders: true,
            });
          } catch {
            // Re-sync demo credential (or link missing account row) if secret rotated or prior signup was partial.
            const row = await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1')
              .bind(DEMO_EMAIL)
              .first<{ id: string }>();
            if (!row) throw new Error('Demo user missing');
            const ctx = await auth.$context;
            const hashed = await ctx.password.hash(demoPassword);
            const accountRow = await env.DB.prepare(
              'SELECT id FROM "account" WHERE userId = ?1 AND providerId = ?2'
            )
              .bind(row.id, 'credential')
              .first<{ id: string }>();

            if (accountRow) {
              await ctx.internalAdapter.updatePassword(row.id, hashed);
            } else {
              await ctx.internalAdapter.linkAccount({
                userId: row.id,
                providerId: 'credential',
                accountId: row.id,
                password: hashed,
              });
            }

            result = await auth.api.signInEmail({
              body: { email: DEMO_EMAIL, password: demoPassword },
              returnHeaders: true,
            });
          }

          const role = await resolveAndSyncWorkerRole(
            env,
            result.response.user.id,
            result.response.user.email,
            (result.response.user as { role?: unknown }).role
          );
          return buildAuthSessionResponse(
            result as { headers: Headers; response: { user: Record<string, unknown>; token?: string | null } },
            role
          );
        } catch (err) {
          const safeMessage = err instanceof Error ? err.message : String(err);
          console.error('Demo sign-in failed:', safeMessage);
          const classified = classifyAuthError(err);
          return jsonResponse({ error: classified.error, code: classified.code }, classified.status);
        }
      }

      try {
        await ensureWorkerRoleColumn(env.DB);
      } catch (err) {
        console.error('Auth schema check failed:', err instanceof Error ? err.message : String(err));
        const classified = classifyAuthError(err);
        return jsonResponse({ error: classified.error, code: classified.code }, classified.status);
      }

      return auth.handler(request);
    }

    // Authenticated session & authoritative role endpoint
    if (url.pathname === '/api/me' && request.method === 'GET') {
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'Auth is not configured.' }, 503, { 'cache-control': 'no-store' });
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401, { 'cache-control': 'no-store' });
      }
      return jsonResponse(
        {
          user: ctx.user,
          session: {
            id: ctx.sessionId,
            expiresAt: ctx.expiresAt,
          },
        },
        200,
        { 'cache-control': 'no-store' }
      );
    }

    // Update signed-in user's display name and avatar (role cannot be changed here)
    if (url.pathname === '/api/profile' && request.method === 'PATCH') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'Auth is not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      let body: { name?: unknown; image?: unknown } = {};
      try {
        body = (await request.json()) as { name?: unknown; image?: unknown };
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
      }
      const nextName = typeof body.name === 'string' ? body.name.trim() : ctx.user.name;
      if (nextName.length < 1 || nextName.length > 80) {
        return jsonResponse({ error: 'Display name must be between 1 and 80 characters.' }, 400);
      }
      let nextImage = ctx.user.image;
      if ('image' in body) {
        const validated = validateAvatarImage(body.image);
        if (!validated.ok) {
          return jsonResponse({ error: validated.error }, 400);
        }
        nextImage = validated.value;
      }
      await env.DB.prepare('UPDATE "user" SET "name" = ?1, "image" = ?2, "updatedAt" = ?3 WHERE "id" = ?4')
        .bind(nextName, nextImage, new Date().toISOString(), ctx.user.id)
        .run();
      return jsonResponse({
        user: {
          ...ctx.user,
          name: nextName,
          image: nextImage,
        },
      });
    }

    // Admin-only deployment stack metadata (never exposed to non-admin users)
    if (url.pathname === '/api/admin/stack' && request.method === 'GET') {
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      if (ctx.user.role !== 'admin') {
        return jsonResponse({ error: 'Admin access required.' }, 403);
      }
      return jsonResponse(ADMIN_STACK_INFO);
    }

    // Admin-only demo account access control (read + toggle persisted in app_settings)
    if (url.pathname === '/api/admin/demo-access' && request.method === 'GET') {
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401, { 'cache-control': 'no-store' });
      }
      if (ctx.user.role !== 'admin') {
        return jsonResponse({ error: 'Admin access required.' }, 403, { 'cache-control': 'no-store' });
      }
      const state = await getWorkerDemoAccessState(env);
      return jsonResponse(
        {
          enabled: state.enabled,
          demoEmail: DEMO_EMAIL,
          updatedBy: state.updatedBy,
          updatedAt: state.updatedAt,
        },
        200,
        { 'cache-control': 'no-store' }
      );
    }

    if (url.pathname === '/api/admin/demo-access' && request.method === 'PATCH') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'Auth database is not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      if (ctx.user.role !== 'admin') {
        return jsonResponse({ error: 'Admin access required.' }, 403);
      }
      let body: { enabled?: unknown } = {};
      try {
        body = (await request.json()) as { enabled?: unknown };
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
      }
      if (typeof body.enabled !== 'boolean') {
        return jsonResponse({ error: 'enabled must be a boolean.' }, 400);
      }
      if (ctx.user.email.toLowerCase() === DEMO_EMAIL && body.enabled === false) {
        return jsonResponse(
          { error: 'Sign in with a personal admin account before disabling the demo account.' },
          400
        );
      }
      const state = await setWorkerDemoAccessEnabled(env.DB, body.enabled, ctx.user.email);
      return jsonResponse(
        {
          ok: true,
          enabled: state.enabled,
          demoEmail: DEMO_EMAIL,
          updatedBy: state.updatedBy,
          updatedAt: state.updatedAt,
        },
        200,
        { 'cache-control': 'no-store' }
      );
    }

    // Admin-only public registration control (read + toggle persisted in app_settings)
    if (url.pathname === '/api/admin/signup-access' && request.method === 'GET') {
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401, { 'cache-control': 'no-store' });
      }
      if (ctx.user.role !== 'admin') {
        return jsonResponse({ error: 'Admin access required.' }, 403, { 'cache-control': 'no-store' });
      }
      const state = await getWorkerSignupAccessState(env);
      return jsonResponse(
        {
          enabled: state.enabled,
          updatedBy: state.updatedBy,
          updatedAt: state.updatedAt,
        },
        200,
        { 'cache-control': 'no-store' }
      );
    }

    if (url.pathname === '/api/admin/signup-access' && request.method === 'PATCH') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'Auth database is not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      if (ctx.user.role !== 'admin') {
        return jsonResponse({ error: 'Admin access required.' }, 403);
      }
      let body: { enabled?: unknown } = {};
      try {
        body = (await request.json()) as { enabled?: unknown };
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
      }
      if (typeof body.enabled !== 'boolean') {
        return jsonResponse({ error: 'enabled must be a boolean.' }, 400);
      }
      const state = await setWorkerSignupAccessEnabled(env.DB, body.enabled, ctx.user.email);
      return jsonResponse(
        {
          ok: true,
          enabled: state.enabled,
          updatedBy: state.updatedBy,
          updatedAt: state.updatedAt,
        },
        200,
        { 'cache-control': 'no-store' }
      );
    }

    // Admin-only user list for role management
    if (url.pathname === '/api/admin/users' && request.method === 'GET') {
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      if (ctx.user.role !== 'admin') {
        return jsonResponse({ error: 'Admin access required.' }, 403);
      }
      const rows = await env.DB!.prepare(
        'SELECT "id", "name", "email", "image", "role", "createdAt" FROM "user" ORDER BY "createdAt" ASC LIMIT 100'
      ).all<{
        id: string;
        name: string;
        email: string;
        image: string | null;
        role: string;
        createdAt: string;
      }>();
      return jsonResponse({
        users: rows.results.map((row) => ({
          id: row.id,
          name: row.name,
          email: row.email,
          image: row.image ?? null,
          role: normalizeRole(row.role),
          createdAt: row.createdAt,
        })),
      });
    }

    // Admin-only user role update (blocks self-demotion)
    const roleMatch = /^\/api\/admin\/users\/([^/]+)\/role$/.exec(url.pathname);
    if (roleMatch && request.method === 'PATCH') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      if (ctx.user.role !== 'admin') {
        return jsonResponse({ error: 'Admin access required.' }, 403);
      }
      const targetUserId = decodeURIComponent(roleMatch[1]);
      let body: { role?: unknown } = {};
      try {
        body = (await request.json()) as { role?: unknown };
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
      }
      if (body.role !== 'user' && body.role !== 'admin') {
        return jsonResponse({ error: 'Role must be "user" or "admin".' }, 400);
      }
      if (targetUserId === ctx.user.id && body.role !== 'admin') {
        return jsonResponse({ error: 'You cannot remove your own admin access.' }, 400);
      }
      const existing = await env.DB!.prepare('SELECT "id" FROM "user" WHERE "id" = ?1')
        .bind(targetUserId)
        .first<{ id: string }>();
      if (!existing) {
        return jsonResponse({ error: 'User not found.' }, 404);
      }
      await env.DB!.prepare('UPDATE "user" SET "role" = ?1, "updatedAt" = ?2 WHERE "id" = ?3')
        .bind(body.role, new Date().toISOString(), targetUserId)
        .run();
      return jsonResponse({ ok: true, id: targetUserId, role: body.role });
    }

    // List authenticated user's media assets backed by Cloudflare D1 + R2
    if (url.pathname === '/api/media' && request.method === 'GET') {
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      const rawStatus = url.searchParams.get('status') ?? undefined;
      const hasPaginationParams =
        rawStatus !== undefined || url.searchParams.has('limit') || url.searchParams.has('offset');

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
        const rows = await env.DB.prepare(
          `SELECT id, storage_provider, object_key, original_filename, mime_type, media_type,
                  byte_size, width, height, duration_sec, sha256, external_provider, external_url,
                  deleted_at, storage_deleted_at, created_at
           FROM media_assets
           WHERE workspace_id = ?1 AND storage_deleted_at IS NULL
           ORDER BY created_at DESC
           LIMIT 200`
        )
          .bind(wsId)
          .all<MediaDbRow>();
        return jsonResponse({ assets: rows.results.map(mapMediaRow) });
      }

      const statusFilter = rawStatus === 'active' || rawStatus === 'trash' ? rawStatus : 'all';
      const rawLimit = Number(url.searchParams.get('limit'));
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.trunc(rawLimit)), 100) : 24;
      const rawOffset = Number(url.searchParams.get('offset'));
      const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.trunc(rawOffset)) : 0;

      const summaryRow = await env.DB.prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END), 0) AS active_count,
           COALESCE(SUM(CASE WHEN deleted_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS trash_count,
           COALESCE(SUM(CASE WHEN deleted_at IS NULL THEN byte_size ELSE 0 END), 0) AS total_bytes,
           COALESCE(SUM(CASE WHEN deleted_at IS NULL AND external_url IS NOT NULL AND external_url != '' THEN 1 ELSE 0 END), 0) AS linked_video_count
         FROM media_assets
         WHERE workspace_id = ?1 AND storage_deleted_at IS NULL`
      )
        .bind(wsId)
        .first<{
          active_count: number;
          trash_count: number;
          total_bytes: number;
          linked_video_count: number;
        }>();

      const activeCount = summaryRow?.active_count ?? 0;
      const trashCount = summaryRow?.trash_count ?? 0;
      const totalBytes = summaryRow?.total_bytes ?? 0;
      const linkedVideoCount = summaryRow?.linked_video_count ?? 0;

      const statusClause =
        statusFilter === 'active'
          ? 'AND deleted_at IS NULL'
          : statusFilter === 'trash'
            ? 'AND deleted_at IS NOT NULL'
            : '';
      const total =
        statusFilter === 'active'
          ? activeCount
          : statusFilter === 'trash'
            ? trashCount
            : activeCount + trashCount;

      const rows = await env.DB.prepare(
        `SELECT id, storage_provider, object_key, original_filename, mime_type, media_type,
                byte_size, width, height, duration_sec, sha256, external_provider, external_url,
                deleted_at, storage_deleted_at, created_at
         FROM media_assets
         WHERE workspace_id = ?1 AND storage_deleted_at IS NULL ${statusClause}
         ORDER BY created_at DESC
         LIMIT ?2 OFFSET ?3`
      )
        .bind(wsId, limit, offset)
        .all<MediaDbRow>();

      return jsonResponse({
        assets: rows.results.map(mapMediaRow),
        total,
        summary: {
          activeCount,
          trashCount,
          totalBytes,
          linkedVideoCount,
        },
      });
    }

    // Register an external long-video link (YouTube or Bilibili) without uploading large video bytes to R2
    if (url.pathname === '/api/media/external' && request.method === 'POST') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      let body: { url?: unknown; title?: unknown; durationSec?: unknown } = {};
      try {
        body = (await request.json()) as { url?: unknown; title?: unknown; durationSec?: unknown };
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
      }
      const parsedVideo = parseExternalVideoUrl(body.url);
      if (!parsedVideo) {
        return jsonResponse(
          { error: 'Please paste a full YouTube (youtube.com / youtu.be) or Bilibili (bilibili.com/video/BV...) URL.' },
          400
        );
      }
      let durationSec: number | null = null;
      if (body.durationSec !== undefined && body.durationSec !== null && body.durationSec !== '') {
        const num = Number(body.durationSec);
        if (!Number.isFinite(num) || num <= 0 || num > 86_400) {
          return jsonResponse({ error: 'Duration must be between 1 second and 24 hours.' }, 400);
        }
        durationSec = Math.round(num);
      }
      const defaultTitle =
        parsedVideo.provider === 'youtube'
          ? `YouTube Video (${parsedVideo.videoId})`
          : `Bilibili Video (${parsedVideo.videoId})`;
      const title = sanitizeVideoTitle(body.title, defaultTitle);
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      const id = `med_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const objectKey = `external/${wsId}/${id}-${parsedVideo.provider}-${parsedVideo.videoId}`;
      const now = new Date().toISOString();

      await env.DB.prepare(
        `INSERT INTO media_assets (
          id, workspace_id, storage_provider, object_key, original_filename,
          mime_type, media_type, byte_size, duration_sec, external_provider, external_url, created_at
        ) VALUES (?1, ?2, 'r2', ?3, ?4, 'video/external', 'video', 0, ?5, ?6, ?7, ?8)`
      )
        .bind(id, wsId, objectKey, title, durationSec, parsedVideo.provider, parsedVideo.canonicalUrl, now)
        .run();

      return jsonResponse(
        {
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
        },
        201
      );
    }

    // Upload media asset directly into Cloudflare R2 and record metadata in D1
    if (url.pathname === '/api/media' && request.method === 'POST') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.MEDIA_BUCKET || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'R2/D1 media bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }

      const contentTypeHeader = request.headers.get('content-type') || '';
      let bytes: ArrayBuffer;
      let mimeType: string;
      let originalFilename: string;

      if (contentTypeHeader.toLowerCase().includes('multipart/form-data')) {
        const form = await request.formData();
        const fileEntry = form.get('file');
        if (!fileEntry || typeof fileEntry === 'string') {
          return jsonResponse({ error: 'Missing file upload field.' }, 400);
        }
        mimeType = parseMediaMime(fileEntry.type);
        originalFilename = sanitizeFilename(fileEntry.name || 'upload');
        bytes = await fileEntry.arrayBuffer();
      } else {
        mimeType = parseMediaMime(contentTypeHeader);
        let rawName = request.headers.get('x-file-name') || 'upload';
        try {
          rawName = decodeURIComponent(rawName);
        } catch {
          // keep raw fallback
        }
        originalFilename = sanitizeFilename(rawName);
        bytes = await request.arrayBuffer();
      }

      if (!ALLOWED_MEDIA_MIME_TYPES.has(mimeType)) {
        return jsonResponse(
          { error: 'Unsupported file type. Allowed: PNG, JPEG, WebP, GIF, MP4, WebM, MOV, PDF.' },
          400
        );
      }
      if (bytes.byteLength === 0) {
        return jsonResponse({ error: 'Uploaded file is empty.' }, 400);
      }
      if (bytes.byteLength > MAX_MEDIA_BYTES) {
        return jsonResponse({ error: 'File exceeds the 25 MB upload limit.' }, 400);
      }

      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      const id = `med_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const month = new Date().toISOString().slice(0, 7);
      const safeKeyName = originalFilename.toLowerCase().replace(/[^a-z0-9._-]+/g, '-') || 'file';
      const objectKey = `${wsId}/${month}/${id}-${safeKeyName}`;
      const sha256Buffer = await crypto.subtle.digest('SHA-256', bytes);
      const sha256 = bytesToHex(new Uint8Array(sha256Buffer));
      const mediaType = getMediaTypeFromMime(mimeType);
      const now = new Date().toISOString();

      await env.MEDIA_BUCKET.put(objectKey, bytes, {
        httpMetadata: {
          contentType: mimeType,
          contentDisposition: `inline; filename="${safeKeyName}"`,
        },
        customMetadata: {
          workspaceId: wsId,
          uploadedBy: ctx.user.id,
          originalFilename: safeKeyName,
        },
      });

      try {
        await env.DB.prepare(
          `INSERT INTO media_assets (
            id, workspace_id, storage_provider, object_key, original_filename,
            mime_type, media_type, byte_size, sha256, created_at
          ) VALUES (?1, ?2, 'r2', ?3, ?4, ?5, ?6, ?7, ?8, ?9)`
        )
          .bind(id, wsId, objectKey, originalFilename, mimeType, mediaType, bytes.byteLength, sha256, now)
          .run();
      } catch (err) {
        await env.MEDIA_BUCKET.delete(objectKey).catch(() => {});
        console.error('Failed to record media metadata in D1:', err instanceof Error ? err.message : String(err));
        return jsonResponse({ error: 'Failed to save media record.' }, 500);
      }

      return jsonResponse(
        {
          asset: mapMediaRow({
            id,
            storage_provider: 'r2',
            object_key: objectKey,
            original_filename: originalFilename,
            mime_type: mimeType,
            media_type: mediaType,
            byte_size: bytes.byteLength,
            width: null,
            height: null,
            sha256,
            deleted_at: null,
            storage_deleted_at: null,
            created_at: now,
          }),
        },
        201
      );
    }

    // Stream an authenticated user's media object from Cloudflare R2
    const mediaFileMatch = /^\/api\/media\/([^/]+)\/file$/.exec(url.pathname);
    if (mediaFileMatch && request.method === 'GET') {
      if (!env.DB || !env.MEDIA_BUCKET || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'R2/D1 media bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      const mediaId = decodeURIComponent(mediaFileMatch[1]);
      const wsId = userWorkspaceId(ctx.user.id);
      const row = await env.DB.prepare(
        `SELECT workspace_id, object_key, mime_type, original_filename, sha256, external_url, storage_deleted_at
         FROM media_assets WHERE id = ?1`
      )
        .bind(mediaId)
        .first<{
          workspace_id: string;
          object_key: string;
          mime_type: string;
          original_filename: string;
          sha256: string | null;
          external_url: string | null;
          storage_deleted_at: string | null;
        }>();
      if (!row || row.storage_deleted_at) {
        return jsonResponse({ error: 'Media asset not found.' }, 404);
      }
      if (row.workspace_id !== wsId && ctx.user.role !== 'admin') {
        return jsonResponse({ error: 'Forbidden' }, 403);
      }
      if (row.external_url) {
        return jsonResponse({ error: 'External video links do not have a stored file.' }, 404);
      }
      const matchesIfNoneMatch = (etag: string): boolean => {
        const header = request.headers.get('if-none-match');
        if (!header) return false;
        return header
          .split(',')
          .map((s) => s.trim().replace(/^W\//, ''))
          .some((candidate) => candidate === '*' || candidate === etag);
      };
      if (row.sha256) {
        const knownEtag = `"${row.sha256}"`;
        if (matchesIfNoneMatch(knownEtag)) {
          return new Response(null, {
            status: 304,
            headers: {
              'cache-control': 'private, max-age=86400, immutable',
              etag: knownEtag,
              vary: 'Authorization, Cookie',
            },
          });
        }
      }
      const object = await env.MEDIA_BUCKET.get(row.object_key);
      if (!object || !object.body) {
        return jsonResponse({ error: 'Media object not found in R2.' }, 404);
      }
      const etag = row.sha256 ? `"${row.sha256}"` : object.httpEtag;
      if (etag && matchesIfNoneMatch(etag)) {
        return new Response(null, {
          status: 304,
          headers: {
            'cache-control': 'private, max-age=86400, immutable',
            etag,
            vary: 'Authorization, Cookie',
          },
        });
      }
      const safeName = sanitizeFilename(row.original_filename).replace(/[^a-zA-Z0-9._-]+/g, '-');
      const contentType = resolveServedMediaContentType(
        object.httpMetadata?.contentType,
        row.mime_type,
        row.original_filename
      );
      const responseHeaders: Record<string, string> = {
        'content-type': contentType,
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, max-age=86400, immutable',
        'vary': 'Authorization, Cookie',
        'content-disposition': `inline; filename="${safeName}"`,
      };
      if (etag) {
        responseHeaders.etag = etag;
      }
      return new Response(object.body, {
        status: 200,
        headers: responseHeaders,
      });
    }

    // Soft-delete or restore a media asset (owner or admin)
    const mediaItemMatch = /^\/api\/media\/([^/]+)$/.exec(url.pathname);
    if (
      mediaItemMatch &&
      mediaItemMatch[1] !== 'cleanup' &&
      mediaItemMatch[1] !== 'external' &&
      request.method === 'PATCH'
    ) {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'Auth/DB bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      const mediaId = decodeURIComponent(mediaItemMatch[1]);
      let body: { action?: unknown } = {};
      try {
        body = (await request.json()) as { action?: unknown };
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
      }
      if (body.action !== 'soft_delete' && body.action !== 'restore') {
        return jsonResponse({ error: 'Action must be "soft_delete" or "restore".' }, 400);
      }
      const wsId = userWorkspaceId(ctx.user.id);
      const row = await env.DB.prepare(
        'SELECT id, workspace_id, storage_deleted_at FROM media_assets WHERE id = ?1'
      )
        .bind(mediaId)
        .first<{ id: string; workspace_id: string; storage_deleted_at: string | null }>();
      if (!row || row.storage_deleted_at) {
        return jsonResponse({ error: 'Media asset not found.' }, 404);
      }
      if (row.workspace_id !== wsId && ctx.user.role !== 'admin') {
        return jsonResponse({ error: 'Forbidden' }, 403);
      }
      const deletedAt = body.action === 'soft_delete' ? new Date().toISOString() : null;
      await env.DB.prepare('UPDATE media_assets SET deleted_at = ?1 WHERE id = ?2')
        .bind(deletedAt, mediaId)
        .run();
      return jsonResponse({ ok: true, id: mediaId, deletedAt });
    }

    // Admin-only immediate R2 cleanup for soft-deleted assets
    if (url.pathname === '/api/media/cleanup' && request.method === 'POST') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.MEDIA_BUCKET || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'R2/D1 media bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      if (ctx.user.role !== 'admin') {
        return jsonResponse({ error: 'Admin access required.' }, 403);
      }
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      const stale = await env.DB.prepare(
        `SELECT id, object_key, external_url FROM media_assets
         WHERE workspace_id = ?1 AND deleted_at IS NOT NULL AND storage_deleted_at IS NULL
         LIMIT 50`
      )
        .bind(wsId)
        .all<{ id: string; object_key: string; external_url: string | null }>();
      const now = new Date().toISOString();
      for (const item of stale.results) {
        if (!item.external_url) {
          await env.MEDIA_BUCKET.delete(item.object_key);
        }
        await env.DB.prepare('UPDATE media_assets SET storage_deleted_at = ?1 WHERE id = ?2')
          .bind(now, item.id)
          .run();
      }
      return jsonResponse({ ok: true, deletedCount: stale.results.length });
    }

    // Per-user workspace persistence (strictly isolated by ws_<userId>)
    if (url.pathname === '/api/workspace' && request.method === 'GET') {
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      const row = await env.DB.prepare(
        'SELECT state_json, updated_at FROM workspace_snapshots WHERE workspace_id = ?1'
      )
        .bind(wsId)
        .first<{ state_json: string; updated_at: string }>();
      let state: Record<string, unknown> | null = null;
      if (row?.state_json) {
        try {
          state = JSON.parse(row.state_json) as Record<string, unknown>;
        } catch {
          state = null;
        }
      }
      return jsonResponse(
        {
          state,
          isDemo: ctx.user.email.toLowerCase() === DEMO_EMAIL,
          updatedAt: row?.updated_at ?? null,
        },
        200,
        { 'cache-control': 'no-store' }
      );
    }

    if (url.pathname === '/api/workspace' && request.method === 'PUT') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      const rawText = await request.text();
      if (rawText.length > MAX_WORKSPACE_BYTES) {
        return jsonResponse({ error: 'Workspace data exceeds the 2 MB limit.' }, 413);
      }
      let parsedBody: { state?: unknown } = {};
      try {
        parsedBody = JSON.parse(rawText) as { state?: unknown };
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
      }
      const validated = validateAndSanitizeWorkspaceState(parsedBody?.state, ctx.user);
      if (!validated.ok) {
        return jsonResponse({ error: validated.error }, validated.status);
      }
      const { sanitized, stateJson } = validated;
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      const now = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO workspace_snapshots (workspace_id, state_json, updated_at)
         VALUES (?1, ?2, ?3)
         ON CONFLICT(workspace_id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`
      )
        .bind(wsId, stateJson, now)
        .run();
      await env.DB.prepare(
        `UPDATE workspaces SET name = ?1, owner_name = ?2, owner_role = ?3, timezone = ?4 WHERE id = ?5`
      )
        .bind(
          (sanitized.workspaceName as string) || '',
          sanitized.ownerName as string,
          sanitized.ownerRole as string,
          sanitized.timezone as string,
          wsId
        )
        .run();
      return jsonResponse({ ok: true, updatedAt: now });
    }

    if (url.pathname === '/api/workspace/reset' && request.method === 'POST') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      const isDemo = ctx.user.email.toLowerCase() === DEMO_EMAIL;
      if (!isDemo) {
        return jsonResponse(
          { error: 'Reset Demo Data is only available for the sandbox demo account.' },
          403
        );
      }
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      await env.DB.prepare('DELETE FROM workspace_snapshots WHERE workspace_id = ?1')
        .bind(wsId)
        .run();
      return jsonResponse({ ok: true, isDemo: true });
    }

    // Health check endpoint
    if (url.pathname === '/api/health') {
      const [demoAccess, signupAccess] = await Promise.all([
        getWorkerDemoAccessState(env),
        getWorkerSignupAccessState(env),
      ]);
      return jsonResponse({
        app: env.APP_NAME || 'PostRouter',
        runtime: 'cloudflare-workers',
        auth: 'better-auth',
        demoLoginEnabled: demoAccess.enabled,
        signupEnabled: signupAccess.enabled,
        bindings: {
          d1: Boolean(env.DB),
          r2: Boolean(env.MEDIA_BUCKET),
          kv: Boolean(env.SELECTORS_KV),
        },
        timestamp: new Date().toISOString(),
      });
    }

    // Create a real single-use 5-minute extension handoff token storing only its SHA-256 hash
    if (url.pathname === '/api/extension/handoffs' && request.method === 'POST') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      let body: Record<string, unknown> = {};
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
      }
      const platform = body.platform;
      if (!isSupportedPlatform(platform)) {
        return jsonResponse({ error: 'Unsupported platform.' }, 400);
      }
      const variantId = typeof body.variantId === 'string' ? body.variantId.trim().slice(0, 120) : '';
      const postId = typeof body.postId === 'string' ? body.postId.trim().slice(0, 120) : '';
      if (!variantId) {
        return jsonResponse({ error: 'variantId is required.' }, 400);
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
          return jsonResponse({ error: 'Invalid targetUrl.' }, 400);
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

      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);

      // Verify & normalize attached media items strictly within this workspace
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
          const assetRow = await env.DB.prepare(
            `SELECT id, workspace_id, original_filename, mime_type, media_type, external_url, storage_deleted_at
             FROM media_assets WHERE id = ?1`
          )
            .bind(id)
            .first<{
              id: string;
              workspace_id: string;
              original_filename: string;
              mime_type: string;
              media_type: 'image' | 'video' | 'document';
              external_url: string | null;
              storage_deleted_at: string | null;
            }>();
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

      const rawTokenBytes = new Uint8Array(32);
      crypto.getRandomValues(rawTokenBytes);
      const rawToken = `pr_ho_${btoa(String.fromCharCode(...rawTokenBytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
      const tokenHashBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawToken));
      const tokenHash = Array.from(new Uint8Array(tokenHashBuf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');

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

      await ensureWorkerHandoffSchema(env.DB);
      const insertHandoff = () =>
        env.DB!.prepare(
          `INSERT INTO handoff_sessions (
            id, workspace_id, variant_id, post_id, platform, token_hash, payload_json, expires_at, created_at
          ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`
        )
          .bind(
            handoffId,
            wsId,
            variantId,
            postId || null,
            platform,
            tokenHash,
            JSON.stringify(fillPayload),
            expiresAt,
            createdAt
          )
          .run();
      try {
        await insertHandoff();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Database insert failed.';
        if (/no such table/i.test(msg)) {
          try {
            await ensureWorkerHandoffSchema(env.DB, true);
            await insertHandoff();
          } catch (retryErr) {
            const retryMsg = retryErr instanceof Error ? retryErr.message : 'Database insert failed.';
            return jsonResponse({ error: `Could not persist handoff token: ${retryMsg}` }, 500);
          }
        } else {
          return jsonResponse({ error: `Could not persist handoff token: ${msg}` }, 500);
        }
      }

      return jsonResponse(
        {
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
        },
        201
      );
    }

    // Exchange a single-use handoff token atomically for the FillPayload + 2-minute scoped mediaToken
    if (url.pathname === '/api/extension/handoffs/exchange' && request.method === 'POST') {
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      let body: { token?: unknown } = {};
      try {
        body = (await request.json()) as { token?: unknown };
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
      }
      const rawToken = typeof body.token === 'string' ? body.token.trim() : '';
      if (!rawToken.startsWith('pr_ho_') || rawToken.length > 128) {
        return jsonResponse({ error: 'Invalid handoff token.' }, 400);
      }
      // Ensure schema exists without needing a user session
      const tokenHashBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawToken));
      const tokenHash = Array.from(new Uint8Array(tokenHashBuf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');

      const mediaTokenBytes = new Uint8Array(24);
      crypto.getRandomValues(mediaTokenBytes);
      const mediaToken = `pr_mt_${btoa(String.fromCharCode(...mediaTokenBytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
      const mediaHashBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(mediaToken));
      const mediaTokenHash = Array.from(new Uint8Array(mediaHashBuf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');

      const now = new Date();
      const nowIso = now.toISOString();
      const mediaExpiresAt = new Date(now.getTime() + 2 * 60 * 1000).toISOString();

      await ensureWorkerHandoffSchema(env.DB);
      await env.DB.prepare(
        `UPDATE handoff_sessions
         SET consumed_at = ?1, media_token_hash = ?2, media_expires_at = ?3
         WHERE token_hash = ?4 AND consumed_at IS NULL AND expires_at > ?1`
      )
        .bind(nowIso, mediaTokenHash, mediaExpiresAt, tokenHash)
        .run();

      const row = await env.DB.prepare(
        `SELECT id, workspace_id, platform, payload_json
         FROM handoff_sessions
         WHERE token_hash = ?1 AND media_token_hash = ?2`
      )
        .bind(tokenHash, mediaTokenHash)
        .first<{ id: string; workspace_id: string; platform: string | null; payload_json: string }>();

      if (!row) {
        return jsonResponse({ error: 'Handoff token is invalid, expired, or already used.' }, 409);
      }

      let payload: Record<string, unknown> = {};
      try {
        payload = JSON.parse(row.payload_json) as Record<string, unknown>;
      } catch {
        payload = {};
      }
      const platform = isSupportedPlatform(row.platform) ? row.platform : 'linkedin';
      let selectors: unknown = DEFAULT_SELECTOR_CONFIGS[platform];
      try {
        const dbSel = await env.DB.prepare(
          `SELECT config_json FROM selector_configs
           WHERE platform = ?1 AND surface = 'composer' AND status = 'active'
           ORDER BY version DESC LIMIT 1`
        )
          .bind(platform)
          .first<{ config_json: string }>();
        if (dbSel?.config_json) {
          selectors = JSON.parse(dbSel.config_json);
        }
      } catch {
        // Fallback to built-in declarative selectors
      }

      return jsonResponse(
        {
          handoffId: row.id,
          payload,
          mediaToken,
          mediaExpiresAt,
          selectors,
        },
        200,
        { 'cache-control': 'no-store' }
      );
    }

    // Stream an attached media file strictly authorized by a scoped 2-minute extension mediaToken
    const extMediaMatch = /^\/api\/extension\/media\/([^/]+)$/.exec(url.pathname);
    if (extMediaMatch && request.method === 'GET') {
      if (!env.DB || !env.MEDIA_BUCKET) {
        return jsonResponse({ error: 'R2/D1 media bindings are not configured.' }, 503);
      }
      const authHeader = request.headers.get('authorization') || '';
      const rawMediaToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!rawMediaToken.startsWith('pr_mt_') || rawMediaToken.length > 128) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      const mediaHashBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawMediaToken));
      const mediaTokenHash = Array.from(new Uint8Array(mediaHashBuf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      const nowIso = new Date().toISOString();
      await ensureWorkerHandoffSchema(env.DB);
      const handoff = await env.DB.prepare(
        `SELECT workspace_id, payload_json FROM handoff_sessions
         WHERE media_token_hash = ?1 AND media_expires_at > ?2`
      )
        .bind(mediaTokenHash, nowIso)
        .first<{ workspace_id: string; payload_json: string }>();
      if (!handoff) {
        return jsonResponse({ error: 'Media token invalid or expired.' }, 401);
      }
      const mediaId = decodeURIComponent(extMediaMatch[1]);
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
        return jsonResponse({ error: 'Media asset is not attached to this handoff.' }, 403);
      }
      const row = await env.DB.prepare(
        `SELECT workspace_id, object_key, mime_type, original_filename, external_url, storage_deleted_at
         FROM media_assets WHERE id = ?1`
      )
        .bind(mediaId)
        .first<{
          workspace_id: string;
          object_key: string;
          mime_type: string;
          original_filename: string;
          external_url: string | null;
          storage_deleted_at: string | null;
        }>();
      if (!row || row.storage_deleted_at || row.workspace_id !== handoff.workspace_id || row.external_url) {
        return jsonResponse({ error: 'Media asset not found.' }, 404);
      }
      const object = await env.MEDIA_BUCKET.get(row.object_key);
      if (!object || !object.body) {
        return jsonResponse({ error: 'Media object not found in R2.' }, 404);
      }
      const safeName = sanitizeFilename(row.original_filename).replace(/[^a-zA-Z0-9._-]+/g, '-');
      return new Response(object.body, {
        status: 200,
        headers: {
          'content-type': row.mime_type,
          'x-content-type-options': 'nosniff',
          'cache-control': 'private, no-store',
          'content-disposition': `inline; filename="${safeName}"`,
        },
      });
    }

    // Extension reports fill_succeeded / fill_fallback / publish_captured using its scoped mediaToken
    if (url.pathname === '/api/extension/handoffs/event' && request.method === 'POST') {
      if (!env.DB) {
        return jsonResponse({ error: 'DB binding is not configured.' }, 503);
      }
      const authHeader = request.headers.get('authorization') || '';
      const rawMediaToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!rawMediaToken.startsWith('pr_mt_') || rawMediaToken.length > 128) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      let body: { eventType?: unknown; note?: unknown; publishedUrl?: unknown } = {};
      try {
        body = (await request.json()) as {
          eventType?: unknown;
          note?: unknown;
          publishedUrl?: unknown;
        };
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
      }
      const eventType = body.eventType;
      if (
        eventType !== 'fill_succeeded' &&
        eventType !== 'fill_fallback' &&
        eventType !== 'publish_captured'
      ) {
        return jsonResponse({ error: 'Invalid eventType.' }, 400);
      }
      let publishedUrl: string | null = null;
      if (eventType === 'publish_captured') {
        if (typeof body.publishedUrl !== 'string' || body.publishedUrl.trim().length > 500) {
          return jsonResponse({ error: 'Valid HTTPS publishedUrl is required.' }, 400);
        }
        try {
          const parsed = new URL(body.publishedUrl.trim());
          if (parsed.protocol !== 'https:') {
            return jsonResponse({ error: 'publishedUrl must use HTTPS.' }, 400);
          }
          publishedUrl = parsed.toString();
        } catch {
          return jsonResponse({ error: 'Invalid publishedUrl.' }, 400);
        }
      }
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : '';
      const mediaHashBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawMediaToken));
      const mediaTokenHash = Array.from(new Uint8Array(mediaHashBuf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      const now = new Date();
      const nowIso = now.toISOString();
      const captureCutoffIso = new Date(now.getTime() - 30 * 60 * 1000).toISOString();
      await ensureWorkerHandoffSchema(env.DB);
      const handoff = await env.DB.prepare(
        eventType === 'publish_captured'
          ? `SELECT id, workspace_id, variant_id FROM handoff_sessions
             WHERE media_token_hash = ?1 AND consumed_at IS NOT NULL AND consumed_at > ?2`
          : `SELECT id, workspace_id, variant_id FROM handoff_sessions
             WHERE media_token_hash = ?1 AND media_expires_at > ?2`
      )
        .bind(mediaTokenHash, eventType === 'publish_captured' ? captureCutoffIso : nowIso)
        .first<{ id: string; workspace_id: string; variant_id: string }>();
      if (!handoff) {
        return jsonResponse({ error: 'Media token invalid or expired.' }, 401);
      }
      await env.DB.prepare(
        `UPDATE handoff_sessions
         SET last_event_type = ?1, last_event_note = ?2, last_event_at = ?3
         WHERE id = ?4`
      )
        .bind(eventType, note, nowIso, handoff.id)
        .run();
      await env.DB.prepare(
        `INSERT INTO handoff_events (id, workspace_id, handoff_id, variant_id, event_type, meta_json, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`
      )
        .bind(
          `evt_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
          handoff.workspace_id,
          handoff.id,
          handoff.variant_id,
          eventType,
          JSON.stringify(publishedUrl ? { note, publishedUrl } : { note }),
          nowIso
        )
        .run();
      return jsonResponse({ ok: true, publishedUrl });
    }

    // Authenticated user polls handoff status so the dashboard reflects real extension fill outcome & captured URL
    const hoStatusMatch = /^\/api\/extension\/handoffs\/([^/]+)\/status$/.exec(url.pathname);
    if (hoStatusMatch && request.method === 'GET') {
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      await ensureWorkerHandoffSchema(env.DB);
      const handoffId = decodeURIComponent(hoStatusMatch[1]);
      const row = await env.DB.prepare(
        `SELECT id, workspace_id, consumed_at, last_event_type, last_event_note, last_event_at, expires_at
         FROM handoff_sessions WHERE id = ?1`
      )
        .bind(handoffId)
        .first<{
          id: string;
          workspace_id: string;
          consumed_at: string | null;
          last_event_type: string | null;
          last_event_note: string | null;
          last_event_at: string | null;
          expires_at: string;
        }>();
      if (!row || (row.workspace_id !== wsId && ctx.user.role !== 'admin')) {
        return jsonResponse({ error: 'Handoff not found.' }, 404);
      }
      let publishedUrl: string | null = null;
      let publishedCapturedAt: string | null = null;
      const capRow = await env.DB.prepare(
        `SELECT meta_json, created_at FROM handoff_events
         WHERE handoff_id = ?1 AND event_type = 'publish_captured'
         ORDER BY created_at DESC LIMIT 1`
      )
        .bind(row.id)
        .first<{ meta_json: string; created_at: string }>();
      if (capRow) {
        try {
          const meta = JSON.parse(capRow.meta_json) as { publishedUrl?: unknown };
          if (typeof meta.publishedUrl === 'string' && meta.publishedUrl.startsWith('https://')) {
            publishedUrl = meta.publishedUrl;
            publishedCapturedAt = capRow.created_at;
          }
        } catch {
          // ignore malformed meta
        }
      }
      return jsonResponse(
        {
          id: row.id,
          consumedAt: row.consumed_at,
          lastEventType: row.last_event_type,
          lastEventNote: row.last_event_note,
          lastEventAt: row.last_event_at,
          expiresAt: row.expires_at,
          publishedUrl,
          publishedCapturedAt,
        },
        200,
        { 'cache-control': 'no-store' }
      );
    }

    // Download the packaged Chrome MV3 companion extension zip from static assets
    if (url.pathname === '/api/extension/download' && request.method === 'GET') {
      const zipRes = await env.ASSETS.fetch(new Request(new URL('/postrouter-extension.zip', url.origin)));
      if (!zipRes.ok) {
        return jsonResponse({ error: 'Extension package not found.' }, 404);
      }
      return new Response(zipRes.body, {
        status: 200,
        headers: {
          'content-type': 'application/zip',
          'content-disposition': 'attachment; filename="postrouter-extension.zip"',
          'x-content-type-options': 'nosniff',
          'cache-control': 'public, max-age=300',
        },
      });
    }

    // Declarative selector config served from KV edge cache (backed by D1, with built-in defaults)
    if (url.pathname === '/api/extension/selectors' && request.method === 'GET') {
      const platform = url.searchParams.get('platform');
      const surface = url.searchParams.get('surface') ?? 'composer';
      if (!platform || !isSupportedPlatform(platform)) {
        return jsonResponse({ error: 'Missing or unsupported platform query param' }, 400);
      }
      if (env.SELECTORS_KV && env.DB) {
        const cacheKey = `selectors:${platform}:${surface}`;
        const cached = await env.SELECTORS_KV.get(cacheKey, 'text');
        if (cached) {
          return new Response(cached, {
            status: 200,
            headers: {
              'content-type': 'application/json; charset=utf-8',
              'cache-control': 'public, max-age=300',
              'x-cache': 'KV-HIT',
            },
          });
        }

        try {
          const row = await env.DB.prepare(
            `SELECT config_json, version FROM selector_configs
             WHERE platform = ?1 AND surface = ?2 AND status = 'active'
             ORDER BY version DESC LIMIT 1`
          )
            .bind(platform, surface)
            .first<{ config_json: string; version: number }>();

          if (row) {
            await env.SELECTORS_KV.put(cacheKey, row.config_json, { expirationTtl: 3600 });
            return new Response(row.config_json, {
              status: 200,
              headers: {
                'content-type': 'application/json; charset=utf-8',
                'cache-control': 'public, max-age=300',
                'x-cache': 'D1-MISS',
              },
            });
          }
        } catch {
          // fall through to built-in default selectors
        }
      }

      return jsonResponse(DEFAULT_SELECTOR_CONFIGS[platform], 200, {
        'cache-control': 'public, max-age=300',
        'x-cache': 'DEFAULT',
      });
    }

    // Per-workspace AI model settings (stored encrypted in D1; never exposes raw API keys)
    if (url.pathname === '/api/ai/settings' && request.method === 'GET') {
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      const row = await env.DB.prepare(
        `SELECT provider, base_url, model, api_key_encrypted, api_key_hint, updated_at
         FROM workspace_ai_settings WHERE workspace_id = ?1`
      )
        .bind(wsId)
        .first<{
          provider: string;
          base_url: string;
          model: string;
          api_key_encrypted: string | null;
          api_key_hint: string | null;
          updated_at: string;
        }>();
      if (!row) {
        return jsonResponse(defaultAiSettingsPublic(), 200, { 'cache-control': 'no-store' });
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
      return jsonResponse(publicSettings, 200, { 'cache-control': 'no-store' });
    }

    if (url.pathname === '/api/ai/settings' && request.method === 'PUT') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      let rawBody: unknown;
      try {
        rawBody = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
      }
      const validated = validateAiSettingsInput(rawBody);
      if (!validated.ok) {
        return jsonResponse({ error: validated.error }, 400);
      }
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      const existing = await env.DB.prepare(
        'SELECT api_key_encrypted, api_key_hint FROM workspace_ai_settings WHERE workspace_id = ?1'
      )
        .bind(wsId)
        .first<{ api_key_encrypted: string | null; api_key_hint: string | null }>();

      let nextEncrypted = existing?.api_key_encrypted ?? null;
      let nextHint = existing?.api_key_hint ?? null;
      if (validated.data.clearApiKey) {
        nextEncrypted = null;
        nextHint = null;
      } else if (validated.data.apiKey) {
        nextEncrypted = await encryptAiSecret(validated.data.apiKey, env.BETTER_AUTH_SECRET);
        nextHint = maskAiApiKey(validated.data.apiKey);
      }

      const now = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO workspace_ai_settings
          (workspace_id, provider, base_url, model, api_key_encrypted, api_key_hint, updated_by, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(workspace_id) DO UPDATE SET
          provider = excluded.provider,
          base_url = excluded.base_url,
          model = excluded.model,
          api_key_encrypted = excluded.api_key_encrypted,
          api_key_hint = excluded.api_key_hint,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at`
      )
        .bind(
          wsId,
          validated.data.provider,
          validated.data.baseUrl,
          validated.data.model,
          nextEncrypted,
          nextHint,
          ctx.user.id,
          now
        )
        .run();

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
      return jsonResponse({ ok: true, settings: publicSettings }, 200, { 'cache-control': 'no-store' });
    }

    if (url.pathname === '/api/ai/settings' && request.method === 'DELETE') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      await env.DB.prepare('DELETE FROM workspace_ai_settings WHERE workspace_id = ?1')
        .bind(wsId)
        .run();
      return jsonResponse({ ok: true, settings: defaultAiSettingsPublic() }, 200, { 'cache-control': 'no-store' });
    }

    if (url.pathname === '/api/ai/settings/test' && request.method === 'POST') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      let rawBody: unknown = {};
      try {
        rawBody = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
      }
      const validated = validateAiSettingsInput(rawBody);
      if (!validated.ok) {
        return jsonResponse({ error: validated.error }, 400);
      }
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      let apiKey = validated.data.apiKey;
      if (!apiKey && !validated.data.clearApiKey) {
        const existing = await env.DB.prepare(
          'SELECT api_key_encrypted FROM workspace_ai_settings WHERE workspace_id = ?1'
        )
          .bind(wsId)
          .first<{ api_key_encrypted: string | null }>();
        if (existing?.api_key_encrypted) {
          apiKey = (await decryptAiSecret(existing.api_key_encrypted, env.BETTER_AUTH_SECRET)) ?? undefined;
        }
      }
      const testOut = await testAiModelConnection({
        apiKey,
        provider: validated.data.provider,
        baseUrl: validated.data.baseUrl,
        model: validated.data.model,
      });
      if (!testOut.ok) {
        return jsonResponse({ ok: false, error: testOut.error }, testOut.status, { 'cache-control': 'no-store' });
      }
      return jsonResponse({ ok: true, model: testOut.model }, 200, { 'cache-control': 'no-store' });
    }

    // Server-side AI content generation, editing & translation proxy using Settings-configured model & key
    if (url.pathname === '/api/ai/assist' && request.method === 'POST') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      let rawBody: unknown;
      try {
        rawBody = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
      }
      const parsed = validateAiAssistRequest(rawBody);
      if (!parsed.ok) {
        return jsonResponse({ error: parsed.error }, 400);
      }
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      const settingsRow = await env.DB.prepare(
        'SELECT provider, base_url, model, api_key_encrypted FROM workspace_ai_settings WHERE workspace_id = ?1'
      )
        .bind(wsId)
        .first<{
          provider: string;
          base_url: string;
          model: string;
          api_key_encrypted: string | null;
        }>();
      const provider: AiProviderId =
        settingsRow && isAiProviderId(settingsRow.provider) ? settingsRow.provider : 'deepseek';
      const decryptedKey = settingsRow?.api_key_encrypted
        ? await decryptAiSecret(settingsRow.api_key_encrypted, env.BETTER_AUTH_SECRET)
        : null;
      const out = await runDeepSeekAiAssist({
        apiKey: decryptedKey ?? undefined,
        provider,
        baseUrl: settingsRow?.base_url,
        model: settingsRow?.model,
        input: parsed.data,
      });
      if (!out.ok) {
        return jsonResponse({ error: out.error }, out.status, { 'cache-control': 'no-store' });
      }
      return jsonResponse({ ok: true, ...out.result }, 200, { 'cache-control': 'no-store' });
    }

    // Allowlisted server-side news feed fetcher (WSJ, Bloomberg, Hacker News, Google Trends, GitHub Trending)
    if (url.pathname === '/api/feeds/fetch' && request.method === 'POST') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      let rawBody: unknown;
      try {
        rawBody = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
      }
      const parsed = validateFeedFetchRequest(rawBody);
      if (!parsed.ok) {
        return jsonResponse({ error: parsed.error }, 400);
      }
      const results = await Promise.all(parsed.subscriptions.map((sub) => fetchNewsFeed(sub)));
      return jsonResponse({ ok: true, results }, 200, { 'cache-control': 'no-store' });
    }

    // Horizon-inspired slim 2-pass feed curation (scoring, event deduplication, creator angles & daily briefing)
    if (url.pathname === '/api/feeds/curate' && request.method === 'POST') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      let rawBody: unknown;
      try {
        rawBody = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
      }
      const parsed = validateFeedCurateRequest(rawBody);
      if (!parsed.ok) {
        return jsonResponse({ error: parsed.error }, 400);
      }
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      const settingsRow = await env.DB.prepare(
        'SELECT provider, base_url, model, api_key_encrypted FROM workspace_ai_settings WHERE workspace_id = ?1'
      )
        .bind(wsId)
        .first<{
          provider: string;
          base_url: string;
          model: string;
          api_key_encrypted: string | null;
        }>();
      const provider: AiProviderId =
        settingsRow && isAiProviderId(settingsRow.provider) ? settingsRow.provider : 'deepseek';
      const decryptedKey = settingsRow?.api_key_encrypted
        ? await decryptAiSecret(settingsRow.api_key_encrypted, env.BETTER_AUTH_SECRET)
        : null;
      const out = await runFeedCurationPipeline({
        apiKey: decryptedKey ?? undefined,
        provider,
        baseUrl: settingsRow?.base_url,
        model: settingsRow?.model,
        input: parsed.data,
      });
      if (!out.ok) {
        return jsonResponse({ error: out.error }, out.status, { 'cache-control': 'no-store' });
      }
      return jsonResponse({ ok: true, ...out.result }, 200, { 'cache-control': 'no-store' });
    }

    // -----------------------------------------------------------------------
    // Lightweight Website Analytics (public beacon + authenticated workspace APIs)
    // -----------------------------------------------------------------------
    if (url.pathname === '/api/analytics/collect' && request.method === 'OPTIONS') {
      const origin = request.headers.get('origin');
      const headers: Record<string, string> = {
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'Content-Type',
        'access-control-max-age': '86400',
        vary: 'Origin',
      };
      if (origin && /^https?:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)) {
        headers['access-control-allow-origin'] = origin;
      }
      return new Response(null, { status: 204, headers });
    }

    if (url.pathname === '/api/analytics/collect' && request.method === 'POST') {
      if (!env.DB) return new Response(null, { status: 204 });
      const ua = request.headers.get('user-agent') || '';
      if (isBotUserAgent(ua)) {
        return new Response(null, { status: 204 });
      }
      let rawText = '';
      try {
        rawText = await request.text();
      } catch {
        return new Response(null, { status: 400 });
      }
      if (!rawText || rawText.length > 8192) {
        return new Response(null, { status: 413 });
      }
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        return new Response(null, { status: 400 });
      }
      const validated = validateBeaconPayload(parsedJson);
      if (!validated.ok) {
        return new Response(null, { status: 400 });
      }
      const beacon = validated.data;
      let siteRow: { id: string; workspace_id: string; domain: string } | null = null;
      try {
        siteRow = await env.DB.prepare(
          'SELECT id, workspace_id, domain FROM analytics_sites WHERE site_key = ?1'
        )
          .bind(beacon.siteKey)
          .first<{ id: string; workspace_id: string; domain: string }>();
      } catch {
        return new Response(null, { status: 204 });
      }
      if (!siteRow) {
        return new Response(null, { status: 404 });
      }
      const originHeader = request.headers.get('origin') || request.headers.get('referer');
      if (!isOriginAllowedForSite(originHeader, siteRow.domain)) {
        return new Response(null, { status: 403 });
      }
      const corsHeaders: Record<string, string> = { vary: 'Origin' };
      const exactOrigin = request.headers.get('origin');
      if (exactOrigin && isOriginAllowedForSite(exactOrigin, siteRow.domain)) {
        corsHeaders['access-control-allow-origin'] = exactOrigin;
      }

      const eventRowId = `${siteRow.id}:${beacon.eventId}`;
      if (beacon.type === 'duration') {
        await env.DB.prepare(
          `UPDATE analytics_events
           SET duration_sec = CASE WHEN ?1 > duration_sec THEN ?1 ELSE duration_sec END
           WHERE id = ?2 AND site_id = ?3`
        )
          .bind(beacon.durationSec, eventRowId, siteRow.id)
          .run();
        return new Response(null, { status: 204, headers: corsHeaders });
      }

      const cf = (request as unknown as { cf?: { country?: unknown; region?: unknown; city?: unknown } }).cf;
      const geo = resolveGeoFromRequest(cf, (name) => request.headers.get(name));
      const { deviceType, browser, os } = parseUserAgent(ua, beacon.screenWidth);
      const refHost = sanitizeReferrerHost(beacon.referrerHost, siteRow.domain);
      const nowIso = new Date().toISOString();

      await env.DB.prepare(
        `INSERT OR IGNORE INTO analytics_events
          (id, site_id, workspace_id, session_id, path, referrer_host, country, region, city, device_type, browser, os, duration_sec, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)`
      )
        .bind(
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
        )
        .run();

      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (url.pathname === '/api/github/stats' && request.method === 'GET') {
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) return jsonResponse({ error: 'Unauthorized' }, 401);
      const rawUsername = url.searchParams.get('username') || '';
      const force = url.searchParams.get('refresh') === '1';
      const result = await fetchGithubStats(rawUsername, {
        token: env.GITHUB_TOKEN,
        force,
      });
      if (!result.ok) {
        return jsonResponse({ error: result.error }, result.status);
      }
      return new Response(JSON.stringify({ stats: result.stats }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'private, no-store',
        },
      });
    }

    if (url.pathname === '/api/analytics/sites' && request.method === 'GET') {
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) return jsonResponse({ error: 'Unauthorized' }, 401);
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const rows = await env.DB.prepare(
        `SELECT s.id, s.name, s.domain, s.site_key, s.created_at, s.updated_at,
                COUNT(e.id) AS pageviews_24h,
                COUNT(DISTINCT e.session_id) AS visitors_24h
         FROM analytics_sites s
         LEFT JOIN analytics_events e
           ON e.site_id = s.id AND e.created_at >= ?2
         WHERE s.workspace_id = ?1
         GROUP BY s.id
         ORDER BY s.created_at DESC`
      )
        .bind(wsId, since24h)
        .all<{
          id: string;
          name: string;
          domain: string;
          site_key: string;
          created_at: string;
          updated_at: string;
          pageviews_24h: number;
          visitors_24h: number;
        }>();
      const sites: AnalyticsSite[] = rows.results.map((r) => ({
        id: r.id,
        name: r.name,
        domain: r.domain,
        siteKey: r.site_key,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        visitors24h: Number(r.visitors_24h) || 0,
        pageviews24h: Number(r.pageviews_24h) || 0,
      }));
      return jsonResponse({ sites }, 200, { 'cache-control': 'no-store' });
    }

    if (url.pathname === '/api/analytics/sites' && request.method === 'POST') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) return jsonResponse({ error: 'Unauthorized' }, 401);
      let body: { name?: unknown; domain?: unknown } = {};
      try {
        body = (await request.json()) as { name?: unknown; domain?: unknown };
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
      }
      const name = sanitizeSiteName(body.name);
      const domain = normalizeSiteDomain(body.domain);
      if (!name) return jsonResponse({ error: 'Please enter a valid site name.' }, 400);
      if (!domain) return jsonResponse({ error: 'Please enter a valid domain (e.g. matrixmenu.simplecoder.dev).' }, 400);
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      const countRow = await env.DB.prepare(
        'SELECT COUNT(*) AS cnt FROM analytics_sites WHERE workspace_id = ?1'
      )
        .bind(wsId)
        .first<{ cnt: number }>();
      if ((countRow?.cnt ?? 0) >= 30) {
        return jsonResponse({ error: 'Maximum of 30 analytics sites reached.' }, 400);
      }
      const now = new Date().toISOString();
      const id = `as_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const siteKey = generateSiteKey();
      await env.DB.prepare(
        `INSERT INTO analytics_sites (id, workspace_id, name, domain, site_key, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`
      )
        .bind(id, wsId, name, domain, siteKey, now, now)
        .run();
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
      return jsonResponse({ site }, 201, { 'cache-control': 'no-store' });
    }

    const analyticsDeleteMatch = /^\/api\/analytics\/sites\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
    if (analyticsDeleteMatch && request.method === 'DELETE') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) return jsonResponse({ error: 'Unauthorized' }, 401);
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      const siteId = analyticsDeleteMatch[1];
      await env.DB.prepare('DELETE FROM analytics_sites WHERE id = ?1 AND workspace_id = ?2')
        .bind(siteId, wsId)
        .run();
      return jsonResponse({ ok: true }, 200, { 'cache-control': 'no-store' });
    }

    if (url.pathname === '/api/analytics/stats' && request.method === 'GET') {
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) return jsonResponse({ error: 'Unauthorized' }, 401);
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      const siteId = (url.searchParams.get('siteId') || '').trim();
      if (!siteId) return jsonResponse({ error: 'siteId is required.' }, 400);
      const siteRow = await env.DB.prepare(
        `SELECT id, name, domain, site_key, created_at, updated_at
         FROM analytics_sites WHERE id = ?1 AND workspace_id = ?2`
      )
        .bind(siteId, wsId)
        .first<{
          id: string;
          name: string;
          domain: string;
          site_key: string;
          created_at: string;
          updated_at: string;
        }>();
      if (!siteRow) return jsonResponse({ error: 'Site not found.' }, 404);

      const range = normalizeAnalyticsRange(url.searchParams.get('start'), url.searchParams.get('end'));
      const eventRows = await env.DB.prepare(
        `SELECT session_id, path, referrer_host, country, region, city, device_type, browser, os, duration_sec, created_at
         FROM analytics_events
         WHERE site_id = ?1 AND workspace_id = ?2 AND created_at >= ?3 AND created_at < ?4
         ORDER BY created_at DESC
         LIMIT 50000`
      )
        .bind(siteRow.id, wsId, range.startIso, range.endIsoExclusive)
        .all<AnalyticsEventRow>();

      const site: AnalyticsSite = {
        id: siteRow.id,
        name: siteRow.name,
        domain: siteRow.domain,
        siteKey: siteRow.site_key,
        createdAt: siteRow.created_at,
        updatedAt: siteRow.updated_at,
      };
      return jsonResponse(buildAnalyticsStats(site, range, eventRows.results), 200, {
        'cache-control': 'no-store',
      });
    }

    // Payment Gateway Integration Routes (Stripe & Creem with 2h configurable cache snapshot)
    interface WorkerPaymentConnRow {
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

    const getWorkerPaymentSettings = async (wsId: string): Promise<PaymentSettingsPublic> => {
      if (!env.DB) {
        return { cacheTtlMinutes: DEFAULT_PAYMENT_CACHE_TTL_MINUTES, updatedAt: null };
      }
      const row = await env.DB.prepare(
        'SELECT cache_ttl_minutes, updated_at FROM workspace_payment_settings WHERE workspace_id = ?1'
      )
        .bind(wsId)
        .first<{ cache_ttl_minutes: number; updated_at: string }>();
      return {
        cacheTtlMinutes: row ? Number(row.cache_ttl_minutes) : DEFAULT_PAYMENT_CACHE_TTL_MINUTES,
        updatedAt: row?.updated_at ?? null,
      };
    };

    const toPublicWorkerPaymentConn = (
      row: WorkerPaymentConnRow,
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

    const refreshWorkerPaymentConnection = async (
      row: WorkerPaymentConnRow
    ): Promise<{ row: WorkerPaymentConnRow; syncOk: boolean; error?: string }> => {
      if (!env.DB || !env.BETTER_AUTH_SECRET || !row.api_key_encrypted) {
        return { row, syncOk: false, error: 'Payment gateway API key is not configured.' };
      }
      const apiKey = await decryptAiSecret(row.api_key_encrypted, env.BETTER_AUTH_SECRET);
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
          await env.DB.prepare(
            'UPDATE payment_connections SET last_error = ?1, updated_at = ?2 WHERE id = ?3 AND workspace_id = ?4'
          )
            .bind(result.error, now, row.id, row.workspace_id)
            .run();
          return {
            row: { ...row, last_error: result.error, updated_at: now },
            syncOk: false,
            error: result.error,
          };
        }
        const snapJson = JSON.stringify(result.snapshot);
        await env.DB.prepare(
          'UPDATE payment_connections SET snapshot_json = ?1, last_synced_at = ?2, last_error = NULL, updated_at = ?3 WHERE id = ?4 AND workspace_id = ?5'
        )
          .bind(snapJson, now, now, row.id, row.workspace_id)
          .run();
        return {
          row: { ...row, snapshot_json: snapJson, last_synced_at: now, last_error: null, updated_at: now },
          syncOk: true,
        };
      }

      const storedSubRows = await env.DB.prepare(
        `SELECT external_sub_id, product_id, product_name, customer_email, status, amount_cents, currency, interval_unit, interval_count, current_period_end, updated_at
         FROM payment_webhook_subscriptions WHERE connection_id = ?1 AND workspace_id = ?2`
      )
        .bind(row.id, row.workspace_id)
        .all<{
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
        }>();

      const storedSubscriptions: StoredSubscriptionRecord[] = storedSubRows.results.map((s) => ({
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
        await env.DB.prepare(
          'UPDATE payment_connections SET last_error = ?1, updated_at = ?2 WHERE id = ?3 AND workspace_id = ?4'
        )
          .bind(result.error, now, row.id, row.workspace_id)
          .run();
        return {
          row: { ...row, last_error: result.error, updated_at: now },
          syncOk: false,
          error: result.error,
        };
      }

      for (const sub of result.discoveredSubscriptions) {
        await env.DB.prepare(
          `INSERT INTO payment_webhook_subscriptions
            (id, connection_id, workspace_id, provider, external_sub_id, product_id, product_name, customer_email, status, amount_cents, currency, interval_unit, interval_count, current_period_end, updated_at)
           VALUES (?1, ?2, ?3, 'creem', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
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
          .bind(
            `pws_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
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
          )
          .run();
      }

      const snapJson = JSON.stringify(result.snapshot);
      await env.DB.prepare(
        'UPDATE payment_connections SET snapshot_json = ?1, last_synced_at = ?2, last_error = NULL, updated_at = ?3 WHERE id = ?4 AND workspace_id = ?5'
      )
        .bind(snapJson, now, now, row.id, row.workspace_id)
        .run();
      return {
        row: { ...row, snapshot_json: snapJson, last_synced_at: now, last_error: null, updated_at: now },
        syncOk: true,
      };
    };

    const creemWebhookMatch = /^\/api\/payments\/webhook\/creem\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
    if (creemWebhookMatch && request.method === 'POST') {
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const connId = sanitizePaymentId(creemWebhookMatch[1]);
      if (!connId) return jsonResponse({ error: 'Invalid connection ID.' }, 400);
      const rawBody = await request.text();
      if (!rawBody) return jsonResponse({ error: 'Empty webhook payload.' }, 400);

      let conn: {
        id: string;
        workspace_id: string;
        provider: string;
        webhook_secret_encrypted: string | null;
      } | null = null;
      try {
        conn = await env.DB.prepare(
          'SELECT id, workspace_id, provider, webhook_secret_encrypted FROM payment_connections WHERE id = ?1'
        )
          .bind(connId)
          .first();
      } catch {
        conn = null;
      }
      if (!conn || conn.provider !== 'creem') {
        return jsonResponse({ error: 'Creem payment connection not found.' }, 404);
      }
      if (!conn.webhook_secret_encrypted) {
        return jsonResponse({ error: 'Webhook signing secret is not configured.' }, 400);
      }
      const secret = await decryptAiSecret(conn.webhook_secret_encrypted, env.BETTER_AUTH_SECRET);
      if (!secret) return jsonResponse({ error: 'Unable to verify webhook secret.' }, 500);
      const sigHeader = request.headers.get('creem-signature') ?? request.headers.get('x-creem-signature');
      const validSig = await verifyCreemWebhookSignature(rawBody, sigHeader, secret);
      if (!validSig) return jsonResponse({ error: 'Invalid webhook signature.' }, 401);

      let payload: unknown;
      try {
        payload = JSON.parse(rawBody);
      } catch {
        return jsonResponse({ error: 'Malformed JSON payload.' }, 400);
      }
      const sub = extractCreemWebhookSubscription(payload);
      if (sub) {
        await env.DB.prepare(
          `INSERT INTO payment_webhook_subscriptions
            (id, connection_id, workspace_id, provider, external_sub_id, product_id, product_name, customer_email, status, amount_cents, currency, interval_unit, interval_count, current_period_end, updated_at)
           VALUES (?1, ?2, ?3, 'creem', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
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
          .bind(
            `pws_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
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
          )
          .run();
        await env.DB.prepare(
          'UPDATE payment_connections SET last_synced_at = NULL, updated_at = ?1 WHERE id = ?2'
        )
          .bind(new Date().toISOString(), conn.id)
          .run();
      }
      return jsonResponse({ ok: true });
    }

    if (url.pathname === '/api/payments/settings' && request.method === 'GET') {
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) return jsonResponse({ error: 'Unauthorized' }, 401);
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      const settings = await getWorkerPaymentSettings(wsId);
      return jsonResponse({ settings }, 200, { 'cache-control': 'no-store' });
    }

    if (url.pathname === '/api/payments/settings' && request.method === 'PUT') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) return jsonResponse({ error: 'Unauthorized' }, 401);
      let body: { cacheTtlMinutes?: unknown } = {};
      try {
        body = (await request.json()) as { cacheTtlMinutes?: unknown };
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
      }
      const minutes = normalizeCacheTtlMinutes(body.cacheTtlMinutes);
      if (minutes === null) {
        return jsonResponse({ error: 'Cache interval must be an integer between 0 and 1440 minutes.' }, 400);
      }
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      const now = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO workspace_payment_settings (workspace_id, cache_ttl_minutes, updated_at)
         VALUES (?1, ?2, ?3)
         ON CONFLICT(workspace_id) DO UPDATE SET
          cache_ttl_minutes = excluded.cache_ttl_minutes,
          updated_at = excluded.updated_at`
      )
        .bind(wsId, minutes, now)
        .run();
      return jsonResponse({ ok: true, settings: { cacheTtlMinutes: minutes, updatedAt: now } }, 200, {
        'cache-control': 'no-store',
      });
    }

    if (url.pathname === '/api/payments/connections' && request.method === 'GET') {
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) return jsonResponse({ error: 'Unauthorized' }, 401);
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      const settings = await getWorkerPaymentSettings(wsId);
      const projectIdFilter = sanitizePaymentId(url.searchParams.get('projectId'));
      const siteIdFilter = sanitizePaymentId(url.searchParams.get('siteId'));
      const autoRefreshParam = url.searchParams.get('autoRefresh');
      const autoRefresh = autoRefreshParam !== '0' && autoRefreshParam !== 'false';

      const allRows = await env.DB.prepare(
        `SELECT id, workspace_id, project_id, site_id, provider, mode, label, product_filter,
                api_key_encrypted, api_key_hint, webhook_secret_encrypted, webhook_secret_hint,
                snapshot_json, last_synced_at, last_error, created_at, updated_at
         FROM payment_connections WHERE workspace_id = ?1 ORDER BY created_at DESC`
      )
        .bind(wsId)
        .all<WorkerPaymentConnRow>();

      let rows = allRows.results;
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
          const refreshed = await refreshWorkerPaymentConnection(row);
          results.push(toPublicWorkerPaymentConn(refreshed.row, settings.cacheTtlMinutes, false));
        } else {
          results.push(toPublicWorkerPaymentConn(row, settings.cacheTtlMinutes, Boolean(row.snapshot_json)));
        }
      }

      return jsonResponse({ connections: results, settings }, 200, { 'cache-control': 'no-store' });
    }

    if (url.pathname === '/api/payments/connections' && request.method === 'POST') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) return jsonResponse({ error: 'Unauthorized' }, 401);
      let rawBody: unknown = {};
      try {
        rawBody = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
      }
      const validated = validatePaymentConnectionInput(rawBody, { isCreate: true });
      if (!validated.ok) return jsonResponse({ error: validated.error }, 400);

      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      const countRow = await env.DB.prepare(
        'SELECT COUNT(*) AS cnt FROM payment_connections WHERE workspace_id = ?1'
      )
        .bind(wsId)
        .first<{ cnt: number }>();
      if ((countRow?.cnt ?? 0) >= 30) {
        return jsonResponse({ error: 'Maximum of 30 payment gateway connections reached.' }, 400);
      }

      const d = validated.data;
      if (d.siteId) {
        const siteOwned = await env.DB.prepare(
          'SELECT id FROM analytics_sites WHERE id = ?1 AND workspace_id = ?2'
        )
          .bind(d.siteId, wsId)
          .first<{ id: string }>();
        if (!siteOwned) {
          return jsonResponse({ error: 'Selected analytics site does not exist in your workspace.' }, 400);
        }
      }

      let initialSnapshotJson: string | null = null;
      let initialSyncAt: string | null = null;
      let initialCreemSubs: StoredSubscriptionRecord[] = [];
      if (d.provider === 'stripe' && d.apiKey) {
        const testRes = await fetchStripeMetricsSnapshot({
          apiKey: d.apiKey,
          productFilter: d.productFilter,
        });
        if (!testRes.ok) return jsonResponse({ error: testRes.error }, 400);
        initialSnapshotJson = JSON.stringify(testRes.snapshot);
        initialSyncAt = testRes.snapshot.fetchedAt;
      } else if (d.provider === 'creem' && d.apiKey) {
        const testRes = await fetchCreemMetricsSnapshot({
          apiKey: d.apiKey,
          mode: d.mode,
          productFilter: d.productFilter,
          storedSubscriptions: [],
        });
        if (!testRes.ok) return jsonResponse({ error: testRes.error }, 400);
        initialSnapshotJson = JSON.stringify(testRes.snapshot);
        initialSyncAt = testRes.snapshot.fetchedAt;
        initialCreemSubs = testRes.discoveredSubscriptions;
      }

      const apiKeyEnc = d.apiKey ? await encryptAiSecret(d.apiKey, env.BETTER_AUTH_SECRET) : null;
      const apiKeyHint = d.apiKey ? maskAiApiKey(d.apiKey) : null;
      const webhookEnc = d.webhookSecret
        ? await encryptAiSecret(d.webhookSecret, env.BETTER_AUTH_SECRET)
        : null;
      const webhookHint = d.webhookSecret ? maskAiApiKey(d.webhookSecret) : null;
      const now = new Date().toISOString();
      const id = `pay_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

      await env.DB.prepare(
        `INSERT INTO payment_connections
          (id, workspace_id, project_id, site_id, provider, mode, label, product_filter, api_key_encrypted, api_key_hint, webhook_secret_encrypted, webhook_secret_hint, snapshot_json, last_synced_at, last_error, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, NULL, ?15, ?16)`
      )
        .bind(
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
        )
        .run();

      for (const sub of initialCreemSubs) {
        await env.DB.prepare(
          `INSERT INTO payment_webhook_subscriptions
            (id, connection_id, workspace_id, provider, external_sub_id, product_id, product_name, customer_email, status, amount_cents, currency, interval_unit, interval_count, current_period_end, updated_at)
           VALUES (?1, ?2, ?3, 'creem', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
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
          .bind(
            `pws_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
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
          )
          .run();
      }

      const row = await env.DB.prepare(
        `SELECT id, workspace_id, project_id, site_id, provider, mode, label, product_filter,
                api_key_encrypted, api_key_hint, webhook_secret_encrypted, webhook_secret_hint,
                snapshot_json, last_synced_at, last_error, created_at, updated_at
         FROM payment_connections WHERE id = ?1 AND workspace_id = ?2`
      )
        .bind(id, wsId)
        .first<WorkerPaymentConnRow>();
      const settings = await getWorkerPaymentSettings(wsId);
      return jsonResponse(
        { connection: row ? toPublicWorkerPaymentConn(row, settings.cacheTtlMinutes, false) : null },
        201,
        { 'cache-control': 'no-store' }
      );
    }

    const paymentRefreshMatch = /^\/api\/payments\/connections\/([A-Za-z0-9_-]+)\/refresh$/.exec(url.pathname);
    if (paymentRefreshMatch && request.method === 'POST') {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) return jsonResponse({ error: 'Unauthorized' }, 401);
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      const connId = paymentRefreshMatch[1];
      const row = await env.DB.prepare(
        `SELECT id, workspace_id, project_id, site_id, provider, mode, label, product_filter,
                api_key_encrypted, api_key_hint, webhook_secret_encrypted, webhook_secret_hint,
                snapshot_json, last_synced_at, last_error, created_at, updated_at
         FROM payment_connections WHERE id = ?1 AND workspace_id = ?2`
      )
        .bind(connId, wsId)
        .first<WorkerPaymentConnRow>();
      if (!row) return jsonResponse({ error: 'Payment connection not found.' }, 404);
      const synced = await refreshWorkerPaymentConnection(row);
      const settings = await getWorkerPaymentSettings(wsId);
      return jsonResponse(
        {
          ok: synced.syncOk,
          error: synced.error ?? null,
          connection: toPublicWorkerPaymentConn(synced.row, settings.cacheTtlMinutes, false),
        },
        200,
        { 'cache-control': 'no-store' }
      );
    }

    const paymentConnMatch = /^\/api\/payments\/connections\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
    if (paymentConnMatch && (request.method === 'PUT' || request.method === 'DELETE')) {
      if (!isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) return jsonResponse({ error: 'Unauthorized' }, 401);
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(env.DB, ctx.user);
      const connId = paymentConnMatch[1];

      if (request.method === 'DELETE') {
        await env.DB.prepare('DELETE FROM payment_connections WHERE id = ?1 AND workspace_id = ?2')
          .bind(connId, wsId)
          .run();
        return jsonResponse({ ok: true }, 200, { 'cache-control': 'no-store' });
      }

      const existing = await env.DB.prepare(
        `SELECT id, workspace_id, project_id, site_id, provider, mode, label, product_filter,
                api_key_encrypted, api_key_hint, webhook_secret_encrypted, webhook_secret_hint,
                snapshot_json, last_synced_at, last_error, created_at, updated_at
         FROM payment_connections WHERE id = ?1 AND workspace_id = ?2`
      )
        .bind(connId, wsId)
        .first<WorkerPaymentConnRow>();
      if (!existing) return jsonResponse({ error: 'Payment connection not found.' }, 404);

      let rawBody: unknown = {};
      try {
        rawBody = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
      }
      const validated = validatePaymentConnectionInput(rawBody, { isCreate: false });
      if (!validated.ok) return jsonResponse({ error: validated.error }, 400);
      const d = validated.data;
      if (d.siteId) {
        const siteOwned = await env.DB.prepare(
          'SELECT id FROM analytics_sites WHERE id = ?1 AND workspace_id = ?2'
        )
          .bind(d.siteId, wsId)
          .first<{ id: string }>();
        if (!siteOwned) {
          return jsonResponse({ error: 'Selected analytics site does not exist in your workspace.' }, 400);
        }
      }

      let nextApiKeyEnc = existing.api_key_encrypted;
      let nextApiKeyHint = existing.api_key_hint;
      if (d.clearApiKey) {
        nextApiKeyEnc = null;
        nextApiKeyHint = null;
      } else if (d.apiKey) {
        nextApiKeyEnc = await encryptAiSecret(d.apiKey, env.BETTER_AUTH_SECRET);
        nextApiKeyHint = maskAiApiKey(d.apiKey);
      }

      let nextWebhookEnc = existing.webhook_secret_encrypted;
      let nextWebhookHint = existing.webhook_secret_hint;
      if (d.clearWebhookSecret) {
        nextWebhookEnc = null;
        nextWebhookHint = null;
      } else if (d.webhookSecret) {
        nextWebhookEnc = await encryptAiSecret(d.webhookSecret, env.BETTER_AUTH_SECRET);
        nextWebhookHint = maskAiApiKey(d.webhookSecret);
      }

      const now = new Date().toISOString();
      await env.DB.prepare(
        `UPDATE payment_connections SET
          project_id = ?1, site_id = ?2, provider = ?3, mode = ?4, label = ?5, product_filter = ?6,
          api_key_encrypted = ?7, api_key_hint = ?8, webhook_secret_encrypted = ?9, webhook_secret_hint = ?10,
          updated_at = ?11
         WHERE id = ?12 AND workspace_id = ?13`
      )
        .bind(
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
        )
        .run();

      const updatedRow = (await env.DB.prepare(
        `SELECT id, workspace_id, project_id, site_id, provider, mode, label, product_filter,
                api_key_encrypted, api_key_hint, webhook_secret_encrypted, webhook_secret_hint,
                snapshot_json, last_synced_at, last_error, created_at, updated_at
         FROM payment_connections WHERE id = ?1 AND workspace_id = ?2`
      )
        .bind(connId, wsId)
        .first<WorkerPaymentConnRow>())!;

      const synced = updatedRow.api_key_encrypted
        ? await refreshWorkerPaymentConnection(updatedRow)
        : { row: updatedRow, syncOk: true };
      if (!synced.syncOk && d.apiKey) {
        await env.DB.prepare(
          'UPDATE payment_connections SET api_key_encrypted = ?1, api_key_hint = ?2, last_error = ?3 WHERE id = ?4 AND workspace_id = ?5'
        )
          .bind(
            existing.api_key_encrypted,
            existing.api_key_hint,
            synced.error || 'Key verification failed',
            connId,
            wsId
          )
          .run();
        return jsonResponse({ error: synced.error || 'API key verification failed.' }, 400);
      }

      const settings = await getWorkerPaymentSettings(wsId);
      return jsonResponse(
        { connection: toPublicWorkerPaymentConn(synced.row, settings.cacheTtlMinutes, false) },
        200,
        { 'cache-control': 'no-store' }
      );
    }

    // --- Reddit Campaigns (Tavily + Exa free search APIs + BYO AI 2-stage filter + Extension read/fill) ---
    if (url.pathname.startsWith('/api/reddit/')) {
      const safeJsonParseArray = <T,>(raw: unknown): T[] => {
        if (typeof raw !== 'string' || !raw.trim()) return [];
        try {
          const parsed = JSON.parse(raw);
          return Array.isArray(parsed) ? (parsed as T[]) : [];
        } catch {
          return [];
        }
      };
      const mapCampaign = (row: Record<string, unknown>): RedditCampaign => ({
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
      });
      const mapOpp = (row: Record<string, unknown>): RedditOpportunity => ({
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
        metaScore:
          row.meta_score === null || row.meta_score === undefined ? null : Number(row.meta_score),
        metaVerdict:
          row.meta_verdict === 'keep' || row.meta_verdict === 'skip' ? row.meta_verdict : null,
        metaReason: String(row.meta_reason || ''),
        intentTags: safeJsonParseArray<string>(row.intent_tags_json),
        deepFetchedAt: row.deep_fetched_at ? String(row.deep_fetched_at) : null,
        deepBody: String(row.deep_body || ''),
        deepScore:
          row.deep_score === null || row.deep_score === undefined ? null : Number(row.deep_score),
        deepVerdict:
          row.deep_verdict === 'keep' || row.deep_verdict === 'skip' ? row.deep_verdict : null,
        deepSummary: String(row.deep_summary || ''),
        promoWarning: String(row.promo_warning || ''),
        recommendedAngle: String(row.recommended_angle || ''),
        subredditRules: String(row.subreddit_rules || ''),
        upvotes: row.upvotes === null || row.upvotes === undefined ? null : Number(row.upvotes),
        commentCount:
          row.comment_count === null || row.comment_count === undefined
            ? null
            : Number(row.comment_count),
        isLocked: Number(row.is_locked) === 1,
        isArchived: Number(row.is_archived) === 1,
        status: (row.status as RedditOpportunityStatus) || 'new',
        createdAt: String(row.created_at || ''),
        updatedAt: String(row.updated_at || ''),
      });
      const mapComment = (row: Record<string, unknown>): RedditCommentItem => ({
        id: String(row.id),
        opportunityId: String(row.opportunity_id || ''),
        commentId: String(row.comment_id || ''),
        authorHandle: String(row.author_handle || ''),
        body: String(row.body || ''),
        score: row.score === null || row.score === undefined ? null : Number(row.score),
        permalink: String(row.permalink || ''),
        intentScore:
          row.intent_score === null || row.intent_score === undefined
            ? null
            : Number(row.intent_score),
        intentReason: String(row.intent_reason || ''),
        isHighlighted: Number(row.is_highlighted) === 1,
        createdAt: String(row.created_at || ''),
      });
      const mapLead = (row: Record<string, unknown>): RedditLead => ({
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
      });
      const mapDraft = (row: Record<string, unknown>): RedditReplyDraft => ({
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
      });
      const computePacing = (drafts: RedditReplyDraft[]): RedditPacingStats => {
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
      };

      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'DB/Auth bindings are not configured.' }, 503);
      }
      const db = env.DB;
      const authSecret = env.BETTER_AUTH_SECRET;
      const isMutation = request.method !== 'GET' && request.method !== 'HEAD';
      if (isMutation && !isSameHostOrigin(request, url)) {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) return jsonResponse({ error: 'Unauthorized' }, 401);
      const wsId = await ensureWorkerMediaSchemaAndWorkspace(db, ctx.user);

      const loadSearchKeys = async (): Promise<RedditSearchKeyPublic[]> => {
        const month = currentUsageMonth();
        const res = await db
          .prepare(
            `SELECT provider, api_key_encrypted, api_key_hint, monthly_searches_used, usage_month,
                    last_tested_at, last_error, updated_at
             FROM reddit_search_keys WHERE workspace_id = ?1`
          )
          .bind(wsId)
          .all<Record<string, unknown>>();
        const byProvider = new Map((res.results || []).map((r) => [String(r.provider), r]));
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
      };

      const resolveAiConfig = async () => {
        const settingsRow = await db
          .prepare(
            'SELECT provider, base_url, model, api_key_encrypted FROM workspace_ai_settings WHERE workspace_id = ?1'
          )
          .bind(wsId)
          .first<{
            provider: string;
            base_url: string;
            model: string;
            api_key_encrypted: string | null;
          }>();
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
      };

      const upsertLead = async (
        rawHandle: string,
        opportunityId: string,
        score?: number | null,
        painSummary?: string
      ) => {
        const handle = normalizeRedditHandle(rawHandle);
        if (!handle) return;
        const now = new Date().toISOString();
        const existing = await db
          .prepare(
            'SELECT id, top_intent_score, pain_summary FROM reddit_leads WHERE workspace_id = ?1 AND author_handle = ?2'
          )
          .bind(wsId, handle)
          .first<{ id: string; top_intent_score: number | null; pain_summary: string }>();
        if (existing) {
          const nextScore =
            typeof score === 'number'
              ? Math.max(existing.top_intent_score ?? 0, score)
              : existing.top_intent_score;
          const nextPain = painSummary?.trim()
            ? painSummary.trim().slice(0, 320)
            : existing.pain_summary;
          await db
            .prepare(
              `UPDATE reddit_leads SET
                seen_count = seen_count + 1, top_intent_score = ?1, pain_summary = ?2,
                last_opportunity_id = ?3, updated_at = ?4
               WHERE id = ?5 AND workspace_id = ?6`
            )
            .bind(nextScore, nextPain, opportunityId, now, existing.id, wsId)
            .run();
        } else {
          await db
            .prepare(
              `INSERT INTO reddit_leads
                (id, workspace_id, author_handle, seen_count, top_intent_score, pain_summary, last_opportunity_id, status, updated_at)
               VALUES (?1, ?2, ?3, 1, ?4, ?5, ?6, 'discovered', ?7)`
            )
            .bind(
              crypto.randomUUID(),
              wsId,
              handle,
              typeof score === 'number' ? score : null,
              painSummary?.trim().slice(0, 320) || '',
              opportunityId,
              now
            )
            .run();
        }
      };

      const readJson = async (): Promise<Record<string, unknown> | null> => {
        try {
          const val = await request.json();
          return val && typeof val === 'object' && !Array.isArray(val)
            ? (val as Record<string, unknown>)
            : {};
        } catch {
          return null;
        }
      };

      const noStore = { 'cache-control': 'no-store' };

      if (url.pathname === '/api/reddit/overview' && request.method === 'GET') {
        const [searchKeys, campRes, oppRes, commRes, leadRes, draftRes] = await Promise.all([
          loadSearchKeys(),
          db
            .prepare('SELECT * FROM reddit_campaigns WHERE workspace_id = ?1 ORDER BY created_at DESC')
            .bind(wsId)
            .all<Record<string, unknown>>(),
          db
            .prepare(
              'SELECT * FROM reddit_opportunities WHERE workspace_id = ?1 ORDER BY updated_at DESC LIMIT 300'
            )
            .bind(wsId)
            .all<Record<string, unknown>>(),
          db
            .prepare(
              'SELECT * FROM reddit_comments WHERE workspace_id = ?1 ORDER BY is_highlighted DESC, intent_score DESC, created_at DESC LIMIT 400'
            )
            .bind(wsId)
            .all<Record<string, unknown>>(),
          db
            .prepare(
              'SELECT * FROM reddit_leads WHERE workspace_id = ?1 ORDER BY COALESCE(top_intent_score, -1) DESC, updated_at DESC LIMIT 200'
            )
            .bind(wsId)
            .all<Record<string, unknown>>(),
          db
            .prepare(
              'SELECT * FROM reddit_reply_drafts WHERE workspace_id = ?1 ORDER BY updated_at DESC LIMIT 200'
            )
            .bind(wsId)
            .all<Record<string, unknown>>(),
        ]);
        const drafts = (draftRes.results || []).map(mapDraft);
        return jsonResponse(
          {
            searchKeys,
            campaigns: (campRes.results || []).map(mapCampaign),
            opportunities: (oppRes.results || []).map(mapOpp),
            comments: (commRes.results || []).map(mapComment),
            leads: (leadRes.results || []).map(mapLead),
            drafts,
            pacing: computePacing(drafts),
          },
          200,
          noStore
        );
      }

      const keyTestMatch = /^\/api\/reddit\/keys\/(tavily|exa)\/test$/.exec(url.pathname);
      if (keyTestMatch && request.method === 'POST') {
        const provider = keyTestMatch[1] as RedditSearchProvider;
        const row = await db
          .prepare(
            'SELECT api_key_encrypted FROM reddit_search_keys WHERE workspace_id = ?1 AND provider = ?2'
          )
          .bind(wsId, provider)
          .first<{ api_key_encrypted: string | null }>();
        if (!row?.api_key_encrypted) {
          return jsonResponse({ error: `No ${provider} API key saved yet.` }, 400, noStore);
        }
        const apiKey = await decryptAiSecret(row.api_key_encrypted, authSecret);
        if (!apiKey) return jsonResponse({ error: 'Failed to decrypt saved API key.' }, 500, noStore);
        const check = await testRedditSearchApiKey(provider, apiKey);
        const now = new Date().toISOString();
        await db
          .prepare(
            'UPDATE reddit_search_keys SET last_tested_at = ?1, last_error = ?2, updated_at = ?3 WHERE workspace_id = ?4 AND provider = ?5'
          )
          .bind(now, check.ok ? null : check.error, now, wsId, provider)
          .run();
        const searchKeys = await loadSearchKeys();
        if (!check.ok) return jsonResponse({ error: check.error, searchKeys }, 400, noStore);
        return jsonResponse({ ok: true, searchKeys }, 200, noStore);
      }

      const keyMatch = /^\/api\/reddit\/keys\/(tavily|exa)$/.exec(url.pathname);
      if (keyMatch) {
        const provider = keyMatch[1] as RedditSearchProvider;
        if (request.method === 'DELETE') {
          await db
            .prepare('DELETE FROM reddit_search_keys WHERE workspace_id = ?1 AND provider = ?2')
            .bind(wsId, provider)
            .run();
          return jsonResponse({ ok: true, searchKeys: await loadSearchKeys() }, 200, noStore);
        }
        if (request.method === 'PUT') {
          const body = await readJson();
          if (!body) return jsonResponse({ error: 'Invalid JSON payload.' }, 400, noStore);
          const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
          if (!apiKey || apiKey.length < 8 || apiKey.length > 300) {
            return jsonResponse({ error: 'Please provide a valid API key.' }, 400, noStore);
          }
          let lastTestedAt: string | null = null;
          if (body.test) {
            const check = await testRedditSearchApiKey(provider, apiKey);
            if (!check.ok) return jsonResponse({ error: check.error }, 400, noStore);
            lastTestedAt = new Date().toISOString();
          }
          const enc = await encryptAiSecret(apiKey, authSecret);
          const hint = maskAiApiKey(apiKey);
          const now = new Date().toISOString();
          const month = currentUsageMonth();
          await db
            .prepare(
              `INSERT INTO reddit_search_keys
                (workspace_id, provider, api_key_encrypted, api_key_hint, monthly_searches_used, usage_month, last_tested_at, last_error, updated_at)
               VALUES (?1, ?2, ?3, ?4, 0, ?5, ?6, NULL, ?7)
               ON CONFLICT(workspace_id, provider) DO UPDATE SET
                api_key_encrypted = excluded.api_key_encrypted,
                api_key_hint = excluded.api_key_hint,
                last_tested_at = COALESCE(excluded.last_tested_at, reddit_search_keys.last_tested_at),
                last_error = NULL,
                updated_at = excluded.updated_at`
            )
            .bind(wsId, provider, enc, hint, month, lastTestedAt, now)
            .run();
          return jsonResponse({ searchKeys: await loadSearchKeys() }, 200, noStore);
        }
      }

      if (url.pathname === '/api/reddit/campaigns' && request.method === 'POST') {
        const body = await readJson();
        if (!body) return jsonResponse({ error: 'Invalid JSON payload.' }, 400, noStore);
        const parsed = validateCampaignInput(body);
        if (!parsed.ok) return jsonResponse({ error: parsed.error }, 400, noStore);
        const id = crypto.randomUUID();
        const now = new Date().toISOString();
        const d = parsed.data;
        await db
          .prepare(
            `INSERT INTO reddit_campaigns
              (id, workspace_id, project_id, name, product_summary, product_url, target_audience,
               keywords_json, competitors_json, subreddits_json, time_range, min_meta_score, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)`
          )
          .bind(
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
          )
          .run();
        const row = await db
          .prepare('SELECT * FROM reddit_campaigns WHERE id = ?1 AND workspace_id = ?2')
          .bind(id, wsId)
          .first<Record<string, unknown>>();
        return jsonResponse({ campaign: mapCampaign(row!) }, 201, noStore);
      }

      const campSearchMatch = /^\/api\/reddit\/campaigns\/([A-Za-z0-9_-]{1,80})\/search$/.exec(
        url.pathname
      );
      if (campSearchMatch && request.method === 'POST') {
        const campaignId = campSearchMatch[1];
        const body = (await readJson()) || {};
        const campaignRow = await db
          .prepare('SELECT * FROM reddit_campaigns WHERE id = ?1 AND workspace_id = ?2')
          .bind(campaignId, wsId)
          .first<Record<string, unknown>>();
        if (!campaignRow) return jsonResponse({ error: 'Campaign not found.' }, 404, noStore);
        const campaign = mapCampaign(campaignRow);
        const queries = buildCampaignSearchQueries(campaign);
        if (queries.length === 0) {
          return jsonResponse(
            { error: 'Add at least one keyword or subreddit to your campaign first.' },
            400,
            noStore
          );
        }
        const requestedProviders: RedditSearchProvider[] = Array.isArray(body.providers)
          ? body.providers.filter(isRedditSearchProvider)
          : [...REDDIT_SEARCH_PROVIDERS];
        if (requestedProviders.length === 0) {
          return jsonResponse(
            { error: 'Select at least one search provider (tavily or exa).' },
            400,
            noStore
          );
        }
        const keyRes = await db
          .prepare('SELECT provider, api_key_encrypted FROM reddit_search_keys WHERE workspace_id = ?1')
          .bind(wsId)
          .all<{ provider: string; api_key_encrypted: string | null }>();
        const activeProviders: Array<{ provider: RedditSearchProvider; apiKey: string }> = [];
        for (const provider of requestedProviders) {
          const row = (keyRes.results || []).find((r) => r.provider === provider);
          if (!row?.api_key_encrypted) continue;
          const decrypted = await decryptAiSecret(row.api_key_encrypted, authSecret);
          if (decrypted) activeProviders.push({ provider, apiKey: decrypted });
        }
        if (activeProviders.length === 0) {
          return jsonResponse(
            { error: 'Configure a Tavily or Exa AI API key in Campaign Settings before running search.' },
            400,
            noStore
          );
        }
        const policyBySub = new Map<string, RedditPromoPolicy>(
          campaign.subreddits.map((s) => [normalizeSubredditName(s.name).toLowerCase(), s.promoPolicy])
        );
        const errors: string[] = [];
        const diagnostics: RedditSearchProviderDiagnostic[] = [];
        let addedCount = 0;
        let duplicateCount = 0;
        let queriesRun = 0;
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
            queriesRun += 1;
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
              const existing = await db
                .prepare(
                  'SELECT id FROM reddit_opportunities WHERE workspace_id = ?1 AND canonical_post_id = ?2'
                )
                .bind(wsId, cand.canonicalPostId)
                .first<{ id: string }>();
              if (existing) {
                duplicateCount += 1;
                diag.duplicateCount += 1;
                continue;
              }
              const promoPolicy = policyBySub.get(cand.subreddit.toLowerCase()) || 'unknown';
              await db
                .prepare(
                  `INSERT OR IGNORE INTO reddit_opportunities
                    (id, workspace_id, campaign_id, canonical_post_id, url, subreddit, promo_policy,
                     source_engine, hit_type, target_comment_id, title, snippet, published_at, status, created_at, updated_at)
                   VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'new', ?14, ?15)`
                )
                .bind(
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
                )
                .run();
              addedCount += 1;
              diag.addedCount += 1;
            }
          }
          diagnostics.push(diag);
          await db
            .prepare(
              `UPDATE reddit_search_keys SET
                monthly_searches_used = CASE WHEN usage_month = ?1 THEN monthly_searches_used + ?2 ELSE ?3 END,
                usage_month = ?4, last_error = ?5, updated_at = ?6
               WHERE workspace_id = ?7 AND provider = ?8`
            )
            .bind(month, providerCalls, providerCalls, month, providerError, now, wsId, provider)
            .run();
        }
        const oppRes = await db
          .prepare(
            'SELECT * FROM reddit_opportunities WHERE workspace_id = ?1 ORDER BY updated_at DESC LIMIT 300'
          )
          .bind(wsId)
          .all<Record<string, unknown>>();
        return jsonResponse(
          {
            ok: true,
            addedCount,
            duplicateCount,
            queriesRun,
            errors,
            diagnostics,
            searchKeys: await loadSearchKeys(),
            opportunities: (oppRes.results || []).map(mapOpp),
          },
          200,
          noStore
        );
      }

      const campImportMatch = /^\/api\/reddit\/campaigns\/([A-Za-z0-9_-]{1,80})\/import-search-results$/.exec(
        url.pathname
      );
      if (campImportMatch && request.method === 'POST') {
        const campaignId = campImportMatch[1];
        const body = (await readJson()) || {};
        const campaignRow = await db
          .prepare('SELECT * FROM reddit_campaigns WHERE id = ?1 AND workspace_id = ?2')
          .bind(campaignId, wsId)
          .first<Record<string, unknown>>();
        if (!campaignRow) return jsonResponse({ error: 'Campaign not found.' }, 404, noStore);
        const campaign = mapCampaign(campaignRow);
        const rawItems = Array.isArray(body.items) ? body.items.slice(0, 40) : [];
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
          const existing = await db
            .prepare(
              'SELECT id, source_engine, discovery_source FROM reddit_opportunities WHERE workspace_id = ?1 AND canonical_post_id = ?2'
            )
            .bind(wsId, parsed.canonicalPostId)
            .first<{ id: string; source_engine: string; discovery_source?: string | null }>();
          if (existing) {
            if (existing.source_engine === 'manual' && !existing.discovery_source) {
              await db
                .prepare(
                  "UPDATE reddit_opportunities SET discovery_source = 'google', updated_at = ?1 WHERE id = ?2 AND workspace_id = ?3"
                )
                .bind(now, existing.id, wsId)
                .run();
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
            typeof item.snippet === 'string'
              ? item.snippet.replace(/\s+/g, ' ').trim().slice(0, 650)
              : '';
          const id = crypto.randomUUID();
          const insertWithEngine = (engine: 'google' | 'manual') =>
            db
              .prepare(
                `INSERT INTO reddit_opportunities
                  (id, workspace_id, campaign_id, canonical_post_id, url, subreddit, promo_policy,
                   source_engine, discovery_source, hit_type, target_comment_id, title, snippet, status, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'google', ?9, ?10, ?11, ?12, 'new', ?13, ?14)`
              )
              .bind(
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
              )
              .run();
          const countChanges = (r: { success?: boolean; meta?: { changes?: number } } | undefined) =>
            typeof r?.meta?.changes === 'number' ? r.meta.changes : r?.success ? 1 : 0;
          try {
            const resInsert = (await insertWithEngine('google')) as {
              success?: boolean;
              meta?: { changes?: number };
            };
            if (countChanges(resInsert) > 0) {
              addedCount += 1;
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : '';
            if (/CHECK constraint|SQLITE_CONSTRAINT_CHECK/i.test(msg)) {
              try {
                const fallbackInsert = (await insertWithEngine('manual')) as {
                  success?: boolean;
                  meta?: { changes?: number };
                };
                if (countChanges(fallbackInsert) > 0) {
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

        const oppRes = await db
          .prepare(
            'SELECT * FROM reddit_opportunities WHERE workspace_id = ?1 ORDER BY updated_at DESC LIMIT 300'
          )
          .bind(wsId)
          .all<Record<string, unknown>>();

        const diag: RedditSearchProviderDiagnostic = {
          provider: 'google',
          timeRange: campaign.timeRange,
          queriesRun: Math.max(1, Math.min(3, Number(body.queriesRun || 1) || 1)),
          rawCount: Math.max(rawItems.length, Number(body.rawCount || 0) || 0),
          keptCount,
          droppedCount,
          duplicateCount,
          addedCount,
          usedQuery: typeof body.query === 'string' ? body.query.slice(0, 180) : '',
          sampleDroppedUrls,
          notes: ['via Chrome extension (Google site:reddit.com)'],
          error: null,
        };

        return jsonResponse(
          {
            ok: true,
            addedCount,
            duplicateCount,
            droppedCount,
            diagnostics: [diag],
            opportunities: (oppRes.results || []).map(mapOpp),
          },
          200,
          noStore
        );
      }

      const campMatch = /^\/api\/reddit\/campaigns\/([A-Za-z0-9_-]{1,80})$/.exec(url.pathname);
      if (campMatch) {
        const id = campMatch[1];
        if (request.method === 'DELETE') {
          await db
            .prepare('DELETE FROM reddit_campaigns WHERE id = ?1 AND workspace_id = ?2')
            .bind(id, wsId)
            .run();
          return jsonResponse({ ok: true }, 200, noStore);
        }
        if (request.method === 'PUT') {
          const body = await readJson();
          if (!body) return jsonResponse({ error: 'Invalid JSON payload.' }, 400, noStore);
          const parsed = validateCampaignInput(body);
          if (!parsed.ok) return jsonResponse({ error: parsed.error }, 400, noStore);
          const existing = await db
            .prepare('SELECT id FROM reddit_campaigns WHERE id = ?1 AND workspace_id = ?2')
            .bind(id, wsId)
            .first<{ id: string }>();
          if (!existing) return jsonResponse({ error: 'Campaign not found.' }, 404, noStore);
          const now = new Date().toISOString();
          const d = parsed.data;
          await db
            .prepare(
              `UPDATE reddit_campaigns SET
                project_id = ?1, name = ?2, product_summary = ?3, product_url = ?4, target_audience = ?5,
                keywords_json = ?6, competitors_json = ?7, subreddits_json = ?8, time_range = ?9, min_meta_score = ?10, updated_at = ?11
               WHERE id = ?12 AND workspace_id = ?13`
            )
            .bind(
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
            )
            .run();
          const row = await db
            .prepare('SELECT * FROM reddit_campaigns WHERE id = ?1 AND workspace_id = ?2')
            .bind(id, wsId)
            .first<Record<string, unknown>>();
          return jsonResponse({ campaign: mapCampaign(row!) }, 200, noStore);
        }
      }

      if (url.pathname === '/api/reddit/opportunities/score-meta' && request.method === 'POST') {
        const body = (await readJson()) || {};
        const campaignId = sanitizeRedditId(body.campaignId);
        const autoSkip = Boolean(body.autoSkip);
        const ids = Array.isArray(body.ids)
          ? body.ids.map(sanitizeRedditId).filter((v): v is string => Boolean(v)).slice(0, 20)
          : [];
        const cRow = campaignId
          ? await db
              .prepare('SELECT * FROM reddit_campaigns WHERE id = ?1 AND workspace_id = ?2')
              .bind(campaignId, wsId)
              .first<Record<string, unknown>>()
          : await db
              .prepare(
                'SELECT * FROM reddit_campaigns WHERE workspace_id = ?1 ORDER BY created_at DESC LIMIT 1'
              )
              .bind(wsId)
              .first<Record<string, unknown>>();
        if (!cRow) {
          return jsonResponse(
            { error: 'Create a campaign first so AI knows your product context.' },
            400,
            noStore
          );
        }
        const campaign = mapCampaign(cRow);
        let rows: Record<string, unknown>[] = [];
        if (ids.length > 0) {
          const ph = ids.map((_, idx) => `?${idx + 2}`).join(',');
          const res = await db
            .prepare(
              `SELECT * FROM reddit_opportunities WHERE workspace_id = ?1 AND id IN (${ph}) LIMIT 20`
            )
            .bind(wsId, ...ids)
            .all<Record<string, unknown>>();
          rows = res.results || [];
        } else if (campaignId) {
          const res = await db
            .prepare(
              'SELECT * FROM reddit_opportunities WHERE workspace_id = ?1 AND campaign_id = ?2 AND meta_score IS NULL ORDER BY created_at DESC LIMIT 20'
            )
            .bind(wsId, campaignId)
            .all<Record<string, unknown>>();
          rows = res.results || [];
        } else {
          const res = await db
            .prepare(
              'SELECT * FROM reddit_opportunities WHERE workspace_id = ?1 AND meta_score IS NULL ORDER BY created_at DESC LIMIT 20'
            )
            .bind(wsId)
            .all<Record<string, unknown>>();
          rows = res.results || [];
        }
        if (rows.length === 0) {
          return jsonResponse({ ok: true, scoredCount: 0, opportunities: [] }, 200, noStore);
        }
        const aiCfg = await resolveAiConfig();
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
        if (!result.ok) return jsonResponse({ error: result.error }, result.status, noStore);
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
          await db
            .prepare(
              `UPDATE reddit_opportunities SET
                meta_score = ?1, meta_verdict = ?2, meta_reason = ?3, intent_tags_json = ?4, status = ?5, updated_at = ?6
               WHERE id = ?7 AND workspace_id = ?8`
            )
            .bind(
              s.metaScore,
              s.metaVerdict,
              s.metaReason,
              JSON.stringify(s.intentTags),
              nextStatus,
              now,
              s.id,
              wsId
            )
            .run();
        }
        const oppRes = await db
          .prepare(
            'SELECT * FROM reddit_opportunities WHERE workspace_id = ?1 ORDER BY updated_at DESC LIMIT 300'
          )
          .bind(wsId)
          .all<Record<string, unknown>>();
        return jsonResponse(
          {
            ok: true,
            scoredCount: result.scores.length,
            model: result.model,
            opportunities: (oppRes.results || []).map(mapOpp),
          },
          200,
          noStore
        );
      }

      if (url.pathname === '/api/reddit/opportunities/clip' && request.method === 'POST') {
        const body = await readJson();
        if (!body) return jsonResponse({ error: 'Invalid JSON payload.' }, 400, noStore);
        const parsedUrl = sanitizeRedditThreadUrl(body.url);
        if (!parsedUrl) {
          return jsonResponse(
            { error: 'Please paste a valid reddit.com thread or comment URL.' },
            400,
            noStore
          );
        }
        const existing = await db
          .prepare(
            'SELECT * FROM reddit_opportunities WHERE workspace_id = ?1 AND canonical_post_id = ?2'
          )
          .bind(wsId, parsedUrl.canonicalPostId)
          .first<Record<string, unknown>>();
        if (existing) {
          return jsonResponse({ opportunity: mapOpp(existing), duplicate: true }, 200, noStore);
        }
        const id = crypto.randomUUID();
        const campaignId = sanitizeRedditId(body.campaignId);
        const title =
          typeof body.title === 'string' && body.title.trim()
            ? body.title.trim().slice(0, 280)
            : `r/${parsedUrl.subreddit} thread`;
        const snippet = typeof body.snippet === 'string' ? body.snippet.trim().slice(0, 800) : '';
        const promoPolicy: RedditPromoPolicy =
          body.promoPolicy === 'promo_friendly' ||
          body.promoPolicy === 'moderate' ||
          body.promoPolicy === 'strict'
            ? body.promoPolicy
            : 'unknown';
        const now = new Date().toISOString();
        await db
          .prepare(
            `INSERT INTO reddit_opportunities
              (id, workspace_id, campaign_id, canonical_post_id, url, subreddit, promo_policy,
               source_engine, hit_type, target_comment_id, title, snippet, status, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'manual', ?8, ?9, ?10, ?11, 'shortlisted', ?12, ?13)`
          )
          .bind(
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
          )
          .run();
        const row = await db
          .prepare('SELECT * FROM reddit_opportunities WHERE id = ?1 AND workspace_id = ?2')
          .bind(id, wsId)
          .first<Record<string, unknown>>();
        return jsonResponse({ opportunity: mapOpp(row!), duplicate: false }, 201, noStore);
      }

      const oppActionMatch =
        /^\/api\/reddit\/opportunities\/([A-Za-z0-9_-]{1,80})\/(snapshot|analyze|draft)$/.exec(
          url.pathname
        );
      if (oppActionMatch && request.method === 'POST') {
        const oppId = oppActionMatch[1];
        const action = oppActionMatch[2];
        const body = (await readJson()) || {};
        const oppRow = await db
          .prepare('SELECT * FROM reddit_opportunities WHERE id = ?1 AND workspace_id = ?2')
          .bind(oppId, wsId)
          .first<Record<string, unknown>>();
        if (!oppRow) return jsonResponse({ error: 'Opportunity not found.' }, 404, noStore);

        if (action === 'snapshot') {
          const parsed = validateThreadSnapshotInput(body);
          if (!parsed.ok) return jsonResponse({ error: parsed.error }, 400, noStore);
          const d = parsed.data;
          const now = new Date().toISOString();
          const curStatus = String(oppRow.status || 'new');
          const nextStatus = curStatus === 'new' || curStatus === 'shortlisted' ? 'deep_read' : curStatus;
          await db
            .prepare(
              `UPDATE reddit_opportunities SET
                title = COALESCE(NULLIF(?1, ''), title),
                deep_fetched_at = ?2, deep_body = ?3,
                author_handle = COALESCE(NULLIF(?4, ''), author_handle),
                subreddit_rules = ?5, upvotes = ?6, comment_count = ?7,
                is_locked = ?8, is_archived = ?9, status = ?10, updated_at = ?11
               WHERE id = ?12 AND workspace_id = ?13`
            )
            .bind(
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
            )
            .run();
          for (const c of d.comments) {
            await db
              .prepare(
                `INSERT INTO reddit_comments
                  (id, workspace_id, opportunity_id, comment_id, author_handle, body, score, permalink, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                 ON CONFLICT(opportunity_id, comment_id) DO UPDATE SET
                  body = excluded.body,
                  score = excluded.score,
                  author_handle = CASE WHEN excluded.author_handle != '' THEN excluded.author_handle ELSE reddit_comments.author_handle END,
                  permalink = CASE WHEN excluded.permalink != '' THEN excluded.permalink ELSE reddit_comments.permalink END`
              )
              .bind(
                crypto.randomUUID(),
                wsId,
                oppId,
                c.commentId,
                c.authorHandle,
                c.body,
                c.score,
                c.permalink,
                now
              )
              .run();
            if (c.authorHandle) await upsertLead(c.authorHandle, oppId);
          }
          if (d.authorHandle) await upsertLead(d.authorHandle, oppId);
          const updatedOpp = await db
            .prepare('SELECT * FROM reddit_opportunities WHERE id = ?1 AND workspace_id = ?2')
            .bind(oppId, wsId)
            .first<Record<string, unknown>>();
          const commRes = await db
            .prepare(
              'SELECT * FROM reddit_comments WHERE workspace_id = ?1 AND opportunity_id = ?2 ORDER BY is_highlighted DESC, intent_score DESC, score DESC'
            )
            .bind(wsId, oppId)
            .all<Record<string, unknown>>();
          const leadRes = await db
            .prepare(
              'SELECT * FROM reddit_leads WHERE workspace_id = ?1 ORDER BY COALESCE(top_intent_score, -1) DESC, updated_at DESC LIMIT 200'
            )
            .bind(wsId)
            .all<Record<string, unknown>>();
          return jsonResponse(
            {
              ok: true,
              opportunity: mapOpp(updatedOpp!),
              comments: (commRes.results || []).map(mapComment),
              leads: (leadRes.results || []).map(mapLead),
            },
            200,
            noStore
          );
        }

        const opp = mapOpp(oppRow);
        const cRow = opp.campaignId
          ? await db
              .prepare('SELECT * FROM reddit_campaigns WHERE id = ?1 AND workspace_id = ?2')
              .bind(opp.campaignId, wsId)
              .first<Record<string, unknown>>()
          : await db
              .prepare(
                'SELECT * FROM reddit_campaigns WHERE workspace_id = ?1 ORDER BY created_at DESC LIMIT 1'
              )
              .bind(wsId)
              .first<Record<string, unknown>>();
        if (!cRow) {
          return jsonResponse(
            { error: 'Create a campaign first so AI knows your product context.' },
            400,
            noStore
          );
        }
        const campaign = mapCampaign(cRow);

        if (action === 'analyze') {
          if (!opp.deepBody && !opp.snippet) {
            return jsonResponse(
              { error: 'Read the thread with the extension (or paste text) first.' },
              400,
              noStore
            );
          }
          const commRes = await db
            .prepare(
              'SELECT * FROM reddit_comments WHERE workspace_id = ?1 AND opportunity_id = ?2 ORDER BY score DESC LIMIT 30'
            )
            .bind(wsId, oppId)
            .all<Record<string, unknown>>();
          const commentRows = (commRes.results || []).map(mapComment);
          const aiCfg = await resolveAiConfig();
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
          if (!result.ok) return jsonResponse({ error: result.error }, result.status, noStore);
          const a = result.analysis;
          const now = new Date().toISOString();
          await db
            .prepare(
              `UPDATE reddit_opportunities SET
                deep_score = ?1, deep_verdict = ?2, deep_summary = ?3, promo_warning = ?4, recommended_angle = ?5, updated_at = ?6
               WHERE id = ?7 AND workspace_id = ?8`
            )
            .bind(
              a.deepScore,
              a.deepVerdict,
              a.deepSummary,
              a.promoWarning,
              a.recommendedAngle,
              now,
              oppId,
              wsId
            )
            .run();
          for (const h of a.commentHighlights) {
            await db
              .prepare(
                `UPDATE reddit_comments SET intent_score = ?1, intent_reason = ?2, is_highlighted = ?3
                 WHERE workspace_id = ?4 AND opportunity_id = ?5 AND comment_id = ?6`
              )
              .bind(h.intentScore, h.intentReason, h.isHighlighted ? 1 : 0, wsId, oppId, h.commentId)
              .run();
            const comment = commentRows.find((c) => c.commentId === h.commentId);
            if (comment?.authorHandle && h.intentScore >= 60) {
              await upsertLead(comment.authorHandle, oppId, h.intentScore, h.intentReason);
            }
          }
          if (opp.authorHandle) {
            await upsertLead(opp.authorHandle, oppId, a.deepScore, a.painSummaryForAuthor);
          }
          const updatedOpp = await db
            .prepare('SELECT * FROM reddit_opportunities WHERE id = ?1 AND workspace_id = ?2')
            .bind(oppId, wsId)
            .first<Record<string, unknown>>();
          const updatedCommRes = await db
            .prepare(
              'SELECT * FROM reddit_comments WHERE workspace_id = ?1 AND opportunity_id = ?2 ORDER BY is_highlighted DESC, intent_score DESC, score DESC'
            )
            .bind(wsId, oppId)
            .all<Record<string, unknown>>();
          const leadRes = await db
            .prepare(
              'SELECT * FROM reddit_leads WHERE workspace_id = ?1 ORDER BY COALESCE(top_intent_score, -1) DESC, updated_at DESC LIMIT 200'
            )
            .bind(wsId)
            .all<Record<string, unknown>>();
          return jsonResponse(
            {
              ok: true,
              model: result.model,
              opportunity: mapOpp(updatedOpp!),
              comments: (updatedCommRes.results || []).map(mapComment),
              leads: (leadRes.results || []).map(mapLead),
            },
            200,
            noStore
          );
        }

        // action === 'draft'
        const surface: RedditReplySurface = body.surface === 'dm' ? 'dm' : 'comment';
        const tone: RedditReplyTone =
          body.tone === 'transparent_founder' || body.tone === 'technical_answer'
            ? body.tone
            : 'helpful_peer';
        const language: 'en' | 'zh' = body.language === 'zh' ? 'zh' : 'en';
        const targetCommentId =
          typeof body.commentId === 'string' && body.commentId.trim() ? body.commentId.trim() : null;
        let targetComment: RedditCommentItem | null = null;
        if (targetCommentId) {
          const cmRow = await db
            .prepare(
              'SELECT * FROM reddit_comments WHERE workspace_id = ?1 AND opportunity_id = ?2 AND (id = ?3 OR comment_id = ?4)'
            )
            .bind(wsId, oppId, targetCommentId, targetCommentId)
            .first<Record<string, unknown>>();
          if (cmRow) targetComment = mapComment(cmRow);
        }
        const aiCfg = await resolveAiConfig();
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
        if (!drafted.ok) return jsonResponse({ error: drafted.error }, drafted.status, noStore);
        const now = new Date().toISOString();
        const draftId = crypto.randomUUID();
        const leadHandle = targetComment?.authorHandle || opp.authorHandle || '';
        const targetUrl =
          surface === 'dm'
            ? buildRedditDmUrl(leadHandle, drafted.draft)
            : targetComment?.permalink || opp.url;
        await db
          .prepare(
            `INSERT INTO reddit_reply_drafts
              (id, workspace_id, opportunity_id, comment_id, lead_handle, surface, tone, body, target_url, subreddit, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`
          )
          .bind(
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
          )
          .run();
        if (opp.status === 'new' || opp.status === 'shortlisted' || opp.status === 'deep_read') {
          await db
            .prepare(
              "UPDATE reddit_opportunities SET status = 'drafted', updated_at = ?1 WHERE id = ?2 AND workspace_id = ?3"
            )
            .bind(now, oppId, wsId)
            .run();
        }
        const draftRow = await db
          .prepare('SELECT * FROM reddit_reply_drafts WHERE id = ?1 AND workspace_id = ?2')
          .bind(draftId, wsId)
          .first<Record<string, unknown>>();
        const updatedOpp = await db
          .prepare('SELECT * FROM reddit_opportunities WHERE id = ?1 AND workspace_id = ?2')
          .bind(oppId, wsId)
          .first<Record<string, unknown>>();
        return jsonResponse(
          { ok: true, model: drafted.model, draft: mapDraft(draftRow!), opportunity: mapOpp(updatedOpp!) },
          200,
          noStore
        );
      }

      const oppMatch = /^\/api\/reddit\/opportunities\/([A-Za-z0-9_-]{1,80})$/.exec(url.pathname);
      if (oppMatch) {
        const oppId = oppMatch[1];
        if (request.method === 'DELETE') {
          await db
            .prepare('DELETE FROM reddit_opportunities WHERE id = ?1 AND workspace_id = ?2')
            .bind(oppId, wsId)
            .run();
          return jsonResponse({ ok: true }, 200, noStore);
        }
        if (request.method === 'PATCH') {
          const body = await readJson();
          if (!body) return jsonResponse({ error: 'Invalid JSON payload.' }, 400, noStore);
          const existing = await db
            .prepare('SELECT * FROM reddit_opportunities WHERE id = ?1 AND workspace_id = ?2')
            .bind(oppId, wsId)
            .first<Record<string, unknown>>();
          if (!existing) return jsonResponse({ error: 'Opportunity not found.' }, 404, noStore);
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
            typeof body.status === 'string' && allowedStatuses.has(body.status)
              ? body.status
              : String(existing.status);
          const nextPolicy =
            typeof body.promoPolicy === 'string' && allowedPolicies.has(body.promoPolicy)
              ? body.promoPolicy
              : String(existing.promo_policy);
          const now = new Date().toISOString();
          await db
            .prepare(
              'UPDATE reddit_opportunities SET status = ?1, promo_policy = ?2, updated_at = ?3 WHERE id = ?4 AND workspace_id = ?5'
            )
            .bind(nextStatus, nextPolicy, now, oppId, wsId)
            .run();
          const updated = await db
            .prepare('SELECT * FROM reddit_opportunities WHERE id = ?1 AND workspace_id = ?2')
            .bind(oppId, wsId)
            .first<Record<string, unknown>>();
          return jsonResponse({ opportunity: mapOpp(updated!) }, 200, noStore);
        }
      }

      if (url.pathname === '/api/reddit/drafts' && request.method === 'POST') {
        const body = await readJson();
        if (!body) return jsonResponse({ error: 'Invalid JSON payload.' }, 400, noStore);
        const text = typeof body.body === 'string' ? body.body.trim().slice(0, 8000) : '';
        if (!text) return jsonResponse({ error: 'Draft body cannot be empty.' }, 400, noStore);
        const oppId = sanitizeRedditId(body.opportunityId);
        const commentId =
          typeof body.commentId === 'string' ? body.commentId.trim().slice(0, 60) : null;
        const leadHandle = normalizeRedditHandle(body.leadHandle);
        const surface: RedditReplySurface = body.surface === 'dm' ? 'dm' : 'comment';
        const tone: RedditReplyTone =
          body.tone === 'transparent_founder' || body.tone === 'technical_answer'
            ? body.tone
            : 'helpful_peer';
        const targetUrl =
          surface === 'dm'
            ? buildRedditDmUrl(leadHandle, text)
            : sanitizeSafeHttpUrl(body.targetUrl) || '';
        const subreddit = normalizeSubredditName(body.subreddit);
        const now = new Date().toISOString();
        const id = crypto.randomUUID();
        await db
          .prepare(
            `INSERT INTO reddit_reply_drafts
              (id, workspace_id, opportunity_id, comment_id, lead_handle, surface, tone, body, target_url, subreddit, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`
          )
          .bind(id, wsId, oppId, commentId, leadHandle, surface, tone, text, targetUrl, subreddit, now, now)
          .run();
        const row = await db
          .prepare('SELECT * FROM reddit_reply_drafts WHERE id = ?1 AND workspace_id = ?2')
          .bind(id, wsId)
          .first<Record<string, unknown>>();
        return jsonResponse({ draft: mapDraft(row!) }, 201, noStore);
      }

      const draftMatch = /^\/api\/reddit\/drafts\/([A-Za-z0-9_-]{1,80})$/.exec(url.pathname);
      if (draftMatch && request.method === 'PATCH') {
        const id = draftMatch[1];
        const body = await readJson();
        if (!body) return jsonResponse({ error: 'Invalid JSON payload.' }, 400, noStore);
        const existing = await db
          .prepare('SELECT * FROM reddit_reply_drafts WHERE id = ?1 AND workspace_id = ?2')
          .bind(id, wsId)
          .first<Record<string, unknown>>();
        if (!existing) return jsonResponse({ error: 'Draft not found.' }, 404, noStore);
        const nextBody =
          typeof body.body === 'string' && body.body.trim()
            ? body.body.trim().slice(0, 8000)
            : String(existing.body || '');
        const now = new Date().toISOString();
        const markFilled = Boolean(body.markFilled);
        const markPublished = Boolean(body.markPublished);
        const nextFilledAt = markFilled ? now : existing.filled_at ? String(existing.filled_at) : null;
        const nextPublishedAt = markPublished
          ? now
          : existing.published_at
            ? String(existing.published_at)
            : null;
        let nextPublishedUrl = existing.published_url ? String(existing.published_url) : null;
        if (typeof body.publishedUrl === 'string' && body.publishedUrl.trim()) {
          const safe = sanitizeSafeHttpUrl(body.publishedUrl);
          if (!safe) {
            return jsonResponse({ error: 'Published URL must be a valid http/https URL.' }, 400, noStore);
          }
          nextPublishedUrl = safe;
        }
        await db
          .prepare(
            `UPDATE reddit_reply_drafts SET
              body = ?1, filled_at = ?2, published_at = ?3, published_url = ?4, updated_at = ?5
             WHERE id = ?6 AND workspace_id = ?7`
          )
          .bind(nextBody, nextFilledAt, nextPublishedAt, nextPublishedUrl, now, id, wsId)
          .run();
        const linkedOppId = existing.opportunity_id ? String(existing.opportunity_id) : null;
        if (linkedOppId && (markPublished || markFilled)) {
          await db
            .prepare(
              'UPDATE reddit_opportunities SET status = ?1, updated_at = ?2 WHERE id = ?3 AND workspace_id = ?4'
            )
            .bind(markPublished ? 'published' : 'filled', now, linkedOppId, wsId)
            .run();
        }
        const updated = await db
          .prepare('SELECT * FROM reddit_reply_drafts WHERE id = ?1 AND workspace_id = ?2')
          .bind(id, wsId)
          .first<Record<string, unknown>>();
        const allDraftRes = await db
          .prepare(
            'SELECT * FROM reddit_reply_drafts WHERE workspace_id = ?1 ORDER BY updated_at DESC LIMIT 200'
          )
          .bind(wsId)
          .all<Record<string, unknown>>();
        return jsonResponse(
          {
            draft: mapDraft(updated!),
            pacing: computePacing((allDraftRes.results || []).map(mapDraft)),
          },
          200,
          noStore
        );
      }

      const leadMatch = /^\/api\/reddit\/leads\/([A-Za-z0-9_-]{1,80})$/.exec(url.pathname);
      if (leadMatch && request.method === 'PATCH') {
        const id = leadMatch[1];
        const body = await readJson();
        if (!body) return jsonResponse({ error: 'Invalid JSON payload.' }, 400, noStore);
        const existing = await db
          .prepare('SELECT * FROM reddit_leads WHERE id = ?1 AND workspace_id = ?2')
          .bind(id, wsId)
          .first<Record<string, unknown>>();
        if (!existing) return jsonResponse({ error: 'Lead not found.' }, 404, noStore);
        const allowedStatuses = new Set(['discovered', 'queued', 'contacted', 'replied', 'ignored']);
        const nextStatus =
          typeof body.status === 'string' && allowedStatuses.has(body.status)
            ? body.status
            : String(existing.status);
        const nextNotes =
          typeof body.notes === 'string'
            ? body.notes.trim().slice(0, 1000)
            : String(existing.notes || '');
        const now = new Date().toISOString();
        await db
          .prepare(
            'UPDATE reddit_leads SET status = ?1, notes = ?2, updated_at = ?3 WHERE id = ?4 AND workspace_id = ?5'
          )
          .bind(nextStatus, nextNotes, now, id, wsId)
          .run();
        const updated = await db
          .prepare('SELECT * FROM reddit_leads WHERE id = ?1 AND workspace_id = ?2')
          .bind(id, wsId)
          .first<Record<string, unknown>>();
        return jsonResponse({ lead: mapLead(updated!) }, 200, noStore);
      }

      return jsonResponse({ error: 'Reddit API route not found' }, 404, noStore);
    }

    // Delegate all non-API routes to Workers Static Assets (SPA fallback handled by wrangler.jsonc)
    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    return jsonResponse({ error: 'Not found' }, 404);
  },

  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    if (!env.DB) return;

    // Daily 03:00 UTC — Delete soft-deleted media assets past 24h grace period from R2
    if (controller.cron === '0 3 * * *') {
      if (!env.MEDIA_BUCKET) return;
      const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const stale = await env.DB.prepare(
        `SELECT id, object_key FROM media_assets
         WHERE deleted_at IS NOT NULL
           AND storage_deleted_at IS NULL
           AND deleted_at <= ?1
         LIMIT 50`
      )
        .bind(cutoff)
        .all<{ id: string; object_key: string }>();

      const now = new Date().toISOString();
      for (const item of stale.results) {
        await env.MEDIA_BUCKET.delete(item.object_key);
        await env.DB.prepare(
          `UPDATE media_assets SET storage_deleted_at = ?1 WHERE id = ?2`
        )
          .bind(now, item.id)
          .run();
      }
      // Retain raw website analytics events for 90 days to keep D1 compact
      try {
        const analyticsCutoff = new Date(
          Date.now() - ANALYTICS_RETENTION_DAYS * 86_400_000
        ).toISOString();
        await env.DB.prepare('DELETE FROM analytics_events WHERE created_at < ?1')
          .bind(analyticsCutoff)
          .run();
      } catch {
        // Table may not exist yet before first analytics visit
      }
      return;
    }
  },
};
