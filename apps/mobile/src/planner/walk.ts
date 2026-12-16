import { walkAlongStreets, walkCellLoader, walkCellsForPlans, type Itinerary } from "@transmi/application";
import { CONFIG } from "../config";
import { cachedBytes } from "../offline";

/** Calles para caminar: se bajan por celdas solo donde hay una caminata y se guardan en el teléfono (sirven sin señal; cambian poco). */
const loader = walkCellLoader(CONFIG.streetsBase, async (u) => {
  const name = "calles-" + (u.split("/").pop() ?? "x");
  const hit = await cachedBytes(u, name, name.includes("indice") ? 7 * 86_400_000 : 30 * 86_400_000, 12_000);
  if (!hit) throw new Error("sin datos");
  return JSON.parse(new TextDecoder().decode(hit.data));
});

/** Las opciones con sus caminatas por las calles. Espera las celdas como mucho `waitMs`; si llegan después, `late` recibe la versión buena. */
export async function withStreets(list: Itinerary[], waitMs = 1500, late?: (l: Itinerary[]) => void): Promise<Itinerary[]> {
  if (!list.length) return list;
  const ready = loader.ensure(walkCellsForPlans(list));
  let done = false;
  await Promise.race([ready.then(() => { done = true; }), new Promise((r) => setTimeout(r, waitMs))]);
  if (!done && late) void ready.then(() => late(walkAlongStreets(list, loader.net)));
  return walkAlongStreets(list, loader.net);
}
