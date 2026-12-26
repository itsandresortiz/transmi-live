/**
 * Fuegos artificiales de Año Nuevo en el mapa (dueño, 2026-12-26): del 1 de enero a las 0:00 al 5 de enero a las 23:59, hora de Bogotá, todos
 * los años. Aquí está el guion (qué estalla, cuándo y dónde); cada app lo dibuja a su manera: la web chispa por chispa y el teléfono con
 * imágenes que crecen (`tools/fuegos.ts` las saca del mismo dibujo de la web).
 */
const BOGOTA_MS = 5 * 3600_000, LAST_DAY = 5;

/** El año que se celebra, o `null` fuera de esas fechas. */
export function newYearOf(nowMs: number): number | null {
  const d = new Date(nowMs - BOGOTA_MS);
  return d.getUTCMonth() === 0 && d.getUTCDate() <= LAST_DAY ? d.getUTCFullYear() : null;
}
/** Cuánto falta para las 0:00 del 1 de enero (ms): con el mapa abierto a esa hora, empiezan en punto. */
export function msToNewYear(nowMs: number): number {
  return Date.UTC(new Date(nowMs - BOGOTA_MS).getUTCFullYear() + 1, 0, 1) + BOGOTA_MS - nowMs;
}

/** Cuánto se oscurece toda la pantalla (poco y sin color, para que se siga viendo la app) y cuánto más justo detrás de cada explosión y del saludo:
 *  sin esa sombra, las chispas claras no se verían sobre los botones blancos. */
export const VEIL = 0.52, SHADE = 0.34;
/** Fuerza de la sombra (0–1) a los `u` segundos de estallar algo que dura `life`. */
export function shadeAt(u: number, life: number): number { return Math.max(0, Math.min(1, (u + 0.25) / 0.45, (life - u) / (life * 0.45))); }

/** El día de Bogotá («2027-01-01»): los fuegos salen solos una vez al día por persona. */
export const fireworksDay = (nowMs: number): string => new Date(nowMs - 5 * 3_600_000).toISOString().slice(0, 10);

export type FireworkKind = "esfera" | "anillo" | "sauce";
export type FireworkColor = "dorado" | "rojo" | "azul" | "verde" | "morado";
export const FIREWORK_COLORS: Record<FireworkColor, string> = { dorado: "#ffc94d", rojo: "#ff4358", azul: "#4db4ff", verde: "#4ff0a0", morado: "#c07bff" };
/** `at`: segundo en que estalla. `x`, `y`: 0–1 de la parte visible del mapa. `r`: radio, en partes del lado menor. */
export interface Firework { at: number; x: number; y: number; r: number; kind: FireworkKind; color: FireworkColor }

/** Lo que tarda el cohete en subir y lo que duran las chispas (s). */
export const ROCKET_S = 0.95, SPARK_S: Record<FireworkKind, number> = { esfera: 2.3, anillo: 2, sauce: 3.4 };
/** Cuándo estalla el cohete que escribe «¡Feliz año!», cuándo empieza a apagarse y cuándo termina todo (s). */
export const GREETING = { at: 3.4, x: 0.5, y: 0.42, out: 12.2 } as const, SHOW_S = 14.2;

export const FIREWORKS: readonly Firework[] = [
  { at: 1.3, x: 0.3, y: 0.3, r: 0.36, kind: "esfera", color: "dorado" },
  { at: 1.95, x: 0.74, y: 0.22, r: 0.32, kind: "esfera", color: "azul" },
  { at: 2.6, x: 0.52, y: 0.44, r: 0.28, kind: "anillo", color: "rojo" },
  // con el saludo escrito, los demás estallan arriba y abajo para no taparlo
  { at: 4.6, x: 0.2, y: 0.13, r: 0.3, kind: "esfera", color: "morado" },
  { at: 5.3, x: 0.8, y: 0.74, r: 0.32, kind: "esfera", color: "verde" },
  { at: 6.1, x: 0.76, y: 0.12, r: 0.42, kind: "sauce", color: "dorado" },
  { at: 6.9, x: 0.22, y: 0.76, r: 0.32, kind: "anillo", color: "azul" },
  { at: 7.7, x: 0.5, y: 0.1, r: 0.32, kind: "esfera", color: "rojo" },
  { at: 8.5, x: 0.6, y: 0.82, r: 0.3, kind: "esfera", color: "dorado" },
  // el final: amarillo, azul y rojo
  { at: 9.7, x: 0.18, y: 0.15, r: 0.38, kind: "esfera", color: "dorado" },
  { at: 10.1, x: 0.5, y: 0.09, r: 0.38, kind: "esfera", color: "azul" },
  { at: 10.5, x: 0.82, y: 0.15, r: 0.38, kind: "esfera", color: "rojo" },
  { at: 10.9, x: 0.5, y: 0.8, r: 0.46, kind: "sauce", color: "dorado" },
];

/** Cuánto se ha abierto una explosión `t` segundos después de estallar (0–1): sale disparada y el aire la frena. */
export function sparkSpread(t: number, k = 3): number { return t <= 0 ? 0 : 1 - Math.exp(-k * t); }
/** Cuánto han caído las chispas por su peso (en radios de la explosión). */
export function sparkDrop(t: number): number { return t <= 0 ? 0 : 0.055 * t * t; }
