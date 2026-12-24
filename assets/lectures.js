/* 10-Minute Worksheets | Binary Star | (c) Ashwini Kumar Mathur
   Lectures page: a course catalogue (search, filters, cards), a map of stops for each course, a player with a short quiz after every lecture,
   a longer quiz per playlist, and Reels (vertical one-minute lectures with a question after each).
   Finished quizzes go to the teacher's Google Sheet (site-config "quizUrl": the Apps Script web app).
   Results wait in this browser until they have been delivered. */
(function () {
  'use strict';
  if (window.top !== window.self) {
    try { window.top.location = window.location.href; } catch (e) { document.documentElement.style.display = 'none'; }
    return;
  }
  var SITE = {};
  try { SITE = JSON.parse(document.getElementById('site-config').textContent); } catch (e) {}
  var CFG = SITE.firebase && SITE.firebase.apiKey ? SITE.firebase : null;
  var SDK = SITE.firebaseSdk || 'https://www.gstatic.com/firebasejs/10.12.2/';
  var URL_ = SITE.quizUrl || '';
  var DATA = window.LECTURES, QUIZ = window.QUIZ, LQ = window.LECTURE_QUIZ, LISTS = {};
  var fb = null, authFailed = false, user = null, quiz = null, reels = null;
  var CHANNEL_KEY = 'channel', calm = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function secs(t) { return String(t || '0').split(':').reduce(function (a, b) { return a * 60 + (+b); }, 0); }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  /* ================= the map: categories are stations, lectures are stops on a trail =================
     The last third of every series is locked until the student subscribes (on this site, not on YouTube).
     The lock is an invitation, not protection: the videos themselves are public on YouTube. */
  var XS = [20, 40, 60, 40], LOCK = '<svg class="lock" viewBox="0 0 9 10" width="18" height="20" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M2 1h1V0h3v1h1v3h1v6H1V4h1zM3 1v3h3V1zM4 6v2h1V6z"/></svg>';
  function lockFrom(n) { return n - Math.floor(n / 3); }
  function stops(ids) {
    var from = lockFrom(ids.length);
    return ids.map(function (id, i) {
      var v = DATA.v[id], x = XS[i % 4], a = (x + XS[(i + 3) % 4]) / 2, b = (x + XS[(i + 1) % 4]) / 2;
      return (i === from ? '<li class="toll"><div><strong>' + (ids.length - from === 1 ? '1 more stop' : ids.length - from + ' more stops') + '</strong><span>Subscribe once to open every locked lecture. Free, with Google sign-in.</span><span class="gate-err" role="status"></span></div><span class="yt-links">' + subBtn() + '</span></li>' : '') +
        '<li class="lec' + (i >= from ? ' far' : '') + '"><button type="button" class="lec-b" data-v="' + esc(id) + '" aria-expanded="false"><span class="trail" style="--x:' + x + 'px">' +
          '<svg viewBox="0 0 80 100" preserveAspectRatio="none" aria-hidden="true">' + (i ? '<path class="in" d="M' + a + ' 0L' + x + ' 50"/>' : '') + (i < ids.length - 1 ? '<path class="out" d="M' + x + ' 50L' + b + ' 100"/>' : '') + '</svg>' +
          '<span class="stop"><b>' + (i + 1) + '</b>' + LOCK + '</span></span>' +
        '<span class="lec-t">' + esc(v[0]) + '<small><span class="lec-l">' + esc(v[1]) + '</span><span class="lec-s"></span><span class="lec-k"></span></small></span></button></li>';
    }).join('');
  }
  // what one step costs, instead of how many there are; t is a sorted list of seconds
  function eachOf(t) {
    var lo = Math.max(1, Math.round(t[0] / 60)), hi = Math.max(1, Math.round(t[t.length - 1] / 60));
    return lo === hi ? 'About ' + lo + ' min each' : lo + ' to ' + hi + ' min each';
  }
  function each(d) { return eachOf([].map.call(d.querySelectorAll('.lec-b'), function (b) { return secs(DATA.v[b.getAttribute('data-v')][1]); }).sort(function (a, b) { return a - b; })); }
  function slug(t) { return t.toLowerCase().replace(/[^a-z]+/g, '-'); }
  function series(id, title, about, l) {
    LISTS[id] = l;
    return '<details class="module" data-list="' + esc(id) + '"><summary class="module-head"><h3>' + esc(title) + '</h3>' +
      '<span class="module-count"><span class="reached"></span><span class="best"></span></span><span class="module-chev" aria-hidden="true"></span></summary>' +
      '<div class="lec-body">' + (about ? '<p class="lec-d">' + esc(about) + '</p>' : '') + '<ol class="lec-list">' + stops(l.v) + '</ol>' +
      '<div class="lec-quiz"><div><strong>Quiz</strong><span>A short recap, no timer</span></div><button type="button" class="btn btn-solid" data-quiz="' + esc(id) + '" aria-label="Start quiz: ' + esc(l.t) + '">Start quiz</button></div>' +
      '<p class="lec-soon">Practice sheet <span>Coming soon</span></p></div></details>';
  }
  // pixel signs for the subjects, drawn on a 7 x 7 grid
  var SIGNS = {
    all: ['XXX.XXX', 'XXX.XXX', 'XXX.XXX', '.......', 'XXX.XXX', 'XXX.XXX', 'XXX.XXX'],
    maths: ['XXXXXXX', 'XX....X', '.XX....', '..XX...', '.XX....', 'XX....X', 'XXXXXXX'],
    'machine-learning': ['......X', '......X', '...X..X', '...X..X', 'X..X..X', 'X..X..X', 'XXXXXXX'],
    'deep-learning': ['..XXX..', 'XXXXXXX', '.......', 'XXXXXXX', '.......', 'XXXXXXX', '..XXX..'],
    'computer-vision': ['..XXX..', '.X...X.', 'X..X..X', 'X.XXX.X', 'X..X..X', '.X...X.', '..XXX..'],
    ai: ['...X...', '...X...', '..XXX..', 'XXXXXXX', '..XXX..', '...X...', '...X...'],
    'full-course': ['XXXXXXX', 'XXXXXX.', 'XXXXX..', 'XXXXXX.', 'XXXXXXX', 'X......', 'X......']
  };
  function sign(cat) {
    var d = '';
    (SIGNS[cat] || SIGNS.ai).forEach(function (row, y) { for (var x = 0; x < 7; x++) if (row[x] === 'X') d += 'M' + x + ' ' + y + 'h1v1h-1z'; });
    return '<svg viewBox="0 0 7 7" width="21" height="21" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="' + d + '"/></svg>';
  }
  function cover(c) { return ART.cover(ART.ofList(c.id), c.cat); }
  var COURSES = [], CATS = [];
  function draw() {
    DATA.g.forEach(function (g) {
      var cat = slug(g.t);
      CATS.push({ id: cat, t: g.t });
      g.l.forEach(function (l) {
        var t = l.v.map(function (v) { return secs(DATA.v[v][1]); }).sort(function (a, b) { return a - b; });
        COURSES.push({ id: l.id, t: l.t, d: l.d, cat: cat, subject: g.t, ids: l.v, n: COURSES.length, each: eachOf(t), time: t.reduce(function (a, b) { return a + b; }, 0),
          len: t[t.length >> 1] < 210 ? 'short' : 'long', text: [l.t, l.d, g.t].concat((l.s || []).map(function (p) { return p[0]; })).join(' ').toLowerCase(),
          reels: (l.s || [null]).map(function (p, k) { return [p ? l.id + '.' + k : l.id, p ? p[1].map(function (n) { return l.v[n]; }) : l.v]; }).filter(function (x) { return x[1].some(isReel); }).map(function (x) { return x[0]; }) });
      });
    });
    $('cats').innerHTML = [{ id: '', t: 'All' }].concat(CATS).map(function (c) { return '<button type="button" data-cat="' + c.id + '" data-hue="' + c.id + '" aria-pressed="false"><i aria-hidden="true">' + sign(c.id || 'all') + '</i><span>' + esc(c.t) + '</span><small></small></button>'; }).join('');
    $('lists').innerHTML = DATA.g.map(function (g) {
      return '<section class="track" data-cat="' + slug(g.t) + '" data-hue="' + slug(g.t) + '">' + g.l.map(function (l) {
        if (!l.s) return '<div class="series solo" data-course="' + esc(l.id) + '">' + series(l.id, l.t, '', l) + '</div>';
        return '<div class="series" data-course="' + esc(l.id) + '">' + l.s.map(function (p, i) {
          var ids = p[1].map(function (n) { return l.v[n]; }), qs = {};
          ids.forEach(function (id) { LQ[id].split(' ').forEach(function (q) { qs[q] = 1; }); });
          qs = Object.keys(qs);
          return series(l.id + '.' + i, p[0], '', { t: l.t + ': ' + p[0], v: ids, n: Math.min(5, qs.length), qs: qs });
        }).join('') + '</div>';
      }).join('') + '</section>';
    }).join('');
    function tick(k, v, t) { return '<label class="ff-o"><input type="checkbox" name="' + k + '" value="' + v + '"><i aria-hidden="true"></i><span>' + t + '</span></label>'; }
    function flip(k, t, note) { return '<label class="ff-o ff-t"><input type="checkbox" role="switch" name="' + k + '" value="1"><span>' + t + '<small>' + note + '</small></span><i aria-hidden="true"></i></label>'; }
    $('ff').innerHTML = '<div class="ff-g">' + flip('mine', 'My courses', 'Ones you have started') + flip('reels', 'With Reels', 'One-minute videos inside') + '</div>' +
      '<fieldset class="ff-g"><legend>Subject</legend>' + CATS.map(function (c) { return tick('subject', c.id, esc(c.t)); }).join('') + '</fieldset>' +
      '<fieldset class="ff-g"><legend>Lecture length</legend>' + tick('length', 'short', 'Up to 3 minutes') + tick('length', 'long', 'Longer') + '</fieldset>';
  }

  // where this student has been: a stop is reached when its video ends or its quiz is finished
  var acct = CFG ? 'wait' : 'out', wantSub = false, cur = null;
  function trailKey() { return 'bs-trail' + (user ? ':' + user.uid : ''); }
  function visit(id) { var t = lsGet(trailKey(), {}); if (!t[id]) { t[id] = 1; lsSet(trailKey(), t); } paintMap(); }
  function subscribed() {
    if (reacts[CHANNEL_KEY] || isTeacher()) return true;
    var saved = lsGet('bs-sub', '');                    // avoids a flash of locks while the account loads
    return acct === 'wait' && !!saved && (!user || saved === user.uid);
  }
  function lockedLi(li) { return li.classList.contains('far') && !subscribed(); }
  var prog = {}, nextIn = {};                          // per course: stops reached, and the next open stop
  function paintMap() {
    var trail = lsGet(trailKey(), {}), top = lsGet(bestKey(), {}), all = subscribed();
    [].forEach.call($('lists').querySelectorAll('.here'), function (e) { e.remove(); });
    [].forEach.call(document.querySelectorAll('.track'), function (t, gi) {
      var x = 0, y = 0;
      [].forEach.call(t.querySelectorAll('.series'), function (s) {
        var id = s.getAttribute('data-course'), ids = {}, got = {}, first = null;
        [].forEach.call(s.querySelectorAll('details'), function (d) {
          var bs = d.querySelectorAll('.lec-b'), n = 0, prev = false;
          [].forEach.call(bs, function (b) {
            var li = b.parentNode, lock = li.classList.contains('far') && !all, v = b.getAttribute('data-v'), ok = !!(trail[v] || top[v]);
            ids[v] = 1; if (ok) { got[v] = 1; n++; }
            li.classList.toggle('been', ok); li.classList.toggle('from', prev); li.classList.toggle('locked', lock);
            b.querySelector('.lec-k').textContent = lock ? 'Locked' : '';
            if (!ok && !lock && !first) first = b;
            prev = ok;
          });
          var gate = d.querySelector('.toll'); if (gate) gate.hidden = all;
          var left = bs.length - n;
          d.querySelector('.reached').textContent = !n ? each(d) : !left ? 'All done' : left < 4 ? 'Only ' + left + ' to go' : n + ' done';   // the end in sight pulls people over the line
        });
        prog[id] = { done: Object.keys(got).length, all: Object.keys(ids).length };
        nextIn[id] = first;
        x += prog[id].done; y += prog[id].all;
      });
      var a = $('cats').children[gi + 1];
      a.querySelector('small').textContent = x === y ? 'All done' : x ? 'Started' : '';
      a.style.setProperty('--pct', 100 * x / y + '%');
    });
    cur = course ? nextIn[course.id] : null;
    focusStops();
    if (cur) {
      var w = document.createElement('span');
      w.className = 'here'; w.appendChild(ember('bit-sm')); cur.querySelector('.stop').appendChild(w);
    }
    if (course) courseHead(); else catalogue();
  }
  // one stop behind and two ahead; "See all stops" opens the whole map
  var allStops = false;
  function focusStops() {
    var whole = !!course && prog[course.id].done === prog[course.id].all;   // finished: nothing left to focus on
    $('lists').classList.toggle('brief', !!course && !allStops && !whole);
    $('allstops').hidden = !course || whole;
    $('allstops').textContent = allStops ? 'Show only my next stops' : 'See all stops';
    if (!course) return;
    var s = seriesOf(course), at = cur || s.querySelector('.locked:not(.been) .lec-b'), none = !at;
    at = at || s.querySelector('.lec-b');
    var here = at.closest('details');
    [].forEach.call(s.querySelectorAll('details'), function (d) {
      var ls = [].slice.call(d.querySelectorAll('.lec')), i = ls.indexOf(at.parentNode), gate = d.querySelector('.toll'), far = false;
      d.classList.toggle('away', d !== here && !d.querySelector('.player'));
      ls.forEach(function (li, k) {
        var near = !none && d === here && k >= i - 1 && k <= i + 2 || !!li.querySelector('.player');
        li.classList.toggle('away', !near);
        if (near && li.classList.contains('far')) far = true;
      });
      if (gate) gate.classList.toggle('away', !far);
    });
  }
  function showStops(on) { allStops = on; focusStops(); openCurrent(); }
  function openCurrent() {
    var d = cur ? cur.closest('details') : seriesOf(course).querySelector('details');
    [].forEach.call(document.querySelectorAll('.track details'), function (x) { x.open = x === d; });
  }

  /* ================= the catalogue: search, filters and course cards =================
     The address keeps the search and filters (#q=pca&subject=maths), so they can be shared.
     #maths and the other subject names from the old map still work. */
  var S = { q: '', subject: [], length: [], mine: false, reels: false, sort: '', all: false }, course = null, lastView = '', catTop = 0;
  function courseOf(id) { return COURSES.filter(function (c) { return c.id === id; })[0] || null; }
  function seriesOf(c) { return $('lists').querySelector('.series[data-course="' + c.id + '"]'); }
  function catId(id) { return CATS.some(function (c) { return c.id === id; }); }
  function readView(h) {
    var p = new URLSearchParams(catId(h) ? 'subject=' + h : h), sort = p.get('sort');
    function list(k, ok) { return (p.get(k) || '').split(',').filter(ok); }
    S = { q: (p.get('q') || '').slice(0, 80), subject: list('subject', catId), length: list('length', function (x) { return x === 'short' || x === 'long'; }),
      mine: p.get('mine') === '1', reels: p.get('reels') === '1', sort: ['az', 'short', 'long'].indexOf(sort) > -1 ? sort : '', all: h === 'all' };
  }
  function viewHash() {
    var p = new URLSearchParams();
    if (S.q.trim()) p.set('q', S.q.trim());
    ['subject', 'length'].forEach(function (k) { if (S[k].length) p.set(k, S[k].join(',')); });
    ['mine', 'reels'].forEach(function (k) { if (S[k]) p.set(k, '1'); });
    if (S.sort) p.set('sort', S.sort);
    var t = p.toString().replace(/%2C/g, ',');
    return t ? '#' + t : S.all ? '#all' : '';
  }
  function setView() {
    lastView = viewHash();
    history.replaceState(null, '', lastView || location.pathname + location.search);
    catalogue();
  }
  function words() { return S.q.toLowerCase().split(/\s+/).filter(Boolean); }
  function hasAll(text, ws) { return ws.every(function (w) { return text.indexOf(w) !== -1; }); }
  // 0 title, 1 description or subject, 2 only a lecture inside, -1 no match
  function look(c, ws) {
    if (!ws.length) return { rank: 0, lecs: [] };
    var lecs = c.ids.filter(function (id) { return hasAll(DATA.v[id][0].toLowerCase(), ws); });
    return { rank: hasAll(c.t.toLowerCase(), ws) ? 0 : hasAll(c.text, ws) ? 1 : lecs.length ? 2 : -1, lecs: lecs };
  }
  function fits(c, ws, skip) {
    return look(c, ws).rank > -1 && (skip === 'subject' || !S.subject.length || S.subject.indexOf(c.cat) > -1) && (skip === 'length' || !S.length.length || S.length.indexOf(c.len) > -1) &&
      (skip === 'mine' || !S.mine || prog[c.id].done > 0) && (skip === 'reels' || !S.reels || c.reels.length > 0);
  }
  function lit(t, ws) {                                // the searched words, marked
    if (!ws.length) return esc(t);
    var re = new RegExp('(' + ws.map(function (w) { return w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')', 'ig');
    return t.split(re).map(function (x, i) { return i % 2 ? '<mark>' + esc(x) + '</mark>' : esc(x); }).join('');
  }
  var SORTS = { az: function (a, b) { return a.t.localeCompare(b.t); }, short: function (a, b) { return a.time - b.time; }, 'long': function (a, b) { return b.time - a.time; } };
  function cardOf(c, ws) {
    var g = prog[c.id], full = g.done === g.all, lecs = look(c, ws).lecs.slice(0, 2);
    return '<li class="cc" data-hue="' + c.cat + '" style="--pct:' + 100 * g.done / g.all + '%">' + cover(c) + '<div class="cc-b"><h3><a href="#course:' + esc(c.id) + '">' + lit(c.t, ws) + '</a></h3><p>' + lit(c.d, ws) + '</p>' +
      (lecs.length ? '<div class="cc-in">' + lecs.map(function (id) { return '<a href="#course:' + esc(c.id) + '/' + esc(id) + '">' + lit(DATA.v[id][0], ws) + '</a>'; }).join('') + '</div>' : '') +
      (g.done ? '<div class="cc-bar" role="img" aria-label="' + (full ? 'All done' : 'Started') + '"></div>' : '') + '</div></li>';
  }
  function resume() {                                  // the course to carry on with
    var last = courseOf(lsGet('bs-last', ''));
    return [last].concat(COURSES).filter(function (c) { return c && prog[c.id].done && nextIn[c.id]; })[0] || null;
  }
  function catalogue() {
    var ws = words(), list = COURSES.filter(function (c) { return fits(c, ws); }), chips = [];
    list.sort(SORTS[S.sort] || function (a, b) { return look(a, ws).rank - look(b, ws).rank || a.n - b.n; });
    if (S.q.trim()) chips.push(['q', '', '“' + S.q.trim() + '”']);
    S.subject.forEach(function (x) { chips.push(['subject', x, CATS.filter(function (c) { return c.id === x; })[0].t]); });
    S.length.forEach(function (x) { chips.push(['length', x, x === 'short' ? 'Up to 3 minutes' : 'Longer']); });
    if (S.mine) chips.push(['mine', '', 'My courses']);
    if (S.reels) chips.push(['reels', '', 'With Reels']);
    var browse = S.all || !!S.sort || !!chips.length, start = !browse && fresh() && !(user && subscribed());
    document.body.classList.toggle('browse', browse);
    if (!browse) list = start ? [] : upNext();
    $('courses').innerHTML = list.map(function (c) { return cardOf(c, ws); }).join('');
    $('count').textContent = !browse ? 'Up next' : !chips.length ? 'All courses' : list.length + (list.length === 1 ? ' course' : ' courses');
    $('chips').innerHTML = chips.map(function (c) { return '<button type="button" class="chip" data-k="' + c[0] + '" data-x="' + c[1] + '" aria-label="Remove filter ' + esc(c[2]) + '">' + esc(c[2]) + '<i aria-hidden="true"></i></button>'; }).join('') +
      (chips.length ? '<button type="button" class="txt" data-k="all">Clear all</button>' : '');
    $('count').parentNode.hidden = start;
    $('see').hidden = browse;
    $('empty').hidden = !browse || !!list.length;
    if (!list.length && !$('empty-e').firstChild) { var e = ember('bit-md'); $('empty-e').appendChild(e); mood(e, 'sad'); }
    $('sort').value = S.sort;
    [].forEach.call($('ff').querySelectorAll('input'), function (i) {
      var k = i.name, v = i.value, on = v === '1' ? S[k] : S[k].indexOf(v) > -1;
      i.checked = on;
      i.parentNode.classList.toggle('none', !on && !COURSES.some(function (c) { return fits(c, ws, k) && (k === 'subject' ? c.cat === v : k === 'length' ? c.len === v : k === 'mine' ? prog[c.id].done : c.reels.length); }));
    });
    [].forEach.call($('cats').children, function (b) {
      var x = b.getAttribute('data-cat'), on = x ? S.subject.indexOf(x) > -1 : browse && !S.subject.length;
      b.setAttribute('aria-pressed', String(on));
    });
    var n = chips.length - (S.q.trim() ? 1 : 0);
    $('more').classList.toggle('on', n > 0);
    $('sheet-ok').textContent = !list.length ? 'No courses match' : list.length === 1 ? 'Show 1 course' : 'Show ' + list.length + ' courses';
    var step = browse || start ? null : today();
    $('welcome').hidden = !start;
    $('today').hidden = !step; $('go-r').hidden = browse;
    if (step) {
      var tb = $('today').querySelector('.today-b'), ta = $('today-art');
      tb.children[0].textContent = step.k; tb.children[1].textContent = step.t; $('today-go').textContent = step.b;
      ta.innerHTML = step.c ? cover(step.c) : '';
      if (!step.c) ta.appendChild(ember('bit-xl'));
    }
  }
  function fresh() { return !lsGet('bs-met', 0) && !Object.keys(lsGet(trailKey(), {})).length; }
  function pickSubject(x) {
    S.all = true;
    S.subject = !x || (S.subject.length === 1 && S.subject[0] === x) ? [] : [x];
    setView(); centreCat();
  }
  function centreCat() {
    var b = $('cats').querySelector('[aria-pressed="true"]');
    if (b) $('cats').scrollTo({ left: b.offsetLeft - ($('cats').clientWidth - b.offsetWidth) / 2, behavior: calm ? 'auto' : 'smooth' });
  }
  function clearView(k, x) {
    if (k === 'all') S = { q: '', subject: [], length: [], mine: false, reels: false, sort: S.sort, all: true };
    else if (k === 'q') { S.q = ''; S.all = true; }
    else if (x) S[k] = S[k].filter(function (y) { return y !== x; });
    else S[k] = false;
    $('q').value = S.q;
    setView(); centreCat();
  }
  // the same filter form sits beside the cards on wide screens and in a sheet on phones
  function openSheet() { $('sheet-in').appendChild($('ff')); $('sheet').showModal(); }
  $('sheet').addEventListener('close', function () { if (!$('sheet').open) $('side').appendChild($('ff')); });
  $('sheet').addEventListener('click', function (e) { if (e.target === $('sheet')) $('sheet').close(); });


  /* ================= a path that adapts =================
     Three findings from learning research shape it:
     - recalling an answer teaches more than seeing it again, so every lecture ends in questions;
     - spacing helps, so a missed question comes back after 1 day, then 3, then 7;
     - small steps with the end in sight get finished, so there is one next step at a time.
     All of it stays in this browser. */
  function per(k) { return k + (user ? ':' + user.uid : ''); }
  function dayNo() { var d = new Date(); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); }
  var GAPS = [1, 3, 7];
  function remember(a) {
    var m = lsGet(per('bs-mem'), {}), e = m[a.id], now = dayNo();
    if (!a.ok) m[a.id] = [0, now + GAPS[0]];
    else if (e && e[1] <= now) { if (e[0] + 1 < GAPS.length) m[a.id] = [e[0] + 1, now + GAPS[e[0] + 1]]; else delete m[a.id]; }
    else return;
    lsSet(per('bs-mem'), m);
  }
  function known(id) { var x = /^([a-z]+)(\d+)$/.exec(id); return !!(x && QUIZ[x[1]] && QUIZ[x[1]][x[2] - 1]); }
  function due() {                                     // never more than three, longest waiting first
    var m = lsGet(per('bs-mem'), {}), now = dayNo();
    return Object.keys(m).filter(function (id) { return m[id][1] <= now && known(id); }).sort(function (a, b) { return m[a][1] - m[b][1]; }).slice(0, 3);
  }
  // first-try scores of the last three lecture quizzes in each course
  function pace(id) {
    var p = (lsGet(per('bs-pace'), {})[id] || []), n = p.length;
    return n > 1 && p[n - 1] === 3 && p[n - 2] === 3 ? 'fast' : n && p[n - 1] < 2 ? 'gentle' : 'steady';
  }
  function setPace(id, s) { var p = lsGet(per('bs-pace'), {}); p[id] = (p[id] || []).concat(s).slice(-3); lsSet(per('bs-pace'), p); }
  // an open one-minute video that shares the most questions with this lecture
  function shorter(id) {
    if (isReel(id)) return null;
    var mine = LQ[id].split(' '), best = null, most = 0;
    COURSES.forEach(function (c) { c.reels.forEach(function (r) {
      var all = LISTS[r].v;
      all.slice(0, subscribed() ? all.length : lockFrom(all.length)).filter(isReel).forEach(function (v) {
        var n = LQ[v].split(' ').filter(function (q) { return mine.indexOf(q) > -1; }).length;
        if (n > most) { most = n; best = v; }
      });
    }); });
    return best;
  }
  function upNext() {                                  // courses under way first, then the next new ones
    var r = resume(), open = COURSES.filter(function (c) { return nextIn[c.id]; }), from = r ? r.n : -1;
    return open.filter(function (c) { return prog[c.id].done && c !== r; })
      .concat(open.filter(function (c) { return !prog[c.id].done && c.n > from; }), open.filter(function (c) { return !prog[c.id].done && c.n < from; })).slice(0, 3);
  }
  function today() {
    var d = due(), r = resume(), day = lsGet(per('bs-day'), []), c = r || COURSES.filter(function (x) { return nextIn[x.id]; })[0], v = c && nextIn[c.id].getAttribute('data-v');
    if (d.length) return { review: true, k: 'Warm up first', t: d.length === 1 ? 'Recall 1 idea from before' : 'Recall ' + d.length + ' ideas from before', b: 'Start' };
    if (!c) return null;
    if (day[0] === dayNo() && day[1] > 0) return { k: 'That’s today’s step done', t: 'Rest now, or do one more: ' + DATA.v[v][0], b: 'One more', c: c, to: 'course:' + c.id + '/' + v };
    return { k: r ? 'Your next step' : 'A good place to start', t: DATA.v[v][0], b: r ? 'Continue' : 'Start', c: c, to: 'course:' + c.id + '/' + v };
  }

  /* ================= one course ================= */
  function courseHead() {
    var c = course, g = prog[c.id], shut = !cur && g.done < g.all;
    $('course').style.setProperty('--pct', 100 * g.done / g.all + '%');
    $('course').setAttribute('data-hue', c.cat);
    $('course').innerHTML = cover(c) + '<div class="ch-b"><a class="back" href="' + esc(lastView || '#start') + '">Courses</a>' +
      '<h1 id="course-t" tabindex="-1">' + esc(c.t) + '</h1><p class="ch-d">' + esc(c.d) + '</p><div class="ch-bar" aria-hidden="true"></div>' +
      (cur || shut ? '<button type="button" class="btn btn-solid ch-go" data-go>' + (shut ? 'Open the last stops' : g.done ? 'Continue' : 'Start') + '</button>' +
        (cur ? '<p class="ch-n">' + esc(DATA.v[cur.getAttribute('data-v')][0]) + '</p>' : '') : '<p class="ch-done">You finished this course. Well done!</p>') +
      '<div class="ch-l">' + (cur && pace(c.id) === 'fast' ? '<button type="button" class="txt ch-skip" data-lq="' + esc(cur.getAttribute('data-v')) + '" data-skip>Know this already? Try the quiz first</button>' : '') +
      (c.reels.length ? '<a class="ch-r" href="#reels' + (c.reels.length === 1 ? ':' + esc(c.reels[0]) : '') + '">Watch it as Reels</a>' : '') + '</div></div>';
  }
  function startNext() {
    if (cur) { var b = cur; if (b.getAttribute('aria-expanded') !== 'true') play(b); b.scrollIntoView({ behavior: calm ? 'auto' : 'smooth' }); }
    else { var l = seriesOf(course).querySelector('.locked:not(.been) .lec-b'); if (l) toGate(l); }
  }
  // #course:<playlist> is a course, #course:<playlist>/<video> one lecture in it, #reels... Reels (#reels:one-<video> a single one), anything else the catalogue
  function route(moved) {
    if (moved && !course && !reels) catTop = window.scrollY;
    if ($('sheet').open) $('sheet').close();
    if (/^#reels(:|$)/.test(location.hash)) { openReels(); lsSet('bs-met', 1); if (moved) return; } else if (reels) closeReels(true);
    var h = /^#reels/.test(location.hash) ? '' : location.hash, m = /^#course:([\w-]+)(?:\/([\w-]+))?$/.exec(h), was = course;
    stop();
    course = m ? courseOf(m[1]) : null;
    if (course !== was) allStops = false;
    document.body.classList.toggle('in-course', !!course);
    $('course').hidden = $('lists').hidden = !course;
    $('cat').hidden = !!course;
    document.title = (course ? course.t : 'Courses and Quizzes') + ' | Binary Star';
    if (!course) {
      readView(m ? '' : h.slice(1));
      $('q').value = S.q; lastView = viewHash();
      paintMap(); centreCat();
      if (moved) window.scrollTo({ top: was ? catTop : window.scrollY, behavior: 'instant' });
      return;
    }
    lsSet('bs-met', 1);
    [].forEach.call(document.querySelectorAll('.track'), function (t) { t.hidden = t.getAttribute('data-cat') !== course.cat; });
    [].forEach.call(document.querySelectorAll('.series'), function (s) { s.hidden = s.getAttribute('data-course') !== course.id; });
    paintMap(); openCurrent();
    if (moved) { window.scrollTo({ top: 0, behavior: 'instant' }); $('course-t').focus({ preventScroll: true }); }
    var b = m[2] && [].filter.call(seriesOf(course).querySelectorAll('.lec-b'), function (x) { return x.getAttribute('data-v') === m[2]; })[0];
    if (b) { play(b); if (!lockedLi(b.parentNode)) b.scrollIntoView(); }
  }
  function toGate(btn) {
    var d = btn.closest('details'), g = d.querySelector('.toll');
    if (g.classList.contains('away') || d.classList.contains('away')) showStops(true);
    d.open = true;
    g.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
    g.classList.remove('nudge'); void g.offsetWidth; g.classList.add('nudge');
    g.querySelector('.yt-sub').focus({ preventScroll: true });
  }
  function gateNote(t) { [].forEach.call(document.querySelectorAll('.gate-err'), function (e) { e.textContent = t; }); }
  function bestKey() { return 'bs-quiz-best' + (user ? ':' + user.uid : ''); }
  function paintBest() {
    var top = lsGet(bestKey(), {});
    [].forEach.call(document.querySelectorAll('[data-list]'), function (d) {
      var b = top[d.getAttribute('data-list')];
      d.querySelector('.best').textContent = b ? ' · Quiz solved' : '';
    });
    [].forEach.call(document.querySelectorAll('.lec-b'), function (el) {
      var b = top[el.getAttribute('data-v')], o = el.querySelector('.lec-s');
      o.textContent = b ? 'Solved' : '';
      o.classList.toggle('full', !!b);
    });
  }
  function stop() {
    perch = null;
    [].forEach.call(document.querySelectorAll('.lec-b[aria-expanded="true"]'), function (b) { b.setAttribute('aria-expanded', 'false'); b.parentNode.querySelector('.player').remove(); });
  }
  var ICON = {
    heart: '<svg class="ic-heart" viewBox="0 0 7 6" shape-rendering="crispEdges" aria-hidden="true"><path class="h-fill" d="M1 0h2v1h1V0h2v1h1v2H6v1H5v1H4v1H3V5H2V4H1V3H0V1h1z"/><path class="h-line" d="M1 0h2v1H1zM4 0h2v1H4zM0 1h1v2H0zM6 1h1v2H6zM3 1h1v1H3zM1 3h1v1H1zM5 3h1v1H5zM2 4h1v1H2zM4 4h1v1H4zM3 5h1v1H3z"/></svg>',
    tick: '<svg class="ic-tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12.5l5 5L19.5 7"/></svg>',
    talk: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-4 4v-4H4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    full: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };
  function likeBtn(id) { return '<button type="button" class="yt-like" data-vid="' + esc(id) + '" aria-pressed="false">' + ICON.heart + '<span class="t">Like</span><span class="n"></span></button>'; }
  function subBtn() { return '<button type="button" class="yt-sub" aria-pressed="false" title="Get updates on this site (separate from YouTube)">' + ICON.tick + '<span class="t">Subscribe</span></button>'; }
  function embed(id, onState) {
    var f = document.createElement('iframe');
    f.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id) + '?autoplay=1&rel=0&playsinline=1&enablejsapi=1&origin=' + encodeURIComponent(location.origin);
    f.title = DATA.v[id][0];
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    f.allowFullscreen = true;
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    f._state = onState; f._last = -1;
    // the player reports its state by postMessage once we say we are listening
    f.addEventListener('load', function () {
      var tries = 0, iv = setInterval(function () {
        try { f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 'lec', channel: 'widget' }), 'https://www.youtube-nocookie.com'); } catch (e) {}
        if (++tries > 10 || !f.isConnected) clearInterval(iv);
      }, 700);
    });
    return f;
  }
  window.addEventListener('message', function (e) {
    if (!/^https:\/\/www\.youtube(-nocookie)?\.com$/.test(e.origin)) return;
    var d; try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch (x) { return; }
    var st = !d ? null : d.event === 'onStateChange' ? d.info : d.event === 'infoDelivery' && d.info && typeof d.info.playerState === 'number' ? d.info.playerState : null;
    if (st === null) return;
    [].forEach.call(document.querySelectorAll('iframe'), function (f) {
      if (f.contentWindow === e.source && f._state && f._last !== st) { f._last = st; f._state(st); }
    });
  });
  function play(btn) {
    var li = btn.parentNode, open = btn.getAttribute('aria-expanded') === 'true';
    if (lockedLi(li) && !open) { toGate(btn); return; }
    stop();
    if (open) return;
    if (!allStops && btn.closest('.away')) showStops(true);
    btn.closest('details').open = true;
    if (course) lsSet('bs-last', course.id);
    var id = btn.getAttribute('data-v'), p = document.createElement('div');
    p.className = 'player has-perch';
    p.innerHTML = '<div class="perch"><div class="px-bubble perch-say" role="status" hidden></div></div><div class="frame"></div>' +
      '<div class="player-foot"><span class="yt-links">' + likeBtn(id) +
        subBtn() +
        '<button type="button" class="yt-comment" data-vid="' + esc(id) + '" aria-expanded="false">' + ICON.talk + '<span class="t">Comment</span><span class="n"></span></button>' +
        '<button type="button" class="yt-full">' + ICON.full + '<span class="t">Full screen</span></button></span></div>' +
      '<div class="lec-quiz after"><div><strong>Quick quiz</strong><span>3 questions on this lecture</span></div><button type="button" class="btn btn-solid" data-lq="' + esc(id) + '">Take the quiz</button></div>';
    p.querySelector('.frame').appendChild(embed(id, function (st) {
      if (st === 1) { say('', 'idle'); p.querySelector('.after').classList.remove('ready'); }
      if (st === 0) { visit(id); p.querySelector('.after').classList.add('ready'); say('Lecture done! Ready for 3 questions?', 'happy', 15000); }
    }));
    li.appendChild(p);
    btn.setAttribute('aria-expanded', 'true');
    var sp = ember('bit-sm');
    p.querySelector('.perch').appendChild(sp);
    perch = { sp: sp, say: p.querySelector('.perch-say') };
    say("I'll wait here. Enjoy the lecture!", 'idle', 3200);
    paintReactions(); loadTotals(['v_' + id]);
  }

  /* ================= Ember, and pixel celebrations (as on the worksheets page) ================= */
  var perch = null, MOODS = ['idle', 'happy', 'fire', 'wow', 'sad'];
  function ember(size) {
    var sp = $('ember-art').content.firstElementChild.cloneNode(true);
    sp.setAttribute('class', 'bit ' + size + ' mood-idle');
    return sp;
  }
  function mood(sp, m) {
    if (!sp) return;
    clearTimeout(sp._t);
    MOODS.forEach(function (x) { sp.classList.remove('mood-' + x); });
    void sp.getBoundingClientRect();
    sp.classList.add('mood-' + m);
    if (m === 'fire') sp._t = setTimeout(function () { mood(sp, 'happy'); }, 1300);
  }
  function say(text, m, ms) {
    var p = perch;
    if (!p) return;
    clearTimeout(p.t);
    p.say.textContent = text; p.say.hidden = !text;
    mood(p.sp, m);
    if (text) p.t = setTimeout(function () { p.say.hidden = true; mood(p.sp, 'idle'); }, ms || 3000);
  }
  var SPR = { heart: ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'], spark: ['..X..', '..X..', 'XXWXX', '..X..', '..X..'], dot: ['XX', 'XX'], star: ['.X.', 'XWX', '.X.'] };
  var PAL = { like: [['heart', '#e2917b'], ['heart', '#ff6b81'], ['spark', '#ffd23f'], ['star', '#ffffff'], ['dot', '#ff9f1c']],
    right: [['spark', '#8fcaa4'], ['star', '#ffd23f'], ['dot', '#8fcaa4'], ['spark', '#ecc277'], ['star', '#ffffff']] };
  function burst(el, kind, many) {
    if (calm) return;
    var b = el.getBoundingClientRect(), layer = document.createElement('div'), parts = [];
    layer.className = 'pfx';
    (document.querySelector('dialog[open]') || document.body).appendChild(layer);     // stay above an open dialog
    for (var i = 0; i < (many || 14); i++) {
      var k = PAL[kind][i % 5], rows = SPR[k[0]], h = '', el2 = document.createElement('i');
      rows.forEach(function (line, y) { for (var x = 0; x < line.length; x++) if (line[x] !== '.') h += '<rect x="' + x + '" y="' + y + '" width="1" height="1" fill="' + (line[x] === 'W' ? '#fff' : k[1]) + '"/>'; });
      el2.innerHTML = '<svg viewBox="0 0 ' + rows[0].length + ' ' + rows.length + '" width="' + rows[0].length * 3 + '" height="' + rows.length * 3 + '" shape-rendering="crispEdges">' + h + '</svg>';
      layer.appendChild(el2);
      var a = -Math.PI / 2 + (Math.random() - .5) * 2.2, v = 3.4 + Math.random() * (many ? 6 : 3.4);
      parts.push({ el: el2, x: b.left + b.width / 2, y: b.top + b.height / 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 0, vr: (Math.random() - .5) * 7, life: 0, max: 70 + Math.random() * 40 });
    }
    var last = performance.now();
    requestAnimationFrame(function tick(now) {
      var dt = Math.min(2.5, Math.max(0, now - last) / 16.67), alive = 0; last = now;
      parts.forEach(function (p) {
        if (p.life > p.max) { p.el.style.opacity = 0; return; }
        alive++; p.vy += .13 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt; p.life += dt;
        p.el.style.transform = 'translate(' + p.x.toFixed(1) + 'px,' + p.y.toFixed(1) + 'px) translate(-50%,-50%) rotate(' + p.r.toFixed(0) + 'deg)';
        p.el.style.opacity = Math.min(1, 3 * (1 - p.life / p.max)).toFixed(2);
      });
      if (alive && layer.isConnected) requestAnimationFrame(tick); else layer.remove();
    });
  }

  /* ================= Like, Subscribe and comments: same records as the worksheets page ================= */
  var reacts = {}, totals = {}, asked = {};
  function paintReactions() {
    [].forEach.call(document.querySelectorAll('.yt-like'), function (b) {
      var k = 'v_' + b.getAttribute('data-vid'), on = !!reacts[k];
      b.setAttribute('aria-pressed', String(on));
      b.querySelector('.t').textContent = on ? 'Liked' : 'Like';
      b.querySelector('.n').textContent = totals[k] > 0 ? totals[k] : '';
    });
    [].forEach.call(document.querySelectorAll('.yt-sub'), function (b) {
      b.setAttribute('aria-pressed', String(!!reacts[CHANNEL_KEY]));
      b.querySelector('.t').textContent = reacts[CHANNEL_KEY] ? 'Subscribed' : 'Subscribe';
    });
  }
  function loadTotals(keys) {
    if (!fb) return;
    keys.forEach(function (k) {
      if (asked[k]) return;
      asked[k] = true;
      fb.f.getDoc(fb.f.doc(fb.db, 'stats', k)).then(function (d) { totals[k] = Math.max(0, (d.exists() ? d.data().likes : 0) || 0); paintReactions(); })
        .catch(function () { asked[k] = false; });
    });
  }
  function react(btn) {
    var like = btn.classList.contains('yt-like'), k = like ? 'v_' + btn.getAttribute('data-vid') : CHANNEL_KEY;
    if (!fb) { gateNote(authFailed ? 'Sign-in is unavailable right now. Please try again later.' : 'Still loading. Try again in a moment.'); return; }
    gateNote('');
    // subscribing can start with a sign-in, or before the account has loaded: finish it afterwards
    if (!user) { wantSub = !like && btn; signIn(); return; }
    if (acct === 'wait') { if (!like) { wantSub = btn; gateNote('One moment…'); } return; }
    setReact(k, !reacts[k], btn);
  }
  function setReact(k, on, btn) {
    var like = k !== CHANNEL_KEY, F = fb.f, uid = user.uid, gate = btn && btn.closest('.toll');
    function flip(v) {
      if (v) reacts[k] = true; else delete reacts[k];
      totals[k] = Math.max(0, (totals[k] || 0) + (v ? 1 : -1));
      paintReactions(); if (!like) subChanged();
    }
    if (on && btn) { burst(btn, 'like', gate ? 40 : 0); btn.classList.remove('pop'); void btn.offsetWidth; btn.classList.add('pop'); }
    flip(on);
    if (on && gate) { var nx = gate.parentNode.querySelector('.far .lec-b'); if (nx) nx.focus({ preventScroll: true }); }
    var batch = F.writeBatch(fb.db), mine = { reacts: {}, lastReact: k }, stat = {};
    mine.reacts[k] = on ? F.serverTimestamp() : F.deleteField();
    stat[like ? 'likes' : 'subs'] = F.increment(on ? 1 : -1);
    batch.set(F.doc(fb.db, 'users', uid), mine, { merge: true });
    batch.set(F.doc(fb.db, 'stats', k), stat, { merge: true });
    batch.commit().catch(function () {
      if (!user || user.uid !== uid) return;
      flip(!on); say('That did not save. Try again?', 'sad'); gateNote('That did not save. Please try again.');
      if (reels && $('reels-score')) $('reels-score').textContent = 'That did not save';
    });
    if (on) say(like ? 'Thank you!' : 'Welcome to the crew!', 'fire');
  }
  function subChanged() {
    if (user && acct === 'loaded') lsSet('bs-sub', reacts[CHANNEL_KEY] ? user.uid : '');
    paintMap(); reelsOpened();
    if (reels && !reels.ids && $('rmap')) reelMap();
  }
  function isTeacher() { return !!(user && user.email === ['ashmathur91', 'gmail.com'].join('@')); }
  function ago(d) {
    var m = d ? (Date.now() - d) / 6e4 : 0;
    return m < 1 ? 'just now' : m < 60 ? Math.floor(m) + ' min ago' : m < 1440 ? Math.floor(m / 60) + ' h ago' : m < 43200 ? Math.floor(m / 1440) + ' d ago' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function toggleComments(btn) {
    var p = btn.closest('.player'), box = p.querySelector('.cmt');
    if (box) { box.remove(); btn.setAttribute('aria-expanded', 'false'); return; }
    if (!fb) return;
    if (!user) { signIn(); return; }
    box = document.createElement('div');
    box.className = 'cmt';
    box.innerHTML = '<form class="cmt-form"><label class="sr" for="cmt-text">Write a comment</label><textarea id="cmt-text" maxlength="500" rows="2" placeholder="Ask a question or share what helped..."></textarea>' +
      '<div class="cmt-row"><span class="cmt-count">Shown with your name</span><button class="btn btn-solid cmt-post" type="submit">Post</button></div></form><p class="cmt-status" role="status"></p><ol class="cmt-list"><li class="cmt-empty">Loading comments…</li></ol>';
    p.querySelector('.player-foot').after(box);
    btn.setAttribute('aria-expanded', 'true');
    box.querySelector('textarea').focus();
    loadComments(p);
  }
  function loadComments(p) {
    var F = fb.f, btn = p.querySelector('.yt-comment');
    F.getDocs(F.query(F.collection(fb.db, 'comments'), F.where('vid', '==', btn.getAttribute('data-vid')), F.limit(200))).then(function (snap) {
      var list = []; snap.forEach(function (d) { var v = d.data(); v.id = d.id; v.d = v.at && v.at.toDate ? v.at.toDate() : null; list.push(v); });
      list.sort(function (a, b) { return (b.d || Date.now()) - (a.d || Date.now()); });
      btn.querySelector('.n').textContent = list.length || '';
      var ol = p.querySelector('.cmt-list');
      if (ol) ol.innerHTML = list.map(function (c) {
        return '<li class="cmt-item"><div class="cmt-head"><strong>' + esc(c.name || 'Student') + '</strong><span class="cmt-when">' + ago(c.d) + '</span>' +
          ((user && c.uid === user.uid) || isTeacher() ? '<button type="button" class="cmt-del" data-id="' + esc(c.id) + '">Delete</button>' : '') + '</div><p class="cmt-text">' + esc(c.text) + '</p></li>';
      }).join('') || '<li class="cmt-empty">No comments yet. Be the first to ask or share!</li>';
    }).catch(function () { var ol = p.querySelector('.cmt-list'); if (ol) ol.innerHTML = '<li class="cmt-empty">Comments could not be loaded right now.</li>'; });
  }
  function postComment(form) {
    var p = form.closest('.player'), ta = form.querySelector('textarea'), text = ta.value.trim(), st = p.querySelector('.cmt-status'), b = form.querySelector('.cmt-post');
    if (!text) { st.textContent = 'Write something first.'; ta.focus(); return; }
    if (!user) { signIn(); return; }
    b.disabled = true; st.textContent = 'Posting…';
    fb.f.addDoc(fb.f.collection(fb.db, 'comments'), { vid: p.querySelector('.yt-comment').getAttribute('data-vid'), uid: user.uid, name: (user.displayName || '').slice(0, 120), text: text.slice(0, 500), at: fb.f.serverTimestamp() })
      .then(function () { ta.value = ''; st.textContent = ''; say('Thanks for sharing!', 'happy'); loadComments(p); })
      .catch(function () { st.textContent = 'That did not post. Please try again.'; }).then(function () { b.disabled = false; });
  }
  function deleteComment(b) {
    var p = b.closest('.player');
    if (!window.confirm('Delete this comment?')) return;
    fb.f.deleteDoc(fb.f.doc(fb.db, 'comments', b.getAttribute('data-id'))).then(function () { loadComments(p); })
      .catch(function () { p.querySelector('.cmt-status').textContent = 'Could not delete that comment.'; });
  }

  /* ================= quiz ================= */
  var box = $('quiz');
  function question(id) { var m = /^([a-z]+)(\d+)$/.exec(id); return { id: id, x: QUIZ[m[1]][m[2] - 1] }; }
  function newId() {
    var a = new Uint8Array(12); crypto.getRandomValues(a);
    return [].map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function openQuiz(id, lecture, skip) {
    stopVideo();                                       // no video behind the quiz
    quiz = id === 'review' ? { key: id, t: 'Quick recall', n: due().length, review: due(), step: -1 } : lecture ? { key: id, t: DATA.v[id][0], n: 3, lecture: id, skip: !!skip, step: -1 } : { key: id, t: LISTS[id].t, n: Math.min(5, LISTS[id].n), list: LISTS[id], step: -1 };
    if ((lecture || quiz.review) && user && lsGet('bs-quiz-told', '') === user.uid) start(); else intro();
    box.showModal();
    if ($('qz-q')) $('qz-q').focus();
  }
  function stopVideo() {
    var f = document.querySelector('.player iframe');
    if (f) try { f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), 'https://www.youtube-nocookie.com'); } catch (e) {}
  }
  function frameQuiz(inner, pct) {
    box.innerHTML = '<div class="qz-top"><strong id="quiz-title">' + esc(quiz.t) + '</strong><button type="button" class="txt" data-q="close">Close</button></div>' +
      '<div class="qz-bar" style="--pct:' + (pct || 0) + '%"></div><div class="qz-in">' + inner + '</div>';
  }
  function intro() {
    var need = CFG && !user && !authFailed;
    frameQuiz('<div class="qz-ember" id="qz-ember"></div><h2>' + quiz.n + (quiz.n === 1 ? ' small question' : ' small questions') + '</h2><p class="qz-p">No timer. If you miss one, you get a hint and another go.</p>' +
      '<p class="qz-p">' + (authFailed || !CFG ? 'Sign-in is unavailable right now. You can still take the quiz, but your teacher won’t get the result.'
        : 'Your teacher will get your name, email, score and first answers.') + '</p>' +
      (need ? '<button type="button" class="btn btn-solid qz-go" data-q="signin"' + (fb ? '' : ' disabled') + '>' + (fb ? 'Sign in with Google to start' : 'Loading…') + '</button>'
        : '<button type="button" class="btn btn-solid qz-go" data-q="start">Start</button>') + (need ? '<button type="button" class="btn" data-q="start">Try without signing in</button>' : '') + '<p class="board-err" id="qz-err" role="alert"></p>');
    putEmber('bit-lg', 'happy');
  }
  function putEmber(size, m) { quiz.sp = ember(size); $('qz-ember').appendChild(quiz.sp); mood(quiz.sp, m); }
  function start() {
    if (user) lsSet('bs-quiz-told', user.uid);         // the note about sharing was shown before the first quiz
    var pool = [];
    if (quiz.review) pool = quiz.review.map(question);
    else if (quiz.lecture) pool = LQ[quiz.lecture].split(' ').map(question);
    else if (quiz.list.qs) pool = shuffle(quiz.list.qs.slice()).slice(0, quiz.n).map(question);
    else {
      var groups = quiz.list.q.map(function (k) { return shuffle(QUIZ[k].map(function (x, i) { return question(k + (i + 1)); })); });
      // take turns between topics so a mixed quiz covers all of them
      for (var i = 0; pool.length < quiz.n && i < 40; i++) groups.forEach(function (g) { if (g[i] && pool.length < quiz.n) pool.push(g[i]); });
    }
    quiz.items = quiz.lecture || quiz.review ? pool : shuffle(pool); quiz.step = 0; quiz.answers = []; quiz.id = newId();
    ask();
  }
  // one question with its four options; used by the quizzes and by Reels
  function card(it, qid) {
    return '<h2 class="qz-q" id="' + qid + '" tabindex="-1">' + esc(it.x[0]) + '</h2><div class="qz-opts" role="group" aria-labelledby="' + qid + '">' +
      shuffle([1, 2, 3, 4]).map(function (o, i) { return '<button type="button" class="qz-o" data-o="' + o + '"><i aria-hidden="true">' + 'ABCD'[i] + '</i><span>' + esc(it.x[o]) + '</span></button>'; }).join('') +
      '</div><div class="qz-why" role="status"></div>';
  }
  var streak = 0;
  // Everyone solves every question: a wrong pick gives a hint and another go.
  // Returns nothing until it is solved, then the first answer (that is what the teacher sees).
  function mark(root, btn, it, sp) {
    if (it.solved || btn.getAttribute('aria-disabled')) return null;
    var o = +btn.getAttribute('data-o'), ok = o === 1, why = root.querySelector('.qz-why');
    if (!it.first) { it.first = { id: it.id, ok: ok, q: it.x[0], a: it.x[o] }; streak = ok ? streak + 1 : 0; }
    btn.setAttribute('aria-disabled', 'true');
    if (!ok) {
      btn.classList.add('tried');
      why.innerHTML = '<p><strong>Good try. Here’s a hint:</strong> ' + esc(it.x[5]) + ' Have another go.</p>';
      mood(sp, 'wow');
      return null;
    }
    it.solved = true;
    [].forEach.call(root.querySelectorAll('.qz-o'), function (b) { b.setAttribute('aria-disabled', 'true'); if (b !== btn) b.classList.add('rest'); });
    btn.classList.add('right'); btn.querySelector('i').textContent = '✓';
    why.innerHTML = '<p><strong>' + (!it.first.ok ? 'You got there.' : streak > 2 ? streak + ' in a row!' : 'Correct.') + '</strong> ' + esc(it.x[5]) + '</p>';
    burst(btn, 'right');
    mood(sp, it.first.ok && streak > 2 ? 'fire' : 'happy');
    return it.first;
  }
  function ask() {
    var n = quiz.items.length;
    frameQuiz('<div class="qz-head"><div><p class="qz-n">Question ' + (quiz.step + 1) + ' of ' + n + '</p><ol class="pips" aria-hidden="true">' +
      quiz.items.map(function (x, i) { var a = quiz.answers[i]; return '<li class="' + (a ? 'ok' : i === quiz.step ? 'now' : '') + '"></li>'; }).join('') +
      '</ol></div><div id="qz-ember"></div></div>' + card(quiz.items[quiz.step], 'qz-q'), 100 * quiz.step / n);
    putEmber('bit-md', 'idle');
    box.scrollTop = 0;
    $('qz-q').focus();
  }
  function answer(btn) {
    if (quiz.answers.length > quiz.step) return;
    var last = quiz.step === quiz.items.length - 1, a = mark(box, btn, quiz.items[quiz.step], quiz.sp);
    if (!a) return;
    remember(a);
    quiz.answers.push(a);
    box.querySelectorAll('.pips li')[quiz.step].className = 'ok';
    box.querySelector('.qz-bar').style.setProperty('--pct', 100 * (quiz.step + 1) / quiz.items.length + '%');
    var next = document.createElement('button');
    next.type = 'button'; next.className = 'btn btn-solid qz-go'; next.setAttribute('data-q', last ? 'finish' : 'next'); next.textContent = last ? 'Finish' : 'Next question';
    box.querySelector('.qz-in').appendChild(next);
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest' });
  }
  function nextLecture(id) {
    if (!course) return null;
    var in_ = seriesOf(course), b = in_.querySelector('.lec-b[data-v="' + id + '"][aria-expanded="true"]') || in_.querySelector('.lec-b[data-v="' + id + '"]');
    if (!b) return null;
    var all = [].slice.call(in_.querySelectorAll('.lec-b'));
    return all[all.indexOf(b) + 1] || null;
  }
  function finish() {
    var n = quiz.items.length, s = quiz.answers.filter(function (a) { return a.ok; }).length, id = quiz.lecture;
    var retry = quiz.again, watch = quiz.skip && s < n;   // tried the quiz first and missed one: the lecture is worth watching
    quiz.again = true; quiz.skip = false;
    if (id && course && !retry) setPace(course.id, s);
    if (id && !watch && !retry) { var day = lsGet(per('bs-day'), []); lsSet(per('bs-day'), [dayNo(), day[0] === dayNo() ? day[1] + 1 : 1]); }
    var top = lsGet(bestKey(), {}), b = top[quiz.key];
    if (!quiz.review && !watch && (!b || s / n > b[0] / b[1])) { top[quiz.key] = [s, n]; lsSet(bestKey(), top); paintBest(); }
    var nl = id && nextLecture(id), shut = nl && lockedLi(nl.parentNode), short = id && !watch && s < 2 ? shorter(id) : null;
    var here = id && course && seriesOf(course).querySelector('.lec-b[data-v="' + id + '"]'), part = here && !watch && (!nl || nl.closest('details') !== here.closest('details'));
    if (id && !watch) visit(id);
    if (quiz.review) paintMap();
    var a = watch ? ['watch', 'Watch the lecture'] : short ? ['short', 'See it in 1 minute'] : nl ? ['nextlec', shut ? 'Open more lectures' : 'Next lecture'] : quiz.review ? ['close', 'Continue'] : id ? ['close', 'Done'] : ['start', 'Try again'];
    var b2 = watch || (short && !nl) ? ['close', 'Not now'] : short ? ['nextlec', shut ? 'Open more lectures' : 'Next lecture'] : quiz.review ? null : id ? ['start', 'Try again'] : ['close', 'Back to lectures'];
    frameQuiz('<div class="qz-ember" id="qz-ember"></div>' +
      '<h2 id="qz-q" tabindex="-1">' + (part ? 'You finished ' + esc(here.closest('details').querySelector('h3').textContent) + '!' : n === 1 ? 'You solved it!' : 'You solved all ' + n + '!') + '</h2>' +
      '<p class="qz-p">' + (watch ? 'The lecture fills in the rest.' : s === n ? 'Every one on the first try.' : (short ? 'This one is tricky. A short second look helps.' : 'Mistakes are how it sticks.') + (n - s === 1 ? ' The one you missed comes back tomorrow.' : ' The ones you missed come back tomorrow.')) + '</p>' +
      '<p class="qz-p" id="qz-save" role="status"></p>' +
      '<div class="qz-end"><button type="button" class="btn btn-solid" data-q="' + a[0] + '"' + (short ? ' data-v="' + esc(short) + '"' : '') + '>' + a[1] + '</button>' + (b2 ? '<button type="button" class="btn" data-q="' + b2[0] + '">' + b2[1] + '</button>' : '') + '</div>', 100);
    putEmber('bit-lg', s === n ? 'fire' : 'happy');
    burst($('qz-ember'), 'right', 40);
    box.scrollTop = 0;
    $('qz-q').focus();
    if (!user) return;
    saveNote('Saving…');
    keep(quiz.id, (quiz.lecture ? 'Lecture: ' : '') + quiz.t, quiz.answers);
  }
  function keep(id, name, answers) {                   // queue a result for the teacher's Sheet
    if (!user) return;
    var wait = lsGet('bs-quiz-wait', []);
    wait.push({ uid: user.uid, id: id, quiz: name, answers: answers });
    lsSet('bs-quiz-wait', wait.slice(-150));
    flush();
  }
  function saveNote(t) { if ($('qz-save')) $('qz-save').textContent = t; }

  /* ================= Reels: vertical one-minute lectures, each followed by one question =================
     YouTube's own player keeps its controls and nothing is drawn over it, so swiping works on the
     panel under the video and on the question cards; the buttons, wheel and arrow keys work anywhere. */
  var rbox = $('reels');
  function isReel(id) { return DATA.v[id][1] === '1:01' || DATA.v[id][1] === '1:31'; }
  // the same categories and subcategories as the lecture map, keeping only the vertical videos
  function reelGroups() {
    var trail = lsGet(trailKey(), {}), top = lsGet(bestKey(), {});
    return DATA.g.map(function (g) {
      var subs = [];
      g.l.forEach(function (l) {
        (l.s || [null]).forEach(function (p, k) {
          var id = p ? l.id + '.' + k : l.id, all = LISTS[id].v, from = subscribed() ? all.length : lockFrom(all.length);
          var ids = all.filter(isReel), open = all.slice(0, from).filter(isReel);
          if (ids.length) subs.push({ id: id, t: p ? p[0] : l.t, ids: ids, open: open, been: ids.filter(function (v) { return trail[v] || top[v]; }) });
        });
      });
      return { t: g.t, hue: slug(g.t), subs: subs };
    }).filter(function (g) { return g.subs.length; });
  }
  // #reels is the map, #reels:<series> one subcategory, #reels:mix everything that is open
  function openReels() {
    if (!reels) {
      stop();
      if (box.open) box.close();
      reels = {};
      rbox.innerHTML = '<div id="reels-in"></div>';
      rbox.showModal();
    }
    leaveFeed();
    var want = location.hash.slice(7), pick = null;
    reelGroups().forEach(function (g) { g.subs.forEach(function (x) { if (x.id === want) pick = x; }); });
    if (pick) feed(pick.t, pick.open, pick.been, pick.ids.length - pick.open.length);
    else if (/^one-/.test(want) && DATA.v[want.slice(4)] && isReel(want.slice(4))) feed('One minute', [want.slice(4)], [], 0);
    else if (want === 'mix') {
      var ids = [], been = [];
      reelGroups().forEach(function (g) { g.subs.forEach(function (x) { ids = ids.concat(x.open); been = been.concat(x.been); }); });
      feed('A mix of everything', shuffle(ids), been, 0);
    } else reelMap();
  }
  function reelsTop(title, back) {
    return '<div class="reels-top">' + (back ? '<button type="button" class="txt" data-r="map">Map</button>' : '') + '<strong id="reels-title">' + esc(title) + '</strong><span id="reels-score" role="status"></span><button type="button" class="txt" data-r="close">Close</button></div>';
  }
  function reelMap() {
    var here = false;
    $('reels-in').innerHTML = reelsTop('Reels', false) + '<div class="rmap" id="rmap" tabindex="-1"><a class="go" href="#reels:mix"><span>Surprise me</span><strong>A mix of everything</strong></a>' +
      reelGroups().map(function (g) {
        var prev = false, n = g.subs.length;
        return '<section data-hue="' + g.hue + '"><h2>' + esc(g.t) + '</h2><ol>' + g.subs.map(function (x, i) {
          var full = x.been.length === x.ids.length, at = !here && !full && x.open.some(function (v) { return x.been.indexOf(v) === -1; }), c = (full ? 'been' : '') + (prev ? ' from' : ''), shut = x.ids.length - x.open.length;
          var px = XS[i % 4], a = (px + XS[(i + 3) % 4]) / 2, b = (px + XS[(i + 1) % 4]) / 2;
          prev = full; if (at) here = true;
          return '<li class="' + c + '"><a class="rm-b" href="#reels:' + esc(x.id) + '"><span class="trail" style="--x:' + px + 'px"><svg viewBox="0 0 80 100" preserveAspectRatio="none" aria-hidden="true">' + (i ? '<path class="in" d="M' + a + ' 0L' + px + ' 50"/>' : '') + (i < n - 1 ? '<path class="out" d="M' + px + ' 50L' + b + ' 100"/>' : '') + '</svg>' +
            '<span class="stop"><b>' + (i + 1) + '</b>' + (at ? '<span class="here"></span>' : '') + '</span></span><span class="lec-t">' + esc(x.t) + '<small><span>' + (x.been.length ? x.been.length + ' of ' : '') + x.ids.length + (x.ids.length === 1 ? ' reel' : ' reels') + '</span>' + (shut ? '<span>' + shut + ' locked</span>' : '') + '</small></span></a></li>';
        }).join('') + '</ol></section>';
      }).join('') + '</div>';
    var h = rbox.querySelector('.here');
    if (h) h.appendChild(ember('bit-sm'));
    $('rmap').focus();
  }
  function feed(title, ids, been, shut) {
    var html = '';
    ids = ids.filter(function (v) { return been.indexOf(v) === -1; }).concat(ids.filter(function (v) { return been.indexOf(v) !== -1; }));   // new ones first
    reels = { ids: ids, at: -1, answers: [], right: 0, shut: shut };
    streak = 0;
    ids.forEach(function (id, i) {
      html += '<section class="reel" data-i="' + 2 * i + '" aria-label="Reel ' + (i + 1) + ' of ' + ids.length + '"><div class="reel-v"></div><div class="reel-p"><h2>' + esc(DATA.v[id][0]) + '</h2><div class="reel-b"><span class="yt-links">' + likeBtn(id) + subBtn() + '</span>' +
        '<button type="button" class="btn btn-solid" data-r="next">Quiz me</button></div></div></section>' +
        '<section class="reel reel-q" data-i="' + (2 * i + 1) + '" aria-label="Question"></section>';
    });
    if (shut) html += '<section class="reel reel-q" data-i="' + 2 * ids.length + '" aria-label="Locked reels"><div class="qz-in"><div class="reel-e"></div><h2 class="qz-q">' + (shut === 1 ? '1 more reel' : shut + ' more reels') + ' here</h2>' +
      '<p class="qz-p">Subscribe once to open every locked reel and lecture. Free, with Google sign-in.</p><p class="gate-err" role="status"></p><span class="yt-links">' + subBtn() + '</span><button type="button" class="btn qz-go" data-r="map">Back to the map</button></div></section>';
    $('reels-in').innerHTML = reelsTop(title, true) + '<div class="reels-feed" id="reels-feed" tabindex="-1">' + html + '</div>';
    var fd = $('reels-feed');
    if (shut) fd.lastElementChild.querySelector('.reel-e').appendChild(ember('bit-lg'));
    fd.focus();
    reels.obs = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) showReel(+e.target.getAttribute('data-i')); }); }, { root: fd, threshold: .6 });
    [].forEach.call(fd.children, function (el) { reels.obs.observe(el); });
    paintReactions();
  }
  function leaveFeed() {
    if (!reels.ids) return;
    keepReels();
    reels.obs.disconnect(); reels = {};
  }
  // subscribed at the locked card: reload this subcategory with the new reels first
  function reelsOpened() { if (reels && reels.shut && subscribed() && reels.at === reels.ids.length * 2) openReels(); }
  function reelEl(i) { return $('reels-feed').children[i]; }
  function goReel(i) { var el = reels && reels.ids && reelEl(i); if (el) el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth' }); }
  function showReel(i) {
    if (!reels || !reels.ids || reels.at === i) return;
    var old = $('reels-feed').querySelector('iframe'), id = reels.ids[i >> 1], el = reelEl(i);
    if (old) old.remove();
    reels.at = i;
    if (i === reels.ids.length * 2) { reelsOpened(); return; }
    if (i % 2 === 0) {
      el.querySelector('.reel-v').appendChild(embed(id, function (st) {
        if (st !== 0 || !reels || !reels.ids || reels.at !== i || !el.isConnected) return;
        var seen = lsGet('bs-reels-seen', {}); seen[id] = 1; lsSet('bs-reels-seen', seen); visit(id);
        goReel(i + 1);                                  // finished: on to its question
      }));
      loadTotals(['v_' + id]);
    } else if (!el.firstChild) {
      var q = LQ[id].split(' ');
      el._it = question(q[Math.floor(Math.random() * q.length)]);
      el.innerHTML = '<div class="qz-in"><div class="qz-head"><p class="qz-n">Quick question' + (user ? '<br>Your teacher will get your answers' : '') + '</p><div class="reel-e"></div></div>' + card(el._it, 'rq' + i) + '<div class="reel-n"></div></div>';
      el._sp = ember('bit-md');
      el.querySelector('.reel-e').appendChild(el._sp);
      nextBtn(el, false);
    }
  }
  function nextBtn(el, solid) {
    var one = /^#reels:one-/.test(location.hash), last = !reels.shut && +el.getAttribute('data-i') === reels.ids.length * 2 - 1;
    el.querySelector('.reel-n').innerHTML = '<button type="button" class="btn ' + (solid ? 'btn-solid' : 'btn-ghost') + ' qz-go" data-r="' + (last ? (one ? 'close' : 'map') : 'next') + '">' + (last ? (one ? 'Back to my course' : 'Back to the map') : solid ? 'Next reel' : 'Skip') + '</button>';
  }
  function answerReel(el, btn) {
    var i = el.getAttribute('data-i');
    var a = mark(el, btn, el._it, el._sp);
    if (!a) return;
    remember(a);
    reels.right++;
    reels.answers.push(a);
    $('reels-score').textContent = reels.right + ' solved';
    visit(reels.ids[i >> 1]);
    if (reels.answers.length === 10) keepReels();
    nextBtn(el, true);
    el.querySelector('.reel-n button').focus({ preventScroll: true });
    el.querySelector('.reel-n').scrollIntoView({ block: 'nearest' });
  }
  function keepReels() { if (reels.answers && reels.answers.length) { keep(newId(), 'Reels', reels.answers); reels.answers = []; } }
  // close button: return to whatever was open before Reels
  function back() { history.replaceState(null, '', course ? '#course:' + course.id : lastView || location.pathname + location.search); paintMap(); }
  function closeReels(fromHash) {
    if (!reels) return;
    leaveFeed(); reels = null;
    rbox.innerHTML = '';
    if (rbox.open) rbox.close();
    if (!fromHash) { back(); }
  }
  rbox.addEventListener('close', function () { closeReels(false); });
  window.addEventListener('pagehide', function () { if (reels) keepReels(); });

  /* ================= sending results to the teacher's Google Sheet ================= */
  var sending = false;
  function mine() { return lsGet('bs-quiz-wait', []).filter(function (w) { return user && w.uid === user.uid; }); }
  function flush() {
    if (sending || !user) return;
    var w = mine()[0], u = user;
    if (!w) return;
    if (!URL_) { saveNote('Saved in this browser. It will be sent to your teacher later.'); return; }
    sending = true;
    u.getIdToken().then(function (token) {
      // text/plain keeps this a simple request, which Apps Script needs
      return fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ token: token, id: w.id, quiz: w.quiz, answers: w.answers }) });
    }).then(function (r) { return r.json(); }).then(function (r) {
      if (!r.ok) throw new Error(r.error);
      lsSet('bs-quiz-wait', lsGet('bs-quiz-wait', []).filter(function (x) { return x.id !== w.id; }));
      sending = false;
      if (mine().length) flush(); else saveNote('Saved. Your teacher can see this result.');
    }).catch(function () {
      sending = false;
      saveNote('Saved in this browser. It will be sent when you next open this page.');
    });
  }

  /* ================= sign-in ================= */
  function renderAuth() {
    $('auth').innerHTML = user ? ART.account(user, isTeacher()) : '';
  }
  function signIn() {
    if (!fb) return;
    var p = new fb.a.GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    fb.a.signInWithPopup(fb.auth, p).catch(function (err) {
      var c = (err && err.code) || '';
      wantSub = false;
      if (c === 'auth/popup-blocked' || c === 'auth/operation-not-supported-in-this-environment') fb.a.signInWithRedirect(fb.auth, p);
      else if (c !== 'auth/popup-closed-by-user' && c !== 'auth/cancelled-popup-request' && $('qz-err')) $('qz-err').textContent = 'Sign-in did not complete. Please try again.';
    });
  }
  // likes, and the same account record that the worksheets page keeps
  function loadAccount(u) {
    var F = fb.f, ref = F.doc(fb.db, 'users', u.uid);
    F.getDoc(ref).then(function (d) {
      if (!user || user.uid !== u.uid) return;
      Object.keys((d.exists() && d.data().reacts) || {}).forEach(function (k) { reacts[k] = true; });
      acct = 'loaded'; paintReactions(); subChanged(); gateNote('');
      if (wantSub && !reacts[CHANNEL_KEY]) setReact(CHANNEL_KEY, true, wantSub.isConnected ? wantSub : null);
      wantSub = false;
      var p = { name: u.displayName || '', email: u.email || '', photo: u.photoURL || '', lastSeen: F.serverTimestamp() };
      if (!d.exists()) p.created = F.serverTimestamp();
      return F.setDoc(ref, p, { merge: true });
    }).catch(function () { if (acct === 'wait') { wantSub = false; gateNote('Your account could not be loaded. Check your connection and reload.'); } });
  }
  function onUser(u) {
    var changed = (user && user.uid) !== (u && u.uid);
    user = u;
    renderAuth(); paintBest();
    if (u) {                                           // keep the stops reached before signing in
      ['bs-trail', 'bs-mem', 'bs-pace'].forEach(function (k) {
        var before = lsGet(k, null);
        if (before) { lsSet(per(k), Object.assign({}, before, lsGet(per(k), {}))); try { localStorage.removeItem(k); } catch (e) {} }
      });
    } else { acct = 'out'; lsSet('bs-sub', ''); }
    if (u && changed) acct = 'wait';
    if (changed || !u) paintMap();
    if (reels && !reels.ids) reelMap();
    if (changed) { reacts = {}; paintReactions(); if (reels && reels.ids) reels.answers = []; if (u) loadAccount(u); }
    if (box.open && quiz) {
      if (quiz.step === -1) intro();
      else if (changed) { box.close(); }               // never file one student's answers under another
    }
    flush();
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest('button');
    if (!t) return;
    if (t.classList.contains('lec-b')) play(t);
    else if (t.hasAttribute('data-quiz')) openQuiz(t.getAttribute('data-quiz'));
    else if (t.hasAttribute('data-lq')) openQuiz(t.getAttribute('data-lq'), true, t.hasAttribute('data-skip'));
    else if (t.classList.contains('qz-o')) { var rq = t.closest('.reel-q'); if (rq) answerReel(rq, t); else answer(t); }
    else if (t.classList.contains('yt-like') || t.classList.contains('yt-sub')) react(t);
    else if (t.classList.contains('yt-comment')) toggleComments(t);
    else if (t.classList.contains('cmt-del')) deleteComment(t);
    else if (t.classList.contains('yt-full')) { var fr = t.closest('.player').querySelector('.frame'), go = fr.requestFullscreen || fr.webkitRequestFullscreen; if (go) go.call(fr); }
    else if (t.hasAttribute('data-r')) { var rr = t.getAttribute('data-r'); if (rr === 'close') closeReels(false); else if (rr === 'map') location.hash = 'reels'; else goReel(+t.closest('.reel').getAttribute('data-i') + 1); }
    else if (t.id === 'today-go') { var step = today(); if (step.review) openQuiz('review'); else location.hash = step.to; }
    else if (t.id === 'allstops') showStops(!allStops);
    else if (t.hasAttribute('data-go')) startNext();
    else if (t.hasAttribute('data-cat')) pickSubject(t.getAttribute('data-cat'));
    else if (t.hasAttribute('data-k')) clearView(t.getAttribute('data-k'), t.getAttribute('data-x'));
    else if (t.id === 'more') openSheet();
    else if (t.id === 'sheet-ok') $('sheet').close();
    else if (t.id === 'signout') fb.a.signOut(fb.auth);
    else if (t.hasAttribute('data-q')) {
      var q = t.getAttribute('data-q');
      if (q === 'close') box.close();
      else if (q === 'signin') signIn();
      else if (q === 'start') start();
      else if (q === 'next') { quiz.step++; ask(); }
      else if (q === 'finish') finish();
      else if (q === 'short') { var sv = t.getAttribute('data-v'); box.close(); location.hash = 'reels:one-' + sv; }
      else if (q === 'watch') { var wb = seriesOf(course).querySelector('.lec-b[data-v="' + quiz.lecture + '"]'); box.close(); if (wb.getAttribute('aria-expanded') !== 'true') play(wb); wb.scrollIntoView({ behavior: calm ? 'auto' : 'smooth' }); }
      else if (q === 'nextlec') {
        var nl = nextLecture(quiz.lecture);
        box.close();
        if (nl) { play(nl); if (!lockedLi(nl.parentNode)) nl.scrollIntoView({ behavior: calm ? 'auto' : 'smooth' }); }
      }
    }
  });
  document.addEventListener('submit', function (e) { if (e.target.classList.contains('cmt-form')) { e.preventDefault(); postComment(e.target); } });
  document.addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    var root = reels ? reels.ids && reelEl(Math.max(0, reels.at)) : box.open ? box : null;
    if (!root) return;
    var i = '1234'.indexOf(e.key);
    if (i === -1) i = 'abcd'.indexOf(e.key.toLowerCase());
    if (i > -1 && e.key) { var o = root.querySelectorAll('.qz-o')[i]; if (o) o.click(); }
    else if (reels && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); goReel(reels.at + (e.key === 'ArrowDown' ? 1 : -1)); }
  });
  box.addEventListener('close', function () { if (box.open) return; box.innerHTML = ''; quiz = null; });   // the event can arrive after the next quiz has opened
  $('q').addEventListener('input', function () { S.q = $('q').value; setView(); });
  $('find').addEventListener('submit', function (e) { e.preventDefault(); $('q').blur(); $('results').scrollIntoView({ behavior: calm ? 'auto' : 'smooth' }); });
  $('sort').addEventListener('change', function () { S.sort = $('sort').value; setView(); });
  $('ff').addEventListener('change', function (e) {
    var i = e.target, k = i.name;
    if (i.value === '1') S[k] = i.checked;
    else S[k] = S[k].filter(function (x) { return x !== i.value; }).concat(i.checked ? [i.value] : []);
    setView(); centreCat();
  });
  window.addEventListener('hashchange', function () { route(true); });

  ART.fill();
  draw(); route(); paintBest();
  if (CFG) Promise.all([import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore-lite.js')]).then(function (m) {
    var app = m[0].initializeApp(CFG);
    fb = { a: m[1], f: m[2], auth: m[1].getAuth(app), db: m[2].getFirestore(app) };
    loadTotals([].map.call(document.querySelectorAll('.yt-like'), function (b) { return reels ? '' : 'v_' + b.getAttribute('data-vid'); }).filter(Boolean));
    fb.a.onAuthStateChanged(fb.auth, onUser);
  }).catch(function () { authFailed = true; if (box.open && quiz && quiz.step === -1) intro(); });
})();
