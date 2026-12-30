import type { DiscordChannel } from "@/lib/guild-settings";
import { Field } from "./field";
import { SinglePicker } from "./picker";
import { channelOptions, emptyPickerText } from "./picker-options";

export function ChannelSelect({ label, description, value, onChange, channels, textOnly, required, autoFocus }: {
  label: string;
  description?: React.ReactNode;
  value: string | null;
  onChange: (v: string | null) => void;
  channels: DiscordChannel[];
  /** Leaves announcement channels out, for the honeypot. */
  textOnly?: boolean;
  /** The field can't be empty: it asks for a channel, and there is no Clear button. */
  required?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <Field custom label={label} hint={description}>
      {(control, labelId) => (
        <SinglePicker
          {...control}
          labelId={labelId}
          value={value}
          onChange={onChange}
          options={channelOptions(channels, { textOnly })}
          unknownKind="channel"
          emptyText={emptyPickerText(channels.length > 0, "channels")}
          placeholder={required ? "Select a channel" : undefined}
          clearable={!required}
          autoFocus={autoFocus}
        />
      )}
    </Field>
  );
}
