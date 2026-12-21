/* Cookieless public GitHub Pages visit counter beacon (no-op on self-hosted servers) */
(function () {
  if (location.hostname !== 'mjqsk.github.io') return;
  if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) return;
  var ENDPOINT = 'https://pdf-ofd-pro-counter-388556004491.us-central1.run.app/hit';
  var PROJECT = 'marketarena';
  var params = new URLSearchParams(location.search);
  if (params.get('exclude_me') === '1') { try { localStorage.setItem('lt_ignore', '1'); } catch (e) {} return; }
  if (params.get('exclude_me') === '0') { try { localStorage.removeItem('lt_ignore'); } catch (e) {} }
  try { if (localStorage.getItem('lt_ignore') === '1' || localStorage.getItem('pdfofd_ignore') === '1') return; } catch (e) {}

  var ua = navigator.userAgent || '';
  var device = /MicroMessenger/i.test(ua) ? 'wechat'
    : /HarmonyOS|OpenHarmony/i.test(ua) ? 'harmonyos'
    : /CrOS/i.test(ua) ? 'chromebook'
    : /iPhone|iPad|iPod/i.test(ua) ? 'ios'
    : /Android/i.test(ua) ? 'android'
    : /Mac OS X|Macintosh/i.test(ua) ? 'mac'
    : /Windows/i.test(ua) ? 'windows'
    : /Linux/i.test(ua) ? 'linux' : 'other';

  var src = (params.get('src') || '').trim().toLowerCase();
  if (!src && document.referrer) {
    try {
      var h = new URL(document.referrer).hostname.replace(/^www\./, '');
      if (h && h !== location.hostname) src = h.split('.')[0];
    } catch (e) {}
  }
  src = src || 'direct';

  function currentLang() {
    return (document.documentElement.lang || navigator.language || 'en').toLowerCase();
  }

  function ping(payload) {
    fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true
    }).catch(function () {});
  }

  function sendVisit() {
    ping({ project: PROJECT, type: 'visit', src: src, device: device, lang: currentLang() });
  }
  if (document.readyState === 'complete') { sendVisit(); }
  else { window.addEventListener('load', sendVisit, { once: true }); }
})();
