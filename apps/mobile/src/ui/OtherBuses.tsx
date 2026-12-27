import { StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import Animated, { FadeIn } from "react-native-reanimated";
import { savesText, stillCatch, tidyName } from "@transmi/application";
import { etaText } from "@/format";
import { placeText, takeOtherBus, useOtherBuses, useTrip } from "@/trip";
import { Card, Tap, smoothLayout } from "@/ui/kit";
import { Eta } from "@/ui/Eta";
import { RouteBadge } from "@/ui/RouteBadge";
import { radius, space, type, useColors } from "@/ui/theme";

/** «También te sirve»: mientras esperas (o al llegar a un trasbordo), otros buses en vivo que te dejan en la misma parada, con cuánto les
 *  falta, dónde se toman y si llegas igual o antes que con el del viaje. «Tomar» cambia el viaje a ese bus. */
export function OtherBusesCard({ now }: { now: number }) {
  const c = useColors(), found = useOtherBuses((s) => s.found), missed = useOtherBuses((s) => s.missed), it = useTrip((s) => s.it);
  const leg = found ? it?.legs[found.leg] : undefined, options = found?.options.filter((o) => stillCatch(o, now)) ?? [];
  if (leg?.kind !== "ride" || !options.length) return null;
  const green = c.dark ? "#4ade80" : "#15803d";
  return (
    <Animated.View entering={FadeIn.duration(220)} layout={smoothLayout}>
      <Card style={{ gap: space[1] }}>
        <Text style={[type.eyebrow, { color: c.accent }]}>TAMBIÉN TE SIRVE</Text>
        <Text style={[type.caption, { color: c.muted, fontSize: 14 }]}>{missed === found!.leg ? `¿No te subiste al ${leg.shortName}? ${options.length > 1 ? "Estos" : "Este"} también te` : `En vez del ${leg.shortName}, también te`} {options.length > 1 ? "dejan" : "deja"} en {tidyName(leg.alight.name.split(" · ")[0]!)}</Text>
        {options.map((o, i) => {
          const same = o.board.id === leg.board.id, where = same ? "Donde mismo" : `${shortPlace(placeText(o.board), placeText(leg.board))} · ${o.walkSeconds ? `camina ${Math.max(1, Math.round(o.walkSeconds / 60))} min` : "donde te bajas"}`;
          const take = () => { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); takeOtherBus(found!.leg, o); };
          return (
            <View key={o.busId} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}>
              <View style={{ flex: 1, gap: 2 }} accessible accessibilityLabel={`${o.route.shortName} hacia ${tidyName(o.toward)}, llega en ${etaText(o.boardAt, now)}, ${savesText(o.saves)}. ${where}`}>
                <View style={styles.line}>
                  <RouteBadge route={o.route} />
                  <Eta at={o.boardAt} style={[type.title, { color: c.text }]} />
                </View>
                <Text style={[type.caption, { color: o.saves >= 30 ? green : c.muted, fontSize: 14, fontWeight: "700" }]}>{cap(savesText(o.saves))}</Text>
                <Text style={[type.caption, { color: c.muted }]} numberOfLines={2}>{where} · hacia {tidyName(o.toward)}</Text>
              </View>
              <Tap onPress={take} accessibilityRole="button" accessibilityLabel={`Tomar el ${o.route.shortName} en vez del ${leg.shortName}`} style={[styles.take, { backgroundColor: c.accent + "1f" }]}>
                <Text style={[type.headline, { color: c.accent, fontSize: 15 }]}>Tomar</Text>
              </Tap>
            </View>
          );
        })}
      </Card>
    </Animated.View>
  );
}
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** En la misma estación basta con el vagón («Vagón 2»); en la calle, el nombre del paradero. */
function shortPlace(there: string, here: string): string {
  const [a, wagon] = there.split(", "), [b] = here.split(", ");
  return a === b && wagon ? cap(wagon) : there;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space[3], paddingVertical: space[3] },
  line: { flexDirection: "row", alignItems: "center", gap: space[2] },
  take: { minHeight: 40, paddingHorizontal: space[4], borderRadius: radius.pill, alignItems: "center", justifyContent: "center" },
});
