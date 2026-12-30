/** Limpia los negocios de Overture Maps y los une con los lugares oficiales de Catastro (lo usa `tools/lugares.ts`). */
import { PLACE_CATEGORIES, normalizePlace, sameSpot, streetIn, type Place } from "@transmi/application";
import type { GeoPoint } from "@transmi/domain";

/** [nombre, clase de Overture, lon, lat, confianza 0–1, dirección] */
export type RawBusiness = [string, string, number, number, number, string];

/** Clase que se muestra (y por la que se puede buscar: «gimnasio»), cuánto pesa y desde qué confianza entra. Lo que no está aquí no se
 *  publica: servicios a domicilio, consultores, abogados, proveedores… casi nadie va hasta allá y a veces son personas en su casa. */
const KIND: [label: string, weight: number, min: number, classes: string][] = [
  ["Centro comercial", 2.4, 0.6, "shopping_mall"],
  ["Hospital o clínica", 1.2, 0.6, "hospital emergency_department emergency_or_urgent_care_facility surgery"],
  ["Universidad", 1.1, 0.6, "college_university campus_building"],
  ["Teatro o sala de conciertos", 1.2, 0.5, "theatre_venue music_venue performing_arts_venue comedy_club"],
  ["Estadio o coliseo", 1.2, 0.5, "stadium_arena"],
  ["Cine", 1.1, 0.5, "movie_theater"],
  ["Museo o galería", 1, 0.6, "museum art_gallery planetarium science_attraction"],
  ["Discoteca o bar", 0.7, 0.6, "dance_club nightlife_venue lounge bar brewery"],
  ["Gimnasio", 0.9, 0.55, "gym fitness_studio"],
  ["Biblioteca", 1, 0.6, "library"],
  ["Centro cultural o de eventos", 0.8, 0.6, "cultural_center arts_and_entertainment event_venue civic_center community_center fairgrounds"],
  ["Diversión", 0.8, 0.6, "amusement_park amusement_attraction arcade gaming_venue casino zoo aquarium skating_rink"],
  ["Supermercado", 0.9, 0.7, "superstore warehouse_club_store discount_store farmers_market market food_and_beverage_store"],
  ["Almacén", 0.9, 0.7, "department_store hardware_home_and_garden_store electronics_store sporting_goods_store books_music_and_video_store toys_and_games_store office_supply_store shopping"],
  ["Hotel", 0.6, 0.7, "hotel resort bed_and_breakfast lodging"],
  ["Restaurante", 0.5, 0.6, "restaurant food_court"],
  ["Café", 0.5, 0.7, "coffee_shop cafe"],
  ["Comida rápida o panadería", 0.5, 0.7, "casual_eatery fast_food_restaurant smoothie_juice_bar"],
  ["Banco", 0.5, 0.7, "bank_or_credit_union"],
  ["Droguería", 0.4, 0.7, "pharmacy_and_drug_store"],
  ["Entidad pública", 0.9, 0.6, "government_office government_department courthouse embassy police_station fire_station public_utility military_site"],
  ["Colegio", 0.5, 0.7, "high_school elementary_school middle_school preschool"],
  ["Instituto o academia", 0.5, 0.7, "education place_of_learning specialty_school research_institute educational_service"],
  ["Consultorio o centro médico", 0.5, 0.75, "outpatient_care_facility health_care diagnostics_imaging_or_lab_service specialized_health_care specialized_medical_facility primary_care_or_general_clinic medical_service pediatric_clinic urgent_care_clinic vision_or_eye_care_clinic dental_clinic"],
  ["Iglesia", 0.3, 0.7, "christian_place_of_worship place_of_worship muslim_place_of_worship jewish_place_of_worship buddhist_place_of_worship"],
  ["Parque o cancha", 0.3, 0.9, "park public_plaza sport_field sport_court swimming_pool sport_or_fitness_facility sport_or_recreation_club golf_course skate_park national_park garden"],
  ["Tienda", 0.2, 0.75, "fashion_and_apparel_store personal_care_and_beauty_store flowers_and_gifts_store animal_and_pet_store specialty_store arts_crafts_and_hobby_store musical_instrument_and_pro_audio_store convenience_store second_hand_store"],
  ["Peluquería o spa", 0.1, 0.8, "personal_or_beauty_service wellness_service"],
  ["Sitio turístico", 1, 0.85, "mountain monument historic_site memorial_site castle"],
  ["Lugar", 0.2, 0.75, ""],      // sin clase: solo si es muy seguro
];
const MALL = { label: KIND[0]![0], weight: KIND[0]![1] };
const BY_CLASS = new Map(KIND.flatMap(([label, weight, min, cls]) => cls.split(" ").map((c) => [c, { label, weight, min }] as const)));

const M_LAT = 110_540, M_LON = 110_950;
const dist = (a: GeoPoint, b: GeoPoint) => Math.hypot((a.lat - b.lat) * M_LAT, (a.lon - b.lon) * M_LON);

/** El nombre sin adornos: emojis, espacios de más, MAYÚSCULAS SOSTENIDAS y «Bogotá» repetido al final. `null` si no es un nombre. */
export function cleanName(raw: string): string | null {
  let s = raw.normalize("NFKC").replace(/[^\p{L}\p{N}\p{P}\s+&°´`$]/gu, "").replace(/\s+/g, " ").trim();
  s = s.replace(/\bc\.?\s?c\.?(?=\s)/i, "Centro Comercial")
    .replace(/\s*[,|-]\s*(bogot[aá]|colombia)(\s*,?\s*(d\.?\s?c\.?|colombia))?\.?$/i, "").replace(/(?<=\S\s\S.*)(?<!\s(?:de|en|del|la|el|y))\s+(bogot[aá]|colombia)(\s+d\.?\s?c\.?)?\.?$/i, "").replace(/[\s,.|:-]+$/, "").trim();
  s = s.replace(/[`´]/g, "'").replace(/["“”]/g, "").replace(/\s*\(+\s*(bogot[aá]|colombia|col\.?)\s*\)*$/i, "").replace(/\s+/g, " ").trim();
  // «- Centro Médico y Odontológico», «- Restaurante Bar»: lo que es ya lo dice la clase; y la razón social no es el nombre
  s = s.replace(/(?<=\S{4})\s+[-–|]\s*(centro m[eé]dico( y odontol[oó]gico)?|restaurante( bar)?|bar( restaurante)?|p[aá]gina oficial|sitio oficial|caf[eé]|gimnasio|oficial)$/i, "");
  s = s.replace(/(?<=\S{3})[\s,.-]+(s\.?\s?a\.?\s?s|ltda|s\.\s?a)\.?$/i, "").replace(/[\s,.|:-]+$/, "").trim();
  s = s.replace(/(?<=\p{Ll})[ÁÉÍÓÚÑ]\p{Lu}?(?=\p{Ll}|\s|$)/gu, (m) => m.toLowerCase());      // «MuÑOz», «BarberÍA»
  if (s === s.toUpperCase() && /[A-ZÁÉÍÓÚÑ]{5}/.test(s)) s = s.toLowerCase().replace(/(^|[\s(&-])\p{L}/gu, (m) => m.toUpperCase());
  else if (/^\p{Ll}/u.test(s)) s = s[0]!.toUpperCase() + s.slice(1);
  // «Smart fit multiplaza» → «Smart Fit Multiplaza»: solo si todo lo demás va en minúscula
  if (/^\p{Lu}[\p{L}']*( [\p{Ll}&']+)+$/u.test(s)) s = s.replace(/ (\p{Ll}[\p{L}']*)/gu, (m, w: string) => (/^(de|del|la|las|los|el|y|e|en|al|con|para|por|a|and|of|the|di|da|do|no)$/.test(w) ? m : ` ${w[0]!.toUpperCase()}${w.slice(1)}`));
  if (s.length < 3 || s.length > 60 || !/\p{L}{2}/u.test(s) || /https?:|www\.|\.com|@|\d{7}/i.test(s)) return null;
  if (/[^\u0000-\u024f\u2010-\u2027´]/.test(s)) return null;                   // otros alfabetos
  return /^(mi casa|casa|home|hogar|oficina|bogota|colombia|soacha|apartamento|en casa|mi trabajo)$/.test(normalizePlace(s)) ? null : s;
}

/** Solo la placa («Cl. 140 #12-54»): sin barrio, ciudad, local ni piso. `undefined` si no hay una vía con número. */
export function cleanAddress(raw: string): string | undefined {
  const s = raw.replace(/\s+/g, " ").replace(/\b(numero|número|no|n°|nro)\.?\s?(?=\d)/gi, "#").trim();
  const m = /\b(av(?:enida|\.)?\s?(?:calle|cll?|carrera|cra|kr)|calle|cll|cl|ac|carrera|cra|kr|ak|diagonal|diag|dg|transversal|transv|tv|tr)[.,]?\s*(\d{1,3}\s?[a-h]?(?:\s?bis)?(?:\s?[a-h]\b)?)(\s?sur|\s?este)?\s*(?:#|-|\s|con\s|x\s)\s*#?\s*(\d{1,3}\s?[a-h]?(?:\s?bis)?(?:\s?[a-h]\b)?)\s*(?:-|–|\s)\s*(\d{1,3})\b(\s?sur|\s?este)?/i.exec(s);
  if (!m) return undefined;
  const w = normalizePlace(m[1]!), via = /^av|^ac$|^ak$/.test(w) ? (/c(alle|ll?)$|^ac$/.test(w) ? "Av. Calle" : "Av. Cra.") : w.startsWith("d") ? "Dg." : w.startsWith("t") ? "Tv." : /^cl|^calle/.test(w) ? "Cl." : "Cra.";
  const up = (x: string) => x.replace(/\s+/g, "").toUpperCase().replace("BIS", " Bis "), side = normalizePlace(m[3] ?? m[6] ?? "");
  return `${via} ${up(m[2]!).trim()}${side ? ` ${side[0]!.toUpperCase()}${side.slice(1)}` : ""} #${up(m[4]!).trim()}-${m[5]}`;
}

export function cleanBusinesses(rows: readonly RawBusiness[]): { list: Place[]; moved: number } {
  const all: Place[] = [];
  // un centro comercial un poco dudoso entra si dos locales de ahí al lado lo nombran en su dirección («Plaza Prestigio, Cra. 13 #82-49 Local 112»)
  const backed = (raw: string, lon: number, lat: number) => {
    const c = normalizePlace(raw).replace(/\b(centro comercial|c c|cc|bogota)\b/g, "").replace(/\s+/g, " ").trim();
    return c.length >= 5 && rows.filter((r) => dist({ lat, lon }, { lat: r[3], lon: r[2] }) < 200 && ` ${normalizePlace(r[5])} `.includes(` ${c} `) && r[0] !== raw).length >= 2;
  };
  for (const [rawName, cls, lon, lat, conf, addr] of rows) {
    const k = BY_CLASS.get(cls);
    if (!k || (conf < k.min && !(cls === "shopping_mall" && conf >= 0.5 && backed(rawName, lon, lat)))) continue;
    const name = cleanName(rawName);
    if (!name) continue;
    const { label, weight } = /^centro comercial( \S+){1,3}$/i.test(name) ? MALL : k;      // a veces viene como café o tienda
    // el nombre de la marca; si venía escrito de otra forma («BBC», «Hamburguesas El Corral»), también se encuentra así
    const brand = BRAND.get(normalizePlace(name)), alt = brand && normalizePlace(brand) !== normalizePlace(name) ? { alt: name } : {};
    all.push({ name: brand ?? name, ...alt, category: label, weight, position: { lat, lon }, address: cleanAddress(addr), trust: Math.min(9, Math.floor(conf * 10)) });
  }
  // la dirección contra el punto: si dice «Cl. 145» y ninguno de los que están en la Calle 145 queda cerca, uno de los dos está mal
  const streets = new Map<string, GeoPoint[]>(), key = (p: Place) => (p.address ? streetIn(normalizePlace(p.address))?.key : undefined);
  for (const p of all) { const s = key(p); if (s) (streets.get(s) ?? streets.set(s, []).get(s)!).push(p.position); }
  let moved = 0;
  const ok = all.filter((p) => {
    const s = key(p), pts = s ? streets.get(s)! : [];
    if (pts.length < 15 || pts.filter((x) => dist(x, p.position) < 700).length >= 3) return true;
    moved++;
    return false;
  });
  // repetidos: el mismo nombre a pocos metros; queda el más seguro (y se le presta la dirección si no la tenía)
  ok.sort((a, b) => b.trust! - a.trust! || Number(!!b.address) - Number(!!a.address) || a.name.length - b.name.length);
  return { list: unrepeated([], ok), moved };
}

const BUILDING = /\b(edificio|edif?\.|ed\.|centro empresarial|torre empresarial)\s+([^,;|()/#-]{3,60})/i;
/** Los edificios de oficinas y consultorios, que Overture no trae como sitio pero sí escritos en la dirección de quienes están ahí («Edificio
 *  Country Park, Cra. 18 #84-11 Consultorio 803»). Solo entran si al menos dos negocios dicen el mismo nombre con la misma placa y quedan juntos. */
export function buildings(rows: readonly RawBusiness[]): Place[] {
  const groups = new Map<string, { name: string; address: string; at: GeoPoint }[]>();
  for (const [, , lon, lat, , addr] of rows) {
    const m = BUILDING.exec(addr), address = m ? cleanAddress(addr) : undefined;
    if (!m || !address) continue;
    // hasta donde empieza la torre, la oficina o la vía
    const words = m[2]!.trim().split(/\s+/), end = words.findIndex((w, i) => i > 0 && (/^(oficina|ofi|of|ofc|piso|consultorios?|cons|local|torre\S*|t\d|int|interior|apto|bogot[aá]|d\.?c\.?|calle|cll?|carrera|cra|cr|kr|ac|ak|av|avenida|autopista|barrio|cerca|frente)\.?$/i.test(w) || (/^\d{3,}/.test(w))));
    const own = cleanName(words.slice(0, end < 0 ? undefined : end).join(" ").replace(/\s+(de|del|la|el|y|en)$/i, ""));
    if (!own || normalizePlace(own).length < 4 || !/[a-z]{3}/i.test(normalizePlace(own)) || /^(centro|torre|edificio|empresarial|oficina|parque|business center|esquina)\b.{0,12}$/.test(normalizePlace(own))) continue;
    const type = /empresarial/i.test(m[1]!) ? "Centro Empresarial" : "Edificio", v = streetIn(normalizePlace(address));
    const k = `${normalizePlace(own)}|${v?.key}|${/#(\d+)/.exec(address)?.[1]}`;      // «Av. Cra. 45 #108» y «Cra. 45 #108» son la misma cuadra
    (groups.get(k) ?? groups.set(k, []).get(k)!).push({ name: `${type} ${own[0]!.toUpperCase()}${own.slice(1)}`, address, at: { lat, lon } });
  }
  const mode = (l: string[]) => { const n = new Map<string, number>(); for (const x of l) n.set(x, (n.get(x) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]![0]; };
  const out: Place[] = [];
  for (const g of groups.values()) {
    const mid = (f: (p: GeoPoint) => number) => { const l = g.map((x) => f(x.at)).sort((a, b) => a - b); return l[(l.length - 1) >> 1]!; };
    const c = { lat: mid((p) => p.lat), lon: mid((p) => p.lon) };
    if (g.filter((x) => dist(x.at, c) < 120).length < 2) continue;
    out.push({ name: mode(g.map((x) => x.name)), category: "Edificio", weight: 0.4, position: c, address: mode(g.map((x) => x.address)), trust: 9 });
  }
  return out;
}

export interface ExtraPlace { name: string; alt?: string; category: string; weight: number; address?: string; lat: number; lon: number; replaces?: string }
/** Sitios con el nombre que ellos mismos usan, puestos a mano (`tools/data/lugares-extra.json`): los que ninguna fuente trae o traen mal escritos. */
export function extraPlaces(rows: readonly ExtraPlace[]): Place[] {
  return rows.map(({ lat, lon, replaces: _, ...p }) => ({ ...p, position: { lat, lon }, trust: 10 }));
}
/** Quita las copias de esos sitios: las que llevan la misma marca (`replaces`) a menos de 250 m. */
export function withoutReplaced(rows: readonly ExtraPlace[], list: readonly Place[]): Place[] {
  const by = rows.filter((r) => r.replaces);
  return list.filter((p) => { const n = ` ${normalizePlace(p.name)} `; return !by.some((r) => n.includes(` ${r.replaces} `) && dist(r, p.position) < 250); });
}

/** Marcas que cada quien escribe distinto: quedan como las escribe la marca. La clave es el nombre completo ya normalizado, no una parte. */
const BRANDS: [string, string][] = [
  ["Juan Valdez Café", "juan valdez|juan valdez cafe|juan valdez coffee"], ["Tostao Café y Pan", "tostao|tostao cafe pan|tostao cafe y pan|tostao cafe and pan"],
  ["Droguería Colsubsidio", "drogueria colsubsidio|droguerias colsubsidio"], ["Dunkin'", "dunkin|dunkin donuts"], ["Sonría", "sonria"], ["Farmatodo", "farmatodo|farmatodo colombia"],
  ["Lili Pink y Yoi", "lili pink yoi|lili pink y yoi"], ["Yoi", "yoi"], ["El Corral", "hamburguesas el corral|el corral|hamburguesas el corral pagina oficial"],
  ["Bogotá Beer Company", "bogota beer company|bbc|bbc cerveceria|bogota beer company bbc"], ["Bancolombia", "sucursal bancolombia|bancolombia"],
  ["Banco de Bogotá", "banco de bogota"], ["Banco de Occidente", "banco de occidente"], ["Pan Pa' Ya!", "pan pa ya"], ["Sándwich Qbano", "sandwich qbano"], ["Domino's Pizza", "domino s|domino s pizza|dominos pizza"],
];
const BRAND = new Map(BRANDS.flatMap(([name, keys]) => keys.split("|").map((k) => [k, name] as const)));

const MALL_IN = /\b(?:centro comercial|c\.?\s?c\.?)\s+([^,;|()/#]{3,40})/i;
const MALL_AS: Record<string, string> = { "santa fe": "Santafé", "parque colina": "Parque La Colina" };
const NOT_MALL = new Set("portal|plaza|centro|punto|paseo|av|de alta tecnologia|lo nuestro|portal de la|local|calle|carrera|bogota|parque|la|el|los|las".split("|"));
/** «Smart Fit» en Gran Estación → «Smart Fit Gran Estación», para distinguir las sedes de una misma cadena. Solo cadenas (el mismo nombre
 *  cuatro veces o más) y solo si la dirección que trae el propio negocio dice el centro comercial. */
export function withMall(list: readonly Place[], rows: readonly RawBusiness[]): Place[] {
  const spelled = new Map<string, Map<string, number>>(), said: { text: string; at: GeoPoint }[] = [];
  for (const [, , lon, lat, , addr] of rows) {
    const t = MALL_IN.exec(addr)?.[1]?.replace(/\s+/g, " ").trim();
    if (!t) continue;
    said.push({ text: t, at: { lat, lon } });
    const k = normalizePlace(t), m = spelled.get(k) ?? spelled.set(k, new Map()).get(k)!;
    if (!NOT_MALL.has(k) && !/\d|\b(local|loc|piso|av|calle|cra|carrera|bogota|de|la|el)$/.test(k)) m.set(t, (m.get(t) ?? 0) + 1);
  }
  const malls = [...spelled].map(([k, m]) => ({ k, n: [...m.values()].reduce((a, b) => a + b, 0), name: [...m].sort((a, b) => Number(/[áéíóú]/i.test(b[0])) - Number(/[áéíóú]/i.test(a[0])) || b[1] - a[1])[0]?.[0] ?? "" }))
    .filter((m) => m.n >= 5).sort((a, b) => b.k.length - a.k.length);
  const mallOf = (t: string) => { const k = normalizePlace(t); return malls.find((m) => k === m.k || k.startsWith(`${m.k} `)); };
  const spots = new Map<string, GeoPoint[]>();
  const near = new Map<string, { mall: string; at: GeoPoint }[]>();
  for (const { text, at } of said) { const m = mallOf(text); if (m) (spots.get(m.name) ?? spots.set(m.name, []).get(m.name)!).push(at); }
  for (const [name, , lon, lat, , addr] of rows) {
    const t = MALL_IN.exec(addr)?.[1], m = t ? mallOf(t) : undefined, own = m && cleanName(name), n = own && (BRAND.get(normalizePlace(own)) ?? own);
    if (!m || !n) continue;
    // si nadie más del mismo centro comercial queda cerca, la dirección o el punto están mal
    if (spots.get(m.name)!.filter((x) => dist(x, { lat, lon }) < 300).length < 3) continue;
    (near.get(n) ?? near.set(n, []).get(n)!).push({ mall: MALL_AS[m.k] ?? m.name.replace(/(^|\s)\p{Ll}(?=\p{L}{3})/gu, (x) => x.toUpperCase()), at: { lat, lon } });
  }
  const count = new Map<string, number>();
  for (const p of list) count.set(p.name, (count.get(p.name) ?? 0) + 1);
  return list.map((p) => {
    if (count.get(p.name)! < 4) return p;
    const m = near.get(p.name)?.find((x) => dist(x.at, p.position) < 60)?.mall;
    return m && !normalizePlace(p.name).includes(normalizePlace(m)) ? { ...p, name: `${p.name} ${m}` } : p;
  });
}

/** Agrega a `base` los de `more` que no estén ya. */
export function unrepeated(base: readonly Place[], more: readonly Place[]): Place[] {
  const cell = (p: GeoPoint) => [Math.floor(p.lat / 0.002), Math.floor(p.lon / 0.002)] as const, grid = new Map<string, Place[]>(), out: Place[] = [];
  const put = (p: Place) => { const [i, j] = cell(p.position), k = `${i},${j}`; (grid.get(k) ?? grid.set(k, []).get(k)!).push(p); out.push(p); };
  base.forEach((p) => put({ ...p }));
  for (const p of more) {
    const [i, j] = cell(p.position); let twin: Place | undefined;
    for (let a = i - 1; a <= i + 1 && !twin; a++) for (let b = j - 1; b <= j + 1 && !twin; b++) twin = grid.get(`${a},${b}`)?.find((q) => repeated(q, p));
    if (twin) { if (!twin.address && p.address) twin.address = p.address; } else put(p);
  }
  return out;
}
/** «Smart Fit» y «Gimnasio Smart Fit» a 40 m son el mismo; «Bodytech Titán Plaza» y «Centro Comercial Titán Plaza», no. */
function repeated(a: Place, b: Place): boolean {
  if (!sameSpot(a, b)) return false;
  const x = normalizePlace(a.name), y = normalizePlace(b.name);
  return x === y || (a.category === b.category || !!PLACE_CATEGORIES[a.category]) && Math.abs(x.split(" ").length - y.split(" ").length) <= 1;
}

/** Clases con un solo sitio por nombre: si la copia de Overture queda lejos del oficial, el punto de la copia está mal. */
const UNIQUE = /^(Centro comercial|Hospital|Universidad|Estadio|Parque|Biblioteca|Museo|Teatro|Entidad|Centro cultural|Diversión|Lugar)/;
const FILLER = new Set("centro comercial parque hospital universitario universidad clinica estadio coliseo biblioteca museo teatro de del la el los las y bogota colombia cc metropolitano mall shopping".split(" "));
const isMall = (p: Place) => p.category === "Centro comercial" || /^centro comercial /i.test(p.name);
const core = (name: string) => normalizePlace(name).split(" ").filter((t) => !FILLER.has(t)).sort().join(" ");
/** Quita las copias mal ubicadas de sitios conocidos («Centro Comercial Unicentro» a 3 km de Unicentro). */
export function withoutStrays(official: readonly Place[], more: readonly Place[]): Place[] {
  const at = new Map<string, GeoPoint[]>();
  const keyOf = (p: Place) => { const c = core(p.name); return c.length >= 4 ? `${isMall(p) ? "cc" : "x"}|${c}` : ""; };
  for (const p of official) { const c = keyOf(p); if (c) (at.get(c) ?? at.set(c, []).get(c)!).push(p.position); }
  // un centro comercial que Catastro no trae: vale el más seguro de los que se llaman igual (`more` viene del más al menos seguro)
  const malls = new Map<string, GeoPoint>();
  const mallAt = new Map(official.filter(isMall).map((p) => [core(p.name), p.position] as const));
  return more.filter((p) => {
    // «Unicentro» como restaurante, en el mismo punto: es el centro comercial, no otro sitio
    const mall = !isMall(p) && mallAt.get(core(p.name));
    if (mall && dist(mall, p.position) < 350) return false;
    if (!UNIQUE.test(p.category)) return true;
    const c = keyOf(p), pts = at.get(c);
    if (pts && !(isMall(p) && p.trust! >= 9)) return pts.some((x) => dist(x, p.position) < 500);
    if (p.category !== "Centro comercial" || !c) return true;
    const first = malls.get(c);
    if (!first) { malls.set(c, p.position); return true; }
    return dist(first, p.position) < 300;
  });
}

/** Los oficiales de Catastro con su clase como texto, listos para la versión 2 del archivo. */
export function officialForV2(list: readonly Place[]): Place[] {
  return list.map((p) => {
    const k = PLACE_CATEGORIES[p.category];
    // pocos y muy buscados: con clase propia para que salgan de primeros
    const [category, weight] = /^aeropuerto internacional/i.test(p.name) ? ["Aeropuerto", 4] : /^estadio .*camp[ií]n/i.test(p.name) ? ["Estadio", 3]
      : /^centro comercial /i.test(p.name) ? [MALL.label, MALL.weight] : [k?.label ?? "Lugar", k?.weight ?? 0.3] as const;
    return { ...p, category, weight, trust: 10 };
  });
}
