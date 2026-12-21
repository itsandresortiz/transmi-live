import { type ReactNode, useLayoutEffect, useRef } from "react";

/** Texto de una sola línea: si no cabe, corre despacio hacia la izquierda como una cinta (detrás entra otra vez por la derecha) para poder
 *  leerlo completo. Antes iba y volvía, y al devolverse no se alcanzaba a leer. Quieto si el aparato pide menos movimiento. */
export function Marquee({ children }: { children: ReactNode }) {
  const box = useRef<HTMLSpanElement>(null), first = useRef<HTMLSpanElement>(null);
  const last = useRef(-1);
  const measure = () => {
    const b = box.current, f = first.current; if (!b || !f) return;
    const w = Math.ceil(f.getBoundingClientRect().width);           // una copia, con su espacio al final
    const on = w - parseFloat(getComputedStyle(f).paddingRight || "0") - b.clientWidth > 4;
    if (Math.abs(w - last.current) < 3 && on === b.classList.contains("on")) return;     // el texto cambia cada segundo: no se reinicia por unos píxeles
    last.current = w;
    b.classList.toggle("on", on);
    b.style.setProperty("--shift", `${w}px`);
    b.style.setProperty("--dur", `${(w / 30 + 1.6).toFixed(1)}s`);   // ~30 px por segundo y una pausa al empezar cada vuelta
  };
  useLayoutEffect(measure);
  useLayoutEffect(() => {
    const b = box.current; if (!b || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure); ro.observe(b);
    return () => ro.disconnect();
  }, []);
  return <span className="mq" ref={box}><span className="mqi"><span className="mqa" ref={first}>{children}</span><span className="mqa mqb" aria-hidden="true">{children}</span></span></span>;
}
