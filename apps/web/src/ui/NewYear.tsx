import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { msToNewYear, newYearOf } from "@transmi/application";
import { nowMs } from "../clock";
import { mapPadding } from "./layout";
import { useUi } from "./store";
import { useRide } from "./ride";
import { playFireworks } from "./fireworks";

/** Para verlos antes de la fecha: abrir la web con `?fuegos`. */
const PREVIEW = typeof location !== "undefined" && new URLSearchParams(location.search).has("fuegos");
export const useNewYear = create<{ on: boolean; year: number | null; play(): void }>((set) => ({ on: false, year: PREVIEW ? newYearOf(nowMs()) ?? new Date(nowMs()).getUTCFullYear() + 1 : newYearOf(nowMs()), play: () => set({ on: true }) }));

/** Quien está mirando un bus, una parada o un viaje tiene afán: ahí no salen solos. */
const busy = () => { const u = useUi.getState(); return !!(u.followId || u.stopId || u.routeId || u.groupIds || u.settingsOpen || u.sheet !== "peek" || u.tab === "viaje" || useRide.getState().busId || document.querySelector(".promo-scrim.on,.promo.on")); };

export function NewYear() {
  const { on, year } = useNewYear(), canvas = useRef<HTMLCanvasElement>(null);
  const [still] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);

  // la fecha se revisa cada minuto (alguien puede dejar la página abierta) y a las 0:00 en punto
  useEffect(() => {
    const check = () => { if (PREVIEW) return; const y = newYearOf(nowMs()); if (y !== useNewYear.getState().year) useNewYear.setState({ year: y }); };
    const id = setInterval(check, 60_000), wait = msToNewYear(nowMs()), exact = wait < 86_400_000 ? setTimeout(check, wait + 50) : 0;
    return () => { clearInterval(id); clearTimeout(exact); };
  }, []);
  // salen solos una vez por visita, cuando el mapa ya cargó; si se está ocupado, se espera un rato y luego se deja el botón
  useEffect(() => {
    if (!year) return;
    let tries = 0, id = 0;
    const go = () => { if (!busy() && !document.hidden) useNewYear.getState().play(); else if (++tries < 40) id = window.setTimeout(go, 3000); };
    id = window.setTimeout(go, PREVIEW ? 1500 : 2500);
    return () => clearTimeout(id);
  }, [year]);

  useEffect(() => {
    if (!on || !year) return;
    const end = () => useNewYear.setState({ on: false });
    if (still) { const id = setTimeout(end, 6000); addEventListener("pointerdown", end, { once: true, capture: true }); return () => { clearTimeout(id); removeEventListener("pointerdown", end, true); }; }
    let stop: (() => void) | undefined, gone = false;
    // un toque en cualquier parte los apaga, y ese toque sigue sirviendo para lo que era
    const tap = () => stop?.();
    void document.fonts.load('800 40px "TM Wide"', "¡Feliz año!").catch(() => undefined).then(() => {
      if (gone || !canvas.current) return;
      stop = playFireworks(canvas.current, () => { const p = mapPadding(); return { x: Math.max(8, p.left - 28), y: p.top - 10, w: innerWidth - Math.max(8, p.left - 28) - Math.max(8, p.right - 28), h: innerHeight - p.top - p.bottom + 20 }; }, year, end);
      addEventListener("pointerdown", tap, true); addEventListener("keydown", tap, true);
    });
    return () => { gone = true; stop?.(); removeEventListener("pointerdown", tap, true); removeEventListener("keydown", tap, true); };
  }, [on, year, still]);

  return <>
    {on && year && (still ? <div className="newyear still" aria-hidden><b>¡Feliz año {year}!</b></div> : <canvas ref={canvas} className="newyear" aria-hidden />)}
    <div className="newyear-say" role="status">{on && year ? `¡Feliz año ${year}!` : ""}</div>
  </>;
}
/** Botón para volver a verlos, solo esos días. */
export function NewYearButton() {
  const { on, year, play } = useNewYear();
  if (!year) return null;
  return <button className="fab glass" aria-label="Ver los fuegos artificiales de Año Nuevo" title="¡Feliz año!" disabled={on} onClick={() => { useUi.getState().setSheet("peek"); play(); }}>
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M12 8.5V3M12 21v-5.5M8.5 12H3M21 12h-5.500M9.500 9.500 5.700 5.700M18.300 18.300l-3.800-3.800M14.500 9.500l3.800-3.800M5.700 18.300l3.800-3.800" /></svg>
  </button>;
}
