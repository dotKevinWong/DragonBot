import { useId } from "react";
import { DEADLINE_CATEGORIES, type DeadlineCategory } from "@dragonbot/db/contracts";
import { Switch, Toggle } from "@/components/ui/toggle";
import { ChannelSelect } from "@/components/ui/channel-select";
import { Field } from "@/components/ui/field";
import { SELECT_CLASS } from "@/lib/form-classes";
import { Section, Divider } from "../section";
import type { PanelProps } from "./types";

const CATEGORY_TEXT: Record<DeadlineCategory, { label: string; description: string }> = {
  registration: { label: "Registration", description: "Add/drop, withdrawal and enrollment" },
  term: { label: "Term dates", description: "First and last days, exams, breaks and holidays" },
  coop: { label: "Co-op", description: "Co-op cycles, add/drop and withdrawal" },
  graduation: { label: "Graduation", description: "Degree applications and ceremonies" },
};

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** One switch per kind of date. The value keeps the order of DEADLINE_CATEGORIES. */
function CategoryPicker({ selected, onChange }: { selected: DeadlineCategory[]; onChange: (v: DeadlineCategory[]) => void }) {
  const id = useId();
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      {DEADLINE_CATEGORIES.map((category) => (
        <div key={category} className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg bg-dc-input border border-dc-border">
          <div className="min-w-0">
            <p className="text-sm text-dc-text-primary">{CATEGORY_TEXT[category].label}</p>
            <p id={`${id}-${category}`} className="text-xs text-dc-text-muted">{CATEGORY_TEXT[category].description}</p>
          </div>
          <Switch
            checked={selected.includes(category)}
            onChange={(on) => onChange(DEADLINE_CATEGORIES.filter((c) => (c === category ? on : selected.includes(c))))}
            label={CATEGORY_TEXT[category].label}
            describedBy={`${id}-${category}`}
          />
        </div>
      ))}
    </div>
  );
}

export function DeadlinesPanel({ settings, update, channels }: PanelProps) {
  return (
    <>
      <Section>
        <Toggle
          label="Post deadline reminders"
          description="Once a week, usually on Monday, the dates of the next seven days. The day before a date that starts with “Last Day”, a reminder. DragonBot reads them from Drexel's academic calendar, and every post links to it. /deadlines works either way."
          checked={settings.isDeadlinesEnabled}
          onChange={(v) => update("isDeadlinesEnabled", v)}
        />
        <Divider />
        <ChannelSelect
          label="Deadlines channel"
          description="Without a channel, nothing is posted. Posts usually go out between 9 AM and 1 PM Eastern."
          value={settings.deadlinesChannelId}
          onChange={(v) => update("deadlinesChannelId", v)}
          channels={channels}
        />
      </Section>
      <Section title="Kinds of dates" description="Choose what gets posted.">
        <CategoryPicker selected={settings.deadlineCategories} onChange={(v) => update("deadlineCategories", v)} />
      </Section>
    </>
  );
}

export function EventsPanel({ settings, update, channels }: PanelProps) {
  return (
    <Section>
      <Toggle
        label="Post campus events"
        description="Once a week, the public events of the next seven days on DragonLink, as many as fit in one post. /events works either way."
        checked={settings.isEventsEnabled}
        onChange={(v) => update("isEventsEnabled", v)}
      />
      <Divider />
      <ChannelSelect
        label="Events channel"
        description="Without a channel, nothing is posted."
        value={settings.eventsChannelId}
        onChange={(v) => update("eventsChannelId", v)}
        channels={channels}
      />
      <Field label="Day" hint="Posts usually go out between 9 AM and 1 PM Eastern.">
        {(control) => (
          <select {...control} className={SELECT_CLASS} value={settings.eventsDay} onChange={(e) => update("eventsDay", Number(e.target.value))}>
            {DAYS.map((day, i) => <option key={day} value={i}>{day}</option>)}
          </select>
        )}
      </Field>
    </Section>
  );
}
