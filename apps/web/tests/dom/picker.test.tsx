// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { ChannelSelect } from "@/components/ui/channel-select";
import { Field } from "@/components/ui/field";
import { MultiPicker, SinglePicker, type PickerOption } from "@/components/ui/picker";
import { announced, expectNoAxeViolations, focused, show } from "./helpers";

const CHANNELS = [
  { id: "1", name: "general", type: "text" },
  { id: "2", name: "news", type: "text" },
  { id: "3", name: "new-members", type: "text" },
];

function Single({ start = null, required }: { start?: string | null; required?: boolean }) {
  const [value, setValue] = useState<string | null>(start);
  return (
    <>
      <ChannelSelect label="Welcome channel" description="Where to greet." value={value} onChange={setValue} channels={CHANNELS} required={required} />
      <button>after</button>
    </>
  );
}

/** The option the search box points at: what a screen reader reads. */
function activeOption(): string | null {
  const id = focused().getAttribute("aria-activedescendant");
  return id && document.getElementById(id)!.textContent;
}

describe("SinglePicker by keyboard", () => {
  it("is named by its field and its value, with the hint", async () => {
    show(<Single start="1" />);
    const trigger = screen.getByRole("button", { name: "Welcome channel general", description: "Where to greet." });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    await expectNoAxeViolations();
  });

  it("opens, searches, picks, and puts the focus back with the new value", async () => {
    const user = show(<Single />);
    await user.tab();
    await user.keyboard("{Enter}");
    expect(focused()).toBe(screen.getByRole("combobox", { name: "Search Welcome channel", expanded: true }));
    expect(focused().getAttribute("aria-controls")).toBe(screen.getByRole("listbox", { name: "Welcome channel" }).id);
    expect(activeOption()).toBe("general");
    await expectNoAxeViolations();
    await user.keyboard("new{ArrowDown}");
    expect(activeOption()).toBe("new-members");
    expect(screen.getByRole("status").textContent).toBe("2 options");
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(focused()).toBe(screen.getByRole("button", { name: "Welcome channel new-members" }));
  });

  it("opens with an arrow key on the picked option", async () => {
    const user = show(<Single start="2" />);
    await user.tab();
    await user.keyboard("{ArrowDown}");
    expect(activeOption()).toBe("news");
    await user.keyboard("{ArrowUp}{ArrowUp}{ArrowUp}");
    expect(activeOption()).toBe("general");
  });

  it("closes on Escape and keeps the value and the focus", async () => {
    const user = show(<Single start="1" />);
    await user.tab();
    await user.keyboard("{Enter}{ArrowDown}{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(focused()).toBe(screen.getByRole("button", { name: "Welcome channel general" }));
  });

  it("closes when Tab moves on, without stopping at the options", async () => {
    const user = show(<Single />);
    await user.tab();
    await user.keyboard("{Enter}");
    await user.tab();
    expect(focused().textContent).toBe("after");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("says when nothing matches", async () => {
    const user = show(<Single />);
    await user.click(screen.getByRole("button", { name: "Welcome channel None" }));
    await user.keyboard("zzz");
    expect(screen.getByRole("status").textContent).toBe("No results");
    expect(focused().getAttribute("aria-expanded")).toBe("false");
    expect(activeOption()).toBeNull();
    await expectNoAxeViolations();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("combobox")).toBeTruthy();
  });

  it("clears with its own labelled button, beside the picker's", async () => {
    const user = show(<Single start="1" />);
    const clear = screen.getByRole("button", { name: "Clear Welcome channel" });
    expect(clear.parentElement!.closest("button")).toBeNull();
    expect(clear.className).toContain("w-6 h-6"); // 24 px
    await user.tab();
    await user.tab();
    expect(focused()).toBe(clear);
    await user.keyboard("{Enter}");
    expect(focused()).toBe(screen.getByRole("button", { name: "Welcome channel None" }));
    expect(screen.queryByRole("button", { name: "Clear Welcome channel" })).toBeNull();
  });

  it("asks for a channel and can't be cleared when it is required", () => {
    show(<Single required />);
    expect(screen.getByRole("button", { name: "Welcome channel Select a channel" })).toBeTruthy();
    show(<Single required start="2" />);
    expect(screen.queryByRole("button", { name: /^Clear/ })).toBeNull();
  });
});

describe("role options", () => {
  it("show the role's colour in the dot only, so a dark role's name can be read", async () => {
    const user = show(
      <Field custom label="Role">
        {(control, labelId) => <SinglePicker {...control} labelId={labelId} value={null} onChange={() => {}} options={[{ id: "a", label: "Staff", kind: "role" }, { id: "b", label: "Night", kind: "role", color: "#1f1f8b" }]} unknownKind="role" emptyText="" />}
      </Field>,
    );
    await user.tab();
    await user.keyboard("{Enter}");
    const name = screen.getByText("Night");
    expect(name.getAttribute("style")).toBeNull();
    expect((name.previousElementSibling as HTMLElement).style.backgroundColor).toBe("rgb(31, 31, 139)");
  });
});

describe("MultiPicker by keyboard", () => {
  const options: PickerOption[] = CHANNELS.map((c) => ({ id: c.id, label: c.name, kind: "channel" }));
  function Multi() {
    const [values, setValues] = useState(["1", "99"]);
    return (
      <Field custom label="Excluded channels">
        {(control, labelId) => (
          <MultiPicker {...control} labelId={labelId} values={values} onChange={setValues} options={options} unknownKind="channel" emptyText="None" addLabel="Add channel" />
        )}
      </Field>
    );
  }

  it("adds several in a row, says so, and gives the focus back on Escape", async () => {
    const user = show(<Multi />);
    const group = within(screen.getByRole("group", { name: "Excluded channels" }));
    const add = group.getByRole("button", { name: "Add channel" });
    await expectNoAxeViolations();
    add.focus();
    await user.keyboard("{Enter}{ArrowDown}{Enter}");
    expect(announced()).toContain("Added new-members");
    // The list got shorter: the highlight is on what is left
    expect(activeOption()).toBe("news");
    await user.keyboard("{Enter}");
    expect(screen.getByRole("status").textContent).toBe("Everything is already added");
    await user.keyboard("{Escape}");
    expect(focused()).toBe(add);
  });

  it("removes a chip and moves the focus to Add", async () => {
    const user = show(<Multi />);
    screen.getByRole("button", { name: "Remove Unknown channel 99" }).focus();
    await user.keyboard("{Enter}");
    expect(announced()).toContain("Removed Unknown channel");
    expect(focused()).toBe(screen.getByRole("button", { name: "Add channel" }));
  });
});
