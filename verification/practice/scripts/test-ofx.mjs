import assert from 'node:assert/strict'
import { parseStatement } from '../public/myfinance/ofx.mjs'
import { accountScope } from '../public/myfinance/bank-file.mjs'
const row = '<STMTTRN><DTPOSTED>20261231235900[-5:EST]<FITID>secret-id<TRNAMT>-7.01<NAME>Private shop</STMTTRN>'
const s = '<OFX><STMTRS><CURDEF>CAD<BANKACCTFROM><ACCTID>account001<BANKID>bank012</BANKACCTFROM><BANKTRANLIST>'+row+'</BANKTRANLIST></STMTRS></OFX>'
const read = x => parseStatement(x).entries
const a = read(s)
assert.deepEqual([a[0].day,a[0].amount,a[0].line],['2026-12-31',-701,1])
assert.doesNotMatch(JSON.stringify(a), /secret-id|account001|bank012|Private shop/)
assert.equal(accountScope(a,read(s.replace('account001','account002'))),'different')
assert.equal(read(s.replaceAll('STMTRS','CCSTMTRS').replaceAll('BANKACCTFROM','CCACCTFROM'))[0].unit,'CAD')
assert.equal(read(s.replace(row,row+row.replace('secret-id','other'))).length,2)
assert.equal(read('Date,Amount\n2026-12-31,10')[0].amount,1000)
for (const bad of [
  s.replace(row,row+row), s.replace(row,''),s.replace('CAD','EUR'), s.replace('-7.01','1.001'),
  s.replace('20261231','20260231'),s.replace('</OFX>',''), s.replace('</STMTTRN>',''),
  s.replace(row,row+'<CORRECTFITID>001'),s.replace(row,'<TRNAMT>1'+row),
  s.replace('<FITID>','<TRNAMT>1<FITID>'),s+s,s.replace('CAD','CAD<CODE>100')
]) assert.throws(()=>read(bad))
console.log('OFX bank, card, identity, duplicate and invalid input checks passed')
