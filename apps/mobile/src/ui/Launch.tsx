import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { create } from "zustand";
import { useAccessibility } from "@/accessibility";
import { transit } from "@/composition-root";
import { downText } from "@/lastService";

/** Avisa al resto de la app cuándo terminó la pantalla de arranque (p. ej. para no mostrar la bienvenida encima). */
export const useLaunch = create<{ done: boolean }>(() => ({ done: false }));

const MIN_MS = 600;        // no parpadea si todo carga muy rápido
const MAX_MS = 8000;       // si ni siquiera cargan las rutas, igual se entra a la app
const WAIT_LIVE_MS = 1000; // con las rutas ya cargadas, cuánto se espera a los primeros buses antes de entrar (se cuenta desde que cargan las rutas). Era 4,5 s:
                           // la app se sentía lenta; si los buses tardan más, llegan solos al mapa y al inicio, que ya dicen «Buscando buses»
const TOTAL_MS = 480;      // la salida: impulso + el bus que crece y se abre (rápida, como al abrir X)
const PUSH = 0.22;         // parte de la salida que dura el impulso (el bus se encoge un poco)
const END_SCALE = 14;      // tamaño final del bus: su ventana ya cubre la pantalla (más grande solo costaba más dibujarlo)
const RED = "#e11d2e";

/**
 * El bus del ícono, dibujado en las mismas medidas que la imagen de arranque del teléfono (`assets/splash-bus.png`, 110 puntos de ancho):
 * así no hay ningún salto entre la imagen fija que pone el sistema al tocar el ícono y esta pantalla. Las medidas salen del ícono de
 * 1024 (el bus ocupa de x 290 a 738 y de y 245 a 742); aquí se pasan a puntos con `K`.
 */
const IMG_W = 110, K = IMG_W / 448, IMG_H = 497 * K;
const u = (n: number) => n * K;
/** Hueco del bus (por dentro del marco): por ahí se ve la app al abrirse. Está un poco arriba del centro de la imagen. */
// 6 unidades más grande por cada lado que el hueco real: su borde queda debajo del marco rojo y no se ve una línea negra entre los dos
const HOLE = { top: u(38), width: u(370), height: u(320) };
const HOLE_DY = HOLE.top + HOLE.height / 2 - IMG_H / 2;      // cuánto más arriba queda el centro del hueco que el de la imagen (negativo = arriba)
const clamp01 = (x: number) => { "worklet"; return x < 0 ? 0 : x > 1 ? 1 : x; };

/**
 * Pantalla de arranque, como al abrir X: fondo negro (también en modo claro) y el bus rojo del ícono al centro, quieto mientras carga
 * (igual a la imagen del sistema; los faros latían, pero casi no se notaba y competía con la carga). Cuando está lista, el bus toma impulso, crece muy rápido y su ventana se abre hasta dejar ver la app.
 * Con «Reducir movimiento» solo se desvanece.
 */
export function Launch() {
  const { width, height } = useWindowDimensions();
  const { reduceMotion } = useAccessibility();
  useSyncExternalStore((l) => transit.subscribe(l), () => transit.version);
  const [elapsed, setElapsed] = useState(0);
  const [phase, setPhase] = useState<"on" | "leaving" | "gone">("on");
  const t = useSharedValue(0);

  useEffect(() => { const t0 = Date.now(), id = setInterval(() => setElapsed(Date.now() - t0), 200); return () => clearInterval(id); }, []);

  const routes = transit.network.routes.size > 0, buses = transit.fleet.size;
  // El tiempo de espera de los buses se cuenta desde que cargan las rutas, no desde que abrió la app: al procesar las rutas el teléfono se ocupa
  // un momento y el reloj de la pantalla saltaba de golpe pasando el límite, antes de que alcanzaran a llegar los buses.
  const routesAt = useRef<number | null>(null);
  if (routes && routesAt.current == null) routesAt.current = Date.now();
  const sinceRoutes = routesAt.current == null ? 0 : Date.now() - routesAt.current;
  const ready = (routes && (buses > 0 || sinceRoutes >= WAIT_LIVE_MS) && elapsed >= MIN_MS) || (!routes && elapsed >= MAX_MS);
  // La salida se lanza una sola vez y sus esperas solo se cancelan si la pantalla se desmonta. (Antes dependía de `phase`: al pasar a
  // «saliendo» React limpiaba el efecto y cancelaba la espera de dos cuadros, y la pantalla se quedaba en el bus para siempre.)
  const started = useRef(false);
  const timers = useRef<{ raf: number; ids: ReturnType<typeof setTimeout>[] }>({ raf: 0, ids: [] });
  useEffect(() => () => { cancelAnimationFrame(timers.current.raf); timers.current.ids.forEach(clearTimeout); }, []);
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    setPhase("leaving");
    const ms = reduceMotion ? 300 : TOTAL_MS;
    const finish = () => { setPhase("gone"); useLaunch.setState({ done: true }); };
    // se espera un par de cuadros antes de arrancar: justo al estar lista la app dibuja el mapa y los primeros buses, y si la salida
    // empieza en ese mismo instante se pierden cuadros (se veía a saltos y lenta)
    timers.current.raf = requestAnimationFrame(() => { timers.current.raf = requestAnimationFrame(() => {
      t.value = withTiming(1, { duration: ms, easing: Easing.linear });
      if (!reduceMotion) timers.current.ids.push(setTimeout(() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium), ms * PUSH));   // un toque justo cuando el bus se lanza
      timers.current.ids.push(setTimeout(finish, ms + 40));
    }); });
    // por si el teléfono no llega a pintar esos cuadros (p. ej. la app pasó a segundo plano): se entra igual
    timers.current.ids.push(setTimeout(finish, ms + 1500));
  }, [ready, reduceMotion, t]);

  // tamaño del bus en cada momento: 1 → 0,82 (impulso, frenando suave) → END_SCALE (acelerando, como si se viniera encima)
  const still = reduceMotion;
  const scaleAt = (v: number) => {
    "worklet";
    if (still) return 1;
    if (v <= PUSH) { const p = clamp01(v / PUSH); return 1 - 0.18 * (1 - (1 - p) * (1 - p)); }
    const p = clamp01((v - PUSH) / (1 - PUSH));
    return 0.82 + (END_SCALE - 0.82) * p * p * p;
  };

  // fondo negro entero mientras carga; cuando el bus se lanza, lo reemplaza el marco negro con el hueco del bus (por donde se ve la app)
  const solid = useAnimatedStyle(() => ({ opacity: still ? 1 - t.value : t.value > PUSH ? 0 : 1 }));
  // mientras crece, la ventana sube hasta el centro de la pantalla (si no, las patas del bus taparían abajo hasta el final)
  const lift = (v: number) => { "worklet"; const p = clamp01((v - PUSH) / (1 - PUSH)); return -HOLE_DY * scaleAt(v) * p * p; };
  // al final todo se desvanece: la ventana ya cubre la pantalla y no queda ningún borde
  const tail = (v: number) => { "worklet"; return 1 - clamp01((v - 0.72) / 0.28); };
  // El marco negro alrededor de la ventana son cuatro piezas del tamaño de la pantalla que solo se deslizan hasta los bordes de la ventana
  // (antes era un borde gigante que se agrandaba 26 veces y costaba mucho dibujarlo). La ventana es recta: sus esquinas quedan bajo el
  // marco rojo del bus, que sí es redondeado.
  const edge = (v: number, d: number) => { "worklet"; return lift(v) + scaleAt(v) * d; };   // dónde cae en pantalla un punto del bus a `d` de su centro
  const shown = () => { "worklet"; return !still && t.value > PUSH ? tail(t.value) : 0; };
  const top = useAnimatedStyle(() => ({ opacity: shown(), transform: [{ translateY: edge(t.value, HOLE.top - IMG_H / 2) - height }] }));
  const bottom = useAnimatedStyle(() => ({ opacity: shown(), transform: [{ translateY: edge(t.value, HOLE.top + HOLE.height - IMG_H / 2) }] }));
  const left = useAnimatedStyle(() => ({ opacity: shown(), transform: [{ translateX: -scaleAt(t.value) * HOLE.width / 2 - width }] }));
  const right = useAnimatedStyle(() => ({ opacity: shown(), transform: [{ translateX: scaleAt(t.value) * HOLE.width / 2 }] }));
  const bus = useAnimatedStyle(() => ({ opacity: still ? 1 - t.value : tail(t.value), transform: [{ translateY: still ? 0 : lift(t.value) }, { scale: scaleAt(t.value) }] }));
  // la franja y los faros del bus se van al abrirse: así queda una ventana limpia
  const inner = useAnimatedStyle(() => ({ opacity: still ? 1 : 1 - clamp01((t.value - PUSH) / 0.12) }));
  if (phase === "gone") return null;

  const line = !routes ? "Preparando rutas y paradas" : buses > 0 ? `${buses.toLocaleString("es-CO")} buses en la calle ahora` : downText().offline ? "Sin conexión; abrimos con lo guardado" : "Buscando buses en vivo";
  const cx = width / 2, cy = height / 2;
  // cada pieza del marco, puesta con su borde en el centro de la pantalla; el desplazamiento la lleva al borde de la ventana
  const piece = { position: "absolute" as const, width, height, backgroundColor: "#000" };
  return (
    <View style={styles.overlay} pointerEvents={phase === "on" ? "auto" : "none"} accessibilityViewIsModal accessible accessibilityLabel={`Abriendo TransMi LIVE. ${line}`}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: "#000" }, solid]} />
      <Animated.View pointerEvents="none" style={[piece, { left: 0, top: cy }, top]} />
      <Animated.View pointerEvents="none" style={[piece, { left: 0, top: cy }, bottom]} />
      <Animated.View pointerEvents="none" style={[piece, { left: cx, top: 0 }, left]} />
      <Animated.View pointerEvents="none" style={[piece, { left: cx, top: 0 }, right]} />
      {/* el bus, centrado como la imagen de arranque del sistema */}
      <Animated.View pointerEvents="none" style={[{ position: "absolute", left: cx - IMG_W / 2, top: cy - IMG_H / 2, width: IMG_W, height: IMG_H }, bus]}>
        <View style={[styles.body, { borderColor: RED }]} />
        <Animated.View style={[StyleSheet.absoluteFill, inner]}>
          <View style={[styles.band, { backgroundColor: RED }]} />
          {[u(81), u(283)].map((left) => (
            <View key={left} style={[styles.lampBox, { left }]}>
              <View style={[styles.lamp, { backgroundColor: RED }]} />
            </View>
          ))}
        </Animated.View>
        <View style={[styles.leg, { left: u(114), backgroundColor: RED, transform: [{ rotate: "19.7deg" }] }]} />
        <View style={[styles.leg, { left: u(290), backgroundColor: RED, transform: [{ rotate: "-19.7deg" }] }]} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, zIndex: 100, elevation: 100 },
  // marco del bus: borde grueso redondeado (en el ícono: trazo de 44 sobre un rectángulo de 402 × 352 con esquinas de 72)
  body: { position: "absolute", left: u(1), top: 0, width: u(446), height: u(396), borderWidth: u(44), borderRadius: u(94) },
  band: { position: "absolute", left: u(23), top: u(201), width: u(402), height: u(44) },
  lampBox: { position: "absolute", top: u(258), width: u(84), height: u(84) },
  lamp: { ...StyleSheet.absoluteFill, borderRadius: u(42) },
  leg: { position: "absolute", top: u(370.5), width: u(44), height: u(127), borderRadius: u(22) },
});
