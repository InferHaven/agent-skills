/* CodeTrain — lesson visuals: trace, state, array, flow, compare, table, and the map.

   These are the data-driven half of the DEMOS registry in study.js. `tokenizer` and `attention`
   are bespoke widgets for one course; these take a spec and draw whatever it describes, so any
   lesson can ask for a picture without anyone writing a new renderer. The tutor may attach one to
   its feedback after a submission (see services/tutor_engine.py::_delta_for), and a curated
   reading step may declare one in courses.py.

   THE RULE THAT MATTERS: a spec is data, never markup. Every string here reaches the document
   through textContent or a DOM property, and nothing in this file concatenates a spec value into
   an HTML or SVG string. The server validator (services/visuals.py) rejects tag-like strings
   before they get here; this file is written so that it would still be safe if it did not. The
   study page runs with 'unsafe-eval' and 'unsafe-inline' style for Pyodide, so an injection here
   would be an unusually expensive one.

   THE PAGE DRAWS THE INTERACTION AND THE MODEL SENDS ONLY DATA. The three frame widgets (trace,
   state, array) share one stepper: back, play, forward, a scrubber, the arrow keys, and a predict
   mode that hides what changed in a frame until the learner reveals it. "Ask about this" puts a
   starting sentence in the page's question box and never sends it. None of that is in a spec, so
   nothing a model writes can change how a control behaves.

   A TRACE MAY BE THE LEARNER'S OWN RUN. When a trace names variables to `watch` and the page can
   run Python, the page traces the code the learner submitted (opts.runTrace: sys.settrace in the
   Pyodide worker) and shows that run, labelled as theirs. A written trace is labelled
   illustrative, because it is the tutor's account of what the code does and not a record of it.

   All of them degrade to nothing rather than throwing: a picture is an aid, and a broken aid must
   never take the lesson down with it. mountDemo already try/catches, this is the second lock. */

const SVG_NS = "http://www.w3.org/2000/svg";
const PLAY_MS = 1100;
const MAX_RUN_FRAMES = 24, MAX_RUN_VALUES = 12, MAX_RUN_TEXT = 120, MAX_RUN_SRC = 200;
const IDENT = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
let instances = 0;   // one arrowhead id per drawn frame, so two pictures never share a marker

/* Writer copy, placed word for word. Wording changes go back through the writer (`pw.py
   --revise`) and the register row names the run; nobody edits a value here by hand. `{name}`
   parts are filled by code. Both pages load this file, so the words are the same on each. */
export const VIS_COPY = {
  stepBack: "Back one frame",
  stepForward: "Forward one frame",
  play: "Play",
  pause: "Pause",
  scrub: "Frame slider",
  stepOf: "Frame {step} of {total}",
  predict: "Predict",
  reveal: "Reveal",
  predictHint: "Guess what changed, then press Reveal or Forward to see it.",
  ask: "Ask about this",
  askFrame: "In the picture from this review, frame {step} of {total} shows {state}:",
  askFrameLine: "In the picture from this review, frame {step} of {total} shows {state} after line {line} ran:",
  askPicture: "About the picture in this review:",
  fromRun: "Your run",
  illustrative: "Illustration",
  tracing: "Running your code",
  showRun: "Switch to your run",
  truncated: "Your run was cut short; this trace shows {count} of your code's changes.",
  stopped: "The run stopped at line {line} with {error}.",
  stoppedNoLine: "The run stopped with {error}.",
  line: "Line {line}",
  names: "Names",
  objects: "Objects",
  refersTo: "refers to {object}",
  object: "object {n}",
  pastEnd: "past the end of the list",
  emptyCell: "empty string",
  picture: "Picture",
  mapOpen: "Code map",
  mapFailed: "The map could not load; try again later.",
  mapTitle: "Map of {name}",
  mapNote: "Built from import lines in {read} of this repository's {files} files.",
  mapHint: "Choose a folder to see what it imports and what imports it.",
  mapFileOne: "1 file",
  mapFiles: "{count} files",
  mapFoldedOne: "includes 1 smaller folder",
  mapFolded: "includes {count} smaller folders",
  roleSource: "Source",
  roleTests: "Tests",
  roleDocs: "Docs",
  roleExamples: "Examples",
  roleScripts: "Scripts",
  roleConfig: "Config",
  roleMigrations: "Migrations",
  rolePages: "Pages",
  roleAssets: "Assets",
  roleData: "Data",
  roleOther: "Other",
  kindDeclared: "named in manifest",
  kindMain: "runs on its own",
  kindName: "conventional start name",
  importsFrom: "Imports from",
  importedBy: "Imported by",
  mapNone: "none in this map",
  mapWeightOne: "1 import",
  mapWeight: "{count} imports",
  keyFiles: "Key files",
  fileInOne: "1 file imports it",
  fileIn: "{count} files import it",
  fileImports: "imports",
  mapStarts: "Entry points",
  mapHot: "Most imported",
  mapLoops: "Import loops",
  relTo: "chosen folder imports from here",
  relFrom: "this imports the chosen folder",
  relBoth: "these two import each other",
  askMap: "I have a question about {folder} in this repository's map:",
  askMapNone: "I have a question about this repository's map:",
  findNote: "Each folder shows its name. Open one to see its file count and key files.",
  findHint: "Choose a folder to open it and see its key files.",
  findChoose: "Choose this folder",
  findSeen: "opened",
  findMissed: "Not this one",
  netOpen: "Network map",
  netTitle: "Map of this network",
  netNote: "Drawn from what CodeTrain read on your devices. Addresses and router IDs are remapped, not your real ones.",
  netHint: "Choose a device to see its links and addresses",
  netRead: "Read",
  netUnreachable: "Not reachable",
  netNotTried: "Not tried",
  netSeen: "Seen as neighbour",
  netRouterId: "router ID {id}",
  netLinks: "Links",
  netAddresses: "Addresses on map",
  netLinked: "links to the chosen device",
  netUnknown: "Not read",
  askNet: "I have a question about {device} in this network map:",
  askNetNone: "I have a question about this network map:",
};

function t(key, tokens) {
  const raw = Object.prototype.hasOwnProperty.call(VIS_COPY, key) ? VIS_COPY[key] : key;
  return String(raw).replace(/\{(\w+)\}/g, (whole, name) =>
    (tokens && Object.prototype.hasOwnProperty.call(tokens, name) ? String(tokens[name]) : whole));
}

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const key in attrs) node.setAttribute(key, String(attrs[key]));
  return node;
}

// className strings rather than classList, so this file asks as little of a DOM as it can.
function setClass(node, cls, on) {
  const list = String(node.className || "").split(/\s+/).filter((c) => c && c !== cls);
  if (on) list.push(cls);
  node.className = list.join(" ");
}

/* Drawn controls, never glyphs (DESIGN.md): a chevron is a stroked path and play is a filled
   triangle, both in currentColor so a control's state colours its icon. */
const ICONS = {
  back: [["path", { d: "M10 3.5 5.5 8l4.5 4.5", class: "vis-ico-line" }]],
  forward: [["path", { d: "M6 3.5 10.5 8 6 12.5", class: "vis-ico-line" }]],
  play: [["path", { d: "M5 3.2v9.6L12.6 8z", class: "vis-ico-fill" }]],
  pause: [["rect", { x: 4, y: 3.5, width: 2.6, height: 9, class: "vis-ico-fill" }],
          ["rect", { x: 9.4, y: 3.5, width: 2.6, height: 9, class: "vis-ico-fill" }]],
};

function icon(name) {
  const svg = svgEl("svg", { viewBox: "0 0 16 16", width: 16, height: 16, class: "vis-ico",
                             "aria-hidden": "true", focusable: "false" });
  for (const [tag, attrs] of ICONS[name]) svg.appendChild(svgEl(tag, attrs));
  return svg;
}

function button(cls, label, iconName) {
  const b = el("button", cls);
  b.type = "button";
  if (iconName) {
    b.appendChild(icon(iconName));
    b.setAttribute("aria-label", label);
  } else {
    b.textContent = label;
  }
  return b;
}

/* The box and its header: the title, whatever the widget adds beside it (a frame widget's origin
   tag and status), then the ask button. A header with nothing in it is hidden by CSS (:empty).

   "Ask about this" only ever FILLS the page's question box (opts.onAsk) and never sends: the
   learner reads what it wrote, finishes the question and decides whether to ask it. */
function shell(host, spec, kind, opts, askText, extras) {
  host.textContent = "";
  // The widget's name is an attribute, not a class: a class named after the widget can be the
  // name of a part inside a picture (`vis-table` is the table itself), and the box took its layout.
  const box = el("div", "vis");
  box.setAttribute("data-widget", kind);
  const head = el("div", "vis-head");
  if (spec.title) head.appendChild(el("div", "vis-h", spec.title));
  for (const node of extras || []) head.appendChild(node);
  if (askText && opts && typeof opts.onAsk === "function") {
    const ask = button("vis-ask", t("ask"));
    ask.onclick = () => {
      const text = askText();
      opts.onAsk(/\s$/.test(text) ? text : `${text} `);
    };
    head.appendChild(ask);
  }
  box.appendChild(head);
  host.appendChild(box);
  return { box, head };
}

/* Wrap a label into at most `maxLines` lines of roughly `perLine` characters. SVG has no text
   wrapping, so a long node label would otherwise run straight out of its box and over the next
   one. Breaking on words keeps it readable; the ellipsis is honest about the truncation. */
function wrap(text, perLine, maxLines) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > perLine && line) {
      lines.push(line);
      line = word;
      if (lines.length === maxLines) break;
    } else {
      line = next;
    }
  }
  if (lines.length < maxLines && line) lines.push(line);
  if (lines.length === maxLines) {
    const used = lines.join(" ").split(/\s+/).length;
    if (used < words.length) lines[maxLines - 1] = `${lines[maxLines - 1]}…`;
  }
  return lines.length ? lines : [""];
}

const short = (text) => {
  const s = String(text);
  return s.length > 40 ? `${s.slice(0, 39)}…` : s;
};

// --- the stepper the three frame widgets share ------------------------------------------------

/* The caption a frame carries: its line, then either the source of that line (a run from the
   learner's own code knows it) or the tutor's caption. */
function caption(frame) {
  const cap = el("div", "vis-cap");
  if (frame.line) cap.appendChild(el("span", "vis-line", t("line", { line: frame.line })));
  if (frame.src) cap.appendChild(el("code", "vis-src mono", frame.src));
  else if (frame.caption) cap.appendChild(el("span", "vis-cap-t", frame.caption));
  return cap;
}

/* Every frame is drawn up front into ONE grid cell, so the stage is as tall as its tallest frame
   from the first paint and stepping never moves the page under the reader. Only the current frame
   is visible; the others keep their space with visibility:hidden, which also takes them out of
   the accessibility tree.

   PREDICT MODE hides what changed in a frame until the learner reveals it: the second press of
   Forward, or Reveal, shows it. A frame already seen stays revealed, and a frame where nothing
   changed has nothing to hide. Play is off while predicting, because predicting is the learner's
   pace and not a timer's. */
function mountFrames(host, spec, kind, opts, run, draw, summarize) {
  const frames = run.frames;
  const n = frames.length;
  let at = 0;
  let predicting = false;
  let timer = null;
  const revealed = new Set([0]);
  const ctl = { touched: false };

  const tag = el("span", "vis-tag", t(run.origin === "run" ? "fromRun" : "illustrative"));
  const status = el("span", "vis-status", run.status ? t(run.status) : "");
  status.setAttribute("aria-live", "polite");
  const { box, head } = shell(host, spec, kind, opts, () => {
    const frame = frames[at];
    return t(frame.line ? "askFrameLine" : "askFrame", {
      step: at + 1, total: n, line: frame.line, state: summarize(frame, at > 0 ? frames[at - 1] : null),
    });
  }, [tag, status]);

  const stage = el("div", "vis-stage");
  stage.setAttribute("role", "group");
  stage.setAttribute("aria-label", spec.title || t("picture"));
  const drawn = frames.map((frame, i) => {
    const out = draw(frame, i > 0 ? frames[i - 1] : null, ++instances);
    out.node.className = `${out.node.className} vis-frame`.trim();
    stage.appendChild(out.node);
    return out;
  });

  const masked = (i) => predicting && !revealed.has(i) && drawn[i].changes > 0;
  const afterDraw = () => {
    const current = drawn[at];
    if (current && current.after) current.after(masked(at));
  };

  let back, playBtn, fwd, range, count, predictBtn, predictRow, reveal;
  function render() {
    drawn.forEach((out, i) => {
      setClass(out.node, "on", i === at);
      setClass(out.node, "masked", i === at && masked(i));
    });
    if (n > 1) {
      count.textContent = `${at + 1} / ${n}`;
      range.value = String(at + 1);
      range.setAttribute("aria-valuetext", t("stepOf", { step: at + 1, total: n }));
      back.disabled = at === 0;
      fwd.disabled = at === n - 1 && !masked(at);
      playBtn.disabled = predicting;
      setClass(predictRow, "hold", !masked(at));
    }
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(afterDraw);
    else afterDraw();
  }

  if (n > 1) {
    const steps = el("div", "vis-steps");
    back = button("vis-btn", t("stepBack"), "back");
    playBtn = button("vis-btn", t("play"), "play");
    fwd = button("vis-btn", t("stepForward"), "forward");
    range = el("input", "vis-range");
    range.type = "range";
    range.min = "1";
    range.max = String(n);
    range.step = "1";
    range.setAttribute("aria-label", t("scrub"));
    count = el("span", "vis-count mono");
    count.setAttribute("aria-hidden", "true");
    predictBtn = button("vis-btn vis-btn-text", t("predict"));
    predictBtn.setAttribute("aria-pressed", "false");
    steps.append(back, playBtn, fwd, range, count, predictBtn);

    predictRow = el("div", "vis-predict hold");
    reveal = button("vis-btn vis-btn-text", t("reveal"));
    predictRow.append(el("span", "vis-predict-t", t("predictHint")), reveal);
    predictRow.hidden = true;
    box.append(steps, predictRow);

    const setPlaying = (on) => {
      playBtn.textContent = "";
      playBtn.appendChild(icon(on ? "pause" : "play"));
      playBtn.setAttribute("aria-label", t(on ? "pause" : "play"));
      setClass(playBtn, "on", on);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
      setPlaying(false);
    };
    const step = (i) => {
      at = Math.max(0, Math.min(n - 1, i));
      if (!predicting) revealed.add(at);
      render();
    };
    const forward = () => {
      if (masked(at)) { revealed.add(at); render(); return; }
      if (at < n - 1) step(at + 1);
    };
    const play = () => {
      if (predicting) return;
      if (at === n - 1) step(0);
      setPlaying(true);
      timer = setInterval(() => {
        if (box.isConnected === false || at >= n - 1) { stop(); return; }
        step(at + 1);
        if (at >= n - 1) stop();
      }, PLAY_MS);
    };
    const touch = (fn) => (...args) => { ctl.touched = true; fn(...args); };

    back.onclick = touch(() => { stop(); step(at - 1); });
    fwd.onclick = touch(() => { stop(); forward(); });
    playBtn.onclick = touch(() => (timer ? stop() : play()));
    range.oninput = touch(() => { stop(); step(Number(range.value) - 1); });
    reveal.onclick = touch(() => { revealed.add(at); render(); });
    predictBtn.onclick = touch(() => {
      stop();
      predicting = !predicting;
      predictBtn.setAttribute("aria-pressed", String(predicting));
      setClass(predictBtn, "on", predicting);
      predictRow.hidden = !predicting;
      revealed.clear();
      for (let i = 0; i < n; i += 1) if (!predicting || i <= at) revealed.add(i);
      render();
    });
    /* The keys work wherever focus is inside the picture. The scrubber keeps its own arrow keys,
       and Space on a button presses that button, so Space only plays from the stage itself. */
    stage.tabIndex = 0;
    box.onkeydown = (e) => {
      const tagName = String((e.target && e.target.tagName) || "").toLowerCase();
      if (tagName === "input" || tagName === "textarea") return;
      let handled = true;
      if (e.key === "ArrowRight") { stop(); forward(); }
      else if (e.key === "ArrowLeft") { stop(); step(at - 1); }
      else if (e.key === "Home") { stop(); step(0); }
      else if (e.key === "End") { stop(); step(n - 1); }
      else if ((e.key === " " || e.key === "Spacebar") && tagName !== "button") (timer ? stop() : play());
      else handled = false;
      if (handled) {
        ctl.touched = true;
        if (e.preventDefault) e.preventDefault();
      }
    };
  }

  box.appendChild(stage);
  for (const note of run.notes || []) box.appendChild(el("p", "vis-note", note));

  // A picture drawn from measured positions (the state widget's arrows) redraws when its box
  // changes size, and once the fonts are in, since a late font moves every edge.
  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => {
      if (box.isConnected === false) { ro.disconnect(); return; }
      afterDraw();
    });
    ro.observe(stage);
  }
  if (typeof document !== "undefined" && document.fonts && document.fonts.ready) {
    document.fonts.ready.then(afterDraw, () => {});
  }

  ctl.setStatus = (text) => { status.textContent = text || ""; };
  ctl.offer = (label, fn) => {
    const b = button("vis-btn vis-btn-text", label);
    b.onclick = fn;
    head.appendChild(b);
  };
  render();
  return ctl;
}

// --- trace: values changing, one frame at a time ------------------------------------------------

function drawTraceFrame(frame, prev) {
  const node = el("div", "vis-tr");
  node.appendChild(caption(frame));
  const grid = el("div", "vis-grid");
  const before = prev ? prev.values || {} : null;
  const values = frame.values || {};
  let changes = 0;
  for (const name of Object.keys(values)) {
    // Diffing against the previous frame is the entire point of a trace: the learner should be
    // able to see WHICH value moved without reading all twelve of them.
    const changed = before !== null && before[name] !== values[name];
    if (changed) changes += 1;
    const row = el("div", `vis-row${changed ? " changed" : ""}`);
    const val = el("span", "vis-val mono");
    val.appendChild(el("span", "vis-ink", values[name]));
    row.append(el("span", "vis-name mono", name), val);
    grid.appendChild(row);
  }
  node.appendChild(grid);
  return { node, changes };
}

function summarizeTrace(frame, prev) {
  const values = frame.values || {};
  const names = Object.keys(values);
  const moved = prev ? names.filter((k) => (prev.values || {})[k] !== values[k]) : [];
  return (moved.length ? moved : names).slice(0, 4).map((k) => `${k} = ${short(values[k])}`).join(", ");
}

/* What the page's tracer sent back, held to the same caps as a written trace. The run is the
   learner's own code in their own tab, so it never passed the server validator, and it does not
   need to: every string still lands as text. The caps are what keep a picture readable. */
function fromRun(result) {
  if (!result || !Array.isArray(result.frames)) return null;
  const frames = [];
  for (const raw of result.frames.slice(0, MAX_RUN_FRAMES)) {
    if (!raw || typeof raw.values !== "object" || raw.values === null) continue;
    const values = {};
    for (const name of Object.keys(raw.values).slice(0, MAX_RUN_VALUES)) {
      values[String(name).slice(0, MAX_RUN_TEXT)] = String(raw.values[name]).slice(0, MAX_RUN_TEXT);
    }
    if (!Object.keys(values).length) continue;
    const frame = { values };
    if (Number.isInteger(raw.line) && raw.line > 0) frame.line = raw.line;
    if (typeof raw.src === "string" && raw.src.trim()) frame.src = raw.src.trim().slice(0, MAX_RUN_SRC);
    frames.push(frame);
  }
  if (!frames.length) return null;
  const notes = [];
  if (result.truncated) notes.push(t("truncated", { count: frames.length }));
  if (typeof result.error === "string" && result.error.trim()) {
    const error = result.error.trim().slice(0, MAX_RUN_TEXT);
    notes.push(Number.isInteger(result.errorLine) && result.errorLine > 0
      ? t("stopped", { line: result.errorLine, error })
      : t("stoppedNoLine", { error }));
  }
  return { frames, origin: "run", notes };
}

export function mountTrace(host, spec, opts) {
  const frames = spec && spec.frames;
  if (!Array.isArray(frames) || !frames.length) return undefined;
  const options = opts || {};
  const watch = Array.isArray(spec.watch)
    ? spec.watch.filter((w) => typeof w === "string" && IDENT.test(w)).slice(0, MAX_RUN_VALUES)
    : [];
  const live = watch.length > 0 && typeof options.runTrace === "function";
  const ctl = mountFrames(host, spec, "trace", options,
    { frames, origin: "written", status: live ? "tracing" : null }, drawTraceFrame, summarizeTrace);
  if (!live) return ctl;

  let pending;
  try { pending = Promise.resolve(options.runTrace(watch)); } catch (e) { pending = Promise.resolve(null); }
  pending.then((result) => {
    if (host.isConnected === false) return;
    const run = fromRun(result);
    ctl.setStatus("");
    if (!run) return;
    const show = () => mountFrames(host, spec, "trace", options, run, drawTraceFrame, summarizeTrace);
    // Swapping the picture under somebody who is already stepping through it would lose their
    // place, so once they have touched it the run waits behind a button.
    if (ctl.touched) ctl.offer(t("showRun"), show);
    else show();
  }, () => ctl.setStatus(""));
  return ctl;
}

// --- state: names, the objects they refer to, and what a change reaches -------------------------

/* Objects are numbered in the order they first appear across the whole picture, so object 2 is
   the same object on every frame and a reference can be read without its arrow. */
function objectNumbers(frames) {
  const numbers = new Map();
  for (const frame of frames) {
    for (const obj of frame.objects || []) {
      if (!numbers.has(obj.id)) numbers.set(obj.id, numbers.size + 1);
    }
  }
  return numbers;
}

function objectName(obj, numbers) {
  const no = numbers.get(obj.id) || "";
  return obj.kind ? `${obj.kind} ${no}` : t("object", { n: no });
}

function sameSlot(a, b) {
  return Boolean(a) && Boolean(b) && a.value === b.value && a.ref === b.ref;
}

function drawStateFrame(numbers) {
  return (frame, prev, id) => {
    const node = el("div", "vis-st");
    node.appendChild(caption(frame));
    const body = el("div", "vis-st-body");
    const objects = frame.objects || [];
    const byId = new Map(objects.map((o) => [o.id, o]));
    const prevNames = new Map(((prev && prev.names) || []).map((s) => [`${s.scope || ""}\u0000${s.name}`, s]));
    const prevObjects = new Map(((prev && prev.objects) || []).map((o) => [o.id, o]));
    const refs = [];
    const boxes = new Map();
    let changes = 0;

    const slot = (item, changed) => {
      const cell = el("span", "vis-slot");
      if (item.ref != null) {
        const target = byId.get(item.ref);
        const ref = el("span", "vis-ref");
        const dot = el("span", "vis-dot");
        // The number first and the dot last, so the arrow leaves from the dot and never runs
        // through the number.
        ref.append(el("span", "vis-ink mono", String(numbers.get(item.ref) || "")), dot);
        if (target) ref.appendChild(el("span", "vh", t("refersTo", { object: objectName(target, numbers) })));
        cell.appendChild(ref);
        refs.push({ dot, to: item.ref, hidden: changed });
      } else {
        cell.appendChild(el("span", "vis-ink mono", item.value == null ? "" : String(item.value)));
      }
      return cell;
    };

    const namesCol = el("div", "vis-names");
    namesCol.appendChild(el("div", "vis-colh", t("names")));
    let scope;
    for (const item of frame.names || []) {
      if ((item.scope || "") !== (scope || "")) {
        scope = item.scope || "";
        if (scope) namesCol.appendChild(el("div", "vis-scope mono", scope));
      }
      const was = prevNames.get(`${item.scope || ""}\u0000${item.name}`);
      const changed = prev !== null && !sameSlot(was, item);
      if (changed) changes += 1;
      const row = el("div", `vis-slotrow${changed ? " changed" : ""}`);
      row.append(el("span", "vis-name mono", item.name), slot(item, changed));
      namesCol.appendChild(row);
    }
    body.appendChild(namesCol);

    if (objects.length) {
      const objsCol = el("div", "vis-objects");
      objsCol.appendChild(el("div", "vis-colh", t("objects")));
      for (const obj of objects) {
        const old = prevObjects.get(obj.id);
        const isNew = prev !== null && !old;
        const boxEl = el("div", `vis-obj${isNew ? " changed" : ""}`);
        const objHead = el("div", "vis-obj-h");
        if (obj.kind) objHead.appendChild(el("span", "vis-kind", obj.kind));
        objHead.appendChild(el("span", "vis-no mono", String(numbers.get(obj.id) || "")));
        boxEl.appendChild(objHead);
        (obj.items || []).forEach((item, i) => {
          const before = old ? (old.items || [])[i] : undefined;
          const changed = prev !== null && (isNew || !sameSlot(before, item) || (before && before.key !== item.key));
          if (changed) changes += 1;
          const row = el("div", `vis-slotrow${changed ? " changed" : ""}`);
          row.append(el("span", "vis-key mono", item.key != null ? item.key : String(i)), slot(item, changed));
          boxEl.appendChild(row);
        });
        boxes.set(obj.id, boxEl);
        objsCol.appendChild(boxEl);
      }
      body.appendChild(objsCol);
    }

    /* The arrows are measured, not computed: the names and objects are ordinary boxes that wrap
       and stack with the page, and an overlay draws from each reference's dot to its object. A
       target to the right gets a plain curve; anything else (the stacked layout on a phone, an
       object pointing at another object) loops out along the right edge and comes in from
       there. A masked reference draws no arrow, because where it points is part of the answer. */
    const svg = svgEl("svg", { class: "vis-wires", "aria-hidden": "true", focusable: "false" });
    const markerId = `vis-wire-head-${id}`;
    const defs = svgEl("defs");
    const marker = svgEl("marker", {
      id: markerId, viewBox: "0 0 8 8", refX: 7, refY: 4,
      markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse",
    });
    marker.appendChild(svgEl("path", { d: "M0 0 L8 4 L0 8 z", class: "vis-arrowhead" }));
    defs.appendChild(marker);
    svg.appendChild(defs);
    body.appendChild(svg);
    node.appendChild(body);

    const after = (masked) => {
      if (typeof body.getBoundingClientRect !== "function") return;
      const base = body.getBoundingClientRect();
      if (!base.width) return;
      while (svg.lastChild && svg.lastChild !== defs) svg.removeChild(svg.lastChild);
      svg.setAttribute("width", base.width);
      svg.setAttribute("height", base.height);
      svg.setAttribute("viewBox", `0 0 ${base.width} ${base.height}`);
      let loops = 0;
      for (const ref of refs) {
        const target = boxes.get(ref.to);
        if (!target || (masked && ref.hidden)) continue;
        const a = ref.dot.getBoundingClientRect();
        const b = target.getBoundingClientRect();
        const sx = a.left + a.width / 2 - base.left, sy = a.top + a.height / 2 - base.top;
        const left = b.left - base.left, right = b.right - base.left, ty = b.top - base.top + 14;
        let d;
        if (left > sx + 12) {
          const dx = Math.max(16, (left - sx) / 2);
          d = `M${sx} ${sy} C${sx + dx} ${sy} ${left - dx} ${ty} ${left - 1} ${ty}`;
        } else {
          const mx = Math.min(base.width - 3, Math.max(sx, right) + 16 + 6 * loops);
          loops += 1;
          d = `M${sx} ${sy} C${mx} ${sy} ${mx} ${ty} ${right + 1} ${ty}`;
        }
        svg.appendChild(svgEl("path", { d, class: "vis-wire", "marker-end": `url(#${markerId})` }));
      }
    };
    return { node, changes, after };
  };
}

function summarizeState(numbers) {
  return (frame, prev) => {
    const objects = new Map((frame.objects || []).map((o) => [o.id, o]));
    const prevNames = new Map(((prev && prev.names) || []).map((s) => [`${s.scope || ""}\u0000${s.name}`, s]));
    const names = frame.names || [];
    const moved = prev ? names.filter((s) => !sameSlot(prevNames.get(`${s.scope || ""}\u0000${s.name}`), s)) : [];
    return (moved.length ? moved : names).slice(0, 4).map((s) => {
      const shown = s.ref != null && objects.has(s.ref) ? objectName(objects.get(s.ref), numbers) : short(s.value);
      return `${s.name} = ${shown}`;
    }).join(", ");
  };
}

export function mountState(host, spec, opts) {
  const frames = spec && spec.frames;
  if (!Array.isArray(frames) || !frames.length) return undefined;
  if (!frames.every((f) => f && Array.isArray(f.names) && f.names.length)) return undefined;
  const numbers = objectNumbers(frames);
  return mountFrames(host, spec, "state", opts || {}, { frames, origin: "written" },
    drawStateFrame(numbers), summarizeState(numbers));
}

// --- array: cells, their indices, and the names that point into them ----------------------------

function drawArrayFrame(frame, prev) {
  const node = el("div", "vis-ar");
  node.appendChild(caption(frame));
  const row = el("div", "vis-cells");
  const cells = frame.cells || [];
  const before = prev ? prev.cells || [] : null;
  const pointers = frame.pointers || [];
  const marks = new Set(frame.marks || []);
  const wasAt = new Map(((prev && prev.pointers) || []).map((p) => [p.name, p.index]));
  // One past the end is drawn only when a pointer stands there: it is a real position, and the
  // off-by-one this widget is for usually lives on it.
  const reach = pointers.reduce((m, p) => Math.max(m, p.index), -1);
  const count = reach >= cells.length ? cells.length + 1 : cells.length;
  // A past-the-end cell the frame before did not draw is a change like any other, so predict mode
  // blanks it with the pointer that put it there; otherwise the cell would give the answer away.
  const hadGhost = before !== null && before.length === cells.length
    && ((prev && prev.pointers) || []).some((p) => p.index === before.length);
  let changes = 0;
  for (let i = 0; i < count; i += 1) {
    const ghost = i >= cells.length;
    const changed = before !== null && (ghost ? !hadGhost : before[i] !== cells[i]);
    if (changed) changes += 1;
    const cls = ["vis-cell", changed && "changed", marks.has(i) && "mark", ghost && "ghost"].filter(Boolean);
    const cell = el("div", cls.join(" "));
    cell.appendChild(el("span", "vis-idx mono", String(i)));
    const value = el("span", "vis-box mono");
    if (ghost) value.appendChild(el("span", "vh", t("pastEnd")));
    else if (cells[i] === "") value.appendChild(el("span", "vh", t("emptyCell")));
    else value.appendChild(el("span", "vis-ink", cells[i]));
    cell.appendChild(value);
    const here = pointers.filter((p) => p.index === i);
    if (here.length) {
      const ptrs = el("span", "vis-ptrs");
      for (const p of here) {
        const moved = prev !== null && wasAt.get(p.name) !== p.index;
        if (moved) changes += 1;
        ptrs.appendChild(el("span", `vis-ptr mono${moved ? " changed" : ""}`, p.name));
      }
      cell.appendChild(ptrs);
    }
    row.appendChild(cell);
  }
  node.appendChild(row);
  return { node, changes };
}

function summarizeArray(frame) {
  const cells = frame.cells || [];
  const shown = cells.slice(0, 8).map((c) => short(c || "")).join(", ");
  const parts = [`[${shown}${cells.length > 8 ? ", …" : ""}]`];
  for (const p of (frame.pointers || []).slice(0, 4)) parts.push(`${p.name} = ${p.index}`);
  return parts.join(", ");
}

export function mountArray(host, spec, opts) {
  const frames = spec && spec.frames;
  if (!Array.isArray(frames) || !frames.length) return undefined;
  if (!frames.every((f) => f && Array.isArray(f.cells) && f.cells.length)) return undefined;
  return mountFrames(host, spec, "array", opts || {}, { frames, origin: "written" },
    drawArrayFrame, summarizeArray);
}

// --- flow: how the parts connect ---------------------------------------------------------------

/* Every number here sits on a 4px grid, and the boxes are sized from their CONTENT rather than
   fixed. A single BOX_W meant a column of `req` and `res` wasted two thirds of its width while
   `logger(req, res, next)` was wrapped to two lines and then truncated with an ellipsis -- in a
   diagram whose entire job is naming the parts. MIN_W keeps a one-word column from collapsing and
   MAX_W keeps one long label from pushing the whole picture into a horizontal scroll.

   CH is a measurement, not a guess: JetBrains Mono at 12px advances 7.2px per character, and every
   fallback in --mono is also a fixed-pitch face at roughly that ratio. It only decides how wide to
   draw the box, so being a little generous costs whitespace and never a clipped word. */
const BOX_H = 48, GAP_X = 56, GAP_Y = 20, PAD = 8;
const MIN_W = 96, MAX_W = 208, PAD_X = 14, CH = 7.2, MAX_LINES = 2;

function grid4(n) { return Math.max(4, Math.round(n / 4) * 4); }

/* How wide this column has to be: the narrowest it can get away with and still show every label
   in full. Estimating it from the label LENGTH does not work, because a two-line wrap breaks on
   word boundaries and words are not evenly sized -- `log 'Handler reached'` is 21 characters and
   needs 12 per line, not 11, because the break has to fall after `'Handler`. So ask `wrap` itself
   and shrink until it stops fitting. One definition of "fits", and it is the one that renders.

   The floor is the longest single word: `wrap` never breaks inside one, so going below that would
   trade an ellipsis for an overflow. Hitting MAX_W on a genuinely huge identifier is the one case
   that still overflows slightly, and that is the right way round -- a clipped name is unreadable
   where a name poking past its box is merely untidy. */
function fits(label, chars) {
  const lines = wrap(label, chars, MAX_LINES);
  return !lines[lines.length - 1].endsWith("\u2026");
}

function columnWidth(column) {
  const maxChars = Math.floor((MAX_W - PAD_X * 2) / CH);
  const minChars = Math.ceil((MIN_W - PAD_X * 2) / CH);
  let chars = minChars;
  for (const node of column) {
    const label = String(node.label == null ? "" : node.label);
    const longestWord = Math.min(maxChars,
      label.split(/\s+/).reduce((m, w) => Math.max(m, w.length), 0));
    const floor = Math.max(minChars, longestWord);
    let need = Math.min(Math.max(label.length, floor), maxChars);
    while (need > floor && fits(label, need - 1)) need -= 1;
    chars = Math.max(chars, need);
  }
  return Math.max(MIN_W, Math.min(MAX_W, grid4(chars * CH + PAD_X * 2)));
}

/* Layer each node one step past its deepest predecessor, so arrows read left to right. Cycles
   are possible in anything a model wrote, so the relaxation is capped at one pass per node and
   anything still unplaced lands in layer 0 rather than looping forever. */
function layerNodes(nodes, edges) {
  const layer = new Map(nodes.map((n) => [n.id, 0]));
  for (let pass = 0; pass < nodes.length; pass += 1) {
    let moved = false;
    for (const edge of edges) {
      if (edge.from === edge.to) continue;
      const want = layer.get(edge.from) + 1;
      if (want > layer.get(edge.to)) { layer.set(edge.to, want); moved = true; }
    }
    if (!moved) break;
  }
  const columns = [];
  for (const node of nodes) {
    const idx = layer.get(node.id) || 0;
    (columns[idx] = columns[idx] || []).push(node);
  }
  return columns.filter(Boolean);
}

const askPicture = () => t("askPicture");

export function mountFlow(host, spec, opts) {
  const nodes = spec && spec.nodes;
  const edges = (spec && spec.edges) || [];
  if (!Array.isArray(nodes) || !nodes.length) return;
  const { box } = shell(host, spec, "flow", opts, askPicture);

  const columns = layerNodes(nodes, edges);
  const tallest = Math.max(...columns.map((c) => c.length));
  const widths = columns.map(columnWidth);
  // An edge label sits in the gap between two columns, so the gap is as wide as the longest
  // label's plate and a little more. At the fixed GAP_X, "passes through" ran under the box it led
  // to and read as "asses through".
  const longest = edges.reduce((m, e) => Math.max(m, e && e.label ? String(e.label).length : 0), 0);
  const gapX = Math.max(GAP_X, grid4(longest * 6.3 + 10) + 16);
  const width = widths.reduce((a, w) => a + w, 0) + (columns.length - 1) * gapX + PAD * 2;
  const height = tallest * BOX_H + (tallest - 1) * GAP_Y + PAD * 2;

  const svg = svgEl("svg", {
    viewBox: `0 0 ${width} ${height}`, class: "vis-svg", role: "img",
    "aria-label": spec.title || t("picture"),
  });

  const markerId = `vis-arrow-${++instances}`;
  const defs = svgEl("defs");
  const marker = svgEl("marker", {
    id: markerId, viewBox: "0 0 8 8", refX: 7, refY: 4,
    markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse",
  });
  marker.appendChild(svgEl("path", { d: "M0 0 L8 4 L0 8 z", class: "vis-arrowhead" }));
  defs.appendChild(marker);
  svg.appendChild(defs);

  const at = new Map();
  let cx = PAD;
  columns.forEach((column, ci) => {
    const colH = column.length * BOX_H + (column.length - 1) * GAP_Y;
    column.forEach((node, ri) => {
      const y = PAD + (height - PAD * 2 - colH) / 2 + ri * (BOX_H + GAP_Y);
      at.set(node.id, { x: cx, y, w: widths[ci] });
    });
    cx += widths[ci] + gapX;
  });

  /* Edges first so a box always sits on top of its own arrows.

     Labels used to go at the bezier's midpoint and nowhere else, so two edges spanning the same
     pair of columns printed one word on top of another -- and "next() triggers" over "calls" is
     unreadable in exactly the diagram that was drawn to explain the difference. Each label now
     takes the first free slot in a 15px ladder at its own x, and sits on a plate so it reads over
     the curve it belongs to rather than through it. */
  const taken = [];
  for (const edge of edges) {
    const a = at.get(edge.from), b = at.get(edge.to);
    if (!a || !b) continue;
    const x1 = a.x + a.w, y1 = a.y + BOX_H / 2;
    const x2 = b.x, y2 = b.y + BOX_H / 2;
    const mid = (x1 + x2) / 2;
    svg.appendChild(svgEl("path", {
      d: `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`,
      class: "vis-edge", "marker-end": `url(#${markerId})`,
    }));
    if (!edge.label) continue;
    let ly = (y1 + y2) / 2 - 7;
    while (taken.some((t) => Math.abs(t.x - mid) < 40 && Math.abs(t.y - ly) < 13)) ly -= 15;
    taken.push({ x: mid, y: ly });
    const label = String(edge.label);
    const w = grid4(label.length * 6.3 + 10);
    svg.appendChild(svgEl("rect", {
      x: mid - w / 2, y: ly - 10, width: w, height: 14, rx: 4, class: "vis-edge-plate",
    }));
    const text = svgEl("text", { x: mid, y: ly, class: "vis-edge-t", "text-anchor": "middle" });
    text.textContent = label;
    svg.appendChild(text);
  }

  /* ONE FOCAL BOX AT MOST. Every node rendered identically, so a six-box diagram said nothing
     about which box the step is actually about -- the reader has to find that in the prose and
     carry it back. `focus` is a field the server caps at one (services/visuals.py::_flow), so this
     cannot become a diagram where everything is emphasised and therefore nothing is. */
  for (const node of nodes) {
    const pos = at.get(node.id);
    if (!pos) continue;
    const focal = node.focus === true;
    svg.appendChild(svgEl("rect", {
      x: pos.x, y: pos.y, width: pos.w, height: BOX_H, rx: 10,
      class: focal ? "vis-node focus" : "vis-node",
    }));
    const lines = wrap(node.label, Math.floor((pos.w - PAD_X * 2) / CH), MAX_LINES);
    lines.forEach((line, i) => {
      const text = svgEl("text", {
        x: pos.x + pos.w / 2,
        y: pos.y + BOX_H / 2 + (i - (lines.length - 1) / 2) * 13 + 4,
        class: focal ? "vis-node-t focus" : "vis-node-t", "text-anchor": "middle",
      });
      text.textContent = line;
      svg.appendChild(text);
    });
  }

  // The picture scales to its box, but never below 85% of the size it was drawn at, where a 10.5px
  // edge label is still readable: past that it scrolls sideways inside its own box. Set through
  // the style object, which no content policy blocks, because the floor depends on the drawing.
  if (svg.style) svg.style.minWidth = `${Math.max(280, Math.round(width * 0.85))}px`;
  const scroll = el("div", "vis-scroll");
  scroll.appendChild(svg);
  box.appendChild(scroll);
  keyboardScroll(scroll, spec.title || t("picture"));
}

/* A box that scrolls sideways is a stop on the Tab key while it scrolls, so a keyboard can reach
   what is past its edge, and it gives the stop back when the picture fits. Browsers differ on
   whether a scroller can take focus by itself, so this sets it rather than assuming it. */
function keyboardScroll(scroll, label) {
  if (typeof ResizeObserver !== "function") return;
  const fit = () => {
    if (scroll.scrollWidth > scroll.clientWidth + 1) {
      scroll.tabIndex = 0;
      scroll.setAttribute("role", "group");
      scroll.setAttribute("aria-label", label);
    } else {
      scroll.removeAttribute("tabindex");
      scroll.removeAttribute("role");
      scroll.removeAttribute("aria-label");
    }
  };
  new ResizeObserver(fit).observe(scroll);
}

// --- compare: before and after ------------------------------------------------------------------

const STATUS_MARK = { same: "", changed: "~", added: "+", removed: "−" };

export function mountCompare(host, spec, opts) {
  const rows = spec && spec.rows;
  if (!Array.isArray(rows) || !rows.length) return;
  const { box } = shell(host, spec, "compare", opts, askPicture);

  const table = el("div", "vis-cmp");
  if (spec.left_label || spec.right_label) {
    const head = el("div", "vis-cmp-row head");
    head.append(
      el("span", "vis-cmp-mark", ""),
      el("span", "vis-cmp-cell mono", spec.left_label || ""),
      el("span", "vis-cmp-cell mono", spec.right_label || ""),
    );
    table.appendChild(head);
  }
  for (const row of rows) {
    const status = STATUS_MARK[row.status] === undefined ? "same" : row.status;
    const line = el("div", `vis-cmp-row ${status}`);
    line.append(
      el("span", "vis-cmp-mark mono", STATUS_MARK[status]),
      el("span", "vis-cmp-cell mono", row.left || ""),
      el("span", "vis-cmp-cell mono", row.right || ""),
    );
    table.appendChild(line);
  }
  box.appendChild(table);
}

// --- table: a small reference grid ---------------------------------------------------------------

export function mountTable(host, spec, opts) {
  const headers = spec && spec.headers;
  const rows = spec && spec.rows;
  if (!Array.isArray(headers) || !headers.length || !Array.isArray(rows) || !rows.length) return;
  const { box } = shell(host, spec, "table", opts, askPicture);

  // A real <table>, because this IS tabular data: it gets row/column semantics for a screen
  // reader for free, which a grid of divs would have to reconstruct with ARIA and usually does
  // not. Every string still lands through textContent (see el), never as markup.
  const table = el("table", "vis-table");
  const thead = document.createElement("thead");
  const hrow = document.createElement("tr");
  for (const head of headers) {
    const th = document.createElement("th");
    th.textContent = head == null ? "" : String(head);
    hrow.appendChild(th);
  }
  thead.appendChild(hrow);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const tr = document.createElement("tr");
    for (let i = 0; i < headers.length; i += 1) {
      const td = document.createElement("td");
      td.className = "mono";
      td.textContent = row[i] == null ? "" : String(row[i]);
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  box.appendChild(table);
}

// --- map: a repository's folders and the imports between them ----------------------------------

/* THE PAGE DRAWS A MAP THE SERVER BUILT, AND NO MODEL EVER WRITES ONE. `codemap.build` reads the
   repository's own import lines (agent/codemap.py, byte-identical in control-plane/app/services/),
   so `map` is in services/visuals.py::PAGE_WIDGETS and never in WIDGETS, and no prompt names it: a
   spec a model writes with this widget is refused as unknown. It is still drawn with textContent
   only and capped here, the second lock, because a renderer cannot tell where a spec came from.

   Folders are boxes, grouped under the top folder they sit in. Choosing one (a click, Enter or
   Space) marks the folders it imports from (a heavier line) and the folders that import it (a
   dashed line), draws those arrows and opens what it holds: the files other files import most,
   and where each one's imports go. The pressed box takes a heavier frame, never the checked ink,
   which is for checked work (DESIGN.md). The whole map is one Tab stop: the arrow keys move the
   choice from box to box as they move the stepper from frame to frame (left and right in reading
   order, up and down to the box drawn above or below), Home and End go to the first and the last,
   and Escape lets go, so a second Escape reaches whatever holds the map, such as an overlay.

   A MAP STEP DRAWS THE SAME MAP IN FIND MODE (`opts.find`, services/map_step.py). The learner is
   looking for the folder that holds something, so the map starts as folder names only: no counts,
   no arrows and none of the lists below it, which name the busiest files. A folder shows what it
   holds once it is opened, opened folders stay open (`find.visited`, kept by the page), and the
   opened folder carries the one control that answers, `find.onPick`. A folder already chosen and
   ruled out (`find.missed`) is struck through and says so where that control was. The answer
   never reaches the page: the server grades the pick. */
const MAP_CAPS = { nodes: 24, edges: 40, files: 8, imports: 6, entries: 8, hot: 8, loops: 5, loopLen: 6 };
const MAP_ROLES = {
  source: "roleSource", tests: "roleTests", docs: "roleDocs", examples: "roleExamples",
  scripts: "roleScripts", config: "roleConfig", migrations: "roleMigrations", pages: "rolePages",
  assets: "roleAssets", data: "roleData", other: "roleOther",
};
const MAP_KINDS = { declared: "kindDeclared", main: "kindMain", name: "kindName" };
const NET_STATES = { reached: "netRead", unreachable: "netUnreachable", not_attempted: "netNotTried",
  "seen-only": "netSeen" };
const NET_ORDER = ["reached", "unreachable", "not_attempted", "seen-only"];

const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const count = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};
const plural = (n, one, many) => (n === 1 ? t(one) : t(many, { count: n }));
const roleOf = (node) => (own(MAP_ROLES, node.role) ? node.role : "other");
const stateOf = (node) => (own(NET_STATES, node.state) ? node.state : "not_attempted");
const strings = (list) => (Array.isArray(list) ? list.filter((x) => typeof x === "string" && x) : []);

/* A NETWORK LESSON'S TOPOLOGY AS A MAP (agent/tutor.py `topology_from_evidence`): a box for each
   device and each neighbour a device reported, a line for each link a reading showed. The graph
   arrives ALREADY REMAPPED, documentation ranges and private AS numbers, and the remap table is
   never part of it; this reads only the nodes, the links and the list of what no reading showed,
   so nothing else the session holds can reach the picture. The devices that were read come first,
   so a network past the map's box limit loses neighbours, never a device. */
export function topologyMap(topology) {
  const src = topology && typeof topology === "object" ? topology : {};
  const text = (v) => (typeof v === "string" ? v : "");
  const nodes = (Array.isArray(src.nodes) ? src.nodes : [])
    .filter((n) => n && typeof n.id === "string" && n.id)
    .map((n) => ({ id: n.id, label: text(n.label) || n.id, platform: text(n.platform),
      state: text(n.state), router_id: text(n.router_id), addresses: strings(n.addresses) }))
    .sort((a, b) => NET_ORDER.indexOf(stateOf(a)) - NET_ORDER.indexOf(stateOf(b)));
  const edges = (Array.isArray(src.links) ? src.links : [])
    .filter((l) => l && typeof l.a === "string" && typeof l.b === "string")
    .map((l) => ({ from: l.a, to: l.b, protocol: text(l.protocol), state: text(l.state) }));
  return { kind: "network", nodes, edges, unknown: strings(src.unknown) };
}
const hasClass = (node, cls) => String((node && node.className) || "").split(/\s+/).includes(cls);

export function mountMap(host, spec, opts) {
  const options = opts || {};
  const nodes = (spec && Array.isArray(spec.nodes) ? spec.nodes : [])
    .filter((n) => n && typeof n.id === "string" && n.id).slice(0, MAP_CAPS.nodes);
  if (!nodes.length) return undefined;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges = (Array.isArray(spec.edges) ? spec.edges : [])
    .filter((e) => e && byId.has(e.from) && byId.has(e.to) && e.from !== e.to)
    .slice(0, MAP_CAPS.edges);
  const name = spec.name ? String(spec.name) : "";
  // A network map (`topologyMap`) names devices, not folders: no slash, and the box's own label.
  const net = spec.kind === "network";
  const folder = (id) => (net ? String((byId.get(id) || {}).label || id)
    : id === "." ? (name || ".") : `${id}/`);
  let chosen = null;
  const find = options.find && typeof options.find === "object" ? options.find : null;
  const known = (list) => (Array.isArray(list) ? list.filter((id) => byId.has(id)) : []);
  const seen = new Set(find ? known(find.visited) : []);
  const missed = new Set(find ? known(find.missed) : []);
  missed.forEach((id) => seen.add(id));

  // A page that puts the map in an overlay gives the overlay its title and passes `title: false`.
  const title = options.title === false ? "" : net ? t("netTitle") : t("mapTitle", { name: name || "." });
  const { box } = shell(host, { title }, "map", options, () => (net
    ? (chosen ? t("askNet", { device: folder(chosen) }) : t("askNetNone"))
    : (chosen ? t("askMap", { folder: folder(chosen) }) : t("askMapNone"))));
  box.appendChild(el("p", "vis-note vis-map-note", find ? t("findNote") : net ? t("netNote")
    : t("mapNote", { read: count(spec.read), files: count(spec.files) })));

  // The boxes, one group per top folder; a group keeps the place of its biggest box, which is the
  // server's order. The arrow keys follow the boxes as they are drawn, so the order is the DOM's.
  const body = el("div", "vis-map-body");
  const grid = el("div", "vis-map-grid");
  const groups = new Map();
  for (const node of nodes) {
    const g = !net && typeof node.group === "string" && node.group ? node.group : node.id;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(node);
  }
  const buttons = new Map();
  const cues = new Map();
  const metas = new Map();
  const order = [];
  // A box's count and kind; in find mode only once the folder has been opened.
  const fillMeta = (node) => {
    const meta = metas.get(node.id);
    meta.textContent = "";
    if (find && !seen.has(node.id)) return;
    if (net) {
      if (node.platform) meta.append(el("span", "mono", node.platform));
      meta.append(el("span", "vis-map-role", t(NET_STATES[stateOf(node)])));
      return;
    }
    meta.append(el("span", "", plural(count(node.files), "mapFileOne", "mapFiles")),
      el("span", "vis-map-role", t(MAP_ROLES[roleOf(node)])));
  };
  for (const [g, members] of groups) {
    const section = el("div", "vis-map-group");
    section.setAttribute("role", "group");
    section.setAttribute("aria-label", folder(g));
    if (members.length > 1 || members[0].id !== g) {
      section.appendChild(el("div", "vis-map-gh mono", folder(g)));
    }
    for (const node of members) {
      const b = el("button", "vis-map-node");
      b.type = "button";
      b.tabIndex = -1;
      b.setAttribute("data-node", node.id);
      b.setAttribute("aria-pressed", "false");
      b.appendChild(el("span", "vis-map-name mono",
        net || node.id === "." ? folder(node.id) : `${String(node.label || node.id)}/`));
      const meta = el("span", "vis-map-meta");
      metas.set(node.id, meta);
      fillMeta(node);
      b.appendChild(meta);
      const cue = el("span", "vh", "");
      b.appendChild(cue);
      cues.set(node.id, cue);
      b.onclick = () => choose(chosen === node.id ? null : node.id);
      buttons.set(node.id, b);
      order.push(node.id);
      section.appendChild(b);
    }
    grid.appendChild(section);
  }
  body.appendChild(grid);

  const svg = svgEl("svg", { class: "vis-wires", "aria-hidden": "true", focusable: "false" });
  const markerId = `vis-map-head-${++instances}`;
  const defs = svgEl("defs");
  const marker = svgEl("marker", {
    id: markerId, viewBox: "0 0 8 8", refX: 7, refY: 4,
    markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse",
  });
  marker.appendChild(svgEl("path", { d: "M0 0 L8 4 L0 8 z", class: "vis-arrowhead" }));
  defs.appendChild(marker);
  svg.appendChild(defs);
  body.appendChild(svg);
  box.appendChild(body);

  const detail = el("div", "vis-map-detail");
  box.appendChild(detail);

  // A folder named in a list is a button that chooses it, so the drill-down and the facts below
  // are a way around the map and not only a description of it.
  const chip = (text, nodeId, extra) => {
    const live = byId.has(nodeId);
    const c = el(live ? "button" : "span", "vis-map-chip");
    if (live) {
      c.type = "button";
      c.onclick = () => choose(nodeId, true);
    }
    c.appendChild(el("span", "mono", text));
    if (extra) c.appendChild(el("span", "vis-map-w", extra));
    return c;
  };
  // `[id, weight]` pairs: an import count, or on a network map the link's protocol and state.
  const relRow = (label, pairs) => {
    const row = el("div", "vis-map-rel");
    row.appendChild(el("span", "vis-colh", label));
    const list = el("div", "vis-map-chips");
    if (!pairs.length) list.appendChild(el("span", "vis-map-none", t("mapNone")));
    for (const [id, weight] of pairs) {
      list.appendChild(chip(folder(id), id,
        net ? weight : plural(count(weight), "mapWeightOne", "mapWeight")));
    }
    row.appendChild(list);
    return row;
  };

  // In find mode an opened folder's facts and its answer button sit right under its box, where the
  // eye already is, and not under a map that can run several screens long; Tab goes from the box
  // straight to the answer button. With nothing open, the hint goes back under the map.
  function placeDetail() {
    if (!find) return;
    const b = chosen ? buttons.get(chosen) : null;
    if (b && typeof b.after === "function") b.after(detail);
    else box.appendChild(detail);
  }

  function renderDetail() {
    detail.textContent = "";
    if (!chosen) {
      detail.appendChild(el("p", "vis-map-hint", t(find ? "findHint" : net ? "netHint" : "mapHint")));
      return;
    }
    const node = byId.get(chosen);
    if (net) {
      const head = el("div", "vis-map-dhead");
      head.appendChild(el("span", "vis-map-dh mono", folder(chosen)));
      if (node.platform) head.appendChild(el("span", "vis-map-dmeta mono", node.platform));
      head.appendChild(el("span", "vis-map-dmeta", t(NET_STATES[stateOf(node)])));
      if (node.router_id) head.appendChild(el("span", "vis-map-dmeta", t("netRouterId", { id: node.router_id })));
      detail.appendChild(head);
      detail.appendChild(relRow(t("netLinks"), edges
        .filter((e) => e.from === chosen || e.to === chosen)
        .map((e) => [e.from === chosen ? e.to : e.from, [e.protocol, e.state].filter(Boolean).join(" ")])));
      const addresses = strings(node.addresses).slice(0, MAP_CAPS.files);
      if (addresses.length) {
        const row = el("div", "vis-map-rel");
        row.appendChild(el("span", "vis-colh", t("netAddresses")));
        const list = el("div", "vis-map-chips");
        for (const a of addresses) list.appendChild(el("code", "vis-map-imp mono", a));
        row.appendChild(list);
        detail.appendChild(row);
      }
      return;
    }
    const head = el("div", "vis-map-dhead");
    head.appendChild(el("span", "vis-map-dh mono", folder(chosen)));
    const facts = [plural(count(node.files), "mapFileOne", "mapFiles"), t(MAP_ROLES[roleOf(node)])];
    if (count(node.folded)) facts.push(plural(count(node.folded), "mapFoldedOne", "mapFolded"));
    for (const fact of facts) head.appendChild(el("span", "vis-map-dmeta", fact));
    for (const lang of (Array.isArray(node.langs) ? node.langs : []).slice(0, 2)) {
      head.appendChild(el("span", "vis-map-dmeta mono", String(lang)));
    }
    detail.appendChild(head);
    if (find && missed.has(chosen)) {
      // Ruled out: a line that says so, not a control that does nothing.
      detail.appendChild(el("p", "vis-map-missed", t("findMissed")));
    } else if (find) {
      const pick = el("button", "btn vis-map-pick", t("findChoose"));
      pick.type = "button";
      pick.setAttribute("data-busy", "");
      const id = chosen;
      if (typeof find.onPick !== "function") pick.disabled = true;
      else pick.onclick = () => find.onPick(id);
      detail.appendChild(pick);
    } else {
      detail.appendChild(relRow(t("importsFrom"),
        edges.filter((e) => e.from === chosen).map((e) => [e.to, e.weight])));
      detail.appendChild(relRow(t("importedBy"),
        edges.filter((e) => e.to === chosen).map((e) => [e.from, e.weight])));
    }
    const files = (Array.isArray(node.top) ? node.top : [])
      .filter((f) => f && typeof f.path === "string").slice(0, MAP_CAPS.files);
    if (!files.length) return;
    detail.appendChild(el("div", "vis-colh vis-map-fh", t("keyFiles")));
    const list = el("ul", "vis-map-files");
    for (const file of files) {
      const item = el("li", "vis-map-file");
      const line = el("div", "vis-map-fline");
      line.appendChild(el("code", "vis-map-path mono", file.path));
      if (count(file.in)) line.appendChild(el("span", "vis-map-w", plural(count(file.in), "fileInOne", "fileIn")));
      item.appendChild(line);
      const imports = find ? [] : (Array.isArray(file.imports) ? file.imports : [])
        .filter((p) => typeof p === "string").slice(0, MAP_CAPS.imports);
      if (imports.length) {
        const row = el("div", "vis-map-imps");
        row.appendChild(el("span", "vis-map-k", t("fileImports")));
        for (const path of imports) row.appendChild(el("code", "vis-map-imp mono", path));
        item.appendChild(row);
      }
      list.appendChild(item);
    }
    detail.appendChild(list);
  }

  // Where the code starts, what the rest leans on, and the loops: the facts a learner asks first.
  const foot = el("div", "vis-map-foot");
  const factRow = (label, items) => {
    if (!items.length) return;
    const row = el("div", "vis-map-fact");
    row.appendChild(el("span", "vis-colh", label));
    const list = el("div", "vis-map-chips");
    items.forEach((item) => list.appendChild(item));
    row.appendChild(list);
    foot.appendChild(row);
  };
  if (net) {
    factRow(t("netUnknown"), strings(spec.unknown).slice(0, MAP_CAPS.entries).map((u) => chip(u, null)));
  }
  factRow(t("mapStarts"), (Array.isArray(spec.entries) ? spec.entries : [])
    .filter((e) => e && typeof e.path === "string").slice(0, MAP_CAPS.entries)
    .map((e) => chip(e.path, e.node, own(MAP_KINDS, e.kind) ? t(MAP_KINDS[e.kind]) : "")));
  factRow(t("mapHot"), (Array.isArray(spec.hotspots) ? spec.hotspots : [])
    .filter((h) => h && typeof h.path === "string").slice(0, MAP_CAPS.hot)
    .map((h) => chip(h.path, h.node, plural(count(h.fan_in), "fileInOne", "fileIn"))));
  factRow(t("mapLoops"), (Array.isArray(spec.cycles) ? spec.cycles : [])
    .filter((c) => Array.isArray(c) && c.length > 1 && c.length <= MAP_CAPS.loopLen
      && c.every((p) => typeof p === "string"))
    .slice(0, MAP_CAPS.loops)
    .map((loop) => {
      // a.py imports b.py imports a.py: the chevrons are for the eye, the word for a screen reader
      const line = el("span", "vis-map-loop");
      loop.concat([loop[0]]).forEach((path, i) => {
        if (i) {
          line.appendChild(icon("forward"));
          line.appendChild(el("span", "vh", ` ${t("fileImports")} `));
        }
        line.appendChild(el("code", "mono", path));
      });
      return line;
    }));
  if (foot.children.length && !find) box.appendChild(foot);

  const rectOf = (id, base) => {
    const r = buttons.get(id).getBoundingClientRect();
    return { l: r.left - base.left, r: r.right - base.left, t: r.top - base.top, b: r.bottom - base.top };
  };

  /* The arrows are measured, not computed, as in the state picture: the boxes wrap with the page,
     so an overlay draws from the chosen box to each folder it imports from, and from each folder
     that imports it. It lies under the boxes, and each arrow keeps to the gaps between them: two
     boxes in different columns are joined side to side through the gap between those columns,
     and two in one column by a loop out along their right edge, as the state picture loops on a
     phone. Only the chosen box's arrows are drawn: all of them at once is a tangle. */
  function drawWires() {
    while (svg.lastChild && svg.lastChild !== defs) svg.removeChild(svg.lastChild);
    if (!chosen || find || typeof body.getBoundingClientRect !== "function") return;
    const base = body.getBoundingClientRect();
    if (!base.width) return;
    svg.setAttribute("width", base.width);
    svg.setAttribute("height", base.height);
    svg.setAttribute("viewBox", `0 0 ${base.width} ${base.height}`);
    const wire = (from, to, cls, head = true) => {
      const a = rectOf(from, base), b = rectOf(to, base);
      const ay = (a.t + a.b) / 2, by = (b.t + b.b) / 2;
      let d;
      if (b.l > a.r || a.l > b.r) {
        const right = b.l > a.r;
        const x1 = right ? a.r : a.l, x2 = right ? b.l - 1 : b.r + 1;
        const mid = (x1 + x2) / 2;
        d = `M${x1} ${ay} C${mid} ${ay} ${mid} ${by} ${x2} ${by}`;
      } else {
        const x1 = a.r, x2 = b.r + 1;
        const out = Math.max(x1, x2) + Math.min(20, 8 + Math.abs(by - ay) / 30);
        d = `M${x1} ${ay} C${out} ${ay} ${out} ${by} ${x2} ${by}`;
      }
      svg.appendChild(svgEl("path", head ? { d, class: cls, "marker-end": `url(#${markerId})` }
        : { d, class: cls }));
    };
    for (const e of edges) {
      // A link has no direction: a line from the chosen device, with no head.
      if (net) {
        if (e.from === chosen || e.to === chosen) wire(chosen, e.from === chosen ? e.to : e.from, "vis-wire", false);
        continue;
      }
      if (e.from === chosen) wire(chosen, e.to, "vis-wire");
      else if (e.to === chosen) wire(e.from, chosen, "vis-wire in");
    }
  }

  function choose(id, focus) {
    chosen = id && byId.has(id) ? id : null;
    if (find && chosen && !seen.has(chosen)) {
      seen.add(chosen);
      fillMeta(byId.get(chosen));
      if (typeof find.onVisit === "function") find.onVisit([...seen]);
    }
    for (const [nid, b] of buttons) {
      const on = nid === chosen;
      const linked = net && Boolean(chosen)
        && edges.some((e) => (e.from === chosen && e.to === nid) || (e.to === chosen && e.from === nid));
      const to = !find && (net ? linked
        : Boolean(chosen) && edges.some((e) => e.from === chosen && e.to === nid));
      const from = !find && !net && Boolean(chosen) && edges.some((e) => e.to === chosen && e.from === nid);
      setClass(b, "on", on);
      setClass(b, "to", to);
      setClass(b, "from", from);
      setClass(b, "missed", missed.has(nid));
      b.setAttribute("aria-pressed", String(on));
      b.tabIndex = nid === (chosen || order[0]) ? 0 : -1;
      cues.get(nid).textContent = find
        ? (missed.has(nid) ? t("findMissed") : seen.has(nid) ? t("findSeen") : "")
        : net ? (linked ? t("netLinked") : "")
        : to && from ? t("relBoth") : to ? t("relTo") : from ? t("relFrom") : "";
    }
    if (focus && chosen && typeof buttons.get(chosen).focus === "function") buttons.get(chosen).focus();
    renderDetail();
    placeDetail();
    drawWires();
    if (typeof options.onChoose === "function") options.onChoose(chosen);
  }

  // Up and down go to the nearest box drawn above or below, by the boxes as they are laid out;
  // with nothing measured (no layout yet) they move through the order as left and right do.
  function vertical(from, dir) {
    if (typeof body.getBoundingClientRect !== "function") return null;
    const base = body.getBoundingClientRect();
    const a = rectOf(from, base);
    const ax = (a.l + a.r) / 2;
    let best = null, bestScore = Infinity;
    for (const id of order) {
      if (id === from) continue;
      const b = rectOf(id, base);
      const gap = dir > 0 ? b.t - a.b : a.t - b.b;
      if (gap < -1) continue;
      const score = Math.max(0, gap) * 4 + Math.abs((b.l + b.r) / 2 - ax);
      if (score < bestScore) { best = id; bestScore = score; }
    }
    return best;
  }

  box.onkeydown = (e) => {
    if (e.key === "Escape") {
      if (!chosen) return;
      choose(null);
      const first = buttons.get(order[0]);
      if (hasClass(e.target, "vis-map-node") && typeof first.focus === "function") first.focus();
      if (e.stopPropagation) e.stopPropagation();
      if (e.preventDefault) e.preventDefault();
      return;
    }
    if (!hasClass(e.target, "vis-map-node")) return;
    const at = order.indexOf(e.target.getAttribute("data-node"));
    if (at < 0) return;
    let next = null;
    if (e.key === "ArrowRight") next = order[Math.min(order.length - 1, at + 1)];
    else if (e.key === "ArrowLeft") next = order[Math.max(0, at - 1)];
    else if (e.key === "ArrowDown") next = vertical(order[at], 1) || order[Math.min(order.length - 1, at + 1)];
    else if (e.key === "ArrowUp") next = vertical(order[at], -1) || order[Math.max(0, at - 1)];
    else if (e.key === "Home") next = order[0];
    else if (e.key === "End") next = order[order.length - 1];
    else return;
    choose(next, true);
    if (e.preventDefault) e.preventDefault();
  };

  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => {
      if (box.isConnected === false) { ro.disconnect(); return; }
      drawWires();
    });
    ro.observe(body);
  }
  if (typeof document !== "undefined" && document.fonts && document.fonts.ready) {
    document.fonts.ready.then(drawWires, () => {});
  }

  choose(options.choose || null);
  return {
    choose: (id) => choose(id),
    // A pick the server ruled out: struck through, and its control says so.
    miss: (id) => {
      if (!byId.has(id)) return;
      missed.add(id);
      seen.add(id);
      choose(chosen);
    },
  };
}

/* Keyed exactly as `widget` arrives from the server, so study.js can spread this straight into
   DEMOS and a spec names its own renderer. Adding a widget is a deliberate act in two files:
   here and services/visuals.py, in WIDGETS when a model may write it, in PAGE_WIDGETS when only
   the server builds it (the map). */
export const VISUALS = { trace: mountTrace, state: mountState, array: mountArray, flow: mountFlow, compare: mountCompare, table: mountTable, map: mountMap };
