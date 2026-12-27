"""Offline checks for cash reservations, instrument choices and close timestamps."""
from pathlib import Path
from datetime import datetime, timezone
from urllib.parse import urlsplit
from playwright.sync_api import expect

exec(Path('scripts/account-ui.py').read_text().split("with sync_playwright()")[0])

# Keep the clock and provider fixtures aligned even across a real 15-minute close.
end = 1_800_000_000_000
stamp = end + 120000
stocks = ["AAPL", "NVDA", "MSFT", "TSLA", "AMZN"]


def fixtures(route):
    url = urlsplit(route.request.url)
    if url.path.startswith("/api/closes/"):
        day = stamp // 86400000
        return route.fulfill(json=dict(
            symbol=url.path.split("/")[-1], source="Kraken", rows=[
                dict(d=datetime.fromtimestamp((day+i-204)*86400, timezone.utc).date().isoformat(),
                     p=90000 + i*30 + math.sin(i/9)*5000) for i in range(204)
            ],
        ))
    if not url.path.startswith("/api/markets/"):
        return serve(route)
    symbol, kind = url.path.split("/")[-2:]
    source = "trade[XYZ]" if symbol in stocks else "Hyperliquid"
    if kind == "book":
        return route.fulfill(json=dict(
            symbol=symbol, source=source, at=stamp, bid=90999000000, ask=91000000000,
            buySize=3000000, sellSize=3000000,
        ))
    if symbol == "AVAX" or outage:
        return route.fulfill(status=429, json={})
    mixed = symbol == "BTC" and not url.query
    count, step = {"1D": (96, 900000), "1W": (168, 3600000), "1M": (180, 14400000)}[kind]
    return route.fulfill(
        headers={"X-Market-Recovery": "timeout"} if mixed else {},
        json=dict(source="Kraken" if mixed else source,
                  points=[[stamp // step * step - (count-1-i)*step, 92000-20*i] for i in range(count)]),
    )


def check_cash(page, selector, cash, reserved, available):
    expect(page.locator(selector + " strong")).to_have_text([cash, reserved, available])


def buy(page, qty, limit=False):
    if limit:
        page.select_option("#orderType", "limit")
        page.fill("#limitPx", "90000")
    page.fill("#qty", qty)
    page.click("#reviewOrder")
    page.click("#confirm")


def check_market_alerts(browser):
    # Keep the same browser across local guest and signed identities. The price
    # stream is synthetic. There should be no new endpoints or order requests.
    page = browser.new_page(viewport={"width": 390, "height": 810}, reduced_motion="reduce")
    page.set_default_timeout(5000)
    scope = None
    writes, errors, books = [], [], []

    def routes(route):
        path = urlsplit(route.request.url).path
        if route.request.url == "https://api.hyperliquid.xyz/info":
            # The existing chart retries a delayed window after a clock jump.
            assert route.request.post_data_json["type"] == "candleSnapshot"
            return route.abort()
        if route.request.method != "GET":
            writes.append(path)
        if path.endswith("/book"):
            books.append(path)
        if path == "/api/practice/session":
            return route.fulfill(json={"signedIn": scope is not None})
        if path == "/api/practice/replay":
            return route.fulfill(json={"revision": None, "state": None})
        if path == "/api/practice/account":
            return route.fulfill(json=dict(revision="fixture", watchScope=scope, state=dict(months={}, fills=[])))
        return fixtures(route)

    page.route("**/*", routes)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script(f"window.now = {stamp}; Date.now = () => window.now;")
    page.add_init_script("""window.WebSocket = class { constructor() { window.stream = this; } close() {} };
      window.tick = mid => {
        const levels = [mid - 0.5, mid + 0.5].map(px => [{px: String(px), sz: "3"}]);
        const data = {coin:"ETH", time: ++window.now, levels};
        window.stream.onmessage({data: JSON.stringify({channel:"l2Book", data})});
      };""")
    page.goto(base + "/myfinance/#markets/ETH/1W")
    key = "myfinance.watch.v1."

    def saved(owner):
        return page.evaluate("k => JSON.parse(localStorage.getItem(k))", key + owner)

    def pinned(expected):
        expect(page.locator("#pinAsset")).to_have_attribute("aria-pressed", str(expected).lower())

    def set_price():
        page.click("#editAlerts")
        page.fill("#alertPrice", "91000")
        page.click("#setAlert")
        expect(page.locator("#watchNotice")).to_contain_text("ETH alert set")

    pinned(False)
    page.click("#pinAsset")
    page.fill("#qty", "0.01")
    page.click("#editAlerts")
    expect(page.locator("#rememberAlert")).not_to_be_checked()
    page.click('[data-step="-1"]')
    expect(page.locator("#alertDirection")).to_have_value("below")
    page.click('[data-step="1"]')
    expect(page.locator("#alertDirection")).to_have_value("above")
    page.fill("#alertPrice", "90999")
    page.click("#setAlert")
    expect(page.locator("#alertError")).to_contain_text("above the current midpoint")
    assert saved("guest") is None
    page.fill("#alertPrice", "91000")
    page.check("#rememberAlert")
    page.click("#setAlert")
    expect(page.locator("#qty")).to_have_value("0.01")
    assert saved("guest")["pins"] == ["ETH"]
    assert len(saved("guest")["alerts"]) == 1
    page.reload()
    pinned(True)
    expect(page.locator("#mark")).to_have_text("$90,999.50")
    page.click("#editAlerts")
    expect(page.locator("#alertList")).to_contain_text("ETH above $91,000.00")
    page.context.set_offline(True)
    expect(page.locator("#setAlert")).to_be_disabled()
    expect(page.locator("#alertVenue")).to_contain_text("Offline")
    page.context.set_offline(False)
    page.evaluate("window.now += 13000")
    expect(page.locator("#alertVenue")).to_contain_text("Waiting for a fresh quote")
    page.evaluate("tick(91001)")
    expect(page.locator("#alertMark")).to_have_text("$91,001.00")
    expect(page.locator("#alertList")).to_contain_text("Watching")
    page.keyboard.press("Escape")
    expect(page.locator("#editAlerts")).to_be_focused()
    page.evaluate("tick(90999)")
    expect(page.locator("#mark")).to_have_text("$90,999.00")
    page.evaluate("window.scrollTo({top:document.body.scrollHeight, behavior:'instant'})")
    page.evaluate("tick(91000)")
    expect(page.locator("#watchNotice")).to_contain_text("ETH crossed above $91,000.00")
    expect(page.locator("#watchNotice")).to_be_in_viewport()
    assert saved("guest")["alerts"] == []
    page.click("#watchNotice button")
    page.evaluate("tick(90999)")
    expect(page.locator("#mark")).to_have_text("$90,999.00")
    set_price()
    page.evaluate("window.now += 86400000")
    expect(page.locator("#watchNotice")).to_contain_text("Price alert expired")
    assert saved("guest")["alerts"] == []

    scope = "a" * 64
    page.reload()
    pinned(False)
    page.click("#editWatch")
    page.check('#watchDialog [value="NVDA"]')
    page.check("#rememberWatch")
    page.click('#watchDialog [type="submit"]')
    set_price()
    assert saved(scope)["pins"] == ["NVDA"] and saved("guest")["pins"] == ["ETH"]
    scope = "b" * 64
    page.reload()
    expect(page.locator("#editAlerts b")).to_be_empty()
    page.click("#editWatch")
    expect(page.locator("#rememberWatch")).not_to_be_checked()
    expect(page.locator('#watchDialog [value="NVDA"]')).not_to_be_checked()
    page.keyboard.press("Escape")
    scope = ""
    page.reload()
    pinned(False)
    page.click("#editWatch")
    expect(page.locator("#watchDialog")).to_contain_text("This tab only")
    expect(page.locator("#rememberWatch")).to_have_count(0)
    page.keyboard.press("Escape")
    scope = "a" * 64
    page.reload()
    expect(page.locator(".assets b")).to_have_text(["NVDA"])
    page.click("#editAlerts")
    page.click('[data-remove-alert="ETH"]')
    assert saved(scope)["alerts"] == []
    page.keyboard.press("Escape")
    page.click("#editWatch")
    page.click("#resetWatch")
    page.click("#cancelWatch")
    assert saved(scope)["pins"] == ["NVDA"]
    page.click("#editWatch")
    page.click("#resetWatch")
    page.click('#watchDialog [type="submit"]')
    assert saved(scope) is None and saved("guest")["pins"] == ["ETH"]
    scope = None
    page.reload()
    pinned(True)
    page.evaluate("window.now += 30*86400000")
    pinned(False)
    assert saved("guest") is None
    page.evaluate('''() => { Storage.prototype.setItem = function() { throw new Error("full"); }; }''')
    page.click("#editWatch")
    page.check('#watchDialog [value="ETH"]')
    page.check("#rememberWatch")
    page.click('#watchDialog [type="submit"]')
    expect(page.locator("#watchNotice")).to_contain_text("this tab only")
    pinned(True)
    assert saved("guest") is None
    assert not errors and not writes and set(books) == {"/api/markets/ETH/book"}, (errors, writes, books)
    page.close()
    print("Watchlist persistence, scoped accounts, alert crossings, gaps and expiry passed", flush=True)


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    outage = False
    check_market_alerts(browser)
    for width in (320, 390, 768, 1440):
        page = browser.new_page(viewport={"width": width, "height": 900})
        page.set_default_timeout(5500)
        outage = False
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route("**/*", fixtures)
        page.add_init_script(f"window.now = {stamp}; Date.now = () => window.now;")
        page.add_init_script("window.WebSocket = class { constructor() { throw Error() } }")

        def fits():
            assert not errors, errors
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, page.url)

        def go(path):
            page.goto(base + "/myfinance/#" + path)

        # Watchlist edits do not change the ticket or substitute a market.
        go("markets/ETH/1W")
        page.fill("#qty", "0.2")
        page.click("#pinAsset")
        page.click("#watchFilter")
        expect(page.locator(".assets b")).to_have_text(["ETH"])
        page.click("#editWatch")
        page.check('#watchDialog input[value="NVDA"]')
        page.keyboard.press("Escape")
        expect(page.locator("#editWatch")).to_be_focused()
        expect(page.locator(".assets b")).to_have_text(["ETH"])
        page.click("#editWatch")
        page.check('#watchDialog input[value="NVDA"]')
        fits()
        page.click('#watchDialog [type="submit"]')
        expect(page.locator(".assets b")).to_have_text(["ETH", "NVDA"])
        expect(page.locator("#qty")).to_have_value("0.2")
        expect(page.locator("#watchNote")).to_have_text("Equity perpetuals in watchlist · NVDA")
        expect(page.locator("#miniNVDA em")).to_contain_text("%")
        page.click('.assets [href="#markets/NVDA/1W"]')
        expect(page.locator("#marketBasis")).to_contain_text("trade[XYZ] perpetual")
        expect(page.locator(".assets [aria-current] b")).to_have_text("NVDA")
        expect(page.locator("#movement")).to_contain_text("6d 23h")
        page.click("#pinAsset")
        expect(page.locator(".assets b")).to_have_text(["ETH"])
        expect(page.locator("#pinAsset")).to_have_attribute("aria-pressed", "false")
        page.click(".assets a")
        page.click("#pinAsset")
        expect(page.locator(".assets b")).to_have_count(5)
        page.click("#pinAsset")
        page.reload()
        expect(page.locator("#pinAsset")).to_have_attribute("aria-pressed", "false")
        fits()

        page.click("#editAlerts")
        expect(page.locator("#setAlert")).to_be_enabled()
        page.click('[data-step="1"]')
        expect(page.locator("#alertPrice")).to_have_value("91909.50")
        assert page.locator("#alertDialog").evaluate("el => el.scrollWidth <= el.clientWidth")
        page.keyboard.press("Escape")
        expect(page.locator("#editAlerts")).to_be_focused()
        fits()

        # Explicit unsupported symbols must never open an unrelated ticket or chart.
        go("markets/SPY/1D")
        expect(page.locator("#unavailableMarket")).to_contain_text("SPY")
        expect(page.locator("#reviewOrder")).to_have_count(0)
        fits()
        page.click('#unavailableMarket a[href="#stocks/SPY"]')
        expect(page.locator("#listing")).to_have_value("SPY")
        page.press("#lookup", "Enter")
        expect(page.locator("#listing")).to_have_value("SPY")
        go("stocks/QQQQ")
        expect(page.locator("#unavailableMarket")).to_contain_text("QQQQ")
        expect(page.locator("#widget")).to_have_count(0)
        go("stocks")
        expect(page.locator("#listing")).to_have_value("AAPL")
        expect(page.locator("#markets")).to_have_attribute("href", "#stocks/AAPL")
        go("markets/eth/1w")
        expect(page.locator(".assets [aria-current] b")).to_have_text("ETH")
        expect(page.locator("#movement")).to_contain_text("6d 23h")
        page.click(".switches [aria-current]")
        expect(page.locator("#markets")).to_have_attribute("href", "#markets/ETH/1W")
        page.click('#marketNav [href="#performance"]')
        page.click(".start-invest .cta")
        expect(page.locator(".assets [aria-current] b")).to_have_text("ETH")
        page.click('#marketNav [href="#strategies/ETH"]')
        expect(page.locator(".tradeLink")).to_have_attribute("href", "#markets/ETH/1M")
        page.locator("#markets").click()
        expect(page.locator("#movement")).to_contain_text("6d 23h")
        go("markets/NVDA/1M")
        page.click(".switches [aria-current]")
        expect(page.locator("#movement")).to_contain_text("29d 20h")
        go("markets/SOL/1D")
        page.click('#marketNav [href="#strategies/SOL"]')
        expect(page.locator("#desk")).to_have_attribute("data-page", "strategies")
        expect(page.locator(".strategy-choices")).to_contain_text("SOL")
        expect(page.locator(".tradeLink")).to_have_count(0)
        fits()

        go("markets")
        expect(page.locator("#mark")).to_have_text("$90,999.50")
        expect(page.locator("#seriesname")).to_contain_text("Kraken spot")
        expect(page.locator("#chartStatus")).to_contain_text("Orders use Hyperliquid perpetual")
        expect(page.locator("#movement")).to_be_empty()
        page.click("#lineMode")
        expect(page.locator("#movement")).to_be_empty()
        page.fill("#qty", "0.01")
        expect(page.locator("#reviewOrder")).to_be_enabled()
        page.evaluate("window.now += 13000")
        expect(page.locator("#reviewOrder")).to_be_disabled()
        expect(page.locator("#mark")).to_have_text("—")
        page.evaluate("window.now -= 13000")
        expect(page.locator("#reviewOrder")).to_be_enabled()
        fits()

        buy(page, "0.1", limit=True)
        expect(page.locator("#resting .order-reserve")).to_have_text("Reserved US$9,004.50")
        expect(page.locator("#available")).to_have_text("$995.50")
        check_cash(page, "#marketCash", "$10,000.00", "$9,004.50", "$995.50")
        # Skipping layout for the offscreen row shifted the footer under a
        # WebKit click. Its final size must be known before scrolling to it.
        expect(page.locator("#resting .row")).to_have_css("content-visibility", "visible")
        page.click("#performance")
        expect(page.locator(".start-invest h2")).to_have_text("$995.50 ready to invest")
        check_cash(page, "#performanceCash", "$10,000.00", "$9,004.50", "$995.50")
        fits()
        page.click("#performanceCash a")
        page.click("#resting [data-drop]")
        page.click("#confirm")
        expect(page.locator("#resting")).to_contain_text("cancelled")
        page.click("#performance")
        check_cash(page, "#performanceCash", "$10,000.00", "$0.00", "$10,000.00")
        page.click("#markets")
        buy(page, "0.01")
        expect(page.locator("#movement")).to_have_text("-2.07% · 23h 45m")
        buy(page, "0.01", limit=True)
        check_cash(page, "#marketCash", "$9,089.54", "$900.45", "$8,189.09")
        page.click("#performance")
        check_cash(page, "#performanceCash", "$9,089.54", "$900.45", "$8,189.09")
        fits()

        for symbol in ["SOL", "LINK", "AVAX", *stocks]:
            go("markets/" + symbol + "/1D")
            expect(page.locator(".assets [aria-current] b")).to_have_text(symbol)
            expect(page.locator(".strategy-choices")).to_contain_text(symbol)
            assert page.locator(".strategy-choices a").evaluate_all(
                "links => links.map(a => a.hash)"
            ) == ["#strategies/BTC", "#strategies/ETH"]
            if symbol == "AVAX":
                expect(page.locator("#plot")).to_contain_text("Price history unavailable")
                page.fill("#qty", "0.01")
                expect(page.locator("#reviewOrder")).to_be_enabled()
            fits()
        for symbol in ["SPY", "META"]:
            go("stocks/" + symbol)
            page.click("#chooseContract")
            assert page.url.endswith("#stocks/" + symbol)
            expect(page.locator("#contracts")).to_contain_text(symbol)
            expect(page.locator("#contracts a")).to_have_text(stocks)
            fits()
        page.click('#contracts a[href="#markets/NVDA/1D"]')
        expect(page.locator("#marketBasis")).to_contain_text("trade[XYZ] perpetual")
        go("markets/ETH/1D")
        expect(page.locator(".launch")).to_have_attribute("href", "#strategies/ETH")
        expect(page.locator("#movement")).to_have_text("-2.07% · 23h 45m")
        outage = True
        page.evaluate("window.now += 900000")
        go("markets/SOL/1D")
        expect(page.locator("#miniETH em")).to_have_text("Delayed")
        go("markets/ETH/1D")
        expect(page.locator("#chartStatus")).to_contain_text("Delayed chart")
        expect(page.locator("#movement")).to_be_empty()
        fits()

        go("classic")
        expect(page.locator("#classic")).to_have_attribute("aria-current", "page")
        expect(page.locator("#marketNav [aria-current]")).to_have_count(0)
        classic = page.frame_locator(".classic-view")
        expect(classic.locator("#watch button").first).to_be_visible()
        expect(classic.locator("#home")).to_be_hidden()
        expect(classic.locator(".case")).to_be_hidden()
        for control in ("search", "book", "book-account", "theme", "feed"):
            expect(classic.locator("#" + control)).to_be_visible()
        assert classic.locator("html").evaluate("el => el.scrollWidth <= el.clientWidth")
        fits()

        # The first two five-tick closes in the synthetic AAPL book are at
        # seconds 05 and 10. Seconds 01 and 06 are the opens.
        page.goto(base + "/terminal/")
        expect(page.locator("#home")).to_be_visible()
        if width >= 1440:
            expect(page.locator(".case")).to_be_visible()
        page.click("#pause")
        chart = page.locator("#chart")
        chart.evaluate("""el => {
            for (let i = 0; i < 75; i++)
                el.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowLeft"}));
        }""")
        chart.press("Shift+ArrowRight")
        expect(page.locator(".range-measure")).to_contain_text("14:30:05 → 2026-01-05 14:30:10 UTC")
        fits()
        page.close()
        print(width, "cash, venue, symbol handoffs and grouped closes passed", flush=True)
    browser.close()
