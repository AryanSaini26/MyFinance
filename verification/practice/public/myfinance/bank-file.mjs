import { dayOK } from "./cashflow.mjs";
import { kinds } from "./ledger.mjs";

// Read a single record at a time. Reject ambiguous fields, including multiline
// descriptions. Never copy descriptions or bank identifiers to the preview.
export const cap = 512000;
export const rbc = "Account Type,Account Number,Transaction Date,Cheque Number,Description 1,Description 2,CAD$,USD$";
export const cash = "date,transaction,description,amount,balance,currency";
function fields(line, number) {
  const cells = [];
  const column = /(?:"((?:[^"]|"")*)"|([^",]*)),/y;
  const input = line + ",";
  while (column.lastIndex < input.length) {
    const match = column.exec(input);
    if (!match || cells.length >= 64) throw Error(`Check the CSV format on line ${number}.`);
    cells.push((match[1] ?? match[2]).trim());
  }
  return cells;
}
function cents(raw, line) {
  if (!/^-?(?:\d{1,9}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d{1,2})?$/.test(raw))
    throw Error(`Check the amount on line ${line}.`);
  const [d, c = ""] = raw.replaceAll(",", "").replace("-", "").split(".");
  const value = Number(d) * 100 + Number(c.padEnd(2, "0"));
  return value && raw.startsWith("-") ? -value : value;
}
// Keep recognized movements out of spending. Less specific wording, such
// as an e-transfer to a merchant, needs a decision from the account holder.
function classify(tags) {
  const values = tags.filter(Boolean).map(t => t.toLowerCase().replace(/[\s_-]+/g, " ").trim());
  if (values.some(t => /^(?:transfer|(?:internal|online banking) transfer(?: in| out)?|transfer (?:in|out|between|to|from)|credit card payment)$/.test(t)))
    return "transfer or card payment";
  if (values.some(t => /\b(?:transfer|etransfer|card payment|payment to card)\b/.test(t))) return "review";
  return null;
}

// Keep identity out of the parsed rows, UI and exports. A clone has no
// identity attached. Never infer identity from merchants or coincident totals.
const accounts = new WeakMap();
const local = new WeakMap();
// Private, short-lived matching keys. No row, ledger export or receipt has a
// reference or a merchant field.
export function evidenceFor(entry) { return local.get(entry); }

function clearIdentifier(id) {
  return id && !/[*•…]|x{2,}|^(?:n\/?a|unknown|redacted|-+)$/i.test(id);
}

// A format without an institution field can still supply account evidence.
// A blank or masked value in a declared field cannot identify a bank.
function usableInstitution(id) {
  return id === undefined || clearIdentifier(id);
}

// An input to the private dashboard's per-case fingerprint only. This is
// sensitive metadata and must never be displayed, logged or exported.
export async function accountEvidence(entries) {
  const account = accounts.get(entries);
  if (!account?.explicit || !clearIdentifier(account.id) || !usableInstitution(account.institution)) return null;
  const data = JSON.stringify(account.institution
    ? ["account.v2",account.institution,account.type || "",account.id]
    : ["account.v1",account.type || "",account.id]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

export function accountScope(statementEntries, ledgerEntries) {
  const a = accounts.get(statementEntries), b = accounts.get(ledgerEntries);
  if (!a || !b) return "unknown";
  if (clearIdentifier(a.institution) && clearIdentifier(b.institution) && a.institution !== b.institution)
    return "different";
  if (a.type && b.type && a.type !== b.type) return "different";
  if (!clearIdentifier(a.id) || !clearIdentifier(b.id)) return "unknown";
  if (a.id !== b.id) return "different";
  if (a.institution !== b.institution || !usableInstitution(a.institution)) return "unknown";
  // "Account" can contain a friendly name instead of an ID.
  return a.explicit && b.explicit ? "same" : "unknown";
}

// Keep one signed cash ledger for both statement checks and spending review.
// Never send this ledger to the backend or attach it to a budget receipt.
export function parseBank(text) {
  if (text.length > cap || new TextEncoder().encode(text).length > cap)
    throw Error("Choose a CSV of at most 500 KB.");
  const lines = text.replace(/^\uFEFF/, "").trimEnd().split(/\r?\n/);
  if (lines.length > 5001) throw Error("Use up to 5,000 statement rows.");
  const headers = fields(lines.shift(), 1).map(h => h.toLowerCase());
  // A quoted comma can merge two columns and shift the CAD and USD offsets.
  function matches(layout) {
    const names = layout.toLowerCase().split(",");
    return headers.length === names.length && headers.every((h, i) => h === names[i]);
  }
  const isRBC = matches(rbc);
  const isCash = matches(cash);
  function find(...options) {
    const hits = headers.flatMap((h, i) => options.includes(h) ? [i] : []);
    if (hits.length > 1) throw Error(`Use one ${options[0]} column.`);
    return hits[0];
  }
  const date = find("date", "transaction date", "posting date");
  const amount = find("amount", "cad$", "amount (cad)", "amount (usd)"), debit = find("debit"), credit = find("credit");
  const currency = find("currency"), category = find("category"), status = find("status");
  const transaction = find("transaction"), description = find("description", "description 1");
  if (!isRBC && (find("usd$") != null || headers.includes("description 2") && headers.includes("cad$")))
    throw Error("Use all eight RBC columns in their original order.");
  // Never silently select a familiar amount and discard a second denomination.
  // The exact eight-column RBC layout handles its two currency fields per row.
  const qualified = headers.filter(h => /^(?:amount|debit|credit)\s*(?:\([a-z]{3}\)|\[[a-z]{3}\]| [a-z]{3})$/.test(h));
  if (!isRBC && qualified.some(h => h !== "amount (cad)" && h !== "amount (usd)"))
    throw Error("Choose one signed amount column and specify CAD or USD.");
  if (amount != null && (debit != null || credit != null))
    throw Error("Choose Amount or Debit and Credit before importing. Both formats are present.");
  if (date == null || (amount == null && debit == null))
    throw Error("Use Date and Amount, or Date with Debit and optional Credit.");
  const account = find("account number", "account id", "account_id", "account");
  const institution = find("institution id", "institution_id", "bank id");
  const bankId = find("transaction id", "transaction_id", "fitid");
  const merchant = find("merchant", "merchant name");
  const accountType = find("account type");
  const balance = find("balance", "running balance");
  const headerUnit = headers[amount] === "amount (usd)" ? "USD" :
    ["cad$", "amount (cad)"].includes(headers[amount]) ? "CAD" : null;
  let firstAccount, firstType, firstInstitution;
  const entries = [];
  for (const [i, line] of lines.entries()) {
    const n = i + 2;
    if (!line.trim()) continue;
    const cells = fields(line, n);
    let day = cells[date];
    if (isRBC) day = day?.replace(/^(\d\d?)\/(\d\d?)\/(20\d\d)$/, (_, m, d, y) =>
      y + "-" + m.padStart(2, "0") + "-" + d.padStart(2, "0"));
    if (cells.length !== headers.length || !dayOK(day))
      throw Error(`Check line ${n}. Use ${isRBC ? "M/D/YYYY" : "YYYY-MM-DD"} dates and one entry per line.`);
    if (isRBC && !!cells[6] === !!cells[7]) throw Error(`Use either CAD$ or USD$ on line ${n}.`);
    const unit = isRBC ? (cells[7] ? "USD" : "CAD") : cells[currency]?.toUpperCase() ?? headerUnit ?? "CAD";
    if (!["CAD","USD"].includes(unit)) throw Error(`Use CAD or USD on line ${n}.`);
    if (!isRBC && headerUnit && unit !== headerUnit)
      throw Error(`Conflicting currency on line ${n}.`);
    const cost = amount != null ? -cents(isRBC ? cells[6] || cells[7] : cells[amount], n) : cents(cells[debit] || "0", n);
    let paid = 0;
    if (debit != null) {
      paid = cents(cells[credit] || "0", n);
      if (cost < 0 || paid < 0 || (cost && paid) || (!cost && !paid && !cells[debit] && !cells[credit]))
        throw Error(`Use a positive debit or credit on line ${n}.`);
    }
    firstAccount ??= cells[account];
    firstType ??= cells[accountType];
    firstInstitution ??= cells[institution];
    if (cells[account] !== firstAccount || cells[accountType] !== firstType || cells[institution] !== firstInstitution)
      throw Error("Choose one account per file.");
    const tag = cells[status]?.toLowerCase();
    if (tag && !["pending", "posted", "cleared", "completed", "settled"].includes(tag))
      throw Error(`Check the status on line ${n}. Use posted or pending rows.`);
    const pending = tag === "pending";
    const movement = classify([cells[category], cells[transaction], cells[description], isRBC && cells[5]]);
    const kind = kinds.findIndex(k => k.toLowerCase() === cells[category]?.toLowerCase());
    entries.push({
      line: n, day, unit, amount: paid - cost, pending,
      balance: !pending && cells[balance] ? cents(cells[balance], n) : null,
      kind: kind < 0 ? kinds.indexOf("Other") : kind, movement,
    });
    const ref = cells[bankId], name = cells[merchant] || cells[description];
    const scope = clearIdentifier(firstAccount) && usableInstitution(firstInstitution) && headers[account] !== "account"
      ? JSON.stringify([firstInstitution || "",firstType?.toLowerCase() || "", firstAccount, unit]) : null;
    local.set(entries.at(-1), {
      scope, ref: scope && clearIdentifier(ref) ? JSON.stringify([scope,ref]) : null,
      merchant: name?.trim().replace(/\s+/g," ").toLowerCase()
    });
  }
  accounts.set(entries, {
    id: firstAccount,
    institution: firstInstitution,
    type: firstType?.toLowerCase(),
    explicit: account != null && headers[account] !== "account"
  });
  return { entries, format: isRBC ? "RBC" : isCash ? "Wealthsimple Cash" : "CSV" };
}
