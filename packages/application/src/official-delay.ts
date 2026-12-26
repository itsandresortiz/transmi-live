import type { TripUpdate } from "@transmi/domain";

/**
 * El retraso que informa TransMilenio, tal cual llega, y las reglas para saber cuándo NO sirve para aprender (2026-12-26).
 *
 * TransMilenio repite el mismo valor en cada reporte: en 20.547 viajes de un día, el 95 % tuvo un solo retraso de principio a fin. Por eso se
 * guarda cada valor UNA vez, con cuándo empezó y dejó de informarse y cuántas veces se repitió. Las horas de cada repetición son las mismas de
 * las observaciones del bus (`RawLog`), que ya se guardan aparte. El dato original nunca se corrige ni se borra: las dudas se calculan al leerlo.
 */
/** Un retraso informado, mientras no cambió. `stopId`/`seq`: parada que nombraba el primer reporte con ese valor (las siguientes van en `RawLog`: siempre
 *  coinciden con la última parada de la posición). `at`/`until`: hora del primer y del último reporte que lo traía; `got`/`gotLast`:
 *  cuándo los recibimos; `n`: cuántos reportes. `delay` `null`: TransMilenio no informó retraso. */
export interface DelaySpan { at: number; got: number; delay: number | null; stopId: string; seq: number; n: number; until: number; gotLast: number }
/** Un viaje de un bus. `h`: hora programada de salida. `s`: grupos de 8 en el orden de `DelaySpan`, con las horas contadas desde `t`. */
export interface DelayLine { b: string; r: string; v: string; h: string; t: number; s: (number | string | null)[] }

export function decodeDelays(l: DelayLine): DelaySpan[] {
  const out: DelaySpan[] = [];
  for (let j = 0; j + 7 < l.s.length; j += 8) {
    const [at, got, delay, stopId, seq, n, until, gotLast] = l.s.slice(j, j + 8) as [number, number, number | null, string, number, number, number, number];
    out.push({ at: l.t + at, got: l.t + got, delay, stopId, seq, n, until: l.t + until, gotLast: l.t + gotLast });
  }
  return out;
}
function encode(trip: Omit<DelayLine, "t" | "s">, spans: readonly DelaySpan[]): DelayLine {
  const t = spans[0]!.at;
  return { ...trip, t, s: spans.flatMap((x) => [x.at - t, x.got - t, x.delay, x.stopId, x.seq, x.n, x.until - t, x.gotLast - t]) };
}
const idOf = (l: Omit<DelayLine, "t" | "s">) => `${l.v}|${l.b}|${l.r}|${l.h}`;
const sameValue = (a: DelaySpan, b: DelaySpan) => a.delay === b.delay;

export class DelayLog {
  /** Reportes nuevos recibidos desde la última entrega. */
  count = 0;
  private open = new Map<string, { trip: Omit<DelayLine, "t" | "s">; spans: DelaySpan[] }>();
  private seen = new Map<string, number>();
  /** `got`: cuándo se recibió este lote. */
  add(updates: readonly TripUpdate[], got: number): void {
    for (const u of updates) {
      const at = u.reportedAt, trip = { b: u.vehicleId ?? "", r: u.routeId ?? "", v: u.tripId, h: u.startTime ?? "" };
      // sin bus asignado todavía no hay retraso de nadie; la fuente repite cada reporte en varios lotes
      if (!at || !trip.b || at <= (this.seen.get(`${trip.v}|${trip.b}`) ?? -Infinity)) continue;
      this.seen.set(`${trip.v}|${trip.b}`, at);
      this.count++;
      const id = idOf(trip), o = this.open.get(id) ?? this.open.set(id, { trip, spans: [] }).get(id)!, last = o.spans[o.spans.length - 1];
      const x: DelaySpan = { at, got, delay: u.delaySeconds, stopId: u.nextStop?.stopId ?? "", seq: u.nextStop?.sequence ?? -1, n: 1, until: at, gotLast: got };
      if (last && sameValue(last, x)) { last.n++; last.until = at; last.gotLast = got; } else o.spans.push(x);
    }
  }
  drain(): DelayLine[] {
    const out = [...this.open.values()].map((o) => encode(o.trip, o.spans));
    this.open.clear(); this.count = 0;
    // los viajes de hace horas ya no vuelven: no se acumulan en la memoria
    let newest = 0;
    for (const t of this.seen.values()) newest = Math.max(newest, t);
    for (const [k, t] of this.seen) if (newest - t > 6 * 3600) this.seen.delete(k);
    return out;
  }
  save(): [string, number][] { return [...this.seen]; }
  load(seen: unknown): void { for (const [k, t] of Array.isArray(seen) ? (seen as [string, number][]) : []) if (Number.isFinite(t)) this.seen.set(k, t); }
}

/** Une los pedazos de cada viaje (cada archivo parcial corta los que iban en camino). `repeated`: reportes que venían dos veces. */
export function joinDelays(lines: readonly DelayLine[]): { lines: DelayLine[]; reports: number; repeated: number } {
  const by = new Map<string, { trip: Omit<DelayLine, "t" | "s">; spans: DelaySpan[] }>();
  for (const l of lines) { const { b, r, v, h } = l, id = idOf(l); (by.get(id) ?? by.set(id, { trip: { b, r, v, h }, spans: [] }).get(id)!).spans.push(...decodeDelays(l)); }
  const out: DelayLine[] = [];
  let reports = 0, repeated = 0;
  for (const { trip, spans } of by.values()) {
    const kept: DelaySpan[] = [];
    for (const x of spans.sort((a, b) => a.at - b.at || a.until - b.until)) {
      const last = kept[kept.length - 1];
      if (last && x.until <= last.until) { repeated += x.n; continue; }
      if (last && sameValue(last, x)) {
        // el primer reporte de un pedazo puede ser el último del anterior
        const twice = x.at <= last.until ? 1 : 0;
        last.n += x.n - twice; repeated += twice; last.until = x.until; last.gotLast = x.gotLast;
      } else kept.push({ ...x });
    }
    for (const x of kept) reports += x.n;
    out.push(encode(trip, kept));
  }
  return { lines: out.sort((a, b) => a.t - b.t || (a.b < b.b ? -1 : 1)), reports, repeated };
}

/* ---------- ¿se le puede creer? ---------- */

/** Versión de estas reglas: subirla si cambian (y anotarlo en docs/HISTORIAL.md). */
export const DELAY_RULES = 1;
/** `sin_dato`: no informó retraso. `horas`: más de una hora, tarde o temprano. `salto`: cambió más de lo que pudo pasar en ese tiempo.
 *  `viejo`: ya tenía más de 10 min cuando lo recibimos. `fijo`: lleva 10 min o más repitiéndose igual, así que no describe cómo va el bus
 *  ahora (parece el retraso con que salió). */
export type DelayIssue = "sin_dato" | "horas" | "salto" | "viejo" | "fijo";
export const DELAY_MAX_S = 3600, DELAY_JUMP_S = 300, DELAY_OLD_S = 600, DELAY_FIXED_S = 600;

/** Dudas sobre el retraso `spans[i]`, tal como se veía a la hora `now` (por defecto, en su último reporte). No cambia el dato. */
export function delayIssues(spans: readonly DelaySpan[], i: number, now = spans[i]!.until): DelayIssue[] {
  const x = spans[i]!, out: DelayIssue[] = [];
  if (x.delay == null) return ["sin_dato"];
  if (Math.abs(x.delay) > DELAY_MAX_S) out.push("horas");
  const prev = spans.slice(0, i).reverse().find((p) => p.delay != null);
  if (prev && Math.abs(x.delay - prev.delay!) > Math.max(DELAY_JUMP_S, x.at - prev.until + 60)) out.push("salto");
  if (x.got - x.at > DELAY_OLD_S) out.push("viejo");
  if (Math.min(now, x.until) - x.at >= DELAY_FIXED_S) out.push("fijo");
  return out;
}
/** El retraso oficial que valía a una hora (p. ej. la del paso por una parada), con su antigüedad entonces y sus dudas. Es la entrada para
 *  cualquier algoritmo que aprenda: usarlo solo si `usable`. Nunca mira reportes posteriores a `t`. */
export function delayAt(spans: readonly DelaySpan[], t: number): { delay: number | null; /** Segundos desde el último reporte. */ age: number; issues: DelayIssue[]; usable: boolean } | null {
  let i = -1;
  while (i + 1 < spans.length && spans[i + 1]!.at <= t) i++;
  if (i < 0) return null;
  const x = spans[i]!, age = Math.max(0, t - x.until), issues = delayIssues(spans, i, t);
  if (age > DELAY_OLD_S && !issues.includes("viejo") && x.delay != null) issues.push("viejo");
  return { delay: x.delay, age, issues, usable: issues.length === 0 };
}
/** Cuenta del día para el control de calidad: retrasos distintos informados, cuántos tienen cada duda y qué parte de los viajes tuvo uno solo. */
export function checkDelays(lines: readonly DelayLine[]): { rules: number; trips: number; values: number; single: number; issues: Record<DelayIssue, number>; age: number } {
  const issues: Record<DelayIssue, number> = { sin_dato: 0, horas: 0, salto: 0, viejo: 0, fijo: 0 }, ages: number[] = [];
  let values = 0, single = 0, trips = 0;
  for (const l of lines) {
    const spans = decodeDelays(l);
    spans.forEach((x, i) => { values++; ages.push(x.got - x.at); for (const k of delayIssues(spans, i)) issues[k]++; });
    // viajes seguidos al menos 20 min: en los más cortos es normal ver un solo valor
    if (spans[spans.length - 1]!.until - spans[0]!.at >= 1200) { trips++; if (new Set(spans.map((x) => x.delay)).size === 1) single++; }
  }
  ages.sort((a, b) => a - b);
  return { rules: DELAY_RULES, trips, values, single: trips ? Math.round((1000 * single) / trips) / 10 : 0, issues, age: ages[ages.length >> 1] ?? 0 };
}
