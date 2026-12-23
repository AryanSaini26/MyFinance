import { z } from "zod";
import { ledger } from "../../public/terminal/holdings.mjs";
const natural = z.number().int().positive().safe();
const event = z.strictObject({
  q: z.strictObject({
    s: z.enum(["BTC/USD", "ETH/USD", "SOL/USD", "XAU", "XAG"]),
    bid: natural,
    ask: natural,
    time: natural,
  }),
  buy: z.boolean(),
  amount: z.number().int().nonnegative().safe(),
  at: natural,
  depth: z
    .array(z.tuple([natural, natural]))
    .min(1)
    .max(10)
    .optional(),
});
const fill = z.strictObject({
  id: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[\w.-]+$/),
  symbol: z.string().regex(/^[A-Z][A-Z.]{0,8}$/),
  qty: natural.max(100000),
  price: natural,
  fee: z.number().int().nonnegative(),
  slippage: z.number().int().nonnegative(),
  side: z.enum(["buy", "sell"]),
  time: natural.max(8640000000000000),
});
export const books = ["fractional", "demo0", "demo1", "iex0", "iex1"];
export function preparePractice(
  kind: string,
  input: unknown,
  version: number,
  stored: unknown[],
) {
  const r = z
    .strictObject({
      version: z.number().int().nonnegative(),
      rows: z.array(kind === "fractional" ? event : fill).max(3000),
      clear: z.boolean().optional(),
    })
    .safeParse(input);
  if (!r.success) return "invalid";
  const b = r.data;
  if (b.clear && b.rows.length) return "invalid";
  if (kind === "fractional") {
    try {
      ledger(b.rows);
    } catch {
      return "invalid";
    }
    if (b.rows.some((row) => "at" in row && row.at > Date.now() + 60000))
      return "invalid";
  }
  const keys = b.rows.map((row) =>
    "id" in row ? row.id : JSON.stringify(row),
  );
  if (new Set(keys).size !== keys.length) return "invalid";
  if (JSON.stringify(stored) === JSON.stringify(b.rows)) return "same";
  if (
    b.version !== version ||
    (!b.clear &&
      (b.rows.length < stored.length ||
        stored.some((x, i) => JSON.stringify(x) !== JSON.stringify(b.rows[i]))))
  )
    return "conflict";
  return b.rows;
}
