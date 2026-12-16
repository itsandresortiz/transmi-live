/**
 * Revisión de «Cómo llegar» con la red real y los buses en vivo: corre el planificador en una lista de viajes por Bogotá y señala
 * resultados raros (caminatas largas, buses que se alejan del destino, tramos vacíos, opciones repetidas, tiempos absurdos).
 *
 *   NODE_USE_ENV_PROXY=1 npx tsx tools/planaudit.ts            (descarga la red, los horarios y los buses de ahora)
 *   GTFS=… POS=… npx tsx tools/planaudit.ts                     (archivos locales: gtfs-lite.zip y positions.pb)
 */
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { TransitState, nextDepartures, planTrip, searchPlanPlaces, type Itinerary, type PlanPlace, type RideLeg } from "@transmi/application";
import { buildNetwork, decodePositions, parseGtfsLite } from "@transmi/infrastructure";

const REPO = process.env.GITHUB_REPOSITORY ?? "itsandresortiz/transmi-live";
async function bytes(local: string | undefined, branchFile: string, url?: string): Promise<Uint8Array> {
  if (local) return new Uint8Array(readFileSync(local));
  const r = await fetch(url ?? `https://raw.githubusercontent.com/${REPO}/${branchFile}`, { headers: { "User-Agent": "Mozilla/5.0 (transmi-live)" } });
  if (!r.ok) throw new Error(`${branchFile}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
const hav = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const R = 6371000, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
const P = (name: string, lat: number, lon: number): PlanPlace => ({ name, position: { lat, lon } });

/** Viajes de prueba: lugares conocidos (coordenadas aproximadas) y estaciones por nombre. */
const TRIPS: [string | PlanPlace, string | PlanPlace][] = [
  [P("Cra. 102B Bis × Calle 145", 4.7443, -74.0934), P("C.C. Hayuelos", 4.6634, -74.13)],
  ["Portal Suba", "Calle 85"],
  [P("Universidad Nacional", 4.6381, -74.084), P("C.C. Andino", 4.6667, -74.0527)],
  ["Portal Américas", "Las Aguas"],
  [P("Usaquén", 4.695, -74.031), P("Hospital de Kennedy", 4.61, -74.148)],
  [P("Bosa", 4.6185, -74.1905), P("Chapinero, Calle 63", 4.647, -74.063)],
  [P("Aeropuerto El Dorado", 4.7016, -74.1469), P("Unicentro", 4.7024, -74.0416)],
  [P("Suba centro", 4.74, -74.084), P("Plaza de Bolívar", 4.5981, -74.076)],
  [P("Fontibón", 4.678, -74.142), "Portal Norte"],
  ["Portal Usme", "Calle 72"],
  [P("El Tunal", 4.576, -74.131), P("C.C. Gran Estación", 4.6475, -74.103)],
  [P("Engativá", 4.706, -74.115), P("Restrepo", 4.588, -74.1)],
  [P("Calle 100 × Cra. 15", 4.686, -74.049), P("Parque de la 93", 4.677, -74.048)],
  [P("Cedritos", 4.723, -74.044), P("Universidad Javeriana", 4.6283, -74.0646)],
  [P("Kennedy Central", 4.6297, -74.1515), P("Calle 26 × Cra. 30", 4.637, -74.083)],
  [P("Ciudad Salitre", 4.652, -74.108), P("Usaquén", 4.695, -74.031)],
];

function place(state: TransitState, x: string | PlanPlace): PlanPlace {
  if (typeof x !== "string") return x;
  const hit = searchPlanPlaces(state, x, 1)[0];
  if (!hit) throw new Error(`no encuentro ${x}`);
  return hit;
}
const hm = (s: number) => new Date(s * 1000).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit", timeZone: "America/Bogota" });

/** Lo raro de una opción, en palabras. */
function problems(it: Itinerary, o: PlanPlace, d: PlanPlace): string[] {
  const out: string[] = [];
  const rides = it.legs.filter((l): l is RideLeg => l.kind === "ride");
  const direct = hav(o.position, d.position);
  if (it.seconds > 3 * 3600) out.push(`dura ${Math.round(it.seconds / 60)} min`);
  if (it.walkMeters > Math.max(1800, direct * 0.9) && rides.length) out.push(`camina ${Math.round(it.walkMeters)} m`);
  const first = it.legs[0];
  if (first?.kind === "walk" && first.meters > 1000) out.push(`primera caminata ${Math.round(first.meters)} m`);
  for (const r of rides) {
    if (r.stops <= 0) out.push(`${r.shortName} sin paradas`);
    if (r.rideSeconds <= 0) out.push(`${r.shortName} tiempo en bus ${r.rideSeconds}`);
    const before = hav(r.board.position, d.position), after = hav(r.alight.position, d.position);
    if (after > before + 800) out.push(`${r.shortName} se aleja del destino ${Math.round(before)}→${Math.round(after)} m`);
    if (r.waitSeconds > 1800) out.push(`${r.shortName} espera ${Math.round(r.waitSeconds / 60)} min`);
    if (!r.headsign) out.push(`${r.shortName} sin «hacia»`);
  }
  // tiempos en orden
  let t = it.departAt;
  for (const l of it.legs) if (l.kind === "ride") { if (l.departAt + 1 < t) out.push(`${l.shortName} sale antes de llegar a la parada`); t = l.arriveAt; }
  if (Math.abs(t - it.arriveAt) > 60 * 20 && it.legs[it.legs.length - 1]!.kind === "ride") out.push("llegada no cuadra con el último bus");
  return out;
}

async function main() {
  const net = buildNetwork(await parseGtfsLite(await bytes(process.env.GTFS, "live-data/gtfs-lite.zip")));
  const state = new TransitState(); state.setNetwork(net);
  try { state.setServiceEnds(JSON.parse(gunzipSync(await bytes(process.env.ENDS, "schedule-data/service-ends.json.gz")).toString())); } catch (e) { console.log("sin service-ends", (e as Error).message); }
  try { state.setDepartures(JSON.parse(gunzipSync(await bytes(process.env.DEPS, "schedule-data/departures.json.gz")).toString())); } catch (e) { console.log("sin departures", (e as Error).message); }
  // tiempos por tramo aprendidos de los buses (como en las apps)
  try { state.hopProfile.load(JSON.parse(gunzipSync(await bytes(process.env.PERFIL, "hop-stats/profile.json.gz")).toString())); console.log(`perfil de tramos: ${state.hopProfile.size}`); } catch (e) { console.log("sin perfil", (e as Error).message); }
  const nowMs = Date.now();
  if (!process.env.SIN_VIVO) {
    try {
      const pos = decodePositions(await bytes(process.env.POS, "", "https://gtfs.transmilenio.gov.co/positions.pb"));
      state.applyPositions(pos, nowMs);
      console.log(`buses en vivo: ${state.fleet.size}`);
    } catch (e) { console.log("sin buses en vivo", (e as Error).message); }
  }
  let bad = 0, total = 0;
  for (const [a, b] of TRIPS) {
    const o = place(state, a), d = place(state, b);
    const t0 = performance.now();
    const list = planTrip(state, o, d, { nowMs, scheduled: state.fleet.size < 50 });
    const ms = performance.now() - t0;
    console.log(`\n== ${o.name} → ${d.name} (${(hav(o.position, d.position) / 1000).toFixed(1)} km en línea recta) · ${list.length} opciones · ${ms.toFixed(0)} ms`);
    if (!list.length) { console.log("   ¡SIN OPCIONES!"); bad++; }
    for (const it of list) {
      total++;
      const chain = it.legs.map((l) => (l.kind === "ride" ? `${l.shortName}[${l.board.name}→${l.alight.name}, hacia ${l.headsign || "?"}]` : `a pie ${Math.round(l.meters)}m`)).join(" > ");
      const r0 = it.legs.find((l): l is RideLeg => l.kind === "ride");
      const nd = r0 ? nextDepartures(state, r0, nowMs, 3) : [];
      if (r0 && state.departures.size) {
        // lo que dice el horario programado del tiempo en ese bus (para comparar con el cálculo)
        const sc = state.departures.scheduleOf(r0.routeId);
        const a = sc?.stops.indexOf(r0.board.id) ?? -1, b = sc ? sc.stops.indexOf(r0.alight.id, a + 1) : -1;
        if (sc && a >= 0 && b > a) console.log(`    horario: ${r0.shortName} tarda ${Math.round((sc.off[b]! - sc.off[a]!) / 60)} min de ${r0.board.name} a ${r0.alight.name}; cálculo ${Math.round(r0.rideSeconds / 60)} min`);
      }
      const nxt = nd.map((x) => `${Math.max(0, Math.round((x.at - nowMs / 1000) / 60))}${x.kind === "live" ? "v" : x.kind === "schedule" ? "h" : "~"}`).join(",");
      const pr = problems(it, o, d);
      if (pr.length) bad++;
      console.log(`  ${Math.round(it.seconds / 60)} min, llega ${hm(it.arriveAt)} [${it.tags.join(", ")}] ${chain}${r0 ? ` · espera ${r0.waitKind} ${Math.round(r0.waitSeconds / 60)} min · próximos ${nxt}` : ""}${pr.length ? `\n    ⚠ ${pr.join("; ")}` : ""}`);
    }
  }
  console.log(`\nopciones con algo raro: ${bad} de ${total}`);
}
void main();
