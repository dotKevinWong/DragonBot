/**
 * guild.members.fetch() with no arguments, as /membercount and /next-birthdays call it while the member cache isn't complete: the CPU to turn
 * the gateway's member chunks into cached GuildMembers, and the memory they keep. Real discord.js, fake gateway.
 * Then /membercount's two filter passes, and the same counts read from an already complete cache.
 *
 * Run from the repo root:  apps/bot/node_modules/.bin/tsx bench/members-fetch.ts
 */
import v8 from "node:v8";
import { runInNewContext } from "node:vm";
import { bench, botRequire, id, record, report, seeded } from "./harness.js";

v8.setFlagsFromString("--expose-gc");
const gc = runInNewContext("gc") as () => void;
const { Client } = botRequire("discord.js");
const onChunk = botRequire("./node_modules/discord.js/src/client/websocket/handlers/GUILD_MEMBERS_CHUNK.js");
const GUILD = id(1, 1);
const ROLE = id(3, 1);

/** Member chunks of 1000, as strings: each run parses its own copy, as the gateway client does. */
function chunkFrames(members: number): string[] {
  const rnd = seeded(5);
  const total = Math.ceil(members / 1000);
  return Array.from({ length: total }, (_, c) =>
    JSON.stringify({
      guild_id: GUILD, chunk_index: c, chunk_count: total,
      members: Array.from({ length: Math.min(1000, members - c * 1000) }, (_, i) => {
        const n = c * 1000 + i;
        return {
          user: { id: id(2, n), username: `student${n}`, global_name: `Student ${n}`, discriminator: "0", avatar: "a".repeat(32), bot: n % 500 === 0, public_flags: 0 },
          roles: rnd() < 0.6 ? [ROLE, id(3, 2)] : [id(3, 2)], nick: null, avatar: null, joined_at: "2025-09-01T12:00:00.000000+00:00",
          premium_since: null, deaf: false, mute: false, pending: false, flags: 0, communication_disabled_until: null,
        };
      }),
    }));
}
/** A client whose gateway answers a member request with `frames`. */
function fakeGuild(frames: string[]) {
  const client = new Client({ intents: [] });
  const role = (r: string) => ({ id: r, name: r, permissions: "0", position: 1, color: 0, colors: { primary_color: 0 }, hoist: false, managed: false, mentionable: false, flags: 0 });
  const guild = client.guilds._add({ id: GUILD, name: "g", owner_id: id(2, 0), member_count: 1, roles: [role(GUILD), role(ROLE), role(id(3, 2))], channels: [], members: [], emojis: [], stickers: [], features: [] });
  Object.defineProperty(guild, "shard", {
    value: { send: (p: { d: { nonce: string } }) => { for (const f of frames) onChunk(client, { d: { ...JSON.parse(f), nonce: p.d.nonce } }); } },
  });
  return guild;
}

for (const members of [10_000, 50_000]) {
  const frames = chunkFrames(members);
  const k = `${members / 1000}k`;
  console.log(`${k} members: 1 gateway request, ${frames.length} chunks, ${(frames.join("").length / 1e6).toFixed(1)} MB of JSON per call`);
  gc();
  const before = process.memoryUsage().heapUsed;
  const kept = fakeGuild(frames);
  await kept.members.fetch();
  gc();
  const heap = (process.memoryUsage().heapUsed - before) / 1e6;
  record(`${k} heap kept by the member cache`, [heap], "MB");

  await bench(`${k} members.fetch(), cold cache`, (g: typeof kept) => g.members.fetch(), { runs: 10, warmup: 3, setup: () => fakeGuild(frames) });
  await bench(`${k} members.fetch(), cache already full`, () => kept.members.fetch(), { runs: 10, warmup: 3 });
  await bench(`${k} FLOOR: JSON.parse of the chunks`, () => frames.map((f) => JSON.parse(f)), { runs: 10, warmup: 3 });
  type Member = { user: { bot: boolean }; roles: { cache: Map<string, unknown> } };
  await bench(`${k} /membercount's two filters`, () => [
    kept.members.cache.filter((m: Member) => m.user.bot).size,
    kept.members.cache.filter((m: Member) => m.roles.cache.has(ROLE)).size,
  ], { runs: 10, warmup: 3 });
  await bench(`${k} FLOOR filters: one pass, no roles.cache`, () => {
    let bots = 0, verified = 0;
    for (const m of kept.members.cache.values()) { if (m.user.bot) bots++; if (m._roles.includes(ROLE)) verified++; }
    return [bots, verified];
  }, { runs: 10, warmup: 3 });
}
report("Full member fetch");
process.exit(0);
