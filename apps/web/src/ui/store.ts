import { create } from "zustand";
import type { ServiceGroup } from "@transmi/domain";
import { safeStorage } from "../storage";
import type { ColorMode, Motion } from "../map/BusRenderer";

export type Tab = "rutas" | "buses" | "paradas" | "avisos" | "viaje";
export type SheetState = "peek" | "half" | "full";
/** Modo de pruebas del dueño: se abre la web con `?pruebas` en la dirección. Muestra lo que aún no es para los usuarios (el detalle de cada semáforo). */
export const OWNER_TESTS = typeof location !== "undefined" && new URLSearchParams(location.search).has("pruebas");
export interface Layers { streets: boolean; stops: boolean; network: boolean; buses: boolean; signals: boolean; traffic: boolean }

interface UiState {
  tab: Tab;
  query: string;
  system: ServiceGroup | null;
  limit: number;
  sheet: SheetState;
  routeId: string | null;
  /** Si se abrió «Ver ruta» desde un bus, la ruta se muestra desde el punto de vista de ese bus. */
  routeBusId: string | null;
  /** Parada abierta y, dentro de ella, la ruta elegida. */
  stopId: string | null;
  /** Estación abierta con todos sus vagones o plataformas. */
  groupIds: string[] | null;
  stopRoute: { routeId: string; direction: string } | null;
  direction: string;
  openAlert: number | null;
  followId: string | null;
  /** El usuario movió el mapa con el dedo: el seguimiento se pausa hasta que pida volver al bus. */
  followPaused: boolean;
  /** Parada que el usuario eligió: los tiempos de los buses se cuentan hasta ella. */
  targetStopId: string | null;
  settingsOpen: boolean;
  layers: Layers;
  colorMode: ColorMode;
  motion: Motion;
  toast: { text: string; n: number } | null;
  /** Tamaño del texto de los paneles (1 = normal). */
  textScale: number;
  highContrast: boolean;
  setHighContrast(v: boolean): void;
  /** Vista 3D del mapa (inclinado, edificios y relieve). Se recuerda en este navegador. */
  view3d: boolean;
  setView3d(v: boolean): void;

  setTab(t: Tab): void;
  setQuery(q: string): void;
  setSystem(s: ServiceGroup | null): void;
  more(): void;
  setSheet(s: SheetState): void;
  setRoute(id: string | null, busId?: string | null): void;
  openStop(id: string | null): void;
  openGroup(ids: string[] | null): void;
  setStopRoute(r: { routeId: string; direction: string } | null): void;
  setDirection(d: string): void;
  /** Cambia de sentido en la ficha de una ruta: el otro sentido puede tener otro código de ruta (TransMilenio publica cada uno aparte). */
  setRouteDirection(routeId: string, direction: string): void;
  setOpenAlert(i: number | null): void;
  setFollow(id: string | null): void;
  setFollowPaused(v: boolean): void;
  setTargetStop(id: string | null): void;
  setSettingsOpen(v: boolean): void;
  setLayer(k: keyof Layers, v: boolean): void;
  setColorMode(m: ColorMode): void;
  setMotion(m: Motion): void;
  setTextScale(n: number): void;
  showToast(text: string): void;
}

const SCALES = [1, 1.15, 1.3];
const savedScale = (() => { const n = Number(safeStorage.get("tm.textScale")); return SCALES.includes(n) ? n : 1; })();
if (typeof document !== "undefined") document.documentElement.style.setProperty("--ts", String(savedScale));

const savedContrast = safeStorage.get("tm.contrast") === "1";
if (typeof document !== "undefined" && savedContrast) document.documentElement.dataset.contrast = "high";

const saved3d = safeStorage.get("tm.3d") === "1";
const savedTab = ((): Tab => { const t = safeStorage.get("tm.tab"); return t === "viaje" || t === "paradas" || t === "buses" ? t : "rutas"; })();
const PAGE = 60;
export const useUi = create<UiState>((set) => ({
  tab: savedTab, query: "", system: null, limit: PAGE, sheet: "peek", routeId: null, routeBusId: null, stopId: null, groupIds: null, stopRoute: null, direction: "0",
  openAlert: null, followId: null, followPaused: false, targetStopId: null, settingsOpen: false,
  layers: { streets: true, stops: true, network: false, buses: true, signals: true, traffic: false },
  colorMode: "system", motion: "predict", toast: null, textScale: savedScale, highContrast: savedContrast, view3d: saved3d,
  setView3d: (view3d) => { safeStorage.set("tm.3d", view3d ? "1" : "0"); set({ view3d }); },
  setHighContrast: (highContrast) => { safeStorage.set("tm.contrast", highContrast ? "1" : "0"); if (highContrast) document.documentElement.dataset.contrast = "high"; else delete document.documentElement.dataset.contrast; set({ highContrast }); },

  setTab: (tab) => { if (tab !== "avisos") safeStorage.set("tm.tab", tab); set((s) => (s.tab === tab && !s.stopId ? s : { tab, stopId: null, groupIds: null, stopRoute: null, query: "", limit: PAGE })); },
  setQuery: (query) => set({ query, limit: PAGE }),
  setSystem: (system) => set({ system, limit: PAGE }),
  more: () => set((s) => ({ limit: s.limit + PAGE })),
  setSheet: (sheet) => set({ sheet }),
  setRoute: (routeId, busId = null) => set({ routeId, routeBusId: routeId ? busId : null, direction: "0", stopId: null, groupIds: null, stopRoute: null }),
  openGroup: (groupIds) => set({ groupIds, stopId: null, stopRoute: null, routeId: null, routeBusId: null }),
  openStop: (stopId) => set({ stopId, stopRoute: null, targetStopId: stopId, routeId: null, routeBusId: null }),
  setStopRoute: (stopRoute) => set({ stopRoute }),
  setDirection: (direction) => set({ direction }),
  setRouteDirection: (routeId, direction) => set({ routeId, direction }),
  setOpenAlert: (openAlert) => set({ openAlert }),
  setFollow: (followId) => set({ followId, followPaused: false }),
  setFollowPaused: (followPaused) => set({ followPaused }),
  setTargetStop: (targetStopId) => set({ targetStopId }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setLayer: (k, v) => set((s) => ({ layers: { ...s.layers, [k]: v } })),
  setColorMode: (colorMode) => set({ colorMode }),
  setMotion: (motion) => set({ motion }),
  setTextScale: (textScale) => { safeStorage.set("tm.textScale", String(textScale)); document.documentElement.style.setProperty("--ts", String(textScale)); set({ textScale }); },
  showToast: (text) => set((s) => ({ toast: { text, n: (s.toast?.n ?? 0) + 1 } })),
}));
