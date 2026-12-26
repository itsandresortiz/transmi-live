import type { VehicleId } from "@transmi/domain";
import { shapeStops } from "./eta";
import type { TransitState } from "./transit-state";

/**
 * Historial de pasos de los buses por sus paradas (2026-12-26).
 *
 * TransMilenio no dice a qué hora llegó un bus a cada parada: solo manda dónde está cada ~30–60 s. Aquí se sigue a cada bus sobre su
 * recorrido y, cuando cruza la zona de una parada (±`ZONE_M`), se anota a qué hora entró y a qué hora salió, repartiendo el tiempo entre
 * los dos reportes que rodean el cruce. Son horas CALCULADAS con el GPS, no oficiales: por eso cada paso lleva `gap`, los segundos entre
 * esos reportes (el error máximo posible), y `still`, los segundos que de verdad se le vio detenido allí.
 */
export const ZONE_M = 30;
/** Versión del cálculo de los pasos: va escrita en cada archivo. Subirla (y anotarla en docs/HISTORIAL.md) cuando un cambio aquí, en cómo se
 *  ubica al bus en su recorrido o en sus umbrales dé horas distintas con los mismos datos. */
export const PASSES_ALGO = 1;
/** Más lejos de su recorrido que esto, el reporte no sirve para medir (desvío, patio, GPS malo). */
const OFF_ROUTE_M = 60;
/** Con más tiempo entre dos reportes no se sabe qué pasó en medio. */
const MAX_GAP_S = 300, MAX_SPEED = 28;
/** Retroceso que ya no es ruido del GPS: empezó otra vuelta (o se le ubicó mal). */
const BACK_M = 150;

export interface StopPass {
  /** Lugar de la parada en el recorrido. */
  i: number;
  /** Entrada a la zona de la parada (segundos desde 1970); `null` si no se vio (primera parada, o ya estaba allí al empezar a seguirlo). */
  in: number | null;
  /** Salida de la zona; `null` en la última parada. */
  out: number | null;
  /** Separación entre los reportes con que se calculó (la peor de las dos): cota del error. */
  gap: number;
  /** Segundos que se le vio detenido en la zona. */
  still: number;
  /** Retraso que informaba TransMilenio en ese momento (segundos; negativo = adelantado), si era reciente. */
  delay: number | null;
}
/** Un viaje observado (o el pedazo que se alcanzó a ver). */
export interface ObservedTrip { bus: VehicleId; key: string; trip: string; passes: StopPass[] }
interface Follow { /** Dónde queda cada parada del recorrido que se está siguiendo. */ stops: readonly number[]; trip: ObservedTrip; t: number; s: number; next: number; open: Map<number, { in: number | null; gap: number; still: number }>; back: number }

export interface PassCounters { reports: number; repeated: number; noRoute: number; offRoute: number; gaps: number; jumps: number; used: number; passes: number }
const zero = (): PassCounters => ({ reports: 0, repeated: 0, noRoute: 0, offRoute: 0, gaps: 0, jumps: 0, used: 0, passes: 0 });

/** Clave de un recorrido: ruta, sentido y cuál de sus trazados. */
export const shapeKey = (routeId: string, direction: string | number, n: number) => `${routeId}|${direction}|${n}`;

export class PassRecorder {
  counters = zero();
  private follow = new Map<VehicleId, Follow>();
  private seenAt = new Map<VehicleId, number>();
  private closed: ObservedTrip[] = [];

  constructor(private readonly state: TransitState) {}

  /** Revisa la flota tras aplicar un lote. `delayOf` da el retraso oficial vigente del bus, o `null`. */
  observe(delayOf: (busId: VehicleId) => number | null = () => null): void {
    const c = this.counters;
    for (const v of this.state.fleet.values()) {
      if (v.reportedAt <= (this.seenAt.get(v.id) ?? -Infinity)) continue;        // el mismo reporte de la vez pasada, o uno más viejo
      this.seenAt.set(v.id, v.reportedAt);
      c.reports++;
      const seq = this.state.sequenceForDisplay(v), info = seq && shapeStops(this.state, seq.shape);
      if (!seq || !info) { c.noRoute++; continue; }
      const hit = info.path.project(v.world, 0, 0, OFF_ROUTE_M), a = info.s[seq.index], b = info.s[seq.index + 1] ?? a;
      // en rutas que pasan dos veces por la misma calle, el punto tiene que caer en el tramo donde se ubicó al bus
      if (!hit || a == null || b == null || hit.s < a - 150 || hit.s > b + 150) { c.offRoute++; continue; }
      const n = (this.state.network.shapes.get(seq.shape.routeId) ?? []).indexOf(seq.shape);
      const key = shapeKey(seq.shape.routeId, seq.shape.direction, Math.max(0, n)), trip = v.tripId ?? "", t = v.reportedAt;
      const f = this.follow.get(v.id);
      if (!f || f.trip.key !== key || f.trip.trip !== trip) { this.start(v.id, key, trip, t, hit.s, info.s); continue; }
      // la red se actualiza a diario: si a este recorrido le cambiaron las paradas, lo que se venía siguiendo ya no cuadra con la lista nueva
      if (f.stops !== info.s) {
        if (f.stops.length !== info.s.length || f.stops.some((m, i) => Math.abs(m - info.s[i]!) > 5)) { this.start(v.id, key, trip, t, hit.s, info.s); continue; }
        f.stops = info.s;
      }
      const dt = t - f.t;
      if (dt > MAX_GAP_S) { c.gaps++; this.start(v.id, key, trip, t, hit.s, info.s); continue; }
      if (hit.s < f.s - BACK_M) {
        // un solo salto atrás puede ser un punto malo: se espera a que se repita antes de darlo por otra vuelta
        c.jumps++;
        if (++f.back >= 3) this.start(v.id, key, trip, t, hit.s, info.s);
        continue;
      }
      if ((hit.s - f.s) / Math.max(1, dt) > MAX_SPEED) { c.jumps++; if (++f.back >= 3) this.start(v.id, key, trip, t, hit.s, info.s); continue; }
      f.back = 0;
      c.used++;
      this.advance(f, t, Math.max(f.s, hit.s), info.s, delayOf(v.id));
    }
  }

  private start(bus: VehicleId, key: string, trip: string, t: number, s: number, stops: readonly number[]): void {
    this.close(bus);
    const f: Follow = { stops, trip: { bus, key, trip, passes: [] }, t, s, next: 0, open: new Map(), back: 0 };
    // las paradas que ya quedaron atrás no se vieron; si está dentro de una zona, se le verá salir pero no llegar
    while (f.next < stops.length && stops[f.next]! + ZONE_M <= s) f.next++;
    for (let i = f.next; i < stops.length && stops[i]! - ZONE_M <= s; i++) f.open.set(i, { in: null, gap: 0, still: 0 });
    this.follow.set(bus, f);
  }

  private advance(f: Follow, t: number, s: number, stops: readonly number[], delay: number | null): void {
    const dt = t - f.t, ds = s - f.s, at = (m: number) => Math.round(ds > 0 ? f.t + (dt * (m - f.s)) / ds : t);
    if (ds <= 5) for (const o of f.open.values()) o.still += dt;
    for (let i = f.next; i < stops.length; i++) {
      const lo = stops[i]! - ZONE_M, hi = stops[i]! + ZONE_M;
      if (lo > s) break;
      let o = f.open.get(i);
      if (!o) f.open.set(i, (o = { in: at(Math.max(lo, f.s)), gap: dt, still: 0 }));
      const last = i === stops.length - 1;
      if (!last && hi > s) continue;
      // al final del recorrido el bus no «sale»: cuenta su llegada
      if (!last || o.in != null) { f.trip.passes.push({ i, in: o.in, out: last ? null : at(hi), gap: last ? o.gap : Math.max(o.gap, dt), still: o.still, delay }); this.counters.passes++; }
      f.open.delete(i);
      f.next = i + 1;
    }
    f.t = t; f.s = s;
  }

  private close(bus: VehicleId): void {
    const f = this.follow.get(bus);
    if (f?.trip.passes.length) this.closed.push(f.trip);
    this.follow.delete(bus);
  }

  /** Entrega lo observado desde la última vez y sigue con los mismos buses (el viaje continúa en el pedazo siguiente). */
  drain(nowSec: number): { trips: ObservedTrip[]; counters: PassCounters } {
    for (const [bus, f] of this.follow) if (nowSec - f.t > MAX_GAP_S * 2) this.close(bus);
    for (const [bus, at] of this.seenAt) if (nowSec - at > 3600) this.seenAt.delete(bus);
    const trips = this.closed;
    this.closed = [];
    for (const f of this.follow.values()) {
      if (f.trip.passes.length) trips.push(f.trip);
      f.trip = { ...f.trip, passes: [] };
    }
    const counters = this.counters;
    this.counters = zero();
    return { trips, counters };
  }

  /** Dónde iba cada bus, para que la corrida siguiente no pierda los pasos del cambio de turno. */
  save(): { buses: unknown[]; stops: Record<string, number[]> } {
    const stops: Record<string, number[]> = {};
    for (const f of this.follow.values()) stops[f.trip.key] ??= f.stops.map((m) => Math.round(m * 10) / 10);
    return { buses: [...this.follow].map(([bus, f]) => [bus, f.trip.key, f.trip.trip, f.t, f.s, f.next, [...f.open]]), stops };
  }
  load(saved: { buses?: unknown; stops?: Record<string, number[]> }): number {
    for (const x of Array.isArray(saved.buses) ? saved.buses : []) {
      const [bus, key, trip, t, s, next, open] = x as [string, string, string, number, number, number, [number, { in: number | null; gap: number; still: number }][]];
      if (typeof bus !== "string" || !Number.isFinite(t) || !Number.isFinite(s)) continue;
      const at = saved.stops?.[key];
      if (!at) continue;
      this.follow.set(bus, { stops: at, trip: { bus, key, trip, passes: [] }, t, s, next, open: new Map(open), back: 0 });
      this.seenAt.set(bus, t);
    }
    return this.follow.size;
  }
}

/* ---------- formato en archivo: una línea por viaje ---------- */

/** `p` son grupos de 6 números: parada, segundos desde la salida anterior (o desde `t`) hasta la llegada, segundos en la zona, `gap`, `still`
 *  y retraso oficial. Lo que no se sabe va como `null`. Con diferencias en vez de horas completas el archivo pesa varias veces menos. */
export interface TripLine { b: string; k: string; v: string; t: number; p: (number | null)[] }
export function encodeTrip(o: ObservedTrip): TripLine | null {
  const first = o.passes[0];
  if (!first) return null;
  const t = first.in ?? first.out!;
  let ref = t;
  const p: (number | null)[] = [];
  for (const x of o.passes) {
    // si falta la entrada, la referencia pasa a ser la salida (y al revés): nunca se inventa la que falta
    p.push(x.i, x.in == null ? null : x.in - ref, x.out == null ? null : x.out - (x.in ?? ref), x.gap, x.still, x.delay);
    ref = x.out ?? x.in!;
  }
  return { b: o.bus, k: o.key, v: o.trip, t, p };
}
export function decodeTrip(l: TripLine): StopPass[] {
  const out: StopPass[] = [];
  let ref = l.t;
  for (let j = 0; j + 5 < l.p.length; j += 6) {
    const [i, a, d, gap, still, delay] = l.p.slice(j, j + 6) as [number, number | null, number | null, number, number, number | null];
    const enter = a == null ? null : ref + a, leave = d == null ? null : (enter ?? ref) + d;
    out.push({ i, in: enter, out: leave, gap, still, delay });
    ref = leave ?? enter ?? ref;
  }
  return out;
}

/** Une los pedazos de un mismo viaje (cada archivo parcial corta los que iban en camino) y quita pasos repetidos. */
export function joinTrips(lines: readonly TripLine[]): TripLine[] {
  const by = new Map<string, TripLine[]>();
  for (const l of lines) { const k = `${l.b}|${l.k}|${l.v}`; (by.get(k) ?? by.set(k, []).get(k)!).push(l); }
  const out: TripLine[] = [];
  for (const list of by.values()) {
    list.sort((a, b) => a.t - b.t);
    let cur: ObservedTrip | null = null;
    const push = () => { const l = cur && encodeTrip(cur); if (l) out.push(l); };
    for (const l of list) {
      const passes = decodeTrip(l), last: StopPass | undefined = cur?.passes[cur.passes.length - 1];
      const until = last ? (last.out ?? last.in!) : -Infinity;
      // empieza antes de donde ya se iba: es el mismo pedazo otra vez (solo sirve lo que le falte). Si no, sigue el viaje cuando las paradas
      // van en orden y no pasó media hora; de lo contrario es otra vuelta
      const repeated = last && l.t < until, goesOn = last && !repeated && l.t - until < 1800 && passes[0]!.i >= last.i;
      if (repeated || goesOn) cur!.passes.push(...passes.filter((x) => x.i > last!.i && (x.in ?? x.out!) >= until - 1));
      else { push(); cur = { bus: l.b, key: l.k, trip: l.v, passes }; }
    }
    push();
  }
  return out.sort((a, b) => a.t - b.t || (a.b < b.b ? -1 : 1));
}

/* ---------- resumen del día por recorrido y hora ---------- */

export interface HourSummary {
  /** Pasos y buses distintos. */
  n: number; buses: number;
  /** Intervalo real entre buses en una misma parada: mediana y peor 10 % (segundos). */
  every: number | null; every90: number | null; intervals: number;
  /** Buses pegados: intervalos de ≤60 s o de menos de la cuarta parte de lo normal en ese recorrido y hora. Huecos: más del doble. */
  bunched: number; holes: number;
  /** Retraso oficial: mejor 10 %, mediana y peor 10 %, y cuántos pasos lo traían. */
  late: [number, number, number] | null; lateN: number;
  /** Segundos reales y programados de los mismos tramos (solo donde hay los dos). */
  real: number; planned: number;
}
const pct = (sorted: readonly number[], p: number) => sorted[Math.round(p * (sorted.length - 1))]!;
const asc = (a: number[]) => a.sort((x, y) => x - y);

/** `hourOf` da la hora local de un instante; `planned(clave, tramo, hora)` los segundos programados del tramo, si se conocen. */
export function summarizeDay(lines: readonly TripLine[], hourOf: (t: number) => number, planned: (key: string, i: number, t: number) => number | null = () => null): Record<string, HourSummary> {
  type Acc = { n: number; buses: Set<string>; late: number[]; real: number; planned: number; gaps: number[] };
  const acc = new Map<string, Acc>(), at = new Map<string, number[]>();
  const of = (key: string, t: number) => { const k = `${key}|${hourOf(t)}`; return acc.get(k) ?? acc.set(k, { n: 0, buses: new Set(), late: [], real: 0, planned: 0, gaps: [] }).get(k)!; };
  for (const l of lines) {
    let prev: StopPass | null = null;
    for (const x of decodeTrip(l)) {
      const t = x.in ?? x.out!, a = of(l.k, t);
      a.n++; a.buses.add(l.b);
      if (x.delay != null && Math.abs(x.delay) <= 7200) a.late.push(x.delay);
      // la primera parada (salida del portal) no dice cada cuánto pasa: allí esperan varios buses juntos
      if (x.i > 0 && x.in != null) { const k = `${l.k}#${x.i}`; (at.get(k) ?? at.set(k, []).get(k)!).push(x.in); }
      if (prev && prev.i + 1 === x.i && prev.out != null && x.in != null) {
        const sec = planned(l.k, prev.i, prev.out);
        // los tiempos programados van de llegada a llegada: se suma lo que estuvo en la parada, si se vio completo
        if (sec && prev.in != null) { a.real += x.in - prev.in; a.planned += sec; }
      }
      prev = x;
    }
  }
  for (const [k, list] of at) {
    asc(list);
    for (let i = 1; i < list.length; i++) { const d = list[i]! - list[i - 1]!; if (d <= 7200) of(k.slice(0, k.lastIndexOf("#")), list[i]!).gaps.push(d); }
  }
  const out: Record<string, HourSummary> = {};
  for (const [k, a] of [...acc].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
    asc(a.gaps); asc(a.late);
    const mid = a.gaps.length ? pct(a.gaps, 0.5) : null, close = mid == null ? 0 : Math.max(60, mid / 4);
    out[k] = {
      n: a.n, buses: a.buses.size, every: mid, every90: a.gaps.length ? pct(a.gaps, 0.9) : null, intervals: a.gaps.length,
      bunched: a.gaps.filter((g) => g <= close).length, holes: mid == null ? 0 : a.gaps.filter((g) => g > 2 * mid).length,
      late: a.late.length ? [pct(a.late, 0.1), pct(a.late, 0.5), pct(a.late, 0.9)] : null, lateN: a.late.length, real: Math.round(a.real), planned: Math.round(a.planned),
    };
  }
  return out;
}
