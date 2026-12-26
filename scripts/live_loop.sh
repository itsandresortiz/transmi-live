#!/usr/bin/env bash
# Mira cada ~7 s si TransMilenio publicó datos nuevos (ellos actualizan cada 21 s)
# y los sube a la rama "live-data" solo cuando cambian.
# Variables opcionales (para pruebas): REPO_URL, FEED_BASE, ITER, GAP.
set -uo pipefail
URL="${REPO_URL:-https://x-access-token:${GITHUB_TOKEN}@github.com/${GITHUB_REPOSITORY}.git}"
BASE="${FEED_BASE:-https://gtfs.transmilenio.gov.co}"
N="${ITER:-40}"; GAP="${GAP:-7}"
W="$(mktemp -d)"; T="$(mktemp -d)"
git clone -q --depth 1 --branch live-data "$URL" "$W" 2>/dev/null || git init -q -b live-data "$W"
cd "$W"
git config user.name "transmi-live-bot"
git config user.email "actions@users.noreply.github.com"
for i in $(seq 1 "$N"); do
  changed=0
  for f in positions.pb tripupdates.pb alerts.pb; do
    if curl -fsSL --retry 2 --max-time 30 -A "Mozilla/5.0 (transmi-live)" -o "$T/$f" "$BASE/$f"; then
      if ! cmp -s "$T/$f" "$W/$f"; then cp "$T/$f" "$W/$f"; changed=1; fi
    else
      echo "no se pudo bajar $f"
    fi
  done
  if [ "$changed" = 1 ]; then
    printf '{"pos":"%s","tu":"%s","al":"%s","at":%s}\n' "$(sha1sum positions.pb | cut -c1-12)" "$(sha1sum tripupdates.pb | cut -c1-12)" "$(sha1sum alerts.pb | cut -c1-12)" "$(date +%s)" > meta.json
    # los archivos que publica el proceso diario (rutas y red) no son de este bucle: se toman siempre de lo que hay publicado,
    # para no pisarlos con la copia vieja que se bajó al empezar
    if git fetch -q --depth 1 "$URL" live-data 2>/dev/null; then
      # todo lo que no es de este bucle (antes era una lista fija y dejaba viejos aprendizaje.json y stop-fixes.json). Se escribe aparte y se
      # pone en su sitio solo si salió completo
      for keep in $(git ls-tree --name-only FETCH_HEAD | grep -vxE '(positions|tripupdates|alerts)\.pb|meta\.json'); do
        git show "FETCH_HEAD:$keep" > "$T/keep" 2>/dev/null && mv "$T/keep" "$W/$keep"
      done
    fi
    git checkout -q --orphan "s$i"
    git add -A
    git commit -q -m "datos $(date -u +%Y-%m-%dT%H:%M:%SZ)"
    git push -q --force "$URL" "s$i":live-data && echo "[$i/$N] publicado $(date -u +%T)" || echo "[$i/$N] el push falló"
  fi
  [ "$i" -lt "$N" ] && sleep "$GAP"
done
exit 0
