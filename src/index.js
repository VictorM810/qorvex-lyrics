const VERSION = "0.2.0";
const BETTER = "https://api.betterlyrics.org";
const LRCLIB = "https://lrclib.net";
const LYRICS_OVH = "https://api.lyrics.ovh";

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "access-control-allow-headers": "Content-Type",
  "content-type": "application/json; charset=utf-8",
};

function reply(data, status = 200, cache = 120) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      "cache-control": status === 200 ? `public, max-age=${cache}` : "no-store",
    },
  });
}

function decodeEntities(value) {
  return String(value || "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function cleanText(value) {
  return decodeEntities(String(value || "").replace(/<[^>]*>/g, ""))
    .replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

function parseSeconds(value) {
  if (value == null || value === "") return null;
  const s = String(value).trim();
  let m = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{2}(?:\.\d+)?)$/);
  if (m) return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  m = s.match(/^([\d.]+)(ms|s)$/i);
  if (m) return Number(m[1]) / (m[2].toLowerCase() === "ms" ? 1000 : 1);
  return null;
}

function formatTime(seconds) {
  const n = Math.max(0, Number(seconds) || 0);
  const minutes = Math.floor(n / 60);
  const raw = (n - minutes * 60).toFixed(3);
  const [whole, decimals] = raw.split(".");
  const fraction = decimals.replace(/0+$/, "");
  return `${String(minutes).padStart(2, "0")}:${whole.padStart(2, "0")}${fraction ? `.${fraction}` : ""}`;
}

function stamp(seconds) { return `[${formatTime(seconds)}]`; }
function inlineStamp(seconds) { return `<${formatTime(seconds)}>`; }

function getAttr(tag, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = String(tag).match(new RegExp(`\\b${escaped}\\s*=\\s*(["'])(.*?)\\1`, "i"));
  return match?.[2] ?? null;
}

function parseTtml(ttml) {
  if (typeof ttml !== "string" || !ttml) return null;
  const paragraphs = ttml.match(/<p\b[\s\S]*?<\/p>/gi) || [];
  const output = [];

  for (const paragraph of paragraphs) {
    const pTag = paragraph.match(/<p\b[^>]*>/i)?.[0] || "";
    const pStart = parseSeconds(getAttr(pTag, "begin"));
    const spans = paragraph.match(/<span\b[\s\S]*?<\/span>/gi) || [];
    const pieces = [];

    for (const span of spans) {
      const tag = span.match(/<span\b[^>]*>/i)?.[0] || "";
      const start = parseSeconds(getAttr(tag, "begin"));
      const inner = span.replace(/^<span\b[^>]*>/i, "").replace(/<\/span>$/i, "");
      const text = decodeEntities(inner.replace(/<[^>]*>/g, ""));
      if (start !== null && text.trim()) pieces.push({ start, text });
    }

    if (pieces.length) {
      const lineStart = pStart ?? pieces[0].start;
      output.push(stamp(lineStart) + pieces.map(piece => inlineStamp(piece.start) + piece.text).join(""));
    } else {
      const text = cleanText(paragraph);
      if (text && pStart !== null) output.push(stamp(pStart) + text);
    }
  }
  return output.length ? output.join("\n") : null;
}

function parseLrc(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const rows = [];
  for (const raw of value.replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    const matches = [...line.matchAll(/\[(\d{1,3}):(\d{2}(?:\.\d{1,3})?)\]/g)];
    if (!matches.length) continue;
    const text = line.slice(matches[matches.length - 1].index + matches[matches.length - 1][0].length).trim();
    if (!text || /^\w+:.+$/.test(text)) continue;
    for (const match of matches) {
      const time = Number(match[1]) * 60 + Number(match[2]);
      rows.push({ time, text });
    }
  }
  rows.sort((a, b) => a.time - b.time);
  return rows.length ? rows.map(row => stamp(row.time) + row.text).join("\n") : null;
}

function parseQrc(xml) {
  if (typeof xml !== "string" || !xml.trim()) return null;

  // QRC is stored in the LyricContent XML attribute. Decode only after extracting it.
  const attribute = xml.match(/\bLyricContent="([\s\S]*?)"\s*\/?>/i);
  let body = attribute ? attribute[1] : xml;
  body = decodeEntities(body).replace(/\r/g, "");
  const rows = [];

  for (const raw of body.split("\n")) {
    const line = raw.trim();
    const header = line.match(/^\[(\d+),(\d+)\]/);
    if (!header) continue;

    const rest = line.slice(header[0].length);
    const tokens = [...rest.matchAll(/\((\d+),(\d+)\)/g)];
    if (!tokens.length) continue;

    const parts = [];
    let cursor = 0;
    for (const token of tokens) {
      const text = rest.slice(cursor, token.index);
      const start = Number(token[1]) / 1000;
      if (text) parts.push({ text, start });
      cursor = token.index + token[0].length;
    }
    const trailing = rest.slice(cursor);
    if (trailing && parts.length) parts[parts.length - 1].text += trailing;
    const fullText = parts.map(part => part.text).join("").trim();

    // QQ often prepends title and credits as timed lines; omit these.
    if (!fullText || /^(lyrics by|composed by|arranged by|producer|作词|作曲|编曲|制作人)\s*[:：]/i.test(fullText)) continue;
    if (/^(lyrics by|composed by|arranged by|producer)\b/i.test(fullText)) continue;

    const start = Number(header[1]) / 1000;
    rows.push(stamp(start) + parts.map(part => inlineStamp(part.start) + part.text).join(""));
  }
  return rows.length ? rows.join("\n") : null;
}

function unquoteYaml(value) {
  const s = String(value || "").trim();
  if (s.startsWith('"') && s.endsWith('"')) {
    try { return JSON.parse(s); } catch (_) { return s.slice(1, -1); }
  }
  if (s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
  return s.replace(/\s+#.*$/, "").trim();
}

function parseLyricsfileYaml(yaml) {
  if (typeof yaml !== "string" || !yaml.includes("lines:")) return null;
  const lines = yaml.replace(/\r/g, "").split("\n");
  const parsed = [];
  let current = null;
  let inWords = false;
  let currentWord = null;

  for (const line of lines) {
    let m;
    if ((m = line.match(/^  -\s+text:\s*(.*)$/))) {
      if (current) parsed.push(current);
      current = { text: unquoteYaml(m[1]), start: null, words: [] };
      inWords = false;
      currentWord = null;
      continue;
    }
    if (!current) continue;
    if (/^    words:\s*$/.test(line)) {
      inWords = true;
      currentWord = null;
      continue;
    }
    if (inWords && (m = line.match(/^      -\s+text:\s*(.*)$/))) {
      currentWord = { text: unquoteYaml(m[1]), start: null };
      current.words.push(currentWord);
      continue;
    }
    if (inWords && currentWord && (m = line.match(/^        start_ms:\s*(\d+)/))) {
      currentWord.start = Number(m[1]) / 1000;
      continue;
    }
    if (!inWords && (m = line.match(/^    start_ms:\s*(\d+)/))) {
      current.start = Number(m[1]) / 1000;
    }
  }
  if (current) parsed.push(current);

  const output = [];
  for (const line of parsed) {
    const timedWords = line.words.filter(word => word.start !== null && word.text);
    if (timedWords.length) {
      const start = line.start ?? timedWords[0].start;
      output.push(stamp(start) + timedWords.map(word => inlineStamp(word.start) + word.text).join(""));
    } else if (line.start !== null && line.text) {
      output.push(stamp(line.start) + line.text);
    }
  }
  return output.length ? output.join("\n") : null;
}

function normalize(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/\b(feat|ft)\.?\b.*$/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

function similarity(a, b) {
  const aa = normalize(a), bb = normalize(b);
  if (!aa || !bb) return 0;
  if (aa === bb) return 1;
  if (aa.includes(bb) || bb.includes(aa)) return 0.88;
  const A = new Set(aa.split(" ")), B = new Set(bb.split(" "));
  const intersection = [...A].filter(word => B.has(word)).length;
  return intersection / Math.max(A.size, B.size, 1);
}

function matchScore(record, title, artist, duration) {
  const titleScore = similarity(record.trackName || record.name || "", title);
  const artistScore = similarity(record.artistName || "", artist.split(",")[0]);
  let score = titleScore * 0.62 + artistScore * 0.38;
  if (duration > 0 && Number(record.duration) > 0) {
    const delta = Math.abs(Number(record.duration) - duration);
    score += delta <= 2 ? 0.12 : delta <= 6 ? 0.07 : delta <= 15 ? 0.02 : -0.18;
  }
  return Math.max(0, Math.min(1, score));
}

async function fetchJson(url, timeout = 6500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, {
      headers: {
        accept: "application/json",
        "user-agent": `Qorvex-Lyrics/${VERSION} (https://github.com/VictorM810/qorvex-lyrics)`,
        "x-user-agent": `Qorvex-Lyrics/${VERSION}`,
      },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return await response.json();
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function makeUrl(base, path, params) {
  const url = new URL(path, base);
  for (const [key, value] of Object.entries(params)) {
    if (value !== "" && value != null) url.searchParams.set(key, String(value));
  }
  return url.toString();
}

function result(syncedLyrics, source, level, score = 0.7, plainLyrics = null) {
  if (syncedLyrics) return { syncedLyrics, source, level, score };
  if (plainLyrics) return { plainLyrics, source, level: "plain", score };
  return null;
}

async function getBetterLyrics(path, params, timeout = 6000) {
  const data = await fetchJson(makeUrl(BETTER, path, params), timeout);
  if (!data) return null;
  if (path.includes("/qq/")) {
    const qrc = parseQrc(data.lyrics || "");
    return result(qrc, "Better Lyrics · QQ", "word", 0.94);
  }
  if (path.includes("/kugou/")) {
    const lrc = parseLrc(data.lyrics || data.syncedLyrics || "");
    return result(lrc, "Better Lyrics · Kugou", "line", 0.72);
  }
  const ttml = parseTtml(data.ttml || data.lyrics || "");
  return result(ttml, "Better Lyrics · TTML", "syllable", Number(data.score) || 0.88);
}

async function getLrclib(title, artist, album, duration, timeout = 6000) {
  const url = makeUrl(LRCLIB, "/api/get", {
    track_name: title, artist_name: artist, album_name: album, duration: duration || "",
  });
  const record = await fetchJson(url, timeout);
  if (!record || record.instrumental) return null;
  const score = matchScore(record, title, artist, duration);
  if (score < 0.58) return null;

  const wordTimed = parseLyricsfileYaml(record.lyricsfile || "");
  if (wordTimed) return result(wordTimed, "LRCLIB · Lyricsfile", "word", score + 0.08, record.plainLyrics);
  const lrc = parseLrc(record.syncedLyrics || "");
  if (lrc) return result(lrc, "LRCLIB", "line", score, record.plainLyrics);
  if (record.plainLyrics) return result(null, "LRCLIB", "plain", score, record.plainLyrics);
  return null;
}

async function searchLrclib(title, artist, duration, timeout = 6500) {
  const data = await fetchJson(makeUrl(LRCLIB, "/api/search", {
    track_name: title, artist_name: artist,
  }), timeout);
  if (!Array.isArray(data)) return null;

  const candidates = data
    .filter(item => !item.instrumental)
    .map(item => ({ item, score: matchScore(item, title, artist, duration) }))
    .filter(entry => entry.score >= 0.62)
    .sort((a, b) => b.score - a.score);

  for (const candidate of candidates.slice(0, 3)) {
    const record = await fetchJson(`${LRCLIB}/api/get/${encodeURIComponent(candidate.item.id)}`, timeout);
    if (!record || record.instrumental) continue;
    const wordTimed = parseLyricsfileYaml(record.lyricsfile || "");
    if (wordTimed) return result(wordTimed, "LRCLIB · Lyricsfile", "word", candidate.score + 0.08, record.plainLyrics);
    const lrc = parseLrc(record.syncedLyrics || "");
    if (lrc) return result(lrc, "LRCLIB", "line", candidate.score, record.plainLyrics);
    if (record.plainLyrics) return result(null, "LRCLIB", "plain", candidate.score, record.plainLyrics);
  }
  return null;
}

async function getLyricsOvh(title, artist, timeout = 6000) {
  const url = `${LYRICS_OVH}/v1/${encodeURIComponent(artist.split(",")[0].trim())}/${encodeURIComponent(title)}`;
  const data = await fetchJson(url, timeout);
  const lyrics = typeof data?.lyrics === "string" ? data.lyrics.trim() : "";
  return lyrics ? result(null, "lyrics.ovh", "plain", 0.45, lyrics) : null;
}

const LEVEL = { word: 4, syllable: 3, line: 2, plain: 1 };

function chooseBest(candidates) {
  return candidates.filter(Boolean).sort((a, b) =>
    (LEVEL[b.level] - LEVEL[a.level]) ||
    (b.score - a.score) ||
    (b.syncedLyrics?.length || b.plainLyrics?.length || 0) - (a.syncedLyrics?.length || a.plainLyrics?.length || 0)
  )[0] || null;
}

async function lookup(url) {
  const params = new URL(url).searchParams;
  const title = (params.get("title") || "").trim();
  const artist = (params.get("artist") || "").trim();
  const album = (params.get("album") || "").trim();
  const duration = Math.max(0, Math.round(Number(params.get("duration") || 0)));
  if (!title || !artist) return reply({ error: "title and artist are required" }, 400, 0);

  const query = { s: title, a: artist, al: album, d: duration || "" };

  // Fast stage: parallel requests. Mochy has a 20-second provider timeout;
  // keep our own stages bounded so built-in sources can still compete.
  const fast = await Promise.all([
    getBetterLyrics("/qq/getLyrics", query, 6500),
    getBetterLyrics("/getLyrics", query, 6500),
    getLrclib(title, artist, album, duration, 6500),
  ]);

  const fastBest = chooseBest(fast);
  if (fastBest && (LEVEL[fastBest.level] >= 3 || fastBest.score >= 0.82)) {
    return reply({ ...(fastBest.syncedLyrics ? { syncedLyrics: fastBest.syncedLyrics } : { plainLyrics: fastBest.plainLyrics }) }, 180);
  }

  // Deep fallback: broader line-synced and plain-text catalogs.
  const deep = await Promise.all([
    getBetterLyrics("/kugou/getLyrics", query, 5500),
    searchLrclib(title, artist, duration, 5500),
    getLyricsOvh(title, artist, 5500),
  ]);
  const best = chooseBest([...fast, ...deep]);
  if (!best) return reply({ error: "No lyrics found" }, 404, 0);

  return reply({
    ...(best.syncedLyrics ? { syncedLyrics: best.syncedLyrics } : { plainLyrics: best.plainLyrics }),
  }, 180);
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (url.pathname === "/health") return reply({ ok: true, service: "Qorvex Lyrics", version: VERSION }, 200, 60);
    if (url.pathname === "/manifest.json") {
      return reply({
        id: "qorvex-lyrics",
        name: "Qorvex Lyrics",
        version: VERSION,
        description: "Multi-source lyrics with word, syllable and line timing",
        author: "VictorM810",
        resources: ["lyrics"],
      }, 200, 300);
    }
    if (url.pathname === "/lyrics" && request.method === "GET") return lookup(request.url);
    return reply({ error: "Not found" }, 404, 0);
  },
};

export {
  parseQrc,
  parseTtml,
  parseLrc,
  parseLyricsfileYaml,
  chooseBest,
};
