# Permissions and authentication

Who may do what, where it is enforced, and how sessions work.

## Permissions Model

`packages/db/src/permissions.ts` defines the delegated scopes:

`verification`, `welcome`, `logging`, `intro_gate`, `moderation`, `suggestions`, `ai`, `offtopic`, `xp`, `schedules`, `birthday`, `youtube`, `campus`, `managers`, `*` (wildcard)

The server owner and members with Administrator or Manage Server always get full access (`checkDiscordManageGuild` in `apps/web/src/lib/discord.ts`; timed-out members keep only Administrator). The `guild_admins` table is additive, and a row counts only while the person is a member of the server: the dashboard asks Discord on each request and refuses when it can't confirm it. The bot also deletes the row when the person leaves, is kicked or is banned (`GuildAdminService.removeDeparted`), so someone who comes back has to be added again.

The honeypot fields (`is_honeypot_enabled`, `honeypot_channel_id`, `honeypot_action`, `is_repeat_spam_enabled`, `repeat_spam_channel_count`, `repeat_spam_match_mode`) need full access: the server owner, Administrator, Manage Server or a `guild_admins` row holding `*`. They decide who gets kicked or banned, so the `moderation` scope isn't enough.

The verification, intro and birthday roles are given out by DragonBot, so a caller without full access can't change one to a role with staff permissions: Administrator, any Manage permission, Kick, Ban, Timeout, Mute, Deafen or Move Members, View Audit Log or Mention Everyone, unless `@everyone` has that permission anyway (`checkGrantableRole`). The PATCH checks only a role that differs from the stored one. The bot assigns whatever role is stored and makes no check of its own.

**Who enforces what:**

| Surface | Check |
|---|---|
| Web `PATCH /api/server/[guildId]` | `getUserGuildPermissions` → each field's scope from `FIELD_SCOPE_MAP` (`*` passes all). A field absent from the map needs full access. The settings page sends only changed fields and shows a panel read-only without its scope |
| Web schedules, suggestions and YouTube **writes** (POST, PATCH, DELETE, `youtube/resolve`) | `checkGuildPermission(guildId, userId, scope)` with `schedules`, `suggestions` or `youtube` |
| Web GET routes (settings, schedules, suggestions, YouTube, Discord data) | `checkGuildPermission(guildId, userId)` with **no scope**: any `guild_admins` row with at least one scope can read. Settings GET makes the same check as `grantsScope(getUserGuildPermissions(...))` and returns the grants as `viewerScopes` |
| Web `GET /api/server/[guildId]/leaderboard` | Guild membership only (`isGuildMember`) |
| Web `GET /api/admin/verifications` | The bot's owner only (`isBotOwner`, from `BOT_OWNER_IDS`). No server role or scope gives access, and anyone else gets a 404 |
| Bot `/admin` | `managers` scope for managers-*, any scope for view-settings/reload |
| Bot `/xp-admin` | `xp` scope (Administrator for reset-all/restore) |
| Bot `/schedule` | Manage Server or the `schedules` scope |
| Bot report buttons (Claim, Close) | Kick Members, Ban Members, Moderate Members, Manage Messages, Manage Server, Administrator or the `moderation` scope |
| Bot `/mod` | Kick Members. `talk` also needs the caller to be able to post in the chosen channel |

## Command Inventory (`src/commands/`)

| Command | Subcommands | Defer | Permission enforced | Notes |
|---|---|---|---|---|
| `/admin` | view-settings, managers-add/remove/list/update, reload | ephemeral | Handler: Manage Server, else `managers` scope (managers-*) or any scope (view-settings, reload). Non-Manage-Server callers grant only scopes they hold; `*` only by `*` holders | Read-only for settings; reload rehydrates guilds, scheduler, honeypot warning |
| `/xp-admin` | flush, reset, status, reset-all, restore, archives | ephemeral | Handler: Manage Server or `xp` scope; reset-all and restore also need Administrator | Flush has a 5-min process-wide cooldown; archive workflows in `XpArchiveService` |
| `/schedule` | list, test | ephemeral | Handler: Manage Server or `schedules` scope. Offered by default to Manage Server | Create/edit/delete are web-only |
| `/mod` | talk, react | skipDefer | Handler: Kick Members; `talk` also View Channel and Send Messages (in Threads) in the target channel | |
| `/verify` | email, code, sync | ephemeral | — | |
| `/login` | — | ephemeral | — | `{WEBAPP_URL}/oauth?token=…` |
| `/help` | — | ephemeral | Role-aware listing (Kick Members, Manage Server, any guild_admins row) | Hand-maintained text |
| `/birthday` | set, remove, view | ephemeral | — | Global per user |
| `/ask` | — | normal | Requires verification and `is_ask_enabled` | OpenAI, with [limits](features.md#ask) |
| `/suggest` | — | normal | Service checks `is_suggestions_enabled` | Posts to `mod_notes_channel_id` with reactions |
| `/suggestions` | — | ephemeral | — | Shows only the caller's own suggestions, in the current server |
| `Report to moderators` (message menu) | — | never | Requires `is_reports_enabled` and a channel; the buttons check the presser | [Rules and limits](features.md#reports) |
| `/whois` | — | normal | — | Looks up only members of the current server |
| `/rank`, `/leaderboard` | — | normal | Requires `is_xp_enabled` | Served from memory; leaderboard links to the web page when `is_leaderboard_public` is on |
| `/next-birthdays` | — | normal | Requires `is_birthday_enabled` | Fetches all members when the cache isn't complete |
| `/deadlines`, `/events` | — | normal | — | [Academic deadlines](features.md#academic-deadlines), [campus events](features.md#campus-events) |
| `/membercount`, `/offtopic` | — | normal | — | |
| `/poll`, `/latex`, `/roll` | — | skipDefer | — | |

`/help` (`commands/help.ts`) and the README command table are **hand-maintained**; neither is generated from the loaded commands. `tests/commands/help.test.ts` fails when `/help` leaves out a command or subcommand, or lists one that doesn't exist.

## Auth Flow

1. `/login` in Discord → `AuthService.generateToken()` → creates the `users` row if there is none (step 6 needs it) and stores the token in `auth_tokens` (5-min expiry)
2. Bot replies ephemeral with a button to `{WEBAPP_URL}/oauth?token=<token>`
3. `app/oauth/page.tsx` (guarded against a double run) calls `POST /api/auth` with `preview: true`, which says whose link it is and leaves the token unused, and shows "Sign in as …?"
4. On the button, the page calls `POST /api/auth`, which validates the 64-hex token, atomically marks it used (`UPDATE … WHERE used = false AND expires_at > now() RETURNING`), deletes expired rows, signs a JWT `{discord_id}` (HS256, 24h), and sets it as the `dragonbot_session` cookie (HttpOnly, SameSite=Lax, Secure in production)
5. The UI calls `/api/*` with `credentials: "same-origin"`; it never stores the JWT. `Authorization: Bearer <jwt>` is accepted as a fallback
6. `getAuthenticatedUser` verifies the JWT, then rejects it if issued before `users.jwt_invalid_before` or if the user row is missing
7. Logout: `DELETE /api/auth` clears the cookie and sets `users.jwt_invalid_before` to now (`endAllSessions`), which signs the user out on every device. A session that has already ended can't do this again. If the database fails, the cookie is still cleared and the answer is a 500. A 401 on a page's load request redirects to `/` (`redirectIfUnauthorized`); mutations do not check for 401

## Middleware (`src/middleware.ts`, matcher `/api/:path*`)

- **CSRF:** for POST/PATCH/PUT/DELETE, if both `Origin` and `Host` are present, their hosts must match, else 403 `CSRF_REJECTED`.
- **Rate limits:** `POST /api/auth` 20/min per IP (a sign-in takes two); all `/api/*` 60/min per IP. IP is `x-real-ip`, then the first `x-forwarded-for`. Counters are in memory per serverless instance.
- `next.config.ts` adds security headers (CSP, HSTS, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy) to every path.

## API Routes

All `[guildId]` path params are validated against `/^[0-9]{17,20}$/` before any DB access; schedule, suggestion and subscription IDs are validated as UUIDs. Failures return `{ error }`, most also `code`.

| Route | Method | Auth | Permission | Notes |
|---|---|---|---|---|
| `/api/auth` | POST | none (token) | — | Token → cookie |
| `/api/auth` | GET | `getAuthenticatedUser` | — | User info + Discord avatar. `is_bot_owner: true` for the bot's owner; the field is left out for anyone else |
| `/api/auth` | DELETE | `getLogoutSession` | — | Clears cookie, ends all the user's sessions |
| `/api/admin/verifications` | GET | yes | bot owner (`isBotOwner`) | Verified accounts, mailboxes, and each mailbox used by more than one account with those accounts. 404 `NOT_FOUND` for anyone else. `Cache-Control: no-store`. Names come from `discord_user_cache` only |
| `/api/guilds` | GET | yes | — | Custom-admin guilds (one membership check each), then up to 20 Discord checks; `isAdmin` false for plain members (leaderboard only) |
| `/api/profile` | GET, PATCH | yes | own row | `profileUpdateSchema`; strips email, ban and JWT fields |
| `/api/server/[guildId]` | GET | yes | any scope | Guild settings (`toSafeGuild`) plus `viewerScopes`: the caller's grants (`["*"]` for owner, Administrator, Manage Server or a `*` grant), last key |
| `/api/server/[guildId]` | PATCH | yes | per-field `FIELD_SCOPE_MAP` | `guildSettingsUpdateSchema`, xpMin/xpMax cross-check, `findHoneypotChannelConflict`, `checkGrantableRole` for the three roles the bot gives out, `notifyBotReload` |
| `/api/server/[guildId]/discord` | GET | yes | any scope | Channels and roles from Discord. Shortcut: a member with a `guild_admins` row for this guild with at least one scope needs no Discord permission check |
| `/api/server/[guildId]/leaderboard` | GET | yes | guild member | `user_xp` by total XP; `?offset=` (default 0) and `?limit=` (1–100, default 100), 400 when invalid |
| `/api/server/[guildId]/schedules` | GET, POST | yes | GET any scope; POST `schedules` | POST: cron validation, `notifyBotReload` |
| `/api/server/[guildId]/schedules/[scheduleId]` | PATCH, DELETE | yes | `schedules` | `notifyBotReload` |
| `/api/server/[guildId]/suggestions` | GET | yes | any scope | List |
| `/api/server/[guildId]/suggestions/[suggestionId]` | PATCH, DELETE | yes | `suggestions` | Status change; DELETE archives. `notifySuggestionStatus` if the status is a different one |
| `/api/server/[guildId]/youtube` | GET, POST | yes | GET any scope; POST `youtube` | POST: 409 on duplicate, `notifyBotReload` |
| `/api/server/[guildId]/youtube/[subscriptionId]` | PATCH, DELETE | yes | `youtube` | `notifyBotReload` |
| `/api/server/[guildId]/youtube/resolve` | POST | yes | `youtube` | Reads the channel ID and name from a YouTube page: https on a fixed list of YouTube hosts, each redirect checked the same way (at most 5), 10 s and 5 MB at most |
| `/api/leaderboard/[guildId]` | GET | **none (public)** | — | Same paging as the member route + guild name, without a Discord ID field; a member's avatar address still contains their ID. The same 404 when XP is off or `is_leaderboard_public` is off |

`notifyBotReload` is fire-and-forget; the bot's 4-hour sync is the fallback. A network error, a reply other than 2xx, or a `BOT_WEBHOOK_URL` with a path is logged. `notifySuggestionStatus` works the same way but has no fallback.

## Security rules and their reasons

### General Principles

- **Never trust user input.** All data from Discord interactions, API request bodies, query params, and path params must be validated with zod before use. Guild IDs, channel IDs, role IDs, and user IDs are validated against `/^[0-9]{17,20}$/`.
- **No raw SQL.** Use Drizzle's query builder exclusively. If raw SQL is unavoidable, use parameterized queries — never interpolate user input into SQL strings.
- **No `eval()`, `Function()`, or dynamic code execution.** Never execute user-supplied strings as code.
- **No secret logging.** Never log tokens, API keys, JWTs, verification codes, or `DATABASE_URL`, nor personal details such as email addresses and birthdays. The bot's logger leaves query values and the bodies of Discord requests out of errors logged as `{ err }` with a message (`lib/logger.ts`). The web app logs with `logError(context, err)` (`lib/log-error.ts`), which leaves out query values, tokens, sessions and email addresses.

### Authentication & Authorization

- **JWT validation on every authenticated request.** Every API route that reads or writes user/guild data must verify the JWT signature and expiration (use `getAuthenticatedUser`, which also checks revocation).
- **Authorization is not authentication.** After verifying identity via JWT, always check the user has permission for the specific guild/resource (owner, Administrator or Manage Server, guild_admins table entry, or resource ownership).
- **Auth tokens are single-use.** `POST /api/auth` marks the `auth_tokens` row used in the same atomic update that reads it. Never allow reuse.
- **Sensitive data is ephemeral.** Verification codes, login links, and tokens must only appear in ephemeral Discord replies — never in public channels.

### API Endpoint Security

- **Validate all path params before DB queries.** Return 404 `NOT_FOUND` for a malformed `guildId`/UUID (the existing routes do), not a DB error. 400 is for invalid request bodies: read one with `parseJsonBody(request, schema)` (`lib/route-guard.ts`), so that text that isn't JSON gets the route's own 400 too.
- **Scope all queries to the authenticated user's permissions.** An admin of Guild A must never access Guild B's data.
- **Return generic error messages to clients.** Stack traces, SQL errors, and internal details go to server logs only, and a route or lookup that swallows an error must log it (`logError` in the web app).
- **No open redirects.** Never construct redirect URLs from user input. `WEBAPP_URL` is validated at startup.

### Webhook Server Security

- **Always verify `BOT_WEBHOOK_SECRET`** in the `Authorization` header. Reject unauthenticated requests. (`GET /health` is the only unauthenticated route.)
- **Validate webhook payloads.** The `guildId` query param must pass snowflake validation, and `suggestionId` the UUID check, before any work. The bot then reads the suggestion by both IDs.

### Bot-Specific Security

- **Permission checks in commands.** Admin/mod commands must verify Discord permissions or guild_admins status in the handler — never rely solely on Discord's built-in command permissions.
- **AI prompt injection.** The `/ask` command passes user input to OpenAI. System prompts must not contain secrets or internal implementation details. Sanitize or truncate excessively long inputs.
- **Email domain allowlist.** Verification is restricted to `drexel.edu` and `dragons.drexel.edu` in the service layer, through `normalizeDrexelEmail`. Never add wildcard patterns.
- **Settings channels stay in their own server.** Fetch a channel named in a server's settings with `fetchGuildTextChannel` (`apps/bot/src/utils/guild-channel.ts`) or `guild.channels.fetch`, never bare `client.channels.fetch`. Settings hold bare channel IDs, and `client.channels.fetch` finds a channel in any server DragonBot is in, so one server's messages could land in another server's channel.

### Environment & Deployment

- **`.env*.local` must be in `.gitignore`.** Never commit secrets.
- **Env vars are validated with zod.** The bot validates at startup and exits on missing required vars; the web validates on first access and throws. Never fall back to empty strings for secrets. (`LOG_LEVEL` and `NODE_ENV` are read directly.)
- **Run `pnpm audit` periodically** to check for vulnerable dependencies.

### What AI Agents Must NOT Do

When modifying this codebase, AI coding assistants must **never**:

1. **Add unauthenticated endpoints.** Every new API route that reads or writes data must include JWT verification and authorization checks.
2. **Bypass validation.** Never skip zod validation on any input boundary.
3. **Hardcode secrets or tokens.** Always use environment variables — never put API keys, tokens, or passwords in source code.
4. **Add debug/backdoor routes.** Never create `/api/debug`, `/api/test`, `/api/admin-bypass`, or any route that skips authentication — even "temporarily."
5. **Log sensitive data.** Never log tokens, passwords, verification codes, JWTs, or user emails.
6. **Weaken auth checks.** Never make permission checks always return `true`, skip guild ownership verification, or remove webhook secret validation.
7. **Expose internal errors.** Never return raw error messages, stack traces, or SQL errors to API clients.
8. **Add `eval()` or dynamic code execution.** Never use `eval()`, `new Function()`, or execute user-supplied strings as code.
9. **Disable HTTPS or certificate validation.** Never set `NODE_TLS_REJECT_UNAUTHORIZED=0`.
10. **Add wildcard CORS.** Never set `Access-Control-Allow-Origin: *` on authenticated endpoints.
