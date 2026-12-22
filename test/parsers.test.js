import test from "node:test";
import assert from "node:assert/strict";
import worker, { parseLrc, parseTtml, parseQrc, parseLyricsPlus, seconds, norm, similarity, score, candidateDetails, variants, artistVariants, pick } from "../src/index.js";

test("seconds accepts TTML clock and unit values", () => {
  assert.equal(seconds("00:01:02.500"), 62.5); assert.equal(seconds("12.5s"), 12.5); assert.equal(seconds("250ms"), .25); assert.equal(seconds("01:60.00"), 120);
});
test("LRC timestamps are normalized and sorted", () => assert.equal(parseLrc("[01:60.00]second\n[00:04.25]first"), "[00:04.25]first\n[02:00.00]second"));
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
test("QRC decodes escaped XML payload", () => assert.equal(parseQrc('<LyricContent="[1000,1000]Hi (1000,500)there"/>'), "[00:01.00]<00:01.00>Hi <00:01.00>there"));
test("normalization tolerates accents and punctuation", () => { assert.equal(norm("Enemigos (Live!)"), "enemigos live"); assert.ok(similarity("Carne", "Carne (Remix)") > .8); });
test("candidate scoring rejects wrong artist and penalizes large duration mismatch", () => {
  assert.ok(score({ title: "Carne", artist: "Bebeshito", duration: 180 }, "Carne", "Bebeshito", 180) > .9);
  assert.ok(score({ title: "Carne", artist: "Otro artista", duration: 400 }, "Carne", "Bebeshito", 180) < .7);
  assert.ok(score({ title: "Song", artist: "Artist", duration: 205 }, "Song", "Artist", 180) < .7);
  assert.equal(candidateDetails({ title: "Song", artist: "Artist", duration: 180 }, "Song", "Artist", 180).durationStatus, "close");
  assert.equal(candidateDetails({ title: "Song", artist: "Artist" }, "Song", "Artist", 180).durationStatus, "unknown");
});
test("title and artist variants are bounded", () => { assert.ok(variants("Song (Live)").includes("Song")); assert.deepEqual(artistVariants("Artist feat. Guest"), ["Artist feat. Guest", "Artist"]); });
test("malformed timed lyric input returns null", () => { assert.equal(parseTtml("<tt><body></body></tt>"), null); assert.equal(parseLrc("not timed lyrics"), null); assert.equal(parseQrc("not qrc"), null); });
test("manifest, health and diagnostics report 0.4.3", async () => {
  const m = await (await worker.fetch(new Request("https://qorvex.test/manifest.json"))).json();
  const h = await (await worker.fetch(new Request("https://qorvex.test/health"))).json();
  const d = await (await worker.fetch(new Request("https://qorvex.test/diagnostics"))).json();
  assert.equal(m.version, "0.4.3"); assert.deepEqual(m.resources, ["lyrics"]); assert.equal(h.version, "0.4.3"); assert.equal(d.version, "0.4.3");
  assert.equal(d.syncPolicy.automaticOffset, false);
});
test("lyrics endpoint validates required parameters", async () => {
  const r = await worker.fetch(new Request("https://qorvex.test/lyrics?title=Song"));
  assert.equal(r.status, 400); assert.match((await r.json()).error, /artist/);
});

test("selection prefers a duration-verified edition over unknown word timing", () => {
  const wordLevelUnknown = { lyrics: "word", rank: 4, match: 1, source: "Better Lyrics QRC" };
  const lineLevelVerified = { lyrics: "line", rank: 2, match: 1, source: "LRCLIB", details: { durationStatus: "close" } };
  assert.equal(pick([wordLevelUnknown, lineLevelVerified], 210).source, "LRCLIB");
  assert.equal(pick([wordLevelUnknown, lineLevelVerified], 0).source, "Better Lyrics QRC");
});


test("LyricsPlus converts word and syllable timestamps from milliseconds", () => {
  const x = { type: "Word", lyrics: [{ time: 1000, duration: 900, text: "hello world", syllabus: [{ time: 1000, duration: 300, text: "hello " }, { time: 1300, duration: 600, text: "world" }] }] };
  assert.equal(parseLyricsPlus(x), "[00:01.00]<00:01.00>hello <00:01.30>world");
});
test("LyricsPlus falls back to line start when word timing is absent", () => {
  const x = { type: "Line", lyrics: [{ time: 2500, duration: 1000, text: "A lyric line" }] };
  assert.equal(parseLyricsPlus(x), "[00:02.50]<00:02.50>A lyric line");
});
test("QRC parser accepts YRC tuples with an extra flag", () => {
  assert.equal(parseQrc("[1000,1000](1000,400,0)hello (1400,600,0)world"), "[00:01.00]<00:01.00>hello <00:01.40>world");
});
