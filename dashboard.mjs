// Dashboard del bot: http://localhost:8091, visibile solo da questo computer. Solo lettura: non manda ordini.
// Dal conto usa solo il numero del conto e la chiave pubblica (le letture di Arch non hanno bisogno di firma); la chiave segreta non viene mai letta.
// Uso: node dashboard.mjs        (PORTA=8092 node dashboard.mjs per un'altra porta)
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { pathToFileURL } from "node:url";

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
    const p = await r.json();
    return { dati: Number(p.balance.points), pending: Number(p.live?.pending ?? 0), rank: p.rank ?? null,
      scored: p.live?.scored_at ?? null, accredito: p.entries?.[0]?.credited_at ?? null };
  } catch { return null; }
}

// Classifica: top 50 e loro velocita' (punti al giorno). Arch accredita una volta al giorno (10:00 UTC), quindi basta rileggerla ogni 30 minuti.
// shortcut: stesse richieste non documentate del sito (leaderboard e days); se Arch le cambia la sezione dice "non disponibile"
const RW = "https://app.arch.network/api/rewards/v1/rewards";
let cacheClassifica = { t: 0, v: null };
const rw = async (u) => { const r = await fetch(RW + u, { signal: AbortSignal.timeout(15_000) }); if (!r.ok) throw new Error(r.status); return r.json(); };
const somma = (d) => d.missions.reduce((t, m) => t + Number(m.points), 0);
async function classifica(a) {
  if (Date.now() - cacheClassifica.t < 30 * 6e4) return cacheClassifica.v;
  try {
    const lb = await rw("/leaderboard?limit=50&offset=0");
    const da = new Date(Date.now() - 16 * 864e5).toISOString().slice(0, 10);
    const lista = lb.wallets.some((w) => w.pubkey === a) ? lb.wallets : [...lb.wallets, { pubkey: a, points: null, rank: null }];
    const gg = [];
    for (let i = 0; i < lista.length; i += 10) gg.push(...await Promise.all(lista.slice(i, i + 10).map((w) => rw(`/${w.pubkey}/days?from=${da}`))));
    // ultimo giorno accreditato = il piu' recente fra tutti; i giorni a zero punti mancano dalla lista, quindi si conta per data
    const ultimo = gg.flatMap((g) => g.days.map((d) => d.date)).sort().at(-1);
    const fra = (d, n) => (Date.parse(ultimo) - Date.parse(d.date)) / 864e5 < n;
    const righe = lista.map((w, i) => {
      const dd = gg[i].days, s7 = dd.filter((d) => fra(d, 7)).reduce((t, d) => t + somma(d), 0);
      const p7 = dd.filter((d) => fra(d, 14) && !fra(d, 7)).reduce((t, d) => t + somma(d), 0);
      // chi ha iniziato da meno di 14 giorni: media solo sui giorni da quando ha iniziato, se no un nuovo arrivato sembra lento
      const da_primo = dd.length ? (Date.parse(ultimo) - Date.parse(dd[0].date)) / 864e5 + 1 : 14, n7 = Math.min(7, da_primo), nPrima = Math.max(0, Math.min(7, da_primo - 7));
      return { noi: w.pubkey === a, pubkey: w.pubkey, rank: w.rank, punti: w.points === null ? null : Number(w.points), v7: s7 / n7, vPrima: nPrima ? p7 / nPrima : 0, ieri: dd.find((d) => d.date === ultimo) ? somma(dd.find((d) => d.date === ultimo)) : 0 };
    });
    cacheClassifica = { t: Date.now(), v: { ultimo, totale_portafogli: lb.total, totale_punti: Number(lb.total_points), righe } };
  } catch { cacheClassifica = { t: Date.now() - 25 * 6e4, v: null }; }   // riprova fra 5 minuti
  return cacheClassifica.v;
}

// Attivita' di tutti i portafogli di Arch per giorno di punti (08:00-08:00 UTC, accreditati verso le 10:00 UTC): ultimi 14 giorni accreditati
// (la pagina mostra gli ultimi 7; i 7 prima servono per la crescita della rete nella sezione Valore).
// Servono i giorni di ogni portafoglio (~650 richieste, ~20 s): si rifa' in sottofondo ogni 3 ore e la pagina usa l'ultimo pronto.
// perps = punti perps / 2 (2 punti per 1 $ di commissioni pagate), quindi conta solo il volume che ha pagato commissioni.
let cacheAttivita = { t: 0, v: null, corre: false };
const misura = (d, m) => d.missions.filter((x) => x.mission_id === "points").flatMap((x) => x.measures ?? []).filter((x) => x.measure === m).reduce((t, x) => t + Number(x.points), 0);
const propri = (d) => d.missions.filter((x) => x.mission_id === "points").reduce((t, x) => t + Number(x.points), 0);
async function rifaiAttivita() {
  cacheAttivita.corre = true;
  try {
    const w = [];
    for (;;) { const lb = await rw(`/leaderboard?limit=100&offset=${w.length}`); w.push(...lb.wallets); if (w.length >= lb.total || !lb.wallets.length) break; }
    const gg = [];
    for (let i = 0; i < w.length; i += 10) gg.push(...await Promise.all(w.slice(i, i + 10).map((x) => rw(`/${x.pubkey}/days?from=2026-10-01`).then((r) => r.days))));
    const date = [...new Set(gg.flat().map((d) => d.date))].sort().slice(-14), primo = gg.map((g) => g[0]?.date);
    const giorni = date.map((G) => {
      const ds = gg.flat().filter((d) => d.date === G);
      return { date: G, attivi: ds.filter((d) => propri(d) > 0).length, perps: ds.filter((d) => misura(d, "perps") > 0).length,
        nuovi: primo.filter((x) => x === G).length, volume: ds.reduce((t, d) => t + misura(d, "perps"), 0) / 2, punti: ds.reduce((t, d) => t + propri(d), 0),
        tutti: ds.reduce((t, d) => t + d.missions.reduce((u, m) => u + Number(m.points), 0), 0) };   // tutti = anche i referral, per la crescita della rete
    });
    cacheAttivita = { t: Date.now(), v: { portafogli: w.length, giorni }, corre: false };
  } catch { cacheAttivita = { ...cacheAttivita, t: Date.now() - 170 * 6e4, corre: false }; }   // riprova fra 10 minuti
}
function attivita() {
  if (!cacheAttivita.corre && Date.now() - cacheAttivita.t > 3 * 36e5) rifaiAttivita();
  return cacheAttivita.v;
}

// leggero = senza punti, classifica e attività (per gli avvisi di telegram.mjs, che leggono spesso)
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
  if (!leggero) Object.assign(out, { punti: await punti(a), classifica: await classifica(a), attivita: attivita() });
  return out;
}

// il server parte solo con node dashboard.mjs, non quando telegram.mjs importa dati()
if (import.meta.url === pathToFileURL(process.argv[1]).href) createServer(async (q, r) => {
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
