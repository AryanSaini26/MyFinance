"""Check day selection, receipt arithmetic and moving a single hypothetical cost."""
from pathlib import Path
exec(Path("scripts/studio-ui.py").read_text().split("\nwith sync_playwright() as pw:")[0])

def check(browser, width, theme):
    page = browser.new_page(viewport={"width":width, "height":844}, color_scheme=theme,
                            locale="en-CA", reduced_motion="reduce", has_touch=width<500)
    errors = []
    page.on("pageerror", lambda e:errors.append(str(e)))
    page.add_init_script('window.WebSocket=class {constructor(){throw Error()}}')
    page.route("**/*", fixtures)
    page.set_default_timeout(7000)
    click, text = page.click, page.inner_text
    def fit():
        assert not errors, errors
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert page.locator("#dayPanel,.day-inspect,#costForm").evaluate_all(
            "xs=>xs.every(x=>x.scrollWidth<=x.clientWidth+1)")
    page.goto(base+"/myfinance/#overview")
    page.wait_for_selector("#traceDay")
    if width == 390:
        assert page.evaluate("""() => document.querySelector("#traceDay").getBoundingClientRect().bottom
            < document.querySelector("header nav").getBoundingClientRect().top""")
    page.press("#traceDay","Enter")
    page.wait_for_selector(".trace-nav")
    assert "May 8" in text(".trace-nav") and "C$130 available" in text(".trace-room")
    assert "C$275" in text(".trace-rows") and "−C$145" in text(".trace-entry")
    page.press(".trace-nav button:last-child","Enter")
    assert "May 14" in text(".trace-nav") and "C$130" in text(".trace-min")
    assert "low C$130" in text("#dailyValue")
    assert "C$1,750" in text(".trace-close") and "C$130 available" in text(".trace-room")
    assert page.input_value("#inspectDay") == "13"
    assert "Paycheque" in text("#timeline [data-day]")
    fit()
    page.press("#inspectDay","ArrowRight")
    assert "C$1,460 available" in text(".trace-room")
    assert "May 15" in text("#timeline [data-day]")
    page.press("#inspectDay","End")
    assert "No cash movements" in text(".trace-rows")
    assert page.get_attribute(".trace-nav button:last-child","aria-disabled") == "true"
    page.press(".trace-nav button:first-child","Enter")
    assert "May 29" in text(".trace-nav")
    for length in (90,30):
        click(f"[data-span='{length}']")
        page.wait_for_selector(".trace-nav")
        assert "May 29" in text(".trace-nav")
    click("#extraCost")
    click("#costForm button")
    page.wait_for_selector("#moveCost")
    assert "−C$120" in text("#cashReadout")
    assert "May 15" in text("#moveCost") and "May 15" in text(".trace-room")
    fit()
    page.fill("#costForm [name=surprise]", "12000")
    assert page.is_hidden("#moveCost") and page.is_disabled(".trace-room button")
    page.press("#inspectDay","ArrowRight")
    assert page.is_disabled(".trace-room button")
    page.fill("#costForm [name=surprise]", "250")
    click("#costForm button")
    click("#moveCost")
    page.wait_for_selector(".trace-rows")
    assert page.is_hidden("#moveCost")
    assert page.input_value("#costForm [name=when]") == "2027-05-15"
    assert "C$2,685" in text("#vista") and text(".trace-rows").count("−C$250")==1
    assert "C$1,210 more" in text(".trace-room")
    assert "C$130" in text("#cashReadout")
    page.press("#inspectDay","End")
    page.press(".trace-room button","Enter")
    page.wait_for_selector("#calCost:focus")
    assert page.locator("td[aria-selected=true] [data-cal-day='2027-05-30']").count() == 1
    click("#showChart")
    click("#undoExtra")
    click("#latePay")
    page.wait_for_selector(".trace-rows")
    assert "C$15" in text(".trace-room")
    assert "Try" not in text(".trace-room button")
    click(".trace-room button")
    page.wait_for_selector("#calCost")
    assert page.is_hidden("#dayPanel")
    click("#showChart")
    click("#traceDay")
    assert page.is_hidden("#dayPanel")
    click("#activity")
    click("#sampleList a[data-day='20']")
    page.wait_for_selector(".trace-nav")
    assert "May 21" in text(".trace-nav") and "Paycheque" in text(".trace-rows")
    assert page.locator("#inspectDay:focus").count()==1
    fit()
    page.goto(base+"/myfinance/#overview/day")
    page.wait_for_selector("#dayPanel .trace-nav")
    assert page.get_attribute("#traceDay", "aria-expanded") == "true"
    fit()
    page.close()

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for w, theme in [(320,"light"), (390,"dark"), (768,"dark"), (1024,"light"), (1440,"light")]:
        check(b, w, theme)
    b.close()
print("Forecast detail and purchase timing checks passed at five widths")
