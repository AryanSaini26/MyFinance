"""Local Chromium regression tests for the budget, trade review and interrupted writes."""
from pathlib import Path
import copy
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
    p.click("#moreTools summary");p.click("#history")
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

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for width in (390,1440,320,768,1024):
        guest(b,width)
        account(b,width)
        print("Budget, CSV, conflict, lost response and history passed at",width,flush=True)
    b.close()
