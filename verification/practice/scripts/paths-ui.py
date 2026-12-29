"""Local replay, file correction, keyboard, and paper confirmation smoke test."""
from pathlib import Path
import json
exec(Path("scripts/account-ui.py").read_text().split("with sync_playwright()")[0])

def capture(p,label):
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth"),(label,p.viewport_size)
    if os.getenv('REVIEW_SHOTS'):
        p.screenshot(path=os.path.join(os.environ['REVIEW_SHOTS'],label+str(p.viewport_size['width'])+'.png'))

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for w,h in [(360,800),(1366,768),(320,680),(667,375)]:
        p=b.new_page(viewport=dict(width=w,height=h),reduced_motion="reduce")
        p.set_default_timeout(20000)
        errs=[]
        p.on("pageerror",lambda err:errs.append(str(err)))
        p.route('**/*',serve)
        def visit(s):
            p.goto(base+s)
            p.evaluate("document.fonts.ready")
        stem='/myfinance/committee/pitch/'
        visit(stem+'?study=path')
        p.wait_for_selector('#daily strong')
        assert 'Rule B leads' in p.inner_text('#daily')
        assert p.input_value('#hour')=='17'
        assert p.locator(".file").bounding_box()["height"] < 68
        capture(p,"study")
        with p.expect_download() as sample:
            p.click('#template')
        p.set_input_files('#csv',sample.value.path())
        p.wait_for_function("document.querySelector('#source').textContent.startsWith('Local')")
        p.set_input_files('#csv',dict(name='bad.csv',mimeType='text/csv',buffer=b'nope'))
        p.wait_for_selector('#loadError:not(:empty)')
        assert 'Rule B leads' in p.inner_text('#daily')
        p.select_option('#spacing','20')
        with p.expect_download() as artifact:
            p.click('#report')
        report=json.loads(artifact.value.path().read_text())
        assert report['step']==20 and report['source']=='local' and len(report['hours'])==24
        p.click('#sample')
        visit(stem+'?blind=1')
        p.wait_for_selector('#ballot')
        assert p.input_value('#case') not in ('96','236')
        capture(p,'ballot')
        visit(stem+'?case=236&size=4750&explain=1')
        assert '2.40 behind' in p.inner_text('h1')
        assert p.is_visible('figure') and not p.is_visible('#fills table')
        capture(p,'explain')
        visit('/myfinance/committee/month/receipts/')
        for _ in range(5):
            p.locator('#next').press('Enter')
        assert p.evaluate("document.activeElement.matches('#finding h2') && document.activeElement.getBoundingClientRect().bottom<=innerHeight && document.activeElement.getBoundingClientRect().top>=0")
        p.click('#undo')
        assert '3 possible' in p.inner_text('#finding')
        p.click('#reset')
        p.select_option('[data-key=rule]','half')
        p.click('#next')
        assert '141 possible' in p.inner_text('#finding')
        p.select_option('[data-key=Jan]','=')
        assert '51 possible' in p.inner_text('#finding')
        capture(p,'split')
        p.click('#example')
        assert '2 open' in p.inner_text('#comparison')
        p.click('#example')
        assert '1 open' in p.inner_text('#comparison')
        with p.expect_download() as d:
            p.click('#download')
        p.set_input_files('#statement',d.value.path())
        p.wait_for_function("document.querySelector('#comparison').innerText.includes('Your file')")
        p.click('#clear')
        assert not p.inner_text('#comparison')
        visit('/terminal/')
        p.wait_for_selector('#place:enabled')
        p.click('#place')
        assert p.is_visible('#reviewOrder')
        p.click('#backOrder')
        assert not p.is_visible('#reviewOrder')
        p.click('#place')
        p.click('#sendOrder')
        assert not p.is_visible('#reviewOrder')
        capture(p,'trade')
        assert not errs,errs
        print('Passed',w,flush=True)
        p.close()
    b.close()
