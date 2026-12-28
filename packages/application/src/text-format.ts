import { type Stop, type StopLabel, stopLabelText } from "@transmi/domain";
import type { Leg, RideLeg, TransferPoint, WalkLeg } from "./planner";
import type { TransitState } from "./transit-state";

/**
 * Textos de tiempos, distancias y paradas que muestran la web y la app. Antes cada una tenía su copia (`format.ts`, `stopname.ts`,
 * `planner/format.ts`) y una se arreglaba sin la otra (p. ej. la hora con segundos de la app no forzaba la hora de Bogotá).
 */

const TZ = "America/Bogota";
/** «3:05:12 p. m.» en hora de Bogotá aunque el aparato esté en otra zona. */
export const clock = (sec: number) => new Date(sec * 1000).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: TZ });
export function ago(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}
export function untilText(arrivalAt: number | undefined, nowSec: number): string {
  if (arrivalAt == null) return "—";
  const s = Math.round(arrivalAt - nowSec);
  return s <= 0 ? "llegando" : s < 3600 ? `en ${ago(s)}` : clock(arrivalAt);
}
/** «llegando», «45 s», «3 min 20 s». */
export function etaText(at: number, nowSec: number): string {
  const s = Math.round(at - nowSec);
  return s <= 15 ? "llegando" : s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}
export const stopsAwayText = (n: number) => (n <= 0 ? "en la plataforma, por salir" : n <= 1 ? "su próxima parada" : `a ${n - 1} ${n - 1 === 1 ? "parada" : "paradas"}`);
/** Versión corta para espacios chicos: «45 s», «9 min», «3 h». */
export function agoShort(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h`;
}

/* ---------- paradas ---------- */

/** «Toberín · vagón 2», «Portal Norte · T1» o el nombre solo. */
export const stopTextOf = (state: TransitState, stop: Stop | undefined, fallback = ""): string => (stop ? stopLabelText(state.labelOf(stop)) : fallback);
/** Solo la etiqueta corta: «Vagón 2», «Plataforma T1» o nada. */
export function stopTagOf(label: StopLabel | undefined): string {
  return label?.wagon ? `Vagón ${label.wagon}` : label?.platform ? `Plataforma ${label.platform}` : "";
}
/** «Estación» (troncal, con vagones), «Portal» (plataformas) o «Parada». */
export function stopKindOf(label: StopLabel | undefined): "Estación" | "Portal" | "Parada" {
  return label?.wagon ? "Estación" : label?.platform ? "Portal" : "Parada";
}
/** Código de la parada sin el sufijo interno «_TM» («304B00_TM» → «304B00»). */
export const stopCode = (stop: Stop | undefined): string => (stop?.code ?? "").replace(/_TM$/i, "");

/* ---------- «Cómo llegar» ---------- */

export const mins = (s: number) => Math.max(1, Math.round(s / 60));
/** «menos de 1 min», «12 min», «1 h 05 min». */
export function durText(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 1) return "menos de 1 min";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${String(r).padStart(2, "0")} min` : `${h} h`;
}
/** «3:05 p. m.» en hora de Bogotá. */
export const hm = (sec: number) => new Date(sec * 1000).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit", timeZone: TZ });
/** «450 m», «1,2 km». */
export const metersText = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1).replace(".", ",")} km` : `${Math.round(m / 10) * 10} m`);
export const transfersText = (n: number) => (n <= 0 ? "Sin trasbordos" : n === 1 ? "1 trasbordo" : `${n} trasbordos`);
export const isRide = (l: Leg): l is RideLeg => l.kind === "ride";
export const isWalk = (l: Leg): l is WalkLeg => l.kind === "walk";

/** Trasbordo, dicho igual en «Cómo llegar» y en el viaje que sigues: «Trasbordo en NQS - Calle 75» y «Del vagón 2 al vagón 1 · camina 1 min (50 m) · toma el B12». */
export const transferTitle = (t: TransferPoint) => `Trasbordo en ${t.boardStation !== t.station ? `${t.station} → ${t.boardStation}` : t.station}`;
/** El título cuando justo antes ya se dijo dónde te bajas: no se repite la estación, solo qué bus sigue. */
export const transferNext = (t: TransferPoint) => (t.boardStation !== t.station ? transferTitle(t) : `Toma el ${t.toRoute}`);
/** «Av. Suba - Calle 116 · vagón 2» → la estación y, aparte, «Vagón 2» (vacío en un paradero de la calle). */
export function stopParts(name: string): { station: string; wagon: string } {
  const i = name.lastIndexOf(" · "), w = i > 0 ? name.slice(i + 3) : "";
  return { station: i > 0 ? name.slice(0, i) : name, wagon: w.charAt(0).toUpperCase() + w.slice(1) };
}
/** Con `withRoute` en falso no termina en «toma el G30» (ya lo dice el título, ver `transferNext`). */
export function transferDetail(t: TransferPoint, withRoute = true): string {
  const f = t.fromWagon, g = t.toWagon, other = t.boardStation !== t.station;
  // «Quédate» solo si de verdad es la misma parada; en otra estación se dice cuál; al otro lado, «del otro lado»
  const wagons = !f || !g ? "" : t.same ? `Quédate en el ${f}` : other ? `Del ${f} de ${t.station} al ${g} de ${t.boardStation}`
    : t.cross ? (f === g ? `Al ${g} del otro lado` : `Del ${f} al ${g}, al otro lado`) : f === g ? (t.turn ? `En el ${f}` : `Quédate en el ${f}`) : `Del ${f} al ${g}`;
  // de una estación a otra (caminata larga) el puente es parte del camino: se dice la caminata
  const walk = other && t.meters > 150 ? `camina ${durText(t.seconds)} (${metersText(t.meters)})` : t.cross === "bridge" ? `sube al puente y cruza (${durText(t.seconds)})` : t.cross === "side" ? `pasa al otro costado (${durText(t.seconds)})`
    : t.turn && !other ? `sal a la ${t.turn === "left" ? "izquierda" : "derecha"} y camina ${durText(t.seconds)} (${metersText(t.meters)})`
    : t.meters > 20 ? `camina ${durText(t.seconds)} (${metersText(t.meters)})` : "";
  const d = [wagons, t.exit ? "sales de la estación (pagas otro pasaje)" : "", walk, withRoute ? `toma el ${t.toRoute}` : ""].filter(Boolean).join(" · ");
  if (!d && t.same) return "En la misma parada";
  return d.charAt(0).toUpperCase() + d.slice(1);
}
