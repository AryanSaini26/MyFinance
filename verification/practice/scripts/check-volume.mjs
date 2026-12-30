import { readFileSync, statSync } from 'node:fs'
import { readBook, audit } from '../public/myfinance/committee/pitch/volume.mjs'
try {
  const path = process.argv[2]
  if (!path || !statSync(path).isFile() || statSync(path).size > 65536)
    throw Error('Use a local JSON file up to 64 KB.')
  const book = readBook(readFileSync(path, 'utf8'))
  const result = audit(book, Number(process.argv[3] ?? 100))
  console.log(JSON.stringify({ format: 'myfinance.allocation.v1', book, result }))
  process.exitCode = result.missing ? 1 : 0
} catch (err) {
  console.error(err.message)
  process.exitCode = 2
}
