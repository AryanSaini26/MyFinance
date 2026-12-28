"""Exercise review, undo and confirmed forecast amounts without a bank account."""
from pathlib import Path
exec(Path("scripts/studio-ui.py").read_text().split("\nwith sync_playwright() as pw:")[0])

def check(browser,width,theme):
    page=browser.new_page(viewport={"width":width,"height":844},color_scheme=theme,
                          reduced_motion="reduce",has_touch=width<=400)
    page.set_default_timeout(6500)
    page.add_init_script("window.WebSocket=class {constructor(){throw Error()} }")
    errors=[]
    page.on("pageerror", lambda e:errors.append(str(e)))
    page.on("request",lambda r:errors.append(r.method) if r.method!="GET" else None)
    page.route("**/*",fixtures)
    click, text = page.click, page.inner_text
    def fit():
        assert not errors,errors
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert page.evaluate("""() => [...document.querySelectorAll('#billLink button,.week-bars,#compactView')].every(el=>el.scrollWidth<=el.clientWidth+2)""")
    page.goto(base+"/myfinance/#overview/compact")
    page.wait_for_selector(".flow-over.slim")
    click("#compactView")
    assert page.is_visible("#cf-summary")
    click(".link-bill")
    page.wait_for_selector("#billLink details[open]")
    assert "C$2,935" in text("#sampleTotals") and "C$2,855" in text(".br-baseline")
    assert "+C$8" in text('[data-bill=linked]') and "+C$88" in text('[data-bill=separate]')
    fit()
    click("[data-bill=linked]")
    assert "C$2,847" in text("#sampleTotals")
    assert text("#sampleList").count("Bills expense")==1 and "Bills due" not in text("#sampleList")
    click("#billLink a")
    assert "2,847" in text("#vista")
    click("[data-span='90']")
    click("#activity")
    page.wait_for_selector(".week-bars")
    assert page.locator(".week-bars button").count()==13
    assert page.locator(".week-bars button").evaluate_all("els=>els.every(el=>el.clientWidth>=43)")
    assert text("#sampleList").count("Bills due")==2
    fit()
    click("#billLink summary")
    click("#undoBill")
    assert "Bills expense" not in text("#sampleList") and text("#sampleList").count("Bills due")==3
    page.locator("[data-bill=separate]").press("Enter")
    assert text("#sampleList").count("Bills due")==3 and text("#sampleList").count("Bills expense")==1
    click("#clearBill")
    assert "Bills" not in text("#sampleList")
    click('[data-charge="50"]')
    click('[data-bill=partial]')
    assert "C$30 still due" in text("#billLink")
    assert text("#sampleList").count("Bills due")==3 and text("#sampleList").count("Bills expense")==1
    fit()
    click("#billLink a")
    assert "C$30 due" in text(".link-bill")
    click(".link-bill")
    click("#undoBill")
    assert "Bills expense" not in text("#sampleList")
    click("[data-bill=linked]")
    assert text("#sampleList").count("Bills due")==2
    click("#clearBill")
    page.goto(base+"/myfinance/#budget/2027-05")
    page.fill("#income","200")
    click("#plan [data-write]")
    click("#dueList summary")
    page.select_option("#billKind",label="Bills")
    page.fill("#billAmount","80")
    page.fill("#due","2027-05-14")
    click("#billForm [data-write]")
    identifier=page.locator("[data-pay]").get_attribute("data-pay")
    def upload(cost):
        click(".statement summary")
        page.wait_for_selector("#chooseCSV:enabled")
        page.set_input_files("#statementFile",dict(name="guest.csv",mimeType="text/csv",buffer=(
            "Account ID,Transaction ID,Date,Amount,Category,Merchant\n"+
            "".join(f"one,{m},2027-0{m}-14,-80,Bills,Mobile\n" for m in (2,3,4))+
            f"one,stable,2027-05-16,-{cost},Bills,Mobile").encode()))
        page.wait_for_selector(".csv-item")
    # An ordinary purchase, outside the date, price and category windows.
    click(".statement summary")
    page.wait_for_selector("#chooseCSV:enabled")
    page.set_input_files("#statementFile",dict(name="check.csv",mimeType="text/csv",
        buffer=b"Date,Amount,Category\n2027-05-27,-50,Dining"))
    page.wait_for_selector(".find-bill")
    assert not page.is_disabled("#postCSV") and page.locator(".bill-evidence").count()==0
    click(".find-bill")
    assert page.is_disabled("#postCSV")
    due = page.locator('select[aria-label^="Reserved bill"]')
    how = page.locator('select[aria-label^="Payment type"]')
    due.select_option("0")
    assert page.is_disabled("#postCSV")
    how.select_option("full")
    assert "C$150.00" in text(".bill-finder") and page.is_disabled("#postCSV")
    click(".bill-finder input")
    how.select_option("partial")
    assert "Available stays at C$120.00" in text(".bill-finder")
    assert page.is_disabled("#postCSV") and not page.is_checked(".bill-finder input")
    click(".find-bill")
    assert not page.is_disabled("#postCSV")
    click(".find-bill")
    due.select_option("0")
    how.select_option("partial")
    click(".bill-finder input")
    assert page.locator(".bill-finder").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    fit()
    click("#postCSV")
    page.wait_for_selector("[data-remove]")
    assert "$120.00" in text("#available")
    click(".statement summary")
    page.wait_for_selector("#csvReceipt")
    assert "C$30.00 still reserved" in text("#csvReceipt"),text("#csvReceipt")
    click("#undoCSV")
    page.wait_for_selector("[data-pay]")
    assert page.get_attribute("[data-pay]","data-pay")==identifier
    assert page.locator("[data-remove]").count()==0
    upload(88)
    assert "3 monthly payments" in text(".csv-item")
    assert "C$8.00 more · 2 days late" in text(".bill-evidence")
    assert "entire C$80.00 reservation" in text(".bill-evidence")
    assert not page.input_value(".review-choice select") and page.is_disabled("#postCSV")
    assert page.get_attribute(".review-choice select","aria-describedby")==page.get_attribute(".bill-evidence","id")
    click(".csv-item details summary")
    page.wait_for_selector(".csv-item details p")
    assert "C$112" in text(".csv-item details") and "C$32" in text(".csv-item details"),text(".csv-item details")
    page.select_option(".review-choice select",identifier)
    click("#postCSV")
    page.wait_for_selector("[data-remove]")
    upload(88)
    assert "Already posted" in text(".csv-item") and page.is_disabled("#postCSV")
    click("#cancelCSV")
    click(".statement summary")
    upload(89)
    assert "Bank correction" in text(".csv-item")
    assert page.locator(".bill-evidence").count()==0
    page.select_option(".review-choice select",identifier)
    assert page.is_disabled("#postCSV")
    page.select_option("[aria-label='Reason for row 5']",index=1)
    click("#postCSV")
    assert page.locator("[data-remove]").count()==1
    click(".statement summary")
    click("#undoCSV")
    assert page.locator("[data-remove]").count()==1 and "88" in text("#panel")
    fit()
    page.close()

def cross_month(browser,width,theme):
    p=browser.new_page(viewport={"width":width,"height":844},color_scheme=theme,
                       reduced_motion="reduce",has_touch=width<500)
    p.set_default_timeout(5500)
    p.add_init_script("window.WebSocket=class {constructor(){throw Error()} }")
    errors=[]
    p.on("pageerror",lambda e:errors.append(str(e)))
    p.on("request",lambda r:errors.append(r.method) if r.method!="GET" else None)
    p.route("**/*",fixtures)
    use=p.tap if width<500 else p.click
    text=p.inner_text
    def month(m,create=False):
        p.goto(base+"/myfinance/#budget/2027-"+m)
        if create:
            p.wait_for_selector("#income")
            p.fill("#income","200")
            use("#plan [data-write]")
        p.wait_for_selector(".balance-card")
    def panel():
        if not p.locator(".statement").evaluate("el=>el.open"):
            use(".statement summary")
        p.wait_for_selector("#chooseCSV:enabled")
    def load(*charges):
        panel()
        rows=["Account ID,Transaction ID,Date,Amount,Category"]
        rows.extend(f"fictional-account,fictional-ref-{ref},2027-{day},-{amount},Bills"
                    for ref,day,amount in charges)
        p.set_input_files("#statementFile",dict(name="sample.csv",mimeType="text/csv",
                          buffer="\n".join(rows).encode()))
        p.wait_for_selector(".csv-item")
    def fits():
        assert not errors,errors
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert "fictional-" not in text(".statement")
        assert not p.evaluate("JSON.stringify(localStorage).includes('fictional-')")
    month("05",True)
    use("#dueList summary")
    p.select_option("#billKind",label="Bills")
    p.fill("#billAmount","80")
    p.fill("#due","2027-05-31")
    use("#billForm [data-write]")
    bill=p.get_attribute("[data-pay]","data-pay")
    due=("same","05-31",80)
    load(("unrelated","05-10",80),due)
    assert p.locator(".review-choice select").count()==2
    assert p.locator("[name=decision2] option").filter(has_text="May 31").count()==0
    assert p.locator(".bill-dates").count()==1
    p.select_option("[name=decision2]","skip")
    p.select_option("[name=decision3]",bill)
    use("#postCSV")
    p.wait_for_selector("[data-remove]")
    month("06",True)
    load(("same","06-02",84))
    assert "Bank correction" in text(".csv-item") and "2027-05-31" in text(".csv-item")
    p.select_option(".review-choice select",bill)
    assert p.is_disabled("#postCSV")
    p.select_option("[aria-label='Reason for row 2']",index=1)
    assert "Across months, outflows up C$4.00" in text("#csvImpact")
    assert "C$116.00" in text("#csvImpact") and "C$200.00" in text("#csvImpact")
    fits()
    use("#postCSV")
    p.wait_for_selector("[data-remove]")
    panel()
    assert "Across months, outflows up C$4.00" in text("#csvReceipt")
    use("#undoCSV")
    assert p.locator("[data-remove]").count()==0 and "$200.00" in text("#available")
    month("05")
    p.wait_for_selector("[data-remove]")
    assert p.locator("[data-remove]").count()==1 and "$120.00" in text("#available")
    load(due)
    assert "Already posted" in text(".csv-item") and p.is_disabled("#postCSV")
    fits()
    p.close()

def manual_bill_dates(browser,width,theme):
    p=browser.new_page(viewport={"width":width,"height":844},color_scheme=theme,
                       reduced_motion="reduce",has_touch=width<500)
    p.set_default_timeout(5500)
    p.add_init_script("window.WebSocket=class {constructor(){throw Error()} }")
    errors=[]
    p.on("pageerror",lambda e:errors.append(str(e)))
    p.on("request",lambda r:errors.append(r.method) if r.method!="GET" else None)
    p.route("**/*",fixtures)
    use=p.tap if width<500 else p.click
    def fits():
        assert not errors,errors
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth"),width
        assert p.locator(".csv-item,.bill-dates").evaluate_all(
            "els=>els.every(el=>el.scrollWidth<=el.clientWidth+2)"),width
    def reserved():
        return p.locator("#dueList [data-pay]").evaluate_all("els=>els.map(el=>el.dataset.pay)")
    p.goto(base+"/myfinance/#budget/2027-05")
    p.fill("#income","200")
    use("#plan [data-write]")
    use("#dueList summary")
    for day in ("03","14"):
        p.select_option("#billKind",label="Bills")
        p.fill("#billAmount","80")
        p.fill("#due","2027-05-"+day)
        use("#billForm [data-write]")
        p.locator("#dueList .row").filter(has_text="2027-05-"+day).wait_for()
    first,second=reserved()
    assert first!=second and "$40.00" in p.inner_text("#available")
    use(".statement summary")
    p.wait_for_selector("#chooseCSV:enabled")
    p.set_input_files("#statementFile",dict(name="bills.csv",mimeType="text/csv",
                      buffer=b"Date,Amount,Category\n2027-05-07,-80,Bills"))
    dates=p.locator(".csv-item .bill-dates")
    choice=p.locator(".review-choice select[name=decision2]")
    reason=p.locator("[aria-label='Reason for row 2']")
    def options():
        return choice.evaluate("el=>Array.from(el.options,o=>o.value)")
    dates.wait_for()
    assert dates.get_attribute("aria-expanded")=="false"
    offsets=p.locator("#"+dates.get_attribute("aria-controls"))
    assert offsets.count()==1 and offsets.is_hidden()
    assert "Other due dates" in p.inner_text(".csv-item")
    assert first in options() and second not in options()
    choice.select_option(first)
    assert reason.is_visible() and p.is_disabled("#postCSV")
    reason.select_option(index=1)
    assert p.is_enabled("#postCSV")
    fits()
    use(".csv-item .bill-dates")
    assert dates.get_attribute("aria-expanded")=="true" and second in options()
    assert offsets.is_visible() and "7 days early" in offsets.inner_text()
    choice.select_option(second)
    assert reason.input_value()=="" and p.is_disabled("#postCSV")
    reason.select_option(index=1)
    assert p.is_enabled("#postCSV")
    dates.press("Space")
    assert dates.get_attribute("aria-expanded")=="false" and second not in options()
    assert offsets.is_hidden()
    assert choice.input_value()=="" and p.is_disabled("#postCSV")
    dates.press("Enter")
    assert dates.get_attribute("aria-expanded")=="true"
    p.keyboard.press("Tab")
    assert choice.evaluate("el=>document.activeElement===el")
    p.locator(".csv-item details summary").press("Enter")
    p.locator(".csv-item details p").filter(has_text="2027-05-14").wait_for()
    assert "2027-05-03" in p.inner_text(".csv-item details")
    choice.select_option(second)
    assert reason.input_value()=="" and p.is_disabled("#postCSV")
    reason.select_option(label="Confirmed bill date")
    assert "Available stays at C$40.00" in p.inner_text("#csvImpact")
    fits()
    p.locator("#postCSV").press("Enter")
    p.wait_for_selector("[data-remove]")
    assert reserved()==[first] and "$40.00" in p.inner_text("#available")
    use(".statement summary")
    use("#undoCSV")
    assert reserved()==[first,second] and p.locator("[data-remove]").count()==0
    assert "$40.00" in p.inner_text("#available")
    fits()
    p.close()

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for w,t in ((320,"light"),(390,"dark"),(768,"light"),(1440,"dark")):
        check(b,w,t)
        cross_month(b,w,t)
        manual_bill_dates(b,w,t)
    b.close()
