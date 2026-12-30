import type { Metadata } from "next";

export const metadata: Metadata = { title: "YouTube notifications | DragonBot" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
