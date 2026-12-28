import { hav } from "./eta";
import type { TransitState } from "./transit-state";

/** Líneas de TransMiCable que no están en el GTFS de TransMilenio. Antes de abrir se dibujan tenues con su fecha; desde ese día, como línea
 *  abierta pero con «Horario por confirmar» (no se inventan horas ni cabinas, y «Cómo llegar» no las usa). El recorrido y las estaciones salen de
 *  OpenStreetMap (© colaboradores de OpenStreetMap, ODbL; `tools/osm-cable.ts`, 2026-11-21, vía 1161227799). Cuando TransMilenio la agregue al
 *  GTFS, esta deja de dibujarse sola y sale como el otro cable, con su horario. OpenStreetMap también marca en obra Potosí–Portal Sur, pero el
 *  dueño confirmó que sus obras no han empezado (2026-11-21): no va aquí. */
export interface UpcomingCable { name: string; /** Día de apertura en Bogotá («2026-12-29»). */ opens: string; line: readonly [number, number][]; stations: readonly { name: string; lon: number; lat: number }[] }

export const UPCOMING_CABLES: readonly UpcomingCable[] = [
  {
    name: "TransMiCable San Cristóbal",
    opens: "2026-12-29",   // anunciado por la prensa y confirmado por el dueño (2026-12-27)
    line: [[-74.095393, 4.566085], [-74.09537, 4.56583], [-74.095266, 4.564672], [-74.095165, 4.563552], [-74.095061, 4.562392], [-74.094956, 4.561232], [-74.094768, 4.559458], [-74.094527, 4.5569], [-74.094384, 4.555388], [-74.094289, 4.554377], [-74.094095, 4.552328], [-74.093948, 4.550768], [-74.093637, 4.550542], [-74.0934, 4.55037], [-74.092492, 4.549711], [-74.091179, 4.548758], [-74.089978, 4.547886], [-74.08984, 4.547786], [-74.088797, 4.547029], [-74.087018, 4.545738], [-74.086271, 4.545196], [-74.085542, 4.544667], [-74.085316, 4.544503], [-74.084947, 4.544235]],
    stations: [
      { name: "20 de Julio", lat: 4.566101, lon: -74.095309 },
      { name: "La Victoria", lat: 4.550766, lon: -74.09387 },
      { name: "Altamira", lat: 4.544435, lon: -74.08505 },
    ],
  },
];

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Qué decir de una de estas líneas ahora. `open`: ya llegó el día de apertura. */
export function upcomingCableSay(c: UpcomingCable, nowMs: number): { open: boolean; tag: string; note: string } {
  const today = new Date(nowMs - 5 * 3_600_000).toISOString().slice(0, 10), day = `${Number(c.opens.slice(8))} de ${MONTHS[Number(c.opens.slice(5, 7)) - 1]}`;
  if (today < c.opens) return { open: false, tag: `Abre el ${day}`, note: `Abre el ${day}. Todavía no presta servicio.` };
  if (today === c.opens) return { open: true, tag: "Abre hoy", note: "Abre hoy. TransMilenio aún no publica su horario en los datos abiertos." };
  return { open: true, tag: "Horario por confirmar", note: `En operación desde el ${day}. TransMilenio aún no publica su horario en los datos abiertos.` };
}

/** ¿TransMilenio ya la trae en sus datos? (una ruta de cable con una parada a menos de 400 m de su primera estación) */
const inNetwork = (state: TransitState, c: UpcomingCable): boolean => {
  const at = c.stations[0]!;
  for (const [id, shapes] of state.network.shapes) {
    if (state.routeById(id)?.system !== "cable") continue;
    for (const sh of shapes) for (const sid of sh.stopIds) { const p = state.stopById(sid)?.position; if (p && hav(p, at) < 400) return true; }
  }
  return false;
};

type Collection<G, P> = { type: "FeatureCollection"; features: { type: "Feature"; properties: P; geometry: G }[] };
/** Estas líneas como GeoJSON (línea y estaciones), para la web y la app. `op`: qué tan fuerte se dibujan. */
export function upcomingCablesGeo(state: TransitState, nowMs: number): {
  lines: Collection<{ type: "LineString"; coordinates: [number, number][] }, { name: string; op: number }>;
  stations: Collection<{ type: "Point"; coordinates: [number, number] }, { name: string; line: string; tag: string; note: string; rot: number; op: number }>;
} {
  const list = UPCOMING_CABLES.filter((c) => !inNetwork(state, c)).map((c) => ({ c, say: upcomingCableSay(c, nowMs) }));
  const lines = list.map(({ c, say }) => ({ type: "Feature" as const, properties: { name: c.name, op: say.open ? 0.9 : 0.35 }, geometry: { type: "LineString" as const, coordinates: c.line.map((p) => [p[0], p[1]] as [number, number]) } }));
  const stations = list.flatMap(({ c, say }) => {
    const a = c.line[0]!, b = c.line[c.line.length - 1]!;
    const rot = (Math.atan2((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]) * 180) / Math.PI;
    return c.stations.map((s) => ({ type: "Feature" as const, properties: { name: s.name, line: c.name, tag: say.tag, note: say.note, rot, op: say.open ? 1 : 0.35 }, geometry: { type: "Point" as const, coordinates: [s.lon, s.lat] as [number, number] } }));
  });
  return { lines: { type: "FeatureCollection", features: lines }, stations: { type: "FeatureCollection", features: stations } };
}
