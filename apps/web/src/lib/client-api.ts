export class RequestError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function api<T = unknown>(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const deadline = AbortSignal.timeout(method === "GET" ? 18000 : 45000);
  const combined = signal ? AbortSignal.any([deadline, signal]) : deadline;
  const retry =
    method === "GET"
      ? "Try again."
      : "Check the latest saved data before retrying.";
  try {
    const response = await fetch("/api/" + path, {
      signal: combined,
      method,
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
    const data = (await response.json().catch(() => {
      throw new RequestError(
        "Could not read the server response. " + retry,
        response.status,
      );
    })) as T & { error?: { message?: string } };
    if (!response.ok)
      throw new RequestError(
        data?.error?.message || "Request failed. " + retry,
        response.status,
      );
    return data;
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (deadline.aborted)
      throw new RequestError("Request timed out. " + retry, 408);
    if (error instanceof RequestError) throw error;
    throw new RequestError("Connection interrupted. " + retry, 0);
  }
}
