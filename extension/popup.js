// PostRouter Open & Fill — Popup Script
const form = document.getElementById('handoff-form');
const originInput = document.getElementById('origin');
const tokenInput = document.getElementById('token');
const submitBtn = document.getElementById('submit-btn');
const statusEl = document.getElementById('status');

function setStatus(text) {
  statusEl.textContent = text;
}

chrome.storage.local.get(['postrouterOrigin']).then((data) => {
  originInput.value = data.postrouterOrigin || 'https://postrouter.simplecoder.dev';
});

chrome.runtime.sendMessage({ type: 'POSTROUTER_GET_STATUS' }, (res) => {
  if (chrome.runtime.lastError || !res?.lastHandoff) return;
  const h = res.lastHandoff;
  setStatus(`Last handoff: ${h.platform} · ${h.status} (${h.mediaCount || 0} media)`);
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const origin = originInput.value.trim().replace(/\/+$/, '');
  const token = tokenInput.value.trim();
  if (!origin || !token) return;

  await chrome.storage.local.set({ postrouterOrigin: origin });
  submitBtn.disabled = true;
  setStatus('Exchanging one-time token and downloading media...');

  chrome.runtime.sendMessage(
    {
      type: 'POSTROUTER_START_HANDOFF',
      apiOrigin: origin,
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
