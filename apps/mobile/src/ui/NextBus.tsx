import { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { type LegDeparture, type RideLeg, nextDepartures, tidyName } from "@transmi/application";
import { transit } from "@/composition-root";
import { hm } from "@/planner/format";
import { Eta } from "@/ui/Eta";
import { space, type, useColors } from "@/ui/theme";

/**
 * «G509 hacia San Bernardino» y cuándo pasa: «llega en 4 min 10 s» en vivo, «llega en 9 min» según el horario, y los siguientes.
 * Se usa en «Cómo llegar» y en el viaje que sigues (ahí con `shift`: los buses que alcanzas según cómo vas). `compact` quita el título.
 */
export function NextBus({ leg, now, compact = false, shift = 0, prefix }: { leg: RideLeg; now: number; compact?: boolean; shift?: number; prefix?: string }) {
  const c = useColors();
  // el viaje se corrió (`shift`): los buses que sirven son los que llegan después de que tú llegas a la parada
  const at = useMemo(() => (shift ? { ...leg, departAt: leg.departAt + shift } : leg), [leg, Math.round(shift / 30)]);   // eslint-disable-line react-hooks/exhaustive-deps
  const deps = useMemo(() => nextDepartures(transit, at, now * 1000, 3), [at, Math.floor(now / 15)]);   // eslint-disable-line react-hooks/exhaustive-deps
  const d0 = deps[0];
  if (!d0) return null;
  const live = d0.kind === "live";
  const later = deps.slice(1).map((d) => Math.max(1, Math.round((d.at - now) / 60)));
  const laterText = later.length ? `Luego en ${later.length === 2 ? `${later[0]} y ${later[1]}` : later[0]} min${deps.slice(1).every((d) => d.kind === "live") ? "" : deps.slice(1).some((d) => d.kind === "schedule") ? " (horario)" : " (aprox.)"}` : "";
  const tone = live ? "#16a34a" : c.muted;
  const lead = prefix ? `${prefix} ` : "";
  return (
    <View style={{ marginTop: compact ? 0 : space[2], gap: 2 }}>
      {!compact ? <Text style={[type.headline, { color: c.text }]} numberOfLines={1}>{leg.shortName}{leg.headsign ? ` hacia ${tidyName(leg.headsign)}` : ""}</Text> : null}
      <View style={styles.nextRow}>
        {live ? <Eta at={d0.at} format={(t) => (t === "llegando" ? `${lead}ya está llegando` : `${lead}llega en ${t}`)} style={[type.caption, { color: tone, fontWeight: "700" }]} />
          : <Text style={[type.caption, { color: c.text, fontWeight: "700" }]}>{lead}{d0.at - now < 60 ? "sale ya" : `llega en ${Math.round((d0.at - now) / 60)} min`}</Text>}
        <Text style={[type.caption, { color: tone }]}>{departureNote(d0)}</Text>
      </View>
      {laterText ? <Text style={[type.caption, { color: c.muted }]}>{laterText}</Text> : null}
    </View>
  );
}
const departureNote = (d: LegDeparture) => (d.kind === "live" ? "· en vivo" : d.kind === "schedule" ? `· programado ${hm(d.at)}` : "· aprox.");

const styles = StyleSheet.create({ nextRow: { flexDirection: "row", alignItems: "center", gap: space[1], flexWrap: "wrap" } });
