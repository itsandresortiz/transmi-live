/**
 * Historial de movilidad: la hora de paso de cada bus por cada parada, los retrasos y los avisos, día a día (desde el 2026-12-26).
 *
 *   npx tsx tools/historia.ts grabar [segundos]   sigue la flota sin parar y guarda un archivo parcial cada 30 min
 *   npx tsx tools/historia.ts cerrar              une los parciales de los días ya terminados, los resume y borra lo vencido
 *   npx tsx tools/historia.ts descargar <carpeta> [AAAA-MM]   copia el historial (con índice de huellas); «verificar <carpeta>» revisa la copia
 *   npx tsx tools/historia.ts comparar <carpeta> <día> <día>   qué cambió entre dos versiones de lo aprendido (con una copia descargada)
 *   SALIDA=<carpeta> npx tsx tools/historia.ts grabar 60    prueba: escribe en la carpeta y no publica
 *
 * Qué guarda (borrador `historia-AAAA-MM`, ver historia-store.ts; el «día» va de 3 a. m. a 3 a. m.):
 *   pasos-DIA.jsonl.gz     una línea por viaje observado (ver `TripLine` en stop-passes.ts); la primera línea trae las paradas de cada recorrido
 *   resumen-DIA.json.gz    por recorrido y hora: frecuencia real, buses pegados, retrasos, real contra programado, y la calidad de la grabación
 *   calidad-DIA.json.gz    control del día: ¿se grabó completo?, repetidos, huecos, márgenes (ver history-check.ts y docs/HISTORIAL.md)
 *   puntos-DIA.jsonl.gz    las observaciones originales (hora y lugar que reportó cada bus, ver raw-log.ts): con ellas se puede recalcular todo
 *   retrasos-DIA.jsonl.gz  los retrasos que informó TransMilenio, sin tocar (ver official-delay.ts)
 *   aprendido-DIA.json.gz  versión semanal de lo aprendido: algoritmos, parámetros, resultados y cambios; nunca se reemplaza. Los datos de los que
 *                          se aprendió van en aprendido-datos-…
 *   semaforos-DIA-huella.json.gz    dónde está cada semáforo, solo cuando cambia
 *   avisos-DIA.json.gz     avisos de TransMilenio vigentes ese día, con primera y última vez vistos
 *   red-DIA-huella.json.gz y horario-DIA-huella.json.gz    rutas y horarios, solo los días en que cambiaron
 */
import { LEARNINGS } from "./learning-registry";
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BRIDGE_S, PASSES_ALGO, PassRecorder, RawLog, DelayLog, TransitState, checkDay, checkDelays, diffLearned, encodeTrip, hasFresh, joinDelays, joinTrips, mergeShapes, plannedTime, readParams, type SegmentSchedule, summarizeDay, type DelayLine, type HourSummary, type RecordedPart, type PassCounters, type TripLine } from "@transmi/application";
import type { TripUpdate } from "@transmi/domain";
import { buildNetwork, decodeAlerts, decodePositions, decodeTripUpdates, expandNetwork, feedTime } from "@transmi/infrastructure";
import { MonthStore, sha256, type Asset } from "./historia-store";

const REPO = process.env.GITHUB_REPOSITORY ?? "itsandresortiz/transmi-live", RAW = `https://raw.githubusercontent.com/${REPO}/`;
const SIGNALS = "https://transmilive.com/semaforos.json";
const FEED = "https://gtfs.transmilenio.gov.co/", OUT = process.env.SALIDA;
const EVERY_MS = 10_000, FLUSH_S = 1800;
/** Las observaciones originales se guardan algo más de un año: aprender los semáforos necesita muchas semanas de la misma hora y día. */
const POINT_DAYS = 400;
/** Lo que la app aprende sola. `code`: de ahí salen la versión y los parámetros. `data`: de qué se aprendió. `results`: qué se aprendió
 *  (rama/archivo; esos archivos se reescriben cada pocos minutos). Los datos fijos del repositorio (`tools/data`) se identifican con el commit. */
const APP = "packages/application/src/";
const LEARNING: Record<string, { code: string[]; data: string[]; results: string[] }> = {
  "tiempos entre paradas": { code: ["tools/hopstats.ts", `${APP}hop-profile.ts`], data: ["hop-stats/stats.json.gz"], results: ["hop-stats/profile.json.gz"] },
  "semáforos": { code: ["tools/signalstats.ts", "tools/signal-near.ts", `${APP}signal-learning.ts`, `${APP}signal-footprint.ts`, `${APP}signal-timing.ts`, `${APP}signal-eta.ts`, "tools/data/mediciones-semaforos.json"], data: ["signal-stats/stats.json.gz", "signal-stats/cerca-medidos.json.gz"], results: ["signal-stats/aprendizaje.json", "signal-stats/huellas.json"] },
  "orden de paradas": { code: ["tools/stoporder.ts", `${APP}stop-order.ts`], data: ["stop-order/stats.json.gz"], results: ["live-data/stop-fixes.json"] },
  "trasbordos": { code: [`${APP}transfer-learn.ts`], data: [], results: ["live-data/aprendizaje.json"] },
  "llegadas (cómo se usa lo aprendido)": { code: [`${APP}eta.ts`, `${APP}travel-times.ts`, `${APP}eta-hold.ts`], data: [], results: [] },
};
/** De dónde sale y con qué se calculó: va en cada archivo. */
const DELAYS = `${FEED}tripupdates.pb`;
const HEADER = { v: 2 };
const ORIGIN = { source: `${FEED}positions.pb`, algo: PASSES_ALGO };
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

interface Quality extends PassCounters { polls: number; failed: number; same: number; batches: number; delayFailed: number; /** Retrasos oficiales recibidos (un reporte de un viaje cuenta una vez). */ delayReports: number; seconds: number; /** Suma, lote a lote, de la antigüedad mediana de los reportes (s): dividida por `batches` dice cuán frescos llegan. */ age: number }
interface SeenAlert { id: string; text: string; effect?: string; routes: readonly string[]; stops: readonly string[]; from?: number; to?: number; first: number; last: number }
/** Un pedazo de grabación. `resumed`: buses que siguió del turno anterior. `silences`: ratos de más de 3 min sin datos nuevos de TransMilenio. */
interface Part { from: number; to: number; quality: Quality; resumed?: number; silences?: [number, number][] }
interface Head { v: 1 | 2; source?: string; algo?: number; /** Desde la versión 2. */ parts?: Part[]; /** Pasos repetidos que se quitaron al unir los pedazos. */ removed?: number; day: string; from: number; to: number; quality: Quality; shapes: Record<string, readonly string[]>; alerts: SeenAlert[] }
const quality = () => ({ polls: 0, failed: 0, same: 0, batches: 0, delayFailed: 0, delayReports: 0, seconds: 0, age: 0 });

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
  let resumed = 0;
  const raw = new RawLog(), late = new DelayLog(), labels = new Map<string, string>();
  /** De cada lote: hora en que TransMilenio lo armó y hora en que lo recibimos (para saber después qué se sabía en cada momento). */
  let arrived: [number, number][] = [];
  if (!OUT) {
    // cambio de turno: se sigue desde donde iban los buses en la corrida anterior, si terminó hace poco
    try {
      const st = await MonthStore.open(serviceDay(started - 300).slice(0, 7)), a = (await st?.list())?.find((x) => x.name === "turno.json.gz");
      const t = a && (JSON.parse(gunzipSync(await st!.get(a)).toString()) as { at: number; buses?: unknown; stops?: Record<string, number[]>; seen?: unknown; late?: unknown });
      raw.load(t && t.seen); late.load(t && t.late);
      if (t && started - t.at < BRIDGE_S) console.log(`sigue ${(resumed = rec.load(t))} buses del turno anterior (hace ${started - t.at} s)`);
    } catch (e) { console.log("sin turno anterior:", (e as Error).message); }
  }

  let q = quality(), from = started, day = serviceDay(started), lastSig = "", trips = new Map<string, TripUpdate>(), silences: [number, number][] = [], lastNew = started, extraAt = 0, netAt = started;
  const alerts = new Map<string, SeenAlert>();
  // lo que falta por subir: si GitHub falla, el archivo se queda aquí y se intenta otra vez, no se pierde
  const outbox: { day: string; name: string; data: Buffer; label: string }[] = [];
  const flush = () => {
    const t = now(), { trips: list, counters } = rec.drain(t);
    const rows = list.map(encodeTrip).filter((x): x is TripLine => !!x);
    const shapes: Head["shapes"] = {};
    for (const k of new Set(list.map((x) => x.key))) { const [r, , n] = k.split("|"); const sh = state.network.shapes.get(r!)?.[Number(n)]; if (sh) shapes[k] = sh.stopIds; }
    q.seconds = t - from; q.delayReports = late.count;
    const reports = late.count;
    if (t - lastNew > 180) { silences.push([lastNew, t]); lastNew = t; }
    const part: Part = { from, to: t, quality: { ...q, ...counters }, resumed, silences };
    const head: Head = { v: 2, ...ORIGIN, day, from, to: t, quality: part.quality, parts: [part], shapes, alerts: [...alerts.values()] };
    const stamp = `${day}-${local(from).toISOString().slice(11, 19).replaceAll(":", "")}`;
    const ok = { d: day, h: `p-${stamp}.jsonl.gz`, b: pack([head, ...rows].map((x) => JSON.stringify(x)).join("\n")), l: `pasos=${counters.passes} buses=${new Set(rows.map((x) => x.b)).size} lotes=${q.batches} fallas=${q.failed} min=${Math.round(q.seconds / 60)} edad=${Math.round(q.age / Math.max(1, q.batches))} retraso=${Math.round((100 * list.reduce((s, x) => s + x.passes.filter((y) => y.delay != null).length, 0)) / Math.max(1, counters.passes))}%` };
    const pts = pack([{ v: 2, ...ORIGIN, day, from, to: t, batches: arrived, fleet: Object.fromEntries(labels) }, ...raw.drain()].map((x) => JSON.stringify(x)).join("\n"));
    const delays = pack([{ ...HEADER, source: DELAYS, day, from, to: t, parts: { [from]: reports } }, ...late.drain()].map((x) => JSON.stringify(x)).join("\n"));
    q = quality(); from = t; day = serviceDay(t); alerts.clear(); resumed = 0; silences = []; arrived = []; labels.clear();
    outbox.push({ day: ok.d, name: ok.h, data: ok.b, label: ok.l }, { day: ok.d, name: `t-${stamp}.jsonl.gz`, data: pts, label: "" }, { day: ok.d, name: `d-${stamp}.jsonl.gz`, data: delays, label: "" });
  };
  // subir no detiene la grabación: se hace en fila, uno a uno, y lo que falle espera a la próxima vuelta
  let pending: Promise<void> = Promise.resolve();
  const send = () => (pending = pending.then(async () => {
    while (outbox.length) {
      const x = outbox[0]!;
      try { await save(x.day, x.name, x.data, x.label); outbox.shift(); } catch (e) { console.error(`NO SE GUARDÓ ${x.name} (se reintenta):`, (e as Error).message); return; }
    }
  }));
  const push = () => { flush(); void send(); };

  while (now() < end) {
    const t0 = Date.now(), t = now();
    try {
      const b = await get(`${FEED}positions.pb`, 9000), sig = sha(b);
      q.polls++;
      if (sig === lastSig) q.same++;
      else {
        lastSig = sig; q.batches++;
        // retrasos en cada lote; avisos, una vez por minuto
        const withAlerts = t - extraAt >= 60;
        {
          try {
            const [tu, al] = await Promise.all([get(DELAYS, 9000), withAlerts ? get(`${FEED}alerts.pb`, 9000) : null]);
            const updates = decodeTripUpdates(tu, true);
            late.add(updates, now());
            trips = new Map(updates.map((x) => [x.tripId, x]));
            if (al) extraAt = t;
            for (const a of al ? decodeAlerts(al) : []) {
              const text = [a.headline, a.description].filter(Boolean).join(" · "), id = sha(`${text}|${a.routeIds.join()}|${a.startsAt ?? ""}`), old = alerts.get(id);
              if (old) old.last = t; else alerts.set(id, { id, text, effect: a.effect, routes: a.routeIds, stops: a.stopIds, from: a.startsAt, to: a.endsAt, first: t, last: t });
            }
          } catch (e) { q.delayFailed++; console.log("retrasos o avisos:", (e as Error).message); }
        }
        const fleet = decodePositions(b, true);
        // un lote sin ningún reporte reciente no cuenta como dato: TransMilenio sigue publicando el archivo aunque venga vacío (así pasa cada medianoche)
        if (hasFresh(fleet, t)) { if (t - lastNew > 180) silences.push([lastNew, t]); lastNew = t; }
        const ages = fleet.map((v) => t - v.reportedAt).sort((x, y) => x - y);
        if (ages.length) q.age += Math.max(0, ages[ages.length >> 1]!);
        arrived.push([feedTime(b) ?? 0, t]);
        for (const v of fleet) if (v.label) labels.set(v.id, v.label);
        raw.add(fleet);
        state.applyPositions(fleet, Date.now());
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
  const turn = pack(JSON.stringify({ at: now(), ...rec.save(), seen: raw.save(), late: late.save() }));
  push();
  // el relevo va primero: la corrida siguiente lo necesita aunque haya archivos en espera
  if (!OUT) await save(serviceDay(now()), "turno.json.gz", turn).catch((e) => console.error("NO SE GUARDÓ el relevo:", (e as Error).message));
  for (let i = 0; i < 6; i++) { await pending; if (!outbox.length) break; await sleep(60_000); await send(); }
  if (outbox.length) throw new Error(`${outbox.length} archivo(s) no se pudieron guardar: ${outbox.map((x) => x.name).join(", ")}`);
}

/* ---------- cierre del día ---------- */

/** Versión de las cuentas del resumen: al subirla, el cierre siguiente rehace los resúmenes viejos desde `pasos` (que no se toca).
 *  3 (2026-12-26): `planned` usaba el factor de otra franja, y no contaba los festivos ni que la madrugada es del día de servicio anterior. */
const SUMMARY_RULES = 3;
const hourOf = (t: number) => local(t).getUTCHours();
async function putSummary(st: MonthStore, day: string, head: Head, trips: readonly TripLine[], sc: SegmentSchedule, label: string): Promise<void> {
  const hours = summarizeDay(trips, hourOf, plannedTime(sc, head.shapes)), passes = trips.reduce((n, l) => n + l.p.length / 6, 0);
  await st.put(`resumen-${day}.json.gz`, pack(JSON.stringify({ v: 2, rules: SUMMARY_RULES, day, quality: head.quality, trips: trips.length, passes, hours })), `${label} reglas=${SUMMARY_RULES}`);
}
/** Rehace los resúmenes calculados con reglas viejas. Solo lee `pasos`; con el horario que regía ese día, si se guardó. */
async function redoSummaries(st: MonthStore, all: readonly Asset[], horarios: readonly { st: MonthStore; a: Asset }[], today: SegmentSchedule): Promise<void> {
  for (const a of all.filter((x) => x.name.startsWith("resumen-") && !(x.label ?? "").split(" ").includes(`reglas=${SUMMARY_RULES}`))) {
    const day = a.name.slice(8, 18), src = all.find((x) => x.name === `pasos-${day}.jsonl.gz`);
    if (!src) continue;
    const [head, ...trips] = lines(await st.get(src)) as [Head, ...TripLine[]];
    const own = horarios.filter((x) => x.a.name.slice(8, 18) <= day).sort((x, y) => (x.a.name.slice(8, 18) < y.a.name.slice(8, 18) || (x.a.name.slice(8, 18) === y.a.name.slice(8, 18) && x.a.created_at < y.a.created_at) ? -1 : 1)).pop();
    const old = own && (JSON.parse(gunzipSync(await own.st.get(own.a)).toString()) as { schedule: SegmentSchedule }).schedule;
    await putSummary(st, day, head, trips, old ? { ...old, dates: { ...today.dates, ...old.dates } } : today, (a.label ?? "").replace(/ ?reglas=\S+/, ""));
    console.log(`resumen rehecho: ${day} (reglas ${SUMMARY_RULES})`);
  }
}

async function closeDay(st: MonthStore, day: string, all: Asset[], sc: SegmentSchedule): Promise<void> {
  const parts = all.filter((a) => a.name.startsWith(`p-${day}-`)).sort((a, b) => (a.name < b.name ? -1 : 1)), tracks = all.filter((a) => a.name.startsWith(`t-${day}-`)).sort((a, b) => (a.name < b.name ? -1 : 1)), lates = all.filter((a) => a.name.startsWith(`d-${day}-`)).sort((a, b) => (a.name < b.name ? -1 : 1));
  const rows: TripLine[] = [], pieces = new Map<number, Part>(), shapes: Record<string, readonly string[]> = {}, alerts = new Map<string, SeenAlert>();
  // si el día ya se había cerrado y apareció un parcial tardío, se suma a lo que había (los pasos repetidos se descartan al unir)
  const loaded: { a: Asset; head: Head; r: TripLine[] }[] = [];
  for (const a of parts) { const [head, ...r] = lines(await st.get(a)) as [Head, ...TripLine[]]; loaded.push({ a, head, r }); }
  const done = all.find((a) => a.name === `pasos-${day}.jsonl.gz`);
  let read = 0, before = 0, sources = loaded;
  if (done) {
    const [head, ...r] = lines(await st.get(done)) as [Head, ...TripLine[]], have = new Set(loaded.map((x) => x.head.from)), inDone = head.parts?.map((p) => p.from) ?? [head.from];
    // un cierre que quedó a medias dejó los parciales: si están todos, se empieza de cero con ellos; si no, se suman solo los que faltaban
    if (!inDone.every((f) => have.has(f))) { before = head.removed ?? 0; sources = [{ a: done, head, r }, ...loaded.filter((x) => !inDone.includes(x.head.from))]; }
  }
  for (const { head, r } of sources) {
    const as = mergeShapes(shapes, head.shapes);
    for (const x of r) { rows.push({ ...x, k: as.get(x.k) ?? x.k }); read += x.p.length / 6; }
    for (const p of head.parts ?? [{ from: head.from, to: head.to, quality: head.quality }]) pieces.set(p.from, p);
    for (const x of head.alerts) { const o = alerts.get(x.id); if (o) { o.first = Math.min(o.first, x.first); o.last = Math.max(o.last, x.last); } else alerts.set(x.id, { ...x }); }
  }
  const list = [...pieces.values()].sort((a, b) => a.from - b.from), q: Quality = { ...quality(), ...list[0]!.quality };
  for (const p of list.slice(1)) for (const k of Object.keys(q) as (keyof Quality)[]) q[k] += p.quality[k] ?? 0;
  const trips = joinTrips(rows), n = trips.reduce((s, l) => s + l.p.length / 6, 0);
  // un día que se vuelve a cerrar ya traía quitados los repetidos de la primera vez
  const removed = before + (read - n);
  const head: Head = { v: 2, ...ORIGIN, algo: heads(sources), day, from: list[0]!.from, to: Math.max(...list.map((p) => p.to)), quality: q, parts: list, removed, shapes, alerts: [...alerts.values()] };
  const label = `pasos=${n} viajes=${trips.length} horas=${(q.seconds / 3600).toFixed(1)} fallas=${q.failed}`;
  await st.put(`pasos-${day}.jsonl.gz`, pack([head, ...trips].map((x) => JSON.stringify(x)).join("\n")), label);
  await st.put(`avisos-${day}.json.gz`, pack(JSON.stringify(head.alerts)), `avisos=${alerts.size}`);
  // un conjunto evita repetir observaciones si un cierre anterior quedó a medias. Lo del 2026-12-26 antes de la versión 2 trae metros sobre el
  // recorrido (`k`, `s`) en vez del lugar original: se deja tal cual
  const oldPts = all.find((a) => a.name === `puntos-${day}.jsonl.gz`), pts = new Set<string>(), batches = new Map<number, number>(), fleet: Record<string, string> = {};
  for (const a of oldPts ? [oldPts, ...tracks] : tracks) for (const l of gunzipSync(await st.get(a)).toString().split("\n")) {
    if (!l) continue;
    if (!l.startsWith('{"v":2,"source"')) { pts.add(l); continue; }
    const h = JSON.parse(l) as { batches: [number, number][]; fleet: Record<string, string> };
    for (const [made, got] of h.batches) batches.set(got, made);
    Object.assign(fleet, h.fleet);
  }
  await st.put(`puntos-${day}.jsonl.gz`, pack([JSON.stringify({ v: 2, ...ORIGIN, day, from: head.from, to: head.to, batches: [...batches].sort((a, b) => a[0] - b[0]).map(([got, made]) => [made, got]), fleet }), ...pts].join("\n")), `lineas=${pts.size}`);

  // los retrasos oficiales, con la cuenta de reportes de cada pedazo. Igual que con los pasos: un cierre a medias se rehace desde los parciales
  type LateHead = { parts: Record<string, number>; repeated?: number };
  const lateParts = await Promise.all(lates.map(async (a) => lines(await st.get(a)) as [LateHead, ...DelayLine[]])), oldLates = all.find((a) => a.name === `retrasos-${day}.jsonl.gz`);
  const oldLate = oldLates && (lines(await st.get(oldLates)) as [LateHead, ...DelayLine[]]), fresh = new Set(lateParts.flatMap(([h]) => Object.keys(h.parts)));
  const useOld = oldLate && !Object.keys(oldLate[0].parts).every((f) => fresh.has(f)) ? oldLate : null;
  const lateFrom = [...(useOld ? [useOld] : []), ...lateParts.filter(([h]) => !useOld || !Object.keys(h.parts).every((f) => f in useOld[0].parts))];
  const joined = joinDelays(lateFrom.flatMap(([, ...r]) => r)), lateCount: Record<string, number> = Object.assign({}, ...lateFrom.map(([h]) => h.parts)), repeatedLate = joined.repeated + (useOld?.[0].repeated ?? 0);
  if (joined.lines.length) await st.put(`retrasos-${day}.jsonl.gz`, pack([{ ...HEADER, source: DELAYS, day, from: head.from, to: head.to, parts: lateCount, repeated: repeatedLate }, ...joined.lines].map((x) => JSON.stringify(x)).join("\n")), `viajes=${joined.lines.length} reportes=${joined.reports}`);

  // todo lo que sigue se calcula con lo que quedó GUARDADO, no con lo que hay en memoria: así un archivo dañado se nota
  const saved = async (name: string) => { const a = (await st.list()).find((x) => x.name === name); if (!a) throw new Error(`${name}: no quedó guardado`); return st.get(a); };
  const [head2, ...trips2] = lines(await saved(`pasos-${day}.jsonl.gz`)) as [Head, ...TripLine[]];
  if (trips2.length !== trips.length || head2.day !== day) throw new Error(`${day}: el archivo del día no quedó completo; se conservan los parciales`);
  const lateSaved = joined.lines.length ? (lines(await saved(`retrasos-${day}.jsonl.gz`)).slice(1) as DelayLine[]) : [], got = joinDelays(lateSaved).reports, told = Object.values(lateCount).reduce((a, b) => a + b, 0);
  if (got !== told - repeatedLate) throw new Error(`${day}: hay ${got} retrasos oficiales guardados y se recibieron ${told - repeatedLate}; se conservan los parciales`);
  await putSummary(st, day, head2, trips2, sc, label);
  const summary = JSON.parse(gunzipSync(await saved(`resumen-${day}.json.gz`)).toString()) as { hours: Record<string, HourSummary> };
  const check = checkDay({ day, trips: trips2, stopsOf: head2.shapes, parts: partsOf(list), removed, hours: summary.hours, hourOf });
  // un pedazo sin sus observaciones o sus retrasos (p. ej. si la máquina se apagó entre una subida y otra) no se puede recuperar: se deja dicho
  const stampOf = (a: Asset) => a.name.slice(2), without = (xs: Asset[]) => { const have = new Set(xs.map(stampOf)); return parts.filter((a) => !have.has(stampOf(a))).length; };
  const noPoints = without(tracks), noDelays = q.delayReports ? parts.length && loaded.filter((x) => x.head.quality.delayReports && !lates.some((a) => stampOf(a) === stampOf(x.a))).length : 0;
  if (noPoints) check.reasons.push(`${noPoints} pedazos sin observaciones originales`);
  if (noDelays) check.reasons.push(`${noDelays} pedazos sin retrasos oficiales`);
  if (check.verdict === "bueno" && (noPoints || noDelays)) check.verdict = "con huecos";
  const bytes = Object.fromEntries((await st.list()).filter((a) => a.name.includes(day) && !/^([ptd]-|aprendido)/.test(a.name)).map((a) => [a.name, a.size])), mb = Object.values(bytes).reduce((s, b) => s + b, 0) / 1e6;
  await st.put(`calidad-${day}.json.gz`, pack(JSON.stringify({ v: 2, day, ...check, official: { ...checkDelays(lateSaved), reports: got, repeated: repeatedLate }, removed, quality: q, turns: list.length, bytes })), `estado=${check.verdict.replaceAll(" ", "_")} pasos=${n} buses=${check.buses} completos=${check.busesFull} retraso=${check.delay} margen=${check.gap.p50} sin_datos=${Math.round(check.missing / 60)} mb=${mb.toFixed(1)} motivo=${check.reasons.join(", ").replaceAll(" ", "_") || "-"}`);
  // los parciales se borran solo ahora, con el día leído, comprobado y su control guardado; si algo no cuadra se conservan para investigar
  if (check.verdict === "revisar") throw new Error(`${check.reasons.join(", ")}; se conservan los parciales`);
  for (const a of [...parts, ...tracks, ...lates]) await st.remove(a);
  console.log(`cerrado ${day}: ${check.verdict} · ${label}${check.reasons.length ? ` · ${check.reasons.join(", ")}` : ""}`);
}
/** Versión del cálculo: si el día mezcla varias, la más vieja (los parciales del 26-dic-2026 no la traían: era la 1). */
const heads = (xs: readonly { head: Head }[]) => Math.min(...xs.map((x) => x.head.algo ?? 1));
const partsOf = (list: readonly Part[]): RecordedPart[] => list.map((p) => ({ from: p.from, to: p.to, passes: p.quality.passes, batches: p.quality.batches, failed: p.quality.failed, resumed: p.resumed, silences: p.silences }));

/** Cuadro de control: una fila por día en el texto del borrador del mes (y en el resumen de la corrida). */
async function board(st: MonthStore): Promise<void> {
  const all = await st.list(), rows = all.filter((a) => a.name.startsWith("calidad-")).sort((a, b) => (a.name < b.name ? 1 : -1)).map((a) => {
    const f = Object.fromEntries((a.label ?? "").split(" ").map((x) => x.split("=") as [string, string])), g = (k: string) => (f[k] ?? "").replaceAll("_", " ");
    return { good: g("estado") === "bueno", row: `| ${a.name.slice(8, 18)} | ${g("estado") === "bueno" ? "✅" : "⚠️"} ${g("estado")} | ${Number(g("pasos")).toLocaleString("es-CO")} | ${g("buses")} | ${g("completos")} % | ${g("retraso")} % | ${g("margen")} s | ${g("sin_datos")} min | ${g("mb")} MB | ${g("motivo")} |` };
  });
  const text = [`Historia de los buses, ${st.month} (uso interno). La escribe el proceso «Historial de buses»: **no publicar ni borrar**. Formato: docs/HISTORIAL.md.`, "", `**Días buenos este mes: ${rows.filter((r) => r.good).length} de ${rows.length}** · El mes pesa ${(all.reduce((s, a) => s + a.size, 0) / 1e9).toFixed(2)} GB en ${all.length} archivos (GitHub admite 1.000 por mes)`, "",
    "| Día | Estado | Pasos | Buses | Buses con recorrido completo | Con retraso oficial | Margen | Sin datos (4 a. m.–11 p. m.) | Pesa | Motivo |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |", ...rows.map((r) => r.row)].join("\n");
  await st.describe(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n\n`);
}

/** Copia todo el historial a una carpeta (respaldo o mudanza), comprobando la huella de cada archivo. Lo que ya está bien no se baja otra vez. */
async function download(dir: string, only?: string): Promise<void> {
  mkdirSync(dir, { recursive: true });
  const manifest: Record<string, { bytes: number; sha256: string }> = {};
  let fresh = 0;
  for (const st of await MonthStore.all()) {
    if (only && st.month !== only) continue;
    for (const a of await st.list()) {
      const file = join(dir, a.name);
      if (/^[ptd]-|^turno/.test(a.name)) continue;                 // parciales del día en curso: aún cambian
      let b: Buffer | null = existsSync(file) ? readFileSync(file) : null;
      if (!b || b.length !== a.size || (a.digest && a.digest !== sha256(b))) { b = await st.get(a); writeFileSync(file, b); fresh++; }
      manifest[a.name] = { bytes: b.length, sha256: sha256(b).slice(7) };
    }
  }
  const at = join(dir, "indice.json"), old = existsSync(at) ? (JSON.parse(readFileSync(at, "utf8")) as { files: typeof manifest }).files : {};
  writeFileSync(at, JSON.stringify({ v: 2, at: new Date().toISOString(), files: { ...old, ...manifest } }, null, 1));
  console.log(`${Object.keys(manifest).length} archivos (${fresh} nuevos), ${(Object.values(manifest).reduce((s, x) => s + x.bytes, 0) / 1e6).toFixed(1)} MB en ${dir}`);
}
/** Revisa una copia sin internet: que estén todos los archivos del índice, con su huella, y que se puedan leer. */
function verify(dir: string): void {
  const { files } = JSON.parse(readFileSync(join(dir, "indice.json"), "utf8")) as { files: Record<string, { sha256: string }> };
  let bad = 0;
  for (const [name, x] of Object.entries(files)) {
    try {
      const b = readFileSync(join(dir, name));
      if (sha256(b).slice(7) !== x.sha256) throw new Error("no coincide con su huella");
      if (name.includes(".jsonl")) lines(b); else JSON.parse(gunzipSync(b).toString());
    } catch (e) { bad++; console.error(`${name}: ${(e as Error).message}`); }
  }
  console.log(`${Object.keys(files).length - bad} archivos bien, ${bad} con problemas`);
  if (bad) process.exitCode = 1;
}

interface LearnedCopy { v: 2; /** En qué estado estaba cada aprendizaje ese día (tools/learning-registry.ts). */ registry?: Record<string, string>; day: string; generatedAt: string; commit: string; previous: string | null; algorithms: Record<string, { version: string; params: Record<string, string>; data: Record<string, { file: string; sha256: string; bytes: number }> }>; results: Record<string, unknown>; changes: Record<string, unknown> | null }
/** Qué cambió entre dos versiones: algoritmos y parámetros (antes → después) y, de cada resultado, cuántos datos cambiaron y cuáles más. */
function changesBetween(a: LearnedCopy, b: LearnedCopy): Record<string, unknown> {
  const algorithms: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(b.algorithms)) {
    const o = a.algorithms[k];
    if (!o) { algorithms[k] = "nuevo"; continue; }
    const params = Object.fromEntries([...new Set([...Object.keys(o.params), ...Object.keys(x.params)])].filter((p) => o.params[p] !== x.params[p]).map((p) => [p, [o.params[p] ?? null, x.params[p] ?? null]]));
    if (o.version !== x.version) algorithms[k] = { version: [o.version, x.version], params };
  }
  return { from: a.day, algorithms, results: Object.fromEntries(Object.keys(b.results).map((k) => [k, k in a.results ? diffLearned(a.results[k], b.results[k]) : "nuevo"])) };
}
/** Una vez por semana, una versión nueva de lo aprendido: sin ella no se sabría qué predecía la app en cada fecha ni con qué parámetros. */
async function learnedCopy(st: MonthStore, today: string, stores: readonly MonthStore[]): Promise<void> {
  const old: { st: MonthStore; a: Asset }[] = [];
  for (const s of new Set([...stores.filter((x) => x.month !== st.month), st])) for (const a of await s.list()) if (a.name.startsWith("aprendido-")) old.push({ st: s, a });
  const last = old.filter((x) => /^aprendido-\d{4}-\d\d-\d\d\.json\.gz$/.test(x.a.name)).sort((x, y) => (x.a.name < y.a.name ? -1 : 1)).pop();
  if (last && last.a.name.slice(10, 20) > serviceDay(now() - 7 * 86400)) return;
  const load = async (f: string) => Buffer.from(await retry(() => get(`${RAW}${f}?t=${now()}`, 60_000))), text = (f: string, b: Buffer) => (f.endsWith(".gz") ? gunzipSync(b) : b).toString();
  const copy: LearnedCopy = { v: 2, day: today, generatedAt: new Date().toISOString(), commit: process.env.GITHUB_SHA ?? "local", previous: last?.a.name ?? null, algorithms: {}, results: {}, changes: null, registry: Object.fromEntries(LEARNINGS.map((l) => [l.id, l.state])) };
  for (const [name, x] of Object.entries(LEARNING)) {
    const src = x.code.map((f) => readFileSync(f, "utf8")), data: LearnedCopy["algorithms"][string]["data"] = {};
    for (const f of x.data) {
      const body = text(f, await load(f)), h = sha256(Buffer.from(body)).slice(7), file = `aprendido-datos-${f.replace(/\.json(\.gz)?$/, "").replace("/", "-")}-${h.slice(0, 10)}.json.gz`, z = pack(body);
      JSON.parse(body);
      // el nombre lleva la huella: si los datos no cambiaron desde otra versión, se apunta al mismo archivo en vez de guardarlo otra vez
      if (!old.some((o) => o.a.name === file)) await st.create(file, z, `datos=${f}`);
      data[f] = { file, sha256: h, bytes: z.length };
    }
    copy.algorithms[name] = { version: sha(src.join("\n")), params: Object.assign({}, ...x.code.map((f, i) => (f.endsWith(".ts") ? readParams(src[i]!) : {}))), data };
    for (const f of x.results) copy.results[f] = JSON.parse(text(f, await load(f)));
  }
  if (last) copy.changes = changesBetween(JSON.parse(gunzipSync(await last.st.get(last.a)).toString()) as LearnedCopy, copy);
  await st.create(`aprendido-${today}.json.gz`, pack(JSON.stringify(copy)), `anterior=${last?.a.name.slice(10, 20) ?? "ninguna"}`);
  console.log(`versión de lo aprendido: ${today} (anterior: ${copy.previous ?? "ninguna"})`);
}
function compare(dir: string, a: string, b: string): void {
  const [x, y] = [a, b].map((d) => JSON.parse(gunzipSync(readFileSync(join(dir, `aprendido-${d}.json.gz`))).toString()) as LearnedCopy) as [LearnedCopy, LearnedCopy];
  console.log(JSON.stringify(changesBetween(x, y), null, 1));
}

async function close(): Promise<void> {
  const today = serviceDay(now()), months = [...new Set([serviceDay(now() - (POINT_DAYS + 31) * 86400), serviceDay(now() - (POINT_DAYS + 1) * 86400), serviceDay(now() - 32 * 86400), serviceDay(now() - 86400), today].map((d) => d.slice(0, 7)))].sort();
  const scRaw = await retry(() => get(`${RAW}schedule-data/schedule.json.gz?t=${now()}`, 60_000)), ends = JSON.parse(gunzipSync(await retry(() => get(`${RAW}schedule-data/service-ends.json.gz?t=${now()}`, 60_000))).toString()) as { dates?: SegmentSchedule["dates"] };
  const sc: SegmentSchedule = { ...(JSON.parse(gunzipSync(scRaw).toString()) as SegmentSchedule), dates: ends.dates ?? {} };
  let failed = 0;
  const known: string[] = [], stores: MonthStore[] = [];
  for (const m of months) {
    const st = await MonthStore.open(m);
    if (!st) continue;
    stores.push(st);
    const all = await st.list();
    known.push(...all.map((a) => a.name));
    for (const day of new Set(all.filter((a) => a.name.startsWith("p-")).map((a) => a.name.slice(2, 12)))) {
      if (day >= today) continue;
      try { await closeDay(st, day, all, sc); } catch (e) { failed++; console.error(`NO SE CERRÓ ${day}:`, (e as Error).message); }
    }
    await board(st);
    const limit = serviceDay(now() - POINT_DAYS * 86400);
    for (const a of all) if (/^(puntos|retrasos)-/.test(a.name) && a.name.replace(/^[a-z]+-/, "").slice(0, 10) < limit) { await st.remove(a); console.log(`vencido: ${a.name}`); }
  }
  const horarios: { st: MonthStore; a: Asset }[] = [], every = await MonthStore.all();
  for (const s of every) for (const a of await s.list()) if (a.name.startsWith("horario-")) horarios.push({ st: s, a });
  for (const s of every) await redoSummaries(s, await s.list(), horarios, sc).catch((e) => { failed++; console.error("NO SE REHICIERON los resúmenes:", (e as Error).message); });
  // rutas y horarios: solo si cambiaron. La huella es del contenido (no del .gz) y no cuenta los avisos propios, que cambian sin que cambie la red
  const st = (await MonthStore.open(today.slice(0, 7), true))!;
  const net = await retry(() => get(`${RAW}live-data/network2.json.gz?t=${now()}`, 60_000)), dep = await retry(() => get(`${RAW}schedule-data/departures.json.gz?t=${now()}`, 60_000));
  const netJson = JSON.parse(gunzipSync(net).toString()) as Record<string, unknown>;
  const hNet = sha(JSON.stringify({ ...netJson, notices: null })), hSc = sha(JSON.stringify(sc) + gunzipSync(dep).toString());
  if (!known.some((n) => n.startsWith("red-") && n.includes(hNet))) await st.put(`red-${today}-${hNet}.json.gz`, Buffer.from(net));
  if (!known.some((n) => n.startsWith("horario-") && n.includes(hSc))) await st.put(`horario-${today}-${hSc}.json.gz`, pack(JSON.stringify({ schedule: sc, departures: JSON.parse(gunzipSync(dep).toString()) })));
  await learnedCopy(st, today, stores).catch((e) => console.log("copia de lo aprendido sin guardar esta vez:", (e as Error).message));
  // los semáforos, para saber después cuáles había en cada fecha. Vienen de la web publicada; si no responde, se intenta en el cierre siguiente
  try {
    const raw = await get(SIGNALS, 60_000), j = JSON.parse(Buffer.from(raw).toString()) as { rows?: unknown[] }, h = sha(JSON.stringify(j.rows));
    if (!j.rows?.length) throw new Error("sin filas");
    if (!known.some((n) => n.startsWith("semaforos-") && n.includes(h))) await st.put(`semaforos-${today}-${h}.json.gz`, pack(Buffer.from(raw).toString()), `filas=${j.rows.length}`);
  } catch (e) { console.log("semáforos sin guardar esta vez:", (e as Error).message); }
  if (failed) throw new Error(`${failed} día(s) sin cerrar`);
}

const [cmd, arg, arg2, arg3] = process.argv.slice(2);
const run: Record<string, () => Promise<void> | void> = { grabar: () => record(Number(arg ?? 300)), cerrar: close, descargar: () => download(arg ?? "historial", arg2), verificar: () => verify(arg ?? "historial"), comparar: () => compare(arg!, arg2!, arg3!) };
if (cmd && run[cmd]) Promise.resolve().then(run[cmd]).catch((e) => { console.error(e); process.exit(1); });
