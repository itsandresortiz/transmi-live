import { describe, expect, it } from "vitest";
import { parseStopName, stopDoorOf } from "../src/transit/stop";

describe("vagón en un nombre sin guion", () => {
  it("Puentelargo se lee como las demás estaciones", () => {
    expect(parseStopName("Puentelargo B 2 ó 5")).toEqual({ title: "Puentelargo", wagon: 2 });
    expect(parseStopName("Puentelargo B 4 ó 6 II")).toEqual({ title: "Puentelargo", wagon: 2 });
    expect(stopDoorOf("Puentelargo B 4 ó 6 II")).toBe("Puerta 4 o 6");
    expect(stopDoorOf("Héroes A - 1 ó 5")).toBe("Puerta 1 o 5");
  });
  it("no confunde nombres normales", () => {
    for (const n of ["Calle 40 B 12", "AV. 1 de mayo", "Suba Compartir A 2"]) expect(parseStopName(n).wagon, n).toBeUndefined();
  });
});
