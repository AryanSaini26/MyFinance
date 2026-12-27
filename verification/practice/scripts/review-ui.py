"""Local Chromium regression tests for the budget, trade review and interrupted writes."""
from workspace_nav import navigate
from pathlib import Path
import copy, json
from datetime import date
exec(Path("scripts/account-ui.py").read_text().split("with sync_playwright()")[0])

month = date.today().strftime("%Y-%m")
def page_for(browser,width,handler):
    page=browser.new_page(viewport={"width":width,"height":844 if width<=430 else 900}, reduced_motion="reduce")
    page.set_default_timeout(4800)
    page.add_init_script("window.WebSocket=class {constructor(){throw Error()} }")
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    def route(req):
        if req.request.url.endswith("/api/practice-health"):
            req.fulfill(json={"routes":[],"at":int(time.time()*1000),"watch":{"status":"healthy"}})
        else: handler(req)
    page.route("**/*",route)
    page.goto(base+"/myfinance/#budget/"+month)
    page.wait_for_selector("#income",state="attached")
    def fits(label):
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"),(width,label)
        assert not errors,errors
        if width in (390,1440) and os.getenv("REVIEW_SHOTS"):
            page.screenshot(path=Path(os.environ["REVIEW_SHOTS"])/f"{label}-{width}.png")
    return page,fits

def guest(browser,width):
    p,fits=page_for(browser,width,serve)
    p.click("#tryPlan")
    p.click("#plan [data-write]")
    assert p.inner_text("#available")=="$2,900.00"
    p.click("#dueList summary")
    p.fill("#billAmount","300")
    p.click("#billForm [data-write]")
    assert p.inner_text("#available")=="$2,600.00"
    p.click("[data-adjust=bill]")
    p.fill("#billAmount","325")
    p.click("#billForm [data-write]")
    assert p.inner_text("#available")=="$2,575.00"
    p.click("[data-pay]")
    p.click("#confirm")
    assert p.inner_text("#available")=="$2,575.00"
    p.click("[data-adjust=expense]")
    p.fill("#amount","345")
    assert "$2,555.00" in p.inner_text("#expensePreview")
    p.click("#add [data-write]")
    assert p.locator("[data-remove]").count()==1
    assert p.inner_text("#available")=="$2,555.00"
    p.click("#dueList summary")
    p.select_option("#billKind",label="Bills")
    p.fill("#billAmount","62.40")
    p.click("#billForm [data-write]")
    p.click("#dueList summary")
    p.evaluate("scrollTo(0,0)")
    fits("budget")
    with p.expect_download() as download:
        p.click("#budgetCSV")
    original=download.value.path().read_bytes()
    p.click("#clearMonth")
    p.click("#confirm")
    p.set_input_files("#monthFile", {"name":"bad.csv","mimeType":"text/csv","buffer":b"invalid"})
    p.get_by_text("Choose an unmodified",exact=False).wait_for()
    assert not p.locator("#modal").is_visible()
    for action in ("close","confirm"):
        p.set_input_files("#monthFile",{"name":"export.csv","mimeType":"text/csv","buffer":original})
        p.click("#"+action)
    assert p.inner_text("#available")=="$2,492.60"
    assert p.locator("[data-remove]").count()==1
    with p.expect_download() as back:
        p.click("#budgetCSV")
    assert back.value.path().read_bytes()==original
    fits("restored")
    requests=[]
    p.on("request",lambda r:requests.append(r.url) if r.method != "GET" or "/api/practice/account" in r.url else None)
    def compare():
        p.click(".statement summary")
        p.click("#sampleCSV")
        assert p.inner_text("#postCSV")=="Add 2 · $41.25"
        p.click("#cancelCSV")
        assert p.locator("[data-remove]").count()==1
        data=f'Date,Description,Amount,Category\n{month}-02,"Shop, ON",-4.50,Dining\n{month}-02,Cafe,-4.50,Dining\n{month}-03,Payroll,90,Income'
        p.set_input_files("#statementFile", {"name":"test.csv","mimeType":"text/csv","buffer":data.encode()})
        p.locator(".statement-rows label").first.wait_for()
        assert "Shop" not in p.inner_text(".statement")
    compare()
    assert p.inner_text("#postCSV")=="Add 2 · $9.00"
    fits("statement")
    p.click("#postCSV")
    assert p.inner_text("#available")=="$2,483.60"
    p.click(".statement summary")
    p.locator("#chooseCSV:enabled").wait_for()
    p.set_input_files("#statementFile", {"name":"second.csv","mimeType":"text/csv",
        "buffer":f"Date,Amount\n{month}-02,-4.50\n{month}-02,-4.50".encode()})
    p.get_by_text("2 possible matches",exact=False).wait_for()
    assert p.is_disabled("#postCSV") and p.locator("[data-remove]").count()==3
    p.locator(".statement-rows label").first.click()
    assert p.inner_text("#postCSV")=="Add 1 · $4.50"
    p.click("#cancelCSV")
    assert not requests,requests
    fits("matched")
    p.click("#undoCSV")
    assert p.locator("[data-remove]").count()==1
    p.click(".statement summary")
    p.click("#rbcCSV")
    assert p.inner_text("#postCSV")=="Add 2 · $25.00"
    p.click("#postCSV")
    p.click(".statement summary")
    p.click("#cashCSV")
    assert p.inner_text("#postCSV")=="Add 1 · $5.00"
    with p.expect_download() as proof:
        p.click("#exportReceipt")
    receipt=proof.value.path().read_text()
    assert "DEMO" not in receipt and "Cafe" not in receipt
    p.click("#undoCSV")
    assert p.locator("[data-remove]").count()==1
    assert not requests,requests
    p.close()

def match_rent(browser, width):
    p, fits = page_for(browser, width, serve)
    p.click("#tryPlan")
    p.click("#plan [data-write]")
    p.click("#dueList summary")
    p.fill("#billAmount", "1300")
    p.fill("#due", month + "-01")
    p.select_option("#billKind", label="Housing")
    p.click("#billForm [data-write]")
    assert p.inner_text("#available") == "$1,600.00"
    bill = p.locator("[data-pay]").get_attribute("data-pay")

    def upload(text):
        if not p.locator(".statement").evaluate("el => el.open"):
            p.click(".statement summary")
        p.locator("#chooseCSV:enabled").wait_for()
        p.set_input_files("#statementFile", {"name":"fictional.csv", "mimeType":"text/csv", "buffer":text.encode()})
        p.locator("#postCSV").wait_for()

    statement = f"Date,Amount,Category\n{month}-01,-1300,Housing"
    upload(statement)
    decision = ".review-choice select"
    assert p.is_disabled("#postCSV")
    p.select_option(decision, "purchase")
    assert "C$300.00" in p.inner_text("#csvImpact")
    p.select_option(decision, bill)
    assert "Available stays at C$1,600.00" in p.inner_text("#csvImpact")
    fits("match-reserve")
    p.click("#postCSV")
    assert p.inner_text("#available") == "$1,600.00"
    assert p.locator("[data-pay]").count() == 0
    assert p.locator("[data-remove]").count() == 1
    p.click(".statement summary")
    p.locator("#csvReceipt").wait_for()
    assert "from reserved to spent" in p.inner_text("#csvReceipt")
    p.click("#undoCSV")
    assert p.locator("[data-pay]").get_attribute("data-pay") == bill
    assert p.locator("[data-remove]").count() == 0
    p.click("[data-pay]")
    p.click("#confirm")
    upload(statement)
    assert p.is_disabled("#postCSV")
    assert "1 possible match" in p.inner_text(".statement")
    assert p.inner_text("#available") == "$1,600.00"
    p.click(".statement-rows label")
    assert p.inner_text("#postCSV") == "Add 1 · $1,300.00"
    p.click("#postCSV")
    assert p.inner_text("#available") == "$300.00"
    assert p.locator("[data-remove]").count() == 2
    p.click(".statement summary")
    p.click("#undoCSV")
    assert p.inner_text("#available") == "$1,600.00"
    assert p.locator("[data-remove]").count() == 1
    upload(f"date,transaction,description,amount,balance,currency\n"
           f"{month}-02,INTERNAL_TRANSFER_OUT,Account,-300,700,CAD\n"
           f"{month}-03,TRANSFER_OUT,Account,-50,650,CAD\n"
           f"{month}-04,CREDIT_CARD_PAYMENT,Payment,-50,600,CAD")
    p.get_by_text("3 excluded", exact=False).first.wait_for()
    assert p.is_disabled("#postCSV")
    assert p.inner_text("#available") == "$1,600.00"
    fits("excluded-transfers")
    p.click("#cancelCSV")
    upload(f"Date,Description,Amount\n{month}-05,E-transfer to merchant,-11")
    assert p.is_disabled("#postCSV")
    p.select_option(decision, "skip")
    assert p.is_disabled("#postCSV")
    p.select_option(decision, "purchase")
    assert p.is_enabled("#postCSV")
    p.click("#cancelCSV")
    fits("held-transfer")
    p.close()

def calendar_review(browser, width):
    p, fits = page_for(browser, width, serve)
    p.click("#tryPlan")
    p.click("#plan [data-write]")
    p.click("#editFlow summary")
    p.fill("#cf-rent", "1300")
    p.fill("#cf-rentDay", "1")
    p.click("#flowForm [data-write]")
    assert p.inner_text("#available") == "$1,600.00"
    p.click(".statement summary")
    p.locator("#chooseCSV:enabled").wait_for()
    csv = (f"Date,Description,Amount\n{month}-03,Private landlord,-1300\n"
           f"{month}-03,Private cafe,-4.50\n{month}-04,Private payroll,200")
    p.set_input_files("#statementFile", {"name": "calendar.csv", "mimeType": "text/csv", "buffer": csv.encode()})
    p.get_by_text("Rent is already scheduled for " + month + "-01", exact=False).wait_for()
    assert "Private" not in p.inner_text(".statement")
    p.select_option("#csvFilter", "picked")
    assert p.is_disabled("#postCSV") and p.locator(".csv-item:visible").count() == 1
    p.get_by_label("Category for row 3").select_option(label="Dining")
    p.select_option("#csvFilter", "excluded")
    assert "Row 4 · credit or zero" in p.inner_text(".excluded-row")
    assert p.is_disabled("#postCSV")
    p.select_option("#csvFilter", "review")
    p.locator(".review-choice select").scroll_into_view_if_needed()
    fits("calendar-review")
    p.select_option(".review-choice select", "skip")
    assert p.inner_text("#postCSV") == "Add 1 · $4.50"
    assert "C$1,595.50" in p.inner_text("#csvImpact")
    p.select_option("#csvFilter", "skip")
    assert p.locator(".csv-item:visible").count() == 1
    p.select_option("#csvFilter", "picked")
    assert p.get_by_label("Category for row 3").input_value() == "3"
    p.click("#postCSV")
    assert p.inner_text("#available") == "$1,595.50"
    p.click(".statement summary")
    with p.expect_download() as proof:
        p.click("#exportReceipt")
    receipt = json.loads(proof.value.path().read_text())
    assert "Private" not in str(receipt)
    assert receipt["ignored"] == [{"line": 2, "reason": "scheduled rent"}]
    assert receipt["rows"][0]["kind"] == 3
    p.click("#undoCSV")
    assert p.inner_text("#available") == "$1,600.00"
    assert p.input_value("#cf-rent") and float(p.input_value("#cf-rent")) == 1300
    p.close()

def full_statement(browser):
    p, fits = page_for(browser, 320, serve)
    p.click("#tryPlan")
    p.click("#plan [data-write]")
    p.click(".statement summary")
    p.locator("#chooseCSV:enabled").wait_for()
    def upload(rows):
        data = "Date,Description,Amount\n" + "\n".join(rows)
        p.set_input_files("#statementFile", {"name": "limit.csv", "mimeType": "text/csv", "buffer": data.encode()})
    expense, credit = f"{month}-02,Private cafe,-1", f"{month}-04,Payroll,1"
    rows = [expense] * 300 + [credit] * 4700
    upload(rows)
    p.select_option("#csvFilter", "excluded")
    assert "Row 5001" in p.inner_text(".excluded-row")
    p.select_option("#csvFilter", "picked")
    assert p.locator(".csv-item:visible").count() == 300
    p.locator(".csv-item:visible input").first.uncheck()
    assert p.inner_text("#postCSV") == "Add 299 · $299.00"
    fits("large-file")
    p.click("#postCSV")
    assert p.inner_text("#available") == "$2,601.00"
    p.click(".statement summary")
    p.click("#undoCSV")
    assert p.inner_text("#available") == "$2,900.00"
    p.click(".statement summary")
    p.locator("#chooseCSV:enabled").wait_for()
    upload(rows + [credit])
    p.get_by_text("Use up to 5,000 statement rows.").wait_for()
    upload([expense] * 301)
    p.get_by_text("Use up to 300 expenses", exact=False).wait_for()
    assert not p.is_visible("#postCSV")
    p.close()

def account(browser,width):
    now=int(time.time()*1000)
    def trade(i, px, side, days):
        return dict(id=str(i),symbol="BTC",units=100000,side=side,source="Kraken",
                    at=now-days*86400000,px=px*1000000,quotedAt=now-days*86400000)
    saved=dict(revision="first",state=dict(
        months={month:dict(income=350000,goal=60000,limits=[150000,50000,16000,10000,20000,12000], expenses=[])},
        fills=[trade(1,82000,"buy",60),trade(2,85800,"sell",22),trade(3,86000,"buy",14),
               trade(4,85400,"sell",10),trade(5,86200,"buy",6),trade(6,89100,"sell",3)],
        orders=[dict(id="test",side="buy",symbol="ETH",kind="limit",units=1000,limit=2500000000,source="Kraken",
                     created=now-86400000,expires=now,status="cancelled")]))
    writes=[]
    def handle(r):
        url=r.request.url
        if url.endswith("/api/practice/session"):
            return r.fulfill(json={"signedIn":True})
        if url.endswith("/api/practice/replay"):
            return r.fulfill(json={"revision":None,"state":None})
        if not url.endswith("/api/practice/account"): return serve(r)
        if r.request.method=="GET":return r.fulfill(json=copy.deepcopy(saved))
        data=r.request.post_data_json
        writes.append(data)
        if len(writes)==1:
            saved["revision"]="newer"
            saved["state"]["months"][month]["income"]=360000
            return r.fulfill(status=412,json={})
        assert r.request.headers["if-match"]=='"newer"'
        assert writes[0]["id"]==data["id"]
        saved["state"]["months"][month]["expenses"].append({k:data[k] for k in ["id","day","kind","amount"]})
        saved["revision"]="committed"
        r.abort()
    p,fits=page_for(browser,width,handle)
    assert not p.locator("#statementFile").count()
    p.fill("#amount","14.65")
    p.click("#add [data-write]")
    p.click("#reviewChanges")
    p.click("#confirm")
    assert p.input_value("#amount")=="14.65" and len(writes)==1
    assert p.inner_text("#available")=="$3,000.00"
    p.click("#add [data-write]")
    p.get_by_text("Confirmed in the saved account",exact=False).wait_for()
    assert len(writes)==2 and p.locator("[data-remove]").count()==1
    assert p.inner_text("#available")=="$2,985.35"
    fits("conflict")
    navigate(p,"history")
    p.wait_for_selector("#trades .row")
    assert p.locator("#trades .row").count()==6
    with p.expect_download() as report:
        p.click("#orderCSV")
    assert "cancelled" in report.value.path().read_text()
    p.select_option("#horizon","30")
    p.wait_for_url("**/#history/all/30")
    p.select_option("#filter","BTC")
    p.wait_for_url("**/#history/BTC/30")
    p.wait_for_selector("#orderCSV:disabled")
    assert p.locator("#trades .row").count()==5
    assert p.locator("#resting").is_hidden()
    fits("history")
    p.select_option("#horizon","7")
    p.wait_for_url("**/#history/BTC/7")
    with p.expect_download() as filtered:
        p.click("#tradeCSV")
    assert len(filtered.value.path().read_text().splitlines())==3
    p.reload()
    p.wait_for_selector("#trades .row")
    assert p.locator("#trades .row").count()==2 and p.input_value("#horizon")=="7"
    p.close()

def recovery(browser,width):
    """A failed read-back, conflicting drafts and a lost restore response."""
    plan=dict(income=350000,goal=60000,limits=[0]*6,expenses=[],bills=[])
    saved=dict(revision="initial",state=dict(months={month:plan},fills=[]))
    writes=[]
    first_read=True
    def handle(r):
        nonlocal first_read
        req=r.request
        if req.url.endswith("/api/practice/session"): return r.fulfill(json={"signedIn":True})
        if req.url.endswith("/api/practice/replay"): return r.fulfill(json={"revision":None,"state":None})
        if not req.url.endswith("/api/practice/account"): return serve(r)
        if req.method=="GET":
            if writes and first_read:
                first_read=False
                return r.fulfill(status=503,json={})
            return r.fulfill(json=saved)
        assert req.headers["if-match"]=='"'+saved["revision"]+'"'
        data=req.post_data_json
        writes.append(data)
        saved["revision"]="version-"+str(len(writes))
        if len(writes) in (1,3,7):
            plan["income"]+=10000
            return r.fulfill(status=412,json={})
        if data["type"]=="expense":
            plan["expenses"].append({k:data[k] for k in ("id","day","kind","amount")})
        elif data["type"]=="schedule":
            plan["flow"]=data["flow"]
        elif data["type"]=="clear":
            del saved["state"]["months"][month]
        else:
            assert data["type"]=="restoreMonth"
            # A successful import has worker-generated IDs, then the reply is lost.
            plan["expenses"][0]["id"]="a69bb5b2-d444-485c-ab6f-ca1bc16f6349"
            saved["state"]["months"][month]=plan
            return r.abort()
        r.fulfill(json=saved)
    p,fits=page_for(browser,width,handle)
    p.evaluate("location.hash='#activity/"+month+"'")
    p.click("details:has(#add) > summary")
    p.fill("#amount","14.65")
    p.click("#add [data-write]")
    p.get_by_role("button",name="Check again").click()
    p.get_by_role("button",name="Review latest").wait_for()
    p.fill("#amount","14.75")
    p.click("#reviewChanges")
    p.click("#confirm")
    assert len(writes)==1 and p.is_visible("#amount") and p.input_value("#amount")=="14.75"
    p.click("#add [data-write]")
    p.wait_for_selector("[data-remove]")
    assert writes[0]["id"]==writes[1]["id"] and writes[1]["amount"]==1475
    p.evaluate("location.hash='#budget/"+month+"/schedule'")
    p.fill("#cf-opening","-9.40")
    p.select_option("#cf-every","14")
    p.fill("#cf-payday",month+"-13")
    p.click("#flowForm [data-write]")
    p.click("#reviewChanges")
    p.click("#confirm")
    assert len(writes)==3 and p.is_visible("#cf-opening")
    assert p.input_value("#cf-opening")=="-9.40" and p.input_value("#cf-every")=="14"
    p.click("#flowForm [data-write]")
    p.get_by_text("Cash calendar saved",exact=False).wait_for()
    assert writes[2]==writes[3]
    with p.expect_download() as exported: p.click("#budgetCSV")
    p.click("#clearMonth")
    p.click("#confirm")
    p.set_input_files("#monthFile",{"name":"month.csv","mimeType":"text/csv",
        "buffer":exported.value.path().read_bytes()})
    p.click("#confirm")
    p.get_by_text("Confirmed in the saved account",exact=False).wait_for()
    assert len(writes)==6 and p.locator("[data-remove]").count()==1
    p.click("[data-adjust=expense]")
    p.fill("#amount","11.50")
    p.click("#add [data-write]")
    p.wait_for_selector("#reviewChanges")
    p.locator("#add").get_by_role("button",name="Cancel edit").click()
    assert not p.locator("#reviewChanges").count() and len(writes)==7
    fits("recovery")
    p.close()

def delayed_check(browser,status):
    """Keep an editor or modal opened after an order check has already begun."""
    held=[]
    order=dict(id="test",side="buy",symbol="ETH",kind="limit",units=1000,reserve=251,
               limit=2500000000,source="Hyperliquid",status="waiting")
    saved=dict(revision="initial",state=dict(months={},fills=[],orders=[order]))
    def handle(r):
        req=r.request
        if req.url.endswith("/api/practice/session"): return r.fulfill(json={"signedIn":True})
        if req.url.endswith("/api/practice/replay"): return r.fulfill(json={"revision":None,"state":None})
        if not req.url.endswith("/api/practice/account"): return serve(r)
        if req.method=="GET": return r.fulfill(json=saved)
        assert req.post_data_json["type"]=="check"
        held.append(r)
    p,fits=page_for(browser,390,handle)
    with p.expect_request(lambda r: r.method=="POST" and r.url.endswith("/api/practice/account")):
        p.evaluate("location.hash='#markets'")
    if status==200:
        p.click("[data-drop]")
    else:
        p.select_option("#orderType","limit")
        p.fill("#limitPx","87000")
    saved["revision"]="newer"
    order["status"]="cancelled"
    held[0].fulfill(status=status,json=saved if status==200 else {})
    p.locator("#orderHealth",has_text="Orders changed").wait_for()
    if status==200: assert p.is_visible("#modal")
    else: assert p.input_value("#limitPx")=="87000"
    fits("delayed-order")
    p.close()

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    full_statement(b)
    recovery(b,390)
    recovery(b,1440)
    delayed_check(b,200)
    delayed_check(b,412)
    print("Signed-in draft recovery, restore and delayed order responses passed.",flush=True)
    for width in (390,1440,320,768,1024):
        guest(b,width)
        match_rent(b,width)
        calendar_review(b,width)
        account(b,width)
        print("Budget, CSV, conflict, lost response and history passed at",width,flush=True)
    b.close()
