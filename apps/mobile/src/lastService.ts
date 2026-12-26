import { isOffline, liveDownText, liveLevel, noBusText } from "@transmi/application";
import { transit } from "./composition-root";
import { nowMs } from "./clock";
export { clockOfDay } from "@transmi/application";
/** No está llegando nada reciente de los buses. Pocos buses con dato fresco (madrugada) NO cuenta como caída. */
export const liveDown = (): boolean => liveLevel(transit, nowMs()) === "none" || isOffline(transit, nowMs());      // sin conexión tampoco hay datos en vivo, aunque aún queden buses viejos por quitar

/** Qué decir cuando no llegan buses: de noche, que el servicio ya terminó; de día, que no hay datos en vivo. */
export const downText = () => liveDownText(nowMs(), isOffline(transit, nowMs()));
/** Qué decir en una parada (o de una ruta en ella) sin buses en camino: cuándo vuelve a pasar alguno. */
export const noBusSay = (stopIds: readonly string[], routeIds?: readonly string[]) => noBusText(transit, stopIds, nowMs(), liveDown() ? downText() : undefined, routeIds);
