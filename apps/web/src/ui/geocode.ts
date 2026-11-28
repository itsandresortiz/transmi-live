import type { GeoPoint } from "@transmi/domain";
import { type PlanPlace, looksLikeAddress, parseCatastroGeocode } from "@transmi/application";
import { CONFIG } from "../config";

/** Búsqueda de direcciones y lugares de Bogotá con Photon (OpenStreetMap, servicio público que admite búsqueda mientras se escribe). */
const BASE = "https://photon.komoot.io";
const BBOX = "-74.30,4.45,-73.99,4.85";             // Bogotá: oeste, sur, este, norte

interface PhotonFeature { geometry: { coordinates: [number, number] }; properties: { name?: string; street?: string; housenumber?: string; locality?: string; district?: string; city?: string } }

function toPlace(f: PhotonFeature): PlanPlace | null {
  const p = f.properties, [lon, lat] = f.geometry.coordinates;
  const street = [p.street, p.housenumber].filter(Boolean).join(" # ");
  const name = p.name || street;
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const detail = [p.name ? street : "", p.locality || p.district].filter(Boolean).join(", ");
  return { name: detail ? `${name} · ${detail}` : name, position: { lat, lon } };
}

/** Una dirección de Bogotá con el buscador oficial de Catastro (el punto exacto del predio). `null` si no la encuentra o no responde. */
export async function catastroAddress(text: string, signal?: AbortSignal): Promise<PlanPlace | null> {
  try {
    const t = AbortSignal.timeout ? AbortSignal.timeout(4000) : undefined;
    const sig = signal && t && "any" in AbortSignal ? (AbortSignal as unknown as { any(s: AbortSignal[]): AbortSignal }).any([signal, t]) : signal ?? t;
    // sin «#» ni tildes, como lo espera el buscador («CALLE 72 10 34»)
    const q = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[#-]/g, " ").replace(/\b(no|n°)\.?\s/gi, " ").replace(/\s+/g, " ").trim().toUpperCase();
    const r = await fetch(CONFIG.catastroGeocoder + encodeURIComponent(q), { signal: sig });
    return r.ok ? parseCatastroGeocode(await r.json()) : null;
  } catch { return null; }
}

/** Direcciones y lugares: si parece una dirección, primero la de Catastro (exacta); después lo que encuentre OpenStreetMap. */
export async function geocode(text: string, near?: GeoPoint | null, signal?: AbortSignal): Promise<PlanPlace[]> {
  const [cat, osm] = await Promise.all([looksLikeAddress(text) ? catastroAddress(text, signal) : Promise.resolve(null), photon(text, near, signal).catch(() => [] as PlanPlace[])]);
  return cat ? [cat, ...osm.filter((o) => Math.abs(o.position.lat - cat.position.lat) + Math.abs(o.position.lon - cat.position.lon) > 0.0006)] : osm;
}

async function photon(text: string, near?: GeoPoint | null, signal?: AbortSignal): Promise<PlanPlace[]> {
  /** La ubicación que sale del teléfono hacia el buscador de direcciones se redondea a ~100 m: basta para ordenar resultados cercanos. */
  const round3 = (n: number) => Math.round(n * 1000) / 1000;
  const q = new URLSearchParams({ q: text, limit: "8", bbox: BBOX, lang: "es", lat: String(near ? round3(near.lat) : 4.65), lon: String(near ? round3(near.lon) : -74.1) });
  const r = await fetch(`${BASE}/api/?${q}`, { signal });
  if (!r.ok) throw new Error(String(r.status));
  const j = (await r.json()) as { features?: PhotonFeature[] };
  const seen = new Set<string>();
  return (j.features ?? []).map(toPlace).filter((x): x is PlanPlace => !!x && !seen.has(x.name) && !!seen.add(x.name));
}

/** Nombre aproximado de un punto tocado en el mapa («Cra. 7 # 72, Chapinero»); si no hay red, «Punto en el mapa». */
export async function reverse(p: GeoPoint, signal?: AbortSignal): Promise<PlanPlace> {
  try {
    const r = await fetch(`${BASE}/reverse?lat=${p.lat}&lon=${p.lon}&limit=1&lang=es`, { signal });
    const j = (await r.json()) as { features?: PhotonFeature[] };
    const pl = j.features?.[0] ? toPlace(j.features[0]) : null;
    if (pl) return { name: pl.name, position: p };
  } catch { /* sin red: se usa el nombre genérico */ }
  return { name: "Punto en el mapa", position: p };
}
