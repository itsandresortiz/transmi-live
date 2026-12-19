import { describe, expect, it } from "vitest";
import { advanceGuide, guideAlerts, guideNow, guideSteps, pendingAlerts, startGuide, type Itinerary, type RideLeg, type WalkLeg } from "@transmi/application";

/** Viaje de juguete: caminar 5 min a la estación, bus X1 (10 min), caminar 2 min, bus Z2 (8 min), caminar 3 min al destino. */
const T0 = 1_000_000, P = (i: number) => ({ lat: 4.65, lon: -74.1 + i * 0.01 });      // ~1,1 km entre puntos
const walk = (from: number, to: number, seconds: number, toName: string): WalkLeg => ({ kind: "walk", from: P(from), to: P(to), fromName: "x", toName, meters: seconds * 1.25, seconds, line: [] });
const ride = (short: string, head: string, b: number, a: number, departAt: number, arriveAt: number): RideLeg => ({
  kind: "ride", routeId: short, shortName: short, longName: short, headsign: head, system: "troncal",
  board: { id: "S" + b, name: "Estación " + b, position: P(b) }, alight: { id: "S" + a, name: "Estación " + a, position: P(a) }, stops: 4,
  waitSeconds: 120, waitKind: "estimated", departAt, arriveAt, rideSeconds: arriveAt - departAt, line: [], headwaySeconds: 300,
} as unknown as RideLeg);
const trip: Itinerary = {
  legs: [walk(0, 1, 300, "Estación 1"), ride("X1", "Portal Norte", 1, 5, T0 + 420, T0 + 1020), walk(5, 5.1, 120, "Estación 5b"), ride("Z2", "", 5.1, 8, T0 + 1300, T0 + 1780), walk(8, 8.2, 180, "Destino")],
  departAt: T0, arriveAt: T0 + 1960, seconds: 1960, walkMeters: 750, walkSeconds: 600, waitSeconds: 280, transfers: 1, live: false, tags: [],
};
trip.legs[3] = { ...(trip.legs[3] as RideLeg), board: { id: "S5b", name: "Paradero 5b", position: P(5.1) } };
const place = (s: { id: string; name: string }) => (s.id === "S1" ? `${s.name}, vagón 2` : s.name);

describe("guía paso a paso de un viaje", () => {
  it("lista los pasos con el vagón donde se toma el bus", () => {
    const steps = guideSteps(trip, place);
    expect(steps.map((s) => s.kind)).toEqual(["walk", "ride", "walk", "ride", "walk"]);
    expect(steps[0]!.title).toBe("Camina 5 min hasta Estación 1, vagón 2");
    expect(steps[1]!.title).toBe("Toma el X1 hacia Portal Norte");
    expect(steps[1]!.detail).toContain("baja en Estación 5");
    // la caminata entre los dos buses es el trasbordo, y se dice de dónde a dónde
    expect(steps[2]!.transfer).toBe(true);
    expect(steps[2]!.title).toBe("Trasbordo al Z2");
    expect(steps[2]!.detail).toBe("Bájate en Estación 5 y camina 2 min (150 m) hasta Paradero 5b");
    expect(steps[0]!.transfer).toBeUndefined();
  });

  it("con ubicación: avanza al llegar a la parada, al alejarse en el bus y al acercarse a donde se baja", () => {
    let s = startGuide(trip);
    expect(s).toEqual({ leg: 0, phase: "walk" });
    s = advanceGuide(trip, s, P(0.5), T0 + 100);
    expect(s).toEqual({ leg: 0, phase: "walk" });                       // aún va caminando
    s = advanceGuide(trip, s, P(1), T0 + 290);
    expect(s).toEqual({ leg: 1, phase: "wait" });                       // llegó a la estación: espera el bus
    s = advanceGuide(trip, s, P(2), T0 + 500);
    expect(s).toEqual({ leg: 1, phase: "ride" });                       // se alejó: va en el bus
    s = advanceGuide(trip, s, P(5), T0 + 1000);
    expect(s).toMatchObject({ leg: 2, phase: "walk" });                 // llegó a donde se baja: camina al siguiente
    expect(advanceGuide(trip, s, P(5.1), T0 + 1010)).toMatchObject({ leg: 2, phase: "walk" });     // el trasbordo se deja ver un rato
    s = advanceGuide(trip, s, P(5.1), T0 + 1100);
    expect(s).toEqual({ leg: 3, phase: "wait" });
  });

  it("con ubicación sobre el recorrido, la hora sola no te baja del bus ni salta al trasbordo", () => {
    // 10 min después de la hora prevista de bajada, aún a mitad de camino (el bus va lento): sigue en el primer bus
    expect(advanceGuide(trip, { leg: 1, phase: "ride" }, P(3), T0 + 1020 + 600)).toEqual({ leg: 1, phase: "ride" });
    // si ya no estás sobre el recorrido (te bajaste en otro lado), la hora sí manda
    expect(advanceGuide(trip, { leg: 1, phase: "ride" }, { lat: 4.7, lon: -74.07 }, T0 + 1020 + 400).leg).toBeGreaterThan(1);
    // esperando el segundo bus pero lejos de su recorrido (seguiste en el primero y te pasaste del trasbordo): no te da por subido
    expect(advanceGuide(trip, { leg: 3, phase: "wait" }, { lat: 4.6, lon: -74.05 }, T0 + 1300 + 900)).toEqual({ leg: 3, phase: "wait" });
    // subiste al segundo bus: lejos de la parada pero sobre su recorrido, sí
    expect(advanceGuide(trip, { leg: 3, phase: "wait" }, P(6.5), T0 + 1300)).toEqual({ leg: 3, phase: "ride" });
    // esperando: aún junto a la parada, la hora sola no te sube (el bus pudo pasar sin ti)
    expect(advanceGuide(trip, { leg: 1, phase: "wait" }, P(1), T0 + 420 + 900)).toEqual({ leg: 1, phase: "wait" });
  });

  it("no da por tomado el bus solo porque la ubicación saltó antes de la hora", () => {
    const s = advanceGuide(trip, { leg: 1, phase: "wait" }, P(1.5), T0 + 100);
    expect(s).toEqual({ leg: 1, phase: "wait" });
  });

  it("sin ubicación: avanza con la hora prevista, corrida por el atraso medido", () => {
    expect(advanceGuide(trip, startGuide(trip), null, T0 + 310)).toEqual({ leg: 1, phase: "wait" });
    expect(advanceGuide(trip, startGuide(trip), null, T0 + 1030)).toMatchObject({ leg: 2, phase: "walk" });
    expect(advanceGuide(trip, startGuide(trip), null, T0 + 1030, 120)).toEqual({ leg: 1, phase: "ride" });      // el bus va 2 min tarde: aún no se baja
    expect(advanceGuide(trip, startGuide(trip), null, T0 + 5000).phase).toBe("done");
  });

  it("dice qué hacer ahora y qué sigue", () => {
    expect(guideNow(trip, { leg: 0, phase: "walk" }, place).title).toBe("Camina hasta Estación 1, vagón 2");
    expect(guideNow(trip, { leg: 1, phase: "wait" }, place).title).toBe("Espera el X1 hacia Portal Norte");
    const riding = guideNow(trip, { leg: 1, phase: "ride" }, place);
    expect(riding.body).toBe("Bájate en Estación 5. Trasbordo: camina 2 min hasta Paradero 5b y toma el Z2.");
    expect(guideNow(trip, { leg: 2, phase: "walk" }, place).title).toBe("Trasbordo al Z2");
    // trasbordo en el mismo vagón: no dice «camina hasta» el mismo sitio donde te bajaste
    const same = () => "Calle 85, vagón 1", near = { ...trip, legs: trip.legs.map((l, i) => (i === 2 ? { ...l, meters: 10 } : l)) };
    expect(guideNow(near, { leg: 1, phase: "ride" }, same).body).toBe("Bájate en Calle 85, vagón 1. Trasbordo: ahí mismo toma el Z2.");
    expect(guideNow(near, { leg: 2, phase: "walk" }, same).body).toBe("En Calle 85, vagón 1 toma el Z2.");
    // pasar al otro lado de la estación (otro sentido): se dice que hay que subir al puente
    const cross = { ...trip, legs: trip.legs.map((l, i) => (i === 2 ? { ...l, cross: "bridge" as const } : l)) };
    expect(guideNow(cross, { leg: 2, phase: "walk" }, place).body).toBe("Sube al puente y cruza al otro lado de la estación hasta Paradero 5b (2 min). Allí tomas el Z2.");
    expect(guideNow(cross, { leg: 1, phase: "ride" }, place).body).toBe("Bájate en Estación 5. Trasbordo: sube al puente y cruza al otro lado de la estación hasta Paradero 5b (2 min) y toma el Z2.");
    expect(guideNow(trip, { leg: 4, phase: "walk" }, place).title).toBe("Camina hasta tu destino");
  });

  it("programa los avisos de cada bus: ya casi llega, prepárate, bájate y qué sigue", () => {
    const all = guideAlerts(trip, place);
    expect(all.map((a) => a.id)).toEqual(["g0-go", "g1-board", "g1-ready", "g1-off", "g3-board", "g3-ready", "g3-off"]);
    const off1 = all.find((a) => a.id === "g1-off")!, off3 = all.find((a) => a.id === "g3-off")!;
    expect(off1.title).toBe("Bájate aquí: Estación 5");
    expect(off1.body).toBe("Trasbordo: camina 2 min hasta Paradero 5b y toma el Z2.");
    expect(off3.body).toContain("hasta tu destino");
    expect(all.find((a) => a.id === "g1-board")!.body).toBe("Súbete en Estación 1, vagón 2, hacia Portal Norte.");
    for (let i = 1; i < all.length; i++) expect(all[i]!.at).toBeGreaterThanOrEqual(all[i - 1]!.at);
  });

  it("solo deja los avisos que faltan y les suma el atraso", () => {
    const left = pendingAlerts(trip, { leg: 1, phase: "ride" }, place, 60);
    expect(left.map((a) => a.id)).toEqual(["g1-ready", "g1-off", "g3-board", "g3-ready", "g3-off"]);
    expect(left[1]!.at).toBe(T0 + 1020 - 15 + 60);
  });
});

import { TransitState, busForLeg, liveShift } from "@transmi/application";
import { TransitNetwork, type VehicleReport } from "@transmi/domain";

describe("el bus real de un tramo del viaje", () => {
  const M = 111_320 * Math.cos((4.65 * Math.PI) / 180), lonAt = (m: number) => -74.1 + m / M, ids = ["S0", "S1", "S2", "S3", "S4"];
  const NOW = 1_000_000;
  function world(meters: number): TransitState {
    const st = new TransitState(), net = new TransitNetwork();
    net.routes.set("R", { id: "R", shortName: "R1", longName: "Ruta", system: "troncal" });
    ids.forEach((id, i) => net.stops.set(id, { id, code: id, name: id, position: { lat: 4.65, lon: lonAt(i * 1000) } }));
    net.shapes.set("R", [{ routeId: "R", direction: "0", headsign: "x", points: Array.from({ length: 41 }, (_, i) => ({ lat: 4.65, lon: lonAt(i * 100) })), stopIds: ids }]);
    st.setNetwork(net);
    const rep: VehicleReport = { id: "b", routeId: "R", tripId: "T", lastStopId: "S0", reportedAt: NOW, position: { lat: 4.65, lon: lonAt(meters) } };
    st.applyPositions([rep], NOW * 1000);
    return st;
  }
  const leg = { ...ride("R1", "x", 0, 0, NOW + 600, NOW + 1200), routeId: "R", board: { id: "S2", name: "S2", position: { lat: 4.65, lon: lonAt(2000) } }, alight: { id: "S4", name: "S4", position: { lat: 4.65, lon: lonAt(4000) } } } as RideLeg;

  it("esperando: toma el próximo bus de esa ruta que viene hacia la parada y mide cuánto se corre el plan", () => {
    const st = world(300);
    expect(busForLeg(st, leg, "wait", null, NOW)).toBe("b");
    const shift = liveShift(st, leg, "wait", "b", NOW * 1000);
    expect(shift).not.toBeNull();
    expect(Math.abs(shift!)).toBeLessThan(600);        // llega a S2 en unos minutos: el plan (10 min) se corrige con ese dato
  });
  it("a bordo: toma el bus de esa ruta que va pegado a la persona, y ninguno si no hay uno cerca", () => {
    const st = world(2300);
    expect(busForLeg(st, leg, "ride", { lat: 4.65, lon: lonAt(2350) }, NOW)).toBe("b");
    expect(busForLeg(st, leg, "ride", { lat: 4.66, lon: lonAt(2350) }, NOW)).toBeUndefined();
  });
  it("un bus que ya pasó la parada no sirve para esperar ahí", () => {
    expect(busForLeg(world(3300), leg, "wait", null, NOW)).toBeUndefined();
  });
});

import { tripGeometry } from "@transmi/application";

describe("el viaje dibujado en el mapa", () => {
  it("trae cada tramo en orden, con los puntos donde se sube, se baja y el destino", () => {
    const geo = tripGeometry(new TransitState(), trip, place);
    expect(geo.legs.map((l) => l.kind)).toEqual(["walk", "ride", "walk", "ride", "walk"]);
    expect(geo.legs[1]).toMatchObject({ kind: "ride", shortName: "X1", system: "troncal" });
    expect(geo.legs.every((l) => l.line.length >= 2)).toBe(true);                      // sin trazado guardado, al menos la línea entre las dos paradas
    expect(geo.points.map((p) => p.kind)).toEqual(["origin", "board", "alight", "board", "alight", "dest"]);
    expect(geo.points[1]!.name).toBe("Sube al X1: Estación 1, vagón 2");
  });
});

describe("el viaje no se cierra solo a la hora justa", () => {
  it("sin ubicación espera 15 min de más antes de darlo por terminado", async () => {
    const { advanceGuide, startGuide } = await import("../src/trip-guide");
    const a = { lat: 4.6, lon: -74.1 }, b = { lat: 4.61, lon: -74.1 };
    const it = { legs: [{ kind: "walk" as const, from: a, to: b, fromName: "A", toName: "B", meters: 1100, seconds: 900, line: [a, b] }], departAt: 1000, arriveAt: 1900, seconds: 900, walkMeters: 1100, walkSeconds: 900, waitSeconds: 0, transfers: 0, live: false, tags: [] };
    expect(advanceGuide(it, startGuide(it), null, 1900 + 60).phase).toBe("walk");
    expect(advanceGuide(it, startGuide(it), null, 1900 + 901).phase).toBe("done");
    // con ubicación, al llegar se termina enseguida
    expect(advanceGuide(it, startGuide(it), b, 1500).phase).toBe("done");
  });
});

describe("de «Seguir este viaje» a «Voy en este bus»", () => {
  it("encuentra el recorrido donde se sube antes de bajarse y pregunta cuando llega el bus", async () => {
    const { legShape, boardingNow } = await import("../src/trip-guide");
    const state = {
      network: { shapes: new Map([["R", [{ stopIds: ["C", "B", "A"] }, { stopIds: ["A", "X", "B", "C"] }]]]) },
      fleet: new Map([["bus1", { position: { lat: 4.6, lon: -74.1 } }]]),
    } as never;
    const leg = { kind: "ride", routeId: "R", board: { id: "B", name: "B", position: { lat: 4.6, lon: -74.1 } }, alight: { id: "C", name: "C", position: { lat: 4.62, lon: -74.1 } }, departAt: 1000 } as never;
    expect(legShape(state, leg)).toEqual({ shapeIndex: 1, fromIndex: 2 });
    expect(boardingNow(state, leg, "wait", "bus1", 0)).toBe(true);          // el bus ya está en la parada
    expect(boardingNow(state, leg, "wait", null, 900)).toBe(false);          // faltan casi 2 min
    expect(boardingNow(state, leg, "wait", null, 950)).toBe(true);           // falta menos de 1 min
    expect(boardingNow(state, leg, "ride", null, 0)).toBe(true);
  });
});

describe("lo que falta hasta la parada de bajada", () => {
  it("sigue el trazado desde el bus hasta la parada y la marca como destino", async () => {
    const { rideAhead } = await import("../src/trip-guide");
    const pts = [0, 1, 2, 3, 4].map((i) => ({ lat: 4.6 + i * 0.002, lon: -74.1 }));
    const shape = { stopIds: ["A", "B", "C"], points: pts } as never;
    const alight = { id: "C", name: "Calle 3", position: pts[4]! };
    const geo = rideAhead(shape, 0, { lat: 4.6031, lon: -74.1 }, alight, "troncal", "R", "B11")!;
    expect(geo.legs[0]!.line.length).toBeGreaterThan(2);
    expect(geo.legs[0]!.line[geo.legs[0]!.line.length - 1]!.lat).toBeCloseTo(4.608, 4);
    expect(geo.points[0]).toMatchObject({ kind: "dest", name: "Te bajas: Calle 3" });
    // la parada ya quedó atrás (o no está en ese recorrido): nada que pintar
    expect(rideAhead(shape, 0, pts[0]!, { ...alight, id: "Z" }, "troncal", "R", "B11")).toBeNull();
  });
});

import { legProgress } from "@transmi/application";
describe("paradas por las que ya pasó el bus en el viaje", () => {
  const leg: RideLeg = { ...(trip.legs[1] as RideLeg), between: [2, 3, 4].map((i) => ({ id: "S" + i, name: "Estación " + i, position: P(i) })) };
  it("esperando el bus no hay ninguna", () => expect(legProgress(leg, "wait", P(1), T0 + 500).passed).toBe(-1));
  it("con posición: la que ya dejó atrás", () => {
    expect(legProgress(leg, "ride", P(3), T0 + 500)).toEqual({ passed: 2, byPosition: true });            // en la estación 3
    expect(legProgress(leg, "ride", P(3.6), T0 + 500).passed).toBe(2);                                   // entre la 3 y la 4
    expect(legProgress(leg, "ride", P(2.4), T0 + 500).passed).toBe(1);                                   // pasó la 2, va hacia la 3
  });
  it("sin posición: por la hora prevista, corrida por el atraso", () => {
    expect(legProgress(leg, "ride", null, T0 + 420 + 300)).toEqual({ passed: 2, byPosition: false });     // a mitad del tramo
    expect(legProgress(leg, "ride", null, T0 + 420 + 300, 300).passed).toBe(0);                          // va 5 min tarde: recién sale
  });
});
