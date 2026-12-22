# Qorvex Lyrics

Cloudflare Worker backend for a Mochy lyrics-provider integration.

## Endpoints

- `GET /health` — service status.
- `GET /manifest.json` — service metadata (not, by itself, proof of Mochy's install-manifest schema).
- `GET /lyrics?title=...&artist=...&album=...&duration=...` — lookup.

## Development

```sh
npm install
npm run dev
```

## Deploy

```sh
npm run deploy
```

Or connect this GitHub repository to Cloudflare Workers Builds. The repository root contains `wrangler.jsonc`; set the deploy command to `npx wrangler deploy` and leave the build command empty. Cloudflare's Worker name must match `qorvex-lyrics`.

## Current source order

1. Better Lyrics TTML, when timed spans are returned.
2. Kugou route exposed by Better Lyrics, as line-synced fallback.
3. LRCLIB synced lyrics, then plain lyrics.

Fine-grained TTML timestamps may represent syllables rather than complete words. This version does not claim word-level timing for every track. Source availability and API behavior can change; test real tracks before treating this as production-ready.

## Important Mochy integration note

This repository is the backend Worker project. The exact Mochy module-install manifest and response contract must be validated against Mochy's current provider documentation before publishing the final installable provider package. Do not assume `/manifest.json` alone makes this repository directly installable in Mochy.
