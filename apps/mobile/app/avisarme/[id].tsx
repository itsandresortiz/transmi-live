import { useMemo } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { siblingStops, stopTagOf, upcomingAtStop } from "@transmi/application";
import { routeTitle } from "@transmi/domain";
import { transit } from "@/composition-root";
import { useNow, useTransitVersion } from "@/hooks";
import { nowMs } from "@/clock";
import { downText } from "@/lastService";
import { Card, Tap } from "@/ui/kit";
import { CloseToolbar } from "@/ui/CloseToolbar";
import { Eta } from "@/ui/Eta";
import { RouteBadge } from "@/ui/RouteBadge";
import { space, type, useColors } from "@/ui/theme";

/** La campana de la burbuja del mapa: los buses que vienen a la estación. Se toca el que se espera y se abre su «Avísame cuando venga».
 *  `one`: solo el vagón o la plataforma que se tocó; si no, toda la estación. */
export default function Avisarme() {
  const c = useColors(), insets = useSafeAreaInsets();
  const { id, one } = useLocalSearchParams<{ id: string; one?: string }>();
  useTransitVersion();
  const beat = Math.floor(useNow(5000) / 5000), stop = transit.stopById(id);
  const rows = useMemo(() => {
    if (!stop) return [];
    const now = nowMs() / 1000;
    // solo los que alcanzan para avisar: el que llega ya no necesita aviso, sino correr
    return (one ? [stop] : siblingStops(transit, stop)).flatMap((s) => upcomingAtStop(transit, s.id, now, 3).flatMap((r) => {
      const b = r.buses.find((x) => x.stopsAway > 0 && x.etaAt - now > 210);
      return b ? [{ key: `${s.id}|${r.route.id}|${r.direction}`, stopId: s.id, tag: stopTagOf(transit.labelOf(s)), r, at: b.etaAt }] : [];
    })).sort((a, b) => a.at - b.at).slice(0, 30);
  }, [stop, one, beat, transit.version]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <CloseToolbar />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ padding: space[5], gap: space[3], paddingBottom: insets.bottom + space[10] }}>
        <Text style={[type.body, { color: c.muted }]}>¿Qué bus esperas{stop ? ` en ${transit.labelOf(stop).title}` : ""}?</Text>
        {rows.length ? <Card style={{ paddingVertical: 0 }}>
          {rows.map((x, i) => (
            <Tap still key={x.key} onPress={() => router.replace({ pathname: "/stop/[id]", params: { id: x.stopId, route: x.r.route.id } })} accessibilityRole="button" accessibilityLabel={`Ruta ${x.r.route.shortName}${x.r.headsign ? ` hacia ${x.r.headsign}` : ""}. Elegir para que te avisemos`}
              style={[styles.row, i ? { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.line } : null]}>
              <RouteBadge route={x.r.route} />
              <View style={{ flex: 1 }}>
                <Text style={[type.headline, { color: c.text }]} numberOfLines={1}>{x.r.headsign ? `Hacia ${x.r.headsign}` : routeTitle(x.r.route)}</Text>
                {x.tag && !one ? <Text style={[type.caption, { color: c.muted }]}>{x.tag}</Text> : null}
              </View>
              <Eta at={x.at} style={[type.headline, { color: c.text }]} />
            </Tap>
          ))}
        </Card> : <Card><Text style={[type.headline, { color: c.text }]}>{downText().title}</Text></Card>}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: "row", alignItems: "center", gap: space[3], minHeight: 60, paddingVertical: space[2] } });
