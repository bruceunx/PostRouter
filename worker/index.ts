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
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Better Auth routes backed by Cloudflare D1
    if (url.pathname.startsWith('/api/auth/')) {
      if (url.pathname === '/api/auth/config') {
        return jsonResponse({
          provider: 'better-auth',
          demoLoginEnabled: false,
          demoEmail: null,
          demoName: null,
        });
      }
      if (!env.DB || !env.BETTER_AUTH_SECRET) {
        return jsonResponse(
          { error: 'Configure D1 binding (DB) and BETTER_AUTH_SECRET to enable Worker auth.' },
          503
        );
      }
      const auth = betterAuth({
        database: env.DB as unknown as Parameters<typeof betterAuth>[0]['database'],
        secret: env.BETTER_AUTH_SECRET,
        baseURL: env.APP_URL || url.origin,
        trustedOrigins: [url.origin, ...(env.APP_URL ? [env.APP_URL] : [])],
        emailAndPassword: { enabled: true, minPasswordLength: 8 },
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
      return auth.handler(request);
    }

    // Health check endpoint
    if (url.pathname === '/api/health') {
      return jsonResponse({
        app: env.APP_NAME || 'PostRouter',
        runtime: 'cloudflare-workers',
        auth: 'better-auth',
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
