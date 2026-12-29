import { describe, expect, it } from "vitest";
import { TransitState, arrivalNote, boardEta, boardRoutes, quietNote, quietRoutesAt, stationBubble, stationTagsThatFit, soonestByRoute, staleBus, stationDoors, stationPlaces, type UpcomingBus, type UpcomingRoute } from "@transmi/application";
import { TransitNetwork, type Route } from "@transmi/domain";

const NOW = 1_000_000;
const route = (id: string, shortName: string): Route => ({ id, shortName, longName: "x", system: "troncal" }) as Route;
const bus = (inSec: number, o: Partial<UpcomingBus> = {}, age = 10) => ({ etaAt: NOW + inSec, stopsAway: 2, official: false, vehicle: { reportedAt: NOW - age }, ...o }) as UpcomingBus;
const up = (r: Route, ...buses: UpcomingBus[]) => ({ route: r, direction: "0", headsign: "", buses }) as UpcomingRoute;

const st = new TransitState(), net = new TransitNetwork();
const stops = [["a1", "Héroes A - 1 ó 5"], ["a4", "Héroes A - 4 ó 6"], ["b2", "Héroes B - 2"]] as const;
stops.forEach(([id, name], i) => net.stops.set(id, { id, code: id, name, position: { lat: 4.668 + i * 1e-4, lon: -74.06 } }));
for (const [id, n] of [["R8", "8"], ["R8b", "8"], ["RB", "B74"], ["RB1", "B11"], ["R4", "4"]] as const) net.routes.set(id, route(id, n));
const shape = (routeId: string, headsign: string, stopIds: string[]) => net.shapes.set(routeId, [{ routeId, direction: "0", headsign, points: [{ lat: 4.668, lon: -74.06 }, { lat: 4.6682, lon: -74.06 }], stopIds }]);
shape("R8", "Terminal", ["a1", "b2"]); shape("RB", "Portal Norte", ["a1", "b2"]); shape("RB1", "Portal Norte", ["a1"]); shape("R4", "x", ["a4"]);
st.setNetwork(net);

describe("tablero de una estación", () => {
  it("de una ruta con dos recorridos cuenta el bus que llega antes", () => {
    expect(soonestByRoute([up(route("R8", "8"), bus(600)), up(route("R8b", "8"), bus(120))]).get("8")!.etaAt).toBe(NOW + 120);
  });
  it("minutos cortos, y «por salir» para el que espera en la plataforma", () => {
    expect([bus(30), bus(240), bus(30, { stopsAway: 0 })].map((b) => boardEta(b, NOW))).toEqual(["llegando", "4 min", "por salir"]);
  });
  it("un reporte de más de minuto y medio se marca como viejo", () => {
    expect([staleBus(bus(60), NOW), staleBus(bus(60, {}, 120), NOW), staleBus(undefined, NOW)]).toEqual([false, true, false]);
  });
  it("debajo del destino solo dice si es aproximado y cuándo viene el otro", () => {
    expect(arrivalNote(up(route("R8", "8"), bus(60), bus(720)), NOW)).toBe("aprox. · luego en 12\u00a0min");
    expect(arrivalNote(up(route("R8", "8"), bus(60, { official: true })), NOW)).toBe("");
    expect(arrivalNote(up(route("R8", "8"), bus(20, { stopsAway: 0 })), NOW)).toBe("en la plataforma");
  });
  it("cada ruta una vez y en orden", () => {
    expect(boardRoutes([route("a", "B74"), route("b", "8"), route("c", "8"), route("d", "B11")]).map((r) => r.shortName)).toEqual(["8", "B11", "B74"]);
  });
  it("cuenta vagones, no puntos de parada, y dice la puerta solo donde el vagón se repite", () => {
    const all = stops.map(([id]) => st.stopById(id)!);
    expect(stationPlaces(st, all)).toEqual({ count: "2 vagones", pick: "Elige tu vagón" });
    expect([...stationDoors(st, all)]).toEqual([["a1", "Puerta 1 o 5"], ["a4", "Puerta 4 o 6"]]);
  });
  it("lista las demás rutas que paran aquí, sin las que ya traen bus", () => {
    const q = quietRoutesAt(st, "a1", new Set(["R8|0"]), NOW * 1000);
    expect(q.map((x) => x.route.shortName)).toEqual(["B11", "B74"]);
    expect(quietNote({ ...q[0]!, state: undefined, next: undefined }, false)).toBe("Sin bus por ahora");
    expect(quietNote({ ...q[0]!, state: "ended" }, false)).toBe("Terminó por hoy");
  });
  it("burbuja del mapa: toda la estación de lejos, el vagón de cerca", () => {
    const far = stationBubble(st, "b2", true)!;
    expect([far.title, far.detail, [...far.stopIds].sort()]).toEqual(["Héroes", "Estación · 2 vagones", ["a1", "a4", "b2"]]);
    expect(far.at.lat).toBeCloseTo(4.6681, 5);
    expect(stationBubble(st, "a1", false)).toMatchObject({ one: true, detail: "Vagón 1 · 8, B11, B74", at: { lat: 4.668, lon: -74.06 } });
    expect(stationBubble(st, "no", true)).toBeNull();
  });
  it("burbujas a la vista: sin montarse, la tocada siempre y las de fuera no", () => {
    const at = (id: string, x: number, y: number, first = false) => ({ id, x, y, w: 200, h: 52, first }), screen = { width: 390, height: 844, top: 100, bottom: 100 };
    const ids = (l: ReturnType<typeof at>[]) => stationTagsThatFit(l, screen).map((p) => p.id);
    expect(ids([at("lejos", 200, 700), at("cerca", 200, 420), at("encima", 210, 440), at("fuera", 500, 420)])).toEqual(["cerca", "lejos"]);
    expect(ids([at("cerca", 200, 420), at("tocada", 210, 440, true)])).toEqual(["tocada"]);
    expect(ids([at("arriba", 200, 120)])).toEqual([]);
  });
});
