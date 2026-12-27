import type { TransitNetwork } from "@transmi/domain";

/**
 * Hacia dónde va el brazo de cada semáforo en 3D. En Bogotá casi todos son de poste en «L»: el poste en el andén y un brazo horizontal
 * sobre los carriles, con las caras colgando de él. Los datos (Movilidad y OpenStreetMap) solo dicen dónde está cada semáforo, no hacia
 * dónde mira, así que se toma la calle por la que pasan los buses más cercana (los recorridos del GTFS): el brazo va perpendicular a
 * ella, desde el borde hacia el centro, del lado en que está el punto. Sin calle a ≤ 30 m se dibuja el poste recto de antes.
 */
export interface SignalArm { /** Pie del poste (en el andén). */ lon: number; lat: number; /** Dirección del brazo (este, norte), unitaria. */ fe: number; fn: number; /** Largo del brazo, m. */ len: number; /** Sentido del carril más cercano (este, norte) y a cuántos metros queda. */ te: number; tn: number; dist: number }

const CELL = 0.0004;                     // ~45 m
const MAX_M = 30;
/** Del centro de la calle al poste (media calzada de dos o tres carriles); si el punto ya está más afuera, el poste queda en el punto. */
const HALF_ROAD_M = 6.5;
const ARM_MAX_M = 6;

/** El poste en «L» de varios semáforos a la vez (los de la pantalla). Solo se miran los tramos de calle dentro del recuadro de esos
 *  semáforos: armar el índice de toda la ciudad tomaba ~0,9 s en un computador (más en un teléfono). */
export function signalArms(net: TransitNetwork, points: readonly { lon: number; lat: number }[]): (SignalArm | null)[] {
  if (!points.length) return [];
  let w = Infinity, e = -Infinity, so = Infinity, n = -Infinity;
  for (const p of points) { w = Math.min(w, p.lon); e = Math.max(e, p.lon); so = Math.min(so, p.lat); n = Math.max(n, p.lat); }
  const pad = 0.0006; w -= pad; e += pad; so -= pad; n += pad;
  const cols = Math.max(1, Math.ceil((e - w) / CELL)), rows = Math.max(1, Math.ceil((n - so) / CELL));
  if (cols * rows > 2_000_000) return points.map(() => null);          // recuadro de media ciudad: no se dibujan tantos de todos modos
  const grid = new Map<number, number[]>();                            // celda → tramos (lon, lat, lon, lat seguidos)
  for (const list of net.shapes.values()) for (const sh of list) {
    const pts = sh.points;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!, b = pts[i]!;
      if (Math.max(a.lon, b.lon) < w || Math.min(a.lon, b.lon) > e || Math.max(a.lat, b.lat) < so || Math.min(a.lat, b.lat) > n) continue;
      const x0 = Math.max(0, Math.floor((Math.min(a.lon, b.lon) - w) / CELL)), x1 = Math.min(cols - 1, Math.floor((Math.max(a.lon, b.lon) - w) / CELL));
      const y0 = Math.max(0, Math.floor((Math.min(a.lat, b.lat) - so) / CELL)), y1 = Math.min(rows - 1, Math.floor((Math.max(a.lat, b.lat) - so) / CELL));
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 400) continue;              // tramo larguísimo (dato malo)
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const k = x * rows + y, c = grid.get(k);
        if (c) c.push(a.lon, a.lat, b.lon, b.lat); else grid.set(k, [a.lon, a.lat, b.lon, b.lat]);
      }
    }
  }
  return points.map((p) => armAt(grid, Math.floor((p.lon - w) / CELL), Math.floor((p.lat - so) / CELL), rows, cols, p.lon, p.lat));
}

export function signalArm(net: TransitNetwork, lon: number, lat: number): SignalArm | null { return signalArms(net, [{ lon, lat }])[0] ?? null; }

function armAt(g: Map<number, number[]>, cx: number, cy: number, rows: number, cols: number, lon: number, lat: number): SignalArm | null {
  const kx = 111_320 * Math.cos((lat * Math.PI) / 180), ky = 110_540;
  let best = Infinity, bx = 0, by = 0, tx = 0, ty = 0;
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const x = cx + dx, y = cy + dy;
    if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
    const c = g.get(x * rows + y);
    if (!c) continue;
    for (let i = 0; i < c.length; i += 4) {
      // en metros, con el semáforo en el origen
      const ax = (c[i]! - lon) * kx, ay = (c[i + 1]! - lat) * ky, ex = (c[i + 2]! - lon) * kx - ax, ey = (c[i + 3]! - lat) * ky - ay;
      const L2 = ex * ex + ey * ey;
      if (L2 < 1) continue;
      const t = Math.max(0, Math.min(1, -(ax * ex + ay * ey) / L2));
      const px = ax + t * ex, py = ay + t * ey, d = Math.hypot(px, py);
      if (d < best) { best = d; bx = px; by = py; const L = Math.sqrt(L2); tx = ex / L; ty = ey / L; }
    }
  }
  if (best > MAX_M) return null;
  // del punto al centro de la calle: el brazo apunta hacia allá; si el punto está casi en el centro, se elige un lado fijo (la derecha
  // del sentido en que se dibujó el recorrido)
  let nx: number, ny: number;
  if (best > 1) { nx = bx / best; ny = by / best; } else { nx = -ty; ny = tx; }
  const out = Math.max(best, HALF_ROAD_M);        // del centro al poste
  const px = bx - nx * out, py = by - ny * out;   // pie del poste
  return { lon: lon + px / kx, lat: lat + py / ky, fe: nx, fn: ny, len: Math.min(ARM_MAX_M, Math.max(3, out - 1)), te: tx, tn: ty, dist: best };
}
