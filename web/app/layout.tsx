import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import "./style.css";
import { Shell } from "@/components/Shell";

export const metadata: Metadata = { title: "Life Log", description: "Your private log", manifest: "/manifest.webmanifest", icons: "/icon.svg", appleWebApp: { capable: true, title: "Life Log" } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#f5f5f2" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><Shell>{children}</Shell></body></html>;
}
