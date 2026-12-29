"""Exercise the private planner, including slow file replacement and replay continuity."""
import json
from pathlib import Path
exec(Path("scripts/studio-ui.py").read_text().split("\nwith sync_playwright() as pw:")[0])


def visit(browser, width, theme):
    p = browser.new_page(viewport={"width": width, "height": 926}, color_scheme=theme,
                         reduced_motion="reduce")
    p.set_default_timeout(15000)
    errors, writes = [], []
    p.on("pageerror", lambda error: errors.append(str(error)))
    p.on("request", lambda req: writes.append(req.url)
         if req.method != "GET" or "PrivateBank" in req.url else None)
    p.route("**/*", fixtures)
    p.add_init_script("window.WebSocket=class {constructor(){throw Error()} }")
    p.goto(base+"/myfinance/#decisions")
    p.wait_for_selector("#dvFinding")
    p.wait_for_function("!!document.querySelector('#decisionStyles').sheet")
    p.evaluate("document.fonts.ready")
    start = p.context.storage_state()

    def fits():
        assert not errors and not writes, (errors, writes)
        assert p.evaluate("""() => document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll('.dv :is(summary,p,h3,button,label,select,nav)')].every(
            e=>!e.clientWidth || e.scrollWidth <= e.clientWidth+1)"""), (width,p.inner_text(".dv"))

    def tab(name):
        p.press('.dv-nav a[href="#decisions'+('/'+name if name else '')+'"]', "Enter")
        p.wait_for_selector('.dv-nav a[href="#decisions'+('/'+name if name else '')+'"][aria-current]')

    def key(selector):
        p.press(selector,"Enter")

    def upload(body, name="bank.csv"):
        p.set_input_files("#dvBank",dict(name=name,mimeType="text/csv",buffer=body.encode()))

    fits()
    assert "C$70.40" in p.inner_text("#dvFinding"),p.inner_text(".dv")
    assert "C$221.10" in p.inner_text("#dvBreakdown")
    assert "C$150.70" in p.inner_text("#dvBreakdown")
    p.select_option("#dvExample","monthly")
    assert "C$1.50" in p.inner_text("#dvFinding")
    key('[data-day="20"]')
    key('[data-day="26"]')
    assert "C$1.60" in p.inner_text("#dvFinding")
    assert p.input_value("#dvOption")=="mix"
    assert p.evaluate('document.activeElement.dataset.day')=="26"
    key("#dvClear")
    assert p.is_disabled("#dvKeep")
    key("#dvWeekdays")
    p.select_option("#dvBack","-")
    p.select_option("#dvOut","-")
    assert p.is_disabled("#dvKeep")
    assert "one journey" in p.inner_text("#dvError")
    p.select_option("#dvExample","commute")
    key("#dvKeep")
    assert "C$150.70" in p.inner_text("#dvSaved")
    key("#dvTrial")
    assert "undecided" in p.inner_text("#dvReview")
    fits()
    example="Date,Amount,Merchant\n2026-10-31,-78.10,PrivateBank\n2026-11-01,-72.60,PrivateBank"
    upload(example)
    p.wait_for_selector("#dvData p:has-text('Local statement')")
    assert "PrivateBank" not in p.inner_text("body")
    p.select_option("[data-posting='0']","include")
    assert "C$78.10 to C$150.70" in p.inner_text("#dvReview")
    p.select_option("[data-posting='1']","include")
    assert "Matches" in p.inner_text("#dvReview")
    p.fill("[data-service='1']","2026-11-01")
    p.press("[data-service='1']", "Tab")
    assert "outside" in p.inner_text("#dvReview")
    p.fill("[data-service='1']","2026-10-31")
    p.press("[data-service='1']", "Tab")
    assert "Matches" in p.inner_text("#dvReview")
    with p.expect_download() as d:
        key("#dvSave")
    exported=d.value.path().read_bytes()
    data=json.loads(exported)
    assert sorted(data)==["choice","input","kind","schema"] and b"PrivateBank" not in exported
    assert "2026-11-01" not in str(data)
    assert data["input"]["days"][-1]==30
    p.evaluate("""() => {
        const read=File.prototype.text;
        File.prototype.text=function(){
            if(this.name!=='slow.csv')return read.call(this);
            return new Promise(ok=>window.resumeRead=()=>read.call(this).then(ok));
        }
    }""")
    upload(example,"slow.csv")
    p.wait_for_function("!!window.resumeRead")
    assert not p.locator("[data-posting]").count()
    key("#dvKeep")
    p.evaluate("window.resumeRead()")
    assert not p.locator("[data-posting]").count()
    key("#dvManual summary")
    p.fill("#dvPosted","2026-10-11")
    p.fill("#dvAmount","150.75")
    key("#dvAdd")
    p.fill("#dvAmount","0.05")
    p.select_option("#dvDirection","refund")
    key("#dvAdd")
    assert "Matches" in p.inner_text("#dvReview")
    key("#dvDiscard")
    assert not p.locator("[data-posting]").count()
    upload("bad")
    p.wait_for_function("document.querySelector('#dvReview').textContent.includes('Amount')")
    assert not p.locator("[data-posting]").count()
    key("#dvForget")
    p.reload()
    p.wait_for_selector("#dvFinding")
    assert not p.locator("#dvSavedTitle").count()
    p.set_input_files("#dvPlanFile",dict(name="return.json",mimeType="application/json",buffer=exported))
    p.wait_for_selector("#dvSavedTitle")
    assert "C$150.70" in p.inner_text("#dvSaved")
    assert not p.locator("[data-posting]").count()
    p.set_input_files("#dvPlanFile",dict(name="broken.json",mimeType="application/json",
                                          buffer=json.dumps({**data,"note":"private"}).encode()))
    p.wait_for_selector("#dvProblem:not(:empty)")
    assert "C$150.70" in p.inner_text("#dvSaved")
    for name,expected in (("subscriptions","10.90"),("cards","41.00"),("investing","56.00")):
        tab(name)
        assert expected in p.inner_text("#dvFinding")
        if name=="cards":
            p.fill("#dv-premium","105")
            assert p.is_disabled("#dvKeep")
            p.fill("#dv-premium","3")
            assert not p.is_disabled("#dvKeep")
        fits()
    tab("")
    assert "C$150.70" in p.inner_text("#dvSaved")
    tab("replay")
    assert "Fictional replay" in p.inner_text(".dv")
    assert p.locator("#dvFlips>div").count()==6
    p.press("#dvBps","End")
    assert "100 bps" in p.inner_text("#dvFeeText")
    key("#dvOriginal")
    assert p.input_value("#dvBps")=="5"
    key('.dv-intro a[href="#replay"]')
    # The classic replay stays in the DOM while hidden. A keyboard press
    # can otherwise target it before hashchange has activated the view.
    p.wait_for_selector("#replaybody #invest", state="visible")
    key("#invest")
    p.wait_for_selector("#records .entry", state="visible")
    assert p.locator("#records .entry").count()==1
    key('.journal a[href="#decisions/replay"]')
    p.wait_for_selector("#dvFlips>div", state="visible")
    assert p.locator("#dvFlips>div").count()==1
    assert "Your replay" in p.inner_text(".dv")
    fits()
    assert p.context.storage_state()==start
    print("Decision inputs, file round trip, privacy, bank rows and paper replay passed",width,theme,flush=True)
    p.close()


with sync_playwright() as pw:
    engine=os.getenv("DECISION_BROWSER","chromium")
    exe=os.getenv("CHROMIUM_PATH") if engine=="chromium" else os.getenv("DECISION_EXE")
    browser=getattr(pw,engine).launch(executable_path=exe)
    for width,theme in ((390,"light"),(1440,"dark"),(320,"dark"),(768,"light")):
        visit(browser,width,theme)
    browser.close()
