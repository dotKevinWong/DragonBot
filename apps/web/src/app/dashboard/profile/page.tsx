"use client";

import { useEffect, useState, useMemo, useRef } from "react";
import { DAYS_IN_MONTH, MONTH_NAMES } from "@dragonbot/db/contracts";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { SaveBar } from "@/components/ui/save-bar";
import { PageSpinner, LoadError } from "@/components/ui/status";
import { Toggle } from "@/components/ui/toggle";
import { TEXTAREA_CLASS, TEXT_INPUT_CLASS, SELECT_CLASS } from "@/lib/form-classes";
import { refusalText, sendJson } from "@/lib/client-fetch";
import { PROFILE_DESCRIPTION_MAX, tooLongText } from "@/lib/text-limits";
import { loadProfile } from "@/lib/page-loads";
import { BIRTHDAY_FIELDS, buildProfilePatch, type Profile } from "@/lib/profile-patch";
import { withNewerEdits } from "@/lib/saved-row";
import { useFocusFallback } from "@/lib/use-focus-fallback";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";

const YEAR_OPTIONS = ["Freshman", "Sophomore", "Pre-Junior", "Junior", "Senior", "Alumni"];

const PLAN_OPTIONS = ["5 Year/3 Co-Op", "4 Year/1 Co-Op", "4 Year/No Co-Op"];

const COLLEGE_OPTIONS = [
  "College of Arts and Sciences",
  "School of Biomedical Engineering, Science and Health Systems",
  "Bennett S. LeBow College of Business",
  "College of Computing & Informatics",
  "School of Economics",
  "School of Education",
  "College of Engineering",
  "Charles D. Close School of Entrepreneurship",
  "Pennoni Honors College",
  "Thomas R. Kline School of Law",
  "Antoinette Westphal College of Media Arts & Design",
  "College of Medicine",
  "College of Nursing and Health Professions",
  "Pennsylvania College of Optometry",
  "Goodwin College of Professional Studies",
  "Dornsife School of Public Health",
];

function Input({
  label,
  value,
  onChange,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** What the browser may fill in, for a field about the user that it knows. */
  autoComplete?: string;
}) {
  return (
    <Field label={label}>
      {(control) => (
        <input
          {...control}
          className={TEXT_INPUT_CLASS}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
        />
      )}
    </Field>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
  placeholder?: string;
}) {
  return (
    <Field label={label}>
      {(control) => (
        <select
          {...control}
          className={SELECT_CLASS}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">{placeholder ?? "Select..."}</option>
          {options.map((opt) => (
            <option key={opt} value={opt}>{opt}</option>
          ))}
        </select>
      )}
    </Field>
  );
}

export default function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [savedProfile, setSavedProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const isDirty = useMemo(() => {
    if (!profile || !savedProfile) return false;
    return JSON.stringify(profile) !== JSON.stringify(savedProfile);
  }, [profile, savedProfile]);
  useUnsavedChanges(isDirty);

  // Save and Reset take their own bar away; the focus goes to the heading
  const headingRef = useRef<HTMLHeadingElement>(null);
  const birthMonthRef = useRef<HTMLSelectElement>(null);
  useFocusFallback(() => headingRef.current);

  const [attempt, setAttempt] = useState(0); // Try again loads once more
  useEffect(() => {
    loadProfile({ setProfile, setSavedProfile, setLoading });
  }, [attempt]);

  // Only an edited description is saved, so a stored one over the limit doesn't stop other changes
  const descriptionTooLong = profile?.description === savedProfile?.description
    ? null
    : tooLongText(profile?.description, PROFILE_DESCRIPTION_MAX, "a description can have 1,024");

  async function handleSave() {
    if (!profile || !savedProfile) return;
    if (descriptionTooLong) {
      setMessage({ type: "error", text: "The description is too long." });
      return;
    }
    setSaving(true);
    setMessage(null);

    try {
      const res = await sendJson("/api/profile", "PATCH", buildProfilePatch(profile, savedProfile));
      if (res.ok) {
        const data: Profile = await res.json();
        setSavedProfile(data);
        setProfile((current) => current && withNewerEdits(current, profile, data, [BIRTHDAY_FIELDS]));
        setMessage({ type: "success", text: "Profile saved!" });
      } else {
        setMessage({ type: "error", text: await refusalText(res, "Failed to save.") });
      }
    } catch {
      setMessage({ type: "error", text: "Failed to save." });
    }
    setSaving(false);
  }

  if (loading) return <PageSpinner />;
  if (!profile) return <LoadError text="Failed to load profile." onRetry={() => { setLoading(true); setAttempt((n) => n + 1); }} />;

  function update(key: keyof Profile, value: string | null) {
    if (!profile) return;
    setProfile({ ...profile, [key]: value });
  }

  return (
    <div className="max-w-2xl pb-28">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold">Your Profile</h1>
          <div className="flex items-center gap-2 mt-1">
            <span
              className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full ${
                profile.isVerified
                  ? "bg-dc-success/20 text-dc-success-text"
                  : "bg-dc-danger/20 text-dc-danger-text"
              }`}
            >
              {profile.isVerified ? "✓ Verified" : "✗ Unverified"}
            </span>
            {profile.isVerified && profile.verifiedAt && (
              <span className="text-xs text-dc-text-muted">
                on {new Date(profile.verifiedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}
              </span>
            )}
          </div>
        </div>
        <Button onClick={handleSave} inactive={saving || !isDirty}>{saving ? "Saving..." : "Save Changes"}</Button>
      </div>

      {/* Visibility */}
      <div className="bg-dc-bg-secondary border border-dc-border rounded-lg p-5 mb-4">
        <h2 className="text-sm font-semibold text-dc-text-primary mb-4">Who Can See It</h2>
        <Toggle
          label="Hide my profile"
          checked={profile.isProfileDisabled}
          onChange={(isProfileDisabled) => setProfile({ ...profile, isProfileDisabled })}
          description={
            <>
              Members of the servers you share with DragonBot can look up this page with /whois, except the birthday. While it is hidden,
              /whois shows none of it to anyone, nor whether you are verified. It doesn&apos;t hide your birthday, which bot
              commands and announcements still show, or your place on XP leaderboards. You can still see and edit everything here.
            </>
          }
        />
      </div>

      {/* Basic Info */}
      <div className="bg-dc-bg-secondary border border-dc-border rounded-lg p-5 mb-4">
        <h2 className="text-sm font-semibold text-dc-text-primary mb-4">Basic Information</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input label="Name" value={profile.name ?? ""} onChange={(v) => update("name", v || null)} autoComplete="name" />
          <Input label="Pronouns" value={profile.pronouns ?? ""} onChange={(v) => update("pronouns", v || null)} />
          <Input label="Major" value={profile.major ?? ""} onChange={(v) => update("major", v || null)} />
          <Select label="College" value={profile.college ?? ""} onChange={(v) => update("college", v || null)} options={COLLEGE_OPTIONS} placeholder="Select college..." />
          <Select label="Year" value={profile.year ?? ""} onChange={(v) => update("year", v || null)} options={YEAR_OPTIONS} placeholder="Select year..." />
          <Select label="Plan" value={profile.plan ?? ""} onChange={(v) => update("plan", v || null)} options={PLAN_OPTIONS} placeholder="Select plan..." />
        </div>
      </div>

      {/* Description */}
      <div className="bg-dc-bg-secondary border border-dc-border rounded-lg p-5 mb-4">
        <h2 className="text-sm font-semibold text-dc-text-primary mb-4">About You</h2>
        <Field label="Description" error={descriptionTooLong}>
          {(control) => (
            <textarea
              {...control}
              className={TEXTAREA_CLASS}
              value={profile.description ?? ""}
              onChange={(e) => update("description", e.target.value || null)}
              placeholder="Tell us about yourself..."
            />
          )}
        </Field>
      </div>

      {/* Co-ops */}
      <div className="bg-dc-bg-secondary border border-dc-border rounded-lg p-5 mb-4">
        <h2 className="text-sm font-semibold text-dc-text-primary mb-4">Co-op Experience</h2>
        <div className="space-y-3">
          <Input label="Co-op 1" value={profile.coop1 ?? ""} onChange={(v) => update("coop1", v || null)} />
          <Input label="Co-op 2" value={profile.coop2 ?? ""} onChange={(v) => update("coop2", v || null)} />
          <Input label="Co-op 3" value={profile.coop3 ?? ""} onChange={(v) => update("coop3", v || null)} />
        </div>
      </div>

      {/* Birthday */}
      <div className="bg-dc-bg-secondary border border-dc-border rounded-lg p-5 mb-4">
        <h2 className="text-sm font-semibold text-dc-text-primary mb-4">Birthday</h2>
        <p className="text-xs text-dc-text-muted mb-3">Your birthday is shared across all servers that have birthday announcements enabled. Year is optional.</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Field label="Month">
            {(control) => (
              <select
                {...control}
                ref={birthMonthRef}
                autoComplete="bday-month"
                className={SELECT_CLASS}
                value={profile.birthMonth ?? ""}
                onChange={(e) => {
                  const month = e.target.value ? Number(e.target.value) : null;
                  setProfile({ ...profile, birthMonth: month, ...(month === null ? { birthDay: null, birthYear: null } : {}) });
                }}
              >
                <option value="">Not set</option>
                {MONTH_NAMES.map((name, i) => (
                  <option key={name} value={i + 1}>{name}</option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Day">
            {(control) => (
              <select
                {...control}
                autoComplete="bday-day"
                className={SELECT_CLASS}
                value={profile.birthDay ?? ""}
                onChange={(e) => setProfile({ ...profile, birthDay: e.target.value ? Number(e.target.value) : null })}
                disabled={!profile.birthMonth}
              >
                <option value="">Select day</option>
                {profile.birthMonth && Array.from({ length: DAYS_IN_MONTH[profile.birthMonth - 1]! }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            )}
          </Field>
          <Field label={<>Year <span className="text-dc-text-muted font-normal">(optional)</span></>}>
            {(control) => (
              <input
                {...control}
                type="number"
                autoComplete="bday-year"
                className={TEXT_INPUT_CLASS}
                value={profile.birthYear ?? ""}
                onChange={(e) => setProfile({ ...profile, birthYear: e.target.value ? Number(e.target.value) : null })}
                placeholder="e.g. 1999"
                min={1900}
                max={new Date().getFullYear()}
                disabled={!profile.birthMonth}
              />
            )}
          </Field>
        </div>
        {profile.birthMonth && profile.birthDay && (
          <button
            type="button"
            onClick={() => {
              setProfile({ ...profile, birthMonth: null, birthDay: null, birthYear: null });
              birthMonthRef.current?.focus(); // this button goes away
            }}
            className="mt-3 min-h-6 text-xs text-dc-danger-text hover:underline cursor-pointer"
          >
            Remove birthday
          </button>
        )}
      </div>

      <SaveBar
        dirty={isDirty}
        saving={saving}
        message={message}
        onSave={handleSave}
        onReset={() => { setProfile(savedProfile); setMessage(null); }}
        onMessageEnd={() => setMessage(null)}
      />
    </div>
  );
}
