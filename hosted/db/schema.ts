import {
  sqliteTable,
  text,
  integer,
  primaryKey,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
export const versions = sqliteTable(
  "versions",
  {
    owner: text().notNull(),
    currency: text().notNull(),
    revision: integer().notNull(),
    request: text().notNull(),
    payload: text().notNull(),
    result: text().notNull(),
    created: text().notNull(),
    archived: integer().notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.owner, t.currency, t.revision] }),
    uniqueIndex("unique_request").on(t.owner, t.currency, t.request),
  ],
);
export const records = sqliteTable(
  "records",
  {
    owner: text().notNull(),
    currency: text().notNull(),
    kind: text().notNull(),
    version: integer().notNull(),
    data: text().notNull(),
    created: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.owner, t.currency, t.kind] })],
);
