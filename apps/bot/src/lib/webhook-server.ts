import http from "node:http";
import crypto from "node:crypto";
import type { Logger } from "pino";
import type { GuildService } from "../services/guild.service.js";
import type { SchedulerManager } from "./scheduler.js";
import { DISCORD_SNOWFLAKE_RE as SNOWFLAKE_RE, UUID_RE } from "@dragonbot/db";

interface WebhookServerOptions {
  port: number;
  /** The address to listen on; every one when left out. */
  host?: string;
  secret: string;
  guildService: GuildService;
  logger: Logger;
  getScheduler: () => SchedulerManager | undefined;
  /** Whether the bot is connected to Discord, for /health. */
  isReady: () => boolean;
  /** Called after a successful reload with the server reloaded, or null when all were. Not awaited. */
  onGuildReload?: (guildId: string | null) => Promise<void>;
  /** Called when the dashboard changed a suggestion's status, with IDs of the right form. Not awaited. */
  onSuggestionStatus: (guildId: string, suggestionId: string) => Promise<void>;
}

/**
 * Minimal HTTP server for receiving webhook callbacks from the web dashboard.
 * Used to instantly invalidate caches when settings change via the web UI, and to pass on a suggestion's new status.
 */
export function startWebhookServer(options: WebhookServerOptions): http.Server {
  const { port, host, secret, guildService, logger, getScheduler, isReady, onGuildReload, onSuggestionStatus } = options;
  const log = logger.child({ component: "webhook-server" });

  // Compared as digests, which always have the same length, so any header value is safe to compare
  const digest = (value: string): Buffer => crypto.createHash("sha256").update(value).digest();
  const expectedAuth = digest(`Bearer ${secret}`);

  const handle = async (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> => {
    // Health check
    if (req.method === "GET" && req.url === "/health") {
      const ready = isReady();
      res.writeHead(ready ? 200 : 503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: ready ? "ok" : "disconnected" }));
      return;
    }

    // Auth check (timing-safe comparison to prevent secret leakage)
    if (!crypto.timingSafeEqual(digest(req.headers["authorization"] ?? ""), expectedAuth)) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Unauthorized" }));
      return;
    }

    // POST /webhook/reload?guildId=xxx[&scope=settings] — reload a specific guild's settings.
    // scope=settings (exactly) says only guild settings changed, so schedules are not reloaded;
    // no scope, or any other value, reloads schedules too, as callers that send no scope expect.
    if (req.method === "POST" && req.url?.startsWith("/webhook/reload")) {
      const url = new URL(req.url, `http://localhost:${port}`);
      const guildId = url.searchParams.get("guildId");
      const settingsOnly = url.searchParams.get("scope") === "settings";

      // Validate guildId format before processing
      if (guildId && !SNOWFLAKE_RE.test(guildId)) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Invalid guildId format" }));
        return;
      }

      try {
        if (guildId) {
          // Invalidate specific guild and re-fetch from DB
          guildService.invalidateCache(guildId);
          await guildService.getSettings(guildId);
          log.info({ guildId }, "Guild settings reloaded via webhook");
        } else {
          // Full re-hydrate
          await guildService.hydrateAll();
          log.info("All guild settings reloaded via webhook");
        }

        // Also reload schedules in case those changed (not needed when only settings changed)
        const scheduler = settingsOnly ? undefined : getScheduler();
        if (scheduler) {
          await scheduler.reload();
        }

        // Not awaited, so a slow honeypot warning sync can't hold up the reply
        if (onGuildReload) {
          onGuildReload(guildId || null).catch((err) => log.warn({ err, guildId }, "Honeypot warning sync after reload failed"));
        }

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true }));
      } catch (err) {
        log.error({ err, guildId }, "Webhook reload failed");
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Internal error" }));
      }
      return;
    }

    // POST /webhook/suggestion-status?guildId=xxx&suggestionId=xxx — a suggestion has a new status.
    // Only the IDs: whoever handles it reads the status from the database.
    if (req.method === "POST" && req.url?.split("?")[0] === "/webhook/suggestion-status") {
      const { searchParams } = new URL(req.url, `http://localhost:${port}`);
      const guildId = searchParams.get("guildId") ?? "";
      const suggestionId = searchParams.get("suggestionId") ?? "";
      if (!SNOWFLAKE_RE.test(guildId) || !UUID_RE.test(suggestionId)) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Invalid guildId or suggestionId" }));
        return;
      }

      // Not awaited, so slow Discord calls can't hold up the reply
      onSuggestionStatus(guildId, suggestionId).catch((err) =>
        log.error({ err, guildId, suggestionId }, "Handling a suggestion's new status failed"),
      );
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: true }));
      return;
    }

    // 404 for everything else
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  };

  // An unhandled rejection ends the bot, so no request may cause one
  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Internal error" }));
      log.error({ err }, "Webhook request failed");
    });
  });

  server.listen(port, host, () => {
    log.info({ port }, "Webhook server listening");
  });

  return server;
}
