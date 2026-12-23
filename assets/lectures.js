/* 10-Minute Worksheets | Binary Star | (c) Ashwini Kumar Mathur
   Lectures page: every playlist in learning order, a player, and a quiz per playlist.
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
  var DATA = window.LECTURES, QUIZ = window.QUIZ, LISTS = {};
  var fb = null, authFailed = false, user = null, quiz = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function secs(t) { return String(t || '0').split(':').reduce(function (a, b) { return a * 60 + (+b); }, 0); }
  function span(ids) {
    var m = Math.round(ids.reduce(function (a, id) { return a + secs(DATA.v[id][1]); }, 0) / 60);
    return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60 ? m % 60 + ' min' : '');
  }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  /* ================= the list of playlists ================= */
  function rows(ids) {
    return ids.map(function (id, i) {
      var v = DATA.v[id];
      return '<li class="lec"><button type="button" class="lec-b" data-v="' + esc(id) + '" aria-expanded="false"><span class="ws-no">' + ('0' + (i + 1)).slice(-2) + '</span>' +
        '<span class="lec-t">' + esc(v[0]) + '</span><span class="lec-l">' + esc(v[1]) + '</span></button></li>';
    }).join('');
  }
  // very long playlists are split by lecture length
  function body(l) {
    var parts = [['Lectures', []], ['One-minute lectures', []], ['Shorts', []]];
    l.v.forEach(function (id) { var s = secs(DATA.v[id][1]); parts[s > 100 ? 0 : s > 70 ? 2 : 1][1].push(id); });
    parts = parts.filter(function (p) { return p[1].length; });
    if (l.v.length < 30 || parts.length < 2) return '<ol class="lec-list">' + rows(l.v) + '</ol>';
    return parts.map(function (p) { return '<h4 class="lec-h">' + p[0] + '</h4><ol class="lec-list">' + rows(p[1]) + '</ol>'; }).join('');
  }
  function draw() {
    $('lists').innerHTML = DATA.g.map(function (g) {
      return '<section class="track"><h2>' + esc(g.t) + '</h2>' + g.l.map(function (l) {
        LISTS[l.id] = l;
        return '<details class="module" data-list="' + esc(l.id) + '"><summary class="module-head"><h3>' + esc(l.t) + '</h3>' +
          '<span class="module-count">' + l.v.length + ' lectures · ' + span(l.v) + '<span class="best"></span></span><span class="module-chev" aria-hidden="true"></span></summary>' +
          '<div class="lec-body"><p class="lec-d">' + esc(l.d) + '</p>' + body(l) +
          '<div class="lec-quiz"><div><strong>Quiz</strong><span>' + l.n + ' questions</span></div><button type="button" class="btn btn-solid" data-quiz="' + esc(l.id) + '" aria-label="Start quiz: ' + esc(l.t) + '">Start quiz</button></div>' +
          '<p class="lec-soon">Practice sheet <span>Coming soon</span></p></div></details>';
      }).join('') + '</section>';
    }).join('');
    $('lec-total').textContent = Object.keys(DATA.v).length;
  }
  function bestKey() { return 'bs-quiz-best' + (user ? ':' + user.uid : ''); }
  function paintBest() {
    var best = lsGet(bestKey(), {});
    [].forEach.call(document.querySelectorAll('[data-list]'), function (d) {
      var b = best[d.getAttribute('data-list')];
      d.querySelector('.best').textContent = b ? ' · Best quiz score ' + b[0] + '/' + b[1] : '';
    });
  }
  function search() {
    var words = $('q').value.toLowerCase().split(/\s+/).filter(Boolean), any = false;
    [].forEach.call(document.querySelectorAll('.track'), function (t) {
      var shown = false;
      [].forEach.call(t.querySelectorAll('details'), function (d) {
        var name = d.querySelector('h3').textContent.toLowerCase(), hits = 0;
        [].forEach.call(d.querySelectorAll('.lec'), function (li) {
          var txt = name + ' ' + li.querySelector('.lec-t').textContent.toLowerCase();
          var ok = words.every(function (w) { return txt.indexOf(w) !== -1; });
          li.hidden = !ok; if (ok) hits++;
        });
        [].forEach.call(d.querySelectorAll('.lec-h'), function (h) { h.hidden = !h.nextElementSibling.querySelector('.lec:not([hidden])'); });
        d.hidden = !hits;
        if (words.length) d.open = !!hits; else if (d.getAttribute('data-found')) d.open = false;
        if (words.length) d.setAttribute('data-found', '1'); else d.removeAttribute('data-found');
        shown = shown || !!hits;
      });
      t.hidden = !shown; any = any || shown;
    });
    $('empty').hidden = any;
  }
  function play(btn) {
    var li = btn.parentNode, open = btn.getAttribute('aria-expanded') === 'true';
    [].forEach.call(document.querySelectorAll('.lec-b[aria-expanded="true"]'), function (b) { b.setAttribute('aria-expanded', 'false'); b.parentNode.querySelector('.frame').remove(); });
    if (open) return;
    var id = btn.getAttribute('data-v'), f = document.createElement('div');
    f.className = 'frame';
    f.innerHTML = '<iframe src="https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id) + '?autoplay=1&rel=0" title="' + esc(DATA.v[id][0]) + '" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>';
    li.appendChild(f);
    btn.setAttribute('aria-expanded', 'true');
  }

  /* ================= quiz ================= */
  var box = $('quiz');
  function openQuiz(id) {
    var on = document.querySelector('.lec-b[aria-expanded="true"]');
    if (on) play(on);                                  // stop the video before the quiz
    quiz = { list: LISTS[id], step: -1 };
    intro();
    box.showModal();
  }
  function frameQuiz(inner, pct) {
    box.innerHTML = '<div class="qz-top"><strong id="quiz-title">' + esc(quiz.list.t) + '</strong><button type="button" class="txt" data-q="close">Close</button></div>' +
      '<div class="qz-bar" style="--pct:' + (pct || 0) + '%"></div><div class="qz-in">' + inner + '</div>';
  }
  function intro() {
    var need = CFG && !user && !authFailed;
    frameQuiz('<img class="qz-ember" src="assets/ember.svg" width="96" height="96" alt=""><h2>' + quiz.list.n + ' questions</h2>' +
      '<p class="qz-p">' + (authFailed || !CFG ? 'Sign-in is unavailable right now. You can still take the quiz, but your teacher won’t get the result.'
        : 'Your teacher gets your name, email, score and the questions you missed.') + '</p>' +
      (need ? '<button type="button" class="btn btn-solid qz-go" data-q="signin"' + (fb ? '' : ' disabled') + '>' + (fb ? 'Sign in with Google to start' : 'Loading…') + '</button>'
        : '<button type="button" class="btn btn-solid qz-go" data-q="start">Start</button>') + '<p class="board-err" id="qz-err" role="alert"></p>');
  }
  function start() {
    var pool = [], groups = quiz.list.q.map(function (k) { return shuffle(QUIZ[k].map(function (x, i) { return { id: k + (i + 1), x: x }; })); });
    // take turns between topics so a mixed quiz covers all of them
    for (var i = 0; pool.length < quiz.list.n && i < 40; i++) groups.forEach(function (g) { if (g[i] && pool.length < quiz.list.n) pool.push(g[i]); });
    quiz.items = shuffle(pool); quiz.step = 0; quiz.answers = [];
    var a = new Uint8Array(12); crypto.getRandomValues(a);
    quiz.id = [].map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    ask();
  }
  function ask() {
    var it = quiz.items[quiz.step], n = quiz.items.length;
    quiz.opts = shuffle([1, 2, 3, 4]);
    frameQuiz('<p class="qz-n">Question ' + (quiz.step + 1) + ' of ' + n + '</p><h2 class="qz-q" id="qz-q" tabindex="-1">' + esc(it.x[0]) + '</h2><div class="qz-opts" role="group" aria-labelledby="qz-q">' +
      quiz.opts.map(function (o, i) { return '<button type="button" class="qz-o" data-o="' + o + '"><i aria-hidden="true">' + 'ABCD'[i] + '</i><span>' + esc(it.x[o]) + '</span></button>'; }).join('') +
      '</div><div class="qz-why" role="status"></div>', 100 * quiz.step / n);
    box.scrollTop = 0;
    $('qz-q').focus();
  }
  function answer(btn) {
    if (quiz.answers.length > quiz.step) return;
    var it = quiz.items[quiz.step], o = +btn.getAttribute('data-o'), ok = o === 1, last = quiz.step === quiz.items.length - 1;
    quiz.answers.push({ id: it.id, ok: ok, q: it.x[0], a: it.x[o] });
    [].forEach.call(box.querySelectorAll('.qz-o'), function (b) {
      var right = b.getAttribute('data-o') === '1';
      b.setAttribute('aria-disabled', 'true');
      b.classList.add(right ? 'right' : b === btn ? 'wrong' : 'rest');
      if (right || b === btn) b.querySelector('i').textContent = right ? '✓' : '✕';
    });
    box.querySelector('.qz-why').innerHTML = '<p><strong>' + (ok ? 'Correct.' : 'Not quite. The answer is “' + esc(it.x[1]) + '”.') + '</strong> ' + esc(it.x[5]) + '</p>';
    box.querySelector('.qz-bar').style.setProperty('--pct', 100 * (quiz.step + 1) / quiz.items.length + '%');
    var next = document.createElement('button');
    next.type = 'button'; next.className = 'btn btn-solid qz-go'; next.setAttribute('data-q', last ? 'finish' : 'next'); next.textContent = last ? 'See my score' : 'Next question';
    box.querySelector('.qz-in').appendChild(next);
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest' });
  }
  function finish() {
    var n = quiz.items.length, s = quiz.answers.filter(function (a) { return a.ok; }).length, miss = [];
    quiz.answers.forEach(function (a, i) { if (!a.ok) miss.push(quiz.items[i].x); });
    var best = lsGet(bestKey(), {}), b = best[quiz.list.id];
    if (!b || s / n > b[0] / b[1]) { best[quiz.list.id] = [s, n]; lsSet(bestKey(), best); paintBest(); }
    frameQuiz('<img class="qz-ember" src="assets/ember.svg" width="96" height="96" alt=""><p class="qz-score">' + s + '<span>/' + n + '</span></p>' +
      '<h2 id="qz-q" tabindex="-1">' + (s === n ? 'Perfect score!' : s >= n * .7 ? 'Strong work.' : s >= n * .4 ? 'Good start.' : 'Watch the lectures, then try again.') + '</h2>' +
      '<p class="qz-p" id="qz-save" role="status"></p>' +
      (miss.length ? '<h3>To review</h3><ul class="qz-miss">' + miss.map(function (x) { return '<li>' + esc(x[0]) + '<strong>' + esc(x[1]) + '</strong></li>'; }).join('') + '</ul>' : '') +
      '<div class="qz-end"><button type="button" class="btn btn-solid" data-q="start">Try again</button><button type="button" class="btn btn-ghost" data-q="close">Back to lectures</button></div>', 100);
    box.scrollTop = 0;
    $('qz-q').focus();
    if (!user) return;
    var wait = lsGet('bs-quiz-wait', []);
    wait.push({ uid: user.uid, id: quiz.id, quiz: quiz.list.t, answers: quiz.answers });
    lsSet('bs-quiz-wait', wait.slice(-40));
    saveNote('Saving…');
    flush();
  }
  function saveNote(t) { if ($('qz-save')) $('qz-save').textContent = t; }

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
    $('auth').innerHTML = user ? '<button type="button" class="txt" id="signout">Sign out</button>' : '';
  }
  function signIn() {
    if (!fb) return;
    var p = new fb.a.GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    fb.a.signInWithPopup(fb.auth, p).catch(function (err) {
      var c = (err && err.code) || '';
      if (c === 'auth/popup-blocked' || c === 'auth/operation-not-supported-in-this-environment') fb.a.signInWithRedirect(fb.auth, p);
      else if (c !== 'auth/popup-closed-by-user' && c !== 'auth/cancelled-popup-request' && $('qz-err')) $('qz-err').textContent = 'Sign-in did not complete. Please try again.';
    });
  }
  function onUser(u) {
    var changed = (user && user.uid) !== (u && u.uid);
    user = u;
    renderAuth(); paintBest();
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
    else if (t.classList.contains('qz-o')) answer(t);
    else if (t.id === 'signout') fb.a.signOut(fb.auth);
    else if (t.hasAttribute('data-q')) {
      var q = t.getAttribute('data-q');
      if (q === 'close') box.close();
      else if (q === 'signin') signIn();
      else if (q === 'start') start();
      else if (q === 'next') { quiz.step++; ask(); }
      else if (q === 'finish') finish();
    }
  });
  box.addEventListener('close', function () { box.innerHTML = ''; quiz = null; });
  $('q').addEventListener('input', search);

  draw(); paintBest();
  if (CFG) Promise.all([import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js')]).then(function (m) {
    fb = { a: m[1], auth: m[1].getAuth(m[0].initializeApp(CFG)) };
    fb.a.onAuthStateChanged(fb.auth, onUser);
  }).catch(function () { authFailed = true; if (box.open && quiz && quiz.step === -1) intro(); });
})();
