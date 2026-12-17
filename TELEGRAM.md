# Bot Telegram di Arch (istruzioni per l'agente)

`telegram.mjs` è già pronto: **non riscriverlo e non modificarlo** (arriva con gli aggiornamenti da GitHub). Valgono tutte le regole di `AGENTS.md`.
È un bot Telegram personale, solo per Arch e solo in lettura: avvisi del bot volumi, menu a pulsanti, riassunto della sera.
Non manda ordini e risponde solo al chat id salvato in `chiavi/telegram.json`.

## Cosa fa
- **Menu** (`/arch` o `/start`): un messaggio con 8 pulsanti che cambiano la scheda sul posto: Arch (conto, risultato e volume di oggi,
  coppia aperta con stop e take profit, API key), Esecuzioni, Giorni, Ordini, ⭐ Punti, 🏆 Classifica, 📈 Attività, 💰 Valore. `/stato` e `/punti` rispondono subito.
- **Avvisi** (solo quelli importanti, mai uno a ogni giro): dalle righe nuove di `registro.log` (versione nuova del bot, stop scattato,
  stop o take profit eseguito, stop non messo o mancante, tetto di perdita, errore, API key da rinnovare, bot fermo) e dal conto su Arch
  (bot fermo senza dirlo, una gamba aperta da sola da più di 10 minuti, nessuno stop sull'exchange da più di 5 minuti, API key sotto i 5 giorni).
- **Riassunto alle 21:05** (ora del computer): volume e risultato di oggi, conto, punti e costo dei punti.
- "Oggi" è il giorno UTC, come per il bot e per Arch: i messaggi dicono da che ora parte ("dalle 01:00" in Italia d'inverno).
- Punti, classifica, attività e valore vengono da richieste non documentate del sito di Arch (pagina Rewards): se Arch le cambia, la scheda dice "non disponibile".
  Il **Valore** è un'ipotesi (200 M $ di valutazione, quote dei lanci simili, nessuna fonte ufficiale su token e date): dillo all'utente se te lo chiede.

## Collegarlo (ultimo passo della configurazione)
1. L'utente crea il bot con @BotFather seguendo `Guida bot Telegram.pdf` (capitolo 1) e ottiene il **token**.
2. Crea `chiavi/telegram.json` con dentro `{"token": "INCOLLA-QUI-IL-TOKEN"}` e aprilo all'utente nell'editor di testo
   (Linux `xdg-open`, macOS `open -t`, Windows `notepad`). L'utente incolla il token al posto della scritta e salva.
   **Non chiedergli di incollarlo nella chat** e non stamparlo mai. Per controllare che ci sia: `node -e "console.log(require('./chiavi/telegram.json').token.length > 30)"`.
3. Lancia `node telegram.mjs collega` e di' all'utente di aprire il suo bot su Telegram, premere **Avvia** e scrivergli un messaggio qualsiasi.
   Il programma salva il chat id di chi scrive e risponde "Collegato". Controlla con l'utente che il nome stampato sia il suo.
4. Prova senza mandare niente: `node telegram.mjs prova` stampa tutte le schede e il riassunto della sera (con `"simulazione": false` e la API key al suo posto, circa un minuto).
5. Da qui in poi parte da solo con `node avvia.mjs`, insieme al bot e alla dashboard. Se il bot gira già, riavvia `avvia.mjs` (Ctrl+C una volta, aspetta "bot fermo", rilancia)
   oppure lancia `node telegram.mjs` in un'altra finestra. All'avvio arriva il messaggio "Bot Telegram di Arch avviato".

## Problemi
| messaggio | cosa fare |
|---|---|
| `manca il token del bot Telegram` | rifare il punto 2 |
| `manca il chat id` | rifare il punto 3 |
| `Telegram: Unauthorized` | token sbagliato o rigenerato con BotFather: l'utente rimette quello giusto nel file |
| `Telegram: Conflict` | `telegram.mjs` acceso due volte con lo stesso token: lasciarne acceso uno solo |
