"""Exercise a simulated daily series, venue-labelled OHLCV, stock lookup and a failed monitor."""
from pathlib import Path
exec(Path('scripts/account-ui.py').read_text().split("with sync_playwright()")[0])
from datetime import datetime,timezone
def fixtures(route):
    path=route.request.url.removeprefix(base).split('?')[0]
    if path.startswith('/api/closes/'):
        day=int(time.time()//86400)
        route.fulfill(json=dict(source='Kraken',symbol=path.split('/')[-1],rows=[
            dict(d=datetime.fromtimestamp((day+i-204)*86400,timezone.utc).date().isoformat(),p=90000+math.sin(i/9)*5000+i*30) for i in range(204)]))
    elif path=='/api/practice-health':
        route.fulfill(json=dict(routes=[],watch=dict(status='healthy',beat=int(time.time()*1000)),at=int(time.time()*1000)))
    elif path.startswith('/api/markets/') and path.endswith('/1D'):
        pts=[]
        for i in range(96):
            o=90000+math.sin(i/6)*420+i*9
            c=o+math.sin(i*11)*100
            pts.append([int(time.time()*1000)//900000*900000-(95-i)*900000,c,o,max(c,o)+30,min(c,o)-30,i%13+2])
        route.fulfill(json=dict(source='Hyperliquid',points=pts))
    else:serve(route)
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    for w in [320,390,768,1440]:
        p=b.new_page(viewport={'width':w,'height':960})
        p.set_default_timeout(4700)
        p.add_init_script("window.WebSocket=class {constructor(){throw Error()} }")
        p.route('**/*',fixtures)
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        def snap(k):
            assert not errors,errors
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth"),(w,k)
            if w in [320,390,1440]:p.screenshot(path='/tmp/studio'+k+str(w)+'.png')
        p.goto(base+'/myfinance/')
        p.locator('#plot rect').first.wait_for()
        snap('ohlc')
        p.locator('#lineMode').click()
        assert p.locator('#plot rect').count()==0
        p.locator('.launch').click()
        p.locator('.catalog a').nth(1).wait_for()
        assert p.locator('.catalog a').count()==6
        snap("lab")
        p.get_by_role("link",name="ETH",exact=True).click()
        p.locator('a[href="#strategies/ETH/trend/30/5"]').wait_for()
        p.get_by_role("link",name="30D",exact=True).click()
        p.locator('a[href="#strategies/ETH/buffer/30/5"]').click()
        p.locator('.catalog [aria-current][href="#strategies/ETH/buffer/30/5"]').wait_for()
        p.select_option('#friction','30')
        p.locator('.catalog [aria-current][href="#strategies/ETH/buffer/30/30"]').wait_for()
        assert p.url.endswith('#strategies/ETH/buffer/30/30')
        p.locator('#scrub').press('Home')
        assert p.locator('#scrub').input_value()=='0'
        p.locator('.tradeLink').click()
        p.get_by_role("link",name="US stocks").click()
        p.locator('#listing').wait_for()
        assert p.locator('#listing option').count()==60
        p.locator("#lookup").fill("JPMorgan")
        p.locator('#lookup').press("Enter")
        p.locator('iframe[title^="JPM "]').wait_for()
        assert 'NYSE' in p.locator('#widget iframe').get_attribute('src')
        snap('lookup')
        p.close()
        print(w,"studio passed",flush=True)
    b.close()
