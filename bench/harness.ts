/**
 * Shared helpers for the bench/ scripts: seeded random numbers, warm-up, repeated runs and a results table.
 * Min, median and p95 are wall time; "cpu median" is the steadier figure on a busy machine.
 * Not runnable on its own. No network, no database, no .env.
 */
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** Resolves packages the bot depends on (discord.js, drizzle-orm), which the repo root doesn't have. */
export const botRequire = createRequire(path.join(ROOT, "apps/bot/package.json"));

/** mulberry32: a small seeded generator, so every run sees the same inputs. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** An 18-digit snowflake-shaped ID, unique per (kind, n). */
export const id = (kind: number, n: number): string => `${kind}${String(n).padStart(17, "0")}`;

export interface Result {
  name: string;
  unit: string;
  min: number;
  median: number;
  p95: number;
  /** Median absolute deviation over the median: the noise between runs. */
  noisePct: number;
  /** Median CPU time (user + system). Preemption by other processes inflates wall time but hardly touches this. */
  cpuMedian?: number;
}

const results: Result[] = [];
const quantile = (sorted: number[], q: number): number => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)]!;

export function record(name: string, samples: number[], unit: string, cpu?: number[]): Result {
  const s = [...samples].sort((a, b) => a - b);
  const median = quantile(s, 0.5);
  const dev = s.map((x) => Math.abs(x - median)).sort((a, b) => a - b);
  const r = { name, unit, min: s[0]!, median, p95: quantile(s, 0.95), noisePct: median ? (quantile(dev, 0.5) / median) * 100 : 0,
    ...(cpu && { cpuMedian: quantile([...cpu].sort((a, b) => a - b), 0.5) }) };
  results.push(r);
  return r;
}

/**
 * Times `fn` `runs` times after `warmup` untimed calls and records time per operation (`ops` operations per call).
 * `setup` runs untimed before every call.
 */
export async function bench<T>(
  name: string,
  fn: (input: T) => unknown,
  opts: { runs?: number; warmup?: number; ops?: number; unit?: "ms" | "us"; setup?: () => T | Promise<T> } = {},
): Promise<Result> {
  const { runs = 30, warmup = 5, ops = 1, unit = "ms", setup } = opts;
  const samples: number[] = [];
  const cpu: number[] = [];
  const scale = (unit === "us" ? 1000 : 1) / ops;
  for (let i = 0; i < warmup + runs; i++) {
    const input = (await setup?.()) as T;
    const c0 = process.cpuUsage();
    const t0 = performance.now();
    const out = fn(input);
    if (out instanceof Promise) await out;
    const ms = performance.now() - t0;
    const c = process.cpuUsage(c0);
    if (i < warmup) continue;
    samples.push(ms * scale);
    cpu.push(((c.user + c.system) / 1000) * scale);
  }
  return record(name, samples, unit, cpu);
}

export function report(title: string): void {
  const f = (x: number): string => (x >= 100 ? x.toFixed(0) : x >= 1 ? x.toFixed(2) : x.toFixed(4));
  console.log(`\n${title}`);
  console.log(
    `${os.cpus()[0]?.model}, ${os.cpus().length} cores, node ${process.version}, load average ${os.loadavg().map((l) => l.toFixed(0)).join("/")}`,
  );
  console.table(
    results.map((r) => ({ name: r.name, unit: r.unit, min: f(r.min), median: f(r.median), p95: f(r.p95), "cpu median": r.cpuMedian === undefined ? "" : f(r.cpuMedian), "noise ±%": r.noisePct.toFixed(0) })),
  );
}
