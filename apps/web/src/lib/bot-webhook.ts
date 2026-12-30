import { after } from "next/server";
import { env } from "./env";

/** How long the bot gets to answer: the function it runs in is kept alive for it. */
const TIMEOUT_MS = 10_000;

/**
 * POSTs to the bot. The response doesn't wait for it, and after() keeps the serverless function running until the bot
 * has answered. A failure is logged and never thrown, so dashboard saves always succeed. `name` and `failure` go in the log.
 */
function postToBot(pathAndQuery: string, name: string, failure: string): void {
  if (!env.BOT_WEBHOOK_URL || !env.BOT_WEBHOOK_SECRET) return;

  const base = new URL(env.BOT_WEBHOOK_URL);
  if (base.pathname !== "/" || base.search) {
    console.error(`[bot-webhook] BOT_WEBHOOK_URL must be the bot's address without a path; the ${name} request was not sent`);
    return;
  }

  const request = fetch(`${base.origin}${pathAndQuery}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.BOT_WEBHOOK_SECRET}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).then((res) => {
    if (!res.ok) console.error(`[bot-webhook] The bot answered the ${name} request with status ${res.status}`);
  }).catch((err) => {
    console.error(`[bot-webhook] ${failure}:`, err instanceof Error ? err.message : err);
  });
  after(request);
}

/**
 * Notify the bot to reload guild settings after a web dashboard change. If it fails, the bot's 4-hour sync is the fallback.
 *
 * With no scope the bot reloads the guild's settings and all schedules. scope "settings" tells it only the
 * guild's settings changed, so it skips the schedule reload. No caller passes it yet: a settings save
 * would stop repairing schedules whose own notification failed, and the bot would stop logging "Schedules synced".
 */
export function notifyBotReload(guildId: string, scope?: "settings"): void {
  const scopeParam = scope === "settings" ? "&scope=settings" : "";
  postToBot(`/webhook/reload?guildId=${encodeURIComponent(guildId)}${scopeParam}`, "reload", "Failed to notify bot reload");
}

/**
 * Tells the bot that a suggestion has a new status, so it can message the author and update the staff post. Call it once per
 * real change. Only the IDs are sent: the bot reads the rest from the database. Nothing repeats a request that fails.
 */
export function notifySuggestionStatus(guildId: string, suggestionId: string): void {
  const query = new URLSearchParams({ guildId, suggestionId });
  postToBot(`/webhook/suggestion-status?${query}`, "suggestion", "Failed to notify bot of a suggestion's status");
}
