const VERSION = "0.3.0";
const BETTER = "https://api.betterlyrics.org";
const LRCLIB = "https://lrclib.net";
const OVH = "https://api.lyrics.ovh";

const headers = {
  "content-type": "application/json; charset=utf-8",
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "cache-control": "no-store"
};

function json(data, status = 200, cache = 120) {
  return new Response(JSON.stringify(data), { status, headers: { ...headers, "cache-control": status === 200 ? `public, max-age=${cache}` : "no-store" } });
}
function decode(value = "") {
  return String(value).replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => { const cp = Number(n); return cp <= 0x10ffff ? String.fromCodePoint(cp) : _; })
    .replace(/&#x([\da-f]+);/gi, (_, n) => { const cp = parseInt(n, 16); return cp <= 0x10ffff ? String.fromCodePoint(cp) : _; });
}
function seconds(value) {
  if (value == null) return null;
  const s = String(value).trim();
  if (/^\d+(?:\.\d+)?ms$/i.test(s)) return Number.parseFloat(s) / 1000;
  if (/^\d+(?:\.\d+)?s$/i.test(s)) return Number.parseFloat(s);
  if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s);
  const p = s.split(":");
  if (p.length < 2 || p.length > 3 || p.some(x => !/^\d+(?:\.\d+)?$/.test(x))) return null;
  const n = p.map(Number);
  return n.length === 3 ? n[0] * 3600 + n[1] * 60 + n[2] : n[0] * 60 + n[1];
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

// Walk TTML spans recursively so nested timed syllables, speaker agents and background vocals survive.
function parseTtml(raw) {
  if (typeof raw !== "string" || !raw) return null;
  const paragraphs = raw.match(/<p\b[\s\S]*?<\/p>/gi) || [], out = [];
  for (const paragraph of paragraphs) {
    const pOpen = paragraph.match(/<p\b[^>]*>/i)?.[0] || "";
    const pStart = seconds(pOpen.match(/\bbegin=["']([^"']+)["']/i)?.[1]);
    const agent = pOpen.match(/\bttm:agent=["']([^"']+)["']/i)?.[1];
    const isBg = /ttm:role=["']x-bg["']/i.test(pOpen);
    const tokens = [];
    const tagRe = /<\/?span\b[^>]*>|<[^>]+>|[^<]+/gi;
    let stack = [{ agent, bg: isBg }], m;
    while ((m = tagRe.exec(paragraph))) {
      const token = m[0];
      if (/^<\/span/i.test(token)) { if (stack.length > 1) stack.pop(); continue; }
      if (/^<span/i.test(token)) {
        const a = token.match(/\bttm:agent=["']([^"']+)["']/i)?.[1] || stack.at(-1).agent;
        const bg = stack.at(-1).bg || /ttm:role=["']x-bg["']/i.test(token);
        const t = seconds(token.match(/\bbegin=["']([^"']+)["']/i)?.[1]);
        stack.push({ agent: a, bg });
        if (t !== null) stack.at(-1).time = t;
      } else if (!token.startsWith("<")) {
        const content = decode(token);
        if (!content) continue;
        const ctx = stack.at(-1);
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

// QRC stores each word BEFORE its timing tuple. Accept legacy tuple-before-word samples too.
function parseQrc(raw) {
  if (typeof raw !== "string" || !raw) return null;
  const attr = raw.match(/\bLyricContent="([\s\S]*?)"\s*\/?>/i);
  const body = decode(attr ? attr[1] : raw).replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n");
  const out = [];
  for (const line of body.split(/\r?\n/)) {
    const h = line.match(/^\[(\d+),(\d+)\]/);
    if (!h) continue;
    const rest = line.slice(h[0].length), re = /\((\d+),(\d+)\)/g, matches = [...rest.matchAll(re)], parts = [];
    if (!matches.length) continue;
    const prefixLayout = matches[0].index > 0;
    let previousEnd = 0;
    for (let i = 0; i < matches.length; i++) {
      const tok = matches[i];
      const before = rest.slice(previousEnd, tok.index);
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
  if (x.includes(y) || y.includes(x)) return 0.88;
  const A = new Set(x.split(" ")), B = new Set(y.split(" "));
  return [...A].filter(w => B.has(w)).length / Math.max(A.size, B.size, 1);
}
function score(item, title, artist, duration) {
  const ts = similarity(item.trackName || item.name || item.title || "", title), as = similarity(item.artistName || item.artist || "", artist.split(",")[0]);
  let r = ts * 0.62 + as * 0.38;
  if (duration && Number(item.duration) > 0) { const d = Math.abs(Number(item.duration) - duration); r += d <= 2 ? .12 : d <= 6 ? .07 : d <= 15 ? .02 : -.18; }
  return Math.max(0, Math.min(1, r));
}
async function get(url, timeoutMs = 6000) {
  const c = new AbortController(), timer = setTimeout(() => c.abort(), timeoutMs);
  try { const r = await fetch(url, { headers: { accept: "application/json", "user-agent": `Mochy Qorvex-Lyrics/${VERSION}`, "x-user-agent": `Qorvex-Lyrics/${VERSION}` }, signal: c.signal }); return r.ok ? await r.json() : null; }
  catch { return null; } finally { clearTimeout(timer); }
}
function makeUrl(base, path, params) { const u = new URL(path, base); for (const [k, v] of Object.entries(params)) if (v !== "" && v != null) u.searchParams.set(k, String(v)); return u.toString(); }
function pick(results) { return results.filter(Boolean).sort((a, b) => b.rank - a.rank)[0] || null; }
async function better(path, q, format) {
  const d = await get(makeUrl(BETTER, path, q)); if (!d) return null;
  const raw = format === "qrc" ? d.lyrics || d.qrc || "" : format === "ttml" ? d.ttml || d.lyrics || "" : d.lyrics || d.syncedLyrics || "";
  const lyrics = format === "qrc" ? parseQrc(raw) : format === "ttml" ? parseTtml(raw) : parseLrc(raw);
  return lyrics ? { lyrics, rank: format === "qrc" ? 4 : format === "ttml" ? 3 : 2, source: `Better Lyrics ${format.toUpperCase()}` } : null;
}
async function lrclib(title, artist, album, duration) {
  const d = await get(makeUrl(LRCLIB, "/api/get", { track_name: title, artist_name: artist, album_name: album, duration: duration || "" }));
  if (!d || d.instrumental || score(d, title, artist, duration) < .58) return null;
  const synced = parseLrc(d.syncedLyrics || ""); if (synced) return { lyrics: synced, rank: 2, source: "LRCLIB" };
  return d.plainLyrics?.trim() ? { plain: d.plainLyrics.trim(), rank: 1, source: "LRCLIB" } : null;
}
async function lrclibSearch(title, artist, duration) {
  const list = await get(makeUrl(LRCLIB, "/api/search", { track_name: title, artist_name: artist })); if (!Array.isArray(list)) return null;
  const candidates = list.filter(x => !x.instrumental).map(item => ({ item, match: score(item, title, artist, duration) })).filter(x => x.match >= .62).sort((a,b) => b.match-a.match).slice(0,3);
  for (const c of candidates) { const d = await get(`${LRCLIB}/api/get/${encodeURIComponent(c.item.id)}`, 3500); if (!d || d.instrumental) continue; const s = parseLrc(d.syncedLyrics || ""); if (s) return { lyrics: s, rank: 2, source: "LRCLIB search" }; if (d.plainLyrics?.trim()) return { plain: d.plainLyrics.trim(), rank: 1, source: "LRCLIB search" }; }
  return null;
}
async function ovh(title, artist) {
  const d = await get(`${OVH}/v1/${encodeURIComponent(artist.split(",")[0].trim())}/${encodeURIComponent(title)}`, 4500);
  return d?.lyrics?.trim() ? { plain: d.lyrics.trim(), rank: 1, source: "lyrics.ovh" } : null;
}
function variants(value) {
  const base = String(value || "").trim(); if (!base) return [];
  const cleaned = base.replace(/\s*\([^)]*\)|\s*\[[^\]]*\]/g, "").replace(/\s+-\s+(remaster(ed)?|live|radio edit).*$/i, "").trim();
  return [...new Set([base, cleaned, base.replace(/[’‘]/g, "'").replace(/[–—]/g, "-")].filter(Boolean))].slice(0,3);
}
async function lookup(request) {
  const p = new URL(request.url).searchParams, title = (p.get("title") || "").trim(), artist = (p.get("artist") || "").trim(), album = (p.get("album") || "").trim(), duration = Math.max(0, Number(p.get("duration") || 0));
  if (!title || !artist) return json({ error: "title and artist are required" }, 400, 0);
  const deadline = new Promise(resolve => setTimeout(() => resolve(null), 11500));
  const work = (async () => {
    let all = [];
    for (const t of variants(title)) {
      const q = { s: t, a: artist, al: album, d: duration || "", isrc: p.get("isrc") || "" };
      const first = await Promise.all([better("/qq/getLyrics", q, "qrc"), better("/getLyrics", q, "ttml"), lrclib(t, artist, album, duration)]);
      all.push(...first);
      const best = pick(all); if (best?.rank >= 3) return best;
    }
    const second = await Promise.all([better("/kugou/getLyrics", { s:title, a:artist, al:album, d:duration || "" }, "lrc"), lrclibSearch(title, artist, duration), ovh(title, artist)]);
    return pick([...all, ...second]);
  })();
  const best = await Promise.race([work, deadline]);
  if (!best) return json({}, 404, 0);
  return best.lyrics ? json({ syncedLyrics: best.lyrics }, 200, 180) : json({ plainLyrics: best.plain }, 200, 180);
}
export default { async fetch(request) {
  const u = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { headers });
  if (u.pathname === "/health") return json({ ok: true, service: "Qorvex Lyrics", version: VERSION }, 200, 60);
  if (u.pathname === "/manifest.json") return json({ id: "qorvex-lyrics", name: "Qorvex Lyrics", version: VERSION, description: "Multi-source synchronized lyrics provider", author: "VictorM810", resources: ["lyrics"] }, 200, 60);
  if (u.pathname === "/lyrics" && request.method === "GET") return lookup(request);
  return json({ error: "Not found" }, 404, 0);
} };
export { parseLrc, parseTtml, parseQrc, seconds, norm, similarity };
