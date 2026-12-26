import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { Route } from "@transmi/domain";
import { matchParts } from "@transmi/application";
import { SymbolView, type SFSymbol } from "@/ui/Symbol";
import { RouteBadge } from "@/ui/RouteBadge";
import { Tap } from "@/ui/kit";
import { radius, space, type, useColors } from "@/ui/theme";

export interface ListRowProps {
  title: string; sub?: string;
  /** A la izquierda va el recuadro de la ruta o, si no hay, un icono en un círculo de color. */
  route?: Route; symbol?: SFSymbol; tint?: string;
  /** Lo que se escribió en el buscador: se resalta dentro del título. */
  match?: string;
  /** A la derecha: abre algo (flecha) o lleva a «Cómo llegar». */
  go?: "open" | "trip";
  /** Primera y última fila del grupo: ahí van las esquinas redondas y no va la línea de abajo. */
  first?: boolean; last?: boolean;
  onPress(): void; a11y?: string;
}

/** Fila de una lista agrupada como las de iOS: un solo bloque con líneas finas entre filas, en vez de una tarjeta por fila (caben más y se
 *  lee de corrido). Cada fila trae su propio fondo, así la lista larga puede pintar solo las que se ven. */
export function ListRow({ title, sub, route, symbol = "mappin", tint, match, go = "open", first = false, last = false, onPress, a11y }: ListRowProps) {
  const c = useColors();
  const corners = { borderTopLeftRadius: first ? radius.lg : 0, borderTopRightRadius: first ? radius.lg : 0, borderBottomLeftRadius: last ? radius.lg : 0, borderBottomRightRadius: last ? radius.lg : 0 };
  return (
    <Tap still onPress={onPress} hitSlop={0} accessibilityRole="button" accessibilityLabel={a11y ?? (sub ? `${title}, ${sub}` : title)} style={[styles.row, corners, { backgroundColor: c.card }]}>
      <View style={styles.lead}>{route ? <RouteBadge route={route} /> : <View style={[styles.ico, { backgroundColor: tint ?? c.accent }]}><SymbolView name={symbol} tintColor="#ffffff" size={16} /></View>}</View>
      <View style={[styles.body, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line }]}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[type.headline, { color: c.text }]} numberOfLines={2}>{match ? matchParts(title, match).map((p, i) => <Text key={i} style={p.hit ? { color: c.accent } : undefined}>{p.text}</Text>) : title}</Text>
          {sub ? <Text style={[type.caption, { color: c.muted }]} numberOfLines={1}>{sub}</Text> : null}
        </View>
        <SymbolView name={go === "trip" ? "arrow.triangle.turn.up.right.diamond.fill" : "chevron.right"} tintColor={go === "trip" ? c.accent : c.muted} size={go === "trip" ? 18 : 13} />
      </View>
    </Tap>
  );
}

/** Título de un grupo de filas, con una acción opcional a la derecha («Borrar», «Ver las 23»). */
export function ListHead({ title, action, onAction, a11y }: { title: string; action?: string; onAction?(): void; a11y?: string }): ReactNode {
  const c = useColors();
  return (
    <View style={styles.head}>
      <Text style={[type.eyebrow, { color: c.muted }]} accessibilityRole="header">{title}</Text>
      {action ? <Tap onPress={onAction} accessibilityRole="button" accessibilityLabel={a11y ?? action}><Text style={[type.caption, { color: c.accent, fontSize: 14, fontWeight: "600" }]}>{action}</Text></Tap> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "stretch", paddingLeft: space[3], borderCurve: "continuous", overflow: "hidden" },
  lead: { minWidth: 48, alignItems: "center", justifyContent: "center", marginRight: space[3] },
  ico: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  body: { flex: 1, flexDirection: "row", alignItems: "center", gap: space[2], minHeight: 60, paddingVertical: space[2], paddingRight: space[4] },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space[1], paddingTop: space[4], paddingBottom: space[2] },
});
