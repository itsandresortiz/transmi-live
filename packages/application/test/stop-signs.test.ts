import { describe, expect, it } from "vitest";
import type { TransitNetwork } from "@transmi/domain";
import { badgeSlot, screenFrom, signsThatFit, stopSign, type StopSign } from "../src/stop-signs";

const stop = (id: string, name: string) => [id, { id, name, position: { lat: 4.7, lon: -74.1 } }] as const;
const route = (id: string, system: string) => [id, { id, shortName: id, longName: "", system }] as const;
const network = {
  stops: new Map([stop("p", "Br. El Jardín"), stop("fin", "Un paradero con un nombre larguísimo"), stop("v", "Héroes A - 1"), stop("t", "Calle 100"), stop("solo", "Sin rutas")]),
  routes: new Map([route("601", "zonal"), route("BA900", "alimentador"), route("8", "troncal"), route("C15", "zonal"), route("97", "zonal"), route("K23", "dual")]),
  shapes: new Map(["601", "BA900", "C15", "97", "K23"].map((r) => [r, [{ stopIds: ["p", "v", "fin"], points: [] }]] as const).concat([["8", [{ stopIds: ["t", "v"], points: [] }]] as never])),
} as unknown as TransitNetwork;
const src = { network, labelOf: (s: { name: string }) => (s.name.includes(" A - ") ? { title: "Héroes", wagon: 1 } : { title: s.name }) };

describe("letreros de los paraderos", () => {
  it("nombre y rutas en orden, con «+N» si no caben", () => {
    expect(stopSign(src, "p")).toEqual({ name: "Br. El Jardín", badges: [{ text: "97", system: "zonal" }, { text: "601", system: "zonal" }, { text: "BA900", system: "alimentador" }, { text: "+2", system: "mas" }] });
    expect(stopSign(src, "fin")!.name).toBe("Un paradero con un nomb…");
  });
  it("las estaciones y las paradas sin rutas no llevan letrero", () => { for (const id of ["v", "t", "solo"]) expect(stopSign(src, id)).toBeNull(); });
  it("la fila queda centrada", () => { expect([0, 1, 2].map((i) => badgeSlot(i, 3))).toEqual([-2, 0, 2]); expect([0, 1, 2, 3].map((i) => badgeSlot(i, 4))).toEqual([-3, -1, 1, 3]); });
  it("solo se abren los que caben, primero el más cercano al centro, sin tapar el ícono de otro", () => {
    const sign: StopSign = { name: "Calle 1", badges: [{ text: "1", system: "zonal" }, { text: "2", system: "zonal" }] };
    const at = (id: string, x: number, y: number) => ({ id, x, y, sign });
    expect([...signsThatFit([at("lejos", 60, 0), at("centro", 0, 0), at("otro", 0, 200)], { x: 0, y: 0 })]).toEqual(["centro", "otro"]);
    expect([...signsThatFit([at("arriba", 0, 0), at("debajo", 0, 40)], { x: 0, y: 0 })]).toEqual(["debajo"]);
  });
  it("pasa de coordenadas a pantalla, también girado", () => {
    const c = { lat: 4.65, lon: -74.1 }, north = { lat: 4.651, lon: -74.1 };
    expect(screenFrom(c, 17, 0)(north).y).toBeLessThan(-150);
    const r = screenFrom(c, 17, 90)(north); expect(r.x).toBeLessThan(-150); expect(Math.abs(r.y)).toBeLessThan(0.01);
  });
});

describe("screenFrom con el mapa inclinado", () => {
  it("lo de abajo queda más cerca y se separa más que lo de arriba", () => {
    const at = screenFrom({ lat: 4.7, lon: -74 }, 16, 0, 55, 800), up = at({ lat: 4.702, lon: -74 }), down = at({ lat: 4.698, lon: -74 });
    expect(at({ lat: 4.7, lon: -74 }).y).toBeCloseTo(0, 6);
    expect(down.y).toBeGreaterThan(-up.y * 1.2);
  });
  it("plano, la altura no cambia nada", () => {
    const p = { lat: 4.702, lon: -74.003 }, c = { lat: 4.7, lon: -74 };
    expect(screenFrom(c, 15, 40, 0, 800)(p).x).toBeCloseTo(screenFrom(c, 15, 40)(p).x, 9);
  });
});

it("un letrero no muestra su nombre debajo de la burbuja de una estación", () => {
  const p = { id: "a", x: 0, y: 0, sign: { name: "Alim. 1", badges: [] } };
  expect(signsThatFit([p], { x: 0, y: 0 }).size).toBe(1);
  expect(signsThatFit([p], { x: 0, y: 0 }, [{ l: -50, r: 50, t: 10, b: 40 }]).size).toBe(0);
});
