// A closed month for one account. Snapshot omission and zero are different evidence.
import { parse, maxBytes } from '../imports/check.mjs'
import { dateValue, insist } from '../replay/allocation.mjs'

const snapshot = ['as_of', 'account_id', 'symbol', 'currency', 'quantity', 'cash_balance']
const activity = [
  'transaction_date',
  'account_id',
  'activity_type',
  'activity_sub_type',
  'symbol',
  'currency',
  'quantity',
  'net_cash_amount',
]
const names = ['Opening', 'Activity', 'Closing']
export const format = 'myfinance/brokerage-month/v1'
export const limit = 4_000_000
export { maxBytes }

function decimal(s, scale) {
  const [whole, fraction = ''] = s.replace(/^[+-]/, '').split('.')
  insist(
    /^[+-]?\d{1,12}(?:\.\d+)?$/.test(s) && !/[1-9]/.test(fraction.slice(scale)),
    'Use up to 12 whole digits and ' + scale + ' decimal places, without commas or currency signs.',
  )
  const digits = whole + fraction.slice(0, scale).padEnd(scale, '0')
  return BigInt(digits) * (s.startsWith('-') ? -1n : 1n)
}

export function display(value, currency = '') {
  if (value == null) return 'Unknown'
  const places = currency ? 2 : 8
  const digits = (value < 0n ? -value : value).toString().padStart(places + 1, '0')
  const cents = digits.slice(-places)
  const part = currency ? cents : cents.replace(/0+$/, '')
  const mark = currency ? (currency === 'CAD' ? 'C$' : 'US$') : ''
  return (
    (value < 0n ? '−' : '') +
    mark +
    BigInt(digits.slice(0, -places)).toLocaleString('en-CA') +
    (part ? '.' + part : '')
  )
}

function read(text, index) {
  let line
  try {
    const [head, ...rows] = parse(text)
    insist(
      head.fields.length <= 128 && head.fields.every((name) => name.length <= 128),
      'Use at most 128 columns with short labels.',
    )
    const cols = head.fields.map((x) => x.trim().toLowerCase())
    const moving = index === 1
    if (moving && !cols.includes('transaction_date') && cols.includes('effective_date'))
      cols[cols.indexOf('effective_date')] = 'transaction_date'
    const required = moving ? activity : snapshot
    insist(new Set(cols).size === cols.length && cols.every(Boolean), 'Use distinct, non-empty column names.')
    for (const column of required)
      insist(cols.includes(column), 'Add the ' + column + ' column from the template.')
    const keys = new Set()
    return rows.map((r) => {
      line = r.line
      insist(r.fields.length === cols.length, 'Column count differs from the header.')
      const get = (key) => r.fields[cols.indexOf(key)]?.trim() || ''
      const account = get('account_id'),
        date = dateValue(get(required[0]))
      insist(/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(account), 'Use one short account alias, such as Plan_A.')
      const symbol = get('symbol').toUpperCase(),
        currency = get('currency').toUpperCase()
      insist(!symbol || /^[A-Z0-9][A-Z0-9._:-]{0,31}$/.test(symbol), 'Check the security symbol.')
      insist(['CAD', 'USD'].includes(currency), 'Use CAD or USD.')
      const key = symbol + '/' + currency
      if (!moving) {
        insist(!keys.has(key), 'Duplicate position or cash balance. Use one closing amount per item.')
        keys.add(key)
        insist(!get(symbol ? 'cash_balance' : 'quantity'), 'Use a separate row for cash, with no symbol.')
        const amount = symbol ? decimal(get('quantity'), 8) : decimal(get('cash_balance'), 2)
        insist(!symbol || amount >= 0n, 'Only long positions are supported.')
        return { account, date, line, key, symbol, currency, amount }
      }
      const type = get('activity_type').toLowerCase(),
        side = get('activity_sub_type').toLowerCase()
      insist(
        !get('status') || /^(posted|completed|settled)$/i.test(get('status')),
        'Use only posted transactions.',
      )
      const kind = type === 'trade' ? side : type
      if (type === 'noactivity') {
        insist(
          rows.length === 1 &&
            !symbol &&
            !side &&
            !get('quantity') &&
            decimal(get('net_cash_amount'), 2) === 0n,
          'A quiet month requires one NoActivity row with zero cash and no position.',
        )
        return { account, date, line, kind: 'noactivity', cash: 0n, quantity: 0n }
      }
      const buy = kind === 'buy',
        sell = kind === 'sell'
      const inbound = kind === 'transferin',
        outbound = kind === 'transferout'
      const trade = buy || sell
      const units = trade || (symbol && (inbound || outbound))
      const cashOnly = ['deposit', 'withdrawal', 'dividend', 'interest', 'fee', 'tax', 'fxexchange'].includes(
        kind,
      )
      insist(
        (trade || inbound || outbound || cashOnly) && (type !== 'trade' || trade),
        'Unsupported activity. Check the supported types and use the activity template.',
      )
      const cash = decimal(get('net_cash_amount'), 2)
      const quantity = decimal(get('quantity') || '0', 8)
      if (units) {
        insist(
          symbol && quantity > 0n,
          'Use a symbol and a positive quantity for buys, sales or share transfers.',
        )
        insist(
          trade ? (buy ? cash < 0n : cash > 0n) : cash === 0n,
          'Check the cash sign. Share transfers use zero cash.',
        )
      } else {
        insist(quantity === 0n && cash !== 0n, 'Cash movements need a nonzero amount and no quantity.')
        if (['deposit', 'dividend', 'transferin'].includes(kind))
          insist(cash > 0n, 'Enter a positive credit.')
        if (['withdrawal', 'fee', 'tax', 'transferout'].includes(kind))
          insist(cash < 0n, 'Enter a negative debit.')
      }
      return {
        account,
        date,
        line,
        key,
        symbol,
        currency,
        kind,
        cash,
        quantity: sell || outbound ? -quantity : quantity,
      }
    })
  } catch (e) {
    throw Error(names[index] + (line ? ' row ' + line : '') + ' · ' + e.message)
  }
}

function nextEnd(date) {
  const d = new Date(date)
  d.setUTCMonth(d.getUTCMonth() + 2, 0)
  return d.toISOString().slice(0, 10)
}

export function reconcile(files) {
  insist(Array.isArray(files) && files.length === 3, 'Select opening, activity and closing CSVs.')
  const [opening, changes, closing] = files.map(read)
  const { account, date: from } = opening[0],
    to = closing[0].date
  insist(
    new Date(Date.parse(from) + 86400000).getUTCDate() === 1 && nextEnd(from) === to,
    'Use consecutive month-end snapshots, opening first.',
  )
  const items = new Map()
  function item(symbol, currency) {
    const key = symbol + '/' + currency
    if (!items.has(key)) items.set(key, { key, symbol, currency, changes: [], net: 0n })
    return items.get(key)
  }
  for (const [idx, rows] of [opening, changes, closing].entries()) {
    for (const row of rows) {
      const label = names[idx] + ' row ' + row.line + ' · '
      insist(row.account === account, label + 'Use the same account alias in all three files.')
      insist(
        idx === 1 ? row.date > from && row.date <= to : row.date === (idx === 0 ? from : to),
        label + 'Check the date against the statement period.',
      )
      if (idx !== 1) item(row.symbol, row.currency)[idx === 0 ? 'opening' : 'closing'] = row
    }
  }
  const signatures = new Map()
  for (const row of changes) {
    if (row.kind === 'noactivity') {
      insist(row.date === to, 'Date the NoActivity row at month end.')
      continue
    }
    const sig = [row.date, row.key, row.kind, row.cash, row.quantity].join('|')
    const repeated = signatures.has(sig)
    signatures.set(sig, row.line)
    function add(symbol, amount) {
      const it = item(symbol, row.currency)
      it.net += amount
      it.changes.push({ day: row.date, kind: row.kind, line: row.line, amount, signature: sig })
      if (repeated) it.duplicate = true
    }
    if (row.quantity) add(row.symbol, row.quantity)
    if (row.cash) add('', row.cash)
  }
  const results = [...items.values()]
  for (const r of results) {
    r.changes.sort((a, b) => a.day.localeCompare(b.day) || a.line - b.line)
    if (r.opening) r.expected = r.opening.amount + r.net
    if (r.opening && r.closing) r.delta = r.closing.amount - r.expected
    r.state =
      r.delta == null
        ? 'Missing evidence'
        : r.duplicate
          ? 'Possible repeat'
          : r.delta !== 0n
            ? 'Difference'
            : 'Agrees'
    r.signature = [r.opening?.amount, r.closing?.amount, ...r.changes.map((x) => x.signature).sort()].join(
      ';',
    )
  }
  insist(results.length <= 500, 'Use at most 500 positions and cash balances.')
  results.sort((a, b) => Number(a.state === 'Agrees') - Number(b.state === 'Agrees'))
  return { from, to, account, results }
}

// A review holds the source files. Every number and every change is derived again on open.
// A revision replaces a whole month, never appends movements from an overlapping export.
export function append(history, files, mode = 'new') {
  const current = reconcile(files)
  const previous = history.at(-1)
  if (previous) {
    insist(current.account === previous.account, 'Choose the same account as the saved review.')
    if (mode === 'next') {
      insist(
        current.from === previous.to && files[0] === previous.files[2],
        'Carry forward the last closing file as the opening.',
      )
    } else {
      insist(
        mode === 'revise' &&
          files[0] === previous.files[0] &&
          current.from === previous.from &&
          current.to === previous.to,
        'Corrections must cover the current month.',
      )
      const prior = new Map(previous.results.map((r) => [r.key, r]))
      for (const r of current.results) {
        const old = prior.get(r.key)
        if (old && old.signature === r.signature) r.change = 'Unchanged'
        else if (r.state === 'Agrees') r.change = old && old.state !== 'Agrees' ? 'Resolved' : 'Updated'
        else r.change = old?.state === 'Agrees' ? 'Reopened' : 'Changed'
        prior.delete(r.key)
      }
      insist(
        !prior.size,
        'An item disappeared entirely. Keep its snapshot row, using zero only if confirmed.',
      )
    }
  } else insist(mode === 'new', 'Start with all three statements.')
  const next = [...history, { ...current, files, mode }]
  insist(
    next.length <= 24 && new TextEncoder().encode(save(next)).length <= limit,
    'This review is full. Save it and start a new review.',
  )
  return next
}

export function save(history) {
  return JSON.stringify({ format, entries: history.map(({ mode, files }) => ({ mode, files })) })
}

export function load(text) {
  insist(
    typeof text === 'string' && text.length <= limit && new TextEncoder().encode(text).length <= limit,
    'Use a review under 4 MB.',
  )
  let raw
  try {
    raw = JSON.parse(text)
  } catch {
    throw Error('This is not a valid MyFinance review file.')
  }
  insist(
    raw?.format === format &&
      Array.isArray(raw.entries) &&
      raw.entries.length > 0 &&
      raw.entries.length <= 24,
    'Choose a saved MyFinance monthly review.',
  )
  return raw.entries.reduce((history, row) => append(history, row?.files, row?.mode ?? null), [])
}

export function outstanding(history) {
  const months = new Map(history.map((month) => [month.to, month]))
  months.delete(history.at(-1)?.to)
  return [...months.values()].flatMap((month) =>
    month.results.filter((r) => r.state !== 'Agrees').map((row) => ({ to: month.to, row })),
  )
}

export function summary(history) {
  const ids = new Map()
  const lines = [
    'Monthly brokerage review',
    'Account and security names removed. Dates, amounts and row numbers remain.',
    'Figures compare supplied evidence only. A difference does not establish a loss.',
  ]
  for (const { from, to, mode, results } of history) {
    lines.push('', from + ' to ' + to + (mode === 'revise' ? ' (revision)' : ''))
    for (const r of results) {
      if (!ids.has(r.key)) ids.set(r.key, ids.size + 1)
      const label = r.symbol ? 'Position ' + ids.get(r.key) + ' (' + r.currency + ')' : 'Cash ' + r.currency
      const fmt = (v) => display(v, r.symbol ? '' : r.currency)
      lines.push(
        label + ' · ' + r.state + (r.change ? ' · ' + r.change : ''),
        'Opening ' +
          fmt(r.opening?.amount) +
          ' | Net ' +
          fmt(r.net) +
          ' | Expected ' +
          fmt(r.expected) +
          ' | Reported ' +
          fmt(r.closing?.amount),
        'Source rows · Opening ' +
          (r.opening?.line ?? 'missing') +
          ' · Activity ' +
          (r.changes.map((c) => c.line).join(', ') || 'none') +
          ' · Closing ' +
          (r.closing?.line ?? 'missing'),
      )
    }
  }
  return lines.join('\n')
}
