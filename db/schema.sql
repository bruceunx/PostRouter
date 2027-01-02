-- PostRouter — Cloudflare D1 (SQLite) Schema
-- Port of SPEC.md data model for Cloudflare D1 serverless SQLite.
-- All timestamps stored as ISO-8601 UTC TEXT; convert to workspace timezone in UI.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_name TEXT NOT NULL DEFAULT '',
  owner_role TEXT NOT NULL DEFAULT 'Marketing Manager',
  timezone TEXT NOT NULL DEFAULT 'UTC',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS workspace_members (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'editor')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (workspace_id, user_id)
);

-- Server-write-only billing & plan entitlements (never expose UPDATE to clients)
CREATE TABLE IF NOT EXISTS workspace_entitlements (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  plan TEXT NOT NULL DEFAULT 'free',
  max_accounts INTEGER NOT NULL DEFAULT 10,
  max_storage_mb INTEGER NOT NULL DEFAULT 5120,
  api_access_enabled INTEGER NOT NULL DEFAULT 0 CHECK (api_access_enabled IN (0, 1)),
  stripe_customer_id TEXT,
  subscription_status TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Social Accounts (NO plaintext cookie columns permitted)
CREATE TABLE IF NOT EXISTS social_accounts (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN (
    'x', 'linkedin', 'facebook', 'instagram', 'tiktok', 'reddit',
    'xiaohongshu', 'douyin', 'bilibili', 'wechat_mp'
  )),
  account_type TEXT NOT NULL DEFAULT 'personal' CHECK (account_type IN (
    'personal', 'page', 'business', 'creator', 'official_account'
  )),
  auth_mode TEXT NOT NULL DEFAULT 'manual' CHECK (auth_mode IN ('manual', 'extension', 'oauth_api')),
  display_name TEXT NOT NULL,
  handle TEXT,
  profile_url TEXT,
  creator_url TEXT,
  oauth_credentials_ref TEXT,
  last_synced_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_social_accounts_workspace ON social_accounts(workspace_id, platform);

-- Media Library (Cloudflare R2 backed; soft delete cleaned up by daily cron)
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
CREATE INDEX IF NOT EXISTS idx_media_assets_cleanup
  ON media_assets(deleted_at)
  WHERE deleted_at IS NOT NULL AND storage_deleted_at IS NULL;

-- Master Posts (Write Once)
CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title TEXT,
  body TEXT NOT NULL DEFAULT '',
  campaign TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  primary_url TEXT,
  ai_generated INTEGER NOT NULL DEFAULT 0 CHECK (ai_generated IN (0, 1)),
  ai_disclosure_note TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived')),
  scheduled_at TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_posts_workspace_status ON posts(workspace_id, status, created_at DESC);

-- Per-Platform Variants
CREATE TABLE IF NOT EXISTS post_variants (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  social_account_id TEXT REFERENCES social_accounts(id) ON DELETE SET NULL,
  platform TEXT NOT NULL CHECK (platform IN (
    'x', 'linkedin', 'facebook', 'instagram', 'tiktok', 'reddit',
    'xiaohongshu', 'douyin', 'bilibili', 'wechat_mp'
  )),
  title TEXT,
  body TEXT NOT NULL DEFAULT '',
  hashtags_json TEXT NOT NULL DEFAULT '[]',
  target_url TEXT,
  subreddit TEXT,
  use_old_reddit INTEGER NOT NULL DEFAULT 0 CHECK (use_old_reddit IN (0, 1)),
  platform_meta_json TEXT NOT NULL DEFAULT '{}',
  ai_disclosure_required INTEGER NOT NULL DEFAULT 0 CHECK (ai_disclosure_required IN (0, 1)),
  ai_disclosure_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (ai_disclosure_confirmed IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN (
    'draft', 'ready', 'reminded', 'opened', 'filled', 'published', 'failed', 'skipped'
  )),
  scheduled_at TEXT,
  opened_at TEXT,
  filled_at TEXT,
  published_at TEXT,
  published_url TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_variants_post ON post_variants(post_id);
CREATE INDEX IF NOT EXISTS idx_variants_schedule
  ON post_variants(workspace_id, scheduled_at)
  WHERE status IN ('ready', 'reminded');

CREATE TABLE IF NOT EXISTS variant_media (
  variant_id TEXT NOT NULL REFERENCES post_variants(id) ON DELETE CASCADE,
  media_asset_id TEXT NOT NULL REFERENCES media_assets(id) ON DELETE RESTRICT,
  role TEXT NOT NULL DEFAULT 'primary' CHECK (role IN ('primary', 'cover', 'carousel')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (variant_id, media_asset_id, role)
);

-- Unified "My Posts" List (Local + Extension Read-Only Sync + Future Official API)
CREATE TABLE IF NOT EXISTS synced_external_posts (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  social_account_id TEXT NOT NULL REFERENCES social_accounts(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  external_key TEXT NOT NULL,
  external_id TEXT,
  external_url TEXT,
  title TEXT,
  excerpt TEXT,
  thumbnail_url TEXT,
  media_type TEXT,
  platform_status TEXT,
  metrics_json TEXT NOT NULL DEFAULT '{}',
  source TEXT NOT NULL CHECK (source IN (
    'manual', 'extension_publish_capture', 'extension_page_sync', 'official_api'
  )),
  linked_variant_id TEXT REFERENCES post_variants(id) ON DELETE SET NULL,
  published_at TEXT,
  synced_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (social_account_id, external_key)
);
CREATE INDEX IF NOT EXISTS idx_synced_posts_feed ON synced_external_posts(workspace_id, platform, published_at DESC);

-- Extension Handoff Tokens (Single-use, 5-minute TTL, hashed)
CREATE TABLE IF NOT EXISTS extension_handoffs (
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

-- Extension Handoff Sessions (Single-use, 5-minute TTL, hashed; no post_variants FK so workspace_snapshots variants work directly)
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

-- Versioned Declarative Selector Configs (mirrored to Cloudflare KV for fast edge reads)
CREATE TABLE IF NOT EXISTS selector_configs (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  surface TEXT NOT NULL CHECK (surface IN ('composer', 'list')),
  version INTEGER NOT NULL,
  min_extension_version TEXT NOT NULL DEFAULT '1.0.0',
  config_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'deprecated')),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (platform, surface, version)
);

-- Audit Log / Fill Reliability Events
CREATE TABLE IF NOT EXISTS publish_events (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  variant_id TEXT NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('user', 'extension', 'system', 'api')),
  event_type TEXT NOT NULL,
  meta_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Scheduled Reminders (Idempotent)
CREATE TABLE IF NOT EXISTS reminder_jobs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  variant_id TEXT NOT NULL REFERENCES post_variants(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'extension_badge', 'webhook')),
  due_at TEXT NOT NULL,
  sent_at TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Scoped API Keys (Extension pairing + future MCP / CLI)
CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  scopes_json TEXT NOT NULL DEFAULT '["extension:read","extension:write"]',
  last_used_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Personal Work & Manager Tasks
CREATE TABLE IF NOT EXISTS work_tasks (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL CHECK (category IN ('Campaign', 'Content Review', 'Compliance', 'Personal Focus', 'Admin')),
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
  due_at TEXT,
  linked_post_id TEXT REFERENCES posts(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_work_tasks_workspace ON work_tasks(workspace_id, status, due_at);

-- Better Auth core tables (Cloudflare D1 native adapter)
CREATE TABLE IF NOT EXISTS "user" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL UNIQUE,
  "emailVerified" INTEGER NOT NULL,
  "image" TEXT,
  "role" TEXT NOT NULL DEFAULT 'user' CHECK ("role" IN ('user', 'admin')),
  "createdAt" DATE NOT NULL,
  "updatedAt" DATE NOT NULL
);

CREATE TABLE IF NOT EXISTS "session" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "expiresAt" DATE NOT NULL,
  "token" TEXT NOT NULL UNIQUE,
  "createdAt" DATE NOT NULL,
  "updatedAt" DATE NOT NULL,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "userId" TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "account" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "accountId" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "userId" TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "accessToken" TEXT,
  "refreshToken" TEXT,
  "idToken" TEXT,
  "accessTokenExpiresAt" DATE,
  "refreshTokenExpiresAt" DATE,
  "scope" TEXT,
  "password" TEXT,
  "createdAt" DATE NOT NULL,
  "updatedAt" DATE NOT NULL
);

CREATE TABLE IF NOT EXISTS "verification" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "identifier" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "expiresAt" DATE NOT NULL,
  "createdAt" DATE NOT NULL,
  "updatedAt" DATE NOT NULL
);

-- Per-user workspace snapshot (strictly isolated by workspace_id = ws_<userId>)
CREATE TABLE IF NOT EXISTS workspace_snapshots (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  state_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Per-workspace AI model configuration (API keys stored AES-GCM encrypted, never returned in plaintext)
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

-- Global application settings (managed by Admins in Settings)
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Lightweight cookieless website analytics (tracks external sites like matrixmenu.simplecoder.dev)
CREATE TABLE IF NOT EXISTS analytics_sites (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  domain TEXT NOT NULL,
  site_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_analytics_sites_workspace ON analytics_sites(workspace_id, created_at DESC);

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
CREATE INDEX IF NOT EXISTS idx_analytics_events_site_created ON analytics_events(site_id, created_at DESC);

-- Payment gateway cache interval settings (defaults to 120 min / 2 hours)
CREATE TABLE IF NOT EXISTS workspace_payment_settings (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  cache_ttl_minutes INTEGER NOT NULL DEFAULT 120 CHECK (cache_ttl_minutes >= 0 AND cache_ttl_minutes <= 1440),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Encrypted per-project / per-site Stripe & Creem gateway connections + cached MRR snapshots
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
CREATE INDEX IF NOT EXISTS idx_payment_connections_workspace ON payment_connections(workspace_id, created_at DESC);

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
CREATE INDEX IF NOT EXISTS idx_payment_webhook_subs_conn ON payment_webhook_subscriptions(connection_id, status);

-- Reddit Campaigns (Zero-Bazzly: Tavily + Exa free search APIs + Extension read/fill)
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
CREATE INDEX IF NOT EXISTS idx_reddit_campaigns_workspace ON reddit_campaigns(workspace_id, created_at DESC);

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
CREATE INDEX IF NOT EXISTS idx_reddit_opps_workspace ON reddit_opportunities(workspace_id, status, updated_at DESC);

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
CREATE INDEX IF NOT EXISTS idx_reddit_comments_opp ON reddit_comments(opportunity_id, is_highlighted DESC);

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
CREATE INDEX IF NOT EXISTS idx_reddit_leads_workspace ON reddit_leads(workspace_id, top_intent_score DESC);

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
CREATE INDEX IF NOT EXISTS idx_reddit_drafts_workspace ON reddit_reply_drafts(workspace_id, updated_at DESC);


