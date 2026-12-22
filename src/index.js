const VERSION = "0.4.2";
const BETTER = "https://api.betterlyrics.org";
const LRCLIB = "https://lrclib.net";
const OVH = "https://api.lyrics.ovh";
const NETEASE = "https://music.163.com";
const CACHE_TTL = 5 * 60 * 1000;
const CACHE_MAX = 150;
const cache = new Map();
const stats = Object.create(null);
let lastLookup = null;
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
function parseLrc(raw) {
  if (typeof raw !== "string") return null;
  const rows = [];
  for (const line of raw.replace(/\r/g, "").split("\n")) {
    const tags = [...line.matchAll(/\[(\d{1,4}):(\d{2,}(?:\.\d{1,3})?)\]/g)];
    if (!tags.length) continue;
    const lyric = line.slice(tags.at(-1).index + tags.at(-1)[0].length).trim();
    if (!lyric || /^\w+:.+$/.test(lyric)) continue;
    for (const tag of tags) rows.push({ t: Number(tag[1]) * 60 + Number(tag[2]), lyric });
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
    const agent = pOpen.match(/\bttm:agent=["']([^"']+)["']/i)?.[1];
    const isBg = /ttm:role=["']x-bg["']/i.test(pOpen);
    const tokens = [], tagRe = /<\/?span\b[^>]*>|<[^>]+>|[^<]+/gi;
    const stack = [{ agent, bg: isBg }]; let m;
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
    let lastAgent = null;
    const body = tokens.map(x => {
      const marker = x.agent && x.agent !== lastAgent ? `{agent:${x.agent}}` : "";
      if (x.agent) lastAgent = x.agent;
      return `${marker}${x.bg ? "{bg}" : ""}${wordTime(x.t)}${x.content}`;
    }).join("").trim();
    out.push(time(pStart ?? tokens[0].t) + body);
  }
  return out.length ? out.join("\n") : null;
}
function parseQrc(raw) {
  if (typeof raw !== "string" || !raw) return null;
  const attr = raw.match(/\bLyricContent="([\s\S]*?)"\s*\/?>/i);
  const body = decode(attr ? attr[1] : raw).replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n"), out = [];
  for (const line of body.split(/\r?\n/)) {
    const h = line.match(/^\[(\d+),(\d+)\]/); if (!h) continue;
    const rest = line.slice(h[0].length), re = /\((\d+),(\d+)\)/g, matches = [...rest.matchAll(re)], parts = [];
    if (!matches.length) continue;
    const prefixLayout = matches[0].index > 0; let previousEnd = 0;
    for (let i = 0; i < matches.length; i++) {
      const tok = matches[i], before = rest.slice(previousEnd, tok.index);
      const after = rest.slice(tok.index + tok[0].length, i + 1 < matches.length ? matches[i + 1].index : rest.length);
      const content = prefixLayout ? before : after;
      if (content.trim()) parts.push({ t: Number(tok[1]) / 1000, content });
      if (prefixLayout && matches.length === 1 && after.trim()) parts.push({ t: Number(tok[1]) / 1000, content: after });
      previousEnd = tok.index + tok[0].length;
    }
    const full = parts.map(x => x.content).join("").trim();
    if (!full || /^(lyrics by|composed by|arranged by|producer|作词|作曲|编曲|制作人)\s*[:：]/i.test(full)) continue;
    out.push(time(Number(h[1]) / 1000) + parts.map(x => wordTime(x.t) + x.content).join("").trim());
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
function candidateDetails(item, title, artist, duration, isrc = "") {
  const itemTitle = item.trackName || item.name || item.title || item.song || "";
  const itemArtist = item.artistName || item.artist || item.artists?.map?.(a => a.name).join(" ") || "";
  const titleMatch = similarity(itemTitle, title), artistMatch = similarity(itemArtist, artist);
  const candidateIsrc = item.isrc || item.external_ids?.isrc || "";
  const isrcMatch = !!(isrc && candidateIsrc && norm(isrc) === norm(candidateIsrc));
  const candidateDuration = Number(item.duration || item.duration_ms / 1000 || 0);
  const durationDelta = duration > 0 && candidateDuration > 0 ? Math.abs(candidateDuration - duration) : null;
  let match = titleMatch * .58 + artistMatch * .42;
  if (isrcMatch) match = Math.max(match, .94);
  // Duration is a version check, not an alignment offset. Large differences
  // lower confidence even when an ISRC matches (e.g. a video edit with padding).
  if (durationDelta !== null) {
    if (durationDelta <= 2) match += .10;
    else if (durationDelta <= 5) match += .04;
    else if (durationDelta <= 10) match -= .12;
    else if (durationDelta <= 20) match -= .30;
    else match -= .48;
  }
  match = Math.max(0, Math.min(1, match));
  const durationStatus = durationDelta === null ? "unknown" : durationDelta <= 2 ? "close" : durationDelta <= 5 ? "minor-difference" : durationDelta <= 10 ? "check-version" : "possible-version-mismatch";
  return { match, titleMatch, artistMatch, isrcMatch, candidateDuration: candidateDuration || null, durationDelta, durationStatus };
}
function score(item, title, artist, duration, isrc = "") {
  return candidateDetails(item, title, artist, duration, isrc).match;
}
function record(provider, ok) {
  const s = stats[provider] ||= { requests: 0, successes: 0, failures: 0, lastSuccess: null, lastFailure: null };
  s.requests++; if (ok) { s.successes++; s.lastSuccess = new Date().toISOString(); } else { s.failures++; s.lastFailure = new Date().toISOString(); }
}
async function get(url, timeoutMs = 5000, extraHeaders = {}) {
  const c = new AbortController(), timer = setTimeout(() => c.abort(), timeoutMs);
  try {
    const r = await fetch(url, { headers: { accept: "application/json,text/plain,*/*", "user-agent": `Mochy Qorvex-Lyrics/${VERSION}`, "x-user-agent": `Qorvex-Lyrics/${VERSION}`, ...extraHeaders }, signal: c.signal });
    if (!r.ok) return null;
    const type = r.headers.get("content-type") || "";
    return type.includes("json") ? await r.json() : await r.text();
  } catch { return null; } finally { clearTimeout(timer); }
}
function makeUrl(base, path, params) { const u = new URL(path, base); for (const [k, v] of Object.entries(params)) if (v !== "" && v != null) u.searchParams.set(k, String(v)); return u.toString(); }
function pick(results, requestedDuration = 0) {
  const evidence = item => {
    if (!requestedDuration) return 0;
    const status = item.details?.durationStatus || "unknown";
    return status === "close" ? .09 : status === "minor-difference" ? .04 : status === "check-version" ? -.08 : status === "possible-version-mismatch" ? -.20 : 0;
  };
  // When a candidate has a verified duration close to the playing file,
  // prefer it over a higher-granularity result whose edition is unknown.
  return results.filter(Boolean).sort((a, b) => (b.match + evidence(b)) - (a.match + evidence(a)) || b.match - a.match || b.rank - a.rank)[0] || null;
}
function variants(value) {
  const base = String(value || "").trim(); if (!base) return [];
  const cleaned = base.replace(/\s*\([^)]*\)|\s*\[[^\]]*\]/g, "").replace(/\s+-\s+(remaster(ed)?|live|radio edit|official video).*$/i, "").trim();
  const punctuation = base.replace(/[’‘]/g, "'").replace(/[–—]/g, "-");
  return [...new Set([base, cleaned, punctuation].filter(Boolean))].slice(0, 3);
}
function artistVariants(value) {
  const s = String(value || "").trim(), first = s.split(/\s+(?:feat\.?|ft\.?|featuring)\s+|\s*[&,/]\s*/i)[0].trim();
  return [...new Set([s, first].filter(Boolean))].slice(0, 2);
}
async function limited(tasks, max = 4) {
  const out = []; let next = 0;
  const workers = Array.from({ length: Math.min(max, tasks.length) }, async () => {
    while (next < tasks.length) { const i = next++; try { out[i] = await tasks[i](); } catch { out[i] = null; } }
  });
  await Promise.all(workers); return out;
}
async function better(path, q, format) {
  const provider = `Better Lyrics ${format.toUpperCase()}`;
  const d = await get(makeUrl(BETTER, path, q));
  if (!d) { record(provider, false); return null; }
  const raw = format === "qrc" ? d.lyrics || d.qrc || "" : format === "ttml" ? d.ttml || d.lyrics || "" : d.lyrics || d.syncedLyrics || "";
  const lyrics = format === "qrc" ? parseQrc(raw) : format === "ttml" ? parseTtml(raw) : parseLrc(raw);
  record(provider, !!lyrics);
  return lyrics ? { lyrics, rank: format === "qrc" ? 4 : format === "ttml" ? 3 : 2, source: provider, match: 1 } : null;
}
async function lrclib(title, artist, album, duration, isrc) {
  const d = await get(makeUrl(LRCLIB, "/api/get", { track_name: title, artist_name: artist, album_name: album, duration: duration || "" }));
  if (!d || d.instrumental) { record("LRCLIB", false); return null; }
  const details = candidateDetails(d, title, artist, duration, isrc), match = details.match;
  if (match < .68) { record("LRCLIB", false); return null; }
  const synced = parseLrc(d.syncedLyrics || "");
  record("LRCLIB", !!(synced || d.plainLyrics?.trim()));
  if (synced) return { lyrics: synced, rank: 2, source: "LRCLIB", match, details };
  return d.plainLyrics?.trim() ? { plain: d.plainLyrics.trim(), rank: 1, source: "LRCLIB", match, details } : null;
}
async function lrclibSearch(title, artist, duration, isrc) {
  const list = await get(makeUrl(LRCLIB, "/api/search", { track_name: title, artist_name: artist }));
  if (!Array.isArray(list)) { record("LRCLIB search", false); return null; }
  const candidates = list.filter(x => !x.instrumental).map(item => ({ item, details: candidateDetails(item, title, artist, duration, isrc), match: score(item, title, artist, duration, isrc) })).filter(x => x.match >= .68).sort((a,b) => b.match-a.match).slice(0, 3);
  for (const c of candidates) {
    const d = await get(`${LRCLIB}/api/get/${encodeURIComponent(c.item.id)}`, 3500);
    if (!d || d.instrumental) continue;
    const synced = parseLrc(d.syncedLyrics || "");
    if (synced) { record("LRCLIB search", true); return { lyrics: synced, rank: 2, source: "LRCLIB search", match: c.match, details: c.details }; }
    if (d.plainLyrics?.trim()) { record("LRCLIB search", true); return { plain: d.plainLyrics.trim(), rank: 1, source: "LRCLIB search", match: c.match, details: c.details }; }
  }
  record("LRCLIB search", false); return null;
}
async function netease(title, artist, duration, isrc) {
  const q = `${title} ${artist}`;
  const search = await get(makeUrl(NETEASE, "/api/search/get", { s: q, type: 1, limit: 8 }), 5000, { referer: "https://music.163.com/" });
  const songs = search?.result?.songs || search?.result?.songCount && search?.result?.songs || [];
  if (!songs.length) { record("NetEase", false); return null; }
  const candidates = songs.map(song => {
    const item = { title: song.name, artist: (song.artists || song.ar || []).map(x => x.name).join(" "), duration: Number(song.duration || song.dt) / 1000, id: song.id };
    return { item, details: candidateDetails(item, title, artist, duration, isrc), match: score(item, title, artist, duration, isrc) };
  }).filter(x => x.match >= .68).sort((a,b) => b.match-a.match).slice(0, 3);
  for (const c of candidates) {
    const d = await get(makeUrl(NETEASE, "/api/song/lyric", { id: c.item.id, lv: 1, kv: 1, tv: -1 }), 4500, { referer: "https://music.163.com/" });
    const synced = parseLrc(d?.lrc?.lyric || "");
    if (synced) { record("NetEase", true); return { lyrics: synced, rank: 2, source: "NetEase", match: c.match, details: c.details }; }
    if (d?.nolyric) continue;
  }
  record("NetEase", false); return null;
}
async function ovh(title, artist) {
  const d = await get(`${OVH}/v1/${encodeURIComponent(artist.split(",")[0].trim())}/${encodeURIComponent(title)}`, 4500);
  const ok = !!d?.lyrics?.trim(); record("lyrics.ovh", ok);
  return ok ? { plain: d.lyrics.trim(), rank: 1, source: "lyrics.ovh", match: .7 } : null;
}
function cacheGet(key) {
  const hit = cache.get(key); if (!hit) return null;
  if (Date.now() - hit.time > CACHE_TTL) { cache.delete(key); return null; }
  return hit.value;
}
function cacheSet(key, value) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, { time: Date.now(), value });
}
async function lookup(request) {
  const p = new URL(request.url).searchParams;
  const title = (p.get("title") || "").trim(), artist = (p.get("artist") || "").trim(), album = (p.get("album") || "").trim();
  const duration = Math.max(0, Number(p.get("duration") || 0)), isrc = (p.get("isrc") || "").trim();
  if (!title || !artist) return json({ error: "title and artist are required" }, 400, 0);
  const key = [norm(title), norm(artist), norm(album), Math.round(duration), norm(isrc)].join("|");
  const cached = cacheGet(key); if (cached) return json(cached, 200, 120);
  const titleList = variants(title), artists = artistVariants(artist), primaryArtist = artists[0];
  const tasks = [];
  // Limit query fan-out: at most two title forms and two artist forms per provider.
  for (const t of titleList.slice(0, 2)) {
    tasks.push(() => better("/qq/getLyrics", { s: t, a: primaryArtist, al: album, d: duration || "", isrc }, "qrc"));
    tasks.push(() => better("/getLyrics", { s: t, a: primaryArtist, al: album, d: duration || "", isrc }, "ttml"));
  }
  tasks.push(() => lrclib(titleList[0], primaryArtist, album, duration, isrc));
  tasks.push(() => netease(titleList[0], primaryArtist, duration, isrc));
  let results = await limited(tasks, 4), best = pick(results, duration);
  if (!best || best.match < .68 || best.rank < 3) {
    const fallbackTasks = [
      () => better("/kugou/getLyrics", { s: titleList[0], a: primaryArtist, al: album, d: duration || "" }, "lrc"),
      () => lrclibSearch(titleList[0], primaryArtist, duration, isrc),
      () => ovh(titleList[0], primaryArtist)
    ];
    results = results.concat(await limited(fallbackTasks, 3)); best = pick(results, duration);
  }
  if (!best || best.match < .68) return json({}, 404, 0);
  const details = best.details || { durationStatus: "unknown", durationDelta: null, candidateDuration: null, isrcMatch: false };
  lastLookup = {
    at: new Date().toISOString(), requested: { title, artist, duration: duration || null, isrc: isrc || null },
    selected: { provider: best.source, match: Number(best.match.toFixed(3)), timed: !!best.lyrics, timingFormat: best.rank >= 3 ? "word-level-or-enhanced" : best.lyrics ? "line-level" : "plain" },
    comparison: details, offsetAppliedSeconds: 0,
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
  if (u.pathname === "/manifest.json") return json({ id: "qorvex-lyrics", name: "Qorvex Lyrics", version: VERSION, description: "Multi-source synchronized lyrics provider", author: "VictorM810", resources: ["lyrics"] }, 200, 60);
  if (u.pathname === "/diagnostics") return json({ service: "Qorvex Lyrics", version: VERSION, providers: stats, lastLookup, syncPolicy: { automaticOffset: false, durationCheck: true, note: "No se desplazan timestamps sin un punto de alineación fiable." }, cache: { entries: cache.size, ttlSeconds: CACHE_TTL / 1000 } }, 200, 0);
  if (u.pathname === "/lyrics" && request.method === "GET") return lookup(request);
  return json({ error: "Not found" }, 404, 0);
} };
export { parseLrc, parseTtml, parseQrc, seconds, norm, similarity, score, candidateDetails, variants, artistVariants, pick };
