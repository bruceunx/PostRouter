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
import { buildZipBuffer, type ZipEntry } from './shared/zip';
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
    `);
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
    const body = (req.body ?? {}) as { eventType?: unknown; note?: unknown; publishedUrl?: unknown };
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
        JSON.stringify(publishedUrl ? { note, publishedUrl } : { note }),
        nowIso
      );
    res.json({ ok: true, publishedUrl });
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
    const capRow = sqlite
      .prepare(
        `SELECT meta_json, created_at FROM handoff_events
         WHERE handoff_id = ? AND event_type = 'publish_captured'
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(row.id) as { meta_json: string; created_at: string } | undefined;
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
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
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
