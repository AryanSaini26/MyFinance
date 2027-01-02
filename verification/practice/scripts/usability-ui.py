"""Guest study rehearsal. These automated runs provide no human observations."""
import json
from pathlib import Path
exec(Path("scripts/account-ui.py").read_text().split("with sync_playwright()")[0])


def check(browser, width, theme):
    p = browser.new_page(viewport=dict(width=width, height=840), reduced_motion="reduce",
                         color_scheme=theme, locale="en-CA", accept_downloads=True)
    p.set_default_timeout(6000)
    errors, requests, downloads = [], [], []
    p.on("pageerror", lambda error: errors.append(str(error)))
    p.on("request", lambda req: requests.append((req.method, req.url)))
    p.on("download", lambda d: downloads.append(d.suggested_filename))
    p.add_init_script("window.WebSocket=class {constructor(){throw Error()}};window.countCalls=[]")

    def fixture(route):
        path = route.request.url.split("?")[0]
        if path.endswith("/api/practice-health"):
            now = int(time.time()*1000)
            route.fulfill(json=dict(routes=[], at=now, watch=dict(status="healthy", beat=now)))
        elif path.endswith("/signals.mjs"):
            # Spy before the normal webdriver suppression would hide a count call.
            route.fulfill(body="export function count(kind){window.countCalls.push(kind)}",
                          content_type="text/javascript")
        else:
            serve(route)

    def storage():
        return p.context.storage_state(indexed_db=True), p.evaluate("JSON.stringify(sessionStorage)")

    def fit(label):
        p.evaluate("document.fonts.ready")
        assert not errors, errors
        assert p.evaluate("""() => document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll(".us, .us-answer label, .us-evidence, .us-actions, #usTotals")]
            .every(el => el.scrollWidth <= el.clientWidth + 1)"""), (width, theme, label)
        assert not p.locator(".us :is(input[type=file],textarea,[data-write],input[type=text])").count()
        if os.getenv("STUDY_SHOTS") and width in (320, 390, 1440):
            path = Path(os.environ["STUDY_SHOTS"]) / f"{label}-{width}-{theme}.png"
            p.screenshot(path=path, full_page=True, animations="disabled")

    def press(key):
        p.locator("#" + key).press("Enter")

    def choose(i):
        radio = p.locator(".us-answer input").nth(i)
        radio.press("Space")
        assert radio.is_checked()
        press("usNext")

    p.route("**/*", fixture)
    p.goto(base + "/myfinance/#study")
    p.wait_for_selector("#usStart")
    assert not p.locator("[data-study-task], #usTotals, #usDownload").count()
    assert p.locator("#guestStudy").get_attribute("hidden") is None
    before = storage()
    fit("intro")
    press("usStart")
    press("usSkip")
    press("usStop")
    assert "cleared" in p.inner_text("#usTitle") and not downloads
    assert not p.locator("[data-study-task], #usTotals, #usDownload").count()
    press("usAgain")
    press("usStart")
    seen = set()
    for _ in range(3):
        task = p.locator("[data-study-task]").get_attribute("data-study-task")
        assert task not in seen and p.is_disabled("#usNext")
        assert p.evaluate("document.activeElement.id") == "usTitle"
        assert p.evaluate("document.querySelector('#usTitle').getBoundingClientRect().top >= 60")
        seen.add(task)
        if task == "timing":
            assert "May 8" in p.inner_text("#lowEvent")
            press("latePay")
            assert "May 15" in p.inner_text("#lowEvent") and "15" in p.inner_text("#cashReadout")
            p.locator("#inspectDay").press("ArrowRight")
            assert "May 16" in p.inner_text("#dailyValue")
        elif task == "split":
            assert "C$12.50" in p.inner_text("#rcVerdict") and "C$5" in p.inner_text("#rcBoth")
        else:
            assert "Daily activity agrees" in p.inner_text("#rcVerdict")
        if task != "timing":
            p.locator(".us-trail summary").press("Enter")
            assert p.locator(".us-trail .rc-line").first.is_visible()
            p.locator(".us-trail summary").press("Enter")
        fit(task)
        choose({"timing": 1, "complete": 0, "split": 2}[task])
    assert seen == {"timing", "complete", "split"}
    fit("rating")
    choose(3)
    assert not downloads
    fit("summary")
    assert not p.locator("#usCopy, #usDraft").count()
    with p.expect_download() as item:
        press("usDownload")
    assert item.value.suggested_filename == "MyFinance-study.json"
    expected = dict(schema="myfinance.usability.v1", source="automated-test", tasks=3,
                    correct=3, incorrect=0, unsure=0, skipped=0, ease="Easy")
    assert json.loads(item.value.path().read_text()) == expected
    press("usStop")
    press("usAgain")
    press("usStart")
    for _ in range(3):
        task = p.locator("[data-study-task]").get_attribute("data-study-task")
        if task == "timing":
            # Correct amount alone, without changing timing, is not a completed task.
            choose(1)
        elif task == "split":
            choose(3)
        else:
            press("usSkip")
    press("usSkip")
    with p.expect_download() as item:
        press("usDownload")
    assert json.loads(item.value.path().read_text()) == {
        **expected, "correct": 0, "incorrect": 1, "unsure": 1, "skipped": 1, "ease": None}
    assert not p.evaluate("window.countCalls")
    assert before == storage() and not errors, errors
    assert all(method == "GET" and "/count/" not in url for method, url in requests), requests
    p.reload()
    p.wait_for_selector("#usStart")
    assert not p.locator("#usTotals, #usDownload").count()
    press("usStart")
    for _ in range(3):
        press("usSkip")
    assert "Skipped" in p.inner_text("#usTotals") and not p.locator("#usNext").count()
    p.locator(".us a").click()
    p.wait_for_selector("#outlook")
    assert not p.locator(".us").count() and not errors, errors
    assert p.locator("#onTime").get_attribute("aria-pressed") == "true"
    assert "May 8" in p.inner_text("#lowEvent")
    p.close()
    print("Synthetic guest rehearsal passed", width, theme)


def signed_out_only(browser):
    p = browser.new_page()
    p.set_default_timeout(6000)
    writes = []

    def fixture(route):
        url = route.request.url
        if route.request.method != "GET":
            writes.append(url)
            return route.abort()
        if url.endswith("/api/practice/session"):
            return route.fulfill(json={"signedIn": True})
        if url.endswith("/api/practice/account"):
            return route.fulfill(json={"revision":"r1","state":dict(months={}, fills=[], orders=[])})
        if url.endswith("/api/practice/replay"):
            return route.fulfill(json={"revision":None,"state":None})
        return serve(route)

    p.route("**/*", fixture)
    p.goto(base + "/myfinance/#study")
    p.locator("#panel").get_by_text("Open the link in a guest window", exact=False).wait_for()
    assert p.locator("#guestStudy").get_attribute("hidden") is not None
    assert not writes and not p.locator("#usStart").count()
    p.close()


def copy_fixture(browser):
    # Exercise the optional copy path with a local stub. Never post or touch the OS clipboard.
    p = browser.new_page(viewport=dict(width=320, height=800))
    p.set_default_timeout(6000)
    p.add_init_script("""
        Object.defineProperty(navigator, 'webdriver', {get: () => false});
        window.copies = [];
        Object.defineProperty(navigator, 'clipboard', {value: {
            async writeText(s) {
                if (window.copies.length) throw Error('permission denied');
                window.copies.push(s);
            }
        }});
        window.WebSocket = class {constructor(){throw Error()}};
    """)
    p.route("**/*", serve)
    p.goto(base + "/myfinance/#study")
    p.locator("#usStart").click()
    for _ in range(3):
        p.locator("#usSkip").click()
    assert p.evaluate("window.copies") == []
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
    expected = "MyFinance v1 (unverified session) · 0 correct, 0 incorrect, 0 unsure, 3 skipped. Ease: unrated."
    assert p.locator("#usDraft").inner_text() == expected
    assert p.locator("#usDraft ~ p a").get_attribute("href") == "https://github.com/AryanSaini26/MyFinance/issues/76"
    p.locator("#usCopy").press("Enter")
    p.wait_for_selector("#usCopied:text('Nothing was posted')")
    assert p.evaluate("window.copies") == [expected]
    p.locator("#usCopy").click()
    p.wait_for_selector("#usCopied:text('manually')")
    p.locator("#usStop").click()
    assert not p.locator("#usDraft, #usCopy").count()
    p.close()


with sync_playwright() as pw:
    engine = os.getenv("STUDY_BROWSER", "chromium")
    executable = os.getenv("STUDY_BROWSER_PATH") or (os.getenv("CHROMIUM_PATH") if engine == "chromium" else None)
    browser = getattr(pw, engine).launch(executable_path=executable)
    signed_out_only(browser)
    copy_fixture(browser)
    for width, theme in [(390, "dark"), (1440, "light"), (320, "light"), (768, "dark"), (1024, "light")]:
        check(browser, width, theme)
    browser.close()
