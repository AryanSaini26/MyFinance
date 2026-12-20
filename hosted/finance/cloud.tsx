"use client";
import { useState } from "react";
import { api } from "@/lib/client-api";
import { Grid } from "./instruments";
type Series = {
  source: string;
  code: string;
  observations: { date: string; value: number }[];
};
export async function rates() {
  const f = await api<{ data: Series[] }>("goals/rates");
  const fx = f.data.find((x) => x.code === "FXUSDCAD");
  if (!fx?.observations.length) throw Error("Unavailable");
  return fx;
}
export function FxReplay({ apply }: { apply: (s: string) => void }) {
  const [info, status] = useState("");
  const [busy, set] = useState(false);
  return (
    <div className="cloud">
      <button
        disabled={busy}
        onClick={async () => {
          set(true);
          try {
            const f = await rates(),
              o = f.observations.slice().reverse();
            if (o.length < 40) throw Error();
            apply(
              o
                .map((x) =>
                  [
                    x.date,
                    Math.round(x.value * 100000) / 100,
                    Math.round(x.value * 100000) / 100,
                  ].join(","),
                )
                .join("\n"),
            );
            status(
              f.source +
                " · " +
                o[0].date +
                " to " +
                o.at(-1)?.date +
                " · 1 unit = US$1,000. Daily CAD reference used as both open and close. Fills use the following published observation. No intraday prices.",
            );
          } catch {
            status("History unavailable. Existing prices unchanged.");
          } finally {
            set(false);
          }
        }}
      >
        {busy ? "Fetching rates…" : "Load USD/CAD history"}
      </button>
      <p>{info}</p>
    </div>
  );
}
export function Storage() {
  const [state, show] = useState<{
    records: { kind: string; version: number; created: string }[];
    versions: { count: number; updated: string };
  }>();
  const [msg, say] = useState("");
  async function load() {
    try {
      show(await api("storage"));
      say("Database reached · " + new Date().toLocaleString());
    } catch {
      say("Could not reach private storage. Check sign-in.");
    }
  }
  return (
    <>
      <h2>Data & privacy</h2>
      <div className="mx-panel">
        <h3>Private workspace</h3>
        <p>
          Plans are versioned on the server. Saving a plan includes your goals,
          calendar, and any linked monthly totals. The raw worksheet stays local
          until you select Save statement. Server simulations save the most
          recent run. Bank sync stores confirmed imports, edits and statement
          checks in your private ledger. Disconnect Alpaca in Markets to erase
          this tab’s refresh access.
        </p>
        <button className="mx-go" onClick={load}>
          Check storage
        </button>
        <p role="status">{msg}</p>
        {state && (
          <Grid
            head={["Record", "Version / count", "Last saved"]}
            rows={[
              ["Plans", state.versions.count, state.versions.updated ?? "—"],
              ...state.records.map((r) => [
                r.kind === "bank"
                  ? "Bank ledger"
                  : r.kind === "sheet"
                    ? "Statement"
                    : "Simulation",
                r.version,
                r.created,
              ]),
            ]}
          />
        )}
      </div>
      <div className="mx-panel">
        <h3>Data controls</h3>
        <p>
          Export individual plans in History and your worksheet in Spending.
          Export bank records in Bank sync. Disconnect a linked institution
          before clearing your data. Never enter bank logins, account numbers or
          other secrets.
        </p>
        <button
          onClick={async () => {
            if (
              confirm(
                "Permanently delete all plans, bank records, saved worksheets and simulation checkpoints in this hosted app?",
              )
            )
              try {
                await api("storage", "DELETE");
                window.location.reload();
              } catch {
                say(
                  "Deletion failed. Disconnect any linked bank before trying again.",
                );
              }
          }}
        >
          Delete all hosted data
        </button>
      </div>
    </>
  );
}
