# 07 · Decisiones importantes

Formato: **Decisión** · contexto · alternativa descartada · por qué. (Más nuevas arriba.)

## 2026-12

### Emergencias de unas horas: por `mensajes.json`, no por la red (2026-12-29)
- **Contexto**: cierre repentino de Portal Suba; el dueño quería el aviso también en las rutas.
- **Decisión**: `mensajes.json` con `titulo`/`rutas`/`paradas` y hora de fin; llega en minutos y se quita solo.
- **Descartado**: `TEMP_NOTICES` en la red: dura días completos y el teléfono la guarda hasta 12 h, así que el «cerrado» seguiría puesto después de reabrir.

- **Paradero cerrado: 4 rutas, no todas** (2026-12-29). Contexto: con 18 rutas por paradero no se distinguía dónde acababa uno y empezaba otro. Se muestran las que llegan primero y «14 rutas»; al tocar salen todas. Descartado: seguir con 12 y «+6» (ruido) y quitar los tiempos (es lo que la gente busca). Los vagones de TransMilenio siguen con todas (son pocas).
- **Tamaño del bus plano** (2026-12-29): de lejos más grande que en la calle para que se vea, tamaño real desde zoom 19. Descartado: tamaño real siempre (a zoom 15 un articulado mediría 8 puntos).
- **Burbujas de estación siempre a la vista, como mucho seis** (2026-12-29, dueño). Más lejos del zoom 14,5 siguen el punto y el nombre del mapa: hay decenas de estaciones y tantas piezas de vidrio trabarían el teléfono. Descartado: dibujar la píldora dentro del mapa (no sería vidrio de verdad y estirar la imagen deforma los bordes en el mapa nativo).
- **Burbuja de estación: siempre roja y con campana** (2026-12-28, dueño, con una foto de referencia). Descartado: el color de la línea en el círculo y el botón «Cómo llegar». El aviso sigue siendo por bus: la campana lleva a elegir cuál se espera.
- **Rutas de los paraderos: una capa por puesto de la fila** (2026-12-28, app). El mapa nativo no acepta imágenes dibujadas en el momento y los desplazamientos calculados por dato no se pueden comprobar aquí (un tipo distinto cierra la app, como en la 1.1.0); con siete capas fijas y `iconTranslate`/`textTranslate` constantes se va por un camino ya probado. Qué letreros caben lo decide `signsThatFit`, no el mapa, que escondería unas rutas sí y otras no.
- **Burbuja de estación encima del mapa, no dentro** (2026-12-28, app). El vidrio de Apple solo existe en vistas normales; se calcula su sitio con la cámara y se corrige con el propio mapa al quedar quieto. Descartado: el marcador nativo de la librería (sin probar en teléfono) y poner vidrio en todas las estaciones a la vez (pesado y tapa el mapa).
- **Elegir un punto: pin fijo y nombre desde el teléfono** (2026-12-28). Alternativas: tocar el mapa como en la web (el dedo tapa el sitio y es menos exacto) y preguntar el nombre a un buscador de internet (falla sin señal y envía el punto exacto de la persona). Se pregunta al mapa por el punto de la pantalla (`unproject`), no por su centro, que puede contar con los márgenes de un encuadre anterior.
### Negocios de Overture Maps, buscados en el teléfono (2026-12-28)
- **Contexto**: el dueño quiere buscar «casi como Uber» («Smartfit calle 100»). Catastro trae 1 de 93 Smart Fit; el buscador público de OpenStreetMap (Photon) no entiende zonas ni errores.
- **Decisión**: Overture Maps (abierto, CDLA-Permissive 2.0 / Apache 2.0, mensual), filtrado por clase y confianza, unido a Catastro (lo oficial manda) y publicado en un archivo de ~1 MB que se busca en el teléfono. La zona se deduce sola: vías por las direcciones de los demás lugares; barrios y localidades, de Catastro.
- **Descartado**: servicio de lugares de pago (costo y envía lo que se escribe); los 173.000 sitios completos (~4 MB, muchos dudosos o casas de personas); profesionales y servicios a domicilio (casi nadie va hasta allá y pueden ser datos de personas).
- **Costo**: algunos errores de la fuente; se quitan los que tienen la dirección lejos del punto (~1.900) y las copias perdidas de sitios conocidos.

### Los cierres temporales se corrigen en el GTFS, no solo en la red (2026-12-28)
- Contexto: `TEMP_STOP_CHANGES` cambia la red pero no `departures.json`: el vagón cerrado seguía con horas programadas y el que recibe la ruta no las tenía.
- Decisión: los cierres nuevos van en `STOP_CHANGES` de `scripts/patch_gtfs.py`, antes de sacar red y horarios. `TEMP_STOP_CHANGES` queda como estaba, vacío de casos vigentes.
- Trade-off: el cambio de fecha entra con la red de la madrugada (~4:30 a. m.) y un teléfono con copia guardada puede tardar hasta 12 h.

### «Más» corta y una ventana «Ajustes» (2026-12-28)
El dueño: «tiene muchas cosas». Quedó a la vista lo de todos los días; apariencia, casa y trabajo, mapa sin conexión, compartir, privacidad y créditos (se tocan una vez) van en «Ajustes». Descartado: plegar secciones dentro de Más (sigue larga y no es como en iPhone).

- **Vagones que se abren en su sitio, no fichas arriba** (2026-12-27, app): con fichas, el cambio quedaba fuera de la pantalla y parecía que no pasaba nada. Descartado: bajar la pantalla sola al tocar la ficha (se pierde de vista qué se eligió) y dejar la tabla de rutas por vagón aparte (repetía lo mismo). Costo: calcular los próximos buses de todos los vagones, ~8 ms en Portal Suba en el contenedor, cada 10 s; falta sentirlo en un teléfono modesto.
- **Los pasos falsos por mal GPS se anotan, no se corrigen todavía** (2026-12-27). Contexto: ~0,07 % de los pasos (el mismo viaje repite parada en menos de 20 min; vale la segunda). Descartado: cambiar el cálculo en el segundo día. Por qué: están muy por debajo del límite de 1 por mil, los datos originales permiten rehacerlo y cambiar la fórmula ahora dejaría días calculados de dos maneras.
- **Terminal y Calle 187 son dos andenes, no una plaza** (2026-12-27). Contexto: sus carriles van a 42 m con zona verde en medio; la regla de una sola fila las dibujaba de medio lado o corridas. Descartado: pintarlas como plaza de 42 m (taparía el verde) e inventar el paso entre andenes (ya lo trae el mapa base). Umbral: `SPLIT_LANES_M` = 40 (Mandalay, 38 m, sí es plaza de verdad).
- **Las plataformas apiladas de Portal 20 de Julio no se mueven sin el plano** (2026-12-27). Contexto: T7–T10 vienen a 3 m en el GTFS. Se buscaron con las posiciones originales de los buses del sábado 26: dentro del portal casi no reportan (solo ~30 viajes con algún punto, ninguna ruta con su puesto claro). Descartado: separarlas a ojo, porque diría un sitio falso.
- **El retraso oficial solo dice cómo SALIÓ el bus** (2026-12-26, dueño: «información honesta, aunque eso signifique mostrar menos indicadores»). Contexto: medido un sábado con 2.597 viajes casi completos, el dato acierta en la salida (39 s de diferencia típica) y a mitad de recorrido se aleja 9 min; de los que decían «A tiempo», solo el 9 % iba a ±2 min. Se conserva en la ficha del bus como «Salió N min tarde» y se quita de listas, promedios, colores y cifras. Descartado: (a) calcular la puntualidad contra el horario (94 % de los viajes termina más de 3 min antes que lo programado: el horario trae tiempo de sobra y casi todos saldrían «adelantados»); (b) mostrar ya «va más lento de lo normal»: el ritmo de las últimas paradas casi no predice el de las siguientes (correlación 0,12–0,19; mejora la llegada menos del 3 %).
- **Fuegos artificiales con imágenes en la app, no con un motor gráfico** (2026-12-26). Contexto: la app no trae Skia y faltaban 5 días. Descartado: agregar Skia (código nativo nuevo, riesgo de cierre) y mover cientos de vistas. Por qué: si todas las chispas se frenan igual, agrandar una imagen da el mismo movimiento; son ~45 imágenes y solo existen durante los 14 s.
- **Política de aprendizajes: recopilar → experimentar → validar con datos independientes → sí del dueño → activar** (2026-12-26, dueño). Contexto: los trasbordos se usarían solos con 5 viajes. Decisión: una cantidad de datos abre una revisión, nunca activa; vuelven a prueba con 6 comprobaciones pendientes. Se corta en la red publicada y no solo en la app, porque las versiones instaladas no conocen la llave nueva. Los activos anteriores (tiempos por tramo y su corrección) siguen (`BEFORE_POLICY`). El mismo día el dueño pidió que también las correcciones del orden de paradas esperen su sí, una por una: aprobar una no aprueba las demás.
- **Nada aprendido se enciende solo: lo decide el registro** (2026-12-26, dueño). Contexto: la espera en semáforos medidos se activaba al pasar un umbral, sin que nadie lo aprobara. Decisión: `tools/learning-registry.ts` como única llave; subir a «activo» pide evidencia en días no usados para aprender, mejora para el usuario y el sí del dueño con fecha. Para las apps ya instaladas (que no miran `use` en semáforos), `signalstats.ts` publica al candidato sin el sentido de cada eje. Descartado: solo un documento (se desactualiza y no impide nada).
- **Aprender cuánto recupera o pierde un bus: se deja posible, sin construir** (2026-12-26). La referencia será lo **normal de su ruta, tramo, tipo de día y franja** (`hop-stats`, copia semanal en `aprendido-DIA`), no el horario; aparte se puede medir qué tan holgado es el horario (`plannedTime`). Todo lo necesario ya se guarda: hora real por parada con margen (`pasos-DIA`), retraso de salida (`retrasos-DIA`), hora programada del viaje y horarios vigentes (`horario-DIA`). Solo se mostrará si acierta en días no vistos.
- **El retraso oficial se guarda sin tocar y las dudas se calculan al leerlo** (2026-12-26). Contexto: el dueño quiere compararlo después con lo observado y que lo absurdo no llegue a los aprendizajes. Descartado: marcar o corregir el dato en el archivo (si la regla cambia, el original se pierde) y guardar cada reporte (el valor casi nunca cambia y sus horas ya están en `puntos`). Costo: quien aprenda debe pasar por `delayAt`.
- **Las versiones semanales de lo aprendido llevan también los datos acumulados** (2026-12-26). Descartado: guardar solo resultados (pesaría 1,6 MB en vez de 12,6 MB por semana): lo acumulado desde noviembre no se puede reconstruir con el historial.
- **El bus de «Voy en este bus» sale del modelo 3D, no de otro dibujo** (2026-12-26). Contexto: el bus visto desde atrás se dibujaba aparte y se quedaba viejo al rediseñar los demás. Se descartó volver a dibujarlo a mano: ahora se le toma la imagen al modelo de la web con la cámara exacta de la escena. Costo: si cambia `bus-geometry.ts` hay que volver a correr `npx tsx tools/bus-sprites.ts`.
### Un solo bus para 2D, 3D e Inicio (2026-12-26)
Contexto: el dueño pidió que el bus plano sea «casi el 3D desde la vista de arriba» y que solo los rojos de TransMilenio tengan dos vagones. Se dibuja una vez (`drawBusArt`) con las mismas piezas del 3D: letrero, parabrisas, franjas, aire y diagonal de los duales (`DUAL_CUT`). Descartado: sacar la imagen 2D de una foto del modelo 3D (a tamaño de mapa pierde brillo y contraste) y el letrero con bloques ámbar encima del techo (el dueño: «se ve raro»): el ámbar va solo al frente en 3D y, en Inicio, con el número real de la ruta.

- **2026-12-26 · Inicio usa la ubicación solo si ya hay permiso.** La tarjeta «CERCA DE TI» sirve más que una lista fija, pero pedir permiso al abrir la app sin que nadie lo busque genera rechazo (y un «no» daña «Cerca de mí»). Descartado: pedirlo en Inicio. Se pide en «Cerca de mí», Buscar y «Cómo llegar».
- **2026-12-16 · «Cómo llegar» sin bus en vivo: la espera sale del horario programado.** Contexto: el dueño quiere ver «llega en 9 min» como en otra app. Alternativa descartada: seguir con media frecuencia («aprox.»), que no dice cuándo pasa. Por qué: el horario del GTFS da la hora exacta programada y sus tiempos en bus cuadran con nuestro cálculo; se rotula «según horario» (nunca «en vivo»). Con datos en vivo, una ruta con buses reportando no usa el horario (sus buses mandan).
- **2026-12-16 · (Reemplazada el mismo día: el dueño pidió el mapa a pantalla completa con la hoja encima.)** Mapa de «Cómo llegar» en la app dentro de la lista (250 pt). Contexto: la captura de referencia es un mapa grande con hoja encima. Alternativa descartada: rehacer la pestaña como mapa + hoja deslizable (mucho cambio sin poder probar en teléfono). Por qué: reusa el `TransitMap compact trip` ya probado en «Seguir este viaje»; si el dueño lo quiere a pantalla completa, es el siguiente paso.

## 2026-11
- **2026-11-30 · Portal Suba: mover la plataforma (una sola parada) en vez de partirla en «llegada» y «salida».** Contexto: cada número lo usan la ruta que llega y la que sale (C19/F19 en T4). Alternativa descartada: una parada nueva para la salida (rompe la «última parada» que reporta TransMilenio). Por qué: la gente la busca para subir; la ruta que llega sigue la vuelta del portal hasta ahí y sus tiempos siguen saliendo.
- **2026-11-28 · Bus adelantado: espera solo en su propia parada, 120 m / 250 m.** Contexto: el dueño quería ver los buses detenidos en las estaciones, pero solo en las suyas. Alternativa descartada: 150/350 (68 % del tiempo detenido en parada, pero error 115,6 m y quietos peor: 140 m) y no rodar (54 %, 113,3 m). Por qué: 120/250 da 63 % con apenas +1,4 m de error mediano y el sesgo baja de −9 a −3 m.
- **2026-11-28 · «Por dónde va este bus»: mínimo 15 s entre paradas en pantalla.** Contexto: la corrección aparte de la próxima parada y la cuenta detenida podían invertir el orden. Alternativa descartada: quitar la corrección o la cuenta detenida (empeoran las listas de las paradas). Por qué: es solo para mostrar; las paradas y los avisos siguen con su hora.
- **Cómo llegar prefiere subir más cerca aunque se llegue hasta 3 min después** · el dueño estaba junto al Portal Suba y el plan lo mandaba a La Campiña. Descartado: dejar solo «la llegada más temprana» (diferencias de segundos, dentro del error del cálculo, decidían caminatas más largas) o penalizar la caminata dentro del buscador (cambiaba las horas mostradas).
- **«Seguir este viaje» sin ubicación en segundo plano** · los avisos de cada paso son notificaciones locales programadas a la hora estimada; con la app abierta se corrigen con la ubicación y el bus en vivo. Descartado: pedir ubicación «siempre» (permiso delicado, revisión de Apple, batería). Límite: con la app cerrada, si el bus se atrasa el aviso puede salir antes de tiempo. Mejora posible: Live Activity.
- **No unificar Inicio y Mapa (por ahora)** · se evaluó un inicio tipo Apple Maps (mapa a pantalla completa + hoja baja). El dueño decidió no hacerlo todavía: exige una hoja propia arrastrable (la nativa sale en negro), más consumo de batería y varias rondas de ajuste. En su lugar se mejoró Inicio y se llevó lo «vivo» allí (próximos buses de las favoritas, píldora en vivo).
- **Buses vistos desde arriba, con un solo dibujo para web y app** · el dueño los quería «como desde arriba». Se escribió `busTop.ts` (canvas 2D) y las imágenes de la app salen de ese mismo código con Playwright (`tools/bus-sprites.ts`). Descartado: sprites de lado espejados (se veían mal en curvas) y dibujar a mano dos versiones (se desalinean).
- **`lastStopId` se corrige con la posición del bus** · medido: 73 % de los buses estaban a >3 km de su «última parada». Se reemplaza en `applyPositions` solo cuando no concuerda, y solo si el bus trae una. Descartado: confiar en el feed (dejaba ~20 % de estaciones con «ningún bus viene») o inventar paradas para todos (rompía una prueba de movimiento).
- **Correcciones puntuales al GTFS en `patches.ts`, que se apagan solas** · el GTFS publicado va por detrás de la calle (H15 no trae Calle 57). Descartado: editar el zip a mano o aprender el orden de paradas desde el feed (queda como idea grande en `09-open-items.md`).
- **Nombres nuevos de estación vía paradas sin ruta** · «Calle 53 - Universidad Manuela Beltrán» no tiene rutas en el GTFS pero está sobre las paradas «Calle 53 A…C»; también «Marly» (estación temporal anterior) encuentra esa estación al buscar. Solo cuentan registros **sin código** y <80 m.
- **Widget opcional con `WIDGET=1`** · el Swift nunca se había compilado; para que una falla de la extensión no bloquee las pruebas del resto, se activa por variable de entorno (`app.config.js`). Descartado: incluirlo siempre.
- **El widget lee un snapshot que deja la app en el App Group** (no hace red propio) · evita un servidor por usuario; límite: los datos envejecen si no se abre la app (el widget lo dice tras 20 min). Siguiente paso posible: publicar llegadas por parada desde un workflow o refrescar en segundo plano.
- **Notificaciones del viaje = locales, sin push** · no requiere servidor ni el permiso de push de Apple (`plugins/sin-push.js` quita `aps-environment`). Límite: en segundo plano quedan con la última hora calculada.
- **Todas las ventanas de la app son `modal` con X nativa** · `formSheet` con listas salía en negro en iOS 27.2 y la X dibujada por la app fallaba (4–5 toques). Descartado: arreglar `formSheet` caso por caso.
- **Capas del mapa siempre montadas** · agregar/quitar capas en caliente tumbó la app (registro de caída). Descartado: renderizado condicional.
- **Menos buses calculados por tanda** (`useBuses`: prefiltro por último reporte, frecuencia por zoom, poda del motor) · el registro de uso de CPU mostró 51 % de CPU y +259 MB. Descartado: bajar a 2 Hz fijo (se veía a saltos).
- **Estado «en vivo» = hay buses**, no «el lote es reciente» · el retraso normal de TransMilenio (1–3 min) hacía decir «sin datos» con miles de buses.
- **Estaciones dibujadas y semáforos en la app como en la web** · `station-geometry.ts` se movió a `packages/application`. Semáforos desde `transmilive.com/semaforos.json` (no se empaquetan para no inflar la app).
- **Estado de capas, apodos y favoritos solo en el aparato** · sin cuentas, por privacidad y simplicidad.

## 2026-11-09 · app nativa
- **Expo + React Native en vez de Capacitor** · el dueño quería «app real», no la web empaquetada; DDD ya separaba el dominio, así que se reutiliza `packages/*`. Descartado: Capacitor (quedó la guía antigua en `docs/TESTFLIGHT.md`), Flutter/Swift puro (rehacer el dominio).
- **MapLibre React Native (OpenFreeMap) en vez de Mapbox** · sin llave ni costo; mismo motor que la web.
- **`NativeTabs` + `expo-glass-effect`** · barra inferior de vidrio líquido nativa, pedida por el dueño.
- **Compilar en el Mac del dueño con Transporter, no EAS** · el dueño tiene Xcode y prefiere controlar firma y subida; `eas.json` queda como opción.
- **Lectura NFC con un módulo Swift propio (Core NFC)** · no había librería que devolviera las respuestas crudas de la TuLlave; el análisis queda en TS con pruebas.
- **No usar APIs privadas ni suplantar** · solo datos abiertos y la tarjeta leída por el propio usuario.

## Antes (web, 2026-11-04…08)
- **DDD en TypeScript, monorepo** · dominio sin dependencias reutilizable por web y móvil.
- **Proxy de Supabase + respaldo en rama `live-data`** · TransMilenio no tiene CORS; el respaldo evita depender de un solo servicio. Endpoint `live` que espera cambios (de ~34.000 a ~4.000 invocaciones/día por persona).
- **GTFS reducido (`gtfs-lite.zip`)** · el original pesa ~116 MB; la app solo necesita rutas, paradas y trazados.
- **Movimiento: ganancia 0,5** · óptimo medido con 10 lotes y ~6.000 buses (0,3 → 88 m, 0,5 → 87 m, 0,9 → 98 m).
- **ETA desde la posición del bus, no solo desde la última parada** · error mediano 34–37 s vs 44–57 s.
- **Sin tiempos aprendidos por aparato** (`TravelTimes.apply = false`) · dos aparatos mostraban tiempos distintos (mediana 125 s de diferencia) y erraba más que el valor típico.
- **Reloj del servidor, no del aparato** · todos los dispositivos muestran el mismo tiempo (`clock.ts`).
- **Quitar del mapa buses con >10 min sin reportar** · evita mostrar buses congelados cuando el feed se atasca.
- **Vagón = letra del nombre de la parada** · verificado con rutas conocidas (La Campiña: H15 vagón 3, la 7 vagón 1).
- **Copiar de otro repo de referencia solo ideas, sin escribir en él** · accesibilidad, contraste, estado del feed, bienvenida, apodos, reportes, política de privacidad.

## 2026-11-11 · Avisos de TransMilenio con periodo de segundos
- **Contexto**: el feed pasó a publicar los avisos con inicio y fin separados por segundos (la hora del reporte), todos ya «vencidos»; la app mostraba 0 de 431.
- **Decisión**: si el periodo dura menos de 5 min se trata como «reportado a esa hora» y se muestra durante 6 h con el texto «Reportado hoy a las …». Los avisos con periodo largo siguen la regla estricta.
- **Descartado**: mostrar todo lo que venga en el feed (431 novedades, algunas de la madrugada, parecerían de ahora) o no mostrar nada.
- **Por revisar**: si 6 h es mucho o poco (decisión de producto del dueño) y si el feed vuelve al formato anterior.

## 2026-11-11 · Adelanto de los buses con el dato un minuto atrasado
- **Contexto**: TransMilenio pasó de entregar la posición con ~4 s de edad a ~55–60 s, y cada bus cambia cada ~60 s. Con el tope de 90 s el bus quedaba quieto buena parte del tiempo y el error mediano subió de 87 m a ~172 m.
- **Decisión**: ganancia 0,4 y tope 150 s (166 m de mediana, mejor p90, y el bus no se congela).
- **Descartado**: mantener 0,5 con tope largo (178 m), subir la ganancia (peor en todo), 0,3 (algo menos de error mediano pero el bus queda 100 m atrás).
- **Por revisar**: solo se midió en hora pico; en valle los buses van más rápido y podría convenir más ganancia. Usar el perfil de `hop-stats` por ruta y franja cuando haya datos.

## 2026-11-12 · Cuándo dar un bus por pasado en una parada
- **Contexto**: con el dato un minuto atrasado, la mitad de los buses que decían «llegando» ya se habían ido.
- **Decisión**: si la cuenta a la parada venció hace más de 60 s, el bus no se anuncia en esa parada (77 % de probabilidad de que ya pasó).
- **Descartado**: quitarlo apenas vence (solo 34 % había pasado en los primeros 30 s: se esconderían buses que sí vienen) o dejarlo siempre (lo que había).
- **Costo conocido**: cerca de 1 de cada 4 buses que se quitan sí seguía viniendo (trancón); reaparece si su siguiente reporte lo muestra antes de la parada.

## 2026-11-13 · Duales fuera del modo «TransMilenio» en «Cómo llegar»
- **Contexto**: «TransMilenio» incluía troncales y duales; el dueño vio el MC84 (dual, para en paraderos) y lo tomó por un error. La app oficial no muestra duales al filtrar por TransMilenio.
- **Decisión**: cuarto modo «Dual», prendido por defecto con los demás; «TransMilenio» = solo troncales.
- **Descartado**: renombrar a «TransMilenio y duales» (no permitía excluirlos) o quitar los duales (son rutas reales y a veces la mejor opción).

## 2026-11-14 · El bus en el que vas se dibuja con el GPS del teléfono, solo en el teléfono
- **Contexto:** TransMilenio entrega cada posición con ~1 min de atraso; en «Voy en este bus» el bus se veía atrás (o adelantado por la predicción) y los avisos de bajada se corrían.
- **Decisión:** mientras la app está abierta y el GPS confirma que vas sobre la vía y cerca de donde puede ir el bus, el bus se dibuja donde vas tú y las paradas/tiempos se cuentan desde ahí; si no cuadra un rato estando en movimiento, se pregunta.
- **Descartado:** (1) seguir la ubicación con la app cerrada (pide el permiso «Siempre», más fricción y revisión de Apple); (2) enviar las ubicaciones a un servidor para aprender rutas y tiempos (exige consentimiento, cambiar las declaraciones de privacidad y un servidor; con pocos usuarios aporta poco: los tiempos ya se aprenden con `hop-stats` usando solo datos de TransMilenio).

## 2026-11-17 · No forzar el acceso al buscador de TransMilenio
- **Contexto**: el dueño pidió usar las paradas oficiales, horarios y mapas de estación del «Buscador de Servicios». Su servidor responde 403 a todo lo que no venga de su página.
- **Descartado**: mandar las consultas haciéndose pasar por su página (cambiando el origen de la consulta). Funcionaría, pero es saltarse un control de acceso y va contra la regla de no suplantar a TransMilenio.
- **Por qué**: se usa solo lo que es abierto (GTFS, datos en vivo). Para lo demás: pedir acceso a TransMilenio o capturas del dueño.

## 2026-11-17 · Los tiempos aprendidos se encienden desde los datos
- **Contexto**: el perfil por tramo (`hop-stats`) aún no se midió de día contra el valor fijo; en 2026-11-11 lo aprendido en cada teléfono erraba más que el fijo.
- **Descartado**: encenderlo de una vez en el código de la app (si empeora, hace falta una versión nueva para apagarlo).
- **Por qué**: el archivo publicado trae `use`; la app lo obedece. Se mide, y se enciende o apaga cambiando una línea en `tools/hopstats.ts`.

## 2026-11-17 · Cierres temporales en el código, aplicados a la red publicada
- **Contexto**: TransMilenio anuncia cierres de vagones solo en redes; ni el GTFS ni los avisos en vivo los traen.
- **Descartado**: solo un mensaje en `mensajes.json` (avisa, pero «Cómo llegar» seguiría mandando al vagón cerrado) o arreglarlo solo en el código de la app (las versiones publicadas no lo tendrían).
- **Por qué**: con fechas en `patches.ts`, el workflow diario rearma `network.json.gz` con el cambio (llega a todas las apps) y se deshace solo al vencer. El anuncio va en la red (`notices`) y, para apps viejas, en `mensajes.json`.

## 2026-11-17 · Avisos: deducir la ruta, nunca mostrar el número interno
- **Contexto**: los avisos traen números de ruta que no están en el GTFS.
- **Descartado**: mostrar el número (nadie lo entiende) o adivinar la ruta más probable cuando varias pasan por ahí.
- **Por qué**: solo se nombra una ruta si es la única que pasa por esas paradas en ese orden (cruzando los avisos del mismo número); si hay pocas posibles se dicen todas, y si no, «una ruta zonal».

## 2026-11-17 · El último bus se muestra en la app, no como notificación
- **Contexto**: se hizo un aviso diario 20 min antes del último bus de las paradas guardadas.
- **Descartado**: la notificación diaria (el dueño: «decirle todos los días se vuelve cansón»).
- **Por qué**: la tarjeta de la parada en Inicio dice «Último … a las …» solo en la última hora; quien lo necesita lo ve sin que le llegue nada.

## 2026-11-17 · El color «en vivo» de un semáforo no se muestra a los usuarios
- **Contexto**: con el ciclo medido a mano se puede predecir el color de un semáforo de tiempo fijo (la prueba del dueño coincidió con la calle).
- **Descartado**: mostrarlo a todos en el mapa. Alguien podría cruzar o arrancar guiándose por la app; el plan cambia según la hora y Movilidad puede ajustarlo sin aviso.
- **Por qué**: queda como herramienta del dueño (modo de pruebas) para validar, y lo medido se usa por dentro (p. ej. tiempo de espera del bus en ese rojo para las llegadas).
- **Confirmado por el dueño el 2026-12-27**, al estrenar la luz nueva de los semáforos: sigue solo en el modo de pruebas.


## 2026-11-17 · Los buses validan los semáforos medidos, pero no los corrigen solos
Contexto: el dueño quiere que semáforos y buses «aprendan unos de otros». Se decidió que los buses **digan** si el ciclo medido encaja, si parece corrido o a qué horas no encaja, pero sin mover el ciclo solos: los reportes llegan cada ~20 s, el corrimiento que sugieren es aproximado y un ajuste automático equivocado se vería como un semáforo mal en las pruebas. Alternativa descartada: corregir el ancla con el mejor corrimiento de los buses. Las llegadas tampoco usan aún el semáforo: primero hay que ver con días de datos que los arranques caen tras el verde.

## 2026-11-18 · Un plan de semáforo por hora del día, sin color si no hay medida cerca
Contexto: el semáforo de Cra. 102B Bis × Calle 145 tiene 90 s de madrugada y 120 s al mediodía, y cada plan vuelve al día siguiente a la misma hora con el mismo arranque (0,3 s). Antes se usaba solo la última medición, así que de día se mostraba el plan de madrugada. Ahora se usa la medición de la hora del día más parecida (±3 h) y, si no hay ninguna cerca, no se pinta color. Alternativa descartada: usar siempre la más cercana aunque sea de otra franja (mostraría colores equivocados con seguridad aparente).

## 2026-11-18 · La web usa el mapa base de la app (OpenFreeMap)
Contexto: las calles de la web salían de un archivo propio simplificado sin retornos en U ni giros; la app ya usaba OpenFreeMap (OSM completo) y al dueño le parece perfecto. Se descartó (a) sumar los enlaces de OpenStreetMap al archivo propio (se veían escalonados con su precisión y seguirían faltando otras cosas) y (b) los mapas de CARTO (límites de uso y licencia comercial **(?)**). Costo: la web depende del servidor de OpenFreeMap para el fondo (sin conexión solo se ve lo ya guardado), igual que la app.

## 2026-11-24 · Tiempos de «Voy en este bus» por distancia real y ritmo del viaje
Contexto: con tu ubicación confirmando el viaje, la siguiente parada se contaba por distancia (a 8 m/s) pero las demás con el modelo de llegadas (≈ «N paradas × ~1 min», distancia en línea recta a 18 m/s), así que tramos de 200 m y de 2 km salían casi iguales y se desfasaban frente a lo que la persona ve. Se descartó (a) usar solo la velocidad del momento (salta con cada semáforo) y (b) dejar el modelo de llegadas (está calibrado para el promedio, no para cada tramo). Se eligió: tiempo por parada + distancia real del tramo a velocidad de marcha, calibrado para dar los mismos promedios por sistema (tramos medidos en la red: zonal 390 m, troncal 1.060 m, alimentador 470 m), y un factor del ritmo del propio bus en 10 min (limitado 0,6–1,8). Los tiempos de las paradas (sin viaje) no cambian.

## 2026-11-24 · Un viaje con GPS se pasa solo al bus de los datos que coincide
Contexto: si tu bus no reportaba al subir y elegiste «¿En qué bus vas?», cuando el bus vuelve a reportar quedaba como otro bus. Se enlaza si un bus de la misma ruta y sentido cuadra contigo (≤300 m contando ~7 m/s desde su reporte, reporte ≤2,5 min, no más de 150 m por delante) en **dos reportes distintos** y vas en movimiento. Se descartó preguntar a la persona (molesta en el bus) y enlazar con un solo reporte (en troncales con buses en fila podría tomar el de atrás). Riesgo aceptado: dos buses de la misma ruta pegados pueden confundirse.

## 2026-11-27 · En la cabecera de una ruta se anuncian los buses que vienen por la ruta de regreso
Contexto: en la primera parada de una ruta casi nunca hay buses «antes» de ella, y TransMilenio publica el regreso como otra ruta con otra letra y el mismo número. Se eligió sumar los buses de esa ruta de regreso (mismo sistema y número, termina a ≤400 m) con 2 min de vuelta supuestos. Alternativa descartada: mostrar solo el horario programado (no dice si de verdad viene un bus). Riesgo: el bus puede quedarse en el portal o salir como otra ruta; por eso no se anuncia a más de 40 min y falta medir la vuelta.

## 2026-11-27 · Las correcciones aprendidas del orden de paradas se aplican al armar la red, no en las apps
Contexto: se podían aplicar en cada app (como `STOP_PATCHES`) o al publicar la red diaria. Se eligió lo segundo: llega a todas las versiones sin actualizar, y cada corrección exige que las paradas vecinas sigan igual (se apaga sola si TransMilenio corrige el GTFS). Límite: quien arme la red desde `gtfs-lite.zip` (respaldo) no las recibe.

## 2026-11-27 · Con el servidor de avisos a cargo, la app quita sus avisos locales
Contexto: con la app cerrada los avisos locales quedan con la última hora calculada; el servidor (`viajes`) recalcula y manda push. Para no sonar dos veces, cuando el servidor confirma el viaje la app quita sus avisos locales pendientes (`holdRideAlerts`) y los retoma si el servidor no responde en 90 s. Alternativa descartada: dejar los dos (avisos dobles). Riesgo aceptado: si el servidor falla con la app cerrada, ese viaje queda sin avisos.

## 2026-11-27 · Compartir por dónde va el bus: sin coordenadas; encendido por defecto (cambiado el mismo día por el dueño)
Contexto: la ubicación del teléfono de quien va en el bus es más exacta y reciente que el dato de TransMilenio (~1 min). Se envía solo la posición sobre el recorrido (ruta, sentido, metros, hora, velocidad, número del bus si existe), sin coordenadas ni identificador de persona o teléfono, 24 h de retención, vigente 60 s para dibujar. Primero se dejó apagado por defecto; el dueño pidió **encendido por defecto** (más buses exactos para todos; lo enviado no identifica a nadie). Se compensa con: interruptor visible en Más, una línea discreta con «Apagar» en «Voy en este bus» (el dueño descartó una hoja de consejo: una ventana menos) y la política de privacidad. Pendiente: declararlo en App Store Connect y Google Play antes de encender el servidor.

## 2026-11-27 · Vista 3D con volúmenes simples, no modelos
Contexto: el dueño quiere un 3D «como Apple Maps». No hay modelos abiertos de Bogotá y MapLibre nativo (la app) no admite capas propias ni terreno levantado. Se eligió `fill-extrusion` para todo (edificios de OpenStreetMap, buses, estaciones y semáforos armados como polígonos en `map-volumes.ts`), que funciona igual en la web y en la app; de lejos sigue el dibujo plano. Descartado: modelos 3D con una capa propia (solo web). El color en vivo de los semáforos sigue sin mostrarse al público, también en 3D.

## 2026-11-27 · Buses y árboles modelados en la app: mapa web dentro de la app solo para el 3D
Contexto: la app dibuja el mapa con MapLibre Native y `@maplibre/maplibre-react-native`, que no deja meter un motor 3D propio (solo capas de estilo: `fill-extrusion` con paredes rectas). Opciones evaluadas con el dueño: (1) cambiar a Mapbox (modelos glTF y estilo con árboles; con costo desde ~25.000 usuarios/mes y llave); (2) capa propia nativa en Swift/Kotlin (sin poder compilar aquí; riesgo de cierres); (3) al encender el 3D, mostrar dentro de la app el mapa de la web (buses y árboles con three.js) en una vista web; (4) un motor 3D flotando encima del mapa (se desfasa; descartado). Elegido **(3)** por ahora: reusa lo de la web, sin costo ni código nativo nuevo salvo la vista web. A futuro, si la app crece, evaluar (1).

## 2026-11-27 · Sin sombra de los cerros en la app
- **Contexto**: la 1.1.0 se cerraba al abrir. La capa `hillshade` le pasaba un solo color a MapLibre iOS 6.31, que ya espera una lista (Android igual).
- **Descartado**: arreglarlo pasando listas o parchando la librería. No se puede probar aquí y la sombra aportaba poco (solo se veía con el 3D).
- **Por qué**: lo primero es que la app abra. Se agregó una prueba que obliga a revisar en las dos plataformas cada capa o propiedad nueva del mapa.

## 2026-11-27 · Web: relieve solo sombreado (no levantado)
- **Contexto**: con el relieve levantado (solo en computador), las teselas SRTM traen varios metros de ruido en lo plano. Las estaciones salían partidas en el borde de las teselas (La Campiña), los buses se hundían o saltaban, y había que corregir a mano la cámara bajo los cerros.
- **Descartado**:
  - Cortar cada pieza de la estación en tramos de 12 m: quedaba en escalones.
  - Seguir levantando el relieve solo en los cerros: MapLibre levanta todo o nada.
- **Por qué**: Bogotá es plana donde hay buses y estaciones. El sombreado sigue mostrando los cerros sin estos fallos.

## 2026-11-28 · Espera en las paradas dentro del tiempo del tramo
- **Contexto**: el bus dibujado casi nunca se veía detenido en una estación. El tiempo aprendido del tramo (con la espera incluida) se repartía parejo por la calle, y cuando el bus iba adelantado esperaba en cualquier punto.
- **Descartado**:
  - `stopClamp` (frenar en la próxima parada hasta que el reporte diga que pasó): ya existía apagado.
  - Avanzar 30 s con la velocidad medida y frenar (método de otro proyecto): 201 m de error mediano frente a 113 m.
- **Por qué**: separar «ir» y «esperar» no empeora la precisión (mejora 2 m) y pone al bus quieto donde de verdad se detiene. Medido con 34 lotes reales.


## 2026-12-03 · Zonales amarillos por código de ruta
- **Contexto**: en la calle, los buses de las rutas C (Suba/Bilbao: C138, C144…) van pintados de amarillo; el dueño quiere verlos así. El GTFS no trae la pintura (todas las zonales vienen en azul `0000ff`, mismo grupo de operador).
- **Decisión**: regla por código: zonal con alguna mitad del nombre `C` + 3 cifras → amarillo. Se aplica solo al dibujo del bus; la línea de la ruta, la insignia y el filtro siguen siendo «Zonal».
- **Descartado**: un sistema nuevo («zonal amarillo») — rompería filtros, leyendas y conteos por sistema; una lista fija de rutas — habría que mantenerla a mano. Se dejaron fuera C1, C15, C25 (códigos cortos de otra clase) **(?)**; C201, C404, C701, C913, C101 entran pero no son de Suba **(?)**: confirmar con el dueño.

## 2026-12-16 · Calles para caminar por celdas, calculadas en el aparato
Contexto: las caminatas de «Cómo llegar» iban en línea recta. Se descartó (a) un servicio de rutas a pie en línea (OSRM/GraphHopper públicos: límites de uso, otro dominio que mandaría la ubicación de la persona, y no funciona sin señal) y (b) un solo archivo con toda la red de Bogotá (varios MB al abrir). Se eligió la red de OpenStreetMap cortada en celdas de ~2 km que se bajan solo donde hay una caminata y se guardan; la búsqueda (A*) corre en el aparato. Costo: la primera vez en una zona hay que esperar las celdas (máx. 1,5 s; luego se cambia la línea si llegan tarde), y si OpenStreetMap no tiene un andén el camino puede dar un rodeo (se descarta si es >2,6× la línea recta + 250 m). Solo se corre la llegada con la caminata final; los buses no se recalculan.

## 2026-12-16 · Orden de paradas aprendido: encendido sin correcciones pendientes
Contexto: el dueño pidió hacer todas las mejoras. Tras ~3 semanas, `learnStopFixes` no propone ninguna corrección (ni con umbrales flojos). Encenderlo hoy no cambia nada y deja que una ruta que cambie de orden se corrija sola con evidencia fuerte (40 buses, 3 días, 70 %). Alternativa descartada: dejarlo apagado hasta revisar cada corrección a mano (no hay nada que revisar).

## 2026-12-17 · Una sola pantalla para el viaje de «Cómo llegar» cuando vas en el bus
- **Contexto**: al seguir un viaje y subirse al bus había dos pantallas («Viaje en curso» y «Voy en este bus») y el dueño no sabía cuál era la final.
- **Decisión**: solo cuando el bus es un tramo de un viaje que se sigue, todo va en la pantalla del viaje (bloque «Vas en el bus» arriba); la pantalla del bus de ese tramo redirige al viaje. «Voy en este bus» suelto conserva su pantalla completa (marcar parada tocando la lista, compartir, avisos de GPS).
- **Descartado**: quitar la pantalla del bus del todo (se usa sin viaje, para marcar la parada de bajada a mano) o meter el viaje dentro de la pantalla del bus (el viaje tiene caminatas y trasbordos que no caben ahí).

## 2026-12-18 · Abrir con la copia vencida y actualizar por detrás
- **Contexto**: la app tardaba 4 s o más en abrir; la primera vez de cada día esperaba bajar la red y los horarios (copias de más de 12 h / 6 h), y la pantalla de arranque esperaba hasta 4,5 s a los buses más una animación de 1,7 s.
- **Decisión**: abrir con la copia del teléfono si tiene menos de 3 días (red) o 2 días (horarios), bajar la nueva por detrás y cargarla al llegar; entrar a la app 1,5 s después de cargar las rutas aunque no hayan llegado los buses.
- **Descartado**: seguir esperando la descarga (lento con señal mala) o usar la copia sin límite de edad (rutas muy viejas).
- **Costo**: los primeros segundos pueden verse cierres o horarios del día anterior; al cargar la red nueva el teléfono se ocupa un momento (~½ s) unos segundos después de abrir.

## 2026-12-18 · Estaciones que abren antes de estar en el GTFS
- **Contexto**: SENA reabre el 19-dic (vagón sur, sentido sur-norte) y el GTFS la trae sin vagones; TransMilenio lo anuncia solo en su web y redes.
- **Descartado**: esperar a que TransMilenio actualice el GTFS (puede tardar semanas y «Cómo llegar» no la propondría) o cambiar el código de la app (haría falta versión nueva).
- **Por qué**: `TEMP_NEW_STOPS` en `patches.ts` entra en la red publicada cada madrugada: llega a todas las apps sin compilar. Se ancla a la parada siguiente del recorrido para no meterla en el sentido contrario, y se apaga sola si el GTFS trae el vagón oficial (`skipIfStopName`). Costo: la posición del vagón es aproximada.

## 2026-12-18 · Los avisos de cierres viajan en la red, no en la app
- **Contexto**: los cambios de paradas ya llegaban con la red del día, pero el texto del aviso iba compilado en la app; para las versiones publicadas había que repetirlo en `mensajes.json`.
- **Descartado**: mezclar los avisos del archivo con los compilados (un aviso corregido o quitado reaparecería desde la app).
- **Por qué**: si la red trae `notices`, manda ella (aunque venga vacía); si no (red vieja o GTFS reducido), se usan los compilados. Costo: las versiones ya en las tiendas no leen el campo y siguen dependiendo de `mensajes.json` hasta que la gente actualice.

## 2026-12-18 · Pasar solo a «Vas en el bus» cuando la guía te da por subido
- **Contexto**: la guía decía «Vas en el L25» (por ubicación o por hora) y a la vez preguntaba «¿Ya vas en el L25?»; al dueño le pareció raro.
- **Descartado**: seguir preguntando (doble mensaje) o pasar solo si hay GPS (sin GPS volvería la pregunta).
- **Por qué**: se entra de una vez al tablero de a bordo con el bus del tramo (o con tu ubicación si el bus no reporta). Si se equivocó (perdiste el bus), «No voy en este bus» vuelve a «Espera el …» y ese tramo ya no se sube solo.

## 2026-12-18 · Cruzar al otro lado de la estación en un trasbordo: por el sentido de los buses
- **Contexto**: en NQS - Calle 75 pasar del L25 (hacia el sur) al B12 (hacia el norte) obliga a subir el puente (2–3 min); el GTFS pone las dos paradas a 40 m y las llama vagón «A» las dos. El dueño pidió que valga para todas las estaciones.
- **Descartado**: usar el número de puertas del nombre («2 ó 5» / «4 ó 6») como costado: en 81 de 126 estaciones no coincide con el sentido de los buses. Tampoco una lista a mano de todas las estaciones (no hay de dónde sacarla).
- **Por qué**: el sentido en que van los buses en cada parada sale de los recorridos y es fiable; cambiar de sentido en la misma estación es cruzar. Puente si las paradas están a ≥30 m en el GTFS o la estación está en `BRIDGE_STATIONS` (confirmadas en la calle); si no, «otro costado». Costo: el umbral de 30 m es una estimación **(?)**; el número de vagón del otro sentido puede no coincidir con el de la estación (solo se corrigió NQS - Calle 75).

## 2026-12-19 · Avisos de Android como alarma exacta y «alarma de reloj»
- **Contexto**: los avisos programados llegaban tarde en Android (entrega aproximada sin el permiso de alarmas exactas).
- **Decisión**: declarar `SCHEDULE_EXACT_ALARM` (Android 14+ lo pide al usuario: se pregunta una vez) y usar `delivery: "alarmClock"` solo para «Bájate aquí»; el resto, exacto.
- **Descartado**: `USE_EXACT_ALARM` (se concede solo, pero Google Play lo limita a apps de alarma/calendario y pide declaración); todo como alarma de reloj (Android muestra el ícono de alarma y «próxima alarma» en la pantalla de bloqueo: confunde si son varios avisos).
- **Costo**: mientras haya un «Bájate aquí» pendiente, Android puede mostrar el ícono de alarma en la barra.

## 2026-12-19 · Con «TransMilenio», los duales cuentan de estación a estación
- Contexto: desde el 2026-11-13 «TransMilenio» y «Dual» son botones aparte en «Cómo llegar». Las estaciones nuevas de la Av. 68 (Bomberos, Col. Nicolás Esguerra) solo las sirven duales (K63, Z63, P85-M85: el GTFS las pinta verdes y siguen por la calle después de la troncal), así que con solo «TransMilenio» no había ningún viaje.
- Decisión: con «TransMilenio» encendido y «Dual» apagado, un dual se puede usar solo subiendo y bajando en vagones o portales. Así «TransMilenio» sigue sin paraderos de la calle, que es lo que el dueño pidió.
- Descartado: pasar esas rutas a troncal (el GTFS dice dual y paran en la calle), o mostrar «no encontramos» y pedir encender «Dual» (el usuario no sabe que esas estaciones son de duales).

## 2026-12-19 · Pasar de largo y regresar en la misma ruta, solo hasta una estación de un solo sentido
- Contexto: el planificador descartaba toda opción que se baja de una ruta para tomar la misma (o su otro sentido). A SENA (solo hacia el norte) desde el norte la única forma solo con TransMilenio es ir en la 4 hasta NQS - Calle 30 Sur y regresar en la 4.
- Decisión: se permite solo como último bus, si te deja en la estación elegida, si no subiste al primero en esa misma estación y si el primero pasa a <300 m de ella sin parar. Medido en 6.150 opciones (7 portales × todas las estaciones): solo aparecen en viajes a SENA y a NQS - Calle 75.
- Descartado: permitirlo siempre que el primer bus no pare donde te deja el segundo (salían vueltas absurdas: «5 hasta De la Sabana y la 5 de regreso a Av. Jiménez»).

## 2026-12-19 · Corregir el GTFS de la C19 y la F19 antes de reducirlo
- Contexto: el cartel oficial dice que desde el 19-dic la C19 y la F19 van por la troncal Av. 68 de lunes a sábado, pero el GTFS trae el recorrido nuevo solo el sábado. El dueño pidió aplicarlo todos los días.
- Decisión: `scripts/patch_gtfs.py` en el workflow diario hace que los viajes de la ruta vieja sigan las paradas y el trazado de la nueva, con sus mismas horas, días y códigos. Así sirve para todo (red, horarios, «Cómo llegar», buses en vivo que sigan reportando la ruta vieja) y llega sin compilar.
- Descartado: borrar la ruta vieja (los buses en vivo que TransMilenio reporte con ese código quedarían sin recorrido) o corregirlo en el código de la app (habría que compilar y no arregla los horarios).
- K63, Z63 y P85-M85 quedan sin corregir: sus códigos viejos y nuevos no se corresponden uno a uno y falta saber sus días.

## 2026-12-20 · Recorrido de cada ruta = secuencia de paradas más común
- Contexto: se tomaba el primer viaje del archivo; en 43 rutas era una variante con paradas de menos (el 8 norte sin Héroes ni Calle 85).
- Decisión: la secuencia más común del trazado más usado (huella de cada viaje en `slim_gtfs.py` y `build_schedule.py`, que deben coincidir).
- Descartado: guardar una secuencia por tipo de día (más exacto, p. ej. si de verdad una ruta salta una parada el domingo, pero cambia el formato de la red y las apps publicadas no lo leerían). Límite: si una variante solo de domingo salta una parada, el domingo la app la mostrará como parada.

## 2026-12-20 · Izquierda/derecha en los trasbordos
- Contexto: el dueño pidió decir a qué lado caminar al bajarse («uno se baja recto por la puerta y ahí mira a qué lado»).
- Decisión: en estaciones de troncal la puerta está a la izquierda del bus ⇒ lo que queda adelante del bus queda a la derecha (`exitTurn`).
- Descartado: «hacia adelante/atrás» (menos natural); decirlo en portales (plataformas mal ubicadas en el GTFS) o al cruzar al otro lado (depende de dónde esté el puente, que no se conoce).
- Riesgo: si una estación tiene vagones mal ubicados en el GTFS, el lado sale al revés.

## 2026-12-23 · Paraderos al andén con una lista fija, aplicada al publicar
- **Contexto**: el GTFS pone muchos paraderos del SITP en la línea central de la vía (2.676 de 7.482, comparando con las vías de OpenStreetMap).
- **Decisión**: una lista fija (`tools/data/paraderos-anden.json`, 2.390 paraderos) generada con `tools/paraderos-anden.ts` y aplicada solo al publicar la red. Cada fila guarda dónde la tenía el GTFS: si TransMilenio la mueve, deja de aplicarse sola. Se saltan los dudosos (buses en los dos sentidos, o ya a la izquierda del trazado).
- **Descartado**: calcularlo cada día en el workflow (bajar ~17 MB de mapa base diario y más piezas que pueden fallar) o meterlo en las apps (+120 KB y solo con versión nueva). Costo: la lista envejece; volver a generarla si el GTFS cambia mucho.

## 2026-12-26 · TransMilenio o SITP en el mapa y en «Cómo llegar»
- **Contexto**: el dueño: «uno dice me toca en TransMilenio o en SITP; el dual generalmente uno dice que es un SITP». La app oficial dice «Solo TransMilenio / Solo TransMiZonal».
- **Decisión**: `ServiceGroup` (`transmilenio` = troncal + cable; `sitp` = zonal, dual, alimentador, otro) en `packages/domain/src/transit/system.ts`. Filtro del mapa y elección de «Cómo llegar» con tres opciones (Todos / TransMilenio / SITP), una sola a la vez. Con «Solo TransMilenio» los duales valen de estación a estación (como antes con TransMilenio sin Dual). Las fichas dicen el detalle: «SITP · Dual».
- **Descartado**: «TransMiZonal» (nombre oficial, pero nadie lo dice así, es largo y un alimentador no es zonal; además evita parecer copia de la app oficial); interruptores que se prenden y apagan (se podía quedar con todo apagado y no se entiende qué falta); quitar el color propio de cada bus (se conserva para quien quiera distinguir un alimentador).

## 2026-12-22 · Solo trasbordos, sin buses compartidos (por ahora)
- **Contexto**: el dueño encendió el servidor `viajes` para aprender de los trasbordos, con el reloj cada hora (no cada 20 s) y sin avisos.
- **Decisión**: la app envía solo los trasbordos (`shareLive: false`); el mismo interruptor de Más ya no habla de compartir el bus.
- **Descartado**: dejar que envíe la posición del bus cada 20 s: con el reloj cada hora nadie la vería y cada envío gasta una invocación de Supabase (≈180 por hora por persona).

## 2026-12-21 · Brújula del trasbordo: flecha solo si el GPS es confiable
- **Contexto**: idea del dueño: al bajarte, una flecha hacia el vagón del siguiente bus, como el haz de tu punto en el mapa.
- **Decisión**: la flecha sale solo en trasbordos (no en el primer bus), con la distancia, y se esconde si la precisión del GPS es peor que 30 m o que la distancia al vagón (dentro de las estaciones el GPS falla); la ubicación fina y la brújula se piden solo mientras se ve ese paso.
- **Descartado**: mostrarla siempre (con el GPS bajo techo apuntaría al lado equivocado: peor que no mostrar nada) y ponerla en la web (Safari pide permiso aparte para la brújula y casi nadie sigue un viaje en la web).

## 2026-12-21 · El 3D se apaga solo al alejarse (no un botón que haya que apagar)
- **Contexto**: el dueño pidió que el 3D «aparezca hasta el acercamiento donde justo los buses se vuelven 3D». El botón ya salía solo de cerca, pero si el 3D quedaba encendido y se alejaba el mapa, todo seguía inclinado con buses planos.
- **Decisión**: el 3D es una preferencia que se recuerda; lo que se ve depende del acercamiento (`deep3d`: entra a 16,5 y sale por debajo de 16, para que no parpadee). Al alejarse, el mapa se endereza solo; al acercarse, se vuelve a inclinar. El cambio se aplica al terminar el gesto (en la web en `moveend`; en la app `onRegionDidChange`), no en medio del pellizco.
- **Descartado**: apagar la preferencia al alejarse (habría que volver a tocar el botón cada vez) e inclinar durante el pellizco (pelea con los dedos).

## 2026-12-21 · No salir de TransMilenio a mitad del viaje
- Contexto: el plan proponía bajarse en Castellana y caminar a San Martín (otra estación): eso es pagar otro pasaje.
- Decisión: prohibido caminar entre dos estaciones distintas. Salir a un zonal o dual de la calle queda solo si no hay opción dentro del sistema que llegue a lo sumo 20 min después, y se avisa «pagas otro pasaje».
- Descartado: prohibir también todo trasbordo estación → paradero (dejaría sin viaje a barrios sin troncal); dejarlo solo como peso en el orden (la opción de adentro a veces ni se calculaba).
- Riesgo: estaciones unidas por dentro con nombres distintos en el GTFS (se trataron Campiña/La Campiña y Av. 1 de Mayo); si aparece otra, agregarla a `trunkStationKey`.

## 2026-12-21 · Caminata real (calles) para elegir la parada en «Cómo llegar»
- Contexto: se elegía la parada midiendo en línea recta; una estación al otro lado de la avenida salía «más cerca» que el portal.
- Decisión: antes de planear se bajan las calles alrededor del origen y el destino (espera máx. ~1,2 s) y se mide a pie a todas las paradas cercanas en una sola búsqueda. Nunca se usa menos que la línea recta; si una parada no se alcanza por calles (interiores de portales mal unidos en OpenStreetMap) se usa la estimación de siempre.
- Descartado: medir por calles también los trasbordos (son dentro de estaciones; ya tienen su regla y ahora lo aprendido); esperar siempre las calles (sin señal y sin copia el plan saldría tarde).
- Costo: hasta ~1 s más la primera vez en una zona (luego quedan guardadas).

## 2026-12-21 · Aprender de los trasbordos con datos anónimos de todos
- Contexto: el dueño pidió que la app aprenda de los viajes «con datos anónimos de todos».
- Decisión: primer paso solo con trasbordos (segundos caminando y lado al salir), porque es lo que más falla y no tiene otra fuente. El teléfono calcula todo y envía 4 datos sin coordenadas ni hora; el servidor guarda solo el día (para borrar a los 90 días) y publica medianas; la app exige ≥5 datos y ≥75 % de acuerdo en el lado. Mismo permiso que compartir el bus (encendido por defecto, se apaga en Más) para no sumar otra pregunta.
- Descartado: enviar el recorrido completo (más preciso pero es una trayectoria de la persona); aprender solo en el teléfono de cada uno (no sirve a quien hace el trasbordo por primera vez); permiso aparte (otra pregunta más).
- Riesgo: datos falsos de alguien malintencionado (la mediana y los mínimos lo frenan); GPS impreciso dentro de estaciones (se ignoran puntos de >30 m de precisión).

## 2026-12-26 · Dónde y qué guardar del historial de buses
- Contexto: el dueño quiere un histórico de 6–12 meses, sin duplicar datos ni sumar infraestructura, y dio prioridad a los pasos por parada sobre los puntos GPS.
- Decisión: guardar **viajes con sus pasos** para siempre y las observaciones originales 400 días (al principio iban a ser 30 y ya proyectadas; el dueño pidió no perder nada que no se pueda reconstruir, porque quiere aprender semáforos y movilidad con ellas). Van como archivos de borradores de versión de GitHub: gratis, privados, se agregan sin reescribir.
- Descartado: Postgres (500 MB del plan gratis se llenarían en días; no hace falta consultarlo en vivo); almacenamiento de Supabase (1 GB gratis y sus descargas cuentan en los 5 GB del mes); ramas de git (obligan a volver a subir todo y son públicas).
- Costo/riesgo: GitHub no garantiza este uso; los archivos son `.gz` comunes y se pueden mudar a otro almacén cuando haga falta. Guardar una copia aparte de vez en cuando.
- `hop-stats` sigue igual: cuando el historial tenga unas semanas, sus tiempos se pueden sacar de ahí y apagar ese proceso (fase 5).

## 2026-12-26 · «También te sirve»: solo buses en vivo a la misma parada de bajada
- **Contexto**: un usuario pidió que en el trasbordo se mencionen otros buses que también le sirven, con tiempos.
- **Decisión**: comparar por la hora en que te deja, no por cuál pasa primero; solo buses reportando, máximo dos; solo si te deja igual (menos de 1 min de diferencia) o antes (precisión del dueño); si el tuyo pasó lleno y no te subiste, se compara con el siguiente de tu ruta; en otro vagón solo si ganas 1 min o más y con 30 s de margen para alcanzarlo. Sonido solo si ganas 3 min o más, una vez por tramo y si el mismo bus sale mejor en dos cálculos seguidos.
- **Descartado**: recalcular todo el viaje con otra bajada (más lento y confuso de pie en la estación; se deja para después) y ofrecer rutas por horario programado (no se sabe cuál conviene).
