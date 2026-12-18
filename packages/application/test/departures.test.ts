import { describe, expect, it } from "vitest";
import { Departures } from "@transmi/application";

const data = { v: 1, routes: { R1: {
  "0": { stops: ["A", "B", "C"], off: [0, 300, 720], wk: [18000, 600, 600] },     // salidas 05:00, 05:10, 05:20
  "1": { stops: ["C", "B", "A"], off: [0, 420, 720], wk: [25200] },
} } };

describe("horas de paso programadas", () => {
  const d = new Departures(); d.load(data);
  it("da las próximas horas de paso por una parada", () => {
    const r = d.nextAt("B", "wk", 5 * 3600 + 8 * 60, 2);       // 05:08
    const r0 = r.find((x) => x.direction === "0")!;
    expect(r0.times).toEqual([18000 + 300 + 600, 18000 + 300 + 1200]);   // 05:15 y 05:25
  });
  it("no ofrece horas pasadas ni de tipos de día sin servicio", () => {
    expect(d.nextAt("B", "wk", 8 * 3600).filter((x) => x.direction === "0")).toEqual([]);
    expect(d.nextAt("B", "sa", 5 * 3600)).toEqual([]);
  });
  it("la última parada del recorrido no tiene salidas", () => {
    expect(d.nextAt("C", "wk", 5 * 3600).filter((x) => x.direction === "0")).toEqual([]);
  });
  it("calcula la frecuencia alrededor de una hora", () => {
    expect(d.headwayAt("R1", "wk", 5 * 3600 + 600)).toBe(600);
    expect(d.headwayAt("R1", "sa", 5 * 3600)).toBeUndefined();
  });
});

describe("horario de un recorrido parada por parada", () => {
  const d = new Departures(); d.load(data);
  it("encuentra el sentido del horario por sus paradas (sus claves no son las del GTFS) y da la próxima hora en cada una", () => {
    const r = d.passesAlong("R1", ["A", "B", "C"], "wk", 5 * 3600 + 8 * 60)!;      // 05:08
    expect(r.starts).toEqual([18000 + 600, 18000 + 1200]);                         // salen 05:10 y 05:20
    expect(r.at.get("A")).toBe(18000 + 600);
    expect(r.at.get("B")).toBe(18000 + 300 + 600);                                  // 05:15
    expect(r.at.get("C")).toBe(18000 + 720);                                        // el de 05:00 llega a C a las 05:12
  });
  it("el sentido contrario usa su propio horario", () => {
    const r = d.passesAlong("R1", ["C", "B", "A"], "wk", 6 * 3600)!;
    expect(r.starts).toEqual([25200]);
    expect(r.at.get("A")).toBe(25200 + 720);
  });
  it("sin horario ese día o sin recorrido conocido no inventa nada", () => {
    expect(d.passesAlong("R1", ["A", "B", "C"], "sa", 5 * 3600)).toBeNull();
    expect(d.passesAlong("R1", ["X", "Y"], "wk", 5 * 3600)).toBeNull();
    expect(d.passesAlong("R9", ["A", "B"], "wk", 5 * 3600)).toBeNull();
  });
});
