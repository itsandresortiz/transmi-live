import { describe, expect, it } from "vitest";
import { PassRecorder, TransitState, decodeTrip, encodeTrip, joinTrips, summarizeDay, type ObservedTrip, type StopPass, type TripLine } from "@transmi/application";
import { TransitNetwork } from "@transmi/domain";

/** Ruta recta hacia el sur con cuatro paradas, una cada kilómetro. */
const T0 = 1_798_300_000, latAt = (m: number) => 4.66 - m / 111_195;
function world() {
  const n = new TransitNetwork();
  n.routes.set("H", { id: "H", shortName: "H15", longName: "x", system: "troncal" });
  for (let i = 0; i < 4; i++) n.stops.set(`P${i}`, { id: `P${i}`, code: `P${i}`, name: `P${i}`, position: { lat: latAt(500 + i * 1000), lon: -74.06 } });
  n.shapes.set("H", [{ routeId: "H", direction: "0", headsign: "Sur", points: [{ lat: latAt(0), lon: -74.06 }, { lat: latAt(4000), lon: -74.06 }], stopIds: ["P0", "P1", "P2", "P3"] }]);
  const s = new TransitState(); s.setNetwork(n);
  const rec = new PassRecorder(s);
  const at = (t: number, m: number, o: { id?: string; lon?: number; delay?: number | null } = {}) => {
    const i = Math.max(0, Math.min(3, Math.floor((m - 500) / 1000)));
    s.applyPositions([{ id: o.id ?? "b1", routeId: "H", tripId: "v.1.H", lastStopId: `P${i}`, reportedAt: T0 + t, position: { lat: latAt(m), lon: o.lon ?? -74.06 } }], (T0 + t) * 1000);
    rec.observe(() => o.delay ?? null);
  };
  return { rec, at, passes: () => rec.drain(T0).trips.flatMap((x) => x.passes) };
}
const near = (a: number | null, b: number, tol = 2) => { expect(a).not.toBeNull(); expect(Math.abs(a! - (T0 + b))).toBeLessThanOrEqual(tol); };

describe("pasos por parada con el GPS", () => {
  it("a velocidad pareja, la hora de paso sale entre los dos reportes, con su margen de error", () => {
    const w = world();
    for (let t = 0; t <= 200; t += 40) w.at(t, 1000 + t * 10, { delay: 25 });      // 10 m/s: pasa por P1 (1.500 m) a los 50 s y por P2 a los 150
    const p = w.passes();
    expect(p.map((x) => x.i)).toEqual([1, 2]);
    near(p[0]!.in, 47); near(p[0]!.out, 53); near(p[1]!.in, 147);
    expect(p[0]).toMatchObject({ gap: 40, still: 0, delay: 25 });
  });
  it("detenido en la parada: cuenta la espera que se vio y la salida real", () => {
    const w = world();
    w.at(0, 1100); w.at(40, 1500); w.at(70, 1500); w.at(100, 1501); w.at(130, 1801);
    const [p] = w.passes();
    expect(p!.still).toBe(60);
    near(p!.in, 37); near(p!.out, 103);
  });
  it("detenido fuera de la parada (semáforo, trancón) no es espera en la parada", () => {
    const w = world();
    w.at(0, 1100); w.at(40, 1300); w.at(80, 1300); w.at(120, 1700);
    expect(w.passes()[0]).toMatchObject({ i: 1, still: 0 });
  });
  it("un mismo reporte repetido no cuenta dos veces y un paso no se repite si el GPS tiembla", () => {
    const w = world();
    w.at(0, 1100); w.at(40, 1500); w.at(40, 1500); w.at(70, 1560); w.at(100, 1490); w.at(130, 1600);
    expect(w.passes().map((x) => x.i)).toEqual([1]);
  });
  it("si deja de reportar más de 5 min no se inventan los pasos de en medio", () => {
    const w = world();
    w.at(0, 1000); w.at(40, 1200); w.at(400, 2700); w.at(440, 2900);
    expect(w.passes()).toEqual([]);
    expect(w.rec.counters.gaps).toBe(0);      // `drain` reinicia la cuenta
  });
  it("fuera del recorrido (desvío) el punto no sirve", () => {
    const w = world();
    w.at(0, 1100); w.at(40, 1500, { lon: -74.063 }); w.at(80, 1900);
    const { trips, counters } = w.rec.drain(T0 + 80);
    expect(counters.offRoute + counters.noRoute).toBe(1);
    expect(trips.flatMap((x) => x.passes)[0]!.gap).toBe(80);      // el margen de error lo dice
  });
  it("la última parada cuenta la llegada y no tiene salida", () => {
    const w = world();
    w.at(0, 3100); w.at(40, 3400); w.at(60, 3495);
    expect(w.passes()).toMatchObject([{ i: 3, out: null }]);
  });
  it("si al recorrido le cambian las paradas en el relevo, no mezcla la lista vieja con la nueva", () => {
    const w = world(), w2 = world();
    w.at(0, 1100); w.at(40, 1500);
    const saved = JSON.parse(JSON.stringify(w.rec.save())) as { buses: unknown; stops: Record<string, number[]> };
    for (const k of Object.keys(saved.stops)) saved.stops[k] = [100, ...saved.stops[k]!];
    w2.rec.load(saved);
    w2.at(80, 1800); w2.at(180, 2800);
    expect(w2.passes().map((x) => x.i)).toEqual([2]);
  });
  it("al cambiar de turno, el paso que iba a medias no se pierde ni se repite", () => {
    const w = world(), w2 = world();
    w.at(0, 1100); w.at(40, 1500);
    expect(w.passes()).toEqual([]);
    expect(w2.rec.load(JSON.parse(JSON.stringify(w.rec.save())) as never)).toBe(1);
    w2.at(80, 1800); w2.at(180, 2800);
    expect(w2.passes().map((x) => x.i)).toEqual([1, 2]);
  });
});

const pass = (i: number, a: number | null, d: number | null, delay: number | null = null): StopPass => ({ i, in: a == null ? null : T0 + a, out: d == null ? null : T0 + d, gap: 30, still: 0, delay });
const trip = (bus: string, passes: StopPass[]): ObservedTrip => ({ bus, key: "H|0|0", trip: "v", passes });

describe("archivo del historial", () => {
  it("se escribe y se lee igual, también con horas que no se saben", () => {
    const o = trip("b", [pass(0, null, 10), pass(1, 100, 120, -30), pass(2, 200, null)]);
    expect(decodeTrip(JSON.parse(JSON.stringify(encodeTrip(o))) as TripLine)).toEqual(o.passes);
    expect(encodeTrip(trip("b", []))).toBeNull();
  });
  it("une los pedazos de un viaje, sin repetir, y separa otra vuelta", () => {
    const a = encodeTrip(trip("b", [pass(0, 0, 10), pass(1, 100, 110)]))!, b = encodeTrip(trip("b", [pass(2, 200, 210)]))!, c = encodeTrip(trip("b", [pass(0, 9000, 9010)]))!;
    const out = joinTrips([c, b, a, a]);
    expect(out.map((l) => decodeTrip(l).map((x) => x.i))).toEqual([[0, 1, 2], [0]]);
  });
  it("resume frecuencia, buses pegados, retraso y tiempo real contra programado", () => {
    // un bus cada 10 min y uno pegado al segundo
    const lines = [0, 600, 630, 1200, 1800].map((t, k) => encodeTrip(trip(`b${k}`, [pass(1, t, t + 10, 60), pass(2, t + 120, t + 130, 60)]))!);
    const s = summarizeDay(lines, () => 7, () => 100)["H|0|0|7"]!;
    expect(s).toMatchObject({ n: 10, buses: 5, every: 600, bunched: 2, holes: 0, late: [60, 60, 60], real: 600, planned: 500 });
  });
});
