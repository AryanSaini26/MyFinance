"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Box,
  Button,
  Flex,
  FormControl,
  FormLabel,
  Grid,
  Heading,
  Input,
  Select,
  Stack,
  Text,
} from "@chakra-ui/react";
import { MdOutlineFactCheck } from "react-icons/md";
import { api } from "@/lib/client-api";
import Card from "../components/card/Card";
import { useWorkspace } from "./context";
import {
  parseBank,
  cap,
} from "../../../../../../verification/practice/public/myfinance/bank-file.mjs";
import {
  compareDays,
  readBalance,
  reconcile,
} from "../../../../../../verification/practice/public/myfinance/reconciliation.mjs";

type Day = {
  date: string;
  count: number;
  credits: number;
  debits: number;
  net: number;
  balance: number;
};
type Ledger = {
  from: string;
  to: string;
  currency: string;
  opening: number;
  closing: number;
  count: number;
  credits: number;
  debits: number;
  net: number;
  computed: number;
  difference: number;
  daily: Day[];
};
type Comparison = {
  statement: Omit<ReturnType<typeof reconcile>, "firstGap"> & {
    firstGap: {
      day: string;
      line: number;
      expected: number;
      balance: number;
    } | null;
  };
  ledger: Ledger;
  differences: ReturnType<typeof compareDays>;
};
type Statement = ReturnType<typeof parseBank>;
const blank = { from: "", to: "", opening: "", closing: "" };
const controls = [
  ["from", "Statement start", "date"],
  ["to", "Statement end", "date"],
  ["opening", "Opening balance", "text"],
  ["closing", "Closing balance", "text"],
] as const;

type Review = {
  decision: "open" | "delay" | "correction" | "unresolved";
  revision: number;
  canUndo: boolean;
};
const labels = {
  open: "Awaiting review",
  delay: "Posting delay",
  unresolved: "Unresolved",
  correction: "Correction needed",
} as const;
function Decision({
  accountId,
  source,
  day,
}: {
  accountId: string;
  source: string;
  day: string;
}) {
  const [saved, setSaved] = useState<Review | null>(null);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    async function read() {
      try {
        const bytes = await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(source),
        );
        const evidence = Array.from(new Uint8Array(bytes), (x) =>
          x.toString(16).padStart(2, "0"),
        ).join("");
        if (!active) return;
        const result = await api<Review>("accounts/reviews", "POST", {
          accountId,
          day,
          evidence,
          action: "read",
        });
        if (active) {
          setKey(evidence);
          setSaved(result);
        }
      } catch (e) {
        if (active)
          setError(
            e instanceof Error ? e.message : "Could not load this review.",
          );
      }
    }
    void read();
    return () => {
      active = false;
    };
  }, [accountId, source, day]);
  async function submit(
    action: Exclude<Review["decision"], "open"> | "undo" | "read",
  ) {
    if (!saved || busy) return;
    setBusy(true);
    try {
      const change =
        action === "read"
          ? {}
          : { revision: saved.revision, operation: crypto.randomUUID() };
      const result = await api<Review>("accounts/reviews", "POST", {
        accountId,
        day,
        evidence: key,
        action,
        ...change,
      });
      setSaved(result);
      setError("");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Refresh the decision before editing.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Stack spacing="2">
      <Text fontWeight="600" id="review-state">
        {saved
          ? labels[saved.decision] + " · Revision " + saved.revision
          : error
            ? "Review unavailable"
            : "Checking for a saved decision…"}
      </Text>
      {error && (
        <Text role="alert" color="orange.200">
          {error}
        </Text>
      )}
      {saved && (
        <Flex gap="2" wrap="wrap">
          {error ? (
            <Button
              size="sm"
              isDisabled={busy}
              onClick={() => void submit("read")}
            >
              Refresh decision
            </Button>
          ) : (
            <>
              {(["delay", "unresolved", "correction"] as const).map((k) => (
                <Button
                  key={k}
                  size="sm"
                  variant="outline"
                  isDisabled={busy || saved.decision === k}
                  onClick={() => void submit(k)}
                >
                  {labels[k]}
                </Button>
              ))}
              <Button
                size="sm"
                isDisabled={busy || !saved.canUndo}
                onClick={() => void submit("undo")}
              >
                Undo decision
              </Button>
            </>
          )}
        </Flex>
      )}
      <Text fontSize="xs">
        Save a review for this comparison only. Corrections flag the date for
        follow-up and leave all balances unchanged.
      </Text>
    </Stack>
  );
}

// The browser compares the daily summaries. No statement rows go to the API.
function Result({
  statement,
  ledger,
  differences,
  accountId,
}: Comparison & { accountId: string }) {
  const [index, setIndex] = useState(0);
  const first = differences[index];
  const evidence = (day: Day | null) =>
    day ? [day.count, day.credits, day.debits] : null;
  const source = first
    ? JSON.stringify([
        accountId,
        ledger.from,
        ledger.to,
        ledger.currency,
        first.date,
        evidence(first.statement),
        evidence(first.ledger),
      ])
    : "";
  const gap = statement.firstGap;
  const review =
    first ||
    gap ||
    statement.difference ||
    ledger.difference ||
    statement.count !== ledger.count ||
    statement.credits !== ledger.credits ||
    statement.debits !== ledger.debits;
  const checked = statement.checked === statement.count;
  const state = review ? "review" : checked ? "matched" : "totals";
  const fmt = new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency: ledger.currency,
    currencyDisplay: "narrowSymbol",
  });
  const money = (cents: number) => fmt.format(cents / 100);
  const activity = (day: Day | null) =>
    day
      ? `${day.count} posted · ${money(day.credits)} in · ${money(day.debits)} out`
      : "No posted entries";
  const metrics = [
    ["Posted", statement.count, ledger.count],
    ["Money in", money(statement.credits), money(ledger.credits)],
    ["Money out", money(statement.debits), money(ledger.debits)],
    ["Calculated close", money(statement.computed!), money(ledger.computed)],
    ["Gap to close", money(statement.difference!), money(ledger.difference)],
  ] as const;
  return (
    <Stack
      id="account-check-result"
      data-state={state}
      role="status"
      spacing="3"
      mt="5"
      bg="navy.700"
      borderRadius="12px"
      p={{ base: "3", md: "5" }}
      fontSize="sm"
    >
      <Heading
        as="h3"
        size="sm"
        color={review ? "orange.200" : "brandScheme.200"}
      >
        {review
          ? "Needs review"
          : checked
            ? "Daily totals and running balances agree"
            : "Daily totals agree only"}
      </Heading>
      <Grid
        templateColumns={{
          base: "minmax(0,1fr)",
          lg: "repeat(2,minmax(0,1fr))",
        }}
        gap="5"
      >
        <Box minW="0" overflowX="auto">
          <Box
            as="table"
            w="100%"
            textAlign="right"
            sx={{
              "th, td": { paddingBlock: "4px", fontWeight: "normal" },
              th: { color: "secondaryGray.600" },
              "th:first-of-type": { textAlign: "left" },
              td: { whiteSpace: "nowrap", paddingLeft: "6px" },
            }}
            fontSize={{ base: "xs", sm: "sm" }}
          >
            <thead>
              <tr>
                <th scope="col">{ledger.currency}</th>
                <th scope="col">Statement</th>
                <th scope="col">Account</th>
              </tr>
            </thead>
            <tbody>
              {metrics.map(([label, file, saved]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td>{file}</td>
                  <td>{saved}</td>
                </tr>
              ))}
            </tbody>
          </Box>
        </Box>
        <Stack spacing="2">
          {first && (
            <Box>
              <Text fontWeight="600">
                Review {index + 1} of {differences.length} · {first.date}
              </Text>
              <Text>Statement · {activity(first.statement)}</Text>
              <Text>Account · {activity(first.ledger)}</Text>
              {statement.difference === 0 && ledger.difference === 0 && (
                <Text>
                  Both closing totals agree, but the daily entries differ.
                </Text>
              )}
              <Text color="secondaryGray.600">
                {differences.length}{" "}
                {differences.length === 1 ? "day differs" : "days differ"} in
                posted counts, credits or debits.
              </Text>
              <Decision
                key={source}
                source={source}
                day={first.date}
                accountId={accountId}
              />
              {differences.length > 1 && (
                <Flex gap="2" mt="3" wrap="wrap">
                  <Button
                    size="sm"
                    isDisabled={!index}
                    onClick={() => setIndex(index - 1)}
                  >
                    Earlier date
                  </Button>
                  <Button
                    size="sm"
                    isDisabled={index + 1 === differences.length}
                    onClick={() => setIndex(index + 1)}
                  >
                    Later date
                  </Button>
                </Flex>
              )}
            </Box>
          )}
          {gap && (
            <Text>
              First balance mismatch on {gap.day}, row {gap.line}. Expected{" "}
              {money(gap.expected)}, found {money(gap.balance)}.
            </Text>
          )}
          {(ledger.difference !== 0 || statement.difference !== 0) && (
            <Text>
              Each gap is the calculated close minus your entered close of{" "}
              {money(ledger.closing)}.
            </Text>
          )}
          {!checked && (
            <Text>
              Running balances unverified for{" "}
              {statement.count - statement.checked} of {statement.count} posted
              rows.{" "}
              {statement.ordered
                ? "The file lacks some running balances."
                : "The file has no clear chronological order."}
            </Text>
          )}
          <Text color="secondaryGray.600">
            Daily totals can hide offsetting errors. This check does not match
            individual transactions.
          </Text>
        </Stack>
      </Grid>
    </Stack>
  );
}

export default function AccountCheck() {
  const w = useWorkspace();
  const accounts = w.accounts.filter(
    (a) => a.active && ["CAD", "USD"].includes(a.currency),
  );
  const [accountId, setAccount] = useState(w.accountFilter);
  const [statement, setStatement] = useState<Statement | null>(null);
  const [fields, setFields] = useState(blank);
  const [reading, setReading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Comparison | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLButtonElement>(null);
  const readId = useRef(0);
  const request = useRef<AbortController | null>(null);

  function invalidate() {
    request.current?.abort();
    setPending(false);
    setError("");
    setResult(null);
  }
  useEffect(
    () => () => {
      readId.current++;
      request.current?.abort();
    },
    [],
  );
  // A workspace refresh can replace the ledger while this panel stays mounted.
  useEffect(() => {
    invalidate();
  }, [w.entries]);

  function resetFile() {
    invalidate();
    readId.current++;
    setReading(false);
    setStatement(null);
    setFields(blank);
  }

  async function choose(file: File) {
    resetFile();
    const current = readId.current;
    setReading(true);
    try {
      if (file.size > cap) throw Error("Choose a CSV under 500 KB.");
      const text = await file.text();
      if (current !== readId.current) return;
      const parsed = parseBank(text);
      if (!parsed.entries.some((row) => !row.pending))
        throw Error("Choose a statement with posted entries.");
      const dates = parsed.entries.map((row) => row.day).sort();
      setFields({ ...blank, from: dates[0], to: dates[dates.length - 1] });
      setStatement(parsed);
    } catch (e) {
      if (current === readId.current)
        setError(
          e instanceof Error ? e.message : "Could not read the statement.",
        );
    } finally {
      if (current === readId.current) setReading(false);
    }
  }

  async function compare(event: FormEvent) {
    event.preventDefault();
    invalidate();
    if (!statement) return;
    const controller = new AbortController();
    request.current = controller;
    try {
      const account = accounts.find((a) => a.id === accountId);
      if (!account) throw Error("Choose an active account.");
      const { currency } = account;
      const { from, to } = fields;
      const span = Date.parse(to) - Date.parse(from);
      if (!Number.isFinite(span) || span < 0 || span > 365 * 86400000)
        throw Error("Choose up to 366 days, including both dates.");
      const posted = statement.entries.filter((row) => !row.pending);
      if (posted.some((row) => row.unit !== currency))
        throw Error(
          `Choose a statement with posted entries in ${currency} only. No currency conversion is applied.`,
        );
      if (posted.some((row) => row.day < from || row.day > to))
        throw Error("Include every posted statement entry in the date range.");
      const opening = readBalance(fields.opening);
      const closing = readBalance(fields.closing);
      if (opening == null || closing == null)
        throw Error("Enter both opening and closing balances.");
      const file = reconcile(statement.entries, currency, opening, closing);
      setPending(true);
      const ledger = await api<Ledger>(
        "accounts/reconcile",
        "POST",
        { accountId, from, to, currency, opening, closing },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (
        ledger.currency !== currency ||
        ledger.from !== from ||
        ledger.to !== to ||
        ledger.opening !== opening ||
        ledger.closing !== closing ||
        !Array.isArray(ledger.daily) ||
        ![
          ledger.count,
          ledger.credits,
          ledger.debits,
          ledger.net,
          ledger.computed,
          ledger.difference,
        ].every(Number.isSafeInteger)
      )
        throw Error(
          "The account report did not match this request. Try again.",
        );
      const differences = compareDays(file.daily, ledger.daily);
      setResult({ statement: file, ledger, differences });
    } catch (e) {
      if (!controller.signal.aborted)
        setError(
          e instanceof Error ? e.message : "Could not compare balances.",
        );
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return (
    <Card
      role="region"
      aria-label="Check statement against account"
      minW="0"
      p={{ base: "4", md: "6" }}
    >
      <Flex align="center" justify="space-between" wrap="wrap" gap="4">
        <Box flex="1 1 380px">
          <Heading as="h2" fontSize="22px">
            Check statement against account
          </Heading>
          <Text fontSize="sm" mt="1" color="secondaryGray.600">
            Compare posted entries without importing them. The CSV stays in this
            tab. Comparison sends the account, dates, currency and balances.
            Reviews use a fingerprint of daily totals and save each decision on
            your server.
          </Text>
        </Box>
        <FormControl
          minW="0"
          flex="1 1 190px"
          maxW={{ base: "100%", md: "260px" }}
        >
          <FormLabel htmlFor="account-check-account">
            Statement account
          </FormLabel>
          <Select
            id="account-check-account"
            value={accountId}
            onChange={(e) => {
              invalidate();
              setAccount(e.target.value);
            }}
          >
            <option value="">Choose account</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {a.currency}
              </option>
            ))}
          </Select>
        </FormControl>
        <Input
          ref={input}
          type="file"
          id="account-check-file"
          aria-label="Statement CSV"
          accept=".csv,text/csv"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void choose(file);
          }}
        />
        <Flex gap="2" wrap="wrap">
          <Button
            ref={picker}
            variant="outline"
            leftIcon={<MdOutlineFactCheck />}
            onClick={() => input.current?.click()}
          >
            {statement ? "Choose another CSV" : "Choose statement CSV"}
          </Button>
          {(statement || reading || error) && (
            <Button
              id="account-check-clear"
              variant="ghost"
              onClick={() => {
                resetFile();
                setAccount("");
                picker.current?.focus();
              }}
            >
              Clear check
            </Button>
          )}
        </Flex>
      </Flex>
      {reading && (
        <Text role="status" mt="3">
          Reading statement…
        </Text>
      )}
      {statement && (
        <Box as="form" onSubmit={compare} autoComplete="off" mt="5">
          <Grid
            templateColumns={{
              base: "1fr",
              sm: "repeat(2,minmax(0,1fr))",
              lg: "repeat(4,minmax(0,1fr))",
            }}
            gap="3"
          >
            {controls.map(([field, label, type]) => (
              <FormControl key={field} minW="0">
                <FormLabel htmlFor={"account-check-" + field}>
                  {label}
                </FormLabel>
                <Input
                  id={"account-check-" + field}
                  type={type}
                  minW="0"
                  value={fields[field]}
                  placeholder={type === "text" ? "0.00" : undefined}
                  inputMode={type === "text" ? "decimal" : undefined}
                  onChange={(e) => {
                    invalidate();
                    setFields({ ...fields, [field]: e.target.value });
                  }}
                />
              </FormControl>
            ))}
          </Grid>
          <Flex align="center" gap="3" wrap="wrap" mt="4">
            <Button
              id="account-check-run"
              type="submit"
              colorScheme="brandScheme"
              isLoading={pending}
              loadingText="Comparing"
              isDisabled={w.busy || !accounts.length}
            >
              Compare balances
            </Button>
            <Text fontSize="sm" color="secondaryGray.600" flex="1 1 300px">
              {!accounts.length
                ? "Add an active CAD or USD account to compare balances."
                : `${statement.entries.filter((r) => !r.pending).length} posted · ${statement.entries.filter((r) => r.pending).length} pending excluded. Include both dates, transfers and refunds.`}
            </Text>
          </Flex>
        </Box>
      )}
      {error && (
        <Text id="account-check-error" color="orange.200" role="alert" mt="3">
          {error}
        </Text>
      )}
      {result && <Result {...result} accountId={accountId} />}
    </Card>
  );
}
