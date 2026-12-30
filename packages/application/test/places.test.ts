import { describe, expect, it } from "vitest";
import { PlaceIndex, decodePlaces, describePoint, encodePlaces, looksLikeAddress, normalizePlace, parseCatastroGeocode, placeQueryTokens, sameSpot, type Place } from "../src/places";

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

// una ciudad pequeña de mentira: la Calle 100 sobre lat 4.685 y dos gimnasios de la misma cadena
const N = (name: string, category: string, lat: number, lon: number, address?: string, trust = 9): Place => ({ name, category, position: { lat, lon }, address, trust, weight: 0.5 });
const city: Place[] = [
  ...[0, 1, 2, 3].map((i) => N(`Oficina ${"abcd"[i]}`, "Lugar", 4.685, -74.05 - i * 0.001, `Cl. 100 #${10 + i}-20`)),
  N("Smart Fit", "Gimnasio", 4.6868, -74.0521), N("Smart Fit", "Gimnasio", 4.6506, -74.0635, "Cra. 13 #63A-61"),
  N("Smart Fit", "Gimnasio", 4.7429, -74.0849), N("Republik", "Discoteca o bar", 4.6689, -74.0551, undefined, 7), N("Republik", "Restaurante", 4.652, -74.064),
  N("Homecenter", "Almacén", 4.68, -74.12), N("Cine Colombia", "Cine", 4.6668, -74.0537), N("Cine Colombia", "Cine", 4.7628, -74.0463),
  { ...N("Centro Comercial Andino", "Centro comercial", 4.6668, -74.0535), weight: 2.4 }, N("Colegio Andino", "Colegio", 4.795, -74.0434),
  { ...N("Suba", "Localidad", 4.745, -74.085), trust: 10, weight: -0.2 }, N("Éxito", "Supermercado", 4.7483, -74.0972), N("Éxito", "Supermercado", 4.62, -74.07),
];
describe("negocios: nombre + zona, sedes y errores al escribir", () => {
  const ix = new PlaceIndex(city), center = { lat: 4.65, lon: -74.063 }, first = (q: string) => ix.search(q, center)[0];
  it("«smartfit calle 100» encuentra la sede de la Calle 100 aunque no lo diga su nombre", () => {
    for (const q of ["smartfit calle 100", "smart fit calle 100", "Smart Fit Cl 100", "smart fit 100"]) expect(first(q)?.position.lat, q).toBe(4.6868);
    expect(first("smart fit")?.position.lat).toBe(4.6506);                 // sin zona, la más cercana
  });
  it("un barrio, una localidad o un centro comercial también son zona", () => {
    expect(first("smartfit suba")?.position.lat).toBe(4.7429);
    expect(first("exito suba")?.position.lat).toBe(4.7483);
    expect(ix.search("cine colombia andino", center).map((p) => p.position.lat)).toEqual([4.6668]);
  });
  it("perdona la palabra de tipo, las palabras pegadas o separadas y una letra", () => {
    expect(first("teatro republik")?.category).toBe("Discoteca o bar");
    expect(first("home center")?.name).toBe("Homecenter");
    expect(first("republic")?.name).toBe("Republik");
    expect(first("andino")?.name).toBe("Centro Comercial Andino");
    expect(first("gimnasio")?.name).toBe("Smart Fit");
  });
  it("por tandas da lo mismo que de una vez", async () => {
    const b = await PlaceIndex.build(city, 3);
    for (const q of ["smartfit calle 100", "exito suba", "andino"]) expect(b.search(q, center)).toEqual(ix.search(q, center));
  });
  it("una sede que no está: las demás de la marca, en vez de nada; con palabras comunes, nada", () => {
    expect(ix.search("smart fit xyzw", center).some((p) => /smart fit/i.test(p.name))).toBe(true);
    expect(ix.search("centro comercial xyzw", center)).toEqual([]);
  });
  it("la versión 2 del archivo conserva clase, dirección y confianza", () => {
    const back = decodePlaces(JSON.parse(JSON.stringify(encodePlaces(city, undefined, 2))));
    expect(back).toHaveLength(city.length);
    expect(back[5]).toMatchObject({ name: "Smart Fit", category: "Gimnasio", address: "Cra. 13 #63A-61", trust: 9, weight: 0.5 });
  });
  it("reconoce el mismo sitio en dos fuentes", () => {
    const at = { lat: 4.6868, lon: -74.0521 };
    expect(sameSpot({ name: "Gimnasio Smart Fit", position: at }, { name: "Smart Fit · Carrera 19", position: { lat: 4.6872, lon: -74.0521 } })).toBe(true);
    expect(sameSpot({ name: "Smart Fit", position: at }, { name: "Smart Fit", position: { lat: 4.7, lon: -74.05 } })).toBe(false);
  });
});

it("un punto elegido en el mapa se dice con lo que tiene al lado", () => {
  const ix = new PlaceIndex(city);
  expect(describePoint(null, ix, { lat: 4.6672, lon: -74.0537 })).toMatchObject({ name: "Cerca de Centro Comercial Andino", position: { lat: 4.6672, lon: -74.0537 } });      // y no el cine, que queda más cerca
  expect(ix.nearest({ lat: 4.745, lon: -74.085 })).toBeNull();      // una localidad no es un sitio
  expect(describePoint(null, null, { lat: 4.5, lon: -74.2 }).name).toBe("Punto en el mapa");
});
