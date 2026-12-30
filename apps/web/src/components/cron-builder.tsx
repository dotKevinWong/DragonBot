"use client";

import { useState, useCallback, useId } from "react";
import { Field } from "@/components/ui/field";
import { FIELD_LABEL_CLASS, SELECT_CLASS, TEXT_INPUT_CLASS } from "@/lib/form-classes";
import { cronDays, describeCron } from "@/lib/cron-text";

const DAYS = [
  { label: "Mon", name: "Monday", value: 1 },
  { label: "Tue", name: "Tuesday", value: 2 },
  { label: "Wed", name: "Wednesday", value: 3 },
  { label: "Thu", name: "Thursday", value: 4 },
  { label: "Fri", name: "Friday", value: 5 },
  { label: "Sat", name: "Saturday", value: 6 },
  { label: "Sun", name: "Sunday", value: 0 },
] as const;

const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);

const INTERVALS = [
  { label: "Every 15 minutes", minutes: 15 },
  { label: "Every 30 minutes", minutes: 30 },
  { label: "Every hour", minutes: 60 },
  { label: "Every 2 hours", minutes: 120 },
  { label: "Every 6 hours", minutes: 360 },
  { label: "Every 12 hours", minutes: 720 },
  { label: "Every 24 hours", minutes: 1440 },
] as const;

/** The three time selects share a row, and wrap where there is no room for their text and arrow. */
const TIME_SELECT_CLASS = `${SELECT_CLASS} flex-1 min-w-20`;

interface CronBuilderProps {
  value: string;
  onChange: (cron: string) => void;
}

type Mode = "single" | "multiple" | "advanced";

const MODES: { mode: Mode; label: string }[] = [
  { mode: "single", label: "At a time" },
  { mode: "multiple", label: "Repeating" },
  { mode: "advanced", label: "Advanced" },
];

interface SingleState {
  hour: number;
  minute: number;
  period: "AM" | "PM";
  days: number[];
}

interface MultipleState {
  intervalMinutes: number;
  days: number[];
}

/** Parse a cron expression back into builder state if possible. */
function parseCron(cron: string): { mode: Mode; single: SingleState; multiple: MultipleState } {
  const defaults = {
    single: { hour: 9, minute: 0, period: "AM" as const, days: [] },
    multiple: { intervalMinutes: 1440, days: [] },
  };

  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return { mode: "advanced", ...defaults };

  const [minField, hourField, domField, monthField, dowField] = parts as [string, string, string, string, string];

  // The pickers can't hold a day of the month, a month, or days they can't read: only Advanced keeps them
  const pickedDays = cronDays(dowField);
  if (domField !== "*" || monthField !== "*" || !pickedDays) return { mode: "advanced", ...defaults };
  const days = dowField === "*" ? [] : pickedDays;

  // Try multiple mode: */N * * * [dow] or 0 */N * * [dow]
  if (minField.startsWith("*/") && hourField === "*") {
    const interval = Number(minField.slice(2));
    if (!isNaN(interval) && INTERVALS.some((i) => i.minutes === interval)) {
      return { mode: "multiple", single: defaults.single, multiple: { intervalMinutes: interval, days } };
    }
  }
  if (minField === "0" && hourField.startsWith("*/")) {
    const hourInterval = Number(hourField.slice(2));
    if (!isNaN(hourInterval)) {
      const intervalMinutes = hourInterval * 60;
      if (INTERVALS.some((i) => i.minutes === intervalMinutes)) {
        return { mode: "multiple", single: defaults.single, multiple: { intervalMinutes, days } };
      }
    }
  }

  // Try single mode: M H * * [dow]
  const min = Number(minField);
  const hour24 = Number(hourField);
  if (!isNaN(min) && !isNaN(hour24) && min >= 0 && min <= 59 && hour24 >= 0 && hour24 <= 23) {
    const period = hour24 >= 12 ? "PM" as const : "AM" as const;
    const hour12 = hour24 === 0 ? 12 : hour24 > 12 ? hour24 - 12 : hour24;
    return {
      mode: "single",
      single: { hour: hour12, minute: min, period, days },
      multiple: defaults.multiple,
    };
  }

  return { mode: "advanced", ...defaults };
}

function buildCron(mode: Mode, single: SingleState, multiple: MultipleState, advancedValue: string): string {
  if (mode === "advanced") return advancedValue;

  const dowField = (days: number[]) => {
    if (days.length === 0 || days.length === 7) return "*";
    return days.sort((a, b) => a - b).join(",");
  };

  if (mode === "single") {
    let hour24 = single.hour;
    if (single.period === "AM" && single.hour === 12) hour24 = 0;
    else if (single.period === "PM" && single.hour !== 12) hour24 = single.hour + 12;
    return `${single.minute} ${hour24} * * ${dowField(single.days)}`;
  }

  // Multiple mode
  const dow = dowField(multiple.days);
  if (multiple.intervalMinutes < 60) {
    return `*/${multiple.intervalMinutes} * * * ${dow}`;
  }
  if (multiple.intervalMinutes === 60) {
    return `0 * * * ${dow}`;
  }
  const hours = multiple.intervalMinutes / 60;
  if (multiple.intervalMinutes === 1440) {
    return `0 0 * * ${dow}`;
  }
  return `0 */${hours} * * ${dow}`;
}

export function CronBuilder({ value, onChange }: CronBuilderProps) {
  const id = useId();
  const parsed = parseCron(value);
  const [mode, setMode] = useState<Mode>(parsed.mode);
  const [single, setSingle] = useState<SingleState>(parsed.single);
  const [multiple, setMultiple] = useState<MultipleState>(parsed.multiple);
  const [advancedValue, setAdvancedValue] = useState(mode === "advanced" ? value : "");

  const emitCron = useCallback(
    (m: Mode, s: SingleState, mul: MultipleState, adv: string) => {
      const cron = buildCron(m, s, mul, adv);
      onChange(cron);
    },
    [onChange],
  );

  // When mode changes, emit new cron
  const handleModeChange = (newMode: Mode) => {
    setMode(newMode);
    if (newMode === "advanced") {
      setAdvancedValue(buildCron(mode, single, multiple, advancedValue));
    }
    emitCron(newMode, single, multiple, newMode === "advanced" ? buildCron(mode, single, multiple, advancedValue) : advancedValue);
  };

  const updateSingle = (patch: Partial<SingleState>) => {
    const next = { ...single, ...patch };
    setSingle(next);
    emitCron(mode, next, multiple, advancedValue);
  };

  const updateMultiple = (patch: Partial<MultipleState>) => {
    const next = { ...multiple, ...patch };
    setMultiple(next);
    emitCron(mode, single, next, advancedValue);
  };

  const toggleDay = (dayValue: number, forMode: "single" | "multiple") => {
    if (forMode === "single") {
      const days = single.days.includes(dayValue)
        ? single.days.filter((d) => d !== dayValue)
        : [...single.days, dayValue];
      updateSingle({ days });
    } else {
      const days = multiple.days.includes(dayValue)
        ? multiple.days.filter((d) => d !== dayValue)
        : [...multiple.days, dayValue];
      updateMultiple({ days });
    }
  };

  const currentDays = mode === "single" ? single.days : multiple.days;
  const preview = describeCron(value);

  return (
    <div className="space-y-4">
      {/* Mode toggle */}
      <div className="flex items-center justify-center">
        <div role="group" aria-label="Schedule type" className="inline-flex flex-wrap justify-center rounded-lg bg-dc-bg-tertiary p-1">
          {MODES.map((m) => (
            <button
              key={m.mode}
              type="button"
              aria-pressed={mode === m.mode}
              onClick={() => handleModeChange(m.mode)}
              className={`px-2.5 sm:px-4 py-1.5 text-sm rounded-md transition-colors cursor-pointer ${
                mode === m.mode
                  ? "bg-dc-bg-secondary text-dc-text-primary shadow-sm"
                  : "text-dc-text-muted hover:text-dc-text-secondary"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Single mode: time picker */}
      {mode === "single" && (
        <div role="group" aria-labelledby={`${id}-at`}>
          <span id={`${id}-at`} className={FIELD_LABEL_CLASS}>At</span>
          <div className="flex flex-wrap items-center gap-2 max-w-72">
            <select aria-label="Hour" className={TIME_SELECT_CLASS} value={single.hour} onChange={(e) => updateSingle({ hour: Number(e.target.value) })}>
              {HOURS.map((h) => (
                <option key={h} value={h}>{h}</option>
              ))}
            </select>
            <span className="text-dc-text-muted" aria-hidden>:</span>
            <select aria-label="Minute" className={TIME_SELECT_CLASS} value={single.minute} onChange={(e) => updateSingle({ minute: Number(e.target.value) })}>
              {MINUTES.map((m) => (
                <option key={m} value={m}>{String(m).padStart(2, "0")}</option>
              ))}
            </select>
            <select aria-label="AM or PM" className={TIME_SELECT_CLASS} value={single.period} onChange={(e) => updateSingle({ period: e.target.value as "AM" | "PM" })}>
              <option value="AM">AM</option>
              <option value="PM">PM</option>
            </select>
          </div>
        </div>
      )}

      {/* Multiple mode: interval picker */}
      {mode === "multiple" && (
        <Field label="Every">
          {(control) => (
            <select {...control} className={SELECT_CLASS} value={multiple.intervalMinutes} onChange={(e) => updateMultiple({ intervalMinutes: Number(e.target.value) })}>
              {INTERVALS.map((i) => (
                <option key={i.minutes} value={i.minutes}>{i.label.replace("Every ", "")}</option>
              ))}
            </select>
          )}
        </Field>
      )}

      {/* Advanced mode: raw cron input */}
      {mode === "advanced" && (
        <Field
          label="Cron expression"
          hint={<>Format: minute hour day-of-month month day-of-week (e.g. <code className="text-dc-mention-text">0 20 * * 4</code> = Thu 8 PM)</>}
        >
          {(control) => (
            <input
              {...control}
              className={`${TEXT_INPUT_CLASS} font-mono`}
              value={advancedValue}
              onChange={(e) => {
                setAdvancedValue(e.target.value);
                emitCron("advanced", single, multiple, e.target.value);
              }}
              placeholder="0 20 * * 4"
            />
          )}
        </Field>
      )}

      {/* Day of week picker (single + multiple modes) */}
      {mode !== "advanced" && (
        <div role="group" aria-labelledby={`${id}-days`}>
          <span id={`${id}-days`} className={FIELD_LABEL_CLASS}>Day of the week</span>
          <div className="flex flex-wrap gap-2">
            {DAYS.map((day) => {
              const active = currentDays.includes(day.value);
              return (
                <button
                  key={day.value}
                  type="button"
                  aria-label={day.name}
                  aria-pressed={active}
                  onClick={() => toggleDay(day.value, mode as "single" | "multiple")}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-colors cursor-pointer border ${
                    active
                      ? "bg-dc-success/20 border-dc-success text-dc-success-text"
                      : "bg-dc-bg-tertiary border-dc-border text-dc-text-muted hover:text-dc-text-secondary hover:border-dc-text-muted"
                  }`}
                >
                  {active ? (
                    <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
                      <path d="M13.78 4.22a.75.75 0 010 1.06l-7.25 7.25a.75.75 0 01-1.06 0L2.22 9.28a.75.75 0 011.06-1.06L6 10.94l6.72-6.72a.75.75 0 011.06 0z" />
                    </svg>
                  ) : (
                    <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
                      <circle cx="8" cy="8" r="5.5" />
                      <line x1="5.5" y1="8" x2="10.5" y2="8" />
                    </svg>
                  )}
                  {day.label}
                </button>
              );
            })}
          </div>
          {currentDays.length === 0 && (
            <p className="text-xs text-dc-text-muted mt-1">No days selected = every day</p>
          )}
        </div>
      )}

      {/* Preview */}
      <div className="flex flex-wrap items-center gap-x-2 pt-1 border-t border-dc-border">
        <span className="text-xs text-dc-text-muted">Preview:</span>
        <span className="text-sm text-dc-text-primary font-medium min-w-0 break-words">{preview}</span>
        {mode !== "advanced" && (
          <code className="text-xs text-dc-text-muted ml-auto font-mono">{value}</code>
        )}
      </div>
    </div>
  );
}
