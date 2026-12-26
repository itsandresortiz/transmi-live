import { StyleSheet, Text, View } from "react-native";
import type { Itinerary } from "@transmi/application";
import type { SystemType } from "@transmi/domain";
import { isRide } from "@/planner/format";
import { SYSTEM_COLOR, useColors } from "@/ui/theme";

/** Color de la línea de un tramo. El cable es casi negro: sobre la tarjeta oscura no se vería, así que allí va en gris. */
export const legColor = (system: SystemType, dark: boolean): string => (system === "cable" && dark ? "#6b6b73" : SYSTEM_COLOR[system]);

/** El viaje de un vistazo: una barra con cada tramo del largo de lo que dura (bus con el color de su sistema, caminata punteada).
 *  Es decorativa para VoiceOver: la tarjeta que la contiene ya dice los tramos. */
export function TripBar({ it }: { it: Itinerary }) {
  const c = useColors();
  return (
    <View style={styles.bar} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {it.legs.map((l, i) => isRide(l) ? (
        // ancho mínimo según el nombre, para que «M86-K86» se lea aunque el tramo sea corto
        <View key={i} style={[styles.ride, { flexGrow: Math.max(60, l.rideSeconds), minWidth: 18 + l.shortName.length * 9, backgroundColor: legColor(l.system, c.dark) }]}>
          <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={1.15}>{l.shortName}</Text>
        </View>
      ) : (
        <View key={i} style={[styles.walk, { flexGrow: Math.max(30, l.seconds) }]}>
          {[0, 1, 2].map((d) => <View key={d} style={[styles.dot, { backgroundColor: c.muted }]} />)}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", gap: 3, height: 30 },
  ride: { flexBasis: 0, height: 30, borderRadius: 9, borderCurve: "continuous", paddingHorizontal: 8, justifyContent: "center" },
  walk: { flexBasis: 0, minWidth: 20, flexDirection: "row", alignItems: "center", justifyContent: "space-evenly" },
  dot: { width: 4, height: 4, borderRadius: 2, opacity: 0.6 },
  name: { color: "#ffffff", fontSize: 14, fontWeight: "800" },
});
