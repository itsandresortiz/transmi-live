/**
 * Historial de movilidad: la hora de paso de cada bus por cada parada, los retrasos y los avisos, día a día (desde el 2026-12-26).
 *
 *   npx tsx tools/historia.ts grabar [segundos]   sigue la flota sin parar y guarda un archivo parcial cada 30 min
 *   npx tsx tools/historia.ts cerrar              une los parciales de los días ya terminados, los resume y borra lo vencido
 *   SALIDA=<carpeta> npx tsx tools/historia.ts grabar 60    prueba: escribe en la carpeta y no publica
 *
 * Qué guarda (borrador `historia-AAAA-MM`, ver historia-store.ts; el «día» va de 3 a. m. a 3 a. m.):
 *   pasos-DIA.jsonl.gz     una línea por viaje observado (ver `TripLine` en stop-passes.ts); la primera línea trae las paradas de cada recorrido
 *   resumen-DIA.json.gz    por recorrido y hora: frecuencia real, buses pegados, retrasos, real contra programado, y la calidad de la grabación
 *   puntos-DIA.jsonl.gz    por dónde iba cada bus (metros sobre su recorrido): se borra a los 30 días
 *   avisos-DIA.json.gz     avisos de TransMilenio vigentes ese día, con primera y última vez vistos
 *   red-DIA-huella.json.gz y horario-DIA-huella.json.gz    rutas y horarios, solo los días en que cambiaron
 */
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassRecorder, TransitState, encodeTrip, joinTrips, summarizeDay, type ObservedTrip, type PassCounters, type TripLine } from "@transmi/application";
import type { TripUpdate } from "@transmi/domain";
import { buildNetwork, decodeAlerts, decodePositions, decodeTripUpdates, expandNetwork } from "@transmi/infrastructure";
import { MonthStore, type Asset } from "./historia-store";

const REPO = process.env.GITHUB_REPOSITORY ?? "itsandresortiz/transmi-live", RAW = `https://raw.githubusercontent.com/${REPO}/`;
const FEED = "https://gtfs.transmilenio.gov.co/", OUT = process.env.SALIDA;
const EVERY_MS = 10_000, FLUSH_S = 1800, POINT_DAYS = 30;
/** Hora de Bogotá (UTC−5, sin cambio de hora) y día de servicio: lo de la madrugada pertenece al día anterior. */
const local = (t: number) => new Date((t - 5 * 3600) * 1000);
export const serviceDay = (t: number) => local(t - 3 * 3600).toISOString().slice(0, 10);
const now = () => Math.floor(Date.now() / 1000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const pack = (x: string) => gzipSync(x, { level: 9 });
const lines = (b: Buffer) => gunzipSync(b).toString().split("\n").filter(Boolean).map((l) => JSON.parse(l) as unknown);
const sha = (b: Uint8Array | string) => createHash("sha1").update(b).digest("hex").slice(0, 10);

async function get(url: string, ms = 20_000): Promise<Uint8Array> {
  const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (transmi-live)" }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`${url.split("?")[0]}: HTTP ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
async function retry<T>(f: () => Promise<T>): Promise<T> { for (let i = 0; ; i++) try { return await f(); } catch (e) { if (i >= 4) throw e; await sleep(5000 * (i + 1)); } }
const save = async (day: string, name: string, data: Buffer, label = "") => {
  if (OUT) { mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, name), data); }
  else await (await MonthStore.open(day.slice(0, 7), true))!.put(name, data, label);
  console.log(`guardado ${name}: ${(data.length / 1024).toFixed(0)} KB ${label}`);
};

interface Quality extends PassCounters { polls: number; failed: number; same: number; batches: number; delayFailed: number; seconds: number }
interface SeenAlert { id: string; text: string; effect?: string; routes: readonly string[]; stops: readonly string[]; from?: number; to?: number; first: number; last: number }
interface Head { v: 1; day: string; from: number; to: number; quality: Quality; shapes: Record<string, readonly string[]>; alerts: SeenAlert[] }
const quality = (): Omit<Quality, keyof PassCounters> => ({ polls: 0, failed: 0, same: 0, batches: 0, delayFailed: 0, seconds: 0 });

async function record(seconds: number): Promise<void> {
  const state = new TransitState();
  let netId = "";
  const loadNet = async () => {
    const b = await retry(() => get(`${RAW}live-data/network2.json.gz?t=${now()}`, 60_000)), id = sha(b);
    if (id === netId) return;
    state.setNetwork(buildNetwork(expandNetwork(JSON.parse(gunzipSync(b).toString())))); netId = id;
  };
  await loadNet();
  const rec = new PassRecorder(state), started = now(), end = started + seconds;
  if (!OUT) {
    // cambio de turno: se sigue desde donde iban los buses en la corrida anterior, si terminó hace poco
    try {
      const st = await MonthStore.open(serviceDay(started).slice(0, 7)), a = (await st?.list())?.find((x) => x.name === "turno.json.gz");
      const t = a && (JSON.parse(gunzipSync(await st!.get(a)).toString()) as { at: number; net: string; buses: unknown });
      if (t && t.net === netId && started - t.at < 280) console.log(`sigue ${rec.load(t.buses)} buses del turno anterior (hace ${started - t.at} s)`);
    } catch (e) { console.log("sin turno anterior:", (e as Error).message); }
  }

  let q = quality(), from = started, day = serviceDay(started), lastSig = "", trips = new Map<string, TripUpdate>(), extraAt = 0, netAt = started;
  const alerts = new Map<string, SeenAlert>();
  const flush = async () => {
    const t = now(), { trips: list, counters } = rec.drain(t);
    const rows = list.map(encodeTrip).filter((x): x is TripLine => !!x);
    const shapes: Head["shapes"] = {};
    for (const k of new Set(list.map((x) => x.key))) { const [r, , n] = k.split("|"); const sh = state.network.shapes.get(r!)?.[Number(n)]; if (sh) shapes[k] = sh.stopIds; }
    q.seconds = t - from;
    const head: Head = { v: 1, day, from, to: t, quality: { ...q, ...counters }, shapes, alerts: [...alerts.values()] };
    const stamp = `${day}-${local(from).toISOString().slice(11, 19).replaceAll(":", "")}`;
    const ok = { d: day, h: `p-${stamp}.jsonl.gz`, b: pack([head, ...rows].map((x) => JSON.stringify(x)).join("\n")), l: `pasos=${counters.passes} buses=${new Set(rows.map((x) => x.b)).size} lotes=${q.batches} fallas=${q.failed} retraso=${Math.round((100 * list.reduce((s, x) => s + x.passes.filter((y) => y.delay != null).length, 0)) / Math.max(1, counters.passes))}%` };
    const pts = pack(list.filter((x) => x.track.length > 1).map((x) => JSON.stringify(encodeTrack(x))).join("\n"));
    q = quality(); from = t; day = serviceDay(t); alerts.clear();
    await save(ok.d, ok.h, ok.b, ok.l);
    await save(ok.d, `t-${stamp}.jsonl.gz`, pts);
  };
  // lo que se está guardando no detiene la grabación; si una subida falla del todo, se reintenta con la siguiente y al final la corrida sale en rojo
  let pending: Promise<void> = Promise.resolve(), lost = 0;
  const push = () => { const p = flush().catch((e) => { lost++; console.error("NO SE GUARDÓ:", (e as Error).message); }); pending = pending.then(() => p); };

  while (now() < end) {
    const t0 = Date.now(), t = now();
    try {
      const b = await get(`${FEED}positions.pb`, 9000), sig = sha(b);
      q.polls++;
      if (sig === lastSig) q.same++;
      else {
        lastSig = sig; q.batches++;
        if (t - extraAt >= 60) {
          extraAt = t;
          try {
            const [tu, al] = await Promise.all([get(`${FEED}tripupdates.pb`, 9000), get(`${FEED}alerts.pb`, 9000)]);
            trips = new Map(decodeTripUpdates(tu).map((x) => [x.tripId, x]));
            for (const a of decodeAlerts(al)) {
              const text = [a.headline, a.description].filter(Boolean).join(" · "), id = sha(`${text}|${a.routeIds.join()}|${a.startsAt ?? ""}`), old = alerts.get(id);
              if (old) old.last = t; else alerts.set(id, { id, text, effect: a.effect, routes: a.routeIds, stops: a.stopIds, from: a.startsAt, to: a.endsAt, first: t, last: t });
            }
          } catch (e) { q.delayFailed++; console.log("retrasos o avisos:", (e as Error).message); }
        }
        state.applyPositions(decodePositions(b), Date.now());
        rec.observe((id) => {
          const v = state.fleet.get(id), u = v?.tripId ? trips.get(v.tripId) : undefined;
          return u?.delaySeconds != null && u.reportedAt && Math.abs(v!.reportedAt - u.reportedAt) <= 600 ? u.delaySeconds : null;      // la misma regla de frescura de la app
        });
      }
    } catch (e) { q.polls++; q.failed++; if (q.failed % 10 === 1) console.log("consulta fallida:", (e as Error).message); }
    if (t - from >= FLUSH_S || serviceDay(t) !== day) {
      push();
      if (t - netAt > 3600) { netAt = t; await loadNet().catch((e) => console.log("red:", (e as Error).message)); }
    }
    await sleep(EVERY_MS - (Date.now() - t0));
  }
  const turn = pack(JSON.stringify({ at: now(), net: netId, buses: rec.save() }));
  push();
  await pending;
  if (!OUT) await save(serviceDay(now()), "turno.json.gz", turn);
  if (lost) throw new Error(`${lost} archivo(s) no se pudieron guardar`);
}
/** Recorrido hecho: primera hora y metros, y luego diferencias. */
const encodeTrack = (x: ObservedTrip) => ({ b: x.bus, k: x.key, t: x.track[0]![0], s: x.track[0]![1], p: x.track.slice(1).flatMap(([t, s], i) => [t - x.track[i]![0], s - x.track[i]![1]]) });

/* ---------- cierre del día ---------- */

export interface Schedule { routes: Record<string, { stops: string[]; seg: number[]; scale?: Record<string, number[]> }> }
/** Segundos programados de un tramo a una hora: lo de la ruta por el factor de esa franja (8 franjas de 3 h). */
export function plannedTime(sc: Schedule, shapes: Head["shapes"]) {
  const pairs = new Map<string, Map<string, number>>();
  return (key: string, i: number, t: number): number | null => {
    const r = key.split("|")[0]!, route = sc.routes[r], ids = shapes[key];
    if (!route || !ids) return null;
    let m = pairs.get(r);
    if (!m) { m = new Map(); route.stops.forEach((id, j) => { const b = route.stops[j + 1]; if (b && route.seg[j]! > 0) m!.set(`${id}>${b}`, route.seg[j]!); }); pairs.set(r, m); }
    const sec = m.get(`${ids[i]}>${ids[i + 1]}`), d = local(t), w = d.getUTCDay();
    return sec ? sec * (route.scale?.[w === 0 ? "su" : w === 6 ? "sa" : "wk"]?.[Math.floor(d.getUTCHours() / 3)] || 1) : null;
  };
}

async function closeDay(st: MonthStore, day: string, all: Asset[], sc: Schedule): Promise<void> {
  const parts = all.filter((a) => a.name.startsWith(`p-${day}-`)).sort((a, b) => (a.name < b.name ? -1 : 1)), tracks = all.filter((a) => a.name.startsWith(`t-${day}-`));
  const rows: TripLine[] = [], heads: Head[] = [], used = [...parts, ...tracks];
  // si el día ya se había cerrado y apareció un parcial tardío, se suma a lo que había (los pasos repetidos se descartan al unir)
  const done = all.find((a) => a.name === `pasos-${day}.jsonl.gz`);
  for (const a of done ? [done, ...parts] : parts) { const [h, ...r] = lines(await st.get(a)); heads.push(h as Head); for (const x of r as TripLine[]) rows.push(x); }
  const trips = joinTrips(rows), shapes = Object.assign({}, ...heads.map((h) => h.shapes)) as Head["shapes"], alerts = new Map<string, SeenAlert>();
  const q = { ...heads[0]!.quality };
  for (const h of heads.slice(1)) for (const k of Object.keys(q) as (keyof Quality)[]) q[k] += h.quality[k] ?? 0;
  for (const h of heads) for (const a of h.alerts) { const o = alerts.get(a.id); if (o) { o.first = Math.min(o.first, a.first); o.last = Math.max(o.last, a.last); } else alerts.set(a.id, { ...a }); }
  const head: Head = { v: 1, day, from: Math.min(...heads.map((h) => h.from)), to: Math.max(...heads.map((h) => h.to)), quality: q, shapes, alerts: [...alerts.values()] };
  const n = trips.reduce((s, l) => s + l.p.length / 6, 0), hours = summarizeDay(trips, (t) => local(t).getUTCHours(), plannedTime(sc, shapes));
  const label = `pasos=${n} viajes=${trips.length} horas=${(q.seconds / 3600).toFixed(1)} fallas=${q.failed}`;
  await st.put(`pasos-${day}.jsonl.gz`, pack([head, ...trips].map((x) => JSON.stringify(x)).join("\n")), label);
  await st.put(`resumen-${day}.json.gz`, pack(JSON.stringify({ v: 1, day, quality: q, trips: trips.length, passes: n, hours })), label);
  await st.put(`avisos-${day}.json.gz`, pack(JSON.stringify(head.alerts)), `avisos=${alerts.size}`);
  const oldPts = all.find((a) => a.name === `puntos-${day}.jsonl.gz`), pts: string[] = [];
  for (const a of oldPts ? [oldPts, ...tracks] : tracks) pts.push(gunzipSync(await st.get(a)).toString());
  await st.put(`puntos-${day}.jsonl.gz`, pack(pts.filter(Boolean).join("\n")));
  // los parciales se borran solo después de volver a leer lo guardado y ver que está completo
  const check = (await st.list()).find((a) => a.name === `pasos-${day}.jsonl.gz`);
  if (!check || lines(await st.get(check)).length !== trips.length + 1) throw new Error(`${day}: el archivo del día no quedó completo; se conservan los parciales`);
  for (const a of used) await st.remove(a);
  console.log(`cerrado ${day}: ${label}`);
}

async function close(): Promise<void> {
  const today = serviceDay(now()), months = [...new Set([serviceDay(now() - 32 * 86400), serviceDay(now() - 86400), today].map((d) => d.slice(0, 7)))].sort();
  const scRaw = await retry(() => get(`${RAW}schedule-data/schedule.json.gz?t=${now()}`, 60_000)), sc = JSON.parse(gunzipSync(scRaw).toString()) as Schedule;
  let failed = 0;
  const known: string[] = [];
  for (const m of months) {
    const st = await MonthStore.open(m);
    if (!st) continue;
    const all = await st.list();
    known.push(...all.map((a) => a.name));
    for (const day of new Set(all.filter((a) => a.name.startsWith("p-")).map((a) => a.name.slice(2, 12)))) {
      if (day >= today) continue;
      try { await closeDay(st, day, all, sc); } catch (e) { failed++; console.error(`NO SE CERRÓ ${day}:`, (e as Error).message); }
    }
    const limit = serviceDay(now() - POINT_DAYS * 86400);
    for (const a of all) if (a.name.startsWith("puntos-") && a.name.slice(7, 17) < limit) { await st.remove(a); console.log(`vencido: ${a.name}`); }
  }
  // rutas y horarios: solo si cambiaron. La huella es del contenido (no del .gz) y no cuenta los avisos propios, que cambian sin que cambie la red
  const st = (await MonthStore.open(today.slice(0, 7), true))!;
  const net = await retry(() => get(`${RAW}live-data/network2.json.gz?t=${now()}`, 60_000)), dep = await retry(() => get(`${RAW}schedule-data/departures.json.gz?t=${now()}`, 60_000));
  const netJson = JSON.parse(gunzipSync(net).toString()) as Record<string, unknown>;
  const hNet = sha(JSON.stringify({ ...netJson, notices: null })), hSc = sha(gunzipSync(scRaw).toString() + gunzipSync(dep).toString());
  if (!known.some((n) => n.startsWith("red-") && n.includes(hNet))) await st.put(`red-${today}-${hNet}.json.gz`, Buffer.from(net));
  if (!known.some((n) => n.startsWith("horario-") && n.includes(hSc))) await st.put(`horario-${today}-${hSc}.json.gz`, pack(JSON.stringify({ schedule: sc, departures: JSON.parse(gunzipSync(dep).toString()) })));
  if (failed) throw new Error(`${failed} día(s) sin cerrar`);
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === "grabar" || cmd === "cerrar") (cmd === "grabar" ? record(Number(arg ?? 300)) : close()).catch((e) => { console.error(e); process.exit(1); });
