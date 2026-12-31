<div align="center">
  <img src="public/favicon.svg" alt="PostRouter Logo" width="72" height="72" />
  <h1>PostRouter</h1>
  <p><strong>Auto-fill safely. Never auto-publish.</strong><br/>Manage posts, scored trends, and leads across 10 platforms while protecting your accounts.</p>
  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-16A34A?style=for-the-badge" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/Platforms-10-1D4ED8?style=for-the-badge" alt="10 Platforms" />
    <img src="https://img.shields.io/badge/Auto--Publish-Never-DC2626?style=for-the-badge" alt="Never Auto-Publish" />
    <img src="https://img.shields.io/badge/Cloudflare-Free_Tier-F38020?style=for-the-badge&logo=cloudflare&logoColor=white" alt="Cloudflare Free Tier" />
  </p>
  <p>
    <a href="#english"><strong>English</strong></a> ·
    <a href="#简体中文"><strong>简体中文</strong></a> ·
    <a href="#free-cloudflare-self-hosting">Cloudflare Setup</a> ·
    <a href="CHANGELOG.md">Changelog</a> ·
    <a href="LICENSE">MIT License</a>
  </p>
</div>

## Screenshots

<table>
  <tr>
    <td width="50%">
      <p align="center"><strong>Post Management &amp; Account Safety</strong></p>
      <img src="docs/assets/overview.svg" alt="PostRouter Overview Dashboard" />
    </td>
    <td width="50%">
      <p align="center"><strong>Scored News, Trends &amp; Materials</strong></p>
      <img src="docs/assets/feeds.svg" alt="PostRouter Feeds and Trend Scoring" />
    </td>
  </tr>
</table>

---

<a id="english"></a>

## English

**PostRouter** is a **safe, platform-compliant multi-platform post management center**. Unlike auto-posting bots, **PostRouter never auto-publishes**—it only **auto-fills prepared drafts** in your real browser session so you always review and click **Publish** yourself.

### Why PostRouter
- **Account Safety First:** Follows platform rules. No cookie scraping, no bots, no auto-publish.
- **10 Platforms in One Place:** Manage drafts, calendar schedules, tasks, projects, media, and history for X, LinkedIn, Facebook, Instagram, TikTok, Reddit, Xiaohongshu, Douyin, Bilibili, and WeChat MP.
- **Draft-Only Chrome Extension (v1.0.60):** Pre-fills titles, copy, hashtags, and real media files into native composers, validates required fields before handoff, clips web inspiration, and syncs published history (read-only).
- **Browser-Synced Accounts & Multi-Account Attribution:** Drafts link to the target platform instead of manual account guesses. Scan open tabs to sync accounts or let the extension capture both the published URL and active browser account upon manual publish—automatically adding new accounts and logging the post under the right profile (read-only on mobile).
- **Master-to-Variant AI Assist (Optional BYO AI):** Generate or polish a master draft (with optional title/topic and tomorrow 9:00 AM default schedule), then polish per platform with language defaults (English for global platforms, Chinese for Xiaohongshu/Douyin/Bilibili/WeChat MP) updating title, copy, and hashtags together.
- **Scored News, Trends & Leads:** Pulls feeds (including Horizon), deduplicates, and scores topics to spark posts; organize leads and materials straight into drafts.
- **Privacy & Control:** Bilingual EN/ZH UI, China 2026 AI disclosure checklists, backup export, safety confirmations, and admin toggles (Demo Account & Public Registration).

### Free Cloudflare Self-Hosting

**Needs:** Free [Cloudflare](https://www.cloudflare.com/) account, [Bun](https://bun.sh/), Git. *(R2 may ask for payment verification even on the free tier.)*

```bash
# 1. Clone, install & log in
git clone <your-repo-url> && cd postrouter
bun install
bunx wrangler@4 login

# 2. Create free resources (save printed D1 database_id and KV id)
bunx wrangler@4 d1 create postrouter-db
bunx wrangler@4 r2 bucket create postrouter-media
bunx wrangler@4 kv namespace create SELECTORS_KV
```

3. **Update `wrangler.jsonc`:** Replace `d1_databases[0].database_id` and `kv_namespaces[0].id` with your IDs *(rename `name` / `bucket_name` if needed)*.

```bash
# 4. Initialize database
bun run db:migrate:remote

# 5. Set secrets (generate a key with: openssl rand -hex 32)
bunx wrangler@4 secret put BETTER_AUTH_SECRET
bunx wrangler@4 secret put APP_URL             # e.g. https://postrouter.<subdomain>.workers.dev

# Optional:
bunx wrangler@4 secret put ADMIN_EMAILS        # comma-separated admin emails
bunx wrangler@4 secret put DEMO_LOGIN_ENABLED  # true/false (default: false)
bunx wrangler@4 secret put DISABLE_SIGNUP      # true/false

# 6. Deploy
bun run cf:deploy
```

- **First run:** Verify `APP_URL` matches your deployed URL (no trailing slash). Sign in with an `ADMIN_EMAILS` email to adjust Settings, admin toggles, and optional AI keys.
- **Extension (optional):** `chrome://extensions` or `edge://extensions` → **Developer Mode** → **Load unpacked** → select `extension/`.
- **Update:** `bun install && bun run db:migrate:remote && bun run cf:deploy`
- **Local dev:** `cp .env.example .env && bun run dev:bun`

---

<a id="简体中文"></a>

## 简体中文

**PostRouter** 是一个**安全、合规的多平台发帖管理中心**。与自动发帖机器人不同，**PostRouter 绝不自动发帖**——我们仅在你的真实浏览器会话中**自动填充草稿**，最终**「发布」**始终由你亲自核对后点击，全力守护账号安全。

### 核心亮点
- **账号安全优先：** 严格遵守平台规则。不抓 Cookie、无机器人、不自动发帖。
- **统一管理 10 大平台：** 在一处管理 X、LinkedIn、Facebook、Instagram、TikTok、Reddit、小红书、抖音、Bilibili、微信公众号的草稿、日历、任务、项目、媒体与历史。
- **安全填充浏览器扩展（v1.0.60）：** 将标题、正文、标签与真实图片/视频文件预填到原生发布页；分发前自动校验必填项；支持网页灵感收藏与只读同步已发布历史。
- **浏览器账号同步与自动归属：** 帖子仅关联目标平台，避免手动配置造成账号错配。支持一键扫描已打开标签页识别账号，并在你手动点击发布后自动回传发布链接与当前登录账号信息——新账号会自动建档并记录该条发布（移动端无扩展时保持只读）。
- **主稿与多平台 AI 润色（可选自有 AI）：** 新建主稿支持可选标题/主题与次日 9:00 默认排期；各平台版本支持按语言润色（海外平台默认英文，小红书等中文平台默认中文），同步优化标题、正文与标签。
- **热点提取与素材线索：** 汇聚新闻、趋势与订阅源（含 Horizon），去重评分发掘热门选题；收藏线索与灵感并一键转为草稿。
- **隐私与合规控制：** 中英双语、2026 国内平台 AI 声明核对清单、备份导出、危险操作确认、管理员开关（演示账号 / 公开注册）。

### 免费 Cloudflare 自部署

**准备：** 免费 [Cloudflare](https://www.cloudflare.com/) 账号、[Bun](https://bun.sh/)、Git。*（R2 免费额度内部分账号也需验证支付方式。）*

```bash
# 1. 克隆、安装并登录
git clone <你的仓库地址> && cd postrouter
bun install
bunx wrangler@4 login

# 2. 创建免费资源（记下返回的 D1 database_id 与 KV id）
bunx wrangler@4 d1 create postrouter-db
bunx wrangler@4 r2 bucket create postrouter-media
bunx wrangler@4 kv namespace create SELECTORS_KV
```

3. **修改 `wrangler.jsonc`：** 将 `d1_databases[0].database_id` 和 `kv_namespaces[0].id` 替换为你的 ID*（按需修改 `name` / `bucket_name`）*。

```bash
# 4. 初始化数据库
bun run db:migrate:remote

# 5. 设置密钥（可用 openssl rand -hex 32 生成随机密钥）
bunx wrangler@4 secret put BETTER_AUTH_SECRET
bunx wrangler@4 secret put APP_URL             # 例：https://postrouter.<子域名>.workers.dev

# 可选：
bunx wrangler@4 secret put ADMIN_EMAILS        # 管理员邮箱，逗号分隔
bunx wrangler@4 secret put DEMO_LOGIN_ENABLED  # true/false（默认关闭）
bunx wrangler@4 secret put DISABLE_SIGNUP      # true/false

# 6. 部署
bun run cf:deploy
```

- **首次使用：** 核对 `APP_URL` 与部署地址一致（无末尾斜杠），用 `ADMIN_EMAILS` 邮箱登录，在**设置**中管理开关与可选 AI 密钥。
- **浏览器扩展（可选）：** `chrome://extensions` 或 `edge://extensions` → **开发者模式** → **加载已解压的扩展程序** → 选择 `extension/`。
- **更新：** `bun install && bun run db:migrate:remote && bun run cf:deploy`
- **本地开发：** `cp .env.example .env && bun run dev:bun`

---

<p align="center">See <a href="CHANGELOG.md">CHANGELOG.md</a> for release history · Licensed under the <a href="LICENSE">MIT License</a>.</p>
