"""Exercise the real committee worker with two isolated browsers and a local SQLite database."""
from pathlib import Path
from subprocess import PIPE, Popen
from urllib.parse import urlsplit
import json
import os
from playwright.sync_api import sync_playwright

ORIGIN = 'https://myfinance.test'
URL = ORIGIN + '/myfinance/committee/'
ROOT = Path('public').resolve()
# Narrow D1 adapter. No credentials, network traffic or persistent state.
BRIDGE = """
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { committee } from './worker/committee.js'
const conn = new DatabaseSync(':memory:')
conn.exec(readFileSync('./drizzle/0006_paper_committee.sql','utf8'))
const DB = {
  prepare(sql) {
    const query = conn.prepare(sql)
    return {bind: (...args) => ({
      first: () => query.get(...args),
      execute: () => ({results:query.all(...args)})
    })}
  },
  batch: items => items.map(item => item.execute())
}
for await (const line of createInterface({input:process.stdin})) {
  const {url,headers,body} = JSON.parse(line)
  const result = await committee(new Request(url,{method:'POST',headers,body}),{DB})
  console.log(JSON.stringify({status:result.status, body:await result.text()}))
}
conn.close()
"""


def main():
    errors, api = [], []
    with Popen(['node', '--input-type=module', '-e', BRIDGE], text=True, stdin=PIPE, stdout=PIPE) as worker, \
            sync_playwright() as pw:
        def serve(route):
            request = route.request
            path = urlsplit(request.url).path
            if not request.url.startswith(ORIGIN + '/'):
                errors.append('Unexpected external request')
                return route.abort()
            if path == '/api/committee':
                api.append(request.post_data_json['action'])
                worker.stdin.write(json.dumps(dict(url=request.url, headers=request.headers,
                                                   body=request.post_data)) + '\n')
                worker.stdin.flush()
                response = json.loads(worker.stdout.readline())
                return route.fulfill(status=response['status'], content_type='application/json',
                                     body=response['body'])
            asset = (ROOT / path.lstrip('/')).resolve()
            if asset.is_dir():
                asset /= 'index.html'
            if asset.is_relative_to(ROOT) and asset.is_file():
                return route.fulfill(path=asset)
            return route.abort()

        browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))

        def open_page(width, theme, url=URL):
            page = browser.new_page(viewport={'width': width, 'height': 850}, color_scheme=theme,
                                    reduced_motion='reduce')
            page.set_default_timeout(12000)
            page.route('**/*', serve)
            page.on('pageerror', lambda err: errors.append(str(err)))
            page.goto(url)
            return page

        def act(page, code):
            page.locator(f'button[data-act="{code}"]:visible').first.click()

        def fits(page):
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            assert not errors, errors

        for width, mode in [(320, 'dark'), (1100, 'light')]:
            page = open_page(width, mode)
            page.wait_for_selector('[data-act="lock"]')
            fits(page)
            act(page, 'lock')
            assert 'C$10,880' in page.locator('.summary .value').inner_text()
            assert '−C$40' in page.locator('.choices').inner_text()
            fits(page)
            with page.expect_download() as download:
                act(page, 'save')
            content = download.value.path().read_bytes()
            assert json.loads(content)['closed']['yes'] == [1, 1]
            act(page, 'revote')
            act(page, 'reverse')
            act(page, 'lock')
            assert 'C$10,760' in page.locator('.summary .value').inner_text()
            page.set_input_files('#import', dict(name='case.json', mimeType='application/json', buffer=content))
            page.get_by_text('Replayed this file', exact=False).wait_for()
            assert 'C$10,880' in page.locator('.summary .value').inner_text()
            act(page, 'revote')
            act(page, 'edit')
            page.fill('input[name=reserve]', '0')
            page.click('#editor button[type=submit]')
            assert page.locator('.dialogerror').is_visible()
            page.fill('input[name=reserve]', '0.01')
            act(page, 'add')
            page.fill('input[name=p2]', '<b>literal</b>')
            page.click('#editor button[type=submit]')
            page.get_by_text('<b>literal</b>', exact=True).first.wait_for()
            act(page, 'full')
            act(page, 'lock')
            assert page.get_by_text('Another vote is needed').is_visible()
            fits(page)

            page.goto(URL + 'imports/')
            page.click('#shuffle')
            assert '2.7500' in page.locator('.summary').inner_text()
            assert page.locator('.choices').inner_text().count('1.3750') == 2
            page.click('#hide')
            page.select_option('#pair', '1')
            assert page.locator('.choices').inner_text().count('1.3750') == 2
            page.click('#undo')
            assert page.locator('#pair').is_visible()
            test = dict(name='sensitive.csv', mimeType='text/csv', buffer=(
                b'Date,Type,Currency,Amount,Account\n2026-02-03,Buy,CAD,-2,private-key'))
            page.set_input_files('#csv', [test, test])
            page.get_by_text('Local check complete', exact=False).wait_for()
            assert 'A2 · B2' in page.locator('#review').text_content()
            assert 'private-key' not in page.locator('body').text_content()
            page.click('#clear')
            assert 'A2 · B2' not in page.locator('#review').text_content()
            fits(page)
            page.close()
        assert not api

        host = open_page(1100, 'light')
        act(host, 'host')
        act(host, 'create')
        invitation = host.locator('#link').input_value()
        assert invitation == host.url and len(invitation.split('#room=')[-1]) == 32
        host.keyboard.press('Escape')
        assert not host.locator('[data-act=close]').is_enabled()
        guest = open_page(390, 'dark', invitation)
        guest.wait_for_selector('[data-act="send"]')
        guest.locator('.skip').focus()
        guest.keyboard.press('Enter')
        assert guest.url == invitation
        assert guest.locator('[data-act=close]').count() == 0
        act(guest, 'pass0')
        act(guest, 'send')
        guest.wait_for_selector('.confirmed')
        guest.reload()
        guest.wait_for_selector('.confirmed')
        act(host, 'send')
        host.wait_for_selector('.confirmed')
        act(host, 'close')
        act(host, 'confirm')
        host.wait_for_selector('.compare')
        guest.reload()
        guest.wait_for_selector('.compare')
        for page in [host, guest]:
            assert '1 of 2 voted yes · Did not pass' in page.locator('.choices').inner_text()
            assert 'C$10,680' in page.locator('.summary .value').inner_text()
            fits(page)
        assert api.count('vote') == 2 and api.count('close') == 1
        guest.goto(URL + '#room=' + '0'*32)
        guest.wait_for_selector('[data-act=retry]')
        act(guest, 'reset')
        guest.wait_for_selector('[data-act=lock]')
        browser.close()
        worker.stdin.close()
        assert worker.wait(timeout=5) == 0
        assert not errors, errors
        print('Committee UI passed. Solo, editor, portable decisions, FX, CSV privacy, two voters and tie.')


if __name__ == '__main__':
    main()
