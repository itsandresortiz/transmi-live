import type { GeoPoint, Stop } from "@transmi/domain";
import { stopCode, stopTagOf } from "./text-format";
import { routesAtStop } from "./queries";
import { boardRoutes } from "./station-board";
import type { TransitState } from "./transit-state";

export type StopWay = "norte" | "nororiente" | "oriente" | "suroriente" | "sur" | "suroccidente" | "occidente" | "noroccidente";
const NAMES: readonly StopWay[] = ["norte", "nororiente", "oriente", "suroriente", "sur", "suroccidente", "occidente", "noroccidente"];

/** El rumbo de un recorrido al pasar por una parada (vector unitario, x = oriente, y = norte), mirando ~60 m antes y después. */
function wayAt(points: readonly GeoPoint[], stop: GeoPoint): { x: number; y: number } | null {
  const kx = Math.cos((stop.lat * Math.PI) / 180) * 111_320, ky = 110_540;
  let best = Infinity, at = -1, px = 0, py = 0;
  const X = (p: GeoPoint) => (p.lon - stop.lon) * kx, Y = (p: GeoPoint) => (p.lat - stop.lat) * ky;
  for (let i = 1; i < points.length; i++) {
    const ax = X(points[i - 1]!), ay = Y(points[i - 1]!), dx = X(points[i]!) - ax, dy = Y(points[i]!) - ay, l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0, qx = ax + t * dx, qy = ay + t * dy, d = qx * qx + qy * qy;
    if (d < best) { best = d; at = i; px = qx; py = qy; }
  }
  if (at < 0 || best > 80 * 80) return null;      // el recorrido no pasa por aquí: su rumbo no dice nada de esta parada
  const walk = (step: 1 | -1) => {
    let x = px, y = py, left = 60;
    for (let i = step > 0 ? at : at - 1; i >= 0 && i < points.length && left > 0; i += step) {
      const nx = X(points[i]!), ny = Y(points[i]!), d = Math.hypot(nx - x, ny - y);
      if (d > left) { x += ((nx - x) * left) / d; y += ((ny - y) * left) / d; left = 0; } else { x = nx; y = ny; left -= d; }
    }
    return { x, y };
  };
  const a = walk(-1), b = walk(1), n = Math.hypot(b.x - a.x, b.y - a.y);
  return n > 15 ? { x: (b.x - a.x) / n, y: (b.y - a.y) / n } : null;
}

const cache = new WeakMap<object, Map<string, StopWay | null>>();

/**
 * Hacia dónde van los buses que paran en un paradero («norte», «sur»…): lo que distingue a los que se llaman igual a los dos lados de la
 * calle. Sale de los recorridos; `null` si las rutas pasan en sentidos distintos.
 */
export function stopHeading(state: TransitState, stopId: string): StopWay | null {
  let m = cache.get(state.network);
  if (!m) cache.set(state.network, (m = new Map()));
  if (m.has(stopId)) return m.get(stopId)!;
  const stop = state.stopById(stopId);
  let x = 0, y = 0, n = 0;
  if (stop) for (const shapes of state.network.shapes.values()) for (const sh of shapes) {
    if (!sh.stopIds.includes(stopId)) continue;
    const w = wayAt(sh.points, stop.position);
    if (w) { x += w.x; y += w.y; n++; }
  }
  const deg = (Math.atan2(x, y) * 180) / Math.PI, side = Math.round(deg / 45);
  const out = n && Math.hypot(x, y) / n >= 0.7 ? NAMES[(side + 8) % 8]! : null;
  m.set(stopId, out);
  return out;
}

/** Cómo se presenta cada vagón, plataforma o paradero en el tablero. `sign`: el número grande; sin él va el letrero azul del paradero. */
export interface BoardPlace { sign?: string; title: string; note: string }
export function boardPlace(state: TransitState, stop: Stop, door = ""): BoardPlace {
  const tag = stopTagOf(state.labelOf(stop));
  if (tag) return { sign: tag.replace(/^(Plataforma|Vagón) /, ""), title: tag, note: door };
  // el código es el que está escrito en el letrero de la calle: va completo y pequeño, no recortado en el recuadro
  const code = stopCode(stop), to = stopHeading(state, stop.id);
  const n = boardRoutes(routesAtStop(state, stop.id)).length, count = `${n} ${n === 1 ? "ruta" : "rutas"}`;
  return to ? { title: `Hacia el ${to}`, note: [code, count].filter(Boolean).join(" · ") } : { title: code ? `Paradero ${code}` : "Paradero", note: count };
}
