"""Independent guest-mode tests. The request handler serves only fixtures."""
from pathlib import Path
exec(Path("scripts/account-ui.py").read_text().split("with sync_playwright()")[0])

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    for width in [390,1440,320,768]:
        page=browser.new_page(viewport={"width":width,"height":844 if width<=390 else 900},
            reduced_motion="reduce" if width<400 else "no-preference")
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.add_init_script("window.WebSocket=class {constructor(){throw Error()}}")
        page.set_default_timeout(6000)
        def simulate(request):
            if request.request.url.endswith("/api/practice-health"):
                request.fulfill(json={"routes":[],"at":int(time.time()*1000),"watch":{"status":"healthy"}})
            else: serve(request)
        page.route("**/*",simulate)
        def fit(where):
            assert not errors, errors
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"),(width,where)
            if width in (390,1440):page.screenshot(path="/tmp/new-mf-"+where+str(width)+".png")
        def click(k): page.locator("#"+k).click()
        def fill(k,value): page.locator("#"+k).fill(str(value))
        def contains(k,txt):
            page.locator("#"+k).filter(has_text=txt).first.wait_for()
        page.goto(base+"/myfinance/")
        contains("cashReadout","C$130")
        fit("overview")
        click("latePay")
        contains("cashReadout","C$15")
        assert "May 15" in page.locator("#cashReadout").inner_text()
        fit("late")
        click("onTime")
        click("extraCost")
        page.locator("#costForm button").first.click()
        contains("cashReadout","C$120")
        click("undoExtra")
        for interval in (60,90,30):
            page.locator(f'[data-span="{interval}"]').click()
            assert page.locator("#allDays .cash-row").count()==interval
        fit("surprise")
        page.goto(base+"/myfinance/#budget/2027-01")
        click("tryLate")
        contains("cashReadout","C$15")
        click("tryLate")
        fill("income",3500);fill("goal",600)
        page.locator("#plan button").click()
        page.locator("#editFlow summary").click()
        fill("cf-opening",1000);fill("cf-pay",1750);fill("cf-payday","2027-01-08")
        page.select_option("#cf-every","14")
        fill("cf-rent",1200)
        fill("cf-transfer","100");fill("cf-target","200")
        fit("schedule")
        page.locator("#flowForm [data-write]").click()
        contains("cashReadout","C$200")
        page.locator('[data-span="60"]').click()
        contains("cf-summary","Feb 28")
        fit("calendar")
        with page.expect_download() as capture:click("budgetCSV")
        data=capture.value.path().read_text()
        assert "payday,,2027-01-08,14" in data
        click("overview");contains("cashReadout","C$200")
        click("performance");contains("panel","ready to invest")
        click("markets")
        page.locator("#plot svg").wait_for()
        fit("market")
        page.locator(".thesis summary").click()
        fill("thesis","Compare <cash> & holding")
        fill("qty","0.01")
        click("reviewOrder");click("confirm")
        contains("feedback","filled")
        click("performance")
        contains("returns","$0.47")
        contains("originalReason","<cash>")
        assert page.locator("#originalReason cash").count()==0
        fit("returns")
        fill("reflection","Spread and fees matter.")
        click("budget");click("close")
        assert page.input_value("#reflection")=="Spread and fees matter."
        page.locator("#journalForm button").click()
        contains("feedback","Journal saved")
        click("markets");click("performance")
        assert page.input_value("#reflection")=="Spread and fees matter."
        page.locator("#point").press("Home")
        contains("pointLabel","10,000")
        fit("again")
        print("Passed cash scenarios, save, export, trade, returns and notes:",width,flush=True)
        page.close()
    browser.close()
