import { create } from "zustand";
import { streetsAround, withStreets } from "./walk";
import { type Itinerary, type PlanPlace, type PlanSort, planTrip, sortItineraries, alreadyThere, type TravelChoice, systemsFor, type StreetMeters } from "@transmi/application";
import type { SystemType } from "@transmi/domain";
import { transit } from "@/composition-root";
import { nowMs } from "@/clock";
import { locateMe, locateQuietly } from "@/location";

/** Cuándo viaja la persona: ahora, saliendo a cierta hora o llegando a cierta hora (`at` en ms). */
export type When = { mode: "now" } | { mode: "depart" | "arrive"; at: number };

/** Cómo se puede planear «salir ahora»: `live` con buses reportando, `schedule` si no reportan pero el horario dice que hay servicio, `none` si no hay servicio. */
export function nowMode(): "live" | "schedule" | "none" {
  if (transit.fleet.size >= 50) return "live";
  const now = nowMs();
  let running = 0;
  for (const id of transit.network.routes.keys()) if (transit.serviceEnds.routeStatus(id, now, 0)?.state === "running" && ++running >= 200) return "schedule";
  return "none";
}

/** Calcula las opciones según cuándo viaja la persona. «Llegar a las…» busca la hora de salida que lo logra. */
export function planFor(origin: PlanPlace, dest: PlanPlace, when: When, systems?: SystemType[], streets?: StreetMeters): Itinerary[] {
  const now = nowMs();
  const isNow = when.mode === "now" || (when.mode === "depart" && when.at - now < 120_000);
  if (isNow) { const m = nowMode(); return m === "none" ? [] : planTrip(transit, origin, dest, { systems, streets, nowMs: now, scheduled: m === "schedule" }); }
  if (when.mode === "depart") return planTrip(transit, origin, dest, { systems, streets, nowMs: when.at, scheduled: true });
  let depart = Math.max(now, when.at - 45 * 60_000), res: Itinerary[] = [];
  for (let i = 0; i < 3; i++) {
    res = planTrip(transit, origin, dest, { systems, streets, nowMs: depart, scheduled: depart - now > 120_000 });
    if (!res.length) break;
    const best = Math.min(...res.map((r) => r.arriveAt * 1000));
    const next = Math.max(now, depart + (when.at - best));
    if (Math.abs(next - depart) < 90_000) break;
    depart = next;
  }
  const onTime = res.filter((r) => r.arriveAt * 1000 <= when.at + 60_000);
  return onTime.length ? onTime : res;
}

interface PlannerState {
  origin: PlanPlace | null;          // null = «Mi ubicación»
  dest: PlanPlace | null;
  when: When;
  sortBy: PlanSort;
  results: Itinerary[] | null;
  /** Cuándo se calcularon los resultados (ms), para renovarlos si ya pasó un rato. */
  plannedAt: number;
  sel: number;
  busy: boolean;
  /** El destino es donde ya estás (no hay viaje que mostrar). */
  here: boolean;
  /** Se sale de «Mi ubicación» y no se pudo saber dónde es: no es que falten rutas. */
  lost: boolean;
  /** Si es «home» o «work», el próximo lugar que se elija como destino se guarda como casa o trabajo. */
  saveAs: "home" | "work" | null;
  setSaveAs(s: "home" | "work" | null): void;
  setDest(p: PlanPlace | null): void;
  setOrigin(p: PlanPlace | null): void;
  setWhen(w: When): void;
  /** Con qué quiere viajar la persona (TransMilenio, SITP zonal, alimentador). */
  /** Con qué viajar: todo, solo TransMilenio o solo SITP. */
  modes: TravelChoice;
  setModes(k: TravelChoice): void;
  setSort(s: PlanSort): void;
  select(i: number): void;
  swap(): Promise<void>;
  /** `auto`: se renueva sola, sin que nadie lo pida (no abre ventanas de permiso ni de ubicación). */
  plan(auto?: boolean): Promise<void>;
}

let planSeq = 0;
export const usePlanner = create<PlannerState>((set, get) => ({
  origin: null, dest: null, when: { mode: "now" }, sortBy: "mejor", results: null, plannedAt: 0, sel: 0, busy: false, here: false, lost: false, saveAs: null,
  setSaveAs: (saveAs) => set({ saveAs }),
  setDest: (dest) => { set({ dest, results: null, sel: 0 }); void get().plan(); },
  setOrigin: (origin) => { set({ origin, results: null, sel: 0 }); void get().plan(); },
  modes: "todos",
  setModes: (k) => { if (get().modes === k) return; set({ modes: k, results: null, sel: 0 }); void get().plan(); },
  setWhen: (when) => { set({ when, results: null, sel: 0 }); void get().plan(); },
  setSort: (sortBy) => set({ sortBy, sel: 0 }),
  select: (sel) => set({ sel }),
  swap: async () => {
    const s = get(), me = await locateMe();
    const from: PlanPlace | null = s.origin ?? (me ? { name: "Mi ubicación", position: me } : null);
    set({ origin: s.dest, dest: from, results: null, sel: 0 });
    void get().plan();
  },
  plan: async (auto = false) => {
    // cada búsqueda lleva su número: si mientras tanto empezó otra (se cambió el destino, la hora…), su resultado se descarta. Antes, si
    // la ubicación tardaba, el resultado viejo podía llegar después y reemplazar al nuevo
    const id = ++planSeq, stale = () => id !== planSeq;
    const s = get();
    if (!s.dest) { set({ results: null, busy: false, here: false, lost: false }); return; }
    set({ busy: true, here: false });
    const me = s.origin ? null : await (auto ? locateQuietly() : locateMe());
    if (stale()) return;
    const origin: PlanPlace | null = s.origin ?? (me ? { name: "Mi ubicación", position: me } : null);
    // sin ubicación: si se renovaba sola, se deja lo que había; si no, se dice que no sabemos de dónde sales
    if (!origin) { set((c) => ({ busy: false, plannedAt: Date.now(), ...(auto && c.results?.length ? {} : { results: [], lost: true }) })); return; }
    set({ lost: false });
    if (alreadyThere(origin, s.dest)) { set({ busy: false, results: [], here: true, plannedAt: Date.now() }); return; }
    // un instante después, para que se vea «Buscando…» antes de que el cálculo ocupe el hilo principal
    // primero las calles alrededor del origen y el destino (como mucho ~1 s): con ellas se elige la parada a la que de verdad se camina menos
    void streetsAround(origin.position, s.dest.position).then((streets) => setTimeout(() => {
      if (stale()) return;
      let raw: Itinerary[];
      try { raw = planFor(origin, s.dest!, s.when, systemsFor(s.modes), streets); } catch { if (!stale()) set({ results: [], busy: false }); return; }
      // las caminatas, por las calles de verdad (si las calles tardan, primero en línea recta y luego se cambian)
      let shown: Itinerary[] | null = null;
      void withStreets(raw, 1500, (better) => { if (!stale() && get().results === shown) set({ results: better }); }).then((results) => {
        if (stale()) return;
        shown = results;
        set((c) => ({ results, plannedAt: Date.now(), busy: false, sel: Math.min(c.sel, Math.max(0, results.length - 1)) }));
      });
    }, 30));
  },
}));

export const sorted = (r: Itinerary[] | null, by: PlanSort): Itinerary[] => (r ? sortItineraries(r, by) : []);
