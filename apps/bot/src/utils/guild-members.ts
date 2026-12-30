import type { Collection, Guild, GuildMember } from "discord.js";

/** How long a finished fetch counts as complete, whatever the counts say. Discord allows one full request per 30 seconds. */
const RECENT_MS = 60_000;

const inFlight = new WeakMap<Guild, Promise<void>>();
const fetchedAt = new WeakMap<Guild, number>();

/**
 * All members of a server. The GuildMembers intent keeps the cache up to date, so members are requested from Discord
 * only while the cache isn't complete, as after a restart. Callers at the same time share one request.
 */
export async function getAllMembers(guild: Guild): Promise<Collection<string, GuildMember>> {
  const isComplete =
    guild.members.cache.size >= guild.memberCount || Date.now() - (fetchedAt.get(guild) ?? -Infinity) < RECENT_MS;
  if (!isComplete) {
    let request = inFlight.get(guild);
    if (!request) {
      request = guild.members
        .fetch()
        .then(() => void fetchedAt.set(guild, Date.now()))
        .finally(() => inFlight.delete(guild));
      inFlight.set(guild, request);
    }
    await request;
  }
  return guild.members.cache;
}
