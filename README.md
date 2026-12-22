# Qorvex Lyrics 0.3.0

Cloudflare Worker lyrics provider for Mochy. This package is a standalone working copy; it does not change the GitHub repository.

## Endpoints
- `GET /health`
- `GET /manifest.json`
- `GET /lyrics?title=...&artist=...&album=...&duration=...&isrc=...`

## Sources and timing
1. Better Lyrics QQ/QRC: word-level timing when the source provides it.
2. Better Lyrics TTML: fine-grained timing, speaker-agent and background-vocal markers when present.
3. LRCLIB: synchronized LRC or plain lyrics.
4. Better Lyrics Kugou: line-synchronized fallback.
5. lyrics.ovh: plain-text fallback.

Plain lyrics are never assigned invented timestamps. QRC parsing handles the word-before-timestamp layout so the first word is not lost. The TTML parser retains speaker and background metadata. Title variants are tried to improve coverage, but no source can guarantee every track; catalog coverage for songs such as “Carne” depends on upstream availability.

## Install and test
```sh
npm install
npm test
npm run dev
```

## Deploy
For Cloudflare Workers Builds: branch `main`, root `/`, build command empty, deploy command `npx wrangler deploy`. The entry point is `src/index.js`.
