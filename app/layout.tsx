import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "My Abode The Sirius",
  description: "Smart apartment and community management",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
