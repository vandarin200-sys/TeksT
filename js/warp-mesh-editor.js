/**
 * TeksT Custom Warp Mesh Editor
 *
 * Renders a draggable 4x4 grid over the warp preview box. Dragging a handle
 * updates preset.warp.mesh (normalized 0..1) and refreshes the live preview.
 */

import {
  CUSTOM_MESH_ORDER,
  createDefaultWarpMesh,
  normalizedMeshPoints,
  warpMeshRecord
} from "./warp-mesh.js";

let editor = null;

function clamp01(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(1, num));
}

function readWarp() {
  try {
    return (editor && editor.getWarp && editor.getWarp()) || null;
  } catch (_) {
    return null;
  }
}

function positionLabel(index) {
  const row = Math.floor(index / CUSTOM_MESH_ORDER) + 1;
  const col = (index % CUSTOM_MESH_ORDER) + 1;
  return `Mesh point ${row},${col}`;
}

function buildGrid(stage) {
  stage.innerHTML = "";
  for (let i = 1; i < CUSTOM_MESH_ORDER - 1; i += 1) {
    const percent = (i / (CUSTOM_MESH_ORDER - 1)) * 100;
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
  for (let index = 0; index < CUSTOM_MESH_ORDER * CUSTOM_MESH_ORDER; index += 1) {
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
  if (!editor) return;
  const source = points || createDefaultWarpMesh();
  editor.handles.forEach((handle, index) => {
    const [u, v] = source[index] || [0, 0];
    handle.style.left = `${u * 100}%`;
    handle.style.top = `${v * 100}%`;
  });
}

function startDrag(event, index) {
  if (!editor) return;
  event.preventDefault();
  const rect = editor.stage.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const points = (normalizedMeshPoints(readWarp()?.mesh) || createDefaultWarpMesh()).map(
    ([u, v]) => [u, v]
  );

  const move = (moveEvent) => {
    const u = clamp01((moveEvent.clientX - rect.left) / rect.width);
    const v = clamp01((moveEvent.clientY - rect.top) / rect.height);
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

export function initWarpMeshEditor({ stage, getWarp, setMesh, onChange }) {
  if (!stage) return null;
  if (editor && editor.stage === stage) return editor;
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
      if (event.key === "ArrowLeft") u = clamp01(u - step);
      else if (event.key === "ArrowRight") u = clamp01(u + step);
      else if (event.key === "ArrowUp") v = clamp01(v - step);
      else if (event.key === "ArrowDown") v = clamp01(v + step);
      else return;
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

export function renderWarpMeshEditor(warp) {
  if (!editor) return;
  const points = normalizedMeshPoints(warp?.mesh) || createDefaultWarpMesh();
  placeHandles(points);
}

export function warpMeshEditorReady() {
  return Boolean(editor);
}
