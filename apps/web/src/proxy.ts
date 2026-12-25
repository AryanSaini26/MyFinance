import { NextResponse, type NextRequest } from "next/server";

// Forward the same per-response policy to the Next renderer and to the browser.
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(
    crypto.getRandomValues(new Uint8Array(18)),
  ).toString("base64");
  const policy = [
    "default-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    `script-src 'self' 'nonce-${nonce}' https://cdn.plaid.com/link/v2/stable/link-initialize.js` +
      (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""),
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob:",
    "connect-src 'self' https://sandbox.plaid.com https://api.gold-api.com https://api.twelvedata.com https://data.alpaca.markets https://paper-api.alpaca.markets https://www.alphavantage.co https://www.bankofcanada.ca wss://stream.data.alpaca.markets wss://ws.kraken.com",
    "frame-src 'self' https://cdn.plaid.com https://www.tradingview-widget.com https://www.tradingview.com",
  ].join("; ");
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  if (process.env.COOKIE_SECURE !== "false")
    response.headers.set("Strict-Transport-Security", "max-age=31536000");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
