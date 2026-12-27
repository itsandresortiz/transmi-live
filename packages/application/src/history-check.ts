import { decodeTrip, type HourSummary, type StopPass, type TripLine } from "./stop-passes";

/**
 * Control de calidad del historial de buses (2026-12-26): con lo guardado de un día dice si se puede confiar en él, y por qué no.
 * No corrige nada: cuenta huecos, repetidos, horas imposibles y diferencias entre los pasos y su resumen.
 */
/** Un pedazo de grabación (cada ~30 min): de cuándo a cuándo, cuántos pasos dio y ratos en que TransMilenio no mandó nada nuevo. */
export interface RecordedPart { from: number; to: number; passes: number; batches: number; failed: number; /** Buses que siguió del turno anterior. */ resumed?: number; silences?: [number, number][] }
export interface Hole { from: number; to: number; /** Nosotros no grabamos, o la fuente no mandó datos nuevos. */ why: "grabacion" | "fuente" }
/** El relevo entre turnos no pierde nada si el siguiente continúa los mismos buses antes de este tiempo. */
export const BRIDGE_S = 280;
/** ¿Trae el lote algún bus que haya reportado en los últimos 5 min? Un archivo nuevo pero vacío (o con lo mismo de hace rato) es silencio de la fuente. */
export const hasFresh = (fleet: readonly { reportedAt: number }[], now: number) => fleet.some((v) => now - v.reportedAt <= 300);
const BOGOTA = 5 * 3600, HOUR = 3600;
/** El día de servicio va de 3 a. m. a 3 a. m.; las horas en que de verdad hay buses, de 4 a. m. a 11 p. m. */
export function dayWindow(day: string) {
  const start = Date.parse(`${day}T03:00:00Z`) / 1000 + BOGOTA;
  return { start, end: start + 24 * HOUR, busFrom: start + HOUR, busTo: start + 20 * HOUR };
}
export function findHoles(day: string, parts: readonly RecordedPart[]): Hole[] {
  const { start, end } = dayWindow(day), out: Hole[] = [];
  let at = start;
  for (const p of [...parts].sort((a, b) => a.from - b.from)) {
    // unos segundos entre pedazos son normales; un relevo que siguió los mismos buses tampoco pierde pasos
    if (p.from - at > 30 && !(p.resumed && p.from - at <= BRIDGE_S)) out.push({ from: at, to: Math.min(p.from, end), why: "grabacion" });
    for (const [a, b] of p.silences ?? []) if (b - a > 300) out.push({ from: a, to: b, why: "fuente" });
    at = Math.max(at, p.to);
  }
  if (end - at > 30) out.push({ from: at, to: end, why: "grabacion" });
  return out.filter((h) => h.to > h.from);
}

export interface DayCheck {
  verdict: "bueno" | "con huecos" | "incompleto" | "revisar";
  reasons: string[];
  buses: number; trips: number; passes: number; routes: number; stops: number;
  /** Recorridos (los pedazos de un mismo viaje, juntos) según cuántas de sus paradas quedaron registradas. */
  journeys: number; full: number; half: number; short: number;
  /** % de buses con al menos un recorrido completo. */
  busesFull: number;
  duplicates: number; overlaps: number; inconsistent: number;
  /** Pasos con llegada y salida; sin llegada (ya estaba allí al empezar a verlo); sin salida (última parada). */
  both: number; noArrival: number; noDeparture: number;
  gap: { p50: number; p90: number; over60: number; over120: number };
  /** % de pasos con retraso oficial. */
  delay: number;
  hours: Record<number, { passes: number; buses: number; delay: number; late: number | null; gap: number }>;
  holes: Hole[]; /** Segundos sin datos entre 4 a. m. y 11 p. m. */ missing: number;
  /** Pasos que decían traer los pedazos y no aparecen (los repetidos que se quitaron al unir no cuentan). */ lost: number;
  summaryOff: number;
}
const pick = (a: number[], p: number) => (a.length ? a.sort((x, y) => x - y)[Math.round(p * (a.length - 1))]! : 0);
const share = (n: number, of: number) => (of ? Math.round((1000 * n) / of) / 10 : 0);

/** ¿Este paso es anterior al de la parada previa? Se compara llegada con llegada o salida con salida: con paradas a menos de 60 m el bus entra a
 *  la zona de la siguiente antes de salir de la anterior, y eso no es un error. */
const before = (p: StopPass, prev: StopPass) => (p.in != null && prev.in != null ? p.in < prev.in - 1 : p.out != null && prev.out != null ? p.out < prev.out - 1 : false);

export interface CheckInput {
  day: string; trips: readonly TripLine[]; stopsOf: Readonly<Record<string, readonly string[]>>; parts: readonly RecordedPart[];
  /** Repetidos quitados al unir los pedazos. */ removed: number;
  hours: Readonly<Record<string, HourSummary>>; hourOf: (t: number) => number;
}
export function checkDay(x: CheckInput): DayCheck {
  const w = dayWindow(x.day), buses = new Map<string, { a: number; b: number; k: string; v: string; seen: Set<number>; last: number }[]>();
  const stops = new Set<string>(), routes = new Set<string>(), gaps: number[] = [], per = new Map<number, { n: number; buses: Set<string>; late: number[]; gaps: number[] }>(), sum = new Map<string, number>();
  let passes = 0, inconsistent = 0, both = 0, noArrival = 0, noDeparture = 0, delayed = 0, duplicates = 0, overlaps = 0;
  const lastAt = new Map<string, number>();
  for (const l of [...x.trips].sort((a, b) => a.t - b.t)) {
    const ids = x.stopsOf[l.k], list = decodeTrip(l), first = list[0], end = list[list.length - 1];
    if (!first || !end) { inconsistent++; continue; }
    routes.add(l.k.split("|")[0]!);
    let prev: StopPass | null = null;
    for (const p of list) {
      const t = p.in ?? p.out;
      passes++;
      // horas imposibles: sale antes de llegar, llega antes de salir de la anterior, parada que no existe o fuera del día
      if (t == null || !ids?.[p.i] || (p.in != null && p.out != null && p.out < p.in) || p.gap < 0 || p.still < 0
        || (prev && (p.i <= prev.i || before(p, prev))) || t < w.start - 900 || t > w.end + 900) inconsistent++;
      prev = p;
      if (t == null) continue;
      if (ids?.[p.i]) stops.add(ids[p.i]!);
      if (p.in != null && p.out != null) both++; else if (p.in == null) noArrival++; else noDeparture++;
      const key = `${l.b}|${l.k}|${p.i}`;
      if (Math.abs(t - (lastAt.get(key) ?? -1e9)) < 300) duplicates++;
      lastAt.set(key, t);
      gaps.push(p.gap);
      const h = x.hourOf(t), o = per.get(h) ?? per.set(h, { n: 0, buses: new Set(), late: [], gaps: [] }).get(h)!;
      o.n++; o.buses.add(l.b); o.gaps.push(p.gap);
      if (p.delay != null) { delayed++; o.late.push(p.delay); }
      sum.set(`${l.k}|${h}`, (sum.get(`${l.k}|${h}`) ?? 0) + 1);
    }
    const a = first.in ?? first.out!, b = end.out ?? end.in!, js = buses.get(l.b) ?? buses.set(l.b, []).get(l.b)!, j = js[js.length - 1];
    if (j && a < j.b - 60) overlaps++;                 // un bus no puede ir en dos viajes a la vez
    if (j && j.k === l.k && j.v === l.v && first.i > j.last && a - j.b < HOUR) { for (const p of list) j.seen.add(p.i); j.b = b; j.last = end.i; }
    else js.push({ a, b, k: l.k, v: l.v, seen: new Set(list.map((p) => p.i)), last: end.i });
  }
  let journeys = 0, full = 0, half = 0, busesFull = 0;
  for (const js of buses.values()) {
    let any = false;
    for (const j of js) { const c = j.seen.size / Math.max(1, x.stopsOf[j.k]?.length ?? 0); journeys++; if (c >= 0.9) { full++; any = true; } else if (c >= 0.5) half++; }
    if (any) busesFull++;
  }
  let summaryOff = 0;
  for (const k of new Set([...sum.keys(), ...Object.keys(x.hours)])) if ((sum.get(k) ?? 0) !== (x.hours[k]?.n ?? 0)) summaryOff++;
  const holes = findHoles(x.day, x.parts), cut = holes.map((h) => [Math.max(h.from, w.busFrom), Math.min(h.to, w.busTo)] as const).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
  let missing = 0, until = 0;
  for (const [a, b] of cut) { missing += Math.max(0, b - Math.max(a, until)); until = Math.max(until, b); }
  const lost = x.parts.reduce((s, p) => s + p.passes, 0) - x.removed - passes, reasons: string[] = [];
  if (lost) reasons.push(`${lost > 0 ? "faltan" : "sobran"} ${Math.abs(lost)} pasos`);
  if (summaryOff) reasons.push(`${summaryOff} filas del resumen no cuadran`);
  if (duplicates > passes * 0.001) reasons.push(`${duplicates} pasos repetidos`);
  if (inconsistent > passes * 0.001) reasons.push(`${inconsistent} pasos con horas imposibles`);
  if (!passes) reasons.push("sin pasos");
  const wrong = reasons.length > 0;
  if (missing > 600) reasons.push(`${Math.round(missing / 60)} min sin datos en horas de servicio`);
  return {
    verdict: wrong ? "revisar" : missing > 3600 ? "incompleto" : missing > 600 ? "con huecos" : "bueno", reasons,
    buses: buses.size, trips: x.trips.length, passes, routes: routes.size, stops: stops.size,
    journeys, full, half, short: journeys - full - half, busesFull: share(busesFull, buses.size),
    duplicates, overlaps, inconsistent, both, noArrival, noDeparture,
    gap: { over60: share(gaps.filter((g) => g > 60).length, passes), over120: share(gaps.filter((g) => g > 120).length, passes), p50: pick(gaps, 0.5), p90: pick(gaps, 0.9) },
    delay: share(delayed, passes),
    hours: Object.fromEntries([...per].sort((a, b) => a[0] - b[0]).map(([h, o]) => [h, { passes: o.n, buses: o.buses.size, delay: share(o.late.length, o.n), late: o.late.length ? pick(o.late, 0.5) : null, gap: pick(o.gaps, 0.5) }])),
    holes, missing, lost, summaryOff,
  };
}

/** Si TransMilenio cambió las paradas de una ruta a mitad del día, sus pasos de antes y de después usan listas distintas: la segunda lista
 *  queda con otro nombre (`ruta|sentido|0@2`). Agrega a `known` las listas nuevas y devuelve cómo se llama aquí cada una de `shapes`. */
export function mergeShapes(known: Record<string, readonly string[]>, shapes: Readonly<Record<string, readonly string[]>>): Map<string, string> {
  const names = new Map<string, string>();
  for (const [k, ids] of Object.entries(shapes)) {
    const base = k.split("@")[0]!, same = ids.join();
    for (let n = 1; ; n++) {
      const name = n === 1 ? base : `${base}@${n}`;
      if (!known[name]) known[name] = ids;
      if (known[name]!.join() === same) { names.set(k, name); break; }
    }
  }
  return names;
}
