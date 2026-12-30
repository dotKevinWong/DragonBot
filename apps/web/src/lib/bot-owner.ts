import { env } from "./env";

/** Whether this Discord user runs the bot itself (BOT_OWNER_IDS). A role in a server never counts, and unset means nobody. */
export function isBotOwner(discordId: string): boolean {
  return env.BOT_OWNER_IDS?.includes(discordId) ?? false;
}
