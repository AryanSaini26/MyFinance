"""Orders replay uses only isolated fixtures. Check real guest holdings stay unchanged."""
from pathlib import Path
exec(Path("scripts/studio-ui.py").read_text().split("\nwith sync_playwright() as pw:")[0])


def check(browser, width, theme):
    phone = width < 500
    page = browser.new_page(viewport=dict(width=width, height=850), has_touch=phone,
                            color_scheme=theme, reduced_motion="reduce")
    page.set_default_timeout(5000)
    page.add_init_script("window.WebSocket=class {constructor(){throw Error()} }")
    errors, writes = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/*", fixtures)
    text, select = page.inner_text, page.select_option
    use = page.tap if phone else page.click
    checked = "#fillStudy [role=radio][aria-checked=true]"

    def verify(index, state, *words):
        current = page.locator(checked)
        assert current.count() == 1
        assert current.get_attribute("data-arrival") == str(index)
        assert current.get_attribute("tabindex") == "0"
        assert page.locator("#fillStudy [role=radio][tabindex='0']").count() == 1
        assert current.get_attribute("data-check") == state
        assert page.get_attribute("#fsReceipt", "data-check") == state
        receipt = text("#fsReceipt")
        for word in words:
            assert word in receipt, (word, receipt)
        assert not errors, errors
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
        assert page.locator("#fillStudy").evaluate("""root => [root, ...root.querySelectorAll(
          'button, .fs-head, #fsReceipt, .fs-comparison, dl, select'
        )].every(el => el.scrollWidth <= el.clientWidth + 1)"""), (width, state)
        assert page.locator("#fillStudy button").evaluate_all(
            "buttons => buttons.every(b => b.getBoundingClientRect().height >= 44)")

    # Cover both a deep link into an empty guest workspace and an existing
    # guest trade. The sample order must never enter the account's trade list.
    seeded = width in (390, 1440)
    if seeded:
        page.goto(base + "/myfinance/#markets")
        page.wait_for_selector("#plot svg")
        use("#buy")
        page.fill("#qty", "0.01")
        use("#reviewOrder")
        use("#confirm")
        page.get_by_text("$9,999.53", exact=True).first.wait_for()
        use("a[href='#history/fill-study']")
    else:
        page.goto(base + "/myfinance/#history/fill-study")
    page.wait_for_selector("#fsReceipt")
    page.wait_for_function("document.getElementById('fillStudyStyles')?.sheet != null")
    assert page.url.endswith("#history/fill-study")
    assert "Fictional" in text("#fsToggle")
    assert page.get_attribute("#fsToggle", "aria-expanded") == "true"
    assert page.locator("#fillStudy [role=radio]").count() == 5
    assert page.locator("#trades .row").count() == int(seeded)
    assert page.locator("#resting .row").count() == 0
    history = text("#trades")
    storage = page.evaluate("JSON.stringify(localStorage)")
    page.on("request", lambda r: writes.append(r.method) if r.method not in ("GET", "HEAD") else None)
    verify(2, "size", "Waiting", "If partial", "60% possible", "0.02 BTC", "$0.90", "$1,801.38")
    # Measure an actual press. Touch browsers may retain :active for a
    # frame after tap(), so measuring only after release misses shrinkage.
    current = page.locator(checked)
    current.scroll_into_view_if_needed()
    rect = current.bounding_box()
    page.mouse.move(rect["x"]+rect["width"]/2, rect["y"]+rect["height"]/2)
    page.mouse.down()
    try:
        pressed = current.bounding_box()
        assert pressed["height"] >= 44 and pressed["height"] >= rect["height"] - 0.1, (width, rect, pressed)
    finally:
        page.mouse.up()
    page.locator(checked).press("ArrowDown")
    assert page.locator(checked + ":focus").count() == 1
    verify(3, "price", "$5 above", "0% filled", "$0.00")
    select("#fsSpread", "2")
    verify(3, "full", "Filled", "exactly at", "100% filled", "$3,002.40")
    select("#fsDepth", "75")
    verify(3, "size", "0.045 BTC", "90% possible", "0.005 BTC")
    select("#fsDepth", "0")
    verify(3, "empty", "Nothing remains", "0% filled")
    use("#fsReset")
    verify(2, "size", "60% possible")
    use("[data-arrival='0']")
    verify(0, "full", "$3,001.50")
    page.locator(checked).press("End")
    verify(4, "full", "1500 ms")
    page.locator(checked).press("ArrowRight")
    verify(0, "full", "$18 below")
    select("#fsSpread", "40")
    use("[data-arrival='1']")
    verify(1, "price", "above the limit")
    for mode, message in [("stale", "15 seconds old"), ("missing", "No quote arrived")]:
        select("#fsFeed", mode)
        verify(1, mode, "Waiting", message, "0% filled")
        assert "$" not in text(".fs-tape")
        assert text(".fs-tape").count("—") == 10
        assert page.locator(f"#fillStudy [data-arrival][data-check='{mode}']").count() == 5
    page.locator("#fsToggle").press("Enter")
    assert page.is_hidden("#fsPanel")
    page.locator("#fsToggle").press("Space")
    verify(1, "missing", "No quote arrived")
    use("#fsReset")
    verify(2, "size", "60% possible")
    assert text("#trades") == history and not text("#resting").strip()
    assert page.evaluate("JSON.stringify(localStorage)") == storage
    assert not writes, writes
    page.goto(base + "/myfinance/#history")
    page.wait_for_selector("#fsToggle[aria-expanded=false]")
    assert page.is_hidden("#fsPanel")
    assert page.locator("#fillStudyStyles").count() == 1
    use("#fsToggle")
    verify(2, "size", "60% possible")
    assert text("#trades") == history and not errors, errors
    page.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for width, theme in [(320, "light"), (390, "dark"), (768, "dark"), (1440, "light")]:
        check(browser, width, theme)
    browser.close()
    print("Order replay · touch, keyboard, fresh/stale/missing and guest isolation passed")
