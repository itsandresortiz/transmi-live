import { type SystemType, busLook } from "@transmi/domain";

/** Buses vistos desde arriba, mirando hacia el norte (se giran con su rumbo). Salen del mismo dibujo que la web: tools/bus-sprites.ts. `s` = bus corto, `l` = articulado (solo la troncal: los rojos de TransMilenio). */
export const BUS_SPRITES: Record<string, number> = {
  // el haz que muestra hacia dónde apunta el teléfono (mirando al norte; se gira con la brújula)
  "me-cone": require("../../assets/sprites-top/me-cone.png"),
  "top-troncal-s": require("../../assets/sprites-top/top-troncal-s.png"),
  "top-troncal-l": require("../../assets/sprites-top/top-troncal-l.png"),
  "top-dual-s": require("../../assets/sprites-top/top-dual-s.png"),
  "top-alimentador-s": require("../../assets/sprites-top/top-alimentador-s.png"),
  "top-zonal-s": require("../../assets/sprites-top/top-zonal-s.png"),
  "top-amarillo-s": require("../../assets/sprites-top/top-amarillo-s.png"),      // zonales pintados de amarillo (rutas C)
  "top-otro-s": require("../../assets/sprites-top/top-otro-s.png"),
  semaforo: require("../../assets/semaforo.png"),
  // la luz de los semáforos medidos (npx tsx tools/signal-sprites.ts): el foco encendido y su reflejo en la calzada
  "foco-r": require("../../assets/semaforos/foco-r.png"),
  "foco-y": require("../../assets/semaforos/foco-y.png"),
  "foco-g": require("../../assets/semaforos/foco-g.png"),
  "luz-r": require("../../assets/semaforos/luz-r.png"),
  "luz-y": require("../../assets/semaforos/luz-y.png"),
  "luz-g": require("../../assets/semaforos/luz-g.png"),
  "calzada-r": require("../../assets/semaforos/calzada-r.png"),
  "calzada-y": require("../../assets/semaforos/calzada-y.png"),
  "calzada-g": require("../../assets/semaforos/calzada-g.png"),
  // paraderos: el letrero azul y el fondo de cada ruta (npx tsx tools/stop-sprites.ts)
  paradero: require("../../assets/paraderos/paradero.png"),
  estacion: require("../../assets/paraderos/estacion.png"),      // la estación tocada, bajo su burbuja
  "ruta-zonal": require("../../assets/paraderos/ruta-zonal.png"),
  "ruta-alimentador": require("../../assets/paraderos/ruta-alimentador.png"),
  "ruta-dual": require("../../assets/paraderos/ruta-dual.png"),
  "ruta-otro": require("../../assets/paraderos/ruta-otro.png"),
  "ruta-mas": require("../../assets/paraderos/ruta-mas.png"),
  cabina: require("../../assets/cabina.png"),      // TransMiCable: cabina roja con negro (sale de cableCabinImage de la web)
};

/** Imagen del bus en el mapa: la de su sistema o la amarilla, corta o articulada (troncal). */
export const busSpriteOf = (x: { system: SystemType; yellow?: boolean }): string =>
  x.system === "cable" ? "cabina" : `top-${busLook(x)}-${x.system === "troncal" ? "l" : "s"}`;      // «Voy en el cable»: la cabina (no hay «top-cable»)
