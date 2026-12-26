/* CodeTrain - the first-paint script. Loaded synchronously in <head> of every page, so <html>
   carries its theme and its paper BEFORE first paint (no flash). CSP-safe: a same-origin script
   (script-src 'self'), no inline code.

   It stamps four attributes, all read by web/sheet.css:
   - data-theme, the RESOLVED mode ("light" or "dark", never "system");
   - data-mode-choice, the RAW choice ("system" | "light" | "dark"), from which sheet.css shows the
     theme control's drawn icon before any deferred script runs, so no icon pops in after load;
   - data-palette, the paper ("linen", "graphite", ...). No attribute means Blueprint, the default,
     so a visitor who never chose anything gets exactly the site as designed;
   - data-visitor="returning" once an account has been used in this browser, so every page can
     offer Dashboard instead of Start free before it paints, with no network call.

   `ct:returning` IS DECLARED HERE AND NOWHERE ELSE. It moved from auth.js (2026-11-18) because the
   public pages need it before first paint and never load auth.js; auth.js borrows it from here, so
   the dashboard's sign-up-or-sign-in choice and the rail read one answer.
   test_onboarding_entry.py refuses a second spelling anywhere under web/.

   One storage key each, for the whole site, so a choice made on the home page holds in the
   dashboard and on the lesson screen. web/theme-toggle.js is the one control that changes them. */
(function () {
  var KEY = "ct-app-theme"; // "system" | "light" | "dark"
  var PALETTE_KEY = "ct-app-palette";
  // The papers this site ships. A stored value that is no longer one of them (a paper retired, a
  // hand-edited key) falls back to the default rather than leaving the sheet without its colours.
  var PALETTES = ["blueprint", "linen", "graphite"];
  var DEFAULT_PALETTE = "blueprint";
  // "An account has been used in this browser": written the first time a dashboard page is reached
  // signed in. Storage blocked reads as "not returning", the safe direction: a stranger is the
  // common case on a fresh profile, and a returning learner offered Start free clicks once more.
  var RETURNING_KEY = "ct:returning";
  var mql = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  // What "no stored choice yet" means, per page. The signed-in app follows the OS, which is the
  // respectful default for something you sit inside for an hour. The public pages opt out with
  // <html data-theme-default="dark"> because dark is the brand and a visitor arriving on a light
  // OS should still see the site as designed until they ask for otherwise. Once anyone picks a
  // mode the stored value wins everywhere and this stops mattering.
  function fallbackMode() {
    try {
      return document.documentElement.getAttribute("data-theme-default") || "system";
    } catch (e) { return "system"; }
  }
  function mode() {
    try { return localStorage.getItem(KEY) || fallbackMode(); } catch (e) { return fallbackMode(); }
  }
  function palette() {
    var p = null;
    try { p = localStorage.getItem(PALETTE_KEY); } catch (e) { /* blocked storage: the default */ }
    return PALETTES.indexOf(p) >= 0 ? p : DEFAULT_PALETTE;
  }
  function isReturning() {
    try { return localStorage.getItem(RETURNING_KEY) === "1"; } catch (e) { return false; }
  }
  function stampVisitor() {
    try {
      if (isReturning()) document.documentElement.setAttribute("data-visitor", "returning");
    } catch (e) {}
  }
  function markReturning() {
    try { localStorage.setItem(RETURNING_KEY, "1"); } catch (e) { /* private mode: offer Sign up again */ }
    stampVisitor();
  }
  function resolve(m) { return m === "system" ? (mql && mql.matches ? "dark" : "light") : m; }
  function apply() {
    var next = resolve(mode());
    var paper = palette();
    try {
      var root = document.documentElement;
      root.setAttribute("data-theme", next);
      // the RAW choice (system | light | dark), beside the resolved one: sheet.css shows the
      // theme control's matching drawn icon from it before any deferred script runs, so no icon
      // pops in after load (round 5, the docs' loading pass)
      root.setAttribute("data-mode-choice", mode());
      if (paper === DEFAULT_PALETTE) root.removeAttribute("data-palette");
      else root.setAttribute("data-palette", paper);
    } catch (e) {}
    // Anything that has to repaint itself for the new theme or paper listens for this. CSS handles
    // itself; canvas does not: rain.js reads its colour ramp from the paper's tokens here.
    // Guarded: this runs from <head> before first paint, so on the very first call the document
    // may have no body yet and dispatching would throw on some engines.
    try {
      if (document.body) {
        document.dispatchEvent(new CustomEvent("ct:theme", { detail: { theme: next, palette: paper } }));
      }
    } catch (e) { /* CustomEvent unsupported: the ramp just stays as loaded */ }
  }
  function set(m) {
    try { localStorage.setItem(KEY, m); } catch (e) {}
    apply();
  }
  function setPalette(p) {
    if (PALETTES.indexOf(p) < 0) return;
    try {
      if (p === DEFAULT_PALETTE) localStorage.removeItem(PALETTE_KEY);
      else localStorage.setItem(PALETTE_KEY, p);
    } catch (e) {}
    layNewPaper();
  }
  function cycle() {
    var order = ["system", "light", "dark"];
    set(order[(order.indexOf(mode()) + 1) % order.length]);
  }
  // THE PAPER (round 10). Two things the sheet must know before it paints, both kept per TAB in
  // sessionStorage, which a new tab starts empty:
  // - data-pile: how many sheets lie on the table. Every page opened in this tab is laid on the ones
  //   before it (sheet.css draws up to three under it); a reload keeps the count, Back takes one off.
  // - data-unroll: the sheet arrives rolled up and unrolls (home.css, web/unroll.js) on a page that
  //   asks for it (<html data-unroll-page>), once per tab, never for a reader who asked for less
  //   motion, never on a link to a place in the page (#), a reload or Back. A tab opened in the
  //   background also gets data-unroll-wait, so the roll waits until somebody looks. ?unroll forces
  //   a run, for review. Blocked storage means no pile and no unroll: the page as it always was.
  var PILE_KEY = "ct:pile", UNROLLED_KEY = "ct:unrolled", MAX_PILE = 4;
  function paperState(env) {
    var n = env.pile || 0, nav = env.navType || "navigate", out = { pile: 1, unroll: false, wait: false };
    if (nav === "reload") out.pile = Math.max(1, n);
    else if (nav === "back_forward") out.pile = Math.max(1, n - 1);
    else out.pile = Math.min(MAX_PILE, n + 1);
    var fresh = !env.unrolled && !env.hash && nav !== "reload" && nav !== "back_forward";
    out.unroll = !!(env.page && !env.reduced && (fresh || env.force));
    out.wait = out.unroll && !!env.hidden;
    return out;
  }
  function stampPaper() {
    try {
      var root = document.documentElement, ss = window.sessionStorage;
      var entry = performance.getEntriesByType ? performance.getEntriesByType("navigation")[0] : null;
      var st = paperState({
        navType: entry ? entry.type : "navigate",
        pile: parseInt(ss.getItem(PILE_KEY) || "0", 10) || 0,
        unrolled: ss.getItem(UNROLLED_KEY) === "1",
        page: root.hasAttribute("data-unroll-page"),
        reduced: !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches),
        hash: !!location.hash,
        force: /[?&]unroll(=|&|$)/.test(location.search),
        hidden: document.visibilityState === "hidden"
      });
      ss.setItem(PILE_KEY, String(st.pile));
      if (st.pile > 1) root.setAttribute("data-pile", String(st.pile));
      if (st.unroll) {
        ss.setItem(UNROLLED_KEY, "1");
        root.setAttribute("data-unroll", "");
        // the whole load's mark, never taken off: what waits for the paper (the headline's typing)
        // keeps its timing after web/unroll.js lifts data-unroll at the end
        root.setAttribute("data-unroll-load", "");
        if (st.wait) root.setAttribute("data-unroll-wait", "");
      }
    } catch (e) { /* storage blocked: no pile, no unroll */ }
  }
  // THE PILE IN MOTION (round 10): a page change names its direction as a view transition type, for
  // sheet.css. Arriving by Back or Forward lifts the top sheet off the pile ("lift"), as the pile's
  // count above takes one off; any other arrival lays a new sheet on it ("lay"). The page being left
  // is told too ("leave-lift"), so a sheet lifted off is captured without its pile, which stays.
  function transitionType(swap, act, navType) {
    var lift = act ? act.navigationType === "traverse" : navType === "back_forward";
    return swap ? (lift ? "leave-lift" : "leave-lay") : (lift ? "lift" : "lay");
  }
  function nameTransition(e, swap) {
    try {
      if (!e || !e.viewTransition || !e.viewTransition.types) return;
      var entry = performance.getEntriesByType ? performance.getEntriesByType("navigation")[0] : null;
      var act = swap ? e.activation : (window.navigation && window.navigation.activation);
      var type = transitionType(swap, act, entry ? entry.type : "navigate");
      e.viewTransition.types.add(type);
      // the footer turns about the head of the paper with the sheet it closes, as one sheet
      var main = !swap && document.querySelector("main.page-sheet"), foot = main && document.querySelector(".ft-sheet");
      if (foot) document.documentElement.style.setProperty("--vt-foot-o",
        (main.getBoundingClientRect().top - foot.getBoundingClientRect().top).toFixed(1) + "px");
      if (main) turnPage(e.viewTransition, type === "lift", main, foot);
    } catch (err) { /* the plain landing */ }
  }
  // THE PAGE TURNS (round 10, the founder's pick, "turned, like pages"). A page change is the
  // site's own corner fold (web/peel.js) run across the whole sheet. A link: the new page is laid
  // down the way a pulled corner comes back, its back sweeping in from the right over the page you
  // were on, then the fold running to the top left corner and laying it flat, its front unfolding
  // behind the fold, with a last small flutter as the corner arrives. Back: the top page is peeled
  // from that corner and turned off the pile, showing the page under it from the left. The corner
  // is pulled toward a point chosen afresh each time, so the fold crosses at its own slant. The
  // page's own picture is clipped along the fold (--vt-clip-sheet, --vt-clip-foot, sheet.css); the
  // back of the paper is a fixed layer of its own (.vt-flap, named sheet-back) drawn as the peel
  // draws a flap. The clock is the transition's own (the flap's hold animation), so it keeps time
  // with the pile settling under it. Anything missing, and the transition stays the side toss.
  function half(pts, n, m) {
    var out = [], side = function (q) { return n.x * (q.x - m.x) + n.y * (q.y - m.y); };
    for (var i = 0; i < pts.length; i++) {
      var a = pts[i], b = pts[(i + 1) % pts.length], sa = side(a), sb = side(b);
      if (sa >= 0) out.push(a);
      if ((sa >= 0) !== (sb >= 0)) { var t = sa / (sa - sb); out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); }
    }
    return out;
  }
  function box(x0, y0, x1, y1) { return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]; }
  // the fold that brings corner c to point p: what keeps its place (with margins for its shadow),
  // what is folded over, and the mirror about the fold
  function turnFold(c, p, sheet, wide) {
    var n = { x: p.x - c.x, y: p.y - c.y }, m = { x: (c.x + p.x) / 2, y: (c.y + p.y) / 2 };
    var len = Math.hypot(n.x, n.y) || 1, ux = -n.y / len, uy = n.x / len;
    return { keep: half(wide, n, m), gone: half(sheet, { x: -n.x, y: -n.y }, m), c2: ux * ux - uy * uy, s2: 2 * ux * uy, m: m };
  }
  function turnClip(pts, ox, oy) {
    return pts.length < 3 ? "polygon(0 0,0 0,0 0)" :
      "polygon(" + pts.map(function (q) { return (q.x - ox).toFixed(1) + "px " + (q.y - oy).toFixed(1) + "px"; }).join(",") + ")";
  }
  function turnPage(vt, lift, main, foot) {
    if (!window.requestAnimationFrame || !document.body || !vt.ready || !vt.finished) return;
    var root = document.documentElement, mr = main.getBoundingClientRect(), fr = foot ? foot.getBoundingClientRect() : null;
    var vw = window.innerWidth, x0 = mr.left, x1 = mr.right, y0 = Math.max(0, mr.top), y1 = window.innerHeight + 40;
    if (x1 - x0 < 120 || y1 - y0 < 120) return;
    var C = { x: x0, y: y0 }, a = 0.05 + Math.random() * 0.33, dir = { x: Math.cos(a), y: Math.sin(a) };
    var reach = 2 * ((x1 - x0) * dir.x + (y1 - y0) * dir.y) + 80;   // far enough that the fold starts off the sheet
    var T = 0.82 + Math.random() * 0.13, bounce = 14 + Math.random() * 18;
    var sheet = box(x0, y0, x1, y1), wide = box(x0 - 80, y0 - 60, x1 + 80, y1 + 80);
    var flap = document.createElement("div"), back = document.createElement("i");
    flap.className = "vt-flap"; flap.setAttribute("aria-hidden", "true"); flap.appendChild(back);
    document.body.appendChild(flap);
    root.style.setProperty("--vt-dur", T.toFixed(3) + "s");
    // what the back shows of the sheet's drawing, as the site draws it at this width
    var edgeTop = mr.top >= 0, framed = vw >= 1245, gridded = vw >= 1000;
    var line = "linear-gradient(var(--ln),var(--ln))", thin = "linear-gradient(color-mix(in srgb,var(--ln) 30%,transparent),color-mix(in srgb,var(--ln) 30%,transparent))";
    var backBg = "color-mix(in srgb,var(--sheet) 86%,var(--bg))";
    function paint(f, d) {
      if (f.gone.length < 3) { back.style.display = "none"; return; }
      var xs = f.gone.map(function (q) { return q.x; }), ys = f.gone.map(function (q) { return q.y; });
      var bx = Math.min.apply(null, xs), by = Math.min.apply(null, ys), sx = mr.left - bx, sy = mr.top - by, R = d / 2;
      back.style.display = "block";
      back.style.left = bx + "px"; back.style.top = by + "px";
      back.style.width = (Math.max.apply(null, xs) - bx) + "px"; back.style.height = (Math.max.apply(null, ys) - by) + "px";
      back.style.clipPath = turnClip(f.gone, bx, by);
      back.style.backgroundImage = ["radial-gradient(circle at " + (C.x - bx).toFixed(1) + "px " + (C.y - by).toFixed(1) + "px,color-mix(in srgb,var(--shade) 16%,transparent) 0,transparent " +
        (R * 0.55).toFixed(1) + "px,color-mix(in srgb,var(--light) 20%,transparent) " + R.toFixed(1) + "px)",
        edgeTop ? line : "none", framed ? line : "none", framed && edgeTop ? thin : "none", framed ? thin : "none", "var(--tooth)",
        gridded ? "linear-gradient(90deg,transparent 0," + backBg + " 19%," + backBg + " 81%,transparent 100%)" : "none",
        gridded ? "linear-gradient(90deg,var(--grid-major) 1px,transparent 1px),linear-gradient(var(--grid-major) 1px,transparent 1px)," +
          "linear-gradient(90deg,var(--grid-minor) 1px,transparent 1px),linear-gradient(var(--grid-minor) 1px,transparent 1px)" : "none,none,none,none"].join(",");
      var gp = (sx + 19) + "px " + (sy + 19) + "px";
      back.style.backgroundPosition = ["0 0", "0 " + sy + "px", sx + "px 0", "0 " + (sy + 19) + "px", (sx + 19) + "px 0", sx + "px " + sy + "px", sx + "px " + sy + "px",
        (sx + 2) + "px 0", gp, gp, gp, gp].join(",");
      back.style.backgroundRepeat = "no-repeat,no-repeat,no-repeat,no-repeat,no-repeat,repeat,repeat,no-repeat,repeat,repeat,repeat,repeat";
      back.style.backgroundSize = "100% 100%,100% 2px,2px 100%,100% 1px,1px 100%,220px 220px,640px 640px," + (x1 - x0 - 4) + "px 100%,120px 120px,120px 120px,24px 24px,24px 24px";
      var e = f.m.x - f.c2 * f.m.x - f.s2 * f.m.y, g = f.m.y - f.s2 * f.m.x + f.c2 * f.m.y;
      back.style.transform = "matrix(" + [f.c2, f.s2, f.s2, -f.c2, f.c2 * bx + f.s2 * by + e - bx, f.s2 * bx - f.c2 * by + g - by].map(function (v) { return v.toFixed(4); }).join(",") + ")";
    }
    function draw(d) {
      if (d < 0.5) {
        back.style.display = "none"; root.style.setProperty("--vt-clip-sheet", "none"); root.style.setProperty("--vt-clip-foot", "none");
        return;
      }
      var f = turnFold(C, { x: C.x + dir.x * d, y: C.y + dir.y * d }, sheet, wide);
      root.style.setProperty("--vt-clip-sheet", turnClip(f.keep, mr.left, mr.top));
      root.style.setProperty("--vt-clip-foot", fr ? turnClip(f.keep, fr.left, fr.top) : "none");
      paint(f, d);
    }
    // how far the corner is pulled at t seconds: laid down, it comes back fast then gently, and
    // flutters once as it arrives; peeled off, it is taken slowly, then faster and faster
    function reachAt(t) {
      if (lift) { var k = Math.min(1, t / T); return reach * (0.18 * k + 0.82 * k * k * k); }
      var T0 = T * 0.84;
      if (t < T0) { var q = 1 - t / T0; return reach * q * q * q; }
      var u = t - T0; return bounce * Math.max(0, Math.sin(u * 22) * Math.exp(-u * 9));
    }
    draw(reachAt(0));
    var clock = null, raf = 0, start = 0;
    function frame(now) {
      if (!clock && document.getAnimations) document.getAnimations().forEach(function (an) {
        if (an.effect && an.effect.pseudoElement === "::view-transition-new(sheet-back)") clock = an;
      });
      var t = clock && clock.currentTime != null ? clock.currentTime / 1000 : (now - start) / 1000;
      draw(reachAt(Math.min(t, T)));
      raf = requestAnimationFrame(frame);
    }
    function done() {
      cancelAnimationFrame(raf);
      if (flap.parentNode) flap.parentNode.removeChild(flap);
      ["--vt-clip-sheet", "--vt-clip-foot", "--vt-dur"].forEach(function (k) { root.style.removeProperty(k); });
    }
    vt.ready.then(function () { start = performance.now(); raf = requestAnimationFrame(frame); }, done);
    vt.finished.then(done, done);
    vt.types.add("turn");
  }
  // A NEW PAPER IS LAID DOWN (2026-12-24). The reader who chooses another paper sees the sheet turn, as a
  // link turns it: the same page, printed on the new paper, unfolds over the old one. A page without a sheet,
  // a sheet that still unrolls, a reader who asked for less motion and an older browser get it at once.
  function layNewPaper() {
    var root = document.documentElement, main = document.querySelector && document.querySelector("main.page-sheet"), foot = main && document.querySelector(".ft-sheet"), vt = null;
    try {
      var calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!main || calm || root.hasAttribute("data-unroll") || !document.startViewTransition || !window.ViewTransition || !("types" in window.ViewTransition.prototype)) return apply();
      vt = document.startViewTransition({ types: ["paper"], update: function () {
        apply();
        try {
          vt.types.add("lay");      // only now: the sheet you had keeps its pile in its picture
          if (foot) root.style.setProperty("--vt-foot-o", (main.getBoundingClientRect().top - foot.getBoundingClientRect().top).toFixed(1) + "px");
          turnPage(vt, false, main, foot);
        } catch (e) { /* the plain landing */ }
      } });
      vt.ready.catch(function () { /* the next choice came first, or the tab went away: the paper is on anyway */ });
    } catch (e) { apply(); }
  }
  if (window.addEventListener) {
    window.addEventListener("pageswap", function (e) { nameTransition(e, true); });
    window.addEventListener("pagereveal", function (e) { nameTransition(e, false); });
  }
  apply();
  stampVisitor();
  stampPaper();
  // PRINT WEARS THE DAY (2026-12-24): a browser drops every background when it prints, so a night
  // page is pale words on white paper. The reader's own choice comes back as the dialog closes.
  if (window.addEventListener) {
    window.addEventListener("beforeprint", function () {
      try { document.documentElement.setAttribute("data-theme", "light"); } catch (e) {}
    });
    window.addEventListener("afterprint", function () { apply(); });
  }
  // Follow the OS while in "system".
  if (mql && mql.addEventListener) mql.addEventListener("change", function () { if (mode() === "system") apply(); });
  window.ctTheme = {
    mode: mode, set: set, cycle: cycle, apply: apply,
    palette: palette, setPalette: setPalette, palettes: PALETTES.slice(),
    visitor: { isReturning: isReturning, mark: markReturning },
    paperState: paperState, transitionType: transitionType, turnFold: turnFold,
  };
})();
