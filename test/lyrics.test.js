import test from "node:test";
import assert from "node:assert/strict";
import { parseLrc, parseTtml, parseQrc, seconds } from "../src/index.js";

test("normalizes overlong seconds", () => {
  assert.equal(seconds("01:60.00"), 120);
});

test("parses and sorts LRC lines", () => {
  assert.equal(parseLrc("[00:10.00]second\n[00:02.00]first"),
    "[00:02.00]first\n[00:10.00]second");
});

test("parses TTML word timing", () => {
  const input = '<p begin="00:01.00"><span begin="00:01.00">Hello</span><span begin="00:01.50">world</span></p>';
  assert.equal(parseTtml(input), "[00:01.00]<00:01.00>Hello<00:01.50>world");
});

test("parses QRC word timing", () => {
  const input = '[1000,2000](1000,400)Hello(1500,500) world';
  assert.equal(parseQrc(input), "[00:01.00]<00:01.00>Hello<00:01.50> world");
});
