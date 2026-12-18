// THE COMPLETION MOMENT (round 9, founder 2026-11-27): when work passes, a steam engine drawn in
// the site's line crosses the screen and the smoke from its stack forms a short message, holds it
// long enough to read, then lets it drift away. It replaced both confetti showers and the demos'
// stamped slip, so the study page, the CLI's local lesson page and the homepage demos end the same.
//
// ONE FILE ON THREE SURFACES, byte for byte: web/train.js (the study page and the homepage demos),
// engine/app/static/train.js (the CLI's local lesson page; build-agent-bundle.sh refuses a drifted
// copy) and the open skill's app/static/train.js. So it needs nothing from the page but its tokens:
// no stylesheet (styles are set through the CSSOM, which no CSP blocks), no colour of its own (the
// paper's --mint, --ln, --line and --sheet are read when it plays), no font name (--display).
//
// HOW THE SMOKE IS DRAWN, and why (measured 2026-11-27). Hundreds of faint puffs meet 8-bit
// rounding, and a canvas drawn in software FLOORS each blend: on a canvas holding the paper's own
// colour the smoke grew a rim darker than the paper; on a transparent one, pale discs and cyan
// rings. So the canvas is OPAQUE and starts black, the colour that changes nothing under
// `mix-blend-mode: screen`; on a day paper it draws the inverse colours and is shown through
// `invert(1)` and `multiply`, where black becomes white, which changes nothing under multiply.
// Rounding can then only thin the smoke, never mark the page, and the page under the band (a demo,
// a done screen) stays readable through it.
//
// THE TRAIN WRITES WHERE IT IS: a letter's smoke leaves the stack only once the stack has passed
// over it, so the words form behind and above the train, never ahead of it (founder: the smoke
// "should only be fully raised as it comes out of the train"). The drive is a SPEED, not a path:
// the engine cruises in, brakes to a writing speed before the message, rolls under it and pulls
// away; the wheels turn by distance over radius, so they speed up with it. ONE CLOCK, clamped at
// both ends: the first frame's timestamp can come before the moment play read the clock, and one
// negative step once left the crank angle NaN for a whole run (wheels still, rods drawn from 0,0).
// THE VEIL: the band runs over whatever the page shows there (a demo's note card, a done screen's
// buttons), and smoke letters over text are hard to read, so a veil of the page's own paper fades
// in under the band for the moment and out as the message lifts.
// Under reduced motion nothing travels: the engine stands with the message beside it and fades.
// aria-hidden throughout: every surface already says in words that the work passed.

// Writer copy, brief H153 (LaunchDay), placed verbatim. MESSAGES[0] is the founder's own line.
export const MESSAGES = [
  "Nice job! You're right on track!",
  "Full steam ahead!",
  "Right on schedule!",
  "Another station reached!",
  "Clear signals all the way!",
  "You kept it on the rails!",
  "Picking up steam!",
  "Green light. Well done!",
  "Pulling into the station!",
  "Steaming along nicely!",
  "Another stop down!",
  "On the right line!",
  "Signal's green. Onward!",
  "Nicely done!",
  "That one's yours!",
  "Every check passed!",
  "You worked it out!",
  "Well earned!",
  "Great work!",
  "Look at you go!",
  "Sharp work!",
  "You figured it out!",
  "That's how it's done!",
  "Solid work. Keep going!",
];

const SEEN_KEY = "ct:train-seen";

// Any message but the last one shown, so two moments in a row never say the same thing.
export function pickMessage(last = -1, rand = Math.random) {
  let i = Math.floor(rand() * MESSAGES.length) % MESSAGES.length;
  if (i === last) i = (i + 1) % MESSAGES.length;
  return i;
}

// How long the whole message holds once its last letter has settled: never under 3.5 s, longer
// for a longer line (founder: "linger longer so the learner can actually read it").
export function readSeconds(text) {
  return Math.max(3.5, 1.2 + String(text).trim().split(/\s+/).length * 0.45);
}

// One frame's step in seconds, clamped at BOTH ends (see ONE CLOCK above).
export function frameStep(now, last) {
  return Math.max(0, Math.min(0.05, (now - last) / 1000));
}

// The drive, scaled to the band's width W so a phone's crossing takes about as long as a desk's.
export function speedPlan(W) {
  const c = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  return {
    scale: W < 520 ? 0.72 : 1,   // a phone's band is barely wider than the engine
    vIn: c(W * 0.32, 150, 340), vRoll: c(W * 0.17, 80, 190), vOut: c(W * 0.6, 240, 620),
    brake: c(W * 0.22, 90, 240), pullAway: c(W * 0.2, 80, 220),
  };
}

// THE MOTION WORK, in the engine's own units (the rail is y 0). Each driver carries a crank pin
// PIN from its axle; the coupling rod rides the three pins, so it stays level and circles with
// them; the main rod runs from the middle pin to a crosshead sliding between two guide bars behind
// the cylinder, and the piston rod runs from the crosshead into the cylinder.
export const DRIVERS = [150, 186, 222];
const DRIVER_R = 16, PIN = 9, MAIN = 36, GUIDE_Y = -21, CYL_X = 232, GUIDE_X = 208;
export function crank(angle) {
  const px = PIN * Math.cos(angle), py = PIN * Math.sin(angle);
  const pin = (cx) => ({ x: cx + px, y: -DRIVER_R + py });
  const mid = pin(DRIVERS[1]);
  const cross = mid.x + Math.sqrt(MAIN * MAIN - (GUIDE_Y - mid.y) * (GUIDE_Y - mid.y));
  return { rod: [pin(DRIVERS[0]), pin(DRIVERS[2])], main: [mid, { x: cross, y: GUIDE_Y }], cross };
}
export const GUIDES = { from: GUIDE_X, to: CYL_X, y: GUIDE_Y };

// The stack's mouth in band px for an engine at x: the SVG maps 1:1 (viewBox -6 -122, bottom 6px,
// height 130); the flare's centre is x 236 and its top y -104.
const STACK_X = 242, STACK_Y = 118, ENGINE_W = 300, ENGINE_H = 130;

let current = null;

// Plays the moment. With no host it crosses the bottom of the viewport (fixed); with a host it
// crosses the host's foot, which must be a positioned element. Returns { stop, done }: `done`
// settles once the moment has left the page, played out or stopped, so what follows it can wait.
export function playTrain({ host = null, message = null } = {}) {
  if (typeof document === "undefined") return { stop() {}, done: Promise.resolve() };
  current?.stop();
  const fixed = !host;
  const parent = host || document.body;
  if (!parent || !parent.isConnected) return { stop() {}, done: Promise.resolve() };
  let text = message;
  if (!text) {
    let first = false, last = -1;
    try {
      first = !localStorage.getItem(SEEN_KEY);
      last = Number(sessionStorage.getItem(SEEN_KEY + ":last"));
      if (!Number.isInteger(last)) last = -1;
    } catch (e) { first = false; }
    const i = first ? 0 : pickMessage(last);
    try { localStorage.setItem(SEEN_KEY, "1"); sessionStorage.setItem(SEEN_KEY + ":last", String(i)); } catch (e) { /* a private window: no memory, still a message */ }
    text = MESSAGES[i];
  }
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const handle = mount(parent, fixed, text, reduced);
  current = handle;
  return handle;
}

function mount(parent, fixed, text, reduced) {
  const NS = "http://www.w3.org/2000/svg";
  const place = (el, z) => {
    const s = el.style;
    s.position = fixed ? "fixed" : "absolute";
    s.left = "0"; s.bottom = "0"; s.width = "100%";
    s.pointerEvents = "none"; s.zIndex = String(z);
  };
  const hostH = fixed ? window.innerHeight : parent.clientHeight;
  const H = Math.round(Math.max(190, Math.min(fixed ? 290 : 280, hostH * (fixed ? 0.3 : 0.42))));

  // the veil, under everything the moment draws
  const veil = document.createElement("div");
  veil.setAttribute("aria-hidden", "true");
  place(veil, fixed ? 9997 : 5);
  veil.style.height = H + "px";
  veil.style.background = "linear-gradient(to bottom, transparent, var(--sheet) 34%)";
  veil.style.opacity = "0";
  parent.appendChild(veil);
  const VEIL = 0.94;
  const veilTo = (to, ms) => {
    const from = getComputedStyle(veil).opacity;
    if (veil.animate) veil.animate([{ opacity: from }, { opacity: to }], { duration: ms, easing: "ease-out", fill: "forwards" });
    else veil.style.opacity = String(to);
  };

  // the train layer: the rail, the engine and (reduced motion) the message slip
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  place(layer, fixed ? 9999 : 7);
  layer.style.height = H + "px";
  layer.style.overflow = "hidden";
  parent.appendChild(layer);
  const W = layer.getBoundingClientRect().width || parent.clientWidth || window.innerWidth;
  const plan = speedPlan(W), SC = plan.scale;

  const svgEl = (tag, attrs, into) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) {
      const v = String(attrs[k]);
      // colours go in style: var() in an SVG presentation attribute is not reliable
      if ((k === "fill" || k === "stroke") && v.startsWith("var(")) e.style.setProperty(k, v); else e.setAttribute(k, v);
    }
    into.appendChild(e);
    return e;
  };
  const rail = svgEl("svg", { viewBox: "0 0 1000 24", preserveAspectRatio: "none", "aria-hidden": "true" }, layer);
  Object.assign(rail.style, { position: "absolute", left: "0", bottom: "0", width: "100%", height: "24px", display: "block" });
  svgEl("line", { x1: 0, y1: 17, x2: 1000, y2: 17, stroke: "var(--ln)", "stroke-width": 2 }, rail);
  svgEl("line", { x1: 0, y1: 22, x2: 1000, y2: 22, stroke: "var(--line)", "stroke-width": 1 }, rail);

  const engine = svgEl("svg", { width: ENGINE_W, height: ENGINE_H, viewBox: `-6 -122 ${ENGINE_W} ${ENGINE_H}`, "aria-hidden": "true" }, layer);
  Object.assign(engine.style, { position: "absolute", left: "0", bottom: "6px", overflow: "visible", transformOrigin: "0 100%", willChange: "transform" });
  const drive = drawEngine(engine, svgEl);
  engine.style.transform = `translate(${-(ENGINE_W * SC + 20)}px,0) scale(${SC})`;   // off stage until it runs
  drive(0, 0);

  let raf = 0, gone = false, timer = 0, settle = null;
  const done = new Promise((resolve) => { settle = resolve; });
  const remove = () => {
    if (gone) return;
    gone = true;
    cancelAnimationFrame(raf); clearTimeout(timer);
    layer.remove(); canvas?.remove(); veil.remove();
    if (current === handle) current = null;
    settle();
  };
  const fadeOut = (els, ms) => {
    let left = els.length;
    els.forEach((el) => {
      const a = el.animate ? el.animate([{ opacity: getComputedStyle(el).opacity }, { opacity: 0 }], { duration: ms, fill: "forwards" }) : null;
      if (!a) { if (--left === 0) remove(); return; }
      a.onfinish = () => { if (--left === 0) remove(); };
    });
  };
  const handle = { stop: remove, done };
  let canvas = null;

  if (reduced) {
    // Nothing travels. The engine stands at the right with the message on a ruled slip, fades in,
    // holds for the reading time and fades out: an opacity change is not the motion the setting
    // asks a page to drop.
    engine.style.transform = `translate(${Math.max(0, W - ENGINE_W * SC - 24).toFixed(0)}px,0) scale(${SC})`;
    drive(0, 0);
    const slip = document.createElement("div");
    slip.textContent = text;
    Object.assign(slip.style, {
      position: "absolute", left: "50%", top: "14%", transform: "translateX(-50%)", maxWidth: "90%",
      padding: "8px 14px", background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: "var(--radius)",
      color: "var(--mint)", fontFamily: "var(--display)", fontWeight: "700", fontSize: "clamp(18px, 2.4vw, 26px)",
      lineHeight: "1.2", textAlign: "center",
    });
    layer.appendChild(slip);
    layer.style.opacity = "0";
    const inA = layer.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 800, easing: "ease-out", fill: "forwards" });
    if (!inA) layer.style.opacity = "1";
    veilTo(VEIL, 800);
    timer = setTimeout(() => fadeOut([layer, veil], 600), (0.8 + readSeconds(text)) * 1000);
    return handle;
  }

  layer.style.opacity = "0";   // nothing shows while the display face loads
  // ---- the smoke canvas, a sibling under the layer, so its blend reaches the page below
  canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  place(canvas, fixed ? 9998 : 6);
  canvas.style.height = H + "px";
  const root = document.documentElement;
  const rgbOf = (token) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${token})`;
    layer.appendChild(probe);
    const v = getComputedStyle(probe).color;
    probe.remove();
    const n = (v.match(/-?\d*\.?\d+/g) || []).map(Number);
    if (/^color\(/.test(v)) return n.slice(0, 3).map((x) => Math.round(x * 255));
    return n.length >= 3 ? n.slice(0, 3) : null;
  };
  const sheet = rgbOf("--sheet") || [0, 0, 0];
  const lum = (0.2126 * sheet[0] + 0.7152 * sheet[1] + 0.0722 * sheet[2]) / 255;
  const dark = lum < 0.35;
  const mint = rgbOf("--mint") || [0, 128, 128];
  const aged = rgbOf(dark ? "--ln" : "--line") || mint;
  const ink = (c) => (dark ? c : c.map((x) => 255 - x));   // a day paper draws the inverse
  canvas.style.mixBlendMode = dark ? "screen" : "multiply";
  if (!dark) canvas.style.filter = "invert(1)";
  parent.insertBefore(canvas, layer);
  const DPR = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  const ctx = canvas.getContext("2d", { alpha: false });   // an opaque canvas starts black
  const sprite = (rgb, soft) => {
    const s = 64, c = document.createElement("canvas"); c.width = c.height = s;
    const x = c.getContext("2d"), gr = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    // fade to the SAME colour at zero alpha, never to "transparent" (black at zero alpha)
    const pre = "rgba(" + rgb.join(",") + ",";
    const stops = soft ? [[0, 1], [0.2, 0.78], [0.4, 0.46], [0.6, 0.2], [0.8, 0.06], [1, 0]] : [[0, 1], [0.6, 1], [1, 0]];
    stops.forEach(([at, a]) => gr.addColorStop(at, pre + a + ")"));
    x.fillStyle = gr; x.fillRect(0, 0, s, s);
    return c;
  };
  const sprites = { mint: sprite(ink(mint), true), aged: sprite(ink(aged), true) };
  const font = (getComputedStyle(root).getPropertyValue("--display") || "sans-serif").trim();

  // ---- the message as points on the glyphs, at most CAP of them on any screen
  const targetsFor = () => {
    const c = document.createElement("canvas"), x = c.getContext("2d");
    let fs = Math.max(22, Math.min(52, W / (text.length * 0.56)));
    let lines = [text];
    x.font = `800 ${fs}px ${font}`;
    if (x.measureText(text).width > W * 0.86) {
      const words = text.split(" "), mid = Math.ceil(words.length / 2);
      lines = [words.slice(0, mid).join(" "), words.slice(mid).join(" ")];
      fs = Math.max(20, Math.min(44, W / (Math.max(lines[0].length, lines[1].length) * 0.56)));
    }
    c.width = Math.ceil(W); c.height = Math.ceil(fs * 1.3 * lines.length + 10);
    x.font = `800 ${fs}px ${font}`;
    x.textAlign = "center"; x.textBaseline = "top";
    lines.forEach((l, i) => x.fillText(l, c.width / 2, 4 + i * fs * 1.22));
    const img = x.getImageData(0, 0, c.width, c.height).data;
    const CAP = 1000, top = Math.max(14, H * 0.12);
    let step = Math.max(2, fs / 19), pts;
    for (;;) {
      pts = [];
      for (let yy = 0; yy < c.height; yy += step) {
        for (let xx = 0; xx < c.width; xx += step) {
          const ix = Math.round(xx), iy = Math.round(yy);
          if (ix < c.width && iy < c.height && img[(iy * c.width + ix) * 4 + 3] > 140) {
            pts.push({ x: xx + (Math.random() - 0.5) * step * 0.6, y: top + yy + (Math.random() - 0.5) * step * 0.6 });
          }
        }
      }
      if (pts.length <= CAP) break;
      step *= 1.08;
    }
    pts.sort((a, b) => a.x - b.x);
    return { pts, dot: step * 0.86, x0: pts.length ? pts[0].x : W / 2, x1: pts.length ? pts[pts.length - 1].x : W / 2 };
  };

  const start = () => {
    if (gone) return;
    const tg = targetsFor();
    const READ = readSeconds(text), SETTLE = 1.0;
    const smokeAlpha = dark ? 0.16 : 0.05;
    const { vIn, vRoll, vOut, brake, pullAway } = plan;
    const brakeAt = tg.x0 - (vIn * vIn - vRoll * vRoll) / (2 * brake), offAt = W + 60;
    let x = -(ENGINE_W * SC + 20), v = vIn, angle = 0, chuffAt = 0, steady = 0, next = 0, lastLetterAt = 0;
    let lastSx = x + STACK_X * SC, sim = 0, last = performance.now(), leaving = false;
    const smoke = [], wisps = [];
    const flow = { x: 0, y: 0 };
    layer.style.opacity = "1";
    layer.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: "ease-out" });
    veilTo(VEIL, 450);
    let lifted = false;
    const frame = (now) => {
      if (gone) return;
      const dt = frameStep(now, last); last = now;
      sim += dt;
      const t = sim;
      // the drive: a speed toward the stretch of track it is on, eased by brake and pull
      const stackNow = x + STACK_X * SC;
      const want = stackNow < brakeAt ? vIn : stackNow <= tg.x1 ? vRoll : vOut;
      v = v > want ? Math.max(want, v - brake * dt) : Math.min(want, v + pullAway * dt);
      const dx = v * dt, step = dx / (16 * SC);
      x += dx; angle += step;
      engine.style.transform = `translate(${x.toFixed(1)}px,0) scale(${SC})`;
      drive(angle, step);
      const onTrack = x < offAt;
      if (!onTrack && !leaving) { leaving = true; layer.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 500, fill: "forwards" }); }
      const sx = x + STACK_X * SC, sy = H - 6 - (STACK_Y - 6) * SC;
      const wind = -v * 0.32;   // the air the train runs through pushes the plume back
      if (onTrack && sx > -30 && sx < W + 30) {
        // steady steam between the chuffs, along the stack's path since the last frame
        steady += dt * 55;
        for (; steady >= 1; steady--) {
          const f = Math.random(), ex = lastSx + (sx - lastSx) * f;
          smoke.push({ x: ex + (Math.random() - 0.5) * 6, y: sy - Math.random() * 4, vx: -v * 0.3 + (Math.random() - 0.5) * 30,
            vy: -26 - Math.random() * 22, r: 6 + Math.random() * 5, grow: 24 + Math.random() * 18, life: f * dt, max: 1.4 + Math.random() * 0.9, soft: 0.6 });
        }
      }
      // the letters this stretch of track passed over, each from where the stack crossed it
      while (next < tg.pts.length && tg.pts[next].x <= sx - 6) {
        const p = tg.pts[next++], ex = Math.max(lastSx, Math.min(sx, p.x + 6));
        wisps.push({ x: ex + (Math.random() - 0.5) * 8, y: sy - Math.random() * 6, vx: -v * 0.12 + (Math.random() - 0.5) * 30,
          vy: -60 - Math.random() * 50, r: 10, a: smokeAlpha, life: 0, tx: p.x, ty: p.y, delay: 0.08 + Math.random() * 0.25, dot: tg.dot, free: false, held: 0 });
        lastLetterAt = t;
      }
      lastSx = sx;
      const chuff = Math.floor(angle / (Math.PI / 2));   // four chuffs to a turn of the drivers
      if (onTrack && chuff !== chuffAt && sx > -30 && sx < W + 30) {
        chuffAt = chuff;
        for (let i = 0; i < 14; i++) {
          smoke.push({ x: sx + (Math.random() - 0.5) * 8, y: sy - Math.random() * 6, vx: wind + (Math.random() - 0.5) * 46,
            vy: -30 - Math.random() * 34, r: 8 + Math.random() * 8, grow: 30 + Math.random() * 26, life: 0, max: 1.7 + Math.random() * 1.1 });
        }
      }
      const tt = t * 0.22, release = next >= tg.pts.length && t > lastLetterAt + SETTLE + READ;
      if (release && !lifted) { lifted = true; veilTo(0, 1600); }
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, W, H);   // opaque black: no effect under either blend
      // pass 1: the plume, teal at the stack, the paper's pale ink as it ages, never the redline
      for (let n = smoke.length - 1; n >= 0; n--) {
        const s = smoke[n];
        s.life += dt;
        curl(s.x, s.y, tt, flow);
        s.vx += (flow.x * 700 - s.vx * 0.8) * dt;
        s.vy += (flow.y * 700 - 22 - s.vy * 0.6) * dt;
        s.x += s.vx * dt; s.y += s.vy * dt; s.r += s.grow * dt;
        const lf = s.life / s.max;
        if (lf >= 1) { smoke.splice(n, 1); continue; }
        const env = Math.min(1, s.life / 0.18) * (1 - lf) * (1 - lf), k = s.soft || 1;
        const aM = smokeAlpha * k * env * (1 - lf * 0.8), aL = smokeAlpha * k * env * lf * 0.9;
        if (aM > 0.003) { ctx.globalAlpha = aM; ctx.drawImage(sprites.mint, s.x - s.r, s.y - s.r, s.r * 2, s.r * 2); }
        if (aL > 0.003) { ctx.globalAlpha = aL; ctx.drawImage(sprites.aged, s.x - s.r, s.y - s.r, s.r * 2, s.r * 2); }
      }
      // pass 2: the writing, the same smoke as the plume, tightening into its letter
      for (let m = wisps.length - 1; m >= 0; m--) {
        const w = wisps[m];
        w.life += dt;
        curl(w.x, w.y, tt, flow);
        if (!w.free && !release) {
          let pull = Math.min(1, Math.max(0, (w.life - w.delay) / 0.8));
          pull = pull * pull * (3 - 2 * pull);
          const k1 = 10 * pull, damp = Math.exp(-dt * (2.0 + 7 * pull));
          w.vx = (w.vx + (flow.x * 800 * (1 - pull) + (w.tx - w.x) * k1) * dt) * damp;
          w.vy = (w.vy + (flow.y * 800 * (1 - pull) - 26 * (1 - pull) + (w.ty - w.y) * k1) * dt) * damp;
          const dist = Math.hypot(w.tx - w.x, w.ty - w.y), near = Math.min(1, Math.max(0, (110 - dist) / 100)) * pull;
          if (near > 0.9) w.held += dt;
          let firm = Math.min(1, w.held / 0.9); firm = firm * firm * (3 - 2 * firm);
          const rTo = (13 + (w.dot * 2.5 - 13) * near) * (1 - (dark ? 0.3 : 0.08) * firm);
          w.r += (rTo * (1 + 0.1 * Math.sin(w.life * 1.7 + w.tx * 0.05)) - w.r) * Math.min(1, dt * 3);
          const aTo = smokeAlpha * 1.15 + ((dark ? 0.34 : 0.3) - smokeAlpha * 1.15) * near * near + (dark ? 0.14 : 0.2) * firm;
          w.a += (aTo - w.a) * Math.min(1, dt * 4);
          const drift = 120 * near * (1 - 0.6 * firm) * dt * 60 * 0.02;   // a settled letter still breathes
          w.vx += flow.x * drift; w.vy += flow.y * drift;
        } else {
          if (!w.free) { w.free = true; w.end = w.life + 1.0 + Math.random() * 0.8; w.vy -= 18 + Math.random() * 24; w.vx += (Math.random() - 0.5) * 30; w.born = w.life; }
          w.vx += (flow.x * 900 - w.vx * 0.7) * dt;
          w.vy += (flow.y * 900 - 30 - w.vy * 0.6) * dt;
          w.r += 14 * dt;
          w.a *= Math.exp(-dt * 2.4);
          if (w.life > w.end || w.a < 0.01) { wisps.splice(m, 1); continue; }
        }
        w.x += w.vx * dt; w.y += w.vy * dt;
        if (w.free) {
          const age = Math.min(1, (w.life - w.born) / 1.2);
          ctx.globalAlpha = w.a * (1 - age); ctx.drawImage(sprites.mint, w.x - w.r, w.y - w.r, w.r * 2, w.r * 2);
          ctx.globalAlpha = w.a * age * 0.7; ctx.drawImage(sprites.aged, w.x - w.r, w.y - w.r, w.r * 2, w.r * 2);
        } else {
          ctx.globalAlpha = w.a; ctx.drawImage(sprites.mint, w.x - w.r, w.y - w.r, w.r * 2, w.r * 2);
        }
      }
      if (onTrack || smoke.length || wisps.length) raf = requestAnimationFrame(frame);
      else remove();
    };
    raf = requestAnimationFrame(frame);
  };
  // the letters are sampled from the display face, so wait for it (briefly: a slow font is no
  // reason to hold the moment back, and the fallback face still writes the words)
  const face = document.fonts?.load ? document.fonts.load(`800 40px ${font}`).catch(() => null) : Promise.resolve();
  Promise.race([face, new Promise((r) => setTimeout(r, 900))]).then(start);
  return handle;
}

// The engine, drawn in the site's 2px line, facing right; returns drive(angle, step).
function drawEngine(svg, svgEl) {
  const stroke = { fill: "none", stroke: "var(--ln)", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" };
  const S = (extra) => Object.assign({}, stroke, extra);
  const FILL = "var(--sheet)";
  const g = svgEl("g", {}, svg);
  svgEl("path", S({ d: "M2 -16 V-56 H74 V-16 Z", fill: FILL }), g);                     // tender
  svgEl("path", S({ d: "M2 -48 H74 M10 -56 V-62 H66 V-56" }), g);
  svgEl("path", S({ d: "M82 -16 V-92 H130 V-16", fill: FILL }), g);                      // cab
  svgEl("path", S({ d: "M78 -92 H134 L130 -98 H82 Z", fill: FILL }), g);
  svgEl("rect", S({ x: 92, y: -84, width: 26, height: 22, rx: 2 }), g);
  svgEl("path", S({ d: "M130 -32 V-70 H246 a6 19 0 0 1 0 38 Z", fill: FILL }), g);       // boiler
  [158, 186, 214, 234].forEach((bx) => svgEl("line", S({ x1: bx, y1: -70, x2: bx, y2: -32 }), g));
  svgEl("path", S({ d: "M176 -70 a12 11 0 0 1 24 0", fill: FILL }), g);                  // dome
  svgEl("path", S({ d: "M226 -70 V-96 l-5 -8 H251 l-5 8 V-70", fill: FILL }), g);        // stack
  svgEl("path", S({ d: "M82 -32 H262 M82 -27 H262" }), g);                               // running board
  svgEl("path", S({ d: "M232 -27 V-14 H262 V-27", fill: FILL }), g);                     // cylinder
  svgEl("path", S({ d: "M262 -14 L286 -1 H262 Z", fill: FILL }), g);                     // pilot
  svgEl("circle", { cx: 252, cy: -78, r: 5, fill: "var(--mint)" }, g);                   // headlamp
  svgEl("path", S({ d: "M244 -78 h-4" }), g);
  const wheels = [];
  const wheel = (cx, r, spokes) => {
    const wg = svgEl("g", { transform: `translate(${cx},${-r})` }, g);
    svgEl("circle", S({ cx: 0, cy: 0, r, fill: FILL }), wg);
    const sp = svgEl("g", {}, wg);
    for (let i = 0; i < spokes; i++) {
      const a = (Math.PI * 2 * i) / spokes;
      svgEl("line", S({ x1: 0, y1: 0, x2: (r - 2) * Math.cos(a), y2: (r - 2) * Math.sin(a), "stroke-width": 1.4 }), sp);
    }
    svgEl("circle", { cx: 0, cy: 0, r: 2.4, fill: "var(--ln)" }, wg);
    wheels.push({ g: sp, r });
  };
  wheel(20, 10, 6); wheel(56, 10, 6);
  DRIVERS.forEach((cx) => wheel(cx, DRIVER_R, 10));
  wheel(252, 9, 6);
  // rods are drawn after the wheels: they sit outside them, as on the real thing
  svgEl("path", S({ d: `M${GUIDE_X} ${GUIDE_Y - 3.5} H${CYL_X} M${GUIDE_X} ${GUIDE_Y + 3.5} H${CYL_X}`, "stroke-width": 1.4 }), g);
  const piston = svgEl("line", S({ "stroke-width": 2 }), g);
  const rod = svgEl("line", S({ "stroke-width": 3, stroke: "var(--mint)" }), g);
  const main = svgEl("line", S({ "stroke-width": 2.4 }), g);
  const cross = svgEl("rect", S({ width: 7, height: 6, rx: 1, fill: FILL, "stroke-width": 1.6 }), g);
  const set = (el, a, b) => { el.setAttribute("x1", a.x); el.setAttribute("y1", a.y); el.setAttribute("x2", b.x); el.setAttribute("y2", b.y); };
  // step: how far the drivers turned this frame; a fast wheel's spokes smear, as a camera sees
  // them, instead of seeming to spin backward
  return (angle, step) => {
    wheels.forEach((w) => {
      w.g.setAttribute("transform", `rotate(${(angle * DRIVER_R / w.r * 180 / Math.PI).toFixed(2)})`);
      const turn = Math.abs(step * DRIVER_R / w.r), b = Math.min(1, Math.max(0, (turn - 0.14) / 0.26));
      w.g.style.opacity = (1 - 0.78 * b * b * (3 - 2 * b)).toFixed(3);
    });
    const k = crank(angle);
    set(rod, k.rod[0], k.rod[1]);
    set(main, k.main[0], k.main[1]);
    cross.setAttribute("x", k.cross - 3.5); cross.setAttribute("y", GUIDE_Y - 3);
    set(piston, { x: k.cross, y: GUIDE_Y }, { x: CYL_X, y: GUIDE_Y });
  };
}

// ---- noise: gradient noise sampled as a curl field, so the smoke swirls without gathering or
// tearing (the flow of a fluid, not a jitter)
const perm = new Uint8Array(512);
{
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
}
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const grad = (h, x, y) => ((h & 3) === 0 ? x + y : (h & 3) === 1 ? -x + y : (h & 3) === 2 ? x - y : -x - y);
function noise(x, y) {
  const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
  x -= Math.floor(x); y -= Math.floor(y);
  const u = fade(x), v = fade(y), a = perm[X] + Y, b = perm[X + 1] + Y;
  const l1 = grad(perm[a], x, y) + u * (grad(perm[b], x - 1, y) - grad(perm[a], x, y));
  const l2 = grad(perm[a + 1], x, y - 1) + u * (grad(perm[b + 1], x - 1, y - 1) - grad(perm[a + 1], x, y - 1));
  return l1 + v * (l2 - l1);
}
function curl(x, y, t, out) {
  const e = 0.6, s = 0.011;
  const n1 = noise(x * s, (y + e) * s + t), n2 = noise(x * s, (y - e) * s + t);
  const n3 = noise((x + e) * s + 31.7, y * s + t), n4 = noise((x - e) * s + 31.7, y * s + t);
  out.x = (n1 - n2) / (2 * e); out.y = -(n3 - n4) / (2 * e);
}
