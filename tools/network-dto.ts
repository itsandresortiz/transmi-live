/**
 * Convierte el GTFS reducido (gtfs-lite.zip, ~17 MB de tablas) en la red ya procesada que usa la app (network.json.gz, ~2 MB):
 * rutas, paradas y trazados listos, con las coordenadas a 5 decimales (~1 m). Así el teléfono no tiene que descomprimir y leer
 * 50 MB de texto al abrir: baja mucho menos y arranca varias veces más rápido, sobre todo en teléfonos modestos.
 *
 * Escribe también `network2.json.gz` al lado (formato compacto, ver `compact.ts`): lo leen las apps nuevas; el de siempre queda para las viejas.
 *
 * Uso: npx tsx tools/network-dto.ts <gtfs-lite.zip> <network.json.gz>     (lo corre el workflow «GTFS diario»)
 *      CORRECCIONES=<stop-fixes.json> …   aplica también el orden de paradas aprendido de los buses (`tools/stoporder.ts`)
 */
import { learningOn, stopFixApproved, stopFixKey } from "./learning-registry";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { TEMP_NOTICES, applyCurbFixes, type CurbFix, applyStopPatches, applyTempNewStops, applyTempStopChanges, bogotaDate, compactNetwork, parseGtfsLite } from "@transmi/infrastructure";
import { applyLearnedStopFixes, type LearnedStopFix } from "@transmi/application";
import { learnedTransferOf } from "@transmi/domain";

const [src, out] = process.argv.slice(2);
if (!src || !out) { console.error("Uso: npx tsx tools/network-dto.ts <gtfs-lite.zip> <network.json.gz>"); process.exit(1); }
const r5 = (n: number) => Math.round(n * 1e5) / 1e5;

void (async () => {
  const dto = await parseGtfsLite(new Uint8Array(readFileSync(src)).buffer as ArrayBuffer);
  // las correcciones y los cierres temporales de hoy van ya aplicados: así les llegan también a las apps publicadas (que traen la lista vieja)
  applyStopPatches(dto);
  // paraderos del SITP que el GTFS deja en la mitad de la calzada: al andén (ver `applyCurbFixes`)
  const curb = join(dirname(fileURLToPath(import.meta.url)), "data", "paraderos-anden.json");
  if (existsSync(curb)) console.log(`paraderos al andén: ${applyCurbFixes(dto, JSON.parse(readFileSync(curb, "utf8")) as CurbFix[])}`);
  // orden de paradas aprendido de los buses (solo correcciones con evidencia fuerte; cada una se apaga sola si el GTFS ya cambió)
  const fx = process.env.CORRECCIONES;
  if (fx && existsSync(fx)) {
    try {
      const file = JSON.parse(readFileSync(fx, "utf8")) as { fixes?: LearnedStopFix[] };
      // cada corrección espera el sí del dueño (APPROVED_STOP_FIXES en tools/learning-registry.ts), diga lo que diga el archivo
      const all = file.fixes ?? [], fixes = all.filter((f) => stopFixApproved(f));
      for (const f of all) if (!stopFixApproved(f)) console.log(`orden aprendido, SIN APLICAR (falta el sí del dueño): ${f.why} · ${stopFixKey(f)}`);
      const names = new Map(dto.routes.map((r) => [r.id, r.shortName])), known = new Set(dto.stops.map((s) => s.id));
      for (const f of applyLearnedStopFixes(dto.shapes, (id) => names.get(id), (id) => known.has(id), fixes)) console.log(`orden aprendido: ${f.why}`);
    } catch (e) { console.log("correcciones aprendidas ilegibles, se ignoran:", (e as Error).message); }
  }
  for (const a of applyTempNewStops(dto)) console.log(`vagón nuevo: ${a.stop.name} (${a.routes.map((r) => r.route).join(", ")})`);
  for (const c of applyTempStopChanges(dto)) console.log(`cambio temporal: ${c.route} ${c.stop}${c.replaceWith ? ` → ${c.replaceWith}` : " (se salta)"}`);
  // los avisos de cierres y aperturas van dentro de la red: la app muestra los de este archivo (no los que trae compilados), así uno nuevo
  // o corregido les llega a todos sin versión nueva. Solo los que no han vencido; la app filtra por fecha los que aún no empiezan.
  const today = bogotaDate(Date.now());
  dto.notices = TEMP_NOTICES.filter((n) => n.to >= today).map((n) => ({ ...n }));
  console.log(`avisos en la red: ${dto.notices.length}`);
  // trasbordos aprendidos de los viajes de todos (anónimos; función «viajes» → compartidos/aprendizaje.json). Solo pares con paradas que
  // existen y con datos suficientes; la app decide con `learnedTransferOf` (≥5 datos y ≥75 % de acuerdo en el lado).
  const lt = process.env.APRENDIZAJE;
  // En prueba no se escriben: así tampoco los usan las apps ya instaladas. Los datos se siguen juntando en el servidor.
  if (lt && existsSync(lt) && learningOn("trasbordos")) {
    try {
      const file = JSON.parse(readFileSync(lt, "utf8")) as { transfers?: { a: string; b: string; n: number; w?: number | null; r: number; l: number }[] };
      const known = new Set(dto.stops.map((s) => s.id));
      dto.transfersOn = true;
      dto.transfers = (file.transfers ?? [])
        .filter((x) => typeof x.a === "string" && typeof x.b === "string" && known.has(x.a) && known.has(x.b) && learnedTransferOf(x))
        .map((x) => ({ a: x.a, b: x.b, n: x.n | 0, ...(x.w != null ? { w: Math.round(x.w) } : {}), r: x.r | 0, l: x.l | 0 }));
      console.log(`trasbordos aprendidos: ${dto.transfers.length}`);
    } catch (e) { console.log("trasbordos aprendidos ilegibles, se ignoran:", (e as Error).message); }
  }
  for (const s of dto.stops) { s.lat = r5(s.lat); s.lon = r5(s.lon); }
  for (const sh of dto.shapes) sh.pts = sh.pts.map(r5);
  const gz = gzipSync(JSON.stringify({ v: 1, ...dto }), { level: 9 });
  writeFileSync(out, gz);
  const gz2 = gzipSync(JSON.stringify(compactNetwork(dto)), { level: 9 }), out2 = out.replace(/network\.json\.gz$/, "network2.json.gz");
  if (out2 !== out) { writeFileSync(out2, gz2); console.log(`${out2}: ${(gz2.length / 1e6).toFixed(2)} MB (formato compacto)`); }
  console.log(`${out}: ${dto.routes.length} rutas, ${dto.stops.length} paradas, ${dto.shapes.length} trazados, ${(gz.length / 1e6).toFixed(2)} MB`);
})();
