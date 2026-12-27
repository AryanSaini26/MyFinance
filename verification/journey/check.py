"""Anonymous production journey. No storage state, cookies, screenshots or user input."""
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
import json
import math
import os
import re
import time

HOSTS = {"myfinance.aryansaini.dev": "/", "aryansaini.dev": "/myfinance/"}
WINDOW = 28


def elapsed(start):
    return round((time.monotonic() - start) * 1000)


def journey(page, url, result, production=True):
    start = time.monotonic()
    result["stage"] = "load"
    page.goto(url + "#reconcile", wait_until="domcontentloaded", timeout=20000)
    page.wait_for_selector("#rcBoth")
    result["first_view_ms"] = elapsed(start)
    if production:
        assert page.locator('script[src*="guest-app.mjs?v="]').count() == 1
        assert page.url.split("#")[0] == url
    result["stage"] = "gap"
    assert page.inner_text(".rc-outcome strong") == "C$50.00"
    assert "2027-05-05" in page.inner_text("#rcBoth")
    # Main can merge before the staged website is published. The scheduled
    # measurement always requires the new controls, as do manual checks.
    if os.getenv("GITHUB_EVENT_NAME") != "push" or page.locator("#rcUndo").count():
        result["stage"] = "review"
        page.click('[data-reason="delay"]')
        assert "Posting delay" in page.inner_text(".rc-review p")
        page.click("#rcUndo")
        assert "Awaiting review" in page.inner_text(".rc-review p")
        result["review"] = True
    result["stage"] = "plan"
    for selector in ["#budget", "#tryPlan", "#plan [data-write]", ".statement > summary", "#cashCSV"]:
        page.click(selector)
    assert page.inner_text("#available") == "$2,900.00"
    assert page.inner_text("#postCSV") == "Add 3 · $30.00"
    result["stage"] = "post"
    page.click("#postCSV")
    assert page.inner_text("#available") == "$2,870.00"
    assert page.locator("[data-remove]").count() == 3
    result["stage"] = "undo"
    page.click(".statement > summary")
    page.click("#undoCSV")
    assert page.inner_text("#available") == "$2,900.00"
    assert page.locator("[data-remove]").count() == 0
    result["journey_ms"] = elapsed(start)
    result["stage"] = "complete"


def probe(browser, host, path):
    origin = "https://" + host
    result = {"host": host, "market": "unknown", "stage": "browser"}
    ctx = browser.new_context(reduced_motion="reduce", service_workers="block")
    try:
        page = ctx.new_page()
        page.set_default_timeout(9000)
        # Stop unexpected writes, including any accidental authenticated mutation.
        writes = []

        def readonly(route):
            if route.request.method not in ("GET", "HEAD", "OPTIONS"):
                if route.request.url.startswith(origin + "/api/practice/"):
                    writes.append(True)
                route.abort()
            else:
                route.continue_()

        page.route("**/*", readonly)
        journey(page, origin + path, result)
        result["stage"] = "health"
        health = ctx.request.get(origin + "/api/practice-health", timeout=10000).json()
        assert health["store"] == "reachable" and health["replayOK"]
        assert re.fullmatch("[0-9a-f]{40}", health["revision"])
        result["revision"] = health["revision"]
        result["stage"] = "guest-isolation"
        assert not writes
        result["stage"] = "complete"
    except Exception as e:
        result["failure"] = type(e).__name__
    try:
        response = ctx.request.get(origin + "/api/markets/BTC/book", timeout=10000)
        if response.ok:
            book = response.json()
            fresh = -3000 <= time.time()*1000 - book["at"] <= 20000
            result["market"] = "ok" if fresh and book["symbol"] == "BTC" and 0 < book["bid"] < book["ask"] else "invalid"
        elif response.headers.get("x-market-reason") in {"throttled", "upstream", "provider"}:
            result["market"] = "provider"
        elif response.headers.get("x-market-reason") in {"timeout", "network", "deadline"}:
            result["market"] = "transport"
        else:
            result["market"] = "http-error"
    except Exception:
        result["market"] = "unavailable"
    finally:
        ctx.close()
    print(json.dumps(result), flush=True)
    return result


def window(history, day, rows):
    cutoff = str(day - timedelta(days=WINDOW - 1))
    dates = {d: v for d, v in history.get("dates", {}).items() if cutoff <= d <= str(day)}
    # The first scheduled observation owns the day, including failures.
    dates.setdefault(str(day), rows)
    return {"since": max(cutoff, history.get("since", str(day))), "dates": dates}


def percentile(rows, field, p):
    values = sorted(x[field] for x in rows if field in x)
    return str(values[math.ceil(len(values)*p)-1]) if values else "—"


def summary(data, today):
    expected = 1 + (today - date.fromisoformat(data["since"])).days
    lines = ["## MyFinance · trailing 28 UTC days", "",
             f"Tracking from {data['since']} through {today}. {expected} daily slots per host so far.", "",
             "|Host|Successful / eligible|Missing|First view p95 ms|Journey p50 / p95 ms|Market failures (provider flagged)|",
             "|---|---:|---:|---:|---:|---:|"]
    for host in HOSTS:
        rows = [r for day in data["dates"].values() for r in day if r["host"] == host]
        ok = [x for x in rows if x["stage"] == "complete"]
        failed = [x for x in rows if x["market"] != "ok"]
        provider = sum(x["market"] == "provider" for x in rows)
        lines.append(f"|{host}|{len(ok)} / {len(rows)}|{expected-len(rows)}|{percentile(rows,'first_view_ms',.95)}|"
                     f"{percentile(ok,'journey_ms',.5)} / {percentile(ok,'journey_ms',.95)}|{len(failed)} ({provider})|")
    return "\n".join(lines + ["", "First view includes a fresh browser context and bundle load. Host cold starts are unknown.",
        "Journey timing includes loading and undo. Market results are independent. No private or sleeping service is probed.",
        "Missing slots have no outcome. These samples do not measure continuous uptime."])


if __name__ == "__main__":
    from playwright.sync_api import sync_playwright
    today = datetime.now(timezone.utc).date()
    previous = Path("history/journey.json")
    history = json.loads(previous.read_text()) if previous.exists() else {}
    scheduled = os.environ.get("GITHUB_EVENT_NAME") == "schedule"
    if scheduled and str(today) in history.get("dates", {}):
        print("Daily sample already recorded.")
        raise SystemExit(0)
    with sync_playwright() as pw, pw.chromium.launch() as browser:
        rows = [probe(browser, host, path) for host, path in HOSTS.items()]
    # Release checks are separate from scheduled evidence and never overwrite it.
    data = window(history, today, rows) if scheduled else {}
    report = summary(data, today) if scheduled else "## Release check · excluded from the scheduled series"
    if scheduled:
        Path("journey.json").write_text(json.dumps(data, separators=(",", ":")))
    with open(os.environ.get("GITHUB_STEP_SUMMARY", os.devnull), "a") as out:
        print(report, file=out)
        for row in rows:
            print(f"\n{row['host']} · {row['stage']} · market {row['market']} · {row.get('journey_ms','—')} ms", file=out)
    print(report)
    if any(x["stage"] != "complete" for x in rows):
        raise SystemExit("Guest journey failed")
    if any(x["market"] != "ok" for x in rows):
        print("::warning::Separate market check degraded")
