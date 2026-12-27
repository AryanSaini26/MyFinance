"use client";
import { useState } from "react";
import {
  Box,
  Button,
  Flex,
  FormControl,
  FormLabel,
  Grid,
  Icon,
  Input,
  Select,
  Table,
  Tbody,
  Td,
  Text,
  Th,
  Thead,
  Tr,
} from "@chakra-ui/react";
import { UploadCloud } from "lucide-react";
import Card from "../components/card/Card";
import { api } from "@/lib/client-api";
import { useWorkspace, formatMoney } from "./context";
import AccountCheck from "./account-check";
export default function Transactions() {
  const w = useWorkspace(),
    [file, setFile] = useState<File | null>(null),
    [key, setKey] = useState(() => crypto.randomUUID());
  const [pair, link] = useState<string>("");
  const manual = w.accounts.filter((a) => !a.item_id && a.active);
  return (
    <Grid
      templateColumns={{
        base: "minmax(0, 1fr)",
        xl: "minmax(0, 2fr) minmax(300px, 1fr)",
      }}
      gap="20px"
      maxW="100%"
    >
      <Box gridColumn="1 / -1" minW="0">
        <AccountCheck />
      </Box>
      <Box minW="0">
        <Card direction="column" w="100%" px="0px" overflowX="auto">
          <Flex px="25px" justify="space-between" mb="20px" align="center">
            <Text fontSize="22px" fontWeight="700" lineHeight="100%">
              Account activity
            </Text>
          </Flex>
          {pair && (
            <Flex px="25px" gap="12px" align="center" wrap="wrap">
              <Text>
                Select the opposite entry in another account. Linked entries are
                excluded from cash flow.
              </Text>
              <Button size="sm" onClick={() => link("")}>
                Cancel match
              </Button>
            </Flex>
          )}
          <Flex px="25px" gap="12px" mb="20px" wrap="wrap" className="filters">
            <FormControl flex="1" minW="138px">
              <FormLabel>Account</FormLabel>
              <Select
                aria-label="Account filter"
                value={w.accountFilter}
                onChange={(e) => w.setAccountFilter(e.target.value)}
              >
                <option value="">All accounts</option>
                {w.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </FormControl>
            <FormControl flex="1" minW="138px">
              <FormLabel>Category</FormLabel>
              <Select
                aria-label="Category filter"
                value={w.categoryFilter}
                onChange={(e) => w.setCategoryFilter(e.target.value)}
              >
                <option value="">All categories</option>
                {w.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </FormControl>
          </Flex>
          <Table className="mf-table" variant="simple" mb="24px">
            <Thead>
              <Tr>
                {["Description", "Date", "Amount", "Category"].map((h) => (
                  <Th
                    key={h}
                    pe="10px"
                    borderColor="var(--mf-line)"
                    fontSize={{ base: "10px", lg: "12px" }}
                    color="var(--mf-muted)"
                  >
                    {h}
                  </Th>
                ))}
              </Tr>
            </Thead>
            <Tbody>
              {w.entries.map((t) => (
                <Tr key={t.id}>
                  <Td borderColor="transparent">
                    <Text fontSize="sm" fontWeight="700" color="inherit">
                      {t.description}
                    </Text>
                    <Text fontSize="xs" color="var(--mf-muted)">
                      {t.source}
                      {t.pending ? " · pending" : ""}
                      {t.category_override_id
                        ? " · manual category"
                        : " · predicted"}
                    </Text>
                    {t.transfer_pair !== undefined &&
                      !t.pending &&
                      (t.transfer_pair ? (
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() =>
                            w.action(async () => {
                              await api(
                                "transactions/pairs/" + t.transfer_pair,
                                "DELETE",
                              );
                            }, "Transfer unlinked")
                          }
                        >
                          Undo transfer
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          size="xs"
                          isDisabled={w.busy || t.id === pair}
                          onClick={() => {
                            if (!pair) return link(t.id);
                            void w.action(async () => {
                              await api("transactions/pairs", "POST", {
                                first: pair,
                                second: t.id,
                              });
                              link("");
                            }, "Transfer linked");
                          }}
                        >
                          {!pair
                            ? "Match transfer"
                            : t.id === pair
                              ? "Selected"
                              : "Link opposite entry"}
                        </Button>
                      ))}
                  </Td>
                  <Td
                    borderColor="transparent"
                    color="inherit"
                    fontSize="sm"
                    whiteSpace="nowrap"
                  >
                    {t.date}
                  </Td>
                  <Td
                    borderColor="transparent"
                    color={Number(t.amount) >= 0 ? "var(--mf-gain)" : "inherit"}
                    fontSize="sm"
                    whiteSpace="nowrap"
                  >
                    {formatMoney(t.amount, t.currency)}
                  </Td>
                  <Td borderColor="transparent">
                    <Select
                      aria-label={"Category for " + t.description}
                      size="sm"
                      minW="0"
                      color="inherit"
                      value={t.category_override_id ?? ""}
                      isDisabled={w.busy}
                      onChange={(e) =>
                        w.action(async () => {
                          await api("transactions/" + t.id, "PATCH", {
                            categoryId: e.target.value || null,
                          });
                        })
                      }
                    >
                      <option value="">
                        {w.categoryName(t.predicted_category_id)} · Auto
                      </option>
                      {w.categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </Select>
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
          {!w.entries.length && (
            <Text py="30px" textAlign="center" color="var(--mf-muted)">
              No transactions match these filters.
            </Text>
          )}
          <Flex px="25px" align="center" justify="flex-end" gap="12px">
            <Button
              size="sm"
              isDisabled={w.busy || w.offset === 0}
              onClick={() => w.setOffset(Math.max(0, w.offset - 50))}
            >
              Previous
            </Button>
            <Text fontSize="sm">Page {w.offset / 50 + 1}</Text>
            <Button
              size="sm"
              isDisabled={w.busy || w.entries.length < 50}
              onClick={() => w.setOffset(w.offset + 50)}
            >
              Next
            </Button>
          </Flex>
        </Card>
      </Box>
      <Box>
        <Card
          mb="20px"
          align="center"
          p="20px"
          aria-label="Upload Bank Statement"
          role="region"
        >
          <Flex direction="column" w="100%">
            <h2>Import transactions</h2>
            <Text color="var(--mf-muted)" fontSize="sm" mt="1" mb="4">
              This sends the CSV to your server and adds rows to a manual
              account.
            </Text>
            <Flex
              position="relative"
              align="center"
              justify="center"
              bg="var(--mf-raised)"
              border="1px dashed"
              borderColor="var(--mf-line)"
              borderRadius="16px"
              w="100%"
              minH="124px"
              mb="16px"
              cursor="pointer"
            >
              <Input
                type="file"
                aria-label="CSV file"
                accept=".csv,text/csv"
                position="absolute"
                inset="0"
                h="100%"
                w="100%"
                opacity="0"
                cursor="pointer"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              <Box textAlign="center" pointerEvents="none">
                <Icon
                  as={UploadCloud}
                  w="24px"
                  h="24px"
                  color="var(--mf-action)"
                />
                <Text fontSize="md" fontWeight="600" mb="4px">
                  Choose a CSV
                </Text>
                <Text fontSize="sm" color="var(--mf-muted)">
                  Up to 1 MB · 1,000 rows
                </Text>
              </Box>
            </Flex>
            <Flex direction="column">
              <Text fontSize="xs" color="var(--mf-muted)" mb="12px">
                Use columns date, description, amount and external_id in that
                order.
              </Text>
              <FormControl>
                <FormLabel>Import account</FormLabel>
                <Select id="import-account" aria-label="Import account">
                  {manual.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} · {a.currency}
                    </option>
                  ))}
                </Select>
              </FormControl>
              {file && (
                <>
                  <Text my="12px" fontSize="sm">
                    {file.name}
                  </Text>
                  <Button
                    className="mf-solid"
                    colorScheme="blue"
                    isDisabled={w.busy}
                    onClick={() =>
                      w.action(async () => {
                        if (file.size > 1_000_000)
                          throw new Error("CSV must be at most 1 MB");
                        const accountId = (
                          document.getElementById(
                            "import-account",
                          ) as HTMLSelectElement
                        ).value;
                        const r = await api<{
                          inserted: number;
                          duplicates: number;
                        }>("imports/csv", "POST", {
                          accountId,
                          csv: await file.text(),
                        });
                        setFile(null);
                        w.setCategoryFilter("");
                        return void r;
                      }, "CSV imported. Repeated external IDs are skipped.")
                    }
                  >
                    Submit
                  </Button>
                </>
              )}
            </Flex>
          </Flex>
        </Card>
        <Card aria-label="Add a transaction" role="region">
          <Text fontSize="22px" fontWeight="700" mb="20px">
            Add a transaction
          </Text>
          <Box
            as="form"
            onSubmit={(e: React.FormEvent<HTMLFormElement>) => {
              e.preventDefault();
              const form = e.currentTarget as HTMLFormElement,
                d = new FormData(form);
              w.action(async () => {
                await api("transactions", "POST", {
                  accountId: d.get("accountId"),
                  description: d.get("description"),
                  amount: d.get("amount"),
                  date: d.get("date"),
                  idempotencyKey: key,
                });
                setKey(crypto.randomUUID());
                form.reset();
              }, "Transaction added.");
            }}
          >
            <FormControl mb="16px">
              <FormLabel>Manual account</FormLabel>
              <Select name="accountId" required>
                {manual.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} · {a.currency}
                  </option>
                ))}
              </Select>
            </FormControl>
            <FormControl mb="16px">
              <FormLabel>Description</FormLabel>
              <Input
                name="description"
                aria-label="Description"
                maxLength={300}
                required
              />
            </FormControl>
            <Flex gap="12px" mb="16px" wrap="wrap">
              <FormControl>
                <FormLabel>Amount</FormLabel>
                <Input
                  name="amount"
                  aria-label="Amount"
                  placeholder="-12.50"
                  inputMode="decimal"
                  pattern="-?[0-9]+(\.[0-9]{1,2})?"
                  required
                />
              </FormControl>
              <FormControl>
                <FormLabel>Date</FormLabel>
                <Input
                  type="date"
                  name="date"
                  aria-label="Date"
                  defaultValue={new Date().toISOString().slice(0, 10)}
                  required
                />
              </FormControl>
            </Flex>
            <Button type="submit" isDisabled={w.busy}>
              Save transaction
            </Button>
          </Box>
        </Card>
      </Box>
    </Grid>
  );
}
