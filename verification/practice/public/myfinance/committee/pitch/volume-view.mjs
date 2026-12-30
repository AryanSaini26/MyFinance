import { audit, readBook } from './volume.mjs'
import { tape } from './tape.mjs'

const get = (id) => document.getElementById(id)
const sample = {
  format: 'myfinance.volume.v1',
  volume: tape.volume,
  orders: [0, 10, 20].map((s, i) => ({
    id: 'ABC'[i],
    start: s,
    end: s + 30,
    lots: 10000,
  })),
}
const btc = (n) => (n / 100000).toFixed(5).replace(/0{1,3}$/, '')
function download(name, data) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
  )
  a.download = name + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}

export function volumeView() {
  document.title = 'Shared fills · MyFinance'
  document.querySelector('main').innerHTML = `<section id="study" class="forward fills">
 <div class="bar"><a href="?study=forward">Test the next day</a><span id="minute"></span></div>
 <h1>Can these orders fill together?</h1>
 <p id="basis"></p>
 <div class="flow-head"><div role="status"><h2 id="verdict"></h2><p id="reason"></p></div>
 <button id="fit"></button></div>
 <figure><figcaption id="scale"></figcaption><div id="flowChart"></div>
 <p id="allocation"></p></figure>
 <div class="toolbar">
 <label>Volume allowed<select id="participation"><option>100%</option><option>50%</option><option>25%</option><option>10%</option></select></label>
 <button id="saveBook">Save inputs</button>
 <label class="file">Open JSON<input id="bookFile" type="file" accept=".json,application/json"></label>
 <button id="saveAudit">Save evidence</button><button id="restoreBook" hidden>Restore sample</button>
 </div><div id="fileError" role="alert"></div>
 <details><summary>Use your own orders</summary>
 <p>Save the inputs as a template. The check runs in this tab. Use one instrument, one side and one price filter. Remove identifying details and keep downloads private.</p>
 <p>Supply 60 eligible quantities, one per second, and 1–32 orders. Use integer lots up to one billion and unique IDs up to 12 letters, digits, hyphens or underscores. Start is included, end is excluded. The volume limit rounds down each second. The size button finds the largest common size without increasing any order. Inputs contain original sizes. Evidence includes the selected sizes and limit.</p>
 </details>
 <details><summary>What happened over the full day?</summary>
 <p>We checked 1,439 minutes on June 1, 2025. Three simulated BTC buys started 10 seconds apart and lasted 30 seconds each. Each limit was the previous minute’s last trade. We counted buy-initiated BTCUSDT trades at or below that price, with 100% of that volume allowed.</p>
 <table><thead><tr><th>BTC each</th><th>Pass alone</th><th>Then fail together</th></tr></thead><tbody>${tape.totals.map(([q, n, f]) => '<tr><td>' + btc(q) + '</td><td>' + n + '</td><td>' + f + '</td></tr>').join('')}</tbody></table>
 <p>The sample is the first 0.10 BTC conflict where the three windows together contain enough volume. The first minute has no prior price and is excluded.</p>
 <a href="https://github.com/AryanSaini26/MyFinance/blob/main/docs/VOLUME_AUDIT.md">Reproduce this study</a>
 </details>
 <p class="scope">A volume check for paper orders. It cannot establish execution price, queue priority, market impact or actual fills.</p></section>`
  let original = sample,
    book = sample,
    result,
    request = 0
  function draw() {
    const demo = original === sample
    const qty = demo ? btc : (n) => n.toLocaleString('en-CA')
    const unit = demo ? ' BTC' : ' lots'
    get('minute').textContent = demo
      ? 'BTCUSDT · 1 Jun 2025 · 00:41 UTC'
      : 'Local minute · integer lots'
    get('basis').textContent = demo
      ? 'Three simulated buys share one minute of Binance trades. Each eligible trade can count only once.'
      : 'Your orders share one minute of eligible volume. Each lot can count only once.'
    result = audit(book, parseInt(get('participation').value, 10))
    const { independent, shortage, rows, capacity, missing, equalSize, total } = result
    const short = !!shortage
    const alone = independent === rows.length
    get('verdict').textContent = short
      ? alone
        ? 'Each fits alone. Together they fall short.'
        : independent + ' of ' + rows.length + ' fit alone.'
      : (rows.length === 1 ? '' : 'All ') +
        rows.length +
        (rows.length === 1 ? ' order fits.' : ' orders fit together.')
    get('verdict').classList.toggle('short', short)
    get('reason').textContent = short
      ? (shortage.ids.length === 1 ? 'Order ' : 'Orders ') +
        shortage.ids.join(' + ') +
        (shortage.ids.length === 1 ? ' needs ' : ' need ') +
        qty(shortage.required) +
        unit +
        (shortage.ids.length === 1 ? ' in its window. Only ' : ' in their windows. Only ') +
        qty(shortage.available) +
        unit +
        ' available. The gap is ' +
        qty(missing) +
        unit +
        '.'
      : qty(total) + unit + ' can be allocated without counting any volume twice.'
    const fit = get('fit')
    fit.hidden = !short && book === original
    fit.disabled = short && !equalSize && book === original
    fit.textContent =
      book !== original
        ? 'Undo resize'
        : equalSize
          ? 'Try ' + qty(equalSize) + unit + ' each'
          : 'No positive size fits'
    get('restoreBook').hidden = demo && book === sample && result.percent === 100
    const peak = Math.max(1, ...capacity)
    get('scale').textContent =
      'Eligible volume per second · peak ' + qty(Math.max(...capacity)) + unit
    const band = (name, body, value) =>
      '<div class="lane"><span>' +
      name +
      '</span><svg aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 600 36">' +
      body +
      '</svg><b>' +
      value +
      '</b></div>'
    get('flowChart').innerHTML =
      band(
        'Volume',
        capacity
          .map((v, i) => {
            const h = v ? Math.max(1, (36 * v) / peak) : 0
            return (
              '<rect class="' +
              (shortage?.seconds.includes(i) ? 'blocked' : '') +
              '" x="' +
              10 * i +
              '" y="' +
              (36 - h) +
              '" width="8" height="' +
              h +
              '"/>'
            )
          })
          .join(''),
        demo ? 'BTC' : 'Lots',
      ) +
      '<div class="ticks" aria-hidden="true">' +
      [0, 10, 20, 30, 40, 50, 60].map((t) => '<span>' + t + 's</span>').join('') +
      '</div>' +
      rows
        .map((o) =>
          band(
            o.id + '<small>' + o.start + '–' + o.end + 's</small>',
            '<rect class="' +
              (shortage?.ids.includes(o.id) ? 'blocked' : '') +
              '" x="' +
              10 * o.start +
              '" width="' +
              10 * (o.end - o.start) +
              '" y="12" height="12"/>',
            qty(o.assigned) + '<small>of ' + qty(o.lots) + '</small>',
          ),
        )
        .join('')
    get('allocation').textContent =
      'One possible allocation, earliest deadline first. ' +
      (short ? 'Highlighted windows share a shortage.' : '') +
      (demo && short && result.percent === 100
        ? ' The largest trade volume arrives at second 41, after A and B expire.'
        : '')
  }
  get('participation').onchange = () => {
    book = original
    draw()
  }
  get('fit').onclick = () => {
    book =
      book === original
        ? {
            ...original,
            orders: original.orders.map((o) => ({
              ...o,
              lots: result.equalSize,
            })),
          }
        : original
    draw()
  }
  function reset(value) {
    request++
    book = original = value
    get('participation').selectedIndex = 0
    get('fileError').textContent = ''
    draw()
  }
  get('restoreBook').onclick = () => {
    reset(sample)
    get('participation').focus()
  }
  get('bookFile').onchange = async (e) => {
    const [file] = e.target.files
    if (!file) return
    e.target.value = ''
    const token = ++request
    try {
      if (file.size > 65536) throw Error('Use a file under 64 KB.')
      const next = readBook(await file.text())
      if (token === request) reset(next)
    } catch (err) {
      if (token === request) get('fileError').textContent = err.message + ' Previous results kept.'
    }
  }
  get('saveBook').onclick = () => download('orders', original)
  get('saveAudit').onclick = () =>
    download('allocation', {
      format: 'myfinance.allocation.v1',
      source:
        original === sample
          ? 'Binance BTCUSDT 2025-06-01 00:41 UTC, 0.00001 BTC lots, simulated orders'
          : 'local lots',
      book,
      result,
    })
  draw()
}
