import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { TransitState, TravelTimes } from "@transmi/application";
import { buildNetwork, type NetworkDto } from "@transmi/infrastructure";
import { APPROVED_STOP_FIXES, BEFORE_POLICY, LEARNINGS, stopFixApproved, stopFixKey, learningDoc, learningOn } from "../tools/learning-registry";

// Que nada experimental llegue a los usuarios por accidente.
const files = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return f === "node_modules" || f === "dist" || f === "test" ? [] : statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : []; });
const code = ["packages/application/src", "packages/domain/src", "packages/infrastructure/src", "apps/web/src", "apps/mobile/src", "apps/mobile/app", "tools"].flatMap(files)
  .filter((f) => f !== "tools/learning-registry.ts").map((f) => [f, readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, "$1")] as const);

describe("registro de aprendizajes", () => {
  it("lo activo tiene evidencia y el sí del dueño con fecha; lo demás no figura como aprobado", () => {
    expect(new Set(LEARNINGS.map((l) => l.id)).size).toBe(LEARNINGS.length);
    for (const l of LEARNINGS) {
      expect(l.evidence.length, l.id).toBeGreaterThan(10);
      if (l.state === "activo") expect(l.approved, l.id).toMatch(["tiempos-por-tramo", "correccion-por-franja"].includes(l.id) ? /^Anterior al registro/ : /^Dueño, \d{4}-\d\d-\d\d$/); else expect(l.approved, l.id).toBeUndefined();
    }
    expect(() => learningOn("no-existe")).toThrow();
  });
  it("nada nuevo es activo sin su lista de comprobaciones completa", () => {
    expect(BEFORE_POLICY).toEqual(["tiempos-por-tramo", "correccion-por-franja"]);
    for (const l of LEARNINGS.filter((x) => x.state === "activo" && !BEFORE_POLICY.includes(x.id))) {
      expect(l.checks?.length, l.id).toBeGreaterThan(0);
      for (const c of l.checks!) expect(c.done, `${l.id}: ${c.what}`).toMatch(/^\d{4}-\d\d-\d\d · .{10,}/);
    }
  });
  it("orden de paradas: cada corrección espera su propio sí", () => {
    const f = { kind: "add", route: "H15", stop: "c57", anchor: "c63", where: "after", next: "c53", why: "", evidence: { buses: 900, days: 30, share: 1 } } as const;
    expect(stopFixApproved(f, {})).toBe(false);
    const ok = { [stopFixKey(f)]: "Dueño, 2027-01-01 · visto en la estación" };
    expect(stopFixApproved(f, ok)).toBe(true);
    expect(stopFixApproved({ ...f, next: "c45" }, ok)).toBe(false);       // cambió una vecina: es otra corrección
    expect(stopFixApproved({ ...f, route: "H20" }, ok)).toBe(false);
    for (const [k, v] of Object.entries(APPROVED_STOP_FIXES)) expect(v, k).toMatch(/^Dueño, \d{4}-\d\d-\d\d · .{10,}/);
  });
  it("trasbordos: aunque lleguen muchos viajes en la red, la app no los usa sin `transfersOn: true`", () => {
    const stop = (id: string) => ({ id, code: "", name: id, lat: 4.7, lon: -74.1 });
    const dto = { routes: [], stops: [stop("x"), stop("y")], headsigns: {}, shapes: [], transfers: [{ a: "x", b: "y", n: 500, w: 90, r: 500, l: 0 }] } as unknown as NetworkDto;
    expect(buildNetwork(dto).learnedTransfers.size).toBe(0);
    expect(buildNetwork({ ...dto, transfersOn: true }).learnedTransfers.size).toBe(1);
  });
  it("las llaves de los programas salen del registro, no de un true escrito a mano", () => {
    for (const [f, src] of code) for (const m of src.matchAll(/const [A-Z_]*USE\s*=\s*([^;]+);/g)) expect(m[1], f).toMatch(/^learningOn\("/);
  });
  it("lo que está en prueba solo lo usan sus propios archivos", () => {
    for (const l of LEARNINGS) for (const s of l.symbols ?? []) {
      const uses = code.filter(([, src]) => new RegExp(`\\b${s}\\b`).test(src)).map(([f]) => f);
      expect(uses.length, `${s} ya no existe: actualizar el registro`).toBeGreaterThan(0);
      if (l.state !== "activo") expect(uses.filter((f) => !l.only!.some((o) => f.startsWith(o))), `${l.id} · ${s}`).toEqual([]);
    }
  });
  it("la app no usa un archivo aprendido que no diga `use: true`", () => {
    const s = new TransitState(), r = { "R|0": { "wk|1": [100, 50] } };
    s.hopProfile.load({ v: 1, updated: "", r });
    expect(s.hopProfile.apply).toBe(false);
    s.signalWaits.loadFootprints({ s: { "-74.1,4.7|wk|1|N": [120, 0, 60, 9, 200] } });
    expect(s.signalWaits.size).toBe(0);
    expect(new TravelTimes().apply).toBe(learningOn("tiempos-por-telefono"));
  });
  it("los buses compartidos siguen apagados en las dos apps mientras sean hipótesis", () => {
    if (!learningOn("buses-compartidos")) for (const f of ["apps/mobile/src/config.ts", "apps/web/src/config.ts"]) expect(readFileSync(f, "utf8"), f).toMatch(/sharedRidesUrl: null/);
  });
  it("docs/APRENDIZAJES.md está al día", () => expect(readFileSync("docs/APRENDIZAJES.md", "utf8")).toBe(learningDoc()));
});
