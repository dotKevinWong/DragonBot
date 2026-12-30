import { CronBuilder } from "@/components/cron-builder";
import { ChannelSelect } from "@/components/ui/channel-select";
import { Field } from "@/components/ui/field";
import { TimezoneSelect } from "@/components/ui/timezone-select";
import { Toggle } from "@/components/ui/toggle";
import { COLOR_INPUT_CLASS, TEXTAREA_CLASS, TEXT_INPUT_CLASS } from "@/lib/form-classes";
import { PING_HINT, scheduleMessageTooLong } from "@/lib/text-limits";
import type { DiscordChannel } from "@/lib/guild-settings";

/** What a scheduled message's form edits. */
export interface ScheduleDraft {
  channelId: string;
  message: string;
  cronExpression: string;
  timezone: string;
  isEmbed: boolean;
  embedTitle: string | null;
  embedColor: string | null;
}

/** The fields of a scheduled message, for creating and editing one. The focus starts on the first. */
export function ScheduleFields({ value, onChange, channels }: {
  value: Partial<ScheduleDraft>;
  onChange: (patch: Partial<ScheduleDraft>) => void;
  /** The server's channels. */
  channels: DiscordChannel[];
}) {
  return (
    <>
      <ChannelSelect required autoFocus label="Channel" value={value.channelId || null} onChange={(v) => onChange({ channelId: v ?? "" })} channels={channels} />
      <Field label="Message" hint={value.isEmbed ? "An embed pings nobody." : PING_HINT} error={scheduleMessageTooLong(value)}>
        {(control) => (
          <textarea
            {...control}
            className={TEXTAREA_CLASS}
            value={value.message ?? ""}
            onChange={(e) => onChange({ message: e.target.value })}
            placeholder="Message content (supports Discord markdown)"
          />
        )}
      </Field>
      <Field custom label="Schedule">
        {(control, labelId) => (
          <div {...control} role="group" aria-labelledby={labelId} className="bg-dc-bg-tertiary/50 border border-dc-border rounded-lg p-4">
            <CronBuilder value={value.cronExpression ?? "0 9 * * *"} onChange={(cronExpression) => onChange({ cronExpression })} />
          </div>
        )}
      </Field>
      <TimezoneSelect value={value.timezone ?? "America/New_York"} onChange={(timezone) => onChange({ timezone })} />
      <Toggle label="Send as embed" checked={value.isEmbed ?? false} onChange={(isEmbed) => onChange({ isEmbed })} />
      {value.isEmbed && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Embed title">
            {(control) => (
              <input
                {...control}
                className={TEXT_INPUT_CLASS}
                value={value.embedTitle ?? ""}
                onChange={(e) => onChange({ embedTitle: e.target.value || null })}
                placeholder="Optional title"
              />
            )}
          </Field>
          <Field label="Embed color">
            {(control) => (
              <input
                {...control}
                type="color"
                className={COLOR_INPUT_CLASS}
                value={value.embedColor ?? "#5865f2"}
                onChange={(e) => onChange({ embedColor: e.target.value })}
              />
            )}
          </Field>
        </div>
      )}
    </>
  );
}
