"use client";
import Suite from "./suite";
import { useEffect, useState } from "react";
import {
  Alert,
  AlertIcon,
  Box,
  Button,
  Flex,
  FormControl,
  FormLabel,
  Heading,
  Input,
  Progress,
  SimpleGrid,
  Stack,
  Text,
} from "@chakra-ui/react";
import Card from "../components/card/Card";
import { api } from "@/lib/client-api";
import type { GoalInput, forecastGoals } from "@/lib/goal-plan";
import { useWorkspace, formatMoney } from "./context";

type Goal = GoalInput & { currency: string };
type Forecast = ReturnType<typeof forecastGoals>;
const nextMonth = () => {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 7);
};
const amountPattern = "[0-9]+(\\.[0-9]{1,2})?";
function Contribution({
  goal,
  busy,
  submit,
}: {
  goal: Goal;
  busy: boolean;
  submit: (amount: string, key: string) => Promise<boolean>;
}) {
  const [amount, setAmount] = useState("");
  // A failed network response may have committed. Preserve the key while retrying
  // the same amount; use a fresh UUID only for new input or a confirmed result.
  const [key, setKey] = useState("");
  return (
    <Box
      as="form"
      onSubmit={async (e: React.FormEvent) => {
        e.preventDefault();
        const requestKey = key || crypto.randomUUID();
        setKey(requestKey);
        if (await submit(amount, requestKey)) {
          setAmount("");
          setKey("");
        }
      }}
    >
      <Flex gap="2" align="end" wrap="wrap">
        <FormControl flex="1" minW="150px">
          <FormLabel htmlFor={"contribution-" + goal.id}>
            Record savings or withdrawal
          </FormLabel>
          <Input
            id={"contribution-" + goal.id}
            placeholder="100.00 or -50.00"
            inputMode="decimal"
            required
            pattern={"-?" + amountPattern}
            value={amount}
            isDisabled={busy}
            onChange={(e) => {
              setAmount(e.target.value);
              setKey("");
            }}
          />
        </FormControl>
        <Button type="submit" isDisabled={busy} colorScheme="brandScheme">
          Record
        </Button>
      </Flex>
    </Box>
  );
}
export default function Goals() {
  const w = useWorkspace();
  const [planning, show] = useState(false);
  return (
    <>
      <div className="wp-switch">
        <button
          type="button"
          aria-pressed={!planning}
          onClick={() => show(false)}
        >
          Savings goals
        </button>
        <button
          type="button"
          aria-pressed={planning}
          onClick={() => show(true)}
        >
          Wealth planner
        </button>
      </div>
      {planning ? (
        <Suite
          observed={w.analytics.months}
          key={w.currency}
          start={nextMonth()}
          currency={w.currency === "USD" ? "USD" : "CAD"}
        />
      ) : (
        <GoalWorkspace key={w.currency} currency={w.currency} />
      )}
    </>
  );
}
function GoalWorkspace({ currency }: { currency: string }) {
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [income, setIncome] = useState(""),
    [expenses, setExpenses] = useState("");
  const [startMonth, setStartMonth] = useState(nextMonth),
    [months, setMonths] = useState("12");
  async function readGoals() {
    return api<Goal[]>("goals?currency=" + currency);
  }
  useEffect(() => {
    let active = true;
    readGoals()
      .then((result) => {
        if (active) setGoals(result);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [currency]);
  async function change(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    setForecast(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      return false;
    }
    try {
      setGoals(await readGoals());
    } catch (e) {
      setError("Saved, but could not refresh goals. Reload the page.");
    } finally {
      setBusy(false);
    }
    return true;
  }
  const invalidForecast = () => setForecast(null);
  return (
    <Stack spacing="5">
      <Card>
        <Heading size="lg" mb="2">
          Savings goals &amp; planning
        </Heading>
        <Text color="secondaryGray.600">
          Set a target, record money you have earmarked, and test whether one
          shared monthly surplus can fund your goals. Allocations are planning
          records only, not bank transfers or verified balances.
        </Text>
        {error && (
          <Alert status="error" role="alert" mt="4">
            <AlertIcon />
            {error}
          </Alert>
        )}
        <Box
          as="form"
          aria-label="Create savings goal"
          mt="5"
          onSubmit={async (e: React.FormEvent<HTMLFormElement>) => {
            e.preventDefault();
            const form = e.currentTarget;
            const d = new FormData(form);
            if (
              await change(() =>
                api("goals", "POST", {
                  name: d.get("name"),
                  target: d.get("target"),
                  dueMonth: d.get("dueMonth"),
                  currency,
                }),
              )
            )
              form.reset();
          }}
        >
          <SimpleGrid columns={{ base: 1, md: 3 }} spacing="3">
            <FormControl>
              <FormLabel htmlFor="goal-name">Goal name</FormLabel>
              <Input
                id="goal-name"
                name="name"
                placeholder="Europe trip"
                maxLength={100}
                required
                isDisabled={busy}
              />
            </FormControl>
            <FormControl>
              <FormLabel htmlFor="goal-target">Target ({currency})</FormLabel>
              <Input
                id="goal-target"
                name="target"
                inputMode="decimal"
                pattern={amountPattern}
                required
                isDisabled={busy}
              />
            </FormControl>
            <FormControl>
              <FormLabel htmlFor="goal-month">Target month</FormLabel>
              <Input
                id="goal-month"
                name="dueMonth"
                type="month"
                defaultValue={nextMonth()}
                min="0001-01"
                max="9999-12"
                required
                isDisabled={busy}
              />
            </FormControl>
          </SimpleGrid>
          <Button
            mt="4"
            colorScheme="brandScheme"
            type="submit"
            isDisabled={busy || loading}
          >
            Create goal
          </Button>
        </Box>
      </Card>
      {loading ? (
        <Text>Loading goals…</Text>
      ) : goals.length === 0 ? (
        <Text>No active {currency} goals yet.</Text>
      ) : (
        <SimpleGrid columns={{ base: 1, lg: 2 }} spacing="4">
          {goals.map((g) => (
            <Card key={g.id}>
              <Flex justify="space-between" gap="3" align="start">
                <Box>
                  <Heading size="md">{g.name}</Heading>
                  <Text fontSize="sm">Due {g.due_month}</Text>
                </Box>
                <Button
                  size="sm"
                  variant="ghost"
                  isDisabled={busy}
                  aria-label={"Archive " + g.name}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Archive " +
                          g.name +
                          "? Recorded savings remain in its history.",
                      )
                    )
                      void change(() => api("goals/" + g.id, "DELETE"));
                  }}
                >
                  Archive
                </Button>
              </Flex>
              <Text fontSize="xl" fontWeight="bold" mt="4">
                {formatMoney(g.saved, currency)} /{" "}
                {formatMoney(g.target, currency)}
              </Text>
              <Progress
                value={(Number(g.saved) / Number(g.target)) * 100}
                colorScheme="green"
                aria-label={g.name + " progress"}
                borderRadius="full"
                my="3"
              />
              <Contribution
                goal={g}
                busy={busy}
                submit={(amount, key) =>
                  change(() =>
                    api("goals/" + g.id + "/contributions", "POST", {
                      amount,
                      idempotencyKey: key,
                    }),
                  )
                }
              />
            </Card>
          ))}
        </SimpleGrid>
      )}
      <Card>
        <Heading size="md" mb="2">
          What-if forecast
        </Heading>
        <Text color="secondaryGray.600" mb="4">
          Choose a full-month scenario in {currency}. Your monthly income minus
          expenses funds goals in earliest-deadline order. No interest, FX
          assumptions or automatic transfers.
        </Text>
        <Box
          as="form"
          aria-label="Forecast goals"
          onSubmit={async (e: React.FormEvent) => {
            e.preventDefault();
            setBusy(true);
            setError("");
            setForecast(null);
            try {
              setForecast(
                await api<Forecast>("goals/forecast", "POST", {
                  currency,
                  startMonth,
                  monthlyIncome: income,
                  monthlyExpenses: expenses,
                  months: Number(months),
                }),
              );
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <SimpleGrid columns={{ base: 1, md: 2 }} spacing="3">
            <FormControl>
              <FormLabel htmlFor="income">Monthly income</FormLabel>
              <Input
                id="income"
                inputMode="decimal"
                pattern={amountPattern}
                required
                value={income}
                isDisabled={busy}
                onChange={(e) => {
                  setIncome(e.target.value);
                  invalidForecast();
                }}
              />
            </FormControl>
            <FormControl>
              <FormLabel htmlFor="expenses">Monthly expenses</FormLabel>
              <Input
                id="expenses"
                inputMode="decimal"
                pattern={amountPattern}
                required
                value={expenses}
                isDisabled={busy}
                onChange={(e) => {
                  setExpenses(e.target.value);
                  invalidForecast();
                }}
              />
            </FormControl>
            <FormControl>
              <FormLabel htmlFor="start-month">First full month</FormLabel>
              <Input
                id="start-month"
                type="month"
                min="0001-01"
                max="9999-12"
                required
                value={startMonth}
                isDisabled={busy}
                onChange={(e) => {
                  setStartMonth(e.target.value);
                  invalidForecast();
                }}
              />
            </FormControl>
            <FormControl>
              <FormLabel htmlFor="months">Months (1–120)</FormLabel>
              <Input
                id="months"
                type="number"
                min="1"
                max="120"
                step="1"
                required
                value={months}
                isDisabled={busy}
                onChange={(e) => {
                  setMonths(e.target.value);
                  invalidForecast();
                }}
              />
            </FormControl>
          </SimpleGrid>
          <Button
            mt="4"
            type="submit"
            colorScheme="brandScheme"
            isDisabled={busy || loading}
          >
            Run forecast
          </Button>
        </Box>
        {forecast && (
          <Stack spacing="3" mt="5" aria-live="polite">
            <Text fontWeight="bold">
              Monthly surplus: {formatMoney(forecast.monthlySurplus, currency)}
            </Text>
            {Number(forecast.monthlySurplus) < 0 && (
              <Alert status="warning">
                <AlertIcon />
                Expenses exceed income in this scenario; no new savings are
                allocated.
              </Alert>
            )}
            {forecast.goals.map((g) => (
              <Box key={g.id} borderWidth="1px" borderRadius="lg" p="3">
                <Text fontWeight="bold">{g.name}</Text>
                <Text>
                  Projected savings: {formatMoney(g.projected, currency)} /{" "}
                  {formatMoney(g.target, currency)}
                </Text>
                <Text>
                  Funding date:{" "}
                  {g.completionMonth ?? "Not funded within horizon"}
                </Text>
                <Text fontSize="sm">
                  Deadline shortfall:{" "}
                  {g.deadlineShortfall === null
                    ? "Outside forecast horizon"
                    : formatMoney(g.deadlineShortfall, currency)}
                  {g.dueMonth < startMonth
                    ? " (at forecast start; not historical)"
                    : ""}
                </Text>
              </Box>
            ))}
            <Box as="details">
              <Box as="summary" cursor="pointer">
                Monthly allocation breakdown
              </Box>
              {forecast.timeline.map((r) => (
                <Text key={r.month} fontSize="sm" py="1">
                  {r.month} · Allocated {formatMoney(r.allocated, currency)} ·
                  Unallocated {formatMoney(r.unallocated, currency)} · Expense
                  shortfall {formatMoney(r.shortfall, currency)}
                </Text>
              ))}
            </Box>
          </Stack>
        )}
      </Card>
    </Stack>
  );
}
