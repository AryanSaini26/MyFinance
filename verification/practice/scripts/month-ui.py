"""Exercise the browser-local brokerage check. Reject all unexpected network activity."""
import json
import os
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path("public").resolve()
base = "https://practice.test/myfinance/committee/month/"
folder = root / "myfinance/committee/month"
errors = []
loaded = False

def route(req):
    url = req.request.url
    file = (root / urlsplit(url).path.lstrip('/')).resolve()
    if file.is_dir():
        file /= "index.html"
    if loaded or not url.startswith("https://practice.test/") or not file.is_relative_to(root) or not file.is_file():
        errors.append(url)
        return req.abort()
    return req.fulfill(path=file)

def shot(page, name):
    assert not errors, errors
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), name
    if os.getenv("REVIEW_SHOTS"):
        page.screenshot(path=f"{os.environ['REVIEW_SHOTS']}/{name}{page.viewport_size['width']}.png",
                        full_page=True)

def attach(field, text):
    page.set_input_files("#" + field, dict(name='account_secret.csv', mimeType='text/csv', buffer=text.encode()))

with sync_playwright() as pw:
    kind = os.getenv("MONTH_BROWSER", "chromium")
    browser = getattr(pw, kind).launch(executable_path=os.getenv("CHROMIUM_PATH") if kind=='chromium' else None)
    for width in (320, 365, 366, 390, 430, 768, 1440):
        loaded = False
        page = browser.new_page(viewport={'width':width,'height':844}, color_scheme='dark' if width in (320,430) else 'light')
        page.set_default_timeout(6000)
        page.on("pageerror",lambda ex:errors.append(str(ex)))
        page.on('dialog',lambda d:d.accept())
        page.route("**/*",route)
        page.goto(base)
        page.wait_for_selector("#items button", state="attached")
        page.wait_for_selector("#evidence .headline")
        page.evaluate("document.fonts.ready")
        loaded = True
        assert '2 units short' in page.inner_text('#evidence')
        shot(page,"month")
        page.click("#demo")
        assert page.url == base+"?example=corrected"
        assert "All reported items agree" in page.inner_text("#title")
        page.click("#demo")
        assert page.url == base+'?example=dividend'
        assert 'USD cash reopened' in page.inner_text('#title')
        assert "US$6.40 short" in page.inner_text("#evidence")
        shot(page, "dividend")
        page.click("#demo")
        assert "Resolved" in page.inner_text("#evidence")
        page.select_option('#version','0')
        assert '2 units short' in page.inner_text('#evidence')
        assert page.locator('#next').is_disabled()
        page.click("#import")
        shot(page,"import")
        data = {k:(folder/(k+'.csv')).read_text().replace('Demo','private123') for k in ('opening','activity','closing')}
        for k,v in data.items():
            attach(k,v)
        page.click('#upload [type=submit]')
        page.get_by_text("Local review",exact=True).wait_for()
        assert 'private123' not in page.locator("body").inner_text()
        page.click("#revise")
        attach("activity",data["activity"].replace("private123","wrong"))
        attach("closing",data["closing"])
        page.click('#upload [type=submit]')
        page.get_by_text("Previous review kept.",exact=False).wait_for()
        assert "2 units short" in page.inner_text("#evidence")
        page.click("#cancel")
        page.click("#next")
        attach("activity",data["activity"].splitlines()[0]+"\n2026-11-30,private123,NoActivity,,,CAD,,0")
        attach("closing",data["closing"].replace("10-31","11-30"))
        page.click('#upload [type=submit]')
        page.locator("#carry button").wait_for()
        assert "2 units short" in page.inner_text("#carry")
        with page.expect_download() as download:
            page.click("#export")
        report = download.value.path().read_text()
        assert 'private123' not in report and 'RAIL' not in report
        assert '2026-11-30' in report
        with page.expect_download() as download:
            page.click("#save")
        file = download.value.path()
        assert len(json.loads(file.read_text())['entries']) == 2
        assert not page.locator("#copy").is_visible()
        assert "?" not in page.url
        page.click("#reset")
        assert "Clear 2 local versions?" in page.inner_text("#clearTitle")
        page.click("#keep")
        assert page.locator("#version option").count() == 2
        page.click("#reset")
        with page.expect_download() as another:
            page.click("#saveFirst")
        assert another.value.path().read_bytes() == file.read_bytes()
        page.click("#discard")
        assert page.locator("#version option").count() == 1
        assert page.evaluate("document.activeElement.id === 'source'")
        assert 0 <= page.locator("#source").bounding_box()["y"] < 844
        page.set_input_files("#review-file", file)
        page.locator('#carry button').wait_for()
        page.click('#carry button')
        assert "2 units short" in page.inner_text("#evidence")
        assert page.evaluate("!localStorage.length && !sessionStorage.length")
        shot(page,"prior")
        page.close()
        print(f"Month view passed at {width}px",flush=True)
    loaded = False
    page = browser.new_page()
    page.route("**/*",route)
    page.goto(base+"?example=corrected")
    page.wait_for_selector("#items button", state="attached")
    page.wait_for_selector("#evidence .headline")
    assert "All reported items agree" in page.inner_text("#title")
    assert "Resolved" in page.inner_text("#evidence")
    assert page.locator("#version option").count()==2
    page.click("#demo")
    assert 'USD cash reopened' in page.inner_text('#title')
    assert not errors,errors
    browser.close()
