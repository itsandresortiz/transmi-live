import type { GeoPoint } from "@transmi/domain";
import { routesAtStop, siblingStops } from "./queries";
import { boardRoutes, stationPlaces } from "./station-board";
import { stopTagOf } from "./text-format";
import type { TransitState } from "./transit-state";

export interface StationBubble { stopId: string; title: string; detail: string; at: GeoPoint; /** Habla de un solo vagón o plataforma, no de toda la estación. */ one: boolean; /** Sus vagones o plataformas, para «Cómo llegar»: bajarse en cualquiera ya es estar ahí. */ stopIds: string[] }

/**
 * Lo que dice la burbuja del mapa al tocar una estación o un portal. `whole`: se tocó de lejos (el punto de la estación): habla de toda la
 * estación y se para en su centro; de cerca, del vagón o la plataforma que se tocó, con sus rutas. `null` si es un paradero de la calle o
 * una estación del cable: esos abren su ficha de una vez.
 */
export function stationBubble(state: TransitState, stopId: string, whole: boolean): StationBubble | null {
  const stop = state.stopById(stopId); if (!stop) return null;
  const label = state.labelOf(stop), routes = boardRoutes(routesAtStop(state, stopId));
  const tag = stopTagOf(label);
  if (!tag && !routes.some((r) => r.system === "troncal")) return null;
  const all = siblingStops(state, stop), n = all.length || 1, stopIds = all.map((s) => s.id);
  if (!whole && tag) {
    const names = routes.slice(0, 4).map((r) => r.shortName).join(", ");
    return { stopId, title: label.title, detail: [tag, names && `${names}${routes.length > 4 ? "…" : ""}`].filter(Boolean).join(" · "), at: stop.position, one: true, stopIds };
  }
  return { stopId, title: label.title, detail: `${label.platform || /^portal\b/i.test(label.title) ? "Portal" : "Estación"}${tag ? ` · ${stationPlaces(state, all).count}` : ""}`,
    at: { lat: all.reduce((a, s) => a + s.position.lat, 0) / n, lon: all.reduce((a, s) => a + s.position.lon, 0) / n }, one: false, stopIds };
}

/** Desde qué acercamiento el nombre de cada estación y portal es su burbuja (más lejos hay demasiadas: su punto y su nombre en el mapa), y desde cuál va completa. */
export const STATION_TAG_ZOOM = 14.5, STATION_TAG_FULL_ZOOM = 15.6;
/** Medidas de la burbuja en puntos: completa y corta (solo el nombre). `gap`: de su borde de abajo al centro de la estación (la punta baja 8 y casi lo toca). */
export const STATION_TAG = { full: 52, short: 40, gap: 14, max: 6, maxWidth: 330 } as const;

/** Ancho aproximado, para repartirlas antes de dibujarlas. */
export const stationTagWidth = (b: Pick<StationBubble, "title" | "detail">, full: boolean): number =>
  Math.min(STATION_TAG.maxWidth, full ? 112 + Math.max(b.title.length * 9.2, b.detail.length * 7.2) : 54 + b.title.length * 8.4);

/**
 * Cuáles burbujas se muestran sin montarse unas sobre otras, empezando por la que está más cerca del centro. `x`, `y`: sitio de la estación
 * en la pantalla; `first`: la que se tocó, que siempre va. Las demás salen al acercarse.
 */
export function stationTagsThatFit<T extends { x: number; y: number; w: number; h: number; first?: boolean }>(points: readonly T[], screen: { width: number; height: number; top: number; bottom: number }): T[] {
  const out: T[] = [], taken: { l: number; r: number; t: number; b: number }[] = [], cx = screen.width / 2, cy = screen.height / 2;
  const far = (p: T) => (p.first ? -1 : (p.x - cx) ** 2 + (p.y - cy) ** 2);
  for (const p of [...points].sort((a, b) => far(a) - far(b))) {
    if (out.length >= STATION_TAG.max) break;
    const l = Math.max(12, Math.min(screen.width - 12 - p.w, p.x - p.w / 2)), t = p.y - STATION_TAG.gap - p.h;
    const box = { l: l - 6, r: l + p.w + 6, t: t - 6, b: p.y + 4 };
    if (!p.first) {
      if (p.x < 0 || p.x > screen.width || t < screen.top || p.y > screen.height - screen.bottom) continue;
      if (taken.some((o) => o.l < box.r && o.r > box.l && o.t < box.b && o.b > box.t)) continue;
    }
    taken.push(box); out.push(p);
  }
  return out;
}
