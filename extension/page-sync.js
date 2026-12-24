// PostRouter Open & Fill — Single-Page Read-Only Account Sync Extractor
// Strictly user-triggered from the extension popup on the currently active tab.
// Zero cookies read, zero network requests, zero background scraping, zero auto-scrolling.

(() => {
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

  function parseDateIso(raw) {
    if (!raw) return new Date().toISOString();
    const s = String(raw).trim();
    const direct = Date.parse(s);
    if (Number.isFinite(direct) && direct > 946684800000) {
      return new Date(direct).toISOString();
    }
    const ymd = /(\d{4})[-/年.](\d{1,2})[-/月.](\d{1,2})/.exec(s);
    if (ymd) {
      const d = new Date(Date.UTC(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3])));
      if (Number.isFinite(d.getTime())) return d.toISOString();
    }
    return new Date().toISOString();
  }

  function extractTitleExcerpt(rawText, fallbackTitle) {
    const full = cleanText(rawText, 400);
    if (!full) return { title: fallbackTitle, excerpt: '' };
    return {
      title: full.slice(0, 90),
      excerpt: full.slice(0, 140),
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
        // Keep whichever version has richer metrics or text
        const scoreOld =
          (existing.metrics?.views || 0) +
          (existing.metrics?.likes || 0) +
          (existing.metrics?.comments || 0) +
          (existing.thumbnailUrl ? 10 : 0);
        const scoreNew =
          (item.metrics?.views || 0) +
          (item.metrics?.likes || 0) +
          (item.metrics?.comments || 0) +
          (item.thumbnailUrl ? 10 : 0);
        if (scoreNew > scoreOld) {
          map.set(item.externalKey, {
            ...existing,
            ...item,
            title: item.title || existing.title,
            excerpt: item.excerpt || existing.excerpt,
            thumbnailUrl: item.thumbnailUrl || existing.thumbnailUrl,
          });
        }
      }
    }
    return Array.from(map.values()).slice(0, 60);
  }

  function extractX() {
    const items = [];
    for (const article of document.querySelectorAll('article[data-testid="tweet"]')) {
      const statusLink = article.querySelector('a[href*="/status/"]');
      const href = statusLink ? safeHttpsUrl(statusLink.getAttribute('href')) : null;
      if (!href) continue;
      const idMatch = /\/status\/(\d+)/.exec(href);
      if (!idMatch) continue;
      const canonical = href.split('?')[0].replace(/\/(photo|video|analytics).*$/, '');
      const textEl = article.querySelector('[data-testid="tweetText"]');
      const timeEl = article.querySelector('time[datetime]');
      const replyEl = article.querySelector('[data-testid="reply"]');
      const retweetEl = article.querySelector('[data-testid="retweet"], [data-testid="unretweet"]');
      const likeEl = article.querySelector('[data-testid="like"], [data-testid="unlike"]');
      const viewsLink = article.querySelector('a[href*="/analytics"]');
      const mediaImg = article.querySelector('[data-testid="tweetPhoto"] img, video[poster]');
      const thumbnailUrl = mediaImg
        ? mediaImg.tagName === 'VIDEO'
          ? safeHttpsUrl(mediaImg.getAttribute('poster'))
          : safeThumbUrl(mediaImg)
        : null;
      const hasVideo = Boolean(article.querySelector('video, [data-testid="videoPlayer"]'));
      const { title, excerpt } = extractTitleExcerpt(textEl?.textContent, `X Post ${idMatch[1]}`);
      items.push({
        platform: 'x',
        externalKey: `url:${canonical}`,
        externalId: idMatch[1],
        externalUrl: canonical,
        title,
        excerpt,
        thumbnailUrl: thumbnailUrl || undefined,
        mediaType: hasVideo ? 'video' : thumbnailUrl ? 'image' : 'text',
        platformStatus: 'published',
        metrics: {
          views: parseCompactCount(viewsLink?.getAttribute('aria-label') || viewsLink?.textContent),
          likes: parseCompactCount(likeEl?.getAttribute('aria-label') || likeEl?.textContent),
          comments: parseCompactCount(replyEl?.getAttribute('aria-label') || replyEl?.textContent),
          shares: parseCompactCount(retweetEl?.getAttribute('aria-label') || retweetEl?.textContent),
        },
        publishedAt: parseDateIso(timeEl?.getAttribute('datetime')),
      });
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

  function canonicalLinkedInPostUrl(rawUrl, fallbackUrn) {
    const urn = decodeLinkedInUrn(rawUrl) || decodeLinkedInUrn(fallbackUrn);
    if (rawUrl) {
      const safe = safeHttpsUrl(rawUrl);
      if (safe) {
        const clean = safe.split('?')[0];
        if (/\/analytics\/post-summary\//i.test(clean) && urn) {
          return { url: `https://www.linkedin.com/feed/update/${urn}/`, urn };
        }
        if (/\/feed\/update\/urn:li:/i.test(clean) || /\/posts\//i.test(clean)) {
          return { url: clean, urn: urn || decodeLinkedInUrn(clean) };
        }
      }
    }
    if (urn) {
      return { url: `https://www.linkedin.com/feed/update/${urn}/`, urn };
    }
    return null;
  }

  function cleanLinkedInPostText(raw) {
    return cleanText(
      String(raw || '')
        .replace(/(\.\.\.\s*)?(see more|show more|view analytics|boost|promote|edit post|delete post|more actions|copy link|open menu)/gi, ' ')
        .replace(/\b\d+(?:[.,]\d+)?\s*[kKmM]?\s*(impressions?|views?|reactions?|likes?|comments?|reposts?|shares?)\b/gi, ' ')
        .replace(/\s+/g, ' '),
      360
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

  function findLinkedInCardForNode(node) {
    const preferred = node.closest?.(
      'tr, [role="row"], .feed-shared-update-v2, [data-urn^="urn:li:activity:"], [data-urn^="urn:li:ugcPost:"], article, li'
    );
    if (preferred) {
      const urnSet = new Set();
      for (const el of preferred.querySelectorAll('a[href]')) {
        const u = decodeLinkedInUrn(el.getAttribute('href'));
        if (u) urnSet.add(u);
      }
      if (urnSet.size <= 1) return preferred;
    }
    // Climb up divs until we have a concise single-post card
    let cur = node;
    let best = node.parentElement || node;
    for (let depth = 0; depth < 7 && cur && cur.parentElement; depth++) {
      const parent = cur.parentElement;
      if (parent.tagName === 'BODY' || parent.tagName === 'MAIN' || parent.tagName === 'TABLE') break;
      const urnCount = new Set(
        Array.from(parent.querySelectorAll('a[href*="urn:li:"], a[href*="urn%3Ali%3A"], a[href*="/analytics/post-summary/"]'))
          .map((a) => decodeLinkedInUrn(a.getAttribute('href')))
          .filter(Boolean)
      ).size;
      if (urnCount > 1) break;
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

  function buildLinkedInItem(card, canonical, urn) {
    const extId = urn || /(activity-\d+)/.exec(canonical)?.[1] || canonical.slice(-24);
    const descEl = card.querySelector(
      '.feed-shared-update-v2__description, .update-components-text, [class*="commentary"], [class*="post-text"], [class*="description"], [dir="ltr"], p'
    );
    const rawText = descEl?.textContent || card.textContent || '';
    const cleaned = cleanLinkedInPostText(rawText);
    const likesEl = card.querySelector('.social-details-social-counts__reactions-count, button[aria-label*="reaction" i]');
    const countsText = card.querySelector('.social-details-social-counts')?.textContent || card.textContent || '';

    let views = extractMetricByKeywords(countsText, ['impressions', 'impression', 'views', 'view', '次展示', '浏览']);
    let likes =
      parseCompactCount(likesEl?.textContent || likesEl?.getAttribute('aria-label')) ||
      extractMetricByKeywords(countsText, ['reactions', 'reaction', 'likes', 'like', '赞']);
    let comments = extractMetricByKeywords(countsText, ['comments', 'comment', '评论']);
    let shares = extractMetricByKeywords(countsText, ['reposts', 'repost', 'shares', 'share', '转发']);
    let dateRaw = card.querySelector('time[datetime], .update-components-actor__sub-description')?.getAttribute?.('datetime') ||
      card.querySelector('time, .update-components-actor__sub-description')?.textContent || '';

    if (card.tagName === 'TR' || card.getAttribute('role') === 'row') {
      const colMap = getLinkedInTableColumnMap(card);
      const cells = Array.from(card.querySelectorAll('td, [role="cell"]'));
      if (colMap && cells.length > 0) {
        if (!views && colMap.views != null && cells[colMap.views]) views = parseCompactCount(cells[colMap.views].textContent);
        if (!likes && colMap.likes != null && cells[colMap.likes]) likes = parseCompactCount(cells[colMap.likes].textContent);
        if (!comments && colMap.comments != null && cells[colMap.comments]) comments = parseCompactCount(cells[colMap.comments].textContent);
        if (!shares && colMap.shares != null && cells[colMap.shares]) shares = parseCompactCount(cells[colMap.shares].textContent);
        if (!dateRaw && colMap.date != null && cells[colMap.date]) dateRaw = cells[colMap.date].textContent || '';
      }
    }

    const thumbnailUrl = safeThumbUrl(pickLinkedInMediaImg(card));
    const { title, excerpt } = extractTitleExcerpt(cleaned, `LinkedIn Post ${extId}`);
    return {
      platform: 'linkedin',
      externalKey: `url:${canonical}`,
      externalId: extId,
      externalUrl: canonical,
      title,
      excerpt,
      thumbnailUrl: thumbnailUrl || undefined,
      mediaType: card.querySelector('video') ? 'video' : thumbnailUrl ? 'image' : 'text',
      platformStatus: 'published',
      metrics: { views, likes, comments, shares },
      publishedAt: parseDateIso(dateRaw || card.textContent),
    };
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
        const resolved = canonicalLinkedInPostUrl(a.getAttribute('href'), '');
        if (!resolved) continue;
        const card = findLinkedInCardForNode(a);
        items.push(buildLinkedInItem(card, resolved.url, resolved.urn));
      }

      const urnNodes = root.querySelectorAll(
        '[data-urn], [data-entity-urn], [data-activity-urn], [data-chameleon-result-urn], [data-id*="urn:li:"], [data-href*="urn:li:"]'
      );
      for (const node of urnNodes) {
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
    for (const root of roots) {
      links += root.querySelectorAll('a[href]').length;
      urnLinks += root.querySelectorAll('a[href*="urn:li:"], a[href*="urn%3Ali%3A"], a[href*="/analytics/post-summary/"], a[href*="/posts/"], a[href*="/feed/update/"]').length;
      urnAttrs += root.querySelectorAll('[data-urn], [data-entity-urn], [data-activity-urn]').length;
      rows += root.querySelectorAll('tr, [role="row"]').length;
      articles += root.querySelectorAll('article').length;
      iframes += root.querySelectorAll('iframe').length;
    }
    return `path=${window.location.pathname} roots=${roots.length} links=${links} urnLinks=${urnLinks} urnAttrs=${urnAttrs} rows=${rows} articles=${articles} iframes=${iframes} platform=${platform}`;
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
      items.push({
        platform: 'reddit',
        externalKey: `url:${canonical}`,
        externalId: extId,
        externalUrl: canonical,
        title: postTitle || `Reddit Post ${extId}`,
        excerpt: cleanText(bodyEl?.textContent || postTitle, 140),
        thumbnailUrl: thumbnailUrl || undefined,
        mediaType: post.getAttribute('post-type') === 'video' ? 'video' : thumbnailUrl ? 'image' : 'text',
        platformStatus: 'published',
        metrics: {
          views: 0,
          likes: parseCompactCount(post.getAttribute('score')),
          comments: parseCompactCount(post.getAttribute('comment-count')),
          shares: 0,
        },
        publishedAt: parseDateIso(post.getAttribute('created-timestamp')),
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
        items.push({
          platform: 'reddit',
          externalKey: `url:${canonical}`,
          externalId: thing.getAttribute('data-fullname') || canonical.slice(-16),
          externalUrl: canonical,
          title: cleanText(titleEl?.textContent, 120) || 'Reddit Post',
          excerpt: cleanText(titleEl?.textContent, 140),
          thumbnailUrl: safeThumbUrl(thumbEl) || undefined,
          mediaType: 'image',
          platformStatus: 'published',
          metrics: {
            views: 0,
            likes: parseCompactCount(scoreEl?.textContent),
            comments: parseCompactCount(commentsEl?.textContent),
            shares: 0,
          },
          publishedAt: parseDateIso(timeEl?.getAttribute('datetime')),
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
      const alt = cleanText(img?.getAttribute('alt') || a.textContent, 140);
      items.push({
        platform: 'instagram',
        externalKey: `url:${canonical}`,
        externalId: match[2],
        externalUrl: canonical,
        title: alt ? alt.slice(0, 90) : `Instagram ${match[1] === 'reel' ? 'Reel' : 'Post'} ${match[2]}`,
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
        publishedAt: new Date().toISOString(),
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
      const rawTitle = cleanText(img?.getAttribute('alt') || a.textContent || cardText, 140);
      items.push({
        platform: 'tiktok',
        externalKey: `url:${canonical}`,
        externalId: match[2],
        externalUrl: canonical,
        title: rawTitle ? rawTitle.slice(0, 90) : `TikTok ${match[1]} ${match[2]}`,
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
        publishedAt: parseDateIso(cardText),
      });
    }
    return items;
  }

  function extractFacebook() {
    const items = [];
    for (const article of document.querySelectorAll('[role="article"]')) {
      const link = article.querySelector('a[href*="/posts/"], a[href*="/permalink/"], a[href*="story_fbid="]');
      const url = link ? safeHttpsUrl(link.getAttribute('href')) : null;
      if (!url) continue;
      const canonical = url.includes('story_fbid=') ? url : url.split('?')[0];
      const text = cleanText(article.textContent, 300);
      const img = Array.from(article.querySelectorAll('img')).find((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width === 0 || rect.width >= 100;
      });
      items.push({
        platform: 'facebook',
        externalKey: `url:${canonical}`,
        externalId: canonical.slice(-24),
        externalUrl: canonical,
        title: text.slice(0, 90) || 'Facebook Post',
        excerpt: text.slice(0, 140),
        thumbnailUrl: safeThumbUrl(img) || undefined,
        mediaType: article.querySelector('video') ? 'video' : 'image',
        platformStatus: 'published',
        metrics: {
          views: extractMetricByKeywords(text, ['views', 'view']),
          likes: extractMetricByKeywords(text, ['likes', 'like', 'reactions']),
          comments: extractMetricByKeywords(text, ['comments', 'comment']),
          shares: extractMetricByKeywords(text, ['shares', 'share']),
        },
        publishedAt: parseDateIso(text),
      });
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
      items.push({
        platform,
        externalKey: `url:${canonical}`,
        externalId: match[1],
        externalUrl: canonical || `${urlPrefix}${match[1]}`,
        title: title || `${platform} ${match[1]}`,
        excerpt: cleanText(cardText, 140),
        thumbnailUrl: safeThumbUrl(img) || undefined,
        mediaType: platform === 'douyin' || platform === 'bilibili' ? 'video' : 'image',
        platformStatus: 'published',
        metrics: {
          views: extractMetricByKeywords(cardText, viewKeywords),
          likes: extractMetricByKeywords(cardText, ['点赞', '赞', '在看', 'like']),
          comments: extractMetricByKeywords(cardText, ['评论', 'comment']),
          shares: extractMetricByKeywords(cardText, ['分享', '转发', 'share']),
        },
        publishedAt: parseDateIso(cardText),
      });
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

  let rawItems = [];
  switch (platform) {
    case 'x':
      rawItems = extractX();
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
      rawItems = extractFacebook();
      break;
    case 'xiaohongshu':
      rawItems = extractChineseCreatorList(
        'xiaohongshu',
        'a[href*="/explore/"], a[href*="/discovery/item/"]',
        /\/(?:explore|discovery\/item)\/([a-zA-Z0-9]{12,})/,
        'https://www.xiaohongshu.com/explore/',
        ['阅读', '浏览', '观看', 'views']
      );
      break;
    case 'douyin':
      rawItems = extractChineseCreatorList(
        'douyin',
        'a[href*="/video/"], a[href*="/note/"]',
        /\/(?:video|note)\/(\d{8,})/,
        'https://www.douyin.com/video/',
        ['播放', '浏览', 'views']
      );
      break;
    case 'bilibili':
      rawItems = extractChineseCreatorList(
        'bilibili',
        'a[href*="/video/BV"], a[href*="/read/cv"], a[href*="t.bilibili.com/"]',
        /(BV[0-9A-Za-z]+|cv\d+|\d{10,})/,
        'https://www.bilibili.com/video/',
        ['播放', '阅读', 'views']
      );
      break;
    case 'wechat_mp':
      rawItems = extractChineseCreatorList(
        'wechat_mp',
        'a[href*="mp.weixin.qq.com/s"]',
        /\/s\/([A-Za-z0-9_-]+)/,
        'https://mp.weixin.qq.com/s/',
        ['阅读', '浏览', 'views']
      );
      break;
  }

  const items = dedupeItems(rawItems);
  return {
    ok: true,
    platform,
    pageUrl: window.location.href,
    items,
    diag: items.length === 0 ? collectSyncDiag(platform) : undefined,
  };
})();
