import { analyzeDay, parseBars, indexedDay, sampleCSV, selective, limit } from './paths.mjs'

const el = (id) => document.getElementById(id)
const pad = (n) => String(n).padStart(2, '0')
function signed(v) {
  const a = Math.abs(v)
  return v === 0 ? '0' : (v > 0 ? '+' : '−') + (a < 0.01 ? '<0.01' : Number(a.toFixed(2)))
}
const gap = (b) => (b.min === b.max ? signed(b.min) : signed(b.min) + ' to ' + signed(b.max)) + ' bp'
const winner = (b) => (['A', 'B'].includes(b.winner) ? 'Rule ' + b.winner + ' leads' : b.winner)
function download(name, text, type) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], { type }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
function plot(bars, step) {
  const open = Number(bars[0].o)
  const bp = (x) => 10000 * (Number(x) / open - 1)
  const range = Math.max(step * 2.3, ...bars.flatMap((b) => [bp(b.h), -bp(b.l)]))
  const y = (v) => 99 - (v * 86) / range
  const lines = [2, 1, -1, -2]
    .map((mult) => {
      const v = mult * step
      return `<line x1="2" x2="512" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" opacity=".5" stroke-dasharray="5 6"/><text x="520" y="${y(v) + 5}" font-size="16" fill="currentColor">${signed(v)}</text>`
    })
    .join('')
  // When levels crowd together keep the trace and move the labels to the key.
  const marks = bars
    .map((b, i) => {
      const x = 5 + i * 8.5
      return `<path d="M${x} ${y(bp(b.h))}V${y(bp(b.l))}" stroke="currentColor" stroke-width="2"/><circle cx="${x}" cy="${y(bp(b.c))}" r="2.7" fill="currentColor"/>`
    })
    .join('')
  return `<svg viewBox="0 0 570 200" width="570" height="200" aria-hidden="true">
 ${range / step < 5 ? lines : lines.replace(/<text[^>]*>.*?<\/text>/g, '')}
 <line x1="0" x2="512" y1="99" y2="99" stroke="currentColor" opacity=".25"/>
 <g class="gain">${marks}</g></svg>`
}
function trace(bars, step) {
  const origin = bars[0].o
  return [
    [-step, step * 2],
    [-step * 2, step],
  ]
    .map(([low, high], i) => {
      const crossed = (x, n) => (x - origin) * 10000n - BigInt(n) * origin
      const tick = bars.findIndex((b) => crossed(b.l, low) <= 0n || crossed(b.h, high) >= 0n)
      if (tick < 0) return `<li>${i ? 'B' : 'A'} held until the hour closed.</li>`
      const b = bars[tick],
        down = crossed(b.l, low) <= 0n,
        up = crossed(b.h, high) >= 0n
      const exit =
        crossed(b.o, low) <= 0n
          ? 'stop'
          : crossed(b.o, high) >= 0n
            ? 'target'
            : up && down
              ? 'stop or target'
              : up
                ? 'target'
                : 'stop'
      return `<li>${new Date(b.t).toISOString().slice(11, 16)} · ${i ? 'B' : 'A'} reached its ${exit}.</li>`
    })
    .join('')
}
export function study() {
  history.replaceState(null, '', location.pathname + '?study=path')
  document.title = 'Trading replay · MyFinance'
  document.querySelector('main').innerHTML = `<section id="study">
 <div class="bar"><a href="?study=forward">Test the next day</a><span id="source">Synthetic prices · UTC</span></div>
 <h1>Which exit wins?</h1>
 <p>Two paper trades start at the same price each hour. Look inside the candle to see which exit happened first.</p>
 <div class="toolbar">
 <label>Day<select id="day"></select></label><label>Spacing<select id="spacing"><option value="5">5 bp</option><option value="10" selected>10 bp</option><option value="20">20 bp</option></select></label>
 <label class="file">Open CSV<input type="file" id="csv" accept=".csv,text/csv"></label>
 <button id="sample" hidden>Use sample</button></div>
 <p id="loadError" role="alert"></p><p id="rules"></p>
 <div class="grid"><div><h2>Daily result</h2><div id="daily" aria-live="polite"></div>
 <label class="pick">Examine an hour<select id="hour"></select></label><p id="explain"></p></div>
 <div id="hourly" aria-live="polite"></div></div>
 <details><summary>Compare all 24 hours</summary><table><caption>A minus B in basis points</caption><thead><tr><th>UTC</th><th>Two paths</th><th>Minute data</th></tr></thead><tbody id="hours"></tbody></table></details>
 <div class="actions"><button id="report">Save comparison</button><button id="template">Sample CSV</button></div>
 <details open><summary>Bring your own prices</summary>
 <p>Use one instrument and one to 31 complete UTC days of one-minute bars. Start at midnight, oldest first. Files up to 6 MiB stay in this tab. Use plain positive prices with up to eight decimals.</p>
 <pre>time,open,high,low,close
2025-01-02T00:00:00Z,100,101,98,99</pre>
 <p>The comparison includes the date, settings and hourly differences. It omits raw prices. A teammate needs the same CSV and settings to repeat it.</p></details>
 <details><summary>How we compare paths</summary>
 <p>A basis point is 0.01%. Each rule exits at its first stop or target, otherwise at the hour close. The first estimate considers only a direct trip to the high then low or the reverse. Both can miss an earlier turn. We also test paths that touch one inner level and turn back. Both trades follow the same path.</p>
 <p>We sum 24 equal-size differences without compounding. A positive range favors A. A negative one favors B. If prices leave the order uncertain we keep both possibilities. Gaps fill at the threshold. This paper model ignores fees, spread, latency and slippage.</p><p id="reads"></p></details>
 </section>`
  let data,
    custom = false,
    result,
    day,
    version = 0,
    selected
  function refresh() {
    const step = Number(el('spacing').value),
      offset = Number(el('day').value)
    day = data.slice(offset, offset + 1440)
    result = analyzeDay(day, step)
    const check = selective(indexedDay(day), step)
    const { totals: t, hours } = result
    el('rules').textContent =
      `A stops at −${step} and takes profit at +${2 * step} bp. B stops at −${2 * step} and takes profit at +${step} bp.`
    el('daily').innerHTML =
      `<strong>${winner(t.minute)}</strong><p>${gap(t.minute)} · A minus B</p><dl>${Object.entries({
        sweeps: 'Two direct paths',
        hour: 'Hourly bounds',
        ten: '10-minute bars',
        minute: '1-minute bars',
      })
        .map(([k, v]) => `<div><dt>${v}</dt><dd>${gap(t[k])}</dd></div>`)
        .join('')}</dl>`
    el('hour').replaceChildren(
      ...hours.map(
        (v, i) =>
          new Option(
            pad(i) + ':00' + (v.reversed ? ' · Reversal' : v.ambiguous ? ' · Check path' : ''),
            i,
          ),
      ),
    )
    const first = hours.find((h) => h.reversed) ?? hours.find((h) => h.ambiguous)
    el('hour').value = String(selected ?? first?.hourIndex ?? 0)
    el('hours').innerHTML = hours
      .map((v, i) => `<tr><td>${pad(i)}:00</td><td>${gap(v.sweeps)}</td><td>${gap(v.minute)}</td></tr>`)
      .join('')
    el('reads').textContent =
      `The full scan reads 1,440 minutes. Given prebuilt hourly and ten-minute summaries, a separate check read ${check.reads} rows and returned “${winner(check)}”. Building the index and calculating the full report still require all prices.`
    draw()
  }
  function draw() {
    const i = Number(el('hour').value),
      b = day.slice(i * 60, i * 60 + 60),
      h = result.hours[i]
    el('hourly').innerHTML =
      `<h2>${pad(i)}:00 UTC · ${winner(h.minute)}</h2><figure>${plot(b, result.step)}<figcaption>Minute highs, lows and closes relative to entry</figcaption></figure><ul>${trace(b, result.step)}</ul>`
    el('explain').textContent =
      `Two direct paths give ${gap(h.sweeps)}. Allowing earlier turns gives ${gap(h.hour)}. Minute prices narrow that to ${gap(h.minute)}.`
  }
  function load(rows, local) {
    data = rows
    custom = local
    selected = undefined
    el('source').textContent = (custom ? 'Local file' : 'Synthetic prices') + ' · UTC'
    el('sample').hidden = !custom
    el('day').replaceChildren(
      ...data.flatMap((r, i) =>
        i % 1440 ? [] : [new Option(new Date(r.t).toISOString().slice(0, 10), i)],
      ),
    )
    el('loadError').textContent = ''
    refresh()
  }
  el('hour').onchange = () => {
    selected = Number(el('hour').value)
    draw()
  }
  el('spacing').onchange = refresh
  el('day').onchange = () => {
    selected = undefined
    refresh()
  }
  el('csv').onchange = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    const n = ++version
    e.target.value = ''
    try {
      if (file.size > limit) throw Error('Use a CSV up to 6 MiB.')
      const text = await file.text()
      if (version === n) load(parseBars(text), true)
    } catch (err) {
      if (version === n)
        el('loadError').textContent = 'File not loaded. ' + err.message + ' Previous comparison retained.'
    }
  }
  el('report').onclick = () =>
    download(
      'comparison-' + result.day + '.json',
      JSON.stringify(
        { format: 'myfinance.exit-rules.v1', source: custom ? 'local' : 'synthetic', ...result },
        null,
        2,
      ),
      'application/json',
    )
  el('template').onclick = () => download('example-prices.csv', sampleCSV(), 'text/csv')
  el('sample').onclick = () => {
    version++
    load(parseBars(sampleCSV()), false)
    el('day').focus()
  }
  load(parseBars(sampleCSV()), false)
}
