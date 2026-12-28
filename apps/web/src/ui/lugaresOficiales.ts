import { useEffect, useState } from "react";
import { PlaceIndex, decodePlaces } from "@transmi/application";
import { CONFIG } from "../config";

/** Los lugares de Bogotá (Catastro, barrios y negocios; ver tools/lugares.ts), bajados una sola vez (~1 MB, el navegador los guarda en su
 *  caché) y buscados aquí mismo: al instante y sin consultar a nadie mientras se escribe. */
let index: PlaceIndex | null = null, loading: Promise<PlaceIndex | null> | null = null;

async function download(): Promise<unknown> {
  try {
    const r = await fetch(CONFIG.placesUrl);
    if (r.ok && r.body && typeof DecompressionStream !== "undefined") return JSON.parse(await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).text());
  } catch { /* se intenta con el archivo anterior */ }
  const r = await fetch(CONFIG.placesOldUrl);
  return r.ok ? r.json() : null;
}
export function loadPlaceIndex(): Promise<PlaceIndex | null> {
  if (index) return Promise.resolve(index);
  return (loading ??= download()
    .then(async (j) => { const list = decodePlaces(j); index = list.length ? await PlaceIndex.build(list) : null; return index; })
    .catch(() => null)
    .finally(() => { if (!index) loading = null; }));      // si falló, se reintenta la próxima vez
}
/** El índice (o `null` mientras llega o si no se pudo bajar). Se pide al abrir el buscador. */
export function usePlaceIndex(): PlaceIndex | null {
  const [ix, setIx] = useState<PlaceIndex | null>(index);
  useEffect(() => { if (!ix) void loadPlaceIndex().then(setIx); }, [ix]);
  return ix;
}
