import { describe, expect, it } from "vitest";
import { TransitState, planTrip, searchPlanPlaces, destinationNotices } from "@transmi/application";
import { TransitNetwork } from "@transmi/domain";

/** La estación SENA (vagón «SENA A - 4») y, al lado, un paradero de la calle llamado «Estación Sena» (como en el GTFS real). */
function world() {
  const st = new TransitState(), net = new TransitNetwork();
  net.routes.set("T", { id: "T", shortName: "4", longName: "Ruta", system: "troncal" });
  net.routes.set("Z", { id: "Z", shortName: "T26", longName: "Zonal", system: "zonal" });
  net.stops.set("w", { id: "w", code: "", name: "SENA A - 4", position: { lat: 4.5970, lon: -74.1114 } });
  net.stops.set("w2", { id: "w2", code: "", name: "La Campiña B - 4", position: { lat: 4.70, lon: -74.10 } });
  net.stops.set("w3", { id: "w3", code: "", name: "Campiña C - 4", position: { lat: 4.7002, lon: -74.10 } });
  net.stops.set("p", { id: "p", code: "325A10_TM", name: "Estación Sena", position: { lat: 4.5977, lon: -74.1094 } });
  net.shapes.set("T", [{ routeId: "T", direction: "0", headsign: "x", points: [{ lat: 4.59, lon: -74.11 }, { lat: 4.71, lon: -74.10 }], stopIds: ["w", "w2", "w3"] }]);
  net.shapes.set("Z", [{ routeId: "Z", direction: "0", headsign: "x", points: [{ lat: 4.597, lon: -74.11 }, { lat: 4.598, lon: -74.109 }], stopIds: ["p"] }]);
  net.notices = [{ id: -1, headline: "", description: "", effect: "modified", routeIds: [], stopIds: ["w"], title: "SENA solo hacia el norte", text: "…" }];
  st.setNetwork(net);
  return st;
}
describe("buscar «estación …»", () => {
  it("«estación sena» da primero la estación de TransMilenio, no el paradero que se llama igual", () => {
    for (const q of ["estacion sena", "Estación SENA", "estación de transmilenio sena", "sena"]) {
      const r = searchPlanPlaces(world(), q, 6);
      expect(r[0]!.stopIds).toEqual(["w"]);
    }
  });
  it("con o sin artículo junta los vagones que vienen con nombres distintos", () => {
    expect([...searchPlanPlaces(world(), "estacion la campiña", 6)[0]!.stopIds ?? []].sort()).toEqual(["w2", "w3"]);
  });
  it("«suba» a secas da primero el Portal Suba y no las estaciones «Suba - …»", () => {
    const st = world(), net = st.network;
    net.stops.set("s1", { id: "s1", code: "", name: "Suba - Calle 95 A - 4", position: { lat: 4.69, lon: -74.07 } });
    net.stops.set("ps", { id: "ps", code: "", name: "Portal Suba T1", position: { lat: 4.746, lon: -74.094 } });
    const sh = net.shapes.get("T")![0]!;
    net.shapes.set("T", [{ ...sh, stopIds: [...sh.stopIds, "s1", "ps"] }]);
    st.setNetwork(net);
    expect(searchPlanPlaces(st, "suba", 6)[0]!.name).toBe("Portal Suba");
  });
  it("los avisos de la estación de destino salen arriba de los resultados", () => {
    const st = world(), d = searchPlanPlaces(st, "estacion sena", 1)[0]!;
    expect(destinationNotices(st, d, []).map((x) => x.alert.title)).toEqual(["SENA solo hacia el norte"]);
  });
});

describe("con «TransMilenio», los duales de estación a estación", () => {
  /** Dos estaciones (a, b) unidas solo por un dual que después sigue a un paradero de la calle (c). */
  function net2() {
    const st = new TransitState(), net = new TransitNetwork();
    net.routes.set("D", { id: "D", shortName: "Z63", longName: "Dual", system: "dual" });
    net.stops.set("a", { id: "a", code: "", name: "Calle 13 A - 2", position: { lat: 4.60, lon: -74.10 } });
    net.stops.set("b", { id: "b", code: "", name: "Bomberos A - 2", position: { lat: 4.62, lon: -74.10 } });
    net.stops.set("c", { id: "c", code: "100A00_TM", name: "Br. Algo", position: { lat: 4.64, lon: -74.10 } });
    net.shapes.set("D", [{ routeId: "D", direction: "0", headsign: "x", points: [{ lat: 4.60, lon: -74.10 }, { lat: 4.62, lon: -74.10 }, { lat: 4.64, lon: -74.10 }], stopIds: ["a", "b", "c"] }]);
    st.setNetwork(net);
    return st;
  }
  const at = Date.parse("2026-12-19T10:00:00-05:00");
  it("sirve entre dos estaciones", () => {
    const st = net2(), o = searchPlanPlaces(st, "estacion calle 13", 1)[0]!, d = searchPlanPlaces(st, "estacion bomberos", 1)[0]!;
    const its = planTrip(st, o, d, { nowMs: at, systems: ["troncal", "cable"] });
    expect(its.some((x) => x.legs.some((l) => l.kind === "ride" && l.shortName === "Z63"))).toBe(true);
  });
  it("sin «TransMilenio» ni «Dual» no se usa", () => {
    const st = net2(), o = searchPlanPlaces(st, "estacion calle 13", 1)[0]!, d = searchPlanPlaces(st, "estacion bomberos", 1)[0]!;
    expect(planTrip(st, o, d, { nowMs: at, systems: ["zonal"] }).some((x) => x.legs.some((l) => l.kind === "ride"))).toBe(false);
  });
  it("no te baja en un paradero de la calle", () => {
    const st = net2(), o = searchPlanPlaces(st, "estacion calle 13", 1)[0]!;
    const its = planTrip(st, o, { name: "Br. Algo", position: { lat: 4.64, lon: -74.10 } }, { nowMs: at, systems: ["troncal", "cable"] });
    expect(its.some((x) => x.legs.some((l) => l.kind === "ride" && l.alight.id === "c"))).toBe(false);
  });
});
