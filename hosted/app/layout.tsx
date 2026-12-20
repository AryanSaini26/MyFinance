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
      <body>{children}</body>
    </html>
  );
}
