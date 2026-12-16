import { describe, expect, it } from "vitest";
import { WalkNet } from "@transmi/application";
import { buildWalkCells, simplify, walkable, type OsmWay } from "../tools/calles-peatonales";

describe("calles para caminar (OpenStreetMap)", () => {
  it("deja fuera autopistas, carriles de TransMilenio y vías privadas", () => {
    expect(walkable({ highway: "footway" })).toBe(true);
    expect(walkable({ highway: "trunk" })).toBe(true);
    expect(walkable({ highway: "motorway" })).toBe(false);
    expect(walkable({ highway: "busway" })).toBe(false);
    expect(walkable({ highway: "service", access: "private" })).toBe(false);
    expect(walkable({ highway: "service", access: "private", foot: "yes" })).toBe(true);
    expect(walkable({ highway: "pedestrian", area: "yes" })).toBe(false);
  });
  it("simplifica sin perder las esquinas", () => {
    expect(simplify([[0, 0], [50, 0.5], [100, 0], [100, 100]])).toEqual([[0, 0], [100, 0], [100, 100]]);
  });
  it("corta las vías en los cruces y se pueden recorrer", () => {
    const nodes = new Map([[1, { lat: 4.65, lon: -74.1 }], [2, { lat: 4.65, lon: -74.099 }], [3, { lat: 4.65, lon: -74.098 }], [4, { lat: 4.651, lon: -74.099 }]]);
    const ways: OsmWay[] = [
      { type: "way", id: 1, nodes: [1, 2, 3], tags: { highway: "residential" } },
      { type: "way", id: 2, nodes: [2, 4], tags: { highway: "footway" } },
      { type: "way", id: 3, nodes: [1, 4], tags: { highway: "motorway" } },
    ];
    const { cells, edges } = buildWalkCells(ways, nodes);
    expect(edges).toBe(3);
    const net = new WalkNet();
    for (const [k, list] of cells) net.addCell({ v: 1, k, e: list.map((l) => { const o = [l[0]![0], l[0]![1]]; for (let i = 1; i < l.length; i++) o.push(l[i]![0] - l[i - 1]![0], l[i]![1] - l[i - 1]![1]); return o; }) });
    // de 1 a 4 no se va por la autopista: por la calle hasta 2 y luego el andén (~111 + ~111 m)
    const r = net.route({ lat: 4.65, lon: -74.1 }, { lat: 4.651, lon: -74.099 })!;
    expect(r.meters).toBeGreaterThan(215);
    expect(r.meters).toBeLessThan(230);
  });
});
