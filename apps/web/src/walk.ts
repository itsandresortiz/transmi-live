import { walkAlongStreets, walkCellLoader, walkCellsFor, walkCellsForPlans, type Itinerary, type StreetMeters } from "@transmi/application";
import { CONFIG } from "./config";

/** Calles para caminar (se bajan por celdas solo donde hay una caminata; el navegador las guarda en su caché). */
const loader = walkCellLoader(CONFIG.streetsBase, async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(String(r.status)); return r.json(); });

/** Las opciones con sus caminatas por las calles. Espera las celdas como mucho `waitMs`; si llegan después, `late` recibe la versión buena. */
export async function withStreets(list: Itinerary[], waitMs = 1500, late?: (l: Itinerary[]) => void): Promise<Itinerary[]> {
  if (!list.length) return list;
  const ready = loader.ensure(walkCellsForPlans(list));
  let done = false;
  await Promise.race([ready.then(() => { done = true; }), new Promise((r) => setTimeout(r, waitMs))]);
  if (!done && late) void ready.then(() => late(walkAlongStreets(list, loader.net)));
  return walkAlongStreets(list, loader.net);
}

/**
 * Las calles alrededor del origen y del destino, para que «Cómo llegar» elija la parada midiendo la caminata real (no en línea recta).
 * Espera como mucho `waitMs`; si no llegan a tiempo (o sin señal y sin copia), devuelve lo que haya y el plan estima como antes.
 */
export async function streetsAround(a: { lat: number; lon: number }, b: { lat: number; lon: number }, waitMs = 1200): Promise<StreetMeters> {
  const keys = [...new Set([...walkCellsFor(a, a, 900), ...walkCellsFor(b, b, 900)])];
  await Promise.race([loader.ensure(keys), new Promise((r) => setTimeout(r, waitMs))]);
  return loader.net;
}
