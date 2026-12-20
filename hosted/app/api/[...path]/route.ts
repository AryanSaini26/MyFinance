import { bankService } from "@/lib/bank-service";
import { archived } from "@/lib/archive-store";
import { market } from "@/lib/quotes";
import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { route } from "@/lib/backend";
export const dynamic = "force-dynamic";
async function handle(req: Request) {
  if (req.method === "GET" && new URL(req.url).pathname === "/api/market")
    return archived(new URL(req.url), env.DB, () =>
      market(new URL(req.url), env),
    );
  const user = await getChatGPTUser();
  if (new URL(req.url).pathname === "/api/bank")
    return bankService(
      req,
      env,
      user?.userId ?? req.headers.get("oai-authenticated-user-id"),
    );
  return route(
    req,
    env.DB,
    user?.userId ?? req.headers.get("oai-authenticated-user-id"),
  );
}
export const GET = handle,
  POST = handle,
  PATCH = handle,
  DELETE = handle;
