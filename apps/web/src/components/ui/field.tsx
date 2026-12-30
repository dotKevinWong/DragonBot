"use client";

import { useId } from "react";
import { FIELD_HINT_CLASS, FIELD_LABEL_CLASS } from "@/lib/form-classes";

/** What a field's control must carry, so its label, hint and error are read with it. */
export interface FieldControlProps {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
}

/**
 * A label, its control, and the hint and error under it, all connected. Spread the first argument of
 * `children` on the control:
 *
 *   <Field label="Name">{(control) => <input {...control} … />}</Field>
 *
 * A <label> names inputs, selects and textareas only. For anything else (a picker, the message editor,
 * a group of controls) pass `custom` and name the control with the second argument, the label's id.
 */
export function Field({ label, hint, error, status, custom, children }: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  /** What is wrong with the value. Pass null while it is fine: the space it goes in must exist for it to be read out. */
  error?: string | null;
  /** A remark that isn't an error, in the same place. */
  status?: string | null;
  custom?: boolean;
  children: (control: FieldControlProps, labelId: string) => React.ReactNode;
}) {
  const id = useId();
  const labelId = `${id}-label`;
  const hintId = `${id}-hint`;
  const remarkId = `${id}-remark`;
  const remark = error || status;
  const describedBy = [remark && remarkId, hint && hintId].filter(Boolean).join(" ");
  const control: FieldControlProps = {
    id,
    ...(describedBy ? { "aria-describedby": describedBy } : {}),
    ...(error ? { "aria-invalid": true } : {}),
  };

  return (
    <div>
      {custom
        ? <span id={labelId} className={FIELD_LABEL_CLASS}>{label}</span>
        : <label id={labelId} htmlFor={id} className={FIELD_LABEL_CLASS}>{label}</label>}
      {children(control, labelId)}
      {(error !== undefined || status !== undefined) && (
        <div aria-live="polite">
          {remark && <p id={remarkId} className={`text-xs mt-1.5 ${error ? "text-dc-danger-text" : "text-dc-text-secondary"}`}>{remark}</p>}
        </div>
      )}
      {hint && <p id={hintId} className={FIELD_HINT_CLASS}>{hint}</p>}
    </div>
  );
}
