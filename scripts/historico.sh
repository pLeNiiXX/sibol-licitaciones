#!/bin/bash
# Carga el histórico de PLACSP mes a mes (4 meses a la vez) con scripts/rellenar.mjs.
# Uso: bash scripts/historico.sh 202301 202608
cd "$(dirname "$0")/.."
desde=${1:-202301}; hasta=${2:-202608}
meses=(); y=${desde:0:4}; m=${desde:4:2}
while [ "$y$m" -le "$hasta" ]; do meses+=("$y$m"); m=$((10#$m+1)); if [ $m -gt 12 ]; then m=1; y=$((y+1)); fi; m=$(printf %02d $m); done
printf "%s\n" "${meses[@]}" | xargs -P 4 -I{} node scripts/rellenar.mjs {} --feed placsp >> logs/historico_placsp.log 2>&1
printf "%s\n" "${meses[@]}" 202609 202610 | xargs -P 4 -I{} node scripts/rellenar.mjs {} --feed placsp_agregada >> logs/historico_agregada.log 2>&1
echo "TERMINADO $(date)" >> logs/historico_placsp.log
