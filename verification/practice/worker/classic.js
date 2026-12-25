import { account, reduce } from "../public/terminal/engine.mjs";
import { synthetic, classicSymbols } from "../public/terminal/ticks.mjs";
// Only replayable typed actions. Never persist raw localStorage or credentials.
export function checkTape(events) {
  const must = (v) => {
    if (!v) throw Error("Invalid classic event");
  };
  must(Array.isArray(events) && events.length && events.length <= 2100);
  const a = account("validation");
  let frame = 0,
    actions = 0;
  return events.map((raw) => {
    const { type } = raw;
    if (type === "tick") {
      must(++frame <= 1800);
      classicSymbols.forEach((s, i) =>
        reduce(a, { type: "quote", q: synthetic(frame, i) }),
      );
      return raw.repeat === true ? { type, repeat: true } : { type };
    }
    must(frame && ++actions <= 300);
    const time = Date.UTC(2026, 0, 5, 14, 30) + frame * 1000;
    const number = (n) => {
      must(Number.isSafeInteger(n) && n >= 0 && n <= 1e14);
      return n;
    };
    const sym = (s) => {
      must(classicSymbols.includes(s));
      return s;
    };
    let e;
    if (type === "order") {
      const t = raw.ticket;
      must(
        ["market", "stop", "limit", "stop-limit"].includes(t.kind) &&
          ["buy", "sell"].includes(t.side) &&
          ["ioc", "day", "gtc"].includes(t.tif ?? "gtc"),
      );
      const ticket = {
        kind: t.kind,
        side: t.side,
        symbol: sym(t.symbol),
        qty: number(t.qty),
        tif: t.tif ?? "gtc",
      };
      for (const key of ["fee", "slip", "trigger", "limit", "expires"])
        ticket[key] = number(t[key] ?? 0);
      if (t.exits)
        ticket.exits = {
          stop: number(t.exits.stop),
          target: number(t.exits.target),
        };
      e = { type, time, ticket, ...(raw.policy === 2 && { policy: 2 }) };
    } else if (type === "replace")
      e = {
        type,
        time,
        id: number(raw.id),
        left: number(raw.left),
        qty: number(raw.qty),
        trigger: number(raw.trigger),
      };
    else if (type === "alert")
      e = { type, symbol: sym(raw.symbol), at: number(raw.at) };
    else if (["cancel", "dismiss"].includes(type))
      e = { type, id: number(raw.id) };
    else {
      must(type === "cancelAll");
      e = { type };
    }
    reduce(a, type === "order" && !e.policy ? { ...e, legacy: true } : e);
    return e;
  });
}
export async function classic({ r, owner, db, reply, readBody, path }) {
  const slot = Number(path.at(-1));
  const row = await db(
    "SELECT tape,version,updated FROM paper_books WHERE owner=? AND slot=?",
    owner,
    slot,
  ).first();
  const version = row?.version ?? "new";
  if (r.method === "GET")
    return reply(200, {
      version,
      updated: row?.updated,
      events: row ? JSON.parse(row.tape) : null,
    });
  if (r.headers.get("If-Match") !== '"' + version + '"') return reply(412);
  if (r.method === "DELETE") {
    const removed = await db(
      "DELETE FROM paper_books WHERE owner=? AND slot=? AND version=? RETURNING version",
      owner,
      slot,
      version,
    ).first();
    return removed ? reply(200, { version: "new" }) : reply(412);
  }
  if (r.method !== "PUT") return reply(405);
  let tape;
  try {
    tape = JSON.stringify(checkTape(await readBody(r, 145000)));
  } catch {
    return reply(422);
  }
  const v = crypto.randomUUID(),
    updated = Date.now();
  const ok = row
    ? await db(
        "UPDATE paper_books SET tape=?,version=?,updated=? WHERE owner=? AND slot=? AND version=? RETURNING version",
        tape,
        v,
        updated,
        owner,
        slot,
        version,
      ).first()
    : await db(
        "INSERT INTO paper_books (owner,slot,tape,version,updated) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING version",
        owner,
        slot,
        tape,
        v,
        updated,
      ).first();
  return ok ? reply(200, { version: v, updated }) : reply(412);
}
