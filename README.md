# Qorvex Lyrics 0.4.4

Cloudflare Worker lyrics provider for Mochy. This ZIP is a local build only: it does not modify GitHub and is not deployed to Cloudflare.

## Proveedores consultados

Qorvex reúne candidatos de varias fuentes y los compara antes de responder:

1. Better Lyrics TTML, QQ/QRC y Kugou.
2. BiniLyrics (TTML; consulta por título/artista y admite ISRC cuando está disponible).
3. LyricsPlus (respuestas agregadas y espejos alternativos).
4. Unison (TTML, LRC mejorado o texto simple, según lo que entregue).
5. AMLL (TTML).
6. NetEase (YRC cuando está disponible; LRC como alternativa).
7. LRCLIB (Lyricsfile con tiempos por palabra, LRC o texto simple).
8. lyrics.ovh (texto simple de respaldo).

Musixmatch no está integrado como conexión directa. Algunas fuentes agregadoras pueden usar catálogos de terceros, sujetos a disponibilidad y condiciones de cada servicio.

## Selección de la mejor candidata

- Las consultas se ejecutan concurrentemente, con un límite de 18 tareas simultáneas.
- Se reúnen y comparan los resultados disponibles; no se detiene la búsqueda en la primera letra.
- Para canciones con varios artistas, se prefiere una letra con marcadores de dos o más voces cuando la coincidencia del tema sigue siendo cercana.
- Después se prioriza sincronización por sílaba, palabra, línea y, por último, texto simple.
- Una candidata con coincidencia claramente peor no gana solo por tener más detalle de sincronización.
- Se descartan cronologías concentradas alrededor de 0:00 o fuera de la duración razonable de la canción.
- Los tiempos de palabra/sílaba solo se anuncian cuando el contenido realmente contiene marcas internas; no se confía únicamente en el nombre del proveedor/formato.

## Desfase

Se compara la duración de la reproducción con la duración de los candidatos cuando los proveedores la ofrecen. No se aplica un desplazamiento automático: la diferencia total no permite saber si el silencio o la edición extra está al principio, al final o repartida por la grabación. Qorvex no recibe ni analiza el audio; depende de los metadatos de Mochy y de los datos de las fuentes.

## Endpoints

- `GET /health`
- `GET /manifest.json`
- `GET /lyrics?title=...&artist=...&album=...&duration=...&isrc=...`
- `GET /diagnostics`

## Pruebas y desarrollo

```sh
npm install
npm test
npm run dev
```

## Notas

- Los endpoints externos pueden cambiar, limitar solicitudes o dejar de funcionar.
- El resultado de cada proveedor depende de su catálogo: no se garantiza que cada canción de la lista de pruebas tenga letra disponible.
- Los marcadores de dúo se conservan cuando la fuente los proporciona; que Mochy los represente visualmente depende de su propio parser.
- Las pruebas locales no demuestran disponibilidad en vivo de proveedores ni compatibilidad final con Mochy.
