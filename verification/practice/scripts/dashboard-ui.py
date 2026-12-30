"""Isolated dashboard checks. No provider or scheduler traffic."""
from pathlib import Path
exec(Path("scripts/studio-ui.py").read_text().split("\nwith sync_playwright() as pw:")[0])

def check(browser, w, theme):
    p=browser.new_page(viewport={"width":w,"height":850},color_scheme=theme,reduced_motion="reduce")
    p.set_default_timeout(5000)
    p.add_init_script("window.WebSocket=class {constructor(){throw Error()}}")
    js_errors=[]
    p.on("pageerror", lambda e:js_errors.append(str(e)))
    retry=[]
    def route(r):
        now=int(time.time()*1000)
        if r.request.url.endswith("/api/practice-health"):
            return r.fulfill(json=dict(at=now,routes=[],coverage=2,intervals=[0]*93+[1,2,3],
                                      watch=dict(beat=now,status="healthy")))
        if r.request.url.endswith("/api/sync-receipt"):
            retry.append(True)
            old=len(retry)!=2
            stamp=datetime.fromtimestamp(now/1000 - (3600 if old else 0),timezone.utc)
            return r.fulfill(json=dict(mode="synthetic",ok=True,sha=("a" if old else "b")*40,deliveries=2,
                transactions=2,ledger_events=2,duplicates=0,samples=5,p95_ms=31,uptime_seconds=9,checked_at=stamp.isoformat()))
        return fixtures(r)
    p.route("**/*",route)
    p.clock.install()
    p.goto(base+"/myfinance/#overview")
    p.wait_for_selector("#vista")
    assert p.inner_text("#vista strong")=="C$2,935"
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    assert p.locator("#jump").is_visible()
    p.click("#allocation summary")
    assert p.locator("#allocation b").all_text_contents()==["C$1,200","C$725","C$480"]
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    p.click("#allocation summary")
    assert p.locator("header .wrap").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    if w<=880:
        assert p.locator("#budget").bounding_box()["y"]>700
    p.locator("#timeline .cash-row").last.press("Enter")
    assert p.input_value("#inspectDay") == "13" and "May 14" in p.inner_text("#dailyValue")
    assert "Paycheque" in p.inner_text("#timeline [data-day]")
    p.press("#inspectDay","ArrowRight")
    assert p.locator("#timeline [data-day]").count() == 0
    p.evaluate("scrollTo(0,0)")
    p.click('[data-span="60"]')
    assert '60 days' in p.inner_text('#vista')
    p.click('#latePay')
    assert '−C$15' in p.inner_text('#cashReadout')
    if w <= 880:
        assert p.evaluate("""() => {
          const r = document.querySelector('#tryLimit').getBoundingClientRect()
          return r.bottom < document.querySelector('header nav').getBoundingClientRect().top
        }"""), w
    assert "First shortfall · May 15" in p.inner_text("#vista")
    assert "60 days · Projected close" in p.inner_text("#vista")
    assert p.inner_text("#vista strong")=="−C$15"
    assert "Weekly spending" in p.inner_text("#showRisk")
    p.locator("#showRisk").press("Enter")
    assert p.locator("#inspectDay:focus").count()==1 and p.input_value("#inspectDay")=="14"
    p.evaluate("scrollTo(0,0)")
    assert p.locator("#latePay").bounding_box()["y"] < 650
    # The first shortfall can predate the worst balance. Follow the former.
    p.click("#extraCost")
    p.fill('#costForm [name="when"]',"2027-05-10")
    p.fill('#costForm [name="surprise"]',"300")
    p.click("#costForm button:first-of-type")
    assert p.inner_text("#vista strong")=="−C$170" and "May 10" in p.inner_text("#vista")
    assert p.inner_text("#cashReadout strong")=="−C$315"
    p.click("#showRisk")
    assert p.input_value("#inspectDay")=="9" and "May 10" in p.inner_text("#dailyValue")
    p.click("#undoExtra")
    p.click("#extraCost")
    assert "C$140/week" in p.inner_text("#tryLimit")
    p.click("#tryLimit")
    assert p.inner_text("#cashReadout strong") == "C$0"
    p.click("#activity")
    p.wait_for_selector("#sampleTotals")
    assert "60 days" in p.inner_text(".sample-dates")
    assert p.inner_text("#sampleTotals strong") == "C$0"
    assert p.locator('#sampleList [data-low] .round.shopping-basket').count()==1
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    p.click("#sampleList [data-low] a")
    p.wait_for_selector("#inspectDay:focus")
    assert p.input_value("#inspectDay")=="14" and "May 15" in p.inner_text("#dailyValue")
    p.click("#activity")
    p.click('[data-week="0"]')
    assert "May 1" in p.inner_text(".week-plot output")
    assert "Rent" in p.inner_text("#sampleList") and "Paycheque" not in p.inner_text("#sampleList")
    p.click('[data-flow="in"]')
    assert "No matching movements" in p.inner_text("#filterTotal")
    p.click(".week-title button")
    assert p.locator(".week-title button").is_disabled()
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    assert "Paycheque" in p.inner_text("#sampleList") and "Rent" not in p.inner_text("#sampleList")
    assert "3 deposits · +C$4,860" in p.inner_text("#filterTotal")
    assert p.locator("#sampleList [data-low]").count()==0
    p.locator('#sampleList a[data-day="20"]').press("Enter")
    p.wait_for_selector("#inspectDay:focus")
    # WebKit can emit a hover as the page scrolls a keyboard-selected date into view.
    p.locator(".flow-graph").dispatch_event("pointermove", {"pointerType":"mouse","clientX":0})
    assert p.input_value("#inspectDay")=="20" and "May 21" in p.inner_text("#dailyValue")
    assert "60 days" in p.inner_text("#vista")
    p.click("#budget")
    p.wait_for_selector("#sampleList .round.house")
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    assert p.input_value("#sampleEdit input") == "140"
    assert p.input_value("#sampleEdit select") == "7"
    p.click("#overview")
    p.click("#tryLimit")
    assert p.inner_text("#cashReadout strong") == "−C$15"
    p.click("#budget")
    p.fill("#sampleEdit input","140.01")
    assert "−C$0.03" in p.inner_text("#planPreview") and p.inner_text("#sampleTotals strong")=="−C$15"
    p.click("#sampleEdit button")
    assert p.locator("#planPreview").is_hidden()
    assert p.inner_text("#sampleTotals strong") == "−C$0.03"
    p.click("#resetTrial")
    assert p.inner_text("#sampleTotals strong") == "C$130"
    p.click("#overview")
    assert p.inner_text("#vista strong")=="C$2,935"
    # A buffer is a minimum, never a withdrawal. Protect even the intraday low.
    def set_buffer(value):
        if p.locator("#bufferForm").is_hidden():
            p.click("#cashBuffer")
        p.fill("#bufferForm input",value)
        p.locator("#bufferForm").get_by_role("button",name="Apply").click()
    set_buffer("100.001")
    assert p.locator("#bufferForm input:invalid").count()==1
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    set_buffer("100")
    assert p.inner_text("#vista strong")=="C$2,935"
    assert p.locator(".buffer-line").count()==1 and p.locator("#repair").is_hidden()
    p.click("#cashBuffer")
    p.fill("#bufferForm input","200")
    p.keyboard.press("Escape")
    assert p.locator("#cashBuffer:focus").count()==1 and "C$100" in p.inner_text("#cashBuffer")
    set_buffer("200")
    assert "C$70 below buffer" in p.inner_text("#lowEvent")
    assert "Below C$200 buffer · May 8" in p.inner_text("#vista")
    assert p.inner_text("#vista strong")=="C$130"
    assert "Projected close C$2,935" in p.inner_text("#vista")
    assert not p.locator("#cashReadout.breach").count() and "C$110/week" in p.inner_text("#tryLimit")
    set_buffer("100")
    p.click("#latePay")
    assert "C$115 below buffer" in p.inner_text("#lowEvent")
    assert "C$106.66/week" in p.inner_text("#tryLimit")
    p.click("#tryLimit")
    assert p.inner_text("#cashReadout strong")=="C$100.02"
    assert p.locator("#showRisk").count()==0 and "Projected balance" in p.inner_text("#vista")
    p.click("#activity")
    assert "Cash buffer C$100" in p.inner_text("#sampleTotals")
    p.click("#budget")
    assert p.input_value("#sampleEdit input")=="106.66"
    assert "Cash buffer C$100" in p.inner_text("#sampleTotals")
    p.click("#overview")
    assert "C$100" in p.inner_text("#cashBuffer")
    set_buffer("420.01")
    assert "Even zero" in p.inner_text("#repair") and "C$0.01" in p.inner_text("#repair")
    p.click("#tryLimit") # Undo is still available after tightening the buffer.
    assert p.inner_text("#cashReadout strong")=="−C$15"
    assert p.locator("#tryLimit").is_hidden()
    p.click("#cashBuffer")
    p.click("#clearBuffer")
    assert p.locator(".buffer-line").count()==0 and "C$140/week" in p.inner_text("#tryLimit")
    set_buffer("420")
    p.click("#tryLimit")
    assert p.inner_text("#cashReadout strong")=="C$420"
    p.click("#budget")
    p.click("#resetTrial")
    p.click("#overview")
    assert p.inner_text("#cashBuffer")=="Cash buffer" and p.locator("#repair").is_hidden()
    assert p.inner_text("#vista strong")=="C$2,935"
    p.click('#weekReview a[href="#reconcile/split"]')
    p.wait_for_selector('[data-case="split"][aria-pressed="true"]')
    p.click("#overview")
    p.wait_for_selector("#vista")
    p.keyboard.press("Control+k")
    p.fill("#quick input","nonexistent")
    assert "No matches" in p.inner_text("#quick p")
    p.fill("#quick input","AMD")
    assert "AMD" in p.inner_text("#quick nav")
    p.keyboard.press("Escape")
    p.click("#jump")
    p.fill("#quick input","health")
    p.keyboard.press("Enter")
    p.get_by_text("Historical check",exact=False).first.wait_for()
    assert p.locator(".observations i").count()==96 and p.locator(".observations .state-0").count()==93
    p.clock.fast_forward(17000)
    p.get_by_text("Go source bbbbbbbb").wait_for()
    p.clock.fast_forward(35000)
    assert len(retry)==2
    p.click("#probe")
    p.get_by_text("Historical check",exact=False).first.wait_for()
    p.click("#overview")
    p.wait_for_selector("#vista")
    p.clock.fast_forward(40000)
    assert len(retry)==3 and not js_errors, js_errors
    p.click("#budget")
    p.click("#startPlan")
    p.click("#tryPlan")
    assert p.inner_text("#allocationAmount")=="$2,900.00"
    p.click("#plan [data-write]")
    p.click("#activity")
    p.locator(".entry-only details>summary").click()
    p.fill("#amount","27.50")
    p.click("#add [data-write]")
    p.locator("[data-category]").click()
    assert "27.50" in p.inner_text("#activityTotal")
    p.click('[data-week="0"]')
    p.click('[data-week="1"]')
    p.click(".week-title button")
    assert "27.50" in p.inner_text("#activityTotal")
    assert p.locator("[data-adjust=expense]:visible").count()==1
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    assert not js_errors,js_errors
    p.close()
    print("Search, date window, historical replay retry, cancellation and activity",w,theme,flush=True)

def deferred_month(browser):
    p=browser.new_page()
    p.set_default_timeout(5000)
    held=[]
    errors=[]
    p.on("pageerror", lambda e:errors.append(str(e)))
    def route(r):
        name=r.request.url.split("?")[0].split("/")[-1]
        if name in ("editor.mjs","guest-editor.mjs"):
            held.append(r)
            return
        return fixtures(r)
    p.route("**/*",route)
    p.goto(base+"/myfinance/#overview")
    p.wait_for_selector("#vista")
    with p.expect_request(lambda req:"editor.mjs" in req.url):
        p.click(".plan-action")
    p.wait_for_selector("#panel",state="attached")
    assert len(held)==1
    p.click("#overview")
    p.wait_for_selector("#vista")
    fixtures(held[0])
    p.click(".plan-action")
    p.click("#tryPlan")
    p.click("#plan [data-write]")
    assert p.locator("#billForm").count()==1 and p.locator("#add").count()==1
    assert not errors,errors
    p.close()

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    deferred_month(b)
    for w,theme in [(320,"light"),(390,"dark"),(768,"light"),(900,"light"),(1440,"dark")]:
        check(b,w,theme)
    b.close()

# Tests for additional guest journeys share the existing dashboard entry point.
if __name__ == "__main__":
    import subprocess, sys
    for journey in ("paydays", "variance", "usability", "calendar", "inspector", "settlement", "payment", "fill-study", "review-room", "close", "decisions", "transfer", "tape"):
        subprocess.run([sys.executable, "-B", f"scripts/{journey}-ui.py"], check=True)
