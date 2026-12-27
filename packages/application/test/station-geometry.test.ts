import { describe, expect, it } from "vitest";
import { RoadPath, toWorld, type GeoPoint } from "@transmi/domain";
import { TransitState } from "../src/transit-state";
import { trunkStations } from "../src/index";
import { buildStationGeometry } from "../src/station-geometry";

const stationGeometry = (t: TransitState) => buildStationGeometry(t, trunkStations(t));

const LAT0 = 4.76, LON0 = -74.04;
/** Punto a `e` m al oriente y `n` m al norte de la estación. */
const at = (e: number, n: number): GeoPoint => ({ lat: LAT0 + n / 110_574, lon: LON0 + e / (111_320 * Math.cos((LAT0 * Math.PI) / 180)) });
const metres = ([lon, lat]: number[]) => ({ e: (lon! - LON0) * 111_320 * Math.cos((LAT0 * Math.PI) / 180), n: (lat! - LAT0) * 110_574 });

/** Estación «X» con sus vagones y las rutas que pasan por cada uno. */
function state(title: string, stops: Record<string, { name: string; at: GeoPoint }>, shapes: Record<string, { points: GeoPoint[]; stopIds: string[] }>) {
  const t = new TransitState();
  t.setNetwork({
    stops: new Map(Object.entries(stops).map(([id, s]) => [id, { id, name: `${title} ${s.name}`, position: s.at }])),
    routes: new Map(Object.keys(shapes).map((id) => [id, { id, shortName: id, longName: "", color: "", system: "troncal" }])),
    shapes: new Map(Object.entries(shapes).map(([id, s]) => [id, [s]])),
    departures: new Map(), notices: [],
  } as never);
  return t;
}
const box = (ring: number[][]) => { const p = ring.map(metres); return { e0: Math.min(...p.map((q) => q.e)), e1: Math.max(...p.map((q) => q.e)), n0: Math.min(...p.map((q) => q.n)), n1: Math.max(...p.map((q) => q.n)) }; };

/** Dos andenes sobre una vía norte–sur, con los carriles de bus a `gap` m uno del otro. */
const twoSides = (gap: number, repeatEnd = false) => state("Terminal", {
  a: { name: "A - 2", at: at(gap / 2, -40) }, b: { name: "A - 4", at: at(-gap / 2, -20) },
  c: { name: "B - 2", at: at(gap / 2, 40) }, d: { name: "B - 4", at: at(-gap / 2, 60) },
}, {
  N: { points: [at(gap / 2, -900), at(gap / 2, 40), ...(repeatEnd ? [at(gap / 2, 40)] : [at(gap / 2, 900)])], stopIds: ["a", "c"] },
  S: { points: [at(-gap / 2, 900), at(-gap / 2, -20), ...(repeatEnd ? [at(-gap / 2, -20)] : [at(-gap / 2, -900)])], stopIds: ["d", "b"] },
});

describe("dibujo de las estaciones", () => {
  it("rumbo de un trazado que termina con el punto repetido", () => {
    const p = new RoadPath([at(0, 0), at(0, 100), at(0, 100)]), t = p.tangentAt(p.length);
    expect(Math.abs(t.ux)).toBeLessThan(0.01); expect(t.uy).toBeCloseTo(-1, 3);
    expect(p.project(toWorld(at(0, 100)), 0, 0, 10)?.dist).toBeLessThan(0.1);
  });
  it("carriles muy separados: un andén derecho en cada costado y un solo nombre", () => {
    for (const repeat of [false, true]) {
      const g = stationGeometry(twoSides(42, repeat));
      const b = g.bases.features.map((f) => box(f.geometry.coordinates[0]!)).sort((x, y) => x.e0 - y.e0);
      expect(b).toHaveLength(2);
      for (const x of b) expect(x.e1 - x.e0).toBeLessThan(16);      // derechos: si quedaran de medio lado serían mucho más anchos
      expect(b[0]!.e1).toBeLessThan(-8); expect(b[1]!.e0).toBeGreaterThan(8);
      expect(g.plazas.features).toHaveLength(0);
      expect(g.chips.features).toHaveLength(1);
      expect(g.chips.features[0]!.properties!.terminal).toBe(true);
    }
  });
  it("carriles separados sin llegar a tanto: sigue siendo una plaza con una sola base", () => {
    const g = stationGeometry(twoSides(30));
    expect(g.bases.features).toHaveLength(1);
    expect(g.plazas.features).toHaveLength(1);
  });
  it("un quiebre del trazado justo en la parada no tuerce la estación", () => {
    // el recorrido va al norte y, al llegar al vagón A, se corre 6 m de lado en un tramito de 6 m (Cra. 47)
    const g = stationGeometry(state("Quiebre", { a: { name: "A - 2", at: at(3, 0) }, b: { name: "B - 2", at: at(0, 90) }, c: { name: "C - 2", at: at(0, 160) } }, {
      N: { points: [at(6, -900), at(6, 0), at(0, 1), at(0, 900)], stopIds: ["a", "b", "c"] },
    }));
    const x = box(g.bases.features[0]!.geometry.coordinates[0]!);
    expect(x.e1 - x.e0).toBeLessThan(22);
  });
});
