const esbuild = require("esbuild");
const path = require("path");
const fs = require("fs");

const outfile = path.join(__dirname, "..", "dist-tests", "engines.test.js");
fs.mkdirSync(path.dirname(outfile), { recursive: true });

esbuild.build({
  entryPoints: [path.join(__dirname, "..", "tests", "engines.test.ts")],
  outfile,
  bundle: true,
  format: "cjs",
  platform: "node",
  target: ["node18"],
  external: ["photoshop", "uxp"],
}).then(() => {
  const result = require("child_process").spawnSync(process.execPath, ["--test", outfile], { stdio: "inherit" });
  process.exit(result.status === null ? 1 : result.status);
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
