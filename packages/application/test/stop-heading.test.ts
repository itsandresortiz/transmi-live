import { describe, expect, it } from "vitest";
import type { Route, TransitNetwork } from "@transmi/domain";
import { boardPlace, stopHeading } from "../src/stop-heading";
import { boardNext } from "../src/station-board";
import { shapeToward } from "../src/route-directions";
import { TransitState } from "../src/transit-state";

const at = (n: number, e: number) => ({ lat: 4.7 + n / 110_540, lon: -74.1 + e / 110_950 });
const stop = (id: string, code: string, p = at(0, 0), name = "Br. Prueba") => ({ id, code, name, position: p });
const st = new TransitState();
const north = [at(-300, 0), at(300, 0)], south = [...north].reverse(), west = [at(5, 300), at(5, -300)], diag = [at(-300, -300), at(300, 300)];
const line = (id: string, points: typeof north, stopIds: string[]) => [id, [{ routeId: id, direction: "0", headsign: "", points, stopIds }]] as const;
st.setNetwork({
  routes: new Map(["1", "2", "3", "4"].map((id) => [id, { id, shortName: id, longName: "", system: id === "3" ? "troncal" : "zonal" } as unknown as Route])),
  stops: new Map([stop("n", "016A09_TM", at(0, 8)), stop("s", "016B09_TM", at(0, -8)), stop("dos", "1"), stop("d", "2"), stop("lejos", "3", at(0, 900)), stop("w", "x", at(0, 0), "Héroes A - 1")].map((s) => [s.id, s])),
  notices: [],
  shapes: new Map([line("1", north, ["n", "dos", "lejos"]), line("2", south, ["s", "dos"]), line("3", west, ["w"]), line("4", diag, ["d"])]),
} as unknown as TransitNetwork);

describe("hacia dónde va un paradero", () => {
  it("sale del recorrido al pasar por él", () => { expect([stopHeading(st, "n"), stopHeading(st, "s"), stopHeading(st, "w"), stopHeading(st, "d")]).toEqual(["norte", "sur", "occidente", "nororiente"]); });
  it("no inventa: rutas en sentidos distintos o recorrido lejos", () => { expect(["dos", "lejos", "no"].map((x) => stopHeading(st, x))).toEqual([null, null, null]); });
  it("en el tablero: el paradero con su sentido y su código completo; el vagón con su número", () => {
    const p = (id: string, door?: string) => boardPlace(st, st.stopById(id)!, door);
    expect(p("s")).toEqual({ title: "Hacia el sur", note: "016B09 · 1 ruta" });
    expect(p("dos")).toEqual({ title: "Paradero 1", note: "2 rutas" });
    expect(p("w", "Puerta 1")).toEqual({ sign: "1", title: "Vagón 1", note: "Puerta 1" });
  });
  it("cerrado, solo las que llegan primero; sin buses, las primeras de la lista", () => {
    const rs = ["A", "B", "C"].map((x) => ({ id: x, shortName: x }) as unknown as Route), bus = (etaAt: number) => ({ etaAt }) as never;
    expect(boardNext(rs, new Map([["C", bus(60)], ["B", bus(300)]]), 3).map((r) => r.id)).toEqual(["C", "B", "A"]);
    expect(boardNext(rs, undefined, 2).map((r) => r.id)).toEqual(["A", "B"]);
  });
});

describe("destino de un recorrido", () => {
  const to = (headsign: string) => shapeToward(st, { routeId: "1", direction: "0", headsign, points: [], stopIds: [] } as never);
  it("sin mayúsculas sostenidas, pero respeta las siglas", () => { expect(["PORTAL 20 DE JULIO", "SENA", "CAN", "Portal Suba"].map(to)).toEqual(["Portal 20 de Julio", "SENA", "CAN", "Portal Suba"]); });
});
