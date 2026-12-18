import { StyleSheet, Text, View } from "react-native";
import { connectionStatus, isOffline, liveDownText, liveLevel } from "@transmi/application";
import { transit } from "@/composition-root";
import { nowMs } from "@/clock";
import { useNow, useTransitVersion } from "@/hooks";
import { agoShort } from "@/format";
import { useDemo } from "@/demo";
import { useWindowDimensions } from "react-native";
import { useActiveMessages } from "@/messages";
import { Glass } from "./kit";
import { Marquee } from "./Marquee";
import { space, type, useColors } from "./theme";

/** Dice de dónde sale lo que se ve: «En vivo» o «Sin datos en vivo». Nunca se presenta un dato viejo como si fuera de ahora. */
export function FeedStatus({ tint, light = false }: { tint?: string; light?: boolean }) {
  const c = useColors();
  useTransitVersion(); useNow(5000);
  const st = connectionStatus(transit, nowMs());
  // hay buses reportando = en vivo; solo si el último dato tiene más de 5 min se avisa del retraso, y «sin datos» solo si casi no hay buses
  // de madrugada reportan pocos buses, pero si su dato es reciente sigue siendo en vivo: se dice cuántos, no «sin datos»
  const level = liveLevel(transit, nowMs()), n = transit.fleet.size;
  const live = level === "live" || level === "few";
  const demo = useDemo((d) => d.on);
  // de noche, sin datos o con datos viejos, la razón es que el servicio terminó: se dice eso y no «sin datos» ni «con retraso»
  const down = liveDownText(nowMs(), isOffline(transit, nowMs())), closed = !live && down.closed, offline = down.offline;
  // recién abierta la app aún no llega la primera respuesta: no es que falten datos, es que vienen en camino
  const waiting = !demo && !offline && !closed && level === "none" && transit.lastBatchAt == null && transit.lastPollOkAt == null && transit.pollFailures === 0;
  const title = demo ? "Demostración" : offline ? down.short : closed ? down.title : waiting ? "Buscando buses" : level === "none" ? "Sin datos en vivo" : level === "late" ? "Datos con retraso" : "En vivo";
  const detail = demo ? "buses de ejemplo" : waiting ? "" : offline ? "se ve lo guardado" : closed ? "vuelve 4:30 a. m." : level === "few" ? `${n} ${n === 1 ? "bus" : "buses"} a esta hora` : st.ageSeconds != null ? (live ? `hace ${agoShort(st.ageSeconds)}` : `último dato hace ${agoShort(st.ageSeconds)}`) : "";
  // un mensaje del dueño (accidente, manifestación…) va al lado de «En vivo · hace N s», en la misma línea, deslizándose si es largo: así
  // nunca se deja de ver si los datos están en vivo
  const messages = useActiveMessages(), msg = demo ? undefined : messages[0];
  const { width } = useWindowDimensions();
  const dotColor = demo ? "#8b5cf6" : offline ? "#dc2626" : live ? "#22c55e" : closed || waiting ? "#94a3b8" : "#f59e0b";
  return (
    <Glass tint={tint} scheme={light ? "light" : undefined} style={styles.glass}>
      <View accessible accessibilityRole={msg ? "alert" : undefined} accessibilityLabel={`${title}${detail ? `, ${detail}` : ""}${msg ? `. Aviso de TransMi LIVE: ${msg.text}` : ""}`} style={styles.pill}>
        <View style={[styles.dot, { backgroundColor: dotColor }]} />
        <Text style={[type.caption, { color: c.text }]}>{title}</Text>
        {detail ? <Text style={[type.caption, { color: c.text, opacity: 0.7 }]} numberOfLines={1}>{detail}</Text> : null}
        {msg ? (
          <>
            <View style={[styles.sep, { backgroundColor: c.text }]} />
            <View style={[styles.dot, { backgroundColor: msg.important ? "#dc2626" : "#f59e0b" }]} />
            <Marquee text={msg.text} style={[type.caption, { color: c.text, fontWeight: "600" }]} maxWidth={Math.max(90, Math.min(width - 270, 220))} />
          </>
        ) : null}
      </View>
    </Glass>
  );
}
const styles = StyleSheet.create({
  glass: { borderRadius: 20, overflow: "hidden", alignSelf: "flex-start" },
  pill: { flexDirection: "row", alignItems: "center", gap: space[2], paddingVertical: space[2], paddingHorizontal: space[3] },
  dot: { width: 8, height: 8, borderRadius: 4 },
  sep: { width: StyleSheet.hairlineWidth * 2, height: 12, opacity: 0.25 },
});
