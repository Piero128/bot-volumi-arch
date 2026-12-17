# Bot volumi su Arch Prime

Fa volume su Arch Prime con una coppia di posizioni opposte dello stesso valore: **long ETH + short BTC, 500 $ per lato**.
Un giro apre le due gambe con ordini limit al prezzo del market maker (si eseguono subito), le tiene aperte 20-45 minuti e le chiude:
**2.000 $ di volume a giro**, circa 25 giri per arrivare a **50.000 $ al giorno**.
Come funziona, quanto costa e quali rischi ha: **`Funzionamento del bot.pdf`**.

## Scaricarlo (la prima volta)
Servono **Git** (git-scm.com) e **Node.js 20 o più recente** (nodejs.org). Poi, in un terminale:

```
git clone https://github.com/Piero128/bot-volumi-arch.git
cd bot-volumi-arch
npm ci
```

Non scaricarlo come ZIP dal pulsante verde: senza `git clone` non potrai aggiornarlo.

## Configurarlo (consigliato: con un agente)
Apri la cartella `bot-volumi-arch` con un agente (Claude Code, Codex...): deve essere la cartella di lavoro, così legge da solo
`AGENTS.md` e `TELEGRAM.md`. Poi scrivi:

> Configurami tutto seguendo AGENTS.md nell'ordine dei passi. Un passo alla volta, aspetta il mio ok prima del successivo.

Ti guiderà in quest'ordine: programmi, conto e fondi, API key di Arch, impostazioni, prova in simulazione, bot dal vero, controllo.
**Telegram è l'ultima cosa**, quando il bot gira già sul vero.
Token Telegram e API key **non incollarli mai nella chat**: li metti tu nella cartella `chiavi/` quando te lo dice.

## Aggiornarlo
Quando esce una versione nuova il bot lo scrive nel registro (e nella dashboard):
`C'È UNA VERSIONE NUOVA DEL BOT`. Allora:
1. ferma il bot con **Ctrl+C una volta** e aspetta "bot fermo";
2. lancia **`./aggiorna.sh`** (Linux e Mac) oppure fai doppio clic su **`aggiorna.bat`** (Windows);
3. riavvia il bot: `node bot.mjs`.

L'aggiornamento non tocca i tuoi file: `config.json`, `chiavi/`, `stato.json`, `fills.csv`, `registro.log`.

## Le impostazioni
- `config.predefinita.json`: le regole di serie. **Non modificarlo**: arriva con gli aggiornamenti.
- `config.json`: le **tue** modifiche, solo i campi che vuoi cambiare. Esempio per andare dal vero:
  ```json
  { "simulazione": false }
  ```
  Esempio con lati più piccoli: `{ "simulazione": false, "gambe": { "ETH-PERP": 250, "BTC-PERP": -250 } }`.
  Se `config.json` non c'è, il bot usa le regole di serie (in simulazione).

## A mano, in breve
1. `node test-firma.mjs` deve dire `firma OK`.
2. Su **app.arch.network/api-keys**: *Generate API key*, poi *Download key*. Metti il file in `chiavi/` con il nome
   `arch-prime-api-key-mainnet.json`. Dura 30 giorni e non può prelevare. **Non darlo a nessuno.**
3. Almeno 600 $ in aUSD sul conto Perps (oppure lati più piccoli in `config.json`).
4. Prova: senza `config.json` il bot è in simulazione. Lancia `node bot.mjs` e guarda un giro intero (ordini finti, prezzi veri).
5. Dal vero: crea `config.json` con `{ "simulazione": false }` e lancia `node bot.mjs`. Lascia il terminale aperto e il computer acceso, senza sospensione.
6. Per ultimo, Telegram: crea il bot con `Guida bot Telegram.pdf`, metti token e chat id in `chiavi/telegram.json`,
   fai scrivere `telegram.mjs` a un agente seguendo `TELEGRAM.md` e lancialo in un secondo terminale con `node telegram.mjs`.

## Comandi
| comando | cosa fa |
|---|---|
| `node bot.mjs` | avvia il bot. **Ctrl+C una volta**: chiude il giro in corso e si ferma senza posizioni |
| `node dashboard.mjs` | dashboard su **http://localhost:8091** (solo lettura, si aggiorna da sola) |
| `node bot.mjs stato` | posizioni, conto e volume di oggi |
| `node bot.mjs resoconto` | costi veri giorno per giorno |
| `node bot.mjs chiudi` | annulla gli ordini del bot e chiude le due gambe |
| `./aggiorna.sh` / `aggiorna.bat` | scarica l'ultima versione (a bot fermo) |
| `node telegram.mjs` | avvisi su Telegram (solo se te lo sei fatto scrivere, vedi `TELEGRAM.md`) |

## File
- `bot.mjs` il bot · `config.predefinita.json` regole di serie · `config.json` le tue modifiche · `perps-sign.mjs` firma ufficiale di Arch (non modificare) · `dashboard.mjs` + `dashboard.html` la dashboard
- Creati dal bot: `stato.json` (**non cancellarlo**), `registro.log` (orari UTC), `fills.csv` (tutte le esecuzioni)

Usalo con il tuo conto, il tuo wallet e i tuoi soldi. Nessuna garanzia: è un exchange nuovo e il bot può perdere.
