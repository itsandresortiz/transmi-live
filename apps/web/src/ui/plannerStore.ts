import { create } from "zustand";
import { streetsAround, withStreets } from "../walk";
import { pushRecent, rememberable, samePlace, RECENTS_MAX, type Itinerary, type PlanPlace, type PlanSort, planTrip, sortItineraries, alreadyThere, type TravelChoice, systemsFor, type StreetMeters } from "@transmi/application";
import type { SystemType } from "@transmi/domain";
import { transit } from "../composition-root";
import { safeStorage } from "../storage";
import { nowMs } from "../clock";
import { useLocation } from "./location";

export type Field = "origin" | "dest";
export type SortBy = PlanSort;
/** Las opciones en el orden que pidió la persona. */
export function sortedResults(results: Itinerary[] | null, by: SortBy): Itinerary[] {
  return results ? sortItineraries(results, by) : [];
}
const KEY = "tm.recents.v1";
const loadRecents = (): PlanPlace[] => {
  try {
    const a = JSON.parse(safeStorage.get(KEY) ?? "[]") as PlanPlace[];
    return Array.isArray(a) ? a.filter(rememberable).slice(0, RECENTS_MAX) : [];
  } catch { return []; }
};

/** Cuándo viaja la persona: ahora, saliendo a cierta hora o llegando a cierta hora (`at` en ms). */
export type When = { mode: "now" } | { mode: "depart" | "arrive"; at: number };

/** Hora de hoy (o de mañana, si ya pasó) en Bogotá a partir de «HH:MM». */
export function timeToMs(hhmm: string, now = Date.now()): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm); if (!m) return null;
  const bogota = new Date(now - 5 * 3600_000);                    // Bogotá es UTC-5, sin horario de verano
  const base = Date.UTC(bogota.getUTCFullYear(), bogota.getUTCMonth(), bogota.getUTCDate(), Number(m[1]), Number(m[2])) + 5 * 3600_000;
  return base < now - 60_000 ? base + 86_400_000 : base;
}

interface PlannerState {
  when: When;
  setWhen(w: When): void;
  /** Con qué quiere viajar la persona (TransMilenio, SITP zonal, alimentador). */
  /** Con qué viajar: todo, solo TransMilenio o solo SITP. */
  modes: TravelChoice;
  setModes(k: TravelChoice): void;
  /** Origen elegido; `null` + `originMe` = «Mi ubicación». */
  origin: PlanPlace | null; originMe: boolean; dest: PlanPlace | null;
  editing: Field | null; text: Record<Field, string>;
  results: Itinerary[] | null; sel: number; busy: boolean;
  /** El destino es donde ya estás (no hay viaje que mostrar). */
  here: boolean;
  /** Si la persona ya escribió algo en el campo que está editando (si no, se ven «Recientes», no resultados para el nombre que tenía). */
  typed: boolean; computedAt: number; error: string | null;
  /** Se está esperando un toque en el mapa para este campo. */
  picking: Field | null;
  sortBy: SortBy;
  recents: PlanPlace[];
  clearRecents(): void;
  setSort(s: SortBy): void;
  setPlace(f: Field, p: PlanPlace | "me"): void;
  /** `current`: lo que ya tenía el campo (se muestra seleccionado; si se escribe, se reemplaza). */
  setEditing(f: Field | null, current?: string): void;
  setText(f: Field, t: string): void;
  setPicking(f: Field | null): void;
  swap(): void;
  select(i: number): void;
  reset(): void;
  plan(): void;
}


let planSeq = 0;
export const usePlanner = create<PlannerState>((set, get) => ({
  origin: null, originMe: true, dest: null, editing: null, text: { origin: "", dest: "" },
  results: null, sel: 0, busy: false, here: false, typed: false, computedAt: 0, error: null, picking: null, sortBy: "mejor", recents: loadRecents(), when: { mode: "now" }, modes: "todos",
  setModes: (k) => { if (get().modes === k) return; set({ modes: k, results: null, sel: 0 }); get().plan(); },
  setWhen: (when) => { set({ when, results: null, sel: 0 }); get().plan(); },
  setSort: (sortBy) => set({ sortBy, sel: 0 }),
  clearRecents: () => { safeStorage.set(KEY, "[]"); set({ recents: [] }); },

  setPlace: (f, p) => {
    if (p === "me") { if (f === "origin") set({ originMe: true, origin: null }); }
    else {
      // origen o destino elegido a mano: queda en «Recientes» para no escribirlo otra vez
      if (rememberable(p)) {
        const recents = pushRecent(get().recents, p, samePlace);
        safeStorage.set(KEY, JSON.stringify(recents));
        set({ recents });
      }
      if (f === "origin") set({ origin: p, originMe: false }); else set({ dest: p });
    }
    set((s) => ({ editing: null, text: { ...s.text, [f]: "" }, picking: null, results: null, sel: 0, error: null }));
    get().plan();
  },
  setEditing: (editing, current) => set((s) => ({ editing, typed: false, text: editing && current !== undefined ? { ...s.text, [editing]: current } : s.text })),
  // también reabre la búsqueda: tras elegir un lugar el campo puede seguir con el cursor y no llega un «foco» nuevo
  setText: (f, t) => set((s) => ({ editing: f, typed: true, text: { ...s.text, [f]: t } })),
  setPicking: (picking) => set({ picking, editing: null }),
  swap: () => {
    const s = get(), me = useLocation.getState().me;
    const from: PlanPlace | null = s.originMe ? (me ? { name: "Mi ubicación", position: me } : null) : s.origin;
    const to = s.dest;
    set({ origin: to, originMe: false, dest: from, results: null, sel: 0, error: null });
    get().plan();
  },
  select: (sel) => set({ sel }),
  reset: () => set({ when: { mode: "now" }, origin: null, originMe: true, dest: null, editing: null, results: null, sel: 0, picking: null, error: null, text: { origin: "", dest: "" } }),

  plan: () => {
    // cada búsqueda lleva su número: si mientras tanto empezó otra, su resultado se descarta (uno viejo no reemplaza al nuevo)
    const id = ++planSeq, stale = () => id !== planSeq;
    const s = get(), me = useLocation.getState().me;
    const origin: PlanPlace | null = s.originMe ? (me ? { name: "Mi ubicación", position: me } : null) : s.origin;
    if (!origin || !s.dest) { set({ results: null, busy: false, here: false }); return; }
    if (alreadyThere(origin, s.dest)) { set({ results: [], busy: false, here: true, error: null, computedAt: Date.now() }); return; }
    set({ busy: true, error: null, here: false });
    // un instante después, para que se vea «Buscando…» antes de que el cálculo ocupe el hilo principal
    // primero las calles alrededor del origen y el destino (como mucho ~1 s): con ellas se elige la parada a la que de verdad se camina menos
    void streetsAround(origin.position, s.dest.position).then((streets) => setTimeout(() => {
      if (stale()) return;
      let raw: Itinerary[];
      try { raw = planFor(origin, s.dest!, s.when, systemsFor(s.modes), streets); }
      catch (e) { if (stale()) return; set({ busy: false, results: [], error: e instanceof Error ? e.message : "No pudimos calcular el viaje" }); return; }
      // las caminatas, por las calles de verdad (si las calles tardan, primero en línea recta y luego se cambian)
      let shown: Itinerary[] | null = null;
      void withStreets(raw, 1500, (better) => { if (!stale() && get().results === shown) set({ results: better }); }).then((results) => {
        if (stale()) return;
        shown = results;
        set((c) => ({ results, busy: false, computedAt: Date.now(), sel: Math.min(c.sel, Math.max(0, results.length - 1)) }));
      });
    }, 30));
  },
}));

/** Calcula las opciones según cuándo viaja la persona. «Llegar a las…» busca la hora de salida que lo logra. */
function planFor(origin: PlanPlace, dest: PlanPlace, when: When, systems?: SystemType[], streets?: StreetMeters): Itinerary[] {
  const now = nowMs();
  const isNow = when.mode === "now" || (when.mode === "depart" && when.at - now < 120_000);
  // ahora: con buses en vivo; si el feed no reporta pero el horario dice que hay servicio (de día), se usa el horario; de madrugada, sin servicio, no hay nada que mostrar
  if (isNow) {
    const mode = nowMode();
    return mode === "none" ? [] : planTrip(transit, origin, dest, { systems, streets, nowMs: now, scheduled: mode === "schedule" });
  }
  if (when.mode === "depart") return planTrip(transit, origin, dest, { systems, streets, nowMs: when.at, scheduled: true });
  // llegar a las…: se parte de una salida estimada y se corrige según a qué hora llega realmente la mejor opción
  let depart = Math.max(now, when.at - 45 * 60_000), res: Itinerary[] = [];
  for (let i = 0; i < 3; i++) {
    const scheduled = depart - now > 120_000;
    res = planTrip(transit, origin, dest, { systems, streets, nowMs: depart, scheduled });
    if (!res.length) break;
    const best = Math.min(...res.map((r) => r.arriveAt * 1000));
    const next = Math.max(now, depart + (when.at - best));
    if (Math.abs(next - depart) < 90_000) break;
    depart = next;
  }
  const onTime = res.filter((r) => r.arriveAt * 1000 <= when.at + 60_000);
  return onTime.length ? onTime : res;
}

/** Cómo se puede planear «salir ahora»: `live` con buses reportando, `schedule` si no reportan pero el horario dice que la ciudad está en servicio, `none` si no hay servicio. */
export function nowMode(): "live" | "schedule" | "none" {
  if (transit.fleet.size >= 50) return "live";
  const now = nowMs();
  let running = 0;
  for (const id of transit.network.routes.keys()) if (transit.serviceEnds.routeStatus(id, now, 0)?.state === "running" && ++running >= 200) return "schedule";
  return "none";
}
