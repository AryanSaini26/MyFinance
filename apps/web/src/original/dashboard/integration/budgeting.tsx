"use client";
import {
  Box,
  Button,
  Flex,
  FormControl,
  FormLabel,
  Input,
  Select,
  Text,
  Progress,
} from "@chakra-ui/react";
import Card from "../components/card/Card";
import { cents, decimal } from "@/lib/goal-plan";
import { api } from "@/lib/client-api";
import { useWorkspace, formatMoney } from "./context";
export default function Budgeting() {
  const w = useWorkspace();
  const limits = w.budgets.filter(
    (b) => b.month === w.month && b.currency === w.currency,
  );
  const cap = limits.reduce((n, b) => n + cents(b.amount), 0n);
  const used = limits.reduce((n, b) => n + cents(b.spent), 0n);
  const left = cap - used;
  return (
    <Card>
      <Text as="h2" fontSize="22px" fontWeight="600" mb="8px">
        Monthly limits
      </Text>
      {limits.length ? (
        <>
          <Text color="var(--mf-muted)">
            Only categories with a limit are included.
          </Text>
          <Flex wrap="wrap" gap="28px" my="22px">
            {(
              [
                ["Budgeted", cap],
                ["Spent", used],
                [
                  left < 0n ? "Over budget" : "Remaining",
                  left < 0n ? -left : left,
                ],
              ] as const
            ).map(([label, value], i) => (
              <Box key={label}>
                <Text color="var(--mf-muted)" fontSize="sm">
                  {label}
                </Text>
                <Text
                  fontSize="2xl"
                  fontWeight="600"
                  color={
                    i === 2
                      ? left < 0n
                        ? "var(--mf-loss)"
                        : "var(--mf-gain)"
                      : "inherit"
                  }
                >
                  {formatMoney(decimal(value), w.currency)}
                </Text>
              </Box>
            ))}
          </Flex>
        </>
      ) : (
        <Text color="var(--mf-muted)" mb="24px">
          Set your first {w.currency} limit for {w.month}. Pick a category to
          compare posted spending with your target.
        </Text>
      )}
      {limits.map((b) => (
        <Box key={b.id} mb="24px">
          <Flex justify="space-between">
            <Text>{w.categoryName(b.category_id)}</Text>
            <Text>
              {formatMoney(b.spent, b.currency)} /{" "}
              {formatMoney(b.amount, b.currency)}
            </Text>
          </Flex>
          <Progress
            aria-label={
              w.categoryName(b.category_id) + " spending against budget"
            }
            mt="12px"
            borderRadius="8px"
            colorScheme={
              Number(b.spent) > Number(b.amount) ? "red" : "brandScheme"
            }
            value={
              Number(b.amount) > 0
                ? Math.max(
                    0,
                    Math.min(100, (Number(b.spent) / Number(b.amount)) * 100),
                  )
                : 0
            }
          />
        </Box>
      ))}
      <Box
        as="form"
        aria-label="Save budget"
        onSubmit={(e: React.FormEvent<HTMLFormElement>) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget as HTMLFormElement);
          w.action(async () => {
            await api("budgets", "POST", {
              categoryId: d.get("categoryId"),
              month: w.month,
              currency: w.currency,
              amount: d.get("amount"),
            });
          }, "Budget saved.");
        }}
      >
        <Flex gap="20px" wrap="wrap">
          <FormControl maxW="300px">
            <FormLabel>Category</FormLabel>
            <Select name="categoryId" required>
              {w.categories
                .filter((c) => !["income", "transfer"].includes(c.id))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </Select>
          </FormControl>
          <FormControl maxW="240px">
            <FormLabel>Monthly amount</FormLabel>
            <Input
              name="amount"
              aria-label="Monthly amount"
              placeholder="250.00"
              inputMode="decimal"
              required
              pattern="[0-9]+(\.[0-9]{1,2})?"
            />
          </FormControl>
        </Flex>
        <Button
          mt="20px"
          colorScheme="brandScheme"
          type="submit"
          isLoading={w.busy}
          loadingText="Saving…"
          isDisabled={w.busy}
        >
          Save budget for {w.month}
        </Button>
      </Box>
    </Card>
  );
}
