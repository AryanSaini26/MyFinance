"""Check competing rows on the local guest UI using only fictional CSVs."""
from pathlib import Path

exec(Path("scripts/account-ui.py").read_text().split("with sync_playwright()")[0])

def check(browser, width):
    p = browser.new_page(viewport=dict(width=width, height=844 if width < 500 else 900),
                         reduced_motion="reduce", locale="en-CA")
    p.set_default_timeout(6000)
    errors, requests = [], []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("request", lambda r: requests.append((r.method, r.url, r.post_data)))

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

    p.set_input_files("#rcFile","../examples/boundary/statement.csv")
    p.locator("#rcCompare > summary").press("Enter")
    p.set_input_files("#rcLedger","../examples/boundary/ledger.csv")
    p.locator("#rcConfirm").press("Enter")
    if not p.locator("#lagDays").is_visible():
        p.locator(".rc-window > summary").click()
    p.select_option("#lagDays","3")
    for line in ["51","52"]:
        p.select_option("#lagLine",line)
        assert "Possible ledger line 51. This row can also stay unpaired." in p.inner_text("#lagOptions")
    p.select_option("#lagSide","ledger")
    p.select_option("#lagLine","51")
    assert "Possible statement lines 51, 52" in p.inner_text("#lagOptions")
    fits("boundary")
    assert not [r for r in requests if r[0]!="GET"]
    print(width,p.inner_text("#lagResult")[:95],p.inner_text("#lagOptions")[:75])
    p.close()

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for size in (390, 1440, 320, 768):
        check(browser, size)
    browser.close()
