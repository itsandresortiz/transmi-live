import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import * as Location from "expo-location";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { compassArrow, compassUseful, type StopRef } from "@transmi/application";
import { useAccessibility } from "@/accessibility";
import { SymbolView } from "@/ui/Symbol";
import { radius, space, type, useColors } from "@/ui/theme";

const meters = (m: number) => (m < 100 ? `${Math.round(m / 5) * 5} m` : `${Math.round(m / 10) * 10} m`);

/** Al bajarte en un trasbordo: una flecha que apunta hacia el vagón o paradero del siguiente bus, como el haz de tu punto en el mapa
 *  (gira con la brújula del teléfono). Se esconde si el GPS no es lo bastante preciso para no mandarte al lado equivocado. */
export function WagonCompass({ target, label }: { target: StopRef; label: string }) {
  const c = useColors();
  const { reduceMotion } = useAccessibility();
  const [here, setHere] = useState<{ lat: number; lon: number; acc: number | null } | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
  const rot = useSharedValue(0);

  useEffect(() => {
    let gone = false;
    const subs: { remove(): void }[] = [];
    void (async () => {
      try {
        if (!(await Location.getForegroundPermissionsAsync()).granted) return;
        const pos = await Location.watchPositionAsync({ accuracy: Location.Accuracy.BestForNavigation, distanceInterval: 2, timeInterval: 2000 },
          (p) => setHere({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy ?? null }));
        if (gone) { pos.remove(); return; }
        subs.push(pos);
        const hd = await Location.watchHeadingAsync((h) => { const v = h.trueHeading >= 0 ? h.trueHeading : h.magHeading; if (v >= 0) setHeading(v); });
        if (gone) { hd.remove(); return; }
        subs.push(hd);
      } catch { /* sin brújula o sin ubicación: no se muestra */ }
    })();
    return () => { gone = true; subs.forEach((s) => s.remove()); };
  }, []);

  const arrow = here && heading != null ? compassArrow(here, target.position, heading) : null;
  useEffect(() => {
    if (!arrow) return;
    // gira por el camino más corto (de 170° a -170° son 20°, no 340°)
    let d = arrow.deg - (((rot.value + 180) % 360 + 360) % 360 - 180);
    d = ((d + 540) % 360) - 180;
    rot.value = reduceMotion ? rot.value + d : withSpring(rot.value + d, { damping: 18, stiffness: 140 });
  }, [arrow?.deg]);   // eslint-disable-line react-hooks/exhaustive-deps
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${rot.value}deg` }] }));

  if (!arrow || !compassUseful(arrow.meters, here?.acc)) return null;
  const side = Math.abs(arrow.deg) < 25 ? "derecho" : Math.abs(arrow.deg) > 155 ? "atrás" : arrow.deg > 0 ? "a tu derecha" : "a tu izquierda";
  return (
    <View style={[styles.box, { backgroundColor: c.cardAlt }]} accessible accessibilityLabel={`${label}: ${side}, a ${meters(arrow.meters)}`}>
      <Animated.View style={[styles.dial, { backgroundColor: c.accent }, spin]}>
        <SymbolView name="arrow.up" tintColor="#ffffff" size={26} />
      </Animated.View>
      <View style={{ flex: 1 }}>
        <Text style={[type.headline, { color: c.text }]} numberOfLines={2}>{label}</Text>
        <Text style={[type.caption, { color: c.muted, fontSize: 14 }]}>A {meters(arrow.meters)} · sigue la flecha</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: "row", alignItems: "center", gap: space[3], padding: space[3], borderRadius: radius.lg, borderCurve: "continuous" },
  dial: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
});
