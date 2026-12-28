"""Two independent pages use the same sample IndexedDB history."""
from pathlib import Path
exec(Path("scripts/studio-ui.py").read_text().split("\nwith sync_playwright() as pw:")[0])

def payments(browser,width,theme):
    context=browser.new_context(viewport={"width":width,"height":860},
        color_scheme=theme,reduced_motion="reduce",has_touch=width<480)
    context.add_init_script("window.WebSocket=class {constructor(){throw Error()}}")
    errors=[]
    context.on("request",lambda r:errors.append(r.method) if r.method!="GET" else None)
    context.route("**/*",fixtures)
    def open_sample():
        p=context.new_page()
        p.on("pageerror",lambda e:errors.append(str(e)))
        p.set_default_timeout(9000)
        p.goto(base+"/myfinance/#activity/bills")
        p.click("#twoPayments")
        p.locator(".ph-amount").wait_for()
        return p
    p=open_sample()
    q=open_sample()
    def due(value):
        p.wait_for_function("n => document.querySelector('.ph-amount strong')?.textContent==='C$'+n",arg=value)
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    due(80)
    p.click("[data-edit=first]")
    due(30)
    q.click("[data-edit=second]")
    q.wait_for_selector(".pay-record [role=alert]")
    q.click("[data-refresh]")
    q.wait_for_selector(".ph-amount")
    assert "C$30" in q.inner_text(".ph-amount")
    p.click("[data-edit=second]")
    due(20)
    p.click("[data-edit=first]")
    due(70)
    assert "C$2,805" in p.inner_text("#sampleTotals")
    p.click(".ph-bottom a")
    p.wait_for_selector(".link-bill")
    assert "C$70" in p.inner_text(".link-bill")
    p.click(".link-bill")
    due(70)
    p.reload()
    p.click("#twoPayments")
    due(70)
    assert "C$50 unlinked" in p.inner_text(".pay-record ol")
    assert p.locator(".ph-payment").count()==2
    if os.getenv("PAYMENT_SHOTS"):
        p.locator(".pay-record").screenshot(path=os.environ["PAYMENT_SHOTS"]+"/payments"+str(width)+".png")
    p.click("[data-edit=adjust]")
    due(65)
    p.click("[data-edit=reset]")
    due(80)
    assert not errors,errors
    context.close()

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for w,t in ((320,"light"),(390,"dark"),(768,"light"),(1440,"dark")):
        payments(b,w,t)
    b.close()
