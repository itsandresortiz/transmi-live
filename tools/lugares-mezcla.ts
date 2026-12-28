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
  if (s === s.toUpperCase() && /[A-ZÁÉÍÓÚÑ]{5}/.test(s)) s = s.toLowerCase().replace(/(^|[\s(&-])\p{L}/gu, (m) => m.toUpperCase());
  else if (/^\p{Ll}/u.test(s)) s = s[0]!.toUpperCase() + s.slice(1);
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
  for (const [rawName, cls, lon, lat, conf, addr] of rows) {
    const k = BY_CLASS.get(cls);
    if (!k || conf < k.min) continue;
    const name = cleanName(rawName);
    if (!name) continue;
    const { label, weight } = /^centro comercial( \S+){1,3}$/i.test(name) ? MALL : k;      // a veces viene como café o tienda
    all.push({ name, category: label, weight, position: { lat, lon }, address: cleanAddress(addr), trust: Math.min(9, Math.floor(conf * 10)) });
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
