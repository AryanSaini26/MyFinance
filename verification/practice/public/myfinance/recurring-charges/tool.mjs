import {scan,report,example} from './scan.mjs'
import {cap} from '../bank-file.mjs'
const by=id=>document.getElementById(id)
const input=by('statement'), out=by('output')
const urls=[]
let revision=0
function reset(){
  for(const url of urls) URL.revokeObjectURL(url)
  urls.length=0
  by('error').textContent=''
  out.replaceChildren()
  return ++revision
}
function add(parent,tag,text){
  const el=document.createElement(tag)
  el.textContent=text
  parent.append(el)
  return el
}
function download(link,data){
  link.href=URL.createObjectURL(new Blob([data],{type:'text/csv;charset=utf-8'}))
  urls.push(link.href)
}
function show(text,sample=false){
  render(scan(text),sample,false)
}
function render(result,sample,increases){
  const {unit,excluded}=result
  const higher=result.results.filter(r=>r.delta>0)
  const results=increases?higher:result.results
  const money=n=>(n/100).toFixed(2)
  const hero=add(out,'article','')
  add(hero,'small',(sample?'Fictional example':'Your file')+' · '+unit)
  add(hero,'strong',results.length===1?'1 monthly pattern':results.length+' monthly patterns')
  const lower=result.results.filter(r=>r.delta<0)
  const noun=n=>n===1?'charge':'charges'
  add(hero,'p',!results.length?'No match under the three-month rule.':
    higher.length+' '+noun(higher.length)+' went up and '+lower.length+' went down since the previous month.')
  if(higher.length && higher.length<result.results.length){
    const toggle=add(out,'button',increases?'Show all monthly patterns':'Show only price increases')
    toggle.className='secondary'
    toggle.id='increases'
    toggle.onclick=()=>{
      reset()
      render(result,sample,!increases)
      by('increases').focus()
    }
  }
  add(out,'p',excluded+(excluded===1?' row':' rows')+' excluded before grouping. Only posted debits with a merchant label are considered. Recognized transfers are skipped.')
  if(!results.length)return
  for(const [i,{history,delta}] of results.slice(0,12).entries()){
    const latest=history[0]
    const detail=add(out,'details','')
    add(detail,'summary','Group '+(i+1)+' · '+money(latest.cents)+' · '+(delta===0?'unchanged':(delta>0?'up ':'down ')+money(Math.abs(delta))))
    add(detail,'p',history.length+' consecutive months ending '+latest.day+'. Change compares the last two charges. Check these lines in your original CSV.')
    const table=add(detail,'table','')
    for(const [j,row] of [['Line','Date',unit],...history.map(r=>[r.line,r.day,money(r.cents)])].entries()){
      const tr=table.insertRow()
      for(const v of row)add(tr,j?'td':'th',v)
    }
    detail.open=i===0
  }
  if(results.length>12)add(out,'p','Showing the first 12 groups by size of the latest change. The CSV includes every match.')
  const a=add(out,'a',increases?'Download price increases (CSV)':'Download all recurring charges (CSV)')
  a.download='monthly-charges.csv'
  download(a,report({results,unit}))
  add(out,'p','Keep this report private. It includes dates and amounts but leaves out merchant and account names.')
}
by('template').href='data:text/csv;charset=utf-8,'+encodeURIComponent(example)
input.onchange=reset
by('run').onclick=async()=>{
  const id=reset()
  try{
    const file=input.files[0]
    if(!file||file.size>cap)throw Error('Choose one bank CSV up to 500 KB.')
    const text=await file.text()
    if(id===revision)show(text)
  }catch(e){if(id===revision)by('error').textContent=e.message}
}
by('sample').onclick=()=>{input.value='';reset();show(example,true)}
window.addEventListener('pagehide',()=>{input.value='';reset()})
window.addEventListener('pageshow',e=>{if(e.persisted)by('sample').click()})
by('sample').click()
