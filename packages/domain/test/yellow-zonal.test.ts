import { describe, expect, it } from "vitest";
import { busLook, isYellowZonal, routeCodes } from "../src";

const route = (shortName: string, longName: string, system: "zonal" | "troncal" = "zonal") => ({ id: shortName, shortName, longName, system });

describe("zonales amarillos (rutas C)", () => {
  it("las rutas con una mitad C de 3 cifras van en amarillo", () => {
    for (const r of [route("CB144", "B144 Clínica El Bosque || C144 Bilbao"), route("CB138", "B138 Cedritos || C138 Bilbao"), route("C154", "Suba Nogales")])
      expect(isYellowZonal(r.system, routeCodes(r))).toBe(true);
  });
  it("las demás no: otras zonas, troncales C y códigos cortos", () => {
    expect(isYellowZonal("zonal", routeCodes(route("HK635", "K635 Kennedy || H635 Bosa")))).toBe(false);
    expect(isYellowZonal("troncal", routeCodes(route("C25", "", "troncal")))).toBe(false);
    expect(isYellowZonal("zonal", routeCodes(route("C15", "Chapinero || Bosa San Diego")))).toBe(false);
  });
  it("el aspecto del bus", () => {
    expect(busLook({ system: "zonal", yellow: true })).toBe("amarillo");
    expect(busLook({ system: "zonal" })).toBe("zonal");
  });
});
