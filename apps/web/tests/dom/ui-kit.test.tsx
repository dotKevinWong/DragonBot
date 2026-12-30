// @vitest-environment jsdom
import { act, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field } from "@/components/ui/field";
import { NumberField } from "@/components/ui/number-field";
import { SaveBar } from "@/components/ui/save-bar";
import { LoadError, PageSpinner, StatusBanner } from "@/components/ui/status";
import { Toggle } from "@/components/ui/toggle";
import { TagInput } from "@/components/settings/tag-input";
import { announce } from "@/lib/announce";
import { useFocusFallback } from "@/lib/use-focus-fallback";
import { announced, expectNoAxeViolations, focused, show } from "./helpers";

describe("Field", () => {
  it("connects the label, the hint and the error to the control", async () => {
    show(<Field label="Name" hint="As on your ID" error="Too long">{(control) => <input {...control} />}</Field>);
    const input = screen.getByLabelText("Name");
    const describedBy = input.getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)!.textContent);
    expect(describedBy).toEqual(["Too long", "As on your ID"]);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Too long").closest("[aria-live]")?.getAttribute("aria-live")).toBe("polite");
    await expectNoAxeViolations();
  });

  it("points at nothing that isn't there", () => {
    show(<Field label="Name" error={null}>{(control) => <input {...control} />}</Field>);
    const input = screen.getByLabelText("Name");
    expect(input.hasAttribute("aria-describedby")).toBe(false);
    expect(input.hasAttribute("aria-invalid")).toBe(false);
  });
});

describe("NumberField", () => {
  function setup(value = 15) {
    const onChange = vi.fn();
    function Harness() {
      const [v, setV] = useState(value);
      return <NumberField label="Min XP" value={v} onChange={(n) => { onChange(n); setV(n); }} min={1} max={1000} />;
    }
    const user = show(<Harness />);
    return { user, onChange, input: screen.getByLabelText<HTMLInputElement>("Min XP") };
  }

  it("can be cleared and retyped", async () => {
    const { user, onChange, input } = setup();
    await user.clear(input);
    expect(input.value).toBe("");
    expect(onChange).not.toHaveBeenCalled();
    await user.type(input, "42");
    expect(input.value).toBe("42");
    expect(onChange).toHaveBeenLastCalledWith(42);
  });

  it("goes back to the last value when left empty", async () => {
    const { user, onChange, input } = setup();
    await user.clear(input);
    await user.tab();
    expect(input.value).toBe("15");
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([["2000", 1000], ["0", 1], ["-5", 1], ["2.5", 2]])("shows why %s isn't valid, and changes it to %i when left", async (typed, nearest) => {
    const { user, onChange, input } = setup();
    await user.clear(input);
    await user.type(input, typed);
    const error = screen.getByText("Enter a whole number from 1 to 1000.");
    expect(input.getAttribute("aria-describedby")).toContain(error.id);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(onChange).not.toHaveBeenCalledWith(Number(typed));
    await user.tab();
    expect(input.value).toBe(String(nearest));
    expect(onChange).toHaveBeenLastCalledWith(nearest);
    expect(input.hasAttribute("aria-invalid")).toBe(false);
    expect(screen.getByText(`Changed to ${nearest}: the value must be a whole number from 1 to 1000.`)).toBeTruthy();
  });
});

describe("Toggle", () => {
  it("is a named, described switch the keyboard can use", async () => {
    const onChange = vi.fn();
    const user = show(<Toggle label="Enable XP" description="Members earn XP." checked={false} onChange={onChange} />);
    await user.tab();
    expect(focused()).toBe(screen.getByRole("switch", { name: "Enable XP", description: "Members earn XP.", checked: false }));
    await user.keyboard(" ");
    expect(onChange).toHaveBeenCalledWith(true);
  });
});

describe("Button", () => {
  it("does nothing while inactive, and keeps the focus", async () => {
    const onClick = vi.fn();
    const user = show(<Button inactive onClick={onClick}>Next</Button>);
    await user.tab();
    await user.keyboard("{Enter}");
    expect(focused().textContent).toBe("Next");
    expect(focused().getAttribute("aria-disabled")).toBe("true");
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe("ConfirmDialog", () => {
  /** A list of rows with a delete question, as the feature pages have. */
  function List({ onCancel = () => {} }: { onCancel?: () => void }) {
    const [rows, setRows] = useState(["a", "b"]);
    const [asking, setAsking] = useState<string | null>(null);
    useFocusFallback(() => document.getElementById("heading"));
    return (
      <>
        <h1 id="heading" tabIndex={-1}>Rows</h1>
        {rows.map((r) => <button key={r} onClick={() => setAsking(r)}>Delete {r}</button>)}
        {asking && (
          <ConfirmDialog
            title="Delete Row"
            confirmLabel="Delete"
            onConfirm={() => { setRows(rows.filter((r) => r !== asking)); setAsking(null); }}
            onCancel={() => { onCancel(); setAsking(null); }}
          >
            It cannot be undone.
          </ConfirmDialog>
        )}
      </>
    );
  }

  it("is a modal named by its heading, starts on Cancel, and gives the focus back", async () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal");
    const user = show(<List />);
    await user.click(screen.getByText("Delete b"));
    expect(showModal).toHaveBeenCalledOnce();
    expect(screen.getByRole("alertdialog", { name: "Delete Row", description: "It cannot be undone." })).toBeTruthy();
    expect(focused().textContent).toBe("Cancel");
    await expectNoAxeViolations();
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(focused().textContent).toBe("Delete b");
  });

  it("closes on Escape (the browser's cancel event) and on a press outside the box, not inside", async () => {
    const onCancel = vi.fn();
    const user = show(<List onCancel={onCancel} />);
    await user.click(screen.getByText("Delete a"));
    await user.click(screen.getByText("It cannot be undone."));
    expect(onCancel).not.toHaveBeenCalled();
    act(() => { screen.getByRole("alertdialog").dispatchEvent(new Event("cancel", { cancelable: true })); });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await user.click(screen.getByText("Delete a"));
    await user.click(screen.getByRole("alertdialog"));
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("leaves the focus on the page's heading when the row is gone", async () => {
    const user = show(<List />);
    await user.click(screen.getByText("Delete a"));
    await user.tab();
    await user.keyboard("{Enter}");
    expect(screen.queryByText("Delete a")).toBeNull();
    expect(focused().textContent).toBe("Rows");
  });
});

describe("announcements", () => {
  it("go to a region that is always there, errors to the assertive one, and leave again", () => {
    vi.useFakeTimers();
    try {
      show(<p>page</p>);
      const region = (urgency: string) => document.querySelector(`[aria-live="${urgency}"]`)!;
      expect(region("polite").textContent).toBe("");
      act(() => { announce("Saved"); announce("Saved"); announce("Broken", "assertive"); });
      // The same text twice is two additions, so it is read twice
      expect(region("polite").children).toHaveLength(2);
      expect(region("assertive").textContent).toBe("Broken");
      act(() => { vi.advanceTimersByTime(5000); });
      expect(region("polite").textContent).toBe("");
      expect(region("assertive").textContent).toBe("");
    } finally {
      vi.useRealTimers();
    }
  });

  it("say that a page is loading, why it failed, and how an action went", () => {
    show(<><PageSpinner /><LoadError text="No permission." onRetry={() => {}} /><StatusBanner message={{ type: "success", text: "Schedule deleted." }} /></>);
    expect(announced().slice(-3)).toEqual(["Loading", "No permission.", "Schedule deleted."]);
  });
});

describe("SaveBar", () => {
  function Page() {
    const [saved, setSaved] = useState("a");
    const [text, setText] = useState("a");
    const [message, setMessage] = useState<{ type: "success"; text: string } | null>(null);
    useFocusFallback(() => document.getElementById("heading"));
    return (
      <>
        <h1 id="heading" tabIndex={-1}>Settings</h1>
        <input aria-label="Text" value={text} onChange={(e) => setText(e.target.value)} />
        <SaveBar
          dirty={text !== saved}
          saving={false}
          message={message}
          onSave={() => { setSaved(text); setMessage({ type: "success", text: "Saved!" }); }}
          onReset={() => setText(saved)}
          onMessageEnd={() => setMessage(null)}
        />
      </>
    );
  }

  it.each([["Save Changes", "Saved!"], ["Reset", "Changes undone"]])("%s is announced and leaves the focus on the heading", async (name, said) => {
    const user = show(<Page />);
    await user.type(screen.getByLabelText("Text"), "b");
    expect(announced()).toContain("You have unsaved changes");
    screen.getByRole("button", { name }).focus();
    await user.keyboard("{Enter}");
    expect(announced()).toContain(said);
    expect(screen.queryByRole("button", { name })).toBeNull();
    expect(focused().textContent).toBe("Settings");
  });
});

describe("TagInput", () => {
  it("says what was added and removed, and moves the focus to the box when a chip goes", async () => {
    function Harness() {
      const [values, setValues] = useState(["one"]);
      return <Field label="Image URLs">{(control) => <TagInput {...control} values={values} onChange={setValues} />}</Field>;
    }
    const user = show(<Harness />);
    const box = screen.getByLabelText("Image URLs");
    await user.type(box, "two{Enter}");
    expect(announced()).toContain("Added two");
    screen.getByRole("button", { name: "Remove one" }).focus();
    await user.keyboard("{Enter}");
    expect(announced()).toContain("Removed one");
    expect(screen.queryByText("one")).toBeNull();
    expect(focused()).toBe(box);
  });
});
