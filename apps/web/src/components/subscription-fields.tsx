import { ChannelSelect } from "@/components/ui/channel-select";
import { Field } from "@/components/ui/field";
import { TEXTAREA_CLASS } from "@/lib/form-classes";
import { PING_HINT } from "@/lib/text-limits";
import type { DiscordChannel } from "@/lib/guild-settings";

/** What a YouTube subscription's form edits, besides which channel it follows. */
export interface SubscriptionDraft {
  notifyChannelId: string;
  customMessage: string | null;
}

/** The fields of a YouTube subscription, for adding and editing one. Each form puts its own first field above them. */
export function SubscriptionFields({ value, onChange, channels }: {
  value: Partial<SubscriptionDraft>;
  onChange: (patch: Partial<SubscriptionDraft>) => void;
  /** The server's channels. */
  channels: DiscordChannel[];
}) {
  return (
    <>
      <ChannelSelect required label="Notification channel" value={value.notifyChannelId || null} onChange={(v) => onChange({ notifyChannelId: v ?? "" })} channels={channels} />
      <Field label="Custom message (optional)" hint={<>Leave blank for default: &quot;**Channel** just uploaded a new video!&quot; {PING_HINT}</>}>
        {(control) => (
          <textarea
            {...control}
            className={TEXTAREA_CLASS}
            value={value.customMessage ?? ""}
            onChange={(e) => onChange({ customMessage: e.target.value || null })}
            placeholder="Use {title}, {url}, {channel} as placeholders"
          />
        )}
      </Field>
    </>
  );
}
