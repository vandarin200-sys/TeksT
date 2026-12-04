/**
 * TeksT Preset Metadata
 * Persists TeksT preset ownership on a Photoshop text layer via the layer's
 * XMP metadata (XMPMetadataAsUTF8), which survives save/close/reopen.
 * Format: a minimal XMP packet containing a base64-encoded JSON payload
 * prefixed with the marker "TEKST_META:".
 */

const _uxpRequire = (name) => {
  try {
    const nativeRequire = typeof globalThis !== "undefined" ? globalThis.require : null;
    if (typeof nativeRequire === "function") return nativeRequire(name);
    if (typeof window !== "undefined" && typeof window.require === "function") return window.require(name);
  } catch (_) {}
  return {};
};
const { action, core, app } = _uxpRequire("photoshop");

const MARKER = "TEKST_META:";
const NS_URI = "http://teksT.app/ns/";

function toBase64(str) {
  try {
    return btoa(unescape(encodeURIComponent(str)));
  } catch (_) {
    try { return btoa(str); } catch (__) { return ""; }
  }
}

function fromBase64(b64) {
  try {
    return decodeURIComponent(escape(atob(b64)));
  } catch (_) {
    try { return atob(b64); } catch (__) { return ""; }
  }
}

function makeXmpPacket(jsonStr) {
  const b64 = toBase64(jsonStr);
  return (
    '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>\n' +
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">\n' +
    ' <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">\n' +
    '  <rdf:Description rdf:about="" xmlns:tekst="' + NS_URI + '">\n' +
    '   <tekst:meta>' + MARKER + b64 + '</tekst:meta>\n' +
    '  </rdf:Description>\n' +
    ' </rdf:RDF>\n' +
    '</x:xmpmeta>\n' +
    '<?xpacket end="w"?>'
  );
}

function parseMetaFromXmp(xmpStr) {
  if (!xmpStr || typeof xmpStr !== "string") return null;
  const m = xmpStr.match(/TEKST_META:([A-Za-z0-9+/=]+)/);
  if (!m) return null;
  const jsonStr = fromBase64(m[1]);
  if (!jsonStr) return null;
  try {
    const obj = JSON.parse(jsonStr);
    if (obj && obj.plugin === "TeksT" && obj.managed === true) return obj;
  } catch (_) {}
  return null;
}

export async function readLayerMeta(layer) {
  if (!layer) return null;
  let id = null;
  try { id = layer.id; } catch (_) { id = null; }
  if (id == null) return null;
  try {
    const res = await action.batchPlay(
      [
        {
          _obj: "get",
          _target: [
            { _property: "XMPMetadataAsUTF8" },
            { _ref: "layer", _id: id }
          ],
          _options: { dialogOptions: "dontDisplay" }
        }
      ],
      { synchronousExecution: true }
    );
    const xmp = res && res[0] ? res[0].XMPMetadataAsUTF8 : null;
    return parseMetaFromXmp(xmp);
  } catch (_) {
    return null;
  }
}

export async function readLayerMetaSync(layer) {
  // Synchronous best-effort read using synchronousExecution.
  if (!layer) return null;
  let id = null;
  try { id = layer.id; } catch (_) { id = null; }
  if (id == null) return null;
  try {
    const res = action.batchPlay(
      [
        {
          _obj: "get",
          _target: [
            { _property: "XMPMetadataAsUTF8" },
            { _ref: "layer", _id: id }
          ],
          _options: { dialogOptions: "dontDisplay" }
        }
      ],
      { synchronousExecution: true }
    );
    const xmp = res && res[0] ? res[0].XMPMetadataAsUTF8 : null;
    return parseMetaFromXmp(xmp);
  } catch (_) {
    return null;
  }
}

export async function writeLayerMeta(layer, meta) {
  if (!layer) return false;
  let id = null;
  try { id = layer.id; } catch (_) { id = null; }
  if (id == null) return false;
  const payload = { plugin: "TeksT", managed: true, ...meta };
  const jsonStr = JSON.stringify(payload);
  const xmp = makeXmpPacket(jsonStr);
  // Prefer direct batchPlay (works inside an existing modal session, e.g.
  // during Apply). Fall back to executeAsModal when not already modal.
  try {
    await action.batchPlay(
      [
        {
          _obj: "set",
          _target: [
            { _ref: "property", _property: "XMPMetadataAsUTF8" },
            { _ref: "layer", _id: id }
          ],
          to: { _obj: "layer", XMPMetadataAsUTF8: xmp },
          _options: { dialogOptions: "dontDisplay" }
        }
      ],
      {}
    );
    return true;
  } catch (err) {
    try {
      await core.executeAsModal(async () => {
        await action.batchPlay(
          [
            {
              _obj: "set",
              _target: [
                { _ref: "property", _property: "XMPMetadataAsUTF8" },
                { _ref: "layer", _id: id }
              ],
              to: { _obj: "layer", XMPMetadataAsUTF8: xmp },
              _options: { dialogOptions: "dontDisplay" }
            }
          ],
          {}
        );
      }, { commandName: "TeksT: save preset metadata" });
      return true;
    } catch (_) {
      return false;
    }
  }
}

export function findLayerById(doc, targetId) {
  if (!doc || targetId == null) return null;
  const walk = (layers) => {
    if (!Array.isArray(layers)) return null;
    for (const layer of layers) {
      try {
        if (layer && layer.id === targetId) return layer;
      } catch (_) {}
      try {
        if (layer && layer.layers) {
          const found = walk(layer.layers);
          if (found) return found;
        }
      } catch (_) {}
    }
    return null;
  };
  try {
    return walk(doc.layers || []);
  } catch (_) {
    return null;
  }
}

export async function removeLayerById(doc, targetId) {
  const layer = findLayerById(doc, targetId);
  if (!layer) return false;
  try {
    try { await layer.delete(); } catch (_) {}
    return true;
  } catch (_) {
    try {
      await core.executeAsModal(async () => { try { await layer.delete(); } catch (_) {} }, { commandName: "TeksT: remove managed layer" });
      return true;
    } catch (__) {
      return false;
    }
  }
}

export function buildMeta({ preset, layer, groupId, managedLayers }) {
  const now = new Date().toISOString();
  let layerId = null;
  try { layerId = layer.id; } catch (_) { layerId = null; }
  return {
    plugin: "TeksT",
    managed: true,
    presetId: preset.id,
    presetName: preset.name,
    version: 1,
    originalTextLayerId: layerId,
    groupId: groupId,
    managedLayers: Array.isArray(managedLayers) ? managedLayers : [],
    managedEffects: [],
    createdAt: now,
    updatedAt: now
  };
}
