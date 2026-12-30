# Feature behaviour

Per-feature rules that are easy to break without noticing. The honeypot has [its own page](honeypot.md); XP persistence is in [architecture.md](architecture.md#xp--leveling).

## YouTube Notifications

RSS-based YouTube upload notifications managed entirely via the web dashboard. No Google API key required.

- **Subscriptions:** Admins add YouTube channels on the YouTube page. `POST /api/server/[guildId]/youtube/resolve` resolves URLs/handles/names to channel IDs by scraping page metadata. It reads only the hosts in `YOUTUBE_HOSTS`; anything else typed is looked up as a name.
- **`YouTubeChecker`** (`lib/youtube-checker.ts`) runs at startup and on the 4-hour sync timer, guarded against overlapping runs. It loads subscriptions where both `guilds.is_youtube_enabled` and `is_enabled` are true, fetches feeds sequentially and posts to `notify_channel_id` as plain text (Discord auto-embeds).
- **What gets announced:** every video newer than `last_video_id`, oldest first, at most 5 per subscription per check and only videos under 3 days old. A subscription's first check, or a feed that no longer contains `last_video_id`, sets a baseline without announcing. `last_video_id` is updated before announcing (at most once).
- **Custom messages:** Optional template with `{title}`, `{url}`, `{channel}` placeholders, filled in in one pass. Default: `**{channel}** just uploaded a new video!\n{url}`.
- **Toggles:** `is_youtube_enabled` master switch (on the YouTube page). Individual subscriptions also have `is_enabled`.

## Birthdays

- `/birthday set/remove/view` stores the date on `users` (global per user). `/next-birthdays` lists the next 15 among current members.
- A 29 February birthday is announced and listed on 28 February in years without a 29th (`birthdayInYear` in `utils/birthday.ts`).
- `BirthdayChecker` runs at startup and on the 4-hour timer: for each server with `is_birthday_enabled` and a channel, once it is 9 AM or later in `birthday_timezone` and `last_birthday_check_date` isn't today, it removes `birthday_role_id` from holders whose birthday isn't today, assigns it to today's birthdays, posts `birthday_message` (`{user}`, `{age}`), and records the date. Announcements can be up to 4 hours after 9 AM.
- The date is recorded only once everyone has been announced. After a failure (the channel, one message, Discord or the database), the next check that day tries again for whoever is left. Who was already announced is kept in memory, so a restart between the two announces them a second time. A role that can't be assigned is only logged.

## Academic deadlines

Drexel's academic calendar, read from its website without anyone reviewing it. So whatever is doubtful is left out, and no date is posted from an old copy, except those of a past year that Drexel no longer shows.

- **Source:** `AcademicCalendarService` reads `https://drexel.edu/provost/policies-calendars/academic-calendars/` and the page of the following academic year, if the first one links to it. `CampusPoster` calls `refresh()` at startup and on the 4-hour timer. A successful read counts for the Eastern day; after a failure the next check tries again.
- **Parsing** (`utils/academic-calendar-page.ts`): the columns are found by their header. A row is left out, and logged with the reason, when a date can't be read, its weekday doesn't match, a range ends before it starts, the category is unknown or a cell is empty. Dates for faculty and dates Drexel has not set yet ("TBD") are skipped, and rows that differ only in part of term become one.
- **A page is refused** when it doesn't have exactly one table with the five columns, that table has another one in it, has fewer than 20 good rows, or more than 5% of its rows are left out. It keeps the dates it had, and an error is logged. A next-year page that fails or shows another year doesn't affect the current one.
- **Storage:** `academic_dates`, replaced per page in one transaction and only when something changed. The rows of a page that is no longer read are deleted, such as next year's page once the main page shows that year. Commands and posts use the copy in memory. The table doesn't hold the time of the last read: after a restart, until the first successful read, the time the rows were written is used, which is earlier.
- **When the main page moves on to the next year**, the old year's dates that aren't over stay, so no summer date is lost. They are stored under the page's address with the years after it (`…/academic-calendars/#2026-2027`), which still opens the page, and each is deleted once it is over. They can't be read again, so they are posted however old they are, and the text under them says that the page no longer shows them and when they were read. What the new page has too comes only from there.
- **`/deadlines [category]`:** the next 15 dates, with ranges that are still running, in every server and also with the posts off. It links the page, says when it was read, and says that DragonBot hasn't been able to read it recently when that is over 7 days ago. Dates are plain text, because a Discord timestamp can show another day in another time zone.
- **Posts:** for each server with `is_deadlines_enabled`, `deadlines_channel_id` and at least one of `deadline_categories`, at the first check from 9 AM Eastern on.
  - On Monday: the dates in the seven days from today, with ranges that are still running. If there was no check on Monday, or the server has just turned the posts on, the first check of the week posts them.
  - On any day: "Tomorrow", with the events that start with "Last Day" and are tomorrow. Both go in one message.
  - Nothing to say means no post. The day is recorded in `last_deadlines_check_date` either way.
- **An old copy:** when the main page wasn't read in the last 7 days, nothing is posted and the staff are told ([Posts that fail](#posts-that-fail)). When only next year's page wasn't, the post leaves out its dates; `/deadlines` still lists them, with the warning.

## Campus events

- **Source:** `https://dragonlink.drexel.edu/events.ics`, the public events of about the next seven days. Use this file rather than the RSS feed: it has everything needed and nothing more personal. `CampusEventsService` keeps a successful read in memory for an hour; there is no table. After a failed read, `/events` doesn't try again for a minute; the weekly post does.
- **Parsing:** only the title, times, place, host, link and status. An event is skipped unless it is confirmed, has UTC times and links to `https://dragonlink.drexel.edu/event/<number>`. An email address in a text is dropped. The organisers write these texts, so they go through `escapeText`, and an address in them doesn't become a link.
- **`/events`:** the next events, as many as fit in one embed, and a link to the rest. Works in every server.
- **Weekly post:** for each server with `is_events_enabled` and `events_channel_id`, on `events_day` (0 is Sunday) at the first check from 9 AM Eastern on, recorded in `last_events_post_date`. No events means no post. If the feed can't be read, the staff are told and the next check that day tries again.

For both kinds of posts the day is recorded after the message was sent, as for birthdays: a post that failed is tried again at the next check that day. A post that was sent but couldn't be recorded isn't repeated, unless the bot restarts in between. The two are checked separately, so one failing doesn't stop the other.

Pages and feeds are fetched with `fetchText`: 15 seconds, 2 MB, redirects only within the same origin.

## Profiles

- Students edit their profile on the dashboard. `/whois` is the only place that shows it to others: anyone can look up a member of the current server, and the reply is visible to the channel. The person looked up isn't told.
- **Hide my profile** on the profile page sets `users.is_profile_disabled`. `UserService.getProfile` then refuses, so `/whois` shows nothing of the profile, also when its owner asks. Everything that shows a profile must go through `getProfile`.
- Hiding covers the profile, not the birthday (`/birthday view`, `/next-birthdays`, announcements) or the leaderboards.

## Suggestions

- **`/suggest <suggestion>`:** Creates a `suggestions` entry (fails when `is_suggestions_enabled` is false). If `mod_notes_channel_id` is set, posts an embed there with thumbs-up/thumbs-down reactions.
- **Status workflow:** `pending` → `approved` / `rejected` / `completed` / `archived`. The dashboard filters, changes status and archives/unarchives.
- **A new status** makes the web app call `notifySuggestionStatus`, once per real change: setting the same status again sends nothing, and two people making the same change together send one request. The bot (`SuggestionUpdates`) reads the row again, then:
  - sends the author a DM for `approved`, `rejected` and `completed`. `pending` and `archived` send none, and no status does if the author has left the server. Closed DMs are ignored.
  - changes the Status field of the staff post, for every status, if the post is among the latest 100 messages of the current mod notes channel.
- The bot remembers in memory which status it last passed on, so a repeated request sends nothing. One suggestion causes at most five DMs a day; the staff post still follows every change. After a restart, a repeated request could send the DM once more. Nothing retries a request or a DM that failed: `/suggestions` always shows the stored status.
- Needs `BOT_WEBHOOK_URL` and `BOT_WEBHOOK_SECRET`. Without them nobody is told, although `/suggest` and the dashboard say that a DM follows.
- **`/suggestions`:** the caller's 10 latest suggestions in the server with their statuses, visible only to them. Also works while suggestions are turned off.

## Reports

A member right-clicks a message, chooses Apps, then **Report to moderators** (`commands/report.ts`), and can add a note. The bot posts the report to `reports_channel_id` and confirms it privately. Off (`is_reports_enabled`) or without a channel, it sends the member to the server's staff.

- **Refused:** the member's own messages, DragonBot's messages, and Discord's own notices (joins, pins). Webhook messages can be reported.
- **The message is kept as it was when the menu was opened**, so deleting it before the modal is sent loses nothing. In memory only: 15 minutes, one message per member and server, 500 in all.
- **What is stored:** a `reports` row with IDs and the status. The text, the attachments' names and the note are only in the staff post, shortened and escaped to fit. Logs name a report by its row and server, never the text or the people.
- **The channel must be hidden from ordinary members:** from @everyone, `verification_role_id` and `intro_role_id`. If it isn't, or the post fails, the member is told that the report wasn't delivered, staff get a notice in the log channel ([Posts that fail](#posts-that-fail)) that says why, without anything from the report, and the row is removed so the member can try again.
- **Limits:** five delivered reports an hour per member and server, counted in memory. A member can report the same message once.
- **Claim and Close** need Kick Members, Ban Members, Moderate Members, Manage Messages, Manage Server, Administrator or the `moderation` scope, checked at every press. The status changes only if nobody else was first, and the post is redrawn from the stored row. Anyone with access can close a claimed report.
- **Retention:** the 4-hour timer deletes rows older than 90 days (`REPORT_RETENTION_DAYS`). The staff posts stay; their buttons then say that the report is gone and disappear.

## Polls

`/poll` (`skipDefer`): reaction polls with no database and no dashboard. No options gives thumbs-up/down; up to 20 options with emoji support (Unicode, custom emoji, guild shortcodes, fallback to regional indicators A-T, also for an emoji that an earlier option has). Deleting the message loses the votes.

## Ask

`/ask` answers verified users through OpenAI (`AIService` in `lib/openai.ts`), with a web search when the model wants one.

- **Limits** (`ASK_LIMITS`, `QUESTION_MAX`): 1,000 characters a question; 3 questions a minute and 20 a day per user, in all servers together; 200 a day per server. A day is 24 hours from the first question. A question that got no answer because of an error counts only toward the minute. The counts are in memory, so a restart clears them. The refusal says when to ask again.
- The limits don't cap the total cost. That is the budget of the OpenAI project.

## Scheduled Messages

- `SchedulerManager` (`lib/scheduler.ts`) keeps node-cron jobs in memory; content is cached per job, so firing reads no DB row (it writes `last_run_at`).
- The bot gives node-cron the days of the week written out (`toNodeCron` in `utils/cron.ts`), because node-cron reads a range that ends in 7 wrongly: "5-7" is Friday to Sunday here. An expression it can't read is logged and skipped; the dashboard refuses the same ones (`cronExpressionSchema`).
- On startup: loads all enabled schedules. `scheduler.reload()` (full diff against the DB; no guild argument) runs on the 4-hour timer, on `/admin reload`, and on every webhook reload.
- **Webhook-triggered reload:** schedule routes call `notifyBotReload`, which POSTs `{BOT_WEBHOOK_URL}/webhook/reload?guildId=<id>`. **`BOT_WEBHOOK_URL` must be the bot server's origin (port 3001), not the Next.js app (3000), and must not end in `/webhook`.**
- `/schedule list` and `/schedule test <id>` are the only bot-side commands; creation and editing are web-only.
- Supports plain text (at most 2000 characters, Discord's limit) and embed messages (4000 characters, color, title). The dashboard checks an update against the stored row (`apps/web/src/lib/text-limits.ts`). `/schedule test` says why a message wasn't sent.

## Audit Logging

Embeds match the original bot: author header with avatar, structured fields, and an ID code block (`js` highlighting) at the bottom, built with `utils/log-embeds.ts`. Handlers call `logging.shouldLog(guildId, key)` then `logging.sendLogEmbed(...)` for the nine `LogEventType` keys listed under the guilds table. A kick can produce two entries (`member_leave` "Member Kicked" and `kick`).

## Posts that fail

When a scheduled message, a birthday announcement, a YouTube post, the deadline reminders, the weekly events or a member's report aren't sent, `LoggingService.sendPostFailure` puts a "Post Not Sent" notice with the reason in the server's log channel. It needs logging on and a log channel, whatever the event toggles, and comes at most once a day for the same post and reason (counted in memory, so a restart starts again). `/schedule test` answers in its own reply and sends no notice. A YouTube post isn't tried again; birthdays, deadlines and events are, at the next check that day.

## Who a message pings

Messages ping nobody unless they say so: `allowedMentions` in `client.ts` is empty, and `utils/mentions.ts` has the exceptions. A new message that should ping someone passes its own `allowedMentions`.

- **@everyone and @here** never ping, in any message DragonBot sends.
- **Scheduled messages** ping every role and user they mention (`ROLE_AND_USER_MENTIONS`).
- **Welcome, birthday and YouTube templates** ping the roles and users the template itself mentions, and the member the message is about (`templateMentions`). A mention in the text put into a placeholder, such as a video title, pings nobody.
- **Embeds** never ping, whatever they mention: suggestions and the DMs about them, reports, polls, level-ups, `/mod talk`, `/ask` answers and logs are embeds.

## Ban Sync

- A ban is copied only when the server it happened in has `is_ban_sync_enabled` on, to every other server that has it on. A server with it off neither sends nor receives bans.
- A copied ban's reason starts with "Ban sync from guild". `guildBanAdd` marks and logs it like any ban but doesn't copy it on (`isBanSyncReason`).
- Honeypot bans are never copied. Unbans aren't copied either.
- Anyone who may change the Moderation settings can turn it on; there is no list of approved servers.

## Verification

- Only one bare `drexel.edu` or `dragons.drexel.edu` address is accepted (`utils/drexel-email.ts`: no display names, lists or other subdomains, 254 characters at most). The trimmed, lowercase form is what gets stored and mailed
- Codes are 6 hex characters, 30-min expiry. The fifth wrong entry deletes the code
- The 4-hour timer deletes expired rows in `verifications`, with their email addresses
- Requesting a code is limited to one a minute and five a day per user, and three a day per mailbox from all users (`+tags` count as the same mailbox: `mailboxOf` in `@dragonbot/db/contracts`, which the statistics below use too). A day is 24 hours from the first request. A failed send counts only toward the one-minute wait. The counts are in memory, so a restart clears them
- The bot's owner sees which addresses verified more than one Discord account on `/dashboard/admin` (`BOT_OWNER_IDS`, see [deployment.md](deployment.md#environment-variables)). `users.email` holds only an account's latest address, so earlier ones don't count
- When the email provider refuses the email, the code is deleted, the user is told it was not sent, and the provider's reason is logged as "Verification email failed" without any address
- Verification syncs across all servers with sync enabled; `/verify sync` applies the role in the current server

## Intro Gate

In `intro_channel_id`, `messageCreate` runs `validateIntroduction` with the five `intro_*` thresholds. A threshold of 0 turns its check off. Letters and digits of every script count; Chinese, Japanese, Thai, Lao, Khmer and Burmese text, which has no spaces, is split into words with `Intl.Segmenter`. The filler words it leaves out are English. A pass assigns `intro_role_id`; a failure deletes the message and DMs the reason with the original text.
