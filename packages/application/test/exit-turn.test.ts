import { describe, expect, it } from "vitest";
import { exitTurn, transferDetail, trunkStationKey, type RideLeg } from "@transmi/application";

/** Un bus troncal que llega hacia el norte (sube la latitud) a una parada en 4.70. */
const ride = (system: RideLeg["system"] = "troncal"): RideLeg => ({
  kind: "ride", routeId: "r", shortName: "B12", longName: "", headsign: "", system,
  board: { id: "a", name: "", position: { lat: 4.69, lon: -74.1 } }, alight: { id: "b", name: "", position: { lat: 4.7, lon: -74.1 } }, stops: 3,
  waitSeconds: 0, waitKind: "estimated", departAt: 0, arriveAt: 0, rideSeconds: 0,
  line: [{ lat: 4.69, lon: -74.1 }, { lat: 4.7, lon: -74.1 }], headwaySeconds: 300, between: [], alerts: 0, lowFrequency: false,
});

describe("al bajarse, ¿izquierda o derecha?", () => {
  it("se sale por la puerta izquierda: lo que queda adelante del bus queda a la derecha", () => {
    expect(exitTurn(ride(), { lat: 4.7006, lon: -74.1 })).toBe("right");          // ~66 m hacia adelante
    expect(exitTurn(ride(), { lat: 4.6994, lon: -74.1 })).toBe("left");           // ~66 m hacia atrás
  });
  it("no lo dice si queda casi enfrente, de través o si el bus no es troncal ni dual", () => {
    expect(exitTurn(ride(), { lat: 4.70005, lon: -74.1 })).toBeNull();             // ~6 m
    expect(exitTurn(ride(), { lat: 4.7002, lon: -74.0995 })).toBeNull();           // más de través que a lo largo
    expect(exitTurn(ride("alimentador"), { lat: 4.7006, lon: -74.1 })).toBeNull();
  });
  it("el texto del trasbordo lo dice", () => {
    const t = { station: "Calle 72", boardStation: "Calle 72", fromWagon: "vagón 1", toWagon: "vagón 2", fromRoute: "B12", toRoute: "G43", meters: 70, seconds: 60, legIndex: 2 };
    expect(transferDetail({ ...t, turn: "right" })).toBe("Del vagón 1 al vagón 2 · sal a la derecha y camina 1 min (70 m) · toma el G43");
    expect(transferDetail({ ...t, toWagon: "vagón 1", turn: "left", meters: 40 })).toBe("En el vagón 1 · sal a la izquierda y camina 1 min (40 m) · toma el G43");
  });
});

describe("no sacar al usuario de TransMilenio", () => {
  it("reconoce la misma estación aunque el GTFS la escriba distinto", () => {
    expect(trunkStationKey("Campiña")).toBe(trunkStationKey("La Campiña"));
    expect(trunkStationKey("AV. 1 de mayo")).toBe(trunkStationKey("Av. 1 de Mayo"));
    expect(trunkStationKey("Castellana")).not.toBe(trunkStationKey("San Martín"));
  });
  it("si hay que salir a la calle, lo dice: se paga otro pasaje", () => {
    const t = { station: "Alcalá", boardStation: "Br. San José del Prado", fromWagon: "vagón 3", fromRoute: "D10", toRoute: "CB118", meters: 120, seconds: 100, legIndex: 2, exit: true };
    expect(transferDetail(t)).toMatch(/sales de la estación \(pagas otro pasaje\)/i);
  });
});
