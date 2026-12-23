/**
 * Paraderos del SITP que el GTFS deja dentro de la calzada → lista para correrlos al andén (`tools/data/paraderos-anden.json`, la aplica
 * `tools/network-dto.ts` al publicar la red). Compara cada paradero (no vagones ni plataformas) con las vías del mapa base (OpenFreeMap,
 * datos de OpenStreetMap) y lo corre lo mínimo hacia la derecha del sentido de sus buses hasta quedar ≥1 m fuera de la calzada (máx. 16 m).
 * Se saltan los dudosos: paraderos con buses en los dos sentidos y los que el GTFS ya pone a la izquierda del trazado.
 *
 * Uso (2026-12-23; a mano, cuando cambie mucho el GTFS):
 *   1. bajar los cuadros z14 de Bogotá a una carpeta: https://tiles.openfreemap.org/planet → `tiles/<x>/<y>` (x 4814–4823, y 7972–7992)
 *      como `<carpeta>/<x>-<y>.pbf`
 *   2. instalar en una carpeta aparte `@mapbox/vector-tile@2` y `pbf@4`, y correr con NODE_PATH apuntando a ella:
 *      NODE_PATH=<carpeta>/node_modules npx tsx tools/paraderos-anden.ts <gtfs-lite.zip> <carpeta-cuadros>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { TransitState } from "@transmi/application";
import { buildNetwork, parseGtfsLite } from "@transmi/infrastructure";

const req = createRequire(import.meta.url);
const Pbf = req("pbf").default ?? req("pbf");
const { VectorTile } = req("@mapbox/vector-tile");
const [zip, tilesDir] = process.argv.slice(2);
if (!zip || !tilesDir) { console.error("Uso: npx tsx tools/paraderos-anden.ts <gtfs-lite.zip> <carpeta-cuadros>"); process.exit(1); }

const M = 111_320;
/** De la línea central de cada tipo de vía al borde de la calzada (aprox.). */
const HALF: Record<string, number> = { trunk: 7, primary: 5.5, secondary: 4.5, tertiary: 3.5, minor: 3, service: 2 };
type Road = { cls: string; line: [number, number][] };
const cache = new Map<string, Road[]>();
function tile(x: number, y: number): Road[] {
  const k = `${x}-${y}`; if (cache.has(k)) return cache.get(k)!;
  const roads: Road[] = [];
  try {
    const L = new VectorTile(new Pbf(readFileSync(`${tilesDir}/${k}.pbf`))).layers.transportation;
    for (let i = 0; L && i < L.length; i++) {
      const f = L.feature(i), cls = f.properties.class as string;
      if (!(cls in HALF) || f.properties.brunnel === "tunnel" || f.properties.brunnel === "bridge") continue;
      const g = f.toGeoJSON(x, y, 14).geometry;
      const ls: number[][][] = g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
      for (const l of ls) roads.push({ cls, line: l.map(([lo, la]) => [la!, lo!] as [number, number]) });
    }
  } catch { /* cuadro que falta: sin vías */ }
  cache.set(k, roads); return roads;
}
function roadsNear(la: number, lo: number): Road[] {
  const n = 2 ** 14, x = Math.floor(((lo + 180) / 360) * n), y = Math.floor(((1 - Math.asinh(Math.tan((la * Math.PI) / 180)) / Math.PI) / 2) * n);
  const out: Road[] = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) out.push(...tile(x + dx, y + dy));
  return out.filter((r) => r.line.some((p) => Math.abs(p[0] - la) < 0.003 && Math.abs(p[1] - lo) < 0.003));
}
/** Distancia al trazado, su rumbo y de qué lado queda el punto (−1 derecha, +1 izquierda). */
function near(o: [number, number], line: readonly [number, number][]) {
  const c = Math.cos((o[0] * Math.PI) / 180);
  let b = { d: Infinity, h: 0, side: 0 };
  for (let i = 1; i < line.length; i++) {
    const ax = (line[i - 1]![1] - o[1]) * M * c, ay = (line[i - 1]![0] - o[0]) * M, bx = (line[i]![1] - o[1]) * M * c, by = (line[i]![0] - o[0]) * M;
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy; if (!L2) continue;
    const u = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)), cx = ax + u * dx, cy = ay + u * dy, d = Math.hypot(cx, cy);
    if (d < b.d) b = { d, h: (Math.atan2(dx, dy) * 180) / Math.PI, side: Math.sign(dx * -cy - dy * -cx) };
  }
  return b;
}
const clearance = (o: [number, number], rs: Road[]) => Math.min(...rs.map((r) => near(o, r.line).d - HALF[r.cls]!));
const move = (o: [number, number], deg: number, m: number): [number, number] =>
  [o[0] + (Math.cos((deg * Math.PI) / 180) * m) / M, o[1] + (Math.sin((deg * Math.PI) / 180) * m) / (M * Math.cos((o[0] * Math.PI) / 180))];
const angle = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

void (async () => {
  const net = buildNetwork(await parseGtfsLite(new Uint8Array(readFileSync(zip))));
  const st = new TransitState(); st.setNetwork(net);
  const byStop = new Map<string, [number, number][][]>();
  for (const shapes of net.shapes.values()) for (const sh of shapes) {
    const line = sh.points.map((p) => [p.lat, p.lon] as [number, number]);
    for (const id of new Set(sh.stopIds)) (byStop.get(id) ?? byStop.set(id, []).get(id)!).push(line);
  }
  const out: [string, number, number, number, number][] = [];
  let inRoad = 0;
  for (const s of net.stops.values()) {
    const l = st.labelOf(s);
    if (!st.isServed(s.id) || l.wagon || l.platform) continue;
    const o: [number, number] = [s.position.lat, s.position.lon], rs = roadsNear(o[0], o[1]);
    if (!rs.length || clearance(o, rs) >= -0.5) continue;
    inRoad++;
    const ds = (byStop.get(s.id) ?? []).map((ln) => near(o, ln)).filter((d) => d.d < 60).sort((a, b) => a.d - b.d);
    const first = ds[0];
    if (!first || ds.some((d) => d.d < 12 && angle(d.h, first.h) > 120) || (first.side > 0 && first.d > 2)) continue;   // dudosos
    let best: { p: [number, number]; cost: number } | null = null;
    for (let r = 1; r <= 16; r++) for (const a of [0, -3, 3, -6, 6, -10, 10]) {
      const p = move(move(o, first.h, a), first.h + 90, r), cost = Math.hypot(a, r);
      if ((!best || cost < best.cost) && clearance(p, rs) >= 1) best = { p, cost };
    }
    if (best) out.push([s.id, +best.p[0].toFixed(6), +best.p[1].toFixed(6), +o[0].toFixed(6), +o[1].toFixed(6)]);
  }
  writeFileSync("tools/data/paraderos-anden.json", `[\n${out.map((r) => JSON.stringify(r)).join(",\n")}\n]\n`);
  console.log(`paraderos dentro de la calzada: ${inRoad}; se corren al andén: ${out.length}`);
})();
