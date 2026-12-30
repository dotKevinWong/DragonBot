import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Runs railway.json's start command through a shell, as the host does, with a stand-in for the bot: a TypeScript file
// that reports its process and exits on SIGTERM.

const BOT = fileURLToPath(new URL("../..", import.meta.url));
const { deploy } = JSON.parse(readFileSync(join(BOT, "../../railway.json"), "utf8"));
const STAND_IN = `
import path from "node:path";
import { fileURLToPath } from "node:url";
const envFile: string = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../.env");
process.on("SIGTERM", () => { console.log("got SIGTERM"); process.exit(0); });
setTimeout(() => process.exit(9), 3_000);
console.log(JSON.stringify({ pid: process.pid, cwd: process.cwd(), envFile, inherited: process.env.STAND_IN }));
`;

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "start-command-")));
  mkdirSync(join(root, "apps/bot/src"), { recursive: true });
  writeFileSync(join(root, "apps/bot/package.json"), '{"type":"module"}');
  writeFileSync(join(root, "apps/bot/src/index.ts"), STAND_IN);
  symlinkSync(join(BOT, "node_modules"), join(root, "apps/bot/node_modules"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("railway.json start command", () => {
  it("replaces the shell with Node, so SIGTERM reaches the bot, and runs it in apps/bot", async () => {
    const shell = spawn("/bin/sh", ["-c", deploy.startCommand], { cwd: root, env: { ...process.env, STAND_IN: "yes" } });
    let out = "";
    let started: { pid: number } | undefined;
    const exit = await new Promise((resolve) => {
      shell.stderr.on("data", (d) => (out += d));
      shell.stdout.on("data", (d) => {
        out += d;
        if (started || !out.includes("\n")) return;
        started = JSON.parse(out.split("\n")[0]!);
        shell.kill("SIGTERM"); // to the shell's process, the only one the host signals
      });
      shell.on("close", (code, signal) => resolve({ code, signal }));
    });
    expect(started).toEqual({ pid: shell.pid, cwd: join(root, "apps/bot"), envFile: join(root, ".env"), inherited: "yes" });
    expect(out).toContain("got SIGTERM");
    expect(exit).toEqual({ code: 0, signal: null });
  });

  it("leaves more time to stop than the bot's own 8-second shutdown deadline", () => {
    expect(deploy.drainingSeconds).toBeGreaterThan(8);
  });
});
