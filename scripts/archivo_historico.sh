#!/bin/bash
# Archivo de suministros: carga completa desde ene-2023 (los dos feeds de PLACSP), 3 meses a la vez.
#   bash scripts/archivo_historico.sh 202301 202611
cd "$(dirname "$0")/.."
desde=${1:-202301}; hasta=${2:-$(date +%Y%m)}
meses=(); y=${desde:0:4}; m=${desde:4:2}
while [ "$y$m" -le "$hasta" ]; do meses+=("$y$m"); m=$((10#$m+1)); if [ $m -gt 12 ]; then m=1; y=$((y+1)); fi; m=$(printf %02d $m); done
mkdir -p logs
for feed in placsp_agregada placsp; do
  printf '%s\n' "${meses[@]}" | xargs -P 3 -I{} node scripts/archivo_meses.mjs {} --feed $feed >> logs/archivo_$feed.log 2>&1
done
echo "hecho" >> logs/archivo_placsp.log
