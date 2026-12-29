import { append, display, load, save, summary, outstanding, maxBytes, limit } from './ledger.mjs'
import { example } from './example.mjs'
const by = (id) => document.getElementById(id)
const upload = by('upload')
const fields = ['opening', 'activity', 'closing'].map(by)
const label = (r) => (r.symbol ? r.symbol + ' · ' + r.currency : r.currency + ' cash')
const fmt = (r, n) => display(n, r.symbol ? '' : r.currency)
const period = (date) =>
  new Date(date).toLocaleDateString('en-CA', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const difference = (r) =>
  r.delta == null
    ? 'Need a statement'
    : r.delta === 0n
      ? r.duplicate
        ? 'Check repeated rows'
        : 'Agrees'
      : fmt(r, r.delta < 0n ? -r.delta : r.delta) +
        (r.symbol ? ' units' : '') +
        (r.delta < 0n ? ' short' : ' extra')
let journal = append([], example),
  demo = 0,
  turn = 0,
  mode,
  trigger

const examples = ['', 'corrected', 'dividend', 'cash']
function draw(index = journal.length - 1) {
  const month = journal[index]
  const current = index === journal.length - 1
  by('source').textContent = demo == null ? 'Local review' : 'Fictional example'
  by('exampleLink').hidden = demo == null
  by('copyStatus').textContent = ''
  by('fallback').hidden = true
  by('fallback').value = ''
  const stage = demo == null ? '' : examples[index]
  history.replaceState(null, '', location.pathname + (stage ? '?example=' + stage : ''))
  by('lines').setAttribute('aria-expanded', 'false')
  by('lines').textContent = 'View all lines (' + month.results.length + ')'
  by('version').replaceChildren(
    ...journal.map((m, i) => new Option(period(m.to) + (m.mode === 'revise' ? ' · v' + (i + 1) : ''), i)),
  )
  by('version').value = index
  by('demo').hidden = demo == null || !current || demo === 3
  by('demo').textContent =
    ['Try corrected holdings', 'Add late dividend', 'Update cash balance'][demo] || ''
  by('reset').textContent = demo == null ? 'Clear review' : 'Reset example'
  by('next').disabled = by('revise').disabled = !current
  const flags = month.results.filter((r) => r.state !== 'Agrees')
  const reopened = flags.find((r) => r.change === 'Reopened')
  by('title').textContent = reopened
    ? label(reopened) + ' reopened'
    : flags.length
      ? flags.length + ' ' + (flags.length === 1 ? 'item needs' : 'items need') + ' review'
      : 'All reported items agree'
  by('guidance').textContent =
    month.from +
    ' to ' +
    month.to +
    ' · ' +
    (month.results.length - flags.length) +
    ' of ' +
    month.results.length +
    ' agree'
  const carried = outstanding(journal.slice(0, index + 1))
  if (carried.length)
    by('guidance').textContent += ' · ' + carried.length + ' still open in earlier months'
  by('carry').replaceChildren()
  by('carry').hidden = !carried.length
  if (carried.length) {
    by('carry').append('Still open in earlier months ')
    for (const { row, to } of carried) {
      const a = document.createElement('button')
      a.className = 'quiet'
      a.textContent = period(to) + ' · ' + label(row) + ' · ' + difference(row)
      a.onclick = () => {
        const v = journal.findLastIndex((m) => m.to === to)
        draw(v)
        detail(journal[v], row, true)
      }
      by('carry').append(a)
    }
  }
  by('items').replaceChildren(
    ...month.results.map((r) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.innerHTML = '<strong></strong><span></span>'
      button.firstChild.textContent = label(r)
      button.lastChild.textContent = difference(r)
      if (r.state !== 'Agrees') button.lastChild.className = 'minus'
      button.onclick = () => detail(month, r, true)
      return button
    }),
  )
  by('items').scrollTop = 0
  detail(
    month,
    reopened || flags[0] || month.results.find((r) => r.change === 'Resolved') || month.results[0],
  )
  by('status').textContent = by('title').textContent + '. ' + by('guidance').textContent
}

function detail(month, r, focus = false) {
  const pos = month.results.indexOf(r)
  ;[...by('items').children].forEach((b, i) => b.setAttribute('aria-pressed', String(i === pos)))
  const e = by('evidence')
  e.replaceChildren()
  const line = (tag, value) => {
    const node = document.createElement(tag)
    node.textContent = value
    e.append(node)
    return node
  }
  line('h2', label(r))
  const issue =
    r.delta == null
      ? 'Missing ' +
        (!r.opening && !r.closing ? 'both snapshots' : !r.opening ? 'opening row' : 'closing row')
      : difference(r)
  line('strong', issue).className = 'headline ' + (r.state === 'Agrees' ? 'plus' : 'minus')
  const hint =
    r.delta == null
      ? 'Verify the position or balance. Enter zero only if the statement confirms it.'
      : r.delta !== 0n
        ? 'Check row ' + r.closing.line + ' in the closing file.'
        : 'Opening plus activity equals the reported close.'
  line('p', (r.change ? r.change + ' · ' : '') + hint)
  if (r.duplicate)
    line('p', 'Possible repeat. Both entries count until you verify them.').className = 'minus'
  const entries = line('dl', '')
  function pair(name, value) {
    const block = document.createElement('div'),
      dt = document.createElement('dt'),
      dd = document.createElement('dd')
    dt.textContent = name
    dd.textContent = fmt(r, value)
    block.append(dt, dd)
    entries.append(block)
  }
  pair('Opening' + (r.opening ? ' · row ' + r.opening.line : ''), r.opening?.amount)
  pair('Net activity', r.net)
  pair('Expected close', r.expected)
  pair('Reported close' + (r.closing ? ' · row ' + r.closing.line : ''), r.closing?.amount)
  if (!r.changes.length) line('p', 'No activity rows for this item. Check both snapshots.')
  else {
    const details = line('details', '')
    details.open = r.changes.length <= 3
    const summary = document.createElement('summary')
    summary.textContent = 'Activity rows (' + r.changes.length + ')'
    details.append(summary)
    const list = document.createElement('ol')
    for (const c of r.changes) {
      const li = document.createElement('li')
      li.textContent = c.day + ' · row ' + c.line + ' · ' + c.kind + ' · ' + fmt(r, c.amount)
      list.append(li)
    }
    details.append(list)
  }
  if (focus) {
    e.focus({ preventScroll: true })
    e.scrollIntoView({ block: 'nearest' })
  }
}

function cancel() {
  turn++
  upload.hidden = true
  upload.reset()
  by('issue').textContent = ''
  upload.querySelector('[type=submit]').disabled = false
}

function choose(kind, button) {
  cancel()
  mode = kind
  trigger = button
  by('mode').textContent = {
    new: 'Check one month',
    next: 'Carry the close forward',
    revise: 'Correct the latest month',
  }[kind]
  by('method').textContent = {
    new: 'A valid comparison will replace this review.',
    next: 'Use the following month’s activity and its independent closing statement. Earlier differences stay open.',
    revise:
      'Resupply activity and closing holdings for the current month. The previous version stays available.',
  }[kind]
  fields[0].hidden = fields[0].disabled = kind !== 'new'
  by('previous').textContent =
    kind === 'new' ? '' : 'From ' + journal.at(-1)[kind === 'next' ? 'to' : 'from']
  upload.hidden = false
  fields[kind === 'new' ? 0 : 1].focus()
}
for (const [id, m] of [
  ['import', 'new'],
  ['next', 'next'],
  ['revise', 'revise'],
])
  by(id).onclick = () => choose(m, by(id))
by('cancel').onclick = () => {
  cancel()
  trigger.focus()
}
by('version').onchange = () => {
  cancel()
  draw(Number(by('version').value))
}
by('lines').onclick = () => {
  const expanded = by('lines').getAttribute('aria-expanded') !== 'true'
  by('lines').setAttribute('aria-expanded', String(expanded))
  by('lines').textContent =
    (expanded ? 'Hide lines' : 'View all lines') + ' (' + by('items').childElementCount + ')'
}
by('copy').onclick = async () => {
  if (demo == null) return
  const url = location.origin + location.pathname + location.search
  try {
    await navigator.clipboard.writeText(url)
    if (demo != null && url === location.href) by('copyStatus').textContent = 'Link copied'
  } catch {
    if (demo == null || url !== location.href) return
    by('fallback').hidden = false
    by('fallback').value = url
    by('fallback').select()
  }
}
by('reset').onclick = () => {
  if (demo != null) return clearReview()
  const count = journal.length
  by('clearTitle').textContent = 'Clear ' + count + ' local version' + (count === 1 ? '' : 's') + '?'
  by('clearDialog').showModal()
}
by('keep').onclick = () => by('clearDialog').close()
by('saveFirst').onclick = () => by('save').click()
by('discard').onclick = () => {
  by('clearDialog').close()
  clearReview()
}
function clearReview() {
  cancel()
  journal = append([], example)
  demo = 0
  draw()
  by('source').focus({ preventScroll: true })
  by('source').scrollIntoView({ block: 'center' })
}
by('demo').onclick = () => {
  cancel()
  const [opening, activity, closing] = journal.at(-1).files
  const files = [opening, activity, closing]
  if (demo === 0) files[2] = closing.replace('RAIL,CAD,18', 'RAIL,CAD,20')
  if (demo === 1) files[1] = activity + '2026-10-29,Demo,Dividend,,COAST,USD,,6.40\n'
  if (demo === 2) files[2] = closing.replace('375.00', '381.40')
  journal = append(journal, files, 'revise')
  demo++
  draw()
  if (by('demo').hidden) by('version').focus()
}

function present(data) {
  cancel()
  journal = data
  demo = null
  draw()
  by('ledger').focus()
}
function failure(error) {
  by('issue').textContent = error.message + ' Previous review kept.'
  by('issue').scrollIntoView({ block: 'nearest' })
}
async function read(file, cap) {
  if (!file || file.size > cap)
    throw Error(
      cap === limit ? 'Choose a saved review under 4 MB.' : 'Choose CSV files under 512 KB each.',
    )
  return file.text()
}
upload.onsubmit = async (event) => {
  event.preventDefault()
  const id = ++turn
  const submit = upload.querySelector('[type=submit]')
  submit.disabled = true
  try {
    const prev = journal.at(-1)
    const files = await Promise.all(
      fields.map((f, i) =>
        i === 0 && mode !== 'new' ? prev.files[mode === 'next' ? 2 : 0] : read(f.files[0], maxBytes),
      ),
    )
    if (turn === id) present(append(mode === 'new' ? [] : journal, files, mode))
  } catch (e) {
    if (id === turn) {
      failure(e)
      submit.disabled = false
    }
  }
}
by('open').onclick = () => by('review-file').click()
by('review-file').onchange = async (e) => {
  const file = e.target.files[0]
  if (!file) return
  e.target.value = ''
  cancel()
  const id = turn
  try {
    const text = await read(file, limit)
    if (id === turn) present(load(text))
  } catch (error) {
    if (id === turn) failure(error)
  }
}
function download(name, text, type) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
by('export').onclick = () => download('monthly-report.txt', summary(journal), 'text/plain')
by('save').onclick = () => {
  if (
    confirm(
      'This private review includes the full original CSV files, including account IDs and any extra columns. Save it on this device?',
    )
  )
    download('private-monthly-review.json', save(journal), 'application/json')
}
document.querySelector('a[href="#format"]').onclick = () => {
  by('format').open = true
}
const stage = examples.indexOf(new URLSearchParams(location.search).get('example'))
draw()
for (let i = 0; i < stage; i++) by('demo').click()
