const esbuild = require("esbuild");
const path = require("path");
const fs = require("fs");

const root = path.join(__dirname, "..");
const manifestPath = path.join(root, "manifest.json");
const htmlPath = path.join(root, "index.html");
const entryPath = path.join(root, "src", "main.ts");

function validateUxPBundle() {
  if (!fs.existsSync(entryPath)) throw new Error(`Missing source entrypoint: ${entryPath}`);
  if (!fs.existsSync(htmlPath)) throw new Error(`Missing HTML entrypoint: ${htmlPath}`);
  if (!fs.existsSync(manifestPath)) throw new Error(`Missing manifest: ${manifestPath}`);

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (manifest.main !== "index.html") throw new Error('manifest.json "main" must be "index.html".');
  if (manifest.manifestVersion !== 5) throw new Error("manifest.json manifestVersion must be 5.");
  if (!manifest.entrypoints?.some((entry) => entry.type === "panel" && entry.id === "tekstPanel")) {
    throw new Error('manifest.json must define panel entrypoint "tekstPanel".');
  }

  const html = fs.readFileSync(htmlPath, "utf8");
  for (const match of html.matchAll(/<script\b([^>]*)>/gi)) {
    const src = match[1].match(/\bsrc\s*=\s*["']([^"']+)["']/i);
    if (!src || !src[1].trim()) {
      throw new Error("index.html contains an inline <script>. UXP plugins require external script files.");
    }
    const scriptPath = path.resolve(root, path.dirname(manifest.main), src[1]);
    if (!fs.existsSync(scriptPath)) {
      throw new Error(`Script referenced by index.html does not exist: ${src[1]}`);
    }
  }
  const main = fs.readFileSync(entryPath, "utf8");
  const ids = new Set(Array.from(html.matchAll(/\bid="([^"]+)"/g), (match) => match[1]));
  const referencedIds = new Set();
  for (const match of main.matchAll(/(?:getRequiredElement|getOptionalElement|byId)<[^>]*>\("([^"]+)"\)|(?:getRequiredElement|getOptionalElement|byId)\("([^"]+)"\)/g)) {
    referencedIds.add(match[1] || match[2]);
  }
  for (const match of main.matchAll(/bind(?:Click|Input)\("([^"]+)"/g)) referencedIds.add(match[1]);
  const missing = Array.from(referencedIds).filter((id) => !ids.has(id)).sort();
  if (missing.length) throw new Error(`HTML elements missing for src/main.ts: ${missing.join(", ")}`);
}

const watch = process.argv.includes("--watch");
const options = {
  entryPoints: [path.join(__dirname, "..", "src", "main.ts")],
  outfile: path.join(__dirname, "..", "dist", "main.js"),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["chrome90"],
  sourcemap: watch,
  external: ["photoshop", "uxp"],
};

async function build() {
  validateUxPBundle();
  if (watch) {
    const context = await esbuild.context(options);
    await context.watch();
    console.log("Watching TeksT source...");
  } else {
    await esbuild.build(options);
    console.log("Built dist/main.js");
  }
}

build().catch((error) => {
  console.error(error);
  process.exit(1);
});
