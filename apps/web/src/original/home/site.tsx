"use client";
import { useEffect } from "react";
import AOS from "aos";
import Header from "./ui/header";
import Footer from "./ui/footer";
import Illustration from "./page-illustration";
import Hero from "./hero";
import Zigzag from "./zigzag";
export function HomeFrame({
  children,
  footer = false,
}: {
  children: React.ReactNode;
  footer?: boolean;
}) {
  useEffect(() => {
    AOS.init({
      once: true,
      disable: () =>
        window.matchMedia(
          "(prefers-reduced-motion: reduce), (max-width: 640px)",
        ).matches,
      duration: 600,
      easing: "ease-out-sine",
    });
  }, []);
  return (
    <div className="font-inter antialiased bg-gray-900 text-gray-200 tracking-tight flex flex-col min-h-screen overflow-hidden">
      <a className="sandbox-skip" href="#content">
        Skip to content
      </a>
      <Header />
      <main id="content" tabIndex={-1} className="grow">
        <Illustration />
        {children}
      </main>
      {footer && <Footer />}
    </div>
  );
}
export default function OriginalHome() {
  return (
    <HomeFrame footer>
      <Hero />
      <Zigzag />
    </HomeFrame>
  );
}
