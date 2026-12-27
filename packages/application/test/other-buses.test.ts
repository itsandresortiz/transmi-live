import { describe, expect, it } from "vitest";
import { type GuideState, type Itinerary, type RideLeg, type WalkLeg, TransitState, busForLeg, guideSteps, leftStop, otherBuses, savesText, stillCatch, takeOther, worthAlert } from "@transmi/application";
import { TransitNetwork, type VehicleReport } from "@transmi/domain";

/** Estación «Centro» con dos vagones (C1, C2 a 70 m) y estación «Final» (F): el X1 y el Y2 paran en C1, el Z3 en C2; todos van a F. El W4 pasa por C1 y no va a F. */
const M = 111_320 * Math.cos((4.65 * Math.PI) / 180), lonAt = (m: number) => -74.1 + m / M, NOW = 1_800_000_000;
const pos = (m: number) => ({ lat: 4.65, lon: lonAt(m) });
const STOPS: [string, string, number][] = [["O", "Origen A - 1", 0], ["C1", "Centro A - 1", 4000], ["C2", "Centro A - 2", 4070], ["F", "Final A - 1", 8000], ["Q", "Otra A - 1", 9000]];
const ROUTES: Record<string, string[]> = { X1: ["O", "C1", "F"], Y2: ["O", "C1", "F"], Z3: ["O", "C2", "F"], W4: ["O", "C1", "Q"] };
const rep = (id: string, routeId: string, m: number): VehicleReport => ({ id, routeId, tripId: "T" + id, lastStopId: "O", reportedAt: NOW, position: pos(m) });
function world(...buses: VehicleReport[]): TransitState {
  const st = new TransitState(), net = new TransitNetwork();
  for (const [id, name, m] of STOPS) net.stops.set(id, { id, code: id, name, position: pos(m) });
  for (const [id, ids] of Object.entries(ROUTES)) {
    net.routes.set(id, { id, shortName: id, longName: "", system: "troncal" });
    net.shapes.set(id, [{ routeId: id, direction: "0", headsign: "", points: Array.from({ length: 91 }, (_, i) => pos(i * 100)), stopIds: ids }]);
  }
  st.setNetwork(net);
  // relleno: con menos de 50 buses no se considera que haya datos en vivo
  st.applyPositions([...buses, ...Array.from({ length: 60 }, (_, i) => ({ id: "r" + i, routeId: "R", tripId: "R" + i, reportedAt: NOW, position: { lat: 4.8, lon: -74 } }))], NOW * 1000);
  return st;
}
const ref = (id: string) => { const s = STOPS.find((x) => x[0] === id)!; return { id, name: s[1], position: pos(s[2]) }; };
const ride = (short: string, b: string, a: string, departAt: number, arriveAt: number): RideLeg => ({ kind: "ride", routeId: short, shortName: short, longName: "", headsign: "", system: "troncal", board: ref(b), alight: ref(a), between: [], stops: 1, waitSeconds: 60, waitKind: "live", departAt, arriveAt, rideSeconds: arriveAt - departAt, line: [], headwaySeconds: 300, alerts: 0, lowFrequency: false });
const walk = (from: string, to: string, seconds: number): WalkLeg => ({ kind: "walk", from: ref(from).position, to: ref(to).position, fromName: from, toName: to, meters: seconds, seconds, line: [] });
/** Bus P9 hasta Centro, y ahí mismo el X1 hasta Final (previsto en 10 min), y caminar 2 min. */
const trip = (): Itinerary => ({ legs: [ride("P9", "O", "C1", NOW - 900, NOW - 60), ride("X1", "C1", "F", NOW + 600, NOW + 1000), walk("F", "Q", 120)], departAt: NOW - 960, arriveAt: NOW + 1120, seconds: 2080, walkMeters: 120, walkSeconds: 120, waitSeconds: 0, transfers: 1, live: true, tags: [] });
const waiting: GuideState = { leg: 1, phase: "wait" };

describe("«También te sirve»: otros buses en el trasbordo", () => {
  it("propone los que vienen y te dejan en la misma parada, con dónde se toman y cuánto ganas", () => {
    const o = otherBuses(world(rep("y", "Y2", 2500), rep("w", "W4", 2500)), trip(), waiting, NOW * 1000)!;
    expect(o.leg).toBe(1);
    expect(o.options.map((x) => x.route.shortName)).toEqual(["Y2"]);      // el W4 no va a Final
    const y = o.options[0]!;
    expect(y).toMatchObject({ busId: "y", walkSeconds: 0, board: { id: "C1" }, alight: { id: "F" } });
    expect(y.boardAt).toBeGreaterThan(NOW);
    expect(y.alightAt).toBeGreaterThan(y.boardAt);
    expect(y.saves).toBe(Math.round(NOW + 1000 - y.alightAt));
  });
  it("no ofrece un bus de otro vagón al que no alcanzas a llegar", () => {
    expect(otherBuses(world(rep("z", "Z3", 3950)), trip(), waiting, NOW * 1000)).toBeNull();
    const z = otherBuses(world(rep("z", "Z3", 500)), trip(), waiting, NOW * 1000)!.options[0]!;
    expect(z.board.id).toBe("C2");
    expect(z.walkSeconds).toBeGreaterThan(60);
    expect(z.boardAt - NOW).toBeGreaterThanOrEqual(z.walkSeconds + 30);
    expect([stillCatch(z, NOW), stillCatch(z, z.boardAt - z.walkSeconds)]).toEqual([true, false]);
  });
  it("se compara con el bus del viaje que de verdad viene, y calla si te deja mucho más tarde", () => {
    // el X1 ya está por llegar y el Y2 viene atrás: no gana
    const o = otherBuses(world(rep("x", "X1", 3000), rep("y", "Y2", 2500)), trip(), waiting, NOW * 1000);
    expect(o?.options.every((x) => Math.abs(x.saves) < 60) ?? true).toBe(true);
    const soon = trip(); soon.legs[1] = ride("X1", "C1", "F", NOW + 20, NOW + 100);
    expect(otherBuses(world(rep("x", "X1", 3900), rep("z", "Z3", 0)), soon, waiting, NOW * 1000)?.options.every((x) => x.saves > -60) ?? true).toBe(true);
    // en otro vagón y sin ganar tiempo: no se manda a caminar a nadie
    expect(otherBuses(world(rep("x", "X1", 2500), rep("z", "Z3", 2300)), trip(), waiting, NOW * 1000)).toBeNull();
  });
  it("tu bus pasó lleno y no te subiste: se compara con el siguiente de tu ruta, en vivo o por frecuencia", () => {
    const gone = { ...rep("x", "X1", 4600), lastStopId: "C1" }, it = trip(); it.legs[1] = ride("X1", "C1", "F", NOW - 90, NOW + 310);
    // aún no cruza la siguiente parada, pero ya se alejó: no es «el que viene»
    const st = world(gone, rep("x2", "X1", 100), rep("y", "Y2", 2500));
    expect(leftStop(st, "x", ref("C1"))).toBe(true);
    expect(leftStop(st, "x2", ref("C1"))).toBe(false);
    expect(busForLeg(st, it.legs[1] as RideLeg, "wait", null, NOW, "x")).toBe("x2");
    expect(otherBuses(st, it, waiting, NOW * 1000)!.options[0]).toMatchObject({ busId: "y" });
    expect(otherBuses(st, it, waiting, NOW * 1000)!.options[0]!.saves).toBeGreaterThan(60);
    // sin otro X1 en los datos no se supone que llega ya
    const y = otherBuses(world(gone, rep("y", "Y2", 3700)), it, waiting, NOW * 1000)!.options[0]!;
    expect(y.saves).toBeGreaterThan(60);
  });
  it("yendo en el bus anterior solo mira cuando ya casi te bajas; sin datos recientes no dice nada", () => {
    const st = world(rep("y", "Y2", 500)), it = trip();
    it.legs[0] = ride("P9", "O", "C1", NOW - 100, NOW + 120);
    expect(otherBuses(st, it, { leg: 0, phase: "ride" }, NOW * 1000)?.leg).toBe(1);
    it.legs[0] = ride("P9", "O", "C1", NOW - 100, NOW + 900);
    expect(otherBuses(st, it, { leg: 0, phase: "ride" }, NOW * 1000)).toBeNull();
    expect(otherBuses(st, trip(), waiting, (NOW + 900) * 1000)).toBeNull();
  });
  it("al tomar uno del mismo vagón cambia el bus, sus horas y la llegada; lo hecho queda igual", () => {
    const st = world(rep("y", "Y2", 2500)), it = trip(), y = otherBuses(st, it, waiting, NOW * 1000)!.options[0]!, r = takeOther(st, it, waiting, 1, y, NOW, 60);
    expect(r.guide).toEqual(waiting);
    expect(r.it.legs).toHaveLength(3);
    expect(r.it.legs[1]).toMatchObject({ shortName: "Y2", busId: "y", departAt: y.boardAt, arriveAt: y.alightAt });
    expect(r.it.arriveAt).toBe(y.alightAt + 120);
    expect(it.legs[1]).toMatchObject({ shortName: "X1" });
  });
  it("si es en otro vagón, agrega la caminata y la guía te lleva allá primero", () => {
    const st = world(rep("z", "Z3", 500)), z = otherBuses(st, trip(), waiting, NOW * 1000)!.options[0]!, r = takeOther(st, trip(), waiting, 1, z, NOW);
    expect(r.it.legs.map((l) => l.kind)).toEqual(["ride", "walk", "ride", "walk"]);
    expect(r.guide).toEqual({ leg: 1, phase: "walk", at: NOW });
    expect(guideSteps(r.it, (s) => s.name)[1]).toMatchObject({ transfer: true, title: "Trasbordo al Z3" });
  });
  it("llegar antes a otro trasbordo no adelanta el bus siguiente", () => {
    const st = world(rep("y", "Y2", 2500)), it = trip();
    it.legs.splice(2, 1, ride("K1", "F", "Q", NOW + 1300, NOW + 1500)); it.arriveAt = NOW + 1500;
    const r = takeOther(st, it, waiting, 1, otherBuses(st, it, waiting, NOW * 1000)!.options[0]!, NOW);
    expect(r.it.legs[2]).toMatchObject({ departAt: NOW + 1300 });
    expect(r.it.arriveAt).toBe(NOW + 1500);
  });
  it("dice cuánto cambia y solo avisa con sonido si vale la pena y alcanzas", () => {
    expect([savesText(240), savesText(10), savesText(-130), savesText(-50)]).toEqual(["te deja 4 min antes", "llegas casi igual", "te deja 2 min después", "llegas casi igual"]);
    const o = { saves: 200, boardAt: NOW + 120, walkSeconds: 30 } as Parameters<typeof worthAlert>[0];
    expect(worthAlert(o, NOW)).toBe(true);
    expect(worthAlert({ ...o, saves: 100 }, NOW)).toBe(false);
    expect(worthAlert({ ...o, walkSeconds: 100 }, NOW)).toBe(false);
  });
});
