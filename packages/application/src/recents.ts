import type { PlanPlace } from "./planner";

/** Búsquedas recientes: lo último que la persona eligió, para no tener que escribirlo otra vez. Viven solo en el teléfono o el navegador. */

/** Cuántas se guardan. */
export const RECENTS_MAX = 8;

/** Lo que se abrió desde el buscador: una ruta, una parada (estación o paradero) o un lugar para ir. */
export type RecentSearch = { k: "route"; id: string } | { k: "stop"; id: string; /** Si era una estación entera: todos sus vagones. */ ids?: readonly string[] } | { k: "place"; place: PlanPlace };

/** El mismo lugar: con el mismo nombre a menos de ~50 m, o en el mismo punto (a ~2 m) aunque se llame distinto. */
export function samePlace(a: PlanPlace, b: PlanPlace): boolean {
  const d = Math.abs(a.position.lat - b.position.lat) + Math.abs(a.position.lon - b.position.lon);
  return d < 2e-5 || (d < 5e-4 && a.name.trim().toLowerCase() === b.name.trim().toLowerCase());
}

export function sameSearch(a: RecentSearch, b: RecentSearch): boolean {
  if (a.k === "place") return b.k === "place" && samePlace(a.place, b.place);
  return b.k !== "place" && a.k === b.k && a.id === b.id;
}

/** Pone `item` de primero (quitando la copia vieja, si la había) y deja como mucho `max`. No cambia la lista que recibe. */
export function pushRecent<T>(list: readonly T[], item: T, same: (a: T, b: T) => boolean, max = RECENTS_MAX): T[] {
  return [item, ...list.filter((x) => !same(x, item))].slice(0, max);
}

/** Un lugar que vale la pena recordar: con nombre y coordenadas (no «Mi ubicación», que cambia cada vez). Sirve también para limpiar
 *  lo que se lee del almacenamiento (puede venir dañado o de una versión vieja). */
export function rememberable(p: unknown): p is PlanPlace {
  const x = p as PlanPlace | null;
  return !!x && typeof x.name === "string" && !!x.name.trim() && x.name !== "Mi ubicación"
    && Number.isFinite(x.position?.lat) && Number.isFinite(x.position?.lon);
}
