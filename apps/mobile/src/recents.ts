import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { pushRecent, rememberable, samePlace, sameSearch, type PlanPlace, type RecentSearch } from "@transmi/application";

interface Recents {
  /** Lugares elegidos en «Cómo llegar» (de origen o de destino) o desde el buscador. */
  places: PlanPlace[];
  /** Lo que se abrió desde Buscar: rutas, paradas y lugares. */
  searches: RecentSearch[];
  addPlace(p: PlanPlace): void;
  addSearch(s: RecentSearch): void;
  clearPlaces(): void;
  clearSearches(): void;
}

/** Búsquedas recientes: solo en este teléfono, sin cuenta. */
export const useRecents = create<Recents>()(persist((set) => ({
  places: [], searches: [],
  addPlace: (p) => { if (rememberable(p)) set((s) => ({ places: pushRecent(s.places, clean(p), samePlace) })); },
  addSearch: (x) => {
    if (x.k === "place" && !rememberable(x.place)) return;
    set((s) => ({ searches: pushRecent(s.searches, x.k === "place" ? { k: "place", place: clean(x.place) } : x, sameSearch) }));
  },
  clearPlaces: () => set({ places: [] }),
  clearSearches: () => set({ searches: [] }),
}), {
  name: "tm.recents.v1", storage: createJSONStorage(() => AsyncStorage),
  partialize: (s) => ({ places: s.places, searches: s.searches }),
  // lo guardado puede venir dañado: se queda solo lo que sirve
  merge: (saved, cur) => {
    const v = (saved ?? {}) as Partial<Recents>;
    const places = Array.isArray(v.places) ? v.places.filter(rememberable) : [];
    const searches = Array.isArray(v.searches) ? v.searches.filter((x) => x && (x.k === "place" ? rememberable(x.place) : (x.k === "route" || x.k === "stop") && typeof x.id === "string")) : [];
    return { ...cur, places, searches };
  },
}));

/** Solo lo que hace falta para volver a planear (sin campos de más que crezcan con el tiempo). */
function clean(p: PlanPlace): PlanPlace {
  return { name: p.name, position: { lat: p.position.lat, lon: p.position.lon }, ...(p.kind ? { kind: p.kind } : {}), ...(p.detail ? { detail: p.detail } : {}), ...(p.stopIds?.length ? { stopIds: [...p.stopIds] } : {}) };
}
