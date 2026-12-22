# Qorvex Lyrics 0.2.1

Cloudflare Worker lyrics provider for Mochy 10.4+.

## Mochy contract
- `GET /manifest.json` declares `resources: ["lyrics"]`.
- `GET /lyrics?title=&artist=&album=&duration=&isrc=` returns `syncedLyrics` or `plainLyrics`.
- Missing tracks return HTTP 404 with `{}`.
- Word timestamps are passed through only when an upstream source provides them; plain text is never given invented timing.

## Sources
- Better Lyrics QQ/QRC (word timing where supplied)
- Better Lyrics TTML (fine-grained timing where supplied)
- LRCLIB (line-synced or plain lyrics)
- Better Lyrics Kugou (line-synced fallback)
- lyrics.ovh (plain-text fallback)

Upstream availability and catalog coverage can change. No service can guarantee lyrics for every recording.

## Deploy
Cloudflare Workers Builds:
- Root directory: `/`
- Build command: leave empty
- Deploy command: `npx wrangler deploy`

The Worker name must remain `qorvex-lyrics` to match `wrangler.jsonc`.

## Test locally
`npm install && npm test`

## Endpoints
- `/health`
- `/manifest.json`
- `/lyrics?title=Espresso&artist=Sabrina%20Carpenter`
