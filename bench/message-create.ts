/**
 * messageCreate, the path every message in every server takes: settings cache, honeypot, late-message check,
 * repeated-message check, intro gate, XP. Runs the real handler and services on fake Discord objects.
 * Authors post often, so in the "XP only" row about 80% of messages stop at the XP cooldown.
 *
 * Run from the repo root:  apps/bot/node_modules/.bin/tsx bench/message-create.ts
 */
import type { GuildRow } from "@dragonbot/db";
import event from "../apps/bot/src/events/message-create.js";
import { GuildService } from "../apps/bot/src/services/guild.service.js";
import { HoneypotService } from "../apps/bot/src/services/honeypot.service.js";
import { RepeatSpamService, compareKey } from "../apps/bot/src/services/repeat-spam.service.js";
import { XpService } from "../apps/bot/src/services/xp.service.js";
import { validateIntroduction } from "../apps/bot/src/utils/intro-validator.js";
import { bench, botRequire, id, report, seeded } from "./harness.js";

const { Collection, PermissionsBitField } = botRequire("discord.js");
const rnd = seeded(1);
Math.random = seeded(2); // randomXp
const GUILD = id(1, 1);
const MESSAGES = 5000;
const AUTHORS = 1000;
const noop = (): void => {};
const logger = { info: noop, warn: noop, error: noop, debug: noop, fatal: noop, child: () => logger } as never;

const WORDS = "the a study group meets tonight at library for calc exam who wants food dragon coop cycle anyone know when registration opens for winter term math professor is really good lol yes no maybe https://drexel.edu/schedule <:dragon:123456789012345678> 🎉".split(" ");
/** Chat-like lengths: mostly 1 to 12 words, one in ten up to 80. */
function text(): string {
  const n = rnd() < 0.1 ? 13 + Math.floor(rnd() * 68) : 1 + Math.floor(rnd() * 12);
  return Array.from({ length: n }, () => WORDS[Math.floor(rnd() * WORDS.length)]).join(" ");
}

const settings = (over: Partial<GuildRow>): GuildRow =>
  ({
    guildId: GUILD, isHoneypotEnabled: false, honeypotChannelId: null, honeypotWarningChannelId: null, honeypotWarningMessageId: null,
    isRepeatSpamEnabled: false, repeatSpamChannelCount: 3, repeatSpamMatchMode: "ignore_case", verificationRoleId: id(3, 1),
    isIntroGateEnabled: false, introChannelId: null, introRoleId: null, introMinChars: 24, introMinWords: 5, introMinSubstantiveWords: 3,
    introUniqueWordRatio: 50, introMaxRepeatedCharPct: 50, isXpEnabled: true, xpMin: 15, xpMax: 25, xpCooldownSeconds: 60,
    xpLevelupChannelId: null, xpExcludedChannelIds: [], xpExcludedRoleIds: [], ...over,
  }) as unknown as GuildRow;

const channel = { isTextBased: () => true, send: async () => undefined };
const guild = { id: GUILD, systemChannelId: null, channels: { fetch: async () => channel }, members: { fetch: async () => members[0] } };
const members = Array.from({ length: AUTHORS }, () => ({
  permissions: new PermissionsBitField([]),
  roles: { cache: new Collection([[id(3, 9), {}]]) },
}));
const corpus = Array.from({ length: MESSAGES }, (_, i) => {
  const a = Math.floor(rnd() * AUTHORS);
  const channelId = id(4, Math.floor(rnd() * 40));
  return {
    id: id(5, i), content: text(), guildId: GUILD, guild, channelId, channel: { id: channelId }, system: false, webhookId: null,
    createdTimestamp: Date.now(), author: { id: id(2, a), bot: false, displayName: "x" }, member: members[a], inGuild: () => true,
  };
});

async function context(row: GuildRow) {
  const guildService = new GuildService({ findAll: async () => [row], findByGuildId: async () => row } as never);
  await guildService.hydrateAll();
  const xp = new XpService(
    { findAll: async () => Array.from({ length: AUTHORS }, (_, i) => ({ guildId: GUILD, discordId: id(2, i), totalXp: 5000, level: 8, messageCount: 1, xpMessageCount: 1, lastMessageAt: null })) } as never,
    logger,
  );
  await xp.hydrate();
  return { logger, services: { guild: guildService, xp, honeypot: new HoneypotService(), repeatSpam: new RepeatSpamService() } } as never;
}
const run = async (ctx: never): Promise<void> => {
  for (const m of corpus) await event.execute(m as never, ctx);
};
const perMessage = { ops: MESSAGES, unit: "us" as const, runs: 20, warmup: 8 };

const honeypotOn = { isHoneypotEnabled: true, honeypotChannelId: id(4, 999), honeypotWarningChannelId: id(4, 999), honeypotWarningMessageId: id(5, 0) };
const configs: [string, Partial<GuildRow>][] = [
  ["handler: XP off", { isXpEnabled: false }],
  ["handler: XP only", {}],
  ["handler: XP + honeypot + repeat check (ignore_case)", { ...honeypotOn, isRepeatSpamEnabled: true }],
  ["handler: XP + honeypot + repeat check (similar)", { ...honeypotOn, isRepeatSpamEnabled: true, repeatSpamMatchMode: "similar" }],
];
// Reference floor: awaiting an async function that does one Map lookup and one increment per message
const floorMap = new Map(corpus.map((m) => [m.author.id, { n: 0 }]));
const floor = async (m: (typeof corpus)[number]): Promise<void> => { floorMap.get(m.author.id)!.n++; };
await bench("FLOOR: await + Map lookup + increment", async () => { for (const m of corpus) await floor(m); }, perMessage);
for (const [name, over] of configs) {
  await bench(name, run, { ...perMessage, setup: () => context(settings(over)) });
}

for (const mode of ["exact", "ignore_case", "similar"] as const) {
  await bench(`compareKey ${mode}`, () => { for (const m of corpus) compareKey(m.content, mode); }, perMessage);
}
const intro = { minChars: 24, minWords: 5, minSubstantiveWords: 3, uniqueWordRatio: 50, maxRepeatedCharPct: 50 };
await bench("validateIntroduction", () => { for (const m of corpus) validateIntroduction(m.content, intro); }, perMessage);

// Worst case: 4000-character posts (Nitro's limit), "similar", from an account with 25 tracked messages of the same size
const long = (n: number): string => Array.from({ length: 800 }, (_, i) => `w${(i * 7 + n) % 9999}`).join(" ").slice(0, 4000);
const longKeys = Array.from({ length: 25 }, (_, n) => compareKey(long(n), "similar")!);
const probe = long(3);
await bench("WORST: one 4000-char post, similar, 25 tracked", (svc: RepeatSpamService) => {
  svc.track("g", "u", { channelId: "z", messageId: "z" }, compareKey(probe, "similar")!, 11, 1);
}, {
  unit: "us", runs: 200, warmup: 50,
  setup: () => {
    const svc = new RepeatSpamService();
    longKeys.forEach((k, i) => svc.track("g", "u", { channelId: String(i % 9), messageId: String(i) }, k, 11, 1));
    return svc;
  },
});
for (const [name, content] of [["'<:' repeated", "<:".repeat(2000)], ["'<:aaaa…'", `<:${"a".repeat(3998)}`], ["spaces", ` ${" ".repeat(3997)}a`], ["'http://' repeated", "http://".repeat(571)]] as const) {
  await bench(`WORST: compareKey on 4000 chars of ${name}`, () => compareKey(content, "similar"), { unit: "us", runs: 100, warmup: 20 });
}
report("messageCreate, per message");
process.exit(0);
