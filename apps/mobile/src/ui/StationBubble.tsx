import { useEffect, useState } from "react";
import { BackHandler, Platform, StyleSheet, Text, View } from "react-native";
import { GlassContainer, GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import Animated, { FadeOut, ZoomIn, useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { lineTone, type StationBubble as Bubble } from "@transmi/application";
import { useAccessibility } from "@/accessibility";
import { SymbolView } from "@/ui/Symbol";
import { Glass, Tap } from "@/ui/kit";
import { lift, space, type, useColors, useOnMap } from "@/ui/theme";

const EDGE = 12, TIP = 16, GAP = 16, HEIGHT = 60;

/**
 * La burbuja que sale sobre una estación o un portal al tocarlo en el mapa: su línea, su nombre y qué hay ahí. Tocarla abre la ficha; el botón
 * de la derecha, «Cómo llegar». En iPhone es vidrio (la píldora y su punta se funden); en Android, una superficie sólida con sombra suave.
 * `pos` (en la pantalla) la mueve el mapa mientras se desliza: la burbuja va pegada a la estación.
 */
export function StationBubble({ bubble, line, pos, width, onOpen, onGo, onClose }: { bubble: Bubble; line?: string; pos: SharedValue<{ x: number; y: number; on: boolean }>; width: number; onOpen(): void; onGo(): void; onClose(): void }) {
  const c = useColors(), om = useOnMap(), { reduceMotion, reduceTransparency } = useAccessibility();
  const [w, setW] = useState(0);
  const tone = lineTone(line, c.dark), icon = tone.darkIcon ? "#111114" : "#ffffff";
  useEffect(() => { const sub = BackHandler.addEventListener("hardwareBackPress", () => { onClose(); return true; }); return () => sub.remove(); }, [onClose]);
  // cerca de un borde la píldora se queda dentro de la pantalla y solo la punta sigue a la estación
  const box = useAnimatedStyle(() => {
    const x = Math.max(EDGE, Math.min(width - EDGE - w, pos.value.x - w / 2));
    return { opacity: w && pos.value.on ? 1 : 0, transform: [{ translateX: x }, { translateY: pos.value.y - GAP - TIP / 2 - HEIGHT }] };
  });
  const tip = useAnimatedStyle(() => {
    const x = Math.max(EDGE, Math.min(width - EDGE - w, pos.value.x - w / 2));
    return { transform: [{ translateX: Math.max(HEIGHT / 2, Math.min(w - HEIGHT / 2 - TIP, pos.value.x - x - TIP / 2)) }, { rotate: "45deg" }] };
  });
  const liquid = Platform.OS === "ios" && !reduceTransparency && isLiquidGlassAvailable();
  const solid = c.dark ? "#26262b" : "#ffffff";
  const body = (
    <View style={styles.row}>
      <Tap still onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${bubble.title}, ${bubble.detail}. Ver sus llegadas`} style={styles.main}>
        <View style={[styles.dot, { backgroundColor: tone.color }]}><SymbolView name="bus.fill" tintColor={icon} size={21} /></View>
        <View style={{ flexShrink: 1 }}>
          <Text style={[type.headline, { color: om.ink }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{bubble.title}</Text>
          <Text style={[type.caption, { color: om.sub }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{bubble.detail}</Text>
        </View>
      </Tap>
      <Tap onPress={onGo} accessibilityRole="button" accessibilityLabel={`Cómo llegar a ${bubble.title}`} style={[styles.go, { backgroundColor: c.dark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.07)" }]}>
        <SymbolView name="arrow.triangle.turn.up.right.diamond.fill" tintColor={om.ink} size={20} />
      </Tap>
    </View>
  );
  return (
    <Animated.View pointerEvents="box-none" style={[styles.wrap, { maxWidth: Math.min(330, width - EDGE * 2) }, box]} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      <Animated.View entering={reduceMotion ? undefined : ZoomIn.springify().damping(17).stiffness(240)} exiting={FadeOut.duration(120)}>
        {liquid ? (
          <GlassContainer spacing={10}>
            <Animated.View pointerEvents="none" style={[styles.tip, tip]}><GlassView glassEffectStyle="regular" colorScheme={om.dark ? "dark" : "light"} style={styles.tipFill} /></Animated.View>
            <GlassView glassEffectStyle="regular" colorScheme={om.dark ? "dark" : "light"} isInteractive style={styles.pill}>{body}</GlassView>
          </GlassContainer>
        ) : (
          <>
            <Animated.View pointerEvents="none" style={[styles.tip, tip]}><View style={[styles.tipFill, { backgroundColor: solid }]} /></Animated.View>
            {reduceTransparency && Platform.OS === "ios" ? <Glass scheme="light" style={styles.pill}>{body}</Glass> : <View style={[styles.pill, { backgroundColor: solid }, lift(6, 20, 0.22)]}>{body}</View>}
          </>
        )}
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 0, top: 0 },
  pill: { height: HEIGHT, borderRadius: HEIGHT / 2, borderCurve: "continuous" },
  tip: { position: "absolute", left: 0, bottom: -TIP / 2 + 2, width: TIP, height: TIP },
  tipFill: { flex: 1, borderRadius: 4 },
  row: { flexDirection: "row", alignItems: "center", height: HEIGHT, paddingHorizontal: 8, gap: space[3] },
  main: { flexDirection: "row", alignItems: "center", gap: space[3], flexShrink: 1 },
  dot: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  go: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
});
