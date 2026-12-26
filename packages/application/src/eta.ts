import { RoadPath, type RouteShape, type Vehicle, toWorld } from "@transmi/domain";
import { DEFAULT_SECONDS_PER_STOP } from "./travel-times";
import type { TransitState } from "./transit-state";

/** Velocidad entre paradas (m/s): casi no pesa frente al tiempo que se pierde en cada parada. */
const CRUISE_MPS = 18;
const DETOUR_FACTOR = 1.15;   // la calle es más larga que la línea recta entre paradas
/** Tiempo medio por parada de cada sistema (valor de partida; la app lo aprende por ruta). */
export const SECONDS_PER_STOP = DEFAULT_SECONDS_PER_STOP;

/** Qué tan cerca de la primera parada de su recorrido debe estar un bus para contarlo como «en la plataforma, por salir». */
export const AT_ORIGIN_M = 200;

export function hav(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Estima cuántos segundos tarda un bus en ir de la parada `from` a la parada `to` de su recorrido.
 *  Calibrado con lotes reales: el tiempo lo domina el número de paradas, no la distancia ni la velocidad del momento. */
export function estimateTravelSeconds(state: TransitState, v: Vehicle, stopIds: readonly string[], from: number, to: number, nowMs = Date.now()): number {
  let meters = 0;
  for (let i = from; i < to; i++) {
    const a = state.stopById(stopIds[i]), b = state.stopById(stopIds[i + 1]);
    if (a && b) meters += hav(a.position, b.position) * DETOUR_FACTOR;
  }
  return meters / CRUISE_MPS + (to - from) * state.travelTimes.secondsPerStop(v.routeId, v.system, nowMs);
}

/** El trazado de una ruta y a cuántos metros del inicio queda cada una de sus paradas (se calcula una vez por recorrido). */
interface ShapeStops { path: RoadPath; s: number[] }
const shapeCache = new WeakMap<RouteShape, ShapeStops | null>();
export function shapeStops(state: TransitState, shape: RouteShape): ShapeStops | null {
  let c = shapeCache.get(shape);
  if (c !== undefined) return c;
  c = null;
  if (shape.points.length >= 2) {
    const path = new RoadPath(shape.points), s: number[] = [];
    let last = 0, ok = true;
    for (const id of shape.stopIds) {
      const p = state.stopById(id)?.position;
      const hit = p ? path.projectAfter(toWorld(p), last, 120) : null;      // en orden: la primera pasada cercana después de la parada anterior
      if (!hit) { ok = false; break; }
      last = Math.max(last, hit.s);            // las paradas van en orden a lo largo del recorrido
      s.push(last);
    }
    if (ok) c = { path, s };
  }
  shapeCache.set(shape, c);
  return c;
}

/** Cuándo llegará el bus a la parada `to` de su recorrido (segundos desde 1970).
 *
 *  La parada que informa TransMilenio es la **última a la que llegó**. Con eso y la posición del bus se calcula:
 *  1. cuánto del tramo hacia la siguiente parada ya recorrió (por su posición sobre el trazado de la ruta),
 *  2. lo que falta de ese tramo, más el tiempo típico de cada tramo que queda hasta `to`,
 *  3. todo contado desde el momento del reporte de posición.
 *  Medido con lotes reales, usar la posición baja el error mediano de 44–57 s a 34–37 s frente a contar solo desde la hora de llegada
 *  a la última parada (que queda como respaldo cuando el bus no se puede ubicar sobre su trazado). */
export function arrivalAtIndex(state: TransitState, v: Vehicle, shape: RouteShape, lastIndex: number, to: number, nowMs = Date.now()): number {
  const { eta, remaining } = rawArrival(state, v, shape, lastIndex, to, nowMs), now = nowMs / 1000;
  // si el bus va más lento que lo esperado el cálculo ya quedó en el pasado: no se sabe cuándo llega, pero no es «ya»; se supone que le falta una parte del tramo
  return eta > now + 3 ? eta : now + Math.max(10, 0.3 * remaining);
}

/** La hora de llegada para una cuenta regresiva en pantalla: `arrivalAtIndex`, pero si la nueva estimación es algo más tarde que lo
 *  que ya se mostraba, la cuenta se detiene en vez de subir (ver eta-hold.ts). Es la misma memoria de las listas de una parada
 *  (`upcomingAtStop`): el mismo bus a la misma parada dice lo mismo en la ficha del bus, la de la ruta y la de la parada.
 *  Los avisos programados deben usar `arrivalAtIndex` (la hora sin detener). */
export function shownArrival(state: TransitState, v: Vehicle, shape: RouteShape, lastIndex: number, to: number, nowMs = Date.now(), key = v.id): number {
  return state.etaHold.smooth(key, shape.stopIds[to] ?? `#${to}`, arrivalAtIndex(state, v, shape, lastIndex, to, nowMs), nowMs / 1000);
}

/** Cuánto tiene que haberse vencido la cuenta a una parada para dar por hecho que el bus ya pasó por ella.
 *  Medido el 2026-11-11 con 73.989 casos de buses a una parada de distancia (el dato llega con ~1 min de edad): si la cuenta no ha vencido,
 *  el bus ya había pasado en el 7 % de los casos; vencida hace 0–30 s, 34 %; 30–60 s, 59 %; 60–120 s, 77 %. Antes se mostraban todos
 *  como «llegando», y de esos la mitad ya se había ido. */
export const PASSED_AFTER_S = 60;

/** Hora de llegada para las listas de una parada, o `null` si lo más probable es que el bus ya pasó por ella. */
export function arrivalOrPassed(state: TransitState, v: Vehicle, shape: RouteShape, lastIndex: number, to: number, nowMs = Date.now()): number | null {
  const { eta, remaining } = rawArrival(state, v, shape, lastIndex, to, nowMs), now = nowMs / 1000;
  if (eta < now - PASSED_AFTER_S) return null;
  return eta > now + 3 ? eta : now + Math.max(10, 0.3 * remaining);
}

/** La cuenta sin retoques: puede dar una hora que ya pasó (el bus ya debió llegar a esa parada según el cálculo). */
export function rawArrival(state: TransitState, v: Vehicle, shape: RouteShape, lastIndex: number, to: number, nowMs = Date.now()): { eta: number; remaining: number } {
  const stopIds = shape.stopIds;
  // cada tramo: lo que tardan de verdad los buses en él a esta hora (si se sabe), si no el valor fijo
  const hop = (i: number) => state.hopProfile.seconds(shape, i, nowMs, estimateTravelSeconds(state, v, stopIds, i, i + 1, nowMs));
  let eta: number;
  let remaining = 0;
  for (let i = lastIndex; i < to; i++) remaining += hop(i);

  const info = shapeStops(state, shape);
  const bus = info ? info.path.project(v.world, 0, 0, 120) : null;
  const sa = info?.s[lastIndex], sb = info?.s[lastIndex + 1];
  if (info && bus && sa != null && sb != null && sb - sa > 15 && bus.s >= sa - 80 && bus.s <= sb + 80) {
    const f = Math.min(1, Math.max(0, (bus.s - sa) / (sb - sa)));        // fracción del tramo ya recorrida
    remaining -= hop(lastIndex) * f;
    eta = v.reportedAt + remaining;
    if (state.hopProfile.apply && state.hopProfile.size) eta += state.hopProfile.extraAt(nowMs, to - lastIndex);      // corrección del sesgo medido: aparte la próxima parada, por franja si se sabe (ver HOP_SPLIT_NEXT)
    // semáforos medidos que los buses confirman (ver signal-eta.ts): si llega en rojo, se suma lo que le falta al rojo. Solo a 1–3 paradas,
    // donde la hora a la que llega al semáforo se conoce bien
    const st = info.s[to];
    if (state.signalWaits.size && st != null && to - lastIndex <= 3) {
      const t0 = v.reportedAt, span = Math.max(1, st - bus.s), dur = eta - t0;
      eta += state.signalWaits.waitAlong(info.path, bus.s, st, (s) => t0 + dur * ((s - bus.s) / span));
    }
  } else {
    // respaldo: desde la hora real a la que llegó a su última parada
    const tu = v.tripId ? state.tripUpdates.get(v.tripId) : undefined;
    // solo si el dato del viaje es reciente (≤10 min frente al reporte del bus, como en `delayOf`) y no promete llegar después del
    // reporte: TransMilenio los manda con horas de atraso (~3,5 h) y con uno viejo el bus «ya había pasado» paradas que no ha pasado
    const fresh = tu?.reportedAt != null && v.reportedAt - tu.reportedAt <= 600;
    const at = fresh && tu?.nextStop && tu.nextStop.stopId === v.lastStopId ? tu.nextStop.arrivalAt : undefined;
    const reached = at != null && at <= v.reportedAt + 60 && v.reportedAt - at <= 3600 ? at : undefined;
    eta = (reached ?? v.reportedAt) + remaining;
  }
  return { eta, remaining };
}

/** La parada a la que va el bus **ahora**, para mostrar. La posición llega con cerca de un minuto de atraso (así la publica TransMilenio desde
 *  nov. 2026) y entre dos paradas un bus tarda más o menos eso: la «siguiente» según el reporte muchas veces ya quedó atrás y la pantalla
 *  decía «llegando» en casi todos los buses. Si la cuenta a una parada ya venció, se pasa a la que sigue (máximo `MAX_SKIP` paradas). */
const MAX_SKIP = 3;
export function displayNextIndex(state: TransitState, v: Vehicle, shape: RouteShape, lastIndex: number, nowMs = Date.now()): number {
  const now = nowMs / 1000, last = shape.stopIds.length - 1;
  let j = lastIndex + 1;
  for (let n = 0; n < MAX_SKIP && j < last && rawArrival(state, v, shape, lastIndex, j, nowMs).eta < now - 5; n++) j++;
  return j;
}

/** Las horas de llegada de un bus a las paradas que le quedan, para la línea de paradas de la ficha de su ruta.
 *  - Empieza en la parada a la que va **ahora** (`displayNextIndex`): las que ya debió pasar se marcan como pasadas en vez de decir
 *    «10 s» (el reporte llega con ~1 min de atraso y antes varias paradas ya pasadas salían «llegando» y luego desaparecían de golpe).
 *  - Una parada más lejos nunca dice menos tiempo que la anterior (con la cuenta detenida de una y no de otra, la 3.ª podía decir 5 s y
 *    la 2.ª 20 s). Medido el 2026-11-28 con 34 lotes reales: ver tools/etatimeline.ts. */
export function busStopTimes(state: TransitState, v: Vehicle, shape: RouteShape, lastIndex: number, nowMs = Date.now(), max = 80): { nextIndex: number; at: Map<number, number> } {
  const nextIndex = displayNextIndex(state, v, shape, lastIndex, nowMs), at = new Map<number, number>();
  let prev = 0;
  for (let i = nextIndex; i < shape.stopIds.length && i < nextIndex + max; i++) {
    const t = Math.max(shownArrival(state, v, shape, lastIndex, i, nowMs), prev ? prev + MIN_GAP_S : 0);
    at.set(i, t); prev = t;
  }
  return { nextIndex, at };
}
/** Lo mínimo que se muestra entre una parada y la siguiente del mismo bus. */
const MIN_GAP_S = 15;
