/** Qué tan cerca se dibuja un bus que viene (Inicio de la app): 0 = lejos, apenas asoma; 1 = en la parada. Los últimos minutos ocupan más
 *  camino que los primeros, para que se note que ya casi llega; desde 15 minutos se queda al fondo. */
export function busApproach(etaSeconds: number, farSeconds = 900): number {
  if (!Number.isFinite(etaSeconds)) return 0;
  return 1 - Math.sqrt(Math.min(1, Math.max(0, etaSeconds - 15) / farSeconds));      // a 15 s ya se dice «llegando»
}
