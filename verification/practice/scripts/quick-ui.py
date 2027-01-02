from pathlib import Path
exec(Path("scripts/account-ui.py").read_text().split("with sync_playwright()")[0])
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    for width in (320, 1280):
        page=browser.new_page(viewport=dict(width=width,height=850))
        page.set_default_timeout(6000)
        page.route("**/*",serve)
        errors=[]
        page.on("pageerror",lambda e: errors.append(str(e)))
        for slug, expected in [('bank-statement-reconciliation','3 unmatched'),('duplicate-transactions','2 groups'),('before-payday','$55.00 short')]:
            page.goto(base+'/myfinance/'+slug+'/')
            page.wait_for_selector('article')
            assert expected in page.inner_text('#output')
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            if slug=='before-payday':
                page.fill('#cost','135.01')
                assert '$0.01 short' in page.inner_text('#output')
            else:
                with page.expect_download() as d:
                    page.click('#output button')
                assert 'Cafe' not in Path(d.value.path()).read_text()
                for field in page.locator('input').all():
                    field.set_input_files(dict(name='test.csv',mimeType='text/csv',buffer=b'Date,Amount\n2027-01-01,-17'))
                page.click('#run')
                page.wait_for_selector('article')
                assert page.inner_text('article strong').startswith('0 ')
                page.click('#sample')
                assert expected in page.inner_text('#output')
            assert not errors,errors
        page.close()
