/**
 * Registro de lo que TransMi LIVE aprende o estima por su cuenta: qué está ACTIVO en la app, qué está EN PRUEBA y qué es solo una HIPÓTESIS.
 *
 * Es la única llave de encendido: los programas que publican lo aprendido preguntan aquí (`learningOn`) y ponen `use: true` solo si está
 * activo; la app no usa nada que no lo traiga. Así nada experimental llega a los usuarios porque «ya pasó un umbral» o por olvido.
 *
 *   npx tsx tools/learning-registry.ts            rehace docs/APRENDIZAJES.md
 *   npx tsx tools/learning-registry.ts verificar  compara el registro con lo que está publicado ahora
 *
 * Política (dueño, 2026-12-26): recopilar → experimentar → validar con datos que no se usaron para aprender → pedirle el sí al dueño →
 * activar. Llegar a una cantidad de datos solo abre una revisión; nunca activa nada. `learningOn` devuelve falso mientras quede un requisito
 * de `checks` sin cumplir, aunque alguien escriba «activo».
 */
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import type { LearnedStopFix } from "@transmi/application";

export type LearningState = "activo" | "prueba" | "hipotesis" | "descartado";
export interface Learning {
  id: string; name: string; state: LearningState;
  /** Observado: salió de medir la calle. Calculado: una cuenta sobre lo observado. Inferido: se deduce algo que nadie midió. */
  kind: "observado" | "calculado" | "inferido";
  /** Qué es y de qué aprende. */
  what: string;
  /** Qué cambia en la app (activo) o qué cambiaría. */
  effect: string;
  evidence: string;
  /** Activo: quién dijo que sí y cuándo. De aquí en adelante, siempre «Dueño, AAAA-MM-DD». */
  approved?: string;
  /** Qué falta para subir de estado, o qué vigilar si ya está activo. */
  next: string;
  /** Lo que hay que comprobar antes de activarlo. `done`: fecha y resultado con sus números; sin eso, está pendiente. */
  checks?: readonly { what: string; done?: string }[];
  /** Dónde se enciende o se apaga. */
  key?: string;
  /** Nombres del código que solo pueden usar los archivos de `only` (empiezan por esa ruta). Lo vigila la prueba. */
  symbols?: string[]; only?: string[];
}

export const LEARNINGS: readonly Learning[] = [
  { id: "tiempos-por-tramo", name: "Tiempos reales entre paradas", state: "activo", kind: "observado",
    what: "Cuánto tardan de verdad los buses en cada tramo, por tipo de día y franja (`hop-stats`).",
    effect: "Llegadas, «Cómo llegar», «Voy en este bus» y el avance de los buses en el mapa.",
    evidence: "≈27.000 llegadas en hora pico (2026-11-17): el error típico bajó de 90/122/178 s a 51/63/100 s a 1/2/3 paradas. Avance en el mapa (2026-11-24, 130.606 comparaciones): de 182 m a 118 m.",
    approved: "Anterior al registro: se encendió el 2026-11-17 con su medida", next: "Volver a medir por franja; en pico de la tarde quedaba un adelanto de 29 s.", key: "`profile.json.gz` → `use`" },
  { id: "correccion-por-franja", name: "Corrección de segundos por franja", state: "activo", kind: "calculado",
    what: "Segundos que se suman a la próxima parada y a las demás para quitar el adelanto medido.",
    effect: "Llegadas.", evidence: "Medida en las cinco franjas entre el 2026-11-27 y el 2026-12-22 (madrugada: 31.471 pronósticos, sesgo 0/−3/−1 s).",
    approved: "Anterior al registro: se ajustó con cada medida, la última el 2026-12-22", next: "Volver a medir si cambian los horarios. Se apaga junto con los tiempos por tramo.", key: "`HOP_SPLIT_NEXT` y `HOP_SPLIT_LATER` en `tools/hopstats.ts`" },
  { id: "orden-de-paradas", name: "Orden de paradas aprendido", state: "prueba", kind: "observado",
    what: "Si los buses muestran, varios días, un orden distinto al oficial, se propone corregir la ruta.",
    effect: "Ninguno por sí solo: cada corrección espera el sí del dueño, una por una. Las aprobadas cambian las paradas de esa ruta.", evidence: "3 semanas de buses (2026-12-16): no contradicen el dato oficial en ninguna ruta, ni con umbrales flojos. Aún no se ha visto una corrección real.",
    next: "Estuvo activo del 2026-12-16 al 2026-12-26 sin corregir nada; el dueño pidió que cada corrección espere su sí. Al aparecer una se abre un aviso en GitHub; se revisa en la calle o con la información oficial.", key: "`APPROVED_STOP_FIXES` en `tools/learning-registry.ts`, una línea por corrección" },
  { id: "trasbordos", name: "Trasbordos de los usuarios", state: "prueba", kind: "observado",
    what: "Segundos caminando y lado de salida, anónimos, de quienes aceptan compartir.",
    effect: "Ninguno: se siguen recibiendo y guardando, pero el lado y los minutos que ve el usuario salen solo del plano de la estación. Activo, cambiaría «Sal a la izquierda/derecha» y los minutos del trasbordo.",
    evidence: "Sin validar en la calle: el GPS dentro de una estación puede fallar 20–30 m. Estuvo activo del 2026-12-22 al 2026-12-26 sin llegar a cambiar nada (0 trasbordos publicados en la red); el dueño lo pasó a prueba.",
    next: "Todo lo de la lista y el sí del dueño. Con 5 viajes en un trasbordo empieza la primera revisión; no lo activa. Límites de los datos: no llevan hora ni persona, así que no se puede separar hora pico de valle, ni saber si 5 viajes son de la misma persona (pedir días distintos).",
    checks: [
      { what: "Validar uno por uno los primeros trasbordos registrados." },
      { what: "Comprobar en la estación que la izquierda y la derecha son las correctas." },
      { what: "Verificar que los segundos caminando son razonables frente a la distancia y a una medida con reloj." },
      { what: "Evaluar con viajes de días que no se usaron para aprender, contra lo que la app ya dice sin aprender." },
      { what: "Comprobar que funciona en varias estaciones (vagones seguidos, puente, portales) y condiciones (entre semana y fin de semana)." },
      { what: "Tener la precisión medida (aciertos del lado, error en segundos) y un nivel de confianza por trasbordo." },
    ], key: "`tools/network-dto.ts` (no entran a la red si no está activo)" },
  { id: "espera-semaforos-medidos", name: "Espera en semáforos medidos a mano", state: "prueba", kind: "inferido",
    what: "El ciclo de los semáforos medidos con el cronómetro, comparado con los buses que se detienen y arrancan ahí.",
    effect: "Sumaría la espera en rojo a las llegadas.",
    evidence: "5 semáforos medidos y ninguno confirmado por los buses. En la Cra. 102B Bis con Calle 145, 68 % de los detenidos caen en el rojo y por azar sería 61 %.",
    next: "Que los buses lo confirmen, medir que las llegadas mejoran en días no vistos, y el sí del dueño. Antes del 2026-12-26 se encendía solo al confirmarse; ya no.",
    key: "`aprendizaje.json` → `use`", symbols: ["learnFromBuses", "busesConfirm"], only: ["packages/application/src/signal-", "tools/signal"] },
  { id: "color-del-semaforo", name: "Color del semáforo ahora", state: "prueba", kind: "inferido",
    what: "El color que debería tener un semáforo medido, según su ciclo.", effect: "Se ve solo en el modo de pruebas del dueño.",
    evidence: "Coincidió con la calle en un cruce (inicio del rojo a ≤0,7 s, 2026-11-17).", next: "No es para el público: alguien podría guiarse por la app para cruzar.",
    symbols: ["liveSignalColors", "useLiveSignals"], only: ["packages/application/src/signal-timing.ts", "apps/web/src/ui/SignalTimer.tsx", "apps/mobile/src/map/liveSignals.ts", "apps/mobile/src/map/TransitMap.tsx"] },
  { id: "historial-de-pasos", name: "Llegada y salida real en cada parada", state: "prueba", kind: "calculado",
    what: "A qué hora llegó y salió cada bus de cada parada según su GPS, con su margen de error.", effect: "Ninguno: solo se guarda.",
    evidence: "Grabando desde el 2026-12-26; falta auditar el primer día completo.", next: "30 días buenos antes de construir algo encima.",
    symbols: ["PassRecorder", "summarizeDay", "RawLog", "plannedTime"], only: ["packages/application/src/stop-passes.ts", "packages/application/src/raw-log.ts", "packages/application/src/planned-time.ts", "packages/application/src/history-check.ts", "tools/historia"] },
  { id: "retraso-oficial", name: "Retraso oficial guardado", state: "prueba", kind: "observado",
    what: "Cada valor de retraso que informa TransMilenio y cuándo.", effect: "La ficha del bus dice «Salió N min tarde» directo del dato oficial; nada se aprende ni se calcula con él.",
    evidence: "Sábado 2026-12-26: solo describe la salida; a mitad del viaje difiere 543 s de lo observado.", next: "Repetir la medida un día laboral.",
    symbols: ["DelayLog", "joinDelays", "delayAt"], only: ["packages/application/src/official-delay.ts", "tools/historia"] },
  { id: "ciclos-de-semaforos", name: "Aprender el ciclo de los semáforos con los buses", state: "hipotesis", kind: "inferido",
    what: "Que los buses detenidos bastan para saber el ciclo de un semáforo que nadie ha medido.", effect: "Llegadas y explicación de demoras.",
    evidence: "Solo una simulación: 1–5 semanas por franja si el ciclo es fijo; ~290 de 1.526 cruces tienen 20 observaciones por hora.",
    next: "Piloto en 10 cruces medidos por el dueño, tras 30 días buenos de historial." },
  { id: "comportamiento-del-bus", name: "Cuánto recupera o pierde un bus", state: "hipotesis", kind: "inferido",
    what: "Que el ritmo de un bus frente a lo normal de su ruta, tramo y franja anuncia cómo va a seguir.", effect: "Llegadas de ese bus.",
    evidence: "Primer indicio en contra (sábado 2026-12-26): el ritmo reciente casi no predice el siguiente (correlación 0,12–0,19; menos de 3 % de mejora). Solo 61 viajes comparables.",
    next: "Evaluarlo con 30 días buenos." },
  { id: "buses-compartidos", name: "Ver buses que solo reportan los usuarios", state: "hipotesis", kind: "observado",
    what: "Que las posiciones compartidas por quienes van en el bus completan las que TransMilenio no envía.", effect: "Buses de más en el mapa.",
    evidence: "Construido y nunca encendido.", next: "Decisión del dueño (la pospuso el 2026-12-21).", key: "`shareLive` y `sharedRidesUrl` en la configuración de cada app" },
  { id: "lluvia-y-eventos", name: "Efecto de la lluvia, cierres y eventos", state: "hipotesis", kind: "inferido",
    what: "Que la ciudad se mueve distinto, de forma predecible, en esos días.", effect: "Llegadas y avisos.", evidence: "Ninguna todavía.", next: "Encontrar una fuente abierta de lluvia y eventos." },
  { id: "huellas-de-semaforos", name: "Huellas de semáforos no medidos", state: "descartado", kind: "inferido",
    what: "En qué parte de una vuelta de 90 o 120 s se amontonan los buses detenidos.", effect: "Sumaba esperas a las llegadas.",
    evidence: "Medidas en hora valle (2026-11-27): no mejoran las llegadas.", next: "Solo volver a abrir si en hora pico mejoran. El archivo se sigue publicando apagado, y el informe de cruces de la web las muestra como estimación.",
    key: "`huellas.json` → `use`", symbols: ["signalFootprints"], only: ["packages/application/src/signal-", "tools/"] },
  { id: "tiempos-por-telefono", name: "Tiempos aprendidos en cada teléfono", state: "descartado", kind: "observado",
    what: "Cada teléfono aprendía por su cuenta cuánto tarda cada ruta.", effect: "Llegadas.",
    evidence: "2026-11-11: dos teléfonos mostraban tiempos distintos (125 s de diferencia típica) y erraba más que el valor fijo.", next: "Reemplazado por los tiempos entre paradas, iguales para todos.", key: "`TravelTimes.apply`" },
];

/** Números que la app YA usa y que nadie ha medido. No son aprendizajes, pero se listan para no tomarlos por hechos. */
export const ASSUMPTIONS: readonly { what: string; where: string; test: string }[] = [
  { what: "Un bus tarda 2 min en dar la vuelta en la cabecera y salir por la ruta de regreso.", where: "`TURNAROUND_S` · llegadas en portales y primeras paradas", test: "Con el historial de pasos: última llegada de una ruta contra la salida del mismo bus en la siguiente." },
  { what: "El lado de salida («a la izquierda/derecha») se deduce de la posición de los vagones.", where: "`exitTurn` · trasbordos", test: "Comprobarlo en estaciones reales o con los trasbordos compartidos." },
  { what: "Las cabinas del TransMiCable se mueven según la frecuencia oficial, no por GPS.", where: "`cable.ts` · mapa", test: "No hay datos en vivo del cable; se muestran como frecuencia." },
];

/** Encendidos antes de la política del 2026-12-26: los únicos activos que pueden no traer `checks`. No agregar nada aquí. */
export const BEFORE_POLICY: readonly string[] = ["tiempos-por-tramo", "correccion-por-franja"];

/** Correcciones del orden de paradas que el dueño aprobó: clave de `stopFixKey` → «Dueño, AAAA-MM-DD · cómo se comprobó». Lo que no esté aquí no se aplica. */
export const APPROVED_STOP_FIXES: Readonly<Record<string, string>> = {};
/** Identifica una corrección exacta: si cambia la ruta, una parada o sus vecinas, es otra y necesita otro sí. */
export const stopFixKey = (f: LearnedStopFix): string =>
  (f.kind === "add" ? [f.kind, f.route, f.stop, f.where, f.anchor, f.next ?? ""] : f.kind === "drop" ? [f.kind, f.route, f.stop, f.prev, f.next] : [f.kind, f.route, f.first, f.second]).join("|");
export const stopFixApproved = (f: LearnedStopFix, approved: Readonly<Record<string, string>> = APPROVED_STOP_FIXES): boolean => Object.hasOwn(approved, stopFixKey(f));

export const learningOn = (id: string): boolean => {
  const x = LEARNINGS.find((l) => l.id === id);
  if (!x) throw new Error(`«${id}» no está en el registro de aprendizajes (tools/learning-registry.ts)`);
  return x.state === "activo" && (x.checks ?? []).every((c) => c.done);
};

const TITLES: Record<LearningState, [string, string]> = {
  activo: ["Activos", "Cambian lo que ve el usuario."],
  prueba: ["En prueba", "Se miden o se guardan. No cambian lo que ve el usuario."],
  hipotesis: ["Hipótesis", "Ideas por comprobar. No hay nada funcionando."],
  descartado: ["Descartados", "Se midieron y no sirvieron. Se anotan para no repetirlos."],
};
export function learningDoc(): string {
  const out = ["# Qué aprende TransMi LIVE y en qué estado está", "",
    "<!-- Se genera con `npx tsx tools/learning-registry.ts`. No editar a mano: cambiar tools/learning-registry.ts. -->", "",
    "TransMi LIVE no solo consulta los datos de TransMilenio: construye conocimiento propio viendo cómo se mueve la ciudad. Este registro separa lo que ya se usa de lo que todavía se está probando.", "",
    "## Política para todo aprendizaje nuevo", "",
    "1. **Recopilar** datos, sin cambiar nada de lo que ve el usuario.", "2. **Experimentar** aparte, sobre lo guardado.", "3. **Validar** con datos que no se usaron para aprender: precisión medida, nivel de confianza y que mejore lo que la app ya hace.", "4. **Pedir el sí del dueño**, con los resultados a la vista.", "5. Solo entonces se **activa**.", "",
    "Juntar cierta cantidad de datos abre una revisión; nunca activa nada. El registro es la llave: si aquí no dice «activo», o queda algo de su lista sin comprobar, se publica apagado y la app no lo usa.", "",
    `Los que ya estaban activos antes de esta política (${LEARNINGS.filter((l) => BEFORE_POLICY.includes(l.id)).map((l) => l.name.toLowerCase()).join(", ")}) siguen encendidos, con la evidencia que tenían.`, "",
    "**Observado** = se midió en la calle · **Calculado** = una cuenta sobre lo observado · **Inferido** = se deduce algo que nadie midió.", ""];
  for (const s of ["activo", "prueba", "hipotesis", "descartado"] as const) {
    out.push(`## ${TITLES[s][0]}`, "", TITLES[s][1], "");
    for (const l of LEARNINGS.filter((x) => x.state === s)) {
      out.push(`### ${l.name} (${l.kind})`, "", l.what, "", `- **${s === "activo" || s === "prueba" ? "Efecto" : s === "hipotesis" ? "Qué cambiaría" : "Qué hacía"}:** ${l.effect}`, `- **Evidencia:** ${l.evidence}`,
        ...(l.approved ? [`- **Aprobado:** ${l.approved}`] : []), `- **${s === "activo" ? "Vigilar" : s === "descartado" ? "Nota" : "Falta"}:** ${l.next}`, ...(l.checks ? ["- **Antes de activarlo:**", ...l.checks.map((c) => `  - [${c.done ? "x" : " "}] ${c.what}${c.done ? ` (${c.done})` : ""}`)] : []), ...(l.key ? [`- **Dónde se enciende o apaga:** ${l.key}`] : []), "");
    }
  }
  out.push("## Correcciones de paradas aprobadas", "", ...(Object.keys(APPROVED_STOP_FIXES).length ? Object.entries(APPROVED_STOP_FIXES).map(([k, v]) => `- \`${k}\`: ${v}`) : ["Ninguna."]), "");
  out.push("## Supuestos en uso sin medir", "", "Números que la app ya usa y nadie ha comprobado. No son aprendizajes; se listan para no tomarlos por hechos.", "", "| Supuesto | Dónde | Cómo comprobarlo |", "| --- | --- | --- |", ...ASSUMPTIONS.map((a) => `| ${a.what} | ${a.where} | ${a.test} |`), "");
  return out.join("\n");
}

/** Lo publicado ahora mismo contra el registro. */
async function check(): Promise<boolean> {
  const { gunzipSync } = await import("node:zlib");
  let ok = true;
  for (const [id, file] of [["tiempos-por-tramo", "hop-stats/profile.json.gz"], ["orden-de-paradas", "stop-order/stop-fixes.json"], ["espera-semaforos-medidos", "signal-stats/aprendizaje.json"], ["huellas-de-semaforos", "signal-stats/huellas.json"]] as const) {
    const r = await fetch(`https://raw.githubusercontent.com/${process.env.GITHUB_REPOSITORY ?? "itsandresortiz/transmi-live"}/${file}?t=${Date.now()}`, { signal: AbortSignal.timeout(30_000) });
    if (!r.ok) { console.log(`⚠️ ${file}: no se pudo leer (${r.status})`); ok = false; continue; }
    const b = Buffer.from(await r.arrayBuffer()), use = (JSON.parse((file.endsWith(".gz") ? gunzipSync(b) : b).toString()) as { use?: boolean }).use === true, same = use === learningOn(id);
    console.log(`${same ? "✅" : "⚠️"} ${id}: registro ${learningOn(id) ? "activo" : "apagado"} · publicado ${use ? "encendido" : "apagado"}`);
    ok &&= same;
  }
  return ok;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === "verificar") void check().then((ok) => process.exit(ok ? 0 : 1));
  else { writeFileSync("docs/APRENDIZAJES.md", learningDoc()); console.log(`docs/APRENDIZAJES.md: ${readFileSync("docs/APRENDIZAJES.md", "utf8").split("\n").length} líneas`); }
}
