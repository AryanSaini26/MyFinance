"""Exercise fictional reviews without network or customer records."""
from pathlib import Path
import json

exec(Path("scripts/studio-ui.py").read_text().split("\nwith sync_playwright() as pw:")[0])


def visit(browser, width, theme):
    p = browser.new_page(viewport={"width": width, "height": 850}, color_scheme=theme,
                         reduced_motion="reduce", has_touch=width<600)
    p.set_default_timeout(6500)
    errors, writes = [], []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("request",lambda r: writes.append(r.url) if r.method != "GET" else None)
    p.route("**/*",fixtures)
    p.add_init_script("window.WebSocket=class {constructor(){throw Error()} }")
    p.goto(base+"/myfinance/#reconcile/bank")
    p.wait_for_selector("#lrCase")
    p.evaluate("document.fonts.ready")
    baseline = p.context.storage_state(indexed_db=True)
    def check(kind, word):
        assert not errors, errors
        assert p.locator("#lrAnswer").get_attribute("data-state")==kind, p.inner_text("#lrAnswer")
        assert word in p.inner_text(".lr"), p.inner_text(".lr")
        assert p.evaluate("""()=>document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll('.lr :is(button,label,select,.lr-grid,.lr-nav,#lrComparison)')]
            .every(el => el.scrollWidth<=el.clientWidth+1)"""), (width,word)
        if os.getenv("LEDGER_SHOTS"):
            p.evaluate("scrollTo(0,0)")
            p.screenshot(path=str(Path(os.environ["LEDGER_SHOTS"])/f"{width}-{p.input_value('#lrCase')}.png"),full_page=True)
    check("checked","C$75")
    p.select_option("#lrCase","distinct")
    check("checked","C$50")
    p.select_option("#lrCase","rotated")
    check("review","Needs proof")
    p.press('[data-choice="separate"]',"Enter")
    check("manual","C$50")
    p.select_option("#lrCase","changed")
    check("checked","C$78")
    p.select_option("#lrCase","rotated")
    check("manual","Study group")
    p.press("#lrLabels summary","Enter")
    p.select_option("#lrMemo","Roommates")
    p.select_option("#lrCategory","Dining")
    check("manual","Roommates")
    p.select_option("#lrCase","changed")
    check("checked","Dining")
    p.select_option("#lrCase","rotated")
    check("manual","Roommates")
    p.press('[data-choice="undo"]',"Space")
    check("review","Needs proof")
    with p.expect_download() as dl:
        p.press("#lrDownload","Enter")
    assert json.loads(dl.value.path().read_text())["expected"]["CAD"] is None
    p.press('.lr-nav [href="#reconcile/fills"]',"Enter")
    p.wait_for_selector('#lrCase option[value="reconnect"]',state="attached")
    check("checked","US$500")
    p.press("#lrNext","Enter")
    check("open","Step 0 of 4")
    p.press("#lrNext","Enter")
    p.press("#lrCursor","ArrowRight")
    check("open","Step 2 of 4")
    assert "US$750" in p.inner_text("#lrComparison")
    p.press("#lrCursor","End")
    p.select_option("#lrCase","missing")
    check("mismatch","US$750")
    p.select_option("#lrCase","correction")
    check("checked","US$550")
    p.press('.lr-nav [href="#reconcile/portfolio"]',"Enter")
    p.wait_for_selector('#lrSave')
    check("checked","C$1,823")
    p.select_option("#lrCase","gap")
    check("review","Unverified")
    assert p.is_disabled("#lrSave")
    p.press('[data-vote="review"]',"Enter")
    with p.expect_download() as dl:
        p.press("#lrSave","Enter")
    path = dl.value.path()
    p.reload()
    p.wait_for_selector("#lrSave")
    assert p.is_disabled("#lrSave")
    p.set_input_files("#lrFile",path)
    p.get_by_text("Handoff opened.",exact=False).wait_for()
    assert p.input_value("#lrCase") == "gap"
    forged = json.loads(path.read_text())
    forged["close"]["value"] = 182300
    p.set_input_files("#lrFile",dict(name="wrong.json", mimeType="application/json",buffer=json.dumps(forged).encode()))
    p.get_by_text("Your review is unchanged.",exact=False).wait_for()
    assert p.input_value("#lrCase") == "gap"
    p.press("#lrContinue","Enter")
    check("checked","C$1,823")
    p.press('[data-vote="verified"]',"Enter")
    p.press("#lrContinue","Enter")
    check("checked","C$1,830.56")
    assert not writes and not errors, (writes,errors)
    assert p.context.storage_state(indexed_db=True)==baseline
    p.close()
    print("Ledger review passed",width,theme,flush=True)


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for width,theme in [(390,"light"),(1440,"dark"),(320,"dark"),(768,"light")]:
        visit(browser,width,theme)
    browser.close()
