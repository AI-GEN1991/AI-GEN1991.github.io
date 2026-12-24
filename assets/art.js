/* 10-Minute Worksheets | Binary Star | (c) Ashwini Kumar Mathur
   Pixel covers, drawn by code: one 32 x 18 scene per topic. Colours come from the page (--h).
   Also the account menu shared by Lectures and Contact. */
window.ART = (function () {
  'use strict';
  var W = 32, H = 18;
  function grid() { var g = []; for (var i = 0; i < W * H; i++) g.push(0); return g; }
  function put(g, x, y, v) { x = Math.round(x); y = Math.round(y); if (x >= 0 && x < W && y >= 0 && y < H && v > g[y * W + x]) g[y * W + x] = v; }
  function box(g, x, y, w, h, v) { for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) put(g, x + i, y + j, v); }
  function line(g, x0, y0, x1, y1, v) { var n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1); for (var i = 0; i <= n; i++) put(g, x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, v); }
  function disc(g, cx, cy, r, v) { for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r) put(g, x, y, v); }
  function rnd(a, b) { var h = Math.imul(a * 73856093 ^ b * 19349663, 1274126177); return ((h ^ h >>> 13) >>> 0) % 1000 / 1000; }
  function hills(g, sun) {
    disc(g, sun, 5, 2.6, 3);
    for (var x = 0; x < W; x++) {
      var far = 9 + 3 * Math.sin(x / 4.2 + 1), near = 13 + 2.4 * Math.sin(x / 5.5 + 3.4);
      for (var y = 0; y < H; y++) { if (y >= near) g[y * W + x] = 2; else if (y >= far) put(g, x, y, 1); }
    }
  }
  function frame(g, x, y, w, h, n) {
    [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]].forEach(function (c) { line(g, c[0], c[1], c[0] + c[2] * n, c[1], 3); line(g, c[0], c[1], c[0], c[1] + c[3] * n, 3); });
  }
  var SCENES = {
    slope: function (g) {                               // a curve and its tangent
      function f(x) { return 15.5 - (x - 9) * (x - 9) / 30; }
      for (var x = 1; x < 31; x++) { for (var y = Math.ceil(f(x)) + 1; y < 17; y++) if ((x + y) % 2) put(g, x, y, 1); line(g, x, f(x), x + 1, f(x + 1), 2); }
      var m = f(20) - f(19); line(g, 6, f(19.5) - 13.5 * m, 30, f(19.5) + 10.5 * m, 3); box(g, 18, f(19.5) - 2, 4, 4, 3);
    },
    matrix: function (g) {                              // matrix times vector
      for (var j = 0; j < 5; j++) { for (var i = 0; i < 5; i++) box(g, 2 + i * 3, 2 + j * 3, 2, 2, 1 + Math.floor(rnd(i + 3, j + 7) * 3)); box(g, 20, 2 + j * 3, 2, 2, 1 + j % 3); box(g, 27, 2 + j * 3, 2, 2, 3); }
      box(g, 24, 7, 2, 1, 2); box(g, 24, 9, 2, 1, 2);
    },
    area: function (g) {                                // bars under a curve
      function f(x) { return 8.5 - 5 * Math.sin(x / 5) - x / 16; }
      for (var x = 1; x < 31; x++) { if (x % 4) for (var y = Math.round(f(x - x % 4 + 2)); y < 17; y++) put(g, x, y, x % 8 < 4 ? 2 : 1); line(g, x, f(x) - 1, x + 1, f(x + 1) - 1, 3); }
    },
    bowl: function (g) {                                // contour lines and a way down
      for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) { var d = Math.sqrt(Math.pow((x - 18) / 1.9, 2) + Math.pow(y - 9.5, 2)); if (Math.floor(d) % 2 === 0) put(g, x, y, d < 4.5 ? 2 : 1); }
      [[2, 1, 7, 7], [7, 7, 12, 6], [12, 6, 15, 10], [15, 10, 18, 9]].forEach(function (p) { line(g, p[0], p[1], p[2], p[3], 3); }); box(g, 17, 8, 3, 3, 3);
    },
    groups: function (g) {                              // two groups and the line between them
      for (var i = 0; i < 13; i++) { box(g, 2 + rnd(i, 1) * 11, 2 + rnd(i, 2) * 8, 2, 2, 3); box(g, 17 + rnd(i, 5) * 12, 8 + rnd(i, 6) * 7, 2, 2, 1); }
      line(g, 9, 17, 23, 0, 2); line(g, 10, 17, 24, 0, 2);
    },
    tree: function (g) {                                // a decision tree
      [[16, 3, 8, 9], [16, 3, 24, 9], [8, 9, 4, 15], [8, 9, 12, 15], [24, 9, 20, 15], [24, 9, 28, 15]].forEach(function (p, i) { line(g, p[0], p[1], p[2], p[3], i === 1 || i === 4 ? 3 : 1); });
      [[16, 3, 3], [8, 9, 2], [24, 9, 3], [4, 15, 1], [12, 15, 2], [20, 15, 3], [28, 15, 1]].forEach(function (n) { for (var j = -1; j < 2; j++) for (var i = -1; i < 2; i++) { g[(n[1] + j) * W + n[0] + i] = n[2]; } });
    },
    net: function (g) {                                 // a small neural network
      var L = [[4, [4, 9, 14]], [12, [2, 7, 11, 16]], [20, [2, 7, 11, 16]], [28, [6, 12]]];
      for (var k = 0; k < 3; k++) L[k][1].forEach(function (a, i) { L[k + 1][1].forEach(function (b, j) { if ((i + j + k) % 2 === 0) line(g, L[k][0], a, L[k + 1][0], b, 1); }); });
      line(g, 4, 9, 12, 7, 2); line(g, 12, 7, 20, 11, 2); line(g, 20, 11, 28, 6, 2);
      L.forEach(function (l, k) { l[1].forEach(function (y, i) { box(g, l[0] - 1, y - 1, 3, 3, (k + i) % 2 ? 3 : 2); }); });
    },
    kernel: function (g) {                              // a 3 x 3 filter sliding over an image
      for (var j = 0; j < 5; j++) for (var i = 0; i < 6; i++) box(g, 1 + i * 3, 2 + j * 3, 2, 2, i > 1 && i < 5 && j > 0 && j < 4 ? 3 : 1);
      box(g, 20, 8, 2, 2, 2); for (j = 0; j < 3; j++) for (i = 0; i < 3; i++) box(g, 23 + i * 3, 5 + j * 3, 2, 2, i === 1 && j === 1 ? 3 : 2);
    },
    attention: function (g) {                           // who looks at whom
      for (var j = 0; j < 6; j++) for (var i = 0; i < 10; i++) { var d = Math.abs(i * .6 - j) + rnd(i, j + 2) * 1.6; box(g, 1 + i * 3, j * 3, 2, 2, d < 1 ? 3 : d < 2.2 ? 2 : 1); }
    },
    patches: function (g) { hills(g, 23); for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) if (x % 8 === 7 || y % 6 === 5) g[y * W + x] = 0; },
    camera: function (g) { hills(g, 16); frame(g, 9, 1, 14, 9, 3); },
    few: function (g) {                                 // three examples, one new thing
      box(g, 2, 3, 5, 5, 2); disc(g, 13, 5.5, 2.7, 2); for (var i = 0; i < 5; i++) line(g, 21.5 - i / 2, 3 + i, 21.5 + i / 2, 3 + i, 2);
      box(g, 2, 12, 21, 1, 1); box(g, 2, 14, 13, 1, 1); disc(g, 27, 13, 3.6, 3);
    },
    maze: function (g) {                                // a maze and its way out
      var way = {}, x = 14, y = 7; function up(i, j) { return j > 0 && (i === 0 || rnd(i + 5, j + 11) > .5); }
      for (var j = 0; j < H; j++) for (var i = 0; i < W; i++) g[j * W + i] = 1;
      function cut(a, b, v) { g[b * W + a] = v; }
      for (j = 0; j < 8; j++) for (i = 0; i < 15; i++) { cut(1 + i * 2, 1 + j * 2, 0); if (up(i, j)) cut(1 + i * 2, j * 2, 0); else if (i) cut(i * 2, 1 + j * 2, 0); }
      while (x || y) { cut(1 + x * 2, 1 + y * 2, 3); if (up(x, y)) { cut(1 + x * 2, y * 2, 3); y--; } else { cut(x * 2, 1 + y * 2, 3); x--; } } cut(1, 1, 3);
    },
    steps: function (g) {                               // steps up to a flag
      for (var i = 0; i < 7; i++) box(g, 1 + i * 4, 15 - i * 1.6, 4, 18, i % 2 ? 2 : 1);
      box(g, 27, 0, 1, 6, 3); box(g, 22, 0, 5, 3, 3);
    },
    film: function (g) {                                // frames of a video
      box(g, 0, 1, 32, 1, 1); box(g, 0, 16, 32, 1, 1);
      for (var i = 0; i < 3; i++) { box(g, 1 + i * 10.4, 4, 9, 10, 1); disc(g, 3.4 + i * 12.4, 11 - i * 2.4, 1.7, 3); }
      for (i = 0; i < 8; i++) { box(g, 1 + i * 4, 1, 2, 1, 2); box(g, 1 + i * 4, 16, 2, 1, 2); }
    },
    corners: function (g) {                             // edges with their corners found
      line(g, 5, 14, 13, 3, 2); line(g, 13, 3, 27, 6, 2); line(g, 27, 6, 21, 15, 2); line(g, 21, 15, 5, 14, 2);
      for (var x = 0; x < W; x += 3) for (var y = 0; y < H; y += 3) put(g, x, y, 1);
      [[5, 14], [13, 3], [27, 6], [21, 15]].forEach(function (p) { box(g, p[0] - 1, p[1] - 1, 3, 3, 3); });
    }
  };
  var BY_LIST = { 'PLQ_GvwNATRaU': 'slope', 'PLH-CGObEYhcs': 'matrix', 'PLPpnzQovsDog': 'area', 'PLH_93i--Uu8M': 'bowl', 'PLew5mI0o9YHk': 'groups', 'PLcWm1Avph5Vk': 'tree', 'PLf-KRZOW1Qt8': 'net',
    'PLQWJgJfDyvOQ': 'kernel', 'PLNWAmjo2I11E': 'attention', 'PLA-NKioRayXM': 'patches', 'PLSUJwK-JikuM': 'camera', 'PLXEJv4QmIbBk': 'few', 'PLLnVDKlPcbP4': 'maze', 'PLC5wtwBeBywo': 'steps' };
  var made = {};
  function svg(name) {
    if (made[name]) return made[name];
    var g = grid(), d = ['', '', '', ''];
    (SCENES[name] || SCENES.groups)(g);
    for (var y = 0; y < H; y++) for (var x = 0; x < W;) { var v = g[y * W + x], n = 1; while (x + n < W && g[y * W + x + n] === v) n++; if (v) d[v] += 'M' + x + ' ' + y + 'h' + n + 'v1h-' + n + 'z'; x += n; }
    return made[name] = '<svg viewBox="0 0 32 18" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges" aria-hidden="true"><path class="a1" d="' + d[1] + '"/><path class="a2" d="' + d[2] + '"/><path class="a3" d="' + d[3] + '"/></svg>';
  }
  function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function face(u, cls) {
    var n = u.displayName || u.email || '?';
    return /^https:\/\/[^"'<>\s]+$/.test(u.photoURL || '') ? '<img class="' + cls + '" src="' + esc(u.photoURL) + '" alt="" referrerpolicy="no-referrer">' : '<span class="' + cls + ' initial" aria-hidden="true">' + esc(n.charAt(0).toUpperCase()) + '</span>';
  }
  // the account menu closes on a click outside it or on Escape
  function shut(e) { var d = document.querySelector('.acct[open]'); if (d && (e.type === 'keydown' ? e.key === 'Escape' : !d.contains(e.target))) { d.open = false; if (e.type === 'keydown') d.firstChild.focus(); } }
  document.addEventListener('click', shut); document.addEventListener('keydown', shut);
  return {
    account: function (u, teacher) {
      return '<details class="acct"><summary class="me" aria-label="Your account">' + face(u, 'av') + '</summary><div class="menu"><div class="menu-who">' + face(u, 'av av-lg') + '<div><strong>' + esc(u.displayName || 'Signed in') + '</strong><span>' + esc(u.email || '') + '</span></div></div>' +
        (teacher ? '<a class="menu-out" href="admin.html">Class dashboard</a>' : '') + '<button type="button" class="menu-out" id="signout">Sign out</button></div></details>';
    },
    cover: function (name, hue) { return '<span class="cover" data-hue="' + hue + '">' + svg(name) + '</span>'; },
    ofList: function (id) { return BY_LIST[id] || 'groups'; },
    fill: function () { [].forEach.call(document.querySelectorAll('.cover[data-art]'), function (c) { c.innerHTML = svg(c.getAttribute('data-art')); }); }
  };
})();
