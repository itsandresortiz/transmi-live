import { Alert, Linking, ScrollView, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import Constants from "expo-constants";
import { useAppearance, type AppearanceMode } from "@/appearance";
import { useOfflineMap } from "@/map/offlineMap";
import { useSaved } from "@/favorites";
import { useDemo } from "@/demo";
import { shareAvailable, useShareRides } from "@/shareRide";
import { CONFIG } from "@/config";
import { usePlanner } from "@/planner/store";
import { useTestsMode } from "@/tests";
import { CloseToolbar } from "@/ui/CloseToolbar";
import { GlassSegments } from "@/ui/GlassSegments";
import { Toggle } from "@/ui/kit";
import { Group, Row, ToggleRow } from "@/ui/SettingsList";
import { space, type, useColors } from "@/ui/theme";

/** Lo que se cambia una vez y se olvida: antes ocupaba casi toda la pantalla «Más». */
export default function Ajustes() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const appearance = useAppearance();
  const offline = useOfflineMap();
  const sharing = useShareRides();
  const saved = useSaved();
  const demo = useDemo();
  const tests = useTestsMode((x) => x.on) || demo.on;
  // casa y trabajo: si no hay, se busca el lugar; si ya hay, se puede cambiar o quitar
  const editPlace = (slot: "home" | "work") => {
    const label = slot === "home" ? "casa" : "trabajo", cur = saved[slot];
    const pick = () => { usePlanner.getState().setSaveAs(slot); router.dismissAll(); router.navigate("/viaje"); };
    if (!cur) { pick(); return; }
    Alert.alert(slot === "home" ? "Casa" : "Trabajo", cur.name, [
      { text: `Cambiar ${label}`, onPress: pick },
      { text: `Quitar ${label}`, style: "destructive", onPress: () => saved.setPlace(slot, null) },
      { text: "Cancelar", style: "cancel" },
    ]);
  };

  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[styles.screen, { paddingBottom: insets.bottom + space[10] }]} showsVerticalScrollIndicator={false}>
      <CloseToolbar />
        <Group bare title="APARIENCIA">
          <GlassSegments variant="plain" value={appearance.mode} onChange={(m) => appearance.setMode(m)}
            items={[{ key: "auto", label: "Automático" }, { key: "light", label: "Claro" }, { key: "dark", label: "Oscuro" }] as { key: AppearanceMode; label: string }[]} />
        </Group>

        <Group title="TUS LUGARES">
          <Row symbol="house.fill" tint="#10b981" title="Casa" value={saved.home?.name ?? "Agregar"} onPress={() => editPlace("home")} />
          <Row last symbol="briefcase.fill" tint="#6366f1" title="Trabajo" value={saved.work?.name ?? "Agregar"} onPress={() => editPlace("work")} />
        </Group>

        <Group title="MAPA" footer={offline.enabled ? (offline.progress != null ? `Guardando el mapa de Bogotá: ${offline.progress} %.` : offline.mb != null ? `Mapa de Bogotá guardado en el teléfono (${offline.mb} MB): sin señal se siguen viendo las calles.` : "El mapa de Bogotá se guarda en el teléfono (unos 20 MB, una sola vez) para verlo sin señal.") : "Sin señal, solo se ven las zonas del mapa que ya habías mirado."}>
          <ToggleRow symbol="map.fill" tint="#0ea5e9" title="Mapa sin conexión">
            <Toggle value={offline.enabled} onChange={(v) => offline.setEnabled(v)} label="Guardar el mapa de Bogotá para verlo sin señal" />
          </ToggleRow>
        </Group>

        {/* anónimo, encendido por defecto y se puede apagar; solo aparece cuando el servidor está configurado (ver supabase/LEEME-avisos.md) */}
        {shareAvailable() ? (
        <Group title="AYUDAR A MEJORAR EL MAPA" footer={CONFIG.shareLive
          ? "Cuando usas «Voy en este bus» y tu ubicación confirma que vas en él, la app envía cada 20 segundos por dónde va ese bus en su recorrido. No se envía nada tuyo: ni tu nombre, ni tu teléfono, ni tus coordenadas. Así los demás ven ese bus donde va de verdad. En los trasbordos de un viaje que sigues, envía solo en qué paradas te bajaste y subiste, cuánto caminaste y a qué lado saliste: así la app aprende cada trasbordo. Puedes apagarlo aquí cuando quieras."
          : "Cuando sigues un viaje con trasbordo, la app envía solo en qué paradas te bajaste y subiste, cuánto caminaste y a qué lado saliste. No se envía nada tuyo: ni tu nombre, ni tu teléfono, ni tus coordenadas, ni la hora. Así la app aprende cuánto toma cada trasbordo para todos. Puedes apagarlo aquí cuando quieras."}>
          <ToggleRow symbol="bus.fill" tint="#16a34a" title="Compartir de forma anónima">
            <Toggle value={sharing.on} onChange={(v) => sharing.set(v)} label={CONFIG.shareLive ? "Compartir de forma anónima por dónde va mi bus y mis trasbordos" : "Compartir de forma anónima mis trasbordos"} />
          </ToggleRow>
        </Group>
        ) : null}

        {tests ? (
        <Group title="PRUEBAS" footer={demo.error ?? (demo.on ? "Estás viendo buses de ejemplo (lotes reales de una noche anterior). No son datos en vivo: apágalo para volver a los datos reales." : "Muestra buses de ejemplo para probar el mapa, las paradas y «Voy en este bus» cuando no hay servicio. No son datos en vivo.")}>
          <ToggleRow symbol="play.fill" tint="#8b5cf6" title={demo.loading ? "Descargando buses de ejemplo…" : "Buses de ejemplo"}>
            <Toggle value={demo.on} disabled={demo.loading} onChange={(v) => { if (v) void demo.start(); else demo.stop(); }} label="Buses de ejemplo (demostración)" />
          </ToggleRow>
        </Group>
        ) : null}

        <Group title="ACERCA DE" footer={`TransMi LIVE ${Constants.expoConfig?.version ?? ""} · Con datos abiertos de TransMilenio. No es una app oficial.\n\nMapa: © OpenStreetMap · Edificios y lugares: Catastro Bogotá (IDECA) · Negocios: Overture Maps · Árboles: Jardín Botánico de Bogotá`}>
          <Row last symbol="hand.raised.fill" tint="#64748b" title="Política de privacidad" onPress={() => void Linking.openURL("https://transmilive.com/privacidad.html")} link />
        </Group>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: space[5], paddingTop: space[3], gap: space[5] },
});
