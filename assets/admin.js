/* 10-Minute Worksheets | Binary Star | (c) Ashwini Kumar Mathur
   Class dashboard. Only the course admin's Google account can read every student's
   record (enforced by the Firestore rules); anyone else sees a polite "not allowed".
   One dashboard for both courses: the switcher shows Computer Vision or AI and ML.
   Both sites share one Firebase project, so each course's students are told apart by
   what they did there: ticks on that course's worksheets (a01.. or r01..) or likes on
   its lectures. The dashboard only reads; it never writes to a student's record. */
(function () {
  'use strict';

  // Refuse to run inside another site's frame (clickjacking).
  if (window.top !== window.self) {
    try { window.top.location = window.location.href; } catch (e) { document.documentElement.style.display = 'none'; }
    return;
  }
  function readConfig() {
    try { return JSON.parse(document.getElementById('site-config').textContent); } catch (e) { return {}; }
  }
  var SITE = readConfig();
  var CFG = SITE.firebase && SITE.firebase.apiKey ? SITE.firebase : null;
  var SDK = SITE.firebaseSdk || 'https://www.gstatic.com/firebasejs/10.12.2/';
  var DAY = 864e5;

  // The two courses live on one origin: CV at the site root, AI and ML under /ai-ml/.
  var HERE = /^\/ai-ml\//.test(location.pathname) ? 'aiml' : 'cv';
  var COURSES = [
    { key: 'cv', name: 'Computer Vision', path: '/admin.html', site: '/', course: null },
    { key: 'aiml', name: 'AI and ML', path: '/ai-ml/admin.html', site: '/ai-ml/', course: null }
  ];
  COURSES.forEach(function (c) { if (c.key === HERE) c.course = SITE.course || []; });
  var CUR = null, COURSE = [], IDS = {}, VIDEO = {}, N = 0;

  function courseOf(key) { return COURSES.filter(function (c) { return c.key === key; })[0] || COURSES[0]; }
  function useCourse(key) {
    CUR = courseOf(key);
    COURSE = CUR.course || [];
    IDS = {}; COURSE.forEach(function (w) { IDS[w.id] = w; });
    VIDEO = {}; COURSE.forEach(function (w) { w.videos.forEach(function (v) { if (!VIDEO[v.id]) VIDEO[v.id] = { title: v.title, ws: w }; }); });
    N = COURSE.length;
  }
  // the other course's worksheet list comes from its own admin page (same origin, read only)
  function fetchCourse(c) {
    if (c.course) return Promise.resolve();
    return fetch(c.path, { credentials: 'omit', cache: 'no-cache' }).then(function (r) { return r.text(); }).then(function (html) {
      var doc = new DOMParser().parseFromString(html, 'text/html');
      var el = doc.getElementById('site-config');
      c.course = (JSON.parse(el ? el.textContent : '{}').course) || [];
    }).catch(function () { c.course = []; });
  }
  // Address: #cv/students. Old links (#cv, #aiml) still open that course's home view.
  var VIEWS = ['home', 'students', 'worksheets', 'lectures', 'messages'];
  function readHash() {
    var out = {};
    (location.hash || '').slice(1).split('/').forEach(function (p) {
      if (p === 'cv' || p === 'aiml') out.course = p;
      else if (VIEWS.indexOf(p) !== -1) out.view = p;
    });
    return out;
  }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function savedCourse() {
    var h = readHash().course, k = lsGet('adm-course');
    return h || (k === 'cv' || k === 'aiml' ? k : HERE);
  }
  useCourse(savedCourse());

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function when(ts) { return ts && ts.toDate ? ts.toDate() : null; }
  function ago(d) {
    if (!d) return '—';
    var s = (Date.now() - d.getTime()) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ago';
    if (s < 86400 * 30) return Math.floor(s / 86400) + ' d ago';
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }

  var fb = null, user = null, raw = [], students = [], unknown = 0, stats = {}, allMsgs = [], msgs = [];
  var view = readHash().view || 'home', loadedAt = null, loading = false;
  var ui = { q: '', filter: 'all', sort: 'done', limit: 40, range: 7, bar: -1, wsSort: 'course', since: 0 };

  /* ---------- gate ---------- */
  // loading | out (sign in) | denied (wrong account) | error (offline, can retry) | in
  function gate(state, text) {
    $('gate').hidden = state === 'in';
    $('adm').hidden = state !== 'in';
    var b = $('gate-signin');
    b.hidden = state === 'denied' || state === 'error';
    b.disabled = state === 'loading';
    b.querySelector('span').textContent = state === 'loading' ? 'Loading…' : 'Sign in with Google';
    $('gate-retry').hidden = state !== 'error';
    $('gate-out').hidden = state !== 'denied';
    $('gate-lede').textContent = text || '';
  }
  var toastTimer;
  function toast(text) {
    $('toast').textContent = text;
    $('toast').classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { $('toast').classList.remove('on'); }, 3000);
  }

  function init() {
    if (!CFG) { gate('error', 'Firebase is not configured for this site.'); return; }
    gate('loading');
    Promise.all([import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore-lite.js')])
      .then(function (m) {
        var app = m[0].initializeApp(CFG);
        fb = { a: m[1], f: m[2], auth: m[1].getAuth(app), db: m[2].getFirestore(app) };
        fb.a.onAuthStateChanged(fb.auth, function (u) {
          user = u;
          renderAuth();
          if (!u) { forget(); gate('out', 'Sign in to see how your class is doing.'); return; }
          load();
        });
      })
      .catch(function () { gate('error', 'Could not connect. Check your internet and try again.'); });
  }

  function signIn() {
    var provider = new fb.a.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    fb.a.signInWithPopup(fb.auth, provider).catch(function (err) {
      if (err && err.code === 'auth/popup-blocked') fb.a.signInWithRedirect(fb.auth, provider);
    });
  }

  function renderAuth() {
    $('auth').innerHTML = user
      ? '<button type="button" class="me" id="me" aria-label="Account" aria-expanded="false">' + avatar({ name: user.displayName, email: user.email, photo: user.photoURL }) + '</button>' +
        '<div class="menu" id="menu" hidden><p>' + esc(user.displayName || '') + '<br><small>' + esc(user.email || '') + '</small></p>' +
        '<button type="button" class="btn btn-wide" id="adm-refresh">Refresh</button><button type="button" class="btn btn-plain btn-wide" id="signout">Sign out</button></div>'
      : '';
  }
  function toggleMenu(on) {
    if (!$('menu')) return;
    $('menu').hidden = !on;
    $('me').setAttribute('aria-expanded', String(on));
  }
  // signed out: leave no student data behind on the page
  function forget() {
    raw = []; students = []; allMsgs = []; msgs = []; stats = {}; loadedAt = null;
    if ($('sheet').open) $('sheet').close();
    $('sheet').innerHTML = ''; $('main').innerHTML = '';
  }

  /* ---------- data ---------- */
  function load() {
    if (loading || !user) return;
    loading = true;
    var F = fb.f, who = user.uid;
    if (!loadedAt) gate('loading');
    $('auth').classList.add('busy');
    Promise.all([F.getDocs(F.collection(fb.db, 'users')), F.getDocs(F.collection(fb.db, 'stats')),
                 F.getDocs(F.query(F.collection(fb.db, 'feedback'), F.orderBy('at', 'desc'), F.limit(200))),
                 Promise.all(COURSES.map(fetchCourse))])
      .then(function (r) {
        if (!user || user.uid !== who) return;
        raw = [];
        r[0].forEach(function (d) { raw.push({ uid: d.id, v: d.data() }); });
        stats = {};
        r[1].forEach(function (d) { stats[d.id] = d.data(); });
        allMsgs = [];
        r[2].forEach(function (d) { var v = d.data(); v.id = d.id; allMsgs.push(v); });
        var again = !!loadedAt;
        loadedAt = new Date();
        useCourse(CUR.key);
        build();
        gate('in');
        go(view);
        if (again) toast('Up to date');
      })
      .catch(function (e) {
        if (!user || user.uid !== who) return;
        if (e && e.code === 'permission-denied') {
          forget();
          gate('denied', 'You are signed in as ' + (user.email || 'this account') + ', which is not the course admin account.');
        } else if (loadedAt) {
          toast('Could not refresh. Showing earlier data.');
        } else {
          gate('error', 'Could not load the class data. Check your internet and try again.');
        }
      })
      .then(function () {
        loading = false; $('auth').classList.remove('busy');
        if (user && user.uid !== who) load();          // the account changed while loading
      });
  }

  /* ---------- one course's students ---------- */
  // A student belongs to a course when they ticked one of its worksheets or liked one of its lectures.
  function ofCourse(v, c) {
    var ids = {}, vids = {};
    (c.course || []).forEach(function (w) { ids[w.id] = 1; w.videos.forEach(function (x) { vids['v_' + x.id] = 1; }); });
    return Object.keys(v.done || {}).some(function (k) { return ids[k]; }) ||
      Object.keys(v.reacts || {}).some(function (k) { return vids[k]; });
  }
  function build() {
    students = []; unknown = 0;
    var mine = {}, known = {};
    raw.forEach(function (rec) {
      var v = rec.v;
      if (!COURSES.some(function (c) { return ofCourse(v, c); })) { unknown++; return; }
      known[rec.uid] = 1;
      if (!ofCourse(v, CUR)) return;
      mine[rec.uid] = 1;
      var doneIds = Object.keys(v.done || {}).filter(function (k) { return IDS[k]; });
      var last = null;
      var week = 0, from = new Date().setHours(0, 0, 0, 0) - 6 * DAY;   // today and the six days before, as in the chart
      doneIds.forEach(function (k) { var t = when(v.done[k]); if (!t) return; if (!last || t > last) last = t; if (t.getTime() >= from) week++; });
      students.push({
        uid: rec.uid, name: v.name || '(no name)', email: v.email || '', photo: v.photo || '',
        done: v.done || {}, doneIds: doneIds, n: doneIds.length, week: week, lastDone: last,
        seen: when(v.lastSeen), created: when(v.created),
        likes: Object.keys(v.reacts || {}).filter(function (k) { return k.indexOf('v_') === 0 && VIDEO[k.slice(2)]; }).length,
        sub: !!(v.reacts && v.reacts.channel)
      });
    });
    students.sort(function (a, b) { return b.n - a.n || (b.seen || 0) - (a.seen || 0); });
    // messages: from this course's students, plus senders whose course is not known yet
    msgs = allMsgs.filter(function (m) { m.unknown = !known[m.uid]; return mine[m.uid] || m.unknown; });
  }

  function renderSwitch() {
    $('adm-course').innerHTML = COURSES.map(function (c) {
      return '<button type="button" data-course="' + c.key + '" aria-pressed="' + (c.key === CUR.key) + '" aria-label="' + esc(c.name) + '">' +
        (c.key === 'cv' ? 'Vision' : 'AI &amp; ML') + '</button>';
    }).join('');
  }
  function switchCourse(key) {
    if (!key || key === CUR.key) return;
    useCourse(key);
    lsSet('adm-course', key);
    ui.q = ''; ui.filter = 'all'; ui.limit = 40; ui.bar = -1;
    build();
    history.replaceState(null, '', '#' + key + '/' + view);
    go(view);
  }

  /* ---------- small helpers ---------- */
  function many(n, one, more) { return n + ' ' + (n === 1 ? one : more || one + 's'); }
  function pct(a, b) { return b ? Math.round(100 * a / b) : 0; }
  function icon(n) { return '<svg aria-hidden="true"><use href="#i-' + n + '"/></svg>'; }
  function first(s) { return s.name === '(no name)' ? 'there' : s.name.trim().split(/\s+/)[0]; }
  function avatar(s) {
    return '<span class="av" aria-hidden="true">' + (s.photo ? '<img src="' + esc(s.photo) + '" alt="" width="44" height="44" loading="lazy" decoding="async" referrerpolicy="no-referrer">'
      : esc((((s.name !== '(no name)' && s.name) || s.email || '?').trim()[0] || '?').toUpperCase())) + '</span>';
  }
  function meter(p) { return '<span class="meter" aria-hidden="true"><i style="width:' + p + '%"></i></span>'; }
  function active(s) { return !!s.seen && Date.now() - s.seen.getTime() < 7 * DAY; }
  function quiet(s) { return !active(s) && s.n < N; }
  function likesOf(id) { return Math.max(0, (stats['v_' + id] || {}).likes || 0); }
  function nextWs(s) { return COURSE.filter(function (w) { return !s.done[w.id]; })[0]; }
  function person(uid) { return students.filter(function (s) { return s.uid === uid; })[0]; }
  var FILTERS = {
    all: ['All', function () { return true; }],
    active: ['Active', active],
    done7: ['Celebrate', function (s) { return s.week > 0; }],
    quiet: ['Nudge', quiet],
    fresh: ['Not started', function (s) { return s.n === 0; }],
    finished: ['Finished', function (s) { return N > 0 && s.n >= N; }]
  };
  // Opens a friendly draft in the teacher's own mail app; nothing is sent from here.
  function mail(s, kind) {
    var nx = nextWs(s), link = location.origin + CUR.site, subj, body;
    if (kind === 'cheer') {
      subj = 'Well done' + (first(s) === 'there' ? '' : ', ' + first(s)) + '!';
      body = 'Hi ' + first(s) + ',\n\nI saw you finished ' + many(s.week, 'worksheet') + ' this week. That makes ' + s.n + ' of ' + N + ' in ' + CUR.name + '. Great work!' +
        (nx ? '\n\nNext up: ' + nx.title + '.\n' + link : '');
    } else {
      subj = 'Ready for your next 10 minutes?';
      body = 'Hi ' + first(s) + ',\n\n' + (s.n ? 'You have already finished ' + many(s.n, 'worksheet') + ' in ' + CUR.name + '. Nice going!' : 'Your ' + CUR.name + ' worksheets are ready when you are.') +
        (nx ? '\n\nA good one to try next is "' + nx.title + '". It takes about 10 minutes.\n' + link : '') + '\n\nIf anything feels stuck, just reply and tell me.';
    }
    return 'mailto:' + encodeURIComponent(s.email) + '?subject=' + encodeURIComponent(subj) + '&amp;body=' + encodeURIComponent(body);
  }
  function mailBtn(s, kind) {
    return s.email ? '<a class="btn btn-' + kind + '" href="' + mail(s, kind) + '" aria-label="' + (kind === 'cheer' ? 'Write a cheer to ' : 'Write a nudge to ') + esc(s.name) + '">' + (kind === 'cheer' ? 'Cheer' : 'Nudge') + '</a>' : '';
  }
  function personRow(s, sub, kind) {
    return '<li class="row"><button type="button" class="person" data-student="' + esc(s.uid) + '">' + avatar(s) +
      '<span><strong class="nm">' + esc(s.name) + '</strong><small>' + esc(sub) + '</small></span></button>' + mailBtn(s, kind) + '</li>';
  }

  /* ---------- views ---------- */
  var VIEW = {};
  function unread() {
    var t = +(lsGet('adm-msgs-' + CUR.key) || 0);
    return msgs.filter(function (m) { var d = when(m.at); return d && d.getTime() > t; }).length;
  }
  function badge() {
    var b = document.querySelector('[data-badge="messages"]'), n = view === 'messages' ? 0 : unread();
    b.hidden = !n; b.textContent = n > 99 ? '99+' : n;
    if (n) b.setAttribute('aria-label', n + ' new'); else b.removeAttribute('aria-label');
  }
  function go(v) {
    if (v === 'messages') {                             // opening the tab marks everything as read
      if (view !== 'messages' || !ui.since) ui.since = +(lsGet('adm-msgs-' + CUR.key) || 0) || 1;
      lsSet('adm-msgs-' + CUR.key, String(Date.now()));
    } else ui.since = 0;
    view = v;
    renderSwitch();
    [].forEach.call(document.querySelectorAll('#nav a'), function (a) {
      var k = a.getAttribute('data-view');
      a.href = '#' + CUR.key + '/' + k;
      if (k === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.title = v[0].toUpperCase() + v.slice(1) + ' · ' + CUR.name + ' | Class dashboard';
    $('main').className = 'main' + (v === 'home' ? ' two' : '');
    $('main').innerHTML = VIEW[v]();
    if (v === 'home') drawChart();
    if (v === 'students') {
      renderStudents();
      var c = $('chips'), on = c.querySelector('[aria-pressed="true"]');
      c.scrollLeft = on.offsetLeft - c.offsetLeft - 12;      // bring the chosen filter into view
    }
    badge();
  }

  VIEW.home = function () {
    var S = students.length, act = students.filter(active).length, fin = students.filter(FILTERS.finished[1]).length;
    var ticks = students.reduce(function (a, s) { return a + s.n; }, 0), week = students.reduce(function (a, s) { return a + s.week; }, 0);
    function kpi(v, label, to, f) {
      return '<button type="button" class="kpi" data-go="' + to + '"' + (f ? ' data-filter="' + f + '"' : '') + '><strong>' + v + '</strong><span>' + label + '</span></button>';
    }
    var stars = students.filter(function (s) { return s.week > 0; }).sort(function (a, b) { return b.week - a.week || b.lastDone - a.lastDone; });
    var calm = students.filter(quiet).sort(function (a, b) { return (b.seen || 0) - (a.seen || 0); });
    return '<section class="hello full"><div><h1>' +
        (!S ? 'No ' + esc(CUR.name) + ' students yet' : week ? '<b>' + week + '</b> ' + (week === 1 ? 'worksheet' : 'worksheets') + ' smashed this week' : 'A quiet week so far') + '</h1>' +
        '<p class="muted">' + (!S ? 'Share the site link to get started.' : 'Updated ' + loadedAt.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })) +
        (unknown ? ' · ' + unknown + ' signed in without any activity yet' : '') + '</p></div><img src="assets/ember.svg" width="104" height="104" alt=""></section>' +
      '<section class="kpis full" aria-label="Summary">' +
        kpi(S, 'Students', 'students', 'all') + kpi(act, 'Active this week', 'students', 'active') +
        kpi(fin, 'Finished all ' + N, 'students', 'finished') + kpi(S ? (ticks / S).toFixed(1) : 0, 'Average done', 'worksheets') + '</section>' +
      '<section class="card full"><div class="card-h"><h2>Activity</h2><div class="seg" role="group" aria-label="Time range">' +
        [[7, 'Week'], [30, 'Month']].map(function (r) { return '<button type="button" data-range="' + r[0] + '" aria-pressed="' + (ui.range === r[0]) + '">' + r[1] + '</button>'; }).join('') +
        '</div></div><div id="chart"></div></section>' +
      '<section class="card"><div class="card-h"><h2>Celebrate</h2>' + (stars.length > 3 ? '<button type="button" class="link" data-go="students" data-filter="done7">See all</button>' : '') + '</div>' +
        (stars.length ? '<ul class="rows">' + stars.slice(0, 3).map(function (s) { return personRow(s, s.week + ' this week', 'cheer'); }).join('') + '</ul>'
          : '<p class="empty">Wins will show up here as students finish worksheets.</p>') + '</section>' +
      '<section class="card"><div class="card-h"><h2>Nudge</h2>' + (calm.length > 3 ? '<button type="button" class="link" data-go="students" data-filter="quiet">See all</button>' : '') + '</div>' +
        (calm.length ? '<ul class="rows">' + calm.slice(0, 3).map(function (s) { return personRow(s, 'Last here ' + ago(s.seen), 'nudge'); }).join('') + '</ul>'
          : '<p class="empty">' + (S ? 'Everyone has been here this week.' : 'Nobody here yet.') + '</p>') + '</section>';
  };

  // Worksheets finished per day, from the time saved with each tick.
  function days() {
    var out = [], map = {}, t = new Date(); t.setHours(0, 0, 0, 0);
    for (var i = ui.range - 1; i >= 0; i--) {
      var d = new Date(t); d.setDate(d.getDate() - i);
      var o = { d: d, n: 0, who: {} }; map[d.toDateString()] = o; out.push(o);
    }
    students.forEach(function (s) {
      s.doneIds.forEach(function (k) { var x = when(s.done[k]), o = x && map[x.toDateString()]; if (o) { o.n++; o.who[s.uid] = 1; } });
    });
    return out;
  }
  function dayName(d, long) { return d.toLocaleDateString(undefined, long ? { weekday: 'long', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short' }); }
  function dayText(o) { return dayName(o.d, true) + ': ' + (o.n ? many(o.n, 'worksheet') + ' by ' + many(Object.keys(o.who).length, 'student') : 'nothing finished'); }
  function readout(list, i) {
    var total = list.reduce(function (a, o) { return a + o.n; }, 0);
    $('readout').textContent = i >= 0 && list[i] ? dayText(list[i]) : many(total, 'worksheet') + ' in ' + ui.range + ' days';
  }
  var chartDays = [];
  function drawChart() {
    var list = chartDays = days(), max = Math.max.apply(null, list.map(function (o) { return o.n; }));
    var step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].filter(function (x) { return max <= x * 4; })[0] || 10000;
    var top = Math.max(step, Math.ceil(max / step) * step), grid = '';
    for (var v = step; v <= top; v += step) grid += '<div class="grid" style="bottom:' + (100 * v / top) + '%"><span>' + v + '</span></div>';
    $('chart').innerHTML = '<div class="plot" role="group" aria-label="Worksheets finished per day">' + grid + list.map(function (o, i) {
        return '<button type="button" class="bar" data-bar="' + i + '" aria-pressed="' + (ui.bar === i) + '" aria-label="' + esc(dayText(o)) + '"><i style="height:' + (100 * o.n / top) + '%"></i></button>';
      }).join('') + '</div><div class="xaxis" aria-hidden="true"><span>' + esc(dayName(list[0].d)) + '</span><span>' + esc(dayName(list[Math.floor(list.length / 2)].d)) + '</span><span>Today</span></div>' +
      '<p class="readout" id="readout"></p>';
    readout(list, ui.bar);
  }

  VIEW.students = function () {
    return '<div class="page-h"><h1>Students</h1><button type="button" class="ico" id="adm-csv" aria-label="Export CSV">' + icon('download') + '</button></div>' +
      '<section class="card"><div class="tools"><label class="search"><span class="sr">Search students</span>' + icon('search') +
      '<input id="adm-q" type="search" placeholder="Search" autocomplete="off" enterkeyhint="search" value="' + esc(ui.q) + '"></label>' +
      '<label><span class="sr">Sort by</span><select class="select" id="adm-sort">' +
      [['done', 'Most done'], ['least', 'Least done'], ['recent', 'Recently active'], ['name', 'Name A to Z']].map(function (o) { return '<option value="' + o[0] + '"' + (ui.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
      '</select></label></div><div class="chips" role="group" aria-label="Filter students" id="chips"></div><div id="students" style="margin-top:10px"></div></section>';
  };
  function renderStudents() {
    $('chips').innerHTML = Object.keys(FILTERS).map(function (k) {
      return '<button type="button" class="chip" data-chip="' + k + '" aria-pressed="' + (ui.filter === k) + '">' + FILTERS[k][0] + ' ' + students.filter(FILTERS[k][1]).length + '</button>';
    }).join('');
    var q = ui.q.toLowerCase().trim();
    var list = students.filter(function (s) { return FILTERS[ui.filter][1](s) && (!q || (s.name + ' ' + s.email).toLowerCase().indexOf(q) !== -1); });
    if (ui.sort === 'least') list.sort(function (a, b) { return a.n - b.n; });
    else if (ui.sort === 'recent') list.sort(function (a, b) { return (b.seen || 0) - (a.seen || 0); });
    else if (ui.sort === 'name') list.sort(function (a, b) { return a.name.localeCompare(b.name); });
    $('students').innerHTML = list.length ? '<ul class="rows">' + list.slice(0, ui.limit).map(function (s) {
      var p = pct(s.n, N);
      return '<li><button type="button" class="row" data-student="' + esc(s.uid) + '">' + avatar(s) + '<span class="grow"><strong class="nm">' + esc(s.name) + '</strong><small>' +
        (s.n >= N && N ? 'Finished everything' : 'Active ' + ago(s.seen)) + '</small>' + meter(p) + '</span><span class="num">' + s.n + '/' + N + '</span></button></li>';
    }).join('') + '</ul>' + (list.length > ui.limit ? '<button type="button" class="btn btn-wide" id="more">Show more (' + (list.length - ui.limit) + ')</button>' : '')
      : '<p class="empty">' + (students.length ? 'No students match. Try another filter or name.' : 'No students yet.') + '</p>';
  }

  function finishers(w) { return students.filter(function (s) { return s.done[w.id]; }); }
  VIEW.worksheets = function () {
    var S = students.length;
    function row(w) {
      var c = finishers(w).length;
      return '<li><button type="button" class="row" data-ws="' + esc(w.id) + '"><span class="no">' + esc(w.no) + '</span><span class="grow"><strong>' + esc(w.title) + '</strong>' +
        meter(pct(c, S)) + '</span><span class="num">' + c + '/' + S + '</span></button></li>';
    }
    var body, open = lsGet('adm-mods-' + CUR.key), names = CUR.key === HERE ? SITE.modules || [] : [];
    if (ui.wsSort === 'course') {
      var mods = {};
      COURSE.forEach(function (w) { (mods[w.module] = mods[w.module] || []).push(w); });
      open = open == null ? ['1'] : open.split(',');
      body = Object.keys(mods).map(function (m) {
        var got = mods[m].reduce(function (a, w) { return a + finishers(w).length; }, 0);
        return '<details class="card mod" data-mod="' + esc(m) + '"' + (open.indexOf(m) !== -1 ? ' open' : '') + '><summary><div><h2>' + esc(names[m - 1] || 'Module ' + m) + '</h2><small>' +
          many(mods[m].length, 'worksheet') + ' · ' + pct(got, S * mods[m].length) + '% done</small></div>' + icon('chev') + '</summary><ul class="rows">' +
          mods[m].map(row).join('') + '</ul></details>';
      }).join('');
    } else {
      var sign = ui.wsSort === 'most' ? -1 : 1;
      body = '<section class="card"><ul class="rows">' + COURSE.slice().sort(function (a, b) { return sign * (finishers(a).length - finishers(b).length); }).map(row).join('') + '</ul></section>';
    }
    return '<div class="page-h"><h1>Worksheets</h1><label><span class="sr">Order</span><select class="select" id="ws-sort">' +
      [['course', 'Course order'], ['most', 'Most done'], ['least', 'Least done']].map(function (o) { return '<option value="' + o[0] + '"' + (ui.wsSort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
      '</select></label></div>' + (COURSE.length ? body : '<p class="card empty">Could not load this course’s worksheets. Open the account menu and tap Refresh.</p>');
  };

  VIEW.lectures = function () {
    var vids = Object.keys(VIDEO).map(function (id) { return { id: id, n: likesOf(id), t: VIDEO[id].title, ws: VIDEO[id].ws }; }).filter(function (v) { return v.n > 0; }).sort(function (a, b) { return b.n - a.n; });
    var likes = vids.reduce(function (a, v) { return a + v.n; }, 0), subs = students.filter(function (s) { return s.sub; }).length;
    return '<div class="page-h"><h1>Lectures</h1></div><section class="card"><div class="card-h"><p class="muted">' + many(likes, 'like') + ' · ' + subs + ' subscribed</p></div>' +
      (vids.length ? '<ol class="rows">' + vids.map(function (v) {
        return '<li><a class="row" style="color:inherit;text-decoration:none" target="_blank" rel="noopener" href="https://youtu.be/' + encodeURIComponent(v.id) + '"><span class="no">' + esc(v.ws.no) + '</span><span class="grow"><strong>' + esc(v.t) + '</strong>' +
          meter(pct(v.n, vids[0].n)) + '</span><span class="num"><span class="sr">Likes: </span>' + v.n + '</span></a></li>';
      }).join('') + '</ol>' : '<p class="empty">No likes yet.</p>') + '</section>';
  };

  VIEW.messages = function () {
    return '<div class="page-h"><h1>Messages</h1></div>' + (msgs.length ? msgs.map(function (m) {
      var d = when(m.at), topic = m.topic || 'Message';
      return '<article class="card msg"><div class="msg-h">' + avatar(person(m.uid) || { name: m.name, email: m.email }) + '<div><strong>' + esc(m.name || '(no name)') + '</strong><small>' + esc(m.email || '') + ' · ' + ago(d) + '</small></div>' +
        (d && d.getTime() > ui.since ? '<span class="tag new">New</span>' : '') + '</div><p>' + esc(m.message) + '</p><div class="msg-f"><span class="tag">' + esc(topic) + '</span>' +
        (m.unknown ? '<span class="tag">Course not known</span>' : '') +
        (m.email ? '<a class="btn btn-soft" href="mailto:' + encodeURIComponent(m.email) + '?subject=' + encodeURIComponent('Re: your ' + topic.toLowerCase() + ' on 10-Minute Worksheets') + '">Reply</a>' : '') + '</div></article>';
    }).join('') : '<p class="card empty">No messages yet. Notes from the Contact page land here.</p>');
  };

  /* ---------- details sheet ---------- */
  function sheet(html) {
    var d = $('sheet');
    d.innerHTML = html;
    d.scrollTop = 0;
    if (!d.open) { d.showModal(); document.body.classList.add('locked'); }
  }
  function closeBtn() { return '<button type="button" class="ico" data-close aria-label="Close">' + icon('close') + '</button>'; }
  function openStudent(uid) {
    var s = person(uid);
    if (!s) return;
    var mods = {}, names = CUR.key === HERE ? SITE.modules || [] : [];
    COURSE.forEach(function (w) { (mods[w.module] = mods[w.module] || []).push(w); });
    sheet('<div class="sheet-h">' + avatar(s) + '<div><h2 id="sheet-title">' + esc(s.name) + '</h2><small>' + esc(s.email) + '</small></div>' + closeBtn() + '</div>' +
      '<div class="facts"><div><strong>' + s.n + '/' + N + '</strong><small>done</small></div><div><strong>' + s.week + '</strong><small>this week</small></div><div><strong>' + s.likes + (s.sub ? ' 🔔' : '') + '</strong><small>' + (s.sub ? 'likes, subscribed' : 'likes') + '</small></div></div>' +
      '<p class="muted">Last active ' + ago(s.seen) + (s.lastDone ? ' · last finished a worksheet ' + ago(s.lastDone) : '') + '</p>' +
      (s.email ? '<p style="margin-top:12px"><a class="btn btn-primary btn-wide" href="' + mail(s, s.week ? 'cheer' : 'nudge') + '">' + (s.week ? 'Write a Cheer' : 'Write a Nudge') + '</a></p>' : '') +
      '<p class="readout" id="cell-note" role="status"></p>' +
      Object.keys(mods).map(function (m) {
        return '<h3>' + esc(names[m - 1] || 'Module ' + m) + '</h3><div class="cells">' + mods[m].map(function (w) {
          var on = !!s.done[w.id], t = on && when(s.done[w.id]);
          return '<button type="button" class="cell' + (on ? ' on' : '') + '" aria-pressed="false" data-note="' + esc(w.no + ' ' + w.title + ': ' + (on ? 'done' + (t ? ' ' + ago(t) : '') : 'not done yet')) + '" aria-label="' + esc(w.no + ' ' + w.title + (on ? ', done' : ', not done')) + '">' + esc(w.no) + '</button>';
        }).join('') + '</div>';
      }).join(''));
  }
  function openWorksheet(id) {
    var w = IDS[id];
    if (!w) return;
    var yes = finishers(w).sort(function (a, b) { return (when(b.done[id]) || 0) - (when(a.done[id]) || 0); }), no = students.filter(function (s) { return !s.done[id]; });
    function list(a, sub) {
      return '<ul class="rows">' + a.map(function (s) { return '<li><button type="button" class="row" data-student="' + esc(s.uid) + '">' + avatar(s) + '<span class="grow"><strong class="nm">' + esc(s.name) + '</strong><small>' + esc(sub(s)) + '</small></span>' + icon('chev') + '</button></li>'; }).join('') + '</ul>';
    }
    sheet('<div class="sheet-h"><div><h2 id="sheet-title">' + esc(w.no + ' ' + w.title) + '</h2><small>' + yes.length + ' of ' + many(students.length, 'student') + ' finished</small></div>' + closeBtn() + '</div>' +
      '<h3>Finished (' + yes.length + ')</h3>' + (yes.length ? list(yes, function (s) { return ago(when(s.done[id])); }) : '<p class="muted">Nobody yet.</p>') +
      '<h3>Not yet (' + no.length + ')</h3>' + (no.length ? list(no, function (s) { return s.n + ' of ' + N + ' done'; }) : '<p class="muted">Everyone has finished this one!</p>'));
  }

  function csv() {
    var rowsOut = [['Name', 'Email', 'Worksheets done', 'Out of', 'Done (course numbers)', 'Last active', 'Likes', 'Subscribed']];
    students.forEach(function (s) {
      var nos = COURSE.filter(function (w) { return s.done[w.id]; }).map(function (w) { return w.no; }).join(' ');
      rowsOut.push([s.name, s.email, s.n, N, nos, s.seen ? s.seen.toISOString() : '', s.likes, s.sub ? 'yes' : 'no']);
    });
    var text = rowsOut.map(function (r) {
      return r.map(function (c) {
        c = String(c);
        if (/^[=+\-@\t\r]/.test(c)) c = "'" + c;          // stop names like =HYPERLINK(...) running as formulas
        return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
      }).join(',');
    }).join('\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
    a.download = 'class-progress-' + CUR.key + '-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
  }

  /* ---------- events ---------- */
  function goTo(v) {                                     // a tab tap adds a step for the Back button
    var h = '#' + CUR.key + '/' + v;
    if (location.hash !== h) history.pushState(null, '', h);
    go(v);
    window.scrollTo(0, 0);
    if ($('main').animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) $('main').animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.32,.72,0,1)' });
    $('main').focus({ preventScroll: true });
  }
  function refocus(sel) { var el = document.querySelector(sel); if (el) el.focus({ preventScroll: true }); }

  document.addEventListener('click', function (e) {
    var t = e.target, el;
    function hit(sel) { el = t.closest(sel); return el; }
    function attr(n) { return el.getAttribute(n); }
    if (!t.closest('#auth')) toggleMenu(false);
    if (hit('#gate-signin')) signIn();
    else if (hit('#gate-retry')) { if (fb && user) load(); else location.reload(); }
    else if (hit('#signout') || hit('#gate-out')) fb.a.signOut(fb.auth);
    else if (hit('#me')) toggleMenu($('menu').hidden);
    else if (hit('#adm-refresh')) { toggleMenu(false); load(); }
    else if (hit('#adm-csv')) csv();
    else if (hit('#more')) { ui.limit += 40; renderStudents(); }
    else if (hit('[data-course]')) { var c = attr('data-course'); switchCourse(c); refocus('[data-course="' + c + '"]'); }
    else if (hit('#nav a')) { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); goTo(attr('data-view')); }
    else if (hit('[data-go]')) { if (attr('data-filter')) { ui.filter = attr('data-filter'); ui.q = ''; ui.limit = 40; } goTo(attr('data-go')); }
    else if (hit('[data-chip]')) { var f = ui.filter = attr('data-chip'); ui.limit = 40; var x = $('chips').scrollLeft; renderStudents(); $('chips').scrollLeft = x; refocus('[data-chip="' + f + '"]'); }
    else if (hit('[data-range]')) {
      ui.range = +attr('data-range'); ui.bar = -1;
      [].forEach.call(document.querySelectorAll('[data-range]'), function (b) { b.setAttribute('aria-pressed', String(b === el)); });
      drawChart();
    }
    else if (hit('[data-bar]')) {
      var i = +attr('data-bar'); ui.bar = ui.bar === i ? -1 : i;
      [].forEach.call(document.querySelectorAll('.bar'), function (b, k) { b.setAttribute('aria-pressed', String(k === ui.bar)); });
      readout(chartDays, ui.bar);
    }
    else if (hit('[data-note]')) {
      [].forEach.call(document.querySelectorAll('.cell'), function (b) { b.setAttribute('aria-pressed', String(b === el)); });
      $('cell-note').textContent = attr('data-note');
    }
    else if (hit('[data-student]')) openStudent(attr('data-student'));
    else if (hit('[data-ws]')) openWorksheet(attr('data-ws'));
    else if (hit('[data-close]') || t === $('sheet')) $('sheet').close();
  });
  // hovering or focusing a bar previews its day; leaving returns to the selected one
  function preview(e) { var b = e.target.closest && e.target.closest('.bar'); if (b) readout(chartDays, +b.getAttribute('data-bar')); }
  function unpreview(e) { if (e.target.closest && e.target.closest('.bar') && $('readout')) readout(chartDays, ui.bar); }
  document.addEventListener('mouseover', preview);
  document.addEventListener('focusin', preview);
  document.addEventListener('mouseout', unpreview);
  document.addEventListener('focusout', unpreview);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('menu') && !$('menu').hidden) { toggleMenu(false); $('me').focus(); } });
  document.addEventListener('input', function (e) { if (e.target.id === 'adm-q') { ui.q = e.target.value; ui.limit = 40; renderStudents(); } });
  document.addEventListener('change', function (e) {
    if (e.target.id === 'adm-sort') { ui.sort = e.target.value; renderStudents(); }
    if (e.target.id === 'ws-sort') { ui.wsSort = e.target.value; go('worksheets'); refocus('#ws-sort'); }
  });
  document.addEventListener('toggle', function (e) {
    if (e.target.matches && e.target.matches('.mod')) lsSet('adm-mods-' + CUR.key, [].map.call(document.querySelectorAll('.mod[open]'), function (m) { return m.getAttribute('data-mod'); }).join(','));
  }, true);
  $('sheet').addEventListener('close', function () { document.body.classList.remove('locked'); });

  function onHash() {
    if (!loadedAt) return;
    if ($('sheet').open) $('sheet').close();
    var h = readHash();
    view = h.view || 'home';
    if (h.course && h.course !== CUR.key) switchCourse(h.course); else go(view);
  }
  window.addEventListener('popstate', onHash);

  init();
})();
