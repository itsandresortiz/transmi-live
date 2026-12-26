import { describe, expect, it } from "vitest";
import { busApproach } from "../src";

describe("qué tan cerca se dibuja el bus que viene", () => {
  it("llegando está en la parada y muy lejos se queda al fondo", () => {
    expect(busApproach(10)).toBe(1); expect(busApproach(-30)).toBe(1); expect(busApproach(5000)).toBe(0); expect(busApproach(Infinity)).toBe(0);
  });
  it("siempre avanza a medida que falta menos", () => {
    const at = [900, 600, 300, 120, 60, 20].map((s) => busApproach(s));
    for (let i = 1; i < at.length; i++) expect(at[i]!).toBeGreaterThan(at[i - 1]!);
  });
});
