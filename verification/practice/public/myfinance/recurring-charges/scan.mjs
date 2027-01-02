import {parseBank,evidenceFor} from '../bank-file.mjs'
export const example=`Date,Merchant,Amount,Currency,Status
2026-10-31,Film Club,-9.99,CAD,posted
2026-11-30,Film Club,-9.99,CAD,posted
2026-12-31,Film Club,-12.99,CAD,posted
2026-10-11,Cycle Studio,-25,CAD,posted
2026-11-12,Cycle Studio,-25,CAD,posted
2026-12-10,Cycle Studio,-25,CAD,posted
2026-12-11,Corner Store,-27,CAD,posted
2026-12-31,Film Club,-12.99,CAD,pending`

// Require one posted debit per month, not just an average 30-day gap.
const month=day=>Number(day.slice(0,4))*12+Number(day.slice(5,7))
export function scan(csv){
  const {entries}=parseBank(csv)
  if(new Set(entries.map(e=>e.unit)).size!==1) throw Error('Use one currency and at least one transaction.')
  const groups=new Map()
  let excluded=0
  for(const row of entries){
    const name=evidenceFor(row)?.merchant
    if(row.pending||row.amount>=0||row.movement||!name||/^(?:n\/?a|unknown|redacted|none|[-*]+)$/i.test(name)){
      excluded++
      continue
    }
    if(!groups.has(name))groups.set(name,new Map())
    const months=groups.get(name)
    const key=month(row.day)
    months.set(key,months.has(key)?null:row)
  }
  if(!groups.size)throw Error('Include a Merchant or Description for posted charges. Use negative amounts for purchases.')
  const results=[]
  for(const months of groups.values()){
    const end=Math.max(...months.keys())
    const history=[]
    let low=32,high=0
    for(let m=end;months.get(m);m--){
      const {day,line,amount}=months.get(m)
      const date=Number(day.slice(-2))
      low=Math.min(low,date)
      high=Math.max(high,date)
      if(high-low>3)break
      history.push({day,line,cents:-amount})
    }
    if(history.length>=3){
      const [latest,previous]=history
      results.push({history,delta:latest.cents-previous.cents})
    }
  }
  results.sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta)||b.history[0].cents-a.history[0].cents||a.history[0].line-b.history[0].line)
  return {results,unit:entries[0].unit,excluded}
}
export function report({results,unit}){
  const lines=['group,statement_line,date,charge,currency']
  results.forEach(({history},i)=>{
    for(const {day,line,cents} of history)lines.push([i+1,line,day,(cents/100).toFixed(2),unit].join(','))
  })
  return lines.join('\r\n')+'\r\n'
}
