import { describe, expect, it } from "vitest";
import { TransitNetwork } from "@transmi/domain";
import { TransitState, busStopTimes } from "../src";

// ruta recta hacia el norte, paradas cada 300 m
const LAT0 = 4.70, LON = -74.08, M = 1 / 111_000;
const at = (m: number) => ({ lat: LAT0 + m * M, lon: LON });
const T = Date.parse("2026-11-17T12:00:00-05:00");
function world() {
  const net = new TransitNetwork();
  net.routes.set("R", { id: "R", shortName: "539", longName: "", system: "zonal" });
  const ids = ["A", "B", "C", "D", "E", "F"];
  ids.forEach((id, i) => net.stops.set(id, { id, code: id, name: id, position: at(i * 300) }));
  net.shapes.set("R", [{ routeId: "R", direction: "0", headsign: "", points: [at(0), at(1500)], stopIds: ids }]);
  const s = new TransitState(); s.setNetwork(net); return s;
}

describe("horas de un bus a sus paradas (ficha de la ruta)", () => {
  it("con el reporte viejo, empieza en la parada a la que va ahora y nunca baja de una parada a la siguiente", () => {
    const s = world();
    // reportó hace 3 min en A: según el cálculo ya pasó por B y quizá C
    s.applyPositions([{ id: "bus", routeId: "R", reportedAt: T / 1000 - 180, position: at(20), lastStopId: "A" }], T);
    const v = s.fleet.get("bus")!, shape = s.network.shapes.get("R")![0]!;
    const { nextIndex, at: times } = busStopTimes(s, v, shape, 0, T);
    expect(nextIndex).toBeGreaterThan(1);                   // B ya no sale como «próxima»
    expect(times.has(1)).toBe(false);
    const list = [...times.entries()].sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    for (let i = 1; i < list.length; i++) expect(list[i]!).toBeGreaterThanOrEqual(list[i - 1]! + 15);
    expect(list[0]!).toBeGreaterThan(T / 1000);
  });
});
