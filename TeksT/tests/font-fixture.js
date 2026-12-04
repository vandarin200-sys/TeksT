function encodeUtf16Be(value) {
  const bytes = new Uint8Array(value.length * 2);
  for (let i = 0; i < value.length; i += 1) {
    bytes[i * 2] = value.charCodeAt(i) >> 8;
    bytes[i * 2 + 1] = value.charCodeAt(i) & 0xff;
  }
  return bytes;
}

function makeNameTable(family, postScript) {
  const records = [
    { id: 1, value: family },
    { id: 16, value: family },
    { id: 6, value: postScript }
  ];
  const strings = records.map((record) => encodeUtf16Be(record.value));
  const storageOffset = 6 + records.length * 12;
  const length = storageOffset + strings.reduce((sum, item) => sum + item.length, 0);
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 0, false);
  view.setUint16(2, records.length, false);
  view.setUint16(4, storageOffset, false);
  let stringOffset = 0;
  for (let i = 0; i < records.length; i += 1) {
    const record = 6 + i * 12;
    view.setUint16(record, 3, false);
    view.setUint16(record + 2, 1, false);
    view.setUint16(record + 4, 0x0409, false);
    view.setUint16(record + 6, records[i].id, false);
    view.setUint16(record + 8, strings[i].length, false);
    view.setUint16(record + 10, stringOffset, false);
    bytes.set(strings[i], storageOffset + stringOffset);
    stringOffset += strings[i].length;
  }
  return bytes;
}

function makeFvarTable(weightRange) {
  if (!weightRange) return null;
  const bytes = new Uint8Array(36);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 1, false);
  view.setUint16(2, 0, false);
  view.setUint16(4, 16, false);
  view.setUint16(6, 2, false);
  view.setUint16(8, 1, false);
  view.setUint16(10, 20, false);
  view.setUint16(12, 0, false);
  view.setUint16(14, 0, false);
  bytes.set([0x77, 0x67, 0x68, 0x74], 16);
  view.setInt32(20, weightRange.min * 65536, false);
  view.setInt32(24, (weightRange.default || 400) * 65536, false);
  view.setInt32(28, weightRange.max * 65536, false);
  return bytes;
}

export function createFontFixture({ family, postScript, weightRange }) {
  const tables = [
    ["head", new Uint8Array(54)],
    ["maxp", new Uint8Array(6)],
    ["cmap", new Uint8Array(4)],
    ["glyf", new Uint8Array([0])],
    ["loca", new Uint8Array(2)],
    ["name", makeNameTable(family, postScript)]
  ];
  const fvar = makeFvarTable(weightRange);
  if (fvar) tables.push(["fvar", fvar]);

  let offset = 12 + tables.length * 16;
  const locations = tables.map(([tag, bytes]) => {
    offset = (offset + 3) & ~3;
    const location = { tag, bytes, offset };
    offset += bytes.length;
    return location;
  });
  const result = new Uint8Array(Math.max(1024, offset));
  const view = new DataView(result.buffer);
  view.setUint32(0, 0x00010000, false);
  view.setUint16(4, tables.length, false);
  for (let i = 0; i < locations.length; i += 1) {
    const location = locations[i];
    const record = 12 + i * 16;
    for (let j = 0; j < 4; j += 1) result[record + j] = location.tag.charCodeAt(j);
    view.setUint32(record + 8, location.offset, false);
    view.setUint32(record + 12, location.bytes.length, false);
    result.set(location.bytes, location.offset);
  }
  return result;
}
