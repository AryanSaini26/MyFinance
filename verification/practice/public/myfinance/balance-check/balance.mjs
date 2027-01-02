import {parseBank} from '../bank-file.mjs'
import {readBalance,reconcile} from '../reconciliation.mjs'

export const example=`Date,Amount,Balance,Status
2026-12-02,500.00,1500.00,posted
2026-12-03,-35.00,1465.00,posted
2026-12-03,-35.00,1430.00,posted
2026-12-04,12.50,1417.50,posted
2026-12-05,-9.99,,pending`

export function diagnose(csv,start='',end=''){
  const {entries}=parseBank(csv)
  const opening=readBalance(start), closing=readBalance(end)
  const posted=entries.filter(r=>!r.pending)
  if(!posted.length || new Set(entries.map(r=>r.unit)).size!==1)
    throw Error('Use one currency with at least one posted row.')
  const unit=posted[0].unit
  const r=reconcile(entries,unit,opening,closing)
  const gaps=[]
  let last=null
  for(const row of r.trace){
    if(row.balance!==null && row.expected!==null && row.balance!==row.expected)
      gaps.push({line:row.line,from:last,delta:row.expected-row.balance,expected:row.expected,actual:row.balance})
    if(row.balance!==null) last=row.line
  }
  if(!r.checked && r.difference===null)
    throw Error(r.ordered?'Enter both balances or include at least two running balances.':'Use ordered dates for running checks. For a single day or mixed order, enter both balances to check the total.')
  // Only report arithmetic hypotheses. Never rewrite a row or assume two
  // same-day debits are a duplicate. O(n) space even for one repeated amount.
  const groups=new Map()
  for(const row of posted){
    const key=row.day+'/'+row.amount
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(row.line)
  }
  const candidates=[]
  if(r.difference){
    for(const row of posted){
      const lines=groups.get(row.day+'/'+row.amount)
      const why=row.amount===r.difference?(lines.length>1?'Repeated amount':'Amount equals gap'):
        row.amount*2===r.difference?'Possible reversed sign':null
      if(why) candidates.push({line:row.line,why,amount:row.amount})
    }
  }
  const repeats=[...groups.values()].filter(g=>g.length>1)
  return {unit,computed:r.computed,difference:r.difference,checked:r.checked,
    pending:r.pending,count:r.count,ordered:r.ordered,net:r.net,gaps,candidates,repeats}
}
const money=c=>(c/100).toFixed(2)
export function report(r){
  const rows=['Check,CSV lines,Currency,Computed minus stated,Transaction amount']
  if(r.difference!==null) rows.push(['Closing balance','',r.unit,money(r.difference),''].join(','))
  for(const g of r.gaps)rows.push(['Running balance',g.line,r.unit,money(g.delta),''].join(','))
  for(const c of r.candidates)rows.push([c.why,c.line,r.unit,'',money(c.amount)].join(','))
  for(const group of r.repeats)rows.push(['Same date and amount',group.join(' '),r.unit,'',''].join(','))
  return rows.join('\r\n')+'\r\n'
}
