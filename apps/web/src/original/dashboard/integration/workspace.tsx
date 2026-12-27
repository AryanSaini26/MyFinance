"use client";
import { useEffect, useRef } from "react";
import Link from "next/link";
import {
  ChakraProvider,
  extendTheme,
  Alert,
  AlertIcon,
} from "@chakra-ui/react";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutGrid,
  ArrowLeftRight,
  ChartPie,
  Target,
  UserRound,
  Search,
  LogOut,
  Landmark,
  ShieldCheck,
} from "lucide-react";
import { Brand, Appearance } from "../../frame";
import { WorkspaceProvider, useWorkspace } from "./context";
import Overview from "./overview";
import Transactions from "./transactions";
import Budgeting from "./budgeting";
import Profile from "./profile";
import Goals from "./goals";

const theme = extendTheme({
  fonts: {
    body: "Geist, system-ui, sans-serif",
    heading: "Geist, system-ui, sans-serif",
  },
  colors: {
    brandScheme: {
      100: "#edf1ff",
      200: "#adbdff",
      500: "#2449cd",
      600: "#1939ad",
      700: "#1537ab",
    },
  },
});
const sections = [
  {
    href: "/dashboard",
    name: "Dashboard",
    icon: LayoutGrid,
    component: Overview,
  },
  {
    href: "/dashboard/transactions",
    name: "Transactions",
    icon: ArrowLeftRight,
    component: Transactions,
  },
  {
    href: "/dashboard/budget",
    name: "Budget",
    icon: ChartPie,
    component: Budgeting,
  },
  { href: "/dashboard/goals", name: "Goals", icon: Target, component: Goals },
  {
    href: "/dashboard/profile",
    name: "Profile",
    icon: UserRound,
    component: Profile,
  },
];
function Pages() {
  const w = useWorkspace(),
    path = usePathname(),
    router = useRouter();
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const outside = (e: Event) => {
      if (menu.current && !menu.current.contains(e.target as Node))
        menu.current.open = false;
    };
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape" && menu.current?.open) {
        menu.current.open = false;
        menu.current.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", close);
    };
  }, []);
  const selected = sections.find((s) => path === s.href) ?? sections[0];
  const Page = selected.component;
  const name = w.user?.name || w.user?.email || "";
  return (
    <Appearance className="mf-shell">
      <a className="sandbox-skip" href="#dashboard-content">
        Skip to dashboard
      </a>
      <aside className="mf-rail">
        <Brand />
        <nav aria-label="Workspace">
          {sections.map(({ href, name, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              aria-current={selected.href === href ? "page" : undefined}
            >
              <Icon size={19} aria-hidden />
              <span>{name}</span>
            </Link>
          ))}
        </nav>
        <div className="mf-rail-note">
          <ShieldCheck size={19} aria-hidden />
          <strong>Sandbox</strong>
          <span>
            {w.mode === "mock" ? "Simulated accounts" : "Plaid Sandbox"}
          </span>
        </div>
      </aside>
      <div className="mf-page">
        <header className="mf-bar">
          <Brand />
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              router.push("/dashboard/transactions");
            }}
          >
            <button type="submit" aria-label="Search transactions">
              <Search size={18} />
            </button>
            <input
              aria-label="Search transactions"
              maxLength={100}
              autoComplete="off"
              value={w.search}
              placeholder="Search transactions"
              onChange={(e) => w.setSearch(e.target.value)}
            />
          </form>
          <details ref={menu} className="mf-account">
            <summary aria-label="User menu" role="button">
              {name ? name[0].toUpperCase() : <UserRound size={17} />}
            </summary>
            <div>
              <strong>{name}</strong>
              <Link
                href="/dashboard/profile"
                onClick={() => {
                  if (menu.current) menu.current.open = false;
                }}
              >
                <Landmark size={16} />
                Manage accounts
              </Link>
              <a
                href="/signin"
                onClick={(e) => {
                  e.preventDefault();
                  void w.logout();
                }}
              >
                <LogOut size={16} />
                Log Out
              </a>
            </div>
          </details>
        </header>
        <main
          id="dashboard-content"
          className="sandbox-content"
          tabIndex={-1}
          aria-label={selected.name}
        >
          <div className="mf-page-title">
            <h1>{selected.name}</h1>
            <div className="mf-period">
              <input
                aria-label="Reporting month"
                type="month"
                min="0001-01"
                max="9999-12"
                value={w.month}
                onChange={(e) => {
                  if (e.currentTarget.validity.valid && e.currentTarget.value)
                    w.setMonth(e.currentTarget.value);
                }}
              />
              <select
                aria-label="Reporting currency"
                value={w.currency}
                onChange={(e) => w.setCurrency(e.target.value)}
              >
                <option>CAD</option>
                <option>USD</option>
              </select>
            </div>
          </div>
          {w.error && (
            <Alert status="error" mb="20px" borderRadius="10px" role="alert">
              <AlertIcon />
              {w.error}
            </Alert>
          )}
          {w.notice && (
            <Alert status="success" mb="20px" borderRadius="10px" role="status">
              <AlertIcon />
              {w.notice}
            </Alert>
          )}
          {w.ready && w.user ? (
            <Page />
          ) : (
            !w.error && <p role="status">Loading accounts…</p>
          )}
        </main>
      </div>
    </Appearance>
  );
}
export default function Dashboard() {
  return (
    <ChakraProvider theme={theme} resetCSS={false}>
      <WorkspaceProvider>
        <Pages />
      </WorkspaceProvider>
    </ChakraProvider>
  );
}
