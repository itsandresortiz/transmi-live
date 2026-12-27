import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { type GuideState, type Itinerary, type PlanPlace, type OtherBus, type OtherBuses, type RideLeg, type StopRef, busForLeg, hav, legShape, startGuide, takeOther } from "@transmi/application";
import type { GeoPoint } from "@transmi/domain";
import { useRide } from "./ride";
import { virtualRideId } from "./virtualRide";
import { nowMs } from "./clock";
import { transit } from "./composition-root";
import { forgetTripFrom } from "./notify";

/** El viaje de «Cómo llegar» que la persona está siguiendo paso a paso. Vive fuera de las pantallas (los avisos siguen aunque las cierres)
 *  y se guarda en el teléfono para recuperarlo si la app se cierra a mitad de camino. */
interface TripState {
  it: Itinerary | null;
  dest: string;
  guide: GuideState;
  /** Atraso (+) o adelanto (−) medido con el bus en vivo, en segundos. */
  shift: number;
  /** El bus real que se sigue en el tramo actual (si se pudo identificar). */
  busId: string | null;
  /** A dónde va la persona, para poder buscar otra opción desde donde esté. */
  place: PlanPlace | null;
  /** Tramo en el que dijo «No voy en este bus» (se guarda: al reabrir la app no se le vuelve a subir solo a ese bus). */
  declined: number;
  /** Cuándo empezó a seguirse el viaje (ms), para decir al llegar cuánto duró. */
  startedAt: number;
  /** El último viaje que terminó porque llegaste (no si lo terminaste a mano): para mostrar «Llegaste» en vez de una pantalla vacía. */
  arrived: { dest: string; at: number; minutes: number } | null;
  start(it: Itinerary, dest: PlanPlace | null): void;
  update(guide: GuideState, shift: number, busId: string | null): void;
  stop(): void;
  /** Llegaste: se termina el viaje y se recuerda a dónde llegaste. */
  finish(): void;
  clearArrived(): void;
}
const NONE = { it: null, dest: "", guide: { leg: 0, phase: "done" } as GuideState, shift: 0, busId: null, place: null, declined: -1, startedAt: 0 };
/** Los trazados no hacen falta para guiar y pesan mucho: no se guardan. */
const light = (it: Itinerary): Itinerary => ({ ...it, legs: it.legs.map((l) => ({ ...l, line: [] })) });

export const useTrip = create<TripState>()(persist((set, get) => ({
  ...NONE,
  arrived: null,
  start: (it, place) => set({ it: light(it), dest: place?.name ?? "", place, guide: startGuide(it), shift: 0, busId: null, declined: -1, startedAt: Date.now(), arrived: null }),
  update: (guide, shift, busId) => set({ guide, shift, busId }),
  // «Terminar viaje»: si ibas en un bus del viaje con «Voy en este bus», ese también se termina; si no, seguía avisando «Prepárate» y
  // «Bájate aquí» y mostrando la pantalla de bloqueo aunque ya no siguieras ningún viaje (el dueño, 2026-12-21)
  stop: () => {
    const it = get().it, r = useRide.getState();
    if (it && r.busId && it.legs.some((l) => l.kind === "ride" && l.alight.id === r.alightId)) r.clear();
    set({ ...NONE, arrived: null });
  },
  finish: () => {
    const s = get(), at = Date.now();
    // el destino como lo escribió la persona; si no hay, la parada donde se bajó del último bus
    const last = [...(s.it?.legs ?? [])].reverse().find((l): l is RideLeg => l.kind === "ride");
    const dest = s.dest || (last ? placeText(last.alight) : "tu destino");
    set({ ...NONE, arrived: { dest, at, minutes: s.startedAt ? Math.max(1, Math.round((at - s.startedAt) / 60_000)) : 0 } });
  },
  clearArrived: () => set({ arrived: null }),
}), {
  name: "tm.trip.v1", storage: createJSONStorage(() => AsyncStorage),
  partialize: (s) => ({ it: s.it, dest: s.dest, guide: s.guide, shift: s.shift, place: s.place, declined: s.declined, startedAt: s.startedAt, arrived: s.arrived }),
  // un viaje guardado que ya debió terminar hace rato no se retoma
  onRehydrateStorage: () => (s) => { if (s?.it && Date.now() / 1000 > s.it.arriveAt + s.shift + 1800) s.stop(); },
}));

/** «Calle 100, vagón 2» / «Portal Norte, plataforma T1» / el nombre solo. */
export function placeText(ref: StopRef): string {
  // el nombre que trae el plan ya puede venir con su vagón («Av. Chile · vagón 2»): se arma desde la parada para no repetirlo
  const stop = transit.stopById(ref.id);
  if (!stop) return ref.name;
  const l = transit.labelOf(stop);
  return l.wagon ? `${l.title}, vagón ${l.wagon}` : l.platform ? `${l.title}, plataforma ${l.platform}` : l.title;
}

/** El tramo en bus en el que vas ahora (si el paso actual del viaje es un bus). */
export function currentRideLeg(): { leg: RideLeg; index: number } | null {
  const st = useTrip.getState(), l = st.it?.legs[st.guide.leg];
  return l && l.kind === "ride" ? { leg: l, index: st.guide.leg } : null;
}

/**
 * «Ya voy en el bus»: el viaje que sigues pasa a «Voy en este bus» con la parada de bajada ya marcada (la de este tramo). El bus es el real
 * si se sabe cuál es (el más cercano a ti de esa ruta o el que venía a tu parada); si no aparece en los datos, se sigue con tu GPS sobre
 * el recorrido, como «¿En qué bus vas?». El viaje sigue: al bajarte continúa con el paso siguiente. Devuelve el id para abrir el viaje.
 */
export function boardFromTrip(here: GeoPoint | null): string | null {
  const cur = currentRideLeg();
  if (!cur) return null;
  const st = useTrip.getState(), now = nowMs() / 1000;
  const near = here ? busForLeg(transit, cur.leg, "ride", here, now) : undefined;
  // el bus que venía a tu parada solo si sigue junto a ti (si no, era otro: el tuyo no sale en los datos y se te sigue con tu GPS)
  const waited = st.busId ? transit.fleet.get(st.busId) : undefined;
  const keep = waited && (!here || hav(here, waited.position) <= 300) ? waited.id : null;
  let id = near ?? keep;
  if (!id) { const sh = legShape(transit, cur.leg); if (sh) id = virtualRideId(cur.leg.routeId, sh.shapeIndex, sh.fromIndex); }
  if (!id) return null;
  useRide.getState().set(id, cur.leg.alight.id, cur.leg.stops);
  // la guía pasa a «vas en el bus» (si aún te tenía esperando)
  if (st.guide.phase === "wait") st.update({ leg: cur.index, phase: "ride" }, st.shift, id.startsWith("gps:") ? null : id);
  return id;
}

/** ¿Dijiste «No voy en este bus» en este tramo del viaje actual? (va en el viaje guardado: otro viaje empieza sin marca) */
export const declinedLeg = (leg: number): boolean => useTrip.getState().declined === leg;
/**
 * La guía ya te da por subido (te alejaste de la parada con el bus, o pasó la hora): se pasa de una vez a «Vas en el bus», sin
 * preguntar «¿Ya vas en el …?» (el dueño: «si ya reconoció que va en ese, no preguntarle»). Si dijiste que no, se respeta.
 * Si tu ubicación dice que sigues junto a la parada de subida, no se da por subido (el bus pudo pasar sin ti): queda la pregunta.
 */
export function autoBoard(here: GeoPoint | null): string | null {
  const st = useTrip.getState(), cur = currentRideLeg();
  if (!cur || st.guide.phase !== "ride" || ridingTripLeg() || declinedLeg(cur.index)) return null;
  if (here && hav(here, cur.leg.board.position) <= STILL_AT_STOP_M) return null;
  // sin bus identificado ni ubicación no hay con qué seguirte (quedaría quieto en la parada de subida): mejor preguntar
  if (!here && !st.busId) return null;
  return boardFromTrip(here);
}
/** Hasta esta distancia de la parada de subida se considera que sigues esperando (igual que la guía: 250 m). */
const STILL_AT_STOP_M = 250;
/** «No voy en este bus»: se deja de seguir ese bus y el paso vuelve a «espera el bus» (con «¿Se te pasó?» y los próximos). */
export function notOnThisBus(): void {
  const cur = currentRideLeg();
  if (!cur) return;
  useRide.getState().clear();
  const st = useTrip.getState();
  useTrip.setState({ declined: cur.index });
  st.update({ leg: cur.index, phase: "wait" }, st.shift, null);
}

/** ¿Ya vas en el bus de este tramo con «Voy en este bus»? */
export const ridingTripLeg = (): boolean => { const cur = currentRideLeg(), r = useRide.getState(); return !!cur && !!r.busId && r.alightId === cur.leg.alight.id; };

/** «También te sirve»: otros buses que vienen a tu estación y te dejan donde mismo. Los calcula el vigilante del viaje cada 15 s (una sola
 *  cuenta para la pantalla y el aviso) y no se guardan: son de este momento. */
export const useOtherBuses = create<{ found: OtherBuses | null; /** Tramo cuyo bus ya pasó y sigues esperando (iba lleno, no paró…); -1 = ninguno. */ missed: number }>()(() => ({ found: null, missed: -1 }));

/** Cambia el bus del tramo por este: el viaje, los avisos y la parada de bajada siguen con él. */
export function takeOtherBus(leg: number, o: OtherBus): void {
  const st = useTrip.getState();
  if (st.it?.legs[leg]?.kind !== "ride" || leg < st.guide.leg) return;
  const waiting = st.guide.leg === leg, r = takeOther(transit, st.it, st.guide, leg, o, nowMs() / 1000, st.shift);
  forgetTripFrom(leg);
  useOtherBuses.setState({ found: null, missed: -1 });
  // si aún vas en el bus anterior, ese se sigue siguiendo igual
  useTrip.setState({ it: light(r.it), guide: r.guide, shift: 0, busId: waiting ? o.busId : st.busId, declined: waiting ? -1 : st.declined });
}
