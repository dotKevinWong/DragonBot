"use client";

import { useRef, useState } from "react";
import type { FieldControlProps } from "@/components/ui/field";
import { RemoveButton } from "@/components/ui/picker";
import { announce } from "@/lib/announce";

/** A list of texts as removable chips. Enter or a comma adds the typed text; Backspace in the empty box removes the last one. */
export function TagInput({ values, onChange, placeholder, ...control }: FieldControlProps & {
  values: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
}) {
  const [input, setInput] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  function remove(value: string) {
    onChange(values.filter((x) => x !== value));
    announce(`Removed ${value}`);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if ((e.key === "Enter" || e.key === ",") && input.trim()) {
      e.preventDefault();
      // Not lowercased: image hosts like imgur use case-sensitive paths
      const val = input.trim();
      if (!values.includes(val)) {
        onChange([...values, val]);
        announce(`Added ${val}`);
      }
      setInput("");
    }
    if (e.key === "Backspace" && !input && values.length > 0) remove(values[values.length - 1]!);
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-dc-input border border-dc-field-border rounded-lg min-h-10 focus-within:border-dc-accent focus-within:ring-1 focus-within:ring-dc-accent transition-colors">
      {values.map((v) => (
        <span key={v} className="inline-flex items-center gap-1 pl-2 pr-0.5 h-7 rounded-md bg-dc-raised text-sm text-dc-text-primary max-w-full">
          <span className="truncate">{v}</span>
          {/* The button goes away with its chip, so the focus moves to the box */}
          <RemoveButton label={v} onClick={() => { remove(v); inputRef.current?.focus(); }} />
        </span>
      ))}
      <input
        {...control}
        ref={inputRef}
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={values.length === 0 ? placeholder : ""}
        className="flex-1 min-w-[140px] px-1.5 bg-transparent border-none text-dc-text-primary text-sm outline-none placeholder:text-dc-text-muted"
      />
    </div>
  );
}
