// Text lengths that both the routes and the forms check, and the forms' note on pings. No imports, so pages can use it without zod.

/** The most Discord takes in a plain message. */
export const PLAIN_MESSAGE_MAX = 2000;
/** The most a scheduled message sent as an embed can have (Discord's own limit is 4096). */
export const EMBED_MESSAGE_MAX = 4000;
/** The most /whois can show: one embed field. */
export const PROFILE_DESCRIPTION_MAX = 1024;

/** Who a plain message pings. The bot's utils/mentions.ts decides it. */
export const PING_HINT = "Roles and members you mention are pinged. @everyone and @here never are.";

/** The most a scheduled message can have. */
export function scheduleMessageMax(isEmbed: boolean): number {
  return isEmbed ? EMBED_MESSAGE_MAX : PLAIN_MESSAGE_MAX;
}

/** What to say about a text that is over its limit, or null while it fits. `limit` names it: "a description can have 1,024". */
export function tooLongText(text: string | null | undefined, max: number, limit: string): string | null {
  const over = (text ?? "").trim().length - max;
  return over > 0 ? `Too long by ${over.toLocaleString("en-US")} character${over === 1 ? "" : "s"}: ${limit}.` : null;
}

/** The same for a scheduled message. */
export function scheduleMessageTooLong(draft: { message?: string; isEmbed?: boolean }): string | null {
  return tooLongText(draft.message, scheduleMessageMax(draft.isEmbed ?? false), "a plain message can have 2,000, an embed 4,000");
}
