// Configura il bot da solo. Si può rilanciare quante volte si vuole: fa quello che manca; dove serve l'utente stampa la guida e si ferma.
//   node configura.mjs                     librerie, prova in simulazione, API key scaricata, importi, Telegram, riepilogo. Mai ordini veri
//   node configura.mjs --chiave <file>     la API key è fuori dalla cartella dei download
//   node configura.mjs --senza-telegram    l'utente non vuole Telegram
//   node configura.mjs parti               SOLDI VERI, solo dopo il sì dell'utente: finestra del bot, avvio automatico, niente sospensione
//   node configura.mjs ferma               chiude il giro in corso e spegne il bot (come Ctrl+C nella sua finestra)
//   node configura.mjs aggiorna            ferma il bot e scarica l'ultima versione da GitHub; config.json, chiavi/, stato.json e registro restano
//   node configura.mjs togli-avvio         il bot non riparte più da solo quando si riaccende il computer
// Esce con 0 = fatto, 2 = tocca all'utente, 1 = errore.
import { execSync, spawn, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CARTELLA = dirname(fileURLToPath(import.meta.url)), WIN = process.platform === "win32", MAC = process.platform === "darwin", CASA = homedir();
process.chdir(CARTELLA);
process.env.PATH = dirname(process.execPath) + delimiter + process.env.PATH;   // npm si trova anche se Node è appena stato installato
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errore = (t) => { console.log("❌ " + t); process.exit(1); };
const leggiJson = (f) => existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {};
const serie = leggiJson("config.predefinita.json");
let mio = leggiJson("config.json"), cfg = { ...serie, ...mio };
function scrivi(campi) {
  mio = { ...mio, ...campi}; cfg = { ...serie, ...mio };
  writeFileSync("config.json", JSON.stringify(mio, null, 2) + "\n");
}

// --- guide per i passaggi che può fare solo l'utente
const GUIDA_FONDI = `METTERE I SOLDI SU ARCH
   1. Apri https://app.arch.network ed entra (wallet, Google o email).
      Se dice "coming soon" serve un invito o la lista d'attesa: https://app.arch.network/waitlist?ref=c09c948bb6f6167593ebacec1c48886c
   2. Deposita USDC da https://app.arch.network/trade?flow=deposit. Mai USDT. La prima volta manda pochi USDC e controlla che arrivino.
   3. Nella pagina Trade, in basso a destra, premi "Transfer Perps ⇄ Spot" e sposta tutto da Spot a Perps.
      Consigliati 600 $ su Perps, minimo 300 $.`;
const GUIDA_CHIAVE = `CREARE E SCARICARE LA API KEY (dopo aver messo i soldi su Perps)
   1. Apri https://app.arch.network/api-keys e premi "Generate API key".
   2. Firma con il wallet: è solo una firma, non parte nessuna transazione e non si paga niente.
   3. Premi "Download key" e lascia il file nella cartella dei download: lo trovo e lo sistemo io.
      La chiave non può prelevare e dura 30 giorni. Non mandare il file a nessuno e non incollarlo in chat.`;
const GUIDA_TELEGRAM = `CREARE IL BOT TELEGRAM (facoltativo: se non lo vuoi, dillo)
   1. In Telegram apri @BotFather (spunta blu), premi Avvia e scrivi /newbot.
   2. Scegli un nome e poi uno username che finisce con "bot" (per esempio mario_arch_bot).
   3. BotFather risponde con il token: incollalo nel file chiavi/token-telegram.txt che ti ho aperto e salva. Mai in chat.
   4. Apri il tuo bot dal link t.me/... nel messaggio di BotFather e premi Avvia.`;

// --- letture pubbliche di Arch, senza firma
async function arch(percorso) {
  let r;
  try { r = await fetch(cfg.rete + percorso, { signal: AbortSignal.timeout(15_000) }); }
  catch (e) { errore(`Arch non risponde (${e.name}): controlla internet e rilancia`); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`Arch risponde ${r.status} ${j.error ?? ""} ${j.message ?? ""}`), { code: j.error });
  return j;
}

// Un giro completo con prezzi veri e ordini finti, in una cartella a parte che poi sparisce
function provaSimulata() {
  const dir = mkdtempSync(join(tmpdir(), "bot-arch-"));
  copyFileSync("config.predefinita.json", join(dir, "config.predefinita.json"));
  writeFileSync(join(dir, "config.json"), JSON.stringify({ simulazione: true, tenuta_min: [0.1, 0.1], giri_massimi: 1, ore_ferme: [0, 0] }));
  const r = spawnSync(process.execPath, [resolve("bot.mjs")], { cwd: dir, encoding: "utf8", timeout: 240_000, env: { ...process.env, CONFIG: "config.json" } });
  rmSync(dir, { recursive: true, force: true });
  if (!["coppia aperta, stop", "giro chiuso", "bot fermo"].every((x) => r.stdout?.includes(x))) errore(`la prova in simulazione non è finita bene:\n${r.stdout}${r.stderr}`);
}

// --- API key: quella già al suo posto o, se manca o sta per scadere, la più recente fra quelle scaricate. I valori non si stampano mai
function leggiChiave(f) {
  try {
    const k = JSON.parse(readFileSync(f, "utf8"));
    return k.networkId === "mainnet" && ["account", "publicKey", "secretKey"].every((c) => typeof k[c] === "string") ? k : null;
  } catch { return null; }
}
async function giorniChiave(k) {
  const x = (await arch(`/v2/api-keys?account=${k.account}`)).keys.find((y) => y.public_key === k.publicKey);
  return x && !x.expired ? (Number(x.valid_until_ms) - Date.now()) / 864e5 : 0;
}
function leggiCartella(d) {
  try { return readdirSync(d); }
  catch (e) { console.log(`⚠️ non posso leggere ${d} (${e.code}): se il computer chiede il permesso premi Consenti e rilancia, oppure usa --chiave <file>`); return []; }
}
function scaricati() {
  const xdg = !WIN && !MAC && spawnSync("xdg-user-dir", ["DOWNLOAD"], { encoding: "utf8" }).stdout?.trim();
  const cartelle = new Set([join(CASA, "Downloads"), join(CASA, "Scaricati"), ...(xdg ? [xdg] : [])]);
  return [...cartelle].filter((d) => existsSync(d)).flatMap((d) => leggiCartella(d).filter((f) => f.endsWith(".json")).map((f) => join(d, f)))
    .map((f) => ({ f, s: statSync(f, { throwIfNoEntry: false }) })).filter((x) => x.s?.isFile() && x.s.size < 10_000)
    .sort((a, b) => b.s.mtimeMs - a.s.mtimeMs).map((x) => x.f);
}
async function sistemaChiave(indicata) {
  const attuale = leggiChiave(cfg.chiave), resta = attuale ? await giorniChiave(attuale) : 0;
  if (resta >= 5 && !indicata) return { k: attuale, giorni: resta };
  for (const f of indicata ? [indicata] : scaricati()) {
    const k = leggiChiave(f);
    if (!k) { if (indicata) errore(`${f} non è una API key di Arch (mainnet)`); continue; }
    if (attuale && k.account !== attuale.account) { console.log(`⚠️ ${f} è di un altro conto Arch: non la uso`); continue; }
    const g = await giorniChiave(k);
    if (g <= resta) continue;                       // scaduta, revocata o già in uso
    copyFileSync(f, cfg.chiave); chmodSync(cfg.chiave, 0o600); rmSync(f);   // spostata: nei download non resta
    console.log("✅ API key trovata e messa al suo posto");
    return { k, giorni: g };
  }
  return { k: resta > 0 ? attuale : null, giorni: resta };
}

// --- Telegram: il token lo incolla l'utente in un file di testo, il chat id arriva dal messaggio che manda al suo bot
const TG = "chiavi/telegram.json", TOKEN = "chiavi/token-telegram.txt";
function sistemaTelegram() {
  if (cfg.telegram === false) return "no";
  let t = {};
  try { t = leggiJson(TG); } catch {}
  const nuovo = [TOKEN, TG].map((f) => existsSync(f) && readFileSync(f, "utf8").match(/\d{6,}:[\w-]{30,}/)?.[0]).find(Boolean);
  if (t.chat_id && nuovo === t.token) return "collegato";
  if (!nuovo) {
    if (!existsSync(TOKEN)) writeFileSync(TOKEN, "Cancella questa riga, incolla qui il token di BotFather e salva.\n");
    apri(resolve(TOKEN));
    return "manca";
  }
  writeFileSync(TG, JSON.stringify({ token: nuovo }, null, 1), { mode: 0o600 }); rmSync(TOKEN, { force: true });
  const esito = spawnSync(process.execPath, ["telegram.mjs", "collega", "20"], { stdio: "inherit" }).status;
  if (esito === 3) { rmSync(TG); console.log("⚠️ Telegram rifiuta quel token: va incollato di nuovo"); return sistemaTelegram(); }
  return esito === 0 ? "collegato" : "messaggio";
}

function apri(cosa) {
  const web = cosa.startsWith("http");
  const [c, a] = WIN ? [web ? "explorer.exe" : "notepad.exe", [cosa]] : MAC ? ["open", web ? [cosa] : ["-t", cosa]] : ["xdg-open", [cosa]];
  spawn(c, a, { detached: true, stdio: "ignore" }).on("error", () => {}).unref();
}

// --- tutto quello che si può fare senza soldi veri. Ritorna quando non manca più niente
async function configura(arg) {
  if (Number(process.versions.node.split(".")[0]) < 20) errore(`serve Node.js 20 o più recente (qui c'è ${process.version})`);
  if (!existsSync("node_modules/@noble/curves")) execSync("npm ci", { stdio: "inherit" });
  if (spawnSync(process.execPath, ["test-firma.mjs"], { encoding: "utf8" }).status !== 0) errore("la firma degli ordini non corrisponde a quella di Arch: non andare avanti");
  console.log("✅ programmi, librerie e firma a posto");
  if (!existsSync("config.json")) {                 // c'è config.json = la prova è già riuscita
    console.log("⏳ prova in simulazione: prezzi veri, ordini finti (circa un minuto)...");
    provaSimulata();
    scrivi({ simulazione: true });
    console.log("✅ prova in simulazione riuscita");
  }
  if (arg.includes("--senza-telegram")) scrivi({ telegram: false });
  const manca = [], i = arg.indexOf("--chiave");
  const { k, giorni } = await sistemaChiave(i >= 0 ? resolve(arg[i + 1] ?? "") : null);
  let conto;
  if (!k) manca.push(GUIDA_FONDI, GUIDA_CHIAVE);
  else {
    if (giorni < 5) manca.push(`LA API KEY SCADE FRA ${giorni.toFixed(1)} GIORNI: SERVE NUOVA\n   ${GUIDA_CHIAVE}`);
    conto = await arch(`/v2/account?account=${k.account}`).catch((e) => { if (e.code !== "unknown_account") throw e; return { equity: 0, positions: [] }; });
    const libero = Math.min(conto.equity, conto.free_collateral ?? conto.equity) / 1e6;
    if (mio.simulazione !== false) {                // solo la prima volta: dopo, gli importi sono quelli scelti
      if (!mio.gambe && libero >= 280) {            // 280: chi deposita 300 $ ne trova qualcuno in meno
        const lato = Math.min(500, Math.round(libero / 12) * 10);   // capitale = 1,2 volte il lato, come nella tabella del PDF
        if (lato < 500) scrivi({ gambe: { "ETH-PERP": lato, "BTC-PERP": -lato }, volume_giornaliero_usd: lato * 100, sl_tp_usd: lato / 50, tetto_perdita_usd: lato * 3 / 50 });
      }
      const serve = Object.values(cfg.gambe).reduce((t, x) => t + Math.abs(x), 0) / cfg.leva;
      if ((!mio.gambe && libero < 280) || libero < serve) manca.push(`SUL CONTO PERPS CI SONO ${libero.toFixed(2)} $ LIBERI: NON BASTANO\n   ${GUIDA_FONDI}`);
    }
  }
  const tg = sistemaTelegram();
  if (tg === "manca") manca.push(GUIDA_TELEGRAM);
  if (tg === "messaggio") manca.push("TELEGRAM: apri il tuo bot (il nome è scritto qui sopra) e premi Avvia.");
  return { manca, conto, giorni, tg, k };
}
function toccaUtente(manca) {
  console.log(`\n✋ TOCCA ALL'UTENTE. Quando ha finito, rilancia: node configura.mjs\n\n${manca.map((x, n) => `${n + 1}) ${x}`).join("\n\n")}`);
  process.exit(2);
}
function riepilogo({ conto, giorni, tg }) {
  const lati = Object.entries(cfg.gambe).map(([s, x]) => `${x > 0 ? "long" : "short"} ${s} ${Math.abs(x)} $`).join(" + "), v = cfg.volume_giornaliero_usd;
  console.log(`\nRIEPILOGO
  conto Perps            ${(conto.equity / 1e6).toFixed(2)} $
  posizioni a giro       ${lati}
  volume al giorno       fino a ${v} $
  costo stimato          circa ${(v * 0.0004).toFixed(0)} $ al giorno (4 $ ogni 10.000 $, misurato dal vero su 50 giri)
  stop e take profit     ±${cfg.sl_tp_usd} $ per posizione
  tetto di perdita       ${cfg.tetto_perdita_usd} $ al giorno, poi il bot si spegne
  niente giri nuovi      dalle ${cfg.ore_ferme[0]} alle ${cfg.ore_ferme[1]}, ora italiana
  API key                valida ancora ${giorni.toFixed(0)} giorni
  Telegram               ${tg === "collegato" ? "collegato" : "no"}`);
  const aperte = conto.positions.filter((p) => p.size && p.symbol in cfg.gambe).map((p) => p.symbol);
  if (aperte.length) console.log(`⚠️ Sul conto c'è già una posizione su ${aperte.join(" e ")}: quando parte, il bot la CHIUDE. Se è dell'utente, diglielo prima.`);
}

// --- la finestra del bot e l'avvio automatico all'accesso
const PORTA = 8097;                                 // la tiene occupata avvia.mjs finché il bot è acceso
const acceso = () => new Promise((r) => { const s = connect(PORTA, "127.0.0.1", () => { s.destroy(); r(true); }).on("error", () => r(false)); });
const TERMINALI = [["ptyxis", "--"], ["gnome-terminal", "--"], ["konsole", "-e"], ["xfce4-terminal", "-x"], ["xterm", "-e"], ["x-terminal-emulator", "-e"]];
const FINESTRA = resolve(MAC ? "avvia-finestra.command" : "avvia-finestra.sh");
const AVVIO = WIN ? join(process.env.APPDATA ?? "", "Microsoft/Windows/Start Menu/Programs/Startup/bot-arch.bat")
  : MAC ? join(CASA, "Library/LaunchAgents/bot-volumi-arch.plist") : join(CASA, ".config/autostart/bot-volumi-arch.desktop");

// shortcut: riparte quando l'utente entra nel suo account, non all'accensione; per un server senza schermo serve un servizio di sistema
function preparaAvvio() {
  mkdirSync(dirname(AVVIO), { recursive: true });
  if (WIN) {
    const p = (s) => s.replaceAll("%", "%%");
    writeFileSync(AVVIO, `@echo off\r\nchcp 65001 >nul\r\nstart "Bot Arch" /d "${p(CARTELLA)}" cmd /k ""${p(process.execPath)}" avvia.mjs"\r\n`);
    return ["explorer.exe", [resolve(AVVIO)]];
  }
  const sh = (s) => `'${s.replaceAll("'", `'\\''`)}'`;
  writeFileSync(FINESTRA, `#!/bin/bash\ncd ${sh(CARTELLA)} && ${MAC ? "caffeinate -i " : ""}${sh(process.execPath)} avvia.mjs\nexec bash\n`, { mode: 0o755 });
  if (MAC) {
    const xml = FINESTRA.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
    writeFileSync(AVVIO, `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>Label</key><string>bot-volumi-arch</string><key>RunAtLoad</key><true/>` +
      `<key>ProgramArguments</key><array><string>/usr/bin/open</string><string>${xml}</string></array></dict></plist>\n`);
    return ["open", [FINESTRA]];
  }
  const [t, opz] = TERMINALI.find(([x]) => (process.env.PATH ?? "").split(delimiter).some((d) => existsSync(join(d, x)))) ?? [];
  if (!t || !(process.env.DISPLAY || process.env.WAYLAND_DISPLAY)) errore(`non trovo una finestra di terminale: lancia tu, dentro tmux o screen: bash ${sh(FINESTRA)}`);
  writeFileSync(AVVIO, `[Desktop Entry]\nType=Application\nName=Bot Arch\nExec=${t} ${opz} bash "${FINESTRA.replaceAll("%", "%%")}"\n`);
  return [t, [opz, "bash", FINESTRA]];
}
function nienteSospensione() {
  if (MAC) return true;                             // ci pensa caffeinate nella finestra del bot
  const [c, a] = WIN ? ["powercfg", ["/change", "standby-timeout-ac", "0"]] : ["gsettings", ["set", "org.gnome.settings-daemon.plugins.power", "sleep-inactive-ac-type", "nothing"]];
  return spawnSync(c, a).status === 0;
}

async function parti() {
  if (await acceso()) errore("il bot è già acceso: per riavviarlo prima node configura.mjs ferma");
  const s = await configura([]);
  // la chiave che scade fra meno di 5 giorni non blocca un riavvio; sotto 1 giorno il bot si fermerebbe da solo
  if (!s.k || s.giorni < 1 || (mio.simulazione !== false && s.manca.length)) toccaUtente(s.manca);
  riepilogo(s);
  scrivi({ simulazione: false });
  const [c, a] = preparaAvvio();
  spawn(c, a, { detached: true, stdio: "ignore" }).on("error", () => {}).unref();
  const t0 = Date.now();                            // il Terminale di un Mac lento può metterci più di 30 secondi
  while (Date.now() - t0 < 90_000 && !(await acceso())) await sleep(1000);
  if (!(await acceso())) errore(`la finestra del bot non si è aperta: aprila tu e lancia "node avvia.mjs" da ${CARTELLA}`);
  console.log(`\n✅ bot acceso nella sua finestra (${Math.round((Date.now() - t0) / 1000)} s); riparte da solo quando l'utente rientra nel computer dopo un riavvio`);
  console.log(nienteSospensione() ? "✅ il computer non va in sospensione da solo quando è collegato alla corrente" : "⚠️ sospensione non disattivata: toglila dalle impostazioni di energia del computer");
  apri(`http://localhost:${process.env.PORTA ?? 8091}`);
  if (s.manca.length) console.log(`\n⚠️ Ancora da fare:\n${s.manca.join("\n\n")}`);
}

async function ferma() {
  if (!(await acceso())) return console.log("il bot non è acceso con avvia.mjs");
  console.log("⏳ chiudo il giro in corso e fermo il bot (di solito meno di un minuto)...");
  await new Promise((r) => { const s = connect(PORTA, "127.0.0.1", () => s.write("ferma")).on("error", () => {}).on("close", r); });
  const fine = readFileSync(cfg.simulazione ? "registro-sim.log" : "registro.log", "utf8").trimEnd().split("\n").slice(-3);
  if (!fine.at(-1).includes("bot fermo, nessuna posizione aperta")) errore(`il bot è spento ma non ha scritto di aver chiuso tutto. Controlla con node bot.mjs stato. Ultime righe:\n${fine.join("\n")}`);
  console.log("✅ bot fermo, nessuna posizione aperta");
}

const [comando, ...resto] = process.argv.slice(2);
if (comando === "parti") await parti();
else if (comando === "ferma") await ferma();
else if (comando === "aggiorna") {
  await ferma();
  for (const c of ["git pull --ff-only", "npm ci"]) try { execSync(c, { stdio: "inherit" }); } catch { errore(`"${c}" non riuscito: il bot resta fermo alla versione di prima`); }
  console.log("✅ aggiornato. Ora riavvia il bot: node configura.mjs parti");
}
else if (comando === "togli-avvio") { rmSync(AVVIO, { force: true }); console.log("✅ il bot non riparte più da solo (torna con: node configura.mjs parti)"); }
else if (comando && !comando.startsWith("--")) errore(`comando sconosciuto: ${comando}`);
else {
  const s = await configura([comando, ...resto].filter(Boolean));
  if (s.manca.length) toccaUtente(s.manca);
  riepilogo(s);
  if (mio.simulazione !== false) console.log(`\n👉 Tutto pronto. Chiedi all'utente «Parto con i soldi veri?» e solo dopo il suo sì lancia: node configura.mjs parti
   Il comando apre la finestra del bot, lo fa ripartire dopo un riavvio del computer e toglie la sospensione automatica.`);
}
