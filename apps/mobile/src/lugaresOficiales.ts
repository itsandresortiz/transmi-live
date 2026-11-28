import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { PlaceIndex, decodePlaces } from "@transmi/application";
import { CONFIG } from "./config";

/** Los lugares oficiales de Bogotá (Catastro; ver tools/lugares.ts) para buscar destinos en el teléfono: al instante y sin señal.
 *  Se guardan en el teléfono (~0,8 MB) y se renuevan una vez por semana; sin red se usa lo guardado. */
const KEY = "tm.lugares.v1", WEEK_MS = 7 * 86_400_000;
let index: PlaceIndex | null = null, loading: Promise<PlaceIndex | null> | null = null;

async function load(): Promise<PlaceIndex | null> {
  let saved: { at: number; data: unknown } | null = null;
  try { const s = await AsyncStorage.getItem(KEY); saved = s ? JSON.parse(s) : null; } catch { saved = null; }
  if (saved && Date.now() - saved.at < WEEK_MS) { const l = decodePlaces(saved.data); if (l.length) return new PlaceIndex(l); }
  try {
    const r = await fetch(CONFIG.placesUrl);
    if (r.ok) {
      const data = await r.json(), l = decodePlaces(data);
      if (l.length) { void AsyncStorage.setItem(KEY, JSON.stringify({ at: Date.now(), data })).catch(() => undefined); return new PlaceIndex(l); }
    }
  } catch { /* sin red: lo guardado, aunque sea viejo */ }
  const l = saved ? decodePlaces(saved.data) : [];
  return l.length ? new PlaceIndex(l) : null;
}

export function loadPlaceIndex(): Promise<PlaceIndex | null> {
  if (index) return Promise.resolve(index);
  return (loading ??= load().then((ix) => { index = ix; return ix; }).finally(() => { if (!index) loading = null; }));
}
/** El índice (o `null` mientras llega). Armarlo toma unos milisegundos: se pide al abrir «Cómo llegar», no al abrir la app. */
export function usePlaceIndex(): PlaceIndex | null {
  const [ix, setIx] = useState<PlaceIndex | null>(index);
  useEffect(() => { if (!ix) void loadPlaceIndex().then(setIx); }, [ix]);
  return ix;
}
