"""Exercise the forecast calendar in the guest workspace using only local fixtures."""
from pathlib import Path
exec(Path("scripts/studio-ui.py").read_text().split("\nwith sync_playwright() as pw:")[0])

def check(browser,width,theme):
    page=browser.new_page(viewport={"width":width,"height":850},color_scheme=theme,reduced_motion="reduce")
    page.set_default_timeout(5000)
    errors=[]
    page.add_init_script("window.WebSocket=class {constructor(){throw Error()} }")
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.route("**/*",fixtures)
    click,fill,text,value=page.click,page.fill,page.inner_text,page.input_value
    def fits():
        assert not errors, errors
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"),width
        assert page.locator("#calendarView").evaluate("el=>el.scrollWidth<=el.clientWidth+1")
        assert page.locator("#calDays [tabindex='0']").count()==1
        assert page.locator("#calDays td[aria-selected=true]").count()==1
    def select(date):
        click("[data-cal-day='"+date+"']")
    def active(date):
        page.wait_for_selector("[aria-selected=true] [data-cal-day='"+date+"']")
    page.goto(base+"/myfinance/#overview/calendar")
    page.wait_for_selector("#calCost")
    assert page.locator("#cashPlot").is_hidden()
    assert page.locator("#showCalendar").get_attribute("aria-pressed")=="true"
    assert value("#calCost")=="250"
    select("2027-05-14")
    assert value("#inspectDay")=="13" and "Paycheque" in text("#timeline [data-day]")
    assert text("#calRoom")=="C$130" and "May 15" in text("#calNext")
    assert "C$120" in text("#calOutcome") and "paycheque" in text("#calOutcome")
    fits()
    click("#calNext")
    active("2027-05-15")
    assert value("#inspectDay")=="14" and not page.locator("#timeline [data-day]").count()
    assert text("#calRoom")=="C$1,460" and "C$1,210" in text("#calOutcome")
    assert "May 22" in text("#calOutcome")
    assert page.locator("#calDays [tabindex='0']:focus").count()==1
    click("#calApply")
    assert page.locator("#calendarView").is_hidden()
    assert value("#costForm [name=when]")=="2027-05-15"
    assert value("#costForm [name=surprise]")=="250" and value("#inspectDay")=="14"
    assert text("#vista strong")=="C$2,685"
    click("#showCalendar")
    active("2027-05-15")
    assert text("#calRoom")=="C$1,460"
    for bad in ["","0","-1","0.001","10000001"]:
        fill("#calCost",bad)
        assert page.locator("#calApply").is_hidden() and page.locator("#calNext").is_hidden()
    fill("#calCost","2935.01")
    assert "No later date" in text("#calOutcome")
    fill("#calCost","130.01")
    page.locator("[tabindex='0'][data-cal-day]").press("ArrowLeft")
    active("2027-05-14")
    assert "C$0.01" in text("#calOutcome")
    fill("#calCost","130")
    click("#calApply")
    assert text("#vista strong")=="C$2,805" # replaces the first cost
    assert text("#cashReadout strong")=="C$0"
    click("#undoExtra")
    click("#cashBuffer")
    fill("#bufferForm input","100")
    click("#bufferForm button:first-of-type")
    click("#showCalendar")
    select("2027-05-14")
    assert text("#calRoom")=="C$30"
    fill("#calCost","30.01")
    assert "C$0.01" in text("#calOutcome")
    click('[data-span="90"]')
    page.wait_for_selector("#calNextMonth")
    active("2027-05-14")
    assert value("#calCost")=="30.01"
    page.locator("[tabindex='0'][data-cal-day]").press("PageDown")
    active("2027-06-14")
    page.keyboard.press("ArrowUp")
    active("2027-06-07")
    click("#calNextMonth")
    active("2027-07-07")
    page.keyboard.press("Control+End")
    active("2027-07-29")
    assert page.is_disabled("#calNextMonth")
    fits()
    page.keyboard.press("Control+Home")
    active("2027-05-01")
    click("#showChart")
    click("#cashBuffer")
    click("#clearBuffer")
    click("#latePay")
    click("#showCalendar")
    select("2027-05-22")
    assert "May 15" in text("#calOutcome") and "already falls below" in text("#calOutcome")
    assert "Preview" in text("#calApply") and page.locator("#calOutcome .gain").count()==0
    fits()
    # A chart that skips an unfunded savings transfer must not inflate
    # the spending room shown in the purchase calendar.
    page.goto(base+"/myfinance/#budget/2028-02")
    fill("#income","3500")
    click("#plan button")
    click("#editFlow summary")
    fill("#cf-opening","100")
    fill("#cf-pay","0")
    fill("#cf-transfer","200")
    click("#flowForm [data-write]")
    page.select_option("#fundingMode","skip")
    click("#showCalendar")
    select("2028-02-29")
    assert text("#calRoom")=="C$0" and "transfers" in text("#calendarView")
    assert page.locator("#calDays [data-fits]").count()==0
    fits()
    page.close()
    print("Calendar, cents, direct route, keyboard navigation, apply, replace and prior gap",width,theme,flush=True)

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for w,theme in [(320,"light"),(390,"dark"),(768,"light"),(1440,"dark")]:
        check(browser,w,theme)
    browser.close()
