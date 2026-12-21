import type { Metadata, Viewport } from "next";
import "@fontsource-variable/hanken-grotesk";
import "./globals.css";
import { RegisterSW } from "./RegisterSW";

export const metadata: Metadata = {
  title: { default: "Tackboard", template: "%s · Tackboard" },
  description: "An online whiteboard for sticky notes, diagrams and live collaboration.",
  appleWebApp: { capable: true, title: "Tackboard", statusBarStyle: "default" },
  icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#ffe066" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <RegisterSW />
      </body>
    </html>
  );
}
