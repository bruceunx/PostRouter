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

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const APP_URL = process.env.APP_URL?.trim();
const IS_HTTPS = Boolean(APP_URL && APP_URL.startsWith('https://'));
const DEMO_LOGIN_ENABLED = process.env.DEMO_LOGIN_ENABLED !== 'false';
const DEMO_EMAIL = 'demo@postrouter.app';
const DEMO_NAME = 'Lin Chen (Demo)';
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

const ADMIN_EMAILS = parseAdminEmails(process.env.ADMIN_EMAILS);

function normalizeRole(raw: unknown): UserRole {
  return raw === 'admin' ? 'admin' : 'user';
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
    const base64Len = match[2].length;
    const approxBytes = Math.floor((base64Len * 3) / 4);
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
    // fall through to error
  }
  return { ok: false, error: 'Avatar URL must start with https://, http://, or /.' };
}

// Read signing secret from environment; fall back to an ephemeral in-memory secret in preview.
const authSecret =
  process.env.BETTER_AUTH_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

// Initialize SQLite database via Node 22 built-in node:sqlite (zero native compilation).
const dataDir = path.resolve(process.cwd(), 'data');
fs.mkdirSync(dataDir, { recursive: true });
const dbPath = path.resolve(dataDir, 'postrouter.sqlite');
const sqlite = new DatabaseSync(dbPath);
sqlite.exec('PRAGMA foreign_keys = ON;');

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
    defaultCookieAttributes: IS_HTTPS
      ? {
          httpOnly: true,
          secure: true,
          sameSite: 'none',
          partitioned: true,
        }
      : {
          httpOnly: true,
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

  if (!DEMO_LOGIN_ENABLED) return;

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
    // Rotate demo credential hash on boot to match ephemeral in-memory secret.
    const ctx = await auth.$context;
    const hashed = await ctx.password.hash(demoInternalPassword);
    await ctx.internalAdapter.updatePassword(existing.id, hashed);
    resolveAndSyncUserRole(existing.id, existing.email, existing.role);
  }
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
  await ensureAuthReady();

  const app = express();
  app.set('trust proxy', 1);

  // Public auth status endpoint for login page UI (never reveals secrets or credentials)
  app.get('/api/auth/config', (_req, res) => {
    res.json({
      provider: 'better-auth',
      demoLoginEnabled: DEMO_LOGIN_ENABLED,
      demoEmail: DEMO_LOGIN_ENABLED ? DEMO_EMAIL : null,
      demoName: DEMO_LOGIN_ENABLED ? DEMO_NAME : null,
    });
  });

  // One-click demo sign-in backed by a real Better Auth database session.
  app.post('/api/auth/demo', async (req, res) => {
    if (!DEMO_LOGIN_ENABLED) {
      res.status(403).json({ error: 'Demo login is disabled in this environment.' });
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
    return authHandler(req, res);
  });

  app.use(express.json({ limit: '512kb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({
      app: 'PostRouter',
      runtime: 'node-express',
      auth: 'better-auth',
      demoLoginEnabled: DEMO_LOGIN_ENABLED,
      timestamp: new Date().toISOString(),
    });
  });

  // Authenticated profile endpoint returning authoritative server-side role.
  app.get('/api/me', async (req, res) => {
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
    res.json({
      files: ['wrangler.jsonc', 'db/schema.sql', 'worker/index.ts'],
      database: { provider: 'Cloudflare D1', binding: 'DB', name: 'postrouter-db' },
      media: { provider: 'Cloudflare R2', binding: 'MEDIA_BUCKET' },
      kv: { provider: 'Cloudflare KV', binding: 'SELECTORS_KV' },
      runtime: { provider: 'Workers + Cron', detail: 'Bun build · hourly/daily' },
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

  // API 404 fallback
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PostRouter server listening on http://localhost:${PORT} (better-auth ready)`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PostRouter server:', err);
  process.exit(1);
});
