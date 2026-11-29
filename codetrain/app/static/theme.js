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
    apply();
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
      e.viewTransition.types.add(transitionType(swap, act, entry ? entry.type : "navigate"));
      // the footer turns about the head of the paper with the sheet it closes, as one sheet
      var main = !swap && document.querySelector("main.page-sheet"), foot = main && document.querySelector(".ft-sheet");
      if (foot) document.documentElement.style.setProperty("--vt-foot-o",
        (main.getBoundingClientRect().top - foot.getBoundingClientRect().top).toFixed(1) + "px");
    } catch (err) { /* the plain landing */ }
  }
  if (window.addEventListener) {
    window.addEventListener("pageswap", function (e) { nameTransition(e, true); });
    window.addEventListener("pagereveal", function (e) { nameTransition(e, false); });
  }
  apply();
  stampVisitor();
  stampPaper();
  // Follow the OS while in "system".
  if (mql && mql.addEventListener) mql.addEventListener("change", function () { if (mode() === "system") apply(); });
  window.ctTheme = {
    mode: mode, set: set, cycle: cycle, apply: apply,
    palette: palette, setPalette: setPalette, palettes: PALETTES.slice(),
    visitor: { isReturning: isReturning, mark: markReturning },
    paperState: paperState, transitionType: transitionType,
  };
})();
