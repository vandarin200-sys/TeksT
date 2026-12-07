/**
 * TeksT Performance Profiler
 *
 * Development-only instrumentation. It is completely silent and almost free in
 * production: nothing is logged, no global object is exposed and the host
 * wrappers are not installed unless profiling is explicitly enabled with
 *   window.TEKST_PROFILE = true   (set before the panel script loads), or
 *   localStorage.tekst.profile = "1", or
 *   ?tekstProfile=1 in the panel URL.
 *
 * In Photoshop UXP the panel has no devtools console, so the report is also
 * written to the layer status bar label when profiling is enabled.
 */

let enabled = false;
try {
  if (typeof window !== "undefined") {
    const search = (window.location && window.location.search) || "";
    let stored = null;
    try {
      stored = window.localStorage ? window.localStorage.getItem("tekst.profile") : null;
    } catch (_) {
      stored = null;
    }
    enabled = Boolean(window.TEKST_PROFILE) || search.indexOf("tekstProfile=1") !== -1 || stored === "1";
  }
} catch (_) {
  enabled = false;
}

const counters = Object.create(null);
const timers = Object.create(null);

function clock() {
  try {
    if (typeof performance !== "undefined" && typeof performance.now === "function") {
      return performance.now();
    }
  } catch (_) {}
  return Date.now();
}

const startedAt = clock();

export function perfEnabled() {
  return enabled;
}

/** Increment a named counter (batchPlay calls, preview renders, cache hits…). */
export function perfCount(name, amount) {
  if (!enabled) return;
  counters[name] = (counters[name] || 0) + (amount == null ? 1 : amount);
}

/** Start a timed span. Returns null when profiling is off. */
export function perfBegin(name) {
  if (!enabled) return null;
  return { name, at: clock() };
}

/** Close a span opened by perfBegin and record count / average / max. */
export function perfFinish(span) {
  if (!span) return 0;
  const duration = clock() - span.at;
  const slot = timers[span.name] || (timers[span.name] = { count: 0, total: 0, max: 0 });
  slot.count += 1;
  slot.total += duration;
  if (duration > slot.max) slot.max = duration;
  return duration;
}

/** Convenience wrapper: returns a function that closes the span. */
export function perfMeasure(name) {
  const span = perfBegin(name);
  if (!span) return function noop() {};
  return function end() {
    perfFinish(span);
  };
}

function buildReport() {
  const timings = {};
  for (const name of Object.keys(timers)) {
    const slot = timers[name];
    timings[name] = {
      count: slot.count,
      avgMs: +(slot.total / Math.max(1, slot.count)).toFixed(2),
      maxMs: +slot.max.toFixed(2)
    };
  }
  return {
    uptimeMs: Math.round(clock() - startedAt),
    counters: Object.assign({}, counters),
    timings
  };
}

export function perfReport() {
  if (!enabled) return null;
  const report = buildReport();
  try {
    console.log("[TeksT perf]", report.counters, report.timings);
    if (typeof console.table === "function") console.table(report.timings);
  } catch (_) {}
  // UXP panels have no devtools: mirror a one-line summary into the status bar.
  try {
    const label = document.getElementById("layer-status-meta");
    if (label) {
      const parts = Object.keys(report.timings).map(
        (name) => `${name} ${report.timings[name].avgMs}ms x${report.timings[name].count}`
      );
      const counts = Object.keys(report.counters).map((name) => `${name}=${report.counters[name]}`);
      label.textContent = "PERF " + parts.concat(counts).join(" | ");
    }
  } catch (_) {}
  return report;
}

export function perfReset() {
  for (const key of Object.keys(counters)) delete counters[key];
  for (const key of Object.keys(timers)) delete timers[key];
}

/**
 * Wraps the Photoshop host entry points so the profiler can report how many
 * batchPlay / executeAsModal round trips the panel really performs. Only
 * installed when profiling is enabled, so the production path is untouched.
 */
export function instrumentHost(action, core) {
  if (!enabled) return;
  try {
    if (action && typeof action.batchPlay === "function" && !action.batchPlay.__tekstPerf) {
      const original = action.batchPlay;
      const wrapped = function (...args) {
        perfCount("batchPlay");
        const span = perfBegin("batchPlay");
        try {
          const result = original.apply(this, args);
          if (result && typeof result.then === "function") {
            return result.then(
              (value) => {
                perfFinish(span);
                return value;
              },
              (error) => {
                perfFinish(span);
                throw error;
              }
            );
          }
          perfFinish(span);
          return result;
        } catch (error) {
          perfFinish(span);
          throw error;
        }
      };
      wrapped.__tekstPerf = true;
      action.batchPlay = wrapped;
    }
  } catch (_) {}
  try {
    if (core && typeof core.executeAsModal === "function" && !core.executeAsModal.__tekstPerf) {
      const original = core.executeAsModal;
      const wrapped = function (...args) {
        perfCount("executeAsModal");
        const span = perfBegin("executeAsModal");
        try {
          const result = original.apply(this, args);
          if (result && typeof result.then === "function") {
            return result.then(
              (value) => {
                perfFinish(span);
                return value;
              },
              (error) => {
                perfFinish(span);
                throw error;
              }
            );
          }
          perfFinish(span);
          return result;
        } catch (error) {
          perfFinish(span);
          throw error;
        }
      };
      wrapped.__tekstPerf = true;
      core.executeAsModal = wrapped;
    }
  } catch (_) {}
}

if (enabled && typeof window !== "undefined") {
  window.TeksTPerf = { report: perfReport, reset: perfReset, enabled: true };
}
