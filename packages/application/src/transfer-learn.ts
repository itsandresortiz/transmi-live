import type { GeoPoint } from "@transmi/domain";
import { hav } from "./eta";
import { alongOf, type RideLeg, type StopRef } from "./planner";

/**
 * Aprender de los trasbordos reales (idea del dueño, 2026-12-21). Mientras alguien sigue un viaje con trasbordo, su teléfono mira, desde
 * que se baja del bus hasta que llega a la parada del siguiente: cuántos segundos caminó y hacia qué lado salió (adelante del bus = derecha,
 * como en `exitTurn`). Solo eso se envía, sin coordenadas ni nada de la persona: { a: parada de bajada, b: parada de subida, w: segundos,
 * s: +1 derecha / −1 izquierda }. El servidor junta los de todos y la red publicada los trae de vuelta (`learnedTransfers`).
 */
export interface TransferObservation { a: string; b: string; w?: number; s?: 1 | -1 }
export interface TrackFix extends GeoPoint { t: number }

/** Cerca de la parada del siguiente bus: ya llegaste (el GPS en una estación se corre unos metros). */
const AT_STOP_M = 20;
/** Para saber el lado: el primer punto ya a ≥12 m de donde te bajaste, dentro de los primeros 90 s, y que se haya movido más a lo largo de la
 *  estación (adelante/atrás) que de través. */
const SIDE_MIN_M = 12, SIDE_WINDOW_S = 90;

/**
 * `prev`: el bus del que te bajaste; `next`: la parada del siguiente; `alightAt`: cuándo te bajaste (s); `track`: tus ubicaciones desde
 * ahí (s, en orden). Devuelve null si no hay nada creíble que enviar.
 */
export function observeTransfer(prev: RideLeg, next: StopRef, alightAt: number, track: readonly TrackFix[]): TransferObservation | null {
  if (prev.alight.id === next.id) return null;                       // mismo vagón: no hay caminata que aprender
  const out: TransferObservation = { a: prev.alight.id, b: next.id };
  const arrived = track.find((f) => f.t >= alightAt && hav(f, next.position) <= AT_STOP_M);
  if (arrived) {
    const w = Math.round(arrived.t - alightAt);
    if (w >= 5 && w <= 900) out.w = w;
  }
  const first = track.find((f) => f.t >= alightAt && f.t - alightAt <= SIDE_WINDOW_S && hav(f, prev.alight.position) >= SIDE_MIN_M);
  if (first) {
    const a = alongOf(prev, first);
    if (a && Math.abs(a.along) >= 8 && Math.abs(a.along) >= a.across) out.s = a.along > 0 ? 1 : -1;
  }
  return out.w != null || out.s != null ? out : null;
}
