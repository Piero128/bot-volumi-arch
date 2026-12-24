// Prova configura.mjs, avvia.mjs e la fermata contro un finto Arch su questo computer: nessun ordine e nessuna chiave veri.
// Uso: node test-configura.mjs     (circa 20 secondi; a bot spento, perché usa la stessa porta)
import assert from "node:assert";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const SEGRETO = "11".repeat(32), conti = {}, scritture = [], base = mkdtempSync(join(tmpdir(), "prova è (1) "));   // spazi, accenti e parentesi nel percorso apposta
const LINUX = process.platform === "linux", MAC = process.platform === "darwin";
const MAC_VERO = MAC && !process.env.FINESTRA_FINTA;   // sui Mac Intel con macOS 26 di GitHub il Terminale di Apple resta bloccato anche con un file banale
const mk = (market, symbol, p) => ({ market, symbol, bid: p - 1, ask: p + 1, mark_price: p, lots_per_unit: 10000, max_order_lots: 1e7, taker_fee_ppm: 200 });
const arch = createServer((q, r) => {
  const u = new URL(q.url, "http://x"), c = conti[u.searchParams.get("account")];
  if (q.method === "POST") scritture.push(u.pathname);
  const j = { "/v2/info": { exchange: "22".repeat(32) }, "/health": { status: "ok" }, "/v2/markets": [mk(0, "BTC-PERP", 50000), mk(1, "ETH-PERP", 150000)],
    "/v2/account": c && { equity: c.usd * 1e6, free_collateral: c.usd * 1e6, funding_received: 0, positions: c.posizioni ?? [], orders: [] },
    "/v2/api-keys": { keys: Object.entries(c?.chiavi ?? {}).map(([public_key, g]) => ({ public_key, expired: g <= 0, valid_until_ms: Date.now() + g * 864e5 })) },
    "/v2/fills": [], "/v2/account/stats": { days: [] }, "/v2/leverage": {} }[u.pathname];
  r.writeHead(j ? 200 : 404, { "content-type": "application/json" }).end(JSON.stringify(j ?? { error: "unknown_account" }));
});
await new Promise((r) => arch.listen(0, "127.0.0.1", r));

// una copia del bot e una casa finta per ogni caso
function caso(n, usd, chiavi = {}, altro = {}) {
  const casa = join(base, `caso ${n}`), bot = join(casa, "bot"), account = String(n).repeat(64);
  conti[account] = { usd, chiavi, ...altro };
  mkdirSync(join(casa, "Downloads"), { recursive: true }); mkdirSync(join(casa, "bin"));
  cpSync(import.meta.dirname, bot, { recursive: true, filter: (f) => !/[\\/](\.git|chiavi|config\.json|stato.*|registro.*|fills.*)$/.test(f) });
  mkdirSync(join(bot, "chiavi"));
  const config = (x) => writeFileSync(join(bot, "config.json"), JSON.stringify({ simulazione: true, rete: `http://127.0.0.1:${arch.address().port}`, ore_ferme: [0, 24], ...x }));
  config();
  for (const c of ["xdg-open", "gsettings"]) writeFileSync(join(casa, "bin", c), "#!/bin/sh\n", { mode: 0o755 });
  writeFileSync(join(casa, "bin", "ptyxis"), `#!/bin/bash\nshift\necho $$ > "$HOME/finestra.pid"\nexec script -qfc "$(printf '%q ' "$@")" /dev/null </dev/null\n`, { mode: 0o755 });   // terminale finto
  if (MAC && !MAC_VERO) writeFileSync(join(casa, "bin", "open"), `#!/bin/bash\n[[ "$1" == *.command ]] && exec bash "$1" </dev/null >/dev/null 2>&1\nexit 0\n`, { mode: 0o755 });
  const env = { ...process.env, HOME: casa, USERPROFILE: casa, APPDATA: casa, PORTA: "18091", DISPLAY: ":99", XDG_CONFIG_HOME: join(casa, ".config"), PATH: join(casa, "bin") + delimiter + process.env.PATH };
  const chiave = (dove, publicKey) => writeFileSync(join(casa, dove), JSON.stringify({ networkId: "mainnet", account, publicKey, secretKey: SEGRETO }));
  const lancia = (...a) => new Promise((fine) => {
    let testo = "";
    const p = spawn(process.execPath, a, { cwd: bot, env });
    p.stdout.on("data", (d) => testo += d); p.stderr.on("data", (d) => testo += d);
    p.on("close", (codice) => { assert.ok(!testo.includes(SEGRETO), "la chiave segreta è stata stampata"); fine({ codice, testo }); });
  });
  return { casa, bot, env, config, chiave, lancia, leggi: (f) => JSON.parse(readFileSync(join(bot, f), "utf8")), c: (...a) => lancia("configura.mjs", ...a) };
}
const CHIAVE = "bot/chiavi/arch-prime-api-key-mainnet.json", A = "aa".repeat(32), B = "bb".repeat(32), C = "cc".repeat(32);

try {
  await Promise.all([
    (async () => {                                  // niente chiave: tutte le guide insieme, file del token pronto
      const x = caso(1, 0), r = await x.c();
      assert.equal(r.codice, 2, r.testo);
      for (const t of ["METTERE I SOLDI", "Generate API key", "@BotFather"]) assert.ok(r.testo.includes(t), t);
      assert.ok(existsSync(join(x.bot, "chiavi/token-telegram.txt")));
      assert.equal((await x.c("parti")).codice, 2); // senza chiave non parte
      assert.equal(x.leggi("config.json").simulazione, true);
    })(),
    (async () => {                                  // 300 $: chiave spostata (non quella scaduta), importi ridotti, avviso sulla posizione già aperta
      const x = caso(2, 298, { [A]: 30, [B]: -1 }, { posizioni: [{ symbol: "ETH-PERP", market: 1, size: 5 }] });
      x.chiave("Downloads/arch.json", A); x.chiave("Downloads/scaduta.json", B); writeFileSync(join(x.casa, "Downloads/altro.json"), "[1]");
      const r = await x.c("--senza-telegram"), cfg = x.leggi("config.json");
      assert.equal(r.codice, 0, r.testo);
      assert.ok(!existsSync(join(x.casa, "Downloads/arch.json")) && existsSync(join(x.casa, "Downloads/altro.json")));
      assert.equal(JSON.parse(readFileSync(join(x.casa, CHIAVE))).publicKey, A);
      assert.deepEqual([cfg.gambe, cfg.volume_giornaliero_usd, cfg.sl_tp_usd, cfg.tetto_perdita_usd, cfg.simulazione], [{ "ETH-PERP": 250, "BTC-PERP": -250 }, 25000, 5, 15, true]);
      assert.ok(r.testo.includes("il bot la CHIUDE") && r.testo.includes("Parto con i soldi veri?"));
    })(),
    (async () => {                                  // pochi soldi: non si va avanti
      const x = caso(3, 100, { [A]: 30 }); x.chiave("Downloads/k.json", A);
      const r = await x.c("--senza-telegram");
      assert.equal(r.codice, 2); assert.ok(r.testo.includes("NON BASTANO"), r.testo);
    })(),
    (async () => {                                  // rinnovo: quella che sta per scadere viene sostituita con la nuova
      const x = caso(4, 700, { [A]: 2, [C]: 30 }); x.chiave(CHIAVE, A);
      assert.equal((await x.c("--senza-telegram")).codice, 2);
      x.chiave("Downloads/nuova.json", C);
      const r = await x.c();
      assert.equal(r.codice, 0, r.testo);
      assert.equal(JSON.parse(readFileSync(join(x.casa, CHIAVE))).publicKey, C);
      assert.equal(x.leggi("config.json").gambe, undefined);   // 700 $: importi di serie
    })(),
  ]);

  {                                                 // finestra, avvio automatico, una sola copia, fermata. Su Linux il terminale è finto, su Windows e Mac è quello vero
    const x = caso(5, 700, { [A]: 30 }); x.chiave("Downloads/k.json", A);
    const p = await x.c("--senza-telegram").then(() => x.c("parti")), auto = join(x.casa, LINUX ? ".config/autostart/bot-volumi-arch.desktop" : MAC ? "Library/LaunchAgents/bot-volumi-arch.plist" : "Microsoft/Windows/Start Menu/Programs/Startup/bot-arch.bat");
    assert.equal(p.codice, 0, p.testo);
    console.log(p.testo.match(/bot acceso.*? s\)/)?.[0]);
    assert.equal(x.leggi("config.json").simulazione, false);
    if (LINUX) assert.ok(readFileSync(auto, "utf8").includes(`Exec=ptyxis -- bash "${join(x.bot, "avvia-finestra.sh")}"`));
    assert.equal((await x.lancia("avvia.mjs")).codice, 1);     // seconda copia rifiutata
    assert.equal((await x.c("parti")).codice, 1);
    let ultimo = "";
    const attendi = async (f, s = 180) => { for (let n = 0; n < s; n++) { if (await f().catch((e) => { ultimo = `${e.message} ${e.cause?.code ?? ""}`; return false; })) return true; await new Promise((r) => setTimeout(r, 1000)); } return false; };
    const registro = () => existsSync(join(x.bot, "registro.log")) ? readFileSync(join(x.bot, "registro.log"), "utf8") : "";
    assert.ok(await attendi(async () => registro().includes("ore agitate")), "il bot non è partito: " + registro());
    // la finestra vera può non ricevere la variabile PORTA della prova: vale una delle due porte
    const dash = () => Promise.any([18091, 8091].map(async (p) => { const r = await fetch(`http://127.0.0.1:${p}/dati`); assert.ok(r.ok); return r.json(); }));
    assert.ok(await attendi(async () => (await dash()).conto.equity === 7e8), "la dashboard non risponde: " + ultimo);
    const f = await x.c("ferma"), reg = readFileSync(join(x.bot, "registro.log"), "utf8");
    assert.equal(f.codice, 0, f.testo + reg);
    assert.ok(reg.includes("ore agitate") && reg.trimEnd().endsWith("bot fermo, nessuna posizione aperta"), reg);
    assert.equal((await x.c("ferma")).testo.trim(), "il bot non è acceso con avvia.mjs");
    if (MAC_VERO) {                                 // l'avvio automatico vero: lo stesso che fa il Mac quando si entra nell'account
      const lc = (...a) => spawnSync("launchctl", a, { encoding: "utf8" }), utente = `gui/${process.getuid()}`, b = lc("bootstrap", utente, auto);
      assert.equal(b.status, 0, b.stderr);
      assert.ok(await attendi(async () => (await dash()).conto.equity === 7e8), "l'avvio automatico non apre il bot");
      assert.equal((await x.c("ferma")).codice, 0); lc("bootout", utente, auto);
    }
    await x.c("togli-avvio"); assert.ok(!existsSync(auto));
    assert.ok(scritture.length && scritture.every((s) => s === "/v2/leverage"), scritture.join());   // nessun ordine
  }
  console.log("configura OK");
} finally {
  try { process.kill(Number(readFileSync(join(base, "caso 5/finestra.pid"), "utf8")), "SIGKILL"); } catch {}   // la finestra finta resterebbe aperta, come quella vera
  arch.close(); arch.closeAllConnections();
  // su Windows la finestra vera resta aperta, come deve, e tiene occupata la sua cartella
  try { rmSync(base, { recursive: true, force: true }); } catch (e) { console.log(`cartella di prova non cancellata (${e.code}): ${base}`); }
}
