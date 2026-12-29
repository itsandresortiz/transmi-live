import { useEffect, useState, type ReactNode } from "react";
import { AppState, Platform, Pressable, StyleSheet, Switch, Text, View, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Animated, { Easing, FadeInDown, LinearTransition, interpolateColor, useAnimatedStyle, useDerivedValue, useSharedValue, withRepeat, withSpring, withTiming } from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { SymbolView, type SFSymbol } from "@/ui/Symbol";
import { useAccessibility } from "@/accessibility";
import { lift, radius, space, type, useColors } from "./theme";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Un toque suave al elegir algo, en iPhone y en Android (en Android con el efecto del sistema, que respeta lo que la persona tenga puesto). */
export function tick(kind: "tap" | "select" = "tap"): void {
  if (Platform.OS === "ios") void Haptics.selectionAsync();
  else if (Platform.OS === "android") {
    const click = () => Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Context_Click).catch(() => undefined);
    // el toque de selector solo existe desde Android 14: en los anteriores, el normal
    if (kind === "select") void Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Segment_Tick).catch(click); else void click();
  }
}

/* ---------- movimiento de las listas (todo respeta «Reducir movimiento»: Reanimated lo apaga solo) ---------- */
/** Las filas de una lista nueva entran subiendo un poco, una tras otra (solo las primeras: más abajo no se ven y gastarían). */
export const enterRow = (i: number) => FadeInDown.duration(260).delay(Math.min(i, 6) * 40);
/** Cuando una fila crece, se encoge o cambia de lugar, las demás se acomodan con un resorte en vez de saltar. */
export const smoothLayout = LinearTransition.springify().damping(22).stiffness(240);
/** Para lo que se abre y se cierra (el tablero de una estación): frena suave y no se pasa. Con el resorte, el tablero, cada parada y cada bus
 *  rebotaban a la vez (el dueño, 2026-12-29: «rebota demasiado feo»). */
export const foldLayout = LinearTransition.duration(260).easing(Easing.out(Easing.cubic));

/** Cualquier cosa tocable se hunde un poco al presionarla y vuelve con un resorte, como en iOS. */
export function Tap({ children, style, haptic = true, still = false, onPress, ...rest }: PressableProps & { children: ReactNode; style?: StyleProp<ViewStyle>; haptic?: boolean; /** Para tarjetas grandes con mucho texto: al tocarlas se atenúan un instante en vez de encogerse (encoger un bloque grande deja las letras borrosas un momento). */ still?: boolean }) {
  const { reduceMotion } = useAccessibility();
  const scale = useSharedValue(1);
  const anim = useAnimatedStyle(() => (still ? { opacity: 0.55 + 0.45 * ((scale.value - 0.96) / 0.04) } : { transform: [{ scale: scale.value }] }));
  return (
    <AnimatedPressable
      hitSlop={12}
      {...rest}
      onPressIn={() => { if (!reduceMotion) scale.value = still ? withTiming(0.96, { duration: 80 }) : withSpring(0.96, { damping: 18, stiffness: 420 }); }}
      onPressOut={() => { if (!reduceMotion) scale.value = still ? withTiming(1, { duration: 180 }) : withSpring(1, { damping: 14, stiffness: 300 }); }}
      onPress={(e) => { if (haptic) tick(); onPress?.(e); }}
      style={[style, anim]}
    >
      {children}
    </AnimatedPressable>
  );
}

/** Tarjeta blanca con sombra suave y esquinas continuas. */
export function Card({ children, style, dark = false }: { children: ReactNode; style?: StyleProp<ViewStyle>; dark?: boolean }) {
  const c = useColors();
  return (
    <View style={[styles.card, { backgroundColor: dark ? c.ink : c.card, shadowColor: c.shadow }, style]}>{children}</View>
  );
}

/** Bloque gris que late mientras llega el contenido (en vez de la frase «Cargando…»). Quieto con «Reducir movimiento». */
export function Skeleton({ width = "100%", height = 16, round = 8, style }: { width?: ViewStyle["width"]; height?: number; round?: number; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  const { reduceMotion } = useAccessibility();
  const o = useSharedValue(1);
  useEffect(() => { o.value = reduceMotion ? 1 : withRepeat(withTiming(0.45, { duration: 700 }), -1, true); }, [reduceMotion, o]);
  const anim = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View accessible={false} style={[{ width, height, borderRadius: round, borderCurve: "continuous", backgroundColor: c.cardAlt }, style, anim]} />;
}

/** Sobre el mapa (`scheme="light"`) se usa el vidrio «claro» de iOS: deja ver el mapa a través y lo refracta, en vez del esmerilado casi blanco. */
/** Superficie de vidrio líquido en iOS 26; en lo demás, un fondo translúcido. Con «Reducir transparencia» del teléfono, un fondo sólido. */
export function Glass({ children, style, interactive = false, tint, scheme }: { children?: ReactNode; style?: StyleProp<ViewStyle>; interactive?: boolean; tint?: string; /** Fuerza vidrio claro u oscuro (sobre el mapa, que es claro, conviene claro con texto oscuro). */ scheme?: "light" | "dark" }) {
  const c = useColors();
  const { reduceTransparency } = useAccessibility();
  // iOS 26 a veces pierde el efecto de vidrio tras volver del segundo plano: se vuelve a crear la superficie
  const [fresh, setFresh] = useState(0);
  useEffect(() => { const sub = AppState.addEventListener("change", (st) => { if (st === "active") setFresh((n) => n + 1); }); return () => sub.remove(); }, []);
  const onMap = scheme === "light", mapDark = onMap && c.dark;      // «light» = va sobre el mapa, que en apariencia oscura también es oscuro
  if (reduceTransparency) return <View style={[{ backgroundColor: onMap ? (mapDark ? "rgba(28,28,30,0.94)" : "rgba(255,255,255,0.94)") : c.card }, style]}>{children}</View>;
  if (Platform.OS === "ios" && isLiquidGlassAvailable()) return <GlassView key={fresh} glassEffectStyle={scheme === "light" && !tint ? "clear" : "regular"} colorScheme={onMap ? (mapDark ? "dark" : "light") : scheme ?? "auto"} isInteractive={interactive} tintColor={tint} style={style}>{children}</GlassView>;
  // sin vidrio (Android, iOS anterior al 26): como no hay desenfoque, el fondo va casi sólido para que el texto se lea sobre el mapa,
  // con un borde fino y una sombra suave para que el control «flote»
  const darkSurface = onMap ? mapDark : c.dark;
  if (tint) return <View style={[{ backgroundColor: tint }, lift(6, 14, 0.18), style]}>{children}</View>;
  return <View style={[{ backgroundColor: darkSurface ? "rgba(30,30,34,0.95)" : "rgba(255,255,255,0.96)", borderWidth: StyleSheet.hairlineWidth, borderColor: darkSurface ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.08)" }, lift(6, 18, 0.14), style]}>{children}</View>;
}

/** Botón redondo de vidrio con un símbolo de iOS (volver, ubicación, avisos…). */
/** Interruptor del sistema, centrado en su fila. En iOS 26 el interruptor nativo mide 63×28 (antes 51×31) y React Native le sigue reservando
 *  el tamaño viejo, así que queda corrido; aquí se le da su caja real y se centra dentro de un espacio fijo. */
export function Toggle({ value, onChange, label, disabled = false }: { value: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  const c = useColors();
  const glass = Platform.OS === "ios" && isLiquidGlassAvailable();
  const w = glass ? 63 : 51, h = glass ? 28 : 31;
  return (
    <View style={{ width: w, height: 44, alignItems: "center", justifyContent: "center" }}>
      {Platform.OS === "android"
        ? <Switch value={value} disabled={disabled} onValueChange={onChange} accessibilityLabel={label} trackColor={{ false: c.dark ? "#3a3a3e" : "#d5d5db", true: c.dark ? "#7a2630" : "#f3b1b8" }} thumbColor={value ? c.accent : c.dark ? "#a1a1a8" : "#ffffff"} />
        : <Switch value={value} disabled={disabled} onValueChange={onChange} accessibilityLabel={label} style={{ width: w, height: h }} />}
    </View>
  );
}

export function RoundButton({ symbol, label, onPress, size = 46, tint, light = false }: { symbol: SFSymbol; label: string; onPress: () => void; size?: number; tint?: string; light?: boolean }) {
  const c = useColors();
  return (
    <Tap onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={{ width: size, height: size }}>
      <Glass interactive tint={tint} scheme={light ? "light" : undefined} style={[styles.round, { width: size, height: size, borderRadius: size / 2 }]}>
        <SymbolView name={symbol} tintColor={c.text} size={size * 0.42} />
      </Glass>
    </Tap>
  );
}

/** Botón principal: una cápsula de vidrio líquido teñida (como los botones prominentes de iOS 26); sin vidrio, una cápsula sólida. */
export function PrimaryButton({ label, onPress, symbol, tone = "accent", disabled = false, a11y }: { label: string; onPress: () => void; symbol?: SFSymbol; tone?: "accent" | "ink"; disabled?: boolean; a11y?: string }) {
  const c = useColors();
  const bg = tone === "accent" ? c.accent : c.ink, fg = tone === "accent" ? c.onAccent : c.onInk;
  return (
    <Tap onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={a11y ?? label} accessibilityState={{ disabled }} style={{ opacity: disabled ? 0.6 : 1 }}>
      <Glass interactive tint={bg} style={styles.primary}>
        <View style={styles.primaryRow}>{symbol ? <SymbolView name={symbol} tintColor={fg} size={17} /> : null}<Text style={[type.headline, { color: fg }]}>{label}</Text></View>
      </Glass>
    </Tap>
  );
}

/** Botón secundario: contorno fino sobre el fondo de tarjeta, para acciones que no son la principal de la pantalla («Buscar otra opción»). */
export function SecondaryButton({ label, onPress, symbol, a11y }: { label: string; onPress: () => void; symbol?: SFSymbol; a11y?: string }) {
  const c = useColors();
  return (
    <Tap onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y ?? label} style={[styles.secondary, { backgroundColor: c.card, borderColor: c.line }]}>
      <View style={styles.primaryRow}>{symbol ? <SymbolView name={symbol} tintColor={c.accent} size={16} /> : null}<Text style={[type.headline, { color: c.accent }]}>{label}</Text></View>
    </Tap>
  );
}

/** Botón de cerrar de una hoja: arriba a la derecha, de vidrio, con área de toque grande. */
export function SheetClose({ onPress }: { onPress: () => void }) {
  return <View style={styles.close}><RoundButton symbol="xmark" label="Cerrar" onPress={onPress} size={40} /></View>;
}

/** En pantallas anchas (iPad) el contenido no se estira de lado a lado: se centra en una columna. */
export const PAGE: StyleProp<ViewStyle> = { width: "100%", maxWidth: 680, alignSelf: "center" };

/** Etiqueta redonda para elegir (ordenar, filtrar). Con `glass` va sobre una superficie de vidrio (como en el mapa): sin fondo propio, y la elegida se marca con un relleno suave. `dot` pone un punto de color antes del texto. */
export function Chip({ label, selected, onPress, glass = false, dot, onLight = false }: { label: string; selected?: boolean; onPress: () => void; glass?: boolean; dot?: string; /** Sobre vidrio claro: texto oscuro. */ onLight?: boolean }) {
  const c = useColors();
  const { reduceMotion } = useAccessibility();
  const bgOn = glass ? (c.dark && !onLight ? "rgba(255,255,255,0.26)" : "rgba(0,0,0,0.12)") : c.ink, bgOff = glass ? "rgba(0,0,0,0)" : c.card;
  const fgOn = glass ? (onLight ? "#111114" : c.text) : c.onInk, fgOff = glass ? fgOn : c.text;
  // al elegir, el color pasa de una ficha a otra con un fundido corto en vez de cambiar de golpe
  const on = useDerivedValue(() => (reduceMotion ? (selected ? 1 : 0) : withTiming(selected ? 1 : 0, { duration: 180 })), [selected, reduceMotion]);
  const bgStyle = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(on.value, [0, 1], [bgOff, bgOn]) }), [bgOff, bgOn]);
  const fgStyle = useAnimatedStyle(() => ({ color: interpolateColor(on.value, [0, 1], [fgOff, fgOn]) }), [fgOff, fgOn]);
  return (
    <Tap onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!selected }} accessibilityLabel={label}
      style={[styles.chip, glass ? { minHeight: 40, borderWidth: 0 } : { borderColor: c.line }]}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius.pill, borderCurve: "continuous" }, bgStyle]} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: space[2] }}>
        {dot ? <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: dot }} /> : null}
        <Animated.Text style={[type.caption, { fontSize: 14, fontWeight: selected || !glass ? "700" : "500" }, fgStyle]}>{label}</Animated.Text>
      </View>
    </Tap>
  );
}

export function SectionTitle({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  const c = useColors();
  return (
    <View style={styles.sectionRow}>
      <Text style={[type.title, { color: c.text }]} accessibilityRole="header">{title}</Text>
      {action ? <Tap onPress={onAction} haptic={false}><Text style={[type.caption, { color: c.accent, fontSize: 15 }]}>{action}</Text></Tap> : null}
    </View>
  );
}

/** Círculo con un símbolo, para las tarjetas de acceso rápido. */
export function IconDot({ symbol, tint, bg }: { symbol: SFSymbol; tint: string; bg: string }) {
  return <View style={[styles.dot, { backgroundColor: bg }]}><SymbolView name={symbol} tintColor={tint} size={22} /></View>;
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, borderCurve: "continuous", padding: space[4], shadowOpacity: 0.07, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, ...lift(6, 18, 0.08) },
  primary: { minHeight: 54, borderRadius: radius.pill, borderCurve: "continuous", overflow: "hidden", justifyContent: "center", alignItems: "center" },
  secondary: { minHeight: 50, borderRadius: radius.pill, borderCurve: "continuous", borderWidth: 1, justifyContent: "center", alignItems: "center" },
  primaryRow: { flexDirection: "row", alignItems: "center", gap: space[2], paddingHorizontal: space[5], minHeight: 54 },
  round: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
  chip: { paddingHorizontal: space[4], minHeight: 44, borderRadius: radius.pill, borderCurve: "continuous", alignItems: "center", justifyContent: "center", borderWidth: StyleSheet.hairlineWidth },
  sectionRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginTop: space[6], marginBottom: space[3], paddingHorizontal: space[5] },
  close: { position: "absolute", top: space[3], right: space[4], zIndex: 5 },
  dot: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
});
