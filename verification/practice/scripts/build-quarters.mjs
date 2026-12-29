// node scripts/build-quarters.mjs /path/to/monthly/archives > /tmp/quarter.mjs
// Use the original six Binance Spot BTCUSDT-1m-YYYY-MM.zip filenames.
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { parseBars, analyzeDay } from '../public/myfinance/committee/pitch/paths.mjs'
const checks = [
  '8d028b2f91aad57d6b693d44449c93f9c4b7044f55f298c8a3ac40ab676dafac',
  '26b3795072983a66bdbe8327e0d5e71069bdd5ca831d4da3850ba68ef7a991ef',
  'e333601b6c721434f3cdd6670ffde2371bef7946572864c49ba6431a690ab1ca',
  'd28b369da32a6ea84ba0af517b1847ab67b2fcc1e0e111c1b24d56ae07240cb9',
  'cee2e913ed07e02834e2387c65ca430fe3576f620588bad8a02229238f385407',
  'a2c1e689d39aa7877e218f436f15162e9a4436778a377d32e9d9b81b081381cd',
]
const data = []
for (const year of [2025, 2026]) {
  const choices = ['', '', '']
  for (const month of ['01', '02', '03']) {
    const file = resolve(process.argv[2], 'BTCUSDT-1m-' + year + '-' + month + '.zip')
    if (createHash('sha256').update(readFileSync(file)).digest('hex') !== checks.shift())
      throw Error('Unexpected archive ' + file)
    const text = execFileSync('unzip', ['-p', file], { maxBuffer: 16e6, encoding: 'utf8' }).trim()
    const csv = text
      .split('\n')
      .map((line) => {
        const [us, o, h, l, c] = line.split(',')
        return [new Date(Number(us) / 1000).toISOString().replace('.000Z', 'Z'), o, h, l, c].join(',')
      })
      .join('\n')
    const bars = parseBars('time,open,high,low,close\n' + csv)
    for (let i = 0; i < bars.length; i += 1440)
      for (const [j, step] of [5, 10, 20].entries()) {
        const label = analyzeDay(bars.slice(i, i + 1440), step).totals.minute.winner
        choices[j] += { A: 'A', B: 'B', Unresolved: '?', Tie: '=' }[label]
      }
  }
  data.push([year + '-01-01', choices])
}
console.log('// Derived daily comparisons at 5, 10 and 20 bp. See scripts/build-quarters.mjs.')
console.log('export const historyLabels = ' + JSON.stringify(data))
