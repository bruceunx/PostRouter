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
          document.querySelector(`meta[name="${name}"]`);
        const val = el?.getAttribute('content')?.trim();
        if (val) return val;
      }
      return '';
    };

    const resolveSafeUrl = (raw, httpsOnly = false) => {
      if (!raw || typeof raw !== 'string') return '';
      try {
        const parsed = new URL(raw.trim(), window.location.href);
        if (httpsOnly ? parsed.protocol !== 'https:' : parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          return '';
        }
        return parsed.toString().slice(0, 1000);
      } catch {
        return '';
      }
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

    const selectionText = cleanText(window.getSelection?.()?.toString() || '');
    const metaTitle = getMeta(['og:title', 'twitter:title']);
    const metaDesc = getMeta(['og:description', 'twitter:description', 'description']);
    const metaSite = getMeta(['og:site_name']);
    const metaAuthor = getMeta(['author', 'article:author', 'twitter:creator']);
    const metaImage = resolveSafeUrl(getMeta(['og:image', 'twitter:image']), true);
    const metaKeywords = getMeta(['keywords']);

    let extractedTitle = '';
    let extractedBody = '';
    let extractedAuthor = '';
    let extractedSite = metaSite;
    let extractedThumb = metaImage;

    if (platform === 'x') {
      extractedSite = 'X';
      const tweetEl =
        document.querySelector('article[data-testid="tweet"]') ||
        document.querySelector('main article');
      if (tweetEl) {
        extractedBody = cleanText(
          tweetEl.querySelector('[data-testid="tweetText"]')?.innerText || ''
        );
        extractedAuthor = cleanText(
          tweetEl.querySelector('[data-testid="User-Name"]')?.innerText?.split('\n')[0] || ''
        );
        if (!extractedThumb) {
          const img = tweetEl.querySelector('img[src*="pbs.twimg.com/media/"]');
          if (img) extractedThumb = resolveSafeUrl(img.getAttribute('src'), true);
        }
      }
    } else if (platform === 'linkedin') {
      extractedSite = 'LinkedIn';
      const postRoot =
        document.querySelector('.feed-shared-update-v2') ||
        document.querySelector('main article') ||
        document.querySelector('main');
      if (postRoot) {
        extractedBody = cleanText(
          postRoot.querySelector('.update-components-text, .feed-shared-text')?.innerText || ''
        );
        extractedAuthor = cleanText(
          postRoot.querySelector('.update-components-actor__title, .update-components-actor__name')?.innerText?.split('\n')[0] || ''
        );
      }
    } else if (platform === 'reddit') {
      extractedSite = 'Reddit';
      const shreddit = document.querySelector('shreddit-post');
      if (shreddit) {
        extractedTitle = cleanText(shreddit.getAttribute('post-title') || '');
        extractedAuthor = cleanText(shreddit.getAttribute('author') || '');
        const bodySlot = shreddit.querySelector('[slot="text-body"]');
        if (bodySlot) extractedBody = cleanText(bodySlot.innerText || '');
      }
      if (!extractedBody) {
        const legacyBody = document.querySelector('[data-test-id="post-content"] .RichTextJSON-root, .usertext-body .md');
        if (legacyBody) extractedBody = cleanText(legacyBody.innerText || '');
      }
    } else if (platform === 'xiaohongshu') {
      extractedSite = '小红书';
      extractedTitle = cleanText(document.querySelector('#detail-title, .note-content .title')?.innerText || '');
      extractedBody = cleanText(document.querySelector('#detail-desc, .note-content .desc')?.innerText || '');
      extractedAuthor = cleanText(document.querySelector('.author-wrapper .username, .user-name')?.innerText || '');
    } else if (platform === 'wechat_mp') {
      extractedSite = cleanText(document.querySelector('#js_name')?.innerText || '') || '微信公众号';
      extractedTitle = cleanText(document.querySelector('#activity-name')?.innerText || '');
      extractedBody = cleanText(document.querySelector('#js_content')?.innerText || '');
      extractedAuthor = cleanText(document.querySelector('#js_author_name, .rich_media_meta_text')?.innerText || '');
    } else if (platform === 'bilibili') {
      extractedSite = 'Bilibili';
      extractedTitle = cleanText(
        document.querySelector('.video-info-title, .opus-module-title, .article-title')?.innerText || ''
      );
      extractedBody = cleanText(
        document.querySelector('.desc-info-text, .opus-module-content, .article-content')?.innerText || ''
      );
      extractedAuthor = cleanText(document.querySelector('.up-name, .up-detail-top .up-name')?.innerText || '');
    } else if (platform === 'facebook') {
      extractedSite = 'Facebook';
      const article = document.querySelector('[role="article"]');
      if (article) {
        extractedBody = cleanText(
          article.querySelector('[data-ad-preview="message"], [data-ad-comet-preview="message"]')?.innerText || ''
        );
        extractedAuthor = cleanText(article.querySelector('h2, h3, strong')?.innerText || '');
      }
    } else if (platform === 'instagram') {
      extractedSite = 'Instagram';
      extractedBody = cleanText(document.querySelector('article h1, main h1')?.innerText || '');
    } else if (platform === 'tiktok') {
      extractedSite = 'TikTok';
      extractedBody = cleanText(
        document.querySelector('[data-e2e="browse-video-desc"], [data-e2e="video-desc"]')?.innerText || ''
      );
      extractedAuthor = cleanText(
        document.querySelector('[data-e2e="browse-username"], [data-e2e="video-author-uniqueid"]')?.innerText || ''
      );
    } else if (platform === 'douyin') {
      extractedSite = '抖音';
      extractedBody = cleanText(document.querySelector('[data-e2e="video-detail"] h1, [data-e2e="video-info"]')?.innerText || '');
    }

    // Generic Blog / Web Article extraction fallback
    if (!extractedBody) {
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
          }
        }
        if (bestText.length >= 250) break;
      }
      extractedBody = bestText || cleanText(metaDesc);
    }

    // Prefer explicit user highlight when substantial
    const finalContent = (selectionText.length >= 20 ? selectionText : extractedBody || metaDesc).slice(0, 15000);
    const h1Text = cleanText(document.querySelector('main h1, article h1, h1')?.innerText || '');
    const docTitle = cleanText(document.title || '');
    const fallbackSnippet = finalContent ? finalContent.split('\n')[0].slice(0, 90) : host;
    const finalTitle = (extractedTitle || metaTitle || h1Text || docTitle || fallbackSnippet).slice(0, 200);
    const finalExcerpt = (finalContent || metaDesc || finalTitle).slice(0, 400);
    const finalAuthor = (extractedAuthor || metaAuthor).slice(0, 120);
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
        thumbnailUrl: extractedThumb || undefined,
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
