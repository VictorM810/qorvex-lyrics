# Qorvex Lyrics 0.4.3

Cloudflare Worker lyrics provider for Mochy. This ZIP is a separate local build; it does not modify the GitHub repository.

## Providers
1. Better Lyrics QQ/QRC — word timing when provided.
2. Better Lyrics TTML — fine-grained timing and speaker/background markers when provided.
3. Better Lyrics Kugou — synchronized fallback.
4. LRCLIB — synchronized LRC or plain lyrics.
5. NetEase — YRC word timing when available, otherwise LRC. Unofficial endpoint.
6. BiniLyrics — TTML retrieved through ISRC or metadata search.
7. LyricsPlus — multi-source API with word/line synchronized results and mirror fallback.
8. lyrics.ovh — plain-text fallback.

Musixmatch is not included. Plain lyrics are never assigned invented timestamps.

## Improvements in 0.4.3
- Bounded provider concurrency and wider title/artist variant searches.
- Adds BiniLyrics and LyricsPlus, including mirror fallback for LyricsPlus.
- Adds NetEase YRC parsing when word-timed lyrics are exposed.
- Adds LyricsPlus word/syllable timing conversion and BiniLyrics TTML parsing.
- Prefers syllable/word timing when the recording match is comparably reliable; duration-confirmed editions can still outrank an uncertain version.
- Better Lyrics retries without album and then without duration when strict cache keys miss.
- Better title and featured-artist variants.
- Candidate scoring checks title, artist, duration and ISRC when supplied; weak matches are rejected.
- Five-minute in-memory cache with a bounded number of entries.
- Provider diagnostics at `GET /diagnostics`.
- Request timeouts and graceful handling of unavailable upstream sources.
- Retains QRC first-word parsing and TTML speaker/background markers.

## Endpoints
- `GET /health`
- `GET /manifest.json`
- `GET /lyrics?title=...&artist=...&album=...&duration=...&isrc=...`
- `GET /diagnostics`

## Install and test
```sh
npm install
npm test
npm run dev
```

## Cloudflare Workers
Entry point: `src/index.js`. Use the project root as the working directory. Deploy command: `npx wrangler deploy`.

## Notes
NetEase uses an unofficial web endpoint and may stop responding or change behavior. Provider diagnostics show aggregate request outcomes, not guaranteed catalog coverage. Duo/speaker markers are preserved when supplied by TTML; their exact visual rendering depends on Mochy's parser and has not been verified in every version.


## Sincronización y versiones (0.4.3)

- Compara la duración informada por Mochy con la duración de candidatos cuando el proveedor la entrega.
- Penaliza candidatos con diferencias grandes de duración para reducir confusiones entre versiones.
- `/diagnostics` muestra la última selección, el proveedor, la diferencia de duración, el nivel de coincidencia y posibles avisos.
- No aplica desplazamientos automáticos: una diferencia de duración no indica si el contenido extra está al principio, al final o en medio.
- Si el proveedor no informa la duración, la edición exacta queda sin verificar.

La validación por título, artista, ISRC y duración no equivale a una huella acústica. Qorvex no escucha ni analiza el audio reproducido; depende de los metadatos que Mochy envía y de la información que exponen los proveedores.


## Limitaciones conocidas (0.4.3)

- Los proveedores externos pueden cambiar, limitar o retirar sus endpoints.
- BiniLyrics y LyricsPlus se han integrado según sus formatos publicados, pero su disponibilidad en vivo y la cobertura de cada canción deben comprobarse desde Cloudflare/Mochy.
- Mochy debe admitir los marcadores de tiempo por palabra/sílaba para mostrarlos con ese nivel de detalle.
- Unison no se activa todavía porque exige mostrar atribución del repositorio y del colaborador; la respuesta actual que Mochy consume no tiene un campo de atribución visible.
