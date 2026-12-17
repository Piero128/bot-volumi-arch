// Bot Telegram solo per Arch: avvisi del bot volumi, menu a pulsanti (Arch, Esecuzioni, Giorni, Ordini, Punti, Classifica, Attività, Valore),
// riassunto alle 21:05. Solo lettura: non manda ordini e da Telegram non si comanda niente. Risponde solo al chat id in chiavi/telegram.json.
// Uso: node telegram.mjs            (di solito parte da solo con node avvia.mjs)
//      node telegram.mjs collega    (una volta: aspetta un messaggio al bot e salva il chat id di chi lo manda)
//      node telegram.mjs prova      (stampa tutte le schede e il riassunto della sera nel terminale, senza Telegram)
import { readFileSync, writeFileSync, existsSync, statSync, openSync, readSync, closeSync, renameSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dati } from "./dashboard.mjs";

const leggiJson = (f) => existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {};
const cfg = { ...leggiJson("config.predefinita.json"), ...leggiJson(process.env.CONFIG ?? "config.json") };
const SIM = cfg.simulazione, REGISTRO = SIM ? "registro-sim.log" : "registro.log", FILE_TG = "chiavi/telegram.json", STATO = "stato-telegram.json";
const tgCfg = leggiJson(FILE_TG), PROVA = process.argv[2] === "prova";
if (!tgCfg.token && !PROVA) { console.log(`manca il token del bot Telegram in ${FILE_TG}: {"token": "..."}`); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function tg(metodo, corpo = {}) {
  let j;
  try {
    const r = await fetch(`https://api.telegram.org/bot${tgCfg.token}/${metodo}`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify(corpo), signal: AbortSignal.timeout(((corpo.timeout ?? 0) + 15) * 1000) });
    j = await r.json();
  } catch (e) { throw new Error(`Telegram non risponde (${e.name})`); }   // mai l'indirizzo: contiene il token
  if (!j.ok) throw new Error(`Telegram: ${j.description}`);
  return j.result;
}

// --- collega: il primo messaggio che arriva al bot dà il chat id
if (process.argv[2] === "collega") {
  const io = await tg("getMe");
  console.log(`Scrivi un messaggio qualsiasi a @${io.username} su Telegram (aspetto 5 minuti)...`);
  let offset = 0;
  for (const fine = Date.now() + 5 * 6e4; Date.now() < fine;) {
    for (const u of await tg("getUpdates", { offset, timeout: 25 })) {
      offset = u.update_id + 1;
      const c = u.message?.chat;
      if (!c) continue;
      writeFileSync(FILE_TG, JSON.stringify({ ...tgCfg, chat_id: c.id }, null, 1));
      await tg("getUpdates", { offset, timeout: 0 });
      await tg("sendMessage", { chat_id: c.id, text: "✅ Collegato: da ora gli avvisi del bot Arch arrivano qui." });
      console.log(`collegato a ${[c.first_name, c.last_name].filter(Boolean).join(" ") || c.username || "chat"} (chat id salvato in ${FILE_TG})`);
      process.exit(0);
    }
  }
  console.log("nessun messaggio arrivato: riprova"); process.exit(1);
}
if (!tgCfg.chat_id && !PROVA) { console.log("manca il chat id: lancia prima node telegram.mjs collega"); process.exit(1); }
const CHAT = tgCfg.chat_id;

// --- formati
const num = (x, dec = 0, segno = false) => (segno && x > 0 ? "+" : "") + Number(x).toLocaleString("it-IT", { minimumFractionDigits: dec, maximumFractionDigits: dec });
const u6 = (x) => Number(x) / 1e6;                                 // Arch conta i dollari in milionesimi
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const ROMA = { timeZone: "Europe/Rome" };
const hm = (ms) => new Date(ms).toLocaleTimeString("it-IT", { ...ROMA, hour: "2-digit", minute: "2-digit" });
const gm = (ms) => new Date(ms).toLocaleDateString("it-IT", { ...ROMA, day: "2-digit", month: "2-digit" });
const gmUtc = (s) => s.slice(8, 10) + "/" + s.slice(5, 7);           // "2026-12-17" -> "17/12"
const inizioOggi = () => Math.floor(Date.now() / 864e5) * 864e5;     // il bot e Arch contano il giorno in UTC
const da = () => hm(inizioOggi());                                 // in Italia "oggi" parte alle 01:00 (02:00 con l'ora legale)
const prezzo = (d, market, p) => { const v = p * d.mercati[market].lots_per_unit / 1e6; return num(v, v < 10000 ? 2 : 0); };
const sim = (s) => s.replace("-PERP", "");

function giorno(g) {
  if (!g) return { vol: 0, comm: 0, pnl: 0, fund: 0, netto: 0, n: 0 };
  const v = { vol: u6(g.volume), comm: u6(g.fees), pnl: u6(g.closed_pnl), fund: u6(g.funding), n: g.fills };
  return { ...v, netto: v.pnl - v.comm + v.fund };                   // closed_pnl è prima delle commissioni
}
const oggi = (d) => giorno(d.stats.days.find((x) => x.start_ms === inizioOggi()));
const totali = (d) => d.stats.days.map(giorno).reduce((t, g) => ({ vol: t.vol + g.vol, spesa: t.spesa - g.netto }), { vol: 0, spesa: 0 });
const gambe = (d) => Object.keys(cfg.gambe).map((s) => ({ s, pos: d.conto.positions.find((p) => p.symbol === s && p.size),
  m: Object.entries(d.mercati).find(([, m]) => m.symbol === s)?.[0] }));
// paletti (stop e take profit) scadono dopo 7 giorni, lo stop di protezione dopo 1 ora, i limit del bot dopo pochi secondi
function tipo(o) {
  const k = o.order, lungo = k.expires_at_ms - o.placed_at_ms > 7200e3;
  if (k.kind.type === "trigger") return lungo ? "stop" : "stop di protezione";
  return k.reduce_only && lungo ? "take profit" : "limit";
}

// [va bene, testo]. Le pause previste (ore ferme, obiettivo raggiunto, inizio del giorno UTC) non contano come fermo.
function statoBot(d) {
  const ora = Date.now(), f = d.fills, ultimo = f.length ? f.at(-1).time_ms : 0, adesso = new Date(), h = adesso.getHours();
  const [ da_, a ] = cfg.ore_ferme ?? [0, 0], aperte = gambe(d).filter((g) => g.pos);
  if (!aperte.length && h >= da_ && h < a) return [true, `pausa delle ${da_}-${a}`];
  if (!aperte.length && oggi(d).vol >= cfg.volume_giornaliero_usd) return [true, "obiettivo di oggi raggiunto"];
  const finePausa = a && h >= a ? new Date(adesso).setHours(a, 0, 0, 0) : 0;
  const minuti = (ora - Math.max(ultimo, finePausa, inizioOggi())) / 6e4;
  const tenuta = Math.max(...cfg.tenuta_min), pausa = Math.max(...cfg.pausa_min);
  if (minuti > (aperte.length ? tenuta + 15 : pausa + 25)) return [false, `fermo? nessun movimento da ${Math.floor((ora - ultimo) / 6e4)} min`];
  return [true, "bot attivo"];
}

// --- le schede del menu
const VISTE = { arch: "Arch", esec: "Esecuzioni", giorni: "Giorni", ordini: "Ordini", punti: "⭐ Punti", classifica: "🏆 Classifica", attivita: "📈 Attività", valore: "💰 Valore" };
const tastiera = (vista) => {
  const t = Object.entries(VISTE).map(([v, n]) => ({ text: (v === vista ? "• " : "") + n, callback_data: "v:" + v }));
  return { inline_keyboard: [t.slice(0, 4), t.slice(4), [{ text: "🔄 Aggiorna", callback_data: "v:" + vista }]] };
};

function vArch(d) {
  const c = d.conto, o = oggi(d), ob = cfg.volume_giornaliero_usd, [ok, stato] = statoBot(d), g = gambe(d), aperte = g.filter((x) => x.pos);
  const pieno = Math.round(10 * Math.min(1, o.vol / ob)), r = [
    `⚡ <b>Arch · bot volumi</b>  ${ok ? "🟢" : "🔴"} ${stato}`, "",
    `Conto <b>${num(u6(c.equity), 2)} $</b> · oggi <b>${num(o.netto, 2, true)} $</b>`,
    `pnl ${num(o.pnl, 2, true)} · commissioni ${num(-o.comm, 2, true)} · funding ${num(o.fund, 2, true)}`, "",
    `Volume di oggi (dalle ${da()}): <b>${num(o.vol)} / ${num(ob)} $</b>`,
    `${"▓".repeat(pieno)}${"░".repeat(10 - pieno)} ${o.n} esecuzioni` + (o.vol ? ` · costo ${num(-100 * o.netto / o.vol, 3)}%` : ""), ""];
  const tot = aperte.reduce((t, x) => t + u6(x.pos.unrealized_pnl), 0);
  r.push(aperte.length === g.length ? `<b>Coppia aperta</b> ${num(tot, 2, true)} $` : aperte.length ? `⚠️ <b>Gamba aperta da sola</b> ${num(tot, 2, true)} $` : "Nessuna posizione: pausa tra due giri");
  for (const { s, pos, m } of aperte) {
    const pal = Object.fromEntries(c.orders.filter((q) => q.order.market === Number(m)).map((q) => [tipo(q), q]));
    const sl = pal.stop ?? pal["stop di protezione"], tp = pal["take profit"], usd = (liv) => num(pos.size * (liv - pos.entry_price) / 1e6, 2, true);
    r.push(`${pos.size > 0 ? "🟢" : "🔴"} ${sim(s)} ${pos.size > 0 ? "long" : "short"} ${num(Math.abs(pos.size) * pos.mark_price / 1e6)} $ · <b>${num(u6(pos.unrealized_pnl), 2, true)} $</b>`,
      `   entrata ${prezzo(d, m, pos.entry_price)} → ora ${prezzo(d, m, pos.mark_price)}`,
      `   ${sl ? `stop ${usd(sl.order.kind.trigger_price)} $` : "⚠️ nessuno stop sull'exchange"}` + (tp ? ` · take profit ${usd(tp.order.limit_price)} $` : ""));
  }
  const f = d.fills.at(-1), k = d.chiave_scade_ms ? (d.chiave_scade_ms - Date.now()) / 864e5 : null;
  r.push("", (f ? `Ultimo movimento ${hm(f.time_ms)} (${Math.floor((Date.now() - f.time_ms) / 6e4)} min fa) · ` : "") + `margine libero ${num(u6(c.free_collateral))} $`,
    k === null ? "API key: scadenza non letta" : `${k < 5 ? "⚠️ " : ""}API key valida ancora ${num(k, 0)} giorni`);
  return r.join("\n");
}

function vEsec(d) {
  const f = d.fills.slice(-15).reverse();
  if (!f.length) return "<b>Ultime esecuzioni</b>\nNessuna esecuzione";
  const righe = f.map((x) => `${hm(x.time_ms)} ${sim(d.mercati[x.market].symbol).padEnd(3)} ${x.lots > 0 ? "compra" : "vende "} ${num(Math.abs(x.lots) * x.price / 1e6).padStart(5)} ${x.kind.padEnd(5)} ${num(-u6(x.outcome.fee), 2).padStart(5)} ${u6(x.outcome.closed_pnl) ? num(u6(x.outcome.closed_pnl), 2, true).padStart(6) : "     -"}`);
  return `<b>Ultime esecuzioni</b>\n<pre>ora   merc lato   val $ tipo  comm.   pnl\n${esc(righe.join("\n"))}</pre>\nmaker = contro il maker di Arch · cross = contro un altro trader · pnl prima delle commissioni`;
}

function vGiorni(d) {
  const gg = d.stats.days.slice(-10).reverse();
  const righe = gg.map((x) => { const v = giorno(x); return `${gmUtc(new Date(x.start_ms).toISOString())} ${num(v.vol).padStart(7)} ${num(v.netto, 2, true).padStart(7)} ${v.vol ? num(-100 * v.netto / v.vol, 3).padStart(6) + "%" : "      -"}`; });
  return `<b>Giorni (UTC)</b>\n<pre>giorno volume $  netto $  costo\n${esc(righe.join("\n")) || "nessun dato"}</pre>\nnetto = pnl chiuso - commissioni + funding · costo = perdita ogni 100 $ di volume`;
}

function vOrdini(d) {
  const oo = [...d.conto.orders].sort((a, b) => a.order.market - b.order.market || a.id - b.id);
  return [`<b>${oo.length} ordini aperti</b>`, ...oo.map((o) => {
    const k = o.order, t = tipo(o), mk = k.market;
    const liv = k.kind.type === "trigger" ? `scatta a ${prezzo(d, mk, k.kind.trigger_price)}` + (k.limit_price ? `, limite ${prezzo(d, mk, k.limit_price)}` : ", a mercato") : `a ${prezzo(d, mk, k.limit_price)}`;
    return `${t.includes("stop") ? "🛑" : t === "take profit" ? "💰" : "•"} <b>${sim(d.mercati[mk].symbol)}</b> ${t}: ${k.side === "buy" ? "compra" : "vende"} ${liv}\n   ${num(o.remaining * (k.limit_price || k.kind.trigger_price) / 1e6)} $ · scade ${gm(k.expires_at_ms)} ${hm(k.expires_at_ms)}`;
  })].join("\n");
}

const oraIso = (t) => t ? `${gm(Date.parse(t))} ${hm(Date.parse(t))}` : "-";
function vPunti(d) {
  const p = d.punti;
  if (!p) return "⭐ <b>Punti</b>\nNon disponibili: Arch non li ha dati (riprova con Aggiorna)";
  const tot = p.dati + p.pending, { vol, spesa } = totali(d), r = [
    "⭐ <b>Punti Arch</b>", "", `Punti totali: <b>${num(tot)}</b>` + (p.rank ? ` · <b>${p.rank}º</b> in classifica` : ""),
    `Accreditati <b>${num(p.dati)}</b> (ultimo accredito ${oraIso(p.accredito)})`, `In pending <b>${num(p.pending)}</b> (aggiornati ${oraIso(p.scored)})`, "",
    `Volume totale <b>${num(vol)} $</b> · oggi (dalle ${da()}) ${num(oggi(d).vol)} $`];
  if (vol && tot) r.push("", `<b>${num(1000 * spesa / tot, 2)} $</b> ogni 1.000 punti · <b>${num(tot / vol, 2)}</b> punti per 1 $`, `${num(spesa, 2)} $ spesi su ${num(vol)} $ di volume (da inizio)`);
  return r.join("\n");
}

// Valore e classifica: fine farm e lancio sono ipotesi (nessuna fonte ufficiale su token, data e quota). Uguale alla dashboard.
const VAL = 200e6, FINE_FARM = "2027-01-31", LANCIO = "2027-05-15", QUOTE = [0.05, 0.125, 0.25], SETT3 = Date.UTC(2026, 11, 8);
// Crescita della rete come Extended: commissioni (DefiLlama) e utenti attivi (Dune), copiate a mano il 16/12/2026. Vedi dashboard.html.
const CURVA_EXT = [1.37, 1.55, 1.0, 1.13, 1.8, 2.72, 4.73, 5.92, 7.33, 5.92, 5.86, 7.48, 8.51, 7.37, 7.4, 7.39, 7.85, 8.41, 7.77, 9.56, 13.8, 13.97, 12.51, 14.8, 21.24, 7.12, 5.63, 6.54, 7.82, 6.85, 5.55, 7.43, 5.88, 5.18, 5.11, 5.24, 4.67, 4.86, 4.64, 5.0];
const CURVA_UT = [1.0, 1.0, 1.0, 1.016, 1.279, 1.687, 1.898, 1.927, 1.863, 1.709, 1.464, 1.492, 1.611, 1.558, 1.441, 1.534, 1.5, 1.389, 1.385, 1.437, 1.413, 1.403, 1.401, 1.347, 1.285, 1.292, 1.196];
const sett = (t, curva) => Math.min(curva.length - 1, Math.max(0, Math.floor((t - SETT3) / (7 * 864e5)) + 2));
function proietta(tot, ultimo, rete, curva) {
  const b = sett(ultimo, curva); let t = tot, r = rete;
  for (let g = ultimo + 864e5; g <= Date.parse(LANCIO); g += 864e5) { r = rete * curva[sett(g, curva)] / curva[b]; t += r; }
  return [t, r];
}

function vClassifica(d) {
  const c = d.classifica, p = d.punti;
  if (!c || !p) return "🏆 <b>Classifica</b>\nNon disponibile: Arch non l'ha data (riprova fra qualche minuto)";
  const resta = Math.max(1, (Date.parse(FINE_FARM) - Date.parse(c.ultimo)) / 864e5), noi = c.righe.find((r) => r.noi), altri = c.righe.filter((r) => !r.noi && r.rank);
  const nostri = noi.punti ?? p.dati, soglia = altri.map((r) => r.punti + r.v7 * resta).sort((a, b) => b - a)[9], serve = Math.max(0, (soglia - nostri) / resta);
  const { vol, spesa } = totali(d), ppd = vol ? (p.dati + p.pending) / vol : 0, costo = vol ? spesa / vol : 0;
  const cresc = (r) => r.vPrima ? `${num(100 * (r.v7 - r.vPrima) / r.vPrima, 0, true)}%` : "nuovo";
  const righe = [...c.righe].sort((a, b) => (b.punti ?? nostri) - (a.punti ?? nostri)).filter((r, i) => i < 12 || r.noi)
    .map((r) => `${String(r.rank ?? p.rank ?? "-").padStart(3)} ${(r.noi ? "NOI" : r.pubkey.slice(0, 6)).padEnd(6)} ${num(r.punti ?? nostri).padStart(9)} ${num(r.v7).padStart(7)} ${cresc(r).padStart(6)}`);
  return ["🏆 <b>Classifica</b>", "", `Noi: <b>${p.rank ? p.rank + "º" : "-"}</b> · <b>${num(noi.v7)}</b> punti al giorno (7 gg, ${cresc(noi)} sui 7 prima)`,
    `Per la top 10 al ${gmUtc(FINE_FARM)}: ${noi.v7 >= serve ? "🟢" : "🔴"} <b>${num(serve)}</b> punti al giorno` + (ppd ? `, circa ${num(serve / ppd)} $ di volume (${num(serve / ppd * costo)} $ al giorno)` : ""),
    `10º oggi ${num(altri[9].punti)} (ci mancano ${num(Math.max(0, altri[9].punti - nostri))}) · 50º ${num(altri.at(-1).punti)}`,
    `<pre>  #  port.      punti /giorno crescita\n${esc(righe.join("\n"))}</pre>`,
    `punti accreditati fino al ${gmUtc(c.ultimo)} · ${num(c.totale_portafogli)} portafogli · stima: ognuno tiene la velocità degli ultimi 7 giorni`].join("\n");
}

function vAttivita(d) {
  const a = d.attivita;
  if (!a?.giorni?.length) return "📈 <b>Attività su Arch</b>\nIn caricamento (circa 20 secondi): riprova con Aggiorna";
  const g = a.giorni.slice(-7), u = g.at(-1);
  const r = [`📈 <b>Attività su Arch</b> · ${gmUtc(u.date)} contro la media 7 gg`, ""];
  for (const [t, k, suff] of [["Portafogli che fanno perps", "perps", ""], ["Volume perps", "volume", " $"], ["Portafogli con punti", "attivi", ""], ["Portafogli nuovi", "nuovi", ""], ["Punti dati da Arch", "punti", ""]]) {
    const m = g.reduce((s, x) => s + x[k], 0) / g.length;
    r.push(`${t}: <b>${num(u[k])}${suff}</b> · media ${num(m)}${suff}` + (m ? ` (${num(100 * (u[k] - m) / m, 0, true)}%)` : ""));
  }
  r.push("", `giorno dei punti 09:00-09:00 italiane · ${num(a.portafogli)} portafogli, riletti ogni 3 ore · volume perps = punti perps ÷ 2`);
  return r.join("\n");
}

function vValore(d) {
  const p = d.punti, c = d.classifica, a = d.attivita;
  if (!p || !c) return "💰 <b>Valore dei punti</b>\nNon disponibile: servono punti e classifica di Arch (riprova fra qualche minuto)";
  const oggiT = inizioOggi(), U = Date.parse(c.ultimo), noi = p.dati + p.pending, v7 = c.righe.find((r) => r.noi).v7;
  const noiAl = (fine) => noi + v7 * (Math.max(0, (Date.parse(fine) - oggiT) / 864e5) + 1);
  const g7 = a?.giorni?.slice(-7) ?? [], rete = g7.length ? g7.reduce((s, x) => s + x.tutti, 0) / g7.length : null;
  const ut = rete && proietta(c.totale_punti, U, rete, CURVA_UT), fee = rete && proietta(c.totale_punti, U, rete, CURVA_EXT);
  const r = ["💰 <b>Valore dei punti a 200 M $</b> (ipotesi, nessuna fonte ufficiale)", ""];
  for (const [t, q] of [["Se lanciasse oggi", noi / (c.totale_punti + p.pending)], [`Lancio ${gmUtc(LANCIO)}, rete come utenti di Extended`, ut && noiAl(FINE_FARM) / ut[0]], [`Lancio ${gmUtc(LANCIO)}, rete come fees di Extended`, fee && noiAl(FINE_FARM) / fee[0]]]) {
    r.push(t, q ? `<b>${num(VAL * 0.05 * q)} $</b> con il 5% ai punti · ${QUOTE.slice(1).map((x) => `${num(100 * x, x === 0.125 ? 1 : 0)}%: ${num(VAL * x * q)} $`).join(" · ")}\nnostra quota ${num(100 * q, 3)}% dei punti` : "aspetto i dati di attività (circa 20 secondi): riprova con Aggiorna", "");
  }
  r.push(`valore = 200 M $ (ultimo round) × quota dei token ai punti × nostra quota · farm fino al ${gmUtc(FINE_FARM)} al nostro ritmo di ${num(v7)} punti al giorno`);
  return r.join("\n");
}

const SCHEDE = { arch: vArch, esec: vEsec, giorni: vGiorni, ordini: vOrdini, punti: vPunti, classifica: vClassifica, attivita: vAttivita, valore: vValore };
async function scheda(vista) {
  if (SIM) return "Il bot è in SIMULAZIONE: le schede mostrano il conto vero solo con \"simulazione\": false. Gli avvisi del registro arrivano lo stesso.";
  try { return SCHEDE[vista](await dati()).slice(0, 4000); }
  catch (e) { return `Arch non risponde (${esc(e.message)}): riprova con Aggiorna`; }
}
if (PROVA) {
  if (!SIM) { await dati(); console.log("carico classifica e attività (circa 45 secondi)..."); await sleep(45_000); }
  const testo = (h) => h.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  for (const v of Object.keys(SCHEDE)) console.log(`\n===== ${VISTE[v]} =====\n` + testo(await scheda(v)));
  if (!SIM) console.log("\n===== riassunto delle 21:05 =====\n" + testo(await sera()));
  process.exit(0);
}
const invia = (text, extra = {}) => tg("sendMessage", { chat_id: CHAT, text, parse_mode: "HTML", disable_web_page_preview: true, ...extra });
const menu = async (vista) => invia(await scheda(vista), { reply_markup: tastiera(vista) });

// --- stato su disco: offset di Telegram, punto del registro già letto, avvisi già mandati
const st = leggiJson(STATO);
const salva = () => { writeFileSync(STATO + ".tmp", JSON.stringify(st)); renameSync(STATO + ".tmp", STATO); };

const FRASI = [["C'È UNA VERSIONE NUOVA DEL BOT", "🆕 C'è una versione nuova del bot: fermalo (Ctrl+C una volta), lancia aggiorna e riavvialo."],
  ["lo STOP è scattato", "🛑 Stop di protezione eseguito"], ["stop o take profit eseguito", "🛑 Una gamba è stata chiusa da stop o take profit: il bot chiude la coppia"],
  ["NON piazzato", "⚠️ Uno stop o take profit non è stato messo sull'exchange"], ["MANCANTE", "⚠️ Manca uno stop sull'exchange"],
  ["TETTO DI PERDITA", "🛑 Il bot si è fermato per il tetto di perdita di oggi"], ["ERRORE:", "🔴 Il bot si è fermato per un errore"], ["STOP:", "🔴 Il bot si è fermato"],
  ["RINNOVALA", "🔑 La API key scade fra meno di 3 giorni: rinnovala"], ["scade entro un giorno", "🔑 La API key scade entro un giorno: il bot si è fermato"],
  ["bot fermo", "⏹ Il bot si è fermato"]];
function righeNuove() {
  if (!existsSync(REGISTRO)) return [];
  const n = statSync(REGISTRO).size;
  if (st.pos === undefined || n < st.pos) st.pos = st.pos === undefined ? n : 0;  // la prima volta si parte dalla fine
  if (n === st.pos) return [];
  const b = Buffer.alloc(n - st.pos), fd = openSync(REGISTRO, "r");
  readSync(fd, b, 0, b.length, st.pos); closeSync(fd); st.pos = n;
  return b.toString("utf8").split("\n").filter(Boolean);
}
async function avvisiRegistro() {
  for (const riga of righeNuove()) {
    const f = FRASI.find(([k]) => riga.includes(k));
    if (f) await invia(`<b>${f[1]}</b>\n<code>${esc(riga.slice(0, 500))}</code>`);
  }
}

// Avvisi dal conto: bot fermo senza dirlo, gamba sola troppo a lungo, coppia senza stop, API key in scadenza
async function avvisiConto() {
  const d = await dati(true), ora = Date.now(), a = st.av ??= {}, g = gambe(d), aperte = g.filter((x) => x.pos);
  const [ok, testo] = statoBot(d);
  if (!ok && !a.fermo) { a.fermo = 1; await invia(`⚠️ <b>Arch: ${testo}</b>\n` + (aperte.length ? `Posizioni aperte: ${aperte.map((x) => x.s).join(", ")}. Sull'exchange restano solo gli stop.\n` : "") + "Controlla la finestra del bot."); }
  else if (ok && a.fermo) { a.fermo = 0; await invia("✅ Arch: il bot si muove di nuovo"); }
  const senza = aperte.filter((x) => !d.conto.orders.some((o) => o.order.market === Number(x.m) && tipo(o).includes("stop"))).map((x) => x.s);
  for (const [k, guaio, attesa, msg] of [["sola", aperte.length && aperte.length < g.length, 10, (m) => `${aperte[0]?.s} aperto da solo da ${m} minuti: l'altra gamba non si è aperta o chiusa`],
    ["senza", senza.length, 5, (m) => `nessuno stop sull'exchange da ${m} minuti su ${senza.join(", ")}`]]) {
    if (!guaio) { delete a[k]; delete a[k + "_detto"]; continue; }
    a[k] ??= ora;
    if (ora - a[k] > attesa * 6e4 && !a[k + "_detto"]) { a[k + "_detto"] = 1; await invia(`⚠️ <b>Arch: ${msg(Math.floor((ora - a[k]) / 6e4))}</b>`); }
  }
  const k = d.chiave_scade_ms ? (d.chiave_scade_ms - ora) / 864e5 : null, oggiStr = new Date().toDateString();
  if (k !== null && k < 5 && a.chiave !== oggiStr) { a.chiave = oggiStr; await invia(`🔑 Arch: la API key del bot scade fra ${num(k, 1)} giorni. Rinnovala da app.arch.network/api-keys e sostituisci il file in chiavi/.`); }
}

async function sera() {
  const d = await dati(), o = oggi(d), [, stato] = statoBot(d);
  return [`🌙 <b>Arch · oggi</b> (dalle ${da()}, fino ad ora)`, `Volume: <b>${num(o.vol)} / ${num(cfg.volume_giornaliero_usd)} $</b> (${o.n} esecuzioni)`,
    `Risultato: <b>${num(o.netto, 2, true)} $</b> (pnl ${num(o.pnl, 2, true)}, commissioni ${num(-o.comm, 2, true)})` + (o.vol ? ` · costo ${num(-100 * o.netto / o.vol, 3)}%` : ""),
    `Conto: ${num(u6(d.conto.equity), 2)} $ · ${stato}`, "", vPunti(d).split("\n").slice(2).join("\n")].join("\n");
}

function versione() {
  try { return execFileSync("git", ["log", "-1", "--format=%cd", "--date=format:%d/%m %H:%M"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return "?"; }
}

// --- ciclo: comandi e pulsanti appena arrivano, avvisi ogni 30 secondi, riassunto alle 21:05
const AIUTO = "Bot Arch (solo lettura): /arch menu con le schede · /stato · /punti";
console.log(`telegram avviato${SIM ? " (bot in simulazione)" : ""}: avvisi e menu nella chat collegata`);
righeNuove(); salva();                                             // le righe vecchie del registro non si rimandano
await invia(`✅ <b>Bot Telegram di Arch avviato</b> (versione del ${versione()})\n${AIUTO}`).catch((e) => console.log(e.message));
let ultimoControllo = 0;
for (;;) {
  try {
    const upd = await tg("getUpdates", { offset: st.offset ?? 0, timeout: 25, allowed_updates: ["message", "callback_query"] });
    for (const u of upd) {
      st.offset = u.update_id + 1; salva();
      const q = u.callback_query, m = u.message;
      if (q) {
        if (q.message?.chat.id !== CHAT) continue;                   // solo dal proprietario
        await tg("answerCallbackQuery", { callback_query_id: q.id }).catch(() => {});
        const vista = q.data.slice(2);
        if (!SCHEDE[vista]) continue;
        await tg("editMessageText", { chat_id: CHAT, message_id: q.message.message_id, text: await scheda(vista), parse_mode: "HTML", reply_markup: tastiera(vista) })
          .catch((e) => { if (!e.message.includes("not modified")) throw e; });
      } else if (m?.chat.id === CHAT && m.text) {
        const cmd = m.text.split(/[\s@]/)[0];
        if (cmd === "/arch" || cmd === "/start") await menu("arch");
        else if (cmd === "/stato") await invia(await scheda("arch"));
        else if (cmd === "/punti") await menu("punti");
        else await invia(AIUTO);
      }
    }
    if (Date.now() - ultimoControllo > 30_000) {
      ultimoControllo = Date.now();
      await avvisiRegistro();
      if (!SIM) {
        await avvisiConto();
        const ora = new Date(), oggiStr = ora.toDateString(), min = ora.getHours() * 60 + ora.getMinutes();
        if (min >= 21 * 60 + 5 && min < 21 * 60 + 30 && st.sera !== oggiStr) { st.sera = oggiStr; await invia(await sera()); }
      }
      salva();
    }
  } catch (e) {
    console.log(`${new Date().toISOString().slice(0, 19)} ${e.message}: riprovo fra 30 secondi`);
    await sleep(30_000);
  }
}
