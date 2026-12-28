import { describe, expect, it } from "vitest";
import type { Place } from "../packages/application/src/index";
import { cleanAddress, cleanBusinesses, cleanName, officialForV2, unrepeated, withoutStrays, type RawBusiness } from "../tools/lugares-mezcla";

describe("limpieza de los negocios de Overture Maps", () => {
  it("nombres: sin adornos ni ciudad, y fuera lo que no es un nombre", () => {
    expect(cleanName("SMART FIT  CEDRITOS 💪")).toBe("Smart Fit Cedritos");
    expect(cleanName("Crepes & Waffles - Bogotá D.C.")).toBe("Crepes & Waffles");
    expect(cleanName("Universidad Nacional de Colombia")).toBe("Universidad Nacional de Colombia");
    expect(cleanName("Cine Colombia")).toBe("Cine Colombia");
    expect(cleanName("C.C. Santafé")).toBe("Centro Comercial Santafé");
    for (const n of ["mi casa", "3104567890", "www.algo.com", "ab", "home"]) expect(cleanName(n), n).toBeNull();
  });
  it("direcciones: solo la placa, siempre escrita igual", () => {
    expect(cleanAddress("Cl. 12 #13-30, Bogotá")).toBe("Cl. 12 #13-30");
    expect(cleanAddress("Carrera 11 10A-17")).toBe("Cra. 11 #10A-17");
    expect(cleanAddress("Ak 15 #97-40 Local 2")).toBe("Av. Cra. 15 #97-40");
    expect(cleanAddress("Cl. 38A Sur #34D-50")).toBe("Cl. 38A Sur #34D-50");
    expect(cleanAddress("Centro Comercial Andino")).toBeUndefined();
  });
  it("no entran clases que nadie visita ni datos dudosos, y los repetidos quedan una vez", () => {
    const rows: RawBusiness[] = [
      ["Smart Fit", "gym", -74.0521, 4.6868, 0.95, ""], ["Gimnasio Smart Fit", "gym", -74.0522, 4.6869, 0.8, "Ak 19 #102-20"],
      ["Juan Pérez Abogado", "attorney_or_law_firm", -74.05, 4.68, 0.99, ""], ["Bar Dudoso", "bar", -74.05, 4.68, 0.3, ""],
    ];
    expect(cleanBusinesses(rows).list).toMatchObject([{ name: "Smart Fit", category: "Gimnasio", address: "Av. Cra. 19 #102-20", trust: 9 }]);
  });
  it("una dirección que no cuadra con su punto saca el negocio", () => {
    const rows: RawBusiness[] = Array.from({ length: 16 }, (_, i): RawBusiness => [`Tienda ${"abcdefghijklmnop"[i]!.repeat(3)}`, "restaurant", -74.05 - i * 0.0002, 4.685, 0.9, `Cl. 100 #${10 + i}-20`]);
    rows.push(["Lejos", "restaurant", -74.12, 4.6, 0.9, "Cl. 100 #12-30"]);
    const r = cleanBusinesses(rows);
    expect(r.moved).toBe(1); expect(r.list.some((p) => p.name === "Lejos")).toBe(false);
  });
  it("lo oficial manda: ni copias al lado ni copias perdidas en otra parte", () => {
    const off = officialForV2([{ name: "Centro Comercial Unicentro", category: "COM-IND-TURI", position: { lat: 4.7023, lon: -74.0417 } }]);
    const x = (name: string, category: string, lat: number, trust = 7): Place => ({ name, category, trust, position: { lat, lon: -74.0417 } });
    const more = [x("Unicentro", "Restaurante", 4.7022), x("Centro Comercial Unicentro", "Centro comercial", 4.675), x("Bodytech Unicentro", "Gimnasio", 4.7024)];
    expect(unrepeated(off, withoutStrays(off, more)).map((p) => p.name)).toEqual(["Centro Comercial Unicentro", "Bodytech Unicentro"]);
  });
});
