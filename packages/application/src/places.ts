import type { GeoPoint } from "@transmi/domain";
import type { PlanPlace } from "./planner";
import type { TransitState } from "./transit-state";
import { trunkStations } from "./queries";

/**
 * Lugares de Bogotá para buscar a dónde ir («Centro Comercial Megacentro», «Parque Simón Bolívar», «Colegio …», «Hospital …»): el
 * nombre geográfico oficial de Catastro (UAECD, ~14.000 sitios), publicado por `tools/lugares.ts` en la rama `lugares`. La web y la
 * app lo bajan una vez y buscan en el teléfono: al instante, sin señal, sin importar tildes ni mayúsculas, y entendiendo abreviaturas
 * («CC Andino», «U Nacional», «Hosp San Ignacio»). Los más cercanos a la persona pesan un poco más.
 */

/** Clases de Catastro → cómo se dicen en la app y cuánto pesan al ordenar (los parques de barrio son miles y casi nadie los busca). */
export const PLACE_CATEGORIES: Record<string, { label: string; weight: number }> = {
  "COM-IND-TURI": { label: "Comercio y turismo", weight: 1.2 },
  EDUC: { label: "Educación", weight: 0.8 },
  SALUD: { label: "Salud", weight: 1.2 },
  CULT: { label: "Cultura", weight: 0.8 },
  TRANS: { label: "Transporte", weight: 1 },
  "DEP-REC": { label: "Parque o escenario deportivo", weight: 0 },
  "FUN-PUB": { label: "Entidad pública", weight: 0.5 },
  "SEG-JUS": { label: "Seguridad y justicia", weight: 0.5 },
  AMBI: { label: "Ambiente", weight: 0.3 },
  UNADM: { label: "Bogotá", weight: 0.3 },
};

/** Archivo publicado: `c` las clases; `l` = [nombre, clase (índice en `c`), lon×1e6, lat×1e6, nombre alternativo?]. */
export interface PlacesFile { v: 1; fecha?: string; c: string[]; l: [string, number, number, number, string?][] }

export interface Place { name: string; alt?: string; category: string; position: GeoPoint }

/** Sin tildes, en minúscula y solo letras y números. */
export function normalizePlace(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9ñ]+/g, " ").trim();
}

const STOP = new Set(["de", "la", "el", "los", "las", "del", "y", "en", "a"]);
/** Abreviaturas comunes al buscar → la palabra que viene en el nombre oficial. */
const ABBR: Record<string, string[]> = {
  cc: ["centro", "comercial"], ccial: ["comercial"], u: ["universidad"], univ: ["universidad"], uni: ["universidad"],
  hosp: ["hospital"], col: ["colegio"], cole: ["colegio"], pq: ["parque"], pque: ["parque"], biblio: ["biblioteca"],
  igl: ["iglesia"], clin: ["clinica"], est: ["estacion"], sta: ["santa"], sto: ["santo"], cra: ["carrera"], cl: ["calle"],
  ips: ["ips"], eps: ["eps"], sena: ["sena"],
};

/** Las palabras de una búsqueda (sin las de enlace y con las abreviaturas abiertas). */
export function placeQueryTokens(q: string): string[] {
  const out: string[] = [];
  for (const t of normalizePlace(q).split(" ")) {
    if (!t || STOP.has(t)) continue;
    out.push(...(ABBR[t] ?? [t]));
  }
  return out;
}

export function decodePlaces(file: unknown): Place[] {
  const f = file as Partial<PlacesFile> | null;
  if (!f || f.v !== 1 || !Array.isArray(f.c) || !Array.isArray(f.l)) return [];
  const out: Place[] = [];
  for (const row of f.l) {
    if (!Array.isArray(row) || typeof row[0] !== "string") continue;
    const lon = Number(row[2]) / 1e6, lat = Number(row[3]) / 1e6;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    out.push({ name: row[0], alt: typeof row[4] === "string" && row[4] ? row[4] : undefined, category: f.c[row[1]] ?? "", position: { lat, lon } });
  }
  return out;
}

export function encodePlaces(list: readonly Place[], fecha = new Date().toISOString()): PlacesFile {
  const c: string[] = [], idx = new Map<string, number>();
  const l: PlacesFile["l"] = list.map((p) => {
    let i = idx.get(p.category);
    if (i == null) { i = c.length; c.push(p.category); idx.set(p.category, i); }
    const row: [string, number, number, number, string?] = [p.name, i, Math.round(p.position.lon * 1e6), Math.round(p.position.lat * 1e6)];
    if (p.alt) row.push(p.alt);
    return row;
  });
  return { v: 1, fecha, c, l };
}

const M_LAT = 110_540, M_LON = 111_320 * Math.cos((4.65 * Math.PI) / 180);
const meters = (a: GeoPoint, b: GeoPoint) => Math.hypot((a.lat - b.lat) * M_LAT, (a.lon - b.lon) * M_LON);

/** Palabras de tipo al comienzo de un nombre, que la gente no escribe al buscar. */
const KINDS = ["centro comercial", "parque", "colegio", "hospital", "universidad", "museo", "estadio", "plaza", "biblioteca", "teatro", "iglesia", "clinica", "hotel", "coliseo", "portal", "estacion"];
function withoutKind(s: string): string {
  for (const k of KINDS) if (s.startsWith(k + " ")) return s.slice(k.length + 1);
  return s;
}

/** El índice para buscar (se arma una vez con el archivo). */
export class PlaceIndex {
  private readonly items: { p: Place; tokens: string[]; norm: string }[];
  constructor(places: readonly Place[]) {
    this.items = places.map((p) => {
      const norm = normalizePlace(p.alt ? `${p.name} ${p.alt}` : p.name);
      return { p, norm, tokens: norm.split(" ").filter((t) => t && !STOP.has(t)) };
    });
  }
  get size(): number { return this.items.length; }

  /** Los lugares que tienen todas las palabras buscadas (cada una al comienzo de alguna palabra del nombre), mejor puntuados primero. */
  search(query: string, near?: GeoPoint | null, limit = 6): Place[] {
    const q = placeQueryTokens(query);
    if (!q.length || q.join("").length < 2) return [];
    const nq = q.join(" ");      // ya con las abreviaturas abiertas («u nacional» → «universidad nacional»)
    const found: { p: Place; s: number }[] = [];
    for (const it of this.items) {
      let ok = true, exact = 0;
      for (const t of q) {
        let hit = false;
        for (const w of it.tokens) if (w.startsWith(t)) { hit = true; if (w === t) exact++; break; }
        if (!hit) { ok = false; break; }
      }
      if (!ok) continue;
      let s = exact * 1.5 + (PLACE_CATEGORIES[it.p.category]?.weight ?? 0);
      const bare = it.tokens.join(" ");
      if (bare.startsWith(nq)) s += 3;                          // el nombre empieza como lo escribió
      else if (bare.includes(nq)) s += 1.5;
      // «Parque Simón Bolívar» para «simon bolivar», «Centro Comercial Titán Plaza» para «titan plaza»: el nombre sin la palabra de tipo
      if (withoutKind(bare) === nq) s += 2.5;
      s -= Math.max(0, it.tokens.length - q.length) * 0.12;      // nombres cortos y precisos antes que «Parque Urb … Etapa II Sector 3»
      if (near) s -= Math.min(2.5, meters(near, it.p.position) / 4000);
      found.push({ p: it.p, s });
    }
    found.sort((a, b) => b.s - a.s);
    // sin repetir el mismo nombre en el mismo sitio (sedes del mismo colegio sí, si quedan lejos)
    const out: Place[] = [];
    for (const f of found) {
      if (out.some((o) => o.name === f.p.name && meters(o.position, f.p.position) < 300)) continue;
      out.push(f.p);
      if (out.length >= limit) break;
    }
    return out;
  }
}

/** La estación de TransMilenio más cercana a un punto (a pie, en línea recta), si queda a menos de `maxM` metros. */
export function nearestTrunkStation(state: TransitState, p: GeoPoint, maxM = 900): { name: string; meters: number } | null {
  let best: { name: string; meters: number } | null = null;
  for (const st of stationsOf(state)) {
    const d = meters(p, st.position);
    if (d <= maxM && (!best || d < best.meters)) best = { name: st.title, meters: Math.round(d / 10) * 10 };
  }
  return best;
}
let stationsCache: { net: unknown; list: { title: string; position: GeoPoint }[] } | null = null;
function stationsOf(state: TransitState): { title: string; position: GeoPoint }[] {
  if (stationsCache?.net === state.network) return stationsCache.list;
  const list = trunkStations(state).filter((s) => s.stops.length).map((s) => ({
    title: s.title,
    position: { lat: s.stops.reduce((a, x) => a + x.position.lat, 0) / s.stops.length, lon: s.stops.reduce((a, x) => a + x.position.lon, 0) / s.stops.length },
  }));
  stationsCache = { net: state.network, list };
  return list;
}

/** Un lugar como destino de «Cómo llegar», con una línea que dice qué es y la estación de TransMilenio más cercana. */
export function placeToPlan(state: TransitState | null, p: Place): PlanPlace {
  const label = PLACE_CATEGORIES[p.category]?.label ?? "Lugar";
  const st = state ? nearestTrunkStation(state, p.position) : null;
  return { name: p.name, position: p.position, detail: st ? `${label} · a ${st.meters} m de ${st.name}` : label };
}

/** ¿Lo escrito parece una dirección de Bogotá («Calle 72 # 10-34», «Cra 7 45 20», «AK 68 13 50»)? */
export function looksLikeAddress(q: string): boolean {
  const t = q.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  // vía + número de la vía (con letra, «bis», «sur»…) + separador (espacio, «#», «no.») + número de la placa
  return /^(?:(?:avenida|av)\.?\s+(?:calle|carrera|cra|kr)\s*|calle|cll?|cl|carrera|cra|kra?|kr|cr|avenida|av|ak|ac|diagonal|dg|diag|transversal|tv|trans|tr)\.?\s*\d+[a-z]?(?:\s*bis)?(?:\s*[a-z])?(?:\s+(?:sur|este))?(?:\s*(?:#|no\.?|n°)\s*|\s+)\d+/.test(t);
}

/** La respuesta del buscador de direcciones de Catastro → un destino (o `null` si no encontró). */
export function parseCatastroGeocode(j: unknown): PlanPlace | null {
  const d = (j as { response?: { success?: boolean; data?: Record<string, unknown> } } | null)?.response;
  if (!d?.success || !d.data) return null;
  const lat = Number(d.data.latitude), lon = Number(d.data.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !lat || !lon) return null;
  const dir = String(d.data.dirtrad ?? d.data.diraprox ?? d.data.poi ?? "").trim();
  if (!dir) return null;
  const barrio = [d.data.nomupz, d.data.localidad].filter((x) => typeof x === "string" && x).map((x) => titleCase(String(x)));
  return { name: dir, position: { lat, lon }, detail: ["Dirección", ...new Set(barrio)].join(" · ") };
}
function titleCase(s: string): string { return s.toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase()); }
