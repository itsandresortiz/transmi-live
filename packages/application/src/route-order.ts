/** Orden de los nombres de ruta como los busca la gente: 1, 2, 10, A60, B11… Un solo comparador para todos: crear uno por comparación
 *  (`a.localeCompare(b, "es", { numeric: true })`) es lentísimo en el motor de la app, sobre todo en Android. */
const collator = new Intl.Collator("es", { numeric: true });
export const byRouteName = (a: string, b: string): number => collator.compare(a, b);

/** Para ordenar miles de listas cortas de los mismos nombres: se ordenan una vez y después solo se comparan números. */
export function routeRank(names: Iterable<string>): (a: string, b: string) => number {
  const rank = new Map([...new Set(names)].sort(byRouteName).map((n, i) => [n, i]));
  return (a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity) || 0;
}
