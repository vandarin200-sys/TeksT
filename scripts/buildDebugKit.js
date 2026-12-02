// Packs Releases/TeksT-debug.zip after `npm run package:uxp:trace`: what to send
// to a Windows user whose UXP panel stays empty. One double click installs the
// trace build through the regular installer and writes a report (docs/uxp.md).
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { zipSync } = require("fflate");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file));
const crlf = (buffer) => Buffer.from(buffer.toString("utf8").replace(/\r?\n/g, "\r\n"), "utf8");

const zip = zipSync({
  "TeksT-debug/TeksT-debug.cmd": crlf(read("scripts/debug-kit/TeksT-debug.cmd")),
  "TeksT-debug/installer/collect.ps1": crlf(read("scripts/debug-kit/collect.ps1")),
  // As it is: its BOM and accents matter to PowerShell 5.1
  "TeksT-debug/installer/install.ps1": read("installer/install.ps1"),
  "TeksT-debug/TeksT-UXP-trace.ccx": read("Releases/TeksT-UXP-trace.ccx"),
}, { level: 9 });

const target = path.join(root, "Releases/TeksT-debug.zip");
fs.writeFileSync(target, zip);
console.log("Debug kit ready: Releases/TeksT-debug.zip (" + zip.length + " bytes, sha256 " + crypto.createHash("sha256").update(zip).digest("hex") + ")");

