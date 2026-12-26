import { useEffect, useState } from "react";
import { AppState, type ImageSourcePropType, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Animated, { Easing, ReduceMotion, type SharedValue, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { StatusBar } from "expo-status-bar";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { create } from "zustand";
import { FIREWORKS, FIREWORK_COLORS, GREETING, ROCKET_S, SHADE, SHOW_S, SPARK_S, VEIL, fireworksDay, msToNewYear, newYearOf, type Firework } from "@transmi/application";
import { announce, useAccessibility } from "@/accessibility";
import { nowMs } from "@/clock";
import { useTestsMode } from "@/tests";
import { useLaunch } from "@/ui/Launch";
import { WIDE } from "@/ui/theme";

/**
 * Fuegos artificiales de Año Nuevo por encima de toda la pantalla (botones y barra incluidos; se montan en `app/_layout.tsx`), al abrir el mapa (1 al 5 de enero; guion en `packages/application/src/new-year.ts`). Cada explosión son dos
 * imágenes (`tools/fuegos.ts`) que crecen, caen y se apagan en el hilo de dibujo: todas las chispas se frenan igual, así que agrandar la
 * imagen da el mismo movimiento que mover cada una. Todo sale de un solo reloj (`t`, segundos) y solo existe mientras se ve.
 */
const A = {
  esfera: {
    dorado: [require("../../assets/fuegos/esfera-dorado-a.png"), require("../../assets/fuegos/esfera-dorado-b.png")], rojo: [require("../../assets/fuegos/esfera-rojo-a.png"), require("../../assets/fuegos/esfera-rojo-b.png")],
    azul: [require("../../assets/fuegos/esfera-azul-a.png"), require("../../assets/fuegos/esfera-azul-b.png")], verde: [require("../../assets/fuegos/esfera-verde-a.png"), require("../../assets/fuegos/esfera-verde-b.png")],
    morado: [require("../../assets/fuegos/esfera-morado-a.png"), require("../../assets/fuegos/esfera-morado-b.png")],
  } as Record<string, ImageSourcePropType[]>,
  anillo: { rojo: [require("../../assets/fuegos/anillo-rojo-a.png"), require("../../assets/fuegos/anillo-rojo-b.png")], azul: [require("../../assets/fuegos/anillo-azul-a.png"), require("../../assets/fuegos/anillo-azul-b.png")] } as Record<string, ImageSourcePropType[]>,
  sauce: { dorado: [require("../../assets/fuegos/sauce-a.png"), require("../../assets/fuegos/sauce-b.png")] } as Record<string, ImageSourcePropType[]>,
};
const ROCKET = require("../../assets/fuegos/cohete.png") as ImageSourcePropType, GLOW = require("../../assets/fuegos/brillo.png") as ImageSourcePropType;
const SHADOW = require("../../assets/fuegos/sombra.png") as ImageSourcePropType;
const HAPPY = [require("../../assets/fuegos/feliz-a.png"), require("../../assets/fuegos/feliz-b.png")] as ImageSourcePropType[], DIGITS = [require("../../assets/fuegos/cifras-a.png"), require("../../assets/fuegos/cifras-b.png")] as ImageSourcePropType[];
/** Medidas de `feliz-*.png` y de cada cifra de `cifras-*.png` (once casillas: 0–9 y «!»). */
const HAPPY_W = 1046, HAPPY_H = 265, DIGIT_W = 160, DIGIT_H = 230;

interface Store { on: boolean; /** Cuenta las funciones: cada una se monta de cero (repetirla a mitad de otra la dejaba encendida pero invisible). */ run: number; stopping: boolean; year: number | null; /** Último día en que salieron (`undefined`: aún leyéndolo del teléfono). */ last: string | null | undefined; begin(): void }
const SEEN = "tm.fuegos.v1";
const useStore = create<Store>((set) => ({ on: false, run: 0, stopping: false, year: newYearOf(nowMs()), last: undefined, begin: () => { const day = fireworksDay(nowMs()); set((s) => ({ on: true, run: s.run + 1, stopping: false, last: day })); void AsyncStorage.setItem(SEEN, day).catch(() => undefined); } }));
export const stopNewYear = () => { if (useStore.getState().on) useStore.setState({ stopping: true }); };
/** `shown`: si va el botón para repetirlos (esos días, o en el modo de pruebas del dueño para verlos antes). */
export function useNewYear(): { on: boolean; shown: boolean; play(): void } {
  const on = useStore((s) => s.on), year = useStore((s) => s.year), tests = useTestsMode((s) => s.on);
  return { on, shown: !!year || tests, play: useStore.getState().begin };
}
/** Los lanza solos una vez al día, con el mapa a la vista (`focused`) y nadie mirando un bus o una parada (`idle`), y a las 0:00 en punto. Al salir del mapa se apagan. */
export function useNewYearShow(focused: boolean, idle: boolean): void {
  const free = focused && idle, year = useStore((s) => s.year), last = useStore((s) => s.last), launched = useLaunch((s) => s.done);
  useEffect(() => { AsyncStorage.getItem(SEEN).catch(() => null).then((v) => { if (useStore.getState().last === undefined) useStore.setState({ last: v }); }); }, []);
  useEffect(() => { if (!focused) stopNewYear(); }, [focused]);
  useEffect(() => {
    if (!free) return;
    const check = () => { const y = newYearOf(nowMs()); if (y !== useStore.getState().year) useStore.setState({ year: y }); };
    check();
    const id = setInterval(check, 60_000), wait = msToNewYear(nowMs()), exact = wait < 86_400_000 ? setTimeout(check, wait + 50) : undefined;
    return () => { clearInterval(id); clearTimeout(exact); };
  }, [free]);
  useEffect(() => {
    if (!free || !year || last === undefined || last === fireworksDay(nowMs()) || !launched) return;
    const id = setTimeout(() => useStore.getState().begin(), 1800);      // el mapa ya cargó y se ubicó
    return () => clearTimeout(id);
  }, [free, year, last, launched]);
}

/** Pieza apagada: siempre el mismo objeto, así no se repinta en cada cuadro mientras no le toca. */
const OFF = { opacity: 0, transform: [{ translateY: 0 }, { scale: 0.001 }] }, OFF_FLASH = { opacity: 0, transform: [{ scale: 0.001 }] }, OFF_ROCKET = { opacity: 0, transform: [{ translateY: 0 }, { scaleY: 1 }] };
const spread = (t: number, k: number) => { "worklet"; return t <= 0 ? 0 : 1 - Math.exp(-k * t); };
const clamp = (x: number) => { "worklet"; return x < 0 ? 0 : x > 1 ? 1 : x; };

/** Mancha oscura detrás de cada explosión y del saludo: deja ver la app y aun así las chispas resaltan sobre lo blanco (igual que `shadeAt`). */
function Shade({ t, at, life, x, y, rx, ry, strength, fade = life * 0.45 }: { t: SharedValue<number>; at: number; life: number; x: number; y: number; rx: number; ry: number; strength: number; fade?: number }) {
  const style = useAnimatedStyle(() => { const u = t.value - at; return { opacity: strength * clamp(Math.min((u + 0.25) / 0.45, (life - u) / fade)) }; });
  return <Animated.Image source={SHADOW} fadeDuration={0} resizeMode="stretch" style={[styles.abs, { left: x - rx, top: y - ry, width: rx * 2, height: ry * 2 }, style]} />;
}
function Rocket({ t, at, x, y, from }: { t: SharedValue<number>; at: number; x: number; y: number; from: number }) {
  const style = useAnimatedStyle(() => {
    const u = (t.value - at) / ROCKET_S + 1;
    if (u <= 0 || u >= 1) return OFF_ROCKET;
    const e = 1 - (1 - u) * (1 - u);
    return { opacity: clamp(u * 6) * clamp((1 - u) * 8 + 0.3), transform: [{ translateY: (from - y) * (1 - e) }, { scaleY: 1 - 0.45 * u }] };
  });
  return <Animated.Image source={ROCKET} fadeDuration={0} style={[styles.abs, { left: x - 10, top: y - 10, width: 20, height: 100, transformOrigin: "top" }, style]} />;
}

function Burst({ t, f, x, y, r }: { t: SharedValue<number>; f: Firework; x: number; y: number; r: number }) {
  const willow = f.kind === "sauce", life = SPARK_S[f.kind], k = willow ? 2.1 : 3, [a, b] = A[f.kind][f.color] ?? A.esfera.dorado!, at = f.at;
  // las estelas (a) van dando paso a las chispas sueltas (b), que titilan y se apagan
  const move = (u: number) => { "worklet"; return [{ translateY: 0.055 * u * u * r * (willow ? 2.4 : 1.2) }, { scale: Math.max(0.001, spread(u, k)) }]; };
  const mid = willow ? 1.5 : 0.75, wide = willow ? 0.9 : 0.5;
  const trails = useAnimatedStyle(() => { const u = t.value - at; return u <= 0 || u >= life ? OFF : { opacity: 1 - clamp((u - mid + wide / 2) / wide), transform: move(u) }; });
  const sparks = useAnimatedStyle(() => { const u = t.value - at; if (u <= 0 || u >= life) return OFF;
    const end = clamp((life - u) / (life * 0.4)), tw = u > life * 0.45 ? 0.72 + 0.28 * Math.sin(u * 26) : 1; return { opacity: clamp((u - mid + wide) / wide) * end * tw, transform: move(u) }; });
  const flash = useAnimatedStyle(() => { const u = t.value - at; return u <= 0 || u >= 0.5 ? OFF_FLASH : { opacity: 0.6 * (1 - u / 0.5) ** 2, transform: [{ scale: 0.35 + 0.65 * spread(u, 6) }] }; });
  const size = r * 2 * 1.05, box = { left: x - size / 2, top: y - size / 2, width: size, height: size };
  return <>
    <Animated.Image source={GLOW} fadeDuration={0} style={[styles.abs, box, { tintColor: FIREWORK_COLORS[f.color] }, flash]} />
    <Animated.Image source={a!} fadeDuration={0} style={[styles.abs, box, trails]} />
    <Animated.Image source={b!} fadeDuration={0} style={[styles.abs, box, sparks]} />
  </>;
}

/** «¡Feliz año / 2027!» hecho de chispas: sale del centro de la explosión, titila y al final cae y se apaga. */
function Greeting({ t, year, cx, cy, width, r }: { t: SharedValue<number>; year: number; cx: number; cy: number; width: number; r: number }) {
  const k = width / HAPPY_W, h = HAPPY_H * k, dw = DIGIT_W * k, dh = DIGIT_H * k, chars = [...String(year)].map(Number).concat(10);
  const base = useAnimatedStyle(() => { const u = t.value - GREETING.at, o = Math.max(0, t.value - GREETING.out);
    return { opacity: u <= 0 ? 0 : clamp(u * 5) * clamp(1 - o / 1.2), transform: [{ translateY: o * o * 26 }, { scale: u <= 0 ? 0.001 : 1 - Math.exp(-4.2 * u) * Math.cos(u * 3.2) }] }; });
  const one = useAnimatedStyle(() => ({ opacity: 0.55 + 0.45 * Math.sin(t.value * 4.5) })), two = useAnimatedStyle(() => ({ opacity: 0.55 - 0.45 * Math.sin(t.value * 4.5) }));
  const flash = useAnimatedStyle(() => { const u = t.value - GREETING.at; return u <= 0 || u >= 0.6 ? { opacity: 0 } : { opacity: 0.55 * (1 - u / 0.6) ** 2 }; });
  const layer = (i: number) => (
    <View style={{ alignItems: "center" }}>
      <Animated.Image source={HAPPY[i]!} fadeDuration={0} style={{ width, height: h }} />
      <View style={{ flexDirection: "row", marginTop: -h * 0.14 }}>
        {chars.map((n, j) => <View key={j} style={{ width: n === 10 ? dw * 0.7 : dw, height: dh, overflow: "hidden", marginHorizontal: -dw * 0.05 }}><Animated.Image source={DIGITS[i]!} fadeDuration={0} style={{ position: "absolute", left: -n * dw - (n === 10 ? dw * 0.15 : 0), width: dw * 11, height: dh }} /></View>)}
      </View>
    </View>
  );
  const total = h * 0.86 + dh;
  return <>
    <Animated.Image source={GLOW} fadeDuration={0} style={[styles.abs, { left: cx - r, top: cy - r, width: r * 2, height: r * 2, tintColor: FIREWORK_COLORS.dorado }, flash]} />
    <Animated.View style={[styles.abs, { left: cx - width / 2, top: cy - total / 2, width, height: total }, base]}>
      <Animated.View style={[styles.abs, { left: 0, right: 0 }, one]}>{layer(0)}</Animated.View>
      <Animated.View style={[styles.abs, { left: 0, right: 0 }, two]}>{layer(1)}</Animated.View>
    </Animated.View>
  </>;
}

/** Va de último en la pantalla raíz para quedar encima de todo. No recibe toques: el que los apaga sigue sirviendo para lo que era. */
export function NewYearLayer() {
  const on = useStore((s) => s.on), run = useStore((s) => s.run), insets = useSafeAreaInsets();
  return on ? <><StatusBar style="light" /><NewYear key={run} top={insets.top} bottom={insets.bottom} /></> : null;
}
/** `top`, `bottom`: la cámara y la barra del sistema; los fuegos se reparten en lo que queda. */
export function NewYear({ top, bottom }: { top: number; bottom: number }) {
  const { width, height } = useWindowDimensions(), { reduceMotion } = useAccessibility();
  const [year] = useState(() => newYearOf(nowMs()) ?? new Date(nowMs()).getUTCFullYear() + 1), stopping = useStore((s) => s.stopping);
  const t = useSharedValue(0), seen = useSharedValue(1);
  const area = { x: 0, y: top, w: width, h: height - top - bottom }, min = Math.min(area.w, area.h), floor = area.y + area.h * 1.05, wide = Math.min(area.w * 0.96, 560);

  useEffect(() => {
    announce(`¡Feliz año ${year}!`);
    const secs = reduceMotion ? 6 : SHOW_S, run = useStore.getState().run, off = () => { if (useStore.getState().run === run) useStore.setState({ on: false, stopping: false }); };
    t.value = withTiming(secs, { duration: secs * 1000, easing: Easing.linear, reduceMotion: ReduceMotion.Never });      // es el reloj de la función: con «Reducir movimiento» saltaba al final y el saludo quedaba sin fondo oscuro
    const ids = [setTimeout(off, secs * 1000)];
    // cada explosión se siente en la mano: suave las pequeñas, un poco más las grandes y la más fuerte la del saludo (iPhone y Android)
    const buzz = (at: number, style: Haptics.ImpactFeedbackStyle) => { ids.push(setTimeout(() => { if (!useStore.getState().stopping) void Haptics.impactAsync(style).catch(() => undefined); }, at * 1000)); };
    if (!reduceMotion) {
      for (const f of FIREWORKS) buzz(f.at, f.r >= 0.36 ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
      buzz(GREETING.at, Haptics.ImpactFeedbackStyle.Heavy);
    }
    // al salir del mapa a media función también se termina (si no, al volver empezaría otra vez)
    // en segundo plano los temporizadores se detienen y al volver sonarían todas las vibraciones juntas
    const app = AppState.addEventListener("change", (s) => { if (s === "background") off(); });
    return () => { ids.forEach(clearTimeout); app.remove(); off(); };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!stopping) return;
    seen.value = withTiming(0, { duration: 300 });
    const run = useStore.getState().run, id = setTimeout(() => { if (useStore.getState().run === run) useStore.setState({ on: false, stopping: false }); }, 320);
    return () => clearTimeout(id);
  }, [stopping, seen]);

  const all = useAnimatedStyle(() => ({ opacity: seen.value }));
  const end = reduceMotion ? 6 : SHOW_S;
  const veil = useAnimatedStyle(() => ({ opacity: (reduceMotion ? 0.72 : VEIL) * clamp(Math.min(t.value / 0.9, (end - t.value) / 1.4)) }));
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, all]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[StyleSheet.absoluteFill, styles.veil, veil]} />
      {reduceMotion ? <Animated.View style={[StyleSheet.absoluteFill, styles.still, { paddingTop: top, paddingBottom: bottom }]}><Text style={styles.text}>¡Feliz año {year}!</Text></Animated.View> : <>
        {FIREWORKS.map((f, i) => { const r = f.r * min * 1.45; return <Shade key={`s${i}`} t={t} at={f.at} life={SPARK_S[f.kind]} x={area.x + f.x * area.w} y={area.y + f.y * area.h + r * 0.06} rx={r} ry={r} strength={SHADE} />; })}
        <Shade t={t} at={GREETING.at} life={GREETING.out - GREETING.at + 1.2} fade={1.2} x={area.x + GREETING.x * area.w} y={area.y + GREETING.y * area.h} rx={wide * 0.75} ry={wide * 0.5} strength={SHADE} />
        {FIREWORKS.map((f, i) => { const x = area.x + f.x * area.w, y = area.y + f.y * area.h; return <View key={i} style={StyleSheet.absoluteFill}><Rocket t={t} at={f.at} x={x} y={y} from={floor} /><Burst t={t} f={f} x={x} y={y} r={f.r * min} /></View>; })}
        <Rocket t={t} at={GREETING.at} x={area.x + GREETING.x * area.w} y={area.y + GREETING.y * area.h} from={floor} />
        <Greeting t={t} year={year} cx={area.x + GREETING.x * area.w} cy={area.y + GREETING.y * area.h} width={wide} r={min * 0.7} />
      </>}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  abs: { position: "absolute" },
  veil: { backgroundColor: "#000" },
  still: { alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  text: { fontFamily: WIDE, fontSize: 40, lineHeight: 46, color: "#ffd36b", textAlign: "center" },
});
