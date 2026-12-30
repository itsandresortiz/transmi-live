import type { GeoPoint } from "@transmi/domain";
import type { PlanPlace } from "./planner";
import type { TransitState } from "./transit-state";
import { trunkStations } from "./queries";

/**
 * Lugares de Bogotá para buscar a dónde ir («Centro Comercial Megacentro», «Parque Simón Bolívar», «Colegio …», «Hospital …»): el
 * nombre geográfico oficial de Catastro (UAECD, ~14.000 sitios), publicado por `tools/lugares.ts` en la rama `lugares`. La web y la
 * app lo bajan una vez y buscan en el teléfono: al instante, sin señal, sin importar tildes ni mayúsculas, y entendiendo abreviaturas
 * («CC Andino», «U Nacional», «Hosp San Ignacio»). Los más cercanos a la persona pesan un poco más.
 *
 * Desde 2026-12-28 la lista trae además negocios y sitios de Overture Maps (abierta; `tools/negocios.py`), con su dirección. Con miles de
 * sedes de la misma marca, el buscador entiende la zona («smart fit calle 100», «crepes gran estación»), palabras pegadas o separadas
 * («smartfit», «home center»), una letra equivocada, y la palabra de tipo es una ayuda, no una condición («teatro republik»).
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

/** Archivo publicado: `c` las clases; `l` = [nombre, clase (índice en `c`), lon×1e6, lat×1e6, nombre alternativo?, dirección?, confianza 0–10?].
 *  La versión 2 (`lugares2.json.gz`) trae cada clase como [etiqueta, peso], así se pueden agregar clases sin versión nueva de la app. */
export interface PlacesFile { v: 1 | 2; fecha?: string; c: (string | [string, number])[]; l: PlaceRow[] }
type PlaceRow = [string, number, number, number, string?, string?, number?];

export interface Place {
  name: string; alt?: string; category: string; position: GeoPoint;
  /** Dirección escrita («Cl. 140 #12-54»), para distinguir sedes. */
  address?: string;
  /** Qué tan seguro es que exista y esté ahí, de 0 a 10 (lo oficial, 10). */
  trust?: number;
  /** Solo en la versión 2: cuánto pesa su clase (`category` es la etiqueta que se muestra). */
  weight?: number;
}

/** Sin tildes, en minúscula y solo letras y números. */
export function normalizePlace(s: string): string {
  // la mayoría de los nombres no trae tildes: quitarlas es lo lento en el teléfono y se salta
  // eslint-disable-next-line no-control-regex
  return (/^[\x00-\x7f]*$/.test(s) ? s : s.normalize("NFD").replace(/[̀-ͯ]/g, "")).toLowerCase().replace(/[^a-z0-9ñ]+/g, " ").trim();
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
  if (!f || (f.v !== 1 && f.v !== 2) || !Array.isArray(f.c) || !Array.isArray(f.l)) return [];
  const out: Place[] = [], text = (x: unknown) => (typeof x === "string" && x ? x : undefined);
  for (const row of f.l) {
    if (!Array.isArray(row) || typeof row[0] !== "string") continue;
    const lon = Number(row[2]) / 1e6, lat = Number(row[3]) / 1e6;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const c = f.c[row[1]], p: Place = { name: row[0], alt: text(row[4]), category: (Array.isArray(c) ? c[0] : c) ?? "", position: { lat, lon } };
    if (Array.isArray(c)) p.weight = Number(c[1]) || 0;
    if (text(row[5])) p.address = row[5];
    if (typeof row[6] === "number") p.trust = row[6];
    out.push(p);
  }
  return out;
}

export function encodePlaces(list: readonly Place[], fecha = new Date().toISOString(), v: 1 | 2 = 1): PlacesFile {
  const c: PlacesFile["c"] = [], idx = new Map<string, number>();
  const l = list.map((p): PlaceRow => {
    let i = idx.get(p.category);
    if (i == null) { i = c.length; c.push(v === 2 ? [p.category, p.weight ?? 0] : p.category); idx.set(p.category, i); }
    const row: PlaceRow = [p.name, i, Math.round(p.position.lon * 1e6), Math.round(p.position.lat * 1e6)];
    if (v === 2) row.push(p.alt ?? "", p.address ?? "", p.trust ?? 10);
    else if (p.alt) row.push(p.alt);
    return row;
  });
  return { v, fecha, c, l };
}

const M_LAT = 110_540, M_LON = 111_320 * Math.cos((4.65 * Math.PI) / 180);
const meters = (a: GeoPoint, b: GeoPoint) => Math.hypot((a.lat - b.lat) * M_LAT, (a.lon - b.lon) * M_LON);

/** Palabras de tipo al comienzo de un nombre, que la gente no escribe al buscar (o escribe aunque el nombre no la traiga). */
const KINDS = ["centro comercial", "parque", "colegio", "hospital", "universidad", "museo", "estadio", "plaza", "biblioteca", "teatro", "iglesia", "clinica", "hotel", "coliseo", "portal", "estacion",
  "restaurante", "bar", "discoteca", "gimnasio", "cafe", "tienda", "almacen", "supermercado", "drogueria", "farmacia", "banco", "cine", "auditorio", "edificio", "panaderia", "local"];
const KIND_WORDS = new Set(KINDS.flatMap((k) => k.split(" ")));
function withoutKind(s: string): string {
  for (const k of KINDS) if (s.startsWith(k + " ")) return s.slice(k.length + 1);
  return s;
}

const STREET = /(?:^|\s)(avenida calle|av calle|ac|calle|cll|cl|avenida carrera|av carrera|av cra|av kr|ak|carrera|cra|kra|kr|cr|diagonal|diag|dg|transversal|transv|trans|tv|tr)\s*(\d{1,3})\s?([a-h](?=\s|$))?(\s?bis)?(\s?sur(?=\s|$))?/;
/** La vía que nombra un texto ya normalizado: «smart fit calle 100» → `c100`; «Av. Calle 26 # 69-76» → `c26`; «cra 7» → `k7`. */
export function streetIn(norm: string): { key: string; start: number; end: number } | null {
  const m = STREET.exec(norm);
  if (!m) return null;
  const w = m[1]!, t = /^(d)/.test(w) ? "d" : /^t/.test(w) ? "t" : /calle|^ac$|^cl/.test(w) ? "c" : "k";
  return { key: `${t}${m[2]}${m[5] ? "s" : ""}`, start: m.index, end: m.index + m[0].length };
}

/** ¿A una letra (o a dos, si la palabra es larga) del comienzo de `word`? Cuenta letras cambiadas, de más, de menos y dos volteadas. */
function almost(t: string, word: string, max: number): boolean {
  if (word.length < t.length - max || t[0] !== word[0]) return false;
  const w = word.slice(0, t.length + max);
  let prev2: number[] = [], prev = Array.from({ length: w.length + 1 }, (_, j) => j);
  for (let i = 1; i <= t.length; i++) {
    const row = [i]; let low = i;
    for (let j = 1; j <= w.length; j++) {
      let d = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (t[i - 1] === w[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && t[i - 1] === w[j - 2] && t[i - 2] === w[j - 1]) d = Math.min(d, prev2[j - 2]! + 1);
      row.push(d); if (d < low) low = d;
    }
    if (low > max) return false;
    prev2 = prev; prev = row;
  }
  return Math.min(...prev) <= max;      // el resto de la palabra puede faltar: aún se está escribiendo
}

/** Clases que son una zona y no un sitio, y hasta dónde llegan más o menos. */
const AREA_M: Record<string, number> = { Barrio: 1800, Localidad: 4500 };
interface Zone { at: GeoPoint; r: number }
const SHOW_WORDS = new Set(["teatro", "bar", "discoteca", "auditorio", "sala"]);
const SHOW_KINDS = new Set(["Teatro o sala de conciertos", "Discoteca o bar", "Centro cultural o de eventos", "Cultura"]);
type Hits = Map<number, number>;      // lugar → puntaje
const VERTICAL_M = 250;

/** El índice para buscar (se arma una vez con el archivo): cada palabra apunta a los lugares que la llevan. */
export class PlaceIndex {
  private readonly places: readonly Place[];
  private readonly norm: string[] = [];          // las palabras de cada lugar, sin las de enlace
  private readonly posts = new Map<string, number[]>();
  private readonly byCategory = new Map<string, number[]>();
  private words: string[] = [];                  // ordenadas, para buscar por el comienzo
  private streets: Map<string, GeoPoint[]> | null = null;

  constructor(places: readonly Place[], ready = true) {
    this.places = places;
    if (ready) { this.add(places.length); this.finish(); }
  }
  /** Igual que el constructor, pero por tandas: con decenas de miles de lugares, hacerlo de una vez trabaría la pantalla del teléfono. */
  static async build(places: readonly Place[], chunk = 2500): Promise<PlaceIndex> {
    const ix = new PlaceIndex(places, false);
    while (ix.norm.length < places.length) { ix.add(chunk); await new Promise((r) => setTimeout(r, 0)); }
    ix.finish();
    return ix;
  }
  private add(n: number): void {
    const end = Math.min(this.places.length, this.norm.length + n);
    for (let i = this.norm.length; i < end; i++) {
      const p = this.places[i]!, toks: string[] = [];
      for (const t of normalizePlace(p.alt ? `${p.name} ${p.alt}` : p.name).replace(/(^| )c ?c(?= )/, "$1centro comercial").split(" ")) {
        if (!t || STOP.has(t)) continue;
        toks.push(t);
        const l = this.posts.get(t);
        if (!l) this.posts.set(t, [i]); else if (l[l.length - 1] !== i) l.push(i);
      }
      this.norm.push(toks.join(" "));
      const c = this.byCategory.get(p.category);
      if (c) c.push(i); else this.byCategory.set(p.category, [i]);
    }
  }
  private finish(): void { this.words = [...this.posts.keys()].sort(); }
  get size(): number { return this.places.length; }

  /** Las palabras del índice que empiezan así. */
  private startingWith(t: string): string[] {
    let lo = 0, hi = this.words.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.words[m]! < t) lo = m + 1; else hi = m; }
    const out: string[] = [];
    while (lo < this.words.length && this.words[lo]!.startsWith(t)) out.push(this.words[lo++]!);
    return out;
  }

  /** Los lugares que cumplen todas las palabras (cada una, al comienzo de una palabra del nombre o de su clase: «gimnasio»). */
  private match(q: readonly string[], typos = false): Hits {
    const out: Hits = new Map();
    if (!q.length) return out;
    const n = this.places.length, seen = new Uint8Array(n), exact = new Uint8Array(n), soft = new Uint8Array(n);
    q.forEach((t, k) => {
      const mark = (list: readonly number[], how: "exact" | "start" | "soft") => {
        for (const i of list) {
          if (how === "exact" && (seen[i] === k || seen[i] === k + 1)) exact[i] = exact[i]! + 1;
          if (seen[i] !== k) continue;
          seen[i] = k + 1;
          if (how === "soft") soft[i] = soft[i]! + 1;
        }
      };
      const same = this.posts.get(t);
      if (same) mark(same, "exact");
      const starts = this.startingWith(t);
      for (const w of starts) if (w !== t) mark(this.posts.get(w)!, "start");
      if (t.length >= 4) for (const [c, list] of this.byCategory) if (labelWords(c).some((w) => w.startsWith(t))) mark(list, "soft");
      if (typos && t.length >= 4 && !same) {
        const max = t.length >= 8 ? 2 : 1;
        for (const w of this.words) if (almost(t, w, max)) mark(this.posts.get(w)!, "soft");
      }
    });
    const nq = q.join(" ");      // ya con las abreviaturas abiertas («u nacional» → «universidad nacional»)
    for (let i = 0; i < n; i++) {
      if (seen[i] !== q.length) continue;
      const p = this.places[i]!, bare = this.norm[i]!;
      let words = 1; for (let j = 0; j < bare.length; j++) if (bare.charCodeAt(j) === 32) words++;
      let s = exact[i]! * 1.5 - soft[i]! * 0.6 + (p.weight ?? PLACE_CATEGORIES[p.category]?.weight ?? 0);
      if (bare.startsWith(nq) || withoutKind(bare).startsWith(nq)) s += words <= q.length + 1 ? 3 : 2;      // el nombre empieza como lo escribió
      else if (bare.includes(nq)) s += 1.5;
      // «Parque Simón Bolívar» para «simon bolivar», «Centro Comercial Titán Plaza» para «titan plaza»: el nombre sin la palabra de tipo
      if (withoutKind(bare) === nq) s += 2.5;
      if (bare === nq) s += 1;
      s -= Math.max(0, words - q.length) * 0.18;                // nombres cortos y precisos antes que «Parque Urb … Etapa II Sector 3»
      s += ((p.trust ?? 10) - 10) * 0.25;
      out.set(i, s);
    }
    return out;
  }

  /** Por dónde pasa una vía, según los lugares que dicen tenerla en su dirección. Un punto solo cuenta si otros dos de la misma vía quedan
   *  cerca: así una dirección mal ubicada no corre la calle a otro barrio. */
  private streetPoints(key: string): GeoPoint[] {
    if (!this.streets) {
      this.streets = new Map();
      for (const p of this.places) {
        const st = p.address ? streetIn(normalizePlace(p.address)) : null;
        if (st) (this.streets.get(st.key) ?? this.streets.set(st.key, []).get(st.key)!).push(p.position);
      }
    }
    const pts = this.streets.get(key) ?? [];
    return pts.filter((a) => { let c = -1; for (const b of pts) if (meters(a, b) < 400 && ++c >= 2) return true; return false; });
  }
  /** Dónde queda una zona nombrada («cedritos», «gran estacion»): el sitio que se llama así o, si muchos la nombran, el centro de todos. */
  private zoneOf(q: readonly string[], onlyAreas: boolean): Zone[] {
    const nq = q.join(" ");
    if (nq.length < 4 || q.every((t) => KIND_WORDS.has(t))) return [];
    const hits = [...this.match(q)].filter(([i]) => ` ${this.norm[i]!} `.includes(` ${nq} `));
    // los barrios y localidades oficiales mandan
    const areas = hits.filter(([i]) => AREA_M[this.places[i]!.category] && this.norm[i] === nq).map(([i]): Zone => ({ at: this.places[i]!.position, r: AREA_M[this.places[i]!.category]! }));
    if (areas.length) return areas;
    const mall = (i: number) => Number(this.norm[i]!.startsWith("centro comercial"));      // «crepes andino»: el centro comercial, no el colegio
    const named = hits.filter(([i]) => { const b = this.norm[i]!; return b === nq || withoutKind(b) === nq; }).sort((a, b) => mall(b[0]) - mall(a[0]) || b[1] - a[1])[0];
    const spot = named && (!onlyAreas || this.norm[named[0]]!.startsWith("centro comercial")) ? [{ at: this.places[named[0]]!.position, r: 2000 }] : [];
    if (hits.length < 5) return spot;
    const mid = (f: (p: GeoPoint) => number) => { const v = hits.map(([i]) => f(this.places[i]!.position)).sort((a, b) => a - b); return v[v.length >> 1]!; };
    const c = { lat: mid((p) => p.lat), lon: mid((p) => p.lon) };
    // una marca repartida por toda la ciudad no es una zona
    const far = hits.map(([i]) => meters(c, this.places[i]!.position)).sort((a, b) => a - b);
    return far[Math.floor(far.length * 0.6)]! < 1500 ? [{ at: c, r: 2000 }] : hits.length < 40 || (named && this.norm[named[0]]!.startsWith("centro comercial")) ? spot : [];
  }

  /** Los lugares que mejor responden a lo escrito, el mejor primero. */
  search(query: string, near?: GeoPoint | null, limit = 6): Place[] {
    const q = placeQueryTokens(query);
    if (!q.length || q.join("").length < 2) return [];
    const best: Hits = new Map(), put = (h: Hits, extra: (i: number) => number | null = () => 0) => {
      for (const [i, s] of h) { const e = extra(i); if (e != null && s + e > (best.get(i) ?? -Infinity)) best.set(i, s + e); }
    };
    // si el nombre ya trae la vía («Homecenter Calle 80»), va antes que los que solo quedan cerca de ella
    const nq = normalizePlace(query), st = streetIn(nq);
    put(this.match(q), () => (st ? 1.5 : 0));

    // «smart fit calle 100»: el nombre por un lado y la vía por el otro
    if (st) {
      const rest = placeQueryTokens(`${nq.slice(0, st.start)} ${nq.slice(st.end)}`), pts = rest.length ? this.streetPoints(st.key) : [];
      if (pts.length) for (const v of this.spellings(rest)) put(this.match(v), (i) => {
        const p = this.places[i]!.position; let d = Infinity;
        for (const x of pts) { const m = meters(p, x); if (m < d) d = m; }
        return d > 1500 ? null : 4 - Math.max(0, d - VERTICAL_M) / 300;
      });
    }
    // «smartfit», «home center»
    if (best.size < limit) for (const v of this.spellings(q).slice(1)) put(this.match(v), () => -0.5);
    let zoned: string[] | null = null;
    // «crepes gran estacion», «exito cedritos»: lo último que se escribe suele ser la zona
    if (best.size < limit && !st) for (let k = q.length - 1; k >= 1; k--) {
      const name = q.slice(0, k), zones = this.zoneOf(q.slice(k), name.every((t) => KIND_WORDS.has(t)));
      if (!zones.length || name.join("").length < 2) continue;
      let any = false;
      for (const v of this.spellings(name)) { const h = this.match(v); put(h, (i) => { const d = Math.min(...zones.map((z) => meters(z.at, this.places[i]!.position) / z.r)); if (d > 1) return null; any = true; return 0.5 - d * 2.5; }); }
      if (any) break;
      if (zones.some((z) => z.r > 2000 || AREA_M.Barrio === z.r)) near = zones[0]!.at, zoned = name;
    }
    // «teatro republik»: el nombre no trae la palabra de tipo
    const bare = q.filter((t) => !KIND_WORDS.has(t));
    if (!best.size && bare.length && bare.length < q.length) {
      const show = q.some((t) => SHOW_WORDS.has(t));      // si pidió un teatro, el sitio de espectáculos va antes que el restaurante del mismo nombre
      put(this.match(bare), (i) => (show && SHOW_KINDS.has(this.places[i]!.category) ? 2.5 : 0));
    }
    // «carulla 85»: un número suelto suele ser la calle
    const num = /^(.*\D)\s(\d{1,3})$/.exec(nq);
    if (!best.size && num && !st) return this.search(`${num[1]} calle ${num[2]}`, near, limit);
    // «d1 suba» sin ninguno en Suba: los más cercanos a Suba
    if (!best.size && zoned) put(this.match(zoned));
    // una letra equivocada
    if (!best.size) { put(this.match(q, true)); if (!best.size && bare.length && bare.length < q.length) put(this.match(bare, true)); }

    // «colmedica sede tal», y esa sede no está: las demás de la marca, en vez de nada. Solo si lo primero que escribió es un nombre propio
    // que existe completo y no una palabra que llevan cientos de lugares
    for (let k = q.length - 1; !best.size && k >= 1; k--) {
      const name = q.slice(0, k);
      if (name.every((t) => KIND_WORDS.has(t) || t.length < 4) || !name.every((t) => this.posts.has(t))) continue;
      const h = this.match(name);
      if (h.size <= 150) put(h);
    }

    const found = [...best].map(([i, s]) => { const p = this.places[i]!; return { p, s: near ? s - Math.min(3, meters(near, p.position) / 3500) : s }; });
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

  /** El lugar conocido más cercano a un punto (los importantes ganan a un local pequeño que quede apenas más cerca). */
  nearest(at: GeoPoint, maxM = 150): Place | null {
    const dLat = maxM / 110_000, dLon = maxM / 110_000;
    let best: Place | null = null, score = Infinity;
    for (const p of this.places) {
      if (Math.abs(p.position.lat - at.lat) > dLat || Math.abs(p.position.lon - at.lon) > dLon || AREA_M[p.category]) continue;
      const d = meters(at, p.position), s = d - 30 * (p.weight ?? PLACE_CATEGORIES[p.category]?.weight ?? 0);
      if (d <= maxM && s < score) { best = p; score = s; }
    }
    return best;
  }

  /** Lo escrito y, después, con dos palabras pegadas («home center» → «homecenter») o una separada («smartfit» → «smart fit»), si así existe. */
  private spellings(q: readonly string[]): string[][] {
    const out: string[][] = [[...q]];
    for (let i = 0; i + 1 < q.length; i++) if (this.startingWith(q[i]! + q[i + 1]!).length) out.push([...q.slice(0, i), q[i]! + q[i + 1]!, ...q.slice(i + 2)]);
    q.forEach((t, i) => {
      if (t.length < 6) return;
      for (let k = 3; k <= t.length - 2; k++) {
        const a = this.posts.get(t.slice(0, k)), b = t.slice(k);
        if (a && a.some((j) => this.norm[j]!.includes(`${t.slice(0, k)} ${b}`))) out.push([...q.slice(0, i), t.slice(0, k), b, ...q.slice(i + 1)]);
      }
    });
    return out;
  }
}
const labels = new Map<string, string[]>();
function labelWords(category: string): string[] {
  let w = labels.get(category);
  // las clases de Catastro son gruesas («Comercio y turismo»): no sirven para buscar por tipo
  if (!w) labels.set(category, (w = PLACE_CATEGORIES[category] ? [] : normalizePlace(category).split(" ").filter((t) => t.length >= 3 && !STOP.has(t))));
  return w;
}

/** ¿Son el mismo sitio? Dos fuentes suelen traer el mismo lugar con el nombre apenas distinto y a pocos metros. */
export function sameSpot(a: { name: string; position: GeoPoint }, b: { name: string; position: GeoPoint }): boolean {
  if (meters(a.position, b.position) > 200) return false;
  const words = (s: string) => normalizePlace(s.split(" · ")[0]!).split(" ").filter((t) => t && !STOP.has(t) && !KIND_WORDS.has(t));
  const x = words(a.name), y = words(b.name), few = x.length <= y.length ? x : y, many = new Set(few === x ? y : x);
  return few.length > 0 && few.every((t) => many.has(t));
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

/** Un lugar como destino de «Cómo llegar», con una línea que dice su dirección (o qué es) y la estación de TransMilenio más cercana. */
export function placeToPlan(state: TransitState | null, p: Place): PlanPlace {
  const label = p.address ?? PLACE_CATEGORIES[p.category]?.label ?? (p.category || "Lugar");
  const st = state ? nearestTrunkStation(state, p.position) : null;
  return { name: p.name, position: p.position, detail: st ? `${label} · a ${st.meters} m de ${st.name}` : label };
}

/** Un punto elegido en el mapa, dicho con lo que tiene al lado: la estación si es ahí mismo, si no el lugar conocido o la parada más cercana.
 *  Todo sale de lo que ya está en el teléfono: funciona sin señal y el punto no se envía a nadie. */
export function describePoint(state: TransitState | null, places: PlaceIndex | null, at: GeoPoint): PlanPlace {
  const st = state ? nearestTrunkStation(state, at) : null;
  const far = st ? `A ${st.meters} m de ${st.name}` : undefined;
  if (st && st.meters <= 80) return { name: `Cerca de ${st.name}`, position: at, detail: "Estación de TransMilenio" };
  const pl = places?.nearest(at);
  if (pl) return { name: `Cerca de ${pl.name}`, position: at, detail: far ?? pl.address };
  let stop: string | null = null, best = 250;
  if (state) for (const s of state.network.stops.values()) {
    if (Math.abs(s.position.lat - at.lat) > 0.0025 || !state.isServed(s.id)) continue;
    const d = meters(at, s.position);
    if (d < best) { best = d; stop = state.labelOf(s).title; }
  }
  return { name: stop ? `Cerca de la parada ${stop}` : "Punto en el mapa", position: at, detail: far };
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
