import { expect, it } from "vitest";
import { stopParts, transferDetail, transferNext, type TransferPoint } from "../src/index";

it("dónde te bajas y qué sigue, sin repetir la estación", () => {
  expect(stopParts("Av. Suba - Calle 116 · vagón 2")).toEqual({ station: "Av. Suba - Calle 116", wagon: "Vagón 2" });
  expect(stopParts("Br. Bella Suiza")).toEqual({ station: "Br. Bella Suiza", wagon: "" });
  const t = { station: "Calle 72", boardStation: "Calle 72", fromWagon: "vagón 2", toWagon: "vagón 1", fromRoute: "H17", toRoute: "G30", meters: 70, seconds: 60, turn: "right", legIndex: 2 } as TransferPoint;
  expect(transferNext(t)).toBe("Toma el G30");
  expect(transferDetail(t, false)).toBe("Del vagón 2 al vagón 1 · sal a la derecha y camina 1 min (70 m)");
  expect(transferDetail({ ...t, fromWagon: undefined, toWagon: undefined, turn: undefined, meters: 0, same: true }, false)).toBe("En la misma parada");
  expect(transferNext({ ...t, boardStation: "NQS - Calle 75" })).toBe("Trasbordo en Calle 72 → NQS - Calle 75");
});
