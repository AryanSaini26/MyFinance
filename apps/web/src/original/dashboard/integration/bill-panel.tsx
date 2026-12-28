"use client";
import { useState } from "react";
import {
  Button,
  Box,
  Flex,
  Grid,
  Heading,
  Input,
  Select,
  Stack,
  Text,
} from "@chakra-ui/react";
import { api } from "@/lib/client-api";

type Invoice = { occurrence: string; day: string; unpaid: string };
type Inbox = {
  invoices: Invoice[];
  postings: { id: string; day: string; description: string; posted: string }[];
};
type Event = {
  revision: number;
  action: string;
  operation: string;
  target?: string;
  posting?: string;
  posting_changed?: boolean;
  cents: number;
  unpaid: number;
};
type Review = {
  revision: number;
  due: number;
  unpaid: number;
  history: Event[];
  needs_review: boolean;
};
const names: Record<string, string> = {
  open: "Bill created",
  allocate: "Payment linked",
  reverse: "Link reversed",
  refund: "Refund linked",
  adjust: "Invoice adjusted",
};
const cents = (v: string) =>
  /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(v)
    ? Math.round(Number(v) * 100)
    : null;

export default function BillPanel({
  accountId,
  currency,
}: {
  accountId: string;
  currency: string;
}) {
  const [box, setBox] = useState<Inbox>();
  const [id, setId] = useState("");
  const [review, setReview] = useState<Review>();
  const [day, setDay] = useState("");
  const [amount, setAmount] = useState("");
  const [action, setAction] = useState("allocate");
  const [posting, setPosting] = useState("");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [stale, setStale] = useState(false);
  const money = (n: number) =>
    new Intl.NumberFormat("en-CA", { style: "currency", currency }).format(
      n / 100,
    );
  const request = <T,>(command: object) =>
    api<T>("accounts/bills", "POST", { accountId, currency, ...command });
  const events = review?.history ?? [];
  const undone = new Set(
    events.filter((e) => e.action === "reverse").map((e) => e.target),
  );
  const active = events.filter((e) => !undone.has(e.operation));
  const payments = active.filter((e) => e.action === "allocate");
  const credits = active.filter((e) => e.action === "refund");
  const row = box?.postings.find((p) => p.id === posting);
  const kind = id ? action : "open";
  const n = cents(amount);
  const next =
    n === null
      ? null
      : !review
        ? n
        : kind === "adjust"
          ? review.unpaid + n - review.due
          : review.unpaid + (kind === "refund" ? n : -n);
  const transfer = kind === "refund" || kind === "allocate";
  const valid =
    n !== null &&
    next !== null &&
    next >= 0 &&
    (kind === "adjust" || n > 0) &&
    (!transfer || (!!row && Math.abs(Number(row.posted)) >= n)) &&
    (kind !== "refund" || (!!target && next <= (review?.due ?? 0))) &&
    (kind !== "open" || !!day);
  function clear() {
    setPosting("");
    setTarget("");
    setAmount("");
    setDay("");
  }
  async function refresh(selected: string, message = "") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const inbox = await request<Inbox>({ action: "inbox" });
      const snapshot = selected
        ? await request<Review>({ action: "read", occurrence: selected })
        : undefined;
      setBox(inbox);
      setReview(snapshot);
      setId(selected);
      setStale(false);
      clear();
      setAction("allocate");
      setNotice(message);
    } catch (e) {
      setStale(true);
      setError(e instanceof Error ? e.message : "Could not load the bill.");
    } finally {
      setBusy(false);
    }
  }
  async function commit(reverse?: Event) {
    if (busy || stale || (!reverse && !valid)) return;
    setBusy(true);
    setError("");
    setNotice("");
    const occurrence = id || crypto.randomUUID();
    const changes = reverse
      ? { action: "reverse", target: reverse.operation }
      : {
          action: kind,
          cents: n,
          ...(transfer ? { posting, posted: Number(row?.posted) } : {}),
          ...(id ? {} : { due_on: day }),
          ...(kind === "refund" ? { target } : {}),
        };
    try {
      await request({
        ...changes,
        operation: crypto.randomUUID(),
        occurrence,
        expected: review?.revision ?? 0,
      });
      await refresh(
        occurrence,
        reverse
          ? "Link reversed. Posted transactions are unchanged."
          : "Review saved.",
      );
    } catch (e) {
      setStale(true);
      setError(e instanceof Error ? e.message : "Refresh before retrying.");
      setBusy(false);
    }
  }
  return (
    <Box borderTopWidth="1px" mt="5" pt="4">
      <Flex align="center" justify="space-between" gap="3" wrap="wrap">
        <Box>
          <Heading as="h3" fontSize="lg">
            Bill payments
          </Heading>
          <Text fontSize="sm">
            Match posted entries to one invoice at a time. No money moves.
          </Text>
        </Box>
        <Button isDisabled={busy} onClick={() => refresh(id)}>
          {box ? "Refresh bills" : "Review bills"}
        </Button>
      </Flex>
      <Text role="status" mt="2">
        {notice}
      </Text>
      {error && (
        <Text role="alert" color="var(--mf-warn)">
          {error} Refresh before making another change.
        </Text>
      )}
      {box && (
        <Stack
          as="fieldset"
          disabled={busy || stale}
          spacing="4"
          minW={0}
          mt="3"
        >
          <Select
            aria-label="Invoice by amount still due"
            value={id}
            onChange={(e) => refresh(e.target.value)}
          >
            <option value="">New invoice</option>
            {box.invoices.map((b) => (
              <option key={b.occurrence} value={b.occurrence}>
                {b.day} · {money(+b.unpaid)} left · {b.occurrence.slice(0, 6)}
              </option>
            ))}
          </Select>
          {review && (
            <Box>
              <Text fontSize="2xl" fontWeight="bold">
                {money(review.unpaid)} still due
              </Text>
              <Text>
                {money(review.due)} invoice ·{" "}
                {money(review.due - review.unpaid)} net linked · revision{" "}
                {review.revision}
              </Text>
              {review.needs_review && (
                <Text role="alert">
                  A posted entry changed. Reverse its link before reassigning
                  it. Reverse related refunds first. If necessary, restore the
                  original invoice total first.
                  <Button
                    size="sm"
                    onClick={() => {
                      clear();
                      setAction("adjust");
                    }}
                  >
                    Correct total
                  </Button>
                </Text>
              )}
            </Box>
          )}
          {(!review?.needs_review || action === "adjust") && (
            <>
              <Grid templateColumns={{ base: "1fr", md: "1fr 1fr" }} gap="3">
                {id ? (
                  <Select
                    aria-label="Review action"
                    value={action}
                    onChange={(e) => {
                      setAction(e.target.value);
                      clear();
                    }}
                  >
                    <option value="allocate">Link a payment</option>
                    <option value="refund">Link a refund</option>
                    <option value="adjust">Correct invoice total</option>
                  </Select>
                ) : (
                  <Box as="label">
                    Due date
                    <Input
                      type="date"
                      value={day}
                      onChange={(e) => setDay(e.target.value)}
                    />
                  </Box>
                )}
                {transfer && (
                  <Select
                    aria-label="Recent posted entry"
                    value={posting}
                    onChange={(e) => {
                      setPosting(e.target.value);
                      setAmount("");
                    }}
                  >
                    <option value="">
                      Select a posted {kind === "refund" ? "credit" : "debit"}
                    </option>
                    {box.postings
                      .filter((p) =>
                        kind === "refund" ? +p.posted > 0 : +p.posted < 0,
                      )
                      .map((p) => (
                        <option value={p.id} key={p.id}>
                          {p.day} · {money(+p.posted)} · {p.description}
                        </option>
                      ))}
                  </Select>
                )}
                {kind === "refund" && (
                  <Select
                    aria-label="Original payment"
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                  >
                    <option value="">Select original payment</option>
                    {payments.map((p) => (
                      <option key={p.operation} value={p.operation}>
                        Payment {p.revision} · {money(p.cents)}
                      </option>
                    ))}
                  </Select>
                )}
                <Box as="label">
                  {transfer ? "Amount to link" : "Invoice total"} · {currency}
                  <Input
                    inputMode="decimal"
                    value={amount}
                    placeholder="0.00"
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </Box>
              </Grid>
              {transfer && (
                <Text fontSize="sm">
                  Showing the 50 latest settled entries, filtered by direction.
                  A payment may be split across invoices.
                </Text>
              )}
              <Flex align="center" gap="3" wrap="wrap">
                <Button
                  colorScheme="teal"
                  isDisabled={!valid || busy || stale}
                  onClick={() => commit()}
                >
                  {!id
                    ? "Create invoice"
                    : transfer
                      ? "Confirm link"
                      : "Save correction"}
                </Button>
                <Text role="status">
                  {valid && next !== null
                    ? money(next) + " will remain due"
                    : amount
                      ? "Check the amount and selection."
                      : ""}
                </Text>
              </Flex>
            </>
          )}
          {events.length > 0 && (
            <Heading as="h4" size="sm">
              Review history
            </Heading>
          )}
          {events
            .slice()
            .reverse()
            .map((e) => {
              const original = events.find((x) => x.operation === e.target);
              const can =
                (e.action === "allocate" || e.action === "refund") &&
                !undone.has(e.operation) &&
                !credits.some((x) => x.target === e.operation);
              return (
                <Flex
                  key={e.operation}
                  justify="space-between"
                  align="center"
                  gap="3"
                  wrap="wrap"
                >
                  <Box>
                    <Text fontWeight="semibold">
                      {e.revision} · {names[e.action]} ·{" "}
                      {money(
                        e.action === "reverse"
                          ? (original?.cents ?? 0)
                          : e.cents,
                      )}
                    </Text>
                    <Text fontSize="sm">
                      {money(e.unpaid)} left then
                      {original ? " · entry " + original.revision : ""}
                      {undone.has(e.operation)
                        ? " · reversed"
                        : e.posting_changed
                          ? " · posting changed"
                          : ""}
                    </Text>
                  </Box>
                  {can && (
                    <Button
                      size="sm"
                      aria-label={"Reverse entry " + e.revision}
                      onClick={() => commit(e)}
                    >
                      Reverse link
                    </Button>
                  )}
                </Flex>
              );
            })}
        </Stack>
      )}
    </Box>
  );
}
