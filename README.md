# Qorvex Lyrics 0.2.2

Cloudflare Worker backend and Mochy lyrics provider.

## Mochy integration contract

- `GET /manifest.json` returns a module manifest with `resources: ["lyrics"]`.
- `GET /lyrics?title=&artist=&album=&duration=&isrc=` returns `syncedLyrics` or `plainLyrics`.
- Unknown tracks return HTTP 404 with `{}`.
- Word timestamps are used only when an upstream source supplies them. The provider does not invent timing for plain lyrics.

## Sources

1. Better Lyrics QQ/QRC (word timing when supplied).
2. Better Lyrics TTML (fine-grained timing when supplied).
3. LRCLIB (line-synced or plain lyrics).
4. Better Lyrics Kugou (line-synced fallback).
5. lyrics.ovh (plain-text fallback).

Availability and catalog coverage depend on upstream services. No provider can guarantee lyrics for every recording.

## Deploy to Cloudflare Workers

For Cloudflare Workers Builds connected to this repository:

- Branch: `main`
- Root directory: `/`
- Build command: leave empty
- Deploy command: `npx wrangler deploy`
- Worker name: `qorvex-lyrics`

The Worker entry point is `src/index.js`.

## Test locally

```sh
npm install
npm test
npm run dev
```

## Endpoints

- `/health`
- `/manifest.json`
- `/lyrics?title=Espresso&artist=Sabrina%20Carpenter`
