import { describe, expect, it } from "vitest";
import { plannedTime, type SegmentSchedule } from "@transmi/application";

const at = (iso: string) => Date.parse(`${iso}-05:00`) / 1000;
const row = [1, 2, 3, 4, 5, 6, 7, 8], sc: SegmentSchedule = {
  buckets: [[0, 5], [5, 7], [7, 9], [9, 12], [12, 15], [15, 17], [17, 20], [20, 48]], dates: { "20260112": "su" },
  routes: { R: { stops: ["A", "B", "C"], seg: [100, 0], scale: { wk: row, sa: row.map((x) => x * 10), su: row.map((x) => x * 100) } } },
};
const f = plannedTime(sc, { "R|0|x": ["A", "B", "C"] }), one = (iso: string) => f("R|0|x", 0, at(iso));

describe("tiempo programado de un tramo", () => {
  it("usa las franjas del archivo, que no miden todas lo mismo", () => {
    const hours = [4, 5, 6, 7, 8, 9, 11, 12, 14, 15, 16, 17, 19, 20, 23];
    expect(hours.map((h) => one(`2026-01-14T${String(h).padStart(2, "0")}:30:00`)! / 100)).toEqual([1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8]);
  });
  it("la madrugada es del día de servicio anterior", () => {
    expect(one("2026-01-18T01:00:00")).toBe(8000);      // domingo 1 a. m. = la noche del sábado
    expect(one("2026-01-18T04:00:00")).toBe(10000);     // domingo 4 a. m. ya es domingo
  });
  it("un festivo entre semana usa el horario de domingo", () => expect(one("2026-01-12T10:00:00")).toBe(40000));
  it("sin tramo o sin franjas no inventa", () => {
    expect(f("R|0|x", 1, at("2026-01-14T10:00:00"))).toBeNull();
    expect(() => plannedTime({ ...sc, buckets: [] }, {})).toThrow();
  });
});
