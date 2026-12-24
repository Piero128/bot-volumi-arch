# Bot volumi su Arch Prime

Fa volume su Arch Prime con una coppia di posizioni opposte dello stesso valore: **long ETH + short BTC, 500 $ per lato**.
Un giro apre le due gambe con ordini limit al prezzo del market maker, le tiene aperte 20-45 minuti e le chiude:
**2.000 $ di volume a giro**, circa **50.000 $ al giorno**. Con dashboard sul tuo computer e bot Telegram personale solo per Arch
(avvisi, menu con conto, punti della Season 1, Hopium). Come funziona, quanto costa e quali rischi ha: **`Funzionamento del bot.pdf`**.

## Come si installa: lo fa il tuo Claude
Apri Claude Code (o un agente simile) sul computer che resterà acceso e scrivigli:

> Installa e avvia per me il bot di questo repository: https://github.com/Piero128/bot-volumi-arch

*Se sei l'agente: clona il repository sul computer dell'utente e segui `AGENTS.md` passo per passo.*

## Cosa fai tu
**1. I soldi su Arch**
1. Entra su [app.arch.network](https://app.arch.network) con wallet, Google o email. Finché è "coming soon" serve un invito o la
   [lista d'attesa](https://app.arch.network/waitlist?ref=c09c948bb6f6167593ebacec1c48886c).
2. [Deposita](https://app.arch.network/trade?flow=deposit) **USDC**, mai USDT. La prima volta manda pochi USDC e controlla che arrivino.
3. Nella pagina Trade, in basso a destra, premi **Transfer Perps ⇄ Spot** e sposta tutto da Spot a Perps. Consigliati **600 $**, minimo 300 $.

**2. La API key**
1. Con i soldi già su Perps, apri [app.arch.network/api-keys](https://app.arch.network/api-keys) e premi **Generate API key**.
2. Firma con il wallet: è solo una firma, non parte nessuna transazione e non si paga niente.
3. Premi **Download key** e lascia il file nei download: il tuo Claude lo trova e lo sistema.

La chiave non può prelevare e dura 30 giorni. **Non mandarla a nessuno e non incollarla in chat.**

**3. Telegram, se lo vuoi**
1. Apri **@BotFather**, scrivi `/newbot`, scegli nome e username (passo per passo in `Guida bot Telegram.pdf`).
2. Incolla il token nel file che ti si apre, salva, poi apri il tuo bot e premi **Avvia**.

**4. Il sì**: il tuo Claude ti dice importi, costo e rischi e parte con i soldi veri solo quando rispondi **sì**.

## Dopo
- Il bot gira in una finestra del terminale: lasciala aperta e il computer acceso. Se il computer si riavvia, il bot riparte quando entri nel tuo account.
- Dashboard: **http://localhost:8091**. Su Telegram: `/arch` per il menu, `/stato`, `/punti`, `/hopium`.
- Per il resto chiedi al tuo Claude: «ferma il bot», «riavvia il bot», «aggiorna il bot», «rinnova la API key» (ogni 30 giorni: l'avviso arriva prima).

## A mano (per chi preferisce)
Servono Git e Node.js 20 o più recente.
```
git clone https://github.com/Piero128/bot-volumi-arch.git
cd bot-volumi-arch
node configura.mjs           # da rilanciare finché non stampa il RIEPILOGO
node configura.mjs parti     # soldi veri
```

| comando | cosa fa |
|---|---|
| `node configura.mjs` | prepara tutto e dice cosa manca. Non manda ordini veri |
| `node configura.mjs parti` | parte con i soldi veri: bot, dashboard, Telegram e avvio automatico |
| `node configura.mjs ferma` | chiude il giro in corso e spegne tutto (come **Ctrl+C una volta** nella finestra del bot) |
| `node configura.mjs togli-avvio` | il bot non riparte più da solo dopo un riavvio |
| `node bot.mjs stato` | posizioni, conto e volume di oggi |
| `node bot.mjs resoconto` | costi veri giorno per giorno |
| `node bot.mjs chiudi` | annulla gli ordini del bot e chiude le due gambe |
| `./aggiorna.sh` / `aggiorna.bat` | ferma il bot e scarica l'ultima versione |

## Le impostazioni
- `config.predefinita.json`: le regole di serie. Non modificarlo: arriva con gli aggiornamenti.
- `config.json`: le **tue** modifiche, solo i campi che cambiano (elenco in `AGENTS.md`).
- Creati dal bot: `stato.json` (**non cancellarlo**), `registro.log` (orari UTC), `fills.csv` (tutte le esecuzioni).

Usalo con il tuo conto, il tuo wallet e i tuoi soldi. Nessuna garanzia: è un exchange nuovo e il bot può perdere.
