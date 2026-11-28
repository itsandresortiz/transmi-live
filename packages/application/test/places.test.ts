import { describe, expect, it } from "vitest";
import { PlaceIndex, decodePlaces, encodePlaces, looksLikeAddress, normalizePlace, parseCatastroGeocode, placeQueryTokens, type Place } from "../src/places";

const P = (name: string, category: string, lat = 4.65, lon = -74.06): Place => ({ name, category, position: { lat, lon } });
const idx = new PlaceIndex([
  P("Universidad Pedagógica Nacional", "EDUC"), P("Universidad Nacional de Colombia", "EDUC", 4.638, -74.084),
  P("Parque Simón Bolívar", "DEP-REC"), P("Escultura El genio, Simón Bolívar", "CULT"),
  P("Centro Comercial Andino", "COM-IND-TURI"), P("Hotel Restaurante Andino Real", "COM-IND-TURI"),
  P("Bodytech Titan Plaza", "COM-IND-TURI"), P("Centro Comercial Titán Plaza", "COM-IND-TURI"),
  P("Plaza de Bolívar", "CULT"),
]);

describe("buscador de lugares", () => {
  it("sin tildes, mayúsculas ni palabras de enlace, y con abreviaturas", () => {
    expect(normalizePlace("Plaza de Bolívar")).toBe("plaza de bolivar");
    expect(placeQueryTokens("CC Andino")).toEqual(["centro", "comercial", "andino"]);
    expect(placeQueryTokens("u de los andes")).toEqual(["universidad", "andes"]);
  });
  it("lo que la gente escribe sale primero", () => {
    expect(idx.search("cc andino")[0]!.name).toBe("Centro Comercial Andino");
    expect(idx.search("u nacional")[0]!.name).toBe("Universidad Nacional de Colombia");
    expect(idx.search("simon bolivar")[0]!.name).toBe("Parque Simón Bolívar");
    expect(idx.search("titan plaza")[0]!.name).toBe("Centro Comercial Titán Plaza");
    expect(idx.search("plaza de bolivar")[0]!.name).toBe("Plaza de Bolívar");
    expect(idx.search("xyz")).toEqual([]);
  });
  it("el archivo se codifica y decodifica igual", () => {
    const list = [P("Museo del Oro", "CULT", 4.6018, -74.0721), { ...P("Movistar Arena", "FUN-PUB"), alt: "Coliseo El Campín" }];
    const back = decodePlaces(JSON.parse(JSON.stringify(encodePlaces(list))));
    expect(back).toHaveLength(2);
    expect(back[0]!.name).toBe("Museo del Oro"); expect(back[0]!.position.lat).toBeCloseTo(4.6018, 6);
    expect(back[1]!.alt).toBe("Coliseo El Campín");
    expect(decodePlaces({ v: 2 })).toEqual([]);
  });
  it("reconoce direcciones y lee la respuesta de Catastro", () => {
    for (const a of ["Calle 72 # 10-34", "cra 7 45 20", "AK 68 13-50", "Diagonal 40A sur 20 15", "Av. Calle 26 # 69-76"]) expect(looksLikeAddress(a), a).toBe(true);
    for (const a of ["Plaza de Bolívar", "calle 72", "Centro Comercial Andino"]) expect(looksLikeAddress(a), a).toBe(false);
    const p = parseCatastroGeocode({ response: { success: true, data: { latitude: "4.6567", longitude: "-74.0577", dirtrad: "CL 72 10 34", nomupz: "Chapinero", localidad: "CHAPINERO" } } });
    expect(p).toMatchObject({ name: "CL 72 10 34", detail: "Dirección · Chapinero" });
    expect(parseCatastroGeocode({ response: { success: false } })).toBeNull();
  });
});
