# Changelog

All notable changes to **PostRouter** and the **PostRouter Open & Fill** Chrome extension are documented in this file.

---

## [0.1.0] - 2026-12-30 · Extension v1.0.60

### Added
- **Publish-Time Account Capture & Attribution (`extension` v1.0.60):** When the extension captures a published URL after manual publishing, it automatically extracts the active browser account (`handle`, `displayName`, `profileUrl`, `creatorUrl`), creates the account in PostRouter if new (or refreshes it if existing), and logs the recorded post under that account.
- **Browser-Based Account Discovery:** Added **Scan Open Tabs** (`POSTROUTER_SCAN_OPEN_ACCOUNTS`) and platform quick-links in **Settings** so social accounts stay synced directly from active browser sessions across all 10 supported platforms (read-only on mobile devices without extensions).
- **Required-Field Handoff Gating:** Disabled **Create Handoff / Open & Fill Now** on the Edit Post page whenever required items for the active platform are missing (title on title-required platforms, subreddit on Reddit, post copy, required media or WeChat MP cover image, and mandatory AI disclosure confirmation), displaying a clear checklist of what remains.

### Changed
- **Platform-Linked Drafts:** Removed manual social account adding/editing in Settings and the Target Account selector in Edit Post; posts and platform variants stay linked strictly to the platform while browser sessions handle account identity.
- **New Post & Edit Post Workflow:**
  - Made Master Post **Title** and **Topic** optional on New Post creation, defaulted **Default Schedule** to tomorrow at `9:00 AM`, and disabled **Create & Adapt Variants** when Post Content is empty.
  - Platform variants now inherit the Master Post schedule by default unless explicitly overridden.
- **Streamlined BYO AI Assist:**
  - New Post AI Assist focuses on generating master content with a language selector and disables **Generate** when title, topic, sources, and ideas are all empty.
  - Edit Post AI Assist keeps **Polish master** on the left pane and a single **Language + Polish** workflow per platform (defaulting to English for global platforms and Chinese for Xiaohongshu, Douyin, Bilibili, and WeChat MP) that updates title, body, and hashtags together.

### Core Platform & Workspace Capabilities
- **Safe Draft-Only Multi-Platform Publishing:** Unified workspace for **10 platforms** (X, LinkedIn, Facebook, Instagram, TikTok, Reddit, Xiaohongshu, Douyin, Bilibili, WeChat MP) using ClipboardEvent and DataTransfer pre-fill—never scrapes cookies and never clicks Publish automatically.
- **Scored News, Feeds & Leads:** News aggregation and Horizon trend scoring, deduplication, and saved Materials/Leads with one-click Web Clipper context menus.
- **Planning & Operations:** Bilingual EN/ZH UI, Projects, Work Tasks, Content Calendar, Media Library, Read-Only Post History & Analytics, China 2026 AI disclosure checklists, backup export, and Cloudflare Workers (D1 + R2 + KV) free-tier self-hosting.
