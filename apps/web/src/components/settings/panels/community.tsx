import { Toggle } from "@/components/ui/toggle";
import { Section, Divider } from "../section";
import { ChannelSelect } from "@/components/ui/channel-select";
import { RoleSelect } from "@/components/ui/role-select";
import { MultiPicker } from "@/components/ui/picker";
import { channelOptions, emptyPickerText, roleOptions } from "@/components/ui/picker-options";
import { Field } from "@/components/ui/field";
import { NumberField } from "@/components/ui/number-field";
import { TimezoneSelect } from "@/components/ui/timezone-select";
import { TEXTAREA_CLASS } from "@/lib/form-classes";
import { PING_HINT } from "@/lib/text-limits";
import type { PanelProps } from "./types";

export function XpPanel({ settings, update, channels, roles }: PanelProps) {
  return (
    <>
      <Section>
        <Toggle
          label="Enable XP and levels"
          description="Members earn XP for chatting (once per cooldown) and level up. /rank and /leaderboard show progress."
          checked={settings.isXpEnabled}
          onChange={(v) => update("isXpEnabled", v)}
        />
        <Divider />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <NumberField label="Min XP per message" value={settings.xpMin} onChange={(v) => update("xpMin", v)} min={1} max={1000} />
          <NumberField label="Max XP per message" value={settings.xpMax} onChange={(v) => update("xpMax", v)} min={1} max={1000} />
          <NumberField label="Cooldown (seconds)" value={settings.xpCooldownSeconds} onChange={(v) => update("xpCooldownSeconds", v)} min={0} max={3600} />
        </div>
        <ChannelSelect
          label="Level-up announcement channel"
          description="Leave empty to announce in the channel where the member levels up."
          value={settings.xpLevelupChannelId}
          onChange={(v) => update("xpLevelupChannelId", v)}
          channels={channels}
        />
        <Divider />
        <Toggle
          label="Public leaderboard page"
          description="Anyone with the link can see it, without signing in. When off, members can still see it with /leaderboard in Discord and in the dashboard after signing in."
          checked={settings.isLeaderboardPublic}
          onChange={(v) => update("isLeaderboardPublic", v)}
        />
      </Section>
      <Section title="Exclusions" description="No XP is earned in these channels or by members with these roles.">
        <Field custom label="Excluded channels">
          {(control, labelId) => (
            <MultiPicker
              {...control}
              labelId={labelId}
              values={settings.xpExcludedChannelIds}
              onChange={(v) => update("xpExcludedChannelIds", v)}
              options={channelOptions(channels)}
              unknownKind="channel"
              emptyText={emptyPickerText(channels.length > 0, "channels")}
              addLabel="Add channel"
            />
          )}
        </Field>
        <Field custom label="Excluded roles">
          {(control, labelId) => (
            <MultiPicker
              {...control}
              labelId={labelId}
              values={settings.xpExcludedRoleIds}
              onChange={(v) => update("xpExcludedRoleIds", v)}
              options={roleOptions(roles)}
              unknownKind="role"
              emptyText={emptyPickerText(roles.length > 0, "roles")}
              addLabel="Add role"
            />
          )}
        </Field>
      </Section>
    </>
  );
}

export function BirthdaysPanel({ settings, update, channels, roles }: PanelProps) {
  return (
    <>
      <Section>
        <Toggle
          label="Enable birthday announcements"
          description="Members set their birthday with /birthday set. Birthdays are announced at 9 AM in the timezone below."
          checked={settings.isBirthdayEnabled}
          onChange={(v) => update("isBirthdayEnabled", v)}
        />
        <Divider />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <ChannelSelect label="Announcement channel" value={settings.birthdayChannelId} onChange={(v) => update("birthdayChannelId", v)} channels={channels} />
          <RoleSelect label="Birthday role" description="Given for the day." value={settings.birthdayRoleId} onChange={(v) => update("birthdayRoleId", v)} roles={roles} />
        </div>
        <TimezoneSelect value={settings.birthdayTimezone} onChange={(v) => update("birthdayTimezone", v)} />
      </Section>
      <Section title="Message">
        <Field
          label="Custom message"
          hint={<>
            Use <code className="px-1 rounded bg-dc-mention text-dc-mention-text">{"{user}"}</code> for the mention and{" "}
            <code className="px-1 rounded bg-dc-mention text-dc-mention-text">{"{age}"}</code> for the ordinal age (e.g. 27th). Leave blank for the default. {PING_HINT}
          </>}
        >
          {(control) => (
            <textarea
              {...control}
              className={`${TEXTAREA_CLASS} min-h-16`}
              value={settings.birthdayMessage ?? ""}
              onChange={(e) => update("birthdayMessage", e.target.value || null)}
              placeholder="Happy {age} birthday {user}! 🎂🎉"
            />
          )}
        </Field>
      </Section>
    </>
  );
}

export function SuggestionsPanel({ settings, update }: PanelProps) {
  return (
    <Section>
      <Toggle
        label="Enable /suggest"
        description="Members can send suggestions. They're posted to the mod notes channel (Moderation) with vote reactions, and listed on the Suggestions page."
        checked={settings.isSuggestionsEnabled}
        onChange={(v) => update("isSuggestionsEnabled", v)}
      />
    </Section>
  );
}
