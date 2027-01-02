import {compare} from '../public/myfinance/statement-overlap/compare.mjs'
import assert from 'node:assert/strict'
const r=compare(' 001 \r\nABC\r\n\r\nABC\n007','1\nABC\nabc\n007\n007')
assert.deepEqual(r,{a:{count:4,only:1,extra:1},b:{count:5,only:2,extra:1},shared:[[[2,4],[2]],[[5],[4,5]]]})
assert.equal(JSON.stringify(r).includes('ABC'),false)
for(const bad of ['','\n','Transaction ID\n4','ab,cd','-','N/A','A\n'.repeat(10001),'x'.repeat(257)])assert.throws(()=>compare(bad,'a'))
assert.equal(compare('1111','11').shared.length,0)
assert.equal(compare('000','0').shared.length,0)
assert.equal(compare('A\n'.repeat(10000),'A').shared[0][0].length,10000)
console.log('ID overlap, line numbers, repeated copies, size limits and privacy passed.')
import {lineReport} from '../public/myfinance/statement-overlap/compare.mjs'
assert.equal(lineReport(r),'match_group,export,source_line\r\n1,earlier,2\r\n1,earlier,4\r\n1,later,2\r\n2,earlier,5\r\n2,later,4\r\n2,later,5\r\n')
const bulk='=hidden\n'.repeat(10000)
const report=lineReport(compare(bulk,bulk))
assert.equal(report.includes('hidden'),false)
assert.equal(report.trim().split('\r\n').length,20001)
assert.ok(report.endsWith('1,later,10000\r\n'))
console.log('Full CSV covers 20,000 occurrences without identifiers or a cross product.')
