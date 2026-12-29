"""Exercise the local day-by-day replay and matching evidence at the viewport boundaries."""
from pathlib import Path
import json
exec(Path("scripts/account-ui.py").read_text().split("with sync_playwright()")[0])

def capture(p,name):
    assert p.evaluate('document.documentElement.scrollWidth <= innerWidth'), name
    if os.getenv('REVIEW_SHOTS'):
        p.screenshot(path=os.path.join(os.environ['REVIEW_SHOTS'],name+str(p.viewport_size['width'])+'.png'))

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for width,height in [(360,800),(1366,860),(320,680),(667,375),(768,960)]:
        p=b.new_page(viewport=dict(width=width,height=height),reduced_motion='reduce')
        p.set_default_timeout(20000)
        errs=[]
        p.on("pageerror",lambda exc:errs.append(str(exc)))
        p.route('**/*',serve)
        p.goto(base+'/myfinance/committee/pitch/?study=forward')
        p.wait_for_selector('#scores strong')
        assert '56 of 108' in p.inner_text('#scores')
        capture(p,'forward')
        p.select_option('#testDate','0')
        p.locator('#later').press('Enter')
        assert p.input_value('#testDate')=='1'
        p.select_option('#lookback','14')
        p.select_option('#step','5')
        assert '41 of 51' in p.inner_text('#scores')
        with p.expect_download() as d:
            p.click('#saveTest')
        doc=json.loads(d.value.path().read_text())
        assert len(doc['trials'])==152 and doc['window']==14
        if width==360:
            data='time,open,high,low,close\n'+''.join(f'2026-02-{day:02}T{m//60:02}:{m%60:02}:00Z,100,100,100,100\n' for day in range(1,5) for m in range(1440))
            p.set_input_files('#sourceFile',dict(name='minutes.csv',mimeType='text/csv',buffer=data.encode()))
            p.get_by_text('Local file · UTC',exact=True).wait_for()
            assert 'No scored days' in p.inner_text('#scores')
            assert p.input_value('#lookback')=='3'
            p.set_input_files('#sourceFile',dict(name='error.csv',mimeType='text/csv',buffer=b'bad'))
            p.wait_for_selector('#loadError:not(:empty)')
            assert 'No scored days' in p.inner_text('#scores')
            p.click('#resetStudy')
            assert '56 of 108' in p.inner_text('#scores')
        p.goto(base+'/myfinance/#reconcile/dates')
        p.wait_for_selector('#lagDays')
        p.evaluate('document.fonts.ready')
        capture(p,'delays')
        assert '4 paired · 2 fixed' in p.inner_text('#lagResult')
        p.select_option('#lagDays','0')
        assert '2 paired · 2 fixed' in p.inner_text('#lagResult')
        p.select_option('#lagDays','7')
        with p.expect_download() as d:
            p.click('#lagDownload')
        doc=json.loads(d.value.path().read_text())
        assert doc['matched']==4 and doc['forced']==1 and 'Food' not in str(doc)
        p.click('[data-case="split"]')
        assert not p.locator('#lagDays').count()
        assert not errs,errs
        print('Forward and delay controls passed at',width,flush=True)
        p.close()
    b.close()
