import type { GeoPoint } from "../shared/geo";
import type { Route, RouteId } from "./route";
import type { Stop, StopId } from "./stop";
import type { ServiceAlert } from "./alert";

/** Trazado representativo de una ruta en un sentido. */
export interface RouteShape {
  readonly routeId: RouteId;
  readonly direction: string;
  readonly headsign: string;
  readonly points: readonly GeoPoint[];
  readonly stopIds: readonly StopId[];
}

/** Lo aprendido de trasbordos reales (datos anónimos de los teléfonos) entre dos paradas: cuánto se camina de verdad y hacia qué lado
 *  se sale del bus. Solo trae lo que ya tiene suficientes viajes que lo respalden (ver `learnedTransferOf`). */
export interface LearnedTransfer { readonly seconds?: number; readonly turn?: "left" | "right" }
/** Mínimo de viajes para creer un tiempo o un lado aprendido, y cuánto deben coincidir en el lado. */
export const LEARN_MIN = 5, LEARN_AGREE = 0.75;
/** Una fila de lo aprendido (como viene publicada) → lo que la app usa. `n` = viajes con tiempo medido; `r`/`l` = salieron a la derecha/izquierda. */
export function learnedTransferOf(x: { n: number; w?: number | null; r: number; l: number }): LearnedTransfer | null {
  const seconds = x.n >= LEARN_MIN && x.w != null && x.w >= 5 && x.w <= 900 ? Math.round(x.w) : undefined;
  const votes = x.r + x.l;
  const turn = votes >= LEARN_MIN ? (x.r / votes >= LEARN_AGREE ? "right" : x.l / votes >= LEARN_AGREE ? "left" : undefined) : undefined;
  return seconds != null || turn ? { ...(seconds != null ? { seconds } : {}), ...(turn ? { turn } : {}) } : null;
}

/** Agregado: la red estática (rutas, paradas y trazados) que viene del GTFS. */
export class TransitNetwork {
  readonly routes = new Map<RouteId, Route>();
  readonly stops = new Map<StopId, Stop>();
  /** Destinos conocidos por ruta (para buscar por destino). */
  readonly headsigns = new Map<RouteId, string[]>();
  readonly shapes = new Map<RouteId, RouteShape[]>();
  /** Avisos que trae la red misma (cierres temporales de vagones anunciados por TransMilenio que no vienen en sus avisos en vivo). */
  notices: ServiceAlert[] = [];
  /** Plataformas que se corrigieron de sitio (ver `STOP_POSITIONS`): parada → dónde la tenía el GTFS. Los buses que esperan en ellas
   *  reportan ese punto viejo (TransMilenio los pone justo en la parada), así que se dibujan en el nuevo. */
  readonly movedStops = new Map<StopId, GeoPoint>();
  /** Trasbordos aprendidos de viajes reales, por «paradaDondeTeBajas>paradaDondeTeSubes». */
  readonly learnedTransfers = new Map<string, LearnedTransfer>();

  get isLoaded(): boolean { return this.routes.size > 0 && !this.hasOnlyProvisional(); }
  private hasOnlyProvisional(): boolean {
    for (const r of this.routes.values()) if (!r.provisional) return false;
    return true;
  }

  shapesOf(routeId: RouteId): readonly RouteShape[] { return this.shapes.get(routeId) ?? []; }
}
