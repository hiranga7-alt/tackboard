import type { Metadata, Viewport } from "next";
import "@fontsource-variable/hanken-grotesk";
import "@fontsource-variable/noto-sans-sinhala";
import "./globals.css";
import { RegisterSW } from "./RegisterSW";
import { I18nInit } from "@/i18n/I18nInit";
import { EARLY_SCRIPT } from "@/i18n/i18n";

export const metadata: Metadata = {
  title: { default: "Tackboard", template: "%s · Tackboard" },
  description: "An online whiteboard for sticky notes, diagrams and live collaboration.",
  appleWebApp: { capable: true, title: "Tackboard", statusBarStyle: "default" },
  icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#ffe066" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: EARLY_SCRIPT }} />
      </head>
      <body>
        {children}
        <RegisterSW />
        <I18nInit />
      </body>
    </html>
  );
}
