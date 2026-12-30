# Dashboard

The Next.js app in `apps/web`. Routes and permissions are in [permissions-and-auth.md](permissions-and-auth.md).

## Web modules

| Path | Contents |
|---|---|
| `middleware.ts` | CSRF Origin check and per-IP rate limits for `/api/*` |
| `lib/env.ts` | Lazy zod-validated `env` Proxy |
| `lib/db.ts` | Lazy `db` Proxy over `createServerlessClient` |
| `lib/auth.ts` | `signJwt`, `verifyJwt`, `getLogoutSession` (no revocation check), `endAllSessions` (logout: writes `users.jwt_invalid_before`), `getAuthenticatedUser` (checks `users.jwt_invalid_before`), session cookie helpers |
| `lib/bot-owner.ts` | `isBotOwner(discordId)`: whether the user is in `BOT_OWNER_IDS`. Unset means nobody |
| `lib/verification-stats.ts` | `getVerificationStats()`: groups verified accounts by mailbox (`mailboxOf`) for the bot owner's page. Its query and response hold email addresses: never log them |
| `lib/discord.ts` | Discord REST v10 with the bot token: `checkGuildPermission`, `getUserGuildPermissions`, `isGuildMember`, `checkGrantableRole`, `getDiscordUser`, `resolveDiscordUser` and `resolveDiscordUsersWithin` (10-min cache; user lookups share Discord's 30-per-second bucket: they wait when it reports none remaining and retry a 429 up to twice when told to wait 5 s or less), `getGuildIconUrl`; `createDiscordLookupMemo()` gives a per-request `DiscordLookupMemo` (successful guild and member lookups only, never kept across requests) that the permission, membership and icon calls accept. A permission check asks for the server, the member and the `guild_admins` row at the same time; with `oneByOne`, which `/api/guilds` uses for its many servers, it asks for each only when the one before calls for it |
| `lib/log-error.ts` | `logError(context, err)`: one server log line for a failure the browser hears about only in general terms, without tokens, sessions, query values or email addresses. Sign-in, logout, Discord lookups and the leaderboard's name store use it; user lookups log at most once a minute |
| `lib/bot-webhook.ts` | `notifyBotReload(guildId)`, and `notifySuggestionStatus(guildId, suggestionId)` after a suggestion's status really changed: POST to the bot that the response doesn't wait for; `after()` keeps the function running until the bot answers, for up to 10 s. Its failures only show in the server log, so pages must not claim that the bot has the change |
| `lib/rate-limit.ts` | `isRateLimited` (fixed window, in-memory per instance) |
| `lib/validators.ts` | `DISCORD_SNOWFLAKE_RE`, `cronExpressionSchema`, `embedColorSchema`, `profileUpdateSchema`, `guildSettingsUpdateSchema` |
| `lib/route-guard.ts` | Guild route guard: `authenticateGuildRequest` (401, then 404 for a bad snowflake or UUID param), `requireGuildAccess` (adds the 403 permission check), per-route frozen error bodies (`FEATURE_ROUTE_BODIES`, `SETTINGS_ROUTE_BODIES`, `DISCORD_ROUTE_BODIES`; routes differ on purpose), `parseJsonBody(request, schema)` (a body that isn't JSON fails like one that breaks the schema), `invalidDataResponse` (400 zod body) |
| `lib/safe-rows.ts` | `toSafeGuild`, `toSafeUser`: denylists that strip server-only columns before a row is sent to the browser; add each new sensitive column here |
| `lib/guild-settings.ts` | Types for the settings page: `GuildSettings` (derived from `GuildRow`, without the columns the page doesn't use, so a new settings column appears in it by itself), `DiscordChannel` (the one client channel type; also used by the schedules and YouTube pages), `DiscordRole` |
| `lib/settings-patch.ts` | `buildSettingsPatch(settings, saved, hasDiscordData)`: the settings page's PATCH body: only the settings this tab changed, so a manager needs only the scopes of what they edit and an old tab doesn't undo another admin's change. A save that turns a feature on sends all of that feature's settings. Channel and role IDs go only with Discord data. `settingChanged` compares one setting by value. Pinned by `tests/lib/settings-patch.test.ts` |
| `lib/profile-patch.ts` | `Profile`, and `buildProfilePatch(profile, saved)`: the profile page's PATCH body, only the fields this tab changed. The birthday goes as a whole when any part of it changed. So a stored description over the limit stops a save only once it is edited. Pinned by `tests/lib/profile-patch.test.ts` |
| `lib/saved-row.ts` | `withNewerEdits(current, sent, stored, groups?)`: what the settings and profile forms show after a save: the stored row, but for fields edited while the save ran, which stay unsaved edits |
| `lib/form-classes.ts` | Shared Discord-style class strings: `FIELD_LABEL_CLASS`, `TEXT_INPUT_CLASS`, `SELECT_CLASS`, `TEXTAREA_CLASS`, `COLOR_INPUT_CLASS`, `FIELD_HINT_CLASS`, the four button colours (use `Button`), and `ROW_BUTTON_CLASS` / `ROW_SELECT_CLASS` for the small controls in a list row |
| `lib/announce.ts` | `announce(text, urgency?)`: has screen readers say a text, from any client code. `"assertive"` interrupts: for errors |
| `lib/use-focus-fallback.ts` | `useFocusFallback(find)`: when the focused control is removed from the page (a closed editor, a deleted row, the save bar), moves the focus to the element `find` returns, without scrolling |
| `lib/client-fetch.ts` | Browser fetch helpers: `redirectIfUnauthorized(res)` (on a 401 sets `window.location.href = "/"` and returns true; used by every first load: the settings page, `lib/page-loads.ts` and `loadFeatureList`), `getSameOrigin`, `sendJson(url, "POST" \| "PATCH", body)`, `sendDelete` (raw `Response`, `credentials: "same-origin"`), `refusalText(res, fallback)` (the error to show for a refused request, whatever its body) |
| `lib/feature-list.ts` | Schedules and YouTube pages' list helpers, called with the page's setters: `loadFeatureList` (list + `/discord` + optional extra GET in one `Promise.all`; 403 "No permission.", any other failure of the list or the extra GET "Failed to load."; a failed `/discord` leaves the channels empty), `createFeatureItem`, `toggleFeatureItem`, `saveFeatureItemEdit`, `deleteFeatureItem` (per-page success text; a failure always sets an error message, the route's own when it sends one; optional `onChanged`, which only schedules uses for its note about the bot), `filterTextChannels` (text + announcement). Requests and setter order pinned by `tests/lib/feature-pages.test.ts` |
| `lib/page-loads.ts` | The single-request pages' first loads, called with the page's setters: `loadGuildList` (dashboard layout), `loadProfile`, `loadSuggestions`, `loadVerificationStats`, `loadServerLeaderboard` and `loadPublicLeaderboard` (one page; return their cancel function; both leaderboard pages call them through `useLeaderboardPage` in `lib/use-leaderboard-page.ts`, which keeps the page's state). A response that isn't ok never becomes data. Pinned by `tests/lib/feature-pages.test.ts` |
| `lib/cron-text.ts` | `cronToHuman` (schedules list: "Daily 9AM"), `describeCron` (CronBuilder preview: "At 9 AM, every day"), shared `formatTime12h(h, m, { spaced })` and `cronDays` (a day-of-week field as day numbers, or null). A cron they can't describe for certain is shown as it is: a day of the month, a month, lists of times, or steps on days. 7 is Sunday, also at the end of a range. The two formatters differ on purpose; pinned by `tests/lib/cron-text.test.ts` |
| `lib/timezones.ts` | `TIMEZONES`: the 10 dropdown timezones (schedules form and editor, settings birthday timezone) |
| `lib/unsaved-changes.ts`, `lib/use-unsaved-changes.ts` | `useUnsavedChanges(dirty)`: while a page holds unsaved edits (settings, profile), asks before a link, Back or Forward leaves it, and has the browser ask before the tab closes or reloads. Back and Forward need a browser with the Navigation API. Code that leaves by itself, such as the logout button, calls `confirmLeave()` first. Pinned by `tests/lib/unsaved-changes.test.ts` |
| `lib/viewer-scopes.ts` | `canWriteScope(viewerScopes, scope)`: whether a feature page shows its write controls (`grantsScope`: the scope or `*`; grants not known yet count as allowed, the server still enforces), `missingFieldScope(viewerScopes, fields)`: the first scope the caller lacks for a settings panel's fields, or null, `missingScopeNote(scope)` ("You need the {scope} permission to make changes.", or full access for `*`); pinned by `tests/lib/viewer-scopes.test.ts` |
| `lib/use-viewer-scopes.ts` | `useViewerScopes(guildId)`: reads `viewerScopes` from `GET /api/server/[guildId]` for the schedules and suggestions pages (the YouTube page reads it from its existing extra GET); any failure leaves it unknown |
| `lib/suggestion-filters.ts` | `STATUS_FILTERS` (`"all"` + `SUGGESTION_STATUSES`) and `StatusFilter` for the suggestions page tabs; the status dropdown's 4 values (no `archived`) stay in the page |
| `app/api/**/route.ts` | API routes, listed in [permissions-and-auth.md](permissions-and-auth.md#api-routes) |
| `app/page.tsx`, `app/oauth/page.tsx`, `app/not-found.tsx` | Landing page; token exchange page; the 404 page |
| `app/**/layout.tsx` | Besides the root and the dashboard shell, these only set a page's title. The pages are client components and can't have metadata, so a new page needs one; `tests/components/page-titles.test.ts` checks that each title is there and different |
| `app/dashboard/layout.tsx` | Discord-style shell: a server rail (round icons, selection pill, fixed tooltips) and a sidebar with the open server's pages and a user panel (`GET /api/guilds`, `GET /api/auth`, once per dashboard visit: links are `next/link` `<Link prefetch={false}>`, so the layout stays mounted; active links follow `usePathname`); a drawer below `md`, which Escape closes and behind which the page is `inert`. The first Tab stop is a skip button, not a link, because the settings page keeps its panel in the hash. Tested by `tests/components/dashboard-layout.test.ts` and `tests/dom/layout.test.tsx` |
| `app/dashboard/page.tsx` | Redirects to the profile |
| `app/dashboard/error.tsx` | What a dashboard page that broke while drawing shows, with the sidebar still there |
| `app/dashboard/profile/page.tsx` | Profile editor |
| `app/dashboard/admin/page.tsx` | Verification statistics for the bot's owner. The sidebar links to it when `GET /api/auth` says `is_bot_owner`. Anyone else who opens it gets the site's 404 page |
| `app/dashboard/server/[guildId]/` | `page.tsx` (settings), `schedules/`, `suggestions/`, `youtube/`, `leaderboard/` |
| `app/leaderboard/[guildId]/page.tsx` | Public leaderboard |
| `components/ui/` | The shared controls, described in [The UI kit](#the-ui-kit) |
| `components/schedule-fields.tsx`, `components/subscription-fields.tsx` | `ScheduleFields`, `SubscriptionFields`: the fields of a schedule and a YouTube subscription, used by both the create form and the editor. They take a draft and report patches |
| `components/cron-builder.tsx` | `CronBuilder` ("At a time", "Repeating" and "Advanced": `single`, `multiple` and `advanced` in the code; a cron the pickers can't hold opens in advanced and is kept; preview text from `describeCron` in `lib/cron-text.ts`) |
| `components/leaderboard-table.tsx` | `LeaderboardTable({ entries, startRank })`: the table both leaderboard pages render. Long names are cut short, so level and XP stay visible on a phone (each page keeps its own loading, error, empty state, header and footer); pinned by `tests/components/leaderboard-table.test.ts` |
| `components/leaderboard-pager.tsx`, `lib/leaderboard.ts` | Leaderboard paging (10 rows a page) and name lookup, described in [architecture.md](architecture.md#xp--leveling) |
| `components/settings/` | Controls only the settings page uses: `Section`/`Divider`, `PlaceholderTextarea` (the message editor; `lib/message-format.ts` turns a stored message into its HTML and back), `TagInput`, `EventPicker` (a switch per `LOG_EVENTS` key) |
| `components/settings/panels/` | One panel per feature (`members.tsx`, `moderation.tsx`, `community.tsx`, `campus.tsx`, `commands.tsx`) and `index.ts`: `SETTINGS_PANELS` (id, label, description, group, `fields`, optional `isOn`, `keywords`, `Component`) and `SETTINGS_GROUPS`. `tests/components/settings-panels.test.ts` checks every saved setting belongs to exactly one panel |

## Shared package (`packages/db/src`)

- `schema.ts` — all tables, `GuildRow`
- `client.ts` — `createBotClient(url)` (postgres-js), `DrizzleClient`; logs every query with `console.log`
- `serverless.ts` — `createServerlessClient(url)` (neon-http, no transactions); subpath `@dragonbot/db/serverless`
- `permissions.ts` — `PERMISSION_SCOPES`, `PermissionScope`, `FIELD_SCOPE_MAP`, `grantsScope`, `requiredScopesForFields`, `missingScopes`; subpath `@dragonbot/db/permissions`
- `honeypot.ts` — `HONEYPOT_ACTIONS`, `HoneypotAction`, `HONEYPOT_CONFLICT_FIELDS`, `findHoneypotChannelConflict`, `REPEAT_SPAM_MATCH_MODES`/`RepeatSpamMatchMode`, `REPEAT_SPAM_MIN_CHANNELS`, `REPEAT_SPAM_MAX_CHANNELS`, `REPEAT_SPAM_DEFAULT_CHANNELS`, `isRepeatSpamArmed`; subpath `@dragonbot/db/honeypot` (no imports, so client components may use it)
- `contracts.ts` — `LOG_EVENTS`/`LogEventType`, `SUGGESTION_STATUSES`/`SuggestionStatus`, `DISCORD_SNOWFLAKE_RE`, `UUID_RE`, `YOUTUBE_CHANNEL_ID_RE`, `MONTH_NAMES`, `DAYS_IN_MONTH`, `mailboxOf`; subpath `@dragonbot/db/contracts`
- `logger.ts` — `NeonActivityLogger` (Drizzle logger shared by both clients; not in the barrel)
- `index.ts` — barrel of all of the above

The package ships TypeScript source (`exports` point at `src/*.ts`; web uses `transpilePackages`). `drizzle.config.ts` loads the repo-root `.env`. Migrations are in `packages/db/drizzle/`; see [deployment.md](deployment.md#schema-changes).

## Web UI

- Every page except `app/layout.tsx` and `app/page.tsx` is a client component that fetches `/api/*` in `useEffect`. **Discord's refreshed dark theme** via Tailwind v4 tokens in `globals.css` (`dc-bg-primary` content, `dc-bg-secondary` cards, `dc-bg-tertiary` sidebars, `dc-bg-floating` menus, `dc-mention` pills, `dc-accent`, …) and the gg sans font stack.
- **Server rail and sidebar** (`dashboard/layout.tsx`, responsive): `next/link` navigation, so `GET /api/guilds` and `GET /api/auth` run once per dashboard visit (each page handles its own 401); admins see Settings, Schedules, YouTube, Suggestions and Leaderboard; members see Leaderboard only.
- **Server settings:** one panel at a time, picked from a grouped nav (Members: Verification, Welcome Messages, Intro Gate; Moderation: Moderation, Reports, Honeypot, Audit Log; Community: XP & Levels, Birthdays, Suggestions, Deadlines, Campus Events; Commands: AI Ask, Off-Topic) with search, a full dot for on, an empty ring for off and a diamond for unsaved changes per panel, each with hidden text for screen readers; the URL hash names the open panel. Edits on every panel are kept until saved, by the unsaved-changes bar (`SaveBar`). A panel whose scope the viewer lacks is read-only: a note names the scope, `ReadOnlyPanel` (`components/ui/read-only.tsx`) disables its controls, and the nav shows a lock. A new control that isn't a native input, select or button must check `useReadOnly()`. To add a feature, write a panel and add it to `SETTINGS_PANELS`. Channel/role pickers come from Discord; role and channel IDs are sent only when that data loaded, and a banner says so when it didn't (DragonBot not in the server or without View Channels). `PlaceholderTextarea` (used only by the settings page): contenteditable with channel pills, `{member}/{server}` buttons and a `#` channel search that inserts `<#id>` (arrow keys and Enter; Tab always moves on; while it is open the editor is a combobox that points at the highlighted channel); Discord channel links written as markdown show as pills and are saved back unchanged.
- **Schedules:** create, edit, toggle, delete (`ConfirmDialog`); `CronBuilder`; plain textarea for the message. **YouTube:** module toggle (`isYoutubeEnabled` via `PATCH /api/server/[guildId]`), resolve-then-add, per-subscription toggle/edit/delete. **Suggestions:** filter, status, archive, with a note that a new status messages the student. Changes to one suggestion are sent one after the other, so its card ends with the status that is stored. Without the page's scope (`schedules`, `youtube`, `suggestions`; `*` always passes) the three pages hide their create, edit, toggle and delete controls (the YouTube module toggle is disabled) and show "You need the {scope} permission to make changes." **Profile:** Drexel-specific Year/Plan/College dropdowns, birthday, and the switch that hides the profile from `/whois`. **Leaderboards:** `/dashboard/server/[guildId]/leaderboard` (members) and public `/leaderboard/[guildId]`.

## The UI kit

Every page builds its forms and messages from `components/ui/`. The controls carry the names, states, keyboard use and announcements, so a page can't forget them.

| Component | Use |
|---|---|
| `Field` | A label with its control, hint and error, all connected. Spread the first argument of its child function on the control. For anything that isn't an input, select or textarea, pass `custom` and name the control with the label's ID |
| `NumberField` | A whole number in a range. Keeps the text as typed, shows an error beside it while it is out of range, and changes it to the nearest valid number when the field is left. `min` and `max` must match the route's zod schema |
| `ChannelSelect`, `RoleSelect` | A `Field` with a searchable picker. `required` removes the Clear button. Every channel picker offers text and announcement channels, the ones DragonBot posts in; `textOnly` leaves announcement channels out, for the honeypot. `lib/feature-list.ts`'s `filterTextChannels` is the one rule |
| `SinglePicker`, `MultiPicker` (`picker.tsx`) | The pickers themselves. They show a stored ID they can't resolve as "Unknown …". Options come from `picker-options.ts` |
| `TimezoneSelect` | The timezone dropdown. A stored timezone outside `TIMEZONES` is offered as an extra option, so it shows and is kept |
| `Switch`, `Toggle` | An on/off switch, and the same with a visible label and description. `busy` turns it off while saving without losing the focus |
| `Button` | Primary, secondary, success or danger. Use `inactive`, not `disabled`, for a button that turns off after a press: a disabled button loses the focus |
| `ConfirmDialog` | The question before a delete, on the browser's modal `<dialog>`. Render it while the question is open. With `undoable` its button isn't red |
| `SaveBar` | The unsaved-changes bar with Save and Reset, and the result of a save. It is under the mobile menu; the page needs `pb-28` below its content |
| `StatusBanner`, `PageSpinner`, `LoadError` | The result of an action, the loading state and a failed load with its Try again button. Each is announced when it appears, and an error banner scrolls into view |
| `MissingDiscordData` | The note that a server's channels (and roles) couldn't be loaded, with a Try again button |
| `RowActions` | Edit, on/off and delete for a list row, named after the row |
| `ReadOnlyPanel` | A settings panel the viewer can't change |
| `Announcer` | The live regions behind `announce()`. Mounted once, in `app/layout.tsx` |

Focus rules: opening a form or editor puts the focus on its first field, and closing it goes back to the button that opened it. When the focused control goes away, the page's `useFocusFallback` puts the focus on the page's heading. `globals.css` draws the outline for keyboard focus; text fields colour and thicken their border instead.

Colours: use the `dc-*` tokens in `globals.css`, never a raw hex class. `dc-accent`, `dc-success` and `dc-danger` are for dots, tints and edges; coloured text uses their `-text` tokens, filled buttons the `-fill` ones, and fields `dc-field-border`. `tests/components/contrast.test.ts` checks the contrast (4.5:1 for text, 3:1 for field edges) and that components use the tokens.

## Environment access

`env` and `db` are Proxies that validate and connect on first use, not on import. `lib/auth.ts` reads `env.JWT_SECRET` on first use too, so `next build` needs no environment variables. Keep it that way: don't read `env` or `db` while a module loads.

## UI direction

New and changed pages follow these principles:

1. **One kit.** Use the settings page's controls and the `dc-*` tokens. No page writes its own switch, modal, banner, spinner or hex colour.
2. **A failure never looks like data.** Every load has three visible states: loading, error with a retry, and empty.
3. **Say only what is known.** "Saved" when the row is saved, not "synced" on a guess.
4. **Accessible by construction.** Labels, names, dialog behaviour and announcements come from the shared controls.
5. **Phone first for what students open:** the public leaderboard and the profile. Nothing overflows at 320 px.
