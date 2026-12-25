"""Offline controls on narrow and wide pages with the account suite's prices."""
from pathlib import Path
exec(Path('scripts/account-ui.py').read_text().split("with sync_playwright()")[0])
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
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
        verify('ticket')
        click('reviewOrder');click('confirm')
        p.locator('#resting [data-drop]').wait_for()
        verify('rest')
        p.locator('[data-drop]').first.click();click('confirm')
        p.select_option('#orderType','limit');fill('limitPx','93000');fill('qty','0.01')
        click('reviewOrder');click('confirm')
        p.get_by_text("Paper order filled.",exact=False).wait_for()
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

