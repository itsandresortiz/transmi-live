import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Guiar con el teléfono bloqueado depende de la configuración de la app: si falta una de estas piezas no se nota al compilar, solo deja de
 *  funcionar al apagar la pantalla (o la tienda pide explicaciones por un permiso que no se usa). */
const app = JSON.parse(readFileSync(new URL("../apps/mobile/app.json", import.meta.url), "utf8")).expo;
const names: string[] = app.plugins.map((p: string | [string]) => (Array.isArray(p) ? p[0] : p));
const location = app.plugins.find((p: unknown) => Array.isArray(p) && p[0] === "expo-location")[1];

describe("guía con el teléfono bloqueado", () => {
  it("enciende la ubicación en segundo plano en iPhone y el aviso fijo en Android", () => {
    expect(location.isIosBackgroundLocationEnabled).toBe(true);
    expect(location.isAndroidForegroundServiceEnabled).toBe(true);
  });
  it("no pide el permiso «Siempre»", () => {
    expect(location.isAndroidBackgroundLocationEnabled).toBeFalsy();
    expect(JSON.stringify(app)).not.toContain("ACCESS_BACKGROUND_LOCATION");
  });
  it("los ajustes propios van antes que expo-location (se aplican del último al primero)", () => {
    expect(names.indexOf("./plugins/ios-solo-ubicacion")).toBe(0);
    expect(names.indexOf("./plugins/android-icono-viaje")).toBeLessThan(names.indexOf("expo-location"));
    expect(names.indexOf("./plugins/android-icono-viaje")).toBeGreaterThan(-1);
  });
});
