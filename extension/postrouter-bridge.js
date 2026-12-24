// PostRouter Open & Fill — Web App Bridge Content Script
// Strictly checks event.source === window and event.origin === window.location.origin.
// Never sends tokens to any other origin.

(() => {
  const announceReady = () => {
    window.postMessage(
      {
        type: 'POSTROUTER_EXTENSION_READY',
        version: chrome.runtime.getManifest().version,
      },
      window.location.origin
    );
  };

  announceReady();

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'POSTROUTER_PUSH_SYNC_BATCH' && Array.isArray(msg.batches)) {
      window.postMessage(
        {
          type: 'POSTROUTER_SYNC_BATCH',
          batches: msg.batches,
        },
        window.location.origin
      );
    }
  });

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) {
      return;
    }
    const data = event.data;
    if (!data || typeof data !== 'object') return;

    if (data.type === 'POSTROUTER_PING') {
      chrome.runtime.sendMessage({ type: 'POSTROUTER_PING' }, (res) => {
        if (chrome.runtime.lastError || !res?.ok) return;
        window.postMessage(
          {
            type: 'POSTROUTER_EXTENSION_READY',
            version: res.version || chrome.runtime.getManifest().version,
          },
          window.location.origin
        );
      });
      return;
    }

    if (data.type === 'POSTROUTER_PULL_SYNC') {
      chrome.runtime.sendMessage({ type: 'POSTROUTER_PULL_SYNC' }, (res) => {
        if (chrome.runtime.lastError || !res?.ok) return;
        window.postMessage(
          {
            type: 'POSTROUTER_SYNC_BATCH',
            batches: Array.isArray(res.batches) ? res.batches : [],
            manual: Boolean(data.manual),
          },
          window.location.origin
        );
      });
      return;
    }

    if (data.type === 'POSTROUTER_ACK_SYNC' && Array.isArray(data.batchIds)) {
      chrome.runtime.sendMessage({
        type: 'POSTROUTER_ACK_SYNC',
        batchIds: data.batchIds,
      });
      return;
    }

    if (data.type === 'POSTROUTER_HANDOFF') {
      const token = typeof data.token === 'string' ? data.token.trim() : '';
      if (!token.startsWith('pr_ho_')) {
        window.postMessage(
          { type: 'POSTROUTER_HANDOFF_RESULT', ok: false, error: 'Invalid handoff token.' },
          window.location.origin
        );
        return;
      }

      chrome.runtime.sendMessage(
        {
          type: 'POSTROUTER_START_HANDOFF',
          apiOrigin: window.location.origin,
          token,
        },
        (res) => {
          if (chrome.runtime.lastError) {
            window.postMessage(
              {
                type: 'POSTROUTER_HANDOFF_RESULT',
                ok: false,
                error: chrome.runtime.lastError.message || 'Extension communication failed.',
              },
              window.location.origin
            );
            return;
          }
          window.postMessage(
            {
              type: 'POSTROUTER_HANDOFF_RESULT',
              ok: Boolean(res?.ok),
              handoffId: res?.handoffId,
              mediaFetched: res?.mediaFetched ?? 0,
              warnings: res?.warnings ?? [],
              error: res?.error,
            },
            window.location.origin
          );
        }
      );
    }
  });
})();
