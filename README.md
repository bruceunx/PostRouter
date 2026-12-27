# PostRouter

**[English](#english) | [简体中文](#简体中文)**

---

<a id="english"></a>

## English

**PostRouter** is a unified **post management center for popular social platforms**. Plan, write, and track content across your channels from one workspace, pair it with the **browser extension companion** to assist with auto-filling drafts and saving inspiration, extract and **score news, trends, and feeds** to generate popular posts, and manage **leads and content ideas in your Materials library**.

### Features

#### 1. Multi-Platform Post Management Center
- Manage content for **10 popular platforms** in one place: **X**, **LinkedIn**, **Facebook**, **Instagram**, **TikTok**, **Reddit**, **Xiaohongshu (小红书)**, **Douyin (抖音)**, **Bilibili (哔哩哔哩)**, and **WeChat Official Accounts (公众号)**.
- Create tailored platform drafts with status tracking, tags, media attachments, checklists, and live previews.
- Organize upcoming releases on the **Publishing Calendar** and monitor progress from the **Overview** dashboard.
- Keep follow-ups on track with built-in **Task Management** linked directly to calendar dates and posts.
- Review past performance and records inside **Published History**.

#### 2. Browser Extension Companion
- **Assisted Auto-Fill**: Send a prepared draft from PostRouter straight into a platform's composer to fill text and media details faster — **you always review and click Publish yourself**.
- **One-Click Capture**: Clip interesting pages, quotes, or lead references while browsing and save them directly to your workspace.
- **Published History Sync**: Import read-only records of posts you have already published so your workspace stays up to date.

#### 3. News, Trends & Feed Extraction with Scoring
- Pull fresh **news, trends, and feeds** into one unified discovery stream using built-in curated source packs (including Horizon sources) or your own custom subscriptions.
- Automatically deduplicate stories and **score relevance and engagement potential** so you can spot the best topics for popular posts faster.
- Generate **daily briefings**, brainstorm creator angles, and translate foreign-language stories before turning them into drafts.

#### 4. Materials Library for Leads & Inspiration
- Capture potential **leads**, competitor insights, customer questions, quotes, and references from feeds, the browser extension, or manual entry.
- Organize entries with tags, personal notes, search, and one-click translation.
- Convert any material item directly into a ready-to-edit **post draft** without losing its source link or context.

#### 5. Media Library, Planning & Personal Workflow
- Store images and uploaded assets in a dedicated **Media Library** alongside **YouTube** and **Bilibili** video links.
- Soft-deleted media goes to a **recoverable trash** before scheduled permanent cleanup.
- Built-in **English & Chinese** interface, **light & dark themes**, custom **timezone** support, and workspace **backup export**.
- Connect your own optional AI provider (**DeepSeek**, **OpenAI**, **Claude**, **Gemini**, or any compatible service) to assist with drafting, rewriting, translation, and trend analysis.

#### 6. Privacy, Safety & Admin Controls
- **Human-in-the-Loop by Design**: No cookie scraping, no background auto-posting, and the extension never clicks Publish on your behalf.
- **Safety Confirmations**: Destructive actions (delete, clean up, clear) require explicit confirmation, and demo data resets are strictly isolated to the demo sandbox.
- **Admin Settings**: Manage user roles, toggle **Demo Account Access** on or off, and enable or disable **Public Registration** at any time.

---

### Self-Hosting Setup (Free Cloudflare Server)

You can deploy your own private copy of PostRouter for free using Cloudflare's free tier.

#### Prerequisites
- A free [Cloudflare](https://www.cloudflare.com/) account
- [Bun](https://bun.sh/) installed on your computer
- Git (to clone the repository)

> **Free-tier note:** Workers, D1, KV, and R2 all include free tiers suitable for personal and small-team use. Depending on your account, Cloudflare may ask for payment method verification before enabling R2 even while staying within the free tier allowance.

#### Step 1: Clone & Install Dependencies
```bash
git clone <your-repo-url>
cd postrouter
bun install
```

#### Step 2: Log In to Cloudflare
```bash
bunx wrangler@4 login
```
This opens your browser to authorize access to your Cloudflare account.

#### Step 3: Create Free Cloudflare Resources
Run these three commands to create your own database, media storage bucket, and cache namespace:

```bash
# 1. Create the D1 database
bunx wrangler@4 d1 create postrouter-db

# 2. Create the R2 media bucket (use a unique name if already taken in your account)
bunx wrangler@4 r2 bucket create postrouter-media

# 3. Create the KV namespace for extension selector caching
bunx wrangler@4 kv namespace create SELECTORS_KV
```

Save the **`database_id`** printed by step 1 and the KV **`id`** printed by step 3.

#### Step 4: Update `wrangler.jsonc`
Open `wrangler.jsonc` and replace the placeholder resource IDs with the ones created in your account:

- Under `d1_databases`: replace `database_id` with your new D1 **`database_id`**.
- Under `kv_namespaces`: replace `id` with your new KV **`id`**.
- Optional: change `name` (your Worker subdomain name) and `r2_buckets[0].bucket_name` if you chose a different bucket name.
- The built-in daily cron (`0 3 * * *`) automatically clears expired items from the media trash.

#### Step 5: Initialize the Database
Create the tables in your remote Cloudflare D1 database:

```bash
bun run db:migrate:remote
```

*(Optional)* If you also want to test locally with Wrangler, run `bun run db:migrate:local`.

#### Step 6: Configure Secrets & Environment Options
Generate a strong random secret and save your required Worker secrets:

```bash
# Required: secret used to sign sessions and encrypt saved AI provider keys
openssl rand -hex 32
bunx wrangler@4 secret put BETTER_AUTH_SECRET

# Required: your deployed app URL (replace with your actual workers.dev or custom domain URL)
# Example: https://postrouter.<your-subdomain>.workers.dev
bunx wrangler@4 secret put APP_URL
```

Optional secrets you can configure now or later:

```bash
# Comma-separated email(s) that automatically receive Admin privileges
bunx wrangler@4 secret put ADMIN_EMAILS

# Demo account login: true or false (defaults to disabled on Cloudflare when unset)
bunx wrangler@4 secret put DEMO_LOGIN_ENABLED

# Block public account sign-up at the environment level: true or false
bunx wrangler@4 secret put DISABLE_SIGNUP
```

> **Tip:** Both **Demo Account Access** and **Public Registration** can also be toggled live from **Settings → Admin** once you sign in as an admin.

#### Step 7: Build & Deploy
```bash
bun run cf:deploy
```

When deployment finishes, Wrangler prints your live URL (for example, `https://postrouter.<your-subdomain>.workers.dev`).

> **Double-check `APP_URL`:** Make sure the `APP_URL` secret matches the exact `https://...` URL printed by Wrangler (with no trailing slash). If your assigned subdomain is different from what you entered in Step 6, run `bunx wrangler@4 secret put APP_URL` again to update it.

#### First-Time Checklist
1. Open your deployed URL and create an account using an email listed in `ADMIN_EMAILS`.
2. Visit **Settings** to confirm your language, timezone, and admin controls (**Demo Account** & **Public Registration**).
3. *(Optional)* Add your own AI provider API key under **Settings** to unlock AI drafting, translation, and trend analysis.
4. *(Optional)* Install the browser companion by opening Chrome/Edge extensions (`chrome://extensions` or `edge://extensions`), enabling **Developer Mode**, clicking **Load unpacked**, and selecting the `extension/` folder.

#### Updating Your Deployment
After pulling newer code:
```bash
bun install
bun run db:migrate:remote
bun run cf:deploy
```

#### Local Development (Optional)
To run locally on your machine:
```bash
cp .env.example .env
bun run dev:bun
```

---

### License

Licensed under the [MIT License](LICENSE).

---

<a id="简体中文"></a>

## 简体中文

**PostRouter** 是一个面向**主流社交平台的统一发帖管理中心**。你可以在同一个工作台中规划、撰写和跟踪多平台内容，搭配**浏览器扩展助手**完成草稿自动填充与灵感收藏，轻松提取并**评分新闻、趋势和订阅源**以产出热门帖子，并通过**素材库（Materials）集中管理线索与选题灵感**。

### 核心功能

#### 1. 全平台发帖管理中心
- 在一处统一管理 **10 大主流平台** 的内容：**X**、**LinkedIn**、**Facebook**、**Instagram**、**TikTok**、**Reddit**、**小红书**、**抖音**、**哔哩哔哩**、**微信公众号**。
- 针对不同平台独立管理草稿、状态、标签、媒体附件、发布前检查清单与预览效果。
- 通过**发布日历**规划排期，在**概览面板**掌握整体进度。
- 内置**任务管理**，并与日历和帖子联动，避免遗漏跟进事项。
- 在**已发布历史**中集中回顾过往发布记录。

#### 2. 浏览器扩展助手
- **辅助自动填充**：将准备好的草稿一键发送到对应平台发布页，快速填充文案与相关内容——**最终的「发布」按钮始终由你亲自点击**。
- **一键采集灵感**：浏览网页时随时收藏有价值的链接、观点与线索到工作台。
- **已发布记录同步**：以只读方式同步已发布内容记录，让发帖历史保持更新。

#### 3. 新闻、趋势与订阅源提取及评分
- 汇聚**新闻、热点趋势与订阅源**，支持内置精选源包（含 Horizon 数据源）及自定义订阅。
- 自动去重并**按相关性与潜力评分**，帮助你快速筛选出适合制作热门帖子的高价值选题。
- 支持生成**每日简报**、提炼创作角度与多语言翻译，并可一键转为帖子草稿。

#### 4. 素材库：线索与灵感管理
- 将来自订阅源、浏览器扩展或手动录入的**潜在线索（Leads）**、竞品动态、用户问题、金句与参考资料统一沉淀。
- 支持标签分类、个人备注、搜索筛选与一键翻译。
- 可将任意素材直接转为可编辑的**帖子草稿**，同时完整保留来源链接与上下文。

#### 5. 媒体库、效率与个性化
- 在专属**媒体库**中集中管理上传图片与资源，同时支持绑定 **YouTube** 和 **Bilibili** 视频链接。
- 删除的媒体文件会先进入**可恢复回收站**，随后按计划定期清理。
- 原生**中英文双语界面**、**浅色 / 深色主题**、自定义**时区**与工作台**备份导出**。
- 支持自行接入可选 AI 服务（**DeepSeek**、**OpenAI**、**Claude**、**Gemini** 或兼容接口），辅助撰写、改写、翻译与趋势分析。

#### 6. 隐私安全与管理控制
- **坚持人工确认**：不抓取登录 Cookie，不进行无人值守自动发帖，扩展绝不会替你点击发布。
- **危险操作确认保护**：删除、清理与清空类操作均有明确二次确认；演示数据重置仅限演示沙箱账号使用。
- **管理员设置**：支持管理用户角色，并可随时开关**演示账号登录**与**公开注册**。

---

### 免费 Cloudflare 服务器自部署指南

你可以使用 Cloudflare 免费套餐零成本部署属于自己的 PostRouter 实例。

#### 准备工作
- 一个免费的 [Cloudflare](https://www.cloudflare.com/) 账号
- 本地已安装 [Bun](https://bun.sh/)
- Git（用于克隆仓库）

> **免费额度说明：** Cloudflare Workers、D1、KV 和 R2 均提供免费额度，足以满足个人及小团队日常使用。部分账号在首次开通 R2 时，即使仍在免费额度内，Cloudflare 也可能要求先验证支付方式。

#### 第一步：克隆项目并安装依赖
```bash
git clone <你的仓库地址>
cd postrouter
bun install
```

#### 第二步：登录 Cloudflare
```bash
bunx wrangler@4 login
```
执行后会在浏览器中打开授权页面，登录并允许访问你的 Cloudflare 账号。

#### 第三步：创建免费的 Cloudflare 资源
依次运行以下命令，创建你自己的数据库、媒体存储桶和缓存命名空间：

```bash
# 1. 创建 D1 数据库
bunx wrangler@4 d1 create postrouter-db

# 2. 创建 R2 媒体存储桶（如账号内重名可更换名称）
bunx wrangler@4 r2 bucket create postrouter-media

# 3. 创建 KV 命名空间（用于缓存扩展选择器配置）
bunx wrangler@4 kv namespace create SELECTORS_KV
```

请记下第 1 步返回的 **`database_id`** 和第 3 步返回的 KV **`id`**。

#### 第四步：修改 `wrangler.jsonc`
打开 `wrangler.jsonc`，将示例资源 ID 替换为你刚刚创建的值：

- 在 `d1_databases` 下：将 `database_id` 替换为你的 D1 **`database_id`**。
- 在 `kv_namespaces` 下：将 `id` 替换为你的 KV **`id`**。
- 可选：按需修改 `name`（你的 Worker 服务名）以及 `r2_buckets[0].bucket_name`（如果你在第三步更换了存储桶名称）。
- 内置的定时任务（`0 3 * * *`）会每天自动清理媒体回收站中过期的文件。

#### 第五步：初始化数据库表结构
将数据库表结构应用到远端 D1 数据库：

```bash
bun run db:migrate:remote
```

*（可选）* 如需本地调试数据库，可运行 `bun run db:migrate:local`。

#### 第六步：配置密钥与环境变量
先生成一个高强度随机密钥，再写入必需的 Worker Secrets：

```bash
# 必需：用于会话签名及加密保存 AI 服务商密钥
openssl rand -hex 32
bunx wrangler@4 secret put BETTER_AUTH_SECRET

# 必需：你的线上访问地址（替换为实际 workers.dev 或自定义域名，不要带末尾斜杠）
# 示例：https://postrouter.<你的子域名>.workers.dev
bunx wrangler@4 secret put APP_URL
```

以下为可选配置，也可按需设置：

```bash
# 管理员邮箱（多个邮箱用英文逗号分隔），登录/注册后自动获得管理员权限
bunx wrangler@4 secret put ADMIN_EMAILS

# 是否允许演示账号登录：true 或 false（Cloudflare 上默认关闭）
bunx wrangler@4 secret put DEMO_LOGIN_ENABLED

# 是否在环境变量层禁止公开注册：true 或 false
bunx wrangler@4 secret put DISABLE_SIGNUP
```

> **提示：** 成为管理员登录后，你也可以在 **设置 → 管理员设置** 中随时实时开关**演示账号登录**和**公开注册**。

#### 第七步：构建并部署
```bash
bun run cf:deploy
```

部署完成后，Wrangler 会输出你的线上访问地址（例如 `https://postrouter.<你的子域名>.workers.dev`）。

> **核对 `APP_URL`：** 请确保 `APP_URL` 与部署后实际输出的 `https://...` 地址完全一致（不带末尾斜杠）。如果实际子域名与第六步填写的不同，请重新执行 `bunx wrangler@4 secret put APP_URL` 更新。

#### 首次使用检查清单
1. 打开部署后的网址，使用你在 `ADMIN_EMAILS` 中填写的邮箱注册并登录。
2. 进入 **设置** 检查界面语言、时区及管理员开关（**演示账号**与**公开注册**）。
3. *（可选）* 在 **设置** 中填入你自己的 AI 服务商 API Key，开启辅助写作、翻译与趋势分析功能。
4. *（可选）* 安装浏览器扩展：在 Chrome / Edge 中打开扩展管理页（`chrome://extensions` 或 `edge://extensions`），开启**开发者模式**，点击**加载已解压的扩展程序**，选择项目中的 `extension/` 目录即可。

#### 后续更新版本
拉取新代码后执行：
```bash
bun install
bun run db:migrate:remote
bun run cf:deploy
```

#### 本地开发运行（可选）
```bash
cp .env.example .env
bun run dev:bun
```

---

### 开源协议

本项目基于 [MIT 协议](LICENSE) 开源。
