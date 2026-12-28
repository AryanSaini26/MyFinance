import { chromium } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const base='http://127.0.0.1:3030'
const pass=process.env.GF_SECURITY_ADMIN_PASSWORD
const auth='Basic '+Buffer.from('admin:'+pass).toString('base64')
async function api(path, body){
  const result=await fetch(base+'/api/'+path,{method:body?'POST':'GET',headers:{Authorization:auth,'Content-Type':'application/json'},body:body&&JSON.stringify(body)})
  if(!result.ok)throw Error(path+' '+result.status+' '+(await result.text()).slice(0,300))
  return result.json()
}
const uid='ledger-tempo'
await api('datasources',{uid,type:'tempo',name:'Sync replay',access:'proxy',url:'http://tempo:3200'})
const dashboard=JSON.parse(readFileSync('observability/sync.json','utf8').replaceAll('${DS_TEMPO}',uid))
delete dashboard.__inputs
const saved=await api('dashboards/db',{dashboard,overwrite:true})
const actual=(await api('dashboards/uid/'+saved.uid)).dashboard
assert.deepEqual(actual.panels.map(p=>p.id).sort(),[1,2,3,4])
const evidence=[]
const proxy='datasources/proxy/uid/'+uid+'/api/'
for (const panel of actual.panels){
 const target=panel.targets[0]
 assert.equal(target.datasource.uid,uid)
 const params=new URLSearchParams({q:target.query,limit:'50'})
 let matches=[]
 for(let i=0;i<30;i++){
   matches=(await api(proxy+'search?'+params)).traces||[]
   if(matches.length)break
   await new Promise(resolve=>setTimeout(resolve,1500))
 }
 assert.ok(matches.length,panel.title+' had no traces')
 const trace=await api(proxy+'traces/'+matches[0].traceID)
 const spans=(trace.batches||trace.resourceSpans||[]).flatMap(b=>(b.scopeSpans||b.instrumentationLibrarySpans||[]).flatMap(s=>s.spans))
 assert.ok(spans.some(s=>s.name==='myfinance.sync'))
 const byName=name=>spans.find(s=>s.name===name)
 if(panel.id===1)assert.ok(spans.some(s=>[2,'STATUS_CODE_ERROR'].includes(s.status?.code)))
 if(panel.id===2){
   const s=byName('sync.provider')
   assert.ok(BigInt(s.endTimeUnixNano)-BigInt(s.startTimeUnixNano)>2000000000n)
 }
 if(panel.id===3)assert.ok(byName('sync.publish'))
 if(panel.id===4)assert.ok(byName('sync.claim'))
 // The wall clock for admission includes pool and SQL waits, but must
 // exclude the subsequent provider request and publication on this trace.
 const claim=byName('sync.claim')
 const provider=byName('sync.provider')
 if(provider){
   assert.ok(claim,'missing admission span')
   assert.ok(BigInt(claim.endTimeUnixNano)<=BigInt(provider.startTimeUnixNano),
     'claim includes provider time')
   assert.ok(![2,'STATUS_CODE_ERROR'].includes(claim.status?.code),
     'successful admission attributed a later failure to the database')
 }
 const publication=byName('sync.publish')
 if(publication)assert.ok(provider && BigInt(provider.endTimeUnixNano)<=BigInt(publication.startTimeUnixNano))
 evidence.push({panel:panel.title,returned:matches.length,spans:spans.map(s=>s.name)})
 console.log('LIVE',JSON.stringify(evidence.at(-1)))
}
const browser=await chromium.launch()
try{
 const page=await browser.newPage({viewport:{width:1440,height:1800}})
 const login=await page.request.post(base+'/login',{data:{user:'admin',password:pass}})
 assert.ok(login.ok())
 await page.goto(base+saved.url)
 for(const panel of actual.panels)await page.getByText(panel.title,{exact:true}).first().waitFor({timeout:60000})
 await page.getByText('myfinance.sync',{exact:false}).first().waitFor({timeout:45000})
 await page.screenshot({path:'grafana.png',fullPage:true})
 console.log('DASHBOARD visible in Chromium')
 writeFileSync('live.json',JSON.stringify(evidence,null,2))
}finally{await browser.close()}
