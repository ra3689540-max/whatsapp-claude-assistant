// node test/try_shop.ts   (uses your Claude plan, no WhatsApp)
// Plays customer messages against shop/products.csv + shop/info.md exactly as the bot does and prints the cards.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { addTurn, parseProducts, parseShopAnswer, productsTable, shopCard, shopPrompt, type Turn } from "../shop.ts";

const HERE = join(import.meta.dirname, "..");
if (existsSync(join(HERE, ".env"))) process.loadEnvFile(join(HERE, ".env"));
const CUR = process.env.CURRENCY || "Rs";

function claudeExe(): string {
  if (process.env.CLAUDE_EXE) return process.env.CLAUDE_EXE;
  for (const dir of (process.env.PATH ?? "").split(process.platform === "win32" ? ";" : ":")) {
    const n = process.platform === "win32" ? "claude.exe" : "claude";
    if (dir && existsSync(join(dir, n))) return join(dir, n);
  }
  const found: string[] = [];
  const walk = (d: string, depth: number) => {
    if (depth > 5 || !existsSync(d)) return;
    for (const n of readdirSync(d)) { const p = join(d, n); if (n === "claude.exe") found.push(p); else if (statSync(p).isDirectory()) walk(p, depth + 1); }
  };
  walk(join(process.env.LOCALAPPDATA ?? "", "Claude-Data"), 0);
  found.sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs);
  return found.at(-1) ?? "claude";
}
const CLAUDE = claudeExe();
const ask = (prompt: string): Promise<string> => new Promise((resolve, reject) => {
  const cwd = join(HERE, ".claude_empty"); mkdirSync(cwd, { recursive: true });
  const env = process.env.CLAUDE_CODE_OAUTH_TOKEN ? { ...process.env } : process.env;
  const child = execFile(CLAUDE, ["--model", process.env.CLAUDE_MODEL || "sonnet", "-p", prompt, "--tools", "", "--output-format", "text",
    "--no-session-persistence"], { cwd, timeout: 120_000, windowsHide: true, env }, (e, out) => {
    if (/Not logged in/i.test(out ?? "")) { console.error("Claude Code is not logged in (run claude setup-token)."); process.exit(1); }
    return e ? reject(new Error((out || String(e)).slice(0, 300))) : resolve(out.trim());
  });
  child.stdin?.end();
});

const products = productsTable(parseProducts(readFileSync(join(HERE, "shop", "products.csv"), "utf8")), CUR);
const info = readFileSync(join(HERE, "shop", "info.md"), "utf8");
const shopName = process.env.SHOP_NAME || "Urban Threads Co.";

// [customer, message, voice?, reply-from-shop to remember afterwards (simulates the owner's "send")]
const chats: Record<string, Turn[]> = {};
const steps: [string, string, boolean][] = [
  ["Hamza", "bhai blue hoodie medium mein hai? kitne ki hai", true],
  ["Bilal", "white tee medium kitne ki hai?", false],
  ["Sana", "assalam o alaikum, bhai black hoodie large mein hai? aur delivery kitne din mein hogi Lahore mein", true],
  ["Ayesha", "blue hoodie large chahiye", false],
  ["Ayesha", "ok black L bhej do. Ayesha, House 12 Gulberg III Lahore, COD", false],
  ["Usman", "kya aap wholesale rate doge 50 pieces pe?", false],
  ["Fahad", "yaar kal cricket khelne chalein? 5 baje", false],
];
let id = 1;
for (const [who, msg, voice] of steps) {
  const t0 = Date.now();
  const history = chats[who] ?? [];
  const a = parseShopAnswer(await ask(shopPrompt({ customer: who, message: msg, voice, history, products, info, shopName, lang: "roman-urdu", cur: CUR })));
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\n=== ${who}${voice ? " (voice)" : ""}: "${msg}"  -> ${a.type} in ${secs}s`);
  if (a.type === "personal") { console.log("   (left alone: not for the shop)"); continue; }
  console.log(shopCard(id++, who, msg, voice, a, "roman-urdu", CUR).replace(/^/gm, "   "));
  addTurn(chats, who, { who: "customer", text: msg, at: Date.now() });
  if (a.reply) addTurn(chats, who, { who: "shop", text: a.reply, at: Date.now() });     // as if you typed "send"
}
