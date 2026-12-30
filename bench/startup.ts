/**
 * Bot process start: how long Node and tsx take to load the module graph before the bot can log in. The database reads
 * and Discord calls after that are counted in the header of the output, not timed.
 * Earlier runs fill tsx's compile cache, so a fresh container starts slower than this.
 *
 * Run from the repo root:  apps/bot/node_modules/.bin/tsx bench/startup.ts
 */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { ROOT, record, report } from "./harness.js";

const bot = path.join(ROOT, "apps/bot");
const files = ["commands", "events"].flatMap((d) => readdirSync(path.join(bot, "src", d)).map((f) => `./src/${d}/${f}`));
const graph = ["./src/bootstrap/services.ts", "./src/bootstrap/startup.ts", "./src/config.ts", "./src/loader.ts", ...files];
const load = (list: string[]): string => `for (const f of ${JSON.stringify(list)}) await import(new URL(f, "file://${bot}/").href)`;

/** Node's own start is included in every row; the FLOOR row is that alone. */
const cases: [string, string[]][] = [
  ["FLOOR: node with an empty module", ["-e", ""]],
  ["node + tsx, nothing imported", ["--import", "tsx/esm", "--input-type=module", "-e", ""]],
  ["whole bot (index.ts's imports, 19 commands, 11 events)", ["--import", "tsx/esm", "--input-type=module", "-e", load(graph)]],
  ...["@dragonbot/db", "discord.js"].map((p): [string, string[]] => [
    `node + tsx + ${p}`, ["--import", "tsx/esm", "--input-type=module", "-e", `await import("${p}")`],
  ]),
];
const RUNS = 10;
for (const [name, args] of cases) {
  const wall: number[] = [], cpu: number[] = [];
  for (let i = 0; i < RUNS + 1; i++) {
    const t0 = performance.now();
    const r = spawnSync(process.execPath, args.map((a, j) => (args[j - 1] === "-e" ? `${a};process.stdout.write(JSON.stringify(process.cpuUsage()));process.exit(0)` : a)), { cwd: bot, encoding: "utf8", env: { PATH: process.env.PATH, HOME: process.env.HOME } });
    const ms = performance.now() - t0;
    if (r.status !== 0) throw new Error(r.stderr.slice(0, 800));
    if (i === 0) continue; // warm-up: fills tsx's transpile cache and the file cache
    const u = JSON.parse(r.stdout.slice(r.stdout.lastIndexOf("{"))) as { user: number; system: number };
    wall.push(ms); cpu.push((u.user + u.system) / 1000);
  }
  record(name, wall, "ms", cpu);
}
console.log("After loading, startup makes 1 Discord REST call (register commands), the login, then 3 database reads in sequence");
console.log("(guilds, user_xp, scheduled_messages) before the webhook server starts.");
report("Bot startup, per process");
