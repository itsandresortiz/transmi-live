import { describe, expect, it } from "vitest";
import { RoadPath } from "@transmi/domain";
import { pathHeading } from "../src";

describe("rumbo sobre el recorrido", () => {
  // recorrido recto hacia el norte de ~220 m
  const path = new RoadPath([{ lat: 4.65, lon: -74.08 }, { lat: 4.652, lon: -74.08 }]);
  it("en medio mira hacia adelante (norte)", () => expect(Math.round(pathHeading(path, 100))).toBe(0));
  it("al final no gira hacia el sur", () => expect(Math.round(pathHeading(path, path.length))).toBe(0));
});
