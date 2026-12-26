# 04 · Datos y persistencia

TransMi LIVE guarda datos en tres sitios (no hay cuentas de usuario):
- **Postgres de Supabase**, solo para la función `viajes` (`supabase/migrations/`): `viajes_activos` (avisos con la app cerrada; función apagada), `posiciones_compartidas` (la app no envía) y `trasbordos_observados` (90 días). Sin permisos públicos. La función `tm` no usa la base.
- **Ramas de datos de GitHub**: solo la última versión de cada cosa.
- **Historial de buses** (desde 2026-12-26): borradores de versión de GitHub `historia-AAAA-MM`, ver abajo.

## Historial de buses (`tools/historia.ts`, workflow `historia.yml`)
Borrador (privado: solo lo ve quien puede escribir en el repo) por mes. El «día» va de 3 a. m. a 3 a. m. de Bogotá.
| Archivo | Qué trae | Se conserva |
| --- | --- | --- |
| `pasos-DIA.jsonl.gz` | 1.ª línea: `{day, from, to, quality, shapes:{clave:[paradas]}, alerts}`. Luego una línea por viaje: `{b: bus, k: "ruta\|sentido\|trazado", v: viaje, t, p:[…]}`; `p` va de a 6: parada (lugar en `shapes[k]`), s hasta la llegada, s en la zona, `gap`, `still`, retraso oficial (`decodeTrip`) | siempre |
| `resumen-DIA.json.gz` | por recorrido y hora: cada cuánto pasa (mediana, p90), pegados, huecos, retraso (p10/50/90), segundos reales y programados; y `quality` | siempre |
| `avisos-DIA.json.gz` | avisos de TransMilenio con primera y última vez vistos | siempre |
| `red-DIA-huella`, `horario-DIA-huella` | rutas y horarios, solo cuando cambian | siempre |
| `puntos-DIA.jsonl.gz` | por dónde iba cada bus (segundos y metros sobre su recorrido) | 30 días |
| `p-…`, `t-…`, `turno.json.gz` | parciales de cada 30 min y relevo entre corridas; se borran al cerrar el día | horas |
**Las horas son calculadas con el GPS, no oficiales**: `gap` es el error máximo y `still` lo que de verdad se vio detenido en ±30 m de la parada. Un paso con `gap` grande no sirve para medir esperas.

## Fuentes de verdad
| Dato | Formato | Origen | Dónde se publica | Quién lo lee |
| --- | --- | --- | --- | --- |
| Posiciones de buses | GTFS-realtime `positions.pb` | TransMilenio | Proxy `tm` y rama `live-data` | `decodePositions` → `VehicleReport` |
| Retrasos por viaje | `tripupdates.pb` | TransMilenio | ídem | `decodeTripUpdates` → `TripUpdate` (~5 % en nov. 2026; 98 % fresco el 2026-12-26 a las 4 a. m., falta confirmarlo de día) |
| Avisos de servicio | `alerts.pb` | TransMilenio | ídem | `decodeAlerts` → `ServiceAlert` |
| Huellas del lote | `meta.json` `{pos,tu,al,at}` | `scripts/live_loop.sh` | rama `live-data` | `ProxyLiveFeed` |
| Red (rutas, paradas, trazados) | `gtfs-lite.zip` (routes, trips, stops, shapes, stop_times del viaje representativo de cada ruta y sentido) | `scripts/slim_gtfs.py` sobre `GTFS.zip` de TransMilenio (~116 MB) | rama `live-data` (workflow `GTFS diario`, 04:30 Bogotá) | `parseGtfsLite` + `buildNetwork` (+ `applyStopPatches`) |
| Red ya procesada para la app | `network.json.gz` (`{v:1, routes, stops, headsigns, shapes}`, ~2 MB) | `tools/network-dto.ts` sobre `gtfs-lite.zip` | rama `live-data` (workflow `GTFS diario`) | app (`composition-root.ts`; si falta, usa `gtfs-lite.zip`) |
| Horarios (primer/último viaje, salidas por parada) | `schedule.json.gz`, `service-ends.json.gz`, `departures.json.gz` | `scripts/build_schedule.py` | rama `schedule-data` | `ServiceEnds`, `Departures` |
| Semáforos de Bogotá | `semaforos.json` `{v, at, rows:[[lon,lat,dirección,localidad,tipo]]}` | Secretaría de Movilidad (datos abiertos, CC BY 4.0) vía `tools/semaforos.ts` | despliegue de la web (`transmilive.com/semaforos.json`) | web y app |
| Mapa base y calles | teselas vectoriales / JSON OSM | OpenFreeMap (app) · `apps/web/src/data/*.json` (web: estaciones, localidades, roads, streets, troncales) | — | MapLibre |
| Buses de ejemplo (demostración) | 8 × `positions-N.pb` (lotes reales del 2026-11-09 por la noche, ~80 s entre ellos) | recogidos de la rama `live-data` | carpeta `demo/` en `main` | `apps/mobile/src/demo.ts` |
| Llegadas por parada para el widget | 64 × `a/N.json` `{at, stops:{id:[{r,h,t,c}]}}` (N = `widgetShard(id)`) | workflow `Llegadas para el widget` (`tools/widget-arrivals.ts`, cada ~50 s) | rama `widget-data` | el widget de iOS (`Widget.swift`) |
| Estadísticas de calidad | JSON de tiempos por tramo y comportamiento en semáforos | workflows `hop-stats` y `signal-stats` | ramas `hop-stats` y `signal-stats` | `tools/hopstats.ts`, `tools/signalstats.ts` |

Las ramas de datos (`live-data`, `widget-data`, `schedule-data`, `hop-stats`, `signal-stats`) son **huérfanas y se reescriben con `--force`**: tienen un solo commit. Con `git fetch` hay que usar `+rama:refs/remotes/origin/rama` o falla en silencio.

- **Trasbordos observados** (2026-12-21, apagado): tabla `trasbordos_observados` en Supabase (bajada, subida, segundos, lado, día); se publica agregada en `compartidos/aprendizaje.json` y entra a la red como `transfers` (`NetworkDto`) → `TransitNetwork.learnedTransfers` (clave `"a>b"`).

## Particularidades del GTFS que hay que recordar
- Un solo recorrido por ruta y sentido en el GTFS publicado; `direction_id` suele venir vacío.
- La **letra** del nombre de una parada de troncal es el vagón (A=1, B=2…); los números (`- 2 ó 5`, `- 4 ó 6`…) distinguen sentidos.
- **168 registros de `stops.txt` no tienen ninguna ruta**; 156 son el registro «de la estación» (sin código, en medio de cada estación o portal). No son paradas: no se dibujan ni se ofrecen como cercanas (`state.isServed`).
- Hay paradas sin ruta (p. ej. la estación nueva «Calle 53 - Universidad Manuela Beltrán», id sin código): `station-geometry`/`queries.ts` las usan como **nombre alterno** de la estación pegada (<80 m) cuyo nombre empiece igual.
- El `tripId` del feed termina en un código de ruta que a menudo **no existe** en el GTFS (el GTFS va por detrás del feed). Ver `02-architecture.md`.
- `feed_version` = 1, válido todo 2026 (¿no se actualiza durante el año? **(?)**).

## Persistencia local (en el aparato; nada sale de él)
| Clave | Dónde | Qué guarda |
| --- | --- | --- |
| `tm.favorites.v1` | web (localStorage) | paradas y rutas favoritas |
| `tm.places.v1` | web | casa y trabajo |
| `tm.recents.v1` | web | destinos recientes |
| `tm.saved.v1` | app (AsyncStorage, zustand persist) | paradas y rutas favoritas, apodos (`nicknames`), casa y trabajo |
| `tm.layers.v1` | app | capas del mapa (semáforos, estaciones, tráfico) |
| `tm.appearance.v1` | app | apariencia elegida: automático, claro u oscuro |
| `tm.onboarded.v1` | app | ya vio la bienvenida |
| `tm.cache.v1` + archivos `tm-gtfs-lite.zip`, `tm-service-ends.json.gz`, `tm-departures.json.gz` (carpeta de documentos) | app | copia de rutas y horarios para abrir rápido y sin conexión; `tm.cache.v1` guarda cuándo se bajó cada uno |
| `tm.trip.v1` | app | viaje de «Cómo llegar» que se está siguiendo (sin trazados), paso actual y atraso medido; se descarta si ya debió terminar hace 30 min |
| `tm-data-v1` | web (Cache Storage) | última respuesta buena de cada fuente (modo sin conexión) |
| App Group `group.com.transmilive.app`, clave `snapshot` | app → widget (UserDefaults compartido) | JSON `{at, demo, stops:[{id,name,arrivals:[{r,h,t,c}],sched:[{r,h,t,c}]}]}` (`sched` = pasadas programadas de respaldo) con lo que viene a hasta 3 paradas favoritas; solo con `WIDGET=1` |

- Web, almacenamiento local: `tm.iosapp.v1` = ya se mostró (o se cerró) el anuncio de la app de iPhone.

- `mensajes.json` (raíz, rama `main`): mensajes temporales del dueño. Lo edita el dueño a mano en GitHub; lo leen web y app por `raw.githubusercontent.com` (unos 5 min de caché).

- `tools/data/semaforos-manuales.json` (2026-11-18): semáforos que el dueño vio en la calle y que no tiene ninguna fuente; posición, tipo (carros/TM) y rumbo. Se publican en `semaforos.json` con la web.

- **Correcciones de sitio de plataformas** (2026-11-30; hoy solo Portal Suba T1–T4): `STOP_POSITIONS` en `packages/infrastructure/src/gtfs/patches.ts` (parada, punto nuevo y dónde la tenía el GTFS). Se aplican al armar la red (workflow «GTFS diario» y cada apertura); `TransitNetwork.movedStops` guarda el punto viejo para corregir a los buses que esperan.

- (2026-12-18) La red publicada (`network.json.gz`, `network2.json.gz`) trae también `notices`: los avisos de cierres y aperturas temporales (`TEMP_NOTICES` sin vencer). La app y la web los prefieren a los que traen compilados.
