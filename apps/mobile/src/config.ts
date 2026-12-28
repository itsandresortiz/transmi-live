export const CONFIG = {
  /** Función de Supabase que lee TransMilenio (ver supabase/functions/tm). */
  proxyUrl: "https://kmefztxxhipjowgcfxds.supabase.co/functions/v1/rapid-responder",
  /** Copia de respaldo y GTFS reducido, publicados por GitHub Actions en la rama live-data. */
  dataBase: "https://raw.githubusercontent.com/itsandresortiz/transmi-live/live-data/",
  /** Horarios resumidos, publicados cada día por GitHub Actions. */
  /** Mensajes del dueño (accidentes, manifestaciones…): un archivo que se edita a mano en la raíz del repositorio. */
  messagesUrl: "https://raw.githubusercontent.com/itsandresortiz/transmi-live/main/mensajes.json",
  scheduleBase: "https://raw.githubusercontent.com/itsandresortiz/transmi-live/schedule-data/",
  /** Tiempos reales entre paradas por hora del día (los aprende el workflow «hop-stats»). */
  hopBase: "https://raw.githubusercontent.com/itsandresortiz/transmi-live/hop-stats/",
  /** Semáforos medidos a mano y lo que los buses dicen de ellos (para sumar su espera a las llegadas, solo si los buses la confirman). */
  signalsUrl: "https://raw.githubusercontent.com/itsandresortiz/transmi-live/main/tools/data/mediciones-semaforos.json",
  signalLearningUrl: "https://raw.githubusercontent.com/itsandresortiz/transmi-live/signal-stats/aprendizaje.json",
  /** Huellas de los semáforos no medidos, sacadas de los buses detenidos (se usan solo si el archivo dice `use: true`). */
  footprintsUrl: "https://raw.githubusercontent.com/itsandresortiz/transmi-live/signal-stats/huellas.json",
  /** Árboles de verdad para la vista 3D, por celdas (los publica el workflow «Árboles para el mapa 3D», ver tools/arboles.ts). Si la rama
   *  aún no existe, el mapa siembra árboles dentro de los parques y ya. */
  treesBase: "https://raw.githubusercontent.com/itsandresortiz/transmi-live/arboles/",
  /** Edificios de Catastro de Bogotá para la vista 3D, por celdas (los publica el workflow «Árboles y edificios para el mapa 3D», ver
   *  tools/edificios.ts). Si la rama aún no existe, siguen los edificios del mapa base. */
  buildingsBase: "https://raw.githubusercontent.com/itsandresortiz/transmi-live/edificios/",
  /** Lugares de Bogotá para buscar destinos (Catastro y negocios de Overture Maps; los publica el workflow «Lugares para el buscador», ver
   *  tools/lugares.ts). Sin él, el buscador sigue con estaciones, paradas y OpenStreetMap. */
  placesUrl: "https://raw.githubusercontent.com/itsandresortiz/transmi-live/lugares/lugares2.json.gz",
  /** Solo los de Catastro (formato anterior): respaldo si el de arriba no se puede bajar o abrir. */
  placesOldUrl: "https://raw.githubusercontent.com/itsandresortiz/transmi-live/lugares/lugares.json",
  /** Calles para caminar en «Cómo llegar», por celdas (las publica el workflow «Calles para caminar», ver tools/calles-peatonales.ts).
   *  Sin ellas, las caminatas se dibujan en línea recta como antes. */
  streetsBase: "https://raw.githubusercontent.com/itsandresortiz/transmi-live/calles/",
  /** Buscador oficial de direcciones de Catastro Bogotá («Calle 72 # 10-34» → el predio exacto). */
  catastroGeocoder: "https://catalogopmb.catastrobogota.gov.co/PMBWeb/web/geocodificador2?cmd=geocodificar&query=",
  /** Función de Supabase «viajes» (avisos del viaje que se corrigen con la app cerrada y posiciones compartidas). `null` = APAGADO:
   *  los avisos son solo del teléfono, como siempre. Se enciende cuando el dueño la despliegue (ver supabase/LEEME-avisos.md); los avisos
   *  remotos además necesitan compilar con TM_PUSH=1. Ejemplo: "https://<proyecto>.supabase.co/functions/v1/viajes". */
  ridesUrl: "https://kmefztxxhipjowgcfxds.supabase.co/functions/v1/viajes" as string | null,
  /** Enviar por dónde va tu bus cada 20 s (buses compartidos). APAGADO (2026-12-22): el dueño encendió solo el aprendizaje de los trasbordos,
   *  con el reloj del servidor cada hora; sin el reloj cada 20 s nadie vería esas posiciones y cada envío gastaría una invocación.
   *  Encender junto con `sharedRidesUrl` cuando el reloj corra cada 20 s (ver supabase/LEEME-avisos.md, paso 6). */
  shareLive: false,
  /** Posiciones compartidas vigentes (archivo público que publica la función «viajes»). `null` = apagado (no se pide nada). */
  sharedRidesUrl: null as string | null,
} as const;
