import { describe, expect, it } from "vitest";
import { WalkNet, encodeWalkCell, walkAlongStreets, walkCellKey, type Itinerary } from "../src";

// Una cuadrícula de calles cada ~110 m (0,001°) cerca de Bogotá, con una manzana sin calle por dentro.
const B = { x: -7410000, y: 465000 };
function grid(n: number) {
  const edges: [number, number][][] = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j < n; j++) {
    edges.push([[B.x + j * 100, B.y + i * 100], [B.x + (j + 1) * 100, B.y + i * 100]]);
    edges.push([[B.x + i * 100, B.y + j * 100], [B.x + i * 100, B.y + (j + 1) * 100]]);
  }
  return edges;
}
const P = (dx: number, dy: number) => ({ lon: (B.x + dx) / 1e5, lat: (B.y + dy) / 1e5 });

describe("caminar por las calles", () => {
  const net = new WalkNet();
  net.addCell(encodeWalkCell(walkCellKey(-74.1, 4.65), grid(6)));

  it("rodea las manzanas en vez de ir en línea recta", () => {
    const r = net.route(P(0, 0), P(300, 300))!;
    expect(r).not.toBeNull();
    // en cuadrícula: 600 «unidades» ~ 665 m; en línea recta serían ~470 m
    expect(r.meters).toBeGreaterThan(640);
    expect(r.meters).toBeLessThan(690);
    expect(r.line[0]).toEqual(P(0, 0));
    expect(r.line[r.line.length - 1]).toEqual(P(300, 300));
    // todos los puntos del camino van por calles (una coordenada redonda)
    for (const p of r.line) {
      const dx = Math.round(p.lon * 1e5 - B.x), dy = Math.round(p.lat * 1e5 - B.y);
      expect(dx % 100 === 0 || dy % 100 === 0).toBe(true);
    }
  });

  it("entra a la calle desde un punto dentro de la manzana", () => {
    const r = net.route(P(150, 120), P(450, 120))!;
    // sale a la calle de abajo/arriba (~22 m), camina 300 unidades y vuelve a entrar
    expect(r.meters).toBeGreaterThan(330);
    expect(r.meters).toBeLessThan(390);
  });

  it("dos puntos sobre la misma calle", () => {
    const r = net.route(P(110, 0), P(180, 0))!;
    expect(r.meters).toBeGreaterThan(70);
    expect(r.meters).toBeLessThan(85);
  });

  it("mide de una vez la caminata a varios puntos (igual que de a uno)", () => {
    const ts = [P(300, 300), P(150, 120), P(110, 0), P(50000, 0)];
    const many = net.metersFrom(P(0, 0), ts, 2000);
    ts.forEach((t, i) => {
      const one = net.route(P(0, 0), t);
      if (!one) expect(many[i]).toBeNull();
      else expect(many[i]!).toBeCloseTo(one.meters, 0);
    });
    expect(net.metersFrom(P(0, 0), [P(600, 600)], 300)[0]).toBeNull();          // más lejos que el máximo
  });

  it("sin calles cerca no inventa nada", () => {
    expect(net.route(P(0, 0), P(50000, 0))).toBeNull();
  });

  it("cambia la caminata de una opción y corre la llegada", () => {
    const from = P(0, 0), to = P(300, 300);
    const it0: Itinerary = { legs: [{ kind: "walk", from, to, fromName: "A", toName: "B", meters: 590, seconds: 470, line: [from, to] }], departAt: 0, arriveAt: 470, seconds: 470, walkMeters: 590, walkSeconds: 470, waitSeconds: 0, transfers: -1, live: false, tags: [] };
    const [it1] = walkAlongStreets([it0], net);
    expect(it1!.legs[0]!.kind === "walk" && it1!.legs[0]!.line.length).toBeGreaterThan(2);
    expect(it1!.walkMeters).toBeGreaterThan(640);
    expect(it1!.arriveAt).toBe(it1!.seconds);
    expect(it1!.arriveAt).toBeGreaterThan(500);
  });
});
