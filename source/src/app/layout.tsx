import type { Metadata, Viewport } from "next";
import "./globals.css";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export const metadata: Metadata = {
  title: "LeadHunter | Find your next great customer",
  description:
    "Discover promising prospects and draft thoughtful, personalized outreach.",
  applicationName: "LeadHunter",
  manifest: `${basePath}/manifest.webmanifest`,
  icons: {
    icon: `${basePath}/icons/icon-192.png`,
    apple: `${basePath}/icons/icon-192.png`,
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "LeadHunter",
  },
};

export const viewport: Viewport = {
  themeColor: "#317653",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
