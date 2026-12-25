import { connection } from "next/server";
import "./globals.css";
import "@/original/fonts";
export const metadata = {
  authors: [{ name: "Aryan Saini", url: "https://github.com/AryanSaini26" }],
  icons: { icon: "/favicon.svg" },
  title: "MyFinance v2 · Sandbox",
  description:
    "A personal finance learning application with simulated bank connections",
};
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Hydration scripts must use the nonce for this request.
  await connection();
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
