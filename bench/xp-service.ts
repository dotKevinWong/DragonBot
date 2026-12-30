/**
 * XpService at 10k and 50k members per server: /rank, /leaderboard, startup hydrate, the 4-hour flush.
 * The flush uses the real XpRepository and Drizzle's SQL builder over a fake driver, so it measures CPU and event-loop
 * stalls and counts round trips and rows; real time is those round trips times the database's latency.
 *
 * Run from the repo root:  apps/bot/node_modules/.bin/tsx bench/xp-service.ts
 */
import { XpRepository } from "../apps/bot/src/repositories/xp.repository.js";
import { XpService } from "../apps/bot/src/services/xp.service.js";
import { bench, botRequire, id, record, report, seeded } from "./harness.js";

const { drizzle } = botRequire("drizzle-orm/pg-proxy");
Math.random = seeded(2);
const noop = (): void => {};
const logger = { info: noop, warn: noop, error: noop, debug: noop } as never;
const GUILD = id(1, 1);

function rows(members: number) {
  const rnd = seeded(7);
  return Array.from({ length: members }, (_, i) => {
    const totalXp = Math.floor(200_000 * rnd() ** 4); // most members have little XP, a few have a lot
    return { guildId: GUILD, discordId: id(2, i), totalXp, level: 1, messageCount: 10, xpMessageCount: 5, lastMessageAt: null };
  });
}
async function service(data: ReturnType<typeof rows>, repo: object = {}): Promise<XpService> {
  const xp = new XpService(Object.assign(repo, { findAll: async () => data }) as never, logger);
  await xp.hydrate();
  return xp;
}

/** The best known bound for a top-k read: one pass with a k-sized min-heap, O(n log k), against the sort's O(n log n). */
function topK(xp: XpService, k: number): number[] {
  const heap: number[] = [];
  for (const e of (xp as unknown as { byGuild: Map<string, Map<string, { totalXp: number }>> }).byGuild.get(GUILD)!.values()) {
    const v = e.totalXp;
    if (heap.length === k && v <= heap[0]!) continue;
    let i = 0;
    if (heap.length < k) {
      i = heap.push(v) - 1;
      while (i > 0 && heap[(i - 1) >> 1]! > v) { heap[i] = heap[(i - 1) >> 1]!; i = (i - 1) >> 1; }
    } else {
      for (let c = 1; c < k; c = 2 * i + 1) {
        if (c + 1 < k && heap[c + 1]! < heap[c]!) c++;
        if (heap[c]! >= v) break;
        heap[i] = heap[c]!; i = c;
      }
    }
    heap[i] = v;
  }
  return heap.sort((a, b) => b - a);
}

for (const members of [10_000, 50_000]) {
  const data = rows(members);
  const xp = await service(data);
  const k = `${members / 1000}k`;
  const target = id(2, members >> 1);
  const values = Float64Array.from(data, (r) => r.totalXp);

  const top = xp.getLeaderboard(GUILD, 100).map((e) => e.totalXp);
  if (JSON.stringify(top) !== JSON.stringify(topK(xp, 100))) throw new Error("topK differs from getLeaderboard");

  await bench(`${k} getRank`, () => xp.getRank(GUILD, target));
  await bench(`${k} FLOOR getRank: count over a typed array`, () => { let n = 0; for (const v of values) if (v > 500) n++; return n; });
  await bench(`${k} getLeaderboard(100)`, () => xp.getLeaderboard(GUILD, 100));
  await bench(`${k} FLOOR getLeaderboard: one-pass top-100 heap`, () => topK(xp, 100));
  await bench(`${k} hydrate`, () => service(data), { runs: 15 });

  for (const dirty of [1000, 10_000]) {
    let trips = 0, sent = 0, bytes = 0, params = 0;
    const gaps: number[] = [];
    await bench(`${k} flush, ${dirty} changed`, (x: XpService) => x.flush(), {
      runs: 12,
      warmup: 3,
      setup: async () => {
        trips = 0; sent = 0; bytes = 0; params = 0;
        let last = 0;
        const db = drizzle(async (sql: string, p: unknown[]) => {
          gaps.push(performance.now() - last);
          trips++; params += p.length; sent += p.length / 8; bytes += sql.length + JSON.stringify(p).length;
          await new Promise((r) => setImmediate(r));
          last = performance.now();
          // Answers RETURNING guild_id, discord_id as if every row was written. A row has 8 parameters, those two first;
          // the level thresholds come after the rows
          return { rows: Array.from({ length: Math.floor(p.length / 8) }, (_, i) => p.slice(i * 8, i * 8 + 2)) };
        });
        const fresh = await service(data, new XpRepository(db));
        for (let i = 0; i < dirty; i++) fresh.processMessage(GUILD, id(2, i), { xpMin: 15, xpMax: 25, xpCooldownSeconds: 60 });
        last = performance.now();
        return fresh;
      },
    });
    record(`${k} flush, ${dirty} changed: event-loop block per batch`, gaps, "ms");
    console.log(`${k} members, ${dirty} changed: ${trips} sequential round trips, ${params} params, ${(bytes / 1e6).toFixed(1)} MB sent; ` +
      `fits the 3 s left of the shutdown deadline (8 s minus a 5 s drain) only below ${(3000 / trips).toFixed(0)} ms per batch`);
  }
}
report("XpService");
