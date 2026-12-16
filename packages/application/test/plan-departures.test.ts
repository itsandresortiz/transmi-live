import { describe, expect, it } from "vitest";
import { TransitNetwork, type Stop } from "@transmi/domain";
import { TransitState, nextDepartures, planTrip, type RideLeg } from "@transmi/application";

/** Una troncal de 9 paradas con horario programado: sale de A0 a las 12:10, 12:20 y 12:30 (hora de Bogotá, día hábil). */
const lat = 4.65, lon0 = -74.1;
function world() {
  const net = new TransitNetwork();
  const ids = Array.from({ length: 9 }, (_, i) => `A${i}`);
  ids.forEach((id, i) => net.stops.set(id, { id, code: id, name: `Estacion ${id}`, position: { lat, lon: lon0 + i * 0.004 } } as Stop));
  net.routes.set("1", { id: "1", shortName: "X1", longName: "X1", system: "troncal" });
  net.shapes.set("1", [{ routeId: "1", direction: "0", headsign: "", points: ids.map((i) => net.stops.get(i)!.position), stopIds: ids }]);
  const s = new TransitState();
  s.setNetwork(net);
  s.setDepartures({ v: 2, routes: { "1": { "A0": { stops: ids, off: ids.map((_, i) => i * 120), wk: [12 * 3600 + 600, 600, 600] } } } });
  return s;
}
const now = Date.parse("2026-03-04T17:00:00Z");      // miércoles 12:00 m. en Bogotá
const at = (i: number, dLat = 0) => ({ name: "p", position: { lat: lat + dLat, lon: lon0 + i * 0.004 } });

describe("próximos buses de «Cómo llegar»", () => {
  it("sin buses en vivo, el primer bus sale a la hora del horario (no a «media frecuencia») y dice hacia dónde va", () => {
    const s = world();
    const r = planTrip(s, at(0, 0.0002), at(6, 0.0002), { nowMs: now });
    const ride = r[0]!.legs.find((l): l is RideLeg => l.kind === "ride")!;
    expect(ride.waitKind).toBe("schedule");
    expect(ride.departAt).toBe(now / 1000 + 600);
    expect(ride.headsign).toBe("Estacion A8");                 // sin destino publicado: el nombre de la última parada
    expect(r[0]!.arriveAt).toBeGreaterThan(now / 1000 + 600);
  });
  it("lista el próximo y los dos siguientes según el horario", () => {
    const s = world();
    const ride = planTrip(s, at(0, 0.0002), at(6, 0.0002), { nowMs: now })[0]!.legs.find((l): l is RideLeg => l.kind === "ride")!;
    const d = nextDepartures(s, ride, now, 3);
    expect(d.map((x) => x.kind)).toEqual(["schedule", "schedule", "schedule"]);
    expect(d.map((x) => Math.round((x.at - now / 1000) / 60))).toEqual([10, 20, 30]);
  });
  it("subiendo más adelante suma lo que tarda el bus en llegar a esa parada", () => {
    const s = world();
    const ride = planTrip(s, at(2, 0.0002), at(7, 0.0002), { nowMs: now })[0]!.legs.find((l): l is RideLeg => l.kind === "ride")!;
    expect(ride.board.id).toBe("A2");
    expect(nextDepartures(s, ride, now, 1)[0]!.at).toBe(now / 1000 + 600 + 240);
  });
  it("sin horario, cuenta con la frecuencia (aprox.)", () => {
    const s = world();
    s.setDepartures({ v: 2, routes: {} });
    const ride = planTrip(s, at(0, 0.0002), at(6, 0.0002), { nowMs: now })[0]!.legs.find((l): l is RideLeg => l.kind === "ride")!;
    expect(ride.waitKind).toBe("estimated");
    const d = nextDepartures(s, ride, now, 3);
    expect(d[0]!.at).toBe(ride.departAt);
    expect(d.every((x) => x.kind === "estimated")).toBe(true);
  });
});
