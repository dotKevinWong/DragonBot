import type { Metadata } from "next";

export const metadata: Metadata = { title: "Your profile | DragonBot" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
