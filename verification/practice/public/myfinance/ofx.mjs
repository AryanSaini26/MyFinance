// Read posted bank and credit-card transactions only. Never interpret markup
// in a document or copy names, account IDs or bank references into the output.
import { cap, parseBank } from './bank-file.mjs'

const fail = () => { throw Error('Use one complete CAD or USD OFX bank or card statement with unique transaction IDs.') }

function field(body, tag) {
  const matches = body.split('<' + tag + '>')
  if (matches.length !== 2) fail()
  const value = matches[1].split('<', 1)[0].trim()
  if (!value || /[\r\n\u0000\uFFFD]/.test(value)) fail()
  return value
}

function block(body, tag) {
  const parts = body.split('<' + tag + '>')
  if (parts.length !== 2 || parts[0].includes('</' + tag + '>')) fail()
  const rest = parts[1].split('</' + tag + '>')
  if (rest.length !== 2) fail()
  return rest[0]
}

export function parseStatement(input) {
  if (!/^\s*(?:OFXHEADER:|<\?xml|<\?OFX|<OFX>)/.test(input)) return parseBank(input)
  if (input.length > cap || new TextEncoder().encode(input).length > cap)
    throw Error('Choose a statement of at most 500 KB.')
  if (input.includes('<!') || !input.trimEnd().endsWith('</OFX>')) fail()
  const root = block(input, 'OFX')
  if (/<(?:INVSTMTRS|BANKTRANLISTP|CORRECTFITID|CORRECTACTION|CURRENCY|ORIGCURRENCY)>/.test(root)) fail()
  if (/<CODE>\s*(?!0\s*<)\S/.test(root) || /<SEVERITY>\s*ERROR/i.test(root)) fail()
  const kind = root.includes('<STMTRS>') ? 'STMTRS' : 'CCSTMTRS'
  if (kind === 'STMTRS' && root.includes('<CCSTMTRS>')) fail()
  const statement = block(root, kind)
  const unit = field(statement, 'CURDEF')
  if (!['CAD', 'USD'].includes(unit)) fail()
  const acct = block(statement, kind === 'STMTRS' ? 'BANKACCTFROM' : 'CCACCTFROM')
  const id = field(acct, 'ACCTID')
  const bank = kind === 'STMTRS' ? field(acct, 'BANKID') : ''
  if (![id,bank].every(v => /^[A-Za-z0-9*._~ -]{0,80}$/.test(v))) fail()
  if (root.split('<ACCTID>').length !== 2 || root.split('<CURDEF>').length !== 2 ||
      root.split('<BANKTRANLIST>').length !== 2) fail()
  const list = block(statement, 'BANKTRANLIST')
  if (root.split('<TRNAMT>').length !== root.split('<STMTTRN>').length) fail()
  const chunks = list.split('<STMTTRN>')
  if (chunks.shift().includes('</STMTTRN>') || !chunks.length || chunks.length > 5000 ||
      root.split('<STMTTRN>').length !== chunks.length + 1 ||
      root.split('</STMTTRN>').length !== chunks.length + 1) fail()
  const ids = new Set()
  // Card statements have no BANKID. Preserve that distinction from a blank CSV field.
  const csv = ['Date,Amount,Currency,Account ID' + (bank ? ',Bank ID' : '')]
  for (const chunk of chunks) {
    const pair = chunk.split('</STMTTRN>')
    if (pair.length !== 2 || pair[1].trim()) fail()
    const body = pair[0]
    const ref = field(body, 'FITID')
    if (ids.has(ref)) fail()
    ids.add(ref)
    const stamp = /^(20\d\d)(\d\d)(\d\d)(?:(?:[01]\d|2[0-3])[0-5]\d[0-5]\d(?:\.\d+)?(?:\[[^\]]+\])?)?$/.exec(field(body,'DTPOSTED'))
    const amount = field(body, 'TRNAMT')
    if (!stamp || !/^[+-]?\d{1,9}(?:\.\d{1,2})?$/.test(amount)) fail()
    const row = [stamp.slice(1,4).join('-'),amount.replace(/^\+/,''),unit,id]
    if (bank) row.push(bank)
    csv.push(row.join(','))
  }
  const { entries } = parseBank(csv.join('\n'))
  // A single OFX line can contain multiple records. Number records in file order.
  entries.forEach((row,index) => { row.line = index + 1 })
  return { entries, format: 'OFX' }
}
