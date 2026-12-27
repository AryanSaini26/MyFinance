"use client";
import { useRef } from "react";
import { ArrowUpRight, ChevronRight, LayoutGrid, X } from "lucide-react";
import { SymbolIcon } from "./cockpit";

export const tabs = [
  "Plan",
  "Break-even",
  "Cash calendar",
  "Job offers",
  "Stress test",
  "Portfolio",
  "Strategy lab",
  "Options",
  "Rate watch",
  "History",
  "Paper desk",
  "Overview",
  "Balance sheet",
  "Data & privacy",
  "Spending",
  "Markets",
  "Bank sync",
  "Monthly review",
  "Goals",
];
const groups = [
  { name: "Everyday money", items: [11, 14, 2, 17, 12, 16] },
  { name: "Planning", items: [0, 18, 1, 3, 4] },
  { name: "Investing", items: [15, 5, 10, 6, 7] },
  { name: "Records", items: [9, 8, 13] },
];
const everyday = [11, 14, 0, 15];
const sections = [
  {name:"Planning", items:[11, 14, 0, 18, 16]},
  {name:"Investing", items:[15, 5, 6]},
  {name:"Workspace", items:[17, 9, 13]},
];
type Props = { tab: number; go: (n: number) => void; offline: boolean };
const highlight = (tab: number) =>
  [0, 18, 1, 3, 4].includes(tab)
    ? 0
    : [2, 17].includes(tab)
      ? 14
      : [15, 10, 6, 7, 5].includes(tab)
        ? 15
        : tab;
export function Navigation({
  tab,
  go,
  offline,
  caption,
}: Props & { caption: string }) {
  const modal = useRef<HTMLDialogElement>(null);
  const available = (id: number) => id !== 13 || !offline;
  const rail = sections.flatMap(group => group.items).filter(available);
  const choose = (id: number) => {
    modal.current?.close();
    go(id);
  };
  function destination(id: number, mobile: boolean) {
    const ids = mobile ? everyday : rail;
    const active = ids.includes(tab) ? tab : highlight(tab);
    return (
      <button type="button" key={id} aria-pressed={id === active}
        aria-current={tab === id ? "page" : undefined} onClick={() => choose(id)}>
        <SymbolIcon i={id} />
        {id === 14 ? "Activity" : tabs[id]}
      </button>
    );
  }
  function more(mobile: boolean) {
    const ids = mobile ? everyday : rail;
    return (
      <button type="button" aria-haspopup="dialog"
        aria-label={mobile ? "More" : "All tools"}
        aria-pressed={!ids.includes(tab) && !ids.includes(highlight(tab))}
        onClick={() => modal.current?.showModal()}>
        <LayoutGrid size={18} strokeWidth={1.7} />
        More
      </button>
    );
  }
  return (
    <>
      <nav className="rail" aria-label="Main navigation">
        {sections.map(group =>
          <div key={group.name}>
            <small>{group.name}</small>
            {group.items.filter(available).map(id => destination(id, false))}
          </div>
        )}
        {more(false)}
        <div className="sidebar-bottom">
          <a href="/payday/index.html">
            Paycheque planner <ArrowUpRight aria-hidden="true" size={15} />
          </a>
          <a href="/demo">
            Fictional demo <ArrowUpRight size={15} />
          </a>
          <small>{caption}</small>
        </div>
      </nav>
      <div
        role="navigation"
        aria-label="Mobile navigation"
        className="phone-tabs"
      >
        {everyday.map(id => destination(id, true))}
        {more(true)}
      </div>
      <dialog
        ref={modal}
        aria-label="All tools"
        className="tools-sheet"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            const b = e.currentTarget.getBoundingClientRect();
            if (
              e.clientX < b.left ||
              e.clientY < b.top ||
              e.clientX > b.right ||
              e.clientY > b.bottom
            )
              modal.current?.close();
          }
        }}
      >
        <div className="tools-title">
          <h2>All tools</h2>
          <button
            aria-label="Close tools"
            onClick={() => modal.current?.close()}
          >
            <X size={19} />
          </button>
        </div>
        <a className="pay-link" href="/payday/index.html">
          First paycheque planner <ArrowUpRight size={16} aria-hidden="true" />
        </a>
        <div className="tool-sections">
          {groups.map(({ name, items }) => (
            <section key={name}>
              <h3>{name}</h3>
              {items
                .filter((i) => !offline || i !== 13)
                .map((i) => (
                  <button
                    key={i}
                    aria-current={tab === i ? "page" : undefined}
                    onClick={() => choose(i)}
                  >
                    <SymbolIcon i={i} />
                    {tabs[i]}
                    <ChevronRight size={14} />
                  </button>
                ))}
            </section>
          ))}
        </div>
      </dialog>
    </>
  );
}
export function SectionLinks({ tab, go, offline }: Props) {
  if (tab === 11) return null;
  const group = groups.find((g) => g.items.includes(tab));
  if (!group) return null;
  return (
    <div className="section-links" role="navigation" aria-label={group.name}>
      {group.items
        .filter((i) => i !== 11 && (i !== 13 || !offline))
        .map((i) => (
          <button
            key={i}
            aria-current={i === tab ? "page" : undefined}
            onClick={() => go(i)}
          >
            {tabs[i]}
          </button>
        ))}
    </div>
  );
}
