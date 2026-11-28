/**
 * Revisa las horas que la ficha de una ruta muestra para un bus en sus próximas paradas, segundo a segundo, con lotes reales guardados:
 * cuántas se quedan en «10 s», cuántas veces una parada más lejos dice menos que la anterior y los saltos de más de 45 s.
 * Uso: LOTES=<carpeta con <ms>.pb> [NEW=1] npx tsx tools/etatimeline.ts   (NEW=1: con busStopTimes; sin él, como antes del 2026-11-28)
 */
import { TransitState, shownArrival, busStopTimes } from "@transmi/application";
import { buildNetwork, decodePositions, parseGtfsLite } from "@transmi/infrastructure";
import { gunzipSync } from "node:zlib";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const REPO = "itsandresortiz/transmi-live";
async function main() {
  const g = await fetch(`https://raw.githubusercontent.com/${REPO}/live-data/gtfs-lite.zip`);
  const st = new TransitState();
  st.setNetwork(buildNetwork(await parseGtfsLite(new Uint8Array(await g.arrayBuffer()))));
  try { const h = await fetch(`https://raw.githubusercontent.com/${REPO}/hop-stats/profile.json.gz`); st.hopProfile.load(JSON.parse(gunzipSync(new Uint8Array(await h.arrayBuffer())).toString())); } catch {}
  console.log("perfil", st.hopProfile.size, "apply", st.hopProfile.apply, "semáforos", st.signalWaits.size);
  const DIR = process.env.LOTES!;
  const batches = readdirSync(DIR).filter((x) => x.endsWith(".pb")).sort().map((f) => ({ r: decodePositions(new Uint8Array(readFileSync(join(DIR, f)))), at: Number(f.slice(0, -3)) }));
  const prev = new Map<string, number>();  // bus|stop -> remaining shown last second
  const stats = { samples: 0, dropNoBatch: 0, dropBatch: 0, riseBatch: 0, nonMono: 0, floor: 0, kChange: 0 };
  const examples: string[] = [];
  let watched: string[] = [];
  for (let b = 0; b < batches.length - 1; b++) {
    const B = batches[b]!; st.applyPositions(B.r, B.at);
    if (b === 0) watched = [...st.fleet.values()].filter((v) => v.system === "troncal" || v.system === "zonal").map((v) => v.id).filter((_, i) => i % 15 === 0);
    for (let t = B.at; t < batches[b + 1]!.at; t += 1000) {
      const now = t / 1000;
      for (const id of watched) {
        const v = st.fleet.get(id); if (!v) continue;
        const seq = st.sequenceForDisplay(v); if (!seq) continue;
        const k = seq.index; let last = -1;
        const NEW = process.env.NEW === "1", bt = NEW ? busStopTimes(st, v, seq.shape, k, t, 6) : null;
        const from = bt ? bt.nextIndex : k + 1;
        for (let i = from; i <= Math.min(seq.shape.stopIds.length - 1, from + 5); i++) {
          const at = bt ? bt.at.get(i)! : shownArrival(st, v, seq.shape, k, i, t), rem = at - now, key = `${id}|${seq.shape.stopIds[i]}`;
          stats.samples++;
          if (rem <= 10.5) stats.floor++;
          if (last >= 0 && rem < last - 1) { stats.nonMono++; if (examples.length < 40) examples.push(`no-mono ${id} ${v.routeId} i=${i - k} ${last.toFixed(0)}→${rem.toFixed(0)}`); }
          last = rem;
          const p = prev.get(key);
          if (p != null) {
            const d = rem - (p - 1);
            const fresh = t === B.at;
            if (d < -45) { fresh ? stats.dropBatch++ : stats.dropNoBatch++; if (examples.length < 40) examples.push(`baja${fresh ? "(lote)" : ""} ${id} ${v.routeId} i=${i - k} ${p.toFixed(0)}→${rem.toFixed(0)}`); }
            if (d > 45 && fresh) stats.riseBatch++;
          }
          prev.set(key, rem);
        }
      }
    }
  }
  console.log(stats); console.log(examples.join("\n"));
}
main();
