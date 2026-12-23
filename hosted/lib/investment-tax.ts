// 2026 Ontario planning examples. One non-registered capital property per pool.
// Keep integer cents, 6 decimal places for units and CAD conversion rates.
const scale = 1000000n;
const div = (a: bigint, b: bigint) => (a + b / 2n) / b;
const pos = (n: bigint) => (n > 0n ? n : 0n);
function number(s: string, places = 2) {
  if (!new RegExp("^\\d{1,10}(?:\\.\\d{1," + places + "})?$").test(s))
    throw Error(
      "Use nonnegative values with up to " + places + " decimal places.",
    );
  const [a, b = ""] = s.split(".");
  return BigInt(a + b.padEnd(places, "0"));
}
export type Action = "Buy" | "Sell" | "Return of capital" | "Split";
export type Entry = {
  action: Action;
  units: string;
  gross: string;
  fee: string;
  fx: string;
};
export function pool(entries: Entry[]) {
  let units = 0n,
    basis = 0n,
    gains = 0n,
    losses = 0n;
  const details = entries.map((e) => {
    const qty = number(e.units, 6);
    let gain = 0n,
      allocated = 0n;
    if (e.action === "Split") {
      if (!units || !qty) throw Error("Enter the total units after the split.");
      units = qty;
    } else if (e.action === "Return of capital") {
      if (!units) throw Error("Enter a purchase before a return of capital.");
      const value = number(e.gross);
      gain = pos(value - basis);
      basis = pos(basis - value);
    } else {
      const fx = number(e.fx, 6);
      if (!fx || !qty || fx > 100n * scale)
        throw Error("Check units and the CAD exchange rate.");
      const amount = div(number(e.gross) * fx, scale),
        fees = div(number(e.fee) * fx, scale);
      if (e.action === "Buy") {
        units += qty;
        basis += amount + fees;
      } else {
        if (qty > units)
          throw Error("A sale exceeds the units held at that point.");
        allocated = div(basis * qty, units);
        units -= qty;
        basis -= allocated;
        gain = amount - fees - allocated;
      }
    }
    gains += pos(gain);
    losses += pos(-gain);
    return { units, basis, gain, allocated };
  });
  return {
    basis,
    units,
    gains,
    losses,
    details,
    included: losses ? null : div(gains, 2n),
  };
}
export function dividends(
  eligible: string,
  other: string,
  foreign: string,
  withheld: string,
  rate: string,
) {
  const a = div(number(eligible) * 138n, 100n),
    b = div(number(other) * 115n, 100n);
  const fx = number(rate, 6);
  if (!fx || fx > 100n * scale)
    throw Error("Check the foreign payment exchange rate.");
  const gross = div(number(foreign) * fx, scale),
    tax = div(number(withheld) * fx, scale);
  if (number(withheld) > number(foreign))
    throw Error("Withholding exceeds gross income.");
  return {
    taxable: a + b,
    federal: div(a * 150198n, scale) + div(b * 90301n, scale),
    ontario: div(a * 100000n, scale) + div(b * 29863n, scale),
    gross,
    tax,
    net: gross - tax,
  };
}
