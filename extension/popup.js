// PostRouter Open & Fill — Popup Script
const DEFAULT_ORIGIN = 'https://postrouter.simplecoder.dev';

const form = document.getElementById('handoff-form');
const originDisplay = document.getElementById('origin-display');
const toggleSettingsBtn = document.getElementById('toggle-settings-btn');
const settingsPanel = document.getElementById('settings-panel');
const originInput = document.getElementById('origin-input');
const saveOriginBtn = document.getElementById('save-origin-btn');
const cancelOriginBtn = document.getElementById('cancel-origin-btn');
const tokenInput = document.getElementById('token');
const submitBtn = document.getElementById('submit-btn');
const statusEl = document.getElementById('status');

let savedOrigin = DEFAULT_ORIGIN;

function setStatus(text) {
  statusEl.textContent = text;
}

function normalizeOrigin(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:') {
      return parsed.origin;
    }
    if (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

function renderOrigin(origin) {
  savedOrigin = origin;
  originDisplay.textContent = origin;
  originDisplay.title = origin;
}

function setSettingsOpen(open) {
  settingsPanel.hidden = !open;
  toggleSettingsBtn.textContent = open ? 'Close' : 'Change';
  if (open) {
    originInput.value = savedOrigin;
    originInput.focus();
  }
}

chrome.storage.local.get(['postrouterOrigin'])
  .then((data) => {
    const valid = normalizeOrigin(data?.postrouterOrigin);
    renderOrigin(valid || DEFAULT_ORIGIN);
  })
  .catch(() => {
    renderOrigin(DEFAULT_ORIGIN);
  });

toggleSettingsBtn.addEventListener('click', () => {
  setSettingsOpen(settingsPanel.hidden);
});

cancelOriginBtn.addEventListener('click', () => {
  setSettingsOpen(false);
});

saveOriginBtn.addEventListener('click', async () => {
  const normalized = normalizeOrigin(originInput.value);
  if (!normalized) {
    setStatus('Enter a valid HTTPS PostRouter URL (or http://localhost:3000 for local dev).');
    return;
  }
  await chrome.storage.local.set({ postrouterOrigin: normalized });
  renderOrigin(normalized);
  setSettingsOpen(false);
  setStatus(`Saved server URL: ${normalized}`);
});

const materialTargetEl = document.getElementById('material-target');
const saveMaterialBtn = document.getElementById('save-material-btn');
const openMaterialsBtn = document.getElementById('open-materials-btn');
const syncPlatformEl = document.getElementById('sync-platform');
const syncPageBtn = document.getElementById('sync-page-btn');
const openFeedBtn = document.getElementById('open-feed-btn');

const PLATFORM_NAMES = {
  x: 'X (Twitter)',
  linkedin: 'LinkedIn',
  facebook: 'Facebook',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  reddit: 'Reddit',
  xiaohongshu: 'Xiaohongshu',
  douyin: 'Douyin',
  bilibili: 'Bilibili',
  wechat_mp: 'WeChat MP',
};

function detectPlatformFromUrl(urlStr) {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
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
  } catch {
    return null;
  }
}

chrome.tabs.query({ active: true, currentWindow: true })
  .then((tabs) => {
    const activeUrl = tabs?.[0]?.url || '';
    const isHttps = activeUrl.startsWith('https://');
    const isWebPage = isHttps || activeUrl.startsWith('http://');
    const detected = isHttps ? detectPlatformFromUrl(activeUrl) : null;

    if (isWebPage) {
      let hostLabel = 'Web Page';
      try {
        hostLabel = new URL(activeUrl).hostname.replace(/^www\./, '');
      } catch {
        // ignore
      }
      materialTargetEl.textContent = detected
        ? `${PLATFORM_NAMES[detected]} · Ready to save`
        : `${hostLabel} · Blog / Web`;
      saveMaterialBtn.disabled = false;
    } else {
      materialTargetEl.textContent = 'Open an HTTP/HTTPS post or blog';
      saveMaterialBtn.disabled = true;
    }

    if (detected) {
      syncPlatformEl.textContent = `Detected: ${PLATFORM_NAMES[detected]}`;
      syncPageBtn.disabled = false;
    } else {
      syncPlatformEl.textContent = activeUrl.startsWith('http://')
        ? 'Requires an HTTPS platform page'
        : 'Open a supported platform page';
      syncPageBtn.disabled = true;
    }
  })
  .catch(() => {
    materialTargetEl.textContent = 'Open an HTTP/HTTPS post or blog';
    saveMaterialBtn.disabled = true;
    syncPlatformEl.textContent = 'Open a supported platform page';
    syncPageBtn.disabled = true;
  });

chrome.runtime.sendMessage({ type: 'POSTROUTER_GET_STATUS' }, (res) => {
  if (chrome.runtime.lastError || !res) return;
  if (res.queuedMaterialCount > 0) {
    setStatus(`${res.queuedMaterialCount} material(s) queued — click Open Saved Materials to import.`);
    return;
  }
  if (res.queuedSyncCount > 0) {
    setStatus(`${res.queuedSyncCount} sync batch(es) queued — click Open PostRouter Feed to import.`);
    return;
  }
  if (!res.lastHandoff) return;
  const h = res.lastHandoff;
  setStatus(`Last handoff: ${h.platform} · ${h.status} (${h.mediaCount || 0} media)`);
});

saveMaterialBtn.addEventListener('click', () => {
  saveMaterialBtn.disabled = true;
  setStatus('Clipping post or article content...');
  chrome.runtime.sendMessage({ type: 'POSTROUTER_SAVE_ACTIVE_MATERIAL' }, (res) => {
    saveMaterialBtn.disabled = false;
    if (chrome.runtime.lastError) {
      setStatus(`Save error: ${chrome.runtime.lastError.message}`);
      return;
    }
    if (!res?.ok) {
      setStatus(res?.error || 'Could not save this page as Material.');
      return;
    }
    const titlePreview = (res.item?.title || 'Page').slice(0, 48);
    if (res.deliveredToTab) {
      setStatus(`Saved "${titlePreview}" directly to PostRouter Materials.`);
    } else {
      setStatus(`Queued "${titlePreview}". Click Open Saved Materials to view.`);
    }
  });
});

openMaterialsBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'POSTROUTER_OPEN_MATERIALS', apiOrigin: savedOrigin }, (res) => {
    if (chrome.runtime.lastError || !res?.ok) {
      setStatus(chrome.runtime.lastError?.message || 'Could not open PostRouter Materials.');
    }
  });
});

syncPageBtn.addEventListener('click', () => {
  syncPageBtn.disabled = true;
  setStatus('Reading visible posts from this page...');
  chrome.runtime.sendMessage({ type: 'POSTROUTER_SYNC_ACTIVE_TAB' }, (res) => {
    syncPageBtn.disabled = false;
    if (chrome.runtime.lastError) {
      setStatus(`Sync error: ${chrome.runtime.lastError.message}`);
      return;
    }
    if (!res?.ok) {
      setStatus(res?.error || 'No posts found to sync on this page.');
      return;
    }
    const label = PLATFORM_NAMES[res.platform] || res.platform;
    if (res.accountOnly) {
      const acctLabel = res.account?.handle || res.account?.displayName || '';
      if (res.deliveredToTab) {
        setStatus(`Synced ${label} account (${acctLabel}) directly to PostRouter.`);
      } else {
        setStatus(`Queued ${label} account (${acctLabel}). Click Open PostRouter Feed to apply.`);
      }
    } else if (res.deliveredToTab) {
      setStatus(`Synced ${res.count} ${label} post(s) directly to your open PostRouter tab.`);
    } else {
      setStatus(`Queued ${res.count} ${label} post(s). Click Open PostRouter Feed to import them.`);
    }
  });
});

openFeedBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'POSTROUTER_OPEN_FEED', apiOrigin: savedOrigin }, (res) => {
    if (chrome.runtime.lastError || !res?.ok) {
      setStatus(chrome.runtime.lastError?.message || 'Could not open PostRouter feed tab.');
    }
  });
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const token = tokenInput.value.trim();
  if (!savedOrigin || !token) return;
  if (!token.startsWith('pr_ho_') || token.length < 12 || token.length > 200) {
    setStatus('Enter a valid one-time handoff token starting with pr_ho_.');
    return;
  }

  submitBtn.disabled = true;
  setStatus('Exchanging one-time token and downloading media...');

  chrome.runtime.sendMessage(
    {
      type: 'POSTROUTER_START_HANDOFF',
      apiOrigin: savedOrigin,
      token,
    },
    (res) => {
      submitBtn.disabled = false;
      if (chrome.runtime.lastError) {
        setStatus(`Error: ${chrome.runtime.lastError.message}`);
        return;
      }
      if (!res?.ok) {
        setStatus(`Error: ${res?.error || 'Could not start handoff.'}`);
        return;
      }
      tokenInput.value = '';
      setStatus(`Opened ${res.platform} composer with ${res.mediaFetched || 0} media file(s).`);
    }
  );
});
