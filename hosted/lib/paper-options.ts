import type { Contract } from "./quotes";
import { z } from "zod/v4";
export const papers = z
  .array(
    z.object({
      id: z.string(),
      symbol: z.string().regex(/^[A-Z]{1,5}$/),
      code: z.string().min(1).max(80),
      source: z.string(),
      at: z.iso.datetime(),
      expiry: z.iso.date(),
      side: z.enum(["call", "put"]),
      strike: z.number().positive(),
      long: z.boolean(),
      price: z.number().positive(),
      qty: z.number().int().positive().max(1000),
      fee: z.number().nonnegative(),
      term: z.number(),
      closed: z
        .object({
          price: z.number().positive(),
          at: z.iso.datetime(),
          net: z.number(),
        })
        .optional(),
    }),
  )
  .max(100);
export type Paper = z.infer<typeof papers>[number];
export function liquidation(x: Paper, chain: Contract[], source: string) {
  if (x.closed) return x.closed;
  if (source !== x.source) return null;
  const c = chain.find(
    (v) =>
      v.code === x.code &&
      v.strike === x.strike &&
      v.side === x.side &&
      v.expiry === x.expiry &&
      v.at >= x.at &&
      v.at.slice(0, 10) <= x.expiry,
  );
  const price = c && (x.long ? c.bid : c.ask);
  if (!c || !price) return null;
  const net =
    Math.round(
      ((x.long ? 1 : -1) * (price - x.price) * 100 * x.qty - x.fee * 2) * 100,
    ) / 100;
  return { net, price, at: c.at };
}
