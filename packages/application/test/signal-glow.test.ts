import { describe, expect, it } from "vitest";
import { litColorAt, litSignals, litTick, SIGNAL_FADE_MS, SIGNAL_LIGHT_COLOR, signalGlowGeo, signalHeadings, signalLights } from "../src/signal-glow";
import type { SignalMark, SignalModel } from "../src/signal-timing";

// rojo 30 s, verde 50 s, amarillo 4 s
const M: SignalModel = { cycle: 84_000, anchor: 0, segs: [{ c: "r", d: 30_000 }, { c: "g", d: 50_000 }, { c: "y", d: 4_000 }] };

describe("luz de los semáforos medidos", () => {
  it("un solo color encendido y, al cambiar, uno se apaga mientras el otro se enciende", () => {
    expect(signalLights(M, false, 10_000)).toEqual([{ c: "r", o: 1 }]);
    const half = signalLights(M, false, 30_000 + SIGNAL_FADE_MS / 2);
    expect(half.map((l) => l.c)).toEqual(["r", "g"]);
    expect(half[0]!.o + half[1]!.o).toBeCloseTo(1, 5);
    expect(half[1]!.o).toBeGreaterThan(0.4); expect(half[1]!.o).toBeLessThan(0.6);
    expect(signalLights(M, false, 30_000 + SIGNAL_FADE_MS + 1)).toEqual([{ c: "g", o: 1 }]);
  });
  it("el que alterna con otro (TransMilenio) va al revés", () => {
    expect(signalLights(M, true, 10_000)[0]!.c).toBe("g");
    expect(signalLights(M, true, 60_000)[0]!.c).toBe("r");
  });
  it("sin medición a una hora parecida no se enciende ninguna luz", () => {
    const t0 = Date.UTC(2026, 10, 18, 17), marks: SignalMark[] = [];
    for (let i = 0; i < 4; i++) marks.push({ t: t0 + i * 90_000, c: "r" }, { t: t0 + i * 90_000 + 35_000, c: "g" }, { t: t0 + i * 90_000 + 87_000, c: "y" });
    const s = [{ lat: 4.7, lon: -74, marks }];
    expect(litSignals(s, t0 + 86_400_000)).toHaveLength(1);
    expect(litSignals(s, t0 + 8 * 3_600_000)).toEqual([]);
  });
  it("el reflejo va detrás del semáforo, por donde llegan los carros", () => {
    const list = [{ lon: -74, lat: 4.7, lights: [{ c: "r" as const, o: 1 }] }];
    const g = signalGlowGeo(list, () => ({ e: 0, n: 1 }));      // tráfico hacia el norte
    const road = g.features.find((f) => f.properties.k === "calzada")!;
    expect(road.properties.rot).toBe(0);
    expect(road.geometry.coordinates[1]!).toBeLessThan(4.7);
    // sin sentido conocido: solo el foco
    expect(signalGlowGeo(list, () => null).features.map((f) => f.properties.k)).toEqual(["luz"]);
    // hacia el oriente: la imagen (que mira al norte) gira 90° a la derecha
    expect(signalGlowGeo(list, () => ({ e: 1, n: 0 })).features.map((f) => f.properties.rot)).toEqual([90, 90]);
    expect(litColorAt(list, -74, 4.700005)).toBe(SIGNAL_LIGHT_COLOR.r);
    expect(litColorAt(list, -74.001, 4.7)).toBeNull();
    expect(litTick(list)).toBeGreaterThan(litTick([{ ...list[0]!, lights: [{ c: "r", o: 0.5 }, { c: "g", o: 0.5 }] }]));
  });
  it("el sentido sale del carril de bus más cercano y no de una calle lejana", () => {
    const k = 1 / 111_000, net = { shapes: new Map([["A", [{ points: [{ lat: 4.7, lon: -74 }, { lat: 4.702, lon: -74 }], stopIds: [] }]]]) } as never;
    const [near, far] = signalHeadings(net, [{ lat: 4.701, lon: -74 + 5 * k }, { lat: 4.701, lon: -74 + 25 * k }]);
    expect(near!.n).toBeCloseTo(1, 2); expect(far).toBeNull();
  });
});
