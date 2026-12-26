/**
 * Copia semanal de lo aprendido (2026-12-26): qué cambió entre dos versiones y con qué parámetros se aprendió cada una.
 */
/** Diferencia entre dos contenidos JSON, dato por dato. `top`: los cambios de número más grandes (ruta del dato, antes, después). */
export interface LearnedChange { total: number; same: number; changed: number; added: number; removed: number; /** Cambio típico de los números que cambiaron, en %. */ typical: number | null; top: [string, number, number][] }
function* leaves(x: unknown, path = ""): Generator<[string, unknown]> {
  if (x && typeof x === "object") { for (const [k, v] of Object.entries(x)) if (path || k !== "updated") yield* leaves(v, path ? `${path}/${k}` : k); }
  else yield [path, x];
}
export function diffLearned(before: unknown, after: unknown, keep = 25): LearnedChange {
  const old = new Map(leaves(before)), out: LearnedChange = { total: 0, same: 0, changed: 0, added: 0, removed: 0, typical: null, top: [] }, rel: number[] = [], nums: [string, number, number][] = [];
  for (const [k, v] of leaves(after)) {
    out.total++;
    if (!old.has(k)) { out.added++; continue; }
    const o = old.get(k);
    old.delete(k);
    if (o === v) { out.same++; continue; }
    out.changed++;
    if (typeof o === "number" && typeof v === "number") { nums.push([k, o, v]); if (o) rel.push(Math.abs((v - o) / o) * 100); }
  }
  out.removed = old.size;
  rel.sort((a, b) => a - b);
  if (rel.length) out.typical = Math.round(rel[rel.length >> 1]! * 10) / 10;
  out.top = nums.sort((a, b) => Math.abs(b[2] - b[1]) - Math.abs(a[2] - a[1])).slice(0, keep);
  return out;
}
/** Parámetros de un algoritmo, leídos de su código: las constantes en MAYÚSCULAS con un valor escrito ahí mismo. */
export function readParams(source: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of source.split("\n")) {
    if (!/^(export )?const [A-Z]/.test(line)) continue;
    for (const m of line.matchAll(/\b([A-Z][A-Z0-9_]*)(?::[^=]+)? = (-?\d[\d._]*(?=[,;\s])|true|false|null|\[[^\]]*\]|\{[^}]*\}|"[^"]*")/g)) out[m[1]!] = m[2]!;
  }
  return out;
}
