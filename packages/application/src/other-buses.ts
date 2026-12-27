import type { GeoPoint, Route, RouteShape } from "@transmi/domain";
import { arrivalAtIndex, hav } from "./eta";
import { liveLevel } from "./live-data-service";
import { type Itinerary, type Leg, type RideLeg, type StopRef, type WalkLeg, nextDepartures, placesBeside } from "./planner";
import { routesAtStop, upcomingAtStop } from "./queries";
import { shapeToward } from "./route-directions";
import type { TransitState } from "./transit-state";
import { type GuideState, leftStop, legTimes } from "./trip-guide";

/** «También te sirve»: mientras esperas un bus del viaje (sobre todo en un trasbordo), otras rutas que vienen en vivo a la misma estación o
 *  paradero y te dejan en la misma parada (idea de un usuario, 2026-12-26). Solo buses reales: con horas estimadas no se puede decir cuál
 *  conviene. Lógica pura: la app pone la pantalla y el aviso. */
export interface OtherBus {
  route: Route; toward: string; busId: string;
  board: StopRef; alight: StopRef; between: StopRef[]; stops: number;
  /** Cuándo pasa por donde te subes y cuándo te deja donde te bajas (segundos desde 1970). */
  boardAt: number; alightAt: number;
  /** Lo que caminas hasta ahí desde donde estás o, en un trasbordo, desde donde te bajas (0 = ahí mismo). */
  walkSeconds: number;
  /** Segundos que ganas (+) o pierdes (−) frente al bus del viaje. */
  saves: number;
}
export interface OtherBuses { /** Tramo del viaje que se cambiaría. */ leg: number; options: OtherBus[] }

/** Solo se ofrece otro bus si te deja igual (menos de un minuto de diferencia) o antes que el tuyo (el dueño, 2026-12-26); cambiar de vagón, solo si ganas tiempo.
 *  Si hay que caminar, se deja un margen para que de verdad lo alcances. Luego: cuánto se mira hacia adelante y cuántas se muestran. */
const WALK_MARGIN_S = 30, SAME_S = 59, WALK_GAIN_S = 60, LOOK_AHEAD_S = 1200, MAX = 2;
/** Yendo en un bus, se empieza a mirar el siguiente cuando falta esto para bajarse. */
const BEFORE_ALIGHT_S = 300;
/** Desde cuánto ahorro vale la pena un aviso con sonido, y cuánto debe faltar para que alcances a tomarlo. */
const ALERT_SAVES_S = 180, ALERT_AHEAD_S = 45;

const refOf = (state: TransitState, id: string): StopRef | null => { const s = state.stopById(id); return s ? { id, name: state.labelOf(s).title, position: s.position } : null; };

/** Qué tramo en bus sigue por tomar y desde cuándo puedes estar en su parada; `null` si aún falta mucho o ya vas en el último. */
function nextBoarding(it: Itinerary, g: GuideState, now: number, shift: number): { leg: number; from: string; since: number } | null {
  const l = it.legs[g.leg];
  if (!l || g.phase === "done") return null;
  if (g.phase === "wait") return l.kind === "ride" ? { leg: g.leg, from: l.board.id, since: now } : null;
  if (g.phase === "ride" && (l.kind !== "ride" || l.arriveAt + shift - now > BEFORE_ALIGHT_S)) return null;
  let i = g.leg + 1;
  while (it.legs[i]?.kind === "walk") i++;
  const next = it.legs[i];
  if (next?.kind !== "ride") return null;
  const prev = [...it.legs.slice(0, i)].reverse().find((x): x is RideLeg => x.kind === "ride");
  // camino al primer bus: se llega a su parada a la hora prevista; en un trasbordo, desde donde te bajas
  if (!prev) return { leg: i, from: next.board.id, since: Math.max(now, (legTimes(it)[i]?.start ?? now) + shift) };
  return { leg: i, from: prev.alight.id, since: g.phase === "walk" ? g.at ?? Math.min(now, prev.arriveAt + shift) : Math.max(now, prev.arriveAt + shift) };
}

/** Los recorridos que pasan por `boardId` y después por alguna de las paradas de bajada (la del viaje primero). */
function ways(state: TransitState, boardId: string, alightId: string, down: ReadonlyMap<string, unknown>): { route: Route; shape: RouteShape; j: number; k: number }[] {
  const out: { route: Route; shape: RouteShape; j: number; k: number }[] = [];
  for (const route of routesAtStop(state, boardId)) for (const shape of state.network.shapes.get(route.id) ?? []) {
    const j = shape.stopIds.indexOf(boardId);
    if (j < 0) continue;
    const same = shape.stopIds.indexOf(alightId, j + 1), k = same > j ? same : shape.stopIds.findIndex((id, q) => q > j && down.has(id));
    if (k > j) out.push({ route, shape, j, k });
  }
  return out;
}

/** Los otros buses que te sirven ahora, el que antes te deja primero. `busId`: el bus en el que vas o el que esperas. */
export function otherBuses(state: TransitState, it: Itinerary, g: GuideState, nowMs: number, shift = 0, busId?: string | null): OtherBuses | null {
  const now = nowMs / 1000, at = nextBoarding(it, g, now, shift), leg = at ? it.legs[at.leg] : undefined;
  if (!at || leg?.kind !== "ride" || liveLevel(state, nowMs) !== "live") return null;
  const walks = placesBeside(state, at.from), beside = placesBeside(state, leg.board.id), down = placesBeside(state, leg.alight.id);
  const found: (OtherBus & { mine: boolean })[] = [], ownWalk = walks.get(leg.board.id)?.seconds ?? 0;
  for (const [id, near] of beside) {
    const stop = refOf(state, id), side = stop && { ...near, stop };
    if (!side) continue;
    const list = ways(state, id, leg.alight.id, down);
    const mineHere = id === leg.board.id;
    if (!list.some((w) => w.route.shortName !== leg.shortName) && !mineHere) continue;
    // desde cuándo puedes estar en esa parada: caminando directo desde donde te bajas o, si no se sabe, pasando por la del viaje
    const walk = walks.get(id)?.seconds ?? ownWalk + side.seconds, reach = Math.max(now, at.since + walk) + (walk ? WALK_MARGIN_S : 0);
    for (const u of upcomingAtStop(state, id, now, 4)) {
      const w = list.find((x) => x.route.id === u.route.id && x.shape.direction === u.direction);
      if (!w) continue;
      const mine = w.route.shortName === leg.shortName;
      if (mine && !mineHere) continue;
      for (const b of u.buses) {
        // los que aún vienen del otro sentido no tienen hora firme; y no se ofrece el mismo bus del que te vas a bajar
        if (b.turnsAt || b.etaAt < reach || b.etaAt > reach + LOOK_AHEAD_S || (g.phase === "ride" && b.vehicle.id === busId) || leftStop(state, b.vehicle.id, side.stop)) continue;
        const last = w.shape.stopIds.indexOf(b.vehicle.lastStopId ?? ""), alightId = w.shape.stopIds[w.k]!;
        if (last < 0 || last > w.j) continue;
        const toBoard = last === w.j ? now : arrivalAtIndex(state, b.vehicle, w.shape, last, w.j, nowMs);
        const alightAt = b.etaAt + Math.max(30, arrivalAtIndex(state, b.vehicle, w.shape, last, w.k, nowMs) - toBoard);
        const board = side.stop, alight = refOf(state, alightId);
        if (!alight) continue;
        found.push({ mine, route: w.route, toward: shapeToward(state, w.shape), busId: b.vehicle.id, board, alight, stops: w.k - w.j, boardAt: b.etaAt, alightAt, walkSeconds: walk, saves: alightAt + (down.get(alightId)?.seconds ?? 0),
          between: w.shape.stopIds.slice(w.j + 1, w.k).map((x) => refOf(state, x)).filter((x): x is StopRef => !!x) });
        break;
      }
    }
  }
  // con qué se compara: el próximo bus del viaje que alcanzas; si no sale en los datos, lo previsto (y nunca antes de que puedas estar allá)
  const own = found.filter((x) => x.mine).sort((a, b) => a.alightAt - b.alightAt)[0];
  const wait = at.since + ownWalk;
  // el del viaje ya pasó (iba lleno y no te subiste) y no viene otro en vivo: se compara con el siguiente según el horario o la frecuencia
  let due = leg.departAt + shift;
  if (!own && due < now - 30) due = nextDepartures(state, leg, nowMs, 3).find((d) => d.at > now + 30)?.at ?? now + (leg.headwaySeconds || 600) / 2;
  const mineAt = own?.alightAt ?? Math.max(due, now, wait) + leg.rideSeconds;
  const best = new Map<string, OtherBus>();
  for (const { mine, ...x } of found) {
    if (mine) continue;
    const o: OtherBus = { ...x, saves: Math.round(mineAt - x.saves) }, cur = best.get(o.route.shortName);
    if (o.saves >= (o.walkSeconds > ownWalk ? WALK_GAIN_S : -SAME_S) && (!cur || o.saves > cur.saves)) best.set(o.route.shortName, o);
  }
  const options = [...best.values()].sort((a, b) => b.saves - a.saves).slice(0, MAX);
  return options.length ? { leg: at.leg, options } : null;
}

/** ¿Aún lo alcanzas? (la pantalla lo revisa cada segundo, entre un cálculo y otro) */
export const stillCatch = (o: OtherBus, nowSec: number): boolean => o.boardAt - o.walkSeconds > nowSec;

/** ¿Vale la pena avisar con sonido? Solo si ganas varios minutos y alcanzas a tomarlo. */
export const worthAlert = (o: OtherBus, nowSec: number): boolean => o.saves >= ALERT_SAVES_S && o.boardAt - o.walkSeconds - nowSec >= ALERT_AHEAD_S;

/** «te deja 4 min antes» / «llegas casi igual» / «te deja 3 min después». */
export function savesText(saves: number): string {
  const m = Math.floor(Math.abs(saves) / 60);
  return m < 1 ? "llegas casi igual" : `te deja ${m} min ${saves > 0 ? "antes" : "después"}`;
}

const WALK_MPS = 1.25;
function walkTo(state: TransitState, a: StopRef, b: { id?: string; name: string; position: GeoPoint }, keep?: WalkLeg): WalkLeg {
  const known = b.id ? placesBeside(state, a.id).get(b.id) : undefined, meters = Math.round(hav(a.position, b.position) * 1.25);
  return { kind: "walk", from: a.position, to: b.position, fromName: a.name, toName: keep?.toName ?? b.name, meters, seconds: known?.seconds || Math.max(20, Math.round(meters / WALK_MPS)), line: [], ...(known?.cross ? { cross: known.cross } : {}) };
}

/**
 * El viaje con el bus del tramo `legIndex` cambiado por `o`: la caminata hasta su vagón, sus horas reales y lo que sigue. Las horas quedan
 * ya corregidas (el atraso medido se incluye y vuelve a cero). Llegar antes a un trasbordo no adelanta el bus siguiente: se deja a su hora.
 */
export function takeOther(state: TransitState, it: Itinerary, g: GuideState, legIndex: number, o: OtherBus, nowSec: number, shift = 0): { it: Itinerary; guide: GuideState } {
  const old = it.legs[legIndex] as RideLeg;
  const moved = (l: Leg, d: number): Leg => (l.kind === "ride" ? { ...l, departAt: l.departAt + d, arriveAt: l.arriveAt + d } : l);
  const legs: Leg[] = it.legs.slice(0, legIndex).map((l) => moved(l, shift));
  let guide = g;
  const waiting = g.leg === legIndex && g.phase === "wait";
  if (o.board.id !== old.board.id) {
    const prev = legs[legIndex - 1], before = [...legs].reverse().find((l): l is RideLeg => l.kind === "ride");
    if (prev?.kind === "walk") {
      // en un trasbordo se va directo de donde te bajas al vagón nuevo (puede ser el mismo donde te bajaste)
      const w = walkTo(state, waiting || !before ? old.board : before.alight, o.board);
      legs[legIndex - 1] = before || waiting ? w : { ...prev, to: o.board.position, toName: o.board.name, meters: prev.meters + w.meters, seconds: prev.seconds + w.seconds, line: [] };
    } else legs.push(walkTo(state, prev?.kind === "ride" ? prev.alight : old.board, o.board));
    if (waiting) guide = { leg: legs.length - 1, phase: "walk", at: nowSec };
  }
  const { busLabel: _old, ...rest } = old;
  legs.push({ ...rest, routeId: o.route.id, shortName: o.route.shortName, longName: o.route.longName, headsign: o.toward, system: o.route.system, board: o.board, alight: o.alight, between: o.between, stops: o.stops,
    departAt: o.boardAt, arriveAt: o.alightAt, rideSeconds: o.alightAt - o.boardAt, waitSeconds: Math.max(0, Math.round(o.boardAt - nowSec - o.walkSeconds)), waitKind: "live", busId: o.busId, line: [], headwaySeconds: 0, lowFrequency: false,
    alerts: state.alertsByRoute.get(o.route.id)?.length ?? 0 });
  // lo que sigue: caminatas desde donde te deja y los demás buses a su hora, o más tarde si ya no los alcanzas
  let t = o.alightAt, late = shift, from: StopRef = o.alight, changed = o.alight.id !== old.alight.id;
  const tail = it.legs.slice(legIndex + 1);
  tail.forEach((l, i) => {
    if (l.kind === "walk") {
      const next = tail[i + 1];
      const w = changed ? walkTo(state, from, next?.kind === "ride" ? next.board : { name: l.toName, position: l.to }, l) : l;
      changed = false; legs.push(w); t += w.seconds;
      return;
    }
    if (changed && l.board.id !== from.id) { const w = walkTo(state, from, l.board); legs.push(w); t += w.seconds; }
    changed = false;
    if (l.departAt + late < t) late = t + Math.min(600, l.headwaySeconds / 2) - l.departAt;
    const r = moved(l, late) as RideLeg;
    legs.push(r); t = r.arriveAt; from = r.alight;
  });
  const walked = legs.filter((l): l is WalkLeg => l.kind === "walk"), departAt = it.departAt + shift;
  return { guide, it: { ...it, legs, departAt, arriveAt: t, seconds: t - departAt, live: true, walkMeters: walked.reduce((a, l) => a + l.meters, 0), walkSeconds: walked.reduce((a, l) => a + l.seconds, 0) } };
}
