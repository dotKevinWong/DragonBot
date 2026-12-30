import type { Metadata } from "next";

export const metadata: Metadata = { title: "Suggestions | DragonBot" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
