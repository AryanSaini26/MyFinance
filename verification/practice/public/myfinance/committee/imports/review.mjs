import { review, sample, maxBytes } from './check.mjs'
const $ = (s) => document.querySelector(s)
const money = (leg) =>
  (leg.unit === 'CAD' ? 'C$' : 'US$') +
  (leg.value / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const rate = (a, b) =>
  ((a.unit === 'CAD' ? a.value : b.value) / (a.unit === 'USD' ? a.value : b.value)).toFixed(4)
let report = null,
  hide = false,
  shuffled = false,
  group = 0,
  choices = new Map(),
  generation = 0
function message(text = '', error = false) {
  $('#notice').classList.toggle('issue', error)
  $('#notice').textContent = text
  $('#notice').hidden = !text
}
function refs(label, groups) {
  if (!groups.length) return ''
  return `<details><summary>${label} (${groups.length})</summary><div class="refs" tabindex="0" role="region" aria-label="${label}"><ol>
    ${groups.map((v) => `<li>${v.join(' · ')}</li>`).join('')}
  </ol></div></details>`
}
function plot(batch, pairs) {
  const { outgoing, incoming } = batch
  if (outgoing.length > 10 || incoming.length > 10)
    return '<p>Large conversion group. Review the row references below.</p>'
  const node = (leg) => {
    const match = pairs.find(([from]) => from === leg.ref)
    const paired = match && incoming.find(item => item.ref === match[1])
    const label = paired ? `<small>${rate(leg,paired)} CAD/USD</small>` : ''
    return `<div><small>Line ${leg.ref}</small><b>${money(leg)}</b>${label}</div>`
  }
  const y = (i, n) => (100 * (i + 0.5)) / n
  const paths = pairs
    .map(([from, to]) => {
      const a = outgoing.findIndex((leg) => leg.ref === from),
        b = incoming.findIndex((leg) => leg.ref === to)
      const start = y(a, outgoing.length),
        end = y(b, incoming.length)
      return `<path d="M6 ${start} C48 ${start} 52 ${end} 94 ${end}" fill="none" vector-effect="non-scaling-stroke" stroke-width="2.5" stroke="var(--${a % 2 ? 'teal' : 'blue'})"/>`
    })
    .join('')
  return `<div class="pair-map"><div>${outgoing.map(node).join('') || 'No debit'}</div>
    <svg role="img" aria-label="${pairs.length} matched pairs. ${pairs.map(([from,to])=>from+' to '+to).join(', ')}" viewBox="0 0 100 100" preserveAspectRatio="none">${paths}</svg>
    <div>${incoming.map(node).join('') || 'No credit'}</div></div>`
}
function fx(batch) {
  const { matches, outgoing, incoming, select, unresolved } = batch
  const manual = choices.get(group)
  const pairs = matches.slice()
  if (manual !== undefined)
    for (const i of [0, 1]) pairs.push([select.out[i].ref, select.inc[manual === i ? 0 : 1].ref])
  const verified = outgoing.length <= 10 && incoming.length <= 10 ? "" : pairs
    .map(([a, b], i) => {
      const from = outgoing.find((leg) => leg.ref === a),
        to = incoming.find((leg) => leg.ref === b)
      return `<div><dt><i class="swatch p${outgoing.indexOf(from) % 2}"></i>${a} → ${b}${i >= matches.length ? ' (manual)' : ''}</dt><dd>${rate(from, to)}</dd></div>`
    })
    .join('')
  return `${plot(batch, pairs)}
    ${verified ? `<h3>CAD per US dollar</h3><dl>${verified}</dl>` : ''}
    ${matches.length ? `<p class="gain">${matches.length} ${matches.length === 1 ? 'pair agrees' : 'pairs agree'} with both conversion descriptions.</p>` : ''}
    ${
      manual !== undefined
        ? `<p>Two pairs use your selection for this review only. Check your original confirmations.</p><button class="quiet" id="undo">Undo selection</button>`
        : unresolved.length
          ? `<p class="warning">${unresolved.length} unmatched rows. ${select ? 'Either pairing gives the same totals. Check a confirmation before choosing.' : 'Check for a missing leg, conflicting descriptions or repeated values.'}</p>
        ${
          select
            ? `<label>Which deposit belongs to ${money(select.out[0])} (${select.out[0].ref})?
           <select id="pair"><option value="">Leave unresolved</option>${select.inc.map((leg, i) => `<option value="${i}">${money(leg)} (${leg.ref})</option>`).join('')}</select></label>`
            : ''
        }
        ${refs('Unmatched rows', [unresolved])}`
          : ''
    }`
}
function walkthrough(batch) {
  const naive = batch.outgoing.map((leg, i) => rate(leg, batch.incoming[i]))
  return `<h2>Same totals, different rates</h2>
    <p>Two exchanges share a timestamp. Pair each debit with the next credit in file order and watch what changes.</p>
    <dl><div><dt>Debited</dt><dd>C$206.25</dd></div><div><dt>Credited</dt><dd>US$150.00</dd></div>
      <div><dt>Rates by row order</dt><dd>${naive.join(' &amp; ')}</dd></div></dl>
    <p class="${shuffled ? 'warning' : 'hint'}">${shuffled ? 'The same four rows now imply two different rates by position.' : 'The file order happens to give the right answer. Try swapping the credits.'}</p>
    <button class="wide" id="hide">${hide ? 'Restore descriptions' : 'Hide descriptions'}</button>
    <p class="footnote">${hide ? 'Can you recover the two pairs from amounts alone?' : 'Each description names both amounts and currencies.'}</p>`
}
function rowReview(data) {
  const { sizes, repeats, overlaps, skipped, unknown } = data
  return `<h2>Activities to check</h2>
    <p>${sizes.map((n, i) => `File ${i ? 'B' : 'A'} · ${n} activities`).join(' &nbsp; ')}</p>
    <dl><div><dt>Repeated row groups</dt><dd>${repeats.length}</dd></div>
      <div><dt>Other possible overlap groups</dt><dd>${overlaps.length}</dd></div>
      <div><dt>FX groups</dt><dd>${data.groups.length}</dd></div></dl>
    <p class="hint">A2 means the record starting on line 2 of the first file. Check the originals. Two identical rows can represent separate trades.</p>
    ${refs('Identical fields', repeats)}${refs('Same day, amount, currency and symbol', overlaps)}
    ${unknown.length ? `<p class="warning">${unknown.length} rows lack a valid currency or signed amount in cents. Only exact comparisons apply to them.</p>${refs('Exact check only', [unknown])}` : ''}
    ${skipped.length ? `<p class="warning">${skipped.length} FX rows lack an account, time, supported currency or nonzero cent amount.</p>${refs('Outside FX check', [skipped])}` : ''}`
}
function draw(focus) {
  const data = report || review([sample(shuffled)], hide)
  const batch = data.groups[group]
  $('#clear').hidden = !report
  $('#review').innerHTML = `
   <div class="spread">
     <section class="choices">
       <div class="row"><h2>Currency conversions</h2><small>${report ? 'Your files' : 'Four-row example'}</small></div>
       ${
         batch
           ? `<p>File ${batch.file} · ${batch.date} at ${batch.clock}</p>
       ${data.groups.length > 1 ? `<div class="row spacer"><button id="prev" ${!group ? 'disabled' : ''}>Previous</button><small>${group + 1} of ${data.groups.length}</small><button id="next" ${group + 1 === data.groups.length ? 'disabled' : ''}>Next</button></div>` : ''}
       ${report ? '' : `<div class="rules" role="group" aria-label="Example row order">
      <button id="original" aria-pressed="${!shuffled}">Original rows</button>
      <button id="shuffle" aria-pressed="${shuffled}">Swap credits</button>
    </div>`}
       ${fx(batch)}`
           : '<p>No qualifying conversion rows. Other activities are included in the row comparison.</p>'
       }
     </section>
     <section class="summary">${report ? rowReview(report) : walkthrough(batch)}</section>
   </div>
   <div class="below"><small>${report ? 'No changes are written to your files.' : 'Example data is fictional. Start a local check by choosing one or two CSVs.'}</small>
    <button class="quiet" id="guideButton">CSV requirements</button></div>`
  if (focus) $(focus)?.focus({ preventScroll: true })
}
function clear() {
  generation++
  report = null
  group = 0
  hide = false
  shuffled = false
  choices.clear()
  $('#csv').value = ''
  $('#choose').disabled = false
  message()
}
$('#choose').onclick = () => $('#csv').click()
$('#clear').onclick = () => {
  clear()
  draw('#choose')
  message('Files cleared. Showing the fictional example.')
}
$('#csv').onchange = async (event) => {
  const files = [...event.target.files]
  if (!files.length) return
  clear()
  const token = generation
  $('#choose').disabled = true
  draw()
  message('Checking locally…')
  try {
    if (files.length > 2 || files.some((f) => f.size > maxBytes))
      throw Error('Choose up to two CSV files, each 512 KB or smaller.')
    const inputs = await Promise.all(
      files.map((f) =>
        f.text().catch(() => {
          throw Error('Could not read the CSV. Try a local copy.')
        }),
      ),
    )
    if (token !== generation) return
    report = review(inputs)
    message('Local check complete. Review flagged rows before editing your portfolio.')
    draw('#clear')
  } catch (error) {
    if (token === generation) message(error.message + ' Showing the fictional example.', true)
  } finally {
    if (token === generation) $('#choose').disabled = false
  }
}
$('#review').onclick = (event) => {
  const button = event.target.closest('button')
  if (!button) return
  const id = button.id
  if (id === 'guideButton') {
    $('#guide').open = true
    $('#guide summary').focus()
    return
  }
  if (id === 'undo') {
    choices.delete(group)
    draw('#pair')
    return
  }
  if (id === 'next' || id === 'prev') {
    group += id === 'next' ? 1 : -1
    draw(group === 0 ? '#next' : group === report.groups.length - 1 ? '#prev' : '#' + id)
    return
  }
  if (report) return
  if (id === 'hide') hide = !hide
  else shuffled = id === 'shuffle'
  choices.clear()
  draw('#' + id)
}
$('#review').onchange = (event) => {
  if (event.target.id === 'pair' && event.target.value !== '') {
    choices.set(group, Number(event.target.value))
    draw('#undo')
  }
}
draw()
