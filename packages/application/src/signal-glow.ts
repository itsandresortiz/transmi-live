import type { FeatureCollection, Point } from "geojson";
import type { TransitNetwork } from "@transmi/domain";
import { signalArms } from "./signal-arms";
import { opposite, signalNow, signalPlans, type SignalColor, type SignalMark, type SignalModel } from "./signal-timing";

/**
 * La luz de los semáforos medidos, como en la calle: el foco encendido y su reflejo en la calzada, del lado por donde llegan los carros.
 * Al cambiar, un color se apaga mientras el otro se enciende. Solo para los semáforos con tiempos medidos y solo en el modo de pruebas
 * (ver 07-decisions: el color en vivo no se muestra al público).
 */
export const SIGNAL_FADE_MS = 700;
/** Del semáforo al centro del reflejo en la calzada (m), hacia atrás. El reflejo mide ~44 m de largo. */
export const GLOW_BACK_M = 14;
/** El sentido del tráfico solo se toma de un carril a esta distancia o menos: más lejos puede ser otra calle. */
const LANE_MAX_M = 12;

export interface SignalLight { c: SignalColor; /** 0–1 */ o: number }
export interface LitSignal { lon: number; lat: number; lights: SignalLight[] }

/** Color de un semáforo en `t`; durante el cambio van dos, el que se apaga y el que se enciende (suman 1). */
export function signalLights(m: SignalModel, inverse: boolean, t: number): SignalLight[] {
  const at = (x: number) => (inverse ? opposite(m, x) : signalNow(m, x).c);
  const now = at(t), before = at(t - SIGNAL_FADE_MS);
  if (now === before) return [{ c: now, o: 1 }];
  // hace cuánto cambió (no pasan dos cambios en 0,7 s: el amarillo dura unos 2 s)
  let lo = 0, hi = SIGNAL_FADE_MS;
  while (hi - lo > 5) { const mid = (lo + hi) / 2; if (at(t - mid) === now) lo = mid; else hi = mid; }
  const k = lo / SIGNAL_FADE_MS, o = Math.round(k * k * (3 - 2 * k) * 100) / 100;
  return [{ c: before, o: 1 - o }, { c: now, o }].filter((x) => x.o > 0);
}

const plansOf = new WeakMap<readonly SignalMark[], ReturnType<typeof signalPlans>>();
/** Los semáforos medidos con su luz en `t`. Los que no tienen una medición a una hora parecida no salen. Los planes se arman una sola vez
 *  por lista de marcas (esto se llama muchas veces por segundo durante un cambio): hay que pasar siempre la misma lista. */
export function litSignals(measured: readonly { lat: number; lon: number; marks: readonly SignalMark[]; inverse?: boolean }[], t: number): LitSignal[] {
  const out: LitSignal[] = [];
  for (const s of measured) {
    let plans = plansOf.get(s.marks);
    if (!plans) plansOf.set(s.marks, (plans = signalPlans(s.marks)));
    const m = plans(t);
    if (m) out.push({ lon: s.lon, lat: s.lat, lights: signalLights(m, !!s.inverse, t) });
  }
  return out;
}
/** Cada cuánto volver a mirar: seguido mientras una luz se funde con otra; si no, con calma. */
export const litTick = (list: readonly LitSignal[]): number => (list.some((s) => s.lights.length > 1) ? 70 : 250);

/** Giro (grados) del dibujo de un semáforo, que mira al norte: la cápsula queda atravesada a la vía más cercana. Sin vía cerca, 0. */
export const signalRot = (a: { te: number; tn: number } | null | undefined): number => (a ? Math.round((Math.atan2(a.te, a.tn) * 180) / Math.PI) : 0);

/** Hacia dónde va el tráfico que controla cada semáforo (este, norte): el del carril con recorridos de bus más cercano. */
export function signalHeadings(net: TransitNetwork, points: readonly { lon: number; lat: number }[]): ({ e: number; n: number } | null)[] {
  return signalArms(net, points).map((a) => (a && a.dist <= LANE_MAX_M ? { e: a.te, n: a.tn } : null));
}

/** Lo que se dibuja: `k: "foco"` en el semáforo, girado para que la luz salga hacia los carros que llegan, y `k: "calzada"` detrás de la línea de pare, girado con la vía (`rot`, imagen que mira al
 *  norte). Sin sentido conocido, `k: "luz"`: el semáforo con un brillo parejo alrededor, sin apuntar a ningún lado. */
export function signalGlowGeo(list: readonly LitSignal[], headingOf: (s: LitSignal) => { e: number; n: number } | null): FeatureCollection<Point, { k: "foco" | "luz" | "calzada"; c: SignalColor; o: number; rot: number }> {
  const out: ReturnType<typeof signalGlowGeo> = { type: "FeatureCollection", features: [] };
  for (const s of list) {
    const h = headingOf(s), kx = 1 / (111_320 * Math.cos((s.lat * Math.PI) / 180)), ky = 1 / 110_540;
    const rot = signalRot(h && { te: h.e, tn: h.n });
    for (const l of s.lights) {
      if (h) out.features.push({ type: "Feature", properties: { k: "calzada", c: l.c, o: l.o, rot }, geometry: { type: "Point", coordinates: [s.lon - h.e * GLOW_BACK_M * kx, s.lat - h.n * GLOW_BACK_M * ky] } });
      out.features.push({ type: "Feature", properties: { k: h ? "foco" : "luz", c: l.c, o: l.o, rot }, geometry: { type: "Point", coordinates: [s.lon, s.lat] } });
    }
  }
  return out;
}

/** Color de la tapa de los semáforos en 3D: el de la luz que manda en un semáforo a menos de 3 m de cada punto; `null` si no está medido. */
export const SIGNAL_LIGHT_COLOR: Record<SignalColor, string> = { g: "#1fd06c", y: "#ffb800", r: "#ff3b30" };
export function litColorAt(list: readonly LitSignal[], lon: number, lat: number): string | null {
  for (const s of list) {
    if (Math.hypot((s.lon - lon) * 110_900, (s.lat - lat) * 110_540) > 3) continue;
    const top = s.lights.reduce((a, b) => (b.o > a.o ? b : a));
    return SIGNAL_LIGHT_COLOR[top.c];
  }
  return null;
}
