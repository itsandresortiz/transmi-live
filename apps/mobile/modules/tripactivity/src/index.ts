import { requireOptionalNativeModule } from "expo";

/** Lo que muestra la actividad en vivo del viaje (pantalla de bloqueo e isla dinámica). Debe coincidir con `ContentState` en Swift. */
export interface TripActivityState { title: string; detail: string; badge: string; color: string; until: number; untilLabel: string; step: number; steps: number; arrive: number; /** A dónde lleva al tocarla. */ link: string }
interface TripActivityNative {
  isAvailable(): boolean; show(dest: string, json: string): Promise<boolean>; end(): Promise<void>;
  /** Solo iPhone (y compilaciones desde la 1.0.10): crear las actividades con token de push / el último token. */
  setPush?(on: boolean): void; pushToken?(): string;
}

/** El módulo nativo, o `null` donde no existe (web, Android, compilaciones viejas). */
const native = requireOptionalNativeModule<TripActivityNative>("TripActivity");

/** Crea o actualiza la actividad en vivo. Nunca lanza: si no se puede (sin permiso, sin widget), devuelve `false`. */
// mostrar y quitar van en fila: si «Terminar viaje» la quitaba mientras otra actualización aún estaba en camino, esa llegaba después y la
// volvía a poner (quedaba en la pantalla de bloqueo con el viaje terminado)
let queue: Promise<unknown> = Promise.resolve();
const inLine = <T>(f: () => Promise<T>): Promise<T> => { const run = queue.then(f, f); queue = run.catch(() => undefined); return run; };
export function showTripActivity(dest: string, state: TripActivityState): Promise<boolean> {
  return inLine(async () => { try { return native ? await native.show(dest, JSON.stringify(state)) : false; } catch { return false; } });
}
/** iPhone: las próximas actividades se crean con token de push (para que el servidor las actualice con la app cerrada). */
export function setTripActivityPush(on: boolean): void {
  try { native?.setPush?.(on); } catch { /* compilación sin esta función */ }
}
/** El token de push de la actividad en curso (iPhone), o `null`. */
export function tripActivityPushToken(): string | null {
  try { return native?.pushToken?.() || null; } catch { return null; }
}
export function endTripActivity(): Promise<void> {
  return inLine(async () => { try { await native?.end(); } catch { /* no había actividad */ } });
}
