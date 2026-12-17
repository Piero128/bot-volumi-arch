@echo off
rem Scarica l'ultima versione del bot da GitHub. Prima ferma il bot (Ctrl+C una volta), dopo riavvialo con: node avvia.mjs
rem I tuoi file (config.json, chiavi, stato.json, fills.csv, registro.log) non vengono toccati.
cd /d "%~dp0"
git pull --ff-only && call npm ci && echo Aggiornato. Ora riavvia il bot: node avvia.mjs
pause
