// Bot volumi su Arch Prime, un solo account: coppia di perp opposti (es. long ETH + short BTC) dello stesso valore.
// Un giro: apre le due gambe, tiene la coppia aperta, poi le chiude. Solo ordini limit al prezzo del maker (eseguiti subito).
// Mentre una gamba è aperta da sola, sull'exchange resta uno stop-limit che esegue l'altra se il prezzo scappa.
// Uso: node bot.mjs [avvia | stato | chiudi | resoconto]     (CONFIG=altro.json per un'altra configurazione)
import { readFileSync, writeFileSync, existsSync, appendFileSync, renameSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { encode, sign } from "./perps-sign.mjs";

// config.predefinita.json arriva con gli aggiornamenti; config.json (personale, mai sovrascritto) contiene solo i campi cambiati
const leggiJson = (f) => existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {};
const cfg = { ...leggiJson("config.predefinita.json"), ...leggiJson(process.env.CONFIG ?? "config.json") };
const SIM = cfg.simulazione, BASE = cfg.rete;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tra = ([a, b]) => a + Math.random() * (b - a);
const oggi = () => new Date().toISOString().slice(0, 10);
const mid = (m) => (m.bid + m.ask) / 2;
let EXCHANGE, acc, fermati = false;

function log(...a) {
  const s = `${new Date().toISOString().slice(0, 19).replace("T", " ")} ${a.join(" ")}`;
  console.log(s);
  appendFileSync(SIM ? "registro-sim.log" : "registro.log", s + "\n");
}

// "node configura.mjs ferma" arriva da avvia.mjs come messaggio: come Ctrl+C, funziona anche su Windows
process.on("message", (m) => { if (m === "ferma" && !fermati) { fermati = true; log("fermo richiesto: chiudo il giro in corso e mi fermo"); } });
process.channel?.unref();

// --- stato su disco: ultimo nonce (non deve mai ripetersi), ultimo fill registrato, ordini del bot e suo risultato del giorno
const STATO = SIM ? "stato-sim.json" : "stato.json";
const stato = existsSync(STATO) ? JSON.parse(readFileSync(STATO, "utf8")) : {};
// prima su un file a parte, poi rinominato: se il computer si spegne a metà scrittura resta il file di prima, intero
const salva = () => { writeFileSync(STATO + ".tmp", JSON.stringify(stato, null, 1)); renameSync(STATO + ".tmp", STATO); };
function nuovoNonce() {
  const n = Math.max(Date.now() * 1000, ((stato.nonce ??= {})[acc.publicKey] ?? 0) + 1);
  stato.nonce[acc.publicKey] = n;
  salva();
  return n;
}

// Se la rete cade si rimanda la STESSA richiesta: un ordine già preso viene rifiutato nonce_used, mai eseguito due volte.
async function api(path, body) {
  for (let n = 0; ; n++) {
    let r, t;
    try {
      r = await fetch(BASE + path, {
        ...(body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(15_000),
      });
      t = await r.text();
    } catch (e) {
      if (n >= 120) throw new Error(`${path}: rete assente da 10 minuti (${e.message})`);
      if (n % 12 === 0) log(`   rete: ${e.message}, riprovo`);
      await sleep(5000);
      continue;
    }
    // 503: exchange in riavvio o pieno, niente è stato preso. 500/502/504: forse sì, ma il nonce uguale impedisce un doppio ordine
    if ([500, 502, 503, 504].includes(r.status) && n < 120) { if (n % 12 === 0) log(`   exchange: http ${r.status}, riprovo`); await sleep(5000); continue; }
    let j;
    try { j = JSON.parse(t); } catch { j = { error: `http_${r.status}`, message: t.slice(0, 200) }; }
    if (!r.ok) { const e = new Error(`${path}: ${r.status} ${j.error} ${j.message}`); e.code = j.error; e.ritentato = n > 0; throw e; }
    return j;
  }
}

async function mercato(sym) {
  // shortcut: scarica tutti i mercati a ogni lettura; se Arch risponde "busy" passare a /v2/maker-quotes/{market}
  const m = (await api("/v2/markets")).find((x) => x.symbol === sym);
  if (!m) throw new Error(`mercato ${sym} non trovato`);
  return m;
}

// --- registro delle esecuzioni: prezzo, tipo (maker = contro il maker di Arch, cross = contro un altro trader), commissione vera
const FILLS = SIM ? "fills-sim.csv" : "fills.csv";
function scriviFill(f) {
  if (!existsSync(FILLS)) appendFileSync(FILLS, "data,mercato,lotti,prezzo,usd,tipo,commissione_usd\n");
  appendFileSync(FILLS, [new Date(f.time_ms).toISOString(), f.market, f.lots, f.price,
    ((Math.abs(f.lots) * f.price) / 1e6).toFixed(2), f.kind, ((f.outcome?.fee ?? 0) / 1e6).toFixed(4)].join(",") + "\n");
}

// --- borsa vera: ordini firmati con la API key (che non può prelevare)
function borsaVera() {
  const firma = (msg, enc) => sign(EXCHANGE, acc.secretKey, msg, enc);
  return {
    conto: () => api(`/v2/account?account=${acc.account}`),
    async ordine(o) {
      let r;
      try { r = await api("/v2/orders", firma(o, encode.order(o))); }
      catch (e) {
        if (!(e.code === "nonce_used" && e.ritentato)) throw e;
        // la prima spedizione era arrivata: il numero dell'ordine si ritrova dal nonce
        // shortcut: se quell'ordine si era eseguito subito Arch non dà le sue esecuzioni, che restano fuori dal tetto (caso raro: risposta persa in rete)
        const p = await api(`/v2/orders/by-nonce?account=${acc.account}&nonce=${o.nonce}&key=${acc.publicKey}`).catch(() => null);
        r = { status: "preso", order_id: p?.id ?? null };
      }
      // le esecuzioni non dicono chi ha messo l'ordine: il bot si segna i suoi (numeri degli ordini e delle esecuzioni immediate)
      const s = (stato.miei ??= { ordini: [], fill: [] });
      if (r.order_id != null) s.ordini = [...s.ordini, r.order_id].slice(-500);
      s.fill = [...s.fill, ...(r.fills ?? []).map((f) => f.id)].slice(-500);
      salva();
      return r;
    },
    async annulla(id) {
      const c = { account: acc.account, order_id: id };
      await api("/v2/orders/cancel", firma(c, encode.cancel(c))).catch((e) => { if (e.code !== "unknown_order") throw e; });
    },
    async leva(m, x) {
      const l = { account: acc.account, market: m.market, leverage_x100: Math.round(x * 100), nonce: nuovoNonce() };
      await api("/v2/leverage", firma(l, encode.leverage(l))).catch((e) => { if (!(e.code === "nonce_used" && e.ritentato)) throw e; });
    },
    async volumeOggi() { // i giorni delle statistiche di Arch sono UTC (verificato il 13/12/2026)
      const s = await api(`/v2/account/stats?account=${acc.account}`);
      return Number(s.days?.find((d) => d.start_ms === Date.parse(oggi() + "T00:00:00Z"))?.volume ?? 0) / 1e6;
    },
    fillsDi: async (id) => (await api(`/v2/fills?account=${acc.account}`)).filter((x) => x.order_id === id),
    async registraFill() {
      const f = await api(`/v2/fills?account=${acc.account}`);
      if ((stato.ultimo_fill ??= {})[acc.account] === undefined) stato.ultimo_fill[acc.account] = Math.max(0, ...f.map((x) => x.id));
      const nuovi = f.filter((x) => x.id > stato.ultimo_fill[acc.account]).sort((a, b) => a.id - b.id);
      nuovi.forEach(scriviFill);
      // risultato del solo bot per giorno UTC: pnl chiuso + funding - commissione delle sue esecuzioni (le operazioni a mano non contano)
      for (const f of nuovi) if (stato.miei?.ordini.includes(f.order_id) || stato.miei?.fill.includes(f.id)) {
        const g = new Date(f.time_ms).toISOString().slice(0, 10), o = f.outcome ?? {};
        (stato.risultato_bot ??= {})[g] = (stato.risultato_bot[g] ?? 0) + ((o.closed_pnl ?? 0) + (o.funding ?? 0) - (o.fee ?? 0)) / 1e6;
      }
      if (nuovi.length) stato.ultimo_fill[acc.account] = nuovi.at(-1).id;
      salva();
    },
    async giorniChiave() {
      const k = (await api(`/v2/api-keys?account=${acc.account}`)).keys.find((x) => x.public_key === acc.publicKey);
      return k && !k.expired ? (Number(k.valid_until_ms) - Date.now()) / 864e5 : 0;
    },
  };
}

// --- borsa simulata: prezzi veri di Arch, esecuzioni finte contro il prezzo del maker, commissione 0,02%
function borsaSimulata() {
  let cassa = 600e6, id = 1;
  const pos = {}, entrata = {}, ordini = {};
  const passa = (o, m) => (o.side === "buy" ? m.ask <= o.limit_price : m.bid >= o.limit_price);
  function esegui(o, prezzo) {
    const lots = o.side === "buy" ? o.lots : -o.lots, fee = Math.ceil((o.lots * prezzo * 200) / 1e6);
    if (!pos[o.market]) entrata[o.market] = prezzo;
    pos[o.market] = (pos[o.market] ?? 0) + lots;
    cassa -= lots * prezzo + fee;
    (stato.volume_sim ??= {})[oggi()] = (stato.volume_sim[oggi()] ?? 0) + (o.lots * prezzo) / 1e6;
    salva();
    scriviFill({ time_ms: Date.now(), market: o.market, lots, price: prezzo, kind: "maker-sim", outcome: { fee } });
    log(`   [sim] eseguito ${o.side} ${o.lots} lotti a ${prezzo}${o.kind.type === "trigger" ? " (STOP)" : ""}`);
  }
  const tutti = async () => Object.fromEntries((await api("/v2/markets")).map((m) => [m.market, m]));
  return {
    async conto() {
      const ms = await tutti();
      for (const [i, x] of Object.entries(ordini)) {
        const k = x.o.kind, m = ms[x.o.market];
        if (k.type === "trigger") {
          x.scattato ||= k.above ? m.mark_price >= k.trigger_price : m.mark_price <= k.trigger_price;
          if (x.scattato && passa(x.o, m)) { delete ordini[i]; esegui(x.o, x.o.side === "buy" ? m.ask : m.bid); }
        } else if (passa(x.o, m)) { delete ordini[i]; esegui(x.o, x.o.limit_price); }
      }
      return { equity: cassa + Object.entries(pos).reduce((t, [mk, l]) => t + l * ms[mk].mark_price, 0), funding_received: 0,
        positions: Object.entries(pos).filter(([, l]) => l).map(([mk, l]) => ({ market: +mk, size: l, entry_price: entrata[mk],
          unrealized_pnl: l * (ms[mk].mark_price - entrata[mk]) })),
        orders: Object.entries(ordini).map(([i, x]) => ({ id: +i, order: x.o, key: acc.publicKey })) };
    },
    async ordine(o) {
      const m = (await tutti())[o.market];
      if (o.kind.type === "limit" && passa(o, m)) { esegui(o, o.limit_price); return { status: "filled" }; }
      ordini[id] = { o };
      return { status: "resting", order_id: id++ };
    },
    async annulla(i) { delete ordini[i]; },
    async leva() {},
    async volumeOggi() { return stato.volume_sim?.[oggi()] ?? 0; },
    async registraFill() {},
    async fillsDi() { return []; }, // in simulazione lo stop eseguito lo scrive già esegui() con "(STOP)"
    async giorniChiave() { return 30; },
  };
}

const borsa = SIM ? borsaSimulata() : borsaVera();
const RIPROVA = ["halted", "stale_mark", "no_quote", "maker_capacity", "busy", "stopping", "price_limit", "last_look", "too_many_nonces", "reduce_only"];
const posizione = (c, m) => c.positions.find((p) => p.market === m.market)?.size ?? 0;
const miei = (c, m) => c.orders.filter((o) => o.key === acc.publicKey && o.order.market === m.market); // mai toccare ordini di altre chiavi

const GAMBE = Object.keys(cfg.gambe);
const riduce = (pos, diff) => pos !== 0 && Math.sign(diff) !== Math.sign(pos) && Math.abs(diff) <= Math.abs(pos);

async function annullaMiei(solo) {
  const c = await borsa.conto();
  for (const sym of solo ? [solo] : GAMBE) for (const o of miei(c, await mercato(sym))) await borsa.annulla(o.id);
}

// Paletti sull'exchange per una gamba aperta: take profit (limit in attesa) e stop (stop-limit) a ±sl_tp_usd dall'entrata.
// Restano attivi anche a bot fermo. Sono reduce-only: non possono aprire una posizione nuova.
// Ritorna false se lo STOP non è sull'exchange (3 tentativi): chi chiama non deve tenere aperta la coppia.
async function paletti(sym) {
  const m = await mercato(sym), p = (await borsa.conto()).positions.find((x) => x.market === m.market);
  if (!p?.size) return true; // niente da proteggere
  const lungo = p.size > 0, e = p.entry_price ?? mid(m), d = cfg.sl_tp_usd / Math.abs(cfg.gambe[sym]), sc = cfg.slippage_stop_bps / 1e4;
  const base = { account: acc.account, market: m.market, side: lungo ? "sell" : "buy", lots: Math.abs(p.size),
    reduce_only: true, expires_at_ms: Date.now() + 7 * 864e5, isolated_margin: 0 };
  const tp = lungo ? Math.ceil(e * (1 + d)) : Math.floor(e * (1 - d));
  const sl = lungo ? Math.floor(e * (1 - d)) : Math.ceil(e * (1 + d));
  const ordini = [
    ["take profit", { ...base, kind: { type: "limit" }, limit_price: tp }],
    ["stop", { ...base, kind: { type: "trigger", trigger_price: sl, above: !lungo }, limit_price: lungo ? Math.floor(sl * (1 - sc)) : Math.ceil(sl * (1 + sc)) }],
  ];
  let stopMesso = false;
  for (const [nome, o] of ordini) {
    for (let n = 1; n <= 3; n++) {
      try { await borsa.ordine({ ...o, nonce: nuovoNonce() }); stopMesso ||= nome === "stop"; break; }
      catch (err) { log(`   ${sym}: ${nome} NON piazzato (${err.message}), tentativo ${n} di 3`); if (n < 3) await sleep(5000); }
    }
  }
  log(`   ${sym}: take profit ${tp}, stop ${stopMesso ? sl : "MANCANTE"} (entrata ${e})`);
  return stopMesso;
}

// Porta la posizione su sym al valore 'obiettivo' (lotti con segno) con soli ordini limit al prezzo del maker, riproposti finché non si esegue.
// A metà spread l'attesa lasciava una gamba scoperta e costava di più (17/12, analisi/regole-chiusura-1712/secondi.py).
async function portaA(sym, obiettivo) {
  const t0 = Date.now();
  for (let n = 1; ; n++) {
    const m = await mercato(sym), c = await borsa.conto();
    const avanzi = miei(c, m).filter((o) => o.order.kind.type === "limit");
    if (avanzi.length) { for (const o of avanzi) await borsa.annulla(o.id); continue; } // poi si rilegge la posizione
    const pos = posizione(c, m), diff = obiettivo - pos;
    if (diff === 0) { if (n > 1) log(`   ${sym} eseguito in ${((Date.now() - t0) / 1000).toFixed(0)} s`); return; }
    if (m.bid === null || m.ask === null) { await sleep(5000); continue; }
    const side = diff > 0 ? "buy" : "sell", lots = Math.min(Math.abs(diff), m.max_order_lots);
    const o = {
      account: acc.account, market: m.market, side, lots, kind: { type: "limit" },
      limit_price: side === "buy" ? m.ask : m.bid, reduce_only: riduce(pos, diff),
      expires_at_ms: Date.now() + cfg.attesa_limit_s * 1000 + 10_000, nonce: nuovoNonce(), isolated_margin: 0,
    };
    log(`   ${sym} limit ${side} ${lots} lotti @ ${o.limit_price} (tentativo ${n})`);
    let r;
    try { r = await borsa.ordine(o); }
    catch (e) {
      log(`   rifiutato: ${e.message}`);
      if (RIPROVA.includes(e.code)) { await sleep(10_000); continue; }
      throw e;
    }
    if (r.status !== "resting") continue;
    const fine = Date.now() + cfg.attesa_limit_s * 1000;
    while (Date.now() < fine && posizione(await borsa.conto(), m) !== obiettivo) await sleep(2000);
    await borsa.annulla(r.order_id);
  }
}

// Come portaA, ma per i momenti in cui l'altra gamba è aperta da sola: prima mette uno stop-limit sull'exchange
// che esegue questa gamba se il prezzo scappa di stop_bps, anche a bot o rete fermi.
// shortcut: lo stop guarda il prezzo di questa gamba (non dell'altra) e vale l'intera quantità; l'eccesso lo toglie portaA.
async function protetto(sym, obiettivo) {
  const m = await mercato(sym), pos = posizione(await borsa.conto(), m), diff = obiettivo - pos;
  if (diff === 0) return;
  const su = diff > 0, k = (bps) => 1 + (su ? bps : -bps) / 1e4, tondo = su ? Math.ceil : Math.floor;
  const trig = tondo(mid(m) * k(cfg.stop_bps));
  let idStop = null;
  try {
    const r = await borsa.ordine({
      account: acc.account, market: m.market, side: su ? "buy" : "sell", lots: Math.abs(diff),
      kind: { type: "trigger", trigger_price: trig, above: su },
      limit_price: tondo(trig * k(cfg.slippage_stop_bps)), reduce_only: riduce(pos, diff),
      expires_at_ms: Date.now() + 3600_000, nonce: nuovoNonce(), isolated_margin: 0,
    });
    idStop = r?.order_id ?? null;
    log(`   ${sym}: stop di protezione ${su ? "buy" : "sell"} a ${trig} (mid ${Math.round(mid(m))})`);
  } catch (e) { log(`   stop non piazzato (${e.message}): procedo subito`); }
  try { await portaA(sym, obiettivo); }
  finally {
    const stop = miei(await borsa.conto(), m).filter((o) => o.order.kind.type === "trigger");
    // scattato = c'è un fill con il numero dell'ordine di stop (lo stop può anche sparire senza scattare: Arch toglie i reduce-only a posizione chiusa)
    const f = idStop === null ? [] : await borsa.fillsDi(idStop);
    if (f.length) log(`   ${sym}: lo STOP è scattato, eseguito a ${Math.round(f.reduce((t, x) => t + Math.abs(x.lots) * x.price, 0) / f.reduce((t, x) => t + Math.abs(x.lots), 0))}`);
    for (const o of stop) await borsa.annulla(o.id);
  }
  await portaA(sym, obiettivo); // se stop e limit si sono eseguiti entrambi, toglie l'eccesso
}

async function attendi(sec) {
  const fine = Date.now() + sec * 1000;
  while (Date.now() < fine && !fermati) await sleep(Math.min(3000, fine - Date.now()));
}

// Chiude la coppia una gamba alla volta: mentre si chiude la prima, la seconda tiene i suoi paletti; poi la seconda si chiude con lo stop di protezione.
async function chiudiCoppia([prima, seconda]) {
  await annullaMiei(prima);
  await portaA(prima, 0);
  await annullaMiei(seconda);
  await protetto(seconda, 0);
  await borsa.registraFill();
}
const chiudiTutto = () => chiudiCoppia(GAMBE); // avvio, comando "chiudi" ed errori: stesse protezioni della chiusura normale

// Un giro: apre le due gambe (ordine casuale), tiene la coppia aperta, chiude le due gambe.
async function ciclo() {
  const ordine = Math.random() < 0.5 ? GAMBE : [...GAMBE].reverse(), lotti = {}, ms = {};
  for (const sym of GAMBE) {
    let m = await mercato(sym);
    // senza prezzi mid() fa 0 e i lotti diventano il massimo di Arch (17/12: 10 BTC invece di 500 $)
    while (m.bid === null || m.ask === null) { await sleep(5000); m = await mercato(sym); }
    ms[sym] = m;
    lotti[sym] = Math.sign(cfg.gambe[sym]) * Math.min(m.max_order_lots, Math.round((Math.abs(cfg.gambe[sym]) * 1e6) / mid(m)));
  }
  log(`GIRO: apro ${GAMBE.map((x) => `${cfg.gambe[x] > 0 ? "long" : "short"} ${x} ${Math.abs(cfg.gambe[x])} $`).join(" + ")}`);
  await portaA(ordine[0], lotti[ordine[0]]);   // prima gamba: finché non si esegue non c'è rischio
  let conStop = await paletti(ordine[0]);      // ±10 $ subito, anche mentre è aperta da sola
  await protetto(ordine[1], lotti[ordine[1]]); // seconda gamba: stop sull'exchange (si apre anche senza lo stop sulla prima: coperta è meglio che sola)
  await borsa.registraFill();
  conStop = (await paletti(ordine[1])) && conStop;
  log(conStop ? `   coppia aperta, stop e take profit a ±${cfg.sl_tp_usd} $ per gamba` : "   coppia aperta ma manca uno stop sull'exchange: chiudo subito il giro");
  // tenuta: se uno stop o un take profit tocca una gamba, si chiude subito anche l'altra
  const fine = Date.now() + tra(cfg.tenuta_min) * 60_000, intatta = (c, sym) => posizione(c, ms[sym]) === lotti[sym];
  // costi del giro ancora da coprire: commissioni delle 4 esecuzioni + mezzo spread delle 2 di chiusura (quello di apertura è già nel pnl)
  const costi = GAMBE.reduce((t, sym) => t + Math.abs(cfg.gambe[sym]) * ((2 * ms[sym].taker_fee_ppm) / 1e6 + (ms[sym].ask - ms[sym].bid) / mid(ms[sym]) / 2), 0);
  const pnl = (c) => c.positions.filter((p) => GAMBE.some((sym) => ms[sym].market === p.market)).reduce((t, p) => t + p.unrealized_pnl, 0) / 1e6;
  let c = await borsa.conto();
  while (conStop && GAMBE.every((sym) => intatta(c, sym)) && Date.now() < fine && !fermati) {
    if (cfg.chiudi_a_pari && pnl(c) >= costi) { log(`   coppia a +${pnl(c).toFixed(2)} $, copre i costi (${costi.toFixed(2)} $): chiudo a pari`); break; }
    await sleep(5000);
    c = await borsa.conto();
  }
  for (const sym of GAMBE) if (!intatta(c, sym)) log(`   ${sym}: stop o take profit eseguito, chiudo tutta la coppia`);
  // la gamba già toccata va per prima; se la coppia è intera l'ordine è casuale
  const chiusura = (Math.random() < 0.5 ? GAMBE : [...GAMBE].reverse()).toSorted((a, b) => intatta(c, a) - intatta(c, b));
  await chiudiCoppia(chiusura);
  log("   giro chiuso: nessuna posizione aperta");
}

// Costi veri giorno per giorno. "giri" = incassato dalle vendite meno speso negli acquisti: spread pagato più andamento della coppia.
function resoconto() {
  const file = existsSync("fills.csv") ? "fills.csv" : FILLS;
  if (!existsSync(file)) return console.log("nessuna esecuzione registrata");
  const giorni = {}, aperto = {}; // aperto: lotti e ultimo prezzo per mercato, portati da un giorno all'altro (giri a cavallo della mezzanotte UTC)
  let valore = 0;
  for (const r of readFileSync(file, "utf8").trim().split("\n").slice(1)) {
    const [data, mk, lotti, prezzo, usd, tipo, comm] = r.split(",");
    const g = (giorni[data.slice(0, 10)] ??= { n: 0, cross: 0, gratis: 0, vol: 0, comm: 0, flusso: 0, inizio: valore });
    g.n++; g.cross += tipo === "cross"; g.gratis += +comm === 0; g.vol += +usd; g.comm += +comm;
    g.flusso -= (+lotti * +prezzo) / 1e6;
    const x = (aperto[mk] ??= { lotti: 0, ultimo: 0 }); x.lotti += +lotti; x.ultimo = +prezzo;
    g.fine = valore = Object.values(aperto).reduce((t, y) => t + (y.lotti * y.ultimo) / 1e6, 0);
  }
  console.log("giorno      esecuz. cross  senza comm.  volume $  commiss. $  giri $   netto $  costo % del volume");
  for (const [d, g] of Object.entries(giorni)) {
    // i lotti aperti a fine giornata valgono l'ultimo prezzo; quelli ereditati dal giorno prima si tolgono allo stesso valore
    const giri = g.flusso + g.fine - g.inizio, netto = giri - g.comm;
    console.log(`${d}  ${String(g.n).padStart(6)} ${String(g.cross).padStart(5)}  ${String(g.gratis).padStart(10)}  ${g.vol.toFixed(0).padStart(8)}  ${g.comm.toFixed(2).padStart(9)}  ${giri.toFixed(2).padStart(6)}  ${netto.toFixed(2).padStart(7)}  ${((-netto / g.vol) * 100).toFixed(3).padStart(8)}%`);
  }
}

// Avvisa (una volta) se su GitHub c'è una versione più nuova. Non aggiorna da solo: serve fermare il bot e lanciare aggiorna.
let avvisato = false;
function controllaAggiornamenti() {
  if (avvisato) return;
  try {
    execFileSync("git", ["fetch", "-q"], { stdio: "ignore", timeout: 30_000 });
    if (Number(execFileSync("git", ["rev-list", "--count", "HEAD..@{u}"], { stdio: ["ignore", "pipe", "ignore"] }).toString()) > 0) {
      avvisato = true;
      log("C'È UNA VERSIONE NUOVA DEL BOT: di' al tuo Claude «aggiorna il bot» (a mano: aggiorna.sh, Windows aggiorna.bat, poi node configura.mjs parti)");
    }
  } catch {} // niente git o niente rete: nessun avviso, il bot va avanti
}

async function main() {
  const cmd = process.argv[2] ?? "avvia";
  if (cmd === "resoconto") return resoconto();
  acc = SIM ? { account: "SIM", publicKey: "SIM" } : JSON.parse(readFileSync(cfg.chiave, "utf8"));
  if (!SIM) {
    EXCHANGE = (await api("/v2/info")).exchange;
    if ((await api("/health")).status === "halted") throw new Error("exchange fermo (halted)");
    const g = await borsa.giorniChiave();
    if (g <= 0) throw new Error("la API key non è attiva: rifalla dall'app di Arch");
    log(`API key valida ancora ${g.toFixed(1)} giorni${g < 3 ? ": RINNOVALA dall'app" : ""}`);
  }
  if (GAMBE.length !== 2 || Math.sign(cfg.gambe[GAMBE[0]]) === Math.sign(cfg.gambe[GAMBE[1]])) throw new Error('in config.json "gambe" vuole due mercati, uno positivo (long) e uno negativo (short)');
  const mercati = [];
  for (const sym of GAMBE) mercati.push(await mercato(sym));

  if (cmd === "stato") {
    const c = await borsa.conto();
    mercati.forEach((m, i) => log(`${GAMBE[i]}: ${posizione(c, m)} lotti, ordini miei aperti ${miei(c, m).length}`));
    log(`conto ${(c.equity / 1e6).toFixed(2)} $, funding ricevuto ${(c.funding_received / 1e6).toFixed(4)} $`);
    return log(`volume di oggi ${(await borsa.volumeOggi()).toFixed(0)} / ${cfg.volume_giornaliero_usd} $`);
  }
  if (cmd === "chiudi") { await chiudiTutto(); return log("ordini annullati e posizioni chiuse"); }
  if (cmd !== "avvia") throw new Error(`comando sconosciuto: ${cmd}`);

  await borsa.registraFill(); // fissa il punto di partenza: le operazioni fatte a mano prima non si contano
  for (const m of mercati) await borsa.leva(m, cfg.leva);
  log(`bot avviato ${SIM ? "IN SIMULAZIONE" : "SU " + BASE}, obiettivo ${cfg.volume_giornaliero_usd} $ al giorno`);
  await chiudiTutto(); // si parte sempre da zero: avanzi di un giro interrotto vengono chiusi

  process.on("SIGINT", () => {
    if (fermati) { log("uscita immediata: controlla con node bot.mjs stato"); process.exit(1); }
    fermati = true;
    log("fermo richiesto: chiudo il giro in corso e mi fermo (Ctrl+C di nuovo per uscire subito)");
  });

  let giri = 0;
  while (!fermati) {
    try {
      const c = await borsa.conto(), v = await borsa.volumeOggi(), conto = c.equity / 1e6;
      if (SIM && stato.giorno?.data !== oggi()) { stato.giorno = { data: oggi(), totale: conto }; salva(); }
      // dal vero contano solo le esecuzioni del bot; in simulazione il conto è solo del bot
      const perso = SIM ? stato.giorno.totale - conto : -(stato.risultato_bot?.[oggi()] ?? 0);
      if (perso > cfg.tetto_perdita_usd) { log(`TETTO DI PERDITA: oggi -${perso.toFixed(2)} $ (tetto ${cfg.tetto_perdita_usd} $). Mi fermo.`); break; }
      if ((await borsa.giorniChiave()) < 1) { log("la API key scade entro un giorno: mi fermo, rinnovala dall'app"); break; }
      if (v >= cfg.volume_giornaliero_usd) { log(`obiettivo di oggi raggiunto (${v.toFixed(0)} $), riprendo domani`); await attendi(600); continue; }
      const [da, a] = cfg.ore_ferme ?? [0, 0], h = Number(new Date().toLocaleTimeString("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" }).slice(0, 2)); // sempre ora italiana, ovunque sia il computer
      if (h >= da && h < a) { log(`ore agitate (${da}-${a}): nessun giro, riprovo fra 10 minuti`); await attendi(600); continue; }
      controllaAggiornamenti();
      log(`volume di oggi ${v.toFixed(0)} / ${cfg.volume_giornaliero_usd} $, risultato di oggi ${(-perso).toFixed(2)} $`);
      await ciclo();
    } catch (e) {
      log(`ERRORE: ${e.message}. Annullo i miei ordini, chiudo le posizioni e mi fermo.`);
      await chiudiTutto();
      throw e;
    }
    if (cfg.giri_massimi && ++giri >= cfg.giri_massimi) break;
    await attendi(tra(cfg.pausa_min) * 60);
  }
  log("bot fermo, nessuna posizione aperta");
}

main().catch((e) => { log(`STOP: ${e.message}`); process.exit(1); });
