import {check,plan,examples,repeated,report} from './quick-checks.mjs'
import {cap} from './bank-file.mjs'
const by = id=>document.getElementById(id)
const output = by('output')
const tool = document.body.dataset.tool
const duplicate = tool==='duplicate-transactions'
const money = cents=>(cents/100).toLocaleString('en-CA',{style:'currency',currency:'CAD'})
function element(tag,text,parent=output) {
  const el = document.createElement(tag)
  el.textContent = text
  parent.append(el)
  return el
}
function clear() {
  output.replaceChildren()
  by('error').textContent=''
}
function hero(label,title,description) {
  const card=element('article','')
  element('small',label,card)
  element('strong',title,card)
  element('p',description,card)
}
function table(headers,rows) {
  const t=element('table','')
  const tr=t.createTHead().insertRow()
  headers.forEach(h=>element('th',h,tr))
  const body=t.createTBody()
  rows.forEach(row=>{
    const tr=body.insertRow()
    row.forEach(v=>element('td',v,tr))
  })
}
function download(label,name,text,parent=output) {
  element('button',label,parent).onclick=()=>{
    const link=document.createElement('a')
    link.download=name+'.csv'
    link.href=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}))
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  }
}
function describe(result,sample) {
  const {unit,scope,a,b,rows,count}=result
  const label=(sample?'Fictional example':'Your files')+' · '+unit
  const title=duplicate ? count===1?'1 group to review':count+' groups to review' :
    count===1?'1 unmatched entry':count+' unmatched entries'
  const status=duplicate ? 'Check receipts before treating a repeat as a duplicate.' :
    'Net change '+(a.net===b.net?'agrees in both files at '+(a.net/100).toFixed(2):
      'differs by '+(Math.abs(a.net-b.net)/100).toFixed(2))+'.'
  hero(label,title,status)
  element('p',a.count+' posted in bank'+(b?' · '+b.count+' in ledger':'')+' · '+(a.pending+(b?.pending??0))+' pending excluded')
  if(scope==='unknown') element('p','Account identity unverified. Confirm the account and date range yourself.')
  if (!count) {
    element('p',duplicate?'No repeated posted debits on the same date.':'All posted dates and signed amounts pair up. Merchant names were not compared.')
    return
  }
  const titles=['Date',duplicate?'Merchant':'Source','Amount','Count']
  if(duplicate) titles.push('Rows')
  table(titles,rows.slice(0,12))
  if(rows.length>12) element('p','Showing 12 of '+rows.length+' groups. Download the full report below.')
  element('p','The CSV includes dates and amounts. Keep it private.'+(duplicate?' Rows are CSV line numbers or OFX record numbers.':''))
  download('Download report ↓',tool,report(result))
}
function calculate() {
  clear()
  try {
    const {cash,due,spend,keep,price,limit,left,end}=plan(Object.fromEntries(
      [...document.querySelectorAll('input')].map(i=>[i.name,i.value])))
    hero('Before payday · CAD', left>=0?money(left)+' above buffer':money(-left)+' short',
      limit<0?'Even without this purchase, the plan misses your minimum.':'Maximum purchase while keeping your buffer: '+money(limit)+'.')
    table(['Balance breakdown','CAD'],[['Available now',money(cash)],['Bills',money(-due)],['Daily expenses',money(-spend)],
      ['Purchase',money(-price)],['Before pay',money(end)],['Minimum to keep',money(keep)]])
    if(limit>=0 && price!==limit) element('button','Try the maximum price').onclick=()=>{
      by('cost').value=(limit/100).toFixed(2)
      calculate()
    }
  } catch(e) {by('error').textContent=e.message}
}
if (tool==='before-payday') {
  document.querySelectorAll('input').forEach(i=>i.oninput=calculate)
  by('sample').onclick=()=>{
    document.querySelectorAll('input').forEach(i=>i.value=i.defaultValue)
    calculate()
  }
  by('sample').click()
} else {
  let version=0
  const inputs=[...document.querySelectorAll('input')]
  const fixtures=duplicate?[repeated]:examples
  fixtures.forEach((s,i)=>download(i?'Ledger CSV':'Bank CSV',i?'ledger':'statement',s,by('templates')))
  inputs.forEach(i=>i.onchange=()=>{
    ++version
    clear()
    element('p','Choose '+(duplicate?'your statement':'both files')+', then select “'+by('run').textContent+'”.')
  })
  by('sample').onclick=()=>{
    ++version
    clear()
    inputs.forEach(i=>i.value='')
    describe(check(...fixtures),true)
  }
  by('run').onclick=async()=>{
    const token=++version
    clear()
    try {
      const data=await Promise.all(inputs.map(async i=>{
        const file=i.files[0]
        if(!file) throw Error(duplicate?'Choose a statement first.':'Choose both files first.')
        if(file.size>cap) throw Error('Choose files up to 500 KB each.')
        try { return new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()) }
        catch { throw Error('Could not read this file. Use UTF-8 text.') }
      }))
      if(token===version) describe(check(...data),false)
    } catch(e) {if(token===version) by('error').textContent=e.message}
  }
  by('sample').click()
}
