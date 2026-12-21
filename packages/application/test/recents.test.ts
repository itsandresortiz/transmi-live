import { describe, expect, it } from "vitest";
import { pushRecent, rememberable, samePlace, sameSearch, type RecentSearch } from "../src/recents";

const andino = { name: "Centro Comercial Andino", position: { lat: 4.6668, lon: -74.0527 } };
const p = (name: string, lat: number, lon = -74.05) => ({ name, position: { lat, lon } });

describe("recientes", () => {
  it("lo último va de primero, sin repetir, y con un tope", () => {
    let l = [p("A", 4.6), p("B", 4.61), p("C", 4.62)];
    l = pushRecent(l, p("B", 4.61), samePlace, 3);
    expect(l.map((x) => x.name)).toEqual(["B", "A", "C"]);
    l = pushRecent(l, p("D", 4.63), samePlace, 3);
    expect(l.map((x) => x.name)).toEqual(["D", "B", "A"]);
  });
  it("el mismo lugar buscado dos veces (punto un poco distinto) cuenta una sola vez; dos lugares distintos no", () => {
    expect(samePlace(andino, { ...andino, position: { lat: 4.6670, lon: -74.0526 } })).toBe(true);
    expect(samePlace(andino, { name: "Otro", position: { lat: 4.6670, lon: -74.0526 } })).toBe(false);
    expect(samePlace(andino, { ...andino, name: "Andino" , position: andino.position })).toBe(true);
  });
  it("rutas y paradas se comparan por su código; un lugar no es igual a una ruta", () => {
    const a: RecentSearch = { k: "route", id: "R1" }, b: RecentSearch = { k: "stop", id: "R1" }, c: RecentSearch = { k: "place", place: andino };
    expect(sameSearch(a, { k: "route", id: "R1" })).toBe(true);
    expect(sameSearch(a, b)).toBe(false);
    expect(sameSearch(a, c)).toBe(false);
    expect(sameSearch(c, { k: "place", place: andino })).toBe(true);
  });
  it("no guarda «Mi ubicación» ni datos dañados", () => {
    expect(rememberable(andino)).toBe(true);
    expect(rememberable({ name: "Mi ubicación", position: { lat: 4.6, lon: -74 } })).toBe(false);
    expect(rememberable({ name: "X", position: { lat: Number.NaN, lon: -74 } })).toBe(false);
    expect(rememberable(null)).toBe(false);
  });
});
