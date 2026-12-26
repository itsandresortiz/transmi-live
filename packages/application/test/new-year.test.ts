import { describe, expect, it } from "vitest";
import { FIREWORKS, GREETING, SHOW_S, SPARK_S, fireworksDay, msToNewYear, newYearOf } from "@transmi/application";

const bog = (s: string) => Date.parse(`${s}-05:00`);
describe("fuegos artificiales de Año Nuevo", () => {
  it("del 1 de enero a las 0:00 al 5 de enero a las 23:59, hora de Bogotá", () => {
    expect(newYearOf(bog("2026-12-31T23:59:59"))).toBeNull();
    expect(newYearOf(bog("2027-01-01T00:00:00"))).toBe(2027);
    expect(newYearOf(bog("2027-01-05T23:59:59"))).toBe(2027);
    expect(newYearOf(bog("2027-01-06T00:00:00"))).toBeNull();
    expect(newYearOf(bog("2028-01-02T12:00:00"))).toBe(2028);
  });
  it("el día cambia a la medianoche de Bogotá, no a la de Londres", () => {
    expect(fireworksDay(bog("2027-01-01T23:59:59"))).toBe("2027-01-01");
    expect(fireworksDay(bog("2027-01-02T00:00:00"))).toBe("2027-01-02");
  });
  it("a las 0:00 en punto", () => {
    expect(msToNewYear(bog("2026-12-31T23:59:50"))).toBe(10_000);
    expect(msToNewYear(bog("2027-01-01T00:00:00"))).toBe(bog("2028-01-01T00:00:00") - bog("2027-01-01T00:00:00"));
  });
  it("todo termina antes de apagarse y nada estalla encima del saludo", () => {
    for (const f of FIREWORKS) { expect(f.at + SPARK_S[f.kind]).toBeLessThanOrEqual(SHOW_S + 0.2); if (f.at > GREETING.at) expect(Math.abs(f.y - GREETING.y)).toBeGreaterThan(0.25); }
  });
  it("sin destellos seguidos: nunca más de tres estallidos en un segundo (fotosensibilidad)", () => {
    const at = [...FIREWORKS.map((f) => f.at), GREETING.at];
    for (const a of at) expect(at.filter((b) => b >= a && b < a + 1).length).toBeLessThanOrEqual(3);
  });
});
