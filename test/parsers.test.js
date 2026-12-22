import test from "node:test";
import assert from "node:assert/strict";
import { parseQrc, parseTtml, parseLrc, parseLyricsfileYaml, chooseBest } from "../src/index.js";

test("parses QQ QRC into Mochy word timestamps", () => {
  const qrc = `<QrcInfos><LyricInfo><Lyric_1 LyricContent="[ti:Demo]
[1000,900]Hello (1000,300)world(1300,600)"/></LyricInfo></QrcInfos>`;
  const result = parseQrc(qrc);
  assert.match(result, /^\[00:01\]<00:01>Hello /);
  assert.match(result, /<00:01\.3>world/);
});

test("parses TTML syllable spans", () => {
  const ttml = `<tt><body><div><p begin="00:00:01.000"><span begin="00:00:01.000">hel</span><span begin="00:00:01.300">lo</span></p></div></body></tt>`;
  assert.equal(parseTtml(ttml), "[00:01]<00:01>hel<00:01.3>lo");
});

test("parses LRC lines", () => {
  assert.equal(parseLrc("[00:01.20]First line\n[00:03.40]Second line"), "[00:01.2]First line\n[00:03.4]Second line");
});

test("parses word-synced LRCLIB Lyricsfile YAML", () => {
  const yaml = `lines:
  - text: "Hello world"
    start_ms: 1000
    words:
      - text: "Hello "
        start_ms: 1000
      - text: world
        start_ms: 1500`;
  assert.equal(parseLyricsfileYaml(yaml), "[00:01]<00:01>Hello <00:01.5>world");
});

test("prefers word sync over plain lyrics", () => {
  const best = chooseBest([
    { level: "plain", score: 1, plainLyrics: "x" },
    { level: "word", score: 0.7, syncedLyrics: "y" }
  ]);
  assert.equal(best.level, "word");
});
