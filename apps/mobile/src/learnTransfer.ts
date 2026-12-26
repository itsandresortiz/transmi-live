import * as Location from "expo-location";
import { observeTransfer, type Itinerary, type RideLeg, type TrackFix } from "@transmi/application";
import { CONFIG } from "./config";
import { useShareRides } from "./shareRide";
import { onLockedFixes } from "./tripLocation";

/**
 * Aprender de los trasbordos de todos (2026-12-21, pedido del dueño: «con datos anónimos de todos»). Mientras sigues un viaje con
 * trasbordo, desde que te bajas del bus hasta que llegas a la parada del siguiente, se mira tu ubicación con más detalle (cada ~3 m) SOLO en
 * el teléfono. Al terminar se envía un único dato: { parada donde te bajaste, parada donde subiste, segundos que caminaste, lado al que
 * saliste }. Sin coordenadas, sin hora, sin identificador del teléfono. Con el mismo permiso de «Ayudar a mejorar el mapa».
 * Si el servidor está apagado (`CONFIG.ridesUrl` en `null`) no se mira nada ni se envía nada.
 */
const MAX_S = 15 * 60;

interface Watch { prev: RideLeg; next: RideLeg; nextIdx: number; at: number; track: TrackFix[]; sub?: Location.LocationSubscription; unlock?: () => void; done: boolean }
let cur: Watch | null = null;

const enabled = (): boolean => !!CONFIG.ridesUrl && useShareRides.getState().on;

function close(send: boolean): void {
  const w = cur;
  if (!w) return;
  cur = null;
  w.done = true;
  w.sub?.remove();
  w.unlock?.();
  if (!send || !enabled()) return;
  const obs = observeTransfer(w.prev, w.next.board, w.at, [...w.track].sort((p, q) => p.t - q.t));
  if (!obs) return;
  void fetch(`${CONFIG.ridesUrl}/aprender`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(obs) }).catch(() => undefined);
}

/**
 * Llamar en cada vuelta del vigilante del viaje con el paso anterior y el nuevo. Empieza a mirar al dejar un tramo en bus que tiene otro
 * bus después (te bajaste para trasbordar) y termina al subir al siguiente, al pasar 15 min o si el viaje cambia.
 */
export function watchTransfer(it: Itinerary | null, prevLeg: number, prevPhase: string, leg: number, phase: string): void {
  if (!it) { close(false); return; }
  const nowS = Date.now() / 1000;
  if (cur) {
    if (cur.done) cur = null;
    else if (leg > cur.nextIdx || (leg === cur.nextIdx && phase === "ride") || phase === "done") { close(true); }
    else if (nowS - cur.at > MAX_S) close(true);
  }
  if (cur || !enabled()) return;
  const was = it.legs[prevLeg];
  if (!(was?.kind === "ride" && prevPhase === "ride" && leg > prevLeg)) return;
  let nextIdx = -1;
  for (let i = prevLeg + 1; i < it.legs.length; i++) if (it.legs[i]!.kind === "ride") { nextIdx = i; break; }
  if (nextIdx < 0) return;
  const next = it.legs[nextIdx] as RideLeg;
  const w: Watch = { prev: was, next, nextIdx, at: nowS, track: [], done: false };
  cur = w;
  // con el teléfono bloqueado (casi todos caminan así) la ubicación llega por aquí; sin esto no se medía ningún trasbordo
  w.unlock = onLockedFixes((fixes) => { for (const f of fixes) if ((f.accuracy ?? 0) <= 30) w.track.push({ lat: f.lat, lon: f.lon, t: f.at / 1000 }); });
  void (async () => {
    try {
      const perm = await Location.getForegroundPermissionsAsync();
      if (!perm.granted || w.done) return;
      const sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 3 }, (p) => {
        if ((p.coords.accuracy ?? 0) > 30) return;          // dentro de una estación el GPS a veces se corre mucho: esos puntos no sirven
        w.track.push({ lat: p.coords.latitude, lon: p.coords.longitude, t: p.timestamp / 1000 });
      });
      if (w.done) sub.remove(); else w.sub = sub;
    } catch { /* sin ubicación: no se aprende nada de este trasbordo */ }
  })();
}
