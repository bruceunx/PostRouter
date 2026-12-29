(function () {
  'use strict';

  var script = document.currentScript;
  if (!script) return;
  var siteKey = (script.getAttribute('data-site') || '').trim();
  if (!/^pr_[a-f0-9]{12,32}$/.test(siteKey)) return;
  if (navigator.doNotTrack === '1' || window.doNotTrack === '1') return;

  var endpoint = script.getAttribute('data-api');
  if (!endpoint) {
    try {
      endpoint = new URL('/api/analytics/collect', script.src).toString();
    } catch {
      return;
    }
  }

  function randomId() {
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      var arr = new Uint8Array(12);
      window.crypto.getRandomValues(arr);
      var out = '';
      for (var i = 0; i < arr.length; i++) {
        out += ('0' + arr[i].toString(16)).slice(-2);
      }
      return out;
    }
    return String(Date.now()) + Math.random().toString(36).slice(2, 12);
  }

  function getSessionId() {
    var key = '__pr_sid';
    try {
      var existing = sessionStorage.getItem(key);
      if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) return existing;
      var next = randomId();
      sessionStorage.setItem(key, next);
      return next;
    } catch {
      return randomId();
    }
  }

  var sessionId = getSessionId();
  var currentEventId = '';
  var currentPath = '';
  var activeMs = 0;
  var visibleSince = document.visibilityState === 'visible' ? Date.now() : 0;
  var lastSentSec = 0;
  var initialReferrer = document.referrer || '';

  function send(payload) {
    var body = JSON.stringify(payload);
    try {
      if (navigator.sendBeacon && payload.t === 'd') {
        var blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
        if (navigator.sendBeacon(endpoint, blob)) return;
      }
    } catch {
      // fall through to fetch
    }
    try {
      fetch(endpoint, {
        method: 'POST',
        body: body,
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        keepalive: true,
        credentials: 'omit',
        mode: 'cors',
      }).catch(function () {});
    } catch {
      // ignore network errors
    }
  }

  function getElapsedSec() {
    var total = activeMs;
    if (visibleSince > 0) total += Math.max(0, Date.now() - visibleSince);
    return Math.min(7200, Math.round(total / 1000));
  }

  function flushDuration(force) {
    if (!currentEventId) return;
    var sec = getElapsedSec();
    if (sec <= lastSentSec && !force) return;
    if (sec < 1) return;
    lastSentSec = sec;
    send({
      t: 'd',
      k: siteKey,
      e: currentEventId,
      s: sessionId,
      p: currentPath,
      d: sec,
      w: window.innerWidth || 0,
    });
  }

  function trackPageview(isInitial) {
    var nextPath = window.location.pathname || '/';
    if (!isInitial && nextPath === currentPath) return;
    if (currentEventId) flushDuration(false);

    currentEventId = randomId();
    currentPath = nextPath;
    activeMs = 0;
    lastSentSec = 0;
    visibleSince = document.visibilityState === 'visible' ? Date.now() : 0;

    send({
      t: 'p',
      k: siteKey,
      e: currentEventId,
      s: sessionId,
      p: currentPath,
      r: isInitial ? initialReferrer : '',
      d: 0,
      w: window.innerWidth || 0,
    });
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      if (visibleSince > 0) {
        activeMs += Math.max(0, Date.now() - visibleSince);
        visibleSince = 0;
      }
      flushDuration(false);
    } else if (visibleSince === 0) {
      visibleSince = Date.now();
    }
  });

  window.addEventListener('pagehide', function () {
    if (visibleSince > 0) {
      activeMs += Math.max(0, Date.now() - visibleSince);
      visibleSince = 0;
    }
    flushDuration(false);
  });

  // Track SPA client-side route transitions
  var origPush = history.pushState;
  if (typeof origPush === 'function') {
    history.pushState = function () {
      var res = origPush.apply(this, arguments);
      setTimeout(function () { trackPageview(false); }, 0);
      return res;
    };
  }
  var origReplace = history.replaceState;
  if (typeof origReplace === 'function') {
    history.replaceState = function () {
      var res = origReplace.apply(this, arguments);
      setTimeout(function () { trackPageview(false); }, 0);
      return res;
    };
  }
  window.addEventListener('popstate', function () {
    trackPageview(false);
  });

  // Periodic gentle heartbeat only while tab is actively visible (every 30s)
  setInterval(function () {
    if (document.visibilityState === 'visible') {
      flushDuration(false);
    }
  }, 30000);

  trackPageview(true);
})();
