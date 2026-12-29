import {
  allocation,
  checkTally,
  example,
  outcomes,
  policies,
  readAgenda,
  readFile,
  settlement,
  validateCase,
} from './model.mjs'

const $ = (selector) => document.querySelector(selector)
const app = $('#app'),
  dialog = $('#dialog')
const esc = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (t) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[t],
  )
const cad = (v) =>
  (v < 0 ? '−' : '') +
  'C$' +
  (Math.abs(v) / 100).toLocaleString('en-CA', {
    minimumFractionDigits: v % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  })
const change = (n) => (n === null ? 'Revote' : (n > 0 ? '+' : '') + cad(n))
const rate = (n) => (n > 0 ? '+' : '') + (n / 100).toLocaleString('en-CA') + '%'
const hue = (n) => (n === null || n === 0 ? '' : n > 0 ? 'gain' : 'loss')
const time = (n) =>
  new Date(n).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const keyOK = (s) => /^[a-f0-9]{32}$/.test(s)
const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('')
const glyphs = {
  edit: 'M15 5l4 4M4 20l4-1L21 6l-4-4L4 15z',
  file: 'M3 6h7l2 2h9v12H3zM12 10v7m-3-3 3 3 3-3',
  export: 'M12 3v12m-5-5 5 5 5-5M4 15v6h16v-6',
  group:
    'M2 20v-2a5 5 0 015-5h3a5 5 0 015 5v2M16 13a6 6 0 016 6v1M12 7a3.5 3.5 0 11-7 0 3.5 3.5 0 017 0M16 4a3 3 0 010 6',
  close: 'M6 6l12 12M6 18 18 6',
  check: 'M4 12l5 5L20 6',
  plus: 'M5 12h14M12 5v14',
  swap: 'M5 8h15l-4-4M19 16H4l4 4',
  up: 'M12 20V4m-6 6 6-6 6 6',
}
const icon = (name) =>
  `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" aria-hidden="true"><path d="${glyphs[name]}"/></svg>`
const action = (id, name, type = '', ico = '', extra = '') =>
  `<button type="button" class="${type}" data-act="${id}" ${extra}>${ico ? icon(ico) : ''}${name}</button>`
const marker = (i) => `<i aria-hidden="true" class="swatch p${i}"></i>`
const policyText = {
  priority: 'Fund each approved pitch in the order shown until the reserve runs out.',
  proportional: 'Split the available reserve in proportion to approved requests.',
  full: 'If approved requests exceed the reserve, pause and vote again.',
}
let draft = example(),
  ballot = draft.pitches.map(() => true),
  closed = null,
  room = null,
  busy = false,
  editing = null
let generation = 0,
  past = []

function say(text = '', error = false) {
  const el = $('#notice')
  el.textContent = text
  el.hidden = !text
  el.className = error ? 'issue' : ''
  if (text) el.scrollIntoView({ block: 'nearest' })
}
function setDraft(input, snapshot = null, clear = true) {
  seq++
  draft = validateCase(input)
  ballot = draft.pitches.map(() => true)
  closed = snapshot
  room = null
  generation++
  if (clear) past = []
  historyURL('')
  render(true)
}
function historyURL(hash) {
  window.history.replaceState(null, '', location.pathname + hash)
}
function keepCopy(source = { draft, closed }) {
  const snapshot = { format: 'myfinance.committee.v1', draft: source.draft }
  if (source.closed) snapshot.closed = source.closed
  const content = JSON.stringify(readFile(JSON.stringify(snapshot)), null, 2)
  const a = document.createElement('a')
  a.download = source.closed ? 'committee-decision.json' : 'committee-case.json'
  a.href = URL.createObjectURL(new Blob([content], { type: 'application/json' }))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
function heading() {
  const file = action('file', 'Open file', 'quiet', 'file')
  const toolbar = closed
    ? action('save', 'Save decision', '', 'export') + action('revote', 'New vote', 'primary')
    : room
      ? action('share', 'Invite voters', '', 'group')
      : action('edit', 'Edit case', '', 'edit') + action('host', 'Host room', '', 'group')
  const lead = closed
    ? `Closed ${time(closed.at)} · ${closed.count} ballot${closed.count === 1 ? '' : 's'} · Paper results`
    : room
      ? 'Each pitch needs a majority. Results appear after the host closes the meeting.'
      : 'Vote on fictional pitches, split the reserve and see what your decision earned.'
  return `<section class="head"><div><h1 tabindex="-1">${esc(draft.title)}</h1><p>${lead}</p></div>
    <div class="actions">${!room ? file : ''}${toolbar}</div></section>`
}

function voteRows() {
  const locked = !!room?.voted
  return draft.pitches
    .map(
      (p, i) => `<div class="vote">
    <div class="pitch">${marker(i)}<div><b>${esc(p.name)}</b><small>${cad(p.amount)} requested</small></div></div>
    ${
      locked
        ? `<strong>${room.yes[i]} of ${room.count} in favour</strong>`
        : `<div class="binary" role="group" aria-label="Vote on ${esc(p.name)}">${[true, false]
            .map((yes) =>
              action(
                (yes ? 'back' : 'pass') + i,
                yes ? 'Yes' : 'No',
                '',
                ballot[i] === yes ? 'check' : '',
                `aria-pressed="${ballot[i] === yes}"`,
              ),
            )
            .join('')}</div>`
    }
    </div>`,
    )
    .join('')
}

function chart(a) {
  const d = draft
  const values = [...a.amounts, a.retained]
  let left = 0
  const rects = values
    .map((v, i) => {
      const w = (v / d.reserve) * 1000,
        x = left
      left += w
      return v
        ? `<rect class="p${i === values.length - 1 ? 'reserve' : i}" x="${x}" y="0" width="${w}" height="36"/>`
        : ''
    })
    .join('')
  return `<div class="plot">
    <svg viewBox="0 0 1000 36" preserveAspectRatio="none" aria-hidden="true">${rects}</svg>
    <dl>${d.pitches.map((p, i) => `<div><dt>${marker(i)}${esc(p.name)}</dt><dd>${cad(a.amounts[i])}</dd></div>`).join('')}
    ${a.retained ? `<div><dt>${marker('reserve')}Held in reserve</dt><dd>${cad(a.retained)}</dd></div>` : ''}</dl>
  </div>`
}

function preview() {
  const yes = room?.voted ? room.yes : ballot.map(Number)
  const a = allocation(draft, yes, room?.voted ? room.count : 1)
  const hint = a.blocked
    ? `<p class="warning">Over budget by <b>${cad(a.shortfall)}</b>. No pitches can be funded together under this rule.${room ? '' : ' Change the vote or rule.'}</p>`
    : a.shortfall
      ? `<p class="hint">Requests exceed the reserve by <b>${cad(a.shortfall)}</b>. ${draft.policy === 'priority' ? 'Later pitches get the balance.' : 'Each pitch gives up the same proportion.'}</p>`
      : `<p class="hint">${!a.required ? 'The full amount stays in reserve.' : a.retained ? 'Unallocated cash earns the reserve return.' : 'Approved requests exactly match the reserve.'}</p>`
  return `<aside class="summary"><h2>${room?.voted ? 'Current allocation' : 'Your allocation'}</h2>
    <div class="value">${cad(draft.reserve)} <span>reserve</span></div>
    ${chart(a)}${hint}
    ${
      !room
        ? action('lock', 'Lock vote and reveal', 'primary wide')
        : (room.voted
            ? `<p class="confirmed">${icon('check')} Ballot recorded</p>`
            : action('send', 'Submit ballot', 'primary wide')) +
          (room.hostKey
            ? action(
                'close',
                'Close meeting and reveal',
                room.voted ? 'primary wide' : 'wide',
                '',
                room.count ? '' : 'disabled',
              )
            : '')
    }
    <small class="footnote">${!room ? 'Returns stay hidden until you lock your vote.' : room.hostKey ? 'Keep this tab open to close the meeting.' : 'Only the host can close this meeting.'}</small></aside>`
}

function agenda() {
  const rule = room
    ? `<strong>${policies[draft.policy]}</strong>`
    : `<div class="rules" role="group" aria-label="Allocation rule">${Object.entries(policies)
        .map(([key, label]) => action(key, label, '', '', `aria-pressed="${key === draft.policy}"`))
        .join('')}</div>`
  return `<section class="spread" id="agenda">
    <div class="choices"><div class="row"><h2>${room?.voted ? 'Ballot totals' : 'Your ballot'}</h2>
       <small>${room ? `${room.count} / 100 votes` : 'Solo practice'}</small></div>
       <div class="votes">${voteRows()}</div>
       <div class="row"><h2>Allocation rule</h2>${!room && draft.policy === 'priority' ? action('reverse', 'Reverse order', 'quiet', 'swap') : ''}</div>
       ${rule}<p>${policyText[draft.policy]}</p>
    </div>${preview()}</section>`
}

function results() {
  const { yes, count } = closed
  const actual = settlement(draft, yes, count)
  const { priorities, proportional, full } = outcomes(draft, yes, count)
  const reversed = priorities.at(-1)
  const low = Math.min(...priorities.map((p) => p.delta)),
    high = Math.max(...priorities.map((p) => p.delta))
  const max = Math.max(1, Math.abs(low), Math.abs(high), Math.abs(proportional.delta))
  const alternatives = [
    ['Agenda order', priorities[0]],
    ['Reverse order', reversed],
    ['Proportional', proportional],
    ['Full funding only', full],
  ]
  const row = ([
    label,
    s,
  ]) => `<div class="compare"><span>${label}${policies[draft.policy] === label ? ' · chosen' : ''}</span>
    <svg viewBox="0 0 200 14" preserveAspectRatio="none" aria-hidden="true">
    <path d="M100 0v14" stroke="currentColor" />
    <rect x="${100 + (Math.min(0, s.delta) * 100) / max}" y="2" width="${(Math.abs(s.delta) * 100) / max}" height="10" class="${hue(s.delta)}"/></svg>
    <b class="${hue(s.delta)}">${change(s.delta)}</b></div>`
  return `<section class="spread" id="agenda">
    <div class="choices"><h2>${actual.blocked ? 'Another vote is needed' : 'Results by pitch'}</h2>
    ${draft.pitches
      .map(
        (p, i) => `<div class="vote">
      <div class="pitch">${marker(i)}<div><b>${esc(p.name)}</b><small>${yes[i]} of ${count} voted yes · ${actual.approved[i] ? 'Passed' : 'Did not pass'}</small></div></div>
      <div class="right"><b>${cad(actual.amounts[i])}</b><small>Return ${rate(p.bps)}</small></div></div>`,
      )
      .join('')}
    <h2 class="spacer">Same votes, different rule</h2>
    <p>Compared with keeping the full reserve at ${rate(draft.reserveBps)}.</p>
    ${alternatives.map(row).join('')}
    <p>Across ${priorities.length} agenda orders, ${low === high ? `the difference stays at ${change(low)}.` : `the difference ranges from ${change(low)} to ${change(high)}.`}</p></div>
    <aside class="summary"><h2>${policies[draft.policy]}</h2>
    ${
      actual.blocked
        ? `<div class="value">${cad(actual.shortfall)} <span>short</span></div><p>No funds moved. Full requests exceed the reserve. Start a new vote with a different rule or smaller pitches.</p>`
        : `<div class="value">${cad(actual.ending)} <span>final</span></div>
      <p><strong class="${hue(actual.delta)}">${change(actual.delta)}</strong> versus holding ${cad(draft.reserve)} to reach ${cad(actual.baseline)}.</p>`
    }
      <h3>Starting allocation</h3>${chart(actual)}
      ${action('revote', 'Try another rule', 'primary wide')}
      <small class="footnote">A new vote keeps this result in your tab.</small>
    </aside></section>`
}

function render(top = false) {
  const active = document.activeElement?.dataset?.act
  const buttons = room
    ? `<small>Invitation link · Expires ${time(room.expiresAt)}</small>
    ${!closed ? action('share', 'Copy invitation', 'quiet') : ''}${action('leave', 'Leave room', 'quiet')}`
    : `<small>${closed ? 'Decision file includes outcomes and vote totals.' : 'Keep this case to run the same exercise later.'}</small>
      ${!closed ? action('save', 'Save case', 'quiet', 'export') : ''}${action('reset', 'Reset example', 'quiet')}`
  app.innerHTML =
    heading() +
    (closed ? results() : agenda()) +
    `<div class="below">${buttons}</div>` +
    (past.length
      ? `<details><summary>Previous decisions in this tab (${past.length})</summary>
       ${past.map(({ draft: d, closed: s }, i) => `<div class="row"><p>${esc(d.title)} · ${time(s.at)} · ${policies[d.policy]} · ${change(settlement(d, s.yes, s.count).delta)}</p>${action('prev' + i, 'Save decision', 'quiet', 'export')}</div>`).join('')}</details>`
      : '')
  if (top) {
    $('h1').focus({ preventScroll: true })
    window.scrollTo({ top: 0 })
  } else if (active) {
    app.querySelector(`[data-act="${active}"]`)?.focus({ preventScroll: true })
  }
}
function modal(title, body) {
  dialog.innerHTML = `<div class="row"><h2 id="dialogtitle">${title}</h2>${action('cancel', '', 'quiet', 'close', 'aria-label="Dismiss"')}</div>
    <p role="alert" class="dialogerror" hidden></p>${body}`
  if (!dialog.open) dialog.showModal()
}
function promptChoice(title, text, key, label) {
  modal(
    title,
    `<p>${text}</p><div class="actions">${action('cancel', 'Cancel')}${action(key, label, 'primary')}</div>`,
  )
}
function field(name, title, val, max, numeric = false) {
  return `<label>${title}<input required name="${name}" maxlength="${max}" value="${esc(val)}" ${numeric ? 'inputmode="decimal"' : ''}></label>`
}
function centsFrom(raw) {
  if (!/^-?\d{1,9}(?:\.\d{1,2})?$/.test(raw.trim()))
    throw Error('Enter numbers with up to two decimals. Leave out commas and currency symbols.')
  const [n, f = ''] = raw.trim().replace('-', '').split('.')
  return (Number(n) * 100 + Number(f.padEnd(2, '0'))) * (raw.trim().startsWith('-') ? -1 : 1)
}

function edit() {
  const controls = editing.pitches
    .map(
      ({ name, amount, bps }, i) => `<div class="edit-row">
    ${field('p' + i, 'Pitch ' + (i + 1), name, 40)}${field('a' + i, 'Request (CAD)', amount, 12, true)}${field('b' + i, 'Return (%)', bps, 8, true)}
    <div class="actions">${action('up' + i, '', 'quiet', 'up', `aria-label="Move pitch ${i + 1} up" ${i ? '' : 'disabled'}`)}
    ${action('del' + i, '', 'quiet', 'close', `aria-label="Remove pitch ${i + 1}" ${editing.pitches.length === 2 ? 'disabled' : ''}`)}</div>
  </div>`,
    )
    .join('')
  modal(
    'Edit case',
    `<p>Use fictional data only. You set the returns for the exercise. They stay hidden on the ballot.</p>
  <form id="editor">${field('title', 'Meeting title', editing.title, 64)}
   <div class="twocol">${field('reserve', 'Reserve (CAD)', editing.reserve, 12, true)}${field('reserveBps', 'Reserve return (%)', editing.reserveBps, 8, true)}</div>
   ${controls}
   ${action('add', 'Add pitch', 'quiet', 'plus', editing.pitches.length < 6 ? '' : 'disabled')}
   <div class="actions">${action('cancel', 'Cancel')}<button type="submit" class="primary">Use case</button></div>
  </form>`,
  )
}

function readFields() {
  const form = new FormData($('#editor'))
  editing = {
    title: form.get('title'),
    reserve: form.get('reserve'),
    reserveBps: form.get('reserveBps'),
    policy: draft.policy,
    pitches: editing.pitches.map((_, i) => ({
      name: form.get('p' + i),
      amount: form.get('a' + i),
      bps: form.get('b' + i),
    })),
  }
}
function fail(message) {
  if (dialog.open) {
    const el = $('.dialogerror')
    el.textContent = message
    el.hidden = false
    el.scrollIntoView({ block: 'nearest' })
  } else say(message, true)
}

dialog.addEventListener('submit', (e) => {
  e.preventDefault()
  readFields()
  try {
    const d = validateCase({
      ...editing,
      reserve: centsFrom(editing.reserve),
      reserveBps: centsFrom(editing.reserveBps),
      pitches: editing.pitches.map((p) => ({ ...p, amount: centsFrom(p.amount), bps: centsFrom(p.bps) })),
    })
    dialog.close()
    setDraft(d, null, false)
    say('Case updated. Review every pitch before voting.')
  } catch (e) {
    fail(e.message)
  }
})

$('#import').addEventListener('change', async (e) => {
  const file = e.target.files[0]
  e.target.value = ''
  if (!file) return
  try {
    if (file.size > 16384) throw Error('Choose a meeting file smaller than 16 KB.')
    const imported = readFile(await file.text())
    if (busy || room) return
    setDraft(imported.draft, imported.closed)
    say(
      imported.closed
        ? 'Replayed this file from its tally. Imported files are unauthenticated.'
        : 'Case opened. No ballots have been cast.',
    )
  } catch (e) {
    fail(e.message)
  }
})

function store(id, key, val) {
  const name = 'committee:' + id + ':' + key
  if (val) sessionStorage.setItem(name, val)
  return sessionStorage.getItem(name)
}
function voter(id) {
  const key = store(id, 'voter')
  return key && keyOK(key) ? key : store(id, 'voter', uid())
}
function invite() {
  modal(
    'Invite voters',
    `<p>Share this link with the group. Anyone with the link can view and vote. ${room.hostKey ? 'Keep this tab open to close the meeting.' : ''}</p>
    <label>Invitation link<input id="link" readonly value="${esc(location.origin + location.pathname + '#room=' + room.id)}"></label>
    <p role="status" id="copymsg"></p><div class="actions">${action('cancel', 'Done')}${action('copy', 'Copy link', 'primary')}</div>`,
  )
}
let seq = 0,
  failedPoll = false
async function request(action, body) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 12000)
  let result, res
  try {
    res = await fetch('/api/committee', {
      method: 'POST',
      body: JSON.stringify({ action, ...body }),
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
    })
    result = await res.json()
  } catch {
    throw Error('Could not reach shared rooms. Check your connection and retry, or use solo practice.')
  } finally {
    clearTimeout(timer)
  }
  if (!res.ok || result?.error)
    throw Error(
      typeof result?.error === 'string' ? result.error : 'Room unavailable. Check the invitation link.',
    )
  if (
    !keyOK(result?.id) ||
    (body.id && result.id !== body.id) ||
    !Number.isSafeInteger(result.expiresAt) ||
    typeof result.closed !== 'boolean'
  )
    throw Error('Could not read this room. Refresh to try again.')
  const data = result.closed ? validateCase(result.draft) : readAgenda(result.draft)
  checkTally(data, result.yes, result.count, !result.closed)
  return { ...result, draft: data }
}
function applyRoom(data, hostKey, reset = false) {
  const changed =
    reset || data.count !== room?.count || !!data.voted !== !!room?.voted || data.closed !== room?.closed
  const wasClosed = !!closed
  const id = data.id
  room = { ...data, hostKey: hostKey || undefined }
  draft = data.draft
  if (reset) ballot = draft.pitches.map(() => true)
  closed = data.closed ? { yes: data.yes, count: data.count, at: data.closedAt || Date.now() } : null
  historyURL('#room=' + id)
  if (closed && dialog.open) dialog.close()
  if (changed) render(reset || (!wasClosed && !!closed))
}
async function connect(id) {
  const ticket = ++seq
  generation++
  room = null
  closed = null
  app.innerHTML = `<h1>Opening shared meeting…</h1><p>Checking the invitation.</p>`
  try {
    const data = await request('state', { id, voterKey: voter(id) })
    if (ticket === seq) applyRoom(data, store(id, 'host'), true)
  } catch (e) {
    if (ticket !== seq) return
    app.innerHTML = `<h1>Room unavailable</h1><p>${esc(e.message)}</p><div class="actions">${action('retry', 'Try again', 'primary')}${action('reset', 'Solo practice')}</div>`
  }
}
let polling = false
async function refresh() {
  if (busy || polling || !room || document.hidden || closed) return
  const ticket = ++seq
  const epoch = generation
  polling = true
  try {
    const data = await request('state', { id: room.id, voterKey: voter(room.id) })
    if (epoch !== generation || ticket !== seq) return
    const votes = data.count !== room.count
    applyRoom(data, room.hostKey)
    if (failedPoll) say('Room connected again.')
    if (votes && !closed) {
      const notice = $('#notice')
      notice.hidden = false
      notice.className = ''
      notice.textContent = room.count + ' ballots received.'
    }
    failedPoll = false
  } catch (e) {
    if (ticket === seq && !failedPoll && epoch === generation) {
      say(e.message + ' The displayed tally may be outdated.', true)
      failedPoll = true
    }
  } finally {
    polling = false
  }
}
setInterval(refresh, 4000)
document.addEventListener('visibilitychange', refresh)

async function remote(action) {
  if (busy) return
  const ticket = ++seq
  busy = true
  app.inert = true
  say(action === 'create' ? 'Opening room…' : action === 'vote' ? 'Submitting ballot…' : 'Closing vote…')
  try {
    if (action === 'create') {
      try {
        sessionStorage.setItem('committee:check', '1')
        sessionStorage.removeItem('committee:check')
      } catch {
        throw Error('Allow tab storage to keep the host key, or continue in solo practice.')
      }
      const result = await request(action, { draft })
      if (ticket !== seq) return
      if (!keyOK(result.hostKey)) throw Error('The host key is missing. Try again.')
      store(result.id, 'host', result.hostKey)
      applyRoom(result, result.hostKey, true)
      say()
      invite()
    } else {
      const result = await request(action, {
        id: room.id,
        voterKey: voter(room.id),
        ...(action === 'vote' ? { ballot } : { hostKey: room.hostKey }),
      })
      if (ticket !== seq) return
      applyRoom({ ...result, voted: action === 'vote' || result.voted }, room.hostKey)
      say(
        action === 'vote'
          ? 'Ballot recorded. The host will reveal results.'
          : 'Vote closed. The final tally is locked.',
      )
    }
  } catch (e) {
    if (ticket === seq) fail(e.message)
  } finally {
    busy = false
    app.inert = false
  }
}

async function act(id) {
  if (busy) return
  say()
  if (id === 'cancel') return dialog.close()
  if (id === 'file') return $('#import').click()
  if (id === 'save') return keepCopy()
  if (id.startsWith('prev')) return keepCopy(past[Number(id.slice(4))])
  if (id === 'retry') return connect(location.hash.slice(6))
  if (id === 'reset') return setDraft(example())
  if (id === 'leave')
    return promptChoice(
      'Leave this room?',
      room.hostKey && !closed
        ? 'Keep the link to reopen the room in this tab. Only this tab has your host key.'
        : 'You can use the invitation link to rejoin this meeting.',
      'local',
      'Leave room',
    )
  if (id === 'local') {
    dialog.close()
    return setDraft(example())
  }
  if (id === 'revote' && closed) {
    past.push({ draft, closed })
    setDraft(draft, null, false)
    say(
      'New ballot started. The previous decision is saved below until you leave this tab or open another case.',
    )
    return
  }
  if (closed) return
  if (id === 'edit') {
    editing = {
      ...draft,
      reserve: draft.reserve / 100,
      reserveBps: draft.reserveBps / 100,
      pitches: draft.pitches.map((p) => ({ ...p, amount: p.amount / 100, bps: p.bps / 100 })),
    }
    edit()
    return
  }
  if (/^(up|del)\d$/.test(id) || id === 'add') {
    readFields()
    const i = Number(id.at(-1)),
      ps = editing.pitches
    if (id === 'add') ps.push({ name: '', amount: 1000, bps: 0 })
    else if (id.startsWith('up')) [ps[i - 1], ps[i]] = [ps[i], ps[i - 1]]
    else ps.splice(i, 1)
    edit()
    const focusAt = id === 'add' ? ps.length - 1 : Math.max(0, i - 1)
    $('#editor input[name="p' + focusAt + '"]').focus()
    return
  }
  if (id === 'host')
    return promptChoice(
      'Host a shared meeting?',
      'Upload this fictional case with its rule and returns. Link holders can see the ballot and vote. Returns appear when you close the meeting. One ballot per tab key, up to 100 ballots. Access expires after 24 hours. Keep this tab open.',
      'create',
      'Create room',
    )
  if (id === 'share') return invite()
  if (id === 'copy') {
    const field = $('#link')
    field.select()
    try {
      await navigator.clipboard.writeText(field.value)
      $('#copymsg').textContent = 'Invitation copied.'
    } catch {
      $('#copymsg').textContent = 'Select and copy the invitation above.'
    }
    return
  }
  if (id === 'close')
    return promptChoice(
      'Close the meeting?',
      'Lock all ballots received by the server and show the fictional returns. Late ballots will not change this decision.',
      'confirm',
      'Close and reveal',
    )
  if (id === 'create' || id === 'confirm') {
    dialog.close()
    return remote(id === 'create' ? 'create' : 'close')
  }
  if (id === 'send') return remote('vote')
  if (id === 'lock') {
    closed = { count: 1, yes: ballot.map(Number), at: Date.now() }
    render(true)
    return
  }
  if (/^(back|pass)\d$/.test(id)) ballot[Number(id.at(-1))] = id.startsWith('back')
  else if (!room && id === 'reverse') {
    draft.pitches.reverse()
    ballot.reverse()
  } else if (!room && Object.hasOwn(policies, id)) draft.policy = id
  else return
  render()
}

document.addEventListener('click', (e) => {
  const target = e.target.closest('button[data-act]')
  if (target && !target.disabled) act(target.dataset.act).catch((err) => fail(err.message))
})
$('.skip').addEventListener('click', (event) => {
  event.preventDefault()
  app.focus({ preventScroll: true })
  app.scrollIntoView({ block: 'start' })
})
function boot() {
  if (dialog.open) dialog.close()
  failedPoll = false
  const id = location.hash.slice(6)
  say()
  if (location.hash.startsWith('#room=')) {
    if (keyOK(id)) return connect(id)
    setDraft(example())
    say('This invitation is incomplete. Ask the host for the full link. Solo practice is open.', true)
  } else render()
}
window.addEventListener('hashchange', () => {
  if (location.hash.startsWith('#room=')) boot()
})
boot()
