# 06 · Convenciones y preferencias del dueño

## Idioma y tono
- **Todo texto de usuario en español colombiano, sin jerga**: nada de «feed», «batch», «fallback», «render», «token». Decir «datos en vivo», «lote», «copia de respaldo».
- Nombre del producto: **«TransMi LIVE»**.
- Con el dueño: responder en español, claro y breve; resumen de qué se hizo y qué probar. Los pasos de terminal van **en bloques de código separados, uno por comando o grupo corto**, sin prompt `$`. Preferir pocos pasos y decir qué debería verse al terminar.
- No pedir nunca llaves ni secretos en el chat (ver «Seguridad»). Si hace falta una credencial, decir dónde se guarda (en el Mac del dueño) y no pegarla.
- Ser honesto sobre lo no verificado: decir «no lo pude probar en un teléfono» cuando sea el caso; no afirmar que algo funciona sin haberlo comprobado.

## Reglas de datos mostrados (producto)
- **Nunca presentar un dato viejo como en vivo.** La regla vive en `liveLevel()` (`packages/application`): si no llega nada reciente: «Sin datos en vivo por ahora» sin sugerir que no hay servicio; si llegan pocos buses pero con dato reciente (madrugada): «En vivo · N buses a esta hora»; si hay buses pero el dato tiene >5 min: «Datos con retraso» (`FeedStatus`).
- De noche (11 p. m.–4:30 a. m.; domingos desde las 10 p. m.), si no llegan datos recientes se dice **«Servicio finalizado por hoy»** (`liveDownText`), no «Sin datos en vivo» ni «Datos con retraso»: al dueño esas palabras le suenan a falla de la app.
- Cada tiempo de llegada indica si es en vivo o aproximado/programado; los tiempos en vivo llevan **segundos** (cuenta regresiva `3:05`) cuando el contexto lo permite.
- Los buses conservan el **color de su sistema**: troncal rojo, dual morado, alimentador verde, zonal azul, otro gris. Excepción (2026-12-03, pedido del dueño: «que salgan como se ven en la calle»): los zonales de rutas C (`isYellowZonal`) se dibujan **amarillos** y los duales **rojos con el frente gris en diagonal** (2026-12-04); solo cambia el dibujo del bus: la línea de la ruta y su insignia conservan el color de su sistema (azul o morado). Usar `busColorOf`/`busRoofOf`/`busSpriteOf` (app) y `busColor`/`busRoof` (web), no `SYSTEM_COLOR[v.system]`, para pintar un bus. Las troncales/duales llevan el color de su línea (A, B, C…) en recuadros y estaciones.
- Una parada debe listar **todas** las rutas que paran ahí aunque no tengan bus acercándose (con horario programado si existe), y el tiempo del bus más cercano.
- Los horarios programados se rotulan como programados, no como buses en vivo.

## Código
- TypeScript estricto. Dominio/aplicación puros y con pruebas (Vitest, `packages/*/test` y `test/`); toda lógica de tránsito nueva va a `packages/*`, no a las pantallas.
- Comentarios y mensajes de commit **en español**, explicando el porqué. El nombre del modelo aparece **solo** en los trailers de atribución (abajo), nunca en código, comentarios, títulos ni cuerpos de commit.
- Ordenar nombres de ruta con `byRouteName` (o `routeRank` si son miles de listas), no con `a.localeCompare(b, "es", { numeric: true })`: en el motor de la app crea un comparador por llamada y congela la pantalla.
- No duplicar formatos ni reglas entre web y app: compartir en `packages/*` (textos de tiempos, paradas y «Cómo llegar» en `packages/application/src/text-format.ts`; `format.ts`/`stopname.ts` de cada app solo lo reexportan).
- App: **no usar `formSheet`** (en iOS 27.2 con listas se ve en negro); todas las ventanas son `modal` con encabezado nativo y la X nativa (`CloseToolbar`). Un `card` empujado sobre un `modal` queda detrás: toda ventana que se abra desde otra debe ser `modal`.
- App/mapa: no cambiar `mapStyle` en caliente: el mapa se vuelve a montar con `key` al cambiar de apariencia.
- App/mapa: **cada tipo de capa y propiedad de estilo nueva se revisa contra el código nativo de las dos plataformas** (`ios/components/layer/style/MLRNStyle.m` y `android/.../MLRNStyleFactory.kt` de @maplibre/maplibre-react-native, y el tipo que pide MapLibre nativo): un tipo distinto (un color donde se espera una lista) **cierra la app al abrir** y no lo detecta `tsc` ni `expo export`. La lista revisada está en `test/mobile-map-safety.test.ts`. Prohibido `hillshade` (cerró la 1.1.0).
- Mapa: en 3D, toda capa plana nueva (línea o relleno) va **debajo** de edificios, árboles y estaciones con volumen. En la app, con `beforeId={UNDER_3D}`; en la web, la baja sola `layFlatUnder3D`. Si no, se pinta encima de los árboles.
- Mapa (web y app): `["zoom"]` solo puede ir como entrada de un `step`/`interpolate` **de arriba del todo**; dentro de `*`, `match`, etc. la capa no se dibuja (en la web se pierde sin cerrar nada; en la app puede cerrarla). Tras tocar estilos de la web, abrirla con Playwright y mirar la consola.
- Mapa: todo `iconTranslate`/`textTranslate`/`circleTranslate` lleva su `…TranslateAnchor: "viewport"`; por defecto el corrimiento gira con el mapa y lo que iba alineado se desordena (2026-12-29).
- App/mapa: todo `camera.easeTo` lleva `easing` («linear» para seguir algo, «ease» para un gesto): sin él, en Android la cámara salta.
- App/mapa: para inclinar la cámara usar `tiltTo` (de `TransitMap`), no `easeTo({ pitch })` suelto: en iPhone inclinar cambia el acercamiento si no se compensa.
- App/mapa: mientras la cámara vuela (`flyTo`, `fit`) no se le da otra orden (enderezar el 3D, etc.): la cancela a medio camino. Ver `flyUntil` en `TransitMap.tsx`.
- App: ubicación que se pide sola (al enfocar una pantalla o cada cierto tiempo) va con `locateQuietly()` y los `watchPositionAsync` con `mayShowUserSettingsDialog: false`; `locateMe()` solo cuando la persona hizo algo (en Android abre una ventana del sistema si la ubicación está apagada).
- App: los relojes de una animación larga (no los adornos) llevan `reduceMotion: ReduceMotion.Never`; si no, con «Reducir movimiento» saltan al final.
- El destino de una ruta se saca con `shapeToward` (hoy el GTFS no trae `headsign` en ninguna) y el de una pasada del horario con `passHeadsign`; el sentido del horario es el código de su primera parada, no «0»/«1».
- App/mapa: **no agregar ni quitar capas en caliente** (cierra la app): capas siempre montadas, cambiar `visibility`. No pasar un solo punto a `fitBounds` (cierra la app): usar `flyTo`.
- App: efectos de cristal solo sobre contenido (mapa); sobre el mapa usar `Glass scheme="light"` (significa «sobre el mapa»: sigue al mapa claro u oscuro) y los colores de `useOnMap()` para el texto, nunca `#111114` fijo. Botones principales: `PrimaryButton`. Cerrar = **X** (icono), no la palabra «Cerrar».
- Swift: no escribir en una misma condición `a < b, c > d` (se interpreta como genérico y no compila): calcular cada comparación en una variable.
- App: las tarjetas grandes con mucho texto que se pueden tocar usan `<Tap still>` (se atenúan); el rebote de encogerse deja las letras borrosas un instante en bloques grandes.
- Android: no usar `transformOrigin` junto con `perspective` (Android gira sobre el centro): ver `groundStyles` en `RideScene.tsx`. Las ventanas en Android llevan `AppHeader` (se pone solo desde `_layout.tsx`); no usar el encabezado blanco del sistema.
- Android: las sombras se ponen con `lift(y, desenfoque, opacidad)` de `theme.ts` junto a las de iPhone (las de iPhone no existen en Android; no usar `elevation` para tarjetas, da una sombra dura).
- App: un tiempo con segundos dentro de una lista que se recalcula cada 5 s va con `<Eta at=… />` (su propio reloj de 1 s), no con `etaText(…, now)` del reloj lento. Los tiempos que corren usan el efecto de rodillo (`RollingText` en la app, `Rolling` en la web), no fundidos.
- App: un efecto que lanza una animación no debe depender del estado que él mismo cambia (p. ej. `phase`): al cambiarlo, React limpia el efecto y cancela sus esperas (así se quedó trabada la pantalla de arranque el 2026-12-18). Usar una marca `useRef` y limpiar solo al desmontar.
- App: lo que se abre y se cierra usa `foldLayout` (frena suave), no `smoothLayout`: el resorte en bloques anidados rebota feo (el dueño, 2026-12-29).
- Mapa: el tamaño del bus plano sale de `BUS_FLAT_SCALE` (web y app); no poner tamaños sueltos.
- App: movimiento de listas con `enterRow(i)` (entrada en cascada) y `smoothLayout` (reacomodo con resorte) de `kit.tsx`; toques con `tick()` (iPhone y Android), no `Haptics.selectionAsync()` suelto. Web: clase `vk` en el contenedor y las filas `.row`/`.tcard` entran solas en cascada.
- App: el modelo visual es la pantalla del viaje iniciado (`app/trip.tsx`), la preferida del dueño (2026-12-26): rótulo pequeño en rojo, dato grande, estado en píldora teñida, línea de tiempo del color de la ruta. No cambiarla sin que lo pida. Listas: filas agrupadas con `ListRow`/`ListHead`, no una tarjeta por fila; mientras carga, `Skeleton`.
- App: los tramos de un viaje se muestran con la tira de `TripBar` (a pie 8 › 599 › BA900), no con barras de bloques (el dueño, 2026-12-26).
- App: para ver las pantallas sin teléfono se pueden armar con esbuild + `react-native-web` en una carpeta temporal (mapa, navegación y animaciones reemplazados por piezas falsas) y tomar capturas con Playwright; no instalar nada de eso en `apps/mobile`.
- App: interruptores con `Toggle` (de `kit.tsx`), no con `Switch` directo (en iOS 26 queda descentrado).
- Texto que no cabe (`Marquee`, app y web): corre solo hacia la izquierda como una cinta, nunca de ida y vuelta (el dueño, 2026-12-21: «al rebotar no se lee»).
- Mapa: el 3D solo se ve desde el acercamiento en que los buses tienen volumen (`deep3d`); no volver a dejar todo inclinado con buses planos de lejos. El botón 3D sale solo cuando todo ya tiene volumen (pedido del dueño, 2026-12-22): si se baja el zoom de alguna pieza 3D, la prueba de `map-volumes` lo avisa.
- App: las filas que se deslizan de lado deben llegar a los bordes de la pantalla (`marginHorizontal` negativo + `paddingHorizontal` en el contenido); si no, las fichas se recortan en seco en el margen.
- App: nada pesado en el primer instante tras abrir (la carga de datos arranca con un pequeño retraso en `_layout.tsx`): si se ocupa el hilo antes del primer cuadro, la pantalla de arranque no se pinta y se ve negro.
- App: pantallas ocultas no deben repintarse (`useTransitVersion`/`useNow` ya dependen de `useIsFocused`); no calcular cosas pesadas en cada segundo.
- Todo aprendizaje o estimación nueva entra primero en `tools/learning-registry.ts` (hipótesis o prueba) y se enciende solo con `learningOn`; tras cambiarlo, `npx tsx tools/learning-registry.ts`. Orden obligatorio (dueño, 2026-12-26): recopilar, experimentar, validar con datos que no se usaron para aprender y pedir su sí; una cantidad de datos nunca activa nada sola. Cada comprobación va en `checks` con fecha y números.
- No tocar el motor de movimiento para «inventar» paradas cuando el bus no trae ninguna.
- Pruebas deben pasar **sin** `apps/mobile/node_modules` (así corre CI).
- Código nativo de los módulos (`apps/mobile/modules/*/android`, `*/ios`) **va en git**: el `.gitignore` de la app solo ignora `/android/` y `/ios/` de la raíz (los que genera `expo prebuild`). Antes del 2026-11-24 la regla `android/` tapaba los módulos.

## Diseño / UI
- Lugares del buscador: no editar los archivos publicados; las reglas de limpieza y las clases están en `tools/lugares-mezcla.ts` (con prueba), los sitios y nombres puestos a mano en `tools/data/lugares-extra.json` (nombre que usa el propio sitio, dirección comprobada; `replaces` quita las copias a menos de 250 m) y la búsqueda en `packages/application/src/places.ts`. Los mapas base se cambian en `tools/map-styles.py` (los cuatro JSON deben quedar iguales de a dos).
- **Poca información por pantalla** (dueño, 2026-12-27: «muy Apple design, tampoco llenar de tanta info al usuario»): no repetir un dato en dos sitios, nada de rayitas ni subtítulos de relleno; el detalle aparece al tocar. La frase completa va en la etiqueta para VoiceOver.
- Títulos grandes (`type.hero`, `type.largeTitle`; en la web `.dcard h2`, `.sh h2`) en la **letra ancha** `TMWide-ExtraBold` (Archivo Expanded ExtraBold, OFL). Todo lo demás, letra del sistema; los números grandes usan `type.number`. No ponerle `fontWeight` a un texto con la letra ancha.
- Apariencia tipo app de Apple (el dueño lo recalca: «diseño muy premium tipo Apple», 2026-12-18): tipografía del sistema, Liquid Glass, esquinas continuas, hápticos suaves, animaciones con muelles, cuidado con el margen superior bajo el encabezado nativo (`contentInsetAdjustmentBehavior="automatic"`).
- **Curvas concéntricas**: cuando una forma redondeada contiene otra pegada a su borde, radio exterior = radio interior + margen (p. ej. pista 28 con margen 8 y burbuja 20). No meter una píldora dentro de una tarjeta de esquinas distintas con poco margen.
- Sin emojis en la interfaz: usar símbolos del sistema (`SymbolView`) con el color que corresponda.
- Respetar accesibilidad: «Reducir movimiento» (sin animaciones largas), contraste, texto grande, etiquetas para VoiceOver. Hay una prueba de contraste (`test/mobile-contrast.test.ts`).
- Estaciones y buses se dibujan igual en web y app (código compartido: `station-geometry.ts`, `busTop.ts`). El bus plano y el 3D deben parecer el mismo (si se cambia una pieza en `drawBusArt`, cambiarla en `busVolumes` y `bus-geometry.ts` y volver a correr `npx tsx tools/bus-sprites.ts`, que también saca de ahí el bus de «Voy en este bus»); solo la troncal lleva dos vagones; nada ámbar sobre el techo. Imágenes de la app: `npx tsx tools/bus-sprites.ts`.
- Ideas de rediseño que el dueño quiere explorar (referencias de otra app de trenes): ver `09-open-items.md`.

## Git y entrega
- Rama de trabajo/entrega: **`main`** (se empuja a `main`; no se abren PR a menos que el dueño lo pida). Antes: tests, tipos y `expo export` en verde.
- **Correo de git anónimo** (no el personal del dueño). Cada commit termina con:
  `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` y `Claude-Session: https://claude.ai/code/session_…` (la URL de la sesión actual).
- La memoria (`.claude/`) **sí se sube** a `main` junto con el código (decisión del dueño, 2026-11-10). El repo es público: nunca nombrar ahí repos de terceros, otros proyectos del dueño ni detalles de sus cuentas.
- No lanzar `deploy-web` a mano justo tras un `push` (el `push` ya lo dispara).
- La función de Supabase **no se despliega desde aquí**: el dueño la despliega a mano.
- Las ramas de datos se reescriben a la fuerza; no mezclarlas con `main`.

## Seguridad
- **Nunca** escribir en el repo ni en el chat: llaves de API (`.p8`, `ASC_*` valores), tokens, contraseñas, UDID, correos, números de tarjeta TuLlave ni datos de personas. Solo nombres de variables.
- La lectura de la tarjeta enmascara el número (`maskedReading`) y no se registra.
- No escribir nada en repos de terceros (cualquier repo de referencia es solo lectura; borrar clones locales tras revisarlos). No usar recursos de otros proyectos del dueño.
- No usar APIs privadas ni suplantar a TransMilenio: solo datos abiertos.

## Cómo verificar y cómo reportar
- Mostrar evidencia (salida de tests, conteos con datos reales) en vez de afirmar. Si se mide algo, decir con cuántos lotes/buses.
- Si algo no se pudo comprobar (Swift, iPhone, red bloqueada), decirlo y dejar la instrucción exacta para que el dueño lo compruebe.
