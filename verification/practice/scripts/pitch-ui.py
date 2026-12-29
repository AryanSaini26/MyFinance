"""Play the paper vote, verify locked decisions, and check the public handoff."""
import os
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path("public").resolve()
base = "https://practice.test/myfinance/committee/pitch/"
errors = []

def route(req):
    url = urlsplit(req.request.url)
    file = (root / url.path.lstrip('/')).resolve()
    if file.is_dir():
        file /= "index.html"
    if url.hostname != 'practice.test' or not file.is_relative_to(root) or not file.is_file():
        errors.append(req.request.url)
        return req.abort()
    return req.fulfill(path=file)

def shot(page, name):
    assert not errors, errors
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), name
    if os.getenv("REVIEW_SHOTS"):
        page.screenshot(path=f"{os.environ['REVIEW_SHOTS']}/{name}{page.viewport_size['width']}.png",
                        full_page=True)

with sync_playwright() as pw:
    kind = os.getenv("PITCH_BROWSER", "chromium")
    browser = getattr(pw, kind).launch(executable_path=os.getenv("CHROMIUM_PATH") if kind=='chromium' else None)
    for width in (320, 390, 768, 1440):
        page = browser.new_page(viewport={'width':width, 'height':860})
        page.set_default_timeout(10000)
        page.route('**/*',route)
        page.on("pageerror",lambda ex:errors.append(str(ex)))
        page.goto(base+"?case=invalid&size=1&token=ignored")
        page.wait_for_selector("#ballot")
        assert page.url==base+"?case=96&size=9500"
        assert "F to buy E" in page.inner_text("h1")
        assert "$37.63" not in page.inner_text("main")
        shot(page, 'pitch')
        page.locator(".reason summary").press("Enter")
        page.fill("#note", "<script>private note</script>")
        page.check("input[value='Switch to E']")
        page.click("#ballot button")
        assert "$37.63 behind" in page.inner_text("h1")
        assert not page.locator("#ballot").count()
        assert page.locator("#note-text").inner_text()=="<script>private note</script>"
        assert not page.locator("#note-text script").count()
        assert "private" not in page.url
        assert page.locator("a.primary").get_attribute("href")==base+"?case=1073&size=9500"
        shot(page,'result')
        page.click("#fills summary")
        assert "12" in page.inner_text("tbody")
        assert "Tick 12" in page.inner_text("figure")
        shot(page,'fills')
        page.click("[data-size='950']")
        assert "$1.16 ahead" in page.inner_text("h1")
        assert "Switch to E at $9,500" in page.inner_text("#exercise")
        with page.expect_download() as download:
            page.click("#download")
        text = download.value.path().read_text()
        assert "private note" in text and "$37.63" in text and base+"?case=1073&size=9500" in text
        assert page.evaluate("!localStorage.length && !sessionStorage.length")
        page.click("a.primary")
        page.wait_for_selector("#ballot")
        assert not page.input_value("#note") and "Case 1073" in page.inner_text("main")
        page.fill("#case", "3360")
        page.click("#choose button")
        assert "Case 3360" in page.inner_text("main")
        assert page.url==base+"?case=3360&size=9500"
        assert not errors, errors
        page.close()
        print(f"Pitch handoff passed at {width}px",flush=True)
    browser.close()
