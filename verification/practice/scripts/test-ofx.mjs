import assert from 'node:assert/strict'
import { parseStatement } from '../public/myfinance/ofx.mjs'
import { accountEvidence, accountScope, evidenceFor } from '../public/myfinance/bank-file.mjs'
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

// Identical partial identifiers must not carry account decisions across files.
const csvBank = bank => read('Date,Amount,Account ID,Bank ID,FITID\n2026-12-31,-7.01,account001,' + bank + ',secret-id')
assert.equal(accountScope(a, csvBank('bank012')), 'same')
assert.equal(accountScope(a, csvBank('bank013')), 'different')
assert.ok(evidenceFor(csvBank('bank012')[0]).ref)
for (const mask of ['****012', 'xx012', 'unknown', 'redacted', '---', '•••012', 'N/A', '']) {
  const bank = csvBank(mask)
  assert.equal(accountScope(bank, csvBank(mask)), 'unknown')
  assert.equal(accountScope(bank, a), 'unknown')
  assert.equal(accountScope(a, bank), 'unknown')
  assert.equal(await accountEvidence(bank), null)
  assert.equal(evidenceFor(bank[0]).ref, null)
  assert.equal(evidenceFor(bank[0]).scope, null)
}
const masked = read(s.replace('bank012', '****012'))
assert.equal(accountScope(masked, csvBank('****012')), 'unknown')
assert.equal(accountScope(masked, csvBank('xx012')), 'unknown')
assert.equal(await accountEvidence(masked), null)
assert.equal(accountScope(masked, read(s.replace('account001', 'account002'))), 'different')
const card = read(s.replaceAll('STMTRS','CCSTMTRS').replaceAll('BANKACCTFROM','CCACCTFROM').replace('<BANKID>bank012',''))
assert.equal(accountScope(card, read('Date,Amount,Account ID\n2026-12-31,-7.01,account001')), 'same')
assert.equal(accountScope(card, a), 'unknown')
console.log('OFX bank, card, identity, duplicate and invalid input checks passed')
