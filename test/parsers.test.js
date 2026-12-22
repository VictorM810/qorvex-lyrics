import test from "node:test";
import assert from "node:assert/strict";
import worker, { parseLrc, parseTtml, parseQrc, parseLyricsPlus, parseLyricsFile, parseEnhancedLrc, seconds, norm, similarity, score, candidateDetails, variants, artistVariants, pick, analyzeTiming, isDuet, splitArtists } from "../src/index.js";

test("seconds accepts TTML clock and unit values", () => {
  assert.equal(seconds("00:01:02.500"), 62.5); assert.equal(seconds("12.5s"), 12.5); assert.equal(seconds("250ms"), .25); assert.equal(seconds("01:60.00"), 120);
});
test("LRC timestamps are normalized and sorted", () => assert.equal(parseLrc("[01:60.00]second\n[00:04.25]first"), "[00:04.25]first\n[02:00.00]second"));
test("LRC offset metadata is applied", () => assert.equal(parseLrc("[offset:1200]\n[00:01.00]hello\n[00:02.00]world"), "[00:02.20]hello\n[00:03.20]world"));
test("TTML keeps word timing and whitespace", () => {
  const x = '<tt><body><p begin="00:00:01.000"><span begin="00:00:01.000">Hello </span><span begin="00:00:01.400">world</span></p></body></tt>';
  assert.equal(parseTtml(x), "[00:01.00]<00:01.00>Hello <00:01.40>world");
});
test("TTML preserves two speakers and background markers", () => {
  const x = '<p begin="1s"><span begin="1s" ttm:agent="v1">Lead </span><span begin="1.5s" ttm:agent="v2">Reply </span><span ttm:role="x-bg"><span begin="2s" ttm:agent="v1">echo</span></span></p>';
  assert.equal(parseTtml(x), "[00:01.00]{agent:v1}<00:01.00>Lead {agent:v2}<00:01.50>Reply {agent:v1}{bg}<00:02.00>echo");
});
test("QRC maps text before timing tuples including first word", () => {
  const x = "[292000,2000]Let (292333,136)it (292469,97)come (292566,202)to (293301,377)you(293678,565)";
  assert.equal(parseQrc(x), "[04:52.00]<04:52.33>Let <04:52.47>it <04:52.57>come <04:53.30>to <04:53.68>you");
});
test("QRC accepts tuple-before-word compatibility form", () => assert.equal(parseQrc("[1000,2000](1000,500)hello (1500,500)world"), "[00:01.00]<00:01.00>hello <00:01.50>world"));
test("QRC applies its offset tag", () => assert.equal(parseQrc("[offset:500]\n[1000,1000](1000,500)hello (1500,500)world"), "[00:01.50]<00:01.50>hello <00:02.00>world"));
test("QRC decodes escaped XML payload", () => assert.equal(parseQrc('<LyricContent="[1000,1000]Hi (1000,500)there"/>'), "[00:01.00]<00:01.00>Hi <00:01.00>there"));
test("normalization tolerates accents and punctuation", () => { assert.equal(norm("Enemigos (Live!)"), "enemigos live"); assert.ok(similarity("Carne", "Carne (Remix)") > .8); });
test("artist matching supports multi-artist credits", () => {
  assert.deepEqual(splitArtists("Oscar Maydon, Fuerza Regida"), ["Oscar Maydon", "Fuerza Regida"]);
  assert.ok(score({ title: "Tu Boda", artist: "Fuerza Regida" }, "Tu Boda", "Oscar Maydon, Fuerza Regida", 0) > .8);
  assert.ok(artistVariants("Tu Boda feat. Fuerza Regida").includes("Fuerza Regida"));
});
test("candidate scoring rejects wrong artist and penalizes large duration mismatch", () => {
  assert.ok(score({ title: "Carne", artist: "Bebeshito", duration: 180 }, "Carne", "Bebeshito", 180) > .9);
  assert.ok(score({ title: "Carne", artist: "Otro artista", duration: 400 }, "Carne", "Bebeshito", 180) < .7);
  assert.ok(score({ title: "Song", artist: "Artist", duration: 205 }, "Song", "Artist", 180) < .7);
  assert.equal(candidateDetails({ title: "Song", artist: "Artist", duration: 180 }, "Song", "Artist", 180).durationStatus, "close");
  assert.equal(candidateDetails({ title: "Song", artist: "Artist" }, "Song", "Artist", 180).durationStatus, "unknown");
});
test("title and artist variants are bounded", () => { assert.ok(variants("Song (Live)").includes("Song")); assert.ok(artistVariants("Artist feat. Guest").includes("Guest")); });
test("LyricsPlus converts word timing from milliseconds", () => {
  const x = { type: "Word", lyrics: [{ time: 1000, duration: 900, text: "hello world", syllabus: [{ time: 1000, duration: 300, text: "hello " }, { time: 1300, duration: 600, text: "world" }] }] };
  const parsed = parseLyricsPlus(x); assert.equal(parsed.lyrics, "[00:01.00]<00:01.00>hello <00:01.30>world"); assert.equal(parsed.syncLevel, "word");
});
test("LyricsPlus preserves duet singer markers and background tags", () => {
  const x = { type: "Word", metadata: { agents: { v1: { type: "person", alias: "v1" }, v2: { type: "person", alias: "v2" } } }, lyrics: [
    { time: 1000, text: "hello", syllabus: [{ time: 1000, text: "hello" }], element: { singer: "v1" } },
    { time: 2000, text: "world", syllabus: [{ time: 2000, text: "world" }], element: { singer: "v2", isBackground: true } }
  ] };
  const parsed = parseLyricsPlus(x); assert.match(parsed.lyrics, /\{agent:v1\}/); assert.match(parsed.lyrics, /\{agent:v2\}\{bg\}/); assert.equal(parsed.duet, true); assert.equal(isDuet(parsed.lyrics), true);
});
test("LyricsPlus falls back to line timing when word timing is absent", () => {
  const x = { type: "Line", lyrics: [{ time: 2500, duration: 1000, text: "A lyric line" }] };
  const parsed = parseLyricsPlus(x); assert.equal(parsed.lyrics, "[00:02.50]<00:02.50>A lyric line"); assert.equal(parsed.syncLevel, "line");
});
test("Lyricsfile parser returns word-level timing", () => {
  const yaml = `version: "1.0"\nmetadata:\n  title: Small Hours\nlines:\n  - text: "Stay until morning"\n    words:\n      - text: "Stay "\n        start_ms: 4200\n        end_ms: 4800\n      - text: "until "\n        start_ms: 4800\n        end_ms: 5400\n      - text: morning\n        start_ms: 5400\n        end_ms: 6800\n    start_ms: 4200\n    end_ms: 6800\n`;
  assert.equal(parseLyricsFile(yaml), "[00:04.20]<00:04.20>Stay <00:04.80>until <00:05.40>morning");
});
test("Lyricsfile parser keeps line-only Lyricsfile as line-sync", () => {
  const yaml = `version: '1.0'\nlines:\n  - text: 'First line'\n    start_ms: 1000\n    end_ms: 2000\n  - text: 'Second line'\n    start_ms: 2500\n    end_ms: 3500\n`;
  assert.equal(parseLyricsFile(yaml), "[00:01.00]First line\n[00:02.50]Second line");
});
test("timing validator rejects lyrics collapsed at 0:00", () => {
  const broken = Array.from({ length: 10 }, (_, i) => `[00:00.00]line ${i}`).join("\n");
  assert.equal(analyzeTiming(broken, 220).valid, false);
  assert.equal(analyzeTiming(broken, 220).reason, "timestamps-concentrated");
});
test("timing validator accepts a distributed song timeline", () => {
  const good = [0, 12, 24, 36, 48, 60, 72].map(t => `[${String(Math.floor(t/60)).padStart(2,"0")}:${(t%60).toFixed(2).padStart(5,"0")}]line`).join("\n");
  assert.equal(analyzeTiming(good, 180).valid, true);
});
test("selection prefers a real duet for a multi-artist request", () => {
  const ordinary = { lyrics: "[00:01.00]<00:01.00>line", syncLevel: "syllable", match: .98, source: "Better TTML" };
  const duet = { lyrics: "[00:01.00]{agent:v1}<00:01.00>one\n[00:02.00]{agent:v2}<00:02.00>two", syncLevel: "word", match: .90, source: "LyricsPlus" };
  assert.equal(pick([ordinary, duet], 200, "Artist A, Artist B").source, "LyricsPlus");
});
test("selection prefers word/syllable timing over line sync for comparable matches", () => {
  const line = { lyrics: "[00:01.00]one\n[00:02.00]two", syncLevel: "line", match: .99, source: "Line provider" };
  const word = { lyrics: "[00:01.00]<00:01.00>one\n[00:02.00]<00:02.00>two", syncLevel: "word", match: .91, source: "Word provider" };
  assert.equal(pick([line, word], 0, "Artist").source, "Word provider");
});
test("manifest, health and diagnostics report 0.4.4", async () => {
  const m = await (await worker.fetch(new Request("https://qorvex.test/manifest.json"))).json();
  const h = await (await worker.fetch(new Request("https://qorvex.test/health"))).json();
  const d = await (await worker.fetch(new Request("https://qorvex.test/diagnostics"))).json();
  assert.equal(m.version, "0.4.4"); assert.deepEqual(m.resources, ["lyrics"]); assert.equal(h.version, "0.4.4"); assert.equal(d.version, "0.4.4");
  assert.equal(d.syncPolicy.searchParallel, true); assert.equal(d.syncPolicy.automaticOffset, false); assert.ok(d.availableProviders.includes("AMLL TTML"));
});
test("lyrics endpoint validates required parameters", async () => {
  const r = await worker.fetch(new Request("https://qorvex.test/lyrics?title=Song"));
  assert.equal(r.status, 400); assert.match((await r.json()).error, /artist/);
});


test("featured artists split correctly with feat. and ft.", () => {
  assert.deepEqual(splitArtists("Artist feat. Guest"), ["Artist", "Guest"]);
  assert.deepEqual(splitArtists("Artist ft Guest"), ["Artist", "Guest"]);
});
test("Unison enhanced LRC keeps word timestamps", () => {
  assert.equal(
    parseEnhancedLrc("[00:01.00]<00:01.00>Hello <00:01.45>there"),
    "[00:01.00]<00:01.00>Hello <00:01.45>there"
  );
});
test("TTML provider label is not treated as syllable timing when only line timestamps exist", async () => {
  const { analyzeTiming } = await import("../src/index.js");
  const timing = analyzeTiming("[00:01.00]First line\n[00:04.00]Second line", 180);
  assert.equal(timing.level, "line");
  assert.equal(timing.wordCount, 0);
});
