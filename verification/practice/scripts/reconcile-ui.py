"""Exercise the local statement check and its budget disclosure with synthetic bank data."""
import json
from workspace_nav import navigate
from pathlib import Path

exec(Path("scripts/account-ui.py").read_text().split("with sync_playwright()")[0])

account = "SyntheticAcct784231"
merchant = "FictionalShop513628"
filename = "PrivatePractice7913.csv"
mixed = f"""Date,Account Number,Description,Amount,Balance,Currency,Status
2027-05-01,{account},{merchant},50.00,150.00,CAD,posted
2027-05-02,{account},TRANSFER_OUT,-25.50,124.50,CAD,completed
2027-05-03,{account},{merchant},-999.23,,CAD,pending
2027-05-04,{account},{merchant},-10.30,49.70,USD,posted
2027-05-05,{account},{merchant},5.55,55.25,USD,cleared"""


def check(browser, width):
    p = browser.new_page(viewport=dict(width=width, height=844 if width < 500 else 900),
                         reduced_motion="reduce", locale="en-CA")
    p.set_default_timeout(6000)
    errors, requests, downloads = [], [], []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("request", lambda r: requests.append((r.method, r.url, r.post_data)))
    p.on("download", lambda d: downloads.append(d.suggested_filename))

    def fixture(route):
        if route.request.url.endswith("/api/practice-health"):
            now = int(time.time() * 1000)
            route.fulfill(json=dict(routes=[], at=now, watch=dict(status="healthy", beat=now)))
        else:
            serve(route)

    p.route("**/*", fixture)
    p.add_init_script("window.WebSocket=class {constructor(){throw Error()} }")
    p.goto(base + "/myfinance/#reconcile")
    p.wait_for_selector("#rcDownload")
    p.evaluate("document.fonts.ready")

    def fits(label):
        assert not errors, errors
        assert p.evaluate("""() => document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll('.rc-line, .rc-outcome, .rc dl, .rc-sheet, .rc-toolbar, .rc-inputs input')]
            .every(el => el.scrollWidth <= el.clientWidth + 1)"""), (width, label)

    def outcome(state, phrase):
        p.locator(f'.rc-answers[data-state="{state}"]').wait_for()
        assert phrase in p.inner_text(".rc-answers"), (width, state, p.inner_text(".rc-answers"))
        fits(state)

    def storage():
        return (p.context.storage_state(indexed_db=True), p.evaluate("JSON.stringify(sessionStorage)"))

    def report(currency):
        with p.expect_download() as result:
            p.press("#rcDownload", "Enter")
        assert result.value.suggested_filename == f"MyFinance-check-{currency}.json"
        raw = result.value.path().read_text()
        assert all(s not in raw for s in (merchant, account, filename, "TRANSFER_OUT", "999.23", "99923"))
        data = json.loads(raw)
        assert data["schema"] == "myfinance.statement.v1" and data["amounts"] == "integer cents"
        assert data["currency"] == currency and "trace" not in data
        assert data["scope"] == "statement-only"
        assert not set(data).intersection({"ledger","evidence","decisions","amountPairs","account"})
        assert "statement only" in p.inner_text("#rcDownload").lower()
        assert all(set(day) <= {"date", "count", "credits", "debits", "net", "balance"} for day in data["daily"])
        return data

    def upload(source, bad=None):
        previous = p.query_selector("#rcDownload")
        with p.expect_file_chooser() as chooser:
            p.press("#rcChoose", "Enter")
        chooser.value.set_files(dict(name=filename, mimeType="text/csv", buffer=source.encode()))
        if bad:
            p.locator("#rcError").get_by_text(bad, exact=False).wait_for()
            assert p.locator("#rcDownload").count() == 1
            assert "Previous statement kept" in p.inner_text("#rcError")
        else:
            # The same ID is present before the async File.text() finishes.
            p.wait_for_function("old => !old.isConnected", arg=previous)
            p.wait_for_selector('#rcBook[aria-busy="false"] #rcDownload')
            assert not p.inner_text("#rcError")
            assert not p.locator('[data-case][aria-pressed="true"]').count()
        assert p.get_attribute("#rcBook", "aria-busy") == "false"
        assert not p.locator("#rcBook").evaluate("book => book.inert || book.hidden")
        assert p.input_value("#rcFile") == ""
        assert all(s not in p.inner_text("#desk") for s in (merchant, account, filename))
        fits("file")

    outcome("difference", "Row 3 is the first mismatch")
    assert p.inner_text(".rc-outcome strong") == "C$50.00"
    assert p.locator(".rc-break").count() == 1
    assert "1 date differs" in p.inner_text("#rcBoth") and "2027-05-05" in p.inner_text("#rcBoth")
    if width in (390, 1440) and os.getenv("RC_SHOTS"):
        p.evaluate("scrollTo(0,0)")
        p.screenshot(path=Path(os.environ["RC_SHOTS"]) / f"rc{width}.png", animations="disabled")
    p.press("#themeToggle", "Enter")
    outcome("difference", "Row 3 is the first mismatch")
    p.press('[data-case="complete"]', "Enter")
    outcome("balanced", "Balances agree")
    assert p.locator(".rc-break").count() == 0
    assert "Daily activity agrees" in p.inner_text("#rcBoth")
    p.press('[data-case="offset"]', "Space")
    outcome("difference", "ending totals agree")
    assert p.inner_text(".rc-outcome strong") == "C$0.00"
    assert p.locator(".rc-break").count() == 2
    assert "2 dates differ" in p.inner_text("#rcBoth")
    p.press('[data-reason="delay"]', "Enter")
    assert "1 unreviewed" in p.inner_text(".rc-review")
    p.press("#rcBoth .rc-nav button:last-child", "Enter")
    assert "2027-05-07" in p.inner_text("#rcBoth")
    p.press('[data-reason="correction"]', "Enter")
    p.press('[data-reason="correction"]', "Enter")
    assert "0 unreviewed" in p.inner_text(".rc-review")
    p.press("#rcBoth .rc-nav button:first-child", "Enter")
    p.press("#rcUndo", "Enter")
    assert "Awaiting review" in p.inner_text(".rc-review p")
    p.press("#rcBoth .rc-nav button:last-child", "Enter")
    assert "Correction needed" in p.inner_text(".rc-review p")
    p.press("#rcUndo", "Enter")
    assert "2 unreviewed" in p.inner_text(".rc-review")
    fits("compare two dates")
    p.press('[data-case="split"]', "Enter")
    outcome("balanced", "Balances agree")
    assert "1 date differs" in p.inner_text("#rcBoth")
    assert "C$12.50 twice" in p.inner_text("#rcBoth") and "2 unmatched" in p.inner_text("#rcBoth")
    p.evaluate("window.scrollTo(0,0)")
    p.wait_for_function("document.documentElement.scrollTop===0")
    top = p.locator("#rcVerdict").bounding_box()
    assert top["y"] >= 0 and top["y"] + top["height"] < p.viewport_size["height"] - 65
    assert top["y"] < p.locator(".rc-outcome").bounding_box()["y"]
    assert "C$0.00" in p.inner_text("#rcVerdict")
    assert p.locator("#rcChoose svg").bounding_box()["height"] < 30
    p.press('[data-reason="unresolved"]', "Enter")
    assert "1 unresolved" in p.inner_text(".rc-review span")
    p.press("#rcRevision", "Enter")
    assert "C$11 and C$14" in p.inner_text("#rcVerdict")
    assert "Reopened" in p.inner_text(".rc-review p")
    assert p.is_disabled("#rcUndo")
    p.press('[data-reason="correction"]', "Enter")
    p.press("#rcRevision", "Enter")
    assert "Unresolved" in p.inner_text(".rc-review p")
    p.press("#rcUndo", "Enter")
    assert "1 unreviewed" in p.inner_text(".rc-review span")
    p.press("#rcRevision", "Enter")
    assert "Correction needed" in p.inner_text(".rc-review p")
    fits("same daily totals")
    p.press("#rcOpen", "Tab")
    assert p.evaluate("document.activeElement.id") == "rcEnd"

    # No new HTTP request, storage entry or unsolicited download while processing files.
    before = storage()
    requests.clear()
    # Hold the file read open deterministically. A sample clicked while waiting
    # supersedes the file, and its controls must survive the stale completion.
    if width == 390:
        p.evaluate("""() => {
          const original = File.prototype.text;
          File.prototype.text = function() {
            File.prototype.text = original;
            return new Promise(resolve => {
              window.completeRead = () => resolve("Date,Amount\\n2027-05-03,77");
            });
          };
        }""")
        p.set_input_files("#rcFile", dict(name=filename, mimeType="text/csv", buffer=mixed.encode()))
        assert p.get_attribute("#rcBook", "aria-busy") == "true"
        assert p.locator("#rcBook").evaluate("book => book.inert && book.hidden")
        assert p.locator("#rcDownload").is_hidden()
        assert "Reading statement" in p.inner_text("#rcReading")
        p.press('[data-case="complete"]', "Enter")
        p.evaluate("() => { window.completeRead(); delete window.completeRead; }")
        outcome("balanced", "Balances agree")
        assert p.get_attribute('[data-case="complete"]', 'aria-pressed') == 'true'
        assert p.get_attribute("#rcBook", "aria-busy") == "false"
    upload(mixed)
    outcome("unverified", "Enter both balances")
    assert "2 posted · 1 pending" in p.inner_text(".rc-steps")
    p.fill("#rcOpen", "100")
    p.fill("#rcEnd", "124.50")
    outcome("balanced", "C$124.50")
    assert downloads == []
    p.press("#rcCompare > summary", "Enter")
    def pair(source):
        p.set_input_files("#rcLedger", dict(name=filename, mimeType="text/csv", buffer=source.encode()))
        assert p.input_value("#rcLedger") == ""
        p.wait_for_function("!document.getElementById('rcVerdict').textContent.includes('Checking ledger')")
    pair(mixed.replace("-25.50", "-25.51"))
    p.locator("#rcBoth").get_by_text("1 date differs", exact=False).wait_for()
    assert "2027-05-02" in p.inner_text("#rcBoth")
    assert merchant not in p.inner_text("#desk")
    cad = report("CAD")
    assert not cad["example"] and cad["credits"] == 5000 and cad["debits"] == 2550
    assert cad["net"] == 2450 and cad["pending"] == 1 and cad["checked"] == 2
    assert len(cad["daily"]) == 2 and cad["difference"] == 0
    p.select_option("#rcUnit", "USD")
    assert p.input_value("#rcOpen") == "" and p.input_value("#rcEnd") == ""
    assert "Daily activity agrees" in p.inner_text("#rcBoth")
    pair("Date,Amount\n2027-05-07,1.2345")
    p.locator("#rcBoth").get_by_text("amount on line 2", exact=False).wait_for()
    assert "Daily activity agrees" not in p.inner_text("#rcBoth")
    p.get_by_role("button",name="Return to previous ledger").click()
    assert "Daily activity agrees" in p.inner_text("#rcBoth")
    p.fill("#rcOpen", "60")
    p.fill("#rcEnd", "55.255")
    outcome("difference", "two decimal places")
    assert p.is_disabled("#rcDownload") and not p.locator(".rc-line").count()
    p.fill("#rcEnd", "55.25")
    outcome("balanced", "US$55.25")
    usd = report("USD")
    assert usd["debits"] == 1030 and usd["net"] == -475 and usd["pending"] == 0
    p.select_option("#rcUnit", "CAD")
    assert p.input_value("#rcOpen") == "100" and p.input_value("#rcEnd") == "124.50"
    outcome("balanced", "C$124.50")

    # Equal totals in unrelated accounts are not evidence of a match.
    pair(mixed.replace(account, "OtherAccount"))
    p.get_by_text("Different accounts", exact=True).wait_for()
    assert "Daily activity agrees" not in p.inner_text("#rcBoth")
    assert not p.locator("#rcConfirm").count()
    assert not p.locator("#rcUndo").count()
    assert "OtherAccount" not in p.inner_text("#desk")
    pair(mixed.replace(account, ""))
    p.locator("#rcConfirm").wait_for()
    assert "Daily activity agrees" not in p.inner_text("#rcBoth")
    p.press("#rcConfirm", "Enter")
    assert "Account confirmed manually" in p.inner_text("#rcBoth")
    assert "Daily activity agrees" in p.inner_text("#rcBoth")
    pair(mixed.replace(account, "****4231"))
    p.locator("#rcConfirm").wait_for()
    assert "Daily activity agrees" not in p.inner_text("#rcBoth")

    # A close-only mismatch and a row-only mismatch can both be reviewed.
    pair(mixed)
    p.get_by_text("Daily activity agrees", exact=True).wait_for()
    p.fill("#rcEnd", "124.51")
    assert "Balance needs review" in p.inner_text("#rcVerdict")
    p.press('[data-reason="correction"]', "Enter")
    assert "Correction needed" in p.inner_text(".rc-review p")
    p.fill("#rcEnd", "124.52")
    assert p.is_disabled("#rcUndo")
    p.fill("#rcEnd", "124.51")
    assert "Correction needed" in p.inner_text(".rc-review p")
    p.press("#rcUndo", "Enter")
    assert p.is_disabled("#rcUndo")
    p.fill("#rcEnd", "124.50")
    assert "Daily activity agrees" in p.inner_text("#rcBoth")
    upload(mixed.replace("150.00", "150.01"))
    p.fill("#rcOpen", "100")
    p.fill("#rcEnd", "124.50")
    assert "Running balance" in p.inner_text("#rcBoth")
    p.press('[data-reason="unresolved"]', "Enter")
    assert "1 unresolved" in p.inner_text(".rc-review span")

    # Equal totals with two changed amounts reopen only the affected date.
    def rows(payments):
        return "Date,Amount,Account ID\n" + "\n".join(
            f"2027-05-{day:02},{price},{account}" for day, price in payments)
    upload(rows([(2,-20),(3,-12.50),(3,-12.50)]))
    p.press("#rcCompare > summary", "Enter")
    pair(rows([(2,-30),(3,-5),(3,-20)]))
    p.get_by_text("2 dates differ", exact=True).wait_for()
    p.press('[data-reason="delay"]', "Enter")
    p.press("#rcBoth .rc-nav button:last-child", "Enter")
    p.press('[data-reason="correction"]', "Enter")
    pair(rows([(3,-20),(3,-5),(2,-30)]))
    p.get_by_text("2 dates differ", exact=True).wait_for()
    assert "Posting delay" in p.inner_text(".rc-review p")
    p.press("#rcBoth .rc-nav button:last-child", "Enter")
    assert "Correction needed" in p.inner_text(".rc-review p")
    pair(rows([(2,-30),(3,-11),(3,-14)]))
    p.get_by_text("2 dates differ", exact=True).wait_for()
    assert "Posting delay" in p.inner_text(".rc-review p")
    p.press("#rcBoth .rc-nav button:last-child", "Enter")
    assert "Reopened" in p.inner_text(".rc-review p")
    assert p.is_disabled("#rcUndo")
    fits("updated evidence")

    upload("Date,Amount\n", "No rows found")
    upload(mixed.replace(account, "OtherAccount", 1), "one account per file")
    upload(mixed.replace("CAD", "EUR", 1), "CAD or USD")
    upload("Date,Amount\n2027-05-08,3.141", "amount on line 2")
    upload("x" * 512001, "500 KB")
    upload("Date,Amount,Status\n2027-05-03,-11,pending")
    outcome("unverified", "no posted rows")
    assert p.is_disabled("#rcDownload")
    upload("Date,Amount\n2027-05-03,-11\n2027-05-03,25")
    p.fill("#rcOpen", "-14")
    p.fill("#rcEnd", "0")
    outcome("totals", "ambiguous")

    # Jump to the first mismatch even if it is beyond the first ten rows.
    upload("Date,Amount,Balance\n" + "\n".join(
        f"2027-05-{i:02},1,{i if i <= 10 else i - 1}" for i in range(1, 13)))
    p.fill("#rcOpen", "0")
    p.fill("#rcEnd", "11")
    outcome("difference", "Row 12 is the first mismatch")
    assert p.locator(".rc-line").count() == 2 and p.locator(".rc-break").count() == 1
    p.get_by_role("button", name="Previous", exact=True).press("Enter")
    assert p.locator(".rc-line").count() == 10 and not p.locator(".rc-break").count()
    p.get_by_role("button", name="Next", exact=True).press("Enter")
    assert p.get_by_role("button", name="Next", exact=True).is_disabled()
    assert storage() == before
    assert not requests, [(method, url.split("?")[0]) for method, url, _ in requests]
    assert downloads == ["MyFinance-check-CAD.json", "MyFinance-check-USD.json"]

    # The cash ledger includes transfers, while only purchases become expenses.
    p.click("#budget")
    p.click("#tryPlan")
    p.click("#plan [data-write]")
    p.click(".statement > summary")
    p.click("#cashCSV")
    assert p.inner_text("#available") == "$2,900.00"
    assert p.inner_text("#postCSV") == "Add 3 · $30.00"
    p.press(".rc-inline > summary", "Enter")
    assert p.input_value("#rcOpen") == "" and p.input_value("#rcEnd") == ""
    p.fill("#rcOpen", "100")
    p.fill("#rcEnd", "25")
    outcome("balanced", "C$75.00")
    p.set_input_files("#statementFile",dict(name=filename, mimeType="text/csv", buffer=b"Date,Amount\n2027-05-07,1.2345"))
    p.get_by_text("Previous preview kept.",exact=False).wait_for()
    assert p.input_value("#rcEnd") == "25" and p.inner_text("#postCSV") == "Add 3 · $30.00"
    assert p.is_disabled("#csvRate")
    outcome("balanced", "C$75.00")
    assert p.locator(".rc-line").count() == 4 and p.inner_text("#available") == "$2,900.00"
    p.click("#postCSV")
    assert p.inner_text("#available") == "$2,870.00"
    p.click(".statement > summary")
    p.click("#undoCSV")
    assert p.inner_text("#available") == "$2,900.00"
    navigate(p,"reconcile",key=True)
    outcome("difference", "Row 3 is the first mismatch")
    assert p.input_value("#rcOpen") == "1000.00"
    assert p.locator('[data-case="missing"][aria-pressed="true"]').count() == 1
    p.close()
    print(width, "statement checks passed", flush=True)


def optional_failure(browser):
    p = browser.new_page()
    p.set_default_timeout(6000)
    p.route("**/*", serve)
    p.route("**/myfinance/{guest-,}reconcile.mjs*", lambda r: r.abort())
    p.goto(base + "/myfinance/#budget")
    p.click("#tryPlan")
    p.click("#plan [data-write]")
    p.click(".statement > summary")
    p.click("#cashCSV")
    p.get_by_text("Balance check unavailable", exact=False).wait_for()
    p.click("#postCSV")
    assert p.inner_text("#available") == "$2,870.00"
    p.click(".statement > summary")
    p.click("#undoCSV")
    assert p.inner_text("#available") == "$2,900.00"
    p.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for size in (390, 1440, 320, 768):
        check(browser, size)
    optional_failure(browser)
    browser.close()
