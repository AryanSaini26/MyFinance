import {diagnose,example,report} from './balance.mjs'
import {cap} from '../bank-file.mjs'
const by=id=>document.getElementById(id)
const out=by('output'),file=by('file'),a=by('opening'),b=by('closing')
let revision=0,url,usingExample=false
const money=c=>(c/100).toFixed(2)
function add(tag,text,parent=out){
  const node=document.createElement(tag)
  node.textContent=text
  parent.append(node)
  return node
}
function reset(){
  if(url)URL.revokeObjectURL(url)
  url=undefined
  out.replaceChildren()
  by('error').textContent=''
  return ++revision
}
function table(headers,rows){
  const t=add('table','')
  for(const [i,cells] of [headers,...rows.slice(0,8)].entries()){
    const tr=t.insertRow()
    for(const cell of cells)add(i?'td':'th',cell,tr)
  }
  if(rows.length>8)add('p','Showing 8 of '+rows.length+'. Download the full list below.')
}
function display(r,sample){
  const hero=add('article','')
  const gap=r.gaps[0],d=r.difference
  add('small',(sample?'Fictional example':'Your CSV')+' · '+r.unit,hero)
  add('strong',gap?'First gap at line '+gap.line:d?'Closing balance is off by '+money(Math.abs(d)):d===0?'Closing total matches':'Checked balances match',hero)
  if(gap)add('p','Calculated '+money(gap.expected)+', statement '+money(gap.actual)+'. Check '+(gap.from?'the entries after line '+gap.from:'from the opening balance')+' through line '+gap.line+'.',hero)
  else add('p',r.count+' posted · '+r.pending+' pending excluded',hero)
  if(!r.ordered)add('p','Running checks unavailable. Dates are mixed or all on one day. No rows were reordered.')
  const totals=[['Net posted change',money(r.net)],['Running balances checked',r.checked+' of '+r.count],['Running gaps',r.gaps.length],['Pending excluded',r.pending]]
  if(d!==null){
    totals.push(['Calculated closing balance',money(r.computed)],['Calculated minus stated',money(d)])
  }else add('p','Closing total unverified. Enter both balances to compare it.')
  table(['Check',r.unit+' / count'],totals)
  if(r.candidates.length){
    add('h2','Lines that could explain the closing gap')
    add('p','A sign reversal changes a total by twice the transaction amount. An extra entry changes it by that amount. Check the original record before acting.')
    table(['Line','Amount','Reason'],r.candidates.map(c=>[c.line,money(c.amount),c.why]))
  }else if(d)add('p','No single posted entry matches the extra-entry or reversed-sign check. Look for missing entries or a wrong starting balance.')
  if(r.repeats.length){
    add('h2','Same date and amount')
    add('p','These can be separate purchases. Both copies count in the total.')
    table(['CSV lines','Entries'],r.repeats.map(lines=>[lines.slice(0,6).join(', ')+(lines.length>6?' …':''),lines.length]))
  }
  if(r.gaps.length||r.candidates.length||r.repeats.length||d){
    const link=add('a','Download review CSV')
    link.download='balance-review.csv'
    link.href=url=URL.createObjectURL(new Blob([report(r)],{type:'text/csv;charset=utf-8'}))
    add('p','The report includes line numbers and amounts. Keep it private.')
  }
}
async function run(){
  const token=reset(),f=file.files[0]
  try{
    if(!f&&!usingExample)throw Error('Choose a CSV or load the example.')
    if(f?.size>cap)throw Error('Choose a CSV up to 500 KB.')
    const raw=f?await f.text():example
    if(token===revision)display(diagnose(raw,a.value,b.value),!f)
  }catch(e){if(token===revision)by('error').textContent=e.message}
}
function clear(){
  reset()
  file.value=a.value=b.value=''
  usingExample=false
  by('mode').textContent='Your file · balances optional with running balances'
}
file.onchange=()=>{
  if(usingExample)a.value=b.value=''
  usingExample=false
  by('mode').textContent='Your file · check both balances before running'
  reset()
}
a.oninput=b.oninput=reset
by('clear').onclick=clear
by('run').onclick=run
by('sample').onclick=()=>{
  clear()
  usingExample=true
  by('mode').textContent='Fictional CSV loaded · choosing a file clears example balances'
  a.value='1000.00'
  b.value='1417.50'
  run()
}
by('template').href='data:text/csv;charset=utf-8,'+encodeURIComponent(example)
window.addEventListener('pagehide',clear)
window.addEventListener('pageshow',e=>{if(e.persisted)by('sample').click()})
by('sample').click()
