/**
 * Calles para caminar en «Cómo llegar»: andenes, calles, senderos, escaleras y puentes peatonales de Bogotá desde OpenStreetMap
 * (© colaboradores de OpenStreetMap, ODbL; la atribución ya sale en el mapa), cortados en celdas de 0,02° (ver
 * packages/application/src/walk-streets.ts). Corre en GitHub (workflow «Calles para caminar»): desde el contenedor de Claude el
 * servidor de OpenStreetMap corta la conexión. Publica en la rama `calles`: `cal_<x>_<y>.json` y `calles-indice.json`.
 * Uso: npx tsx tools/calles-peatonales.ts <carpeta>
 */
import { createReadStream, mkdirSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { WALK_CELL_DEG, encodeWalkCell } from "@transmi/application";

const OUT = process.argv[2] ?? "dist-calles";
/** Bogotá urbana y Soacha (sur, oeste, norte, este), en cuatro partes para no pedirle demasiado de una vez a OpenStreetMap. */
const BBOX = [4.45, -74.25, 4.85, -73.98] as const;
const SERVERS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
/** Vías por donde no se camina (autopistas, carriles de TransMilenio, obras, vías que ya no existen). */
const NO_WALK = /^(motorway|motorway_link|construction|proposed|raceway|bus_guideway|busway|abandoned|disused|razed|escape|rest_area|services|via_ferrata|elevator|emergency_bay)$/;

export interface OsmWay { type: "way"; id: number; nodes: number[]; tags?: Record<string, string> }
export interface OsmNode { type: "node"; id: number; lat: number; lon: number }

/** ¿Se puede caminar por esta vía? */
export function walkable(tags: Record<string, string> | undefined): boolean {
  if (!tags?.highway || NO_WALK.test(tags.highway)) return false;
  if (tags.area === "yes") return false;
  const foot = tags.foot ?? "";
  if (/^(no|private)$/.test(foot)) return false;
  if (/^(no|private)$/.test(tags.access ?? "") && !/^(yes|designated|permissive)$/.test(foot)) return false;
  return true;
}

/** Distancia de un punto a un segmento, en las mismas unidades (cienmilésimas de grado ≈ 1,1 m). */
function segDist(p: [number, number], a: [number, number], b: [number, number]): number {
  const sx = b[0] - a[0], sy = b[1] - a[1], L2 = sx * sx + sy * sy;
  const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * sx + (p[1] - a[1]) * sy) / L2)) : 0;
  return Math.hypot(p[0] - a[0] - sx * t, p[1] - a[1] - sy * t);
}
/** Quita puntos que casi no cambian el dibujo (tolerancia en cienmilésimas de grado). */
export function simplify(pts: [number, number][], tol = 1.5): [number, number][] {
  if (pts.length <= 2) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    let md = 0, mk = -1;
    for (let k = i + 1; k < j; k++) { const d = segDist(pts[k]!, pts[i]!, pts[j]!); if (d > md) { md = d; mk = k; } }
    if (mk >= 0 && md > tol) { keep[mk] = 1; stack.push([i, mk], [mk, j]); }
  }
  return pts.filter((_, k) => keep[k]);
}

/** Corta las vías en tramos entre cruces (un nodo compartido por dos vías o el extremo de una) y los reparte por celdas. */
export function buildWalkCells(ways: readonly OsmWay[], nodes: ReadonlyMap<number, { lat: number; lon: number }>) {
  const use = new Map<number, number>();
  const ok = ways.filter((w) => walkable(w.tags) && w.nodes.length >= 2);
  for (const w of ok) w.nodes.forEach((n, i) => use.set(n, (use.get(n) ?? 0) + (i === 0 || i === w.nodes.length - 1 ? 2 : 1)));
  const cells = new Map<string, [number, number][][]>();
  const q = (id: number): [number, number] | null => { const n = nodes.get(id); return n ? [Math.round(n.lon * 1e5), Math.round(n.lat * 1e5)] : null; };
  const seen = new Set<string>();
  let edges = 0;
  for (const w of ok) {
    let cur: [number, number][] = [];
    for (let i = 0; i < w.nodes.length; i++) {
      const p = q(w.nodes[i]!);
      if (!p) { cur = []; continue; }
      if (!cur.length || cur[cur.length - 1]![0] !== p[0] || cur[cur.length - 1]![1] !== p[1]) cur.push(p);
      const cut = i === w.nodes.length - 1 || (use.get(w.nodes[i]!) ?? 0) >= 2;
      if (cut && i > 0) {
        if (cur.length >= 2) {
          const line = simplify(cur);
          const a = line[0]!, b = line[line.length - 1]!;
          // el mismo tramo puede venir dos veces (vías dibujadas una encima de otra): se guarda una
          const key = a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1]) ? `${a}|${b}|${line.length}` : `${b}|${a}|${line.length}`;
          if (!seen.has(key)) {
            seen.add(key);
            const ck = `${Math.floor(a[0] / 1e5 / WALK_CELL_DEG + 1e-9)}_${Math.floor(a[1] / 1e5 / WALK_CELL_DEG + 1e-9)}`;
            const list = cells.get(ck); if (list) list.push(line); else cells.set(ck, [line]);
            edges++;
          }
        }
        cur = [p];
      }
    }
  }
  return { cells, edges };
}

async function overpass(bbox: readonly number[]): Promise<{ elements: (OsmWay | OsmNode)[] }> {
  // solo vías por donde se camina (lo demás se descarta igual después) y en pedazos pequeños: OpenStreetMap rechaza los pedidos grandes
  const query = `[out:json][timeout:180];way["highway"]["highway"!~"^(motorway|motorway_link|construction|proposed|raceway|bus_guideway|busway|abandoned|disused)$"]["area"!="yes"](${bbox.join(",")});out body qt;>;out skel qt;`;
  let err: unknown = null;
  for (let k = 0; k < 8; k++) {
    if (k) await new Promise((r) => setTimeout(r, 20_000 * k));
    try {
      const r = await fetch(SERVERS[k % SERVERS.length]!, { method: "POST", body: new URLSearchParams({ data: query }), headers: { "User-Agent": "transmi-live (datos abiertos)" } });
      const text = await r.text();
      if (!r.ok || !text.startsWith("{")) throw new Error(`HTTP ${r.status}: ${text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 200)}`);
      return JSON.parse(text) as { elements: (OsmWay | OsmNode)[] };
    } catch (e) { err = e; console.warn("intento", k + 1, "falló:", e instanceof Error ? e.message : e); }
  }
  throw err;
}

/** Un valor de etiqueta del formato OPL de osmium (los caracteres raros vienen como %xx%). */
const oplText = (v: string) => v.replace(/%([0-9a-f]+)%/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)));

/**
 * Lee las vías y sus nodos de un archivo OPL de osmium (`osmium cat … -f opl`; también acepta vías con las coordenadas puestas).
 * Es el camino normal en GitHub: baja el extracto de Colombia de Geofabrik (copia diaria de OpenStreetMap) en vez de pedirle la ciudad
 * por pedazos al servidor de consultas, que se satura y corta (así falló el 16-dic).
 */
export async function readOpl(file: string): Promise<{ ways: OsmWay[]; nodes: Map<number, { lat: number; lon: number }> }> {
  const ways: OsmWay[] = [], nodes = new Map<number, { lat: number; lon: number }>();
  const rl = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) {
    const f = line.split(" ");
    // un nodo: «n123 v1 … x-74.1 y4.65»
    if (line.startsWith("n")) {
      const x = f.find((v) => v.startsWith("x"))?.slice(1), y = f.find((v) => v.startsWith("y"))?.slice(1);
      if (x && y) nodes.set(Number(f[0]!.slice(1)), { lon: Number(x), lat: Number(y) });
      continue;
    }
    if (!line.startsWith("w")) continue;
    const id = Number(f[0]!.slice(1));
    const T = f.find((x) => x.startsWith("T"))?.slice(1) ?? "", N = f.find((x) => x.startsWith("N"))?.slice(1) ?? "";
    const tags: Record<string, string> = {};
    if (T) for (const kv of T.split(",")) { const i = kv.indexOf("="); if (i > 0) tags[oplText(kv.slice(0, i))] = oplText(kv.slice(i + 1)); }
    const refs: number[] = [];
    // cada nodo de la vía: «n123» o, con las coordenadas puestas, «n123x-74.1y4.65»
    for (const nd of N.split(",")) {
      const m = /^n(\d+)(?:x(-?[\d.]+)y(-?[\d.]+))?$/.exec(nd);
      if (!m) continue;
      const nid = Number(m[1]); refs.push(nid);
      if (m[2] && m[3] && !nodes.has(nid)) nodes.set(nid, { lon: Number(m[2]), lat: Number(m[3]) });
    }
    if (refs.length >= 2) ways.push({ type: "way", id, nodes: refs, tags });
  }
  return { ways, nodes };
}

async function main() {
  if (process.env.OPL) {
    const { ways, nodes } = await readOpl(process.env.OPL);
    console.log(`archivo OPL: ${ways.length} vías, ${nodes.size} nodos`);
    return publish(ways, nodes);
  }
  const [s, w, n, e] = BBOX;
  /** Pedazos de 0,05° (~5,5 km). */
  const STEP = 0.05, parts: number[][] = [];
  for (let la = s; la < n - 1e-9; la += STEP) for (let lo = w; lo < e - 1e-9; lo += STEP) parts.push([+la.toFixed(4), +lo.toFixed(4), +Math.min(n, la + STEP).toFixed(4), +Math.min(e, lo + STEP).toFixed(4)]);
  const ways = new Map<number, OsmWay>(), nodes = new Map<number, { lat: number; lon: number }>();
  let failed = 0;
  for (const b of parts) {
    try {
      const { elements } = await overpass(b);
      for (const el of elements) {
        if (el.type === "way") ways.set(el.id, el);
        else if (el.type === "node") nodes.set(el.id, { lat: el.lat, lon: el.lon });
      }
    } catch { failed++; }
    console.log(`pedazo ${b.join(",")}: ${ways.size} vías, ${nodes.size} nodos acumulados`);
    await new Promise((r) => setTimeout(r, 3000));      // con calma: el servidor es de todos
  }
  if (failed > 2) throw new Error(`${failed} pedazos sin respuesta de OpenStreetMap: no se publica una red con huecos`);
  publish([...ways.values()], nodes);
}

function publish(ways: OsmWay[], nodes: Map<number, { lat: number; lon: number }>) {
  const { cells, edges } = buildWalkCells(ways, nodes);
  mkdirSync(OUT, { recursive: true });
  const index: Record<string, number> = {};
  let bytes = 0;
  for (const [k, list] of cells) {
    const txt = JSON.stringify(encodeWalkCell(k, list));
    writeFileSync(join(OUT, `cal_${k}.json`), txt);
    index[k] = list.length; bytes += txt.length;
  }
  writeFileSync(join(OUT, "calles-indice.json"), JSON.stringify({ v: 1, cell: WALK_CELL_DEG, n: index, at: new Date().toISOString(), fuente: "© colaboradores de OpenStreetMap (ODbL)" }));
  console.log(`${edges} tramos en ${cells.size} celdas, ${(bytes / 1e6).toFixed(1)} MB`);
  if (edges < 50_000) throw new Error("Muy pocos tramos: algo falló con OpenStreetMap; no se publica");
}

if (process.argv[1]?.endsWith("calles-peatonales.ts")) void main().catch((e) => { console.error(e); process.exit(1); });
