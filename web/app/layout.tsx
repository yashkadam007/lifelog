import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import "./style.css";
import { Shell } from "@/components/Shell";
import { themeScript } from "@/lib/theme";

export const metadata: Metadata = { title: "Life Log", description: "Your private log", manifest: "/manifest.webmanifest", icons: { icon: "/icon.svg", apple: "/icon-180.png" }, appleWebApp: { capable: true, title: "Life Log" } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f5f5f2" }, { media: "(prefers-color-scheme: dark)", color: "#121317" }] };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head><body><Shell>{children}</Shell></body></html>;
}
