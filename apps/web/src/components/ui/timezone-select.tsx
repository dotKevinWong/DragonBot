import { SELECT_CLASS } from "@/lib/form-classes";
import { TIMEZONES } from "@/lib/timezones";
import { Field } from "./field";

/** A timezone dropdown. A stored one outside the list is offered too: a select would show the first option instead. */
export function TimezoneSelect({ value, onChange }: { value: string; onChange: (timezone: string) => void }) {
  const options: readonly string[] = TIMEZONES;
  return (
    <Field label="Timezone">
      {(control) => (
        <select {...control} className={SELECT_CLASS} value={value} onChange={(e) => onChange(e.target.value)}>
          {(options.includes(value) ? options : [value, ...options]).map((tz) => (
            <option key={tz} value={tz}>{tz}</option>
          ))}
        </select>
      )}
    </Field>
  );
}
