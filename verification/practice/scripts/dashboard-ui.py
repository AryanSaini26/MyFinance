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
    if w<=880:
        assert p.locator("#budget").bounding_box()["y"]>700
    p.click('[data-span="60"]')
    assert '60 days' in p.inner_text('#vista')
    p.click('#latePay')
    assert '−C$15' in p.inner_text('#cashReadout')
    assert p.locator("#latePay").bounding_box()["y"] < 650
    assert "C$140/week" in p.inner_text("#tryLimit")
    p.click("#tryLimit")
    assert p.inner_text("#cashReadout strong") == "C$0"
    p.click("#activity")
    p.wait_for_selector("#sampleTotals")
    assert "60 days" in p.inner_text(".sample-dates")
    assert p.inner_text("#sampleTotals strong") == "C$0"
    p.click('[data-flow="in"]')
    assert "Paycheque" in p.inner_text("#sampleList") and "Rent" not in p.inner_text("#sampleList")
    p.click("#budget")
    assert p.input_value("#sampleEdit input") == "140"
    assert p.input_value("#sampleEdit select") == "7"
    p.click("#overview")
    p.click("#tryLimit")
    assert p.inner_text("#cashReadout strong") == "−C$15"
    p.click("#budget")
    p.fill("#sampleEdit input","140.01")
    p.click("#sampleEdit button")
    assert p.inner_text("#sampleTotals strong") == "−C$0.03"
    p.click("#resetTrial")
    assert p.inner_text("#sampleTotals strong") == "C$130"
    p.click("#overview")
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
    assert p.locator("[data-adjust=expense]:visible").count()==1
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    assert not js_errors,js_errors
    p.close()
    print("Search, date window, historical replay retry, cancellation and activity",w,theme,flush=True)

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for w,theme in [(320,"light"),(390,"dark"),(768,"light"),(1440,"dark")]:
        check(b,w,theme)
    b.close()
