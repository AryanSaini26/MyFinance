import { example, readCase, parseCash, replay } from './allocation.mjs'
const view = document.querySelector('#content'),
  error = document.querySelector('#error')
const money = (n) =>
  new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency: 'CAD',
    minimumFractionDigits: n % 100 ? 2 : 0,
  }).format(n / 100)
const price = (n) => (n / 100).toFixed(2)
const day = (s) =>
  new Date(s).toLocaleDateString('en-CA', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
const esc = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const rules = {
  first: 'Fund in meeting order',
  last: 'Protect later purchases',
  low: 'Lowest possible total',
  high: 'Highest possible total',
}
const diff = (n) => (n === 0 ? 'Same ending value' : money(Math.abs(n)) + (n > 0 ? ' ahead' : ' behind'))
const kind = (n) => (n === 0 ? '' : n > 0 ? 'plus' : 'minus')
const btn = (cmd, label, cls = '') =>
  `<button type="button" data-do="${cmd}" class="${cls}">${label}</button>`
let data = example(),
  choice = null,
  showing = 'first',
  turn = 0
function show(html, focus = true) {
  turn++
  error.textContent = ''
  view.innerHTML = html
  if (focus) {
    document.querySelector('#app').focus()
    window.scrollTo(0, 0)
  }
}
function problem(e) {
  error.textContent = e.message || 'Unable to read the case.'
  error.scrollIntoView({ block: 'nearest' })
}
function start(focus = true) {
  choice = null
  const options = `<div class="tools">${btn('edit', 'Edit case')}${btn('open', 'Open case')}<input type="file" hidden id="local" name="file" accept=".json,application/json"></div>`
  const r = replay(data)
  show(
    `<div class="intro"><div><h1>Keep the holding?</h1><p>Without the sale, which purchases would you fund first?</p></div>${options}</div>
 <div class="split agenda"><div class="left">
 <div class="labels"><h2>Cash available</h2><strong class="headline">C${money(data.initial)}</strong></div>
 <ol aria-live="polite" class="path" id="funding"></ol>
 <details><summary>How the sale funded every order</summary>
 <p>The sale added ${money(data.proceeds)}. After all purchases and scheduled deposits, ${money(r.sale.cash)} remained.</p></details></div>
 <form id="choose" class="right">
 <fieldset><legend>Which orders take priority?</legend>
 ${['first', 'last'].map((k, i) => `<label class="opt"><input type="radio" required name="policy" value="${k}" ${i ? '' : 'checked'}><span>${i ? 'Reserve for later' : 'Earlier first'}</span></label>`).join('')}
 </fieldset><p id="method"></p><button class="primary" type="submit">Lock rule and reveal</button>
 <p class="tail">Fictional case · CAD · Returns stay hidden until you lock.</p></form></div>
 <div class="tail"><p>Facilitating a group? Print the agenda before revealing outcomes.</p><div class="tools">${btn('print', 'Print agenda')}${btn('reset', 'Reset example')}</div></div>`,
    focus,
  )
  const form = view.querySelector('#choose')
  function preview() {
    const key = form.elements.policy.value
    view.querySelector('#method').textContent =
      key === 'first'
        ? 'Buy each order as it comes up, if cash allows.'
        : 'Reserve cash for the latest affordable orders first.'
    view.querySelector('#funding').innerHTML = data.orders
      .map((o, i) => {
        const funded = r[key].rows[i].funded
        return `<li><div><strong>${esc(o.name)}</strong><time>${day(o.date)}</time>${o.inflow ? '<small>Deposit ' + money(o.inflow) + ' first</small>' : ''}</div><div><strong>C${money(o.cost)}</strong><small class="${funded ? 'plus' : 'minus'}">${funded ? 'Funded' : 'Unfunded'}</small></div></li>`
      })
      .join('')
  }
  form.onchange = preview
  preview()
}
function reveal(focus = true) {
  const r = replay(data),
    selected = r[showing],
    locked = r[choice],
    delta = locked.total - r.sale.total
  const ceiling = Math.max(1, r.high.total, r.sale.total)
  const bar = (label, amt) =>
    `<div class="scale"><div class="labels"><span>${label}</span><strong>${money(amt)}</strong></div><div class="track"><span style="width:${(100 * amt) / ceiling}%"></span></div></div>`
  const rows = selected.rows
    .map((row, i) => {
      const o = data.orders[i]
      return `<div class="orderline"><div><small>${day(o.date)}${o.inflow ? ' · Added ' + money(o.inflow) : ''}</small><strong>${esc(o.name)}</strong><small>${money(row.before)} cash · ${money(row.reserved)} reserved</small></div><div><b class="${row.funded ? '' : 'minus'}">${row.funded ? 'Bought for ' + money(o.cost) : 'Skipped · short ' + money(row.gap)}</b><small>${row.funded ? 'Ends at ' + money(o.end) : money(row.spendable) + ' available of ' + money(o.cost)}</small><small>${money(row.after)} cash left</small></div></div>`
    })
    .join('')
  const gapIndex = locked.rows.findIndex((v) => !v.funded)
  const reason =
    gapIndex === -1
      ? 'You could buy every proposal without selling.'
      : `On ${day(data.orders[gapIndex].date)}, ${esc(data.orders[gapIndex].name)} was the first purchase you skipped. You had ${money(locked.rows[gapIndex].spendable)} available after reservations.`
  show(
    `<div class="intro"><div><h1>What the sale changed</h1><p>Locked rule · ${rules[choice]}</p></div><div class="tools">${btn('restart', 'New round')}${btn('save', 'Export review', 'primary')}</div></div>
 <div class="split"><div class="left"><h2>Keeping the holding left you</h2><div class="headline ${kind(delta)}">${delta === 0 ? 'Even with the sale' : diff(delta)}</div><p>${reason}</p>${bar('Sold and funded all', r.sale.total)}${bar('Kept under your rule', locked.total)}</div>
 <div class="right"><h2>Could another rule change it?</h2><div class="headline">${money(r.low.total)}${r.low.total !== r.high.total ? ' – ' + money(r.high.total) : ''}</div>
 <p>${r.count === 1 ? 'Only one fully allocated plan fits.' : r.count + ' fully allocated plans fit without selling. The endpoints use hindsight.'} ${r.low.total < r.sale.total && r.high.total > r.sale.total ? 'The funding rule can reverse your conclusion.' : ''}</p>
 <dl class="metrics"><div><dt>Sale price</dt><dd>${money(data.proceeds)}</dd></div><div><dt>Holding at review</dt><dd>${money(data.held)}</dd></div></dl>
 <p>Every plan includes idle cash and all scheduled deposits.</p></div></div>
 <section class="breakdown"><h2>Inspect a plan</h2><div class="tools">${Object.keys(rules)
   .map(
     (k) => `<button type="button" data-do="see-${k}" aria-pressed="${showing === k}">${rules[k]}</button>`,
   )
   .join('')}</div>
 <p role="status">${choice === showing ? 'Your locked rule' : 'Alternative'} · ${money(selected.total)} in total · ${diff(selected.total - r.sale.total)} versus selling</p>${rows}
 <div class="sum"><b>Ending holdings ${money(selected.invested)}</b><b>Cash ${money(selected.cash)}</b><b>Total ${money(selected.total)}</b></div></section>
 <div class="tail"><p>Which purchase did you give up to keep the holding?</p><div class="tools">${btn('print', 'Print review')}${btn('edit', 'Edit case')}</div></div>`,
    focus,
  )
  if (!focus) view.querySelector('[aria-pressed="true"]').focus({ preventScroll: true })
}
function input(k, label, v, type = 'text') {
  return `<label>${label}<input name="${k}" type="${type}" ${type === 'date' ? '' : k === 'name' ? 'maxlength="40"' : 'inputmode="decimal"'} required value="${esc(v)}"></label>`
}
function orderFields(o) {
  return `<div class="fields purchase">${input('date', 'Meeting date', o.date, 'date')}${input('name', 'Proposal', o.name)}${input('inflow', 'New cash', price(o.inflow))}${input('cost', 'Order cost', price(o.cost))}${input('end', 'End value', price(o.end))}${btn('remove', 'Remove')}</div>`
}
function edit() {
  show(`<div class="intro"><div><h1>Prepare a case</h1><p>Facilitator view. Includes outcomes. Enter CAD amounts and put orders in date order. New cash arrives just before the listed order.</p></div></div>
 <form class="edit"><div class="fields">${input('initial', 'Starting cash', price(data.initial))}${input('proceeds', 'Sale proceeds', price(data.proceeds))}${input('held', 'Holding at review if kept', price(data.held))}</div>
 <fieldset><legend>Purchases · 2 to 10</legend><div id="orders">${data.orders.map(orderFields).join('')}</div></fieldset>
 ${btn('add', 'Add order')}<div class="tail">${btn('cancel', 'Discard edits')}<button class="primary">Use case and start round</button></div></form>`)
}
function download() {
  const r = replay(data)
  const payload = {
    format: 'myfinance/committee-replay/v1',
    scenario: data,
    selected: choice,
    review: { sale: r.sale, locked: r[choice], low: r.low, high: r.high, count: r.count },
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }))
  a.download = 'paper-review.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
view.addEventListener('submit', (e) => {
  e.preventDefault()
  const f = e.target
  try {
    if (f.id === 'choose') {
      choice = showing = f.elements.policy.value
      reveal()
      return
    }
    const get = (el, k) => el.querySelector('[name="' + k + '"]').value.trim()
    const amount = (el, k) => parseCash(get(el, k))
    const orders = [...f.querySelectorAll('.purchase')].map((el) => ({
      name: get(el, 'name'),
      date: get(el, 'date'),
      inflow: amount(el, 'inflow'),
      cost: amount(el, 'cost'),
      end: amount(el, 'end'),
    }))
    data = readCase({
      initial: amount(f, 'initial'),
      proceeds: amount(f, 'proceeds'),
      held: amount(f, 'held'),
      orders,
    })
    start()
  } catch (e) {
    problem(e)
  }
})
view.addEventListener('change', async (e) => {
  const f = e.target.files?.[0]
  if (!f) return
  const token = turn
  e.target.value = ''
  try {
    if (f.size > 65536) throw new Error('Select a JSON case under 64 KB.')
    const payload = JSON.parse(await f.text())
    if (token !== turn) return
    if (payload?.format !== 'myfinance/committee-replay/v1')
      throw new Error('Choose a MyFinance paper review JSON file.')
    data = readCase(payload.scenario)
    start()
  } catch (err) {
    if (token === turn)
      problem(err instanceof SyntaxError ? new Error('Invalid JSON. Choose an exported paper review.') : err)
  }
})
view.addEventListener('click', (e) => {
  const button = e.target.closest('[data-do]'),
    action = button?.dataset.do
  if (!action) return
  error.textContent = ''
  if (action === 'print') window.print()
  if (action === 'save') download()
  if (action === 'open') view.querySelector('#local').click()
  if (action === 'reset') {
    data = example()
    start()
  }
  if (action === 'edit') edit()
  if (action === 'cancel') choice ? reveal() : start()
  if (action === 'restart') start()
  if (action.startsWith('see-')) {
    showing = action.slice(4)
    reveal(false)
  }
  if (action === 'add') {
    const container = view.querySelector('#orders')
    if (container.children.length >= 10) return problem(new Error('Ten purchases is the limit.'))
    container.insertAdjacentHTML(
      'beforeend',
      orderFields({ name: '', date: '', cost: 100000, inflow: 0, end: 100000 }),
    )
    container.lastElementChild.querySelector('input').focus()
  }
  if (action === 'remove') {
    if (view.querySelectorAll('.purchase').length <= 2) return problem(new Error('Keep at least two orders.'))
    const row = button.closest('.purchase'),
      next = row.nextElementSibling || row.previousElementSibling
    row.remove()
    next.querySelector('input').focus()
  }
})
start(false)
