import { setupStatements } from './statement.mjs'
import { months, review, revise, facts } from './model.mjs'

const by = (id) => document.getElementById(id)
let events = []
let resetCopy = null
by('rows').innerHTML = months
  .map(
    (m) =>
      `<label>${m}<select data-key="${m}"><option value="unknown">Unknown</option><option>A</option><option>B</option><option value="=">Half each</option></select></label>`,
  )
  .join('')
const fields = [...document.querySelectorAll('[data-key]')]
const labels = {
  rule: 'Allocation rule',
  total: 'Child totals',
  scope: 'Instruction',
  period: 'Coverage',
}
function draw(cutoff = events.length) {
  const result = review(events, cutoff)
  const { possible, state, witnesses, compatible, question, ask } = result
  const past = cutoff !== events.length
  by('reset').hidden = !events.length || past
  by('undo').hidden = past || (!events.length && !resetCopy)
  by('undo').textContent = resetCopy ? 'Undo reset' : 'Undo last change'
  by('review').hidden = past || !events.length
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
    `<h2 tabindex="-1">${headline}</h2><p>${verdict}</p><p class="instruction">${state.scope === 'standing' ? 'Requested · Jan–Mar to A, Apr–Jun to B' : state.scope === 'single' ? 'Requested · January to A' : 'No instruction'}</p>${question ? `<h3>Ask the provider</h3><p>${question}</p>` : ''}`
  by('examples').innerHTML = witnesses
    ? `<table>
  <caption>${witnesses.length === 2 ? 'Two possible assignments' : 'Assignment from the records'}</caption>
  <thead><tr><th scope="col">Case</th>${months.map((m) => `<th scope="col" class="${ask === m ? 'ask' : ''}">${m}</th>`).join('')}</tr></thead>
  <tbody>${witnesses.map((h, k) => `<tr><th scope="row">${k + 1}</th>${[...h].map((c, i) => `<td class="${ask === months[i] ? 'ask' : ''}">${c === '=' ? '½' : c}</td>`).join('')}</tr>`).join('')}</tbody></table>${state.rule === 'half' ? '<p>½ means C$125 per child.</p>' : ''}`
    : ''
  const fact = facts.find(({ key }) => !events.some((e) => e.key === key))
  const advance = by('next')
  advance.hidden = past || !fact || !count || count === 1 || state.scope === 'missing'
  if (!advance.hidden) {
    advance.textContent = fact.key === 'total' ? 'Add child totals' : 'Add ' + fact.key + ' receipt'
    advance.onclick = () => {
      add(fact)
      if (
        advance.hidden ||
        !by('finding').getBoundingClientRect().bottom ||
        by('finding').getBoundingClientRect().top < 0
      )
        focusResult()
    }
  }
}
function add(fact) {
  resetCopy = null
  events = revise(events, fact)
  draw()
}
for (const field of fields) field.onchange = () => add({ key: field.dataset.key, value: field.value })
by('version').onchange = () => draw(Number(by('version').value))
function focusResult() {
  const result = by('finding').querySelector('h2')
  result.focus()
  result.scrollIntoView({ block: 'center' })
}
by('review').onclick = () => by('version').focus()
by('undo').onclick = () => {
  events = resetCopy ?? events.slice(0, -1)
  resetCopy = null
  draw()
  focusResult()
}
by('reset').onclick = () => {
  resetCopy = events
  events = []
  draw()
  focusResult()
}
setupStatements()
draw()
