import { describe, expect, it } from "vitest";
import { ServiceEnds } from "@transmi/application";

// Av. 68 (19-dic-2026): TransMilenio publicó la C19 nueva solo para los sábados y dejó la vieja de lunes a viernes
describe("recorridos que salen solo unos días", () => {
  const e = new ServiceEnds();
  e.load({ v: 1, routes: { NUEVA: { sa: { first: ["a", 18000], last: ["b", 79200] } }, VIEJA: { wk: { first: ["c", 16200], last: ["d", 79200] } } }, dates: {} } as never);
  const sab = Date.parse("2026-12-19T10:00:00-05:00"), lun = Date.parse("2026-12-21T10:00:00-05:00");
  it("dice si la ruta sale hoy según su horario", () => {
    expect(e.runsToday("NUEVA", sab)).toBe(true); expect(e.runsToday("VIEJA", sab)).toBe(false);
    expect(e.runsToday("NUEVA", lun)).toBe(false); expect(e.runsToday("VIEJA", lun)).toBe(true);
  });
  it("sin horario de esa ruta no lo sabe", () => expect(e.runsToday("OTRA", sab)).toBeUndefined());
});
