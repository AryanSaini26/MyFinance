import { volumeView } from './volume-view.mjs'
import { forwardView } from './forward-view.mjs'
import { study } from './study.mjs'
import { attribution, cases, next, path, readParams, replay, sizes } from './model.mjs'

const el = (id) => document.getElementById(id)
const usd = (cents) => '$' + (Math.abs(cents) / 100).toFixed(2)
const delta = (n) => (n < 0 ? '−' : n > 0 ? '+' : '') + usd(n)
const budget = (size) => '$' + size.toLocaleString('en-US')
const gap = (n) => (n === 0 ? 'Even' : usd(n) + (n > 0 ? ' ahead' : ' behind'))
const row = (label, cents) =>
  `<div><dt>${label}</dt><dd class="${cents < 0 ? 'loss' : cents ? 'gain' : ''}">${delta(cents)}</dd></div>`
let { id, size } = readParams(location.search)
const options = new URLSearchParams(location.search)
if (options.get('blind') === '1') {
  const draw = crypto.getRandomValues(new Uint32Array(1))[0]
  id = 1 + (draw % (cases - 2))
  if (id >= 96) id++
  if (id >= 236) id++
}
const walkthrough = options.get('explain') === '1' && !options.has('blind')
let vote = walkthrough ? { choice: 'No vote', note: '', size } : undefined
const url = (caseId, amount) =>
  location.origin + location.pathname + '?case=' + caseId + '&size=' + amount
const link = () => (vote ? url(next(id), vote.size) : url(id, size))
const controls = () =>
  `<div class="sizes" role="group" aria-label="Position budget">${sizes.map((amount) => `<button data-size="${amount}" aria-pressed="${amount === size}">${budget(amount)}</button>`).join('')}</div>`
function clearCopy() {
  el('status').textContent = ''
  el('fallback').hidden = true
  el('fallback').value = ''
}
function render(focus) {
  clearCopy()
  el('copy').textContent = vote ? 'Copy next case link' : 'Copy case link'
  // The vote and the original budget are immutable for this reveal.
  const original = vote?.size ?? size
  history.replaceState(
    null,
    '',
    url(id, walkthrough ? size : original) + (walkthrough ? '&explain=1' : ''),
  )
  const p = path(id, size)
  const { from, to } = p
  el('exercise').innerHTML = vote
    ? results(replay(id, size))
    : `
  <div class="meta">Case ${id} of ${cases} · Committee vote</div>
  <h1 tabindex="-1">Sell ${from} to buy ${to}?</h1>
  <p>Would you switch if selling takes several ticks?</p>
  <div class="grid">
   <div>
    <h2>If filled instantly</h2>
    <dl>${row(`Keep ${p.qty} units of ${from}`, p.keep)}${row(`Switch to ${p.target} units of ${to}`, p.instant)}</dl>
    <p class="numbers">${from} bid ${usd(p.old.bid)} → ${usd(p.closing)} close<br>${to} ask ${usd(p.idea.ask)} → ${usd(p.proposed)} close</p>
    <h2>Position budget</h2>${controls()}
   </div>
   <form id="ballot">
    <fieldset><legend>Group decision</legend>
     <div class="choices"><label><input type="radio" name="side" value="Keep ${from}" required>Keep ${from}</label>
     <label><input type="radio" name="side" value="Switch to ${to}">Switch to ${to}</label></div>
    </fieldset>
    <details class="reason"><summary>Add a reason (optional)</summary>
    <textarea aria-label="Reason for your vote" id="note" maxlength="300" rows="2"></textarea></details>
    <button class="primary">Lock vote and reveal fills</button>
   </form>
  </div>
  <p class="privacy">Votes stay in this tab until you reload or change cases.</p>
  <div class="change">
    <a href="${url(next(id), size)}" id="another">Try a different case</a>
    <form id="choose"><label for="case">Case number</label><input type="number" inputmode="numeric" id="case" required min="1" max="${cases}" value="${id}"><button>Open case</button></form>
  </div>`
  if (vote) {
    el('note-text').textContent = vote.note
    el('download').onclick = download
  } else {
    el('choose').onsubmit = (e) => {
      e.preventDefault()
      const selected = el('case').valueAsNumber
      if (!Number.isInteger(selected) || selected < 1 || selected > cases || selected === id) return
      id = selected
      render('h1')
    }
    el('ballot').onsubmit = (e) => {
      e.preventDefault()
      vote = { choice: new FormData(el('ballot')).get('side'), size, note: el('note').value.trim() }
      render('h1')
    }
  }
  for (const b of document.querySelectorAll('[data-size]')) {
    b.onclick = () => {
      if (size === Number(b.dataset.size)) return
      const note = el('note')?.value
      size = Number(b.dataset.size)
      // A changed budget requires a fresh choice before locking.
      render(vote ? 'h1' : '[aria-pressed="true"]')
      if (!vote) {
        el('note').value = note
        if (note) el('note').parentElement.open = true
      }
    }
  }
  if (focus) {
    document.querySelector(focus).focus({ preventScroll: true })
    if (focus === 'h1') el('exercise').scrollIntoView({ block: 'start' })
  }
}
function chart(r) {
  const points = attribution(r)
  const first = points.find((p) => p.value * r.edge < 0)
  const high = Math.max(0, ...points.map((p) => p.value)),
    low = Math.min(0, ...points.map((p) => p.value))
  const x = (tick) => 8 + (584 * tick) / points.at(-1).tick
  const y = (cents) => 9 + (106 * (high - cents)) / (high - low || 1)
  const line = points.map((p) => x(p.tick) + ',' + y(p.value)).join(' ')
  const explanation = first
    ? 'Tick ' + first.tick + ' is the first fill to reverse the opening comparison.'
    : 'No fill reverses the opening comparison.'
  return `<figure>
  <figcaption>Opening difference after each fill</figcaption>
  <svg viewBox="0 0 600 124" width="600" height="124" aria-hidden="true">
   <line x1="0" x2="600" y1="${y(0)}" y2="${y(0)}" stroke="currentColor" stroke-dasharray="5 6"/>
   <polyline points="${line}" fill="none" stroke="currentColor" stroke-width="2.5"/>
   ${points.map((p) => `<circle cx="${x(p.tick)}" cy="${y(p.value)}" r="${first === p ? 7 : 4}" class="${p.value < 0 ? 'loss' : 'gain'}" fill="currentColor"/>`).join('')}
  </svg>
  <div class="numbers"><span>Start ${delta(r.edge)}</span><span>Tick ${points.at(-1).tick} · ${delta(points.at(-1).value)}</span></div>
  <p>${explanation} The dashed line marks a tie with keeping ${r.from}. This chart isolates execution costs at fixed closing prices.</p>
 </figure>`
}
function results(r) {
  const deep = replay(id, size, true)
  return `<div class="meta">Case ${id} · Switch ${r.from} to ${r.to} · ${budget(size)}</div>
 <div class="grid">
 <div>
  <h1 tabindex="-1" class="${r.versus < 0 ? 'loss' : 'gain'}">${gap(r.versus)}</h1>
  <p>Compared with keeping ${r.from}</p>
  ${chart(r)}
  <dl>${row('Keep ' + r.from, r.keep)}${row('Instant switch', r.instant)}${row('Simulated fills', r.executed)}</dl>
 </div>
 <div>
  <h2>What changed the result?</h2>
  <dl>${row('At the opening quotes', r.edge)}${row('Sale proceeds', r.saleDelta)}${row('Cost to buy ' + r.to, r.buyDelta)}
   ${r.quantityDelta ? row('Change in quantity', r.quantityDelta) : ''}</dl>
  <p class="numbers">${r.soldAt} ${r.soldAt === 1 ? 'tick' : 'ticks'} to sell ${r.qty} ${r.from} · ${r.bought} ${r.to} bought</p>
  <h2>Try another budget</h2>${controls()}
 </div></div>
 <div class="depths">
 <h2>Switch versus hold by budget</h2>
 <dl>${sizes.map((amount) => row(budget(amount), replay(id, amount).versus)).join('')}</dl>
 <p>Each budget buys whole shares. Smaller and larger orders can agree even when the middle one goes the other way.</p>
 </div>
 <details id="fills"><summary>View ${r.fills.length} fills</summary>
 <table><caption>Impact versus the opening bid or ask</caption>
 <thead><tr><th>Tick</th><th>Order</th><th>Units</th><th>Price</th><th>Impact</th></tr></thead>
 <tbody>${r.fills.map((f) => `<tr><td>${f.tick}</td><td>${f.side === 'sell' ? 'Sell ' + r.from : 'Buy ' + r.to}</td><td>${f.qty}</td><td>${usd(f.price)}</td><td>${delta(f.effect)}</td></tr>`).join('')}</tbody></table>
 <p>With the same delay but enough units at each quote, the switch ends ${gap(deep.versus).toLowerCase()} compared with keeping ${r.from}. The effect of limited size is ${delta(r.versus - deep.versus)}.</p>
 </details>
 <h2>${walkthrough ? 'Guided example · no vote recorded' : 'Locked vote · ' + vote.choice + ' at ' + budget(vote.size)}</h2>
 <p id="note-text"></p>
 <p>Give the next chair case ${next(id)}. The link opens a fresh ballot. ${walkthrough ? 'Try it before looking at the fills.' : 'Only the downloaded handoff includes this vote and your note.'}</p>
 <div class="actions"><a class="primary" href="${link()}">Start next case</a><button id="download">Download handoff</button></div>`
}
function download() {
  const r = replay(id, walkthrough ? size : vote.size)
  const text = [
    'MyFinance · 30 ticks · Synthetic USD · Paper exercise',
    `Case ${id} · ${budget(r.size)} · ${r.from} to ${r.to}`,
    'Vote: ' + vote.choice,
    'Reason: ' + (vote.note || 'None recorded'),
    'Keep ' + r.from + ': ' + delta(r.keep),
    'Instant switch: ' + delta(r.instant),
    'Simulated switch: ' + delta(r.executed),
    'Versus keeping: ' + delta(r.versus),
    'At the opening quotes: ' + delta(r.edge),
    'Sale proceeds: ' + delta(r.saleDelta),
    'Buy cost: ' + delta(r.buyDelta),
    'Quantity change: ' + delta(r.quantityDelta),
    'Replay: ' + url(id, r.size),
    'Next case: ' + link(),
    'What changed the decision? Try a different budget and compare.',
    '',
    'Tick / order / quantity / price / impact',
    ...r.fills.map((f) => [f.tick, f.side, f.qty, usd(f.price), delta(f.effect)].join(' / ')),
  ].join('\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  a.download = `pitch-${id}.txt`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
el('copy').onclick = async () => {
  const target = link()
  try {
    await navigator.clipboard.writeText(target)
    if (link() === target) el('status').textContent = 'Link copied'
  } catch {
    if (link() !== target) return
    el('status').textContent = 'Select and copy the link'
    el('fallback').hidden = false
    el('fallback').value = target
    el('fallback').select()
  }
}
if (options.get('study') === 'path') study()
else if (options.get('study') === 'forward') forwardView()
else if (options.get('study') === 'volume') volumeView()
else render()
