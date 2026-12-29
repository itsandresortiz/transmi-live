import { describe, expect, it, vi } from "vitest";
import { TransitNetwork } from "@transmi/domain";
import { byRouteName, routeRank } from "../src/route-order";
import { stopSign } from "../src/stop-signs";
import { TransitState } from "../src/transit-state";

describe("orden de los nombres de ruta", () => {
  const names = ["B11", "10", "2", "A60", "1", "B4", "BA900"];
  it("como los busca la gente, y el orden por puesto da lo mismo", () => {
    const want = ["1", "2", "10", "A60", "B4", "B11", "BA900"];
    expect([...names].sort(byRouteName)).toEqual(want);
    expect([...names].sort(routeRank([...names, ...names]))).toEqual(want);
  });
  it("armar los letreros de los paraderos no compara textos uno por uno (congelaba el mapa en el teléfono)", () => {
    const slow = vi.spyOn(String.prototype, "localeCompare");
    stopSign(new TransitState(), "x");
    const n = 400, stops = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `Br. Prueba ${i}`, position: { lat: 4.6 + i / 1e4, lon: -74.1 } }));
    const st = new TransitState(), net = new TransitNetwork();
    for (const s of stops) net.stops.set(s.id, s as never);
    for (const r of names) { net.routes.set(r, { id: r, shortName: r, longName: "", system: "zonal" } as never); net.shapes.set(r, [{ stopIds: [...stops.map((s) => s.id), "fin"], points: [], headsign: "", directionId: 0 } as never]); }
    st.setNetwork(net); slow.mockClear();
    expect(stopSign(st, "p7")!.badges.map((b) => b.text)).toEqual(["1", "2", "10", "+4"]);
    expect(slow).not.toHaveBeenCalled();
    slow.mockRestore();
  });
});
