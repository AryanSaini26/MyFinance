// Local-only checks. Keep free text, account identifiers and filenames out of reports.
export const maxBytes = 512_000
export function sample(shuffled = false) {
  const header = 'effective_date,effective_time,account_id,activity_type,description,currency,net_cash_amount'
  const left = 'Converted 137.50 CAD to 100.00 USD',
    right = 'Converted 68.75 CAD to 50.00 USD'
  const entries = [left + ',CAD,-137.50', left + ',USD,100.00', right + ',CAD,-68.75', right + ',USD,50.00']
  if (shuffled) [entries[1], entries[3]] = [entries[3], entries[1]]
  return [header, ...entries.map((v) => '2026-03-09,10:00:05,Demo,FxExchange,' + v)].join('\n')
}

export function parse(raw) {
  if (typeof raw !== 'string' || raw.length > maxBytes || new TextEncoder().encode(raw).length > maxBytes)
    throw Error('Choose a CSV file up to 512 KB.')
  if (/[\0\ufffd]/u.test(raw)) throw Error('Export as UTF-8 text without binary data.')
  const text = raw.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n') + '\n'
  let record = [],
    field = '',
    quoted = false,
    atEnd = false,
    line = 1,
    start = 1
  const records = []
  const broken = () => Error(`Check the quotes in the record starting on line ${start}.`)
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '\n') line++
    if (quoted) {
      if (c !== '"') field += c
      else if (text[i + 1] === '"') {
        field += '"'
        i++
      } else {
        quoted = false
        atEnd = true
      }
    } else if (c === ',' || c === '\n') {
      record.push(field)
      if (record.length > 100) throw Error('Use at most 100 columns.')
      if (c === '\n') {
        if (record.length > 1 || record[0].trim()) records.push({ line: start, fields: record })
        if (records.length > 5001) throw Error('Choose a CSV with up to 5,000 activities.')
        record = []
        start = line
      }
      field = ''
      atEnd = false
    } else if (atEnd) throw broken()
    else if (c === '"') {
      if (field) throw broken()
      quoted = true
    } else field += c
    if (field.length > 8192) throw Error(`A field starting on line ${start} exceeds 8,192 characters.`)
  }
  if (quoted) throw broken()
  if (records.length < 2) throw Error('Include column headings and at least one activity.')
  return records
}

const normalize = (s) => s.trim().toLowerCase().replace(/[ _-]/g, '')
function cents(str) {
  if (!/^[+-]?\d{1,10}(?:\.\d{1,2}0*)?$/.test(str)) return null
  return Math.round(Number(str) * 100)
}
function keyOf(...args) {
  return JSON.stringify(args)
}
function add(map, key, value) {
  if (!map.has(key)) map.set(key, [])
  map.get(key).push(value)
}
function load(text, file, schemas) {
  const [header, ...records] = parse(text)
  if (
    header.fields.some((name) => name.length > 128) ||
    new TextEncoder().encode(header.fields.join(',')).length > 4096
  )
    throw Error('Use headings of up to 128 characters each and 4 KB in total.')
  const names = header.fields.map(normalize)
  if (names.includes('') || new Set(names).size !== names.length)
    throw Error('Give each column a distinct heading.')
  function find(...aliases) {
    return aliases.map((v) => names.indexOf(v)).find((i) => i >= 0)
  }
  const date = find('effectivedate', 'activitydate', 'date', 'tradedate')
  const type = find('activitytype', 'type')
  const amount = find('netcashamount', 'netamount', 'amount', 'total')
  const currency = find('currency', 'currencycode')
  const time = find('effectivetime', 'activitytime', 'time')
  const account = find('accountid', 'account', 'accountname')
  const description = find('description', 'comment', 'notes')
  if ([date, type, currency, amount].includes(undefined))
    throw Error('Use a comma-separated activities file with date, type, currency and amount columns.')
  const sorted = names.map((_, i) => i).sort((a, b) => (names[a] < names[b] ? -1 : 1))
  // Store the schema once per file so a wide header cannot multiply the memory cost per row.
  const schema = keyOf(sorted.map((i) => names[i]))
  if (!schemas.has(schema)) schemas.set(schema, schemas.size)
  const schemaId = schemas.get(schema)
  return records.map(({ line, fields }) => {
    const ref = file + line
    if (names.length !== fields.length) throw Error(`${ref} has a different column count from the header.`)
    const cell = (i) => fields[i]?.trim() || ''
    const kind = normalize(cell(type)),
      unit = cell(currency).toUpperCase()
    const stamp = cell(date).match(
      /^(\d{4}-\d\d-\d\d)(?:[T ]((?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)(?:\.\d+)?(?:Z|[+-]\d\d:?\d\d)?)?$/,
    )
    if (
      !stamp ||
      !Number.isFinite(Date.parse(stamp[1])) ||
      new Date(stamp[1]).toISOString().slice(0, 10) !== stamp[1] ||
      !kind
    )
      throw Error(`Check the activity type and ISO date on ${ref}.`)
    const isFx = ['fxexchange', 'forex', 'fx', 'currencyconversion'].includes(kind)
    const value = cents(cell(amount)),
      clock = cell(time) || stamp[2] || ''
    const usable =
      isFx &&
      cell(account) &&
      /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(clock) &&
      ['USD', 'CAD'].includes(unit) &&
      value !== null &&
      value !== 0
    return {
      ref,
      file,
      date: stamp[1],
      clock,
      value,
      unit,
      description: cell(description),
      // Equality considers every parsed field. Never merge entries from an overlapping statement.
      signature: keyOf(
        schemaId,
        sorted.map((i) => fields[i]),
      ),
      possible:
        value !== null && /^[A-Z]{3}$/.test(unit)
          ? keyOf(stamp[1], unit, Math.abs(value), cell(find('symbol', 'ticker')).toUpperCase())
          : null,
      isFx,
      fxKey: usable ? keyOf(file, cell(account), cell(date), clock) : null,
    }
  })
}

function evidence(row) {
  const match = row.description.match(
    /^Converted\s+(\d+(?:\.\d+)?)\s+(USD|CAD)\s+to\s+(\d+(?:\.\d+)?)\s+(USD|CAD)\.?$/i,
  )
  if (!match) return null
  const from = cents(match[1]),
    to = cents(match[3]),
    out = match[2].toUpperCase(),
    incoming = match[4].toUpperCase()
  if (
    !from ||
    !to ||
    out === incoming ||
    (row.value < 0 ? out !== row.unit || from !== -row.value : incoming !== row.unit || to !== row.value)
  )
    return null
  return keyOf(from, out, to, incoming)
}

function conversion(rows, hide) {
  const leg = ({ ref, value, unit }) => ({ ref, value: Math.abs(value), unit })
  const outgoing = rows.filter((r) => r.value < 0)
  const incoming = rows.filter((r) => r.value > 0)
  const unique = new Map(),
    matches = []
  if (!hide)
    for (const row of rows) {
      const key = evidence(row)
      if (key) add(unique, key, row)
    }
  for (const group of unique.values()) {
    if (group.length === 2 && group[0].value * group[1].value < 0) {
      matches.push(group[0].value < 0 ? [group[0].ref, group[1].ref] : [group[1].ref, group[0].ref])
    }
  }
  const covered = new Set(matches.flat())
  const uncertain = rows.filter((r) => !covered.has(r.ref))
  const out = uncertain.filter((r) => r.value < 0),
    inc = uncertain.filter((r) => r.value > 0)
  const canSelect =
    out.length === 2 &&
    inc.length === 2 &&
    out[0].unit === out[1].unit &&
    inc.every((p) => p.unit !== out[0].unit)
  return {
    date: rows[0].date,
    clock: rows[0].clock,
    file: rows[0].file,
    outgoing: outgoing.map(leg),
    incoming: incoming.map(leg),
    matches,
    unresolved: uncertain.map((r) => r.ref),
    select: canSelect ? { out: out.map(leg), inc: inc.map(leg) } : null,
  }
}

export function review(inputs, hide = false) {
  if (!Array.isArray(inputs) || inputs.length < 1 || inputs.length > 2)
    throw Error('Choose one or two CSV files.')
  const schemas = new Map()
  const files = inputs.map((text, i) => load(text, i ? 'B' : 'A', schemas))
  const exact = new Map(),
    possible = new Map(),
    fx = new Map(),
    skipped = [],
    unknown = []
  for (const row of files.flat()) {
    add(exact, row.signature, row.ref)
    if (row.possible) add(possible, row.possible, row)
    else unknown.push(row.ref)
    if (row.fxKey) add(fx, row.fxKey, row)
    else if (row.isFx) skipped.push(row.ref)
  }
  const repeats = [...exact.values()].filter((group) => group.length > 1)
  const overlaps = [...possible.values()]
    .filter(
      (group) =>
        new Set(group.map((r) => r.file)).size === 2 && new Set(group.map((r) => r.signature)).size > 1,
    )
    .map((group) => group.map((r) => r.ref))
  return {
    sizes: files.map((rows) => rows.length),
    repeats,
    overlaps,
    skipped,
    unknown,
    groups: [...fx.values()].map((rows) => conversion(rows, hide)),
  }
}
