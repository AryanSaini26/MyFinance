"""Offline controls on narrow and wide pages with the account suite's prices."""
from pathlib import Path
exec(Path('scripts/account-ui.py').read_text().split("with sync_playwright()")[0])

def receipt_loading(browser, fail):
    p=browser.new_page()
    p.set_default_timeout(5000)
    requests=[]
    def fixture(route):
        path=route.request.url.split("?")[0]
        if path.endswith('/api/practice/session'):
            return route.fulfill(json={"signedIn":True})
        if path.endswith('/api/practice/replay'):
            return route.fulfill(json={"revision":None,"state":None})
        if path.endswith('/api/practice/account'):
            fills=[dict(id=str(i),symbol="ETH",units=1000,side="buy",source="Kraken",
                        at=1700000000000+i,px=2500000000) for i in range(27)]
            return route.fulfill(json=dict(revision="test",state=dict(months={},fills=fills)))
        if path.endswith('/myfinance/fill-receipt.mjs'):
            requests.append(route)
            if fail: route.abort()
            return
        serve(route)
    p.route('**/*',fixture)
    p.goto(base+'/myfinance/#history')
    if fail:
        p.get_by_text('Could not load fills.',exact=False).wait_for()
        with p.expect_download() as export:
            p.click('#tradeCSV')
        lines=export.value.path().read_text().splitlines()
        assert len(lines)==28 and lines[1].split(',')[9]==''
    else:
        p.get_by_text("Loading fills…").wait_for()
        first=p.query_selector('#trades')
        p.click('#overview')
        p.wait_for_selector('#outlook')
        requests[0].fulfill(path=root/'myfinance/fill-receipt.mjs')
        p.click('#moreTools summary');p.click('#history')
        p.wait_for_selector('#trades .row')
        assert not first.evaluate("el => el.isConnected || !!el.querySelector('.row')")
        assert p.locator('#trades .row').count()==25
        p.click('#more')
        assert p.locator('#trades .row').count()==27 and not p.is_visible('#more')
        p.locator('#trades summary').last.click()
        p.get_by_text("Size not recorded").wait_for()
        p.get_by_text("Unavailable",exact=True).first.wait_for()
    p.close()

def ticket_drafts(browser):
    """Protect price-only edits. Hidden prices must not prevent order checks."""
    p=browser.new_page(viewport=dict(width=390,height=844))
    p.set_default_timeout(8000)
    p.add_init_script("window.WebSocket=class {constructor(){throw Error()} }")
    order=dict(id="test",side="buy",symbol="BTC",kind="limit",units=1000,
               reserve=5003,limit=50000000000,source="Hyperliquid",status="waiting")
    saved=dict(revision="first",state=dict(months={},fills=[],orders=[order]))
    def fixture(route):
        req=route.request
        if req.url.endswith("/api/practice/session"):
            return route.fulfill(json={"signedIn":True})
        if req.url.endswith("/api/practice/replay"):
            return route.fulfill(json={"revision":None,"state":None})
        if not req.url.endswith("/api/practice/account"):
            return serve(route)
        if req.method=="GET":
            return route.fulfill(json=saved)
        assert req.post_data_json["type"]=="check"
        return route.fulfill(status=412,json={})
    p.route("**/*",fixture)
    p.goto(base+"/myfinance/#markets")
    p.select_option("#orderType","limit")
    p.fill("#limitPx","87000")
    p.evaluate("new BroadcastChannel('mf-practice').postMessage('changed')")
    p.get_by_text("Another tab saved changes.",exact=False).wait_for()
    assert p.input_value("#limitPx")=="87000"
    p.select_option("#orderType","stop")
    p.fill("#stopPx","92000")
    saved["revision"]="newer"
    p.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    p.get_by_text("Your account changed on another device.",exact=False).wait_for()
    assert p.input_value("#stopPx")=="92000"
    with p.expect_request(lambda r:r.method=="POST" and r.url.endswith("/api/practice/account")):
        p.select_option("#orderType","market")
    p.close()

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    ticket_drafts(b)
    for fail in (True, False):
        receipt_loading(b, fail)
    for w in [320,390,768,1440]:
        p=b.new_page(viewport={'width':w,'height':930},color_scheme='dark' if w<768 else 'light')
        p.add_init_script("window.WebSocket=class {constructor(){throw Error()} }")
        p.route('**/*',serve)
        p.set_default_timeout(5500)
        errors=[]
        p.on('pageerror',lambda x:errors.append(str(x)))
        def verify(tag):
            assert not errors,errors
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth"),(w,tag)
            if w in (320,390,1440):p.screenshot(path='/tmp/adv'+tag+str(w)+'.png')
        p.goto(base+'/myfinance/#markets')
        p.locator('#plot svg').wait_for()
        def click(k):p.locator('#'+k).click()
        def fill(k,s):p.locator('#'+k).fill(s)
        p.select_option('#orderType','stop-limit')
        fill('stopPx','92000');fill('limitPx','92001');fill('qty','0.01')
        fill('limitPx','99.1234567')
        assert p.is_disabled('#reviewOrder') and 'decimal' in p.inner_text('#orderHint')
        fill('limitPx','92001')
        assert p.is_enabled('#reviewOrder')
        verify('ticket')
        click('reviewOrder');click('confirm')
        p.locator('#resting [data-drop]').wait_for()
        verify('rest')
        p.locator('[data-drop]').first.click();click('confirm')
        p.select_option('#orderType','limit');fill('limitPx','93000');fill('qty','0.01')
        click('reviewOrder');click('confirm')
        p.get_by_text("Paper order filled.",exact=False).wait_for()
        p.locator('#moreTools summary').click();click('history')
        receipt = p.locator('#trades .fill-body')
        p.locator('#trades summary').press('Enter')
        receipt.wait_for()
        buy = receipt.inner_text()
        assert 'Maximum $93,000.00 · met' in buy and 'Hyperliquid perpetual' in buy
        assert '0.01 × $91,000.00 = $910.00' in buy and 'Ask size' in buy
        assert '$910.00 + $0.46 = $910.46' in buy and '$10,000.00 → $9,089.54' in buy
        assert 'Quote age' in buy and 'UTC' in buy and 'within 12 s limit' in buy
        verify('limit-receipt')
        click('markets')
        p.locator('#plot svg').wait_for()
        click('sell');fill('qty','0.005');click('reviewOrder');click('confirm')
        p.locator('#moreTools summary').click();click('history')
        p.get_by_text('Why this fill?',exact=True).first.click()
        receipt.wait_for()
        sale = receipt.inner_text()
        assert 'Market order' in sale and 'Bid size' in sale and '0.5% price limit' in sale and 'Review book' in sale and 'Spread' in sale and 'Conditions met' in sale
        assert '$455.00 − $0.23 = $454.77' in sale and '$9,089.54 → $9,544.31' in sale
        assert '$454.77 − $455.23 average cost = -$0.46' in sale
        assert receipt.evaluate("el => [el, ...el.querySelectorAll('*')].every(n => n.scrollWidth <= n.clientWidth + 1)")
        verify('sale-receipt')
        click('budget');fill('income','3500');fill('goal','500')
        p.locator('#plan button').click()
        p.locator('#dueList summary').click();fill('billAmount','300')
        p.locator('#billForm button[data-write]').click()
        p.locator('[data-pay]').wait_for()
        verify('bill')
        p.locator('[data-pay]').click();click('confirm')
        p.get_by_text("Bill recorded as paid.",exact=False).wait_for()
        p.locator('#moreTools summary').click();click('classic')
        f=p.frame_locator('.classic-view')
        f.locator('#watch button').first.wait_for()
        if w < 1120:
            complete = f.locator('#watch').evaluate("""el => {
              const box = el.getBoundingClientRect();
              return [...el.querySelectorAll('button')].every(b => {
                const rect = b.getBoundingClientRect();
                return rect.left >= box.right-1 || rect.right <= box.right+1;
              });
            }""")
            assert complete, (w, 'clipped watchlist')
        private = []
        p.on("request", lambda r: private.append(r.url) if "/api/practice/classic" in r.url else None)
        f.locator('#book-account').click()
        f.get_by_text("Sign in to MyFinance to save or restore a practice book.",exact=False).wait_for()
        assert not private, private
        verify('classic')
        f.locator('#closeCloud').click()
        click('status')
        p.get_by_text('Status unavailable.',exact=False).wait_for()
        # Cover the unavailable path above, then verify a populated status view.
        def probe(route):
            now=int(time.time()*1000)
            routes=[dict(route=name,requests=71,errors=0,slow=1,meanMs=82,samples=67,p95UpperMs=200)
                    for name in ['books','markets','account','smoke_books']]
            route.fulfill(json=dict(at=now,watch=dict(status="healthy",beat=now),
                                    routes=routes,replayOK=True,revision='a'*40))
        p.route("**/api/practice-health",probe)
        click('markets')
        click('status')
        p.locator("#probe").wait_for()
        assert p.get_by_text("100.00% of monitored requests",exact=False).count()==1
        assert p.get_by_text("Recent coverage incomplete.",exact=False).count()==1
        assert p.get_by_text("1 entry after 2 imports",exact=False).count()==1
        assert p.locator("#panel .row").get_by_text("p95 ≤ 200 ms",exact=False).count()==4
        assert p.locator("#panel .row").first.evaluate(
            'r=>r.children.length===4 && (innerWidth<900 || r.children[1].offsetTop===r.lastChild.offsetTop)')
        verify('health')
        click('markets')
        p.get_by_role("link",name="US stocks").click()
        p.locator('#widget iframe').wait_for()
        verify('stock')
        p.close()
        print(w,'passed',flush=True)
    b.close()
