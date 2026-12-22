import test from "node:test";
import assert from "node:assert/strict";
import { parseLrc, parseTtml, parseQrc, seconds } from "../src/index.js";

test("seconds accepts TTML clock and unit values", () => {
  assert.equal(seconds("00:01:02.500"), 62.5);
  assert.equal(seconds("12.5s"), 12.5);
  assert.equal(seconds("250ms"), 0.25);
  assert.equal(seconds("01:60.00"), 120);
});

test("LRC timestamps are normalized and sorted", () => {
  const result = parseLrc("[01:60.00]second\n[00:04.25]first");
  assert.equal(result, "[00:04.25]first\n[02:00.00]second");
});

test("TTML preserves spaces between timed spans", () => {
  const input = `<tt><body><p begin="00:00:01.000"><span begin="00:00:01.000">Hello </span><span begin="00:00:01.400">world</span></p></body></tt>`;
  assert.equal(parseTtml(input), "[00:01.00]<00:01.00>Hello <00:01.40>world");
});

test("TTML accepts seconds-based timing", () => {
  const input = `<p begin="1.2s"><span begin="1.2s">One </span><span begin="1.8s">two</span></p>`;
  assert.equal(parseTtml(input), "[00:01.20]<00:01.20>One <00:01.80>two");
});

test("QRC keeps token timing and text", () => {
  const input = `[1000,2000](1000,500)hello (1500,500)world`;
  assert.equal(parseQrc(input), "[00:01.00]<00:01.00>hello <00:01.50>world");
});

test("malformed timed lyric input returns null", () => {
  assert.equal(parseTtml("<tt><body></body></tt>"), null);
  assert.equal(parseLrc("not timed lyrics"), null);
  assert.equal(parseQrc("not qrc"), null);
});

test("manifest follows Mochy's lyrics-provider contract", async () => {
  const { default: worker } = await import("../src/index.js");
  const response = await worker.fetch(new Request("https://qorvex.test/manifest.json"));
  const manifest = await response.json();
  assert.equal(response.status, 200);
  assert.equal(manifest.id, "qorvex-lyrics");
  assert.equal(manifest.version, "0.2.2");
  assert.deepEqual(manifest.resources, ["lyrics"]);
});

test("health reports the same project version", async () => {
  const { default: worker } = await import("../src/index.js");
  const response = await worker.fetch(new Request("https://qorvex.test/health"));
  const health = await response.json();
  assert.equal(response.status, 200);
  assert.equal(health.version, "0.2.2");
});
