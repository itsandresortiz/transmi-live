import { describe, expect, it } from "vitest";
import { applyStopPositions, type StopPosition } from "../src/gtfs/patches";
import type { NetworkDto } from "../src/gtfs/parse";

// portal en «U»: llegan por el oriente (lon -74.000) hacia el norte, dan la vuelta y salen por el occidente (lon -74.001) hacia el sur
const fix: StopPosition = { why: "prueba", stop: "P", lat: 4.0005, lon: -74.00097, from: { lat: 4.001, lon: -74.0 } };
function dto(): NetworkDto {
  return {
    routes: [], headsigns: {},
    stops: [{ id: "P", code: "", name: "Portal T1", lat: 4.001, lon: -74.0 }, { id: "A", code: "", name: "A", lat: 3.99, lon: -74.0 }, { id: "B", code: "", name: "B", lat: 3.99, lon: -74.001 }],
    shapes: [
      { routeId: "llega", direction: "0", headsign: "", stopIds: ["A", "P"], pts: [3.99, -74.0, 4.001, -74.0] },
      { routeId: "sale", direction: "0", headsign: "", stopIds: ["P", "B"], pts: [4.001, -74.0, 4.0015, -74.0005, 4.001, -74.001, 3.99, -74.001] },
    ],
  };
}

describe("plataformas de portal corridas de sitio", () => {
  it("mueve la plataforma, la salida empieza frente a ella y la llegada sigue la vuelta hasta ahí", () => {
    const d = dto();
    applyStopPositions(d, [fix]);
    const p = d.stops.find((s) => s.id === "P")!;
    expect([p.lat, p.lon]).toEqual([fix.lat, fix.lon]);
    const sale = d.shapes[1]!.pts, llega = d.shapes[0]!.pts;
    expect(sale[0]).toBeCloseTo(4.0005, 4); expect(sale[1]).toBeCloseTo(-74.001, 4);
    expect(llega.at(-2)).toBeCloseTo(4.0005, 4); expect(llega.at(-1)).toBeCloseTo(-74.001, 4);
    expect(llega.length).toBeGreaterThan(4);
  });
  it("no hace nada dos veces ni si el GTFS ya la corrigió", () => {
    const d = dto();
    applyStopPositions(d, [fix]); const once = JSON.stringify(d);
    applyStopPositions(d, [fix]);
    expect(JSON.stringify(d)).toBe(once);
    const e = dto(); e.stops[0]!.lat = 4.0006; e.stops[0]!.lon = -74.0011;      // TransMilenio ya la puso en otro sitio
    applyStopPositions(e, [fix]);
    expect(e.stops[0]!.lat).toBe(4.0006);
  });
});

describe("paraderos al andén", () => {
  it("mueve solo si la parada sigue donde la tenía el GTFS", async () => {
    const { applyCurbFixes } = await import("../src/gtfs/patches");
    const d = { stops: [{ id: "a", code: "", name: "A", lat: 4.7, lon: -74.1 }, { id: "b", code: "", name: "B", lat: 4.71, lon: -74.1 }] } as never as Parameters<typeof applyCurbFixes>[0];
    const n = applyCurbFixes(d, [["a", 4.70005, -74.10005, 4.7, -74.1], ["b", 4.7101, -74.1, 4.7105, -74.1]]);
    expect(n).toBe(1);
    expect(d.stops[0]).toMatchObject({ lat: 4.70005, lon: -74.10005 });
    expect(d.stops[1]).toMatchObject({ lat: 4.71, lon: -74.1 });
  });
});
