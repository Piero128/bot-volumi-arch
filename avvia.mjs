// Avvia tutto in questa finestra: il bot, la dashboard (http://localhost:8091) e, se è collegato, il bot Telegram.
// Ctrl+C una volta: il bot chiude il giro in corso e si ferma senza posizioni; dashboard e Telegram si chiudono subito.
// Uso: node avvia.mjs
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const tg = existsSync("chiavi/telegram.json") && JSON.parse(readFileSync("chiavi/telegram.json", "utf8")).chat_id;
const parti = ["bot.mjs", "dashboard.mjs", ...(tg ? ["telegram.mjs"] : [])];
for (const f of parti) spawn(process.execPath, [f], { stdio: "inherit" }).on("exit", (c) => console.log(`${f} chiuso${c ? ` (codice ${c})` : ""}`));
console.log(`avviati: ${parti.join(", ")}${tg ? "" : " (Telegram non collegato: vedi TELEGRAM.md)"}. Dashboard: http://localhost:8091`);
// Ctrl+C arriva anche ai programmi avviati qui: questo resta aperto finché non si sono chiusi tutti
process.on("SIGINT", () => {});
