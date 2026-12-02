const esbuild = require("esbuild");
const path = require("path");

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
