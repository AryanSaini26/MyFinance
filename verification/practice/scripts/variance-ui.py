"""No account, external network or persistent storage required."""
from pathlib import Path
exec(Path("scripts/studio-ui.py").read_text().split("\nwith sync_playwright() as pw:")[0])

month="2027-05"
def check(browser,width,theme):
    page=browser.new_page(viewport={"width":width,"height":880},color_scheme=theme,reduced_motion="reduce")
    page.set_default_timeout(5000)
    page.add_init_script("window.WebSocket=class {constructor(){throw Error()} }")
    errors=[]
    page.on("pageerror", lambda e:errors.append(str(e)))
    page.on("request",lambda r:errors.append(r.method) if r.method!="GET" else None)
    page.route("**/*",fixtures)
    def fits():
        assert not errors, errors
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"),width
        assert page.locator("#variance").evaluate("el => [...el.querySelectorAll('div')].every(x => x.scrollWidth<=x.clientWidth+1)")
    click, fill, text=page.click, page.fill, page.inner_text
    def review():
        page.locator("#variance summary").press("Enter")
        page.wait_for_selector(".vf-body>*")
    fetched = []
    page.on("request", lambda req: fetched.append(req.url) if req.url.split("?")[0].endswith("variance.mjs") else None)
    page.goto(base+"/myfinance/#activity/sample")
    page.wait_for_selector("#variance summary")
    assert not fetched, "The closed comparison must render without fetching the deferred panel"
    review()
    assert len(fetched) == 1
    assert "C$8 more" in text(".vf-delta") and "2 days" in text(".vf-delta")
    assert "C$32" in text(".vf-result")
    click("[data-decision=same]")
    assert "C$112" in text(".vf-result") and "C$32" not in text(".vf-result")
    fits()
    click("[data-decision=undo]")
    assert "C$32" in text(".vf-result") and page.is_disabled("[data-decision=undo]")
    click("[data-decision=separate]")
    assert "C$80" in text(".vf-result") and "C$32" in text(".vf-result")
    click("[data-decision=same]")
    click("[data-decision=undo]")
    assert page.locator("[data-decision=separate]").get_attribute("aria-pressed")=="true"
    assert "C$32" in text(".vf-result")
    assert text("#sampleTotals strong")=="C$130"
    page.goto(base+"/myfinance/#budget/"+month)
    fill("#income","200")
    fill("#cap4","80")
    click("#plan [data-write]")
    review()
    assert "C$80" in text(".vf-scope") and not page.locator("[data-decision]").count()
    fits()
    click(".vf-body button")
    assert page.locator("#billAmount:focus").count()==1
    page.select_option("#billKind",label="Bills")
    fill("#billAmount","80")
    fill("#due",month+"-14")
    click("#billForm [data-write]")
    # A statement match has proof and can reopen the reservation on undo.
    original=page.locator("[data-pay]").get_attribute("data-pay")
    click(".statement summary")
    page.wait_for_selector("#chooseCSV:enabled")
    page.set_input_files("#statementFile",{"name":"sample.csv","mimeType":"text/csv",
      "buffer":f"Date,Amount,Category\n{month}-12,-80,Bills".encode()})
    page.select_option(".review-choice select", original)
    click("#postCSV")
    review()
    assert "Same amount" in text(".vf-receipt") and "2 days earlier" in text(".vf-receipt")
    assert "C$120" in text(".vf-receipt") and not page.locator("[data-pay]").count()
    click(".statement summary")
    click("#undoCSV")
    assert page.locator("[data-pay]").get_attribute("data-pay")==original and not page.locator("[data-remove]").count()
    page.select_option("#kind",label="Bills")
    fill("#amount","88")
    fill("#day",month+"-16")
    click("#add [data-write]")
    click("#activity")
    page.wait_for_selector("#activityKind")
    review()
    page.select_option(".vf-scope select",label="Bills")
    assert "−C$88" in text(".vf-scope")
    page.select_option("[name=vfBill]","0")
    page.select_option("[name=vfExpense]","0")
    assert "C$32" in text(".vf-result") and "cash calendar" in text(".vf-result")
    click("[data-decision=same]")
    assert "C$112" in text(".vf-result") and "C$32" not in text(".vf-result")
    fits()
    click("[data-decision=undo]")
    assert "C$32" in text(".vf-result")
    click("#budget")
    page.wait_for_selector("#available")
    assert text("#available")=="$32.00"
    assert page.locator("[data-remove]").evaluate("el => getComputedStyle(el.closest('.row')).contentVisibility === 'visible'")
    click("[data-remove]")
    click("#confirm")
    click("#editFlow summary")
    fill("#cf-opening","85")
    fill("#cf-pay","0")
    click("#flowForm [data-write]")
    click("[data-pay]")
    fill("[name=paymentDate]",month+"-16")
    click("#confirm")
    click("[data-adjust=expense]")
    fill("#amount","88")
    click("#add [data-write]")
    review()
    assert "C$8 more" in text(".vf-delta") and "2 days" in text(".vf-delta")
    assert "C$5 on May 14" in text(".vf-baseline") and "No shortfall" in text(".vf-baseline")
    assert "−C$3" in text(".vf-impact") and "May 16" in text(".vf-impact")
    assert text("#available")=="$112.00" and page.locator("[data-remove]").count()==1
    assert not page.locator("[data-decision]").count()
    fits()
    page.close()
    print("Forecast vs actual, decision undo, corrected payment and low",width,theme,flush=True)

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for width,theme in [(320,"light"),(390,"dark"),(768,"light"),(1440,"dark")]:
        check(browser,width,theme)
    browser.close()
