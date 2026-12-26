import { useEffect } from "react";
import { AppState, Platform } from "react-native";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Tu ubicación con el teléfono bloqueado, SOLO mientras sigues un viaje de «Cómo llegar» (2026-12-26, pedido del dueño). Antes la app se
 * detenía al apagar la pantalla: la guía no avanzaba, los avisos quedaban con la última hora calculada y ningún trasbordo se medía.
 * No pide el permiso «Siempre»: en iPhone basta «Al usar la app» más el modo de ubicación en segundo plano (sale el indicador azul) y en
 * Android un aviso fijo (servicio en primer plano). Por eso solo puede empezar con la app abierta. Las ubicaciones no se guardan ni salen
 * del teléfono. Con la app abierta manda la ubicación de siempre: lo de aquí solo se reparte cuando no está a la vista.
 */
const TASK = "tm.viaje.ubicacion";
/** Cada cuánto llegan ubicaciones con la pantalla apagada (también quieto: si no, en un trancón la guía se quedaba «sin ubicación»). */
const EVERY_MS = 5000;

export interface TripFix { lat: number; lon: number; accuracy: number | null; speed: number | null; /** ms */ at: number }

interface LockState { on: boolean; set(on: boolean): void }
/** «Guiarme con el teléfono bloqueado» (Más). Encendido por defecto. */
export const useLockedGuide = create<LockState>()(persist((set) => ({ on: true, set: (on) => set({ on }) }), {
  name: "tm.lockguide.v1", storage: createJSONStorage(() => AsyncStorage), partialize: (s) => ({ on: s.on }),
}));

type Listener = (fixes: readonly TripFix[]) => void;
const listeners = new Set<Listener>();
let wanted = false, running = false;
// encender y apagar van en fila: «Terminar viaje» justo al empezar dejaba el encendido llegando después del apagado
let queue: Promise<void> = Promise.resolve();
const inLine = (f: () => Promise<void>): void => { queue = queue.then(f).catch(() => undefined); };

const hidden = (): boolean => AppState.currentState !== "active";

/** Recibe tus ubicaciones (en orden) mientras la app no está a la vista y sigues un viaje. Devuelve cómo dejar de recibirlas. */
export function onLockedFixes(f: Listener): () => void { listeners.add(f); return () => { listeners.delete(f); }; }

async function halt(): Promise<void> {
  running = false;
  if (await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false)) await Location.stopLocationUpdatesAsync(TASK);
}

TaskManager.defineTask<{ locations?: Location.LocationObject[] }>(TASK, async ({ data, error }) => {
  // quedó encendida de una vez anterior (el sistema cerró la app a mitad de viaje) y ya nadie la necesita: se apaga
  if (!wanted) { if (hidden()) inLine(async () => { if (!wanted) await halt(); }); return; }
  if (error || !hidden() || !data?.locations?.length) return;
  const fixes = data.locations
    .map((p) => ({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy, speed: p.coords.speed, at: p.timestamp }))
    .sort((a, b) => a.at - b.at);
  for (const f of [...listeners]) { try { f(fixes); } catch { /* que uno falle no deja a los demás sin ubicación */ } }
});

function sync(): void {
  inLine(async () => {
    if (!wanted) { await halt(); return; }
    if (running || hidden()) return;                       // solo se puede empezar con la app a la vista; al volver se reintenta
    const perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted || !wanted) return;
    await Location.startLocationUpdatesAsync(TASK, {
      accuracy: Location.Accuracy.High,
      ...(Platform.OS === "android" ? { timeInterval: EVERY_MS, distanceInterval: 0 } : { deferredUpdatesInterval: EVERY_MS }),
      activityType: Location.ActivityType.OtherNavigation,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: "Guiándote en tu viaje",
        notificationBody: "Usamos tu ubicación hasta que llegues. No se guarda.",
        notificationColor: "#e11d2e",
        killServiceOnDestroy: true,
      },
    });
    running = true;
  });
}

/** Se apaga sin esperar a que cambie nada más (p. ej. un viaje que debió terminar hace rato). */
export function stopLockedGuide(): void { wanted = false; sync(); }

/** Enciende la ubicación con el teléfono bloqueado mientras `active` (hay un viaje) y la persona no la haya apagado en Más. */
export function useLockedLocation(active: boolean, ready: boolean): void {
  const on = useLockedGuide((s) => s.on);
  useEffect(() => {
    if (!ready) return;
    wanted = active && on;
    sync();
    if (!wanted) return;
    // el permiso pudo darse después de empezar el viaje, o el viaje se recuperó al abrir la app: se intenta otra vez al volver a ella
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") sync(); });
    return () => { sub.remove(); wanted = false; sync(); };
  }, [active, ready, on]);
}
