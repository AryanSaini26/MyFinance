const columns = 'ref,debit_date,cad,posted_date,status,effective_date,rule,child_a,child_b'
const sample =
  columns +
  '\nD1,2026-01-02,250,2026-01-03,posted,2026-01-01,A,250,0\nD2,2026-02-02,250,2026-02-04,posted,2026-02-01,half,250,0\nD3,2026-03-01,250,,pending,2026-03-01,B,,'
const fmt = (cents) => 'C$' + (cents / 100).toFixed(2)
const max = 128 * 1024
export function statement(text) {
  if (typeof text !== 'string' || text.length > max) throw Error('Use a plain CSV up to 128 KiB.')
  const lines = text
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\r?\n/)
  if (lines.shift() !== columns || !lines.length || lines.length > 500)
    throw Error('Use the sample header and 1 to 500 rows.')
  const result = new Map()
  for (const [i, line] of lines.entries()) {
    const fail = (what) => {
      throw Error('Row ' + (i + 2) + ' needs ' + what + '.')
    }
    const date = (v) => {
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
        !Number.isFinite(Date.parse(v)) ||
        new Date(v).toISOString().slice(0, 10) !== v
      )
        fail('a valid date')
    }
    const cents = (v) => {
      if (!/^\d{1,9}(\.\d{1,2})?$/.test(v)) fail('a nonnegative amount with up to two decimals')
      return Math.round(Number(v) * 100)
    }
    const fields = line.split(',')
    if (fields.length !== 9) fail('nine columns')
    const [ref, debit, amount, posted, status, effective, rule, ar, br] = fields
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,19}$/.test(ref) || result.has(ref))
      fail('a unique short reference starting with a letter')
    date(debit)
    if (posted) date(posted)
    if (effective) date(effective)
    const cost = cents(amount),
      a = ar === '' ? null : cents(ar),
      b = br === '' ? null : cents(br)
    if (!cost) fail('a positive debit')
    if (!['', 'posted', 'pending', 'transfer'].includes(status)) fail('a supported posting status')
    if (!['', 'A', 'B', 'half', 'other'].includes(rule)) fail('A, B, half or other as the rule')
    let question = ''
    if (status === 'transfer') question = 'Separate the transfer from contributions.'
    else if (!posted || status !== 'posted') question = 'Confirm the posting date.'
    else if (posted < debit) question = 'Confirm the posting belongs to this debit.'
    else if (!effective || effective > debit || !rule || rule === 'other')
      question = 'Which instruction covered this debit?'
    else if (a === null || b === null) question = 'Confirm both amounts.'
    else if (a + b !== cost) question = 'The receipt and debit totals differ.'
    else if (rule === 'half' && cost % 2) question = 'Confirm how the extra cent was allocated.'
    else if (a !== (rule === 'half' ? cost / 2 : rule === 'A' ? cost : 0))
      question = 'Check which split was applied.'
    result.set(ref, {
      ref,
      debit,
      posted,
      effective,
      status,
      line: JSON.stringify([ref, debit, cost, posted, status, effective, rule, a, b]),
      question,
      amount: fmt(cost),
      allocation: a === null || b === null ? 'Awaiting receipt' : 'A ' + fmt(a) + ' · B ' + fmt(b),
    })
  }
  return result
}
export function compare(old, current) {
  const changes = []
  for (const [id, r] of current) if (old.get(id)?.line !== r.line) changes.push(r)
  return {
    changes,
    removed: [...old.keys()].filter((k) => !current.has(k)),
    open: [...current.values()].filter((r) => r.question).length,
  }
}
export function setupStatements() {
  const el = (id) => document.getElementById(id)
  let last = new Map(),
    stamp = 0
  function show(next, source) {
    const { changes, removed, open } = compare(last, next)
    const box = el('comparison')
    box.replaceChildren()
    const add = (tag, s) => {
      const child = document.createElement(tag)
      child.textContent = s
      box.append(child)
    }
    add('h3', source + ' · ' + open + ' open of ' + next.size + ' debits')
    if (last.size)
      add('p', changes.length + ' new or changed · ' + removed.length + ' missing from this file')
    for (const k of removed) add('p', k + ' is missing. Check statement coverage.')
    for (const r of changes) {
      add('h4', r.ref + ' · ' + r.amount + ' on ' + r.debit)
      add(
        'p',
        (r.posted ? (r.status === 'posted' ? 'Posted ' : 'Reported date ') + r.posted : 'Posting unconfirmed') +
          ' · ' +
          (r.effective ? 'Effective ' + r.effective : 'No instruction date'),
      )
      add('p', r.allocation + ' · ' + (r.question || 'Matches instruction'))
    }
    if (open && last.size)
      add(
        'p',
        'All open references · ' +
          [...next.values()]
            .filter((r) => r.question)
            .map((r) => r.ref)
            .join(', '),
      )
    last = next
    el('bad').textContent = ''
    el('clear').hidden = false
  }
  const clear = () => {
    stamp++
    last = new Map()
    el('comparison').replaceChildren()
    el('bad').textContent = ''
    el('clear').hidden = true
    el('example').textContent = 'Try a correction'
  }
  let example = false
  el('clear').onclick = () => {
    clear()
    example = false
    el('example').focus()
  }
  el('example').onclick = () => {
    if (!example) {
      clear()
      show(statement(sample), 'Example')
      el('example').textContent = 'Apply corrected split'
      example = true
    } else {
      show(statement(sample.replace('half,250,0', 'half,125,125')), 'Corrected example')
      el('example').textContent = 'Replay example'
      example = false
    }
  }
  el('download').onclick = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([sample], { type: 'text/csv' }))
    a.download = 'example-debits.csv'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 20000)
  }
  let local = false
  el('statement').onchange = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    const job = ++stamp
    e.target.value = ''
    try {
      if (file.size > max) throw Error('Use a file up to 128 KiB.')
      const text = await file.text()
      if (job !== stamp) return
      const next = statement(text)
      if (!local) {
        last = new Map()
        example = false
        el('example').textContent = 'Try a correction'
      }
      local = true
      show(next, 'Your file')
    } catch (err) {
      if (stamp === job) el('bad').textContent = 'File not loaded. ' + err.message
    }
  }
  el('example').addEventListener('click', () => {
    local = false
    stamp++
  })
  el('clear').addEventListener('click', () => {
    local = false
  })
}
