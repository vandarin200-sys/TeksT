/**
 * TeksT Custom Warp Mesh
 *
 * Two custom warp sources share one 4x4 envelope mesh:
 * - "custom": the 16 points are dragged by the user in the panel and stored
 *   normalized (0..1) in preset.warp.mesh.
 * - "wedge" / "slant": the mesh is generated from Bend, H-Distortion and
 *   V-Distortion sliders.
 *
 * The host converts the normalized mesh to document pixels and sends it as a
 * real Photoshop warpCustom + customEnvelopeWarp descriptor. The preview uses
 * the same points through bilinear offsets / CSS transforms.
 */

export const CUSTOM_MESH_ORDER = 4;
export const CUSTOM_MESH_POINTS = CUSTOM_MESH_ORDER * CUSTOM_MESH_ORDER;
export const CUSTOM_WARP_STYLES = new Set(["custom", "wedge", "slant"]);

function clampPercent(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(-100, Math.min(100, num));
}

function clamp01(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(1, num));
}

export function isCustomMeshStyle(style) {
  return CUSTOM_WARP_STYLES.has(style);
}

/** Identity 4x4 grid as [u, v] pairs, row-major, values 0..1. */
export function createDefaultWarpMesh() {
  const points = [];
  for (let row = 0; row < CUSTOM_MESH_ORDER; row += 1) {
    for (let col = 0; col < CUSTOM_MESH_ORDER; col += 1) {
      points.push([col / (CUSTOM_MESH_ORDER - 1), row / (CUSTOM_MESH_ORDER - 1)]);
    }
  }
  return points;
}

/** Reads preset.warp.mesh and returns 16 clamped [u, v] pairs, or null. */
export function normalizedMeshPoints(mesh) {
  const raw = mesh && Array.isArray(mesh.points) ? mesh.points : null;
  if (!raw || raw.length !== CUSTOM_MESH_POINTS) return null;
  const points = [];
  for (const entry of raw) {
    if (!Array.isArray(entry) || entry.length < 2) return null;
    const u = Number(entry[0]);
    const v = Number(entry[1]);
    if (!Number.isFinite(u) || !Number.isFinite(v)) return null;
    points.push([clamp01(u), clamp01(v)]);
  }
  return points;
}

export function warpMeshRecord(points) {
  return {
    version: 1,
    uOrder: CUSTOM_MESH_ORDER,
    vOrder: CUSTOM_MESH_ORDER,
    points: (points || createDefaultWarpMesh()).map(([u, v]) => [
      Math.round(clamp01(u) * 10000) / 10000,
      Math.round(clamp01(v) * 10000) / 10000
    ])
  };
}

/**
 * Bilinear displacement at (u, v) compared with the identity grid.
 * Used by the live preview to move each character by the mesh offset.
 */
export function meshDisplacementAt(points, u, v) {
  if (!points || points.length !== CUSTOM_MESH_POINTS) return { dx: 0, dy: 0 };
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
  const mixX =
    (p00[0] - baseU) * (1 - fx) * (1 - fy) +
    (p10[0] - (baseU + step)) * fx * (1 - fy) +
    (p01[0] - baseU) * (1 - fx) * fy +
    (p11[0] - (baseU + step)) * fx * fy;
  const mixY =
    (p00[1] - baseV) * (1 - fx) * (1 - fy) +
    (p10[1] - baseV) * fx * (1 - fy) +
    (p01[1] - (baseV + step)) * (1 - fx) * fy +
    (p11[1] - (baseV + step)) * fx * fy;
  return { dx: mixX, dy: mixY };
}

/**
 * Local derivatives of the mesh displacement at (u, v). The preview uses them
 * to shear and scale each glyph, so the text bends instead of only sliding.
 */
export function meshJacobianAt(points, u, v) {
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
    dxdu: (right.dx - left.dx) / Math.max(1e-6, u1 - u0),
    dydu: (right.dy - left.dy) / Math.max(1e-6, u1 - u0),
    dxdv: (bottom.dx - top.dx) / Math.max(1e-6, v1 - v0),
    dydv: (bottom.dy - top.dy) / Math.max(1e-6, v1 - v0)
  };
}

/**
 * Builds pixel-space mesh points for a layer bounds rectangle, in document
 * coordinates as Photoshop's Transform warp descriptor expects.
 * Returns null when the style is not custom or when the stored mesh is invalid.
 */
export function buildCustomWarpMesh(style, warp, bounds) {
  if (!isCustomMeshStyle(style)) return null;
  const left = Number(bounds?.left);
  const top = Number(bounds?.top);
  const width = Number(bounds?.width);
  const height = Number(bounds?.height);
  if (![left, top, width, height].every(Number.isFinite) || width <= 0 || height <= 0) {
    return null;
  }

  const centerX = left + width / 2;
  const centerY = top + height / 2;
  const points = [];

  if (style === "custom") {
    const source = normalizedMeshPoints(warp?.mesh);
    if (!source) return null;
    for (const [u, v] of source) {
      points.push({ x: left + u * width, y: top + v * height });
    }
  } else {
    const bend = clampPercent(warp?.bend);
    const hDist = clampPercent(warp?.horizontalDistortion);
    const vDist = clampPercent(warp?.verticalDistortion);
    const angle = style === "slant" ? (bend / 100) * -18 * (Math.PI / 180) : 0;
    const shear = Math.tan(angle);
    const taper = (vDist / 100) * 0.7;
    const perspective = (hDist / 100) * 0.2;
    const arch = style === "wedge" ? (bend / 100) * 0.2 : 0;

    for (let row = 0; row < CUSTOM_MESH_ORDER; row += 1) {
      const v = row / (CUSTOM_MESH_ORDER - 1);
      for (let col = 0; col < CUSTOM_MESH_ORDER; col += 1) {
        const u = col / (CUSTOM_MESH_ORDER - 1);
        let x = left + u * width;
        let y = top + v * height;

        // Slant: horizontal shear around the vertical center.
        if (shear) x += shear * (y - centerY);

        // Fan/wedge taper: width factor grows or shrinks towards the bottom.
        const scale = 1 + taper * (v - 0.5);
        x = centerX + (x - centerX) * scale;

        // Perspective: shift the top edge against the bottom edge.
        x += (0.5 - v) * perspective * width;

        // Wedge bend bows the middle of the block vertically.
        if (arch) y -= Math.sin(Math.PI * u) * arch * height;

        points.push({ x, y });
      }
    }
  }

  return {
    uOrder: CUSTOM_MESH_ORDER,
    vOrder: CUSTOM_MESH_ORDER,
    points,
    bounds: { left, top, right: left + width, bottom: top + height }
  };
}

/**
 * Normalized mesh for the slider-driven styles, matching the pixel mesh that
 * the host sends to Photoshop. `aspect` is width / height of the preview block
 * and is only needed by the slant shear.
 */
export function proceduralMeshNormalized(style, warp, aspect = 1) {
  if (style !== "wedge" && style !== "slant") return null;
  const bend = clampPercent(warp?.bend);
  const hDist = clampPercent(warp?.horizontalDistortion);
  const vDist = clampPercent(warp?.verticalDistortion);
  const angle = style === "slant" ? (bend / 100) * -18 * (Math.PI / 180) : 0;
  const shear = Math.tan(angle);
  const counter = Math.max(0.0001, Number(aspect) || 1);
  const taper = (vDist / 100) * 0.7;
  const perspective = (hDist / 100) * 0.2;
  const arch = style === "wedge" ? (bend / 100) * 0.2 : 0;
  const points = [];
  for (let row = 0; row < CUSTOM_MESH_ORDER; row += 1) {
    const v = row / (CUSTOM_MESH_ORDER - 1);
    for (let col = 0; col < CUSTOM_MESH_ORDER; col += 1) {
      const u = col / (CUSTOM_MESH_ORDER - 1);
      let x = u;
      let y = v;
      if (shear) x += (shear * (v - 0.5)) / counter;
      const scale = 1 + taper * (v - 0.5);
      x = 0.5 + (x - 0.5) * scale;
      x += (0.5 - v) * perspective;
      if (arch) y -= Math.sin(Math.PI * u) * arch;
      points.push([x, y]);
    }
  }
  return points;
}
