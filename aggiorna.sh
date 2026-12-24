#!/bin/sh
# Ferma il bot (chiude il giro in corso) e scarica l'ultima versione da GitHub. Poi riavvialo con: node configura.mjs parti
cd "$(dirname "$0")" && exec node configura.mjs aggiorna
