/** Raíz de composición de la app móvil: aquí (y solo aquí) se conectan los puertos con sus adaptadores.
 *  Es el mismo dominio y la misma aplicación que la web; cambian los adaptadores (sin Web Workers ni caché del navegador). */
import { cachedBytes } from "./offline";
import { gunzipSync } from "fflate";
import { LiveDataService, type NetworkSourcePort, TransitState } from "@transmi/application";
import { type CompactNetworkDto, GtfsLiteNetworkSource, type NetworkDto, ProxyLiveFeed, buildNetwork, expandNetwork } from "@transmi/infrastructure";
import { CONFIG } from "./config";
import { nowMs, updateClockOffset } from "./clock";

export { CONFIG };

export const transit = new TransitState();

const feed = new ProxyLiveFeed({ primaryBase: CONFIG.proxyUrl, fallbackBase: CONFIG.dataBase, onClock: updateClockOffset, waitSeconds: 20 });
export const liveData = new LiveDataService(feed, transit, { now: nowMs });
/** Las rutas cambian una vez al día: se usa la copia del teléfono si tiene menos de 12 h (abre al instante y sin gastar ~17 MB de datos) y, sin conexión, la que haya. */
const cachedGtfs = (async (url: RequestInfo | URL) => {
  const hit = await cachedBytes(String(url), "gtfs-lite.zip", 12 * 3_600_000, 45_000);
  const data = hit?.data;
  return { ok: !!data, status: data ? 200 : 503, arrayBuffer: async () => (data ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : new ArrayBuffer(0)) } as unknown as Response;
}) as typeof fetch;
const zipSource = new GtfsLiteNetworkSource({ url: `${CONFIG.dataBase}gtfs-lite.zip`, fetchFn: cachedGtfs });
/** Deja pasar un cuadro de la pantalla entre dos pasos pesados. */
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));
/** Primero la red ya procesada (`network.json.gz`, ~2 MB: la arma el workflow «GTFS diario»): el teléfono solo la descomprime y la lee, sin procesar 50 MB de tablas.
 *  Es lo que más pesa al abrir, sobre todo en teléfonos modestos. Si no está o falla, se usa el GTFS reducido como antes. */
/** Si se abrió con una copia vencida de la red (ver `cachedBytes`), aquí avisa cuando la nueva quedó guardada: el arranque la vuelve a cargar. */
let newer: Promise<Uint8Array | null> | null = null;
export const networkNewer = () => newer;
export const networkSource: NetworkSourcePort = {
  async load() {
    newer = null;
    try {
      // formato compacto (la mitad de peso y más rápido de leer); si aún no está publicado, el de siempre.
      // Una copia de hasta 3 días se usa al instante y la del día se baja por detrás (antes, cada mañana se esperaba la descarga al abrir)
      const hit2 = await cachedBytes(`${CONFIG.dataBase}network2.json.gz`, "network2.json.gz", 12 * 3_600_000, 10_000, 3 * 86_400_000);      // espera corta: sin señal y sin copia de este, se sigue con la copia del de siempre
      if (hit2?.fresh) newer = hit2.fresh;
      if (hit2) {
        // en pasos, soltando el hilo entre cada uno (~50–80 ms cada paso en un teléfono modesto): la pantalla sigue respondiendo y
        // pintándose mientras se arma la red, en vez de quedarse congelada ~½ s de una sola vez al abrir
        const raw = gunzipSync(hit2.data); await breathe();
        const dto = JSON.parse(new TextDecoder().decode(raw)) as CompactNetworkDto; await breathe();
        if (dto.v === 2 && dto.shapes?.length && dto.stops?.length) { const ex = expandNetwork(dto); await breathe(); return buildNetwork(ex); }
      }
    } catch { /* se intenta con el formato de siempre */ }
    try {
      const hit = await cachedBytes(`${CONFIG.dataBase}network.json.gz`, "network.json.gz", 12 * 3_600_000, 30_000);
      if (hit) {
        const dto = JSON.parse(new TextDecoder().decode(gunzipSync(hit.data))) as NetworkDto & { v?: number };
        if (dto.v === 1 && dto.shapes?.length && dto.stops?.length) return buildNetwork(dto);
      }
    } catch { /* se intenta con el GTFS reducido */ }
    return zipSource.load();
  },
};
