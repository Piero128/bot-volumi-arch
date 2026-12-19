# Bot volumi su Arch Prime

Fa volume su Arch Prime con una coppia di posizioni opposte dello stesso valore: **long ETH + short BTC, 500 $ per lato**.
Un giro apre le due gambe con ordini limit al prezzo del market maker, le tiene aperte 20-45 minuti e le chiude:
**2.000 $ di volume a giro**, circa **50.000 $ al giorno**. Con dashboard sul tuo computer e bot Telegram personale solo per Arch
(avvisi, menu con conto, punti della Season 1, Hopium). Come funziona, quanto costa e quali rischi ha: **`Funzionamento del bot.pdf`**.

## Come si installa: lo fa il tuo Claude
Apri Claude Code (o un agente simile) sul computer che resterà acceso e scrivigli:

> Installa e avvia per me il bot di questo repository: https://github.com/Piero128/bot-volumi-arch.
> Clonalo, poi segui AGENTS.md passo per passo.

Fa tutto lui. A te chiede solo quattro cose che non può fare al posto tuo:
1. entrare su **app.arch.network** con il tuo wallet e mettere almeno **600 $ in aUSD sul conto Perps**;
2. scaricare la **API key** (pulsanti *Generate API key* e *Download key*: lui ti dice dove);
3. se vuoi Telegram: creare il tuo bot con **@BotFather** e incollare il token nel file che ti apre (`Guida bot Telegram.pdf`);
4. dire **sì** prima di partire con i soldi veri.

API key e token **non incollarli mai nella chat**: lui li legge dai file.

## Dopo
- Il bot gira in una finestra del terminale: lasciala aperta e il computer acceso, senza sospensione.
- Dashboard: **http://localhost:8091**. Su Telegram: `/arch` per il menu, `/stato`, `/punti`, `/hopium`.
- **Per fermarlo**: Ctrl+C **una volta** nella finestra del bot e aspetta "bot fermo".
- **Aggiornamenti**: quando esce una versione nuova arriva l'avviso "C'è una versione nuova del bot". Di' al tuo Claude «aggiorna il bot».
- **Ogni 30 giorni** la API key scade (arriva l'avviso prima): di' al tuo Claude «rinnova la API key».
- Dopo un riavvio del computer: di' al tuo Claude «riavvia il bot».

## A mano (per chi preferisce)
```
git clone https://github.com/Piero128/bot-volumi-arch.git
cd bot-volumi-arch
npm ci
node test-firma.mjs            # deve dire "firma OK"
```
API key in `chiavi/arch-prime-api-key-mainnet.json`, poi `config.json` con `{ "simulazione": false }` e `node avvia.mjs`
(bot + dashboard + Telegram). Senza `config.json` il bot gira in simulazione: prezzi veri, ordini finti.
Telegram: `chiavi/telegram.json` con `{"token": "..."}`, poi `node telegram.mjs collega` e scrivi al tuo bot (dettagli in `TELEGRAM.md`).

| comando | cosa fa |
|---|---|
| `node avvia.mjs` | avvia bot, dashboard e Telegram insieme. **Ctrl+C una volta**: chiude il giro in corso e si ferma senza posizioni |
| `node bot.mjs stato` | posizioni, conto e volume di oggi |
| `node bot.mjs resoconto` | costi veri giorno per giorno |
| `node bot.mjs chiudi` | annulla gli ordini del bot e chiude le due gambe |
| `node telegram.mjs prova` | stampa le schede del Telegram senza mandarle |
| `./aggiorna.sh` / `aggiorna.bat` | scarica l'ultima versione (a bot fermo) |

## Le impostazioni
- `config.predefinita.json`: le regole di serie. Non modificarlo: arriva con gli aggiornamenti.
- `config.json`: le **tue** modifiche, solo i campi che cambiano (es. `{ "simulazione": false, "gambe": { "ETH-PERP": 250, "BTC-PERP": -250 } }`).
- Creati dal bot: `stato.json` (**non cancellarlo**), `registro.log` (orari UTC), `fills.csv` (tutte le esecuzioni).

Usalo con il tuo conto, il tuo wallet e i tuoi soldi. Nessuna garanzia: è un exchange nuovo e il bot può perdere.
