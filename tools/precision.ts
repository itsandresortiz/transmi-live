/**
 * Mide qué tan cerca queda el bus dibujado de lo que TransMilenio informa después.
 *
 * Baja las posiciones directamente de TransMilenio cada pocos segundos (~4 min), reproduce el movimiento con el mismo motor de la app
 * entre un lote y el siguiente y, cuando llega un reporte nuevo de un bus, compara dónde estaba dibujado a la hora de ese reporte
 * con la posición que el bus informó. También mide cuánto se aleja de su ruta.
 * Referencia: dejar el bus quieto en su último reporte (sin predicción).
 *
 * También compara el adelanto con los tiempos reales por tramo (`hopWeight`, perfil publicado en la rama `hop-stats`).
 *
 * Uso: npx tsx tools/precision.ts [segundos] [espera_entre_descargas]
 *      LOTES=<carpeta> npx tsx tools/precision.ts   (lotes ya guardados: archivos `<ms>.pb`, la hora de descarga en milisegundos)
 */
import { DEFAULT_MOTION, MotionEngine, type MotionParams, TransitState } from "@transmi/application";
import { DEFAULT_PREDICTION, RoadPath, distanceMeters, toWorld, type VehicleReport } from "@transmi/domain";
import { buildNetwork, decodePositions, parseGtfsLite } from "@transmi/infrastructure";
import { gunzipSync } from "node:zlib";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const SECONDS = Number(process.argv[2] ?? 270), GAP_MS = Number(process.argv[3] ?? 8) * 1000;
const REPO = process.env.GITHUB_REPOSITORY ?? "itsandresortiz/transmi-live";
const pct = (a: number[], p: number) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))]! : NaN; };
const f = (a: number[]) => `n=${a.length} mediana=${pct(a, 0.5).toFixed(1)} p75=${pct(a, 0.75).toFixed(1)} p90=${pct(a, 0.9).toFixed(1)} m`;

async function main() {
  const g = await fetch(`https://raw.githubusercontent.com/${REPO}/live-data/gtfs-lite.zip`);
  const st = new TransitState();
  st.setNetwork(buildNetwork(await parseGtfsLite(new Uint8Array(await g.arrayBuffer()))));

  // 1) captura de lotes reales
  const batches: { reports: VehicleReport[]; at: number }[] = [];
  let lastSig = "";
  const DIR = process.env.LOTES;
  if (DIR) for (const f of readdirSync(DIR).filter((x) => x.endsWith(".pb")).sort()) batches.push({ reports: decodePositions(new Uint8Array(readFileSync(join(DIR, f)))), at: Number(f.slice(0, -3)) / 1000 });
  const end = DIR ? 0 : Date.now() + SECONDS * 1000;
  while (Date.now() < end) {
    try {
      const r = await fetch("https://gtfs.transmilenio.gov.co/positions.pb", { headers: { "User-Agent": "Mozilla/5.0 (transmi-live)" } });
      const buf = new Uint8Array(await r.arrayBuffer());
      const sig = Buffer.from(buf).toString("base64").slice(0, 64) + buf.length;
      if (r.ok && sig !== lastSig) { lastSig = sig; batches.push({ reports: decodePositions(buf), at: Date.now() / 1000 }); console.log(`lote ${batches.length}: ${batches.at(-1)!.reports.length} buses`); }
    } catch (e) { console.log("descarga falló", e instanceof Error ? e.message : e); }
    await new Promise((r) => setTimeout(r, GAP_MS));
  }
  if (batches.length < 3) { console.log("Muy pocos lotes (¿es de madrugada?). No se mide."); return; }
  console.log("intervalos entre lotes (s):", batches.slice(1).map((b, i) => (b.at - batches[i]!.at).toFixed(0)).join(","));

  // 2) reproducción con el motor de la app, para varias políticas de predicción (misma captura)
  const net = st.network;
  let profile: unknown = null;
  try {
    const h = await fetch(`https://raw.githubusercontent.com/${REPO}/hop-stats/profile.json.gz`);
    profile = JSON.parse(gunzipSync(new Uint8Array(await h.arrayBuffer())).toString());
  } catch (e) { console.log("sin perfil de tramos:", e instanceof Error ? e.message : e); }
  let ms = 0;
  // paradas en una cuadrícula de ~110 m para saber rápido si un punto queda a menos de 35 m de una
  const stopGrid = new Map<string, { x: number; y: number }[]>();
  const gk = (w: { x: number; y: number }) => `${Math.floor(w.x * 360000)},${Math.floor(w.y * 360000)}`;
  for (const sp of net.stops.values()) { const w = toWorld(sp.position), k = gk(w); (stopGrid.get(k) ?? stopGrid.set(k, []).get(k)!).push(w); }
  const nearStop = (w: { x: number; y: number }) => {
    const [cx, cy] = gk(w).split(",").map(Number) as [number, number];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const q of stopGrid.get(`${cx + dx},${cy + dy}`) ?? []) if (distanceMeters(q, w) < 35) return true;
    return false;
  };
  const evaluate = (gain: number, extra: Partial<MotionParams> = {}, maxSeconds = 90) => {
    (DEFAULT_PREDICTION as { gain: number }).gain = gain;
    (DEFAULT_PREDICTION as { maxSeconds: number }).maxSeconds = maxSeconds;
    const state = new TransitState(); state.setNetwork(net);
    if (profile) state.hopProfile.load(profile);
    const t0 = performance.now();
    const eng = new MotionEngine(state, { ...DEFAULT_MOTION, ...extra });
    const paths = new Map<string, RoadPath[]>();
    const pathsOf = (rid: string) => paths.get(rid) ?? (paths.set(rid, (net.shapes.get(rid) ?? []).filter((x) => x.points.length > 1).map((x) => new RoadPath(x.points))), paths.get(rid)!);
    const err = { model: [] as number[], held: [] as number[], along: [] as number[], lat: [] as number[], signed: [] as number[], still: [] as number[] };
    const lag: number[] = [];
    // dónde se dibujó cada bus en los últimos ~4 min. Hace falta guardar varios intervalos: TransMilenio entrega hoy cada posición con
    // 30–90 s de atraso, así que el reporte que dice dónde estaba el bus en el instante T llega uno o varios lotes después de T.
    const HIST_S = 240;
    const hist = new Map<string, { t: number; x: number; y: number }[]>();
    const gap: number[] = [], lagAll: number[] = [];
    // ¿dónde se queda quieto el bus dibujado? (cerca de una parada o en plena calle); muestras de 1 s de buses con dato
    const last = new Map<string, { x: number; y: number }>();
    let stillAtStop = 0, stillElsewhere = 0, movingS = 0;
    for (let k = 0; k < batches.length; k++) {
      const b = batches[k]!;
      if (k > 0) {
        for (const r of b.reports) {
          const h = hist.get(r.id), prev = state.fleet.get(r.id);
          if (prev && r.reportedAt !== prev.reportedAt) { gap.push(r.reportedAt - prev.reportedAt); lagAll.push(b.at - r.reportedAt); }
          if (!h || !prev || r.reportedAt === prev.reportedAt) continue;
          const rw = toWorld(r.position);
          if (distanceMeters(prev.world, rw) < 15) {                // parado: no mide el movimiento, pero sí cuánto se le adelantó de más
            let b2 = h[0]!; for (const p of h) if (Math.abs(p.t - r.reportedAt) < Math.abs(b2.t - r.reportedAt)) b2 = p;
            if (Math.abs(b2.t - r.reportedAt) <= 1.2) err.still.push(distanceMeters(b2, rw));
            continue;
          }
          let best = h[0]!; for (const p of h) if (Math.abs(p.t - r.reportedAt) < Math.abs(best.t - r.reportedAt)) best = p;
          if (Math.abs(best.t - r.reportedAt) > 1.2) continue;
          err.model.push(distanceMeters(best, rw)); err.held.push(distanceMeters(prev.world, rw)); lag.push(b.at - r.reportedAt);
          const ps = pathsOf(prev.routeId); let bp: { s: number; dist: number } | null = null, bi = -1;
          ps.forEach((p, i2) => { const h2 = p.project(rw, 0, 0, 120); if (h2 && (!bp || h2.dist < bp.dist)) { bp = h2; bi = i2; } });
          if (bp && bi >= 0) { const sh = ps[bi]!.project(best, 0, 0, 200); if (sh) { const d = sh.s - (bp as { s: number }).s; err.along.push(Math.abs(d)); err.signed.push(d); err.lat.push(sh.dist); } }
        }
      }
      state.applyPositions(b.reports, b.at * 1000);
      const next = batches[k + 1]; if (!next) break;
      let tick = 0;
      for (let t = b.at; t < next.at; t += 0.25, tick++) for (const v of state.fleet.values()) {
        const w = eng.step(v, t);
        if (tick % 4) continue;                    // el motor avanza 4 veces por segundo, como en la app; se guarda una muestra por segundo
        const l = hist.get(v.id) ?? hist.set(v.id, []).get(v.id)!;
        l.push({ t, x: w.x, y: w.y });
        const pv = last.get(v.id); last.set(v.id, { x: w.x, y: w.y });
        if (pv && t - v.reportedAt < 150) {
          if (distanceMeters(pv, w) < 0.4) { if (nearStop(w)) stillAtStop++; else stillElsewhere++; } else movingS++;
        }
        while (l.length && l[0]!.t < t - HIST_S) l.shift();
      }
    }
    ms = (performance.now() - t0) / Math.max(1, batches.length - 1);
    return { err, lag, gap, lagAll, still: { atStop: stillAtStop, elsewhere: stillElsewhere, moving: movingS } };
  };
  const base = evaluate(0.5, { hopWeight: 0, hopWeightStill: 0 });
  console.log("\n=== PRECISIÓN (buses que se movieron más de 15 m entre reportes; " + base.err.model.length + " muestras) ===");
  console.log("Sin predicción (quieto en el último reporte):", f(base.err.held));
  console.log("Distancia a la ruta (a lo ancho):", f(base.err.lat));
  console.log(`Retraso entre el reporte y su llegada: mediana ${pct(base.lag, 0.5).toFixed(1)} s, p90 ${pct(base.lag, 0.9).toFixed(1)} s`);
  console.log(`Cada cuánto cambia el reporte de un mismo bus (s): mediana ${pct(base.gap, 0.5).toFixed(0)}, p10 ${pct(base.gap, 0.1).toFixed(0)}, p90 ${pct(base.gap, 0.9).toFixed(0)} (n=${base.gap.length})`);
  console.log(`Edad del GPS al llegar el lote, todos los reportes nuevos (s): mediana ${pct(base.lagAll, 0.5).toFixed(0)}, p10 ${pct(base.lagAll, 0.1).toFixed(0)}, p90 ${pct(base.lagAll, 0.9).toFixed(0)}`);
  console.log("--- políticas (ganancia = fracción de la velocidad medida que realmente avanza) ---");
  const row = (label: string, r: ReturnType<typeof evaluate>) => {
    const q = r.still, stillAll = q.atStop + q.elsewhere, tot = stillAll + q.moving;
    console.log(`${label.padEnd(48)} error ${f(r.err.model)} | quietos: ${f(r.err.still)} | sesgo ${pct(r.err.signed.map((x) => x), 0.5).toFixed(1)} m | detenido ${(100 * stillAll / Math.max(1, tot)).toFixed(0)} % del tiempo, de eso en parada ${(100 * q.atStop / Math.max(1, stillAll)).toFixed(0)} %`);
  };
  // vigente: ganancia 0,4 / 150 s + tramos peso 1 (quieto 0,25)
  if (process.env.TODO) row("antes (tramos, espera repartida)", evaluate(0.4, { hopWeight: 1, hopWeightStill: 0.25, dwellScale: 0, holdAtOwnStop: false }, 150));
  row("tramos + espera, sin rodar a su parada", evaluate(0.4, { hopWeight: 1, hopWeightStill: 0.25, dwellScale: 1, holdAtOwnStop: false }, 150));
  for (const [r, a] of [[150, 350], [80, 200], [60, 150], [120, 250]] as const) row(`+ adelantado espera en SU parada (${r} m / ${a} m)`, evaluate(0.4, { hopWeight: 1, hopWeightStill: 0.25, dwellScale: 1, holdAtOwnStop: true, holdRollMeters: r, holdRollAheadMeters: a }, 150));
  // como lo hace el otro proyecto: sigue con la velocidad medida 30 s tras el reporte y frena en 15 s (≈ 37,5 s de avance), sin tramos
  if (process.env.TODO) {
    row("velocidad medida 30 s + frenar 15 s (sin tramos)", evaluate(1, { hopWeight: 0, hopWeightStill: 0, holdAtOwnStop: false, dwellScale: 0 }, 37.5));
    row("quieto en el último reporte", evaluate(0, { hopWeight: 0, hopWeightStill: 0, creep: 0, holdAtOwnStop: false }, 0));
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
