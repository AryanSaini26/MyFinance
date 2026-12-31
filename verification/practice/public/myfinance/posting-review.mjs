import { reviewPostings, windowSensitivity } from './posting-window.mjs'

// This preview deliberately cannot alter the exact date comparison or post rows.
export function showWindow(host, statement, ledger, money, expanded) {
  host.innerHTML = `<details class="rc-window" ${expanded ? 'open' : ''}>
    <summary>Could a posting delay explain the difference?</summary>
    <div class="rc-lag"><label>Maximum date difference
      <select id="lagDays">${[0, 1, 2, 3, 4, 5, 6, 7].map((n) => '<option value="' + n + '" ' + (n === 2 ? 'selected' : '') + '>' + (n === 0 ? 'Same date only' : n + ' calendar day' + (n === 1 ? '' : 's')) + '</option>').join('')}</select>
    </label><p role="status" id="lagResult"></p></div>
    <div class="rc-proof"><strong id="lagWhy"></strong><p id="lagMin"></p>
    <button type="button" id="lagTry" hidden></button></div>
    <p>Each posted row can pair once, with the same signed amount. A fixed pair occurs in every way to match the most rows. Another purchase could have the same amount.</p>
    <div class="rc-lag" id="lagInspect">
      <label>Inspect a row<select id="lagSide"><option value="statement">Statement</option><option value="ledger">Ledger</option></select></label>
      <label>File line<select id="lagLine"></select></label>
      <p role="status" id="lagOptions"></p>
    </div>
    <details id="lagAll" hidden><summary>All possible lines</summary><p></p></details>
    <details id="lagCompare"><summary>Compare all eight date windows</summary>
      <p id="lagSummary" role="status"></p>
      <div id="lagChoices" class="rc-lag"></div>
      <p>A wider window may add matches while making previously fixed pairs uncertain. Select a window to inspect the rows. This does not change your ledger.</p>
      <button type="button" id="lagCounts">Save counts only</button>
      <p>Includes row totals and matching counts. No dates, amounts, names or identifiers.</p>
    </details>
    <div id="lagRows"></div><button type="button" id="lagMore">Show more pairs</button>
    <p>One possible pairing, by file line. Merchant names are ignored. The exact date comparison above stays unchanged.</p>
    <button type="button" id="lagDownload">Save pairing report</button>
    <p>Includes dates, line numbers and amounts. Keep this report private.</p>
  </details>`
  const find = (id) => host.querySelector('#' + id)
  const select = find('lagDays'),
    more = find('lagMore'),
    list = find('lagRows')
  let result, count, inspect
  const side = find('lagSide'),
    line = find('lagLine'),
    inputs = { statement: statement.trace, ledger: ledger.trace }
  function explain() {
    const all = find('lagAll')
    all.hidden = true
    all.open = false
    if (!line.value) return
    const { possible, canBeUnpaired } = inspect(side.value, Number(line.value))
    const other = side.value === 'statement' ? 'ledger' : 'statement'
    find('lagOptions').textContent = possible.length
      ? 'Possible ' + other + (possible.length === 1 ? ' line ' : ' lines ') +
        possible.slice(0, 8).join(', ') + (possible.length > 8 ? ' and ' + (possible.length - 8) + ' more' : '') +
        (canBeUnpaired ? '. This row can also stay unpaired.' : '. This row always pairs when matching the most rows.')
      : 'This row stays unpaired in every maximum pairing.'
    if (possible.length > 8) {
      all.hidden = false
      all.querySelector('p').textContent = possible.join(', ')
    }
  }
  function populate() {
    const choices = inputs[side.value].map((r) => new Option(String(r.line), String(r.line)))
    line.replaceChildren(...choices)
    const flexible = result.matches.find((row) => !row.forced)
    if (flexible) line.value = String(flexible[side.value])
    explain()
  }
  side.onchange = populate
  line.onchange = explain
  function paint() {
    const page = result.matches.slice(count, count + 20)
    for (const row of page) {
      const line = document.createElement('div')
      for (const value of [
        money(row.amount),
        'Statement ' + row.statement + ' · ' + row.from,
        'Ledger ' + row.ledger + ' · ' + row.to,
        row.forced ? 'Fixed' : 'Alternative exists',
      ]) {
        const cell = document.createElement('span')
        cell.textContent = value
        line.append(cell)
      }
      list.append(line)
    }
    count += page.length
    more.hidden = count >= result.matched
    more.textContent = 'Show next ' + Math.min(20, result.matched - count) + ' pairs'
  }
  more.onclick = () => {
    const before = count
    paint()
    const row = list.children[before]
    if (row) {
      row.tabIndex = -1
      row.focus()
    }
  }
  function update() {
    const review = reviewPostings(statement.trace, ledger.trace, Number(select.value))
    result = review.result
    inspect = review.inspect
    if (!line.options.length) {
      for (const option of side.options) option.disabled = !inputs[option.value].length
      if (!statement.trace.length) side.value = 'ledger'
      find('lagInspect').hidden = !inputs[side.value].length
      populate()
    } else explain()
    const { matched, forced } = result
    find('lagResult').textContent =
      matched +
      ' paired · ' +
      forced +
      ' fixed · ' +
      (matched - forced) +
      ' with alternatives. Unpaired rows include ' +
      result.statement.length +
      ' in the statement, ' +
      result.ledger.length +
      ' in the ledger.'
    const { shortages, minimumDays: n } = result
    const w = shortages.statement ?? shortages.ledger
    const [from, to] = shortages.statement ? ['Statement', 'ledger'] : ['Ledger', 'statement']
    function lines(numbers) {
      return (
        (numbers.length === 1 ? 'line ' : 'lines ') +
        numbers.slice(0, 6).join(', ') +
        (numbers.length > 6 ? ' and ' + (numbers.length - 6) + ' more' : '')
      )
    }
    find('lagWhy').textContent = !w
      ? 'Every row has a place in one pairing.'
      : from +
        ' ' +
        lines(w.rows) +
        (w.eligible.length
          ? ' can only use ' + to + ' ' + lines(w.eligible) + '.'
          : ' can’t use any ' + to + ' row.') +
        ' At least ' +
        w.missing +
        (w.missing === 1 ? ' row must' : ' rows must') +
        ' remain unpaired on that side.'
    find('lagMin').textContent =
      n === null
        ? 'Changing the dates alone cannot resolve different counts per signed amount.'
        : 'The shortest window that pairs every row is ' +
          n +
          ' calendar day' +
          (n === 1 ? '' : 's') +
          '. ' +
          (n > 7 ? 'That exceeds the seven-day review limit. ' : '') +
          'Check the original receipts before accepting any match.'
    const toggle = find('lagTry')
    toggle.hidden = n === null || n > 7 || n === result.days
    toggle.textContent = 'Try ' + n + (n === 1 ? ' day' : ' days')
    toggle.onclick = () => {
      select.value = String(n)
      update()
      select.focus()
    }
    list.replaceChildren()
    count = 0
    paint()
  }
  const choices = find('lagChoices')
  const compare = find('lagCompare')
  compare.ontoggle = () => {
    if (!compare.open || choices.children.length) return
    const summary = windowSensitivity(statement.trace, ledger.trace)
    const { firstBest, windows } = summary
    const best = windows[firstBest]
    find('lagSummary').textContent = 'The most pairs possible within seven days is ' +
      best.matched + '. The shortest window that reaches it is ' + firstBest +
      (firstBest === 1 ? ' day.' : ' days.') + ' At that setting, ' + best.displaced +
      ' of ' + windows[0].forced + ' fixed same-day pairs lose their guarantee.'
    for (const row of windows) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.textContent = row.days + (row.days === 1 ? ' day' : ' days') + ' · ' +
        row.matched + ' paired · ' + row.forced + ' fixed'
      btn.onclick = () => {
        select.value = String(row.days)
        update()
        select.focus()
      }
      choices.append(btn)
    }
    find('lagCounts').onclick = () => download('window-counts.json', summary)
  }
  function download(name, doc) {
    const link = document.createElement('a')
    link.download = name
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }),
    )
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
  select.onchange = update
  const details = host.firstElementChild
  details.ontoggle = () => {
    if (details.open && !result) update()
  }
  if (expanded) update()
  find('lagDownload').onclick = () => {
    const doc = {
      format: 'myfinance.posting-window.v1',
      currency: statement.currency,
      units: 'signed integer cents',
      scope:
        'One maximum pairing of posted rows. Unpaired line numbers can vary. No identity verified.',
      ...result,
    }
    download('posting-window.json', doc)
  }
}
