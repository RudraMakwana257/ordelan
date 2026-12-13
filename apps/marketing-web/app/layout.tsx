import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { pilotPublicContent } from "./pilot-public-content";

export const metadata: Metadata = {
  title: `${pilotPublicContent.brand} | Private pilot preparation`,
  description:
    "A truthful status page for the Ordelan private home-services pilot.",
  robots: {
    index: pilotPublicContent.indexingEnabled,
    follow: pilotPublicContent.indexingEnabled,
    nocache: true,
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
