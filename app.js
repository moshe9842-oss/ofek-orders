/* הזמנות שבועיות - אופק: ממשק המשתמש.
 * מפתחות אחסון מתחילים ב-ofek-orders- בלבד, כדי לא להתנגש עם אפליקציות אחרות באותו אתר. */
(function () {
'use strict';

var CFG = window.OFEK_ORDERS_CONFIG || {};
var MOCK = !!CFG.mockBackend;
var TOKEN_KEY = 'ofek-orders-id-token';
var SESSION_KEY = 'ofek-orders-session';
var STATE_KEY = 'ofek-orders-oidc-state';
var NONCE_KEY = 'ofek-orders-oidc-nonce';
var MOCK_USER_KEY = 'ofek-orders-mock-user';
var AUTH_OPTS_KEY = 'ofek-orders-auth-options';
var BOOT_CACHE_KEY = 'ofek-orders-boot-cache';

var S = {
  boot: null, user: null, week: null,
  view: 'home', houseId: null, order: null,
  draft: {}, dirty: false, category: null, search: '', onlyFilled: false,
  summary: null, history: null, historyHouse: null, catalog: null, catalogSearch: '', catalogMissingOnly: false,
  log: null, printHtml: '', clockSkew: 0,
  authOpts: null, users: null, userEdit: null, shownCode: null, loginMsg: ''
};

var app = document.getElementById('app');
var topbar = document.getElementById('topbar');
var printRoot = document.getElementById('printRoot');

// ------------------------------------------------------------------ helpers
function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function toast(msg, err) {
  var t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false; t.className = 'toast' + (err ? ' err' : '');
  clearTimeout(toast._t); toast._t = setTimeout(function () { t.hidden = true; }, err ? 7000 : 3500);
}
function logo(k) { return k ? './logos/' + k + '.png' : './logos/ofek.png'; }
function statusClass(st) { return st === 'נשלחה' ? 'sent' : (st === 'אושרה' ? 'approved' : (st === 'נעולה' ? 'locked' : 'open')); }
/** סימונים נפרדים: אושרה ונשלחה מוצגים כל אחד בנפרד, גם כשהתג הראשי מציג רק את המאוחר. */
function flagsHtml(st) {
  return '<span class="flags"><span class="flag' + (st.approved ? ' on' : '') + '">' + (st.approved ? '✓ ' : '○ ') + 'אושרה</span>' +
    '<span class="flag' + (st.emailSent ? ' on' : '') + '">' + (st.emailSent ? '✓ ' : '○ ') + 'מייל נשלח</span></span>';
}
function logTableHtml(rows) {
  if (!rows || !rows.length) return '<div class="meta">אין עדיין שינויים בהזמנה הזו.</div>';
  return '<div class="sumwrap"><table class="cat logtbl"><thead><tr><th>זמן</th><th>משתמש</th><th>פריט</th><th>שדה</th><th>שינוי</th></tr></thead><tbody>' +
    rows.map(function (r) {
      return '<tr><td dir="ltr">' + esc(fmtStamp(r.time)) + '</td><td>' + esc(r.user) + '</td><td>' + esc(r.item) + '</td><td>' + esc(r.field) + '</td><td>' + esc(r.before || '—') + ' ← ' + esc(r.after || '—') +
        (r.action ? '<div class="meta">' + esc(r.action) + '</div>' : '') + '</td></tr>';
    }).join('') + '</tbody></table></div>';
}
function statusBadge(st) { return '<span class="status ' + statusClass(st) + '">' + esc(st) + '</span>'; }
/** תצוגת זמן בלי שניות ואלפיות (הן נשמרות רק כדי להשוות בין אושרה לנשלחה). */
function fmtStamp(t) { return String(t || '').replace(/(\d{1,2}:\d{2}):\d{2}(\.\d{3})?/, '$1'); }
function dispDate(ymd) { if (!ymd) return ''; var p = ymd.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
function addDays(ymd, n) {
  var p = ymd.split('-').map(Number);
  var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]) + n * 86400000);
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
}
function unitHtml(it) {
  return it.unit ? '<span class="unit">' + esc(it.unit) + '</span>' : '';
}
function num(v) { var n = Number(String(v || '').replace(',', '.')); return isFinite(n) ? n : 0; }
function fmtNum(n) { return String(Math.round(n * 100) / 100); }

// ------------------------------------------------------------------ auth
function apiConfigured() {
  return !!CFG.apiUrl && String(CFG.apiUrl).indexOf('REPLACE_WITH_') < 0;
}
function googleConfigured() {
  return !!CFG.googleClientId && String(CFG.googleClientId).indexOf('REPLACE_WITH_') < 0;
}
function cfgOk() { return apiConfigured() && googleConfigured(); }
function decodeJwt(jwt) {
  try {
    var p = String(jwt).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    while (p.length % 4) p += '=';
    return JSON.parse(decodeURIComponent(escape(atob(p))));
  } catch (e) { return null; }
}
function getToken() {
  try {
    var t = sessionStorage.getItem(TOKEN_KEY) || '';
    var p = t && decodeJwt(t);
    if (p && Number(p.exp) > Date.now() / 1000 + 30) return t;
  } catch (e) {}
  return '';
}
function saveToken(jwt) { try { sessionStorage.setItem(TOKEN_KEY, jwt); } catch (e) {} }
function getSession() {
  try {
    var o = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    if (o && o.token && Number(o.exp) > Date.now() / 1000 + 5) return o;
  } catch (e) {}
  return null;
}
function saveSession(token, exp) {
  if (typeof token !== 'string' || (token.indexOf('oo1.') !== 0 && token.indexOf('oo2.') !== 0)) return;
  try { localStorage.setItem(SESSION_KEY, JSON.stringify({ token: token, exp: Number(exp) })); } catch (e) {}
}
function clearAuth() {
  try { Object.keys(localStorage).filter(function (k) { return k.indexOf(BOOT_CACHE_KEY) === 0; }).forEach(function (k) { localStorage.removeItem(k); }); } catch (e) {}
  try { sessionStorage.removeItem(TOKEN_KEY); localStorage.removeItem(SESSION_KEY); } catch (e) {}
}
function randomHex(n) {
  var a = new Uint8Array(n); crypto.getRandomValues(a);
  return Array.prototype.map.call(a, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
}
function startOidcRedirect() {
  var state = randomHex(16), nonce = randomHex(16);
  try { sessionStorage.setItem(STATE_KEY, state); sessionStorage.setItem(NONCE_KEY, nonce); } catch (e) {}
  var params = new URLSearchParams({
    client_id: CFG.googleClientId, redirect_uri: location.origin + location.pathname,
    response_type: 'id_token', scope: 'openid email profile', nonce: nonce, state: state, prompt: 'select_account'
  });
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + params.toString());
}
function consumeHashToken() {
  if (!location.hash || location.hash.indexOf('id_token=') < 0) return false;
  var p = new URLSearchParams(location.hash.replace(/^#/, ''));
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
  var tok = p.get('id_token');
  var st = '', nn = '';
  try { st = sessionStorage.getItem(STATE_KEY) || ''; nn = sessionStorage.getItem(NONCE_KEY) || ''; sessionStorage.removeItem(STATE_KEY); sessionStorage.removeItem(NONCE_KEY); } catch (e) {}
  if (!tok || !st || p.get('state') !== st) return false;
  var pl = decodeJwt(tok);
  if (nn && (!pl || pl.nonce !== nn)) return false;
  saveToken(tok);
  return true;
}
/** בדיקת ספרת ביקורת של ת"ז, עם השלמת אפסים מובילים. מחזיר '' אם לא תקין. */
function normalizeId(raw) {
  var v = String(raw || '').replace(/[\s\-]/g, '');
  if (!/^\d{1,9}$/.test(v)) return '';
  while (v.length < 9) v = '0' + v;
  if (/^0{9}$/.test(v)) return '';
  var sum = 0;
  for (var i = 0; i < 9; i++) { var n = Number(v.charAt(i)) * ((i % 2) + 1); if (n > 9) n -= 9; sum += n; }
  return sum % 10 === 0 ? v : '';
}

function authShell(inner) {
  return '<div class="auth-screen"><div class="auth-banner"><div class="auth-banner-inner"><span class="auth-logo-tile"><img alt="" src="./logos/ofek.png"></span>' +
    '<div><div class="auth-banner-title">הזמנות שבועיות</div><div class="auth-banner-sub">אופק בכפר</div></div></div></div>' +
    '<div class="auth-card">' + inner + '</div></div>';
}
function renderSignIn(msg) {
  topbar.hidden = true;
  S.loginMsg = msg || '';
  if (!apiConfigured()) {
    app.innerHTML = '<div class="auth-screen"><div class="auth-banner"><div class="auth-banner-inner"><span class="auth-logo-tile"><img alt="" src="./logos/ofek.png"></span><div><div class="auth-banner-title">הזמנות שבועיות</div><div class="auth-banner-sub">אופק בכפר</div></div></div></div><div class="auth-card"><h2>כניסה למערכת</h2><p class="auth-lead">הכניסה עם מספר תעודת זהות וקוד אישי.</p>' +
      '<div class="auth-err">האפליקציה עדיין לא חוברה לשרת (חסר apiUrl ב-config.js).</div></div></div>';
    return;
  }
  // מציגים את טופס הכניסה מיד, בלי לחכות לשרת (apiAuthOptions לקח 3–4 שניות).
  var cached = null;
  try { cached = JSON.parse(localStorage.getItem(AUTH_OPTS_KEY) || 'null'); } catch (e) {}
  drawSignIn(cached || { googleEnabled: false }, S.loginMsg);
  publicCall('apiAuthOptions', {}).then(function (res) {
    if (!res || !res.ok) return;
    S.authOpts = res;
    try { localStorage.setItem(AUTH_OPTS_KEY, JSON.stringify({ googleEnabled: !!res.googleEnabled, bootstrapAvailable: !!res.bootstrapAvailable })); } catch (e) {}
    var form = document.getElementById('idLoginForm');
    var typed = form && ((document.getElementById('loginId') || {}).value || (document.getElementById('loginCode') || {}).value);
    var changed = !!res.googleEnabled !== !!(cached && cached.googleEnabled) || !!res.bootstrapAvailable !== !!(cached && cached.bootstrapAvailable);
    if (form && changed && !typed) drawSignIn(res, S.loginMsg);
  }).catch(function () {});
}

function drawSignIn(opts, msg) {
  var google = !!opts.googleEnabled && googleConfigured();
  app.innerHTML = '<div class="auth-screen"><div class="auth-banner"><div class="auth-banner-inner"><span class="auth-logo-tile"><img alt="" src="./logos/ofek.png"></span><div><div class="auth-banner-title">הזמנות שבועיות</div><div class="auth-banner-sub">אופק בכפר</div></div></div></div><div class="auth-card"><h2>כניסה למערכת</h2><p class="auth-lead">הכניסה עם מספר תעודת זהות וקוד אישי.</p>' +
    '<form id="idLoginForm" class="id-form" novalidate>' +
    '<label>תעודת זהות<input id="loginId" name="username" inputmode="numeric" autocomplete="username" maxlength="11" dir="ltr"></label>' +
    '<label>קוד אישי<input id="loginCode" name="password" type="password" inputmode="numeric" autocomplete="current-password" maxlength="12" dir="ltr"></label>' +
    (msg ? '<div class="auth-err" id="loginErr">' + esc(msg) + '</div>' : '<div class="auth-err" id="loginErr" hidden></div>') +
    '<button type="submit" class="btn primary" id="loginBtn">כניסה</button></form>' +
    (opts.bootstrapAvailable ? '<p><button type="button" class="link-btn" id="bootToggle">הקמה ראשונה עם קוד הקמה</button></p><div id="bootBox" hidden></div>' : '') +
    (google ? '<div class="auth-sep"><span>או</span></div><div class="google-admin"><div class="meta">כניסת מנהל עם Google</div><div id="gisButton"></div>' +
      '<button type="button" class="link-btn" id="oidcBtn">כניסה חלופית (אם חלון קופץ נחסם)</button></div>' : '') +
    '</div></div>';
  document.getElementById('idLoginForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var idRaw = document.getElementById('loginId').value;
    var code = document.getElementById('loginCode').value.trim();
    var err = document.getElementById('loginErr');
    if (!normalizeId(idRaw)) { err.hidden = false; err.textContent = 'מספר תעודת הזהות לא תקין.'; return; }
    if (!/^\d+$/.test(code)) { err.hidden = false; err.textContent = 'יש להזין את הקוד האישי (ספרות).'; return; }
    var btn = document.getElementById('loginBtn'); btn.disabled = true; btn.textContent = 'נכנס…';
    publicCall('apiLoginId', { id: idRaw, code: code }).then(function (res) {
      var cf = document.getElementById('loginCode'); if (cf) cf.value = '';
      if (res && res.ok && res.session) { saveSession(res.session, res.sessionExp); S.view = 'home'; start(); return; }
      btn.disabled = false; btn.textContent = 'כניסה';
      err.hidden = false; err.textContent = authReasonMessage(res) || 'הכניסה נכשלה.';
    }).catch(function (e) { var b2 = document.getElementById('loginBtn'); if (b2) { b2.disabled = false; b2.textContent = 'כניסה'; } var er = document.getElementById('loginErr'); if (er) { er.hidden = false; er.textContent = netMessage(e); } });
  });
  var bt = document.getElementById('bootToggle');
  if (bt) bt.addEventListener('click', function () { var box = document.getElementById('bootBox'); box.hidden = !box.hidden; if (!box.hidden) drawBootstrap(box); });
  if (!google) return;
  var b = document.getElementById('oidcBtn');
  if (b) b.addEventListener('click', startOidcRedirect);
  if (!document.querySelector('script[data-src="https://accounts.google.com/gsi/client"]')) loadScriptOnce('https://accounts.google.com/gsi/client').catch(function () {});
  (function mount(tries) {
    if (window.google && google.accounts && google.accounts.id) {
      google.accounts.id.initialize({ client_id: CFG.googleClientId, ux_mode: 'popup', itp_support: true, callback: function (r) {
        if (r && r.credential) { saveToken(r.credential); start(); }
      } });
      var slot = document.getElementById('gisButton');
      if (slot) google.accounts.id.renderButton(slot, { theme: 'outline', size: 'large', text: 'signin_with', locale: 'he', width: 280 });
      return;
    }
    if (tries > 0) setTimeout(function () { mount(tries - 1); }, 150);
  })(40);
}

function drawBootstrap(box) {
  box.innerHTML = '<form id="bootForm" class="id-form">' +
    '<label>קוד הקמה<input id="bootCode" dir="ltr" inputmode="numeric"></label>' +
    '<label>שם המנהל<input id="bootName" maxlength="60"></label>' +
    '<label>תעודת זהות<input id="bootId" dir="ltr" inputmode="numeric" maxlength="11"></label>' +
    '<label>קוד אישי חדש<input id="bootPersonal" dir="ltr" type="password" inputmode="numeric" maxlength="12"></label>' +
    '<div class="auth-err" id="bootErr" hidden></div><button type="submit" class="btn">יצירת המנהל הראשון</button></form>';
  document.getElementById('bootForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var err = document.getElementById('bootErr');
    publicCall('apiBootstrapAdmin', { bootstrapCode: document.getElementById('bootCode').value, name: document.getElementById('bootName').value,
      id: document.getElementById('bootId').value, code: document.getElementById('bootPersonal').value.trim() }).then(function (res) {
      if (res && res.ok && res.session) { saveSession(res.session, res.sessionExp); start(); return; }
      err.hidden = false; err.textContent = (res && res.message) || 'ההקמה נכשלה.';
    });
  });
}

// ------------------------------------------------------------------ API
function netMessage(e) {
  var m = String((e && e.message) || '');
  if (/load failed|failed to fetch|networkerror|network request failed|network connection was lost|timed? ?out/i.test(m)) return 'שגיאת תקשורת. בדקו את החיבור ונסו שוב.';
  return m || 'שגיאת תקשורת. נסו שוב.';
}
function authReasonMessage(res) {
  if (!res) return '';
  if (res.reason === 'unknown_id') return 'תעודת הזהות לא רשומה במערכת — פנה למנהל.';
  if (res.reason === 'wrong_code') return 'הקוד האישי שגוי.';
  if (res.message) return res.message;
  if (res.reason === 'revoked') return 'ההתחברות בוטלה (הקוד או ההרשאות השתנו). יש להיכנס מחדש.';
  if (res.reason === 'inactive') return 'המשתמש אינו פעיל. יש לפנות למנהל.';
  if (res.error === 'auth') return 'ההתחברות פגה. יש להיכנס מחדש.';
  return '';
}
function postJson(body) {
  function once() {
    return fetch(CFG.apiUrl, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow'
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = null;
        try { j = JSON.parse(t); } catch (e) { j = null; }
        if (!j || typeof j !== 'object') {
          var err = new Error(r.ok ? 'השרת החזיר תשובה לא תקינה. נסו שוב.' : 'שגיאת תקשורת (' + r.status + ')');
          err.retryable = true;
          throw err;
        }
        return j;
      });
    }, function (e) {
      var err = new Error(netMessage(e));
      err.retryable = true;
      throw err;
    });
  }
  return once().catch(function (e) {
    if (!e || !e.retryable) throw e;
    return new Promise(function (resolve) { setTimeout(resolve, 700); }).then(once);
  });
}
function postJsonNoRetry(body) {
  if (MOCK) return Promise.resolve(window.OFEK_ORDERS_MOCK.call(body.action, body.payload || {}));
  return fetch(CFG.apiUrl, {
    method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow'
  }).then(function (r) {
    return r.text().then(function (t) {
      var j = null;
      try { j = JSON.parse(t); } catch (e) { j = null; }
      if (!j || typeof j !== 'object') throw new Error(r.ok ? 'השרת החזיר תשובה לא תקינה. נסו שוב.' : 'שגיאת תקשורת (' + r.status + ')');
      return j;
    });
  }, function (e) { throw new Error(netMessage(e)); });
}
function publicCall(action, payload) {
  if (MOCK) return window.OFEK_ORDERS_MOCK.call(action, payload || {});
  return postJson({ action: action, payload: payload || {} });
}
function call(action, payload) {
  if (MOCK) return window.OFEK_ORDERS_MOCK.call(action, payload || {});
  var token = getToken(), sess = getSession();
  if (!token && !sess) return Promise.resolve({ ok: false, error: 'auth', reason: 'missing_token', message: 'ההתחברות פגה. יש להיכנס מחדש.' });
  var body = { action: action, token: token || '', payload: payload || {} };
  if (sess) body.session = sess.token;
  return postJson(body).then(function (res) {
    if (res && res.ok && res.session) saveSession(res.session, res.sessionExp);
    return res;
  });
}
function deniedMessage(res) {
  if (res.reason === 'domain') return 'הכניסה מותרת רק לחשבונות ofek.care.';
  if (res.reason === 'not_shared') return 'הגיליון לא משותף עם החשבון הזה. יש לפנות למשה אלמליח.';
  if (res.reason === 'google_owner_only') return 'כניסה עם Google מותרת רק לבעל הגיליון. יש להיכנס עם תעודת זהות וקוד.';
  if (res.reason === 'google_disabled') return 'כניסה עם Google כבויה. יש להיכנס עם תעודת זהות וקוד.';
  return 'אין לחשבון הזה הרשאה.';
}
function handleFail(res) {
  if (res && (res.error === 'auth' || res.error === 'denied') && !MOCK) {
    clearAuth();
    renderSignIn(res.error === 'denied' ? deniedMessage(res) : 'ההתחברות פגה. יש להיכנס מחדש.');
    return true;
  }
  if (res && res.error === 'must_change_code') { renderChangeCode(true); return true; }
  toast((res && res.message) || 'הפעולה נכשלה', true);
  return false;
}

function renderChangeCode(forced) {
  topbar.hidden = true;
  var rules = (S.boot && S.boot.codeRules) || { min: 4, max: 8 };
  app.innerHTML = '<div class="auth-screen"><div class="auth-banner"><div class="auth-banner-inner"><span class="auth-logo-tile"><img alt="" src="./logos/ofek.png"></span><div><div class="auth-banner-title">הזמנות שבועיות</div><div class="auth-banner-sub">אופק בכפר</div></div></div></div><div class="auth-card"><h2>בחירת קוד אישי חדש</h2>' +
    (forced ? '<p class="meta">יש לבחור קוד חדש. הקוד הנוכחי הוא הקוד שאיתו נכנסתם עכשיו (בכניסה הראשונה: מספר תעודת הזהות).</p>' : '') +
    '<form id="chgForm" class="id-form" novalidate>' +
    '<label>הקוד הנוכחי<input id="chgCur" type="password" inputmode="numeric" autocomplete="current-password" maxlength="12" dir="ltr"></label>' +
    '<label>קוד חדש (' + rules.min + ' עד ' + rules.max + ' ספרות, לא מספר תעודת הזהות)<input id="chgNew" type="password" inputmode="numeric" autocomplete="new-password" maxlength="12" dir="ltr"></label>' +
    '<label>הקוד החדש שוב<input id="chgNew2" type="password" inputmode="numeric" autocomplete="new-password" maxlength="12" dir="ltr"></label>' +
    '<div class="auth-err" id="chgErr" hidden></div><button type="submit" class="btn primary">שמירת הקוד</button></form>' +
    '<p><button type="button" class="link-btn" id="chgOut">יציאה</button></p></div></div>';
  document.getElementById('chgOut').addEventListener('click', function () { clearAuth(); renderSignIn(); });
  document.getElementById('chgForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var err = document.getElementById('chgErr');
    var cur = document.getElementById('chgCur').value.trim(), n1 = document.getElementById('chgNew').value.trim(), n2 = document.getElementById('chgNew2').value.trim();
    function fail(m) { err.hidden = false; err.textContent = m; }
    if (!/^\d+$/.test(cur)) return fail('יש להזין את הקוד הנוכחי.');
    if (!new RegExp('^\\d{' + rules.min + ',' + rules.max + '}$').test(n1)) return fail('הקוד החדש צריך להיות ' + rules.min + ' עד ' + rules.max + ' ספרות.');
    if (n1 !== n2) return fail('הקוד החדש לא זהה בשתי ההקלדות.');
    var sentSession = getSession();
    postJsonNoRetry({ action: 'apiChangeCode', session: sentSession ? sentSession.token : '', token: getToken() || '', payload: { currentCode: cur, newCode: n1 } }).then(function (res) {
      if (res && res.ok && res.session) saveSession(res.session, res.sessionExp);
      if (res && res.ok) { if (res.session) saveSession(res.session, res.sessionExp); toast('הקוד הוחלף'); S.view = 'home'; start(); return; }
      if (res && res.error === 'auth') {
        fail(authReasonMessage(res));
        if (!document.getElementById('chgRelogin')) {
          var back = document.createElement('p');
          back.innerHTML = '<button type="button" class="btn" id="chgRelogin">כניסה מחדש</button>';
          err.parentNode.insertBefore(back, err.nextSibling);
          document.getElementById('chgRelogin').addEventListener('click', function () { clearAuth(); renderSignIn(); });
        }
        return;
      }
      fail((res && res.message) || 'החלפת הקוד נכשלה. נסו שוב.');
    }).catch(function (e) {
      fail('בודק אם ההחלפה נקלטה…');
      postJsonNoRetry({ action: 'apiBootstrap', session: sentSession ? sentSession.token : '', token: getToken() || '', payload: {} }).then(function (chk) {
        if (chk && chk.ok) { fail(netMessage(e) + ' הקוד לא הוחלף. אפשר לנסות שוב.'); return; }
        if (chk && chk.error === 'auth' && chk.reason === 'revoked') {
          clearAuth();
          renderSignIn('ייתכן שהקוד כבר הוחלף בשרת. יש להיכנס מחדש עם הקוד החדש.');
          return;
        }
        fail(netMessage(e) + ' לא ניתן לבדוק את מצב ההתחברות. נסו שוב.');
      }).catch(function () { fail(netMessage(e) + ' לא ניתן לבדוק את מצב ההתחברות. נסו שוב.'); });
    });
  });
}

// ------------------------------------------------------------------ boot
function bootCacheKey() {
  var sess = getSession();
  var tok = (sess && sess.token) || getToken() || '';
  return BOOT_CACHE_KEY + '-' + tok.slice(-16);
}
function readBootCache() {
  if (MOCK) return null;
  try {
    var o = JSON.parse(localStorage.getItem(bootCacheKey()) || 'null');
    return o && o.ok && o.user ? o : null;
  } catch (e) { return null; }
}
function writeBootCache(res) {
  if (MOCK || !res || !res.ok) return;
  try { localStorage.setItem(bootCacheKey(), JSON.stringify(res)); } catch (e) {}
}
function applyBoot(res) {
  S.boot = res; S.user = res.user; S.week = res.week.week;
  S.clockSkew = res.serverNow ? res.serverNow - Date.now() : 0;
  if (res.mustChangeCode === true) { renderChangeCode(true); return; }
  renderTop();
  if (S.view === 'home') renderHome(); else go(S.view);
}
// בקשה משולבת אחת (שרת v4). אם השרת לא מכיר אותה (unknown_action), חוזרים ל-apiBootstrap הרגיל.
var combinedUnsupported = false;
function bootstrapCall() {
  if (MOCK || combinedUnsupported) return call('apiBootstrap', { week: S.week });
  return call('apiBootstrapCombined', { week: S.week, allOrders: true }).then(function (res) {
    if (res && !res.ok && res.error === 'unknown_action') { combinedUnsupported = true; return call('apiBootstrap', { week: S.week }); }
    return res;
  });
}
function start() {
  var cached = !S.boot ? readBootCache() : null;
  if (cached && cached.mustChangeCode !== true) {
    S.week = S.week || cached.week.week;
    if (!S.week || cached.week.week === S.week) applyBoot(cached);
  }
  return bootstrapCall().then(function (res) {
    if (!res.ok) { handleFail(res); return; }
    if (res.orders) Object.keys(res.orders).forEach(function (id) { var o = res.orders[id]; if (o && o.ok) writeOrderCache(o); });
    if (res.catalog && res.catalog.ok) S.catalogPrefetch = res.catalog;
    writeBootCache(res);
    applyBoot(res);
  }).catch(function (e) {
    if (S.boot) { toast('אין חיבור לשרת כרגע. מוצגים הנתונים האחרונים.', true); return; }
    toast(netMessage(e), true);
  });
}

function renderMockBar() {
  var bar = document.getElementById('mockBar');
  if (!MOCK) { bar.hidden = true; return; }
  var M = window.OFEK_ORDERS_MOCK;
  try { var u = localStorage.getItem(MOCK_USER_KEY); if (u) M.setUser(u); } catch (e) {}
  bar.hidden = false;
  bar.innerHTML = '<b title="מצב הדגמה מקומי - נתונים לדוגמה בלבד, בלי שרת">הדגמה · נתונים לדוגמה</b><select id="mockUser" aria-label="משתמש להדגמה">' +
    Object.keys(M.users).map(function (k) { return '<option value="' + k + '"' + (k === M.getUser() ? ' selected' : '') + '>' + esc(M.users[k].label) + '</option>'; }).join('') +
    '</select><button type="button" id="demoMenuBtn" aria-label="אפשרויות הדגמה" aria-expanded="false">⋯</button>' +
    '<div id="demoMenu" class="demo-menu" hidden><div>מצב הדגמה מקומי - נתונים לדוגמה בלבד, בלי שרת.</div>' +
    '<button type="button" class="btn small" id="mockDeadline">' + (M.isAfterDeadline() ? 'חזרה לשעון הנוכחי' : 'הדמיה: אחרי המועד') + '</button>' +
    '<button type="button" class="btn small" id="mockReset">איפוס נתוני הדגמה</button></div>';
  document.getElementById('demoMenuBtn').addEventListener('click', function () {
    var m = document.getElementById('demoMenu'); m.hidden = !m.hidden;
    this.setAttribute('aria-expanded', String(!m.hidden));
  });
  document.getElementById('mockUser').addEventListener('change', function (e) {
    var sel = e.target, chosen = sel.value;
    function change() {
      M.setUser(chosen);
      try { localStorage.setItem(MOCK_USER_KEY, chosen); } catch (x) {}
      S.view = 'home'; S.houseId = null; S.dirty = false; start();
    }
    if (hasPendingSave()) {
      flushSave().then(function (ok) {
        if (ok) change();
        else if (confirm('השינויים האחרונים לא נשמרו. להחליף משתמש בלי לשמור?')) { discardPending(); change(); }
        else sel.value = M.getUser();
      });
      return;
    }
    change();
  });
  document.getElementById('mockDeadline').addEventListener('click', function () {
    function change() {
      if (M.isAfterDeadline()) M.simulateBeforeDeadline(); else M.simulateAfterDeadline();
      S.dirty = false; S.view = 'home'; renderMockBar(); start();
    }
    if (hasPendingSave()) flushSave().then(function (ok) { if (ok) change(); });
    else change();
  });
  document.getElementById('mockReset').addEventListener('click', function () {
    discardPending(); M.reset(); S.dirty = false; S.view = 'home'; renderMockBar(); start();
  });
}

function setProfileMenu(open) {
  var m = document.getElementById('profileMenu'), b = document.getElementById('profileMenuBtn');
  if (m) m.hidden = !open;
  if (b) b.setAttribute('aria-expanded', String(!!open));
}
function renderTop() {
  topbar.hidden = false;
  var u = S.user;
  var nav = [['home', 'בתים'], ['summary', 'סיכום']];
  if (u.canApprove) nav.push(['log', 'יומן']);
  var more = [['catalog', 'קטלוג']];
  if (u.canManageUsers) more.push(['users', 'משתמשים']);
  function active(k) { return S.view === k || (k === 'home' && S.view === 'order'); }
  var moreActive = more.some(function (n) { return active(n[0]); });
  topbar.innerHTML = '<div class="topbar-inner"><img class="logo" alt="" src="./logos/ofek.png"><div class="title">הזמנות שבועיות<div class="who">' +
    esc(u.name || u.email) + ' · ' + esc(u.role) + (u.canEdit ? '' : ' · צפייה בלבד') + '</div></div></div>' +
    '<div class="nav" role="navigation" aria-label="ניווט ראשי">' + nav.map(function (n) { return '<button type="button" data-view="' + n[0] + '"' + (active(n[0]) ? ' class="on" aria-current="page"' : '') + '>' + n[1] + '</button>'; }).join('') + '</div>' +
    '<div class="profile-wrap"><button type="button" class="profile-btn' + (moreActive ? ' on' : '') + '" id="profileMenuBtn" aria-label="תפריט נוסף" aria-haspopup="menu" aria-controls="profileMenu" aria-expanded="false">' +
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button>' +
    '<div class="profile-menu" id="profileMenu" role="menu" hidden>' +
    '<div class="profile-who"><b>' + esc(u.name || u.email) + '</b><span>' + esc(u.role) + (u.canEdit ? '' : ' · צפייה בלבד') + '</span></div>' +
    more.map(function (n) { return '<button type="button" role="menuitem" data-view="' + n[0] + '"' + (active(n[0]) ? ' class="on"' : '') + '>' + n[1] + '</button>'; }).join('') +
    (MOCK ? '' : '<button type="button" role="menuitem" class="profile-signout" id="signOutBtn">יציאה</button>') +
    '</div></div>';
  document.getElementById('profileMenuBtn').addEventListener('click', function () {
    var m = document.getElementById('profileMenu');
    setProfileMenu(!!m && m.hidden);
  });
  var so = document.getElementById('signOutBtn');
  if (so) so.addEventListener('click', function () {
    var out = function () { clearAuth(); S.boot = null; setActionBar([]); renderSignIn(); };
    if (hasPendingSave()) flushSave().then(function (ok) { if (ok || leaveOk()) { discardPending(); out(); } });
    else out();
  });
}


function leaveOk() {
  if (S.dirty) {
    if (!confirm('השינויים האחרונים לא נשמרו. לצאת בלי לשמור?')) return false;
    discardPending();
  }
  return true;
}

function go(view) {
  if (!leaveOk()) return;
  S.dirty = false;
  S.view = view;
  renderTop();
  if (view === 'home') start();
  else if (view === 'summary') loadSummary();
  else if (view === 'catalog') loadCatalog();
  else if (view === 'log') loadLog();
  else if (view === 'users') loadUsers();
  else if (view === 'order') loadOrder();
  else if (view === 'history') loadHistory();
}

// ------------------------------------------------------------------ home
function weekBarHtml(info) {
  return '<div class="weekbar"><button type="button" class="btn icon" data-week="prev" aria-label="שבוע קודם">›</button>' +
    '<div class="lbl">שבוע <span dir="ltr">' + esc(dispDate(info.week)) + ' - ' + esc(dispDate(info.end)) + '</span></div>' +
    '<button type="button" class="btn icon" data-week="next" aria-label="שבוע הבא">‹</button></div>' +
    '<div class="countdown" id="countdown" data-deadline="' + info.deadlineMs + '" data-label="' + esc(info.deadlineLabel) + '"></div>';
}
function bindWeekBar() {
  Array.prototype.forEach.call(app.querySelectorAll('[data-week]'), function (b) {
    b.addEventListener('click', function () {
      if (S.view !== 'summary' && !leaveOk()) return;
      S.week = addDays(S.week, b.getAttribute('data-week') === 'next' ? 7 : -7);
      if (S.view === 'summary') loadSummary(); else if (S.view === 'order') loadOrder(); else if (S.view === 'history') loadHistory(); else start();
    });
  });
  tickCountdown();
}
function tickCountdown() {
  var el = document.getElementById('countdown');
  if (!el) return;
  var dl = Number(el.getAttribute('data-deadline'));
  var diff = dl - (Date.now() + S.clockSkew);
  var label = el.getAttribute('data-label');
  el.className = el.hasAttribute('data-short') ? 'countdown compact-deadline' : 'countdown';
  var compact = el.classList.contains('compact-deadline');
  var short = el.getAttribute('data-short') || label;
  el.title = 'מועד אחרון: ' + label;
  if (diff <= 0) {
    el.classList.add('passed');
    el.textContent = compact ? 'המועד עבר · ' + short : 'המועד האחרון עבר (' + label + ')';
    return;
  }
  var mins = Math.floor(diff / 60000), d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), m = mins % 60;
  if (diff < 86400000) el.classList.add('soon');
  if (compact) { el.textContent = 'עד ' + short; return; }
  el.textContent = 'מועד אחרון: ' + label + ' · נשארו ' + (d ? d + ' ימים, ' : '') + h + ' שעות ו-' + m + ' דקות';
}
setInterval(tickCountdown, 30000);

function renderHome() {
  S.view = 'home';
  renderTop();
  var b = S.boot;
  app.innerHTML = '<div class="card">' + weekBarHtml(b.week) + '</div>' +
    '<div class="house-grid">' + b.houses.map(function (h) {
      return '<div class="house-card" data-house="' + esc(h.id) + '">' + (h.logo ? '<img alt="" src="' + logo(h.logo) + '">' : '') +
        '<div class="nm">' + esc(h.name) + '</div><div>' + statusBadge(h.status) + '</div><div>' + flagsHtml(h) + '</div>' +
        '<button type="button" class="btn small hist-link" data-history="' + esc(h.id) + '">היסטוריית הזמנות</button></div>';
    }).join('') + '</div>' +
    (b.missingUnits && S.user && S.user.canManageCatalog ? '<div class="notice">' + b.missingUnits + ' פריטים פעילים בלי יחידת מידה. אפשר להשלים במסך "קטלוג".</div>' : '') +
    '<div class="meta">שליחת מייל: ' + (b.email && b.email.enabled ? 'פעילה' : 'כבויה') + '</div>';
  bindWeekBar();
  prefetchOrders();
}

// ------------------------------------------------------------------ order form
function orderCacheKey(houseId, week) {
  return bootCacheKey() + '-order-' + houseId + '-' + (week || '');
}
function readOrderCache(houseId, week) {
  if (MOCK) return null;
  try {
    var o = JSON.parse(localStorage.getItem(orderCacheKey(houseId, week)) || 'null');
    return o && o.ok && o.items ? o : null;
  } catch (e) { return null; }
}
function writeOrderCache(res) {
  if (MOCK || !res || !res.ok || !res.house) return;
  try { localStorage.setItem(orderCacheKey(res.house.id, res.week && res.week.week), JSON.stringify(res)); } catch (e) {}
}
function showOrder(res) {
  S.order = res; S.week = res.week.week; S.dirty = false; S.saveState = '';
  S.draft = {};
  res.items.forEach(function (it) { S.draft[it.id] = { stock: it.stockValue || '', order: it.orderValue || '' }; });
  if (!S.category || res.categories === undefined) S.category = S.category || null;
  renderOrder();
}
var orderLoadSeq = 0;
function loadOrder() {
  var seq = ++orderLoadSeq;
  var cached = readOrderCache(S.houseId, S.week);
  if (cached) showOrder(cached);
  else app.innerHTML = '<div class="msg">טוען…</div>';
  return call('apiGetOrder', { houseId: S.houseId, week: S.week }).then(function (res) {
    if (seq !== orderLoadSeq || S.view !== 'order') return;
    if (!res.ok) { handleFail(res); return; }
    writeOrderCache(res);
    if (S.dirty || savingPromise) { S.order = res; return; }
    showOrder(res);
  }).catch(function (e) {
    if (cached) { toast('אין חיבור לשרת כרגע. מוצגת ההזמנה האחרונה שנשמרה במכשיר.', true); return; }
    toast(netMessage(e), true);
  });
}
function prefetchOrders() {
  if (MOCK || !S.boot || !S.boot.houses) return;
  S.boot.houses.forEach(function (h) {
    if (readOrderCache(h.id, S.week)) return;
    call('apiGetOrder', { houseId: h.id, week: S.week }).then(function (res) { if (res && res.ok) writeOrderCache(res); }).catch(function () {});
  });
}

function categoriesOf(items) {
  var out = [];
  ['ירקות ופירות', 'חומרי ניקיון', 'סופר'].forEach(function (c) { if (items.some(function (i) { return i.category === c; })) out.push(c); });
  items.forEach(function (i) { if (out.indexOf(i.category) < 0) out.push(i.category); });
  return out;
}

function shortDate(ymd) { var p = String(ymd || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] : ''; }

function stockBox(it, disabled) {
  var v = S.draft[it.id] ? S.draft[it.id].stock : '';
  return '<label class="qty stock-qty"><span class="ql">מלאי</span>' +
    '<input type="text" inputmode="decimal" data-id="' + esc(it.id) + '" data-field="stock" value="' + esc(v) + '"' + (disabled || it.inactive ? ' disabled' : '') + ' aria-label="מלאי ' + esc(it.name) + '"></label>';
}

function qtyBox(it, field, label, disabled) {
  var v = S.draft[it.id] ? S.draft[it.id][field] : '';
  var dis = disabled || it.inactive ? ' disabled' : '';
  return '<div class="qty order-qty">' +
    '<button type="button" data-step="-1" data-id="' + esc(it.id) + '" data-field="' + field + '"' + dis + ' aria-label="הפחתה ' + esc(it.name) + '">−</button>' +
    '<input type="text" inputmode="decimal" data-id="' + esc(it.id) + '" data-field="' + field + '" value="' + esc(v) + '"' + dis + ' aria-label="' + label + ' ' + esc(it.name) + '">' +
    '<button type="button" data-step="1" data-id="' + esc(it.id) + '" data-field="' + field + '"' + dis + ' aria-label="הוספה ' + esc(it.name) + '">+</button></div>';
}

function saveIndicatorHtml() {
  var text = saveText();
  return '<button type="button" id="saveState" class="save-state' + (S.saveState === 'error' ? ' err' : '') + '" data-act="retry"' +
    (S.saveState === 'error' ? '' : ' disabled') + ' aria-live="polite">' + esc(text) + '</button>';
}
function saveText() {
  if (S.saveState === 'error') return 'לא נשמר · נסה שוב';
  if (savingPromise || S.dirty) return 'שומר…';
  if (S.saveState === 'saved') return 'נשמר ✓';
  return '';
}
function updateDirtyBar() {
  var el = document.getElementById('saveState');
  if (!el) return;
  el.textContent = saveText();
  el.disabled = S.saveState !== 'error';
  el.classList.toggle('err', S.saveState === 'error');
}

function orderMenuHtml(o) {
  var st = o.status;
  var details = (st.approved ? 'אושרה על ידי ' + esc(st.approvedBy) + ' ' + esc(fmtStamp(st.approvedAt)) + '<br>' : '') +
    (st.emailSent ? 'מייל נשלח לאריאנה ' + esc(fmtStamp(st.emailSentAt)) + '<br>' : '') +
    (st.updatedAt ? 'עודכן לאחרונה ' + esc(fmtStamp(st.updatedAt)) + ' <bdi>' + esc(st.updatedBy) + '</bdi><br>' : '') + 'גרסה ' + st.version;
  return '<div class="order-menu-wrap"><button type="button" class="mini-btn" id="orderMenuBtn" data-act="menu" aria-label="פעולות נוספות" aria-haspopup="menu" aria-expanded="false">⋯</button>' +
    '<div id="orderMenu" class="order-menu" role="menu" hidden>' +
    (o.editable ? '<button type="button" role="menuitem" data-act="copy"' + (o.previousWeek ? '' : ' disabled') + '>העתקה מהשבוע הקודם</button>' : '') +
    '<button type="button" role="menuitem" data-act="print">הדפסה</button>' +
    '<button type="button" role="menuitem" data-act="pdf">PDF / שיתוף</button>' +
    '<button type="button" role="menuitem" data-act="history">היסטוריית הזמנות</button>' +
    '<div class="meta menu-details">' + flagsHtml(o.status) + '<br>' + details + '</div></div></div>';
}

function compactFlags(st) {
  if (!st.approved && !st.emailSent) return '<span class="flags-row order-flags"></span>';
  return '<span class="flags-row order-flags">' + flagsHtml(st) + '</span>';
}

function renderOrder() {
  var o = S.order, st = o.status;
  var cats = categoriesOf(o.items);
  if (!S.category || cats.indexOf(S.category) < 0) S.category = cats[0];
  var q = S.search.trim();
  var list = o.items.filter(function (it) {
    if (q) { if (it.name.indexOf(q) < 0 && it.sub.indexOf(q) < 0) return false; }
    else if (it.category !== S.category) return false;
    if (S.onlyFilled) { var d = S.draft[it.id] || {}; if (!d.order && !d.stock) return false; }
    return true;
  });
  var shortDeadline = 'יום ' + o.week.deadlineDayName + ' ' + o.week.deadlineTime;
  var html = '<div class="card order-head">' +
    '<div class="weekbar oh-first"><button type="button" class="mini-btn" data-act="back" aria-label="חזרה לבתים">→</button>' +
    '<div class="lbl" title="' + esc(o.house.name) + '">' + esc(o.house.name) + '</div>' + statusBadge(st.state || o.state) +
    '<span class="oh-spacer"></span>' +
    (S.user.canApprove && o.canApprove ? '<button type="button" class="mini-btn approve-mini" data-act="approve">אישור</button>' : '') +
    (S.user.canApprove && o.canReopen ? '<button type="button" class="mini-btn reopen-mini" data-act="reopen">פתיחה מחדש</button>' : '') +
    orderMenuHtml(o) + '</div>' +
    '<div class="oh-second"><span class="weeknav"><button type="button" class="mini-btn" data-week="prev" aria-label="שבוע קודם">›</button>' +
    '<span dir="ltr" title="' + esc(o.week.label) + '">' + esc(shortDate(o.week.week)) + '–' + esc(shortDate(o.week.end)) + '</span>' +
    '<button type="button" class="mini-btn" data-week="next" aria-label="שבוע הבא">‹</button></span>' +
    '<span class="countdown compact-deadline" id="countdown" data-deadline="' + o.week.deadlineMs + '" data-label="' + esc(o.week.deadlineLabel) + '" data-short="' + esc(shortDeadline) + '"></span>' +
    compactFlags(st) + '<span class="oh-spacer"></span>' + saveIndicatorHtml() + '</div>' +
    '</div>';

  if (!S.user.canEdit) html += '<div class="read-only-note">צפייה בלבד</div>';

  html += '<div class="tools order-tools"><input class="search" id="search" type="search" placeholder="חיפוש פריט…" value="' + esc(S.search) + '">' +
    '<label><input type="checkbox" id="onlyFilled"' + (S.onlyFilled ? ' checked' : '') + '> רק שמולאו</label></div>';
  if (!q) {
    html += '<div class="tabs order-tabs">' + cats.map(function (c) {
      var n = o.items.filter(function (i) { return i.category === c; }).length;
      return '<button type="button" data-cat="' + esc(c) + '"' + (c === S.category ? ' class="on"' : '') + '>' + esc(c) + ' <span class="cnt">(' + n + ')</span></button>';
    }).join('') + '</div>';
  }
  var lastSub = null, lastCat = null;
  if (!list.length) html += '<div class="msg">לא נמצאו פריטים</div>';
  html += '<div class="item-list">';
  list.forEach(function (it) {
    if (q && it.category !== lastCat) { html += '<div class="subhead">' + esc(it.category) + '</div>'; lastCat = it.category; lastSub = null; }
    if (it.sub && it.sub !== lastSub && !(it.sub === it.category)) { html += '<div class="subhead">' + esc(it.sub) + '</div>'; }
    lastSub = it.sub;
    var d = S.draft[it.id] || {};
    html += '<div class="item' + (d.order || d.stock ? ' filled' : '') + '" data-item="' + esc(it.id) + '"><div class="name">' + esc(it.name) + (it.inactive ? ' (לא פעיל)' : '') + unitHtml(it) + '</div>' +
      '<div class="qty-row">' + (it.stock ? stockBox(it, !o.editable) : '') + qtyBox(it, 'order', 'הזמנה', !o.editable) + '</div></div>';
  });
  html += '</div>';
  app.innerHTML = html;
  setActionBar([]);
  app.insertAdjacentHTML('beforeend', '<details class="card logbox"' + (S.logOpen ? ' open' : '') + '><summary></summary><div class="log-content"></div></details>');
  refreshLog();
  var lb = app.querySelector('.logbox');
  if (lb) lb.addEventListener('toggle', function () { S.logOpen = lb.open; });
  bindWeekBar();
  bindOrderInputs();
}

function refreshLog() {
  var lb = app.querySelector('.logbox');
  if (!lb || !S.order) return;
  var o = S.order;
  lb.querySelector('summary').textContent = 'יומן שינויים של ההזמנה של ' + o.house.name + ' (' + (o.log ? o.log.length : 0) + ')';
  lb.querySelector('.log-content').innerHTML = logTableHtml(o.log);
}

function setActionBar(buttons) {
  var bar = document.getElementById('actionbar');
  if (!bar) { bar = document.createElement('div'); bar.id = 'actionbar'; bar.className = 'actionbar noprint'; document.body.appendChild(bar); }
  bar.hidden = !buttons.length;
  bar.innerHTML = '<div class="actionbar-inner">' + buttons.join('') + '</div>';
}

function bindOrderInputs() {
  var s = document.getElementById('search');
  if (s) s.addEventListener('input', function () {
    S.search = s.value; var pos = s.selectionStart; renderOrder();
    var s2 = document.getElementById('search'); if (s2) { s2.focus(); try { s2.setSelectionRange(pos, pos); } catch (e) {} }
  });
  var of = document.getElementById('onlyFilled');
  if (of) of.addEventListener('change', function () { S.onlyFilled = of.checked; renderOrder(); });
  Array.prototype.forEach.call(app.querySelectorAll('[data-cat]'), function (b) {
    b.addEventListener('click', function () { S.category = b.getAttribute('data-cat'); renderOrder(); window.scrollTo(0, 0); });
  });
  Array.prototype.forEach.call(app.querySelectorAll('.qty button[data-step]'), function (b) {
    b.addEventListener('click', function () {
      var id = b.getAttribute('data-id'), f = b.getAttribute('data-field');
      var cur = num(S.draft[id][f]);
      var next = Math.max(0, cur + Number(b.getAttribute('data-step')));
      S.draft[id][f] = (cur === 0 && S.draft[id][f] === '' && Number(b.getAttribute('data-step')) < 0) ? '' : fmtNum(next);
      markDirty(id);
    });
  });
  Array.prototype.forEach.call(app.querySelectorAll('.qty input'), function (inp) {
    inp.addEventListener('input', function () {
      var v = inp.value.trim().replace(',', '.');
      if (v !== '' && !/^\d{0,5}(\.\d{0,2})?$/.test(v)) { inp.value = S.draft[inp.getAttribute('data-id')][inp.getAttribute('data-field')]; return; }
      S.draft[inp.getAttribute('data-id')][inp.getAttribute('data-field')] = v;
      scheduleSave();
      var item = inp.closest('.item');
      var d = S.draft[inp.getAttribute('data-id')];
      if (item) item.classList.toggle('filled', !!(d.order || d.stock));
      updateDirtyBar();
    });
    inp.addEventListener('blur', function () {
      var id = inp.getAttribute('data-id'), f = inp.getAttribute('data-field');
      if (S.draft[id][f] !== '') S.draft[id][f] = fmtNum(num(S.draft[id][f]));
      inp.value = S.draft[id][f];
    });
  });
}
function markDirty(id) {
  scheduleSave();
  var inp = app.querySelectorAll('.qty input[data-id="' + id + '"]');
  Array.prototype.forEach.call(inp, function (i) { i.value = S.draft[id][i.getAttribute('data-field')]; });
  var item = app.querySelector('.item[data-item="' + id + '"]');
  var d = S.draft[id];
  if (item) item.classList.toggle('filled', !!(d.order || d.stock));
  updateDirtyBar();
}
function draftLines() {
  function norm(v) {
    if (v == null || v === '') return '';
    var str = String(v);
    if (str === '.') return '';
    return str.replace(/\.$/, '');
  }
  // כל כתיבה נשלחת רק להזמנה של הבית והשבוע הפתוחים. פריטים לא פעילים נשארים כפי שהם בשרת.
  return S.order.items.filter(function (it) { return !it.inactive; }).map(function (it) {
    var d = S.draft[it.id] || {}; return { id: it.id, stock: norm(d.stock), order: norm(d.order) };
  });
}
function applyOrder(res) {
  S.order = res; S.dirty = false; S.draft = {};
  res.items.forEach(function (it) { S.draft[it.id] = { stock: it.stockValue || '', order: it.orderValue || '' }; });
  renderOrder();
}

var saveTimer = null;
var savingPromise = null;
var saveRevision = 0;
var saveGeneration = 0;

function hasPendingSave() { return !!(S.dirty || savingPromise); }

function scheduleSave() {
  S.dirty = true;
  saveRevision++;
  if (S.saveState === 'error') S.saveState = '';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(function () { saveTimer = null; saveDraft(); }, 1000);
  updateDirtyBar();
}

function discardPending() {
  clearTimeout(saveTimer); saveTimer = null;
  saveGeneration++;
  savingPromise = null;
  S.dirty = false;
  S.saveState = '';
}

function saveDraft() {
  clearTimeout(saveTimer); saveTimer = null;
  if (savingPromise) return savingPromise;
  if (!S.dirty || !S.order) return Promise.resolve(true);
  var generation = saveGeneration;
  var revision = saveRevision;
  var payload = { houseId: S.order.house.id, week: S.order.week.week, version: S.order.status.version, lines: draftLines() };
  var request;
  try { request = call('apiSaveDraft', payload); }
  catch (err) { request = Promise.reject(err); }
  var promise = Promise.resolve(request).then(function (r) {
    if (generation !== saveGeneration) return false;
    savingPromise = null;
    if (!r.ok) {
      if (r.error === 'conflict' || r.error === 'locked') {
        discardPending();
        toast(r.message || 'ההזמנה עודכנה או ננעלה. הנתונים רועננו.', true);
        if (S.view === 'order') loadOrder();
        return false;
      }
      S.saveState = 'error';
      updateDirtyBar();
      handleFail(r);
      return false;
    }
    S.order = r;
    if (revision === saveRevision) {
      S.dirty = false;
      S.saveState = 'saved';
      clearTimeout(saveTimer); saveTimer = null;
    } else {
      S.dirty = true;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(function () { saveTimer = null; saveDraft(); }, 1000);
    }
    if (S.view === 'order') {
      var menu = document.getElementById('orderMenu');
      var wrap = app.querySelector('.order-menu-wrap');
      var wasOpen = menu && !menu.hidden;
      if (wrap) {
        wrap.outerHTML = orderMenuHtml(r);
        if (wasOpen) setOrderMenu(true);
      }
      refreshLog();
      if (!r.editable && !S.dirty) renderOrder();
    }
    updateDirtyBar();
    return true;
  }).catch(function (err) {
    if (generation !== saveGeneration) return false;
    savingPromise = null;
    S.saveState = 'error';
    updateDirtyBar();
    toast('השמירה נכשלה: ' + ((err && err.message) || 'שגיאת תקשורת'), true);
    return false;
  });
  savingPromise = promise;
  updateDirtyBar();
  return promise;
}

function flushSave() {
  clearTimeout(saveTimer); saveTimer = null;
  if (savingPromise) return savingPromise.then(function (ok) { return ok ? flushSave() : false; });
  if (S.dirty) return saveDraft().then(function (ok) { return ok && hasPendingSave() ? flushSave() : ok; });
  return Promise.resolve(true);
}

function afterWrite(res, okMsg) {
  if (!res.ok) {
    if (res.error === 'conflict') { toast(res.message, true); discardPending(); loadOrder(); return; }
    handleFail(res);
    if (res.error === 'locked') { discardPending(); loadOrder(); }
    return;
  }
  S.saveState = '';
  applyOrder(res);
  toast(okMsg);
}

function approveOrder() {
  if (!confirm('לאשר את ההזמנה של ' + S.order.house.name + '?')) return;
  call('apiApprove', { houseId: S.houseId, week: S.week, version: S.order.status.version }).then(function (r) { afterWrite(r, 'ההזמנה אושרה'); });
}
function reopenOrder() {
  if (!confirm('לפתוח מחדש את ההזמנה של ' + S.order.house.name + '? אפשר יהיה לערוך אותה שוב.')) return;
  call('apiReopen', { houseId: S.houseId, week: S.week, version: S.order.status.version }).then(function (r) { afterWrite(r, 'ההזמנה נפתחה מחדש'); });
}
function copyLastWeek() {
  call('apiCopyLastWeek', { houseId: S.houseId, week: S.week }).then(function (res) {
    if (!res.ok) { handleFail(res); return; }
    if (!res.previousWeek) { toast('לא נמצאה הזמנה קודמת לבית הזה'); return; }
    var has = draftLines().some(function (l) { return l.order || l.stock; });
    if (has && !confirm('יש כבר ערכים בטופס. להחליף אותם בערכים מהשבוע ' + dispDate(res.previousWeek) + '?')) return;
    S.order.items.forEach(function (it) { S.draft[it.id] = { stock: '', order: '' }; });
    var n = 0;
    res.lines.forEach(function (l) { if (S.draft[l.id]) { S.draft[l.id] = { stock: l.stock || '', order: l.order || '' }; n++; } });
    scheduleSave();
    renderOrder();
    toast('הועתקו ' + n + ' פריטים מהשבוע ' + dispDate(res.previousWeek) + '. השינויים נשמרים אוטומטית.');
  });
}

// ------------------------------------------------------------------ summary (מצב הבתים זה לצד זה; כל בית הזמנה נפרדת)
function loadSummary() {
  app.innerHTML = '<div class="msg">טוען…</div>';
  setActionBar([]);
  return call('apiSummary', { week: S.week }).then(function (res) {
    if (!res.ok) { handleFail(res); return; }
    S.summary = res; S.week = res.week.week;
    renderSummary();
  });
}
function renderSummary() {
  var s = S.summary;
  var html = '<div class="card"><b>מצב ההזמנות השבועיות</b>' + weekBarHtml(s.week) +
    '<div class="meta">לכל בית הזמנה נפרדת, עם כמויות, מצב ויומן משלה. כאן מוצג רק המצב של כל בית.</div></div>';
  html += '<div class="house-grid status-grid">' + s.houses.map(function (h) {
    return '<div class="house-card status-card" data-open-order="' + esc(h.id) + '" data-week="' + esc(s.week.week) + '">' +
      (h.logo ? '<img alt="" src="' + logo(h.logo) + '">' : '') +
      '<div class="nm">' + esc(h.name) + '</div><div>' + statusBadge(h.status) + '</div><div>' + flagsHtml(h) + '</div>' +
      '<div class="meta">פריטים שהוזמנו: ' + esc(h.orderedItems) + '</div>' +
      (h.updatedAt ? '<div class="meta">עודכן ' + esc(fmtStamp(h.updatedAt)) + '</div>' : '') +
      '<button type="button" class="btn small primary" data-open-order="' + esc(h.id) + '">פתיחת ההזמנה של ' + esc(h.name) + '</button> ' +
      '<button type="button" class="btn small" data-history="' + esc(h.id) + '">היסטוריה</button></div>';
  }).join('') + '</div>';
  app.innerHTML = html;
  bindWeekBar();
  setActionBar([]);
}

// ------------------------------------------------------------------ history (לכל בית בנפרד)
function loadHistory() {
  app.innerHTML = '<div class="msg">טוען…</div>';
  setActionBar([]);
  if (!S.historyHouse) { var hs = S.boot && S.boot.houses; S.historyHouse = hs && hs.length ? hs[0].id : null; }
  return call('apiHistory', { houseId: S.historyHouse }).then(function (res) {
    if (!res.ok) { handleFail(res); go('home'); return; }
    S.history = res;
    renderHistory();
  });
}
function renderHistory() {
  var h = S.history;
  var houses = (S.boot && S.boot.houses) || [];
  var html = '<div class="card"><div class="weekbar"><button type="button" class="btn small" data-act="back">→ בתים</button><div class="lbl">היסטוריית הזמנות - ' + esc(h.house.name) + '</div></div>' +
    (houses.length > 1 ? '<div class="tabs">' + houses.map(function (x) { return '<button type="button" data-history="' + esc(x.id) + '"' + (x.id === h.house.id ? ' class="on"' : '') + '>' + esc(x.name) + '</button>'; }).join('') + '</div>' : '') +
    '<div class="meta">הזמנות משבועות קודמים של ' + esc(h.house.name) + ' בלבד. פתיחה לקריאה, הדפסה ו-PDF.</div></div>';
  if (!h.weeks.length) html += '<div class="msg">אין עדיין הזמנות קודמות לבית הזה</div>';
  else {
    html += '<div class="histlist">' + h.weeks.map(function (w) {
        return '<div class="card histrow"><div class="weekbar"><div class="lbl">שבוע <span dir="ltr">' + esc(w.label) + '</span></div>' + statusBadge(w.state) + '</div>' +
          '<div>' + flagsHtml(w) + '</div><div class="meta">פריטים שהוזמנו: ' + esc(w.orderedItems) +
          (w.approved ? ' · אושרה על ידי ' + esc(w.approvedBy) + ' ' + esc(fmtStamp(w.approvedAt)) : '') +
          (w.emailSent ? ' · מייל נשלח ' + esc(fmtStamp(w.emailSentAt)) : '') + '</div>' +
          '<button type="button" class="btn small primary" data-open-order="' + esc(h.house.id) + '" data-week="' + esc(w.week) + '">פתיחה, הדפסה ו-PDF</button></div>';
      }).join('') + '</div>';
  }
  app.innerHTML = html;
  setActionBar([]);
}

// ------------------------------------------------------------------ catalog
function loadCatalog() {
  app.innerHTML = '<div class="msg">טוען…</div>';
  setActionBar([]);
  return call('apiCatalog', {}).then(function (res) {
    if (!res.ok) { handleFail(res); return; }
    S.catalog = res;
    renderCatalog();
  });
}
function renderCatalog() {
  var c = S.catalog, q = S.catalogSearch.trim();
  var showMissing = !!c.canManageCatalog;
  var html = '<div class="card"><b>קטלוג</b> · ' + c.items.length + ' פריטים' + (showMissing ? ' · <span class="missing-unit">' + c.missingUnits + ' פריטים פעילים בלי יחידה</span>' : '') +
    (c.canManageCatalog ? '<div class="meta">אפשר לערוך יחידה ולהפעיל/להשבית פריט. אפשר לערוך גם ישירות בלשונית "קטלוג" בגיליון.</div>' : '<div class="meta">צפייה בלבד. עריכת יחידות מותרת למאשר/ת ולמנהל.</div>') +
    '<div class="tools"><input class="search" id="catSearch" type="search" placeholder="חיפוש…" value="' + esc(S.catalogSearch) + '">' +
    (showMissing ? '<label><input type="checkbox" id="catMissing"' + (S.catalogMissingOnly ? ' checked' : '') + '> רק בלי יחידה</label>' : '') + '</div></div>';
  html += '<div class="sumwrap"><table class="cat catalog-table"><thead><tr><th>קטגוריה</th><th>תת-קטגוריה</th><th>שם המוצר</th><th>יחידה</th><th>פעיל</th></tr></thead><tbody>';
  c.items.forEach(function (it) {
    if (q && it.name.indexOf(q) < 0) return;
    if (showMissing && S.catalogMissingOnly && it.unit) return;
    html += '<tr class="' + (it.active ? '' : 'inactive') + '"><td>' + esc(it.category) + '</td><td>' + esc(it.sub) + '</td><td>' + esc(it.name) + '<span class="cat-hint">' + esc(it.category) + (it.sub && it.sub !== it.category ? ' · ' + esc(it.sub) : '') + '</span></td><td>' +
      (c.canManageCatalog ? '<input class="unit-in" data-unit="' + esc(it.id) + '" value="' + esc(it.unit) + '" placeholder="יחידה חסרה">' : esc(it.unit || '')) +
      '</td><td>' + (c.canManageCatalog ? '<input type="checkbox" data-active="' + esc(it.id) + '"' + (it.active ? ' checked' : '') + '>' : (it.active ? 'כן' : 'לא')) + '</td></tr>';
  });
  html += '</tbody></table></div>';
  app.innerHTML = html;
  var cs = document.getElementById('catSearch');
  cs.addEventListener('input', function () { S.catalogSearch = cs.value; var p = cs.selectionStart; renderCatalog(); var c2 = document.getElementById('catSearch'); c2.focus(); try { c2.setSelectionRange(p, p); } catch (e) {} });
  var catMissing = document.getElementById('catMissing');
  if (catMissing) catMissing.addEventListener('change', function (e) { S.catalogMissingOnly = e.target.checked; renderCatalog(); });
  Array.prototype.forEach.call(app.querySelectorAll('input[data-unit]'), function (inp) {
    inp.addEventListener('change', function () {
      call('apiUpdateCatalogItem', { id: inp.getAttribute('data-unit'), unit: inp.value }).then(function (r) {
        if (!r.ok) { handleFail(r); return; }
        S.catalog = r; renderCatalog(); toast('היחידה נשמרה');
      });
    });
  });
  Array.prototype.forEach.call(app.querySelectorAll('input[data-active]'), function (inp) {
    inp.addEventListener('change', function () {
      call('apiUpdateCatalogItem', { id: inp.getAttribute('data-active'), active: inp.checked }).then(function (r) {
        if (!r.ok) { handleFail(r); return; }
        S.catalog = r; renderCatalog(); toast('הקטלוג עודכן');
      });
    });
  });
}

function loadLog() {
  app.innerHTML = '<div class="msg">טוען…</div>';
  setActionBar([]);
  return call('apiLog', { limit: 200 }).then(function (res) {
    if (!res.ok) { handleFail(res); go('home'); return; }
    app.innerHTML = '<div class="sumwrap"><table class="cat"><thead><tr>' + res.headers.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      (res.rows.length ? res.rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') : '<tr><td colspan="9">אין עדיין רישומים</td></tr>') +
      '</tbody></table></div>';
  });
}

// ------------------------------------------------------------------ print & PDF
function pageHeader(houseLogo, title, sub) {
  return '<div class="hdr"><div class="lg"><img alt="" src="' + logo(houseLogo) + '"></div>' +
    '<div class="ttl"><h1>' + esc(title) + '</h1><div>' + sub + '</div></div>' +
    '<div class="lg"><img alt="" src="./logos/ofek.png"></div></div>';
}
function orderPagesHtml() {
  var o = S.order;
  var cats = categoriesOf(o.items);
  var body = '';
  cats.forEach(function (cat) {
    var items = o.items.filter(function (i) { return i.category === cat; });
    var withStock = items.some(function (i) { return i.stock; });
    body += '<h2>' + esc(cat) + '</h2><table><thead><tr><th>שם המוצר</th><th>יחידה</th>' + (withStock ? '<th>מלאי</th>' : '') + '<th>הזמנה</th></tr></thead><tbody>';
    var lastSub = null;
    items.forEach(function (it) {
      if (it.sub && it.sub !== lastSub && it.sub !== it.category) body += '<tr class="sub"><td colspan="' + (withStock ? 4 : 3) + '">' + esc(it.sub) + '</td></tr>';
      lastSub = it.sub;
      var d = S.draft[it.id] || {};
      body += '<tr><td class="name">' + esc(it.name) + '</td><td>' + esc(it.unit || '') + '</td>' + (withStock ? '<td>' + esc(it.stock ? d.stock : '') + '</td>' : '') + '<td>' + esc(d.order || '') + '</td></tr>';
    });
    body += '</tbody></table>';
  });
  var st = o.status;
  return '<section class="page">' + pageHeader(o.house.logo, 'הזמנה שבועית - ' + o.house.name, 'שבוע <span dir="ltr">' + esc(o.week.label) + '</span>' + ' · ' + esc(st.state || o.state)) +
    body + '<div class="sign"><span>מדריך/ה: __________</span><span>אישור: __________</span></div></section>';
}
function preparePrint() {
  var html = orderPagesHtml();
  printRoot.innerHTML = html;
  return html;
}
function printNow() {
  preparePrint();
  printRoot.style.display = 'block';
  setTimeout(function () { window.print(); printRoot.style.display = ''; }, 150);
}
function loadScriptOnce(src) {
  return new Promise(function (resolve, reject) {
    var ex = document.querySelector('script[data-src="' + src + '"]');
    if (ex && ex.getAttribute('data-loaded') === '1') return resolve();
    var el = ex || document.createElement('script');
    el.addEventListener('load', function () { el.setAttribute('data-loaded', '1'); resolve(); });
    el.addEventListener('error', function () { reject(new Error('טעינת רכיב נכשלה')); });
    if (!ex) { el.src = src; el.setAttribute('data-src', src); el.async = true; document.head.appendChild(el); }
  });
}
function makePdf(html, name) {
  if (!window.OFEK_ORDERS_PDF) return loadScriptOnce('./pdf.js?v=5').then(function () { return makePdf(html, name); });
  printRoot.innerHTML = html;
  printRoot.style.display = 'block';
  printRoot.style.position = 'absolute';
  printRoot.style.left = '-10000px';
  return window.OFEK_ORDERS_PDF.generate(printRoot, name).then(function (f) {
    printRoot.style.display = ''; printRoot.style.position = '';
    return f;
  }, function (e) {
    printRoot.style.display = ''; printRoot.style.position = '';
    throw e;
  });
}
function sharePdf() {
  var name = 'הזמנה ' + S.order.house.name + ' ' + S.week + '.pdf';
  toast('מכין PDF…');
  makePdf(orderPagesHtml(), name).then(function (file) {
    window.__lastPdf = file;
    if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
      return navigator.share({ files: [file], title: name }).catch(function () { download(file); });
    }
    download(file);
  }).catch(function (e) { toast('יצירת ה-PDF נכשלה: ' + e.message, true); });
}
function download(file) {
  var a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  toast('ה-PDF ירד למכשיר');
}

// ------------------------------------------------------------------ users admin (מנהל / מאשר/ת)
function loadUsers() {
  app.innerHTML = '<div class="msg">טוען…</div>';
  return call('apiUsers', {}).then(function (res) {
    if (!res.ok) { if (!handleFail(res)) app.innerHTML = '<div class="msg">' + esc(res.message || 'שגיאה') + '</div>'; return; }
    S.users = res; renderUsers();
  }).catch(function (e) { toast(e.message, true); });
}
function houseChecks(name, selectedIds, allHouses, allowAll) {
  var sel = selectedIds || [];
  return '<div class="house-checks" data-checks="' + name + '">' +
    (allowAll ? '<label><input type="checkbox" value="הכל"' + (selectedIds === null ? ' checked' : '') + '> כל הבתים</label>' : '') +
    allHouses.map(function (h) { return '<label><input type="checkbox" value="' + esc(h.id) + '"' + (selectedIds !== null && sel.indexOf(h.id) >= 0 ? ' checked' : '') + '> ' + esc(h.name) + '</label>'; }).join('') + '</div>';
}
function checkedHouses(name) {
  return Array.prototype.map.call(document.querySelectorAll('[data-checks="' + name + '"] input:checked'), function (i) { return i.value; });
}
function renderUsers() {
  var d = S.users;
  if (!d) return;
  setActionBar([]);
  var html = '';
  if (S.shownCode) {
    html += '<div class="code-once" id="codeOnce"><div><b>הקוד של ' + esc(S.shownCode.name) + ':</b> <span class="code-val" dir="ltr">' + esc(S.shownCode.code) + '</span></div>' +
      '<div class="meta">הקוד מוצג פעם אחת בלבד. יש למסור אותו למשתמש.</div><button type="button" class="mini-btn" data-uact="hidecode">סגירה</button></div>';
  }
  html += '<div class="users-head"><b>משתמשים</b><button type="button" class="mini-btn approve-mini" data-uact="new">+ הוספה</button></div>';
  if (S.userEdit === 'new') {
    html += '<form class="user-form" id="userAddForm" novalidate><label>שם<input id="nuName" maxlength="60"></label>' +
      '<label>תעודת זהות<input id="nuId" dir="ltr" inputmode="numeric" maxlength="11" autocomplete="off"></label>' +
      '<label>תפקיד<select id="nuRole">' + d.roles.map(function (r) { return '<option' + (r === 'מדריך' ? ' selected' : '') + '>' + esc(r) + '</option>'; }).join('') + '</select></label>' +
      '<div class="lbl">בתים</div>' + houseChecks('new', [], d.houses, true) +
      '<label>קוד (ריק = מספר תעודת הזהות, יוחלף בכניסה הראשונה)<input id="nuCode" dir="ltr" inputmode="numeric" maxlength="12" autocomplete="off"></label>' +
      '<div class="auth-err" id="nuErr" hidden></div><div class="row-btns"><button type="submit" class="mini-btn approve-mini">שמירה</button><button type="button" class="mini-btn" data-uact="cancel">ביטול</button></div></form>';
  }
  html += '<div class="user-list">' + d.users.map(function (u) {
    var editing = S.userEdit && S.userEdit.uid === u.uid ? S.userEdit.mode : '';
    var h = '<div class="user-row' + (u.active ? '' : ' inactive') + '" data-uid="' + esc(u.uid) + '"><div class="user-main"><b>' + esc(u.name) + '</b> <span class="meta">' + esc(u.role) + '</span>' +
      (u.active ? '' : ' <span class="status locked">מושבת</span>') + (u.locked ? ' <span class="status locked">נעול</span>' : '') +
      '<div class="meta"><span dir="ltr">' + esc(u.idMasked) + '</span> · ' + esc(u.houses || 'הכל') + '</div></div>' +
      '<div class="user-acts">' +
      '<button type="button" class="mini-btn" data-uact="houses" data-uid="' + esc(u.uid) + '">בתים</button>' +
      '<button type="button" class="mini-btn" data-uact="code" data-uid="' + esc(u.uid) + '">קוד</button>' +
      '<button type="button" class="mini-btn" data-uact="codeid" data-uid="' + esc(u.uid) + '">איפוס קוד לת"ז</button>' +
      (u.locked ? '<button type="button" class="mini-btn" data-uact="unlock" data-uid="' + esc(u.uid) + '">שחרור</button>' : '') +
      (u.active ? '<button type="button" class="mini-btn reopen-mini" data-uact="off" data-uid="' + esc(u.uid) + '">השבתה</button>'
        : '<button type="button" class="mini-btn" data-uact="on" data-uid="' + esc(u.uid) + '">הפעלה</button>') +
      '</div>';
    if (editing === 'houses') {
      h += '<div class="user-edit"><div class="lbl">בתים ותפקיד</div>' + houseChecks('edit', u.houseIds, d.houses, u.role !== 'מדריך') +
        '<label>תפקיד<select id="euRole">' + d.roles.concat(d.roles.indexOf(u.role) < 0 ? [u.role] : []).map(function (r) { return '<option' + (r === u.role ? ' selected' : '') + '>' + esc(r) + '</option>'; }).join('') + '</select></label>' +
        '<div class="row-btns"><button type="button" class="mini-btn approve-mini" data-uact="savehouses" data-uid="' + esc(u.uid) + '">שמירה</button><button type="button" class="mini-btn" data-uact="cancel">ביטול</button></div></div>';
    }
    if (editing === 'codeid') {
      h += '<div class="user-edit"><label>מספר תעודת הזהות של המשתמש<input id="euId" dir="ltr" inputmode="numeric" maxlength="11" autocomplete="off"></label>' +
        '<div class="meta">הקוד יחזור להיות מספר תעודת הזהות, והנעילה תשוחרר. המשתמש ינותק מכל המכשירים.</div>' +
        '<div class="row-btns"><button type="button" class="mini-btn approve-mini" data-uact="savecodeid" data-uid="' + esc(u.uid) + '">איפוס לת"ז</button><button type="button" class="mini-btn" data-uact="cancel">ביטול</button></div></div>';
    }
    if (editing === 'code') {
      h += '<div class="user-edit"><label>קוד חדש (ריק = קוד אקראי; המשתמש יחליף אותו בכניסה הבאה)<input id="euCode" dir="ltr" inputmode="numeric" maxlength="12" autocomplete="off"></label>' +
        '<div class="meta">איפוס קוד מנתק את המשתמש מכל המכשירים.</div>' +
        '<div class="row-btns"><button type="button" class="mini-btn approve-mini" data-uact="savecode" data-uid="' + esc(u.uid) + '">איפוס</button><button type="button" class="mini-btn" data-uact="cancel">ביטול</button></div></div>';
    }
    return h + '</div>';
  }).join('') + '</div>';
  if (!d.users.length) html += '<div class="meta">אין עדיין משתמשים.</div>';
  app.innerHTML = html;
  var f = document.getElementById('userAddForm');
  if (f) f.addEventListener('submit', function (e) { e.preventDefault(); addUser(); });
}
function userById(uid) { return (S.users && S.users.users || []).filter(function (u) { return u.uid === uid; })[0]; }
function afterUserAction(res, name) {
  if (!res.ok) { if (res.error === 'auth' || res.error === 'denied') { handleFail(res); return; } toast(res.message || 'הפעולה נכשלה', true); return; }
  if (res.users) S.users.users = res.users;
  if (res.code) S.shownCode = { name: name || '', code: res.code };
  S.userEdit = null;
  renderUsers();
}
function addUser() {
  var err = document.getElementById('nuErr');
  var id = document.getElementById('nuId').value;
  if (!normalizeId(id)) { err.hidden = false; err.textContent = 'מספר תעודת הזהות לא תקין.'; return; }
  var name = document.getElementById('nuName').value;
  call('apiUserAdd', { name: name, id: id, role: document.getElementById('nuRole').value, houses: checkedHouses('new'), code: document.getElementById('nuCode').value.trim() })
    .then(function (res) {
      if (!res.ok) { err.hidden = false; err.textContent = res.message || 'ההוספה נכשלה'; return; }
      afterUserAction(res, name.trim());
    }).catch(function (e) { toast(e.message, true); });
}
document.addEventListener('click', function (e) {
  var t = e.target.closest('[data-uact]');
  if (!t) return;
  var act = t.getAttribute('data-uact'), uid = t.getAttribute('data-uid'), u = uid ? userById(uid) : null;
  if (act === 'new') { S.userEdit = 'new'; renderUsers(); }
  else if (act === 'cancel') { S.userEdit = null; renderUsers(); }
  else if (act === 'hidecode') { S.shownCode = null; renderUsers(); }
  else if (act === 'houses') { S.userEdit = { uid: uid, mode: 'houses' }; renderUsers(); }
  else if (act === 'code') { S.userEdit = { uid: uid, mode: 'code' }; renderUsers(); }
  else if (act === 'codeid') { S.userEdit = { uid: uid, mode: 'codeid' }; renderUsers(); }
  else if (act === 'savecodeid') {
    var idv = document.getElementById('euId').value;
    if (!normalizeId(idv)) { toast('מספר תעודת הזהות לא תקין.', true); return; }
    call('apiUserResetCodeToId', { uid: uid, id: idv }).then(function (res) {
      if (res && res.ok) { S.userEdit = null; if (res.users) S.users = res; renderUsers(); toast('הקוד אופס למספר תעודת הזהות והנעילה שוחררה'); return; }
      if (res && res.error === 'unknown_action') { toast('השרת עדיין לא עודכן לפעולה הזו.', true); return; }
      afterUserAction(res);
    }).catch(function (e) { toast(netMessage(e), true); });
  }
  else if (act === 'savehouses') {
    call('apiUserUpdate', { uid: uid, houses: checkedHouses('edit'), role: document.getElementById('euRole').value }).then(afterUserAction);
  } else if (act === 'savecode') {
    call('apiUserResetCode', { uid: uid, code: document.getElementById('euCode').value.trim() }).then(function (res) { afterUserAction(res, u && u.name); });
  } else if (act === 'unlock') call('apiUserUnlock', { uid: uid }).then(afterUserAction);
  else if (act === 'off') { if (confirm('להשבית את ' + (u ? u.name : '') + '? ההתחברויות שלו יבוטלו.')) call('apiUserDeactivate', { uid: uid }).then(afterUserAction); }
  else if (act === 'on') call('apiUserActivate', { uid: uid }).then(afterUserAction);
});

// ------------------------------------------------------------------ events
function setOrderMenu(open) {
  var m = document.getElementById('orderMenu'), b = document.getElementById('orderMenuBtn');
  if (m) m.hidden = !open;
  if (b) b.setAttribute('aria-expanded', String(!!open));
}

document.addEventListener('click', function (e) {
  if (!e.target.closest('.order-menu-wrap')) setOrderMenu(false);
  else if (e.target.closest('#orderMenu [data-act]')) setOrderMenu(false);
  var dm = document.getElementById('demoMenu');
  if (dm && !dm.hidden && !e.target.closest('#demoMenu') && !e.target.closest('#demoMenuBtn')) {
    dm.hidden = true;
    document.getElementById('demoMenuBtn').setAttribute('aria-expanded', 'false');
  }
}, true);
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { setOrderMenu(false); setProfileMenu(false); } });
document.addEventListener('click', function (e) {
  var m = document.getElementById('profileMenu');
  if (!m || m.hidden) return;
  if (!e.target.closest('.profile-wrap') || e.target.closest('#profileMenu button')) setProfileMenu(false);
});

// לפני מעבר מסך או שבוע, שומרים מיד את השינויים ומבצעים את המעבר רק אחרי הצלחה.
var replayingNav = false;
document.addEventListener('click', function (e) {
  if (replayingNav || !hasPendingSave()) return;
  var t = e.target.closest('[data-view],[data-house],[data-history],[data-open-order],[data-week], [data-act="back"], [data-act="history"], [data-act="copy"], [data-act="approve"], [data-act="reopen"]');
  if (!t) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  function replay() {
    var target = t;
    if (!target.isConnected) {
      var attrs = ['data-view','data-house','data-history','data-open-order','data-week','data-act'];
      for (var i = 0; i < attrs.length; i++) {
        if (t.hasAttribute(attrs[i])) {
          target = document.querySelector('[' + attrs[i] + '="' + CSS.escape(t.getAttribute(attrs[i])) + '"]');
          break;
        }
      }
    }
    if (!target) return;
    replayingNav = true;
    try { target.click(); } finally { replayingNav = false; }
  }
  if (S.saveState === 'error' && !savingPromise) {
    if (leaveOk()) replay();
    return;
  }
  flushSave().then(function (ok) { if (ok) replay(); });
}, true);

document.addEventListener('click', function (e) {
  var t = e.target.closest('[data-view],[data-house],[data-act],[data-history],[data-open-order]');
  if (!t) return;
  if (t.hasAttribute('data-history')) { if (!leaveOk()) return; S.dirty = false; S.historyHouse = t.getAttribute('data-history'); S.view = 'history'; renderTop(); loadHistory(); return; }
  if (t.hasAttribute('data-open-order')) {
    if (!leaveOk()) return;
    S.dirty = false; S.houseId = t.getAttribute('data-open-order');
    if (t.getAttribute('data-week')) S.week = t.getAttribute('data-week');
    S.view = 'order'; S.search = ''; S.onlyFilled = false; renderTop(); loadOrder(); return;
  }
  if (t.hasAttribute('data-view')) { go(t.getAttribute('data-view')); return; }
  if (t.hasAttribute('data-house')) { S.houseId = t.getAttribute('data-house'); S.view = 'order'; S.search = ''; S.onlyFilled = false; renderTop(); loadOrder(); return; }
  var act = t.getAttribute('data-act');
  if (act === 'menu') { var om = document.getElementById('orderMenu'); setOrderMenu(!!om && om.hidden); }
  else if (act === 'back') go('home');
  else if (act === 'retry') flushSave();
  else if (act === 'approve') approveOrder();
  else if (act === 'reopen') reopenOrder();
  else if (act === 'copy') copyLastWeek();
  else if (act === 'print') printNow();
  else if (act === 'pdf') sharePdf();
  else if (act === 'history') { S.historyHouse = S.houseId; S.view = 'history'; renderTop(); loadHistory(); }
});
window.addEventListener('beforeunload', function (e) {
  if (hasPendingSave()) { flushSave(); e.preventDefault(); e.returnValue = ''; }
});
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'hidden' && hasPendingSave()) flushSave();
});

renderMockBar();
if (MOCK) start();
else { consumeHashToken(); if (getToken() || getSession()) start(); else renderSignIn(); }

window.OFEK_ORDERS_DEBUG = { state: S };
})();
