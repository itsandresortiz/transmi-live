import { describe, expect, it } from "vitest";
import { RawLog, decodeRaw } from "@transmi/application";
import type { VehicleReport } from "@transmi/domain";

const rep = (id: string, t: number, lat: number, lon: number, stop: string, tripId = "v1"): VehicleReport => ({ id, routeId: "R", tripId, lastStopId: stop, reportedAt: t, position: { lat, lon }, startTime: "04:55:00", stopSequence: stop.length }) as VehicleReport;
describe("observaciones originales", () => {
  it("se recuperan tal cual: hora exacta, lugar a ~1 m y última parada, sin repetidas ni viejas", () => {
    const log = new RawLog();
    log.add([rep("1", 100, 4.65001, -74.1, "A"), rep("2", 101, 4.7, -74.05, "")]);
    log.add([rep("1", 100, 4.65001, -74.1, "A")]);
    log.add([rep("1", 131, 4.65052, -74.10033, "B")]);
    log.add([rep("1", 90, 4.6, -74.2, "Z")]);
    log.add([rep("1", 161, 4.6504, -74.1002, "B")]);
    const pts = (JSON.parse(JSON.stringify(log.drain())) as ReturnType<RawLog["drain"]>).flatMap(decodeRaw);
    expect(pts.filter((p) => p.bus === "1").map((p) => [p.at, p.lat, p.lon, p.lastStopId])).toEqual([[100, 4.65001, -74.1, "A"], [131, 4.65052, -74.10033, "B"], [161, 4.6504, -74.1002, "B"]]);
    expect(pts).toHaveLength(4);
    expect(pts[0]).toMatchObject({ tripId: "v1", startTime: "04:55:00", stopSequence: 1 });
    expect(log.drain()).toEqual([]);
  });
  it("al cambiar de viaje empieza otra línea", () => {
    const log = new RawLog();
    log.add([rep("1", 100, 4.6, -74.1, "A")]); log.add([rep("1", 130, 4.61, -74.1, "A", "v2")]);
    expect(log.drain().map((l) => l.v)).toEqual(["v1", "v2"]);
  });
});
