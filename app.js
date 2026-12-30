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

var S = {
  boot: null, user: null, week: null,
  view: 'home', houseId: null, order: null,
  draft: {}, dirty: false, category: null, search: '', onlyFilled: false,
  summary: null, history: null, historyHouse: null, catalog: null, catalogSearch: '', catalogMissingOnly: false,
  log: null, printHtml: '', clockSkew: 0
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
  return it.unit ? '<span class="unit">' + esc(it.unit) + '</span>' : '<span class="missing-unit">יחידה חסרה</span>';
}
function num(v) { var n = Number(String(v || '').replace(',', '.')); return isFinite(n) ? n : 0; }
function fmtNum(n) { return String(Math.round(n * 100) / 100); }

// ------------------------------------------------------------------ auth
function cfgOk() {
  return CFG.apiUrl && CFG.googleClientId && String(CFG.apiUrl).indexOf('REPLACE_WITH_') < 0 && String(CFG.googleClientId).indexOf('REPLACE_WITH_') < 0;
}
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
  if (typeof token !== 'string' || token.indexOf('oo1.') !== 0) return;
  try { localStorage.setItem(SESSION_KEY, JSON.stringify({ token: token, exp: Number(exp) })); } catch (e) {}
}
function clearAuth() {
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
function renderSignIn(msg) {
  topbar.hidden = true;
  var notCfg = !cfgOk();
  app.innerHTML = '<div class="auth-screen"><div class="auth-card"><img alt="" src="./logos/ofek.png"><h2>הזמנות שבועיות - אופק</h2>' +
    '<p>הכניסה מותרת רק לחשבונות ofek.care שהגיליון משותף איתם.</p>' +
    (msg ? '<div class="auth-err">' + esc(msg) + '</div>' : '') +
    (notCfg ? '<div class="auth-err">האפליקציה עדיין לא חוברה לשרת (חסרים apiUrl ו-googleClientId ב-config.js).</div>'
      : '<div id="gisButton"></div><p><button type="button" class="btn" id="oidcBtn">כניסה חלופית (אם חלון קופץ נחסם)</button></p>') +
    '</div></div>';
  if (notCfg) return;
  var b = document.getElementById('oidcBtn');
  if (b) b.addEventListener('click', startOidcRedirect);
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

// ------------------------------------------------------------------ API
function call(action, payload) {
  if (MOCK) return window.OFEK_ORDERS_MOCK.call(action, payload || {});
  var token = getToken(), sess = getSession();
  if (!token && !sess) return Promise.resolve({ ok: false, error: 'auth', reason: 'missing_token' });
  var body = { action: action, token: token || '', payload: payload || {} };
  if (sess) body.session = sess.token;
  return fetch(CFG.apiUrl, {
    method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow'
  }).then(function (r) {
    if (!r.ok) throw new Error('שגיאת תקשורת (' + r.status + ')');
    return r.json();
  }).then(function (res) {
    if (res && res.ok && res.session) saveSession(res.session, res.sessionExp);
    return res;
  });
}
function deniedMessage(res) {
  if (res.reason === 'domain') return 'הכניסה מותרת רק לחשבונות ofek.care.';
  if (res.reason === 'not_shared') return 'הגיליון לא משותף עם החשבון הזה. יש לפנות למשה אלמליח.';
  return 'אין לחשבון הזה הרשאה.';
}
function handleFail(res) {
  if (res && (res.error === 'auth' || res.error === 'denied') && !MOCK) {
    clearAuth();
    renderSignIn(res.error === 'denied' ? deniedMessage(res) : 'יש להתחבר מחדש עם Google.');
    return true;
  }
  toast((res && res.message) || 'הפעולה נכשלה', true);
  return false;
}

// ------------------------------------------------------------------ boot
function start() {
  return call('apiBootstrap', { week: S.week }).then(function (res) {
    if (!res.ok) { handleFail(res); return; }
    S.boot = res; S.user = res.user; S.week = res.week.week;
    S.clockSkew = res.serverNow ? res.serverNow - Date.now() : 0;
    renderTop();
    if (S.view === 'home') renderHome(); else go(S.view);
  }).catch(function (e) { toast(e.message, true); });
}

function renderMockBar() {
  var bar = document.getElementById('mockBar');
  if (!MOCK) { bar.hidden = true; return; }
  var M = window.OFEK_ORDERS_MOCK;
  try { var u = localStorage.getItem(MOCK_USER_KEY); if (u) M.setUser(u); } catch (e) {}
  bar.hidden = false;
  bar.innerHTML = '<b>מצב הדגמה מקומי</b> - נתונים לדוגמה בלבד, בלי שרת. משתמש: <select id="mockUser">' +
    Object.keys(M.users).map(function (k) { return '<option value="' + k + '"' + (k === M.getUser() ? ' selected' : '') + '>' + esc(M.users[k].label) + '</option>'; }).join('') +
    '</select> <button type="button" class="btn small" id="mockDeadline">' + (M.isAfterDeadline() ? 'חזרה לשעון הנוכחי' : 'הדמיה: אחרי המועד') + '</button>' +
    ' <button type="button" class="btn small" id="mockReset">איפוס נתוני הדגמה</button>';
  document.getElementById('mockUser').addEventListener('change', function (e) {
    if (!leaveOk()) { e.target.value = M.getUser(); return; }
    M.setUser(e.target.value);
    try { localStorage.setItem(MOCK_USER_KEY, e.target.value); } catch (x) {}
    S.view = 'home'; S.houseId = null; S.dirty = false; start();
  });
  document.getElementById('mockDeadline').addEventListener('click', function () {
    if (!leaveOk()) return;
    if (M.isAfterDeadline()) M.simulateBeforeDeadline(); else M.simulateAfterDeadline();
    S.dirty = false; S.view = 'home'; renderMockBar(); start();
  });
  document.getElementById('mockReset').addEventListener('click', function () {
    M.reset(); S.dirty = false; S.view = 'home'; start();
  });
}

function renderTop() {
  topbar.hidden = false;
  var u = S.user;
  var nav = [['home', 'בתים'], ['summary', 'סיכום שבועי'], ['catalog', 'קטלוג']];
  if (u.canApprove) nav.push(['log', 'יומן']);
  topbar.innerHTML = '<div class="topbar-inner"><img class="logo" alt="" src="./logos/ofek.png"><div class="title">הזמנות שבועיות<div class="who">' +
    esc(u.email) + ' · ' + esc(u.role) + (u.canEdit ? '' : ' · צפייה בלבד') + '</div></div>' +
    (MOCK ? '' : '<button type="button" class="btn small" id="signOutBtn">יציאה</button>') + '</div>' +
    '<div class="nav">' + nav.map(function (n) { return '<button type="button" data-view="' + n[0] + '"' + (S.view === n[0] || (n[0] === 'home' && S.view === 'order') ? ' class="on"' : '') + '>' + n[1] + '</button>'; }).join('') + '</div>';
  var so = document.getElementById('signOutBtn');
  if (so) so.addEventListener('click', function () { if (!leaveOk()) return; clearAuth(); S.boot = null; renderSignIn(); });
}

function leaveOk() {
  if (S.dirty) return confirm('יש שינויים שלא נשמרו. לצאת בלי לשמור?');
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
  el.className = 'countdown';
  if (diff <= 0) {
    el.classList.add('passed');
    el.textContent = 'המועד האחרון עבר (' + label + ')';
    return;
  }
  var mins = Math.floor(diff / 60000), d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), m = mins % 60;
  if (diff < 86400000) el.classList.add('soon');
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
    (b.missingUnits ? '<div class="notice">' + b.missingUnits + ' פריטים פעילים בלי יחידת מידה. אפשר להשלים במסך "קטלוג".</div>' : '') +
    '<div class="meta">שליחת מייל: ' + (b.email && b.email.enabled ? 'פעילה' : 'כבויה') + '</div>';
  bindWeekBar();
}

// ------------------------------------------------------------------ order form
function loadOrder() {
  app.innerHTML = '<div class="msg">טוען…</div>';
  return call('apiGetOrder', { houseId: S.houseId, week: S.week }).then(function (res) {
    if (!res.ok) { handleFail(res); return; }
    S.order = res; S.week = res.week.week; S.dirty = false;
    S.draft = {};
    res.items.forEach(function (it) { S.draft[it.id] = { stock: it.stockValue || '', order: it.orderValue || '' }; });
    if (!S.category || res.categories === undefined) S.category = S.category || null;
    renderOrder();
  });
}

function categoriesOf(items) {
  var out = [];
  ['ירקות ופירות', 'חומרי ניקיון', 'סופר'].forEach(function (c) { if (items.some(function (i) { return i.category === c; })) out.push(c); });
  items.forEach(function (i) { if (out.indexOf(i.category) < 0) out.push(i.category); });
  return out;
}

function qtyBox(it, field, label, disabled) {
  var v = S.draft[it.id] ? S.draft[it.id][field] : '';
  return '<div class="qty"><span class="ql">' + label + '</span>' +
    '<button type="button" data-step="-1" data-id="' + esc(it.id) + '" data-field="' + field + '"' + (disabled ? ' disabled' : '') + ' aria-label="הפחתה">−</button>' +
    '<input type="text" inputmode="decimal" data-id="' + esc(it.id) + '" data-field="' + field + '" value="' + esc(v) + '"' + (disabled ? ' disabled' : '') + ' aria-label="' + label + ' ' + esc(it.name) + '">' +
    '<button type="button" data-step="1" data-id="' + esc(it.id) + '" data-field="' + field + '"' + (disabled ? ' disabled' : '') + ' aria-label="הוספה">+</button></div>';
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
  var html = '<div class="card"><div class="weekbar"><button type="button" class="btn small" data-act="back">→ בתים</button><div class="lbl">' +
    'הזמנה של ' + esc(o.house.name) + ' · ' + statusBadge(st.state || o.state) + '</div></div>' + weekBarHtml(o.week) +
    '<div class="flags-row">' + flagsHtml(st) + '</div>' +
    '<div class="meta">' + (st.approved ? 'אושרה על ידי ' + esc(st.approvedBy) + ' ' + esc(fmtStamp(st.approvedAt)) + ' · ' : '') +
    (st.emailSent ? 'מייל נשלח לאריאנה ' + esc(fmtStamp(st.emailSentAt)) + ' · ' : '') +
    (st.updatedAt ? 'עודכן לאחרונה ' + esc(fmtStamp(st.updatedAt)) + ' ' + esc(st.updatedBy) + ' · ' : '') + 'גרסה ' + st.version + '</div>' +
    (o.lockedReason ? '<div class="notice">' + esc(o.lockedReason) + '</div>' : '') +
    (!S.user.canEdit ? '<div class="notice">יש לך הרשאת צפייה בלבד.</div>' : '') + '</div>';
  html += '<div class="tools"><input class="search" id="search" type="search" placeholder="חיפוש פריט…" value="' + esc(S.search) + '">' +
    '<label><input type="checkbox" id="onlyFilled"' + (S.onlyFilled ? ' checked' : '') + '> רק שמולאו</label></div>';
  if (!q) {
    html += '<div class="tabs">' + cats.map(function (c) {
      var n = o.items.filter(function (i) { return i.category === c; }).length;
      return '<button type="button" data-cat="' + esc(c) + '"' + (c === S.category ? ' class="on"' : '') + '>' + esc(c) + ' <span class="cnt">(' + n + ')</span></button>';
    }).join('') + '</div>';
  }
  var lastSub = null, lastCat = null;
  if (!list.length) html += '<div class="msg">לא נמצאו פריטים</div>';
  list.forEach(function (it) {
    if (q && it.category !== lastCat) { html += '<div class="subhead">' + esc(it.category) + '</div>'; lastCat = it.category; lastSub = null; }
    if (it.sub && it.sub !== lastSub && !(it.sub === it.category)) { html += '<div class="subhead">' + esc(it.sub) + '</div>'; }
    lastSub = it.sub;
    var d = S.draft[it.id] || {};
    html += '<div class="item' + (d.order || d.stock ? ' filled' : '') + '" data-item="' + esc(it.id) + '"><div class="name">' + esc(it.name) + unitHtml(it) + '</div>' +
      '<div class="qty-row">' + (it.stock ? qtyBox(it, 'stock', 'מלאי', !o.editable) : '') + qtyBox(it, 'order', 'הזמנה', !o.editable) + '</div></div>';
  });
  app.innerHTML = html;

  var acts = [];
  if (o.editable) {
    acts.push('<button type="button" class="btn" data-act="copy"' + (o.previousWeek ? '' : ' disabled') + '>העתקה מהשבוע הקודם</button>');
    acts.push('<button type="button" class="btn primary" data-act="save">שמירה</button>');
  }
  if (o.canApprove) acts.push('<button type="button" class="btn gold" data-act="approve">אישור</button>');
  if (o.canReopen) acts.push('<button type="button" class="btn danger" data-act="reopen">פתיחה מחדש</button>');
  acts.push('<button type="button" class="btn" data-act="print">הדפסה</button>');
  acts.push('<button type="button" class="btn" data-act="pdf">PDF / שיתוף</button>');
  acts.push('<button type="button" class="btn" data-act="history">היסטוריה</button>');
  setActionBar(acts);
  app.insertAdjacentHTML('beforeend', '<details class="card logbox"' + (S.logOpen ? ' open' : '') + '><summary>יומן שינויים של ההזמנה של ' + esc(o.house.name) +
    ' (' + (o.log ? o.log.length : 0) + ')</summary>' + logTableHtml(o.log) + '</details>');
  var lb = app.querySelector('.logbox');
  if (lb) lb.addEventListener('toggle', function () { S.logOpen = lb.open; });
  bindWeekBar();
  bindOrderInputs();
}

function setActionBar(buttons) {
  var bar = document.getElementById('actionbar');
  if (!bar) { bar = document.createElement('div'); bar.id = 'actionbar'; bar.className = 'actionbar noprint'; document.body.appendChild(bar); }
  bar.hidden = !buttons.length;
  bar.innerHTML = '<div class="actionbar-inner">' + (S.dirty ? '<div class="dirty">יש שינויים שלא נשמרו</div>' : '') + buttons.join('') + '</div>';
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
      S.dirty = true;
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
  S.dirty = true;
  var inp = app.querySelectorAll('.qty input[data-id="' + id + '"]');
  Array.prototype.forEach.call(inp, function (i) { i.value = S.draft[id][i.getAttribute('data-field')]; });
  var item = app.querySelector('.item[data-item="' + id + '"]');
  var d = S.draft[id];
  if (item) item.classList.toggle('filled', !!(d.order || d.stock));
  updateDirtyBar();
}
function updateDirtyBar() {
  var inner = document.querySelector('#actionbar .actionbar-inner');
  if (!inner) return;
  var d = inner.querySelector('.dirty');
  if (S.dirty && !d) inner.insertAdjacentHTML('afterbegin', '<div class="dirty">יש שינויים שלא נשמרו</div>');
  if (!S.dirty && d) d.remove();
}

function draftLines() {
  return S.order.items.map(function (it) { var d = S.draft[it.id] || {}; return { id: it.id, stock: d.stock || '', order: d.order || '' }; });
}
function applyOrder(res) {
  S.order = res; S.dirty = false; S.draft = {};
  res.items.forEach(function (it) { S.draft[it.id] = { stock: it.stockValue || '', order: it.orderValue || '' }; });
  renderOrder();
}
function afterWrite(res, okMsg) {
  if (!res.ok) {
    if (res.error === 'conflict') { toast(res.message, true); S.dirty = false; loadOrder(); return; }
    handleFail(res);
    if (res.error === 'locked') { S.dirty = false; loadOrder(); }
    return;
  }
  applyOrder(res);
  toast(okMsg);
}

function saveDraft() {
  call('apiSaveDraft', { houseId: S.houseId, week: S.week, version: S.order.status.version, lines: draftLines() })
    .then(function (r) { afterWrite(r, 'השינויים נשמרו'); });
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
    S.dirty = true;
    renderOrder();
    toast('הועתקו ' + n + ' פריטים מהשבוע ' + dispDate(res.previousWeek) + '. בדקו ושמרו.');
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
  var html = '<div class="card"><b>קטלוג</b> · ' + c.items.length + ' פריטים · <span class="missing-unit">' + c.missingUnits + ' פריטים פעילים בלי יחידה</span>' +
    (c.canManageCatalog ? '<div class="meta">אפשר לערוך יחידה ולהפעיל/להשבית פריט. אפשר לערוך גם ישירות בלשונית "קטלוג" בגיליון.</div>' : '<div class="meta">צפייה בלבד. עריכת יחידות מותרת למאשר/ת ולמנהל.</div>') +
    '<div class="tools"><input class="search" id="catSearch" type="search" placeholder="חיפוש…" value="' + esc(S.catalogSearch) + '">' +
    '<label><input type="checkbox" id="catMissing"' + (S.catalogMissingOnly ? ' checked' : '') + '> רק בלי יחידה</label></div></div>';
  html += '<div class="sumwrap"><table class="cat catalog-table"><thead><tr><th>קטגוריה</th><th>תת-קטגוריה</th><th>שם המוצר</th><th>יחידה</th><th>פעיל</th></tr></thead><tbody>';
  c.items.forEach(function (it) {
    if (q && it.name.indexOf(q) < 0) return;
    if (S.catalogMissingOnly && it.unit) return;
    html += '<tr class="' + (it.active ? '' : 'inactive') + '"><td>' + esc(it.category) + '</td><td>' + esc(it.sub) + '</td><td>' + esc(it.name) + '<span class="cat-hint">' + esc(it.category) + (it.sub && it.sub !== it.category ? ' · ' + esc(it.sub) : '') + '</span></td><td>' +
      (c.canManageCatalog ? '<input class="unit-in" data-unit="' + esc(it.id) + '" value="' + esc(it.unit) + '" placeholder="יחידה חסרה">' : (it.unit ? esc(it.unit) : '<span class="missing-unit">יחידה חסרה</span>')) +
      '</td><td>' + (c.canManageCatalog ? '<input type="checkbox" data-active="' + esc(it.id) + '"' + (it.active ? ' checked' : '') + '>' : (it.active ? 'כן' : 'לא')) + '</td></tr>';
  });
  html += '</tbody></table></div>';
  app.innerHTML = html;
  var cs = document.getElementById('catSearch');
  cs.addEventListener('input', function () { S.catalogSearch = cs.value; var p = cs.selectionStart; renderCatalog(); var c2 = document.getElementById('catSearch'); c2.focus(); try { c2.setSelectionRange(p, p); } catch (e) {} });
  document.getElementById('catMissing').addEventListener('change', function (e) { S.catalogMissingOnly = e.target.checked; renderCatalog(); });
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
function makePdf(html, name) {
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

// ------------------------------------------------------------------ events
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
  if (act === 'back') go('home');
  else if (act === 'save') saveDraft();
  else if (act === 'approve') approveOrder();
  else if (act === 'reopen') reopenOrder();
  else if (act === 'copy') copyLastWeek();
  else if (act === 'print') printNow();
  else if (act === 'pdf') sharePdf();
  else if (act === 'history') { S.historyHouse = S.houseId; S.view = 'history'; renderTop(); loadHistory(); }
});
window.addEventListener('beforeunload', function (e) { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });

renderMockBar();
if (MOCK) start();
else { consumeHashToken(); if (getToken() || getSession()) start(); else renderSignIn(); }

window.OFEK_ORDERS_DEBUG = { state: S };
})();
