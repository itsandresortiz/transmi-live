import { describe, expect, it } from "vitest";
import { compassArrow, compassTarget, compassUseful, type Itinerary } from "../src";

const stop = (id: string, lat: number) => ({ id, name: id, position: { lat, lon: -74.06 } });
const ride = (b: string, a: string) => ({ kind: "ride", board: stop(b, 4.6), alight: stop(a, 4.61), shortName: "X" }) as never;
const walk = { kind: "walk", from: stop("w1", 4.6), to: stop("w2", 4.6), seconds: 60, meters: 50 } as never;

describe("brújula del trasbordo", () => {
  it("apunta al vagón del siguiente bus solo en un trasbordo", () => {
    const it2 = { legs: [ride("A", "B"), walk, ride("C", "D")] } as unknown as Itinerary;
    expect(compassTarget(it2, { leg: 1, phase: "walk" as never })?.id).toBe("C");
    expect(compassTarget(it2, { leg: 2, phase: "wait" })?.id).toBe("C");
    expect(compassTarget(it2, { leg: 2, phase: "ride" })).toBeNull();
    expect(compassTarget(it2, { leg: 0, phase: "wait" })).toBeNull();           // el primer bus: no
    const same = { legs: [ride("A", "B"), ride("B", "E")] } as unknown as Itinerary;
    expect(compassTarget(same, { leg: 1, phase: "wait" })?.id).toBe("B");
  });
  it("gira la flecha según hacia dónde mira el teléfono", () => {
    const here = { lat: 4.6, lon: -74.06 }, north = { lat: 4.6005, lon: -74.06 }, east = { lat: 4.6, lon: -74.0595 };
    expect(Math.round(compassArrow(here, north, 0).deg)).toBe(0);
    expect(Math.round(compassArrow(here, east, 0).deg)).toBe(90);
    expect(Math.round(compassArrow(here, north, 90).deg)).toBe(-90);           // miras al este: el norte queda a tu izquierda
    expect(Math.round(compassArrow(here, north, 0).meters)).toBe(56);
  });
  it("no se muestra si el GPS es peor que la distancia, ni de muy lejos", () => {
    expect(compassUseful(40, 8)).toBe(true);
    expect(compassUseful(15, 20)).toBe(false);
    expect(compassUseful(40, 50)).toBe(false);
    expect(compassUseful(600, 5)).toBe(false);
  });
});
