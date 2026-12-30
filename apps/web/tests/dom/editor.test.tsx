// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { PlaceholderTextarea } from "@/components/settings/placeholder-textarea";
import { announced, expectNoAxeViolations, focused, show } from "./helpers";

const CHANNELS = [
  { id: "300000000000000001", name: "general", type: "text" },
  { id: "300000000000000002", name: "genshin", type: "text" },
  { id: "300000000000000003", name: "rules", type: "text" },
];

let saved = "";
function Editor() {
  const [value, setValue] = useState("");
  saved = value;
  return (
    <>
      <PlaceholderTextarea
        label="Welcome message"
        description="Sent on join."
        value={value}
        onChange={setValue}
        placeholder="Welcome!"
        placeholders={[{ label: "{member}", value: "{member}" }]}
        channels={CHANNELS}
      />
      <button>after</button>
    </>
  );
}

const active = () => document.getElementById(focused().getAttribute("aria-activedescendant") ?? "")?.textContent;

describe("message editor", () => {
  it("is a described text box named by its label", async () => {
    show(<Editor />);
    const box = screen.getByRole("textbox", { name: "Welcome message" });
    expect(document.getElementById(box.getAttribute("aria-describedby")!)!.textContent).toBe("Sent on join. Type # to link a channel.");
    expect(box.getAttribute("aria-multiline")).toBe("true");
    expect(box.hasAttribute("aria-expanded")).toBe(false);
    expect(screen.getByRole("button", { name: "Insert {member}" })).toBeTruthy();
    await expectNoAxeViolations();
  });

  it("becomes a combobox on #, reads the highlighted channel, and inserts it with Enter", async () => {
    const user = show(<Editor />);
    await user.click(screen.getByRole("textbox"));
    await user.keyboard("See #gen");
    const box = screen.getByRole("combobox", { name: "Welcome message", expanded: true });
    expect(focused()).toBe(box);
    expect(box.getAttribute("aria-controls")).toBe(screen.getByRole("listbox", { name: "Channels matching #gen" }).id);
    expect(announced()).toContain("Channel suggestions. Use the up and down arrow keys, then Enter.");
    expect(active()).toBe("general");
    await expectNoAxeViolations();
    await user.keyboard("{ArrowDown}");
    expect(active()).toBe("genshin");
    expect(screen.getByRole("option", { selected: true }).textContent).toBe("genshin");
    await user.keyboard("{Enter}");
    expect(saved).toBe("See <#300000000000000002>\u00a0");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(focused()).toBe(screen.getByRole("textbox"));
  });

  it("closes the menu on Escape and keeps the text", async () => {
    const user = show(<Editor />);
    await user.click(screen.getByRole("textbox"));
    await user.keyboard("#ru{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(focused()).toBe(screen.getByRole("textbox"));
    expect(saved).toBe("#ru");
  });

  it("leaves Tab alone: it moves on, inserts nothing and closes the menu", async () => {
    const user = show(<Editor />);
    await user.click(screen.getByRole("textbox"));
    await user.keyboard("#ru");
    await user.tab();
    expect(focused().textContent).toBe("after");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(saved).toBe("#ru");
  });

  it("inserts the channel that is pressed", async () => {
    const user = show(<Editor />);
    await user.click(screen.getByRole("textbox"));
    await user.keyboard("#");
    await user.click(screen.getByRole("option", { name: "rules" }));
    expect(saved).toBe("<#300000000000000003>\u00a0");
  });
});
