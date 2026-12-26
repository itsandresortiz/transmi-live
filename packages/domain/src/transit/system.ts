/** Sistema de transporte al que pertenece una ruta o un bus. */
/** «cable»: TransMiCable (Tunal ↔ Mirador del Paraíso). No reporta posiciones en vivo: solo su horario y frecuencia del GTFS. */
export type SystemType = "troncal" | "dual" | "alimentador" | "zonal" | "cable" | "otro";

export const SYSTEM_LABEL: Record<SystemType, string> = {
  troncal: "Troncal",
  dual: "Dual",
  alimentador: "Alimentador",
  zonal: "Zonal",
  cable: "TransMiCable",
  otro: "Otros",
};
/** Cómo se ve el bus en la calle: el color de su sistema, salvo los zonales pintados de amarillo (ver `isYellowZonal`). */
export type BusLook = SystemType | "amarillo";

/** Zonales que circulan pintados de amarillo: según el dueño, todas las rutas cuyo código empieza por C (C138, C144…; las que van
 *  hacia la zona C, Suba). El GTFS no trae el color de la pintura (todas las zonales vienen en azul), así que se deduce del código.
 *  Solo códigos de 3 cifras (C1, C15, C25 son rutas de otra clase, sin confirmar su color) (sin confirmar).
 *  `codes`: los códigos con que se conoce la ruta (las dos mitades de «B144 … || C144 …»: el mismo bus va y vuelve). */
export function isYellowZonal(system: SystemType, codes: readonly string[]): boolean {
  return system === "zonal" && codes.some((c) => /^C\d{3}$/.test(c));
}

/** Aspecto del bus (para escoger su dibujo y su color en el mapa). */
export const busLook = (x: { system: SystemType; yellow?: boolean }): BusLook => (x.yellow ? "amarillo" : x.system);

export const SYSTEMS: SystemType[] = ["troncal", "dual", "alimentador", "zonal"];

/** Cómo lo dice la gente al viajar: «me toca en TransMilenio» o «en SITP». TransMilenio = troncales y el cable; SITP = zonales, duales
 *  y alimentadores (el dual, aunque entra a estaciones, se ve y se paga como un SITP). Es lo que se elige en el mapa y en «Cómo llegar»
 *  (2026-12-26, pedido del dueño); el detalle (Dual, Alimentador…) sigue en la ficha de cada ruta y bus. */
export type ServiceGroup = "transmilenio" | "sitp";
export const SERVICE_GROUPS: readonly ServiceGroup[] = ["transmilenio", "sitp"];
export const SERVICE_GROUP_LABEL: Record<ServiceGroup, string> = { transmilenio: "TransMilenio", sitp: "SITP" };
export const serviceGroupOf = (s: SystemType): ServiceGroup => (s === "troncal" || s === "cable" ? "transmilenio" : "sitp");
/** ¿Pasa el filtro? Sin filtro (`null`) pasa todo. */
export const inServiceGroup = (s: SystemType, g: ServiceGroup | null | undefined): boolean => !g || serviceGroupOf(s) === g;
/** «SITP · Alimentador», «TransMilenio · Troncal», «TransMiCable»: para la ficha de una ruta o un bus. */
export function systemFullLabel(s: SystemType): string {
  if (s === "cable" || s === "otro") return SYSTEM_LABEL[s];
  return `${SERVICE_GROUP_LABEL[serviceGroupOf(s)]} · ${SYSTEM_LABEL[s]}`;
}

export interface RouteDescriptor {
  shortName: string;
  longName: string;
  description?: string;
  agencyId?: string;
  routeType?: string;
  /** Color oficial de la ruta en el GTFS (hex sin #): rojo = troncal, verde = alimentador/dual, azul = zonal. */
  routeColor?: string;
}

const strip = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Clasifica una ruta del GTFS por su nombre y descripción. */
export function classifyRoute(r: RouteDescriptor): SystemType {
  const sn = r.shortName.trim().toUpperCase();
  // 1) lo que dice el propio GTFS: el color y el tipo oficiales de cada ruta (el nombre solo no basta: hay rutas «7» troncales y zonales)
  if (r.routeType === "6" || sn === "CABLE" || sn === "TRANSMICABLE") return "cable";      // cable aéreo (TransMiCable)
  const color = (r.routeColor ?? "").toLowerCase().replace("#", "");
  if (color === "ff0000") return "troncal";
  if (color === "0000ff") return "zonal";
  if (color === "00ff00") return /^\d{1,2}-\d{1,2}$/.test(sn) ? "alimentador" : "dual";
  const txt = strip([r.longName, r.description ?? "", r.agencyId ?? ""].join(" "));
  if (/alimentador/.test(txt) || /^\d{1,2}-\d{1,2}$/.test(sn)) return "alimentador";
  if (/\bdual\b/.test(txt)) return "dual";
  if (/troncal|transmilenio/.test(txt) || /^[A-M]\d{2}$/.test(sn)) return "troncal";
  if (r.routeType === "3" || /^[A-Z]{0,2}\d{1,3}[A-Z]?$/.test(sn) || /sitp|zonal/.test(txt)) return "zonal";
  return "otro";
}

/** Cuando todavía no hay GTFS, el sistema se deduce del propio reporte del bus:
 *  los viajes `TTBD…` circulan por las troncales y las placas internas `Z##-####` son del SITP zonal. */
export function inferSystemFromReport(r: { tripId?: string; label?: string; id?: string }): SystemType {
  if ((r.tripId ?? "").startsWith("TTBD")) return "troncal";
  if (/^Z\d/.test(r.label ?? r.id ?? "")) return "zonal";
  return "otro";
}
