import { analyzeDay, parseBars } from './paths.mjs'
import { historyLabels } from './quarter.mjs'

const steps = [5, 10, 20],
  windows = [3, 7, 14]
const sig = (result) => ({ A: 'A', B: 'B', Tie: '=', Unresolved: '?' })[result.winner]
const dayAt = (start, offset) =>
  new Date(Date.parse(start) + 86400000 * offset).toISOString().slice(0, 10)

export function historySeries(step) {
  if (!steps.includes(step)) throw Error('Unsupported spacing.')
  return historyLabels.map(([start, choices]) => ({
    start,
    labels: choices[steps.indexOf(step)],
  }))
}
function dayLabels(day) {
  return steps.map((step) => sig(analyzeDay(day, step).totals.minute))
}
// Split expensive reads between frames, without returning partially processed days.
export async function localSeries(csv, yieldToPage = async () => {}) {
  const bars = parseBars(csv)
  if (bars.length < 4 * 1440) throw Error('Use at least four complete days for a forward test.')
  const choices = ['', '', '']
  for (let i = 0; i < bars.length; i += 1440) {
    const labels = dayLabels(bars.slice(i, i + 1440))
    labels.forEach((v, j) => {
      choices[j] += v
    })
    await yieldToPage(i / 1440 + 1, bars.length / 1440)
  }
  const start = new Date(bars[0].t).toISOString().slice(0, 10)
  return (step) => {
    if (!steps.includes(step)) throw Error('Unsupported spacing.')
    return [{ start, labels: choices[steps.indexOf(step)] }]
  }
}

export function forward(groups, window) {
  if (!windows.includes(window)) throw Error('Choose a 3, 7 or 14 day lookback.')
  const trials = [],
    counts = { correct: 0, wrong: 0, unclear: 0, skip: 0, A: 0, B: 0 }
  for (const { start, labels } of groups) {
    if (!/^[AB?=]+$/.test(labels) || labels.length <= window)
      throw Error('Need more days than the lookback.')
    for (let i = window; i < labels.length; i++) {
      // The current day cannot influence its own decision.
      const past = labels.slice(i - window, i)
      const a = past.split('A').length - 1,
        b = past.split('B').length - 1
      const pick = a > window / 2 ? 'A' : b > window / 2 ? 'B' : null
      const actual = labels[i]
      const verdict = !pick
        ? 'skip'
        : !['A', 'B'].includes(actual)
          ? 'unclear'
          : actual === pick
            ? 'correct'
            : 'wrong'
      counts[verdict]++
      if (verdict === 'correct' || verdict === 'wrong') counts[actual]++
      trials.push({
        date: dayAt(start, i),
        start: dayAt(start, i - window),
        past,
        pick,
        actual,
        verdict,
      })
    }
  }
  return { window, counts, trials }
}
