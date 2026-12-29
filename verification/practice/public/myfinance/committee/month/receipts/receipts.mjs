import { months, review, revise, facts } from './model.mjs'

const by = (id) => document.getElementById(id)
let events = []
by('rows').innerHTML = months
  .map(
    (m) =>
      `<label>${m}<select data-key="${m}"><option value="unknown">Unknown</option><option>A</option><option>B</option></select></label>`,
  )
  .join('')
const fields = [...document.querySelectorAll('[data-key]')]
const labels = { total: 'Child totals', scope: 'Instruction', period: 'Coverage' }
function draw(cutoff = events.length) {
  const result = review(events, cutoff)
  const { possible, state, witnesses, compatible, question, ask } = result
  const past = cutoff !== events.length
  for (const select of fields) {
    select.value = state[select.dataset.key] ?? 'unknown'
    select.disabled = past
  }
  by('version').replaceChildren(
    new Option('Opening statement', '0'),
    ...events.map(({ key }, i) => new Option(i + 1 + ' · ' + (labels[key] ?? key + ' receipt'), i + 1)),
  )
  by('version').value = cutoff
  by('history').textContent = past
    ? 'Earlier version. Select the latest record to edit.'
    : 'Each change adds a version. This history stays in this tab.'
  const count = possible?.length
  const headline =
    count == null
      ? 'Need records'
      : count === 0
        ? 'Records conflict'
        : count === 1
          ? 'One possible history'
          : count + ' possible histories'
  const verdict =
    compatible === null || compatible === undefined
      ? ''
      : compatible === 0
        ? 'No remaining history matches the instruction.'
        : compatible === count
          ? 'Every remaining history matches the instruction.'
          : `${compatible} of ${count} ${compatible === 1 ? 'matches' : 'match'} the instruction.`
  by('finding').innerHTML =
    `<h2>${headline}</h2><p>${verdict}</p>${question ? `<h3>Ask the provider</h3><p>${question}</p>` : ''}`
  by('examples').innerHTML = witnesses
    ? `<table>
  <caption>${witnesses.length === 2 ? 'Two possible assignments' : 'Assignment from the records'}</caption>
  <thead><tr>${months.map((m) => `<th scope="col" class="${ask === m ? 'ask' : ''}">${m}</th>`).join('')}</tr></thead>
  <tbody>${witnesses.map((h) => `<tr>${[...h].map((c, i) => `<td class="${ask === months[i] ? 'ask' : ''}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    : ''
  const fact = facts.find(({ key }) => !events.some((e) => e.key === key))
  const advance = by('next')
  advance.hidden = past || !fact || !count || count === 1 || state.scope === 'missing'
  if (!advance.hidden) {
    advance.textContent = fact.key === 'total' ? 'Add child totals' : 'Add ' + fact.key + ' receipt'
    advance.onclick = () => {
      add(fact)
      if (advance.hidden) by('version').focus({ preventScroll: true })
    }
  }
}
function add(fact) {
  events = revise(events, fact)
  draw()
}
for (const field of fields) field.onchange = () => add({ key: field.dataset.key, value: field.value })
by('version').onchange = () => draw(Number(by('version').value))
by('reset').onclick = () => {
  events = []
  draw()
}
draw()
