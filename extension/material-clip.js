// PostRouter Quick Save — Pure DOM Material Clipper
// Zero innerHTML/outerHTML/eval, strictly read-only on active tab.

(() => {
  try {
    const proto = window.location.protocol;
    if (proto !== 'https:' && proto !== 'http:') {
      return { ok: false, error: 'Only HTTP and HTTPS pages can be saved as Materials.' };
    }

    const cleanText = (str) =>
      String(str || '')
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]+/g, ' ')
        .replace(/\n[ \t]+/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

    const getMeta = (names) => {
      for (const name of names) {
        const el =
          document.querySelector(`meta[property="${name}"]`) ||
          document.querySelector(`meta[name="${name}"]`) ||
          document.querySelector(`meta[itemprop="${name}"]`);
        const val = el?.getAttribute('content')?.trim();
        if (val) return val;
      }
      return '';
    };

    const resolveSafeUrl = (raw, httpsOnly = false) => {
      if (!raw || typeof raw !== 'string') return '';
      const trimmed = raw.trim();
      if (!trimmed || /^blob:|^data:|^javascript:/i.test(trimmed)) return '';
      try {
        const parsed = new URL(trimmed, window.location.href);
        if (httpsOnly ? parsed.protocol !== 'https:' : parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          return '';
        }
        return parsed.toString().slice(0, 1000);
      } catch {
        return '';
      }
    };

    const parseCompactCount = (raw) => {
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
    };

    const extractMetricByKeywords = (text, keywords) => {
      const normalized = String(text || '').replace(/\s+/g, ' ');
      for (const kw of keywords) {
        const after = new RegExp(`${kw}[:：\\s]*([0-9]+(?:[.,][0-9]+)?\\s*(?:亿|万|[kKmMbBwW])?)`, 'i').exec(normalized);
        if (after) return parseCompactCount(after[1]);
        const before = new RegExp(`([0-9]+(?:[.,][0-9]+)?\\s*(?:亿|万|[kKmMbBwW])?)\\s*${kw}`, 'i').exec(normalized);
        if (before) return parseCompactCount(before[1]);
      }
      return 0;
    };

    const safeDateIsoFromMs = (ms) => {
      const now = Date.now();
      if (!Number.isFinite(ms) || ms < 1104537600000 || ms > now + 24 * 60 * 60 * 1000) {
        return null;
      }
      return new Date(ms).toISOString();
    };

    const decodeXSnowflakeIso = (idStr) => {
      if (!/^\d{15,22}$/.test(String(idStr || ''))) return null;
      try {
        const ms = Number((BigInt(idStr) >> 22n) + 1288834974657n);
        return safeDateIsoFromMs(ms);
      } catch {
        return null;
      }
    };

    const decodeLinkedInSnowflakeIso = (urnOrId) => {
      const m = /(?:urn:li:(?:activity|ugcPost|share):|activity[-_])(\d{18,20})/i.exec(String(urnOrId || ''));
      if (!m) return null;
      try {
        const ms = Number(BigInt(m[1]) >> 22n);
        return safeDateIsoFromMs(ms);
      } catch {
        return null;
      }
    };

    const decodeTikTokStyleSnowflakeIso = (idStr) => {
      if (!/^\d{16,22}$/.test(String(idStr || ''))) return null;
      try {
        const sec = Number(BigInt(idStr) >> 32n);
        return safeDateIsoFromMs(sec * 1000);
      } catch {
        return null;
      }
    };

    const parseDateIso = (raw) => {
      if (raw == null || raw === '') return null;
      if (typeof raw === 'number') {
        const ms = raw < 1e11 ? raw * 1000 : raw;
        return safeDateIsoFromMs(ms);
      }
      const s = String(raw).trim();
      if (!s) return null;

      if (/^\d{10,13}$/.test(s)) {
        const num = Number(s);
        return safeDateIsoFromMs(s.length === 10 ? num * 1000 : num);
      }

      const isoMatch = /\b(\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?)\b/.exec(s);
      if (isoMatch) {
        const parsed = Date.parse(isoMatch[1]);
        const safe = safeDateIsoFromMs(parsed);
        if (safe) return safe;
      }

      if (s.length <= 64 && /[a-zA-Z]{3,}|[-/]/.test(s)) {
        const direct = Date.parse(s);
        const safe = safeDateIsoFromMs(direct);
        if (safe) return safe;
      }

      const ymd = /(\d{4})\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})\s*日?/.exec(s);
      if (ymd) {
        const d = Date.UTC(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
        const safe = safeDateIsoFromMs(d);
        if (safe) return safe;
      }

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

      const now = Date.now();
      if (/^(just now|now)$/i.test(s) || /刚刚/.test(s)) return new Date(now).toISOString();
      if (/\byesterday\b/i.test(s) || /昨天|昨日/.test(s)) return new Date(now - 86400e3).toISOString();
      if (/前天/.test(s)) return new Date(now - 2 * 86400e3).toISOString();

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

      const relEn = /\b(\d{1,3})\s*(sec(?:ond)?s?|min(?:ute)?s?|hours?|hrs?|days?|weeks?|wks?|months?|mos?|years?|yrs?)\s*(?:ago)?\b/i.exec(s);
      if (relEn) {
        const n = Number(relEn[1]);
        const u = relEn[2].toLowerCase();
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
    };

    const isLikelyAvatarOrIcon = (url, imgEl) => {
      if (!url) return true;
      if (/profile_images|avatar|emoji|twemoji|abs-0\.twimg|favicon|icon|badge|pixel|1x1|\.svg(?:[?#]|$)/i.test(url)) {
        return true;
      }
      if (imgEl) {
        const rect = imgEl.getBoundingClientRect?.();
        const nw = imgEl.naturalWidth || 0;
        const nh = imgEl.naturalHeight || 0;
        if ((nw > 0 && nw < 64) || (nh > 0 && nh < 64)) return true;
        if (rect && ((rect.width > 0 && rect.width < 48) || (rect.height > 0 && rect.height < 48))) return true;
      }
      return false;
    };

    const collectImages = (rootEl, maxCount = 6) => {
      const seen = new Set();
      const out = [];
      if (!rootEl) return out;
      const imgs = rootEl.querySelectorAll('img');
      for (const img of imgs) {
        if (img.closest('nav, header, footer, aside')) continue;
        const raw =
          img.getAttribute('data-src') ||
          img.getAttribute('data-original') ||
          img.currentSrc ||
          img.getAttribute('src') ||
          '';
        const url = resolveSafeUrl(raw, true);
        if (!url || seen.has(url) || isLikelyAvatarOrIcon(url, img)) continue;
        seen.add(url);
        out.push(url);
        if (out.length >= maxCount) break;
      }
      return out;
    };

    const isDirectPlayableVideoUrl = (url) => {
      if (!url || !url.startsWith('https://')) return false;
      if (/\.m3u8(?:[?#]|$)|\.mpd(?:[?#]|$)/i.test(url)) return false;
      return true;
    };

    const extractVideoInfo = (rootEl) => {
      let videoUrl = '';
      let posterUrl = '';
      let hasVideoElement = false;
      const searchRoot = rootEl || document;
      const videos = searchRoot.querySelectorAll('video');
      for (const v of videos) {
        hasVideoElement = true;
        if (!posterUrl) {
          posterUrl = resolveSafeUrl(v.getAttribute('poster') || '', true);
        }
        const srcCandidates = [
          v.currentSrc,
          v.getAttribute('src'),
          ...Array.from(v.querySelectorAll('source')).map((s) => s.getAttribute('src')),
        ];
        for (const cand of srcCandidates) {
          const safe = resolveSafeUrl(cand, true);
          if (safe && isDirectPlayableVideoUrl(safe)) {
            videoUrl = safe;
            break;
          }
        }
        if (videoUrl) break;
      }
      if (!videoUrl) {
        const metaVideo = resolveSafeUrl(
          getMeta(['og:video:secure_url', 'og:video:url', 'og:video', 'twitter:player:stream']),
          true
        );
        if (metaVideo) {
          hasVideoElement = true;
          if (/\.(mp4|webm|mov|m4v)(?:[?#]|$)/i.test(metaVideo)) {
            videoUrl = metaVideo;
          }
        }
      }
      return { videoUrl, posterUrl, hasVideoElement };
    };

    const detectPlatform = (host) => {
      const h = host.toLowerCase();
      if (h === 'x.com' || h === 'twitter.com' || h.endsWith('.x.com')) return 'x';
      if (h.endsWith('linkedin.com')) return 'linkedin';
      if (h.endsWith('facebook.com')) return 'facebook';
      if (h.endsWith('instagram.com')) return 'instagram';
      if (h.endsWith('tiktok.com')) return 'tiktok';
      if (h.endsWith('reddit.com')) return 'reddit';
      if (h.endsWith('xiaohongshu.com') || h.endsWith('rednote.com')) return 'xiaohongshu';
      if (h.endsWith('douyin.com')) return 'douyin';
      if (h.endsWith('bilibili.com')) return 'bilibili';
      if (h === 'mp.weixin.qq.com') return 'wechat_mp';
      return null;
    };

    const host = window.location.hostname.toLowerCase();
    const platform = detectPlatform(host);

    const canonicalHref =
      document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
    const ogUrl = getMeta(['og:url']);
    const sourceUrl =
      resolveSafeUrl(ogUrl, false) ||
      resolveSafeUrl(canonicalHref, false) ||
      resolveSafeUrl(window.location.href, false);

    if (!sourceUrl) {
      return { ok: false, error: 'Page URL is not a valid HTTP or HTTPS address.' };
    }

    // Read JSON-LD metadata when available (great for blogs & news)
    let jsonLdDate = null;
    let jsonLdAuthor = '';
    let jsonLdImage = '';
    const jsonLdMetrics = {};
    const ldScripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const s of ldScripts) {
      try {
        const parsed = JSON.parse(s.textContent || '');
        const items = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.['@graph'])
            ? parsed['@graph']
            : [parsed];
        for (const obj of items) {
          if (!obj || typeof obj !== 'object') continue;
          if (!jsonLdDate && (obj.datePublished || obj.dateCreated)) {
            jsonLdDate = parseDateIso(obj.datePublished || obj.dateCreated);
          }
          if (!jsonLdAuthor && obj.author) {
            if (typeof obj.author === 'string') jsonLdAuthor = cleanText(obj.author);
            else if (Array.isArray(obj.author) && obj.author[0]?.name) jsonLdAuthor = cleanText(obj.author[0].name);
            else if (obj.author?.name) jsonLdAuthor = cleanText(obj.author.name);
          }
          if (!jsonLdImage && obj.image) {
            const imgCand =
              typeof obj.image === 'string'
                ? obj.image
                : Array.isArray(obj.image)
                  ? typeof obj.image[0] === 'string'
                    ? obj.image[0]
                    : obj.image[0]?.url
                  : obj.image?.url;
            jsonLdImage = resolveSafeUrl(imgCand, true);
          }
          if (Array.isArray(obj.interactionStatistic)) {
            for (const stat of obj.interactionStatistic) {
              const typeStr = String(stat?.interactionType?.['@type'] || stat?.interactionType || '').toLowerCase();
              const count = parseCompactCount(stat?.userInteractionCount);
              if (!count) continue;
              if (typeStr.includes('like')) jsonLdMetrics.likes = Math.max(jsonLdMetrics.likes || 0, count);
              else if (typeStr.includes('comment')) jsonLdMetrics.comments = Math.max(jsonLdMetrics.comments || 0, count);
              else if (typeStr.includes('share')) jsonLdMetrics.reposts = Math.max(jsonLdMetrics.reposts || 0, count);
              else if (typeStr.includes('watch') || typeStr.includes('view')) jsonLdMetrics.views = Math.max(jsonLdMetrics.views || 0, count);
            }
          }
        }
      } catch {
        // ignore malformed JSON-LD
      }
    }

    const selectionText = cleanText(window.getSelection?.()?.toString() || '');
    const metaTitle = getMeta(['og:title', 'twitter:title']);
    const metaDesc = getMeta(['og:description', 'twitter:description', 'description']);
    const metaSite = getMeta(['og:site_name']);
    const metaAuthor = getMeta(['author', 'article:author', 'twitter:creator']);
    const metaImage = resolveSafeUrl(getMeta(['og:image', 'twitter:image']) || jsonLdImage, true);
    const metaKeywords = getMeta(['keywords']);
    const metaDate = parseDateIso(
      getMeta(['article:published_time', 'og:updated_time', 'pubdate', 'publishdate', 'date', 'datePublished'])
    );

    let extractedTitle = '';
    let extractedBody = '';
    let extractedAuthor = '';
    let extractedSite = metaSite;
    let extractedDate = null;
    let mediaRoot = null;
    const metrics = { ...jsonLdMetrics };

    const addMetric = (key, val) => {
      const n = Number(val);
      if (Number.isFinite(n) && n > 0) {
        metrics[key] = Math.max(metrics[key] || 0, Math.round(n));
      }
    };

    if (platform === 'x') {
      extractedSite = 'X';
      const statusMatch = /\/status\/(\d+)/.exec(window.location.pathname) || /\/status\/(\d+)/.exec(sourceUrl);
      const targetId = statusMatch ? statusMatch[1] : null;
      const tweets = Array.from(document.querySelectorAll('article[data-testid="tweet"]'));
      const tweetEl =
        (targetId
          ? tweets.find((el) => el.querySelector(`a[href*="/status/${targetId}"]`))
          : null) ||
        tweets[0] ||
        document.querySelector('main article');

      if (tweetEl) {
        mediaRoot = tweetEl;
        extractedBody = cleanText(tweetEl.querySelector('[data-testid="tweetText"]')?.innerText || '');
        extractedAuthor = cleanText(
          tweetEl.querySelector('[data-testid="User-Name"]')?.innerText?.split('\n')[0] || ''
        );
        const timeEl = tweetEl.querySelector('time[datetime]');
        extractedDate = parseDateIso(timeEl?.getAttribute('datetime')) || decodeXSnowflakeIso(targetId);

        const groupLabel = tweetEl.querySelector('[role="group"]')?.getAttribute('aria-label') || '';
        if (groupLabel) {
          addMetric('comments', extractMetricByKeywords(groupLabel, ['repl(?:y|ies)', '回复', '评论']));
          addMetric('reposts', extractMetricByKeywords(groupLabel, ['repost(?:s)?', 'retweet(?:s)?', '转推', '转发']));
          addMetric('likes', extractMetricByKeywords(groupLabel, ['like(?:s)?', '喜欢', '点赞']));
          addMetric('bookmarks', extractMetricByKeywords(groupLabel, ['bookmark(?:s)?', '书签', '收藏']));
          addMetric('views', extractMetricByKeywords(groupLabel, ['view(?:s)?', '查看', '浏览']));
        }
        const readBtnMetric = (sel) => {
          const el = tweetEl.querySelector(sel);
          if (!el) return 0;
          const aria = el.getAttribute('aria-label') || '';
          const txt = el.innerText || el.textContent || '';
          return parseCompactCount(txt) || parseCompactCount(aria);
        };
        addMetric('comments', readBtnMetric('[data-testid="reply"]'));
        addMetric('reposts', readBtnMetric('[data-testid="retweet"]'));
        addMetric('likes', readBtnMetric('[data-testid="like"], [data-testid="unlike"]'));
        addMetric('bookmarks', readBtnMetric('[data-testid="bookmark"], [data-testid="removeBookmark"]'));
        const viewsEl = tweetEl.querySelector('a[href*="/analytics"], [aria-label*="view" i]');
        if (viewsEl) {
          addMetric('views', parseCompactCount(viewsEl.innerText || viewsEl.getAttribute('aria-label') || ''));
        }
      }
    } else if (platform === 'linkedin') {
      extractedSite = 'LinkedIn';
      const postRoot =
        document.querySelector('.feed-shared-update-v2') ||
        document.querySelector('[data-urn*="urn:li:"]') ||
        document.querySelector('main article') ||
        document.querySelector('main');
      if (postRoot) {
        mediaRoot = postRoot;
        extractedBody = cleanText(
          postRoot.querySelector('.update-components-text, .feed-shared-text')?.innerText || ''
        );
        extractedAuthor = cleanText(
          postRoot.querySelector('.update-components-actor__title, .update-components-actor__name')?.innerText?.split('\n')[0] || ''
        );
        const urn = postRoot.getAttribute('data-urn') || sourceUrl;
        const subDesc = postRoot.querySelector('time, .update-components-actor__sub-description')?.textContent || '';
        extractedDate = parseDateIso(subDesc) || decodeLinkedInSnowflakeIso(urn);
        const countsText = postRoot.querySelector('.social-details-social-counts')?.innerText || '';
        if (countsText) {
          addMetric('likes', parseCompactCount(countsText.split('\n')[0]));
          addMetric('comments', extractMetricByKeywords(countsText, ['comments?', '评论']));
          addMetric('reposts', extractMetricByKeywords(countsText, ['reposts?', '转发']));
        }
      }
    } else if (platform === 'reddit') {
      extractedSite = 'Reddit';
      const shreddit = document.querySelector('shreddit-post');
      if (shreddit) {
        mediaRoot = shreddit;
        extractedTitle = cleanText(shreddit.getAttribute('post-title') || '');
        extractedAuthor = cleanText(shreddit.getAttribute('author') || '');
        extractedDate = parseDateIso(shreddit.getAttribute('created-timestamp'));
        addMetric('likes', parseCompactCount(shreddit.getAttribute('score')));
        addMetric('comments', parseCompactCount(shreddit.getAttribute('comment-count')));
        const bodySlot = shreddit.querySelector('[slot="text-body"]');
        if (bodySlot) extractedBody = cleanText(bodySlot.innerText || '');
      }
      if (!extractedDate) {
        const tsEl = document.querySelector('faceplate-timeago, time[datetime]');
        extractedDate = parseDateIso(tsEl?.getAttribute('ts') || tsEl?.getAttribute('datetime') || tsEl?.textContent);
      }
      if (!extractedBody) {
        const legacyBody = document.querySelector('[data-test-id="post-content"] .RichTextJSON-root, .usertext-body .md');
        if (legacyBody) extractedBody = cleanText(legacyBody.innerText || '');
      }
    } else if (platform === 'xiaohongshu') {
      extractedSite = '小红书';
      mediaRoot = document.querySelector('.note-container, .media-container, main') || document;
      extractedTitle = cleanText(document.querySelector('#detail-title, .note-content .title')?.innerText || '');
      extractedBody = cleanText(document.querySelector('#detail-desc, .note-content .desc')?.innerText || '');
      extractedAuthor = cleanText(document.querySelector('.author-wrapper .username, .user-name')?.innerText || '');
      extractedDate = parseDateIso(document.querySelector('.bottom-container .date, .note-content .date')?.textContent);
      addMetric('likes', parseCompactCount(document.querySelector('.engage-bar-container .like-wrapper .count, .interact-container .like-wrapper .count')?.textContent));
      addMetric('bookmarks', parseCompactCount(document.querySelector('.engage-bar-container .collect-wrapper .count, .interact-container .collect-wrapper .count')?.textContent));
      addMetric('comments', parseCompactCount(document.querySelector('.engage-bar-container .chat-wrapper .count, .interact-container .chat-wrapper .count')?.textContent));
    } else if (platform === 'wechat_mp') {
      extractedSite = cleanText(document.querySelector('#js_name')?.innerText || '') || '微信公众号';
      mediaRoot = document.querySelector('#js_content') || document;
      extractedTitle = cleanText(document.querySelector('#activity-name')?.innerText || '');
      extractedBody = cleanText(document.querySelector('#js_content')?.innerText || '');
      extractedAuthor = cleanText(document.querySelector('#js_author_name, .rich_media_meta_text')?.innerText || '');
      extractedDate = parseDateIso(document.querySelector('#publish_time')?.textContent);
    } else if (platform === 'bilibili') {
      extractedSite = 'Bilibili';
      mediaRoot = document.querySelector('.video-container-v1, .opus-detail, .article-container, main') || document;
      extractedTitle = cleanText(
        document.querySelector('.video-info-title, .opus-module-title, .article-title')?.innerText || ''
      );
      extractedBody = cleanText(
        document.querySelector('.desc-info-text, .opus-module-content, .article-content')?.innerText || ''
      );
      extractedAuthor = cleanText(document.querySelector('.up-name, .up-detail-top .up-name')?.innerText || '');
      extractedDate = parseDateIso(
        document.querySelector('.pubdate-ip-text, .pubdate-text, .publish-text')?.textContent
      );
      addMetric('views', parseCompactCount(document.querySelector('.view-text, .view.item')?.textContent));
      addMetric('likes', parseCompactCount(document.querySelector('.video-like-info, .like-btn .count')?.textContent));
      addMetric('bookmarks', parseCompactCount(document.querySelector('.video-fav-info')?.textContent));
      addMetric('reposts', parseCompactCount(document.querySelector('.video-share-info')?.textContent));
      addMetric('comments', parseCompactCount(document.querySelector('.total-reply')?.textContent));
    } else if (platform === 'facebook') {
      extractedSite = 'Facebook';
      const article = document.querySelector('[role="article"]');
      if (article) {
        mediaRoot = article;
        extractedBody = cleanText(
          article.querySelector('[data-ad-preview="message"], [data-ad-comet-preview="message"]')?.innerText || ''
        );
        extractedAuthor = cleanText(article.querySelector('h2, h3, strong')?.innerText || '');
        const utime = article.querySelector('abbr[data-utime]')?.getAttribute('data-utime');
        extractedDate = parseDateIso(utime || article.querySelector('a[href*="/posts/"], a[href*="story_fbid"]')?.textContent);
        const articleTxt = article.innerText || '';
        addMetric('comments', extractMetricByKeywords(articleTxt, ['comments?', '条评论', '评论']));
        addMetric('reposts', extractMetricByKeywords(articleTxt, ['shares?', '次分享', '转发']));
      }
    } else if (platform === 'instagram') {
      extractedSite = 'Instagram';
      const igRoot = document.querySelector('article, main');
      mediaRoot = igRoot || document;
      extractedBody = cleanText(document.querySelector('article h1, main h1')?.innerText || '');
      extractedDate = parseDateIso(igRoot?.querySelector('time[datetime]')?.getAttribute('datetime'));
      const igTxt = igRoot?.innerText || '';
      addMetric('likes', extractMetricByKeywords(igTxt, ['likes?', '次赞']));
    } else if (platform === 'tiktok') {
      extractedSite = 'TikTok';
      mediaRoot = document.querySelector('[data-e2e="detail-video"], main') || document;
      extractedBody = cleanText(
        document.querySelector('[data-e2e="browse-video-desc"], [data-e2e="video-desc"]')?.innerText || ''
      );
      extractedAuthor = cleanText(
        document.querySelector('[data-e2e="browse-username"], [data-e2e="video-author-uniqueid"]')?.innerText || ''
      );
      const vidMatch = /\/(?:video|photo)\/(\d+)/.exec(window.location.pathname);
      extractedDate =
        parseDateIso(document.querySelector('[data-e2e="browser-nickname"] span:last-child')?.textContent) ||
        decodeTikTokStyleSnowflakeIso(vidMatch?.[1]);
      addMetric('likes', parseCompactCount(document.querySelector('[data-e2e="like-count"], [data-e2e="browse-like-count"]')?.textContent));
      addMetric('comments', parseCompactCount(document.querySelector('[data-e2e="comment-count"], [data-e2e="browse-comment-count"]')?.textContent));
      addMetric('bookmarks', parseCompactCount(document.querySelector('[data-e2e="undefined-count"]')?.textContent));
      addMetric('reposts', parseCompactCount(document.querySelector('[data-e2e="share-count"]')?.textContent));
    } else if (platform === 'douyin') {
      extractedSite = '抖音';
      mediaRoot = document.querySelector('[data-e2e="video-detail"], main') || document;
      extractedBody = cleanText(document.querySelector('[data-e2e="video-detail"] h1, [data-e2e="video-info"]')?.innerText || '');
      const vidMatch = /\/(?:video|note)\/(\d+)/.exec(window.location.pathname);
      extractedDate =
        parseDateIso(document.querySelector('[data-e2e="detail-video-publish-time"]')?.textContent) ||
        decodeTikTokStyleSnowflakeIso(vidMatch?.[1]);
    }

    // Generic Blog / Web Article extraction fallback
    if (!extractedBody || !mediaRoot) {
      const candidates = [
        'article',
        'main article',
        '[role="main"] article',
        '.post-content',
        '.entry-content',
        '.article-content',
        '.markdown-body',
        '.prose',
        'main',
        '[role="main"]',
      ];
      let bestText = '';
      let bestNode = null;
      for (const sel of candidates) {
        const nodes = document.querySelectorAll(sel);
        for (const node of nodes) {
          const clone = node.cloneNode(true);
          const strip = clone.querySelectorAll(
            'script, style, noscript, svg, nav, header, footer, aside, form, button, [aria-hidden="true"]'
          );
          for (const el of strip) el.remove();
          const text = cleanText(clone.textContent || '');
          if (text.length > bestText.length && text.length >= 80) {
            bestText = text;
            bestNode = node;
          }
        }
        if (bestText.length >= 250) break;
      }
      if (!extractedBody) extractedBody = bestText || cleanText(metaDesc);
      if (!mediaRoot) mediaRoot = bestNode || document.querySelector('main, article') || document.body;
    }

    // Fallback published date from semantic <time> elements or meta / JSON-LD
    if (!extractedDate) {
      const timeCandidate =
        document.querySelector('article time[datetime], main time[datetime], time[pubdate], time[datetime]');
      extractedDate =
        metaDate ||
        jsonLdDate ||
        parseDateIso(timeCandidate?.getAttribute('datetime') || timeCandidate?.textContent);
    }

    // Media extraction (video + images)
    const videoInfo = extractVideoInfo(mediaRoot);
    const collectedImages = collectImages(mediaRoot, 6);
    if (videoInfo.posterUrl && !collectedImages.includes(videoInfo.posterUrl)) {
      collectedImages.unshift(videoInfo.posterUrl);
    }
    if (metaImage && !isLikelyAvatarOrIcon(metaImage, null) && !collectedImages.includes(metaImage)) {
      if (collectedImages.length === 0) collectedImages.push(metaImage);
    }
    const imageUrls = collectedImages.slice(0, 6);
    const thumbnailUrl = videoInfo.posterUrl || imageUrls[0] || metaImage || undefined;
    const mediaType =
      videoInfo.videoUrl || videoInfo.hasVideoElement
        ? 'video'
        : imageUrls.length > 0 || thumbnailUrl
          ? 'image'
          : 'text';

    // Prefer explicit user highlight when substantial
    const finalContent = (selectionText.length >= 20 ? selectionText : extractedBody || metaDesc).slice(0, 15000);
    const h1Text = cleanText(document.querySelector('main h1, article h1, h1')?.innerText || '');
    const docTitle = cleanText(document.title || '');
    const fallbackSnippet = finalContent ? finalContent.split('\n')[0].slice(0, 90) : host;
    const finalTitle = (extractedTitle || metaTitle || h1Text || docTitle || fallbackSnippet).slice(0, 200);
    const finalExcerpt = (finalContent || metaDesc || finalTitle).slice(0, 400);
    const finalAuthor = (extractedAuthor || metaAuthor || jsonLdAuthor).slice(0, 120);
    const finalSiteName = (extractedSite || host.replace(/^www\./, '')).slice(0, 120);

    const tagSet = new Set();
    if (metaKeywords) {
      for (const kw of metaKeywords.split(',')) {
        const clean = kw.trim().replace(/^#/, '').slice(0, 40);
        if (clean) tagSet.add(clean);
        if (tagSet.size >= 8) break;
      }
    }
    const hashtagMatches = finalContent.match(/#([A-Za-z0-9_\u4e00-\u9fa5]{2,30})/g) || [];
    for (const rawTag of hashtagMatches) {
      const clean = rawTag.slice(1).trim();
      if (clean) tagSet.add(clean);
      if (tagSet.size >= 10) break;
    }

    const hasAnyMetric = Object.values(metrics).some((v) => typeof v === 'number' && v > 0);

    return {
      ok: true,
      item: {
        title: finalTitle,
        content: finalContent,
        excerpt: finalExcerpt,
        sourceUrl,
        sourceType: platform ? 'platform' : 'blog',
        platform: platform || undefined,
        siteName: finalSiteName,
        author: finalAuthor,
        thumbnailUrl,
        imageUrls,
        videoUrl: videoInfo.videoUrl || undefined,
        mediaType,
        publishedAt: extractedDate || undefined,
        metrics: hasAnyMetric ? metrics : undefined,
        tags: Array.from(tagSet).slice(0, 12),
        notes: '',
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Failed to read content from this page.',
    };
  }
})();
