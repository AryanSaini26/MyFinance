// Pure meeting rules for clients and the room host. No time or random inputs.
export const example = () => ({
  title: 'Investment committee',
  reserve: 1_000_000,
  reserveBps: 800,
  policy: 'priority',
  pitches: [
    { name: 'Northline Rail', amount: 700_000, bps: 1000 },
    { name: 'Harbour Energy', amount: 600_000, bps: 600 },
  ],
})

export const policies = {
  priority: 'Agenda order',
  proportional: 'Proportional',
  full: 'Full funding only',
}

function requireThat(ok, reason) {
  if (!ok) throw new Error(reason)
}

function label(s, n) {
  requireThat(
    typeof s === 'string' &&
      s.trim() &&
      s.length <= n &&
      !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(s),
    'Check the meeting title and pitch names.',
  )
  return s.trim()
}

function cents(n) {
  requireThat(
    Number.isSafeInteger(n) && n >= 1 && n <= 10_000_000_000,
    'Enter a CAD amount between $0.01 and $100,000,000.',
  )
  return n
}

function bps(n) {
  requireThat(
    Number.isSafeInteger(n) && n >= -10_000 && n <= 100_000,
    'Set each change between −100% and +1,000%.',
  )
  return n
}

// Explicit allowlists prevent ballots, private keys or imported results hitching a ride.
export function readAgenda(input) {
  requireThat(
    input && Array.isArray(input.pitches) && input.pitches.length >= 2 && input.pitches.length <= 6,
    'Use two to six pitches.',
  )
  requireThat(
    typeof input.policy === 'string' && Object.hasOwn(policies, input.policy),
    'Choose an allocation rule.',
  )
  const pitches = Array.from(input.pitches, (p) => ({ name: label(p?.name, 40), amount: cents(p.amount) }))
  requireThat(
    new Set(pitches.map((p) => p.name.toLowerCase())).size === pitches.length,
    'Give each pitch a different name.',
  )
  return { title: label(input.title, 64), reserve: cents(input.reserve), policy: input.policy, pitches }
}

export function validateCase(input) {
  const draft = readAgenda(input)
  draft.reserveBps = bps(input.reserveBps)
  draft.pitches.forEach((p, i) => {
    p.bps = bps(input.pitches[i].bps)
  })
  return draft
}

export function publicCase(input) {
  return readAgenda(validateCase(input))
}

export function checkTally(agenda, yes, count, allowEmpty = false) {
  requireThat(
    Number.isSafeInteger(count) &&
      count >= (allowEmpty ? 0 : 1) &&
      count <= 100 &&
      Array.isArray(yes) &&
      yes.length === agenda.pitches.length &&
      Array.from(yes).every((n) => Number.isSafeInteger(n) && n >= 0 && n <= count),
    'The ballot count does not match this agenda.',
  )
}

export function allocation(input, yes, count, order) {
  const draft = readAgenda(input)
  checkTally(draft, yes, count)
  const approved = yes.map((n) => n * 2 > count)
  const wants = draft.pitches.map((p, i) => (approved[i] ? p.amount : 0))
  const ids = order ?? wants.map((_, i) => i)
  requireThat(
    Array.isArray(ids) &&
      ids.length === wants.length &&
      new Set(ids).size === wants.length &&
      Array.from(ids).every((i) => Number.isInteger(i) && i >= 0 && i < wants.length),
    'Use every position in the agenda exactly once.',
  )
  const required = wants.reduce((a, b) => a + b, 0)
  const shortfall = Math.max(0, required - draft.reserve)
  const blocked = draft.policy === 'full' && shortfall > 0
  const amounts = wants.map(() => 0)
  let retained = draft.reserve
  if (!blocked && shortfall && draft.policy === 'proportional') {
    // Exact largest-remainder apportionment. Original listing breaks ties at one cent.
    const ranks = wants
      .map((qty, i) => {
        const product = BigInt(qty) * BigInt(draft.reserve)
        amounts[i] = Number(product / BigInt(required))
        retained -= amounts[i]
        return { i, remainder: Number(product % BigInt(required)) }
      })
      .sort((a, b) => b.remainder - a.remainder || a.i - b.i)
    for (const { i } of ranks) {
      if (!retained) break
      amounts[i]++
      retained--
    }
  } else if (!blocked) {
    for (const i of ids) {
      amounts[i] = Math.min(wants[i], retained)
      retained -= amounts[i]
    }
  }
  return { approved, blocked, required, shortfall, amounts, retained }
}

export function settlement(input, yes, count, order) {
  const draft = validateCase(input)
  const a = allocation(draft, yes, count, order)
  // All hold values are nonnegative. Round once on the whole book, half up.
  const gross = (value, rate) => BigInt(value) * BigInt(10_000 + rate)
  const rounded = (value) => Number((value + 5000n) / 10_000n)
  const baseline = rounded(gross(draft.reserve, draft.reserveBps))
  const ending = a.blocked
    ? null
    : rounded(
        a.amounts.reduce(
          (value, qty, i) => value + gross(qty, draft.pitches[i].bps),
          gross(a.retained, draft.reserveBps),
        ),
      )
  return { ...a, baseline, ending, delta: a.blocked ? null : ending - baseline }
}

// At most six pitches. Enumerating instead of sampling preserves ties and caps.
export function outcomes(input, yes, count) {
  const draft = validateCase(input)
  const priorities = []
  function visit(order, remaining) {
    if (!remaining.length) {
      priorities.push({ ...settlement({ ...draft, policy: 'priority' }, yes, count, order), order })
    } else
      for (const i of remaining)
        visit(
          [...order, i],
          remaining.filter((j) => j !== i),
        )
  }
  visit(
    [],
    draft.pitches.map((_, i) => i),
  )
  return {
    priorities,
    proportional: settlement({ ...draft, policy: 'proportional' }, yes, count),
    full: settlement({ ...draft, policy: 'full' }, yes, count),
  }
}

// An exported decision is a replayable snapshot, not proof of identity or vote integrity.
// Never serialize host keys, room links, voter keys or precomputed totals.
export function readFile(raw) {
  requireThat(typeof raw === 'string' && raw.length <= 16_384, 'Choose a meeting file smaller than 16 KB.')
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    throw new Error('Choose a MyFinance meeting JSON file.')
  }
  requireThat(data?.format === 'myfinance.committee.v1', 'Choose a MyFinance meeting JSON file.')
  const draft = validateCase(data.draft)
  const replay = { format: data.format, draft }
  if (data.closed !== undefined) {
    const { yes, count, at } = data.closed || {}
    checkTally(draft, yes, count)
    requireThat(
      Number.isSafeInteger(at) && at > 0 && at < 253402300800000,
      'The close time in this decision file is invalid.',
    )
    replay.closed = { yes, count, at }
  }
  return replay
}
