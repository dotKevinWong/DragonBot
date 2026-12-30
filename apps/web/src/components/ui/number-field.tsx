"use client";

import { useState } from "react";
import { TEXT_INPUT_CLASS } from "@/lib/form-classes";
import { Field } from "./field";

/**
 * A whole number from `min` to `max`. The typed text is kept as typed until the field is left, so it can
 * be cleared and retyped. A valid number counts at once; one that isn't shows why, and becomes the
 * nearest valid number when the field is left (an empty field goes back to its last value).
 */
export function NumberField({ label, hint, value, onChange, min, max }: {
  label: string;
  hint?: React.ReactNode;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
}) {
  // The typed text; null when not being edited
  const [text, setText] = useState<string | null>(null);
  const [corrected, setCorrected] = useState<string | null>(null);
  const isValid = (t: string) => t.trim() !== "" && Number.isInteger(Number(t)) && Number(t) >= min && Number(t) <= max;
  const error = text !== null && text.trim() !== "" && !isValid(text) ? `Enter a whole number from ${min} to ${max}.` : null;

  return (
    <Field label={label} hint={hint} error={error} status={corrected}>
      {(control) => (
        <input
          {...control}
          type="number"
          className={TEXT_INPUT_CLASS}
          value={text ?? String(value)}
          min={min}
          max={max}
          onChange={(e) => {
            setText(e.target.value);
            setCorrected(null);
            // Counts at once, so Save turns on while typing and a click on it can't beat the blur
            if (isValid(e.target.value)) onChange(Number(e.target.value));
          }}
          onBlur={() => {
            if (error) {
              const nearest = Math.min(max, Math.max(min, Math.trunc(Number(text))));
              onChange(nearest);
              setCorrected(`Changed to ${nearest}: the value must be a whole number from ${min} to ${max}.`);
            }
            setText(null);
          }}
        />
      )}
    </Field>
  );
}
