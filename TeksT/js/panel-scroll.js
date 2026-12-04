/**
 * TeksT panel scrolling (UXP only).
 *
 * Photoshop's UXP runtime on Windows rounds a touchpad's two-finger deltas to
 * whole numbers, so most wheel events arrive with deltaY === 0 while the rest
 * carry one oversized jump. Handed straight to the native scroll box, a
 * continuous gesture becomes a series of stops and starts: the "chunky"
 * scrolling users report.
 *
 * Native scrolling handles small deltas; this only spreads oversized jumps
 * over a few frames, and is deliberately cheap:
 *  - scroll extents are measured once per gesture (cached for a short TTL),
 *    never once per frame, so scrolling never triggers a synchronous layout;
 *  - the position is read once when a gesture starts and then tracked here;
 *  - scrollTop is written at most once per animation frame.
 *
 * The listener runs in the bubble phase (not capture) so a focused textarea
 * keeps its own scrolling. Set window.TEKST_NATIVE_SCROLL = true before the
 * panel loads to skip this module entirely and use native scrolling.
 */

const FRAME_STEP = 36; // largest distance written per frame, in px
const MAX_PENDING = 360; // cap how far ahead of the painted position we may run
const WATCHDOG_MS = 32; // an rAF that never fires must not freeze scrolling
const FRAME_FALLBACK_MS = 16;
const METRICS_TTL_MS = 750; // re-measure scrollHeight at most this often

const WHEEL_OPTIONS = { passive: false };

export function installPanelScroll(container) {
  if (!container || container._tekstScrollInstalled) return null;
  try {
    if (typeof window !== "undefined" && window.TEKST_NATIVE_SCROLL === true) return null;
  } catch (_) {
    // No window: fall through and install normally.
  }
  container._tekstScrollInstalled = true;

  let target = 0; // position the gesture is heading to
  let current = 0; // position already written to the container
  let active = false; // a gesture is being tweened
  let maxTop = -1;
  let measuredAt = 0;
  let frame = null;
  let rafUsable = null; // null = unknown, true = worked, false = never fires

  function maxScroll(force) {
    const now = Date.now();
    if (!force && maxTop >= 0 && now - measuredAt < METRICS_TTL_MS) return maxTop;
    measuredAt = now;
    try {
      maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
    } catch (_) {
      maxTop = 0;
    }
    return maxTop;
  }

  // Content height changed (view switch, library render, resize).
  function invalidate() {
    maxTop = -1;
  }

  // Jump to a new position and drop any tween still heading for the old one
  // (used when switching views, where a late tick would otherwise scroll past
  // the new content's top).
  function reset(nextTop) {
    cancelFrame();
    active = false;
    maxTop = -1;
    try {
      if (typeof nextTop === "number") container.scrollTop = nextTop;
      current = container.scrollTop;
    } catch (_) {
      current = typeof nextTop === "number" ? nextTop : 0;
    }
    target = current;
  }

  function cancelFrame() {
    if (!frame) return;
    const handle = frame;
    frame = null;
    handle.cancelled = true;
    try {
      if (handle.timer !== null) clearTimeout(handle.timer);
    } catch (_) {}
    handle.timer = null;
    try {
      if (handle.rafId !== null) window.cancelAnimationFrame(handle.rafId);
    } catch (_) {}
    handle.rafId = null;
  }

  function schedule() {
    if (frame) return;
    const handle = { cancelled: false, rafId: null, timer: null };
    frame = handle;
    const run = () => {
      if (handle.cancelled) return;
      handle.cancelled = true;
      if (handle.timer !== null) {
        try {
          clearTimeout(handle.timer);
        } catch (_) {}
        handle.timer = null;
      }
      if (frame === handle) frame = null;
      tick();
    };
    try {
      if (rafUsable !== false && typeof window.requestAnimationFrame === "function") {
        handle.rafId = window.requestAnimationFrame(() => {
          rafUsable = true;
          run();
        });
      }
    } catch (_) {
      handle.rafId = null;
      rafUsable = false;
    }
    if (handle.rafId === null) {
      handle.timer = setTimeout(run, FRAME_FALLBACK_MS);
    } else if (rafUsable === null) {
      // First gesture on a build we have not tested yet: if the frame does not
      // arrive quickly, assume rAF is broken and use timers from now on.
      handle.timer = setTimeout(() => {
        if (handle.rafId !== null) {
          rafUsable = false;
          try {
            window.cancelAnimationFrame(handle.rafId);
          } catch (_) {}
          handle.rafId = null;
        }
        run();
      }, WATCHDOG_MS);
    }
  }

  function tick() {
    const remaining = target - current;
    if (Math.abs(remaining) <= 0.5) {
      current = target;
      active = false;
      return;
    }
    const step = remaining > FRAME_STEP ? FRAME_STEP : remaining < -FRAME_STEP ? -FRAME_STEP : remaining;
    current += step;
    try {
      container.scrollTop = current;
    } catch (_) {}
    schedule();
  }

  function onWheel(event) {
    if (!event || event.ctrlKey || event.metaKey || event.shiftKey) return;
    // A passive listener cannot cancel the native scroll, so leave it alone.
    if (event.cancelable === false) return;
    // Let nested native inputs scroll themselves. Select lists install their
    // own smoother, so the panel must not consume those wheel events.
    try {
      const node = event.target;
      if (node && typeof node.closest === "function") {
        const nestedScroller = node.closest(".uxp-select-list, textarea, .font-manager-list, .font-manager-check-list");
        if (nestedScroller && nestedScroller !== container) return;
      }
    } catch (_) {}
    let delta = Number(event.deltaY);
    if (!Number.isFinite(delta) || delta === 0) return;
    if (event.deltaMode === 1) delta *= 16;
    else if (event.deltaMode === 2) delta *= container.clientHeight || 360;

    const max = maxScroll(false);
    if (max <= 0) return;
    // Let native scrolling handle precise input. Only smooth the oversized
    // jumps reported by some UXP/Windows touchpad combinations.
    if (!active && Math.abs(delta) <= FRAME_STEP) return;
    // Content may have shrunk since the last gesture; never aim past the end.
    if (current > max) current = max;
    if (target > max) target = max;

    event.preventDefault();
    if (!active) {
      // One layout read per gesture, then the position is tracked locally.
      active = true;
      try {
        current = container.scrollTop;
      } catch (_) {
        current = 0;
      }
      target = current;
    }
    const amount = Math.max(-MAX_PENDING, Math.min(MAX_PENDING, delta));
    // Never let the gesture queue more than MAX_PENDING px ahead of what has
    // actually been painted; a burst of events must not create a long tween.
    const low = Math.max(0, current - MAX_PENDING);
    const high = Math.min(max, current + MAX_PENDING);
    target = Math.max(low, Math.min(high, target + amount));
    schedule();
  }

  function destroy() {
    try {
      container.removeEventListener("wheel", onWheel, WHEEL_OPTIONS);
    } catch (_) {}
    cancelFrame();
    active = false;
    container._tekstScrollInstalled = false;
  }

  container.addEventListener("wheel", onWheel, WHEEL_OPTIONS);

  return { destroy, invalidate, reset };
}
