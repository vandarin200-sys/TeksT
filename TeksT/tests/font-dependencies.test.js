import assert from "node:assert/strict";
import test from "node:test";
import { createFontFixture } from "./font-fixture.js";
import {
  collectFontDependencies,
  downloadFontDependency,
  inspectFontBytes,
  validateFontBytes
} from "../js/font-dependencies.js";

test("collects one dependency per exact preset face with a verified source", () => {
  const dependencies = collectFontDependencies([
    { id: "caveat-one", name: "One", category: "manga", typography: { fontFamily: "Caveat", fontPostScript: "Caveat-Bold" } },
    { id: "caveat-two", name: "Two", category: "cartoon", typography: { fontFamily: "Caveat", fontPostScript: "Caveat-Bold" } },
    { id: "anton", name: "Impact", category: "comic", typography: { fontFamily: "Anton", fontPostScript: "Anton-Regular" } }
  ]);
  assert.equal(dependencies.length, 2);
  assert.equal(dependencies.find((item) => item.family === "Caveat").presets.length, 2);
  assert.equal(dependencies.find((item) => item.family === "Caveat").downloadable, true);
  assert.match(dependencies.find((item) => item.family === "Caveat").downloadUrl, /^https:\/\/raw\.githubusercontent\.com\//);
});

test("validates static faces and requested weights in variable fonts", () => {
  const anton = createFontFixture({ family: "Anton", postScript: "Anton-Regular" });
  const caveat = createFontFixture({
    family: "Caveat",
    postScript: "Caveat-Regular",
    weightRange: { min: 400, max: 700 }
  });
  assert.ok(inspectFontBytes(anton));
  assert.equal(validateFontBytes(anton, {
    family: "Anton",
    postScript: "Anton-Regular",
    weight: "400"
  }).valid, true);
  assert.equal(validateFontBytes(caveat, {
    family: "Caveat",
    postScript: "Caveat-Bold",
    weight: "700",
    variable: true
  }).valid, true);
  assert.equal(validateFontBytes(caveat, {
    family: "Caveat",
    postScript: "Caveat-Bold",
    weight: "800",
    variable: true
  }).valid, false);
  assert.equal(validateFontBytes(anton, {
    family: "Other Font",
    postScript: "OtherFont-Regular",
    weight: "400"
  }).valid, false);
  assert.equal(inspectFontBytes(new Uint8Array([0, 1, 0, 0, 0, 0])), null);
});

test("downloads and validates font bytes and the matching license with streaming progress", async () => {
  const bytes = createFontFixture({ family: "Anton", postScript: "Anton-Regular" });
  const dependency = collectFontDependencies([
    { id: "anton", name: "Impact", category: "comic", typography: { fontFamily: "Anton", fontPostScript: "Anton-Regular" } }
  ])[0];
  const progress = [];
  let call = 0;
  const fetchImpl = async () => {
    call += 1;
    if (call === 2) {
      return {
        ok: true,
        status: 200,
        text: async () => "This Font Software is licensed under the SIL Open Font License, Version 1.1."
      };
    }
    let read = false;
    return {
      ok: true,
      status: 200,
      headers: { get: () => String(bytes.length) },
      body: {
        getReader: () => ({
          read: async () => {
            if (read) return { done: true };
            read = true;
            return { done: false, value: bytes };
          }
        })
      }
    };
  };
  const result = await downloadFontDependency(dependency, { fetchImpl, onProgress: (loaded, total) => progress.push([loaded, total]) });
  assert.equal(result.size, bytes.length);
  assert.equal(result.metadata.postScriptNames[0], "Anton-Regular");
  assert.equal(result.checksum.length, 8);
  assert.deepEqual(progress[0], [bytes.length, bytes.length]);
  assert.equal(call, 2);
});

test("rejects a mismatched font license and honors an aborted request", async () => {
  const bytes = createFontFixture({ family: "Anton", postScript: "Anton-Regular" });
  const dependency = collectFontDependencies([
    { id: "anton", name: "Impact", category: "comic", typography: { fontFamily: "Anton", fontPostScript: "Anton-Regular" } }
  ])[0];
  let call = 0;
  await assert.rejects(() => downloadFontDependency(dependency, {
    fetchImpl: async () => {
      call += 1;
      return call === 1
        ? { ok: true, status: 200, arrayBuffer: async () => bytes.buffer }
        : { ok: true, status: 200, text: async () => "not a font license" };
    }
  }), /license does not match/);

  const controller = new AbortController();
  controller.abort();
  await assert.rejects(() => downloadFontDependency(dependency, {
    signal: controller.signal,
    fetchImpl: async (_url, options) => {
      if (options.signal.aborted) throw new DOMException("Aborted", "AbortError");
      throw new Error("Request should have been aborted.");
    }
  }), /Aborted/);
});
