import { useEffect, useRef } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming } from "react-native-reanimated";
import { type Route, busLook } from "@transmi/domain";
import { busApproach } from "@transmi/application";
import { useAccessibility } from "@/accessibility";
import { nowSec } from "@/clock";
import { Eta } from "@/ui/Eta";
import { lift, type, useColors } from "@/ui/theme";

/** Buses grandes vistos desde arriba, mirando hacia ti (`tools/bus-sprites.ts`, el mismo dibujo del mapa). */
const HERO: Record<string, number> = {
  troncal: require("../../assets/sprites-hero/hero-troncal.png"), dual: require("../../assets/sprites-hero/hero-dual.png"),
  alimentador: require("../../assets/sprites-hero/hero-alimentador.png"), zonal: require("../../assets/sprites-hero/hero-zonal.png"),
  amarillo: require("../../assets/sprites-hero/hero-amarillo.png"), otro: require("../../assets/sprites-hero/hero-otro.png"),
  cable: require("../../assets/cabina.png"),
};
/** Medidas de las imágenes, en unidades del dibujo (el bus mide 100 de ancho): ver `HERO_SHORT` y `HERO_LONG` en `busTop.ts`. */
const ART_W = 148, PAD = 14, LEN = { short: 330, long: 553 };
/** Ancho de la imagen en pantalla (el bus ocupa 2/3) y puntos por unidad. */
const IMG_W = 96, K = IMG_W / ART_W;
export const SCENE_H = 156;
/** Dónde queda la punta del bus: lejos (apenas asoma) y en la parada. Debajo va siempre su tiempo. */
const NOSE_FAR = 76, NOSE_STOP = SCENE_H - 46, FADE = 48, STRIPS = 16;

export interface ComingBus { key: string; route: Route; /** Hora de llegada (segundos). */ at: number }

/** Los próximos buses viniendo hacia tu parada, cada uno en su carril. Entre menos le falta, más abajo está: avanza de verdad, despacio, con
 *  su tiempo adelante. Es un dibujo de los tiempos que ya se dicen con texto, así que VoiceOver se lo salta (lo lee la tarjeta). */
export function BusScene({ buses }: { buses: readonly ComingBus[] }) {
  const c = useColors(), road = c.dark ? "#26262a" : "#eceef2", dash = c.dark ? "#4a4a50" : "#ffffff";
  return (
    <View style={styles.scene} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden pointerEvents="none">
      <View style={[styles.road, { backgroundColor: road }]}>
        {buses.length > 1 ? <View style={styles.dashes}>{Array.from({ length: 8 }, (_, i) => <View key={i} style={{ width: 4, height: 18, borderRadius: 2, backgroundColor: dash }} />)}</View> : null}
      </View>
      <View style={styles.lanes}>{buses.map((b, i) => <Lane key={b.key} bus={b} delay={i * 140} />)}</View>
      {/* el camino se pierde a lo lejos: tiras del color de la tarjeta, cada vez más transparentes */}
      {Array.from({ length: STRIPS }, (_, i) => <View key={i} style={{ position: "absolute", left: 0, right: 0, top: (i * FADE) / STRIPS, height: FADE / STRIPS, backgroundColor: c.card, opacity: 1 - (i / STRIPS) ** 1.6 }} />)}
    </View>
  );
}

function Lane({ bus, delay }: { bus: ComingBus; delay: number }) {
  const c = useColors(), { reduceMotion } = useAccessibility();
  const { route } = bus, cable = route.system === "cable";
  const len = (route.system === "troncal" ? LEN.long : LEN.short) * K, pad = PAD * K, h = cable ? IMG_W * (24 / 19) : len + pad * 2;
  const target = NOSE_FAR + (NOSE_STOP - NOSE_FAR) * busApproach(bus.at - nowSec());
  const nose = useSharedValue(reduceMotion ? target : -20), last = useRef<number | null>(null), busy = useRef(0);
  useEffect(() => {
    const prev = last.current;
    last.current = target;
    if (reduceMotion) { nose.value = target; return; }
    const arrive = { duration: 1100, easing: Easing.out(Easing.cubic) };
    // Inicio se repinta por muchas razones: mientras el bus entra o sigue de largo no se le cambia el paso (antes echaba reversa)
    const hold = (ms: number) => { busy.current = Date.now() + ms; };
    if (prev === null) { hold(delay + 1100); nose.value = withDelay(delay, withTiming(target, arrive)); }
    // el que estaba en la parada ya se fue: sigue de largo y entra el siguiente de la misma ruta
    else if (target < prev - 14 && prev > (NOSE_FAR + NOSE_STOP) / 2) { hold(2000); nose.value = withSequence(withTiming(SCENE_H + len, { duration: 900, easing: Easing.in(Easing.quad) }), withTiming(-20, { duration: 0 }), withTiming(target, arrive)); }
    else if (Date.now() >= busy.current) nose.value = withTiming(target, { duration: 5000, easing: Easing.linear });      // Inicio se recalcula cada 5 s: así avanza sin saltos
  }, [target, reduceMotion]);   // eslint-disable-line react-hooks/exhaustive-deps
  const move = useAnimatedStyle(() => ({ transform: [{ translateY: nose.value }] }));
  return (
    <View style={styles.lane}>
      <Animated.View style={[styles.bus, move]}>
        <View style={{ position: "absolute", bottom: 0, width: IMG_W, height: h, marginBottom: -pad }}>
          <Image source={HERO[busLook(route)] ?? HERO.otro} style={{ width: IMG_W, height: h }} resizeMode="contain" fadeDuration={0} />
          {/* el letrero del bus, con su ruta */}
          {cable ? null : <View style={[styles.sign, { bottom: pad + 45 * K }]}><Text style={[styles.signText, route.shortName.length > 4 && { fontSize: 10.5, letterSpacing: 0 }]} numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false}>{route.shortName}</Text></View>}
        </View>
        <View style={styles.pillRow}><View style={[styles.pill, { backgroundColor: c.dark ? "#3a3a3f" : "#ffffff" }]}><Eta at={bus.at} maxScale={1.35} style={[type.headline, { color: c.text }]} containerStyle={{ flexWrap: "nowrap" }} /></View></View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  scene: { height: SCENE_H, overflow: "hidden" },
  road: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center" },
  dashes: { flex: 1, justifyContent: "space-between", paddingVertical: 4 },
  lanes: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, flexDirection: "row" },
  lane: { flex: 1, alignItems: "center" },
  // mide cero de alto y va en la punta del bus: el bus crece hacia arriba y el tiempo queda debajo
  bus: { position: "absolute", top: 0, height: 0, width: IMG_W, alignItems: "center" },
  sign: { position: "absolute", left: (IMG_W - 78 * K) / 2, width: 78 * K, height: 26 * K, alignItems: "center", justifyContent: "center", paddingHorizontal: 3 },
  signText: { color: "#ffb21e", fontWeight: "800", fontSize: 12.5, lineHeight: 15, letterSpacing: 0.6, includeFontPadding: false, fontVariant: ["tabular-nums"] },
  pillRow: { position: "absolute", top: 9, width: 170, alignItems: "center" },      // más ancho que el bus: «12 min 45 s» en una línea
  pill: { minHeight: 30, paddingHorizontal: 13, borderRadius: 999, justifyContent: "center", ...lift(3, 10, 0.16), shadowColor: "#000", shadowOpacity: 0.16, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
});
