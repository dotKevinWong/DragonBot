import type { Client } from "discord.js";
import type { Logger } from "pino";
import type { XpService } from "../services/xp.service.js";
import type { HoneypotService } from "../services/honeypot.service.js";

export interface ProcessHandlerDeps {
  logger: Logger;
  client: Client;
  xpService: XpService;
  honeypotService: HoneypotService;
}

/** How long a shutdown or a crash may take before the process exits anyway. */
const EXIT_DEADLINE_MS = 8000;

/**
 * Registers graceful shutdown (SIGTERM/SIGINT) and the crash handlers (uncaughtException/unhandledRejection, and a
 * connection to Discord that is closed for good).
 * index.ts calls this after client.login() resolves, as before.
 */
export function installProcessHandlers(deps: ProcessHandlerDeps): void {
  const { logger, client, xpService, honeypotService } = deps;

  // A ref'd timer, so it also keeps the event loop alive
  const startDeadline = (message: string) =>
    setTimeout(() => {
      logger.warn(message);
      process.exit(1);
    }, EXIT_DEADLINE_MS);

  /**
   * Stop taking messages at once, then disconnect. Closing the connection takes a moment, so callers don't wait for it:
   * without the listener no message earns XP that the last save would miss.
   */
  const disconnect = async () => {
    client.removeAllListeners("messageCreate");
    try {
      await client.destroy();
    } catch (err) {
      logger.warn({ err }, "Disconnecting from Discord failed");
    }
  };

  let isShuttingDown = false;
  const shutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    logger.info({ signal }, "Shutting down...");

    const deadline = startDeadline("Shutdown timed out — exiting without flush");

    try {
      // Let in-flight honeypot actions finish: destroy() clears the REST token, which would strand a kick between
      // its ban and its unban
      await honeypotService.drain(5_000);
      void disconnect();
      // Flush XP to database
      await xpService.flush();
      logger.info("XP data flushed to database");
    } catch (err) {
      logger.error({ err }, "Failed to flush XP during shutdown");
    } finally {
      clearTimeout(deadline);
      process.exit(0);
    }
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  // Shared by both crash handlers. The fatal fields differ ({ err } vs { reason }) and are passed through as given.
  let isCrashing = false;
  const flushAndExit = async (fields: Record<string, unknown>, message: string) => {
    logger.fatal(fields, message);
    if (isCrashing) return;
    isCrashing = true;

    const deadline = startDeadline("Saving XP after a crash timed out — exiting without it");
    try {
      void disconnect();
      await xpService.flush();
    } catch (flushErr) {
      logger.error({ err: flushErr }, "Failed to flush XP during crash");
    }
    clearTimeout(deadline);
    process.exit(1);
  };

  process.on("uncaughtException", (err) => flushAndExit({ err }, "Uncaught exception — flushing XP before exit"));
  process.on("unhandledRejection", (reason) =>
    flushAndExit({ reason }, "Unhandled rejection — flushing XP before exit"),
  );

  // Only for a close that discord.js doesn't reconnect after, such as a reset token. Without the exit, the process would
  // stay up and do nothing. An ordinary reconnect emits shardReconnecting instead
  client.on("shardDisconnect", ({ code }, shardId) => {
    void flushAndExit(
      { code, shardId },
      "Discord closed the connection and won't take it back — flushing XP before exit",
    );
  });
}
