import type { SystemType } from "@transmi/domain";
import type { PlatformSource } from "./portal-platforms";
import { routeRank } from "./route-order";

/**
 * Los paraderos de la calle en el mapa: un letrero azul con el bus y, de cerca, el nombre y las rutas que paran ahí. Las estaciones y los
 * portales no llevan letrero: ya se dibujan con sus vagones y plataformas.
 */
export interface StopBadge { text: string; system: SystemType | "mas" }
export interface StopSign { name: string; badges: StopBadge[] }

/** Desde qué acercamiento se intenta mostrar el nombre y las rutas. */
export const SIGN_DETAIL_ZOOM = 16.4;
/** Medidas del letrero en puntos de pantalla: ancho de cada ruta, separación, y a qué altura van el nombre y las rutas bajo el ícono. */
export const SIGN = { icon: 24, badgeW: 36, badgeH: 18, pitch: 38, nameY: 21, badgeY: 38, maxBadges: 4, nameMax: 24 } as const;

const cache = new WeakMap<object, Map<string, StopSign>>();

/** El letrero de un paradero, o `null` si es una estación, un portal, una estación del cable o una parada sin rutas. */
export function stopSign(state: PlatformSource, stopId: string): StopSign | null {
  let m = cache.get(state.network);
  if (!m) {
    m = new Map();
    // las rutas que se toman ahí; la que termina en ese paradero solo cuenta si no hay otra (ahí uno se baja)
    const board = new Map<string, Map<string, SystemType>>(), ends = new Map<string, Map<string, SystemType>>(), station = new Set<string>();
    for (const [rid, shapes] of state.network.shapes) {
      const r = state.network.routes.get(rid), sys = r?.system ?? "otro";
      for (const sh of shapes) sh.stopIds.forEach((id, i) => {
        if (sys === "troncal" || sys === "cable") station.add(id);
        const into = i === sh.stopIds.length - 1 ? ends : board;
        (into.get(id) ?? into.set(id, new Map()).get(id)!).set(r?.shortName ?? rid, sys);
      });
    }
    // son ~7.000 paraderos de una vez, justo al acercar el mapa: comparar textos en cada uno lo congelaba en el teléfono
    const byName = routeRank([...board.values(), ...ends.values()].flatMap((r) => [...r.keys()]));
    for (const s of state.network.stops.values()) {
      const routes = board.get(s.id) ?? ends.get(s.id);
      if (!routes || station.has(s.id)) continue;
      const l = state.labelOf(s);
      if (l.platform || l.wagon != null) continue;
      const all = [...routes].sort((a, b) => byName(a[0], b[0])), fits = all.length <= SIGN.maxBadges;
      const badges: StopBadge[] = all.slice(0, fits ? SIGN.maxBadges : SIGN.maxBadges - 1).map(([text, system]) => ({ text, system }));
      if (!fits) badges.push({ text: `+${all.length - badges.length}`, system: "mas" });
      const title = l.title.replace(/\s+Alim\.?\s+Plat\.?\s*(\d+)$/i, " · Alim. $1");      // «Portal Suba Alim Plat1»: así viene en el GTFS
      m.set(s.id, { name: title.length > SIGN.nameMax ? `${title.slice(0, SIGN.nameMax - 1).trimEnd()}…` : title, badges });
    }
    cache.set(state.network, m);
  }
  return m.get(stopId) ?? null;
}

/** El puesto de cada ruta en su fila, en medias separaciones desde el centro: 3 rutas → -2, 0, 2; 4 rutas → -3, -1, 1, 3. */
export const badgeSlot = (i: number, n: number): number => 2 * i - (n - 1);
export const BADGE_SLOTS = [-3, -2, -1, 0, 1, 2, 3] as const;

/**
 * Cuáles letreros muestran nombre y rutas: los que caben sin montarse sobre otro letrero ni taparle el ícono a otro paradero, empezando por
 * el más cercano al centro. Los demás quedan solo con el ícono y se abren al acercarse más. `x`, `y`: puntos de pantalla. `busy`: lo que tapan las burbujas de las
 * estaciones (debajo del vidrio un nombre ensuciaba el otro).
 */
export function signsThatFit(points: readonly { id: string; x: number; y: number; sign: StopSign }[], center: { x: number; y: number }, busy: readonly { l: number; r: number; t: number; b: number }[] = []): Set<string> {
  const out = new Set<string>(), taken: { l: number; r: number; t: number; b: number; id: string }[] = [], half = SIGN.icon / 2;
  const d2 = (p: { x: number; y: number }) => (p.x - center.x) ** 2 + (p.y - center.y) ** 2;
  for (const p of [...points].sort((a, b) => d2(a) - d2(b) || (a.id < b.id ? -1 : 1))) {
    const w = Math.max(p.sign.name.length * 6.8, p.sign.badges.length * SIGN.pitch) / 2 + 2;
    const box = { l: p.x - w, r: p.x + w, t: p.y - half, b: p.y + SIGN.badgeY + SIGN.badgeH / 2 + 2, id: p.id };
    if (busy.some((o) => o.l < box.r && o.r > box.l && o.t < box.b && o.b > box.t)) continue;
    if (taken.some((o) => o.l < box.r && o.r > box.l && o.t < box.b && o.b > box.t)) continue;
    if (points.some((o) => o.id !== p.id && o.x + half > box.l && o.x - half < box.r && o.y + half > box.t && o.y - half < box.b)) continue;
    taken.push(box); out.add(p.id);
  }
  return out;
}

/** Dónde queda un punto en la pantalla (mapa plano o inclinado, en puntos desde el centro). Con `height` (alto del mapa) cuenta también la
 *  perspectiva del mapa inclinado, como la hace MapLibre; sin él basta para repartir letreros. */
export function screenFrom(center: { lat: number; lon: number }, zoom: number, bearing: number, pitch = 0, height = 0): (p: { lat: number; lon: number }) => { x: number; y: number } {
  const world = 512 * 2 ** zoom, my = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
  const cy = my(center.lat), a = (-bearing * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a), squash = Math.cos((pitch * Math.PI) / 180);
  const eye = height * 1.5, lean = eye ? Math.sin((pitch * Math.PI) / 180) / eye : 0;      // la cámara de MapLibre está a 1,5 veces el alto del mapa
  return (p) => { const dx = ((p.lon - center.lon) / 360) * world, dy = (cy - my(p.lat)) * world; const y = dx * sin + dy * cos, near = 1 / Math.max(0.05, 1 - y * lean); return { x: (dx * cos - dy * sin) * near, y: y * squash * near }; };
}
