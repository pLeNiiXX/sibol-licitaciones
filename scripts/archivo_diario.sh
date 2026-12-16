#!/bin/bash
# Archivo de suministros · puesta al día de cada noche (launchd: dev/com.sibol.archivo.plist).
# Vuelve a leer el mes en curso (y el anterior los 3 primeros días, por lo que se publique tarde),
# rehace los ficheros por organismo y publica el panel. Si algo falla, no publica.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin"
log() { echo "$(date '+%F %T') $*"; }
mes=$(date +%Y%m)
meses=("$mes")
if [ "$(date +%d)" -le 3 ]; then meses+=("$(date -v-1m +%Y%m)"); fi
for f in placsp_agregada placsp; do
  node scripts/archivo_meses.mjs "${meses[@]}" --feed $f --forzar
done
node scripts/archivo_construir.mjs
# Publica el panel (solo web/). Si a esa hora hay cambios del panel a medias, se publicarían también.
npx --yes netlify-cli deploy --prod --dir=web --site=c523865c-0364-4e96-9da5-ce84ce72c1f3 --message "archivo $(date +%F)" | grep -E "Deploy is live|Error" || true
log "archivo al día"
