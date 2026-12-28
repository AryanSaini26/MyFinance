import { cents, decimal } from "./goal-plan";
import { money } from "./validation";

export type Invoice = {
  occurrence: string;
  revision: number;
  day: string;
  unpaid: string;
  changed: boolean;
};
export type Projection = {
  start: string;
  days: 30 | 90 | 365;
  posted: { day: string; net: string; count: number }[];
};
export type Proposal = Pick<Invoice, "occurrence" | "day" | "unpaid">;

// The opening balance precedes the first posting of the first day. Linking
// changes only the unpaid reserve. An allocation is never a second debit.
export function projectBills(
  snapshot: Projection,
  invoices: Invoice[],
  opening: string,
  proposal?: Proposal,
) {
  if (!money.safeParse(opening).success || invoices.some((b) => b.changed))
    return null;
  const { start, days, posted } = snapshot;
  const actual = new Map(posted.map((p) => [p.day, BigInt(p.net)]));
  const holds = new Map<string, bigint>();
  for (const bill of [
    ...invoices.filter((b) => b.occurrence !== proposal?.occurrence),
    ...(proposal ? [proposal] : []),
  ]) {
    const day = bill.day < start ? start : bill.day;
    holds.set(day, (holds.get(day) ?? 0n) + BigInt(bill.unpaid));
  }
  let cash = cents(opening),
    reserved = 0n,
    low: bigint | undefined,
    lowDay = start,
    shortfall = "";
  const activity = [];
  const epoch = Date.parse(start + "T00:00:00Z");
  for (let i = 0; i < days; i++) {
    const day = new Date(epoch + i * 86400000).toISOString().slice(0, 10);
    const net = actual.get(day) ?? 0n,
      due = holds.get(day) ?? 0n;
    cash += net;
    reserved += due;
    const available = cash - reserved;
    if (low === undefined || available < low) {
      low = available;
      lowDay = day;
    }
    if (available < 0n && !shortfall) shortfall = day;
    if (actual.has(day) || due > 0n || i === days - 1)
      activity.push({
        day,
        net: decimal(net),
        due: decimal(due),
        available: decimal(available),
      });
  }
  return {
    low: decimal(low ?? cash),
    lowDay,
    shortfall,
    close: decimal(cash - reserved),
    cash: decimal(cash),
    reserved: decimal(reserved),
    activity,
  };
}
