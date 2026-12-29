"""Club handoff, local imports and order exposure without sending any data."""
import json
from pathlib import Path
exec(Path("scripts/studio-ui.py").read_text().split("\nwith sync_playwright() as pw:")[0])


def visit(browser, width, scheme):
    p = browser.new_page(
        viewport={"width": width, "height": 864}, color_scheme=scheme,
        reduced_motion="reduce", has_touch=width < 600)
    p.set_default_timeout(12000)
    errors, writes = [], []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("request", lambda r: writes.append(r.url) if r.method != "GET" or "TestClub" in r.url else None)
    p.route("**/*", fixtures)
    p.add_init_script("window.WebSocket=class {constructor(){throw Error()} }")
    p.goto(base+"/myfinance/#reconcile/club")
    p.wait_for_selector("#cvAnswer")
    p.wait_for_function("!!document.querySelector('#closeStyle').sheet")
    p.evaluate("document.fonts.ready")
    baseline = p.context.storage_state()
    def check(state, text):
        assert not errors, errors
        assert p.locator("#cvAnswer").get_attribute("data-state")==state, p.inner_text(".cv")
        assert text in p.inner_text(".cv"), p.inner_text(".cv")
        fits()

    def fits():
        assert p.evaluate("""() => document.documentElement.scrollWidth<=innerWidth &&
          [...document.querySelectorAll('.cv :is(button,select,summary,nav,h2,h3,section,label)')]
            .filter(e=>e.clientWidth).every(e=>e.scrollWidth<=e.clientWidth+1)"""), (width,p.inner_text(".cv"))

    check("depends","C$960")
    assert "C$1,040" in p.inner_text("#cvAnswer")
    p.press('[data-reference="ANY"]', "Enter")
    check("fits","Which claim did D1 settle?")
    p.press('[data-reference="B"]', "Enter")
    check("fits","Paid claim B")
    assert "Unpaid in this example · A" in p.inner_text(".cv")
    p.press("#cvUndo","Enter")
    check("depends","C$40 short")
    p.press('[data-reference="NONE"]',"Enter")
    check("short","C$960")
    p.click("#cvWorkshop")
    check("depends","What did P2 pay for?")
    p.press('[data-reference="E"]',"Enter")
    check("fits","C$1,079.50")
    p.click("#cvEdit")
    assert p.evaluate("document.activeElement.id")=="cvPosted"
    fits()
    with p.expect_download() as download:
        p.press("#cvTemplate","Enter")
    template=download.value.path().read_text()
    assert len(template.splitlines())==4
    csv=template.replace(",Club,",",TestClub,").replace(",80,",",79.99,")
    csv+="debit,D2,TestClub,CAD,2027-04-08,79.99,\n"*2
    p.set_input_files("#cvFile",dict(name="example.csv",mimeType="text/csv",buffer=csv.encode()))
    p.wait_for_function("document.querySelector('#cvCsv').value.includes('TestClub')")
    assert p.is_disabled("#cvSave")
    p.fill("#cvPosted","1110.00")
    p.fill("#cvProposed","1000")
    p.click("#cvForm [type=submit]")
    check("unknown","Confirm the posted balance")
    p.click("#cvEdit")
    p.select_option("#cvScope","complete")
    p.click("#cvForm [type=submit]")
    check("depends","1 repeat skipped")
    assert "C$950.02" in p.inner_text("#cvAnswer")
    p.press("#cvBooks summary","Enter")
    p.select_option('[data-match="D1"]',"A")
    check("fits","C$1,030.01")
    p.select_option('[data-match="D2"]',"A")
    check("unknown","Conflicting payments")
    assert p.is_disabled("#cvSave")
    p.select_option('[data-match="D1"]',"")
    check("depends","C$950.02")
    p.select_option('[data-match="D1"]',"B")
    with p.expect_download() as download:
        p.press("#cvSave","Enter")
    handoff=download.value.path().read_bytes()
    parsed=json.loads(handoff)
    assert sorted(parsed)==["csv","posted","proposed","schema","scope"]
    assert "79.99,B" in parsed["csv"]
    p.reload()
    p.wait_for_selector("#cvAnswer")
    check("depends","Fictional example")
    p.set_input_files("#cvJson",dict(name="review.json",mimeType="application/json",buffer=handoff))
    p.wait_for_function("document.querySelector('#cvLabel').innerText.includes('Opened handoff')")
    check("fits","C$1,030.01")
    p.set_input_files("#cvJson",dict(name="review.json",mimeType="application/json",
        buffer=json.dumps({**parsed,"status":"fits"}).encode()))
    p.wait_for_function("document.querySelector('#cvHandoffStatus').innerText.includes('unchanged')")
    check("fits","C$1,030.01")
    p.click("#cvEdit")
    p.click("#cvRaw summary")
    p.fill("#cvCsv",csv.replace("TestClub","<b>injected</b>"))
    p.click("#cvForm [type=submit]")
    assert not p.is_visible("#cvAnswer") and p.is_disabled("#cvSave")
    assert "short codes" in p.inner_text("#cvInputError")
    p.click("#cvFresh")
    p.fill("#cvPosted","400.00")
    p.fill("#cvProposed","360")
    p.fill('[data-kind="claim"] [data-date]',"2027-04-06")
    p.fill('[data-kind="claim"] [data-amount]',"50")
    p.click("#cvAddDebit")
    p.fill('[data-kind="debit"] [data-date]',"2027-04-07")
    p.fill('[data-kind="debit"] [data-amount]',"50")
    p.select_option("#cvScope","complete")
    p.click("#cvForm [type=submit]")
    check("depends","C$350")
    p.click("#cvEdit")
    p.click('[data-kind="debit"] button')
    p.select_option("#cvScope","complete")
    p.click("#cvForm [type=submit]")
    check("short","C$350")
    p.click("#cvReset")
    p.press('.cv-nav a[href="#reconcile/exposure"]',"Enter")
    p.wait_for_selector("#cvExposure")
    assert "40 to 100 shares" in p.inner_text("#cvExposure")
    fits()
    p.press("#cvFinal","Enter")
    assert "65 shares" in p.inner_text("#cvExposure")
    assert "missing 25" in p.inner_text("#cvExposure")
    assert p.input_value("#cvBooked")=="40"
    p.press("#cvFill","Enter")
    assert p.input_value("#cvBooked")=="65"
    assert "Executions reconciled" in p.inner_text("#cvExposure")
    p.click("#cvPendingAgain")
    assert "65 to 100" in p.inner_text("#cvExposure")
    p.fill("#cvCancelled","36")
    assert "exceed the order" in p.inner_text("#cvExposure")
    p.check("#cvCorrection")
    assert "full account history" in p.inner_text("#cvExposure")
    p.click("#cvAgain")
    p.fill("#cvSize","131")
    p.fill("#cvBooked","12")
    p.fill("#cvCancelled","51")
    assert "missing 68" in p.inner_text("#cvExposure")
    fits()
    assert not errors and not writes,(errors,writes)
    assert p.context.storage_state()==baseline
    p.close()
    print("Club close, CSV, handoff and order exposure passed",width,scheme,flush=True)

with sync_playwright() as pw:
    name=os.environ.get("CLOSE_BROWSER","chromium")
    browser=getattr(pw,name).launch(executable_path=os.getenv("CHROMIUM_PATH") if name=="chromium" else os.getenv("CLOSE_BROWSER_PATH"))
    for width,theme in ((320,"light"),(390,"dark"),(768,"light"),(1440,"dark")):
        visit(browser,width,theme)
    browser.close()
