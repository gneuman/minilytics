/*! Minilytics tracker — <script defer data-website-id="SITE_ID" src="https://YOUR-HOST/js/script.js"></script> */
(function () {
  'use strict';
  var w = window, d = document, loc = w.location, nav = w.navigator;
  var script = d.currentScript;
  if (!script) return;

  var siteId = script.getAttribute('data-website-id');
  var endpoint = script.getAttribute('data-api') || new URL(script.src).origin + '/api/event';
  var allowLocal = script.hasAttribute('data-allow-localhost');
  var cookieDomain = script.getAttribute('data-domain');
  var VID = 'ml_vid', SID = 'ml_sid', YEAR = 31536000, SESSION = 1800;

  var queued = (w.minilytics && w.minilytics.q) || [];
  function noop() {}

  // Opt yourself out: visit any page with ?ml_ignore=true (undo with ?ml_ignore=false).
  try {
    var ig = new URLSearchParams(loc.search).get('ml_ignore');
    if (ig === 'true') localStorage.setItem('ml_ignore', '1');
    if (ig === 'false') localStorage.removeItem('ml_ignore');
  } catch (e) {}
  var ignored = false;
  try { ignored = localStorage.getItem('ml_ignore') === '1'; } catch (e) {}
  var local = /^(localhost|127\.|0\.0\.0\.0|\[::1\]|.*\.local$)/.test(loc.hostname) || loc.protocol === 'file:';
  if (!siteId || ignored || nav.webdriver || (local && !allowLocal)) {
    w.minilytics = noop;
    w.minilytics.attribution = function () { return {}; };
    w.minilytics.firstTouch = function () { return {}; };
    return;
  }

  // ---- cookies (first-party, shared across subdomains so app.site.com and site.com are one visitor)
  function readCookie(name) {
    var m = d.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : null;
  }
  function rootDomain() {
    if (cookieDomain) return cookieDomain;
    var parts = loc.hostname.split('.');
    if (parts.length < 2 || /^\d+$/.test(parts[parts.length - 1])) return null;
    for (var i = parts.length - 2; i >= 0; i--) {
      var cand = parts.slice(i).join('.');
      d.cookie = 'ml_t=1; path=/; domain=' + cand + '; SameSite=Lax';
      if (readCookie('ml_t')) {
        d.cookie = 'ml_t=; path=/; domain=' + cand + '; max-age=0';
        return cand;
      }
    }
    return null;
  }
  var domain = rootDomain();
  function writeCookie(name, value, maxAge) {
    d.cookie = name + '=' + encodeURIComponent(value) + '; path=/; max-age=' + maxAge + '; SameSite=Lax' +
      (domain ? '; domain=' + domain : '') + (loc.protocol === 'https:' ? '; Secure' : '');
  }
  function uuid() {
    if (w.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 3) | 8).toString(16);
    });
  }
  function ids() {
    var vid = readCookie(VID) || uuid();
    var sid = readCookie(SID) || uuid();
    writeCookie(VID, vid, YEAR);
    writeCookie(SID, sid, SESSION); // sliding 30 minute session
    return { vid: vid, sid: sid };
  }

  // ---- transport
  // Personal data in URLs (e.g. ?email= on a payment return page) never leaves the browser.
  var PRIVATE_PARAM = /^(e-?mail|name|phone|password|pass|token|access_token|id_token|auth|code|secret|key|api_key|license_key|license)$/i;
  function cleanUrl(href) {
    try {
      var u = new URL(href);
      var drop = [];
      u.searchParams.forEach(function (_, k) { if (PRIVATE_PARAM.test(k)) drop.push(k); });
      for (var i = 0; i < drop.length; i++) u.searchParams.delete(drop[i]);
      return u.toString();
    } catch (e) { return href; }
  }
  function send(type, extra, beacon) {
    var id = ids();
    var body = { w: siteId, t: type, u: cleanUrl(loc.href), vid: id.vid, sid: id.sid, sw: w.screen ? screen.width : 0 };
    for (var k in extra) if (extra[k] !== undefined) body[k] = extra[k];
    var json = JSON.stringify(body);
    // text/plain keeps this a "simple" request: no CORS preflight, works with sendBeacon.
    if (beacon && nav.sendBeacon) {
      try { if (nav.sendBeacon(endpoint, new Blob([json], { type: 'text/plain' }))) return; } catch (e) {}
    }
    try {
      fetch(endpoint, { method: 'POST', body: json, keepalive: true, credentials: 'omit', headers: { 'Content-Type': 'text/plain' } }).catch(noop);
    } catch (e) {}
  }

  // ---- engaged time (only while the tab is visible)
  var visibleSince = d.visibilityState === 'visible' ? Date.now() : 0;
  var pending = 0, pings = 0;
  function flushTime(beacon) {
    if (visibleSince) { pending += Date.now() - visibleSince; visibleSince = d.visibilityState === 'visible' ? Date.now() : 0; }
    if (pending >= 1000) { send('ping', { d: Math.round(pending) }, beacon); pending = 0; }
  }
  d.addEventListener('visibilitychange', function () {
    if (d.visibilityState === 'visible') visibleSince = Date.now();
    else flushTime(true);
  });
  w.addEventListener('pagehide', function () { flushTime(true); });
  setInterval(function () {
    if (d.visibilityState === 'visible' && pings < 30) { pings++; flushTime(false); }
  }, 60000);

  // ---- pageviews (including single-page-app navigation)
  var lastPage = null, firstView = true;
  function pageview() {
    var page = loc.pathname + loc.search;
    if (page === lastPage) return;
    if (lastPage !== null) flushTime(false);
    lastPage = page;
    pings = 0;
    send('pageview', { r: firstView ? d.referrer : '' });
    firstView = false;
  }
  var hist = w.history;
  if (hist && hist.pushState) {
    ['pushState', 'replaceState'].forEach(function (fn) {
      var orig = hist[fn];
      hist[fn] = function () { var r = orig.apply(this, arguments); setTimeout(pageview, 0); return r; };
    });
    w.addEventListener('popstate', pageview);
  }

  // ---- goals, outbound links, Stripe Payment Links and Dodo checkout links
  function goal(name, props) {
    if (!name) return;
    send('goal', { n: String(name).slice(0, 64), p: props || undefined }, true);
  }
  function attribution() {
    var id = ids();
    return { ml_visitor_id: id.vid, ml_session_id: id.sid };
  }
  // Dodo checkout links carry the visitor as metadata. They're tagged as soon as they appear on the page,
  // not just on click, because other scripts (e.g. Umami's click tracking) may copy the href and navigate
  // before our click handler runs.
  // Stripe Payment Links (buy.stripe.com) carry the visitor as client_reference_id, which reaches
  // checkout.session.completed. A client_reference_id the site already set is left alone.
  function tagDodoLink(a) {
    try {
      var u = new URL(a.href);
      if (/(^|\.)buy\.stripe\.com$/.test(u.hostname)) {
        var vid = attribution().ml_visitor_id;
        if (u.searchParams.get('client_reference_id') || !/^[\w-]{1,200}$/.test(vid)) return;
        u.searchParams.set('client_reference_id', vid);
        if (a.href !== u.toString()) a.href = u.toString();
        return;
      }
      if (!/(^|\.)dodopayments\.com$/.test(u.hostname)) return;
      var att = attribution();
      u.searchParams.set('metadata_ml_visitor_id', att.ml_visitor_id);
      u.searchParams.set('metadata_ml_session_id', att.ml_session_id);
      var next = u.toString();
      if (a.href !== next) a.href = next;
    } catch (e) {}
  }
  function tagDodoLinks() {
    var links = d.querySelectorAll('a[href*="dodopayments.com"], a[href*="buy.stripe.com"]');
    for (var i = 0; i < links.length; i++) tagDodoLink(links[i]);
  }
  var tagQueued = false;
  function queueTag() {
    if (tagQueued) return;
    tagQueued = true;
    setTimeout(function () { tagQueued = false; tagDodoLinks(); }, 50);
  }
  if (w.MutationObserver) {
    new MutationObserver(queueTag).observe(d.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', tagDodoLinks);
  else tagDodoLinks();
  // Refresh right before a click starts, in case the session id rotated while the page sat idle.
  function onPress(e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (a) tagDodoLink(a);
  }
  d.addEventListener('pointerdown', onPress, true);
  d.addEventListener('keydown', function (e) { if (e.key === 'Enter') onPress(e); }, true);
  function onClick(e) {
    var el = e.target && e.target.closest ? e.target : null;
    if (!el) return;
    var g = el.closest('[data-ml-goal]');
    if (g) {
      var props = {};
      for (var i = 0; i < g.attributes.length; i++) {
        var at = g.attributes[i];
        if (at.name.indexOf('data-ml-goal-') === 0) props[at.name.slice(13)] = at.value.slice(0, 255);
      }
      goal(g.getAttribute('data-ml-goal'), Object.keys(props).length ? props : undefined);
    }
    var a = el.closest('a[href]');
    if (a) {
      tagDodoLink(a);
      try {
        var u = new URL(a.href, loc.href);
        if (/^https?:$/.test(u.protocol) && u.hostname !== loc.hostname && !(domain && u.hostname.slice(-domain.length) === domain)) {
          send('outbound', { n: u.origin + u.pathname }, true);
        }
      } catch (err) {}
    }
  }
  d.addEventListener('click', onClick, true);
  d.addEventListener('auxclick', onClick, true);


  // ---- first and last touch: where this visitor first (and last) came from, kept for a year.
  // Landing forms get it in hidden fields so the CRM (HubSpot) records who referred the lead and
  // through which campaign, on the contact, the company and the deal.
  var TOUCH_KEYS = ['ref', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
  function readTouch(name) {
    try { var v = readCookie(name) || localStorage.getItem(name); return v ? JSON.parse(v) : null; } catch (e) { return null; }
  }
  function saveTouch(name, t) {
    var v = JSON.stringify(t);
    try { localStorage.setItem(name, v); } catch (e) {}
    if (v.length < 1500) writeCookie(name, v, YEAR);
  }
  function thisTouch() {
    var t = {}, has = false;
    try {
      var p = new URLSearchParams(loc.search);
      for (var i = 0; i < TOUCH_KEYS.length; i++) {
        var v = p.get(TOUCH_KEYS[i]) || (TOUCH_KEYS[i] === 'ref' ? p.get('via') || p.get('referido') : null);
        if (v) { t[TOUCH_KEYS[i]] = v.slice(0, 120); has = true; }
      }
      var r = d.referrer ? new URL(d.referrer) : null;
      if (r && r.hostname !== loc.hostname && !(domain && r.hostname.slice(-domain.length) === domain)) {
        t.referrer = r.hostname.replace(/^www\./, ''); has = true;
      }
    } catch (e) {}
    t.landing = loc.pathname;
    t.date = new Date().toISOString().slice(0, 10);
    return { touch: t, has: has };
  }
  var FT = 'ml_ft', LT = 'ml_lt';
  (function recordTouch() {
    var now = thisTouch(), first = readTouch(FT);
    if (!first) saveTouch(FT, now.touch);
    // A referral link opened later still credits whoever referred, if the first touch had no one.
    else if (now.touch.ref && !first.ref) { first.ref = now.touch.ref; saveTouch(FT, first); }
    if (now.has || !readTouch(LT)) saveTouch(LT, now.touch);
  })();
  // "/boveda/ · linkedin": the page they landed on and where they came from.
  function summary(t) {
    if (!t) return '';
    var from = t.ref ? 'referido: ' + t.ref : t.utm_source || t.referrer || 'directo';
    return t.landing + ' \u00b7 ' + from + (t.utm_campaign ? ' \u00b7 ' + t.utm_campaign : '');
  }
  function firstTouch() {
    var f = readTouch(FT) || {}, l = readTouch(LT) || {};
    return {
      ref: f.ref || '', utm_source: f.utm_source || '', utm_medium: f.utm_medium || '', utm_campaign: f.utm_campaign || '',
      utm_term: f.utm_term || '', utm_content: f.utm_content || '', referrer: f.referrer || '', landing: f.landing || '', date: f.date || '',
      primera_fuente: summary(f), ultima_fuente: summary(l), visitor_id: ids().vid,
    };
  }
  // Hidden inputs filled by name (or data-ml-fill="<key>"); a value already there is never overwritten.
  var FIELD = {
    ref: 'ref', ml_ref: 'ref', referido: 'ref', referido_por: 'ref',
    utm_source: 'utm_source', utm_medium: 'utm_medium', utm_campaign: 'utm_campaign', utm_term: 'utm_term', utm_content: 'utm_content',
    primera_fuente: 'primera_fuente', ml_primera_fuente: 'primera_fuente', ultima_fuente: 'ultima_fuente', ml_ultima_fuente: 'ultima_fuente',
    landing: 'landing', ml_landing: 'landing', ml_visitor_id: 'visitor_id'
  };
  function fillForms(root) {
    var ft = null;
    var inputs = (root || d).querySelectorAll('form input[name], form input[data-ml-fill], form textarea[data-ml-fill]');
    for (var i = 0; i < inputs.length; i++) {
      var el = inputs[i];
      var key = el.getAttribute('data-ml-fill') || FIELD[String(el.name).toLowerCase()];
      if (!key || el.value || (el.type && el.type !== 'hidden' && !el.hasAttribute('data-ml-fill'))) continue;
      ft = ft || firstTouch();
      if (ft[key]) el.value = ft[key];
    }
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', function () { fillForms(); });
  else fillForms();
  d.addEventListener('submit', function (e) { if (e.target && e.target.querySelectorAll) fillForms(e.target); }, true);
  d.addEventListener('focusin', function (e) { var f = e.target && e.target.form; if (f) fillForms(f); }, true);

  // ---- public API
  function api(cmd, a, b) {
    if (cmd === 'goal' || cmd === 'track') goal(a, b);
    else if (cmd === 'identify' && a) send('identify', { p: { user_id: a.user_id || a.id, email: a.email, name: a.name } });
    else if (cmd === 'pageview') { lastPage = null; pageview(); }
  }
  api.attribution = attribution;
  api.firstTouch = firstTouch;
  w.minilytics = api;

  pageview();
  for (var q = 0; q < queued.length; q++) api.apply(null, queued[q]);
})();
