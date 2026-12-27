import { type GeoPoint, RoadPath, type RouteShape, type SystemType, toWorld } from "@transmi/domain";
import { hav } from "./eta";
import type { Itinerary, RideLeg, StopRef, WalkLeg } from "./planner";
import { upcomingAtStop } from "./queries";
import { arrivalAtIndex } from "./eta";
import type { TransitState } from "./transit-state";

/** Guía paso a paso de un viaje de «Cómo llegar»: en qué paso va la persona, qué hacer ahora y qué avisos programar
 *  («ya casi llega tu bus», «prepárate para bajar», «bájate aquí y camina hasta…», «toma el siguiente en el vagón…»).
 *  Es lógica pura: la app le pasa la ubicación (si la hay) y la hora; con la app en segundo plano los avisos salen a la hora estimada. */
export type GuidePhase = "walk" | "wait" | "ride" | "done";
/** `at`: cuándo empezó este paso (s), solo en las caminatas de un trasbordo: para no darlas por hechas en el mismo instante en que te bajas. */
export interface GuideState { leg: number; phase: GuidePhase; at?: number }
export interface GuideAlert { id: string; leg: number; kind: "go" | "board" | "ready" | "off"; at: number; title: string; body: string }
/** `transfer`: el paso es un trasbordo (caminar de un bus a otro, o tomar el siguiente bus justo donde te bajaste): se marca aparte
 *  para que no se confunda con una caminata cualquiera. */
export interface GuideStep { leg: number; kind: "walk" | "ride"; start: number; end: number; title: string; detail: string; transfer?: boolean }
/** Cómo nombrar una parada («Calle 100, vagón 2»): lo decide la app, que conoce vagones y plataformas. */
export type PlaceText = (stop: StopRef) => string;

const NEAR_STOP_M = 70;        // llegó caminando a la parada
const LEFT_STOP_M = 250;       // se alejó de la parada donde esperaba: ya va en el bus
const NEAR_ALIGHT_M = 160;     // el bus está llegando a donde se baja
const GRACE_S = 300;
/** Sin ubicación, el viaje no se da por terminado justo a la hora prevista de llegada (la persona puede ir atrasada, o tener el teléfono
 *  quieto en el bolsillo): se espera esto más. Antes el viaje se cerraba solo a la hora prevista y, al volver a la app, ya no estaba. */
const FINISH_WAIT_S = 900;           // con ubicación, si pasa esto de la hora prevista sin detectar el cambio, se avanza igual

/** Hasta esta distancia del recorrido (entre sus paradas) se considera que sigues en el bus. */
const ON_RIDE_M = 400;
/** Yendo sobre el recorrido, cuánto más tarde de lo previsto se espera antes de dar el tramo por hecho solo por la hora. */
const RIDE_STUCK_S = 1800;
/** Distancia (m) de un punto al recorrido de un tramo en bus, aproximado por los segmentos entre sus paradas. */
function offRide(l: RideLeg, p: GeoPoint): number {
  const pts = [l.board.position, ...(l.between ?? []).map((x) => x.position), l.alight.position];
  const kx = 111_320 * Math.cos((p.lat * Math.PI) / 180), ky = 110_540;
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!, b = pts[i + 1]!;
    const ax = (a.lon - p.lon) * kx, ay = (a.lat - p.lat) * ky, bx = (b.lon - p.lon) * kx, by = (b.lat - p.lat) * ky;
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const t = len > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return pts.length > 1 ? best : hav(p, l.alight.position);
}

/** ¿Vas sobre el recorrido de este bus y ya avanzando en su sentido (más cerca de la parada siguiente a la de subida que esta)? */
function onTheWay(l: RideLeg, p: GeoPoint): boolean {
  const nx = (l.between ?? [])[0]?.position ?? l.alight.position;
  return offRide(l, p) <= ON_RIDE_M && hav(p, nx) < hav(l.board.position, nx);
}

const mins = (s: number) => Math.max(1, Math.round(s / 60));
const dist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1).replace(".", ",")} km` : `${Math.max(10, Math.round(m / 10) * 10)} m`);
const bus = (l: RideLeg) => `${l.shortName}${l.headsign ? ` hacia ${l.headsign}` : ""}`;
const crossText = (w: WalkLeg) => (w.cross === "bridge" ? "sube al puente y cruza al otro lado de la estación" : "pasa al otro costado de la estación");
/** «sal a la derecha y » cuando se sabe hacia qué lado queda el vagón al bajarse (`exitTurn`). */
const turnText = (w: WalkLeg) => (w.turn ? `sal a la ${w.turn === "left" ? "izquierda" : "derecha"} y ` : "");
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const stopsText = (n: number) => `${n} ${n === 1 ? "parada" : "paradas"}`;

/** Hora de inicio y fin de cada tramo (s). Un tramo en bus empieza cuando se llega a esperar y termina al bajarse. */
export function legTimes(it: Itinerary): { start: number; end: number }[] {
  let t = it.departAt;
  return it.legs.map((l) => { const start = t; t = l.kind === "walk" ? t + l.seconds : l.arriveAt; return { start, end: t }; });
}

function enter(it: Itinerary, i: number): GuideState {
  const l = it.legs[i];
  return l ? { leg: i, phase: l.kind === "walk" ? "walk" : "wait" } : { leg: it.legs.length, phase: "done" };
}
export const startGuide = (it: Itinerary): GuideState => enter(it, 0);

/** Avanza la guía. Con ubicación reciente (`here`) manda dónde está la persona; sin ella, la hora prevista (`shift` = atraso o adelanto medido, s). */
export function advanceGuide(it: Itinerary, prev: GuideState, here: GeoPoint | null, nowSec: number, shift = 0): GuideState {
  const times = legTimes(it);
  let s = prev;
  for (let guard = 0; guard < it.legs.length * 2 + 2; guard++) {
    const l = it.legs[s.leg];
    if (!l || s.phase === "done") return { leg: it.legs.length, phase: "done" };
    const last = s.leg === it.legs.length - 1;
    // el viaje no se da por terminado justo a la hora: ni sin ubicación (teléfono en el bolsillo) ni con ella (p. ej. cruzando el puente de un
    // trasbordo más largo de lo previsto); antes, con ubicación, se cerraba 5 min después de la hora prevista y sacaba a la persona del viaje
    const late = (t: number, end = false) => nowSec >= t + shift + (here ? GRACE_S : 0) + (end && last ? FINISH_WAIT_S : 0);
    let next: GuideState | null = null;
    if (l.kind === "walk") {
      // en un trasbordo las dos paradas pueden quedar muy juntas en el mapa (40 m) aunque haya que subir al puente: el paso «cruza»
      // se deja ver un rato (la mitad de lo previsto, hasta 90 s) antes de pasar a «espera el bus»; si no, se saltaba con el bus llegando
      const shown = !here || s.at == null || nowSec - s.at >= Math.min(90, l.seconds / 2);
      if (shown && ((here && hav(here, l.to) <= NEAR_STOP_M) || late(times[s.leg]!.end, true))) next = enter(it, s.leg + 1);
    } else if (s.phase === "wait") {
      // con ubicación y todavía junto a la parada, la hora sola no te sube al bus (puede venir tarde o haberse pasado sin ti)
      const atStop = !!here && hav(here, l.board.position) <= LEFT_STOP_M;
      if (here && hav(here, l.alight.position) <= NEAR_ALIGHT_M && hav(here, l.board.position) > NEAR_ALIGHT_M) next = enter(it, s.leg + 1);
      // y lejos de la parada pero fuera del recorrido de este bus no vas en él (p. ej. seguiste en el bus anterior y te pasaste del trasbordo):
      // se queda esperando, con «¿Se te pasó?», en vez de darte por subido a un bus que no tomaste
      // y además hay que ir hacia donde va ese bus (más cerca de su siguiente parada que la propia parada de subida): ir en otro bus por la
      // misma avenida en sentido contrario no cuenta
      else if (!atStop && (!here || onTheWay(l, here)) && ((here && nowSec >= l.departAt + shift - 120) || late(l.departAt + 30))) next = { leg: s.leg, phase: "ride" };
    } else if (here && hav(here, l.alight.position) <= NEAR_ALIGHT_M) next = enter(it, s.leg + 1);
    // con ubicación y aún sobre el recorrido del bus, la hora sola no te baja: el bus puede ir mucho más lento que lo previsto
    // (antes la guía pasaba al trasbordo y al bus siguiente mientras seguías en el primero). Solo muy tarde, por si el GPS se trabó.
    else if (here && offRide(l, here) <= ON_RIDE_M ? late(l.arriveAt + RIDE_STUCK_S, true) : late(l.arriveAt, true)) next = enter(it, s.leg + 1);
    if (!next) return s;
    // marca de cuándo empezó una caminata de trasbordo (entre dos buses)
    if (next.phase === "walk" && it.legs[next.leg - 1]?.kind === "ride" && it.legs[next.leg + 1]?.kind === "ride") next = { ...next, at: nowSec };
    s = next;
  }
  return s;
}

/** Los pasos del viaje, para listarlos. */
export function guideSteps(it: Itinerary, place: PlaceText): GuideStep[] {
  const times = legTimes(it);
  return it.legs.map((l, i) => {
    const next = it.legs[i + 1], prev = it.legs[i - 1];
    if (l.kind === "walk") {
      // entre dos buses: es el trasbordo, y se dice así (de dónde a dónde), no como una caminata más
      if (prev?.kind === "ride" && next?.kind === "ride")
        return { leg: i, kind: "walk", ...times[i]!, transfer: true, title: `Trasbordo al ${next.shortName}`, detail: l.cross && l.meters <= 150 ? `Bájate en ${place(prev.alight)}, ${crossText(l)} hasta ${place(next.board)} (${mins(l.seconds)} min)` : place(next.board) === place(prev.alight) && l.meters <= 20 ? `En ${place(next.board)}, ahí mismo` : `Bájate en ${place(prev.alight)}${l.turn ? `, ${turnText(l)}` : " y "}camina ${mins(l.seconds)} min (${dist(l.meters)}) hasta ${place(next.board)}` };
      return { leg: i, kind: "walk", ...times[i]!, title: `Camina ${mins(l.seconds)} min hasta ${next?.kind === "ride" ? place(next.board) : l.toName}`, detail: dist(l.meters) };
    }
    return { leg: i, kind: "ride", ...times[i]!, ...(prev?.kind === "ride" ? { transfer: true } : {}), title: `Toma el ${bus(l)}`, detail: `Sube en ${place(l.board)} · ${stopsText(l.stops)} · baja en ${place(l.alight)}` };
  });
}

/** Qué sigue después de bajarse en el tramo `i` (para decirlo en el mismo aviso). */
function after(it: Itinerary, i: number, place: PlaceText): string {
  const a = it.legs[i + 1], b = it.legs[i + 2];
  if (!a) return "Llegaste a tu destino.";
  if (a.kind === "ride") return `Trasbordo: toma el ${bus(a)} en ${place(a.board)}.`;
  if (b?.kind === "ride") {
    // mismo vagón (solo se cruza la plataforma): no se dice «camina hasta» el mismo sitio donde te bajaste
    const here = it.legs[i]?.kind === "ride" ? place((it.legs[i] as RideLeg).alight) : "";
    if (a.cross && a.meters <= 150) return `Trasbordo: ${crossText(a)} hasta ${place(b.board)} (${mins(a.seconds)} min) y toma el ${bus(b)}.`;
    return place(b.board) === here && a.meters <= 20 ? `Trasbordo: ahí mismo toma el ${bus(b)}.` : `Trasbordo: ${turnText(a)}camina ${mins(a.seconds)} min hasta ${place(b.board)} y toma el ${bus(b)}.`;
  }
  return `Camina ${mins(a.seconds)} min (${dist(a.meters)}) hasta tu destino.`;
}

/** Qué hacer ahora mismo. */
export function guideNow(it: Itinerary, s: GuideState, place: PlaceText): { title: string; body: string } {
  const l = it.legs[s.leg], next = it.legs[s.leg + 1];
  if (!l || s.phase === "done") return { title: "Llegaste", body: "Fin del viaje." };
  const prev = it.legs[s.leg - 1];
  if (l.kind === "walk" && prev?.kind === "ride" && next?.kind === "ride")
    return { title: `Trasbordo al ${next.shortName}`, body: l.cross && l.meters <= 150 ? `${cap(crossText(l))} hasta ${place(next.board)} (${mins(l.seconds)} min). Allí tomas el ${bus(next)}.` : place(next.board) === place(prev.alight) && l.meters <= 20 ? `En ${place(next.board)} toma el ${bus(next)}.` : `${cap(turnText(l))}${turnText(l) ? "camina" : "Camina"} ${mins(l.seconds)} min (${dist(l.meters)}) hasta ${place(next.board)}. Allí tomas el ${bus(next)}.` };
  if (l.kind === "walk") return next?.kind === "ride"
    ? { title: `Camina hasta ${place(next.board)}`, body: `${mins(l.seconds)} min (${dist(l.meters)}). Allí tomas el ${bus(next)}.` }
    : { title: "Camina hasta tu destino", body: `${mins(l.seconds)} min (${dist(l.meters)}).` };
  if (s.phase === "wait") return { title: `Espera el ${bus(l)}`, body: `Súbete en ${place(l.board)}. Te bajas en ${place(l.alight)} (${stopsText(l.stops)}).` };
  return { title: `Vas en el ${l.shortName}`, body: `Bájate en ${place(l.alight)}. ${after(it, s.leg, place)}` };
}

/** Avisos del viaje con su hora prevista (s). La app les suma el atraso medido y descarta los de tramos ya hechos. */
export function guideAlerts(it: Itinerary, place: PlaceText): GuideAlert[] {
  const out: GuideAlert[] = [];
  const first = it.legs[0], second = it.legs[1];
  if (first?.kind === "walk" && second?.kind === "ride")
    out.push({ id: "g0-go", leg: 0, kind: "go", at: it.departAt, title: "Hora de salir", body: `Camina ${mins(first.seconds)} min hasta ${place(second.board)} para tomar el ${bus(second)}.` });
  it.legs.forEach((l, i) => {
    if (l.kind !== "ride") return;
    out.push({ id: `g${i}-board`, leg: i, kind: "board", at: l.departAt - 120, title: `Ya casi llega el ${l.shortName}`, body: `Súbete en ${place(l.board)}${l.headsign ? `, hacia ${l.headsign}` : ""}.` });
    out.push({ id: `g${i}-ready`, leg: i, kind: "ready", at: l.arriveAt - Math.min(120, Math.max(45, l.rideSeconds / 3)), title: "Prepárate para bajar", body: `Ya casi llegas a ${place(l.alight)}.` });
    out.push({ id: `g${i}-off`, leg: i, kind: "off", at: l.arriveAt - 15, title: `Bájate aquí: ${place(l.alight)}`, body: after(it, i, place) });
  });
  return out;
}

/** Los avisos que todavía aplican según el paso en que va la persona, ya corridos por el atraso medido. */
export function pendingAlerts(it: Itinerary, s: GuideState, place: PlaceText, shift = 0): GuideAlert[] {
  return guideAlerts(it, place)
    .filter((a) => a.leg > s.leg || (a.leg === s.leg && !(s.phase === "ride" && a.kind === "board") && a.kind !== "go"))
    .map((a) => ({ ...a, at: a.at + shift }));
}

/* ---------- el bus real de cada tramo (para corregir las horas con datos en vivo) ---------- */

/** ¿Ese bus ya pasó por la parada donde te subes? Va en una parada posterior o, si la última es esa misma, ya se alejó de ella. */
export function leftStop(state: TransitState, busId: string | null | undefined, stop: StopRef): boolean {
  const v = busId ? state.fleet.get(busId) : undefined, seq = v ? state.sequenceForDisplay(v) : undefined, i = seq ? seq.shape.stopIds.indexOf(stop.id) : -1;
  return !!v && !!seq && i >= 0 && (seq.index > i || (seq.index === i && hav(v.position, stop.position) > LEFT_M));
}
/** Más allá de esto de la parada, el bus ya arrancó (holgado: en un portal los buses esperan lejos de la plataforma). */
const LEFT_M = 250;

/** Qué bus real corresponde a un tramo. Esperando: el próximo de esa ruta que viene hacia la parada donde se sube.
 *  A bordo: el de esa ruta más cercano a la persona (si hay ubicación y está a menos de 200 m). `keep` es el que ya se venía siguiendo: se conserva mientras siga sirviendo. */
export function busForLeg(state: TransitState, leg: RideLeg, phase: GuidePhase, here: GeoPoint | null, nowSec: number, keep?: string): string | undefined {
  const serves = (id: string | undefined, stopId: string): boolean => {
    const v = id ? state.fleet.get(id) : undefined, seq = v ? state.sequenceForDisplay(v) : undefined;
    return !!v && !!seq && v.routeId === leg.routeId && seq.shape.stopIds.indexOf(stopId, Math.max(0, seq.index)) >= 0;
  };
  if (phase === "ride") {
    if (serves(keep, leg.alight.id)) return keep;
    if (!here) return undefined;
    let best: string | undefined, bestM = 200;
    for (const v of state.fleet.values()) { if (v.routeId !== leg.routeId) continue; const m = hav(here, v.position); if (m < bestM && serves(v.id, leg.alight.id)) { best = v.id; bestM = m; } }
    return best;
  }
  if (phase !== "wait") return undefined;
  if (serves(keep, leg.board.id) && !leftStop(state, keep, leg.board)) return keep;
  if (serves(leg.busId, leg.board.id) && !leftStop(state, leg.busId, leg.board)) return leg.busId;
  const coming = upcomingAtStop(state, leg.board.id, nowSec, 3).filter((u) => u.route.id === leg.routeId).flatMap((u) => u.buses).sort((a, b) => a.etaAt - b.etaAt);
  return coming.find((b) => b.etaAt >= nowSec - 30 && !leftStop(state, b.vehicle.id, leg.board))?.vehicle.id;
}

/** Cuánto se corre el plan según ese bus: su hora real a la parada donde se sube (esperando) o donde se baja (a bordo), menos la prevista. `null` si no se puede calcular. */
export function liveShift(state: TransitState, leg: RideLeg, phase: GuidePhase, busId: string | undefined, nowMs: number): number | null {
  const v = busId ? state.fleet.get(busId) : undefined, seq = v ? state.sequenceForDisplay(v) : undefined;
  if (!v || !seq || (phase !== "wait" && phase !== "ride")) return null;
  const ti = seq.shape.stopIds.indexOf(phase === "ride" ? leg.alight.id : leg.board.id, Math.max(0, seq.index));
  if (ti < 0) return null;
  const eta = arrivalAtIndex(state, v, seq.shape, seq.index, ti, nowMs);
  return eta > 0 ? Math.round(eta - (phase === "ride" ? leg.arriveAt : leg.departAt)) : null;
}

/* ---------- el viaje dibujado en el mapa ---------- */

export interface TripGeoLeg { kind: "walk" | "ride"; leg: number; system?: SystemType; routeId?: string; shortName?: string; line: GeoPoint[] }
export interface TripGeoPoint { kind: "origin" | "board" | "alight" | "dest"; leg: number; position: GeoPoint; name: string }
export interface TripGeo { legs: TripGeoLeg[]; points: TripGeoPoint[] }

const tripPaths = new WeakMap<object, RoadPath>();
/** El recorrido por la calle de un tramo en bus, entre donde se sube y donde se baja. Si el plan ya lo trae se usa; si no (un viaje recuperado tras cerrar la app
 *  no guarda los trazados), se recorta del trazado de la ruta. Como último recurso, la línea recta entre las dos paradas. */
function rideLine(state: TransitState, leg: RideLeg): GeoPoint[] {
  if (leg.line.length > 1) return leg.line;
  for (const shape of state.network.shapes.get(leg.routeId) ?? []) {
    const bi = shape.stopIds.indexOf(leg.board.id), ai = bi >= 0 ? shape.stopIds.indexOf(leg.alight.id, bi + 1) : -1;
    if (ai < 0 || shape.points.length < 2) continue;
    let path = tripPaths.get(shape);
    if (!path) { path = new RoadPath(shape.points); tripPaths.set(shape, path); }
    const h0 = path.project(toWorld(leg.board.position), 0, 0, 150), h1 = h0 ? path.projectAfter(toWorld(leg.alight.position), h0.s, 150) : null;
    if (h0 && h1 && h1.s > h0.s) return path.slice(h0.s, h1.s);
  }
  return [leg.board.position, leg.alight.position];
}

/** Todo el viaje como líneas y puntos para dibujarlo en el mapa: caminatas, cada bus con el recorrido que hace, dónde se sube y se baja, y el destino. */
export function tripGeometry(state: TransitState, it: Itinerary, place: PlaceText): TripGeo {
  const legs: TripGeoLeg[] = [], points: TripGeoPoint[] = [];
  it.legs.forEach((l, i) => {
    if (l.kind === "walk") { legs.push({ kind: "walk", leg: i, line: l.line.length >= 2 ? l.line : [l.from, l.to] }); if (i === 0) points.push({ kind: "origin", leg: i, position: l.from, name: "" }); return; }
    legs.push({ kind: "ride", leg: i, system: l.system, routeId: l.routeId, shortName: l.shortName, line: rideLine(state, l) });
    if (i === 0) points.push({ kind: "origin", leg: i, position: l.board.position, name: "" });
    points.push({ kind: "board", leg: i, position: l.board.position, name: `Sube al ${l.shortName}: ${place(l.board)}` });
    points.push({ kind: "alight", leg: i, position: l.alight.position, name: `Baja: ${place(l.alight)}` });
  });
  const last = it.legs[it.legs.length - 1];
  if (last) points.push({ kind: "dest", leg: it.legs.length - 1, position: last.kind === "walk" ? last.to : last.alight.position, name: "Destino" });
  return { legs, points };
}

/* ---------- de «Seguir este viaje» a «Voy en este bus» ---------- */

/** En qué recorrido de la ruta y desde qué parada va un tramo en bus (el recorrido donde la parada de subida viene antes que la de bajada).
 *  Sirve para seguir ese tramo con el GPS del teléfono cuando el bus no aparece en los datos en vivo. */
export function legShape(state: TransitState, leg: RideLeg): { shapeIndex: number; fromIndex: number } | null {
  const shapes = state.network.shapes.get(leg.routeId) ?? [];
  for (let i = 0; i < shapes.length; i++) {
    const ids = shapes[i]!.stopIds, a = ids.indexOf(leg.board.id);
    if (a >= 0 && ids.indexOf(leg.alight.id, a + 1) > a) return { shapeIndex: i, fromIndex: a };
  }
  return null;
}

/** ¿Es momento de preguntar «¿Ya vas en el bus?»? Esperando el bus: cuando el bus en vivo de ese tramo ya está en la parada (≤120 m) o
 *  falta poco para la hora prevista (≤1 min); y siempre que la guía crea que ya vas a bordo. */
export function boardingNow(state: TransitState, leg: RideLeg, phase: GuidePhase, busId: string | null | undefined, nowSec: number, shift = 0): boolean {
  if (phase === "ride") return true;
  if (phase !== "wait") return false;
  const v = busId ? state.fleet.get(busId) : undefined;
  if (v && hav(v.position, leg.board.position) <= 120) return true;
  return nowSec >= leg.departAt + shift - 60;
}

/**
 * En un tramo en bus, hasta qué parada vas (índice en [subida, …intermedias, bajada]; -1 = aún no te subes), para ir marcando las
 * paradas por las que ya pasó el bus. Manda la posición (la del bus en el que vas o, si no, tu ubicación) cuando está cerca del
 * recorrido; si no hay, se estima con la hora prevista (corrida por el atraso medido, `shift`).
 */
export function legProgress(leg: RideLeg, phase: GuidePhase, pos: GeoPoint | null, nowSec: number, shift = 0): { passed: number; byPosition: boolean } {
  const all = [leg.board, ...(leg.between ?? []), leg.alight];
  if (phase !== "ride") return { passed: -1, byPosition: false };
  if (pos) {
    let k = -1, best = Infinity;
    all.forEach((st, i) => { const d = hav(pos, st.position); if (d < best) { best = d; k = i; } });
    if (k >= 0 && best <= 800) {
      // ¿ya dejó atrás la más cercana? Si está en ella (≤ 80 m) o más cerca de la siguiente que la propia parada, cuenta como pasada
      const nx = all[k + 1];
      const past = best <= 80 || (nx != null && hav(pos, nx.position) < hav(all[k]!.position, nx.position));
      return { passed: Math.max(0, past ? k : k - 1), byPosition: true };
    }
  }
  const span = leg.arriveAt - leg.departAt;
  const frac = span > 0 ? (nowSec - (leg.departAt + shift)) / span : 0;
  return { passed: Math.min(all.length - 1, Math.max(0, Math.floor(frac * (all.length - 1)))), byPosition: false };
}

/* ---------- «Voy en este bus»: lo que falta hasta la parada de bajada ---------- */

/**
 * Lo que le falta al bus en el que vas hasta tu parada de bajada, para pintarlo en el mapa: el recorrido por la calle desde donde va el bus
 * (`from`) hasta esa parada, y la parada misma. Sigue el trazado de su ruta desde la última parada que pasó (`fromIndex`); si el bus no
 * cae sobre el trazado, empieza en esa parada. Sin parada de bajada en ese recorrido no hay nada que pintar.
 */
export function rideAhead(shape: RouteShape, fromIndex: number, from: GeoPoint, alight: StopRef, system: SystemType, routeId: string, shortName: string): TripGeo | null {
  const ai = shape.stopIds.indexOf(alight.id, Math.max(0, fromIndex));
  if (ai < 0 || shape.points.length < 2) return null;
  let path = tripPaths.get(shape);
  if (!path) { path = new RoadPath(shape.points); tripPaths.set(shape, path); }
  const h0 = path.project(toWorld(from), 0, 0, 250);
  const h1 = path.projectAfter(toWorld(alight.position), h0?.s ?? 0, 150);
  const line = h0 && h1 && h1.s > h0.s ? [from, ...path.slice(h0.s, h1.s)] : [from, alight.position];
  return {
    legs: [{ kind: "ride", leg: 0, system, routeId, shortName, line }],
    points: [{ kind: "dest", leg: 0, position: alight.position, name: `Te bajas: ${alight.name}` }],
  };
}

/** La brújula del trasbordo (idea del dueño, 2026-12-21): al bajarte, una flecha que apunta hacia el vagón o paradero donde tomas el
 *  siguiente bus, girada según hacia dónde mira el teléfono. Solo cuando de verdad hay que ir a otro lado: en un trasbordo (caminando o
 *  esperando el siguiente bus tras bajarte de otro). En el primer bus del viaje no: ahí el mapa ya te lleva. */
export function compassTarget(it: Itinerary, s: GuideState): StopRef | null {
  const l = it.legs[s.leg], prev = it.legs[s.leg - 1], next = it.legs[s.leg + 1];
  if (!l || s.phase === "done") return null;
  if (l.kind === "walk" && prev?.kind === "ride" && next?.kind === "ride") return next.board;
  if (l.kind === "ride" && s.phase === "wait" && (prev?.kind === "ride" || (prev?.kind === "walk" && it.legs[s.leg - 2]?.kind === "ride"))) return l.board;
  return null;
}

/** Hacia dónde girar la flecha (grados en el sentido del reloj desde el frente del teléfono) y a cuántos metros está el punto.
 *  `heading`: hacia dónde mira el teléfono (0 = norte). */
export function compassArrow(here: GeoPoint, target: GeoPoint, heading: number): { deg: number; meters: number } {
  const k = Math.cos((here.lat * Math.PI) / 180);
  const bearing = (Math.atan2((target.lon - here.lon) * k, target.lat - here.lat) * 180) / Math.PI;
  return { deg: (((bearing - heading) % 360) + 540) % 360 - 180, meters: hav(here, target) };
}

/** ¿Vale la pena mostrar la flecha? Con el GPS dentro de una estación (techos, multitud) el error puede ser de 20–30 m: si el punto está
 *  más cerca que el error, la flecha mentiría. Tampoco muy lejos (ya no es un trasbordo a pie). */
export function compassUseful(meters: number, accuracy: number | null | undefined): boolean {
  const acc = accuracy ?? 99;
  return acc <= 30 && meters >= Math.max(10, acc * 1.2) && meters <= 400;
}
