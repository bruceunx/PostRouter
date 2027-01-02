// PostRouter Open & Fill — On-demand Reddit Thread Reader & Draft-Only Reply/DM Filler
// Security guarantees:
// - Zero cookies/tokens read or transmitted.
// - Zero background crawling (runs only when user clicks Read or Open & Fill in PostRouter).
// - Zero innerHTML/eval (uses strictly createElement + textContent).
// - NEVER clicks Comment, Reply submit, or Send. Only fills draft text and displays a review HUD.

(() => {
  const actionSpec = window.__postrouterRedditAction;
  delete window.__postrouterRedditAction;
  if (!actionSpec || typeof actionSpec !== 'object') {
    return { ok: false, error: 'Missing Reddit helper action.' };
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const cleanText = (val, maxLen = 4000) =>
    String(val || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen);

  const parseCount = (raw) => {
    if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
    const s = String(raw || '').trim().replace(/,/g, '');
    const m = /^(-?\d+(?:\.\d+)?)\s*([kKmM])?/.exec(s);
    if (!m) return null;
    const base = Number(m[1]);
    if (!Number.isFinite(base)) return null;
    const mult = m[2] ? (m[2].toLowerCase() === 'k' ? 1000 : 1_000_000) : 1;
    return Math.round(base * mult);
  };

  const normalizeHandle = (raw) => {
    const cleaned = String(raw || '')
      .trim()
      .replace(/^\/?u(?:ser)?\//i, '')
      .replace(/[^A-Za-z0-9_-]/g, '')
      .slice(0, 40);
    if (!cleaned || /^(deleted|removed|automoderator|\[deleted\]|\[removed\])$/i.test(cleaned)) {
      return '';
    }
    return cleaned;
  };

  const toAbsoluteRedditUrl = (href) => {
    if (!href) return '';
    try {
      const u = new URL(href, window.location.origin);
      if (u.hostname === 'reddit.com' || u.hostname.endsWith('.reddit.com')) {
        return `https://www.reddit.com${u.pathname}`;
      }
      return '';
    } catch {
      return '';
    }
  };

  const isOldReddit = () => window.location.hostname.startsWith('old.reddit.com');

  const readThreadSnapshot = async () => {
    // Allow shreddit web components to settle
    await sleep(600);

    let title = '';
    let body = '';
    let authorHandle = '';
    let upvotes = null;
    let commentCount = null;
    let isLocked = false;
    let isArchived = false;
    let subredditRules = '';
    const comments = [];
    const seenIds = new Set();

    if (isOldReddit()) {
      const post = document.querySelector('.thing.link');
      if (post) {
        title = cleanText(post.querySelector('a.title')?.textContent, 300);
        body = cleanText(post.querySelector('.usertext-body .md')?.textContent, 16000);
        authorHandle = normalizeHandle(
          post.getAttribute('data-author') || post.querySelector('a.author')?.textContent
        );
        upvotes = parseCount(post.getAttribute('data-score') || post.querySelector('.score.unvoted')?.textContent);
        commentCount = parseCount(post.querySelector('a.comments')?.textContent);
        isLocked = post.classList.contains('locked');
        isArchived = post.classList.contains('archived');
      }
      const ruleNodes = Array.from(document.querySelectorAll('.side .md, .side .titlebox'));
      subredditRules = cleanText(
        ruleNodes.map((n) => n.textContent || '').join('\n'),
        3000
      );
      const commentNodes = Array.from(document.querySelectorAll('.commentarea .thing.comment'));
      for (let i = 0; i < commentNodes.length && comments.length < 30; i += 1) {
        const node = commentNodes[i];
        const rawId = (node.getAttribute('data-fullname') || '').replace(/^t1_/i, '').trim().toLowerCase();
        const cid = rawId || `c_${i + 1}`;
        if (seenIds.has(cid)) continue;
        const cBody = cleanText(node.querySelector(':scope > .entry .usertext-body .md')?.textContent, 2000);
        if (!cBody) continue;
        seenIds.add(cid);
        const permalink = toAbsoluteRedditUrl(
          node.querySelector(':scope > .entry a.bylink')?.getAttribute('href') || ''
        );
        comments.push({
          commentId: cid,
          authorHandle: normalizeHandle(
            node.getAttribute('data-author') || node.querySelector(':scope > .entry a.author')?.textContent
          ),
          body: cBody,
          score: parseCount(node.querySelector(':scope > .entry .score.unvoted')?.textContent),
          permalink,
        });
      }
    } else {
      const post = document.querySelector('shreddit-post');
      if (post) {
        title = cleanText(
          post.getAttribute('post-title') ||
            post.querySelector('h1')?.textContent ||
            document.querySelector('h1')?.textContent,
          300
        );
        const bodyEl =
          post.querySelector('[slot="text-body"]') ||
          post.querySelector('[data-post-click-location="text-body"]') ||
          post.querySelector('.md');
        body = cleanText(bodyEl?.textContent || '', 16000);
        authorHandle = normalizeHandle(post.getAttribute('author'));
        upvotes = parseCount(post.getAttribute('score'));
        commentCount = parseCount(post.getAttribute('comment-count'));
        const bodyTextLower = (document.body?.innerText || '').toLowerCase();
        isLocked =
          post.hasAttribute('is-locked') ||
          post.getAttribute('locked') === 'true' ||
          /comments are locked|this thread has been locked/.test(bodyTextLower);
        isArchived =
          post.hasAttribute('is-archived') ||
          post.getAttribute('archived') === 'true' ||
          /this thread is archived|archived post/.test(bodyTextLower);
      } else {
        title = cleanText(document.querySelector('h1')?.textContent || document.title, 300);
        body = cleanText(document.querySelector('main')?.textContent || '', 12000);
      }

      const ruleSelectors = [
        'shreddit-subreddit-rules',
        '[data-testid="subreddit-rules"]',
        'aside [class*="rule"]',
        'aside',
      ];
      for (const sel of ruleSelectors) {
        const el = document.querySelector(sel);
        if (el && el.textContent && el.textContent.trim().length > 20) {
          subredditRules = cleanText(el.textContent, 3000);
          break;
        }
      }

      const commentEls = Array.from(document.querySelectorAll('shreddit-comment'));
      for (let i = 0; i < commentEls.length && comments.length < 30; i += 1) {
        const el = commentEls[i];
        const rawId = (el.getAttribute('thingid') || '').replace(/^t1_/i, '').trim().toLowerCase();
        const cid = rawId || `c_${i + 1}`;
        if (seenIds.has(cid)) continue;
        const cBodyEl =
          el.querySelector(':scope > [slot="comment"]') ||
          el.querySelector('[slot="comment"] p')?.parentElement ||
          el.querySelector('div[id$="-comment-rtjson-content"]');
        const cBody = cleanText(cBodyEl?.textContent || '', 2000);
        if (!cBody) continue;
        seenIds.add(cid);
        const permalink = toAbsoluteRedditUrl(el.getAttribute('permalink') || '');
        comments.push({
          commentId: cid,
          authorHandle: normalizeHandle(el.getAttribute('author')),
          body: cBody,
          score: parseCount(el.getAttribute('score')),
          permalink,
        });
      }
    }

    return {
      ok: true,
      url: window.location.href,
      title,
      body,
      authorHandle,
      upvotes,
      commentCount,
      isLocked,
      isArchived,
      subredditRules,
      comments,
    };
  };

  const mountReviewHud = ({ mode, promoPolicy, pacingNote, filled }) => {
    const existing = document.getElementById('postrouter-reddit-hud');
    if (existing) existing.remove();

    const host = document.createElement('div');
    host.id = 'postrouter-reddit-hud';
    host.style.position = 'fixed';
    host.style.bottom = '20px';
    host.style.right = '20px';
    host.style.zIndex = '2147483647';
    host.style.maxWidth = '340px';
    host.style.background = '#FFFFFF';
    host.style.color = '#18181B';
    host.style.border = '1px solid #E6E4E0';
    host.style.borderRadius = '12px';
    host.style.boxShadow = '0 10px 28px rgba(0,0,0,0.12)';
    host.style.padding = '14px 16px';
    host.style.fontFamily = 'system-ui, -apple-system, sans-serif';
    host.style.fontSize = '13px';
    host.style.lineHeight = '1.45';

    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.alignItems = 'center';
    header.style.justifyContent = 'space-between';
    header.style.gap = '10px';
    header.style.marginBottom = '6px';

    const titleEl = document.createElement('strong');
    titleEl.textContent = filled
      ? `PostRouter · ${mode === 'dm' ? 'DM Draft Filled' : 'Reply Draft Filled'}`
      : 'PostRouter · Draft Copied to Clipboard';
    titleEl.style.fontSize = '13px';
    titleEl.style.color = '#C94B26';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', 'Dismiss PostRouter notice');
    closeBtn.style.border = 'none';
    closeBtn.style.background = 'transparent';
    closeBtn.style.color = '#71717A';
    closeBtn.style.fontSize = '18px';
    closeBtn.style.lineHeight = '1';
    closeBtn.style.cursor = 'pointer';
    closeBtn.addEventListener('click', () => host.remove());

    header.appendChild(titleEl);
    header.appendChild(closeBtn);
    host.appendChild(header);

    const msg = document.createElement('div');
    msg.textContent = filled
      ? mode === 'dm'
        ? 'Draft pre-filled in message box. Review and click Send yourself.'
        : 'Draft pre-filled in reply box. Review and click Comment yourself.'
      : 'Could not focus the input box automatically. Press Ctrl+V / Cmd+V to paste the draft.';
    msg.style.color = '#27272A';
    host.appendChild(msg);

    if (promoPolicy || pacingNote) {
      const meta = document.createElement('div');
      meta.style.marginTop = '8px';
      meta.style.paddingTop = '8px';
      meta.style.borderTop = '1px solid #ECEAE5';
      meta.style.fontSize = '11px';
      meta.style.color = '#52525B';
      const parts = [];
      if (promoPolicy) parts.push(`Rule: ${String(promoPolicy).replace(/_/g, ' ')}`);
      if (pacingNote) parts.push(String(pacingNote));
      meta.textContent = parts.join(' · ');
      host.appendChild(meta);
    }

    document.body.appendChild(host);
  };

  const setNativeValue = (el, text) => {
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    el.focus();
    if (setter) {
      setter.call(el, text);
    } else {
      el.value = text;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };

  const insertIntoContentEditable = (el, text) => {
    el.focus();
    try {
      const sel = window.getSelection();
      if (sel) {
        const range = document.createRange();
        range.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      const ok = document.execCommand('insertText', false, text);
      if (ok && (el.innerText || '').trim().length > 0) {
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
        return true;
      }
    } catch {
      // fall through
    }
    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      const evt = new ClipboardEvent('paste', {
        clipboardData: dt,
        bubbles: true,
        cancelable: true,
      });
      el.dispatchEvent(evt);
      return (el.innerText || '').trim().length > 0;
    } catch {
      return false;
    }
  };

  const fillDraft = async (mode) => {
    const draft = typeof actionSpec.draft === 'string' ? actionSpec.draft : '';
    if (!draft.trim()) return { ok: false, error: 'Draft text is empty.' };

    await sleep(700);
    let filled = false;

    if (mode === 'dm') {
      const msgBox =
        document.querySelector('textarea[name="text"]') ||
        document.querySelector('textarea');
      if (msgBox) {
        setNativeValue(msgBox, draft);
        msgBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
        filled = true;
      }
    } else {
      const targetCommentId =
        typeof actionSpec.targetCommentId === 'string' && actionSpec.targetCommentId.trim()
          ? actionSpec.targetCommentId.trim().replace(/^t1_/i, '').toLowerCase()
          : '';

      if (targetCommentId) {
        const targetEl =
          document.querySelector(`shreddit-comment[thingid="t1_${CSS.escape(targetCommentId)}"]`) ||
          document.querySelector(`[data-fullname="t1_${CSS.escape(targetCommentId)}"]`);
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          const replyBtn = Array.from(targetEl.querySelectorAll('button, a')).find((b) =>
            /^\s*reply\s*$/i.test((b.textContent || '').trim())
          );
          if (replyBtn) {
            replyBtn.click();
            await sleep(450);
          }
          const scopedEditable = targetEl.querySelector(
            'div[role="textbox"][contenteditable="true"], [contenteditable="true"], textarea'
          );
          if (scopedEditable) {
            if (scopedEditable instanceof HTMLTextAreaElement || scopedEditable instanceof HTMLInputElement) {
              setNativeValue(scopedEditable, draft);
              filled = true;
            } else {
              filled = insertIntoContentEditable(scopedEditable, draft);
            }
          }
        }
      }

      if (!filled) {
        // Click top-level comment trigger on modern Reddit if composer is collapsed
        const trigger = document.querySelector(
          'comment-composer-host faceplate-textarea-input, [data-testid="trigger-button"], shreddit-composer'
        );
        if (trigger) {
          trigger.click();
          await sleep(450);
        }
        const candidates = [
          document.querySelector('shreddit-composer div[role="textbox"][contenteditable="true"]'),
          document.querySelector('div[role="textbox"][contenteditable="true"]'),
          document.querySelector('.usertext-edit textarea[name="text"]'),
          document.querySelector('textarea[name="text"]'),
        ].filter(Boolean);
        for (const el of candidates) {
          if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
            setNativeValue(el, draft);
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            filled = true;
            break;
          }
          if (insertIntoContentEditable(el, draft)) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            filled = true;
            break;
          }
        }
      }
    }

    if (!filled) {
      try {
        await navigator.clipboard.writeText(draft);
      } catch {
        // clipboard may be blocked without gesture
      }
    }

    mountReviewHud({
      mode,
      promoPolicy: actionSpec.promoPolicy || '',
      pacingNote: actionSpec.pacingNote || '',
      filled,
    });

    return { ok: true, filled };
  };

  if (actionSpec.action === 'read') {
    return readThreadSnapshot();
  }
  if (actionSpec.action === 'fill_comment') {
    return fillDraft('comment');
  }
  if (actionSpec.action === 'fill_dm') {
    return fillDraft('dm');
  }
  return { ok: false, error: 'Unsupported Reddit helper action.' };
})();
