import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import type { Route } from "@transmi/domain";
import { tidyName } from "@transmi/application";
import { nowSec } from "@/clock";
import { etaText } from "@/format";
import { clockOfDay } from "@/lastService";
import { Eta } from "@/ui/Eta";
import { RouteBadge } from "@/ui/RouteBadge";
import { Card, Tap, smoothLayout } from "@/ui/kit";
import { SymbolView } from "@/ui/Symbol";
import { space, type, useColors } from "@/ui/theme";

export interface HeroBus { key: string; route: Route; headsign: string; /** Horas de llegada de sus próximos buses (segundos), la primera es la más cercana. */ at: number[] }
export interface HeroStop {
  id: string; name: string; sub: string; eyebrow: string;
  buses: HeroBus[]; scheduled?: { route: Route; time: number; first?: boolean }; lastText?: string;
}

/** La tarjeta principal de Inicio: una parada y, en grande, cuánto le falta al próximo bus; debajo, las otras rutas que vienen.
 *  Mismo lenguaje que el paso actual del viaje (`app/trip.tsx`): rótulo rojo, estado a la derecha y la cuenta grande. */
export function StopHero({ stop: s, width, live, emptyText, onPress }: { stop: HeroStop; width: number; /** Los datos son de ahora: solo así se dice «En vivo». */ live: boolean; emptyText: string; onPress(): void }) {
  const c = useColors();
  const top = s.buses[0], rest = s.buses.slice(1, 3), now = nowSec();
  const later = (top?.at.slice(1) ?? []).map((t) => Math.max(1, Math.round((t - now) / 60)));
  const say = s.buses.length ? s.buses.slice(0, 3).map((b) => `${b.route.shortName} ${etaText(b.at[0]!, now)}`).join(", ") : s.scheduled ? `${s.scheduled.first ? "primer bus" : "según el horario"} ${s.scheduled.route.shortName} ${clockOfDay(s.scheduled.time)}` : emptyText;
  return (
    <Tap still onPress={onPress} accessibilityRole="button" accessibilityLabel={`${s.eyebrow}. ${s.name}. ${say}${s.lastText ? `. ${s.lastText}` : ""}`} style={{ width }}>
      <Card style={styles.card}>
        <View style={styles.head}>
          <View style={{ flex: 1 }}>
            <Text style={[type.eyebrow, { color: c.accent }]} numberOfLines={1}>{s.eyebrow}</Text>
            <Text style={[type.title, { color: c.text }]} numberOfLines={1}>{s.name}</Text>
            {s.sub ? <Text style={[type.caption, { color: c.muted }]} numberOfLines={1}>{s.sub}</Text> : null}
          </View>
          {top && live ? <View style={[styles.pill, { backgroundColor: "#16a34a22" }]}><Text style={[type.caption, { color: c.dark ? "#4ade80" : "#15803d", fontWeight: "700" }]}>En vivo</Text></View>
            : <SymbolView name="chevron.right" tintColor={c.muted} size={13} />}
        </View>
        {top ? (
          <>
            <View>
              <View style={styles.line}><RouteBadge route={top.route} /><Eta at={top.at[0]!} style={[type.number, { color: c.text }]} /></View>
              <Text style={[type.caption, { color: c.muted, fontSize: 14, marginTop: 2 }]} numberOfLines={1}>{[top.headsign ? `Hacia ${tidyName(top.headsign)}` : "", later.length ? `${top.headsign ? "luego" : "Luego"} en ${later.join(" y ")} min` : ""].filter(Boolean).join(" · ") || " "}</Text>
            </View>
            {rest.length ? (
              <View style={[styles.rest, { borderColor: c.line }]}>
                {rest.map((b) => (
                  <Animated.View key={b.key} layout={smoothLayout} entering={FadeIn.duration(220)} style={styles.line}>
                    <RouteBadge route={b.route} />
                    <Text style={[type.caption, { color: c.muted, flex: 1, fontSize: 14 }]} numberOfLines={1}>{b.headsign ? `Hacia ${tidyName(b.headsign)}` : ""}</Text>
                    <Eta at={b.at[0]!} style={[type.headline, { color: c.text }]} />
                  </Animated.View>
                ))}
              </View>
            ) : null}
          </>
        ) : s.scheduled ? (
          <View>
            <View style={styles.line}><RouteBadge route={s.scheduled.route} /><Text style={[type.body, { color: c.muted, flex: 1 }]} numberOfLines={1}>{s.scheduled.first ? "Primer bus" : "Según el horario"}</Text></View>
            <Text style={[type.number, { color: c.text, marginTop: space[1] }]} numberOfLines={1} adjustsFontSizeToFit>{clockOfDay(s.scheduled.time)}</Text>
          </View>
        ) : <Text style={[type.body, { color: c.muted }]}>{emptyText}</Text>}
        {s.lastText ? <Text style={[type.caption, { color: c.dark ? "#fbbf24" : "#b45309" }]} numberOfLines={2}>{s.lastText}</Text> : null}
      </Card>
    </Tap>
  );
}

const styles = StyleSheet.create({
  card: { flexGrow: 1, gap: space[3], minHeight: 190 },
  head: { flexDirection: "row", alignItems: "flex-start", gap: space[3] },
  pill: { paddingHorizontal: space[3], paddingVertical: 5, borderRadius: 999 },
  line: { flexDirection: "row", alignItems: "center", gap: space[3] },
  rest: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space[3], gap: space[3] },
});
