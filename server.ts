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

// Ephemeral random password for the sandbox demo user; never hardcoded or exposed to clients.
let demoInternalPassword = crypto.randomBytes(24).toString('base64url');

async function ensureAuthReady(): Promise<void> {
  const { runMigrations } = await getMigrations(auth.options);
  await runMigrations();

  if (!DEMO_LOGIN_ENABLED) return;

  const existing = sqlite
    .prepare('SELECT id FROM "user" WHERE email = ?')
    .get(DEMO_EMAIL) as { id: string } | undefined;

  if (!existing) {
    await auth.api.signUpEmail({
      body: {
        email: DEMO_EMAIL,
        password: demoInternalPassword,
        name: DEMO_NAME,
      },
    });
  } else {
    // Rotate demo credential hash on boot to match ephemeral in-memory secret.
    const ctx = await auth.$context;
    const hashed = await ctx.password.hash(demoInternalPassword);
    await ctx.internalAdapter.updatePassword(existing.id, hashed);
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

      appendSetCookies(res, result.headers);
      const token = result.headers.get('set-auth-token') || result.response.token || null;
      if (token) {
        res.setHeader('set-auth-token', token);
      }

      res.json({
        user: result.response.user,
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

  app.use(express.json());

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

  // Example protected endpoint verifying real Better Auth sessions server-side.
  app.get('/api/me', async (req, res) => {
    try {
      const session = await auth.api.getSession({
        headers: fromNodeHeaders(req.headers),
      });
      if (!session) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      res.json({
        user: session.user,
        session: {
          id: session.session.id,
          expiresAt: session.session.expiresAt,
        },
      });
    } catch {
      res.status(401).json({ error: 'Unauthorized' });
    }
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
