import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { PlaceIndex, decodePlaces, type Place } from "@transmi/application";
import { gunzipSync } from "fflate";
import { CONFIG } from "./config";
import { cachedBytes } from "./offline";

/** Los lugares de Bogotá (Catastro, barrios y negocios; ver tools/lugares.ts) para buscar destinos en el teléfono: al instante y sin señal.
 *  Se guardan como archivo (~1 MB) y se renuevan una vez por semana, por detrás; sin red se usa lo guardado. No van en AsyncStorage: en
 *  Android no caben valores tan grandes. */
const WEEK_MS = 7 * 86_400_000;
let index: PlaceIndex | null = null, loading: Promise<PlaceIndex | null> | null = null;

/** Abrir y leer el archivo son dos pasos pesados: un respiro entre ellos deja que la pantalla se dibuje y responda. */
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));
async function read(url: string, name: string, zipped: boolean): Promise<Place[]> {
  try {
    const hit = await cachedBytes(url, name, WEEK_MS, 20_000, 60 * 86_400_000);
    if (!hit) return [];
    await breathe();
    const bytes = zipped ? gunzipSync(hit.data) : hit.data;
    await breathe();
    const json = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    await breathe();
    return decodePlaces(json);
  } catch { return []; }
}
async function load(): Promise<PlaceIndex | null> {
  await breathe();
  let list = await read(CONFIG.placesUrl, "lugares2.json.gz", true);
  if (!list.length) list = await read(CONFIG.placesOldUrl, "lugares.json", false);
  void AsyncStorage.removeItem("tm.lugares.v1").catch(() => undefined);      // la copia de las versiones anteriores a la 1.1.4
  return list.length ? PlaceIndex.build(list, 1500) : null;
}

export function loadPlaceIndex(): Promise<PlaceIndex | null> {
  if (index) return Promise.resolve(index);
  return (loading ??= load().then((ix) => { index = ix; return ix; }).finally(() => { if (!index) loading = null; }));
}
/** El índice (o `null` mientras llega). Se pide al abrir el buscador, no al abrir la app, y se arma por tandas. */
export function usePlaceIndex(): PlaceIndex | null {
  const [ix, setIx] = useState<PlaceIndex | null>(index);
  useEffect(() => { if (!ix) void loadPlaceIndex().then(setIx); }, [ix]);
  return ix;
}
