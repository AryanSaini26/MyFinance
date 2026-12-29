"""Run the real static replay offline. No accounts or outside requests."""
import os
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path("public").resolve()
origin = "https://practice.test"
base = origin + "/myfinance/committee/replay/"


def serve(route):
    path = urlsplit(route.request.url).path
    target = (root / path.lstrip("/")).resolve()
    if target.is_dir():
        target /= "index.html"
    if route.request.url.startswith(origin + "/") and target.is_relative_to(root) and target.is_file():
        return route.fulfill(path=target)
    return route.abort()


with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for width, mode in [(320, "light"), (390, "dark"), (768, "light"), (1440, "light")]:
        p = b.new_page(viewport={"width": width, "height": 900}, color_scheme=mode,
                       reduced_motion="reduce")
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.route("**/*", serve)
        p.set_default_timeout(6000)
        p.goto(base)

        def fits(name):
            assert not errors, errors
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth"), (width, name)
            if os.getenv('REVIEW_SHOTS'):
                p.screenshot(path=f"{os.environ['REVIEW_SHOTS']}/{name}{width}.png", full_page=True)

        def click(name):
            p.get_by_role("button", name=name, exact=True).click()

        p.locator("#choose").wait_for()
        assert "2,800" not in p.locator("body").inner_text()
        fits("start")
        p.get_by_role("radio").first.check()
        click("Lock rule and reveal")
        assert "$400 ahead" in p.locator(".headline").first.inner_text()
        click("Protect later purchases")
        assert "$200 behind" in p.get_by_role("status").inner_text()
        assert "$400 ahead" in p.locator(".headline").first.inner_text()
        fits("reveal")
        with p.expect_download() as download:
            click("Export review")
        click("New round")
        p.locator("#local").set_input_files(download.value.path())
        p.get_by_role("radio").last.check()
        click("Lock rule and reveal")
        assert "$200 behind" in p.locator(".headline").first.inner_text()
        click("Edit case")
        click("Add order")
        fits("editor")
        p.get_by_role("button", name="Remove").last.click()
        p.locator("[name=initial]").fill("0")
        click("Use case and start round")
        assert "shortfall" in p.get_by_role("alert").inner_text()
        p.locator("[name=initial]").fill("2000")
        p.locator("[name=name]").first.fill("<img onerror=alert(42)>")
        click("Use case and start round")
        assert p.locator("main img").count() == 0
        assert p.get_by_text("<img onerror=alert(42)>").count() == 1
        p.locator("#local").set_input_files({"name": "bad.json", "mimeType": "application/json", "buffer": b"{"})
        p.get_by_text("Invalid JSON", exact=False).wait_for()
        assert not errors, errors
        p.goto(origin + "/myfinance/committee/history/")
        p.get_by_text("Unresolved", exact=True).wait_for()
        fits("gap")
        click("Next update")
        assert p.get_by_text("Records linked", exact=True).count() == 1
        click("Next update")
        assert p.get_by_text("Unresolved", exact=True).count() == 1
        assert "$4,000" in p.locator(".headline").inner_text()
        fits("reopened")
        print(f"Replay passed at {width}, {mode}")
        p.close()
    b.close()
