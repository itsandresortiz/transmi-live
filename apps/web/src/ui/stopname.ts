import { type Stop, type StopLabel } from "@transmi/domain";
import { stopKindOf, stopTagOf, stopTextOf } from "@transmi/application";
import { transit } from "../composition-root";

/** Nombres de paradas con la red ya cargada; las reglas viven en `@transmi/application` (`text-format.ts`), compartidas con la app. */
export { stopCode } from "@transmi/application";
/** Etiqueta de una parada: nombre limpio y vagón (estaciones) o plataforma (portales). */
export const labelOf = (stop: Stop | undefined): StopLabel | undefined => (stop ? transit.labelOf(stop) : undefined);
/** «Toberín · vagón 2», «Portal Norte · T1» o el nombre solo. */
export const stopText = (stop: Stop | undefined, fallback = ""): string => stopTextOf(transit, stop, fallback);
/** Solo la etiqueta corta: «Vagón 2», «Plataforma T1» o nada. */
export const stopTag = (stop: Stop | undefined): string => stopTagOf(labelOf(stop));
/** «Estación» (troncal, con vagones), «Portal» (plataformas) o «Parada». */
export const stopKind = (stop: Stop | undefined) => stopKindOf(labelOf(stop));
