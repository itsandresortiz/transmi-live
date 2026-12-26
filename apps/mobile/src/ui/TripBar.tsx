import { StyleSheet, Text, View } from "react-native";
import { RouteBadge } from "./RouteBadge";
import { SymbolView } from "./Symbol";
import type { Itinerary } from "@transmi/application";
import type { SystemType } from "@transmi/domain";
import { isRide } from "@/planner/format";
import { transit } from "@/composition-root";
import { SYSTEM_COLOR, space, type, useColors } from "@/ui/theme";

/** Color de la línea de un tramo. El cable es casi negro: sobre la tarjeta oscura no se vería, así que allí va en gris. */
export const legColor = (system: SystemType, dark: boolean): string => (system === "cable" && dark ? "#6b6b73" : SYSTEM_COLOR[system]);

/** El viaje de un vistazo, igual que en el viaje iniciado (`app/trip.tsx`, lo prefiere el dueño): a pie 8 › 599 › BA900 › a pie 2.
 *  `transfers`: los tramos a pie que son un trasbordo. Es decorativa para VoiceOver: la tarjeta que la contiene ya dice los tramos. */
export function TripBar({ it, transfers }: { it: Itinerary; transfers?: ReadonlySet<number> }) {
  const c = useColors();
  return (
    <View style={styles.strip} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {it.legs.map((l, i) => {
        const route = isRide(l) ? transit.routeById(l.routeId) : undefined;
        return (
          <View key={i} style={styles.item}>
            {i > 0 ? <SymbolView name="chevron.right" tintColor={c.muted} size={10} /> : null}
            {isRide(l) ? (route ? <RouteBadge route={route} /> : <Text style={[type.headline, { color: c.text }]}>{l.shortName}</Text>) : (
              <View style={styles.walk}>
                <SymbolView name={transfers?.has(i) ? "arrow.triangle.swap" : "figure.walk"} tintColor={c.muted} size={15} />
                <Text style={[type.caption, { color: c.muted, fontVariant: ["tabular-nums"] }]}>{Math.max(1, Math.round(l.seconds / 60))}</Text>
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", rowGap: space[2] },
  item: { flexDirection: "row", alignItems: "center", gap: 8, marginRight: 8 },
  walk: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 5 },
});
