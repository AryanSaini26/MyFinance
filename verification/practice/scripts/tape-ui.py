"""Exercise shared fills and the posting shortage explanation on mobile and desktop."""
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
        p.goto(base+'/myfinance/committee/pitch/?study=volume')
        p.wait_for_selector('#fit')
        assert '0.01365' in p.inner_text('#reason')
        capture(p,'volume')
        p.locator('#fit').press('Enter')
        assert 'fit together' in p.inner_text('#verdict')
        with p.expect_download() as d:
            p.click('#saveAudit')
        audit=json.loads(d.value.path().read_text())
        assert audit['result']['missing']==0 and audit['result']['equalSize']==9317
        p.click('#fit')
        p.select_option('#participation','50%')
        assert '0 of 3' not in p.inner_text('#verdict')
        p.click('#restoreBook')
        if width==360:
            def upload(doc):
                p.set_input_files('#bookFile',dict(name='test.json',mimeType='application/json',buffer=json.dumps(doc).encode()))
            upload(audit['book'])
            p.get_by_text('Local minute · integer lots',exact=True).wait_for()
            assert 'fit together' in p.inner_text('#verdict')
            upload({})
            p.wait_for_selector('#fileError:not(:empty)')
            assert 'fit together' in p.inner_text('#verdict')
            p.click('#restoreBook')
        p.goto(base+'/myfinance/#reconcile/overlap')
        p.wait_for_selector('#lagDays')
        p.locator('#lagWhy').scroll_into_view_if_needed()
        assert '3, 4 can only use ledger line 3' in p.inner_text('#lagWhy'),p.inner_text('#lagWhy')
        assert '3 paired' in p.inner_text('#lagResult')
        capture(p,'collision')
        p.locator('#lagTry').press('Enter')
        assert p.input_value('#lagDays')=='3' and '4 paired' in p.inner_text('#lagResult')
        assert not errs,errs
        print('Shared fills and competing purchases passed at',width,flush=True)
        p.close()
    b.close()
