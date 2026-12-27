import { describe, expect, it } from "vitest";
import { checkDay, dayWindow, encodeTrip, findHoles, hasFresh, mergeShapes, summarizeDay, type RecordedPart, type StopPass, type TripLine } from "@transmi/application";

const DAY = "2027-01-15", W = dayWindow(DAY), IDS = ["A", "B", "C", "D"], hourOf = (t: number) => new Date((t - 5 * 3600) * 1000).getUTCHours();
const trip = (b: string, t: number, stops = [0, 1, 2, 3], delay: number | null = 10): TripLine => encodeTrip({ bus: b, key: "R|0|0", trip: "v", passes: stops.map((i): StopPass => ({ i, in: i ? t + i * 100 : null, out: i === 3 ? null : t + i * 100 + 20, gap: 30, still: 0, delay })) })!;
const part = (from: number, to: number, passes = 0, o: Partial<RecordedPart> = {}): RecordedPart => ({ from, to, passes, batches: 60, failed: 0, ...o });
function check(trips: TripLine[], o: { parts?: RecordedPart[]; removed?: number; spoil?: boolean } = {}) {
  const hours = summarizeDay(trips, hourOf), n = trips.reduce((s, l) => s + l.p.length / 6, 0);
  if (o.spoil) Object.values(hours)[0]!.n++;
  return checkDay({ day: DAY, trips, stopsOf: { "R|0|0": IDS }, parts: o.parts ?? [part(W.start, W.end, n + (o.removed ?? 0))], removed: o.removed ?? 0, hours, hourOf });
}
const T = W.start + 6 * 3600;

describe("control de calidad del historial", () => {
  it("el día va de 3 a. m. a 3 a. m. de Bogotá", () => { expect(new Date(W.start * 1000).toISOString()).toBe("2027-01-15T08:00:00.000Z"); expect(W.end - W.start).toBe(86400); });
  it("un día completo y sin errores es bueno", () => {
    expect(check([trip("1", T), trip("2", T + 600, [1, 2], null)], { removed: 1 })).toMatchObject({ verdict: "bueno", reasons: [], buses: 2, passes: 6, stops: 4, journeys: 2, full: 1, half: 1, busesFull: 50, delay: 66.7, both: 4, noArrival: 1, noDeparture: 1, lost: 0 });
  });
  it("junta los pedazos de un mismo viaje al medir si está completo", () => { expect(check([trip("1", T, [0, 1]), trip("1", T, [2, 3])])).toMatchObject({ journeys: 1, full: 1 }); });
  it("nota pasos perdidos, resúmenes que no cuadran y repetidos", () => {
    expect(check([trip("1", T)], { parts: [part(W.start, W.end, 9)] })).toMatchObject({ verdict: "revisar", lost: 5 });
    expect(check([trip("1", T)], { spoil: true })).toMatchObject({ verdict: "revisar", summaryOff: 1 });
    expect(check([trip("1", T), trip("1", T + 30)])).toMatchObject({ verdict: "revisar", duplicates: 4, overlaps: 1 });
  });
  it("nota horas imposibles y paradas que no existen", () => {
    expect(check([{ b: "1", k: "R|0|0", v: "v", t: T, p: [0, 0, -50, 30, 0, null, 7, 100, 10, 30, 0, null] }]).inconsistent).toBe(2);
    // al revés: llega a la segunda parada antes que a la primera
    expect(check([{ b: "1", k: "R|0|0", v: "v", t: T, p: [0, 0, 20, 30, 0, null, 1, -60, 80, 30, 0, null] }]).inconsistent).toBe(1);
  });
  it("con paradas muy juntas, entrar a la siguiente antes de salir de la anterior no es un error", () => {
    expect(check([{ b: "1", k: "R|0|0", v: "v", t: T, p: [0, null, 0, 30, 0, null, 1, -3, 62, 30, 0, null] }])).toMatchObject({ verdict: "bueno", inconsistent: 0 });
  });
  it("un lote nuevo pero sin buses recientes no cuenta como dato", () => {
    expect(hasFresh([], T)).toBe(false);
    expect(hasFresh([{ reportedAt: T - 900 }], T)).toBe(false);
    expect(hasFresh([{ reportedAt: T - 900 }, { reportedAt: T - 40 }], T)).toBe(true);
  });
  it("nota los huecos: los nuestros y los de la fuente; el relevo que siguió los mismos buses no cuenta", () => {
    const parts = [part(W.start, T), part(T + 70, T + 5000, 0, { resumed: 900 }), part(T + 5070, T + 9000), part(T + 9000, W.end, 0, { silences: [[T + 9500, T + 9700], [T + 10000, T + 11000]] })];
    expect(findHoles(DAY, parts)).toEqual([{ from: T + 5000, to: T + 5070, why: "grabacion" }, { from: T + 10000, to: T + 11000, why: "fuente" }]);
    expect(check([trip("1", T)], { parts: [part(W.start, T, 4), part(T + 7200, W.end)] })).toMatchObject({ verdict: "incompleto", missing: 7200 });
  });
  it("de madrugada, sin buses, un hueco no daña el día", () => { expect(check([trip("1", T)], { parts: [part(W.start, W.busTo + 600, 4)] }).verdict).toBe("bueno"); });
  it("si las paradas de una ruta cambian a mitad del día, cada paso conserva su lista", () => {
    const known: Record<string, readonly string[]> = {};
    mergeShapes(known, { "R|0|0": ["A", "B"] });
    expect(mergeShapes(known, { "R|0|0": ["A", "X", "B"] }).get("R|0|0")).toBe("R|0|0@2");
    expect(mergeShapes(known, { "R|0|0": ["A", "B"] }).get("R|0|0")).toBe("R|0|0");
    expect(mergeShapes(known, { "R|0|0@2": ["A", "X", "B"] }).get("R|0|0@2")).toBe("R|0|0@2");
    expect(Object.keys(known)).toEqual(["R|0|0", "R|0|0@2"]);
  });
});
