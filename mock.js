/* שרת מדומה למצב הדגמה (config.mockBackend = true).
 * מחקה את כללי השרת ב-Apps Script:
 *  - לכל בית הזמנה שבועית אחת ונפרדת, שאפשר לעדכן עד המועד (רביעי 23:59).
 *  - מצבים: פתוחה / נעולה / אושרה / נשלחה. אושרה ונשלחה הם סימונים נפרדים; התג מציג את המאוחר.
 *  - אחרי המועד ההזמנה נעולה; מאשר/ת או מנהל יכולים לאשר או לפתוח מחדש.
 *  - מייל אחד לכל בית נשלח (בהדגמה: רק מסומן) אחרי הנעילה, פעם אחת בלבד.
 * הנתונים נשמרים רק בדפדפן, במפתח ofek-orders-mock-db. אין כאן שום נתון אמיתי. */
(function () {
'use strict';
var KEY = 'ofek-orders-mock-db';
var DAY = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
var HOUSES = [
  { id: 'h1', name: 'לוטם', logo: 'lotem' },
  { id: 'h2', name: 'גפן', logo: 'gefen' },
  { id: 'h3', name: 'בית אלישע', logo: 'elisha' }
];
var USERS = {
  manager: { email: 'moshe@ofek.care', role: 'מנהל', houses: null, label: 'מנהל (משה)' },
  approver: { email: 'approver@ofek.care', role: 'מאשר/ת', houses: null, label: 'מאשר/ת (אריאנה) - כתובת לדוגמה' },
  lotem: { email: 'guide-lotem@ofek.care', role: 'מדריך', houses: ['h1'], label: 'מדריך לוטם - כתובת לדוגמה' },
  gefen: { email: 'guide-gefen@ofek.care', role: 'מדריך', houses: ['h2'], label: 'מדריך גפן - כתובת לדוגמה' },
  elisha: { email: 'guide-elisha@ofek.care', role: 'מדריך', houses: ['h3'], label: 'מדריך בית אלישע - כתובת לדוגמה' },
  viewer: { email: 'viewer@ofek.care', role: 'מדריך', houses: null, viewer: true, label: 'צופה בלבד - כתובת לדוגמה' }
};
var SETTINGS = { weekStartDay: 0, deadlineDay: 3, deadlineTime: '23:59', deadlineBeforeStart: false, lockAfterDeadline: true, emailEnabled: true, orderEmail: 'arianas@ofek.care' };

var db = null;
var seedPromise = null;
var currentUser = 'manager';

function pad(n) { return (n < 10 ? '0' : '') + n; }
function ymdUtc(ms) { var d = new Date(ms); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
function toUtc(ymd) { var p = ymd.split('-').map(Number); return Date.UTC(p[0], p[1] - 1, p[2]); }
function addDays(ymd, n) { return ymdUtc(toUtc(ymd) + n * 86400000); }
function dow(ymd) { return new Date(toUtc(ymd)).getUTCDay(); }
function todayLocal() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now()));
}
function tzOffset(ms) {
  var parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms));
  var o = {}; parts.forEach(function (p) { o[p.type] = p.value; });
  var h = Number(o.hour) % 24;
  return Date.UTC(+o.year, +o.month - 1, +o.day, h, +o.minute, +o.second) - Math.floor(ms / 1000) * 1000;
}
function localToMs(ymd, hhmm) {
  var p = ymd.split('-').map(Number), t = hhmm.split(':').map(Number);
  var guess = Date.UTC(p[0], p[1] - 1, p[2], t[0], t[1]);
  for (var i = 0; i < 2; i++) guess = Date.UTC(p[0], p[1] - 1, p[2], t[0], t[1]) - tzOffset(guess);
  return guess;
}
function weekStartOf(ymd) { return addDays(ymd, -((dow(ymd) - SETTINGS.weekStartDay + 7) % 7)); }
function deadlineFor(week) {
  var day;
  if (SETTINGS.deadlineBeforeStart) {
    var back = (SETTINGS.weekStartDay - SETTINGS.deadlineDay + 7) % 7; if (back === 0) back = 7;
    day = addDays(week, -back);
  } else day = addDays(week, (SETTINGS.deadlineDay - SETTINGS.weekStartDay + 7) % 7);
  return { date: day, ms: localToMs(day, SETTINGS.deadlineTime) };
}
function disp(ymd) { var p = ymd.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
function now() { return Date.now() + ((db && db.clockOffsetMs) || 0); }
function weekInfo(week) {
  var dl = deadlineFor(week), end = addDays(week, 6);
  return { week: week, label: disp(week) + ' - ' + disp(end), end: end, deadlineDate: dl.date, deadlineDayName: DAY[dow(dl.date)],
    deadlineTime: SETTINGS.deadlineTime, deadlineMs: dl.ms,
    deadlineLabel: 'יום ' + DAY[dow(dl.date)] + ' ' + disp(dl.date) + ' ' + SETTINGS.deadlineTime,
    passed: now() > dl.ms, lockAfterDeadline: SETTINGS.lockAfterDeadline };
}
function defaultWeek() { return weekStartOf(todayLocal()); }
function normWeek(week) { return week ? weekStartOf(week) : null; }
function stamp(ms) {
  var t = ms == null ? now() : ms; return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(t)).replace(',', '') + '.' + ('00' + new Date(t).getMilliseconds()).slice(-3);
}
function stampValue(s) {
  var m = String(s || '').match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.(\d{3}))?/);
  return m ? Number(m[3] + m[2] + m[1] + ('0' + m[4]).slice(-2) + m[5] + (m[6] || '00') + (m[7] || '000')) : 0;
}

function load() {
  try { var stored = JSON.parse(localStorage.getItem(KEY) || 'null'); if (stored) db = stored; } catch (e) {}
  if (db) { if (!db.mail) db.mail = {}; return db; }
  db = { catalog: null, status: {}, lines: {}, log: [], mail: {}, clockOffsetMs: 0 };
  return db;
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) {} }

function ensureSeed() {
  load();
  if (db.catalog) return Promise.resolve();
  if (!seedPromise) {
    seedPromise = fetch('./catalog-seed.json').then(function (r) { return r.json(); }).then(function (rows) {
      db.catalog = rows.map(function (r) {
        return { id: r.id, category: r.category, sub: r.sub, name: r.name, unit: r.unit || '', stock: !!r.stock, active: !!r.active, sort: r.sort, source: r.source, houses: null };
      });
      seedDemo();
      save();
    });
  }
  return seedPromise;
}

function skey(week, hid) { return week + '|' + hid; }
function getStatus(week, hid) {
  return db.status[skey(week, hid)] || { version: 0, reopened: false, approved: false, approvedBy: '', approvedAt: '', emailSent: false, emailSentAt: '', updatedAt: '', updatedBy: '' };
}
function getLines(week, hid) { return db.lines[skey(week, hid)] || {}; }

function computeState(st, info) {
  // נפתחה מחדש ועוד לא אושרה שוב: ההזמנה פתוחה לעריכה. סימון "מייל נשלח" נשאר מוצג בנפרד.
  if (st.reopened && !st.approved) return 'פתוחה';
  if (st.approved && st.emailSent) return stampValue(st.approvedAt) > stampValue(st.emailSentAt) ? 'אושרה' : 'נשלחה';
  if (st.approved) return 'אושרה';
  if (st.emailSent) return 'נשלחה';
  if (info.passed && SETTINGS.lockAfterDeadline && !st.reopened) return 'נעולה';
  return 'פתוחה';
}
function isLocked(st, info) {
  if (st.approved) return true;
  return info.passed && SETTINGS.lockAfterDeadline && !st.reopened;
}

function seedDemo() {
  var cur = defaultWeek();
  var demo = [
    { h1: { I001: ['', '5'], I002: ['', '4'], I019: ['', '3'], I027: ['1', '2'], I055: ['2', '6'] },
      h2: { I001: ['', '3'], I004: ['', '2'], I020: ['', '4'], I038: ['3', '4'], I101: ['1', '6'] },
      h3: { I003: ['', '6'], I006: ['', '2'], I021: ['', '2'], I030: ['1', '1'], I109: ['1', '2'] } },
    { h1: { I001: ['', '4'], I005: ['', '2'], I022: ['', '1'], I038: ['2', '3'] },
      h2: { I002: ['', '5'], I019: ['', '2'], I055: ['1', '5'], I096: ['1', '3'] },
      h3: { I001: ['', '2'], I023: ['', '3'], I074: ['0', '2'], I112: ['1', '2'] } }
  ];
  demo.forEach(function (wk, i) {
    var week = addDays(cur, -7 * (i + 1));
    var dl = deadlineFor(week).ms;
    Object.keys(wk).forEach(function (hid) {
      var lines = {};
      Object.keys(wk[hid]).forEach(function (id) { lines[id] = { stock: wk[hid][id][0], order: wk[hid][id][1] }; });
      db.lines[skey(week, hid)] = lines;
      var approved = !(i === 1 && hid === 'h3');
      db.status[skey(week, hid)] = { version: 4, reopened: false, approved: approved, approvedBy: approved ? 'approver@ofek.care' : '',
        approvedAt: approved ? stamp(dl + 20 * 3600000) : '', emailSent: true, emailSentAt: stamp(dl + 10 * 60000),
        updatedAt: stamp(dl - 3600000), updatedBy: 'guide@ofek.care' };
      db.mail[skey(week, hid)] = { state: 'נשלח', at: stamp(dl + 10 * 60000) };
      var hname = houseById(hid).name;
      Object.keys(lines).forEach(function (id) {
        var c = db.catalog.filter(function (x) { return x.id === id; })[0];
        db.log.push([stamp(dl - 2 * 3600000), 'guide-' + hid + '@ofek.care', hname, week, c ? c.name : id, 'הזמנה', '', lines[id].order, 'מילוי']);
      });
      db.log.push([stamp(dl + 10 * 60000), 'טריגר מייל', hname, week, '', 'מייל', '', SETTINGS.orderEmail, 'מייל נשלח']);
      if (approved) db.log.push([stamp(dl + 20 * 3600000), 'approver@ofek.care', hname, week, '', 'סטטוס', 'נשלחה', 'אושרה', 'אישור']);
    });
  });
}

function user() { return USERS[currentUser] || USERS.manager; }
function auth() {
  var u = user();
  var canEdit = !u.viewer;
  return { email: u.email, role: u.role, canEdit: canEdit,
    canApprove: canEdit && (u.role === 'מאשר/ת' || u.role === 'מנהל'),
    canManageCatalog: canEdit && (u.role === 'מאשר/ת' || u.role === 'מנהל'),
    canManageUsers: canEdit && (u.role === 'מאשר/ת' || u.role === 'מנהל'),
    name: u.label.split(' - ')[0],
    allowedHouses: u.role === 'מנהל' ? null : u.houses };
}
function allowed(a, hid) { return !a.allowedHouses || a.allowedHouses.indexOf(hid) >= 0; }
function visibleHouses(a) { return HOUSES.filter(function (h) { return allowed(a, h.id); }); }
function houseById(id) { return HOUSES.filter(function (h) { return h.id === id; })[0]; }
function fail(message, error) { return { ok: false, error: error || 'bad_request', message: message }; }
function pub(c) { return { id: c.id, category: c.category, sub: c.sub, name: c.name, unit: c.unit, stock: c.stock, active: c.active, sort: c.sort, missingUnit: !c.unit, source: c.source }; }
function catalogFor(h) { return db.catalog.filter(function (c) { return c.active && (!c.houses || c.houses.indexOf(h.name) >= 0); }).sort(function (a, b) { return a.sort - b.sort; }); }
function previousWeek(week, hid) {
  var best = '';
  Object.keys(db.status).concat(Object.keys(db.lines)).forEach(function (k) {
    var p = k.split('|');
    if (p[1] === hid && p[0] < week && p[0] > best) best = p[0];
  });
  return best;
}
function log(a, house, week, item, field, before, after, action) { db.log.push([stamp(), typeof a === 'string' ? a : a.email, house, week, item, field, before, after, action]); }
function orderLog(week, hname) {
  return db.log.filter(function (r) { return r[3] === week && r[2] === hname; }).map(function (r) {
    return { time: r[0], user: r[1], item: r[4], field: r[5], before: r[6], after: r[7], action: r[8] };
  }).reverse().slice(0, 300);
}

function buildOrder(a, week, h) {
  var st = getStatus(week, h.id), lines = getLines(week, h.id), info = weekInfo(week);
  var items = catalogFor(h).map(function (c) {
    var l = lines[c.id] || {}; var o = pub(c);
    o.stockValue = c.stock ? (l.stock || '') : ''; o.orderValue = l.order || '';
    return o;
  });
  var locked = isLocked(st, info);
  var reason = '';
  if (locked) reason = st.approved ? 'ההזמנה אושרה ונעולה. רק מאשר/ת או מנהל יכולים לפתוח אותה מחדש.' : 'המועד האחרון עבר וההזמנה נעולה.' + (a.canApprove ? ' אפשר לפתוח אותה מחדש.' : '');
  var status = JSON.parse(JSON.stringify(st));
  status.state = computeState(st, info);
  return { ok: true, house: h, week: info, status: status, state: status.state, items: items,
    editable: a.canEdit && !locked && allowed(a, h.id),
    canApprove: a.canApprove && locked && !st.approved,
    canReopen: a.canApprove && locked,
    lockedReason: reason,
    log: orderLog(week, h.name),
    previousWeek: previousWeek(week, h.id) };
}
function reqHouse(a, id) {
  var h = houseById(id);
  if (!h) return { err: fail('בית לא קיים') };
  if (!allowed(a, h.id)) return { err: fail('אין לך הרשאה לבית הזה', 'denied') };
  return { h: h };
}
function qty(v) {
  var s = String(v == null ? '' : v).trim().replace(',', '.');
  if (s === '') return '';
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(s)) throw new Error('כמות לא תקינה: ' + s);
  return String(Number(s));
}
function checkVersion(p, week, h) {
  var st = getStatus(week, h.id);
  if (Number(p.version) !== st.version) return { err: fail('מישהו אחר עדכן את ההזמנה הזו בינתיים. הנתונים רועננו, בדקו ושמרו שוב.', 'conflict'), st: st };
  return { st: st };
}
function editableErr(a, st, week) {
  if (!a.canEdit) return fail('יש לך הרשאת צפייה בלבד', 'denied');
  var info = weekInfo(week);
  if (st.approved) return fail('ההזמנה אושרה ונעולה. רק מאשר/ת או מנהל יכולים לפתוח אותה מחדש.', 'locked');
  if (info.passed && SETTINGS.lockAfterDeadline && !st.reopened) return fail('המועד האחרון עבר וההזמנה נעולה. רק מאשר/ת או מנהל יכולים לפתוח אותה מחדש.', 'locked');
  return null;
}
function writeLines(a, week, h, lines) {
  var cat = {}; catalogFor(h).forEach(function (c) { cat[c.id] = c; });
  var store = db.lines[skey(week, h.id)] || (db.lines[skey(week, h.id)] = {});
  (lines || []).forEach(function (l) {
    var c = cat[l.id]; if (!c) throw new Error('פריט לא מוכר');
    var s = c.stock ? qty(l.stock) : '', o = qty(l.order);
    var prev = store[c.id] || { stock: '', order: '' };
    if ((prev.stock || '') !== s) log(a, h.name, week, c.name, 'מלאי', prev.stock || '', s, prev.stock ? 'עדכון' : 'מילוי');
    if ((prev.order || '') !== o) log(a, h.name, week, c.name, 'הזמנה', prev.order || '', o, prev.order ? 'עדכון' : 'מילוי');
    if (s === '' && o === '') delete store[c.id]; else store[c.id] = { stock: s, order: o };
  });
}
function bump(week, h, st, extra, by) {
  var n = JSON.parse(JSON.stringify(st));
  n.version = st.version + 1; n.updatedAt = stamp(); n.updatedBy = by;
  Object.keys(extra || {}).forEach(function (k) { n[k] = extra[k]; });
  db.status[skey(week, h.id)] = n;
  return n;
}

/** מדמה את טריגר המייל: אחרי המועד, מייל אחד לכל בית, פעם אחת. */
function runMailTrigger() {
  if (!SETTINGS.emailEnabled || !SETTINGS.orderEmail) return 0;
  var sent = 0;
  var w = defaultWeek();
  for (var i = 0; i < 3; i++, w = addDays(w, -7)) {
    var dl = deadlineFor(w).ms;
    if (dl >= now() || now() - dl > 7 * 86400000) continue;
    (function (week) {
      HOUSES.forEach(function (h) {
        var rec = db.mail[skey(week, h.id)];
        if (rec && (rec.state === 'נשלח' || rec.state === 'בתהליך')) return;
        db.mail[skey(week, h.id)] = { state: 'נשלח', at: stamp() };
        var st = getStatus(week, h.id);
        bump(week, h, st, { emailSent: true, emailSentAt: stamp() }, st.updatedBy);
        log('טריגר מייל', h.name, week, '', 'מייל', '', SETTINGS.orderEmail + ' (הדגמה - לא נשלח בפועל)', 'מייל נשלח');
        sent++;
      });
    })(w);
  }
  save();
  return sent;
}

var api = {
  apiBootstrap: function (p) {
    runMailTrigger();
    var a = auth();
    var week = normWeek(p.week) || defaultWeek();
    var info = weekInfo(week);
    return { ok: true, app: 'הזמנות שבועיות - אופק', user: a,
      houses: visibleHouses(a).map(function (h) {
        var st = getStatus(week, h.id);
        return { id: h.id, name: h.name, logo: h.logo, status: computeState(st, info), approved: st.approved, emailSent: st.emailSent, locked: isLocked(st, info), version: st.version };
      }),
      allHouses: HOUSES, week: info, defaultWeek: defaultWeek(), serverNow: now(),
      categories: ['ירקות ופירות', 'חומרי ניקיון', 'סופר'],
      missingUnits: db.catalog.filter(function (c) { return c.active && !c.unit; }).length,
      email: { enabled: SETTINGS.emailEnabled && !!SETTINGS.orderEmail, to: SETTINGS.orderEmail } };
  },
  apiGetOrder: function (p) {
    runMailTrigger();
    var a = auth(), r = reqHouse(a, p.houseId); if (r.err) return r.err;
    return buildOrder(a, normWeek(p.week) || defaultWeek(), r.h);
  },
  apiSaveDraft: function (p) {
    var a = auth(), r = reqHouse(a, p.houseId); if (r.err) return r.err;
    var week = normWeek(p.week), cv = checkVersion(p, week, r.h); if (cv.err) return cv.err;
    var e = editableErr(a, cv.st, week); if (e) return e;
    try { writeLines(a, week, r.h, p.lines); } catch (ex) { return fail(ex.message); }
    bump(week, r.h, cv.st, {}, a.email); save();
    return buildOrder(a, week, r.h);
  },
  apiApprove: function (p) {
    var a = auth(); if (!a.canApprove) return fail('רק מאשר/ת או מנהל יכולים לאשר', 'denied');
    var r = reqHouse(a, p.houseId); if (r.err) return r.err;
    var week = normWeek(p.week), cv = checkVersion(p, week, r.h); if (cv.err) return cv.err;
    var info = weekInfo(week);
    if (cv.st.approved) return fail('ההזמנה כבר אושרה');
    if (!isLocked(cv.st, info)) return fail('אפשר לאשר רק אחרי שההזמנה ננעלה (אחרי המועד האחרון)', 'locked');
    var before = computeState(cv.st, info);
    bump(week, r.h, cv.st, { approved: true, approvedBy: a.email, approvedAt: stamp(), reopened: false }, a.email);
    log(a, r.h.name, week, '', 'סטטוס', before, 'אושרה', 'אישור'); save();
    return buildOrder(a, week, r.h);
  },
  apiReopen: function (p) {
    var a = auth(); if (!a.canApprove) return fail('רק מאשר/ת או מנהל יכולים לפתוח מחדש', 'denied');
    var r = reqHouse(a, p.houseId); if (r.err) return r.err;
    var week = normWeek(p.week), cv = checkVersion(p, week, r.h); if (cv.err) return cv.err;
    var info = weekInfo(week);
    if (!isLocked(cv.st, info)) return fail('ההזמנה כבר פתוחה');
    var before = computeState(cv.st, info);
    bump(week, r.h, cv.st, { approved: false, approvedBy: '', approvedAt: '', reopened: true }, a.email);
    log(a, r.h.name, week, '', 'סטטוס', before, 'פתוחה', 'פתיחה מחדש'); save();
    return buildOrder(a, week, r.h);
  },
  apiCopyLastWeek: function (p) {
    var a = auth(), r = reqHouse(a, p.houseId); if (r.err) return r.err;
    var week = normWeek(p.week), prev = previousWeek(week, r.h.id);
    if (!prev) return { ok: true, previousWeek: '', lines: [] };
    var lines = getLines(prev, r.h.id);
    return { ok: true, previousWeek: prev, lines: Object.keys(lines).map(function (id) { return { id: id, stock: lines[id].stock, order: lines[id].order }; }) };
  },
  apiSummary: function (p) {
    // מצב הבתים זה לצד זה בלבד. אין כמויות משותפות ואין סכומים בין בתים.
    runMailTrigger();
    var a = auth(), week = normWeek(p.week) || defaultWeek(), info = weekInfo(week);
    return { ok: true, week: info, houses: visibleHouses(a).map(function (h) {
      var st = getStatus(week, h.id), lines = getLines(week, h.id);
      return { id: h.id, name: h.name, logo: h.logo, status: computeState(st, info), approved: st.approved, approvedAt: st.approvedAt,
        emailSent: st.emailSent, emailSentAt: st.emailSentAt, updatedAt: st.updatedAt, updatedBy: st.updatedBy,
        orderedItems: Object.keys(lines).filter(function (id) { return lines[id].order !== ''; }).length };
    }), user: a };
  },
  apiHistory: function (p) {
    runMailTrigger();
    var a = auth(), r = reqHouse(a, p.houseId); if (r.err) return r.err;
    var current = defaultWeek(), weeks = {};
    Object.keys(db.status).concat(Object.keys(db.lines)).forEach(function (k) { var q = k.split('|'); if (q[1] === r.h.id) weeks[q[0]] = true; });
    var out = Object.keys(weeks).filter(function (w) { return w < current; }).sort().reverse().slice(0, 52).map(function (w) {
      var st = getStatus(w, r.h.id), info = weekInfo(w), lines = getLines(w, r.h.id);
      return { week: w, label: info.label, state: computeState(st, info), approved: st.approved, approvedBy: st.approvedBy, approvedAt: st.approvedAt,
        emailSent: st.emailSent, emailSentAt: st.emailSentAt, orderedItems: Object.keys(lines).filter(function (id) { return lines[id].order !== ''; }).length,
        updatedAt: st.updatedAt, updatedBy: st.updatedBy };
    });
    return { ok: true, house: r.h, weeks: out };
  },
  apiCatalog: function () {
    var a = auth();
    return { ok: true, canManageCatalog: a.canManageCatalog, items: db.catalog.map(pub),
      missingUnits: db.catalog.filter(function (c) { return c.active && !c.unit; }).length,
      missingUnitsIncludingInactive: db.catalog.filter(function (c) { return !c.unit; }).length };
  },
  apiUpdateCatalogItem: function (p) {
    var a = auth(); if (!a.canManageCatalog) return fail('רק מאשר/ת או מנהל יכולים לערוך את הקטלוג', 'denied');
    var c = db.catalog.filter(function (x) { return x.id === p.id; })[0];
    if (!c) return fail('פריט לא נמצא');
    if (p.unit !== undefined) { var u = String(p.unit).trim().slice(0, 30); if (u !== c.unit) { log(a, '', '', c.name, 'יחידה', c.unit, u, 'קטלוג'); c.unit = u; } }
    if (p.active !== undefined && !!p.active !== c.active) { log(a, '', '', c.name, 'פעיל', c.active ? 'כן' : 'לא', p.active ? 'כן' : 'לא', 'קטלוג'); c.active = !!p.active; }
    save();
    return api.apiCatalog();
  },
  apiLog: function () {
    var a = auth(); if (!a.canApprove) return fail('רק מאשר/ת או מנהל יכולים לראות את היומן', 'denied');
    var allowedNames = visibleHouses(a).map(function (h) { return h.name; });
    var rows = db.log.slice().reverse().filter(function (r) { return !r[2] || allowedNames.indexOf(r[2]) >= 0; });
    return { ok: true, headers: ['זמן (שעון ישראל)', 'משתמש', 'בית', 'שבוע', 'פריט', 'שדה', 'ערך קודם', 'ערך חדש', 'פעולה'], rows: rows.slice(0, 200) };
  },
  apiSignOut: function () { return { ok: true }; },
  apiAuthOptions: function () { return { ok: true, googleEnabled: false, idLogin: true, codeMin: 4, codeMax: 8, bootstrapAvailable: false }; },
  apiUsers: function () {
    var a = auth();
    if (!a.canApprove) return { ok: false, error: 'denied', message: 'רק מנהל או מאשר/ת יכולים לנהל משתמשים' };
    return { ok: true, users: demoUsers().map(pubDemoUser), houses: HOUSES.map(function (h) { return { id: h.id, name: h.name }; }),
      options: { multiHouse: true, codeMin: 4, codeMax: 8, googleEnabled: true, storeFullId: false },
      roles: a.role === 'מנהל' ? ['מדריך', 'מאשר/ת', 'מנהל', 'צופה'] : ['מדריך', 'מאשר/ת', 'צופה'] };
  },
  apiUserAdd: function (p) {
    var a = auth(); if (!a.canApprove) return { ok: false, error: 'denied' };
    var list = demoUsers();
    var name = String(p.name || '').trim();
    if (!name) return { ok: false, error: 'bad_request', message: 'יש להזין שם' };
    var houses = (p.houses || []).filter(function (h) { return h !== 'הכל'; });
    var role = p.role || 'מדריך';
    if (role === 'מדריך' && !houses.length) return { ok: false, error: 'bad_request', message: 'יש לבחור לפחות בית אחד למדריך' };
    var code = p.code ? String(p.code) : String(100000 + Math.floor(Math.random() * 900000));
    var u = { uid: 'd' + Date.now(), name: name, role: role, last3: String(p.id || '').replace(/\D/g, '').slice(-3),
      houses: houses.length ? houses.map(function (id) { return HOUSES.filter(function (h) { return h.id === id; })[0].name; }).join(', ') : 'הכל',
      houseIds: houses.length ? houses : null, active: true, locked: false };
    list.push(u); save();
    return { ok: true, uid: u.uid, code: code, generated: !p.code, users: list.map(pubDemoUser) };
  },
  apiUserUpdate: function (p) {
    var u = demoUsers().filter(function (x) { return x.uid === p.uid; })[0]; if (!u) return { ok: false, message: 'המשתמש לא נמצא' };
    if (p.role) u.role = p.role;
    if (p.houses) {
      var houses = p.houses.filter(function (h) { return h !== 'הכל'; });
      if (u.role === 'מדריך' && !houses.length) return { ok: false, message: 'יש לבחור לפחות בית אחד למדריך' };
      u.houseIds = houses.length ? houses : null;
      u.houses = houses.length ? houses.map(function (id) { return HOUSES.filter(function (h) { return h.id === id; })[0].name; }).join(', ') : 'הכל';
    }
    save(); return window.OFEK_ORDERS_MOCK_USERS_LIST();
  },
  apiUserResetCodeToId: function (p) {
    var r = window.OFEK_ORDERS_MOCK_USERS_LIST(); r.resetToId = true; r.uid = p.uid; return r;
  },
  apiUserResetCode: function (p) {
    var code = p.code ? String(p.code) : String(100000 + Math.floor(Math.random() * 900000));
    var r = window.OFEK_ORDERS_MOCK_USERS_LIST(); r.code = code; r.uid = p.uid; return r;
  },
  apiUserUnlock: function (p) { demoUsers().forEach(function (u) { if (u.uid === p.uid) u.locked = false; }); save(); return window.OFEK_ORDERS_MOCK_USERS_LIST(); },
  apiUserDeactivate: function (p) { demoUsers().forEach(function (u) { if (u.uid === p.uid) u.active = false; }); save(); return window.OFEK_ORDERS_MOCK_USERS_LIST(); },
  apiUserActivate: function (p) { demoUsers().forEach(function (u) { if (u.uid === p.uid) u.active = true; }); save(); return window.OFEK_ORDERS_MOCK_USERS_LIST(); },
};


// משתמשי הדגמה בלבד: אין כאן ת"ז או קוד אמיתיים, רק 3 ספרות לדוגמה.
function demoUsers() {
  load();
  if (!db.users) {
    db.users = [
      { uid: 'd1', name: 'מדריך לדוגמה - לוטם', role: 'מדריך', last3: '101', houses: 'לוטם', houseIds: ['h1'], active: true, locked: false },
      { uid: 'd2', name: 'מדריך לדוגמה - גפן ובית אלישע', role: 'מדריך', last3: '202', houses: 'גפן, בית אלישע', houseIds: ['h2', 'h3'], active: true, locked: false },
      { uid: 'd3', name: 'מאשר/ת לדוגמה', role: 'מאשר/ת', last3: '303', houses: 'הכל', houseIds: null, active: true, locked: true }
    ];
  }
  return db.users;
}
function pubDemoUser(u) {
  return { uid: u.uid, name: u.name, role: u.role, houses: u.houses, houseIds: u.houseIds, idMasked: '••••••' + u.last3, active: u.active, locked: u.locked, lockedUntil: 0, hasCode: true };
}
window.OFEK_ORDERS_MOCK_USERS_LIST = function () { return { ok: true, users: demoUsers().map(pubDemoUser) }; };

window.OFEK_ORDERS_MOCK = {
  users: USERS,
  getUser: function () { return currentUser; },
  setUser: function (k) { if (USERS[k]) currentUser = k; },
  reset: function () { db = { catalog: null, status: {}, lines: {}, log: [], mail: {}, clockOffsetMs: 0 }; seedPromise = null; try { localStorage.removeItem(KEY); } catch (e) {} },
  /** הדגמה בלבד: מזיז את השעון של השרת המדומה אל אחרי המועד של השבוע הנוכחי. */
  simulateAfterDeadline: function () {
    load();
    var dl = deadlineFor(weekStartOf(todayLocal())).ms;
    db.clockOffsetMs = Math.max(0, dl + 10 * 60000 - Date.now());
    save();
  },
  simulateBeforeDeadline: function () { load(); db.clockOffsetMs = 0; save(); },
  isAfterDeadline: function () { load(); return !!db.clockOffsetMs; },
  mailRecords: function () { load(); return JSON.parse(JSON.stringify(db.mail || {})); },
  call: function (action, payload) {
    return ensureSeed().then(function () {
      load();
      var fn = api[action];
      if (!fn) return { ok: false, error: 'unknown_action' };
      return JSON.parse(JSON.stringify(fn(payload || {})));
    });
  }
};
})();
