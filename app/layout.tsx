import type { Metadata } from "next";
import { Anek_Latin } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const anek = Anek_Latin({ subsets: ["latin"], axes: ["wdth"], variable: "--font-anek" });

export const metadata: Metadata = {
  title: "Chiya Pasal league",
  description: "Monthly promotion and relegation for the Chiya Pasal FPL league.",
  robots: { index: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={anek.variable}>
      <body>{children}</body>
    </html>
  );
}
