import "./globals.css";
import type { Metadata } from "next";
export const metadata: Metadata = {
  icons: { icon: "/favicon.svg" },
  title: "MyFinance | Wealth studio",
  description:
    "Private financial planning, spending, goals and portfolio practice.",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head><link rel="preload" href="/web-geist.woff2" as="font" type="font/woff2" crossOrigin="anonymous" /></head>
      <body>{children}</body>
    </html>
  );
}
