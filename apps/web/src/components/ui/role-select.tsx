import type { DiscordRole } from "@/lib/guild-settings";
import { Field } from "./field";
import { SinglePicker } from "./picker";
import { emptyPickerText, roleOptions } from "./picker-options";

export function RoleSelect({ label, description, value, onChange, roles }: {
  label: string;
  description?: React.ReactNode;
  value: string | null;
  onChange: (v: string | null) => void;
  roles: DiscordRole[];
}) {
  return (
    <Field custom label={label} hint={description}>
      {(control, labelId) => (
        <SinglePicker
          {...control}
          labelId={labelId}
          value={value}
          onChange={onChange}
          options={roleOptions(roles)}
          unknownKind="role"
          emptyText={emptyPickerText(roles.length > 0, "roles")}
        />
      )}
    </Field>
  );
}
