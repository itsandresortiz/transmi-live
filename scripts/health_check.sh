#!/usr/bin/env bash
# Revisa que lo que alimenta la app esté al día y escribe los problemas encontrados (uno por línea) en $1.
# Sin problemas el archivo queda vacío. Fuera del horario de servicio (Bogotá 05:00-22:00) no se exige frescura de buses.
# Variables: REPO (owner/repo), PROXY (URL de la función de Supabase), GH_TOKEN.
set -u
OUT="${1:-problems.txt}"; : > "$OUT"
REPO="${REPO:-itsandresortiz/transmi-live}"
PROXY="${PROXY:-https://kmefztxxhipjowgcfxds.supabase.co/functions/v1/rapid-responder}"
RAW="https://raw.githubusercontent.com/$REPO"
NOW=$(date +%s)
HOUR=$(TZ=America/Bogota date +%H); HOUR=$((10#$HOUR))
SERVICE=0; [ "$HOUR" -ge 5 ] && [ "$HOUR" -lt 22 ] && SERVICE=1
bad() { echo "$1" >> "$OUT"; echo "PROBLEMA: $1"; }

# 1) el intermediario (Supabase) responde y trae datos
META=$(curl -fsS -m 25 --retry 2 "$PROXY/meta" 2>/dev/null || true)
if [ -z "$META" ] || ! echo "$META" | grep -q '"pos"'; then
  bad "El intermediario de datos (Supabase) no responde o devuelve un error: $PROXY/meta"
else
  echo "intermediario OK"
  if [ "$SERVICE" = 1 ]; then
    SIZE=$(curl -fsS -m 25 -o /dev/null -w '%{size_download}' "$PROXY/positions" 2>/dev/null || echo 0)
    [ "${SIZE:-0}" -lt 2000 ] && bad "El intermediario responde pero las posiciones llegan vacías (${SIZE} bytes) en horario de servicio."
  fi
  # la nueva consulta larga debe seguir funcionando
  LIVE=$(curl -sS -m 30 -o /dev/null -w '%{http_code} %{content_type}' "$PROXY/live?wait=0" 2>/dev/null || true)
  case "$LIVE" in "200 application/x-transmi-live"*) echo "consulta larga OK";; *) bad "La consulta larga /live del intermediario no responde como se espera ($LIVE). Puede estar desplegada una versión antigua de la función.";; esac
fi

# 2) la copia de respaldo (rama live-data) se está actualizando
# con reintentos, como abajo: leída justo mientras la rama se reescribe, falla (falsa alarma del 2026-12-28, 6:36 a. m.)
MJ=$(curl -fsS -m 25 --retry 4 --retry-delay 5 --retry-all-errors "$RAW/live-data/meta.json?t=$NOW" 2>/dev/null || true)
AT=$(echo "$MJ" | sed -n 's/.*"at":\([0-9]*\).*/\1/p')
if [ -z "$AT" ]; then bad "No se pudo leer meta.json de la rama live-data."
else
  AGE=$((NOW - AT)); echo "live-data: ${AGE}s"
  [ "$SERVICE" = 1 ] && [ "$AGE" -gt 1500 ] && bad "La copia de respaldo (rama live-data) lleva $((AGE / 60)) minutos sin actualizarse."
fi

# 3) el GTFS reducido (rutas, paradas y recorridos) no está viejo
TMP=$(mktemp -d)
# con reintentos: la rama se reescribe cada pocos segundos y una descarga puede fallar justo en ese instante (falsa alarma del 2026-12-26)
if curl -fsS -m 120 --retry 4 --retry-delay 5 --retry-all-errors -o "$TMP/g.zip" "$RAW/live-data/gtfs-lite.zip" 2>/dev/null && unzip -tq "$TMP/g.zip" >/dev/null 2>&1; then
  D=$(unzip -l "$TMP/g.zip" | awk '/routes.txt/ {print $2" "$3}')
  TS=$(date -u -d "$D" +%s 2>/dev/null || echo 0)
  if [ "$TS" -gt 0 ]; then
    DAYS=$(( (NOW - TS) / 86400 )); echo "gtfs-lite: ${DAYS} días"
    [ "$DAYS" -gt 3 ] && bad "El GTFS de rutas y paradas (gtfs-lite.zip) tiene $DAYS días sin actualizarse (el flujo gtfs-daily debería correr cada día)."
  fi
else
  bad "No se pudo descargar o abrir gtfs-lite.zip de la rama live-data."
fi
rm -rf "$TMP"

# 4) horarios (rama schedule-data) y estadísticas (rama hop-stats)
for B in schedule-data hop-stats; do
  C=$(gh api "repos/$REPO/commits?sha=$B&per_page=1" --jq '.[0].commit.committer.date' 2>/dev/null || true)
  if ! echo "$C" | grep -Eq '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'; then
    # una rama todavía inexistente o una consulta fallida no es motivo de alarma: solo se informa
    echo "$B: no se pudo leer ($C)" | head -c 200; echo; continue
  fi
  CT=$(date -u -d "$C" +%s); DAYS=$(( (NOW - CT) / 86400 )); echo "$B: ${DAYS} días"
  LIM=3; [ "$B" = hop-stats ] && LIM=2
  [ "$DAYS" -gt "$LIM" ] && bad "La rama $B lleva $DAYS días sin actualizarse."
done

# 5) historial de buses: un archivo parcial cada 30 min y el día anterior cerrado
AS=$(mktemp)
for M in $(for D in 10 1 0; do TZ=America/Bogota date -d "$D days ago" +%Y-%m; done | sort -u); do
  ID=$(gh api "repos/$REPO/releases?per_page=100" --jq "[.[] | select(.draft and .name == \"historia-$M\")] | sort_by(.id) | .[0].id // empty" 2>/dev/null || true)
  [ -n "$ID" ] && gh api --paginate "repos/$REPO/releases/$ID/assets?per_page=100" --jq '.[] | [.name, (.created_at | fromdateiso8601), (.label // "")] | @tsv' >> "$AS" 2>/dev/null
done
if [ ! -s "$AS" ]; then bad "No se encuentra el historial de buses (borrador «historia-AAAA-MM»)."
else
  # el parcial más reciente y, si ya se unieron, el archivo del día más reciente
  LAST=$(grep -E '^(p|pasos)-' "$AS" | sort -t"$(printf '\t')" -k2,2n | tail -1); LT=$(echo "$LAST" | cut -f2); LL=$(echo "$LAST" | cut -f3)
  AGE=$(( (NOW - ${LT:-0}) / 60 )); echo "historia: hace $AGE min ($LL)"
  if [ "$SERVICE" = 1 ]; then
    [ "$AGE" -gt 80 ] && bad "El historial de buses lleva más de una hora sin guardar nada."
    case "$LAST" in p-*)
      P=$(echo "$LL" | sed -n 's/.*pasos=\([0-9]*\).*/\1/p'); L=$(echo "$LL" | sed -n 's/.*lotes=\([0-9]*\).*/\1/p')
      # media hora trae ~60–90 lotes; al relanzarse, el primer archivo puede ser corto: solo se avisa si llegaron lotes y no hubo pasos, o casi ninguno
      { [ "${P:-0}" = 0 ] || [ "${L:-0}" -lt 3 ]; } && bad "El historial de buses se está grabando casi vacío ($LL)."
      # retrasos en la recolección: pocos lotes para el tiempo grabado (TransMilenio publica ~2 por minuto) o reportes que llegan viejos
      M=$(echo "$LL" | sed -n 's/.*min=\([0-9]*\).*/\1/p'); E=$(echo "$LL" | sed -n 's/.*edad=\([0-9]*\).*/\1/p')
      [ "${M:-0}" -ge 20 ] && [ "${L:-0}" -lt "$M" ] && bad "El historial recibe menos datos de lo normal ($L lotes en $M min)."
      [ "${E:-0}" -gt 300 ] && bad "Las posiciones llegan con más de 5 minutos de atraso ($E s).";;
    esac
  fi
  YD=$(TZ=America/Bogota date -d '1 day ago' +%F)
  # la versión semanal de lo aprendido (la primera se guarda en el cierre del 2026-12-27)
  AP=$(grep -E '^aprendido-[0-9-]{10}\.json' "$AS" | cut -f2 | sort -n | tail -1)
  [ "$YD" \> 2026-12-27 ] && [ $(( (NOW - ${AP:-0}) / 86400 )) -gt 9 ] && bad "La versión semanal de lo aprendido lleva más de 9 días sin guardarse."
  # el control de calidad de ayer. El 26-dic-2026 empezó a grabarse a las 4:33 a. m.: no se alarma por eso
  Q=$(grep "^calidad-$YD" "$AS" | tail -1 | cut -f3); echo "calidad de $YD: ${Q:-todavía no}"
  if [ "$HOUR" -ge 9 ]; then
    if grep -q "^p-$YD" "$AS"; then bad "El historial del $YD no se ha podido cerrar (siguen sus archivos parciales)."
    elif [ -z "$Q" ]; then bad "El historial del $YD no tiene control de calidad."; fi
  fi
  case "$Q" in ""|estado=bueno*) ;; *) [ "$YD" != 2026-12-26 ] && bad "El historial del $YD no quedó bien: $(echo "$Q" | sed 's/.*estado=\([^ ]*\).*motivo=\(.*\)/\1, \2/' | tr '_' ' ').";; esac
fi
rm -f "$AS"

# 6) procesos que fallan seguido: las tres últimas corridas terminadas en error
for W in live-data widget-data hop-stats signal-stats stop-order gtfs-daily historia historia-cierre deploy-web; do
  F=$(gh api "repos/$REPO/actions/workflows/$W.yml/runs?status=completed&per_page=10" --jq '[.workflow_runs[] | select(.conclusion != "cancelled") | .conclusion][0:3] | if length == 3 and all(. != "success") then "si" else "no" end' 2>/dev/null || true)
  [ "$F" = si ] && bad "El proceso $W falló las tres últimas veces."
done

# 7) lo aprendido de los trasbordos se publica cada hora (función «viajes»); si se detiene, el reloj de Supabase o la función están fallando
if [ -n "${APRENDIZAJE_URL:-}" ]; then
  J=$(curl -fsS -m 25 --retry 2 "$APRENDIZAJE_URL?t=$NOW" 2>/dev/null || true); T=$(echo "$J" | sed -n 's/.*"at":\([0-9]*\).*/\1/p')
  if [ -z "$T" ]; then bad "No se pudo leer lo aprendido de los trasbordos (función «viajes» de Supabase)."
  else H=$(( (NOW - T) / 3600 )); echo "trasbordos: publicado hace ${H} h, total $(echo "$J" | sed -n 's/.*"total":\([0-9]*\).*/\1/p')"; [ "$H" -gt 5 ] && bad "Lo aprendido de los trasbordos lleva $H horas sin publicarse (función «viajes» o su reloj en Supabase)."; fi
fi
exit 0
