import {compare,lineReport} from './compare.mjs?v=96ee142215dc'
const el=id=>document.getElementById(id)
const a=el('earlier'),b=el('later'),out=el('output')
function add(target,tag,value=''){
  const item=document.createElement(tag)
  item.textContent=value
  target.append(item)
  return item
}
let reportUrl
function reset(){
  if(reportUrl) URL.revokeObjectURL(reportUrl)
  reportUrl=undefined
  out.replaceChildren()
  el('error').textContent=''
}
function run(){
  reset()
  try{
    const result=compare(a.value,b.value)
    const {shared}=result
    const hero=add(out,'article')
    add(hero,'small',a.value===a.defaultValue&&b.value===b.defaultValue?'Fictional example':'Your lists')
    add(hero,'strong',shared.length+(shared.length===1?' shared ID':' shared IDs'))
    add(hero,'p',shared.length?'Review the matching lines before importing. One ID can appear several times.':'No exact matches. Check whether both exports use stable IDs from the same source.')
    const table=add(out,'table')
    function row(table,values,header=false){
      const r=table.insertRow()
      for(const v of values) add(r,header?'th':'td',v)
    }
    row(table,['Summary','Earlier','Later'],true)
    row(table,['Nonblank lines',result.a.count,result.b.count])
    row(table,['IDs only here',result.a.only,result.b.only])
    row(table,['Extra copies within list',result.a.extra,result.b.extra])
    if(shared.length){
      add(out,'h2','Where the IDs match')
      const hits=add(out,'table')
      row(hits,['Earlier lines','Later lines'],true)
      for(const pair of shared.slice(0,10)) row(hits,pair.map(ns=>ns.slice(0,6).join(', ')+(ns.length>6?' …':'')))
      add(out,'p','Preview shows up to 10 matches and 6 lines per cell. Line numbers start at 1 and include blank lines.')
      reportUrl=URL.createObjectURL(new Blob([lineReport(result)],{type:'text/csv;charset=utf-8'}))
      const link=add(out,'a','Download all matching lines (CSV)')
      link.href=reportUrl
      link.download='matching-lines.csv'
      add(out,'p','Rows in the same group share an ID. The file contains only group numbers, export labels and line numbers.')
    }
    if(result.a.extra || result.b.extra) add(out,'p','Some IDs repeat within a single list. Check whether your bank reuses IDs or issued a correction.')
  }catch(e){el('error').textContent=e.message}
}
el('run').onclick=run
a.oninput=b.oninput=reset
el('clear').onclick=()=>{
  a.value=b.value=''
  reset()
  a.focus()
}
el('example').onclick=()=>{
  a.value=a.defaultValue
  b.value=b.defaultValue
  run()
}
window.addEventListener('pagehide',()=>{a.value=b.value='';reset()})
window.addEventListener('pageshow',event=>{if(event.persisted)el('example').click()})
el('example').click()
