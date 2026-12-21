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
  ADMIN_EMAILS?: string;
}

const DEMO_EMAIL = 'demo@postrouter.app';
const DEMO_NAME = 'Lin Chen (Demo)';
const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_PREFIX = 'pbkdf2-sha256';
const MAX_AVATAR_BYTES = 150 * 1024;
const MAX_AVATAR_URL_LENGTH = 512;

type UserRole = 'user' | 'admin';

function parseAdminEmails(raw?: string): Set<string> {
  return new Set(
    (raw || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

function normalizeRole(raw: unknown): UserRole {
  return raw === 'admin' ? 'admin' : 'user';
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

function validateAvatarImage(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Avatar must be a valid image URL or uploaded image.' };
  }
  const value = raw.trim();
  if (!value) {
    return { ok: true, value: null };
  }
  if (value.startsWith('data:')) {
    const match = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(value);
    if (!match) {
      return { ok: false, error: 'Only PNG, JPEG, WebP, or GIF image uploads are allowed.' };
    }
    const approxBytes = Math.floor((match[2].length * 3) / 4);
    if (approxBytes > MAX_AVATAR_BYTES) {
      return { ok: false, error: 'Avatar image must be 150 KB or smaller.' };
    }
    return { ok: true, value };
  }
  if (value.length > MAX_AVATAR_URL_LENGTH) {
    return { ok: false, error: 'Avatar URL is too long.' };
  }
  if (value.startsWith('/') && !value.startsWith('//')) {
    return { ok: true, value };
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return { ok: true, value: parsed.toString() };
    }
  } catch {
    // fall through
  }
  return { ok: false, error: 'Avatar URL must start with https://, http://, or /.' };
}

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
  } catch {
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
        return jsonResponse({ error: 'Auth is not configured.' }, 503);
      }
      const ctx = await getWorkerAuthedContext(request, env, url);
      if (!ctx) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      return jsonResponse({
        user: ctx.user,
        session: {
          id: ctx.sessionId,
          expiresAt: ctx.expiresAt,
        },
      });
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
      return jsonResponse({
        files: ['wrangler.jsonc', 'db/schema.sql', 'worker/index.ts'],
        database: { provider: 'Cloudflare D1', binding: 'DB', name: 'postrouter-db' },
        media: { provider: 'Cloudflare R2', binding: 'MEDIA_BUCKET' },
        kv: { provider: 'Cloudflare KV', binding: 'SELECTORS_KV' },
        runtime: { provider: 'Workers + Cron', detail: 'Bun build · hourly/daily' },
      });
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
