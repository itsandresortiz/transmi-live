import { serviceDay, type DayType } from "./service-ends";

/** Tiempos programados por tramo (`schedule.json`, lo arma scripts/build_schedule.py). */
export interface SegmentSchedule {
  /** Franjas de cada factor de `scale`, en horas del día de SERVICIO (la madrugada sigue contando: 25 = 1 a. m.): [[0,5],[5,7],…]. No son iguales. */
  buckets: [number, number][];
  /** Fechas con un horario distinto al de su día de la semana (festivos): «AAAAMMDD» → tipo de día. */
  dates?: Record<string, DayType>;
  routes: Record<string, { stops: string[]; seg: number[]; scale?: Record<string, number[]> }>;
}

/** Segundos programados del tramo `i` de un recorrido a una hora: lo típico de la ruta por el factor de esa franja y tipo de día.
 *  Las franjas salen SIEMPRE del archivo: hasta el 2026-12-26 se suponían ocho de 3 h y se leía el factor de otra hora. */
export function plannedTime(sc: SegmentSchedule, shapes: Record<string, readonly string[]>): (key: string, i: number, t: number) => number | null {
  if (!sc.buckets?.length) throw new Error("el horario no trae sus franjas");
  const pairs = new Map<string, Map<string, number>>();
  return (key, i, t) => {
    const r = key.split("|")[0]!, route = sc.routes[r], ids = shapes[key];
    if (!route || !ids) return null;
    let m = pairs.get(r);
    if (!m) { m = new Map(); route.stops.forEach((id, j) => { const b = route.stops[j + 1]; if (b && route.seg[j]! > 0) m!.set(`${id}>${b}`, route.seg[j]!); }); pairs.set(r, m); }
    const sec = m.get(`${ids[i]}>${ids[i + 1]}`);
    if (!sec) return null;
    const { type, secs } = serviceDay(t * 1000, sc.dates), h = secs / 3600, b = sc.buckets.findIndex(([from, to]) => h >= from && h < to);
    return sec * (route.scale?.[type]?.[b] || 1);
  };
}
