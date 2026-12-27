import { useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import { nowMs } from "../clock";
import { type LitSignal, litSignals, type SignalColor as Color, type SignalMark as Mark, SIGNAL_COLOR_NAMES as NAMES, lastSession, measuredSignals, opposite, signalModelAt, signalNow, summarize } from "@transmi/application";

/**
 * Cronómetro de semáforos (solo en el modo de pruebas, `?pruebas`): el dueño mira un semáforo desde la calle o la ventana y toca
 * «Verde», «Amarillo» o «Rojo» cada vez que cambia. Con eso se mide el ciclo real (cuánto dura cada color) para compararlo con lo que
 * aprenden los buses. Las marcas se guardan en este navegador; «Copiar medidas» las deja listas para pegarlas en el chat.
 * La hora es la del servidor de datos (`nowMs`), la misma con que se comparan los reportes de los buses.
 */
export interface TimedSignal { lon: number; lat: number; title: string; text: string; tm: boolean }

const KEY = "tm.semaforo.marcas.v1";
const idOf = (s: TimedSignal) => `${s.lat.toFixed(6)},${s.lon.toFixed(6)}`;
function loadAll(): Record<string, Mark[]> { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Mark[]>; } catch { return {}; } }
function saveAll(v: Record<string, Mark[]>) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* sin almacenamiento: quedan solo en pantalla */ } }

export const useSignalTimer = create<{ s: TimedSignal | null; open(s: TimedSignal): void; close(): void }>((set) => ({
  s: null, open: (s) => set({ s }), close: () => set({ s: null }),
}));

/** Los semáforos medidos con su luz de ahora (para pintarlos en el mapa). */
export function liveSignals(t: number): LitSignal[] {
  // las de este navegador y, para los semáforos que no se midieron aquí, las guardadas en el proyecto
  const local = loadAll(), ids = new Set([...Object.keys(shared), ...Object.keys(local)]);
  return litSignals([...ids].map((id) => {
    // el que sigue a otro usa solo las marcas de ese otro (las propias son pocas, de otra hora o del color contrario); los demás, las
    // guardadas en el proyecto más las de este navegador, juntas (así el semáforo y los que lo siguen nunca se desfasan entre sí)
    const src = follows.get(id) ?? id, [lat, lon] = id.split(",").map(Number);
    return { lat: lat!, lon: lon!, marks: sameMarks(src, mergeMarks(shared[src] ?? [], local[src] ?? [])), inverse: inverse.has(id) };
  }), t);
}
const marksCache = new Map<string, Mark[]>();
/** La misma lista de antes si no cambió: así `litSignals` no vuelve a armar los planes en cada paso. */
function sameMarks(id: string, marks: Mark[]): Mark[] {
  const old = marksCache.get(id);
  if (old && old.length === marks.length && old.every((m, i) => m.t === marks[i]!.t && m.c === marks[i]!.c)) return old;
  marksCache.set(id, marks); return marks;
}
/** Junta dos listas de marcas sin repetir, en orden. */
function mergeMarks(a: readonly Mark[], b: readonly Mark[]): Mark[] {
  const seen = new Set<string>(), out: Mark[] = [];
  for (const m of [...a, ...b]) { const k = `${m.t}|${m.c}`; if (!seen.has(k)) { seen.add(k); out.push(m); } }
  return out.sort((x, y) => x.t - y.t);
}
const COLORS: Record<Color, string> = { g: "#16a34a", y: "#f5b301", r: "#dc2626" };
const secs = (ms: number) => `${Math.round(ms / 1000)} s`;
const clock = (t: number) => new Intl.DateTimeFormat("es-CO", { hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true, timeZone: "America/Bogota" }).format(new Date(t));

/** Medidas guardadas en el proyecto (`tools/data/mediciones-semaforos.json`), para verlas desde cualquier navegador. */
let shared: Record<string, Mark[]> = {};
/** Semáforos guardados que alternan con otro (p. ej. el de TransMilenio): su color es el contrario. */
let inverse = new Set<string>();
/** Semáforos que siguen a otro (igual o al revés): usan solo las marcas de ese otro, para no desfasarse entre ellos. */
let follows = new Map<string, string>();      // semáforo → al que sigue
/** Lo que dicen los buses de cada semáforo medido (rama `signal-stats`, se recalcula cada 10 min con `tools/signalstats.ts`). */
let learned: Record<string, { text?: string; ultimas24h?: { text?: string; n?: number } }> = {};
let learnedAt = "";
export async function loadSharedMeasurements(): Promise<void> {
  try {
    const r = await fetch("https://raw.githubusercontent.com/itsandresortiz/transmi-live/main/tools/data/mediciones-semaforos.json", { cache: "no-cache" });
    if (r.ok) {
      const list = measuredSignals(await r.json()), key = (m: { lat: number; lon: number }) => `${m.lat.toFixed(6)},${m.lon.toFixed(6)}`;
      shared = Object.fromEntries(list.map((m) => [key(m), m.marks]));
      inverse = new Set(list.filter((m) => m.inverse).map(key));
      follows = new Map(list.filter((m) => m.follows && m.ref).map((m) => [key(m), key(m.ref!)]));
    }
  } catch { /* sin conexión: solo las de este navegador */ }
  try {
    const r = await fetch("https://raw.githubusercontent.com/itsandresortiz/transmi-live/signal-stats/aprendizaje.json", { cache: "no-cache" });
    if (r.ok) { const j = (await r.json()) as { updated?: string; semaforos?: typeof learned }; learned = j.semaforos ?? {}; learnedAt = j.updated ?? ""; }
  } catch { /* sin conexión */ }
}

export function SignalTimer() {
  const s = useSignalTimer((x) => x.s), close = useSignalTimer((x) => x.close);
  const [all, setAll] = useState(loadAll);
  const [msg, setMsg] = useState("");
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(id); }, []);
  // todas las marcas de este semáforo: las guardadas en el proyecto más las de este navegador (sin repetir). Las nuevas se guardan aquí y
  // «Copiar» las entrega juntas, así nunca se pierden ni quedan escondidas detrás de las guardadas
  const id = s ? idOf(s) : "", own = useMemo(() => all[id] ?? [], [all, id]);
  const marks = useMemo(() => {
    const seen = new Set<string>(), out: Mark[] = [];
    const src = follows.get(id);
    if (src) return mergeMarks(shared[src] ?? [], all[src] ?? []);      // sigue a otro semáforo: sus tiempos son los de ese
    for (const m of [...(shared[id] ?? []), ...own]) { const k = `${m.t}|${m.c}`; if (!seen.has(k)) { seen.add(k); out.push(m); } }
    return out.sort((a, b) => a.t - b.t);
  }, [own, id, all]);
  if (!s) return null;
  const add = (c: Color) => { const next = { ...all, [id]: [...own, { t: nowMs(), c }] }; setAll(next); saveAll(next); if (navigator.vibrate) navigator.vibrate(30); };
  const undo = () => { if (!own.length) return; const next = { ...all, [id]: own.slice(0, -1) }; setAll(next); saveAll(next); };
  const clear = () => { if (!confirm("¿Borrar las marcas de este semáforo hechas en este navegador?")) return; const next = { ...all }; delete next[id]; setAll(next); saveAll(next); };
  const session = lastSession(marks), sum = summarize(session), last = marks[marks.length - 1], model = signalModelAt(marks, nowMs()), live = model ? signalNow(model, nowMs()) : null;
  const sessions = marks.length ? marks.reduce((n, m, i) => n + (i > 0 && m.t - marks[i - 1]!.t > 5 * 60_000 ? 1 : 0), 1) : 0;
  const copy = async () => {
    const data = { semaforo: { titulo: s.title, lat: s.lat, lon: s.lon, transmilenio: s.tm }, resumen: sum.text, marcas: marks.map((m) => [new Date(m.t).toISOString(), NAMES[m.c]]) };
    const txt = `Medidas del semáforo ${s.title}${s.tm ? " (TM)" : ""}\n${sum.text}\n${JSON.stringify(data)}`;
    try { await navigator.clipboard.writeText(txt); setMsg("Copiado: pégalo en el chat."); }
    catch { try { await navigator.share?.({ text: txt }); } catch { setMsg("No se pudo copiar."); } }
  };
  const copyAll = async () => {
    const local = loadAll(), keys = new Set([...Object.keys(local), ...Object.keys(shared)]);
    const merged = [...keys].map((key) => { const seen = new Set<string>(); return [key, [...(shared[key] ?? []), ...(local[key] ?? [])].filter((m) => { const k = `${m.t}|${m.c}`; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.t - b.t)] as [string, Mark[]]; });
    const data = merged.filter(([, m]) => m.length).map(([key, m]) => ({ semaforo: key, resumen: summarize(lastSession(m)).text, marcas: m.map((x) => [new Date(x.t).toISOString(), NAMES[x.c]]) }));
    const txt = `Medidas de ${data.length} semáforo${data.length === 1 ? "" : "s"} (TransMi LIVE)\n${JSON.stringify(data)}`;
    try { await navigator.clipboard.writeText(txt); setMsg(`Copiadas las medidas de ${data.length} semáforo${data.length === 1 ? "" : "s"}: pégalas en el chat.`); }
    catch { try { await navigator.share?.({ text: txt }); } catch { setMsg("No se pudo copiar."); } }
  };
  const btn = (c: Color, label: string, bg: string) => <button className="btn" style={{ flex: 1, minHeight: 64, fontSize: 17, background: bg, color: c === "y" ? "#111" : "#fff" }} onClick={() => add(c)}>{label}</button>;
  return (
    <div className="glass" role="dialog" aria-label="Cronómetro del semáforo" style={{ position: "fixed", zIndex: 70, left: "50%", transform: "translateX(-50%)", bottom: "calc(16px + env(safe-area-inset-bottom,0px))", width: "min(94vw,440px)", padding: 14, borderRadius: 20 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <small className="kick">Cronómetro (pruebas){s.tm ? " · semáforo de TransMilenio" : ""}</small>
          <div style={{ fontWeight: 700, fontSize: 16 }}>{s.title}</div>
        </div>
        <button className="btn" aria-label="Cerrar" onClick={close}>✕</button>
      </div>
      <p className="cs" style={{ fontSize: 12.5, margin: "6px 0 10px", opacity: 0.8 }}>{s.text}</p>
      <div style={{ display: "flex", gap: 8 }}>{btn("g", "Verde", "#16a34a")}{btn("y", "Amarillo", "#f5b301")}{btn("r", "Rojo", "#dc2626")}</div>
      <p style={{ fontSize: 14, margin: "10px 0 4px" }}>{last ? `Último: ${NAMES[last.c]} a las ${clock(last.t)} · hace ${secs(nowMs() - last.t)}` : "Toca el color en el momento en que cambia la luz."}</p>
      <p className="cs" style={{ fontSize: 13.5, margin: "0 0 8px" }}>{sessions > 1 ? `Medición más reciente (${session.length} marcas; ${sessions} mediciones guardadas)` : `${marks.length} marcas`} · {sum.text}</p>
      {live ? (
        <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "0 0 10px", padding: "8px 10px", borderRadius: 12, background: "var(--hover)" }}>
          <span aria-hidden style={{ width: 22, height: 22, borderRadius: 11, background: COLORS[live.c], boxShadow: `0 0 12px ${COLORS[live.c]}` }} />
          <span style={{ fontSize: 15, fontWeight: 650 }}>Debería estar en {NAMES[live.c]} · cambia en {Math.ceil(live.left / 1000)} s</span>
        </div>
      ) : null}
      {learned[id] ? (
        <p className="cs" style={{ fontSize: 12.5, margin: "0 0 8px" }}>
          <b>Lo que dicen los buses</b>{learnedAt ? ` (${clock(Date.parse(learnedAt))})` : ""}: {(learned[id]!.ultimas24h?.n ?? 0) >= 30 ? `(últimas 24 h) ${learned[id]!.ultimas24h!.text}` : `(últimos 7 días) ${learned[id]!.text}`}
        </p>
      ) : null}
      {live ? <p className="cs" style={{ fontSize: 12, margin: "-4px 0 8px", opacity: 0.75 }}>Es una predicción con tus medidas de esta hora del día (cada hora puede tener otro plan). Si no coincide con la calle, vuelve a medir.</p> : marks.length ? <p className="cs" style={{ fontSize: 12, margin: "0 0 8px", opacity: 0.75 }}>No hay medidas cerca de esta hora del día (±3 h): mide 2–3 vueltas para ver el color en vivo a esta hora.</p> : null}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button className="btn primary" onClick={() => void copy()} disabled={!marks.length}>Copiar medidas</button>
        <button className="btn" onClick={() => void copyAll()}>Copiar todos</button>
        <button className="btn" onClick={undo} disabled={!own.length}>Deshacer</button>
        <button className="btn" onClick={clear} disabled={!own.length}>Borrar</button>
      </div>
      {msg ? <p className="cs" style={{ marginTop: 6 }}>{msg}</p> : null}
    </div>
  );
}
