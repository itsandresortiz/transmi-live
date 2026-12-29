import type { ServiceAlert } from "@transmi/domain";
import type { NetworkDto } from "./parse";

/** Correcciones puntuales al GTFS de TransMilenio cuando va por detrás de lo que opera en la calle.
 *  Cada una se aplica solo si el recorrido trae la parada de referencia y todavía no trae la que se agrega: cuando TransMilenio
 *  publique el dato corregido, la corrección deja de hacer algo sola. */
export interface StopPatch {
  /** Por qué existe (lo que se vio en la calle o en la app oficial). */
  why: string;
  /** Nombre corto de la ruta (p. ej. «H15»). */
  route: string;
  /** Parada que ya está en el recorrido y sirve de referencia. */
  anchor: string;
  /** Parada que falta. */
  add: string;
  /** Va justo antes o justo después de la referencia. */
  where: "before" | "after";
}

export const STOP_PATCHES: readonly StopPatch[] = [
  // La app oficial lista la H15 como «Calle 57 (vagón A) → Calle 53 - Universidad Manuela Beltrán (vagón A) → Av. 39»; el GTFS la trae sin Calle 57.
  { why: "H15 para en Calle 57 antes de la nueva estación Calle 53 - Universidad Manuela Beltrán", route: "H15", anchor: "74430", add: "74109", where: "before" },
];

/** Nombres de paradas que el GTFS trae mal escritos o confusos (por id). Las estaciones de TransMiCable vienen como «Cable portal tunal» y
 *  «Mirador del Paraiso»; la del Portal Tunal se llama así para no confundirla con las plataformas de buses del mismo portal. */
export const STOP_NAMES: Readonly<Record<string, string>> = {
  cable_tunal: "Portal Tunal · TransMiCable",
  cable_jpablo: "Juan Pablo II",
  cable_manitas: "Manitas",
  cable_paraiso: "Mirador del Paraíso",
  cable_20julio: "Portal 20 de Julio · TransMiCable",
  // NQS - Calle 75: el B12 (y la E32) hacia el norte paran en el vagón 3, al otro lado del puente (lo vio el dueño en la estación,
  // 2026-12-18); el GTFS los trae como «A» (vagón 1), igual que el vagón 1 del otro sentido. El vagón de «B - 4 ó 6» (4, C25, D22) no se sabe (?).
  "62017": "NQS - Calle 75 C - 4 ó 6",
};

/** Plataformas de portal que el GTFS pone donde no son (lo que se vio en el sitio). Se mueve el punto a donde se sube la gente y se ajustan
 *  los trazados: las rutas que **salen** de ahí empiezan en el punto nuevo, y las que **llegan** (en los portales la misma plataforma la
 *  usan la ruta que llega y la que sale: C19 llega a la T4 y el mismo bus sale como F19) siguen por la vuelta del portal hasta él, para
 *  que sus tiempos de llegada sigan saliendo bien. Solo se aplica si la parada sigue donde la tenía el GTFS (`from`, a ≤ 25 m): cuando
 *  TransMilenio la corrija, esto deja de hacer algo solo. */
export interface StopPosition { why: string; stop: string; lat: number; lon: number; from: { lat: number; lon: number } }

// Portal Suba: dos islas. El GTFS trae T5–T8 cada una en su sitio sobre la isla oriental (G30 al norte, luego H17, L25 y B50 al sur), pero
// T1–T4 amontonadas en un mismo punto (a 3 m una de otra, casi encima de la T5): un dato de relleno. Esas cuatro están en la isla
// occidental (el dueño comprobó en el sitio el 2026-11-30 que la F19 sale de ahí). Orden según el plano oficial de TransMilenio que mandó
// el dueño (2026-12-20): Plataforma 1 = F19, J73, 7, H15 y Plataforma 2 = G30, H17, L25, B50 en el mismo sentido; como el GTFS pone la
// G30 al norte y la B50 al sur, en la isla occidental la F19 queda al norte y la H15 al sur (antes se tenía al revés). Cada puesto se
// alineó con su par de la otra isla según el plano.
const SUBA_WHY = "Portal Suba: T1–T4 en la isla occidental, en el orden del plano oficial (F19 al norte, H15 al sur)";
const SUBA: [string, number, number, number, number][] = [
  // [parada, lat y lon nuevos (borde occidental de la isla occidental, frente al carril de salida), lat y lon que trae hoy el GTFS]
  ["74450", 4.748328, -74.09498, 4.748051, -74.094247],     // T4 · F19 (frente a la G30)
  ["74451", 4.747566, -74.094799, 4.74809, -74.09425],      // T3 · J73 (frente a la H17)
  ["74452", 4.747097, -74.094687, 4.748117, -74.094255],    // T2 · 7
  ["74453", 4.746424, -74.094528, 4.748145, -74.094263],    // T1 · H15 (frente a la B50)
];
export const STOP_POSITIONS: readonly StopPosition[] = SUBA.map(([stop, lat, lon, fLat, fLon]) => ({ why: SUBA_WHY, stop, lat, lon, from: { lat: fLat, lon: fLon } }));

const metersBetween = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
  Math.hypot((a.lat - b.lat) * 110_540, (a.lon - b.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180));

/** Mueve las plataformas de `STOP_POSITIONS` y ajusta los trazados que salen de ellas o llegan a ellas. */
export function applyStopPositions(dto: NetworkDto, fixes: readonly StopPosition[] = STOP_POSITIONS): void {
  const byId = new Map(dto.stops.map((s) => [s.id, s]));
  for (const fx of fixes) {
    const st = byId.get(fx.stop);
    if (!st || metersBetween(st, fx.from) > 25) continue;
    st.lat = fx.lat; st.lon = fx.lon;
    const to = { lat: fx.lat, lon: fx.lon };
    // el punto del trazado más cercano a la plataforma nueva (sobre los tramos: los puntos pueden quedar a >100 m uno de otro)
    const nearest = (pts: number[], until: number) => {
      const ky = 110_540, kx = 111_320 * Math.cos((to.lat * Math.PI) / 180);
      let best = { i: -1, d: Infinity, lat: 0, lon: 0 };
      for (let i = 0; i + 3 < Math.min(pts.length, until); i += 2) {
        const ax = (pts[i + 1]! - to.lon) * kx, ay = (pts[i]! - to.lat) * ky, ex = (pts[i + 3]! - pts[i + 1]!) * kx, ey = (pts[i + 2]! - pts[i]!) * ky;
        const L2 = ex * ex + ey * ey, t = L2 > 0 ? Math.max(0, Math.min(1, -(ax * ex + ay * ey) / L2)) : 0;
        const d = Math.hypot(ax + t * ex, ay + t * ey);
        if (d < best.d) best = { i, d, lat: pts[i]! + t * (pts[i + 2]! - pts[i]!), lon: pts[i + 1]! + t * (pts[i + 3]! - pts[i + 1]!) };
      }
      return best;
    };
    // la vuelta del portal: un trazado que sale de esta plataforma, desde su inicio hasta el punto del carril frente a la plataforma nueva
    let loop: number[] | null = null;
    for (const sh of dto.shapes) {
      if (sh.stopIds[0] !== fx.stop || sh.pts.length < 4) continue;
      const n = nearest(sh.pts, 400);                                   // solo los primeros puntos (la salida del portal)
      if (n.i < 0 || n.d > 40) continue;
      if (!loop) loop = [...sh.pts.slice(0, n.i + 2), n.lat, n.lon];
      sh.pts = [n.lat, n.lon, ...sh.pts.slice(n.i + 2)];               // sale de la plataforma (del carril, frente a ella)
    }
    if (!loop) continue;
    for (const sh of dto.shapes) {
      if (sh.stopIds[sh.stopIds.length - 1] !== fx.stop || sh.stopIds[0] === fx.stop) continue;
      sh.pts = [...sh.pts, ...loop.slice(2)];                          // llega: sigue la vuelta hasta frente a la plataforma
    }
  }
}

/**
 * Paraderos del SITP que el GTFS pone dentro de la calzada (en la mitad de la avenida). Se corren al andén, al lado derecho del sentido de
 * los buses que paran ahí (2026-12-23, el dueño vio el de Portal Suba casi en la avenida). La lista sale de comparar cada paradero con las
 * vías de OpenStreetMap (`tools/paraderos-anden.mjs`) y se aplica solo al publicar la red. Cada fila: [parada, lat y lon nuevos, lat y lon del
 * GTFS]. Solo se mueve si la parada sigue donde la tenía el GTFS (a ≤ 3 m): cuando TransMilenio la corrija, deja de hacer algo sola.
 */
export type CurbFix = [string, number, number, number, number];
export function applyCurbFixes(dto: NetworkDto, fixes: readonly CurbFix[]): number {
  const byId = new Map(dto.stops.map((s) => [s.id, s]));
  let n = 0;
  for (const [id, lat, lon, fLat, fLon] of fixes) {
    const st = byId.get(id);
    if (!st || metersBetween(st, { lat: fLat, lon: fLon }) > 3) continue;
    st.lat = lat; st.lon = lon; n++;
  }
  return n;
}

/** Aplica las correcciones a los recorridos leídos del GTFS (no toca nada si la parada ya está o no existe). */
export function applyStopPatches(dto: NetworkDto, patches: readonly StopPatch[] = STOP_PATCHES): void {
  for (const s of dto.stops) { const n = STOP_NAMES[s.id]; if (n) s.name = n; }
  applyStopPositions(dto);
  const known = new Set(dto.stops.map((s) => s.id));
  for (const p of patches) {
    if (!known.has(p.add)) continue;
    const ids = new Set(dto.routes.filter((r) => r.shortName === p.route).map((r) => r.id));
    for (const sh of dto.shapes) {
      if (!ids.has(sh.routeId) || sh.stopIds.includes(p.add)) continue;
      const i = sh.stopIds.indexOf(p.anchor);
      if (i < 0) continue;
      sh.stopIds.splice(p.where === "before" ? i : i + 1, 0, p.add);
    }
  }
}

/** Cambio temporal anunciado por TransMilenio (cierre de un vagón por obras, una ruta que para en otra estación unos días).
 *  Solo vale entre `from` y `to` (fechas de Bogotá, ambas incluidas); fuera de esas fechas no hace nada, así que no hay que acordarse
 *  de borrarlo. Como el GTFS no trae estos cierres y los avisos en vivo tampoco, sin esto «Cómo llegar» mandaría a la gente a un
 *  vagón cerrado. Se aplica al armar la red: en el workflow «GTFS diario» (así les llega también a las apps ya publicadas) y en cada
 *  apertura de la web y de la app.
 *  Ojo: aquí solo cambia la red, no las horas programadas de cada parada. Los cierres nuevos van en `STOP_CHANGES` de
 *  scripts/patch_gtfs.py, que corrige las dos cosas a la vez. */
export interface TempStopChange {
  /** Lo que anunció TransMilenio y cuándo. */
  why: string;
  /** Nombre corto de la ruta (p. ej. «A60»). */
  route: string;
  /** Parada (vagón y sentido) que deja de atender. */
  stop: string;
  /** Si para en otra estación en su lugar, la parada nueva (va en el mismo puesto del recorrido). Sin esto, la ruta solo se salta la parada. */
  replaceWith?: string;
  /** Primer y último día (AAAA-MM-DD, hora de Bogotá). */
  from: string;
  to: string;
}

const SABANA_2026_11 = "Cierre temporal del vagón 1 de De La Sabana, sentido occidente-oriente (obras en la vía), del 17 al 23 de noviembre de 2026";
const ZONA_IND_2026_11 = "Cierre temporal del vagón 2 de Zona Industrial, sentido occidente-oriente (obras en la vía), del 17 al 23 de noviembre de 2026";
export const TEMP_STOP_CHANGES: readonly TempStopChange[] = [
  // De La Sabana A - 2 ó 5 (61650) → San Façon - Cra. 22 B - 2 ó 5 (61705, «vagón 2 de San Facón»); la J23 ya para ahí y solo se salta De La Sabana
  { why: SABANA_2026_11, route: "A60", stop: "61650", replaceWith: "61705", from: "2026-11-17", to: "2026-11-23" },
  { why: SABANA_2026_11, route: "C19", stop: "61650", replaceWith: "61705", from: "2026-11-17", to: "2026-11-23" },
  { why: SABANA_2026_11, route: "J23", stop: "61650", from: "2026-11-17", to: "2026-11-23" },
  // Zona Industrial B - 2 ó 5 (61718) → CDS - Cra. 32 B - 2 ó 5 (61641, «vagón 2 de CDS Carrera 32»); la B28 ya para en CDS y solo se salta Zona Industrial
  { why: ZONA_IND_2026_11, route: "E32", stop: "61718", replaceWith: "61641", from: "2026-11-17", to: "2026-11-23" },
  { why: ZONA_IND_2026_11, route: "B28", stop: "61718", from: "2026-11-17", to: "2026-11-23" },
];

/** Vagón que abre antes de que TransMilenio lo agregue al GTFS (p. ej. una estación que reabre tras obras). Se crea la parada y las rutas
 *  indicadas paran ahí, justo antes de `before` (una parada de su recorrido en ese sentido, así no se cuela en el sentido contrario).
 *  Si el GTFS ya trae una parada con `skipIfStopName`, manda la oficial (no se crea la nuestra ni queda repetida), pero las rutas que el
 *  GTFS aún no pone a parar ahí se le agregan igual: TransMilenio a veces publica el vagón con una sola de sus rutas (SENA, 19-dic-2026:
 *  solo la K53, sin la 4 ni la D22). */
export interface TempNewStop {
  why: string;
  stop: { id: string; code: string; name: string; lat: number; lon: number };
  routes: { route: string; before: string }[];
  skipIfStopName: RegExp;
  from: string;
  to: string;
}

const SENA_2026_12 = "Reapertura parcial de la estación SENA (troncal NQS Sur): vagón sur, solo sentido sur-norte, rutas 4, D22 y K53, desde el 19 de diciembre de 2026";
export const TEMP_NEW_STOPS: readonly TempNewStop[] = [
  {
    // El GTFS trae la estación SENA (7009) sin vagones (desde el 19-dic trae «SENA A - 4», 74493, pero solo con la K53). El vagón sur queda en la Autopista Sur con Av. 1.° de Mayo: se pone ~80 m al sur del
    // centro de la estación, sobre la NQS (posición aproximada (?)). 61764 = Santa Isabel A - 4 ó 6, la siguiente parada hacia el norte.
    why: SENA_2026_12,
    stop: { id: "TL-SENA-A", code: "SENA-A", name: "SENA A - 4 ó 6", lat: 4.59707, lon: -74.1113 },
    routes: [{ route: "4", before: "61764" }, { route: "D22", before: "61764" }, { route: "K53", before: "61764" }],
    skipIfStopName: /^SENA [A-D] -/i,
    from: "2026-12-19", to: "2027-12-31",
  },
];

/** Crea los vagones nuevos vigentes hoy y pone a parar ahí sus rutas. Repetirlo no cambia nada. */
export function applyTempNewStops(dto: NetworkDto, nowMs = Date.now(), adds: readonly TempNewStop[] = TEMP_NEW_STOPS): TempNewStop[] {
  const today = bogotaDate(nowMs), used: TempNewStop[] = [];
  for (const a of adds) {
    if (today < a.from || today > a.to) continue;
    const official = dto.stops.find((s) => s.id !== a.stop.id && a.skipIfStopName.test(s.name));
    const id = official?.id ?? a.stop.id;
    if (!official && !dto.stops.some((s) => s.id === a.stop.id)) dto.stops.push({ ...a.stop });
    let any = false;
    for (const r of a.routes) {
      const ids = new Set(dto.routes.filter((x) => x.shortName === r.route).map((x) => x.id));
      for (const sh of dto.shapes) {
        if (!ids.has(sh.routeId) || sh.stopIds.includes(id)) continue;
        const i = sh.stopIds.indexOf(r.before);
        if (i <= 0) continue;   // sin la parada siguiente (otro sentido) o si sería la primera del recorrido: no se toca
        sh.stopIds.splice(i, 0, id);
        any = true;
      }
    }
    if (any) used.push(a);
  }
  return used;
}

/** Fecha de Bogotá (AAAA-MM-DD) de una hora en milisegundos. */
export const bogotaDate = (ms: number): string => new Date(ms - 5 * 3600_000).toISOString().slice(0, 10);

/** Aplica los cambios temporales vigentes hoy. Repetirlo no cambia nada (la parada cerrada ya no está). */
export function applyTempStopChanges(dto: NetworkDto, nowMs = Date.now(), changes: readonly TempStopChange[] = TEMP_STOP_CHANGES): TempStopChange[] {
  const today = bogotaDate(nowMs), known = new Set(dto.stops.map((s) => s.id)), used: TempStopChange[] = [];
  for (const c of changes) {
    if (today < c.from || today > c.to) continue;
    const ids = new Set(dto.routes.filter((r) => r.shortName === c.route).map((r) => r.id));
    for (const sh of dto.shapes) {
      if (!ids.has(sh.routeId)) continue;
      const i = sh.stopIds.indexOf(c.stop);
      if (i < 0) continue;
      const swap = c.replaceWith && known.has(c.replaceWith) && sh.stopIds[i - 1] !== c.replaceWith && sh.stopIds[i + 1] !== c.replaceWith;
      if (swap) sh.stopIds[i] = c.replaceWith!; else sh.stopIds.splice(i, 1);
      used.push(c);
    }
  }
  return used;
}

/** Lo que se le dice a la gente de cada cierre temporal (aparece en «Avisos», en la estación y en las rutas afectadas). Viaja en la red
 *  publicada (`NetworkDto.notices`): basta cambiarlo aquí y esperar la red de la madrugada (o lanzar «GTFS diario»). */
export interface TempNotice { title: string; text: string; routes: string[]; stops: string[]; from: string; to: string }
export const TEMP_NOTICES: readonly TempNotice[] = [
  // Calle 53 - Universidad Manuela Beltrán (cartel oficial, 2026-12-28). Los cambios de vagón y la suspensión están en scripts/patch_gtfs.py
  {
    title: "Calle 53: vagón 3 cerrado hacia el sur",
    text: "Del 28 de diciembre al 6 de enero el vagón 3 de Calle 53 - Universidad Manuela Beltrán está cerrado en sentido norte-sur. La ruta 8 para en el vagón 2 y la J24 en el vagón 1. Hacia el norte todo sigue igual. Del 7 al 11 de enero se cierra el vagón 1.",
    routes: ["8", "J24"], stops: ["74434", "74432", "74430"], from: "2026-12-28", to: "2027-01-06",
  },
  {
    title: "Calle 53: vagón 1 cerrado hacia el sur",
    text: "Del 7 al 11 de enero el vagón 1 de Calle 53 - Universidad Manuela Beltrán está cerrado en sentido norte-sur. Las rutas H15 y H27 paran en el vagón 3 y la H20 en el vagón 2. La 8 y la J24 vuelven al vagón 3. Hacia el norte todo sigue igual.",
    routes: ["H15", "H20", "H27", "8", "J24"], stops: ["74430", "74432", "74434"], from: "2027-01-07", to: "2027-01-11",
  },
  {
    title: "La B23 y la K23 no operan hasta el 9 de enero",
    text: "TransMilenio suspende la ruta B23-K23 por temporada, del 28 de diciembre al 9 de enero.",
    routes: ["B23", "K23"], stops: [], from: "2026-12-28", to: "2027-01-09",
  },
  {
    // cartel oficial (2026-12-29). TransMilenio las quitó del GTFS mientras tanto: el nombre va en el título para que salga al buscarlas en Avisos
    title: "C73-J73, H76-J76 y B55-D55 en pausa por temporada",
    text: "Estas rutas de TransMilenio no operan del 28 al 31 de diciembre ni del 4 al 8 de enero. Vuelven después de esa fecha.",
    routes: ["C73", "J73", "H76", "J76", "B55", "D55"], stops: [], from: "2026-12-28", to: "2027-01-08",
  },
  {
    // anuncio de TransMilenio (2026-12-18); aún no vienen en el GTFS: cuando lleguen, la app las mostrará y calculará sola
    title: "Nuevas rutas D80 y M80 por la Calle 80",
    text: "Desde el 21 de diciembre, rutas duales nuevas por la Calle 80 (lunes a viernes). D80, 3 a 8 p. m.: de la Calle 90 con Av. 15, por la Carrera 7, a la Carrera 119. M80, 5 a 9 a. m.: de la Carrera 119 a la Calle 79 con Carrera 7. Paran en Polo, Boyacá y Granja - Cra. 77.",
    routes: ["D80", "M80"], stops: ["61490", "61491", "61492", "61494", "61496", "61497", "61498", "61499", "61479", "61481", "73779", "73780", "61521", "61523", "73569", "73570", "73571", "73572", "73653"],
    from: "2026-12-18", to: "2027-01-31",
  },
  {
    title: "Nueva troncal Av. 68",
    text: "Desde el 19 de diciembre funciona la troncal Av. 68: Col. Nicolás Esguerra, Calle 13, Bomberos y Av. La Esperanza. La C19 y la F19 van por la Av. 68 y la Calle 26 (Gobernación, Concejo, CAN) y ya no paran en Ricaurte, Distrito Grafiti, CDS - Cra. 32 ni De La Sabana: ahí siguen la F51 y la M51 (y en De La Sabana la 5, A60, F60, F23 y J23). K63 y Z63 paran en la Av. 68, Salitre El Greco y Quinta Paredes, y ya no en Pradera (ahí paran la A61 y la Z61). M85 y P85 pasan al carril exclusivo de la Av. 68. K10 y L10 paran en Av. Rojas y no en Salitre El Greco; B23 y K23 dejan de parar en CAN.",
    routes: ["C19", "F19", "K63", "Z63", "P85-M85", "F51", "M51", "A61", "Z61", "K10", "L10", "B23", "K23"],
    stops: ["74474", "74475", "74476", "74477", "74478", "74479", "74480", "74481", "74482", "74483", "74484", "74485", "74486", "74491", "74487", "74488", "74489", "74490"],
    from: "2026-12-19", to: "2027-01-31",
  },
  {
    title: "SENA reabre: vagón sur, hacia el norte",
    text: "Desde el 19 de diciembre la estación SENA abre en sentido sur-norte: solo el vagón 1 y el acceso sur (Calle 17 Sur); el vagón 2 sigue cerrado. Paran las rutas 4, D22 y K53. Si vienes del norte, los buses pasan de largo: bájate en Santa Isabel y camina, o sigue hacia el sur y regresa con la 4 o la D22. La zonal G536 conecta los alrededores con Santa Isabel.",
    routes: ["4", "D22", "K53", "G536"], stops: ["TL-SENA-A", "74493"], from: "2026-12-19", to: "2027-01-31",
  },
  {
    title: "De La Sabana: vagón 1 cerrado hacia el oriente",
    text: "Del 17 al 23 de noviembre el vagón 1 de De La Sabana está cerrado en sentido occidente-oriente por obras en la vía. Las rutas A60 y C19 paran en el vagón 2 de San Facón - Cra. 22. La J23 no para en De La Sabana.",
    routes: ["A60", "C19", "J23"], stops: ["61650", "61705"], from: "2026-11-17", to: "2026-11-23",
  },
  {
    title: "Zona Industrial: vagón 2 cerrado hacia el oriente",
    text: "Del 17 al 23 de noviembre el vagón 2 de Zona Industrial está cerrado en sentido occidente-oriente por obras en la vía. La ruta E32 para en el vagón 2 de CDS - Carrera 32. La B28 no para en Zona Industrial.",
    routes: ["E32", "B28"], stops: ["61718", "61641"], from: "2026-11-17", to: "2026-11-23",
  },
];

/** Los avisos de los cierres vigentes hoy, con las rutas de la red (`routeIdsOf` da los ids de un nombre corto). */
export function tempNoticeAlerts(nowMs: number, routeIdsOf: (shortName: string) => string[], notices: readonly TempNotice[] = TEMP_NOTICES): ServiceAlert[] {
  const today = bogotaDate(nowMs);
  const day = (d: string, end: boolean) => Date.parse(`${d}T${end ? "23:59:59" : "00:00:00"}-05:00`) / 1000;
  return notices.filter((n) => today >= n.from && today <= n.to).map((n, i) => ({
    id: -1 - i, headline: n.title, description: "", effect: "modified" as const, title: n.title, text: n.text,
    routeIds: n.routes.flatMap(routeIdsOf), stopIds: n.stops, startsAt: day(n.from, false), endsAt: day(n.to, true),
  }));
}
