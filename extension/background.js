// PostRouter Open & Fill — MV3 Service Worker
// Zero cookies stored, zero remote executable JS.
// Uses short-lived one-time handoff token -> scoped 2-min mediaToken -> real File injection.

const pendingJobs = new Map();
const captureJobs = new Map();
const PENDING_JOB_TTL_MS = 5 * 60 * 1000;
const CAPTURE_STORAGE_KEY = 'postrouter_capture_jobs';
const CAPTURE_TTL_MS = 30 * 60 * 1000;
const SYNC_BATCHES_KEY = 'postrouter_pending_sync_batches';
const SYNC_BATCH_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MATERIAL_BATCHES_KEY = 'postrouter_pending_materials';
const MATERIAL_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const MATERIAL_CONTEXT_MENU_ID = 'postrouter-save-material';
const MAX_SINGLE_MEDIA_BYTES = 25 * 1024 * 1024;
const MAX_TOTAL_MEDIA_BYTES = 35 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 20000;
const POSTROUTER_TAB_PATTERNS = [
  'https://postrouter.simplecoder.dev/*',
  'https://*.run.app/*',
  'http://localhost:3000/*',
  'http://127.0.0.1:3000/*',
];
const PLATFORM_TAB_PATTERNS = {
  x: ['https://x.com/*', 'https://twitter.com/*'],
  linkedin: ['https://www.linkedin.com/*', 'https://linkedin.com/*'],
  facebook: ['https://www.facebook.com/*', 'https://facebook.com/*'],
  instagram: ['https://www.instagram.com/*', 'https://instagram.com/*'],
  tiktok: ['https://www.tiktok.com/*', 'https://tiktok.com/*'],
  reddit: ['https://www.reddit.com/*', 'https://old.reddit.com/*'],
  xiaohongshu: ['https://creator.xiaohongshu.com/*', 'https://creator.rednote.com/*'],
  douyin: ['https://creator.douyin.com/*'],
  bilibili: ['https://member.bilibili.com/*'],
  wechat_mp: ['https://mp.weixin.qq.com/*'],
};

function prunePendingJobs() {
  const cutoff = Date.now() - PENDING_JOB_TTL_MS;
  for (const [tabId, job] of pendingJobs.entries()) {
    if (!job || typeof job.createdAt !== 'number' || job.createdAt < cutoff) {
      pendingJobs.delete(tabId);
    }
  }
}

function isTrustedPostRouterOrigin(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol === 'https:') {
      return host === 'postrouter.simplecoder.dev' || host.endsWith('.run.app');
    }
    if (parsed.protocol === 'http:') {
      return (host === 'localhost' || host === '127.0.0.1') && parsed.port === '3000';
    }
    return false;
  } catch {
    return false;
  }
}

function isTrustedControlSender(sender) {
  if (sender?.id && sender.id !== chrome.runtime.id) return false;
  // Popup / extension pages have no sender.tab
  if (!sender?.tab) return true;
  // Content script bridge must live on a trusted PostRouter origin
  return isTrustedPostRouterOrigin(sender.url || sender.tab.url);
}

async function fetchWithTimeout(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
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
  if (userMatch && !INSTAGRAM_RESERVED_SLUGS.has(userMatch[1].toLowerCase())) {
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

  // Never treat composer / upload / login pages as published posts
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
          host === 't.bilibili.com' && /^\/\d{10,}/.test(path))
      );
    case 'wechat_mp':
      return host === 'mp.weixin.qq.com' && path.startsWith('/s');
    default:
      return false;
  }
}

async function readStoredCaptureMap() {
  try {
    const data = await chrome.storage.session.get([CAPTURE_STORAGE_KEY]);
    const raw = data?.[CAPTURE_STORAGE_KEY];
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

async function writeStoredCaptureMap(mapObj) {
  try {
    await chrome.storage.session.set({ [CAPTURE_STORAGE_KEY]: mapObj });
  } catch {
    // ignore storage errors
  }
}

async function pruneCaptureJobs() {
  const cutoff = Date.now() - CAPTURE_TTL_MS;
  for (const [tabId, job] of captureJobs.entries()) {
    if (!job || job.createdAt < cutoff) {
      captureJobs.delete(tabId);
    }
  }
  const stored = await readStoredCaptureMap();
  let dirty = false;
  for (const [key, job] of Object.entries(stored)) {
    if (!job || typeof job.createdAt !== 'number' || job.createdAt < cutoff) {
      delete stored[key];
      dirty = true;
    }
  }
  if (dirty) {
    await writeStoredCaptureMap(stored);
  }
}

async function saveCaptureJob(tabId, job) {
  if (tabId == null || !job) return;
  const slim = {
    handoffId: job.handoffId,
    apiOrigin: job.apiOrigin,
    mediaToken: job.mediaToken,
    platform: job.platform || job.payload?.platform,
    mediaCount: typeof job.mediaCount === 'number' ? job.mediaCount : (job.files?.length ?? 0),
    createdAt: job.createdAt || Date.now(),
    publishClickedAt: job.publishClickedAt ?? null,
    captured: Boolean(job.captured),
    publishedUrl: job.publishedUrl ?? null,
  };
  captureJobs.set(tabId, slim);
  const stored = await readStoredCaptureMap();
  const cutoff = Date.now() - CAPTURE_TTL_MS;
  for (const [key, existing] of Object.entries(stored)) {
    if (!existing || typeof existing.createdAt !== 'number' || existing.createdAt < cutoff) {
      delete stored[key];
    }
  }
  stored[String(tabId)] = slim;
  await writeStoredCaptureMap(stored);
}

async function getCaptureJob(tabId) {
  if (tabId == null) return null;
  const cutoff = Date.now() - CAPTURE_TTL_MS;
  const mem = captureJobs.get(tabId);
  if (mem && mem.createdAt >= cutoff) return mem;
  const stored = await readStoredCaptureMap();
  const found = stored[String(tabId)];
  if (found && typeof found.createdAt === 'number' && found.createdAt >= cutoff) {
    captureJobs.set(tabId, found);
    return found;
  }
  return null;
}

async function deleteCaptureJob(tabId) {
  if (tabId == null) return;
  captureJobs.delete(tabId);
  const stored = await readStoredCaptureMap();
  if (Object.prototype.hasOwnProperty.call(stored, String(tabId))) {
    delete stored[String(tabId)];
    await writeStoredCaptureMap(stored);
  }
}

function extractAccountFromPublishedUrl(platform, rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.startsWith('https://')) return null;
  try {
    const parsed = new URL(rawUrl);
    const path = parsed.pathname || '';
    if (platform === 'x') {
      const m = /^\/([A-Za-z0-9_]{1,30})\/status\/\d+/.exec(path);
      if (m?.[1] && m[1].toLowerCase() !== 'i') {
        return {
          handle: `@${m[1]}`,
          displayName: `@${m[1]}`,
          profileUrl: `https://x.com/${m[1]}`,
          creatorUrl: `https://x.com/${m[1]}`,
        };
      }
    }
    if (platform === 'instagram') {
      const m = /^\/([A-Za-z0-9._]{2,40})\/(?:p|reel|reels|tv)\//.exec(path);
      if (m?.[1] && !INSTAGRAM_RESERVED_SLUGS.has(m[1].toLowerCase())) {
        return {
          handle: `@${m[1]}`,
          displayName: m[1],
          profileUrl: `https://www.instagram.com/${m[1]}/`,
          creatorUrl: `https://www.instagram.com/${m[1]}/`,
        };
      }
    }
    if (platform === 'tiktok') {
      const m = /^\/@([A-Za-z0-9._]{2,40})\/(?:video|photo)\/\d+/.exec(path);
      if (m?.[1]) {
        return {
          handle: `@${m[1]}`,
          displayName: `@${m[1]}`,
          profileUrl: `https://www.tiktok.com/@${m[1]}`,
          creatorUrl: 'https://www.tiktok.com/tiktokstudio/content',
        };
      }
    }
    if (platform === 'reddit') {
      const m = /^\/user\/([A-Za-z0-9_-]{2,40})\/comments\//i.exec(path);
      if (m?.[1] && m[1].toLowerCase() !== 'me') {
        return {
          handle: `u/${m[1]}`,
          displayName: `u/${m[1]}`,
          profileUrl: `https://www.reddit.com/user/${m[1]}`,
          creatorUrl: `https://www.reddit.com/user/${m[1]}/submitted/`,
        };
      }
    }
  } catch {
    // ignore URL parse error
  }
  return null;
}

async function extractTabAccount(tabId, platform, cleanUrl) {
  let detected = null;
  if (tabId != null) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        func: () => {
          window.__POSTROUTER_SYNC_MODE__ = 'account_only';
        },
      });
      const results = await chrome.scripting.executeScript({
        target: { tabId },
        files: ['page-sync.js'],
      });
      const acc = results?.[0]?.result?.account;
      if (acc && (acc.handle || acc.displayName)) {
        detected = acc;
      }
    } catch {
      // Ignore script injection failures on navigated/closed tabs
    }
  }
  const fromUrl = extractAccountFromPublishedUrl(platform, cleanUrl);
  if (detected && fromUrl) {
    return {
      handle: detected.handle || fromUrl.handle,
      displayName: detected.displayName || fromUrl.displayName,
      profileUrl: detected.profileUrl || fromUrl.profileUrl,
      creatorUrl: detected.creatorUrl || fromUrl.creatorUrl,
    };
  }
  return detected || fromUrl || null;
}

async function finalizePublishCapture(tabId, job, rawUrl, note) {
  if (!job) {
    return { ok: false, error: 'Tracking session expired or missing.' };
  }
  if (job.captured) {
    return { ok: true, alreadyCaptured: true, publishedUrl: job.publishedUrl || rawUrl };
  }
  const platform = job.platform || job.payload?.platform;
  const cleanUrl = resolveCapturedPostUrl(platform, rawUrl);
  if (!cleanUrl) {
    return { ok: false, error: 'URL did not match a published post permalink.' };
  }
  const liveAccount = await extractTabAccount(tabId, platform, cleanUrl);
  const capturedAccount = liveAccount || job.account || null;
  const finalNote = note || `Captured live link on ${platform}.`;
  const report = await reportEvent(
    job.apiOrigin,
    job.mediaToken,
    'publish_captured',
    finalNote,
    cleanUrl,
    capturedAccount
  );
  if (!report.ok) {
    return {
      ok: false,
      error: report.error || `Server rejected link (HTTP ${report.status || 'network'}).`,
      publishedUrl: cleanUrl,
    };
  }
  job.captured = true;
  job.publishedUrl = cleanUrl;
  if (capturedAccount) {
    job.account = capturedAccount;
  }
  await deleteCaptureJob(tabId);
  await chrome.storage.session.set({
    lastHandoff: {
      handoffId: job.handoffId,
      platform,
      mediaCount: typeof job.mediaCount === 'number' ? job.mediaCount : (job.files?.length ?? 0),
      status: 'published',
      publishedUrl: cleanUrl,
      account: capturedAccount,
      note: finalNote,
      updatedAt: new Date().toISOString(),
    },
  });
  return { ok: true, publishedUrl: cleanUrl, account: capturedAccount };
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function isAllowedOrigin(origin) {
  try {
    const parsed = new URL(origin);
    if (parsed.origin !== origin) return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.protocol === 'http:') {
      return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    }
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function fetchAttachedMediaFiles(apiOrigin, payload, mediaToken) {
  const list = Array.isArray(payload.media) ? payload.media : [];
  const files = [];
  const warnings = [];
  let totalBytes = 0;

  for (const item of list) {
    if (!item || item.source === 'external') {
      continue;
    }
    let targetUrl = null;
    const headers = {};
    if (item.source === 'asset' && typeof item.id === 'string') {
      targetUrl = `${apiOrigin}/api/extension/media/${encodeURIComponent(item.id)}`;
      headers['Authorization'] = `Bearer ${mediaToken}`;
    } else if (
      item.source === 'static' &&
      typeof item.url === 'string' &&
      item.url.startsWith('/src/assets/images/') &&
      !item.url.includes('..')
    ) {
      targetUrl = `${apiOrigin}${item.url}`;
    }
    if (!targetUrl) continue;

    try {
      const res = await fetchWithTimeout(
        targetUrl,
        { method: 'GET', headers, cache: 'no-store' },
        FETCH_TIMEOUT_MS
      );
      if (!res.ok) {
        warnings.push(`Could not fetch ${item.name} (HTTP ${res.status})`);
        continue;
      }
      const headerLen = Number(res.headers.get('content-length') || '0');
      if (Number.isFinite(headerLen) && headerLen > MAX_SINGLE_MEDIA_BYTES) {
        warnings.push(`Skipped ${item.name}: exceeds 25 MB browser transfer limit.`);
        continue;
      }
      const mimeType = res.headers.get('content-type')?.split(';')[0]?.trim() || item.mimeType || 'image/jpeg';
      const lowerMime = mimeType.toLowerCase();
      if (
        lowerMime.startsWith('text/html') ||
        lowerMime.startsWith('text/plain') ||
        lowerMime.startsWith('application/json')
      ) {
        warnings.push(`Invalid media response for ${item.name} (${mimeType})`);
        continue;
      }
      const buf = await res.arrayBuffer();
      if (buf.byteLength === 0) {
        warnings.push(`Empty media response for ${item.name}`);
        continue;
      }
      if (buf.byteLength > MAX_SINGLE_MEDIA_BYTES || totalBytes + buf.byteLength > MAX_TOTAL_MEDIA_BYTES) {
        warnings.push(`Skipped ${item.name}: exceeds safe extension transfer limit.`);
        continue;
      }
      totalBytes += buf.byteLength;
      files.push({
        name: item.name || 'media',
        mimeType,
        mediaType: item.mediaType || (lowerMime.startsWith('video/') ? 'video' : 'image'),
        base64: arrayBufferToBase64(buf),
        size: buf.byteLength,
      });
    } catch (err) {
      const msg = err?.name === 'AbortError' ? 'request timed out' : err?.message || 'network error';
      warnings.push(`Failed to download ${item.name}: ${msg}`);
    }
  }

  return { files, warnings };
}

function waitForTabComplete(tabId, timeoutMs = 20000) {
  return new Promise((resolve) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
    };
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        resolve(false);
      }
    }, timeoutMs);

    const onUpdated = (updatedTabId, info) => {
      if (updatedTabId === tabId && info.status === 'complete' && !settled) {
        settled = true;
        cleanup();
        resolve(true);
      }
    };

    const onRemoved = (removedTabId) => {
      if (removedTabId === tabId && !settled) {
        settled = true;
        cleanup();
        resolve(false);
      }
    };

    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
  });
}

async function reportEvent(apiOrigin, mediaToken, eventType, note, publishedUrl, account) {
  if (!apiOrigin || !mediaToken) {
    return { ok: false, status: 0, error: 'Missing handoff credentials.' };
  }
  try {
    const body = { eventType, note };
    if (publishedUrl) body.publishedUrl = publishedUrl;
    if (account && (account.handle || account.displayName)) {
      body.account = account;
    }
    const res = await fetchWithTimeout(
      `${apiOrigin}/api/extension/handoffs/event`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${mediaToken}`,
        },
        body: JSON.stringify(body),
        cache: 'no-store',
      },
      15000
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: data?.error || `HTTP ${res.status}`,
      };
    }
    return { ok: true, status: res.status };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err?.name === 'AbortError' ? 'Request timed out.' : err?.message || 'Network error reaching PostRouter.',
    };
  }
}

async function executeHandoff({ apiOrigin, token }) {
  prunePendingJobs();
  const cleanOrigin = String(apiOrigin || '').trim().replace(/\/+$/, '');
  if (!isAllowedOrigin(cleanOrigin)) {
    throw new Error('Invalid PostRouter server origin.');
  }
  const cleanToken = String(token || '').trim();
  if (!cleanToken.startsWith('pr_ho_') || cleanToken.length < 12 || cleanToken.length > 200) {
    throw new Error('Invalid handoff token format.');
  }

  // 1. Exchange single-use token atomically for FillPayload + 2-min scoped mediaToken
  const exchangeRes = await fetchWithTimeout(
    `${cleanOrigin}/api/extension/handoffs/exchange`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: cleanToken }),
      cache: 'no-store',
    },
    15000
  );
  const exchangeData = await exchangeRes.json().catch(() => ({}));
  if (!exchangeRes.ok || !exchangeData.payload) {
    throw new Error(exchangeData.error || `Token exchange failed (HTTP ${exchangeRes.status})`);
  }

  const { handoffId, payload, mediaToken, selectors } = exchangeData;
  if (typeof handoffId !== 'string' || typeof mediaToken !== 'string' || !mediaToken) {
    throw new Error('Invalid handoff response from server.');
  }

  // Persist server URL only after a valid token exchange succeeds
  void chrome.storage.local.set({ postrouterOrigin: cleanOrigin });

  // 2. Download real attached image/video bytes before opening the composer tab
  const { files, warnings } = await fetchAttachedMediaFiles(cleanOrigin, payload, mediaToken);

  // 3. Validate composer URL scheme (https only)
  let composerUrl = '';
  try {
    const parsed = new URL(payload.composerUrl);
    if (parsed.protocol !== 'https:') {
      throw new Error('Composer URL must use HTTPS.');
    }
    composerUrl = parsed.toString();
  } catch {
    throw new Error('Invalid composer URL from server.');
  }

  // On Reddit, apply preset community (/r/{sub}/submit or /user/{name}/submit) if configured
  if (payload.platform === 'reddit' && typeof payload.subreddit === 'string' && payload.subreddit.trim()) {
    const cleaned = payload.subreddit.trim().replace(/^\/+/, '').replace(/\/+$/, '');
    const userMatch =
      /^(?:u|user)\/([a-zA-Z0-9_-]{2,50})$/i.exec(cleaned) ||
      /^u_([a-zA-Z0-9_-]{2,50})$/i.exec(cleaned);
    const subMatch = /^(?:r\/)?([a-zA-Z0-9_]{2,50})$/i.exec(cleaned);
    const host = composerUrl.startsWith('https://old.reddit.com')
      ? 'https://old.reddit.com'
      : 'https://www.reddit.com';
    if (userMatch) {
      composerUrl = `${host}/user/${encodeURIComponent(userMatch[1])}/submit`;
    } else if (subMatch) {
      composerUrl = `${host}/r/${encodeURIComponent(subMatch[1])}/submit`;
    }
  }

  // On Bilibili, video/frame only shows an editor after uploading a video file.
  // For text-only or image drafts (no video attached), open Bilibili's Article/Image-Text editor instead.
  if (payload.platform === 'bilibili') {
    const hasVideo = files.some((f) =>
      String(f.mimeType || '').toLowerCase().startsWith('video/')
    );
    if (!hasVideo) {
      composerUrl = 'https://member.bilibili.com/platform/upload/text/edit';
    }
  }

  // 4. Open target platform composer tab and inject declarative filler
  const tab = await chrome.tabs.create({ url: composerUrl, active: true });
  const job = {
    handoffId,
    apiOrigin: cleanOrigin,
    mediaToken,
    payload,
    selectors,
    files,
    warnings,
    createdAt: Date.now(),
  };
  pendingJobs.set(tab.id, job);
  await pruneCaptureJobs();
  await saveCaptureJob(tab.id, { ...job, publishClickedAt: null, captured: false });

  await chrome.storage.session.set({
    lastHandoff: {
      handoffId,
      platform: payload.platform,
      mediaCount: files.length,
      status: 'opening',
      updatedAt: new Date().toISOString(),
    },
  });

  await waitForTabComplete(tab.id, 25000);
  // Allow SPA frameworks (LinkedIn, X, Xiaohongshu, WeChat MP, Bilibili) a moment to hydrate/redirect
  await new Promise((r) => setTimeout(r, 1200));

  // If Bilibili redirected to passport.bilibili.com, prompt the user to sign in first
  if (payload.platform === 'bilibili') {
    try {
      const currentTab = await chrome.tabs.get(tab.id);
      if (currentTab?.url && currentTab.url.includes('passport.bilibili.com')) {
        const msg = 'Please sign in to Bilibili in the opened tab, then click Open & Fill again.';
        await reportEvent(cleanOrigin, mediaToken, 'fill_fallback', msg);
        await chrome.storage.session.set({
          lastHandoff: {
            handoffId,
            platform: payload.platform,
            mediaCount: files.length,
            status: 'fallback',
            note: msg,
            updatedAt: new Date().toISOString(),
          },
        });
        pendingJobs.delete(tab.id);
        return {
          ok: true,
          handoffId,
          platform: payload.platform,
          mediaFetched: files.length,
          warnings: [msg, ...warnings],
        };
      }
    } catch {
      // ignore tab inspect errors and proceed
    }
  }

  // WeChat Official Account lands on /cgi-bin/home?token=... (no editor on screen).
  // When signed in, jump directly to the new article editor in the same tab.
  if (payload.platform === 'wechat_mp') {
    const start = Date.now();
    let editorUrl = null;
    while (Date.now() - start < 4500) {
      try {
        const currentTab = await chrome.tabs.get(tab.id);
        if (currentTab?.url) {
          const currentUrl = new URL(currentTab.url);
          if (currentUrl.hostname === 'mp.weixin.qq.com') {
            if (currentUrl.pathname.startsWith('/cgi-bin/appmsg')) {
              break;
            }
            const token = currentUrl.searchParams.get('token');
            if (token && /^\d+$/.test(token)) {
              editorUrl = `https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit&isNew=1&type=77&createType=0&token=${encodeURIComponent(token)}&lang=zh_CN`;
              break;
            }
          }
        }
      } catch {
        break;
      }
      await new Promise((r) => setTimeout(r, 400));
    }
    if (editorUrl) {
      await chrome.tabs.update(tab.id, { url: editorUrl });
      await waitForTabComplete(tab.id, 25000);
      await new Promise((r) => setTimeout(r, 1500));
    }
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content-filler.js'],
    });
    await chrome.tabs.sendMessage(tab.id, {
      type: 'POSTROUTER_FILL_DRAFT',
      payload: job.payload,
      selectors: job.selectors,
      files: job.files,
      warnings: job.warnings,
    });
  } catch (err) {
    const msg = err?.message || 'Could not inject content script on platform tab.';
    await reportEvent(cleanOrigin, mediaToken, 'fill_fallback', msg);
    await chrome.storage.session.set({
      lastHandoff: {
        handoffId,
        platform: payload.platform,
        mediaCount: files.length,
        status: 'fallback',
        note: msg,
        updatedAt: new Date().toISOString(),
      },
    });
    pendingJobs.delete(tab.id);
    throw new Error(msg);
  }

  return {
    ok: true,
    handoffId,
    platform: payload.platform,
    mediaFetched: files.length,
    warnings,
  };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;
  if (sender?.id && sender.id !== chrome.runtime.id) return false;

  if (message.type === 'POSTROUTER_PING') {
    sendResponse({ ok: true, version: chrome.runtime.getManifest().version });
    return false;
  }

  if (message.type === 'POSTROUTER_START_HANDOFF') {
    if (!isTrustedControlSender(sender)) {
      sendResponse({ ok: false, error: 'Unauthorized sender.' });
      return false;
    }
    executeHandoff({ apiOrigin: message.apiOrigin, token: message.token })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'Handoff failed.' }));
    return true;
  }

  if (message.type === 'POSTROUTER_REDDIT_READ' || message.type === 'POSTROUTER_REDDIT_FILL') {
    if (!isTrustedControlSender(sender)) {
      sendResponse({ ok: false, error: 'Unauthorized sender.' });
      return false;
    }
    (async () => {
      const rawUrl = typeof message.url === 'string' ? message.url.trim() : '';
      let parsed;
      try {
        parsed = new URL(rawUrl);
      } catch {
        return { ok: false, error: 'Invalid Reddit URL.' };
      }
      if (
        parsed.protocol !== 'https:' ||
        (parsed.hostname !== 'www.reddit.com' &&
          parsed.hostname !== 'old.reddit.com' &&
          parsed.hostname !== 'reddit.com')
      ) {
        return { ok: false, error: 'Only https://www.reddit.com and https://old.reddit.com URLs are allowed.' };
      }
      const normalizedUrl =
        parsed.hostname === 'reddit.com'
          ? `https://www.reddit.com${parsed.pathname}${parsed.search}`
          : parsed.toString();

      const waitForTabComplete = (tabId, timeoutMs = 15000) =>
        new Promise((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            chrome.tabs.onUpdated.removeListener(onUpdated);
            clearTimeout(timer);
            resolve();
          };
          const onUpdated = (id, info) => {
            if (id === tabId && info.status === 'complete') finish();
          };
          const timer = setTimeout(finish, timeoutMs);
          chrome.tabs.onUpdated.addListener(onUpdated);
          chrome.tabs.get(tabId, (tab) => {
            if (chrome.runtime.lastError || !tab || tab.status === 'complete') finish();
          });
        });

      const isRead = message.type === 'POSTROUTER_REDDIT_READ';
      const tab = await chrome.tabs.create({ url: normalizedUrl, active: !isRead });
      if (!tab?.id) {
        return { ok: false, error: 'Could not open Reddit tab.' };
      }
      await waitForTabComplete(tab.id);
      await new Promise((r) => setTimeout(r, 900));

      const actionSpec = isRead
        ? { action: 'read' }
        : {
            action: message.mode === 'dm' ? 'fill_dm' : 'fill_comment',
            draft: typeof message.draft === 'string' ? message.draft.slice(0, 8000) : '',
            targetCommentId:
              typeof message.targetCommentId === 'string' ? message.targetCommentId.slice(0, 40) : '',
            promoPolicy:
              typeof message.promoPolicy === 'string' ? message.promoPolicy.slice(0, 40) : '',
            pacingNote:
              typeof message.pacingNote === 'string' ? message.pacingNote.slice(0, 120) : '',
          };

      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: (spec) => {
          window.__postrouterRedditAction = spec;
        },
        args: [actionSpec],
      });
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['reddit-helper.js'],
      });
      if (isRead && message.closeTab !== false) {
        chrome.tabs.remove(tab.id).catch(() => {});
      }
      const out = results?.[0]?.result;
      return out && typeof out === 'object'
        ? out
        : { ok: false, error: 'Reddit helper returned no data.' };
    })()
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'Reddit extension action failed.' }));
    return true;
  }

  if (message.type === 'POSTROUTER_REDDIT_GOOGLE_SEARCH') {
    if (!isTrustedControlSender(sender)) {
      sendResponse({ ok: false, error: 'Unauthorized sender.' });
      return false;
    }
    (async () => {
      const rawUrls = Array.isArray(message.urls) ? message.urls : [];
      const safeUrls = [];
      for (const candidate of rawUrls) {
        if (typeof candidate !== 'string') continue;
        try {
          const parsed = new URL(candidate.trim());
          const q = parsed.searchParams.get('q') || '';
          if (
            parsed.protocol === 'https:' &&
            (parsed.hostname === 'www.google.com' || parsed.hostname === 'google.com') &&
            parsed.pathname === '/search' &&
            /site:reddit\.com/i.test(q)
          ) {
            safeUrls.push(`https://www.google.com/search?${parsed.searchParams.toString()}`);
          }
        } catch {
          // skip invalid URL
        }
        if (safeUrls.length >= 3) break;
      }
      if (safeUrls.length === 0) {
        return { ok: false, error: 'No valid Google site:reddit.com search URL provided.' };
      }

      const waitForTab = (tabId, timeoutMs = 15000) =>
        new Promise((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            chrome.tabs.onUpdated.removeListener(onUpdated);
            clearTimeout(timer);
            resolve();
          };
          const onUpdated = (id, info) => {
            if (id === tabId && info.status === 'complete') finish();
          };
          const timer = setTimeout(finish, timeoutMs);
          chrome.tabs.onUpdated.addListener(onUpdated);
          chrome.tabs.get(tabId, (tab) => {
            if (chrome.runtime.lastError || !tab || tab.status === 'complete') finish();
          });
        });

      const aggregated = [];
      const seenUrls = new Set();
      let rawCount = 0;
      let queriesRun = 0;

      for (let i = 0; i < safeUrls.length; i += 1) {
        if (i > 0) {
          await new Promise((r) => setTimeout(r, 900));
        }
        const searchUrl = safeUrls[i];
        const tab = await chrome.tabs.create({ url: searchUrl, active: false });
        if (!tab?.id) {
          return { ok: false, error: 'Could not open Google search tab.' };
        }
        queriesRun += 1;
        await waitForTab(tab.id);
        await new Promise((r) => setTimeout(r, 800));

        let out = null;
        try {
          const results = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ['google-reddit-search.js'],
          });
          out = results?.[0]?.result || null;
        } catch (err) {
          chrome.tabs.remove(tab.id).catch(() => {});
          return {
            ok: false,
            error: err?.message || 'Could not read Google search results. Reload extension v1.0.69+.',
          };
        }

        if (!out || !out.ok) {
          if (out?.captcha) {
            chrome.tabs.update(tab.id, { active: true }).catch(() => {});
          } else {
            chrome.tabs.remove(tab.id).catch(() => {});
          }
          return {
            ok: false,
            captcha: Boolean(out?.captcha),
            queriesRun,
            error: out?.error || 'Google search returned no readable results.',
          };
        }

        if (message.closeTab !== false) {
          chrome.tabs.remove(tab.id).catch(() => {});
        }
        rawCount += Number(out.rawCount || 0);
        for (const item of Array.isArray(out.results) ? out.results : []) {
          if (!item || typeof item.url !== 'string' || seenUrls.has(item.url)) continue;
          seenUrls.add(item.url);
          aggregated.push(item);
        }
      }

      return {
        ok: true,
        queriesRun,
        rawCount,
        results: aggregated.slice(0, 40),
      };
    })()
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'Google discovery failed.' }));
    return true;
  }

  if (message.type === 'POSTROUTER_FILL_RESULT') {
    prunePendingJobs();
    const tabId = sender.tab?.id;
    const job = tabId != null ? pendingJobs.get(tabId) : null;
    if (job) {
      pendingJobs.delete(tabId);
      const eventType = message.eventType === 'fill_succeeded' ? 'fill_succeeded' : 'fill_fallback';
      const note = typeof message.note === 'string' ? message.note.slice(0, 500) : '';
      void reportEvent(job.apiOrigin, job.mediaToken, eventType, note);
      if (eventType === 'fill_succeeded' && tabId != null) {
        void (async () => {
          const capJob = await getCaptureJob(tabId);
          if (capJob && !capJob.account) {
            const detectedAcc = await extractTabAccount(tabId, capJob.platform || job.payload.platform);
            if (detectedAcc) {
              capJob.account = detectedAcc;
              await saveCaptureJob(tabId, capJob);
            }
          }
        })();
      }
      void chrome.storage.session.set({
        lastHandoff: {
          handoffId: job.handoffId,
          platform: job.payload.platform,
          mediaCount: job.files.length,
          status: eventType === 'fill_succeeded' ? 'filled' : 'fallback',
          note,
          updatedAt: new Date().toISOString(),
        },
      });
    }
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === 'POSTROUTER_PUBLISH_CLICKED') {
    const tabId = sender.tab?.id;
    (async () => {
      const job = await getCaptureJob(tabId);
      if (job && !job.captured) {
        job.publishClickedAt = Date.now();
        if (!job.account) {
          const detectedAcc = await extractTabAccount(tabId, job.platform || job.payload?.platform);
          if (detectedAcc) {
            job.account = detectedAcc;
          }
        }
        await saveCaptureJob(tabId, job);
      }
      sendResponse({ ok: Boolean(job) });
    })();
    return true;
  }

  if (message.type === 'POSTROUTER_PUBLISH_CAPTURED') {
    const tabId = sender.tab?.id;
    (async () => {
      const job = await getCaptureJob(tabId);
      if (!job) {
        sendResponse({
          ok: false,
          error: 'Tracking session expired or was cleared — re-open from PostRouter.',
        });
        return;
      }
      if (typeof message.publishedUrl !== 'string') {
        sendResponse({ ok: false, error: 'Missing published URL.' });
        return;
      }
      const result = await finalizePublishCapture(tabId, job, message.publishedUrl, message.note);
      sendResponse(result);
    })();
    return true;
  }

  if (message.type === 'POSTROUTER_SYNC_ACTIVE_TAB') {
    if (!isTrustedControlSender(sender)) {
      sendResponse({ ok: false, error: 'Unauthorized sender.' });
      return false;
    }
    (async () => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab || tab.id == null || !tab.url || !tab.url.startsWith('https://')) {
          sendResponse({
            ok: false,
            error: 'Open a supported HTTPS platform profile or creator page first.',
          });
          return;
        }
        const results = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['page-sync.js'],
        });
        const extracted = results?.[0]?.result;
        if (!extracted || !extracted.ok) {
          sendResponse({
            ok: false,
            error: extracted?.error || 'Could not read posts from this page.',
          });
          return;
        }
        const items = Array.isArray(extracted.items) ? extracted.items : [];
        const hasAccount = Boolean(
          extracted.account && (extracted.account.handle || extracted.account.displayName)
        );
        if (items.length === 0 && !hasAccount) {
          if (extracted.emptyMessage) {
            sendResponse({
              ok: false,
              platform: extracted.platform,
              error: extracted.emptyMessage,
            });
            return;
          }
          const diagSuffix = extracted.diag ? ` [${extracted.diag}]` : '';
          sendResponse({
            ok: false,
            platform: extracted.platform,
            error: `No account or published posts detected on this ${extracted.platform} page yet. Make sure you are signed in and try again.${diagSuffix}`,
          });
          return;
        }
        const batch = {
          id: `syb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          platform: extracted.platform,
          pageUrl: extracted.pageUrl,
          account: extracted.account || null,
          syncedAt: new Date().toISOString(),
          items,
        };
        const stored = await chrome.storage.local.get([SYNC_BATCHES_KEY]);
        const cutoff = Date.now() - SYNC_BATCH_TTL_MS;
        const existing = Array.isArray(stored?.[SYNC_BATCHES_KEY])
          ? stored[SYNC_BATCHES_KEY].filter(
              (b) => b && b.id && Date.parse(b.syncedAt || '') > cutoff
            )
          : [];
        const nextBatches = [batch, ...existing].slice(0, 12);
        await chrome.storage.local.set({ [SYNC_BATCHES_KEY]: nextBatches });

        // Push immediately to any open signed-in PostRouter tabs (skip /login so batches stay clearly queued)
        let deliveredToTab = false;
        try {
          const prTabs = await chrome.tabs.query({ url: POSTROUTER_TAB_PATTERNS });
          for (const prTab of prTabs) {
            if (prTab.id == null) continue;
            const isLoginTab = typeof prTab.url === 'string' && /\/login(?:[/?#]|$)/i.test(prTab.url);
            if (isLoginTab) continue;
            try {
              await chrome.tabs.sendMessage(prTab.id, {
                type: 'POSTROUTER_PUSH_SYNC_BATCH',
                batches: nextBatches,
              });
              deliveredToTab = true;
            } catch {
              // Tab may not have bridge injected yet
            }
          }
        } catch {
          // ignore query errors
        }

        sendResponse({
          ok: true,
          platform: extracted.platform,
          count: items.length,
          accountOnly: items.length === 0 && hasAccount,
          account: extracted.account || null,
          deliveredToTab,
          queuedTotal: nextBatches.length,
        });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err?.message || 'Failed to sync active tab.',
        });
      }
    })();
    return true;
  }

  if (message.type === 'POSTROUTER_SCAN_OPEN_ACCOUNTS') {
    if (!isTrustedControlSender(sender)) {
      sendResponse({ ok: false, scannedTabs: 0, batches: [], error: 'Unauthorized sender.' });
      return false;
    }
    (async () => {
      try {
        const requestedPlatform =
          typeof message.platform === 'string' && PLATFORM_TAB_PATTERNS[message.platform]
            ? message.platform
            : null;
        const urlPatterns = requestedPlatform
          ? PLATFORM_TAB_PATTERNS[requestedPlatform]
          : Object.values(PLATFORM_TAB_PATTERNS).flat();
        const tabs = await chrome.tabs.query({ url: urlPatterns });
        const batches = [];
        let scannedTabs = 0;

        for (const tab of tabs) {
          if (tab.id == null || !tab.url || !tab.url.startsWith('https://')) continue;
          scannedTabs += 1;
          try {
            await chrome.scripting.executeScript({
              target: { tabId: tab.id },
              func: () => {
                window.__POSTROUTER_SYNC_MODE__ = 'account_only';
              },
            });
            const results = await chrome.scripting.executeScript({
              target: { tabId: tab.id },
              files: ['page-sync.js'],
            });
            const extracted = results?.[0]?.result;
            const acc = extracted?.account;
            if (extracted?.ok && acc && (acc.handle || acc.displayName)) {
              batches.push({
                id: `syb_acc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                platform: extracted.platform,
                pageUrl: extracted.pageUrl,
                account: acc,
                syncedAt: new Date().toISOString(),
                items: [],
              });
            }
          } catch {
            // Skip unloaded/restricted tabs
          }
        }

        if (batches.length > 0 && sender?.tab?.id != null) {
          chrome.tabs.sendMessage(sender.tab.id, {
            type: 'POSTROUTER_PUSH_SYNC_BATCH',
            batches,
          }).catch(() => {});
        }

        sendResponse({
          ok: true,
          scannedTabs,
          detectedCount: batches.length,
          batches,
        });
      } catch (err) {
        sendResponse({
          ok: false,
          scannedTabs: 0,
          batches: [],
          error: err?.message || 'Could not scan open platform tabs.',
        });
      }
    })();
    return true;
  }

  if (message.type === 'POSTROUTER_PULL_SYNC') {
    if (!isTrustedControlSender(sender)) {
      sendResponse({ ok: false, batches: [] });
      return false;
    }
    (async () => {
      try {
        const stored = await chrome.storage.local.get([SYNC_BATCHES_KEY]);
        const cutoff = Date.now() - SYNC_BATCH_TTL_MS;
        const batches = Array.isArray(stored?.[SYNC_BATCHES_KEY])
          ? stored[SYNC_BATCHES_KEY].filter(
              (b) => b && b.id && Date.parse(b.syncedAt || '') > cutoff
            )
          : [];
        sendResponse({ ok: true, batches });
      } catch {
        sendResponse({ ok: false, batches: [] });
      }
    })();
    return true;
  }

  if (message.type === 'POSTROUTER_ACK_SYNC') {
    if (!isTrustedControlSender(sender)) {
      sendResponse({ ok: false });
      return false;
    }
    (async () => {
      try {
        const rawIds = Array.isArray(message.batchIds) ? message.batchIds : [];
        const ids = new Set(
          rawIds.filter((id) => typeof id === 'string' && id.trim().length > 0 && id.length <= 128).slice(0, 50)
        );
        if (ids.size > 0) {
          const stored = await chrome.storage.local.get([SYNC_BATCHES_KEY]);
          const remaining = Array.isArray(stored?.[SYNC_BATCHES_KEY])
            ? stored[SYNC_BATCHES_KEY].filter((b) => b && !ids.has(b.id))
            : [];
          await chrome.storage.local.set({ [SYNC_BATCHES_KEY]: remaining });
        }
        sendResponse({ ok: true });
      } catch {
        sendResponse({ ok: false });
      }
    })();
    return true;
  }

  if (message.type === 'POSTROUTER_OPEN_FEED') {
    if (!isTrustedControlSender(sender)) {
      sendResponse({ ok: false });
      return false;
    }
    (async () => {
      const origin = String(message.apiOrigin || 'https://postrouter.simplecoder.dev').trim().replace(/\/+$/, '');
      const targetUrl = isAllowedOrigin(origin) ? `${origin}/feed` : 'https://postrouter.simplecoder.dev/feed';
      try {
        const stored = await chrome.storage.local.get([SYNC_BATCHES_KEY]);
        const pendingBatches = Array.isArray(stored?.[SYNC_BATCHES_KEY]) ? stored[SYNC_BATCHES_KEY] : [];
        const existingTabs = await chrome.tabs.query({ url: `${new URL(targetUrl).origin}/*` });
        if (existingTabs.length > 0) {
          const feedTab =
            existingTabs.find((t) => typeof t.url === 'string' && /\/feed(?:[/?#]|$)/i.test(t.url)) ||
            existingTabs[0];
          const alreadyOnFeed =
            typeof feedTab.url === 'string' && /\/feed(?:[/?#]|$)/i.test(feedTab.url);
          if (feedTab.id != null) {
            await chrome.tabs.update(
              feedTab.id,
              alreadyOnFeed ? { active: true } : { active: true, url: targetUrl }
            );
            if (feedTab.windowId != null) {
              await chrome.windows.update(feedTab.windowId, { focused: true });
            }
            if (pendingBatches.length > 0 && alreadyOnFeed) {
              chrome.tabs.sendMessage(feedTab.id, {
                type: 'POSTROUTER_PUSH_SYNC_BATCH',
                batches: pendingBatches,
              }).catch(() => {});
            }
          }
        } else {
          await chrome.tabs.create({ url: targetUrl, active: true });
        }
        sendResponse({ ok: true });
      } catch {
        sendResponse({ ok: false });
      }
    })();
    return true;
  }

  if (message.type === 'POSTROUTER_SAVE_ACTIVE_MATERIAL') {
    if (!isTrustedControlSender(sender)) {
      sendResponse({ ok: false, error: 'Unauthorized sender.' });
      return false;
    }
    (async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const result = await saveTabAsMaterial(tab);
      sendResponse(result);
    })();
    return true;
  }

  if (message.type === 'POSTROUTER_PULL_MATERIALS') {
    if (!isTrustedControlSender(sender)) {
      sendResponse({ ok: false, items: [] });
      return false;
    }
    (async () => {
      try {
        const items = await getValidQueuedMaterials();
        sendResponse({ ok: true, items });
      } catch {
        sendResponse({ ok: false, items: [] });
      }
    })();
    return true;
  }

  if (message.type === 'POSTROUTER_ACK_MATERIALS') {
    if (!isTrustedControlSender(sender)) {
      sendResponse({ ok: false });
      return false;
    }
    (async () => {
      try {
        const rawIds = Array.isArray(message.itemIds) ? message.itemIds : [];
        const ids = new Set(
          rawIds.filter((id) => typeof id === 'string' && id.trim().length > 0 && id.length <= 128).slice(0, 50)
        );
        if (ids.size > 0) {
          const existing = await getValidQueuedMaterials();
          const remaining = existing.filter((item) => item && !ids.has(item.id));
          await chrome.storage.local.set({ [MATERIAL_BATCHES_KEY]: remaining });
        }
        sendResponse({ ok: true });
      } catch {
        sendResponse({ ok: false });
      }
    })();
    return true;
  }

  if (message.type === 'POSTROUTER_OPEN_MATERIALS') {
    if (!isTrustedControlSender(sender)) {
      sendResponse({ ok: false });
      return false;
    }
    (async () => {
      const origin = String(message.apiOrigin || 'https://postrouter.simplecoder.dev').trim().replace(/\/+$/, '');
      const targetUrl = isAllowedOrigin(origin) ? `${origin}/materials` : 'https://postrouter.simplecoder.dev/materials';
      try {
        const pendingMaterials = await getValidQueuedMaterials();
        const existingTabs = await chrome.tabs.query({ url: `${new URL(targetUrl).origin}/*` });
        if (existingTabs.length > 0) {
          const matTab =
            existingTabs.find((t) => typeof t.url === 'string' && /\/materials(?:[/?#]|$)/i.test(t.url)) ||
            existingTabs[0];
          const alreadyOnMaterials =
            typeof matTab.url === 'string' && /\/materials(?:[/?#]|$)/i.test(matTab.url);
          if (matTab.id != null) {
            await chrome.tabs.update(
              matTab.id,
              alreadyOnMaterials ? { active: true } : { active: true, url: targetUrl }
            );
            if (matTab.windowId != null) {
              await chrome.windows.update(matTab.windowId, { focused: true });
            }
            if (pendingMaterials.length > 0 && alreadyOnMaterials) {
              chrome.tabs.sendMessage(matTab.id, {
                type: 'POSTROUTER_PUSH_MATERIAL_BATCH',
                items: pendingMaterials,
              }).catch(() => {});
            }
          }
        } else {
          await chrome.tabs.create({ url: targetUrl, active: true });
        }
        sendResponse({ ok: true });
      } catch {
        sendResponse({ ok: false });
      }
    })();
    return true;
  }

  if (message.type === 'POSTROUTER_GET_STATUS') {
    if (!isTrustedControlSender(sender)) {
      sendResponse({ ok: false, lastHandoff: null, queuedSyncCount: 0, queuedMaterialCount: 0 });
      return false;
    }
    (async () => {
      try {
        const data = await chrome.storage.session.get(['lastHandoff']);
        const stored = await chrome.storage.local.get([SYNC_BATCHES_KEY]);
        const queuedSyncCount = Array.isArray(stored?.[SYNC_BATCHES_KEY])
          ? stored[SYNC_BATCHES_KEY].length
          : 0;
        const queuedMaterials = await getValidQueuedMaterials();
        sendResponse({
          ok: true,
          lastHandoff: data?.lastHandoff || null,
          queuedSyncCount,
          queuedMaterialCount: queuedMaterials.length,
        });
      } catch {
        sendResponse({ ok: true, lastHandoff: null, queuedSyncCount: 0, queuedMaterialCount: 0 });
      }
    })();
    return true;
  }

  return false;
});

// Detect post-submit redirects (e.g. Reddit /comments/..., X /status/..., TikTok /@user/video/...)
// ONLY after the user manually clicked Publish/Post in that tab (publishClickedAt within 2 min).
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  const candidateUrl = changeInfo?.url || (changeInfo?.status === 'complete' ? tab?.url : '');
  if (!candidateUrl) return;
  void (async () => {
    const job = await getCaptureJob(tabId);
    if (!job || job.captured || !job.publishClickedAt) return;
    if (Date.now() - job.publishClickedAt > 2 * 60 * 1000) return;
    const platform = job.platform || job.payload?.platform;
    const resolved = resolveCapturedPostUrl(platform, candidateUrl);
    if (resolved) {
      await finalizePublishCapture(
        tabId,
        job,
        resolved,
        `Auto-captured after posting on ${platform}.`
      );
      return;
    }
    // Xiaohongshu often redirects to creator.*/publish/success without putting the note ID in the URL.
    if (
      platform === 'xiaohongshu' &&
      /^https:\/\/creator\.(?:xiaohongshu|rednote)\.com\/publish\/success\b/i.test(candidateUrl)
    ) {
      try {
        const [{ result }] = await chrome.scripting.executeScript({
          target: { tabId },
          func: () => {
            const origin = window.location.hostname.toLowerCase().endsWith('rednote.com')
              ? 'https://www.rednote.com'
              : 'https://www.xiaohongshu.com';
            const links = Array.from(document.querySelectorAll('a[href]'));
            for (const a of links) {
              const raw = a.getAttribute('href') || '';
              try {
                const u = new URL(raw, window.location.origin);
                const h = u.hostname.toLowerCase();
                if (h === 'xhslink.com' && /^\/[A-Za-z0-9]{4,}/.test(u.pathname)) {
                  return u.toString();
                }
                const m = /\/(?:explore|discovery\/item|note)\/([a-zA-Z0-9]{12,})/.exec(u.pathname);
                if (m?.[1]) return `${origin}/explore/${m[1]}`;
                const q = u.searchParams.get('noteId') || u.searchParams.get('note_id');
                if (q && /^[a-zA-Z0-9]{12,}$/.test(q)) return `${origin}/explore/${q}`;
              } catch {
                // ignore
              }
            }
            const nodes = Array.from(
              document.querySelectorAll('[data-note-id], [data-id], [data-impression], [data-row-key]')
            );
            for (const el of nodes) {
              for (const attr of ['data-note-id', 'data-id', 'data-impression', 'data-row-key']) {
                const val = el.getAttribute(attr) || '';
                if (/^[a-f0-9]{24}$/i.test(val.trim())) return `${origin}/explore/${val.trim()}`;
                const m = /"(?:note_?id|target_?id)"\s*:\s*"([a-f0-9]{24})"/i.exec(val);
                if (m?.[1]) return `${origin}/explore/${m[1]}`;
              }
            }
            return null;
          },
        });
        if (result) {
          await finalizePublishCapture(
            tabId,
            job,
            result,
            `Auto-captured from Xiaohongshu publish confirmation.`
          );
        }
      } catch {
        // Ignore script injection errors if tab closed or permission denied
      }
    }
  })();
});

chrome.tabs.onRemoved.addListener((tabId) => {
  pendingJobs.delete(tabId);
  void deleteCaptureJob(tabId);
});

async function getValidQueuedMaterials() {
  try {
    const stored = await chrome.storage.local.get([MATERIAL_BATCHES_KEY]);
    const cutoff = Date.now() - MATERIAL_TTL_MS;
    const raw = Array.isArray(stored?.[MATERIAL_BATCHES_KEY]) ? stored[MATERIAL_BATCHES_KEY] : [];
    return raw.filter((item) => item && item.id && item.sourceUrl && Date.parse(item.clippedAt || '') > cutoff);
  } catch {
    return [];
  }
}

function normalizeMaterialQueueUrl(raw) {
  try {
    const p = new URL(String(raw || '').trim());
    p.hash = '';
    return p.toString().replace(/\/+$/, '').toLowerCase();
  } catch {
    return String(raw || '').trim().toLowerCase();
  }
}

async function saveTabAsMaterial(tab, selectionOverride) {
  try {
    if (
      !tab ||
      tab.id == null ||
      !tab.url ||
      (!tab.url.startsWith('https://') && !tab.url.startsWith('http://'))
    ) {
      return { ok: false, error: 'Open an HTTP or HTTPS post or blog page first.' };
    }
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['material-clip.js'],
    });
    const clipped = results?.[0]?.result;
    if (!clipped || !clipped.ok || !clipped.item) {
      return { ok: false, error: clipped?.error || 'Could not extract content from this page.' };
    }

    const item = { ...clipped.item };
    const cleanOverride = typeof selectionOverride === 'string' ? selectionOverride.trim() : '';
    if (cleanOverride.length >= 15 && (!item.content || cleanOverride.length > item.content.length * 0.25)) {
      item.content = cleanOverride.slice(0, 15000);
      item.excerpt = cleanOverride.slice(0, 400);
    }

    const queuedItem = {
      id: `matq_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      ...item,
      clippedAt: new Date().toISOString(),
    };

    const existing = await getValidQueuedMaterials();
    const normNew = normalizeMaterialQueueUrl(queuedItem.sourceUrl);
    const deduped = existing.filter((m) => normalizeMaterialQueueUrl(m.sourceUrl) !== normNew);
    const nextQueue = [queuedItem, ...deduped].slice(0, 30);
    await chrome.storage.local.set({ [MATERIAL_BATCHES_KEY]: nextQueue });

    let deliveredToTab = false;
    try {
      const prTabs = await chrome.tabs.query({ url: POSTROUTER_TAB_PATTERNS });
      for (const prTab of prTabs) {
        if (prTab.id == null) continue;
        const isLoginTab = typeof prTab.url === 'string' && /\/login(?:[/?#]|$)/i.test(prTab.url);
        if (isLoginTab) continue;
        try {
          await chrome.tabs.sendMessage(prTab.id, {
            type: 'POSTROUTER_PUSH_MATERIAL_BATCH',
            items: nextQueue,
          });
          deliveredToTab = true;
        } catch {
          // Tab may not have bridge injected yet
        }
      }
    } catch {
      // ignore query errors
    }

    return {
      ok: true,
      item: queuedItem,
      deliveredToTab,
      queuedTotal: nextQueue.length,
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Failed to clip this page.',
    };
  }
}

function registerMaterialContextMenu() {
  if (!chrome.contextMenus) return;
  try {
    chrome.contextMenus.removeAll(() => {
      void chrome.runtime.lastError;
      chrome.contextMenus.create(
        {
          id: MATERIAL_CONTEXT_MENU_ID,
          title: 'Save to PostRouter Materials',
          contexts: ['page', 'selection'],
          documentUrlPatterns: ['https://*/*', 'http://*/*'],
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
    });
  } catch {
    // ignore contextMenus setup errors
  }
}

chrome.runtime.onInstalled.addListener(() => {
  registerMaterialContextMenu();
});

chrome.runtime.onStartup.addListener(() => {
  registerMaterialContextMenu();
});

if (chrome.contextMenus?.onClicked) {
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === MATERIAL_CONTEXT_MENU_ID && tab?.id != null) {
      void saveTabAsMaterial(tab, info.selectionText);
    }
  });
}
