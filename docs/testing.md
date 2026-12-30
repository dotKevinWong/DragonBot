# Testing

Vitest in both apps. Bot tests are in `apps/bot/tests/` and mirror `src/`; web tests are in `apps/web/tests/`. No test needs a database server, network access or environment variables.

```bash
pnpm test                                                 # both suites
pnpm --filter bot exec vitest run tests/config.test.ts    # one bot file
pnpm --filter web exec vitest run tests/lib/auth.test.ts  # one web file
```

CI runs both suites on pull requests and on main.

## The bot's runner

`apps/bot/vitest.config.ts` splits the bot's files into two projects:

- **shared**: most files. They run in worker threads without isolation, so discord.js loads once per worker instead of once per file. This cut the suite from 5.9 s to 3.8 s.
- **isolated**: files that mock modules or reset the module registry (`vi.mock`, `vi.resetModules`, `vi.stubGlobal` and similar). The config finds them by scanning the test files, so a new one needs no list edit.

`tests/setup-shared.ts` restores timers, spies and stubs after each shared file. It can't undo globals or prototypes you change by hand, or module-level state in `src`, so **restore those yourself** in `afterEach`. If a test passes alone and fails in the full run, look for a leak first: `npx --no-install vitest run --sequence.shuffle.files` from `apps/bot` helps find it.

A test that starts a server must listen on `127.0.0.1`, the address it sends requests to. On every address, macOS may pick a port that another program already holds on `127.0.0.1`, and that program then answers.

The web suite runs each file in its own worker thread, in Node, with a longer time limit for slow CI machines. Threads take about 5.0 s where processes, Vitest's default, take 5.9 s. A thread can't change the time zone, so `apps/web/vitest.config.ts` sets UTC for all of them.

## Tests in a DOM

`apps/web/tests/dom/` renders components and whole pages in jsdom, presses keys with `user-event`, and checks the focus, what screen readers are told, and axe's accessibility rules. Start a new file with `// @vitest-environment jsdom` and use `helpers.tsx`: `show` renders with the live regions, `mockApi` answers `fetch`, `announced()` lists what was said and `expectNoAxeViolations()` runs axe. jsdom has no layout and no modal dialogs, so colours, sizes, what covers what, and the browser's own dialog behaviour need a look in a real browser.

## Repository tests

`tests/repositories/` runs the repositories against PGlite, a Postgres that runs in the test process and in memory. `createTestDb()` in `tests/helpers/test-db.ts` starts one and creates the tables with the committed migrations. It is slow to start, so call it once per file and empty the tables between tests. PGlite isn't the bot's driver: a test there checks the SQL and the column types, not postgres-js or Neon.

## Fixtures

`tests/fixtures/` holds shortened copies of the pages and feeds the bot reads: both academic calendars and DragonLink's events, with their real markup. Keep them small and without names or addresses of people. `fixture(name)` in `tests/helpers/fixtures.ts` reads one.

## What the tests pin

- `tests/events/log-embed-snapshots.test.ts` pins every log embed. Update the snapshot only for an intended change.
- `tests/events/message-create.order.test.ts` pins the order of the `messageCreate` checks. See [honeypot.md](honeypot.md).
- `apps/bot/tests/db/contracts.test.ts` pins the exports of `@dragonbot/db`.
- `apps/bot/tests/db/migrations.test.ts` checks that the committed migrations match `schema.ts`.
- `apps/bot/tests/index.test.ts` pins constructor argument order and the startup sequence.
- `apps/web/tests/components/settings-panels.test.ts` checks that every saved setting belongs to exactly one panel.

## The web snapshots

`apps/web/tests/**/__snapshots__` hold today's output of the dashboard code that has no simpler check. They catch faults that line coverage doesn't show.

| Test file | Snapshots |
|---|---|
| `components/feature-page-scopes.test.ts` | The HTML of the schedules, YouTube and suggestions pages, one per page state |
| `components/leaderboard-table.test.ts` | The leaderboard table's HTML, one per fixture |
| `lib/feature-pages.test.ts` | Every request, redirect and state change of the pages' loads and handlers, one per scenario |
| `lib/cron-text.test.ts` | The two cron texts over a generated matrix, and the 12-hour times |
| `lib/settings-patch.test.ts` | Which honeypot fields a save sends, over every combination |

After an intended change, run the file with `-u`, then read the snapshot diff before you commit it. With `CI` set, Vitest fails on a missing snapshot instead of writing it. The HTML is split to one tag per line, so a small change gives a small diff. The snapshots are in English and UTC, whatever the machine uses.

## Coverage

The coverage tool is not a dependency. To measure, install `@vitest/coverage-v8` at the installed Vitest version in a throwaway copy of the repo. Baseline on 2026-12-30, before the audit's changes, as lines / branches / functions: bot 73.1 / 92.2 / 86.9 %, web 66.1 / 89.8 / 42.1 %.

Not covered at all: the bot's loader. Test it first when you change it.
