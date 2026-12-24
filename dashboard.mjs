// Dashboard del bot: http://localhost:8091, visibile solo da questo computer. Solo lettura: non manda ordini.
// Dal conto usa solo il numero del conto e la chiave pubblica (le letture di Arch non hanno bisogno di firma); la chiave segreta non viene mai letta.
// Uso: node dashboard.mjs        (PORTA=8092 node dashboard.mjs per un'altra porta)
import { createServer } from "node:http";
import { readFileSync, existsSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

// config.predefinita.json arriva con gli aggiornamenti; config.json (personale, mai sovrascritto) contiene solo i campi cambiati
const leggiJson = (f) => existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {};
const cfg = { ...leggiJson("config.predefinita.json"), ...leggiJson(process.env.CONFIG ?? "config.json") };
const PORTA = Number(process.env.PORTA ?? 8091), SIM = cfg.simulazione;
const chiave = !SIM && existsSync(cfg.chiave) ? JSON.parse(readFileSync(cfg.chiave, "utf8")) : null;

async function get(percorso) {
  const r = await fetch(cfg.rete + percorso, { signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`Arch risponde ${r.status} su ${percorso.split("?")[0]}`);
  return r.json();
}

function coda(file, n) {
  return existsSync(file) ? readFileSync(file, "utf8").trimEnd().split("\n").slice(-n) : [];
}

// shortcut: richiesta non documentata del sito (pagina Rewards di app.arch.network); se Arch la cambia la scheda Punti dice "non disponibili"
async function punti(a) {
  try {
    const r = await fetch(`https://app.arch.network/api/rewards/v1/rewards/${a}`, { signal: AbortSignal.timeout(15_000) });
    if (!r.ok) return null;
    const p = await r.json(), sett = p.entries?.find((e) => e.season_id === 1);   // accredito settimanale della Season 1 più recente (il primo dopo il 26/12)
    return { dati: Number(p.balance.points), pending: Number(p.live?.pending ?? 0), rank: p.rank ?? null,
      s0: Number(p.season_zero?.points ?? 0), s1: Number(p.season?.points ?? 0), ultima: sett ? { punti: Number(sett.points), il: sett.credited_at } : null,
      scored: p.live?.scored_at ?? null, accredito: p.entries?.[0]?.credited_at ?? null };
  } catch { return null; }
}

// leggero = senza punti (per gli avvisi di telegram.mjs, che leggono spesso)
export async function dati(leggero = false) {
  const out = {
    ora: Date.now(), simulazione: SIM,
    config: { gambe: cfg.gambe, obiettivo: cfg.volume_giornaliero_usd, ore_ferme: cfg.ore_ferme ?? [0, 0], sl_tp_usd: cfg.sl_tp_usd,
      tetto_perdita_usd: cfg.tetto_perdita_usd, tenuta_min: cfg.tenuta_min, pausa_min: cfg.pausa_min, leva: cfg.leva },
    registro: coda(SIM ? "registro-sim.log" : "registro.log", 80),
  };
  if (SIM) return out;
  if (!chiave) throw new Error(`manca il file della API key (${cfg.chiave})`);
  const a = chiave.account;
  const [conto, mercati, fills, stats, chiavi] = await Promise.all([
    get(`/v2/account?account=${a}`), get("/v2/markets"), get(`/v2/fills?account=${a}`),
    get(`/v2/account/stats?account=${a}`), get(`/v2/api-keys?account=${a}`).catch(() => null)]);
  const k = chiavi?.keys?.find((x) => x.public_key === chiave.publicKey);
  Object.assign(out, {
    conto, stats, fills: fills.sort((x, y) => x.id - y.id).slice(-200),
    mercati: Object.fromEntries(mercati.map((m) => [m.market, { symbol: m.symbol, lots_per_unit: m.lots_per_unit, mark_price: m.mark_price, bid: m.bid, ask: m.ask }])),
    chiave_scade_ms: k ? Number(k.valid_until_ms) : null, chiave_scaduta: k ? k.expired : null,
  });
  if (!leggero) out.punti = await punti(a);
  return out;
}

// il server parte solo con node dashboard.mjs, non quando telegram.mjs importa dati()
// (realpath: la cartella può essere raggiunta da un collegamento, come /tmp sul Mac)
if (fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) createServer(async (q, r) => {
  try {
    if (q.url === "/dati") {
      const d = await dati();
      r.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      return r.end(JSON.stringify(d));
    }
    if (q.url === "/" || q.url === "/index.html") {
      r.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return r.end(readFileSync(new URL("./dashboard.html", import.meta.url)));
    }
    r.writeHead(404).end();
  } catch (e) {
    r.writeHead(502, { "content-type": "application/json" });
    r.end(JSON.stringify({ errore: e.message }));
  }
}).listen(PORTA, "127.0.0.1", () => console.log(`dashboard su http://localhost:${PORTA}  (Ctrl+C per chiuderla; il bot continua a girare)`));
