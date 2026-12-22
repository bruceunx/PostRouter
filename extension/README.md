# PostRouter Open & Fill — Chrome Companion Extension (MV3)

Draft-only browser bridge for PostRouter. It exchanges a single-use 5-minute handoff token for your post copy and private attached images/videos, attaches the **real files** (not links) inside LinkedIn, X, Facebook, Instagram, Reddit, Xiaohongshu, Douyin, Bilibili, or WeChat MP, and **stops before clicking Publish**.

## Install Unpacked in Chrome / Edge / Brave

1. Unzip `postrouter-extension.zip`.
2. Open `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `postrouter-extension` folder.
5. Refresh your PostRouter tab — Tier 2 (**Extension Open & Fill**) will detect the extension automatically.

## Security Model

- No cookies, no passwords, and no persistent login tokens are stored.
- Uses a single-use 5-minute handoff token (`pr_ho_...`) that is exchanged once for the post draft and a 2-minute scoped media download token (`pr_mt_...`).
- Strictly scoped permissions — no remote executable JavaScript.
- Never clicks Publish/Post automatically.
