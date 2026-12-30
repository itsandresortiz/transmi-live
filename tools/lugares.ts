/**
 * Lugares de Bogotá para el buscador de destinos: el «Nombre geográfico» de Catastro (UAECD; servicio público de mapas de Catastro
 * Bogotá, el mismo que usan los mapas de la ciudad), ~14.000 sitios con nombre y clase (comercio y turismo, educación, salud, cultura,
 * transporte, parques, entidades públicas…). Se baja de a 1.000 y se publica en la rama `lugares` como `lugares.json` (formato de
 * `encodePlaces`), que es el que leen las apps hasta la 1.1.3.
 * Con el segundo argumento escribe además `lugares2.json.gz` (versión 2): lo mismo, más los barrios y localidades oficiales y los negocios
 * de Overture Maps (`tools/negocios.py`, limpiados en `tools/lugares-mezcla.ts`).
 * Corre en GitHub (workflow «Lugares para el buscador»). Uso: npx tsx tools/lugares.ts <carpeta> [negocios.json]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { encodePlaces, type Place } from "@transmi/application";
import { buildings, cleanBusinesses, extraPlaces, withMall, withoutReplaced, type ExtraPlace, officialForV2, unrepeated, withoutStrays, type RawBusiness } from "./lugares-mezcla";

const OUT = process.argv[2] ?? "dist-lugares";
const GIS = "https://serviciosgis.catastrobogota.gov.co/arcgis/rest/services", LAYER = `${GIS}/Mapa_Referencia/Mapa_Referencia/MapServer/2`;
export const PLACES_ATTRIBUTION = "Lugares: Catastro Bogotá (UAECD) · IDECA";

async function getJson(url: string): Promise<unknown> {
  let err: unknown = null;
  for (let k = 0; k < 6; k++) {
    if (k) await new Promise((r) => setTimeout(r, 2000 * 2 ** k));
    try {
      const r = await fetch(url, { headers: { "User-Agent": "transmi-live (datos abiertos)" } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json() as { error?: { message?: string } };
      if (j.error) throw new Error(j.error.message ?? "error del servicio");
      return j;
    } catch (e) { err = e; }
  }
  throw new Error(`${url}: ${err instanceof Error ? err.message : String(err)}`);
}

/** Nombres en mayúsculas sostenidas o con espacios de más → como se escriben («PARQUE EL TUNAL» → «Parque El Tunal»). */
export function tidyName(s: string): string {
  const t = s.replace(/\s+/g, " ").trim();
  if (t && t === t.toUpperCase() && /[A-ZÁÉÍÓÚÑ]{3}/.test(t)) return t.toLowerCase().replace(/(^|[\s(-])\S/g, (m) => m.toUpperCase());
  return t;
}

/** Barrios (sectores catastrales urbanos y unidades de planeamiento) y localidades, con un punto en su centro: para «dollarcity kennedy» y
 *  para poder ir a «Cedritos». */
export async function areas(): Promise<Place[]> {
  const out: Place[] = [];
  for (const [layer, field, category, code] of [["Mapa_Referencia/Mapa_Referencia/MapServer/37", "SCANOMBRE", "Barrio", "SCACODIGO"], ["ordenamientoterritorial/unidadplaneamientozonal/MapServer/0", "NOMBRE", "Barrio", ""], ["Mapa_Referencia/Mapa_Referencia/MapServer/48", "LOCNOMBRE", "Localidad", ""]] as const) {
    for (let from = 0; ; from += 1000) {
      const q = new URLSearchParams({ where: "1=1", outFields: code ? `${field},${code}` : field, outSR: "4326", maxAllowableOffset: "0.001", geometryPrecision: "5", resultOffset: String(from), resultRecordCount: "1000", f: "json" });
      const j = (await getJson(`${GIS}/${layer}/query?${q}`)) as { exceededTransferLimit?: boolean; features?: { attributes: Record<string, unknown>; geometry?: { rings?: [number, number][][] } }[] };
      for (const f of j.features ?? []) {
        if (code && !String(f.attributes[code]).startsWith("00")) continue;      // los que no empiezan por 00 son veredas
        const ring = f.geometry?.rings?.[0] ?? [], name = tidyName(String(f.attributes[field] ?? "")).replace(/^Candelaria$/, "La Candelaria");
        if (!name || ring.length < 3) continue;
        const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
        const position = { lon: (Math.min(...xs) + Math.max(...xs)) / 2, lat: (Math.min(...ys) + Math.max(...ys)) / 2 };
        if (out.some((o) => o.category === category && o.name === name && Math.abs(o.position.lat - position.lat) + Math.abs(o.position.lon - position.lon) < 0.015)) continue;
        out.push({ name, category, weight: -0.2, trust: 10, position });
      }
      if (!j.exceededTransferLimit) break;
    }
  }
  if (out.length < 500) throw new Error(`muy pocos barrios (${out.length}): no se publica`);
  return out;
}

async function main() {
  const ids = (await getJson(`${LAYER}/query?where=1%3D1&returnIdsOnly=true&f=json`)) as { objectIds?: number[] };
  const all = (ids.objectIds ?? []).sort((a, b) => a - b);
  if (all.length < 1000) throw new Error(`muy pocos lugares (${all.length}): no se publica`);
  console.log("lugares:", all.length);
  const places: Place[] = [];
  for (let i = 0; i < all.length; i += 500) {
    const chunk = all.slice(i, i + 500);
    const q = new URLSearchParams({ objectIds: chunk.join(","), outFields: "NGENOMBRE,NGECLASIFI,NGENALTERN", outSR: "4326", f: "json" });
    const j = (await getJson(`${LAYER}/query?${q}`)) as { features?: { attributes: Record<string, unknown>; geometry?: { x?: number; y?: number } }[] };
    for (const f of j.features ?? []) {
      const name = tidyName(String(f.attributes.NGENOMBRE ?? "")), x = Number(f.geometry?.x), y = Number(f.geometry?.y);
      if (!name || !Number.isFinite(x) || !Number.isFinite(y) || y < 3.7 || y > 5 || x < -74.6 || x > -73.8) continue;
      const alt = f.attributes.NGENALTERN ? tidyName(String(f.attributes.NGENALTERN)) : undefined;
      places.push({ name, alt: alt && alt !== name ? alt : undefined, category: String(f.attributes.NGECLASIFI ?? ""), position: { lat: y, lon: x } });
    }
    if ((i / 500) % 6 === 0) console.log(`  ${Math.min(i + 500, all.length)}/${all.length}`);
  }
  mkdirSync(OUT, { recursive: true });
  const txt = JSON.stringify({ ...encodePlaces(places), fuente: PLACES_ATTRIBUTION });
  writeFileSync(join(OUT, "lugares.json"), txt);
  console.log(`${places.length} lugares (${(txt.length / 1e6).toFixed(2)} MB) → ${OUT}`);
  if (!process.argv[3]) return;
  const raw = JSON.parse(readFileSync(process.argv[3], "utf8")) as { version: string; l: RawBusiness[] };
  const { list, moved } = cleanBusinesses(raw.l), official = officialForV2(places), zones = await areas();
  const byHand = JSON.parse(readFileSync(new URL("./data/lugares-extra.json", import.meta.url), "utf8")) as ExtraPlace[], extra = extraPlaces(byHand), blocks = buildings(raw.l);
  const merged = [...zones, ...unrepeated([...extra, ...official], [...withoutReplaced(byHand, withMall(withoutStrays(official, list), raw.l)), ...blocks])];
  const gz = gzipSync(JSON.stringify({ ...encodePlaces(merged, undefined, 2), fuente: `${PLACES_ATTRIBUTION} · Overture Maps Foundation ${raw.version}` }), { level: 9 });
  writeFileSync(join(OUT, "lugares2.json.gz"), gz);
  console.log(`versión 2: ${merged.length} (${zones.length} barrios, ${list.length} negocios limpios, ${blocks.length} edificios, ${extra.length} a mano, ${moved} descartados porque la dirección no cuadra) ${(gz.length / 1e6).toFixed(2)} MB`);
}

if (process.argv[1]?.endsWith("lugares.ts")) main().catch((e) => { console.error(e); process.exit(1); });
