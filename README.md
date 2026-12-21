# PostRouter

Cross-border social content manager and personal work dashboard built with the **TanStack ecosystem** (`@tanstack/react-router`, `@tanstack/react-query`, `@tanstack/react-table`, `@tanstack/react-form`), **Zod**, **Bun**, and **Cloudflare**.

## Stack

- **Frontend:** React 19, Vite, Tailwind CSS v4, TanStack Router / Query / Table / Form
- **Runtime / Package Manager:** Bun (`bun install`, `bun run build`)
- **Deployment:** Cloudflare Workers with Static Assets (`wrangler.jsonc`)
- **Database:** Cloudflare D1 (SQLite) — schema in `db/schema.sql`
- **Object Storage:** Cloudflare R2 — binding `MEDIA_BUCKET` (soft-deleted assets purged by daily Cron Trigger)
- **Edge Cache:** Cloudflare KV — binding `SELECTORS_KV` (caches declarative Chrome Extension selector JSON)

## Local Development (Bun)

```bash
bun install
bun run dev:bun
```

## Deploy to Cloudflare

1. Provision Cloudflare resources:
   ```bash
   bunx wrangler d1 create postrouter-db
   bunx wrangler r2 bucket create postrouter-media
   bunx wrangler kv namespace create SELECTORS_KV
   ```
2. Paste the returned `database_id` and KV `id` into `wrangler.jsonc`.
3. Apply the D1 schema:
   ```bash
   bun run db:migrate:local   # local verification
   bun run db:migrate:remote  # production D1
   ```
4. Set secrets directly in Cloudflare (AI Studio secrets are only for the preview environment and are not synced to Cloudflare):
   ```bash
   bunx wrangler secret put BETTER_AUTH_SECRET
   bunx wrangler secret put APP_URL
   bunx wrangler secret put CRON_SECRET # optional
   ```
   Or add them in **Cloudflare Dashboard → Workers & Pages → postrouter → Settings → Variables and Secrets** (choose **Secret** for `BETTER_AUTH_SECRET` and `CRON_SECRET`).
5. Build & deploy:
   ```bash
   bun run cf:deploy
   ```
