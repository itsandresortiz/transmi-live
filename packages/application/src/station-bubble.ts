import { TRUNK_LINES } from "@transmi/domain";
import type { GeoPoint } from "@transmi/domain";
import { routesAtStop, siblingStops } from "./queries";
import { boardRoutes, stationPlaces } from "./station-board";
import { stopTagOf } from "./text-format";
import type { TransitState } from "./transit-state";

export interface StationBubble { stopId: string; title: string; detail: string; at: GeoPoint; /** Sus vagones o plataformas, para «Cómo llegar»: bajarse en cualquiera ya es estar ahí. */ stopIds: string[] }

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
    return { stopId, title: label.title, detail: [tag, names && `${names}${routes.length > 4 ? "…" : ""}`].filter(Boolean).join(" · "), at: stop.position, stopIds };
  }
  return { stopId, title: label.title, detail: `${label.platform || /^portal\b/i.test(label.title) ? "Portal" : "Estación"}${tag ? ` · ${stationPlaces(state, all).count}` : ""}`,
    at: { lat: all.reduce((a, s) => a + s.position.lat, 0) / n, lon: all.reduce((a, s) => a + s.position.lon, 0) / n }, stopIds };
}

/** Color de una línea (A, B, C…) para el círculo de la burbuja, y si el ícono va oscuro encima (verde y amarillo claros). */
export function lineTone(letter: string | undefined, dark: boolean): { color: string; darkIcon: boolean } {
  const color = (letter && TRUNK_LINES[letter]?.[dark ? "dark" : "light"]) || (dark ? "#ff5a66" : "#e11d2e");
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return { color, darkIcon: 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.3 };
}
