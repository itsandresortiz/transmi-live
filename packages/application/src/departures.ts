import { type DayType } from "./service-ends";

/** Horas de salida programadas por ruta y sentido, y cuánto tarda cada recorrido en llegar a cada parada (sale del horario del GTFS). */
export interface DeparturesData {
  v: number;
  routes: Record<string, Record<string, { stops: string[]; off: number[]; /** Rutas por frecuencia (TransMiCable): [desde, hasta, cada N s] por tipo de día. */ freq?: Partial<Record<DayType, [number, number, number][]>> } & Partial<Record<DayType, number[]>>>>;
}
export interface ScheduledPass { routeId: string; direction: string; /** Segundos desde la medianoche del día de servicio (puede pasar de 86 400). */ times: number[] }

const decode = (d: readonly number[]): number[] => { let t = 0; return d.map((x) => (t += x)); };

/** Qué dice el horario programado (no son buses en vivo): próximas horas de paso por una parada y frecuencia a cierta hora. */
export class Departures {
  private data: DeparturesData["routes"] = {};
  private starts = new Map<string, number[]>();
  private byStop: Map<string, { routeId: string; direction: string; index: number }[]> | null = null;
  get size(): number { return Object.keys(this.data).length; }

  load(d: DeparturesData): void { this.data = d.routes ?? {}; this.starts.clear(); this.byStop = null; }

  private startsOf(routeId: string, direction: string, type: DayType): number[] {
    const key = `${routeId}|${direction}|${type}`;
    let v = this.starts.get(key);
    if (!v) { const enc = this.data[routeId]?.[direction]?.[type]; v = enc ? decode(enc) : []; this.starts.set(key, v); }
    return v;
  }

  /** Cada cuántos segundos pasa la ruta a esa hora, si va por frecuencia (TransMiCable: 10–16 s), o `null`. También dice cuándo abre
   *  y cierra ese día (segundos del día de servicio). */
  frequencyOf(routeId: string, type: DayType, secs: number): { every: number | null; opens: number; closes: number } | null {
    let opens = Infinity, closes = -Infinity, every: number | null = null;
    for (const e of Object.values(this.data[routeId] ?? {})) for (const [a, b, hw] of e.freq?.[type] ?? []) {
      opens = Math.min(opens, a); closes = Math.max(closes, b);
      if (secs >= a && secs < b) every = every == null ? hw : Math.min(every, hw);
    }
    return Number.isFinite(opens) ? { every, opens, closes } : null;
  }

  /** Ventanas de frecuencia de la ruta ese tipo de día: [desde, hasta, cada N s] (segundos del día de servicio). */
  windowsOf(routeId: string, type: DayType): readonly [number, number, number][] {
    return Object.values(this.data[routeId] ?? {})[0]?.freq?.[type] ?? [];
  }

  /** El recorrido de una ruta (su primera variante) con lo que tarda en llegar a cada parada desde que sale (s). */
  scheduleOf(routeId: string): { stops: readonly string[]; off: readonly number[] } | null {
    const e = Object.values(this.data[routeId] ?? {})[0];
    return e ? { stops: e.stops, off: e.off } : null;
  }

  /** ¿Ese sentido de la ruta pasa por `fromStop` y después por `toStop`? (las claves de sentido del horario no son las del GTFS) */
  goesTo(routeId: string, direction: string, fromStop: string, toStop: string): boolean {
    const s = this.data[routeId]?.[direction]?.stops;
    if (!s) return false;
    const a = s.indexOf(fromStop);
    return a >= 0 && s.indexOf(toStop, a + 1) > a;
  }

  /** Última parada del recorrido (su destino). */
  terminusOf(routeId: string, direction: string): string | undefined { const s = this.data[routeId]?.[direction]?.stops; return s?.[s.length - 1]; }

  private stopIndex(): Map<string, { routeId: string; direction: string; index: number }[]> {
    if (!this.byStop) {
      this.byStop = new Map();
      for (const [routeId, dirs] of Object.entries(this.data))
        for (const [direction, e] of Object.entries(dirs)) e.stops.forEach((s, index) => (this.byStop!.get(s) ?? this.byStop!.set(s, []).get(s)!).push({ routeId, direction, index }));
    }
    return this.byStop;
  }

  /** La última hora de paso de cada ruta y sentido por la parada en ese tipo de día (segundos del día de servicio). */
  lastAt(stopId: string, type: DayType): { routeId: string; direction: string; time: number }[] {
    const out: { routeId: string; direction: string; time: number }[] = [];
    for (const { routeId, direction, index } of this.stopIndex().get(stopId) ?? []) {
      const e = this.data[routeId]![direction]!, off = e.off[index];
      if (off == null || index === e.stops.length - 1) continue;
      const starts = this.startsOf(routeId, direction, type);
      if (starts.length) out.push({ routeId, direction, time: starts[starts.length - 1]! + off });
    }
    return out.sort((a, b) => a.time - b.time);
  }

  /** Horario de un recorrido visto desde sus paradas: la próxima hora programada de paso por cada una (desde `secs`) y las próximas `n`
   *  salidas desde la primera. Las claves de sentido del horario no son las del GTFS: se busca el sentido de la ruta que recorre esas
   *  paradas en ese orden (el que más comparte). Devuelve `null` si no hay horario para ese recorrido ese tipo de día. */
  passesAlong(routeId: string, stopIds: readonly string[], type: DayType, secs: number, n = 2): { starts: number[]; at: Map<string, number> } | null {
    let best: { stops: string[]; off: number[] } | null = null, bestDir = "", bestHit = 0;
    for (const [direction, e] of Object.entries(this.data[routeId] ?? {})) {
      let hit = 0, j = 0;
      for (const s of stopIds) { const k = e.stops.indexOf(s, j); if (k >= 0) { hit++; j = k + 1; } }       // solo cuenta en orden
      if (hit >= 2 && hit > bestHit) { best = e; bestDir = direction; bestHit = hit; }
    }
    if (!best) return null;
    const starts = this.startsOf(routeId, bestDir, type);
    if (!starts.length) return null;
    const firstAfter = (off: number): number | undefined => {
      let lo = 0, hi = starts.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (starts[mid]! + off < secs - 30) lo = mid + 1; else hi = mid; }
      return lo < starts.length ? starts[lo]! + off : undefined;
    };
    const at = new Map<string, number>();
    let j = 0;
    for (const s of stopIds) {
      const k = best.stops.indexOf(s, j);
      if (k < 0) continue;
      j = k + 1;
      const off = best.off[k];
      if (off == null) continue;
      const t = firstAfter(off);
      if (t != null) at.set(s, t);
    }
    const k0 = best.stops.indexOf(stopIds[0] ?? ""), off0 = k0 >= 0 ? best.off[k0] ?? 0 : 0;
    let lo = 0, hi = starts.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (starts[mid]! + off0 < secs - 30) lo = mid + 1; else hi = mid; }
    return { starts: starts.slice(lo, lo + n).map((x) => x + off0), at };
  }

  /** Próximas `n` horas de paso de cada ruta y sentido por la parada, desde `secs` (segundos del día de servicio). */
  nextAt(stopId: string, type: DayType, secs: number, n = 3): ScheduledPass[] {
    const out: ScheduledPass[] = [];
    for (const { routeId, direction, index } of this.stopIndex().get(stopId) ?? []) {
      const off = this.data[routeId]![direction]!.off[index];
      if (off == null || index === this.data[routeId]![direction]!.stops.length - 1) continue;       // la última parada de un recorrido solo es de llegada
      const starts = this.startsOf(routeId, direction, type);
      let lo = 0, hi = starts.length;                                                                 // primera salida cuyo paso por la parada es >= secs
      while (lo < hi) { const mid = (lo + hi) >> 1; if (starts[mid]! + off < secs - 30) lo = mid + 1; else hi = mid; }
      const times = starts.slice(lo, lo + n).map((s) => s + off);
      if (times.length) out.push({ routeId, direction, times });
    }
    return out.sort((a, b) => a.times[0]! - b.times[0]!);
  }

  /** Cada cuántos segundos sale un bus de la ruta alrededor de `secs` (mediana de los intervalos de la hora anterior y siguiente). */
  headwayAt(routeId: string, type: DayType, secs: number): number | undefined {
    const gaps: number[] = [];
    for (const direction of Object.keys(this.data[routeId] ?? {})) {
      const s = this.startsOf(routeId, direction, type).filter((t) => t >= secs - 3600 && t <= secs + 3600);
      for (let i = 1; i < s.length; i++) gaps.push(s[i]! - s[i - 1]!);
    }
    if (!gaps.length) return undefined;
    gaps.sort((a, b) => a - b);
    return gaps[Math.floor(gaps.length / 2)];
  }
}
