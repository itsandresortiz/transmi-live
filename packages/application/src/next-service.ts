import { tidyName } from "./planner";
import type { TransitState } from "./transit-state";

/** Qué decir cuando no viene ningún bus: cuándo vuelve a pasar alguno por aquí, según el horario programado (no son buses en vivo). */
export interface NextPass { routeId: string; direction: string; /** Segundos desde 1970. */ at: number; /** Segundos del día de servicio. */ time: number }
export interface NextService {
  /** `today`: aún pasa hoy · `ended`: hoy ya pasaron todos · `off`: hoy no pasa ninguno. */
  state: "today" | "ended" | "off";
  /** Las próximas pasadas de cada ruta y sentido en el primer día que haya servicio, de la más cercana a la más lejana. */
  passes: NextPass[];
}

/** Cuántos días adelante se busca: una semana y uno más, por si un festivo tapa el único día de la semana en que pasa. */
const DAYS = 8;
const BOGOTA_S = 5 * 3600, DAY_S = 86_400;
const calendarDay = (sec: number) => Math.floor((sec - BOGOTA_S) / DAY_S);
const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** «4:30 p. m.» a partir de segundos desde la medianoche (el horario puede pasar de 24 h). */
export function clockOfDay(seconds: number): string {
  const h = Math.floor(seconds / 3600) % 24, m = Math.floor((seconds % 3600) / 60);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`;
}
/** «hoy», «mañana» o «el lunes», por la fecha del calendario (a la 1 a. m. del domingo, el lunes es «mañana»). */
export function dayWord(at: number, nowSec: number): string {
  const n = calendarDay(at) - calendarDay(nowSec);
  return n <= 0 ? "hoy" : n === 1 ? "mañana" : n < 7 ? `el ${WEEKDAYS[(calendarDay(at) + 4) % 7]!}` : `el ${WEEKDAYS[(calendarDay(at) + 4) % 7]!} de la otra semana`;
}

/** Las próximas pasadas programadas por estas paradas (los vagones de una estación), de todas sus rutas o solo de `routeIds`.
 *  `null` si no hay horario o no pasa nada en toda la semana: no se sabe, y no se inventa. */
export function nextService(state: TransitState, stopIds: readonly string[], nowMs: number, routeIds?: readonly string[]): NextService | null {
  if (!state.departures.size || !stopIds.length) return null;
  const { secs } = state.serviceEnds.dayAt(nowMs), midnight = nowMs / 1000 - secs, only = routeIds && new Set(routeIds);
  const on = (n: number, from: number) => stopIds.flatMap((id) => state.departures.nextAt(id, state.serviceEnds.dayTypeIn(nowMs, n), from, 1))
    .filter((x) => !only || only.has(x.routeId))
    .map((x): NextPass => ({ routeId: x.routeId, direction: x.direction, time: x.times[0]!, at: midnight + n * DAY_S + x.times[0]! }))
    .sort((a, b) => a.at - b.at);
  const today = on(0, secs);
  if (today.length) return { state: "today", passes: today };
  const was = on(0, 0).length > 0 ? "ended" : "off";
  // entre medianoche y las 3 a. m. el día de servicio aún es el de ayer: del siguiente ya pueden haber pasado los primeros buses
  for (let n = 1; n <= DAYS; n++) { const p = on(n, Math.max(0, secs - n * DAY_S)); if (p.length) return { state: was, passes: p }; }
  return null;
}

/** Las frases, iguales en todas las pantallas. `null` si no se conoce el horario. */
export function nextServiceText(state: TransitState, s: NextService | null, nowSec: number): { title: string; detail: string; /** Todo en un renglón corto. */ short: string } | null {
  const p = s?.passes[0];
  if (!s || !p) return null;
  const route = state.routeById(p.routeId)?.shortName ?? "", hour = clockOfDay(p.time), day = dayWord(p.at, nowSec);
  if (s.state === "today") {
    const min = Math.round((p.at - nowSec) / 60), wait = min < 1 ? "ya casi" : min <= 60 ? `en ${min} min` : "";
    return { title: `Próximo a las ${hour}`, detail: `${route ? `Ruta ${route}, s` : "S"}egún el horario${wait ? ` (${wait})` : ""}. Aún no se ve ningún bus en camino.`, short: `${route} a las ${hour}, según el horario`.trim() };
  }
  // de madrugada «hoy» ya es el día nuevo: no se dice «ya no pasan más hoy» y a la vez «vuelve hoy»
  const why = day === "hoy" ? "Ahora no hay servicio" : s.state === "off" ? "Hoy no hay servicio" : "Ya no pasan más buses hoy", what = s.state === "off" ? "Vuelve" : "El próximo pasa";
  return { title: why, detail: `${what} ${day} a las ${hour}${route ? ` (ruta ${route})` : ""}, según el horario.`, short: `${why} · vuelve ${day} a las ${hour}` };
}
/** Lo que se dice en una parada (o de una ruta en ella) a la que no viene ningún bus: cuándo vuelve a pasar y, solo si no se sabe, que no
 *  viene ninguno. `down`: no llegan datos en vivo; se dice eso y a qué hora pasaría. Una sola regla para la web, el iPhone y Android. */
export function noBusText(state: TransitState, stopIds: readonly string[], nowMs: number, down?: { title: string; detail: string; closed?: boolean }, routeIds?: readonly string[]): { title: string; detail: string; short: string } {
  const s = nextService(state, stopIds, nowMs, routeIds), t = nextServiceText(state, s, nowMs / 1000);
  if (t && !(down && s!.state === "today")) return t;
  // pasadas las 11 p. m. aún quedan rutas por pasar: no se dice «Servicio finalizado» y a la vez «el próximo pasa a las 11:09»
  if (down?.closed && s?.state === "today" && state.serviceEnds.dayAt(nowMs).secs > DAY_S / 2) down = { title: "Sin datos en vivo por ahora", detail: "TransMilenio no está enviando la ubicación de los buses." };
  if (down) return { title: down.title, detail: t ? `${down.detail} Según el horario, el próximo pasa a las ${clockOfDay(s!.passes[0]!.time)}` : down.detail, short: t?.short ?? down.title };
  return { title: "Ningún bus viene ahora", detail: "Cuando un bus se acerque a esta parada aparecerá aquí.", short: "Ningún bus viene ahora" };
}
/** Hacia dónde va una pasada: el destino publicado o, si no viene (hoy, en ninguna ruta), la última parada del horario. El sentido del
 *  horario no se llama como el del recorrido («0»/«1»): allí es la primera parada. */
export function passHeadsign(state: TransitState, p: { routeId: string; direction: string }): string {
  const h = state.network.shapes.get(p.routeId)?.find((x) => String(x.direction) === String(p.direction))?.headsign;
  if (h?.trim()) return tidyName(h);
  const end = state.departures.terminusOf(p.routeId, p.direction), stop = end ? state.stopById(end) : undefined;
  return stop ? state.labelOf(stop).title : "";
}
