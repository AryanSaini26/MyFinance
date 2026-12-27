"use client";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  ChartCandlestick,
  Landmark,
  GitBranch,
} from "lucide-react";
import { Appearance, Brand } from "../frame";
export function HomeFrame({ children }: { children: React.ReactNode }) {
  return (
    <Appearance className="mf-front">
      <a className="sandbox-skip" href="#content">
        Skip to content
      </a>
      <header>
        <Brand />
        <nav aria-label="Account">
          <Link href="/signin">Sign in</Link>
          <Link className="mf-primary" href="/signup">
            Sign up
          </Link>
        </nav>
      </header>
      <main id="content" tabIndex={-1}>
        {children}
      </main>
      <footer>
        <span>MyFinance · Simulated accounts</span>
        <a href="https://github.com/AryanSaini26/MyFinance">
          <GitBranch size={16} />
          Source code
        </a>
      </footer>
    </Appearance>
  );
}
export default function OriginalHome() {
  return (
    <HomeFrame>
      <section className="mf-scenery mf-welcome">
        <img className="mf-art" src="/original/alpine.webp" alt="" />
        <p>Personal finance sandbox</p>
        <h1>MyFinance</h1>
        <p>
          Check a statement, plan around payday and explore a budget with
          simulated accounts.
        </p>
        <Link href="/signup">
          Create a test account
          <ArrowRight size={17} />
        </Link>
      </section>
      <section className="mf-launch">
        <h2>Explore without an account</h2>
        <div>
          <a href="/payday/index.html">
            <CalendarClock />
            <strong>First paycheque</strong>
            <span>
              See how a late deposit affects rent and eight weeks of spending.
            </span>
            <ArrowUpRight />
          </a>
          <a href="https://aryansaini.dev/household/">
            <Landmark />
            <strong>Household budget</strong>
            <span>
              Follow 90 days of deposits, bills and purchases from a fictional
              bank.
            </span>
            <ArrowUpRight />
          </a>
          <a href="/terminal/index.html">
            <ChartCandlestick />
            <strong>Paper trading</strong>
            <span>
              Explore market data and practice entering orders with simulated
              funds.
            </span>
            <ArrowUpRight />
          </a>
        </div>
      </section>
    </HomeFrame>
  );
}
