import { useEffect, useState } from "react";
import { PlaceIndex, decodePlaces } from "@transmi/application";
import { CONFIG } from "../config";

/** Los lugares oficiales de Bogotá (Catastro; ver tools/lugares.ts), bajados una sola vez (el navegador lo guarda en su caché) y
 *  buscados aquí mismo: al instante y sin consultar a nadie mientras se escribe. */
let index: PlaceIndex | null = null, loading: Promise<PlaceIndex | null> | null = null;
export function loadPlaceIndex(): Promise<PlaceIndex | null> {
  if (index) return Promise.resolve(index);
  return (loading ??= fetch(CONFIG.placesUrl)
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => { const list = decodePlaces(j); index = list.length ? new PlaceIndex(list) : null; return index; })
    .catch(() => null)
    .finally(() => { if (!index) loading = null; }));      // si falló, se reintenta la próxima vez
}
/** El índice (o `null` mientras llega o si no se pudo bajar). Se pide al abrir el buscador. */
export function usePlaceIndex(): PlaceIndex | null {
  const [ix, setIx] = useState<PlaceIndex | null>(index);
  useEffect(() => { if (!ix) void loadPlaceIndex().then(setIx); }, [ix]);
  return ix;
}
