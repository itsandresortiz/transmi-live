import { useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { GlassContainer, GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import Animated, { FadeOut, ZoomIn, useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { STATION_TAG, type StationBubble as Bubble } from "@transmi/application";
import { useAccessibility } from "@/accessibility";
import { SymbolView } from "@/ui/Symbol";
import { Glass, Tap } from "@/ui/kit";
import { lift, space, type, useColors, useOnMap } from "@/ui/theme";

const EDGE = 12, TIP = 16, RED = "#b62d25";      // proporciones de la referencia del dueño (2026-12-28)

/**
 * El nombre de una estación o un portal en el mapa: una burbuja con su punta. Completa (de cerca, o la que se tocó) dice qué hay ahí y trae
 * la campana de «Avísame cuando venga»; corta, solo el nombre. En iPhone es vidrio (la píldora y su punta se funden); en Android, una
 * superficie sólida con sombra suave. `pos` (en la pantalla) la mueve el mapa mientras se desliza: la burbuja va pegada a la estación.
 */
export function StationBubble({ bubble, full, watching, pos, width, onOpen, onBell }: { bubble: Bubble; full: boolean; /** Ya hay un aviso puesto en esta estación. */ watching: boolean; pos: SharedValue<{ x: number; y: number; on: boolean }>; width: number; onOpen(): void; onBell(): void }) {
  const c = useColors(), om = useOnMap(), { reduceMotion, reduceTransparency } = useAccessibility();
  const [w, setW] = useState(0);
  const h = full ? STATION_TAG.full : STATION_TAG.short, dot = full ? 36 : 28, gap = STATION_TAG.gap;
  // cerca de un borde la píldora se queda dentro de la pantalla y solo la punta sigue a la estación; si la estación sale de la pantalla, se va
  const box = useAnimatedStyle(() => {
    const x = Math.max(EDGE, Math.min(width - EDGE - w, pos.value.x - w / 2));
    return { opacity: w && pos.value.on && pos.value.x > -10 && pos.value.x < width + 10 ? 1 : 0, transform: [{ translateX: x }, { translateY: pos.value.y - gap - h }] };
  });
  const tip = useAnimatedStyle(() => {
    const x = Math.max(EDGE, Math.min(width - EDGE - w, pos.value.x - w / 2));
    return { transform: [{ translateX: Math.max(h / 2, Math.min(w - h / 2 - TIP, pos.value.x - x - TIP / 2)) }, { rotate: "45deg" }] };
  });
  const pill = { height: h, borderRadius: h / 2, borderCurve: "continuous" as const };
  const liquid = Platform.OS === "ios" && !reduceTransparency && isLiquidGlassAvailable();
  const solid = c.dark ? "#26262b" : "#ffffff";
  const body = (
    <View style={[styles.row, { height: h, paddingHorizontal: (h - dot) / 2, gap: full ? space[3] : space[2] }]}>
      <Tap still onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${bubble.title}, ${bubble.detail}. Ver sus llegadas`} style={[styles.main, { gap: full ? space[3] : space[2] }]}>
        <View style={[styles.round, { width: dot, height: dot, backgroundColor: RED }]}><SymbolView name="bus.fill" tintColor="#ffffff" size={full ? 18 : 14} /></View>
        <View style={{ flexShrink: 1 }}>
          <Text style={[type.headline, { color: om.ink }, full ? null : { fontSize: 15, marginRight: 8 }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{bubble.title}</Text>
          {full ? <Text style={[type.caption, { color: om.sub, fontSize: 14, fontWeight: "400" }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{bubble.detail}</Text> : null}
        </View>
      </Tap>
      {full ? <Tap onPress={onBell} accessibilityRole="button" accessibilityLabel={watching ? "Ver el aviso que pusiste aquí" : `Avísame cuando venga un bus a ${bubble.title}`} style={[styles.round, { width: dot, height: dot, backgroundColor: c.dark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.07)" }]}>
        <SymbolView name={watching ? "bell.fill" : "bell"} tintColor={watching ? om.accent : om.ink} size={20} />
      </Tap> : null}
    </View>
  );
  return (
    <Animated.View pointerEvents="box-none" style={[styles.wrap, { maxWidth: Math.min(STATION_TAG.maxWidth, width - EDGE * 2) }, box]} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      <Animated.View entering={reduceMotion ? undefined : ZoomIn.springify().damping(17).stiffness(240)} exiting={FadeOut.duration(120)}>
        {liquid ? (
          <GlassContainer spacing={10}>
            <Animated.View pointerEvents="none" style={[styles.tip, tip]}><GlassView glassEffectStyle="clear" colorScheme={om.dark ? "dark" : "light"} style={styles.tipFill} /></Animated.View>
            <GlassView glassEffectStyle="clear" colorScheme={om.dark ? "dark" : "light"} isInteractive style={pill}>{body}</GlassView>
          </GlassContainer>
        ) : (
          <>
            <Animated.View pointerEvents="none" style={[styles.tip, tip]}><View style={[styles.tipFill, { backgroundColor: solid }]} /></Animated.View>
            {reduceTransparency && Platform.OS === "ios" ? <Glass scheme="light" style={pill}>{body}</Glass> : <View style={[pill, { backgroundColor: solid }, lift(6, 20, 0.22)]}>{body}</View>}
          </>
        )}
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 0, top: 0 },
  tip: { position: "absolute", left: 0, bottom: -TIP / 2 + 3, width: TIP, height: TIP },
  tipFill: { flex: 1, borderRadius: 4 },
  row: { flexDirection: "row", alignItems: "center" },
  main: { flexDirection: "row", alignItems: "center", flexShrink: 1 },
  round: { borderRadius: 18, alignItems: "center", justifyContent: "center" },
});
