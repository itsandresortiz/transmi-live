import { useEffect, useState } from "react";
import { type LitSignal, litSignals, litTick, measuredSignals } from "@transmi/application";
import { nowMs } from "@/clock";

/** Solo en modo de pruebas: los semáforos medidos a mano (guardados en el proyecto) con la luz que deberían tener ahora, según su ciclo.
 *  No se muestra a los usuarios (ver 07-decisions: alguien podría guiarse por la app para cruzar). */
const URL = "https://raw.githubusercontent.com/itsandresortiz/transmi-live/main/tools/data/mediciones-semaforos.json";
const NONE: LitSignal[] = [];
let measured: ReturnType<typeof measuredSignals> | null = null;

export function useLiveSignals(enabled: boolean): readonly LitSignal[] {
  const [lit, setLit] = useState<readonly LitSignal[]>(NONE);
  useEffect(() => {
    if (!enabled) { setLit(NONE); return; }
    let gone = false, last = "", id: ReturnType<typeof setTimeout>;
    if (!measured) void fetch(`${URL}?t=${Math.floor(Date.now() / 60_000)}`).then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) measured = measuredSignals(d); }).catch(() => undefined);
    const step = () => {
      if (gone) return;
      const list = measured ? litSignals(measured, nowMs()) : NONE, key = JSON.stringify(list);
      if (key !== last) { last = key; setLit(list); }
      id = setTimeout(step, litTick(list));      // seguido mientras una luz se funde con otra; si no, 4 veces por segundo
    };
    step();
    return () => { gone = true; clearTimeout(id); };
  }, [enabled]);
  return lit;
}
