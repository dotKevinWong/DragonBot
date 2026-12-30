import type { MessageMentionOptions } from "discord.js";

// Mentions ping nobody unless a message says otherwise (`allowedMentions` in client.ts). These are the exceptions.
// None of them allows @everyone or @here.

/** For a message that a server's staff wrote whole: every role and user they mention pings. */
export const ROLE_AND_USER_MENTIONS: MessageMentionOptions = { parse: ["roles", "users"] };

/** Discord's most IDs of one kind per message. */
const MAX_IDS = 100;

const idsIn = (text: string, mention: RegExp): string[] => [...text.matchAll(mention)].map((match) => match[1]!);

/**
 * For a message made from a template that staff wrote: the roles and users the template itself mentions ping, and so do
 * `userIds`, the members the message is about. Mentions in the text put into its placeholders don't.
 */
export function templateMentions(template: string | null, userIds: string[] = []): MessageMentionOptions {
  const text = template ?? "";
  return {
    parse: [],
    roles: [...new Set(idsIn(text, /<@&(\d+)>/g))].slice(0, MAX_IDS),
    users: [...new Set([...userIds, ...idsIn(text, /<@!?(\d+)>/g)])].slice(0, MAX_IDS),
  };
}
