// @vitest-environment jsdom
// The schedules, YouTube and suggestions pages: names, the focus after each action, and what is announced.
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import SchedulesPage from "@/app/dashboard/server/[guildId]/schedules/page";
import SuggestionsPage from "@/app/dashboard/server/[guildId]/suggestions/page";
import YouTubePage from "@/app/dashboard/server/[guildId]/youtube/page";
import { API, DISCORD, SCHEDULE, SETTINGS, SUB, SUGGESTIONS } from "./fixtures";
import { announced, expectNoAxeViolations, focused, held, mockApi, show } from "./helpers";

vi.mock("next/navigation", () => ({ useParams: () => ({ guildId: "222222222222222222" }) }));

const button = (name: string | RegExp) => screen.getByRole("button", { name });

/** Opens a picker, picks the option and leaves the focus on the picker. */
async function pick(user: ReturnType<typeof show>, picker: string, option: string) {
  button(picker).focus();
  await user.keyboard(`{Enter}${option}{Enter}`);
}

describe("schedules page", () => {
  const replies = { [`GET ${API}`]: SETTINGS, [`GET ${API}/discord`]: DISCORD, [`GET ${API}/schedules`]: [SCHEDULE] };

  it("names every control of a row, the form and the editor", async () => {
    mockApi(replies);
    const user = show(<SchedulesPage />);
    expect(await screen.findByRole("switch", { name: "Enable schedule 1 for #general", checked: true })).toBeTruthy();
    expect(button("Delete schedule 1 for #general")).toBeTruthy();
    await expectNoAxeViolations();
    await user.click(button("+ New Schedule"));
    await user.click(screen.getByRole("switch", { name: "Send as embed" }));
    for (const name of ["Message", "Timezone", "Embed title", "Embed color", "Hour", "Minute", "AM or PM"]) expect(screen.getByLabelText(name)).toBeTruthy();
    await expectNoAxeViolations();
    await user.click(button("Advanced"));
    expect(screen.getByLabelText("Cron expression")).toBeTruthy();
    await expectNoAxeViolations();
    await user.click(button("Cancel"));
    await user.click(button("Edit schedule 1 for #general"));
    await expectNoAxeViolations();
  });

  it("says when a message is too long, until it is short enough or an embed", async () => {
    mockApi({ ...replies, [`GET ${API}/schedules`]: [{ ...SCHEDULE, message: "x".repeat(2001) }] });
    const user = show(<SchedulesPage />);
    await user.click(await screen.findByRole("button", { name: /^Edit/ }));
    const message = screen.getByLabelText("Message");
    expect(message.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Too long by 1 character: a plain message can have 2,000, an embed 4,000.")).toBeTruthy();
    expect(button("Save Changes").hasAttribute("disabled")).toBe(true);
    await user.click(screen.getByRole("switch", { name: "Send as embed" }));
    expect(message.getAttribute("aria-invalid")).toBeNull();
    expect(button("Save Changes").hasAttribute("disabled")).toBe(false);
    await user.click(screen.getByRole("switch", { name: "Send as embed" }));
    await user.type(message, "{Backspace}");
    expect(message.getAttribute("aria-invalid")).toBeNull();
  });

  it("exposes the picked mode and days", async () => {
    mockApi(replies);
    const user = show(<SchedulesPage />);
    await user.click(await screen.findByRole("button", { name: "+ New Schedule" }));
    const type = within(screen.getByRole("group", { name: "Schedule type" }));
    expect(type.getByRole("button", { pressed: true }).textContent).toBe("At a time");
    const days = within(screen.getByRole("group", { name: "Day of the week" }));
    expect(days.queryAllByRole("button", { pressed: true })).toEqual([]);
    days.getByRole("button", { name: "Tuesday" }).focus();
    await user.keyboard(" ");
    expect(days.getByRole("button", { pressed: true })).toBe(focused());
  });

  it("creates by keyboard: starts in the form, and comes back to the button that opened it", async () => {
    const requests = mockApi({ ...replies, [`POST ${API}/schedules`]: (body: object) => ({ ...SCHEDULE, id: "s2", ...body }) });
    const user = show(<SchedulesPage />);
    (await screen.findByRole("button", { name: "+ New Schedule" })).focus();
    await user.keyboard("{Enter}");
    expect(focused()).toBe(button("Channel Select a channel"));
    await pick(user, "Channel Select a channel", "news");
    await user.type(screen.getByLabelText("Message"), "Hi all");
    button("Create Schedule").focus();
    await user.keyboard("{Enter}");
    await screen.findByText("Hi all");
    expect(requests).toEqual([{
      method: "POST", url: `${API}/schedules`,
      body: { channelId: "300000000000000002", message: "Hi all", cronExpression: "0 9 * * *", timezone: "America/New_York", isEmbed: false, embedTitle: null, embedColor: null },
    }]);
    expect(focused()).toBe(button("+ New Schedule"));
    expect(announced().slice(-3)).toEqual(["Saving", "Schedule created!", "DragonBot usually picks up a change within seconds, and otherwise within 4 hours."]);
  });

  it.each(["Cancel", "Save Changes"])("edits by keyboard: starts on the first field, and %s goes back to Edit", async (way) => {
    const requests = mockApi({ ...replies, [`PATCH ${API}/schedules/s1`]: (body: object) => ({ ...SCHEDULE, ...body }) });
    const user = show(<SchedulesPage />);
    (await screen.findByRole("button", { name: /^Edit/ })).focus();
    await user.keyboard("{Enter}");
    expect(focused()).toBe(button("Channel general"));
    await user.type(screen.getByLabelText("Message"), "!");
    button(way).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(focused()).toBe(button("Edit schedule 1 for #general")));
    expect(requests.map((r) => (r.body as { message: string }).message)).toEqual(way === "Cancel" ? [] : ["Hello!"]);
  });

  it("deletes after a question, and leaves the focus on the heading", async () => {
    const requests = mockApi({ ...replies, [`DELETE ${API}/schedules/s1`]: {} });
    const user = show(<SchedulesPage />);
    (await screen.findByRole("button", { name: /^Delete/ })).focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("alertdialog", { name: "Delete Schedule" }).contains(focused())).toBe(true);
    await user.tab();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(focused().textContent).toBe("Scheduled Messages"));
    expect(requests.map((r) => r.method)).toEqual(["DELETE"]);
    expect(announced()).toContain("Schedule deleted.");
  });

  it.each(["0 9 1 * *", "0 9 * 12 *", "0 9 1 6 1", "0 9 * * 1-5/2"])("opens %s as a cron expression, and a save keeps it", async (cronExpression) => {
    const requests = mockApi({ ...replies, [`GET ${API}/schedules`]: [{ ...SCHEDULE, cronExpression }], [`PATCH ${API}/schedules/s1`]: (body: object) => ({ ...SCHEDULE, ...body }) });
    const user = show(<SchedulesPage />);
    expect((await screen.findByText(/· UTC/)).textContent).toContain(cronExpression);
    await user.click(button(/^Edit/));
    expect(button("Advanced").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByLabelText<HTMLInputElement>("Cron expression").value).toBe(cronExpression);
    await user.type(screen.getByLabelText("Message"), "!");
    await user.click(button("Save Changes"));
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]!.body).toMatchObject({ message: "Hello!", cronExpression });
  });

  it.each([
    ["1,3-4,7", ["Monday", "Wednesday", "Thursday", "Sunday"]],
    ["5-7", ["Friday", "Saturday", "Sunday"]],
  ])("opens the days %s as picked days", async (field, names) => {
    mockApi({ ...replies, [`GET ${API}/schedules`]: [{ ...SCHEDULE, cronExpression: `0 9 * * ${field}` }] });
    const user = show(<SchedulesPage />);
    await user.click(await screen.findByRole("button", { name: /^Edit/ }));
    const days = within(screen.getByRole("group", { name: "Day of the week" }));
    expect(days.getAllByRole("button", { pressed: true }).map((b) => b.getAttribute("aria-label"))).toEqual(names);
  });

  it("shows a stored timezone that isn't in the list, and keeps it", async () => {
    const requests = mockApi({ ...replies, [`GET ${API}/schedules`]: [{ ...SCHEDULE, timezone: "Asia/Kolkata" }], [`PATCH ${API}/schedules/s1`]: (body: object) => ({ ...SCHEDULE, ...body }) });
    const user = show(<SchedulesPage />);
    await user.click(await screen.findByRole("button", { name: /^Edit/ }));
    const zone = screen.getByLabelText<HTMLSelectElement>("Timezone");
    expect(zone.value).toBe("Asia/Kolkata");
    await user.click(button("Save Changes"));
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]!.body).toMatchObject({ timezone: "Asia/Kolkata" });
  });

  it("shows a stored channel that isn't in the list, instead of another one", async () => {
    mockApi({ ...replies, [`GET ${API}/schedules`]: [{ ...SCHEDULE, channelId: "999" }] });
    const user = show(<SchedulesPage />);
    await user.click(await screen.findByRole("button", { name: /^Edit/ }));
    expect(focused().textContent).toBe("Unknown channel (999)");
  });
});

describe("YouTube page", () => {
  const replies = { [`GET ${API}`]: SETTINGS, [`GET ${API}/discord`]: DISCORD, [`GET ${API}/youtube`]: [SUB] };

  it("adds by keyboard, and says what the lookup found", async () => {
    const requests = mockApi({
      ...replies,
      [`POST ${API}/youtube/resolve`]: { channelId: "UC2", channelName: "Drexel" },
      [`POST ${API}/youtube`]: { ...SUB, id: "y2", youtubeChannelId: "UC2", youtubeChannelName: "Drexel" },
    });
    const user = show(<YouTubePage />);
    await screen.findByRole("switch", { name: "Enable notifications for Chan" });
    await expectNoAxeViolations();
    button("+ Add Channel").focus();
    await user.keyboard("{Enter}");
    expect(focused()).toBe(screen.getByLabelText("YouTube channel"));
    await user.keyboard("@drexel{Enter}");
    await screen.findByText("UC2");
    expect(announced()).toContain("Found Drexel");
    await pick(user, "Notification channel Select a channel", "gen");
    await expectNoAxeViolations();
    button("Add Channel").focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(focused()).toBe(button("+ Add Channel")));
    expect(requests[1]!.body).toEqual({ youtubeChannelId: "UC2", youtubeChannelName: "Drexel", notifyChannelId: "300000000000000001", customMessage: null });
  });

  it("ties a failed lookup to the field", async () => {
    mockApi(replies);
    const user = show(<YouTubePage />);
    await user.click(await screen.findByRole("button", { name: "+ Add Channel" }));
    await user.keyboard("nope{Enter}");
    const error = await screen.findByText("Could not find channel.");
    expect(focused().getAttribute("aria-describedby")).toBe(error.id);
    expect(focused().getAttribute("aria-invalid")).toBe("true");
  });

  it("keeps the focus on the module switch while it saves", async () => {
    mockApi({ ...replies, [`PATCH ${API}`]: { ...SETTINGS, isYoutubeEnabled: true } });
    const user = show(<YouTubePage />);
    const module = await screen.findByRole("switch", { name: "Enable YouTube notifications", description: /won't be checked/ });
    module.focus();
    await user.keyboard(" ");
    await waitFor(() => expect(module.getAttribute("aria-checked")).toBe("true"));
    expect(focused()).toBe(module);
  });

  it("edits from the first field and goes back to Edit", async () => {
    mockApi({ ...replies, [`PATCH ${API}/youtube/y1`]: SUB });
    const user = show(<YouTubePage />);
    await user.click(await screen.findByRole("button", { name: "Edit notifications for Chan" }));
    expect(focused()).toBe(screen.getByLabelText("Channel name"));
    await expectNoAxeViolations();
    button("Save Changes").focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(focused()).toBe(button("Edit notifications for Chan")));
  });
});

describe("suggestions page", () => {
  const replies = { [`GET ${API}`]: SETTINGS, [`GET ${API}/suggestions`]: SUGGESTIONS };

  it("names the status and archive controls after the author, and exposes the filter", async () => {
    mockApi(replies);
    const user = show(<SuggestionsPage />);
    expect(await screen.findByRole("combobox", { name: "Status of amy's suggestion" })).toBeTruthy();
    expect(button("Archive amy's suggestion")).toBeTruthy();
    const filters = within(screen.getByRole("group", { name: "Filter by status" }));
    expect(filters.getByRole("button", { pressed: true }).textContent).toBe("all (1)");
    await expectNoAxeViolations();
    await user.click(filters.getByRole("button", { name: "archived (1)" }));
    expect(filters.getByRole("button", { pressed: true }).textContent).toBe("archived (1)");
    expect(button("Unarchive bo's suggestion")).toBeTruthy();
  });

  it("tells staff who can change a status that the student gets a message", async () => {
    const note = "Changing the status to approved, rejected or completed sends the student a message on Discord.";
    mockApi(replies);
    show(<SuggestionsPage />);
    expect(await screen.findByText(note)).toBeTruthy();
  });

  const statusOf = (name: string) => screen.getByRole<HTMLSelectElement>("combobox", { name: `Status of ${name}'s suggestion` });

  it("shows both new statuses after two quick changes on different cards", async () => {
    const two = [SUGGESTIONS[0]!, { ...SUGGESTIONS[1]!, status: "pending" }];
    const [first, second] = [held(), held()];
    mockApi({ ...replies, [`GET ${API}/suggestions`]: two, [`PATCH ${API}/suggestions/g1`]: () => first.answer, [`PATCH ${API}/suggestions/g2`]: () => second.answer });
    const user = show(<SuggestionsPage />);
    await user.selectOptions(await screen.findByRole("combobox", { name: "Status of amy's suggestion" }), "approved");
    await user.selectOptions(statusOf("bo"), "rejected");
    first.send({ ...two[0], status: "approved" });
    await waitFor(() => expect(statusOf("amy").value).toBe("approved"));
    second.send({ ...two[1], status: "rejected" });
    await waitFor(() => expect(statusOf("bo").value).toBe("rejected"));
    expect(statusOf("amy").value).toBe("approved");
  });

  it("sends two quick changes to one card one after the other, so the last one stays", async () => {
    const first = held();
    const requests = mockApi({ ...replies, [`PATCH ${API}/suggestions/g1`]: (body: { status: string }) => (body.status === "approved" ? first.answer : { ...SUGGESTIONS[0], ...body }) });
    const user = show(<SuggestionsPage />);
    await user.selectOptions(await screen.findByRole("combobox", { name: "Status of amy's suggestion" }), "approved");
    await user.selectOptions(statusOf("amy"), "completed");
    expect(requests).toHaveLength(1);
    first.send({ ...SUGGESTIONS[0], status: "approved" });
    await waitFor(() => expect(statusOf("amy").value).toBe("completed"));
    expect(requests.map((r) => r.body)).toEqual([{ status: "approved" }, { status: "completed" }]);
  });

  it("moves the focus to the heading when a card leaves the list", async () => {
    mockApi({ ...replies, [`DELETE ${API}/suggestions/g1`]: { ...SUGGESTIONS[0], status: "archived" }, [`PATCH ${API}/suggestions/g2`]: { ...SUGGESTIONS[1], status: "pending" } });
    const user = show(<SuggestionsPage />);
    await user.click(await screen.findByRole("button", { name: "Archive amy's suggestion" }));
    await user.click(button("Archive"));
    await waitFor(() => expect(focused().textContent).toBe("Suggestions"));
    expect(announced()).toContain("Suggestion archived.");
    await user.click(button("archived (2)"));
    await user.click(button("Unarchive bo's suggestion"));
    await waitFor(() => expect(focused().textContent).toBe("Suggestions"));
  });
});
