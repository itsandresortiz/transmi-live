import { describe, expect, it } from "vitest";
import { TransitState, searchStopGroups, siblingStops } from "@transmi/application";
import { TransitNetwork } from "@transmi/domain";

/** El portal (plataformas «Portal Suba T1/T2»), un paradero de la calle llamado igual a 120 m, otro «Portal de Suba» y un punto de regulación. */
function world() {
  const st = new TransitState(), net = new TransitNetwork();
  net.routes.set("T", { id: "T", shortName: "F19", longName: "Ruta", system: "troncal" });
  net.routes.set("Z", { id: "Z", shortName: "T55", longName: "Ruta", system: "zonal" });
  const add = (id: string, name: string, lat: number, lon: number, code = "") => net.stops.set(id, { id, code, name, position: { lat, lon } });
  add("t1", "Portal Suba T1", 4.7480, -74.0942); add("t2", "Portal Suba T2", 4.7476, -74.0942);
  add("p", "Portal Suba", 4.74787, -74.09535, "586A03_TM"); add("d", "Portal de Suba", 4.74568, -74.09491, "547A03_TM");
  add("r", "Portal Suba Regulación Norte", 4.7490, -74.0948);
  net.shapes.set("T", [{ routeId: "T", direction: "0", headsign: "x", points: [{ lat: 4.747, lon: -74.094 }, { lat: 4.749, lon: -74.094 }], stopIds: ["t1", "t2"] }]);
  net.shapes.set("Z", [{ routeId: "Z", direction: "0", headsign: "x", points: [{ lat: 4.745, lon: -74.095 }, { lat: 4.749, lon: -74.095 }], stopIds: ["d", "p", "r"] }]);
  st.setNetwork(net);
  return st;
}
describe("paraderos de la calle junto a un portal", () => {
  it("el paradero con el mismo nombre del portal sale aparte y no se mezcla con sus plataformas", () => {
    const st = world();
    const groups = searchStopGroups(st, "portal suba");
    expect(groups[0]!.stops.map((s) => s.id).sort()).toEqual(["t1", "t2"]);
    expect(groups.some((g) => g.stops.length === 1 && g.stops[0]!.id === "p")).toBe(true);
    expect(siblingStops(st, st.network.stops.get("t1")!).map((s) => s.id)).not.toContain("p");
  });
  it("«portal suba» encuentra «Portal de Suba» y no muestra el punto de regulación", () => {
    const ids = searchStopGroups(world(), "portal suba").flatMap((g) => g.stops.map((s) => s.id));
    expect(ids).toContain("d");
    expect(ids).not.toContain("r");
  });
});
