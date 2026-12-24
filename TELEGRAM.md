# Bot Telegram di Arch (istruzioni per l'agente)

`telegram.mjs` è già pronto: **non riscriverlo e non modificarlo** (arriva con gli aggiornamenti da GitHub). Valgono tutte le regole di `AGENTS.md`.
È un bot Telegram personale, solo per Arch e solo in lettura: avvisi del bot volumi, menu a pulsanti, riassunto della sera.
Non manda ordini e risponde solo al chat id salvato in `chiavi/telegram.json`.

## Cosa fa
- **Menu** (`/arch` o `/start`): un messaggio con 6 pulsanti che cambiano la scheda sul posto: Arch (conto, risultato e volume di oggi,
  coppia aperta con stop e take profit, posizioni aperte a mano, API key), Esecuzioni, Giorni, Ordini, ⭐ Punti, 🚀 Hopium. `/stato`, `/punti` e `/hopium` rispondono subito.
- **Avvisi** (solo quelli importanti, mai uno a ogni giro): dalle righe nuove di `registro.log` (versione nuova del bot, stop scattato,
  stop o take profit eseguito, stop non messo o mancante, tetto di perdita (una volta al giorno), errore, API key da rinnovare, bot fermo) e dal conto su Arch
  (bot fermo senza dirlo, una gamba aperta da sola da più di 10 minuti, nessuno stop sull'exchange da più di 5 minuti, API key sotto i 5 giorni).
- **Riassunto alle 21:05** (ora del computer): volume e risultato di oggi, conto, punti e costo dei punti.
- "Oggi" è il giorno UTC, come per il bot e per Arch: i messaggi dicono da che ora parte ("dalle 01:00" in Italia d'inverno).
- **Punti** (Season 1, dal 19/12/2026): ogni settimana Arch divide 250.000 punti in proporzione alle commissioni pagate, chiude il sabato alle 01:00 italiane.
  La scheda mostra punti totali, ultima settimana ricevuta, pending (quota provvisoria del pool di questa settimana), quota dei punti usciti, volume e costo della settimana.
- I punti vengono da una richiesta non documentata del sito di Arch (pagina Rewards): se Arch la cambia, la scheda dice "non disponibili".
- **Hopium** è un'ipotesi (Season 0 = 15% di tutti i punti; FDV 100/200/300 M $ e 5/12,5/25% della supply ai punti; nessuna fonte ufficiale su token e date): dillo all'utente se te lo chiede.

## Collegarlo
Lo fa `node configura.mjs` (vedi `AGENTS.md`):
1. l'utente crea il bot con @BotFather (`Guida bot Telegram.pdf`), incolla il **token** in `chiavi/token-telegram.txt`, che si apre da solo, salva,
   poi apre il suo bot su Telegram e preme **Avvia**. **Non chiedergli il token nella chat** e non stamparlo mai;
2. rilanciando `node configura.mjs` il token passa in `chiavi/telegram.json`, il file di testo sparisce, il programma salva il chat id di chi ha scritto
   al bot e risponde "Collegato". Controlla con l'utente che il nome stampato sia il suo.

`node telegram.mjs prova` stampa tutte le schede senza mandare niente (con `"simulazione": false` e la API key al suo posto, circa un minuto).
Parte da solo con il bot; se il bot era già acceso, riavvialo. All'avvio arriva il messaggio "Bot Telegram di Arch avviato".
Per collegarlo dopo aver scelto `--senza-telegram`: togli `"telegram": false` da `config.json` e rilancia `node configura.mjs`.

## Problemi
| messaggio | cosa fare |
|---|---|
| `Telegram rifiuta quel token` | token sbagliato o rigenerato con BotFather: l'utente incolla quello giusto nel file che si riapre |
| `nessun messaggio arrivato` | l'utente non ha ancora premuto Avvia nel suo bot: quando l'ha fatto, rilancia `node configura.mjs` |
| `Telegram: Conflict` | `telegram.mjs` acceso due volte con lo stesso token: lasciarne acceso uno solo |
