import { describe, expect, it } from "vitest";
import { TransitNetwork } from "@transmi/domain";
import { TransitState, dayWord, nextService, nextServiceText, noBusText, passHeadsign } from "@transmi/application";

const at = (iso: string) => Date.parse(`${iso}-05:00`);
const H = 3600;
// C50: solo lunes a viernes de 4:30 a 8 p. m. (sale 10 min antes del inicio); 8: todos los días de 5 a. m. a 11 p. m.
function setup() {
  const s = new TransitState(), net = new TransitNetwork();
  for (const id of ["C50", "8"]) net.routes.set(id, { id, shortName: id, longName: "", system: "troncal" });
  net.shapes.set("C50", [{ routeId: "C50", direction: "0", headsign: "PORTAL SUBA", points: [], stopIds: ["A", "B", "C"] }]);
  s.setNetwork(net);
  const wk = [16.5 * H - 600, 3600, 2.5 * H], all = [5 * H, 18 * H];      // diferencias entre salidas
  s.departures.load({ v: 2, routes: { C50: { "0": { stops: ["A", "B", "C"], off: [0, 600, 1200], wk } }, "8": { "0": { stops: ["A", "X", "C"], off: [0, 300, 900], wk: all, sa: all, su: all } } } });
  s.serviceEnds.load({ v: 2, dates: { "20260112": "su" }, routes: {} });
  return s;
}
const say = (iso: string, stops = ["B"], routes?: string[]) => { const s = setup(), t = at(iso); return nextServiceText(s, nextService(s, stops, t, routes), t / 1000); };

describe("cuándo vuelve a pasar un bus", () => {
  it("un sábado dice que hoy no hay servicio y que vuelve el lunes", () => {
    expect(say("2025-12-27T16:20:00")).toEqual({ title: "Hoy no hay servicio", detail: "Vuelve el lunes a las 4:30 p. m. (ruta C50), según el horario.", short: "Hoy no hay servicio · vuelve el lunes a las 4:30 p. m." });
  });
  it("salta un lunes festivo", () => expect(say("2026-01-10T12:00:00")!.short).toBe("Hoy no hay servicio · vuelve el martes a las 4:30 p. m."));
  it("antes de empezar, dice a qué hora pasa hoy; cerca, en cuántos minutos", () => {
    expect(say("2026-01-14T09:00:00")).toMatchObject({ title: "Próximo a las 4:30 p. m.", detail: "Ruta C50, según el horario. Aún no se ve ningún bus en camino." });
    expect(say("2026-01-14T16:10:00")!.detail).toBe("Ruta C50, según el horario (en 20 min). Aún no se ve ningún bus en camino.");
  });
  it("cuando ya pasó el último, cuándo vuelve", () => {
    expect(say("2026-01-14T21:00:00")).toMatchObject({ title: "Ya no pasan más buses hoy", detail: "El próximo pasa mañana a las 4:30 p. m. (ruta C50), según el horario." });
    expect(say("2026-01-16T21:00:00")!.short).toBe("Ya no pasan más buses hoy · vuelve el lunes a las 4:30 p. m.");
  });
  it("de madrugada, el día de la frase es el del calendario", () => {
    expect(say("2026-01-15T01:00:00")!.short).toBe("Ahora no hay servicio · vuelve hoy a las 4:30 p. m.");
    expect(dayWord(at("2026-01-19T05:00:00") / 1000, at("2026-01-18T01:00:00") / 1000)).toBe("mañana");
  });
  it("con varias rutas manda la que pasa primero, y se puede pedir una sola", () => {
    expect(say("2025-12-27T16:20:00", ["A"])!.title).toBe("Próximo a las 11:00 p. m.");
    expect(say("2025-12-27T16:20:00", ["A"], ["C50"])!.title).toBe("Hoy no hay servicio");
  });
  it("sin datos en vivo lo dice, con la hora programada; sin horario, solo que no viene ninguno", () => {
    const s = setup(), down = { title: "Sin datos en vivo por ahora", detail: "TransMilenio no envía ubicaciones." };
    expect(noBusText(s, ["B"], at("2026-01-14T16:10:00"), down)).toEqual({ title: down.title, detail: `${down.detail} Según el horario, el próximo pasa a las 4:30 p. m.`, short: "C50 a las 4:30 p. m., según el horario" });
    expect(noBusText(s, ["B"], at("2025-12-27T16:20:00"), down).title).toBe("Hoy no hay servicio");
    expect(noBusText(s, ["Z"], 0).title).toBe("Ningún bus viene ahora");
  });
  it("sabe hacia dónde va", () => { const s = setup(); expect(passHeadsign(s, nextService(s, ["B"], at("2026-01-14T09:00:00"))!.passes[0]!)).toBe("Portal Suba"); });
  it("si no se conoce el horario no inventa", () => { expect(say("2026-01-14T09:00:00", ["Z"])).toBeNull(); expect(nextService(new TransitState(), ["A"], 0)).toBeNull(); });
});
