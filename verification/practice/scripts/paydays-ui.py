"""Guest-only payday and cost-carryover journeys, with network fixtures."""
from pathlib import Path
exec(Path("scripts/studio-ui.py").read_text().split("\nwith sync_playwright() as pw:")[0])

def check(browser, w, h, theme):
    p = browser.new_page(viewport=dict(width=w, height=h), locale="en-CA",
                         color_scheme=theme, reduced_motion="reduce")
    p.add_init_script("window.WebSocket=class {constructor(){throw Error()}}")
    p.route("**/*",fixtures)
    errors = []
    p.on("pageerror",lambda e:errors.append(str(e)))
    p.set_default_timeout(7000)
    click, text = p.click, p.inner_text

    def fit():
        assert not errors, errors
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert p.locator(".flow-top,#payView,.day-inspect").evaluate_all(
            "els=>els.every(e=>e.scrollWidth<=e.clientWidth+1)")

    p.goto(base+"/myfinance/#overview")
    p.wait_for_selector("#traceDay")
    p.evaluate("document.fonts.ready")
    def check_fold():
        bottom, edge = p.evaluate("""() => [document.querySelector("#traceDay").getBoundingClientRect().bottom,
            innerWidth <= 880 ? document.querySelector("header nav").getBoundingClientRect().top : innerHeight]""")
        assert bottom <= edge, (w,bottom,edge)
    check_fold()
    if w == 320:
        fallback = p.add_style_tag(content="* {font-family: 'DejaVu Sans', sans-serif !important}")
        check_fold()
        fit()
        fallback.evaluate("el=>el.remove()")
    fit()
    if w == 320:
        click("#compactView")
        assert p.is_visible("#allocation")
        click("#compactView")
    click("#showPaydays")
    p.wait_for_selector("#delayDays")
    assert "C$1,620" in text("#payResult") and "C$140" in text("#payResult")
    assert p.is_hidden("#cashPlot")
    assert p.locator(".delay-steps > i").count() == 15
    assert p.locator("#showPaydays").get_attribute("aria-pressed")=="true"
    fit()
    p.press("#delayDays","Home")
    assert p.is_disabled("#lessDelay")
    click("#moreDelay")
    assert "1 day late" in text("#delayName") and "May 15" in text("#delayName")
    assert text("#payResult").count("2,935") == 2
    click("#showChart")
    assert "C$2,935" in text("#vista")
    click("#showPaydays")
    click("#applyDelay")
    assert "−C$15" in text("#vista") and text("#latePay")=="1 day late"
    assert p.locator("#latePay:focus").count()==1
    click("#budget")
    assert p.input_value("#sampleEdit select") == "1"
    assert "C$15 short" in text("#payStatus")
    click("#compareTiming")
    assert "1 day late" in text("#delayName")
    click("#showChart")
    click("#onTime")
    click('[data-span="90"]')
    click("#extraCost")
    p.fill('#costForm [name=when]',"2027-07-03")
    p.fill('#costForm [name=surprise]',"374.29")
    click("#costForm button:first-of-type")
    combined = text("#vista strong")
    click('[data-span="30"]')
    assert "C$374.29" in text("#pendingCost") and "C$2,935" in text("#vista")
    click("#showCalendar")
    p.get_by_text("Applying a new cost",exact=False).wait_for()
    click("#showPaydays")
    assert "C$2,935" in text("#payResult")
    click("#showChart")
    click("#activity")
    p.wait_for_selector("#sampleTotals")
    click("#overview")
    click('[data-span="90"]')
    assert text("#vista strong") == combined
    assert p.input_value("#costForm [name=when]") == "2027-07-03"
    assert p.is_hidden("#pendingCost") and "374.29" in text("#delta")
    click('[data-span="30"]')
    click("#undoExtra")
    click('[data-span="90"]')
    assert "374.29" not in text("#delta") and text("#vista strong") != combined
    fit()
    p.goto(base+"/myfinance/#overview/compare")
    p.wait_for_selector("#delayDays")
    p.press("#delayDays","End")
    assert p.is_disabled("#moreDelay")
    fit()
    p.close()

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for w,h,theme in [(320,667,"light"),(390,844,"dark"),(1366,768,"light")]:
        check(b,w,h,theme)
    b.close()
