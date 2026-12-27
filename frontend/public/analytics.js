// Umami helpers shared by the 3D site and /about/. Loaded only when analytics is on (see seo.ts).
// To leave your own visits out, run once in the browser console: localStorage.setItem('umami.disabled', 1)
(function () {
  var sentPageview = false;

  // Umami calls this with everything it is about to send. The site rewrites its own address while
  // you use it (#projects, ?role=...), so only the first pageview counts, and the role someone
  // typed into the CV tool is never sent.
  window.portfolioBeforeSend = function (type, payload) {
    if (type === 'event' && !payload.name) {
      if (sentPageview) return null;
      sentPageview = true;
    }
    if (payload.url) {
      var url = new URL(payload.url, location.href);
      url.searchParams.delete('role');
      payload.url = url.toString();
    }
    return payload;
  };

  // Clicks that matter: contact, profiles, project links and the CV file.
  function onClick(e) {
    if (e.type === 'auxclick' && e.button !== 1) return;
    var a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a || !window.umami) return;
    var url = new URL(a.href, location.href);
    var host = url.hostname.replace(/^www\./, '');
    if (url.protocol === 'mailto:') umami.track('contact-email');
    else if (url.pathname.indexOf('/api/cv/pdf') === 0) umami.track(url.searchParams.has('download') ? 'cv-download' : 'cv-open-pdf');
    else if (url.origin === location.origin || !/^https?:$/.test(url.protocol)) return;
    else if (host === 'linkedin.com') umami.track('open-linkedin');
    else if (host === 'github.com') umami.track('open-github', { path: url.pathname });
    else umami.track('open-link', { host: host });
  }
  document.addEventListener('click', onClick, true);
  document.addEventListener('auxclick', onClick, true);
})();
