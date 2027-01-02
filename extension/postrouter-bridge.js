// PostRouter Open & Fill — Web App Bridge Content Script
// Strictly checks event.source === window and event.origin === window.location.origin.
// Never sends tokens to any other origin.

(() => {
  const safeGetVersion = () => {
    try {
      return chrome.runtime.getManifest().version;
    } catch {
      return '';
    }
  };

  const announceReady = () => {
    const version = safeGetVersion();
    if (!version) return;
    window.postMessage(
      {
        type: 'POSTROUTER_EXTENSION_READY',
        version,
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
    if (msg && msg.type === 'POSTROUTER_PUSH_MATERIAL_BATCH' && Array.isArray(msg.items)) {
      window.postMessage(
        {
          type: 'POSTROUTER_MATERIAL_BATCH',
          items: msg.items,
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
      try {
        chrome.runtime.sendMessage({ type: 'POSTROUTER_PING' }, (res) => {
          if (chrome.runtime.lastError || !res?.ok) return;
          const version = res.version || safeGetVersion();
          if (!version) return;
          window.postMessage(
            {
              type: 'POSTROUTER_EXTENSION_READY',
              version,
            },
            window.location.origin
          );
        });
      } catch {
        // extension context invalidated
      }
      return;
    }

    if (data.type === 'POSTROUTER_PULL_SYNC') {
      try {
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
      } catch {
        // extension context invalidated
      }
      return;
    }

    if (data.type === 'POSTROUTER_SCAN_OPEN_ACCOUNTS') {
      try {
        chrome.runtime.sendMessage(
          {
            type: 'POSTROUTER_SCAN_OPEN_ACCOUNTS',
            platform: typeof data.platform === 'string' ? data.platform : undefined,
          },
          (res) => {
            if (chrome.runtime.lastError) {
              window.postMessage(
                {
                  type: 'POSTROUTER_SCAN_ACCOUNTS_RESULT',
                  ok: false,
                  scannedTabs: 0,
                  detectedCount: 0,
                  error: chrome.runtime.lastError.message || 'Extension communication failed.',
                },
                window.location.origin
              );
              return;
            }
            window.postMessage(
              {
                type: 'POSTROUTER_SCAN_ACCOUNTS_RESULT',
                ok: Boolean(res?.ok),
                scannedTabs: res?.scannedTabs ?? 0,
                detectedCount: res?.detectedCount ?? 0,
                error: res?.error,
              },
              window.location.origin
            );
          }
        );
      } catch {
        window.postMessage(
          {
            type: 'POSTROUTER_SCAN_ACCOUNTS_RESULT',
            ok: false,
            scannedTabs: 0,
            detectedCount: 0,
            error: 'Extension was reloaded — refresh this page and try again.',
          },
          window.location.origin
        );
      }
      return;
    }

    if (data.type === 'POSTROUTER_ACK_SYNC' && Array.isArray(data.batchIds)) {
      const safeIds = data.batchIds
        .filter((id) => typeof id === 'string' && id.trim().length > 0 && id.length <= 128)
        .slice(0, 50);
      if (safeIds.length === 0) return;
      try {
        chrome.runtime.sendMessage(
          { type: 'POSTROUTER_ACK_SYNC', batchIds: safeIds },
          () => {
            void chrome.runtime.lastError;
          }
        );
      } catch {
        // extension context invalidated
      }
      return;
    }

    if (data.type === 'POSTROUTER_PULL_MATERIALS') {
      try {
        chrome.runtime.sendMessage({ type: 'POSTROUTER_PULL_MATERIALS' }, (res) => {
          if (chrome.runtime.lastError || !res?.ok) return;
          window.postMessage(
            {
              type: 'POSTROUTER_MATERIAL_BATCH',
              items: Array.isArray(res.items) ? res.items : [],
            },
            window.location.origin
          );
        });
      } catch {
        // extension context invalidated
      }
      return;
    }

    if (data.type === 'POSTROUTER_ACK_MATERIALS' && Array.isArray(data.itemIds)) {
      const safeIds = data.itemIds
        .filter((id) => typeof id === 'string' && id.trim().length > 0 && id.length <= 128)
        .slice(0, 50);
      if (safeIds.length === 0) return;
      try {
        chrome.runtime.sendMessage(
          { type: 'POSTROUTER_ACK_MATERIALS', itemIds: safeIds },
          () => {
            void chrome.runtime.lastError;
          }
        );
      } catch {
        // extension context invalidated
      }
      return;
    }

    if (data.type === 'POSTROUTER_HANDOFF') {
      const token = typeof data.token === 'string' ? data.token.trim() : '';
      if (!token.startsWith('pr_ho_') || token.length < 12 || token.length > 200) {
        window.postMessage(
          { type: 'POSTROUTER_HANDOFF_RESULT', ok: false, error: 'Invalid handoff token.' },
          window.location.origin
        );
        return;
      }

      try {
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
      } catch {
        window.postMessage(
          {
            type: 'POSTROUTER_HANDOFF_RESULT',
            ok: false,
            error: 'Extension was reloaded — refresh this page and try again.',
          },
          window.location.origin
        );
      }
      return;
    }

    if (data.type === 'POSTROUTER_REDDIT_READ') {
      const requestId = typeof data.requestId === 'string' ? data.requestId : '';
      const url = typeof data.url === 'string' ? data.url.trim() : '';
      try {
        chrome.runtime.sendMessage(
          {
            type: 'POSTROUTER_REDDIT_READ',
            url,
            closeTab: data.closeTab !== false,
          },
          (res) => {
            if (chrome.runtime.lastError) {
              window.postMessage(
                {
                  type: 'POSTROUTER_REDDIT_READ_RESULT',
                  requestId,
                  ok: false,
                  error: chrome.runtime.lastError.message || 'Extension communication failed.',
                },
                window.location.origin
              );
              return;
            }
            window.postMessage(
              {
                type: 'POSTROUTER_REDDIT_READ_RESULT',
                requestId,
                ...(res && typeof res === 'object' ? res : { ok: false, error: 'No snapshot returned.' }),
              },
              window.location.origin
            );
          }
        );
      } catch {
        window.postMessage(
          {
            type: 'POSTROUTER_REDDIT_READ_RESULT',
            requestId,
            ok: false,
            error: 'Extension was reloaded — refresh this page and try again.',
          },
          window.location.origin
        );
      }
      return;
    }

    if (data.type === 'POSTROUTER_REDDIT_FILL') {
      const requestId = typeof data.requestId === 'string' ? data.requestId : '';
      try {
        chrome.runtime.sendMessage(
          {
            type: 'POSTROUTER_REDDIT_FILL',
            url: typeof data.url === 'string' ? data.url.trim() : '',
            mode: data.mode === 'dm' ? 'dm' : 'comment',
            draft: typeof data.draft === 'string' ? data.draft : '',
            targetCommentId: typeof data.targetCommentId === 'string' ? data.targetCommentId : '',
            promoPolicy: typeof data.promoPolicy === 'string' ? data.promoPolicy : '',
            pacingNote: typeof data.pacingNote === 'string' ? data.pacingNote : '',
          },
          (res) => {
            if (chrome.runtime.lastError) {
              window.postMessage(
                {
                  type: 'POSTROUTER_REDDIT_FILL_RESULT',
                  requestId,
                  ok: false,
                  error: chrome.runtime.lastError.message || 'Extension communication failed.',
                },
                window.location.origin
              );
              return;
            }
            window.postMessage(
              {
                type: 'POSTROUTER_REDDIT_FILL_RESULT',
                requestId,
                ...(res && typeof res === 'object' ? res : { ok: false, error: 'Fill failed.' }),
              },
              window.location.origin
            );
          }
        );
      } catch {
        window.postMessage(
          {
            type: 'POSTROUTER_REDDIT_FILL_RESULT',
            requestId,
            ok: false,
            error: 'Extension was reloaded — refresh this page and try again.',
          },
          window.location.origin
        );
      }
    }

    if (data.type === 'POSTROUTER_REDDIT_GOOGLE_SEARCH') {
      const requestId = typeof data.requestId === 'string' ? data.requestId : '';
      const urls = Array.isArray(data.urls)
        ? data.urls.filter((u) => typeof u === 'string').slice(0, 3)
        : [];
      try {
        chrome.runtime.sendMessage(
          {
            type: 'POSTROUTER_REDDIT_GOOGLE_SEARCH',
            urls,
            closeTab: data.closeTab !== false,
          },
          (res) => {
            if (chrome.runtime.lastError) {
              window.postMessage(
                {
                  type: 'POSTROUTER_REDDIT_GOOGLE_SEARCH_RESULT',
                  requestId,
                  ok: false,
                  error: chrome.runtime.lastError.message || 'Extension communication failed.',
                },
                window.location.origin
              );
              return;
            }
            window.postMessage(
              {
                type: 'POSTROUTER_REDDIT_GOOGLE_SEARCH_RESULT',
                requestId,
                ...(res && typeof res === 'object' ? res : { ok: false, error: 'Google search returned no data.' }),
              },
              window.location.origin
            );
          }
        );
      } catch {
        window.postMessage(
          {
            type: 'POSTROUTER_REDDIT_GOOGLE_SEARCH_RESULT',
            requestId,
            ok: false,
            error: 'Extension was reloaded — refresh this page and try again.',
          },
          window.location.origin
        );
      }
    }
  });
})();
