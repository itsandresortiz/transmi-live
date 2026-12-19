import { describe, expect, it } from "vitest";
import { applyStopPatches, type StopPatch } from "../src/gtfs/patches";
import type { NetworkDto } from "../src/gtfs/parse";

const patch: StopPatch = { why: "prueba", route: "H15", anchor: "B", add: "X", where: "before" };
const dto = (stopIds: string[], stops = ["A", "B", "C", "X"]): NetworkDto => ({
  routes: [{ id: "1", shortName: "H15", longName: "", description: "", routeType: "", agencyId: "", color: "" }, { id: "2", shortName: "H20", longName: "", description: "", routeType: "", agencyId: "", color: "" }],
  stops: stops.map((id) => ({ id, code: "", name: id, lat: 4.6, lon: -74 })), headsigns: {},
  shapes: [{ routeId: "1", direction: "0", headsign: "", pts: [], stopIds }, { routeId: "2", direction: "0", headsign: "", pts: [], stopIds: [...stopIds] }],
});

describe("correcciones al GTFS", () => {
  it("agrega la parada que falta solo en la ruta indicada", () => {
    const d = dto(["A", "B", "C"]);
    applyStopPatches(d, [patch]);
    expect(d.shapes[0]!.stopIds).toEqual(["A", "X", "B", "C"]);
    expect(d.shapes[1]!.stopIds).toEqual(["A", "B", "C"]);      // la H20 no se toca
  });
  it("no hace nada si TransMilenio ya la trae, si falta la referencia o si la parada no existe", () => {
    const a = dto(["A", "X", "B"]); applyStopPatches(a, [patch]); expect(a.shapes[0]!.stopIds).toEqual(["A", "X", "B"]);
    const b = dto(["A", "C"]); applyStopPatches(b, [patch]); expect(b.shapes[0]!.stopIds).toEqual(["A", "C"]);
    const c = dto(["A", "B"], ["A", "B"]); applyStopPatches(c, [patch]); expect(c.shapes[0]!.stopIds).toEqual(["A", "B"]);
  });
  it("dos aplicaciones seguidas dan lo mismo que una", () => {
    const d = dto(["A", "B"]); applyStopPatches(d, [patch]); applyStopPatches(d, [patch]);
    expect(d.shapes[0]!.stopIds).toEqual(["A", "X", "B"]);
  });
});

import { applyTempStopChanges, tempNoticeAlerts, type TempStopChange } from "../src/gtfs/patches";
describe("cierres temporales", () => {
  const ch = (extra: Partial<TempStopChange> = {}): TempStopChange => ({ why: "prueba", route: "H15", stop: "B", replaceWith: "X", from: "2026-11-17", to: "2026-11-23", ...extra });
  const day = (d: string) => Date.parse(`${d}T12:00:00-05:00`);
  it("solo vale entre sus fechas (hora de Bogotá)", () => {
    const a = dto(["A", "B", "C"]); applyTempStopChanges(a, day("2026-11-16"), [ch()]); expect(a.shapes[0]!.stopIds).toEqual(["A", "B", "C"]);
    const b = dto(["A", "B", "C"]); applyTempStopChanges(b, Date.parse("2026-11-23T23:30:00-05:00"), [ch()]); expect(b.shapes[0]!.stopIds).toEqual(["A", "X", "C"]);
    const c = dto(["A", "B", "C"]); applyTempStopChanges(c, Date.parse("2026-11-24T00:10:00-05:00"), [ch()]); expect(c.shapes[0]!.stopIds).toEqual(["A", "B", "C"]);
  });
  it("cambia de estación o se salta la parada, solo en la ruta indicada", () => {
    const a = dto(["A", "B", "C"]); applyTempStopChanges(a, day("2026-11-18"), [ch()]);
    expect(a.shapes[0]!.stopIds).toEqual(["A", "X", "C"]); expect(a.shapes[1]!.stopIds).toEqual(["A", "B", "C"]);
    const b = dto(["A", "B", "C"]); applyTempStopChanges(b, day("2026-11-18"), [ch({ replaceWith: undefined })]); expect(b.shapes[0]!.stopIds).toEqual(["A", "C"]);
    const c = dto(["X", "B", "C"]); applyTempStopChanges(c, day("2026-11-18"), [ch()]); expect(c.shapes[0]!.stopIds).toEqual(["X", "C"]);   // ya paraba en la otra: solo se salta
  });
  it("el aviso del cierre sale solo en sus fechas", () => {
    const n = [{ title: "T", text: "x", routes: ["H15"], stops: ["B"], from: "2026-11-17", to: "2026-11-23" }];
    expect(tempNoticeAlerts(day("2026-11-18"), () => ["1"], n)).toHaveLength(1);
    expect(tempNoticeAlerts(day("2026-11-25"), () => ["1"], n)).toHaveLength(0);
  });
});

import { compactNetwork, expandNetwork } from "../src/gtfs/compact";
describe("red en formato compacto", () => {
  it("ida y vuelta sin perder más de ~1 m y sin tocar el original", () => {
    const d = dto(["A", "B"]);
    d.shapes[0]!.pts = [4.70123, -74.08456, 4.70201, -74.08399, 4.69999, -74.081];
    const c = compactNetwork(d);
    expect(c.v).toBe(2);
    expect(c.shapes[0]!.pts).toEqual([470123, -7408456, 78, 57, -202, 299]);
    expect(d.shapes[0]!.pts[0]).toBe(4.70123);
    const back = expandNetwork(JSON.parse(JSON.stringify(c)));
    back.shapes[0]!.pts.forEach((x, i) => expect(Math.abs(x - d.shapes[0]!.pts[i]!)).toBeLessThan(1e-6));
  });
});

import { applyTempNewStops, type TempNewStop } from "../src/gtfs/patches";
describe("vagones que abren antes de estar en el GTFS", () => {
  const add: TempNewStop = { why: "prueba", stop: { id: "N", code: "N", name: "Nueva A - 4", lat: 4.6, lon: -74.1 }, routes: [{ route: "H15", before: "C" }], skipIfStopName: /^Nueva [A-D] -/, from: "2026-12-19", to: "2027-12-31" };
  const day = (d: string) => Date.parse(`${d}T12:00:00-05:00`);
  it("crea la parada y la pone antes de la indicada, solo en la ruta y desde la fecha", () => {
    const a = dto(["A", "B", "C"]); applyTempNewStops(a, day("2026-12-18"), [add]); expect(a.shapes[0]!.stopIds).toEqual(["A", "B", "C"]);
    const b = dto(["A", "B", "C"]); applyTempNewStops(b, day("2026-12-19"), [add]); applyTempNewStops(b, day("2026-12-19"), [add]);
    expect(b.shapes[0]!.stopIds).toEqual(["A", "B", "N", "C"]); expect(b.shapes[1]!.stopIds).toEqual(["A", "B", "C"]);
    expect(b.stops.filter((s) => s.id === "N")).toHaveLength(1);
  });
  it("no toca el otro sentido", () => {
    const a = dto(["C", "B", "A"]); applyTempNewStops(a, day("2026-12-20"), [add]); expect(a.shapes[0]!.stopIds).toEqual(["C", "B", "A"]);
  });
  it("si el GTFS ya trae el vagón, usa el oficial y solo le agrega las rutas que le falten (SENA llegó solo con la K53)", () => {
    const b = dto(["A", "B", "C"]); b.stops.push({ id: "99", code: "", name: "Nueva B - 2", lat: 0, lon: 0 });
    applyTempNewStops(b, day("2026-12-20"), [add]); applyTempNewStops(b, day("2026-12-20"), [add]);
    expect(b.shapes[0]!.stopIds).toEqual(["A", "B", "99", "C"]); expect(b.stops.some((s) => s.id === "N")).toBe(false);
    const c = dto(["A", "99", "B", "C"]); c.stops.push({ id: "99", code: "", name: "Nueva A - 4", lat: 0, lon: 0 });
    applyTempNewStops(c, day("2026-12-20"), [add]); expect(c.shapes[0]!.stopIds).toEqual(["A", "99", "B", "C"]);   // ya para: no se repite
  });
});

import { buildNetwork } from "../src/gtfs/parse";
describe("avisos que viajan en la red", () => {
  const n = { title: "Del archivo", text: "x", routes: ["H15"], stops: ["B"], from: "2000-01-01", to: "2999-12-31" };
  it("usa los avisos de la red publicada y descarta los mal formados", () => {
    const d = dto(["A", "B", "C"]); d.notices = [n, { title: 3 } as never];
    const net = buildNetwork(d);
    expect(net.notices.map((a) => a.title)).toEqual(["Del archivo"]);
    expect(net.notices[0]!.routeIds).toEqual(["1"]);
  });
  it("una red vacía de avisos no muestra los que trae la app", () => {
    const d = dto(["A", "B", "C"]); d.notices = [];
    expect(buildNetwork(d).notices).toEqual([]);
  });
});
