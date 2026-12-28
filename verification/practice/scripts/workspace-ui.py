"""Check keyboard navigation and one reversible planning journey at four widths."""
from workspace_nav import navigate
from pathlib import Path
exec(Path("scripts/studio-ui.py").read_text().split('\nwith sync_playwright() as pw:')[0])

def workspace(browser, width):
    p = browser.new_page(viewport=dict(width=width, height=800), reduced_motion="reduce")
    p.set_default_timeout(6500)
    p.route('**/*', fixtures)
    p.add_init_script("window.WebSocket=class {constructor(){throw Error()} }")
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))

    def arrived(name):
        if name == "history":
            # Wait for the deferred panel before checking focus, even on reload.
            p.wait_for_selector("#horizon")
        p.wait_for_function("""key => document.body.dataset.view === key &&
          !document.querySelector('#moreTools').open && document.querySelector('#toolsMenu').hidden &&
          document.activeElement.tagName === 'H1'""", arg=name)
        assert p.evaluate("""() => {
          const h = document.activeElement, r = h.getBoundingClientRect();
          return r.top >= 0 && r.bottom < innerHeight &&
            h.contains(document.elementFromPoint(r.left + r.width/2, r.top + r.height/2)) &&
            document.documentElement.scrollWidth <= innerWidth
        }"""), (width, name)
        assert not errors, errors

    p.goto(base+'/myfinance/#overview')
    p.wait_for_selector("#outlook h2")
    for key in ["strategies","classic","history","replay","status","account","performance"]:
        navigate(p,key)
        arrived(key)
    p.go_back()
    arrived("account")
    p.focus("#moreTools summary")
    p.keyboard.press("Enter")
    p.wait_for_selector("#toolsMenu")
    p.keyboard.press("Tab")
    assert p.evaluate("document.activeElement.closest('#toolsMenu') !== null")
    p.keyboard.press("Escape")
    assert p.evaluate("document.activeElement.matches('#moreTools summary') && !document.querySelector('#moreTools').open")
    for name in ["history","replay","classic","strategies","performance","status"]:
        p.goto(base+"/myfinance/#"+name)
        p.reload()
        arrived(name)
        navigate(p,name)
        arrived(name)

    p.goto(base+"/myfinance/#budget/2026-12")
    p.wait_for_selector("#income")
    assert p.locator("#income").bounding_box()["y"] < 800, width
    p.click("#tryPlan")
    p.click("#plan [data-write]")
    p.click("#dueList summary")
    p.fill("#billAmount","1300")
    p.fill("#due","2026-12-01")
    p.select_option("#billKind",label="Housing")
    p.click("#billForm [data-write]")
    bill = p.locator("[data-pay]").get_attribute("data-pay")
    p.click("#activity")
    arrived("activity")
    p.click(".statement summary")
    p.wait_for_selector("#chooseCSV:enabled")
    p.set_input_files("#statementFile", dict(name="fictional.csv", mimeType="text/csv",
        buffer=b"Date,Amount,Category\n2026-12-01,-1300,Housing"))
    p.wait_for_selector(".review-choice select")
    assert p.is_disabled("#postCSV")
    p.select_option(".review-choice select",bill)
    p.click("#postCSV")
    p.wait_for_selector("#undoCSV")
    assert "1 expense" in p.inner_text("#activityTotal")
    p.select_option("#activityKind", index=2)
    assert "0 expenses" in p.inner_text("#activityTotal")
    assert p.locator("[data-adjust=expense]:visible").count() == 0
    p.get_by_text("No expenses in this category.",exact=True).wait_for()
    p.select_option("#activityKind",index=0)
    assert p.locator("[data-adjust=expense]:visible").count()==1
    p.click("#overview")
    assert "1,600.00" in p.inner_text("#weekReview")
    p.click("#weekReview .review-line a")
    p.click("#undoCSV")
    assert "0 expenses" in p.inner_text("#activityTotal")
    p.click("#budget")
    assert p.locator("[data-pay]").get_attribute("data-pay")==bill
    assert p.inner_text("#available")=="$1,600.00"
    navigate(p,"account")
    arrived("account")
    with p.expect_popup() as popup:
        p.click('.account-mode a[href="/myfinance/privacy/"]')
    popup.value.close()
    p.click('.account-mode a[href^="#budget/"]')
    assert p.locator("[data-pay]").get_attribute("data-pay")==bill
    assert p.input_value("#month")=="2026-12"
    assert not errors, errors
    p.close()
    print(width, "navigation, focus, Activity, rent and undo passed")

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for width in (320,390,768,1440):
        workspace(b, width)
    b.close()
