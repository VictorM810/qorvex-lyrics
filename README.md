# Qorvex Lyrics 0.2.0

A Cloudflare Worker lyrics provider built for Mochy.

## Mochy compatibility

The Worker exposes the exact web lyrics-provider contract:

- `GET /manifest.json` returns `resources: ["lyrics"]`.
- `GET /lyrics?title=&artist=&album=&duration=&isrc=` returns `syncedLyrics` or `plainLyrics`.
- Unknown tracks return HTTP 404.

Add this base URL in Mochy 10.4.0:

`https://qorvex-lyrics.victormanuelmartinezsendra0.workers.dev`

## Sources and selection

Fast stage (parallel):
1. Better Lyrics QQ / QRC (word timing)
2. Better Lyrics TTML (syllable timing)
3. LRCLIB (Lyricsfile word timing, then LRC/plain)

Deep fallback (parallel if fast results are not sufficiently strong):
1. Better Lyrics Kugou (line timing)
2. LRCLIB search and candidate verification
3. lyrics.ovh (plain text)

Mochy understands inline word timestamps in angle brackets, line timestamps in square brackets, and plain lyrics. Its own provider selector ranks word-synced above line-synced above plain. Qorvex returns the strongest timing format it can find.

## Deploy

Cloudflare Workers Builds:
- Repository root: `/`
- Build command: leave empty
- Deploy command: `npx wrangler deploy`

Or locally:
```sh
npm install
npm run deploy
```

## Test

```sh
npm test
```

## Notes

- Better Lyrics' QQ endpoint is word-timed and does not require an API key according to its current docs. TTML can require a key for uncached misses; cached results remain available. Kugou is line-synced.
- LRCLIB is a community database. Its API asks clients to identify themselves and apply reasonable rate limits.
- `lyrics.ovh` is only a plain-text fallback.
- Coverage depends on upstream catalogs, availability, rate limits and the exact recording. No provider can guarantee lyrics for every song.
- Word-level timestamps are returned only when an upstream source actually supplies them. Qorvex never fabricates word timings from plain text.
