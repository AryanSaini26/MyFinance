"use client";
import { useState, useEffect, type ReactNode } from "react";
import Link from "next/link";
import { Sun, Moon } from "lucide-react";
export function Brand() {
  return (
    <Link href="/" aria-label="MyFinance home" className="mf-wordmark">
      <svg aria-hidden width="31" height="31" viewBox="0 0 36 36">
        <path d="M2 28V11l10-6v17z" fill="#2449cd" />
        <path d="M13.5 31V14l10-6v17z" fill="#4466df" />
        <path d="M25 23V6l9-5v17z" fill="#668afb" />
      </svg>
      MyFinance
    </Link>
  );
}
export function Appearance({
  children,
  className,
}: {
  children: ReactNode;
  className: string;
}) {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    function restore() {
      let stored = null;
      try {
        stored = localStorage.getItem("myfinance.appearance");
      } catch {}
      setDark(stored ? stored === "dark" : system.matches);
    }
    restore();
    system.addEventListener("change", restore);
    window.addEventListener("storage", restore);
    return () => {
      system.removeEventListener("change", restore);
      window.removeEventListener("storage", restore);
    };
  }, []);
  return (
    <div
      className={"mf-private " + className}
      data-mode={dark ? "dark" : "light"}
    >
      <button
        type="button"
        aria-label={dark ? "Use light mode" : "Use dark mode"}
        className="mf-mode"
        onClick={() => {
          try {
            localStorage.setItem(
              "myfinance.appearance",
              dark ? "light" : "dark",
            );
          } catch {}
          setDark(!dark);
        }}
      >
        {dark ? <Sun size={18} /> : <Moon size={18} />}
      </button>
      {children}
    </div>
  );
}
