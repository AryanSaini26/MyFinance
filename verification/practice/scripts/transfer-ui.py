"""Review two local brokerage files with no statement writes or outgoing data."""
from pathlib import Path
exec(Path("scripts/studio-ui.py").read_text().split("\nwith sync_playwright() as pw:")[0])


def visit(browser, width, theme):
    p = browser.new_page(viewport={"width": width, "height": 900}, color_scheme=theme,
                         reduced_motion="reduce")
    p.set_default_timeout(10000)
    errors, writes = [], []
    p.on("pageerror", lambda error: errors.append(str(error)))
    p.on("request", lambda r: writes.append(r.url) if r.method != "GET" or "PrivateExample" in r.url else None)
    p.route("**/*", fixtures)
    p.add_init_script("window.WebSocket=class {constructor(){throw Error()} }")
    p.goto(base+"/myfinance/#decisions/transfers")
    p.wait_for_selector("#txTotal")
    p.wait_for_function("!!document.querySelector('#transferStyle').sheet")
    p.evaluate("document.fonts.ready")
    start = p.context.storage_state()

    def fits():
        assert not errors and not writes, (errors, writes)
        assert p.evaluate("""() => document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll('.tx :is(summary,p,h3,button,li)')].every(
            e=>!e.clientWidth || e.scrollWidth <= e.clientWidth+1)"""), (width, p.inner_text(".tx"))

    fits()
    assert "12.70 more" in p.inner_text("#txTotal")
    p.fill("#txRate","0.8")
    assert "97.30 less" in p.inner_text("#txTotal")
    p.fill("#txRate","NaN")
    assert "positive" in p.inner_text("#txTotal")
    p.press('[data-tx="1"]',"Enter")
    assert p.is_disabled("#txConfirm") and not p.locator("#txTotal").count()
    fits()
    for value in ("I2", "I1"):
        p.select_option("#txSelect",value)
        p.press("#txConfirm","Enter")
    assert "O1 to I2" in p.inner_text("#txPairs")
    assert p.locator("#txTotal").is_visible()
    p.press("#txUndo","Enter")
    assert not p.locator("#txTotal").count()
    p.press("#txLoad","Enter")
    with p.expect_download() as d:
        p.press("#txTemplate","Enter")
    h,b,o,i,s=d.value.path().read_text().replace("FUND","PrivateExample").splitlines()
    def upload(a,b):
        p.set_input_files("#txFiles", [dict(name="local.csv",mimeType="text/csv",buffer=("\n".join(doc)).encode())
                                      for doc in (a,b)])
    upload([h,i,s],[h,b,o])
    p.wait_for_selector("#txTotal")
    assert "Enter a quote" in p.inner_text("#txTotal")
    assert "PrivateExample" in p.inner_text("#txPairs")
    p.press("#txInspect summary","Enter")
    # The browser dispatches the details toggle event after the key event.
    p.wait_for_selector("#txInspect[open] #txExport:enabled")
    fits()
    with p.expect_download() as out:
        p.press("#txExport","Enter")
    fixture=out.value.path().read_text()
    assert "PrivateExample" not in fixture and "1375.00" not in fixture and "Asset1" in fixture
    upload([h,i,s],[h,b,o,i.replace("USD,0","USD,1")])
    p.wait_for_function("""() => { const text=document.querySelector("#txMsg").textContent;
      return !!text && text !== "Reading locally…"; }""")
    assert not p.locator("#txResults").inner_text().strip()
    assert not writes and not errors and p.context.storage_state()==start, (writes,errors)
    p.close()
    print("Transfer review passed",width,theme,flush=True)


with sync_playwright() as pw:
    engine=os.getenv("TRANSFER_BROWSER","chromium")
    browser=getattr(pw,engine).launch(executable_path=os.getenv("CHROMIUM_PATH") if engine=="chromium" else os.getenv("TRANSFER_EXE"))
    for width,theme in ((320,"light"),(390,"dark"),(768,"light"),(1440,"dark")):
        visit(browser,width,theme)
    browser.close()
