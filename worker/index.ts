// PostRouter — Cloudflare Worker Entry (D1 + R2 + KV + Static Assets + Cron)
// Uses minimal structural interfaces so `tsc --noEmit` works cleanly without global Workers types.
import { betterAuth } from 'better-auth';
import { bearer } from 'better-auth/plugins';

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
  delete(keys: string | string[]): Promise<void>;
  get(key: string): Promise<{ body: ReadableStream | null; httpMetadata?: { contentType?: string } } | null>;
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
}

const DEMO_EMAIL = 'demo@postrouter.app';
const DEMO_NAME = 'Lin Chen (Demo)';
const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_PREFIX = 'pbkdf2-sha256';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

function isDemoEnabled(value?: string): boolean {
  return value?.trim().toLowerCase() === 'true';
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

  return betterAuth({
    database: env.DB as unknown as Parameters<typeof betterAuth>[0]['database'],
    secret: env.BETTER_AUTH_SECRET,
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
    plugins: [bearer()],
    advanced: {
      cookiePrefix: 'postrouter',
      useSecureCookies: url.protocol === 'https:',
      defaultCookieAttributes: {
        httpOnly: true,
        secure: url.protocol === 'https:',
        sameSite: url.protocol === 'https:' ? 'none' : 'lax',
        partitioned: url.protocol === 'https:',
      },
    },
  });
}

function buildAuthSessionResponse(result: {
  headers: Headers;
  response: { user: unknown; token?: string | null };
}): Response {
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
  return new Response(
    JSON.stringify({ user: result.response.user, token }),
    { status: 200, headers: outHeaders }
  );
}

function classifyAuthError(err: unknown): { status: number; error: string; code: string } {
  const message = err instanceof Error ? err.message : String(err);
  const lower = message.toLowerCase();
  if (lower.includes('no such table')) {
    return {
      status: 503,
      code: 'D1_SCHEMA_MISSING',
      error: 'Database tables are missing in D1. Run `bun run db:migrate:remote` and retry.',
    };
  }
  if (lower.includes('no such column') || lower.includes('has no column named')) {
    return {
      status: 503,
      code: 'D1_SCHEMA_MISMATCH',
      error: 'Database schema is out of date in D1. Re-run `bun run db:migrate:remote` and retry.',
    };
  }
  if (lower.includes('secret')) {
    return {
      status: 500,
      code: 'AUTH_SECRET_ERROR',
      error: 'Auth secret configuration error. Verify BETTER_AUTH_SECRET in Cloudflare.',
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
      const demoLoginEnabled = isDemoEnabled(env.DEMO_LOGIN_ENABLED);

      if (url.pathname === '/api/auth/config') {
        return jsonResponse({
          provider: 'better-auth',
          demoLoginEnabled,
          demoEmail: demoLoginEnabled ? DEMO_EMAIL : null,
          demoName: demoLoginEnabled ? DEMO_NAME : null,
        });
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
              return buildAuthSessionResponse(created);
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

          return buildAuthSessionResponse(result);
        } catch (err) {
          const safeMessage = err instanceof Error ? err.message : String(err);
          console.error('Demo sign-in failed:', safeMessage);
          const classified = classifyAuthError(err);
          return jsonResponse({ error: classified.error, code: classified.code }, classified.status);
        }
      }

      return auth.handler(request);
    }

    // Authenticated session check endpoint
    if (url.pathname === '/api/me' && request.method === 'GET') {
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse({ error: 'Auth is not configured.' }, 503);
      }
      const auth = createWorkerAuth(env, url);
      const session = await auth.api.getSession({ headers: request.headers });
      if (!session) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      return jsonResponse({
        user: session.user,
        session: {
          id: session.session.id,
          expiresAt: session.session.expiresAt,
        },
      });
    }

    // Health check endpoint
    if (url.pathname === '/api/health') {
      return jsonResponse({
        app: env.APP_NAME || 'PostRouter',
        runtime: 'cloudflare-workers',
        auth: 'better-auth',
        demoLoginEnabled: isDemoEnabled(env.DEMO_LOGIN_ENABLED),
        bindings: {
          d1: Boolean(env.DB),
          r2: Boolean(env.MEDIA_BUCKET),
          kv: Boolean(env.SELECTORS_KV),
        },
        timestamp: new Date().toISOString(),
      });
    }

    // Declarative selector config served from KV edge cache (backed by D1)
    if (url.pathname === '/api/extension/selectors' && request.method === 'GET') {
      const platform = url.searchParams.get('platform');
      const surface = url.searchParams.get('surface') ?? 'composer';
      if (!platform) {
        return jsonResponse({ error: 'Missing platform query param' }, 400);
      }
      if (!env.SELECTORS_KV || !env.DB) {
        return jsonResponse(
          { error: 'KV/D1 bindings are not configured yet in wrangler.jsonc' },
          503
        );
      }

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

      const row = await env.DB.prepare(
        `SELECT config_json, version FROM selector_configs
         WHERE platform = ?1 AND surface = ?2 AND status = 'active'
         ORDER BY version DESC LIMIT 1`
      )
        .bind(platform, surface)
        .first<{ config_json: string; version: number }>();

      if (!row) {
        return jsonResponse({ error: 'Selector config not found' }, 404);
      }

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
      return;
    }

    // Hourly — Mark due reminder_jobs as sent (wire Resend/Webhook secret when deploying)
    if (controller.cron === '0 * * * *') {
      const now = new Date().toISOString();
      await env.DB.prepare(
        `UPDATE reminder_jobs SET sent_at = ?1
         WHERE sent_at IS NULL AND due_at <= ?1`
      )
        .bind(now)
        .run();
    }
  },
};
