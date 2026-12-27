import { describe, expect, it } from "vitest";
import { stopDoorOf } from "../src";

describe("stopDoorOf", () => {
  it("saca la puerta del nombre oficial de la parada", () => {
    expect(["Héroes A - 1 ó 5", "Héroes B - 2", "Calle 72 C - 2.", "Av. Jiménez A - 4 ó 6-T", "Toberín A - 4 ó 6-nw"].map(stopDoorOf))
      .toEqual(["Puerta 1 o 5", "Puerta 2", "Puerta 2", "Puerta 4 o 6", "Puerta 4 o 6"]);
  });
  it("no inventa puertas en portales ni paraderos", () => {
    expect(["Portal Suba T7", "Portal Norte T5B.", "Carrera 95 A Calle 76 Sur", "KR 7 - CL 72"].map(stopDoorOf)).toEqual(["", "", "", ""]);
  });
});
