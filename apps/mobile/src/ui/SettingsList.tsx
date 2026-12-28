import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { SymbolView, type SFSymbol } from "./Symbol";
import { Tap } from "./kit";
import { radius, space, type, useColors } from "./theme";

/** Una fila de lista al estilo de Ajustes de iOS: icono en un cuadro de color, título, un valor opcional a la derecha y la flecha. */
export function Row({ symbol, tint, title, value, onPress, last = false, link = false }: { symbol: SFSymbol; tint: string; title: string; value?: string; onPress(): void; last?: boolean; link?: boolean }) {
  const c = useColors();
  return (
    <Tap onPress={onPress} accessibilityRole={link ? "link" : "button"} accessibilityLabel={value ? `${title}, ${value}` : title}>
      <View style={styles.row}>
        <View style={[styles.tile, { backgroundColor: tint }]}><SymbolView name={symbol} tintColor="#ffffff" size={17} /></View>
        <View style={[styles.rowBody, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line }]}>
          <Text style={[type.body, { color: c.text, flex: 1 }]} numberOfLines={1}>{title}</Text>
          {value ? <Text style={[type.body, { color: c.muted, flexShrink: 1, maxWidth: "55%", textAlign: "right" }]} numberOfLines={1}>{value}</Text> : null}
          <SymbolView name={link ? "arrow.up.right" : "chevron.right"} tintColor={c.muted} size={12} />
        </View>
      </View>
    </Tap>
  );
}

export function Group({ title, children, footer, bare = false }: { title?: string; children: ReactNode; footer?: string; /** Sin tarjeta alrededor (el contenido ya trae su propia forma). */ bare?: boolean }) {
  const c = useColors();
  return (
    <View style={styles.group}>
      {title ? <Text style={[type.eyebrow, { color: c.muted, marginLeft: space[4] }]}>{title}</Text> : null}
      {bare ? children : <View style={[styles.groupCard, { backgroundColor: c.card }]}>{children}</View>}
      {footer ? <Text style={[type.caption, { color: c.muted, marginHorizontal: space[4] }]}>{footer}</Text> : null}
    </View>
  );
}

/** Una fila con interruptor (o cualquier control) a la derecha. */
export function ToggleRow({ symbol, tint, title, children }: { symbol: SFSymbol; tint: string; title: string; children: ReactNode }) {
  const c = useColors();
  return (
    <View style={styles.row}>
      <View style={[styles.tile, { backgroundColor: tint }]}><SymbolView name={symbol} tintColor="#ffffff" size={15} /></View>
      <View style={styles.rowBody}><Text style={[type.body, { color: c.text, flex: 1 }]}>{title}</Text>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[2] },
  groupCard: { borderRadius: radius.lg, borderCurve: "continuous", overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", paddingLeft: space[4], gap: space[3] },
  tile: { width: 30, height: 30, borderRadius: 8, borderCurve: "continuous", alignItems: "center", justifyContent: "center" },
  rowBody: { flex: 1, flexDirection: "row", alignItems: "center", gap: space[2], minHeight: 50, paddingRight: space[4] },
});
