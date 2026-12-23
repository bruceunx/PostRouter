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

chrome.storage.local.get(['postrouterOrigin']).then((data) => {
  const valid = normalizeOrigin(data.postrouterOrigin);
  renderOrigin(valid || DEFAULT_ORIGIN);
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

chrome.runtime.sendMessage({ type: 'POSTROUTER_GET_STATUS' }, (res) => {
  if (chrome.runtime.lastError || !res?.lastHandoff) return;
  const h = res.lastHandoff;
  setStatus(`Last handoff: ${h.platform} · ${h.status} (${h.mediaCount || 0} media)`);
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const token = tokenInput.value.trim();
  if (!savedOrigin || !token) return;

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
