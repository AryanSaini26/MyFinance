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
import { FileSearch, CircleCheck, CircleAlert } from "lucide-react";
import BillPanel from "./bill-panel";
import { api } from "@/lib/client-api";
import Card from "../components/card/Card";
import { useWorkspace } from "./context";
import {
  accountEvidence,
  parseBank,
  cap,
} from "../../../../../../verification/practice/public/myfinance/bank-file.mjs";
import {
  readBalance,
  reconcile,
} from "../../../../../../verification/practice/public/myfinance/reconciliation.mjs";

import {
  reviewCases,
  type Ledger,
  type Movement,
  type ReviewCase,
} from "@/lib/statement-evidence";
type Comparison = {
  statement: ReturnType<typeof reconcile>;
  ledger: Ledger;
  differences: ReviewCase[];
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
  prior?: { decision: Review["decision"]; revision: number; at: string } | null;
};
const labels = {
  open: "Awaiting review",
  delay: "Posting delay",
  unresolved: "Unresolved",
  correction: "Correction needed",
} as const;
function Decision({
  accountId,
  item,
}: {
  accountId: string;
  item: ReviewCase;
}) {
  const [saved, setSaved] = useState<Review | null>(null);
  const { date: day, evidence, snapshot } = item;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    async function read() {
      try {
        const result = await api<Review>("accounts/reviews", "POST", {
          accountId,
          day,
          evidence,
          snapshot,
          action: "read",
        });
        if (active) setSaved(result);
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
  }, [accountId, evidence, day, snapshot]);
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
        evidence,
        snapshot,
        action,
        ...change,
      });
      setSaved({ ...saved, ...result });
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
      {saved?.prior && (
        <Text fontSize="sm" color="var(--mf-muted)">
          {saved.revision === 0 ? "Evidence changed. Review again. " : ""}
          Previous evidence · {labels[saved.prior.decision]} · Revision{" "}
          {saved.prior.revision} ·{" "}
          {new Date(saved.prior.at).toLocaleDateString("en-CA")}
        </Text>
      )}
      {error && (
        <Text role="alert" color="var(--mf-warn)">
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
        These labels record follow-up. They leave the discrepancy and balances
        unchanged.
      </Text>
    </Stack>
  );
}

// The browser compares daily summaries and sorted posting evidence. No statement rows go to the API.
function Result({
  statement,
  ledger,
  differences,
  accountId,
}: Comparison & { accountId: string }) {
  const [index, setIndex] = useState(0);
  const first = differences[index];
  const review = Boolean(first);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.focus();
  }, [index]);
  const checked = statement.checked === statement.count;
  const state = review ? "review" : checked ? "matched" : "totals";
  const fmt = new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency: ledger.currency,
    currencyDisplay: "narrowSymbol",
  });
  const money = (cents: number) => fmt.format(cents / 100);
  const activity = (day: Movement | null) =>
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
      ref={panel}
      tabIndex={-1}
      className="mf-check-result"
      data-state={state}
      role="status"
      spacing="3"
      mt="5"
      bg="var(--mf-raised)"
      borderRadius="12px"
      p={{ base: "3", md: "5" }}
      fontSize="sm"
    >
      <Flex
        align="center"
        gap="2"
        color={review ? "var(--mf-warn)" : "var(--mf-gain)"}
      >
        {review ? (
          <CircleAlert size={20} aria-hidden />
        ) : (
          <CircleCheck size={20} aria-hidden />
        )}
        <Heading as="h3" size="md">
          {review
            ? "Needs review"
            : checked
              ? "Posted amounts and running balances agree"
              : "Posted amounts agree"}
        </Heading>
      </Flex>
      {first && (
        <Stack spacing="2">
          <Text fontWeight="600">
            Review {index + 1} of {differences.length} ·{" "}
            {first.reason === "close" ? "Closing balance" : first.date}
          </Text>
          {first.reason === "split" && (
            <Text>
              Same daily totals, different purchases. The amounts or their
              repeat counts differ.
            </Text>
          )}
          {first.reason === "activity" && (
            <>
              <Text>Statement · {activity(first.statement)}</Text>
              <Text>Account · {activity(first.ledger)}</Text>
              {statement.difference === 0 && ledger.difference === 0 && (
                <Text>
                  Both closing totals agree, but the daily entries differ.
                </Text>
              )}
            </>
          )}
          {first.reason === "close" && (
            <Text>
              Your entered close is {money(ledger.closing)}. The statement ends
              at {money(statement.computed!)} and the account at{" "}
              {money(ledger.computed)}.
            </Text>
          )}
          {first.amounts.length > 0 && first.reason !== "checkpoint" && (
            <Text fontSize="sm">
              Statement amounts ·{" "}
              {first.amounts.slice(0, 6).map(money).join(" · ")}
              {first.amounts.length > 6
                ? " and " + (first.amounts.length - 6) + " more"
                : ""}
            </Text>
          )}
          {first.gaps.length > 0 && (
            <Box>
              <Text fontWeight="600">
                Running balance · {first.gaps.length}{" "}
                {first.gaps.length === 1 ? "mismatch" : "mismatches"}
              </Text>
              {first.gaps.slice(0, 3).map((gap) => (
                <Text key={gap.line}>
                  Row {gap.line} · Expected {money(gap.expected)}, found{" "}
                  {money(gap.balance)}.
                </Text>
              ))}
              {first.gaps.length > 3 && (
                <details>
                  <summary>See remaining mismatches</summary>
                  {first.gaps.slice(3).map((gap) => (
                    <Text key={gap.line}>
                      Row {gap.line} · Expected {money(gap.expected)}, found{" "}
                      {money(gap.balance)}.
                    </Text>
                  ))}
                </details>
              )}
            </Box>
          )}
          <Decision key={first.evidence} item={first} accountId={accountId} />
          {differences.length > 1 && (
            <Flex wrap="wrap" gap="2" mt="2">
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
                {differences[index + 1]?.reason === "close"
                  ? "Check closing balance"
                  : "Later date"}
              </Button>
            </Flex>
          )}
        </Stack>
      )}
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
              th: { color: "var(--mf-muted)" },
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
          <Text color="var(--mf-muted)">
            This compares signed amounts and repeat counts by posting date.
            Confirm the account and merchants separately.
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
      const differences = await reviewCases(
        accountId,
        await accountEvidence(statement.entries),
        file,
        ledger,
      );
      if (controller.signal.aborted) return;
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
          <Text fontSize="sm" mt="1" color="var(--mf-muted)">
            Compare signed amounts by date without importing the CSV. Only the
            account, dates, currency and balances go to the comparison service.
            The server stores decisions with evidence fingerprints.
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
            leftIcon={<FileSearch size={18} />}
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
            <Text fontSize="sm" color="var(--mf-muted)" flex="1 1 300px">
              {!accounts.length
                ? "Add an active CAD or USD account to compare balances."
                : `${statement.entries.filter((r) => !r.pending).length} posted · ${statement.entries.filter((r) => r.pending).length} pending excluded. Include both dates, transfers and refunds.`}
            </Text>
          </Flex>
        </Box>
      )}
      {error && (
        <Text
          id="account-check-error"
          color="var(--mf-warn)"
          role="alert"
          mt="3"
        >
          {error}
        </Text>
      )}
      {result && <Result {...result} accountId={accountId} />}
      {accounts
        .filter((a) => a.id === accountId)
        .map((a) => (
          <BillPanel key={a.id} accountId={a.id} currency={a.currency} />
        ))}
    </Card>
  );
}
