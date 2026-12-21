import { useEffect, useState } from "react";
import { ScrollView, type StyleProp, Text, type TextStyle, View } from "react-native";
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from "react-native-reanimated";
import { useAccessibility } from "@/accessibility";

/** Espacio entre el final del texto y su copia, que entra por la derecha. */
const GAP = 40;

/** Texto de una sola línea: si no cabe en `maxWidth`, corre despacio hacia la izquierda como una cinta (detrás entra otra vez por la
 *  derecha) para poder leerlo completo, sin saltar de renglón. Antes iba y volvía, y al devolverse no se alcanzaba a leer.
 *  Con «Reducir movimiento» se queda quieto y se corta con puntos suspensivos. */
export function Marquee({ text, style, maxWidth }: { text: string; style?: StyleProp<TextStyle>; maxWidth: number }) {
  const { reduceMotion } = useAccessibility();
  const [w, setW] = useState(0);
  const x = useSharedValue(0);
  const moving = w - maxWidth > 4 && !reduceMotion;
  const lap = Math.ceil(w) + GAP;
  useEffect(() => {
    cancelAnimation(x); x.value = 0;
    if (!moving) return;
    const ms = (lap / 30) * 1000;      // ~30 puntos por segundo, parejo: se alcanza a leer
    // una pausa al empezar cada vuelta (el texto quieto desde su comienzo), luego corre y salta sin que se note al punto de partida
    x.value = withRepeat(withSequence(withDelay(1600, withTiming(-lap, { duration: ms, easing: Easing.linear })), withTiming(0, { duration: 0 })), -1, false);
    return () => cancelAnimation(x);
  }, [moving, lap, text, x]);
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  if (reduceMotion) return <Text style={[style, { maxWidth }]} numberOfLines={1}>{text}</Text>;
  return (
    <View style={{ maxWidth, overflow: "hidden" }} accessible accessibilityLabel={text}>
      {/* dentro de una fila que se desplaza el texto se mide con su ancho real, sin cortarse */}
      <ScrollView horizontal scrollEnabled={false} showsHorizontalScrollIndicator={false} pointerEvents="none">
        <Animated.View style={[slide, { flexDirection: "row" }]}>
          <Text style={style} numberOfLines={1} onLayout={(e) => setW(e.nativeEvent.layout.width)}>{text}</Text>
          {moving ? <Text style={[style, { marginLeft: GAP }]} numberOfLines={1} importantForAccessibility="no" accessibilityElementsHidden>{text}</Text> : null}
        </Animated.View>
      </ScrollView>
    </View>
  );
}
