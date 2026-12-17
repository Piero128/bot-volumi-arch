# Istruzioni per l'agente: avvisi Telegram del bot volumi

L'utente vuole ricevere su Telegram gli avvisi del bot di questa cartella. Ha già creato il suo bot con @BotFather
(guida `Guida bot Telegram.pdf`) e ha **token** e **chat id**. Il tuo compito è scrivere `telegram.mjs`, un programma
a parte che gira accanto a `bot.mjs`. Valgono tutte le regole di `AGENTS.md`.
Se `telegram.mjs` esiste già (versione di prima di questo file), **aggiornalo** con quello che manca: soprattutto `/punti`,
i punti nel riassunto della sera e "da che ora parte oggi".

## Regole
1. **Non modificare `bot.mjs`.** `telegram.mjs` legge soltanto: `registro.log` e i comandi in sola lettura
   `node bot.mjs stato` e `node bot.mjs resoconto`. Non manda ordini, non chiude posizioni, non tocca `stato.json`.
2. **Da Telegram non si comanda niente.** I soli comandi accettati sono `/stato` e `/punti`, e solo se arrivano dal chat id dell'utente:
   i messaggi da altri chat id si ignorano.
3. Token e chat id vanno in `chiavi/telegram.json` (`{"token": "...", "chat_id": 123456789}`). Non stamparli, non scriverli
   nel registro, non copiarli altrove. Il token permette a chiunque di comandare il bot Telegram.
4. Niente librerie nuove: basta `fetch` di Node 20. Prima di scrivere il codice leggi la documentazione ufficiale
   della Bot API (https://core.telegram.org/bots/api), in particolare `sendMessage` e `getUpdates` con `offset` e `timeout`.
5. **Pochi messaggi.** Nessun messaggio a ogni giro: solo gli avvisi qui sotto, le risposte a `/stato` e `/punti` e il riassunto della sera.

## Cosa deve fare
Le impostazioni si leggono come fa `bot.mjs`: prima `config.predefinita.json`, poi sopra i campi di `config.json` (se esiste).
Legge le righe nuove di `registro.log` (`registro-sim.log` se nelle impostazioni c'è `"simulazione": true`) ogni 30 secondi (parte dalla fine del file, non rimanda le righe vecchie).
Manda un avviso solo quando una riga contiene una di queste frasi, scritte così da `bot.mjs`:

| frase nel registro | avviso |
|---|---|
| `C'È UNA VERSIONE NUOVA DEL BOT` | c'è un aggiornamento: fermare il bot e lanciare aggiorna |
| `lo STOP è scattato` | stop di protezione eseguito |
| `stop o take profit eseguito` | una gamba chiusa da stop o take profit, il bot chiude la coppia |
| `NON piazzato` oppure `manca uno stop` | stop mancante sull'exchange |
| `ERRORE:` oppure `STOP:` | il bot si è fermato per un errore: mandare la riga intera |
| `TETTO DI PERDITA` | il bot si è fermato per il tetto di perdita |
| `API key` con `RINNOVALA`, oppure `scade entro un giorno` | chiave da rinnovare |
| `bot fermo` | il bot si è fermato |

Inoltre:
- **Bot fermo senza dirlo**: se `registro.log` non cambia da 60 minuti, un avviso solo (non ripeterlo finché il registro non riparte).
  Il bot scrive almeno ogni 10 minuti in pausa e nelle ore ferme, e una coppia resta aperta al massimo 45 minuti.
- **`/stato`**: risponde con l'uscita di `node bot.mjs stato` (posizioni, conto, volume di oggi).
- **`/punti`**: la scheda dei punti descritta sotto.
- **Riassunto alle 21:05** (ora del computer): volume di oggi e risultato, presi da `node bot.mjs stato` e dalla **sola riga di oggi**
  di `node bot.mjs resoconto` (stampa un'intestazione e poi una riga per giorno UTC, che inizia con la data `AAAA-MM-GG`), più le righe dei punti (sotto).

## Da che ora parte "oggi"
Il bot e Arch contano il giorno in **UTC**: in Italia "oggi" parte alle **01:00** (alle 02:00 con l'ora legale), non a mezzanotte.
Ogni volta che il Telegram scrive un volume o un risultato "di oggi" deve dire da che ora parte, per esempio
"Volume di oggi (dalle 01:00): 21.997 / 50.000 $". L'ora va calcolata, non scritta fissa: inizio del giorno UTC
(`Math.floor(Date.now() / 864e5) * 864e5`) mostrato in ora italiana (`timeZone: "Europe/Rome"`).
Gli orari in `registro.log` sono UTC.

## Punti Arch (`/punti` e riassunto della sera)
Fonti, solo GET senza firma; `<account>` è il campo `account` del file della API key indicato nelle impostazioni, campo `chiave` (di serie
`chiavi/arch-prime-api-key-mainnet.json`; non leggere né stampare la `secretKey`):
- Punti: `https://app.arch.network/api/rewards/v1/rewards/<account>`. **Non documentata** (è la richiesta della pagina Rewards del sito):
  campi `balance.points` (accreditati), `live.pending` (in pending), `rank` (posizione), `live.scored_at`, `entries[0].credited_at`.
  I numeri arrivano come testo: convertirli con `Number()`. Se la richiesta fallisce scrivere "Punti non disponibili", senza fermarsi.
- Volume e spesa: `https://perps.arch.network/v2/account/stats?account=<account>`, elenco `days`; ogni giorno ha `start_ms`,
  `volume`, `fees`, `closed_pnl`, `funding`, `fills`. Gli importi sono in milionesimi di dollaro (dividere per 1.000.000).
  Spesa di un giorno = `fees - closed_pnl - funding` (`closed_pnl` è prima delle commissioni). "Oggi" è il giorno con
  `start_ms` uguale all'inizio del giorno UTC.

Cosa mostrare, in quest'ordine, con le cifre in grande dove il formato lo permette (sul telefono le righe piccole non si leggono):
1. **Punti totali** (accreditati + pending) e **posizione in classifica**.
2. **Accreditati** (con l'ora dell'ultimo accredito) e **in pending** (con l'ora dell'ultimo aggiornamento).
3. **Volume totale da inizio** (somma di tutti i `days`) e accanto **volume di oggi (dalle 01:00)**. Il totale serve sempre:
   il volume del solo giorno non basta.
4. **Costo ogni 1.000 punti** = 1.000 × spesa totale ÷ punti totali, e **punti per 1 $ di volume** = punti totali ÷ volume totale,
   con la riga "X $ spesi su Y $ di volume". Tutto da inizio, mai "di oggi": il giorno dei punti di Arch va dalle 08:00
   alle 08:00 UTC e non coincide col giorno del volume.

Esempio di riassunto della sera:
```
⭐ Punti: 86.479 (105º in classifica)
13.425 accreditati · 73.054 in pending
Volume totale 55.023 $ · oggi (dalle 01:00) 21.997 $
0,20 $ ogni 1.000 punti · 1,57 punti per 1 $ (17,73 $ spesi su 55.023 $)
```
Perché meno di 2 punti per 1 $: i punti sono esattamente commissioni pagate × 10.000, e quasi tutti i fill "cross"
(ordine incrociato da un altro trader) non pagano commissione, quindi non danno punti (al 14/12: 33 cross su 42 a zero,
i 9 rimasti hanno pagato lo 0,02% e dato punti come gli altri).

## Prova
Si fa per ultima, con il bot già acceso sul vero (`"simulazione": false`): non fermarlo.
1. Lancia `node telegram.mjs`: deve arrivare un messaggio di avvio.
2. Scrivi `/stato` e `/punti` al bot Telegram dal telefono e controlla le risposte (conto, posizioni, punti veri).
3. Con `telegram.mjs` acceso, aggiungi in fondo a `registro.log` la riga `ERRORE: prova di Telegram, ignorare`
   (senza cancellare né cambiare le altre righe) e controlla che l'avviso arrivi entro 30 secondi.
   È innocuo: `bot.mjs` nel registro scrive soltanto e non lo rilegge, la dashboard mostra la riga e basta.
4. Poi l'utente lo lascia girare in un secondo terminale accanto a `node bot.mjs`.
