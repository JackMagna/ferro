#!/usr/bin/env bash
# Controllo dei segreti: fallisce se nei file del repository c'è una chiave o un token.
# La configurazione Firebase va solo nelle variabili d'ambiente (vedi .env.example),
# mai in un file del repository: anche una chiave poi tolta resta nella cronologia.
# Uso: bash scripts/check-secrets.sh  (lo esegue anche il workflow «Controllo segreti»)
set -u
PATTERN='AIza[0-9A-Za-z_-]{35}|-----BEGIN [A-Z ]*PRIVATE KEY-----|gh[pousr]_[0-9A-Za-z]{36}|github_pat_[0-9A-Za-z_]{40,}|ya29\.[0-9A-Za-z_-]{30,}|sk-[A-Za-z0-9_-]{32,}|"private_key_id"'
found=$(git grep -nIE "$PATTERN" -- . ':!scripts/check-secrets.sh' || true)
if [ -n "$found" ]; then
  echo "Trovati possibili segreti (il valore è nascosto):"
  echo "$found" | cut -d: -f1,2 | sed 's/^/  /'
  echo "Togli il valore dal file e mettilo in una variabile d'ambiente o in un secret di GitHub."
  echo "Se è una chiave vera già caricata, va anche ruotata nella console."
  exit 1
fi
echo "Nessun segreto trovato."
