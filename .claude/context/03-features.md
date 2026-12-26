# 03 · Funciones y pantallas

## Web (`apps/web`)
Una sola página con mapa a pantalla completa y una hoja deslizable (`ui/Sheet.tsx`) que cambia de vista; todo se enlaza por `#/…` (`src/deeplink.ts`).
| Vista / función | Archivos | Notas |
| --- | --- | --- |
| Mapa de buses en vivo | `map/MapController.ts`, `BusRenderer.ts`, `BusCanvas.ts`, `busTop.ts` | Buses vistos desde arriba, giran con su rumbo; color por sistema (como en la calle: zonales de rutas C amarillos —`isYellowZonal`— y duales rojos con el frente gris; también en la app) o por puntualidad; aro ámbar en el «último servicio» |
| Rutas, buses, paradas, avisos | `ui/views.tsx` (`RoutesView`, `BusesView`, `StopsView`, `AlertsView`, `RouteDetailView`) | La ficha de un bus muestra «Por dónde va este bus» con hora estimada a cada parada (usa `sequenceForDisplay` y `busStopTimes`: empieza en la parada a la que va ahora y nunca baja de una parada a la siguiente) |
| Parada / estación / ruta en una parada | `ui/stopViews.tsx` | Rutas que vienen, de dónde viene el próximo, «luego», último/primer servicio, vagones hermanos, horario programado si no hay buses |
| Favoritos y «cerca de ti» | `ui/mine.tsx`, `ui/favorites.ts` (`tm.favorites.v1`) | Paradas y rutas guardadas |
| Cómo llegar | `ui/planner.tsx`, `plannerStore.ts` (`tm.recents.v1`), `packages/application/src/planner.ts` | Itinerarios con caminata + buses en vivo + horarios; cada opción con el próximo bus «hacia …» (en vivo / según horario) y los dos siguientes (2026-12-16); caminatas por las calles (`src/walk.ts`, 2026-12-16); el buscador de Paradas también da «Lugares · cómo llegar»; buscar «estación X» da la estación aunque un paradero se llame igual; avisos de la estación de destino arriba de los resultados; con «TransMilenio» los duales cuentan de estación a estación; a una estación de un solo sentido se puede «pasar y regresar» en la misma ruta (2026-12-19); casa/trabajo en `places.ts` (`tm.places.v1`) |
| Seguir este viaje (Cómo llegar) | `ui/trip.tsx` (`TripBar`) | Guía paso a paso en pantalla con la lógica compartida `trip-guide`; sin notificaciones del sistema; se guarda en el navegador (sobrevive a recargar) y la X pide confirmación. Con «voy en el bus» y parada de bajada, el mapa pinta lo que falta hasta ella |
| Seguir bus y modo viaje | `ui/FollowBar.tsx`, `ui/ride.tsx` | «Voy en este bus»: elige la parada donde bajas y avisa en pantalla (sin notificaciones del sistema) |
| Mi tarjeta TuLlave | `ui/card.tsx` | Solo funciona si la página está dentro de una app nativa que exponga `window.TransmiNative.tullave`; en el navegador explica que hace falta la app |
| Ajustes | `ui/Settings.tsx` | Estado del servicio, capas (calles, paradas, red, buses, **semáforos**, tráfico), color de buses, movimiento, tamaño de texto, contraste, instalar |
| Compartir / enlaces | `ui/share.tsx`, `deeplink.ts` | `#/ruta/ID?d=SENTIDO`, `#/parada/ID`, `#/estacion/ID1,ID2`, `#/viaje/lat,lon,nombre/lat,lon,nombre` |
| Sin conexión / instalable | `public/sw.js`, `offline-cache.ts`, `manifest.webmanifest` | Abre con lo último visto |
| SEO / páginas estáticas | `tools/seo.ts`, `public/sitemap.xml`, `robots.txt` | Se regeneran cada lunes con el GTFS más reciente |
| Semáforos y tráfico | `tools/semaforos.ts` (genera `semaforos.json`), `packages/application/src/traffic.ts` | `semaforos.json` lo publica el despliegue de la web junto a la página |

## App iPhone (`apps/mobile`)
### Pestañas (`app/(tabs)`)
| Pestaña | Archivo | Qué hace |
| --- | --- | --- |
| **Inicio** | `index.tsx`, `src/ui/StopHero.tsx`, `src/ui/BusApproach.tsx` (los dos próximos buses vistos desde arriba, viniendo) | Fecha, saludo, píldora «N en vivo» (abre el mapa) y campana de avisos; buscador; carrusel con puntos: «CERCA DE TI» (la parada más cercana a ≤1 km, solo si ya hay permiso de ubicación: Inicio nunca lo pide) y «TU PARADA» (guardadas), cada una del alto de su contenido (el carrusel toma el de la que se ve), con sus dos próximos buses (si es uno solo, el bus a un lado y su ruta y «Luego» al otro), o el horario con hasta 4 rutas, o «Paran aquí» si no viene ninguna, y el último bus en la última hora; no cuenta los buses que terminan ahí. Accesos: Cómo llegar, Cerca de mí, Mi tarjeta, Favoritos. «Tus lugares» (Casa y Trabajo) y «Tus rutas» |
| **Mapa** | `mapa.tsx` | Mapa en vivo: abre centrado en ti la primera vez (si estás en Bogotá), filtro en vidrio «Todos · TransMilenio · SITP» (desde 2026-12-26; SITP = zonal, dual y alimentador), «En vivo», botón de ubicación (solo al alejarte), botón de capas (semáforos, estaciones), brújula propia (solo si el mapa está girado), tarjeta de «siguiendo un bus» con próxima parada |
| **Buscar** (archivo `rutas.tsx`, ruta `/rutas`) | `rutas.tsx`, `src/ui/ListRow.tsx` | Un campo y pestañas Todo / Rutas / Paradas / Lugares. «Todo» mezcla lo mejor de cada grupo con «Ver las N» (si se escribe el número de una ruta, rutas primero; si es un nombre, paradas y lugares primero); buses por placa o código; un lugar abre «Cómo llegar». Sin texto: «¿En qué bus vas?», «Paradas cerca de mí», «Recientes» y «Tus paradas». Lo escrito sale resaltado (`matchParts`) |
| **Cómo llegar** | `viaje.tsx` | Origen/destino, salir ahora / salir a las / llegar a las, orden, itinerarios; **mapa a pantalla completa con hoja encima** (`PlanMap` + `useSheet`, reusa `TransitMap compact trip`; desde 2026-12-16) y en cada opción el próximo bus «hacia …», en vivo o según horario, y los dos siguientes (`NextBus` con `nextDepartures`), «Paso a paso» (2026-12-16); caminatas por andenes y calles de verdad (`src/planner/walk.ts`, 2026-12-16); el buscador (pestaña Buscar, desde Inicio) también encuentra lugares y direcciones y abre «Cómo llegar» con ese destino; tocar un tramo de bus abre la parada con esa ruta; modo «guardar casa/trabajo» (`planner/store.ts` `saveAs`) |
| **Más** | `mas.tsx` | Tarjeta TuLlave destacada arriba (abre `/card`) y listas agrupadas tipo Ajustes: Servicio (buses en la calle, avisos con conteo), Tus cosas (Favoritos, Cerca de mí), Apariencia (Automático/Claro/Oscuro, `src/appearance.ts`), Pruebas (escondido: 8 toques en «Buses en la calle»), Ayuda (reportar problema → correo de contacto, privacidad), versión y compilación |

### Ventanas (todas `modal` con X nativa)
| Ruta | Archivo | Qué hace |
| --- | --- | --- |
| `/stop/[id]` | `app/stop/[id].tsx` | Parada: rutas con bus en camino (con «luego»), **todas** las demás rutas que paran (con horario si no hay bus), vagones hermanos, avisos, compartir, cómo llegar, favorito, «Personalizar parada»; al tocar una ruta muestra el detalle (próximo bus, «Seguir este bus», «Ver en el mapa», siguientes, recorrido hasta la parada). Acepta `?route=` para abrir directo el detalle |
| `/bus/[id]` | `app/bus/[id].tsx` | Bus: próxima parada y en cuánto llega; en gris, último reporte y «Salió N min tarde» (retraso oficial de salida), «Voy en este bus», «Ver la ruta» |
| `/ride/[id]` | `app/ride/[id].tsx` | **Voy en este bus**: tablero de a bordo (título «Llegando a…», escena animada `src/ui/RideScene.tsx` con la avenida en perspectiva y bordes fundidos, tarjeta de información, barra «Trayecto» por segmentos cuando hay parada de bajada) y próximas paradas (hasta 30) con cuenta regresiva y hora; tocar una = «aquí bajas»; vibración 3 paradas antes / 1 antes / al llegar y **notificaciones locales** programadas (`src/RideWatcher.tsx`, `notify.ts`); mantiene la pantalla encendida. Tocar un aviso abre esta ventana con ese bus. Abrirla marca el bus como **seguido** (`useMapFocus.followBusId`): al cerrarla, el mapa muestra la tarjeta fija «Vas en este bus». Con tu GPS confirmando el viaje, los tiempos salen de la distancia real que falta sobre el recorrido y del ritmo de tu bus en los últimos 10 min (`rideArrival`, `ridePaceFactor`). Un viaje con GPS («¿En qué bus vas?») se **enlaza solo** al bus de los datos que aparezca justo donde vas (`busForGpsRide`, tarjeta «Encontramos tu bus»); y al revés, si tu bus deja de reportar >90 s con tu GPS confirmando el viaje, pasa a seguirte con tu ubicación hasta que vuelva (`RideWatcher`, `linkRide`) |
| `/route/[id]` | `app/route/[id].tsx` | Ruta: mapa con trazado y buses, buses en vivo con próxima parada, paradas con buses que van hacia ellas (sin buses en vivo en ese sentido: hora programada en cada parada, `shapeSchedule`), horario, avisos, favorito |
| `/trip` | `app/trip.tsx` | **Seguir este viaje** (se inicia desde una opción de «Cómo llegar»): arriba, el viaje completo dibujado en el mapa con los buses de sus rutas en vivo; cabecera con destino, hora de llegada y «A tiempo / N min tarde»; tira con los tramos; tarjeta «Ahora · paso X de Y» (qué hacer y cuenta regresiva grande); «Todo el viaje» como línea de tiempo (pasos hechos recogidos en una fila); «Buscar otra opción» y «Terminar viaje» al final (diseño del 2026-12-18). `TripWatcher` avanza los pasos con la ubicación (solo con la app abierta) y el bus en vivo, y programa avisos locales de cada paso; con la app cerrada salen a la hora estimada. `TripBanner` lo recuerda en Inicio y Cómo llegar. Cuando llega el bus de un tramo sale «¿Ya vas en el …?» → «Voy en este bus» con la parada de bajada del tramo ya marcada (el viaje sigue: al bajarte, el paso siguiente); cada paso de bus que aún no tomas dice cuándo pasa el próximo que alcanzas y los siguientes (`ui/NextBus.tsx`); todo sigue en la misma pantalla: arriba aparece «Vas en el bus» (`ui/TripRide.tsx`) y la pantalla del bus de ese tramo redirige al viaje. Con «Voy en este bus» y parada marcada, el mapa principal pinta el tramo que falta. Desde 2026-12-18: si la guía ya te da por subido pasa sola a «Vas en el bus» (enlace «No voy en este bus»); los trasbordos van marcados «TRASBORDO» con vagones y, si cambias de sentido en la misma estación, «sube al puente y cruza» o «pasa al otro costado» (`WalkLeg.cross`); desde 2026-12-20, del mismo costado, «sal a la izquierda/derecha y camina …» (`WalkLeg.turn`, `exitTurn`: puerta a la izquierda del bus ⇒ adelante = derecha; solo troncal/dual en vagones, no en portales, y si el vagón queda ≥15 m adelante o atrás; también en «Cómo llegar» y la web); la lista de paradas del tramo marca las pasadas y la «Próxima»; al llegar (2026-12-20) la misma pantalla muestra «Llegaste» con destino, hora y duración (`arrived`, 2 h); con ubicación, la hora sola no te baja del bus ni te sube, ni cierra el viaje |
| (avisos en contexto) | `src/ui/RouteAlerts.tsx`, `map/TransitMap.tsx`, `map/useBuses.ts` | Tarjeta ámbar con el aviso de la ruta (bus, viaje, ruta, parada), tramo afectado en el mapa de la ruta y marca «!» en sus buses; se van al vencer |
| (avisos del teléfono) | `src/BusWatcher.tsx`, `src/notify.ts` | «Avísame cuando venga» (ficha de ruta en una parada). El último bus **no** se notifica: sale en la tarjeta de la parada en Inicio en la última hora |
| `/avisos` | `app/avisos.tsx` | Avisos vigentes sin repetidos, con la ficha legible `alertView` (título con la ruta deducida, entre qué paradas, motivo, cuándo); primero los anuncios de cierres de vagones |
| `/card` | `app/card.tsx` | Mi tarjeta: lee el saldo por NFC (módulo `tullave`), tarjeta oscura con saldo animado, número oculto, resumen del mes, movimientos |
| `/cerca` | `app/cerca.tsx` | Paradas y estaciones a <1 km con sus próximos buses; «Verme en el mapa» |
| `/favoritos` | `app/favoritos.tsx` | Paradas y rutas guardadas; «Ordenar» sube/baja paradas (el orden manda en Inicio y la primera alimenta el widget) |
| `/personalizar/[id]` | `app/personalizar/[id].tsx` | Ponerle nombre a una parada (la guarda también en favoritos) |
| `/onboarding` | `app/onboarding.tsx` | Primera vez (fullScreenModal; `tm.onboarded.v1`); espera a que termine `Launch` |

### Transversal
- **Modo demostración** (`src/demo.ts`, interruptor en «Más › Pruebas»): buses de ejemplo para probar sin servicio. Descarga `demo/positions-1..8.pb` desde `raw.githubusercontent.com/…/main/demo/`, aplica un lote cada 20 s con la hora corrida a ahora y repite. No se guarda entre aperturas; al apagarlo saca los buses. `FeedStatus`, Inicio y Más dicen «Demostración» (morado), nunca «en vivo».
- **Pantalla de arranque** (`src/ui/Launch.tsx`, rediseño 2026-12-18 pedido por el dueño, «como abre X»): fondo negro (también en modo claro) con el bus rojo del ícono al centro, quieto mientras carga (los faros latían; se quitaron el 2026-12-18 por fluidez); al estar lista, el bus toma impulso, crece y su ventana se abre dejando ver la app (0,48 s; el marco negro son cuatro piezas que se deslizan, no un borde que se agranda). Empalma con la imagen nativa de arranque (`assets/splash-bus.png`, plugin `expo-splash-screen` en `app.json`: negro, 110 pt). Mín. 0,6 s, espera a los buses 1 s, máx. 8 s; con «Reducir movimiento» solo se desvanece.
- **Accesibilidad** (`src/accessibility.ts`): reducir movimiento/transparencia, más contraste, texto grande, mapa oculto a VoiceOver.
- **Estado honesto de los datos** (`src/ui/FeedStatus.tsx`): usa `liveLevel()`: «En vivo» si hay ≥50 buses con dato reciente; «En vivo · N buses a esta hora» si son pocos pero recientes; «Datos con retraso» si el último dato >5 min; «Sin datos en vivo» solo si no llega nada reciente.
- **Widget «Parada favorita»** (`targets/widget/Widget.swift`, `src/widgetSync.tsx`): pequeño/mediano y pantalla de bloqueo; muestra los próximos buses de la primera favorita con cuenta regresiva en vivo (`Text(date, style: .timer)`); un `entry` por cada llegada; abre `transmilive:///stop/ID`. Solo con `WIDGET=1`.
- **Capas del mapa** (`src/map/layers.ts`): semáforos (datos de `https://transmilive.com/semaforos.json`) y estaciones dibujadas (base, pasillo, vagones con puertas/número, nombre; tocar un vagón abre su parada). El tráfico en vivo aún **no** está en la app.
- **Enlaces**: esquema `transmilive://` (p. ej. `transmilive:///stop/ID`).

## APIs que consume (todas públicas, solo lectura)
- Función de Supabase `rapid-responder` (código en `supabase/functions/tm`): `/meta`, `/positions`, `/tripupdates`, `/alerts`, `/live?pos=&tu=&al=&wait=`.
- `raw.githubusercontent.com/itsandresortiz/transmi-live/live-data/` (`positions.pb`, `tripupdates.pb`, `alerts.pb`, `meta.json`, `gtfs-lite.zip`) y `…/schedule-data/` (horarios).
- OpenFreeMap (estilo `positron` y teselas), Photon/OSM (buscador de direcciones, `src/geocode.ts`), `transmilive.com/semaforos.json`.

- **Android (2026-11-11)**: las ventanas usan el encabezado propio `AppHeader` (título + X); «Mi tarjeta» muestra «Pronto en Android»; «Cerca de mí» avisa si la persona está lejos de Bogotá.

- **Web · anuncio de la app de iPhone**: tarjeta de una sola vez (`AppPromo.tsx`, enlace `APP_STORE_URL`) y grupo «App para iPhone» en Ajustes; en Android ofrece Google Play y en computador las dos tiendas (la app está publicada en ambas).

- **Mensajes del dueño** (web y app desde 1.0.1): `mensajes.json` en la raíz del repo → en la línea de «En vivo», AL LADO del estado (desde 2026-11-19: «En vivo · hace N s | ● mensaje», el mensaje se desliza si no cabe, siempre hacia la izquierda como una cinta desde 2026-12-21; antes lo reemplazaba) y primera tarjeta de Avisos, rotulado «Aviso de TransMi LIVE». Cómo escribirlos: clave `como_usarlo` y `ejemplo` dentro del mismo archivo.

- **TransMiCable** (2026-11-21, web y app): línea y estaciones siempre visibles en el mapa (cabina roja y negra), ficha de estación con el horario oficial (cada 10–16 s, «según horario», nunca «en vivo»: las cabinas no reportan posición), incluido en «Cómo llegar». Solo la línea de Ciudad Bolívar (C_1); la de San Cristóbal no está en el GTFS.

## Añadido 2026-11-24 (1.0.9)
- **Mapa sin conexión** (app): `src/map/offlineMap.ts`, interruptor en Más → «Mapa sin conexión».
- **Widget**: iPhone pequeño 1 parada, mediano 2, grande 3, elegir parada con «Editar widget» (AppIntents); Android «Parada favorita» (tocar el nombre pasa a la siguiente favorita, «1 de 3 ›») y «Paradas favoritas» 4×3 (hasta 3). La app pasa hasta 6 favoritas (`src/widgetSync.tsx`).
- **Ilustraciones** (`src/ui/Illustrations.tsx`): bienvenida (`app/onboarding.tsx`), cabecera de ruta (130 pt) y de parada (140 pt: estación, paradero o cable), hojas de consejo `app/tip/[id].tsx` con textos en `src/tips.ts` (se muestran una sola vez).
- **Llegadas**: espera de semáforos confirmados por los buses (`signal-eta.ts`); los buses del mapa avanzan con el ritmo aprendido de cada tramo (`motion.ts`).

## Añadido 2026-12-21
- **Brújula del trasbordo** (2026-12-21, app): en «Seguir este viaje», durante un trasbordo, flecha que apunta al vagón o paradero del siguiente bus con la brújula del teléfono (`WagonCompass`); se esconde si el GPS no es preciso.
- «Cómo llegar»: «Ya estás aquí» si el destino queda a menos de 80 m o es la misma estación; los campos muestran lo que tenían al tocarlos (seleccionado) y una X para borrar.
- **Recientes** (2026-12-21, web y app): «Cómo llegar» muestra los lugares buscados hace poco al tocar un campo vacío (y en la app también bajo «Elige un destino»); Buscar muestra las rutas, paradas y lugares abiertos hace poco. «Borrar» los quita. Solo en el aparato (`recents.ts`).
- «Cómo llegar» (app, 2026-12-26): cada opción con duración, «LLEGAS» y la tira de tramos como la de `/trip` (a pie 8 › 599 › BA900; abierta agrega «Sales …» y un corte punteado) (`src/ui/TripBar.tsx`) y, abierta, línea de tiempo como la de `/trip`. «Más»: tarjeta TuLlave, «Buses en la calle» y «Avisos» en dos tarjetas (8 toques en la primera muestran «Pruebas»), tus cosas, apariencia, mapa, compartir, ayuda.
- «Cómo llegar» sin botones de ordenar (siempre la mejor primero) y sin viajes que te saquen de TransMilenio a mitad de camino (si no hay otra, dice «pagas otro pasaje»).
- **Aprender de los trasbordos** (apagado hasta encender el servidor): en un viaje seguido con trasbordo, la app envía de forma anónima cuánto caminaste y a qué lado saliste; con datos de todos, «Cómo llegar» y el viaje usan la caminata real y el lado aprendido. En Más, el interruptor ahora se llama «Compartir de forma anónima» (cubre buses y trasbordos).

## Añadido 2026-11-27
- **Ficha de ruta con los dos sentidos** (app `app/route/[id].tsx`, web `RouteDetailView`): selector «Hacia X / Hacia Y»; favoritos por familia de ruta.
- **Informe de semáforos** (web): `semaforos-informe.html` (+ `.csv`, `.json`), enlazado desde `soporte.html`.
- **Vista 3D** (web y app): botón «3D» en el mapa, solo de cerca (desde el acercamiento en que los buses tienen volumen); con el 3D encendido, al alejarse el mapa vuelve solo a plano y al acercarse vuelve el 3D (`deep3d`, 2026-12-21); edificios, buses, estaciones y semáforos con volumen de cerca; relieve de los cerros solo en la web (en la app se quitó el sombreado el 2026-11-27: cerraba la app 1.1.0). `packages/application/src/map-volumes.ts`. Semáforos de poste en «L» con el brazo hacia la calle de bus más cercana (`signal-arms.ts`).
- **Otras del 2026-11-27**: buses de la ruta de regreso en las cabeceras (`returning-buses.ts`), mapa base sin conexión en la web (`sw.js`), «Compartir por dónde va mi bus» y avisos desde el servidor (apagados hasta desplegar `viajes`).

## Retraso oficial: qué se quitó y qué se conserva (2026-12-26)
El dato de TransMilenio es el retraso de **salida** (no cambia en el 95 % de los viajes). Son tres cosas separadas: salida (`departureOf`/`departureText`), comportamiento actual (**aún no se muestra nada**) y llegada (`eta.ts`, que no usa el retraso).

| Dónde estaba | Antes | Ahora |
| --- | --- | --- |
| App (iPhone y Android), ficha del bus | «ESTADO: A tiempo», grande y con color | Línea gris «Último reporte hace N s · Salió N min tarde» |
| App, lista de buses de una ruta | «· N min tarde» en cada bus | Quitado: próxima parada y llegada |
| App, cabecera de la ruta | «N min tarde en promedio» | Quitado |
| Web, globo del bus | «Puntualidad» con etiqueta de color | Línea gris «Salió N min tarde» |
| Web, lista de buses | Etiqueta de color; primero los más tarde | Sin etiqueta; por ruta y placa |
| Web, cabecera de la ruta | «N min tarde en promedio» | Quitado |
| Web, barra al seguir un bus | «A tiempo · próxima: …» | «Próxima: …» |
| Web, color de los buses en el mapa | Opción «Por puntualidad» | Quitada: siempre el color de su sistema |
| Web, cifras de Ajustes | «Muy tarde» | Quitada |

No se muestra nada si falta el dato, pasa de una hora, es más viejo que 10 min o el bus sigue en su primera parada. Se conservan: el dato original en el historial (`retrasos-DIA`, `pasos-DIA`), «A tiempo / N min tarde» del **viaje iniciado** y el aviso «viene con retraso» (comparan tu hora de llegada con la prevista, no usan este dato) y «Datos con retraso» (edad de los datos).
`test/official-delay-ui.test.ts` falla si otra pantalla usa el dato o habla de puntualidad.
