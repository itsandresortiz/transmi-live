import { describe, expect, it } from "vitest";
import type { Place } from "../packages/application/src/index";
import { readFileSync } from "node:fs";
import { buildings, extraPlaces, withMall, withoutReplaced, type ExtraPlace, cleanAddress, cleanBusinesses, cleanName, officialForV2, unrepeated, withoutStrays, type RawBusiness } from "../tools/lugares-mezcla";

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
  it("nombres como los usa cada sitio: sin razón social, ni comillas, ni la clase repetida", () => {
    expect(cleanName("Motoauto Store S.A.S")).toBe("Motoauto Store");
    expect(cleanName("Colmédica Belaire - Centro Médico y Odontológico")).toBe("Colmédica Belaire");
    expect(cleanName('Hotel "El Sitio"')).toBe("Hotel El Sitio");
    expect(cleanName("Montevideo food express")).toBe("Montevideo Food Express");
    expect(cleanName("Clinica Alberto MuÑOz")).toBe("Clinica Alberto Muñoz");
    expect(cleanName("Casa")).toBeNull();
  });
  it("una marca se escribe siempre igual y se sigue encontrando como venía", () => {
    expect(cleanBusinesses([["BBC", "bar", -74.05, 4.67, 0.9, ""]]).list).toMatchObject([{ name: "Bogotá Beer Company", alt: "BBC" }]);
  });
  it("un centro comercial dudoso entra solo si sus vecinos lo nombran en la dirección", () => {
    const mall: RawBusiness = ["Plaza Prestigio", "shopping_mall", -74.055, 4.6676, 0.595, ""];
    const shop = (n: string): RawBusiness => [n, "restaurant", -74.0549, 4.6675, 0.3, "Plaza Prestigio, Kr 13 #82-49 Local 1"];
    expect(cleanBusinesses([mall, shop("Uno")]).list).toHaveLength(0);
    expect(cleanBusinesses([mall, shop("Uno"), shop("Dos")]).list.map((p) => p.name)).toEqual(["Plaza Prestigio"]);
  });
  it("los edificios salen de la dirección de al menos dos negocios juntos", () => {
    const at = (n: string, lat: number, a: string): RawBusiness => [n, "surgery", -74.0575, lat, 0.4, a];
    const rows = [at("A", 4.6698, "Edificio Country Park, Cra. 18 #84-11 Consultorio 803"), at("B", 4.6699, "Edificio Country Park, Cra. 18 #84-11 Consultorio 605"), at("C", 4.6699, "Edificio Solo, Cra. 18 #84-20")];
    expect(buildings(rows)).toMatchObject([{ name: "Edificio Country Park", address: "Cra. 18 #84-11" }]);
  });
  it("las sedes de una cadena dicen su centro comercial cuando la dirección lo dice", () => {
    const rows = Array.from({ length: 5 }, (_, i): RawBusiness => ["Smart Fit", "gym", -74.05 - (i ? 0.02 * i : 0), 4.67, 0.9, i ? "" : "Centro Comercial Andino, Cra. 11 #82-71"]);
    for (let i = 0; i < 5; i++) rows.push([`Local ${i}`, "restaurant", -74.05, 4.6701, 0.2, "Centro Comercial Andino"]);
    const list = rows.slice(0, 5).map(([name, , lon, lat]): Place => ({ name, category: "Gimnasio", position: { lat, lon } }));
    expect(withMall(list, rows).map((p) => p.name)).toEqual(["Smart Fit Andino", "Smart Fit", "Smart Fit", "Smart Fit", "Smart Fit"]);
  });
  it("lo puesto a mano reemplaza a las copias de al lado, y todo queda dentro de Bogotá", () => {
    const hand = JSON.parse(readFileSync(new URL("../tools/data/lugares-extra.json", import.meta.url), "utf8")) as ExtraPlace[];
    for (const p of extraPlaces(hand)) { expect(p.position.lat > 4.45 && p.position.lat < 4.85 && p.position.lon > -74.25 && p.position.lon < -73.98, p.name).toBe(true); expect(p).not.toHaveProperty("replaces"); }
    const copy = (name: string, lat: number): Place => ({ name, category: "Bar", position: { lat, lon: -74.0551 } });
    expect(withoutReplaced(hand, [copy("Republik", 4.6689), copy("Republik", 4.72), copy("Otro", 4.6689)])).toHaveLength(2);
  });
});
