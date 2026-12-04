import { describe, expect, it } from "vitest";
import { busVolumes } from "../src";

describe("buses de dos colores en 3D (duales: frente gris, resto rojo)", () => {
  const bus = { id: "1", lon: -74.08, lat: 4.65, heading: 0, color: "#e11d2e" };
  it("con segundo color, el frente lleva el gris y el resto el rojo", () => {
    const cs = busVolumes([{ ...bus, roof: "#c3c7cd" }]).features.map((f) => f.properties.c);
    expect(cs).toContain("#c3c7cd");
    expect(cs).toContain("#e11d2e");
  });
  it("sin segundo color no hay gris", () => {
    expect(busVolumes([bus]).features.map((f) => f.properties.c)).not.toContain("#c3c7cd");
  });
});
