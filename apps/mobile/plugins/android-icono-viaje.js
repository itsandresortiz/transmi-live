/** El aviso fijo de Android «Guiándote en tu viaje» (ubicación con el teléfono bloqueado) usa el mismo bus blanco del aviso del viaje; sin
 *  esto Android pone el ícono de la app, que en la barra de estado se ve como un cuadro blanco. Va ANTES de `expo-location` en `app.json`:
 *  los cambios se aplican del último al primero y `expo-location` borra este dato si no trae ícono propio. */
const { withAndroidManifest, AndroidConfig } = require("expo/config-plugins");

module.exports = (config) =>
  withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(app, "expo.modules.location.foreground_service_icon", "@drawable/tm_trip_bus", "resource");
    return c;
  });
