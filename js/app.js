(() => {
  // js/perf.js
  var enabled = false;
  try {
    if (typeof window !== "undefined") {
      const search = window.location && window.location.search || "";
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
  var counters = Object.create(null);
  var timers = Object.create(null);
  function clock() {
    try {
      if (typeof performance !== "undefined" && typeof performance.now === "function") {
        return performance.now();
      }
    } catch (_) {}
    return Date.now();
  }
  var startedAt = clock();
  function perfEnabled() {
    return enabled;
  }
  function perfCount(name, amount) {
    if (!enabled)
      return;
    counters[name] = (counters[name] || 0) + (amount == null ? 1 : amount);
  }
  function perfBegin(name) {
    if (!enabled)
      return null;
    return { name, at: clock() };
  }
  function perfFinish(span) {
    if (!span)
      return 0;
    const duration = clock() - span.at;
    const slot = timers[span.name] || (timers[span.name] = { count: 0, total: 0, max: 0 });
    slot.count += 1;
    slot.total += duration;
    if (duration > slot.max)
      slot.max = duration;
    return duration;
  }
  function perfMeasure(name) {
    const span = perfBegin(name);
    if (!span)
      return function noop() {};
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
  function perfReport() {
    if (!enabled)
      return null;
    const report = buildReport();
    try {
      console.log("[TeksT perf]", report.counters, report.timings);
      if (typeof console.table === "function")
        console.table(report.timings);
    } catch (_) {}
    try {
      const label = document.getElementById("layer-status-meta");
      if (label) {
        const parts = Object.keys(report.timings).map((name) => `${name} ${report.timings[name].avgMs}ms x${report.timings[name].count}`);
        const counts = Object.keys(report.counters).map((name) => `${name}=${report.counters[name]}`);
        label.textContent = "PERF " + parts.concat(counts).join(" | ");
      }
    } catch (_) {}
    return report;
  }
  function perfReset() {
    for (const key of Object.keys(counters))
      delete counters[key];
    for (const key of Object.keys(timers))
      delete timers[key];
  }
  function instrumentHost(action, core) {
    if (!enabled)
      return;
    try {
      if (action && typeof action.batchPlay === "function" && !action.batchPlay.__tekstPerf) {
        const original = action.batchPlay;
        const wrapped = function(...args) {
          perfCount("batchPlay");
          const span = perfBegin("batchPlay");
          try {
            const result = original.apply(this, args);
            if (result && typeof result.then === "function") {
              return result.then((value) => {
                perfFinish(span);
                return value;
              }, (error) => {
                perfFinish(span);
                throw error;
              });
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
        const wrapped = function(...args) {
          perfCount("executeAsModal");
          const span = perfBegin("executeAsModal");
          try {
            const result = original.apply(this, args);
            if (result && typeof result.then === "function") {
              return result.then((value) => {
                perfFinish(span);
                return value;
              }, (error) => {
                perfFinish(span);
                throw error;
              });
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

  // js/photoshop.js
  var _uxpRequire = (name) => {
    try {
      const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
      if (typeof nativeRequire === "function")
        return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function")
        return window.require(name);
    } catch (_) {}
    return {};
  };
  var { app, core, action, constants, imaging } = _uxpRequire("photoshop");
  instrumentHost(action, core);
  function isPhotoshopRuntime() {
    if (app && core && action)
      return true;
    const photoshop = _uxpRequire("photoshop");
    return Boolean(photoshop.app && photoshop.core && photoshop.action);
  }

  // js/warp-mesh.js
  var CUSTOM_MESH_ORDER = 4;
  var CUSTOM_MESH_POINTS = CUSTOM_MESH_ORDER * CUSTOM_MESH_ORDER;
  var CUSTOM_WARP_STYLES = new Set(["custom", "wedge", "slant"]);
  function clampPercent(value) {
    const num = Number(value);
    if (!Number.isFinite(num))
      return 0;
    return Math.max(-100, Math.min(100, num));
  }
  function clamp01(value) {
    const num = Number(value);
    if (!Number.isFinite(num))
      return 0;
    return Math.max(0, Math.min(1, num));
  }
  function isCustomMeshStyle(style) {
    return CUSTOM_WARP_STYLES.has(style);
  }
  function createDefaultWarpMesh() {
    const points = [];
    for (let row = 0;row < CUSTOM_MESH_ORDER; row += 1) {
      for (let col = 0;col < CUSTOM_MESH_ORDER; col += 1) {
        points.push([col / (CUSTOM_MESH_ORDER - 1), row / (CUSTOM_MESH_ORDER - 1)]);
      }
    }
    return points;
  }
  function normalizedMeshPoints(mesh) {
    const raw = mesh && Array.isArray(mesh.points) ? mesh.points : null;
    if (!raw || raw.length !== CUSTOM_MESH_POINTS)
      return null;
    const points = [];
    for (const entry of raw) {
      if (!Array.isArray(entry) || entry.length < 2)
        return null;
      const u = Number(entry[0]);
      const v = Number(entry[1]);
      if (!Number.isFinite(u) || !Number.isFinite(v))
        return null;
      points.push([clamp01(u), clamp01(v)]);
    }
    return points;
  }
  function warpMeshRecord(points) {
    return {
      version: 1,
      uOrder: CUSTOM_MESH_ORDER,
      vOrder: CUSTOM_MESH_ORDER,
      points: (points || createDefaultWarpMesh()).map(([u, v]) => [
        Math.round(clamp01(u) * 1e4) / 1e4,
        Math.round(clamp01(v) * 1e4) / 1e4
      ])
    };
  }
  function meshDisplacementAt(points, u, v) {
    if (!points || points.length !== CUSTOM_MESH_POINTS)
      return { dx: 0, dy: 0 };
    const x = clamp01(u) * (CUSTOM_MESH_ORDER - 1);
    const y = clamp01(v) * (CUSTOM_MESH_ORDER - 1);
    const col = Math.min(CUSTOM_MESH_ORDER - 2, Math.floor(x));
    const row = Math.min(CUSTOM_MESH_ORDER - 2, Math.floor(y));
    const fx = x - col;
    const fy = y - row;
    const at = (c, r) => points[r * CUSTOM_MESH_ORDER + c];
    const p00 = at(col, row);
    const p10 = at(col + 1, row);
    const p01 = at(col, row + 1);
    const p11 = at(col + 1, row + 1);
    const baseU = col / (CUSTOM_MESH_ORDER - 1);
    const baseV = row / (CUSTOM_MESH_ORDER - 1);
    const step = 1 / (CUSTOM_MESH_ORDER - 1);
    const mixX = (p00[0] - baseU) * (1 - fx) * (1 - fy) + (p10[0] - (baseU + step)) * fx * (1 - fy) + (p01[0] - baseU) * (1 - fx) * fy + (p11[0] - (baseU + step)) * fx * fy;
    const mixY = (p00[1] - baseV) * (1 - fx) * (1 - fy) + (p10[1] - baseV) * fx * (1 - fy) + (p01[1] - (baseV + step)) * (1 - fx) * fy + (p11[1] - (baseV + step)) * fx * fy;
    return { dx: mixX, dy: mixY };
  }
  function meshJacobianAt(points, u, v) {
    const eps = 0.01;
    const u0 = Math.max(0, u - eps);
    const u1 = Math.min(1, u + eps);
    const v0 = Math.max(0, v - eps);
    const v1 = Math.min(1, v + eps);
    const left = meshDisplacementAt(points, u0, v);
    const right = meshDisplacementAt(points, u1, v);
    const top = meshDisplacementAt(points, u, v0);
    const bottom = meshDisplacementAt(points, u, v1);
    return {
      dxdu: (right.dx - left.dx) / Math.max(0.000001, u1 - u0),
      dydu: (right.dy - left.dy) / Math.max(0.000001, u1 - u0),
      dxdv: (bottom.dx - top.dx) / Math.max(0.000001, v1 - v0),
      dydv: (bottom.dy - top.dy) / Math.max(0.000001, v1 - v0)
    };
  }
  function proceduralMeshNormalized(style, warp, aspect = 1) {
    if (style !== "wedge" && style !== "slant")
      return null;
    const bend = clampPercent(warp?.bend);
    const hDist = clampPercent(warp?.horizontalDistortion);
    const vDist = clampPercent(warp?.verticalDistortion);
    const angle = style === "slant" ? bend / 100 * -18 * (Math.PI / 180) : 0;
    const shear = Math.tan(angle);
    const counter = Math.max(0.0001, Number(aspect) || 1);
    const taper = vDist / 100 * 0.7;
    const perspective = hDist / 100 * 0.2;
    const arch = style === "wedge" ? bend / 100 * 0.2 : 0;
    const points = [];
    for (let row = 0;row < CUSTOM_MESH_ORDER; row += 1) {
      const v = row / (CUSTOM_MESH_ORDER - 1);
      for (let col = 0;col < CUSTOM_MESH_ORDER; col += 1) {
        const u = col / (CUSTOM_MESH_ORDER - 1);
        let x = u;
        let y = v;
        if (shear)
          x += shear * (v - 0.5) / counter;
        const scale = 1 + taper * (v - 0.5);
        x = 0.5 + (x - 0.5) * scale;
        x += (0.5 - v) * perspective;
        if (arch)
          y -= Math.sin(Math.PI * u) * arch;
        points.push([x, y]);
      }
    }
    return points;
  }

  // js/warp-engine.js
  var _uxpRequire2 = (name) => {
    try {
      const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
      if (typeof nativeRequire === "function")
        return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function")
        return window.require(name);
    } catch (_) {}
    return {};
  };
  var { action: action2, app: app2 } = _uxpRequire2("photoshop");
  var NATIVE_WARP_MAP = {
    none: "warpNone",
    arc: "warpArc",
    arcLower: "warpArcLower",
    arcUpper: "warpArcUpper",
    arch: "warpArch",
    bulge: "warpBulge",
    shellLower: "warpShellLower",
    shellUpper: "warpShellUpper",
    flag: "warpFlag",
    wave: "warpWave",
    fish: "warpFish",
    rise: "warpRise",
    fisheye: "warpFisheye",
    inflate: "warpInflate",
    squeeze: "warpSqueeze",
    twist: "warpTwist"
  };
  var CUSTOM_WARP_STYLES2 = new Set(["custom", "wedge", "slant"]);
  function getWarpModeInfo(styleKey) {
    if (CUSTOM_WARP_STYLES2.has(styleKey)) {
      return {
        mode: "custom",
        label: styleKey === "custom" ? "Custom Warp (Editable 4×4 Mesh)" : "Custom Warp (4×4 Envelope Mesh)",
        nativeFallback: "warpNone"
      };
    }
    return {
      mode: "native",
      label: "Native Photoshop Warp",
      nativeValue: NATIVE_WARP_MAP[styleKey] || "warpNone"
    };
  }

  // js/warp-mesh-editor.js
  var editor = null;
  function clamp012(value) {
    const num = Number(value);
    if (!Number.isFinite(num))
      return 0;
    return Math.max(0, Math.min(1, num));
  }
  function readWarp() {
    try {
      return editor && editor.getWarp && editor.getWarp() || null;
    } catch (_) {
      return null;
    }
  }
  function positionLabel(index) {
    const row = Math.floor(index / CUSTOM_MESH_ORDER) + 1;
    const col = index % CUSTOM_MESH_ORDER + 1;
    return `Mesh point ${row},${col}`;
  }
  function buildGrid(stage) {
    stage.innerHTML = "";
    for (let i = 1;i < CUSTOM_MESH_ORDER - 1; i += 1) {
      const percent = i / (CUSTOM_MESH_ORDER - 1) * 100;
      const vertical = document.createElement("div");
      vertical.className = "warp-mesh-line warp-mesh-line-v";
      vertical.style.left = `${percent}%`;
      stage.appendChild(vertical);
      const horizontal = document.createElement("div");
      horizontal.className = "warp-mesh-line warp-mesh-line-h";
      horizontal.style.top = `${percent}%`;
      stage.appendChild(horizontal);
    }
    const points = [];
    for (let index = 0;index < CUSTOM_MESH_ORDER * CUSTOM_MESH_ORDER; index += 1) {
      const handle = document.createElement("div");
      handle.className = "warp-mesh-handle";
      handle.setAttribute("role", "slider");
      handle.setAttribute("tabindex", "0");
      handle.setAttribute("aria-label", positionLabel(index));
      handle.dataset.index = String(index);
      stage.appendChild(handle);
      points.push(handle);
    }
    return points;
  }
  function placeHandles(points) {
    if (!editor)
      return;
    const source = points || createDefaultWarpMesh();
    editor.handles.forEach((handle, index) => {
      const [u, v] = source[index] || [0, 0];
      handle.style.left = `${u * 100}%`;
      handle.style.top = `${v * 100}%`;
    });
  }
  function startDrag(event, index) {
    if (!editor)
      return;
    event.preventDefault();
    const rect = editor.stage.getBoundingClientRect();
    if (!rect.width || !rect.height)
      return;
    const points = (normalizedMeshPoints(readWarp()?.mesh) || createDefaultWarpMesh()).map(([u, v]) => [u, v]);
    const move = (moveEvent) => {
      const u = clamp012((moveEvent.clientX - rect.left) / rect.width);
      const v = clamp012((moveEvent.clientY - rect.top) / rect.height);
      points[index] = [u, v];
      placeHandles(points);
      editor.setMesh(warpMeshRecord(points));
      try {
        editor.onChange();
      } catch (_) {}
    };
    const end = () => {
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", end);
      editor.stage.classList.remove("is-dragging");
    };
    editor.stage.classList.add("is-dragging");
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", end);
  }
  function initWarpMeshEditor({ stage, getWarp, setMesh, onChange }) {
    if (!stage)
      return null;
    if (editor && editor.stage === stage)
      return editor;
    const handles = buildGrid(stage);
    editor = { stage, handles, getWarp, setMesh, onChange };
    placeHandles(normalizedMeshPoints(readWarp()?.mesh) || createDefaultWarpMesh());
    handles.forEach((handle, index) => {
      handle.addEventListener("mousedown", (event) => startDrag(event, index));
      handle.addEventListener("keydown", (event) => {
        const points = normalizedMeshPoints(readWarp()?.mesh) || createDefaultWarpMesh();
        const point = points[index] || [0, 0];
        const step = event.shiftKey ? 0.05 : 0.01;
        let [u, v] = point;
        if (event.key === "ArrowLeft")
          u = clamp012(u - step);
        else if (event.key === "ArrowRight")
          u = clamp012(u + step);
        else if (event.key === "ArrowUp")
          v = clamp012(v - step);
        else if (event.key === "ArrowDown")
          v = clamp012(v + step);
        else
          return;
        event.preventDefault();
        points[index] = [u, v];
        editor.setMesh(warpMeshRecord(points));
        placeHandles(points);
        try {
          editor.onChange();
        } catch (_) {}
      });
    });
    return editor;
  }
  function renderWarpMeshEditor(warp) {
    if (!editor)
      return;
    const points = normalizedMeshPoints(warp?.mesh) || createDefaultWarpMesh();
    placeHandles(points);
  }

  // js/font-dependencies.js
  var _uxpRequire3 = (name) => {
    try {
      const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
      if (typeof nativeRequire === "function")
        return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function")
        return window.require(name);
    } catch (_) {}
    return {};
  };
  var { app: app3 } = _uxpRequire3("photoshop");
  var FONT_CATALOG = {
    Bangers: { family: "Bangers", postScript: "Bangers-Regular", style: "Regular", weight: "400", filename: "Bangers-Regular.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/bangers/Bangers-Regular.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/bangers/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Bangers", category: "Comic SFX", groups: ["comic"], note: "Explosive comic display" },
    Anton: { family: "Anton", postScript: "Anton-Regular", style: "Regular", weight: "400", filename: "Anton-Regular.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/anton/Anton-Regular.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/anton/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Anton", category: "Comic SFX", groups: ["comic"], note: "Heavy condensed impact" },
    "Permanent Marker": { family: "Permanent Marker", postScript: "PermanentMarker-Regular", style: "Regular", weight: "400", filename: "PermanentMarker-Regular.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/apache/permanentmarker/PermanentMarker-Regular.ttf", license: "Apache License 2.0", licenseFile: "Apache-2.0.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/apache/permanentmarker/LICENSE.txt", sourceUrl: "https://fonts.google.com/specimen/Permanent+Marker", category: "Comic SFX", groups: ["comic"], note: "Hand-drawn comic marker" },
    "Black Ops One": { family: "Black Ops One", postScript: "BlackOpsOne-Regular", style: "Regular", weight: "400", filename: "BlackOpsOne-Regular.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/blackopsone/BlackOpsOne-Regular.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/blackopsone/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Black+Ops+One", category: "Comic SFX", groups: ["comic"], note: "Angular stencil SFX" },
    Caveat: { family: "Caveat", postScript: "Caveat-Bold", style: "Bold", weight: "700", filename: "Caveat-Variable.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/caveat/Caveat%5Bwght%5D.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/caveat/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Caveat", category: "Manga SFX", groups: ["manga", "cartoon", "typography"], variable: true, note: "Expressive webtoon brush" },
    "Reggae One": { family: "Reggae One", postScript: "ReggaeOne-Regular", style: "Regular", weight: "400", filename: "ReggaeOne-Regular.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/reggaeone/ReggaeOne-Regular.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/reggaeone/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Reggae+One", category: "Manga SFX", groups: ["manga"], note: "Sharp manga brush-display" },
    "Dela Gothic One": { family: "Dela Gothic One", postScript: "DelaGothicOne-Regular", style: "Regular", weight: "400", filename: "DelaGothicOne-Regular.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/delagothicone/DelaGothicOne-Regular.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/delagothicone/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Dela+Gothic+One", category: "Manga SFX", groups: ["manga"], note: "Ultra-heavy Japanese ink gothic" },
    Syne: { family: "Syne", postScript: "Syne-ExtraBold", style: "ExtraBold", weight: "800", filename: "Syne-Variable.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/syne/Syne%5Bwght%5D.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/syne/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Syne", category: "Manga SFX", groups: ["manga"], variable: true, note: "Wide kinetic slash display" },
    "Rubik Bubbles": { family: "Rubik Bubbles", postScript: "RubikBubbles-Regular", style: "Regular", weight: "400", filename: "RubikBubbles-Regular.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/rubikbubbles/RubikBubbles-Regular.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/rubikbubbles/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Rubik+Bubbles", category: "Cartoon", groups: ["cartoon"], note: "Soft bubbly cartoon" },
    Fredoka: { family: "Fredoka", postScript: "Fredoka-Bold", style: "Bold", weight: "700", filename: "Fredoka-Variable.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/fredoka/Fredoka%5Bwdth%2Cwght%5D.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/fredoka/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Fredoka", category: "Cartoon", groups: ["cartoon"], variable: true, note: "Rounded friendly bounce" },
    Creepster: { family: "Creepster", postScript: "Creepster-Regular", style: "Regular", weight: "400", filename: "Creepster-Regular.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/creepster/Creepster-Regular.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/creepster/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Creepster", category: "Cartoon", groups: ["cartoon"], note: "Slimy/spooky SFX display" },
    Righteous: { family: "Righteous", postScript: "Righteous-Regular", style: "Regular", weight: "400", filename: "Righteous-Regular.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/righteous/Righteous-Regular.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/righteous/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Righteous", category: "Typography", groups: ["typography"], note: "Retro geometric display" },
    "Playfair Display": { family: "Playfair Display", postScript: "PlayfairDisplay-Bold", style: "Bold", weight: "700", filename: "PlayfairDisplay-Variable.ttf", downloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/playfairdisplay/PlayfairDisplay%5Bwght%5D.ttf", license: "SIL Open Font License 1.1", licenseFile: "OFL-1.1.txt", licenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/playfairdisplay/OFL.txt", sourceUrl: "https://fonts.google.com/specimen/Playfair+Display", category: "Typography", groups: ["typography"], variable: true, note: "Editorial high-contrast serif" }
  };
  var MAX_FONT_DOWNLOAD_BYTES = 12 * 1024 * 1024;
  function norm(value) {
    return String(value || "").replace(/[^a-z0-9]/gi, "").toLowerCase();
  }
  function catalogEntry(family, postScript) {
    if (family && FONT_CATALOG[family])
      return FONT_CATALOG[family];
    const needle = norm(family);
    if (needle) {
      for (const key of Object.keys(FONT_CATALOG)) {
        if (norm(key) === needle)
          return FONT_CATALOG[key];
      }
    }
    const ps = norm(postScript);
    if (ps) {
      for (const key of Object.keys(FONT_CATALOG)) {
        if (norm(FONT_CATALOG[key].postScript) === ps)
          return FONT_CATALOG[key];
      }
    }
    if (family) {
      return {
        family,
        postScript: postScript || family,
        style: "Regular",
        weight: "400",
        filename: (postScript || family).replace(/[^a-z0-9._-]/gi, "") + ".ttf",
        bytes: 0,
        license: "Unknown",
        sourceUrl: "",
        downloadUrl: "",
        licenseUrl: "",
        category: "Typography",
        downloadable: false
      };
    }
    return null;
  }
  function fontKey(font) {
    return {
      family: norm(font.family || font.name || ""),
      postScript: norm(font.postScriptName || font.postScript || font.name || ""),
      style: String(font.style || "").toLowerCase(),
      name: norm(font.name || "")
    };
  }
  function fontMatchesDependency(font, dependency) {
    if (!font || !dependency)
      return false;
    const f = fontKey(font);
    const depFamily = norm(dependency.family);
    const depPost = norm(dependency.postScript);
    const depStyle = String(dependency.style || "Regular").toLowerCase();
    if (depPost && (f.postScript === depPost || f.name === depPost))
      return true;
    if (depPost)
      return Boolean(dependency.variable && depFamily && f.family === depFamily);
    if (depFamily && (f.family === depFamily || f.name === depFamily)) {
      if (!depStyle || depStyle === "regular")
        return true;
      if (f.style && f.style.includes(depStyle))
        return true;
      if (f.name.includes(depStyle))
        return true;
    }
    if (!depPost && f.name === depFamily + depStyle.replace(/\s+/g, ""))
      return true;
    return false;
  }
  function collectFontDependencies(presets) {
    const map = new Map;
    for (const preset of presets || []) {
      const family = preset?.typography?.fontFamily;
      if (!family)
        continue;
      const requestedPostScript = preset?.typography?.fontPostScript;
      const meta = catalogEntry(family, requestedPostScript || family);
      const postScript = requestedPostScript || meta?.postScript || family;
      const presetDownloadUrl = String(preset?.typography?.fontDownloadUrl || "").trim();
      const presetLicenseUrl = String(preset?.typography?.fontLicenseUrl || "").trim();
      const downloadUrl = presetDownloadUrl || meta?.downloadUrl || "";
      const licenseUrl = presetLicenseUrl || meta?.licenseUrl || "";
      const key = norm(family) + "|" + norm(postScript);
      if (!map.has(key)) {
        const styleSeparator = postScript.lastIndexOf("-");
        map.set(key, {
          family,
          postScript,
          style: styleSeparator > 0 ? postScript.slice(styleSeparator + 1) : meta?.style || "Regular",
          weight: meta?.weight || "400",
          filename: meta?.filename || postScript + ".ttf",
          downloadUrl,
          licenseUrl,
          licenseFile: meta?.licenseFile || "",
          variable: Boolean(meta?.variable),
          groups: meta?.groups || [],
          note: meta?.note || "",
          downloadable: Boolean(downloadUrl),
          license: String(preset?.typography?.fontLicense || meta?.license || "Unknown").trim() || "Unknown",
          sourceUrl: meta?.sourceUrl || "",
          category: meta?.category || preset.category || "Typography",
          presets: [],
          presetIds: []
        });
      }
      const dep = map.get(key);
      if (dep.presets.indexOf(preset.name) === -1)
        dep.presets.push(preset.name);
      if (dep.presetIds.indexOf(preset.id) === -1)
        dep.presetIds.push(preset.id);
      if (!dep.category && preset.category)
        dep.category = preset.category;
    }
    const items = Array.from(map.values()).sort((a, b) => {
      if (a.category !== b.category)
        return a.category.localeCompare(b.category);
      return a.family.localeCompare(b.family);
    });
    return items;
  }
  function isDependencyInstalled(dependency, snapshot) {
    return (snapshot || []).some((font) => fontMatchesDependency(font, dependency));
  }
  function checkFontDependencies(dependencies, snapshot) {
    const installed = [];
    const missing = [];
    for (const dep of dependencies || []) {
      if (isDependencyInstalled(dep, snapshot))
        installed.push(dep);
      else
        missing.push(dep);
    }
    return {
      dependencies: dependencies || [],
      installed,
      missing,
      allInstalled: missing.length === 0
    };
  }
  function toFontBytes(value) {
    if (value instanceof Uint8Array)
      return value;
    if (value instanceof ArrayBuffer)
      return new Uint8Array(value);
    if (ArrayBuffer.isView(value))
      return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    return null;
  }
  function decodeFontName(bytes, platform) {
    if (platform === 0 || platform === 3) {
      let value = "";
      for (let i = 0;i + 1 < bytes.length; i += 2) {
        value += String.fromCharCode(bytes[i] << 8 | bytes[i + 1]);
      }
      return value.replace(/\0/g, "").trim();
    }
    let value = "";
    for (let i = 0;i < bytes.length; i += 1)
      value += String.fromCharCode(bytes[i]);
    return value.replace(/\0/g, "").trim();
  }
  function inspectFontBytes(value) {
    const bytes = toFontBytes(value);
    if (!bytes || bytes.length < 1024)
      return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const signature = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    if (signature !== "OTTO" && signature !== "true" && !(bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0))
      return null;
    const tableCount = view.getUint16(4, false);
    if (!tableCount || tableCount > 256 || 12 + tableCount * 16 > bytes.length)
      return null;
    const tables = new Map;
    for (let i = 0;i < tableCount; i += 1) {
      const offset = 12 + i * 16;
      const tag = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
      const tableOffset = view.getUint32(offset + 8, false);
      const tableLength = view.getUint32(offset + 12, false);
      if (tableOffset + tableLength > bytes.length)
        return null;
      tables.set(tag, { offset: tableOffset, length: tableLength });
    }
    const head = tables.get("head");
    const maxp = tables.get("maxp");
    const cmap = tables.get("cmap");
    const hasTrueTypeOutlines = tables.has("glyf") && tables.has("loca");
    const hasCffOutlines = tables.has("CFF ") || tables.has("CFF2");
    if (!head || head.length < 54 || !maxp || maxp.length < 6 || !cmap || cmap.length < 4 || !hasTrueTypeOutlines && !hasCffOutlines)
      return null;
    const nameTable = tables.get("name");
    if (!nameTable || nameTable.length < 6)
      return null;
    const nameBase = nameTable.offset;
    const nameCount = view.getUint16(nameBase + 2, false);
    const stringsOffset = view.getUint16(nameBase + 4, false);
    if (nameCount > 4096 || nameBase + 6 + nameCount * 12 > bytes.length)
      return null;
    const names = { family: [], postScript: [] };
    for (let i = 0;i < nameCount; i += 1) {
      const record = nameBase + 6 + i * 12;
      const platform = view.getUint16(record, false);
      const nameId = view.getUint16(record + 6, false);
      const length = view.getUint16(record + 8, false);
      const relativeOffset = view.getUint16(record + 10, false);
      const stringStart = nameBase + stringsOffset + relativeOffset;
      if (stringStart + length > nameBase + nameTable.length)
        return null;
      if (nameId !== 1 && nameId !== 6 && nameId !== 16)
        continue;
      const decoded = decodeFontName(bytes.subarray(stringStart, stringStart + length), platform);
      if (!decoded)
        continue;
      if (nameId === 6)
        names.postScript.push(decoded);
      else
        names.family.push(decoded);
    }
    if (!names.family.length || !names.postScript.length)
      return null;
    let weightRange = null;
    const fvar = tables.get("fvar");
    if (fvar && fvar.length >= 16) {
      const axesOffset = fvar.offset + view.getUint16(fvar.offset + 4, false);
      const axisCount = view.getUint16(fvar.offset + 8, false);
      const axisSize = view.getUint16(fvar.offset + 10, false);
      if (axisCount > 64 || axisSize < 20 || axesOffset + axisCount * axisSize > fvar.offset + fvar.length)
        return null;
      for (let i = 0;i < axisCount; i += 1) {
        const axis = axesOffset + i * axisSize;
        const tag = String.fromCharCode(bytes[axis], bytes[axis + 1], bytes[axis + 2], bytes[axis + 3]);
        if (tag === "wght") {
          weightRange = {
            min: view.getInt32(axis + 4, false) / 65536,
            max: view.getInt32(axis + 12, false) / 65536
          };
          break;
        }
      }
    }
    return { familyNames: names.family, postScriptNames: names.postScript, weightRange };
  }
  function isValidFontBytes(bytes) {
    return Boolean(inspectFontBytes(bytes));
  }
  function fontChecksum(bytes) {
    let hash = 2166136261;
    for (let i = 0;i < bytes.length; i += 1) {
      hash ^= bytes[i];
      hash = Math.imul(hash, 16777619);
    }
    return ("00000000" + (hash >>> 0).toString(16)).slice(-8);
  }

  // js/font-manager.js
  var _uxpRequire4 = (name) => {
    try {
      const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
      if (typeof nativeRequire === "function")
        return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function")
        return window.require(name);
    } catch (_) {}
    return {};
  };
  var { app: app4 } = _uxpRequire4("photoshop");
  var { storage } = _uxpRequire4("uxp");
  function checkPresetFontAvailability(preset, installedFontSet) {
    const family = preset?.typography?.fontFamily || "";
    const postScript = preset?.typography?.fontPostScript || family;
    const available = preset?.typography?.fontPostScript ? installedFontSet.has(postScript) : installedFontSet.has(family);
    return {
      available,
      family,
      postScript
    };
  }

  // js/host-client.js
  var bridge = typeof window !== "undefined" && window.uxpHost && typeof window.uxpHost.postMessage === "function" ? window.uxpHost : null;
  var sequence = 0;
  var pending = new Map;
  var listeners = new Map;
  var readyResolve = null;
  var readyPromise = null;
  var hydrated = false;
  function hasHost() {
    return Boolean(bridge);
  }
  function dispatch(event, data) {
    const handlers = listeners.get(event);
    if (!handlers)
      return;
    for (const handler of Array.from(handlers)) {
      try {
        handler(data);
      } catch (err) {
        console.warn("TeksT host event handler failed:", err);
      }
    }
  }
  if (bridge) {
    window.addEventListener("message", (event) => {
      let message = event && event.data;
      for (let depth = 0;depth < 3 && typeof message === "string"; depth += 1) {
        try {
          message = JSON.parse(message);
        } catch (_) {
          return;
        }
      }
      if (!message || typeof message !== "object")
        return;
      if (message.event) {
        dispatch(message.event, message.data);
        return;
      }
      if (!message.id)
        return;
      const entry = pending.get(message.id);
      if (!entry)
        return;
      pending.delete(message.id);
      if (entry.timer)
        clearTimeout(entry.timer);
      if (message.error) {
        const error = new Error(message.error.message || String(message.error));
        error.host = true;
        error.code = message.error.code;
        entry.reject(error);
      } else {
        entry.resolve(message.result);
      }
    });
  }
  function call(method, args = [], timeoutMs = 120000) {
    if (!bridge)
      return Promise.reject(new Error("TeksT host bridge is unavailable."));
    const id = "tekst-" + ++sequence;
    return new Promise((resolve, reject) => {
      const entry = { resolve, reject, timer: null };
      pending.set(id, entry);
      if (timeoutMs > 0) {
        entry.timer = setTimeout(() => {
          if (!pending.has(id))
            return;
          pending.delete(id);
          reject(new Error("TeksT host did not answer " + method + " in time."));
        }, timeoutMs);
      }
      try {
        bridge.postMessage(JSON.stringify({ id, method, args }));
      } catch (err) {
        pending.delete(id);
        if (entry.timer)
          clearTimeout(entry.timer);
        reject(err);
      }
    });
  }
  function onHostEvent(event, handler) {
    if (!listeners.has(event))
      listeners.set(event, new Set);
    listeners.get(event).add(handler);
    return () => {
      const handlers = listeners.get(event);
      if (handlers)
        handlers.delete(handler);
    };
  }
  function ensureHostReady() {
    if (!bridge)
      return Promise.resolve(false);
    if (readyPromise)
      return readyPromise;
    readyPromise = new Promise((resolve) => {
      readyResolve = resolve;
      let attempts = 0;
      const ping = () => {
        attempts += 1;
        call("hello", [], 4000).then(() => {
          if (readyResolve)
            readyResolve(true);
          readyResolve = null;
        }).catch(() => {
          if (attempts >= 40) {
            if (readyResolve)
              readyResolve(false);
            readyResolve = null;
            return;
          }
          setTimeout(ping, 250);
        });
      };
      ping();
    });
    return readyPromise;
  }
  async function hydrateHostStorage() {
    if (!bridge || hydrated)
      return;
    const snapshot = await call("storageHydrate", [], 8000);
    const cache = {};
    if (snapshot && typeof snapshot === "object") {
      for (const key of Object.keys(snapshot)) {
        if (typeof key === "string" && key.indexOf("tekst.") === 0)
          cache[key] = snapshot[key];
      }
    }
    window.__tekstHostStorage = cache;
    window.__tekstHostStorageSet = (key, value) => {
      call("storageSet", [key, value], 5000).catch(() => {});
    };
    hydrated = true;
  }
  function refreshPhotoshopContext() {
    return call("getContext", [], 15000);
  }
  function applyPresetOnHost(payload) {
    return call("applyPreset", [payload], 180000);
  }
  function applyWarpOnHost(warp) {
    return call("applyWarp", [warp], 120000);
  }
  function renderPreviewOnHost(payload) {
    return call("renderPreview", [payload], 30000);
  }
  function copyStyleFromHost(currentConfig) {
    return call("copyStyle", [currentConfig], 120000);
  }
  function getFontInventoryFromHost(refresh = false) {
    return call("getFonts", [Boolean(refresh)], 15000);
  }
  function getFontFinderStatusFromHost() {
    return call("fontFinderStatus", [], 25000);
  }
  function getFontFinderFiltersFromHost() {
    return call("fontFinderFilters", [], 25000);
  }
  function searchFontFinderFamiliesFromHost(params) {
    return call("fontFinderSearch", [params || {}], 25000);
  }
  function installFontFinderFamiliesOnHost(families) {
    return call("installFontFinderFamilies", [families || []], 600000);
  }
  function pickFontFileFromHost() {
    return call("pickFontFile", []);
  }
  function openExternalOnHost(url) {
    return call("openExternal", [String(url || "")], 15000);
  }
  function downloadFontFromHost(dependency, options = {}) {
    const requestId = "font-" + ++sequence;
    const unsubscribe = onHostEvent("fontProgress", (data) => {
      if (!data || data.requestId !== requestId)
        return;
      if (typeof options.onProgress === "function")
        options.onProgress(data.loaded, data.total);
    });
    const onAbort = () => {
      call("cancelFont", [requestId], 5000).catch(() => {});
    };
    try {
      if (options.signal)
        options.signal.addEventListener("abort", onAbort);
    } catch (_) {}
    return call("downloadFont", [dependency, requestId], 180000).finally(() => {
      unsubscribe();
      try {
        if (options.signal)
          options.signal.removeEventListener("abort", onAbort);
      } catch (_) {}
    });
  }
  function exportFontPackageOnHost(dependencies) {
    return call("exportFontPackage", [dependencies], 120000);
  }
  function openPresetFileFromHost() {
    return call("openPresetFile", []);
  }
  function savePresetFileOnHost(payload, suggestedName) {
    return call("savePresetFile", [payload, suggestedName], 60000);
  }
  function notifyUiReady() {
    if (!bridge)
      return;
    call("uiReady", [], 5000).catch(() => {});
  }
  function subscribeSelection(onSelection) {
    const unsubscribe = onHostEvent("selection", onSelection);
    call("watchSelection", []).catch(() => {});
    return unsubscribe;
  }

  // js/font-manager-ui.js
  function el(id) {
    return document.getElementById(id);
  }
  function show(id) {
    const node = el(id);
    if (node)
      node.classList.remove("hidden");
  }
  function hide(id) {
    const node = el(id);
    if (node)
      node.classList.add("hidden");
  }
  function openModal() {
    if (document.body)
      document.body.classList.add("font-manager-open");
    show("font-manager-modal");
  }
  function closeModal() {
    hide("font-manager-modal");
    if (document.body)
      document.body.classList.remove("font-manager-open");
  }
  function setManagerState(step, tone) {
    const status = el("font-manager-status");
    if (status) {
      status.classList.remove("is-warning", "is-progress", "is-success");
      status.classList.add("is-" + tone);
    }
    const steps = ["missing", "progress", "complete", "check"];
    const activeIndex = steps.indexOf(step);
    document.querySelectorAll(".font-manager-step").forEach((item) => {
      const itemIndex = steps.indexOf(item.getAttribute("data-font-step"));
      const active = itemIndex === activeIndex;
      item.classList.toggle("is-active", active);
      item.classList.toggle("is-complete", itemIndex < activeIndex);
      if (active)
        item.setAttribute("aria-current", "step");
      else
        item.removeAttribute("aria-current");
    });
  }
  var FONT_SITE_SEARCHES = {
    dafont: {
      label: "DaFont",
      url: (family) => "https://www.dafont.com/search.php?q=" + encodeURIComponent(family)
    },
    fontsquirrel: {
      label: "Font Squirrel",
      url: (family) => "https://www.fontsquirrel.com/fonts/list/search?q=" + encodeURIComponent(family)
    },
    fontshare: {
      label: "Fontshare",
      url: (family) => "https://www.fontshare.com/search?q=" + encodeURIComponent(family)
    },
    web: {
      label: "Web search",
      url: (family) => "https://www.google.com/search?q=" + encodeURIComponent('"' + family + '" font download')
    }
  };
  function setSiteStatus(node, text, isError) {
    if (!node)
      return;
    node.textContent = text || "";
    node.classList.toggle("is-error", Boolean(isError));
  }
  async function openFontSite(siteKey, family, statusNode) {
    const site = FONT_SITE_SEARCHES[siteKey];
    if (!site)
      return;
    const url = site.url(family || "");
    setSiteStatus(statusNode, "Opening " + site.label + "…", false);
    try {
      if (hasHost()) {
        const result = await openExternalOnHost(url);
        if (result && result.copied) {
          setSiteStatus(statusNode, "Browser could not be opened (" + (result.reason || "permission denied") + "). Link copied to the clipboard — paste it into your browser: " + url, true);
          return;
        }
        setSiteStatus(statusNode, "Opened " + site.label + " in your browser.", false);
        return;
      }
      const opened = window.open(url, "_blank");
      if (!opened)
        throw new Error("the browser blocked the new window");
      setSiteStatus(statusNode, "Opened " + site.label + " in your browser.", false);
    } catch (err) {
      const reason = err && err.message ? err.message : String(err);
      setSiteStatus(statusNode, "Could not open " + site.label + ": " + reason + " — copy this link: " + url, true);
      console.warn("TeksT could not open " + site.label + ":", err);
    }
  }
  function renderMissingList(missingDeps, downloadedPostScripts = new Set) {
    const container = el("font-manager-list");
    if (!container)
      return;
    container.innerHTML = "";
    if (!missingDeps || missingDeps.length === 0) {
      const empty = document.createElement("div");
      empty.className = "font-manager-empty";
      empty.textContent = "All required fonts are already installed.";
      container.appendChild(empty);
      return;
    }
    for (const dep of missingDeps) {
      const card = document.createElement("div");
      card.className = "font-card";
      card.setAttribute("data-font-family", dep.family);
      const info = document.createElement("div");
      info.className = "font-card-info";
      const name = document.createElement("div");
      name.className = "font-card-name";
      name.textContent = (dep.family || "").toUpperCase();
      const meta = document.createElement("div");
      meta.className = "font-card-meta";
      const cat = document.createElement("span");
      cat.className = "font-card-category";
      cat.textContent = dep.category || "Typography";
      const req = document.createElement("span");
      req.className = "font-card-required";
      req.textContent = "Required by: " + (dep.presets || []).join(", ");
      const license = document.createElement("span");
      license.className = "font-card-license";
      license.textContent = (dep.style || "Regular") + " (" + (dep.postScript || "") + ") · " + (dep.license || "License unavailable");
      meta.appendChild(cat);
      meta.appendChild(req);
      meta.appendChild(license);
      if (dep.downloadUrl) {
        const source = document.createElement("span");
        source.className = "font-card-source";
        source.textContent = "Source: " + dep.downloadUrl;
        source.title = dep.downloadUrl;
        meta.appendChild(source);
      }
      info.appendChild(name);
      info.appendChild(meta);
      const isDownloaded = downloadedPostScripts.has(String(dep.postScript || "").toLowerCase());
      const status = document.createElement("div");
      status.className = "font-card-status " + (isDownloaded ? "is-downloaded" : "is-missing");
      status.textContent = isDownloaded ? "Downloaded, not installed. Restart Photoshop after installing." : "Status: Missing" + (dep.bytes ? "  ·  " + formatSize(dep.bytes) : "");
      const actions = document.createElement("div");
      actions.className = "font-card-actions";
      const dl = document.createElement("button");
      dl.type = "button";
      dl.className = "font-card-download";
      dl.textContent = isDownloaded ? "Downloaded" : dep.downloadable ? "Download" : "Unavailable";
      dl.setAttribute("data-font-family", dep.family);
      dl.disabled = isDownloaded || !dep.downloadable;
      actions.appendChild(dl);
      const siteStatus = document.createElement("div");
      siteStatus.className = "font-card-site-status";
      const sites = document.createElement("div");
      sites.className = "font-card-sites";
      for (const siteKey of Object.keys(FONT_SITE_SEARCHES)) {
        const siteButton = document.createElement("button");
        siteButton.type = "button";
        siteButton.className = "font-site-chip";
        siteButton.textContent = FONT_SITE_SEARCHES[siteKey].label;
        siteButton.title = "Search " + FONT_SITE_SEARCHES[siteKey].label + " for " + (dep.family || "this font");
        siteButton.addEventListener("click", () => openFontSite(siteKey, dep.family, siteStatus));
        sites.appendChild(siteButton);
      }
      card.appendChild(info);
      card.appendChild(status);
      card.appendChild(actions);
      card.appendChild(sites);
      card.appendChild(siteStatus);
      container.appendChild(card);
    }
  }
  function formatSize(bytes) {
    if (!bytes || bytes <= 0)
      return "";
    if (bytes < 1024)
      return bytes + " B";
    if (bytes < 1024 * 1024)
      return Math.round(bytes / 1024) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }
  function showMissingState(missingDeps, downloadedPostScripts = new Set) {
    setManagerState("missing", "warning");
    hide("font-manager-downloading");
    hide("font-manager-complete");
    hide("font-manager-check");
    show("font-manager-missing");
    renderMissingList(missingDeps, downloadedPostScripts);
    const title = el("font-manager-subtitle");
    if (title)
      title.textContent = "Missing fonts are searched online for an exact match. DaFont, Font Squirrel and Fontshare open in your browser for manual download; their terms do not allow TeksT to download from them automatically.";
  }
  function showDownloadingState() {
    setManagerState("progress", "progress");
    hide("font-manager-missing");
    hide("font-manager-complete");
    hide("font-manager-check");
    show("font-manager-downloading");
    const subtitle = el("font-manager-subtitle");
    if (subtitle)
      subtitle.textContent = "Downloading the font files required by your presets.";
  }
  function updateProgress(rows, done, total, currentProgress = 0) {
    const list = el("font-manager-progress-list");
    if (list) {
      list.innerHTML = "";
      for (const row of rows) {
        const div = document.createElement("div");
        div.className = "font-progress-row " + (row.status || "");
        const name = document.createElement("span");
        name.className = "font-progress-name";
        name.textContent = row.filename || row.family;
        const status = document.createElement("span");
        status.className = "font-progress-status";
        status.textContent = row.status === "done" ? "✓ Downloaded (not installed)" : row.status === "downloading" ? "Downloading" + (row.progressPct ? " " + row.progressPct + "%" : "") + "..." : row.status === "error" ? row.error || "Failed" : row.status === "cancelled" ? "Cancelled" : "Waiting...";
        div.appendChild(name);
        div.appendChild(status);
        list.appendChild(div);
      }
    }
    const label = el("font-manager-progress-label");
    if (label)
      label.textContent = "Downloading fonts...";
    const count = el("font-manager-progress-count");
    if (count)
      count.textContent = "Progress: " + done + "/" + total;
    const bar = el("font-manager-progress-bar");
    if (bar) {
      const pct = total > 0 ? Math.round((done + currentProgress) / total * 100) : 0;
      bar.style.width = pct + "%";
    }
    const pctLabel = el("font-manager-progress-pct");
    if (pctLabel) {
      const pct = total > 0 ? Math.round((done + currentProgress) / total * 100) : 0;
      pctLabel.textContent = pct + "%";
    }
  }
  function showCompleteState(message) {
    setManagerState("complete", "success");
    hide("font-manager-missing");
    hide("font-manager-downloading");
    hide("font-manager-check");
    show("font-manager-complete");
    const title = el("font-manager-subtitle");
    if (title)
      title.textContent = message || "Font files downloaded and verified.";
    const messageNode = el("font-manager-complete-message");
    if (messageNode)
      messageNode.textContent = message || "Font files downloaded and verified.";
    const sub = el("font-manager-complete-sub");
    if (sub)
      sub.textContent = "The files are not installed yet. Export the package, run its installer manually, restart Photoshop, then check again.";
  }
  function showCheckState(allInstalled, installed, stillMissing) {
    setManagerState("check", allInstalled ? "success" : "warning");
    hide("font-manager-missing");
    hide("font-manager-downloading");
    hide("font-manager-complete");
    show("font-manager-check");
    const title = el("font-manager-subtitle");
    const body = el("font-manager-check-body");
    const list = el("font-manager-check-list");
    if (list) {
      list.innerHTML = "";
      for (const dep of installed || []) {
        const row = document.createElement("div");
        row.className = "font-check-row is-installed";
        row.textContent = (dep.family || "") + " (" + (dep.postScript || "") + ")  ✓ Installed";
        list.appendChild(row);
      }
      for (const dep of stillMissing || []) {
        const row = document.createElement("div");
        row.className = "font-check-row is-missing";
        row.textContent = (dep.family || "") + " (" + (dep.postScript || "") + ")  ✗ Missing";
        list.appendChild(row);
      }
    }
    if (allInstalled) {
      if (title)
        title.textContent = "All required fonts are installed!";
      if (body)
        body.textContent = "Photoshop detected every required preset face.";
    } else {
      if (title)
        title.textContent = "Some fonts are still missing.";
      if (body)
        body.textContent = "Install the downloaded files and restart Photoshop before checking again.";
    }
    const downloadButton = el("btn-font-download-missing");
    if (downloadButton) {
      if (allInstalled)
        downloadButton.classList.add("hidden");
      else
        downloadButton.classList.remove("hidden");
    }
  }
  function setCancelEnabled(enabled) {
    const btn = el("btn-font-cancel");
    if (btn)
      btn.disabled = !enabled;
  }

  // js/font-finder-api.js
  var FONT_FINDER_API_BASE = "https://tools.carbonscans.com/fonts/api";
  var normalizeList = (values) => Array.from(new Set((Array.isArray(values) ? values : []).map((value) => String(value || "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  var buildFontFinderQuery = ({
    page = 1,
    perPage = 24,
    q = "",
    tags = [],
    genres = [],
    styles = [],
    collections = []
  } = {}) => {
    const params = [
      ["page", Math.max(1, Number(page) || 1)],
      ["per_page", Math.min(100, Math.max(1, Number(perPage) || 24))]
    ];
    const query = String(q || "").trim();
    if (query)
      params.push(["q", query]);
    [
      ["tag", tags],
      ["genre", genres],
      ["style", styles],
      ["collection", collections]
    ].forEach(([key, values]) => {
      const list = normalizeList(values);
      if (list.length)
        params.push([key, list.join(",")]);
    });
    return params.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join("&");
  };
  var requestJson = async (url, fetchImpl) => {
    const fetcher = fetchImpl || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
    if (!fetcher)
      throw new Error("This runtime does not provide network fetch.");
    const controller = typeof AbortController === "function" ? new AbortController : null;
    const timer = controller ? setTimeout(() => controller.abort(), 20000) : null;
    try {
      const response = await fetcher(url, {
        headers: { Accept: "application/json" },
        redirect: "error",
        signal: controller ? controller.signal : undefined
      });
      if (!response || !response.ok) {
        const status = response ? ` (HTTP ${response.status})` : "";
        throw new Error(response && response.status === 429 ? "Font FindeR is rate-limiting requests. Wait a moment and retry." : `Font FindeR request failed${status}.`);
      }
      const data = await response.json();
      if (!data || data.success === false)
        throw new Error("Font FindeR returned an invalid response.");
      return data;
    } finally {
      if (timer)
        clearTimeout(timer);
    }
  };
  var getFontFinderStatus = async (fetchImpl) => {
    const data = await requestJson(`${FONT_FINDER_API_BASE}/status`, fetchImpl);
    if (typeof data.enabled !== "boolean")
      throw new Error("Font FindeR returned an invalid status.");
    return data;
  };
  var getFontFinderFilters = async (fetchImpl) => {
    const data = await requestJson(`${FONT_FINDER_API_BASE}/filters`, fetchImpl);
    ["tags", "genres", "styles", "collections"].forEach((key) => {
      if (!Array.isArray(data[key]))
        throw new Error(`Font FindeR returned invalid ${key} filters.`);
    });
    return data;
  };
  var searchFontFinderFamilies2 = async (params = {}, fetchImpl) => {
    const query = buildFontFinderQuery(params);
    const data = await requestJson(`${FONT_FINDER_API_BASE}/fonts?${query}`, fetchImpl);
    if (!Array.isArray(data.families) || !data.pagination) {
      throw new Error("Font FindeR returned an invalid font list.");
    }
    return data;
  };

  // js/font-package.js
  var _uxpRequire5 = (name) => {
    try {
      const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
      if (typeof nativeRequire === "function")
        return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function")
        return window.require(name);
    } catch (_) {}
    return {};
  };
  var { storage: storage2 } = _uxpRequire5("uxp");

  // js/fontFinderInstall.js
  var DOWNLOAD_CONCURRENCY = 3;
  var MAX_FONT_COUNT = 24;
  var MAX_BATCH_DOWNLOAD_BYTES = 64 * 1024 * 1024;
  var REQUEST_TIMEOUT_MS = 60000;
  var _uxpRequire6 = (name) => {
    try {
      const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
      if (typeof nativeRequire === "function")
        return nativeRequire(name);
      if (typeof window !== "undefined" && typeof window.require === "function")
        return window.require(name);
    } catch (_) {}
    return {};
  };
  var { storage: uxpStorage } = _uxpRequire6("uxp");
  var safeFileName = (name, fallback = "font.otf") => {
    const clean = String(name || fallback).replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/[. ]+$/g, "").trim();
    const fileName = clean || fallback;
    const extension = /\.(ttf|otf)$/i.exec(fileName);
    if (/\.[a-z0-9]+$/i.test(fileName) && !extension) {
      throw new Error("Font FindeR returned an unsupported font file type.");
    }
    const suffix = extension ? extension[0] : ".otf";
    const stem = extension ? fileName.slice(0, -suffix.length) : fileName;
    return `${stem.slice(0, 110) || "font"}${suffix}`;
  };
  var getFontEntries = (families) => {
    const seen = new Set;
    const fonts = [];
    (families || []).forEach((family) => {
      if (!family || typeof family !== "object")
        return;
      (family && family.fonts || []).forEach((font) => {
        const id = Number(font && font.id);
        if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id))
          return;
        seen.add(id);
        fonts.push({
          id,
          family: String(family.family || font.family || ""),
          name: String(font.name || ""),
          fileName: safeFileName(font.file_name, `${font.name || id}.otf`)
        });
      });
    });
    if (fonts.length > MAX_FONT_COUNT) {
      throw new Error(`Select no more than ${MAX_FONT_COUNT} font files at a time.`);
    }
    return fonts;
  };
  var readFontBytes = async (response, maxBytes) => {
    const declaredSize = Number(response.headers && response.headers.get("content-length")) || 0;
    if (declaredSize > maxBytes)
      throw new Error("The font file exceeds the download size limit.");
    const reader = response.body && typeof response.body.getReader === "function" ? response.body.getReader() : null;
    if (!reader) {
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length > maxBytes)
        throw new Error("The font file exceeds the download size limit.");
      return bytes;
    }
    const chunks = [];
    let total = 0;
    while (true) {
      const part = await reader.read();
      if (part.done)
        break;
      const chunk = part.value instanceof Uint8Array ? part.value : new Uint8Array(part.value);
      total += chunk.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch (_) {}
        throw new Error("The font file exceeds the download size limit.");
      }
      chunks.push(chunk);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    chunks.forEach((chunk) => {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    });
    return bytes;
  };
  var fetchFontFile = async (font, options) => {
    const fetchImpl = options.fetchImpl || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
    if (!fetchImpl)
      throw new Error("This UXP runtime does not provide network fetch.");
    const controller = typeof AbortController === "function" ? new AbortController : null;
    const externalSignal = options.signal;
    let timedOut = false;
    let timer = null;
    const abortFromCaller = () => {
      if (controller)
        controller.abort();
    };
    if (externalSignal && externalSignal.aborted)
      abortFromCaller();
    else if (externalSignal)
      externalSignal.addEventListener("abort", abortFromCaller, { once: true });
    if (controller) {
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, REQUEST_TIMEOUT_MS);
    }
    try {
      const response = await fetchImpl(`${FONT_FINDER_API_BASE}/fonts/${font.id}/file`, {
        headers: { Accept: "font/ttf, font/otf, application/octet-stream" },
        redirect: "error",
        signal: controller ? controller.signal : externalSignal
      });
      if (!response || !response.ok) {
        throw new Error(`Font download failed for ${font.name || font.fileName} (HTTP ${response ? response.status : "unknown"}).`);
      }
      const bytes = await readFontBytes(response, MAX_FONT_DOWNLOAD_BYTES);
      if (!isValidFontBytes(bytes)) {
        throw new Error(`The downloaded file for ${font.name || font.fileName} is not a valid OpenType font.`);
      }
      return {
        id: font.id,
        family: font.family,
        name: font.name || font.fileName,
        fileName: font.fileName,
        sourceUrl: `${FONT_FINDER_API_BASE}/fonts/${font.id}/file`,
        checksum: fontChecksum(bytes),
        bytes
      };
    } catch (error) {
      if (timedOut)
        throw new Error(`Font download timed out for ${font.name || font.fileName}.`);
      if (externalSignal && externalSignal.aborted) {
        const cancelled = new Error("Font download was cancelled.");
        cancelled.name = "AbortError";
        throw cancelled;
      }
      throw error;
    } finally {
      if (timer)
        clearTimeout(timer);
      if (externalSignal)
        externalSignal.removeEventListener("abort", abortFromCaller);
    }
  };
  var fetchFontFinderFiles = async (families, options = {}) => {
    const fonts = getFontEntries(families);
    if (!fonts.length)
      return [];
    const files = new Array(fonts.length);
    let nextIndex = 0;
    let totalBytes = 0;
    let completed = 0;
    const worker = async () => {
      while (nextIndex < fonts.length) {
        if (options.signal && options.signal.aborted) {
          const cancelled = new Error("Font download was cancelled.");
          cancelled.name = "AbortError";
          throw cancelled;
        }
        const index = nextIndex++;
        const file = await fetchFontFile(fonts[index], options);
        totalBytes += file.bytes.byteLength;
        if (totalBytes > MAX_BATCH_DOWNLOAD_BYTES) {
          throw new Error("The selected fonts exceed the 64 MB batch download limit.");
        }
        files[index] = file;
        completed += 1;
        if (typeof options.onProgress === "function") {
          options.onProgress(completed, fonts.length, file);
        }
      }
    };
    await Promise.all(new Array(Math.min(DOWNLOAD_CONCURRENCY, fonts.length)).fill(null).map(() => worker()));
    return files;
  };

  // js/font-finder-zip.js
  var MAX_ZIP_SIZE = 64 * 1024 * 1024;
  var encoder = new TextEncoder;
  var crcTable = new Uint32Array(256);
  for (let index = 0;index < crcTable.length; index += 1) {
    let value = index;
    for (let bit = 0;bit < 8; bit += 1) {
      value = value & 1 ? 3988292384 ^ value >>> 1 : value >>> 1;
    }
    crcTable[index] = value >>> 0;
  }
  var crc32 = (bytes) => {
    let value = 4294967295;
    for (let index = 0;index < bytes.length; index += 1) {
      value = crcTable[(value ^ bytes[index]) & 255] ^ value >>> 8;
    }
    return (value ^ 4294967295) >>> 0;
  };
  var safeArchiveName = (name) => String(name || "Font_Family").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/[. ]+$/g, "").trim().slice(0, 100) || "Font_Family";
  var uniqueFontFiles = (files) => {
    const used = new Set;
    return files.map((file) => {
      const original = String(file.fileName || `font-${file.id}.otf`).replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/[. ]+$/g, "").trim() || `font-${file.id}.otf`;
      const dot = original.lastIndexOf(".");
      const stem = dot > 0 ? original.slice(0, dot) : original;
      const extension = dot > 0 ? original.slice(dot) : ".otf";
      let fileName = `${stem}${extension}`;
      for (let suffix = 2;used.has(fileName.toLowerCase()); suffix += 1) {
        fileName = `${stem}-${suffix}${extension}`;
      }
      used.add(fileName.toLowerCase());
      return { ...file, fileName };
    });
  };
  var makeHeader = (length, signature) => {
    const header = new Uint8Array(length);
    new DataView(header.buffer).setUint32(0, signature, true);
    return header;
  };
  var makeDosTimestamp = (date) => ({
    time: date.getHours() << 11 | date.getMinutes() << 5 | Math.floor(date.getSeconds() / 2),
    date: Math.max(1980, date.getFullYear()) - 1980 << 9 | date.getMonth() + 1 << 5 | date.getDate()
  });
  var createFontFinderZip = (files) => {
    if (!Array.isArray(files) || files.length === 0) {
      throw new Error("No downloadable font files were selected.");
    }
    const entries = uniqueFontFiles(files);
    const localRecords = [];
    const centralRecords = [];
    const timestamp = makeDosTimestamp(new Date);
    let totalSize = 0;
    let localOffset = 0;
    entries.forEach((file) => {
      const bytes = file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes);
      totalSize += bytes.byteLength;
      if (totalSize > MAX_ZIP_SIZE)
        throw new Error("The font family exceeds the 64 MB ZIP size limit.");
      const nameBytes = encoder.encode(file.fileName);
      if (nameBytes.length > 65535)
        throw new Error("A font filename is too long to add to the ZIP.");
      const checksum = crc32(bytes);
      const localHeader = makeHeader(30, 67324752);
      const localView = new DataView(localHeader.buffer);
      localView.setUint16(4, 20, true);
      localView.setUint16(6, 2048, true);
      localView.setUint16(8, 0, true);
      localView.setUint16(10, timestamp.time, true);
      localView.setUint16(12, timestamp.date, true);
      localView.setUint32(14, checksum, true);
      localView.setUint32(18, bytes.byteLength, true);
      localView.setUint32(22, bytes.byteLength, true);
      localView.setUint16(26, nameBytes.length, true);
      localRecords.push(localHeader, nameBytes, bytes);
      const centralHeader = makeHeader(46, 33639248);
      const centralView = new DataView(centralHeader.buffer);
      centralView.setUint16(4, 20, true);
      centralView.setUint16(6, 20, true);
      centralView.setUint16(8, 2048, true);
      centralView.setUint16(10, 0, true);
      centralView.setUint16(12, timestamp.time, true);
      centralView.setUint16(14, timestamp.date, true);
      centralView.setUint32(16, checksum, true);
      centralView.setUint32(20, bytes.byteLength, true);
      centralView.setUint32(24, bytes.byteLength, true);
      centralView.setUint16(28, nameBytes.length, true);
      centralView.setUint32(42, localOffset, true);
      centralRecords.push(centralHeader, nameBytes);
      localOffset += localHeader.length + nameBytes.length + bytes.byteLength;
    });
    const centralSize = centralRecords.reduce((size, record) => size + record.length, 0);
    const endRecord = makeHeader(22, 101010256);
    const endView = new DataView(endRecord.buffer);
    endView.setUint16(8, entries.length, true);
    endView.setUint16(10, entries.length, true);
    endView.setUint32(12, centralSize, true);
    endView.setUint32(16, localOffset, true);
    return new Blob([...localRecords, ...centralRecords, endRecord], { type: "application/zip" });
  };
  var downloadFontFinderZip = (files, familyName) => {
    if (typeof document === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) {
      throw new Error("Browser file downloads are unavailable in this runtime.");
    }
    const filename = `${safeArchiveName(familyName)}.zip`;
    const url = URL.createObjectURL(createFontFinderZip(files));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return filename;
  };

  // js/font-finder-ui.js
  var PAGE_SIZE = 24;
  var ALPHABET = ["#", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
  var API_BASE = "https://tools.carbonscans.com/fonts/api";
  var finder = {
    initialized: false,
    started: false,
    requestId: 0,
    queryTimer: null,
    query: "",
    page: 1,
    families: [],
    pagination: { total: 0, has_more: false },
    filters: { tags: [], genres: [], styles: [], collections: [] },
    filterData: null,
    loading: false,
    error: "",
    filtersOpen: false,
    sort: "name",
    uppercase: false,
    compact: false,
    previewText: "The only thing they fear is you.",
    downloading: new Set,
    saved: new Set,
    currentLetter: "",
    notice: "",
    noticeKind: "",
    previewObserver: null
  };
  var byId = (id) => document.getElementById(id);
  function getPanel() {
    return byId("font-finder-browser");
  }
  function getVisibleFamilies() {
    const families = finder.families.slice();
    if (finder.sort === "recent") {
      families.sort((a, b) => (Date.parse(b.newest_upload || "") || 0) - (Date.parse(a.newest_upload || "") || 0) || String(a.family || "").localeCompare(String(b.family || "")));
    } else if (finder.sort === "name") {
      families.sort((a, b) => String(a.family || "").localeCompare(String(b.family || "")));
    }
    return families;
  }
  function setStatus(message, kind = "") {
    const status = byId("font-finder-status");
    if (!status)
      return;
    status.textContent = message;
    status.className = `font-finder-status${kind ? ` is-${kind}` : ""}`;
  }
  function getSearchParams(page = 1) {
    return {
      page,
      perPage: PAGE_SIZE,
      q: finder.query,
      tags: finder.filters.tags,
      genres: finder.filters.genres,
      styles: finder.filters.styles,
      collections: finder.filters.collections
    };
  }
  function activeFilterCount() {
    return Object.values(finder.filters).reduce((total, values) => total + values.length, 0);
  }
  function updateControlState() {
    const filterButton = byId("font-finder-filter-toggle");
    const filterPanel = byId("font-finder-filter-panel");
    const clearFilters = byId("font-finder-clear-filters");
    const loadMore = byId("font-finder-load-more");
    const count = byId("font-finder-count");
    const search = byId("font-finder-search");
    const clearSearch = byId("font-finder-clear-search");
    const results = byId("font-finder-results");
    if (filterButton) {
      filterButton.setAttribute("aria-expanded", finder.filtersOpen ? "true" : "false");
      filterButton.classList.toggle("is-active", finder.filtersOpen);
      filterButton.textContent = `☷ Filters${activeFilterCount() ? ` · ${activeFilterCount()}` : ""}`;
    }
    if (filterPanel)
      filterPanel.classList.toggle("hidden", !finder.filtersOpen);
    if (clearFilters)
      clearFilters.classList.toggle("hidden", !activeFilterCount());
    if (loadMore)
      loadMore.classList.toggle("hidden", !finder.pagination.has_more || finder.loading);
    if (count)
      count.textContent = finder.pagination.total ? `${finder.pagination.total.toLocaleString()} families` : "";
    if (search && clearSearch)
      clearSearch.classList.toggle("hidden", !search.value);
    if (results) {
      results.classList.toggle("is-compact", finder.compact);
      results.setAttribute("aria-busy", finder.loading ? "true" : "false");
    }
    const sort = byId("font-finder-sort");
    if (sort)
      sort.value = finder.sort === "random" ? "name" : finder.sort;
    const density = byId("font-finder-density");
    if (density)
      density.setAttribute("aria-pressed", finder.compact ? "true" : "false");
  }
  function renderAlphabet() {
    const nav = byId("font-finder-alphabet");
    if (!nav)
      return;
    nav.replaceChildren();
    ALPHABET.forEach((letter) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = letter;
      button.dataset.fontLetter = letter;
      button.setAttribute("aria-label", letter === "#" ? "Other characters" : letter);
      button.setAttribute("aria-current", finder.currentLetter === letter ? "true" : "false");
      button.classList.toggle("is-current", finder.currentLetter === letter);
      button.disabled = finder.loading || !finder.pagination.total;
      nav.appendChild(button);
    });
  }
  function renderFilterPanel() {
    const container = document.querySelector(".font-finder-filter-groups");
    if (!container)
      return;
    container.replaceChildren();
    if (!finder.filterData) {
      const note = document.createElement("p");
      note.className = "font-finder-filter-note";
      note.textContent = "Loading filters…";
      container.appendChild(note);
      return;
    }
    [
      ["styles", "Styles"],
      ["tags", "Tags"],
      ["genres", "Genres"],
      ["collections", "Collections"]
    ].forEach(([key, title]) => {
      const values = finder.filterData[key] || [];
      if (!values.length)
        return;
      const group = document.createElement("details");
      group.className = "font-finder-filter-group";
      const summary = document.createElement("summary");
      summary.textContent = `${title}${finder.filters[key].length ? ` (${finder.filters[key].length})` : ""}`;
      group.appendChild(summary);
      const choices = document.createElement("div");
      choices.className = "font-finder-filter-choices";
      values.forEach((value) => {
        const choice = document.createElement("button");
        choice.type = "button";
        choice.className = "font-finder-filter-chip";
        choice.textContent = value;
        choice.dataset.fontFilterGroup = key;
        choice.dataset.fontFilterValue = value;
        choice.setAttribute("aria-pressed", finder.filters[key].includes(value) ? "true" : "false");
        choices.appendChild(choice);
      });
      group.appendChild(choices);
      container.appendChild(group);
    });
  }
  function getPreviewFont(family) {
    const fonts = Array.isArray(family.fonts) ? family.fonts : [];
    return fonts.find((font) => Number(font.id) === Number(family.default_font_id)) || fonts[0] || null;
  }
  function addLazyPreviewFont(card, font, preview) {
    const id = Number(font.id);
    if (!Number.isSafeInteger(id) || id <= 0)
      return;
    const fontFamily = `TeksTFontPreview${id}`;
    const applyFont = () => {
      const style = document.createElement("style");
      style.textContent = `@font-face{font-family:"${fontFamily}";src:url("${API_BASE}/fonts/${id}/file");font-display:swap;}`;
      card.appendChild(style);
      preview.style.fontFamily = `"${fontFamily}", sans-serif`;
    };
    if (typeof IntersectionObserver !== "function") {
      applyFont();
      return;
    }
    if (!finder.previewObserver) {
      finder.previewObserver = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting)
            return;
          const target = entry.target;
          const fontId = Number(target.dataset.previewFontId);
          const fontFamilyName = `TeksTFontPreview${fontId}`;
          const style = document.createElement("style");
          style.textContent = `@font-face{font-family:"${fontFamilyName}";src:url("${API_BASE}/fonts/${fontId}/file");font-display:swap;}`;
          target.appendChild(style);
          const previewNode = target.querySelector(".font-finder-card-preview");
          if (previewNode)
            previewNode.style.fontFamily = `"${fontFamilyName}", sans-serif`;
          finder.previewObserver.unobserve(target);
        });
      }, { rootMargin: "160px" });
    }
    card.dataset.previewFontId = String(id);
    finder.previewObserver.observe(card);
  }
  function renderFamilies() {
    const results = byId("font-finder-results");
    if (!results)
      return;
    if (finder.previewObserver)
      finder.previewObserver.disconnect();
    results.replaceChildren();
    if (finder.error) {
      setStatus(finder.error, "error");
      return;
    }
    const families = getVisibleFamilies();
    if (!families.length) {
      if (!finder.loading)
        setStatus(finder.query || activeFilterCount() ? "No fonts match these filters." : "No fonts found.");
      return;
    }
    if (finder.loading)
      setStatus("Loading fonts…");
    else if (finder.notice)
      setStatus(finder.notice, finder.noticeKind);
    else
      setStatus(`Showing ${families.length} of ${finder.pagination.total.toLocaleString()} font families.`);
    families.forEach((family) => {
      const card = document.createElement("article");
      card.className = "font-finder-card";
      const font = getPreviewFont(family);
      const title = document.createElement("div");
      title.className = "font-finder-card-heading";
      const identity = document.createElement("div");
      identity.className = "font-finder-card-identity";
      const name = document.createElement("h4");
      name.textContent = family.family || "Untitled family";
      const style = document.createElement("small");
      style.textContent = (family.styles || []).join(" · ") || "Font family";
      identity.append(name, style);
      const download = document.createElement("button");
      download.type = "button";
      download.className = "font-finder-download";
      download.dataset.fontFamilyId = String(family.id);
      download.disabled = finder.downloading.has(String(family.id));
      download.textContent = finder.downloading.has(String(family.id)) ? "Preparing…" : finder.saved.has(String(family.id)) ? "Saved" : hasHost() ? "↓ Download" : "↓ Download ZIP";
      download.setAttribute("aria-label", `Download ${family.family || "font family"}`);
      title.append(identity, download);
      const preview = document.createElement("div");
      preview.className = "font-finder-card-preview";
      preview.textContent = finder.uppercase ? finder.previewText.toUpperCase() : finder.previewText;
      if (font)
        addLazyPreviewFont(card, font, preview);
      const tags = document.createElement("div");
      tags.className = "font-finder-card-tags";
      [...family.tags || [], ...family.genres || []].slice(0, 7).forEach((value) => {
        const chip = document.createElement("span");
        chip.textContent = value;
        tags.appendChild(chip);
      });
      const meta = document.createElement("div");
      meta.className = "font-finder-card-meta";
      const postScript = document.createElement("span");
      postScript.textContent = font ? font.name : "No font files listed";
      const variants = document.createElement("span");
      variants.textContent = `${(family.fonts || []).length} ${(family.fonts || []).length === 1 ? "variant" : "variants"}`;
      meta.append(postScript, variants);
      card.append(title, tags, preview, meta);
      results.appendChild(card);
    });
  }
  async function loadFamilies({ page = 1, append = false } = {}) {
    const requestId = ++finder.requestId;
    finder.loading = true;
    finder.error = "";
    if (!append) {
      finder.notice = "";
      finder.noticeKind = "";
    }
    if (!append) {
      finder.page = page;
      finder.families = [];
      renderFamilies();
    }
    updateControlState();
    renderAlphabet();
    setStatus(append ? "Loading more fonts…" : "Searching Font FindeR…");
    try {
      const params = getSearchParams(page);
      const data = hasHost() ? await searchFontFinderFamiliesFromHost(params) : await searchFontFinderFamilies2(params);
      if (requestId !== finder.requestId)
        return;
      finder.families = append ? finder.families.concat(data.families || []) : data.families || [];
      finder.page = page;
      finder.pagination = data.pagination || { total: 0, has_more: false };
      finder.loading = false;
      finder.error = "";
      finder.notice = `Showing ${finder.families.length} of ${finder.pagination.total.toLocaleString()} font families.`;
      finder.noticeKind = "";
      renderFamilies();
      updateControlState();
      renderAlphabet();
    } catch (error) {
      if (requestId !== finder.requestId)
        return;
      finder.loading = false;
      finder.error = error && error.message ? error.message : "Could not load Font FindeR.";
      finder.started = false;
      setStatus(finder.error, "error");
      updateControlState();
      renderAlphabet();
    }
  }
  async function loadFontFinder() {
    if (finder.started)
      return;
    finder.started = true;
    setStatus("Connecting to Font FindeR…");
    try {
      const status = hasHost() ? await getFontFinderStatusFromHost() : await getFontFinderStatus();
      if (!status.enabled) {
        finder.started = false;
        finder.error = "Font FindeR is currently unavailable.";
        setStatus(finder.error, "error");
        return;
      }
      finder.filterData = hasHost() ? await getFontFinderFiltersFromHost() : await getFontFinderFilters();
      renderFilterPanel();
      await loadFamilies({ page: 1 });
    } catch (error) {
      finder.started = false;
      finder.error = error && error.message ? error.message : "Could not connect to Font FindeR.";
      setStatus(finder.error, "error");
    }
  }
  function toggleFilter(group, value) {
    if (!finder.filters[group])
      return;
    const selected = finder.filters[group];
    finder.filters[group] = selected.includes(value) ? selected.filter((item) => item !== value) : selected.concat(value);
    renderFilterPanel();
    updateControlState();
    loadFamilies({ page: 1 });
  }
  function familyRank(family) {
    const first = String(family || "").trim().toUpperCase().charAt(0);
    return /^[A-Z]$/.test(first) ? first.charCodeAt(0) - 64 : 0;
  }
  async function goToLetter(letter) {
    if (finder.loading || !finder.pagination.total)
      return;
    finder.currentLetter = letter;
    if (letter === "#") {
      await loadFamilies({ page: 1 });
      return;
    }
    const targetRank = letter.charCodeAt(0) - 64;
    let low = 1;
    let high = Math.ceil(finder.pagination.total / PAGE_SIZE);
    let answer = 1;
    try {
      while (low <= high) {
        const middle = Math.floor((low + high) / 2);
        const data = await searchFontFinderFamiliesFromHost(getSearchParams(middle));
        const last = data.families && data.families.length ? familyRank(data.families[data.families.length - 1].family) : 0;
        if (last >= targetRank) {
          answer = middle;
          high = middle - 1;
        } else {
          low = middle + 1;
        }
      }
      await loadFamilies({ page: answer });
      const results = byId("font-finder-results");
      if (results)
        results.scrollIntoView({ block: "start" });
    } catch (error) {
      finder.error = error && error.message ? error.message : "Could not open that letter.";
      setStatus(finder.error, "error");
    }
  }
  async function downloadFamily(id) {
    const family = finder.families.find((item) => String(item.id) === String(id));
    if (!family || finder.downloading.has(String(id)))
      return;
    finder.downloading.add(String(id));
    updateControlState();
    renderFamilies();
    finder.notice = `Preparing ${family.family} for download…`;
    finder.noticeKind = "";
    setStatus(`Preparing ${family.family} for download…`);
    try {
      if (!hasHost()) {
        const files = await fetchFontFinderFiles([family]);
        if (!files.length)
          throw new Error("This font family has no downloadable font files.");
        const filename = downloadFontFinderZip(files, family.family);
        finder.notice = `Download started: ${filename} (${files.length} font ${files.length === 1 ? "file" : "files"}). Check your browser downloads.`;
        finder.noticeKind = "success";
        setStatus(finder.notice, "success");
        return;
      }
      const result = await installFontFinderFamiliesOnHost([family]);
      if (result && result.cancelled) {
        finder.notice = "Download cancelled.";
        finder.noticeKind = "";
        setStatus("Download cancelled.");
        return;
      }
      if (!result || !result.ok)
        throw new Error(result && result.error ? result.error : "Font download failed.");
      finder.saved.add(String(id));
      finder.notice = `${family.family} saved in ${result.folderName}. On Windows, run Installer/Install_Fonts.bat to install it.`;
      finder.noticeKind = "success";
      setStatus(finder.notice, "success");
    } catch (error) {
      finder.notice = error && error.message ? error.message : `Could not download ${family.family}.`;
      finder.noticeKind = "error";
      setStatus(finder.notice, "error");
    } finally {
      finder.downloading.delete(String(id));
      renderFamilies();
      updateControlState();
    }
  }
  function setLibraryView(view) {
    document.querySelectorAll("[data-font-library-view]").forEach((button) => {
      const active = button.dataset.fontLibraryView === view;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
    });
    document.querySelectorAll("[data-font-library-panel]").forEach((panel) => {
      panel.classList.toggle("hidden", panel.dataset.fontLibraryPanel !== view);
    });
    if (view === "finder")
      loadFontFinder();
  }
  function initFontFinderUI() {
    if (finder.initialized)
      return;
    const panel = getPanel();
    if (!panel)
      return;
    finder.initialized = true;
    renderAlphabet();
    renderFilterPanel();
    setLibraryView("finder");
    document.querySelectorAll("[data-font-library-view]").forEach((button) => {
      button.addEventListener("click", () => setLibraryView(button.dataset.fontLibraryView));
    });
    const search = byId("font-finder-search");
    if (search) {
      search.addEventListener("input", () => {
        finder.query = search.value.trim();
        finder.currentLetter = "";
        finder.requestId += 1;
        finder.loading = false;
        finder.notice = "";
        finder.noticeKind = "";
        updateControlState();
        clearTimeout(finder.queryTimer);
        finder.queryTimer = setTimeout(() => loadFamilies({ page: 1 }), 350);
      });
    }
    const clearSearch = byId("font-finder-clear-search");
    if (clearSearch)
      clearSearch.addEventListener("click", () => {
        if (search) {
          search.value = "";
          search.dispatchEvent(new Event("input", { bubbles: true }));
          search.focus();
        }
      });
    const previewText = byId("font-finder-preview-text");
    if (previewText) {
      finder.previewText = previewText.value || finder.previewText;
      previewText.addEventListener("input", () => {
        finder.previewText = previewText.value || "Aa";
        document.querySelectorAll(".font-finder-card-preview").forEach((node) => {
          node.textContent = finder.uppercase ? finder.previewText.toUpperCase() : finder.previewText;
        });
      });
    }
    const uppercase = byId("font-finder-uppercase");
    if (uppercase)
      uppercase.addEventListener("click", () => {
        finder.uppercase = !finder.uppercase;
        uppercase.setAttribute("aria-pressed", finder.uppercase ? "true" : "false");
        document.querySelectorAll(".font-finder-card-preview").forEach((node) => {
          node.textContent = finder.uppercase ? finder.previewText.toUpperCase() : finder.previewText;
        });
      });
    const filterToggle = byId("font-finder-filter-toggle");
    if (filterToggle)
      filterToggle.addEventListener("click", () => {
        finder.filtersOpen = !finder.filtersOpen;
        updateControlState();
      });
    const filterPanel = byId("font-finder-filter-panel");
    if (filterPanel)
      filterPanel.addEventListener("click", (event) => {
        const choice = event.target.closest("[data-font-filter-group]");
        if (choice)
          toggleFilter(choice.dataset.fontFilterGroup, choice.dataset.fontFilterValue);
      });
    const clearFilters = byId("font-finder-clear-filters");
    if (clearFilters)
      clearFilters.addEventListener("click", () => {
        finder.filters = { tags: [], genres: [], styles: [], collections: [] };
        renderFilterPanel();
        updateControlState();
        loadFamilies({ page: 1 });
      });
    const sort = byId("font-finder-sort");
    if (sort)
      sort.addEventListener("change", () => {
        finder.sort = sort.value;
        renderFamilies();
      });
    const random = byId("font-finder-random");
    if (random)
      random.addEventListener("click", () => {
        if (!finder.pagination.total || finder.loading)
          return;
        finder.sort = "random";
        const pages = Math.max(1, Math.ceil(finder.pagination.total / PAGE_SIZE));
        const page = 1 + Math.floor(Math.random() * pages);
        loadFamilies({ page }).then(() => {
          for (let index = finder.families.length - 1;index > 0; index -= 1) {
            const other = Math.floor(Math.random() * (index + 1));
            [finder.families[index], finder.families[other]] = [finder.families[other], finder.families[index]];
          }
          renderFamilies();
        });
      });
    const density = byId("font-finder-density");
    if (density)
      density.addEventListener("click", () => {
        finder.compact = !finder.compact;
        updateControlState();
      });
    const alphabet = byId("font-finder-alphabet");
    if (alphabet)
      alphabet.addEventListener("click", (event) => {
        const button = event.target.closest("[data-font-letter]");
        if (button && !button.disabled)
          goToLetter(button.dataset.fontLetter);
      });
    const results = byId("font-finder-results");
    if (results)
      results.addEventListener("click", (event) => {
        const button = event.target.closest("[data-font-family-id]");
        if (button)
          downloadFamily(button.dataset.fontFamilyId);
      });
    const loadMore = byId("font-finder-load-more");
    if (loadMore)
      loadMore.addEventListener("click", () => {
        if (finder.pagination.has_more && !finder.loading)
          loadFamilies({ page: finder.page + 1, append: true });
      });
  }

  // js/preset-sharing.js
  var PRESET_SHARE_FORMAT = "tekSt-preset-share";
  var PRESET_SHARE_FORMAT_VERSION = 1;
  var PRESET_SHARE_PLUGIN_VERSION = "1.0.0";
  var MAX_PRESET_SHARE_BYTES = 5 * 1024 * 1024;
  var MAX_SHARED_PRESETS = 200;
  var FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);
  var ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
  var CATEGORY_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
  function isRecord(value) {
    return Boolean(value && typeof value === "object" && !Array.isArray(value));
  }
  function safeString(value, fallback) {
    return typeof value === "string" && value.trim() ? value.trim() : fallback;
  }
  function getPresetShareByteSize(text) {
    let bytes = 0;
    for (let index = 0;index < text.length; index += 1) {
      const code = text.charCodeAt(index);
      if (code <= 127) {
        bytes += 1;
      } else if (code <= 2047) {
        bytes += 2;
      } else if (code >= 55296 && code <= 56319 && index + 1 < text.length) {
        const next = text.charCodeAt(index + 1);
        if (next >= 56320 && next <= 57343) {
          bytes += 4;
          index += 1;
        } else {
          bytes += 3;
        }
      } else {
        bytes += 3;
      }
      if (bytes > MAX_PRESET_SHARE_BYTES)
        return bytes;
    }
    return bytes;
  }
  function assertSafeJsonTree(root) {
    const stack = [{ value: root, depth: 0 }];
    let nodeCount = 0;
    while (stack.length) {
      const current = stack.pop();
      nodeCount += 1;
      if (nodeCount > 1e5)
        throw new Error("Preset file contains too much data.");
      if (current.depth > 40)
        throw new Error("Preset file nesting is too deep.");
      const value = current.value;
      if (typeof value === "number" && !Number.isFinite(value)) {
        throw new Error("Preset file contains an invalid number.");
      }
      if (typeof value === "string" && value.length > 500000) {
        throw new Error("Preset file contains an oversized text value.");
      }
      if (Array.isArray(value)) {
        if (value.length > 1e4)
          throw new Error("Preset file contains an oversized list.");
        for (let index = 0;index < value.length; index += 1) {
          stack.push({ value: value[index], depth: current.depth + 1 });
        }
      } else if (isRecord(value)) {
        const keys = Object.keys(value);
        if (keys.length > 1e4)
          throw new Error("Preset file contains too many properties.");
        for (const key of keys) {
          if (FORBIDDEN_KEYS.has(key))
            throw new Error("Preset file contains an unsafe property.");
          if (key.length > 128)
            throw new Error("Preset file contains an oversized property name.");
          stack.push({ value: value[key], depth: current.depth + 1 });
        }
      }
    }
  }
  function validatePortablePreset(preset, index) {
    if (!isRecord(preset))
      throw new Error(`Preset ${index + 1} is not a JSON object.`);
    if (typeof preset.id !== "string" || !ID_PATTERN.test(preset.id)) {
      throw new Error(`Preset ${index + 1} has an invalid identity.`);
    }
    if (typeof preset.name !== "string" || !preset.name.trim() || preset.name.length > 200) {
      throw new Error(`Preset ${index + 1} has an invalid name.`);
    }
    if (typeof preset.category !== "string" || !CATEGORY_PATTERN.test(preset.category) || preset.category === "favorites") {
      throw new Error(`Preset "${preset.name}" has an invalid folder identifier.`);
    }
    for (const key of ["typography", "warp", "fill"]) {
      if (!isRecord(preset[key])) {
        throw new Error(`Preset "${preset.name}" is missing valid ${key} configuration.`);
      }
    }
  }
  function compareVersions(left, right) {
    const parse = (version) => {
      if (typeof version !== "string" || !/^\d+(?:\.\d+){0,3}$/.test(version))
        return null;
      return version.split(".").map((part) => Number(part));
    };
    const a = parse(left);
    const b = parse(right);
    if (!a || !b)
      return null;
    for (let index = 0;index < Math.max(a.length, b.length); index += 1) {
      const av = a[index] || 0;
      const bv = b[index] || 0;
      if (av !== bv)
        return av > bv ? 1 : -1;
    }
    return 0;
  }
  function buildPresetSharePackage(presets, options = {}) {
    if (!Array.isArray(presets) || presets.length === 0) {
      throw new Error("Select at least one preset to export.");
    }
    if (presets.length > MAX_SHARED_PRESETS) {
      throw new Error(`A share file can contain at most ${MAX_SHARED_PRESETS} presets.`);
    }
    const exportedAt = options.exportedAt || new Date().toISOString();
    const pluginVersion = options.pluginVersion || PRESET_SHARE_PLUGIN_VERSION;
    const defaultAuthor = safeString(options.author, "TeksT User");
    const ids = new Set;
    const entries = presets.map((preset, index) => {
      validatePortablePreset(preset, index);
      if (ids.has(preset.id))
        throw new Error(`Preset identity "${preset.id}" appears more than once.`);
      ids.add(preset.id);
      const copy = JSON.parse(JSON.stringify(preset));
      delete copy.isCustom;
      assertSafeJsonTree(copy);
      const previous = isRecord(copy.tekStSharing) ? copy.tekStSharing : {};
      const storedCreatedAt = previous.createdAt || copy.createdAt;
      const hasRecordedCreationDate = Boolean(storedCreatedAt && storedCreatedAt !== "Date not recorded");
      return {
        preset: copy,
        metadata: {
          author: safeString(previous.author || copy.author, defaultAuthor),
          version: safeString(previous.version || copy.version, pluginVersion),
          createdAt: safeString(hasRecordedCreationDate ? storedCreatedAt : "", exportedAt),
          createdAtEstimated: !hasRecordedCreationDate || previous.createdAtEstimated === true,
          exportedAt
        }
      };
    });
    return {
      format: PRESET_SHARE_FORMAT,
      formatVersion: PRESET_SHARE_FORMAT_VERSION,
      pluginVersion,
      exportedAt,
      presets: entries
    };
  }
  function parsePresetShareFile(raw) {
    if (typeof raw !== "string" || raw.length === 0) {
      throw new Error("The selected preset file is empty.");
    }
    if (getPresetShareByteSize(raw) > MAX_PRESET_SHARE_BYTES) {
      throw new Error("Preset file exceeds the 5 MB import limit.");
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (_) {
      throw new Error("This file is not valid JSON.");
    }
    assertSafeJsonTree(parsed);
    let records;
    let formatVersion = 0;
    let pluginVersion = "";
    let exportedAt = "";
    let isLegacy = false;
    if (Array.isArray(parsed)) {
      records = parsed.map((preset) => ({ preset, metadata: {} }));
      isLegacy = true;
    } else if (isRecord(parsed) && parsed.format === PRESET_SHARE_FORMAT) {
      if (!Number.isInteger(parsed.formatVersion) || parsed.formatVersion < 1) {
        throw new Error("The preset sharing format version is invalid.");
      }
      if (!Array.isArray(parsed.presets))
        throw new Error("The preset file has no preset list.");
      formatVersion = parsed.formatVersion;
      pluginVersion = typeof parsed.pluginVersion === "string" ? parsed.pluginVersion : "";
      exportedAt = typeof parsed.exportedAt === "string" ? parsed.exportedAt : "";
      records = parsed.presets.map((entry) => {
        if (!isRecord(entry) || !isRecord(entry.preset)) {
          throw new Error("The preset file contains a malformed entry.");
        }
        return {
          preset: entry.preset,
          metadata: isRecord(entry.metadata) ? entry.metadata : {}
        };
      });
    } else if (isRecord(parsed) && typeof parsed.id === "string") {
      records = [{ preset: parsed, metadata: {} }];
      isLegacy = true;
    } else {
      throw new Error("This is not a TeksT preset or preset sharing file.");
    }
    if (records.length === 0)
      throw new Error("No presets were found in this file.");
    if (records.length > MAX_SHARED_PRESETS) {
      throw new Error(`A share file can contain at most ${MAX_SHARED_PRESETS} presets.`);
    }
    const ids = new Set;
    records.forEach((record, index) => {
      validatePortablePreset(record.preset, index);
      if (ids.has(record.preset.id)) {
        throw new Error(`The file contains duplicate preset identity "${record.preset.id}".`);
      }
      ids.add(record.preset.id);
      const meta = record.metadata;
      const hasCreatedAt = typeof meta.createdAt === "string" && Boolean(meta.createdAt.trim());
      record.metadata = {
        author: safeString(meta.author, "Unknown author"),
        version: safeString(meta.version, pluginVersion || "Legacy"),
        createdAt: safeString(meta.createdAt, exportedAt || "Date not recorded"),
        createdAtEstimated: meta.createdAtEstimated === true || !hasCreatedAt,
        exportedAt: safeString(meta.exportedAt, exportedAt || "Date not recorded")
      };
    });
    const versionComparison = pluginVersion ? compareVersions(pluginVersion, PRESET_SHARE_PLUGIN_VERSION) : null;
    return {
      records,
      formatVersion,
      pluginVersion,
      exportedAt,
      isLegacy,
      isNewerFormat: formatVersion > PRESET_SHARE_FORMAT_VERSION,
      isNewerPlugin: versionComparison === 1,
      hasUnrecognizedVersion: Boolean(pluginVersion && versionComparison === null)
    };
  }
  function createImportResolution(preset, resolution, name, usedIds) {
    if (resolution === "skip")
      return null;
    if (resolution !== "replace" && resolution !== "rename" && resolution !== "keep-both") {
      throw new Error("Choose a valid duplicate handling option.");
    }
    if (resolution === "rename" && (!String(name || "").trim() || String(name).trim().length > 200)) {
      throw new Error("Enter a new preset name (up to 200 characters).");
    }
    const copy = JSON.parse(JSON.stringify(preset));
    if (resolution === "replace")
      return copy;
    if (resolution === "rename")
      copy.name = String(name).trim();
    const occupied = usedIds instanceof Set ? usedIds : new Set(usedIds || []);
    let newId = "";
    for (let attempt = 0;attempt < 20; attempt += 1) {
      newId = `import-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${attempt}`;
      if (!occupied.has(newId))
        break;
      newId = "";
    }
    if (!newId)
      throw new Error("Could not generate a unique preset identity.");
    copy.id = newId;
    return copy;
  }

  // js/ai-prompt-builder.js
  var PRESET_TEMPLATE = {
    id: "ai-custom-sfx",
    name: "Preset Name",
    category: "sample",
    sampleText: "SFX",
    description: "Short visual description of the text effect",
    typography: {
      fontFamily: "Anton",
      fontPostScript: "Anton-Regular",
      fontDownloadUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/anton/Anton-Regular.ttf",
      fontLicenseUrl: "https://raw.githubusercontent.com/google/fonts/main/ofl/anton/OFL.txt",
      fontLicense: "SIL Open Font License 1.1",
      fontSize: 84,
      tracking: 0,
      leading: 84,
      horizontalScale: 100,
      verticalScale: 100,
      allCaps: true
    },
    warp: {
      style: "none",
      mode: "native",
      bend: 0,
      horizontalDistortion: 0,
      verticalDistortion: 0,
      direction: "horizontal"
    },
    fill: {
      type: "solid",
      gradientType: "linear",
      angle: 0,
      solidColor: "#FFFFFF",
      stops: []
    },
    stroke: {
      enabled: true,
      color: "#111111",
      width: 6,
      position: "outside",
      multiStroke: false,
      secondaryColor: "#FFFFFF",
      secondaryWidth: 0
    },
    shadow: {
      dropShadow: {
        enabled: false,
        color: "#000000",
        opacity: 60,
        angle: 135,
        distance: 8,
        blur: 6,
        spread: 0
      },
      innerShadow: {
        enabled: false,
        color: "#000000",
        opacity: 35,
        angle: 135,
        distance: 3,
        blur: 4
      }
    },
    effects: {
      outerGlow: { enabled: false, color: "#FFFFFF", opacity: 50, size: 8 },
      innerGlow: { enabled: false, color: "#FFFFFF", opacity: 40, size: 4 },
      bevelEmboss: { enabled: false, depth: 100, size: 4, angle: 120 },
      satin: { enabled: false, color: "#000000", opacity: 25, distance: 6 }
    }
  };
  function buildPrompt() {
    const exportedAt = new Date().toISOString();
    const shareTemplate = buildPresetSharePackage([PRESET_TEMPLATE], {
      author: "TeksT User",
      exportedAt,
      pluginVersion: PRESET_SHARE_PLUGIN_VERSION
    });
    return [
      "You are a senior Photoshop type designer. Your job is to recreate the lettering in the attached reference image as one editable TeksT preset.",
      "STEP 1 - Analyze the image before writing JSON. Describe to yourself: the exact letterforms and weight, letter spacing and line height, horizontal/vertical stretch, uppercase or mixed case, fill color or gradient direction and stops, stroke color/width/position, drop shadow and inner shadow (color, opacity, angle, distance, blur), outer/inner glow, bevel, satin, and any warp (arch, bulge, flag, wave, rise, perspective, rotation).",
      "STEP 2 - Create exactly one preset that reproduces what is visible. Match the effect that is actually in the image rather than adding every effect TeksT supports, and leave unrelated features disabled.",
      "STEP 3 - Return the preset as an actual downloadable .json file attachment, created with your file/artifact tool and named tekst-preset-<preset-id>.json. The file must contain only the complete TeksT import/export package shown below, with your values substituted. Do not print the JSON in the chat and do not wrap the file content in Markdown code fences. If this chat cannot create downloadable files, say so clearly first and only then paste the complete raw JSON as a fallback. Never claim a file exists or invent a download link.",
      'STEP 4 - After the file, print a short plain-text "Font source" block containing: the font family and PostScript name used by the preset, the direct URL of the exact font file that gets downloaded (not a preview page, gallery or search result), and the license name with its license URL. Every address must be one you actually opened and verified for this font. If you cannot confirm a working direct file URL, replace the font with one whose file URL you can confirm and use that font in the preset instead.',
      "Package structure to preserve exactly (these are placeholder values; replace them with values for the reference image):",
      JSON.stringify(shareTemplate, null, 2),
      "Field rules:",
      "- Keep the package keys, format, formatVersion, pluginVersion, and metadata shape unchanged. presets must contain exactly one entry, with the generated preset at presets[0].preset.",
      "- Keep every preset property shown in the template, in the same nesting. Use finite numbers and 6-digit hex colors like #1A1A1A. Never use null, comments, or trailing commas.",
      '- id: unique lowercase kebab-case (letters, digits, hyphens), for example grunge-chrome-badge. category must stay "sample". name: short human title, max 200 characters. description: one factual sentence about the look.',
      "- sampleText: 1-10 characters that suit the effect (usually the word in the image if it is short, otherwise a short word such as SFX or SAMPLE). Do not put a long sentence here.",
      "- typography: exactly one font, and it must be a font that really exists and can be downloaded from the internet today, never an invented name or a lookalike you cannot source. fontFamily is the real published family name, exactly as that font is distributed, and fontPostScript is the PostScript name printed inside that font file (for example Anton / Anton-Regular); never guess either name, never add fallback or alternative families. The font may come from any source on the internet (Google Fonts, DaFont, Font Squirrel, Fontshare, a foundry, a GitHub repository, etc.); TeksT can download it automatically as long as you provide a working direct file URL. Put that URL in typography.fontDownloadUrl, the license URL in typography.fontLicenseUrl, and the license name in typography.fontLicense. If the exact face in the image is unavailable anywhere, choose the closest real, downloadable family and say so in description. fontSize is in points (20-600); tracking is Photoshop tracking in 1/1000 em (-200 to 400); leading is line height in points and should be 0.8-1.4 x fontSize; horizontalScale and verticalScale are percentages (50-150, 100 = normal); allCaps is a boolean.",
      "- font download address: put the URL in typography.fontDownloadUrl (and the license URL in typography.fontLicenseUrl). The URL must serve the actual font file for the family and face in the preset, from any host you can reach today. For a Google Fonts family that is the raw file in the Google Fonts repository: https://raw.githubusercontent.com/google/fonts/main/<ofl|apache|ufl>/<family-directory>/<FontFile>.ttf (or .otf), for example https://raw.githubusercontent.com/google/fonts/main/ofl/anton/Anton-Regular.ttf. For other sources use that host's direct file link. Use the real repository directory and file name, not a reconstruction from the family name. Never report a search page, a specimen or download page, a CSS stylesheet, a .zip archive, a temporary CDN link, or any address you did not open and confirm returns that font file.",
      "- font license: report the license of that exact file (SIL Open Font License 1.1, Apache License 2.0, or CC0 for free commercial use; do not pick a font whose license forbids embedding or commercial use) together with its license URL, which for Google Fonts is the OFL.txt or LICENSE.txt file in the same repository directory.",
      '- warp: style must be one of none, arc, arcLower, arcUpper, arch, bulge, shellLower, shellUpper, flag, wave, fish, rise, fisheye, inflate, squeeze, twist, wedge, slant. mode is "native" for all of these except wedge and slant, which must use "custom". bend is -100 to 100, horizontalDistortion and verticalDistortion are -100 to 100, direction is "horizontal" or "vertical". Use style "none" with all values 0 when the text is straight.',
      '- fill: type "solid" uses solidColor and an empty stops array; type "gradient" needs gradientType "linear" or "radial", angle -180 to 180, and 2-6 stops sorted by position with {"position": 0-100, "color": "#RRGGBB"}. Sample the real colors from the image.',
      '- stroke: width 1-100 px; position is "outside", "center", or "inside". For a double outline set multiStroke true and make secondaryWidth larger than width with a different secondaryColor. Set enabled false and width 0 when there is no outline.',
      "- shadow.dropShadow and shadow.innerShadow: enabled boolean, color hex, opacity 0-100, angle -180 to 180, distance 0-100 px, blur 0-100 px, spread 0-100 (drop shadow only). Use angle around 135 for light from the upper left and around -45 to -90 for inner shadows.",
      "- effects: outerGlow, innerGlow, bevelEmboss, satin each have enabled; colors are hex, opacity 0-100, size/distance 0-100 px, depth 0-300, angle -180 to 180. Enable only effects that are visible in the image.",
      '- exportedAt and metadata.exportedAt must be the same valid ISO 8601 UTC timestamp. Use it for metadata.createdAt too and keep createdAtEstimated true. metadata.author may be "TeksT User"; metadata.version may stay "1.0.0".',
      "- The only extra typography keys allowed are fontDownloadUrl, fontLicenseUrl and fontLicense; do not add any other keys, code, scripts, HTML, provider data, image URLs, base64 data, or Photoshop features TeksT does not expose.",
      "Before you finish, verify: the file is valid JSON, there is exactly one preset, every property from the template exists, all hex colors are 6 digits, every number is finite and inside the ranges above, the enabled effects genuinely match the reference image, the chosen font family exists online, the reported font file URL and license URL actually resolve to that family's file and license, and the PostScript name matches that font file."
    ].join(`

`);
  }
  function updatePrompt() {
    const prompt = document.getElementById("ai-preset-prompt");
    if (prompt)
      prompt.value = buildPrompt();
  }
  async function copyText(text) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {}
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText({ "text/plain": text });
        return true;
      }
    } catch (_) {}
    try {
      return document.execCommand("copy");
    } catch (_) {
      return false;
    }
  }
  function initAiPromptBuilder() {
    const panel = document.querySelector('[data-footer-settings-panel="ai"]');
    if (!panel || panel.dataset.promptBuilderReady === "true")
      return;
    panel.dataset.promptBuilderReady = "true";
    const prompt = document.getElementById("ai-preset-prompt");
    const status = document.getElementById("ai-status");
    const copyButton = document.getElementById("ai-select-prompt");
    const copyPrompt = async () => {
      updatePrompt();
      prompt.focus();
      prompt.select();
      const copied = await copyText(prompt.value);
      if (copied) {
        status.textContent = "Prompt copied. Paste it with your reference image into a vision-capable AI, then download its .json attachment and import it into TeksT.";
      } else {
        status.textContent = "Prompt selected. Press Ctrl+C to copy it, then paste it with your reference image into a vision-capable AI and import the returned .json attachment.";
      }
    };
    copyButton.addEventListener("click", copyPrompt);
    copyButton.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        copyPrompt();
      }
    });
    updatePrompt();
  }

  // presets/sample.js
  var sample_default = [
    {
      id: "comic-boom-outline",
      name: "BOOM! Double Ink",
      category: "sample",
      sampleText: "BOOM!",
      description: "Fiery orange-red comic brush lettering with tight dark ink stroke and crisp white outer sticker outline.",
      typography: {
        fontFamily: "Permanent Marker",
        fontPostScript: "PermanentMarker-Regular",
        fontSize: 84,
        tracking: 15,
        leading: 82,
        horizontalScale: 102,
        verticalScale: 110,
        allCaps: true
      },
      warp: {
        style: "rise",
        mode: "native",
        bend: 22,
        horizontalDistortion: 10,
        verticalDistortion: 8,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -90,
        solidColor: "#FF5E1A",
        stops: [
          {
            position: 0,
            color: "#FF7B1C"
          },
          {
            position: 55,
            color: "#E63917"
          },
          {
            position: 100,
            color: "#B91C1C"
          }
        ]
      },
      stroke: {
        enabled: true,
        color: "#111113",
        width: 7,
        position: "outside",
        multiStroke: true,
        secondaryColor: "#FFFFFF",
        secondaryWidth: 13
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#000000",
          opacity: 95,
          angle: 135,
          distance: 8,
          blur: 2,
          spread: 70
        },
        innerShadow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 40,
          angle: -90,
          distance: 2,
          blur: 2
        }
      },
      effects: {
        outerGlow: {
          enabled: true,
          color: "#DC2626",
          opacity: 55,
          size: 10
        },
        innerGlow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 40,
          size: 4
        },
        bevelEmboss: {
          enabled: false,
          depth: 100,
          size: 4,
          angle: 120
        },
        satin: {
          enabled: false,
          color: "#000000",
          opacity: 25,
          distance: 6
        }
      }
    },
    {
      id: "comic-thud-violet",
      name: "THUD! Heavy Drop",
      category: "sample",
      sampleText: "THUD",
      description: "Webtoon-style tall condensed impact with violet-to-crimson gradient, crisp white border, and heavy bulge.",
      typography: {
        fontFamily: "Anton",
        fontPostScript: "Anton-Regular",
        fontSize: 88,
        tracking: 10,
        leading: 84,
        horizontalScale: 94,
        verticalScale: 122,
        allCaps: true
      },
      warp: {
        style: "bulge",
        mode: "native",
        bend: 38,
        horizontalDistortion: 0,
        verticalDistortion: 16,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -90,
        solidColor: "#4F46E5",
        stops: [
          {
            position: 0,
            color: "#4338CA"
          },
          {
            position: 50,
            color: "#7E22CE"
          },
          {
            position: 100,
            color: "#BE185D"
          }
        ]
      },
      stroke: {
        enabled: true,
        color: "#FFFFFF",
        width: 7,
        position: "outside",
        multiStroke: false,
        secondaryColor: "#1E1B4B",
        secondaryWidth: 12
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#09090B",
          opacity: 65,
          angle: 135,
          distance: 6,
          blur: 6,
          spread: 0
        },
        innerShadow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 40,
          angle: -90,
          distance: 2,
          blur: 2
        }
      },
      effects: {
        outerGlow: {
          enabled: false,
          color: "#7E22CE",
          opacity: 40,
          size: 10
        },
        innerGlow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 30,
          size: 4
        },
        bevelEmboss: {
          enabled: false,
          depth: 100,
          size: 4,
          angle: 120
        },
        satin: {
          enabled: false,
          color: "#000000",
          opacity: 25,
          distance: 6
        }
      }
    },
    {
      id: "comic-kaboom-impact",
      name: "KABOOM! Impact",
      category: "sample",
      sampleText: "KABOOM!",
      description: "High-contrast yellow-to-red explosive comic burst with heavy black outline and hard offset shadow.",
      typography: {
        fontFamily: "Bangers",
        fontPostScript: "Bangers-Regular",
        fontSize: 88,
        tracking: 40,
        leading: 84,
        horizontalScale: 108,
        verticalScale: 115,
        allCaps: true
      },
      warp: {
        style: "bulge",
        mode: "native",
        bend: 42,
        horizontalDistortion: 10,
        verticalDistortion: 18,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -90,
        solidColor: "#FFE600",
        stops: [
          {
            position: 0,
            color: "#FFF23B"
          },
          {
            position: 55,
            color: "#FF9800"
          },
          {
            position: 100,
            color: "#E51919"
          }
        ]
      },
      stroke: {
        enabled: true,
        color: "#0F0F12",
        width: 10,
        position: "outside",
        multiStroke: true,
        secondaryColor: "#FFFFFF",
        secondaryWidth: 16
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#000000",
          opacity: 100,
          angle: 135,
          distance: 12,
          blur: 0,
          spread: 100
        },
        innerShadow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 40,
          angle: -90,
          distance: 3,
          blur: 0
        }
      },
      effects: {
        outerGlow: {
          enabled: false,
          color: "#FF9800",
          opacity: 65,
          size: 14
        },
        innerGlow: {
          enabled: true,
          color: "#FFFFFF",
          opacity: 45,
          size: 4
        },
        bevelEmboss: {
          enabled: false,
          depth: 120,
          size: 5,
          angle: 120
        },
        satin: {
          enabled: false,
          color: "#FF4500",
          opacity: 35,
          distance: 8
        }
      }
    },
    {
      id: "comic-zap-bolt",
      name: "ZAP! Electric Bolt",
      category: "sample",
      sampleText: "ZAP!!",
      description: "Sharp kinetic slant with electric cyan-white gradient and razor black-blue double outline.",
      typography: {
        fontFamily: "Black Ops One",
        fontPostScript: "BlackOpsOne-Regular",
        fontSize: 82,
        tracking: 25,
        leading: 80,
        horizontalScale: 100,
        verticalScale: 110,
        allCaps: true
      },
      warp: {
        style: "slant",
        mode: "custom",
        bend: 28,
        horizontalDistortion: 26,
        verticalDistortion: -12,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: 110,
        solidColor: "#00E5FF",
        stops: [
          {
            position: 0,
            color: "#FFFFFF"
          },
          {
            position: 45,
            color: "#26E6FF"
          },
          {
            position: 100,
            color: "#0072FF"
          }
        ]
      },
      stroke: {
        enabled: true,
        color: "#091124",
        width: 8,
        position: "outside",
        multiStroke: true,
        secondaryColor: "#FFE600",
        secondaryWidth: 13
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#060B19",
          opacity: 95,
          angle: 145,
          distance: 10,
          blur: 2,
          spread: 80
        },
        innerShadow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 50,
          angle: 90,
          distance: 2,
          blur: 2
        }
      },
      effects: {
        outerGlow: {
          enabled: true,
          color: "#38BDF8",
          opacity: 65,
          size: 16
        },
        innerGlow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 40,
          size: 4
        },
        bevelEmboss: {
          enabled: false,
          depth: 100,
          size: 4,
          angle: 120
        },
        satin: {
          enabled: false,
          color: "#000000",
          opacity: 30,
          distance: 6
        }
      }
    },
    {
      id: "comic-whoosh-speed",
      name: "WHOOSH! Speed Rise",
      category: "sample",
      sampleText: "WHOOSH!",
      description: "Forward-rushing perspective rise for action panels and motion trails.",
      typography: {
        fontFamily: "Anton",
        fontPostScript: "Anton-Regular",
        fontSize: 74,
        tracking: 60,
        leading: 72,
        horizontalScale: 112,
        verticalScale: 96,
        allCaps: true
      },
      warp: {
        style: "rise",
        mode: "native",
        bend: 24,
        horizontalDistortion: 32,
        verticalDistortion: 0,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: 0,
        solidColor: "#FFFFFF",
        stops: [
          {
            position: 0,
            color: "#FF3B30"
          },
          {
            position: 60,
            color: "#FF9500"
          },
          {
            position: 100,
            color: "#FFFFFF"
          }
        ]
      },
      stroke: {
        enabled: true,
        color: "#141418",
        width: 7,
        position: "outside",
        multiStroke: false,
        secondaryColor: "#FFFFFF",
        secondaryWidth: 11
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#141418",
          opacity: 90,
          angle: 170,
          distance: 14,
          blur: 0,
          spread: 100
        },
        innerShadow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 40,
          angle: 90,
          distance: 2,
          blur: 2
        }
      },
      effects: {
        outerGlow: {
          enabled: false,
          color: "#FF9500",
          opacity: 50,
          size: 10
        },
        innerGlow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 40,
          size: 4
        },
        bevelEmboss: {
          enabled: false,
          depth: 100,
          size: 4,
          angle: 120
        },
        satin: {
          enabled: false,
          color: "#000000",
          opacity: 25,
          distance: 6
        }
      }
    },
    {
      id: "manga-heheh-smirk",
      name: "Heheh... Ink Smirk",
      category: "sample",
      sampleText: "Heheh...",
      description: "Tall condensed ink-black brush lettering with expressive arch bounce for mischievous webtoon/manga moments.",
      typography: {
        fontFamily: "Caveat",
        fontPostScript: "Caveat-Bold",
        fontSize: 88,
        tracking: -15,
        leading: 82,
        horizontalScale: 82,
        verticalScale: 128,
        allCaps: false
      },
      warp: {
        style: "arch",
        mode: "native",
        bend: 34,
        horizontalDistortion: 10,
        verticalDistortion: 12,
        direction: "horizontal"
      },
      fill: {
        type: "solid",
        gradientType: "linear",
        angle: -90,
        solidColor: "#0A0B24",
        stops: [
          {
            position: 0,
            color: "#1E1B4B"
          },
          {
            position: 100,
            color: "#09090B"
          }
        ]
      },
      stroke: {
        enabled: true,
        color: "#FFFFFF",
        width: 4,
        position: "outside",
        multiStroke: false,
        secondaryColor: "#0A0B24",
        secondaryWidth: 8
      },
      shadow: {
        dropShadow: {
          enabled: false,
          color: "#000000",
          opacity: 40,
          angle: 135,
          distance: 4,
          blur: 4,
          spread: 0
        },
        innerShadow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 30,
          angle: 90,
          distance: 2,
          blur: 2
        }
      },
      effects: {
        outerGlow: {
          enabled: false,
          color: "#000000",
          opacity: 30,
          size: 8
        },
        innerGlow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 30,
          size: 4
        },
        bevelEmboss: {
          enabled: false,
          depth: 100,
          size: 4,
          angle: 120
        },
        satin: {
          enabled: false,
          color: "#000000",
          opacity: 25,
          distance: 6
        }
      }
    },
    {
      id: "manga-huh-question",
      name: "Huh~? Coral Rise",
      category: "sample",
      sampleText: "Huh~?",
      description: "Playful rising brush SFX with warm coral-to-slate vertical gradient and crisp white sticker stroke.",
      typography: {
        fontFamily: "Caveat",
        fontPostScript: "Caveat-Bold",
        fontSize: 86,
        tracking: -10,
        leading: 82,
        horizontalScale: 86,
        verticalScale: 124,
        allCaps: false
      },
      warp: {
        style: "rise",
        mode: "native",
        bend: 26,
        horizontalDistortion: 14,
        verticalDistortion: 8,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -90,
        solidColor: "#EA580C",
        stops: [
          {
            position: 0,
            color: "#F97316"
          },
          {
            position: 55,
            color: "#C26D6D"
          },
          {
            position: 100,
            color: "#7C7484"
          }
        ]
      },
      stroke: {
        enabled: true,
        color: "#FFFFFF",
        width: 6,
        position: "outside",
        multiStroke: false,
        secondaryColor: "#18181B",
        secondaryWidth: 10
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#000000",
          opacity: 35,
          angle: 135,
          distance: 4,
          blur: 6,
          spread: 0
        },
        innerShadow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 30,
          angle: 90,
          distance: 2,
          blur: 2
        }
      },
      effects: {
        outerGlow: {
          enabled: false,
          color: "#F97316",
          opacity: 40,
          size: 8
        },
        innerGlow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 30,
          size: 4
        },
        bevelEmboss: {
          enabled: false,
          depth: 100,
          size: 4,
          angle: 120
        },
        satin: {
          enabled: false,
          color: "#000000",
          opacity: 25,
          distance: 6
        }
      }
    },
    {
      id: "manga-menacing-aura",
      name: "MENACING (ゴゴゴ)",
      category: "sample",
      sampleText: "ゴゴゴ!!",
      description: "Ominous deep violet ink gradient with stark white edge and heavy black manga drop aura.",
      typography: {
        fontFamily: "Reggae One",
        fontPostScript: "ReggaeOne-Regular",
        fontSize: 80,
        tracking: 50,
        leading: 84,
        horizontalScale: 100,
        verticalScale: 118,
        allCaps: false
      },
      warp: {
        style: "wedge",
        mode: "custom",
        bend: 22,
        horizontalDistortion: 18,
        verticalDistortion: -14,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -90,
        solidColor: "#7C3AED",
        stops: [
          {
            position: 0,
            color: "#C084FC"
          },
          {
            position: 48,
            color: "#6D28D9"
          },
          {
            position: 100,
            color: "#1E1B4B"
          }
        ]
      },
      stroke: {
        enabled: true,
        color: "#FFFFFF",
        width: 5,
        position: "outside",
        multiStroke: true,
        secondaryColor: "#09090B",
        secondaryWidth: 11
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#000000",
          opacity: 100,
          angle: 135,
          distance: 9,
          blur: 3,
          spread: 60
        },
        innerShadow: {
          enabled: true,
          color: "#000000",
          opacity: 45,
          angle: 90,
          distance: 3,
          blur: 2
        }
      },
      effects: {
        outerGlow: {
          enabled: true,
          color: "#9333EA",
          opacity: 70,
          size: 18
        },
        innerGlow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 30,
          size: 4
        },
        bevelEmboss: {
          enabled: false,
          depth: 100,
          size: 4,
          angle: 120
        },
        satin: {
          enabled: false,
          color: "#000000",
          opacity: 30,
          distance: 6
        }
      }
    },
    {
      id: "manga-katana-slash",
      name: "SLASH! Katana",
      category: "sample",
      sampleText: "SLASH!!",
      description: "Razor-thin horizontal squeeze with crisp monochrome ink contrast and metallic glint.",
      typography: {
        fontFamily: "Syne",
        fontPostScript: "Syne-ExtraBold",
        fontSize: 78,
        tracking: 80,
        leading: 76,
        horizontalScale: 115,
        verticalScale: 92,
        allCaps: true
      },
      warp: {
        style: "squeeze",
        mode: "native",
        bend: -26,
        horizontalDistortion: 28,
        verticalDistortion: 0,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: 15,
        solidColor: "#F4F4F5",
        stops: [
          {
            position: 0,
            color: "#FFFFFF"
          },
          {
            position: 50,
            color: "#D4D4D8"
          },
          {
            position: 100,
            color: "#52525B"
          }
        ]
      },
      stroke: {
        enabled: true,
        color: "#09090B",
        width: 7,
        position: "outside",
        multiStroke: true,
        secondaryColor: "#EF4444",
        secondaryWidth: 11
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#000000",
          opacity: 100,
          angle: 180,
          distance: 14,
          blur: 0,
          spread: 100
        },
        innerShadow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 40,
          angle: 90,
          distance: 2,
          blur: 2
        }
      },
      effects: {
        outerGlow: {
          enabled: false,
          color: "#EF4444",
          opacity: 55,
          size: 12
        },
        innerGlow: {
          enabled: true,
          color: "#FFFFFF",
          opacity: 50,
          size: 3
        },
        bevelEmboss: {
          enabled: true,
          depth: 160,
          size: 3,
          angle: 120
        },
        satin: {
          enabled: false,
          color: "#000000",
          opacity: 30,
          distance: 6
        }
      }
    },
    {
      id: "cartoon-panic-wave",
      name: "Panic! Orange Rush",
      category: "sample",
      sampleText: "Panic",
      description: "Energetic orange-amber brush lettering with crisp white sticker stroke and frantic wave bounce.",
      typography: {
        fontFamily: "Caveat",
        fontPostScript: "Caveat-Bold",
        fontSize: 88,
        tracking: -10,
        leading: 84,
        horizontalScale: 88,
        verticalScale: 120,
        allCaps: false
      },
      warp: {
        style: "wave",
        mode: "native",
        bend: 28,
        horizontalDistortion: 12,
        verticalDistortion: 6,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -90,
        solidColor: "#FF6B00",
        stops: [
          {
            position: 0,
            color: "#FF5500"
          },
          {
            position: 55,
            color: "#FF8A00"
          },
          {
            position: 100,
            color: "#FDBA74"
          }
        ]
      },
      stroke: {
        enabled: true,
        color: "#FFFFFF",
        width: 6,
        position: "outside",
        multiStroke: false,
        secondaryColor: "#18181B",
        secondaryWidth: 10
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#000000",
          opacity: 35,
          angle: 135,
          distance: 4,
          blur: 6,
          spread: 0
        },
        innerShadow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 40,
          angle: 90,
          distance: 2,
          blur: 2
        }
      },
      effects: {
        outerGlow: {
          enabled: false,
          color: "#FF8A00",
          opacity: 40,
          size: 10
        },
        innerGlow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 30,
          size: 4
        },
        bevelEmboss: {
          enabled: false,
          depth: 100,
          size: 4,
          angle: 120
        },
        satin: {
          enabled: false,
          color: "#000000",
          opacity: 20,
          distance: 6
        }
      }
    },
    {
      id: "cartoon-chomp-bite",
      name: "Chomp! Terracotta Arch",
      category: "sample",
      sampleText: "Chomp",
      description: "Tall playful handwritten bite SFX with terracotta-to-mauve gradient and soft arc curve.",
      typography: {
        fontFamily: "Caveat",
        fontPostScript: "Caveat-Bold",
        fontSize: 88,
        tracking: -12,
        leading: 84,
        horizontalScale: 84,
        verticalScale: 126,
        allCaps: false
      },
      warp: {
        style: "arc",
        mode: "native",
        bend: 24,
        horizontalDistortion: 6,
        verticalDistortion: 10,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -90,
        solidColor: "#EA6A47",
        stops: [
          {
            position: 0,
            color: "#F97316"
          },
          {
            position: 55,
            color: "#C97C74"
          },
          {
            position: 100,
            color: "#8E8494"
          }
        ]
      },
      stroke: {
        enabled: true,
        color: "#FFFFFF",
        width: 5,
        position: "outside",
        multiStroke: false,
        secondaryColor: "#27272A",
        secondaryWidth: 9
      },
      shadow: {
        dropShadow: {
          enabled: false,
          color: "#000000",
          opacity: 40,
          angle: 135,
          distance: 4,
          blur: 6,
          spread: 0
        },
        innerShadow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 40,
          angle: 90,
          distance: 2,
          blur: 2
        }
      },
      effects: {
        outerGlow: {
          enabled: false,
          color: "#F97316",
          opacity: 40,
          size: 10
        },
        innerGlow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 30,
          size: 4
        },
        bevelEmboss: {
          enabled: false,
          depth: 100,
          size: 4,
          angle: 120
        },
        satin: {
          enabled: false,
          color: "#000000",
          opacity: 20,
          distance: 6
        }
      }
    },
    {
      id: "cartoon-boing-elastic",
      name: "BOING! Elastic Pop",
      category: "sample",
      sampleText: "BOING!",
      description: "Playful inflated bubble lettering with glossy sky-blue gradient and crisp dark outline.",
      typography: {
        fontFamily: "Rubik Bubbles",
        fontPostScript: "RubikBubbles-Regular",
        fontSize: 82,
        tracking: 25,
        leading: 84,
        horizontalScale: 106,
        verticalScale: 104,
        allCaps: true
      },
      warp: {
        style: "inflate",
        mode: "native",
        bend: 36,
        horizontalDistortion: 0,
        verticalDistortion: 10,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -90,
        solidColor: "#38BDF8",
        stops: [
          {
            position: 0,
            color: "#BAE6FD"
          },
          {
            position: 50,
            color: "#38BDF8"
          },
          {
            position: 100,
            color: "#0284C7"
          }
        ]
      },
      stroke: {
        enabled: true,
        color: "#0C4A6E",
        width: 8,
        position: "outside",
        multiStroke: true,
        secondaryColor: "#FFFFFF",
        secondaryWidth: 13
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#082F49",
          opacity: 95,
          angle: 135,
          distance: 10,
          blur: 0,
          spread: 100
        },
        innerShadow: {
          enabled: true,
          color: "#FFFFFF",
          opacity: 65,
          angle: -90,
          distance: 4,
          blur: 3
        }
      },
      effects: {
        outerGlow: {
          enabled: false,
          color: "#38BDF8",
          opacity: 50,
          size: 12
        },
        innerGlow: {
          enabled: true,
          color: "#FFFFFF",
          opacity: 45,
          size: 5
        },
        bevelEmboss: {
          enabled: true,
          depth: 140,
          size: 6,
          angle: 120
        },
        satin: {
          enabled: false,
          color: "#000000",
          opacity: 20,
          distance: 6
        }
      }
    },
    {
      id: "cartoon-splat-slime",
      name: "SPLAT! Gooey Slime",
      category: "sample",
      sampleText: "SPLAT!",
      description: "Acid-lime cartoon drip aesthetic with wavy warp and glossy highlight bevel.",
      typography: {
        fontFamily: "Creepster",
        fontPostScript: "Creepster-Regular",
        fontSize: 84,
        tracking: 35,
        leading: 82,
        horizontalScale: 105,
        verticalScale: 108,
        allCaps: true
      },
      warp: {
        style: "flag",
        mode: "native",
        bend: 26,
        horizontalDistortion: 8,
        verticalDistortion: -8,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -90,
        solidColor: "#84CC16",
        stops: [
          {
            position: 0,
            color: "#D9F99D"
          },
          {
            position: 45,
            color: "#84CC16"
          },
          {
            position: 100,
            color: "#3F6212"
          }
        ]
      },
      stroke: {
        enabled: true,
        color: "#1A2E05",
        width: 7,
        position: "outside",
        multiStroke: false,
        secondaryColor: "#FFFFFF",
        secondaryWidth: 11
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#1A2E05",
          opacity: 100,
          angle: 135,
          distance: 9,
          blur: 1,
          spread: 90
        },
        innerShadow: {
          enabled: true,
          color: "#ECFCCB",
          opacity: 55,
          angle: -90,
          distance: 3,
          blur: 2
        }
      },
      effects: {
        outerGlow: {
          enabled: true,
          color: "#A3E635",
          opacity: 45,
          size: 14
        },
        innerGlow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 40,
          size: 4
        },
        bevelEmboss: {
          enabled: true,
          depth: 180,
          size: 5,
          angle: 115
        },
        satin: {
          enabled: false,
          color: "#000000",
          opacity: 20,
          distance: 6
        }
      }
    },
    {
      id: "typo-chrome-sunset",
      name: "Chrome Sunset 84",
      category: "sample",
      sampleText: "RETRO 84",
      description: "High-gloss metallic horizon gradient with crisp bevel and subtle retro arch.",
      typography: {
        fontFamily: "Righteous",
        fontPostScript: "Righteous-Regular",
        fontSize: 76,
        tracking: 55,
        leading: 78,
        horizontalScale: 106,
        verticalScale: 100,
        allCaps: true
      },
      warp: {
        style: "arcUpper",
        mode: "native",
        bend: 14,
        horizontalDistortion: 0,
        verticalDistortion: 0,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -90,
        solidColor: "#FDE047",
        stops: [
          {
            position: 0,
            color: "#FFFFFF"
          },
          {
            position: 46,
            color: "#38BDF8"
          },
          {
            position: 50,
            color: "#1E1B4B"
          },
          {
            position: 74,
            color: "#F43F5E"
          },
          {
            position: 100,
            color: "#FACC15"
          }
        ]
      },
      stroke: {
        enabled: true,
        color: "#F8FAFC",
        width: 3,
        position: "outside",
        multiStroke: false,
        secondaryColor: "#0F172A",
        secondaryWidth: 6
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#090D16",
          opacity: 85,
          angle: 125,
          distance: 10,
          blur: 10,
          spread: 20
        },
        innerShadow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 40,
          angle: 90,
          distance: 2,
          blur: 2
        }
      },
      effects: {
        outerGlow: {
          enabled: true,
          color: "#F43F5E",
          opacity: 45,
          size: 16
        },
        innerGlow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 40,
          size: 4
        },
        bevelEmboss: {
          enabled: true,
          depth: 180,
          size: 4,
          angle: 120
        },
        satin: {
          enabled: true,
          color: "#1E293B",
          opacity: 25,
          distance: 8
        }
      }
    },
    {
      id: "typo-brush-signature",
      name: "Brush Ink Signature",
      category: "sample",
      sampleText: "Signature",
      description: "Organic handwritten brush lettering with subtle paper-ink lift and warm coral accent.",
      typography: {
        fontFamily: "Caveat",
        fontPostScript: "Caveat-Bold",
        fontSize: 88,
        tracking: 10,
        leading: 84,
        horizontalScale: 102,
        verticalScale: 100,
        allCaps: false
      },
      warp: {
        style: "none",
        mode: "native",
        bend: 0,
        horizontalDistortion: 0,
        verticalDistortion: 0,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -25,
        solidColor: "#F97316",
        stops: [
          {
            position: 0,
            color: "#FDBA74"
          },
          {
            position: 55,
            color: "#F97316"
          },
          {
            position: 100,
            color: "#EA580C"
          }
        ]
      },
      stroke: {
        enabled: true,
        color: "#18181B",
        width: 3,
        position: "outside",
        multiStroke: false,
        secondaryColor: "#FFFFFF",
        secondaryWidth: 6
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#000000",
          opacity: 55,
          angle: 135,
          distance: 6,
          blur: 8,
          spread: 0
        },
        innerShadow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 30,
          angle: 90,
          distance: 2,
          blur: 2
        }
      },
      effects: {
        outerGlow: {
          enabled: false,
          color: "#F97316",
          opacity: 30,
          size: 8
        },
        innerGlow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 30,
          size: 3
        },
        bevelEmboss: {
          enabled: false,
          depth: 80,
          size: 3,
          angle: 120
        },
        satin: {
          enabled: false,
          color: "#000000",
          opacity: 20,
          distance: 5
        }
      }
    },
    {
      id: "typo-editorial-gold",
      name: "Editorial Serif Gold",
      category: "sample",
      sampleText: "ATELIER",
      description: "Refined luxury display title with brushed champagne-gold gradient and sculpted bevel.",
      typography: {
        fontFamily: "Playfair Display",
        fontPostScript: "PlayfairDisplay-Bold",
        fontSize: 72,
        tracking: 110,
        leading: 76,
        horizontalScale: 100,
        verticalScale: 100,
        allCaps: true
      },
      warp: {
        style: "none",
        mode: "native",
        bend: 0,
        horizontalDistortion: 0,
        verticalDistortion: 0,
        direction: "horizontal"
      },
      fill: {
        type: "gradient",
        gradientType: "linear",
        angle: -65,
        solidColor: "#EAB308",
        stops: [
          {
            position: 0,
            color: "#FEF08A"
          },
          {
            position: 45,
            color: "#D4AF37"
          },
          {
            position: 100,
            color: "#854D0E"
          }
        ]
      },
      stroke: {
        enabled: false,
        color: "#1C1917",
        width: 2,
        position: "outside",
        multiStroke: false,
        secondaryColor: "#FFFFFF",
        secondaryWidth: 5
      },
      shadow: {
        dropShadow: {
          enabled: true,
          color: "#000000",
          opacity: 75,
          angle: 135,
          distance: 8,
          blur: 14,
          spread: 0
        },
        innerShadow: {
          enabled: true,
          color: "#FEF9C3",
          opacity: 40,
          angle: -90,
          distance: 2,
          blur: 2
        }
      },
      effects: {
        outerGlow: {
          enabled: false,
          color: "#FDE047",
          opacity: 30,
          size: 10
        },
        innerGlow: {
          enabled: false,
          color: "#FFFFFF",
          opacity: 30,
          size: 4
        },
        bevelEmboss: {
          enabled: true,
          depth: 130,
          size: 3,
          angle: 125
        },
        satin: {
          enabled: true,
          color: "#713F12",
          opacity: 25,
          distance: 6
        }
      }
    }
  ];

  // js/storage.js
  var STORAGE_KEYS = {
    CUSTOM_PRESETS: "tekst.customPresets.v1",
    PRESET_OVERRIDES: "tekst.presetOverrides.v1",
    DELETED_IDS: "tekst.deletedPresetIds.v1",
    FAVORITES: "tekst.favorites.v1",
    RECENTS: "tekst.recents.v1",
    PREFS: "tekst.prefs.v1",
    CUSTOM_FOLDERS: "tekst.customFolders.v1",
    HIDDEN_FOLDERS: "tekst.hiddenFolders.v1"
  };
  var memoryStore = {};
  function readRaw(key) {
    try {
      if (typeof window !== "undefined" && window.__tekstHostStorage && Object.prototype.hasOwnProperty.call(window.__tekstHostStorage, key)) {
        return window.__tekstHostStorage[key];
      }
    } catch (_) {}
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        const value = window.localStorage.getItem(key);
        if (value !== null && value !== undefined)
          return value;
      }
    } catch (_) {}
    return Object.prototype.hasOwnProperty.call(memoryStore, key) ? memoryStore[key] : null;
  }
  function writeRaw(key, value) {
    memoryStore[key] = value;
    try {
      if (typeof window !== "undefined" && window.__tekstHostStorage) {
        window.__tekstHostStorage[key] = value;
        if (typeof window.__tekstHostStorageSet === "function")
          window.__tekstHostStorageSet(key, value);
      }
    } catch (_) {}
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        window.localStorage.setItem(key, value);
      }
    } catch (_) {}
  }
  function safeParse(raw, fallback) {
    if (!raw)
      return fallback;
    try {
      return JSON.parse(raw);
    } catch (_) {
      return fallback;
    }
  }
  function loadCustomPresets() {
    return safeParse(readRaw(STORAGE_KEYS.CUSTOM_PRESETS), []);
  }
  function saveCustomPresets(presets) {
    writeRaw(STORAGE_KEYS.CUSTOM_PRESETS, JSON.stringify(presets));
  }
  function loadPresetOverrides() {
    return safeParse(readRaw(STORAGE_KEYS.PRESET_OVERRIDES), {});
  }
  function savePresetOverrides(overrides) {
    writeRaw(STORAGE_KEYS.PRESET_OVERRIDES, JSON.stringify(overrides));
  }
  function loadDeletedPresetIds() {
    return safeParse(readRaw(STORAGE_KEYS.DELETED_IDS), []);
  }
  function saveDeletedPresetIds(ids) {
    writeRaw(STORAGE_KEYS.DELETED_IDS, JSON.stringify(ids));
  }
  function loadFavorites() {
    return safeParse(readRaw(STORAGE_KEYS.FAVORITES), []);
  }
  function saveFavorites(favoriteIds) {
    writeRaw(STORAGE_KEYS.FAVORITES, JSON.stringify(favoriteIds));
  }
  function loadRecents() {
    return safeParse(readRaw(STORAGE_KEYS.RECENTS), []);
  }
  function pushRecentPreset(presetId) {
    const current = loadRecents().filter((id) => id !== presetId);
    const next = [presetId, ...current].slice(0, 12);
    writeRaw(STORAGE_KEYS.RECENTS, JSON.stringify(next));
    return next;
  }
  function loadPrefs() {
    return safeParse(readRaw(STORAGE_KEYS.PREFS), {
      lastPresetId: "comic-boom-outline"
    });
  }
  function savePrefs(prefs) {
    writeRaw(STORAGE_KEYS.PREFS, JSON.stringify(prefs));
  }
  function loadCustomFolders() {
    return safeParse(readRaw(STORAGE_KEYS.CUSTOM_FOLDERS), []);
  }
  function saveCustomFolders(folders) {
    writeRaw(STORAGE_KEYS.CUSTOM_FOLDERS, JSON.stringify(folders));
  }
  function loadHiddenFolders() {
    return safeParse(readRaw(STORAGE_KEYS.HIDDEN_FOLDERS), []);
  }
  function saveHiddenFolders(ids) {
    writeRaw(STORAGE_KEYS.HIDDEN_FOLDERS, JSON.stringify(ids));
  }

  // js/preset-manager.js
  var __clone = (v) => {
    try {
      return JSON.parse(JSON.stringify(v));
    } catch (_) {
      return v;
    }
  };
  function validatePresetSchema(preset) {
    if (!preset || typeof preset !== "object") {
      throw new Error("Preset must be a JSON object.");
    }
    if (!preset.id || !preset.name || !preset.category) {
      throw new Error("Preset is missing required fields (id, name, category).");
    }
    if (!preset.typography || !preset.warp || !preset.fill) {
      throw new Error(`Preset "${preset.name}" is missing typography, warp, or fill configuration.`);
    }
    return true;
  }
  async function loadBuiltInPresets() {
    const loaded = [];
    const list = sample_default && sample_default.default ? sample_default.default : sample_default;
    for (const item of list) {
      validatePresetSchema(item);
      loaded.push({ ...item, isCustom: false });
    }
    return loaded;
  }
  function getAllPresets(builtInPresets) {
    const overrides = loadPresetOverrides();
    const deletedSet = new Set(loadDeletedPresetIds());
    const mergedBuiltIn = builtInPresets.filter((p) => !deletedSet.has(p.id)).map((p) => overrides[p.id] ? { ...overrides[p.id], isCustom: false } : p);
    const seenIds = new Set(mergedBuiltIn.map((preset) => preset.id));
    const custom = [];
    for (const item of loadCustomPresets()) {
      if (deletedSet.has(item.id) || seenIds.has(item.id))
        continue;
      seenIds.add(item.id);
      custom.push({ ...item, isCustom: true });
    }
    return [...mergedBuiltIn, ...custom];
  }
  function filterAndSortPresets(presets, { query = "", category = "all", sort = "default" }) {
    const favorites = new Set(loadFavorites());
    const recents = loadRecents();
    const q = query.trim().toLowerCase();
    const filtered = presets.filter((preset) => {
      const catMatch = category === "all" || preset.category === category;
      if (!catMatch)
        return false;
      if (!q)
        return true;
      return preset.name.toLowerCase().includes(q) || (preset.sampleText || "").toLowerCase().includes(q) || (preset.description || "").toLowerCase().includes(q) || (Array.isArray(preset.tags) ? preset.tags.join(" ") : "").toLowerCase().includes(q) || (preset.typography?.fontFamily || "").toLowerCase().includes(q);
    });
    if (sort === "name") {
      return [...filtered].sort((a, b) => a.name.localeCompare(b.name));
    }
    if (sort === "favorites") {
      return [...filtered].sort((a, b) => Number(favorites.has(b.id)) - Number(favorites.has(a.id)));
    }
    if (sort === "recent") {
      return [...filtered].sort((a, b) => {
        const ia = recents.indexOf(a.id);
        const ib = recents.indexOf(b.id);
        if (ia === -1 && ib === -1)
          return 0;
        if (ia === -1)
          return 1;
        if (ib === -1)
          return -1;
        return ia - ib;
      });
    }
    return filtered;
  }
  function toggleFavoritePreset(presetId) {
    const current = new Set(loadFavorites());
    if (current.has(presetId)) {
      current.delete(presetId);
    } else {
      current.add(presetId);
    }
    const next = Array.from(current);
    saveFavorites(next);
    return next;
  }
  function markPresetUsed(presetId) {
    return pushRecentPreset(presetId);
  }
  function updateExistingPreset(presetConfig) {
    validatePresetSchema(presetConfig);
    const customList = loadCustomPresets();
    const customIdx = customList.findIndex((p) => p.id === presetConfig.id);
    if (customIdx >= 0) {
      customList[customIdx] = { ...__clone(presetConfig), isCustom: true };
      saveCustomPresets(customList);
      return customList[customIdx];
    }
    const overrides = loadPresetOverrides();
    overrides[presetConfig.id] = { ...__clone(presetConfig), isCustom: false };
    savePresetOverrides(overrides);
    return overrides[presetConfig.id];
  }
  function applyImportedPresetChanges(changes, builtInPresets) {
    const customList = loadCustomPresets();
    const overrides = loadPresetOverrides();
    const deletedIds = new Set(loadDeletedPresetIds());
    const builtInIds = new Set((builtInPresets || []).map((preset) => preset.id));
    const changedIds = new Set;
    const nextCustom = __clone(customList);
    const nextOverrides = __clone(overrides);
    for (const change of changes) {
      const preset = change && change.preset;
      validatePresetSchema(preset);
      if (changedIds.has(preset.id)) {
        throw new Error(`Preset identity "${preset.id}" appears more than once in the import.`);
      }
      changedIds.add(preset.id);
      const customIndex = nextCustom.findIndex((item) => item.id === preset.id);
      const hasOverride = Object.prototype.hasOwnProperty.call(nextOverrides, preset.id);
      const isExisting = customIndex >= 0 || builtInIds.has(preset.id) || hasOverride;
      if (isExisting && !change.replace) {
        throw new Error(`Preset identity "${preset.id}" already exists.`);
      }
      if (customIndex >= 0) {
        nextCustom[customIndex] = { ...__clone(preset), isCustom: true };
      } else if (builtInIds.has(preset.id)) {
        nextOverrides[preset.id] = { ...__clone(preset), isCustom: false };
      } else {
        nextCustom.unshift({ ...__clone(preset), isCustom: true });
      }
      deletedIds.delete(preset.id);
    }
    saveCustomPresets(nextCustom);
    savePresetOverrides(nextOverrides);
    saveDeletedPresetIds(Array.from(deletedIds));
    return Array.from(changedIds);
  }
  function saveNewPreset(name, category, activeConfig) {
    const cleanName = String(name || "").trim();
    if (!cleanName) {
      throw new Error("Please enter a preset name.");
    }
    const id = `custom-${Date.now()}`;
    const newPreset = {
      ...__clone(activeConfig),
      id,
      name: cleanName,
      category: category || activeConfig.category || "sample",
      createdAt: activeConfig.createdAt || new Date().toISOString(),
      isCustom: true
    };
    validatePresetSchema(newPreset);
    const existing = loadCustomPresets();
    saveCustomPresets([newPreset, ...existing]);
    return newPreset;
  }
  function deletePresetById(presetId) {
    const nextCustom = loadCustomPresets().filter((p) => p.id !== presetId);
    saveCustomPresets(nextCustom);
    const deleted = new Set(loadDeletedPresetIds());
    deleted.add(presetId);
    saveDeletedPresetIds(Array.from(deleted));
  }

  // js/preview-engine.js
  function isUxpRuntime() {
    return isPhotoshopRuntime();
  }
  function clamp(value, min, max) {
    const n = Number(value);
    if (!Number.isFinite(n))
      return min;
    return Math.max(min, Math.min(max, n));
  }
  function midStopColor(stops, fallback) {
    if (!Array.isArray(stops) || stops.length === 0)
      return fallback;
    return stops[Math.floor(stops.length / 2)]?.color || stops[0].color || fallback;
  }
  function safeFamily(family) {
    return String(family || "Impact").replace(/["']/g, "").trim() || "Impact";
  }
  function supportsTextGradient(uxp) {
    if (!uxp)
      return true;
    try {
      return typeof CSS !== "undefined" && (CSS.supports("background-clip", "text") || CSS.supports("-webkit-background-clip", "text")) && CSS.supports("-webkit-text-fill-color", "transparent");
    } catch (_) {
      return false;
    }
  }
  function getPreviewAreaSize(containerEl, options) {
    const fallbackWidth = Math.max(0, Number(options?.previewWidth) || 0);
    const fallbackHeight = Math.max(0, Number(options?.previewHeight) || 0);
    const parent = containerEl?.parentElement;
    if (!parent) {
      return {
        width: Number(containerEl?.clientWidth || containerEl?.offsetWidth || fallbackWidth),
        height: Number(containerEl?.clientHeight || containerEl?.offsetHeight || fallbackHeight)
      };
    }
    const parentStyle = getComputedStyle(parent);
    const width = parent.clientWidth - (parseFloat(parentStyle.paddingLeft) || 0) - (parseFloat(parentStyle.paddingRight) || 0);
    const height = parent.clientHeight - (parseFloat(parentStyle.paddingTop) || 0) - (parseFloat(parentStyle.paddingBottom) || 0);
    const measuredWidth = Number(containerEl.clientWidth || width);
    const measuredHeight = Number(containerEl.clientHeight || height);
    return {
      width: Math.max(0, Math.min(measuredWidth || fallbackWidth, width || fallbackWidth)),
      height: Math.max(0, Math.min(measuredHeight || fallbackHeight, height || fallbackHeight))
    };
  }
  var WARP_CHAR_BUDGET_UXP = 96;
  var WARP_CHAR_BUDGET_BROWSER = 48;
  function clearContainer(containerEl) {
    try {
      containerEl.innerHTML = "";
    } catch (_) {}
  }
  function splitLines(text) {
    return String(text == null ? "" : text).split(/\r\n|\r|\n/);
  }
  function warpOffsetsForChars(chars, warp, fontSize, lineRatio = 0.5) {
    const n = chars.length;
    const style = warp?.style || "none";
    if (isCustomMeshStyle(style)) {
      const estimateWidth = Math.max(fontSize, fontSize * 0.62 * Math.max(1, n));
      const estimateHeight = Math.max(fontSize, fontSize * 1.2);
      const aspect = estimateWidth / estimateHeight;
      const points = style === "custom" ? normalizedMeshPoints(warp?.mesh) : proceduralMeshNormalized(style, warp, aspect);
      const offsets = [];
      if (!points) {
        for (let index = 0;index < n; index += 1)
          offsets.push({ dx: 0, dy: 0 });
        return offsets;
      }
      for (let index = 0;index < n; index += 1) {
        const t = n <= 1 ? 0.5 : index / (n - 1);
        const shift = meshDisplacementAt(points, t, lineRatio);
        const jacobian = meshJacobianAt(points, t, lineRatio);
        offsets.push({
          dx: shift.dx * estimateWidth,
          dy: shift.dy * estimateHeight,
          matrix: [
            1 + jacobian.dxdu,
            jacobian.dydu * (estimateHeight / estimateWidth),
            jacobian.dxdv * (estimateWidth / estimateHeight),
            1 + jacobian.dydv
          ]
        });
      }
      return offsets;
    }
    const bend = clamp(warp?.bend ?? 0, -100, 100);
    const hDist = clamp(warp?.horizontalDistortion ?? 0, -100, 100);
    const vDist = clamp(warp?.verticalDistortion ?? 0, -100, 100);
    const k = Math.max(0.4, Math.min(2, fontSize / 72));
    const offsets = [];
    for (let index = 0;index < n; index += 1) {
      const t = n <= 1 ? 0.5 : index / (n - 1);
      const centered = t * 2 - 1;
      let dx = 0;
      let dy = 0;
      switch (style) {
        case "rise":
          dy = -bend * 0.5 * k * t;
          break;
        case "arc":
        case "arch":
        case "arcUpper":
        case "shellUpper":
          dy = -Math.sin(t * Math.PI) * bend * 0.5 * k;
          break;
        case "arcLower":
        case "shellLower":
          dy = Math.sin(t * Math.PI) * bend * 0.5 * k;
          break;
        case "wave":
        case "flag":
          dy = Math.sin(t * Math.PI * 2) * bend * 0.32 * k;
          break;
        case "bulge":
        case "inflate":
          dy = -Math.sin(t * Math.PI) * Math.abs(bend) * 0.45 * k;
          dx = centered * hDist * 0.18 * k;
          break;
        case "fisheye":
          dy = Math.cos(t * Math.PI) * Math.abs(bend) * 0.28 * k;
          break;
        case "squeeze":
          dx = centered * Math.abs(bend) * 0.35 * k;
          break;
        case "twist":
          dy = centered * centered * bend * 0.38 * k;
          break;
        case "fish":
          dx = centered * bend * 0.22 * k;
          break;
        case "wedge":
          dy = -Math.sin(t * Math.PI) * bend * 0.5 * k;
          break;
        default:
          break;
      }
      dy += centered * vDist * 0.22 * k;
      offsets.push({ dx, dy });
    }
    return offsets;
  }
  function makeWarpedLine(entry, color, fontSize, fontFamily, trackingPx, offsets, textStyle) {
    const lineEl = document.createElement("div");
    lineEl.style.display = "block";
    lineEl.style.whiteSpace = "pre";
    lineEl.style.lineHeight = String(textStyle.lineHeight);
    lineEl.style.letterSpacing = `${trackingPx.toFixed(2)}px`;
    lineEl.style.color = color;
    lineEl.style.textAlign = textStyle.alignment;
    lineEl.style.transformOrigin = "center center";
    lineEl.style.transform = `scale(${textStyle.horizontalScale / 100}, ${textStyle.verticalScale / 100})`;
    if (textStyle.textDecoration)
      lineEl.style.textDecorationLine = textStyle.textDecoration;
    const chars = entry.chars;
    if (chars.length === 0) {
      const spacer = document.createElement("span");
      spacer.textContent = " ";
      spacer.style.display = "inline-block";
      spacer.style.fontSize = `${fontSize * textStyle.fontScale}px`;
      spacer.style.fontWeight = textStyle.fontWeight;
      spacer.style.fontStyle = textStyle.fontStyle;
      lineEl.appendChild(spacer);
      return lineEl;
    }
    for (let index = 0;index < chars.length; index += 1) {
      const char = chars[index];
      const span = document.createElement("span");
      span.textContent = char === " " ? " " : char;
      span.style.display = "inline-block";
      if (char === " " && trackingPx < 0) {
        span.style.marginRight = `${(-trackingPx * 2).toFixed(2)}px`;
      }
      span.style.fontFamily = `'${fontFamily}', Impact, 'Arial Black', sans-serif`;
      span.style.fontSize = `${fontSize * textStyle.fontScale}px`;
      span.style.fontWeight = textStyle.fontWeight;
      span.style.fontStyle = textStyle.fontStyle;
      span.style.fontVariant = textStyle.fontVariant;
      span.style.lineHeight = String(textStyle.lineHeight);
      const offset = offsets[index] || { dx: 0, dy: 0 };
      if (offset.matrix) {
        const [a, b, c, d] = offset.matrix;
        span.style.transformOrigin = "0 0";
        span.style.transform = `matrix(${a.toFixed(4)}, ${b.toFixed(4)}, ${c.toFixed(4)}, ${d.toFixed(4)}, ${offset.dx.toFixed(1)}, ${offset.dy.toFixed(1)})`;
      } else if (offset.dx || offset.dy) {
        span.style.position = "relative";
        span.style.left = `${offset.dx.toFixed(1)}px`;
        span.style.top = `${offset.dy.toFixed(1)}px`;
      }
      lineEl.appendChild(span);
    }
    return lineEl;
  }
  function makePlainLine(entry, color, fontSize, fontFamily, trackingPx, textStyle) {
    const lineEl = document.createElement("div");
    lineEl.style.display = "block";
    lineEl.style.whiteSpace = "pre";
    lineEl.style.lineHeight = String(textStyle.lineHeight);
    lineEl.style.letterSpacing = `${trackingPx.toFixed(2)}px`;
    lineEl.style.wordSpacing = `${Math.max(0, -trackingPx * 2).toFixed(2)}px`;
    lineEl.style.color = color;
    lineEl.style.fontFamily = `'${fontFamily}', Impact, 'Arial Black', sans-serif`;
    lineEl.style.fontSize = `${fontSize * textStyle.fontScale}px`;
    lineEl.style.fontWeight = textStyle.fontWeight;
    lineEl.style.fontStyle = textStyle.fontStyle;
    lineEl.style.fontVariant = textStyle.fontVariant;
    lineEl.style.textAlign = textStyle.alignment;
    lineEl.style.transformOrigin = "center center";
    lineEl.style.transform = `scale(${textStyle.horizontalScale / 100}, ${textStyle.verticalScale / 100})`;
    if (textStyle.textDecoration)
      lineEl.style.textDecorationLine = textStyle.textDecoration;
    if (entry.line.length === 0) {
      lineEl.textContent = " ";
    } else {
      lineEl.textContent = entry.line;
    }
    return lineEl;
  }
  function getPreviewTextStyle(config, fontSize, renderSize) {
    const typography = config?.typography || {};
    const postScript = String(typography.fontPostScript || "");
    const styleSeparator = postScript.lastIndexOf("-");
    const faceStyle = styleSeparator > 0 ? postScript.slice(styleSeparator + 1) : "";
    let fontWeight = 400;
    if (/black|heavy|ultra/i.test(faceStyle))
      fontWeight = 900;
    else if (/extra.?bold/i.test(faceStyle))
      fontWeight = 800;
    else if (/semi.?bold|demi/i.test(faceStyle))
      fontWeight = 600;
    else if (/bold/i.test(faceStyle))
      fontWeight = 700;
    else if (/medium/i.test(faceStyle))
      fontWeight = 500;
    else if (/light/i.test(faceStyle))
      fontWeight = 300;
    const nativeItalic = /italic|oblique/i.test(faceStyle);
    const leading = Number(typography.leading);
    const sourceSize = Number(typography.fontSize) || fontSize;
    let lineHeight = 1.2;
    if (Number.isFinite(leading) && leading > 0 && sourceSize > 0 && typography.useAutoLeading !== true) {
      const ratio = leading / sourceSize;
      lineHeight = typography.useAutoLeading === false ? ratio : Math.max(1, ratio);
    }
    const alignmentValue = String(typography.previewAlignment || "center").toLowerCase();
    const alignment = alignmentValue.indexOf("left") >= 0 ? "left" : alignmentValue.indexOf("right") >= 0 ? "right" : "center";
    const baseline = String(typography.baseline || "NORMAL").toUpperCase();
    const baselineScale = baseline === "SUPERSCRIPT" || baseline === "SUBSCRIPT" ? 0.65 : 1;
    const baselineOffset = baseline === "SUPERSCRIPT" ? -renderSize * 0.25 : baseline === "SUBSCRIPT" ? renderSize * 0.15 : 0;
    const stroke = config?.stroke || {};
    const previewScale = Math.max(0.02, renderSize / Math.max(1, sourceSize));
    const strokeWidth = stroke.enabled ? Math.max(0, Number(stroke.width || 6) * previewScale) : 0;
    const secondaryWidth = stroke.enabled && stroke.multiStroke ? Math.max(strokeWidth, Number(stroke.secondaryWidth || 12) * previewScale) : 0;
    const outerStrokeWidth = Math.max(strokeWidth, secondaryWidth);
    if (outerStrokeWidth > 0 && renderSize > 0) {
      const verticalScale = Math.max(1, Number(typography.verticalScale) || 100) / 100;
      const glyphSize = renderSize * baselineScale;
      lineHeight = Math.max(lineHeight, verticalScale + outerStrokeWidth * 2 / glyphSize);
    }
    const decorations = [];
    if (typography.underline && String(typography.underline).toUpperCase() !== "NONE") {
      decorations.push("underline");
    }
    if (typography.strikeThrough && String(typography.strikeThrough).toUpperCase() !== "STRIKEOFF") {
      decorations.push("line-through");
    }
    return {
      fontWeight: String(Math.max(fontWeight, typography.fauxBold ? 700 : 0)),
      fontStyle: typography.fauxItalic || nativeItalic ? "italic" : "normal",
      fontVariant: typography.capitalization === "SMALLCAPS" ? "small-caps" : "normal",
      fontScale: baselineScale,
      lineHeight: Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : 1.2,
      alignment,
      textDecoration: decorations.join(" "),
      horizontalScale: Number(typography.horizontalScale) || 100,
      verticalScale: Number(typography.verticalScale) || 100,
      baselineShift: baselineOffset + (Number(typography.baselineShift) || 0) * renderSize / Math.max(1, sourceSize)
    };
  }
  function createTextMeasurer(containerEl, fontFamily) {
    const probe = document.createElement("span");
    probe.style.position = "absolute";
    probe.style.left = "0";
    probe.style.top = "0";
    probe.style.display = "inline-block";
    probe.style.visibility = "hidden";
    probe.style.pointerEvents = "none";
    probe.style.zIndex = "-1";
    probe.style.whiteSpace = "pre";
    containerEl.appendChild(probe);
    let measuredFontSize = 16;
    let measuredTrackingPx = 0;
    let measuredHorizontalScale = 1;
    let measuredFontScale = 1;
    return {
      setStyle(fontSize, trackingPx, textStyle) {
        measuredFontSize = fontSize;
        measuredTrackingPx = trackingPx;
        measuredHorizontalScale = textStyle.horizontalScale / 100;
        measuredFontScale = textStyle.fontScale;
        probe.style.fontFamily = `'${fontFamily}', Impact, 'Arial Black', sans-serif`;
        probe.style.fontSize = `${fontSize * textStyle.fontScale}px`;
        probe.style.fontWeight = textStyle.fontWeight;
        probe.style.fontStyle = textStyle.fontStyle;
        probe.style.fontVariant = textStyle.fontVariant;
        probe.style.letterSpacing = `${trackingPx.toFixed(2)}px`;
        probe.style.transform = `scaleX(${textStyle.horizontalScale / 100})`;
        probe.style.transformOrigin = "left top";
      },
      measure(text) {
        probe.textContent = text;
        const rectWidth = probe.getBoundingClientRect().width;
        const width = rectWidth || probe.offsetWidth || probe.scrollWidth;
        if (width > 0)
          return width;
        let estimatedEm = 0;
        for (const char of String(text)) {
          if (/\s/.test(char))
            estimatedEm += 0.28;
          else if (/[ilI.,'`:;!|]/.test(char))
            estimatedEm += 0.3;
          else if (/[MW@#%&]/.test(char))
            estimatedEm += 0.85;
          else if (char.codePointAt(0) > 12287)
            estimatedEm += 1;
          else
            estimatedEm += 0.54;
        }
        const contentWidth = estimatedEm * measuredFontSize * measuredFontScale;
        const spacingWidth = Math.max(0, String(text).length - 1) * measuredTrackingPx;
        return Math.max(0, (contentWidth + spacingWidth) * measuredHorizontalScale);
      },
      dispose() {
        if (probe.parentNode)
          probe.parentNode.removeChild(probe);
      }
    };
  }
  function wrapParagraphLines(lines, maxWidth, measure) {
    const wrapped = [];
    for (const line of lines) {
      if (!line || measure(line) <= maxWidth) {
        wrapped.push(line);
        continue;
      }
      const leadingWhitespace = (line.match(/^\s*/) || [""])[0];
      const content = line.slice(leadingWhitespace.length);
      const words = content.match(/\S+\s*/g) || [content];
      let current = leadingWhitespace;
      for (const word of words) {
        const candidate = current + word;
        if (current.trim() && measure(candidate.trimEnd()) > maxWidth) {
          wrapped.push(current.trimEnd());
          current = word.trimStart();
        } else {
          current = candidate;
        }
      }
      wrapped.push(current);
    }
    return wrapped;
  }
  var DEFAULT_PREVIEW_TEXT_STYLE = {
    fontWeight: "400",
    fontStyle: "normal",
    fontVariant: "normal",
    fontScale: 1,
    lineHeight: 1.2,
    alignment: "center",
    textDecoration: "",
    horizontalScale: 100,
    verticalScale: 100,
    baselineShift: 0
  };
  function makeTextBlock(entries, color, fontSize, fontFamily, trackingPx, offsetsPerLine, useWarp, textStyle = DEFAULT_PREVIEW_TEXT_STYLE) {
    const block = document.createElement("div");
    block.style.display = "inline-block";
    block.style.textAlign = textStyle.alignment;
    block.style.whiteSpace = "pre-wrap";
    block.style.lineHeight = String(textStyle.lineHeight);
    block.style.color = color;
    for (let i = 0;i < entries.length; i += 1) {
      const entry = entries[i];
      const offsets = useWarp ? offsetsPerLine[i] || [] : null;
      const lineEl = offsets ? makeWarpedLine(entry, color, fontSize, fontFamily, trackingPx, offsets, textStyle) : makePlainLine(entry, color, fontSize, fontFamily, trackingPx, textStyle);
      block.appendChild(lineEl);
    }
    if (entries.length === 0) {
      const spacer = document.createElement("div");
      spacer.textContent = " ";
      spacer.style.lineHeight = String(textStyle.lineHeight);
      block.appendChild(spacer);
    }
    return block;
  }
  function getTextCharacterSpans(block) {
    for (const line of block.children) {
      let characters = line.querySelectorAll("span");
      if (characters.length === 0) {
        const text = line.textContent || "";
        line.textContent = "";
        for (const character of Array.from(text)) {
          const span = document.createElement("span");
          span.style.display = "inline-block";
          span.textContent = character === " " ? " " : character;
          line.appendChild(span);
        }
        characters = line.querySelectorAll("span");
      }
    }
    return block.querySelectorAll("span");
  }
  function parseGradientColor(color) {
    const value = String(color || "").trim();
    const hex = value.match(/^#([0-9a-f]{3,8})$/i);
    if (hex) {
      let digits = hex[1];
      if (digits.length === 3 || digits.length === 4) {
        digits = digits.split("").map((digit) => digit + digit).join("");
      }
      if (digits.length === 6 || digits.length === 8) {
        return {
          red: parseInt(digits.slice(0, 2), 16),
          green: parseInt(digits.slice(2, 4), 16),
          blue: parseInt(digits.slice(4, 6), 16),
          alpha: digits.length === 8 ? parseInt(digits.slice(6, 8), 16) / 255 : 1
        };
      }
    }
    const rgb = value.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
    if (!rgb)
      return null;
    return {
      red: clamp(Number(rgb[1]), 0, 255),
      green: clamp(Number(rgb[2]), 0, 255),
      blue: clamp(Number(rgb[3]), 0, 255),
      alpha: rgb[4] == null ? 1 : clamp(Number(rgb[4]), 0, 1)
    };
  }
  function colorAtGradient(stops, position, fallback) {
    const orderedStops = stops.map((stop, index) => ({
      position: Number.isFinite(Number(stop.position)) ? clamp(Number(stop.position), 0, 100) : index / Math.max(1, stops.length - 1) * 100,
      color: stop.color
    })).sort((a, b) => a.position - b.position);
    const percent = clamp(position * 100, 0, 100);
    let rightIndex = orderedStops.findIndex((stop) => stop.position >= percent);
    if (rightIndex < 0)
      rightIndex = orderedStops.length - 1;
    const right = orderedStops[rightIndex];
    const left = orderedStops[Math.max(0, rightIndex - 1)];
    if (rightIndex === 0 || left.position === right.position)
      return right.color || fallback;
    const start = parseGradientColor(left.color);
    const end = parseGradientColor(right.color);
    if (!start || !end)
      return fallback;
    const ratio = clamp((percent - left.position) / (right.position - left.position), 0, 1);
    const channel = (key) => Math.round(start[key] + (end[key] - start[key]) * ratio);
    const alpha = start.alpha + (end.alpha - start.alpha) * ratio;
    const red = channel("red");
    const green = channel("green");
    const blue = channel("blue");
    return alpha >= 1 ? `rgb(${red}, ${green}, ${blue})` : `rgba(${red}, ${green}, ${blue}, ${alpha.toFixed(3)})`;
  }
  function applySampledGradientToTextBlock(block, stops, angle, fallback) {
    const characters = Array.from(getTextCharacterSpans(block));
    const lines = Array.from(block.children);
    const fallbackPositions = new Map;
    for (let lineIndex = 0;lineIndex < lines.length; lineIndex += 1) {
      const lineCharacters = Array.from(lines[lineIndex].querySelectorAll("span"));
      for (let charIndex = 0;charIndex < lineCharacters.length; charIndex += 1) {
        fallbackPositions.set(lineCharacters[charIndex], {
          x: (charIndex + 0.5) / Math.max(1, lineCharacters.length),
          y: (lineIndex + 0.5) / Math.max(1, lines.length)
        });
      }
    }
    const rect = block.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    const gradientAngle = Number.isFinite(Number(angle)) ? Number(angle) : -90;
    const radians = (90 - gradientAngle) * Math.PI / 180;
    const directionX = Math.sin(radians);
    const directionY = -Math.cos(radians);
    const projections = [
      0,
      directionX,
      directionY,
      directionX + directionY
    ];
    const minProjection = Math.min(...projections);
    const projectionRange = Math.max(0.0001, Math.max(...projections) - minProjection);
    for (const character of characters) {
      const characterRect = character.getBoundingClientRect();
      const hasLayout = rect.width > 0 && rect.height > 0;
      const fallbackPosition = fallbackPositions.get(character) || { x: 0.5, y: 0.5 };
      const x = hasLayout ? (characterRect.left + characterRect.width / 2 - rect.left) / width : fallbackPosition.x;
      const y = hasLayout ? (characterRect.top + characterRect.height / 2 - rect.top) / height : fallbackPosition.y;
      const projected = x * directionX + y * directionY;
      const position = (projected - minProjection) / projectionRange;
      character.style.backgroundImage = "";
      character.style.webkitTextFillColor = "";
      character.style.color = colorAtGradient(stops, position, fallback);
    }
  }
  function applyGradientToTextBlock(block, gradientImage) {
    const characters = getTextCharacterSpans(block);
    const blockRect = block.getBoundingClientRect();
    const hasLayout = blockRect.width > 0 && blockRect.height > 0;
    for (const character of characters) {
      const characterRect = character.getBoundingClientRect();
      character.style.backgroundRepeat = "no-repeat";
      character.style.backgroundSize = hasLayout ? `${blockRect.width}px ${blockRect.height}px` : "100% 100%";
      character.style.backgroundPosition = hasLayout ? `${(blockRect.left - characterRect.left).toFixed(2)}px ${(blockRect.top - characterRect.top).toFixed(2)}px` : "center center";
      character.style.backgroundImage = gradientImage;
      character.style.webkitBackgroundClip = "text";
      character.style.backgroundClip = "text";
      character.style.webkitTextFillColor = "transparent";
    }
  }
  function makeTextStrokeBlock(entries, stroke, fontSize, fontFamily, trackingPx, offsetsPerLine, useWarp, textStyle) {
    const block = makeTextBlock(entries, "transparent", fontSize, fontFamily, trackingPx, offsetsPerLine, useWarp, textStyle);
    block.style.position = "absolute";
    block.style.left = "0";
    block.style.top = "0";
    block.style.color = "transparent";
    for (let lineIndex = 0;lineIndex < block.children.length; lineIndex += 1) {
      const line = block.children[lineIndex];
      line.style.color = "transparent";
      const strokeFactor = stroke.position === "inside" || stroke.position === "center" ? 1 : 2;
      const strokePx = `${(stroke.width * strokeFactor).toFixed(2)}px ${stroke.color}`;
      if (useWarp) {
        for (let charIndex = 0;charIndex < line.children.length; charIndex += 1) {
          const character = line.children[charIndex];
          character.style.color = "transparent";
          character.style.webkitTextStroke = strokePx;
        }
      } else {
        line.style.webkitTextStroke = strokePx;
      }
    }
    return block;
  }
  function makeTextShadowBlock(entries, shadowEffect, fontSize, fontFamily, trackingPx, offsetsPerLine, useWarp, textStyle) {
    const block = makeTextBlock(entries, "transparent", fontSize, fontFamily, trackingPx, offsetsPerLine, useWarp, textStyle);
    const shadow = `${shadowEffect.dx}px ${shadowEffect.dy}px ${shadowEffect.blur}px ${shadowEffect.color}`;
    block.style.position = "absolute";
    block.style.left = "0";
    block.style.top = "0";
    block.style.opacity = String(shadowEffect.opacity);
    block.style.color = "transparent";
    for (let lineIndex = 0;lineIndex < block.children.length; lineIndex += 1) {
      const line = block.children[lineIndex];
      line.style.color = "transparent";
      if (useWarp) {
        for (let charIndex = 0;charIndex < line.children.length; charIndex += 1) {
          const character = line.children[charIndex];
          character.style.color = "transparent";
          character.style.textShadow = shadow;
        }
      } else {
        line.style.textShadow = shadow;
      }
    }
    return block;
  }
  function renderPreviewInternal(containerEl, config, sampleTextOverride, fontSize, quality, options) {
    const uxp = isUxpRuntime();
    const interactive = quality === "interactive";
    const rawText = sampleTextOverride != null ? sampleTextOverride : config && config.sampleText || "TeksT";
    const capitalization = config?.typography?.capitalization;
    const useAllCaps = capitalization !== undefined ? capitalization === "ALLCAPS" : config?.typography?.allCaps === true;
    const text = useAllCaps ? String(rawText).toUpperCase() : String(rawText);
    const fontFamily = safeFamily(config?.typography?.fontFamily);
    const tracking = Number(config?.typography?.tracking) || 0;
    const fill = config?.fill || {};
    const stops = Array.isArray(fill.stops) ? fill.stops : [];
    const hasGradient = fill.type === "gradient" && stops.length >= 2;
    const fillColor = hasGradient ? midStopColor(stops, fill.solidColor || "#FFE600") : fill.solidColor || "#FFE600";
    const stroke = config?.stroke || {};
    const drop = config?.shadow?.dropShadow || {};
    const glow = config?.effects?.outerGlow || {};
    const compact = options?.preserveWarp !== true && fontSize <= 24;
    const paragraphText = String(options?.textKind || "").toLowerCase().indexOf("paragraph") >= 0;
    const sourceLines = splitLines(text);
    const previewArea = getPreviewAreaSize(containerEl, options);
    let lines = sourceLines;
    const initialSize = Math.max(10, Math.round(fontSize));
    let paragraphRenderSize = null;
    if (paragraphText) {
      const containerWidth = previewArea.width;
      const containerHeight = previewArea.height;
      const widthRatio = clamp(Number(options?.paragraphWidthRatio ?? 0.78), 0.2, 0.78);
      if (containerWidth > 60) {
        const measurer = createTextMeasurer(containerEl, fontFamily);
        try {
          const maxWidth = containerWidth * widthRatio;
          const wrapAtSize = (size) => {
            const textStyle = getPreviewTextStyle(config, fontSize, size);
            measurer.setStyle(size, tracking / 1000 * size, textStyle);
            return wrapParagraphLines(sourceLines, maxWidth, measurer.measure);
          };
          const heightLimit = containerHeight > 30 ? containerHeight * 0.82 : 0;
          let bestSize = initialSize;
          let bestLines = wrapAtSize(bestSize);
          const heightAtSize = (size, wrappedLines) => {
            const textStyle = getPreviewTextStyle(config, fontSize, size);
            return wrappedLines.length * size * textStyle.fontScale * textStyle.lineHeight * (Number(textStyle.verticalScale) / 100);
          };
          if (heightLimit && heightAtSize(bestSize, bestLines) > heightLimit) {
            let low = 8;
            let high = initialSize;
            bestSize = low;
            bestLines = wrapAtSize(bestSize);
            for (let attempt = 0;attempt < 5; attempt += 1) {
              const candidateSize = (low + high) / 2;
              const candidateLines = wrapAtSize(candidateSize);
              if (heightAtSize(candidateSize, candidateLines) <= heightLimit) {
                low = candidateSize;
                bestSize = candidateSize;
                bestLines = candidateLines;
              } else {
                high = candidateSize;
              }
            }
          }
          paragraphRenderSize = bestSize;
          lines = bestLines;
        } finally {
          measurer.dispose();
        }
      }
    }
    const entries = new Array(lines.length);
    let totalChars = 0;
    let maxLineLen = 1;
    for (let i = 0;i < lines.length; i += 1) {
      let lineLength = 0;
      for (const _char of lines[i])
        lineLength += 1;
      entries[i] = { line: lines[i], chars: null };
      totalChars += lineLength;
      if (lineLength > maxLineLen)
        maxLineLen = lineLength;
    }
    const lineCount = Math.max(1, entries.length);
    let renderSize = paragraphRenderSize == null ? Math.max(10, Math.round(fontSize)) : paragraphRenderSize;
    if (!paragraphText) {
      const availableWidth = previewArea.width * 0.74;
      const availableHeight = previewArea.height * 0.74;
      const textStyle = getPreviewTextStyle(config, fontSize, renderSize);
      const estimatedHeight = lineCount * renderSize * textStyle.fontScale * textStyle.lineHeight * (Number(textStyle.verticalScale) / 100);
      let fitScale = availableHeight > 30 && estimatedHeight > availableHeight ? availableHeight / estimatedHeight : 1;
      if (availableWidth > 0 && maxLineLen > 0) {
        const measurer = createTextMeasurer(containerEl, fontFamily);
        try {
          measurer.setStyle(renderSize, tracking / 1000 * renderSize, textStyle);
          let widestLine = 0;
          for (const entry of entries) {
            widestLine = Math.max(widestLine, measurer.measure(entry.line));
          }
          if (widestLine > availableWidth) {
            fitScale = Math.min(fitScale, availableWidth / widestLine);
          }
        } finally {
          measurer.dispose();
        }
      }
      if (fitScale < 1) {
        const minimumRenderSize = Math.max(4, Number(options?.minimumRenderSize) || 8);
        renderSize = Math.max(minimumRenderSize, Math.floor(renderSize * fitScale));
      }
    }
    const trackingPx = tracking / 1000 * renderSize;
    const textStyle = getPreviewTextStyle(config, fontSize, renderSize);
    const lightweight = compact || interactive || lineCount > 2 || totalChars > 40;
    const warpCharBudget = uxp ? WARP_CHAR_BUDGET_UXP : WARP_CHAR_BUDGET_BROWSER;
    const useWarp = !compact && (!interactive || !uxp) && lineCount <= warpCharBudget && totalChars <= warpCharBudget;
    if (useWarp) {
      for (let i = 0;i < entries.length; i += 1) {
        entries[i].chars = Array.from(entries[i].line);
      }
    }
    const offsetsPerLine = useWarp ? entries.map((entry, index) => warpOffsetsForChars(entry.chars, config?.warp, renderSize, entries.length <= 1 ? 0.5 : index / (entries.length - 1))) : null;
    const stage = document.createElement("div");
    stage.style.position = "relative";
    stage.style.display = "inline-block";
    stage.style.textAlign = textStyle.alignment;
    if (textStyle.baselineShift)
      stage.style.top = `${-textStyle.baselineShift.toFixed(1)}px`;
    const shadowLayers = [];
    const glowLayers = [];
    const strokeLayers = [];
    const sourceFontSize = Math.max(1, Number(config?.typography?.fontSize) || fontSize);
    const effectScale = Math.max(0.02, renderSize / sourceFontSize);
    if (drop.enabled) {
      const rad = Number(drop.angle ?? 135) * Math.PI / 180;
      const dist = Math.max(0, Number(drop.distance ?? 8) * effectScale);
      shadowLayers.push({
        color: drop.color || "#000000",
        dx: -Math.cos(rad) * dist,
        dy: Math.sin(rad) * dist,
        blur: Math.max(0, Number(drop.blur ?? 2) * effectScale),
        opacity: clamp(Number(drop.opacity ?? 90) / 100, 0, 1)
      });
    }
    if (!compact && glow.enabled && !(interactive && uxp)) {
      const glowSize = Math.max(0, Number(glow.size ?? 8) * effectScale);
      const glowColor = glow.color || "#38BDF8";
      const alpha = clamp(Number(glow.opacity ?? 55) / 100, 0, 1);
      glowLayers.push({ color: glowColor, opacity: alpha, size: glowSize });
    }
    const strokeWidth = stroke.enabled ? Math.max(0, Number(stroke.width || 6) * effectScale) : 0;
    const secondaryWidth = !compact && stroke.enabled && stroke.multiStroke ? Math.max(strokeWidth, Number(stroke.secondaryWidth || 12) * effectScale) : 0;
    if (secondaryWidth > 0) {
      strokeLayers.push({
        color: stroke.secondaryColor || "#FFFFFF",
        width: secondaryWidth,
        position: "outside"
      });
    }
    if (strokeWidth > 0) {
      strokeLayers.push({
        color: stroke.color || "#000000",
        width: strokeWidth,
        position: stroke.position || "outside"
      });
    }
    shadowLayers.forEach((shadowLayer) => {
      stage.appendChild(makeTextShadowBlock(entries, shadowLayer, renderSize, fontFamily, trackingPx, offsetsPerLine, useWarp, textStyle));
    });
    glowLayers.forEach((glowLayer) => {
      stage.appendChild(makeTextShadowBlock(entries, { ...glowLayer, dx: 0, dy: 0, blur: glowLayer.size }, renderSize, fontFamily, trackingPx, offsetsPerLine, useWarp, textStyle));
    });
    strokeLayers.forEach((strokeLayer) => {
      stage.appendChild(makeTextStrokeBlock(entries, strokeLayer, renderSize, fontFamily, trackingPx, offsetsPerLine, useWarp, textStyle));
    });
    const main = makeTextBlock(entries, fillColor, renderSize, fontFamily, trackingPx, offsetsPerLine, useWarp, textStyle);
    main.style.position = "relative";
    let gradientImage = "";
    if (hasGradient && !uxp && supportsTextGradient(uxp)) {
      const stopsCss = stops.map((stop) => `${stop.color} ${Number(stop.position) || 0}%`).join(", ");
      gradientImage = `linear-gradient(${90 - Number(fill.angle ?? -90)}deg, ${stopsCss})`;
    }
    stage.appendChild(main);
    clearContainer(containerEl);
    containerEl.appendChild(stage);
    if (hasGradient && uxp) {
      applySampledGradientToTextBlock(main, stops, fill.angle, fillColor);
    } else if (gradientImage) {
      try {
        applyGradientToTextBlock(main, gradientImage);
      } catch (err) {
        console.warn("TeksT preview gradient could not be applied; using solid fill.", err);
        for (const character of main.querySelectorAll("span")) {
          character.style.backgroundImage = "";
          character.style.webkitTextFillColor = "";
        }
      }
    }
    return stage;
  }
  var renderCache = new WeakMap;
  function previewCacheKey(config, text, fontSize, uxp, renderVariant, options) {
    try {
      return fontSize + "|" + (uxp ? "u" : "b") + "|" + renderVariant + "|" + text + "|" + JSON.stringify([
        options?.textKind || "",
        options?.paragraphWidthRatio ?? null,
        options?.preserveWarp === true
      ]) + "|" + JSON.stringify([
        config.typography,
        config.fill,
        config.stroke,
        config.shadow,
        config.effects,
        config.warp
      ]);
    } catch (_) {
      return "";
    }
  }
  function renderLivePreview(containerEl, config, sampleTextOverride, fontSize = 44, options = {}) {
    if (!containerEl || !config)
      return;
    const quality = options && options.quality === "interactive" ? "interactive" : "full";
    const text = sampleTextOverride != null ? sampleTextOverride : config && config.sampleText || "TeksT";
    let key = "";
    const renderVariant = quality === "interactive" ? "interactive" : "full";
    try {
      key = previewCacheKey(config, text, fontSize, isUxpRuntime(), renderVariant, options);
    } catch (_) {
      key = "";
    }
    const cached = key ? renderCache.get(containerEl) : null;
    if (cached && cached.key === key && cached.stage && cached.stage.parentNode === containerEl) {
      perfCount("previewCacheHit");
      return;
    }
    perfCount(quality === "interactive" ? "previewRenderInteractive" : "previewRender");
    const endRender = perfMeasure("previewRender");
    try {
      const stage = renderPreviewInternal(containerEl, config, sampleTextOverride, fontSize, quality, options);
      if (key && stage)
        renderCache.set(containerEl, { key, stage });
    } catch (err) {
      console.error("TeksT preview render fallback:", err);
      renderCache.delete(containerEl);
      try {
        containerEl.innerHTML = "";
        const fallback = document.createElement("div");
        fallback.style.whiteSpace = "pre-wrap";
        fallback.style.textAlign = "center";
        fallback.style.color = config.fill && config.fill.solidColor || "#FFE600";
        fallback.style.fontSize = `${Math.max(14, Math.min(Number(fontSize) || 28, 40))}px`;
        fallback.style.fontWeight = "700";
        fallback.style.lineHeight = "1.05";
        fallback.style.display = "inline-block";
        fallback.textContent = sampleTextOverride || config.sampleText || "TeksT";
        containerEl.appendChild(fallback);
      } catch (_) {}
    } finally {
      endRender();
    }
  }
  function getPreviewWarpLabel(warp) {
    const info = getWarpModeInfo(warp?.style || "none");
    const prefix = info.mode === "custom" ? "Custom Warp" : "Native Warp";
    return `${prefix}: ${warp?.style || "none"}`;
  }

  // js/icons.js
  var ICON_NAMES = new Set([
    "sync",
    "content_copy",
    "add",
    "folder_add",
    "arrow_back",
    "download",
    "upload",
    "search",
    "star",
    "expand_more",
    "chevron_right",
    "folder",
    "folder_favorite",
    "edit",
    "more_vert",
    "import",
    "delete",
    "close",
    "help",
    "settings",
    "layers"
  ]);
  var SVG_ICON_NAMES = new Set(["help", "settings", "layers"]);
  function getIconName(name) {
    return ICON_NAMES.has(name) ? name : "more_vert";
  }
  function createIcon(name, className = "") {
    const iconName = getIconName(name);
    const span = document.createElement("span");
    span.setAttribute("class", ["icon-glyph", `icon-glyph-${iconName}`, className].filter(Boolean).join(" "));
    span.setAttribute("aria-hidden", "true");
    const extension = SVG_ICON_NAMES.has(iconName) ? "svg" : "png";
    span.style.backgroundImage = `url("assets/icons/ui/${iconName}.${extension}")`;
    return span;
  }
  function appendButtonIcon(button, name) {
    button.appendChild(createIcon(getIconName(name)));
  }
  function hydrateIcons(root) {
    const scope = root || document;
    const slots = scope.querySelectorAll("[data-icon]");
    for (const slot of slots) {
      try {
        if (!slot.dataset || !slot.dataset.icon)
          continue;
        slot.innerHTML = "";
        const iconName = getIconName(slot.dataset.icon);
        slot.appendChild(createIcon(iconName, slot.dataset.iconClass || ""));
      } catch (_) {}
    }
  }

  // js/main.js
  var __clone2 = (v) => {
    try {
      return structuredClone(v);
    } catch (_) {
      return JSON.parse(JSON.stringify(v));
    }
  };
  var FAVORITES_FOLDER_ID = "favorites";
  var FAVORITES_FOLDER = { id: FAVORITES_FOLDER_ID, label: "Favorit" };
  var DEFAULT_SETTINGS_SHORTCUTS = {
    focusSearch: "Ctrl+K",
    openSettings: "Ctrl+,",
    sync: "Ctrl+Shift+R",
    apply: "Ctrl+Enter"
  };
  var SETTINGS_BACKUP_VERSION = 1;
  var SETTINGS_BACKUP_MAX_BYTES = 1024 * 1024;
  var SETTINGS_THEMES = ["photoshop", "darkplus", "light"];
  var PREVIEW_HEIGHT_MIN = 72;
  var PREVIEW_HEIGHT_DEFAULT = 180;
  var PREVIEW_HEIGHT_MAX = 360;
  var PREVIEW_HEIGHT_STEP = 12;
  var PREVIEW_HEIGHT_LAYOUT_VERSION = 2;
  var PORTABLE_SETTING_KEYS = [
    "autoSyncSelection",
    "multiSelectApply",
    "autoApplyPreset",
    "compactFooter",
    "showPreview",
    "appearanceTheme",
    "previewHeight",
    "defaultSampleText",
    "defaultPresetTags",
    "defaultPresetId",
    "copyByDefault",
    "shortcuts"
  ];
  var FOLDER_DEFS = [
    { id: "sample", label: "Sample", categories: ["sample", "comic", "manga", "cartoon", "typography"] }
  ];
  function folderContainsCategory(folder, category) {
    return Array.isArray(folder.categories) ? folder.categories.includes(category) : folder.id === category;
  }
  function getFolderList() {
    const hidden = state.hiddenFolders || new Set;
    const all = [...FOLDER_DEFS, ...state.customFolders || []];
    return [FAVORITES_FOLDER, ...all.filter((folder) => !hidden.has(folder.id))];
  }
  function syncEditorFolderOptions(category) {
    const select = el2.editCategory;
    if (!select)
      return "";
    const folders = getFolderList().filter((folder) => folder.id !== FAVORITES_FOLDER_ID);
    const selectedFolder = folders.find((folder) => folder.id === category) || folders.find((folder) => folderContainsCategory(folder, category)) || folders[0] || null;
    select.innerHTML = "";
    for (const folder of folders) {
      const option = document.createElement("option");
      option.value = folder.id;
      option.textContent = folder.label;
      select.appendChild(option);
    }
    select.disabled = folders.length === 0;
    select.value = selectedFolder ? selectedFolder.id : "";
    return selectedFolder ? selectedFolder.id : "";
  }
  var state = {
    builtInPresets: [],
    allPresets: [],
    activeConfig: null,
    activePresetId: null,
    viewMode: "library",
    editorMode: "edit",
    copiedLayerStyle: null,
    query: "",
    fontQuery: "",
    openFolders: new Set,
    customFolders: [],
    hiddenFolders: new Set,
    menuFolderId: null,
    favoriteRenderToken: 0,
    favoriteRenderFrame: null,
    editorSyncToken: 0,
    installedFonts: new Set,
    deviceFonts: [],
    fontDependencies: [],
    fontCheckResult: null,
    fontCheckDone: false,
    fontDownloadCancel: false,
    fontDownloadController: null,
    fontDownloadBusy: false,
    fontDownloads: new Map,
    psContext: null,
    _layerMetaCache: null,
    isUxp: false,
    previewRefreshTimer: null,
    sampleGrowHandle: null,
    fontSearchTimer: null,
    selectionUnsubscribe: null,
    autoSyncSelection: true,
    multiSelectApply: false,
    autoApplyPreset: false,
    compactFooter: false,
    showPreview: true,
    appearanceTheme: "photoshop",
    previewHeight: PREVIEW_HEIGHT_DEFAULT,
    footerInfoReturnFocus: null,
    footerSettingsTab: "general",
    fontOptionsKey: null,
    fontPickerOpen: false,
    fontPickerActive: -1,
    isApplying: false,
    statusRefreshTimer: null,
    lastStatusRefresh: 0,
    libraryRenderToken: 0,
    libraryRenderTimer: null,
    libraryDirty: false,
    pendingShareImport: null,
    pendingShareExport: null,
    shareExportBusy: false
  };
  var el2 = {};
  var HAS_RAF = (() => {
    try {
      return typeof window !== "undefined" && typeof window.requestAnimationFrame === "function";
    } catch (_) {
      return false;
    }
  })();
  var rafWorks = null;
  function nextFrame(callback) {
    const handle = { raf: false, id: null, fallback: null, done: false };
    const run = () => {
      if (handle.done)
        return;
      handle.done = true;
      if (handle.fallback) {
        try {
          clearTimeout(handle.fallback);
        } catch (_) {}
        handle.fallback = null;
      }
      callback();
    };
    if (HAS_RAF && rafWorks !== false) {
      handle.raf = true;
      try {
        handle.id = window.requestAnimationFrame(() => {
          rafWorks = true;
          run();
        });
      } catch (_) {
        handle.raf = false;
      }
    }
    if (handle.raf) {
      handle.fallback = setTimeout(() => {
        if (rafWorks === null)
          rafWorks = false;
        run();
      }, 32);
    } else {
      handle.id = setTimeout(run, 16);
    }
    return handle;
  }
  function cancelFrame(handle) {
    if (!handle || handle.done)
      return;
    handle.done = true;
    try {
      if (handle.raf && handle.id != null)
        window.cancelAnimationFrame(handle.id);
    } catch (_) {}
    try {
      if (!handle.raf && handle.id != null)
        clearTimeout(handle.id);
      if (handle.fallback != null)
        clearTimeout(handle.fallback);
    } catch (_) {}
  }
  function cacheElements() {
    el2.appShell = document.querySelector(".app-shell");
    el2.footer = document.querySelector(".tekst-footer");
    el2.footerHelp = document.getElementById("btn-footer-help");
    el2.footerSettings = document.getElementById("btn-footer-settings");
    el2.footerInfoModal = document.getElementById("footer-info-modal");
    el2.footerInfoTitle = document.getElementById("footer-info-title");
    el2.footerSettingsSearchWrap = document.getElementById("footer-settings-search-wrap");
    el2.footerSettingsSearch = document.getElementById("footer-settings-search");
    el2.footerHelpContent = document.getElementById("footer-help-content");
    el2.footerSettingsContent = document.getElementById("footer-settings-content");
    el2.footerInfoClose = document.getElementById("btn-footer-info-close");
    el2.settingAutoSync = document.getElementById("setting-auto-sync");
    el2.settingMultiSelect = document.getElementById("setting-multi-select");
    el2.settingAutoApply = document.getElementById("setting-auto-apply");
    el2.settingFooterCompact = document.getElementById("setting-footer-compact");
    el2.settingPreviewVisible = document.getElementById("setting-preview-visible");
    el2.settingPreviewHeight = document.getElementById("setting-preview-height");
    el2.settingPreviewHeightValue = document.getElementById("setting-preview-height-value");
    el2.previewResizeHandle = document.getElementById("preview-resize-handle");
    el2.settingDefaultSample = document.getElementById("setting-default-sample");
    el2.settingDefaultTags = document.getElementById("setting-default-tags");
    el2.settingDefaultPreset = document.getElementById("setting-default-preset");
    el2.settingCopyByDefault = document.getElementById("setting-copy-by-default");
    el2.settingProfileName = document.getElementById("setting-profile-name");
    el2.settingProfileList = document.getElementById("setting-profile-list");
    el2.settingFontSearch = document.getElementById("setting-font-search");
    el2.settingsFontStatus = document.getElementById("settings-font-status");
    el2.settingsFontList = document.getElementById("settings-font-list");
    el2.settingsMissingFontList = document.getElementById("settings-missing-font-list");
    el2.settingsImportFile = document.getElementById("settings-import-file");
    el2.modeAutoSync = document.getElementById("btn-mode-auto-sync");
    el2.modeAutoApply = document.getElementById("btn-mode-auto-apply");
    el2.statusBar = document.getElementById("layer-status-bar");
    el2.statusDot = document.getElementById("status-dot");
    el2.statusLabel = document.getElementById("layer-status-label");
    el2.statusMeta = document.getElementById("layer-status-meta");
    el2.previewCanvas = document.getElementById("live-preview-canvas");
    el2.previewWarpLabel = document.getElementById("preview-warp-label");
    el2.previewFontLabel = document.getElementById("preview-font-label");
    el2.panelContent = document.querySelector(".panel-content");
    el2.viewLibrary = document.getElementById("view-library");
    el2.viewEditor = document.getElementById("view-editor");
    el2.editorTitleLabel = document.getElementById("editor-title-label");
    el2.presetFolders = document.getElementById("preset-folders");
    el2.presetSearch = document.getElementById("preset-search");
    el2.toast = document.getElementById("toast-banner");
    el2.btnImportPresets = document.getElementById("btn-import-presets");
    el2.btnExportAllPresets = document.getElementById("btn-export-all-presets");
    el2.folderMenu = document.getElementById("folder-menu");
    el2.footerMenuToggle = document.getElementById("btn-footer-menu");
    el2.footerMenu = document.getElementById("tekst-footer-menu");
    el2.folderModal = document.getElementById("folder-create-row");
    el2.folderNameInput = document.getElementById("folder-name-input");
    el2.folderModalCreate = document.getElementById("btn-folder-create");
    el2.folderModalCancel = document.getElementById("btn-folder-cancel");
    el2.shareModal = document.getElementById("preset-sharing-modal");
    el2.shareModalTitle = document.getElementById("preset-sharing-title");
    el2.shareModalMessage = document.getElementById("preset-sharing-message");
    el2.shareImportList = document.getElementById("preset-sharing-list");
    el2.sharePreviewName = document.getElementById("preset-sharing-preview-name");
    el2.sharePreviewMeta = document.getElementById("preset-sharing-preview-meta");
    el2.sharePreviewCanvas = document.getElementById("preset-sharing-preview-canvas");
    el2.sharePreviewDetails = document.getElementById("preset-sharing-preview-details");
    el2.shareConflict = document.getElementById("preset-sharing-conflict");
    el2.shareConflictMessage = document.getElementById("preset-sharing-conflict-message");
    el2.shareRenameInput = document.getElementById("preset-sharing-rename");
    el2.shareExportOptions = document.getElementById("preset-sharing-export-options");
    el2.shareExportAuthor = document.getElementById("preset-sharing-export-author");
    el2.editName = document.getElementById("preset-edit-name");
    el2.editCategory = document.getElementById("preset-edit-category");
    el2.editSample = document.getElementById("preset-edit-sample");
    el2.editTags = document.getElementById("preset-edit-tags");
    el2.warpStyle = document.getElementById("warp-style-select");
    el2.warpModeIndicator = document.getElementById("warp-mode-indicator");
    el2.warpCustomNotice = document.getElementById("warp-custom-notice");
    el2.warpStyleCaption = document.getElementById("warp-style-caption");
    el2.warpBend = document.getElementById("warp-bend");
    el2.warpBendVal = document.getElementById("warp-bend-val");
    el2.warpHdist = document.getElementById("warp-hdist");
    el2.warpHdistVal = document.getElementById("warp-hdist-val");
    el2.warpVdist = document.getElementById("warp-vdist");
    el2.warpVdistVal = document.getElementById("warp-vdist-val");
    el2.warpCustomEditor = document.getElementById("warp-custom-editor");
    el2.warpMeshStage = document.getElementById("warp-mesh-stage");
    el2.btnResetMesh = document.getElementById("btn-reset-mesh");
    el2.fontSize = document.getElementById("style-font-size");
    el2.fontSizeVal = document.getElementById("style-font-size-val");
    el2.tracking = document.getElementById("style-tracking");
    el2.trackingVal = document.getElementById("style-tracking-val");
    el2.hScale = document.getElementById("style-hscale");
    el2.hScaleVal = document.getElementById("style-hscale-val");
    el2.vScale = document.getElementById("style-vscale");
    el2.vScaleVal = document.getElementById("style-vscale-val");
    el2.leading = document.getElementById("style-leading");
    el2.leadingVal = document.getElementById("style-leading-val");
    el2.autoLeading = document.getElementById("style-auto-leading");
    el2.baselineShift = document.getElementById("style-baseline-shift");
    el2.baselineShiftVal = document.getElementById("style-baseline-shift-val");
    el2.autoKerning = document.getElementById("style-auto-kerning");
    el2.antiAlias = document.getElementById("style-antialias");
    el2.fauxBold = document.getElementById("style-faux-bold");
    el2.fauxItalic = document.getElementById("style-faux-italic");
    el2.underline = document.getElementById("style-underline");
    el2.strikeThrough = document.getElementById("style-strike-through");
    el2.ligatures = document.getElementById("style-ligatures");
    el2.capitalization = document.getElementById("style-capitalization");
    el2.baseline = document.getElementById("style-baseline");
    el2.fillSolidControls = document.getElementById("fill-solid-controls");
    el2.fillGradientControls = document.getElementById("fill-gradient-controls");
    el2.fillSolidColor = document.getElementById("fill-solid-color");
    el2.gradStop0 = document.getElementById("grad-stop-0");
    el2.gradStop1 = document.getElementById("grad-stop-1");
    el2.gradAngle = document.getElementById("grad-angle");
    el2.gradAngleVal = document.getElementById("grad-angle-val");
    el2.strokeEnabled = document.getElementById("stroke-enabled");
    el2.strokeColor = document.getElementById("stroke-color");
    el2.strokeWidth = document.getElementById("stroke-width");
    el2.strokeWidthVal = document.getElementById("stroke-width-val");
    el2.strokeMulti = document.getElementById("stroke-multi");
    el2.strokeMultiControls = document.getElementById("stroke-multi-controls");
    el2.strokeSecColor = document.getElementById("stroke-sec-color");
    el2.strokeSecWidth = document.getElementById("stroke-sec-width");
    el2.strokeSecWidthVal = document.getElementById("stroke-sec-width-val");
    el2.shadowEnabled = document.getElementById("shadow-enabled");
    el2.shadowColor = document.getElementById("shadow-color");
    el2.shadowDist = document.getElementById("shadow-dist");
    el2.shadowDistVal = document.getElementById("shadow-dist-val");
    el2.shadowBlur = document.getElementById("shadow-blur");
    el2.shadowBlurVal = document.getElementById("shadow-blur-val");
    el2.fxOuterGlow = document.getElementById("fx-outer-glow");
    el2.fxInnerGlow = document.getElementById("fx-inner-glow");
    el2.fxBevel = document.getElementById("fx-bevel");
    el2.fxSatin = document.getElementById("fx-satin");
    el2.fontStatusBanner = document.getElementById("font-status-banner");
    el2.fontStatusDot = document.getElementById("font-status-dot");
    el2.fontPicker = document.getElementById("font-picker");
    el2.fontPickerTrigger = document.getElementById("font-picker-trigger");
    el2.fontPickerValue = document.getElementById("font-picker-value");
    el2.fontPickerSample = document.getElementById("font-picker-sample");
    el2.fontPickerPanel = document.getElementById("font-picker-panel");
    el2.fontPickerList = document.getElementById("font-picker-list");
    el2.fontSearchInput = document.getElementById("font-search-input");
    el2.fontResultsMeta = document.getElementById("font-results-meta");
  }
  function updatePanelLayout() {
    const width = document.documentElement && document.documentElement.clientWidth || document.body && document.body.clientWidth || window.innerWidth || 360;
    const height = document.documentElement && document.documentElement.clientHeight || window.innerHeight || 720;
    const root = document.documentElement;
    root.classList.remove("panel-wide", "panel-medium", "panel-narrow", "panel-short");
    if (width >= 560)
      root.classList.add("panel-wide");
    else if (width >= 420)
      root.classList.add("panel-medium");
    else
      root.classList.add("panel-narrow");
    if (height < 620)
      root.classList.add("panel-short");
  }
  var layoutHandle = null;
  function schedulePanelLayout() {
    if (layoutHandle)
      return;
    layoutHandle = nextFrame(() => {
      layoutHandle = null;
      updatePanelLayout();
      invalidatePanelScroll();
    });
  }
  function invalidatePanelScroll() {
    try {
      if (state.panelScroll && typeof state.panelScroll.invalidate === "function") {
        state.panelScroll.invalidate();
      }
    } catch (_) {}
  }
  function resetPanelScroll(top) {
    try {
      if (state.panelScroll && typeof state.panelScroll.reset === "function") {
        state.panelScroll.reset(top);
        return;
      }
    } catch (_) {}
    try {
      if (el2.panelContent)
        el2.panelContent.scrollTop = top;
    } catch (_) {}
    invalidatePanelScroll();
  }
  function showToast(message, type = "info") {
    el2.toast.textContent = message;
    el2.toast.className = `toast-banner fixed bottom-28 right-6 z-30 px-gutter-lg py-gutter-sm rounded-md bg-light-inverse-surface dark:bg-dark-inverse-surface text-light-inverse-on-surface dark:text-dark-inverse-on-surface font-label text-label-md border border-light-outline dark:border-dark-outline shadow-lg is-visible ${type === "error" ? "is-error" : type === "success" ? "is-success" : ""}`;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      el2.toast.classList.remove("is-visible");
    }, 3200);
  }
  function fontDownloadKey(dependency) {
    return String(dependency && (dependency.postScript || dependency.family) || "").toLowerCase();
  }
  function downloadedFontPostScripts() {
    return new Set(Array.from(state.fontDownloads.keys()));
  }
  function updateFontStartupStatus() {
    const banner = document.getElementById("font-startup-status");
    const message = document.getElementById("font-startup-message");
    const review = document.getElementById("btn-font-startup-review");
    if (!banner || !message || !review)
      return;
    const result = state.fontCheckResult || {};
    const missing = result.missing || [];
    review.classList.add("hidden");
    if (!state.fontCheckDone) {
      banner.className = "font-startup-status is-checking";
      message.textContent = "Checking preset font installation...";
    } else if (result.error) {
      banner.className = "font-startup-status is-warning";
      message.textContent = "Could not verify installed fonts: " + result.error;
      review.textContent = "Retry";
      review.classList.remove("hidden");
    } else if (missing.length) {
      banner.className = "font-startup-status is-warning";
      message.textContent = missing.length + " preset font(s) are not installed. Applying them keeps the layer's current font.";
      review.textContent = "Review";
      review.classList.remove("hidden");
    } else {
      banner.className = "font-startup-status is-ready";
      message.textContent = "All preset fonts are installed in Photoshop.";
    }
  }
  function getCategoryLabel(category) {
    const folder = getFolderList().find((item) => item.id === category);
    return folder ? folder.label.replace(/ SFX$/, "") : category;
  }
  async function refreshPhotoshopStatus() {
    state.lastStatusRefresh = Date.now();
    const endStatus = perfMeasure("statusRefresh");
    try {
      state.psContext = await refreshPhotoshopContext();
    } catch (err) {
      state.psContext = {
        ok: false,
        code: "NO_HOST",
        message: err && err.message ? err.message : "Photoshop bridge unavailable.",
        meta: "",
        textLayers: []
      };
    }
    const ctx = state.psContext || { ok: false, message: "Photoshop bridge unavailable.", textLayers: [] };
    const stateClass = ctx.ok ? "is-ready" : ctx.code === "NO_DOCUMENT" ? "is-error" : "is-warning";
    el2.statusBar.className = `layer-status-bar sr-only ${stateClass}`;
    if (el2.statusDot)
      el2.statusDot.className = `status-dot ${stateClass}`;
    el2.statusLabel.textContent = ctx.message;
    let metaText = ctx.meta || "";
    if (ctx.managedPreset && ctx.managedPreset.presetName) {
      metaText = (metaText ? metaText + " • " : "") + "Current Preset: " + ctx.managedPreset.presetName;
    }
    el2.statusMeta.textContent = metaText;
    const hasText = ctx.ok && Array.isArray(ctx.textLayers) && ctx.textLayers.length > 0;
    document.getElementById("btn-apply-selected").disabled = !hasText;
    const multiBtn = document.getElementById("btn-apply-multi");
    if (multiBtn)
      multiBtn.disabled = !hasText;
    document.getElementById("btn-apply-warp").disabled = !hasText;
    if (!state.isApplying)
      schedulePreviewRefresh({ immediate: false });
    endStatus();
  }
  function updateEditorHeader() {
    const isNew = state.editorMode === "add";
    if (el2.editorTitleLabel)
      el2.editorTitleLabel.textContent = isNew ? "New Preset" : "Edit Preset";
    const subtitle = document.getElementById("editor-subtitle");
    if (subtitle) {
      const preset = state.activeConfig;
      const name = preset && preset.name ? preset.name : "Untitled";
      const category = preset ? getCategoryLabel(preset.category || "comic") : "";
      subtitle.textContent = category ? `${name} · ${category}` : name;
    }
    const saveLabel = document.getElementById("editor-save-label");
    if (saveLabel)
      saveLabel.textContent = isNew ? "Create" : "Save";
    const saveBottomLabel = document.getElementById("editor-save-label-bottom");
    if (saveBottomLabel)
      saveBottomLabel.textContent = isNew ? "Create Preset" : "Save Preset";
    const secondary = document.getElementById("preset-secondary-actions");
    if (secondary)
      secondary.classList.toggle("hidden", isNew);
    updatePresetSectionSummaries();
  }
  function getPresetSectionSummaries() {
    const cfg = state.activeConfig || {};
    const typography = cfg.typography || {};
    const fill = cfg.fill || {};
    const stroke = cfg.stroke || {};
    const shadow = cfg.shadow && cfg.shadow.dropShadow || {};
    const effects = cfg.effects || {};
    const family = typography.fontFamily || "No font";
    const size = typography.fontSize ? `${Math.round(typography.fontSize)} pt` : "";
    const autoLeading = typography.useAutoLeading ?? typography.leading == null;
    const leading = autoLeading ? "auto leading" : `${Math.round(typography.leading)} pt leading`;
    const fillSummary = fill.type === "gradient" ? `Gradient · ${fill.angle ?? -90}°` : `Solid ${(fill.solidColor || "—").toUpperCase()}`;
    const effectNames = [];
    if (stroke.enabled)
      effectNames.push("Stroke");
    if (shadow.enabled)
      effectNames.push("Shadow");
    if (effects.outerGlow && effects.outerGlow.enabled)
      effectNames.push("Outer Glow");
    if (effects.innerGlow && effects.innerGlow.enabled)
      effectNames.push("Inner Glow");
    if (effects.bevelEmboss && effects.bevelEmboss.enabled)
      effectNames.push("Bevel");
    if (effects.satin && effects.satin.enabled)
      effectNames.push("Satin");
    return {
      "editor-font": [family, size].filter(Boolean).join(" · "),
      "editor-character": [`Tracking ${typography.tracking ?? 0}`, leading].join(" · "),
      "editor-fill": fillSummary,
      "editor-effects": effectNames.join(" · ") || "None"
    };
  }
  function updatePresetSectionSummaries() {
    const summaries = getPresetSectionSummaries();
    const nodes = document.querySelectorAll("[data-section-summary]");
    for (const node of nodes) {
      const text = summaries[node.getAttribute("data-section-summary")];
      if (text != null && node.textContent !== text)
        node.textContent = text;
    }
  }
  function setViewMode(mode) {
    state.viewMode = mode;
    el2.viewLibrary.classList.toggle("is-active", mode === "library");
    el2.viewEditor.classList.toggle("is-active", mode === "editor");
    if (el2.panelContent)
      resetPanelScroll(0);
    if (mode === "library") {
      state.editorSyncToken += 1;
      el2.viewEditor.classList.remove("editor-syncing");
      el2.viewEditor.removeAttribute("aria-busy");
      if (state.libraryDirty)
        scheduleLibraryRender();
    }
    if (mode === "editor")
      updateEditorHeader();
    if (mode === "editor" && (state.controlsDirty || state.fontPanelDirty))
      scheduleEditorSync();
  }
  function selectPreset(preset, options = {}) {
    const shouldRerender = options.rerender === true || options.rerender !== false && state.viewMode !== "editor";
    state.activePresetId = preset.id;
    state.activeConfig = __clone2(preset);
    try {
      const prefs = loadPrefs();
      if (prefs.lastPresetId !== preset.id)
        savePrefs({ ...prefs, lastPresetId: preset.id });
    } catch (_) {}
    if (shouldRerender)
      updatePresetSelection();
    schedulePreviewRefresh();
    if (state.viewMode === "editor" && options.syncControls !== false) {
      state.controlsDirty = true;
      state.fontPanelDirty = true;
      scheduleEditorSync();
    } else if (state.viewMode !== "editor") {
      markControlsDirty();
    }
    if (state.viewMode === "editor")
      updateEditorHeader();
  }
  function showPreviewMessage(message) {
    if (!el2.previewCanvas)
      return;
    el2.previewCanvas.classList.add("is-message");
    el2.previewCanvas.innerHTML = `<div class="preview-message">${escapeHtml(String(message || "Preview unavailable."))}</div>`;
    if (el2.previewWarpLabel)
      el2.previewWarpLabel.textContent = "—";
    if (el2.previewFontLabel)
      el2.previewFontLabel.textContent = "—";
  }
  function escapeHtml(value) {
    return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  var PREVIEW_DEBOUNCE_MS = 220;
  var UXP_PREVIEW_DEBOUNCE_MS = 420;
  var NATIVE_PREVIEW_DEBOUNCE_MS = 700;
  var nativePreviewTimer = null;
  var nativePreviewToken = 0;
  var nativePreviewKey = "";
  var nativePreviewWarned = false;
  function clearNativePreview() {
    nativePreviewToken += 1;
    nativePreviewKey = "";
    if (nativePreviewTimer) {
      clearTimeout(nativePreviewTimer);
      nativePreviewTimer = null;
    }
  }
  function scheduleNativePreview(config, text, options) {
    if (!hasHost() || !el2.previewCanvas || state.isApplying)
      return;
    const warpStyle = config && config.warp ? config.warp.style : "none";
    if (!warpStyle || warpStyle === "none") {
      clearNativePreview();
      return;
    }
    let key = "";
    try {
      key = JSON.stringify([
        config.typography,
        config.fill,
        config.stroke,
        config.shadow,
        config.effects,
        config.warp,
        text,
        options?.textKind || "",
        options?.paragraphWidthRatio ?? null
      ]);
    } catch (_) {
      key = "";
    }
    if (key && key === nativePreviewKey)
      return;
    nativePreviewKey = key;
    const token = ++nativePreviewToken;
    if (nativePreviewTimer)
      clearTimeout(nativePreviewTimer);
    nativePreviewTimer = setTimeout(async () => {
      nativePreviewTimer = null;
      if (token !== nativePreviewToken || !el2.previewCanvas || state.isApplying)
        return;
      try {
        const shot = await renderPreviewOnHost({
          config,
          text,
          textKind: options?.textKind || null,
          paragraphWidthRatio: options?.paragraphWidthRatio,
          paragraphAlignment: config.typography?.previewAlignment,
          installedFonts: Array.from(state.installedFonts || []),
          maxDimension: 900
        });
        if (token !== nativePreviewToken || !shot || !shot.dataUrl)
          return;
        el2.previewCanvas.classList.remove("is-message");
        el2.previewCanvas.innerHTML = "";
        const img = document.createElement("img");
        img.className = "preview-native-shot";
        img.alt = "";
        img.src = shot.dataUrl;
        el2.previewCanvas.appendChild(img);
      } catch (err) {
        if (!nativePreviewWarned) {
          nativePreviewWarned = true;
          console.warn("TeksT: native preview render failed; using the DOM preview.", err);
        }
      }
    }, NATIVE_PREVIEW_DEBOUNCE_MS);
  }
  function schedulePreviewRefresh(options = {}) {
    if (!state.activeConfig)
      return;
    const immediate = options && options.immediate === true;
    const delay = immediate ? 0 : state.isUxp ? UXP_PREVIEW_DEBOUNCE_MS : PREVIEW_DEBOUNCE_MS;
    if (state.previewRefreshTimer) {
      if (state.previewRefreshTimer.raf)
        cancelFrame(state.previewRefreshTimer);
      else
        clearTimeout(state.previewRefreshTimer.id);
      state.previewRefreshTimer = null;
    }
    const run = () => {
      state.previewRefreshTimer = null;
      refreshPreview();
    };
    if (delay <= 0) {
      state.previewRefreshTimer = nextFrame(run);
    } else {
      state.previewRefreshTimer = { raf: false, id: setTimeout(run, delay) };
    }
  }
  function getPreviewFontSize(config, matchDocumentScale = false, previewContainer = null) {
    const source = Number(config?.typography?.fontSize || 72);
    const scale = matchDocumentScale ? 0.45 : 0.5;
    const previewHeight = Number(previewContainer?.parentElement?.clientHeight || 0);
    const areaDrivenSize = previewHeight > 30 ? previewHeight * 2 : 0;
    return Math.max(16, Math.min(720, Math.max(source * scale, areaDrivenSize)));
  }
  function refreshPreview() {
    if (!state.activeConfig)
      return;
    if (!el2.previewCanvas)
      return;
    if (state.isApplying)
      return;
    renderLegacyDomPreview();
  }
  function renderLegacyDomPreview() {
    const cfg = state.activeConfig;
    if (!cfg || !el2.previewCanvas)
      return;
    const ctx = state.psContext || {};
    const hasLayerText = Boolean(ctx && ctx.ok && ctx.previewText);
    const previewText = hasLayerText ? ctx.previewText : cfg.sampleText || "TeksT";
    const previewSize = getPreviewFontSize(cfg, hasLayerText, el2.previewCanvas);
    const fontStatus = checkPresetFontAvailability(cfg, state.installedFonts);
    const previewConfig = hasLayerText && ctx.paragraphAlignment ? {
      ...cfg,
      typography: {
        ...cfg.typography,
        previewAlignment: ctx.paragraphAlignment
      }
    } : cfg;
    const previewOptions = {
      quality: "full",
      textKind: hasLayerText ? ctx.textKind : null,
      preserveWarp: true
    };
    if (hasLayerText && Number.isFinite(ctx.paragraphWidthRatio)) {
      previewOptions.paragraphWidthRatio = ctx.paragraphWidthRatio;
    }
    try {
      el2.previewCanvas.classList.remove("is-message");
      renderLivePreview(el2.previewCanvas, previewConfig, previewText, previewSize, previewOptions);
      if (el2.previewWarpLabel)
        el2.previewWarpLabel.textContent = getPreviewWarpLabel(cfg.warp);
      if (el2.previewFontLabel) {
        el2.previewFontLabel.textContent = fontStatus.available ? fontStatus.family : `Missing: ${fontStatus.family}`;
      }
      scheduleNativePreview(previewConfig, previewText, previewOptions);
    } catch (err) {
      console.error("TeksT legacy preview error:", err);
      showPreviewMessage("Preview failed: " + (err && err.message ? err.message : String(err)));
    }
  }
  function setCtlValue(input, value) {
    if (!input)
      return;
    const next = value == null ? "" : String(value);
    if (input.value !== next)
      input.value = next;
  }
  function setCtlChecked(input, checked) {
    if (!input)
      return;
    const next = Boolean(checked);
    if (input.checked !== next)
      input.checked = next;
  }
  function setCtlText(node, text) {
    if (!node)
      return;
    const next = text == null ? "" : String(text);
    if (node.textContent !== next)
      node.textContent = next;
  }
  function setCtlDisplay(node, display) {
    if (!node)
      return;
    if (node.style.display !== display)
      node.style.display = display;
  }
  function setCtlDisabled(node, disabled) {
    if (!node)
      return;
    const next = Boolean(disabled);
    if (node.disabled !== next)
      node.disabled = next;
  }
  function markControlsDirty() {
    state.controlsDirty = true;
    state.fontPanelDirty = true;
  }
  function scheduleEditorSync() {
    const token = ++state.editorSyncToken;
    const endSync = perfMeasure("editorSync");
    let spanClosed = false;
    const closeSpan = () => {
      if (spanClosed)
        return;
      spanClosed = true;
      endSync();
    };
    const phases = ["warp", "typography", "appearance"];
    let phase = 0;
    el2.viewEditor.classList.add("editor-syncing");
    el2.viewEditor.setAttribute("aria-busy", "true");
    const finish = () => {
      if (token !== state.editorSyncToken)
        return;
      el2.viewEditor.classList.remove("editor-syncing");
      el2.viewEditor.removeAttribute("aria-busy");
      closeSpan();
    };
    const run = () => {
      if (token !== state.editorSyncToken || state.viewMode !== "editor") {
        closeSpan();
        return;
      }
      try {
        const endPhase = perfMeasure(`editorSync:${phases[phase]}`);
        try {
          syncControlsFromConfig(phases[phase]);
        } finally {
          endPhase();
        }
        phase += 1;
        if (phase < phases.length) {
          nextFrame(run);
          return;
        }
        syncUxpSelectLabels();
        state.controlsDirty = false;
        if (state.fontPanelDirty) {
          state.fontPanelDirty = false;
          try {
            refreshFontPanel();
          } catch (err) {
            state.fontPanelDirty = true;
            console.error("TeksT font panel error:", err);
          }
        }
        finish();
      } catch (err) {
        state.controlsDirty = true;
        console.error("TeksT editor sync error:", err);
        finish();
      }
    };
    nextFrame(run);
  }
  function syncControlsFromConfig(section) {
    const cfg = state.activeConfig;
    if (!cfg)
      return;
    if (!section || section === "warp") {
      setCtlValue(el2.editName, cfg.name || "");
      const category = syncEditorFolderOptions(cfg.category);
      if (category)
        cfg.category = category;
      setCtlValue(el2.editSample, cfg.sampleText || "");
      setCtlValue(el2.editTags, Array.isArray(cfg.tags) ? cfg.tags.join(", ") : "");
      setCtlValue(el2.warpStyle, cfg.warp.style || "none");
      const warpInfo = getWarpModeInfo(cfg.warp.style || "none");
      setCtlText(el2.warpModeIndicator, warpInfo.mode === "custom" ? "Custom Warp" : "Native Warp");
      setCtlDisplay(el2.warpCustomNotice, warpInfo.mode === "custom" ? "block" : "none");
      const isCustomMesh = cfg.warp.style === "custom";
      if (isCustomMesh && !cfg.warp.mesh) {
        cfg.warp.mesh = warpMeshRecord(createDefaultWarpMesh());
      }
      setCtlDisplay(el2.warpCustomEditor, isCustomMesh ? "flex" : "none");
      if (isCustomMesh)
        renderWarpMeshEditor(cfg.warp);
      syncWarpPresets();
      setCtlValue(el2.warpBend, cfg.warp.bend ?? 0);
      setCtlText(el2.warpBendVal, `${cfg.warp.bend ?? 0}%`);
      setCtlValue(el2.warpHdist, cfg.warp.horizontalDistortion ?? 0);
      setCtlText(el2.warpHdistVal, `${cfg.warp.horizontalDistortion ?? 0}%`);
      setCtlValue(el2.warpVdist, cfg.warp.verticalDistortion ?? 0);
      setCtlText(el2.warpVdistVal, `${cfg.warp.verticalDistortion ?? 0}%`);
      document.querySelectorAll("#warp-direction-bar .seg-btn").forEach((btn) => {
        btn.classList.toggle("is-active", btn.dataset.dir === (cfg.warp.direction || "horizontal"));
      });
    }
    if (!section || section === "typography") {
      setCtlValue(el2.fontSize, cfg.typography.fontSize || 72);
      setCtlText(el2.fontSizeVal, `${cfg.typography.fontSize || 72}pt`);
      setCtlValue(el2.tracking, cfg.typography.tracking ?? 0);
      setCtlText(el2.trackingVal, `${cfg.typography.tracking ?? 0}`);
      setCtlValue(el2.hScale, cfg.typography.horizontalScale ?? 100);
      setCtlText(el2.hScaleVal, `${cfg.typography.horizontalScale ?? 100}%`);
      setCtlValue(el2.vScale, cfg.typography.verticalScale ?? 100);
      setCtlText(el2.vScaleVal, `${cfg.typography.verticalScale ?? 100}%`);
      const leading = cfg.typography.leading ?? Math.round((cfg.typography.fontSize || 72) * 1.2);
      setCtlValue(el2.leading, leading);
      setCtlText(el2.leadingVal, `${leading}pt`);
      setCtlChecked(el2.autoLeading, cfg.typography.useAutoLeading ?? cfg.typography.leading == null);
      setCtlDisabled(el2.leading, el2.autoLeading.checked);
      setCtlValue(el2.baselineShift, cfg.typography.baselineShift ?? 0);
      setCtlText(el2.baselineShiftVal, `${cfg.typography.baselineShift ?? 0}pt`);
      syncIconToggleStates(cfg);
      setCtlValue(el2.autoKerning, cfg.typography.autoKerning || "METRICS");
      setCtlValue(el2.antiAlias, cfg.typography.antiAliasMethod || "SHARP");
      setCtlChecked(el2.fauxBold, Boolean(cfg.typography.fauxBold));
      setCtlChecked(el2.fauxItalic, Boolean(cfg.typography.fauxItalic));
      setCtlValue(el2.underline, cfg.typography.underline || "NONE");
      setCtlValue(el2.strikeThrough, cfg.typography.strikeThrough || "STRIKEOFF");
      setCtlChecked(el2.ligatures, cfg.typography.ligatures !== false);
      setCtlValue(el2.capitalization, cfg.typography.capitalization || (cfg.typography.allCaps ? "ALLCAPS" : "NORMAL"));
      setCtlValue(el2.baseline, cfg.typography.baseline || "NORMAL");
    }
    if (!section || section === "appearance") {
      const isGrad = cfg.fill.type === "gradient";
      document.querySelectorAll("#fill-type-bar .seg-btn").forEach((btn) => {
        btn.classList.toggle("is-active", btn.dataset.fill === (isGrad ? "gradient" : "solid"));
      });
      setCtlDisplay(el2.fillSolidControls, isGrad ? "none" : "flex");
      setCtlDisplay(el2.fillGradientControls, isGrad ? "block" : "none");
      setCtlValue(el2.fillSolidColor, cfg.fill.solidColor || "#FFE600");
      setCtlValue(el2.gradStop0, cfg.fill.stops?.[0]?.color || "#FFF23B");
      setCtlValue(el2.gradStop1, cfg.fill.stops?.[cfg.fill.stops.length - 1]?.color || "#E51919");
      setCtlValue(el2.gradAngle, cfg.fill.angle ?? -90);
      setCtlText(el2.gradAngleVal, `${cfg.fill.angle ?? -90}°`);
      setCtlChecked(el2.strokeEnabled, Boolean(cfg.stroke?.enabled));
      setCtlValue(el2.strokeColor, cfg.stroke?.color || "#0F0F12");
      setCtlValue(el2.strokeWidth, cfg.stroke?.width || 8);
      setCtlText(el2.strokeWidthVal, `${cfg.stroke?.width || 8}px`);
      setCtlChecked(el2.strokeMulti, Boolean(cfg.stroke?.multiStroke));
      setCtlDisplay(el2.strokeMultiControls, cfg.stroke?.multiStroke ? "flex" : "none");
      setCtlValue(el2.strokeSecColor, cfg.stroke?.secondaryColor || "#FFFFFF");
      setCtlValue(el2.strokeSecWidth, cfg.stroke?.secondaryWidth || 14);
      setCtlText(el2.strokeSecWidthVal, `${cfg.stroke?.secondaryWidth || 14}px`);
      setCtlChecked(el2.shadowEnabled, Boolean(cfg.shadow?.dropShadow?.enabled));
      setCtlValue(el2.shadowColor, cfg.shadow?.dropShadow?.color || "#000000");
      setCtlValue(el2.shadowDist, cfg.shadow?.dropShadow?.distance ?? 10);
      setCtlText(el2.shadowDistVal, `${cfg.shadow?.dropShadow?.distance ?? 10}px`);
      setCtlValue(el2.shadowBlur, cfg.shadow?.dropShadow?.blur ?? 0);
      setCtlText(el2.shadowBlurVal, `${cfg.shadow?.dropShadow?.blur ?? 0}px`);
      setCtlChecked(el2.fxOuterGlow, Boolean(cfg.effects?.outerGlow?.enabled));
      setCtlChecked(el2.fxInnerGlow, Boolean(cfg.effects?.innerGlow?.enabled));
      setCtlChecked(el2.fxBevel, Boolean(cfg.effects?.bevelEmboss?.enabled));
      setCtlChecked(el2.fxSatin, Boolean(cfg.effects?.satin?.enabled));
    }
    if (!section)
      syncUxpSelectLabels();
  }
  function syncIconToggleStates(cfg) {
    const setPressed = (id, pressed) => {
      const btn = document.getElementById(id);
      if (!btn)
        return;
      const next = pressed ? "true" : "false";
      if (btn.getAttribute("aria-pressed") === next)
        return;
      btn.setAttribute("aria-pressed", next);
      if (pressed) {
        btn.classList.remove("bg-light-surface-container-low", "dark:bg-dark-surface-container-low", "border-transparent", "text-light-on-surface-variant", "dark:text-dark-on-surface-variant");
        btn.classList.add("bg-light-surface-dim", "dark:bg-dark-surface-dim", "border-light-outline", "dark:border-dark-outline", "text-light-on-surface", "dark:text-dark-on-surface");
      } else {
        btn.classList.add("bg-light-surface-container-low", "dark:bg-dark-surface-container-low", "border-transparent", "text-light-on-surface-variant", "dark:text-dark-on-surface-variant");
        btn.classList.remove("bg-light-surface-dim", "dark:bg-dark-surface-dim", "border-light-outline", "dark:border-dark-outline", "text-light-on-surface", "dark:text-dark-on-surface");
      }
    };
    setPressed("toggle-faux-bold", Boolean(cfg?.typography?.fauxBold));
    setPressed("toggle-faux-italic", Boolean(cfg?.typography?.fauxItalic));
    setPressed("toggle-ligatures", cfg?.typography?.ligatures !== false);
    const capitalization = cfg?.typography?.capitalization || (cfg?.typography?.allCaps ? "ALLCAPS" : "NORMAL");
    setPressed("toggle-all-caps", capitalization === "ALLCAPS");
    setPressed("toggle-small-caps", capitalization === "SMALLCAPS");
    setPressed("toggle-super", cfg?.typography?.baseline === "SUPERSCRIPT");
    setPressed("toggle-sub", cfg?.typography?.baseline === "SUBSCRIPT");
  }
  var CARD_CLASS_BASE = "h-full flex flex-row items-center gap-gutter-sm p-gutter-md rounded-md bg-light-surface-container dark:bg-dark-surface-container cursor-pointer transition-colors duration-state-change ease-state-change ";
  var CARD_CLASS_SELECTED = "border-2 border-light-primary-container dark:border-dark-primary-container";
  var CARD_CLASS_IDLE = "border-2 border-light-outline-variant dark:border-dark-outline-variant hover:border-light-outline dark:hover:border-dark-outline";
  var thumbCache = new Map;
  function clearThumbCache() {
    thumbCache.clear();
  }
  function thumbCacheKey(preset) {
    try {
      return [
        preset.id,
        preset.name,
        preset.sampleText,
        preset.typography?.fontSize,
        preset.typography?.fontFamily,
        preset.typography?.tracking,
        preset.typography?.allCaps ? 1 : 0,
        preset.fill?.type,
        preset.fill?.solidColor,
        (preset.fill?.stops || []).map((stop) => stop.color).join(","),
        preset.stroke?.enabled ? 1 : 0,
        preset.stroke?.width,
        preset.stroke?.color,
        preset.stroke?.multiStroke ? 1 : 0,
        preset.stroke?.secondaryWidth,
        preset.stroke?.secondaryColor,
        preset.shadow?.dropShadow?.enabled ? 1 : 0,
        preset.shadow?.dropShadow?.distance,
        preset.effects?.outerGlow?.enabled ? 1 : 0,
        preset.warp?.style,
        preset.warp?.bend,
        preset.warp?.horizontalDistortion,
        preset.warp?.verticalDistortion
      ].join("|");
    } catch (_) {
      return "";
    }
  }
  function getPresetThumbMarkup(preset) {
    const key = thumbCacheKey(preset);
    if (key && thumbCache.has(key))
      return thumbCache.get(key);
    const holder = document.createElement("span");
    holder.className = "sfx-text-render";
    renderLivePreview(holder, preset, preset.sampleText, 12, {
      previewWidth: 34,
      previewHeight: 24,
      minimumRenderSize: 4
    });
    const markup = holder.innerHTML;
    if (key) {
      if (thumbCache.size > 400)
        thumbCache.clear();
      thumbCache.set(key, markup);
    }
    return markup;
  }
  var cardCache = new Map;
  var CARD_CACHE_LIMIT = 500;
  var PRESET_CARD_RENDER_BATCH = 4;
  var UXP_PRESET_CARD_RENDER_BATCH = 2;
  var presetCardRenderQueue = [];
  var presetCardRenderFrame = null;
  var PRESET_THUMB_RENDER_BATCH = 2;
  var UXP_PRESET_THUMB_RENDER_BATCH = 1;
  var presetThumbRenderQueue = [];
  var presetThumbRenderQueueIndex = 0;
  var presetThumbRenderFrame = null;
  var presetThumbObserver = null;
  function flushPresetCardRenderQueue() {
    presetCardRenderFrame = null;
    const renderStep = presetCardRenderQueue.shift();
    if (renderStep && renderStep())
      presetCardRenderQueue.push(renderStep);
    if (presetCardRenderQueue.length > 0) {
      presetCardRenderFrame = nextFrame(flushPresetCardRenderQueue);
    }
  }
  function schedulePresetCardRender(renderStep) {
    presetCardRenderQueue.push(renderStep);
    if (!presetCardRenderFrame) {
      presetCardRenderFrame = nextFrame(flushPresetCardRenderQueue);
    }
  }
  function clearPresetCardRenderQueue() {
    cancelFrame(presetCardRenderFrame);
    presetCardRenderFrame = null;
    presetCardRenderQueue.length = 0;
  }
  function clearPresetThumbnailQueue() {
    cancelFrame(presetThumbRenderFrame);
    presetThumbRenderFrame = null;
    for (let index = presetThumbRenderQueueIndex;index < presetThumbRenderQueue.length; index += 1) {
      const thumb = presetThumbRenderQueue[index];
      if (thumb)
        thumb._tekstThumbQueued = false;
    }
    presetThumbRenderQueue.length = 0;
    presetThumbRenderQueueIndex = 0;
  }
  function unobservePresetThumbnails(root) {
    if (!presetThumbObserver || !root)
      return;
    const thumbnails = root.querySelectorAll(".preset-thumbnail");
    for (let index = 0;index < thumbnails.length; index += 1) {
      presetThumbObserver.unobserve(thumbnails[index]);
    }
  }
  function renderPresetThumbnail(thumb) {
    if (!thumb || thumb._tekstThumbReady || !thumb._tekstThumbText)
      return;
    try {
      thumb._tekstThumbText.innerHTML = getPresetThumbMarkup(thumb._tekstPreset);
      thumb._tekstThumbReady = true;
    } catch (err) {
      console.error("TeksT: could not render preset thumbnail:", err);
    }
  }
  function isPresetThumbnailConnected(thumb) {
    try {
      if (typeof thumb.isConnected === "boolean")
        return thumb.isConnected;
      return Boolean(document.documentElement && document.documentElement.contains(thumb));
    } catch (_) {
      return false;
    }
  }
  function flushPresetThumbnailQueue() {
    presetThumbRenderFrame = null;
    let rendered = 0;
    const batchSize = state.isUxp ? UXP_PRESET_THUMB_RENDER_BATCH : PRESET_THUMB_RENDER_BATCH;
    while (presetThumbRenderQueueIndex < presetThumbRenderQueue.length && rendered < batchSize) {
      const thumb = presetThumbRenderQueue[presetThumbRenderQueueIndex++];
      if (!thumb)
        continue;
      thumb._tekstThumbQueued = false;
      if (!isPresetThumbnailConnected(thumb) || thumb._tekstThumbReady)
        continue;
      renderPresetThumbnail(thumb);
      rendered += 1;
    }
    if (presetThumbRenderQueueIndex >= presetThumbRenderQueue.length) {
      presetThumbRenderQueue.length = 0;
      presetThumbRenderQueueIndex = 0;
      return;
    }
    presetThumbRenderFrame = nextFrame(flushPresetThumbnailQueue);
  }
  function queuePresetThumbnail(thumb) {
    if (!thumb || thumb._tekstThumbReady || thumb._tekstThumbQueued)
      return;
    thumb._tekstThumbQueued = true;
    presetThumbRenderQueue.push(thumb);
    if (!presetThumbRenderFrame) {
      presetThumbRenderFrame = nextFrame(flushPresetThumbnailQueue);
    }
  }
  function getPresetThumbnailObserver() {
    if (presetThumbObserver)
      return presetThumbObserver;
    try {
      if (typeof window.IntersectionObserver !== "function" || !el2.panelContent)
        return null;
      const observer = new window.IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) {
            if (!isPresetThumbnailConnected(entry.target))
              observer.unobserve(entry.target);
            continue;
          }
          observer.unobserve(entry.target);
          queuePresetThumbnail(entry.target);
        }
      }, {
        root: el2.panelContent,
        rootMargin: "160px 0px",
        threshold: 0
      });
      presetThumbObserver = observer;
      return observer;
    } catch (err) {
      console.warn("TeksT: lazy thumbnail observation unavailable; using frame batches:", err);
      return null;
    }
  }
  function schedulePresetThumbnail(thumb) {
    if (!thumb || thumb._tekstThumbReady || thumb._tekstThumbQueued)
      return;
    const observer = getPresetThumbnailObserver();
    if (!observer) {
      queuePresetThumbnail(thumb);
      return;
    }
    try {
      observer.observe(thumb);
    } catch (err) {
      console.warn("TeksT: could not observe preset thumbnail; using frame batches:", err);
      queuePresetThumbnail(thumb);
    }
  }
  function cardCacheKey(preset, missingFont) {
    try {
      return [
        preset.id,
        thumbCacheKey(preset),
        preset.category || "",
        missingFont ? 1 : 0,
        preset.warp && preset.warp.mode === "custom" ? 1 : 0
      ].join("#");
    } catch (_) {
      return "";
    }
  }
  function applyCardSelection(card, isSelected) {
    const next = isSelected ? "1" : "0";
    if (card.getAttribute("data-selected") === next)
      return;
    card.setAttribute("data-selected", next);
    card.className = CARD_CLASS_BASE + (isSelected ? CARD_CLASS_SELECTED : CARD_CLASS_IDLE);
    card.setAttribute("data-component-id", isSelected ? "card-action-selected" : "card-action");
  }
  function updatePresetSelection() {
    if (!el2.presetFolders)
      return;
    const cards = el2.presetFolders.querySelectorAll("article[data-preset-id]");
    for (let index = 0;index < cards.length; index += 1) {
      applyCardSelection(cards[index], cards[index].getAttribute("data-preset-id") === state.activePresetId);
    }
  }
  function buildPresetCard(preset, favorites, folderId) {
    const missingFont = Boolean((state.fontDependencies || []).find((dep) => dep.family === (preset.typography && preset.typography.fontFamily))?.missing);
    const baseCacheKey = cardCacheKey(preset, missingFont);
    const cacheKey = baseCacheKey ? `${folderId}|${baseCacheKey}` : "";
    const cachedCard = cacheKey ? cardCache.get(cacheKey) : null;
    if (cachedCard) {
      if (typeof cachedCard._tekstSyncFav === "function") {
        cachedCard._tekstSyncFav(favorites.has(preset.id));
      }
      applyCardSelection(cachedCard, preset.id === state.activePresetId);
      return cachedCard;
    }
    const isSelected = preset.id === state.activePresetId;
    const card = document.createElement("article");
    applyCardSelection(card, isSelected);
    card.setAttribute("data-preset-id", preset.id);
    card.setAttribute("data-component-type", "card");
    card.setAttribute("data-component-variant", "action");
    const thumb = document.createElement("div");
    thumb.className = "preset-thumbnail flex items-center justify-center h-7 w-14 rounded-sm bg-light-surface-container-lowest dark:bg-dark-surface-container-lowest border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden px-gutter-sm shrink-0";
    const thumbText = document.createElement("span");
    thumbText.className = "sfx-text-render";
    thumb._tekstPreset = preset;
    thumb._tekstThumbText = thumbText;
    thumb.appendChild(thumbText);
    card._tekstThumbnail = thumb;
    const head = document.createElement("header");
    head.className = "flex-1 min-w-0 flex items-center justify-between gap-gutter-sm";
    const details = document.createElement("div");
    details.className = "min-w-0";
    const title = document.createElement("h3");
    title.setAttribute("data-design-text-token", "title-md");
    title.className = "font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate";
    title.textContent = preset.name;
    const meta = document.createElement("p");
    meta.setAttribute("data-design-text-token", "body-sm");
    meta.className = "text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant";
    meta.textContent = (preset.warp.mode === "custom" ? "Custom" : "Native") + " " + preset.warp.style;
    details.appendChild(title);
    details.appendChild(meta);
    if (missingFont) {
      const badge = document.createElement("span");
      badge.className = "preset-missing-badge";
      badge.textContent = "Missing Font";
      details.appendChild(badge);
    }
    const fav = document.createElement("div");
    fav.setAttribute("role", "button");
    fav.setAttribute("tabindex", "0");
    const applyFavState = (isFavorite) => {
      fav.className = isFavorite ? "uxp-btn inline-flex items-center justify-center text-favorite is-favorite" : "uxp-btn inline-flex items-center justify-center text-light-outline dark:text-dark-outline hover:text-favorite";
      fav.setAttribute("aria-label", isFavorite ? "Remove favorite" : "Add favorite");
    };
    applyFavState(favorites.has(preset.id));
    card._tekstSyncFav = applyFavState;
    appendButtonIcon(fav, "star");
    fav.addEventListener("click", (e) => {
      e.stopPropagation();
      const nextFavorites = toggleFavoritePreset(preset.id);
      const isFavorite = nextFavorites.indexOf(preset.id) !== -1;
      for (const cachedCard of cardCache.values()) {
        if (cachedCard.getAttribute("data-preset-id") === preset.id && typeof cachedCard._tekstSyncFav === "function") {
          cachedCard._tekstSyncFav(isFavorite);
        }
      }
      scheduleFavoriteFolderRender();
    });
    head.appendChild(details);
    head.appendChild(fav);
    const actions = document.createElement("footer");
    actions.className = "flex items-center justify-end gap-gutter-sm pt-gutter-xs";
    const editBtn = document.createElement("div");
    editBtn.setAttribute("role", "button");
    editBtn.setAttribute("tabindex", "0");
    editBtn.className = "uxp-btn preset-edit-btn inline-flex items-center justify-center rounded bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest";
    editBtn.title = "Edit Preset";
    editBtn.setAttribute("aria-label", "Edit preset " + preset.name);
    appendButtonIcon(editBtn, "edit");
    editBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      try {
        state.editorMode = "edit";
        selectPreset(preset, { rerender: false });
        setViewMode("editor");
      } catch (err) {
        console.error("TeksT: could not open editor:", err);
      }
    });
    const copyBtn = document.createElement("div");
    copyBtn.setAttribute("role", "button");
    copyBtn.setAttribute("tabindex", "0");
    copyBtn.className = "uxp-btn inline-flex items-center justify-center w-8 h-8 rounded bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant border border-light-outline-variant dark:border-dark-outline-variant hover:text-light-on-surface dark:hover:text-light-on-surface hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest";
    copyBtn.title = "Duplicate preset";
    copyBtn.setAttribute("aria-label", "Duplicate preset " + preset.name);
    appendButtonIcon(copyBtn, "content_copy");
    copyBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      copyPresetLayerStyle(preset);
    });
    const exportBtn = document.createElement("div");
    exportBtn.setAttribute("role", "button");
    exportBtn.setAttribute("tabindex", "0");
    exportBtn.className = "uxp-btn inline-flex items-center justify-center w-8 h-8 rounded bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant border border-light-outline-variant dark:border-dark-outline-variant hover:text-light-on-surface dark:hover:text-light-on-surface hover:bg-light-surface-container-highest dark:hover:bg-dark-surface-container-highest";
    exportBtn.title = "Export preset";
    exportBtn.setAttribute("aria-label", "Export preset " + preset.name);
    appendButtonIcon(exportBtn, "upload");
    exportBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      exportSinglePreset(preset);
    });
    actions.appendChild(editBtn);
    actions.appendChild(copyBtn);
    actions.appendChild(exportBtn);
    card.appendChild(thumb);
    card.appendChild(head);
    card.appendChild(actions);
    card.addEventListener("click", () => {
      if (state.autoApplyPreset && state.isApplying) {
        showToast("Wait for the current preset to finish applying.", "info");
        return;
      }
      selectPreset(preset);
      if (state.autoApplyPreset) {
        applyToLayers({ createCopy: state.copyByDefault, multi: state.multiSelectApply });
      }
    });
    if (cacheKey) {
      if (cardCache.size >= CARD_CACHE_LIMIT)
        cardCache.clear();
      cardCache.set(cacheKey, card);
    }
    return card;
  }
  function buildFolderBody(token, items, favorites, folderId) {
    const body = document.createElement("div");
    body.className = "p-gutter-md folder-body";
    const grid = document.createElement("div");
    grid.className = "preset-grid";
    body.appendChild(grid);
    let started = false;
    let index = 0;
    const renderCards = () => {
      if (started || index >= items.length)
        return;
      started = true;
      const step = () => {
        if (token !== state.libraryRenderToken || body.style.display === "none") {
          started = false;
          return false;
        }
        const fragment = document.createDocumentFragment();
        const thumbnails = [];
        const batchSize = state.isUxp ? UXP_PRESET_CARD_RENDER_BATCH : PRESET_CARD_RENDER_BATCH;
        const end = Math.min(index + batchSize, items.length);
        for (;index < end; index += 1) {
          const preset = items[index];
          try {
            const cell = document.createElement("div");
            cell.className = "preset-cell";
            const card = buildPresetCard(preset, favorites, folderId);
            cell.appendChild(card);
            if (card._tekstThumbnail)
              thumbnails.push(card._tekstThumbnail);
            fragment.appendChild(cell);
          } catch (err) {
            console.error('TeksT: could not render preset "' + (preset && preset.name) + '":', err);
          }
        }
        grid.appendChild(fragment);
        thumbnails.forEach(schedulePresetThumbnail);
        invalidatePanelScroll();
        if (index < items.length)
          return true;
        started = false;
        return false;
      };
      schedulePresetCardRender(step);
    };
    return { body, renderCards };
  }
  function renderPresetFolders() {
    state.libraryDirty = false;
    state.libraryRenderToken += 1;
    const token = state.libraryRenderToken;
    state.favoriteRenderToken += 1;
    clearPresetCardRenderQueue();
    clearPresetThumbnailQueue();
    unobservePresetThumbnails(el2.presetFolders);
    invalidatePanelScroll();
    const favorites = new Set(loadFavorites());
    const filteredAll = filterAndSortPresets(state.allPresets, {
      query: state.query,
      category: "all",
      sort: "default"
    });
    const totalEl = document.getElementById("preset-total-count");
    if (totalEl)
      totalEl.textContent = filteredAll.length + " presets";
    el2.presetFolders.innerHTML = "";
    const searching = state.query.trim().length > 0;
    const heading = document.querySelector("#view-library h2");
    if (heading)
      heading.textContent = searching ? "Search Results" : "Preset Folders";
    for (const folder of searching ? [] : getFolderList()) {
      try {
        const isFavoritesFolder = folder.id === FAVORITES_FOLDER_ID;
        const items = isFavoritesFolder ? filteredAll.filter((preset) => favorites.has(preset.id)) : filteredAll.filter((preset) => folderContainsCategory(folder, preset.category));
        const isOpen = state.openFolders.has(folder.id);
        const folderBox = document.createElement("div");
        folderBox.className = "rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden";
        folderBox.setAttribute("data-folder-id", folder.id);
        const headerBtn = document.createElement("div");
        headerBtn.className = "w-full flex items-center justify-between px-gutter-md py-gutter-sm bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-state-change ease-state-change cursor-pointer";
        headerBtn.setAttribute("role", "button");
        headerBtn.setAttribute("tabindex", "0");
        const headerLeft = document.createElement("div");
        headerLeft.className = "flex items-center gap-gutter-sm";
        const chevronSlot = document.createElement("span");
        chevronSlot.className = "icon-slot";
        chevronSlot.setAttribute("aria-hidden", "true");
        chevronSlot.appendChild(createIcon(isOpen ? "expand_more" : "chevron_right"));
        const folderSlot = document.createElement("span");
        folderSlot.className = "icon-slot folder-emoji-icon";
        folderSlot.setAttribute("aria-hidden", "true");
        folderSlot.textContent = isOpen ? "\uD83D\uDCC2" : "\uD83D\uDCC1";
        const folderTitle = document.createElement("span");
        folderTitle.setAttribute("data-design-text-token", "title-md");
        folderTitle.className = "font-title text-title-md text-light-on-surface dark:text-dark-on-surface";
        folderTitle.textContent = folder.label;
        headerLeft.appendChild(chevronSlot);
        headerLeft.appendChild(folderSlot);
        headerLeft.appendChild(folderTitle);
        const headerRight = document.createElement("div");
        headerRight.className = "folder-header-actions";
        const countEl = document.createElement("span");
        countEl.setAttribute("data-design-text-token", "mono-sm");
        countEl.className = "folder-count-badge font-mono text-mono-sm tabular-nums";
        countEl.textContent = String(items.length);
        countEl.setAttribute("data-folder-count", "");
        headerRight.appendChild(countEl);
        if (!isFavoritesFolder) {
          const actionGroup = document.createElement("div");
          actionGroup.className = "folder-header-action-group";
          const addSlot = document.createElement("div");
          addSlot.setAttribute("role", "button");
          addSlot.setAttribute("tabindex", "0");
          addSlot.className = "uxp-btn icon-slot folder-menu-btn folder-add-btn";
          addSlot.setAttribute("aria-label", "Add preset to " + folder.label);
          addSlot.title = "Add preset";
          appendButtonIcon(addSlot, "add");
          addSlot.addEventListener("click", (e) => {
            e.stopPropagation();
            addPresetToFolder(folder);
          });
          actionGroup.appendChild(addSlot);
          const moreBtn = document.createElement("div");
          moreBtn.setAttribute("role", "button");
          moreBtn.setAttribute("tabindex", "0");
          moreBtn.className = "uxp-btn icon-slot folder-menu-btn";
          moreBtn.setAttribute("aria-label", "Folder options " + folder.label);
          moreBtn.title = "Folder options";
          appendButtonIcon(moreBtn, "more_vert");
          moreBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const rect = moreBtn.getBoundingClientRect();
            openFolderMenu(folder, (rect.right || 40) - 8, (rect.bottom || 40) + 2);
          });
          actionGroup.appendChild(moreBtn);
          headerRight.appendChild(actionGroup);
        }
        headerBtn.appendChild(headerLeft);
        headerBtn.appendChild(headerRight);
        headerBtn.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (isFavoritesFolder)
            return;
          openFolderMenu(folder, e.clientX || 24, e.clientY || 24);
        });
        const { body, renderCards } = buildFolderBody(token, items, favorites, folder.id);
        body.style.display = isOpen ? "" : "none";
        if (isOpen)
          renderCards();
        headerBtn.addEventListener("click", () => {
          const nextOpen = !state.openFolders.has(folder.id);
          if (nextOpen)
            state.openFolders.add(folder.id);
          else
            state.openFolders.delete(folder.id);
          body.style.display = nextOpen ? "" : "none";
          folderSlot.textContent = nextOpen ? "\uD83D\uDCC2" : "\uD83D\uDCC1";
          chevronSlot.innerHTML = "";
          chevronSlot.appendChild(createIcon(nextOpen ? "expand_more" : "chevron_right"));
          if (nextOpen) {
            if (isFavoritesFolder)
              renderFavoriteFolderCards();
            else
              renderCards();
          }
        });
        folderBox.appendChild(headerBtn);
        folderBox.appendChild(body);
        el2.presetFolders.appendChild(folderBox);
      } catch (err) {
        console.error('TeksT: could not render folder "' + folder.id + '":', err);
      }
    }
    if (searching && filteredAll.length > 0) {
      const { body, renderCards } = buildFolderBody(token, filteredAll, favorites, "search-results");
      el2.presetFolders.appendChild(body);
      renderCards();
    }
    const isEmptyResult = searching && filteredAll.length === 0;
    if (el2.presetFolders)
      el2.presetFolders.classList.toggle("hidden", isEmptyResult);
    const emptyState = document.getElementById("preset-empty-state");
    if (emptyState)
      emptyState.classList.toggle("hidden", !isEmptyResult);
  }
  function renderFavoriteFolderCards() {
    const folderBox = el2.presetFolders.querySelector(`[data-folder-id="${FAVORITES_FOLDER_ID}"]`);
    if (!folderBox)
      return;
    const grid = folderBox.querySelector(".preset-grid");
    if (!grid)
      return;
    const favorites = new Set(loadFavorites());
    const filteredAll = filterAndSortPresets(state.allPresets, {
      query: state.query,
      category: "all",
      sort: "default"
    });
    const items = filteredAll.filter((preset) => favorites.has(preset.id));
    const count = folderBox.querySelector("[data-folder-count]");
    if (count)
      count.textContent = String(items.length);
    unobservePresetThumbnails(grid);
    grid.innerHTML = "";
    if (!state.openFolders.has(FAVORITES_FOLDER_ID))
      return;
    const libraryToken = state.libraryRenderToken;
    const renderToken = ++state.favoriteRenderToken;
    const body = folderBox.querySelector(".folder-body");
    let index = 0;
    const step = () => {
      if (libraryToken !== state.libraryRenderToken || renderToken !== state.favoriteRenderToken || !body || body.style.display === "none")
        return;
      const fragment = document.createDocumentFragment();
      const thumbnails = [];
      const batchSize = state.isUxp ? UXP_PRESET_CARD_RENDER_BATCH : PRESET_CARD_RENDER_BATCH;
      const end = Math.min(index + batchSize, items.length);
      for (;index < end; index += 1) {
        const preset = items[index];
        try {
          const cell = document.createElement("div");
          cell.className = "preset-cell";
          const card = buildPresetCard(preset, favorites, FAVORITES_FOLDER_ID);
          cell.appendChild(card);
          if (card._tekstThumbnail)
            thumbnails.push(card._tekstThumbnail);
          fragment.appendChild(cell);
        } catch (err) {
          console.error('TeksT: could not render favorite preset "' + (preset && preset.name) + '":', err);
        }
      }
      grid.appendChild(fragment);
      thumbnails.forEach(schedulePresetThumbnail);
      invalidatePanelScroll();
      return index < items.length;
    };
    schedulePresetCardRender(step);
  }
  function scheduleFavoriteFolderRender() {
    const token = ++state.favoriteRenderToken;
    cancelFrame(state.favoriteRenderFrame);
    state.favoriteRenderFrame = nextFrame(() => {
      state.favoriteRenderFrame = null;
      if (token !== state.favoriteRenderToken)
        return;
      renderFavoriteFolderCards();
    });
  }
  function scheduleLibraryRender() {
    if (state.libraryRenderTimer)
      clearTimeout(state.libraryRenderTimer);
    state.libraryRenderTimer = setTimeout(() => {
      state.libraryRenderTimer = null;
      if (state.viewMode !== "library")
        return;
      const endRender = perfMeasure("libraryRender");
      try {
        renderPresetFolders();
      } finally {
        endRender();
      }
    }, 80);
  }
  function refreshFontPanel() {
    const endFontPanel = perfMeasure("fontPanel");
    try {
      refreshFontPanelContent();
    } finally {
      endFontPanel();
    }
  }
  function refreshFontPanelContent() {
    if (!state.activeConfig)
      return;
    if (state.viewMode !== "editor") {
      state.fontPanelDirty = true;
      return;
    }
    const check = checkPresetFontAvailability(state.activeConfig, state.installedFonts);
    if (check.available) {
      el2.fontStatusBanner.className = "font-status-text flex-1 min-w-0 text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant";
      el2.fontStatusBanner.textContent = `Installed in Photoshop: ${check.family} (${check.postScript}).`;
      if (el2.fontStatusDot)
        el2.fontStatusDot.className = "font-status-dot is-ready shrink-0";
    } else {
      el2.fontStatusBanner.className = "font-status-text flex-1 min-w-0 text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant";
      el2.fontStatusBanner.textContent = `Missing Font "${check.family}". This preset uses ${check.family || check.postScript}; it stays missing until that font is installed.`;
      if (el2.fontStatusDot)
        el2.fontStatusDot.className = "font-status-dot is-warn shrink-0";
    }
    updateFontPickerLabel();
    if (state.fontPickerOpen)
      renderFontPickerList();
  }
  var FONT_PICKER_LIMIT = 150;
  var BROWSER_PREVIEW_FONTS = [
    "Permanent Marker",
    "Bangers",
    "Anton",
    "Bebas Neue",
    "Space Grotesk",
    "Caveat",
    "Black Ops One",
    "Reggae One"
  ].map((family) => ({ family, postScript: family, label: family }));
  function fontFamilyCss(family) {
    return `"${String(family || "").replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"`;
  }
  function getPickerFonts() {
    const q = (state.fontQuery || "").trim().toLowerCase();
    const source = state.deviceFonts.length ? state.deviceFonts : state.isUxp ? [] : BROWSER_PREVIEW_FONTS;
    return source.filter((font) => !q || font.label.toLowerCase().includes(q) || font.family.toLowerCase().includes(q) || font.postScript.toLowerCase().includes(q));
  }
  function updateFontPickerLabel() {
    if (!el2.fontPickerValue)
      return;
    const family = state.activeConfig && state.activeConfig.typography.fontFamily || "Choose font";
    el2.fontPickerValue.textContent = family;
    el2.fontPickerValue.style.fontFamily = fontFamilyCss(family);
    if (el2.fontPickerSample)
      el2.fontPickerSample.style.fontFamily = fontFamilyCss(family);
  }
  function renderFontPickerList() {
    if (!el2.fontPickerList)
      return;
    const fonts = getPickerFonts();
    const shown = fonts.slice(0, FONT_PICKER_LIMIT);
    const activePs = state.activeConfig && state.activeConfig.typography.fontPostScript;
    const activeFam = state.activeConfig && state.activeConfig.typography.fontFamily;
    state.fontPickerActive = -1;
    const fragment = document.createDocumentFragment();
    shown.forEach((font, index) => {
      const selected = Boolean(activePs && font.postScript === activePs) || Boolean(activeFam && font.family === activeFam);
      const option = document.createElement("div");
      option.className = "font-picker-option" + (selected ? " is-selected" : "");
      option.id = `font-picker-option-${index}`;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", selected ? "true" : "false");
      option.setAttribute("data-postscript", font.postScript);
      option.title = font.label;
      const check = document.createElement("span");
      check.className = "font-picker-check";
      check.setAttribute("aria-hidden", "true");
      check.textContent = selected ? "✓" : "";
      const copy = document.createElement("span");
      copy.className = "font-picker-option-copy";
      const name = document.createElement("span");
      name.className = "font-picker-option-name";
      name.textContent = font.family;
      name.style.fontFamily = fontFamilyCss(font.family);
      const meta = document.createElement("span");
      meta.className = "font-picker-option-meta";
      const prefix = `${font.family} — `;
      const style = font.label.indexOf(prefix) === 0 ? font.label.slice(prefix.length) : "";
      meta.textContent = style ? `${style} · ${font.postScript}` : font.postScript;
      copy.appendChild(name);
      copy.appendChild(meta);
      option.appendChild(check);
      option.appendChild(copy);
      fragment.appendChild(option);
    });
    if (shown.length === 0) {
      const empty = document.createElement("div");
      empty.className = "font-picker-empty";
      empty.textContent = state.isUxp ? "No installed font matches this search." : "No installed fonts found. Open this panel in Photoshop to list your fonts.";
      fragment.appendChild(empty);
    }
    el2.fontPickerList.innerHTML = "";
    el2.fontPickerList.appendChild(fragment);
    if (el2.fontResultsMeta) {
      const total = fonts.length;
      let note;
      if (total === 0)
        note = "No installed fonts available.";
      else if (!state.deviceFonts.length)
        note = `${shown.length} preview fonts. Photoshop lists your installed fonts.`;
      else if (total > shown.length)
        note = `Showing ${shown.length} of ${total} fonts. Type to narrow the list.`;
      else
        note = `${total} installed font${total === 1 ? "" : "s"}.`;
      el2.fontResultsMeta.textContent = note;
    }
  }
  function selectDeviceFont(font) {
    if (!font || !state.activeConfig)
      return;
    state.activeConfig.typography.fontPostScript = font.postScript;
    state.activeConfig.typography.fontFamily = font.family;
    if (el2.fontStatusBanner) {
      el2.fontStatusBanner.className = "font-status-text flex-1 min-w-0 text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant";
      el2.fontStatusBanner.textContent = `Installed in Photoshop: ${font.family} (${font.postScript}).`;
    }
    if (el2.fontStatusDot)
      el2.fontStatusDot.className = "font-status-dot is-ready shrink-0";
    updateFontPickerLabel();
    schedulePreviewRefresh();
    syncUxpSelectLabels();
    invalidatePanelScroll();
  }
  function openFontPicker() {
    if (!el2.fontPickerPanel || state.fontPickerOpen)
      return;
    closeAllUxpSelects();
    state.fontPickerOpen = true;
    el2.fontPickerPanel.hidden = false;
    el2.fontPickerPanel.classList.add("is-open");
    if (el2.fontPicker)
      el2.fontPicker.classList.add("is-open");
    if (el2.fontPickerTrigger)
      el2.fontPickerTrigger.setAttribute("aria-expanded", "true");
    if (el2.fontSearchInput) {
      state.fontQuery = el2.fontSearchInput.value || "";
      el2.fontSearchInput.setAttribute("aria-expanded", "true");
    }
    renderFontPickerList();
    if (el2.fontSearchInput) {
      try {
        el2.fontSearchInput.focus();
      } catch (_) {}
    }
    invalidatePanelScroll();
  }
  function closeFontPicker() {
    if (!el2.fontPickerPanel || !state.fontPickerOpen)
      return;
    state.fontPickerOpen = false;
    el2.fontPickerPanel.hidden = true;
    el2.fontPickerPanel.classList.remove("is-open");
    if (el2.fontPicker)
      el2.fontPicker.classList.remove("is-open");
    if (el2.fontPickerTrigger)
      el2.fontPickerTrigger.setAttribute("aria-expanded", "false");
    if (el2.fontSearchInput) {
      el2.fontSearchInput.setAttribute("aria-expanded", "false");
      el2.fontSearchInput.removeAttribute("aria-activedescendant");
      el2.fontSearchInput.value = "";
      state.fontQuery = "";
    }
    invalidatePanelScroll();
  }
  function setFontPickerActive(index) {
    const options = el2.fontPickerList ? el2.fontPickerList.querySelectorAll(".font-picker-option") : [];
    if (!options.length)
      return;
    const next = Math.max(0, Math.min(options.length - 1, index));
    for (let i = 0;i < options.length; i += 1) {
      options[i].classList.toggle("is-active", i === next);
    }
    state.fontPickerActive = next;
    const option = options[next];
    if (option && el2.fontSearchInput) {
      el2.fontSearchInput.setAttribute("aria-activedescendant", option.id);
    }
    if (option && option.scrollIntoView) {
      try {
        option.scrollIntoView({ block: "nearest" });
      } catch (_) {
        try {
          option.scrollIntoView(false);
        } catch (_) {}
      }
    }
  }
  function chooseFontFromPickerList(index) {
    const options = el2.fontPickerList ? el2.fontPickerList.querySelectorAll(".font-picker-option") : [];
    const option = options[index];
    if (!option)
      return;
    const postScript = option.getAttribute("data-postscript");
    const font = getPickerFonts().find((item) => item.postScript === postScript);
    if (!font)
      return;
    selectDeviceFont(font);
    closeFontPicker();
    if (el2.fontPickerTrigger) {
      try {
        el2.fontPickerTrigger.focus();
      } catch (_) {}
    }
  }
  async function applyToLayers({ createCopy = false, multi = false } = {}) {
    const config = state.activeConfig;
    if (!config) {
      showToast("Select a preset first.", "error");
      return;
    }
    if (!hasHost()) {
      showToast("Photoshop bridge is unavailable. Reopen the panel.", "error");
      return;
    }
    state.isApplying = true;
    if (state.previewRefreshTimer) {
      if (state.previewRefreshTimer.raf)
        cancelFrame(state.previewRefreshTimer);
      else
        clearTimeout(state.previewRefreshTimer.id);
      state.previewRefreshTimer = null;
    }
    const endApply = perfMeasure("applyPreset");
    try {
      const result = await applyPresetOnHost({
        config,
        createCopy,
        multi,
        installedFonts: Array.from(state.installedFonts || [])
      });
      const alreadyApplied = result && result.alreadyApplied || [];
      const replaced = result && result.replaced || [];
      const skippedSteps = result && result.skippedSteps || [];
      const groupErrors = result && result.groupErrors || [];
      const fontFailures = result && result.fontFailures || [];
      const warpFallbacks = result && result.warpFallbacks || [];
      const appliedCount = result && result.appliedCount || 0;
      const groupedCount = result && result.groupedCount || 0;
      markPresetUsed(config.id);
      await refreshPhotoshopStatus();
      if (alreadyApplied.length > 0) {
        showToast('"' + config.name + '" is already applied to the selected layer(s).', "info");
        return;
      }
      if (fontFailures.length > 0) {
        showToast('Applied "' + config.name + '" — font "' + fontFailures.join('", "') + '" is missing and was not applied. Install it and apply again.' + (skippedSteps.length > 0 ? " Skipped: " + skippedSteps.join(", ") + "." : ""), "info");
        return;
      }
      if (warpFallbacks.length > 0) {
        showToast('Applied "' + config.name + '" — Photoshop did not keep the custom warp mesh, so a fallback transform was used and the layer may differ from the preview.', "info");
        return;
      }
      if (replaced.length > 0) {
        showToast('Replaced "' + replaced.join('", "') + '" with "' + config.name + '".', "success");
        if (skippedSteps.length > 0) {
          showToast('Applied "' + config.name + '" — skipped: ' + skippedSteps.join(", ") + ".", "info");
        }
        return;
      }
      if (skippedSteps.length > 0) {
        showToast('Applied "' + config.name + '" — skipped: ' + skippedSteps.join(", ") + ".", "info");
      } else if (groupErrors.length > 0) {
        const detail = groupErrors[0];
        showToast('Applied "' + config.name + '" — grouped ' + groupedCount + "/" + appliedCount + " (" + detail + ").", "info");
      } else {
        showToast('Applied "' + config.name + '" to ' + appliedCount + " layer(s) — " + groupedCount + " folder(s) created.", "success");
      }
    } catch (err) {
      showToast(err.message || "Failed to apply TeksT style.", "error");
    } finally {
      state.isApplying = false;
      endApply();
      schedulePreviewRefresh();
    }
  }
  function copyPresetLayerStyle(preset) {
    if (!preset)
      return;
    state.copiedLayerStyle = {
      sourceName: preset.name,
      fill: __clone2(preset.fill),
      stroke: __clone2(preset.stroke),
      shadow: __clone2(preset.shadow),
      effects: __clone2(preset.effects)
    };
    if (el2.btnPasteLayerStyle)
      el2.btnPasteLayerStyle.disabled = false;
    showToast(`Copied Layer Style from "${preset.name}".`, "success");
  }
  function openFolderMenu(folder, x, y) {
    if (!el2.folderMenu || !folder || folder.id === FAVORITES_FOLDER_ID)
      return;
    state.menuFolderId = folder.id;
    el2.folderMenu.classList.remove("hidden");
    el2.folderMenu.style.visibility = "hidden";
    el2.folderMenu.style.left = "8px";
    el2.folderMenu.style.top = "8px";
    const width = el2.folderMenu.offsetWidth || 200;
    const height = el2.folderMenu.offsetHeight || 118;
    const viewportW = document.documentElement && document.documentElement.clientWidth || 360;
    const viewportH = window && window.innerHeight || 640;
    el2.folderMenu.style.left = `${Math.max(8, Math.min(x, viewportW - width - 8))}px`;
    el2.folderMenu.style.top = `${Math.max(8, Math.min(y, viewportH - height - 8))}px`;
    el2.folderMenu.style.visibility = "visible";
  }
  function closeFolderMenu() {
    if (el2.folderMenu)
      el2.folderMenu.classList.add("hidden");
    state.menuFolderId = null;
  }
  function closeFooterMenu() {
    if (el2.footerMenu)
      el2.footerMenu.classList.add("hidden");
    if (el2.footerMenuToggle)
      el2.footerMenuToggle.setAttribute("aria-expanded", "false");
  }
  function openFooterMenu() {
    if (el2.footerMenu)
      el2.footerMenu.classList.remove("hidden");
    if (el2.footerMenuToggle)
      el2.footerMenuToggle.setAttribute("aria-expanded", "true");
  }
  function updateFooterModes() {
    if (el2.modeAutoSync) {
      el2.modeAutoSync.classList.toggle("is-active", state.autoSyncSelection);
      el2.modeAutoSync.setAttribute("aria-pressed", state.autoSyncSelection ? "true" : "false");
      const dot = el2.modeAutoSync.querySelector(".tekst-footer-mode-dot");
      if (dot)
        dot.classList.toggle("is-on", state.autoSyncSelection);
    }
    if (el2.modeAutoApply) {
      el2.modeAutoApply.classList.toggle("is-active", state.autoApplyPreset);
      el2.modeAutoApply.setAttribute("aria-pressed", state.autoApplyPreset ? "true" : "false");
      el2.modeAutoApply.title = state.autoApplyPreset ? "Auto-apply is on: selecting a preset applies it to the current Photoshop selection" : "Automatically apply a preset when selected";
      const dot = el2.modeAutoApply.querySelector(".tekst-footer-mode-dot");
      if (dot)
        dot.classList.toggle("is-on", state.autoApplyPreset);
    }
    if (el2.settingAutoSync)
      el2.settingAutoSync.checked = state.autoSyncSelection;
    if (el2.settingMultiSelect)
      el2.settingMultiSelect.checked = state.multiSelectApply;
    if (el2.settingAutoApply)
      el2.settingAutoApply.checked = state.autoApplyPreset;
    updateApplyButtonLabel();
  }
  function applyFooterPreferences() {
    if (el2.footer)
      el2.footer.classList.toggle("is-compact", state.compactFooter);
    if (el2.appShell)
      el2.appShell.classList.toggle("is-preview-hidden", !state.showPreview);
    if (el2.settingFooterCompact)
      el2.settingFooterCompact.checked = state.compactFooter;
    if (el2.settingPreviewVisible)
      el2.settingPreviewVisible.checked = state.showPreview;
    updateFooterModes();
  }
  function applyAppearancePreferences() {
    const root = document.documentElement;
    root.dataset.tekstTheme = state.appearanceTheme;
    root.style.setProperty("--tekst-preview-height", `${state.previewHeight}px`);
    document.querySelectorAll("[data-setting-theme]").forEach((button) => {
      const active = button.dataset.settingTheme === state.appearanceTheme;
      button.classList.toggle("is-selected", active);
      button.setAttribute("aria-checked", active ? "true" : "false");
    });
    if (el2.settingPreviewHeight)
      el2.settingPreviewHeight.value = String(state.previewHeight);
    if (el2.settingPreviewHeightValue)
      el2.settingPreviewHeightValue.textContent = `${state.previewHeight} px`;
    if (el2.previewResizeHandle) {
      el2.previewResizeHandle.setAttribute("aria-valuenow", String(state.previewHeight));
      el2.previewResizeHandle.setAttribute("aria-valuetext", `${state.previewHeight} pixels`);
    }
  }
  function normalizePreviewHeight(value) {
    const bounded = Math.max(PREVIEW_HEIGHT_MIN, Math.min(PREVIEW_HEIGHT_MAX, Math.round(value)));
    return PREVIEW_HEIGHT_MIN + Math.round((bounded - PREVIEW_HEIGHT_MIN) / PREVIEW_HEIGHT_STEP) * PREVIEW_HEIGHT_STEP;
  }
  function saveFooterPreference(key, value) {
    const preferences = loadPrefs();
    savePrefs({ ...preferences, [key]: value });
  }
  function getPortableSettings(source = loadPrefs()) {
    const result = {};
    PORTABLE_SETTING_KEYS.forEach((key) => {
      if (!Object.prototype.hasOwnProperty.call(source || {}, key))
        return;
      const value = source[key];
      if (["autoSyncSelection", "multiSelectApply", "autoApplyPreset", "compactFooter", "showPreview", "copyByDefault"].includes(key)) {
        if (typeof value === "boolean")
          result[key] = value;
      } else if (key === "appearanceTheme" && SETTINGS_THEMES.includes(value)) {
        result.appearanceTheme = value;
      } else if (key === "previewHeight" && Number.isFinite(value)) {
        result.previewHeight = normalizePreviewHeight(value);
      } else if (key === "shortcuts" && value && typeof value === "object" && !Array.isArray(value)) {
        result.shortcuts = { ...DEFAULT_SETTINGS_SHORTCUTS };
        Object.keys(DEFAULT_SETTINGS_SHORTCUTS).forEach((action) => {
          if (typeof value[action] === "string" && value[action].length <= 32) {
            result.shortcuts[action] = value[action];
          }
        });
      } else if (key === "defaultSampleText" && typeof value === "string") {
        result.defaultSampleText = value.slice(0, 160);
      } else if (key === "defaultPresetTags" && Array.isArray(value)) {
        result.defaultPresetTags = value.filter((tag) => typeof tag === "string").map((tag) => tag.trim().slice(0, 32)).filter(Boolean).slice(0, 20);
      } else if (key === "defaultPresetId" && typeof value === "string") {
        result.defaultPresetId = value.slice(0, 120);
      }
    });
    if (!result.shortcuts)
      result.shortcuts = { ...DEFAULT_SETTINGS_SHORTCUTS };
    return result;
  }
  function getSettingsProfiles(source = loadPrefs()) {
    const profiles = source && source.settingsProfiles;
    if (!Array.isArray(profiles))
      return [];
    return profiles.slice(0, 20).filter((profile) => profile && typeof profile.id === "string" && typeof profile.name === "string" && profile.name.trim() && profile.settings && typeof profile.settings === "object" && !Array.isArray(profile.settings)).map((profile) => ({
      id: profile.id.slice(0, 80),
      name: profile.name.trim().slice(0, 48),
      settings: getPortableSettings(profile.settings)
    }));
  }
  function updateApplyButtonLabel() {
    const applyButton = document.getElementById("btn-apply-selected");
    const applyLabel = applyButton && applyButton.querySelector("[data-design-text-token]");
    if (!applyLabel)
      return;
    const label = state.copyByDefault ? "Apply as Copy" : state.multiSelectApply ? "Apply to Multi-Select" : "Apply to Selected";
    applyLabel.textContent = label;
    applyButton.setAttribute("aria-label", label);
  }
  function applyPortableSettings(settings, { save = true } = {}) {
    const cleaned = getPortableSettings(settings || {});
    const current = loadPrefs();
    if (save)
      savePrefs({ ...current, ...cleaned });
    state.autoSyncSelection = cleaned.autoSyncSelection !== false;
    state.multiSelectApply = cleaned.multiSelectApply === true;
    state.autoApplyPreset = cleaned.autoApplyPreset === true;
    state.compactFooter = cleaned.compactFooter === true;
    state.showPreview = cleaned.showPreview !== false;
    state.appearanceTheme = cleaned.appearanceTheme || "photoshop";
    state.previewHeight = cleaned.previewHeight || PREVIEW_HEIGHT_DEFAULT;
    state.copyByDefault = cleaned.copyByDefault === true;
    applyFooterPreferences();
    applyAppearancePreferences();
    if (el2.settingDefaultSample)
      el2.settingDefaultSample.value = cleaned.defaultSampleText || "";
    if (el2.settingDefaultTags)
      el2.settingDefaultTags.value = (cleaned.defaultPresetTags || []).join(", ");
    if (el2.settingCopyByDefault)
      el2.settingCopyByDefault.checked = state.copyByDefault;
    updateShortcutInputs(cleaned.shortcuts);
    updateApplyButtonLabel();
  }
  function updateShortcutInputs(shortcuts = getPortableSettings().shortcuts) {
    document.querySelectorAll("[data-shortcut-capture]").forEach((input) => {
      const action = input.dataset.shortcutCapture;
      input.value = shortcuts[action] || "";
      input.placeholder = "Click and press keys";
      delete input.dataset.capturing;
    });
  }
  function populateSettingsPresetSelect() {
    if (!el2.settingDefaultPreset)
      return;
    const selectedId = loadPrefs().defaultPresetId || "";
    el2.settingDefaultPreset.replaceChildren();
    const activeOption = document.createElement("option");
    activeOption.value = "";
    activeOption.textContent = "Use active preset";
    el2.settingDefaultPreset.appendChild(activeOption);
    (state.allPresets || []).forEach((preset) => {
      const option = document.createElement("option");
      option.value = preset.id;
      option.textContent = preset.name;
      el2.settingDefaultPreset.appendChild(option);
    });
    el2.settingDefaultPreset.value = selectedId;
  }
  function renderSettingsProfiles() {
    if (!el2.settingProfileList)
      return;
    const profiles = getSettingsProfiles();
    el2.settingProfileList.replaceChildren();
    if (!profiles.length) {
      const empty = document.createElement("option");
      empty.value = "";
      empty.textContent = "No saved profiles";
      el2.settingProfileList.appendChild(empty);
      el2.settingProfileList.disabled = true;
    } else {
      el2.settingProfileList.disabled = false;
      profiles.forEach((profile) => {
        const option = document.createElement("option");
        option.value = profile.id;
        option.textContent = profile.name;
        el2.settingProfileList.appendChild(option);
      });
    }
  }
  function renderSettingsFontViewer() {
    if (!el2.settingsFontList || !el2.settingsMissingFontList)
      return;
    const query = String(el2.settingFontSearch ? el2.settingFontSearch.value : "").trim().toLowerCase();
    const fonts = (state.deviceFonts || []).filter((font) => `${font.label || ""} ${font.family || ""} ${font.postScript || ""}`.toLowerCase().includes(query));
    el2.settingsFontList.replaceChildren();
    if (!fonts.length) {
      const empty = document.createElement("p");
      empty.className = "settings-font-empty";
      empty.textContent = query ? "No installed fonts match this filter." : "No installed fonts are available.";
      el2.settingsFontList.appendChild(empty);
    }
    fonts.slice(0, 250).forEach((font) => {
      const row = document.createElement("div");
      row.className = "settings-font-row";
      const label = document.createElement("strong");
      label.textContent = font.label || font.family || "Unknown font";
      const postScript = document.createElement("small");
      postScript.textContent = font.postScript || "";
      row.append(label, postScript);
      el2.settingsFontList.appendChild(row);
    });
    const missing = state.fontCheckResult && state.fontCheckResult.missing || [];
    el2.settingsMissingFontList.replaceChildren();
    if (!missing.length) {
      const empty = document.createElement("p");
      empty.className = "settings-font-empty";
      empty.textContent = state.fontCheckResult && state.fontCheckResult.error ? "Font status is unavailable until Photoshop can be reached." : "No missing preset fonts detected.";
      el2.settingsMissingFontList.appendChild(empty);
    } else {
      missing.forEach((font) => {
        const row = document.createElement("div");
        row.className = "settings-font-row";
        const label = document.createElement("strong");
        label.textContent = font.family || font.postScript || "Unknown font";
        const postScript = document.createElement("small");
        postScript.textContent = font.postScript || "";
        row.append(label, postScript);
        el2.settingsMissingFontList.appendChild(row);
      });
    }
    if (el2.settingsFontStatus) {
      const error = state.fontCheckResult && state.fontCheckResult.error;
      el2.settingsFontStatus.textContent = error ? `Font inventory unavailable: ${error}` : state.fontCheckDone ? `${state.deviceFonts.length} installed font face(s)${fonts.length > 250 ? `; showing 250 of ${fonts.length} matches` : ""}.` : hasHost() ? "Font inventory has not been checked yet." : "Open TeksT in Photoshop and refresh to read the installed font inventory.";
    }
  }
  function normalizeShortcutEvent(event) {
    const key = event.key;
    if (!key || ["Control", "Shift", "Alt", "Meta"].includes(key))
      return "";
    const parts = [];
    if (event.ctrlKey)
      parts.push("Ctrl");
    if (event.altKey)
      parts.push("Alt");
    if (event.shiftKey)
      parts.push("Shift");
    if (event.metaKey)
      parts.push("Meta");
    const normalizedKey = key.length === 1 ? key.toUpperCase() : key;
    parts.push(normalizedKey);
    return parts.join("+");
  }
  function parsePresetTags(value) {
    const seen = new Set;
    return String(value || "").split(/[,;\n]/).map((tag) => tag.trim().slice(0, 32)).filter((tag) => {
      const key = tag.toLowerCase();
      if (!key || seen.has(key))
        return false;
      seen.add(key);
      return true;
    }).slice(0, 20);
  }
  function saveSettingsShortcut(action, shortcut) {
    const preferences = loadPrefs();
    const settings = getPortableSettings(preferences);
    const conflict = Object.keys(settings.shortcuts).find((key) => key !== action && shortcut && settings.shortcuts[key] === shortcut);
    if (conflict) {
      updateShortcutInputs(settings.shortcuts);
      showToast("That shortcut is already assigned to another TeksT action.", "error");
      return;
    }
    settings.shortcuts[action] = shortcut;
    savePrefs({ ...preferences, ...settings });
    updateShortcutInputs(settings.shortcuts);
    showToast(shortcut ? `Shortcut saved: ${shortcut}` : "Shortcut cleared.", "success");
  }
  function runSettingsShortcut(action) {
    if (action === "focusSearch" && el2.presetSearch) {
      el2.presetSearch.focus();
    } else if (action === "openSettings") {
      openFooterInfo("settings");
    } else if (action === "sync") {
      refreshPhotoshopStatus();
    } else if (action === "apply") {
      applyToLayers({ createCopy: state.copyByDefault, multi: state.multiSelectApply });
    }
  }
  function applySettingsProfile() {
    const profile = getSettingsProfiles().find((item) => item.id === (el2.settingProfileList && el2.settingProfileList.value));
    if (!profile) {
      showToast("Choose a saved settings profile first.", "error");
      return;
    }
    applyPortableSettings(profile.settings);
    renderSettingsProfiles();
    showToast(`Applied "${profile.name}".`, "success");
  }
  function saveSettingsProfile() {
    const name = String(el2.settingProfileName ? el2.settingProfileName.value : "").trim();
    if (!name) {
      showToast("Enter a name for this settings profile.", "error");
      return;
    }
    const preferences = loadPrefs();
    const profiles = getSettingsProfiles(preferences);
    const existing = profiles.find((profile) => profile.name.toLowerCase() === name.toLowerCase());
    const profile = {
      id: existing ? existing.id : `profile-${Date.now()}`,
      name: name.slice(0, 48),
      settings: getPortableSettings(preferences)
    };
    const next = existing ? profiles.map((item) => item.id === existing.id ? profile : item) : [...profiles, profile];
    if (next.length > 20) {
      showToast("A maximum of 20 settings profiles can be saved.", "error");
      return;
    }
    savePrefs({ ...preferences, settingsProfiles: next });
    renderSettingsProfiles();
    if (el2.settingProfileList)
      el2.settingProfileList.value = profile.id;
    showToast(`Saved "${profile.name}".`, "success");
  }
  function deleteSettingsProfile() {
    const preferences = loadPrefs();
    const profiles = getSettingsProfiles(preferences);
    const selectedId = el2.settingProfileList && el2.settingProfileList.value;
    if (!selectedId || !profiles.some((profile) => profile.id === selectedId)) {
      showToast("Choose a settings profile to delete.", "error");
      return;
    }
    savePrefs({
      ...preferences,
      settingsProfiles: profiles.filter((profile) => profile.id !== selectedId)
    });
    renderSettingsProfiles();
    showToast("Settings profile deleted.", "success");
  }
  function buildSettingsBackup() {
    return {
      format: "tekst-settings",
      version: SETTINGS_BACKUP_VERSION,
      settings: getPortableSettings(),
      profiles: getSettingsProfiles()
    };
  }
  function validatePortableSettings(settings) {
    const booleanKeys = ["autoSyncSelection", "multiSelectApply", "autoApplyPreset", "compactFooter", "showPreview", "copyByDefault"];
    booleanKeys.forEach((key) => {
      if (Object.prototype.hasOwnProperty.call(settings, key) && typeof settings[key] !== "boolean") {
        throw new Error(`The settings backup contains an invalid "${key}" value.`);
      }
    });
    if (settings.appearanceTheme !== undefined && !SETTINGS_THEMES.includes(settings.appearanceTheme)) {
      throw new Error("The settings backup contains an invalid appearance theme.");
    }
    if (settings.previewHeight !== undefined && (!Number.isInteger(settings.previewHeight) || settings.previewHeight < PREVIEW_HEIGHT_MIN || settings.previewHeight > PREVIEW_HEIGHT_MAX || (settings.previewHeight - PREVIEW_HEIGHT_MIN) % PREVIEW_HEIGHT_STEP !== 0)) {
      throw new Error("The settings backup contains an invalid preview height.");
    }
    if (settings.defaultSampleText !== undefined && (typeof settings.defaultSampleText !== "string" || settings.defaultSampleText.length > 160)) {
      throw new Error("The settings backup has invalid default preview text.");
    }
    if (settings.defaultPresetTags !== undefined && (!Array.isArray(settings.defaultPresetTags) || settings.defaultPresetTags.length > 20 || settings.defaultPresetTags.some((tag) => typeof tag !== "string" || tag.length > 32))) {
      throw new Error("The settings backup has invalid preset tags.");
    }
    if (settings.defaultPresetId !== undefined && (typeof settings.defaultPresetId !== "string" || settings.defaultPresetId.length > 120)) {
      throw new Error("The settings backup has an invalid default preset.");
    }
    if (settings.shortcuts !== undefined) {
      if (!settings.shortcuts || typeof settings.shortcuts !== "object" || Array.isArray(settings.shortcuts)) {
        throw new Error("The settings backup has invalid keyboard shortcuts.");
      }
      Object.keys(DEFAULT_SETTINGS_SHORTCUTS).forEach((action) => {
        const shortcut = settings.shortcuts[action];
        if (shortcut !== undefined && (typeof shortcut !== "string" || shortcut.length > 32)) {
          throw new Error("The settings backup has an invalid keyboard shortcut.");
        }
      });
    }
  }
  async function exportSettingsBackup() {
    try {
      const payload = JSON.stringify(buildSettingsBackup(), null, 2);
      if (getPresetShareByteSize(payload) > SETTINGS_BACKUP_MAX_BYTES) {
        throw new Error("Settings backup exceeds the 1 MB limit.");
      }
      if (hasHost()) {
        const saved = await savePresetFileOnHost(payload, "TeksT-Settings.json");
        if (!saved || !saved.saved)
          return;
        showToast(`Settings exported to "${saved.name}".`, "success");
        return;
      }
      const blob = new Blob([payload], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "TeksT-Settings.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast("Settings backup downloaded.", "success");
    } catch (error) {
      showToast(error && error.message ? error.message : "Could not export settings.", "error");
    }
  }
  function importSettingsBackup(raw) {
    if (typeof raw !== "string" || getPresetShareByteSize(raw) > SETTINGS_BACKUP_MAX_BYTES) {
      throw new Error("Settings backup must be smaller than 1 MB.");
    }
    let backup;
    try {
      backup = JSON.parse(raw);
    } catch (_) {
      throw new Error("The selected file is not valid JSON.");
    }
    if (!backup || backup.format !== "tekst-settings" || backup.version !== SETTINGS_BACKUP_VERSION) {
      throw new Error("This is not a supported TeksT settings backup.");
    }
    if (!backup.settings || typeof backup.settings !== "object" || Array.isArray(backup.settings)) {
      throw new Error("The settings backup is missing its settings object.");
    }
    validatePortableSettings(backup.settings);
    if (backup.profiles !== undefined && !Array.isArray(backup.profiles)) {
      throw new Error("The settings backup has an invalid profiles list.");
    }
    if ((backup.profiles || []).length > 20) {
      throw new Error("Settings backups can contain at most 20 profiles.");
    }
    const profileIds = new Set;
    const profileNames = new Set;
    const profiles = (backup.profiles || []).map((profile) => {
      if (!profile || typeof profile.name !== "string" || !profile.name.trim() || typeof profile.id !== "string" || !profile.settings || typeof profile.settings !== "object" || Array.isArray(profile.settings)) {
        throw new Error("The settings backup contains an invalid profile.");
      }
      validatePortableSettings(profile.settings);
      const id = profile.id.slice(0, 80);
      const name = profile.name.trim().slice(0, 48);
      if (profileIds.has(id) || profileNames.has(name.toLowerCase())) {
        throw new Error("Settings profile names and IDs must be unique.");
      }
      profileIds.add(id);
      profileNames.add(name.toLowerCase());
      return {
        id,
        name,
        settings: getPortableSettings(profile.settings)
      };
    });
    const cleaned = getPortableSettings(backup.settings);
    const preferences = loadPrefs();
    savePrefs({ ...preferences, ...cleaned, settingsProfiles: profiles });
    applyPortableSettings(cleaned, { save: false });
    renderSettingsProfiles();
    populateSettingsPresetSelect();
    showToast("Settings imported successfully.", "success");
  }
  function readSettingsFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || file.size > SETTINGS_BACKUP_MAX_BYTES) {
        reject(new Error("Settings backup must be smaller than 1 MB."));
        return;
      }
      const reader = new FileReader;
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Could not read the selected settings file."));
      reader.readAsText(file);
    });
  }
  async function importSettingsFromFile() {
    try {
      if (hasHost()) {
        const picked = await openPresetFileFromHost();
        if (!picked)
          return;
        importSettingsBackup(picked.raw);
        return;
      }
      if (el2.settingsImportFile)
        el2.settingsImportFile.click();
    } catch (error) {
      showToast(error && error.message ? error.message : "Could not import settings.", "error");
    }
  }
  function setFooterMode(mode, value) {
    if (mode === "autoSyncSelection") {
      state.autoSyncSelection = value;
      if (!value && state.statusRefreshTimer) {
        clearTimeout(state.statusRefreshTimer);
        state.statusRefreshTimer = null;
      }
      if (value)
        refreshPhotoshopStatus();
    } else if (mode === "multiSelectApply") {
      state.multiSelectApply = value;
    } else if (mode === "autoApplyPreset") {
      state.autoApplyPreset = value;
    }
    saveFooterPreference(mode, value);
    updateFooterModes();
  }
  function openFooterInfo(view) {
    if (!el2.footerInfoModal)
      return;
    const isSettings = view === "settings";
    state.footerInfoReturnFocus = isSettings ? el2.footerSettings : el2.footerHelp;
    if (el2.footerInfoTitle)
      el2.footerInfoTitle.textContent = isSettings ? "TeksT Settings" : "TeksT Help";
    if (el2.footerHelpContent)
      el2.footerHelpContent.classList.toggle("hidden", isSettings);
    if (el2.footerSettingsContent)
      el2.footerSettingsContent.classList.toggle("hidden", !isSettings);
    if (el2.footerSettingsSearchWrap)
      el2.footerSettingsSearchWrap.classList.toggle("hidden", !isSettings);
    if (isSettings) {
      applyPortableSettings(getPortableSettings());
      populateSettingsPresetSelect();
      renderSettingsProfiles();
      renderSettingsFontViewer();
      if (el2.footerSettingsSearch)
        el2.footerSettingsSearch.value = "";
      const savedTab = loadPrefs().lastSettingsTab;
      setFooterSettingsTab(["shortcuts", "appearance", "fonts", "ai"].includes(savedTab) ? savedTab : "shortcuts");
    }
    el2.footerInfoModal.classList.remove("hidden");
    if (el2.footerInfoClose)
      el2.footerInfoClose.focus();
  }
  function filterFooterSettings() {
    const activePanel = document.querySelector(`[data-footer-settings-panel="${state.footerSettingsTab}"]`);
    if (!activePanel)
      return;
    const query = String(el2.footerSettingsSearch ? el2.footerSettingsSearch.value : "").trim().toLowerCase();
    let visibleCount = 0;
    activePanel.querySelectorAll("[data-footer-setting]").forEach((row) => {
      const matches = !query || row.textContent.toLowerCase().includes(query);
      row.classList.toggle("hidden", !matches);
      if (matches)
        visibleCount += 1;
    });
    const empty = document.getElementById("footer-settings-empty");
    if (empty)
      empty.classList.toggle("hidden", !query || visibleCount > 0);
  }
  function setFooterSettingsTab(tab) {
    if (!document.querySelector(`[data-footer-settings-panel="${tab}"]`))
      return;
    state.footerSettingsTab = tab;
    saveFooterPreference("lastSettingsTab", tab);
    if (el2.footerSettingsSearchWrap) {
      el2.footerSettingsSearchWrap.classList.toggle("hidden", tab === "fonts" || tab === "ai");
    }
    document.querySelectorAll("[data-footer-settings-tab]").forEach((button) => {
      const active = button.dataset.footerSettingsTab === tab;
      button.classList.toggle("settings-tab--active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
    });
    document.querySelectorAll("[data-footer-settings-panel]").forEach((panel) => {
      panel.classList.toggle("hidden", panel.dataset.footerSettingsPanel !== tab);
    });
    filterFooterSettings();
    if (tab === "fonts") {
      initFontFinderUI();
      loadFontFinder();
    }
  }
  function initAiStyleGenerator() {
    initAiPromptBuilder();
  }
  function closeFooterInfo() {
    if (!el2.footerInfoModal || el2.footerInfoModal.classList.contains("hidden"))
      return;
    el2.footerInfoModal.classList.add("hidden");
    const returnFocus = state.footerInfoReturnFocus;
    state.footerInfoReturnFocus = null;
    if (returnFocus && typeof returnFocus.focus === "function")
      returnFocus.focus();
  }
  function getMenuFolder() {
    if (!state.menuFolderId)
      return null;
    return getFolderList().find((folder) => folder.id === state.menuFolderId) || null;
  }
  function openFolderModal() {
    if (!el2.folderModal)
      return;
    if (state.viewMode !== "library")
      setViewMode("library");
    el2.folderModal.classList.remove("hidden");
    if (el2.folderNameInput)
      el2.folderNameInput.value = "";
  }
  function closeFolderModal() {
    if (el2.folderModal)
      el2.folderModal.classList.add("hidden");
  }
  function submitFolderModal() {
    const value = el2.folderNameInput ? el2.folderNameInput.value : "";
    const folder = addFolder(value);
    if (folder)
      closeFolderModal();
  }
  function addFolder(rawName) {
    const label = String(rawName || "").trim();
    if (!label) {
      showToast("Folder name is required.", "error");
      return null;
    }
    const duplicate = getFolderList().some((folder) => folder.label.toLowerCase() === label.toLowerCase());
    if (duplicate) {
      showToast("A folder with that name already exists.", "error");
      return null;
    }
    const folder = { id: `folder-${Date.now()}`, label, isCustom: true };
    state.customFolders = [...state.customFolders, folder];
    saveCustomFolders(state.customFolders);
    state.openFolders.add(folder.id);
    renderPresetFolders();
    showToast(`Folder "${label}" added.`, "success");
    return folder;
  }
  function addPresetToFolder(folder) {
    try {
      const preferences = loadPrefs();
      const base = state.allPresets.find((preset) => preset.id === preferences.defaultPresetId) || state.activeConfig || state.allPresets[0];
      if (!base) {
        showToast("No preset available to duplicate.", "error");
        return;
      }
      const config = __clone2(base);
      if (preferences.defaultSampleText)
        config.sampleText = preferences.defaultSampleText;
      if (Array.isArray(preferences.defaultPresetTags) && preferences.defaultPresetTags.length) {
        config.tags = preferences.defaultPresetTags.slice();
      }
      const created = saveNewPreset(`${base.name} Copy`, folder.id, config);
      clearThumbCache();
      state.allPresets = getAllPresets(state.builtInPresets);
      state.libraryDirty = true;
      state.openFolders.add(folder.id);
      selectPreset(created, { rerender: false });
      state.editorMode = "add";
      setViewMode("editor");
      showToast(`Preset added to "${folder.label}".`, "success");
      setTimeout(() => {
        try {
          if (el2.editName) {
            el2.editName.focus();
            el2.editName.select();
          }
        } catch (_) {}
      }, 80);
    } catch (err) {
      showToast(err.message || "Could not add preset.", "error");
    }
  }
  function readPresetShareFile() {
    if (hasHost()) {
      return openPresetFileFromHost().then((picked) => {
        if (!picked)
          return null;
        if (getPresetShareByteSize(picked.raw) > MAX_PRESET_SHARE_BYTES) {
          throw new Error("Preset file exceeds the 5 MB import limit.");
        }
        return picked;
      });
    }
    return new Promise((resolve, reject) => {
      try {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = ".json,.tekSt,application/json";
        input.style.display = "none";
        document.body.appendChild(input);
        input.addEventListener("change", () => {
          const file = input.files && input.files[0];
          if (!file) {
            if (input.parentNode)
              input.parentNode.removeChild(input);
            resolve(null);
            return;
          }
          if (file.size > MAX_PRESET_SHARE_BYTES) {
            if (input.parentNode)
              input.parentNode.removeChild(input);
            reject(new Error("Preset file exceeds the 5 MB import limit."));
            return;
          }
          const reader = new FileReader;
          reader.onload = () => {
            if (input.parentNode)
              input.parentNode.removeChild(input);
            resolve({ raw: String(reader.result || ""), name: file.name || "preset file" });
          };
          reader.onerror = () => {
            if (input.parentNode)
              input.parentNode.removeChild(input);
            reject(new Error("Could not read the selected preset file."));
          };
          reader.readAsText(file);
        });
        input.click();
      } catch (err) {
        reject(err);
      }
    });
  }
  function closePresetSharingModal() {
    if (el2.shareModal)
      el2.shareModal.classList.add("hidden");
    if (el2.shareImportList)
      el2.shareImportList.classList.remove("hidden");
    const preview = document.querySelector(".preset-sharing-preview");
    if (preview)
      preview.classList.remove("hidden");
    if (el2.shareConflict)
      el2.shareConflict.classList.add("hidden");
    if (el2.shareExportOptions)
      el2.shareExportOptions.classList.add("hidden");
    const previewActions = document.getElementById("preset-sharing-preview-actions");
    const conflictActions = document.getElementById("preset-sharing-conflict-actions");
    if (previewActions)
      previewActions.classList.remove("hidden");
    if (conflictActions)
      conflictActions.classList.add("hidden");
    state.pendingShareImport = null;
    if (state.pendingShareExport) {
      const pending = state.pendingShareExport;
      state.pendingShareExport = null;
      pending.resolve(null);
    }
  }
  function requestShareExportAuthor(presets) {
    return new Promise((resolve) => {
      state.pendingShareImport = null;
      state.pendingShareExport = { resolve };
      if (el2.shareModalTitle)
        el2.shareModalTitle.textContent = "Export presets";
      if (el2.shareModalMessage) {
        el2.shareModalMessage.textContent = `${presets.length} preset${presets.length === 1 ? "" : "s"} ready. ` + "Add author information before choosing where to save the JSON file.";
        el2.shareModalMessage.classList.remove("is-warning");
      }
      if (el2.shareImportList) {
        el2.shareImportList.classList.add("hidden");
        el2.shareImportList.textContent = "";
      }
      const preview = document.querySelector(".preset-sharing-preview");
      if (preview)
        preview.classList.add("hidden");
      if (el2.shareConflict)
        el2.shareConflict.classList.add("hidden");
      if (el2.shareExportOptions)
        el2.shareExportOptions.classList.remove("hidden");
      if (el2.shareExportAuthor)
        el2.shareExportAuthor.value = "";
      const previewActions = document.getElementById("preset-sharing-preview-actions");
      const conflictActions = document.getElementById("preset-sharing-conflict-actions");
      if (previewActions)
        previewActions.classList.remove("hidden");
      if (conflictActions)
        conflictActions.classList.add("hidden");
      const button = document.getElementById("btn-share-import");
      if (button) {
        button.textContent = "Continue to Save";
        button.disabled = false;
      }
      if (el2.shareModal)
        el2.shareModal.classList.remove("hidden");
    });
  }
  function submitPresetSharingAction() {
    if (state.pendingShareExport) {
      const pending = state.pendingShareExport;
      const author = String(el2.shareExportAuthor ? el2.shareExportAuthor.value : "").trim();
      if (author.length > 100) {
        showToast("Author name must be 100 characters or fewer.", "error");
        return;
      }
      state.pendingShareExport = null;
      closePresetSharingModal();
      pending.resolve(author || "TeksT User");
      return;
    }
    beginPresetImport();
  }
  function describeSharedPreset(record) {
    const preset = record.preset;
    const strokeCount = preset.stroke && preset.stroke.enabled ? preset.stroke.multiStroke ? 2 : 1 : 0;
    const effects = preset.effects && typeof preset.effects === "object" ? Object.keys(preset.effects).filter((key) => preset.effects[key] && preset.effects[key].enabled) : [];
    const shadows = preset.shadow && typeof preset.shadow === "object" ? Object.keys(preset.shadow).filter((key) => preset.shadow[key] && preset.shadow[key].enabled) : [];
    return [
      `Folder: ${preset.category}`,
      `Fill: ${preset.fill && preset.fill.type || "unknown"}`,
      `Warp: ${preset.warp && preset.warp.style || "none"}`,
      `Strokes: ${strokeCount}`,
      `Shadows: ${shadows.length ? shadows.join(", ") : "none"}`,
      `Effects: ${effects.length ? effects.join(", ") : "none"}`,
      `Author: ${record.metadata.author}`,
      `Version: ${record.metadata.version}`,
      `Created: ${record.metadata.createdAt}${record.metadata.createdAtEstimated ? " (estimated)" : ""}`,
      `Exported: ${record.metadata.exportedAt}`
    ].join(`
`);
  }
  function renderSharedPresetPreview(index) {
    const pending = state.pendingShareImport;
    if (!pending || !pending.records[index])
      return;
    pending.previewIndex = index;
    const record = pending.records[index];
    if (el2.sharePreviewName)
      el2.sharePreviewName.textContent = record.preset.name;
    if (el2.sharePreviewMeta) {
      el2.sharePreviewMeta.textContent = `${record.metadata.author} · ${record.metadata.version}`;
    }
    if (el2.sharePreviewDetails)
      el2.sharePreviewDetails.textContent = describeSharedPreset(record);
    if (el2.sharePreviewCanvas) {
      try {
        renderLivePreview(el2.sharePreviewCanvas, record.preset, record.preset.sampleText || record.preset.name, 24);
      } catch (err) {
        console.warn("TeksT: preset preview could not be rendered:", err);
        el2.sharePreviewCanvas.textContent = record.preset.sampleText || record.preset.name;
      }
    }
    if (el2.shareImportList) {
      el2.shareImportList.querySelectorAll("[data-share-preview-index]").forEach((row) => {
        row.classList.toggle("is-selected", Number(row.dataset.sharePreviewIndex) === index);
      });
    }
  }
  function updateShareImportButton() {
    if (!el2.shareModal)
      return;
    const checked = el2.shareImportList ? el2.shareImportList.querySelectorAll("input[data-share-import-index]:checked").length : 0;
    const button = document.getElementById("btn-share-import");
    if (button) {
      button.textContent = `Import ${checked} preset${checked === 1 ? "" : "s"}`;
      button.disabled = checked === 0;
    }
  }
  function openPresetSharePreview(parsed, fileName, targetFolder) {
    state.pendingShareExport = null;
    const records = parsed.records.map((record) => {
      const preset = __clone2(record.preset);
      if (parsed.isLegacy && targetFolder)
        preset.category = targetFolder.id;
      validatePresetSchema(preset);
      return { preset, metadata: { ...record.metadata } };
    });
    state.pendingShareImport = {
      records,
      fileName,
      parsed,
      targetFolder,
      previewIndex: 0,
      plans: null,
      planIndex: 0,
      usedIds: null,
      importedCount: 0,
      skippedCount: 0
    };
    if (el2.shareModalTitle)
      el2.shareModalTitle.textContent = "Import presets";
    if (el2.shareModalMessage) {
      const warnings = [];
      if (parsed.isNewerFormat)
        warnings.push("This file uses a newer sharing format.");
      if (parsed.isNewerPlugin)
        warnings.push(`Created with newer TeksT version ${parsed.pluginVersion}.`);
      if (parsed.hasUnrecognizedVersion)
        warnings.push("The source TeksT version could not be compared.");
      el2.shareModalMessage.textContent = `${fileName} · ${records.length} preset${records.length === 1 ? "" : "s"}. ` + (warnings.length ? `${warnings.join(" ")} Unknown properties will be retained; continue only if you trust this file.` : "Review the preset details, then choose which presets to import.");
      el2.shareModalMessage.classList.toggle("is-warning", warnings.length > 0);
    }
    if (el2.shareConflict)
      el2.shareConflict.classList.add("hidden");
    if (el2.shareExportOptions)
      el2.shareExportOptions.classList.add("hidden");
    const previewActions = document.getElementById("preset-sharing-preview-actions");
    const conflictActions = document.getElementById("preset-sharing-conflict-actions");
    if (previewActions)
      previewActions.classList.remove("hidden");
    if (conflictActions)
      conflictActions.classList.add("hidden");
    if (el2.shareImportList)
      el2.shareImportList.classList.remove("hidden");
    const preview = document.querySelector(".preset-sharing-preview");
    if (preview)
      preview.classList.remove("hidden");
    if (el2.shareImportList) {
      el2.shareImportList.textContent = "";
      records.forEach((record, index) => {
        const row = document.createElement("div");
        row.className = "preset-sharing-row";
        row.dataset.sharePreviewIndex = String(index);
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = true;
        checkbox.dataset.shareImportIndex = String(index);
        checkbox.setAttribute("aria-label", `Import ${record.preset.name}`);
        checkbox.addEventListener("change", updateShareImportButton);
        const select = document.createElement("button");
        select.type = "button";
        select.className = "preset-sharing-row-select";
        select.textContent = record.preset.name;
        select.addEventListener("click", () => renderSharedPresetPreview(index));
        row.appendChild(checkbox);
        row.appendChild(select);
        el2.shareImportList.appendChild(row);
      });
    }
    if (el2.shareModal)
      el2.shareModal.classList.remove("hidden");
    updateShareImportButton();
    renderSharedPresetPreview(0);
  }
  async function importPresetFile(targetFolder) {
    try {
      const file = await readPresetShareFile();
      if (!file)
        return;
      const parsed = parsePresetShareFile(file.raw);
      openPresetSharePreview(parsed, file.name, targetFolder || null);
    } catch (err) {
      showToast(err && err.message ? err.message : "Import failed.", "error");
    }
  }
  function attachShareMetadata(preset, metadata) {
    const copy = __clone2(preset);
    const previous = copy.tekStSharing && typeof copy.tekStSharing === "object" ? copy.tekStSharing : {};
    const hasPreviousDate = Boolean(previous.createdAt && previous.createdAt !== "Date not recorded");
    copy.tekStSharing = {
      ...previous,
      author: previous.author || metadata.author,
      version: previous.version || metadata.version,
      createdAt: hasPreviousDate ? previous.createdAt : metadata.createdAt,
      createdAtEstimated: hasPreviousDate ? previous.createdAtEstimated === true : metadata.createdAtEstimated
    };
    return copy;
  }
  function beginPresetImport() {
    const pending = state.pendingShareImport;
    if (!pending || !el2.shareImportList)
      return;
    const selected = Array.from(el2.shareImportList.querySelectorAll("input[data-share-import-index]:checked")).map((input) => pending.records[Number(input.dataset.shareImportIndex)]).filter(Boolean);
    if (selected.length === 0) {
      showToast("Select at least one preset to import.", "error");
      return;
    }
    const existingById = new Map;
    (state.builtInPresets || []).forEach((preset) => existingById.set(preset.id, preset));
    (state.allPresets || []).forEach((preset) => existingById.set(preset.id, preset));
    const usedIds = new Set(existingById.keys());
    const plans = selected.map((record) => ({
      record,
      existing: existingById.get(record.preset.id) || null,
      preset: null,
      replace: false
    }));
    pending.plans = plans;
    pending.planIndex = 0;
    pending.usedIds = usedIds;
    pending.importedCount = 0;
    pending.skippedCount = 0;
    continuePresetImport();
  }
  function continuePresetImport() {
    const pending = state.pendingShareImport;
    if (!pending || !pending.plans)
      return;
    while (pending.planIndex < pending.plans.length) {
      const plan = pending.plans[pending.planIndex];
      if (plan.existing) {
        showPresetConflict(plan);
        return;
      }
      plan.preset = attachShareMetadata(plan.record.preset, plan.record.metadata);
      pending.usedIds.add(plan.preset.id);
      pending.planIndex += 1;
    }
    commitPresetImport();
  }
  function showPresetConflict(plan) {
    if (el2.shareModalTitle)
      el2.shareModalTitle.textContent = "Preset already exists";
    if (el2.shareModalMessage) {
      el2.shareModalMessage.textContent = "Choose how to handle this matching preset identity.";
      el2.shareModalMessage.classList.remove("is-warning");
    }
    if (el2.shareConflictMessage) {
      el2.shareConflictMessage.textContent = `"${plan.record.preset.name}" matches existing preset "${plan.existing.name}" (ID: ${plan.record.preset.id}).`;
    }
    if (el2.shareRenameInput) {
      el2.shareRenameInput.value = `${plan.record.preset.name} (Imported)`.slice(0, 200);
    }
    if (el2.shareImportList)
      el2.shareImportList.classList.add("hidden");
    const preview = document.querySelector(".preset-sharing-preview");
    if (preview)
      preview.classList.add("hidden");
    if (el2.shareConflict)
      el2.shareConflict.classList.remove("hidden");
    const previewActions = document.getElementById("preset-sharing-preview-actions");
    const conflictActions = document.getElementById("preset-sharing-conflict-actions");
    if (previewActions)
      previewActions.classList.add("hidden");
    if (conflictActions)
      conflictActions.classList.remove("hidden");
    document.querySelectorAll("[data-share-resolution]").forEach((button) => {
      button.disabled = false;
    });
  }
  function resolvePresetConflict(resolution) {
    const pending = state.pendingShareImport;
    if (!pending || !pending.plans)
      return;
    const plan = pending.plans[pending.planIndex];
    if (!plan || !plan.existing)
      return;
    try {
      const preset = createImportResolution(plan.record.preset, resolution, el2.shareRenameInput ? el2.shareRenameInput.value : "", pending.usedIds);
      if (!preset) {
        pending.skippedCount += 1;
      } else {
        plan.preset = attachShareMetadata(preset, plan.record.metadata);
        plan.replace = resolution === "replace";
        pending.usedIds.add(plan.preset.id);
        pending.importedCount += 1;
      }
      pending.planIndex += 1;
      if (el2.shareConflict)
        el2.shareConflict.classList.add("hidden");
      if (el2.shareImportList)
        el2.shareImportList.classList.remove("hidden");
      const preview = document.querySelector(".preset-sharing-preview");
      if (preview)
        preview.classList.remove("hidden");
      const previewActions = document.getElementById("preset-sharing-preview-actions");
      const conflictActions = document.getElementById("preset-sharing-conflict-actions");
      if (previewActions)
        previewActions.classList.remove("hidden");
      if (conflictActions)
        conflictActions.classList.add("hidden");
      continuePresetImport();
    } catch (err) {
      showToast(err && err.message ? err.message : "Could not resolve preset conflict.", "error");
    }
  }
  function ensureImportedPresetFolders(presets) {
    const known = new Set([...FOLDER_DEFS.map((folder) => folder.id), ...state.customFolders.map((folder) => folder.id)]);
    const additions = [];
    for (const preset of presets) {
      const id = preset.category;
      if (id === FAVORITES_FOLDER_ID)
        continue;
      const builtInFolder = FOLDER_DEFS.find((folder) => folderContainsCategory(folder, id));
      if (builtInFolder) {
        state.hiddenFolders.delete(builtInFolder.id);
        continue;
      }
      if (!known.has(id)) {
        known.add(id);
        additions.push({ id, label: id, isCustom: true });
      }
      if (state.hiddenFolders.has(id) && FOLDER_DEFS.some((folder) => folder.id === id)) {
        state.hiddenFolders.delete(id);
      }
    }
    if (additions.length) {
      state.customFolders = [...state.customFolders, ...additions];
      saveCustomFolders(state.customFolders);
    }
    saveHiddenFolders(Array.from(state.hiddenFolders));
  }
  function commitPresetImport() {
    const pending = state.pendingShareImport;
    if (!pending || !pending.plans)
      return;
    const changes = pending.plans.filter((plan) => plan.preset).map((plan) => ({ preset: plan.preset, replace: plan.replace }));
    if (changes.length === 0) {
      closePresetSharingModal();
      showToast(`Import skipped ${pending.skippedCount} preset(s); nothing was changed.`, "info");
      return;
    }
    try {
      changes.forEach((change) => validatePresetSchema(change.preset));
      ensureImportedPresetFolders(changes.map((change) => change.preset));
      applyImportedPresetChanges(changes, state.builtInPresets);
      clearThumbCache();
      cardCache.clear();
      state.allPresets = getAllPresets(state.builtInPresets);
      state.libraryDirty = true;
      state.fontDependencies = collectFontDependencies(state.allPresets);
      if (state.installedFonts && state.installedFonts.size) {
        const snapshot = Array.from(state.installedFonts).map((name) => ({
          family: name,
          name,
          postScriptName: name
        }));
        state.fontCheckResult = checkFontDependencies(state.fontDependencies, snapshot);
        state.fontCheckDone = true;
        const missingSet = new Set((state.fontCheckResult.missing || []).map((dep) => `${String(dep.family || "").toLowerCase()}|${String(dep.postScript || "").toLowerCase()}`));
        for (const dep of state.fontDependencies) {
          dep.missing = missingSet.has(`${String(dep.family || "").toLowerCase()}|${String(dep.postScript || "").toLowerCase()}`);
        }
      }
      renderPresetFolders();
      const importedCount = changes.length;
      const skippedCount = pending.skippedCount;
      const missingCount = state.fontCheckResult && state.fontCheckResult.missing ? state.fontCheckResult.missing.length : 0;
      closePresetSharingModal();
      showToast(`Imported ${importedCount} preset(s)${skippedCount ? `; skipped ${skippedCount}` : ""}${missingCount ? `; ${missingCount} font(s) missing` : ""}.`, missingCount ? "info" : "success");
    } catch (err) {
      showToast(err && err.message ? err.message : "Import failed; existing presets were not changed.", "error");
    }
  }
  async function exportPresets(presets, suggestedName) {
    if (state.shareExportBusy) {
      showToast("Finish the current preset export first.", "info");
      return;
    }
    if (!presets || presets.length === 0) {
      showToast("There are no presets to export.", "error");
      return;
    }
    state.shareExportBusy = true;
    try {
      const author = await requestShareExportAuthor(presets);
      if (author === null)
        return;
      const payload = JSON.stringify(buildPresetSharePackage(presets, {
        author,
        pluginVersion: PRESET_SHARE_PLUGIN_VERSION
      }), null, 2);
      if (getPresetShareByteSize(payload) > MAX_PRESET_SHARE_BYTES) {
        throw new Error("Export file exceeds the 5 MB sharing limit. Export fewer presets at a time.");
      }
      if (hasHost()) {
        const saved = await savePresetFileOnHost(payload, suggestedName);
        if (!saved || !saved.saved)
          return;
        showToast(`Exported ${presets.length} preset(s) to "${saved.name}".`, "success");
        return;
      }
      const blob = new Blob([payload], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = suggestedName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`Exported ${presets.length} preset(s).`, "success");
    } catch (err) {
      showToast(err && err.message ? err.message : "Export failed.", "error");
    } finally {
      state.shareExportBusy = false;
    }
  }
  async function exportFolderPresets(folder) {
    const items = state.allPresets.filter((preset) => folderContainsCategory(folder, preset.category));
    const safeName = folder.label.replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "") || "folder";
    await exportPresets(items, `TeksT-${safeName}.json`);
  }
  async function exportAllPresets() {
    await exportPresets(state.allPresets, "TeksT-All-Presets.json");
  }
  async function exportSinglePreset(preset) {
    const safeName = String(preset.name || "Preset").replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "") || "Preset";
    await exportPresets([preset], `TeksT-${safeName}.json`);
  }
  function deleteFolder(folder) {
    if (!folder || folder.id === FAVORITES_FOLDER_ID) {
      showToast("The Favorit folder cannot be deleted.", "error");
      return;
    }
    const isBuiltIn = FOLDER_DEFS.some((item) => item.id === folder.id);
    if (isBuiltIn) {
      state.hiddenFolders = new Set([...state.hiddenFolders, folder.id]);
      saveHiddenFolders(Array.from(state.hiddenFolders));
    } else {
      state.customFolders = state.customFolders.filter((item) => item.id !== folder.id);
      saveCustomFolders(state.customFolders);
    }
    state.openFolders.delete(folder.id);
    renderPresetFolders();
    showToast(`Folder "${folder.label}" deleted.`);
  }
  function setupPreviewResize() {
    const handle = el2.previewResizeHandle;
    if (!handle)
      return;
    let dragStartY = 0;
    let dragStartHeight = 0;
    let dragging = false;
    const updateHeight = (value) => {
      state.previewHeight = normalizePreviewHeight(value);
      applyAppearancePreferences();
      schedulePreviewRefresh();
    };
    const stopDragging = () => {
      if (!dragging)
        return;
      dragging = false;
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", stopDragging);
      saveFooterPreference("previewHeight", state.previewHeight);
    };
    const onMouseMove = (event) => {
      if (!dragging)
        return;
      updateHeight(dragStartHeight + event.clientY - dragStartY);
    };
    handle.addEventListener("mousedown", (event) => {
      if (event.button !== 0)
        return;
      event.preventDefault();
      dragging = true;
      dragStartY = event.clientY;
      dragStartHeight = state.previewHeight;
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", stopDragging);
    });
    handle.addEventListener("keydown", (event) => {
      let adjustment = 0;
      if (event.key === "ArrowDown" || event.key === "ArrowRight")
        adjustment = PREVIEW_HEIGHT_STEP;
      else if (event.key === "ArrowUp" || event.key === "ArrowLeft")
        adjustment = -PREVIEW_HEIGHT_STEP;
      else if (event.key === "PageDown")
        adjustment = PREVIEW_HEIGHT_STEP * 3;
      else if (event.key === "PageUp")
        adjustment = -PREVIEW_HEIGHT_STEP * 3;
      else if (event.key === "Home")
        adjustment = PREVIEW_HEIGHT_MIN - state.previewHeight;
      else if (event.key === "End")
        adjustment = PREVIEW_HEIGHT_MAX - state.previewHeight;
      else
        return;
      event.preventDefault();
      updateHeight(state.previewHeight + adjustment);
      saveFooterPreference("previewHeight", state.previewHeight);
    });
  }
  function bindEvents() {
    setupPreviewResize();
    document.addEventListener("contextmenu", (e) => {
      const target = e.target;
      const folderHeader = target && typeof target.closest === "function" && target.closest("#preset-folders [data-folder-id] > [role='button']");
      if (!folderHeader)
        e.preventDefault();
    });
    document.querySelectorAll(".color-field").forEach((field) => {
      const input = field.querySelector("input");
      const chip = field.querySelector(".color-chip");
      if (!input || !chip)
        return;
      const syncChip = () => {
        chip.style.backgroundColor = input.value;
      };
      input.addEventListener("input", syncChip);
      input.addEventListener("change", syncChip);
      syncChip();
    });
    document.querySelectorAll("[data-subtab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.subtab;
        document.querySelectorAll("[data-subtab]").forEach((b) => {
          const selected = b === btn;
          b.classList.toggle("is-active", selected);
          b.setAttribute("aria-selected", selected ? "true" : "false");
          b.setAttribute("tabindex", selected ? "0" : "-1");
        });
        document.querySelectorAll(".subtab-panel").forEach((p) => {
          const active = p.id === `subtab-${target}`;
          p.classList.toggle("is-active", active);
          p.classList.toggle("hidden", !active);
        });
      });
    });
    el2.presetSearch.addEventListener("input", (e) => {
      state.query = e.target.value;
      scheduleLibraryRender();
    });
    const clearSearchBtn = document.getElementById("btn-clear-search");
    if (clearSearchBtn) {
      clearSearchBtn.addEventListener("click", () => {
        if (!el2.presetSearch)
          return;
        el2.presetSearch.value = "";
        el2.presetSearch.dispatchEvent(new Event("input", { bubbles: true }));
        el2.presetSearch.focus();
      });
    }
    el2.editName.addEventListener("input", (e) => {
      state.activeConfig.name = e.target.value;
      updateEditorHeader();
    });
    for (const head of document.querySelectorAll("[data-section-toggle]")) {
      head.addEventListener("click", () => {
        const section = head.closest(".preset-section");
        if (!section)
          return;
        const open = !section.classList.contains("is-open");
        section.classList.toggle("is-open", open);
        head.setAttribute("aria-expanded", open ? "true" : "false");
        const caret = head.querySelector("[data-section-caret]");
        if (caret)
          caret.textContent = open ? "▾" : "▸";
        updatePresetSectionSummaries();
        invalidatePanelScroll();
      });
    }
    el2.editCategory.addEventListener("change", (e) => {
      state.activeConfig.category = e.target.value;
    });
    el2.editSample.addEventListener("input", (e) => {
      state.activeConfig.sampleText = e.target.value;
      const ta = e.target;
      if (!state.sampleGrowHandle) {
        state.sampleGrowHandle = nextFrame(() => {
          state.sampleGrowHandle = null;
          try {
            ta.style.height = "auto";
            ta.style.height = Math.max(2.5, ta.scrollHeight / 16) + "rem";
          } catch (_) {}
        });
      }
      schedulePreviewRefresh();
    });
    if (el2.editTags) {
      el2.editTags.addEventListener("input", (event) => {
        state.activeConfig.tags = parsePresetTags(event.target.value);
      });
    }
    document.getElementById("btn-back-library").addEventListener("click", () => {
      const libraryNeedsRender = state.libraryDirty;
      setViewMode("library");
      if (!libraryNeedsRender) {
        try {
          updatePresetSelection();
        } catch (err) {
          console.error("TeksT library refresh error:", err);
        }
      }
    });
    if (el2.btnImportPresets) {
      el2.btnImportPresets.addEventListener("click", () => importPresetFile(null));
    }
    if (el2.btnExportAllPresets) {
      el2.btnExportAllPresets.addEventListener("click", exportAllPresets);
    }
    if (el2.footerHelp)
      el2.footerHelp.addEventListener("click", () => openFooterInfo("help"));
    if (el2.footerSettings)
      el2.footerSettings.addEventListener("click", () => openFooterInfo("settings"));
    if (el2.footerInfoClose)
      el2.footerInfoClose.addEventListener("click", closeFooterInfo);
    if (el2.footerInfoModal) {
      el2.footerInfoModal.addEventListener("click", (event) => {
        if (event.target && event.target.dataset && event.target.dataset.footerInfoDismiss) {
          closeFooterInfo();
        }
      });
    }
    if (el2.footerSettingsContent) {
      el2.footerSettingsContent.addEventListener("click", (event) => {
        const tab = event.target && event.target.closest ? event.target.closest("[data-footer-settings-tab]") : null;
        if (tab) {
          setFooterSettingsTab(tab.dataset.footerSettingsTab);
          return;
        }
        const themeChoice = event.target && event.target.closest ? event.target.closest("[data-setting-theme]") : null;
        if (themeChoice && SETTINGS_THEMES.includes(themeChoice.dataset.settingTheme)) {
          state.appearanceTheme = themeChoice.dataset.settingTheme;
          saveFooterPreference("appearanceTheme", state.appearanceTheme);
          applyAppearancePreferences();
        }
      });
      el2.footerSettingsContent.addEventListener("keydown", (event) => {
        const current = event.target && event.target.closest ? event.target.closest("[data-footer-settings-tab]") : null;
        if (!current || event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End")
          return;
        const tabs = Array.from(el2.footerSettingsContent.querySelectorAll("[data-footer-settings-tab]"));
        const index = tabs.indexOf(current);
        const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
        event.preventDefault();
        tabs[nextIndex].focus();
        setFooterSettingsTab(tabs[nextIndex].dataset.footerSettingsTab);
      });
    }
    if (el2.footerSettingsSearch) {
      el2.footerSettingsSearch.addEventListener("input", filterFooterSettings);
    }
    if (el2.settingAutoSync) {
      el2.settingAutoSync.addEventListener("change", () => {
        setFooterMode("autoSyncSelection", el2.settingAutoSync.checked);
      });
    }
    if (el2.settingMultiSelect) {
      el2.settingMultiSelect.addEventListener("change", () => {
        setFooterMode("multiSelectApply", el2.settingMultiSelect.checked);
      });
    }
    if (el2.settingAutoApply) {
      el2.settingAutoApply.addEventListener("change", () => {
        setFooterMode("autoApplyPreset", el2.settingAutoApply.checked);
      });
    }
    if (el2.settingFooterCompact) {
      el2.settingFooterCompact.addEventListener("change", () => {
        state.compactFooter = el2.settingFooterCompact.checked;
        saveFooterPreference("compactFooter", state.compactFooter);
        applyFooterPreferences();
      });
    }
    if (el2.settingPreviewVisible) {
      el2.settingPreviewVisible.addEventListener("change", () => {
        state.showPreview = el2.settingPreviewVisible.checked;
        saveFooterPreference("showPreview", state.showPreview);
        applyFooterPreferences();
      });
    }
    if (el2.settingPreviewHeight) {
      el2.settingPreviewHeight.addEventListener("input", () => {
        const value = Number(el2.settingPreviewHeight.value);
        state.previewHeight = normalizePreviewHeight(value);
        saveFooterPreference("previewHeight", state.previewHeight);
        applyAppearancePreferences();
        schedulePreviewRefresh();
      });
    }
    if (el2.settingDefaultSample) {
      el2.settingDefaultSample.addEventListener("input", () => {
        saveFooterPreference("defaultSampleText", el2.settingDefaultSample.value.slice(0, 160));
      });
    }
    if (el2.settingDefaultTags) {
      el2.settingDefaultTags.addEventListener("change", () => {
        saveFooterPreference("defaultPresetTags", parsePresetTags(el2.settingDefaultTags.value));
        el2.settingDefaultTags.value = parsePresetTags(el2.settingDefaultTags.value).join(", ");
      });
    }
    if (el2.settingDefaultPreset) {
      el2.settingDefaultPreset.addEventListener("change", () => {
        saveFooterPreference("defaultPresetId", el2.settingDefaultPreset.value);
      });
    }
    if (el2.settingCopyByDefault) {
      el2.settingCopyByDefault.addEventListener("change", () => {
        state.copyByDefault = el2.settingCopyByDefault.checked;
        saveFooterPreference("copyByDefault", state.copyByDefault);
        updateApplyButtonLabel();
      });
    }
    const profileSave = document.getElementById("btn-settings-profile-save");
    const profileApply = document.getElementById("btn-settings-profile-apply");
    const profileDelete = document.getElementById("btn-settings-profile-delete");
    const settingsExport = document.getElementById("btn-settings-export");
    const settingsImport = document.getElementById("btn-settings-import");
    const settingsFontRefresh = document.getElementById("btn-settings-font-refresh");
    if (profileSave)
      profileSave.addEventListener("click", saveSettingsProfile);
    if (profileApply)
      profileApply.addEventListener("click", applySettingsProfile);
    if (profileDelete)
      profileDelete.addEventListener("click", deleteSettingsProfile);
    if (settingsExport)
      settingsExport.addEventListener("click", exportSettingsBackup);
    if (settingsImport)
      settingsImport.addEventListener("click", importSettingsFromFile);
    if (el2.settingsImportFile) {
      el2.settingsImportFile.addEventListener("change", async () => {
        const file = el2.settingsImportFile.files && el2.settingsImportFile.files[0];
        if (!file)
          return;
        try {
          importSettingsBackup(await readSettingsFile(file));
        } catch (error) {
          showToast(error && error.message ? error.message : "Could not import settings.", "error");
        } finally {
          el2.settingsImportFile.value = "";
        }
      });
    }
    if (el2.settingFontSearch) {
      el2.settingFontSearch.addEventListener("input", renderSettingsFontViewer);
    }
    if (settingsFontRefresh)
      settingsFontRefresh.addEventListener("click", runFontCheckAgain);
    document.querySelectorAll("[data-shortcut-capture]").forEach((input) => {
      input.addEventListener("focus", () => {
        input.dataset.capturing = "true";
        input.placeholder = "Press a shortcut (Esc to cancel)";
      });
      input.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          updateShortcutInputs();
          input.blur();
          return;
        }
        if (event.key === "Backspace" || event.key === "Delete") {
          event.preventDefault();
          saveSettingsShortcut(input.dataset.shortcutCapture, "");
          input.blur();
          return;
        }
        const shortcut = normalizeShortcutEvent(event);
        if (!shortcut || !event.ctrlKey && !event.altKey && !event.metaKey)
          return;
        event.preventDefault();
        saveSettingsShortcut(input.dataset.shortcutCapture, shortcut);
        input.blur();
      });
    });
    document.addEventListener("keydown", (event) => {
      if (event.defaultPrevented || event.target && event.target.dataset && event.target.dataset.shortcutCapture)
        return;
      if (event.target && event.target.closest && event.target.closest("input, textarea, select, [contenteditable='true']"))
        return;
      const shortcut = normalizeShortcutEvent(event);
      if (!shortcut)
        return;
      const configured = getPortableSettings().shortcuts;
      const action = Object.keys(configured).find((key) => configured[key] && configured[key] === shortcut);
      if (!action)
        return;
      event.preventDefault();
      runSettingsShortcut(action);
    });
    if (el2.modeAutoSync) {
      el2.modeAutoSync.addEventListener("click", () => {
        setFooterMode("autoSyncSelection", !state.autoSyncSelection);
      });
    }
    if (el2.modeAutoApply) {
      el2.modeAutoApply.addEventListener("click", () => {
        setFooterMode("autoApplyPreset", !state.autoApplyPreset);
      });
    }
    if (el2.footerMenuToggle && el2.footerMenu) {
      el2.footerMenuToggle.addEventListener("click", () => {
        if (el2.footerMenu.classList.contains("hidden")) {
          openFooterMenu();
          const firstItem = el2.footerMenu.querySelector('[role="menuitem"]');
          if (firstItem)
            firstItem.focus();
        } else {
          closeFooterMenu();
        }
      });
      el2.footerMenuToggle.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowDown")
          return;
        event.preventDefault();
        openFooterMenu();
        const firstItem = el2.footerMenu.querySelector('[role="menuitem"]');
        if (firstItem)
          firstItem.focus();
      });
      el2.footerMenu.addEventListener("click", (event) => {
        const item = event.target && event.target.closest ? event.target.closest("[data-footer-action]") : null;
        if (!item || !el2.footerMenu.contains(item))
          return;
        const action = item.dataset.footerAction;
        closeFooterMenu();
        if (action === "add-folder")
          openFolderModal();
        else if (action === "import-presets" && el2.btnImportPresets)
          el2.btnImportPresets.click();
        else if (action === "export-all" && el2.btnExportAllPresets)
          el2.btnExportAllPresets.click();
      });
      el2.footerMenu.addEventListener("keydown", (event) => {
        const items = Array.from(el2.footerMenu.querySelectorAll('[role="menuitem"]'));
        const current = items.indexOf(document.activeElement);
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          closeFooterMenu();
          el2.footerMenuToggle.focus();
          return;
        }
        if (event.key === "Enter" || event.key === " ") {
          const item = event.target && event.target.closest ? event.target.closest('[role="menuitem"]') : null;
          if (item) {
            event.preventDefault();
            item.click();
          }
          return;
        }
        let next = current;
        if (event.key === "ArrowDown")
          next = (current + 1) % items.length;
        else if (event.key === "ArrowUp")
          next = (current - 1 + items.length) % items.length;
        else if (event.key === "Home")
          next = 0;
        else if (event.key === "End")
          next = items.length - 1;
        else
          return;
        event.preventDefault();
        if (items[next])
          items[next].focus();
      });
    }
    const shareClose = document.getElementById("btn-share-close");
    const shareCancel = document.getElementById("btn-share-cancel");
    const shareImport = document.getElementById("btn-share-import");
    if (shareClose)
      shareClose.addEventListener("click", closePresetSharingModal);
    if (shareCancel)
      shareCancel.addEventListener("click", closePresetSharingModal);
    if (shareImport)
      shareImport.addEventListener("click", submitPresetSharingAction);
    if (el2.shareModal) {
      el2.shareModal.addEventListener("click", (event) => {
        if (event.target && event.target.dataset && event.target.dataset.shareDismiss) {
          closePresetSharingModal();
        }
      });
    }
    document.querySelectorAll("[data-share-resolution]").forEach((button) => {
      button.addEventListener("click", () => resolvePresetConflict(button.dataset.shareResolution));
    });
    if (el2.folderModalCancel) {
      el2.folderModalCancel.addEventListener("click", closeFolderModal);
    }
    if (el2.folderModalCreate) {
      el2.folderModalCreate.addEventListener("click", submitFolderModal);
    }
    if (el2.folderNameInput) {
      el2.folderNameInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter")
          submitFolderModal();
      });
    }
    if (el2.folderMenu) {
      el2.folderMenu.addEventListener("click", (e) => {
        let node = e.target;
        let action = null;
        while (node && node !== el2.folderMenu) {
          if (node.dataset && node.dataset.folderAction) {
            action = node.dataset.folderAction;
            break;
          }
          node = node.parentNode;
        }
        if (!action)
          return;
        const folder = getMenuFolder();
        closeFolderMenu();
        if (!folder)
          return;
        if (action === "add-preset")
          addPresetToFolder(folder);
        else if (action === "import-preset")
          importPresetFile(folder);
        else if (action === "export-preset")
          exportFolderPresets(folder);
        else if (action === "delete-folder")
          deleteFolder(folder);
      });
      el2.folderMenu.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ")
          return;
        let node = e.target;
        while (node && node !== el2.folderMenu) {
          if (node.dataset && node.dataset.folderAction) {
            e.preventDefault();
            node.click();
            return;
          }
          node = node.parentNode;
        }
      });
    }
    document.addEventListener("click", (e) => {
      if (el2.folderMenu && !el2.folderMenu.classList.contains("hidden")) {
        let node = e.target;
        while (node) {
          if (node === el2.folderMenu)
            break;
          node = node.parentNode;
        }
        if (!node)
          closeFolderMenu();
      }
      if (el2.footerMenu && !el2.footerMenu.classList.contains("hidden")) {
        const anchor = el2.footerMenu.parentNode;
        if (anchor && !anchor.contains(e.target))
          closeFooterMenu();
      }
    });
    document.addEventListener("keydown", (e) => {
      const target = e.target;
      if (!target || !target.classList || !target.classList.contains("uxp-btn"))
        return;
      if (target.getAttribute("aria-disabled") === "true")
        return;
      if (e.ctrlKey || e.altKey || e.metaKey)
        return;
      if (e.key !== "Enter" && e.key !== " ")
        return;
      e.preventDefault();
      target.click();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeFolderMenu();
        closeFooterMenu();
        closeFooterInfo();
        closeFolderModal();
        closePresetSharingModal();
        closeAllUxpSelects();
      }
    });
    function saveActivePreset() {
      const wasNew = state.editorMode === "add";
      try {
        const updated = updateExistingPreset(state.activeConfig);
        clearThumbCache();
        state.allPresets = getAllPresets(state.builtInPresets);
        state.libraryDirty = true;
        state.openFolders.add(updated.category);
        selectPreset(updated, { rerender: false, syncControls: false });
        if (wasNew) {
          state.editorMode = "edit";
          updateEditorHeader();
          setViewMode("library");
          showToast(`Created "${updated.name}".`, "success");
        } else {
          showToast(`Saved changes to "${updated.name}".`, "success");
        }
      } catch (err) {
        showToast(err.message, "error");
      }
    }
    document.getElementById("btn-save-preset").addEventListener("click", saveActivePreset);
    const saveBottom = document.getElementById("btn-save-preset-bottom");
    if (saveBottom)
      saveBottom.addEventListener("click", saveActivePreset);
    document.getElementById("btn-save-as-new").addEventListener("click", () => {
      try {
        const created = saveNewPreset(`${state.activeConfig.name} New`, state.activeConfig.category, state.activeConfig);
        clearThumbCache();
        state.allPresets = getAllPresets(state.builtInPresets);
        state.libraryDirty = true;
        state.openFolders.add(created.category);
        selectPreset(created, { rerender: false, syncControls: false });
        showToast(`Created "${created.name}".`, "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    });
    document.getElementById("btn-delete-preset").addEventListener("click", () => {
      if (state.allPresets.length <= 1) {
        return showToast("At least one preset must remain.", "error");
      }
      const delName = state.activeConfig.name;
      deletePresetById(state.activeConfig.id);
      clearThumbCache();
      state.allPresets = getAllPresets(state.builtInPresets);
      state.libraryDirty = true;
      selectPreset(state.allPresets[0], { rerender: false, syncControls: false });
      setViewMode("library");
      showToast(`Deleted "${delName}".`);
    });
    async function copyLayerStyleFromActive() {
      if (!hasHost())
        return showToast("Photoshop bridge is unavailable.", "error");
      try {
        const res = await copyStyleFromHost(__clone2(state.activeConfig));
        if (!res || !res.parsed && res.characterStyleCount === 0) {
          return showToast("The selected layer has no readable character style or Layer Effects.", "info");
        }
        state.activeConfig = res.config;
        syncControlsFromConfig();
        schedulePreviewRefresh();
        showToast("Copied Character and Layer Style from active Photoshop layer.", "success");
      } catch (err) {
        showToast(err.message || "Failed to read layer style.", "error");
      }
    }
    const grabBtn = document.getElementById("btn-grab-ps-style");
    if (grabBtn)
      grabBtn.addEventListener("click", copyLayerStyleFromActive);
    const copyStyleBtn = document.getElementById("btn-copy-layer-style");
    if (copyStyleBtn)
      copyStyleBtn.addEventListener("click", copyLayerStyleFromActive);
    el2.warpStyle.addEventListener("change", (e) => {
      const val = e.target.value;
      state.activeConfig.warp.style = val;
      state.activeConfig.warp.mode = getWarpModeInfo(val).mode;
      syncControlsFromConfig("warp");
      syncUxpSelectLabels();
      schedulePreviewRefresh();
    });
    document.querySelectorAll("#warp-direction-bar .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeConfig.warp.direction = btn.dataset.dir;
        syncControlsFromConfig("warp");
        schedulePreviewRefresh();
      });
    });
    el2.warpBend.addEventListener("input", (e) => {
      state.activeConfig.warp.bend = Number(e.target.value);
      el2.warpBendVal.textContent = `${e.target.value}%`;
      schedulePreviewRefresh();
    });
    el2.warpHdist.addEventListener("input", (e) => {
      state.activeConfig.warp.horizontalDistortion = Number(e.target.value);
      el2.warpHdistVal.textContent = `${e.target.value}%`;
      schedulePreviewRefresh();
    });
    el2.warpVdist.addEventListener("input", (e) => {
      state.activeConfig.warp.verticalDistortion = Number(e.target.value);
      el2.warpVdistVal.textContent = `${e.target.value}%`;
      schedulePreviewRefresh();
    });
    document.getElementById("btn-reset-warp").addEventListener("click", () => {
      state.activeConfig.warp = { style: "none", mode: "native", bend: 0, horizontalDistortion: 0, verticalDistortion: 0, direction: "horizontal", mesh: null };
      syncControlsFromConfig("warp");
      syncUxpSelectLabels();
      schedulePreviewRefresh();
    });
    if (el2.warpMeshStage) {
      try {
        initWarpMeshEditor({
          stage: el2.warpMeshStage,
          getWarp: () => state.activeConfig && state.activeConfig.warp || null,
          setMesh: (mesh) => {
            if (state.activeConfig && state.activeConfig.warp)
              state.activeConfig.warp.mesh = mesh;
          },
          onChange: schedulePreviewRefresh
        });
      } catch (err) {
        console.warn("TeksT: could not initialize the custom warp mesh editor:", err);
      }
    }
    if (el2.btnResetMesh) {
      el2.btnResetMesh.addEventListener("click", () => {
        state.activeConfig.warp.mesh = warpMeshRecord(createDefaultWarpMesh());
        syncControlsFromConfig("warp");
        schedulePreviewRefresh();
      });
    }
    document.getElementById("btn-apply-warp").addEventListener("click", async () => {
      if (!hasHost())
        return showToast("Photoshop bridge is unavailable.", "error");
      try {
        const result = await applyWarpOnHost(state.activeConfig.warp);
        if (result && result.mesh === false) {
          showToast("Warp applied, but Photoshop did not keep the custom mesh and a fallback transform was used. The result may differ from the preview.", "error");
        } else {
          showToast("Warp applied non-destructively.", "success");
        }
      } catch (err) {
        showToast(err.message, "error");
      }
    });
    el2.fontSize.addEventListener("input", (e) => {
      state.activeConfig.typography.fontSize = Number(e.target.value);
      if (el2.fontSizeVal)
        el2.fontSizeVal.textContent = `${e.target.value}pt`;
      schedulePreviewRefresh();
    });
    el2.tracking.addEventListener("input", (e) => {
      state.activeConfig.typography.tracking = Number(e.target.value);
      if (el2.trackingVal)
        el2.trackingVal.textContent = e.target.value;
      schedulePreviewRefresh();
    });
    el2.hScale.addEventListener("input", (e) => {
      state.activeConfig.typography.horizontalScale = Number(e.target.value);
      if (el2.hScaleVal)
        el2.hScaleVal.textContent = `${e.target.value}%`;
      schedulePreviewRefresh();
    });
    el2.vScale.addEventListener("input", (e) => {
      state.activeConfig.typography.verticalScale = Number(e.target.value);
      if (el2.vScaleVal)
        el2.vScaleVal.textContent = `${e.target.value}%`;
      schedulePreviewRefresh();
    });
    el2.leading.addEventListener("input", (e) => {
      state.activeConfig.typography.leading = Number(e.target.value);
      state.activeConfig.typography.useAutoLeading = false;
      el2.autoLeading.checked = false;
      if (el2.leadingVal)
        el2.leadingVal.textContent = `${e.target.value}pt`;
      schedulePreviewRefresh();
    });
    el2.autoLeading.addEventListener("change", (e) => {
      state.activeConfig.typography.useAutoLeading = e.target.checked;
      el2.leading.disabled = e.target.checked;
      schedulePreviewRefresh();
    });
    el2.baselineShift.addEventListener("input", (e) => {
      state.activeConfig.typography.baselineShift = Number(e.target.value);
      if (el2.baselineShiftVal)
        el2.baselineShiftVal.textContent = `${e.target.value}pt`;
      schedulePreviewRefresh();
    });
    [
      [el2.fauxBold, "fauxBold"],
      [el2.fauxItalic, "fauxItalic"],
      [el2.ligatures, "ligatures"]
    ].forEach(([input, key]) => {
      input.addEventListener("change", (e) => {
        state.activeConfig.typography[key] = e.target.checked;
        schedulePreviewRefresh();
      });
    });
    el2.capitalization.addEventListener("change", (e) => {
      state.activeConfig.typography.capitalization = e.target.value;
      schedulePreviewRefresh();
    });
    [
      [el2.autoKerning, "autoKerning"],
      [el2.antiAlias, "antiAliasMethod"],
      [el2.underline, "underline"],
      [el2.strikeThrough, "strikeThrough"]
    ].forEach(([input, key]) => {
      input.addEventListener("change", (e) => {
        state.activeConfig.typography[key] = e.target.value;
        schedulePreviewRefresh();
      });
    });
    el2.baseline.addEventListener("change", (e) => {
      state.activeConfig.typography.baseline = e.target.value;
      schedulePreviewRefresh();
    });
    const toggleMap = {
      "toggle-faux-bold": "style-faux-bold",
      "toggle-faux-italic": "style-faux-italic",
      "toggle-ligatures": "style-ligatures"
    };
    Object.keys(toggleMap).forEach((btnId) => {
      const btn = document.getElementById(btnId);
      const inputId = toggleMap[btnId];
      if (!btn)
        return;
      btn.addEventListener("click", () => {
        const input = document.getElementById(inputId);
        if (input) {
          input.checked = !input.checked;
          input.dispatchEvent(new Event("change", { bubbles: true }));
        }
        btn.setAttribute("aria-pressed", btn.getAttribute("aria-pressed") === "true" ? "false" : "true");
        if (btn.getAttribute("aria-pressed") === "true") {
          btn.classList.remove("bg-light-surface-container-low", "dark:bg-dark-surface-container-low", "border-transparent", "text-light-on-surface-variant", "dark:text-dark-on-surface-variant");
          btn.classList.add("bg-light-surface-dim", "dark:bg-dark-surface-dim", "border-light-outline", "dark:border-dark-outline", "text-light-on-surface", "dark:text-dark-on-surface");
        } else {
          btn.classList.add("bg-light-surface-container-low", "dark:bg-dark-surface-container-low", "border-transparent", "text-light-on-surface-variant", "dark:text-dark-on-surface-variant");
          btn.classList.remove("bg-light-surface-dim", "dark:bg-dark-surface-dim", "border-light-outline", "dark:border-dark-outline", "text-light-on-surface", "dark:text-dark-on-surface");
        }
      });
    });
    ["toggle-all-caps", "toggle-small-caps"].forEach((btnId) => {
      const btn = document.getElementById(btnId);
      if (!btn)
        return;
      btn.addEventListener("click", () => {
        const mode = btn.getAttribute("data-cap-mode");
        const cur = state.activeConfig.typography.capitalization || (state.activeConfig.typography.allCaps ? "ALLCAPS" : "NORMAL");
        const next = cur === mode ? "NORMAL" : mode;
        state.activeConfig.typography.capitalization = next;
        if (el2.capitalization)
          el2.capitalization.value = next;
        syncIconToggleStates(state.activeConfig);
        schedulePreviewRefresh();
      });
    });
    ["toggle-super", "toggle-sub"].forEach((btnId) => {
      const btn = document.getElementById(btnId);
      if (!btn)
        return;
      btn.addEventListener("click", () => {
        const mode = btn.getAttribute("data-base-mode");
        const cur = state.activeConfig.typography.baseline || "NORMAL";
        const next = cur === mode ? "NORMAL" : mode;
        state.activeConfig.typography.baseline = next;
        if (el2.baseline)
          el2.baseline.value = next;
        syncIconToggleStates(state.activeConfig);
        schedulePreviewRefresh();
      });
    });
    document.querySelectorAll("#fill-type-bar .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeConfig.fill.type = btn.dataset.fill;
        syncControlsFromConfig("appearance");
        schedulePreviewRefresh();
      });
    });
    el2.fillSolidColor.addEventListener("input", (e) => {
      state.activeConfig.fill.solidColor = e.target.value;
      schedulePreviewRefresh();
    });
    el2.gradStop0.addEventListener("input", (e) => {
      state.activeConfig.fill.stops[0].color = e.target.value;
      schedulePreviewRefresh();
    });
    el2.gradStop1.addEventListener("input", (e) => {
      const last = state.activeConfig.fill.stops.length - 1;
      state.activeConfig.fill.stops[last].color = e.target.value;
      schedulePreviewRefresh();
    });
    el2.gradAngle.addEventListener("input", (e) => {
      state.activeConfig.fill.angle = Number(e.target.value);
      el2.gradAngleVal.textContent = `${e.target.value}°`;
      schedulePreviewRefresh();
    });
    el2.strokeEnabled.addEventListener("change", (e) => {
      state.activeConfig.stroke.enabled = e.target.checked;
      schedulePreviewRefresh();
    });
    el2.strokeColor.addEventListener("input", (e) => {
      state.activeConfig.stroke.color = e.target.value;
      schedulePreviewRefresh();
    });
    el2.strokeWidth.addEventListener("input", (e) => {
      state.activeConfig.stroke.width = Number(e.target.value);
      el2.strokeWidthVal.textContent = `${e.target.value}px`;
      schedulePreviewRefresh();
    });
    el2.strokeMulti.addEventListener("change", (e) => {
      state.activeConfig.stroke.multiStroke = e.target.checked;
      el2.strokeMultiControls.style.display = e.target.checked ? "flex" : "none";
      schedulePreviewRefresh();
    });
    el2.strokeSecColor.addEventListener("input", (e) => {
      state.activeConfig.stroke.secondaryColor = e.target.value;
      schedulePreviewRefresh();
    });
    el2.strokeSecWidth.addEventListener("input", (e) => {
      state.activeConfig.stroke.secondaryWidth = Number(e.target.value);
      el2.strokeSecWidthVal.textContent = `${e.target.value}px`;
      schedulePreviewRefresh();
    });
    el2.shadowEnabled.addEventListener("change", (e) => {
      state.activeConfig.shadow.dropShadow.enabled = e.target.checked;
      schedulePreviewRefresh();
    });
    el2.shadowColor.addEventListener("input", (e) => {
      state.activeConfig.shadow.dropShadow.color = e.target.value;
      schedulePreviewRefresh();
    });
    el2.shadowDist.addEventListener("input", (e) => {
      state.activeConfig.shadow.dropShadow.distance = Number(e.target.value);
      el2.shadowDistVal.textContent = `${e.target.value}px`;
      schedulePreviewRefresh();
    });
    el2.shadowBlur.addEventListener("input", (e) => {
      state.activeConfig.shadow.dropShadow.blur = Number(e.target.value);
      el2.shadowBlurVal.textContent = `${e.target.value}px`;
      schedulePreviewRefresh();
    });
    el2.fxOuterGlow.addEventListener("change", (e) => {
      state.activeConfig.effects.outerGlow.enabled = e.target.checked;
      schedulePreviewRefresh();
    });
    el2.fxInnerGlow.addEventListener("change", (e) => {
      state.activeConfig.effects.innerGlow.enabled = e.target.checked;
    });
    el2.fxBevel.addEventListener("change", (e) => {
      state.activeConfig.effects.bevelEmboss.enabled = e.target.checked;
    });
    el2.fxSatin.addEventListener("change", (e) => {
      state.activeConfig.effects.satin.enabled = e.target.checked;
    });
    el2.fontSearchInput.addEventListener("input", (e) => {
      state.fontQuery = e.target.value;
      renderFontPickerList();
      invalidatePanelScroll();
    });
    el2.fontSearchInput.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setFontPickerActive(state.fontPickerActive + 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setFontPickerActive(state.fontPickerActive - 1);
      } else if (e.key === "Enter") {
        e.preventDefault();
        chooseFontFromPickerList(state.fontPickerActive >= 0 ? state.fontPickerActive : 0);
      } else if (e.key === "Escape") {
        e.preventDefault();
        closeFontPicker();
        if (el2.fontPickerTrigger)
          el2.fontPickerTrigger.focus();
      }
    });
    el2.fontPickerTrigger.addEventListener("click", () => {
      if (state.fontPickerOpen)
        closeFontPicker();
      else
        openFontPicker();
    });
    el2.fontPickerTrigger.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
        e.preventDefault();
        openFontPicker();
      } else if (e.key === "Escape") {
        closeFontPicker();
      }
    });
    el2.fontPickerList.addEventListener("click", (e) => {
      const option = e.target && e.target.closest ? e.target.closest(".font-picker-option") : null;
      if (!option)
        return;
      const options = Array.prototype.slice.call(el2.fontPickerList.querySelectorAll(".font-picker-option"));
      chooseFontFromPickerList(options.indexOf(option));
    });
    document.addEventListener("click", (event) => {
      if (!state.fontPickerOpen)
        return;
      const target = event.target;
      const inside = el2.fontPicker && (el2.fontPicker === target || target && target.closest && target.closest("#font-picker"));
      if (!inside)
        closeFontPicker();
    });
    document.getElementById("btn-download-missing-fonts").addEventListener("click", async () => {
      const missing = state.fontCheckResult && state.fontCheckResult.missing || [];
      if (missing.length === 0) {
        return showToast("All preset font faces are already installed in Photoshop.", "success");
      }
      showMissingState(missing, downloadedFontPostScripts());
      openModal();
    });
    const startupFontReview = document.getElementById("btn-font-startup-review");
    if (startupFontReview)
      startupFontReview.addEventListener("click", async () => {
        if (state.fontCheckResult && state.fontCheckResult.error) {
          await runFontCheckAgain();
          return;
        }
        const missing = state.fontCheckResult && state.fontCheckResult.missing || [];
        showMissingState(missing, downloadedFontPostScripts());
        openModal();
      });
    document.getElementById("btn-choose-font-file").addEventListener("click", async () => {
      try {
        const picked = await pickFontFileFromHost();
        if (picked) {
          showToast(`Selected ${picked.name}. Install via OS Font Manager, then Refresh Fonts.`);
        }
      } catch (err) {
        showToast(err.message, "error");
      }
    });
    document.getElementById("btn-refresh-fonts").addEventListener("click", async () => {
      await runFontCheckAgain();
    });
    const fmClose = document.getElementById("btn-font-manager-close");
    if (fmClose)
      fmClose.addEventListener("click", () => {
        if (state.fontDownloadController) {
          state.fontDownloadCancel = true;
          state.fontDownloadController.abort();
        }
        closeModal();
        showToast("Skipped font check. Some presets may show Missing Font.", "info");
      });
    const fmSkip = document.getElementById("btn-font-skip");
    if (fmSkip)
      fmSkip.addEventListener("click", () => {
        closeModal();
        showToast("Skipped for now. Install fonts later via Fonts tab.", "info");
      });
    const fmDownloadAll = document.getElementById("btn-font-download-all");
    if (fmDownloadAll)
      fmDownloadAll.addEventListener("click", async () => {
        await runFontDownloadAll();
      });
    const fmCancel = document.getElementById("btn-font-cancel");
    if (fmCancel)
      fmCancel.addEventListener("click", () => {
        state.fontDownloadCancel = true;
        if (state.fontDownloadController)
          state.fontDownloadController.abort();
      });
    const fmMissingList = document.getElementById("font-manager-list");
    if (fmMissingList)
      fmMissingList.addEventListener("click", async (event) => {
        const button = event.target && event.target.closest ? event.target.closest(".font-card-download") : null;
        if (!button || button.disabled)
          return;
        const family = button.getAttribute("data-font-family");
        const dependency = (state.fontCheckResult && state.fontCheckResult.missing || []).find((item) => item.family === family);
        if (dependency)
          await runFontDownloadAll([dependency]);
      });
    const fmChoose = document.getElementById("btn-font-choose-folder");
    if (fmChoose)
      fmChoose.addEventListener("click", async () => {
        await runFontExportPackage();
      });
    const fmGuide = document.getElementById("btn-font-install-guide");
    if (fmGuide)
      fmGuide.addEventListener("click", () => {
        showToast("Open the exported folder and run Install_Fonts.bat manually.", "info");
      });
    const fmCheckAgain = document.getElementById("btn-font-check-again");
    if (fmCheckAgain)
      fmCheckAgain.addEventListener("click", async () => {
        await runFontCheckAgain();
      });
    const fmDownloadMissing = document.getElementById("btn-font-download-missing");
    if (fmDownloadMissing)
      fmDownloadMissing.addEventListener("click", async () => {
        await runFontDownloadAll();
      });
    const fmLaunch = document.getElementById("btn-font-launch");
    if (fmLaunch)
      fmLaunch.addEventListener("click", () => {
        closeModal();
      });
    const fmLaunchComplete = document.getElementById("btn-font-launch-complete");
    if (fmLaunchComplete)
      fmLaunchComplete.addEventListener("click", () => {
        closeModal();
      });
    document.getElementById("btn-refresh-doc").addEventListener("click", refreshPhotoshopStatus);
    document.getElementById("btn-apply-selected").addEventListener("click", () => applyToLayers({ createCopy: state.copyByDefault, multi: state.multiSelectApply }));
    const multiBtn2 = document.getElementById("btn-apply-multi");
    if (multiBtn2)
      multiBtn2.addEventListener("click", () => applyToLayers({ createCopy: false, multi: true }));
  }
  async function runFontDownloadAll(selectedDependencies) {
    if (state.fontDownloadBusy)
      return;
    const missing = state.fontCheckResult && state.fontCheckResult.missing || [];
    const requested = selectedDependencies || missing;
    const pending = requested.filter((dependency) => !state.fontDownloads.has(fontDownloadKey(dependency)));
    if (pending.length === 0) {
      showCompleteState("The selected font files are already downloaded. They are not installed yet.");
      return;
    }
    state.fontDownloadBusy = true;
    state.fontDownloadCancel = false;
    state.fontDownloadController = typeof AbortController === "function" ? new AbortController : null;
    showDownloadingState();
    const rows = pending.map((d) => ({ family: d.family, filename: d.filename, status: "waiting" }));
    let done = 0;
    updateProgress(rows, done, pending.length);
    setCancelEnabled(true);
    try {
      for (let i = 0;i < pending.length; i += 1) {
        if (state.fontDownloadCancel)
          break;
        rows[i].status = "downloading";
        updateProgress(rows, done, pending.length);
        try {
          const result = await downloadFontFromHost(pending[i], {
            signal: state.fontDownloadController && state.fontDownloadController.signal,
            onProgress: (loaded, totalBytes) => {
              const progress = totalBytes > 0 ? Math.min(1, loaded / totalBytes) : 0;
              rows[i].progressPct = Math.round(progress * 100);
              const now = Date.now();
              if (now - (rows[i].lastProgressUpdate || 0) >= 100 || progress === 1) {
                rows[i].lastProgressUpdate = now;
                updateProgress(rows, done, pending.length, progress);
              }
            }
          });
          pending[i].bytes = result.size;
          pending[i].checksum = result.checksum;
          state.fontDownloads.set(fontDownloadKey(pending[i]), {
            size: result.size,
            checksum: result.checksum,
            license: result.license || pending[i].license,
            licenseFile: result.licenseFile || pending[i].licenseFile,
            sourceUrl: result.sourceUrl || pending[i].sourceUrl
          });
          rows[i].status = "done";
        } catch (err) {
          rows[i].status = state.fontDownloadCancel ? "cancelled" : "error";
          rows[i].error = state.fontDownloadCancel ? "Cancelled" : err && err.message ? err.message : "Download failed";
        }
        done += 1;
        updateProgress(rows, done, pending.length);
      }
      if (state.fontDownloadCancel) {
        showToast("Download cancelled. Completed font files are retained for export.", "info");
        showMissingState(missing, downloadedFontPostScripts());
        return;
      }
      const failed = rows.filter((row) => row.status === "error");
      if (failed.length) {
        showMissingState(missing, downloadedFontPostScripts());
        showToast("Downloaded " + (pending.length - failed.length) + "/" + pending.length + " font(s). " + failed[0].family + ": " + failed[0].error, "error");
        return;
      }
      const title = pending.length === 1 ? pending[0].family + " downloaded and verified; it is not installed yet." : pending.length + " font files downloaded and verified; they are not installed yet.";
      showCompleteState(title);
    } finally {
      state.fontDownloadController = null;
      state.fontDownloadBusy = false;
      setCancelEnabled(false);
    }
  }
  async function runFontExportPackage() {
    const deps = (state.fontDependencies || []).filter((dependency) => state.fontDownloads.has(fontDownloadKey(dependency))).map((dependency) => {
      const download = state.fontDownloads.get(fontDownloadKey(dependency));
      return {
        ...dependency,
        checksum: download && download.checksum,
        ...download && download.license ? { license: download.license } : {},
        ...download && download.licenseFile ? { licenseFile: download.licenseFile } : {},
        ...download && download.sourceUrl ? { sourceUrl: download.sourceUrl } : {}
      };
    });
    if (!deps.length) {
      showToast("Download at least one missing font before exporting a package.", "error");
      return;
    }
    showToast("Exporting font package...");
    try {
      const res = await exportFontPackageOnHost(deps);
      if (res && res.cancelled)
        return;
      if (res && res.ok) {
        showToast(`Exported ${res.copied} font(s) to "${res.folderName}".`, "success");
      } else {
        const details = res && res.errors && res.errors.length ? " " + res.errors[0] : "";
        showToast((res && res.error || "Export failed.") + details, "error");
      }
    } catch (err) {
      showToast(err && err.message ? err.message : "Export failed.", "error");
    }
  }
  async function runFontCheckAgain() {
    let inventory;
    try {
      inventory = await getFontInventoryFromHost(true);
    } catch (err) {
      inventory = { error: err && err.message ? err.message : "Photoshop bridge unavailable." };
    }
    if (inventory.error) {
      try {
        inventory = await getFontInventoryFromHost(false);
      } catch (err) {
        inventory = { error: err && err.message ? err.message : "Photoshop bridge unavailable." };
      }
    }
    if (inventory.error) {
      state.deviceFonts = [];
      state.installedFonts = new Set;
      state.fontCheckResult = {
        dependencies: state.fontDependencies,
        installed: [],
        missing: [],
        allInstalled: false,
        error: inventory.error
      };
      state.fontCheckDone = true;
      updateFontStartupStatus();
      renderSettingsFontViewer();
      showToast("Could not read Photoshop's installed fonts: " + inventory.error, "error");
      return;
    }
    state.installedFonts = new Set(inventory.installedFonts || []);
    state.deviceFonts = inventory.deviceFonts || [];
    state.fontOptionsKey = null;
    refreshFontPanel();
    const snapshot = inventory.fontSnapshot;
    const snap = snapshot && snapshot.length ? snapshot : Array.from(state.installedFonts).map((f) => ({ family: f, postScriptName: f }));
    const result = checkFontDependencies(state.fontDependencies, snap);
    state.fontCheckResult = result;
    state.fontCheckDone = true;
    updateFontStartupStatus();
    renderSettingsFontViewer();
    const stillMissing = result.missing || [];
    if (result.allInstalled) {
      showCheckState(true, result.installed, []);
      showToast("All required fonts are installed!", "success");
    } else {
      showCheckState(false, result.installed, stillMissing);
      showToast(stillMissing.length + " font(s) still missing. If you just installed them, restart Photoshop and check again.", "info");
    }
  }
  async function runStartupFontCheck() {
    let inventory;
    try {
      inventory = await getFontInventoryFromHost();
    } catch (err) {
      inventory = { error: err && err.message ? err.message : "Photoshop bridge unavailable." };
    }
    if (inventory.error) {
      state.deviceFonts = [];
      state.installedFonts = new Set;
      state.fontCheckResult = {
        dependencies: state.fontDependencies,
        installed: [],
        missing: [],
        allInstalled: false,
        error: inventory.error
      };
      state.fontCheckDone = true;
      updateFontStartupStatus();
      renderSettingsFontViewer();
      return;
    }
    state.installedFonts = new Set(inventory.installedFonts || []);
    state.deviceFonts = inventory.deviceFonts || [];
    state.fontOptionsKey = null;
    const snapshot = inventory.fontSnapshot;
    const snap = snapshot && snapshot.length ? snapshot : Array.from(state.installedFonts).map((f) => ({ family: f, postScriptName: f }));
    state.fontDependencies = collectFontDependencies(state.allPresets);
    state.fontCheckResult = checkFontDependencies(state.fontDependencies, snap);
    state.fontCheckDone = true;
    updateFontStartupStatus();
    renderSettingsFontViewer();
    const missing = state.fontCheckResult.missing || [];
    if (missing.length > 0) {
      showMissingState(missing, downloadedFontPostScripts());
      openModal();
    }
  }
  function setupUxpSelects() {
    if (!state.isUxp)
      return;
    document.querySelectorAll("select").forEach((select) => {
      if (!select || select.dataset.uxpSelect === "1")
        return;
      if (select.classList.contains("hidden"))
        return;
      select.dataset.uxpSelect = "1";
      const wrapper = document.createElement("div");
      const kind = select.id === "warp-style-select" ? "warp" : select.id === "font-device-select" ? "font" : "default";
      wrapper.className = `uxp-select uxp-select-${kind}`;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "uxp-select-btn";
      const label = document.createElement("span");
      label.className = "uxp-select-label";
      const caret = document.createElement("span");
      caret.className = "uxp-select-caret";
      caret.textContent = "▾";
      btn.appendChild(label);
      btn.appendChild(caret);
      const list = document.createElement("div");
      list.className = "uxp-select-list";
      list.setAttribute("role", "listbox");
      if (kind === "font" || kind === "warp") {}
      wrapper.appendChild(btn);
      wrapper.appendChild(list);
      select.classList.add("uxp-native-select-hidden");
      if (select.parentNode)
        select.parentNode.insertBefore(wrapper, select.nextSibling);
      const syncLabel = () => {
        const opt = select.options ? select.options[select.selectedIndex] : null;
        label.textContent = opt ? opt.textContent : "";
        btn.setAttribute("aria-label", `${select.getAttribute("aria-label") || select.id}: ${label.textContent}`);
        if (!list.classList.contains("is-open"))
          return;
        list.querySelectorAll(".uxp-select-option").forEach((item) => {
          const selected = item.dataset.value === select.value;
          item.classList.toggle("is-selected", selected);
          item.setAttribute("aria-selected", selected ? "true" : "false");
          const indicator = item.querySelector(".uxp-select-option-indicator");
          if (indicator)
            indicator.textContent = selected ? "✓" : "";
        });
      };
      const close = () => {
        const wasOpen = list.classList.contains("is-open");
        list.classList.remove("is-open");
        list.classList.remove("opens-up");
        wrapper.classList.remove("is-open");
        if (wrapper.parentNode)
          wrapper.parentNode.classList.remove("uxp-select-host-open");
        btn.setAttribute("aria-expanded", "false");
        if (wasOpen && list._tekstScrollController)
          list._tekstScrollController.reset();
        if (wasOpen)
          invalidatePanelScroll();
      };
      const renderOptions = () => {
        const opts = select.options ? Array.prototype.slice.call(select.options) : [];
        const visibleOpts = kind === "font" ? opts.filter((opt) => opt.value) : opts;
        const key = JSON.stringify(opts.map((opt) => [opt.value, opt.textContent, opt.dataset.family || ""]));
        if (wrapper._optionKey === key)
          return;
        list.innerHTML = "";
        const fragment = document.createDocumentFragment();
        if (kind === "font") {
          const heading = document.createElement("div");
          heading.className = "uxp-select-list-heading";
          heading.textContent = `Photoshop fonts · ${visibleOpts.length}`;
          fragment.appendChild(heading);
        }
        let previousGroup = "";
        visibleOpts.forEach((opt) => {
          let group = "";
          if (kind === "warp") {
            group = getWarpModeInfo(opt.value).mode === "custom" ? "Custom Warp" : "Photoshop Warp";
            if (group !== previousGroup) {
              const heading = document.createElement("div");
              heading.className = "uxp-select-group-heading";
              heading.textContent = group;
              fragment.appendChild(heading);
              previousGroup = group;
            }
          }
          const item = document.createElement("button");
          item.type = "button";
          item.className = "uxp-select-option";
          item.setAttribute("role", "option");
          item.dataset.value = opt.value;
          item.title = opt.textContent;
          const indicator = document.createElement("span");
          indicator.className = "uxp-select-option-indicator";
          indicator.setAttribute("aria-hidden", "true");
          item.appendChild(indicator);
          const copy = document.createElement("span");
          copy.className = "uxp-select-option-copy";
          const title = document.createElement("span");
          title.className = "uxp-select-option-title";
          if (kind === "font") {
            const parts = opt.textContent.split(" — ");
            title.textContent = parts[1] ? `${parts[0]} · ${parts[1]}` : parts[0] || opt.textContent;
            const sample = document.createElement("span");
            sample.className = "uxp-select-font-sample";
            sample.textContent = "Aa · ";
            const family = String(opt.dataset.family || "").trim();
            sample.style.fontFamily = family ? `"${family.replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"` : "sans-serif";
            item.appendChild(sample);
          } else {
            title.textContent = kind === "warp" ? `${opt.textContent} · ${group === "Custom Warp" ? "Editable custom transform" : "Photoshop envelope"}` : opt.textContent;
          }
          copy.appendChild(title);
          item.appendChild(copy);
          item.addEventListener("click", (event) => {
            event.stopPropagation();
            select.value = opt.value;
            select.dispatchEvent(new Event("change", { bubbles: true }));
            syncLabel();
            close();
          });
          fragment.appendChild(item);
        });
        if (visibleOpts.length === 0) {
          const empty = document.createElement("div");
          empty.className = "uxp-select-empty";
          empty.textContent = kind === "font" ? "No matching fonts. Try another search." : "No options available.";
          fragment.appendChild(empty);
        }
        list.appendChild(fragment);
        wrapper._optionKey = key;
        syncLabel();
      };
      const open = () => {
        const endOpen = perfMeasure(`uxpSelectOpen:${kind}`);
        try {
          closeAllUxpSelects();
          renderOptions();
          if (list._tekstScrollController)
            list._tekstScrollController.invalidate();
          list.classList.add("is-open");
          wrapper.classList.add("is-open");
          if (wrapper.parentNode)
            wrapper.parentNode.classList.add("uxp-select-host-open");
          btn.setAttribute("aria-expanded", "true");
          syncLabel();
          invalidatePanelScroll();
        } finally {
          endOpen();
        }
      };
      btn.setAttribute("aria-haspopup", "listbox");
      btn.setAttribute("aria-expanded", "false");
      btn.addEventListener("click", (event) => {
        event.stopPropagation();
        if (list.classList.contains("is-open"))
          close();
        else
          open();
      });
      wrapper._syncUxpLabel = syncLabel;
      syncLabel();
    });
    document.removeEventListener("click", closeAllUxpSelects);
    document.addEventListener("click", closeAllUxpSelects);
  }
  function closeAllUxpSelects() {
    let closedAny = false;
    document.querySelectorAll(".uxp-select-list.is-open").forEach((list) => {
      list.classList.remove("is-open");
      list.classList.remove("opens-up");
      if (list.parentNode)
        list.parentNode.classList.remove("is-open");
      if (list.parentNode && list.parentNode.parentNode) {
        list.parentNode.parentNode.classList.remove("uxp-select-host-open");
      }
      if (list._tekstScrollController)
        list._tekstScrollController.reset();
      const btn = list.parentNode && list.parentNode.querySelector(".uxp-select-btn");
      if (btn)
        btn.setAttribute("aria-expanded", "false");
      closedAny = true;
    });
    if (closedAny)
      invalidatePanelScroll();
  }
  function syncUxpSelectLabels() {
    document.querySelectorAll(".uxp-select").forEach((wrapper) => {
      if (typeof wrapper._syncUxpLabel === "function")
        wrapper._syncUxpLabel();
    });
  }
  function syncWarpPresets() {
    if (!el2.warpStyle)
      return;
    const val = el2.warpStyle.value;
    document.querySelectorAll("[data-warp-preset]").forEach((btn) => {
      const active = btn.dataset.warpPreset === val;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
    if (el2.warpStyleCaption) {
      const mode = getWarpModeInfo(val).mode;
      setCtlText(el2.warpStyleCaption, mode === "custom" ? "Custom" : val === "none" ? "None" : "Photoshop");
    }
  }
  function setupWarpPresets() {
    document.querySelectorAll("[data-warp-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        el2.warpStyle.value = btn.dataset.warpPreset;
        el2.warpStyle.dispatchEvent(new Event("change", { bubbles: true }));
      });
    });
    syncWarpPresets();
  }
  async function init() {
    const endInit = perfMeasure("panelInit");
    document.documentElement.classList.add("dark");
    state.isUxp = false;
    state.isWebview = hasHost();
    if (state.isWebview)
      document.documentElement.classList.add("is-webview");
    cacheElements();
    bindEvents();
    if (state.isWebview) {
      const hostReady = await ensureHostReady();
      if (!hostReady)
        console.warn("TeksT host bridge did not answer; Photoshop features are unavailable.");
      try {
        await hydrateHostStorage();
      } catch (err) {
        console.warn("TeksT storage hydration failed:", err);
      }
    }
    hydrateIcons(document);
    setupUxpSelects();
    setupWarpPresets();
    try {
      const supportsGap = window.CSS && typeof window.CSS.supports === "function" && window.CSS.supports("gap", "1px");
      if (state.isUxp || !supportsGap)
        document.documentElement.classList.add("no-flex-gap");
    } catch (_) {
      document.documentElement.classList.add("no-flex-gap");
    }
    updatePanelLayout();
    window.addEventListener("resize", schedulePanelLayout);
    state.installedFonts = new Set;
    state.deviceFonts = [];
    const endPresetLoad = perfMeasure("presetLoad");
    state.builtInPresets = await loadBuiltInPresets();
    endPresetLoad();
    clearThumbCache();
    state.allPresets = getAllPresets(state.builtInPresets);
    state.customFolders = loadCustomFolders();
    state.hiddenFolders = new Set(loadHiddenFolders());
    try {
      state.fontDependencies = collectFontDependencies(state.allPresets);
      state.fontCheckResult = {
        dependencies: state.fontDependencies,
        installed: [],
        missing: [],
        allInstalled: false,
        error: null
      };
      state.fontCheckDone = false;
      updateFontStartupStatus();
    } catch (err) {
      console.error("TeksT font dependency collection failed:", err);
      state.fontDependencies = [];
      state.fontCheckResult = { dependencies: [], installed: [], missing: [], allInstalled: false, error: String(err && err.message ? err.message : err) };
      state.fontCheckDone = true;
      updateFontStartupStatus();
    }
    const prefs = loadPrefs();
    if (prefs.previewHeightLayoutVersion !== PREVIEW_HEIGHT_LAYOUT_VERSION) {
      const savedHeight = Number(prefs.previewHeight);
      prefs.previewHeight = Number.isFinite(savedHeight) && savedHeight >= PREVIEW_HEIGHT_DEFAULT ? normalizePreviewHeight(savedHeight) : PREVIEW_HEIGHT_DEFAULT;
      prefs.previewHeightLayoutVersion = PREVIEW_HEIGHT_LAYOUT_VERSION;
      savePrefs(prefs);
    }
    applyPortableSettings(prefs, { save: false });
    renderSettingsProfiles();
    populateSettingsPresetSelect();
    renderSettingsFontViewer();
    const initialPreset = state.allPresets.find((p) => p.id === prefs.lastPresetId) || state.allPresets[0];
    if (initialPreset) {
      try {
        selectPreset(initialPreset);
      } catch (err) {
        console.error("TeksT preset init failed:", err);
      }
    }
    try {
      renderPresetFolders();
    } catch (err) {
      console.error("TeksT library init failed:", err);
    }
    try {
      refreshPhotoshopStatus();
    } catch (err) {
      console.error("TeksT status init failed:", err);
    }
    try {
      state.selectionUnsubscribe = subscribeSelection(() => {
        try {
          if (!state.autoSyncSelection || state.isApplying)
            return;
          if (state.statusRefreshTimer)
            return;
          const elapsed = Date.now() - (state.lastStatusRefresh || 0);
          const delay = Math.max(0, 400 - elapsed);
          state.statusRefreshTimer = setTimeout(() => {
            state.statusRefreshTimer = null;
            if (!state.autoSyncSelection)
              return;
            try {
              refreshPhotoshopStatus();
            } catch (err) {
              try {
                console.warn("TeksT status refresh failed:", err && err.message ? err.message : err);
              } catch (_) {}
            }
          }, delay);
        } catch (err) {
          try {
            console.warn("TeksT selection callback failed:", err && err.message ? err.message : err);
          } catch (_) {}
        }
      });
    } catch (err) {
      console.error("TeksT selection listener failed:", err);
    }
    initAiStyleGenerator();
    setTimeout(() => {
      runStartupFontCheck();
    }, 5000);
    notifyUiReady();
    endInit();
    if (perfEnabled()) {
      setTimeout(() => {
        try {
          perfReport();
        } catch (_) {}
      }, 2000);
    }
  }
  function teardownPanel() {
    state.fontDownloadCancel = true;
    if (state.fontDownloadController)
      state.fontDownloadController.abort();
    state.fontDownloadController = null;
    state.fontDownloads.clear();
    cancelFrame(state.favoriteRenderFrame);
    state.favoriteRenderFrame = null;
    try {
      if (state.selectionUnsubscribe)
        state.selectionUnsubscribe();
    } catch (_) {}
    state.selectionUnsubscribe = null;
    try {
      if (state.statusRefreshTimer)
        clearTimeout(state.statusRefreshTimer);
    } catch (_) {}
    state.statusRefreshTimer = null;
    try {
      if (state.fontSearchTimer)
        clearTimeout(state.fontSearchTimer);
    } catch (_) {}
    state.fontSearchTimer = null;
    try {
      if (state.libraryRenderTimer)
        clearTimeout(state.libraryRenderTimer);
    } catch (_) {}
    state.libraryRenderTimer = null;
    cancelFrame(state.previewRefreshTimer);
    state.previewRefreshTimer = null;
    cancelFrame(state.sampleGrowHandle);
    state.sampleGrowHandle = null;
    clearPresetCardRenderQueue();
    if (presetThumbObserver) {
      presetThumbObserver.disconnect();
      presetThumbObserver = null;
    }
    clearPresetThumbnailQueue();
    try {
      if (state.panelScroll)
        state.panelScroll.destroy();
    } catch (_) {}
    state.panelScroll = null;
    document.querySelectorAll(".uxp-select-list").forEach((list) => {
      if (list._tekstScrollController)
        list._tekstScrollController.destroy();
      list._tekstScrollController = null;
    });
    clearThumbCache();
    cardCache.clear();
  }
  window.addEventListener("unload", teardownPanel);
  init().catch((err) => {
    console.error("TeksT init failure:", err);
    const label = document.getElementById("layer-status-label");
    if (label)
      label.textContent = "TeksT error: " + (err && err.message ? err.message : String(err));
    const toast = document.getElementById("toast-banner");
    if (toast) {
      toast.textContent = "TeksT failed to start: " + (err && err.message ? err.message : String(err));
      toast.className += " is-visible is-error";
    }
  });
})();
