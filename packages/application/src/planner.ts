import { type GeoPoint, type LearnedTransfer, type Route, type RouteShape, RoadPath, type SystemType, type ServiceGroup, type ServiceAlert, toWorld } from "@transmi/domain";
import { hav } from "./eta";
import type { TransitState } from "./transit-state";
import { hopTag } from "./hop-profile";
import { shapeToward } from "./route-directions";
import { type StopGroup, searchStopGroups, upcomingAtStop, routesAtStop, alertsFor } from "./queries";

/* ====================================================================================================
 *  Planificador de viajes.
 *
 *  Busca cómo ir de un punto a otro combinando caminata y rutas (troncal, dual, alimentadora y zonal), con trasbordos.
 *  Método: RAPTOR (rondas por número de viajes en bus) sobre los recorridos del GTFS.
 *   - Tiempo en bus entre paradas: el mismo modelo del cálculo de llegadas (segundos por parada de cada sistema + distancia).
 *   - Espera al subir: en el primer bus, la llegada real de los buses en vivo; en los trasbordos, la mitad del intervalo entre
 *     buses de esa ruta, que se estima con cuántos buses hay circulando ahora.
 *   - Caminata: línea recta con un factor por las calles (1,25) a 1,25 m/s.
 *   - Rutas sin servicio hoy (según el horario programado) no se usan.
 *  Para dar varias opciones distintas se repite la búsqueda prohibiendo la ruta que más se usa en la mejor opción.
 * ==================================================================================================== */

export interface PlanPlace {
  name: string; position: GeoPoint;
  /** Qué es, cuando sale de la red de transporte: así quien busca distingue una estación de un paradero con nombre parecido. */
  kind?: "Estación" | "Portal" | "Paradero";
  /** Una línea que lo describe («Estación de TransMilenio · 3 vagones», «Paradero del SITP · pasan 12, 291, T25»). */
  detail?: string;
  /** Si es una estación o un portal: sus vagones y plataformas. Subir o bajar en cualquiera de ellos ya es estar ahí (sin caminar hasta
   *  el punto central de la estación, que en una estación larga puede quedar a 250 m o más de un vagón). */
  stopIds?: readonly string[];
}
export interface StopRef { id: string; name: string; position: GeoPoint }

export interface WalkLeg {
  kind: "walk"; from: GeoPoint; to: GeoPoint; fromName: string; toName: string; meters: number; seconds: number; line: GeoPoint[];
  /** En un trasbordo dentro de una estación: hay que pasar al otro lado (subir al puente o cruzar al otro costado). */
  cross?: "bridge" | "side";
  /** En un trasbordo dentro de la misma estación: hacia qué lado caminar al salir por la puerta del bus (ver `exitTurn`). */
  turn?: "left" | "right";
}
export interface RideLeg {
  kind: "ride"; routeId: string; shortName: string; longName: string; headsign: string; system: SystemType;
  board: StopRef; alight: StopRef; stops: number;
  /** Espera hasta que pase el bus (s) y de dónde sale ese dato. */
  /** De dónde sale la espera: un bus en vivo, la hora del horario programado o un cálculo con la frecuencia. */
  waitSeconds: number; waitKind: "live" | "schedule" | "estimated";
  departAt: number; arriveAt: number; rideSeconds: number;
  /** Recorrido por la calle entre la parada donde se sube y donde se baja. */
  line: GeoPoint[];
  /** Cada cuántos minutos pasa más o menos (estimado con los buses que circulan). */
  headwaySeconds: number;
  /** Cuando la espera sale de un bus real: cuál es (para seguirlo en el mapa). */
  busId?: string; busLabel?: string;
  /** Paradas por las que pasa entre la de subida y la de bajada (sin incluirlas). */
  between: StopRef[];
  /** Avisos de servicio vigentes que tocan esta ruta. */
  alerts: number;
  /** Pasa con poca frecuencia (más de 15 min entre buses). */
  lowFrequency: boolean;
}
export type Leg = WalkLeg | RideLeg;

export interface Itinerary {
  legs: Leg[];
  departAt: number; arriveAt: number; seconds: number;
  walkMeters: number; walkSeconds: number; waitSeconds: number;
  /** Cambios de bus (viajes en bus − 1). */
  transfers: number;
  /** Si el primer bus se calculó con buses reales. */
  live: boolean;
  /** Etiquetas: «Más rápida», «Menos trasbordos», «Menos caminata»… */
  tags: string[];
  /** Veces que hay que salir de una estación de TransMilenio a la calle a mitad del viaje para tomar otro bus (se paga otro pasaje). */
  exits?: number;
}

export interface PlanOptions {
  nowMs?: number;
  /** Planear para otra hora (más tarde): se ignoran los buses en vivo y se usan frecuencias y horarios. */
  scheduled?: boolean;
  /** Cuánto se está dispuesto a caminar para llegar a la primera parada y desde la última (m). */
  maxAccessMeters?: number;
  /** Uso interno: cuánto se puede caminar fuera de una estación elegida como origen o destino (0 = subir y bajar en ella misma). */
  stationEdgeMeters?: number;
  maxTransfers?: number;
  /** Solo usar rutas de estos sistemas (p. ej. solo troncal y dual, o solo zonal). Sin esto, todos. */
  systems?: readonly SystemType[];
  /** Máximo de opciones a devolver. */
  limit?: number;
  /** Uso interno: buscar solo viajes que no salen de TransMilenio a mitad de camino. */
  stayInside?: boolean;
  /** Calles para caminar (`WalkNet`): si están, la caminata a la primera parada y desde la última se mide por las calles de verdad y no en
   *  línea recta. Sin esto (o donde no han llegado las calles) se estima como antes. */
  streets?: StreetMeters;
}
/** Lo que el planificador necesita de las calles para caminar: metros a pie desde un punto hasta varios. */
export interface StreetMeters { metersFrom(from: GeoPoint, targets: readonly GeoPoint[], maxM: number): (number | null)[] }
/** Metros a pie por las calles hasta cada parada cercana, pasados a «metros en línea recta equivalentes» (los que usa `walkSeconds`). */
type WalkFix = ReadonlyMap<number, number>;

const WALK_MPS = 1.25, WALK_DETOUR = 1.25, TRANSFER_WALK_M = 260, MAX_ACCESS_M = 900;
const DETOUR = 1.15;
/** Hasta qué distancia una parada cuenta como «en el destino» (para proponer llegar hasta ella sin caminata final). */
const DOOR_M = 250;
/** Para rematar con un bus corto: paradas a esta distancia en línea recta del destino cuentan como «en la puerta». Es la caminata final
 *  máxima («larga» desde 400 m a pie) pasada a línea recta: si fuera mayor, un bus que deja a 430 m le ganaba al que deja en la estación
 *  y luego se descartaba por caminar mucho, y el bueno nunca salía. Los vagones de una estación elegida como destino cuentan siempre. */
const DOOR_FINISH_M = 320;
/** Una caminata final más larga que esto se siente como un trasbordo más (cruzar avenidas, puentes): en «Mejor» pesa como tal. */
export const LONG_FINAL_WALK_M = 400;
/** Si eliges una estación o un portal como origen o destino, el viaje sale o llega a ESA estación: quien pide «llegar a la Calle 85» quiere
 *  llegar en TransMilenio a la Calle 85, no a Polo para caminar 580 m (pedido del dueño). Solo si así no hay ninguna forma de hacerlo
 *  se permite caminar hasta esta distancia fuera de ella, como último recurso. */
const STATION_EDGE_M = 300;
/** A pie solo se propone si es de verdad corto: más que esto ya es una caminata larga en Bogotá y la gente busca un bus. */
const WALK_ONLY_MAX_M = 1500;
/** Un tramo de una sola parada más corto que esto no justifica cambiar de bus (se camina). */
const SHORT_HOP_M = 450;
/** Tiempo en bus entre paradas = parada (frenar, subir y bajar) + distancia / velocidad de crucero. Con tramos largos (rutas exprés) la distancia pesa;
 *  con tramos cortos manda la parada. Los valores dan ~24 km/h en la troncal con paradas cada 700 m y ~35 km/h con tramos de 3 km. */
const RIDE_MODEL: Record<SystemType, { dwell: number; cruise: number }> = {
  troncal: { dwell: 45, cruise: 12 }, dual: { dwell: 45, cruise: 10 }, alimentador: { dwell: 40, cruise: 6.5 }, zonal: { dwell: 35, cruise: 6.5 }, cable: { dwell: 25, cruise: 5 }, otro: { dwell: 45, cruise: 8 },
};
/** Cada trasbordo se cuenta como si costara esto de más al ordenar las opciones (la gente prefiere no cambiar de bus). */
const TRANSFER_PENALTY_S = 150;
const LAYOVER_S = 240;
const DEFAULT_HEADWAY: Record<SystemType, number> = { troncal: 270, dual: 420, alimentador: 480, zonal: 660, cable: 60, otro: 900 };      // cable: las cabinas pasan seguidas (casi no se espera)
const walkSeconds = (meters: number) => (meters * WALK_DETOUR) / WALK_MPS;
const walkMetersOf = (a: GeoPoint, b: GeoPoint) => hav(a, b) * WALK_DETOUR;

/* ---------- índice de la red (se arma una vez por GTFS) ---------- */

interface Pattern {
  routeId: string; route: Route; shape: RouteShape; shapeIndex: number;
  stops: Int32Array;          // índices de parada
  cum: Float64Array;          // segundos acumulados en bus desde la primera parada (según la hora: ver `timeIndex`)
  runSeconds: number;
  /** Posición en el recorrido (`shape.stopIds`) de cada parada del patrón, y el tiempo de cada tramo según el modelo fijo. */
  shapePos: Int32Array; base: Float64Array;
}
interface Index {
  /** Para qué franja y perfil están calculados los `cum` de los patrones. */
  timeKey: string;
  stopIds: string[]; stopIdx: Map<string, number>; lat: Float64Array; lon: Float64Array;
  patterns: Pattern[];
  /** parada → (patrón, posición) */
  atStop: { p: number; i: number }[][];
  grid: Map<string, number[]>;
  neighbors: Map<number, { s: number; sec: number }[]>;
  byRoute: Map<string, number[]>;
  /** Estación de la troncal a la que pertenece cada parada ("" si no es un vagón) y hacia dónde van los buses ahí (radianes; NaN si no se sabe). */
  station: string[]; head: Float64Array;
  /** Estación de TransMilenio (vagón o plataforma de portal) de cada parada, con el nombre normalizado; "" si es un paradero de la calle. */
  trunkKey: string[];
  /** Trasbordos aprendidos de viajes reales («a>b» con ids de parada). */
  learned: ReadonlyMap<string, LearnedTransfer>;
}
const CELL = 0.003;                                   // ~330 m
const cellKey = (lat: number, lon: number) => `${Math.floor(lat / CELL)},${Math.floor(lon / CELL)}`;
const indexCache = new WeakMap<object, Index>();

function buildIndex(state: TransitState): Index {
  const cached = indexCache.get(state.network);
  if (cached) return cached;
  const stopIds: string[] = [], stopIdx = new Map<string, number>();
  const lat: number[] = [], lon: number[] = [];
  const idxOf = (id: string): number => {
    let i = stopIdx.get(id);
    if (i != null) return i;
    const s = state.stopById(id); if (!s) return -1;
    i = stopIds.length; stopIds.push(id); stopIdx.set(id, i); lat.push(s.position.lat); lon.push(s.position.lon);
    return i;
  };
  const patterns: Pattern[] = [], byRoute = new Map<string, number[]>();
  for (const [routeId, shapes] of state.network.shapes) {
    const route = state.routeById(routeId); if (!route || route.provisional) continue;
    shapes.forEach((shape, shapeIndex) => {
      const pos: number[] = [], ids: number[] = [];
      shape.stopIds.forEach((id, q) => { const i = idxOf(id); if (i >= 0) { ids.push(i); pos.push(q); } });
      if (ids.length < 2) return;
      const cum = new Float64Array(ids.length), base = new Float64Array(ids.length), model = RIDE_MODEL[route.system];
      for (let k = 1; k < ids.length; k++) {
        const a = ids[k - 1]!, b = ids[k]!;
        const m = hav({ lat: lat[a]!, lon: lon[a]! }, { lat: lat[b]!, lon: lon[b]! }) * DETOUR;
        base[k] = m / model.cruise + model.dwell;
        cum[k] = cum[k - 1]! + base[k]!;
      }
      const list = byRoute.get(routeId) ?? byRoute.set(routeId, []).get(routeId)!;
      list.push(patterns.length);
      patterns.push({ routeId, route, shape, shapeIndex, stops: Int32Array.from(ids), cum, runSeconds: cum[ids.length - 1]!, shapePos: Int32Array.from(pos), base });
    });
  }
  const atStop: { p: number; i: number }[][] = stopIds.map(() => []);
  patterns.forEach((pt, p) => pt.stops.forEach((s, i) => atStop[s]!.push({ p, i })));
  const grid = new Map<string, number[]>();
  stopIds.forEach((_, i) => { const k = cellKey(lat[i]!, lon[i]!); (grid.get(k) ?? grid.set(k, []).get(k)!).push(i); });
  // hacia dónde van los buses en cada parada (suma de los rumbos hacia la parada siguiente de cada recorrido que pasa por ahí)
  const hx = new Float64Array(stopIds.length), hy = new Float64Array(stopIds.length);
  for (const pt of patterns) for (let k = 0; k < pt.stops.length; k++) {
    const a = pt.stops[k]!, b = pt.stops[k + 1] ?? -1, z = pt.stops[k - 1] ?? -1;
    const [from, to] = b >= 0 ? [a, b] : z >= 0 ? [z, a] : [-1, -1];
    if (from < 0) continue;
    const dy = lat[to]! - lat[from]!, dx = (lon[to]! - lon[from]!) * Math.cos((lat[from]! * Math.PI) / 180), n = Math.hypot(dx, dy);
    if (n > 0) { hx[a] += dx / n; hy[a] += dy / n; }
  }
  const head = Float64Array.from(stopIds, (_, i) => (Math.hypot(hx[i]!, hy[i]!) >= 0.5 ? Math.atan2(hx[i]!, hy[i]!) : NaN));
  const station = stopIds.map((id) => { const st = state.stopById(id), l = st ? state.labelOf(st) : undefined; return l?.wagon != null ? l.title : ""; });
  const trunkKey = stopIds.map((id) => { const st = state.stopById(id), l = st ? state.labelOf(st) : undefined; return l?.wagon != null || l?.platform ? trunkStationKey(l.title) : ""; });
  // las plataformas de alimentadores de un portal («Portal Suba Alim Plat1», «Portal Norte Alimentación») están adentro: pasar a ellas no es
  // salir del sistema. Se les da la estación del portal más cercano (a menos de 500 m). Igual la estación
  // del TransMiCable junto al portal (Portal Tunal): el transbordo no cobra otro pasaje, y contarlo como salida escondía los viajes con cable
  const portals = stopIds.map((id, i) => ({ i, st: state.stopById(id) })).filter((x) => x.st && state.labelOf(x.st).platform);
  stopIds.forEach((id, i) => {
    if (trunkKey[i]) return;
    const st = state.stopById(id);
    if (!st) return;
    let best = 500, key = "";
    for (const p of portals) { const d = hav(st.position, p.st!.position); if (d < best) { best = d; key = trunkKey[p.i]!; } }
    if (key && (/alim/i.test(st.name) || atStop[i]!.some((x) => patterns[x.p]!.route.system === "alimentador" || patterns[x.p]!.route.system === "cable"))) trunkKey[i] = key;
  });
  const out: Index = { trunkKey, timeKey: "", stopIds, stopIdx, lat: Float64Array.from(lat), lon: Float64Array.from(lon), patterns, atStop, grid, neighbors: new Map(), byRoute, station, head, learned: state.network.learnedTransfers };
  indexCache.set(state.network, out);
  return out;
}

/** Pone en cada patrón el tiempo en bus de esta hora: lo que tardan de verdad los buses en cada tramo (perfil `hop-stats`, por tipo de
 *  día y franja) donde se sabe, y el modelo fijo donde no. Medido en hora pico, lo aprendido erró la mitad que el valor fijo en las
 *  llegadas. Solo se recalcula al cambiar de franja o de perfil. */
function timeIndex(state: TransitState, ix: Index, nowMs: number): void {
  const prof = state.hopProfile, tag = hopTag(nowMs);
  const key = prof.apply && prof.size ? `${prof.updated}|${tag.day}|${tag.bucket}|${prof.minN}|${prof.priorN}` : "fijo";
  if (ix.timeKey === key) return;
  ix.timeKey = key;
  for (const pat of ix.patterns) {
    for (let k = 1; k < pat.stops.length; k++) {
      const q = pat.shapePos[k - 1]!, consecutive = pat.shapePos[k]! === q + 1;
      const sec = key !== "fijo" && consecutive ? prof.seconds(pat.shape, q, nowMs, pat.base[k]!) : pat.base[k]!;
      pat.cum[k] = pat.cum[k - 1]! + sec;
    }
    pat.runSeconds = pat.cum[pat.stops.length - 1]!;
  }
}

/**
 * La caminata real (por las calles) a cada parada cercana. Solo cuenta si las calles llegan a la parada: las de adentro de un portal o una
 * estación a veces no se conectan con la calle en OpenStreetMap, y esas se quedan con la estimación de siempre (no se castigan).
 */
function streetFix(ix: Index, p: GeoPoint, maxM: number, streets: StreetMeters | undefined): WalkFix | undefined {
  if (!streets) return undefined;
  const near = stopsNear(ix, p, maxM);
  if (!near.length) return undefined;
  let got: (number | null)[];
  try { got = streets.metersFrom(p, near.map((x) => ({ lat: ix.lat[x.s]!, lon: ix.lon[x.s]! })), maxM * 1.6); } catch { return undefined; }
  const out = new Map<number, number>();
  near.forEach((x, i) => {
    const m = got[i];
    // nunca menos que la línea recta (el GPS de la parada puede caer al otro lado de la calle)
    if (m != null) out.set(x.s, Math.max(x.m, m / WALK_DETOUR));
  });
  return out.size ? out : undefined;
}

function stopsNear(ix: Index, p: GeoPoint, meters: number): { s: number; m: number }[] {
  const out: { s: number; m: number }[] = [];
  const r = Math.ceil(meters / 330), ci = Math.floor(p.lat / CELL), cj = Math.floor(p.lon / CELL);
  for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++)
    for (const s of ix.grid.get(`${ci + di},${cj + dj}`) ?? []) {
      if (ix.atStop[s]!.length === 0) continue;
      const m = hav(p, { lat: ix.lat[s]!, lon: ix.lon[s]! });
      if (m <= meters) out.push({ s, m });
    }
  return out;
}
/**
 * Pasar al otro lado de una estación en un trasbordo (de un sentido al otro). Se sabe con el sentido en que van los buses en cada parada:
 * si en la misma estación van en sentidos opuestos, hay que cruzar. Si las dos paradas quedan separadas (≥ 30 m en el GTFS: plataformas
 * aparte) se sube al puente y se cruza (el dueño, NQS - Calle 75: 2–3 min aunque en el mapa queden a 40 m); si quedan juntas, es pasar al
 * otro costado. `BRIDGE_STATIONS`: estaciones donde ya se confirmó en la calle que hay que usar el puente (aunque el GTFS las ponga juntas).
 */
export const BRIDGE_STATIONS: ReadonlySet<string> = new Set(["NQS - Calle 75"]);
const BRIDGE_M = 30, BRIDGE_S = 120, SIDE_S = 30;
export type Crossing = "bridge" | "side";
function crossingOf(ix: Index, a: number, b: number): Crossing | null {
  const st = ix.station[a];
  if (!st || st !== ix.station[b]) return null;
  const ha = ix.head[a]!, hb = ix.head[b]!;
  if (!Number.isFinite(ha) || !Number.isFinite(hb)) return null;
  let d = Math.abs(ha - hb) % (2 * Math.PI); if (d > Math.PI) d = 2 * Math.PI - d;
  if (d < (2 * Math.PI) / 3) return null;                                   // mismo sentido: mismo lado de la estación
  const m = hav({ lat: ix.lat[a]!, lon: ix.lon[a]! }, { lat: ix.lat[b]!, lon: ix.lon[b]! });
  return BRIDGE_STATIONS.has(st) || m >= BRIDGE_M ? "bridge" : "side";
}
const crossSeconds = (c: Crossing | null) => (c === "bridge" ? BRIDGE_S : c === "side" ? SIDE_S : 0);

/** El nombre de una estación para saber si dos vagones son de la misma: sin tildes, mayúsculas ni «La»/«El» al inicio (el GTFS trae
 *  «Campiña» y «La Campiña», «AV. 1 de mayo» y «Av. 1 de Mayo» para la misma estación). */
export function trunkStationKey(title: string): string {
  return title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/^(la|el|los|las)\s+/, "").replace(/\s+/g, " ").trim();
}

function neighborsOf(ix: Index, s: number): { s: number; sec: number }[] {
  let n = ix.neighbors.get(s);
  if (!n) {
    const here = { lat: ix.lat[s]!, lon: ix.lon[s]! };
    // si ya se aprendió de viajes reales cuánto se tarda de verdad de esta parada a esa, manda eso (más los 20 s de margen de siempre)
    // NUNCA caminar por la calle de una estación de TransMilenio a OTRA: hay que salir y pagar otro pasaje (el dueño, 2026-12-21: «Castellana
    // → caminar 690 m → San Martín» no debe pasar por ningún motivo). Entre vagones de la misma estación, o de estación a paradero, sí.
    const tk = ix.trunkKey[s]!;
    n = stopsNear(ix, here, TRANSFER_WALK_M).filter((x) => x.s !== s && !(tk && ix.trunkKey[x.s] && ix.trunkKey[x.s] !== tk)).map((x) => {
      const learned = ix.learned.get(`${ix.stopIds[s]}>${ix.stopIds[x.s]}`)?.seconds;
      return { s: x.s, sec: learned != null ? learned + 20 : walkSeconds(x.m) + 20 + crossSeconds(crossingOf(ix, s, x.s)) };
    });
    ix.neighbors.set(s, n);
  }
  return n;
}

/** Las paradas a las que se puede pasar desde `stopId` sin salir a otro lado, con lo que se tarda (s): ella misma (0) y, en una estación de
 *  TransMilenio, los demás vagones (sin pagar otro pasaje); en la calle, los paraderos de al lado. Lo que tarda es lo mismo que usa «Cómo llegar». */
export function placesBeside(state: TransitState, stopId: string): Map<string, { seconds: number; cross?: Crossing }> {
  const out = new Map<string, { seconds: number; cross?: Crossing }>([[stopId, { seconds: 0 }]]);
  const ix = buildIndex(state), s = ix.stopIdx.get(stopId);
  if (s == null) return out;
  const tk = ix.trunkKey[s]!;
  for (const n of neighborsOf(ix, s)) {
    if (ix.trunkKey[n.s]! !== tk || (!tk && n.sec > BESIDE_S)) continue;
    const cross = crossingOf(ix, s, n.s);
    out.set(ix.stopIds[n.s]!, { seconds: n.sec, ...(cross ? { cross } : {}) });
  }
  return out;
}
/** Paraderos de la calle: «al lado» es hasta unos 100 m. */
const BESIDE_S = 120;

/* ---------- datos en vivo: cuántos buses hay y qué rutas funcionan ---------- */

interface Live {
  hasLive: boolean;
  headway: Map<string, number>;          // ruta → segundos entre buses
  running: Set<string>;                  // rutas que se pueden usar ahora
  /** Rutas que solo se pueden usar de estación a estación (subir y bajar en vagones o portales): los duales cuando se eligió
   *  «TransMilenio» sin «Dual». Las estaciones nuevas de la Av. 68 (Bomberos, Col. Nicolás Esguerra) solo las sirven duales
   *  (K63, Z63, P85-M85) y quedaban sin ningún viaje con «TransMilenio» (2026-12-19). */
  stationOnly?: { routes: ReadonlySet<string>; trunk: Uint8Array };
  /** Sin salir de TransMilenio a mitad del viaje: de un vagón o plataforma no se camina a un paradero de la calle. */
  stayInside?: boolean;
}
function liveInfo(state: TransitState, ix: Index, nowMs: number, scheduled = false): Live {
  const counts = new Map<string, number>();
  for (const v of state.fleet.values()) counts.set(v.routeId, (counts.get(v.routeId) ?? 0) + 1);
  const hasLive = !scheduled && state.fleet.size >= 50;
  const headway = new Map<string, number>(), running = new Set<string>();
  for (const [routeId, list] of ix.byRoute) {
    const pat = ix.patterns[list[0]!]!;
    // TransMilenio publica cada sentido de una ruta con un código distinto, pero los buses son los mismos (van y vuelven): se cuentan los
    // de los dos sentidos y el recorrido completo de ida y vuelta. Si no, un sentido sin buses en ese instante parecía «no operando» (Islandia
    // → Prado sin resultado) y la frecuencia salía de los buses de un solo sentido («el 7 pasa cada ~30 min»).
    const family = state.routeFamily(routeId).filter((id) => ix.byRoute.has(id));
    const n = scheduled ? 0 : family.reduce((a, id) => a + (counts.get(id) ?? 0), 0);
    if (state.serviceEnds.runsToday(routeId, nowMs) === false) continue;       // recorrido sin salidas hoy (otro recorrido de la misma ruta sí)
    const status = (hasLive ? state.routeStatus(routeId, nowMs) : state.serviceEnds.routeStatus(routeId, nowMs, 0))?.state;
    if (status === "ended" || status === "before") continue;                   // fuera de su horario de hoy
    if (scheduled && status === undefined) continue;                           // a otra hora, sin horario conocido no se puede asegurar que funcione
    if (hasLive && n === 0 && status !== "running") continue;                  // con datos en vivo y sin buses ni horario que la respalde
    const famPatterns = family.length > 1 ? family.flatMap((id) => ix.byRoute.get(id) ?? []) : list;
    const cycle = famPatterns.reduce((a, p) => a + ix.patterns[p]!.runSeconds, 0) + (famPatterns.length > 1 ? 2 : 1) * LAYOVER_S;
    const sched = scheduled ? state.departures.headwayAt(routeId, state.serviceEnds.dayAt(nowMs).type, state.serviceEnds.dayAt(nowMs).secs) : undefined;
    const h = sched ?? (n > 0 ? cycle / n : DEFAULT_HEADWAY[pat.route.system]);
    headway.set(routeId, Math.min(1800, Math.max(75, h)));
    running.add(routeId);
  }
  return { hasLive, headway, running };
}

const trunkFlagCache = new WeakMap<object, Uint8Array>();
/** 1 en las paradas que son vagones de estación o plataformas de portal. */
function trunkStopFlags(state: TransitState, ix: Index): Uint8Array {
  let f = trunkFlagCache.get(ix);
  if (!f) {
    f = new Uint8Array(ix.stopIds.length);
    for (let s = 0; s < ix.stopIds.length; s++) { const st = state.stopById(ix.stopIds[s]!); const l = st ? state.labelOf(st) : undefined; if (l?.wagon || l?.platform) f[s] = 1; }
    trunkFlagCache.set(ix, f);
  }
  return f;
}

/* ---------- RAPTOR ---------- */

type Parent =
  | { t: "access"; sec: number }
  | { t: "walk"; from: number; sec: number }
  | { t: "ride"; p: number; board: number; bi: number; ai: number; dep: number; arr: number; wait: number; liveWait: boolean; from: number; bus?: LiveBus };

/** Un bus real que se acerca a una parada: cuándo llega y cuál es. */
interface LiveBus { eta: number; id: string; label?: string }
/** Paradas que ya son el origen o el destino (los vagones de la estación elegida), con caminata cero. */
interface Ends { /** parada → metros a pie desde el origen */ from: ReadonlyMap<number, number>; to: ReadonlySet<number> }
const NO_ENDS: Ends = { from: new Map(), to: new Set() };
function endsOf(ix: Index, origin: PlanPlace, dest: PlanPlace): Ends {
  const idx = (ids?: readonly string[]) => (ids ?? []).map((id) => ix.stopIdx.get(id)).filter((i): i is number => i != null);
  return { from: new Map(idx(origin.stopIds).map((i) => [i, 0] as [number, number])), to: new Set(idx(dest.stopIds)) };
}

interface RunResult { best: { k: number; arrive: number; stop: number }[]; parents: (Parent | undefined)[][]; tau: Float64Array[]; egressSec?: ReadonlyMap<number, number> }

function raptor(ix: Index, live: Live, origin: GeoPoint, dest: GeoPoint, nowSec: number, banned: ReadonlySet<string>,
  liveEtas: Map<number, Map<number, LiveBus[]>>, maxRounds: number, maxAccess: number, maxEgress = maxAccess, ends: Ends = NO_ENDS,
  fix: { from?: WalkFix; to?: WalkFix } = {}): RunResult {
  const nS = ix.stopIds.length, INF = Infinity;
  const tau = Array.from({ length: maxRounds + 1 }, () => new Float64Array(nS).fill(INF));
  const parents: (Parent | undefined)[][] = Array.from({ length: maxRounds + 1 }, () => new Array<Parent | undefined>(nS));
  const bestAll = new Float64Array(nS).fill(INF);
  const egressSec = new Map(stopsNear(ix, dest, maxEgress).map((x) => [x.s, walkSeconds(fix.to?.get(x.s) ?? x.m)] as [number, number]));
  for (const s of ends.to) egressSec.set(s, 0);                         // los vagones de la estación de destino: ya llegaste
  const egress = [...egressSec].map(([s, sec]) => ({ s, sec }));
  let bound = INF;                                                    // mejor llegada al destino hasta ahora
  let marked = new Set<number>();

  const access = stopsNear(ix, origin, maxAccess).map((a) => ({ s: a.s, m: fix.from?.get(a.s) ?? a.m }));
  for (const [s, m] of ends.from) access.push({ s, m });                // los vagones de la estación de origen (ya estás ahí) o una parada fija
  for (const a of access) {
    const t = nowSec + walkSeconds(a.m);
    if (t < tau[0]![a.s]!) { tau[0]![a.s] = t; parents[0]![a.s] = { t: "access", sec: walkSeconds(a.m) }; bestAll[a.s] = t; marked.add(a.s); }
  }

  const waitFor = (p: number, i: number, t: number, k: number): { dep: number; wait: number; live: boolean; bus?: LiveBus } => {
    const pat = ix.patterns[p]!, h = live.headway.get(pat.routeId) ?? DEFAULT_HEADWAY[pat.route.system];
    if (k === 1) {
      const etas = liveEtas.get(pat.stops[i]!)?.get(p);
      if (etas) {
        const next = etas.find((e) => e.eta >= t - 10);
        if (next) return { dep: Math.max(next.eta, t), wait: Math.max(0, next.eta - t), live: true, bus: next };
        // los buses vivos ya pasaron: el siguiente llega a un intervalo después del último
        const last = etas[etas.length - 1]!.eta;
        const dep = Math.max(t + h * 0.6, last + h);
        return { dep, wait: dep - t, live: false };
      }
    }
    const w = h * 0.5 + (k === 1 ? 20 : 35);
    return { dep: t + w, wait: w, live: false };
  };

  // qué patrones se pueden usar en esta búsqueda (ruta operando y no prohibida), una vez y no en cada parada marcada de cada vuelta:
  // preguntarlo en los conjuntos de texto era lo que más pesaba de «Cómo llegar»
  const nP = ix.patterns.length, usable = new Uint8Array(nP);
  for (let p = 0; p < nP; p++) { const pt = ix.patterns[p]!; usable[p] = live.running.has(pt.routeId) && !banned.has(pt.route.shortName) ? 1 : 0; }
  // patrones que solo sirven de estación a estación (ver `Live.stationOnly`): no se sube ni se baja en paraderos de la calle
  const so = live.stationOnly, onlyAt = new Uint8Array(nP);
  if (so) for (let p = 0; p < nP; p++) if (so.routes.has(ix.patterns[p]!.routeId)) onlyAt[p] = 1;
  const okStop = (p: number, s: number) => !onlyAt[p] || so!.trunk[s] === 1;
  const qStart = new Int32Array(nP).fill(-1), qOrder: number[] = [];      // patrón → posición más temprana marcada (y en qué orden entraron)
  for (let k = 1; k <= maxRounds; k++) {
    for (const p of qOrder) qStart[p] = -1;
    qOrder.length = 0;
    for (const s of marked) for (const { p, i } of ix.atStop[s]!) {
      if (!usable[p] || !okStop(p, s)) continue;
      const cur = qStart[p]!;
      if (cur < 0) { qStart[p] = i; qOrder.push(p); } else if (i < cur) qStart[p] = i;
    }
    const improved = new Set<number>();
    for (const p of qOrder) {
      const start = qStart[p]!, pat = ix.patterns[p]!;
      let board = -1, dep = 0, wait = 0, liveW = false, bus: LiveBus | undefined;
      for (let i = start; i < pat.stops.length; i++) {
        const s = pat.stops[i]!;
        if (board >= 0) {
          const arr = dep + pat.cum[i]! - pat.cum[board]!;
          if (arr < tau[k]![s]! && arr < bestAll[s]! && arr < bound && okStop(p, s)) {
            tau[k]![s] = arr;
            parents[k]![s] = { t: "ride", p, board: pat.stops[board]!, bi: board, ai: i, dep, arr, wait, liveWait: liveW, from: pat.stops[board]!, bus };
            improved.add(s);
          }
        }
        const prev = tau[k - 1]![s]!;
        if (prev < INF && okStop(p, s)) {
          const w = waitFor(p, i, prev, k);
          const here = board >= 0 ? dep + pat.cum[i]! - pat.cum[board]! : INF;
          if (board < 0 || w.dep < here) { board = i; dep = w.dep; wait = w.wait; liveW = w.live; bus = w.bus; }
        }
      }
    }
    // a pie entre paradas cercanas
    const walked = new Set<number>();
    for (const s of improved) for (const n of neighborsOf(ix, s)) {
      if (live.stayInside && ix.trunkKey[s] && !ix.trunkKey[n.s]) continue;
      const t = tau[k]![s]! + n.sec;
      if (t < tau[k]![n.s]! && t < bestAll[n.s]! && t < bound) { tau[k]![n.s] = t; parents[k]![n.s] = { t: "walk", from: s, sec: n.sec }; walked.add(n.s); }
    }
    for (const s of improved) bestAll[s] = Math.min(bestAll[s]!, tau[k]![s]!);
    for (const s of walked) bestAll[s] = Math.min(bestAll[s]!, tau[k]![s]!);
    marked = new Set([...improved, ...walked]);
    for (const s of marked) { const e = egressSec.get(s); if (e != null && parents[k]![s]?.t === "ride") bound = Math.min(bound, tau[k]![s]! + e); }
    if (!marked.size) break;
  }

  // mejor llegada por número de viajes en bus
  const best: { k: number; arrive: number; stop: number }[] = [];
  for (let k = 1; k <= maxRounds; k++) {
    let bs = -1, ba = INF;
    for (const e of egress) {
      const par = parents[k]![e.s];
      if (!par || par.t !== "ride") continue;                       // se llega en bus, no caminando entre paradas
      const arrive = tau[k]![e.s]! + e.sec;
      if (arrive < ba) { ba = arrive; bs = e.s; }
    }
    if (bs >= 0) best.push({ k, arrive: ba, stop: bs });
  }
  return { best, parents, tau, egressSec };
}

/* ---------- armar el itinerario ---------- */

const pathCache = new WeakMap<RouteShape, RoadPath | null>();
function pathOf(shape: RouteShape): RoadPath | null {
  let c = pathCache.get(shape);
  if (c === undefined) { c = shape.points.length > 1 ? new RoadPath(shape.points) : null; pathCache.set(shape, c); }
  return c;
}

function stopRef(state: TransitState, ix: Index, s: number): StopRef {
  const st = state.stopById(ix.stopIds[s]!);
  const l = st ? state.labelOf(st) : undefined;
  const name = l ? (l.wagon ? `${l.title} · vagón ${l.wagon}` : l.platform ? `${l.title} · ${l.platform}` : l.title) : ix.stopIds[s]!;
  return { id: ix.stopIds[s]!, name, position: { lat: ix.lat[s]!, lon: ix.lon[s]! } };
}

/**
 * Al bajarse en una estación de TransMilenio se sale recto por la puerta, que en troncales y duales está a la izquierda del bus: quedas
 * mirando hacia el costado izquierdo del bus, así que lo que queda hacia adelante del bus (hacia donde iba) queda a tu DERECHA y lo que
 * queda hacia atrás, a tu IZQUIERDA (así lo describe el dueño: «uno se baja recto caminando a la puerta y allí mira a qué lado»).
 * Solo se dice si el vagón queda claramente hacia adelante o hacia atrás (≥ 15 m a lo largo de la estación y más a lo largo que de
 * través); alimentadores y zonales abren a la derecha y no paran en vagones: no se dice.
 */
export function exitTurn(ride: RideLeg, to: GeoPoint, minAlong = 15): "left" | "right" | null {
  const a = alongOf(ride, to);
  if (!a || Math.abs(a.along) < minAlong || Math.abs(a.along) < a.across) return null;
  return a.along > 0 ? "right" : "left";
}
/** Cuántos metros queda `to` hacia adelante (+) o atrás (−) del bus al llegar a su parada, y cuántos de través. Solo troncales y duales. */
export function alongOf(ride: RideLeg, to: GeoPoint): { along: number; across: number } | null {
  if (ride.system !== "troncal" && ride.system !== "dual") return null;
  const pts = ride.line, end = ride.alight.position;
  let back: GeoPoint | null = null;
  for (let i = pts.length - 1; i >= 0; i--) if (hav(pts[i]!, end) >= 25) { back = pts[i]!; break; }
  if (!back) return null;
  const kx = 111_320 * Math.cos((end.lat * Math.PI) / 180), ky = 110_574;
  const hx = (end.lon - back.lon) * kx, hy = (end.lat - back.lat) * ky, hl = Math.hypot(hx, hy);
  const wx = (to.lon - end.lon) * kx, wy = (to.lat - end.lat) * ky;
  return { along: (hx * wx + hy * wy) / hl, across: Math.abs(hx * wy - hy * wx) / hl };
}

function walkLeg(from: GeoPoint, to: GeoPoint, fromName: string, toName: string): WalkLeg {
  const meters = walkMetersOf(from, to);
  return { kind: "walk", from, to, fromName, toName, meters, seconds: walkSeconds(hav(from, to)), line: [from, to] };
}

function build(state: TransitState, ix: Index, live: Live, run: RunResult, k: number, stop: number, origin: PlanPlace, dest: PlanPlace, nowSec: number): Itinerary | null {
  const legs: Leg[] = [];
  // egreso
  const lastStop = stopRef(state, ix, stop);
  const eSec = run.egressSec?.get(stop);
  const egress0 = walkLeg(lastStop.position, dest.position, lastStop.name, dest.name);
  // con las calles, los minutos y metros a pie son los de la caminata real (los mismos con los que se eligió la parada)
  const egress = eSec != null && eSec > egress0.seconds ? { ...egress0, seconds: eSec, meters: eSec * WALK_MPS } : egress0;
  if (egress.meters > 20 && !dest.stopIds?.includes(lastStop.id)) legs.push(egress);
  let round = k, s = stop;
  const rev: Leg[] = [];
  let firstRide: { pat: Pattern; bi: number; ai: number; dep: number; live: boolean } | null = null;
  for (;;) {
    const par = run.parents[round]![s];
    if (!par) return null;
    if (par.t === "access") {
      const first = stopRef(state, ix, s);
      const w0 = walkLeg(origin.position, first.position, origin.name, first.name);
      const w = par.sec > w0.seconds + 1 ? { ...w0, seconds: par.sec, meters: par.sec * WALK_MPS } : w0;
      if (w.meters > 20 && !origin.stopIds?.includes(first.id)) rev.push(w);
      break;
    }
    if (par.t === "walk") {
      const a = stopRef(state, ix, par.from), b = stopRef(state, ix, s);
      const cross = crossingOf(ix, par.from, s);
      rev.push({ ...walkLeg(a.position, b.position, a.name, b.name), seconds: par.sec, ...(cross ? { cross } : {}) });
      s = par.from; continue;
    }
    const pat = ix.patterns[par.p]!;
    const board = stopRef(state, ix, par.board), alight = stopRef(state, ix, s);
    const path = pathOf(pat.shape);
    let line: GeoPoint[] = [board.position, alight.position];
    if (path) {
      const h0 = path.project(toWorld(board.position), 0, 0, 150), h1 = path.project(toWorld(alight.position), 0, 0, 150);
      if (h0 && h1 && h1.s > h0.s) line = path.slice(h0.s, h1.s);
    }
    const between: StopRef[] = [];
    for (let q = par.bi + 1; q < par.ai; q++) between.push(stopRef(state, ix, pat.stops[q]!));
    const headway = live.headway.get(pat.routeId) ?? DEFAULT_HEADWAY[pat.route.system];
    rev.push({
      kind: "ride", routeId: pat.routeId, shortName: pat.route.shortName, longName: pat.route.longName, headsign: shapeToward(state, pat.shape), system: pat.route.system,
      board, alight, stops: par.ai - par.bi, waitSeconds: par.wait, waitKind: par.liveWait ? "live" : "estimated",
      departAt: par.dep, arriveAt: par.arr, rideSeconds: par.arr - par.dep, line,
      headwaySeconds: headway, busId: par.bus?.id, busLabel: par.bus?.label, between,
      alerts: state.alertsByRoute.get(pat.routeId)?.length ?? 0, lowFrequency: headway > 900,
    });
    firstRide = { pat, bi: par.bi, ai: par.ai, dep: par.dep, live: !!par.liveWait };      // el último que se recorre hacia atrás es el primer bus del viaje
    s = par.from; round--;
    if (round < 0) return null;
  }
  const raw = [...rev.reverse(), ...legs.reverse()];
  // caminatas encadenadas (de una parada a otra y luego a otra) se dicen como una sola: «camina 8 min hasta …», no dos pasos seguidos
  const all: Leg[] = [];
  for (const l of raw) {
    const prev = all[all.length - 1];
    if (l.kind === "walk" && prev?.kind === "walk") {
      const cross = prev.cross === "bridge" || l.cross === "bridge" ? "bridge" : prev.cross ?? l.cross;
      all[all.length - 1] = { ...prev, to: l.to, toName: l.toName, meters: prev.meters + l.meters, seconds: prev.seconds + l.seconds, line: [...prev.line, ...l.line.slice(1)], ...(cross ? { cross } : {}) };
    } else all.push(l);
  }
  // trasbordo en la misma estación y del mismo costado: a qué lado queda el vagón al salir del bus
  all.forEach((l, i) => {
    const a = all[i - 1], b = all[i + 1];
    if (l.kind !== "walk" || l.cross || a?.kind !== "ride" || b?.kind !== "ride") return;
    const sa = ix.stopIdx.get(a.alight.id), sb = ix.stopIdx.get(b.board.id);
    if (sa == null || sb == null || !ix.station[sa] || ix.station[sa] !== ix.station[sb]) return;
    // lo que aprendieron los viajes reales manda sobre el cálculo con el mapa (vagones mal ubicados en el GTFS)
    const turn = ix.learned.get(`${a.alight.id}>${b.board.id}`)?.turn ?? exitTurn(a, b.board.position);
    if (turn) all[i] = { ...l, turn };
  });
  const shift = firstRide ? boardNearer(state, ix, all, firstRide, origin, nowSec) : 0;
  const rides = all.filter((l): l is RideLeg => l.kind === "ride");
  if (!rides.length) return null;
  // bajarse de una ruta para volver a tomar la misma (o su otro sentido) es ir y devolverse: no sirve… salvo que el primer bus no pare
  // donde te deja el segundo. Así se llega a una estación que funciona en un solo sentido: a SENA (solo hacia el norte, dic-2026) desde el
  // norte se va en la 4 hasta NQS - Calle 30 Sur y se regresa en la 4 hacia el norte; antes ese viaje se descartaba y, con «TransMilenio»,
  // no salía ninguna opción.
  // Solo vale como último bus, si te deja en la estación que elegiste, si no subiste al primero en ella misma y si el primero pasó junto a
  // ella sin parar (así no salen vueltas como «5 hasta De la Sabana y la 5 de regreso a Av. Jiménez»).
  const turnBack = (a: RideLeg, b: RideLeg, q: number) => {
    if (q !== rides.length - 1 || a.routeId === b.routeId || !dest.stopIds?.includes(b.alight.id) || dest.stopIds.includes(a.board.id) || hav(a.board.position, b.alight.position) < 400) return false;
    const shapes = state.network.shapes.get(a.routeId) ?? [];
    if (shapes.some((sh) => sh.stopIds.includes(b.alight.id))) return false;
    // que el primer bus pase junto al destino ENTRE donde te subes y donde te bajas (lo «pasaste de largo»), no en otra parte de su recorrido
    const near = (pts: readonly GeoPoint[], g: GeoPoint) => { let bi = -1, bd = Infinity; pts.forEach((pt, i) => { const d = hav(pt, g); if (d < bd) { bd = d; bi = i; } }); return { i: bi, d: bd }; };
    return shapes.some((sh) => {
      if (!sh.stopIds.includes(a.board.id) || !sh.stopIds.includes(a.alight.id)) return false;
      const from = near(sh.points, a.board.position).i, to = near(sh.points, a.alight.position).i;
      if (to <= from) return false;
      const mid = near(sh.points.slice(from, to + 1), b.alight.position);
      return mid.d < 300;
    });
  };
  for (let q = 1; q < rides.length; q++) {
    const a = rides[q - 1]!, b = rides[q]!;
    if ((state.routeFamily(a.routeId).includes(b.routeId) || a.shortName === b.shortName) && !turnBack(a, b, q)) return null;
  }
  // cambiar de bus para avanzar una sola parada no tiene sentido… salvo que esa parada quede lejos (un expreso que salta varias estaciones,
  // o el tramo que ahorra una caminata larga hasta el destino): solo se descarta si el salto es corto
  // un tramo de una parada muy corto no justifica cambiar de bus (se camina)… salvo el último, si te deja en la estación que elegiste:
  // «7 hasta Polo y el 4 una parada hasta Héroes» es llegar a Héroes sin caminar, que es lo que se pidió
  const intoStation = (r: RideLeg, i: number) => i === rides.length - 1 && !!dest.stopIds?.includes(r.alight.id);
  if (rides.length > 1 && rides.some((r, i) => r.stops < 2 && hav(r.board.position, r.alight.position) < SHORT_HOP_M && !intoStation(r, i))) return null;
  const arriveAt = run.best.find((b) => b.k === k && b.stop === stop)!.arrive + shift;
  const walk = all.filter((l): l is WalkLeg => l.kind === "walk");
  // salir de TransMilenio a la calle a mitad del viaje (bajarse en una estación y tomar el siguiente bus afuera): se paga otro pasaje
  let exits = 0;
  for (let q = 1; q < rides.length; q++) {
    const ka = ix.trunkKey[ix.stopIdx.get(rides[q - 1]!.alight.id) ?? -1] ?? "", kb = ix.trunkKey[ix.stopIdx.get(rides[q]!.board.id) ?? -1] ?? "";
    if (ka && kb !== ka) exits++;
  }
  return {
    ...(exits ? { exits } : {}),
    legs: all, departAt: nowSec, arriveAt, seconds: arriveAt - nowSec,
    walkMeters: walk.reduce((a, l) => a + l.meters, 0), walkSeconds: walk.reduce((a, l) => a + l.seconds, 0),
    waitSeconds: rides.reduce((a, l) => a + l.waitSeconds, 0), transfers: rides.length - 1, live: rides[0]!.waitKind === "live", tags: [],
  };
}

const sig = (it: Itinerary) => it.legs.filter((l): l is RideLeg => l.kind === "ride").map((l) => `${l.shortName}:${l.board.id}>${l.alight.id}`).join("|");

/** Subir más cerca. El buscador elige la parada que da la llegada más temprana, aunque sea por segundos; así, quien está al lado de un portal puede terminar
 *  enviado a la estación siguiente, más lejos, para tomar el mismo bus. Si la primera ruta del viaje pasa antes por una parada bastante más cercana a la persona
 *  (≥60 m menos de caminata) y subir ahí no la hace llegar más de 3 min tarde (o es el mismo bus en vivo y alcanza a llegar), se cambia a esa parada.
 *  Modifica `legs` y devuelve cuántos segundos se corre la llegada (0 si no cambió nada o si es el mismo bus). */
const portalGroups = new WeakMap<object, Map<string, number[]>>();
/** Metros de caminata hasta la plataforma más cercana del portal al que pertenece la parada `s` (o infinito si no es de un portal). */
function portalMeters(state: TransitState, ix: Index, s: number, from: GeoPoint): number {
  const stop = state.stopById(ix.stopIds[s]!), label = stop ? state.labelOf(stop) : undefined;
  if (!stop || !label?.platform) return Infinity;
  let groups = portalGroups.get(ix);
  if (!groups) {
    groups = new Map();
    ix.stopIds.forEach((id, i) => { const st = state.stopById(id), l = st ? state.labelOf(st) : undefined; if (l?.platform) (groups!.get(l.title) ?? groups!.set(l.title, []).get(l.title)!).push(i); });
    portalGroups.set(ix, groups);
  }
  let best = Infinity;
  for (const i of groups.get(label.title) ?? []) best = Math.min(best, hav(from, { lat: ix.lat[i]!, lon: ix.lon[i]! }) * WALK_DETOUR);
  return best;
}
function boardNearer(state: TransitState, ix: Index, legs: Leg[], fr: { pat: Pattern; bi: number; ai: number; dep: number; live: boolean }, origin: PlanPlace, nowSec: number): number {
  const ri = legs.findIndex((l) => l.kind === "ride"), ride = legs[ri];
  if (!ride || ride.kind !== "ride" || ri > 1 || fr.bi <= 0) return 0;
  const curWalk = ri === 1 && legs[0]!.kind === "walk" ? legs[0]!.meters : 0;
  let best: { u: number; walk: WalkLeg; dep: number; delta: number; wait: number } | null = null;
  for (let u = fr.bi - 1; u >= 0; u--) {
    const ref = stopRef(state, ix, fr.pat.stops[u]!), w = walkLeg(origin.position, ref.position, origin.name, ref.name);
    // un portal cuenta como un solo lugar: lo que se compara es qué tan lejos queda su plataforma más cercana (adentro se camina bajo techo hasta la propia)
    if (Math.min(w.meters, portalMeters(state, ix, fr.pat.stops[u]!, origin.position)) > curWalk - 60) continue;
    const ridePart = fr.pat.cum[fr.bi]! - fr.pat.cum[u]!, there = nowSec + w.seconds;
    let dep: number, delta: number, wait: number;
    if (fr.live) { dep = fr.dep - ridePart; if (there + 30 > dep) continue; delta = 0; wait = dep - there; }      // el mismo bus pasa antes por ahí: hay que alcanzarlo
    else { wait = ride.waitSeconds; dep = there + wait; delta = dep + ridePart - fr.dep; if (delta > 180) continue; }
    if (!best || w.meters < best.walk.meters) best = { u, walk: w, dep, delta, wait };
  }
  if (!best) return 0;
  const board = stopRef(state, ix, fr.pat.stops[best.u]!), extra: StopRef[] = [];
  for (let q = best.u + 1; q <= fr.bi; q++) extra.push(stopRef(state, ix, fr.pat.stops[q]!));
  const path = pathOf(fr.pat.shape);
  let line = ride.line;
  if (path) { const h0 = path.project(toWorld(board.position), 0, 0, 150), h1 = path.project(toWorld(ride.alight.position), 0, 0, 150); if (h0 && h1 && h1.s > h0.s) line = path.slice(h0.s, h1.s); }
  const arriveAt = ride.arriveAt + best.delta;
  legs[ri] = { ...ride, board, stops: ride.stops + (fr.bi - best.u), between: [...extra, ...ride.between], departAt: best.dep, arriveAt, rideSeconds: arriveAt - best.dep, waitSeconds: best.wait, line };
  if (ri === 1) { if (best.walk.meters > 20) legs[0] = best.walk; else { legs.splice(0, 1); } }
  else if (best.walk.meters > 20) legs.unshift(best.walk);
  // lo que sigue del viaje se corre lo mismo
  if (best.delta) for (const l of legs) if (l.kind === "ride" && l !== legs[legs.findIndex((x) => x.kind === "ride")]) { l.departAt += best.delta; l.arriveAt += best.delta; }
  return best.delta;
}

/** Planifica un viaje desde `origin` hasta `dest`, saliendo ahora. Devuelve de 0 a `limit` opciones ordenadas por llegada. */
/** A menos de esto, el destino es donde ya estás: no hay viaje que mostrar (antes salía «A pie 0 m»). */
export const ALREADY_THERE_M = 80;
/** ¿El destino es el mismo lugar que el origen? A menos de `ALREADY_THERE_M`, o la misma estación (comparten vagones). */
export function alreadyThere(origin: PlanPlace, dest: PlanPlace): boolean {
  if (hav(origin.position, dest.position) < ALREADY_THERE_M) return true;
  const a = new Set(origin.stopIds ?? []);
  return !!dest.stopIds?.some((id) => a.has(id));
}

export function planTrip(state: TransitState, origin: PlanPlace, dest: PlanPlace, opts: PlanOptions = {}): Itinerary[] {
  const list = planTripStations(state, origin, dest, opts);
  // si alguna opción te saca de TransMilenio a la calle a mitad del viaje (pagas otro pasaje), se busca también la mejor sin salir: la
  // búsqueda normal se queda con la más rápida y la de dentro del sistema, más lenta, a veces ni aparecía (el dueño, 2026-12-21: «no debe
  // sacar al usuario porque eso le hace pagar otro pasaje»)
  if (opts.stayInside || !list.some((x) => x.exits)) return list;
  const inside = planTripStations(state, origin, dest, { ...opts, stayInside: true }).filter((x) => !x.exits && x.legs.some((l) => l.kind === "ride"));
  if (!inside.length) return list;
  const seen = new Set(list.map(sig));
  // con una opción sin salir que llega a lo sumo 20 min después, las que salen sobran
  const merged = [...list, ...inside.filter((x) => !seen.has(sig(x)))].filter((a) => !a.exits || !inside.some((b) => b.arriveAt <= a.arriveAt + 1200));
  merged.sort((a, b) => (a.exits ? 1 : 0) - (b.exits ? 1 : 0) || a.arriveAt - b.arriveAt);
  const out = merged.slice(0, opts.limit ?? 7).map((x) => ({ ...x, tags: [] as string[] }));
  tagAll(out, [...out].filter((x) => !x.exits).sort((a, b) => a.arriveAt - b.arriveAt)[0] ?? out[0]!);
  return out;
}

function planTripStations(state: TransitState, origin: PlanPlace, dest: PlanPlace, opts: PlanOptions): Itinerary[] {
  const atStation = !!(origin.stopIds?.length || dest.stopIds?.length);
  if (atStation && opts.stationEdgeMeters == null) {
    const strict = planTripCore(state, origin, dest, { ...opts, stationEdgeMeters: 0 });
    if (strict.some((it) => it.legs.some((l) => l.kind === "ride"))) return strict;
    return planTripCore(state, origin, dest, { ...opts, stationEdgeMeters: STATION_EDGE_M });      // último recurso: caminar un poco fuera de la estación
  }
  return planTripCore(state, origin, dest, opts);
}

function planTripCore(state: TransitState, origin: PlanPlace, dest: PlanPlace, opts: PlanOptions = {}): Itinerary[] {
  const nowMs = opts.nowMs ?? Date.now(), nowSec = nowMs / 1000;
  const limit = opts.limit ?? 7, maxRounds = (opts.maxTransfers ?? 3) + 1, maxAccess = opts.maxAccessMeters ?? MAX_ACCESS_M;
  const ix = buildIndex(state);
  if (!ix.patterns.length) return [];
  timeIndex(state, ix, nowMs);
  let live = liveInfo(state, ix, nowMs, opts.scheduled);
  if (opts.stayInside) live = { ...live, stayInside: true };
  if (opts.systems) {
    // la persona eligió con qué viajar: las rutas de los demás sistemas se tratan como si no operaran
    const ok = new Set<SystemType>(opts.systems);
    // con «TransMilenio» y sin «Dual», los duales valen de estación a estación (para quien viaja son buses de TransMilenio en sus estaciones)
    const dualAtStations = ok.has("troncal") && !ok.has("dual");
    const dualIds = new Set<string>();
    live = { ...live, running: new Set([...live.running].filter((id) => {
      const r = state.routeById(id); if (!r) return false;
      if (ok.has(r.system)) return true;
      if (dualAtStations && r.system === "dual") { dualIds.add(id); return true; }
      return false;
    })) };
    if (dualIds.size) live.stationOnly = { routes: dualIds, trunk: trunkStopFlags(state, ix) };
  }

  // llegada real de los buses a las paradas cercanas al origen (para el tiempo de espera del primer bus)
  const liveEtas = new Map<number, Map<number, LiveBus[]>>();
  const access = stopsNear(ix, origin.position, maxAccess).sort((a, b) => a.m - b.m).slice(0, 24);
  if (live.hasLive) for (const a of access) {
    const per = new Map<number, LiveBus[]>();
    for (const row of upcomingAtStop(state, ix.stopIds[a.s]!, nowSec, 4)) {
      for (const p of ix.byRoute.get(row.route.id) ?? []) {
        const pat = ix.patterns[p]!;
        if (pat.shape.direction !== row.direction) continue;
        const i = pat.stops.indexOf(a.s); if (i < 0) continue;
        per.set(p, row.buses.map((b) => ({ eta: b.etaAt, id: b.vehicle.id, label: b.vehicle.plate || b.vehicle.label })).sort((x, y) => x.eta - y.eta));
      }
    }
    liveEtas.set(a.s, per);
  }

  const ends = endsOf(ix, origin, dest);
  // con una estación como origen o destino, poco a pie fuera de ella (lo normal es subir y bajar ahí mismo)
  const edge = opts.stationEdgeMeters ?? STATION_EDGE_M;
  const accessM = ends.from.size ? Math.min(maxAccess, edge) : maxAccess, egressM = ends.to.size ? Math.min(maxAccess, edge) : maxAccess;
  const fix = { from: streetFix(ix, origin.position, accessM, opts.streets), to: streetFix(ix, dest.position, egressM, opts.streets) };
  const candidates = new Map<string, Itinerary>();
  const banned = new Set<string>();
  for (let pass = 0; pass < 6; pass++) {
    const run = raptor(ix, live, origin.position, dest.position, nowSec, banned, liveEtas, maxRounds, accessM, egressM, ends, fix);
    if (!run.best.length) break;
    let fastest: Itinerary | null = null;
    for (const b of run.best) {
      const it = build(state, ix, live, run, b.k, b.stop, origin, dest, nowSec);
      if (!it) continue;
      if (!candidates.has(sig(it))) candidates.set(sig(it), it);
      if (!fastest || it.arriveAt < fastest.arriveAt) fastest = it;
    }
    // la siguiente pasada prohíbe la ruta que más se usa en la mejor opción, para encontrar alternativas distintas
    const main = fastest?.legs.filter((l): l is RideLeg => l.kind === "ride").sort((a, b) => b.rideSeconds - a.rideSeconds)[0];
    if (!main) break;
    banned.add(main.shortName);
  }

  // Llegar hasta la puerta: la búsqueda de arriba solo mira la hora de llegada, así que si bajarse antes y caminar 600 m tarda lo mismo
  // que hacer un trasbordo corto, nunca proponía el trasbordo. Cuando el destino tiene una parada o estación al lado (≤250 m) se busca
  // además cómo llegar justo ahí, sin esa caminata final: p. ej. «7 hasta Polo y B11 hasta Calle 85» en vez de solo «7 y caminar».
  if (stopsNear(ix, dest.position, DOOR_M).length || ends.to.size) {
    const doorBanned = new Set<string>();
    for (let pass = 0; pass < 3; pass++) {      // hasta tres alternativas distintas (la segunda y la tercera, sin la ruta principal de la anterior)
      const run = raptor(ix, live, origin.position, dest.position, nowSec, doorBanned, liveEtas, maxRounds, accessM, ends.to.size ? egressM : DOOR_M, ends, fix);
      let fastest: Itinerary | null = null;
      for (const b of run.best) {
        const it = build(state, ix, live, run, b.k, b.stop, origin, dest, nowSec);
        if (!it) continue;
        if (!candidates.has(sig(it))) candidates.set(sig(it), it);
        if (!fastest || it.arriveAt < fastest.arriveAt) fastest = it;
      }
      const main = fastest?.legs.filter((l): l is RideLeg => l.kind === "ride").sort((x, y) => y.rideSeconds - x.rideSeconds)[0];
      if (!main) break;
      doorBanned.add(main.shortName);
    }
  }

  // Seguir en el mismo bus y rematar con un bus corto hasta la puerta. Si la opción directa termina con una caminata larga
  // (p. ej. «7 hasta Polo y caminar 580 m»), lo natural es seguir en ese bus y cambiar a uno que llegue a la estación del destino
  // («7 hasta Escuela Militar y B11 hasta Calle 85», como lo propone TransMilenio). La búsqueda «hasta la puerta» de arriba no lo encuentra
  // porque solo se queda con las combinaciones más rápidas; aquí se buscan solo con las rutas de ese viaje y las que llegan al destino.
  const protect = new Set<string>();
  const doorStops = [...stopsNear(ix, dest.position, DOOR_FINISH_M), ...[...ends.to].map((s) => ({ s, m: 0 }))];
  if (doorStops.length) {
    const doorRoutes = new Set<string>();
    for (const d of doorStops) for (const a of ix.atStop[d.s] ?? []) doorRoutes.add(ix.patterns[a.p]!.route.shortName);
    const allNames = new Set(ix.patterns.map((pt) => pt.route.shortName));
    // hasta tres opciones con caminata final larga, una por cada primer bus distinto (las de menos trasbordos y que llegan antes)
    const seenFirst = new Set<string>();
    // con una estación como destino las opciones que terminan caminando ya no se ofrecen, pero sirven de punto de partida: «7 hasta Polo y
    // caminar» lleva a buscar «7 hasta Escuela Militar y B11 hasta la Calle 85». Se buscan aparte (sin mostrarlas).
    const seeds = [...candidates.values()];
    if (ends.to.size && egressM < MAX_ACCESS_M) {
      const loose = raptor(ix, live, origin.position, dest.position, nowSec, new Set<string>(), liveEtas, maxRounds, accessM, MAX_ACCESS_M, ends, fix);
      for (const b of loose.best) { const it = build(state, ix, live, loose, b.k, b.stop, origin, dest, nowSec); if (it) seeds.push(it); }
    }
    const longWalk = seeds.filter((it) => it.transfers >= 0 && it.transfers <= 1 && finalWalk(it) > LONG_FINAL_WALK_M)
      .sort((a, b) => a.transfers - b.transfers || a.arriveAt - b.arriveAt)
      .filter((it) => { const f = it.legs.find((l): l is RideLeg => l.kind === "ride")?.shortName ?? ""; if (seenFirst.has(f)) return false; seenFirst.add(f); return true; })
      .slice(0, 2);
    for (const base of longWalk) {
      const keep = new Set([...base.legs.filter((l): l is RideLeg => l.kind === "ride").map((l) => l.shortName), ...doorRoutes]);
      const onlyThese = new Set([...allNames].filter((n) => !keep.has(n)));
      // se sale solo de la parada donde se toma ese primer bus: si no, la búsqueda prefiere otras combinaciones y nunca prueba «seguir en el mismo»
      const baseFirst = base.legs.find((l): l is RideLeg => l.kind === "ride"), boardIx = baseFirst ? ix.stopIdx.get(baseFirst.board.id) : undefined;
      if (boardIx == null) continue;
      const from = new Map([[boardIx, ends.from.has(boardIx) ? 0 : walkMetersOf(origin.position, baseFirst!.board.position)]]);
      // varias formas de rematar: tras cada vuelta se quita la ruta con la que se remató, para ofrecer otras
      // («7 hasta Polo + 4», «7 hasta Escuela Militar + B11»…). Pedido del dueño: más opciones.
      const finishBanned = new Set(onlyThese);
      for (let pass = 0; pass < 3; pass++) {
        const run = raptor(ix, live, origin.position, dest.position, nowSec, finishBanned, liveEtas, maxRounds, 0, ends.to.size ? egressM : DOOR_FINISH_M, { from, to: ends.to });
        let lastRoute: string | null = null;
        for (const b of run.best) {
          const it = build(state, ix, live, run, b.k, b.stop, origin, dest, nowSec);
          if (!it || finalWalk(it) > LONG_FINAL_WALK_M) continue;
          // solo si de verdad sigue en el mismo primer bus del viaje directo (si no, ya lo cubren las búsquedas de arriba)
          const rides = it.legs.filter((l): l is RideLeg => l.kind === "ride");
          if (!rides[0] || rides[0].shortName !== baseFirst!.shortName) continue;
          const k = sig(it);
          if (!candidates.has(k)) candidates.set(k, it);
          protect.add(k);
          if (rides.length > 1) lastRoute = rides[rides.length - 1]!.shortName;
        }
        if (!lastRoute) break;
        finishBanned.add(lastRoute);
      }
    }
  }

  // a pie, si es corto
  const direct = hav(origin.position, dest.position);
  if (direct * WALK_DETOUR <= WALK_ONLY_MAX_M) {
    const w = walkLeg(origin.position, dest.position, origin.name, dest.name);
    candidates.set("walk", { legs: [w], departAt: nowSec, arriveAt: nowSec + w.seconds, seconds: w.seconds, walkMeters: w.meters, walkSeconds: w.seconds, waitSeconds: 0, transfers: -1, live: false, tags: [] });
  }

  const score = (x: Itinerary) => x.arriveAt + TRANSFER_PENALTY_S * Math.max(0, x.transfers);
  // la espera del primer bus sin bus en vivo: la hora del horario programado, si la hay (antes, media frecuencia «aprox.»)
  const withBuses = new Set<string>(); if (live.hasLive) for (const v of state.fleet.values()) withBuses.add(v.routeId);
  const liveRoute = (id: string) => state.routeFamily(id).some((r) => withBuses.has(r));
  let list = [...candidates.values()].map((it) => alignToSchedule(state, it, nowMs, liveRoute)).sort((a, b) => score(a) - score(b));
  if (!list.length) return [];
  // quita lo que otra opción supera claramente en todo: llega 5 min antes o más, con menos o igual trasbordos y caminata. Una opción con
  // otros buses que llega un par de minutos después se conserva: es una alternativa real (pedido del dueño: más opciones).
  const routesOf = (x: Itinerary) => x.legs.filter((l): l is RideLeg => l.kind === "ride").map((l) => l.shortName).join(">");
  list = list.filter((a, i) => protect.has(sig(a)) || !list.some((b, j) => j !== i && b.transfers <= a.transfers && b.walkMeters <= a.walkMeters + 50
    && (b.arriveAt <= a.arriveAt - 300 || (routesOf(b) === routesOf(a) && b.arriveAt <= a.arriveAt && (b.arriveAt < a.arriveAt || j < i)))));
  // salir de una estación a la calle para tomar otro bus es pagar otro pasaje (el dueño, 2026-12-21: «no debe sacar al usuario»): esas
  // opciones solo quedan si no hay ninguna sin salir que llegue a lo sumo 20 min después
  list = list.filter((a) => !a.exits || !list.some((b) => !b.exits && b.transfers >= 0 && b.arriveAt <= a.arriveAt + 1200));
  // y las que llegan mucho después de la mejor (más de 35 min o el doble del tiempo)
  // la referencia de «demasiado lenta» es la mejor que NO te saca de TransMilenio: si la única más rápida obliga a salir y pagar otro pasaje,
  // la de dentro del sistema no se pierde por tardar más (Calle 146 → Suba - Tv. 91 solo ofrecía salir en Alcalá y tomar un zonal)
  const inside = list.filter((x) => !x.exits && x.transfers >= 0);
  const best = [...(inside.length ? inside : list)].sort((a, b) => a.arriveAt - b.arriveAt)[0]!;
  // (una opción sin trasbordos se conserva aunque sea bastante más lenta: mucha gente prefiere no cambiar de bus)
  list = list.filter((a) => (protect.has(sig(a)) && a.seconds <= Math.max(best.seconds * 1.8, best.seconds + 1200)) || (a.transfers <= 0 ? a.seconds <= Math.max(best.seconds * 2.2, best.seconds + 1800) : a.seconds <= Math.max(best.seconds * 1.8, best.seconds + 900) && a.seconds <= best.seconds + 2400));
  list = [...list.slice(0, limit), ...list.slice(limit).filter((a) => protect.has(sig(a)))];      // el «mismo bus + uno corto» no se pierde por el tope

  tagAll(list, best);
  return list.map((it) => ({ ...it, transfers: Math.max(0, it.transfers) }));
}

/** Pone las etiquetas «Más rápida», «Menos trasbordos»… (`best`: la referencia para no marcar opciones que llegan mucho después). */
function tagAll(list: Itinerary[], best: Itinerary): void {
  const rideOnes = list.filter((x) => x.transfers >= 0);
  const mark = (it: Itinerary | undefined, tag: string) => { if (it && !it.tags.includes(tag)) it.tags.push(tag); };
  const earliest = [...list].sort((a, b) => a.arriveAt - b.arriveAt)[0];
  mark(earliest, earliest?.transfers === -1 ? "A pie" : "Más rápida");
  const fewest = [...rideOnes].sort((a, b) => a.transfers - b.transfers || a.arriveAt - b.arriveAt)[0];
  if (fewest && fewest !== earliest && fewest.arriveAt <= best.arriveAt + 15 * 60) mark(fewest, fewest.transfers === 0 ? "Sin trasbordos" : "Menos trasbordos");
  else if (fewest && fewest === earliest && fewest.transfers === 0) mark(fewest, "Sin trasbordos");
  const leastWalk = [...list].sort((a, b) => a.walkMeters - b.walkMeters || a.arriveAt - b.arriveAt)[0];
  if (leastWalk && leastWalk !== earliest && leastWalk.transfers >= 0 && leastWalk.arriveAt <= best.arriveAt + 15 * 60) mark(leastWalk, "Menos caminata");
}

/** Un cambio de bus dentro de un viaje: en qué estación (o paradero), de qué vagón a cuál y cuánto se camina. */
export interface TransferPoint {
  /** Nombre de la estación o paradero donde te bajas («Calle 72»). */
  station: string;
  /** Si el cambio es a otra estación o paradero, su nombre («NQS - Calle 75» → «Calle 75»); si no, igual a `station`. */
  boardStation: string;
  /** «vagón 2», «T5B»… si la parada es parte de una estación o portal. */
  fromWagon?: string; toWagon?: string;
  fromRoute: string; toRoute: string;
  meters: number; seconds: number;
  /** Hay que pasar al otro lado de la estación: subir al puente («bridge») o cruzar al otro costado («side»). */
  cross?: "bridge" | "side";
  /** Te bajas en una estación de TransMilenio y el siguiente bus se toma afuera: sales y pagas otro pasaje. */
  exit?: boolean;
  /** Al salir del bus, el vagón del siguiente queda a la izquierda o a la derecha. */
  turn?: "left" | "right";
  /** Te bajas y te subes en la misma parada (mismo vagón y costado). */
  same?: boolean;
  /** Índice del tramo del segundo bus en `legs` (para pintar el aviso de trasbordo justo antes). */
  legIndex: number;
}
/** Los trasbordos de un viaje, para decir claro dónde hay que cambiar de bus. */
export function transfersOf(state: TransitState, it: Itinerary): TransferPoint[] {
  const out: TransferPoint[] = [];
  let lastRide: RideLeg | null = null, walkM = 0, walkS = 0, cross: WalkLeg["cross"], turn: WalkLeg["turn"];
  it.legs.forEach((l, i) => {
    if (l.kind === "walk") { if (lastRide) { walkM += l.meters; walkS += l.seconds; cross = l.cross ?? cross; turn = l.turn ?? turn; } return; }
    if (lastRide) {
      const a = state.stopById(lastRide.alight.id), b = state.stopById(l.board.id);
      const la = a ? state.labelOf(a) : undefined, lb = b ? state.labelOf(b) : undefined;
      const station = la?.title ?? lastRide.alight.name, boardStation = lb?.title ?? l.board.name;
      const ix = buildIndex(state), ka = ix.trunkKey[ix.stopIdx.get(lastRide.alight.id) ?? -1] ?? "", kb = ix.trunkKey[ix.stopIdx.get(l.board.id) ?? -1] ?? "";
      const exit = !!ka && kb !== ka;
      out.push({ ...(exit ? { exit: true } : {}), station, boardStation, fromWagon: la?.wagon != null ? `vagón ${la.wagon}` : la?.platform, toWagon: lb?.wagon != null ? `vagón ${lb.wagon}` : lb?.platform, fromRoute: lastRide.shortName, toRoute: l.shortName, meters: walkM, seconds: walkS, legIndex: i, ...(cross ? { cross } : {}), ...(turn && !cross ? { turn } : {}), ...(lastRide.alight.id === l.board.id ? { same: true } : {}) });
    }
    lastRide = l; walkM = 0; walkS = 0; cross = undefined; turn = undefined;
  });
  return out;
}

/** Metros que se caminan al final (desde que se baja del último bus hasta el destino). */
export function finalWalk(it: Itinerary): number {
  const last = it.legs[it.legs.length - 1];
  return last && last.kind === "walk" && it.legs.some((l) => l.kind === "ride") ? last.meters : 0;
}

export type PlanSort = "mejor" | "rapida" | "trasbordos" | "caminata";
/** Ordena las opciones. «Mejor» pone primero las que no tienen trasbordos (aunque lleguen un poco después) y, dentro de cada grupo, la que llega antes. */
export function sortItineraries(list: readonly Itinerary[], by: PlanSort): Itinerary[] {
  const r = list.slice();
  if (by === "rapida") r.sort((a, b) => a.arriveAt - b.arriveAt);
  else if (by === "caminata") r.sort((a, b) => a.walkMeters - b.walkMeters || a.arriveAt - b.arriveAt);
  else if (by === "trasbordos") r.sort((a, b) => a.transfers - b.transfers || a.arriveAt - b.arriveAt);
  else {
    // «Mejor»: pocos cambios de bus y poca caminata. Una caminata final larga (cruzar avenidas desde otra estación) pesa como un trasbordo;
    // caminar todo el trayecto solo va primero si es corto. Dentro de cada grupo, la que llega antes.
    const walkOnly = (x: Itinerary) => !x.legs.some((l) => l.kind === "ride");
    // la caminata final larga pesa algo más que un trasbordo: «7 y B11 hasta la estación» va antes que «7 y caminar 580 m desde Polo»
    const weight = (x: Itinerary) => (walkOnly(x) ? (x.walkMeters <= 800 ? 0 : 2) : x.transfers + (finalWalk(x) > LONG_FINAL_WALK_M ? 1.5 : 0) + (x.walkMeters > 700 ? 1 : 0) + 3 * (x.exits ?? 0));
    // cada «peso» (un trasbordo, una caminata final larga) equivale a ~10 min: una opción con un trasbordo más que llega 25 min antes
    // va primero (antes «Mejor» ponía siempre primero la de menos trasbordos aunque tardara mucho más)
    r.sort((a, b) => a.arriveAt + 600 * weight(a) - (b.arriveAt + 600 * weight(b)) || a.arriveAt - b.arriveAt);
  }
  return r;
}

/** Por qué no se encontró nada: cuántas paradas hay cerca de cada punto y si hay rutas operando. */
export function diagnosePlan(state: TransitState, origin: PlanPlace, dest: PlanPlace, nowMs = Date.now()): { nearOrigin: number; nearDest: number; routesRunning: number; liveData: boolean } {
  const ix = buildIndex(state), live = liveInfo(state, ix, nowMs);
  return { nearOrigin: stopsNear(ix, origin.position, MAX_ACCESS_M).length, nearDest: stopsNear(ix, dest.position, MAX_ACCESS_M).length, routesRunning: live.running.size, liveData: live.hasLive };
}

/* ---------- búsqueda de lugares (paradas, estaciones y portales) ---------- */

/** Estaciones, portales y paradas que coinciden con el texto, como lugares donde empezar o terminar un viaje. */
export function searchPlanPlaces(state: TransitState, text: string, limit = 6): PlanPlace[] {
  const q = text.trim();
  if (q.length < 2) return [];
  return searchStopGroupsLite(state, q, limit);
}
/** «PORTAL 20 DE JULIO» → «Portal 20 de Julio»: algunos nombres vienen en mayúsculas sostenidas. */
export function tidyName(name: string): string {
  if (name !== name.toUpperCase() || !/[A-ZÁÉÍÓÚÑ]{4}/.test(name)) return name;
  const small = new Set(["de", "del", "la", "las", "el", "los", "y", "con"]);
  return name.toLowerCase().split(" ").map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
}
/** Qué es un grupo de paradas (portal, estación o paradero) y una línea que lo describe; con el nombre ya arreglado. Lo usan «Cómo llegar» y el buscador de paradas. */
export function describeStopGroup(state: TransitState, g: StopGroup): PlanPlace & { kind: "Estación" | "Portal" | "Paradero"; detail: string } {
    const portal = g.stops.some((s) => state.labelOf(s).platform), station = !portal && g.stops.some((s) => state.labelOf(s).wagon);
    const title = tidyName(g.title);
    const stopIds = g.stops.map((s) => s.id);
    if (portal) return { name: /^(portal|terminal)\b/i.test(title) ? title : `Portal ${title}`, position: g.position, kind: "Portal" as const, detail: "Portal de TransMilenio", stopIds };
    if (station) {
      const wagons = new Set(g.stops.map((s) => state.labelOf(s).wagon).filter(Boolean)).size;
      return { name: /^estaci[oó]n\b/i.test(title) ? title : `Estación ${title}`, position: g.position, kind: "Estación" as const, detail: `Estación de TransMilenio${wagons > 1 ? ` · ${wagons} vagones` : ""}`, stopIds };
    }
    // paradero de la calle: las rutas que pasan ayudan a reconocerlo
    const names = [...new Set(g.stops.flatMap((s) => routesAtStop(state, s.id).map((r) => r.shortName)))];
    // un paradero de la calle frente a una estación suele llamarse igual que ella: se rotula para no confundirlos
    return { name: /^(estaci[oó]n|portal)\b/i.test(title) ? `Paradero ${title}` : title, position: g.position, kind: "Paradero" as const, detail: names.length ? `Paradero · pasan ${names.slice(0, 4).join(", ")}${names.length > 4 ? "…" : ""}` : "Paradero" };
}
function searchStopGroupsLite(state: TransitState, q: string, limit: number): PlanPlace[] {
  return searchStopGroups(state, q, limit).map((g) => describeStopGroup(state, g));
}

/* ---------- con qué viajar ---------- */

/** Con qué viajar en «Cómo llegar»: todo, solo TransMilenio o solo SITP (2026-12-26, pedido del dueño: «uno dice me toca en TransMilenio o
 *  en SITP»; antes eran cuatro interruptores: TransMilenio, Dual, SITP zonal, Alimentador).
 *  «Solo TransMilenio» = troncales y cable; los duales valen ahí de estación a estación (ver `dualAtStations` en `planTrip`), porque dentro
 *  de las estaciones se toman como cualquier TransMilenio. «Solo SITP» = zonales, duales y alimentadores. */
export type TravelChoice = "todos" | ServiceGroup;
export const TRAVEL_CHOICES: readonly { key: TravelChoice; label: string; short: string }[] = [
  { key: "todos", label: "Todos los servicios", short: "Todos" },
  { key: "transmilenio", label: "Solo TransMilenio", short: "TransMilenio" },
  { key: "sitp", label: "Solo SITP", short: "SITP" },
];
const CHOICE_SYSTEMS: Record<ServiceGroup, SystemType[]> = { transmilenio: ["troncal", "cable"], sitp: ["zonal", "dual", "alimentador", "otro"] };
/** Los sistemas permitidos para `planTrip`, o `undefined` si están todos (sin filtro). */
export function systemsFor(choice: TravelChoice): SystemType[] | undefined {
  return choice === "todos" ? undefined : CHOICE_SYSTEMS[choice];
}


/* ---------- próximos buses de un tramo ---------- */

/** Un bus que puedes tomar en la parada de subida: cuándo pasa y de dónde sale ese dato. */
export interface LegDeparture { at: number; kind: "live" | "schedule" | "estimated"; busId?: string; label?: string }

/** El sentido de la ruta que va de la parada de subida a la de bajada (el que lleva el tramo). */
function legDirection(state: TransitState, leg: RideLeg): string | undefined {
  for (const sh of state.network.shapes.get(leg.routeId) ?? []) {
    const a = sh.stopIds.indexOf(leg.board.id), b = sh.stopIds.lastIndexOf(leg.alight.id);
    if (a >= 0 && b > a) return sh.direction;
  }
  return undefined;
}

/** Las horas programadas de la ruta por la parada de subida desde `fromSec` (segundos desde 1970). */
function scheduledAt(state: TransitState, leg: RideLeg, fromSec: number, nowMs: number, n: number): number[] {
  if (!state.departures.size) return [];
  const day = state.serviceEnds.dayAt(nowMs), base = nowMs / 1000 - day.secs;
  const rows = state.departures.nextAt(leg.board.id, day.type, fromSec - base, n + 2).filter((r) => r.routeId === leg.routeId && state.departures.goesTo(r.routeId, r.direction, leg.board.id, leg.alight.id));
  return rows.flatMap((r) => r.times.map((t) => base + t)).filter((t) => t >= fromSec).sort((a, b) => a - b).slice(0, n);
}

/** Los próximos `n` buses que puedes tomar en el tramo: los que vienen en vivo hacia la parada (desde que llegas a ella), y si no hay
 *  o no alcanzan, las horas del horario programado; sin horario, cada cuánto pasa. Es lo que se muestra como «llega en 4 min, luego 12 y 20». */
export function nextDepartures(state: TransitState, leg: RideLeg, nowMs: number, n = 3): LegDeparture[] {
  const nowSec = nowMs / 1000, reach = Math.max(nowSec, leg.departAt - leg.waitSeconds);
  const out: LegDeparture[] = [];
  if (state.fleet.size >= 50) {
    const dir = legDirection(state, leg);
    for (const row of upcomingAtStop(state, leg.board.id, nowSec, n + 1)) {
      if (row.route.id !== leg.routeId || (dir != null && row.direction !== dir)) continue;
      for (const b of row.buses) if (b.etaAt >= reach - 20) out.push({ at: Math.max(b.etaAt, nowSec), kind: "live", busId: b.vehicle.id, label: b.vehicle.plate || b.vehicle.label });
    }
  }
  out.sort((a, b) => a.at - b.at);
  if (out.length < n) {
    const after = out.length ? out[out.length - 1]!.at + 60 : reach;
    for (const t of scheduledAt(state, leg, after, nowMs, n - out.length)) out.push({ at: t, kind: "schedule" });
  }
  if (!out.length) out.push({ at: leg.departAt, kind: leg.waitKind });
  while (out.length < n && leg.headwaySeconds > 0 && leg.headwaySeconds <= 1800) out.push({ at: out[out.length - 1]!.at + leg.headwaySeconds, kind: "estimated" });
  return out.slice(0, n);
}

/** Si el primer bus del viaje no viene en vivo, su espera sale del horario programado: el viaje se corre a esa hora (subir en la
 *  próxima salida programada en vez de «media frecuencia»). Los tramos siguientes se corren lo mismo. */
function alignToSchedule(state: TransitState, it: Itinerary, nowMs: number, liveRoute: (routeId: string) => boolean): Itinerary {
  const i = it.legs.findIndex((l) => l.kind === "ride");
  const r = it.legs[i] as RideLeg | undefined;
  if (!r || r.waitKind !== "estimated" || liveRoute(r.routeId)) return it;
  const reach = r.departAt - r.waitSeconds;
  const t = scheduledAt(state, r, reach, nowMs, 1)[0];
  if (t == null || t - reach > Math.max(1800, 2 * r.headwaySeconds)) return it;
  const d = t - r.departAt;
  const legs = it.legs.map((l, j) => (l.kind !== "ride" || j < i ? l : j === i ? { ...l, departAt: t, arriveAt: l.arriveAt + d, waitSeconds: t - reach, waitKind: "schedule" as const } : { ...l, departAt: l.departAt + d, arriveAt: l.arriveAt + d }));
  return { ...it, legs, arriveAt: it.arriveAt + d, seconds: it.seconds + d, waitSeconds: it.waitSeconds + d };
}

/** Avisos sobre la parada de destino (o donde te bajas del último bus) para ponerlos arriba de los resultados de «Cómo llegar».
 *  Sin esto, una estación que funciona en un solo sentido (SENA, dic-2026) daba un camino que pasa de largo y regresa, sin decir por qué. */
export function destinationNotices(state: TransitState, dest: PlanPlace | null | undefined, its: readonly Itinerary[] | null | undefined): { alert: ServiceAlert; index: number }[] {
  const ids = new Set<string>(dest?.stopIds ?? []);
  for (const it of its ?? []) { const last = [...it.legs].reverse().find((l): l is RideLeg => l.kind === "ride"); if (last) ids.add(last.alight.id); }
  if (!ids.size) return [];
  return alertsFor(state, new Set(), ids).filter(({ alert }) => alert.stopIds.some((s) => ids.has(s))).slice(0, 2);
}

/** Cierres y novedades anunciadas que tocan lo que falta del viaje que sigues (desde el tramo `leg`): los mensajes propios, por ruta o por parada;
 *  los de estaciones, solo si pasas por ellas (un cierre en Calle 53 no le sirve a quien va en la 8 por otro lado). Los desvíos sueltos no van aquí. */
export function tripNotices(state: TransitState, it: Pick<Itinerary, "legs">, leg = 0): ServiceAlert[] {
  const rides = it.legs.slice(leg).filter((l): l is RideLeg => l.kind === "ride");
  const routes = new Set(rides.flatMap((l) => state.routeFamily(l.routeId))), stops = new Set(rides.flatMap((l) => [l.board.id, ...l.between.map((s) => s.id), l.alight.id]));
  const at = (a: ServiceAlert) => a.stopIds.some((s) => stops.has(s)), on = (a: ServiceAlert) => a.routeIds.some((id) => routes.has(id));
  return state.alerts.filter((a) => a.title && (at(a) || (on(a) && (a.own || !a.stopIds.length))))
    .sort((x, y) => Number(at(y)) - Number(at(x)) || Number(!!y.own) - Number(!!x.own)).slice(0, 2);
}
