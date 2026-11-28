/**
 * Lugares de Bogotá para el buscador de destinos: el «Nombre geográfico» de Catastro (UAECD; servicio público de mapas de Catastro
 * Bogotá, el mismo que usan los mapas de la ciudad), ~14.000 sitios con nombre y clase (comercio y turismo, educación, salud, cultura,
 * transporte, parques, entidades públicas…). Se baja de a 1.000 y se publica en la rama `lugares` como `lugares.json` (formato de
 * `encodePlaces`). Corre en GitHub (workflow «Árboles y edificios para el mapa 3D»). Uso: npx tsx tools/lugares.ts <carpeta>
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encodePlaces, type Place } from "@transmi/application";

const OUT = process.argv[2] ?? "dist-lugares";
const LAYER = "https://serviciosgis.catastrobogota.gov.co/arcgis/rest/services/Mapa_Referencia/Mapa_Referencia/MapServer/2";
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
}

if (process.argv[1]?.endsWith("lugares.ts")) main().catch((e) => { console.error(e); process.exit(1); });
