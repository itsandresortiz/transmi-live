import { type Route, type Stop, stopDoorOf } from "@transmi/domain";
import type { UpcomingBus, UpcomingRoute } from "./queries";
import { clockOfDay } from "./next-service";
import { stopTagOf } from "./text-format";
import type { TransitState } from "./transit-state";

/**
 * El tablero de una estación o portal: cada vagón (o plataforma) con sus rutas y en cuánto llega cada una; el elegido se abre ahí mismo.
 * Lo usan la app y la web: aquí están las cuentas y los textos, para que las dos digan lo mismo.
 */

/** El bus más próximo de cada ruta (el 7 puede venir por dos recorridos: cuenta el que llega antes). */
export function soonestByRoute(list: readonly UpcomingRoute[]): Map<string, UpcomingBus> {
  const out = new Map<string, UpcomingBus>();
  for (const u of list) {
    const b = u.buses[0], old = out.get(u.route.shortName);
    if (b && (!old || b.etaAt < old.etaAt)) out.set(u.route.shortName, b);
  }
  return out;
}

/** El último reporte del bus ya tiene más de minuto y medio: su hora puede variar (va con «≈» y más tenue). */
export const staleBus = (b: UpcomingBus | undefined, nowSec: number): boolean => !!b?.vehicle && nowSec - b.vehicle.reportedAt > 90;

/** Minutos cortos: «4 min», «llegando» si le falta menos de uno, «por salir» si espera en la plataforma. */
export const boardEta = (b: UpcomingBus, nowSec: number): string => (b.stopsAway === 0 ? "por salir" : b.etaAt - nowSec < 60 ? "llegando" : `${Math.round((b.etaAt - nowSec) / 60)} min`);

/** Debajo del destino, solo lo que ayuda a decidir: «aprox. · luego en 12 min». A cuántas paradas viene se ve al tocar la ruta. */
export function arrivalNote(r: UpcomingRoute, nowSec: number): string {
  const first = r.buses[0], next = r.buses[1];
  if (!first) return "";
  if (first.stopsAway === 0) return "en la plataforma";   // «por salir» ya se lee a la derecha
  const wait = next ? Math.round((next.etaAt - nowSec) / 60) : 0;
  return [first.official ? "" : "aprox.", next ? `luego en ${next.etaAt - nowSec < 60 ? "menos de 1" : wait}\u00a0min` : ""].filter(Boolean).join(" · ");
}

/** Las rutas de un vagón, cada nombre una sola vez y siempre en el mismo orden (para encontrarlas de un vistazo). */
export function boardRoutes(routes: readonly Route[]): Route[] {
  const seen = new Set<string>();
  return routes.filter((r) => !seen.has(r.shortName) && !!seen.add(r.shortName)).sort((a, b) => a.shortName.localeCompare(b.shortName, "es", { numeric: true }));
}

/** Cuántas rutas se ven de un paradero cerrado: en uno con 18 rutas, todas a la vez no se leían (el dueño, 2026-12-29). */
export const BOARD_NEXT = 4;
/** Las que llegan primero a un paradero; si no hay tantas con bus en camino, se completa con las demás. */
export function boardNext(routes: readonly Route[], next: ReadonlyMap<string, UpcomingBus> | undefined, n: number = BOARD_NEXT): Route[] {
  const at = (r: Route) => next?.get(r.shortName)?.etaAt ?? Infinity;
  return [...routes].sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b))).slice(0, n);
}

/** «3 vagones», «8 plataformas»: un vagón con dos puntos de parada (uno por costado) cuenta una vez. */
export function stationPlaces(state: TransitState, stops: readonly Stop[]): { count: string; pick: string } {
  const tags = stops.map((s) => stopTagOf(state.labelOf(s)));
  const n = new Set(stops.map((s, i) => tags[i] || s.id)).size;
  const [one, many, pick] = tags[0]?.startsWith("Plataforma") ? ["plataforma", "plataformas", "Elige tu plataforma"] : tags[0]?.startsWith("Vagón") ? ["vagón", "vagones", "Elige tu vagón"] : ["paradero", "paraderos", "Elige tu paradero"];
  return { count: `${n} ${n === 1 ? one : many}`, pick };
}

/** La puerta de cada parada («Puerta 1 o 5»), solo donde el vagón sale más de una vez: ahí es lo que las distingue. */
export function stationDoors(state: TransitState, stops: readonly Stop[]): Map<string, string> {
  const tag = (s: Stop) => stopTagOf(state.labelOf(s)), times = new Map<string, number>();
  for (const s of stops) times.set(tag(s), (times.get(tag(s)) ?? 0) + 1);
  return new Map(stops.filter((s) => times.get(tag(s))! > 1).map((s) => [s.id, stopDoorOf(s.name)]));
}

/** Una ruta que para aquí y no trae bus ahora. */
export interface QuietRoute {
  route: Route; headsign: string; key: string; state?: string;
  /** Próximas horas según el horario (segundos del día); la primera es `next`. */
  next?: number; times?: number[]; every?: number; inMin?: number;
  lastStart?: number; firstStart?: number; nextFirst?: number;
}

/** Las demás rutas que paran aquí aunque no tengan bus en camino (`skip`: «ruta|sentido» de las que sí): primero las que pasan antes según el horario. */
export function quietRoutesAt(state: TransitState, stopId: string, skip: ReadonlySet<string>, nowMs: number): QuietRoute[] {
  const day = state.serviceEnds.dayAt(nowMs);
  const times = new Map<string, number[]>();
  if (state.departures.size) for (const p of state.departures.nextAt(stopId, day.type, day.secs, 3)) if (p.times[0] != null) times.set(`${p.routeId}|${p.direction}`, p.times.slice(0, 3));
  const seen = new Set<string>(), out: QuietRoute[] = [];
  for (const [routeId, shapes] of state.network.shapes) {
    const route = state.routeById(routeId);
    if (!route) continue;
    for (const sh of shapes) {
      const key = `${routeId}|${sh.direction}`;
      if (!sh.stopIds.includes(stopId) || skip.has(key)) continue;
      const dup = `${route.shortName}|${sh.headsign}`;
      if (seen.has(dup)) continue;
      seen.add(dup);
      const st = state.routeStatus(routeId, nowMs), next = times.get(key)?.[0];
      out.push({
        route, headsign: sh.headsign, key, state: st?.state, next, times: times.get(key), inMin: next != null ? Math.round((next - day.secs) / 60) : undefined,
        every: state.departures.headwayAt(routeId, day.type, day.secs), nextFirst: st?.nextFirstStart,
        lastStart: st?.state === "ended" ? st.lastStart : undefined, firstStart: st?.state === "before" ? st.firstStart : undefined,
      });
    }
  }
  const rank = (x: QuietRoute) => (x.state === "ended" || x.state === "before" ? 1 : 0);
  return out.sort((a, b) => rank(a) - rank(b) || (a.next ?? Infinity) - (b.next ?? Infinity) || a.route.shortName.localeCompare(b.route.shortName, "es", { numeric: true })).slice(0, 40);
}

/** Lo justo de una ruta sin bus: la hora según el horario, o que no hay. */
export const quietNote = (x: QuietRoute, down: boolean): string =>
  x.state === "ended" ? "Terminó por hoy" : x.state === "before" ? (x.firstStart != null ? `Primer bus ${clockOfDay(x.firstStart)}` : "Aún no empieza")
    : x.next != null ? `Programado · ${clockOfDay(x.next)}` : down ? "Sin horario publicado" : "Sin bus por ahora";
