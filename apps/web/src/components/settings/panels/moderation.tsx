"use client";

import { useState } from "react";
import { REPEAT_SPAM_MIN_CHANNELS, REPEAT_SPAM_MAX_CHANNELS } from "@dragonbot/db/honeypot";
import { Toggle } from "@/components/ui/toggle";
import { Section, Divider } from "../section";
import { ChannelSelect } from "@/components/ui/channel-select";
import { EventPicker } from "../event-picker";
import { Field } from "@/components/ui/field";
import { NumberField } from "@/components/ui/number-field";
import { announce } from "@/lib/announce";
import { SELECT_CLASS } from "@/lib/form-classes";
import type { PanelProps } from "./types";

export function ReportsPanel({ settings, update, channels }: PanelProps) {
  return (
    <Section>
      <Toggle
        label="Accept reports"
        description="Members right-click a message, choose Apps, then Report to moderators. The report names who sent it, and only they see the confirmation."
        checked={settings.isReportsEnabled}
        onChange={(v) => update("isReportsEnabled", v)}
      />
      <Divider />
      <ChannelSelect
        label="Reports channel"
        description="Pick a channel only staff can see. DragonBot doesn't post reports in a channel that @everyone, the verification role or the intro role can see."
        value={settings.reportsChannelId}
        onChange={(v) => update("reportsChannelId", v)}
        channels={channels}
      />
    </Section>
  );
}

export function ModerationPanel({ settings, update, channels }: PanelProps) {
  return (
    <Section>
      <Toggle
        label="Cross-server ban sync"
        description="A ban here is copied to every other DragonBot server that also has ban sync on. Honeypot bans are never copied."
        checked={settings.isBanSyncEnabled}
        onChange={(v) => update("isBanSyncEnabled", v)}
      />
      <Divider />
      <ChannelSelect
        label="Mod notes channel"
        description="Where /suggest posts new suggestions for staff to vote on."
        value={settings.modNotesChannelId}
        onChange={(v) => update("modNotesChannelId", v)}
        channels={channels}
      />
    </Section>
  );
}

export function LoggingPanel({ settings, update, channels }: PanelProps) {
  return (
    <>
      <Section>
        <Toggle label="Enable audit logging" checked={settings.isLoggingEnabled} onChange={(v) => update("isLoggingEnabled", v)} />
        <ChannelSelect
          label="Log channel"
          description="Honeypot notices also go here whenever logging is on, whatever events are picked below."
          value={settings.logChannelId}
          onChange={(v) => update("logChannelId", v)}
          channels={channels}
        />
      </Section>
      <Section title="Events" description="Choose what gets logged.">
        <EventPicker selected={settings.logEvents} onChange={(v) => update("logEvents", v)} />
      </Section>
    </>
  );
}

const PICK_CHANNEL = "Pick a channel first.";

/**
 * The "pick a channel" hint is local UI state. The page remounts the panel on Reset, which clears it.
 */
export function HoneypotPanel({ settings, update, channels, hasDiscordData }: PanelProps) {
  const [showChannelHint, setShowChannelHint] = useState(false);
  // The same filter the channel picker uses, so the guard accepts only a channel the picker can show
  const canEnable = hasDiscordData && channels.some((c) => c.type === "text" && c.id === settings.honeypotChannelId);

  return (
    <>
      <div className="mb-4 px-4 py-3 rounded-lg border border-dc-warning/30 bg-dc-warning/10 text-sm text-dc-text-secondary">
        Changing these settings needs Manage Server or full dashboard access. Test with an alt account: if you aren&apos;t staff, posting in the trap removes you.
      </div>
      <Section title="Channel trap" description="Keeps a pinned warning in a trap channel and removes ordinary accounts that post there anyway.">
        <Toggle
          label="Enable channel trap"
          checked={settings.isHoneypotEnabled}
          onChange={(v) => {
            // Turning it on needs a channel from the loaded list; turning it off always works
            if (v && !canEnable) {
              setShowChannelHint(true);
              announce(PICK_CHANNEL, "assertive");
              return;
            }
            setShowChannelHint(false);
            update("isHoneypotEnabled", v);
          }}
        />
        {showChannelHint && !canEnable && <p className="text-xs text-dc-danger-text -mt-3">{PICK_CHANNEL}</p>}
        <ChannelSelect
          label="Honeypot channel"
          description="Pick a channel everyone can see and post in but nobody has a reason to use."
          value={settings.honeypotChannelId}
          onChange={(v) => { setShowChannelHint(false); update("honeypotChannelId", v); }}
          channels={channels}
          textOnly
        />
        <Field
          label="Action"
          hint={<>
            Their messages from the last hour are cleaned up across the whole server either way. Verified members only have the
            message deleted. Staff (Administrator, Manage Server, Kick Members or Ban Members) are ignored.
          </>}
        >
          {(control) => (
            <select
              {...control}
              className={SELECT_CLASS}
              value={settings.honeypotAction}
              onChange={(e) => update("honeypotAction", e.target.value === "ban" ? "ban" : "kick")}
            >
              <option value="ban">Ban: removed for good</option>
              <option value="kick">Kick: removed, can rejoin</option>
            </select>
          )}
        </Field>
      </Section>
      <Section
        title="Repeated messages"
        description={<>Kicks an account that posts the same message in several different channels within a minute, or edits its messages to match, and cleans up its messages from the last hour. Short messages like &quot;gm&quot; never count, unless they contain a Discord invite. Verified members and staff are never affected.</>}
      >
        <Toggle label="Enable repeated-message check" checked={settings.isRepeatSpamEnabled} onChange={(v) => update("isRepeatSpamEnabled", v)} />
        <Divider />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <NumberField
            label="Kick after this many channels"
            hint={`${REPEAT_SPAM_MIN_CHANNELS} to ${REPEAT_SPAM_MAX_CHANNELS}.`}
            value={settings.repeatSpamChannelCount}
            onChange={(v) => update("repeatSpamChannelCount", v)}
            min={REPEAT_SPAM_MIN_CHANNELS}
            max={REPEAT_SPAM_MAX_CHANNELS}
          />
          <Field label="Matching">
            {(control) => (
              <select
                {...control}
                className={SELECT_CLASS}
                value={settings.repeatSpamMatchMode}
                onChange={(e) => update("repeatSpamMatchMode", e.target.value === "exact" ? "exact" : e.target.value === "similar" ? "similar" : "ignore_case")}
              >
                <option value="exact">Word for word, case-sensitive</option>
                <option value="ignore_case">Word for word, ignoring case</option>
                <option value="similar">Too similar</option>
              </select>
            )}
          </Field>
        </div>
      </Section>
    </>
  );
}
