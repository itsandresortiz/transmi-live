/** `expo-task-manager` agrega el modo «fetch» (despertar la app cada tanto), que aquí no se usa: solo hace falta «location», para guiar un
 *  viaje con el teléfono bloqueado. Apple pregunta por los modos que se declaran y no se usan. Va ANTES de los demás en `app.json`: los
 *  cambios se aplican del último al primero, así que este queda al final. */
const { withInfoPlist } = require("expo/config-plugins");

module.exports = (config) =>
  withInfoPlist(config, (c) => {
    c.modResults.UIBackgroundModes = (c.modResults.UIBackgroundModes ?? []).filter((m) => m !== "fetch");
    return c;
  });
