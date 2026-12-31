# Architecture

How the bot is put together and the rules that are not obvious from the code. Short rules for every change are in [AGENTS.md](../AGENTS.md). The dashboard is in [dashboard.md](dashboard.md).

## Layered Design

```
Command / Event Handler    (thin controller — parse input, call service, format response)
         ↓
     Service Layer         (business logic, orchestration, validation)
         ↓
    Repository Layer       (database queries only — no business logic)
         ↓
      Drizzle ORM          (schema, typed queries)

lib/   long-lived components (checkers, scheduler, webhook server, honeypot enforcer/warning, SDK wrappers).
       Wired in bootstrap/ (startup.ts), take services by constructor, may import discord.js.
utils/ stateless helpers, imported by any layer; never import services or lib.
```

**Rules:**
- Commands and event handlers **never** import from `repositories/` directly.
- Services **never** import from `discord.js` — they receive plain data and return plain data.
- Repositories are thin wrappers around Drizzle queries — no business logic, no validation.
- This separation means services are testable without mocking Discord.

**Known exceptions (existing code, not precedent):**
- `lib/youtube-checker.ts` uses `YouTubeRepository` directly (YouTubeService has no repository).
- `services/logging.service.ts` and `services/moderation.service.ts` import `discord.js` (they send embeds and bans).
- `SuggestionService` and `VerificationService` read `GuildRepository` directly, bypassing the GuildService cache.
- `commands/schedule.ts` imports the pure `cronToHuman` from the service module.

## BotContext (Dependency Injection)

Built once in `index.ts` from `bootstrap/services.ts` (manual constructor wiring, no container) and passed to every command and event handler. From `apps/bot/src/types/context.ts`:

```typescript
export interface BotContext {
  logger: Logger;
  ai: AIService;
  config: AppConfig;
  services: {
    user: UserService;
    guild: GuildService;
    verification: VerificationService;
    auth: AuthService;
    suggestion: SuggestionService;
    moderation: ModerationService;
    logging: LoggingService;
    guildAdmin: GuildAdminService;
    scheduledMessage: ScheduledMessageService;
    xp: XpService;
    xpArchive: XpArchiveService;
    birthday: BirthdayService;
    youtube: YouTubeService;
    honeypot: HoneypotService;
    repeatSpam: RepeatSpamService;
    report: ReportService;
    academicCalendar: AcademicCalendarService;
    campusEvents: CampusEventsService;
  };
  scheduler?: SchedulerManager;
  honeypotWarning?: HoneypotWarningSync;
}
```

- `scheduler` and `honeypotWarning` are assigned inside `clientReady` (`runStartup`); events firing before then must optional-chain them.
- There is no `ctx.db` or `ctx.email`: code reaches the DB through services, and `EmailService` reaches `VerificationService` by constructor. The birthday and YouTube checkers and the campus poster are held by the 4-hour timer, not by `ctx`.

## Command Interface

From `apps/bot/src/types/commands.ts`:

```typescript
interface CommandParts {
  modal?(interaction: ModalSubmitInteraction, ctx: BotContext): Promise<void>;
  button?(interaction: ButtonInteraction, ctx: BotContext): Promise<void>;
}

export interface BotCommand extends CommandParts {
  data: SharedSlashCommand;
  /** If true, deferReply will use ephemeral: true (for commands that show sensitive info) */
  ephemeral?: boolean;
  /** If true, skip the global auto-defer (for commands that reply instantly without DB calls) */
  skipDefer?: boolean;
  execute(interaction: ChatInputCommandInteraction, ctx: BotContext): Promise<void>;
}

/** A command in a message's Apps menu. Never deferred, because a deferred command can't open a modal. */
export interface MessageMenuCommand extends CommandParts {
  data: ContextMenuCommandBuilder;
  openMenu(interaction: MessageContextMenuCommandInteraction, ctx: BotContext): Promise<void>;
}
```

## Event Interface

```typescript
export interface BotEvent<E extends keyof ClientEvents = keyof ClientEvents> {
  name: E;
  once?: boolean;
  execute: (...args: [...ClientEvents[E], BotContext]) => Promise<void>; // the event's own arguments, then the context
}
```

The compiler checks a handler's parameters against its event's in `ClientEvents`, including the partial objects some events can bring.

## Loader (`loader.ts`)

- **Discovery:** `readdir` of `src/commands/` and `src/events/` (flat, no recursion); every `.ts` or `.js` file is dynamically imported. A file without `default.data.name` (commands) or `default.name` (events) is skipped with a warning. New files are picked up on restart.
- **Registration:** `registerCommands` PUTs every command **globally** (`Routes.applicationCommands`) on every startup. There is no guild-scoped registration.
- **Auto-defer:** for chat-input commands, unless `skipDefer`, the loader calls `deferReply()` (ephemeral if `command.ephemeral`) before `execute()`. Deferred handlers must use `interaction.editReply()`; `reply()` after a defer throws `InteractionAlreadyReplied`. `skipDefer` commands (`latex`, `mod`, `poll`, `roll`) must use `interaction.reply()`.
- **Command errors:** caught centrally, logged with a child logger `{command, guildId, userId}`, and the user gets the plain ephemeral text "Something went wrong. Please try again later." (via `followUp` if replied/deferred, else `reply`). The loader does not inspect `AppError`; commands map `AppError` to `errorEmbed(err.message)` themselves (most through `replyAppErrorOrFail` in `utils/command-helpers.ts`; `/admin` rethrows non-`AppError`s to the loader).
- **Events:** each handler is wrapped in `safeHandler`, which calls `event.execute(...args, ctx)` with **ctx appended as the last argument** and logs rejected promises ("Unhandled error in event handler"). `once` uses `client.once`.
- **Message menu commands:** a file that exports `openMenu` instead of `execute` is a command in a message's Apps menu. It is never deferred, so it must answer or open a modal within 3 seconds.
- **Modals and buttons:** route by `customId.split(":")[0]`, the command's name, to `command.modal` or `command.button`. Neither is deferred by the loader.
- **Errors in menus, modals and buttons** get the same private text as command errors. The log names the command and the server, not the user or the `customId`. Select menus, autocomplete and user menus are not routed.

## Error Handling

Custom `AppError` class with typed error codes (`types/errors.ts`). Services throw `AppError`; command handlers catch and map to user-facing embeds.

```typescript
export class AppError extends Error {
  constructor(public code: ErrorCode, message: string) { super(message); this.name = "AppError"; }
}
```

**Never swallow errors.** Unhandled errors are logged with full context via pino, and the user receives the generic ephemeral text above.

## Startup Sequence (`index.ts`, `bootstrap/`)

1. `dotenv` loads the repo-root `.env`; `loadConfig()` (zod; exits on invalid); `createLogger()`.
2. `createBotClient(DATABASE_URL)`; `buildServices` (`EmailService`, `AIService`; repositories; services); `BotContext`.
3. `createClient()`; `loadCommands` → `registerCommands` (global REST PUT) → `loadEvents` → `bindInteractionHandler`.
4. `client.login()`, then SIGTERM/SIGINT/crash handlers are registered (`installProcessHandlers`).
5. `clientReady` (once, `runStartup`), in order: `guildService.hydrateAll()` → `xpService.hydrate()` (and a one-off `refresh()` timer, 60 s) → `SchedulerManager.loadAll()` (→ `ctx.scheduler`) → `academicCalendar.load()` (a failure is logged) → create `BirthdayChecker`, `YouTubeChecker`, `CampusPoster` and `HoneypotWarningSync` → create `SuggestionUpdates` and start the webhook server **only if `BOT_WEBHOOK_SECRET` is set** → start the 4-hour timer → `birthdayChecker.check()` → `youtubeChecker.check()` → `campusPoster.check()` → `honeypotWarning.syncAll()` (last, in its own try/catch). The webhook server and timer start before the slow checks so dashboard reloads work during startup.

A rejection elsewhere in `clientReady` reaches the `unhandledRejection` handler, which flushes XP and exits 1.

**4-hour sync timer** (`startPeriodicSync`; one `setInterval`, unref'd): `xpService.flush()` → `guildService.hydrateAll()` → `scheduler.reload()` → `verificationService.deleteExpired()` → `reportService.deleteExpired()` → `birthdayChecker.check()` → `youtubeChecker.check()` → `campusPoster.check()` → `honeypotWarning.syncAll()`. Each step is caught and logged on its own, so one failure doesn't skip the rest. The sync waits at most 2 minutes for the XP flush (`FLUSH_WAIT_MS`), then goes on: the write is left to finish, and later flushes wait behind it, so XP is neither lost nor repeated. Birthdays, YouTube and the campus posts have no timer of their own.

**Shutdown** (SIGTERM/SIGINT): 8-second hard-exit deadline → `honeypotService.drain(5000)` → stop handling messages and `client.destroy()` → `xpService.flush()` → exit 0. `uncaughtException` / `unhandledRejection`: the same without the drain, under the same deadline, then exit 1. Neither waits for the disconnect; the `messageCreate` listener is removed first, so no new message earns XP during the last save. `shardDisconnect`, which discord.js emits only when it won't reconnect (such as after a token reset), is handled as a crash; an ordinary reconnect is left alone.

## Bot Webhook Server (`lib/webhook-server.ts`)

Started on `BOT_WEBHOOK_PORT` (default 3001) only when `BOT_WEBHOOK_SECRET` is set. Without it, dashboard changes reach the bot only at the next 4-hour sync or `/admin reload`.

- `GET /health` — unauthenticated. 200 `{status:"ok"}` while every connection to Discord is ready, otherwise 503 `{status:"disconnected"}`, also for the seconds of an ordinary reconnect. The server starts during `clientReady`, so before that nothing answers.
- `POST /webhook/reload[?guildId=][&scope=settings]` — `Authorization: Bearer <secret>` (timing-safe). `scope=settings` skips the scheduler reload; no caller sends it yet (`notifyBotReload(guildId, scope?)`). With a valid snowflake: `invalidateCache` + `getSettings` for that guild; without: `hydrateAll()`. Then a **full** `scheduler.reload()` (skipped only for `scope=settings`), then (not awaited) `honeypotWarning.sync(guildId, {resetBudget:true})` or `syncAll()`.
- `POST /webhook/reload` errors: 400 `{error:"Invalid guildId format"}` when `guildId` is present but fails `/^[0-9]{17,20}$/`; 500 `{error:"Internal error"}` if the reload throws. Success is 200 `{success:true}`.
- `POST /webhook/suggestion-status?guildId=&suggestionId=` — the dashboard changed a suggestion's status ([features.md](features.md#suggestions)). 400 `{error:"Invalid guildId or suggestionId"}` unless both are well formed; otherwise 200 `{success:true}` at once, and `SuggestionUpdates.handle` runs after the reply. It reads the row from the database, so the request holds no text and no status.
- The Bearer check runs before method/path routing: any request other than `GET /health` without a valid secret gets 401 `{error:"Unauthorized"}`, even for unknown paths. Only an authenticated request to an unknown route gets 404.

## In-Memory State

The bot is a single process and holds state in memory: guild settings (GuildService, hydrated at ready and every 4h), guild_admins (24h `TTLCache`, invalidated on write), verified users (24h `TTLCache`, written by `UserService.markVerified`; "not verified" is never cached), verification limits (VerificationService), report limits and the reports being written (ReportService), all XP rows (XpService), cron jobs (SchedulerManager), academic dates (AcademicCalendarService), campus events for an hour (CampusEventsService), and honeypot state (HoneypotService, HoneypotWarningSync, RepeatSpamService). Running two bot instances would split this state.

## XP / Leveling

MEE6-style XP with in-memory caching to minimize DB writes (Neon charges for compute time).

- **Startup:** `XpService.hydrate()` loads all `user_xp` rows into memory; messages before it finishes earn no XP. One minute later `refresh()` reads them once more, to take in what the process being replaced saved while it stopped
- **Message XP:** Random XP per message (`xp_min`–`xp_max`), per-user cooldown, excluded channels/roles. All in-memory — zero DB writes per message.
- **Level-up:** Announces in `xp_levelup_channel_id`, or in the channel of the message that earned it when that is empty
- **`/rank`, `/leaderboard`:** Served entirely from memory
- **Flush:** the 4-hour sync timer calls `xpService.flush()` (dirty entries only, 500-row chunks, one flush at a time); there is no other periodic flush. A `flush()` called while one is running waits for it and then flushes once more, so when it resolves everything earned before the call is saved.
  - **What a flush writes:** only what was earned since the last one, added to the stored row in SQL (`XpRepository.batchUpsert`, mode `add`), so two processes that overlap during a deploy both count. The level is worked out from the summed total in the same statement. A reset or a restore replaces the row instead (mode `replace`).
  - **A failed write** leaves its entries dirty. If the database may have saved it (a lost connection), the next flush repeats the same batch first: `updated_at` holds the batch's time, and a row that already has it is not changed, so nothing is added twice. On a first attempt, a row that already has it was written by another process in the same millisecond, so its entry is written again with a new time. After 5 such rounds (`MAX_FLUSH_ROUNDS`) the flush logs an error and rejects; the entries stay dirty for the next one. Don't write `user_xp.updated_at` from anywhere else.
  - **Still possible:** XP can be counted twice if another process saves the same member between a write that was saved without an answer and its repeat. Two overlapping processes that are both connected to Discord can both award XP for a message. `/xp-admin flush` has its own 5-minute process-wide cooldown (`lastFlushAt` in `commands/xp-admin.ts`).
- **Graceful shutdown:** SIGTERM/SIGINT and crash handlers flush before exit, waiting for a flush that is already running
- **Archives (backup/restore):** `/xp-admin reset-all` flushes, rereads the server's stored XP and archives it to `xp_archives` (jsonb snapshot) before zeroing (in memory; the DB catches up on flush). `/xp-admin restore <archive_id>` auto-archives current state first (undo is always possible), then replaces the server's XP with the archive: members who aren't in it go to zero. Its reply gives the auto-archive's ID. `/xp-admin archives` lists the 10 most recent snapshots with the full IDs that restore needs.
- **Public leaderboard:** `/api/leaderboard/[guildId]` serves leaderboard data without auth, and 404 for an unknown server, one with XP off, or one whose `is_leaderboard_public` is off. Its rows have no `discordId`, and a member whose name can't be looked up is "Unknown member" (`toPublicEntry`); `avatarUrl` still contains the ID, as Discord's picture addresses do.
- **Leaderboard names** (`lib/leaderboard.ts`): read from `discord_user_cache` in one query; only missing or day-old names are looked up from Discord (`resolveDiscordUsersWithin`, top ranks first, at most 2.5 s) and stored. A name that can't be resolved falls back to a stale stored one, then to the Discord ID. If the table is missing the leaderboard still works, with live lookups only. Both leaderboard pages show 10 rows per page (`components/leaderboard-pager.tsx`).

## Bot modules

| Path | Contents |
|---|---|
| `index.ts` | Composition root: loads repo-root `.env`, config, logger, DB, calls `buildServices`, builds `BotContext`, loader, registers `clientReady` → `runStartup`, login, then `installProcessHandlers` |
| `bootstrap/` | `services.ts` (`buildServices`: external clients, repositories, services, in the original order), `startup.ts` (`runStartup`: the `clientReady` sequence, with injectable `StartupFactories`), `periodic-sync.ts` (`startPeriodicSync`: the 4-hour timer), `process-handlers.ts` (`installProcessHandlers`: SIGTERM/SIGINT shutdown and one shared crash handler) |
| `client.ts` | `createClient()`: intents and partials |
| `config.ts` | zod env schema, `loadConfig()`, `AppConfig` |
| `loader.ts` | `loadCommands`, `registerCommands`, `loadEvents`, `bindInteractionHandler` |
| `types/` | `commands.ts` (`BotCommand`, `BotEvent`), `context.ts` (`BotContext`), `errors.ts` (`ErrorCode`, `AppError`) |
| `commands/` | 22 slash commands and one message menu command, one default export per file (inventory below) |
| `events/` | 11 gateway event handlers, one default export per file (inventory below) |
| `services/` | 18 services (business logic; table below) |
| `repositories/` | 13 thin Drizzle wrappers (table below) |
| `lib/` | Long-lived runtime components and SDK wrappers (table below) |
| `utils/` | Stateless helpers plus `TTLCache` (table below) |

**Services**

| File | Role | Depends on |
|---|---|---|
| `academic-calendar.service.ts` | Drexel's academic dates: `load`, `refresh` (website, once a day), `upcoming`, `remindersFor`, `sourcesOf`, `isFresh`. In memory | AcademicDatesRepository, logger, `utils/fetch-text` |
| `auth.service.ts` | `generateToken` (32 random bytes hex, 5-min expiry) for `/login`; also creates the user's row if there is none. The web app exchanges the token and signs the JWT | AuthRepository, UserRepository |
| `birthday.service.ts` | Set/remove/view birthdays, upcoming list, formatting, announcement template (`{user}`, `{age}`) | BirthdayRepository |
| `campus-events.service.ts` | `upcoming`: DragonLink's public events, from a feed at most an hour old, with a minute's pause after a failure; `parseEventsFeed` | `utils/fetch-text` |
| `guild-admin.service.ts` | `hasPermission` (`*` or scope), `hasAnyPermission`, manager CRUD validated against `PERMISSION_SCOPES`; `removeDeparted` (a member who left, was kicked or was banned; that server only); 24h `TTLCache` | GuildAdminRepository |
| `guild.service.ts` | Guild settings cache: `hydrateAll`, `getSettings` (cache), `getSettingsFresh` (DB), `ensureGuild`, `updateSettings`, `getAllCached`, `getAllBanSyncGuilds`, `disableBanSync`, `setHoneypotWarning`, `invalidateCache`; 24h `TTLCache` with a write-mark guard so an in-flight read can't re-cache a stale row. Concurrent `getSettings` misses for a server share one DB read, unless a write happened since it began or `hydrateAll` started after it (a full reload drops the in-flight list). A missing row is not cached | GuildRepository |
| `honeypot.service.ts` | In-memory honeypot state (cases, action records, late window, own-deletion marks, per-key mutex, shutdown drain) plus pure helpers (`decideHoneypot`, `isHoneypotReason`, `isHoneypotKickReason`, `removalReason`, `repeatRemovalReason`, `warningText`) and constants. No Discord calls | TTLCache |
| `repeat-spam.service.ts` | In-memory tracking for the honeypot's repeated-message check: `compareKey` (per match mode; null below `MIN_COMPARED_CHARS`/`MIN_COMPARED_WORDS`, unless the message holds a Discord invite), `isSameMessage`, `RepeatSpamService.track` (copies per distinct channel within `REPEAT_WINDOW_MS`), `isCopyOfOpenCase`. No Discord calls | none |
| `logging.service.ts` | `shouldLog(guildId, LogEventType)`, `sendLogEmbed` (callers check `shouldLog` first), `sendHoneypotEmbed` (honeypot embeds: needs logging on with a log channel, ignores event toggles), `sendNotice` (a "Honeypot" notice embed sent through `sendHoneypotEmbed`), `sendPostFailure` (a post that wasn't sent, once a day per post and reason) | GuildService, **discord.js**, `utils/guild-channel`, `utils/cooldown` |
| `moderation.service.ts` | `syncBan`: if the source server has ban sync on, ban in every other ban-sync server; disables sync on Unknown Guild. `isBanSyncReason` | GuildService, **discord.js** |
| `report.service.ts` | Reports to moderators: `checkCanReport`, `keepDraft` and `takeDraft` (the reported message while the modal is open), `create` and `withdraw` (row and limit), `handle` (claim or close, first one wins), `deleteExpired` (4-hour timer) | ReportRepository, GuildService |
| `scheduled-message.service.ts` | `listByGuild`, `getAllEnabled`, `getById`, `updateLastRun`, `cronToHuman` (the bot's only cron formatter; the web has its own two in `apps/web/src/lib/cron-text.ts`). Read-only: the web writes the table | ScheduledMessageRepository |
| `suggestion.service.ts` | `create` (checks `is_suggestions_enabled`), `findInGuild`, `listByAuthor` | SuggestionRepository, GuildRepository |
| `user.service.ts` | `getProfile`, `isVerified` (caches verified users for 24h, never "not verified"), `markVerified` (the only path that marks a user verified), `markBanned` | UserRepository |
| `verification.service.ts` | `initiateVerification`, `confirmVerification`, `deleteExpired` (4-hour timer); Drexel addresses only (`utils/drexel-email.ts`), 6 hex-char code (`randomBytes(3)`), 30-min expiry, timing-safe compare, limits on requests and wrong codes | VerificationRepository, GuildRepository, UserRepository, UserService, EmailService |
| `xp.service.ts` | In-memory XP engine (a flat `guildId:discordId` map plus a per-guild index of the same entries, so guild reads don't scan other guilds; ties keep insertion order): `hydrate`, `processMessage`, `getRank`, `getLeaderboard`, snapshot/reset/rehydrate for archives, `flush` (500-row chunks, queued behind a running flush; a per-entry `version` keeps entries changed mid-flush dirty), `refresh` (rereads stored XP and keeps unsaved XP on top). `processMessage` returns null until `hydrate()` finishes | XpRepository, logger, `utils/xp` |
| `xp-archive.service.ts` | XP archive workflows for `/xp-admin`: `resetAll` (flush, refresh, snapshot, archive, zero, flush), `restore` (validate the ID and archive data, flush, refresh, auto-archive current XP, rehydrate, flush, mark restored), `listRecent` (10 newest), `available`. Returns tagged results; the command owns the replies and passes its child logger in. The repository is optional in the constructor (as `xpArchiveRepo` was on `BotContext`), so the "Archive system not available." replies stay at the same steps | XpService, XpArchiveRepository |
| `youtube.service.ts` | `fetchRecentVideos` (Atom RSS via fast-xml-parser, 10s timeout), `buildNotificationMessage` | none |

**Repositories** (one per table unless noted): `academic-dates` (academic_dates), `auth` (auth_tokens), `birthday` (users birth columns), `guild-admin` (guild_admins), `guild` (guilds), `report` (reports), `scheduled-message` (scheduled_messages), `suggestion` (suggestions), `user` (users), `verification` (verifications), `xp` (user_xp, `batchUpsert` uses `sql\`excluded.*\``), `xp-archive` (xp_archives, used by XpArchiveService), `youtube` (youtube_subscriptions joined to guilds, no service).

**lib/:** `logger.ts` (pino factory; reads `LOG_LEVEL`, `NODE_ENV` directly; its `err` serializer leaves out query values and the bodies of Discord requests, so log errors as `{ err }` with a message of your own), `email.ts` (`EmailService`, Resend; throws `EMAIL_SEND_FAILED` when a send is refused), `openai.ts` (`AIService.ask(question, systemPrompt?)`; logs each answer's status and token use as "AI answer", or "AI answer cut short" when it is incomplete, never the text), `scheduler.ts` (`SchedulerManager`: node-cron jobs; `loadAll`, `reload()` full diff with no guild argument, `testJob`, `activeJobCount`), `webhook-server.ts` (`startWebhookServer`, `node:http`), `birthday-checker.ts` (`BirthdayChecker.check()`; reads each date's birthdays once per run), `youtube-checker.ts` (`YouTubeChecker.check()`), `campus-poster.ts` (`CampusPoster.check()`: updates the academic calendar, then posts deadlines and events), `campus-embeds.ts` (their embeds, also for `/deadlines` and `/events`), `honeypot-enforcer.ts` (channel trap: `handleHoneypotMessage`, `deleteLateMessage`), `honeypot-removal.ts` (the removal path both honeypot checks share: `removeAccount`, `sweepCachedMessages`, `lookUpAuthor`, `memberStatus`, `outcomeText`, `sendHoneypotNotice`, `STAFF_PERMISSIONS`), `repeat-spam-enforcer.ts` (`handleRepeatSpamMessage`), `honeypot-warning.ts` (`HoneypotWarningSync` `sync`/`syncAll`, `buildWarningEmbed`), `suggestion-updates.ts` (`SuggestionUpdates.handle`: the author's DM and the staff post after a status change).

**utils/:** `academic-calendar-page.ts` (`parseCalendarPage`: what can be trusted in a page of Drexel's academic calendar), `audit-log.ts` (`findRecentAuditLogEntry`, `resolveBanReason`, `normalizeReason`: kick/ban detection), `cache.ts` (`TTLCache<T>`, 60s unref'd cleanup, optional most entries), `command-helpers.ts` (`replyServerOnly`, `replyAppErrorOrFail(interaction, err, logUnhandled)`: deferred-command replies; each command keeps its own guild check and log call), `birthday.ts` (`MONTH_NAMES`, `birthdayInYear`, `nextBirthdayYear`), `connection.ts` (`isConnected`: every connection to Discord is ready now; `client.isReady()` stays true after the first), `cron.ts` (`toNodeCron`, `cronWeekdays`: what a stored cron expression means, in the form node-cron reads correctly), `cooldown.ts` (`UsageLimiter`: uses per key in a window, in memory), `drexel-email.ts` (`normalizeDrexelEmail`: the accepted domains and address form), `eastern-date.ts` (days as "YYYY-MM-DD" text and the clock in Eastern time), `fetch-text.ts` (`fetchText`: a public page with a time limit, a size limit and no redirects to other sites), `db-errors.ts` (`isRefusedValue`: PostgreSQL refused the values, so nothing was written), `discord-errors.ts` (`postFailureReason`: why a post failed, for a server's staff; `hasErrorCode`, `describeError`; used by the honeypot modules and `moderation.service`), `embeds.ts` (`successEmbed`, `errorEmbed`, `infoEmbed`, colours, `truncate` and Discord's embed limits), `guild-channel.ts` (`fetchGuildTextChannel`; see Security), `guild-members.ts` (`getAllMembers`: a server's members, requested from Discord only while the cache isn't complete; Discord refuses a second full request within 30 seconds, so use it instead of `members.fetch()` without arguments), `intro-validator.ts` (`validateIntroduction`, 5 gates), `log-embeds.ts` (log-channel embed pieces: `idBlockField` for the `js` ID code block, `messageIdBlockField` for the message variant that ends with a blank line, `userAuthor`, `userAuthorOrUnknown`), `markdown.ts` (`escapeText`, `quoteStart`: a member's text inside a message of the bot, without formatting or mentions), `report-post.ts` (the staff post of a report: its embeds, status and buttons), `suggestion-status.ts` (a suggestion status in words for staff and for its author, and what identifies the staff post), `message-log.ts` (`buildMessageDeletedEmbed`, shared by `messageDelete` and the honeypot; `buildRepeatSpamEmbed`, the repeated-message check's log embed, used by `lib/repeat-spam-enforcer.ts`), `verification-role.ts` (`addVerificationRole`: fetch member and add the role, throws; used by `/verify code` and `/verify sync`), `xp.ts` (MEE6 level math, `LEVEL_THRESHOLDS`, `progressBar`).

## Event Inventory (`src/events/`)

| File | Event | What it does | Log keys |
|---|---|---|---|
| `guild-ban-add.ts` | guildBanAdd | Reads honeypot record first; `markBanned` and `guildAdmin.removeDeparted`; "Member Banned" log; `moderation.syncBan` (skipped for honeypot bans and bans that ban sync made) | `ban` |
| `guild-create.ts` | guildCreate | `ensureGuild`; `honeypotWarning.sync` | — |
| `guild-delete.ts` | guildDelete | Outage (`available === false`): warn only. Removed: `disableBanSync` | — |
| `guild-member-add.ts` | guildMemberAdd | Verification role sync, welcome message, DM welcome, "Member Joined" log | `member_join` |
| `guild-member-remove.ts` | guildMemberRemove | Honeypot record check (first, before any await); `guildAdmin.removeDeparted`; kick detection (record or audit log, read only if `member_leave` or `kick` is logged); "Member Left"/"Member Kicked" and a separate "Kick" log | `member_leave`, `kick` |
| `guild-member-update.ts` | guildMemberUpdate | Role and nickname change logs | `role_change`, `nickname_change` |
| `message-create.ts` | messageCreate | Ignores bots and DMs; honeypot (`handleHoneypotMessage`), late-message deletion, repeated-message check (`handleRepeatSpamMessage`), intro gate (`runIntroGate`; a rejected intro ends the pipeline, so it earns no XP), then XP and level-up embed (`awardXp`) | — |
| `message-delete.ts` | messageDelete | Skips own/honeypot deletions; resyncs a deleted honeypot warning; deleted-message log | `message_delete` |
| `message-delete-bulk.ts` | messageDeleteBulk | Resyncs the honeypot warning if it was purged; one log entry for the purge (count, channel, authors) | `message_delete` |
| `message-update.ts` | messageUpdate | Late-message deletion and repeated-message check on fresh edits (`handleRepeatSpamMessage`), then the edited-message log; fetches an uncached message only when one of them is on | `message_edit` |
| `voice-state-update.ts` | voiceStateUpdate | Join/leave/switch log | `voice_activity` |

Settings come from the GuildService cache (`getSettings`), except the honeypot paths that re-read the DB (`getSettingsFresh`).

## Database

PostgreSQL on Neon. Schema defined in `packages/db/src/schema.ts`. The bot imports `@dragonbot/db`; the web imports only subpaths (`@dragonbot/db/schema`, `/permissions`, `/honeypot`, `/contracts`, and `/serverless` for its client), so it never loads the postgres-js client.

### Tables

| Table | Purpose and notable columns |
|---|---|
| `users` | Discord users: `discord_id` (unique), `email`, `is_verified`, `verified_at`, `is_banned`, `ban_guild_id`, `banned_at`, `is_profile_disabled`, `jwt_invalid_before` (JWT revocation), profile (`name`, `pronouns`, `major`, `college`, `year`, `plan`, `description`, `coop1-3`, `clubs[]`), birthday (`birth_month`, `birth_day`, `birth_year`, global per user) |
| `guilds` | All per-server configuration (next section); `guild_id` unique, `guild_name` |
| `guild_admins` | Delegated managers: `guild_id`, `discord_id`, `permissions[]`, `added_by`. Unique `(guild_id, discord_id)` |
| `scheduled_messages` | `channel_id`, `message`, `cron_expression`, `timezone` (default America/New_York), `is_enabled`, `is_embed`, `embed_color`, `embed_title`, `last_run_at`, `next_run_at`, `created_by` |
| `verifications` | Pending codes: `discord_id`, `guild_id`, `email`, `code` (6 hex chars), `expires_at` (30 min) |
| `suggestions` | `discord_id`, `discord_username`, `suggestion`, `status` (free text: `pending`, `approved`, `rejected`, `completed`, `archived`) |
| `reports` | Reported messages, IDs only: `reporter_id`, `reported_user_id`, `channel_id`, `message_id`, `status` (`open`, `claimed`, `closed`), `handled_by`. Unique `(guild_id, message_id, reporter_id)`; deleted after 90 days |
| `sync_flags` | Legacy and unused: nothing reads or writes it (`lib/sync.ts` was removed); kept in the schema so `db:push` does not drop the table |
| `auth_tokens` | One-time login tokens: `token` (64 hex, unique), `command_interaction_id`, `used`, `expires_at` (5 min) |
| `user_xp` | `total_xp`, `level`, `message_count`, `xp_message_count`, `last_message_at`. Unique `(guild_id, discord_id)`; index `(guild_id, total_xp)` |
| `xp_archives` | `archived_by`, `reason`, `data` (jsonb snapshot), `user_count`, `total_xp_sum`, `restored_at`. Index on `guild_id` |
| `discord_user_cache` | Web-only: Discord `username`, `display_name`, `avatar_url` per `discord_id` (unique), `updated_at`; read by the leaderboards, refreshed after a day |
| `academic_dates` | Drexel's academic calendar as last read: `source_url`, `term`, `start_date`, `end_date` (YYYY-MM-DD), `part_of_term`, `event`, `category`. Not per server; the bot replaces a page's rows as a whole. Dates of a past year that the page no longer shows have `#<years>` after their `source_url` until they are over. `created_at` is when the page was read |
| `youtube_subscriptions` | `youtube_channel_id`, `youtube_channel_name`, `notify_channel_id`, `custom_message`, `last_video_id`, `is_enabled`. Unique `(guild_id, youtube_channel_id)` |

### Key Patterns

- All tables use UUID primary keys (`uuid("id").primaryKey().defaultRandom()`). There are no foreign keys.
- Use `discord_id` / `guild_id` (varchar 20) as the logical unique key.
- Most content fields use `text` type (not varchar) — length validation happens in the application layer via zod.
- **Always upsert.** If a user or guild row doesn't exist, create it with sensible defaults.
- Repositories return Drizzle row types (some with `as` casts), never untyped results.
- All timestamps are `timestamp with time zone`.
- Every schema change has a committed migration in `packages/db/drizzle/` ([deployment.md](deployment.md#schema-changes)). Apply new columns **before** the code that reads them ships: `select().from(guilds)` names every column.

### Per-Guild Configuration (guilds table)

**None of these are environment variables.** All live in the database.

| Category | Columns |
|---|---|
| Verification | `verification_role_id`, `is_verification_sync_enabled` (default true) |
| Ban Sync | `is_ban_sync_enabled` |
| Honeypot | `is_honeypot_enabled`, `honeypot_channel_id`, `honeypot_action` (`kick` or `ban`, default `kick`), `honeypot_warning_channel_id`, `honeypot_warning_message_id` (the last two are written only by the bot), `is_repeat_spam_enabled`, `repeat_spam_channel_count` (2–10, default 3), `repeat_spam_match_mode` (`exact`, `ignore_case` or `similar`, default `ignore_case`) |
| Welcome | `welcome_channel_id`, `welcome_message`, `is_welcome_enabled`, `dm_welcome_message`, `is_dm_welcome_enabled` |
| Logging | `log_channel_id`, `is_logging_enabled`, `log_events[]` (`member_join`, `member_leave`, `message_delete`, `message_edit`, `role_change`, `nickname_change`, `voice_activity`, `kick`, `ban`) |
| Intro Gate | `intro_channel_id`, `intro_role_id`, `is_intro_gate_enabled`, `intro_min_chars` (24), `intro_min_words` (5), `intro_min_substantive_words` (3), `intro_unique_word_ratio` (50), `intro_max_repeated_char_pct` (50) |
| Mod Notes | `mod_notes_channel_id` |
| Reports | `is_reports_enabled` (default false), `reports_channel_id` |
| Suggestions | `is_suggestions_enabled` (default true) |
| AI / Ask | `is_ask_enabled` (default true), `ask_system_prompt` |
| Off-Topic | `offtopic_images[]`, `offtopic_message` |
| XP / Leveling | `is_xp_enabled`, `xp_min` (15), `xp_max` (25), `xp_cooldown_seconds` (60), `xp_levelup_channel_id`, `xp_excluded_channel_ids[]`, `xp_excluded_role_ids[]`, `is_leaderboard_public` (true) |
| Birthdays | `is_birthday_enabled`, `birthday_channel_id`, `birthday_role_id`, `birthday_message`, `birthday_timezone` (default America/New_York), `last_birthday_check_date` (bot-managed) |
| Deadlines | `is_deadlines_enabled`, `deadlines_channel_id`, `deadline_categories[]` (`registration`, `term`, `coop`, `graduation`; default all), `last_deadlines_check_date` (bot-managed) |
| Campus events | `is_events_enabled`, `events_channel_id`, `events_day` (0 is Sunday, default 1), `last_events_post_date` (bot-managed) |
| YouTube | `is_youtube_enabled` |

When a setting is null or a feature toggle is false, the feature is simply inactive — no errors, no fallback.
