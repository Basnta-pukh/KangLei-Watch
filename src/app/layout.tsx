import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "KangleiWatch | Clean Today. Monitor Tomorrow.",
  description: "Community-powered clean-up follow-up and environmental monitoring in Manipur.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
