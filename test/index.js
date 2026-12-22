const VERSION = "0.4.4";
const BETTER = "https://api.betterlyrics.org";
const LRCLIB = "https://lrclib.net";
const OVH = "https://api.lyrics.ovh";
const NETEASE = "https://music.163.com";
const BINIMUM = "https://lyrics-api.binimum.org";
const AMLL = "https://api.amll.dev";
const LYRICSPLUS = ["https://lyricsplus.prjktla.my.id", "https://lyricsplus.binimum.org"];
const CACHE_TTL = 5 * 60 * 1000;
const CACHE_MAX = 150;
const cache = new Map();
const stats = Object.create(null);
let lastLookup = null;
let rejectedTiming = [];
const headers = {
  "content-type": "application/json; charset=utf-8",
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "cache-control": "no-store"
};

function json(data, status = 200, cacheSeconds = 120) {
  return new Response(JSON.stringify(data), { status, headers: { ...headers, "cache-control": status === 200 ? `public, max-age=${cacheSeconds}` : "no-store" } });
}
function decode(value = "") {
  return String(value).replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (m, n) => { const cp = Number(n); try { return cp <= 0x10ffff ? String.fromCodePoint(cp) : m; } catch { return m; } })
    .replace(/&#x([\da-f]+);/gi, (m, n) => { const cp = parseInt(n, 16); try { return cp <= 0x10ffff ? String.fromCodePoint(cp) : m; } catch { return m; } });
}
function seconds(value) {
  if (value == null) return null;
  const s = String(value).trim();
  if (/^\d+(?:\.\d+)?ms$/i.test(s)) return Number.parseFloat(s) / 1000;
  if (/^\d+(?:\.\d+)?s$/i.test(s)) return Number.parseFloat(s);
  if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s);
  const p = s.split(":");
  if (p.length < 2 || p.length > 3 || p.some(x => !/^\d+(?:\.\d+)?$/.test(x))) return null;
  const n = p.map(Number); return n.length === 3 ? n[0] * 3600 + n[1] * 60 + n[2] : n[0] * 60 + n[1];
}
function stamp(value, open = "[", close = "]") {
  const n = Math.max(0, Number(value) || 0), m = Math.floor(n / 60), s = (n - m * 60).toFixed(2).padStart(5, "0");
  return `${open}${String(m).padStart(2, "0")}:${s}${close}`;
}
const time = t => stamp(t), wordTime = t => stamp(t, "<", ">");
function lrcOffset(raw) {
  const m = String(raw || "").match(/\[offset:([+-]?\d+)\]/i);
  return m ? Number(m[1]) / 1000 : 0;
}
function parseLrc(raw) {
  if (typeof raw !== "string") return null;
  const rows = [], offset = lrcOffset(raw);
  for (const line of raw.replace(/\r/g, "").split("\n")) {
    const tags = [...line.matchAll(/\[(\d{1,4}):(\d{2,}(?:\.\d{1,3})?)\]/g)];
    if (!tags.length) continue;
    const lyric = line.slice(tags.at(-1).index + tags.at(-1)[0].length).trim();
    if (!lyric || /^\w+:.+$/.test(lyric)) continue;
    for (const tag of tags) rows.push({ t: Math.max(0, Number(tag[1]) * 60 + Number(tag[2]) + offset), lyric });
  }
  rows.sort((a, b) => a.t - b.t);
  return rows.length ? rows.map(x => time(x.t) + x.lyric).join("\n") : null;
}
function parseTtml(raw) {
  if (typeof raw !== "string" || !raw) return null;
  const paragraphs = raw.match(/<p\b[\s\S]*?<\/p>/gi) || [], out = [];
  for (const paragraph of paragraphs) {
    const pOpen = paragraph.match(/<p\b[^>]*>/i)?.[0] || "";
    const pStart = seconds(pOpen.match(/\bbegin=["']([^"']+)["']/i)?.[1]);
    const pAgent = pOpen.match(/\bttm:agent=["']([^"']+)["']/i)?.[1];
    const pBg = /ttm:role=["']x-bg["']/i.test(pOpen);
    const tokens = [], tagRe = /<\/?span\b[^>]*>|<[^>]+>|[^<]+/gi;
    const stack = [{ agent: pAgent, bg: pBg }]; let m;
    while ((m = tagRe.exec(paragraph))) {
      const token = m[0];
      if (/^<\/span/i.test(token)) { if (stack.length > 1) stack.pop(); continue; }
      if (/^<span/i.test(token)) {
        const a = token.match(/\bttm:agent=["']([^"']+)["']/i)?.[1] || stack.at(-1).agent;
        const bg = stack.at(-1).bg || /ttm:role=["']x-bg["']/i.test(token);
        const t = seconds(token.match(/\bbegin=["']([^"']+)["']/i)?.[1]);
        stack.push({ agent: a, bg, ...(t !== null ? { time: t } : {}) });
      } else if (!token.startsWith("<")) {
        const content = decode(token), ctx = stack.at(-1);
        if (!content) continue;
        if (ctx.time !== undefined && content.trim()) tokens.push({ t: ctx.time, content, agent: ctx.agent, bg: ctx.bg });
        else if (tokens.length && content.trim()) tokens.at(-1).content += content;
      }
    }
    tokens.sort((a, b) => a.t - b.t);
    if (!tokens.length) {
      const plain = decode(paragraph.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
      if (plain && pStart !== null) out.push(time(pStart) + plain);
      continue;
    }
    let lastAgent = null, lastBg = false;
    const body = tokens.map(x => {
      const marker = x.agent && x.agent !== lastAgent ? `{agent:${x.agent}}` : "";
      const bg = x.bg && !lastBg ? "{bg}" : "";
      if (x.agent) lastAgent = x.agent;
      lastBg = !!x.bg;
      return `${marker}${bg}${wordTime(x.t)}${x.content}`;
    }).join("").trim();
    out.push(time(pStart ?? tokens[0].t) + body);
  }
  return out.length ? out.join("\n") : null;
}
function parseQrc(raw) {
  if (typeof raw !== "string" || !raw) return null;
  const attr = raw.match(/\bLyricContent="([\s\S]*?)"\s*\/?>/i);
  const body = decode(attr ? attr[1] : raw).replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n"), out = [], offset = lrcOffset(body);
  for (const line of body.split(/\r?\n/)) {
    const h = line.match(/^\[(\d+),(\d+)\]/); if (!h) continue;
    const rest = line.slice(h[0].length), re = /\((\d+),(\d+)(?:,\d+)?\)/g, matches = [...rest.matchAll(re)], parts = [];
    if (!matches.length) continue;
    const prefixLayout = matches[0].index > 0; let previousEnd = 0;
    for (let i = 0; i < matches.length; i++) {
      const tok = matches[i], before = rest.slice(previousEnd, tok.index);
      const after = rest.slice(tok.index + tok[0].length, i + 1 < matches.length ? matches[i + 1].index : rest.length);
      const content = prefixLayout ? before : after;
      if (content.trim()) parts.push({ t: Number(tok[1]) / 1000 + offset, content });
      if (prefixLayout && matches.length === 1 && after.trim()) parts.push({ t: Number(tok[1]) / 1000 + offset, content: after });
      previousEnd = tok.index + tok[0].length;
    }
    const full = parts.map(x => x.content).join("").trim();
    if (!full || /^(lyrics by|composed by|arranged by|producer|作词|作曲|编曲|制作人)\s*[:：]/i.test(full)) continue;
    out.push(time(Math.max(0, Number(h[1]) / 1000 + offset)) + parts.map(x => wordTime(Math.max(0, x.t)) + x.content).join("").trim());
  }
  return out.length ? out.join("\n") : null;
}
function parseLyricsPlus(data) {
  if (!data || !Array.isArray(data.lyrics) || !data.lyrics.length) return null;
  const agents = data.metadata?.agents || {}, rows = [], speakers = new Set();
  for (const line of data.lyrics) {
    const start = Number(line.time);
    if (!Number.isFinite(start) || !line.text) continue;
    const pieces = Array.isArray(line.syllabus) ? line.syllabus : Array.isArray(line.syllables) ? line.syllables : null;
    const element = line.element && typeof line.element === "object" ? line.element : {};
    const singer = typeof element.singer === "string" ? element.singer : typeof element.agent === "string" ? element.agent : null;
    if (singer) speakers.add(singer);
    let body = "";
    if (pieces?.length) {
      for (const part of pieces) {
        const t = Number(part.time);
        if (!Number.isFinite(t) || part.text == null) continue;
        body += `${wordTime(Math.max(0, t / 1000))}${String(part.text)}`;
      }
    } else body = `${wordTime(Math.max(0, start / 1000))}${String(line.text)}`;
    if (!body) continue;
    const isBg = !!(element.isBackground || element.background || element.isBg || (Array.isArray(element) && element.some(x => /background|bg/i.test(String(x)))));
    const marker = singer ? `{agent:${agents[singer]?.alias || singer}}` : "";
    rows.push({ start, body: `${marker}${isBg ? "{bg}" : ""}${body}` });
  }
  if (!rows.length) return null;
  rows.sort((a,b) => a.start-b.start);
  const type = String(data.type || "").toLowerCase();
  return { lyrics: rows.map(x => `${time(x.start/1000)}${x.body}`).join("\n"), syncLevel: type === "word" ? "word" : type === "syllable" ? "syllable" : "line", duet: speakers.size > 1, speakers: [...speakers] };
}
function parseLyricsFile(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const lines = raw.replace(/\r/g, "").split("\n");
  const scalar = value => {
    const s = String(value ?? "").trim();
    if (!s || s === "null" || s === "~") return "";
    if (s.startsWith('"') && s.endsWith('"')) { try { return JSON.parse(s); } catch { return s.slice(1, -1); } }
    if (s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
    return s.replace(/\s+#.*$/, "").trim();
  };
  let inLyrics = false, current = null, currentWord = null;
  const parsed = [];
  for (const rawLine of lines) {
    if (/^lines:\s*$/.test(rawLine)) { inLyrics = true; continue; }
    if (!inLyrics) continue;
    if (/^[^\s#][^:]*:\s*/.test(rawLine)) break;
    let m;
    if ((m = rawLine.match(/^  -\s+text:\s*(.*)$/))) {
      current = { text: scalar(m[1]), words: [] }; parsed.push(current); currentWord = null; continue;
    }
    if (!current) continue;
    if ((m = rawLine.match(/^    (start_ms|end_ms):\s*(-?\d+(?:\.\d+)?)/))) { current[m[1]] = Number(m[2]); currentWord = null; continue; }
    if (/^    words:\s*$/.test(rawLine)) { currentWord = null; continue; }
    if ((m = rawLine.match(/^      -\s+text:\s*(.*)$/))) { currentWord = { text: scalar(m[1]) }; current.words.push(currentWord); continue; }
    if (currentWord && (m = rawLine.match(/^        (start_ms|end_ms):\s*(-?\d+(?:\.\d+)?)/))) { currentWord[m[1]] = Number(m[2]); continue; }
  }
  const out = [];
  for (const line of parsed) {
    const validWords = line.words.filter(w => w.text && Number.isFinite(w.start_ms));
    const start = Number.isFinite(line.start_ms) ? line.start_ms / 1000 : validWords[0]?.start_ms / 1000;
    if (!Number.isFinite(start)) continue;
    const content = validWords.length
      ? validWords.map(w => `${wordTime(w.start_ms / 1000)}${w.text}`).join("")
      : line.text || "";
    if (content) out.push(`${time(start)}${content}`);
  }
  return out.length ? out.join("\n") : null;
}
function norm(v = "") { return String(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\b(feat|ft)\.?\b.*$/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " "); }
function similarity(a, b) {
  const x = norm(a), y = norm(b); if (!x || !y) return 0; if (x === y) return 1;
  if (x.includes(y) || y.includes(x)) return Math.min(.9, .78 + Math.min(x.length, y.length) / Math.max(x.length, y.length) * .12);
  const A = new Set(x.split(" ")), B = new Set(y.split(" "));
  return [...A].filter(w => B.has(w)).length / Math.max(A.size, B.size, 1);
}
function splitArtists(value = "") {
  return String(value).split(/\s*(?:,|;|&|\/|\+|\bx\b|feat\.?|ft\.?|featuring|with)\s*/i).map(x => x.trim()).filter(Boolean);
}
function artistSimilarity(a, b) {
  const wanted = splitArtists(a), found = splitArtists(Array.isArray(b) ? b.join(", ") : b || "");
  if (!wanted.length || !found.length) return 0;
  let best = 0;
  for (const x of wanted) for (const y of found) best = Math.max(best, similarity(x, y));
  const full = similarity(wanted.join(" "), found.join(" "));
  return Math.max(best * .92, full);
}
function candidateDetails(item, title, artist, duration, isrc = "") {
  const itemTitle = item.trackName || item.name || item.title || item.song || item.musicNames?.join?.(" ") || "";
  const itemArtist = item.artistName || item.artist || item.artists?.map?.(a => a.name).join(" ") || item.artistNames?.join?.(" ") || "";
  const titleMatch = similarity(itemTitle, title), artistMatch = artistSimilarity(artist, itemArtist);
  const candidateIsrc = item.isrc || item.external_ids?.isrc || item.isrcs?.[0] || "";
  const isrcMatch = !!(isrc && candidateIsrc && norm(isrc) === norm(candidateIsrc));
  const rawDuration = item.duration ?? (item.duration_ms != null ? Number(item.duration_ms) / 1000 : null);
  const candidateDuration = Number.isFinite(Number(rawDuration)) && rawDuration !== null ? Number(rawDuration) : null;
  const durationDelta = duration > 0 && candidateDuration > 0 ? Math.abs(candidateDuration - duration) : null;
  let match = titleMatch * .58 + artistMatch * .42;
  if (isrcMatch) match = Math.max(match, .97);
  if (durationDelta !== null) {
    if (durationDelta <= 2) match += .08;
    else if (durationDelta <= 5) match += .02;
    else if (durationDelta <= 10) match -= .12;
    else if (durationDelta <= 20) match -= .30;
    else match -= .48;
  }
  match = Math.max(0, Math.min(1, match));
  const durationStatus = durationDelta === null ? "unknown" : durationDelta <= 2 ? "close" : durationDelta <= 5 ? "minor-difference" : durationDelta <= 10 ? "check-version" : "possible-version-mismatch";
  return { match, titleMatch, artistMatch, isrcMatch, candidateDuration, durationDelta, durationStatus };
}
function score(item, title, artist, duration, isrc = "") { return candidateDetails(item, title, artist, duration, isrc).match; }
function record(provider, ok) {
  const s = stats[provider] ||= { requests: 0, successes: 0, failures: 0, lastSuccess: null, lastFailure: null };
  s.requests++; if (ok) { s.successes++; s.lastSuccess = new Date().toISOString(); } else { s.failures++; s.lastFailure = new Date().toISOString(); }
}
async function get(url, timeoutMs = 5500, extraHeaders = {}) {
  const c = new AbortController(), timer = setTimeout(() => c.abort(), timeoutMs);
  try {
    const r = await fetch(url, { headers: { accept: "application/json,text/plain,application/xml,*/*", "user-agent": `Qorvex-Lyrics/${VERSION} (https://github.com/VictorM810/qorvex-lyrics)`, "x-user-agent": `Qorvex-Lyrics/${VERSION}`, ...extraHeaders }, signal: c.signal });
    if (!r.ok) return null;
    const type = r.headers.get("content-type") || "";
    return type.includes("json") ? await r.json() : await r.text();
  } catch { return null; } finally { clearTimeout(timer); }
}
function makeUrl(base, path, params) { const u = new URL(path, base); for (const [k, v] of Object.entries(params)) if (v !== "" && v != null) u.searchParams.set(k, String(v)); return u.toString(); }
function analyzeTiming(lyrics, duration = 0) {
  if (typeof lyrics !== "string" || !lyrics.trim()) return { valid: false, level: "plain", reason: "empty" };
  const lineMatches = [...lyrics.matchAll(/^\[(\d{2,}):(\d{2}\.\d{2})\]/gm)];
  if (!lineMatches.length) return { valid: true, level: "plain", lineCount: 0, wordCount: 0 };
  const times = lineMatches.map(m => Number(m[1]) * 60 + Number(m[2]));
  const unique = new Set(times.map(t => t.toFixed(2))).size;
  const min = Math.min(...times), max = Math.max(...times);
  if (lineMatches.length >= 5 && duration > 45 && unique <= 2 && max - min < 1.25) return { valid: false, level: "line", reason: "timestamps-concentrated" };
  if (lineMatches.length >= 5 && duration > 60 && max < Math.min(8, duration * .06)) return { valid: false, level: "line", reason: "timestamps-near-zero" };
  if (duration > 0 && max > duration + Math.max(18, duration * .12)) return { valid: false, level: "line", reason: "timestamps-out-of-range" };
  const wordCount = (lyrics.match(/<\d{2,}:\d{2}\.\d{2}>/g) || []).length;
  return { valid: true, level: wordCount ? "word" : "line", lineCount: lineMatches.length, wordCount, minTime: min, maxTime: max, spread: max - min };
}
function timingRank(level) { return ({ duet: 6, syllable: 5, "syllable-or-word": 4.5, word: 4, line: 2, plain: 1 }[level] ?? 0); }
function isDuet(lyrics) { return new Set([...String(lyrics || "").matchAll(/\{agent:([^}]+)\}/g)].map(m => m[1])).size > 1; }
function pick(results, requestedDuration = 0, requestedArtist = "") {
  const usable = results.filter(x => x && (x.lyrics || x.plain) && Number(x.match ?? .7) >= .64);
  if (!usable.length) return null;
  const ranked = usable.map(item => {
    const details = item.details || {};
    const evidence = !requestedDuration ? 0 : details.durationStatus === "close" ? .08 : details.durationStatus === "minor-difference" ? .02 : details.durationStatus === "check-version" ? -.08 : details.durationStatus === "possible-version-mismatch" ? -.18 : 0;
    const level = item.syncLevel || (item.lyrics ? "line" : "plain");
    const duet = item.duet === true || isDuet(item.lyrics);
    const wantedDuo = splitArtists(requestedArtist).length > 1;
    return { ...item, duet, _base: Number(item.match ?? .7) + evidence, _quality: timingRank(level), _duetPreferred: wantedDuo && duet };
  }).sort((a,b) => b._base-a._base);
  const topBase = ranked[0]._base;
  // For a multi-artist track, prefer a genuine two-speaker result when its
  // recording match is still close to the strongest candidate.
  const close = ranked.filter(x => x._base >= topBase - .13);
  if (splitArtists(requestedArtist).length > 1) {
    const duet = close.filter(x => x._duetPreferred).sort((a,b) => b._quality-a._quality || b._base-a._base)[0];
    if (duet) return duet;
  }
  const timingPreferred = close.sort((a,b) => b._quality-a._quality || b._base-a._base)[0];
  return timingPreferred || ranked[0];
}
function variants(value) {
  const base = String(value || "").trim(); if (!base) return [];
  const cleaned = base.replace(/\s*\([^)]*\)|\s*\[[^\]]*\]/g, "").replace(/\s+-\s+(remaster(ed)?|live|radio edit|official video|official audio).*$/i, "").trim();
  const punctuation = base.replace(/[’‘]/g, "'").replace(/[–—]/g, "-");
  const noFeat = base.replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.*$/i, "").trim();
  const noBrackets = base.replace(/[()\[\]]/g, " ").replace(/\s+/g, " ").trim();
  return [...new Set([base, cleaned, punctuation, noFeat, noBrackets].filter(Boolean))].slice(0, 5);
}
function artistVariants(value) {
  const s = String(value || "").trim(), parts = splitArtists(s), first = parts[0] || s;
  const primary = first.replace(/\s*\([^)]*\)/g, "").trim();
  return [...new Set([s, ...parts, primary].filter(Boolean))].slice(0, 5);
}
async function limited(tasks, max = 8) {
  const out = new Array(tasks.length); let next = 0;
  const workers = Array.from({ length: Math.min(max, tasks.length) }, async () => {
    while (next < tasks.length) { const i = next++; try { out[i] = await tasks[i](); } catch { out[i] = null; } }
  });
  await Promise.all(workers); return out.flatMap(x => Array.isArray(x) ? x : x ? [x] : []);
}
function makeCandidate({ lyrics, plain, source, syncLevel, match = .7, details, duet, extra = {} }) {
  if (lyrics) {
    const timing = analyzeTiming(lyrics, extra.duration || 0);
    if (!timing.valid) { rejectedTiming.push({ source, reason: timing.reason }); record(`${source} invalid`, false); return null; }
    syncLevel = timing.wordCount ? (syncLevel === "syllable" ? "syllable" : "word") : "line";
    return { lyrics, source, syncLevel, match, details, duet: duet ?? isDuet(lyrics), timing, ...extra };
  }
  return plain?.trim() ? { plain: plain.trim(), source, syncLevel: "plain", match, details, duet: false, timing: { valid: true, level: "plain" }, ...extra } : null;
}
async function better(path, q, format, title, artist, duration, isrc) {
  const provider = `Better Lyrics ${format.toUpperCase()}`;
  const d = await get(makeUrl(BETTER, path, q), 5500);
  if (!d) { record(provider, false); return null; }
  const raw = format === "qrc" ? d.lyrics || d.qrc || "" : format === "ttml" ? d.ttml || d.lyrics || "" : d.lyrics || d.syncedLyrics || "";
  const lyrics = format === "qrc" ? parseQrc(raw) : format === "ttml" ? parseTtml(raw) : parseLrc(raw);
  const providerScore = Number.isFinite(d.score) ? d.score : null;
  const details = { ...candidateDetails({ title, artist }, title, artist, duration, isrc), ...(providerScore !== null ? { providerScore } : {}) };
  // The endpoint may return a cached lyric without candidate metadata. Do not
  // pretend that the query itself proves the recording version is exact.
  const match = providerScore !== null ? Math.min(.99, Math.max(.64, providerScore)) : .82;
  const candidate = makeCandidate({ lyrics, source: provider, rank: format === "ttml" ? 5 : format === "qrc" ? 4 : 2, syncLevel: format === "ttml" ? "syllable" : format === "qrc" ? "word" : "line", match, details, extra: { duration } });
  record(provider, !!candidate); return candidate;
}
async function binimum(title, artist, album, duration, isrc) {
  const query = `${title} ${artist}`.trim();
  const urls = [
    makeUrl(BINIMUM, "/getLyrics", { q: query }),
    makeUrl(BINIMUM, "/", isrc ? { isrc } : { track: title, artist, album, duration: duration || "" })
  ];
  const responses = await Promise.all(urls.map(url => get(url, 6000)));
  const candidates = [];
  for (const d of responses) {
    const list = Array.isArray(d) ? d : d?.results || d?.data?.results || d?.items || [];
    for (const item of list.slice(0, 5)) {
      const lyricsUrl = item.lyricsUrl || item.lyrics_url;
      if (!lyricsUrl) continue;
      let u; try { u = new URL(lyricsUrl); } catch { continue; }
      if (u.protocol !== "https:" || !["lyrics-storage.binimum.org", "lrc.red"].includes(u.hostname)) continue;
      const details = candidateDetails({ title: item.track || item.title || item.name, artist: item.artist || item.artistName, duration: item.duration, isrc: item.isrc }, title, artist, duration, isrc);
      if (details.match < .64) continue;
      const raw = await get(u.toString(), 6000);
      const lyrics = typeof raw === "string" ? parseTtml(raw) : parseTtml(raw?.ttml || raw?.lyrics || "");
      const c = makeCandidate({ lyrics, source: "BiniLyrics", syncLevel: "syllable", match: details.match, details, extra: { duration } });
      if (c) candidates.push(c);
    }
  }
  record("BiniLyrics", candidates.length > 0); return candidates;
}
async function lyricsPlus(title, artist, album, duration, isrc) {
  const params = { title, artist, duration: duration || "", isrc, source: "apple,lyricsplus,spotify,qq,deezer" };
  // Mirrors are queried concurrently; return all valid answers so the selector
  // can compare timing quality and recording metadata rather than first-hit wins.
  const responses = await Promise.all(LYRICSPLUS.map(base => get(makeUrl(base, "/v2/lyrics/get", params), 6500)));
  const out = [];
  for (const d of responses) {
    const parsed = parseLyricsPlus(d);
    if (!parsed) continue;
    const metaDuration = d.metadata?.totalDuration != null ? seconds(d.metadata.totalDuration) : null;
    const metaTitle = d.metadata?.title || title, metaArtist = d.metadata?.artist || artist;
    const hasMetadata = !!(d.metadata?.title && d.metadata?.artist);
    const details = candidateDetails({ title: d.metadata?.title || "", artist: d.metadata?.artist || "", duration: metaDuration, isrc: d.metadata?.isrc }, title, artist, duration, isrc);
    const match = hasMetadata || details.isrcMatch ? details.match : .80;
    if (match < .64) continue;
    const c = makeCandidate({ lyrics: parsed.lyrics, source: `LyricsPlus (${d.metadata?.source || "aggregated"})`, syncLevel: parsed.syncLevel, match, details, duet: parsed.duet, extra: { duration } });
    if (c) out.push(c);
  }
  record("LyricsPlus", out.length > 0); return out;
}
function parseLrcLyricsFile(item, duration = 0, requestedTitle = "", requestedArtist = "", isrc = "") {
  const details = candidateDetails(item, requestedTitle || item.trackName || item.name, requestedArtist || item.artistName, duration, isrc);
  const rich = item?.lyricsfile ? parseLyricsFile(item.lyricsfile) : null;
  if (rich) {
    const level = /<\d{2,}:\d{2}\.\d{2}>/.test(rich) ? "word" : "line";
    return makeCandidate({ lyrics: rich, source: "LRCLIB Lyricsfile", syncLevel: level, match: details.match, details, extra: { duration } });
  }
  const lrc = parseLrc(item?.syncedLyrics || "");
  if (lrc) return makeCandidate({ lyrics: lrc, source: "LRCLIB", syncLevel: "line", match: details.match, details, extra: { duration } });
  return item?.plainLyrics?.trim() ? makeCandidate({ plain: item.plainLyrics, source: "LRCLIB", match: details.match, details }) : null;
}
async function lrclib(title, artist, album, duration, isrc) {
  const exact = get(makeUrl(LRCLIB, "/api/get", { track_name: title, artist_name: artist, album_name: album, duration: duration || "" }), 5000);
  const search = get(makeUrl(LRCLIB, "/api/search", { track_name: title, artist_name: artist }), 5500);
  const [direct, list] = await Promise.all([exact, search]);
  const items = [];
  if (direct && !direct.instrumental) items.push(direct);
  if (Array.isArray(list)) items.push(...list.filter(x => !x.instrumental));
  const unique = [...new Map(items.map(x => [x.id ?? `${x.trackName}|${x.artistName}|${x.duration}`, x])).values()];
  const chosen = unique.map(item => ({ item, details: candidateDetails(item, title, artist, duration, isrc) }))
    .filter(x => x.details.match >= .64)
    .sort((a,b) => b.details.match-a.details.match).slice(0, 5);
  const out = chosen.map(({ item }) => parseLrcLyricsFile(item, duration, title, artist, isrc)).filter(Boolean);
  record("LRCLIB", out.length > 0); return out;
}
async function netease(title, artist, duration, isrc) {
  const q = `${title} ${artist}`;
  const search = await get(makeUrl(NETEASE, "/api/search/get", { s: q, type: 1, limit: 10 }), 5500, { referer: "https://music.163.com/" });
  const songs = search?.result?.songs || [];
  if (!songs.length) { record("NetEase", false); return null; }
  const candidates = songs.map(song => {
    const item = { title: song.name, artist: (song.artists || song.ar || []).map(x => x.name).join(", "), duration: Number(song.duration || song.dt) / 1000, id: song.id };
    return { item, details: candidateDetails(item, title, artist, duration, isrc) };
  }).filter(x => x.details.match >= .64).sort((a,b) => b.details.match-a.details.match).slice(0, 3);
  const found = await Promise.all(candidates.map(async c => {
    const d = await get(makeUrl(NETEASE, "/api/song/lyric", { id: c.item.id, lv: 1, kv: 1, tv: -1, yrc: 1 }), 5500, { referer: "https://music.163.com/" });
    const rich = parseQrc(d?.yrc?.lyric || "");
    if (rich) return makeCandidate({ lyrics: rich, source: "NetEase YRC", syncLevel: "word", match: c.details.match, details: c.details, extra: { duration } });
    const synced = parseLrc(d?.lrc?.lyric || "");
    if (synced) return makeCandidate({ lyrics: synced, source: "NetEase LRC", syncLevel: "line", match: c.details.match, details: c.details, extra: { duration } });
    return null;
  }));
  const out = found.filter(Boolean); record("NetEase", out.length > 0); return out;
}
async function amll(title, artist, album, duration, isrc) {
  const params = { musicName: title, artistName: splitArtists(artist)[0] || artist, page: 1, pageSize: 10 };
  const search = await get(makeUrl(AMLL, "/v1/lyrics/search", params), 6000);
  const items = search?.data?.items || [];
  const candidates = items.map(item => ({ item, details: candidateDetails(item, title, artist, duration, isrc) }))
    .filter(x => x.details.match >= .64).sort((a,b) => b.details.match-a.details.match).slice(0, 4);
  const found = await Promise.all(candidates.map(async ({ item, details }) => {
    const d = await get(makeUrl(AMLL, "/v1/lyrics/get", { id: item.id }), 6000);
    const lyrics = parseTtml(d?.data?.lyrics || "");
    return makeCandidate({ lyrics, source: "AMLL TTML", syncLevel: "syllable", match: details.match, details, extra: { duration, contributorCount: item.authorUsernames?.length || 0 } });
  }));
  const out = found.filter(Boolean); record("AMLL TTML", out.length > 0); return out;
}
async function lrclibSearch(title, artist, duration, isrc) { return lrclib(title, artist, "", duration, isrc); }

function parseEnhancedLrc(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const out = [];
  for (const row of raw.replace(/\r/g, "").split("\n")) {
    const lineTag = row.match(/^\[(\d{1,4}):(\d{2}(?:\.\d{1,3})?)\]/);
    if (!lineTag) continue;
    const start = Number(lineTag[1]) * 60 + Number(lineTag[2]);
    const body = row.slice(lineTag[0].length);
    const wordTags = [...body.matchAll(/<(\d{1,4}):(\d{2}(?:\.\d{1,3})?)>/g)];
    if (!wordTags.length) {
      const text = body.trim();
      if (text) out.push(`${time(start)}${text}`);
      continue;
    }
    let content = "";
    for (let i = 0; i < wordTags.length; i++) {
      const tag = wordTags[i], t = Number(tag[1]) * 60 + Number(tag[2]);
      const from = tag.index + tag[0].length;
      const to = i + 1 < wordTags.length ? wordTags[i + 1].index : body.length;
      const text = body.slice(from, to).trimStart();
      if (text) content += `${wordTime(t)}${text}`;
    }
    if (content) out.push(`${time(start)}${content}`);
  }
  return out.length ? out.join("\n") : null;
}
async function unison(title, artist, album, duration) {
  const params = { song: title, artist, album, duration: duration || "" };
  const data = await get(makeUrl("https://unison.boidu.dev", "/lyrics", params), 6000);
  const payload = data?.success ? data.data : data?.data || data;
  const raw = typeof payload?.lyrics === "string" ? payload.lyrics : "";
  if (!raw.trim()) { record("Unison", false); return null; }
  let lyrics = null, level = "line";
  if (String(payload.format || "").toLowerCase() === "ttml") {
    lyrics = parseTtml(raw);
    level = "syllable";
  } else if (String(payload.syncType || "").toLowerCase() !== "plain") {
    lyrics = parseEnhancedLrc(raw) || parseLrc(raw);
    level = lyrics && /<\d{2,}:\d{2}\.\d{2}>/.test(lyrics) ? "word" : "line";
  }
  const details = candidateDetails({ title: payload.title || title, artist: payload.artist || artist, duration: payload.duration }, title, artist, duration);
  const c = lyrics
    ? makeCandidate({ lyrics, source: "Unison", syncLevel: level, match: details.match || .78, details, extra: { duration } })
    : makeCandidate({ plain: raw, source: "Unison", match: .76, details, extra: { duration } });
  record("Unison", !!c);
  return c;
}

async function ovh(title, artist, duration) {
  const d = await get(`${OVH}/v1/${encodeURIComponent(artist.split(",")[0].trim())}/${encodeURIComponent(title)}`, 4500);
  const c = d?.lyrics?.trim() ? makeCandidate({ plain: d.lyrics, source: "lyrics.ovh", match: .7, extra: { duration } }) : null;
  record("lyrics.ovh", !!c); return c;
}
function cacheGet(key) {
  const hit = cache.get(key); if (!hit) return null;
  if (Date.now() - hit.time > CACHE_TTL) { cache.delete(key); return null; }
  return hit.value;
}
function cacheSet(key, value) { if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value); cache.set(key, { time: Date.now(), value }); }
async function lookup(request) {
  const p = new URL(request.url).searchParams;
  const title = (p.get("title") || "").trim(), artist = (p.get("artist") || "").trim(), album = (p.get("album") || "").trim();
  const duration = Math.max(0, Number(p.get("duration") || 0)), isrc = (p.get("isrc") || "").trim();
  if (!title || !artist) return json({ error: "title and artist are required" }, 400, 0);
  const key = [norm(title), norm(artist), norm(album), Math.round(duration), norm(isrc)].join("|");
  rejectedTiming = [];
  const cached = cacheGet(key); if (cached) return json(cached, 200, 120);
  const titleList = variants(title), artists = artistVariants(artist), primaryArtist = splitArtists(artist)[0] || artist;
  const queryPairs = [];
  for (const t of titleList.slice(0, 2)) for (const a of artists.slice(0, 3)) queryPairs.push({ t, a });
  const tasks = [];
  for (const pair of queryPairs.slice(0, 4)) {
    const q = { s: pair.t, a: pair.a, al: album, d: duration || "" };
    tasks.push(() => better("/getLyrics", q, "ttml", pair.t, pair.a, duration, isrc));
    tasks.push(() => better("/qq/getLyrics", q, "qrc", pair.t, pair.a, duration, isrc));
  }
  tasks.push(() => better("/kugou/getLyrics", { s: titleList[0], a: primaryArtist, al: album, d: duration || "" }, "lrc", titleList[0], primaryArtist, duration, isrc));
  tasks.push(() => lrclib(titleList[0], artist, album, duration, isrc));
  if (primaryArtist !== artist) tasks.push(() => lrclib(titleList[0], primaryArtist, album, duration, isrc));
  tasks.push(() => netease(titleList[0], artist, duration, isrc));
  tasks.push(() => binimum(titleList[0], artist, album, duration, isrc));
  tasks.push(() => lyricsPlus(titleList[0], artist, album, duration, isrc));
  tasks.push(() => unison(titleList[0], artist, album, duration));
  tasks.push(() => amll(titleList[0], artist, album, duration, isrc));
  tasks.push(() => ovh(titleList[0], primaryArtist, duration));
  const results = await limited(tasks, 18);
  const best = pick(results, duration, artist);
  if (!best) {
    lastLookup = { at: new Date().toISOString(), requested: { title, artist, duration: duration || null, isrc: isrc || null }, selected: null, candidatesChecked: results.length, rejected: rejectedTiming.slice(0, 20), warning: "No se encontró una letra con coincidencia y tiempos suficientemente fiables." };
    return json({}, 404, 0);
  }
  const details = best.details || { durationStatus: "unknown", durationDelta: null, candidateDuration: null, isrcMatch: false };
  const candidateSummary = results.map(x => ({ source: x.source, match: Number((x.match ?? .7).toFixed(3)), syncLevel: x.syncLevel || "plain", duet: !!x.duet, durationStatus: x.details?.durationStatus || "unknown", timingValid: x.timing?.valid !== false }));
  lastLookup = {
    at: new Date().toISOString(), requested: { title, artist, duration: duration || null, isrc: isrc || null },
    selected: { provider: best.source, match: Number(best.match.toFixed(3)), timed: !!best.lyrics, timingFormat: best.syncLevel || (best.lyrics ? "line" : "plain"), syncLevel: best.syncLevel || "unknown", duet: !!best.duet },
    comparison: details, candidates: candidateSummary.slice(0, 12), offsetAppliedSeconds: 0,
    warning: details.durationStatus === "possible-version-mismatch" || details.durationStatus === "check-version"
      ? "La duración del candidato difiere de la reproducción; podría ser otra edición. No se aplicó ningún desplazamiento automático."
      : details.durationStatus === "unknown" ? "El proveedor no expuso duración verificable; no se puede confirmar que sea la misma edición." : null
  };
  const payload = best.lyrics ? { syncedLyrics: best.lyrics } : { plainLyrics: best.plain };
  cacheSet(key, payload);
  return json(payload, 200, 180);
}
export default { async fetch(request) {
  const u = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { headers });
  if (u.pathname === "/health") return json({ ok: true, service: "Qorvex Lyrics", version: VERSION }, 200, 60);
  if (u.pathname === "/manifest.json") return json({ id: "qorvex-lyrics", name: "Qorvex Lyrics", version: VERSION, description: "Parallel multi-source synchronized lyrics provider", author: "VictorM810", resources: ["lyrics"] }, 200, 60);
  if (u.pathname === "/diagnostics") return json({ service: "Qorvex Lyrics", version: VERSION, providers: stats, lastLookup, availableProviders: ["Better Lyrics TTML", "Better Lyrics QQ/QRC", "Better Lyrics Kugou", "BiniLyrics", "LyricsPlus (Apple/Spotify/QQ/Deezer/internal)", "Unison", "AMLL TTML", "LRCLIB Lyricsfile/word-sync/LRC/plain", "NetEase YRC/LRC", "lyrics.ovh"], syncPolicy: { searchParallel: true, maxConcurrentTasks: 18, duetPriorityForMultiArtistTracks: true, timingPriority: ["duet", "syllable", "word", "line", "plain"], rejectCollapsedOrOutOfRangeTiming: true, automaticOffset: false, durationCheck: true, note: "No se desplazan timestamps sin un punto de alineación fiable." }, cache: { entries: cache.size, ttlSeconds: CACHE_TTL / 1000 } }, 200, 0);
  if (u.pathname === "/lyrics" && request.method === "GET") return lookup(request);
  return json({ error: "Not found" }, 404, 0);
} };
export { parseLrc, parseTtml, parseQrc, parseLyricsPlus, parseLyricsFile, parseEnhancedLrc, seconds, norm, similarity, splitArtists, artistSimilarity, score, candidateDetails, variants, artistVariants, pick, analyzeTiming, isDuet };
