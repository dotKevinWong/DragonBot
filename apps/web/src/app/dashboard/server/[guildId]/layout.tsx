import type { Metadata } from "next";

export const metadata: Metadata = { title: "Server settings | DragonBot" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
