"""Browser coverage with isolated market fixtures. No Google or exchange requests."""
from pathlib import Path
import os,time,math
from playwright.sync_api import sync_playwright
base='http://localhost:5056'
root=Path('public').resolve()
def serve(route):
    path=route.request.url.removeprefix(base).split('?')[0]
    if path == '/api/practice/session':
        route.fulfill(json={'signedIn':False})
    elif path.startswith('/api/practice/'):
        route.fulfill(status=401,json={})
    elif path.startswith('/api/markets/'):
        ms=int(time.time()*1000)
        sym,kind=path.split('/')[-2:]
        if sym=='AVAX':
            route.fulfill(status=503,json={})
        elif kind=='book':
            route.fulfill(json=dict(symbol=sym,at=ms,ask=91000000000,bid=90999000000,buySize=3000000,sellSize=3000000,source="Hyperliquid"))
        else:
            route.fulfill(json=dict(source="Hyperliquid",points=[[ms//900000*900000-(95-i)*900000,90000+i*10+math.sin(i/3)*100+math.sin(i*2)*20] for i in range(96)]))
    else:
        asset=(root/path.lstrip('/')).resolve()
        if asset.is_dir():asset=asset/'index.html'
        if asset.is_relative_to(root) and asset.is_file():route.fulfill(path=asset)
        else:route.abort()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for w in (320,390,768,1024,1440):
        for theme in ('dark','light'):
            p=browser.new_page(viewport=dict(width=w,height=930),color_scheme=theme,reduced_motion="reduce")
            p.set_default_timeout(4000)
            p.route('**/*',serve)
            p.add_init_script("window.WebSocket=class {constructor(){throw Error()} }")
            errors=[]
            p.on('pageerror',lambda e:errors.append(str(e)))
            def fits():
                assert p.evaluate("document.documentElement.scrollWidth<=innerWidth"),(w,theme,p.url)
                assert not errors,errors
            def snap(tag):
                fits()
                if (w,theme) in ((390,'dark'),(1440,'light')):p.screenshot(path='/tmp/'+tag+str(w)+'.png')
            def click(key):p.locator('#'+key).click()
            def fill(key,s):p.locator('#'+key).fill(str(s))
            def trade(key,q):
                click(key)
                fill('qty',q)
                click('reviewOrder')
                click('confirm')
            p.goto(base+'/myfinance/#markets')
            p.locator('#plot svg').wait_for()
            snap('market')
            p.locator('#plot').press('Home')
            assert p.locator('#plot').get_attribute('aria-valuenow')=='1'
            p.locator('#plot').press('ArrowRight')
            assert p.locator('#plot').get_attribute('aria-valuenow')=='2'
            p.locator('#plot').press('End')
            fill('qty',1)
            assert p.is_disabled('#reviewOrder')
            if w==390 and theme=='dark':
                fill('qty',.01)
                click('reviewOrder')
                p.get_by_text('Quote expires in',exact=False).wait_for()
                p.get_by_role('button',name='Refresh quote').wait_for(timeout=14500)
                click('confirm')
                p.get_by_text('Quote expires in',exact=False).wait_for()
                click('confirm')
            else:trade('buy',.01)
            p.get_by_text('Position',exact=False).first.wait_for()
            p.get_by_text('$9,999.53',exact=True).first.wait_for()
            trade('sell',.005)
            p.locator('#moreTools summary').click();click('history')
            p.locator('#trades .row').nth(1).wait_for()
            assert p.locator('#trades .row').count()==2
            snap('trades')
            with p.expect_download() as download:click('tradeCSV')
            assert len(download.value.path().read_text().splitlines())==3
            click('wipe');click('close')
            click('budget')
            fill('income',3400);fill('goal',4000)
            p.locator('#plan button').click()
            p.get_by_text('Savings and category limits',exact=False).wait_for()
            click('markets')
            p.get_by_text('Discard unsaved changes?',exact=True).wait_for()
            click('close')
            assert p.input_value('#income')=='3400'
            fill('goal',500);fill('cap0',1300);fill('cap1',500)
            p.locator('#plan button').click()
            fill('amount',1400)
            p.locator('#add button[data-write]').click()
            p.get_by_text('$100.00 over',exact=False).wait_for()
            snap('budget')
            with p.expect_download() as download:click('budgetCSV')
            assert '1400' in download.value.path().read_text()
            p.locator('[data-remove]').click();click('confirm')
            click('clearMonth');click('confirm')
            p.locator('#moreTools summary').click();click('history');click('wipe');click('confirm')
            p.get_by_text('No fills',exact=False).wait_for()
            click('markets');p.locator('.assets a').last.click()
            p.get_by_text('Price history unavailable.',exact=False).wait_for()
            assert p.is_disabled('#reviewOrder')
            fits()
            p.close()
            print(w,theme,'passed',flush=True)
    browser.close()

