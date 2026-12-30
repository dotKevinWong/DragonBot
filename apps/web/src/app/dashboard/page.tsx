import { redirect } from "next/navigation";

/** The dashboard has no page of its own: it starts at the profile, as signing in does. */
export default function DashboardPage() {
  redirect("/dashboard/profile");
}
