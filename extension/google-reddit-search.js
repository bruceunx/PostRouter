// PostRouter Open & Fill — On-demand Google site:reddit.com Search Result Reader
// Security guarantees:
// - Runs strictly on-demand when the user clicks "Search Google (Ext)" in PostRouter.
// - Reads only public DOM anchors/titles/snippets via textContent (zero innerHTML, zero cookies).
// - Stops immediately and reports captcha=true if Google shows a verification or consent screen.

(() => {
  const cleanText = (val, maxLen = 500) =>
    String(val || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen);

  const pageUrl = window.location.href;
  const path = window.location.pathname || '';
  const bodyHead = (document.body?.innerText || '').slice(0, 1800);

  if (
    path.startsWith('/sorry') ||
    document.querySelector('#captcha-form, form[action*="sorry"], iframe[src*="recaptcha"]') ||
    /unusual traffic from your computer|automated queries|our systems have detected unusual/i.test(bodyHead)
  ) {
    return {
      ok: false,
      captcha: true,
      error: 'Google asked for a quick verification in the opened tab. Finish it, then click Search Google again.',
    };
  }

  if (/consent\.google\./i.test(window.location.hostname) || /before you continue to google/i.test(bodyHead)) {
    return {
      ok: false,
      captcha: true,
      error: 'Accept the Google consent prompt in the opened tab, then click Search Google again.',
    };
  }

  const unwrapGoogleHref = (rawHref) => {
    if (!rawHref) return '';
    try {
      const parsed = new URL(rawHref, window.location.origin);
      if (parsed.hostname.endsWith('google.com') && parsed.pathname === '/url') {
        return parsed.searchParams.get('q') || parsed.searchParams.get('url') || '';
      }
      return parsed.toString();
    } catch {
      return '';
    }
  };

  const parseRedditThread = (rawUrl) => {
    if (!rawUrl) return null;
    try {
      const parsed = new URL(rawUrl);
      const host = parsed.hostname.toLowerCase();
      if (host !== 'reddit.com' && !host.endsWith('.reddit.com')) return null;
      const m = /^\/r\/([A-Za-z0-9_]+)\/comments\/([A-Za-z0-9]+)(?:\/([^/]*))?(?:\/([A-Za-z0-9]+))?/i.exec(
        parsed.pathname
      );
      if (m) {
        const subreddit = m[1];
        const postId = m[2].toLowerCase();
        const slug = m[3] || '';
        const maybeComment =
          m[4] && /^[A-Za-z0-9]{5,12}$/i.test(m[4]) && m[4].toLowerCase() !== 'comment'
            ? m[4].toLowerCase()
            : '';
        const cleanPath = maybeComment
          ? `/r/${subreddit}/comments/${postId}/${slug || '_'}/${maybeComment}/`
          : slug
            ? `/r/${subreddit}/comments/${postId}/${slug}/`
            : `/r/${subreddit}/comments/${postId}/`;
        return {
          canonicalPostId: postId,
          url: `https://www.reddit.com${cleanPath}`,
          subreddit,
        };
      }
      const sm = /^\/comments\/([A-Za-z0-9]+)(?:\/([^/]*))?/i.exec(parsed.pathname);
      if (sm) {
        const postId = sm[1].toLowerCase();
        const slug = sm[2] || '';
        return {
          canonicalPostId: postId,
          url: `https://www.reddit.com/comments/${postId}/${slug ? `${slug}/` : ''}`,
          subreddit: 'reddit',
        };
      }
      return null;
    } catch {
      return null;
    }
  };

  const extractSnippet = (anchor, title) => {
    const container =
      anchor.closest('div.MjjYud, div.g, div[data-sokoban-container], div.tF2Cxc, div.N54PNb') ||
      anchor.parentElement?.parentElement;
    if (!container) return '';
    const snippetEl = container.querySelector(
      'div[data-sncf], div.VwiC3b, span.aCOpRe, div.IsZvec, div[style*="-webkit-line-clamp"]'
    );
    if (snippetEl && snippetEl.textContent) {
      return cleanText(snippetEl.textContent, 500);
    }
    const raw = cleanText(container.textContent || '', 600);
    if (!raw) return '';
    return title ? cleanText(raw.replace(title, ''), 420) : raw.slice(0, 420);
  };

  const scope = document.querySelector('#search, #rso, main') || document;
  const anchors = Array.from(scope.querySelectorAll('a[href]'));
  const seen = new Set();
  const results = [];
  let rawRedditAnchors = 0;

  for (const a of anchors) {
    const href = unwrapGoogleHref(a.getAttribute('href') || '');
    const parsed = parseRedditThread(href);
    if (!parsed) continue;
    rawRedditAnchors += 1;
    if (seen.has(parsed.canonicalPostId)) continue;

    const h3 = a.querySelector('h3');
    const title = cleanText(h3?.textContent || a.textContent || '', 280);
    // Prefer result heading links (skip tiny "More results from reddit.com" or translate links)
    if (!h3 && (!title || title.length < 10 || /more results|translate this page/i.test(title))) {
      continue;
    }
    seen.add(parsed.canonicalPostId);
    results.push({
      url: parsed.url,
      subreddit: parsed.subreddit,
      title: title || `r/${parsed.subreddit} thread`,
      snippet: extractSnippet(a, title),
    });
    if (results.length >= 20) break;
  }

  return {
    ok: true,
    url: pageUrl,
    rawCount: rawRedditAnchors,
    results,
  };
})();
