import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { GuildSettings } from "@/lib/guild-settings";

// The settings page for a caller with some scopes: panels they can't change are read-only. Effects do
// not run in renderToStaticMarkup, so the page's state is seeded through its useState calls, in order.

const seed = vi.hoisted(() => ({ values: [] as unknown[], dirty: [] as boolean[] }));

vi.mock("@/lib/use-unsaved-changes", () => ({ useUnsavedChanges: (dirty: boolean) => { seed.dirty.push(dirty); } }));
vi.mock("next/navigation", () => ({ useParams: () => ({ guildId: "222222222222222222" }) }));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (init: unknown) => (seed.values.length > 0 ? [seed.values.shift(), () => {}] : actual.useState(init)),
  };
});

import SettingsPage from "@/app/dashboard/server/[guildId]/page";
import { SETTINGS_PANELS } from "@/components/settings/panels";

const ROLE = "200000000000000001";
const SETTINGS = {
  guildId: "222222222222222222",
  guildName: "Test Guild",
  verificationRoleId: ROLE,
  isVerificationSyncEnabled: true,
  welcomeChannelId: null,
  welcomeMessage: "Welcome",
  logEvents: ["ban"],
  introRoleId: ROLE,
  introMinChars: 24,
  introMinWords: 5,
  introMinSubstantiveWords: 3,
  introUniqueWordRatio: 50,
  introMaxRepeatedCharPct: 50,
  honeypotAction: "kick",
  repeatSpamChannelCount: 3,
  repeatSpamMatchMode: "ignore_case",
  offtopicImages: ["https://example.com/a.png"],
  xpMin: 15,
  xpMax: 25,
  xpCooldownSeconds: 60,
  xpExcludedChannelIds: [],
  xpExcludedRoleIds: [ROLE],
  birthdayTimezone: "America/New_York",
  deadlineCategories: ["registration", "coop"],
  eventsDay: 1,
} as unknown as GuildSettings;

function render(panelId: string, viewerScopes: unknown, edited: GuildSettings = SETTINGS): string {
  // settings, savedSettings, viewerScopes, channels, roles, loading, saving, error, message, hasDiscordData, activeId
  const roles = [{ id: ROLE, name: "Verified", color: "#5865f2" }];
  seed.values = [edited, SETTINGS, viewerScopes, [], roles, false, false, null, null, true, panelId];
  const html = renderToStaticMarkup(createElement(SettingsPage));
  expect(seed.values).toEqual([]);
  return html;
}

/** The open panel's controls (the HTML after the page's heading). */
const panelHtml = (html: string) => html.slice(html.indexOf("</header>"));

const SCOPE_OF: Record<string, string> = {
  verification: "verification", welcome: "welcome", "intro-gate": "intro_gate", moderation: "moderation", honeypot: "*", logging: "logging",
  xp: "xp", birthdays: "birthday", suggestions: "suggestions", ask: "ai", offtopic: "offtopic",
  reports: "moderation", deadlines: "campus", events: "campus",
};

describe("settings page panels by scope", () => {
  it.each(SETTINGS_PANELS.map((p) => p.id))("%s is read-only without its scope, and editable with it", (id) => {
    const scope = SCOPE_OF[id]!;
    const others = Object.values(SCOPE_OF).filter((s) => s !== scope && s !== "*");
    const note = scope === "*" ? "You need Manage Server or full dashboard access to make changes." : `You need the ${scope} permission to make changes.`;

    const readOnly = panelHtml(render(id, others));
    expect(readOnly).toContain(note);
    expect(readOnly).toContain('<fieldset disabled=""');
    expect(readOnly).not.toContain('contentEditable="true"');
    expect(readOnly).not.toContain('aria-label="Clear"');

    for (const allowed of [[scope], ["*"], undefined]) {
      const editable = panelHtml(render(id, allowed));
      expect(editable).not.toContain(note);
      expect(editable).not.toContain("<fieldset");
    }
  });

  it("keeps the values visible in a read-only panel", () => {
    const html = panelHtml(render("verification", ["welcome"]));
    expect(html).toContain(">Verified</span>");
    expect(html).toContain('aria-checked="true"');
  });

  it("marks the read-only panels in the nav", () => {
    const viewOnly = (scopes: unknown) => render("welcome", scopes).match(/title="View only"/g)?.length ?? 0;
    expect(viewOnly(["welcome"])).toBe(SETTINGS_PANELS.length - 1);
    expect(viewOnly(["*"])).toBe(0);
    expect(viewOnly(undefined)).toBe(0);
  });

  it("asks before leaving only while there are unsaved edits", () => {
    seed.dirty = [];
    render("welcome", ["*"]);
    render("welcome", ["*"], { ...SETTINGS, welcomeMessage: "Hi" });
    expect(seed.dirty).toEqual([false, true]);
  });

  it("reads the caller's scopes from the settings response, and changes nothing in a read-only panel", () => {
    const src = readFileSync(fileURLToPath(new URL("../../src/app/dashboard/server/[guildId]/page.tsx", import.meta.url)), "utf8").replace(/\s+/g, " ");
    expect(src).toContain("setViewerScopes(settingsData.viewerScopes);");
    expect(src).toContain("update={lacking ? () => {} : update}");
  });
});
