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
