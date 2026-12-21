import type { GeoPoint } from "@transmi/domain";
import { hav } from "./eta";
import type { Itinerary, Leg, WalkLeg } from "./planner";

/**
 * Caminar por las calles de verdad. «Cómo llegar» dibujaba cada tramo a pie en línea recta (atravesando manzanas, avenidas y el río) y
 * calculaba los metros con un factor fijo. Aquí está la red de andenes, calles, senderos, escaleras y puentes peatonales de Bogotá
 * (OpenStreetMap, © colaboradores, ODbL), cortada en celdas de 0,02° (~2,2 km) que la web y la app bajan solo donde hace falta,
 * y la búsqueda del camino más corto entre dos puntos (A*). La publica el workflow «Calles para caminar» (tools/calles-peatonales.ts)
 * en la rama `calles`.
 *
 * Formato de una celda (`cal_<x>_<y>.json`): `{ v: 1, k, e }`, donde cada elemento de `e` es un tramo de calle entre dos cruces:
 * `[lon0, lat0, dlon1, dlat1, …]` en cienmilésimas de grado (~1,1 m), el primer punto absoluto y los demás como diferencia con el anterior.
 * Cada tramo va en la celda de su primer punto; los cruces se unen entre celdas porque tienen las mismas coordenadas.
 */

export const WALK_CELL_DEG = 0.02;
/** Velocidad a pie (la misma de «Cómo llegar»). */
export const WALK_STREET_MPS = 1.25;
const Q = 1e5;
/** Metros por grado en Bogotá (latitud ~4,6°): más que suficiente para distancias de una caminata. */
const KX = 110_963, KY = 110_574;
/** Hasta cuánto puede estar un punto de la calle más cercana para empezar a caminar por ella (dentro de un conjunto, un parque…). */
const SNAP_M = 220;
/** Celdas del índice para encontrar la calle más cercana (~220 m). */
const GRID = 0.002;

export interface WalkCellFile { v: 1; k: string; e: number[][] }

export const walkCellKey = (lon: number, lat: number) => `${Math.floor(lon / WALK_CELL_DEG + 1e-9)}_${Math.floor(lat / WALK_CELL_DEG + 1e-9)}`;

/** Arma el archivo de una celda con tramos dados como listas de puntos en cienmilésimas de grado ([lon, lat] enteros). */
export function encodeWalkCell(key: string, edges: readonly (readonly (readonly [number, number])[])[]): WalkCellFile {
  return {
    v: 1, k: key,
    e: edges.map((pts) => {
      const out = [pts[0]![0], pts[0]![1]];
      for (let i = 1; i < pts.length; i++) out.push(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
      return out;
    }),
  };
}

/** Las celdas que hay que tener para caminar de `a` a `b` (el recuadro de los dos puntos con un margen para rodeos). */
export function walkCellsFor(a: GeoPoint, b: GeoPoint, marginM = 350): string[] {
  const dLat = marginM / KY, dLon = marginM / KX;
  const x0 = Math.floor((Math.min(a.lon, b.lon) - dLon) / WALK_CELL_DEG), x1 = Math.floor((Math.max(a.lon, b.lon) + dLon) / WALK_CELL_DEG);
  const y0 = Math.floor((Math.min(a.lat, b.lat) - dLat) / WALK_CELL_DEG), y1 = Math.floor((Math.max(a.lat, b.lat) + dLat) / WALK_CELL_DEG);
  const out: string[] = [];
  // un tramo que empieza en la celda vecina también puede pasar por aquí: se pide una celda más hacia cada lado
  for (let x = x0 - 1; x <= x1 + 1; x++) for (let y = y0 - 1; y <= y1 + 1; y++) out.push(`${x}_${y}`);
  return out;
}

/** Las celdas que necesita una lista de opciones de «Cómo llegar» (todas sus caminatas). */
export function walkCellsForPlans(list: readonly Itinerary[]): string[] {
  const set = new Set<string>();
  for (const it of list) for (const l of it.legs) if (l.kind === "walk" && hav(l.from, l.to) < 4000) for (const k of walkCellsFor(l.from, l.to)) set.add(k);
  return [...set];
}

/** Un montículo binario mínimo de (prioridad, nodo), para la búsqueda. */
class Heap {
  private k: number[] = []; private v: number[] = [];
  get size() { return this.k.length; }
  clear() { this.k.length = 0; this.v.length = 0; }
  push(key: number, val: number) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p]! <= key) break; k[i] = k[p]!; v[i] = v[p]!; i = p; }
    k[i] = key; v[i] = val;
  }
  pop(): number {
    const k = this.k, v = this.v, top = v[0]!, lk = k.pop()!, lv = v.pop()!;
    const n = k.length;
    if (n) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1; if (l >= n) break;
        const r = l + 1, c = r < n && k[r]! < k[l]! ? r : l;
        if (k[c]! >= lk) break;
        k[i] = k[c]!; v[i] = v[c]!; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

interface Snap { edge: number; seg: number; t: number; x: number; y: number; dist: number; /** metros desde el inicio del tramo */ along: number }

/** La red para caminar que ya llegó (crece a medida que se bajan celdas). */
export class WalkNet {
  private vIx = new Map<number, number>();
  private vx: number[] = []; private vy: number[] = [];
  private adj: number[][] = [];
  /** Cada tramo: sus dos cruces, su largo y sus puntos (lon, lat en grados, intercalados). */
  private ea: number[] = []; private eb: number[] = []; private elen: number[] = []; private epts: Float64Array[] = [];
  private grid = new Map<string, number[]>();
  private cells = new Set<string>();
  private cache = new Map<string, { meters: number; line: GeoPoint[] } | null>();

  get edgeCount() { return this.ea.length; }
  has(key: string) { return this.cells.has(key); }

  private vertex(x: number, y: number): number {
    const key = x * 1e7 + y;
    let i = this.vIx.get(key);
    if (i == null) { i = this.vx.length; this.vIx.set(key, i); this.vx.push(x / Q); this.vy.push(y / Q); this.adj.push([]); }
    return i;
  }

  /** Suma una celda. Devuelve cuántos tramos trajo. */
  addCell(file: unknown): number {
    const f = file as Partial<WalkCellFile> | null;
    if (!f || f.v !== 1 || typeof f.k !== "string" || !Array.isArray(f.e) || this.cells.has(f.k)) return 0;
    this.cells.add(f.k);
    this.cache.clear();
    let n = 0;
    for (const raw of f.e) {
      if (!Array.isArray(raw) || raw.length < 4 || raw.length % 2) continue;
      const pts = new Float64Array(raw.length);
      let x = 0, y = 0, len = 0;
      for (let i = 0; i < raw.length; i += 2) {
        x += raw[i]!; y += raw[i + 1]!;
        pts[i] = x / Q; pts[i + 1] = y / Q;
        if (i) len += Math.hypot((pts[i]! - pts[i - 2]!) * KX, (pts[i + 1]! - pts[i - 1]!) * KY);
      }
      const x0 = raw[0]!, y0 = raw[1]!;
      const a = this.vertex(x0, y0), b = this.vertex(x, y);
      if (a === b && len < 1) continue;
      const id = this.ea.length;
      this.ea.push(a); this.eb.push(b); this.elen.push(len); this.epts.push(pts);
      this.adj[a]!.push(id); if (b !== a) this.adj[b]!.push(id);
      // índice de la calle más cercana: cada segmento en las casillas que toca
      const seen = new Set<string>();
      for (let i = 0; i < pts.length; i += 2) {
        const gk = `${Math.floor(pts[i]! / GRID)}_${Math.floor(pts[i + 1]! / GRID)}`;
        if (seen.has(gk)) continue; seen.add(gk);
        const list = this.grid.get(gk); if (list) list.push(id); else this.grid.set(gk, [id]);
      }
      // un segmento largo puede cruzar una casilla sin tener puntos dentro: se marcan también las de los puntos intermedios
      for (let i = 2; i < pts.length; i += 2) {
        const dx = pts[i]! - pts[i - 2]!, dy = pts[i + 1]! - pts[i - 1]!, steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / (GRID / 2));
        for (let s = 1; s < steps; s++) {
          const gk = `${Math.floor((pts[i - 2]! + (dx * s) / steps) / GRID)}_${Math.floor((pts[i - 1]! + (dy * s) / steps) / GRID)}`;
          if (seen.has(gk)) continue; seen.add(gk);
          const list = this.grid.get(gk); if (list) list.push(id); else this.grid.set(gk, [id]);
        }
      }
      n++;
    }
    return n;
  }

  /** El punto de calle más cercano (≤ `SNAP_M`). */
  private snap(p: GeoPoint): Snap | null {
    const gx = Math.floor(p.lon / GRID), gy = Math.floor(p.lat / GRID);
    let best: Snap | null = null;
    const seen = new Set<number>();
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const e of this.grid.get(`${gx + dx}_${gy + dy}`) ?? []) {
        if (seen.has(e)) continue; seen.add(e);
        const pts = this.epts[e]!;
        let along = 0;
        for (let i = 2; i < pts.length; i += 2) {
          const ax = (pts[i - 2]! - p.lon) * KX, ay = (pts[i - 1]! - p.lat) * KY, bx = (pts[i]! - p.lon) * KX, by = (pts[i + 1]! - p.lat) * KY;
          const sx = bx - ax, sy = by - ay, L2 = sx * sx + sy * sy;
          const t = L2 > 0 ? Math.max(0, Math.min(1, -(ax * sx + ay * sy) / L2)) : 0;
          const qx = ax + sx * t, qy = ay + sy * t, d = Math.hypot(qx, qy);
          if (!best || d < best.dist) best = { edge: e, seg: i, t, x: p.lon + qx / KX, y: p.lat + qy / KY, dist: d, along: along + Math.sqrt(L2) * t };
          along += Math.sqrt(L2);
        }
      }
    }
    return best && best.dist <= SNAP_M ? best : null;
  }

  /** Los puntos de un tramo desde el punto donde se entra (`s`) hasta su extremo `toB` (true: hacia b; false: hacia a). */
  private partial(s: Snap, toB: boolean): GeoPoint[] {
    const pts = this.epts[s.edge]!, out: GeoPoint[] = [{ lon: s.x, lat: s.y }];
    if (toB) for (let i = s.seg; i < pts.length; i += 2) out.push({ lon: pts[i]!, lat: pts[i + 1]! });
    else for (let i = s.seg - 2; i >= 0; i -= 2) out.push({ lon: pts[i]!, lat: pts[i + 1]! });
    return out;
  }

  private edgeLine(e: number, fromVertex: number): GeoPoint[] {
    const pts = this.epts[e]!, out: GeoPoint[] = [];
    if (this.ea[e] === fromVertex) for (let i = 0; i < pts.length; i += 2) out.push({ lon: pts[i]!, lat: pts[i + 1]! });
    else for (let i = pts.length - 2; i >= 0; i -= 2) out.push({ lon: pts[i]!, lat: pts[i + 1]! });
    return out;
  }

  /**
   * Metros a pie por las calles desde `from` hasta cada punto de `targets` (null si no se llega por calles o pasa de `maxM`). Una sola
   * búsqueda para todos: la usa «Cómo llegar» para elegir la parada a la que de verdad se camina menos (antes se elegía en línea recta y una
   * estación al otro lado de la avenida salía «más cerca» que el portal al que se llega derecho).
   */
  metersFrom(from: GeoPoint, targets: readonly GeoPoint[], maxM: number): (number | null)[] {
    const s = this.snap(from);
    if (!s) return targets.map(() => null);
    const g = new Map<number, number>();
    const heap = new Heap();
    const sLen = this.elen[s.edge]!, sa = this.ea[s.edge]!, sb = this.eb[s.edge]!;
    for (const [v, d] of [[sa, s.along], [sb, Math.max(0, sLen - s.along)]] as const) if (d < (g.get(v) ?? Infinity)) { g.set(v, d); heap.push(d, v); }
    const done = new Set<number>();
    while (heap.size) {
      const v = heap.pop();
      if (done.has(v)) continue; done.add(v);
      const gv = g.get(v)!;
      if (gv > maxM || done.size > 200_000) break;
      for (const e of this.adj[v]!) {
        const w = this.ea[e] === v ? this.eb[e]! : this.ea[e]!, nd = gv + this.elen[e]!;
        if (nd < (g.get(w) ?? Infinity)) { g.set(w, nd); heap.push(nd, w); }
      }
    }
    return targets.map((p) => {
      const t = this.snap(p);
      if (!t) return null;
      const tLen = this.elen[t.edge]!;
      let best = Math.min((done.has(this.ea[t.edge]!) ? g.get(this.ea[t.edge]!)! : Infinity) + t.along, (done.has(this.eb[t.edge]!) ? g.get(this.eb[t.edge]!)! : Infinity) + tLen - t.along);
      if (t.edge === s.edge) best = Math.min(best, Math.abs(t.along - s.along));
      const m = best + s.dist + t.dist;
      return Number.isFinite(m) && m <= maxM + s.dist + t.dist ? m : null;
    });
  }

  /** El camino más corto a pie entre dos puntos, o null si no hay calles cerca o no se conectan. Los metros incluyen salir hasta la calle. */
  route(from: GeoPoint, to: GeoPoint): { meters: number; line: GeoPoint[] } | null {
    const ck = `${from.lon.toFixed(5)},${from.lat.toFixed(5)}>${to.lon.toFixed(5)},${to.lat.toFixed(5)}`;
    if (this.cache.has(ck)) return this.cache.get(ck)!;
    const r = this.search(from, to);
    if (this.cache.size > 400) this.cache.clear();
    this.cache.set(ck, r);
    return r;
  }

  private search(from: GeoPoint, to: GeoPoint): { meters: number; line: GeoPoint[] } | null {
    const s = this.snap(from), t = this.snap(to);
    if (!s || !t) return null;
    const straight = hav(from, to);
    const finish = (mid: GeoPoint[], meters: number) => {
      const line = dedupe([from, ...mid, to]);
      return { meters: meters + s.dist + t.dist, line };
    };
    // los dos en el mismo tramo: se camina por él
    if (s.edge === t.edge) {
      const pts = this.epts[s.edge]!, mid: GeoPoint[] = [{ lon: s.x, lat: s.y }];
      if (s.along <= t.along) for (let i = s.seg; i < t.seg; i += 2) mid.push({ lon: pts[i]!, lat: pts[i + 1]! });
      else for (let i = s.seg - 2; i >= t.seg; i -= 2) mid.push({ lon: pts[i]!, lat: pts[i + 1]! });
      mid.push({ lon: t.x, lat: t.y });
      const direct = finish(mid, Math.abs(t.along - s.along));
      // aun así puede haber algo más corto dando la vuelta (un tramo en U): se compara con la búsqueda normal abajo
      const other = this.astar(s, t, to, straight);
      return other && other.meters < Math.abs(t.along - s.along) ? finish(other.mid, other.meters) : direct;
    }
    const r = this.astar(s, t, to, straight);
    return r ? finish(r.mid, r.meters) : null;
  }

  private astar(s: Snap, t: Snap, to: GeoPoint, straight: number): { meters: number; mid: GeoPoint[] } | null {
    const g = new Map<number, number>(), prev = new Map<number, number>(), prevEdge = new Map<number, number>();
    const h = (v: number) => Math.hypot((this.vx[v]! - t.x) * KX, (this.vy[v]! - t.y) * KY);
    const heap = new Heap();
    const sLen = this.elen[s.edge]!;
    const sa = this.ea[s.edge]!, sb = this.eb[s.edge]!;
    // desde el punto de entrada se puede ir hacia cualquiera de los dos cruces del tramo
    const start: [number, number][] = [[sa, s.along], [sb, Math.max(0, sLen - s.along)]];
    for (const [v, d] of start) if (d < (g.get(v) ?? Infinity)) { g.set(v, d); prev.set(v, -1); prevEdge.set(v, -1); heap.push(d + h(v), v); }
    const tLen = this.elen[t.edge]!, ta = this.ea[t.edge]!, tb = this.eb[t.edge]!;
    const limit = straight * 4 + 1500;
    let best = Infinity, bestEnd = -1, settled = 0;
    const done = new Set<number>();
    while (heap.size) {
      const v = heap.pop();
      if (done.has(v)) continue; done.add(v);
      const gv = g.get(v)!;
      if (gv + h(v) >= best || gv > limit) break;
      if (++settled > 250_000) break;
      // llegar al tramo del destino desde uno de sus cruces
      if (v === ta && gv + t.along < best) { best = gv + t.along; bestEnd = v; }
      if (v === tb && gv + (tLen - t.along) < best) { best = gv + (tLen - t.along); bestEnd = v; }
      for (const e of this.adj[v]!) {
        const w = this.ea[e] === v ? this.eb[e]! : this.ea[e]!;
        const nd = gv + this.elen[e]!;
        if (nd < (g.get(w) ?? Infinity)) { g.set(w, nd); prev.set(w, v); prevEdge.set(w, e); heap.push(nd + h(w), w); }
      }
    }
    if (bestEnd < 0) return null;
    // se rearma el camino de atrás hacia adelante
    const chain: GeoPoint[][] = [];
    // el último trozo: del cruce al punto del destino dentro de su tramo
    const tail = this.partial(t, bestEnd === tb).reverse();      // va del cruce al punto de llegada
    chain.push(tail);
    let v = bestEnd;
    while (prev.get(v) !== -1) {
      const e = prevEdge.get(v)!, u = prev.get(v)!;
      chain.push(this.edgeLine(e, u));
      v = u;
    }
    // el primero: del punto de salida al cruce desde el que empezó
    chain.push(this.partial(s, v === sb));
    const mid = chain.reverse().flat();
    return { meters: best, mid };
  }
}

function dedupe(line: GeoPoint[]): GeoPoint[] {
  const out: GeoPoint[] = [];
  for (const p of line) { const q = out[out.length - 1]; if (!q || Math.abs(q.lon - p.lon) > 2e-6 || Math.abs(q.lat - p.lat) > 2e-6) out.push(p); }
  return out;
}

/**
 * Cambia las caminatas de las opciones por el camino de verdad por las calles: la línea del mapa, los metros y los minutos. Si la red
 * no tiene esa zona o el camino da un rodeo absurdo (una calle que falta en el mapa), se deja la línea recta de siempre.
 * La llegada se corre con la diferencia de la última caminata (y de la única, si el viaje es a pie); los buses no cambian.
 */
export function walkAlongStreets(list: readonly Itinerary[], net: WalkNet): Itinerary[] {
  if (!net.edgeCount) return list.slice();
  return list.map((it) => {
    let changed = false, shift = 0;
    const legs: Leg[] = it.legs.map((l, i) => {
      if (l.kind !== "walk" || l.line.length > 2) return l;
      const r = net.route(l.from, l.to);
      const straight = hav(l.from, l.to);
      if (!r || r.meters > straight * 2.6 + 250) return l;
      // un tramo de trasbordo traía 20 s de más (bajar del bus, buscar el otro): se conservan
      const extra = Math.max(0, l.seconds - (l.meters / 1.25));
      const seconds = Math.round(r.meters / WALK_STREET_MPS + (i > 0 && i < it.legs.length - 1 ? Math.min(extra, 30) : 0));
      if (i === it.legs.length - 1) shift += seconds - l.seconds;
      changed = true;
      const w: WalkLeg = { ...l, meters: r.meters, seconds, line: r.line };
      return w;
    });
    if (!changed) return it;
    const walks = legs.filter((l): l is WalkLeg => l.kind === "walk");
    return {
      ...it, legs, arriveAt: it.arriveAt + shift, seconds: it.seconds + shift,
      walkMeters: walks.reduce((a, l) => a + l.meters, 0), walkSeconds: walks.reduce((a, l) => a + l.seconds, 0),
    };
  });
}

/**
 * Baja las celdas que hagan falta (una vez cada una; las que no existen en el índice no se piden) y las suma a la red.
 * `fetchJson` lo pone cada app (la web con `fetch`; el teléfono con su copia guardada para usarla sin señal).
 */
export function walkCellLoader(base: string, fetchJson: (url: string) => Promise<unknown>, retryMs = 10 * 60_000) {
  const net = new WalkNet();
  let index: Record<string, number> | null = null, indexAt = -Infinity, indexing: Promise<void> | null = null;
  const pending = new Map<string, Promise<void>>();
  const loadIndex = async () => {
    try {
      const j = (await fetchJson(base + "calles-indice.json")) as { v?: number; n?: Record<string, number> } | null;
      index = j && j.v === 1 && j.n ? j.n : null;
    } catch { index = null; }
    indexAt = Date.now();
  };
  return {
    net,
    /** Deja listas las celdas pedidas (las que se puedan). Nunca falla: sin red o sin datos, la red queda como estaba. */
    async ensure(keys: readonly string[]): Promise<void> {
      if (!index && Date.now() - indexAt > retryMs) await (indexing ??= loadIndex().finally(() => { indexing = null; }));
      if (!index) return;
      const idx = index;
      await Promise.all(keys.filter((k) => idx[k] && !net.has(k)).slice(0, 40).map((k) => {
        let p = pending.get(k);
        if (!p) {
          p = fetchJson(`${base}cal_${k}.json`).then((f) => { net.addCell(f); }).catch(() => undefined).finally(() => pending.delete(k));
          pending.set(k, p);
        }
        return p;
      }));
    },
  };
}
