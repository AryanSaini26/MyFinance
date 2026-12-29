"""Test receipt corrections and review surfaces with local browser fixtures."""
from pathlib import Path

exec(Path("scripts/account-ui.py").read_text().split("with sync_playwright()")[0])

def check(page, name):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), name
    if os.getenv("REVIEW_SHOTS"):
        page.screenshot(path=f"{os.environ['REVIEW_SHOTS']}/{name}{page.viewport_size['width']}.png")

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for width in (320, 360, 768, 1024, 1366):
        page = browser.new_page(viewport=dict(width=width, height=900))
        page.set_default_timeout(12000)
        page.route("**/*", serve)
        page.add_init_script("window.WebSocket=class {constructor(){throw Error()} }")
        page.goto(base+"/myfinance/committee/month/receipts/")
        page.wait_for_selector("#finding h2")
        assert "64 possible" in page.inner_text("#finding")
        check(page, "receipts")
        for expected in ("20 possible","10 possible","6 possible","3 possible","One possible"):
            page.click("#next")
            assert expected in page.inner_text("#finding")
        page.select_option("[data-key=Jun]", "A")
        assert "Records conflict" in page.inner_text("#finding")
        page.select_option("#version", "3")
        assert "6 possible" in page.inner_text("#finding")
        assert page.is_disabled("[data-key=Jan]")
        page.select_option("#version", "6")
        page.select_option("[data-key=period]", "pending")
        assert "Need records" in page.inner_text("#finding")
        check(page, "pending")

        page.goto(base+"/myfinance/committee/imports/")
        assert page.locator("#shuffle").bounding_box()["y"] < page.locator(".pair-map").bounding_box()["y"]
        page.click("#shuffle")
        assert 60 <= page.locator(".pair-map svg").bounding_box()["height"] <= 190
        check(page,"fx")

        page.goto(base+"/myfinance/#classic")
        frame = page.frame_locator(".classic-view")
        frame.locator("#watch button").first.wait_for()
        if width <= 880:
            assert not page.is_visible("#jump") and not page.is_visible("#marketNav")
            assert page.locator(".classic-view").bounding_box()["y"] < 174
        check(page, "classic")
        page.emulate_media(forced_colors="active")
        page.goto(base+"/terminal/")
        page.wait_for_selector("#watch button")
        for side in ["sell","buy"]:
            page.click("#"+side)
            page.focus("#pause")
            selected = page.locator(".pair [aria-pressed=true]")
            assert selected.get_attribute("id")==side
            assert selected.evaluate("el => getComputedStyle(el).borderTopStyle")=="double"
            assert page.locator(".pair [aria-pressed=false]").evaluate("el => getComputedStyle(el).borderTopStyle")!="double"
        page.close()
        print(width, "receipts, FX, Classic, forced-color selection passed", flush=True)
    browser.close()
