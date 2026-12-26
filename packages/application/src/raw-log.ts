import type { VehicleReport } from "@transmi/domain";

/**
 * Las observaciones originales de los buses, sin interpretar (2026-12-26): a qué hora y dónde dijo estar cada uno, también las que el cálculo
 * de los pasos descarta (desvíos, saltos, buses sin ruta conocida). Con ellas y la red de ese día se puede volver a calcular todo lo demás
 * (metros sobre el recorrido, velocidad, dirección, cruce cercano, horas de paso) con una fórmula mejor. TransMilenio no manda velocidad,
 * rumbo ni precisión del GPS: esas tres solo se pueden calcular.
 */
/** Un rato de un bus con la misma ruta y viaje. `h`: hora programada de salida del viaje. `p`: de a tres, segundos y cienmilésimas de grado (~1,1 m) de latitud y longitud desde la
 *  observación anterior; la primera es `t`, `y`, `x`. `q`: última parada que informaba, desde qué observación y su número de orden: [lugar, código, orden, lugar, código, orden…]. */
export interface RawLine { b: string; r: string; v: string; h: string; t: number; y: number; x: number; p: number[]; q: (number | string)[] }
export interface RawPoint { bus: string; routeId: string; tripId: string; startTime: string; at: number; lat: number; lon: number; lastStopId: string; stopSequence: number }
interface Open { line: RawLine; t: number; y: number; x: number; n: number; stop: string; seq: number }

export class RawLog {
  private open = new Map<string, Open>();
  private done: RawLine[] = [];
  private seen = new Map<string, number>();
  add(reports: readonly VehicleReport[]): void {
    for (const v of reports) {
      if (!Number.isFinite(v.reportedAt) || v.reportedAt <= (this.seen.get(v.id) ?? -Infinity)) continue;      // la fuente repite cada reporte en varios lotes
      this.seen.set(v.id, v.reportedAt);
      const t = v.reportedAt, y = Math.round(v.position.lat * 1e5), x = Math.round(v.position.lon * 1e5), r = v.routeId ?? "", trip = v.tripId ?? "", stop = v.lastStopId ?? "", seq = v.stopSequence ?? -1, h = v.startTime ?? "";
      let o = this.open.get(v.id);
      if (!o || o.line.r !== r || o.line.v !== trip || o.line.h !== h) {
        if (o) this.done.push(o.line);
        this.open.set(v.id, (o = { line: { b: v.id, r, v: trip, h, t, y, x, p: [], q: [0, stop, seq] }, t, y, x, n: 0, stop, seq }));
        continue;
      }
      o.n++;
      o.line.p.push(t - o.t, y - o.y, x - o.x);
      if (stop !== o.stop || seq !== o.seq) { o.line.q.push(o.n, stop, seq); o.stop = stop; o.seq = seq; }
      o.t = t; o.y = y; o.x = x;
    }
  }
  /** Última hora vista de cada bus: con ella el turno siguiente no vuelve a guardar la misma observación. */
  save(): [string, number][] { return [...this.seen]; }
  load(seen: unknown): void { for (const [k, t] of Array.isArray(seen) ? (seen as [string, number][]) : []) if (Number.isFinite(t)) this.seen.set(k, t); }
  /** Entrega todo lo recogido; la observación siguiente de cada bus empieza otra línea. */
  drain(): RawLine[] {
    const out = [...this.done, ...[...this.open.values()].map((o) => o.line)];
    this.done = []; this.open.clear();
    return out;
  }
}
export function decodeRaw(l: RawLine): RawPoint[] {
  const out: RawPoint[] = [];
  let { t, y, x } = l, j = 0, stop = "", seq = -1;
  for (let i = 0; i <= l.p.length / 3; i++) {
    if (i) { t += l.p[i * 3 - 3]!; y += l.p[i * 3 - 2]!; x += l.p[i * 3 - 1]!; }
    while (j < l.q.length && l.q[j] === i) { stop = l.q[j + 1] as string; seq = l.q[j + 2] as number; j += 3; }
    out.push({ bus: l.b, routeId: l.r, tripId: l.v, startTime: l.h, at: t, lat: y / 1e5, lon: x / 1e5, lastStopId: stop, stopSequence: seq });
  }
  return out;
}
