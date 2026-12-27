# PostRouter

**[English](#english) | [简体中文](#简体中文)**

---

<a id="english"></a>

## English

A **safe, platform-compliant post management center** for social platforms. **PostRouter never auto-publishes**—it protects your accounts by only **auto-filling drafts**, letting you review and publish yourself, while organizing posts, scored news/trends, and leads in one place.

### Why PostRouter
- **Account Safety First:** Strictly respects platform rules. No cookie scraping, no bots, no auto-publish—you always click **Publish**.
- **All-in-One Post Center:** Manage drafts, previews, calendar schedules, tasks, media, and history across 10 platforms (X, LinkedIn, Facebook, Instagram, TikTok, Reddit, Xiaohongshu, Douyin, Bilibili, WeChat MP).
- **Auto-Fill Browser Extension:** Fills prepared drafts into platform composers, clips inspiration, and syncs published history (read-only).
- **Scored News & Trends:** Extracts news, trends, and feeds, deduplicates them, and scores potential to help you craft popular posts.
- **Materials for Leads:** Save, tag, translate, and turn leads or inspiration straight into post drafts.
- **Ready for Teams & Privacy:** Bilingual EN/ZH UI, optional BYO AI assistant, backup export, safety confirmations, and admin toggles for Demo Account and Public Registration.

### Free Cloudflare Self-Hosting

**Prerequisites:** A free [Cloudflare](https://www.cloudflare.com/) account, [Bun](https://bun.sh/), and Git. *(R2 may ask for payment verification even on its free tier.)*

```bash
# 1. Clone, install & log in
git clone <your-repo-url> && cd postrouter
bun install
bunx wrangler@4 login

# 2. Create free Cloudflare resources (save the printed D1 database_id and KV id)
bunx wrangler@4 d1 create postrouter-db
bunx wrangler@4 r2 bucket create postrouter-media
bunx wrangler@4 kv namespace create SELECTORS_KV
```

3. **Update `wrangler.jsonc`:** Replace `d1_databases[0].database_id` and `kv_namespaces[0].id` with your new IDs *(and rename `name` / `bucket_name` if needed)*.

```bash
# 4. Initialize database
bun run db:migrate:remote

# 5. Set required secrets (run openssl rand -hex 32 to generate a secret)
bunx wrangler@4 secret put BETTER_AUTH_SECRET
bunx wrangler@4 secret put APP_URL          # e.g. https://postrouter.<subdomain>.workers.dev

# Optional secrets:
bunx wrangler@4 secret put ADMIN_EMAILS     # comma-separated admin emails
bunx wrangler@4 secret put DEMO_LOGIN_ENABLED  # true/false (defaults to false)
bunx wrangler@4 secret put DISABLE_SIGNUP   # true/false

# 6. Deploy
bun run cf:deploy
```

- **First run:** Confirm `APP_URL` matches your deployed URL (no trailing slash). Sign in with an `ADMIN_EMAILS` address to manage Demo/Registration toggles and optional AI keys in **Settings**.
- **Extension (optional):** Open `chrome://extensions` or `edge://extensions` → **Developer Mode** → **Load unpacked** → select `extension/`.
- **Updates:** `bun install && bun run db:migrate:remote && bun run cf:deploy`
- **Local dev:** `cp .env.example .env && bun run dev:bun`

### License
[MIT License](LICENSE)

---

<a id="简体中文"></a>

## 简体中文

**安全、合规的多平台发帖管理中心。** **PostRouter 绝不自动发帖**——我们优先保障账号安全并严格遵守平台规则，仅提供**草稿自动填充**（由你亲自点击发布），并一站式管理帖子、热点评分与素材线索。

### 核心亮点
- **账号安全优先：** 严格遵守平台规则。不抓 Cookie、无机器人、不自动发帖，最终**「发布」**始终由你操作。
- **全平台发帖中心：** 统一管理 10 大平台（X、LinkedIn、Facebook、Instagram、TikTok、Reddit、小红书、抖音、Bilibili、微信公众号）的草稿、日历排期、任务、媒体库与历史记录。
- **自动填充浏览器扩展：** 一键将草稿填入平台发布页、随时收藏灵感，并只读同步已发布历史。
- **新闻趋势提取与评分：** 汇总订阅源与热点并去重评分，快速发掘高潜力选题，生成热门帖子。
- **素材库管理线索：** 收藏、打标签、翻译线索与灵感，并一键转化为帖子草稿。
- **隐私与管理：** 中英双语界面、可选自有 AI 助手、备份导出、危险操作确认，以及管理员开关（演示账号 / 公开注册）。

### 免费 Cloudflare 自部署

**准备：** 免费 [Cloudflare](https://www.cloudflare.com/) 账号、[Bun](https://bun.sh/) 和 Git。*（R2 即使在免费额度内，部分账号也需验证支付方式。）*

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

3. **修改 `wrangler.jsonc`：** 将 `d1_databases[0].database_id` 和 `kv_namespaces[0].id` 替换为你自己的 ID*（按需修改 `name` / `bucket_name`）*。

```bash
# 4. 初始化数据库
bun run db:migrate:remote

# 5. 设置必需密钥（可用 openssl rand -hex 32 生成随机密钥）
bunx wrangler@4 secret put BETTER_AUTH_SECRET
bunx wrangler@4 secret put APP_URL          # 例：https://postrouter.<子域名>.workers.dev

# 可选配置：
bunx wrangler@4 secret put ADMIN_EMAILS     # 管理员邮箱，多个用逗号分隔
bunx wrangler@4 secret put DEMO_LOGIN_ENABLED  # true/false（默认关闭）
bunx wrangler@4 secret put DISABLE_SIGNUP   # true/false

# 6. 部署
bun run cf:deploy
```

- **首次使用：** 确保 `APP_URL` 与实际部署网址一致（无末尾斜杠）。使用 `ADMIN_EMAILS` 中的邮箱登录，在**设置**中管理演示/注册开关及可选 AI 密钥。
- **浏览器扩展（可选）：** 打开 `chrome://extensions` 或 `edge://extensions` → **开发者模式** → **加载已解压的扩展程序** → 选择 `extension/`。
- **更新：** `bun install && bun run db:migrate:remote && bun run cf:deploy`
- **本地开发：** `cp .env.example .env && bun run dev:bun`

### 开源协议
[MIT 协议](LICENSE)
