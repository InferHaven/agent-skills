/* CodeTrain — Python runtime worker (classic worker).
   Loads Pyodide (WASM) from CDN once, runs the user's code + optional test cases,
   and posts back stdout/stderr and per-case results. Runs in a worker sandbox:
   no DOM, no access to the page. This is the user's own code in their browser. */

const PYODIDE_CDN = "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/";
let pyReady = null;

// Show the learner only their own frames + the final error. Keep every "your code"
// frame (so user-defined functions still show), collapse runs of library/internal frames
// (stdlib zip, site-packages, frozen importlib) into one note, and keep the error text.
function cleanTrace(msg) {
  const raw = String(msg).split("\n").map((l) =>
    l.replace(/File "<exec>"/g, 'File "your code"').replace(/File "<unknown>"/g, 'File "your code"'));
  const start = raw.findIndex((l) => l.includes('File "your code"'));
  const lines = start >= 0 ? raw.slice(start) : raw;
  const out = start >= 0 ? ["Traceback (most recent call last):"] : [];
  let collapsed = false;
  for (let k = 0; k < lines.length; k++) {
    const l = lines[k];
    const isFrame = /^\s*File "/.test(l);
    const isLib = isFrame && /File "(\/lib\/|[^"]*\.zip|[^"]*site-packages|<frozen)/.test(l);
    if (isLib) {
      if (!collapsed) { out.push("  … (inside a library)"); collapsed = true; }
      // skip the frame's source line too (indented, not a File line, not the exception)
      const nxt = lines[k + 1];
      if (nxt && !/^\s*File "/.test(nxt) && !/^\S+(Error|Exception|Warning):/.test(nxt.trim())) k++;
      continue;
    }
    collapsed = false;
    out.push(l);
  }
  return out.join("\n").trim();
}

function ready(post) {
  if (!pyReady) {
    post({ type: "status", msg: "loading Python runtime…" });
    importScripts(PYODIDE_CDN + "pyodide.js");
    pyReady = loadPyodide({ indexURL: PYODIDE_CDN });
  }
  return pyReady;
}

// First module name from a "No module named 'x'" error, if any.
function missingModule(msg) {
  const m = /No module named '([\w.]+)'/.exec(String(msg));
  return m ? m[1].split(".")[0] : null;
}

// Run the learner's code, transparently fetching any libraries they import:
// loadPackagesFromImports covers everything bundled with Pyodide (requests, numpy,
// pandas, …); if a pure-Python package is still missing, fall back to micropip.
async function runWithAutoImports(py, ns, code, post) {
  try { post({ type: "status", msg: "loading libraries…" }); await py.loadPackagesFromImports(code); }
  catch (e) { /* best effort — running will surface a real import error below */ }
  try {
    await py.runPythonAsync(code, { globals: ns });
    return null;
  } catch (err) {
    const raw = String((err && err.message) || err);
    const mod = missingModule(raw);
    if (!mod) return cleanTrace(raw);
    try {
      post({ type: "status", msg: `installing ${mod}…` });
      await py.loadPackage("micropip");
      const micropip = py.pyimport("micropip");
      await micropip.install(mod);
      await py.runPythonAsync(code, { globals: ns });
      return null;
    } catch (err2) {
      return cleanTrace(String((err2 && err2.message) || err2));
    }
  }
}

// ONE NAMESPACE PER RUN, AND THIS IS LOAD-BEARING.
//
// `runPythonAsync(code)` with no `globals` executes in `pyodide.globals`, which is ONE namespace
// for the whole life of the worker: every Run, every step, every lesson in that tab. Anything a
// learner binds leaks into every later run, BUILTINS INCLUDED, and the traceback then points at
// code that is correct.
//
// Measured: a learner whose earlier run left `dict` bound to a dict INSTANCE wrote a textbook
// `class CaseInsensitiveDict(dict):` and got `TypeError: dict expected at most 1 argument, got 3`
// on line 1. Python resolves a class's metaclass from `type(base)`, so with a dict instance as
// the base the metaclass IS `dict`, and `__build_class__` calls `dict(name, bases, namespace)`.
// Three arguments. Nothing in the file they were looking at could explain it, and the tutor
// reviewing the turn guessed -- reasonably and wrongly -- that we were running a different file.
//
// So each message gets a throwaway namespace. Built in Python rather than with
// `pyodide.globals.get("dict")()` because it needs `__name__` seeded: a bare dict has none, and
// `if __name__ == "__main__":` would raise NameError instead of being false.
function freshNamespace(py) {
  return py.runPython("dict(__name__='__main__')");
}

// A LAST LINE WITH NO NEWLINE BELONGS TO ITS OWN RUN. The batched handlers hand on a line when its
// newline is written, so a run whose last output was `print(x, end="")` lost that line: it waited
// in Pyodide's buffer and was printed at the start of the NEXT run, in front of output it had
// nothing to do with. Python's own flush() does not reach the batched handler; an fsync of the
// descriptor does (measured on Pyodide 0.26.4, 2026-10-11). It runs in the run's own namespace,
// thrown away after, and a flush that fails never fails the run.
const FLUSH_STREAMS = "import os as __os, sys as __sys\n__sys.stdout.flush()\n__sys.stderr.flush()\n"
  + "__os.fsync(1)\n__os.fsync(2)";
function flushStreams(py, ns) {
  try { py.runPython(FLUSH_STREAMS, { globals: ns }); } catch (e) { /* the run's result stands */ }
}

// A TRACE OF THE LEARNER'S OWN RUN, for a lesson picture that names variables to watch
// (visuals.js mountTrace). The code runs under sys.settrace and every change to a watched name
// becomes one frame: the line that just ran, the source of that line and the values after it.
// Only the learner's own frames are followed (the compiled file name), so library internals cost
// nothing and show nothing.
//
// It is bounded four ways, because it runs code the learner wrote: 24 frames (a written trace's
// cap), 20,000 line events (a loop that never changes a watched name still ends), 3 seconds (the
// worker takes one message at a time, so a Run pressed meanwhile waits for the trace), and the
// run's timeout in runner.js. Hitting a bound stops the run there and says so (`truncated`).
//
// The harness has a namespace of its own and the learner's code runs in another, fresh, the same
// rule as every Run: the tracer's names never reach the learner's code, and nothing from an earlier
// run reaches either. The watch list arrives as JSON in a variable, never in the source, and holds
// identifiers only, so it can never carry an expression. No backslash appears in the harness, so
// the template literal hands Python exactly the text written here.
const TRACE_LIMITS = [24, 20000, 120, 200, 3];   // frames, line events, characters a value and a line, seconds
const WATCH_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const TRACE_HARNESS = `
import sys as _sys, json as _json, reprlib as _reprlib, time as _time

_watch = _json.loads(__ct_watch_json)
_max_frames, _max_events, _max_text, _max_src, _max_seconds = _json.loads(__ct_limits_json)
_lines = __ct_code.split(chr(10))
_FILE = "<ct-trace>"
_shown = _reprlib.Repr()
_shown.maxstring = 60
_shown.maxother = 60
_shown.maxlong = 40
_shown.maxlevel = 3
_shown.maxdict = 6
_shown.maxlist = _shown.maxtuple = _shown.maxset = _shown.maxfrozenset = 8
_shown.maxdeque = _shown.maxarray = 8


class _Stop(BaseException):
    pass


_frames = []
_seen = {"events": 0, "truncated": False, "last": None, "deadline": 0.0}


def _text(value):
    try:
        text = _shown.repr(value)
    except Exception:
        text = type(value).__name__
    return text if len(text) <= _max_text else text[: _max_text - 1] + chr(8230)


def _snap(frame, line):
    found = {}
    local, shared = frame.f_locals, frame.f_globals
    for name in _watch:
        if name in local:
            found[name] = _text(local[name])
        elif name in shared:
            found[name] = _text(shared[name])
    if not found:
        return
    key = tuple(sorted(found.items()))
    if key == _seen["last"]:
        return
    if len(_frames) == _max_frames:
        _seen["truncated"] = True
        raise _Stop()
    _seen["last"] = key
    src = _lines[line - 1].strip() if 0 < line <= len(_lines) else ""
    _frames.append({"line": line, "values": found, "src": src[:_max_src]})


def _follow(frame, event, arg):
    if event != "call" or frame.f_code.co_filename != _FILE:
        return None
    last = [None]

    def _step(frame, event, arg):
        _seen["events"] += 1
        late = _seen["events"] % 256 == 0 and _time.monotonic() > _seen["deadline"]
        if late or _seen["events"] > _max_events:
            _seen["truncated"] = True
            raise _Stop()
        if event in ("line", "return"):
            if last[0] is not None:
                _snap(frame, last[0])
            last[0] = frame.f_lineno if event == "line" else None
        return _step

    return _step


_error, _error_line = None, None
try:
    _code = compile(__ct_code, _FILE, "exec")
except SyntaxError as exc:
    _code, _error, _error_line = None, "SyntaxError: " + str(exc.msg), exc.lineno
if _code is not None:
    _seen["deadline"] = _time.monotonic() + _max_seconds
    _sys.settrace(_follow)
    try:
        exec(_code, __ct_ns)
    except _Stop:
        pass
    except BaseException as exc:
        _error = type(exc).__name__ + (": " + str(exc) if str(exc) else "")
        _tb = exc.__traceback__
        while _tb is not None:
            if _tb.tb_frame.f_code.co_filename == _FILE:
                _error_line = _tb.tb_lineno
            _tb = _tb.tb_next
    finally:
        _sys.settrace(None)
__ct_result = _json.dumps({"frames": _frames, "truncated": _seen["truncated"],
                           "error": _error, "errorLine": _error_line})
__ct_result
`;

async function traceRun(py, code, trace) {
  const watch = (Array.isArray(trace.watch) ? trace.watch : [])
    .filter((w) => typeof w === "string" && WATCH_NAME.test(w)).slice(0, 12);
  if (!watch.length) return { frames: [], truncated: false, error: null, errorLine: null };
  try { await py.loadPackagesFromImports(code); }
  catch (e) { /* best effort, as in a Run: the traced run reports a real import error */ }
  const ns = freshNamespace(py);
  const harness = freshNamespace(py);
  try {
    harness.set("__ct_code", code);
    harness.set("__ct_watch_json", JSON.stringify(watch));
    harness.set("__ct_limits_json", JSON.stringify(TRACE_LIMITS));
    harness.set("__ct_ns", ns);
    const raw = await py.runPythonAsync(TRACE_HARNESS, { globals: harness });
    flushStreams(py, ns);
    return JSON.parse(raw);
  } finally {
    for (const d of [ns, harness]) { try { d.destroy(); } catch (e) { /* already gone */ } }
  }
}

// ONE MESSAGE AT A TIME. Each handler awaits (loading, packages, the run), and a second message
// arriving meanwhile used to start at once: two runs then shared one Pyodide, and each swapped the
// stdout handler under the other. A trace starts on its own when feedback arrives, so a Run
// pressed at that moment would have done exactly that. Every message now waits for the one before.
let queue = Promise.resolve();
self.onmessage = (e) => (queue = queue.then(() => handle(e), () => handle(e)));

async function handle(e) {
  const { id, code, entry, cases, trace } = e.data;
  const reply = (msg) => self.postMessage(Object.assign({ id }, msg));
  let out = "";
  let ns = null;
  try {
    const py = await ready(reply);
    py.setStdout({ batched: (s) => { out += s + "\n"; } });
    py.setStderr({ batched: (s) => { out += s + "\n"; } });

    if (trace) {
      reply({ result: { stdout: out, stderr: "", cases: [], trace: await traceRun(py, code, trace) } });
      return;
    }

    ns = freshNamespace(py);
    let topErr = null;
    try {
      topErr = await runWithAutoImports(py, ns, code, reply);
    } catch (err) {
      topErr = cleanTrace(String((err && err.message) || err));
    }
    flushStreams(py, ns);

    let resultCases = [];
    if (!topErr && entry && cases && cases.length) {
      ns.set("__cases_json", JSON.stringify(cases));
      const harness = `
import json as __json
__cases = __json.loads(__cases_json)
__results = []
for __c in __cases:
    try:
        __got = ${entry}(*list(__c.get("args", [])))
        __results.append({"name": __c.get("name"), "ok": True,
                          "got_json": __json.dumps(__got, default=str, sort_keys=True)})
    except Exception as __e:
        __results.append({"name": __c.get("name"), "ok": False, "error": repr(__e)})
__json.dumps(__results)
`;
      const raw = await py.runPythonAsync(harness, { globals: ns });
      flushStreams(py, ns);
      resultCases = JSON.parse(raw).map((r) => ({
        name: r.name,
        ok: r.ok,
        error: r.error || null,
        got: r.ok ? JSON.parse(r.got_json) : undefined,
      }));
    }
    reply({ result: { stdout: out, stderr: topErr || "", cases: resultCases } });
  } catch (err) {
    reply({ result: { stdout: out, stderr: String((err && err.stack) || err), cases: [] } });
  } finally {
    // A PyProxy is not garbage collected for us; without this every Run leaks one for the life
    // of the tab.
    if (ns) { try { ns.destroy(); } catch (e) { /* already gone */ } }
  }
}
