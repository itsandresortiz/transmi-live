import { describe, expect, it } from "vitest";
import { learnedTransferOf, TransitNetwork } from "@transmi/domain";
import { observeTransfer, planTrip, transfersOf, TransitState, type RideLeg } from "@transmi/application";

/** Un bus troncal que llega hacia el norte a la parada «x» en 4.70. */
const ride: RideLeg = {
  kind: "ride", routeId: "r", shortName: "B12", longName: "", headsign: "", system: "troncal",
  board: { id: "w", name: "", position: { lat: 4.69, lon: -74.1 } }, alight: { id: "x", name: "", position: { lat: 4.7, lon: -74.1 } }, stops: 3,
  waitSeconds: 0, waitKind: "estimated", departAt: 0, arriveAt: 0, rideSeconds: 0,
  line: [{ lat: 4.69, lon: -74.1 }, { lat: 4.7, lon: -74.1 }], headwaySeconds: 300, between: [], alerts: 0, lowFrequency: false,
};
const next = { id: "y", name: "", position: { lat: 4.7006, lon: -74.1 } };     // ~66 m adelante

describe("aprender de un trasbordo real", () => {
  it("mide la caminata y el lado al que saliste", () => {
    const track = [{ lat: 4.70003, lon: -74.10003, t: 1005 }, { lat: 4.7002, lon: -74.10003, t: 1020 }, { lat: 4.70059, lon: -74.1, t: 1062 }];
    expect(observeTransfer(ride, next, 1000, track)).toEqual({ a: "x", b: "y", w: 62, s: 1 });
  });
  it("si caminaste hacia atrás, izquierda; sin llegar a la parada, solo el lado", () => {
    expect(observeTransfer(ride, next, 1000, [{ lat: 4.6998, lon: -74.1, t: 1015 }])).toEqual({ a: "x", b: "y", s: -1 });
  });
  it("nada creíble, nada que enviar", () => {
    expect(observeTransfer(ride, next, 1000, [])).toBeNull();
    expect(observeTransfer(ride, { ...next, id: "x" }, 1000, [{ lat: 4.7006, lon: -74.1, t: 1050 }])).toBeNull();
  });
});

describe("lo aprendido de todos", () => {
  it("se cree con 5 viajes o más y, en el lado, si 3 de cada 4 coinciden", () => {
    expect(learnedTransferOf({ n: 4, w: 80, r: 4, l: 0 })).toBeNull();
    expect(learnedTransferOf({ n: 6, w: 80.4, r: 6, l: 1 })).toEqual({ seconds: 80, turn: "right" });
    expect(learnedTransferOf({ n: 6, w: 80, r: 3, l: 3 })).toEqual({ seconds: 80 });
    expect(learnedTransferOf({ n: 0, r: 1, l: 7 })).toEqual({ turn: "left" });
  });
  it("cambia el lado que dice la app y el tiempo del trasbordo", () => {
    const st = new TransitState(), net = new TransitNetwork();
    net.routes.set("A", { id: "A", shortName: "B12", longName: "", system: "troncal" });
    net.routes.set("B", { id: "B", shortName: "G43", longName: "", system: "troncal" });
    // estación «Calle 72» con dos vagones a ~66 m, el segundo hacia adelante del bus (lo normal sería «derecha»)
    net.stops.set("o", { id: "o", code: "", name: "Origen A - 1", position: { lat: 4.68, lon: -74.1 } });
    net.stops.set("x", { id: "x", code: "", name: "Calle 72 A - 1", position: { lat: 4.7, lon: -74.1 } });
    net.stops.set("y", { id: "y", code: "", name: "Calle 72 B - 2", position: { lat: 4.7006, lon: -74.1 } });
    net.stops.set("d", { id: "d", code: "", name: "Destino A - 1", position: { lat: 4.7006, lon: -74.08 } });
    net.shapes.set("A", [{ routeId: "A", direction: "0", headsign: "", points: [{ lat: 4.68, lon: -74.1 }, { lat: 4.7, lon: -74.1 }], stopIds: ["o", "x"] }]);
    net.shapes.set("B", [{ routeId: "B", direction: "0", headsign: "", points: [{ lat: 4.7006, lon: -74.1 }, { lat: 4.7006, lon: -74.08 }], stopIds: ["y", "d"] }]);
    const plan = () => {
      st.setNetwork(net);
      const it = planTrip(st, { name: "o", position: { lat: 4.68, lon: -74.1 }, stopIds: ["o"] }, { name: "d", position: { lat: 4.7006, lon: -74.08 }, stopIds: ["d"] }, { nowMs: Date.parse("2026-12-21T15:00:00Z") })[0]!;
      return { tp: transfersOf(st, it)[0]!, walk: it.legs.find((l) => l.kind === "walk")! };
    };
    const before = plan();
    expect(before.tp.turn).toBe("right");
    net.learnedTransfers.set("x>y", { seconds: 150, turn: "left" });
    const net2 = Object.assign(new TransitNetwork(), net);          // red nueva (la de cada día): el índice del planificador se rehace
    Object.defineProperty(net2, "learnedTransfers", { value: net.learnedTransfers });
    st.setNetwork(net2);
    const it = planTrip(st, { name: "o", position: { lat: 4.68, lon: -74.1 }, stopIds: ["o"] }, { name: "d", position: { lat: 4.7006, lon: -74.08 }, stopIds: ["d"] }, { nowMs: Date.parse("2026-12-21T15:00:00Z") })[0]!;
    expect(transfersOf(st, it)[0]!.turn).toBe("left");
    expect(it.legs.find((l) => l.kind === "walk")!.seconds).toBe(170);
    expect(before.walk.seconds).toBeLessThan(170);
  });
});
