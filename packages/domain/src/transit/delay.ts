/**
 * El retraso que informa TransMilenio es el de la SALIDA del bus, no cómo va ahora: en el 95 % de los viajes el número no cambia de principio
 * a fin, y a mitad de camino ya no se parece a lo observado (medido el 2026-12-26; ver docs/HISTORIAL.md y 07-decisions). Son tres datos
 * distintos y no se mezclan:
 *  1. con cuánto retraso salió: esto. Un detalle del pasado; solo se muestra en la ficha del bus;
 *  2. cómo avanza ahora: TODAVÍA NO SE MUESTRA NADA. Saldrá de las ubicaciones contra lo normal de su ruta y franja, nunca de este número;
 *  3. en cuánto llega: eta.ts, que no usa este dato.
 */
export type DepartureKind = "unknown" | "onTime" | "late" | "early";

export interface DepartureDelay {
  readonly kind: DepartureKind;
  /** Minutos redondeados (siempre positivo). */
  readonly minutes: number;
  readonly seconds: number | null;
}

/** Más de una hora, tarde o temprano, no es creíble: no se muestra. */
export const DELAY_MAX_S = 3600;

export function departureDelay(seconds: number | null | undefined): DepartureDelay {
  if (seconds == null || !Number.isFinite(seconds) || Math.abs(seconds) > DELAY_MAX_S) return { kind: "unknown", minutes: 0, seconds: null };
  const minutes = Math.round(Math.abs(seconds) / 60);
  if (minutes < 2) return { kind: "onTime", minutes: 0, seconds };
  return { kind: seconds > 0 ? "late" : "early", minutes, seconds };
}

/** La única frase con que se muestra, igual en la web, el iPhone y Android. `null` = no se sabe y no se dice nada. */
export function departureText(d: DepartureDelay): string | null {
  switch (d.kind) {
    case "unknown": return null;
    case "onTime": return "Salió a tiempo";
    case "late": return `Salió ${d.minutes} min tarde`;
    case "early": return `Salió ${d.minutes} min antes`;
  }
}
