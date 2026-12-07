const MAX_ZIP_SIZE = 64 * 1024 * 1024;
const encoder = new TextEncoder();
const crcTable = new Uint32Array(256);

for (let index = 0; index < crcTable.length; index += 1) {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  crcTable[index] = value >>> 0;
}

const crc32 = (bytes) => {
  let value = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    value = crcTable[(value ^ bytes[index]) & 0xff] ^ (value >>> 8);
  }
  return (value ^ 0xffffffff) >>> 0;
};

const safeArchiveName = (name) =>
  String(name || "Font_Family")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/[. ]+$/g, "")
    .trim()
    .slice(0, 100) || "Font_Family";

const uniqueFontFiles = (files) => {
  const used = new Set();
  return files.map((file) => {
    const original = String(file.fileName || `font-${file.id}.otf`)
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
      .replace(/[. ]+$/g, "")
      .trim() || `font-${file.id}.otf`;
    const dot = original.lastIndexOf(".");
    const stem = dot > 0 ? original.slice(0, dot) : original;
    const extension = dot > 0 ? original.slice(dot) : ".otf";
    let fileName = `${stem}${extension}`;
    for (let suffix = 2; used.has(fileName.toLowerCase()); suffix += 1) {
      fileName = `${stem}-${suffix}${extension}`;
    }
    used.add(fileName.toLowerCase());
    return { ...file, fileName };
  });
};

const makeHeader = (length, signature) => {
  const header = new Uint8Array(length);
  new DataView(header.buffer).setUint32(0, signature, true);
  return header;
};

const makeDosTimestamp = (date) => ({
  time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
  date: ((Math.max(1980, date.getFullYear()) - 1980) << 9) |
    ((date.getMonth() + 1) << 5) |
    date.getDate()
});

export const createFontFinderZip = (files) => {
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error("No downloadable font files were selected.");
  }

  const entries = uniqueFontFiles(files);
  const localRecords = [];
  const centralRecords = [];
  const timestamp = makeDosTimestamp(new Date());
  let totalSize = 0;
  let localOffset = 0;

  entries.forEach((file) => {
    const bytes = file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes);
    totalSize += bytes.byteLength;
    if (totalSize > MAX_ZIP_SIZE) throw new Error("The font family exceeds the 64 MB ZIP size limit.");

    const nameBytes = encoder.encode(file.fileName);
    if (nameBytes.length > 0xffff) throw new Error("A font filename is too long to add to the ZIP.");
    const checksum = crc32(bytes);
    const localHeader = makeHeader(30, 0x04034b50);
    const localView = new DataView(localHeader.buffer);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, timestamp.time, true);
    localView.setUint16(12, timestamp.date, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, bytes.byteLength, true);
    localView.setUint32(22, bytes.byteLength, true);
    localView.setUint16(26, nameBytes.length, true);
    localRecords.push(localHeader, nameBytes, bytes);

    const centralHeader = makeHeader(46, 0x02014b50);
    const centralView = new DataView(centralHeader.buffer);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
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
  const endRecord = makeHeader(22, 0x06054b50);
  const endView = new DataView(endRecord.buffer);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, localOffset, true);

  return new Blob([...localRecords, ...centralRecords, endRecord], { type: "application/zip" });
};

export const downloadFontFinderZip = (files, familyName) => {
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
