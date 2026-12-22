const VERSION = "0.1.0";
const BETTER = "https://api.betterlyrics.org";
const LRCLIB = "https://lrclib.net";

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "access-control-allow-headers": "Content-Type",
};

function reply(data, status = 200, cache = 300) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, "content-type": "application/json; charset=utf-8", "cache-control": `public, max-age=${cache}` },
  });
}

function xmlText(value) {
  return String(value || "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}
function strip(value) { return xmlText(String(value || "").replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim(); }
function seconds(value) {
  if (!value) return null;
  const s = String(value).trim();
  let m = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{2}(?:\.\d+)?)$/);
  if (m) return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  m = s.match(/^([\d.]+)(ms|s)$/i);
  if (m) return Number(m[1]) / (m[2].toLowerCase() === "ms" ? 1000 : 1);
  return null;
}
function lineStamp(t) { const n = Math.max(0, t); return `[${String(Math.floor(n / 60)).padStart(2, "0")}:${(n % 60).toFixed(2).padStart(5, "0")}]`; }
function inlineStamp(t) { const n = Math.max(0, t); return `<${String(Math.floor(n / 60)).padStart(2, "0")}:${(n % 60).toFixed(2).padStart(5, "0")}>`; }
function attr(tag, name) { const m = String(tag).match(new RegExp(`\\b${name}\\s*=\\s*(['"])(.*?)\\1`, "i")); return m?.[2] ?? null; }

// TTML word/syllable timings are preserved as inline timestamps for Mochy.
function parseTtml(ttml) {
  if (typeof ttml !== "string" || !ttml) return null;
  const paragraphs = ttml.match(/<p\b[\s\S]*?<\/p>/gi) || [];
  const lines = [];
  for (const p of paragraphs) {
    const pTag = p.match(/<p\b[^>]*>/i)?.[0] || "";
    const pStart = seconds(attr(pTag, "begin"));
    const spans = p.match(/<span\b[^>]*>[\s\S]*?<\/span>/gi) || [];
    const words = [];
    for (const span of spans) {
      const tag = span.match(/<span\b[^>]*>/i)?.[0] || "";
      const start = seconds(attr(tag, "begin"));
      const text = strip(span.replace(/^<span\b[^>]*>/i, "").replace(/<\/span>$/i, ""));
      if (start !== null && text) words.push({ start, text });
    }
    if (words.length) {
      lines.push(lineStamp(pStart ?? words[0].start) + words.map(w => inlineStamp(w.start) + w.text).join(""));
    } else {
      const text = strip(p);
      if (text && pStart !== null) lines.push(lineStamp(pStart) + text);
    }
  }
  return lines.length ? lines.join("\n") : null;
}

async function fetchJson(url, timeout = 6500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { headers: { accept: "application/json", "user-agent": `Qorvex-Lyrics/${VERSION}` }, signal: controller.signal });
    if (!response.ok) return null;
    return await response.json();
  } finally { clearTimeout(timer); }
}
function buildUrl(base, path, params) {
  const url = new URL(path, base);
  for (const [key, value] of Object.entries(params)) if (value !== "" && value != null) url.searchParams.set(key, String(value));
  return url.toString();
}

async function lookup(url) {
  const u = new URL(url);
  const title = (u.searchParams.get("title") || "").trim();
  const artist = (u.searchParams.get("artist") || "").trim();
  const album = (u.searchParams.get("album") || "").trim();
  const duration = Math.round(Number(u.searchParams.get("duration") || 0));
  if (!title || !artist) return reply({ error: "title and artist are required" }, 400, 0);
  const params = { s: title, a: artist, al: album, d: duration || "" };

  // Best-effort TTML source. If it contains timed spans, return the fine-grained data.
  try {
    const data = await fetchJson(buildUrl(BETTER, "/getLyrics", params));
    const syncedLyrics = parseTtml(data?.ttml);
    if (syncedLyrics) return reply({ syncedLyrics, source: "Better Lyrics (TTML)" });
  } catch (_) {}

  // Line-synced fallback through Better Lyrics' Kugou route.
  try {
    const data = await fetchJson(buildUrl(BETTER, "/kugou/getLyrics", params));
    const lyrics = data?.lyrics || data?.syncedLyrics || data?.lrc;
    if (typeof lyrics === "string" && lyrics.trim()) return reply({ syncedLyrics: lyrics, source: "Kugou via Better Lyrics" });
  } catch (_) {}

  // LRCLIB line-synced/plain fallback.
  try {
    const lr = await fetchJson(buildUrl(LRCLIB, "/api/get", {
      track_name: title, artist_name: artist, album_name: album, duration: duration || "",
    }));
    if (lr && !lr.instrumental) {
      if (typeof lr.syncedLyrics === "string" && lr.syncedLyrics.trim()) return reply({ syncedLyrics: lr.syncedLyrics, source: "LRCLIB" });
      if (typeof lr.plainLyrics === "string" && lr.plainLyrics.trim()) return reply({ plainLyrics: lr.plainLyrics, source: "LRCLIB" });
    }
  } catch (_) {}
  return reply({ error: "No lyrics found" }, 404, 60);
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (url.pathname === "/health") return reply({ ok: true, service: "Qorvex Lyrics", version: VERSION });
    if (url.pathname === "/manifest.json") return reply({ id: "qorvex-lyrics", name: "Qorvex Lyrics", version: VERSION, description: "Multi-source lyrics lookup with fine-grained timing when available", endpoints: { lyrics: "/lyrics" } });
    if (url.pathname === "/lyrics" && request.method === "GET") return lookup(request.url);
    return reply({ error: "Not found" }, 404, 0);
  },
};
