import * as Location from "expo-location";

/**
 * Pide permiso (solo con la app abierta) y devuelve dónde estás, o null si no hay permiso o no se pudo.
 * La última posición guardada solo sirve si es reciente (≤30 s) y precisa (≤60 m): antes se tomaba cualquiera y «Cómo llegar» podía salir
 * de donde estabas minutos antes (posible causa, junto con medir en línea recta, de que el 2026-12-21 mandara a La Campiña en vez del Portal Suba). Si no,
 * se pide una nueva (hasta 6 s) y, si no llega, la última que haya.
 * `ask` falso: nadie pidió ubicarse en este momento. No se pide el permiso ni, en Android con la ubicación del teléfono apagada, se abre la
 * ventana del sistema «Activa la ubicación» (que getCurrentPositionAsync muestra por su cuenta).
 */
export async function locateMe(ask = true): Promise<{ lat: number; lon: number } | null> {
  try {
    const cur = await Location.getForegroundPermissionsAsync();
    const perm = cur.granted || !ask ? cur : await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return null;
    const recent = await Location.getLastKnownPositionAsync({ maxAge: 30_000, requiredAccuracy: 60 });
    const p = recent
      ?? (await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: ask ? Location.Accuracy.High : Location.Accuracy.Balanced, mayShowUserSettingsDialog: ask }).catch(() => null),
        new Promise<null>((r) => setTimeout(() => r(null), 6000)),
      ]))
      ?? (await Location.getLastKnownPositionAsync());
    return p ? { lat: p.coords.latitude, lon: p.coords.longitude } : null;
  } catch { return null; }
}

/** Dónde estás, solo si ya habías dado el permiso y sin abrir ninguna ventana: para Inicio y para todo lo que se repite solo. */
export const locateQuietly = () => locateMe(false);
