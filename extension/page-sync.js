// PostRouter Open & Fill — Single-Page Read-Only Account Sync Extractor
// Strictly user-triggered from the extension popup on the currently active tab.
// Zero cookies read, zero network requests, zero background scraping, zero auto-scrolling.

(async () => {
  function detectPlatform(urlStr) {
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (host === 'x.com' || host === 'twitter.com' || host.endsWith('.x.com')) return 'x';
    if (host.endsWith('linkedin.com')) return 'linkedin';
    if (host.endsWith('facebook.com')) return 'facebook';
    if (host.endsWith('instagram.com')) return 'instagram';
    if (host.endsWith('tiktok.com')) return 'tiktok';
    if (host.endsWith('reddit.com')) return 'reddit';
    if (host.endsWith('xiaohongshu.com') || host.endsWith('rednote.com')) return 'xiaohongshu';
    if (host.endsWith('douyin.com')) return 'douyin';
    if (host.endsWith('bilibili.com')) return 'bilibili';
    if (host.endsWith('mp.weixin.qq.com')) return 'wechat_mp';
    return null;
  }

  function cleanText(raw, maxLen = 200) {
    return String(raw || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen);
  }

  function safeHttpsUrl(raw, base) {
    if (!raw || typeof raw !== 'string') return null;
    try {
      const parsed = new URL(raw, base || window.location.origin);
      if (parsed.protocol !== 'https:') return null;
      return parsed.toString();
    } catch {
      return null;
    }
  }

  function safeThumbUrl(imgEl) {
    if (!imgEl) return null;
    const raw = imgEl.currentSrc || imgEl.getAttribute('src') || imgEl.getAttribute('data-src') || '';
    const url = safeHttpsUrl(raw);
    if (!url) return null;
    if (/profile_images|avatar|emoji|s\.ytimg\.com\/yts|static\.licdn\.com\/aero/i.test(url)) {
      return null;
    }
    return url;
  }

  function parseCompactCount(raw) {
    if (raw == null) return 0;
    const str = String(raw).replace(/,/g, '').trim();
    if (!str) return 0;
    const match = /([0-9]+(?:\.[0-9]+)?)\s*(亿|万|[kKmMbB]|w|W)?/.exec(str);
    if (!match) return 0;
    const num = parseFloat(match[1]);
    if (!Number.isFinite(num) || num < 0) return 0;
    const unit = match[2] || '';
    let mult = 1;
    if (unit === '亿') mult = 1e8;
    else if (unit === '万' || unit === 'w' || unit === 'W') mult = 1e4;
    else if (unit === 'k' || unit === 'K') mult = 1e3;
    else if (unit === 'm' || unit === 'M') mult = 1e6;
    else if (unit === 'b' || unit === 'B') mult = 1e9;
    return Math.round(num * mult);
  }

  function extractMetricByKeywords(text, keywords) {
    const normalized = String(text || '').replace(/\s+/g, ' ');
    for (const kw of keywords) {
      const after = new RegExp(`${kw}[:：\\s]*([0-9]+(?:[.,][0-9]+)?\\s*(?:亿|万|[kKmMwW])?)`, 'i').exec(normalized);
      if (after) return parseCompactCount(after[1]);
      const before = new RegExp(`([0-9]+(?:[.,][0-9]+)?\\s*(?:亿|万|[kKmMwW])?)\\s*${kw}`, 'i').exec(normalized);
      if (before) return parseCompactCount(before[1]);
    }
    return 0;
  }

  function cleanPreviewText(raw, maxLen = 1200) {
    return String(raw || '')
      .replace(/\r\n/g, '\n')
      .replace(/[ \t\f\v]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, maxLen);
  }

  function safeDateIsoFromMs(ms) {
    const now = Date.now();
    // Accept dates from 2005-01-01 up to 24h in the future
    if (!Number.isFinite(ms) || ms < 1104537600000 || ms > now + 24 * 60 * 60 * 1000) {
      return null;
    }
    return new Date(ms).toISOString();
  }

  function decodeLinkedInSnowflakeIso(urnOrId) {
    const m = /(?:urn:li:(?:activity|ugcPost|share):)?(\d{18,20})/.exec(String(urnOrId || ''));
    if (!m) return null;
    try {
      const ms = Number(BigInt(m[1]) >> 22n);
      return safeDateIsoFromMs(ms);
    } catch {
      return null;
    }
  }

  function decodeXSnowflakeIso(idStr) {
    if (!/^\d{15,22}$/.test(String(idStr || ''))) return null;
    try {
      const ms = Number((BigInt(idStr) >> 22n) + 1288834974657n);
      return safeDateIsoFromMs(ms);
    } catch {
      return null;
    }
  }

  function decodeTikTokStyleSnowflakeIso(idStr) {
    if (!/^\d{16,22}$/.test(String(idStr || ''))) return null;
    try {
      const sec = Number(BigInt(idStr) >> 32n);
      return safeDateIsoFromMs(sec * 1000);
    } catch {
      return null;
    }
  }

  function parseDateIso(raw) {
    if (raw == null || raw === '') return null;
    if (typeof raw === 'number') {
      const ms = raw < 1e11 ? raw * 1000 : raw;
      return safeDateIsoFromMs(ms);
    }
    const s = String(raw).trim();
    if (!s) return null;

    // Pure numeric epoch string
    if (/^\d{10,13}$/.test(s)) {
      const num = Number(s);
      return safeDateIsoFromMs(s.length === 10 ? num * 1000 : num);
    }

    // Strict ISO timestamp first
    const isoMatch = /\b(\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?)\b/.exec(s);
    if (isoMatch) {
      const parsed = Date.parse(isoMatch[1]);
      const safe = safeDateIsoFromMs(parsed);
      if (safe) return safe;
    }

    // Direct full date parse (only when string looks short/date-like to avoid parsing random numbers)
    if (s.length <= 48 && /[a-zA-Z]{3,}|[-/]/.test(s)) {
      const direct = Date.parse(s);
      const safe = safeDateIsoFromMs(direct);
      if (safe) return safe;
    }

    // YYYY-MM-DD / YYYY/MM/DD / YYYY年MM月DD日 / YYYY.MM.DD
    const ymd = /(\d{4})\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})\s*日?/.exec(s);
    if (ymd) {
      const d = Date.UTC(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
      const safe = safeDateIsoFromMs(d);
      if (safe) return safe;
    }

    // English Month Day, Year (e.g. Dec 20, 2026 / December 20, 2026)
    const months = {
      jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
      may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7,
      sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11,
    };
    const nowDate = new Date();
    const mdy = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*(\d{4}))?\b/i.exec(s);
    if (mdy) {
      const month = months[mdy[1].toLowerCase()];
      const day = Number(mdy[2]);
      let year = mdy[3] ? Number(mdy[3]) : nowDate.getUTCFullYear();
      let candidate = Date.UTC(year, month, day);
      if (!mdy[3] && candidate > Date.now() + 2 * 24 * 60 * 60 * 1000) {
        year -= 1;
        candidate = Date.UTC(year, month, day);
      }
      const safe = safeDateIsoFromMs(candidate);
      if (safe) return safe;
    }

    // Day Month Year (e.g. 20 Dec 2026)
    const dmy = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+(\d{4}))?\b/i.exec(s);
    if (dmy) {
      const month = months[dmy[2].toLowerCase()];
      const day = Number(dmy[1]);
      let year = dmy[3] ? Number(dmy[3]) : nowDate.getUTCFullYear();
      let candidate = Date.UTC(year, month, day);
      if (!dmy[3] && candidate > Date.now() + 2 * 24 * 60 * 60 * 1000) {
        year -= 1;
        candidate = Date.UTC(year, month, day);
      }
      const safe = safeDateIsoFromMs(candidate);
      if (safe) return safe;
    }

    // Chinese Month/Day (e.g. 12月20日)
    const mdZh = /(\d{1,2})\s*月\s*(\d{1,2})\s*日/.exec(s);
    if (mdZh) {
      let year = nowDate.getUTCFullYear();
      let candidate = Date.UTC(year, Number(mdZh[1]) - 1, Number(mdZh[2]));
      if (candidate > Date.now() + 2 * 24 * 60 * 60 * 1000) {
        year -= 1;
        candidate = Date.UTC(year, Number(mdZh[1]) - 1, Number(mdZh[2]));
      }
      const safe = safeDateIsoFromMs(candidate);
      if (safe) return safe;
    }

    // Relative times (English & Chinese)
    const now = Date.now();
    if (/^(just now|now)$/i.test(s) || /刚刚/.test(s)) {
      return new Date(now).toISOString();
    }
    if (/\byesterday\b/i.test(s) || /昨天|昨日/.test(s)) {
      return new Date(now - 24 * 60 * 60 * 1000).toISOString();
    }
    if (/前天/.test(s)) {
      return new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString();
    }

    const relZh = /(\d{1,3})\s*(分钟|小时|天|日|周|星期|个月|月|年)\s*前/.exec(s);
    if (relZh) {
      const n = Number(relZh[1]);
      const u = relZh[2];
      const mult =
        u === '分钟' ? 60e3
        : u === '小时' ? 3600e3
        : u === '天' || u === '日' ? 86400e3
        : u === '周' || u === '星期' ? 7 * 86400e3
        : u === '个月' || u === '月' ? 30 * 86400e3
        : 365 * 86400e3;
      return safeDateIsoFromMs(now - n * mult);
    }

    const relEnLong = /\b(\d{1,3})\s*(sec(?:ond)?s?|min(?:ute)?s?|hours?|hrs?|days?|weeks?|wks?|months?|mos?|years?|yrs?)\s*(?:ago)?\b/i.exec(s);
    if (relEnLong) {
      const n = Number(relEnLong[1]);
      const u = relEnLong[2].toLowerCase();
      const mult =
        u.startsWith('sec') ? 1e3
        : u.startsWith('min') ? 60e3
        : u.startsWith('h') ? 3600e3
        : u.startsWith('d') ? 86400e3
        : u.startsWith('w') ? 7 * 86400e3
        : u.startsWith('mo') ? 30 * 86400e3
        : 365 * 86400e3;
      return safeDateIsoFromMs(now - n * mult);
    }

    // Compact tokens like "2d", "3w", "5h", "1mo", "1yr", "2d •"
    const relCompact = /(?:^|[\s•·|,(])(\d{1,3})(mo|yr|y|w|d|h|m)(?=$|[\s•·|,).])/i.exec(s);
    if (relCompact) {
      const n = Number(relCompact[1]);
      const u = relCompact[2].toLowerCase();
      const mult =
        u === 'm' ? 60e3
        : u === 'h' ? 3600e3
        : u === 'd' ? 86400e3
        : u === 'w' ? 7 * 86400e3
        : u === 'mo' ? 30 * 86400e3
        : 365 * 86400e3;
      return safeDateIsoFromMs(now - n * mult);
    }

    return null;
  }

  async function detectPageAccount(platform) {
    const path = window.location.pathname || '';
    const origin = window.location.origin || '';
    const isCreatorUrl = (u) => /creator|studio|member\.bilibili|mp\.weixin/i.test(u);
    const currentUrl = window.location.href;
    const roots = collectSyncRoots(document);

    const fetchJsonSafe = async (url, options = {}, timeoutMs = 4000) => {
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
      try {
        const res = await fetch(url, {
          method: 'GET',
          cache: 'no-store',
          ...options,
          ...(ctrl ? { signal: ctrl.signal } : {}),
        });
        if (!res.ok) return null;
        return await res.json();
      } catch {
        return null;
      } finally {
        if (timer) clearTimeout(timer);
      }
    };

    const GENERIC_NOISE_RE =
      /^(?:home|profile|account|avatar|logo|menu|more|settings?|login|log\s*in|sign\s*in|sign\s*up|register|logout|log\s*out|help|feedback|notifications?|messages?|search|upload|publish|create|manage|content|posts?|analytics|dashboard|studio|creator|drafts?|comments?|edit|delete|all|view|open|close|cancel|confirm|save|next|back|loading|unknown|undefined|null|none|me|首页|主页|个人主页|个人中心|我的空间|我的|账号|账户|账号信息|账号管理|账号设置|头像|默认头像|用户头像|登录|注册|退出|退出登录|扫码登录|立即登录|未登录|已登录|消息|通知|私信|动态|评论|评论管理|互动管理|数据|数据中心|数据看板|内容|内容管理|作品|作品管理|稿件|稿件管理|图文管理|视频管理|视频字幕管理|字幕管理|申诉管理|必火推广|专栏管理|音频管理|贴纸管理|笔记管理|投稿|发布|发布笔记|发布作品|发布视频|发布图文|高清发布|创作|创作中心|创作服务平台|成长中心|活动中心|创作学院|收益管理|变现管理|帮助|帮助中心|设置|搜索|全部|草稿|草稿箱|编辑|删除|更多|展开|收起|加载中|返回|确认|取消|保存|下载|客户端|认证|官方|VIP|大会员|正式会员|UP主|粉丝|关注|获赞|收藏|点赞|转发|分享|播放|阅读|小助手|创作小助手|抖音创作小助手|抖音小助手|B站小助手|小红书助手)$/i;

    const decodeJsonStr = (raw) => {
      if (!raw || typeof raw !== 'string') return '';
      try {
        return JSON.parse(`"${raw.replace(/[\r\n]/g, '')}"`);
      } catch {
        return raw
          .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
          .replace(/\\\//g, '/')
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, '\\');
      }
    };

    const stripAvatarLabel = (raw) =>
      cleanText(
        String(raw || '')
          .replace(/(?:的头像|用户头像|头像|['’]s\s*(?:avatar|profile\s*(?:picture|photo|image)?)|avatar|profile\s*(?:picture|photo|image)?)\s*$/i, '')
          .replace(/^(?:avatar\s*(?:of|for)\s*)/i, ''),
        80
      );

    const isLikelyNoise = (raw, extraRejectRe) => {
      const s = cleanText(raw, 80);
      if (!s || s.length < 1 || s.length > 60) return true;
      if (/^[0-9\s.,+\-%万亿kKmMwW:/：·•|()（）\-_]+$/.test(s)) return true;
      if (/^LV\s*\d+$/i.test(s)) return true;
      if (/^(?:抖音号|小红书号|小红书账号|UID|Mid|ID)\s*[：:]/i.test(s)) return true;
      // Reject timestamps / dates (e.g. "抖音创作小助手2026年05月27日")
      if (/\d{4}\s*[年\-/]\s*\d{1,2}\s*[月\-/]\s*\d{1,2}/.test(s)) return true;
      // Reject official assistant / system notification labels
      if (/(?:小助手|官方助手|系统通知|系统消息|活动通知|创作助手|官方客服|在线客服|客服中心|消息通知|违规提醒)/.test(s)) {
        return true;
      }
      // Reject concatenated nav/tab bars (e.g. "视频管理 视频字幕管理 图文管理 申诉管理 必火推广")
      const tokens = s.split(/\s+/).filter(Boolean);
      if (tokens.length >= 2) {
        const navHits = tokens.filter((tk) =>
          /(?:管理|推广|申诉|字幕|图文|视频|专栏|互动|数据|创作|权益|学院|活动|中心|设置|首页|草稿|投稿|作品|笔记|审核|收益|变现|看板|概览|分析)/.test(tk)
        ).length;
        if (navHits >= 2) return true;
      }
      if (GENERIC_NOISE_RE.test(s)) return true;
      if (extraRejectRe && extraRejectRe.test(s)) return true;
      return false;
    };

    const isHiddenEl = (el) => {
      if (!el || el.nodeType !== 1) return true;
      const tag = el.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE' || tag === 'META' || tag === 'LINK') {
        return true;
      }
      if (el.hasAttribute?.('hidden')) return true;
      try {
        if (typeof window.getComputedStyle === 'function') {
          const cs = window.getComputedStyle(el);
          if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return true;
        }
      } catch {
        // ignore style checks on detached/shadow nodes
      }
      return false;
    };

    const pickFirstLineValidName = (raw, extraRejectRe) => {
      const parts = String(raw || '')
        .split(/[\r\n]+/)
        .map((line) => cleanText(line, 80))
        .filter(Boolean);
      for (const line of parts) {
        if (!isLikelyNoise(line, extraRejectRe)) return line;
        // Handle compact inline strings like "Alice 抖音号：12345"
        const trimmed = cleanText(
          line.replace(/\s*(?:抖音号|小红书号|小红书账号|rednote\s*id|xhs\s*id|douyin\s*id|UID|Mid)\s*[：:].*$/i, ''),
          80
        );
        if (trimmed && trimmed !== line && !isLikelyNoise(trimmed, extraRejectRe)) return trimmed;
      }
      return '';
    };

    const isExcludedAccountContainer = (el) =>
      Boolean(
        el?.closest?.(
          '[role="tablist"], [role="menu"], [class*="notification" i], [class*="message" i], [class*="notice" i], [class*="assist" i], [class*="toast" i], [class*="alert" i], [class*="tab-bar" i], [class*="tabbar" i]'
        )
      );

    const pickTextFromSelectors = (selectors, extraRejectRe) => {
      for (const sel of selectors) {
        for (const root of roots) {
          let els = [];
          try {
            els = root.querySelectorAll(sel);
          } catch {
            continue;
          }
          for (const el of els) {
            if (isHiddenEl(el) || isExcludedAccountContainer(el)) continue;
            // Skip multi-item tab/nav containers whose text concatenates sibling links
            const interactiveCount = el.querySelectorAll?.('a, button, li, [role="tab"], [role="menuitem"]')?.length || 0;
            if (interactiveCount >= 2 || (el.children?.length || 0) >= 3) continue;
            const rawText = cleanText(el.innerText || el.textContent, 120);
            if (rawText.length > 60) continue;
            const candidate = pickFirstLineValidName(el.innerText || el.textContent, extraRejectRe);
            if (candidate) return candidate;
            const attrCand = stripAvatarLabel(
              el.getAttribute?.('title') || el.getAttribute?.('aria-label') || ''
            );
            if (attrCand && !isLikelyNoise(attrCand, extraRejectRe)) return attrCand;
          }
        }
      }
      return '';
    };

    const extractLabeledId = (labelRegex) => {
      for (const root of roots) {
        let els = [];
        try {
          els = root.querySelectorAll('span, p, div, a, li, small, em, strong');
        } catch {
          continue;
        }
        for (const el of els) {
          if (isHiddenEl(el)) continue;
          const txt = cleanText(el.textContent, 140);
          if (!txt || txt.length > 120) continue;
          if ((el.children?.length || 0) > 3) continue;
          const m = labelRegex.exec(txt);
          if (!m?.[1]) continue;
          const hasMatchingChild = Array.from(el.children || []).some((ch) =>
            labelRegex.test(cleanText(ch.textContent, 140))
          );
          if (hasMatchingChild) continue;
          return { id: m[1].trim(), el };
        }
      }
      return null;
    };

    const extractNameNearElement = (anchorEl, extraRejectRe, excludeId) => {
      if (!anchorEl) return '';
      const normExcl = String(excludeId || '').trim().toLowerCase();
      let node = anchorEl.parentElement;
      for (let depth = 0; depth < 3 && node; depth += 1, node = node.parentElement) {
        const blockTxt = cleanText(node.textContent, 300);
        if (blockTxt.length > 260) break;
        const leaves = node.querySelectorAll('h1, h2, h3, h4, strong, b, span, a, p, div');
        for (const leaf of leaves) {
          if (leaf === anchorEl || anchorEl.contains(leaf) || isHiddenEl(leaf)) continue;
          if ((leaf.children?.length || 0) > 1) continue;
          const cand = pickFirstLineValidName(leaf.innerText || leaf.textContent, extraRejectRe);
          if (!cand) continue;
          if (normExcl && cand.toLowerCase() === normExcl) continue;
          return cand;
        }
      }
      return '';
    };

    const extractNameFromStatsCard = (extraRejectRe) => {
      const statsRe = /(?:^|[\s·|])(?:粉丝|关注|获赞|收藏|投稿|播放|获赞与收藏)(?:[\s·|:：]*\d|$)/;
      const pickCardName = (el) => {
        const candEls = el.querySelectorAll('h1, h2, h3, h4, strong, b, [class*="name" i], [class*="nick" i], span, a, p, div');
        for (const c of candEls) {
          if (isHiddenEl(c) || (c.children?.length || 0) > 1) continue;
          const raw = cleanText(c.innerText || c.textContent, 80);
          if (!raw || statsRe.test(raw)) continue;
          const cand = pickFirstLineValidName(raw, extraRejectRe);
          if (cand && !statsRe.test(cand)) return cand;
        }
        return '';
      };
      for (const root of roots) {
        let els = [];
        try {
          els = root.querySelectorAll('section, article, div, aside');
        } catch {
          continue;
        }
        for (const el of els) {
          if (isHiddenEl(el)) continue;
          const txt = cleanText(el.textContent, 320);
          if (txt.length < 6 || txt.length > 260) continue;
          if (!/粉丝/.test(txt) || !/(?:关注|获赞|收藏|投稿|播放)/.test(txt)) continue;
          // Skip outer wrapper only if a smaller child also contains BOTH stats and a candidate name
          const hasSmallerCard = Array.from(el.children || []).some((ch) => {
            const ct = cleanText(ch.textContent, 320);
            return /粉丝/.test(ct) && /(?:关注|获赞|收藏|投稿|播放)/.test(ct) && Boolean(pickCardName(ch));
          });
          if (hasSmallerCard) continue;
          const cand = pickCardName(el);
          if (cand) return cand;
        }
      }
      return '';
    };

    const extractNameNearHeaderAvatar = (avatarHintRe, extraRejectRe) => {
      const containerSel =
        'header, nav, aside, [role="banner"], [role="navigation"], [class*="header" i], [class*="topbar" i], [class*="top-bar" i], [class*="navbar" i], [class*="nav-bar" i], [class*="sidebar" i], [class*="side-bar" i], [class*="user-info" i], [class*="userInfo"], [class*="account" i], [class*="personal" i]';
      for (const root of roots) {
        let containers = [];
        try {
          containers = root.querySelectorAll(containerSel);
        } catch {
          continue;
        }
        for (const box of containers) {
          if (isHiddenEl(box)) continue;
          let imgs = [];
          try {
            imgs = box.querySelectorAll('img');
          } catch {
            continue;
          }
          for (const img of imgs) {
            if (isHiddenEl(img) || isExcludedAccountContainer(img)) continue;
            if (img.closest?.('table, [role="list"], [class*="comment" i], [class*="feed-item" i]')) continue;
            const src = img.getAttribute('src') || img.getAttribute('data-src') || '';
            const cls = `${img.className || ''} ${img.parentElement?.className || ''}`;
            const altRaw = img.getAttribute('alt') || '';
            const looksAvatar =
              avatarHintRe.test(src) ||
              avatarHintRe.test(cls) ||
              /头像|avatar/i.test(altRaw);
            if (!looksAvatar) continue;
            const altCand = stripAvatarLabel(altRaw);
            if (altCand && !isLikelyNoise(altCand, extraRejectRe)) return altCand;
            const parentLabel = stripAvatarLabel(
              img.parentElement?.getAttribute?.('title') ||
              img.parentElement?.getAttribute?.('aria-label') ||
              img.closest?.('a, button')?.getAttribute?.('title') ||
              img.closest?.('a, button')?.getAttribute?.('aria-label') ||
              ''
            );
            if (parentLabel && !isLikelyNoise(parentLabel, extraRejectRe)) return parentLabel;
            let p = img.parentElement;
            for (let depth = 0; depth < 2 && p; depth += 1, p = p.parentElement) {
              if (cleanText(p.textContent, 160).length > 120) break;
              const cand = pickFirstLineValidName(p.innerText || p.textContent, extraRejectRe);
              if (cand) return cand;
            }
          }
        }
      }
      return '';
    };

    const getInlineScripts = () => {
      const chunks = [];
      let total = 0;
      for (const root of roots) {
        let scripts = [];
        try {
          scripts = root.querySelectorAll('script:not([src])');
        } catch {
          continue;
        }
        for (const s of scripts) {
          const type = (s.getAttribute('type') || '').toLowerCase();
          if (type && type !== 'text/javascript' && type !== 'application/javascript' && type !== 'application/json') {
            continue;
          }
          const txt = s.textContent || '';
          if (!txt || txt.length > 600000) continue;
          chunks.push(txt);
          total += txt.length;
          if (total > 1500000) return chunks;
        }
      }
      return chunks;
    };

    const extractJsonFieldNearAnchor = (scripts, anchorRe, valueRe, windowLen = 700) => {
      for (const txt of scripts) {
        anchorRe.lastIndex = 0;
        let am;
        while ((am = anchorRe.exec(txt)) !== null) {
          const slice = txt.slice(am.index, Math.min(txt.length, am.index + windowLen));
          const vm = valueRe.exec(slice);
          if (vm?.[1]) {
            const val = decodeJsonStr(vm[1]).trim();
            if (val) return val;
          }
          if (!anchorRe.global) break;
        }
      }
      return '';
    };

    const parseJsonScript = (id) => {
      for (const root of roots) {
        const el = root.getElementById ? root.getElementById(id) : root.querySelector?.(`#${id}`);
        if (!el || !el.textContent) continue;
        try {
          return JSON.parse(el.textContent);
        } catch {
          // ignore malformed script JSON
        }
      }
      return null;
    };

    const X_RESERVED = /^(home|explore|notifications|messages|bookmarks|settings|compose|search|i|intent|tos|privacy|login|signup|logout|hashtag|lists|communities|jobs|premium)$/i;

    try {
      switch (platform) {
        case 'x': {
          // Never infer the user's X account from window.location.pathname — always inspect
          // logged-in navigation, account switcher, or composer UI instead.
          let slug = '';
          let displayCandidate = '';

          for (const root of roots) {
            const profileLinks = root.querySelectorAll(
              'a[data-testid="AppTabBar_Profile_Link"], a[data-testid="DashButton_ProfileIcon_Link"]'
            );
            for (const link of profileLinks) {
              const href = link.getAttribute('href') || '';
              const lm = /^\/([A-Za-z0-9_]{1,30})(?:\/|$)/.exec(href);
              if (lm?.[1] && !X_RESERVED.test(lm[1])) {
                slug = lm[1];
                break;
              }
            }
            if (slug) break;
          }

          for (const root of roots) {
            const switcher = root.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]');
            if (!switcher) continue;
            const avatarEl = switcher.querySelector('[data-testid^="UserAvatar-Container-"]');
            const avatarId = avatarEl?.getAttribute('data-testid') || '';
            const am = /^UserAvatar-Container-([A-Za-z0-9_]{1,30})$/.exec(avatarId);
            if (!slug && am?.[1] && am[1].toLowerCase() !== 'unknown' && !X_RESERVED.test(am[1])) {
              slug = am[1];
            }
            const rawSwitcher = `${switcher.innerText || switcher.textContent || ''}`;
            const atMatch = /@([A-Za-z0-9_]{1,30})/.exec(rawSwitcher);
            if (!slug && atMatch?.[1] && !X_RESERVED.test(atMatch[1])) {
              slug = atMatch[1];
            }
            if (slug) {
              const nameCandidate = rawSwitcher
                .split(/[\r\n]+/)
                .map((s) => cleanText(s, 80))
                .find((s) => s && !/^@/.test(s) && !new RegExp(`^@${slug}$`, 'i').test(s) && !/^(account\s*menu|more|账号菜单|更多)$/i.test(s));
              if (nameCandidate) {
                displayCandidate = cleanText(
                  nameCandidate.replace(new RegExp(`\\s*@${slug}.*$`, 'i'), ''),
                  80
                );
              }
              break;
            }
          }

          // Create / compose page fallback (works on /compose/post even when the left rail is collapsed)
          if (!slug) {
            for (const root of roots) {
              const composerInputs = root.querySelectorAll(
                '[data-testid="tweetTextarea_0"], [data-testid="tweetTextarea_0RichTextInputContainer"], [data-testid="tweetButton"]'
              );
              for (const inputEl of composerInputs) {
                if (inputEl.closest?.('article[data-testid="tweet"]')) continue;
                let container = inputEl.parentElement;
                for (let depth = 0; depth < 8 && container; depth += 1, container = container.parentElement) {
                  if (container.querySelector?.('article[data-testid="tweet"]')) break;
                  const avatarEl = container.querySelector?.('[data-testid^="UserAvatar-Container-"]');
                  if (avatarEl) {
                    const tid = avatarEl.getAttribute('data-testid') || '';
                    const am = /^UserAvatar-Container-([A-Za-z0-9_]{1,30})$/.exec(tid);
                    if (am?.[1] && am[1].toLowerCase() !== 'unknown' && !X_RESERVED.test(am[1])) {
                      slug = am[1];
                      break;
                    }
                  }
                  if (container.getAttribute?.('role') === 'dialog' || container.tagName === 'FORM') break;
                }
                if (slug) break;
              }
              if (slug) break;
            }
          }

          // Mobile drawer/header profile link fallback
          if (!slug) {
            for (const root of roots) {
              const links = root.querySelectorAll('header a[href^="/"], nav a[href^="/"]');
              for (const a of links) {
                const label = a.getAttribute('aria-label') || '';
                if (!/^(?:profile|个人资料|个人主页)$/i.test(label.trim())) continue;
                const lm = /^\/([A-Za-z0-9_]{1,30})(?:\/|$)/.exec(a.getAttribute('href') || '');
                if (lm?.[1] && !X_RESERVED.test(lm[1])) {
                  slug = lm[1];
                  break;
                }
              }
              if (slug) break;
            }
          }

          if (slug) {
            return {
              handle: `@${slug}`,
              displayName: displayCandidate || `@${slug}`,
              profileUrl: `https://x.com/${slug}`,
              creatorUrl: 'https://x.com/compose/post',
            };
          }
          break;
        }
        case 'linkedin': {
          const liNoise = /^(?:linkedin|profile|me|manage\s*content|posts?|activity|analytics|notifications?|messaging|home|my\s*network|jobs|for\s*business|我|个人资料|动态|帖子|内容管理|领英)$/i;
          const liCreatorDefault = 'https://www.linkedin.com/creator/grow/manage-content/posts/';
          const liStripPhoto = (raw) =>
            cleanText(
              String(raw || '')
                .replace(/^(?:photo\s+of\s+|picture\s+of\s+|view\s+|profile\s+of\s+)/i, '')
                .replace(/(?:['’]s\s*(?:profile|photo|picture)|的头像|的照片)\s*$/i, ''),
              80
            );
          const companyMatch = /^\/company\/([^/?#]+)/i.exec(path);
          if (companyMatch) {
            const h1 = pickTextFromSelectors(['h1'], liNoise);
            return {
              handle: companyMatch[1],
              displayName: h1 || companyMatch[1],
              profileUrl: `https://www.linkedin.com/company/${companyMatch[1]}/`,
              creatorUrl: isCreatorUrl(currentUrl) ? currentUrl : liCreatorDefault,
            };
          }
          const inMatch = /^\/in\/([^/?#]+)/i.exec(path);
          if (inMatch && inMatch[1].toLowerCase() !== 'me') {
            const h1 = pickTextFromSelectors(['h1'], liNoise);
            return {
              handle: inMatch[1],
              displayName: h1 || inMatch[1],
              profileUrl: `https://www.linkedin.com/in/${inMatch[1]}/`,
              creatorUrl: isCreatorUrl(currentUrl) ? currentUrl : liCreatorDefault,
            };
          }

          let liSlug = '';
          let liName = '';

          // 1. Identity / rail / nav / header links to /in/<slug>
          const liLinkSels = [
            '.feed-identity-module__actor-meta a[href*="/in/"]',
            '.profile-card-member-details a[href*="/in/"]',
            '[class*="identity" i] a[href*="/in/"]',
            '[class*="me-card" i] a[href*="/in/"]',
            'header a[href*="/in/"]',
            'nav a[href*="/in/"]',
            'aside a[href*="/in/"]',
          ];
          for (const sel of liLinkSels) {
            for (const root of roots) {
              let els = [];
              try {
                els = root.querySelectorAll(sel);
              } catch {
                continue;
              }
              for (const el of els) {
                const href = el.getAttribute?.('href') || el.closest?.('a')?.getAttribute?.('href') || '';
                const slugMatch = /\/in\/([^/?#]+)/i.exec(href);
                if (!slugMatch?.[1] || /^(?:me|feed)$/i.test(slugMatch[1])) continue;
                liSlug = slugMatch[1];
                const cand = pickFirstLineValidName(el.innerText || el.textContent, liNoise);
                if (cand) liName = cand;
                break;
              }
              if (liSlug) break;
            }
            if (liSlug) break;
          }

          // 2. Embedded <code> / <script> JSON strictly anchored on logged-in Me / miniProfile
          if (!liSlug || !liName) {
            for (const root of roots) {
              let dataNodes = [];
              try {
                dataNodes = root.querySelectorAll('code[id^="bpr-guid"], code, script:not([src])');
              } catch {
                continue;
              }
              for (const node of dataNodes) {
                const raw = node.textContent || '';
                if (!raw || raw.length > 800000) continue;
                if (!raw.includes('com.linkedin.voyager.common.Me') && !raw.includes('"*miniProfile"') && !raw.includes('"plainId"')) {
                  continue;
                }
                try {
                  const json = JSON.parse(raw);
                  const included = Array.isArray(json?.included) ? json.included : [];
                  const meUrn =
                    json?.data?.['*miniProfile'] ||
                    json?.['*miniProfile'] ||
                    (json?.data?.plainId ? included.find((x) => x?.$type === 'com.linkedin.voyager.identity.shared.MiniProfile')?.entityUrn : '');
                  let meProfile = null;
                  if (meUrn) {
                    meProfile = included.find((x) => x && x.entityUrn === meUrn && x.publicIdentifier);
                  }
                  if (!meProfile && json?.data?.$type === 'com.linkedin.voyager.common.Me') {
                    meProfile = included.find((x) => x && x.publicIdentifier && (x.firstName || x.lastName));
                  }
                  if (meProfile?.publicIdentifier && !/^(?:me|feed)$/i.test(meProfile.publicIdentifier)) {
                    if (!liSlug) liSlug = String(meProfile.publicIdentifier).trim();
                    const full = cleanText(`${meProfile.firstName || ''} ${meProfile.lastName || ''}`, 80);
                    if (!liName && full && !isLikelyNoise(full, liNoise)) liName = full;
                    break;
                  }
                } catch {
                  // regex fallback inside strict Me block
                  const m = /"publicIdentifier"\s*:\s*"([A-Za-z0-9._%-]{2,80})"/.exec(raw);
                  if (m?.[1] && !/^(?:me|feed)$/i.test(m[1]) && raw.includes('com.linkedin.voyager.common.Me')) {
                    if (!liSlug) liSlug = m[1];
                    const fn = /"firstName"\s*:\s*"([^"]{1,60})"/.exec(raw)?.[1] || '';
                    const ln = /"lastName"\s*:\s*"([^"]{1,60})"/.exec(raw)?.[1] || '';
                    const full = cleanText(`${decodeJsonStr(fn)} ${decodeJsonStr(ln)}`, 80);
                    if (!liName && full && !isLikelyNoise(full, liNoise)) liName = full;
                    break;
                  }
                }
              }
              if (liSlug && liName) break;
            }
          }

          // 3. Global nav "Me" avatar photo alt text (works on /creator/grow/manage-content/posts/ & /feed/)
          if (!liName) {
            const photoSels = [
              'img.global-nav__me-photo',
              'img[class*="me-photo" i]',
              'button.global-nav__primary-link-me-menu-trigger img[alt]',
              'button[class*="me-menu" i] img[alt]',
              'header img[class*="presence-entity__image" i][alt]',
              'nav img[alt]',
            ];
            for (const sel of photoSels) {
              for (const root of roots) {
                let imgs = [];
                try {
                  imgs = root.querySelectorAll(sel);
                } catch {
                  continue;
                }
                for (const img of imgs) {
                  const alt = liStripPhoto(img.getAttribute('alt') || '');
                  if (alt && !isLikelyNoise(alt, liNoise)) {
                    liName = alt;
                    break;
                  }
                }
                if (liName) break;
              }
              if (liName) break;
            }
          }

          if (!liName) {
            liName = pickTextFromSelectors(['.profile-card-name', '.feed-identity-module__actor-meta'], liNoise);
          }

          if (liSlug || liName) {
            return {
              handle: liSlug || liName,
              displayName: liName || liSlug,
              profileUrl: liSlug ? `https://www.linkedin.com/in/${liSlug}/` : '',
              creatorUrl: isCreatorUrl(currentUrl) ? currentUrl : liCreatorDefault,
            };
          }
          break;
        }
        case 'instagram': {
          const igReserved = /^(explore|reels|direct|accounts|p|reel|tv|stories|create|home|notifications|search|settings|about|legal|privacy|terms|developer|developers|directory|lite|api|web|emails|session|challenge|oauth|audio|your_activity|saved|archive|nametag|download|press|blog|help|jobs|locations|threads)$/i;
          const m = /^\/([A-Za-z0-9._]{2,40})(?:\/|$)/.exec(path);
          if (m && !igReserved.test(m[1])) {
            const headerName = pickTextFromSelectors(['header h1', 'header h2', 'header section span'], /^(?:instagram|profile|edit\s*profile|follow|message)$/i);
            return {
              handle: `@${m[1]}`,
              displayName: headerName || m[1],
              profileUrl: `https://www.instagram.com/${m[1]}/`,
              creatorUrl: `https://www.instagram.com/${m[1]}/`,
            };
          }

          const isValidIgUser = (slug) =>
            typeof slug === 'string' &&
            /^[A-Za-z0-9._]{2,40}$/.test(slug) &&
            !igReserved.test(slug) &&
            !/^\.+$/.test(slug);

          const makeIgAccount = (slug, display) => ({
            handle: `@${slug}`,
            displayName: display && !isLikelyNoise(display) ? cleanText(display, 80) : slug,
            profileUrl: `https://www.instagram.com/${slug}/`,
            creatorUrl: `https://www.instagram.com/${slug}/`,
          });

          const parseIgAvatarAlt = (raw) => {
            const alt = cleanText(raw || '', 120);
            if (!alt) return '';
            const patterns = [
              /^([A-Za-z0-9._]{2,40})(?:'s\s+profile\s+picture|’s\s+profile\s+picture|的头像|的大頭貼|のプロフィール写真|님의\s*프로필\s*사진)/i,
              /^(?:photo\s+de\s+profil\s+de|foto\s+del\s+perfil\s+de|profilbild\s+von|foto\s+profil)\s+([A-Za-z0-9._]{2,40})/i,
            ];
            for (const re of patterns) {
              const am = re.exec(alt);
              if (am?.[1] && isValidIgUser(am[1])) return am[1];
            }
            return '';
          };

          // 1. Nav / sidebar / role="navigation" profile link across all roots
          for (const root of roots) {
            const navLinks = root.querySelectorAll(
              'nav a[href^="/"], aside a[href^="/"], [role="navigation"] a[href^="/"]'
            );
            for (const link of navLinks) {
              const href = link.getAttribute('href') || '';
              const lm = /^\/([A-Za-z0-9._]{2,40})\/?$/.exec(href);
              if (!lm || !isValidIgUser(lm[1])) continue;
              const img = link.querySelector('img');
              const hasProfileIcon = Boolean(
                link.querySelector('svg[aria-label*="profile" i], svg[aria-label*="个人"], svg[aria-label*="個人"], svg[aria-label*="プロフィール"], svg[aria-label*="프로필"]')
              );
              const lbl = cleanText(link.textContent || link.getAttribute('aria-label') || '', 40);
              if (
                img ||
                hasProfileIcon ||
                /^(profile|个人主页|个人资料|個人檔案|perfil|profil|プロフィール|프로필)$/i.test(lbl)
              ) {
                return makeIgAccount(lm[1]);
              }
            }
          }

          // 2. Left-rail profile link even when Instagram omits <nav> / <aside> / role="navigation"
          for (const root of roots) {
            for (const link of root.querySelectorAll('a[href^="/"]')) {
              if (link.closest?.('article, main, [role="dialog"], [role="list"], [role="menu"]')) continue;
              const href = link.getAttribute('href') || '';
              const lm = /^\/([A-Za-z0-9._]{2,40})\/?$/.exec(href);
              if (!lm || !isValidIgUser(lm[1])) continue;
              const img = link.querySelector?.('img');
              const lbl = cleanText(link.textContent || link.getAttribute('aria-label') || '', 40);
              const hasProfileLabel = /^(profile|个人主页|个人资料|個人檔案|perfil|profil|プロフィール|프로필)$/i.test(lbl);
              const hasProfileIcon = Boolean(
                link.querySelector?.('svg[aria-label*="profile" i], svg[aria-label*="个人"], svg[aria-label*="個人"]')
              );
              const altHandle = img ? parseIgAvatarAlt(img.getAttribute?.('alt')) : '';
              if (hasProfileLabel || hasProfileIcon || (altHandle && altHandle.toLowerCase() === lm[1].toLowerCase())) {
                return makeIgAccount(lm[1]);
              }
              if (img) {
                const rect = link.getBoundingClientRect ? link.getBoundingClientRect() : null;
                if (rect && rect.left >= 0 && rect.left < 320 && rect.width > 0 && rect.height > 0) {
                  return makeIgAccount(lm[1]);
                }
              }
            }
          }

          // 3. Desktop home right-rail "Switch" account card (strictly the logged-in user)
          for (const root of roots) {
            for (const btn of root.querySelectorAll('button, div[role="button"]')) {
              if (btn.closest?.('article, [role="dialog"], [role="menu"]')) continue;
              const bt = cleanText(btn.textContent || '', 24);
              if (!/^(?:switch|切换|切換|cambiar|basculer|wechseln|切替|アカウントを切り替える|전환)$/i.test(bt)) continue;
              let box = btn.parentElement;
              for (let depth = 0; depth < 4 && box; depth += 1, box = box.parentElement) {
                if (box.querySelector?.('article')) break;
                const links = box.querySelectorAll?.('a[href^="/"]') || [];
                for (const a of links) {
                  const lm = /^\/([A-Za-z0-9._]{2,40})\/?$/.exec(a.getAttribute?.('href') || '');
                  if (!lm || !isValidIgUser(lm[1])) continue;
                  const altHandle = parseIgAvatarAlt(box.querySelector?.('img[alt]')?.getAttribute?.('alt'));
                  const dispCand = altHandle || lm[1];
                  return makeIgAccount(lm[1], dispCand);
                }
              }
            }
          }

          // 4. Nav/header/outside-main avatar img alt text (excludes home feed/story tray avatars)
          for (const root of roots) {
            for (const img of root.querySelectorAll('img[alt]')) {
              if (img.closest?.('article, main, [role="list"], [role="listbox"], [role="dialog"], [role="menu"]')) continue;
              const handle = parseIgAvatarAlt(img.getAttribute('alt'));
              if (handle) return makeIgAccount(handle);
            }
          }

          // 5. Embedded JSON scripts — allow large Instagram relay scripts (no 600KB/1.5MB cap)
          let igAppId = '936619743392459';
          for (const root of roots) {
            let scripts = [];
            try {
              scripts = root.querySelectorAll('script[type="application/json"], script:not([src])');
            } catch {
              continue;
            }
            for (const s of scripts) {
              const raw = s.textContent || '';
              if (!raw || raw.length > 4000000) continue;
              if (igAppId === '936619743392459' && raw.includes('appId')) {
                const am = /"(?:X-IG-App-ID|appId)"\s*:\s*"(\d{10,20})"/.exec(raw);
                if (am?.[1]) igAppId = am[1];
              }
              if (
                !raw.includes('PolarisViewer') &&
                !raw.includes('"viewer"') &&
                !raw.includes('CurrentUserInitialData') &&
                !raw.includes('USER_ID')
              ) {
                continue;
              }
              // Match PolarisViewer even with nested objects between keys
              const pm = /"PolarisViewer"[\s\S]{0,160}"username"\s*:\s*"([A-Za-z0-9._]{2,40})"/.exec(raw);
              if (pm?.[1] && isValidIgUser(pm[1])) {
                const nm = /"PolarisViewer"[\s\S]{0,360}"full_name"\s*:\s*"([^"]{0,80})"/.exec(raw);
                return makeIgAccount(pm[1], nm?.[1] ? decodeJsonStr(nm[1]) : pm[1]);
              }
              const vm = /"viewer"\s*:\s*\{[\s\S]{0,800}"username"\s*:\s*"([A-Za-z0-9._]{2,40})"/.exec(raw);
              if (vm?.[1] && isValidIgUser(vm[1])) {
                const nm = /"viewer"\s*:\s*\{[\s\S]{0,800}"full_name"\s*:\s*"([^"]{0,80})"/.exec(raw);
                return makeIgAccount(vm[1], nm?.[1] ? decodeJsonStr(nm[1]) : vm[1]);
              }
              const cu = /"CurrentUserInitialData"[\s\S]{0,400}"(?:USERNAME|SHORT_NAME|NAME)"\s*:\s*"([^"]{1,80})"/.exec(raw);
              if (cu?.[1]) {
                const um = /"CurrentUserInitialData"[\s\S]{0,400}"USERNAME"\s*:\s*"([A-Za-z0-9._]{2,40})"/.exec(raw);
                const slug = um?.[1];
                if (slug && isValidIgUser(slug)) {
                  return makeIgAccount(slug, decodeJsonStr(cu[1]));
                }
              }
            }
          }

          // 6. Same-origin logged-in Instagram APIs (read-only, zero cookies read)
          const igHeaders = {
            'X-IG-App-ID': igAppId,
            'X-Requested-With': 'XMLHttpRequest',
            Accept: 'application/json',
          };
          const igFormData = await fetchJsonSafe('/api/v1/accounts/edit/web_form_data/', {
            credentials: 'same-origin',
            headers: igHeaders,
          });
          const igApiUsername = String(igFormData?.form_data?.username || '').trim();
          if (isValidIgUser(igApiUsername)) {
            return makeIgAccount(igApiUsername, igFormData?.form_data?.first_name || igApiUsername);
          }
          const igCurrentUser = await fetchJsonSafe('/api/v1/accounts/current_user/?edit=true', {
            credentials: 'same-origin',
            headers: igHeaders,
          });
          const igCurrSlug = String(igCurrentUser?.user?.username || '').trim();
          if (isValidIgUser(igCurrSlug)) {
            return makeIgAccount(igCurrSlug, igCurrentUser?.user?.full_name || igCurrSlug);
          }
          break;
        }
        case 'tiktok': {
          const ttReject =
            /^(?:tiktok|tiktok\s*studio|creator\s*(?:center|portal|academy)|back\s*to\s*tiktok|for\s*you|following|explore|live|friends|manage\s*posts?|inspirations?|posts?|content|comments?|analytics|返回\s*tiktok|tiktok\s*创作者中心|创作者中心)$/i;
          const isInTikTokContentList = (el) =>
            Boolean(
              el?.closest?.(
                'table, tbody, thead, tr, td, [role="table"], [role="row"], [role="grid"], [data-tt*="content" i], [data-tt*="post" i], [class*="post-list" i], [class*="video-list" i], [class*="content-table" i], [class*="content-list" i], [class*="Table" i]'
              )
            );
          const m = /^\/@([A-Za-z0-9._]{2,40})(?:\/|$)/.exec(path);
          if (m) {
            const nameCand = pickTextFromSelectors(
              ['[data-e2e="user-subtitle"]', '[data-e2e="user-title"]', 'h1', 'h2'],
              ttReject
            );
            return {
              handle: `@${m[1]}`,
              displayName: nameCand || `@${m[1]}`,
              profileUrl: `https://www.tiktok.com/@${m[1]}`,
              creatorUrl: isCreatorUrl(currentUrl) ? currentUrl : 'https://www.tiktok.com/tiktokstudio/content',
            };
          }

          let handleSlug = '';
          let displayName = '';

          // 1. Safe rehydration JSON strictly from logged-in app-context user object
          const uni = parseJsonScript('__UNIVERSAL_DATA_FOR_REHYDRATION__');
          const appUser = uni?.__DEFAULT_SCOPE__?.['webapp.app-context']?.user;
          if (appUser && typeof appUser === 'object') {
            if (typeof appUser.uniqueId === 'string' && appUser.uniqueId.trim()) {
              handleSlug = appUser.uniqueId.trim().replace(/^@+/, '');
            }
            const nn = appUser.nickName || appUser.nickname;
            if (typeof nn === 'string' && !isLikelyNoise(nn, ttReject)) {
              displayName = cleanText(nn, 80);
            }
          }

          if (!handleSlug) {
            const sigi = parseJsonScript('SIGI_STATE');
            const sigiUser = sigi?.AppContext?.appContext?.user;
            if (sigiUser && typeof sigiUser === 'object') {
              if (typeof sigiUser.uniqueId === 'string' && sigiUser.uniqueId.trim()) {
                handleSlug = sigiUser.uniqueId.trim().replace(/^@+/, '');
              }
              const nn = sigiUser.nickName || sigiUser.nickname;
              if (!displayName && typeof nn === 'string' && !isLikelyNoise(nn, ttReject)) {
                displayName = cleanText(nn, 80);
              }
            }
          }

          // 2. Nav/header/sidebar profile links first (NEVER read displayName from /video/ or /photo/ links!)
          const profileLinkSels = [
            'header a[href*="/@"]',
            'nav a[href*="/@"]',
            'aside a[href*="/@"]',
            '[class*="header" i] a[href*="/@"]',
            '[class*="sidebar" i] a[href*="/@"]',
            '[class*="nav" i] a[href*="/@"]',
            '[data-e2e="nav-profile"]',
            '[data-e2e="profile-icon"] a[href*="/@"]',
          ];
          if (!handleSlug) {
            for (const sel of profileLinkSels) {
              for (const root of roots) {
                let els = [];
                try {
                  els = root.querySelectorAll(sel);
                } catch {
                  continue;
                }
                for (const el of els) {
                  if (isInTikTokContentList(el)) continue;
                  const href = el.getAttribute?.('href') || '';
                  const isMediaPostLink = /\/(?:video|photo)\/\d+/i.test(href);
                  const hm = /\/@([A-Za-z0-9._]{2,40})(?:\/|$|\?)/.exec(href);
                  if (!hm?.[1]) continue;
                  handleSlug = hm[1];
                  if (!isMediaPostLink && !displayName) {
                    const txt = pickFirstLineValidName(el.innerText || el.textContent, ttReject);
                    if (txt && txt.length <= 40) displayName = txt.replace(/^@/, '');
                  }
                  break;
                }
                if (handleSlug) break;
              }
              if (handleSlug) break;
            }
          }

          // Extract ONLY handleSlug (never displayName!) from video/photo links in content table
          if (!handleSlug) {
            for (const root of roots) {
              for (const el of root.querySelectorAll('a[href*="/@"]')) {
                const href = el.getAttribute?.('href') || '';
                const hm = /\/@([A-Za-z0-9._]{2,40})(?:\/|$|\?)/.exec(href);
                if (hm?.[1]) {
                  handleSlug = hm[1];
                  const isMediaPostLink = /\/(?:video|photo)\/\d+/i.test(href);
                  if (!isMediaPostLink && !isInTikTokContentList(el) && !displayName) {
                    const txt = pickFirstLineValidName(el.innerText || el.textContent, ttReject);
                    if (txt && txt.length <= 40) displayName = txt.replace(/^@/, '');
                  }
                  break;
                }
              }
              if (handleSlug) break;
            }
          }

          // 3. Check [data-e2e="profile-icon"] attributes / nested img alt / sibling text
          if (!displayName) {
            for (const root of roots) {
              for (const icon of root.querySelectorAll('[data-e2e="profile-icon"], [data-e2e="nav-profile"]')) {
                if (isInTikTokContentList(icon)) continue;
                const img = icon.querySelector?.('img[alt]');
                const alt = stripAvatarLabel(
                  img?.getAttribute('alt') || icon.getAttribute('aria-label') || icon.getAttribute('title') || ''
                );
                if (alt && !isLikelyNoise(alt, ttReject)) {
                  displayName = alt;
                  break;
                }
                const txt = pickFirstLineValidName(icon.innerText || icon.textContent, ttReject);
                if (txt && txt.length <= 40) {
                  displayName = txt;
                  break;
                }
              }
              if (displayName) break;
            }
          }

          // 4. Studio header selectors — strictly exclude content tables/lists so video titles are never chosen
          if (!displayName) {
            const ttSelectors = [
              '[data-e2e="user-subtitle"]',
              '[class*="HeaderUser" i] [class*="name" i]',
              '[class*="UserName" i]',
              '[class*="user-name" i]',
              '[class*="nickname" i]',
              '[class*="uniqueId" i]',
              '[class*="unique-id" i]',
              '[class*="account-name" i]',
              '[class*="profile-name" i]',
            ];
            for (const sel of ttSelectors) {
              for (const root of roots) {
                let els = [];
                try {
                  els = root.querySelectorAll(sel);
                } catch {
                  continue;
                }
                for (const el of els) {
                  if (isHiddenEl(el) || isExcludedAccountContainer(el) || isInTikTokContentList(el)) continue;
                  if ((el.children?.length || 0) >= 2) continue;
                  const cand = pickFirstLineValidName(el.innerText || el.textContent, ttReject);
                  if (cand && cand.length <= 40) {
                    displayName = cand;
                    break;
                  }
                }
                if (displayName) break;
              }
              if (displayName) break;
            }
          }

          // 5. Inline script fallback anchored on app-context / user objects
          if (!handleSlug || !displayName) {
            const scripts = getInlineScripts();
            if (!handleSlug) {
              handleSlug = extractJsonFieldNearAnchor(
                scripts,
                /"(?:app-context|userInfo|currentUser|loggedInUser)"\s*:/g,
                /"uniqueId"\s*:\s*"([A-Za-z0-9._]{2,40})"/
              );
            }
            if (!displayName) {
              const jn = extractJsonFieldNearAnchor(
                scripts,
                /"(?:app-context|userInfo|currentUser|loggedInUser)"\s*:/g,
                /"nick[Nn]ame"\s*:\s*"([^"]{1,80})"/
              );
              if (jn && !isLikelyNoise(jn, ttReject)) displayName = cleanText(jn, 80);
            }
            // If we have handleSlug, check exact uniqueId->nickname mapping in JSON scripts
            if (handleSlug && !displayName) {
              const esc = handleSlug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
              const mapRe = new RegExp(`"uniqueId"\\s*:\\s*"${esc}"[\\s\\S]{0,200}"nick[Nn]ame"\\s*:\\s*"([^"]{1,80})"`);
              for (const txt of scripts) {
                const mm = mapRe.exec(txt);
                if (mm?.[1]) {
                  const val = decodeJsonStr(mm[1]);
                  if (val && !isLikelyNoise(val, ttReject)) {
                    displayName = cleanText(val, 80);
                    break;
                  }
                }
              }
            }
          }

          if (!handleSlug && displayName && /^@[A-Za-z0-9._]{2,40}$/.test(displayName)) {
            handleSlug = displayName.slice(1);
          }

          if (handleSlug || displayName) {
            const cleanHandle = handleSlug ? `@${handleSlug}` : displayName.startsWith('@') ? displayName : `@${displayName}`;
            const safeProfile = handleSlug ? `https://www.tiktok.com/@${handleSlug}` : '';
            return {
              handle: cleanHandle,
              displayName: (displayName || handleSlug || cleanHandle).replace(/^@/, ''),
              profileUrl: safeProfile,
              creatorUrl: 'https://www.tiktok.com/tiktokstudio/content',
            };
          }
          break;
        }
        case 'reddit': {
          const m = /^\/(?:user|u)\/([A-Za-z0-9_-]{2,40})(?:\/|$)/i.exec(path);
          if (m && m[1].toLowerCase() !== 'me') {
            return {
              handle: `u/${m[1]}`,
              displayName: `u/${m[1]}`,
              profileUrl: `https://www.reddit.com/user/${m[1]}`,
              creatorUrl: `https://www.reddit.com/user/${m[1]}/submitted/`,
            };
          }
          const userLink = document.querySelector('a[href*="/user/"], span.user a');
          const userHref = userLink?.getAttribute('href') || '';
          const um = /\/user\/([A-Za-z0-9_-]{2,40})/i.exec(userHref);
          if (um && um[1].toLowerCase() !== 'me') {
            return {
              handle: `u/${um[1]}`,
              displayName: `u/${um[1]}`,
              profileUrl: `https://www.reddit.com/user/${um[1]}`,
              creatorUrl: `https://www.reddit.com/user/${um[1]}/submitted/`,
            };
          }
          break;
        }
        case 'xiaohongshu': {
          const xhsReject =
            /^(?:小红书|小红书创作服务平台|小红书创作平台|创作服务平台|rednote|xhs|creator\s*center|note\s*manager|publish\s*note|全部笔记|粉丝数据|灵感中心|创作者学院|活动中心|品牌合作|蒲公英|薯条|直播管理|店铺管理|商品管理|专业号|开通专业号|个人认证|实名认证|千帆|小清单)$/i;
          const isRednote = /rednote\.com$/i.test(window.location.hostname);
          const xhsWebOrigin = isRednote ? 'https://www.rednote.com' : 'https://www.xiaohongshu.com';
          const xhsCreatorOrigin = isRednote ? 'https://creator.rednote.com' : 'https://creator.xiaohongshu.com';

          let userId = '';
          const pathUid = /^\/user\/profile\/([a-f0-9]{12,32}|[A-Za-z0-9_-]{6,40})(?:\/|$)/i.exec(path);
          if (pathUid?.[1]) userId = pathUid[1];

          if (!userId) {
            for (const sel of [
              'header a[href*="/user/profile/"]',
              'nav a[href*="/user/profile/"]',
              'aside a[href*="/user/profile/"]',
              '[class*="user" i] a[href*="/user/profile/"]',
              '[class*="account" i] a[href*="/user/profile/"]',
              'a[href*="/user/profile/"]',
            ]) {
              for (const root of roots) {
                const links = root.querySelectorAll(sel);
                for (const a of links) {
                  const lm = /\/user\/profile\/([a-f0-9]{12,32}|[A-Za-z0-9_-]{6,40})/i.exec(a.getAttribute('href') || '');
                  if (lm?.[1]) {
                    userId = lm[1];
                    break;
                  }
                }
                if (userId) break;
              }
              if (userId) break;
            }
          }

          const labeledRedId = extractLabeledId(
            /(?:小红书号|小红书账号|rednote\s*id|xhs\s*id)\s*[：:]\s*([A-Za-z0-9._-]{2,40})/i
          );
          let redId = labeledRedId?.id || '';
          let name = labeledRedId ? extractNameNearElement(labeledRedId.el, xhsReject, redId) : '';

          if (!name) {
            name = pickTextFromSelectors(
              [
                '.user-name',
                '.user_name',
                '.nick-name',
                '.nickname',
                '.account-name',
                '.name-box .name',
                '.name-box',
                '.info-part .user-name',
                '.user-info .name',
                '.base-info .name',
                '.personal .name',
                '.account-wrapper .name',
                '.header-right [class*="name" i]',
                '[class*="account-name" i]',
                '[class*="accountName"]',
                '[class*="user-name" i]',
                '[class*="userName"]',
                '[class*="nick-name" i]',
                '[class*="nickname" i]',
                '[class*="name-box" i]',
                '[class*="user-info" i] [class*="name" i]',
                '[class*="userInfo"] [class*="name" i]',
                '[class*="account-info" i] [class*="name" i]',
                '[class*="personal" i] [class*="name" i]',
                '[class*="header" i] [class*="name" i]',
              ],
              xhsReject
            );
          }

          if (!name) {
            name = extractNameNearHeaderAvatar(/xhscdn|d-avatar|avatar|head|personal|user/i, xhsReject);
          }

          if (!name) {
            name = extractNameFromStatsCard(xhsReject);
          }

          if (!name || !redId || !userId) {
            const scripts = getInlineScripts();
            const anchorRe = /"(?:userInfo|personalInfo|loginUser|userPageData|basicInfo)"\s*:/g;
            if (!name) {
              const jn = extractJsonFieldNearAnchor(scripts, anchorRe, /"(?:nickname|userName)"\s*:\s*"([^"]{1,80})"/);
              if (jn && !isLikelyNoise(jn, xhsReject)) name = cleanText(jn, 80);
            }
            if (!redId) {
              redId = extractJsonFieldNearAnchor(scripts, anchorRe, /"redId"\s*:\s*"([A-Za-z0-9._-]{2,40})"/);
            }
            if (!userId) {
              userId = extractJsonFieldNearAnchor(scripts, anchorRe, /"userId"\s*:\s*"([a-f0-9]{12,32})"/);
            }
          }

          if (name || redId || userId) {
            return {
              handle: redId || name || `xhs_${userId.slice(0, 12)}`,
              displayName: name || redId || `小红书 ${userId.slice(0, 8)}`,
              profileUrl: userId ? `${xhsWebOrigin}/user/profile/${userId}` : '',
              creatorUrl: `${xhsCreatorOrigin}/new/note-manager`,
            };
          }
          break;
        }
        case 'douyin': {
          const dyReject =
            /^(?:抖音|抖音创作者中心|抖音创作服务平台|抖音创作小助手|抖音小助手|创作小助手|创作者中心|创作服务平台|douyin|douyin\s*creator|巨量星图|抖\+|直播伴侣|主播中心|服务市场|功能实验室|粉丝画像|热点宝|随心推|小店|抖音电商|创作灵感|活动广场|任务中心|全部作品|管理作品|查看数据|数据总览|账号诊断|消息通知|系统通知|官方通知|违规提醒|账号状态)$/i;

          // 0. Same-origin creator API (read-only, zero cookies read)
          for (const apiPath of ['/web/api/media/user/info/', '/janus/douyin/creator/pc/user/info']) {
            const dyData = await fetchJsonSafe(apiPath, { credentials: 'same-origin' });
            const u = dyData?.user || dyData?.data?.user || dyData?.user_info || (dyData?.data?.nickname ? dyData.data : null);
            if (u && typeof u === 'object') {
              const apiName = cleanText(u.nickname || u.nick_name || '', 80);
              const apiId = cleanText(u.unique_id || u.short_id || '', 40);
              const apiSec = cleanText(u.sec_uid || u.sec_user_id || '', 120);
              const validName = apiName && !isLikelyNoise(apiName, dyReject) ? apiName : '';
              if (validName || apiId || apiSec) {
                return {
                  handle: apiId || validName || `dy_${apiSec.slice(0, 12)}`,
                  displayName: validName || apiId || 'Douyin Creator',
                  profileUrl: apiSec ? `https://www.douyin.com/user/${apiSec}` : '',
                  creatorUrl: 'https://creator.douyin.com/creator-micro/content/manage',
                };
              }
            }
          }

          let secUid = '';
          for (const sel of [
            'header a[href*="douyin.com/user/"]',
            'nav a[href*="douyin.com/user/"]',
            'aside a[href*="douyin.com/user/"]',
            '[class*="user" i] a[href*="douyin.com/user/"]',
            'a[href*="douyin.com/user/"]',
          ]) {
            for (const root of roots) {
              for (const a of root.querySelectorAll(sel)) {
                const lm = /douyin\.com\/user\/([A-Za-z0-9_-]{8,120})/.exec(a.getAttribute('href') || '');
                if (lm?.[1] && lm[1].toLowerCase() !== 'self') {
                  secUid = lm[1];
                  break;
                }
              }
              if (secUid) break;
            }
            if (secUid) break;
          }

          const labeledDyId = extractLabeledId(
            /(?:抖音号|douyin\s*id)\s*[：:]\s*([A-Za-z0-9._-]{2,40})/i
          );
          let douyinId = labeledDyId?.id || '';
          let name = labeledDyId ? extractNameNearElement(labeledDyId.el, dyReject, douyinId) : '';

          if (!name) {
            name = pickTextFromSelectors(
              [
                '[data-e2e="header-user"]',
                '[class*="header-user" i]',
                '[class*="name-_"]',
                '[class*="container-name" i]',
                '.user-name',
                '.user_name',
                '.nick-name',
                '.nickname',
                '.account-name',
                '.avatar-name',
                '[class*="user-name" i]',
                '[class*="userName"]',
                '[class*="nick-name" i]',
                '[class*="nickname" i]',
                '[class*="account-name" i]',
                '[class*="accountName"]',
                '[class*="avatar-name" i]',
                '[class*="author-name" i]',
                '[class*="user-info" i] [class*="name" i]',
                '[class*="userInfo"] [class*="name" i]',
                '[class*="header" i] [class*="name" i]',
              ],
              dyReject
            );
          }

          // Check sibling text next to Semi UI avatar strictly inside header/sidebar/profile card (never notifications/messages)
          if (!name) {
            for (const root of roots) {
              for (const av of root.querySelectorAll('[class*="semi-avatar"]')) {
                if (isHiddenEl(av) || isExcludedAccountContainer(av)) continue;
                if (av.closest?.('table, [role="dialog"], [role="list"], [class*="chat" i], [class*="im-" i], [class*="card-list" i], [class*="content-list" i], [class*="item-list" i]')) {
                  continue;
                }
                if (!av.closest?.('header, nav, aside, [role="banner"], [class*="header" i], [class*="topbar" i], [class*="sidebar" i], [class*="user-info" i], [class*="userInfo"], [class*="profile" i], [class*="account" i]')) {
                  continue;
                }
                const p = av.parentElement;
                if (!p) continue;
                if (cleanText(p.textContent, 180).length > 100) continue;
                const cand = pickFirstLineValidName(p.innerText || p.textContent, dyReject);
                if (cand) {
                  name = cand;
                  break;
                }
              }
              if (name) break;
            }
          }

          if (!name) {
            name = extractNameNearHeaderAvatar(/douyinpic|bytedance|byteimg|semi-avatar|avatar|head|creator|user/i, dyReject);
          }

          if (!name) {
            name = extractNameFromStatsCard(dyReject);
          }

          if (!name || !douyinId || !secUid) {
            const scripts = getInlineScripts();
            const anchorRe = /"(?:userInfo|loginUser|user_info|creatorInfo|mediaUser|userData|account)"\s*:/g;
            if (!name) {
              const jn = extractJsonFieldNearAnchor(scripts, anchorRe, /"nickname"\s*:\s*"([^"]{1,80})"/);
              if (jn && !isLikelyNoise(jn, dyReject)) name = cleanText(jn, 80);
            }
            if (!douyinId) {
              douyinId =
                extractJsonFieldNearAnchor(scripts, anchorRe, /"unique_id"\s*:\s*"([A-Za-z0-9._-]{2,40})"/) ||
                extractJsonFieldNearAnchor(scripts, anchorRe, /"short_id"\s*:\s*"([A-Za-z0-9._-]{2,40})"/);
            }
            if (!secUid) {
              secUid = extractJsonFieldNearAnchor(scripts, anchorRe, /"sec_uid"\s*:\s*"([A-Za-z0-9_-]{8,120})"/);
            }
          }

          if (name || douyinId || secUid) {
            return {
              handle: douyinId || name || `dy_${secUid.slice(0, 12)}`,
              displayName: name || douyinId || 'Douyin Creator',
              profileUrl: secUid ? `https://www.douyin.com/user/${secUid}` : '',
              creatorUrl: 'https://creator.douyin.com/creator-micro/content/manage',
            };
          }
          break;
        }
        case 'bilibili': {
          const biliReject =
            /^(?:哔哩哔哩|bilibili|b站|b站创作中心|哔哩哔哩创作中心|b站小助手|哔哩哔哩小助手|创作中心|创作服务平台|互动视频|视频管理|视频字幕管理|字幕管理|图文管理|专栏管理|音频管理|贴纸管理|必火推广|申诉管理|投稿管理|创作激励|花火平台|必剪|工房|小黑屋|创作权益|数据总览|内容分析|粉丝分析|热门活动|创作周报|任务中心|立即投稿|去投稿|上传视频|全部稿件|已发布|进行中|未通过|编辑资料|账号安全|消息中心|主站|番剧|直播|游戏中心|会员购|漫画|赛事|下载客户端|bili|硬核会员|年度大会员|月度大会员|百年大会员)$/i;

          // 0. Authoritative read-only Bilibili nav API (zero cookies read)
          const biliNav = await fetchJsonSafe('https://api.bilibili.com/x/web-interface/nav', {
            credentials: 'include',
          });
          if (biliNav?.code === 0 && biliNav?.data?.isLogin && (biliNav.data.uname || biliNav.data.mid)) {
            const apiUname = cleanText(biliNav.data.uname || '', 80);
            const apiMid = String(biliNav.data.mid || '').trim();
            return {
              handle: apiUname || `uid_${apiMid}`,
              displayName: apiUname || `B站 ${apiMid}`,
              profileUrl: apiMid ? `https://space.bilibili.com/${apiMid}` : '',
              creatorUrl: 'https://member.bilibili.com/platform/upload-manager/article',
            };
          }

          let uid = '';
          let name = '';
          let spaceLinkEl = null;

          // 1. Prefer space.bilibili.com/<uid> links inside header/nav/sidebar/user containers
          const spaceSelectors = [
            'header a[href*="space.bilibili.com/"]',
            'nav a[href*="space.bilibili.com/"]',
            'aside a[href*="space.bilibili.com/"]',
            '[class*="header" i] a[href*="space.bilibili.com/"]',
            '[class*="cc-nav" i] a[href*="space.bilibili.com/"]',
            '[class*="nav" i] a[href*="space.bilibili.com/"]',
            '[class*="user" i] a[href*="space.bilibili.com/"]',
            'a[href*="space.bilibili.com/"]',
          ];
          for (const sel of spaceSelectors) {
            for (const root of roots) {
              for (const a of root.querySelectorAll(sel)) {
                const href = a.getAttribute('href') || a.getAttribute('data-href') || '';
                const lm = /space\.bilibili\.com\/(\d{2,16})/.exec(href);
                if (!lm?.[1]) continue;
                uid = lm[1];
                spaceLinkEl = a;
                if (!name) {
                  const linkText = pickFirstLineValidName(a.innerText || a.textContent, biliReject);
                  const imgAlt = stripAvatarLabel(
                    a.querySelector?.('img')?.getAttribute('alt') ||
                    a.getAttribute('title') ||
                    a.getAttribute('aria-label') ||
                    ''
                  );
                  if (linkText) name = linkText;
                  else if (imgAlt && !isLikelyNoise(imgAlt, biliReject)) name = imgAlt;
                }
                break;
              }
              if (uid) break;
            }
            if (uid) break;
          }

          if (!name && spaceLinkEl) {
            name = extractNameNearElement(spaceLinkEl, biliReject, uid);
          }

          if (!uid) {
            const labeledUid = extractLabeledId(/(?:UID|Mid)\s*[：:]\s*(\d{3,16})/i);
            if (labeledUid?.id) {
              uid = labeledUid.id;
              if (!name) name = extractNameNearElement(labeledUid.el, biliReject, uid);
            }
          }

          if (!name) {
            name = pickTextFromSelectors(
              [
                '.header-user-name',
                '.cc-nav-wrp .name',
                '.bcc-header [class*="name" i]',
                '.header-entry-mini [class*="name" i]',
                '.home-head .name',
                '.creator-info .name',
                '.user-info .name',
                '.user-name',
                '.user_name',
                '.nick-name',
                '.nickname',
                '.uname',
                '[class*="header-user" i]',
                '[class*="user-name" i]',
                '[class*="userName"]',
                '[class*="nick-name" i]',
                '[class*="nickname" i]',
                '[class*="uname" i]',
                '[class*="home-head" i] [class*="name" i]',
                '[class*="user-info" i] [class*="name" i]',
                '[class*="header" i] [class*="name" i]',
              ],
              biliReject
            );
          }

          if (!name) {
            name = extractNameNearHeaderAvatar(/hdslb\.com\/bfs\/face|bili-avatar|mini-avatar|header-avatar|avatar|face/i, biliReject);
          }

          if (!name) {
            name = extractNameFromStatsCard(biliReject);
          }

          if (!name || !uid) {
            const scripts = getInlineScripts();
            const anchorRe = /"(?:isLogin|userInfo|loginUser|member|account|nav|profile)"\s*:/g;
            if (!name) {
              const jn =
                extractJsonFieldNearAnchor(scripts, anchorRe, /"uname"\s*:\s*"([^"]{1,80})"/) ||
                extractJsonFieldNearAnchor(scripts, anchorRe, /"nickname"\s*:\s*"([^"]{1,80})"/);
              if (jn && !isLikelyNoise(jn, biliReject)) name = cleanText(jn, 80);
            }
            if (!uid) {
              uid = extractJsonFieldNearAnchor(scripts, anchorRe, /"mid"\s*:\s*(\d{3,16})/);
            }
          }

          if (name || uid) {
            return {
              handle: name || `uid_${uid}`,
              displayName: name || `B站 ${uid}`,
              profileUrl: uid ? `https://space.bilibili.com/${uid}` : '',
              creatorUrl: 'https://member.bilibili.com/platform/upload-manager/article',
            };
          }
          break;
        }
        case 'wechat_mp': {
          const name = pickTextFromSelectors(
            [
              '.weui-desktop-account__nickname',
              '.weui-desktop-account__name',
              '.account_info .nickname',
              '[class*="account__nickname"]',
              '[class*="nickname"]',
            ],
            /^(?:微信公众平台|公众号|服务号|订阅号)$/i
          );
          if (name) {
            return {
              handle: name,
              displayName: name,
              profileUrl: 'https://mp.weixin.qq.com/',
              creatorUrl: 'https://mp.weixin.qq.com/',
            };
          }
          break;
        }
        case 'facebook': {
          const fbReject =
            /^(?:facebook|meta|notifications?|new\s+notifications?|unread\s+notifications?|chats?|messages?|messenger|menu|home|friends|watch|video|videos|marketplace|groups?|gaming|saved|memories|events?|pages?|ads\s*manager|meta\s*business\s*suite|settings|bookmarks?|feeds?|shortcuts?|stories|create(?:\s+post)?|search|reels?|results?|professional\s+dashboard|edit\s+profile|your\s+profile|account|log\s*in|sign\s*in|通知|聊天|消息|菜单|首页|好友|小组|动态|主页|搜索|新建帖子|创建帖子|账号)$/i;
          const fbReserved = /^(me|home|watch|marketplace|groups|gaming|profile\.php|friends|notifications|messages|bookmarks|memories|saved|events|pages|reels|stories|search|settings|help|ads|business|photo|photos|videos|share|sharer|permalink\.php)$/i;

          let fbName = '';
          let fbUserId = '';

          // 1. Prefer visible profile name h1 strictly inside [role="main"] (never banner/Notifications popover)
          for (const root of roots) {
            const mainH1s = root.querySelectorAll('[role="main"] h1, [data-pagelet^="Profile"] h1');
            for (const h1 of mainH1s) {
              if (isHiddenEl(h1) || isExcludedAccountContainer(h1)) continue;
              if (h1.closest?.('[role="banner"], [role="navigation"], [role="dialog"], [aria-label*="Notification" i], [data-pagelet*="Notification"], [data-pagelet*="Header"]')) {
                continue;
              }
              const cand = pickFirstLineValidName(h1.innerText || h1.textContent, fbReject);
              if (cand) {
                fbName = cand;
                break;
              }
            }
            if (fbName) break;
          }

          // 2. Authoritative CurrentUserInitialData embedded in Facebook HTML/scripts (zero cookies read)
          for (const root of roots) {
            let scripts = [];
            try {
              scripts = root.querySelectorAll('script[type="application/json"], script:not([src])');
            } catch {
              continue;
            }
            for (const s of scripts) {
              const raw = s.textContent || '';
              if (!raw || raw.length > 4000000 || !raw.includes('CurrentUserInitialData')) continue;
              const nm = /"CurrentUserInitialData"[\s\S]{0,400}"NAME"\s*:\s*"([^"]{1,80})"/.exec(raw);
              const sm = /"CurrentUserInitialData"[\s\S]{0,400}"SHORT_NAME"\s*:\s*"([^"]{1,80})"/.exec(raw);
              const um = /"CurrentUserInitialData"[\s\S]{0,400}"(?:ACCOUNT_ID|USER_ID)"\s*:\s*"(\d{5,20})"/.exec(raw);
              if (um?.[1] && !fbUserId) fbUserId = um[1];
              if (!fbName && (nm?.[1] || sm?.[1])) {
                const decoded = cleanText(decodeJsonStr(nm?.[1] || sm?.[1] || ''), 80);
                if (decoded && !isLikelyNoise(decoded, fbReject)) fbName = decoded;
              }
              if (fbName && fbUserId) break;
            }
            if (fbName && fbUserId) break;
          }

          // 3. Fallback: profile link in top-level navigation / left rail pointing to own profile
          if (!fbName) {
            for (const root of roots) {
              for (const a of root.querySelectorAll('a[href="/me/"], a[href="https://www.facebook.com/me/"], a[href^="/profile.php?id="]')) {
                if (isHiddenEl(a) || isExcludedAccountContainer(a)) continue;
                const cand = pickFirstLineValidName(a.innerText || a.textContent, fbReject);
                if (cand) {
                  fbName = cand;
                  const idm = /[?&]id=(\d{5,20})/.exec(a.getAttribute?.('href') || '');
                  if (!fbUserId && idm?.[1]) fbUserId = idm[1];
                  break;
                }
              }
              if (fbName) break;
            }
          }

          if (fbName || fbUserId) {
            const pathSlug = /^\/([A-Za-z0-9.]{3,50})(?:\/|$)/.exec(path);
            const isCleanSlug = pathSlug && !fbReserved.test(pathSlug[1]);
            const idParam = new URLSearchParams(window.location.search).get('id') || fbUserId;
            const handle = isCleanSlug ? `@${pathSlug[1]}` : idParam ? `id:${idParam}` : fbName;
            return {
              handle,
              displayName: fbName || handle,
              profileUrl: isCleanSlug
                ? `https://www.facebook.com/${pathSlug[1]}`
                : idParam
                  ? `https://www.facebook.com/profile.php?id=${idParam}`
                  : 'https://www.facebook.com/me',
              creatorUrl: 'https://www.facebook.com/me',
            };
          }
          break;
        }
      }
    } catch {
      // ignore detection errors
    }
    return null;
  }

  function extractTitleExcerpt(rawText, fallbackTitle) {
    const full = cleanPreviewText(rawText, 1200);
    if (!full) return { title: fallbackTitle, excerpt: '' };
    const singleLine = full.replace(/\s+/g, ' ').trim();
    return {
      title: singleLine.slice(0, 90),
      excerpt: full.slice(0, 1200),
    };
  }

  function dedupeItems(items) {
    const map = new Map();
    for (const item of items) {
      if (!item || !item.externalKey) continue;
      const existing = map.get(item.externalKey);
      if (!existing) {
        map.set(item.externalKey, item);
      } else {
        // Keep whichever version has richer metrics, date, or text
        const scoreOld =
          (existing.metrics?.views || 0) +
          (existing.metrics?.likes || 0) +
          (existing.metrics?.comments || 0) +
          (existing.thumbnailUrl ? 10 : 0) +
          (existing.publishedAt ? 5 : 0);
        const scoreNew =
          (item.metrics?.views || 0) +
          (item.metrics?.likes || 0) +
          (item.metrics?.comments || 0) +
          (item.thumbnailUrl ? 10 : 0) +
          (item.publishedAt ? 5 : 0);
        if (scoreNew >= scoreOld) {
          map.set(item.externalKey, {
            ...existing,
            ...item,
            title: item.title || existing.title,
            excerpt:
              (item.excerpt || '').length >= (existing.excerpt || '').length
                ? item.excerpt
                : existing.excerpt,
            thumbnailUrl: item.thumbnailUrl || existing.thumbnailUrl,
            publishedAt: item.publishedAt || existing.publishedAt || '',
            accountHandle: item.accountHandle || existing.accountHandle,
            accountName: item.accountName || existing.accountName,
          });
        }
      }
    }
    return Array.from(map.values()).slice(0, 60);
  }

  function parseXStatusUrl(rawHref) {
    const href = safeHttpsUrl(rawHref);
    if (!href) return null;
    let parsed;
    try {
      parsed = new URL(href);
    } catch {
      return null;
    }
    const host = parsed.hostname.toLowerCase().replace(/^(?:www\.|mobile\.|m\.)/, '');
    if (host !== 'x.com' && host !== 'twitter.com') return null;
    const path = parsed.pathname;
    const userMatch = /^\/([A-Za-z0-9_]{1,30})\/status\/(\d{5,25})(?:\/|$)/i.exec(path);
    if (userMatch && userMatch[1].toLowerCase() !== 'i') {
      return {
        id: userMatch[2],
        url: `https://x.com/${userMatch[1]}/status/${userMatch[2]}`,
        authorHandle: `@${userMatch[1]}`,
      };
    }
    const webMatch = /\/status\/(\d{5,25})(?:\/|$)/i.exec(path);
    if (webMatch) {
      return {
        id: webMatch[1],
        url: `https://x.com/i/web/status/${webMatch[1]}`,
        authorHandle: undefined,
      };
    }
    return null;
  }

  function isInsideNestedQuote(el, card) {
    let cur = el?.parentElement;
    while (cur && cur !== card) {
      if (
        cur.getAttribute?.('data-testid') === 'quoteTweet' ||
        (cur.getAttribute?.('role') === 'link' && cur.querySelector?.('[data-testid="tweetText"]'))
      ) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function pickXStatusLink(card, preferredHandle) {
    const links = Array.from(card.querySelectorAll('a[href*="/status/"]'));
    const candidates = [];
    for (const a of links) {
      const resolved = parseXStatusUrl(a.getAttribute('href'));
      if (!resolved) continue;
      const inQuote = isInsideNestedQuote(a, card);
      const hasTime = Boolean(a.querySelector('time'));
      const isAnalytics = /\/analytics(?:\/|$|\?)/i.test(a.getAttribute('href') || '');
      const matchesProfile = Boolean(
        preferredHandle &&
          resolved.authorHandle &&
          resolved.authorHandle.toLowerCase() === preferredHandle.toLowerCase()
      );
      candidates.push({ a, resolved, inQuote, hasTime, isAnalytics, matchesProfile });
    }
    if (candidates.length === 0) return null;
    candidates.sort((x, y) => {
      const score = (c) =>
        (c.inQuote ? 0 : 100) +
        (c.hasTime ? 40 : 0) +
        (c.isAnalytics ? 30 : 0) +
        (c.matchesProfile ? 10 : 0);
      return score(y) - score(x);
    });
    return candidates[0];
  }

  function extractXMetrics(card) {
    const replyEl = card.querySelector(
      '[data-testid="reply"], button[aria-label*="repl" i], button[aria-label*="回复" i]'
    );
    const retweetEl = card.querySelector(
      '[data-testid="retweet"], [data-testid="unretweet"], button[aria-label*="repost" i], button[aria-label*="retweet" i], button[aria-label*="转帖" i], button[aria-label*="转发" i]'
    );
    const likeEl = card.querySelector(
      '[data-testid="like"], [data-testid="unlike"], button[aria-label*="like" i], button[aria-label*="喜欢" i], button[aria-label*="赞" i]'
    );
    const viewsLink = card.querySelector(
      'a[href*="/analytics"], [aria-label*="view" i], [aria-label*="查看" i], [aria-label*="浏览" i]'
    );
    const groupLabel = Array.from(card.querySelectorAll('[role="group"][aria-label]'))
      .map((g) => g.getAttribute('aria-label') || '')
      .join(' ');
    const views =
      parseCompactCount(viewsLink?.getAttribute('aria-label') || viewsLink?.textContent) ||
      extractMetricByKeywords(groupLabel, ['views', 'view', '查看', '浏览']);
    const likes =
      parseCompactCount(likeEl?.getAttribute('aria-label') || likeEl?.textContent) ||
      extractMetricByKeywords(groupLabel, ['likes', 'like', '喜欢', '赞']);
    const comments =
      parseCompactCount(replyEl?.getAttribute('aria-label') || replyEl?.textContent) ||
      extractMetricByKeywords(groupLabel, ['replies', 'reply', '回复']);
    const shares =
      parseCompactCount(retweetEl?.getAttribute('aria-label') || retweetEl?.textContent) ||
      extractMetricByKeywords(groupLabel, ['reposts', 'repost', 'retweets', 'retweet', '转帖', '转发']);
    return { views, likes, comments, shares };
  }

  function buildXItemFromCard(card, picked, pageAccount) {
    const { resolved, a: statusAnchor } = picked;
    const textEl =
      Array.from(card.querySelectorAll('[data-testid="tweetText"]')).find(
        (el) => !isInsideNestedQuote(el, card)
      ) ||
      Array.from(card.querySelectorAll('div[lang], p[lang], span[lang]')).find(
        (el) => !isInsideNestedQuote(el, card) && cleanText(el.textContent, 40).length >= 2
      );
    const rawText = textEl?.textContent || '';
    const { title, excerpt } = extractTitleExcerpt(
      rawText || card.textContent,
      `X Post ${resolved.id}`
    );
    const timeEl =
      statusAnchor?.querySelector('time[datetime]') ||
      card.querySelector('time[datetime]') ||
      statusAnchor?.querySelector('time') ||
      card.querySelector('time');
    const publishedAt =
      parseDateIso(timeEl?.getAttribute?.('datetime')) ||
      parseDateIso(timeEl?.textContent) ||
      decodeXSnowflakeIso(resolved.id) ||
      '';
    const mediaEl =
      card.querySelector('[data-testid="tweetPhoto"] img, video[poster]') ||
      card.querySelector(
        'img[src*="pbs.twimg.com/media/"], img[src*="pbs.twimg.com/ext_tw_video_thumb/"], img[src*="pbs.twimg.com/amplify_video_thumb/"]'
      ) ||
      Array.from(card.querySelectorAll('img')).find((img) => {
        const src = img.currentSrc || img.getAttribute('src') || '';
        if (!src || /profile_images|emoji|hashflags|twimg\.com\/semantic_core/i.test(src)) return false;
        const rect = img.getBoundingClientRect();
        return rect.width === 0 || rect.width >= 80;
      });
    const thumbnailUrl = mediaEl
      ? mediaEl.tagName === 'VIDEO'
        ? safeHttpsUrl(mediaEl.getAttribute('poster'))
        : safeThumbUrl(mediaEl)
      : null;
    const hasVideo = Boolean(card.querySelector('video, [data-testid="videoPlayer"]'));
    return {
      platform: 'x',
      externalKey: `url:${resolved.url}`,
      externalId: resolved.id,
      externalUrl: resolved.url,
      accountHandle: resolved.authorHandle || pageAccount?.handle || undefined,
      title,
      excerpt,
      thumbnailUrl: thumbnailUrl || undefined,
      mediaType: hasVideo ? 'video' : thumbnailUrl ? 'image' : 'text',
      platformStatus: 'published',
      metrics: extractXMetrics(card),
      publishedAt,
    };
  }

  function findXCardForLink(linkEl) {
    const preferred = linkEl.closest?.('article, [role="article"], [data-testid="cellInnerDiv"]');
    if (preferred) return preferred;
    let cur = linkEl;
    let best = linkEl.parentElement || linkEl;
    for (let depth = 0; depth < 6 && cur && cur.parentElement; depth++) {
      const parent = cur.parentElement;
      if (parent.tagName === 'BODY' || parent.tagName === 'MAIN') break;
      const ids = new Set();
      for (const a of parent.querySelectorAll('a[href*="/status/"]')) {
        const parsed = parseXStatusUrl(a.getAttribute('href'));
        if (parsed) ids.add(parsed.id);
      }
      if (ids.size > 1) break;
      best = parent;
      cur = parent;
    }
    return best;
  }

  function extractX(pageAccount) {
    const items = [];
    const roots = collectSyncRoots(document);
    const preferredHandle = pageAccount?.handle;

    // Pass 1: standard X tweet articles
    for (const root of roots) {
      for (const article of root.querySelectorAll('article[data-testid="tweet"]')) {
        const picked = pickXStatusLink(article, preferredHandle);
        if (!picked) continue;
        items.push(buildXItemFromCard(article, picked, pageAccount));
      }
    }

    // Pass 2: plain <article> / [role="article"] (handles layouts without data-testid="tweet")
    if (items.length === 0) {
      for (const root of roots) {
        for (const article of root.querySelectorAll('article, [role="article"]')) {
          const picked = pickXStatusLink(article, preferredHandle);
          if (!picked) continue;
          items.push(buildXItemFromCard(article, picked, pageAccount));
        }
      }
    }

    // Pass 3: timeline cell containers or raw status links
    if (items.length === 0) {
      for (const root of roots) {
        for (const cell of root.querySelectorAll('[data-testid="cellInnerDiv"]')) {
          const picked = pickXStatusLink(cell, preferredHandle);
          if (!picked) continue;
          items.push(buildXItemFromCard(cell, picked, pageAccount));
        }
      }
    }

    if (items.length === 0) {
      for (const root of roots) {
        for (const a of root.querySelectorAll('a[href*="/status/"]')) {
          const resolved = parseXStatusUrl(a.getAttribute('href'));
          if (!resolved) continue;
          const card = findXCardForLink(a);
          items.push(buildXItemFromCard(card, { resolved, a }, pageAccount));
        }
      }
    }

    return items;
  }

  function collectSyncRoots(startRoot) {
    const roots = [];
    const seen = new Set();
    const visit = (root) => {
      if (!root || seen.has(root)) return;
      seen.add(root);
      roots.push(root);
      let els = [];
      try {
        els = root.querySelectorAll('*');
      } catch {
        return;
      }
      for (const el of els) {
        if (el.shadowRoot) visit(el.shadowRoot);
        if (el.tagName === 'IFRAME') {
          try {
            if (el.contentDocument) visit(el.contentDocument);
          } catch {
            // cross-origin iframe
          }
        }
      }
    };
    visit(startRoot || document);
    return roots;
  }

  function decodeLinkedInUrn(raw) {
    if (!raw) return null;
    let decoded = String(raw);
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      // keep raw
    }
    const m = /(urn:li:(?:activity|ugcPost|share):\d+)/.exec(decoded);
    return m ? m[1] : null;
  }

  function isIndividualLinkedInPostPath(pathname) {
    const cleanPath = String(pathname || '').replace(/\/+$/, '');
    if (/\/(?:recent-activity|manage-content|content-analytics|company\/[^/]+|school\/[^/]+|in\/[^/]+|showcase\/[^/]+)\/posts$/i.test(cleanPath)) {
      return false;
    }
    if (/\/feed\/update\/urn:li:(?:activity|ugcPost|share):\d+/i.test(cleanPath)) {
      return true;
    }
    const postMatch = /\/posts\/([^/?#]+)$/i.exec(cleanPath);
    if (!postMatch) return false;
    const slug = postMatch[1];
    if (/^(?:all|shares|articles|images|videos|documents|reactions|comments|drafts|scheduled|published|analytics|manage|create|new|feed)$/i.test(slug)) {
      return false;
    }
    // Real LinkedIn post slugs look like "author-slug_some-topic-activity-7123456789012345678-xxxx"
    return /(?:activity|ugcPost|share)[-_]\d{10,}/i.test(slug) || /\d{15,22}/.test(slug) || (slug.length >= 20 && /[-_]/.test(slug));
  }

  function canonicalLinkedInPostUrl(rawUrl, fallbackUrn) {
    const urn = decodeLinkedInUrn(rawUrl) || decodeLinkedInUrn(fallbackUrn);
    const currentClean = `${window.location.origin}${window.location.pathname}`.replace(/\/+$/, '').toLowerCase();
    if (rawUrl) {
      const safe = safeHttpsUrl(rawUrl);
      if (safe) {
        let parsed;
        try {
          parsed = new URL(safe);
        } catch {
          parsed = null;
        }
        const clean = parsed ? `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '') : safe.split('?')[0].replace(/\/+$/, '');
        // Never treat a link pointing back to the current listing/manage page itself as a post
        if (clean.toLowerCase() === currentClean) {
          return urn ? { url: `https://www.linkedin.com/feed/update/${urn}/`, urn } : null;
        }
        if (/\/analytics\/post-summary\//i.test(clean) && urn) {
          return { url: `https://www.linkedin.com/feed/update/${urn}/`, urn };
        }
        if (parsed && isIndividualLinkedInPostPath(parsed.pathname)) {
          return { url: clean, urn: urn || decodeLinkedInUrn(clean) };
        }
      }
    }
    if (urn) {
      return { url: `https://www.linkedin.com/feed/update/${urn}/`, urn };
    }
    return null;
  }

  function isLinkedInDateOrMetaText(raw) {
    const s = String(raw || '').replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '').replace(/\s+/g, ' ').trim();
    if (!s) return true;
    const lower = s.toLowerCase();
    // "Posted May 13", "Posted on May 13, 2026", "Published May 13", "Reposted May 13", "已发布 5月13日", "2d • Edited"
    if (
      /^(?:re)?(?:posted|published|scheduled|edited|created|drafted)\s*(?:on|for|at)?\s*(?:[a-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:\s*,?\s*\d{4})?|\d{1,2}\s+[a-z]{3,9}\.?(?:\s+\d{4})?|\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}\s*月\s*\d{1,2}\s*日|\d{1,3}\s*(?:s|m|h|d|w|mo|yr|y|sec(?:ond)?s?|min(?:ute)?s?|hours?|hrs?|days?|weeks?|months?|years?)(?:\s+ago)?|yesterday|today|just now)(?:\s*[•·|,-]\s*(?:edited|已编辑|public|visible to anyone|globe))?\.?$/i.test(
        lower
      )
    ) {
      return true;
    }
    if (/^(?:已发布|发布于|编辑于|创建于|草稿)\s*[:：]?\s*\d{1,4}.*$/i.test(s) && s.length <= 36) {
      return true;
    }
    if (/^(?:visible to anyone|public|edited|promoted|sponsored|view analytics|show more|see more|boost|copy link|more actions|open menu)$/i.test(lower)) {
      return true;
    }
    if (/^\d+(?:[.,]\d+)?\s*[kKmMwW]?\s*(?:impressions?|views?|reactions?|likes?|comments?|reposts?|shares?|展示|浏览|点赞|赞|评论|转发|分享)?$/i.test(lower)) {
      return true;
    }
    if (s.length <= 24 && /^(?:\d{1,3}(?:mo|yr|y|w|d|h|m)|yesterday|just now|today)(?:\s*[•·]\s*edited)?$/i.test(lower)) {
      return true;
    }
    return false;
  }

  function cleanLinkedInPostText(raw) {
    return cleanPreviewText(
      String(raw || '')
        .replace(/(\.\.\.\s*)?(see more|show more|view analytics|boost|promote|edit post|delete post|more actions|copy link|open menu)/gi, ' ')
        .replace(/\b(?:re)?(?:posted|published|scheduled)\s+(?:on\s+)?(?:[a-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:\s*,?\s*\d{4})?|\d{1,2}\s+[a-z]{3,9}\.?(?:\s+\d{4})?|\d{4}[-/]\d{1,2}[-/]\d{1,2})(?:\s*[•·|,-])?/gi, ' ')
        .replace(/\b\d+(?:[.,]\d+)?\s*[kKmM]?\s*(impressions?|views?|reactions?|likes?|comments?|reposts?|shares?)\b/gi, ' '),
      1200
    );
  }

  function getLinkedInTableColumnMap(rowEl) {
    const table = rowEl?.closest?.('table, [role="table"], [role="grid"]');
    if (!table) return null;
    const headers = Array.from(table.querySelectorAll('thead th, [role="columnheader"]'));
    if (headers.length === 0) return null;
    const map = {};
    headers.forEach((th, idx) => {
      const label = cleanText(th.textContent, 40).toLowerCase();
      if (/impression|view|展示|浏览/.test(label)) map.views = idx;
      else if (/reaction|like|赞/.test(label)) map.likes = idx;
      else if (/comment|评论/.test(label)) map.comments = idx;
      else if (/repost|share|转发|分享/.test(label)) map.shares = idx;
      else if (/date|posted|publish|时间|发布/.test(label)) map.date = idx;
    });
    return map;
  }

  function countDistinctLinkedInUrns(el) {
    if (!el || !el.querySelectorAll) return 0;
    const urns = new Set();
    for (const a of el.querySelectorAll('a[href*="urn:li:"], a[href*="urn%3Ali%3A"], a[href*="/analytics/post-summary/"], a[href*="/feed/update/"]')) {
      const u = decodeLinkedInUrn(a.getAttribute('href'));
      if (u) urns.add(u);
    }
    for (const n of el.querySelectorAll('[data-urn], [data-entity-urn], [data-activity-urn]')) {
      const u =
        decodeLinkedInUrn(n.getAttribute('data-urn')) ||
        decodeLinkedInUrn(n.getAttribute('data-entity-urn')) ||
        decodeLinkedInUrn(n.getAttribute('data-activity-urn'));
      if (u) urns.add(u);
    }
    return urns.size;
  }

  function isInvalidLinkedInCardContainer(el) {
    if (!el || el.nodeType !== 1) return true;
    const tag = el.tagName;
    if (tag === 'BODY' || tag === 'HTML' || tag === 'MAIN' || tag === 'TABLE' || tag === 'THEAD' || tag === 'NAV' || tag === 'HEADER') {
      return true;
    }
    if (el.querySelector('h1, thead, [role="tablist"], nav')) return true;
    if (countDistinctLinkedInUrns(el) > 1) return true;
    return false;
  }

  function findLinkedInCardForNode(node) {
    const preferred = node.closest?.(
      'tr, [role="row"], .feed-shared-update-v2, [data-urn^="urn:li:activity:"], [data-urn^="urn:li:ugcPost:"], article, li'
    );
    if (preferred && !isInvalidLinkedInCardContainer(preferred)) {
      return preferred;
    }
    // Climb up divs until we have a concise single-post card (never grab page headers or multi-post wrappers)
    let cur = node;
    let best = node.parentElement || node;
    for (let depth = 0; depth < 7 && cur && cur.parentElement; depth++) {
      const parent = cur.parentElement;
      if (isInvalidLinkedInCardContainer(parent)) break;
      const textLen = cleanText(parent.textContent, 500).length;
      if (textLen >= 10) best = parent;
      cur = parent;
    }
    return best;
  }

  function pickLinkedInMediaImg(card) {
    return Array.from(card.querySelectorAll('img')).find((img) => {
      const src = img.currentSrc || img.getAttribute('src') || '';
      if (!src) return false;
      if (/profile-displayphoto|company-logo|shrink_100|static\.licdn\.com\/aero/i.test(src)) return false;
      const rect = img.getBoundingClientRect();
      return rect.width === 0 || rect.width >= 48;
    });
  }

  function extractLinkedInPostText(card, colMap, cells) {
    const dateCell = colMap?.date != null && cells?.[colMap.date] ? cells[colMap.date] : null;
    const isMetaNode = (el) => {
      if (!el) return true;
      if (dateCell && dateCell.contains(el)) return true;
      if (el.closest('time, .update-components-actor__sub-description, .social-details-social-counts, button')) return true;
      return false;
    };

    const primarySelectors = [
      '.feed-shared-update-v2__description',
      '.update-components-text',
      '[class*="commentary"]',
      '[class*="post-text"]',
      '[class*="description"]',
    ];
    for (const sel of primarySelectors) {
      for (const el of card.querySelectorAll(sel)) {
        if (isMetaNode(el)) continue;
        const raw = el.textContent || '';
        if (isLinkedInDateOrMetaText(raw)) continue;
        const cleaned = cleanLinkedInPostText(raw);
        if (cleaned && !isLinkedInDateOrMetaText(cleaned)) {
          return cleaned;
        }
      }
    }

    let best = '';
    for (const el of card.querySelectorAll('[dir="ltr"], p, span, a')) {
      if (isMetaNode(el)) continue;
      const raw = el.textContent || '';
      if (isLinkedInDateOrMetaText(raw)) continue;
      const cleaned = cleanLinkedInPostText(raw);
      if (!cleaned || isLinkedInDateOrMetaText(cleaned)) continue;
      if (cleaned.length > best.length) {
        best = cleaned;
      }
    }
    if (best) return best;

    const fallback = cleanLinkedInPostText(card.textContent || '');
    return isLinkedInDateOrMetaText(fallback) ? '' : fallback;
  }

  function extractLinkedInDateLabelFromCard(card) {
    const direct =
      card.querySelector('time[datetime]')?.getAttribute?.('datetime') ||
      card.querySelector('time, .update-components-actor__sub-description')?.textContent ||
      '';
    if (direct) return direct;
    for (const el of card.querySelectorAll('p, span, div')) {
      if (el.children.length > 0) continue;
      const txt = (el.textContent || '').trim();
      if (/^(?:re)?(?:posted|published)\s+/i.test(txt) && txt.length <= 48) {
        return txt;
      }
    }
    return '';
  }

  function buildLinkedInItem(card, canonical, urn) {
    const extId = urn || /(activity-\d+)/.exec(canonical)?.[1] || canonical.slice(-24);
    const isRow = card.tagName === 'TR' || card.getAttribute('role') === 'row';
    const colMap = isRow ? getLinkedInTableColumnMap(card) : null;
    const cells = isRow ? Array.from(card.querySelectorAll('td, [role="cell"]')) : [];
    const cleaned = extractLinkedInPostText(card, colMap, cells);
    const likesEl = card.querySelector('.social-details-social-counts__reactions-count, button[aria-label*="reaction" i]');
    const countsText = card.querySelector('.social-details-social-counts')?.textContent || card.textContent || '';

    let views = extractMetricByKeywords(countsText, ['impressions', 'impression', 'views', 'view', '次展示', '浏览']);
    let likes =
      parseCompactCount(likesEl?.textContent || likesEl?.getAttribute('aria-label')) ||
      extractMetricByKeywords(countsText, ['reactions', 'reaction', 'likes', 'like', '赞']);
    let comments = extractMetricByKeywords(countsText, ['comments', 'comment', '评论']);
    let shares = extractMetricByKeywords(countsText, ['reposts', 'repost', 'shares', 'share', '转发']);
    let dateRaw = extractLinkedInDateLabelFromCard(card);

    if (colMap && cells.length > 0) {
      if (!views && colMap.views != null && cells[colMap.views]) views = parseCompactCount(cells[colMap.views].textContent);
      if (!likes && colMap.likes != null && cells[colMap.likes]) likes = parseCompactCount(cells[colMap.likes].textContent);
      if (!comments && colMap.comments != null && cells[colMap.comments]) comments = parseCompactCount(cells[colMap.comments].textContent);
      if (!shares && colMap.shares != null && cells[colMap.shares]) shares = parseCompactCount(cells[colMap.shares].textContent);
      if (!dateRaw && colMap.date != null && cells[colMap.date]) dateRaw = cells[colMap.date].textContent || '';
    }

    const thumbnailUrl = safeThumbUrl(pickLinkedInMediaImg(card));
    const { title, excerpt } = extractTitleExcerpt(cleaned, `LinkedIn Post ${extId}`);
    const actorNameEl = card.querySelector('.update-components-actor__name span[aria-hidden="true"], .update-components-actor__name');
    const actorLinkEl = card.querySelector('a[href*="/in/"], a[href*="/company/"]');
    const actorHref = actorLinkEl?.getAttribute('href') || '';
    const actorSlugMatch = /\/(?:in|company)\/([^/?#]+)/i.exec(actorHref);
    const publishedAt =
      decodeLinkedInSnowflakeIso(urn || canonical) ||
      parseDateIso(dateRaw) ||
      parseDateIso(card.textContent) ||
      '';
    return {
      platform: 'linkedin',
      externalKey: `url:${canonical}`,
      externalId: extId,
      externalUrl: canonical,
      accountHandle: actorSlugMatch ? actorSlugMatch[1] : undefined,
      accountName: cleanText(actorNameEl?.textContent, 80) || undefined,
      title,
      excerpt,
      thumbnailUrl: thumbnailUrl || undefined,
      mediaType: card.querySelector('video') ? 'video' : thumbnailUrl ? 'image' : 'text',
      platformStatus: 'published',
      metrics: { views, likes, comments, shares },
      publishedAt,
    };
  }

  function isInsideLinkedInHeaderOrNav(el) {
    return Boolean(el.closest?.('header, nav, [role="tablist"], thead, h1'));
  }

  function extractLinkedIn() {
    const items = [];
    const roots = collectSyncRoots(document);

    // Pass 1: standard feed & activity cards
    for (const root of roots) {
      const cards = root.querySelectorAll(
        '.feed-shared-update-v2, [data-urn^="urn:li:activity:"], [data-urn^="urn:li:ugcPost:"], [data-urn^="urn:li:share:"], article'
      );
      for (const card of cards) {
        if (isInvalidLinkedInCardContainer(card)) continue;
        const urnAttr = card.getAttribute('data-urn') || card.getAttribute('data-entity-urn') || card.getAttribute('data-id') || '';
        const linkEl = card.querySelector(
          'a[href*="/feed/update/urn:li:"], a[href*="/posts/"], a[href*="/analytics/post-summary/"], a[href*="urn%3Ali%3A"]'
        );
        const resolved = canonicalLinkedInPostUrl(linkEl?.getAttribute('href'), urnAttr);
        if (!resolved) continue;
        items.push(buildLinkedInItem(card, resolved.url, resolved.urn));
      }
    }

    // Pass 2: Creator Manage Content (/creator/grow/manage-content/posts/) & analytics tables/lists
    for (const root of roots) {
      const links = root.querySelectorAll(
        'a[href*="/feed/update/"], a[href*="/posts/"], a[href*="/analytics/post-summary/"], a[href*="urn:li:"], a[href*="urn%3Ali%3A"]'
      );
      for (const a of links) {
        if (isInsideLinkedInHeaderOrNav(a)) continue;
        const resolved = canonicalLinkedInPostUrl(a.getAttribute('href'), '');
        if (!resolved) continue;
        const card = findLinkedInCardForNode(a);
        if (isInvalidLinkedInCardContainer(card)) continue;
        items.push(buildLinkedInItem(card, resolved.url, resolved.urn));
      }

      const urnNodes = root.querySelectorAll(
        '[data-urn], [data-entity-urn], [data-activity-urn], [data-chameleon-result-urn], [data-id*="urn:li:"], [data-href*="urn:li:"]'
      );
      for (const node of urnNodes) {
        if (isInsideLinkedInHeaderOrNav(node)) continue;
        const rawUrn =
          node.getAttribute('data-urn') ||
          node.getAttribute('data-entity-urn') ||
          node.getAttribute('data-activity-urn') ||
          node.getAttribute('data-chameleon-result-urn') ||
          node.getAttribute('data-id') ||
          node.getAttribute('data-href') ||
          '';
        const resolved = canonicalLinkedInPostUrl(node.getAttribute('data-href'), rawUrn);
        if (!resolved) continue;
        const card = findLinkedInCardForNode(node);
        if (isInvalidLinkedInCardContainer(card)) continue;
        items.push(buildLinkedInItem(card, resolved.url, resolved.urn));
      }
    }

    return items;
  }

  function collectSyncDiag(platform) {
    const roots = collectSyncRoots(document);
    let links = 0;
    let urnLinks = 0;
    let urnAttrs = 0;
    let rows = 0;
    let articles = 0;
    let iframes = 0;
    let tweetTestIds = 0;
    let statusLinks = 0;
    let timeEls = 0;
    let firstArticleInfo = '';
    let fbRoleArticles = 0;
    let fbFeedUnits = 0;
    let fbPosInsets = 0;
    let fbPostLinks = 0;
    let fbPhotoLinks = 0;
    let fbVideoLinks = 0;
    let fbShareLinks = 0;
    let fbMsgEls = 0;
    let fbSampleLinks = '';
    for (const root of roots) {
      links += root.querySelectorAll('a[href]').length;
      urnLinks += root.querySelectorAll('a[href*="urn:li:"], a[href*="urn%3Ali%3A"], a[href*="/analytics/post-summary/"], a[href*="/posts/"], a[href*="/feed/update/"]').length;
      urnAttrs += root.querySelectorAll('[data-urn], [data-entity-urn], [data-activity-urn]').length;
      rows += root.querySelectorAll('tr, [role="row"]').length;
      articles += root.querySelectorAll('article').length;
      iframes += root.querySelectorAll('iframe').length;
      if (platform === 'x') {
        tweetTestIds += root.querySelectorAll('[data-testid="tweet"]').length;
        statusLinks += root.querySelectorAll('a[href*="/status/"]').length;
        timeEls += root.querySelectorAll('time').length;
        if (!firstArticleInfo) {
          const art = root.querySelector('article');
          if (art) {
            const testId = art.getAttribute('data-testid') || '';
            const role = art.getAttribute('role') || '';
            const sampleHrefs = Array.from(art.querySelectorAll('a[href]'))
              .slice(0, 4)
              .map((a) => String(a.getAttribute('href') || '').slice(0, 48))
              .join('|');
            firstArticleInfo = ` tid=${testId || 'none'} role=${role || 'none'} a=[${sampleHrefs}]`;
          }
        }
      }
      if (platform === 'facebook') {
        fbRoleArticles += root.querySelectorAll('[role="article"]').length;
        fbFeedUnits += root.querySelectorAll('[data-pagelet^="FeedUnit_"], [data-pagelet^="ProfileTimeline"]').length;
        fbPosInsets += root.querySelectorAll('[aria-posinset]').length;
        fbPostLinks += root.querySelectorAll('a[href*="/posts/"], a[href*="/permalink"], a[href*="story_fbid="]').length;
        fbPhotoLinks += root.querySelectorAll('a[href*="/photo/"], a[href*="/photo.php"], a[href*="fbid="]').length;
        fbVideoLinks += root.querySelectorAll('a[href*="/videos/"], a[href*="/reel/"]').length;
        fbShareLinks += root.querySelectorAll('a[href*="/share/"]').length;
        fbMsgEls += root.querySelectorAll('[data-ad-preview="message"], [data-ad-comet-preview="message"], [data-ad-rendering-role="story_message"]').length;
        if (!fbSampleLinks) {
          const scope = root.querySelector('[role="main"]') || root;
          const samples = [];
          for (const a of scope.querySelectorAll('a[href]')) {
            const raw = String(a.getAttribute('href') || '');
            if (!raw || raw === '#' || /^\/(?:friends|photos|videos|about|reels|groups|marketplace|watch|gaming|bookmarks|messages|notifications|settings|help|policies|privacy)\b/i.test(raw)) continue;
            const clean = raw.split('?')[0].slice(0, 48);
            if (!samples.includes(clean)) samples.push(clean);
            if (samples.length >= 6) break;
          }
          if (samples.length > 0) fbSampleLinks = ` a=[${samples.join('|')}]`;
        }
      }
    }
    const xExtra =
      platform === 'x'
        ? ` tweetTestIds=${tweetTestIds} statusLinks=${statusLinks} times=${timeEls}${firstArticleInfo}`
        : '';
    const fbExtra =
      platform === 'facebook'
        ? ` roleArticles=${fbRoleArticles} feedUnits=${fbFeedUnits} posInsets=${fbPosInsets} postLinks=${fbPostLinks} photoLinks=${fbPhotoLinks} videoLinks=${fbVideoLinks} shareLinks=${fbShareLinks} msgEls=${fbMsgEls} actionBars=${findFacebookActionBars(document.querySelector('[role="main"]') || document).length}${fbSampleLinks}`
        : '';
    let xhsExtra = '';
    if (platform === 'xiaohongshu') {
      let noteEls = 0;
      let xhsImgs = 0;
      let bgImgs = 0;
      let dataIds = 0;
      let pubLabels = 0;
      let editBtns = 0;
      let shadowRoots = 0;
      let sameOriginFrames = 0;
      let xOriginFrames = 0;
      let bodyLen = 0;
      const sampleCls = [];
      for (const root of roots) {
        if (root !== document && root.host) shadowRoots++;
        const rootText = root.body ? root.body.textContent : root.textContent;
        bodyLen += (rootText || '').trim().length;
        noteEls += root.querySelectorAll(
          '.note, .note-card, [class*="note-card" i], [class*="note_card" i], [class*="noteCard"], [class*="note-item" i], [class*="note_item" i], [class*="noteItem"], [class*="content-item" i]'
        ).length;
        xhsImgs += Array.from(root.querySelectorAll('img')).filter((i) => /xhscdn|xiaohongshu|rednote/i.test(i.currentSrc || i.getAttribute('src') || '')).length;
        bgImgs += Array.from(root.querySelectorAll('[style*="background" i]')).filter((el) => /url\([^)]*(?:xhscdn|xiaohongshu|rednote|http)/i.test(el.getAttribute('style') || '')).length;
        dataIds += root.querySelectorAll('[data-note-id], [data-id], [data-impression], [data-track-info]').length;
        for (const f of root.querySelectorAll('iframe')) {
          try {
            if (f.contentDocument) sameOriginFrames++;
            else xOriginFrames++;
          } catch {
            xOriginFrames++;
          }
        }
        for (const el of root.querySelectorAll('span, div, p, button, a')) {
          if (el.children.length > 0) continue;
          const t = (el.textContent || '').trim();
          const isPub = /^(?:发布于|编辑于|published|posted)/i.test(t) || /\d{4}[-/年.]\d{1,2}[-/月.]\d{1,2}/.test(t) || /^(?:今天|昨天)\s*\d{1,2}:\d{2}/.test(t);
          const isEdit = /^(?:编辑|删除|Edit|Delete|权限设置|置顶|查看数据)$/i.test(t);
          if (isPub) pubLabels++;
          if (isEdit) editBtns++;
          if ((isPub || isEdit) && sampleCls.length < 4) {
            const target = el.parentElement?.parentElement || el.parentElement || el;
            const cls = String(target?.className || '').trim().split(/\s+/).slice(0, 2).join('.').slice(0, 32);
            if (cls && !sampleCls.includes(cls)) sampleCls.push(cls);
          }
        }
      }
      xhsExtra = ` noteEls=${noteEls} xhsImgs=${xhsImgs} bgImgs=${bgImgs} dataIds=${dataIds} pubLabels=${pubLabels} editBtns=${editBtns} shadow=${shadowRoots} soFrames=${sameOriginFrames} xoFrames=${xOriginFrames} bodyLen=${bodyLen}${sampleCls.length ? ` cls=[${sampleCls.join('|')}]` : ''}`;
    }
    let douyinExtra = '';
    if (platform === 'douyin') {
      let cardEls = 0;
      let dyImgs = 0;
      let dataIds = 0;
      let pubLabels = 0;
      let editBtns = 0;
      let xOriginFrames = 0;
      const artSnippets = [];
      for (const root of roots) {
        cardEls += root.querySelectorAll(
          '[data-aweme-id], [data-item-id], [data-video-id], [class*="video-card"], [class*="content-card"], [class*="content-item"], [class*="work-card"], [class*="info-card"]'
        ).length;
        dyImgs += Array.from(root.querySelectorAll('img')).filter((i) =>
          /douyinpic|byteimg|bytedance|douyin|iesdouyin|pstatp|tiktokcdn/i.test(i.currentSrc || i.getAttribute('src') || '')
        ).length;
        dataIds += root.querySelectorAll('[data-aweme-id], [data-item-id], [data-video-id], [data-id]').length;
        for (const f of root.querySelectorAll('iframe')) {
          try {
            if (!f.contentDocument) xOriginFrames++;
          } catch {
            xOriginFrames++;
          }
        }
        for (const el of root.querySelectorAll('span, div, p, button, a')) {
          if (el.children.length > 0) continue;
          const t = (el.textContent || '').trim();
          if (/发布于\s*\d|\d{4}年\d{1,2}月\d{1,2}日|\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(t)) pubLabels++;
          if (/^(?:编辑|编辑作品|删除|删除作品|置顶|作品数据|权限设置|投抖\+|DOU\+)$/i.test(t)) editBtns++;
        }
        if (artSnippets.length < 3) {
          for (const art of root.querySelectorAll('article')) {
            if (artSnippets.length >= 3) break;
            const cls = String(art.className || '').trim().split(/\s+/).slice(0, 2).join('.').slice(0, 28);
            const hasImg = art.querySelector('img') ? 'i' : '';
            const hasVid = art.querySelector('video') ? 'v' : '';
            const txtLen = (art.textContent || '').trim().length;
            artSnippets.push(`${cls || 'art'}:${txtLen}${hasImg}${hasVid}`);
          }
        }
      }
      douyinExtra = ` cardEls=${cardEls} dyImgs=${dyImgs} dataIds=${dataIds} pubLabels=${pubLabels} editBtns=${editBtns} xOriginFrames=${xOriginFrames}${artSnippets.length ? ` arts=[${artSnippets.join('|')}]` : ''}`;
    }
    let biliExtra = '';
    if (platform === 'bilibili') {
      let biliPostLinks = 0;
      let cardEls = 0;
      let biliImgs = 0;
      let pubLabels = 0;
      let editBtns = 0;
      let xOriginFrames = 0;
      let shadowHosts = 0;
      let bodyLen = 0;
      const postLinkDiag = [];
      const iframeSrcs = [];
      const contentSnippets = [];
      for (const root of roots) {
        const rootText = root.body ? root.body.textContent : root.textContent;
        bodyLen += (rootText || '').trim().length;
        try {
          for (const el of root.querySelectorAll('*')) {
            if (el.shadowRoot) shadowHosts++;
          }
        } catch {
          // ignore
        }
        const matchedLinks = Array.from(
          root.querySelectorAll('a[href*="/opus/"], a[href*="/video/BV"], a[href*="/video/av"], a[href*="/read/cv"], a[href*="t.bilibili.com/"]')
        ).filter((a) => {
          const h = String(a.getAttribute('href') || '');
          if (/\/opus\/|\/video\/BV|\/video\/av|\/read\/cv/i.test(h)) return true;
          return /(?:^|\/\/)t\.bilibili\.com\//i.test(h);
        });
        biliPostLinks += matchedLinks.length;
        for (const a of matchedLinks) {
          if (postLinkDiag.length >= 6) break;
          const raw = String(a.getAttribute('href') || '').split('?')[0].replace(/^https?:\/\//i, '').slice(0, 44);
          let reason = 'ok';
          if (isInsideBilibiliNavChrome(a)) {
            const blocker = a.closest('nav, header, [role="tablist"], [class*="sidebar" i], [class*="nav-header" i], [class*="mini-header" i], [class*="side-menu" i]');
            reason = `nav:${(blocker?.tagName || '').toLowerCase()}.${String(blocker?.className || '').trim().split(/\s+/)[0].slice(0, 16)}`;
          } else if (!parseBilibiliPostUrl(a.getAttribute('href'))) {
            reason = 'parse';
          } else {
            const card = findBilibiliCardForLink(a);
            const title =
              extractBilibiliTitleFromCard(card) ||
              cleanText(a.getAttribute('title'), 120) ||
              cleanText(card.querySelector?.('img')?.getAttribute?.('alt'), 120);
            if (!title && !card.querySelector('img, svg')) reason = 'empty';
          }
          postLinkDiag.push(`${raw}[${reason}]`);
        }
        cardEls += root.querySelectorAll(
          '[data-opus-id], [data-dyn-id], [data-bvid], .article-card, .opus-card, .meta-wrp, [class*="opus-card" i], [class*="opus-item" i], [class*="article-card" i], [class*="article-list" i], [class*="video-card" i], [class*="video-item" i], [class*="archive-item" i], [class*="list-item" i]'
        ).length;
        biliImgs += Array.from(root.querySelectorAll('img')).filter((i) =>
          /hdslb|bilibili|bilivideo|biliimg/i.test(i.currentSrc || i.getAttribute('src') || '')
        ).length;
        for (const f of root.querySelectorAll('iframe')) {
          const fSrc = String(f.getAttribute('src') || 'about:blank').split('?')[0].replace(/^https?:\/\//i, '').slice(0, 50);
          let xo = false;
          try {
            if (!f.contentDocument) xo = true;
          } catch {
            xo = true;
          }
          if (xo) xOriginFrames++;
          if (iframeSrcs.length < 4) iframeSrcs.push(`${fSrc}${xo ? '(xo)' : '(so)'}`);
        }
        for (const el of root.querySelectorAll('span, div, p, button, a')) {
          if (el.children.length > 0) continue;
          const t = (el.textContent || '').trim();
          if (/发布于|投稿于|\d{4}[-/年.]\d{1,2}[-/月.]\d{1,2}/.test(t)) pubLabels++;
          if (/^(?:编辑|删除|数据|查看数据|置顶|取消置顶|管理|查看)$/.test(t)) editBtns++;
        }
        if (contentSnippets.length < 2) {
          const mainEl =
            root.querySelector?.('main, [class*="micro" i], [class*="content-wrap" i], [class*="cc-content" i], [class*="article-wrp" i], [class*="manager" i]') ||
            root.body;
          if (mainEl) {
            const cloneTxt = String(mainEl.innerText || mainEl.textContent || '')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 140);
            if (cloneTxt) contentSnippets.push(cloneTxt);
          }
        }
      }
      biliExtra = ` biliPostLinks=${biliPostLinks} cardEls=${cardEls} biliImgs=${biliImgs} pubLabels=${pubLabels} editBtns=${editBtns} xOriginFrames=${xOriginFrames} shadow=${shadowHosts} bodyLen=${bodyLen}${iframeSrcs.length ? ` ifr=[${iframeSrcs.join('|')}]` : ''}${postLinkDiag.length ? ` pl=[${postLinkDiag.join('|')}]` : ''}${contentSnippets.length ? ` txt=[${contentSnippets.join('||')}]` : ''}`;
    }
    let wxExtra = '';
    if (platform === 'wechat_mp') {
      let wxLinks = 0;
      let massEls = 0;
      let wxImgs = 0;
      let pubLabels = 0;
      const rowSnippets = [];
      const sampleLinks = [];
      for (const root of roots) {
        wxLinks += root.querySelectorAll('a[href*="/s/"], a[href*="/s?"]').length;
        massEls += root.querySelectorAll(
          '.weui-desktop-mass__item, .publish_item, .weui-desktop-mass-appmsg__bd, .appmsg_item, [class*="mass__item"], [class*="publish_item"], [class*="publish-item"], [class*="appmsg"]'
        ).length;
        wxImgs += Array.from(root.querySelectorAll('img')).filter((i) =>
          /qpic\.cn|mmbiz|weixin|wx\.qq\.com/i.test(i.currentSrc || i.getAttribute('src') || '')
        ).length;
        for (const el of root.querySelectorAll('span, div, p, em, td')) {
          if (el.children.length > 0) continue;
          const t = (el.textContent || '').trim();
          if (/发表于|发布于|已发表|已群发|\d{1,2}月\d{1,2}日|\d{4}-\d{2}-\d{2}|(?:今天|昨天)\s*\d{1,2}:\d{2}/.test(t)) {
            pubLabels++;
          }
        }
        if (rowSnippets.length < 4) {
          for (const tr of root.querySelectorAll('tr, [role="row"]')) {
            if (rowSnippets.length >= 4) break;
            const cls = String(tr.className || '').trim().split(/\s+/).slice(0, 2).join('.').slice(0, 24);
            const hasImg = tr.querySelector('img') ? 'i' : '';
            const txtLen = (tr.textContent || '').trim().length;
            rowSnippets.push(`${cls || 'tr'}:${txtLen}${hasImg}`);
          }
        }
        if (sampleLinks.length < 6) {
          for (const a of root.querySelectorAll('a[href]')) {
            const raw = String(a.getAttribute('href') || '');
            if (!raw || raw === '#' || /^javascript:/i.test(raw)) continue;
            if (/\/cgi-bin\/(?:home|settingpage|user_tag|masssendpage|appmsg\?t=media|index|logout|filepage|comment|message|misc|merchant)/i.test(raw)) continue;
            const short = raw.replace(/^https?:\/\//i, '').slice(0, 48);
            if (!sampleLinks.includes(short)) sampleLinks.push(short);
            if (sampleLinks.length >= 6) break;
          }
        }
      }
      wxExtra = ` wxLinks=${wxLinks} massEls=${massEls} wxImgs=${wxImgs} pubLabels=${pubLabels}${rowSnippets.length ? ` tr=[${rowSnippets.join('|')}]` : ''}${sampleLinks.length ? ` a=[${sampleLinks.join('|')}]` : ''}`;
    }
    return `path=${window.location.pathname} roots=${roots.length} links=${links} urnLinks=${urnLinks} urnAttrs=${urnAttrs} rows=${rows} articles=${articles} iframes=${iframes} platform=${platform}${xExtra}${fbExtra}${xhsExtra}${douyinExtra}${biliExtra}${wxExtra}`;
  }

  function extractReddit() {
    const items = [];
    for (const post of document.querySelectorAll('shreddit-post')) {
      const permalink = post.getAttribute('permalink') || '';
      const url = safeHttpsUrl(permalink, 'https://www.reddit.com');
      if (!url || !/\/comments\/[a-z0-9]+/i.test(url)) continue;
      const canonical = url.split('?')[0];
      const idMatch = /\/comments\/([a-z0-9]+)/i.exec(canonical);
      const extId = idMatch ? idMatch[1] : post.getAttribute('id') || canonical;
      const postTitle = cleanText(post.getAttribute('post-title'), 120);
      const bodyEl = post.querySelector('[slot="text-body"]');
      const mediaImg = post.querySelector('img[slot="post-media-container"], faceplate-img img, img');
      const thumbnailUrl = safeThumbUrl(mediaImg);
      const authorAttr = post.getAttribute('author') || '';
      items.push({
        platform: 'reddit',
        externalKey: `url:${canonical}`,
        externalId: extId,
        externalUrl: canonical,
        accountHandle: authorAttr ? `u/${authorAttr.replace(/^u\//i, '')}` : undefined,
        title: postTitle || `Reddit Post ${extId}`,
        excerpt: cleanPreviewText(bodyEl?.textContent || postTitle, 1200),
        thumbnailUrl: thumbnailUrl || undefined,
        mediaType: post.getAttribute('post-type') === 'video' ? 'video' : thumbnailUrl ? 'image' : 'text',
        platformStatus: 'published',
        metrics: {
          views: 0,
          likes: parseCompactCount(post.getAttribute('score')),
          comments: parseCompactCount(post.getAttribute('comment-count')),
          shares: 0,
        },
        publishedAt: parseDateIso(post.getAttribute('created-timestamp')) || '',
      });
    }
    // Fallback for old.reddit.com
    if (items.length === 0) {
      for (const thing of document.querySelectorAll('div.thing[data-permalink]')) {
        const url = safeHttpsUrl(thing.getAttribute('data-permalink'), 'https://old.reddit.com');
        if (!url) continue;
        const canonical = url.split('?')[0];
        const titleEl = thing.querySelector('a.title');
        const scoreEl = thing.querySelector('.score.unvoted, .score');
        const commentsEl = thing.querySelector('a.comments');
        const timeEl = thing.querySelector('time[datetime]');
        const thumbEl = thing.querySelector('a.thumbnail img');
        const author = thing.getAttribute('data-author') || '';
        items.push({
          platform: 'reddit',
          externalKey: `url:${canonical}`,
          externalId: thing.getAttribute('data-fullname') || canonical.slice(-16),
          externalUrl: canonical,
          accountHandle: author ? `u/${author}` : undefined,
          title: cleanText(titleEl?.textContent, 120) || 'Reddit Post',
          excerpt: cleanPreviewText(titleEl?.textContent, 1200),
          thumbnailUrl: safeThumbUrl(thumbEl) || undefined,
          mediaType: 'image',
          platformStatus: 'published',
          metrics: {
            views: 0,
            likes: parseCompactCount(scoreEl?.textContent),
            comments: parseCompactCount(commentsEl?.textContent),
            shares: 0,
          },
          publishedAt: parseDateIso(timeEl?.getAttribute('datetime')) || '',
        });
      }
    }
    return items;
  }

  function extractInstagram() {
    const items = [];
    for (const a of document.querySelectorAll('a[href*="/p/"], a[href*="/reel/"]')) {
      const url = safeHttpsUrl(a.getAttribute('href'));
      if (!url) continue;
      const canonical = url.split('?')[0];
      const match = /\/(p|reel)\/([A-Za-z0-9_-]+)/.exec(canonical);
      if (!match) continue;
      const img = a.querySelector('img');
      const alt = cleanPreviewText(img?.getAttribute('alt') || a.textContent, 1200);
      const timeEl = a.closest('article')?.querySelector('time[datetime]');
      const altDateMatch = /on\s+([A-Za-z]+\s+\d{1,2},?\s+\d{4})/i.exec(img?.getAttribute('alt') || '');
      const publishedAt =
        parseDateIso(timeEl?.getAttribute('datetime')) ||
        (altDateMatch ? parseDateIso(altDateMatch[1]) : null) ||
        '';
      items.push({
        platform: 'instagram',
        externalKey: `url:${canonical}`,
        externalId: match[2],
        externalUrl: canonical,
        title: alt ? alt.replace(/\s+/g, ' ').slice(0, 90) : `Instagram ${match[1] === 'reel' ? 'Reel' : 'Post'} ${match[2]}`,
        excerpt: alt,
        thumbnailUrl: safeThumbUrl(img) || undefined,
        mediaType: match[1] === 'reel' ? 'video' : 'image',
        platformStatus: 'published',
        metrics: {
          views: 0,
          likes: extractMetricByKeywords(a.textContent, ['likes', 'like', '赞']),
          comments: extractMetricByKeywords(a.textContent, ['comments', 'comment', '评论']),
          shares: 0,
        },
        publishedAt,
      });
    }
    return items;
  }

  function extractTikTok() {
    const items = [];
    for (const a of document.querySelectorAll('a[href*="/video/"], a[href*="/photo/"]')) {
      const url = safeHttpsUrl(a.getAttribute('href'));
      if (!url) continue;
      const canonical = url.split('?')[0];
      const match = /\/(video|photo)\/(\d+)/.exec(canonical);
      if (!match) continue;
      const card = a.closest('tr, [data-e2e="user-post-item"], [class*="item"], [class*="card"]') || a.parentElement || a;
      const img = card.querySelector('img');
      const viewsEl = card.querySelector('[data-e2e="video-views"]');
      const cardText = card.textContent || '';
      const rawTitle = cleanPreviewText(img?.getAttribute('alt') || a.textContent || cardText, 1200);
      const userMatch = /^https:\/\/[^/]*tiktok\.com\/@([A-Za-z0-9._]+)/i.exec(canonical);
      const publishedAt =
        parseDateIso(cardText) ||
        decodeTikTokStyleSnowflakeIso(match[2]) ||
        '';
      items.push({
        platform: 'tiktok',
        externalKey: `url:${canonical}`,
        externalId: match[2],
        externalUrl: canonical,
        accountHandle: userMatch ? `@${userMatch[1]}` : undefined,
        title: rawTitle ? rawTitle.replace(/\s+/g, ' ').slice(0, 90) : `TikTok ${match[1]} ${match[2]}`,
        excerpt: rawTitle,
        thumbnailUrl: safeThumbUrl(img) || undefined,
        mediaType: match[1] === 'video' ? 'video' : 'image',
        platformStatus: 'published',
        metrics: {
          views:
            parseCompactCount(viewsEl?.textContent) ||
            extractMetricByKeywords(cardText, ['views', 'view', '播放']),
          likes: extractMetricByKeywords(cardText, ['likes', 'like', '点赞']),
          comments: extractMetricByKeywords(cardText, ['comments', 'comment', '评论']),
          shares: extractMetricByKeywords(cardText, ['shares', 'share', '分享']),
        },
        publishedAt,
      });
    }
    return items;
  }

  function hashTextKey(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function cleanInvisibleText(raw) {
    return String(raw || '').replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '');
  }

  function parseFacebookPostUrl(rawHref, allowMediaLinks = false) {
    const href = safeHttpsUrl(rawHref);
    if (!href) return null;
    let parsed;
    try {
      parsed = new URL(href);
    } catch {
      return null;
    }
    const host = parsed.hostname.toLowerCase().replace(/^(?:www\.|m\.|mbasic\.|web\.)/, '');
    if (host !== 'facebook.com' && !host.endsWith('.facebook.com')) return null;
    // Skip comment permalinks inside a post
    if (parsed.searchParams.has('comment_id') || parsed.searchParams.has('reply_comment_id')) {
      return null;
    }
    const path = parsed.pathname.replace(/\/+$/, '');
    const storyFbid = parsed.searchParams.get('story_fbid');
    if (storyFbid) {
      const ownerId = parsed.searchParams.get('id');
      const canonical = ownerId
        ? `https://www.facebook.com/permalink.php?story_fbid=${encodeURIComponent(storyFbid)}&id=${encodeURIComponent(ownerId)}`
        : `https://www.facebook.com/permalink.php?story_fbid=${encodeURIComponent(storyFbid)}`;
      return { url: canonical, id: storyFbid, mediaHint: null };
    }
    const postMatch = /^\/(?:[^/]+\/posts|groups\/[^/]+\/(?:posts|permalink)|permalink)\/(pfbid[A-Za-z0-9]+|\d+)/i.exec(path);
    if (postMatch) {
      return { url: `https://www.facebook.com${path}`, id: postMatch[1], mediaHint: null };
    }
    const shareMatch = /^\/share\/(p|r|v)\/([A-Za-z0-9_-]+)/i.exec(path);
    if (shareMatch) {
      return {
        url: `https://www.facebook.com/share/${shareMatch[1]}/${shareMatch[2]}/`,
        id: shareMatch[2],
        mediaHint: shareMatch[1] === 'p' ? 'image' : 'video',
      };
    }
    const watchV = parsed.searchParams.get('v');
    if (allowMediaLinks && /^\/watch$/i.test(path) && watchV && /^\d{6,}$/.test(watchV)) {
      return {
        url: `https://www.facebook.com/watch/?v=${encodeURIComponent(watchV)}`,
        id: watchV,
        mediaHint: 'video',
      };
    }
    const videoMatch = /\/(videos|reel)\/(\d{6,})/i.exec(path);
    if (videoMatch && allowMediaLinks) {
      return {
        url: `https://www.facebook.com${path}`,
        id: videoMatch[2],
        mediaHint: 'video',
      };
    }
    const fbid = parsed.searchParams.get('fbid');
    if (allowMediaLinks && fbid && /^\/(?:photo\.php|photo)$/i.test(path) && /^\d{6,}$/.test(fbid)) {
      return {
        url: `https://www.facebook.com/photo/?fbid=${encodeURIComponent(fbid)}`,
        id: fbid,
        mediaHint: 'image',
      };
    }
    return null;
  }

  function isFacebookCommentNode(el) {
    if (!el || el.nodeType !== 1) return false;
    const label = (el.getAttribute('aria-label') || '').trim().toLowerCase();
    if (/^(comment|reply|top fan|评论|回复)/.test(label) || /\bcomment by\b/.test(label)) {
      return true;
    }
    return false;
  }

  function isInsideFacebookDialogOrForm(el) {
    return Boolean(el.closest('[role="dialog"], form, nav, [role="tablist"]'));
  }

  function hasFacebookCreateComposer(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.querySelector('[aria-label*="Photo/video" i], [aria-label*="Feeling/activity" i], [aria-label*="Live video" i], [aria-label*="照片/视频"]')) {
      return true;
    }
    if (el.querySelector('input[type="file"]') && !hasFacebookActionBar(el)) {
      return true;
    }
    return false;
  }

  function findFacebookActionBars(scope) {
    const bars = [];
    const seen = new Set();
    if (!scope) return bars;
    const likeCandidates = scope.querySelectorAll(
      '[data-ad-rendering-role="like_button"], [role="button"][aria-label], div[role="button"], span[role="button"]'
    );
    for (const btn of likeCandidates) {
      if (isInsideFacebookDialogOrForm(btn)) continue;
      const closestArticle = btn.closest('[role="article"]');
      if (closestArticle && isFacebookCommentNode(closestArticle)) continue;
      const isLikeRole = btn.getAttribute('data-ad-rendering-role') === 'like_button';
      const lbl = cleanInvisibleText(btn.getAttribute('aria-label') || '').trim().toLowerCase();
      const txt = cleanInvisibleText(btn.textContent || '').trim().toLowerCase();
      const isLikeBtn =
        isLikeRole ||
        /^(?:like|remove like|unlike|赞|取消赞)$/.test(lbl) ||
        /^(?:like|赞)$/.test(txt);
      if (!isLikeBtn) continue;

      let bar = btn.parentElement;
      let matchedBar = null;
      for (let d = 0; d < 5 && bar && bar !== scope && bar.tagName !== 'BODY'; d++) {
        if (bar.querySelector('h1, [role="tablist"], [aria-label*="Photo/video" i]')) break;
        const hasCommentBtn =
          Boolean(bar.querySelector('[data-ad-rendering-role="comment_button"]')) ||
          Array.from(bar.querySelectorAll('[role="button"]')).some((b) => {
            const bLbl = cleanInvisibleText(b.getAttribute('aria-label') || '').trim().toLowerCase();
            const bTxt = cleanInvisibleText(b.textContent || '').trim().toLowerCase();
            return /^(?:leave a comment|write a comment|comments?|评论|留言)$/.test(bLbl) || /^(?:comment|评论|留言)$/.test(bTxt);
          });
        if (hasCommentBtn) {
          matchedBar = bar;
          break;
        }
        bar = bar.parentElement;
      }
      if (!matchedBar || seen.has(matchedBar)) continue;
      seen.add(matchedBar);
      bars.push(matchedBar);
    }
    const barSet = new Set(bars);
    return bars.filter((b) => {
      let cur = b.parentElement;
      while (cur) {
        if (barSet.has(cur)) return false;
        cur = cur.parentElement;
      }
      return true;
    });
  }

  function hasFacebookActionBar(unit) {
    if (!unit) return false;
    if (findFacebookActionBars(unit).length > 0) return true;
    return Boolean(
      unit.querySelector(
        '[data-ad-rendering-role="like_button"], [aria-label*="Like" i], [aria-label*="Comment" i], [aria-label*="Share" i], [aria-label*="赞"], [aria-label*="评论"], [aria-label*="分享"]'
      )
    );
  }

  function isFacebookMediaImg(el, unit) {
    if (!el) return false;
    const closestArticle = el.closest('[role="article"]');
    if (closestArticle && closestArticle !== unit && isFacebookCommentNode(closestArticle)) return false;
    if (el.closest('form, header, h1, h2, h3, h4, nav, [aria-hidden="true"], [data-ad-rendering-role="profile_name"]')) {
      return false;
    }
    const btn = el.closest('[role="button"]');
    if (btn && !el.closest('a[href]')) return false;
    const src = el.currentSrc || el.getAttribute('src') || '';
    if (
      !src ||
      /emoji|static\.xx\.fbcdn\.net\/rsrc|\/t39\.30808-1\/|\/(?:p|s)(?:16|20|24|28|32|36|40|48|50|56|60|64|72|80|96)x\d+\/|profile_pic|avatar/i.test(src)
    ) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width < 120 || rect.height < 80) return false;
    if (el.complete && el.naturalWidth > 0 && (el.naturalWidth < 120 || el.naturalHeight < 80)) {
      return false;
    }
    return true;
  }

  function pickFacebookLinkForUnit(unit, allowMediaLinks) {
    // Check legacy data-ft JSON or hidden ft_ent_identifier if present
    const dataFtRaw = unit.getAttribute?.('data-ft') || unit.querySelector?.('[data-ft]')?.getAttribute?.('data-ft') || '';
    if (dataFtRaw) {
      const idMatch = /"(?:top_level_post_id|mf_story_key)"\s*:\s*"?(\d{6,})"?/.exec(dataFtRaw);
      if (idMatch) {
        return {
          a: null,
          url: `https://www.facebook.com/permalink.php?story_fbid=${encodeURIComponent(idMatch[1])}`,
          id: idMatch[1],
          mediaHint: null,
        };
      }
    }

    const links = Array.from(unit.querySelectorAll('a[href]'));
    let best = null;
    for (const a of links) {
      const closestArticle = a.closest('[role="article"]');
      if (closestArticle && closestArticle !== unit && isFacebookCommentNode(closestArticle)) {
        continue;
      }
      const parsed = parseFacebookPostUrl(a.getAttribute('href'), allowMediaLinks);
      if (!parsed) continue;
      const isStrong = /\/posts\/|\/permalink|story_fbid=|\/share\//i.test(parsed.url);
      if (isStrong) return { a, ...parsed };
      if (!allowMediaLinks) continue;
      if (a.closest('h1, h2, h3, h4, [data-ad-rendering-role="profile_name"]')) continue;
      const wrapsMedia = Boolean(
        a.querySelector('video') ||
          Array.from(a.querySelectorAll('img')).some((img) => isFacebookMediaImg(img, unit)) ||
          unit.querySelector('video') ||
          Array.from(unit.querySelectorAll('img')).some((img) => isFacebookMediaImg(img, unit))
      );
      if (!wrapsMedia) continue;
      if (!best) best = { a, ...parsed };
    }
    return best;
  }

  function readVisibleText(el, maxLen = 1200) {
    if (!el) return '';
    const raw = typeof el.innerText === 'string' && el.innerText.trim() ? el.innerText : el.textContent || '';
    return cleanPreviewText(cleanInvisibleText(raw), maxLen);
  }

  function isFacebookUiNoiseText(txt, authorNames) {
    const trimmed = txt.trim();
    if (!trimmed) return true;
    const lower = trimmed.toLowerCase();
    if (authorNames && authorNames.has(lower)) return true;
    if (
      /^(?:like|comment|share|send|reply|see more|see less|view more comments|most relevant|all comments|newest|all reactions:?|sponsored|follow|following|friends|public|edited|write a comment\.{0,3}|赞|取消赞|评论|分享|转发|回复|查看更多|写评论)$/i.test(
        lower
      )
    ) {
      return true;
    }
    if (/^\d+(?:\.\d+)?[kKmMwW]?$/.test(trimmed)) return true;
    if (/^\d+\s*(?:comments?|shares?|reactions?|likes?|views?|条评论|次分享|次播放)$/i.test(lower)) return true;
    if (/^(?:\d{1,2}[smhdwy]|just now|yesterday|刚刚|昨天|\d+\s*(?:分钟|小时|天|周|个月|年)前)$/i.test(lower)) {
      return true;
    }
    return false;
  }

  function extractFacebookMessage(unit) {
    const explicitMsgs = Array.from(
      unit.querySelectorAll('[data-ad-preview="message"], [data-ad-comet-preview="message"], [data-ad-rendering-role="story_message"]')
    ).filter((el) => {
      const closestArticle = el.closest('[role="article"]');
      return !closestArticle || closestArticle === unit || !isFacebookCommentNode(closestArticle);
    });
    if (explicitMsgs.length > 0) {
      const chunks = [];
      for (const el of explicitMsgs) {
        const txt = readVisibleText(el, 1200).replace(/\s*(?:See more|查看更多)\s*$/i, '').trim();
        if (txt && !chunks.includes(txt)) chunks.push(txt);
      }
      if (chunks.length > 0) return cleanPreviewText(chunks.join('\n\n'), 1200);
    }

    const authorNames = new Set(
      Array.from(unit.querySelectorAll('h2, h3, h4, [data-ad-rendering-role="profile_name"], strong a'))
        .map((el) => cleanInvisibleText(el.textContent || '').trim().toLowerCase())
        .filter(Boolean)
    );

    const dirAutoEls = Array.from(unit.querySelectorAll('div[dir="auto"], span[dir="auto"]'));
    const qualifying = [];
    for (const el of dirAutoEls) {
      if (
        el.closest(
          'form, nav, h1, h2, h3, h4, [data-ad-rendering-role="profile_name"], [data-ad-rendering-role="meta"], [data-ad-rendering-role="like_button"], [data-ad-rendering-role="comment_button"], [data-ad-rendering-role="share_button"]'
        )
      ) {
        continue;
      }
      const btn = el.closest('[role="button"]');
      if (btn) {
        const btnText = cleanInvisibleText(btn.textContent || '').trim();
        if (btnText.length <= 24 || /like|comment|share|see more|follow|赞|评论|分享/i.test(btnText)) {
          continue;
        }
      }
      const closestArticle = el.closest('[role="article"]');
      if (closestArticle && closestArticle !== unit && isFacebookCommentNode(closestArticle)) continue;
      const txt = readVisibleText(el, 1200).replace(/\s*(?:See more|查看更多)\s*$/i, '').trim();
      if (txt.length < 2 || isFacebookUiNoiseText(txt, authorNames)) continue;
      qualifying.push({ el, txt });
    }

    const leafBlocks = qualifying.filter(
      (item, idx) =>
        !qualifying.some((other, oIdx) => oIdx !== idx && item.el.contains(other.el))
    );
    const uniqueTexts = [];
    for (const item of leafBlocks) {
      if (!uniqueTexts.includes(item.txt)) uniqueTexts.push(item.txt);
    }
    if (uniqueTexts.length > 0) {
      return cleanPreviewText(uniqueTexts.join('\n\n'), 1200);
    }

    return '';
  }

  function extractFacebookMetrics(unit, fallbackText) {
    const ariaChunks = Array.from(unit.querySelectorAll('[aria-label]'))
      .map((el) => cleanInvisibleText(el.getAttribute('aria-label') || ''))
      .filter((l) => /like|reaction|comment|share|view|赞|评论|分享|播放/i.test(l))
      .join(' ');
    const combined = `${ariaChunks} ${cleanInvisibleText(fallbackText || '')}`;
    return {
      views: extractMetricByKeywords(combined, ['views', 'view', 'plays', 'play', '播放', '浏览']),
      likes: extractMetricByKeywords(combined, ['reactions', 'reaction', 'likes', 'like', '赞']),
      comments: extractMetricByKeywords(combined, ['comments', 'comment', '评论']),
      shares: extractMetricByKeywords(combined, ['shares', 'share', '分享', '转发']),
    };
  }

  function isElementHiddenForDate(el, containerRect) {
    if (!el || el.nodeType !== 1) return false;
    let cur = el;
    while (cur && cur.nodeType === 1) {
      let cs;
      try {
        cs = window.getComputedStyle(cur);
      } catch {
        break;
      }
      if (
        cs.display === 'none' ||
        cs.visibility === 'hidden' ||
        cs.visibility === 'collapse' ||
        parseFloat(cs.opacity || '1') <= 0.01
      ) {
        return true;
      }
      const fs = parseFloat(cs.fontSize || '12');
      if (Number.isFinite(fs) && fs > 0 && fs < 2) {
        return true;
      }
      if (cs.position === 'absolute' && containerRect && containerRect.width > 0) {
        const r = cur.getBoundingClientRect();
        if (
          r.right < containerRect.left - 4 ||
          r.left > containerRect.right + 4 ||
          r.bottom < containerRect.top - 4 ||
          r.top > containerRect.bottom + 4
        ) {
          return true;
        }
      }
      if (cur.getAttribute('aria-hidden') === 'true' && cs.overflow === 'hidden') {
        const r = cur.getBoundingClientRect();
        if (r.width <= 1 || r.height <= 1) return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function readFacebookRenderedDateText(el) {
    if (!el || el.nodeType !== 1) return '';
    const containerRect = el.getBoundingClientRect();
    if (!containerRect || containerRect.width <= 0 || containerRect.height <= 0) {
      return cleanInvisibleText(el.textContent || '').trim();
    }
    const glyphs = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
    let node;
    while ((node = walker.nextNode())) {
      const text = cleanInvisibleText(node.nodeValue || '');
      if (!text || !text.trim()) continue;
      const parent = node.parentElement;
      if (!parent) continue;
      if (isElementHiddenForDate(parent, containerRect)) continue;
      // Walk each character visually so CSS flexbox `order` & decoy off-screen spans are neutralized
      if (text.length > 60) {
        return '';
      }
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (!ch || /\s/.test(ch)) continue;
        try {
          const range = document.createRange();
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const rects = range.getClientRects();
          const r = rects && rects.length > 0 ? rects[0] : range.getBoundingClientRect();
          if (!r || r.width < 0.5 || r.height < 0.5) continue;
          if (
            r.right < containerRect.left - 4 ||
            r.left > containerRect.right + 4 ||
            r.bottom < containerRect.top - 4 ||
            r.top > containerRect.bottom + 4
          ) {
            continue;
          }
          glyphs.push({ ch, left: r.left, right: r.right, top: r.top, height: r.height });
        } catch {
          // ignore range errors
        }
      }
    }
    if (glyphs.length === 0) return '';
    glyphs.sort((a, b) => {
      const rowDiff = a.top - b.top;
      if (Math.abs(rowDiff) > Math.max(a.height, b.height) * 0.6) return rowDiff;
      return a.left - b.left;
    });
    let out = '';
    for (let i = 0; i < glyphs.length; i++) {
      const g = glyphs[i];
      if (i > 0) {
        const prev = glyphs[i - 1];
        const sameLine = Math.abs(g.top - prev.top) <= Math.max(g.height, prev.height) * 0.6;
        if (!sameLine || g.left - prev.right > 2.5) {
          out += ' ';
        }
      }
      out += g.ch;
    }
    return out.replace(/\s+/g, ' ').trim();
  }

  function resolveAriaLabelledByText(el) {
    const rawIds = el?.getAttribute?.('aria-labelledby');
    if (!rawIds) return '';
    const parts = [];
    for (const id of rawIds.split(/\s+/)) {
      if (!id) continue;
      const target = document.getElementById(id);
      if (!target) continue;
      const txt =
        readFacebookRenderedDateText(target) ||
        cleanInvisibleText(target.getAttribute('aria-label') || target.textContent || '').trim();
      if (txt) parts.push(txt);
    }
    return parts.join(' ').trim();
  }

  function readFacebookScriptCreationTime(postId) {
    if (!postId || String(postId).startsWith('fb_')) return null;
    const escaped = String(postId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const patterns = [
      new RegExp(`"(?:post_id|story_fbid)"\\s*:\\s*"?${escaped}"?[\\s\\S]{0,600}?"creation_time"\\s*:\\s*(\\d{9,11})`),
      new RegExp(`"creation_time"\\s*:\\s*(\\d{9,11})[\\s\\S]{0,600}?"(?:post_id|story_fbid)"\\s*:\\s*"?${escaped}"?`),
    ];
    for (const script of document.scripts) {
      if (script.src) continue;
      const content = script.textContent || '';
      if (!content.includes(postId) || !content.includes('creation_time')) continue;
      for (const re of patterns) {
        const m = re.exec(content);
        if (m) {
          const iso = safeDateIsoFromMs(Number(m[1]) * 1000);
          if (iso) return iso;
        }
      }
    }
    return null;
  }

  function parseFacebookDateCandidate(raw) {
    if (!raw) return null;
    const cleaned = cleanInvisibleText(String(raw))
      .replace(/[·•|]+/g, ' ')
      .replace(/\b(?:shared with|public|friends|only me|edited)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned || cleaned.length > 96) return null;
    // Handle "May 13 at 4:20 PM" / "December 20, 2026 at 10:15 AM"
    const normalized = cleaned.replace(/\s+at\s+(\d{1,2}:\d{2}(?:\s*[ap]m)?)/i, ' $1');
    return parseDateIso(normalized) || parseDateIso(cleaned);
  }

  function extractFacebookDateIso(unit, anchorEl, postId) {
    // 1. Explicit unix timestamps on DOM attributes
    const utimeEl = unit.querySelector?.('[data-utime], abbr[data-utime]');
    if (utimeEl) {
      const utime = parseDateIso(utimeEl.getAttribute('data-utime'));
      if (utime) return utime;
    }
    const dataFtRaw = unit.getAttribute?.('data-ft') || unit.querySelector?.('[data-ft]')?.getAttribute?.('data-ft') || '';
    if (dataFtRaw) {
      const pubMatch = /"publish_time"\s*:\s*"?(\d{9,11})"?/.exec(dataFtRaw);
      if (pubMatch) {
        const iso = safeDateIsoFromMs(Number(pubMatch[1]) * 1000);
        if (iso) return iso;
      }
    }

    // 2. Embedded Relay creation_time matched by real post ID (zero network requests)
    if (postId) {
      const scriptIso = readFacebookScriptCreationTime(postId);
      if (scriptIso) return scriptIso;
    }

    // 3. Collect timestamp candidates from anchor & post header area (skip comments and post body)
    const msgEl = unit.querySelector?.('[data-ad-preview="message"], [data-ad-comet-preview="message"], [data-ad-rendering-role="story_message"]');
    const isCommentOrBody = (el) => {
      if (!el || el.nodeType !== 1) return true;
      const closestArticle = el.closest('[role="article"]');
      if (closestArticle && closestArticle !== unit && isFacebookCommentNode(closestArticle)) return true;
      if (msgEl && msgEl.contains(el)) return true;
      if (el.closest('form, [data-ad-rendering-role="like_button"], [data-ad-rendering-role="comment_button"], [data-ad-rendering-role="share_button"]')) {
        return true;
      }
      return false;
    };

    const candidates = [];
    const pushFromEl = (el) => {
      if (!el) return;
      const lbl = el.getAttribute?.('aria-label') || el.getAttribute?.('title') || '';
      if (lbl) candidates.push(lbl);
      const labelledBy = resolveAriaLabelledByText(el);
      if (labelledBy) candidates.push(labelledBy);
      const rendered = readFacebookRenderedDateText(el);
      if (rendered && rendered.length <= 48) candidates.push(rendered);
      const txt = typeof el.innerText === 'string' ? el.innerText : el.textContent || '';
      if (txt && txt.length <= 48) candidates.push(txt);
      // SVG <text> or <title> timestamp fallback
      if (el.querySelectorAll) {
        for (const svgNode of el.querySelectorAll('svg title, svg text, svg[aria-label]')) {
          const sLbl = svgNode.getAttribute?.('aria-label') || svgNode.textContent || '';
          if (sLbl) candidates.push(sLbl);
        }
      }
    };

    if (anchorEl) pushFromEl(anchorEl);

    const tsNodes = unit.querySelectorAll(
      'abbr, time, [data-ad-rendering-role="meta"] a, [data-ad-rendering-role="meta"] span, a[href*="/posts/"], a[href*="/permalink"], a[href*="story_fbid="], a[href="#"], a[role="link"], span[role="link"], a[aria-label], span[aria-label], span[aria-labelledby]'
    );
    let checked = 0;
    for (const el of tsNodes) {
      if (checked >= 30) break;
      if (isCommentOrBody(el)) continue;
      if (el.tagName === 'A' && el.closest('h1, h2, h3, h4, [data-ad-rendering-role="profile_name"]')) continue;
      if (el.querySelector?.('img, video')) continue;
      checked++;
      pushFromEl(el);
    }

    for (const raw of candidates) {
      const iso = parseFacebookDateCandidate(raw);
      if (iso) return iso;
    }

    return '';
  }

  function countActionBarsInside(el, barSet) {
    let count = 0;
    for (const bar of barSet) {
      if (el.contains(bar)) {
        count++;
        if (count > 1) return count;
      }
    }
    return count;
  }

  function isolateFacebookCardFromAnchor(anchorEl, scope, barSet) {
    const preferred = anchorEl.closest?.('[aria-posinset], [data-pagelet^="FeedUnit_"]');
    if (
      preferred &&
      !isFacebookCommentNode(preferred) &&
      !hasFacebookCreateComposer(preferred) &&
      countActionBarsInside(preferred, barSet) <= 1
    ) {
      return preferred;
    }
    let cur = anchorEl;
    let best = anchorEl.parentElement || anchorEl;
    for (let depth = 0; depth < 12 && cur && cur.parentElement; depth++) {
      const parent = cur.parentElement;
      if (
        parent === scope ||
        parent.tagName === 'BODY' ||
        parent.getAttribute?.('role') === 'main' ||
        parent.getAttribute?.('role') === 'feed' ||
        (parent.getAttribute?.('data-pagelet') || '').startsWith('ProfileTimeline')
      ) {
        break;
      }
      if (parent.querySelector('h1, [role="tablist"]') || hasFacebookCreateComposer(parent)) {
        break;
      }
      if (countActionBarsInside(parent, barSet) > 1) {
        break;
      }
      const ids = new Set();
      for (const a of parent.querySelectorAll('a[href*="/posts/"], a[href*="/permalink"], a[href*="story_fbid="]')) {
        const parsed = parseFacebookPostUrl(a.getAttribute('href'), false);
        if (parsed) ids.add(parsed.id);
      }
      if (ids.size > 1) break;
      best = parent;
      cur = parent;
    }
    return best;
  }

  function collectTopLevelFacebookUnits(roots) {
    const candidates = [];
    for (const root of roots) {
      const scope =
        root.querySelector('[role="feed"], [data-pagelet^="ProfileTimeline"]') ||
        root.querySelector('[role="main"]') ||
        root;
      const actionBars = findFacebookActionBars(scope);
      const barSet = new Set(actionBars);

      // 1. Explicit feed unit wrappers (when single-post scoped)
      const explicitFound = scope.querySelectorAll(
        '[aria-posinset], [data-pagelet^="FeedUnit_"], [role="article"]'
      );
      for (const el of explicitFound) {
        if (isInsideFacebookDialogOrForm(el) || isFacebookCommentNode(el) || hasFacebookCreateComposer(el)) {
          continue;
        }
        if (el.querySelector('h1, [role="tablist"]')) continue;
        if (countActionBarsInside(el, barSet) > 1) continue;
        candidates.push(el);
      }

      // 2. Action-bar & story_message card isolation (works even when Comet omits role="article" & aria-posinset)
      for (const bar of actionBars) {
        const card = isolateFacebookCardFromAnchor(bar, scope, barSet);
        if (card && !hasFacebookCreateComposer(card) && !card.querySelector('h1, [role="tablist"]')) {
          candidates.push(card);
        }
      }

      const msgNodes = scope.querySelectorAll(
        '[data-ad-preview="message"], [data-ad-comet-preview="message"], [data-ad-rendering-role="story_message"]'
      );
      for (const msg of msgNodes) {
        if (isInsideFacebookDialogOrForm(msg)) continue;
        const card = isolateFacebookCardFromAnchor(msg, scope, barSet);
        if (card && !hasFacebookCreateComposer(card) && !card.querySelector('h1, [role="tablist"]')) {
          candidates.push(card);
        }
      }
    }

    const unique = Array.from(new Set(candidates));
    const set = new Set(unique);
    return unique.filter((el) => {
      let parent = el.parentElement;
      while (parent) {
        if (set.has(parent)) return false;
        parent = parent.parentElement;
      }
      return true;
    });
  }

  function findFacebookTimestampPlaceholder(unit) {
    const anchors = unit.querySelectorAll('a[href="#"]');
    for (const a of anchors) {
      if (isInsideFacebookDialogOrForm(a)) continue;
      if (
        a.closest(
          'h1, h2, h3, h4, [data-ad-rendering-role="profile_name"], [data-ad-rendering-role="like_button"], [data-ad-rendering-role="comment_button"], [data-ad-rendering-role="share_button"]'
        )
      ) {
        continue;
      }
      const closestArticle = a.closest('[role="article"]');
      if (closestArticle && closestArticle !== unit && isFacebookCommentNode(closestArticle)) continue;
      // Never touch avatar/icon links (those trigger Facebook's profile hovercard popovers)
      if (a.querySelector('img, svg, image')) continue;
      const rect = a.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      const label = cleanInvisibleText(a.getAttribute('aria-label') || a.getAttribute('title') || '').trim();
      const visText = readFacebookRenderedDateText(a) || cleanInvisibleText(typeof a.innerText === 'string' ? a.innerText : a.textContent || '').trim();
      if (visText.length > 40) continue;
      if (parseFacebookDateCandidate(label) || parseFacebookDateCandidate(visText) || parseFacebookDateCandidate(resolveAriaLabelledByText(a))) {
        return a;
      }
    }
    return null;
  }

  async function hydrateFacebookLazyLinks(units) {
    const hydrated = new Map();
    const touched = [];
    for (const unit of units) {
      // Skip units that already have a real post permalink
      if (pickFacebookLinkForUnit(unit, false)) continue;
      const tsAnchor = findFacebookTimestampPlaceholder(unit);
      if (!tsAnchor) continue;
      try {
        tsAnchor.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, cancelable: true }));
        tsAnchor.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true }));
        touched.push({ unit, anchor: tsAnchor });
      } catch {
        // ignore synthetic event errors
      }
    }
    if (touched.length === 0) return hydrated;

    await new Promise((resolve) => setTimeout(resolve, 140));

    for (const { unit, anchor } of touched) {
      try {
        const parsed = parseFacebookPostUrl(anchor.getAttribute('href'), true);
        if (parsed) {
          hydrated.set(unit, { a: anchor, ...parsed });
        } else {
          const picked = pickFacebookLinkForUnit(unit, false);
          if (picked) hydrated.set(unit, picked);
        }
      } finally {
        // Always dismiss any hover state/tooltip so nothing stays popped up on the page
        try {
          anchor.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, cancelable: true }));
          anchor.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false, cancelable: true }));
          anchor.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, cancelable: true }));
          anchor.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false, cancelable: true }));
        } catch {
          // ignore synthetic event errors
        }
      }
    }
    return hydrated;
  }

  function buildFacebookItem(unit, picked) {
    const text = extractFacebookMessage(unit);
    const img = Array.from(unit.querySelectorAll('img')).find((el) => isFacebookMediaImg(el, unit));
    const thumbnailUrl = safeThumbUrl(img);
    const publishedAt = extractFacebookDateIso(unit, picked.a, picked.id);
    const hasVideo = Boolean(unit.querySelector('video')) || picked.mediaHint === 'video';
    return {
      platform: 'facebook',
      externalKey: picked.externalKey || `url:${picked.url}`,
      externalId: picked.id,
      externalUrl: picked.url,
      title: text.replace(/\s+/g, ' ').slice(0, 90) || `Facebook Post ${picked.id}`,
      excerpt: text,
      thumbnailUrl: thumbnailUrl || undefined,
      mediaType: hasVideo ? 'video' : thumbnailUrl ? 'image' : 'text',
      platformStatus: 'published',
      metrics: extractFacebookMetrics(unit, unit.innerText || unit.textContent),
      publishedAt,
    };
  }

  function buildFacebookHashFallback(unit, pageCanonicalUrl, msg) {
    const mediaImg = Array.from(unit.querySelectorAll('img')).find((el) => isFacebookMediaImg(el, unit));
    const mediaHintSrc = mediaImg?.currentSrc || mediaImg?.getAttribute('src') || '';
    const dateHint = extractFacebookDateIso(unit, null, null);
    const seed = `${pageCanonicalUrl}:${msg.slice(0, 240)}:${mediaHintSrc.slice(-64)}:${dateHint}`;
    const hashId = hashTextKey(seed);
    return {
      a: null,
      url: pageCanonicalUrl,
      id: `fb_${hashId}`,
      externalKey: `fb:${pageCanonicalUrl}:${hashId}`,
      mediaHint: unit.querySelector('video') ? 'video' : null,
    };
  }

  async function extractFacebook() {
    const items = [];
    const roots = collectSyncRoots(document);
    const units = collectTopLevelFacebookUnits(roots);

    const hydratedLinks = units.length > 0 ? await hydrateFacebookLazyLinks(units) : new Map();

    const pageCanonicalUrl = `${window.location.origin}${window.location.pathname.replace(/\/+$/, '')}`;

    // Pass 1: isolated top-level timeline units (covers text-only, photo, video, and shared posts)
    for (const unit of units) {
      const msg = extractFacebookMessage(unit);
      let picked = hydratedLinks.get(unit) || pickFacebookLinkForUnit(unit, true);
      if (!picked) {
        const hasActionBar = hasFacebookActionBar(unit);
        const hasPostMedia = Boolean(
          unit.querySelector('video') ||
            Array.from(unit.querySelectorAll('img')).some((el) => isFacebookMediaImg(el, unit))
        );
        if (!hasActionBar && msg.length < 10) continue;
        if (msg.length < 1 && !hasPostMedia) continue;
        picked = buildFacebookHashFallback(unit, pageCanonicalUrl, msg);
      } else if (!msg && !unit.querySelector('video') && !Array.from(unit.querySelectorAll('img')).some((el) => isFacebookMediaImg(el, unit))) {
        // Ignore non-post header/nav links that carry neither message nor post media
        if (!hasFacebookActionBar(unit)) continue;
      }
      items.push(buildFacebookItem(unit, picked));
    }

    // Pass 2: direct post/permalink/share links inside [role="main"] if Pass 1 found nothing
    if (items.length === 0) {
      for (const root of roots) {
        const scope = root.querySelector('[role="feed"], [data-pagelet^="ProfileTimeline"]') || root.querySelector('[role="main"]') || root;
        const barSet = new Set(findFacebookActionBars(scope));
        for (const a of scope.querySelectorAll('a[href*="/posts/"], a[href*="/permalink"], a[href*="story_fbid="], a[href*="/share/"]')) {
          const parsed = parseFacebookPostUrl(a.getAttribute('href'), false);
          if (!parsed) continue;
          const unit = isolateFacebookCardFromAnchor(a, scope, barSet);
          items.push(buildFacebookItem(unit, { a, ...parsed }));
        }
      }
    }

    // Pass 3: message blocks (including text-only posts whose permalinks stayed "#")
    if (items.length === 0) {
      for (const root of roots) {
        const scope = root.querySelector('[role="main"]') || root;
        const barSet = new Set(findFacebookActionBars(scope));
        for (const msgEl of scope.querySelectorAll('[data-ad-preview="message"], [data-ad-comet-preview="message"], [data-ad-rendering-role="story_message"]')) {
          if (isInsideFacebookDialogOrForm(msgEl)) continue;
          const unit = isolateFacebookCardFromAnchor(msgEl, scope, barSet);
          const msg = extractFacebookMessage(unit);
          if (!msg) continue;
          const picked = pickFacebookLinkForUnit(unit, true) || buildFacebookHashFallback(unit, pageCanonicalUrl, msg);
          items.push(buildFacebookItem(unit, picked));
        }
      }
    }

    // Pass 4: videos/reels strictly inside feed/timeline (NEVER scan profile sidebar /photo/ grid!)
    if (items.length === 0) {
      for (const root of roots) {
        const scope = root.querySelector('[role="feed"], [data-pagelet^="ProfileTimeline"]');
        if (!scope) continue;
        const barSet = new Set(findFacebookActionBars(scope));
        for (const a of scope.querySelectorAll('a[href*="/videos/"], a[href*="/reel/"], a[href*="/watch"]')) {
          const parsed = parseFacebookPostUrl(a.getAttribute('href'), true);
          if (!parsed) continue;
          const unit = isolateFacebookCardFromAnchor(a, scope, barSet);
          items.push(buildFacebookItem(unit, { a, ...parsed }));
        }
      }
    }

    return items;
  }

  function extractChineseCreatorList(platform, linkSelector, idRegex, urlPrefix, viewKeywords) {
    const items = [];
    for (const a of document.querySelectorAll(linkSelector)) {
      const url = safeHttpsUrl(a.getAttribute('href'));
      if (!url) continue;
      const canonical = url.split('?')[0];
      const match = idRegex.exec(canonical);
      if (!match) continue;
      const card =
        a.closest('tr, .note-card, .note, .article-card, .weui-desktop-mass__item, .publish_item, [class*="note-item"], [class*="video-card"], [class*="archive-item"], [class*="mass-item"], [class*="item"]') ||
        a.parentElement ||
        a;
      const cardText = card.textContent || '';
      const img = card.querySelector('img');
      const titleEl = card.querySelector('.title, [class*="title"], h3, h4, a');
      const title = cleanText(titleEl?.textContent || img?.getAttribute('alt') || cardText, 100);
      const timeEl = card.querySelector('time[datetime], [class*="time"], [class*="date"]');
      const publishedAt =
        parseDateIso(timeEl?.getAttribute?.('datetime') || timeEl?.textContent) ||
        parseDateIso(cardText) ||
        (platform === 'douyin' ? decodeTikTokStyleSnowflakeIso(match[1]) : null) ||
        '';
      items.push({
        platform,
        externalKey: `url:${canonical}`,
        externalId: match[1],
        externalUrl: canonical || `${urlPrefix}${match[1]}`,
        title: title || `${platform} ${match[1]}`,
        excerpt: cleanPreviewText(cardText, 1200),
        thumbnailUrl: safeThumbUrl(img) || undefined,
        mediaType: platform === 'douyin' || platform === 'bilibili' ? 'video' : 'image',
        platformStatus: 'published',
        metrics: {
          views: extractMetricByKeywords(cardText, viewKeywords),
          likes: extractMetricByKeywords(cardText, ['点赞', '赞', '在看', 'like']),
          comments: extractMetricByKeywords(cardText, ['评论', 'comment']),
          shares: extractMetricByKeywords(cardText, ['分享', '转发', 'share']),
        },
        publishedAt,
      });
    }
    return items;
  }

  function decodeMongoObjectIdIso(hexId) {
    if (!/^[a-f0-9]{24}$/i.test(String(hexId || ''))) return null;
    const sec = parseInt(String(hexId).slice(0, 8), 16);
    if (!Number.isFinite(sec)) return null;
    return safeDateIsoFromMs(sec * 1000);
  }

  function extractXhsBackgroundUrl(el) {
    if (!el) return null;
    const candidates = [el, ...(el.querySelectorAll ? Array.from(el.querySelectorAll('[style*="background" i], [class*="cover" i], [class*="media" i], [class*="thumb" i], [class*="poster" i]')).slice(0, 12) : [])];
    for (const node of candidates) {
      let bg = node.getAttribute?.('style') || '';
      if (!/url\(/i.test(bg)) {
        try {
          bg = window.getComputedStyle(node).backgroundImage || '';
        } catch {
          bg = '';
        }
      }
      const m = /url\(["']?([^"')]+)["']?\)/i.exec(bg);
      if (!m) continue;
      const url = safeHttpsUrl(m[1]);
      if (!url || /avatar|emoji|icon|logo|1x1|data:/i.test(url)) continue;
      const r = node.getBoundingClientRect ? node.getBoundingClientRect() : { width: 0, height: 0 };
      if (r.width === 0 || (r.width >= 40 && r.height >= 40)) {
        return url;
      }
    }
    return null;
  }

  function extractXhsNoteIdFromCard(card) {
    const attrs = ['data-note-id', 'data-id', 'data-impression', 'data-track-info', 'data-row-key'];
    const readFromEl = (el) => {
      if (!el || !el.getAttribute) return null;
      for (const attr of attrs) {
        const val = el.getAttribute(attr) || '';
        if (!val) continue;
        if (/^[a-f0-9]{24}$/i.test(val.trim())) return val.trim();
        const m = /"(?:note_?id|target_?id|id)"\s*:\s*"([a-f0-9]{24})"/i.exec(val) || /\b([a-f0-9]{24})\b/i.exec(val);
        if (m) return m[1];
      }
      return null;
    };
    const direct = readFromEl(card);
    if (direct) return direct;
    for (const attr of attrs) {
      const found = readFromEl(card.querySelector?.(`[${attr}]`));
      if (found) return found;
    }
    let anc = card.parentElement;
    for (let d = 0; d < 3 && anc && anc.nodeType === 1; d++) {
      if (anc.tagName === 'BODY' || anc.tagName === 'HTML' || anc.tagName === 'MAIN') break;
      if (countXhsActionMarkers(anc) > 1) break;
      const found = readFromEl(anc);
      if (found) return found;
      anc = anc.parentElement;
    }
    const link = card.querySelector?.('a[href*="/explore/"], a[href*="/discovery/item/"], a[href*="/note/"], a[href*="noteId="]');
    if (link) {
      const href = link.getAttribute('href') || '';
      const lm = /\/(?:explore|discovery\/item|note)\/([a-zA-Z0-9]{12,})/.exec(href) || /[?&]note(?:_?id|Id)=([a-zA-Z0-9]{12,})/.exec(href);
      if (lm) return lm[1];
    }
    // Check image src and background-image for embedded 24-hex note ID if present
    for (const img of card.querySelectorAll?.('img') || []) {
      const src = img.currentSrc || img.getAttribute('src') || '';
      const im = /\/([a-f0-9]{24})(?:[._!?/]|$)/i.exec(src);
      if (im) return im[1];
    }
    const bgUrl = extractXhsBackgroundUrl(card);
    if (bgUrl) {
      const bm = /\/([a-f0-9]{24})(?:[._!?/]|$)/i.exec(bgUrl);
      if (bm) return bm[1];
    }
    return null;
  }

  function isXhsUiNoiseLine(line) {
    const s = String(line || '').trim();
    if (!s) return true;
    if (
      /^(?:编辑|删除|数据|查看数据|分析|置顶|取消置顶|权限设置|设为仅自己可见|设为公开|仅自己可见|公开|好友可见|查看|推广|薯条|更多|分享|已发布|审核中|未通过|草稿|草稿箱|定时发布|图文|视频|全部|全部笔记|笔记管理|发布笔记|发布于|编辑于|创建于|定时于|更新于|今天|昨天|前天|edit|delete|analytics|data|pin|unpin|more|published|posted|draft|under review|private|public|all|notes)$/i.test(
        s
      )
    ) {
      return true;
    }
    if (/^全部\s*\d+$/.test(s)) return true;
    if (/^(?:发布于|编辑于|创建于|定时于|更新于|published|posted)\s*[:：]?\s*(?:\d|今天|昨天|前天|[a-z]{3})/i.test(s)) return true;
    if (/^\d{4}[-/年.]\d{1,2}[-/月.]\d{1,2}/.test(s) && s.length <= 32) return true;
    if (/^\d{1,2}[-/]\d{1,2}(?:\s+\d{1,2}:\d{2})?$/.test(s)) return true;
    if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(s)) return true;
    if (/^(?:今天|昨天|前天)\s*\d{1,2}:\d{2}$/.test(s)) return true;
    if (/^\d+(?:\.\d+)?[kKmMwW万亿]?$/.test(s)) return true;
    if (/^(?:观看|阅读|浏览|点赞|赞|评论|收藏|分享|转发|涨粉|点击|曝光|views?|likes?|comments?|shares?|collects?)\s*[:：]?\s*\d/i.test(s)) {
      return true;
    }
    return false;
  }

  function extractXhsTitleFromCard(card) {
    const preferred = card.querySelectorAll(
      '.note-title, .info-title, .content-title, .title, [class*="title" i], h3, h4, a[href*="/explore/"], a[href*="/discovery/item/"], a'
    );
    for (const el of preferred) {
      if (el.closest('nav, header, [class*="tab" i], [class*="sidebar" i], [class*="menu" i]')) continue;
      const txt = cleanText(el.textContent, 120);
      if (txt && txt.length >= 2 && !isXhsUiNoiseLine(txt)) return txt;
    }
    const rawLines = String(card.innerText || card.textContent || '')
      .split(/\r?\n+/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 2 && !isXhsUiNoiseLine(l));
    if (rawLines.length > 0) return cleanText(rawLines[0], 120);
    const imgAlt = cleanText(card.querySelector?.('img')?.getAttribute?.('alt'), 120);
    if (imgAlt && !isXhsUiNoiseLine(imgAlt)) return imgAlt;
    return '';
  }

  function extractXhsMetricsFromCard(card, cardText) {
    let views = extractMetricByKeywords(cardText, ['观看', '阅读', '浏览', '曝光', 'views?', 'reads?']);
    let likes = extractMetricByKeywords(cardText, ['点赞', '赞', 'likes?']);
    let comments = extractMetricByKeywords(cardText, ['评论', 'comments?']);
    let shares = extractMetricByKeywords(cardText, ['分享', '转发', 'shares?']);

    // Icon-only metric row fallback (XHS note-manager shows 5 compact numbers: views, comments, likes, collects, shares)
    if (views === 0 && likes === 0 && comments === 0 && shares === 0) {
      const iconRow = card.querySelector?.(
        '.icon_list, .data-info, .stats, .metrics, [class*="icon_list" i], [class*="icon-list" i], [class*="iconList"], [class*="data-list" i], [class*="note-data" i], [class*="note-card__stat" i], [class*="note-card__metric" i], [class*="note-card__footer" i], [class*="note-card__data" i], [class*="stat" i], [class*="metric" i], [class*="count" i]'
      );
      const readNums = (container) => {
        const list = [];
        if (!container) return list;
        for (const el of container.querySelectorAll('span, div, em, i, p')) {
          if (el.children.length > 0) continue;
          const t = (el.textContent || '').trim();
          if (/^\d+(?:\.\d+)?\s*(?:万|亿|[kKmMwW])?$/.test(t)) {
            list.push(parseCompactCount(t));
          }
        }
        return list;
      };
      let nums = readNums(iconRow);
      if (nums.length < 3) {
        // Fallback: leaf numeric tokens anywhere inside the card (excludes durations like 00:42 and dates like 2026-12-25 13:44)
        nums = readNums(card);
      }
      if (nums.length >= 3) {
        views = nums[0] || 0;
        comments = nums[1] || 0;
        likes = nums[2] || 0;
        shares = nums[4] || 0;
      }
    }
    return { views, likes, comments, shares };
  }

  function parseXhsDateText(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    if (/今天|today/i.test(s)) {
      const d = new Date();
      const hm = /(\d{1,2}):(\d{2})/.exec(s);
      if (hm) d.setHours(Number(hm[1]), Number(hm[2]), 0, 0);
      return d.toISOString();
    }
    return parseDateIso(s);
  }

  function buildXhsItemFromCard(card, pageCanonicalUrl, forcedUrl, forcedId) {
    const rawText = String(card.innerText || card.textContent || '');
    const title = extractXhsTitleFromCard(card);
    const noteId = forcedId || extractXhsNoteIdFromCard(card);
    const imgs = Array.from(card.querySelectorAll?.('img') || []).filter((img) => {
      const src = img.currentSrc || img.getAttribute('src') || '';
      if (!src || /avatar|emoji|icon|logo|1x1/i.test(src)) return false;
      const r = img.getBoundingClientRect();
      return r.width === 0 || (r.width >= 40 && r.height >= 40);
    });
    const thumbImg = imgs[0] || null;
    const thumbnailUrl = safeThumbUrl(thumbImg) || extractXhsBackgroundUrl(card);
    const timeEl = card.querySelector?.('time[datetime], .time, .date, [class*="time" i], [class*="date" i]');
    const dateLineMatch =
      /(?:发布于|编辑于|创建于|published|posted)\s*[:：]?\s*([^\n]{2,36})/i.exec(rawText) ||
      /(\d{4}[-/年.]\d{1,2}[-/月.]\d{1,2}(?:日)?(?:\s+\d{1,2}:\d{2})?)/.exec(rawText) ||
      /((?:今天|昨天|前天)\s*\d{1,2}:\d{2})/.exec(rawText);
    const publishedAt =
      parseXhsDateText(timeEl?.getAttribute?.('datetime') || timeEl?.textContent) ||
      (dateLineMatch ? parseXhsDateText(dateLineMatch[1]) : null) ||
      parseXhsDateText(rawText) ||
      decodeMongoObjectIdIso(noteId) ||
      '';

    const hashSeed = `${pageCanonicalUrl}:${title.slice(0, 120)}:${publishedAt}:${(thumbnailUrl || '').slice(-48)}`;
    const hashId = hashTextKey(hashSeed);
    const finalId = noteId || `xhs_${hashId}`;
    const externalUrl =
      forcedUrl ||
      (noteId && /^[a-zA-Z0-9]{12,}$/.test(noteId)
        ? `https://www.xiaohongshu.com/explore/${noteId}`
        : pageCanonicalUrl);
    const externalKey =
      forcedUrl || (noteId && /^[a-zA-Z0-9]{12,}$/.test(noteId))
        ? `url:${externalUrl}`
        : `xhs:${pageCanonicalUrl}:${hashId}`;

    const hasDurationBadge = rawText
      .split(/\r?\n+/)
      .some((l) => /^\d{1,2}:\d{2}(?::\d{2})?$/.test(l.trim()));
    const isVideo = Boolean(
      hasDurationBadge ||
        card.querySelector?.('video, [class*="video-icon" i], [class*="play-icon" i], [class*="duration" i]')
    );
    const cleanBodyLines = rawText
      .split(/\r?\n+/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 2 && !isXhsUiNoiseLine(l));
    const excerpt = cleanPreviewText(cleanBodyLines.join('\n') || title, 1200);

    return {
      platform: 'xiaohongshu',
      externalKey,
      externalId: finalId,
      externalUrl,
      title: title || `Xiaohongshu Note ${finalId}`,
      excerpt,
      thumbnailUrl: thumbnailUrl || undefined,
      mediaType: isVideo ? 'video' : thumbnailUrl ? 'image' : 'text',
      platformStatus: 'published',
      metrics: extractXhsMetricsFromCard(card, rawText),
      publishedAt,
    };
  }

  function isXhsDateAnchorText(t) {
    return (
      /^(?:发布于|编辑于|published|posted)/i.test(t) ||
      /\d{4}[-/年.]\d{1,2}[-/月.]\d{1,2}/.test(t) ||
      /^(?:今天|昨天|前天)\s*\d{1,2}:\d{2}/.test(t) ||
      /^\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2}$/.test(t)
    );
  }

  function countXhsActionMarkers(el) {
    let count = 0;
    for (const node of el.querySelectorAll('span, div, p, button, a')) {
      if (node.children.length > 0) continue;
      const t = (node.textContent || '').trim();
      if (isXhsDateAnchorText(t)) {
        count++;
        if (count > 1) return count;
      }
    }
    return count;
  }

  function countXhsEditButtons(el) {
    let count = 0;
    for (const node of el.querySelectorAll('span, div, p, button, a')) {
      if (node.children.length > 0) continue;
      const t = (node.textContent || '').trim();
      if (/^(?:编辑|Edit)$/i.test(t)) {
        count++;
        if (count > 1) return count;
      }
    }
    return count;
  }

  function hasXhsCardMedia(el) {
    if (el.querySelector?.('img, video')) return true;
    return Boolean(extractXhsBackgroundUrl(el));
  }

  function isXhsBemSubElement(el) {
    const cls = typeof el?.className === 'string' ? el.className : '';
    if (!cls) return false;
    return /(?:note[-_]?card|note[-_]?item|note[-_]?list[-_]?item|note[-_]?wrapper)__[a-z0-9_-]+/i.test(cls);
  }

  function extractXiaohongshu() {
    const items = [];
    const roots = collectSyncRoots(document);
    const pageCanonicalUrl = `${window.location.origin}${window.location.pathname.replace(/\/+$/, '')}`;
    const isCreatorPage = /creator\.(?:xiaohongshu|rednote)\.com/i.test(window.location.hostname);

    // Pass 1: standard /explore/ or /discovery/item/ links across all shadow roots & accessible iframes
    for (const root of roots) {
      for (const a of root.querySelectorAll('a[href*="/explore/"], a[href*="/discovery/item/"], a[href*="/note/"]')) {
        const url = safeHttpsUrl(a.getAttribute('href'));
        if (!url) continue;
        const canonical = url.split('?')[0];
        const match = /\/(?:explore|discovery\/item|note)\/([a-zA-Z0-9]{12,})/.exec(canonical);
        if (!match) continue;
        const card =
          a.closest('.note, .note-card, [class*="note-card" i], [class*="noteCard"], [class*="note-item" i], [class*="noteItem"], section, li, tr') ||
          a.parentElement ||
          a;
        items.push(buildXhsItemFromCard(card, pageCanonicalUrl, canonical, match[1]));
      }
    }

    // Pass 2: Xiaohongshu creator note-manager card ROOTS (skip BEM __child sub-elements like note-card__body)
    if (items.length === 0) {
      const cardCandidates = [];
      for (const root of roots) {
        const els = root.querySelectorAll(
          '.note-card, .note, [class*="note-card" i], [class*="note_card" i], [class*="noteCard"], [class*="note-item" i], [class*="note_item" i], [class*="noteItem"], [class*="note-list-item" i], [class*="note-wrapper" i], [class*="content-item" i], [class*="content-card" i], [data-note-id], [data-impression*="note"]'
        );
        for (const el of els) {
          if (isXhsBemSubElement(el)) continue;
          if (el.closest('nav, header, [class*="sidebar" i], [class*="menu" i], [class*="tab-bar" i], [class*="tabs" i]')) {
            continue;
          }
          if (el.querySelector('h1, [role="tablist"]')) continue;
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0 && (r.width < 120 || r.height < 48)) continue;
          const txt = (el.textContent || '').trim();
          if (!txt || txt.length < 4) continue;
          if (countXhsActionMarkers(el) > 1 || countXhsEditButtons(el) > 1) continue;
          cardCandidates.push(el);
        }
      }
      // Keep innermost non-BEM single-note card roots (never list containers wrapping multiple notes)
      const candSet = new Set(cardCandidates);
      const singleCards = cardCandidates.filter((el) => {
        for (const other of cardCandidates) {
          if (other !== el && el.contains(other)) return false;
        }
        return candSet.has(el);
      });
      for (const card of singleCards) {
        const txt = (card.textContent || '').trim();
        const hasMediaOrMeta = Boolean(
          hasXhsCardMedia(card) ||
            card.querySelector('time, [class*="time" i], [class*="date" i], [class*="title" i]')
        );
        const hasActionOrDate =
          /发布于|编辑|删除|置顶|权限设置|观看|阅读|浏览|点赞|评论|收藏|分享|已发布|Published|Posted|Edit|Delete|Analytics|\d{4}[-/年.]\d{1,2}[-/月.]\d{1,2}|(?:今天|昨天)\s*\d{1,2}:\d{2}/i.test(
            txt
          ) || Boolean(extractXhsNoteIdFromCard(card));
        if (!hasMediaOrMeta || !hasActionOrDate) continue;
        if (isCreatorPage && /^(?:全部|全部\s*\d+|全部笔记|草稿箱|已发布|审核中|未通过|笔记管理|发布笔记)$/.test(txt)) {
          continue;
        }
        items.push(buildXhsItemFromCard(card, pageCanonicalUrl, null, null));
      }
    }

    // Pass 3: structural fallback using broadened date/publish anchors (works even when hover-only edit/delete buttons are hidden)
    if (items.length === 0) {
      const seenCards = new Set();
      for (const root of roots) {
        const anchors = [];
        for (const el of root.querySelectorAll('span, div, p, time, button, a')) {
          if (el.children.length > 0) continue;
          if (el.closest('nav, header, [class*="sidebar" i], [class*="menu" i]')) continue;
          const t = (el.textContent || '').trim();
          if (isXhsDateAnchorText(t)) anchors.push(el);
        }
        for (const anchor of anchors) {
          let cur = anchor;
          let best = null;
          for (let d = 0; d < 10 && cur && cur.parentElement && cur.parentElement.nodeType === 1; d++) {
            const p = cur.parentElement;
            if (p.tagName === 'BODY' || p.tagName === 'HTML' || p.tagName === 'MAIN') break;
            if (p.querySelector('h1, nav, [role="tablist"]')) break;
            if (countXhsActionMarkers(p) > 1 || countXhsEditButtons(p) > 1) break;
            const pTxt = p.textContent || '';
            const hasMediaAndTitle = Boolean(hasXhsCardMedia(p) && extractXhsTitleFromCard(p));
            const hasActionPair = Boolean(
              /(?:编辑|Edit)/i.test(pTxt) && /(?:删除|Delete|权限设置|置顶)/i.test(pTxt)
            );
            if (hasMediaAndTitle || hasActionPair) best = p;
            cur = p;
          }
          if (!best || seenCards.has(best)) continue;
          seenCards.add(best);
          items.push(buildXhsItemFromCard(best, pageCanonicalUrl, null, null));
        }
      }
    }

    // Pass 4: action-button anchored structural fallback (finds note cards even without a recognizable date label)
    if (items.length === 0) {
      const seenCards = new Set();
      for (const root of roots) {
        const editAnchors = [];
        for (const el of root.querySelectorAll('span, div, p, button, a')) {
          if (el.children.length > 0) continue;
          if (el.closest('nav, header, [class*="sidebar" i], [class*="menu" i]')) continue;
          const t = (el.textContent || '').trim();
          if (/^(?:编辑|删除|权限设置|Edit|Delete)$/i.test(t)) editAnchors.push(el);
        }
        for (const anchor of editAnchors) {
          let cur = anchor;
          let best = null;
          for (let d = 0; d < 9 && cur && cur.parentElement && cur.parentElement.nodeType === 1; d++) {
            const p = cur.parentElement;
            if (p.tagName === 'BODY' || p.tagName === 'HTML' || p.tagName === 'MAIN') break;
            if (p.querySelector('h1, nav, [role="tablist"]')) break;
            if (countXhsEditButtons(p) > 1) break;
            const pTxt = p.textContent || '';
            const actionCount = [
              /编辑|Edit/i.test(pTxt),
              /删除|Delete/i.test(pTxt),
              /权限设置|置顶|Pin/i.test(pTxt),
              /数据|分析|Analytics/i.test(pTxt),
            ].filter(Boolean).length;
            if (hasXhsCardMedia(p) || actionCount >= 2) {
              best = p;
            }
            cur = p;
          }
          if (!best || seenCards.has(best)) continue;
          seenCards.add(best);
          const title = extractXhsTitleFromCard(best);
          if (!title && !hasXhsCardMedia(best)) continue;
          items.push(buildXhsItemFromCard(best, pageCanonicalUrl, null, null));
        }
      }
    }

    return items;
  }

  function extractDouyinItemIdFromCard(card) {
    const attrs = [
      'data-aweme-id',
      'data-item-id',
      'data-video-id',
      'data-note-id',
      'data-e2e-aweme-id',
      'data-id',
      'data-row-key',
      'data-impression',
      'data-track-info',
    ];
    for (const attr of attrs) {
      const val = card.getAttribute?.(attr) || card.querySelector?.(`[${attr}]`)?.getAttribute?.(attr) || '';
      if (!val) continue;
      if (/^\d{16,22}$/.test(val.trim())) return val.trim();
      const m =
        /"(?:item_?id|aweme_?id|group_?id|video_?id)"\s*:\s*"?(\d{12,22})"?/i.exec(val) ||
        /\b(\d{18,20})\b/.exec(val);
      if (m) return m[1];
    }
    let anc = card.parentElement;
    for (let d = 0; d < 3 && anc; d++) {
      if (anc.tagName === 'BODY' || anc.tagName === 'HTML' || anc.tagName === 'MAIN') break;
      if (countDouyinDateMarkers(anc) > 1) break;
      for (const attr of attrs) {
        const val = anc.getAttribute?.(attr) || '';
        if (!val) continue;
        if (/^\d{16,22}$/.test(val.trim())) return val.trim();
        const m =
          /"(?:item_?id|aweme_?id|group_?id|video_?id)"\s*:\s*"?(\d{12,22})"?/i.exec(val) ||
          /\b(\d{18,20})\b/.exec(val);
        if (m) return m[1];
      }
      anc = anc.parentElement;
    }
    const link = card.querySelector?.(
      'a[href*="/video/"], a[href*="/note/"], a[href*="item_id="], a[href*="aweme_id="], a[href*="modal_id="]'
    );
    if (link) {
      const href = link.getAttribute('href') || '';
      const lm =
        /\/(?:video|note)\/(\d{8,})/.exec(href) ||
        /[?&](?:item_?id|aweme_?id|modal_?id)=(\d{8,})/i.exec(href);
      if (lm) return lm[1];
    }
    return null;
  }

  function isDouyinUiNoiseLine(line) {
    const s = String(line || '').trim();
    if (!s) return true;
    if (
      /^(?:编辑|编辑作品|删除|删除作品|数据|作品数据|分析|置顶|取消置顶|权限设置|设为仅自己可见|设为公开|查看|查看详情|查看数据|推广|投抖\+|DOU\+|抖\+|更多|分享|已发布|作品已发布|审核中|未通过|审核未通过|仅自己可见|好友可见|公开|所有人可见|草稿|定时发布|图文|视频|全部作品|内容管理|发布作品|作品管理|高清|同步至|已同步|共\s*\d+\s*个作品|edit|delete|analytics|data|pin|unpin|more|published|draft|under review|private|upload)$/i.test(
        s
      )
    ) {
      return true;
    }
    if (/^(?:发布于|编辑于|创建于|定时于|更新于|published|posted)\s*[:：]?\s*\d/i.test(s)) return true;
    if (/^\d{4}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}/.test(s) && s.length <= 32) return true;
    if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(s)) return true;
    if (/^\d+(?:\.\d+)?[kKmMwW万亿]?$/.test(s)) return true;
    if (
      /^(?:播放|播放量|浏览|阅读|观看|点赞|赞|获赞|评论|收藏|分享|转发|完播率|涨粉|点击|views?|plays?|likes?|comments?|shares?|collects?)\s*[:：]?\s*\d/i.test(
        s
      )
    ) {
      return true;
    }
    if (/^(?:播放|播放量|浏览|点赞|评论|收藏|分享|转发|完播率|平均播放时长|5s完播率|主页访问|新增粉丝)$/.test(s)) {
      return true;
    }
    return false;
  }

  function extractDouyinTitleFromCard(card) {
    const preferred = card.querySelectorAll(
      '.info-title-text, .video-title, .card-title, .title, [class*="title" i], h3, h4, a[href*="/video/"], a[href*="/note/"]'
    );
    for (const el of preferred) {
      if (el.closest('nav, header, [class*="tab" i], [class*="sidebar" i]')) continue;
      const txt = cleanText(el.textContent, 120);
      if (txt && txt.length >= 2 && !isDouyinUiNoiseLine(txt)) return txt;
    }
    const rawLines = String(card.innerText || card.textContent || '')
      .split(/\r?\n+/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 2 && !isDouyinUiNoiseLine(l));
    if (rawLines.length > 0) return cleanText(rawLines[0], 120);
    const imgAlt = cleanText(card.querySelector?.('img')?.getAttribute?.('alt'), 120);
    if (imgAlt && !isDouyinUiNoiseLine(imgAlt)) return imgAlt;
    return '';
  }

  function extractDouyinMetricsFromCard(card, rawText) {
    let views = extractMetricByKeywords(rawText, ['播放量', '播放', '浏览', '阅读', '观看', 'views?', 'plays?']);
    let likes = extractMetricByKeywords(rawText, ['点赞', '获赞', '赞', 'likes?']);
    let comments = extractMetricByKeywords(rawText, ['评论', 'comments?']);
    let shares = extractMetricByKeywords(rawText, ['分享', '转发', 'shares?']);

    if (views === 0 && likes === 0 && comments === 0 && shares === 0) {
      const labeledChunks = Array.from(card.querySelectorAll('[aria-label], [title]'))
        .map((el) => `${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''}`)
        .filter((s) => /播放|浏览|点赞|赞|评论|分享|转发|view|play|like|comment|share/i.test(s))
        .join(' ');
      if (labeledChunks) {
        views = extractMetricByKeywords(labeledChunks, ['播放量', '播放', '浏览', '观看', 'views?', 'plays?']);
        likes = extractMetricByKeywords(labeledChunks, ['点赞', '获赞', '赞', 'likes?']);
        comments = extractMetricByKeywords(labeledChunks, ['评论', 'comments?']);
        shares = extractMetricByKeywords(labeledChunks, ['分享', '转发', 'shares?']);
      }
    }

    // Icon-only metric row fallback (typical Douyin creator order: views, likes, comments, shares)
    if (views === 0 && likes === 0 && comments === 0 && shares === 0) {
      const metricRow = card.querySelector?.(
        '[class*="info-figure"], [class*="video-data"], [class*="metric"], [class*="data-info"], [class*="stat"], [class*="icon-list"], [class*="op-info"]'
      );
      if (metricRow) {
        const nums = [];
        for (const el of metricRow.querySelectorAll('span, div')) {
          if (el.children.length > 0) continue;
          const t = (el.textContent || '').trim();
          if (/^\d+(?:\.\d+)?\s*(?:万|亿|[kKmMwW])?$/.test(t)) {
            nums.push(parseCompactCount(t));
          }
        }
        if (nums.length >= 3) {
          views = nums[0] || 0;
          likes = nums[1] || 0;
          comments = nums[2] || 0;
          shares = nums[3] || 0;
        }
      }
    }
    return { views, likes, comments, shares };
  }

  function detectDouyinStatusFromCard(rawText) {
    const lines = String(rawText || '')
      .split(/\r?\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of lines) {
      if (/^(?:草稿|定时发布)$/.test(line)) return 'draft';
      if (/^(?:仅自己可见)$/.test(line)) return 'private';
      if (/^(?:审核中|未通过|审核未通过)$/.test(line)) return 'under_review';
    }
    return 'published';
  }

  function countDouyinDateMarkers(el) {
    let count = 0;
    for (const node of el.querySelectorAll('span, div, p, time, a')) {
      if (node.children.length > 0) continue;
      const t = (node.textContent || '').trim();
      if (
        /^(?:发布于\s*\d|Published\s+\d)/i.test(t) ||
        /\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日/.test(t) ||
        /\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(t)
      ) {
        count++;
        if (count > 1) return count;
      }
    }
    return count;
  }

  function buildDouyinItemFromCard(card, pageCanonicalUrl, forcedUrl, forcedId) {
    const rawText = String(card.innerText || card.textContent || '');
    const title = extractDouyinTitleFromCard(card);
    const itemId = forcedId || extractDouyinItemIdFromCard(card);
    const imgs = Array.from(card.querySelectorAll?.('img') || []).filter((img) => {
      const src = img.currentSrc || img.getAttribute('src') || '';
      if (!src || /avatar|emoji|icon|logo|1x1/i.test(src)) return false;
      const r = img.getBoundingClientRect();
      return r.width === 0 || (r.width >= 40 && r.height >= 40);
    });
    const thumbImg = imgs[0] || null;
    const thumbnailUrl = safeThumbUrl(thumbImg);
    const timeEl = card.querySelector?.(
      'time[datetime], .time, .date, [class*="publish-time" i], [class*="info-time" i], [class*="time" i], [class*="date" i]'
    );
    const dateLineMatch =
      /(?:发布于|编辑于|创建于|定时于|published|posted)\s*[:：]?\s*([^\n]{4,36})/i.exec(rawText) ||
      /(\d{4}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}(?:\s*日)?(?:\s+\d{1,2}:\d{2})?)/.exec(rawText);
    const publishedAt =
      parseDateIso(timeEl?.getAttribute?.('datetime') || timeEl?.textContent) ||
      (dateLineMatch ? parseDateIso(dateLineMatch[1]) : null) ||
      parseDateIso(rawText) ||
      decodeTikTokStyleSnowflakeIso(itemId) ||
      '';

    const hashSeed = `${pageCanonicalUrl}:${title.slice(0, 120)}:${publishedAt}:${(thumbnailUrl || '').slice(-48)}`;
    const hashId = hashTextKey(hashSeed);
    const finalId = itemId || `dy_${hashId}`;
    const hasRealId = Boolean(itemId && /^\d{8,}$/.test(itemId));
    const isNote = Boolean(
      forcedUrl?.includes('/note/') ||
        /(?:^|\s)图文(?:\s|$)/.test(rawText) && !card.querySelector?.('video')
    );
    const externalUrl =
      forcedUrl ||
      (hasRealId
        ? `https://www.douyin.com/${isNote ? 'note' : 'video'}/${itemId}`
        : pageCanonicalUrl);
    const externalKey =
      forcedUrl || hasRealId
        ? `url:${externalUrl}`
        : `dy:${pageCanonicalUrl}:${hashId}`;

    const cleanBodyLines = rawText
      .split(/\r?\n+/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 2 && !isDouyinUiNoiseLine(l));
    const excerpt = cleanPreviewText(cleanBodyLines.join('\n') || title, 1200);

    return {
      platform: 'douyin',
      externalKey,
      externalId: finalId,
      externalUrl,
      title: title || `Douyin Post ${finalId}`,
      excerpt,
      thumbnailUrl: thumbnailUrl || undefined,
      mediaType: isNote && thumbnailUrl ? 'image' : 'video',
      platformStatus: detectDouyinStatusFromCard(rawText),
      metrics: extractDouyinMetricsFromCard(card, rawText),
      publishedAt,
    };
  }

  function extractDouyin() {
    const items = [];
    const roots = collectSyncRoots(document);
    const pageCanonicalUrl = `${window.location.origin}${window.location.pathname.replace(/\/+$/, '')}`;
    const isCreatorPage = /creator\.douyin\.com/i.test(window.location.hostname);

    // Pass 1: standard /video/ or /note/ links across all shadow roots & accessible iframes
    for (const root of roots) {
      for (const a of root.querySelectorAll('a[href*="/video/"], a[href*="/note/"]')) {
        const url = safeHttpsUrl(a.getAttribute('href'));
        if (!url) continue;
        const canonical = url.split('?')[0];
        const match = /\/(?:video|note)\/(\d{8,})/.exec(canonical);
        if (!match) continue;
        const card =
          a.closest('article, tr, [class*="video-card"], [class*="content-card"], [class*="content-item"], [class*="work-card"], [class*="info-card"], li') ||
          a.parentElement ||
          a;
        items.push(buildDouyinItemFromCard(card, pageCanonicalUrl, canonical, match[1]));
      }
    }

    // Pass 2: Douyin creator manage cards (linkless Semi-UI/React cards inside shadow DOM or iframe)
    if (items.length === 0) {
      const cardCandidates = [];
      for (const root of roots) {
        const els = root.querySelectorAll(
          'article, [data-aweme-id], [data-item-id], [data-video-id], [class*="video-card"], [class*="content-card"], [class*="content-item"], [class*="work-card"], [class*="note-card"], [class*="info-card"], [class*="card-wrapper"], [class*="manage-item"], [class*="aweme-item"]'
        );
        for (const el of els) {
          if (el.closest('nav, header, [class*="sidebar" i], [class*="menu" i], [class*="tab-bar" i], [class*="tabs" i]')) {
            continue;
          }
          if (el.querySelector('h1, [role="tablist"]')) continue;
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0 && (r.width < 120 || r.height < 48)) continue;
          const txt = (el.textContent || '').trim();
          if (!txt || txt.length < 4) continue;
          if (countDouyinDateMarkers(el) > 1) continue;
          cardCandidates.push(el);
        }
      }
      // Keep innermost single-post cards only
      const candSet = new Set(cardCandidates);
      const singleCards = cardCandidates.filter((el) => {
        for (const other of cardCandidates) {
          if (other !== el && el.contains(other)) return false;
        }
        return candSet.has(el);
      });
      for (const card of singleCards) {
        const txt = (card.textContent || '').trim();
        const hasMediaOrMeta = Boolean(
          card.querySelector('img, video, time, [class*="title" i], [class*="time" i], [class*="date" i]')
        );
        const hasActionOrDate =
          /发布于|编辑|删除|置顶|播放|点赞|评论|分享|仅自己可见|已发布|审核中|作品数据|投抖\+|DOU\+|\d{4}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}/i.test(
            txt
          ) || Boolean(extractDouyinItemIdFromCard(card));
        if (!hasMediaOrMeta || !hasActionOrDate) continue;
        if (isCreatorPage && /^(?:全部作品|内容管理|作品管理|发布作品|上传视频|草稿箱)$/.test(txt)) {
          continue;
        }
        items.push(buildDouyinItemFromCard(card, pageCanonicalUrl, null, null));
      }
    }

    // Pass 3: structural fallback anchored on "发布于 ..." / "YYYY年MM月DD日" / "YYYY-MM-DD HH:mm"
    if (items.length === 0) {
      const seenCards = new Set();
      for (const root of roots) {
        const anchors = [];
        for (const el of root.querySelectorAll('span, div, p, time, a')) {
          if (el.children.length > 0) continue;
          const t = (el.textContent || '').trim();
          if (
            /^(?:发布于\s*\d|Published\s+\d)/i.test(t) ||
            /\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日/.test(t) ||
            /\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(t)
          ) {
            anchors.push(el);
          }
        }
        for (const anchor of anchors) {
          if (anchor.closest('nav, header')) continue;
          let cur = anchor;
          let best = null;
          for (let d = 0; d < 10 && cur && cur.parentElement; d++) {
            const p = cur.parentElement;
            if (p.tagName === 'BODY' || p.tagName === 'HTML' || p.tagName === 'MAIN') break;
            if (p.querySelector('h1, nav, [role="tablist"]')) break;
            if (countDouyinDateMarkers(p) > 1) break;
            const hasMediaOrActions = Boolean(
              p.querySelector('img, video') &&
                /(?:编辑|删除|数据|置顶|权限|播放|点赞|评论|分享|投抖\+|DOU\+)/i.test(p.textContent || '')
            );
            if (hasMediaOrActions) best = p;
            cur = p;
          }
          if (!best || seenCards.has(best)) continue;
          seenCards.add(best);
          items.push(buildDouyinItemFromCard(best, pageCanonicalUrl, null, null));
        }
      }
    }

    return items;
  }

  function parseBilibiliPostUrl(rawHref) {
    if (!rawHref || typeof rawHref !== 'string') return null;
    const upgraded = rawHref
      .trim()
      .replace(/^http:\/\/([a-z0-9.-]*bilibili\.com)(\/|$)/i, 'https://$1$2');
    const url = safeHttpsUrl(upgraded);
    if (!url) return null;
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname;
    if (!host.endsWith('bilibili.com')) return null;
    if (/\/platform\/upload-manager|\/upload\/|\/edit\/|\/data\//i.test(path)) return null;

    const opusMatch = /\/opus\/(\d{10,})/.exec(path);
    if (opusMatch) {
      return {
        id: opusMatch[1],
        url: `https://www.bilibili.com/opus/${opusMatch[1]}`,
        mediaHint: 'image',
      };
    }
    const bvMatch = /\/video\/(BV[0-9A-Za-z]{8,})/i.exec(path);
    if (bvMatch) {
      return {
        id: bvMatch[1],
        url: `https://www.bilibili.com/video/${bvMatch[1]}`,
        mediaHint: 'video',
      };
    }
    const avMatch = /\/video\/(av\d{5,})/i.exec(path);
    if (avMatch) {
      return {
        id: avMatch[1],
        url: `https://www.bilibili.com/video/${avMatch[1]}`,
        mediaHint: 'video',
      };
    }
    const cvMatch = /\/read\/(cv\d{4,})/i.exec(path);
    if (cvMatch) {
      return {
        id: cvMatch[1],
        url: `https://www.bilibili.com/read/${cvMatch[1]}`,
        mediaHint: 'image',
      };
    }
    if (host === 't.bilibili.com') {
      const dynMatch = /^\/(\d{10,})/.exec(path);
      if (dynMatch) {
        return {
          id: dynMatch[1],
          url: `https://t.bilibili.com/${dynMatch[1]}`,
          mediaHint: 'image',
        };
      }
    }
    return null;
  }

  function isBilibiliDateMarkerText(text) {
    const t = String(text || '').trim();
    if (!t || t.length > 48) return false;
    return (
      /^(?:发布于|投稿于|提交于|通过于|published)\s*[:：]?\s*\d/i.test(t) ||
      /\d{4}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}(?:\s*日)?/.test(t) ||
      /^(?:今天|昨天|前天|刚刚)\s*(?:\d{1,2}:\d{2})?$/.test(t) ||
      /^\d{1,2}\s*月\s*\d{1,2}\s*日(?:\s+\d{1,2}:\d{2})?$/.test(t) ||
      /^\d+\s*(?:分钟前|小时前|天前)$/.test(t)
    );
  }

  function countBilibiliDateMarkers(el) {
    let count = 0;
    for (const node of el.querySelectorAll('span, div, p, time, a')) {
      if (node.children.length > 0) continue;
      if (isBilibiliDateMarkerText(node.textContent)) {
        count++;
        if (count > 1) return count;
      }
    }
    return count;
  }

  function countBilibiliPostLinks(el) {
    const ids = new Set();
    for (const a of el.querySelectorAll('a[href]')) {
      const parsed = parseBilibiliPostUrl(a.getAttribute('href'));
      if (parsed) ids.add(parsed.id);
      if (ids.size > 1) return ids.size;
    }
    return ids.size;
  }

  function extractBilibiliIdFromCard(card) {
    const attrs = [
      'data-opus-id',
      'data-dyn-id',
      'data-dynamic-id',
      'data-bvid',
      'data-aid',
      'data-id',
      'data-row-key',
      'data-report-id',
      'data-track-info',
    ];
    const readFromEl = (el) => {
      if (!el || !el.getAttribute) return null;
      for (const attr of attrs) {
        const val = el.getAttribute(attr) || '';
        if (!val) continue;
        const trimmed = val.trim();
        if (/^(?:BV[0-9A-Za-z]{8,}|cv\d{4,}|\d{16,22})$/i.test(trimmed)) return trimmed;
        const m =
          /"(?:opus_?id|dyn_?id|dynamic_?id|bvid|aid|id)"\s*:\s*"?([A-Za-z0-9]{10,})"?/i.exec(val) ||
          /\b(BV[0-9A-Za-z]{8,}|cv\d{4,}|\d{17,20})\b/.exec(val);
        if (m) return m[1];
      }
      return null;
    };

    const direct = readFromEl(card);
    if (direct) return direct;
    for (const attr of attrs) {
      const child = card.querySelector?.(`[${attr}]`);
      const found = readFromEl(child);
      if (found) return found;
    }
    let anc = card.parentElement;
    for (let d = 0; d < 3 && anc; d++) {
      if (anc.tagName === 'BODY' || anc.tagName === 'HTML' || anc.tagName === 'MAIN') break;
      if (countBilibiliDateMarkers(anc) > 1 || countBilibiliPostLinks(anc) > 1) break;
      const found = readFromEl(anc);
      if (found) return found;
      anc = anc.parentElement;
    }
    for (const a of card.querySelectorAll?.('a[href]') || []) {
      const parsed = parseBilibiliPostUrl(a.getAttribute('href'));
      if (parsed) return parsed.id;
    }
    return null;
  }

  function isBilibiliUiNoiseLine(line) {
    const s = String(line || '').trim();
    if (!s) return true;
    if (
      /^(?:编辑|删除|数据|查看数据|置顶|取消置顶|更多|分享|已发布|已通过|审核中|未通过|已退回|退回|仅自己可见|草稿|定时发布|图文|动态|专栏|视频|全部|全部图文|全部动态|全部稿件|全部视频|稿件管理|视频管理|互动视频管理|图文管理|动态管理|投稿|上传|查看|推广|必火|申诉|管理|互动管理|edit|delete|data|analytics|more|published|draft|under review|private)$/i.test(
        s
      )
    ) {
      return true;
    }
    if (/^(?:发布于|编辑于|提交于|投稿于|通过于|创建于|定时于|published|posted)\s*[:：]?\s*\d/i.test(s)) return true;
    if (/^\d{4}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}/.test(s) && s.length <= 32) return true;
    if (/^\d{1,2}\s*月\s*\d{1,2}\s*日(?:\s+\d{1,2}:\d{2})?$/.test(s)) return true;
    if (/^(?:今天|昨天|前天|刚刚|\d+\s*(?:分钟前|小时前|天前))/.test(s) && s.length <= 24) return true;
    if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(s)) return true;
    if (/^\d+(?:\.\d+)?[kKmMwW万亿]?$/.test(s)) return true;
    if (
      /^(?:阅读|播放|浏览|观看|点赞|赞|获赞|评论|收藏|投币|弹幕|分享|转发|涨粉|点击|views?|reads?|plays?|likes?|comments?|shares?|collects?)\s*[:：]?\s*\d/i.test(
        s
      )
    ) {
      return true;
    }
    if (/^(?:阅读|播放|浏览|观看|点赞|评论|收藏|投币|弹幕|分享|转发)$/.test(s)) return true;
    return false;
  }

  function extractBilibiliTitleFromCard(card) {
    const preferred = card.querySelectorAll(
      '.meta-title, .article-title, .opus-title, .title, [class*="title" i], h3, h4, a[href*="/opus/"], a[href*="/video/"], a[href*="/read/"]'
    );
    for (const el of preferred) {
      if (isInsideBilibiliNavChrome(el)) continue;
      const txt = cleanText(el.textContent, 120);
      if (txt && txt.length >= 2 && !isBilibiliUiNoiseLine(txt)) return txt;
      const attrTitle = cleanText(el.getAttribute?.('title'), 120);
      if (attrTitle && attrTitle.length >= 2 && !isBilibiliUiNoiseLine(attrTitle)) return attrTitle;
    }
    const rawLines = String(card.innerText || card.textContent || '')
      .split(/\r?\n+/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 2 && !isBilibiliUiNoiseLine(l));
    if (rawLines.length > 0) return cleanText(rawLines[0], 120);
    const imgAlt = cleanText(card.querySelector?.('img')?.getAttribute?.('alt'), 120);
    if (imgAlt && !isBilibiliUiNoiseLine(imgAlt)) return imgAlt;
    return '';
  }

  function extractBilibiliMetricsFromCard(card, rawText) {
    let views = extractMetricByKeywords(rawText, ['阅读', '播放', '浏览', '观看', 'reads?', 'views?', 'plays?']);
    let likes = extractMetricByKeywords(rawText, ['点赞', '获赞', '赞', 'likes?']);
    let comments = extractMetricByKeywords(rawText, ['评论', 'comments?']);
    let shares = extractMetricByKeywords(rawText, ['转发', '分享', 'shares?']);

    if (views === 0 && likes === 0 && comments === 0 && shares === 0) {
      const labeledChunks = Array.from(card.querySelectorAll('[aria-label], [title]'))
        .map((el) => `${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''}`)
        .filter((s) => /阅读|播放|浏览|点赞|赞|评论|分享|转发|read|view|play|like|comment|share/i.test(s))
        .join(' ');
      if (labeledChunks) {
        views = extractMetricByKeywords(labeledChunks, ['阅读', '播放', '浏览', 'reads?', 'views?', 'plays?']);
        likes = extractMetricByKeywords(labeledChunks, ['点赞', '获赞', '赞', 'likes?']);
        comments = extractMetricByKeywords(labeledChunks, ['评论', 'comments?']);
        shares = extractMetricByKeywords(labeledChunks, ['转发', '分享', 'shares?']);
      }
    }

    if (views === 0 && likes === 0 && comments === 0 && shares === 0) {
      const metricRow = card.querySelector?.(
        '.meta-footer, .meta-view, [class*="opus-card-bottom" i], [class*="article-card-meta" i], [class*="info-footer" i], [class*="meta-status" i], [class*="stat" i], [class*="data-list" i], [class*="count" i]'
      );
      const parseMetricContainer = (container) => {
        const vals = [];
        if (!container) return vals;
        for (const el of container.querySelectorAll('span, div, em, i')) {
          if (el.children.length > 0) continue;
          const t = (el.textContent || '').trim();
          if (/^[-–—]$/.test(t)) vals.push(0);
          else if (/^\d+(?:\.\d+)?\s*(?:万|亿|[kKmMwW])?$/.test(t)) vals.push(parseCompactCount(t));
        }
        return vals;
      };
      let nums = parseMetricContainer(metricRow);
      if (nums.length < 3) {
        // Fallback: find the single compact numeric/dash metric row anywhere in the card (e.g. "2 - - -")
        for (const row of card.querySelectorAll('div, ul')) {
          if (row.children.length < 3 || row.children.length > 6) continue;
          const rowVals = parseMetricContainer(row);
          if (rowVals.length >= 3 && rowVals.length <= 6 && (row.textContent || '').trim().length <= 40) {
            nums = rowVals;
            break;
          }
        }
      }
      if (nums.length >= 3) {
        // Bilibili opus/article row order: views, comments, likes, favorites (shares may be absent)
        views = nums[0] || 0;
        comments = nums[1] || 0;
        likes = nums[2] || 0;
        shares = nums[4] || 0;
      }
    }
    return { views, likes, comments, shares };
  }

  function detectBilibiliStatusFromCard(rawText) {
    const lines = String(rawText || '')
      .split(/\r?\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of lines) {
      if (/^(?:草稿|定时发布)$/.test(line)) return 'draft';
      if (/^(?:仅自己可见)$/.test(line)) return 'private';
      if (/^(?:审核中|未通过|已退回|退回|申诉中)$/.test(line)) return 'under_review';
    }
    return 'published';
  }

  function buildBilibiliItemFromCard(card, pageCanonicalUrl, forcedParsed) {
    const rawText = String(card.innerText || card.textContent || '');
    const title = extractBilibiliTitleFromCard(card);
    const itemId = forcedParsed?.id || extractBilibiliIdFromCard(card);
    const imgs = Array.from(card.querySelectorAll?.('img') || []).filter((img) => {
      const src = img.currentSrc || img.getAttribute('src') || '';
      if (!src || /avatar|face|emoji|icon|logo|1x1/i.test(src)) return false;
      const r = img.getBoundingClientRect();
      return r.width === 0 || (r.width >= 40 && r.height >= 40);
    });
    const thumbImg = imgs[0] || null;
    const thumbnailUrl = safeThumbUrl(thumbImg);
    const timeEl = card.querySelector?.(
      'time[datetime], .time, .date, [class*="publish-time" i], [class*="pubdate" i], [class*="time" i], [class*="date" i]'
    );
    const dateLineMatch =
      /(?:发布于|编辑于|提交于|投稿于|通过于|published|posted)\s*[:：]?\s*([^\n]{4,36})/i.exec(rawText) ||
      /(\d{4}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}(?:\s*日)?(?:\s+\d{1,2}:\d{2})?)/.exec(rawText);
    const publishedAt =
      parseDateIso(timeEl?.getAttribute?.('datetime') || timeEl?.textContent) ||
      (dateLineMatch ? parseDateIso(dateLineMatch[1]) : null) ||
      parseDateIso(rawText) ||
      '';

    const isOpusPage = /\/opus(?:\/|$|\?)/i.test(window.location.pathname);
    const isVideoManagerPage = /\/platform\/upload-manager\/article(?:\/|$|\?)/i.test(window.location.pathname);
    const hasDurationBadge = rawText
      .split(/\r?\n+/)
      .some((line) => /^\d{1,2}:\d{2}(?::\d{2})?$/.test(line.trim()));
    const isVideo =
      forcedParsed?.mediaHint === 'video' ||
      (!forcedParsed && !isOpusPage && (isVideoManagerPage || Boolean(card.querySelector?.('video')) || hasDurationBadge));

    let externalUrl = forcedParsed?.url || '';
    if (!externalUrl && itemId) {
      if (/^BV/i.test(itemId) || /^av\d+$/i.test(itemId)) {
        externalUrl = `https://www.bilibili.com/video/${itemId}`;
      } else if (/^cv\d+$/i.test(itemId)) {
        externalUrl = `https://www.bilibili.com/read/${itemId}`;
      } else if (/^\d{10,}$/.test(itemId)) {
        externalUrl = `https://www.bilibili.com/opus/${itemId}`;
      }
    }

    const hashSeed = `${pageCanonicalUrl}:${title.slice(0, 120)}:${publishedAt}:${(thumbnailUrl || '').slice(-48)}`;
    const hashId = hashTextKey(hashSeed);
    const finalId = itemId || `bili_${hashId}`;
    const finalUrl = externalUrl || pageCanonicalUrl;
    const externalKey = externalUrl ? `url:${externalUrl}` : `bili:${pageCanonicalUrl}:${hashId}`;

    const cleanBodyLines = rawText
      .split(/\r?\n+/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 2 && !isBilibiliUiNoiseLine(l));
    const excerpt = cleanPreviewText(cleanBodyLines.join('\n') || title, 1200);

    return {
      platform: 'bilibili',
      externalKey,
      externalId: finalId,
      externalUrl: finalUrl,
      title: title || `Bilibili Post ${finalId}`,
      excerpt,
      thumbnailUrl: thumbnailUrl || undefined,
      mediaType: isVideo ? 'video' : thumbnailUrl ? 'image' : 'text',
      platformStatus: detectBilibiliStatusFromCard(rawText),
      metrics: extractBilibiliMetricsFromCard(card, rawText),
      publishedAt,
    };
  }

  function isBilibiliBemSubElement(el) {
    const cls = typeof el?.className === 'string' ? el.className : '';
    if (!cls) return false;
    return /(?:article[-_]?card|article[-_]?list|opus[-_]?card|opus[-_]?item|video[-_]?card|video[-_]?item|dynamic[-_]?card|archive[-_]?item|list[-_]?item|manage[-_]?item)__[a-z0-9_-]+/i.test(cls);
  }

  function isInsideBilibiliNavChrome(el) {
    return Boolean(
      el.closest?.('nav, header, [role="tablist"], [class*="sidebar" i], [class*="nav-header" i], [class*="mini-header" i], [class*="side-menu" i]')
    );
  }

  function findBilibiliCardForLink(linkEl) {
    const preferred = linkEl.closest?.(
      'article, tr, .article-card, .article-list-item, .opus-card, .bili-opus-list__item, .bili-video-card, .dynamic-card, .video-card, .video-item, .archive-card, .meta-wrp, [class*="opus-card" i], [class*="opus-item" i], [class*="article-card" i], [class*="article-list" i], [class*="video-card" i], [class*="video-item" i], [class*="archive-item" i], [class*="manage-item" i], [class*="list-item" i], li'
    );
    if (
      preferred &&
      !isBilibiliBemSubElement(preferred) &&
      countBilibiliPostLinks(preferred) <= 1 &&
      countBilibiliDateMarkers(preferred) <= 1
    ) {
      return preferred;
    }
    let cur = linkEl;
    let best = linkEl.parentElement || linkEl;
    for (let d = 0; d < 8 && cur && cur.parentElement && cur.parentElement.nodeType === 1; d++) {
      const p = cur.parentElement;
      if (p.tagName === 'BODY' || p.tagName === 'HTML' || p.tagName === 'MAIN') break;
      if (p.querySelector('h1, nav, [role="tablist"]')) break;
      if (countBilibiliPostLinks(p) > 1 || countBilibiliDateMarkers(p) > 1) break;
      best = p;
      cur = p;
    }
    return best;
  }

  function extractBilibili() {
    const items = [];
    const roots = collectSyncRoots(document);
    const pageCanonicalUrl = `${window.location.origin}${window.location.pathname.replace(/\/+$/, '')}`;
    const isCreatorPage = /member\.bilibili\.com/i.test(window.location.hostname);

    // Pass 1: /opus/, /video/BV, /video/av, /read/cv, t.bilibili.com/ links across all roots
    // (Do NOT filter out [class*="tab"] because Bilibili wraps the whole manage list inside tab-panel/el-tabs containers!)
    for (const root of roots) {
      for (const a of root.querySelectorAll('a[href]')) {
        if (isInsideBilibiliNavChrome(a)) continue;
        const parsed = parseBilibiliPostUrl(a.getAttribute('href'));
        if (!parsed) continue;
        const card = findBilibiliCardForLink(a);
        const title =
          extractBilibiliTitleFromCard(card) ||
          cleanText(a.getAttribute('title'), 120) ||
          cleanText(card.querySelector?.('img')?.getAttribute?.('alt'), 120);
        if (!title && !card.querySelector('img, svg')) continue;
        items.push(buildBilibiliItemFromCard(card, pageCanonicalUrl, parsed));
      }
    }

    // Pass 2: linkless creator cards on member.bilibili.com (skip BEM __sub-elements)
    if (items.length === 0) {
      const cardCandidates = [];
      for (const root of roots) {
        const els = root.querySelectorAll(
          'article, [data-opus-id], [data-dyn-id], [data-dynamic-id], [data-bvid], .article-card, .article-list-item, .opus-card, .bili-opus-list__item, .bili-video-card, .dynamic-card, .video-card, .video-item, .archive-card, .meta-wrp, [class*="opus-card" i], [class*="opus-item" i], [class*="article-card" i], [class*="article-item" i], [class*="article-list" i], [class*="video-card" i], [class*="video-item" i], [class*="archive-item" i], [class*="dynamic-card" i], [class*="list-item" i], [class*="content-item" i], [class*="manage-item" i]'
        );
        for (const el of els) {
          if (isBilibiliBemSubElement(el)) continue;
          if (isInsideBilibiliNavChrome(el)) continue;
          if (el.querySelector('h1, [role="tablist"]')) continue;
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0 && (r.width < 120 || r.height < 48)) continue;
          const txt = (el.textContent || '').trim();
          if (!txt || txt.length < 4) continue;
          if (countBilibiliDateMarkers(el) > 1) continue;
          cardCandidates.push(el);
        }
      }
      const candSet = new Set(cardCandidates);
      const singleCards = cardCandidates.filter((el) => {
        for (const other of cardCandidates) {
          if (other !== el && el.contains(other)) return false;
        }
        return candSet.has(el);
      });
      for (const card of singleCards) {
        const txt = (card.textContent || '').trim();
        const hasMediaOrMeta = Boolean(
          card.querySelector('img, video, svg, time, [class*="title" i], [class*="time" i], [class*="date" i]')
        );
        const hasActionOrDate =
          /发布于|投稿于|编辑|删除|置顶|阅读|播放|点赞|评论|转发|分享|仅自己可见|已发布|已通过|审核中|查看数据|\d{4}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}|\d{1,2}\s*月\s*\d{1,2}\s*日|今天|昨天|刚刚|\d+\s*(?:分钟前|小时前|天前)/i.test(
            txt
          ) || Boolean(extractBilibiliIdFromCard(card));
        if (!hasMediaOrMeta || !hasActionOrDate) continue;
        if (isCreatorPage && /^(?:全部|全部图文|全部动态|全部视频|稿件管理|视频管理|互动视频管理|图文管理|投稿|上传)$/.test(txt)) {
          continue;
        }
        items.push(buildBilibiliItemFromCard(card, pageCanonicalUrl, null));
      }
    }

    // Pass 3: structural fallback anchored on date/publish labels (handles SVG placeholder covers & icon buttons)
    if (items.length === 0) {
      const seenCards = new Set();
      for (const root of roots) {
        const anchors = [];
        for (const el of root.querySelectorAll('span, div, p, time, a')) {
          if (el.children.length > 0) continue;
          if (isInsideBilibiliNavChrome(el)) continue;
          if (isBilibiliDateMarkerText(el.textContent)) {
            anchors.push(el);
          }
        }
        for (const anchor of anchors) {
          let cur = anchor;
          let best = null;
          for (let d = 0; d < 10 && cur && cur.parentElement && cur.parentElement.nodeType === 1; d++) {
            const p = cur.parentElement;
            if (p.tagName === 'BODY' || p.tagName === 'HTML' || p.tagName === 'MAIN') break;
            if (p.querySelector('h1, nav, [role="tablist"]')) break;
            if (countBilibiliDateMarkers(p) > 1) break;
            const title = extractBilibiliTitleFromCard(p);
            const hasMediaOrActions = Boolean(
              title &&
                (p.querySelector('img, video, svg') ||
                  /(?:编辑|删除|数据|置顶|阅读|播放|点赞|评论|转发|查看)/.test(p.textContent || ''))
            );
            if (hasMediaOrActions) best = p;
            cur = p;
          }
          if (!best || seenCards.has(best)) continue;
          seenCards.add(best);
          items.push(buildBilibiliItemFromCard(best, pageCanonicalUrl, null));
        }
      }
    }

    return items;
  }

  function parseWechatArticleUrl(rawHref) {
    if (!rawHref || typeof rawHref !== 'string') return null;
    const upgraded = rawHref.trim().replace(/^http:\/\/mp\.weixin\.qq\.com\//i, 'https://mp.weixin.qq.com/');
    const url = safeHttpsUrl(upgraded);
    if (!url) return null;
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return null;
    }
    if (parsed.hostname.toLowerCase() !== 'mp.weixin.qq.com') return null;
    if (/^\/cgi-bin\//i.test(parsed.pathname)) return null;

    const shortMatch = /^\/s\/([A-Za-z0-9_-]{8,})/.exec(parsed.pathname);
    if (shortMatch) {
      return {
        id: shortMatch[1],
        url: `https://mp.weixin.qq.com/s/${shortMatch[1]}`,
      };
    }

    if (parsed.pathname === '/s') {
      const biz = parsed.searchParams.get('__biz') || '';
      const mid = parsed.searchParams.get('mid') || '';
      const idx = parsed.searchParams.get('idx') || '1';
      const sn = parsed.searchParams.get('sn') || '';
      if (!mid && !sn) return null;
      const keep = new URLSearchParams();
      if (biz) keep.set('__biz', biz);
      if (mid) keep.set('mid', mid);
      if (idx) keep.set('idx', idx);
      if (sn) keep.set('sn', sn);
      const id = mid ? `${mid}_${idx}` : sn.slice(0, 24);
      return {
        id,
        url: `https://mp.weixin.qq.com/s?${keep.toString()}`,
      };
    }

    return null;
  }

  function isInsideWechatIgnoredChrome(el) {
    return Boolean(
      el.closest?.(
        'header, nav, .weui-desktop-layout__side, .weui-desktop-head, .weui-desktop-menu, [class*="sidebar" i], [class*="menu" i], [class*="notice" i], [class*="announcement" i], [class*="banner" i], [class*="guide" i], [class*="footer" i]'
      )
    );
  }

  function countWechatDateMarkers(el) {
    let count = 0;
    for (const node of el.querySelectorAll('span, div, p, em, time, td')) {
      if (node.children.length > 0) continue;
      const t = (node.textContent || '').trim();
      if (
        /^(?:发表于|发布于|更新于|已发表|已群发)\s*(?:\d|今天|昨天|前天|星期|周)/i.test(t) ||
        /\d{4}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}/.test(t) ||
        /^(?:今天|昨天|前天|星期[一二三四五六日天]|周[一二三四五六日天])(?:\s+\d{1,2}:\d{2})?$/.test(t) ||
        /^\d{1,2}\s*月\s*\d{1,2}\s*日/.test(t)
      ) {
        count++;
        if (count > 1) return count;
      }
    }
    return count;
  }

  function countWechatArticleLinks(el) {
    const ids = new Set();
    for (const a of el.querySelectorAll('a[href]')) {
      const parsed = parseWechatArticleUrl(a.getAttribute('href'));
      if (parsed) ids.add(parsed.id);
      if (ids.size > 1) return ids.size;
    }
    return ids.size;
  }

  function extractWechatIdFromCard(card) {
    const attrs = ['data-appmsgid', 'data-msgid', 'data-mid', 'data-id', 'data-row-key'];
    const readFromEl = (el) => {
      if (!el || !el.getAttribute) return null;
      for (const attr of attrs) {
        const val = (el.getAttribute(attr) || '').trim();
        if (val && /^[A-Za-z0-9_-]{4,40}$/.test(val)) return val;
      }
      return null;
    };
    const direct = readFromEl(card);
    if (direct) return direct;
    for (const attr of attrs) {
      const found = readFromEl(card.querySelector?.(`[${attr}]`));
      if (found) return found;
    }
    let anc = card.parentElement;
    for (let d = 0; d < 2 && anc; d++) {
      if (anc.tagName === 'BODY' || anc.tagName === 'HTML' || anc.tagName === 'MAIN') break;
      if (countWechatDateMarkers(anc) > 1 || countWechatArticleLinks(anc) > 1) break;
      if (anc.querySelectorAll('.weui-desktop-mass-appmsg__bd, .weui-desktop-mass-appmsg__item, .appmsg_item').length > 1) break;
      const found = readFromEl(anc);
      if (found) return found;
      anc = anc.parentElement;
    }
    for (const a of card.querySelectorAll?.('a[href]') || []) {
      const parsed = parseWechatArticleUrl(a.getAttribute('href'));
      if (parsed) return parsed.id;
    }
    return null;
  }

  function isWechatUiNoiseLine(line) {
    const s = String(line || '').trim();
    if (!s) return true;
    if (
      /^(?:编辑|删除|群发|发表|已发表|已群发|未群发|草稿|草稿箱|定时发表|定时发送|预览|数据|查看数据|转载|置顶|取消置顶|设为星标|更多|复制链接|分享|查看|查看详情|全部|查看全部|全部发表|发表记录|近期发表|最近发表|创作|新的创作|立即创作|图文消息|小绿书|图片消息|视频消息|音频消息|图文|文字|图片|视频|音频|文章|合集|留言|赞赏|原创|未原创|已声明原创|未声明原创|已修改|已删除|仅自己可见|群发通知|发表通知|看一看|发表失败|审核中|未通过|开启留言|关闭留言|评论|回复|详情|官方公告|系统消息|暂无|暂无数据|edit|delete|data|preview|more|published|draft)$/i.test(
        s
      )
    ) {
      return true;
    }
    if (/^(?:发表于|发布于|编辑于|更新于|已发表|已群发|定时于|published|posted)\s*[:：]?\s*(?:\d|今天|昨天|前天|星期|周)/i.test(s)) return true;
    if (/^(?:今天|昨天|前天|星期[一二三四五六日天]|周[一二三四五六日天])(?:\s*\d{1,2}:\d{2})?$/.test(s)) return true;
    if (/^\d{4}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}/.test(s) && s.length <= 32) return true;
    if (/^\d{1,2}\s*月\s*\d{1,2}\s*日(?:\s+\d{1,2}:\d{2})?$/.test(s)) return true;
    if (/^\d{1,2}:\d{2}$/.test(s)) return true;
    if (/^\d+(?:\.\d+)?[kKmMwW万亿]?$/.test(s)) return true;
    if (
      /^(?:阅读|阅读数|浏览|点赞|赞|在看|喜欢|留言|评论|收藏|分享|转发|赞赏|送达|views?|reads?|likes?|comments?|shares?)\s*[:：]?\s*\d/i.test(
        s
      )
    ) {
      return true;
    }
    if (/^(?:阅读|阅读数|浏览|点赞|在看|喜欢|留言|评论|收藏|分享|转发|赞赏|送达)$/.test(s)) return true;
    return false;
  }

  function applyOptionalHm(dateObj, text) {
    const hm = /(\d{1,2}):(\d{2})/.exec(text);
    if (hm) {
      const h = Number(hm[1]);
      const m = Number(hm[2]);
      if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
        dateObj.setHours(h, m, 0, 0);
      }
    }
    return safeDateIsoFromMs(dateObj.getTime());
  }

  function parseWechatDateText(raw, allowTimeOnly = false) {
    const s = String(raw || '').trim();
    if (!s) return null;

    // Pure unix timestamp (seconds or ms)
    if (/^\d{10,13}$/.test(s)) {
      const num = Number(s);
      return safeDateIsoFromMs(s.length === 10 ? num * 1000 : num);
    }

    // YYYY年MM月DD日 [HH:MM] / YYYY-MM-DD [HH:MM] / YYYY/MM/DD [HH:MM] / YYYY.MM.DD [HH:MM]
    const ymd = /(\d{4})\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})\s*日?(?:\s+(\d{1,2}):(\d{2}))?/.exec(s);
    if (ymd) {
      const d = new Date(
        Number(ymd[1]),
        Number(ymd[2]) - 1,
        Number(ymd[3]),
        ymd[4] != null ? Number(ymd[4]) : 0,
        ymd[5] != null ? Number(ymd[5]) : 0,
        0,
        0
      );
      const safe = safeDateIsoFromMs(d.getTime());
      if (safe) return safe;
    }

    // MM月DD日 [HH:MM]
    const mdZh = /(\d{1,2})\s*月\s*(\d{1,2})\s*日(?:\s+(\d{1,2}):(\d{2}))?/.exec(s);
    if (mdZh) {
      const now = new Date();
      let year = now.getFullYear();
      let d = new Date(
        year,
        Number(mdZh[1]) - 1,
        Number(mdZh[2]),
        mdZh[3] != null ? Number(mdZh[3]) : 0,
        mdZh[4] != null ? Number(mdZh[4]) : 0,
        0,
        0
      );
      if (d.getTime() > Date.now() + 2 * 24 * 60 * 60 * 1000) {
        year -= 1;
        d = new Date(
          year,
          Number(mdZh[1]) - 1,
          Number(mdZh[2]),
          mdZh[3] != null ? Number(mdZh[3]) : 0,
          mdZh[4] != null ? Number(mdZh[4]) : 0,
          0,
          0
        );
      }
      const safe = safeDateIsoFromMs(d.getTime());
      if (safe) return safe;
    }

    // 今天 / 昨天 / 前天 [HH:MM]
    if (/今天|today/i.test(s)) {
      return applyOptionalHm(new Date(), s);
    }
    if (/昨天|昨日|yesterday/i.test(s)) {
      const d = new Date();
      d.setDate(d.getDate() - 1);
      return applyOptionalHm(d, s);
    }
    if (/前天/.test(s)) {
      const d = new Date();
      d.setDate(d.getDate() - 2);
      return applyOptionalHm(d, s);
    }

    // 星期一..星期日/天 or 周一..周日/天 [HH:MM] (WeChat MP uses this for posts within the past week)
    const wdMatch = /(?:星期|周)([一二三四五六日天])/.exec(s);
    if (wdMatch) {
      const map = { 日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
      const target = map[wdMatch[1]];
      if (target != null) {
        const d = new Date();
        let diff = d.getDay() - target;
        if (diff < 0) diff += 7;
        d.setDate(d.getDate() - diff);
        const hm = applyOptionalHm(d, s);
        if (hm) return hm;
      }
    }

    // Standalone HH:MM inside a dedicated time element (WeChat MP /cgi-bin/home shows time-only for today)
    if (allowTimeOnly) {
      const hmOnly = /^\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*$/.exec(s);
      if (hmOnly) {
        const d = new Date();
        d.setHours(Number(hmOnly[1]), Number(hmOnly[2]), Number(hmOnly[3] || 0), 0);
        const safe = safeDateIsoFromMs(d.getTime());
        if (safe) return safe;
      }
    }

    return parseDateIso(s);
  }

  function extractWechatDateFromScope(scope, allowLooseText) {
    if (!scope || !scope.querySelectorAll) return null;
    // 1. Check explicit timestamp attributes on scope or descendants
    const tsAttrs = ['data-publish-time', 'data-create-time', 'data-update-time', 'data-time', 'datetime'];
    const readTs = (el) => {
      if (!el || !el.getAttribute) return null;
      for (const attr of tsAttrs) {
        const val = el.getAttribute(attr);
        if (val) {
          const parsed = parseWechatDateText(val, false);
          if (parsed) return parsed;
        }
      }
      return null;
    };
    const directTs = readTs(scope);
    if (directTs) return directTs;

    // 2. Check dedicated WeUI/WeChat time & overview elements
    const timeSelectors =
      'time[datetime], [data-publish-time], [data-create-time], [data-time], .weui-desktop-mass__time, .publish_time, .weui-desktop-mass__overview, .weui-desktop-mass__status, [class*="publish-time" i], [class*="publish_time" i], [class*="mass__time" i], [class*="time" i], [class*="date" i]';
    for (const el of scope.querySelectorAll(timeSelectors)) {
      if (isInsideWechatIgnoredChrome(el)) continue;
      const fromAttr = readTs(el);
      if (fromAttr) return fromAttr;
      const txt = (el.textContent || '').trim();
      if (!txt || txt.length > 64) continue;
      const parsed = parseWechatDateText(txt, true);
      if (parsed) return parsed;
    }

    if (!allowLooseText) return null;
    const rawText = String(scope.innerText || scope.textContent || '');
    const lineMatch =
      /(?:发表于|发布于|更新于|已发表|已群发)\s*[:：]?\s*([^\n]{2,36})/.exec(rawText) ||
      /((?:今天|昨天|前天|星期[一二三四五六日天]|周[一二三四五六日天])(?:\s*\d{1,2}:\d{2})?)/.exec(rawText) ||
      /(\d{4}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}(?:\s*日)?(?:\s+\d{1,2}:\d{2})?)/.exec(rawText) ||
      /(\d{1,2}\s*月\s*\d{1,2}\s*日(?:\s+\d{1,2}:\d{2})?)/.exec(rawText);
    if (lineMatch) {
      const parsed = parseWechatDateText(lineMatch[1], false);
      if (parsed) return parsed;
    }
    return parseWechatDateText(rawText, false);
  }

  function extractWechatDateFromCard(card, rawText) {
    const direct = extractWechatDateFromScope(card, true);
    if (direct) return direct;

    // Walk up up to 3 ancestors to pick up WeUI sibling header dates (.weui-desktop-mass__overview / .weui-desktop-mass__time)
    // Multi-article mass-sends share one header timestamp, so allow ancestors that contain at most 1 time element.
    let anc = card?.parentElement;
    for (let d = 0; d < 3 && anc; d++) {
      if (anc.tagName === 'BODY' || anc.tagName === 'HTML' || anc.tagName === 'MAIN') break;
      if (isInsideWechatIgnoredChrome(anc)) break;
      const timeCount = anc.querySelectorAll(
        '.weui-desktop-mass__time, .publish_time, time[datetime], [class*="publish-time" i], [class*="publish_time" i], [class*="mass__time" i]'
      ).length;
      if (timeCount > 1) break;
      if (timeCount === 1 || countWechatDateMarkers(anc) <= 1) {
        const fromAnc = extractWechatDateFromScope(anc, false);
        if (fromAnc) return fromAnc;
      }
      if (countWechatDateMarkers(anc) > 1) break;
      anc = anc.parentElement;
    }
    return parseWechatDateText(rawText, false) || '';
  }

  function extractWechatTitleFromCard(card) {
    const pickFromSelector = (selector, excludePattern) => {
      for (const el of card.querySelectorAll(selector)) {
        if (isInsideWechatIgnoredChrome(el)) continue;
        if (excludePattern) {
          const cls = typeof el.className === 'string' ? el.className : '';
          if (excludePattern.test(cls)) continue;
        }
        const txt = cleanText(el.textContent, 120);
        if (txt && txt.length >= 2 && !isWechatUiNoiseLine(txt)) return txt;
        const attrTitle = cleanText(el.getAttribute?.('title'), 120);
        if (attrTitle && attrTitle.length >= 2 && !isWechatUiNoiseLine(attrTitle)) return attrTitle;
      }
      return '';
    };

    // Priority tier 1: exact WeUI/WeChat article title classes
    const tier1 = pickFromSelector(
      '.weui-desktop-mass-appmsg__title, .weui-desktop-mass-media__title, .weui-desktop-mass-appmsg__title-text, .appmsg_title, .publish_title, .weui-desktop-vm_primary'
    );
    if (tier1) return tier1;

    // Priority tier 2: direct article permalink anchors
    const tier2 = pickFromSelector('a[href*="/s/"], a[href*="/s?"]');
    if (tier2) return tier2;

    // Priority tier 3: generic titles inside the card, skipping panel/section/overview/status titles
    const tier3 = pickFromSelector(
      '.title, [class*="title" i], h3, h4',
      /panel__title|section|overview|status|sub[-_]?title|dialog|modal|hd__title|empty/i
    );
    if (tier3) return tier3;

    // Priority tier 4: first non-noise line
    const rawLines = String(card.innerText || card.textContent || '')
      .split(/\r?\n+/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 2 && !isWechatUiNoiseLine(l));
    if (rawLines.length > 0) return cleanText(rawLines[0], 120);
    const imgAlt = cleanText(card.querySelector?.('img')?.getAttribute?.('alt'), 120);
    if (imgAlt && !isWechatUiNoiseLine(imgAlt)) return imgAlt;
    return '';
  }

  function extractWechatMetricsFromCard(card, rawText) {
    let views = extractMetricByKeywords(rawText, ['阅读数', '阅读', '浏览', 'reads?', 'views?']);
    let likes = extractMetricByKeywords(rawText, ['点赞', '赞', '在看', '喜欢', 'likes?']);
    let comments = extractMetricByKeywords(rawText, ['留言', '评论', 'comments?']);
    let shares = extractMetricByKeywords(rawText, ['分享', '转发', 'shares?']);

    if (views === 0 && likes === 0 && comments === 0 && shares === 0) {
      const labeledChunks = Array.from(card.querySelectorAll('[aria-label], [title]'))
        .map((el) => `${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''}`)
        .filter((s) => /阅读|浏览|点赞|在看|赞|留言|评论|分享|转发|read|view|like|comment|share/i.test(s))
        .join(' ');
      if (labeledChunks) {
        views = extractMetricByKeywords(labeledChunks, ['阅读数', '阅读', '浏览', 'reads?', 'views?']);
        likes = extractMetricByKeywords(labeledChunks, ['点赞', '赞', '在看', 'likes?']);
        comments = extractMetricByKeywords(labeledChunks, ['留言', '评论', 'comments?']);
        shares = extractMetricByKeywords(labeledChunks, ['分享', '转发', 'shares?']);
      }
    }

    // Fallback for icon-only data rows inside WeChat MP mass/publish items
    if (views === 0 && likes === 0 && comments === 0 && shares === 0) {
      const dataEl = card.querySelector?.(
        '.weui-desktop-mass-appmsg__data, .appmsg-data, .publish_data, [class*="appmsg__data"], [class*="meta-data"], [class*="stat"], [class*="data-list"]'
      );
      if (dataEl) {
        const nums = [];
        for (const el of dataEl.querySelectorAll('span, div, em')) {
          if (el.children.length > 0) continue;
          const t = (el.textContent || '').trim();
          if (/^\d+(?:\.\d+)?\s*(?:万|亿|[kKmMwW])?$/.test(t)) {
            nums.push(parseCompactCount(t));
          }
        }
        if (nums.length >= 3) {
          views = nums[0] || 0;
          likes = nums[1] || 0;
          comments = nums[2] || 0;
          shares = nums[3] || 0;
        }
      }
    }
    return { views, likes, comments, shares };
  }

  function detectWechatStatusFromCard(rawText) {
    const lines = String(rawText || '')
      .split(/\r?\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of lines) {
      if (/^(?:草稿|定时发表|定时发送)$/.test(line)) return 'draft';
      if (/^(?:审核中|未通过|发表失败|群发失败)$/.test(line)) return 'under_review';
    }
    return 'published';
  }

  function normalizeWechatThumbUrl(raw) {
    if (!raw || typeof raw !== 'string') return null;
    const trimmed = raw
      .trim()
      .replace(/^['"]|['"]$/g, '')
      .replace(/&amp;/g, '&');
    if (!trimmed || /^data:/i.test(trimmed)) return null;
    const upgraded = trimmed
      .replace(/^\/\//, 'https://')
      .replace(/^http:\/\/([a-z0-9.-]*(?:qpic\.cn|qlogo\.cn|weixin\.qq\.com))(\/|$)/i, 'https://$1$2');
    const url = safeHttpsUrl(upgraded);
    if (!url) return null;
    const isWxCdn = /qpic\.cn|qlogo\.cn/i.test(url);
    if (isWxCdn) {
      if (/1x1|blank\.gif|spacer\.gif|emoji/i.test(url)) return null;
      return url;
    }
    if (/avatar|headimg|emoji|\/icon|\/logo|1x1|blank\.gif|spacer\.gif|\/cgi-bin\/getheadimg|res\.wx\.qq\.com\/mpres/i.test(url)) {
      return null;
    }
    return url;
  }

  function isWechatThumbSizeOk(node) {
    if (!node || !node.getBoundingClientRect) return true;
    const r = node.getBoundingClientRect();
    // Accept compact WeChat 2.35:1 covers (e.g. 64x27, 70x30) while ignoring tiny icons
    return r.width === 0 || (r.width >= 32 && r.height >= 20);
  }

  function extractWechatThumbFromNode(scope) {
    if (!scope || !scope.querySelectorAll) return null;
    // 1. <img> tags — test each attribute individually so a rejected data-src never skips src/currentSrc
    const imgs = Array.from(scope.querySelectorAll('img'));
    const imgAttrs = ['data-src', 'data-original', 'data-lazy-src', 'data-cover', 'data-thumb'];
    for (const img of imgs) {
      if (!isWechatThumbSizeOk(img)) continue;
      const candidates = [
        ...imgAttrs.map((a) => img.getAttribute(a)),
        img.currentSrc,
        img.getAttribute('src'),
      ];
      for (const raw of candidates) {
        const url = normalizeWechatThumbUrl(raw);
        if (url) return url;
      }
    }
    // 2. Explicit cover/thumb data attributes & CSS background-image on WeUI thumb/cover elements
    const bgNodes = [
      scope,
      ...Array.from(
        scope.querySelectorAll(
          '[style*="background" i], .weui-desktop-mass-appmsg__thumb, .weui-desktop-mass-media__thumb, .weui-desktop-mass-appmsg__hd, .appmsg_thumb, [data-cover], [data-thumb], [data-bg], [class*="thumb" i], [class*="cover" i], [class*="poster" i], [class*="pic" i], [class*="img" i], [class*="media" i]'
        )
      ).slice(0, 36),
    ];
    for (const node of bgNodes) {
      if (!isWechatThumbSizeOk(node)) continue;
      for (const attr of ['data-cover', 'data-thumb', 'data-bg', 'data-src']) {
        const val = node.getAttribute?.(attr);
        if (val && /qpic\.cn|qlogo\.cn|\.(?:jpe?g|png|webp|gif)(?:\?|$)/i.test(val)) {
          const url = normalizeWechatThumbUrl(val);
          if (url) return url;
        }
      }
      let bg = node.getAttribute?.('style') || '';
      if (!/url\(/i.test(bg)) {
        try {
          bg = window.getComputedStyle(node).backgroundImage || '';
        } catch {
          bg = '';
        }
      }
      if (!bg || !/url\(/i.test(bg)) continue;
      const urlRe = /url\((?:["']?)([^"')]+)(?:["']?)\)/gi;
      let m;
      while ((m = urlRe.exec(bg)) !== null) {
        const url = normalizeWechatThumbUrl(m[1]);
        if (url) return url;
      }
    }
    return null;
  }

  function extractWechatThumbUrl(card) {
    const direct = extractWechatThumbFromNode(card);
    if (direct) return direct;
    // Check immediate cover siblings (e.g. .weui-desktop-mass-appmsg__hd next to __bd)
    for (const sib of [card?.previousElementSibling, card?.nextElementSibling]) {
      if (!sib || isInsideWechatIgnoredChrome(sib)) continue;
      const sibCls = typeof sib.className === 'string' ? sib.className : '';
      const looksLikeCover =
        /thumb|cover|hd\b|pic|img|media|poster/i.test(sibCls) ||
        Boolean(sib.querySelector?.('img, [style*="background" i], .weui-desktop-mass-appmsg__thumb'));
      if (!looksLikeCover) continue;
      if (countWechatArticleLinks(sib) > 1 || countWechatDateMarkers(sib) > 1) continue;
      const fromSib = extractWechatThumbFromNode(sib);
      if (fromSib) return fromSib;
    }
    // WeUI frequently places the cover thumb inside a parent wrapper around __bd
    let anc = card?.parentElement;
    for (let d = 0; d < 2 && anc; d++) {
      if (anc.tagName === 'BODY' || anc.tagName === 'HTML' || anc.tagName === 'MAIN') break;
      if (isInsideWechatIgnoredChrome(anc)) break;
      if (countWechatArticleLinks(anc) > 1 || countWechatDateMarkers(anc) > 1) break;
      if (anc.querySelectorAll('.weui-desktop-mass-appmsg__bd, .weui-desktop-mass-appmsg__thumb').length > 1) break;
      const fromParent = extractWechatThumbFromNode(anc);
      if (fromParent) return fromParent;
      anc = anc.parentElement;
    }
    return null;
  }

  function buildWechatItemFromCard(card, pageCanonicalUrl, forcedParsed) {
    const rawText = String(card.innerText || card.textContent || '');
    const title = extractWechatTitleFromCard(card);
    const itemId = forcedParsed?.id || extractWechatIdFromCard(card);
    const thumbnailUrl = extractWechatThumbUrl(card);
    const publishedAt = extractWechatDateFromCard(card, rawText);

    const hashSeed = `${pageCanonicalUrl}:${title.slice(0, 120)}:${publishedAt}:${(thumbnailUrl || '').slice(-48)}`;
    const hashId = hashTextKey(hashSeed);
    const finalId = itemId || `wx_${hashId}`;
    const externalUrl = forcedParsed?.url || pageCanonicalUrl;
    const externalKey = forcedParsed?.url
      ? `url:${forcedParsed.url}`
      : itemId
        ? `wx:${itemId}`
        : `wx:${pageCanonicalUrl}:${hashId}`;

    const cleanBodyLines = rawText
      .split(/\r?\n+/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 2 && !isWechatUiNoiseLine(l));
    const excerpt = cleanPreviewText(cleanBodyLines.join('\n') || title, 1200);

    return {
      platform: 'wechat_mp',
      externalKey,
      externalId: finalId,
      externalUrl,
      title: title || `WeChat Article ${finalId}`,
      excerpt,
      thumbnailUrl: thumbnailUrl || undefined,
      mediaType: card.querySelector?.('video') ? 'video' : thumbnailUrl ? 'image' : 'text',
      platformStatus: detectWechatStatusFromCard(rawText),
      metrics: extractWechatMetricsFromCard(card, rawText),
      publishedAt,
    };
  }

  function findWechatCardForLink(linkEl) {
    // Prefer the per-article container first so multi-article mass-sends produce one card per article
    const perArticle = linkEl.closest?.(
      '.weui-desktop-mass-appmsg__item, .weui-desktop-mass-appmsg, .weui-desktop-mass-appmsg__bd, .appmsg_item, .weui-desktop-mass-media__item, .publish_item, .weui-desktop-table__row, tr, li, [class*="publish_item"], [class*="publish-item"], [class*="appmsg-item"]'
    );
    if (perArticle && countWechatArticleLinks(perArticle) <= 1) {
      return perArticle;
    }
    const preferred = linkEl.closest?.(
      '.weui-desktop-mass__item, .weui-desktop-block__item, [class*="mass__item"], [class*="mass-item"]'
    );
    if (preferred && countWechatArticleLinks(preferred) <= 1 && countWechatDateMarkers(preferred) <= 1) {
      return preferred;
    }
    let cur = linkEl;
    let best = linkEl.parentElement || linkEl;
    for (let d = 0; d < 7 && cur && cur.parentElement; d++) {
      const p = cur.parentElement;
      if (p.tagName === 'BODY' || p.tagName === 'HTML' || p.tagName === 'MAIN') break;
      if (isInsideWechatIgnoredChrome(p)) break;
      if (countWechatArticleLinks(p) > 1 || countWechatDateMarkers(p) > 1) break;
      best = p;
      cur = p;
    }
    return best;
  }

  function isWechatSummaryOrEmptyCard(txt) {
    return /^(?:总用户数|昨日新增|昨日阅读|净增关注|昨日消息|累计用户|暂无|暂无数据|查看全部|新的创作|立即创作|发布|官方公告|系统消息|更多)/.test(
      txt
    );
  }

  function extractWechatMp() {
    const items = [];
    const roots = collectSyncRoots(document);
    const pageCanonicalUrl = `${window.location.origin}${window.location.pathname.replace(/\/+$/, '')}`;

    // Pass 1: /s/<code> or /s?__biz=...&mid=...&idx=...&sn=... links across all roots
    for (const root of roots) {
      for (const a of root.querySelectorAll('a[href*="/s/"], a[href*="/s?"]')) {
        if (isInsideWechatIgnoredChrome(a)) continue;
        const parsed = parseWechatArticleUrl(a.getAttribute('href'));
        if (!parsed) continue;
        const card = findWechatCardForLink(a);
        const title = extractWechatTitleFromCard(card);
        if (!title && !card.querySelector('img')) continue;
        items.push(buildWechatItemFromCard(card, pageCanonicalUrl, parsed));
      }
    }

    // Pass 2: WeChat MP /cgi-bin/home & publish list cards/rows (even without /s/ hrefs)
    if (items.length === 0) {
      const cardCandidates = [];
      for (const root of roots) {
        const els = root.querySelectorAll(
          '.weui-desktop-mass__item, .weui-desktop-mass-appmsg__item, .weui-desktop-mass-appmsg, .weui-desktop-mass-appmsg__bd, .weui-desktop-media__item, .publish_item, .appmsg_item, .weui-desktop-table__row, tr, [data-appmsgid], [data-msgid], [class*="publish-item"], [class*="publish_item"], [class*="mass-item"], [class*="mass__item"], [class*="recent-item"], [class*="article-card"], [class*="appmsg-item"]'
        );
        for (const el of els) {
          if (isInsideWechatIgnoredChrome(el)) continue;
          if (el.closest('thead') || (el.tagName === 'TR' && el.querySelectorAll('td').length === 0)) continue;
          if (el.querySelector('h1, [role="tablist"]')) continue;
          const txt = (el.textContent || '').trim();
          if (!txt || txt.length < 4) continue;
          if (isWechatSummaryOrEmptyCard(txt)) continue;
          if (countWechatDateMarkers(el) > 1) continue;
          cardCandidates.push(el);
        }
      }
      const candSet = new Set(cardCandidates);
      const singleCards = cardCandidates.filter((el) => {
        for (const other of cardCandidates) {
          if (other !== el && el.contains(other)) return false;
        }
        return candSet.has(el);
      });
      for (const card of singleCards) {
        const txt = (card.textContent || '').trim();
        const title = extractWechatTitleFromCard(card);
        if (!title) continue;
        const hasSignal = Boolean(
          card.querySelector('img, [data-appmsgid], [data-msgid]') ||
            /(?:发表于|发布于|已发表|已群发|阅读|点赞|在看|留言|分享|转发|编辑|删除|查看数据|\d{4}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}|\d{1,2}\s*月\s*\d{1,2}\s*日|(?:今天|昨天)\s*\d{1,2}:\d{2})/.test(
              txt
            )
        );
        if (!hasSignal) continue;
        items.push(buildWechatItemFromCard(card, pageCanonicalUrl, null));
      }
    }

    // Pass 3: structural fallback anchored on "已发表" / "已群发" / "发表于" / date leaf nodes
    if (items.length === 0) {
      const seenCards = new Set();
      for (const root of roots) {
        const anchors = [];
        for (const el of root.querySelectorAll('span, div, p, em, td')) {
          if (el.children.length > 0) continue;
          if (isInsideWechatIgnoredChrome(el)) continue;
          const t = (el.textContent || '').trim();
          if (
            /^(?:已发表|已群发|发表于|发布于)/.test(t) ||
            /^(?:今天|昨天|前天|星期[一二三四五六日天])\s*\d{1,2}:\d{2}/.test(t) ||
            /^\d{4}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}/.test(t)
          ) {
            anchors.push(el);
          }
        }
        for (const anchor of anchors) {
          let cur = anchor;
          let best = null;
          for (let d = 0; d < 9 && cur && cur.parentElement; d++) {
            const p = cur.parentElement;
            if (p.tagName === 'BODY' || p.tagName === 'HTML' || p.tagName === 'MAIN') break;
            if (isInsideWechatIgnoredChrome(p) || p.querySelector('h1, nav, [role="tablist"]')) break;
            if (countWechatDateMarkers(p) > 1) break;
            const txt = (p.textContent || '').trim();
            if (isWechatSummaryOrEmptyCard(txt)) break;
            const hasMediaOrMetrics = Boolean(
              p.querySelector('img') || /(?:阅读|点赞|在看|留言|分享|转发|编辑|删除)/.test(txt)
            );
            if (hasMediaOrMetrics) best = p;
            cur = p;
          }
          if (!best || seenCards.has(best)) continue;
          seenCards.add(best);
          const title = extractWechatTitleFromCard(best);
          if (!title) continue;
          items.push(buildWechatItemFromCard(best, pageCanonicalUrl, null));
        }
      }
    }

    return items;
  }

  const platform = detectPlatform(window.location.href);
  if (!platform) {
    return {
      ok: false,
      error: 'Open one of the 10 supported platform profile or creator pages before syncing.',
      pageUrl: window.location.href,
      items: [],
    };
  }

  const syncMode = window.__POSTROUTER_SYNC_MODE__ || 'full';
  try {
    delete window.__POSTROUTER_SYNC_MODE__;
  } catch {
    window.__POSTROUTER_SYNC_MODE__ = undefined;
  }
  const account = await detectPageAccount(platform);
  if (syncMode === 'account_only') {
    return {
      ok: true,
      platform,
      pageUrl: window.location.href,
      account: account || undefined,
      items: [],
      accountOnly: true,
    };
  }
  let rawItems = [];
  try {
    switch (platform) {
      case 'x':
        rawItems = extractX(account);
        break;
      case 'linkedin':
        rawItems = extractLinkedIn();
        break;
      case 'reddit':
        rawItems = extractReddit();
        break;
      case 'instagram':
        rawItems = extractInstagram();
        break;
      case 'tiktok':
        rawItems = extractTikTok();
        break;
      case 'facebook':
        rawItems = await extractFacebook();
        break;
      case 'xiaohongshu':
        rawItems = extractXiaohongshu();
        break;
      case 'douyin':
        rawItems = extractDouyin();
        break;
      case 'bilibili':
        rawItems = extractBilibili();
        break;
      case 'wechat_mp':
        rawItems = extractWechatMp();
        break;
    }
  } catch (err) {
    return {
      ok: false,
      platform,
      pageUrl: window.location.href,
      error: `Failed to scan ${platform} page: ${err?.message || 'unexpected page structure'}`,
      items: [],
    };
  }

  const items = dedupeItems(rawItems).map((item) => ({
    ...item,
    accountHandle: item.accountHandle || account?.handle || undefined,
    accountName: item.accountName || account?.displayName || undefined,
  }));

  let emptyMessage;
  if (items.length === 0 && platform === 'bilibili') {
    const pageText = String(document.body?.innerText || document.body?.textContent || '').replace(/\s+/g, ' ');
    if (
      /你还没有投过一个稿件|暂无稿件|全部稿件\s*0\b[\s\S]{0,80}已发布\s*0\b/.test(pageText)
    ) {
      emptyMessage =
        'No published videos found on this Bilibili account yet (全部稿件 0). Upload a video or switch to the 图文管理 tab to sync image posts.';
    }
  }

  return {
    ok: true,
    platform,
    pageUrl: window.location.href,
    account: account || undefined,
    items,
    emptyMessage,
    diag: items.length === 0 && !emptyMessage ? collectSyncDiag(platform) : undefined,
  };
})();
