// Avvia tutto in questa finestra: il bot, la dashboard (http://localhost:8091) e, se è collegato, il bot Telegram.
// Ctrl+C una volta (o node configura.mjs ferma): il bot chiude il giro in corso e si ferma senza posizioni; dashboard e Telegram si chiudono.
// Uso: node avvia.mjs
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";

const tg = existsSync("chiavi/telegram.json") && JSON.parse(readFileSync("chiavi/telegram.json", "utf8")).chat_id;
const parti = ["bot.mjs", "dashboard.mjs", ...(tg ? ["telegram.mjs"] : [])];
let fermando = false;
function ferma([bot, ...altri]) {
  if (fermando) return;
  fermando = true;
  const chiudi = () => altri.forEach((p) => p.kill());
  if (bot.exitCode !== null) return chiudi();       // il bot si era già fermato da solo (tetto di perdita, errore)
  bot.on("exit", chiudi).send("ferma");
}

// Questa porta resta occupata finché il bot è acceso: impedisce due copie insieme e riceve "ferma" da configura.mjs
const processi = [];
const porta = createServer((s) => { s.unref(); s.on("error", () => {}).on("data", (d) => { if (String(d) === "ferma") ferma(processi); }); });
porta.on("error", (e) => { console.log(e.code === "EADDRINUSE" ? "il bot è già acceso in un'altra finestra: non ne avvio un secondo" : e.message); process.exit(1); });
porta.listen(8097, "127.0.0.1", () => {
  porta.unref();
  for (const f of parti) processi.push(spawn(process.execPath, [f], { stdio: ["inherit", "inherit", "inherit", ...(f === "bot.mjs" ? ["ipc"] : [])] })
    .on("exit", (c) => console.log(`${f} chiuso${c ? ` (codice ${c})` : ""}`)));
  console.log(`avviati: ${parti.join(", ")}${tg ? "" : " (Telegram non collegato: vedi TELEGRAM.md)"}. Dashboard: http://localhost:8091`);
});
// Ctrl+C arriva anche ai programmi avviati qui: questo resta aperto finché non si sono chiusi tutti
process.on("SIGINT", () => {});
