import type { Metadata } from "next";
import { Announcer } from "@/components/ui/announcer";
import "./globals.css";

export const metadata: Metadata = {
  title: "DragonBot Dashboard",
  description: "The Discord Bot for Drexel University",
  icons: {
    icon: "/dragonbot.png",
    apple: "/dragonbot.png",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-dc-bg-tertiary text-dc-text-primary m-0">
        {children}
        <Announcer />
      </body>
    </html>
  );
}
