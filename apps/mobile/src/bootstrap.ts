import { AppState } from "react-native";
import { prepareNetworkInSlices, trunkStations } from "@transmi/application";
import { gunzipSync } from "fflate";
import { onLockedFixes } from "./tripLocation";
import { CONFIG, liveData, networkNewer, networkSource, transit } from "./composition-root";
import { isDemo } from "./demo";
import { cachedBytes } from "./offline";
import { refreshMessages } from "./messages";
import { startSharedRides } from "./shareRide";

/** Hermes (el motor de JavaScript del teléfono) no trae DecompressionStream: los archivos .gz se abren con fflate. */
async function gz<T>(url: string, name: string, onNewer?: (d: T) => void): Promise<T | null> {
  const read = (b: Uint8Array) => JSON.parse(new TextDecoder().decode(gunzipSync(b))) as T;
  try {
    // los horarios cambian poco: copia del teléfono si tiene menos de 6 h y, sin conexión, la que haya. Con `onNewer`, una copia de hasta
    // 2 días se usa al instante y la nueva se aplica cuando termina de bajar (no se espera la descarga para abrir)
    const hit = await cachedBytes(url, name, 6 * 3_600_000, 20_000, onNewer ? 2 * 86_400_000 : 0);
    if (hit?.fresh && onNewer) void hit.fresh.then((b) => { if (b) { try { onNewer(read(b)); } catch { /* se queda la copia */ } } });
    return hit ? read(hit.data) : null;
  } catch { return null; }
}

let started = false;
const POLL_MS = 10_000;

/** Arranca la carga de rutas y horarios y el ciclo de datos en vivo. Se puede llamar varias veces: solo la primera hace algo. */
export function startData(): () => void {
  if (started) return () => undefined;
  started = true;
  const hourNow = () => Math.floor(Date.now() / 3_600_000);

  // rutas y horarios: si no cargan (primera apertura sin señal y sin copia guardada), se reintenta con espera creciente y al volver a la app,
  // hasta que lleguen; antes se intentaba una sola vez y la app quedaba en «Cargando rutas…» hasta cerrarla
  let haveNet = false, haveEnds = false, haveDeps = false, loading = false, wait = 15_000, retry: ReturnType<typeof setTimeout> | undefined, loadedAt = 0;
  const loadStatic = async () => {
    if (loading || (haveNet && haveEnds && haveDeps)) return;
    loading = true; clearTimeout(retry);
    await Promise.all([
      haveNet ? null : networkSource.load().then((n) => {
        transit.setNetwork(n); haveNet = true;
        // las estaciones de la troncal (las pide el mapa al dibujar; ~40 ms): se arman ya, en su propio turno, y no dentro del primer dibujo
        setTimeout(() => { try { trunkStations(transit); } catch { /* el mapa las arma después */ } }, 0);
        // lo que el primer lote de buses necesita de cada recorrido, en trozos cortos entre cuadros (si no, la app se congela al llegar ese lote)
        prepareNetworkInSlices(transit, (next) => { setTimeout(next, 0); }, 6);
        // se abrió con la copia de ayer: cuando termine de bajar la del día (cierres temporales, cambios de rutas), se carga esa
        void networkNewer()?.then((b) => { if (b) reloadNet(); });
      }).catch(() => undefined),
      haveEnds ? null : gz<Parameters<typeof transit.setServiceEnds>[0]>(`${CONFIG.scheduleBase}service-ends.json.gz?t=${hourNow()}`, "service-ends.json.gz", (d) => transit.setServiceEnds(d)).then((d) => { if (d) { transit.setServiceEnds(d); haveEnds = true; } }),
      haveDeps ? null : gz<Parameters<typeof transit.setDepartures>[0]>(`${CONFIG.scheduleBase}departures.json.gz?t=${hourNow()}`, "departures.json.gz", (d) => transit.setDepartures(d)).then((d) => { if (d) { transit.setDepartures(d); haveDeps = true; } }),
    ]);
    loading = false;
    if (haveNet && haveEnds && haveDeps) loadedAt = Date.now();
    if (!(haveNet && haveEnds && haveDeps) && started) { retry = setTimeout(() => void loadStatic(), wait); wait = Math.min(wait * 2, 5 * 60_000); }
  };
  let netRetry: ReturnType<typeof setTimeout> | undefined;
  // vuelve a cargar la red (la nueva ya quedó guardada en el teléfono); si justo se está cargando algo, espera un momento
  const reloadNet = () => { if (!started) return; if (loading) { netRetry = setTimeout(reloadNet, 2000); return; } haveNet = false; void loadStatic(); };
  void loadStatic();
  // tiempos reales por tramo (~0,5 MB): opcionales y sin apuro; se leen unos segundos después para no frenar la apertura
  const loadHops = () => {
    void gz<unknown>(`${CONFIG.hopBase}profile.json.gz?t=${hourNow()}`, "hop-profile.json.gz").then((d) => { if (d) transit.hopProfile.load(d); });
    // semáforos medidos y lo que dicen los buses de ellos: la espera solo se suma si los buses la confirman (ver signal-eta.ts)
    const j = (u: string) => fetch(`${u}?t=${hourNow()}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    void Promise.all([j(`${CONFIG.signalsUrl}`), j(`${CONFIG.signalLearningUrl}`)]).then(([m, l]) => { if (m && l) transit.signalWaits.load(m, l); });
    void j(CONFIG.footprintsUrl).then((d) => { if (d) transit.signalWaits.loadFootprints(d); });
  };
  const hops = setTimeout(loadHops, 4000);
  // iOS puede tener la app suspendida días: al volver a ella tras más de 12 h se cargan de nuevo la red del día (con sus cierres temporales),
  // los horarios y los tiempos aprendidos (antes solo se leían al abrirla de cero y, p. ej., un cierre ya vencido seguía en «Cómo llegar»)
  const refreshIfOld = () => { if (loadedAt && Date.now() - loadedAt > 12 * 3_600_000) { haveNet = haveEnds = haveDeps = false; loadedAt = 0; void loadStatic(); loadHops(); } };

  const poll = () => { if (AppState.currentState === "active" && !isDemo()) void liveData.refresh().catch(() => undefined); };      // en demostración no se piden datos reales (se mezclarían)
  poll();
  const timer = setInterval(poll, POLL_MS);
  // siguiendo un viaje con el teléfono bloqueado: los buses se piden una vez por minuto, para que los avisos sigan al bus de verdad sin gastar tantos datos
  let lockedAt = 0;
  const unlock = onLockedFixes(() => {
    if (isDemo() || Date.now() - lockedAt < 60_000) return;
    lockedAt = Date.now();
    void liveData.refresh().catch(() => undefined);
  });
  void refreshMessages();
  const msgTimer = setInterval(() => { if (AppState.currentState === "active") void refreshMessages(); }, 120_000);
  const sub = AppState.addEventListener("change", (s) => { if (s !== "active") return; refreshIfOld(); void loadStatic(); void refreshMessages(); if (!isDemo()) void liveData.refresh(true).catch(() => undefined); });
  // posiciones que comparte la gente que va en un bus (apagado mientras el servidor no esté configurado)
  const stopShared = startSharedRides();
  return () => { clearTimeout(hops); clearTimeout(netRetry); clearInterval(timer); clearInterval(msgTimer); clearTimeout(retry); sub.remove(); unlock(); stopShared(); started = false; };
}
