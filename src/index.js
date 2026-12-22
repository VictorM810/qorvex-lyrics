const VERSION = "0.2.1";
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
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...headers, "cache-control": status === 200 ? `public, max-age=${cache}` : "no-store" }
  });
}

function decode(s = "") {
  return String(s)
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function seconds(value) {
  if (value == null) return null;
  const s = String(value).trim();
  if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s);
  const p = s.split(":").map(Number);
  if (p.some(Number.isNaN) || p.length < 2 || p.length > 3) return null;
  // Normalize overlong seconds (for example 01:60.00) instead of emitting invalid LRC.
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
}

function time(t) {
  const n = Math.max(0, Number(t) || 0);
  const m = Math.floor(n / 60);
  const sec = (n - m * 60).toFixed(2).padStart(5, "0");
  return `[${String(m).padStart(2, "0")}:${sec}]`;
}
function wordTime(t) {
  const n = Math.max(0, Number(t) || 0);
  const m = Math.floor(n / 60);
  const sec = (n - m * 60).toFixed(2).padStart(5, "0");
  return `<${String(m).padStart(2, "0")}:${sec}>`;
}

function parseLrc(raw) {
  if (typeof raw !== "string") return null;
  const rows = [];
  for (const line of raw.replace(/\r/g, "").split("\n")) {
    const tags = [...line.matchAll(/\[(\d{1,3}):(\d{2}(?:\.\d{1,3})?)\]/g)];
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
  const paras = raw.match(/<p\b[\s\S]*?<\/p>/gi) || [];
  const out = [];
  for (const p of paras) {
    const pTag = p.match(/<p\b[^>]*>/i)?.[0] || "";
    const pBegin = pTag.match(/\bbegin=["']([^"']+)["']/i)?.[1];
    const lineStart = seconds(pBegin);
    const spans = p.match(/<span\b[^>]*>[\s\S]*?<\/span>/gi) || [];
    const words = [];
    for (const span of spans) {
      const tag = span.match(/<span\b[^>]*>/i)?.[0] || "";
      const begin = tag.match(/\bbegin=["']([^"']+)["']/i)?.[1];
      const t = seconds(begin);
      const content = decode(span.replace(/^<span\b[^>]*>/i, "").replace(/<\/span>$/i, "").replace(/<[^>]*>/g, "")).trim();
      if (t !== null && content) words.push({ t, content });
    }
    words.sort((a, b) => a.t - b.t);
    if (words.length) {
      const start = lineStart ?? words[0].t;
      out.push(time(start) + words.map(w => wordTime(w.t) + w.content).join(""));
    } else {
      const text = decode(p.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
      if (text && lineStart !== null) out.push(time(lineStart) + text);
    }
  }
  return out.length ? out.join("\n") : null;
}

function parseQrc(raw) {
  if (typeof raw !== "string" || !raw) return null;
  const attr = raw.match(/\bLyricContent="([\s\S]*?)"\s*\/?>/i);
  const body = decode(attr ? attr[1] : raw);
  const out = [];
  for (const line of body.split(/\r?\n/)) {
    const h = line.match(/^\[(\d+),(\d+)\]/);
    if (!h) continue;
    const rest = line.slice(h[0].length);
    const tokens = [...rest.matchAll(/\((\d+),(\d+)\)/g)];
    if (!tokens.length) continue;
    const parts = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      const start = token.index + token[0].length;
      const end = i + 1 < tokens.length ? tokens[i + 1].index : rest.length;
      const text = rest.slice(start, end);
      const t = Number(token[1]) / 1000;
      if (text.trim()) parts.push({ t, text });
    }
    if (!parts.length) continue;
    const full = parts.map(p => p.text).join("").trim();
    if (!full || /^(lyrics by|composed by|arranged by|producer|作词|作曲|编曲|制作人)\s*[:：]/i.test(full)) continue;
    out.push(time(Number(h[1]) / 1000) + parts.map(p => wordTime(p.t) + p.text).join(""));
  }
  return out.length ? out.join("\n") : null;
}

function norm(s = "") {
  return String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/\b(feat|ft)\.?\b.*$/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}
function similarity(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.includes(y) || y.includes(x)) return 0.88;
  const A = new Set(x.split(" ")), B = new Set(y.split(" "));
  return [...A].filter(v => B.has(v)).length / Math.max(A.size, B.size, 1);
}
function score(item, title, artist, duration) {
  const t = similarity(item.trackName || item.name || item.title || "", title);
  const a = similarity(item.artistName || item.artist || "", artist.split(",")[0]);
  let s = t * 0.62 + a * 0.38;
  if (duration && Number(item.duration) > 0) {
    const d = Math.abs(Number(item.duration) - duration);
    s += d <= 2 ? 0.12 : d <= 6 ? 0.07 : d <= 15 ? 0.02 : -0.18;
  }
  return Math.max(0, Math.min(1, s));
}

async function get(url, ms = 7500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const r = await fetch(url, {
      headers: {
        "accept": "application/json",
        "user-agent": `Mochy Qorvex-Lyrics/${VERSION}`,
        "x-user-agent": `Qorvex-Lyrics/${VERSION}`
      },
      signal: controller.signal
    });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
  finally { clearTimeout(timer); }
}
function url(base, path, params) {
  const u = new URL(path, base);
  for (const [k, v] of Object.entries(params)) if (v !== "" && v != null) u.searchParams.set(k, String(v));
  return u.toString();
}
function pickTimed(results) {
  return results.filter(Boolean).sort((a, b) => b.rank - a.rank)[0] || null;
}

async function better(path, q, type) {
  const d = await get(url(BETTER, path, q), 6500);
  if (!d) return null;
  if (type === "qrc") {
    const lyrics = parseQrc(d.lyrics || d.qrc || "");
    return lyrics ? { lyrics, rank: 4, source: "Better Lyrics QQ" } : null;
  }
  if (type === "ttml") {
    const lyrics = parseTtml(d.ttml || d.lyrics || "");
    return lyrics ? { lyrics, rank: 3, source: "Better Lyrics TTML" } : null;
  }
  const lyrics = parseLrc(d.lyrics || d.syncedLyrics || "");
  return lyrics ? { lyrics, rank: 2, source: "Better Lyrics Kugou" } : null;
}

async function lrclib(title, artist, album, duration) {
  const d = await get(url(LRCLIB, "/api/get", {
    track_name: title, artist_name: artist, album_name: album, duration: duration || ""
  }), 6500);
  if (!d || d.instrumental || score(d, title, artist, duration) < 0.58) return null;
  const synced = parseLrc(d.syncedLyrics || "");
  if (synced) return { lyrics: synced, rank: 2, source: "LRCLIB" };
  if (typeof d.plainLyrics === "string" && d.plainLyrics.trim())
    return { plain: d.plainLyrics.trim(), rank: 1, source: "LRCLIB" };
  return null;
}

async function lrclibSearch(title, artist, duration) {
  const list = await get(url(LRCLIB, "/api/search", { track_name: title, artist_name: artist }), 5000);
  if (!Array.isArray(list)) return null;
  const candidates = list.filter(x => !x.instrumental)
    .map(item => ({ item, s: score(item, title, artist, duration) }))
    .filter(x => x.s >= 0.62).sort((a, b) => b.s - a.s).slice(0, 3);
  for (const c of candidates) {
    const d = await get(`${LRCLIB}/api/get/${encodeURIComponent(c.item.id)}`, 3500);
    if (!d || d.instrumental) continue;
    const synced = parseLrc(d.syncedLyrics || "");
    if (synced) return { lyrics: synced, rank: 2, source: "LRCLIB search" };
    if (d.plainLyrics) return { plain: d.plainLyrics, rank: 1, source: "LRCLIB search" };
  }
  return null;
}

async function ovh(title, artist) {
  const a = encodeURIComponent(artist.split(",")[0].trim());
  const t = encodeURIComponent(title);
  const d = await get(`${OVH}/v1/${a}/${t}`, 5000);
  return d?.lyrics?.trim() ? { plain: d.lyrics.trim(), rank: 1, source: "lyrics.ovh" } : null;
}

async function lookup(request) {
  const p = new URL(request.url).searchParams;
  const title = (p.get("title") || "").trim();
  const artist = (p.get("artist") || "").trim();
  const album = (p.get("album") || "").trim();
  const duration = Math.max(0, Number(p.get("duration") || 0));
  const isrc = (p.get("isrc") || "").trim();
  if (!title || !artist) return json({ error: "title and artist are required" }, 400, 0);

  const q = { s: title, a: artist, al: album, d: duration || "", isrc };
  // Stay comfortably below Mochy's 12-second timeout.
  const deadline = new Promise(resolve => setTimeout(() => resolve(null), 10500));
  const work = (async () => {
    const first = await Promise.all([
      better("/qq/getLyrics", q, "qrc"),
      better("/getLyrics", q, "ttml"),
      lrclib(title, artist, album, duration)
    ]);
    let best = pickTimed(first);
    if (!best || best.rank < 3) {
      const second = await Promise.all([
        better("/kugou/getLyrics", q, "lrc"),
        lrclibSearch(title, artist, duration),
        ovh(title, artist)
      ]);
      best = pickTimed([...first, ...second]);
    }
    return best;
  })();
  const best = await Promise.race([work, deadline]);
  if (!best) return json({}, 404, 0);
  return best.lyrics
    ? json({ syncedLyrics: best.lyrics }, 200, 120)
    : json({ plainLyrics: best.plain }, 200, 120);
}


export default {
  async fetch(request) {
    const u = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers });
    if (u.pathname === "/health") return json({ ok: true, service: "Qorvex Lyrics", version: VERSION }, 200, 60);
    if (u.pathname === "/manifest.json") return json({
      id: "qorvex-lyrics",
      name: "Qorvex Lyrics",
      version: VERSION,
      description: "Multi-source lyrics provider with word, syllable and line timing",
      author: "VictorM810",
      resources: ["lyrics"]
    }, 200, 60);
    if (u.pathname === "/lyrics" && request.method === "GET") return lookup(request);
    return json({ error: "Not found" }, 404, 0);
  }
};

export { parseLrc, parseTtml, parseQrc, seconds };
