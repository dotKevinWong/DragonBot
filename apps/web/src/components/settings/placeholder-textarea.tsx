"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { DiscordChannel } from "@/lib/guild-settings";
import { announce } from "@/lib/announce";
import { messageFromDom, messageToHtml, PILL_CLASS } from "@/lib/message-format";
import { Field } from "@/components/ui/field";
import { OptionIcon } from "@/components/ui/picker";
import { useReadOnly } from "@/components/ui/read-only";

/**
 * A message editor that shows channel mentions and {placeholders} as pills.
 *
 * How a message is stored and shown is in lib/message-format.ts.
 * Typing # opens a channel search; picking one inserts <#id>, which Discord shows as a clickable
 * channel link in messages and embeds. The focus stays in the editor meanwhile: while the search is
 * open the editor is a combobox that points at the highlighted channel. Tab is never taken.
 */
export function PlaceholderTextarea({ label, description, value, onChange, placeholder, placeholders, channels }: {
  label: string;
  description?: React.ReactNode;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  placeholders?: { label: string; value: string }[];
  channels?: DiscordChannel[];
}) {
  const readOnly = useReadOnly();
  const editorRef = useRef<HTMLDivElement>(null);
  const [showMentions, setShowMentions] = useState(false);
  const [mentionFilter, setMentionFilter] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [mentionPos, setMentionPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const isInternalChange = useRef(false);
  const menuId = useId();

  const channelName = (id: string): string | null => channels?.find((c) => c.id === id)?.name ?? null;

  // Sync HTML into the editor when the value changes from outside (load, reset) or the channels arrive
  useEffect(() => {
    if (isInternalChange.current) {
      isInternalChange.current = false;
      return;
    }
    const el = editorRef.current;
    if (!el) return;
    const html = messageToHtml(value, channelName);
    if (el.innerHTML !== html) {
      el.innerHTML = html || "";
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, channels]);

  function handleInput() {
    const el = editorRef.current;
    if (!el) return;
    isInternalChange.current = true;
    onChange(messageFromDom(el));

    if (!channels || channels.length === 0) { setShowMentions(false); return; }
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) { setShowMentions(false); return; }

    const range = sel.getRangeAt(0);
    const textNode = range.startContainer;
    if (textNode.nodeType !== Node.TEXT_NODE) { setShowMentions(false); return; }

    const textBefore = (textNode.textContent ?? "").slice(0, range.startOffset);
    const hashIdx = textBefore.lastIndexOf("#");
    if (hashIdx >= 0) {
      const filter = textBefore.slice(hashIdx + 1);
      if (!/\s/.test(filter) && filter.length <= 30) {
        const cursorRect = range.getBoundingClientRect();
        const editorRect = el.getBoundingClientRect();
        setMentionPos({ top: cursorRect.top - editorRect.top, left: cursorRect.left - editorRect.left });
        setShowMentions(true);
        setMentionFilter(filter.toLowerCase());
        setActiveIndex(0);
        return;
      }
    }
    setShowMentions(false);
  }

  function placeCaretAfter(node: Node, range: Range, sel: Selection) {
    range.setStartAfter(node);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function insertAtCursor(text: string) {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    range.deleteContents();

    if (text === "{member}" || text === "{server}") {
      const span = document.createElement("span");
      span.contentEditable = "false";
      span.className = PILL_CLASS;
      span.textContent = text;
      range.insertNode(span);
      placeCaretAfter(span, range, sel);
    } else {
      const node = document.createTextNode(text);
      range.insertNode(node);
      placeCaretAfter(node, range, sel);
    }
    handleInput();
  }

  function insertChannelMention(channel: DiscordChannel) {
    const el = editorRef.current;
    if (!el) return;
    el.focus();

    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    const textNode = range.startContainer;

    // Remove the # and the typed search text
    if (textNode.nodeType === Node.TEXT_NODE) {
      const text = textNode.textContent ?? "";
      const cursorPos = range.startOffset;
      const trigIdx = text.slice(0, cursorPos).lastIndexOf("#");
      if (trigIdx >= 0) {
        textNode.textContent = text.slice(0, trigIdx) + text.slice(cursorPos);
        range.setStart(textNode, trigIdx);
        range.collapse(true);
      }
    }

    const span = document.createElement("span");
    span.contentEditable = "false";
    span.dataset.channelId = channel.id;
    span.className = PILL_CLASS;
    span.textContent = `#${channel.name}`;
    range.insertNode(span);
    // A space after the pill, so typing continues outside it
    const space = document.createTextNode(" ");
    span.after(space);
    placeCaretAfter(space, range, sel);

    setShowMentions(false);
    setMentionFilter("");
    handleInput();
  }

  const filteredChannels = (channels ?? [])
    .filter((c) => c.type !== "category" && c.name.toLowerCase().includes(mentionFilter))
    // Names that start with the search first, as Discord does
    .sort((a, b) => Number(!a.name.toLowerCase().startsWith(mentionFilter)) - Number(!b.name.toLowerCase().startsWith(mentionFilter)))
    .slice(0, 10);
  const menuOpen = showMentions && filteredChannels.length > 0;
  const activeChannel = menuOpen ? filteredChannels[activeIndex] : undefined;
  const optionId = (c: DiscordChannel) => `${menuId}-${c.id}`;
  useEffect(() => {
    if (menuOpen) announce("Channel suggestions. Use the up and down arrow keys, then Enter.");
  }, [menuOpen]);
  const noChannels = channels !== undefined && channels.length === 0;

  return (
    <Field
      custom
      label={label}
      hint={(description || channels) && (
        <>
          {description}
          {description && channels ? " " : null}
          {channels && (noChannels
            ? "Channel names can't be shown because DragonBot can't see this server's channels."
            : <>Type <kbd className="px-1 rounded bg-dc-raised text-dc-text-secondary font-sans">#</kbd> to link a channel.</>)}
        </>
      )}
    >
      {(control, labelId) => (
        <>
          {placeholders && placeholders.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 mb-2">
              <span className="text-xs text-dc-text-muted mr-0.5">Insert:</span>
              {placeholders.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  aria-label={`Insert ${p.label}`}
                  onClick={() => insertAtCursor(p.value)}
                  className="px-2 h-6 bg-dc-mention text-dc-mention-text text-xs font-medium rounded-md hover:bg-dc-accent hover:text-white transition-colors cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
          <div className="relative">
            <div
              {...control}
              ref={editorRef}
              contentEditable={!readOnly}
              aria-readonly={readOnly || undefined}
              suppressContentEditableWarning
              aria-labelledby={labelId}
              {...(menuOpen
                ? {
                    role: "combobox",
                    "aria-expanded": true,
                    "aria-autocomplete": "list" as const,
                    "aria-controls": `${menuId}-list`,
                    "aria-activedescendant": activeChannel && optionId(activeChannel),
                  }
                : { role: "textbox", "aria-multiline": true, "aria-placeholder": placeholder })}
              onInput={handleInput}
              onPaste={(e) => {
                e.preventDefault();
                const text = e.clipboardData.getData("text/plain");
                document.execCommand("insertText", false, text);
              }}
              onKeyDown={(e) => {
                if (!menuOpen) return;
                if (e.key === "Escape") { e.preventDefault(); setShowMentions(false); }
                else if (e.key === "ArrowDown") { e.preventDefault(); setActiveIndex((i) => (i + 1) % filteredChannels.length); }
                else if (e.key === "ArrowUp") { e.preventDefault(); setActiveIndex((i) => (i - 1 + filteredChannels.length) % filteredChannels.length); }
                else if (e.key === "Enter") { e.preventDefault(); if (activeChannel) insertChannelMention(activeChannel); }
              }}
              // A press on a channel doesn't take the focus, so leaving always means the user moved on
              onBlur={() => setShowMentions(false)}
              data-placeholder={placeholder}
              className="w-full px-3 py-2.5 bg-dc-input aria-readonly:opacity-60 aria-readonly:cursor-not-allowed border border-dc-field-border rounded-lg text-dc-text-primary text-sm leading-6 outline-none hover:border-dc-field-border-hover focus:border-dc-accent focus:ring-1 focus:ring-dc-accent transition-colors min-h-24 whitespace-pre-wrap break-words empty:before:content-[attr(data-placeholder)] empty:before:text-dc-text-muted"
            />
            {menuOpen && (
              <div
                onMouseDown={(e) => e.preventDefault()}
                className="absolute z-20 w-64 bg-dc-bg-floating border border-dc-border rounded-lg shadow-2xl shadow-black/50 p-1.5"
                style={{
                  bottom: `calc(100% - ${mentionPos.top}px + 6px)`,
                  left: `${Math.max(0, Math.min(mentionPos.left, (editorRef.current?.offsetWidth ?? 256) - 256))}px`,
                }}
              >
                <p id={`${menuId}-title`} className="px-2 pt-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-dc-text-muted">
                  Channels{mentionFilter ? <> matching <span className="normal-case text-dc-text-secondary">#{mentionFilter}</span></> : null}
                </p>
                <div id={`${menuId}-list`} role="listbox" aria-labelledby={`${menuId}-title`}>
                  {filteredChannels.map((ch, i) => (
                    <button
                      key={ch.id}
                      id={optionId(ch)}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={i === activeIndex}
                      onMouseEnter={() => setActiveIndex(i)}
                      onClick={() => insertChannelMention(ch)}
                      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-sm text-left cursor-pointer ${
                        i === activeIndex ? "bg-dc-accent text-white" : "text-dc-text-secondary"
                      }`}
                    >
                      <OptionIcon option={{ kind: ch.type === "voice" ? "voice" : "channel" }} highlighted={i === activeIndex} />
                      <span className="truncate">{ch.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </Field>
  );
}
