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

        for slug, expected in [('recurring-charges','2 monthly patterns'),('statement-overlap','2 shared IDs')]:
            page.goto(base+'/myfinance/'+slug+'/')
            page.wait_for_selector('article')
            assert expected in page.inner_text('#output')
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            with page.expect_download() as d:
                page.locator('#output a').click()
            assert not any(s in Path(d.value.path()).read_text() for s in ['Film Club','sample-004'])
            if slug=='recurring-charges':
                page.click('#increases')
                assert '1 monthly pattern' in page.inner_text('article')
                with page.expect_download() as subset:
                    page.locator('#output a').click()
                filtered = Path(subset.value.path()).read_text()
                assert '12.99' in filtered and '25.00' not in filtered
                page.click('#increases')
                assert '2 monthly patterns' in page.inner_text('article')
                page.locator('#statement').set_input_files(dict(name='months.csv',mimeType='text/csv',buffer=b'Date,Amount,Merchant\n2026-01-31,-7,Film\n2026-02-28,-7,Film\n2026-03-31,-9,Film'))
                page.click('#run')
                page.wait_for_selector('article')
                assert 'up 2.00' in page.inner_text('#output')
            else:
                page.click('#clear')
                assert not page.inner_text('#output')
            assert not errors, errors
        page.goto(base+'/myfinance/balance-check/')
        page.wait_for_selector('article')
        assert 'First gap at line 5' in page.inner_text('#output')
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        page.locator('#file').set_input_files(dict(name='new.csv',mimeType='text/csv',buffer=b'Date,Amount,Merchant\n2026-01-01,-1,Private'))
        assert not page.input_value('#opening') and not page.input_value('#closing')
        page.fill('#opening','15')
        page.fill('#closing','13')
        page.click('#run')
        page.wait_for_selector('article')
        assert 'off by 1.00' in page.inner_text('article')
        with page.expect_download() as d:
            page.locator('#output a').click()
        assert 'Private' not in Path(d.value.path()).read_text()
        page.click('#clear')
        assert not page.inner_text('#output')
        assert not errors, errors
        page.close()
