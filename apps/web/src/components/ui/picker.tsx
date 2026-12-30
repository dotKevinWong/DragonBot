"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { announce } from "@/lib/announce";
import { useReadOnly } from "./read-only";

/** One choice in a picker. `kind` picks the leading icon: a channel hash, a speaker, or a role's colour dot. */
export interface PickerOption {
  id: string;
  label: string;
  kind: "channel" | "voice" | "role";
  /** Role colour, as a CSS colour. */
  color?: string;
}

/** `highlighted`: on the blurple of a menu's current option, where the usual grey doesn't show. */
export function OptionIcon({ option, highlighted }: { option: Pick<PickerOption, "kind" | "color">; highlighted?: boolean }) {
  const color = highlighted ? "text-white" : "text-dc-text-muted";
  if (option.kind === "role") {
    return <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: option.color ?? "#b5bac1" }} aria-hidden />;
  }
  if (option.kind === "voice") {
    return (
      <svg viewBox="0 0 24 24" className={`w-4 h-4 shrink-0 ${color}`} fill="currentColor" aria-hidden>
        <path d="M12 3a1 1 0 0 0-1.7-.7L6.6 6H4a2 2 0 0 0-2 2v8c0 1.1.9 2 2 2h2.6l3.7 3.7A1 1 0 0 0 12 21V3ZM15.1 8.3a1 1 0 0 1 1.4 0 5 5 0 0 1 0 7.4 1 1 0 1 1-1.4-1.4 3 3 0 0 0 0-4.6 1 1 0 0 1 0-1.4Z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className={`w-4 h-4 shrink-0 ${color}`} fill="currentColor" aria-hidden>
      <path d="M10.99 3.16A1 1 0 1 0 9 2.84L8.15 8H4a1 1 0 0 0 0 2h3.82l-.67 4H3a1 1 0 1 0 0 2h3.82l-.8 4.84a1 1 0 0 0 1.97.32L8.85 16h4.97l-.8 4.84a1 1 0 0 0 1.97.32l.86-5.16H20a1 1 0 1 0 0-2h-3.82l.67-4H21a1 1 0 1 0 0-2h-3.82l.8-4.84a1 1 0 1 0-1.97-.32L15.15 8h-4.97l.8-4.84ZM14.15 14l.67-4H9.85l-.67 4h4.97Z" />
    </svg>
  );
}

/**
 * The search box and option list both pickers open. The focus stays in the search box, a combobox, which
 * points at the highlighted option. Arrow keys move, Enter picks, Escape closes, and Tab moves on.
 */
function OptionMenu({ menuId, labelId, options, selectedId, onPick, onClose, emptyText }: {
  menuId: string;
  /** The id of the field's label: the search box and the list are named after it. */
  labelId: string;
  options: PickerOption[];
  /** The option highlighted at first. */
  selectedId?: string | null;
  onPick: (option: PickerOption) => void;
  onClose: () => void;
  emptyText: string;
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(() => Math.max(0, options.findIndex((o) => o.id === selectedId)));
  const listRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^[#@]/, "");
    return q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;
  }, [options, query]);
  // The list gets shorter when the last option is picked in a multi-choice picker
  const active = Math.min(activeIndex, filtered.length - 1);
  const optionId = (o: PickerOption) => `${menuId}-${o.id}`;

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  return (
    // Over the save bar (z-40), which would hide the last options
    <div className="absolute z-[42] left-0 right-0 top-full mt-1 bg-dc-bg-floating border border-dc-border rounded-lg shadow-2xl shadow-black/50 overflow-hidden">
      <div className="p-2 border-b border-dc-border">
        <input
          autoFocus
          id={`${menuId}-search`}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setActiveIndex(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setActiveIndex(Math.min(active + 1, filtered.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActiveIndex(Math.max(active - 1, 0)); }
            else if (e.key === "Enter") { e.preventDefault(); const o = filtered[active]; if (o) onPick(o); }
            else if (e.key === "Escape") { e.preventDefault(); onClose(); }
          }}
          placeholder="Search"
          autoComplete="off"
          role="combobox"
          aria-label="Search"
          aria-labelledby={`${menuId}-search ${labelId}`}
          aria-autocomplete="list"
          aria-expanded={filtered.length > 0}
          aria-controls={`${menuId}-list`}
          aria-activedescendant={filtered[active] && optionId(filtered[active])}
          className="w-full px-2.5 py-1.5 bg-dc-input border border-dc-field-border focus:border-dc-accent rounded-md text-sm text-dc-text-primary outline-none placeholder:text-dc-text-muted"
        />
      </div>
      <div role="status">
        {filtered.length === 0
          ? <p className="px-2 py-4.5 text-sm text-dc-text-muted text-center">{options.length === 0 ? emptyText : "No results"}</p>
          : <span className="sr-only">{filtered.length === 1 ? "1 option" : `${filtered.length} options`}</span>}
      </div>
      {filtered.length > 0 && (
        // tabIndex -1: browsers let Tab stop at a scrolling list. A press on it must not take the focus from the search box
        <div
          ref={listRef}
          id={`${menuId}-list`}
          role="listbox"
          aria-labelledby={labelId}
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
          className="max-h-64 overflow-y-auto p-1.5"
        >
          {filtered.map((o, i) => (
            <button
              key={o.id}
              id={optionId(o)}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={i === active}
              data-index={i}
              onMouseEnter={() => setActiveIndex(i)}
              onClick={() => onPick(o)}
              className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-sm text-left cursor-pointer ${
                i === active ? "bg-dc-accent text-white" : "text-dc-text-secondary"
              }`}
            >
              <OptionIcon option={o} highlighted={i === active} />
              <span className="truncate">{o.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Opening and closing a picker's menu. It closes when the focus or a press goes elsewhere. `close(true)`
 * puts the focus back on the button that opened it, for Escape and a pick.
 */
function usePickerMenu() {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapperRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  // After the next render, so a screen reader reads the new value with the button, not the old one
  const refocusNext = useRef(false);
  useLayoutEffect(() => {
    if (!refocusNext.current) return;
    refocusNext.current = false;
    triggerRef.current?.focus();
  });

  function close(refocus: boolean) {
    setOpen(false);
    refocusNext.current = refocus;
  }

  return {
    open,
    close,
    wrapperProps: {
      ref: wrapperRef,
      onBlur: (e: React.FocusEvent) => {
        if (e.relatedTarget && !wrapperRef.current?.contains(e.relatedTarget)) setOpen(false);
      },
    },
    triggerProps: {
      ref: triggerRef,
      "aria-haspopup": "listbox",
      "aria-expanded": open,
      onClick: () => setOpen((o) => !o),
      // The arrow keys open a native select too
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setOpen(true); }
      },
    },
  } as const;
}

/** Ids that tie a picker to its Field. */
interface PickerFieldProps {
  id: string;
  /** The id of the field's label. A <label> can't name these pickers: it would hide the picked value from screen readers. */
  labelId: string;
  "aria-describedby"?: string;
}

/**
 * A single-choice searchable dropdown. A stored ID that isn't among the options (deleted, or
 * DragonBot can't see it) shows as "Unknown …" with the ID, never silently as "None".
 */
export function SinglePicker({ id, labelId, "aria-describedby": describedBy, value, onChange, options, unknownKind, emptyText, placeholder = "None", clearable = true, autoFocus, disabled: disabledProp }: PickerFieldProps & {
  value: string | null;
  onChange: (v: string | null) => void;
  options: PickerOption[];
  unknownKind: "channel" | "role";
  emptyText: string;
  /** Shown when nothing is picked. */
  placeholder?: string;
  /** False when the field can't be empty: there is no Clear button. */
  clearable?: boolean;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  const readOnly = useReadOnly();
  const disabled = disabledProp || readOnly;
  const { open, close, wrapperProps, triggerProps } = usePickerMenu();

  const current = value ? options.find((o) => o.id === value) : undefined;
  const canClear = clearable && value && !disabled;

  return (
    <div {...wrapperProps} className="relative">
      <button
        {...triggerProps}
        type="button"
        id={id}
        autoFocus={autoFocus}
        disabled={disabled}
        aria-labelledby={`${labelId} ${id}-value`}
        aria-describedby={describedBy}
        className={`w-full flex items-center gap-2 pl-3 h-10 bg-dc-input border rounded-lg text-sm text-left transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${canClear ? "pr-16" : "pr-10"} ${
          open ? "border-dc-accent" : "border-dc-field-border hover:border-dc-field-border-hover"
        }`}
      >
        {value && <OptionIcon option={current ?? { kind: unknownKind === "role" ? "role" : "channel", color: "var(--color-dc-off)" }} />}
        <span id={`${id}-value`} className={`truncate ${current ? "text-dc-text-primary" : "text-dc-text-muted"}`}>
          {current ? current.label : value ? <>Unknown {unknownKind} <span className="font-mono text-xs">({value})</span></> : placeholder}
        </span>
        <svg viewBox="0 0 24 24" className={`absolute right-3 w-4 h-4 text-dc-text-muted transition-transform ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {canClear && (
        <button
          type="button"
          id={`${id}-clear`}
          aria-label="Clear"
          aria-labelledby={`${id}-clear ${labelId}`}
          onClick={() => { onChange(null); close(true); }}
          className="absolute right-8 top-2 w-6 h-6 flex items-center justify-center rounded text-dc-text-muted hover:text-dc-text-primary cursor-pointer"
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      )}
      {open && (
        <OptionMenu
          menuId={`${id}-menu`}
          labelId={labelId}
          options={options}
          selectedId={value}
          emptyText={emptyText}
          onClose={() => close(true)}
          onPick={(o) => { onChange(o.id); close(true); }}
        />
      )}
    </div>
  );
}

/** A multi-choice picker: the chosen items as removable chips, and an Add button that opens a search. */
export function MultiPicker({ id, labelId, "aria-describedby": describedBy, values, onChange, options, unknownKind, emptyText, addLabel, disabled: disabledProp }: PickerFieldProps & {
  values: string[];
  onChange: (v: string[]) => void;
  options: PickerOption[];
  unknownKind: "channel" | "role";
  emptyText: string;
  addLabel: string;
  disabled?: boolean;
}) {
  const readOnly = useReadOnly();
  const disabled = disabledProp || readOnly;
  const { open, close, wrapperProps, triggerProps } = usePickerMenu();

  const byId = useMemo(() => new Map(options.map((o) => [o.id, o])), [options]);
  const remaining = useMemo(() => options.filter((o) => !values.includes(o.id)), [options, values]);

  return (
    <div {...wrapperProps} id={id} role="group" aria-labelledby={labelId} aria-describedby={describedBy} className="relative">
      <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-dc-input border border-dc-field-border rounded-lg min-h-10">
        {values.map((value) => {
          const o = byId.get(value);
          const name = o ? o.label : `Unknown ${unknownKind}`;
          return (
            <span key={value} className="inline-flex items-center gap-1.5 pl-2 pr-0.5 h-7 rounded-md bg-dc-raised text-sm text-dc-text-primary max-w-full">
              <OptionIcon option={o ?? { kind: unknownKind === "role" ? "role" : "channel", color: "var(--color-dc-off)" }} />
              <span className={`truncate ${o ? "" : "text-dc-text-muted"}`} title={o ? undefined : value}>
                {name}
              </span>
              {!disabled && (
                <RemoveButton
                  label={o ? name : `${name} ${value}`}
                  onClick={() => {
                    onChange(values.filter((v) => v !== value));
                    announce(`Removed ${name}`);
                    close(true); // this button is going away
                  }}
                />
              )}
            </span>
          );
        })}
        {!disabled && (
          <button
            {...triggerProps}
            type="button"
            className="inline-flex items-center gap-1 px-2 h-7 rounded-md text-sm text-dc-text-muted hover:text-dc-text-primary hover:bg-white/5 cursor-pointer"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden><path d="M12 5v14M5 12h14" /></svg>
            {addLabel}
          </button>
        )}
      </div>
      {open && (
        <OptionMenu
          menuId={`${id}-menu`}
          labelId={labelId}
          options={remaining}
          emptyText={options.length === 0 ? emptyText : "Everything is already added"}
          onClose={() => close(true)}
          onPick={(o) => { onChange([...values, o.id]); announce(`Added ${o.label}`); }}
        />
      )}
    </div>
  );
}

/** The small cross on a chip. */
export function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Remove ${label}`}
      onClick={onClick}
      className="shrink-0 w-6 h-6 flex items-center justify-center rounded text-dc-text-muted hover:text-dc-text-primary hover:bg-white/10 cursor-pointer"
    >
      <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
    </button>
  );
}
