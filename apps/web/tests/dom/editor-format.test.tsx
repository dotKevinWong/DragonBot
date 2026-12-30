// @vitest-environment jsdom
// How the message editor shows a stored message, and what it stores for what is in it.
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PlaceholderTextarea } from "@/components/settings/placeholder-textarea";
import { show } from "./helpers";

const RULES = "300000000000000001";
const GONE = "300000000000000009";
const LINK = `https://discord.com/channels/222222222222222222/${RULES}`;
const CHANNELS = [{ id: RULES, name: "r<ules", type: "text" }];

function open(value: string) {
  const onChange = vi.fn();
  show(<PlaceholderTextarea label="Message" value={value} onChange={onChange} channels={CHANNELS} />);
  const editor = screen.getByRole("textbox", { name: "Message" });
  /** What the editor stores for its content now. */
  const stored = () => { fireEvent.input(editor); return onChange.mock.calls.at(-1)![0] as string; };
  return { editor, stored };
}
/** The editor's HTML without the pills' classes. */
const htmlOf = (el: HTMLElement) => el.innerHTML.replace(/ class="[^"]*"/g, "");

const PILL = 'contenteditable="false"';

describe("the message editor's format", () => {
  it.each([
    ["plain text", "Hello", "Hello"],
    ["nothing", "", ""],
    ["line breaks, stored as \\n", "one\\ntwo\\n\\nthree", "one<br>two<br><br>three"],
    ["characters HTML uses", `<b>&"quotes"&amp;`, `&lt;b&gt;&amp;"quotes"&amp;amp;`],
    ["a channel mention", `See <#${RULES}>!`, `See <span ${PILL} data-channel-id="${RULES}">#r&lt;ules</span>!`],
    ["a mention of a channel it can't see", `<#${GONE}>`, `<span ${PILL} data-channel-id="${GONE}" title="Channel ${GONE} isn't visible to DragonBot">#unknown-channel</span>`],
    ["the placeholders", "Hi {member} of {server}, {other}", `Hi <span ${PILL}>{member}</span> of <span ${PILL}>{server}</span>, {other}`],
    ["a link to a channel", `[#old name](${LINK})`, `<span ${PILL} data-raw="[#old name](${LINK})" title="Link to #r&lt;ules">#r&lt;ules</span>`],
    ["a link to a channel it can't see", `[#lounge](${LINK.replace(RULES, GONE)})`, `<span ${PILL} data-raw="[#lounge](${LINK.replace(RULES, GONE)})" title="Link to #lounge">#lounge</span>`],
    ["any other link", "[site](https://example.com)", "[site](https://example.com)"],
  ])("%s is shown as it should be, and stored back unchanged", (_name, value, html) => {
    const { editor, stored } = open(value);
    // Browsers and jsdom may write < and > in an attribute either way
    expect(htmlOf(editor).replace(/title="[^"]*"/g, (t) => t.replaceAll("<", "&lt;"))).toBe(html);
    expect(stored()).toBe(value);
  });

  it("stores the blocks some browsers make for Enter as line breaks", () => {
    const { editor, stored } = open("");
    editor.innerHTML = "one<div>two</div><div><b>three</b></div><p>four</p>";
    expect(stored()).toBe("one\\ntwo\\nthree\\nfour");
    editor.innerHTML = "<div>one</div><div>two</div>";
    expect(stored()).toBe("one\\ntwo");
  });
});
