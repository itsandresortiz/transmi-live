import { type SystemType, busLook } from "@transmi/domain";

/** Buses vistos desde arriba, mirando hacia el norte (se giran con su rumbo). Salen del mismo dibujo que la web: tools/bus-sprites.ts. `s` = bus corto, `l` = articulado. */
export const BUS_SPRITES: Record<string, number> = {
  // el haz que muestra hacia dónde apunta el teléfono (mirando al norte; se gira con la brújula)
  "me-cone": require("../../assets/sprites-top/me-cone.png"),
  "top-troncal-s": require("../../assets/sprites-top/top-troncal-s.png"),
  "top-troncal-l": require("../../assets/sprites-top/top-troncal-l.png"),
  "top-dual-s": require("../../assets/sprites-top/top-dual-s.png"),
  "top-dual-l": require("../../assets/sprites-top/top-dual-l.png"),
  "top-alimentador-s": require("../../assets/sprites-top/top-alimentador-s.png"),
  "top-alimentador-l": require("../../assets/sprites-top/top-alimentador-l.png"),
  "top-zonal-s": require("../../assets/sprites-top/top-zonal-s.png"),
  "top-zonal-l": require("../../assets/sprites-top/top-zonal-l.png"),
  "top-amarillo-s": require("../../assets/sprites-top/top-amarillo-s.png"),      // zonales pintados de amarillo (rutas C)
  "top-amarillo-l": require("../../assets/sprites-top/top-amarillo-l.png"),
  "top-otro-s": require("../../assets/sprites-top/top-otro-s.png"),
  "top-otro-l": require("../../assets/sprites-top/top-otro-l.png"),
  semaforo: require("../../assets/semaforo.png"),
  cabina: require("../../assets/cabina.png"),      // TransMiCable: cabina roja con negro (sale de cableCabinImage de la web)
};

/** Imagen del bus en el mapa: la de su sistema o la amarilla, corta o articulada (troncal). */
export const busSpriteOf = (x: { system: SystemType; yellow?: boolean }): string =>
  x.system === "cable" ? "cabina" : `top-${busLook(x)}-${x.system === "troncal" ? "l" : "s"}`;      // «Voy en el cable»: la cabina (no hay «top-cable»)
