// Compare literal IDs as strings. Never coerce numeric IDs or include them in the result.
function index(text){
  if(text.length>500000) throw Error('Use fewer than 500,000 characters per list.')
  const map=new Map()
  let count=0
  for(const [i,raw] of text.split(/\r\n?|\n/).entries()){
    const id=raw.trim()
    if(!id) continue
    if(++count>10000) throw Error('Use up to 10,000 IDs per list.')
    if(id.length>256||/[,;\t\x00-\x1f]/.test(id)||/^(?:fitid|transaction[ _-]?id|id|n\/a|null|unknown|none|redacted|[-*]+)$/i.test(id))
      throw Error('Paste one complete ID per line, without a heading, placeholders or other columns.')
    if(!map.has(id)) map.set(id,[])
    map.get(id).push(i+1)
  }
  if(!count) throw Error('Enter an ID in each list.')
  return {map,count}
}
export function compare(a,b){
  const left=index(a),right=index(b)
  const shared=[]
  for (const [id,lines] of left.map) {
    const other=right.map.get(id)
    if(other) shared.push([lines,other])
  }
  const stats=({map,count})=>({count,only:map.size-shared.length,extra:count-map.size})
  return {a:stats(left),b:stats(right),shared}
}

// One line per occurrence keeps repeated IDs from multiplying the output.
export function lineReport({shared}){
  const rows=['match_group,export,source_line']
  shared.forEach(([a,b],i)=>{
    for (const n of a) rows.push([i+1,'earlier',n].join(','))
    for (const n of b) rows.push([i+1,'later',n].join(','))
  })
  return rows.join('\r\n')+'\r\n'
}
