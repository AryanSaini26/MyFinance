import {parseStatement} from './ofx.mjs'
import {accountScope, evidenceFor} from './bank-file.mjs'
import {reconcile, comparePostings, readBalance} from './reconciliation.mjs'

const header = 'Date,Amount,Currency,Merchant,Status\n'
export const examples = [
  header+'2027-01-01,500,CAD,Pay,posted\n2027-01-02,-35,CAD,Market,posted\n2027-01-02,-15,CAD,Cafe,posted\n2027-01-03,-5,CAD,Bus,pending',
  header+'2027-01-01,500,CAD,Pay,posted\n2027-01-02,-50,CAD,Market,posted'
]
export const repeated = examples[0]+'\n2027-01-02,-15,CAD,Cafe,posted\n2027-01-02,-35,CAD,Books,posted'

export function check(first, second) {
  const groups = (second === undefined ? [first] : [first, second]).map(text => parseStatement(text).entries)
  const units = new Set(groups.flat().map(r => r.unit))
  if (groups.some(rows => !rows.some(r => !r.pending))) throw Error('Each file needs at least one posted entry.')
  if (units.size !== 1) throw Error('Use a single currency across all entries.')
  const [unit] = units
  const [a,b] = groups.map(rows => reconcile(rows,unit,null,null))
  const rows = []
  if (b) {
    const scope = accountScope(...groups)
    if (scope === 'different') throw Error('The account details conflict. Check that both exports cover the same account.')
    for (const day of comparePostings(a,b)) {
      day.amounts.forEach((side,i) => {
        for (const [amount,count] of side)
          rows.push([day.date, i ? 'Ledger only' : 'Bank only', (amount/100).toFixed(2), count])
      })
    }
    return {unit,scope,a,b,rows,count:rows.reduce((n,r)=>n+r[3],0)}
  }
  const pairs = new Map()
  for (const r of groups[0]) {
    if (r.pending || r.amount >= 0) continue
    const key = r.day + '/' + r.amount
    if (!pairs.has(key)) pairs.set(key,[])
    pairs.get(key).push(r)
  }
  for (const matches of pairs.values()) {
    if (matches.length < 2) continue
    const names = matches.map(r=>evidenceFor(r)?.merchant)
    const reason = names.some(n=>!n) ? 'Label missing' :
      new Set(names).size === 1 ? 'Same label' : 'Mixed labels'
    const [r] = matches
    rows.push([r.day, reason, (r.amount/100).toFixed(2), matches.length, matches.map(r=>r.line).join(' ')])
  }
  rows.sort((l,r)=>l[0].localeCompare(r[0]))
  return {unit,a,rows,count:rows.length}
}

// Only fixed labels, validated dates, currency and numbers enter the report.
export function report({unit,rows}) {
  return ['Date,Reason,Amount,Currency,Count,Source rows',
    ...rows.map(([day,reason,amount,n,lines=''])=>[day,reason,amount,unit,n,lines].join(','))].join('\r\n')+'\r\n'
}
export function plan({balance,days,bills,daily,buffer,cost}) {
  if (!/^[1-9]\d{0,2}$/.test(days) || Number(days)>365) throw Error('Enter 1 to 365 whole days.')
  const [cash,due,rate,keep,price] = [balance,bills,daily,buffer,cost].map(readBalance)
  if (cash===null || [due,rate,keep,price].some(v=>v===null || v<0))
    throw Error('Enter all amounts. Only the available balance may be negative.')
  const spend = rate*Number(days)
  const limit = cash-due-spend-keep
  return {cash,due,spend,keep,price,limit,left:limit-price,end:limit-price+keep}
}
