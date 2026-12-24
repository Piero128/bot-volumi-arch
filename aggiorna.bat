@echo off
rem Ferma il bot (chiude il giro in corso) e scarica l'ultima versione da GitHub. Poi riavvialo con: node configura.mjs parti
cd /d "%~dp0"
rem tutto su una riga: git pull puo cambiare questo file mentre gira
node configura.mjs aggiorna & pause & exit /b
