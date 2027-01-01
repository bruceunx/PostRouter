// PostRouter Open & Fill — Declarative Composer Filler
// Uses safe DOM APIs only (zero innerHTML / eval / remote scripts).
// Attaches real File objects via DataTransfer & <input type="file"> (or ClipboardEvent paste fallback).
// NEVER clicks Publish / Post.

(() => {
  if (window.__postrouterFillerBound) return;
  window.__postrouterFillerBound = true;

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function isVisible(el) {
    if (!el) return false;
    if (el.tagName === 'INPUT' && el.type === 'file') return true;
    const rects = el.getClientRects();
    return rects.length > 0;
  }

  function isClickableVisible(el) {
    if (!el || !isVisible(el)) return false;
    try {
      const doc = el.ownerDocument || document;
      const win = doc.defaultView || window;
      const style = win.getComputedStyle ? win.getComputedStyle(el) : null;
      if (style) {
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
          return false;
        }
      }
      const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
      if (!rect || rect.width < 2 || rect.height < 2) return false;
      if (rect.bottom <= 0 || rect.right <= 0) return false;
    } catch {
      return isVisible(el);
    }
    return true;
  }

  function singleClick(target) {
    if (!target) return;
    try {
      target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    } catch {
      // ignore
    }
    try {
      if (typeof target.click === 'function') {
        // Use a single native click() so Meta Comet Pressability / toggle buttons
        // never double-fire (pointerup opening the menu and click immediately closing it).
        target.click();
        return;
      }
      const doc = target.ownerDocument || document;
      const win = doc.defaultView || window;
      target.dispatchEvent(
        new win.MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          composed: true,
          view: win,
          button: 0,
        })
      );
    } catch {
      // ignore
    }
  }

  const DIALOG_ROOT_SELECTOR = '[role="dialog"], [aria-modal="true"]';

  function stripDialogPrefix(sel) {
    return sel
      .replace(/^\s*div\[role=["']dialog["']\]\s*/i, '')
      .replace(/^\s*\[role=["']dialog["']\]\s*/i, '')
      .replace(/^\s*div\[aria-modal=["']true["']\]\s*/i, '')
      .replace(/^\s*\[aria-modal=["']true["']\]\s*/i, '')
      .trim();
  }

  function queryFirst(selectors, root = document, options = {}) {
    if (!Array.isArray(selectors) || !root) return null;
    const { excludeInsideDialog = false } = options;
    const isDialogRoot =
      root !== document && typeof root.matches === 'function' && root.matches(DIALOG_ROOT_SELECTOR);
    let firstMatch = null;
    for (const rawSel of selectors) {
      if (typeof rawSel !== 'string' || !rawSel.trim()) continue;
      const sel = isDialogRoot ? stripDialogPrefix(rawSel) : rawSel;
      if (!sel) continue;
      try {
        const matches = root.querySelectorAll(sel);
        for (const el of matches) {
          if (excludeInsideDialog && el.closest(DIALOG_ROOT_SELECTOR)) continue;
          if (!firstMatch) firstMatch = el;
          if (isVisible(el)) return el;
        }
      } catch {
        // Ignore invalid selector entries safely
      }
    }
    return firstMatch;
  }

  async function waitForSelector(selectors, timeoutMs = 15000, root = document, options = {}) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const el = queryFirst(selectors, root, options);
      if (el) return el;
      await sleep(350);
    }
    return null;
  }

  function collectDeepRoots(startRoot, out = [], visited = new Set()) {
    if (!startRoot || visited.has(startRoot)) return out;
    visited.add(startRoot);
    out.push(startRoot);
    try {
      const elements = startRoot.querySelectorAll('*');
      for (const node of elements) {
        if (node.shadowRoot) {
          collectDeepRoots(node.shadowRoot, out, visited);
        }
        if (node.tagName === 'IFRAME') {
          try {
            const doc = node.contentDocument;
            if (doc && doc.documentElement) {
              collectDeepRoots(doc, out, visited);
            }
          } catch {
            // Cross-origin iframe — ignore safely
          }
        }
      }
    } catch {
      // ignore traversal errors
    }
    return out;
  }

  function queryDeepFirst(selectors, startRoot = document, filterFn = null) {
    if (!Array.isArray(selectors) || !startRoot) return null;
    const roots = collectDeepRoots(startRoot);
    let firstMatch = null;
    for (const sel of selectors) {
      if (typeof sel !== 'string' || !sel.trim()) continue;
      for (const r of roots) {
        try {
          for (const el of r.querySelectorAll(sel)) {
            if (filterFn && !filterFn(el)) continue;
            if (!firstMatch) firstMatch = el;
            if (isVisible(el)) return el;
          }
        } catch {
          // ignore invalid selector
        }
      }
    }
    return firstMatch;
  }

  async function waitForDeepSelector(selectors, timeoutMs = 15000, startRoot = document, filterFn = null) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const el = queryDeepFirst(selectors, startRoot, filterFn);
      if (el) return el;
      await sleep(350);
    }
    return null;
  }

  function resolveEditable(el) {
    if (!el) return null;
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') return el;
    if (el.isContentEditable || el.hasAttribute('contenteditable')) return el;
    if (el.shadowRoot) {
      const shadowInner = el.shadowRoot.querySelector(
        'textarea, input:not([type="hidden"]):not([type="file"]), [contenteditable="true"], [contenteditable="plaintext-only"], [contenteditable]'
      );
      if (shadowInner) return shadowInner;
    }
    return (
      el.querySelector(
        '[contenteditable="true"], [contenteditable="plaintext-only"], [contenteditable], textarea, input:not([type="hidden"]):not([type="file"])'
      ) || el
    );
  }

  function placeCaretInEditor(rawEl) {
    const el = resolveEditable(rawEl);
    if (!el) return;
    const doc = el.ownerDocument || document;
    const win = doc.defaultView || window;
    try {
      el.click();
    } catch {
      // ignore
    }
    el.focus();
    try {
      const sel = win.getSelection();
      if (!sel) return;
      const range = doc.createRange();
      const target = el.querySelector('[data-text="true"], [data-block="true"], p') || el;
      range.selectNodeContents(target);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    } catch {
      // ignore
    }
  }

  function buildFullText(payload) {
    const parts = [];
    if (
      payload.platform !== 'x' &&
      payload.platform !== 'wechat_mp' &&
      payload.title &&
      payload.title.trim()
    ) {
      parts.push(payload.title.trim());
    }
    if (payload.body && payload.body.trim()) {
      parts.push(payload.body.trim());
    }
    if (payload.targetUrl && payload.targetUrl.trim()) {
      const url = payload.targetUrl.trim();
      const bodyText = parts.join('\n');
      if (!bodyText.includes(url)) {
        parts.push(url);
      }
    }
    const tags = Array.isArray(payload.hashtags)
      ? payload.hashtags
          .map((t) => String(t).replace(/^#/, '').trim())
          .filter(Boolean)
          .map((t) => `#${t}`)
      : [];
    if (tags.length > 0) {
      parts.push(tags.join(' '));
    }
    return parts.join('\n\n');
  }

  function base64ToFile(fileData) {
    if (!fileData || typeof fileData.base64 !== 'string' || !fileData.base64) {
      return null;
    }
    try {
      const binary = atob(fileData.base64);
      const len = binary.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new File([bytes], fileData.name || 'media', {
        type: fileData.mimeType || 'image/jpeg',
        lastModified: Date.now(),
      });
    } catch {
      return null;
    }
  }

  function decodeFilePayloads(filePayloads) {
    if (!Array.isArray(filePayloads)) return [];
    const out = [];
    for (const item of filePayloads) {
      const file = base64ToFile(item);
      if (file) out.push(file);
    }
    return out;
  }

  function fillInputValue(el, value) {
    const doc = el.ownerDocument || document;
    const win = doc.defaultView || window;
    const proto =
      el.tagName === 'TEXTAREA'
        ? (win.HTMLTextAreaElement || HTMLTextAreaElement).prototype
        : (win.HTMLInputElement || HTMLInputElement).prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) {
      setter.call(el, value);
    } else {
      el.value = value;
    }
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));

    const rootNode = typeof el.getRootNode === 'function' ? el.getRootNode() : null;
    const shadowHost = rootNode && rootNode.host ? rootNode.host : null;
    if (shadowHost) {
      try {
        if ('value' in shadowHost) {
          shadowHost.value = value;
        }
        shadowHost.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        shadowHost.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      } catch {
        // ignore host assignment failures
      }
    }
  }

  async function fillContentEditable(el, text) {
    const doc = el.ownerDocument || document;
    const getEditorText = () => (el.innerText || el.textContent || '').trim();
    const minExpected = Math.min(6, text.trim().length);

    placeCaretInEditor(el);
    await sleep(200);

    // 1. Try ClipboardEvent paste (works cleanly with LinkedIn Quill, X Draft.js, ProseMirror, TipTap)
    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      const pasteEvent = new ClipboardEvent('paste', {
        clipboardData: dt,
        bubbles: true,
        cancelable: true,
      });
      const notCancelled = el.dispatchEvent(pasteEvent);
      await sleep(350);
      const current = getEditorText();
      if (current.length >= minExpected) {
        return true;
      }
      if (!notCancelled && current.length > 0) {
        return true;
      }
    } catch {
      // Fallback below
    }

    // 2. Try execCommand insertText (widely supported for contenteditable editors including X Draft.js & Bilibili)
    try {
      placeCaretInEditor(el);
      await sleep(100);
      const ok = doc.execCommand('insertText', false, text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(250);
      if (getEditorText().length >= minExpected || (ok && getEditorText().length > 0)) {
        return true;
      }
    } catch {
      // Fallback below
    }

    // 3. Try InputEvent beforeinput (Draft.js / Lexical / Slate react to this directly)
    try {
      placeCaretInEditor(el);
      await sleep(100);
      const ev = new InputEvent('beforeinput', {
        inputType: 'insertText',
        data: text,
        bubbles: true,
        cancelable: true,
      });
      el.dispatchEvent(ev);
      await sleep(250);
      if (getEditorText().length >= minExpected) {
        return true;
      }
    } catch {
      // Fallback below
    }

    return false;
  }

  function isDialogComposerUrl(payload) {
    const host = window.location.hostname.toLowerCase();
    const path = window.location.pathname.toLowerCase();
    return (
      ((host === 'x.com' || host === 'twitter.com') && path.startsWith('/compose/')) ||
      (payload?.platform === 'x' && path.startsWith('/compose/'))
    );
  }

  function isXPlatform(payload) {
    const host = window.location.hostname.toLowerCase();
    return payload?.platform === 'x' || host === 'x.com' || host === 'twitter.com';
  }

  function buildDataTransfer(fileObjects) {
    const dt = new DataTransfer();
    for (const f of fileObjects) {
      dt.items.add(f);
    }
    return dt;
  }

  function setFileInputFiles(fileInput, fileObjects, events = ['input', 'change']) {
    const dt = buildDataTransfer(fileObjects);
    const win = fileInput?.ownerDocument?.defaultView || window;
    const filesSetter = Object.getOwnPropertyDescriptor(
      (win.HTMLInputElement || HTMLInputElement).prototype,
      'files'
    )?.set;
    if (filesSetter) {
      filesSetter.call(fileInput, dt.files);
    } else {
      fileInput.files = dt.files;
    }
    for (const eventName of events) {
      fileInput.dispatchEvent(new Event(eventName, { bubbles: true }));
    }
  }

  function findXComposerCard(editorEl) {
    if (!editorEl) return null;
    const dialog = editorEl.closest(DIALOG_ROOT_SELECTOR);
    if (dialog) return dialog;
    let node = editorEl.parentElement;
    while (node && node !== document.body && node !== document.documentElement) {
      if (node.querySelector('article[data-testid="tweet"]')) {
        break;
      }
      if (
        node.querySelector('[data-testid="toolBar"]') ||
        node.querySelector('[data-testid="tweetButtonInline"]') ||
        node.querySelector('[data-testid="tweetButton"]')
      ) {
        return node;
      }
      node = node.parentElement;
    }
    return editorEl.closest('form') || null;
  }

  function countXMediaPreviews(root, excludeInsideDialog = false) {
    if (!root) return 0;
    const seen = new Set();
    const previewSelectors = [
      '[data-testid="attachments"] img',
      '[data-testid="attachments"] video',
      '[data-testid="attachments"]',
      '[data-testid="carousel"] img',
      '[data-testid="carousel"] video',
      'img[src^="blob:"]',
      'video[src^="blob:"]',
      '[aria-label*="Remove media"]',
      '[aria-label*="Edit media"]',
      '[aria-label*="移除媒体"]',
      '[aria-label*="编辑媒体"]',
      '[aria-label*="Add description"]',
      '[aria-label*="添加说明"]',
    ];
    for (const sel of previewSelectors) {
      try {
        for (const el of root.querySelectorAll(sel)) {
          if (excludeInsideDialog && el.closest(DIALOG_ROOT_SELECTOR)) continue;
          if (el.closest('article[data-testid="tweet"]')) continue;
          if (!isVisible(el)) continue;
          seen.add(el);
        }
      } catch {
        // ignore invalid selector
      }
    }
    return seen.size;
  }

  async function waitForXMediaPreview(root, beforeCount, excludeInsideDialog, timeoutMs = 1800) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (countXMediaPreviews(root, excludeInsideDialog) > beforeCount) {
        return true;
      }
      await sleep(150);
    }
    return false;
  }

  function collectScopedMediaInputs(editorEl, composerRoot, mediaSelectors) {
    const ordered = [];
    const seen = new Set();
    const addMatches = (root, selectorList, options = {}) => {
      if (!root) return;
      const { excludeInsideDialog = false } = options;
      const isDialogRoot =
        root !== document && typeof root.matches === 'function' && root.matches(DIALOG_ROOT_SELECTOR);
      for (const rawSel of selectorList) {
        if (typeof rawSel !== 'string' || !rawSel.trim()) continue;
        const sel = isDialogRoot ? stripDialogPrefix(rawSel) : rawSel;
        if (!sel) continue;
        try {
          for (const el of root.querySelectorAll(sel)) {
            if (excludeInsideDialog && el.closest(DIALOG_ROOT_SELECTOR)) continue;
            if (!seen.has(el)) {
              seen.add(el);
              ordered.push(el);
            }
          }
        } catch {
          // ignore
        }
      }
    };

    const prioritizedSelectors = [
      'input[data-testid="fileInput"]',
      ...mediaSelectors,
    ];

    if (composerRoot && composerRoot !== document) {
      addMatches(composerRoot, prioritizedSelectors);
      return ordered;
    }

    if (editorEl) {
      const boundary =
        editorEl.closest('[data-testid="primaryColumn"]') ||
        editorEl.closest('main') ||
        document.body;
      let node = editorEl.parentElement;
      while (node && node !== document.documentElement) {
        addMatches(node, ['input[data-testid="fileInput"]'], { excludeInsideDialog: true });
        if (node === boundary) break;
        node = node.parentElement;
      }
      node = editorEl.parentElement;
      while (node && node !== document.documentElement) {
        addMatches(node, prioritizedSelectors, { excludeInsideDialog: true });
        if (node === boundary) break;
        node = node.parentElement;
      }
      return ordered;
    }

    addMatches(document, prioritizedSelectors);
    return ordered;
  }

  function findScopedMediaInput(editorEl, composerRoot, mediaSelectors) {
    // 1. If the editor lives inside a modal dialog, search strictly inside that dialog.
    if (composerRoot && composerRoot !== document) {
      return queryFirst(mediaSelectors, composerRoot);
    }

    // 2. Otherwise walk upward from the inline editor to find the nearest enclosing
    //    composer container's <input type="file">, ignoring anything inside a dialog.
    if (editorEl) {
      let node = editorEl.parentElement;
      while (node && node !== document.documentElement) {
        const match = queryFirst(mediaSelectors, node, { excludeInsideDialog: true });
        if (match) return match;
        node = node.parentElement;
      }
      return null;
    }

    return queryFirst(mediaSelectors, document);
  }

  function dispatchDropFiles(target, fileObjects) {
    const dt = buildDataTransfer(fileObjects);
    const baseInit = { bubbles: true, cancelable: true, dataTransfer: dt };
    target.dispatchEvent(new DragEvent('dragenter', baseInit));
    target.dispatchEvent(new DragEvent('dragover', baseInit));
    target.dispatchEvent(new DragEvent('drop', baseInit));
  }

  async function attachMediaFilesForX(editorEl, composerRoot, mediaSelectors, fileObjects) {
    const isDialogRoot = Boolean(
      composerRoot &&
        composerRoot !== document &&
        typeof composerRoot.matches === 'function' &&
        composerRoot.matches(DIALOG_ROOT_SELECTOR)
    );
    const excludeInsideDialog = Boolean(editorEl && !isDialogRoot);
    const composerCard = isDialogRoot ? composerRoot : findXComposerCard(editorEl);
    const previewRoot = composerCard || (isDialogRoot ? composerRoot : editorEl?.parentElement?.parentElement || document);
    const beforeCount = countXMediaPreviews(previewRoot, excludeInsideDialog);

    const cardInputs = composerCard
      ? collectScopedMediaInputs(null, composerCard, mediaSelectors)
      : [];
    const fallbackInputs = cardInputs.length === 0
      ? collectScopedMediaInputs(editorEl, composerRoot, mediaSelectors)
      : [];
    const candidates = cardInputs.length > 0 ? cardInputs : fallbackInputs;
    const tried = new Set();
    let filesCleared = false;

    const tryInput = async (input, events, waitMs) => {
      tried.add(input);
      try {
        setFileInputFiles(input, fileObjects, events);
        const found = await waitForXMediaPreview(previewRoot, beforeCount, excludeInsideDialog, waitMs);
        if (!input.files || input.files.length === 0) {
          filesCleared = true;
        }
        return found;
      } catch {
        return false;
      }
    };

    // Pass 1: try each scoped file input candidate inside the composer card and verify a visible preview mounts
    for (const input of candidates) {
      if (await tryInput(input, ['input', 'change'], 1800)) {
        return { attached: fileObjects.length, method: 'file_input' };
      }
    }

    // Pass 2: re-query after short delay in case X re-mounted the composer toolbar after text entry
    await sleep(350);
    const freshCard = isDialogRoot ? composerRoot : findXComposerCard(editorEl);
    const retryCandidates = freshCard
      ? collectScopedMediaInputs(null, freshCard, mediaSelectors)
      : collectScopedMediaInputs(editorEl, composerRoot, mediaSelectors);
    for (const input of retryCandidates) {
      if (tried.has(input)) continue;
      if (await tryInput(input, ['change'], 1500)) {
        return { attached: fileObjects.length, method: 'file_input_retry' };
      }
    }

    // Retry first candidate with change-only event in case prior input event reset it
    if (retryCandidates[0]) {
      if (await tryInput(retryCandidates[0], ['change'], 1200)) {
        return { attached: fileObjects.length, method: 'file_input_change' };
      }
    }

    // Pass 3: ClipboardEvent paste directly onto the matched editor
    if (editorEl) {
      try {
        const dt = buildDataTransfer(fileObjects);
        editorEl.focus();
        editorEl.dispatchEvent(
          new ClipboardEvent('paste', {
            clipboardData: dt,
            bubbles: true,
            cancelable: true,
          })
        );
        if (await waitForXMediaPreview(previewRoot, beforeCount, excludeInsideDialog, 1500)) {
          return { attached: fileObjects.length, method: 'paste_event' };
        }
      } catch {
        // continue
      }
    }

    // Pass 4: DragEvent drop directly onto the matched editor and composer card
    const dropTargets = [editorEl, freshCard || composerCard].filter(Boolean);
    for (const target of dropTargets) {
      try {
        dispatchDropFiles(target, fileObjects);
        if (await waitForXMediaPreview(previewRoot, beforeCount, excludeInsideDialog, 1500)) {
          return { attached: fileObjects.length, method: 'drop_event' };
        }
      } catch {
        // continue
      }
    }

    const path = window.location.pathname || '/';
    return {
      attached: 0,
      method: 'preview_not_detected',
      detail: `no media preview in composer (card=${Boolean(freshCard || composerCard)}, inputs=${tried.size}, cleared=${filesCleared}, path=${path})`,
    };
  }

  function hasRedditGalleryDisallowedMessage() {
    const pattern =
      /doesn['’]?t allow galler|does not allow galler|galler(?:y|ies)\s+(?:are\s+)?(?:not allowed|disabled|aren['’]t allowed)|no gallery|cannot post multiple|can['’]t post multiple|only\s+(?:1|one)\s+image/i;
    for (const root of collectDeepRoots(document)) {
      try {
        for (const el of root.querySelectorAll('span, div, p, faceplate-alert, [role="alert"]')) {
          if (el.closest('#postrouter-fill-banner')) continue;
          if (el.children.length > 3) continue;
          if (!isVisible(el)) continue;
          const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
          if (text && text.length <= 160 && pattern.test(text)) {
            return true;
          }
        }
      } catch {
        // ignore
      }
    }
    return false;
  }

  function countRedditMediaPreviews() {
    const seen = new Set();
    const selectors = [
      'img[src^="blob:"]',
      'video[src^="blob:"]',
      'shreddit-media-embed',
      'figure img',
      '[data-testid*="image-preview"]',
      '[data-test-id*="image"]',
      'img[alt*="Image"]',
    ];
    for (const root of collectDeepRoots(document)) {
      for (const sel of selectors) {
        try {
          for (const el of root.querySelectorAll(sel)) {
            if (el.closest('#postrouter-fill-banner')) continue;
            if (!isVisible(el)) continue;
            seen.add(el);
          }
        } catch {
          // ignore
        }
      }
    }
    return seen.size;
  }

  async function waitForRedditMediaState(beforeCount, timeoutMs = 2000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (hasRedditGalleryDisallowedMessage()) {
        return 'gallery_disallowed';
      }
      if (countRedditMediaPreviews() > beforeCount) {
        return 'mounted';
      }
      await sleep(200);
    }
    return 'unknown';
  }

  async function attachMediaFilesForReddit(editorEl, composerRoot, mediaSelectors, fileObjects) {
    const mainFile =
      fileObjects.find((f) => String(f.type || '').toLowerCase().startsWith('image/')) ||
      fileObjects[0];
    const hasMultiple = fileObjects.length > 1;
    const beforeCount = countRedditMediaPreviews();

    let fileInput =
      queryDeepFirst(
        ['input[type="file"][accept*="image"]', ...mediaSelectors, 'input[type="file"]'],
        composerRoot || document
      ) ||
      findScopedMediaInput(editorEl, composerRoot, mediaSelectors);

    // If no input mounted yet, click Reddit's "Image" / "Images & Video" button inside composer
    if (!fileInput) {
      const imgBtn = queryDeepFirst(
        [
          'button[aria-label*="Image" i]',
          'button[aria-label*="media" i]',
          'div[role="button"][aria-label*="Image" i]',
          'button[id*="image" i]',
        ],
        composerRoot || document
      );
      if (imgBtn && isVisible(imgBtn)) {
        try {
          singleClick(imgBtn);
          fileInput = await waitForDeepSelector(
            ['input[type="file"][accept*="image"]', ...mediaSelectors, 'input[type="file"]'],
            3000,
            composerRoot || document
          );
        } catch {
          // ignore
        }
      }
    }

    const galleryBlocked =
      hasMultiple &&
      ((fileInput && !fileInput.multiple) || hasRedditGalleryDisallowedMessage());

    if (fileInput) {
      if (galleryBlocked) {
        try {
          setFileInputFiles(fileInput, [mainFile], ['input', 'change']);
          return {
            attached: 1,
            method: 'file_input_main_only',
            singleFallback: true,
            totalRequested: fileObjects.length,
            mainFileName: mainFile.name,
          };
        } catch {
          // fall through to paste fallback
        }
      } else {
        try {
          setFileInputFiles(fileInput, fileObjects, ['input', 'change']);
          if (hasMultiple) {
            const state = await waitForRedditMediaState(beforeCount, 2200);
            if (state === 'gallery_disallowed' || (state === 'unknown' && (!fileInput.files || fileInput.files.length === 0))) {
              setFileInputFiles(fileInput, [mainFile], ['input', 'change']);
              return {
                attached: 1,
                method: 'file_input_main_only',
                singleFallback: true,
                totalRequested: fileObjects.length,
                mainFileName: mainFile.name,
              };
            }
          }
          return { attached: fileObjects.length, method: 'file_input' };
        } catch {
          // fall through to paste fallback
        }
      }
    }

    if (editorEl) {
      const pasteFiles = galleryBlocked ? [mainFile] : fileObjects;
      try {
        const dt = buildDataTransfer(pasteFiles);
        editorEl.focus();
        editorEl.dispatchEvent(
          new ClipboardEvent('paste', {
            clipboardData: dt,
            bubbles: true,
            cancelable: true,
          })
        );
        if (galleryBlocked) {
          return {
            attached: 1,
            method: 'paste_main_only',
            singleFallback: true,
            totalRequested: fileObjects.length,
            mainFileName: mainFile.name,
          };
        }
        if (hasMultiple) {
          const state = await waitForRedditMediaState(beforeCount, 2000);
          if (state === 'gallery_disallowed') {
            const singleDt = buildDataTransfer([mainFile]);
            editorEl.focus();
            editorEl.dispatchEvent(
              new ClipboardEvent('paste', {
                clipboardData: singleDt,
                bubbles: true,
                cancelable: true,
              })
            );
            return {
              attached: 1,
              method: 'paste_main_only',
              singleFallback: true,
              totalRequested: fileObjects.length,
              mainFileName: mainFile.name,
            };
          }
        }
        return { attached: pasteFiles.length, method: 'paste_event' };
      } catch {
        // fall through
      }
    }

    return { attached: 0, method: 'unavailable' };
  }

  async function attachMediaFiles(editorEl, composerRoot, selectors, filePayloads, payload) {
    if (!Array.isArray(filePayloads) || filePayloads.length === 0) {
      return { attached: 0, method: 'none' };
    }

    const fileObjects = decodeFilePayloads(filePayloads);
    if (fileObjects.length === 0) {
      return { attached: 0, method: 'decode_failed' };
    }
    const mediaSelectors = selectors?.fields?.media?.selectors || ['input[type="file"]'];

    if (isXPlatform(payload)) {
      return attachMediaFilesForX(editorEl, composerRoot, mediaSelectors, fileObjects);
    }

    if (isRedditPlatform(payload)) {
      return attachMediaFilesForReddit(editorEl, composerRoot, mediaSelectors, fileObjects);
    }

    if (isWechatMpPlatform(payload)) {
      return attachCoverImageForWechatMp(editorEl, composerRoot, mediaSelectors, fileObjects);
    }

    const isDialogRoot = Boolean(
      composerRoot &&
        composerRoot !== document &&
        typeof composerRoot.matches === 'function' &&
        composerRoot.matches(DIALOG_ROOT_SELECTOR)
    );
    const buttonRoot = isDialogRoot ? composerRoot : document;

    // 1. Look for a matching <input type="file"> inside the SAME composer as editorEl
    let fileInput = findScopedMediaInput(editorEl, composerRoot, mediaSelectors);

    // 2. On LinkedIn / Facebook, click the "Add media" button if needed to mount <input type="file">
    if (!fileInput && Array.isArray(selectors?.mediaButtonSelectors)) {
      const mediaBtn = queryFirst(selectors.mediaButtonSelectors, buttonRoot, {
        excludeInsideDialog: Boolean(editorEl && !isDialogRoot),
      });
      if (mediaBtn) {
        mediaBtn.click();
        fileInput = isDialogRoot
          ? await waitForSelector(mediaSelectors, 4000, composerRoot)
          : await waitForSelector(mediaSelectors, 4000, document, {
              excludeInsideDialog: Boolean(editorEl),
            });
      }
    }

    if (fileInput) {
      try {
        setFileInputFiles(fileInput, fileObjects, ['input', 'change']);
        return { attached: fileObjects.length, method: 'file_input' };
      } catch {
        // Fall through to ClipboardEvent paste
      }
    }

    // 3. Fallback: dispatch ClipboardEvent('paste') with real File objects on the SAME composer editor
    if (editorEl) {
      try {
        const dt = buildDataTransfer(fileObjects);
        editorEl.focus();
        editorEl.dispatchEvent(
          new ClipboardEvent('paste', {
            clipboardData: dt,
            bubbles: true,
            cancelable: true,
          })
        );
        return { attached: fileObjects.length, method: 'paste_event' };
      } catch {
        // Fall through
      }
    }

    return { attached: 0, method: 'unavailable' };
  }

  function showStatusBanner({ title, message, tone, copyText, reminders, autoCloseMs }) {
    const existing = document.getElementById('postrouter-fill-banner');
    if (existing) existing.remove();

    const palette =
      tone === 'success'
        ? { bg: '#F0FDF4', border: '#86EFAC', fg: '#14532D' }
        : { bg: '#FFFBEB', border: '#FCD34D', fg: '#78350F' };

    const card = document.createElement('div');
    card.id = 'postrouter-fill-banner';
    Object.assign(card.style, {
      position: 'fixed',
      right: '20px',
      bottom: '20px',
      zIndex: '2147483647',
      maxWidth: '360px',
      background: palette.bg,
      border: `1px solid ${palette.border}`,
      color: palette.fg,
      borderRadius: '10px',
      padding: '12px 14px',
      boxShadow: '0 10px 25px rgba(16,24,40,0.16)',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      fontSize: '12px',
      lineHeight: '1.45',
    });

    const header = document.createElement('div');
    Object.assign(header.style, {
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: '8px',
      fontWeight: '600',
      fontSize: '13px',
      marginBottom: '4px',
    });
    const titleEl = document.createElement('span');
    titleEl.textContent = title;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    Object.assign(closeBtn.style, {
      border: 'none',
      background: 'transparent',
      color: palette.fg,
      fontSize: '16px',
      lineHeight: '1',
      cursor: 'pointer',
      padding: '0 2px',
    });
    closeBtn.addEventListener('click', () => card.remove());
    header.append(titleEl, closeBtn);
    card.appendChild(header);

    const bodyEl = document.createElement('div');
    bodyEl.textContent = message;
    card.appendChild(bodyEl);

    if (Array.isArray(reminders) && reminders.length > 0) {
      const ul = document.createElement('ul');
      Object.assign(ul.style, {
        margin: '6px 0 0',
        paddingLeft: '16px',
        fontSize: '11px',
      });
      for (const r of reminders) {
        const li = document.createElement('li');
        li.textContent = String(r);
        ul.appendChild(li);
      }
      card.appendChild(ul);
    }

    if (copyText) {
      const actions = document.createElement('div');
      Object.assign(actions.style, { marginTop: '8px', display: 'flex', gap: '8px' });
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.textContent = 'Copy Text Fallback';
      Object.assign(copyBtn.style, {
        background: '#FFFFFF',
        color: '#101828',
        border: '1px solid #D0D5DD',
        borderRadius: '6px',
        padding: '4px 10px',
        fontSize: '11px',
        fontWeight: '600',
        cursor: 'pointer',
      });
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(copyText);
          copyBtn.textContent = 'Copied!';
        } catch {
          copyBtn.textContent = 'Select manually';
        }
      });
      actions.appendChild(copyBtn);
      card.appendChild(actions);
    }

    document.body.appendChild(card);

    const delayMs =
      typeof autoCloseMs === 'number'
        ? autoCloseMs
        : tone === 'success' && !copyText
          ? 12000
          : 0;
    if (delayMs > 0) {
      let timer = null;
      const startTimer = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          if (card.isConnected) card.remove();
        }, delayMs);
      };
      const pauseTimer = () => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      };
      card.addEventListener('mouseenter', pauseTimer);
      card.addEventListener('mouseleave', startTimer);
      closeBtn.addEventListener('click', pauseTimer);
      startTimer();
    }
  }

  function isXiaohongshuPlatform(payload) {
    const host = window.location.hostname.toLowerCase();
    return (
      payload?.platform === 'xiaohongshu' ||
      host.includes('xiaohongshu.com') ||
      host.includes('rednote.com')
    );
  }

  function clickXiaohongshuTab(wantsVideo) {
    const targets = wantsVideo
      ? ['上传视频', 'Upload video', 'Video']
      : ['上传图文', '图文', 'Upload image', 'Image'];
    const candidates = document.querySelectorAll(
      '[role="tab"], .creator-tab, .tab, .header span, .header div, button, span, div'
    );
    for (const targetText of targets) {
      for (const el of candidates) {
        if (!isVisible(el)) continue;
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (text !== targetText) continue;
        if (el.children.length > 2) continue;
        try {
          el.click();
          return true;
        } catch {
          // try next match
        }
      }
    }
    return false;
  }

  function inputAcceptMatches(input, wantsVideo) {
    if (!input) return false;
    const accept = String(input.getAttribute('accept') || '').toLowerCase();
    if (!accept) return true;
    if (wantsVideo) {
      return accept.includes('video') || accept.includes('.mp4') || accept.includes('.mov');
    }
    return (
      accept.includes('image') ||
      accept.includes('.png') ||
      accept.includes('.jpg') ||
      accept.includes('.jpeg') ||
      accept.includes('.webp')
    );
  }

  async function findXiaohongshuFileInput(wantsVideo, mediaSelectors) {
    const orderedSelectors = wantsVideo
      ? [
          'input[type="file"][accept*="video"]',
          'input[type="file"][accept*="mp4"]',
          'input.upload-input[type="file"]',
          ...mediaSelectors,
          'input[type="file"]',
        ]
      : [
          'input[type="file"][accept*="image"]',
          'input[type="file"][accept*="png"]',
          'input[type="file"][accept*="jpg"]',
          'input.upload-input[type="file"]',
          ...mediaSelectors,
          'input[type="file"]',
        ];

    const findMatching = () => {
      for (const sel of orderedSelectors) {
        if (typeof sel !== 'string' || !sel.trim()) continue;
        try {
          for (const el of document.querySelectorAll(sel)) {
            if (inputAcceptMatches(el, wantsVideo)) return el;
          }
        } catch {
          // ignore
        }
      }
      return null;
    };

    let matched = findMatching();
    if (matched) return matched;

    // Switch tab to match the draft's media type (上传图文 vs 上传视频)
    const clicked = clickXiaohongshuTab(wantsVideo);
    if (clicked) {
      await sleep(700);
    }

    const start = Date.now();
    while (Date.now() - start < 6000) {
      matched = findMatching();
      if (matched) return matched;
      await sleep(300);
    }
    return queryFirst(orderedSelectors);
  }

  function isWechatMpPlatform(payload) {
    const host = window.location.hostname.toLowerCase();
    return payload?.platform === 'wechat_mp' || host === 'mp.weixin.qq.com';
  }

  function isWechatNonBodyField(el) {
    if (!el) return true;
    if (el.id === 'title' || el.id === 'author' || el.id === 'js_digest') return true;
    if (
      el.closest?.(
        '#title, #author, #js_digest, #title_wrp, #js_title_place, .title_editor, .title-editor__input, .appmsg_title, .js_title_main, .js_author_main, [class*="title-editor" i], [class*="title_editor" i], [class*="js_title" i], [class*="title_input" i], [class*="author_editor" i], [class*="digest" i]'
      )
    ) {
      return true;
    }
    const placeholder = String(
      el.getAttribute?.('placeholder') ||
        el.getAttribute?.('data-placeholder') ||
        el.getAttribute?.('aria-label') ||
        ''
    );
    if (/标题|作者|摘要|title|author|digest/i.test(placeholder)) return true;
    const parentText = (el.parentElement?.textContent || '').replace(/\s+/g, ' ').trim();
    if (parentText.length > 0 && parentText.length <= 50 && /请在这里输入标题|请输入标题|请输入作者|选填.*摘要/.test(parentText)) {
      return true;
    }
    return false;
  }

  function findWechatBodyEditor(selectors) {
    const candidates = [
      ...(Array.isArray(selectors) ? selectors : []),
      '#js_editor_area div.ProseMirror[contenteditable="true"]',
      '.js_editor_area div.ProseMirror[contenteditable="true"]',
      '.edui-editor div.ProseMirror[contenteditable="true"]',
      'div.edui-body-container[contenteditable="true"]',
      'div.rich_media_content[contenteditable="true"]',
      'div.ProseMirror[contenteditable="true"]',
      'div[role="textbox"][contenteditable="true"]',
      'div[contenteditable="true"]',
    ];
    for (const sel of candidates) {
      if (typeof sel !== 'string' || !sel.trim()) continue;
      for (const root of collectDeepRoots(document)) {
        try {
          for (const el of root.querySelectorAll(sel)) {
            if (!isVisible(el)) continue;
            if (isWechatNonBodyField(el)) continue;
            return resolveEditable(el);
          }
        } catch {
          // ignore invalid selector
        }
      }
    }
    return null;
  }

  async function waitForWechatBodyEditor(selectors, timeoutMs = 18000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const el = findWechatBodyEditor(selectors);
      if (el) return el;
      await sleep(350);
    }
    return null;
  }

  function escapeWechatHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function stripMarkdownToPlainText(raw) {
    const lines = String(raw || '').replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let inFence = false;
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (/^```/.test(trimmed)) {
        inFence = !inFence;
        continue;
      }
      if (inFence) {
        out.push(rawLine);
        continue;
      }
      if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
        out.push('');
        continue;
      }
      let line = rawLine
        .replace(/^\s{0,3}#{1,6}\s+/, '')
        .replace(/^\s*>\s?/, '')
        .replace(/^\s*[-*+]\s+/, '• ')
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1 ($2)')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/__([^_]+)__/g, '$1')
        .replace(/\*([^*\n]+)\*/g, '$1')
        .replace(/(?<![A-Za-z0-9])_([^_\n]+)_(?![A-Za-z0-9])/g, '$1')
        .replace(/~~([^~]+)~~/g, '$1')
        .replace(/`([^`]+)`/g, '$1');
      out.push(line.replace(/[ \t]+$/, ''));
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function renderWechatInlineHtml(raw) {
    let s = escapeWechatHtml(raw);
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, label, url) => {
      return `<a href="${url}" style="color:#576b95;text-decoration:none;">${label}</a>`;
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    s = s.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
    s = s.replace(/~~([^~]+)~~/g, '<s>$1</s>');
    s = s.replace(
      /`([^`]+)`/g,
      '<code style="background:#f3f4f6;padding:1px 4px;border-radius:3px;font-size:14px;">$1</code>'
    );
    return s;
  }

  function markdownToWechatHtml(raw) {
    const lines = String(raw || '').replace(/\r\n/g, '\n').split('\n');
    const blocks = [];
    let listType = null;
    let listItems = [];
    let paraLines = [];
    let inFence = false;
    let fenceLines = [];

    const flushPara = () => {
      if (paraLines.length === 0) return;
      const html = paraLines.map((l) => renderWechatInlineHtml(l)).join('<br/>');
      blocks.push(
        `<p style="margin:0 0 16px;line-height:1.8;font-size:15px;color:#1f2937;">${html}</p>`
      );
      paraLines = [];
    };
    const flushList = () => {
      if (!listType || listItems.length === 0) return;
      const tag = listType === 'ol' ? 'ol' : 'ul';
      const inner = listItems
        .map((it) => `<li style="margin:0 0 6px;line-height:1.75;color:#1f2937;">${renderWechatInlineHtml(it)}</li>`)
        .join('');
      blocks.push(`<${tag} style="margin:0 0 16px;padding-left:22px;font-size:15px;">${inner}</${tag}>`);
      listType = null;
      listItems = [];
    };

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (/^```/.test(trimmed)) {
        if (!inFence) {
          flushPara();
          flushList();
          inFence = true;
          fenceLines = [];
        } else {
          blocks.push(
            `<pre style="margin:0 0 16px;padding:12px;background:#f7f7f7;border-radius:6px;font-size:13px;line-height:1.6;white-space:pre-wrap;color:#1f2937;">${escapeWechatHtml(fenceLines.join('\n'))}</pre>`
          );
          inFence = false;
          fenceLines = [];
        }
        continue;
      }
      if (inFence) {
        fenceLines.push(rawLine);
        continue;
      }
      if (!trimmed) {
        flushPara();
        flushList();
        continue;
      }
      if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
        flushPara();
        flushList();
        blocks.push('<hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0;"/>');
        continue;
      }
      const hMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
      if (hMatch) {
        flushPara();
        flushList();
        const lvl = hMatch[1].length;
        const size = lvl <= 2 ? 18 : 16;
        const tag = lvl <= 2 ? 'h2' : 'h3';
        blocks.push(
          `<${tag} style="margin:24px 0 12px;font-size:${size}px;font-weight:700;line-height:1.45;color:#111827;">${renderWechatInlineHtml(hMatch[2])}</${tag}>`
        );
        continue;
      }
      const bqMatch = /^>\s?(.*)$/.exec(trimmed);
      if (bqMatch) {
        flushPara();
        flushList();
        blocks.push(
          `<blockquote style="margin:0 0 16px;padding:10px 14px;border-left:3px solid #d1d5db;background:#f9fafb;color:#4b5563;font-size:14px;line-height:1.75;">${renderWechatInlineHtml(bqMatch[1])}</blockquote>`
        );
        continue;
      }
      const ulMatch = /^\s*[-*+•]\s+(.+)$/.exec(rawLine);
      if (ulMatch) {
        flushPara();
        if (listType && listType !== 'ul') flushList();
        listType = 'ul';
        listItems.push(ulMatch[1]);
        continue;
      }
      const olMatch = /^\s*\d+[.)、]\s+(.+)$/.exec(rawLine);
      if (olMatch) {
        flushPara();
        if (listType && listType !== 'ol') flushList();
        listType = 'ol';
        listItems.push(olMatch[1]);
        continue;
      }
      flushList();
      paraLines.push(trimmed);
    }
    flushPara();
    flushList();
    if (inFence && fenceLines.length > 0) {
      blocks.push(
        `<pre style="margin:0 0 16px;padding:12px;background:#f7f7f7;border-radius:6px;font-size:13px;line-height:1.6;white-space:pre-wrap;color:#1f2937;">${escapeWechatHtml(fenceLines.join('\n'))}</pre>`
      );
    }
    return `<section style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;font-size:15px;color:#1f2937;">${blocks.join('')}</section>`;
  }

  async function fillWechatBody(el, rawText) {
    const cleanPlain = stripMarkdownToPlainText(rawText);
    const cleanHtml = markdownToWechatHtml(rawText);
    const getEditorText = () => (el.innerText || el.textContent || '').trim();
    const minExpected = Math.min(6, cleanPlain.trim().length);

    placeCaretInEditor(el);
    await sleep(200);

    // 1. Prefer rich HTML + clean plain text paste so WeChat's ProseMirror imports DOCX-style formatting
    try {
      const dt = new DataTransfer();
      dt.setData('text/html', cleanHtml);
      dt.setData('text/plain', cleanPlain);
      const pasteEvent = new ClipboardEvent('paste', {
        clipboardData: dt,
        bubbles: true,
        cancelable: true,
      });
      const notCancelled = el.dispatchEvent(pasteEvent);
      await sleep(400);
      const current = getEditorText();
      if (current.length >= minExpected || (!notCancelled && current.length > 0)) {
        return true;
      }
    } catch {
      // fall through to clean plain text
    }

    // 2. Fallback: insert clean plain text with NO raw Markdown markers
    return fillContentEditable(el, cleanPlain);
  }

  function isWechatExcludedTitleEl(el) {
    if (!el || el.closest?.('#postrouter-fill-banner')) return true;
    if (el.id === 'author' || el.id === 'js_digest') return true;
    if (
      el.closest?.(
        '#author, .js_author_main, #js_digest, .edui-body-container, .rich_media_content, [class*="author_editor" i], [class*="digest" i]'
      )
    ) {
      return true;
    }
    const ph = String(
      el.getAttribute?.('placeholder') ||
        el.getAttribute?.('data-placeholder') ||
        el.getAttribute?.('aria-label') ||
        el.getAttribute?.('name') ||
        ''
    );
    if (/作者|摘要|搜索|author|digest|search|subtitle|original/i.test(ph)) return true;
    return false;
  }

  function findWechatTitleInput(selectors) {
    const candidates = [
      ...(Array.isArray(selectors) ? selectors : []),
      '.title-editor__input .ProseMirror',
      '.title-editor__input [contenteditable="true"]',
      '.title-editor__input textarea',
      '.title-editor__input input',
      '[class*="title-editor" i] .ProseMirror',
      '[class*="title-editor" i] [contenteditable="true"]',
      '[class*="title-editor" i] textarea',
      '[class*="title-editor" i] input',
      '[class*="title_editor" i] .ProseMirror',
      '[class*="title_editor" i] [contenteditable="true"]',
      '#js_title_main .ProseMirror',
      '.js_title_main .ProseMirror',
      '#js_title_main [contenteditable="true"]',
      '.js_title_main [contenteditable="true"]',
      '#js_title_main textarea',
      '#js_title_main input',
      '.js_title_main textarea',
      '.js_title_main input',
      'textarea#title',
      'input#title',
      'div#title[contenteditable="true"]',
      '#title_wrp [contenteditable="true"]',
      '#title_wrp textarea',
      '#title_wrp input',
      '#js_title_place [contenteditable="true"]',
      '.title_editor [contenteditable="true"]',
      '.title_editor textarea',
      '.title_editor input',
      '.appmsg_title [contenteditable="true"]',
      '.appmsg_title textarea',
      '.appmsg_title input',
      '[class*="js_title" i] [contenteditable="true"]',
      '[class*="js_title" i] textarea',
      '[class*="js_title" i] input',
      'textarea[name="title"]',
      'input[name="title"]',
      '#title_input',
      'textarea[placeholder*="请在这里输入标题"]',
      'input[placeholder*="请在这里输入标题"]',
      '[data-placeholder*="请在这里输入标题"][contenteditable="true"]',
      'textarea[placeholder*="请输入标题"]',
      'input[placeholder*="请输入标题"]',
      '[data-placeholder*="请输入标题"][contenteditable="true"]',
      'textarea[placeholder*="标题"]',
      'input[placeholder*="标题"]',
      '[data-placeholder*="标题"][contenteditable="true"]',
      'div[aria-label*="标题"][contenteditable="true"]',
    ];
    const roots = collectDeepRoots(document);
    for (const sel of candidates) {
      if (typeof sel !== 'string' || !sel.trim()) continue;
      for (const root of roots) {
        let els = [];
        try {
          els = root.querySelectorAll(sel);
        } catch {
          continue;
        }
        for (const el of els) {
          if (isWechatExcludedTitleEl(el)) continue;
          if (isVisible(el) || (el.parentElement && isVisible(el.parentElement))) {
            return resolveEditable(el);
          }
        }
      }
    }

    // Heuristic fallback: locate editable whose own attributes OR small sibling placeholder says "请在这里输入标题"
    for (const root of roots) {
      let editables = [];
      try {
        editables = root.querySelectorAll(
          'textarea, input[type="text"], input:not([type]), [contenteditable="true"], [contenteditable=""]'
        );
      } catch {
        continue;
      }
      for (const el of editables) {
        if (isWechatExcludedTitleEl(el)) continue;
        if (!isVisible(el) && !(el.parentElement && isVisible(el.parentElement))) continue;
        const meta = [
          el.id,
          el.getAttribute?.('name'),
          el.getAttribute?.('placeholder'),
          el.getAttribute?.('data-placeholder'),
          el.getAttribute?.('aria-label'),
          typeof el.className === 'string' ? el.className : '',
        ]
          .filter(Boolean)
          .join(' ');
        if (/(?:请在这里输入标题|请输入标题|title[-_]?editor|js_title|\btitle\b)/i.test(meta)) {
          return resolveEditable(el);
        }
        const wrapper = el.parentElement?.parentElement || el.parentElement;
        const wText = (wrapper?.textContent || '').replace(/\s+/g, ' ').trim();
        if (wText.length > 0 && wText.length <= 60 && /(?:请在这里输入标题|请输入标题)/.test(wText)) {
          return resolveEditable(el);
        }
      }
    }
    return null;
  }

  async function waitForWechatTitleInput(selectors, timeoutMs = 10000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const el = findWechatTitleInput(selectors);
      if (el) return el;
      await sleep(300);
    }
    return null;
  }

  async function fillWechatTitle(el, rawTitle) {
    const clean = String(rawTitle || '').replace(/[\r\n]+/g, ' ').trim();
    if (!el || !clean) return false;
    const minLen = Math.min(2, clean.length);
    const getVal = () => {
      const raw =
        el.tagName === 'TEXTAREA' || el.tagName === 'INPUT'
          ? el.value || ''
          : el.innerText || el.textContent || '';
      const trimmed = String(raw).trim();
      if (/^(?:请在这里输入标题|请输入标题)$/.test(trimmed)) return '';
      return trimmed;
    };

    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      try {
        el.focus();
      } catch {
        // ignore
      }
      fillInputValue(el, clean);
      for (const evName of ['compositionend', 'keydown', 'keyup', 'change', 'blur']) {
        try {
          el.dispatchEvent(new Event(evName, { bubbles: true }));
        } catch {
          // ignore
        }
      }
      await sleep(150);
      return getVal().length >= minLen;
    }

    // ProseMirror / contenteditable title editor
    const doc = el.ownerDocument || document;
    try {
      placeCaretInEditor(el);
      await sleep(120);
      doc.execCommand('selectAll', false);
      doc.execCommand('delete', false);
      doc.execCommand('insertText', false, clean);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('keyup', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(200);
      if (getVal().length >= minLen) {
        el.dispatchEvent(new Event('blur', { bubbles: true }));
        return true;
      }
    } catch {
      // fallback below
    }

    try {
      const filled = await fillContentEditable(el, clean);
      await sleep(150);
      if (filled || getVal().length >= minLen) {
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('keyup', { bubbles: true }));
        el.dispatchEvent(new Event('blur', { bubbles: true }));
        return getVal().length >= minLen || filled;
      }
    } catch {
      // ignore
    }

    return getVal().length >= minLen;
  }

  function isWechatBodyFileInput(inp) {
    if (!inp) return true;
    return Boolean(
      inp.closest?.('.edui-body-container, .rich_media_content, .ProseMirror, #edui_fixedlayer, #postrouter-fill-banner')
    );
  }

  function findWechatCoverFileInput() {
    // Strictly ordered: in-page image dialog first -> dedicated cover area -> popover menu
    const coverSelectors = [
      '.js_imagedialog input[type="file"][accept*="image"]',
      '.js_imagedialog input.webuploader-element-invisible[type="file"]',
      '.js_imagedialog input[type="file"]',
      '.weui-desktop-dialog input[type="file"][accept*="image"]',
      '.weui-desktop-dialog input.webuploader-element-invisible[type="file"]',
      '.weui-desktop-dialog input[type="file"]',
      '.js_cover_dialog input[type="file"]',
      '#js_cover_area input[type="file"]',
      '.js_cover_area input[type="file"]',
      '.js_cover_btn_area input[type="file"]',
      '.appmsg_thumb_wrp input[type="file"]',
      '.js_cover_preview_new input[type="file"]',
      '.select-cover__btn input[type="file"]',
      '.cover_upload input[type="file"]',
      '[id*="cover" i] input[type="file"][accept*="image"]',
      '[id*="cover" i] input[type="file"]',
      '[class*="cover" i] input[type="file"][accept*="image"]',
      '[class*="cover" i] input[type="file"]',
      '[class*="thumb" i] input[type="file"][accept*="image"]',
      'input[type="file"][name*="cover" i]',
      '.weui-desktop-popover input[type="file"][accept*="image"]',
      '.weui-desktop-popover input[type="file"]',
    ];
    const roots = collectDeepRoots(document);
    for (const sel of coverSelectors) {
      for (const root of roots) {
        let inputs = [];
        try {
          inputs = root.querySelectorAll(sel);
        } catch {
          continue;
        }
        for (const inp of inputs) {
          if (inp && inp.type === 'file' && !isWechatBodyFileInput(inp)) return inp;
        }
      }
    }
    return null;
  }

  function hoverElement(el) {
    for (const type of ['pointerenter', 'mouseenter', 'mouseover']) {
      try {
        el.dispatchEvent(new MouseEvent(type, { bubbles: type === 'mouseover', cancelable: true }));
      } catch {
        // ignore
      }
    }
  }

  function triggerWechatCoverPicker() {
    const triggerSelectors = [
      '#js_cover_area .select-cover__btn',
      '.js_cover_area .select-cover__btn',
      '.js_cover_btn_area',
      '#js_cover_area .js_cover_btn_area',
      '.select-cover__btn',
      '.js_cover_area button',
      '#js_cover_area button',
      '.js_cover_area',
      '#js_cover_area',
      '.appmsg_thumb_wrp',
      '.js_cover_preview_new',
    ];
    const roots = collectDeepRoots(document);
    for (const sel of triggerSelectors) {
      for (const root of roots) {
        let els = [];
        try {
          els = root.querySelectorAll(sel);
        } catch {
          continue;
        }
        for (const el of els) {
          if (!isVisible(el) || el.closest?.('#postrouter-fill-banner')) continue;
          try {
            hoverElement(el);
            // Avoid clicking directly onto a native file input/label that opens the OS dialog
            if (el.tagName !== 'INPUT' && el.tagName !== 'LABEL') {
              singleClick(el);
            }
            return true;
          } catch {
            // continue
          }
        }
      }
    }
    // Text fallback: click "选择封面" / "拖拽或选择封面" / "更换封面"
    for (const root of roots) {
      let els = [];
      try {
        els = root.querySelectorAll('a, button, span, div[role="button"]');
      } catch {
        continue;
      }
      for (const el of els) {
        if (!isVisible(el) || el.closest?.('#postrouter-fill-banner')) continue;
        const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!/^(?:选择封面|拖拽或选择封面|上传封面|更换封面)$/.test(txt)) continue;
        try {
          hoverElement(el);
          singleClick(el);
          return true;
        } catch {
          // continue
        }
      }
    }
    return false;
  }

  function clickWechatCoverPopoverLibraryOption() {
    // Open the in-page HTML image library dialog ("从图片库选择") so <input type="file"> mounts safely
    // without popping the native OS file chooser.
    const roots = collectDeepRoots(document);
    const scopeSelectors = [
      '.weui-desktop-popover',
      '.js_cover_select_popover',
      '.select-cover__menu',
      '#js_cover_area',
      '.js_cover_area',
      'body',
    ];
    for (const scopeSel of scopeSelectors) {
      for (const root of roots) {
        let scopes = [];
        try {
          scopes = scopeSel === 'body' ? [root] : root.querySelectorAll(scopeSel);
        } catch {
          continue;
        }
        for (const scope of scopes) {
          if (scopeSel !== 'body' && !isVisible(scope)) continue;
          let items = [];
          try {
            items = scope.querySelectorAll('a, button, li, div[role="menuitem"], div[role="button"], span');
          } catch {
            continue;
          }
          for (const item of items) {
            if (!isVisible(item) || item.closest?.('#postrouter-fill-banner')) continue;
            // If this option already wraps a hidden file input, don't click it (let findWechatCoverFileInput grab it)
            if (item.querySelector?.('input[type="file"]')) continue;
            const txt = (item.textContent || '').replace(/\s+/g, ' ').trim();
            if (/^(?:从图片库选择|图片库|从素材库选择|上传图片)$/.test(txt)) {
              try {
                singleClick(item);
                return txt;
              } catch {
                // continue
              }
            }
          }
        }
      }
    }
    return null;
  }

  async function attachCoverImageForWechatMp(editorEl, composerRoot, mediaSelectors, fileObjects) {
    const imageFiles = fileObjects.filter((f) =>
      String(f.type || '').toLowerCase().startsWith('image/')
    );
    if (imageFiles.length === 0) {
      return {
        attached: 0,
        method: 'unavailable',
        detail: 'WeChat MP requires an image file for the cover image',
      };
    }

    const coverFile = imageFiles[0];
    let coverInput = findWechatCoverFileInput();
    let triggerAttempted = false;
    let popoverOptionClicked = null;

    // 1. Two-step WeChat MP cover flow:
    //    (a) Hover/click #js_cover_area / "选择封面"
    //    (b) If a popover menu opens with "从图片库选择", click it to mount the in-page image dialog's <input type="file">
    if (!coverInput) {
      triggerAttempted = triggerWechatCoverPicker();
      const start = Date.now();
      while (Date.now() - start < 4000 && !coverInput) {
        await sleep(300);
        coverInput = findWechatCoverFileInput();
        if (coverInput) break;
        if (!popoverOptionClicked) {
          popoverOptionClicked = clickWechatCoverPopoverLibraryOption();
        }
      }
    }

    if (coverInput) {
      try {
        setFileInputFiles(coverInput, [coverFile], ['input', 'change']);
        await sleep(400);
        return {
          attached: 1,
          method: 'wechat_cover_input',
          singleFallback: imageFiles.length > 1,
          totalRequested: fileObjects.length,
          mainFileName: coverFile.name,
        };
      } catch {
        // fall through to diagnostic
      }
    }

    // Never fall back to the body image uploader on WeChat MP because it injects into the article body
    // and can wipe formatted text. Surface a clear diagnostic instead.
    let totalInputs = 0;
    for (const root of collectDeepRoots(document)) {
      try {
        totalInputs += root.querySelectorAll('input[type="file"]').length;
      } catch {
        // ignore
      }
    }
    return {
      attached: 0,
      method: 'unavailable',
      detail: `Could not locate WeChat MP cover uploader (trigger=${triggerAttempted ? 'ok' : 'missing'}, menu=${popoverOptionClicked || 'none'}, fileInputs=${totalInputs}). Click "选择封面" and select your image manually.`,
    };
  }

  function isFacebookPlatform(payload) {
    const host = window.location.hostname.toLowerCase();
    return payload?.platform === 'facebook' || host === 'www.facebook.com' || host === 'facebook.com';
  }

  function findFacebookBodyEditor(serverSelectors) {
    const candidates = [
      ...(Array.isArray(serverSelectors) ? serverSelectors : []),
      'div[role="dialog"] div[data-lexical-editor="true"][contenteditable="true"]',
      'div[role="dialog"] div[data-lexical-editor="true"]',
      'div[role="dialog"] div[contenteditable="true"][role="textbox"]',
      'div[role="dialog"] [aria-label*="What\'s on your mind"][contenteditable="true"]',
      'div[role="dialog"] [aria-label*="Write something"][contenteditable="true"]',
      'div[role="dialog"] [aria-label*="分享你的新鲜事"][contenteditable="true"]',
      'div[role="dialog"] [aria-label*="写点什么"][contenteditable="true"]',
      'div[role="dialog"] [aria-label*="你在想什么"][contenteditable="true"]',
      'div[role="dialog"] [contenteditable="true"]',
      '[aria-modal="true"] div[data-lexical-editor="true"][contenteditable="true"]',
      '[aria-modal="true"] div[role="textbox"][contenteditable="true"]',
    ];
    for (const sel of candidates) {
      if (typeof sel !== 'string' || !sel.trim()) continue;
      if (!/role=["']dialog["']|aria-modal=["']true["']/i.test(sel)) continue;
      try {
        for (const el of document.querySelectorAll(sel)) {
          if (!isVisible(el)) continue;
          return resolveEditable(el);
        }
      } catch {
        // ignore invalid selector
      }
    }
    return null;
  }

  async function waitForFacebookBodyEditor(serverSelectors, timeoutMs = 12000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const el = findFacebookBodyEditor(serverSelectors);
      if (el) return el;
      await sleep(300);
    }
    return null;
  }

  function clickFacebookComposerTrigger(triggerSelectors) {
    // 1. Try declarative selectors first
    const selectorMatch = queryFirst([
      ...(Array.isArray(triggerSelectors) ? triggerSelectors : []),
      'div[role="button"][aria-label*="Create a post"]',
      'div[role="button"][aria-label*="Create post"]',
      'div[role="button"][aria-label*="What\'s on your mind"]',
      'div[aria-label*="创建帖子"]',
      'div[aria-label*="分享你的新鲜事"]',
    ]);
    if (selectorMatch && isVisible(selectorMatch)) {
      try {
        selectorMatch.click();
        return true;
      } catch {
        // fall through to text match
      }
    }

    // 2. Match Facebook's home-feed inline trigger button by visible EN/ZH text
    //    (Facebook often omits aria-label on the "What's on your mind, Name?" pill)
    const pattern = /what['’]?s on your mind|write something|create a post|create post|分享你的新鲜事|你在想什么|写点什么|创建帖子/i;
    const scope = document.querySelector('[role="main"]') || document;
    const nodes = scope.querySelectorAll('div[role="button"], button, span');
    for (const el of nodes) {
      if (!isVisible(el)) continue;
      if (el.closest('article')) continue;
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text || text.length > 80) continue;
      if (!pattern.test(text)) continue;
      const target = el.closest('div[role="button"], button') || el;
      if (!isVisible(target)) continue;
      try {
        target.click();
        return true;
      } catch {
        // try next match
      }
    }
    return false;
  }

  function isBilibiliPlatform(payload) {
    const host = window.location.hostname.toLowerCase();
    return payload?.platform === 'bilibili' || host === 'member.bilibili.com' || host.endsWith('.bilibili.com');
  }

  function isBilibiliNonBodyField(el) {
    if (!el) return true;
    const placeholder = String(el.getAttribute('placeholder') || el.getAttribute('data-placeholder') || '');
    if (placeholder.includes('标题')) return true;
    if (el.closest('.title-container, .video-title, .article-title')) return true;
    return false;
  }

  function findBilibiliBodyEditor(serverSelectors) {
    const candidates = [
      ...(Array.isArray(serverSelectors) ? serverSelectors : []),
      'div.ql-editor[contenteditable="true"]',
      'div.ProseMirror[contenteditable="true"]',
      'div[role="textbox"][contenteditable="true"]',
      'textarea[placeholder*="简介"]',
      'body.view[contenteditable="true"]',
      'body[contenteditable="true"]',
      'div[contenteditable="true"]',
    ];
    const match = queryDeepFirst(candidates, document, (el) => {
      if (!isVisible(el)) return false;
      if (isBilibiliNonBodyField(el)) return false;
      return true;
    });
    return resolveEditable(match);
  }

  async function waitForBilibiliBodyEditor(serverSelectors, timeoutMs = 15000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const el = findBilibiliBodyEditor(serverSelectors);
      if (el) return el;
      await sleep(350);
    }
    return null;
  }

  async function findBilibiliFileInput(wantsVideo, mediaSelectors, mediaButtonSelectors) {
    const orderedSelectors = wantsVideo
      ? [
          'input[type="file"][accept*="video"]',
          'input[type="file"][accept*="mp4"]',
          ...(Array.isArray(mediaSelectors) ? mediaSelectors : []),
          'input[type="file"]',
        ]
      : [
          'input[type="file"][accept*="image"]',
          ...(Array.isArray(mediaSelectors) ? mediaSelectors : []),
          'input[type="file"]',
        ];

    const matchesDesired = (input) => {
      const accept = String(input.getAttribute('accept') || '').toLowerCase();
      if (!accept) return true;
      return wantsVideo
        ? accept.includes('video') || accept.includes('mp4') || accept.includes('mov')
        : accept.includes('image') || accept.includes('png') || accept.includes('jpg') || accept.includes('jpeg');
    };

    let input = queryDeepFirst(orderedSelectors, document, matchesDesired);
    if (input) return input;

    if (!wantsVideo) {
      const imgBtn = queryDeepFirst([
        ...(Array.isArray(mediaButtonSelectors) ? mediaButtonSelectors : []),
        'button.ql-image',
        '[title*="图片"]',
        '[aria-label*="图片"]',
        '[data-tooltip*="图片"]',
      ]);
      if (imgBtn && isVisible(imgBtn)) {
        try {
          imgBtn.click();
          input = await waitForDeepSelector(orderedSelectors, 4000, document, matchesDesired);
          if (input) return input;
        } catch {
          // ignore
        }
      }
    }

    return waitForDeepSelector(orderedSelectors, 3000, document, matchesDesired);
  }

  function isInstagramPlatform(payload) {
    const host = window.location.hostname.toLowerCase();
    return payload?.platform === 'instagram' || host === 'www.instagram.com' || host === 'instagram.com';
  }

  function findInstagramBodyEditor(serverSelectors) {
    const candidates = [
      ...(Array.isArray(serverSelectors) ? serverSelectors : []),
      'div[role="dialog"] div[aria-label="Write a caption..."][contenteditable="true"]',
      'div[role="dialog"] div[aria-label*="Write a caption"][contenteditable="true"]',
      'div[role="dialog"] div[aria-label*="添加说明"][contenteditable="true"]',
      'div[role="dialog"] div[aria-label*="说明"][contenteditable="true"]',
      'div[role="dialog"] div[data-lexical-editor="true"][contenteditable="true"]',
      'div[role="dialog"] div[role="textbox"][contenteditable="true"]',
      'div[role="dialog"] div[contenteditable="true"]',
      'div[role="dialog"] textarea[aria-label*="caption"]',
      '[aria-modal="true"] div[role="textbox"][contenteditable="true"]',
    ];
    for (const sel of candidates) {
      if (typeof sel !== 'string' || !sel.trim()) continue;
      if (!/role=["']dialog["']|aria-modal=["']true["']|caption|说明/i.test(sel)) continue;
      try {
        for (const el of document.querySelectorAll(sel)) {
          if (!isVisible(el)) continue;
          return resolveEditable(el);
        }
      } catch {
        // ignore invalid selector
      }
    }
    return null;
  }

  function dismissInstagramBlockerDialog() {
    const blockerPattern = /turn on notifications|save your login info|打开通知|保存你的登录信息|開啟通知|儲存你的登入資訊/i;
    const notNowPattern = /^(not now|以后再说|暂不|暂不保存|稍後再說|暫不)$/i;
    for (const dialog of document.querySelectorAll(DIALOG_ROOT_SELECTOR)) {
      if (!isClickableVisible(dialog) || dialog.closest('#postrouter-fill-banner')) continue;
      if (dialog.querySelector('input[type="file"], div[contenteditable="true"]')) continue;
      const dialogText = (dialog.textContent || '').replace(/\s+/g, ' ').trim();
      if (!blockerPattern.test(dialogText)) continue;
      for (const btn of dialog.querySelectorAll('button, div[role="button"], [role="button"]')) {
        if (!isClickableVisible(btn)) continue;
        const label = (btn.textContent || '').replace(/\s+/g, ' ').trim();
        if (!notNowPattern.test(label)) continue;
        try {
          singleClick(btn);
          return true;
        } catch {
          // try next
        }
      }
    }
    return false;
  }

  function isInstagramElementOnScreen(el) {
    if (!el) return false;
    if (isClickableVisible(el)) return true;
    // Some sidebar wrappers use display: contents or zero-size shells around a visible SVG/span
    const inner = el.querySelector?.('svg, span');
    return inner ? isClickableVisible(inner) : false;
  }

  function collectInstagramCreateTriggers(triggerSelectors, options = {}) {
    const { relaxed = false } = options;
    const selectorCandidates = [
      ...(Array.isArray(triggerSelectors) ? triggerSelectors : []),
      'svg[aria-label="New post" i]',
      'svg[aria-label="Create" i]',
      'svg[aria-label="Create post" i]',
      'svg[aria-label="Create new post" i]',
      'svg[aria-label="New story or post" i]',
      '[aria-label="New post" i]',
      '[aria-label="Create" i]',
      '[aria-label="Create post" i]',
      '[aria-label="Create new post" i]',
      'svg[aria-label*="new post" i]',
      'svg[aria-label*="create" i]',
      'svg[aria-label*="创建"]',
      'svg[aria-label*="新建"]',
      'svg[aria-label*="新貼文"]',
      'svg[aria-label*="建立"]',
      'svg[aria-label*="新規投稿"]',
      'svg[aria-label*="만들기"]',
      'svg[aria-label*="crear" i]',
      'svg[aria-label*="créer" i]',
      'svg[aria-label*="erstellen" i]',
      '[aria-label*="新建帖子"]',
      '[aria-label*="创建"]',
      '[aria-label*="新貼文"]',
      'a[href*="/create/"]',
      'a[href*="create"]',
    ];
    const seen = new Set();
    const candidates = [];
    const checkVisible = relaxed ? isVisible : isInstagramElementOnScreen;
    const roots = collectDeepRoots(document);

    const isBlockedAncestor = (node) => {
      if (!node) return true;
      if (node.closest('#postrouter-fill-banner') || node.closest('footer') || node.closest('article')) {
        return true;
      }
      if (!relaxed && (node.closest(DIALOG_ROOT_SELECTOR) || node.closest('form'))) {
        return true;
      }
      return false;
    };

    const addClickable = (node, scoreBoost = 0) => {
      if (!node || !checkVisible(node) || isBlockedAncestor(node)) return;
      const clickable =
        node.closest('a, div[role="button"], div[role="link"], div[role="menuitem"], button, [tabindex="0"]') ||
        node;
      if (!checkVisible(clickable) || seen.has(clickable) || isBlockedAncestor(clickable)) return;
      const rect = clickable.getBoundingClientRect ? clickable.getBoundingClientRect() : null;
      const inLeftSidebar = rect && rect.left >= 0 && rect.left < 320 ? 10 : 0;
      seen.add(clickable);
      candidates.push({ el: clickable, score: scoreBoost + inLeftSidebar, left: rect ? rect.left : 9999 });
    };

    for (const root of roots) {
      for (const sel of selectorCandidates) {
        if (typeof sel !== 'string' || !sel.trim()) continue;
        const isStrong = /new post|create|新建|创建|新貼文|建立|新規投稿|만들기|crear|créer|erstellen/i.test(sel);
        try {
          for (const node of root.querySelectorAll(sel)) {
            addClickable(node, isStrong ? 20 : 10);
          }
        } catch {
          // ignore invalid selector (e.g. case-insensitive flag edge cases)
        }
      }
    }

    const exactPattern =
      /^(create|new post|create post|create new post|add|plus|创建|新建|新建帖子|发帖|建立|新貼文|建立貼文|作成|新規投稿|만들기|새 게시물|crear|créer|erstellen)$/i;
    const loosePattern = /(new post|create post|create new|新建帖子|新貼文|新規投稿)/i;

    for (const root of roots) {
      for (const titleNode of root.querySelectorAll('svg title')) {
        const text = (titleNode.textContent || '').replace(/\s+/g, ' ').trim();
        if (!exactPattern.test(text) && !loosePattern.test(text)) continue;
        const svg = titleNode.closest('svg');
        if (svg) addClickable(svg, 18);
      }

      for (const el of root.querySelectorAll(
        'a, div[role="button"], div[role="link"], div[role="menuitem"], button, span'
      )) {
        if (!checkVisible(el)) continue;
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!text || text.length > 40) continue;
        if (exactPattern.test(text) || (relaxed && loosePattern.test(text))) {
          addClickable(el, exactPattern.test(text) ? 14 : 8);
        }
      }
    }

    candidates.sort((a, b) => b.score - a.score || a.left - b.left);
    return candidates.map((c) => c.el);
  }

  function collectInstagramDomDiag() {
    const svgLabels = [];
    const seenSvg = new Set();
    for (const svg of document.querySelectorAll('svg[aria-label], svg title')) {
      const label =
        svg.tagName.toLowerCase() === 'title'
          ? (svg.textContent || '').replace(/\s+/g, ' ').trim()
          : (svg.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
      if (!label || seenSvg.has(label) || svgLabels.length >= 16) continue;
      if (svg.closest('#postrouter-fill-banner') || svg.closest('article')) continue;
      seenSvg.add(label);
      svgLabels.push(label);
    }

    const navTexts = [];
    const seenNav = new Set();
    for (const el of document.querySelectorAll('a, div[role="link"], div[role="button"], button')) {
      if (el.closest('#postrouter-fill-banner') || el.closest('footer') || el.closest('article')) continue;
      const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
      if (!rect || rect.width < 12 || rect.height < 12 || rect.left > 360) continue;
      const txt = (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt || txt.length > 24 || seenNav.has(txt) || navTexts.length >= 12) continue;
      seenNav.add(txt);
      navTexts.push(txt);
    }

    let rawMatches = 0;
    try {
      rawMatches = document.querySelectorAll(
        '[aria-label*="new" i], [aria-label*="create" i], [aria-label*="post" i], a[href*="create" i], svg[aria-label*="创建"], svg[aria-label*="新建"]'
      ).length;
    } catch {
      rawMatches = -1;
    }

    const vw = window.innerWidth || 0;
    const vh = window.innerHeight || 0;
    const hasLogin = Boolean(
      document.querySelector('input[name="username"], input[name="password"]')
    );
    return `vw=${vw}x${vh}, login=${hasLogin}, raw=${rawMatches}, svgs=[${svgLabels.join('|')}], leftNav=[${navTexts.join('|')}]`;
  }

  function clickInstagramSidebarCreate(triggerSelectors, attemptIndex = 0) {
    let targets = collectInstagramCreateTriggers(triggerSelectors, { relaxed: false });
    if (targets.length === 0) {
      targets = collectInstagramCreateTriggers(triggerSelectors, { relaxed: true });
    }
    if (targets.length === 0) return false;
    const picked = targets[attemptIndex % targets.length];
    try {
      singleClick(picked);
      return true;
    } catch {
      return false;
    }
  }

  function clickInstagramSubmenuPost() {
    const pattern = /^(post|create post|帖子|图文|发布帖子|貼文|投稿|게시물)$/i;
    // Meta Comet renders dropdown submenus (Post / Live video / Ad / AI) in portals
    // that often carry role="dialog" or role="menu". Only exclude actual upload/caption dialogs,
    // feed articles, forms (comment "Post" buttons), tablists, footers, and our own status banner.
    const isExcluded = (el) => {
      if (
        !el ||
        el.closest('#postrouter-fill-banner') ||
        el.closest('footer') ||
        el.closest('article') ||
        el.closest('form') ||
        el.closest('[role="tablist"]')
      ) {
        return true;
      }
      const dlg = el.closest(DIALOG_ROOT_SELECTOR);
      if (dlg && dlg.querySelector('input[type="file"], div[contenteditable="true"]')) {
        return true;
      }
      return false;
    };

    for (const sel of [
      'svg[aria-label="Post"]',
      '[aria-label="Post"]',
      'svg[aria-label="帖子"]',
      '[aria-label="帖子"]',
      'svg[aria-label="貼文"]',
      '[aria-label="貼文"]',
      'svg[aria-label="投稿"]',
      '[aria-label="投稿"]',
    ]) {
      try {
        for (const node of document.querySelectorAll(sel)) {
          if (!isInstagramElementOnScreen(node) || isExcluded(node)) continue;
          const clickable =
            node.closest('a, div[role="button"], div[role="link"], div[role="menuitem"], button, [tabindex="0"]') ||
            node;
          if (!isInstagramElementOnScreen(clickable) || isExcluded(clickable)) continue;
          singleClick(clickable);
          return true;
        }
      } catch {
        // ignore
      }
    }

    for (const el of document.querySelectorAll(
      'a, div[role="button"], div[role="link"], div[role="menuitem"], button, span, div[tabindex="0"]'
    )) {
      if (!isInstagramElementOnScreen(el) || isExcluded(el)) continue;
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!pattern.test(text)) continue;
      const clickable =
        el.closest('a, div[role="button"], div[role="link"], div[role="menuitem"], button, [tabindex="0"]') ||
        el;
      if (!isInstagramElementOnScreen(clickable) || isExcluded(clickable)) continue;
      try {
        singleClick(clickable);
        return true;
      } catch {
        // ignore
      }
    }
    return false;
  }

  function findInstagramFileInput(mediaSelectors, dialogOnly = true) {
    const dialogCandidates = [
      'div[role="dialog"] input[type="file"][accept*="image"]',
      'div[role="dialog"] input[type="file"][accept*="video"]',
      'div[role="dialog"] input[type="file"]',
      '[aria-modal="true"] input[type="file"][accept*="image"]',
      '[aria-modal="true"] input[type="file"]',
    ];
    for (const sel of dialogCandidates) {
      try {
        for (const el of document.querySelectorAll(sel)) {
          const dialog = el.closest(DIALOG_ROOT_SELECTOR);
          if (dialog && !isVisible(dialog)) continue;
          return el;
        }
      } catch {
        // ignore
      }
    }
    if (dialogOnly) return null;

    // Fingerprint Instagram's unique Create-post file input (heic/quicktime or combined image+video)
    for (const el of document.querySelectorAll('input[type="file"]')) {
      const accept = String(el.getAttribute('accept') || '').toLowerCase();
      if (accept.includes('heic') || accept.includes('quicktime') || (accept.includes('image') && accept.includes('video'))) {
        return el;
      }
    }

    const fallbackCandidates = [
      ...(Array.isArray(mediaSelectors) ? mediaSelectors : []),
      'input[type="file"][accept*="image"]',
      'input[type="file"]',
    ];
    for (const sel of fallbackCandidates) {
      if (typeof sel !== 'string' || !sel.trim()) continue;
      try {
        for (const el of document.querySelectorAll(sel)) {
          const form = el.closest('form');
          if (form && isVisible(form)) return el;
        }
      } catch {
        // ignore
      }
    }
    return null;
  }

  function clickInstagramNextButton() {
    const nextPattern = /^(next|下一步|继续|繼續)$/i;
    const dialogs = document.querySelectorAll(DIALOG_ROOT_SELECTOR);
    for (const dialog of dialogs) {
      if (!isClickableVisible(dialog) || dialog.closest('#postrouter-fill-banner')) continue;
      for (const btn of dialog.querySelectorAll('div[role="button"], button, a[role="button"], div[tabindex="0"], [role="button"]')) {
        if (!isClickableVisible(btn)) continue;
        if (btn.disabled || btn.getAttribute('aria-disabled') === 'true') continue;
        const text = (btn.textContent || '').replace(/\s+/g, ' ').trim();
        if (!nextPattern.test(text)) continue;
        try {
          singleClick(btn);
          return true;
        } catch {
          // try next
        }
      }
    }
    // Handle Instagram's occasional "Video posts are now shared as reels" -> OK interstitial
    const okPattern = /^(ok|确定|知道了|確定)$/i;
    for (const dialog of dialogs) {
      if (!isClickableVisible(dialog) || dialog.closest('#postrouter-fill-banner')) continue;
      const dialogText = (dialog.textContent || '').toLowerCase();
      if (!dialogText.includes('reel') && !dialogText.includes('video')) continue;
      for (const btn of dialog.querySelectorAll('div[role="button"], button')) {
        if (!isClickableVisible(btn)) continue;
        const text = (btn.textContent || '').replace(/\s+/g, ' ').trim();
        if (!okPattern.test(text)) continue;
        try {
          singleClick(btn);
          return true;
        } catch {
          // try next
        }
      }
    }
    return false;
  }

  function isDouyinPlatform(payload) {
    const host = window.location.hostname.toLowerCase();
    return payload?.platform === 'douyin' || host === 'creator.douyin.com' || host.endsWith('.douyin.com');
  }

  function isDouyinNonBodyField(el) {
    if (!el) return true;
    if (el.closest('#postrouter-fill-banner, nav, header, .semi-navigation')) return true;
    const placeholder = String(
      el.getAttribute('placeholder') ||
        el.getAttribute('data-placeholder') ||
        el.getAttribute('aria-placeholder') ||
        el.getAttribute('aria-label') ||
        ''
    );
    if (/标题|搜索/.test(placeholder)) return true;
    if (el.closest('[class*="title"], [class*="search"]')) return true;
    return false;
  }

  function findDouyinBodyEditor(serverSelectors) {
    const candidates = [
      ...(Array.isArray(serverSelectors) ? serverSelectors : []),
      'div.zone-container[contenteditable="true"]',
      'div[data-slate-editor="true"][contenteditable="true"]',
      'div.editor-kit-container [contenteditable="true"]',
      'div[aria-placeholder*="作品简介"][contenteditable="true"]',
      'div[data-placeholder*="作品简介"][contenteditable="true"]',
      'div[aria-placeholder*="添加作品描述"][contenteditable="true"]',
      'div[data-placeholder*="添加作品描述"][contenteditable="true"]',
      'div[role="textbox"][contenteditable="true"]',
      'textarea[placeholder*="作品简介"]',
      'textarea[placeholder*="添加描述"]',
      'div[contenteditable="true"]',
    ];
    const match = queryDeepFirst(candidates, document, (el) => {
      if (!isVisible(el)) return false;
      if (isDouyinNonBodyField(el)) return false;
      return true;
    });
    return resolveEditable(match);
  }

  async function waitForDouyinBodyEditor(serverSelectors, timeoutMs = 20000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const el = findDouyinBodyEditor(serverSelectors);
      if (el) return el;
      await sleep(350);
    }
    return null;
  }

  function clickDouyinTab(wantsVideo) {
    const targets = wantsVideo
      ? ['发布视频', '上传视频', '视频', 'Publish video', 'Video']
      : ['发布图文', '上传图文', '图文', 'Publish image', 'Image'];
    const roots = collectDeepRoots(document);
    for (const targetText of targets) {
      for (const root of roots) {
        const candidates = root.querySelectorAll(
          '[role="tab"], .semi-tabs-tab, .tab, button, span, div'
        );
        for (const el of candidates) {
          if (!isVisible(el)) continue;
          const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
          if (
            text !== targetText &&
            !(text.startsWith(targetText) && text.length <= targetText.length + 6)
          ) {
            continue;
          }
          if (el.children.length > 2) continue;
          const clickable = el.closest('[role="tab"], .semi-tabs-tab, button') || el;
          try {
            clickable.click();
            return true;
          } catch {
            // try next match
          }
        }
      }
    }
    return false;
  }

  async function findDouyinFileInput(wantsVideo, mediaSelectors) {
    const orderedSelectors = wantsVideo
      ? [
          'input[type="file"][accept*="video"]',
          'input[type="file"][accept*="mp4"]',
          'input.upload-btn[type="file"]',
          ...(Array.isArray(mediaSelectors) ? mediaSelectors : []),
          'input[type="file"]',
        ]
      : [
          'input[type="file"][accept*="image"]',
          'input[type="file"][accept*="png"]',
          'input[type="file"][accept*="jpg"]',
          'input.upload-btn[type="file"]',
          ...(Array.isArray(mediaSelectors) ? mediaSelectors : []),
          'input[type="file"]',
        ];

    const findMatching = () =>
      queryDeepFirst(orderedSelectors, document, (el) => inputAcceptMatches(el, wantsVideo));

    // For image drafts on /creator-micro/content/upload, Douyin defaults to 发布视频,
    // so proactively switch to 发布图文 before looking for an image input.
    if (!wantsVideo) {
      const switched = clickDouyinTab(false);
      if (switched) {
        await sleep(700);
      }
    }

    let matched = findMatching();
    if (matched) return matched;

    clickDouyinTab(wantsVideo);
    await sleep(700);

    const start = Date.now();
    while (Date.now() - start < 7000) {
      matched = findMatching();
      if (matched) return matched;
      await sleep(350);
    }
    return queryDeepFirst(orderedSelectors, document);
  }

  function isDouyinLoginScreen() {
    if (queryDeepFirst(['input[type="file"]'], document)) return false;
    const path = window.location.pathname || '/';
    if (path === '/' || path.includes('login')) return true;
    if (
      queryDeepFirst(
        ['input[placeholder*="手机号"]', 'input[placeholder*="验证码"]', 'input[type="password"]'],
        document
      )
    ) {
      return true;
    }
    const loginTextPattern = /^(扫码登录|手机号登录|立即登录|请先登录|登录抖音)$/;
    for (const root of collectDeepRoots(document)) {
      for (const el of root.querySelectorAll('button, div, span, h1, h2')) {
        if (!isVisible(el)) continue;
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (loginTextPattern.test(text)) return true;
      }
    }
    return false;
  }

  function isRedditPlatform(payload) {
    const host = window.location.hostname.toLowerCase();
    return payload?.platform === 'reddit' || host === 'www.reddit.com' || host === 'old.reddit.com' || host === 'reddit.com';
  }

  function findRedditTitleInput(serverTitleSelectors) {
    const candidates = [
      'faceplate-textarea-input[name="title"]',
      'shreddit-composer faceplate-textarea-input[name="title"]',
      '[slot="title"] faceplate-textarea-input',
      'textarea[name="title"]',
      'input[name="title"]',
      ...(Array.isArray(serverTitleSelectors) ? serverTitleSelectors : []),
      'textarea#innerTextArea',
      'textarea[placeholder*="Title"]',
      'textarea[placeholder*="title"]',
      'input[placeholder*="Title"]',
      'textarea[aria-label*="Title"]',
      'textarea[aria-label*="title"]',
      'textarea[placeholder*="标题"]',
    ];

    const isUsableTitle = (el) => {
      if (!el) return false;
      const resolved = resolveEditable(el);
      if (!resolved) return false;
      if (resolved.type === 'hidden' || resolved.type === 'file' || resolved.type === 'search') return false;
      const hint = String(
        resolved.getAttribute?.('placeholder') ||
          resolved.getAttribute?.('aria-label') ||
          resolved.getAttribute?.('name') ||
          ''
      ).toLowerCase();
      if (hint.includes('search') || hint.includes('community') || hint.includes('subreddit')) return false;
      if (resolved.id === 'innerTextArea') {
        const rootNode = typeof resolved.getRootNode === 'function' ? resolved.getRootNode() : null;
        const host = rootNode && rootNode.host ? rootNode.host : null;
        const hostName = host?.getAttribute?.('name') || '';
        const hostPlaceholder = String(host?.getAttribute?.('placeholder') || '').toLowerCase();
        if (hostName && hostName !== 'title' && !hostPlaceholder.includes('title')) return false;
      }
      return isVisible(el) || isVisible(resolved);
    };

    const match = queryDeepFirst(candidates, document, isUsableTitle);
    return resolveEditable(match);
  }

  async function waitForRedditTitleInput(serverTitleSelectors, timeoutMs = 6000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const el = findRedditTitleInput(serverTitleSelectors);
      if (el) return el;
      await sleep(300);
    }
    return null;
  }

  function isTikTokPlatform(payload) {
    const host = window.location.hostname.toLowerCase();
    return payload?.platform === 'tiktok' || host === 'www.tiktok.com' || host === 'tiktok.com' || host.endsWith('.tiktok.com');
  }

  function isTikTokNonBodyField(el) {
    if (!el) return true;
    if (el.closest('#postrouter-fill-banner, nav, header')) return true;
    if (el.tagName === 'INPUT') return true;
    const hint = String(
      el.getAttribute('placeholder') ||
        el.getAttribute('data-placeholder') ||
        el.getAttribute('aria-label') ||
        ''
    ).toLowerCase();
    if (hint.includes('search') || hint.includes('搜索') || hint.includes('cover')) return true;
    if (el.closest('[class*="search"], [data-e2e*="search"]')) return true;
    return false;
  }

  function findTikTokBodyEditor(serverSelectors) {
    const candidates = [
      ...(Array.isArray(serverSelectors) ? serverSelectors : []),
      'div.public-DraftEditor-content[contenteditable="true"]',
      'div[data-contents="true"][contenteditable="true"]',
      'div.notranslate[contenteditable="true"]',
      'div[contenteditable="true"][role="combobox"]',
      'div[contenteditable="true"][aria-label*="Caption"]',
      'div[contenteditable="true"][aria-label*="caption"]',
      'div[contenteditable="true"]',
    ];
    const match = queryDeepFirst(candidates, document, (el) => {
      if (!isVisible(el)) return false;
      if (isTikTokNonBodyField(el)) return false;
      return true;
    });
    return resolveEditable(match);
  }

  async function waitForTikTokBodyEditor(serverSelectors, timeoutMs = 25000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const el = findTikTokBodyEditor(serverSelectors);
      if (el) return el;
      await sleep(350);
    }
    return null;
  }

  function clickTikTokTab(wantsVideo) {
    const targets = wantsVideo
      ? ['videos', 'video', 'upload video', '视频', '上传视频']
      : ['photos', 'photo', 'images', 'image', 'photo post', '图片', '图文', '上传图文', '照片'];
    const roots = collectDeepRoots(document);
    for (const root of roots) {
      for (const el of root.querySelectorAll('[role="tab"], button, a, div[role="button"], span, div')) {
        if (!isVisible(el)) continue;
        if (el.closest('#postrouter-fill-banner, header')) continue;
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
        if (!targets.includes(text)) continue;
        if (el.children.length > 2) continue;
        const clickable = el.closest('[role="tab"], button, a, div[role="button"]') || el;
        try {
          singleClick(clickable);
          return true;
        } catch {
          // try next match
        }
      }
    }
    return false;
  }

  function listTikTokFileAccepts() {
    const accepts = [];
    for (const root of collectDeepRoots(document)) {
      for (const el of root.querySelectorAll('input[type="file"]')) {
        const a = String(el.getAttribute('accept') || '').trim();
        accepts.push(a || '(any)');
      }
    }
    return accepts;
  }

  async function findTikTokFileInput(wantsVideo, mediaSelectors) {
    const orderedSelectors = wantsVideo
      ? [
          'input[type="file"][accept*="video"]',
          'input[type="file"][accept*="mp4"]',
          ...(Array.isArray(mediaSelectors) ? mediaSelectors : []),
          'input[type="file"]',
        ]
      : [
          'input[type="file"][accept*="image"]',
          'input[type="file"][accept*="png"]',
          'input[type="file"][accept*="jpg"]',
          ...(Array.isArray(mediaSelectors) ? mediaSelectors : []),
          'input[type="file"]',
        ];

    const findMatching = () =>
      queryDeepFirst(orderedSelectors, document, (el) => inputAcceptMatches(el, wantsVideo));

    let matched = findMatching();
    if (matched) return matched;

    const switched = clickTikTokTab(wantsVideo);
    if (switched) {
      await sleep(750);
      const start = Date.now();
      while (Date.now() - start < 5000) {
        matched = findMatching();
        if (matched) return matched;
        await sleep(350);
      }
    }

    return findMatching();
  }

  function isTikTokLoginScreen() {
    if (queryDeepFirst(['input[type="file"]'], document)) return false;
    const path = window.location.pathname || '/';
    if (path.startsWith('/login')) return true;
    if (queryDeepFirst(['input[name="username"]', 'input[type="password"]'], document)) return true;
    const loginText = /^(log in|sign in|log in to tiktok|登录|扫码登录)$/i;
    for (const root of collectDeepRoots(document)) {
      for (const el of root.querySelectorAll('h1, h2, button, a')) {
        if (!isVisible(el)) continue;
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (loginText.test(text)) return true;
      }
    }
    return false;
  }

  async function runFill({ payload, selectors, files, warnings }) {
    const fullText = buildFullText(payload);

    // Build combined selector list: server/KV declarative selectors + universal safe fallbacks
    // (catches nested Draft.js / Lexical / ProseMirror contenteditable nodes even if DOM wrapper changes)
    const fallbackBodySelectors = [
      'div[role="dialog"] [data-testid="tweetTextarea_0"] [contenteditable="true"]',
      'div[role="dialog"] [data-testid="tweetTextarea_0"][contenteditable="true"]',
      'div[role="dialog"] div.public-DraftEditor-content[contenteditable="true"]',
      'div[role="dialog"] [role="textbox"][contenteditable]',
      'div[role="dialog"] [contenteditable="true"]',
      'div[role="dialog"] [contenteditable="plaintext-only"]',
      '[aria-modal="true"] [data-testid="tweetTextarea_0"] [contenteditable="true"]',
      '[aria-modal="true"] div.public-DraftEditor-content[contenteditable="true"]',
      '[aria-modal="true"] [role="textbox"][contenteditable]',
      '[aria-modal="true"] [contenteditable="true"]',
      '[data-testid="tweetTextarea_0"] [contenteditable="true"]',
      'div.public-DraftEditor-content[contenteditable="true"]',
      'div.tiptap.ProseMirror[contenteditable="true"]',
      'div.ProseMirror[contenteditable="true"]',
      'div#post-textarea[contenteditable="true"]',
      'div[role="textbox"][contenteditable]',
      '[contenteditable="true"]',
      'textarea',
    ];
    const serverBodySelectors = Array.isArray(selectors?.fields?.body?.selectors)
      ? selectors.fields.body.selectors
      : [];
    const bodySelectors = [...serverBodySelectors, ...fallbackBodySelectors];
    const dialogBodySelectors = bodySelectors.filter((sel) =>
      /role=["']dialog["']|aria-modal=["']true["']/i.test(sel)
    );
    const expectsDialogComposer = isDialogComposerUrl(payload);
    const host = window.location.hostname.toLowerCase();
    const isXHome = (host === 'x.com' || host === 'twitter.com') && !expectsDialogComposer;
    const isXhs = isXiaohongshuPlatform(payload);
    const isWechatMp = isWechatMpPlatform(payload);
    const isFacebook = isFacebookPlatform(payload);
    const isBilibili = isBilibiliPlatform(payload);
    const isInstagram = isInstagramPlatform(payload);
    const isDouyin = isDouyinPlatform(payload);
    const isReddit = isRedditPlatform(payload);
    const isTikTok = isTikTokPlatform(payload);

    let editorEl = null;
    let mediaResult = { attached: 0, method: 'none' };
    let mediaAlreadyAttached = false;
    let xhsNeedsMedia = false;
    let wechatNeedsLogin = false;
    let facebookNeedsLogin = false;
    let bilibiliNeedsLogin = false;
    let instagramNeedsLogin = false;
    let instagramNeedsMedia = false;
    let douyinNeedsLogin = false;
    let douyinNeedsMedia = false;
    let redditNeedsLogin = false;
    let tiktokNeedsLogin = false;
    let tiktokNeedsVideo = false;

    // 0a. WeChat Official Account: handle QR login page vs appmsg_edit_v2 editor
    if (isWechatMp) {
      const params = new URLSearchParams(window.location.search);
      const hasToken = /^\d+$/.test(params.get('token') || '');
      const onEditorPage = window.location.pathname.startsWith('/cgi-bin/appmsg');
      if (!onEditorPage && !hasToken) {
        wechatNeedsLogin = true;
      } else {
        editorEl = await waitForWechatBodyEditor(serverBodySelectors, 18000);
        if (editorEl) {
          await sleep(400);
        }
      }
    }

    // 0b. Facebook: open the Create post modal even if unrelated dialogs exist on the page,
    //     then wait strictly for the Lexical editor inside the Create post dialog.
    if (isFacebook && !editorEl) {
      editorEl = findFacebookBodyEditor(serverBodySelectors);
      if (!editorEl) {
        const hasLoginForm = Boolean(
          document.querySelector('input[name="email"]') &&
            document.querySelector('input[name="pass"]')
        );
        const start = Date.now();
        let clicked = false;
        while (Date.now() - start < 8000) {
          editorEl = findFacebookBodyEditor(serverBodySelectors);
          if (editorEl) break;
          if (clickFacebookComposerTrigger(selectors?.openComposerButtonSelectors)) {
            clicked = true;
            break;
          }
          await sleep(400);
        }
        if (clicked) {
          editorEl = await waitForFacebookBodyEditor(serverBodySelectors, 12000);
          if (editorEl) {
            await sleep(400);
          }
        } else if (!editorEl && hasLoginForm) {
          facebookNeedsLogin = true;
        }
      }
    }

    // 0c. Xiaohongshu requires uploading media FIRST before the title & body editors mount.
    if (isXhs) {
      editorEl = resolveEditable(queryFirst(bodySelectors));
      if (!editorEl) {
        if (Array.isArray(files) && files.length > 0) {
          const fileObjects = decodeFilePayloads(files);
          const wantsVideo = fileObjects.some((f) =>
            String(f.type || '').toLowerCase().startsWith('video/')
          );
          // Ensure we're on the matching tab when the page first loads (e.g. if video draft opened target=image)
          if (wantsVideo) {
            clickXiaohongshuTab(true);
            await sleep(700);
          }
          const mediaSelectors = selectors?.fields?.media?.selectors || ['input[type="file"]'];
          const xhsInput = await findXiaohongshuFileInput(wantsVideo, mediaSelectors);
          if (xhsInput) {
            try {
              setFileInputFiles(xhsInput, fileObjects, ['input', 'change']);
              mediaResult = { attached: fileObjects.length, method: 'file_input' };
              mediaAlreadyAttached = true;
            } catch {
              mediaResult = { attached: 0, method: 'unavailable' };
            }
          }
          // Wait up to 20s for Xiaohongshu to finish processing upload and mount Tiptap/ProseMirror
          editorEl = resolveEditable(await waitForSelector(bodySelectors, 20000));
          if (editorEl) {
            await sleep(500);
          }
        } else {
          // Wait briefly in case user already has an editor open
          editorEl = resolveEditable(await waitForSelector(bodySelectors, 5000));
          if (!editorEl) {
            xhsNeedsMedia = true;
          }
        }
      }
    }

    // 0d. Bilibili: handles both Article/Image-Text (/upload/text/edit) and Video (/upload/video/frame),
    //     piercing same-origin iframes and open Shadow DOM.
    if (isBilibili && !editorEl) {
      if (host.includes('passport.bilibili.com')) {
        bilibiliNeedsLogin = true;
      } else {
        const fileObjects = decodeFilePayloads(files);
        const wantsVideo = fileObjects.some((f) =>
          String(f.type || '').toLowerCase().startsWith('video/')
        );
        editorEl = await waitForBilibiliBodyEditor(serverBodySelectors, wantsVideo ? 4000 : 12000);

        if (!editorEl && wantsVideo && fileObjects.length > 0) {
          const mediaSelectors = selectors?.fields?.media?.selectors || ['input[type="file"]'];
          const videoInput = await findBilibiliFileInput(
            true,
            mediaSelectors,
            selectors?.mediaButtonSelectors
          );
          if (videoInput) {
            try {
              setFileInputFiles(videoInput, fileObjects, ['input', 'change']);
              mediaResult = { attached: fileObjects.length, method: 'file_input' };
              mediaAlreadyAttached = true;
            } catch {
              mediaResult = { attached: 0, method: 'unavailable' };
            }
          }
          editorEl = await waitForBilibiliBodyEditor(serverBodySelectors, 20000);
          if (editorEl) {
            await sleep(500);
          }
        }
      }
    }

    // 0e. Instagram: open Create modal, upload media FIRST, advance Crop -> Filter (Next x2, never Share),
    //     then wait for "Write a caption..." editor.
    let instagramDiag = '';
    if (isInstagram && !editorEl) {
      editorEl = findInstagramBodyEditor(serverBodySelectors);
      if (!editorEl) {
        const mediaSelectors = selectors?.fields?.media?.selectors || ['input[type="file"]'];
        let igInput = findInstagramFileInput(mediaSelectors, true);
        let createAttempts = 0;
        let createClicked = 0;
        let submenuClicked = 0;
        let lastCreateAttemptAt = 0;

        const hasFiles = Array.isArray(files) && files.length > 0;
        const payloadMediaCount = Array.isArray(payload?.media) ? payload.media.length : 0;
        const modalWaitMs = hasFiles ? 12000 : 10000;
        const navWaitStart = Date.now();

        while (Date.now() - navWaitStart < modalWaitMs) {
          editorEl = findInstagramBodyEditor(serverBodySelectors);
          igInput = findInstagramFileInput(mediaSelectors, true);
          if (editorEl || igInput) break;

          if (
            document.querySelector('input[name="username"]') &&
            document.querySelector('input[name="password"]') &&
            collectInstagramCreateTriggers(selectors?.openComposerButtonSelectors).length === 0
          ) {
            instagramNeedsLogin = true;
            break;
          }

          if (dismissInstagramBlockerDialog()) {
            await sleep(450);
            continue;
          }

          if (createClicked > 0 && clickInstagramSubmenuPost()) {
            submenuClicked += 1;
            await sleep(750);
            continue;
          }

          const now = Date.now();
          if (createAttempts === 0 || (now - lastCreateAttemptAt >= 1800 && createAttempts < 4)) {
            lastCreateAttemptAt = now;
            if (clickInstagramSidebarCreate(selectors?.openComposerButtonSelectors, createAttempts)) {
              createClicked += 1;
            }
            createAttempts += 1;
          }
          await sleep(400);
        }

        if (!instagramNeedsLogin && !editorEl && !igInput) {
          igInput = findInstagramFileInput(mediaSelectors, false);
        }

        if (!instagramNeedsLogin && !editorEl) {
          const triggerCount = collectInstagramCreateTriggers(selectors?.openComposerButtonSelectors, {
            relaxed: true,
          }).length;
          const modalState = igInput
            ? 'modal=open'
            : `modal=closed, triggers=${triggerCount}, clicks=${createClicked}, submenu=${submenuClicked}, path=${window.location.pathname}${triggerCount === 0 ? `, ${collectInstagramDomDiag()}` : ''}`;
          if (!hasFiles) {
            instagramNeedsMedia = true;
            if (payloadMediaCount > 0) {
              const warnText = Array.isArray(warnings) && warnings.length > 0 ? `; ${warnings.join('; ')}` : '';
              instagramDiag = `draft had ${payloadMediaCount} media item(s) but 0 downloaded${warnText} (${modalState})`;
            } else {
              instagramDiag = `0 photos/videos sent from PostRouter — select an image/video under Media Attachments (${modalState})`;
            }
          } else if (igInput) {
            const fileObjects = decodeFilePayloads(files);
            if (fileObjects.length === 0) {
              instagramNeedsMedia = true;
              instagramDiag = `media payload could not be decoded (${modalState})`;
            } else {
            try {
              setFileInputFiles(igInput, fileObjects, ['input', 'change']);
              mediaResult = { attached: fileObjects.length, method: 'file_input' };
              mediaAlreadyAttached = true;

              // Advance up to 3 "Next" (or Reels "OK") steps (Crop -> Edit/Filter -> Caption), never Share
              for (let step = 0; step < 3; step++) {
                const stepStart = Date.now();
                let advanced = false;
                while (Date.now() - stepStart < 7000) {
                  editorEl = findInstagramBodyEditor(serverBodySelectors);
                  if (editorEl) break;
                  if (clickInstagramNextButton()) {
                    advanced = true;
                    await sleep(1100);
                    break;
                  }
                  await sleep(350);
                }
                if (editorEl || !advanced) break;
              }

              if (!editorEl) {
                const capStart = Date.now();
                while (Date.now() - capStart < 8000) {
                  editorEl = findInstagramBodyEditor(serverBodySelectors);
                  if (editorEl) break;
                  await sleep(350);
                }
              }
            } catch {
              mediaResult = { attached: 0, method: 'unavailable' };
            }
            }
          } else {
            instagramDiag = `Create post modal did not open (${modalState})`;
          }
        }
      }
    }

    // 0f. Douyin: detect login screen vs upload-first flow (switch to 发布图文 for images),
    //     attach media FIRST, then wait for publish form (title + 作品简介 editor) to mount.
    if (isDouyin && !editorEl) {
      editorEl = findDouyinBodyEditor(serverBodySelectors);
      if (!editorEl) {
        const waitStart = Date.now();
        while (Date.now() - waitStart < 4000) {
          editorEl = findDouyinBodyEditor(serverBodySelectors);
          if (editorEl || queryDeepFirst(['input[type="file"]'], document)) break;
          await sleep(350);
        }

        if (!editorEl && isDouyinLoginScreen()) {
          douyinNeedsLogin = true;
        } else if (!editorEl) {
          if (Array.isArray(files) && files.length > 0) {
            const fileObjects = decodeFilePayloads(files);
            if (fileObjects.length === 0) {
              douyinNeedsMedia = true;
            } else {
            const wantsVideo = fileObjects.some((f) =>
              String(f.type || '').toLowerCase().startsWith('video/')
            );
            const mediaSelectors = selectors?.fields?.media?.selectors || ['input[type="file"]'];
            const douyinInput = await findDouyinFileInput(wantsVideo, mediaSelectors);
            if (douyinInput) {
              try {
                setFileInputFiles(douyinInput, fileObjects, ['input', 'change']);
                mediaResult = { attached: fileObjects.length, method: 'file_input' };
                mediaAlreadyAttached = true;
              } catch {
                mediaResult = { attached: 0, method: 'unavailable' };
              }
            }
            // Wait up to 25s for Douyin to finish upload transition to /publish and mount editor
            editorEl = await waitForDouyinBodyEditor(serverBodySelectors, 25000);
            if (editorEl) {
              await sleep(600);
            }
            }
          } else {
            editorEl = await waitForDouyinBodyEditor(serverBodySelectors, 3000);
            if (!editorEl) {
              douyinNeedsMedia = true;
            }
          }
        }
      }
    }

    // 0g. Reddit: detect /login redirect early so user gets a clear login prompt
    if (isReddit && window.location.pathname.startsWith('/login')) {
      redditNeedsLogin = true;
    }

    // 0h. TikTok Studio: upload-first workflow (supports video and photo/image when account enables it)
    let tiktokDiag = '';
    if (isTikTok && !editorEl) {
      editorEl = findTikTokBodyEditor(serverBodySelectors);
      if (!editorEl) {
        const waitStart = Date.now();
        while (Date.now() - waitStart < 5000) {
          editorEl = findTikTokBodyEditor(serverBodySelectors);
          if (editorEl || queryDeepFirst(['input[type="file"]'], document)) break;
          await sleep(350);
        }

        if (!editorEl && isTikTokLoginScreen()) {
          tiktokNeedsLogin = true;
        } else if (!editorEl) {
          const fileObjects = decodeFilePayloads(files);
          const videoFiles = fileObjects.filter((f) =>
            String(f.type || '').toLowerCase().startsWith('video/')
          );
          const imageFiles = fileObjects.filter((f) =>
            String(f.type || '').toLowerCase().startsWith('image/')
          );
          const wantsVideo = videoFiles.length > 0;
          const uploadFiles = wantsVideo ? videoFiles : imageFiles.length > 0 ? imageFiles : fileObjects;

          if (uploadFiles.length > 0) {
            const mediaSelectors = selectors?.fields?.media?.selectors || [
              'input[type="file"][accept*="video"]',
              'input[type="file"][accept*="image"]',
              'input[type="file"]',
            ];
            const ttInput = await findTikTokFileInput(wantsVideo, mediaSelectors);
            if (ttInput) {
              try {
                setFileInputFiles(ttInput, uploadFiles, ['input', 'change']);
                mediaResult = { attached: uploadFiles.length, method: 'file_input' };
                mediaAlreadyAttached = true;
                editorEl = await waitForTikTokBodyEditor(serverBodySelectors, 25000);
                if (editorEl) {
                  await sleep(600);
                }
              } catch {
                mediaResult = { attached: 0, method: 'unavailable' };
              }
            } else {
              const accepts = listTikTokFileAccepts();
              if (!wantsVideo && accepts.length > 0) {
                tiktokNeedsVideo = true;
                tiktokDiag = `TikTok Studio web upload on this account only accepts [${accepts.join(', ')}], but ${imageFiles.length} image(s) were sent (path=${window.location.pathname})`;
              } else {
                tiktokDiag = `TikTok file input not found (inputs=${accepts.length}, accepts=[${accepts.join(', ')}], path=${window.location.pathname})`;
              }
            }
          } else {
            editorEl = await waitForTikTokBodyEditor(serverBodySelectors, 3000);
            if (!editorEl) {
              tiktokNeedsVideo = true;
            }
          }
        }
      }
    }

    // 1. On routes that open a compose modal (e.g. x.com/compose/post), wait for the modal dialog
    //    FIRST so we never latch onto the background inline feed composer during React hydration.
    if (
      !editorEl &&
      !xhsNeedsMedia &&
      !wechatNeedsLogin &&
      !facebookNeedsLogin &&
      !bilibiliNeedsLogin &&
      !instagramNeedsLogin &&
      !instagramNeedsMedia &&
      !douyinNeedsLogin &&
      !douyinNeedsMedia &&
      !redditNeedsLogin &&
      !tiktokNeedsLogin &&
      !tiktokNeedsVideo
    ) {
      if (expectsDialogComposer && dialogBodySelectors.length > 0) {
        editorEl = resolveEditable(await waitForSelector(dialogBodySelectors, 10000));
      } else if (document.querySelector(DIALOG_ROOT_SELECTOR) && dialogBodySelectors.length > 0) {
        editorEl = resolveEditable(queryFirst(dialogBodySelectors));
      } else if (isXHome) {
        // On x.com/home, wait for the single inline composer first so we don't unnecessarily open a modal.
        editorEl = resolveEditable(await waitForSelector(bodySelectors, 8000));
      }
    }

    // 2. Open composer modal only if no editor AND no dialog is already open on screen
    if (
      !editorEl &&
      !xhsNeedsMedia &&
      !wechatNeedsLogin &&
      !facebookNeedsLogin &&
      !bilibiliNeedsLogin &&
      !instagramNeedsLogin &&
      !instagramNeedsMedia &&
      !douyinNeedsLogin &&
      !douyinNeedsMedia &&
      !redditNeedsLogin &&
      !tiktokNeedsLogin &&
      !tiktokNeedsVideo &&
      !expectsDialogComposer &&
      !document.querySelector(DIALOG_ROOT_SELECTOR) &&
      Array.isArray(selectors?.openComposerButtonSelectors)
    ) {
      editorEl = resolveEditable(queryFirst(bodySelectors));
      if (!editorEl) {
        const triggerBtn = await waitForSelector(selectors.openComposerButtonSelectors, 6000);
        if (triggerBtn) {
          triggerBtn.click();
          await sleep(800);
        }
      }
    }

    // 3. Find main body copy editor (wait up to 15s for SPA hydration)
    if (
      !editorEl &&
      !xhsNeedsMedia &&
      !wechatNeedsLogin &&
      !facebookNeedsLogin &&
      !bilibiliNeedsLogin &&
      !instagramNeedsLogin &&
      !instagramNeedsMedia &&
      !douyinNeedsLogin &&
      !douyinNeedsMedia &&
      !redditNeedsLogin &&
      !tiktokNeedsLogin &&
      !tiktokNeedsVideo
    ) {
      editorEl = isWechatMp
        ? await waitForWechatBodyEditor(serverBodySelectors, 15000)
        : isFacebook
          ? await waitForFacebookBodyEditor(serverBodySelectors, 10000)
          : isBilibili
            ? await waitForBilibiliBodyEditor(serverBodySelectors, 12000)
            : isInstagram
              ? findInstagramBodyEditor(serverBodySelectors)
              : isDouyin
                ? await waitForDouyinBodyEditor(serverBodySelectors, 15000)
                : isTikTok
                  ? await waitForTikTokBodyEditor(serverBodySelectors, 15000)
                  : resolveEditable(await waitForSelector(bodySelectors, 15000));
    }

    // Lock composerRoot to the exact modal dialog containing editorEl (if any) so title, body,
    // and media NEVER split across two separate composers on the page.
    let composerRoot = editorEl?.closest(DIALOG_ROOT_SELECTOR) || null;

    // 4. Fill title field if present on this platform (Reddit, Xiaohongshu, Douyin, Bilibili, WeChat)
    let titleFilled = true;
    let wechatTitleDiag = '';
    const titleSelectors = [
      ...(Array.isArray(selectors?.fields?.title?.selectors) ? selectors.fields.title.selectors : []),
      ...(isXhs
        ? [
            'div.d-input input',
            'input.d-text[placeholder*="标题"]',
            'input[placeholder*="填写标题"]',
            'input[placeholder*="标题"]',
            'input[maxlength="20"]',
          ]
        : []),
      ...(isWechatMp
        ? [
            'textarea#title',
            'input#title',
            'div#title[contenteditable="true"]',
            'textarea[placeholder*="请在这里输入标题"]',
            'input[placeholder*="请在这里输入标题"]',
            'textarea[placeholder*="标题"]',
            'input[placeholder*="标题"]',
          ]
        : []),
      ...(isBilibili
        ? [
            'textarea[placeholder*="请输入标题"]',
            'input[placeholder*="请输入标题"]',
            'textarea[placeholder*="标题"]',
            'input[placeholder*="标题"]',
            'input.input-val',
            '.title-container textarea',
            '.title-container input',
          ]
        : []),
      ...(isDouyin
        ? [
            'input[placeholder*="填写作品标题"]',
            'input[placeholder*="好的标题"]',
            'input[placeholder*="标题"]',
            'textarea[placeholder*="标题"]',
            'input.semi-input[maxlength="30"]',
            'input[maxlength="30"]',
          ]
        : []),
    ];
    if (
      payload.title &&
      (titleSelectors.length > 0 || isReddit) &&
      !xhsNeedsMedia &&
      !wechatNeedsLogin &&
      !facebookNeedsLogin &&
      !bilibiliNeedsLogin &&
      !instagramNeedsLogin &&
      !instagramNeedsMedia &&
      !douyinNeedsLogin &&
      !douyinNeedsMedia &&
      !redditNeedsLogin &&
      !tiktokNeedsLogin &&
      !tiktokNeedsVideo
    ) {
      const titleEl = isReddit
        ? await waitForRedditTitleInput(selectors?.fields?.title?.selectors, 6000)
        : isWechatMp
          ? await waitForWechatTitleInput(titleSelectors, 10000)
          : isBilibili || isDouyin
            ? await waitForDeepSelector(titleSelectors, 6000, document)
            : await waitForSelector(
                titleSelectors,
                isXhs ? 6000 : 3000,
                composerRoot || document,
                { excludeInsideDialog: Boolean(editorEl && !composerRoot) }
              );
      if (titleEl) {
        const resolvedTitle = resolveEditable(titleEl);
        if (isWechatMp) {
          titleFilled = await fillWechatTitle(resolvedTitle, payload.title);
          if (!titleFilled) {
            wechatTitleDiag = `found title element (${resolvedTitle.tagName}${resolvedTitle.id ? `#${resolvedTitle.id}` : ''}) but text did not stick`;
          }
        } else if (resolvedTitle.tagName === 'TEXTAREA' || resolvedTitle.tagName === 'INPUT') {
          fillInputValue(resolvedTitle, payload.title);
        } else {
          titleFilled = await fillContentEditable(resolvedTitle, payload.title);
        }
      } else {
        titleFilled = false;
        if (isWechatMp) {
          const taCount = document.querySelectorAll('textarea').length;
          const ceCount = document.querySelectorAll('[contenteditable="true"]').length;
          wechatTitleDiag = `WeChat MP title field not found (path=${window.location.pathname}, textareas=${taCount}, contenteditables=${ceCount})`;
        }
      }
    }

    // 5. Fill main body copy (WeChat MP uses DOCX-style rich HTML + clean plain text fallback, never raw Markdown)
    const copyFallbackText = isWechatMp ? stripMarkdownToPlainText(fullText) : fullText;
    let bodyFilled = false;
    if (editorEl) {
      if (editorEl.tagName === 'TEXTAREA' || editorEl.tagName === 'INPUT') {
        fillInputValue(editorEl, copyFallbackText);
        bodyFilled = true;
      } else if (isWechatMp) {
        bodyFilled = await fillWechatBody(editorEl, fullText);
      } else {
        bodyFilled = await fillContentEditable(editorEl, fullText);
      }
    }

    // 6. Attach real image / video files strictly inside the SAME composer as editorEl
    if (
      !mediaAlreadyAttached &&
      !xhsNeedsMedia &&
      !wechatNeedsLogin &&
      !facebookNeedsLogin &&
      !bilibiliNeedsLogin &&
      !instagramNeedsLogin &&
      !instagramNeedsMedia &&
      !douyinNeedsLogin &&
      !douyinNeedsMedia &&
      !redditNeedsLogin &&
      !tiktokNeedsLogin &&
      !tiktokNeedsVideo
    ) {
      if (isBilibili && Array.isArray(files) && files.length > 0) {
        const fileObjects = decodeFilePayloads(files);
        const wantsVideo = fileObjects.some((f) =>
          String(f.type || '').toLowerCase().startsWith('video/')
        );
        const mediaSelectors = selectors?.fields?.media?.selectors || ['input[type="file"]'];
        const biliInput = await findBilibiliFileInput(
          wantsVideo,
          mediaSelectors,
          selectors?.mediaButtonSelectors
        );
        if (biliInput) {
          try {
            setFileInputFiles(biliInput, fileObjects, ['input', 'change']);
            mediaResult = { attached: fileObjects.length, method: 'file_input' };
          } catch {
            // fallback to paste below
          }
        }
        if (mediaResult.attached === 0 && editorEl) {
          try {
            const dt = buildDataTransfer(fileObjects);
            editorEl.focus();
            editorEl.dispatchEvent(
              new ClipboardEvent('paste', {
                clipboardData: dt,
                bubbles: true,
                cancelable: true,
              })
            );
            mediaResult = { attached: fileObjects.length, method: 'paste_event' };
          } catch {
            mediaResult = { attached: 0, method: 'unavailable' };
          }
        }
      } else {
        mediaResult = await attachMediaFiles(editorEl, composerRoot, selectors, files, payload);
      }
    }
    const allMediaAttached =
      !files.length ||
      mediaResult.attached >= files.length ||
      Boolean(mediaResult.singleFallback && mediaResult.attached >= 1);

    // 7. If editor only appeared after media mount, re-resolve inside the same composer root and retry
    if (
      !bodyFilled &&
      !xhsNeedsMedia &&
      !wechatNeedsLogin &&
      !facebookNeedsLogin &&
      !bilibiliNeedsLogin &&
      !instagramNeedsLogin &&
      !instagramNeedsMedia &&
      !douyinNeedsLogin &&
      !douyinNeedsMedia &&
      !redditNeedsLogin &&
      !tiktokNeedsLogin &&
      !tiktokNeedsVideo
    ) {
      const retryRoot = composerRoot || document;
      editorEl = isWechatMp
        ? findWechatBodyEditor(serverBodySelectors)
        : isFacebook
          ? findFacebookBodyEditor(serverBodySelectors)
          : isBilibili
            ? findBilibiliBodyEditor(serverBodySelectors)
            : isInstagram
              ? findInstagramBodyEditor(serverBodySelectors)
              : isDouyin
                ? findDouyinBodyEditor(serverBodySelectors)
                : isTikTok
                  ? findTikTokBodyEditor(serverBodySelectors)
                  : resolveEditable(queryFirst(bodySelectors, retryRoot));
      if (editorEl) {
        composerRoot = editorEl.closest(DIALOG_ROOT_SELECTOR) || composerRoot;
        await sleep(300);
        if (editorEl.tagName === 'TEXTAREA' || editorEl.tagName === 'INPUT') {
          fillInputValue(editorEl, copyFallbackText);
          bodyFilled = true;
        } else if (isWechatMp) {
          bodyFilled = await fillWechatBody(editorEl, fullText);
        } else {
          bodyFilled = await fillContentEditable(editorEl, fullText);
        }
      }
    }
    const reminders = [...(selectors?.checklistReminders || [])];
    if (isWechatMp) {
      if (!String(payload.title || '').trim()) {
        titleFilled = false;
        reminders.unshift('Required: WeChat MP needs an article title before publishing.');
      } else if (!titleFilled && wechatTitleDiag) {
        reminders.unshift(wechatTitleDiag);
      }
      const hasImagePayload =
        Array.isArray(files) &&
        files.some((f) => String(f?.mimeType || f?.type || '').toLowerCase().startsWith('image/'));
      if (!hasImagePayload) {
        reminders.unshift('Required: WeChat MP needs a cover image before publishing.');
      } else if (mediaResult.detail) {
        reminders.unshift(mediaResult.detail);
      } else if (mediaResult.method === 'wechat_cover_input') {
        reminders.unshift(
          `Cover image (${mediaResult.mainFileName || 'first image'}) uploaded — confirm crop in the Cover area before publishing.`
        );
      }
    }
    if (!isWechatMp && mediaResult.singleFallback && mediaResult.totalRequested > 1) {
      reminders.unshift(
        `This Reddit community doesn't allow galleries — uploaded the main image (${mediaResult.mainFileName || 'first image'}) instead of all ${mediaResult.totalRequested} files.`
      );
    }
    if (payload.aiDisclosureRequired) {
      reminders.unshift('Required: tick the AI-generated content disclosure box before posting.');
    }
    if (Array.isArray(warnings) && warnings.length > 0) {
      reminders.push(...warnings);
    }

    const extVersion = (() => {
      try {
        return chrome.runtime.getManifest().version || '';
      } catch {
        return '';
      }
    })();
    const titlePrefix = extVersion ? `PostRouter v${extVersion}` : 'PostRouter';

    const allReady = bodyFilled && allMediaAttached && (!isWechatMp || titleFilled);
    if (allReady) {
      const mediaNote =
        files.length > 0
          ? `${mediaResult.attached} real media file${mediaResult.attached === 1 ? '' : 's'} attached via ${mediaResult.method}.`
          : 'No media attached.';
      const note = `Draft filled on ${payload.platform}. ${mediaNote} Stopped before Publish.`;
      showStatusBanner({
        title: `${titlePrefix} — Draft Ready`,
        message: `${mediaNote} Review your post and click Publish manually.`,
        tone: 'success',
        copyText: titleFilled ? null : copyFallbackText,
        reminders,
      });
      chrome.runtime.sendMessage({
        type: 'POSTROUTER_FILL_RESULT',
        eventType: 'fill_succeeded',
        note,
      });
    } else {
      const reasons = [];
      if (wechatNeedsLogin) {
        reasons.push('please scan the QR code to sign in to WeChat Official Account, then click Open & Fill again');
      } else if (facebookNeedsLogin) {
        reasons.push('please sign in to Facebook first, then click Open & Fill again');
      } else if (bilibiliNeedsLogin) {
        reasons.push('please sign in to Bilibili first, then click Open & Fill again');
      } else if (instagramNeedsLogin) {
        reasons.push('please sign in to Instagram first, then click Open & Fill again');
      } else if (douyinNeedsLogin) {
        reasons.push('please sign in to Douyin Creator Studio first, then click Open & Fill again');
      } else if (redditNeedsLogin) {
        reasons.push('please sign in to Reddit first, then click Open & Fill again');
      } else if (tiktokNeedsLogin) {
        reasons.push('please sign in to TikTok first, then click Open & Fill again');
      } else if (tiktokNeedsVideo) {
        reasons.push(
          tiktokDiag || 'TikTok web uploader requires a video file (or photo-post enabled account) before the caption editor appears'
        );
      } else if (tiktokDiag) {
        reasons.push(tiktokDiag);
      } else if (instagramNeedsMedia) {
        reasons.push(
          instagramDiag
            ? `Instagram requires at least 1 photo or video before the caption editor appears — ${instagramDiag}`
            : 'Instagram requires at least 1 photo or video before the caption editor appears'
        );
      } else if (instagramDiag) {
        reasons.push(instagramDiag);
      } else if (douyinNeedsMedia) {
        reasons.push('Douyin requires at least 1 video or image before the title & caption editor appears');
      } else if (xhsNeedsMedia) {
        reasons.push('Xiaohongshu requires at least 1 image or video before the text editor appears');
      } else if (!editorEl) {
        reasons.push('composer editor not found');
      } else if (!bodyFilled) {
        reasons.push('editor rejected synthetic paste');
      }
      if (
        !wechatNeedsLogin &&
        !facebookNeedsLogin &&
        !bilibiliNeedsLogin &&
        !instagramNeedsLogin &&
        !douyinNeedsLogin &&
        !redditNeedsLogin &&
        !tiktokNeedsLogin &&
        !allMediaAttached
      ) {
        reasons.push(
          mediaResult.detail
            ? `attached ${mediaResult.attached}/${files.length} media files (${mediaResult.detail})`
            : `attached ${mediaResult.attached}/${files.length} media files`
        );
      }
      const note = `Fallback needed on ${payload.platform}: ${reasons.join(', ')}.`;
      showStatusBanner({
        title: `${titlePrefix} — Manual Paste Needed`,
        message: `Could not auto-fill everything (${reasons.join(', ')}). Use Copy Text Fallback and press Ctrl/Cmd+V.`,
        tone: 'warning',
        copyText: fullText,
        reminders,
      });
      chrome.runtime.sendMessage({
        type: 'POSTROUTER_FILL_RESULT',
        eventType: 'fill_fallback',
        note,
      });
    }

    // Passively watch for manual Publish/Post click so we can auto-capture the created link back to PostRouter.
    if (
      !wechatNeedsLogin &&
      !facebookNeedsLogin &&
      !bilibiliNeedsLogin &&
      !instagramNeedsLogin &&
      !douyinNeedsLogin &&
      !redditNeedsLogin &&
      !tiktokNeedsLogin
    ) {
      startPublishLinkWatcher(payload, titlePrefix);
    }
  }

  function extractXhsNoteUrl(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl.startsWith('https://')) return null;
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (host === 'xhslink.com' && /^\/[A-Za-z0-9]{4,}/.test(parsed.pathname)) {
      return parsed.toString();
    }
    if (!host.endsWith('xiaohongshu.com') && !host.endsWith('rednote.com')) {
      return null;
    }
    const canonicalOrigin = host.endsWith('rednote.com')
      ? 'https://www.rednote.com'
      : 'https://www.xiaohongshu.com';
    const pathMatch = /\/(?:explore|discovery\/item|note)\/([a-zA-Z0-9]{12,})/.exec(parsed.pathname);
    if (pathMatch?.[1]) {
      return `${canonicalOrigin}/explore/${pathMatch[1]}`;
    }
    const qNoteId =
      parsed.searchParams.get('noteId') ||
      parsed.searchParams.get('note_id') ||
      parsed.searchParams.get('targetId') ||
      parsed.searchParams.get('target_id');
    if (qNoteId && /^[a-zA-Z0-9]{12,}$/.test(qNoteId)) {
      return `${canonicalOrigin}/explore/${qNoteId}`;
    }
    const qId = parsed.searchParams.get('id');
    if (qId && /^[a-f0-9]{24}$/i.test(qId)) {
      return `${canonicalOrigin}/explore/${qId}`;
    }
    return null;
  }

  function extractFacebookPostUrl(rawUrl, allowMediaLinks = true) {
    if (typeof rawUrl !== 'string' || !rawUrl.startsWith('https://')) return null;
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return null;
    }
    const rawHost = parsed.hostname.toLowerCase();
    if (rawHost === 'l.facebook.com' || rawHost === 'lm.facebook.com') return null;
    const host = rawHost.replace(/^(?:www\.|m\.|mbasic\.|web\.|mobile\.)/, '');
    if (host !== 'facebook.com' && !host.endsWith('.facebook.com')) return null;
    if (parsed.searchParams.has('comment_id') || parsed.searchParams.has('reply_comment_id')) {
      return null;
    }
    const path = parsed.pathname.replace(/\/+$/, '');
    const lowerPath = path.toLowerCase();
    if (/\/(sharer|compose|submit|upload|publish|edit|login|signin)\b/.test(lowerPath)) {
      return null;
    }
    const storyFbid = parsed.searchParams.get('story_fbid');
    if (storyFbid && /^[A-Za-z0-9_-]{6,}$/.test(storyFbid)) {
      const ownerId = parsed.searchParams.get('id');
      return ownerId && /^[A-Za-z0-9._-]+$/.test(ownerId)
        ? `https://www.facebook.com/permalink.php?story_fbid=${encodeURIComponent(storyFbid)}&id=${encodeURIComponent(ownerId)}`
        : `https://www.facebook.com/permalink.php?story_fbid=${encodeURIComponent(storyFbid)}`;
    }
    const groupMatch = /^\/groups\/([^/]+)$/i.exec(path);
    const multi = parsed.searchParams.get('multi_permalinks');
    if (groupMatch?.[1] && multi && /^\d{6,}$/.test(multi)) {
      return `https://www.facebook.com/groups/${groupMatch[1]}/posts/${multi}/`;
    }
    const postMatch = /^\/(?:(?:[^/]+\/)?posts|groups\/[^/]+\/(?:posts|permalink)|permalink)\/(pfbid[A-Za-z0-9]+|\d{6,})/i.exec(path);
    if (postMatch) {
      return `https://www.facebook.com${path}`;
    }
    const slugPostMatch = /^\/(?:[^/]+\/posts|groups\/[^/]+\/(?:posts|permalink)|permalink)\/([^/]+)$/i.exec(path);
    if (
      slugPostMatch?.[1] &&
      !/^(pending|queued|scheduled|drafts?|spam|manage|moderation|flagged|activity)$/i.test(slugPostMatch[1])
    ) {
      return `https://www.facebook.com${path}`;
    }
    const shareMatch = /^\/share\/(p|r|v)\/([A-Za-z0-9_-]+)/i.exec(path);
    if (shareMatch) {
      return `https://www.facebook.com/share/${shareMatch[1].toLowerCase()}/${shareMatch[2]}/`;
    }
    if (!allowMediaLinks) return null;
    const watchV = parsed.searchParams.get('v');
    if (/^\/watch$/i.test(path) && watchV && /^\d{6,}$/.test(watchV)) {
      return `https://www.facebook.com/watch/?v=${encodeURIComponent(watchV)}`;
    }
    const videoMatch = /\/(videos|reel)\/(\d{6,})/i.exec(path);
    if (videoMatch) {
      return `https://www.facebook.com${path}`;
    }
    const fbid = parsed.searchParams.get('fbid');
    if (fbid && /^\/(?:photo\.php|photo)$/i.test(path) && /^\d{6,}$/.test(fbid)) {
      return `https://www.facebook.com/photo/?fbid=${encodeURIComponent(fbid)}`;
    }
    return null;
  }

  const INSTAGRAM_RESERVED_SLUGS = new Set([
    'p',
    'reel',
    'reels',
    'tv',
    'explore',
    'direct',
    'accounts',
    'stories',
    'create',
    'home',
    'notifications',
    'search',
    'settings',
    'about',
    'legal',
    'privacy',
    'terms',
    'developer',
    'developers',
    'directory',
    'lite',
    'api',
    'web',
    'emails',
    'session',
    'challenge',
    'oauth',
    'audio',
  ]);

  function isInstagramReservedSlug(slug) {
    return !slug || INSTAGRAM_RESERVED_SLUGS.has(String(slug).toLowerCase());
  }

  function extractInstagramPostUrl(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl.startsWith('https://')) return null;
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return null;
    }
    const rawHost = parsed.hostname.toLowerCase();
    if (rawHost === 'l.instagram.com' || rawHost === 'lm.instagram.com') return null;
    const host = rawHost.replace(/^(?:www\.|m\.|web\.|mobile\.)/, '');
    if (host !== 'instagram.com' && !host.endsWith('.instagram.com')) return null;
    const path = parsed.pathname.replace(/\/+$/, '');
    const lowerPath = path.toLowerCase();
    if (/\/(compose|submit|upload|publish|edit|login|signin|create|accounts|direct|audio)\b/.test(lowerPath)) {
      return null;
    }
    const userMatch = /^\/([A-Za-z0-9._]{2,40})\/(p|reel|reels|tv)\/([A-Za-z0-9_-]{6,})$/i.exec(path);
    if (userMatch && !isInstagramReservedSlug(userMatch[1])) {
      const kind = userMatch[2].toLowerCase() === 'reels' ? 'reel' : userMatch[2].toLowerCase();
      return `https://www.instagram.com/${userMatch[1]}/${kind}/${userMatch[3]}/`;
    }
    const directMatch = /^\/(p|reel|reels|tv)\/([A-Za-z0-9_-]{6,})$/i.exec(path);
    if (directMatch) {
      const kind = directMatch[1].toLowerCase() === 'reels' ? 'reel' : directMatch[1].toLowerCase();
      return `https://www.instagram.com/${kind}/${directMatch[2]}/`;
    }
    return null;
  }

  function resolveCapturedPostUrl(platform, rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl.startsWith('https://')) return null;
    if (platform === 'xiaohongshu') {
      return extractXhsNoteUrl(rawUrl);
    }
    if (platform === 'facebook') {
      return extractFacebookPostUrl(rawUrl, true);
    }
    if (platform === 'instagram') {
      return extractInstagramPostUrl(rawUrl);
    }
    return isCreatedPostUrl(platform, rawUrl) ? rawUrl.trim() : null;
  }

  function isCreatedPostUrl(platform, rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl.startsWith('https://')) return false;
    if (platform === 'xiaohongshu') {
      return Boolean(extractXhsNoteUrl(rawUrl));
    }
    if (platform === 'facebook') {
      return Boolean(extractFacebookPostUrl(rawUrl, true));
    }
    if (platform === 'instagram') {
      return Boolean(extractInstagramPostUrl(rawUrl));
    }
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname;
    const lowerPath = path.toLowerCase();
    if (/\/(compose|submit|upload|publish|edit|login|signin)\b/.test(lowerPath)) {
      return false;
    }
    switch (platform) {
      case 'x':
        return (host === 'x.com' || host === 'twitter.com') && /^\/[^/]+\/status\/\d+/.test(path);
      case 'linkedin':
        return (
          host.endsWith('linkedin.com') &&
          (path.includes('/feed/update/urn:li:') || /\/posts\/[^/]+/.test(path))
        );
      case 'facebook':
        return Boolean(extractFacebookPostUrl(rawUrl, true));
      case 'instagram':
        return Boolean(extractInstagramPostUrl(rawUrl));
      case 'tiktok':
        return host.endsWith('tiktok.com') && /^\/@[^/]+\/(video|photo)\/\d+/.test(path);
      case 'reddit':
        return (
          host.endsWith('reddit.com') &&
          (/\/r\/[^/]+\/comments\/[a-z0-9]+/i.test(path) ||
            /\/user\/[^/]+\/comments\/[a-z0-9]+/i.test(path))
        );
      case 'douyin':
        return (
          host.endsWith('douyin.com') &&
          (/\/video\/\d{8,}/.test(path) || /\/note\/\d{8,}/.test(path))
        );
      case 'bilibili':
        return (
          host.endsWith('bilibili.com') &&
          (/\/video\/BV[0-9A-Za-z]+/.test(path) ||
            /\/read\/cv\d+/.test(path) ||
            /\/opus\/\d{10,}/.test(path) ||
            (host === 't.bilibili.com' && /^\/\d{10,}/.test(path)))
        );
      case 'wechat_mp':
        return host === 'mp.weixin.qq.com' && path.startsWith('/s');
      default:
        return false;
    }
  }

  function cleanFacebookInvisibleText(raw) {
    return String(raw || '')
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeFacebookBodyKey(raw) {
    return cleanFacebookInvisibleText(raw)
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '');
  }

  function isFacebookCommentArticle(el) {
    if (!el || el.nodeType !== 1) return false;
    const label = cleanFacebookInvisibleText(el.getAttribute('aria-label') || '').toLowerCase();
    return /^(comment|reply|top fan|评论|回复)/.test(label) || /\bcomment by\b/.test(label);
  }

  function isFacebookComposerDialog(el) {
    const dlg = el?.closest?.('[role="dialog"], [aria-modal="true"]');
    return Boolean(dlg && dlg.querySelector('[contenteditable="true"], textarea, input[type="file"]'));
  }

  function isFacebookConfirmationContainer(el) {
    if (!el || el.nodeType !== 1) return false;
    if (
      el.closest(
        '[role="alert"], [role="status"], [aria-live="polite"], [aria-live="assertive"], [data-pagelet*="Toast"], [data-pagelet*="Notification"]'
      )
    ) {
      return !isFacebookComposerDialog(el);
    }
    const dlg = el.closest('[role="dialog"], [aria-modal="true"]');
    if (dlg && !dlg.querySelector('[contenteditable="true"], textarea, input[type="file"]')) {
      return true;
    }
    // Plain confirmation anchor text (e.g. "View post" toast without alert role)
    if (el.tagName === 'A' && !isFacebookComposerDialog(el)) {
      const lbl = cleanFacebookInvisibleText(
        `${el.getAttribute('aria-label') || ''} ${el.textContent || ''}`
      );
      if (/^(?:view|open|see)\s+(?:your\s+)?post|查看(?:帖子|貼文|动态|動態|贴文)$/i.test(lbl)) {
        return true;
      }
    }
    return false;
  }

  function extractFacebookUnitMessage(unit) {
    if (!unit) return '';
    const msgEl = unit.querySelector(
      '[data-ad-preview="message"], [data-ad-comet-preview="message"], [data-ad-rendering-role="story_message"]'
    );
    if (msgEl) return cleanFacebookInvisibleText(msgEl.innerText || msgEl.textContent || '');
    return cleanFacebookInvisibleText(unit.innerText || unit.textContent || '').slice(0, 400);
  }

  function collectFacebookUnits() {
    const candidates = [];
    const scopes = Array.from(
      document.querySelectorAll('[role="feed"], [data-pagelet^="ProfileTimeline"], [role="main"]')
    );
    const activeScopes = scopes.length > 0 ? scopes : [document];
    for (const scope of activeScopes) {
      for (const el of scope.querySelectorAll('[data-pagelet^="FeedUnit"], [role="article"], [aria-posinset]')) {
        if (el.closest('#postrouter-fill-banner, nav, [role="tablist"], form')) continue;
        if (isFacebookComposerDialog(el)) continue;
        if (el.getAttribute('role') === 'article' && isFacebookCommentArticle(el)) continue;
        const parentArticle = el.parentElement?.closest?.('[role="article"]');
        if (parentArticle && !isFacebookCommentArticle(parentArticle) && parentArticle !== el) continue;
        candidates.push(el);
      }
    }
    // Fallback for Facebook layouts where feed units don't carry role="article" / FeedUnit data-pagelet
    if (candidates.length === 0) {
      for (const scope of activeScopes) {
        for (const msg of scope.querySelectorAll('[data-ad-preview="message"], [data-ad-comet-preview="message"], [data-ad-rendering-role="story_message"]')) {
          if (msg.closest('#postrouter-fill-banner, nav, [role="tablist"], form')) continue;
          if (isFacebookComposerDialog(msg)) continue;
          let cur = msg;
          for (let i = 0; i < 10 && cur.parentElement && cur.parentElement !== scope && cur.parentElement.tagName !== 'BODY'; i++) {
            cur = cur.parentElement;
            if (cur.querySelector('[data-ad-rendering-role="like_button"], [aria-label*="Like" i], [aria-label*="赞"]')) {
              break;
            }
          }
          candidates.push(cur);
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

  function isFacebookFreshTimestampText(raw) {
    const t = cleanFacebookInvisibleText(raw).toLowerCase();
    if (!t || t.length > 48) return false;
    return /^(just now|now|a moment ago|a few seconds?( ago)?|less than a minute ago|\d+\s*s(ec(ond)?s?)?(\s*ago)?|[1-5]\s*m(in(ute)?s?)?(\s*ago)?|刚刚|刚才|几秒前|[1-5]\s*分钟(前)?|[1-5]\s*分鐘(前)?)$/.test(t);
  }

  function isFacebookOldTimestampText(raw) {
    const t = cleanFacebookInvisibleText(raw).toLowerCase();
    if (!t || t.length > 48) return false;
    return /\b(\d+\s*(h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks|mo|month|months|y|yr|yrs|year|years)|yesterday)\b|小时前|小時前|天前|周前|週前|个月前|個月前|年前|昨天/.test(t);
  }

  function unitHasFacebookTimestamp(unit, predicate) {
    if (!unit) return false;
    for (const a of unit.querySelectorAll('a[href], a[role="link"], abbr')) {
      if (a.closest('[data-ad-rendering-role="like_button"], [data-ad-rendering-role="comment_button"], [data-ad-rendering-role="share_button"]')) {
        continue;
      }
      if (a.querySelector('img, image')) continue;
      const lbl = a.getAttribute('aria-label') || a.getAttribute('title') || '';
      const txt = a.innerText || a.textContent || '';
      if (predicate(lbl) || predicate(txt)) return true;
    }
    return false;
  }

  function extractFacebookLinkFromUnit(unit, allowMediaLinks) {
    if (!unit) return null;
    const dataFtRaw = unit.getAttribute?.('data-ft') || unit.querySelector?.('[data-ft]')?.getAttribute?.('data-ft') || '';
    if (dataFtRaw) {
      const idMatch = /"(?:top_level_post_id|mf_story_key)"\s*:\s*"?(\d{6,})"?/.exec(dataFtRaw);
      if (idMatch) {
        return `https://www.facebook.com/permalink.php?story_fbid=${encodeURIComponent(idMatch[1])}`;
      }
    }
    let mediaCandidate = null;
    for (const a of unit.querySelectorAll('a[href]')) {
      if (a.closest('#postrouter-fill-banner, nav, [role="tablist"], form')) continue;
      const closestArticle = a.closest('[role="article"]');
      if (closestArticle && closestArticle !== unit && isFacebookCommentArticle(closestArticle)) continue;
      let abs;
      try {
        abs = new URL(a.getAttribute('href'), window.location.origin).toString();
      } catch {
        continue;
      }
      const strong = extractFacebookPostUrl(abs, false);
      if (strong) return strong;
      if (allowMediaLinks && !mediaCandidate) {
        if (a.closest('h1, h2, h3, h4, [data-ad-rendering-role="profile_name"]')) continue;
        const media = extractFacebookPostUrl(abs, true);
        if (media) mediaCandidate = media;
      }
    }
    return mediaCandidate;
  }

  function findFacebookTimestampPlaceholderAnchor(unit) {
    if (!unit) return null;
    for (const a of unit.querySelectorAll('a[href], a[role="link"]')) {
      const rawHref = (a.getAttribute('href') || '').trim();
      const isPlaceholderHref =
        !rawHref ||
        rawHref === '#' ||
        rawHref === '/#' ||
        rawHref.endsWith('/#') ||
        /^https:\/\/(?:www|m|web|mobile)\.facebook\.com\/(?:\?.*)?#?$/i.test(rawHref) ||
        /^\/\?(?:[^#]*)#?$/.test(rawHref);
      if (!isPlaceholderHref) continue;
      if (a.closest('h1, h2, h3, h4, form, nav, [data-ad-rendering-role="profile_name"], [data-ad-rendering-role="like_button"], [data-ad-rendering-role="comment_button"], [data-ad-rendering-role="share_button"]')) {
        continue;
      }
      const closestArticle = a.closest('[role="article"]');
      if (closestArticle && closestArticle !== unit && isFacebookCommentArticle(closestArticle)) continue;
      if (a.querySelector('img, image')) continue;
      const rect = a.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      const lbl = a.getAttribute('aria-label') || a.getAttribute('title') || '';
      const txt = a.innerText || a.textContent || '';
      const cleanTxt = cleanFacebookInvisibleText(txt);
      if (cleanTxt.length > 48) continue;
      if (
        isFacebookFreshTimestampText(lbl) ||
        isFacebookFreshTimestampText(cleanTxt) ||
        (!isFacebookOldTimestampText(lbl) && !isFacebookOldTimestampText(cleanTxt) && /\d|\bnow\b|刚刚|刚才|just now/i.test(`${lbl} ${cleanTxt}`))
      ) {
        return a;
      }
    }
    return null;
  }

  async function hydrateFacebookAnchorUrl(unit, anchor) {
    try {
      anchor.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false, cancelable: true }));
      anchor.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, cancelable: true }));
      anchor.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false, cancelable: true }));
      anchor.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true }));
      anchor.dispatchEvent(new FocusEvent('focusin', { bubbles: true, cancelable: true }));
      anchor.dispatchEvent(new FocusEvent('focus', { bubbles: false, cancelable: true }));
      for (const waitMs of [140, 140, 160]) {
        await sleep(waitMs);
        const rawHref = anchor.getAttribute('href') || '';
        if (rawHref && rawHref !== '#' && rawHref !== '/#') {
          try {
            const abs = new URL(rawHref, window.location.origin).toString();
            const resolved = extractFacebookPostUrl(abs, true);
            if (resolved) return resolved;
          } catch {
            // ignore
          }
        }
        const fromUnit = extractFacebookLinkFromUnit(unit, true);
        if (fromUnit) return fromUnit;
      }
      return null;
    } catch {
      return null;
    } finally {
      try {
        anchor.dispatchEvent(new FocusEvent('blur', { bubbles: false, cancelable: true }));
        anchor.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, cancelable: true }));
        anchor.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false, cancelable: true }));
        anchor.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, cancelable: true }));
        anchor.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false, cancelable: true }));
      } catch {
        // ignore
      }
    }
  }

  function snapshotCreatedLinks(platform) {
    const set = new Set();
    for (const root of collectDeepRoots(document)) {
      for (const a of root.querySelectorAll('a[href]')) {
        try {
          const href = new URL(a.getAttribute('href'), window.location.origin).toString();
          const resolved = resolveCapturedPostUrl(platform, href);
          if (resolved) set.add(resolved);
        } catch {
          // ignore
        }
      }
      if (platform === 'xiaohongshu') {
        const origin = window.location.hostname.toLowerCase().endsWith('rednote.com')
          ? 'https://www.rednote.com'
          : 'https://www.xiaohongshu.com';
        for (const el of root.querySelectorAll('[data-note-id], [data-id], [data-impression], [data-row-key]')) {
          for (const attr of ['data-note-id', 'data-id', 'data-impression', 'data-row-key']) {
            const val = el.getAttribute(attr) || '';
            if (/^[a-f0-9]{24}$/i.test(val.trim())) {
              set.add(`${origin}/explore/${val.trim()}`);
            } else {
              const m = /"(?:note_?id|target_?id)"\s*:\s*"([a-f0-9]{24})"/i.exec(val);
              if (m?.[1]) set.add(`${origin}/explore/${m[1]}`);
            }
          }
        }
      }
    }
    return set;
  }

  function snapshotFacebookUnitKeys() {
    const keys = new Set();
    for (const unit of collectFacebookUnits()) {
      const key = normalizeFacebookBodyKey(extractFacebookUnitMessage(unit)).slice(0, 80);
      if (key) keys.add(key);
    }
    return keys;
  }

  function extractInstagramShortcode(rawUrl) {
    const clean = extractInstagramPostUrl(rawUrl);
    if (!clean) return '';
    const m = /\/(?:p|reel|tv)\/([A-Za-z0-9_-]{6,})\/?$/i.exec(clean);
    return m?.[1] || '';
  }

  function detectInstagramUsername() {
    // 1. From profile URL if currently on own/user profile page with edit profile controls or sidebar match
    const navLinks = Array.from(document.querySelectorAll('nav a[href^="/"], aside a[href^="/"]'));
    for (const link of navLinks) {
      const href = link.getAttribute('href') || '';
      const lm = /^\/([A-Za-z0-9._]{2,40})\/?$/.exec(href);
      if (!lm || isInstagramReservedSlug(lm[1])) continue;
      const img = link.querySelector('img[alt]');
      const text = cleanFacebookInvisibleText(link.textContent || '');
      const aria = cleanFacebookInvisibleText(link.getAttribute('aria-label') || '');
      const hasProfileIcon = Boolean(link.querySelector('svg[aria-label*="profile" i], svg[aria-label*="个人"], svg[aria-label*="個人"]'));
      if (
        img ||
        hasProfileIcon ||
        /^(profile|个人主页|個人檔案|perfil|profil|プロフィール|프로필)$/i.test(text) ||
        /^(profile|个人主页|個人檔案|perfil|profil|プロフィール|프로필)$/i.test(aria)
      ) {
        return lm[1];
      }
    }
    // 2. Sidebar avatar img alt text ("<username>'s profile picture")
    for (const img of document.querySelectorAll('nav img[alt], aside img[alt]')) {
      const alt = cleanFacebookInvisibleText(img.getAttribute('alt') || '');
      const am = /^([A-Za-z0-9._]{2,40})(?:'s\s+profile\s+picture|’s\s+profile\s+picture|的头像|的大頭貼)/i.exec(alt);
      if (am && !isInstagramReservedSlug(am[1])) return am[1];
    }
    // 3. Embedded script JSON viewer object (zero cookie access)
    for (const script of document.querySelectorAll('script[type="application/json"], script:not([src])')) {
      const raw = script.textContent || '';
      if (!raw || raw.length > 400000 || (!raw.includes('"viewer"') && !raw.includes('PolarisViewer') && !raw.includes('CurrentUserInitialData'))) {
        continue;
      }
      const vm = /"viewer"\s*:\s*\{[^{}]{0,400}"username"\s*:\s*"([A-Za-z0-9._]{2,40})"/.exec(raw);
      if (vm && !isInstagramReservedSlug(vm[1])) return vm[1];
      const pm = /"PolarisViewer"[^"]{0,80}"data"\s*:\s*\{[^{}]{0,400}"username"\s*:\s*"([A-Za-z0-9._]{2,40})"/.exec(raw);
      if (pm && !isInstagramReservedSlug(pm[1])) return pm[1];
    }
    // 4. Fallback to path if clearly a profile page
    try {
      const pathMatch = /^\/([A-Za-z0-9._]{2,40})\/?$/.exec(window.location.pathname || '');
      if (pathMatch && !isInstagramReservedSlug(pathMatch[1])) {
        return pathMatch[1];
      }
    } catch {
      // ignore
    }
    return '';
  }

  function getInstagramAppId() {
    for (const script of document.querySelectorAll('script[type="application/json"], script:not([src])')) {
      const raw = script.textContent || '';
      if (!raw || raw.length > 400000 || !raw.includes('appId')) continue;
      const m = /"(?:X-IG-App-ID|appId)"\s*:\s*"(\d{10,20})"/.exec(raw);
      if (m?.[1]) return m[1];
    }
    return '936619743392459';
  }

  async function fetchInstagramRecentPosts(username) {
    if (!username || isInstagramReservedSlug(username)) {
      return { ok: false, posts: [] };
    }
    const headers = {
      'X-IG-App-ID': getInstagramAppId(),
      'X-Requested-With': 'XMLHttpRequest',
      Accept: 'application/json',
    };
    const fetchJson = async (url) => {
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 6000) : null;
      try {
        const res = await fetch(url, {
          method: 'GET',
          credentials: 'same-origin',
          headers,
          cache: 'no-store',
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

    const feedData = await fetchJson(
      `/api/v1/feed/user/${encodeURIComponent(username)}/username/?count=6`
    );
    if (Array.isArray(feedData?.items)) {
      const posts = feedData.items
        .filter((item) => item && typeof item.code === 'string' && item.code.length >= 6)
        .map((item) => ({
          code: item.code,
          isReel: item.product_type === 'clips' || item.media_type === 2 && item.product_type === 'clips',
          takenAtSec: Number(item.taken_at || 0),
          caption: typeof item.caption?.text === 'string' ? item.caption.text : '',
        }));
      return { ok: true, posts };
    }

    const profileData = await fetchJson(
      `/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`
    );
    const edges = profileData?.data?.user?.edge_owner_to_timeline_media?.edges;
    if (Array.isArray(edges)) {
      const posts = edges
        .map((e) => e?.node)
        .filter((node) => node && typeof node.shortcode === 'string' && node.shortcode.length >= 6)
        .map((node) => ({
          code: node.shortcode,
          isReel: Boolean(node.is_video && (node.product_type === 'clips' || node.__typename === 'GraphVideo')),
          takenAtSec: Number(node.taken_at_timestamp || 0),
          caption: String(node.edge_media_to_caption?.edges?.[0]?.node?.text || ''),
        }));
      return { ok: true, posts };
    }
    return { ok: false, posts: [] };
  }

  function isInstagramConfirmationDialogPresent() {
    const confirmRegex =
      /(?:your\s+)?(?:post|reel|video|photo)\s+(?:has\s+been\s+)?shared|(?:post|reel)\s+shared|帖子已分享|貼文已分享|连续短片已分享|連續短片已分享|已分享你的|已发布|已發佈|publicación\s+compartida|publication\s+partagée|beitrag\s+geteilt|投稿がシェアされました|게시물이\s*공유되었습니다/i;
    const sharingRegex = /^(?:sharing|uploading|正在分享|正在上传|正在上傳)\b/i;
    for (const box of document.querySelectorAll('[role="dialog"], [aria-modal="true"], [role="alert"], [role="status"], [aria-live="polite"], [aria-live="assertive"]')) {
      if (box.closest('#postrouter-fill-banner')) continue;
      const text = cleanFacebookInvisibleText(box.textContent || '');
      if (!text || text.length > 600) continue;
      if (sharingRegex.test(text)) continue;
      if (confirmRegex.test(text)) return true;
    }
    return false;
  }

  function extractInstagramLinkFromConfirmation(baselineLinks) {
    for (const box of document.querySelectorAll('[role="dialog"], [aria-modal="true"], [role="alert"], [role="status"], [aria-live="polite"], [aria-live="assertive"]')) {
      if (box.closest('#postrouter-fill-banner')) continue;
      if (box.querySelector('input[type="file"], div[contenteditable="true"], textarea')) continue;
      for (const a of box.querySelectorAll('a[href]')) {
        try {
          const abs = new URL(a.getAttribute('href'), window.location.origin).toString();
          const resolved = extractInstagramPostUrl(abs);
          if (resolved && !baselineLinks.has(resolved)) return resolved;
        } catch {
          // ignore
        }
      }
    }
    return null;
  }

  function extractInstagramLinkFromOwnDom(igUsername, igBodyNeedle, igBodyNeedleFull, baselineLinks) {
    const lowerUser = String(igUsername || '').toLowerCase();
    // 1. Check article feed units strictly matching own username, caption needle, or fresh timestamp
    for (const article of document.querySelectorAll('article')) {
      if (article.closest('#postrouter-fill-banner, [role="dialog"], [aria-modal="true"]')) continue;
      const bodyKey = normalizeFacebookBodyKey(article.innerText || article.textContent || '');
      const bodyMatches = Boolean(
        bodyKey &&
          ((igBodyNeedle.length >= 5 && bodyKey.includes(igBodyNeedle)) ||
            (igBodyNeedleFull.length >= 5 && bodyKey.includes(igBodyNeedleFull)))
      );
      let authorMatches = false;
      if (lowerUser) {
        for (const a of article.querySelectorAll('header a[href^="/"], a[role="link"][href^="/"]')) {
          const m = /^\/([A-Za-z0-9._]{2,40})\/?$/.exec(a.getAttribute('href') || '');
          if (m && m[1].toLowerCase() === lowerUser) {
            authorMatches = true;
            break;
          }
        }
      }
      let isFresh = false;
      const timeEl = article.querySelector('time[datetime], time');
      if (timeEl) {
        const dt = Date.parse(timeEl.getAttribute('datetime') || '');
        if (Number.isFinite(dt) && Date.now() - dt < 5 * 60 * 1000) {
          isFresh = true;
        } else if (isFacebookFreshTimestampText(timeEl.textContent || '')) {
          isFresh = true;
        }
      }
      if (!bodyMatches && !(authorMatches && isFresh)) continue;
      for (const a of article.querySelectorAll('a[href]')) {
        try {
          const abs = new URL(a.getAttribute('href'), window.location.origin).toString();
          const resolved = extractInstagramPostUrl(abs);
          if (resolved && !baselineLinks.has(resolved)) return resolved;
        } catch {
          // ignore
        }
      }
    }
    // 2. If currently on the user's own profile page, check new grid post links
    const currentPathUser = /^\/([A-Za-z0-9._]{2,40})\/?$/.exec(window.location.pathname || '')?.[1]?.toLowerCase() || '';
    if (lowerUser && currentPathUser === lowerUser) {
      for (const a of document.querySelectorAll('main a[href*="/p/"], main a[href*="/reel/"], main a[href*="/reels/"]')) {
        try {
          const abs = new URL(a.getAttribute('href'), window.location.origin).toString();
          const resolved = extractInstagramPostUrl(abs);
          if (resolved && !baselineLinks.has(resolved)) return resolved;
        } catch {
          // ignore
        }
      }
    }
    return null;
  }

  function isPublishButtonTarget(target, platform) {
    if (!target || typeof target.closest !== 'function') return false;
    if (target.closest('#postrouter-fill-banner')) return false;
    const btn = target.closest('button, input[type="submit"], div[role="button"], a[role="button"], [data-testid="tweetButton"], [data-testid="tweetButtonInline"]');
    if (!btn) return false;
    if (btn.getAttribute('aria-disabled') === 'true' || btn.disabled) return false;
    const label = (
      btn.getAttribute('aria-label') ||
      btn.textContent ||
      btn.value ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim();
    if (!label || label.length > 60) return false;
    if (/cancel|draft|save|discard|back|next|close|preview|delete|schedule|audience|copy link|tag people|add location|取消|草稿|暂存|保存|返回|下一步|关闭|预览|删除|定时|排期|复制链接|添加地点|标记用户/i.test(label)) {
      return false;
    }
    if (platform === 'instagram') {
      if (!btn.closest('[role="dialog"], [aria-modal="true"], form')) return false;
      return /^(share|share now|share post|share reel|post|publish|submit|分享|立即分享|分享帖子|分享貼文|分享连续短片|分享連續短片|发布|發布|發帖|发帖|compartir|partager|teilen|シェア|공유)$/i.test(
        label
      );
    }
    if (
      platform === 'facebook' &&
      /^(share|分享)$/i.test(label) &&
      !btn.closest('[role="dialog"], [aria-modal="true"], form')
    ) {
      return false;
    }
    if (
      platform === 'facebook' &&
      btn.closest('[role="dialog"], [aria-modal="true"], form') &&
      /^(?:post|publish|share)(?:\s+(?:now|to\s+(?:facebook|feed|news\s*feed|your\s*feed|profile|group|.+)|as\s+.+))?$/i.test(
        label
      )
    ) {
      return true;
    }
    return /^(post|publish|share|share now|post to facebook|post to feed|post to news feed|share to feed|share to news feed|submit|tweet|post now|publish now|立即发布|立即发帖|发布|发表|投稿|发帖|發佈|發表|發帖|立即發佈|發布筆記|发布笔记|发布图文|发布视频|发布帖子|發布貼文|发布动态|發布動態|发布到动态|發佈到動態|分享到动态|分享到動態|发帖到动态|立即分享|立即投稿)$/i.test(
      label
    );
  }

  function startPublishLinkWatcher(payload, titlePrefix) {
    if (window.__postrouterPublishWatcherCleanup) {
      try {
        window.__postrouterPublishWatcherCleanup();
      } catch {
        // ignore
      }
    }
    const platform = payload?.platform;
    if (!platform) return;
    const initialUrl = window.location.href;
    const firstContentLine = String(payload?.body || '')
      .split(/[\r\n]+/)
      .map((l) => l.trim())
      .find((l) => l && !/^https?:\/\//i.test(l) && !/^#/.test(l)) || payload?.body || '';
    const bodyNeedle =
      platform === 'facebook' || platform === 'instagram'
        ? normalizeFacebookBodyKey(firstContentLine).slice(0, 28)
        : '';
    const bodyNeedleFull =
      platform === 'facebook' || platform === 'instagram'
        ? normalizeFacebookBodyKey(payload?.body || '').slice(0, 28)
        : '';
    const fbBodyNeedle = bodyNeedle;
    const fbBodyNeedleFull = bodyNeedleFull;
    let baselineLinks = snapshotCreatedLinks(platform);
    let baselineFbUnitKeys = platform === 'facebook' ? snapshotFacebookUnitKeys() : new Set();
    let fbAttemptedAnchors = new WeakMap();
    let fbScanning = false;

    // Instagram: pre-snapshot logged-in username & recent post shortcodes before Share is clicked
    let igUsername = platform === 'instagram' ? detectInstagramUsername() : '';
    let igBaselineCodes = null;
    let igBaselinePromise = null;
    let igScanning = false;
    let igLastApiCheckAt = 0;
    let igConfirmed = false;
    const ensureIgBaseline = () => {
      if (platform !== 'instagram' || igBaselinePromise) return igBaselinePromise;
      if (!igUsername) igUsername = detectInstagramUsername();
      if (!igUsername) return null;
      igBaselinePromise = fetchInstagramRecentPosts(igUsername)
        .then((res) => {
          if (res.ok) {
            const codes = new Set();
            for (const p of res.posts) codes.add(p.code);
            igBaselineCodes = codes;
          }
          return res;
        })
        .catch(() => ({ ok: false, posts: [] }));
      return igBaselinePromise;
    };
    if (platform === 'instagram') {
      ensureIgBaseline();
    }

    let publishStartedAt = 0;
    let captured = false;
    let pollTimer = null;

    const finishCapture = (url) => {
      if (captured) return;
      captured = true;
      cleanup();
      chrome.runtime.sendMessage(
        {
          type: 'POSTROUTER_PUBLISH_CAPTURED',
          publishedUrl: url,
          note: `Auto-captured live link on ${platform}.`,
        },
        (response) => {
          const runtimeErr = chrome.runtime.lastError?.message;
          if (!runtimeErr && response?.ok) {
            showStatusBanner({
              title: `${titlePrefix} — Post Link Saved`,
              message: `Added ${url} to PostRouter automatically.`,
              tone: 'success',
              reminders: [],
              autoCloseMs: 10000,
            });
          } else {
            const reason = runtimeErr || response?.error || 'Could not reach PostRouter.';
            showStatusBanner({
              title: `${titlePrefix} — Copy Link Manually`,
              message: `Captured ${url}, but PostRouter did not confirm saving (${reason}).`,
              tone: 'warning',
              copyText: url,
              reminders: [],
            });
          }
        }
      );
    };

    const scanInstagramOnce = async () => {
      if (captured || igScanning) return;
      igScanning = true;
      try {
        // 1. Direct permalink inside confirmation dialog / toast
        const confirmUrl = extractInstagramLinkFromConfirmation(baselineLinks);
        if (confirmUrl) {
          finishCapture(confirmUrl);
          return;
        }

        const wasConfirmed = igConfirmed;
        if (!igConfirmed && isInstagramConfirmationDialogPresent()) {
          igConfirmed = true;
        }

        if (!igUsername) {
          igUsername = detectInstagramUsername();
        }

        // 2. Own-post DOM match (never captures random other users' posts on home feed)
        const domUrl = extractInstagramLinkFromOwnDom(
          igUsername,
          bodyNeedle,
          bodyNeedleFull,
          baselineLinks
        );
        if (domUrl) {
          finishCapture(domUrl);
          return;
        }

        // 3. Same-origin recent-posts API lookup (handles Instagram's linkless "Post shared" modal)
        const now = Date.now();
        const justConfirmed = igConfirmed && !wasConfirmed;
        const shouldPollApi =
          igUsername &&
          (justConfirmed ||
            (publishStartedAt && now - publishStartedAt >= 2000 && now - igLastApiCheckAt >= 3000));
        if (shouldPollApi) {
          igLastApiCheckAt = now;
          const res = await fetchInstagramRecentPosts(igUsername);
          if (res.ok && res.posts.length > 0 && !captured) {
            const baselineShortcodes = new Set();
            for (const link of baselineLinks) {
              const sc = extractInstagramShortcode(link);
              if (sc) baselineShortcodes.add(sc);
            }
            const publishStartedSec = Math.floor((publishStartedAt || now) / 1000);
            for (const post of res.posts) {
              if (!post?.code) continue;
              if (baselineShortcodes.has(post.code)) continue;
              if (igBaselineCodes && igBaselineCodes.has(post.code)) continue;
              const capKey = normalizeFacebookBodyKey(post.caption || '');
              const capMatches = Boolean(
                capKey &&
                  ((bodyNeedle.length >= 5 && capKey.includes(bodyNeedle)) ||
                    (bodyNeedleFull.length >= 5 && capKey.includes(bodyNeedleFull)))
              );
              const isRecentAfterClick =
                post.takenAtSec > 0 && post.takenAtSec >= publishStartedSec - (igBaselineCodes ? 45 : 20);
              const allowByBaselineDiff = Boolean(igBaselineCodes && (igConfirmed || isRecentAfterClick || capMatches));
              const allowWithoutBaseline = Boolean(!igBaselineCodes && (capMatches || isRecentAfterClick));
              if (allowByBaselineDiff || allowWithoutBaseline) {
                const kind = post.isReel ? 'reel' : 'p';
                finishCapture(`https://www.instagram.com/${igUsername}/${kind}/${post.code}/`);
                return;
              }
            }
          }
        }
      } finally {
        igScanning = false;
      }
    };

    const scanFacebookOnce = async () => {
      if (captured || fbScanning) return;
      fbScanning = true;
      try {
        // 1. Confirmation toast / alert / status / non-composer dialog
        for (const a of document.querySelectorAll('a[href]')) {
          if (a.closest('#postrouter-fill-banner, nav, [role="tablist"], form')) continue;
          if (!isFacebookConfirmationContainer(a)) continue;
          try {
            const href = new URL(a.getAttribute('href'), window.location.origin).toString();
            const resolved = extractFacebookPostUrl(href, true);
            if (resolved && !baselineLinks.has(resolved)) {
              finishCapture(resolved);
              return;
            }
          } catch {
            // ignore
          }
        }

        // 2. Feed / profile timeline units matching posted text or newly appeared with fresh timestamp
        const units = collectFacebookUnits();
        const prioritized = [];
        for (let i = 0; i < units.length; i++) {
          const unit = units[i];
          const unitKey = normalizeFacebookBodyKey(extractFacebookUnitMessage(unit)).slice(0, 80);
          const bodyMatches = Boolean(
            unitKey &&
              ((fbBodyNeedle.length >= 5 && unitKey.includes(fbBodyNeedle)) ||
                (fbBodyNeedleFull.length >= 5 && unitKey.includes(fbBodyNeedleFull)))
          );
          const isNewUnit = Boolean(unitKey && !baselineFbUnitKeys.has(unitKey));
          const isFresh = unitHasFacebookTimestamp(unit, isFacebookFreshTimestampText);
          const isOld = unitHasFacebookTimestamp(unit, isFacebookOldTimestampText);

          if (bodyMatches || (isNewUnit && isFresh) || (i <= 1 && isNewUnit && !isOld)) {
            prioritized.push({ unit, allowMedia: bodyMatches || isFresh });
          }
        }

        for (const { unit, allowMedia } of prioritized) {
          const direct = extractFacebookLinkFromUnit(unit, allowMedia);
          if (direct && !baselineLinks.has(direct)) {
            finishCapture(direct);
            return;
          }
        }

        // 3. Hydrate lazy placeholder timestamp anchors on up to top 5 matching/new units
        const now = Date.now();
        let hydratedCount = 0;
        for (const { unit } of prioritized) {
          if (hydratedCount >= 5 || captured) break;
          const anchor = findFacebookTimestampPlaceholderAnchor(unit);
          if (!anchor) continue;
          const lastTry = fbAttemptedAnchors.get(anchor) || 0;
          if (now - lastTry < 2500) continue;
          fbAttemptedAnchors.set(anchor, now);
          hydratedCount++;
          const hydratedUrl = await hydrateFacebookAnchorUrl(unit, anchor);
          if (hydratedUrl && !baselineLinks.has(hydratedUrl)) {
            finishCapture(hydratedUrl);
            return;
          }
        }

        // 4. After 2.5s, allow a strong permalink appearing on the top 2 feed units if not old
        if (publishStartedAt && now - publishStartedAt > 2500 && units.length > 0) {
          for (let i = 0; i < Math.min(2, units.length); i++) {
            const topUnit = units[i];
            if (!unitHasFacebookTimestamp(topUnit, isFacebookOldTimestampText)) {
              const topStrong = extractFacebookLinkFromUnit(topUnit, i === 0);
              if (topStrong && !baselineLinks.has(topStrong)) {
                finishCapture(topStrong);
                return;
              }
            }
          }
        }
      } finally {
        fbScanning = false;
      }
    };

    const scanOnce = () => {
      if (captured) return;
      const currentUrl = window.location.href;
      if (currentUrl !== initialUrl) {
        const resolvedCurrent = resolveCapturedPostUrl(platform, currentUrl);
        if (resolvedCurrent) {
          finishCapture(resolvedCurrent);
          return;
        }
      }
      if (platform === 'facebook') {
        void scanFacebookOnce();
        return;
      }
      if (platform === 'instagram') {
        void scanInstagramOnce();
        return;
      }
      for (const root of collectDeepRoots(document)) {
        for (const a of root.querySelectorAll('a[href]')) {
          if (a.closest('#postrouter-fill-banner')) continue;
          try {
            const href = new URL(a.getAttribute('href'), window.location.origin).toString();
            const resolved = resolveCapturedPostUrl(platform, href);
            if (!resolved || baselineLinks.has(resolved)) continue;
            finishCapture(resolved);
            return;
          } catch {
            // ignore
          }
        }
        if (platform === 'xiaohongshu') {
          const origin = window.location.hostname.toLowerCase().endsWith('rednote.com')
            ? 'https://www.rednote.com'
            : 'https://www.xiaohongshu.com';
          for (const el of root.querySelectorAll('[data-note-id], [data-id], [data-impression], [data-row-key]')) {
            if (el.closest('#postrouter-fill-banner')) continue;
            for (const attr of ['data-note-id', 'data-id', 'data-impression', 'data-row-key']) {
              const val = el.getAttribute(attr) || '';
              const hexMatch = /^[a-f0-9]{24}$/i.test(val.trim())
                ? val.trim()
                : /"(?:note_?id|target_?id)"\s*:\s*"([a-f0-9]{24})"/i.exec(val)?.[1];
              if (hexMatch) {
                const candidate = `${origin}/explore/${hexMatch}`;
                if (!baselineLinks.has(candidate)) {
                  finishCapture(candidate);
                  return;
                }
              }
            }
          }
        }
      }
    };

    const maxPollMs = platform === 'instagram' ? 120000 : 90000;

    const beginPublishWatch = () => {
      if (captured) return;
      publishStartedAt = Date.now();
      baselineLinks = snapshotCreatedLinks(platform);
      if (platform === 'facebook') {
        baselineFbUnitKeys = snapshotFacebookUnitKeys();
        fbAttemptedAnchors = new WeakMap();
      }
      if (platform === 'instagram') {
        igConfirmed = false;
        igLastApiCheckAt = 0;
        if (!igUsername) igUsername = detectInstagramUsername();
        if (!igBaselineCodes) ensureIgBaseline();
      }
      chrome.runtime.sendMessage({ type: 'POSTROUTER_PUBLISH_CLICKED' });

      if (pollTimer) clearInterval(pollTimer);
      pollTimer = setInterval(() => {
        if (captured || Date.now() - publishStartedAt > maxPollMs) {
          if (pollTimer) clearInterval(pollTimer);
          pollTimer = null;
          return;
        }
        scanOnce();
      }, 750);
    };

    const onClick = (ev) => {
      if (captured) return;
      const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [ev.target];
      const clickedBtn = path.some((node) => node && node.nodeType === 1 && isPublishButtonTarget(node, platform));
      if (!clickedBtn) return;
      beginPublishWatch();
    };

    const onKeyDown = (ev) => {
      if (captured || platform !== 'facebook') return;
      if (!(ev.metaKey || ev.ctrlKey) || ev.key !== 'Enter') return;
      const target = ev.target;
      if (target && typeof target.closest === 'function' && target.closest('#postrouter-fill-banner')) return;
      if (target && typeof target.closest === 'function' && target.closest('[role="dialog"], [aria-modal="true"], form')) {
        beginPublishWatch();
      }
    };

    const cleanup = () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKeyDown, true);
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = null;
      window.__postrouterPublishWatcherCleanup = null;
    };

    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.__postrouterPublishWatcherCleanup = cleanup;
  }

  let fillInFlight = false;
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.type !== 'POSTROUTER_FILL_DRAFT') return false;
    if (sender?.id && sender.id !== chrome.runtime.id) return false;
    if (fillInFlight) {
      sendResponse({ ok: false, error: 'A fill operation is already running on this tab.' });
      return false;
    }
    fillInFlight = true;
    runFill(message)
      .catch((err) => {
        chrome.runtime.sendMessage(
          {
            type: 'POSTROUTER_FILL_RESULT',
            eventType: 'fill_fallback',
            note: err?.message || 'Unexpected filler error.',
          },
          () => {
            void chrome.runtime.lastError;
          }
        );
      })
      .finally(() => {
        fillInFlight = false;
      });
    sendResponse({ ok: true });
    return false;
  });
})();
