// PostRouter Quick Save — Pure DOM Material Clipper
// Zero innerHTML/outerHTML/eval, strictly read-only on active tab.

(() => {
  try {
    const proto = window.location.protocol;
    if (proto !== 'https:' && proto !== 'http:') {
      return { ok: false, error: 'Only HTTP and HTTPS pages can be saved as Materials.' };
    }

    const cleanInlineText = (str) =>
      String(str || '')
        .replace(/\u200B|\u200C|\u200D|\uFEFF/g, '')
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t]+/g, ' ')
        .trim();

    const finalizeFormattedText = (raw) => {
      if (!raw) return '';
      const str = String(raw)
        .replace(/\u200B|\u200C|\u200D|\uFEFF/g, '')
        .replace(/\r\n?/g, '\n');

      // Protect fenced code blocks from whitespace normalization
      const codeBlocks = [];
      const placeholderPrefix = '\u0000PRCODE';
      const masked = str.replace(/```[^\n]*\n[\s\S]*?```/g, (match) => {
        const idx = codeBlocks.length;
        codeBlocks.push(match.replace(/\n{3,}/g, '\n\n').trim());
        return `\n\n${placeholderPrefix}${idx}\u0000\n\n`;
      });

      const normalizedLines = masked.split('\n').map((line) => {
        // Preserve leading indentation on nested list items and blockquotes
        if (/^(?: {2,8}(?:[-*]|\d+\.)\s|>)/.test(line)) {
          return line.replace(/[ \t]+$/g, '');
        }
        return line.replace(/^[ \t]+|[ \t]+$/g, '').replace(/[ \t]{2,}/g, ' ');
      });

      let cleaned = normalizedLines
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

      cleaned = cleaned.replace(new RegExp(`${placeholderPrefix}(\\d+)\u0000`, 'g'), (_, idx) => {
        return codeBlocks[Number(idx)] || '';
      });

      return cleaned.replace(/\n{3,}/g, '\n\n').trim();
    };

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

    const isHiddenElement = (el) => {
      if (!el || el.nodeType !== 1) return false;
      if (el.hidden || el.getAttribute('aria-hidden') === 'true') return true;
      const cls = typeof el.className === 'string' ? el.className : '';
      if (/\b(?:sr-only|visually-hidden|visuallyhidden|screen-reader-text)\b/i.test(cls)) return true;
      try {
        const style = window.getComputedStyle(el);
        if (style && (style.display === 'none' || style.visibility === 'hidden')) return true;
      } catch {
        // ignore detached nodes
      }
      return false;
    };

    const SKIP_TAGS = new Set([
      'SCRIPT',
      'STYLE',
      'NOSCRIPT',
      'SVG',
      'TEMPLATE',
      'CANVAS',
      'IFRAME',
      'OBJECT',
      'EMBED',
      'AUDIO',
      'VIDEO',
      'SOURCE',
      'TRACK',
      'BUTTON',
      'INPUT',
      'TEXTAREA',
      'SELECT',
      'OPTION',
      'FORM',
      'NAV',
      'FOOTER',
      'ASIDE',
    ]);

    const NOISE_SELECTOR = [
      'script',
      'style',
      'noscript',
      'svg',
      'nav',
      'footer',
      'aside',
      'form',
      'button',
      '[aria-hidden="true"]',
      '.sr-only',
      '.visually-hidden',
      '[id*="comment" i]',
      '[class*="comment-list" i]',
      '[class*="comment-section" i]',
      '[class*="subscribe-widget" i]',
      '[class*="subscription-widget" i]',
      '[class*="newsletter-form" i]',
      '[class*="related-post" i]',
      '[class*="share-button" i]',
      '[class*="social-share" i]',
      '[class*="table-of-contents" i]',
    ].join(', ');

    const isEmojiImage = (imgEl) => {
      const alt = imgEl.getAttribute('alt') || '';
      if (!alt) return false;
      const src = imgEl.getAttribute('src') || imgEl.getAttribute('data-src') || '';
      if (/emoji|twemoji|emoticon|smiley|sticker/i.test(src)) return true;
      if (alt.length <= 6 && /[\u{1F000}-\u{1FAFF}\u2600-\u27BF]/u.test(alt)) return true;
      return false;
    };

    const detectCodeLang = (preEl) => {
      const codeEl = preEl.querySelector('code');
      const cls = `${preEl.className || ''} ${codeEl?.className || ''}`;
      const match = /(?:language|lang)-([a-zA-Z0-9_+#-]{1,24})/i.exec(cls);
      return match ? match[1].toLowerCase() : '';
    };

    const serializeRichContent = (rootEl, opts = {}) => {
      if (!rootEl) return '';
      const {
        preserveMarkdownLinks = false,
        skipTitle = '',
        stripShowMoreSuffix = false,
      } = opts;
      const normSkipTitle = cleanInlineText(skipTitle).toLowerCase();

      const serializeChildren = (parent, ctx) => {
        let buf = '';
        for (const child of parent.childNodes) {
          buf += serializeNode(child, ctx);
        }
        return buf;
      };

      const serializeNode = (node, ctx) => {
        if (!node) return '';
        if (node.nodeType === 3) {
          const val = node.nodeValue || '';
          if (ctx.inPre) return val;
          return val.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ');
        }
        if (node.nodeType !== 1 && node.nodeType !== 11) return '';

        if (node.nodeType === 11) {
          return serializeChildren(node, ctx);
        }

        const tag = node.tagName;
        if (SKIP_TAGS.has(tag)) return '';
        if (isHiddenElement(node)) return '';

        // Skip social UI chrome nested inside containers
        if (
          node.getAttribute('role') === 'group' ||
          node.getAttribute('data-testid') === 'card.wrapper' ||
          node.getAttribute('data-testid') === 'quoteTweet'
        ) {
          return '';
        }

        if (tag === 'BR') return '\n';
        if (tag === 'HR') return '\n\n---\n\n';

        if (tag === 'IMG') {
          return isEmojiImage(node) ? node.getAttribute('alt') || '' : '';
        }

        if (tag === 'PRE') {
          const lang = detectCodeLang(node);
          const codeTarget = node.querySelector('code') || node;
          const rawCode = String(codeTarget.textContent || '')
            .replace(/\r\n?/g, '\n')
            .replace(/^\n+|\n+$/g, '');
          if (!rawCode.trim()) return '';
          return `\n\n\`\`\`${lang}\n${rawCode}\n\`\`\`\n\n`;
        }

        if (tag === 'CODE' && !ctx.inPre) {
          const codeTxt = cleanInlineText(node.textContent || '');
          if (!codeTxt) return '';
          if (codeTxt.includes('\n')) return `\n\n\`\`\`\n${codeTxt}\n\`\`\`\n\n`;
          return `\`${codeTxt.replace(/`/g, "'")}\``;
        }

        if (/^H[1-6]$/.test(tag)) {
          const level = Math.min(4, Math.max(1, Number(tag[1]) || 2));
          const txt = cleanInlineText(serializeChildren(node, ctx));
          if (!txt) return '';
          if (normSkipTitle && txt.toLowerCase() === normSkipTitle) return '';
          return `\n\n${'#'.repeat(level)} ${txt}\n\n`;
        }

        if (tag === 'BLOCKQUOTE') {
          const inner = finalizeFormattedText(serializeChildren(node, { ...ctx, inBlockquote: true }));
          if (!inner) return '';
          const quoted = inner
            .split('\n')
            .map((line) => (line.trim() ? `> ${line}` : '>'))
            .join('\n');
          return `\n\n${quoted}\n\n`;
        }

        if (tag === 'UL' || tag === 'OL') {
          const ordered = tag === 'OL';
          const startNum = ordered ? Math.max(1, parseInt(node.getAttribute('start') || '1', 10) || 1) : 1;
          let itemIndex = startNum;
          let listOut = '';
          const indent = '  '.repeat(ctx.listDepth);
          for (const child of node.children) {
            if (child.tagName !== 'LI' || isHiddenElement(child)) continue;
            const prefix = ordered ? `${itemIndex}. ` : '- ';
            itemIndex += 1;

            // Separate inline/paragraph content from nested sublists
            let ownText = '';
            let nestedLists = '';
            for (const liChild of child.childNodes) {
              if (liChild.nodeType === 1 && (liChild.tagName === 'UL' || liChild.tagName === 'OL')) {
                nestedLists += serializeNode(liChild, { ...ctx, listDepth: ctx.listDepth + 1 });
              } else {
                ownText += serializeNode(liChild, ctx);
              }
            }
            const cleanOwn = finalizeFormattedText(ownText)
              .replace(/\n{2,}/g, '\n')
              .replace(/\n/g, `\n${indent}  `);
            if (cleanOwn || nestedLists) {
              listOut += `\n${indent}${prefix}${cleanOwn}`;
              if (nestedLists) {
                listOut += `\n${nestedLists.replace(/^\n+|\n+$/g, '')}`;
              }
            }
          }
          if (!listOut) return '';
          return ctx.listDepth === 0 ? `\n\n${listOut.trimStart()}\n\n` : `\n${listOut.trimStart()}`;
        }

        if (tag === 'TABLE') {
          const rows = Array.from(node.querySelectorAll('tr')).filter((tr) => !isHiddenElement(tr));
          if (rows.length === 0) return '';
          const lines = [];
          for (let r = 0; r < rows.length; r++) {
            const cells = Array.from(rows[r].children)
              .filter((c) => (c.tagName === 'TH' || c.tagName === 'TD') && !isHiddenElement(c))
              .map((c) => cleanInlineText(serializeChildren(c, ctx)).replace(/\|/g, '\\|'));
            if (cells.length === 0 || cells.every((c) => !c)) continue;
            lines.push(cells.join(' | '));
            if (r === 0 && rows[r].querySelector('th')) {
              lines.push(cells.map(() => '---').join(' | '));
            }
          }
          return lines.length > 0 ? `\n\n${lines.join('\n')}\n\n` : '';
        }

        if (tag === 'A') {
          const rawLinkText = serializeChildren(node, ctx);
          const trimmedText = cleanInlineText(rawLinkText);
          if (!trimmedText) return '';
          const href = resolveSafeUrl(node.getAttribute('href') || '', false);
          if (
            preserveMarkdownLinks &&
            href &&
            trimmedText.length >= 2 &&
            trimmedText.length <= 100 &&
            !/^https?:\/\//i.test(trimmedText) &&
            !trimmedText.startsWith('#') &&
            !trimmedText.startsWith('@') &&
            !trimmedText.includes('\n') &&
            href !== window.location.href
          ) {
            // Preserve surrounding inline spacing
            const leadSpace = /^\s/.test(rawLinkText) ? ' ' : '';
            const trailSpace = /\s$/.test(rawLinkText) ? ' ' : '';
            return `${leadSpace}[${trimmedText}](${href})${trailSpace}`;
          }
          return rawLinkText;
        }

        if (tag === 'STRONG' || tag === 'B') {
          const rawInner = serializeChildren(node, ctx);
          const trimmed = rawInner.trim();
          if (!trimmed || trimmed.length > 140 || trimmed.includes('\n') || trimmed.includes('**')) {
            return rawInner;
          }
          const lead = /^\s/.test(rawInner) ? ' ' : '';
          const trail = /\s$/.test(rawInner) ? ' ' : '';
          return `${lead}**${trimmed}**${trail}`;
        }

        if (tag === 'EM' || tag === 'I') {
          const rawInner = serializeChildren(node, ctx);
          const trimmed = rawInner.trim();
          if (
            !trimmed ||
            trimmed.length > 140 ||
            trimmed.includes('\n') ||
            trimmed.includes('*') ||
            (trimmed.length === 1 && trimmed.charCodeAt(0) >= 0xe000)
          ) {
            return rawInner;
          }
          const lead = /^\s/.test(rawInner) ? ' ' : '';
          const trail = /\s$/.test(rawInner) ? ' ' : '';
          return `${lead}*${trimmed}*${trail}`;
        }

        if (tag === 'P' || tag === 'FIGCAPTION' || tag === 'DT' || tag === 'DD' || tag === 'SUMMARY') {
          const inner = serializeChildren(node, ctx).trim();
          return inner ? `\n\n${inner}\n\n` : '';
        }

        if (tag === 'SECTION' || tag === 'ARTICLE' || tag === 'HEADER') {
          const inner = serializeChildren(node, ctx).trim();
          return inner ? `\n\n${inner}\n\n` : '';
        }

        if (tag === 'DIV') {
          const inner = serializeChildren(node, ctx);
          if (!inner.trim()) return '';
          // Keep clean line breaks for social composer <div dir="auto"> wrappers
          const hasBlockChild = Array.from(node.children).some((c) =>
            /^(P|DIV|UL|OL|BLOCKQUOTE|PRE|H[1-6]|SECTION|TABLE)$/.test(c.tagName)
          );
          return hasBlockChild ? `\n${inner}\n` : `\n${inner.trim()}\n`;
        }

        return serializeChildren(node, ctx);
      };

      let result = finalizeFormattedText(serializeNode(rootEl, { inPre: false, inBlockquote: false, listDepth: 0 }));
      if (stripShowMoreSuffix) {
        result = result.replace(/(?:\s*(?:…|\.{3})\s*(?:more|see more|show more|展开(?:全文)?|阅读全文))\s*$/i, '').trim();
      }
      return result;
    };

    const getCleanActorName = (el) => {
      if (!el) return '';
      const visibleAria = el.querySelector('span[aria-hidden="true"]');
      if (visibleAria?.textContent?.trim()) {
        return cleanInlineText(visibleAria.textContent);
      }
      const clone = el.cloneNode(true);
      for (const hiddenEl of clone.querySelectorAll('.sr-only, .visually-hidden')) {
        hiddenEl.remove();
      }
      return cleanInlineText((clone.innerText || clone.textContent || '').split('\n')[0]);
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

    const isSvgUrl = (url) => /\.svg(?:[?#]|$)/i.test(url || '');

    const isLikelyAvatarOrIcon = (url, imgEl) => {
      if (!url) return true;
      if (/profile_images|avatar|emoji|twemoji|abs-0\.twimg|favicon|icon|badge|pixel|spacer|1x1/i.test(url)) {
        return true;
      }
      const svgCandidate = isSvgUrl(url);
      if (svgCandidate && /(?:^|[/_.-])(logo|brand|wordmark|spinner|loader|arrow|chevron|social|share)(?:[/_.-]|$)/i.test(url)) {
        return true;
      }
      if (imgEl) {
        const rect = imgEl.getBoundingClientRect?.();
        const nw = imgEl.naturalWidth || 0;
        const nh = imgEl.naturalHeight || 0;
        const minW = svgCandidate ? 120 : 64;
        const minH = svgCandidate ? 80 : 64;
        const minRectW = svgCandidate ? 120 : 48;
        const minRectH = svgCandidate ? 80 : 48;
        if ((nw > 0 && nw < minW) || (nh > 0 && nh < minH)) return true;
        if (rect && ((rect.width > 0 && rect.width < minRectW) || (rect.height > 0 && rect.height < minRectH))) return true;
        if (svgCandidate && nw === 0 && nh === 0 && (!rect || rect.width < minRectW || rect.height < minRectH)) {
          return true;
        }
      }
      return false;
    };

    const pickSrcFromImg = (img) => {
      const candidates = [
        img.getAttribute('data-src'),
        img.getAttribute('data-original'),
        img.getAttribute('data-actualsrc'),
        img.currentSrc,
        img.getAttribute('src'),
      ];
      for (const cand of candidates) {
        const url = resolveSafeUrl(cand, true);
        if (url) return url;
      }
      const srcset = img.getAttribute('srcset');
      if (srcset) {
        const parts = srcset.split(',').map((s) => s.trim().split(/\s+/)[0]).filter(Boolean);
        for (let i = parts.length - 1; i >= 0; i--) {
          const url = resolveSafeUrl(parts[i], true);
          if (url) return url;
        }
      }
      return '';
    };

    const collectInlineSvgsFromRoots = (roots, maxCount = 3, maxBytesEach = 12000) => {
      const seen = new Set();
      const out = [];
      for (const rootEl of roots) {
        if (!rootEl || !rootEl.querySelectorAll) continue;
        const svgs = rootEl.querySelectorAll('svg');
        for (const svg of svgs) {
          if (svg.closest('nav, header, footer, aside, button, [role="button"], .icon, .logo, .avatar')) continue;
          const rect = svg.getBoundingClientRect?.();
          if (!rect || rect.width < 200 || rect.height < 120) continue;
          if (!svg.querySelector('path, rect, circle, ellipse, line, polyline, polygon, text')) continue;

          const clone = svg.cloneNode(true);
          clone.querySelectorAll('script, foreignObject, iframe, object, embed, style, link, animate, animateTransform, set').forEach((n) => n.remove());
          for (const el of [clone, ...clone.querySelectorAll('*')]) {
            for (const attr of Array.from(el.attributes || [])) {
              const lower = attr.name.toLowerCase();
              if (/^on/i.test(lower) || lower === 'style') {
                el.removeAttribute(attr.name);
              } else if ((lower === 'href' || lower === 'xlink:href') && !/^#[A-Za-z0-9_.:-]+$/.test((attr.value || '').trim())) {
                el.removeAttribute(attr.name);
              }
            }
          }
          if (!clone.getAttribute('xmlns')) {
            clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
          }
          if (!clone.getAttribute('viewBox') && !clone.getAttribute('width')) {
            clone.setAttribute('viewBox', `0 0 ${Math.round(rect.width)} ${Math.round(rect.height)}`);
          }
          const serialized = clone.outerHTML || '';
          if (!serialized || serialized.length > maxBytesEach || seen.has(serialized)) continue;
          seen.add(serialized);
          out.push(serialized);
          if (out.length >= maxCount) return out;
        }
      }
      return out;
    };

    const collectImagesFromRoots = (roots, maxCount = 9) => {
      const seen = new Set();
      const out = [];
      for (const rootEl of roots) {
        if (!rootEl) continue;
        const imgs = rootEl.querySelectorAll('img');
        for (const img of imgs) {
          if (img.closest('nav, header, footer, aside, .swiper-slide-duplicate')) continue;
          const url = pickSrcFromImg(img);
          if (!url || seen.has(url) || isLikelyAvatarOrIcon(url, img)) continue;
          seen.add(url);
          out.push(url);
          if (out.length >= maxCount) return out;
        }
      }
      return out;
    };

    const isDirectPlayableVideoUrl = (url) => {
      if (!url || !url.startsWith('https://')) return false;
      if (/\.m3u8(?:[?#]|$)|\.mpd(?:[?#]|$)|\.html?(?:[?#]|$)/i.test(url)) return false;
      return true;
    };

    const normalizeEmbedUrl = (raw) => {
      const safe = resolveSafeUrl(raw, true);
      if (!safe) return '';
      try {
        const p = new URL(safe);
        const h = p.hostname.toLowerCase();
        if ((h === 'www.youtube.com' || h === 'youtube.com' || h === 'www.youtube-nocookie.com') && p.pathname.startsWith('/embed/')) {
          const vid = p.pathname.split('/')[2];
          return vid ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(vid)}?rel=0` : '';
        }
        if ((h === 'www.youtube.com' || h === 'youtube.com' || h === 'm.youtube.com') && (p.pathname === '/watch' || p.pathname.startsWith('/shorts/'))) {
          const vid = p.pathname.startsWith('/shorts/') ? p.pathname.split('/')[2] : p.searchParams.get('v');
          return vid ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(vid)}?rel=0` : '';
        }
        if (h === 'youtu.be') {
          const vid = p.pathname.replace(/^\/+/, '').split('/')[0];
          return vid ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(vid)}?rel=0` : '';
        }
        if (h === 'player.bilibili.com' && p.pathname.startsWith('/player.html')) {
          p.searchParams.set('autoplay', '0');
          return p.toString();
        }
        if (h === 'player.vimeo.com' && p.pathname.startsWith('/video/')) {
          return safe;
        }
        if (h === 'vimeo.com') {
          const vid = /^\/(\d+)/.exec(p.pathname)?.[1];
          return vid ? `https://player.vimeo.com/video/${vid}` : '';
        }
        if (h === 'www.loom.com' && (p.pathname.startsWith('/embed/') || p.pathname.startsWith('/share/'))) {
          const id = p.pathname.split('/')[2];
          return id ? `https://www.loom.com/embed/${encodeURIComponent(id)}` : '';
        }
        if (h === 'fast.wistia.net' && p.pathname.startsWith('/embed/')) {
          return safe;
        }
        return '';
      } catch {
        return '';
      }
    };

    const extractVideoInfo = (roots) => {
      let videoUrl = '';
      let embedUrl = '';
      let posterUrl = '';
      let hasVideoElement = false;
      const searchRoots = Array.isArray(roots) && roots.length > 0 ? roots : [document];

      for (const searchRoot of searchRoots) {
        if (!searchRoot) continue;
        // 1. Reddit shreddit-player carries packaged-media-json with direct CMAF MP4 URLs
        const shredditPlayer = searchRoot.querySelector('shreddit-player');
        if (shredditPlayer) {
          hasVideoElement = true;
          if (!posterUrl) {
            posterUrl = resolveSafeUrl(shredditPlayer.getAttribute('poster') || '', true);
          }
          const pkgRaw = shredditPlayer.getAttribute('packaged-media-json');
          if (pkgRaw && !videoUrl) {
            try {
              const pkg = JSON.parse(pkgRaw);
              const perms = pkg?.playbackMp4s?.permutations;
              if (Array.isArray(perms) && perms.length > 0) {
                const sorted = [...perms].sort(
                  (a, b) => (Number(b?.source?.dimensions?.width) || 0) - (Number(a?.source?.dimensions?.width) || 0)
                );
                for (const entry of sorted) {
                  const mp4 = resolveSafeUrl(entry?.source?.url || '', true);
                  if (mp4 && isDirectPlayableVideoUrl(mp4)) {
                    videoUrl = mp4;
                    break;
                  }
                }
              }
            } catch {
              // ignore malformed json attribute
            }
          }
        }

        // 2. Native <video> / <source> elements
        const videos = searchRoot.querySelectorAll('video');
        for (const v of videos) {
          hasVideoElement = true;
          if (!posterUrl) {
            posterUrl = resolveSafeUrl(v.getAttribute('poster') || '', true);
          }
          if (!videoUrl) {
            const srcCandidates = [
              v.currentSrc,
              v.getAttribute('src'),
              v.getAttribute('data-src'),
              ...Array.from(v.querySelectorAll('source')).map((s) => s.getAttribute('src') || s.getAttribute('data-src')),
            ];
            for (const cand of srcCandidates) {
              const safe = resolveSafeUrl(cand, true);
              if (safe && isDirectPlayableVideoUrl(safe)) {
                videoUrl = safe;
                break;
              }
            }
          }
        }

        // 3. Video <iframe> embeds inside post/article
        if (!embedUrl) {
          const iframes = searchRoot.querySelectorAll('iframe');
          for (const frame of iframes) {
            const cand = frame.getAttribute('src') || frame.getAttribute('data-src') || '';
            const norm = normalizeEmbedUrl(cand);
            if (norm) {
              embedUrl = norm;
              hasVideoElement = true;
              break;
            }
          }
        }
      }

      // 4. OpenGraph / Twitter player meta fallback
      if (!videoUrl) {
        const metaVideo = resolveSafeUrl(
          getMeta(['og:video:secure_url', 'og:video:url', 'og:video', 'twitter:player:stream']),
          true
        );
        if (metaVideo) {
          hasVideoElement = true;
          if (/\.(mp4|webm|mov|m4v)(?:[?#]|$)/i.test(metaVideo)) {
            videoUrl = metaVideo;
          } else if (!embedUrl) {
            embedUrl = normalizeEmbedUrl(metaVideo);
          }
        }
      }

      if (!embedUrl) {
        const twitterPlayer = getMeta(['twitter:player']);
        if (twitterPlayer) {
          const norm = normalizeEmbedUrl(twitterPlayer);
          if (norm) {
            embedUrl = norm;
            hasVideoElement = true;
          }
        }
      }

      return { videoUrl, embedUrl, posterUrl, hasVideoElement };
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

    const currentUrl = resolveSafeUrl(window.location.href, false);
    const canonicalHref =
      document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
    const ogUrl = getMeta(['og:url']);
    const matchesCurrentPath = (candUrl) => {
      if (!candUrl || !currentUrl) return false;
      try {
        const a = new URL(candUrl);
        const b = new URL(currentUrl);
        return (
          a.origin === b.origin &&
          a.pathname.replace(/\/+$/, '') === b.pathname.replace(/\/+$/, '')
        );
      } catch {
        return false;
      }
    };
    const resolvedOg = resolveSafeUrl(ogUrl, false);
    const resolvedCanonical = resolveSafeUrl(canonicalHref, false);
    const sourceUrl =
      (matchesCurrentPath(resolvedCanonical) ? resolvedCanonical : '') ||
      (matchesCurrentPath(resolvedOg) ? resolvedOg : '') ||
      currentUrl ||
      resolvedOg ||
      resolvedCanonical;

    if (!sourceUrl) {
      return { ok: false, error: 'Page URL is not a valid HTTP or HTTPS address.' };
    }

    // Read JSON-LD metadata when available (great for blogs & news)
    let jsonLdDate = null;
    let jsonLdAuthor = '';
    let jsonLdImage = '';
    let jsonLdVideoUrl = '';
    let jsonLdEmbedUrl = '';
    let jsonLdTitle = '';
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
          if (!jsonLdTitle && typeof obj.headline === 'string') {
            jsonLdTitle = cleanInlineText(obj.headline);
          }
          if (!jsonLdDate && (obj.datePublished || obj.dateCreated || obj.uploadDate)) {
            jsonLdDate = parseDateIso(obj.datePublished || obj.dateCreated || obj.uploadDate);
          }
          if (!jsonLdAuthor && obj.author) {
            if (typeof obj.author === 'string') jsonLdAuthor = cleanInlineText(obj.author);
            else if (Array.isArray(obj.author) && obj.author[0]?.name) jsonLdAuthor = cleanInlineText(obj.author[0].name);
            else if (obj.author?.name) jsonLdAuthor = cleanInlineText(obj.author.name);
          }
          if (!jsonLdImage && (obj.image || obj.thumbnailUrl)) {
            const rawImg = obj.image || obj.thumbnailUrl;
            const imgCand =
              typeof rawImg === 'string'
                ? rawImg
                : Array.isArray(rawImg)
                  ? typeof rawImg[0] === 'string'
                    ? rawImg[0]
                    : rawImg[0]?.url
                  : rawImg?.url;
            jsonLdImage = resolveSafeUrl(imgCand, true);
          }
          if (!jsonLdVideoUrl && obj.contentUrl) {
            const vUrl = resolveSafeUrl(obj.contentUrl, true);
            if (vUrl && isDirectPlayableVideoUrl(vUrl)) jsonLdVideoUrl = vUrl;
          }
          if (!jsonLdEmbedUrl && obj.embedUrl) {
            const eUrl = normalizeEmbedUrl(obj.embedUrl);
            if (eUrl) jsonLdEmbedUrl = eUrl;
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

    // Preserve formatting inside user highlight selection when substantial
    let selectionText = '';
    try {
      const sel = window.getSelection?.();
      if (sel && sel.rangeCount > 0 && String(sel.toString() || '').trim().length >= 20) {
        const frag = sel.getRangeAt(0).cloneContents();
        selectionText = serializeRichContent(frag, { preserveMarkdownLinks: true });
      }
      if (!selectionText) {
        selectionText = finalizeFormattedText(sel?.toString() || '');
      }
    } catch {
      selectionText = finalizeFormattedText(window.getSelection?.()?.toString() || '');
    }

    const metaTitle = cleanInlineText(getMeta(['og:title', 'twitter:title']));
    const metaDesc = finalizeFormattedText(getMeta(['og:description', 'twitter:description', 'description']));
    const metaSite = cleanInlineText(getMeta(['og:site_name']));
    const metaAuthor = cleanInlineText(getMeta(['author', 'article:author', 'twitter:creator']));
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
    const mediaRoots = [];
    const extractedTags = [];
    let isGitHubPage = false;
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
      const tweetIdx = targetId
        ? tweets.findIndex((el) => el.querySelector(`a[href*="/status/${targetId}"]`))
        : 0;
      const mainIdx = tweetIdx >= 0 ? tweetIdx : 0;
      const tweetEl = tweets[mainIdx] || document.querySelector('main article');

      const extractXHandle = (el) => {
        if (!el) return '';
        const raw = el.querySelector('[data-testid="User-Name"]')?.innerText || '';
        const m = /@([A-Za-z0-9_]{1,30})/.exec(raw);
        return m ? `@${m[1]}` : '';
      };

      const extractMainTweetBody = (el) => {
        if (!el) return '';
        // X Long-form Articles support
        const articleTitleEl = el.querySelector('[data-testid="twitter-article-title"]');
        const articleRichEl = el.querySelector('[data-testid="twitterArticleRichTextView"]');
        if (articleRichEl) {
          const articleTitle = cleanInlineText(articleTitleEl?.innerText || '');
          if (articleTitle && !extractedTitle) extractedTitle = articleTitle;
          const richBody = serializeRichContent(articleRichEl, {
            preserveMarkdownLinks: true,
            skipTitle: articleTitle,
          });
          if (richBody) return richBody;
        }

        const textNodes = Array.from(el.querySelectorAll('[data-testid="tweetText"]')).filter(
          (node) => !node.closest('[data-testid="quoteTweet"]')
        );
        const primaryParts = textNodes
          .map((n) => serializeRichContent(n, { preserveMarkdownLinks: false }))
          .filter(Boolean);

        // Quoted tweet formatting
        const quoteBox = el.querySelector('[data-testid="quoteTweet"]');
        if (quoteBox) {
          const qAuthor = cleanInlineText(
            quoteBox.querySelector('[data-testid="User-Name"]')?.innerText?.replace(/\n+/g, ' ') || ''
          );
          const qTextEl = quoteBox.querySelector('[data-testid="tweetText"]');
          const qBody = qTextEl ? serializeRichContent(qTextEl, { preserveMarkdownLinks: false }) : '';
          if (qBody) {
            const quotedHeader = qAuthor ? `> **${qAuthor}**:\n` : '';
            const quotedLines = qBody
              .split('\n')
              .map((line) => (line.trim() ? `> ${line}` : '>'))
              .join('\n');
            primaryParts.push(`${quotedHeader}${quotedLines}`);
          }
        }
        return primaryParts.join('\n\n');
      };

      if (tweetEl) {
        mediaRoots.push(tweetEl);
        const mainHandle = extractXHandle(tweetEl);
        const displayName = cleanInlineText(
          tweetEl.querySelector('[data-testid="User-Name"]')?.innerText?.split('\n')[0] || ''
        );
        extractedAuthor = mainHandle && displayName && !displayName.includes(mainHandle)
          ? `${displayName} (${mainHandle})`
          : displayName || mainHandle;

        const bodyParts = [extractMainTweetBody(tweetEl)].filter(Boolean);

        // Merge consecutive self-reply thread tweets on status pages
        if (targetId && mainHandle) {
          for (let i = mainIdx + 1; i < tweets.length && i <= mainIdx + 12; i++) {
            const nextTweet = tweets[i];
            const nextHandle = extractXHandle(nextTweet);
            if (!nextHandle || nextHandle.toLowerCase() !== mainHandle.toLowerCase()) break;
            const nextBody = extractMainTweetBody(nextTweet);
            if (nextBody) {
              bodyParts.push(nextBody);
              mediaRoots.push(nextTweet);
            }
          }
        }

        extractedBody = finalizeFormattedText(bodyParts.join('\n\n---\n\n'));
        const timeEl = tweetEl.querySelector('time[datetime]');
        extractedDate = parseDateIso(timeEl?.getAttribute('datetime')) || decodeXSnowflakeIso(targetId);

        // Scope metrics to the main tweet's direct action group
        const groups = Array.from(tweetEl.querySelectorAll('[role="group"]'));
        const actionGroup = groups.find((g) => !g.closest('[data-testid="quoteTweet"]')) || groups[0];
        const groupLabel = actionGroup?.getAttribute('aria-label') || '';
        if (groupLabel) {
          addMetric('comments', extractMetricByKeywords(groupLabel, ['repl(?:y|ies)', '回复', '评论']));
          addMetric('reposts', extractMetricByKeywords(groupLabel, ['repost(?:s)?', 'retweet(?:s)?', '转推', '转发']));
          addMetric('likes', extractMetricByKeywords(groupLabel, ['like(?:s)?', '喜欢', '点赞']));
          addMetric('bookmarks', extractMetricByKeywords(groupLabel, ['bookmark(?:s)?', '书签', '收藏']));
          addMetric('views', extractMetricByKeywords(groupLabel, ['view(?:s)?', '查看', '浏览']));
        }
        const readBtnMetric = (sel) => {
          const el = (actionGroup || tweetEl).querySelector(sel);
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
        if (viewsEl && !viewsEl.closest('[data-testid="quoteTweet"]')) {
          addMetric('views', parseCompactCount(viewsEl.innerText || viewsEl.getAttribute('aria-label') || ''));
        }
      }
    } else if (platform === 'linkedin') {
      extractedSite = 'LinkedIn';
      const articleBodyEl = document.querySelector('.reader-article-content, .article-content__body');
      const postRoot =
        document.querySelector('.feed-shared-update-v2') ||
        document.querySelector('[data-urn*="urn:li:"]') ||
        document.querySelector('main article') ||
        document.querySelector('main');

      if (articleBodyEl) {
        mediaRoots.push(articleBodyEl.closest('article, main') || articleBodyEl);
        const h1 = cleanInlineText(document.querySelector('h1.reader-article-header__title, main h1')?.innerText || '');
        extractedTitle = h1;
        extractedBody = serializeRichContent(articleBodyEl, {
          preserveMarkdownLinks: true,
          skipTitle: h1,
        });
        extractedAuthor = getCleanActorName(
          document.querySelector('.reader-author-info__author-name, .update-components-actor__title')
        );
        extractedDate = parseDateIso(document.querySelector('time[datetime], time')?.getAttribute('datetime') || document.querySelector('time')?.textContent);
      } else if (postRoot) {
        mediaRoots.push(postRoot);
        const bodyEl = postRoot.querySelector(
          '.update-components-text, .feed-shared-text, .feed-shared-inline-show-more-text'
        );
        extractedBody = bodyEl
          ? serializeRichContent(bodyEl, { preserveMarkdownLinks: true, stripShowMoreSuffix: true })
          : '';
        extractedAuthor = getCleanActorName(
          postRoot.querySelector('.update-components-actor__title, .update-components-actor__name')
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
      const shreddit = document.querySelector('shreddit-post');
      const subreddit = shreddit?.getAttribute('subreddit-prefixed-name') ||
        (/(r\/[A-Za-z0-9_]+)/i.exec(window.location.pathname)?.[1] || '');
      extractedSite = subreddit ? `Reddit · ${subreddit}` : 'Reddit';
      if (shreddit) {
        mediaRoots.push(shreddit);
        extractedTitle = cleanInlineText(shreddit.getAttribute('post-title') || '');
        extractedAuthor = cleanInlineText(shreddit.getAttribute('author') || '');
        extractedDate = parseDateIso(shreddit.getAttribute('created-timestamp'));
        addMetric('likes', parseCompactCount(shreddit.getAttribute('score')));
        addMetric('comments', parseCompactCount(shreddit.getAttribute('comment-count')));
        const bodySlot = shreddit.querySelector('[slot="text-body"]');
        if (bodySlot) {
          extractedBody = serializeRichContent(bodySlot, {
            preserveMarkdownLinks: true,
            skipTitle: extractedTitle,
          });
        }
      }
      if (!extractedDate) {
        const tsEl = document.querySelector('faceplate-timeago, time[datetime]');
        extractedDate = parseDateIso(tsEl?.getAttribute('ts') || tsEl?.getAttribute('datetime') || tsEl?.textContent);
      }
      if (!extractedBody) {
        const legacyBody = document.querySelector('[data-test-id="post-content"] .RichTextJSON-root, .usertext-body .md');
        if (legacyBody) {
          extractedBody = serializeRichContent(legacyBody, {
            preserveMarkdownLinks: true,
            skipTitle: extractedTitle,
          });
        }
      }
    } else if (platform === 'xiaohongshu') {
      extractedSite = '小红书';
      const noteRoot = document.querySelector('.note-container, .media-container, main') || document;
      mediaRoots.push(noteRoot);
      extractedTitle = cleanInlineText(document.querySelector('#detail-title, .note-content .title')?.innerText || '');
      const descEl = document.querySelector('#detail-desc, .note-content .desc, .note-text');
      if (descEl) {
        extractedBody = serializeRichContent(descEl, { preserveMarkdownLinks: false, skipTitle: extractedTitle });
      }
      extractedAuthor = cleanInlineText(document.querySelector('.author-wrapper .username, .user-name')?.innerText || '');
      extractedDate = parseDateIso(document.querySelector('.bottom-container .date, .note-content .date')?.textContent);
      addMetric('likes', parseCompactCount(document.querySelector('.engage-bar-container .like-wrapper .count, .interact-container .like-wrapper .count')?.textContent));
      addMetric('bookmarks', parseCompactCount(document.querySelector('.engage-bar-container .collect-wrapper .count, .interact-container .collect-wrapper .count')?.textContent));
      addMetric('comments', parseCompactCount(document.querySelector('.engage-bar-container .chat-wrapper .count, .interact-container .chat-wrapper .count')?.textContent));
    } else if (platform === 'wechat_mp') {
      extractedSite = cleanInlineText(document.querySelector('#js_name')?.innerText || '') || '微信公众号';
      const jsContent = document.querySelector('#js_content');
      mediaRoots.push(jsContent || document);
      extractedTitle = cleanInlineText(document.querySelector('#activity-name')?.innerText || '');
      if (jsContent) {
        extractedBody = serializeRichContent(jsContent, {
          preserveMarkdownLinks: true,
          skipTitle: extractedTitle,
        });
      }
      extractedAuthor = cleanInlineText(document.querySelector('#js_author_name, .rich_media_meta_text')?.innerText || '');
      extractedDate = parseDateIso(document.querySelector('#publish_time')?.textContent);
    } else if (platform === 'bilibili') {
      extractedSite = 'Bilibili';
      mediaRoots.push(document.querySelector('.video-container-v1, .opus-detail, .article-container, main') || document);
      extractedTitle = cleanInlineText(
        document.querySelector('.video-info-title, .opus-module-title, .article-title')?.innerText || ''
      );
      const biliBodyEl = document.querySelector('.desc-info-text, .opus-module-content, .article-content');
      if (biliBodyEl) {
        extractedBody = serializeRichContent(biliBodyEl, {
          preserveMarkdownLinks: true,
          skipTitle: extractedTitle,
        });
      }
      extractedAuthor = cleanInlineText(document.querySelector('.up-name, .up-detail-top .up-name')?.innerText || '');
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
        mediaRoots.push(article);
        const msgEl = article.querySelector('[data-ad-preview="message"], [data-ad-comet-preview="message"]');
        if (msgEl) {
          extractedBody = serializeRichContent(msgEl, { preserveMarkdownLinks: true, stripShowMoreSuffix: true });
        }
        extractedAuthor = cleanInlineText(article.querySelector('h2, h3, strong')?.innerText || '');
        const utime = article.querySelector('abbr[data-utime]')?.getAttribute('data-utime');
        extractedDate = parseDateIso(utime || article.querySelector('a[href*="/posts/"], a[href*="story_fbid"]')?.textContent);
        const articleTxt = article.innerText || '';
        addMetric('comments', extractMetricByKeywords(articleTxt, ['comments?', '条评论', '评论']));
        addMetric('reposts', extractMetricByKeywords(articleTxt, ['shares?', '次分享', '转发']));
      }
    } else if (platform === 'instagram') {
      extractedSite = 'Instagram';
      const igRoot = document.querySelector('article, main') || document;
      mediaRoots.push(igRoot);
      const igTextEl = igRoot.querySelector('h1');
      if (igTextEl) {
        extractedBody = serializeRichContent(igTextEl.parentElement || igTextEl, { preserveMarkdownLinks: false });
      }
      extractedDate = parseDateIso(igRoot.querySelector('time[datetime]')?.getAttribute('datetime'));
      const igTxt = igRoot.innerText || '';
      addMetric('likes', extractMetricByKeywords(igTxt, ['likes?', '次赞']));
    } else if (platform === 'tiktok') {
      extractedSite = 'TikTok';
      mediaRoots.push(document.querySelector('[data-e2e="detail-video"], main') || document);
      const ttDesc = document.querySelector('[data-e2e="browse-video-desc"], [data-e2e="video-desc"]');
      if (ttDesc) {
        extractedBody = serializeRichContent(ttDesc, { preserveMarkdownLinks: false });
      }
      extractedAuthor = cleanInlineText(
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
      mediaRoots.push(document.querySelector('[data-e2e="video-detail"], main') || document);
      const dyEl = document.querySelector('[data-e2e="video-detail"] h1, [data-e2e="video-info"]');
      if (dyEl) {
        extractedBody = serializeRichContent(dyEl, { preserveMarkdownLinks: false });
      }
      const vidMatch = /\/(?:video|note)\/(\d+)/.exec(window.location.pathname);
      extractedDate =
        parseDateIso(document.querySelector('[data-e2e="detail-video-publish-time"]')?.textContent) ||
        decodeTikTokStyleSnowflakeIso(vidMatch?.[1]);
    } else if (host === 'dev.to' || host.endsWith('.dev.to')) {
      extractedSite = 'DEV Community';
      const articleRoot =
        document.querySelector('article#article-show-container, article.crayons-article, main article') ||
        document.querySelector('main');
      if (articleRoot) {
        mediaRoots.push(articleRoot);
      }
      const devTitleEl =
        document.querySelector('#main-title h1') ||
        document.querySelector('.crayons-article__header__meta h1') ||
        document.querySelector('header.crayons-article__header h1') ||
        document.querySelector('article.crayons-article h1, main article h1');
      extractedTitle = cleanInlineText(devTitleEl?.innerText || devTitleEl?.textContent || '');
      const devAuthorEl = document.querySelector(
        '#main-title .crayons-article__subheader a.crayons-link.fw-bold, .crayons-article__header__meta a.crayons-link.fw-bold, .crayons-article__subheader a[href^="/"]'
      );
      extractedAuthor = cleanInlineText(devAuthorEl?.innerText || devAuthorEl?.textContent || '');
      const devTimeEl = document.querySelector(
        '#main-title time[datetime], .crayons-article__header__meta time[datetime], article.crayons-article time[datetime]'
      );
      extractedDate = parseDateIso(devTimeEl?.getAttribute('datetime') || devTimeEl?.textContent);
      const devBodyEl = document.querySelector('#article-body, .crayons-article__body');
      if (devBodyEl) {
        const clone = devBodyEl.cloneNode(true);
        for (const el of clone.querySelectorAll(NOISE_SELECTOR)) {
          el.remove();
        }
        extractedBody = serializeRichContent(clone, {
          preserveMarkdownLinks: true,
          skipTitle: extractedTitle,
        });
      }
      addMetric(
        'likes',
        parseCompactCount(
          document.querySelector('#reaction_total_count, #reaction-butt-like .crayons-reaction__count, .multiple_reactions_count')?.textContent
        )
      );
      addMetric(
        'comments',
        parseCompactCount(
          document.querySelector('#reaction-butt-comment .crayons-reaction__count, a[href="#comments"] .crayons-reaction__count')?.textContent
        )
      );
      addMetric(
        'bookmarks',
        parseCompactCount(
          document.querySelector('#reaction-butt-readinglist .crayons-reaction__count')?.textContent
        )
      );
    } else if (host === 'github.com' || host.endsWith('.github.com') || host === 'gist.github.com') {
      isGitHubPage = true;
      const isGist = host === 'gist.github.com';
      extractedSite = isGist ? 'GitHub Gist' : 'GitHub';
      const pathParts = window.location.pathname.split('/').filter(Boolean);
      const reservedRoots = new Set([
        'about',
        'account',
        'apps',
        'collections',
        'contact',
        'copilot',
        'customer-stories',
        'enterprise',
        'events',
        'explore',
        'features',
        'issues',
        'login',
        'marketplace',
        'new',
        'notifications',
        'orgs',
        'pricing',
        'pulls',
        'search',
        'security',
        'settings',
        'signup',
        'sponsors',
        'team',
        'topics',
        'trending',
        'users',
      ]);

      const cleanGithubMetaTitle = (raw) =>
        cleanInlineText(raw)
          .replace(/^GitHub\s*[-–—:]\s*/i, '')
          .replace(/\s*(?:·|\||-|–|—)\s*GitHub\s*$/i, '')
          .trim();

      if (isGist) {
        if (pathParts[0]) extractedAuthor = cleanInlineText(pathParts[0]);
        extractedTitle =
          cleanInlineText(document.querySelector('.repository-meta-content, [itemprop="about"]')?.innerText || '') ||
          cleanGithubMetaTitle(metaTitle) ||
          cleanGithubMetaTitle(document.title);
        const gistRoot = document.querySelector('.gist-content, main');
        if (gistRoot) mediaRoots.push(gistRoot);
        const gistMd = document.querySelector('.gist-file .markdown-body, .markdown-body');
        if (gistMd) {
          const clone = gistMd.cloneNode(true);
          for (const el of clone.querySelectorAll(NOISE_SELECTOR)) el.remove();
          extractedBody = serializeRichContent(clone, {
            preserveMarkdownLinks: true,
            skipTitle: extractedTitle,
          });
        }
      } else if (pathParts.length >= 2 && !reservedRoots.has(pathParts[0].toLowerCase())) {
        const owner = cleanInlineText(pathParts[0]);
        const repo = cleanInlineText(pathParts[1]);
        const repoSlug = `${owner}/${repo}`;
        const subSection = (pathParts[2] || '').toLowerCase();
        const subId = pathParts[3] || '';

        if ((subSection === 'issues' || subSection === 'pull' || subSection === 'discussions') && /^\d+$/.test(subId)) {
          const issueTitle = cleanInlineText(
            document.querySelector(
              '[data-testid="issue-title"], .gh-header-title .js-issue-title, .gh-header-title .markdown-title, bdi.js-issue-title'
            )?.innerText || ''
          );
          extractedTitle = issueTitle
            ? `${issueTitle} (${repoSlug}#${subId})`
            : cleanGithubMetaTitle(metaTitle) || cleanGithubMetaTitle(document.title) || `${repoSlug}#${subId}`;
          extractedAuthor =
            cleanInlineText(
              document.querySelector(
                '[data-testid="issue-body-header-author"], .gh-header-meta .author, .TimelineItem .author'
              )?.innerText || ''
            ) || owner;
          const timeEl = document.querySelector(
            '.gh-header-meta relative-time[datetime], .TimelineItem relative-time[datetime], relative-time[datetime], time[datetime]'
          );
          extractedDate = parseDateIso(timeEl?.getAttribute('datetime') || timeEl?.textContent);
          const issueBodyEl = document.querySelector(
            '[data-testid="issue-body-viewer"] .markdown-body, .comment-body.markdown-body, .markdown-body'
          );
          if (issueBodyEl) {
            mediaRoots.push(issueBodyEl);
            const clone = issueBodyEl.cloneNode(true);
            for (const el of clone.querySelectorAll(NOISE_SELECTOR)) el.remove();
            extractedBody = serializeRichContent(clone, {
              preserveMarkdownLinks: true,
              skipTitle: issueTitle || extractedTitle,
            });
          }
        } else {
          extractedAuthor = owner;
          const aboutDesc = cleanInlineText(
            document.querySelector('.BorderGrid .f4.my-3, [data-pjax] .f4.my-3, .f4.my-3')?.innerText || ''
          );
          const cleanedOg = cleanGithubMetaTitle(metaTitle);
          const cleanedDoc = cleanGithubMetaTitle(document.title);
          if (subSection === 'releases' && subId === 'tag' && pathParts[4]) {
            const releaseName = cleanInlineText(
              document.querySelector('.release-header h1, [data-testid="release-title"]')?.innerText || ''
            );
            extractedTitle = releaseName
              ? `${repoSlug} ${releaseName}`
              : cleanedOg || cleanedDoc || `${repoSlug} ${pathParts.slice(4).join('/')}`;
          } else if (cleanedOg && cleanedOg.toLowerCase().includes(repoSlug.toLowerCase())) {
            extractedTitle = cleanedOg;
          } else if (cleanedDoc && cleanedDoc.toLowerCase().includes(repoSlug.toLowerCase())) {
            extractedTitle = cleanedDoc;
          } else {
            extractedTitle = aboutDesc ? `${repoSlug}: ${aboutDesc}` : repoSlug;
          }

          for (const topicEl of document.querySelectorAll(
            'a.topic-tag, .topic-tag-link, [data-octo-click="topic_click"], .BorderGrid a[href^="/topics/"], .Layout-sidebar a[href^="/topics/"], aside a[href^="/topics/"], [data-testid="repository-topics"] a'
          )) {
            const clean = cleanInlineText(topicEl.textContent || '');
            if (clean) extractedTags.push(clean);
            if (extractedTags.length >= 24) break;
          }

          const readmeBody =
            document.querySelector('#readme article.markdown-body, #readme .markdown-body') ||
            document.querySelector('article.markdown-body, .markdown-body');
          if (readmeBody && !isHiddenElement(readmeBody)) {
            mediaRoots.push(readmeBody);
            const clone = readmeBody.cloneNode(true);
            for (const el of clone.querySelectorAll(NOISE_SELECTOR)) el.remove();
            extractedBody = serializeRichContent(clone, {
              preserveMarkdownLinks: true,
              skipTitle: repo,
            });
          } else {
            const codeViewer = document.querySelector('#read-only-cursor-text-area, .react-code-lines, .blob-wrapper');
            if (codeViewer && !isHiddenElement(codeViewer)) {
              mediaRoots.push(codeViewer);
              extractedBody = serializeRichContent(codeViewer, { preserveMarkdownLinks: false });
            }
            if (!extractedBody) {
              extractedBody = aboutDesc || metaDesc;
            }
          }
          if (!extractedBody && aboutDesc) {
            extractedBody = aboutDesc;
          }
        }
      }
    }

    // Generic Blog / Newsletter / Web Article extraction fallback (Substack, Medium, Ghost, WordPress)
    const findArticleH1 = () => {
      const h1Nodes = document.querySelectorAll(
        '#main-title h1, h1.post-title, article header h1, article h1, main article h1, main h1, [role="main"] h1'
      );
      for (const h1 of h1Nodes) {
        if (isHiddenElement(h1)) continue;
        if (h1.closest('nav, [role="navigation"], [role="banner"], [role="dialog"], aside, .sidebar, .topbar, .AppHeader, .gh-header-sticky')) {
          continue;
        }
        const txt = cleanInlineText(h1.innerText || h1.textContent || '');
        if (txt && txt.length >= 3) return txt;
      }
      return '';
    };
    const h1TitleCandidate = platform || extractedTitle ? '' : findArticleH1();
    const provisionalTitle = extractedTitle || h1TitleCandidate || jsonLdTitle || metaTitle;

    if (!extractedBody || mediaRoots.length === 0) {
      const candidates = [
        '.available-content .body.markup', // Substack
        '.available-content',
        '.crayons-article__body', // Dev.to
        '#article-body',
        '.gh-content', // Ghost
        '.notion-page-content', // Notion
        '.markdown-body', // GitHub / Docs
        '.post-content',
        '.entry-content',
        '.article-content',
        '.prose',
        'main article',
        '[role="main"] article',
        'article',
        'main',
        '[role="main"]',
      ];
      let bestFormatted = '';
      let bestNode = null;
      let bestScore = 0;

      for (const sel of candidates) {
        const nodes = document.querySelectorAll(sel);
        for (const node of nodes) {
          if (isHiddenElement(node)) continue;
          const clone = node.cloneNode(true);
          for (const el of clone.querySelectorAll(NOISE_SELECTOR)) {
            el.remove();
          }
          const formatted = serializeRichContent(clone, {
            preserveMarkdownLinks: true,
            skipTitle: provisionalTitle,
          });
          if (formatted.length < 60) continue;
          const pCount = node.querySelectorAll('p, li, blockquote, pre, h2, h3').length;
          const score = formatted.length + pCount * 80;
          if (score > bestScore) {
            bestScore = score;
            bestFormatted = formatted;
            bestNode = node;
          }
        }
        if (bestFormatted.length >= 400) break;
      }

      if (!extractedBody) extractedBody = bestFormatted || metaDesc;
      if (mediaRoots.length === 0) {
        mediaRoots.push(bestNode || document.querySelector('main, article') || document.body);
      }
    }

    // Fallback published date from semantic <time> elements or meta / JSON-LD
    if (!extractedDate) {
      const timeCandidate =
        document.querySelector('article time[datetime], main time[datetime], time[pubdate], time[datetime], .pencraft time');
      extractedDate =
        metaDate ||
        jsonLdDate ||
        parseDateIso(timeCandidate?.getAttribute('datetime') || timeCandidate?.textContent);
    }

    // Media extraction (video + embedUrl + images)
    const videoInfo = extractVideoInfo(mediaRoots);
    let finalVideoUrl = videoInfo.videoUrl || jsonLdVideoUrl || '';
    let finalEmbedUrl = videoInfo.embedUrl || jsonLdEmbedUrl || normalizeEmbedUrl(sourceUrl) || '';

    const hasDetectedVideo = Boolean(finalVideoUrl || finalEmbedUrl || videoInfo.hasVideoElement);
    if (!finalVideoUrl && !finalEmbedUrl) {
      if (platform === 'x' && hasDetectedVideo) {
        const statusId = /\/status\/(\d+)/.exec(sourceUrl)?.[1];
        if (statusId) {
          finalEmbedUrl = `https://platform.twitter.com/embed/Tweet.html?id=${statusId}&dnt=true`;
        }
      } else if (platform === 'bilibili') {
        const bv = /(BV[0-9A-Za-z]+)/.exec(sourceUrl)?.[1];
        if (bv) {
          finalEmbedUrl = `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(bv)}&high_quality=1&danmaku=0&autoplay=0`;
        }
      } else if (platform === 'tiktok') {
        const vid = /\/(?:video|photo)\/(\d+)/.exec(sourceUrl)?.[1];
        if (vid && hasDetectedVideo) {
          finalEmbedUrl = `https://www.tiktok.com/embed/v2/${vid}`;
        }
      } else if (platform === 'instagram' && hasDetectedVideo) {
        const igMatch = /\/(p|reel)\/([A-Za-z0-9_-]+)/.exec(sourceUrl);
        if (igMatch) {
          finalEmbedUrl = `https://www.instagram.com/${igMatch[1]}/${igMatch[2]}/embed/`;
        }
      }
    }

    const collectedImages = collectImagesFromRoots(mediaRoots, 9);
    if (videoInfo.posterUrl && !collectedImages.includes(videoInfo.posterUrl)) {
      collectedImages.unshift(videoInfo.posterUrl);
    }
    if (metaImage && !isLikelyAvatarOrIcon(metaImage, null) && !collectedImages.includes(metaImage)) {
      if (collectedImages.length === 0) collectedImages.push(metaImage);
    }
    if (collectedImages.length === 0 && finalEmbedUrl.includes('youtube-nocookie.com/embed/')) {
      const ytId = /\/embed\/([^?&/]+)/.exec(finalEmbedUrl)?.[1];
      if (ytId) collectedImages.push(`https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`);
    }

    const inlineSvgs = collectInlineSvgsFromRoots(mediaRoots, 3, 12000);
    const imageUrls = collectedImages.slice(0, 9);
    const thumbnailUrl = videoInfo.posterUrl || imageUrls[0] || metaImage || undefined;
    const mediaType =
      finalVideoUrl || finalEmbedUrl || videoInfo.hasVideoElement
        ? 'video'
        : imageUrls.length > 0 || thumbnailUrl || inlineSvgs.length > 0
          ? 'image'
          : 'text';

    // Prefer explicit user highlight when substantial; append captured inline SVG diagrams within the 30k limit
    let bodyText = (selectionText.length >= 20 ? selectionText : extractedBody || metaDesc).slice(0, 30000);
    for (const svgMarkup of inlineSvgs) {
      const block = `\n\n\`\`\`svg\n${svgMarkup}\n\`\`\``;
      if (bodyText.length + block.length <= 30000) {
        bodyText += block;
      }
    }
    const finalContent = bodyText;
    const docTitle = cleanInlineText(document.title || '');
    const stripSiteSuffix = (rawT) => {
      if (!rawT) return '';
      const siteCand = extractedSite || metaSite;
      if (siteCand && rawT.toLowerCase() === siteCand.toLowerCase()) return '';
      return rawT
        .replace(/^GitHub\s*[-–—:]\s*/i, '')
        .replace(/\s+(?:-|–|—|\||·)\s+(?:DEV Community|GitHub)\s*$/i, '')
        .trim();
    };
    const cleanedMetaTitle = stripSiteSuffix(metaTitle);
    const cleanedDocTitle = stripSiteSuffix(docTitle);
    const firstNonEmptyLine = (finalContent.split('\n').find((l) => l.trim()) || '').replace(/^[#>\-*`\s]+/, '');
    const fallbackSnippet = firstNonEmptyLine ? firstNonEmptyLine.slice(0, 90) : host;
    const finalTitle = (
      extractedTitle ||
      h1TitleCandidate ||
      jsonLdTitle ||
      cleanedMetaTitle ||
      cleanedDocTitle ||
      fallbackSnippet
    ).slice(0, 200);
    const finalExcerpt = (finalContent || metaDesc || finalTitle).slice(0, 700);
    const finalAuthor = (
      extractedAuthor ||
      metaAuthor ||
      jsonLdAuthor ||
      cleanInlineText(document.querySelector('a[rel="author"], [data-testid="authorName"]')?.innerText || '')
    ).slice(0, 120);
    const finalSiteName = (extractedSite || host.replace(/^www\./, '')).slice(0, 120);

    const tagList = [];
    const seenTagsLower = new Set();
    const isNoiseTag = (tag, allowSingleChar = false) => {
      if (!tag || tag.length < (allowSingleChar ? 1 : 2)) return true;
      if (/^\d+$/.test(tag)) return true;
      if (!/[A-Za-z\u4e00-\u9fa5]/.test(tag)) return true;
      if (/^(?:fff|000|ffffff|000000)$/i.test(tag)) return true;
      if (/^(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(tag) && /\d/.test(tag)) return true;
      return false;
    };
    const addCleanTag = (rawTag, maxLen = 10, allowSingleChar = false) => {
      if (tagList.length >= maxLen) return;
      const clean = cleanInlineText(String(rawTag || '')).replace(/^#/, '').slice(0, 40);
      if (isNoiseTag(clean, allowSingleChar)) return;
      const key = clean.toLowerCase();
      if (seenTagsLower.has(key)) return;
      seenTagsLower.add(key);
      tagList.push(clean);
    };

    for (const rawTopic of extractedTags) {
      addCleanTag(rawTopic, 24, true);
    }
    for (const tagEl of document.querySelectorAll('#main-title .crayons-tag, .crayons-article__header__meta .crayons-tag')) {
      addCleanTag(tagEl.textContent || '', 12, true);
    }
    if (metaKeywords && (!isGitHubPage || extractedTags.length === 0)) {
      for (const kw of metaKeywords.split(',')) {
        addCleanTag(kw, 12, false);
      }
    }

    // Strip code blocks, inline code, markdown link URLs, and raw URLs before scanning for #hashtags;
    // skip body hashtag scanning on GitHub pages so issue/PR references (#1332) or anchors never pollute repo topics.
    if (!isGitHubPage) {
      const hashtagSearchText = finalContent
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/`[^`\n]+`/g, ' ')
        .replace(/!?\[([^\]]*)\]\([^)]+\)/g, ' $1 ')
        .replace(/\bhttps?:\/\/[^\s)>\]"']+/gi, ' ');
      const hashtagRegex = /(?:^|[\s([{"'，。！？、：；])#([A-Za-z0-9_\u4e00-\u9fa5]{2,30})(?=$|[\s.,!?;:)\]}"'，。！？、：；])/g;
      let htMatch;
      while ((htMatch = hashtagRegex.exec(hashtagSearchText)) !== null) {
        addCleanTag(htMatch[1], 10, false);
        if (tagList.length >= 10) break;
      }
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
        videoUrl: finalVideoUrl || undefined,
        embedUrl: finalEmbedUrl || undefined,
        mediaType,
        publishedAt: extractedDate || undefined,
        metrics: hasAnyMetric ? metrics : undefined,
        tags: tagList.slice(0, 24),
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
