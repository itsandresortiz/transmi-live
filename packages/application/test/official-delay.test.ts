import { describe, expect, it } from "vitest";
import type { TripUpdate } from "@transmi/domain";
import { DelayLog, checkDelays, decodeDelays, delayAt, delayIssues, diffLearned, joinDelays, readParams, type DelayLine } from "../src/index";

const up = (at: number, delay: number | null, stopId = "A", o: Partial<TripUpdate> = {}): TripUpdate => ({ tripId: "v1", routeId: "R", vehicleId: "7", startTime: "05:00:00", delaySeconds: delay, reportedAt: at, nextStop: { stopId, sequence: 3 }, ...o });
const log = (...xs: [number, number | null, string?][]) => { const l = new DelayLog(); for (const [t, d, s] of xs) l.add([up(t, d, s)], t + 40); return l; };
const spans = (...xs: [number, number | null, string?][]) => decodeDelays(log(...xs).drain()[0]!);

describe("retraso oficial", () => {
  it("guarda cada valor una vez, con cuándo empezó y dejó de informarse, cuándo se recibió y cuántas veces", () => {
    const l = log([100, 5], [130, 5], [130, 5], [120, 99], [160, -20], [190, null, "B"]);
    expect(l.count).toBe(4);
    const line = JSON.parse(JSON.stringify(l.drain()[0])) as DelayLine;
    expect(line).toMatchObject({ b: "7", r: "R", v: "v1", h: "05:00:00", t: 100 });
    expect(decodeDelays(line)).toEqual([
      { at: 100, got: 140, delay: 5, stopId: "A", seq: 3, n: 2, until: 130, gotLast: 170 },
      { at: 160, got: 200, delay: -20, stopId: "A", seq: 3, n: 1, until: 160, gotLast: 200 },
      { at: 190, got: 230, delay: null, stopId: "B", seq: 3, n: 1, until: 190, gotLast: 230 }]);
    expect([l.count, l.drain()]).toEqual([0, []]);
  });
  it("no mezcla dos buses con el mismo viaje ni guarda viajes sin bus", () => {
    const l = new DelayLog();
    l.add([up(100, 1), up(100, 2, "A", { vehicleId: "8" }), up(100, null, "A", { vehicleId: undefined })], 140);
    expect(l.drain().map((x) => x.b)).toEqual(["7", "8"]);
  });
  it("une los pedazos sin perder ni contar dos veces", () => {
    const a = log([100, 5], [130, 5]).drain(), b = log([130, 5], [160, 5], [190, 8]).drain(), j = joinDelays([...b, ...a]);
    expect([j.reports, j.repeated]).toEqual([4, 1]);
    expect(decodeDelays(j.lines[0]!).map((x) => [x.at, x.until, x.delay, x.n])).toEqual([[100, 160, 5, 3], [190, 190, 8, 1]]);
    // el mismo pedazo dos veces no cambia nada
    expect(joinDelays([...a, ...b, ...a, ...b])).toMatchObject({ lines: j.lines, reports: 4 });
  });
  it("el turno siguiente no repite lo que ya vio el anterior", () => {
    const l = log([100, 5]), m = new DelayLog();
    m.load(JSON.parse(JSON.stringify(l.save())));
    m.add([up(100, 5), up(130, 5)], 170);
    expect(m.count).toBe(1);
  });
  it("marca lo que no sirve para aprender, sin tocar el dato", () => {
    expect(delayIssues(spans([100, 11_000]), 0)).toEqual(["horas"]);
    expect(delayIssues(spans([100, 10], [130, 900]), 1)).toEqual(["salto"]);
    expect(delayIssues(spans([100, 10], [130, 40]), 1)).toEqual([]);
    expect(delayIssues(spans([100, null]), 0)).toEqual(["sin_dato"]);
    expect(delayIssues(spans([100, 10], [400, 10], [700, 10]), 0)).toEqual(["fijo"]);
    const l = new DelayLog(); l.add([up(100, 10)], 900);
    expect(delayIssues(decodeDelays(l.drain()[0]!), 0)).toEqual(["viejo"]);
  });
  it("da el retraso que se conocía en cada paso, sin mirar el futuro", () => {
    const s = spans([100, 10], [130, 10], [160, 50]);
    expect(delayAt(s, 99)).toBeNull();
    expect(delayAt(s, 150)).toEqual({ delay: 10, age: 20, issues: [], usable: true });
    expect(delayAt(s, 170)).toMatchObject({ delay: 50, age: 10, usable: true });
    expect(delayAt(s, 5000)).toMatchObject({ delay: 50, usable: false, issues: ["viejo"] });
    const long = spans([100, 10], [900, 10]);
    expect(delayAt(long, 300)!.usable).toBe(true);
    expect(delayAt(long, 800)!.issues).toEqual(["fijo"]);
  });
  it("cuenta del día", () => {
    expect(checkDelays([...log([100, 7], [1500, 7]).drain(), ...log([100, 9000]).drain()])).toMatchObject({ trips: 1, values: 2, single: 100, issues: { horas: 1, fijo: 1 }, age: 40 });
  });
});
describe("versiones de lo aprendido", () => {
  it("dice qué cambió", () => {
    expect(diffLearned({ updated: "x", r: { a: [10, 20, 30], b: 1 } }, { updated: "y", r: { a: [10, 22, 90], c: 1 } })).toEqual({ total: 4, same: 1, changed: 2, added: 1, removed: 1, typical: 200, top: [["r/a/2", 30, 90], ["r/a/1", 20, 22]] });
  });
  it("lee los parámetros del código", () => {
    expect(readParams('const MIN_S = 8, MAX_S = 900;\nexport const N: readonly number[] | null = [15, 20];\nconst USE = true;\nconst S = Number(process.argv[2] ?? 270), E = 10_000;\n  const X = 1;')).toEqual({ MIN_S: "8", MAX_S: "900", N: "[15, 20]", USE: "true", E: "10_000" });
  });
});
