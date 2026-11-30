import { describe, expect, it } from "vitest";
import { TransitNetwork } from "@transmi/domain";
import { signalArms, signalVolumes } from "../src";

const M = 1 / 111_000;
function net() {
  const n = new TransitNetwork();
  // calle de oriente a occidente en lat 4.65
  n.shapes.set("R", [{ routeId: "R", direction: "0", headsign: "", points: [{ lat: 4.65, lon: -74.08 }, { lat: 4.65, lon: -74.07 }], stopIds: [] }]);
  return n;
}

describe("semáforos en «L»", () => {
  it("el poste queda al borde de la calle y el brazo apunta hacia el centro", () => {
    const [a] = signalArms(net(), [{ lon: -74.075, lat: 4.65 + 3 * M }]);     // 3 m al norte del centro
    expect(a).not.toBeNull();
    expect(a!.fn).toBeLessThan(-0.99);                                         // apunta al sur, hacia la calle
    expect((a!.lat - 4.65) / M).toBeGreaterThan(6);                            // poste a ~6,5 m del centro
    expect(a!.len).toBeGreaterThanOrEqual(3);
    expect(a!.len).toBeLessThanOrEqual(6);
  });
  it("sin calle cerca no hay brazo, y se dibuja el poste recto", () => {
    expect(signalArms(net(), [{ lon: -74.075, lat: 4.66 }])[0]).toBeNull();
    expect(signalVolumes([{ lon: -74.075, lat: 4.66, arm: null }]).features).toHaveLength(2);
  });
  it("con brazo: poste, brazo y una o dos caras, sin color al público", () => {
    const [a] = signalArms(net(), [{ lon: -74.075, lat: 4.65 + 3 * M }]);
    const f = signalVolumes([{ lon: -74.075, lat: 4.65 + 3 * M, arm: a }]).features;
    expect(f.length).toBeGreaterThanOrEqual(3);
    expect(new Set(f.map((x) => x.properties.c))).toEqual(new Set(["#3a3f47", "#1e2127"]));
    expect(Math.max(...f.map((x) => x.properties.h))).toBeLessThan(7);
  });
});

import { TransitState, platformTag } from "../src";
describe("letrero de las plataformas de portal", () => {
  it("dice el número y las rutas que salen de ahí, no la que termina", () => {
    const n = new TransitNetwork();
    n.routes.set("f", { id: "f", shortName: "F19", longName: "", system: "troncal" });
    n.routes.set("c", { id: "c", shortName: "C19", longName: "", system: "troncal" });
    n.stops.set("p", { id: "p", code: "", name: "Portal Suba T4.", position: { lat: 4.7, lon: -74.09 } });
    n.stops.set("x", { id: "x", code: "", name: "Calle 100 A - 1", position: { lat: 4.68, lon: -74.05 } });
    n.shapes.set("f", [{ routeId: "f", direction: "0", headsign: "", points: [], stopIds: ["p", "x"] }]);
    n.shapes.set("c", [{ routeId: "c", direction: "1", headsign: "", points: [], stopIds: ["x", "p"] }]);
    const s = new TransitState(); s.setNetwork(n);
    expect(platformTag(s, "p")).toBe("T4 · F19");
    expect(platformTag(s, "x")).toBeNull();
  });
});
