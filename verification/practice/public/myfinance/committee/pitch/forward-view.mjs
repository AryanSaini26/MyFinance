import { forward, historySeries, localSeries } from './forward.mjs'
import { limit } from './paths.mjs'

const el = (id) => document.getElementById(id)
const caption = { correct: 'Correct', wrong: 'Missed', skip: 'No pick', unclear: 'No clear winner' }
const actual = { A: 'Rule A', B: 'Rule B', '?': 'Unresolved', '=': 'Tie' }
const bar = (label, value, max) =>
  `<div class="result-bar"><span>${label}</span><svg aria-hidden="true" viewBox="0 0 100 9" preserveAspectRatio="none"><rect width="100" height="9" fill="var(--rule)"/><rect width="${(100 * value) / (max || 1)}" height="9" fill="currentColor"/></svg><b>${value}</b></div>`

export function forwardView() {
  document.title = 'Test the next day · MyFinance'
  document.querySelector('main').innerHTML = `<section id="study" class="forward">
  <div class="bar"><a href="./">Pitch review</a><span id="dataset"></span></div>
  <h1>Does the winner repeat?</h1>
  <p>Pick the exit rule that won most of the last seven days. Check it on the next day, then move forward by one.</p>
  <div class="toolbar">
   <label>Lookback<select id="lookback">${[3, 7, 14].map((w) => '<option value="' + w + '" ' + (w === 7 ? 'selected' : '') + '>' + w + ' days</option>').join('')}</select></label>
   <label>Spacing<select id="step"><option value="5">5 bp</option><option value="10" selected>10 bp</option><option value="20">20 bp</option></select></label>
   <label class="file">Open CSV<input id="sourceFile" type="file" accept=".csv,text/csv"></label>
   <button id="resetStudy" hidden>Restore history</button>
  </div>
  <div id="progress" role="status"></div><div id="loadError" role="alert"></div>
  <div class="walk-body">
    <div><h2>Correct picks</h2><div id="scores" aria-live="polite"></div><p id="coverage"></p><p id="ruleKey"></p></div>
    <div><label class="pick">Test day in UTC<select id="testDate"></select></label>
    <div id="trace" aria-live="polite"></div>
    <div class="walk-nav"><button id="earlier">Previous day</button><button id="later">Next day</button></div>
    </div>
  </div>
  <details open><summary>Every test day</summary><p>Underlined days were correct. Crossed-out days were misses. A dot means uncertain. Muted days had no pick.</p>
  <div id="historyGrid"></div></details>
  <div class="actions"><button id="saveTest">Save test results</button><a href="?study=path">Inspect the exit rules</a><a href="?study=volume">Check shared fills</a></div>
  <details><summary>Use your own minute prices</summary>
  <p>Import 4 to 31 complete UTC days for one instrument, up to 6 MiB. Start at midnight with one row per minute, oldest first. Files stay in this tab. The saved test includes dates, picks and results, without raw prices.</p>
  <pre>time,open,high,low,close
2025-01-01T00:00:00Z,100,101,98,99</pre></details>
  <details><summary>How the test works</summary>
   <p>Two hypothetical long trades enter at each hourly open. A risks one spacing to gain two. B risks two to gain one. One basis point is 0.01%. Each trade fills at its first threshold or at the hour close. We assume no fees, latency, slippage or liquidity limits.</p>
   <p>We sum A minus B in basis points across 24 hours. A wins only if it leads on every price path allowed by the one-minute bars. B wins under the opposite condition. A tie or an unresolved order of events gives neither a win.</p>
   <p>We require a strict majority of the entire lookback. A missed vote counts against that threshold. All three approaches are scored only on days the rolling rule picked a side and a winner was clear. A skipped day is counted once, regardless of its outcome.</p>
   <p>The sample uses daily comparisons computed from <a href="https://data.binance.vision/?prefix=data/spot/monthly/klines/BTCUSDT/1m/">Binance spot BTCUSDT archives</a> for January through March of 2025 and 2026. Each quarter starts fresh. Windows overlap. These are historical comparisons of winners, with no estimate of profit or future performance.</p>
  </details></section>`
  const span = el('lookback'),
    spacing = el('step'),
    picker = el('testDate'),
    input = el('sourceFile')
  let series = historySeries,
    results,
    request = 0
  function detail() {
    const i = picker.selectedIndex,
      t = results.trials[i]
    const votes = Array.from(t.past)
    const a = votes.filter((v) => v === 'A').length,
      b = votes.filter((v) => v === 'B').length
    el('trace').innerHTML = `<p>${t.start} onwards · A won ${a}, B won ${b}</p>
      <div class="votes" aria-label="Previous outcomes">${votes.map((v) => '<span title="' + actual[v] + '" class="' + (v === 'A' ? 'ruleA' : v === 'B' ? 'ruleB' : '') + '">' + v + '</span>').join('')}</div>
      <strong>${t.pick ? 'Picked ' + t.pick : 'No majority'} · ${actual[t.actual]}${'AB'.includes(t.actual) ? ' won' : ''}</strong>
      <small>${caption[t.verdict]} · ${Math.floor(results.window / 2) + 1} wins needed. ? means unresolved, = means tied.</small>`
    el('earlier').disabled = i === 0
    el('later').disabled = i === results.trials.length - 1
    for (const node of el('historyGrid').querySelectorAll('button'))
      node.setAttribute('aria-pressed', String(+node.value === i))
  }
  function refresh() {
    const n = +span.value,
      k = +spacing.value,
      prior = results?.trials[picker.selectedIndex]?.date
    const groups = series(k)
    results = forward(groups, n)
    const { counts: c, trials } = results,
      total = c.correct + c.wrong
    el('dataset').textContent =
      series === historySeries ? 'BTCUSDT · Q1 2025 & 2026' : 'Local file · UTC'
    el('study').querySelector('h1 + p').textContent =
      'Pick the exit rule that won more than half of the last ' +
      n +
      ' days. Check it on the next day, then move forward by one.'
    const message = total ? c.correct + ' of ' + total + ' scored days' : 'No scored days'
    el('scores').innerHTML =
      '<strong>' +
      message +
      '</strong>' +
      bar('Last ' + n + ' days', c.correct, total) +
      bar('Always A', c.A, total) +
      bar('Always B', c.B, total)
    el('ruleKey').textContent =
      'A risks ' + k + ' bp to gain ' + 2 * k + '. B risks ' + 2 * k + ' bp to gain ' + k + '.'
    el('coverage').textContent =
      'All three use the same days. Of ' +
      trials.length +
      ' test days, ' +
      c.skip +
      ' had no pick and ' +
      c.unclear +
      ' more had no clear winner.'
    picker.replaceChildren(...trials.map((t, i) => new Option(t.date + ' · ' + caption[t.verdict], i)))
    let chosen = trials.findIndex((t) => t.date === prior)
    if (chosen === -1) chosen = trials.findIndex((t) => t.verdict === 'wrong')
    picker.selectedIndex = Math.max(0, chosen)
    const grid = el('historyGrid')
    grid.replaceChildren()
    let block, month
    for (const [i, t] of trials.entries()) {
      if (month !== t.date.slice(0, 7)) {
        month = t.date.slice(0, 7)
        const heading = document.createElement('h3')
        heading.textContent = new Date(t.date).toLocaleDateString('en-CA', {
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        })
        block = document.createElement('div')
        grid.append(heading, block)
      }
      const b = document.createElement('button')
      b.textContent = t.date.slice(-2)
      b.value = i
      b.className = t.verdict
      b.setAttribute('aria-label', t.date + ' ' + caption[t.verdict])
      b.title = b.getAttribute('aria-label')
      // The day selector above provides one keyboard stop for this entire list.
      b.tabIndex = -1
      b.onclick = () => {
        picker.selectedIndex = i
        detail()
        picker.focus()
        picker.scrollIntoView({ block: 'center' })
      }
      block.append(b)
    }
    detail()
    el('saveTest').disabled = false
  }
  picker.onchange = detail
  el('earlier').onclick = () => {
    if (picker.selectedIndex > 0) {
      picker.selectedIndex--
      detail()
      if (el('earlier').disabled) picker.focus()
    }
  }
  el('later').onclick = () => {
    if (picker.selectedIndex + 1 < picker.length) {
      picker.selectedIndex++
      detail()
      if (el('later').disabled) picker.focus()
    }
  }
  spacing.onchange = span.onchange = refresh
  el('saveTest').onclick = () => {
    const link = document.createElement('a')
    const report = {
      format: 'myfinance.forward.v1',
      source: series === historySeries ? 'BTCUSDT Q1 2025 and Q1 2026' : 'local',
      spacingBp: +spacing.value,
      ...results,
    }
    link.download = 'forward-test.json'
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
    )
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
  function setSeries(next) {
    series = next
    const length = next(10)[0].labels.length
    for (const option of span.options) option.disabled = +option.value >= length
    if (+span.value >= length) span.value = '3'
    el('resetStudy').hidden = series === historySeries
    results = null
    refresh()
  }
  el('resetStudy').onclick = () => {
    request++
    el('loadError').textContent = el('progress').textContent = ''
    span.value = '7'
    spacing.value = '10'
    setSeries(historySeries)
    span.focus()
  }
  input.onchange = async () => {
    const file = input.files[0]
    input.value = ''
    if (!file) return
    const token = ++request
    el('loadError').textContent = ''
    el('progress').textContent = 'Reading locally. Previous results remain visible.'
    el('resetStudy').hidden = false
    try {
      if (file.size > limit) throw Error('Use a CSV up to 6 MiB.')
      const next = await localSeries(await file.text(), async (i, n) => {
        if (token !== request) throw Error('Superseded')
        el('progress').textContent =
          'Checking ' + i + ' of ' + n + ' days. Previous results remain visible.'
        await new Promise((resolve) => setTimeout(resolve, 0))
      })
      if (token === request) setSeries(next)
    } catch (e) {
      if (token === request) el('loadError').textContent = e.message + ' Previous results kept.'
    } finally {
      if (token === request) {
        el('progress').textContent = ''
        el('resetStudy').hidden = series === historySeries
      }
    }
  }
  refresh()
}
