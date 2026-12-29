import { sampleLedger, readLedger, assess } from '../replay/snapshots.mjs'
const by = (id) => document.getElementById(id)
const fmt = (n) =>
  new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency: 'CAD',
    minimumFractionDigits: n % 100 ? 2 : 0,
  }).format(n / 100)
let records
function load(text) {
  const parsed = readLedger(text)
  const dates = Array.from(new Set(parsed.map((r) => r.observed)))
  const days = Array.from(new Set(parsed.map((r) => r.day))).sort()
  const opts = (ls) => ls.map((d) => new Option(d, d))
  by('cutoff').replaceChildren(...opts(dates))
  by('when').replaceChildren(...opts(days))
  by('when').value = text === sampleLedger ? '2026-10-09' : days.at(-1)
  by('cutoff').value = text === sampleLedger ? '2026-10-12' : dates.at(-1)
  records = parsed
  by('source').textContent =
    (text === sampleLedger ? 'Fictional example' : 'Local CSV') + ' · CAD · Files stay in this tab'
  by('issue').textContent = ''
  draw()
}
function draw() {
  const asOf = by('when').value,
    known = by('cutoff').value
  const { a, b, total, transfers } = assess(records, asOf, known)
  const card = (s, l) =>
    `<div><dt>Account ${l}</dt><dd>${s ? fmt(s.value) : 'Unknown'}<small>${s ? (s.stale ? 'Stale · ' : 'As of ') + s.day : 'Missing or conflicting'}</small></dd></div>`
  const movements = transfers
    .map(
      (t) =>
        `<li><div><time>${t.day}</time><strong>${fmt(t.value)} from ${t.from}</strong></div><div>${t.credit ? '<strong class="plus">Records linked</strong><small>Credit dated ' + t.credit + '</small>' : '<strong class="minus">Unresolved</strong><small>Check the reference</small>'}</div>${t.alternatives.length ? `<details><summary>Possible credits · check proof</summary>${t.alternatives.map((group) => '<p>' + (group.length === 2 ? 'Possible split · ' : '') + group.map((v) => fmt(v.value) + ' on ' + v.day).join(' + ') + '</p>').join('')}<small>Up to three possibilities. An amount alone cannot confirm a transfer.</small></details>` : ''}</li>`,
    )
    .join('')
  by('result').innerHTML =
    `<div class="left"><h2>Reported balances</h2><div class="headline">${total === null ? 'Incomplete' : fmt(total)}</div>
 <dl class="accounts">${card(a, 'A')}${card(b, 'B')}</dl><p>${a?.stale || b?.stale ? 'One or both balances predate the chosen day. Their sum may misstate the cash you had.' : 'Only recorded balances contribute to the total.'}</p></div>
 <div class="right"><h2>Outgoing transfers</h2>${movements ? '<ol class="path">' + movements + '</ol>' : '<p>No outgoing records yet.</p>'}<p>A reference links records across accounts. It does not establish when funds were available. The total stays unchanged.</p></div>`
  const s = by('cutoff')
  by('next').disabled = s.selectedIndex === s.options.length - 1
  const before =
    s.selectedIndex > 0 ? assess(records, asOf, s.options[s.selectedIndex - 1].value).transfers : []
  const linked = transfers.filter((t) => t.credit).length
  const lost = transfers.filter((t) => !t.credit && before.some((b) => b.id === t.id && b.credit))
  const state = lost.length
    ? 'Reopened'
    : !transfers.length
      ? 'No outgoing transfers'
      : linked === transfers.length
        ? 'Linked'
        : 'Unresolved'
  const example = by('source').textContent.startsWith('Fictional')
  let explanation = linked + ' of ' + transfers.length + ' outgoing records linked.'
  if (example && asOf === '2026-10-09') {
    if (known === '2026-10-12') explanation = 'The October 12 credit has no transfer reference.'
    if (known === '2026-10-13') explanation = 'The October 12 credit now shares the debit’s reference.'
    if (known === '2026-10-14') explanation = 'The October 12 credit was corrected to payroll.'
    if (known >= '2026-10-12') explanation += ' October 9 still shows C$4,000.'
  }
  by('update').innerHTML =
    `<strong class="${state === 'Linked' ? 'plus' : 'minus'}">${state} · ${known}</strong> ${explanation}`
}
by('next').onclick = () => {
  by('cutoff').selectedIndex++
  draw()
}
by('when').onchange = by('cutoff').onchange = draw
by('sample').href = URL.createObjectURL(new Blob([sampleLedger], { type: 'text/csv' }))
let token = 0
by('reset').onclick = () => {
  token++
  load(sampleLedger)
}
by('open').onclick = () => by('file').click()
by('file').onchange = async (e) => {
  const t = ++token,
    file = e.target.files[0]
  e.target.value = ''
  if (!file) return
  try {
    if (file.size > 262144) throw Error('Select a CSV under 256 KB.')
    const text = await file.text()
    if (t === token) load(text)
  } catch (err) {
    if (t === token) by('issue').textContent = err.message + ' Previous review kept.'
  }
}
load(sampleLedger)
