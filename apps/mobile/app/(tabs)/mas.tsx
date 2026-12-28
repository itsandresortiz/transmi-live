import { Tullave } from "../../modules/tullave/src";
import { ScrollView, StyleSheet, Text, View, Pressable } from "react-native";
import * as Haptics from "expo-haptics";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { downText, liveDown } from "@/lastService";
import { SymbolView } from "@/ui/Symbol";
import { connectionStatus, savedRouteFamilies, searchAlerts } from "@transmi/application";
import { transit } from "@/composition-root";
import { nowMs } from "@/clock";
import { useNow, useTransitVersion } from "@/hooks";
import { useActiveMessages } from "@/messages";
import { reportProblem } from "@/report";
import { useSaved } from "@/favorites";
import { useDemo } from "@/demo";
import { PAGE, Tap } from "@/ui/kit";
import { useTestsMode } from "@/tests";
import { Group, Row } from "@/ui/SettingsList";
import { lift, space, type, useColors } from "@/ui/theme";

let secretTaps = 0;

/** «Más»: la tarjeta TuLlave y lo que se usa a diario. Lo que se cambia una vez (apariencia, casa y trabajo, mapa sin conexión…) está en «Ajustes». */
export default function Mas() {
  const c = useColors();
  const saved = useSaved();
  const demo = useDemo();
  const tests = useTestsMode();
  // las herramientas de pruebas aparecen en «Ajustes» al tocar 8 veces la línea de buses en la calle
  const secretTap = () => { if (tests.on || ++secretTaps < 8) return; tests.set(true); void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); };
  useTransitVersion(); useNow(15_000);
  const age = connectionStatus(transit, nowMs()).ageSeconds ?? 0, hasBuses = !liveDown(), late = age > 300;
  const alerts = searchAlerts(transit).length + useActiveMessages().length, favs = saved.stops.length + savedRouteFamilies(transit, saved.routes).length;
  const n = transit.fleet.size.toLocaleString("es-CO");
  const status = demo.on ? "Buses de ejemplo" : !hasBuses ? downText().title : late ? `${n} buses · dato de hace ${Math.round(age / 60)} min` : `${n} buses en la calle`;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.bg }]} edges={["top"]}>
      <ScrollView contentContainerStyle={[PAGE, styles.content]} showsVerticalScrollIndicator={false}>
        <Text style={[type.largeTitle, { color: c.text }]} accessibilityRole="header">Más</Text>

        {/* toda la tarjeta es el botón: abre el lector de una vez */}
        <Tap onPress={() => router.push(Tullave ? { pathname: "/card", params: { leer: "1" } } : "/card")} accessibilityRole="button" accessibilityLabel="Mi tarjeta TuLlave. Consultar el saldo acercando la tarjeta al teléfono">
          <View style={styles.hero}>
            <View style={styles.glowA} /><View style={styles.glowB} />
            <View style={styles.heroTop}>
              <Text style={styles.brand}>TuLlave</Text>
              <SymbolView name="wave.3.right" tintColor="#ffffff" size={22} />
            </View>
            <View style={{ gap: 2 }}>
              <Text style={styles.heroTitle}>Consulta tu saldo</Text>
              <Text style={styles.heroSub}>{Tullave ? "Acerca la tarjeta al teléfono" : "Pronto en Android"}</Text>
            </View>
          </View>
        </Tap>

        <Group>
          <Row symbol="bell.fill" tint="#e11d2e" title="Avisos del servicio" value={alerts ? String(alerts) : undefined} onPress={() => router.push("/avisos")} />
          <Row symbol="star.fill" tint="#f59e0b" title="Favoritos" value={favs ? String(favs) : undefined} onPress={() => router.push("/favoritos")} />
          <Row last symbol="location.fill" tint="#3b82f6" title="Cerca de mí" onPress={() => router.push("/cerca")} />
        </Group>

        <Group>
          <Row symbol="gearshape.fill" tint="#64748b" title="Ajustes" onPress={() => router.push("/ajustes")} />
          <Row last symbol="exclamationmark.bubble.fill" tint="#8b5cf6" title="Reportar o dar una idea" onPress={() => reportProblem({ what: "la app en general" })} link />
        </Group>

        <Pressable onPress={secretTap} hitSlop={12} accessible accessibilityLabel={status} style={styles.status}>
          <View style={[styles.dot, { backgroundColor: demo.on ? "#8b5cf6" : hasBuses && !late ? "#22c55e" : "#f59e0b" }]} />
          <Text style={[type.caption, { color: c.muted, fontVariant: ["tabular-nums"] }]}>{status}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: space[5], gap: space[5], paddingBottom: space[10] * 3 },
  hero: { borderRadius: 26, borderCurve: "continuous", backgroundColor: "#16161a", padding: space[5], gap: space[10], overflow: "hidden", shadowColor: "#000", shadowOpacity: 0.22, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, ...lift(10, 20, 0.22) },
  glowA: { position: "absolute", right: -70, top: -90, width: 260, height: 260, borderRadius: 130, backgroundColor: "#e11d2e", opacity: 0.55 },
  glowB: { position: "absolute", left: -90, bottom: -120, width: 260, height: 260, borderRadius: 130, backgroundColor: "#ffffff", opacity: 0.06 },
  heroTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  brand: { color: "#ffffff", fontSize: 20, fontWeight: "800", letterSpacing: -0.4 },
  heroTitle: { color: "#ffffff", fontSize: 26, fontWeight: "800", letterSpacing: -0.6 },
  heroSub: { color: "#ffffff", opacity: 0.72, fontSize: 14, fontWeight: "500" },
  status: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space[2] },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
