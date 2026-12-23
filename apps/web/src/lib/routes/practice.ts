import { books, preparePractice } from "../practice";
import { json, ok } from "./shared";
import { db } from "../db";
export async function practice(req: Request, path: string[], user: string) {
  if (path.length !== 2 || path[0] !== "practice" || !books.includes(path[1]))
    return;
  const book = path[1];
  const current = (
    await db().query(
      "SELECT version, payload FROM practice_history WHERE user_id=$1 AND book=$2",
      [user, book],
    )
  ).rows[0];
  const version = current?.version ?? 0,
    rows = JSON.parse(current?.payload ?? "[]");
  if (req.method === "GET") return ok({ version, rows });
  if (req.method !== "POST") return;
  const data = preparePractice(book, await json(req, 600000), version, rows);
  if (data === "invalid") return ok({ error: "Invalid history" }, 400);
  if (data === "same") return ok({ version });
  const stale = () => ok({ error: "Newer or divergent history" }, 409);
  if (data === "conflict") return stale();
  const saved = await db().query(
    version
      ? "UPDATE practice_history SET payload=$3, version=version+1,updated_at=now() WHERE user_id=$1 AND book=$2 AND version=$4"
      : "INSERT INTO practice_history(user_id,book,payload,version) VALUES ($1,$2,$3,1) ON CONFLICT DO NOTHING",
    [user, book, JSON.stringify(data), ...(version ? [version] : [])],
  );
  return saved.rowCount === 1 ? ok({ version: version + 1 }) : stale();
}
