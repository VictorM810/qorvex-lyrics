const VERSION = "0.2.2";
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
    headers: {
      ...headers,
      "cache-control": status === 200 ? `public, max-age=${cache}` : "no-store"
    }
  });
}

function decode(value = "") {
  return String(value)
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => {
      const cp = Number(n);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : _;
    })
    .replace(/&#x([\da-f]+);/gi, (_, n) => {
      const cp = parseInt(n, 16);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : _;
    });
}

// Accepts seconds, MM:SS, HH:MM:SS, and TTML clock values ending in s or ms.
function seconds(value) {
  if (value == null) return null;
  const s = String(value).trim();
  if (!s) return null;

  if (/^\d+(?:\.\d+)?ms$/i.test(s)) return Number.parseFloat(s) / 1000;
  if (/^\d+(?:\.\d+)?s$/i.test(s)) return Number.parseFloat(s);
  if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s);

  const parts = s.split(":");
  if (parts.length < 2 || parts.length > 3 || parts.some(p => !/^\d+(?:\.\d+)?$/.test(p))) return null;
  const nums = parts.map(Number);
  return nums.length === 3
    ? nums[0] * 3600 + nums[1] * 60 + nums[2]
    : nums[0] * 60 + nums[1];
}

function stamp(value, open = "[", close = "]") {
  const n = Math.max(0, Number(value) || 0);
  const minutes = Math.floor(n / 60);
  const secs = (n - minutes * 60).toFixed(2).padStart(5, "0");
  return `${open}${String(minutes).padStart(2, "0")}:${secs}${close}`;
}
const time = t => stamp(t);
const wordTime = t => stamp(t, "<", ">");

function parseLrc(raw) {
  if (typeof raw !== "string") return null;
  const rows = [];
  for (const line of raw.replace(/\r/g, "").split("\n")) {
    // Accept overlong seconds too; formatting normalizes them into valid time.
    const tags = [...line.matchAll(/\[(\d{1,4}):(\d{2,}(?:\.\d{1,3})?)\]/g)];
    if (!tags.length) continue;
    const lyric = line.slice(tags.at(-1).index + tags.at(-1)[0].length).trim();
    if (!lyric || /^\w+:.+$/.test(lyric)) continue;
    for (const tag of tags) {
      const t = Number(tag[1]) * 60 + Number(tag[2]);
      if (Number.isFinite(t)) rows.push({ t, lyric });
    }
  }
  rows.sort((a, b) => a.t - b.t);
  return rows.length ? rows.map(row => time(row.t) + row.lyric).join("\n") : null;
}

function parseTtml(raw) {
  if (typeof raw !== "string" || !raw) return null;
  const paragraphs = raw.match(/<p\b[\s\S]*?<\/p>/gi) || [];
  const output = [];

  for (const paragraph of paragraphs) {
    const pOpen = paragraph.match(/<p\b[^>]*>/i)?.[0] || "";
    const pBegin = pOpen.match(/\bbegin=["']([^"']+)["']/i)?.[1];
    const lineStart = seconds(pBegin);
    const spans = paragraph.match(/<span\b[^>]*>[\s\S]*?<\/span>/gi) || [];
    const words = [];

    for (const span of spans) {
      const open = span.match(/<span\b[^>]*>/i)?.[0] || "";
      const begin = open.match(/\bbegin=["']([^"']+)["']/i)?.[1];
      const t = seconds(begin);
      // Preserve whitespace exactly. Trimming every span was destroying word boundaries.
      const content = decode(
        span.replace(/^<span\b[^>]*>/i, "").replace(/<\/span>$/i, "").replace(/<[^>]*>/g, "")
      );
      if (t !== null && content.trim()) words.push({ t, content });
    }

    words.sort((a, b) => a.t - b.t);
    if (words.length) {
      const start = lineStart ?? words[0].t;
      const body = words.map(word => wordTime(word.t) + word.content).join("").trim();
      if (body) output.push(time(start) + body);
    } else {
      const text = decode(paragraph.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
      if (text && lineStart !== null) output.push(time(lineStart) + text);
    }
  }
  return output.length ? output.join("\n") : null;
}

function parseQrc(raw) {
  if (typeof raw !== "string" || !raw) return null;
  const attribute = raw.match(/\bLyricContent="([\s\S]*?)"\s*\/?>/i);
  const body = decode(attribute ? attribute[1] : raw);
  const output = [];

  for (const line of body.split(/\r?\n/)) {
    const header = line.match(/^\[(\d+),(\d+)\]/);
    if (!header) continue;
    const rest = line.slice(header[0].length);
    const tokens = [...rest.matchAll(/\((\d+),(\d+)\)/g)];
    const parts = [];

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      const start = token.index + token[0].length;
      const end = i + 1 < tokens.length ? tokens[i + 1].index : rest.length;
      const content = rest.slice(start, end);
      const t = Number(token[1]) / 1000;
      if (content.trim() && Number.isFinite(t)) parts.push({ t, content });
    }

    if (!parts.length) continue;
    const full = parts.map(part => part.content).join("").trim();
    if (!full || /^(lyrics by|composed by|arranged by|producer|作词|作曲|编曲|制作人)\s*[:：]/i.test(full)) continue;
    output.push(time(Number(header[1]) / 1000) +
      parts.map(part => wordTime(part.t) + part.content).join("").trim());
  }
  return output.length ? output.join("\n") : null;
}

function norm(value = "") {
  return String(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/\b(feat|ft)\.?\b.*$/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}
function similarity(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.includes(y) || y.includes(x)) return 0.88;
  const A = new Set(x.split(" ")), B = new Set(y.split(" "));
  return [...A].filter(word => B.has(word)).length / Math.max(A.size, B.size, 1);
}
function score(item, title, artist, duration) {
  const titleScore = similarity(item.trackName || item.name || item.title || "", title);
  const artistScore = similarity(item.artistName || item.artist || "", artist.split(",")[0]);
  let result = titleScore * 0.62 + artistScore * 0.38;
  if (duration && Number(item.duration) > 0) {
    const difference = Math.abs(Number(item.duration) - duration);
    result += difference <= 2 ? 0.12 : difference <= 6 ? 0.07 : difference <= 15 ? 0.02 : -0.18;
  }
  return Math.max(0, Math.min(1, result));
}

async function get(url, timeoutMs = 6500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: {
        "accept": "application/json",
        "user-agent": `Mochy Qorvex-Lyrics/${VERSION}`,
        "x-user-agent": `Qorvex-Lyrics/${VERSION}`
      },
      signal: controller.signal
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
function makeUrl(base, path, params) {
  const target = new URL(path, base);
  for (const [key, value] of Object.entries(params)) {
    if (value !== "" && value != null) target.searchParams.set(key, String(value));
  }
  return target.toString();
}
function pickTimed(results) {
  return results.filter(Boolean).sort((a, b) => b.rank - a.rank)[0] || null;
}

async function better(path, query, format) {
  const data = await get(makeUrl(BETTER, path, query), 6500);
  if (!data) return null;

  if (format === "qrc") {
    const lyrics = parseQrc(data.lyrics || data.qrc || "");
    return lyrics ? { lyrics, rank: 4, source: "Better Lyrics QQ" } : null;
  }
  if (format === "ttml") {
    const lyrics = parseTtml(data.ttml || data.lyrics || "");
    return lyrics ? { lyrics, rank: 3, source: "Better Lyrics TTML" } : null;
  }
  const lyrics = parseLrc(data.lyrics || data.syncedLyrics || "");
  return lyrics ? { lyrics, rank: 2, source: "Better Lyrics Kugou" } : null;
}

async function lrclib(title, artist, album, duration) {
  const data = await get(makeUrl(LRCLIB, "/api/get", {
    track_name: title, artist_name: artist, album_name: album, duration: duration || ""
  }), 6500);
  if (!data || data.instrumental || score(data, title, artist, duration) < 0.58) return null;

  const synced = parseLrc(data.syncedLyrics || "");
  if (synced) return { lyrics: synced, rank: 2, source: "LRCLIB" };
  if (typeof data.plainLyrics === "string" && data.plainLyrics.trim()) {
    return { plain: data.plainLyrics.trim(), rank: 1, source: "LRCLIB" };
  }
  return null;
}

async function lrclibSearch(title, artist, duration) {
  const list = await get(makeUrl(LRCLIB, "/api/search", {
    track_name: title, artist_name: artist
  }), 5000);
  if (!Array.isArray(list)) return null;

  const candidates = list.filter(item => !item.instrumental)
    .map(item => ({ item, match: score(item, title, artist, duration) }))
    .filter(entry => entry.match >= 0.62)
    .sort((a, b) => b.match - a.match).slice(0, 3);

  for (const candidate of candidates) {
    const data = await get(`${LRCLIB}/api/get/${encodeURIComponent(candidate.item.id)}`, 3500);
    if (!data || data.instrumental) continue;
    const synced = parseLrc(data.syncedLyrics || "");
    if (synced) return { lyrics: synced, rank: 2, source: "LRCLIB search" };
    if (data.plainLyrics) return { plain: data.plainLyrics, rank: 1, source: "LRCLIB search" };
  }
  return null;
}

async function ovh(title, artist) {
  const firstArtist = encodeURIComponent(artist.split(",")[0].trim());
  const encodedTitle = encodeURIComponent(title);
  const data = await get(`${OVH}/v1/${firstArtist}/${encodedTitle}`, 5000);
  return data?.lyrics?.trim()
    ? { plain: data.lyrics.trim(), rank: 1, source: "lyrics.ovh" }
    : null;
}

async function lookup(request) {
  const params = new URL(request.url).searchParams;
  const title = (params.get("title") || "").trim();
  const artist = (params.get("artist") || "").trim();
  const album = (params.get("album") || "").trim();
  const duration = Math.max(0, Number(params.get("duration") || 0));
  const isrc = (params.get("isrc") || "").trim();

  if (!title || !artist) return json({ error: "title and artist are required" }, 400, 0);

  const query = { s: title, a: artist, al: album, d: duration || "", isrc };
  // Mochy allows up to 20 seconds; leave margin for its other lyric sources.
  const deadline = new Promise(resolve => setTimeout(() => resolve(null), 10500));
  const work = (async () => {
    const first = await Promise.all([
      better("/qq/getLyrics", query, "qrc"),
      better("/getLyrics", query, "ttml"),
      lrclib(title, artist, album, duration)
    ]);
    let best = pickTimed(first);

    if (!best || best.rank < 3) {
      const second = await Promise.all([
        better("/kugou/getLyrics", query, "lrc"),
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
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers });
    if (url.pathname === "/health") {
      return json({ ok: true, service: "Qorvex Lyrics", version: VERSION }, 200, 60);
    }
    if (url.pathname === "/manifest.json") {
      return json({
        id: "qorvex-lyrics",
        name: "Qorvex Lyrics",
        version: VERSION,
        description: "Multi-source synchronized lyrics provider",
        author: "VictorM810",
        resources: ["lyrics"]
      }, 200, 60);
    }
    if (url.pathname === "/lyrics" && request.method === "GET") return lookup(request);
    return json({ error: "Not found" }, 404, 0);
  }
};

export { parseLrc, parseTtml, parseQrc, seconds };
