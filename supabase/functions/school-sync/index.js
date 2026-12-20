import postgres from 'npm:postgres@3.4.5'
import {unzipSync} from 'npm:fflate@0.8.2'
const sql=postgres(Deno.env.get('SUPABASE_DB_URL'),{prepare:false,max:1,idle_timeout:5})
const source='https://docs.google.com/spreadsheets/d/1PQb_ChHENQu4dmHzsiGkwoq8WciOf3XazkYYiwn915c/export?format=xlsx'
const github='https://raw.githubusercontent.com/LiuYeng0905/ontap/main/timetable-data.json'
function classes(v){
 return v.match(/DS(?:CĐ)?\s*25\.((?:\d{2}\.?)+)A/i)?.[1].match(/\d{2}/g)||null
}

// Google exports standard OpenXML. Read only workbook metadata, shared strings,
// worksheet cell values and merged ranges; do not instantiate Excel style objects.
const utf8=new TextDecoder()
function xmlText(s=''){return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,(_,a)=>a[0]==='#'?String.fromCodePoint(a[1].toLowerCase()==='x'?parseInt(a.slice(2),16):parseInt(a.slice(1),10)):({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"})[a.toLowerCase()])}
function attr(s,k){const safe=k.replace(/[.*+?^$(){}|[\]\\]/g,'\\function parse(book){');const m=s.match(new RegExp('(?:^|\\s)'+safe+'\\s*=\\s*(?:"([^"]*)"|\\x27([^\\x27]*)\\x27)'));return m?xmlText(m[1]??m[2]):''}
function rich(s){return [...s.replace(/<rPh\b[^>]*>[\s\S]*?<\/rPh>/g,'').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m=>xmlText(m[1])).join('')}
function address(s){const m=s.match(/^\$?([A-Z]+)\$?(\d+)$/i);if(!m)return null;let col=0;for(const c of m[1].toUpperCase())col=col*26+c.charCodeAt(0)-64;return [+m[2],col]}
function loadValues(raw){
 let budget=0
 const files=unzipSync(new Uint8Array(raw),{filter:f=>{
  const wanted=/^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(f.name)
  if(wanted){budget+=f.originalSize;if(budget>64*1024*1024)throw Error('Workbook too large')}
  return wanted
 }})
 const xml=n=>files[n]?utf8.decode(files[n]):''
 const wb=xml('xl/workbook.xml'),rels=xml('xl/_rels/workbook.xml.rels')
 if(!wb||!rels)throw Error('Missing workbook metadata')
 const paths=new Map([...rels.matchAll(/<Relationship\b([^>]*)\/?>/g)].map(m=>{let target=attr(m[1],'Target');return [attr(m[1],'Id'),target.startsWith('/')?target.slice(1):'xl/'+target.replace(/^\.\//,'')]}))
 const shared=[...xml('xl/sharedStrings.xml').matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map(m=>rich(m[1]))
 const worksheets=[]
 for(const m of wb.matchAll(/<sheet\b([^>]*)\/?>/g)){
  const path=paths.get(attr(m[1],'r:id')),sheet=xml(path)
  if(!sheet)continue
  const values=new Map(),rows=new Set()
  for(const c of sheet.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)){
   const ref=address(attr(c[1],'r'));if(!ref||ref[1]>13)continue
   const [row,col]=ref;if(row!==5&&row<9)continue
   const body=c[2]||'',kind=attr(c[1],'t'),v=body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1]
   let value=kind==='inlineStr'?rich(body):kind==='s'&&v!==undefined?shared[Number(v)]??'':v===undefined?'':kind==='b'?(v==='1'?'true':'false'):xmlText(v)
   if(value!==''){values.set(row*16+col,value);rows.add(row)}
  }
  const title=values.get(5*16+1)||''
  if(!/\d{1,2}\/\d{1,2}\/\d{4}/.test(title))continue
  const merge=new Map()
  const maxRow=Math.max(5,...rows)
  for(const m of sheet.matchAll(/<mergeCell\b([^>]*)\/?>/g)){
   const [a,b]=attr(m[1],'ref').split(':').map(address)
   if(!a||!b||a[1]>13)continue
   for(let r=a[0];r<=Math.min(b[0],maxRow);r++)for(let c=a[1];c<=Math.min(b[1],13);c++)if(r!==a[0]||c!==a[1])merge.set(r*16+c,r===a[0]?a[0]*16+a[1]:a[0]*16+a[1])
  }
  const cached=new Map()
  function cell(r,c){const k=r*16+c;if(cached.has(k))return cached.get(k);const master=merge.get(k),o={text:values.get(master??k)||'',type:master===undefined?0:1};cached.set(k,o);o.master=master===undefined?o:cell(Math.floor(master/16),master%16);return o}
  worksheets.push({getCell:()=>({text:title}),eachRow:fn=>{for(const r of [...rows].sort((a,b)=>a-b))fn({getCell:c=>cell(r,c)},r)}})
 }
 return {worksheets}
}

function parse(book){
 const weeks=new Map()
 for(const sheet of book.worksheets){
  const title=sheet.getCell('A5').text
  const dates=[...title.matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{4})/g)].map(m=>new Date(Date.UTC(+m[3],+m[2]-1,+m[1])).toISOString().slice(0,10))
  if(dates.length!==2||dates[0]<'2026-08-01')continue
  const [start,end]=dates,entries=[],holidays=[]
  let group,session,overrides={},last={}
  sheet.eachRow((row,n)=>{
   if(n<9)return
   function read(i){const c=row.getCell(i);return c.type===1?'':c.text.trim()}
   const a=read(1),g=classes(a),time=a.match(/^(\d{1,2})h/i)
   if(g){group=g;session=null;overrides={};last={}}
   if(time){last={};session=+time[1]<12?'Sáng':+time[1]<18?'Chiều':'Tối'}
   for(let day=0;day<6;day++){
    const v=read(2+day*2),room=read(3+day*2),c=classes(v)
    if(c){overrides[day]=c;delete last[day];continue}
    const label=v.replace(/\s+/g,' ')
    if(group&&session&&/^NGHỈ (?:LỄ|TẾT|BÙ|GIỖ|QUỐC KHÁNH|NGÀY LỄ)(?: |$|:)/iu.test(label)){
     const startCell=row.getCell(2+day*2)
     for(let d=day;d<6&&row.getCell(2+d*2).master===startCell;d++){
      const ids=overrides[d]||overrides[day]||group
      holidays.push({day:d,session,subject:label,classes:ids})
      delete last[d]
     }
     delete overrides[day]
     continue
    }
    const marker=x=>/^\(?\s*\*\s*\)?$/.test(x)
    const prev=last[day]
    if(prev&&(marker(v)||marker(room)||/^SG:.*\*/i.test(v)))prev.final=true
    const sg=v.match(/^SG\s*:\s*(\d+)\s*\/\s*(\d+)/i)
    if(sg){if(prev)prev.periods=sg[1]+'/'+sg[2];continue}
    if(!v||!room||marker(room)||marker(v)||!group||!session||/^(SG:|KHOA )/.test(v))continue
    const th=/^TH\s*\//i.test(v)
    last[day]={day,session,subject:v.replace(/^TH\s*\/\s*/i,''),room,th,classes:overrides[day]||group}
    delete overrides[day];entries.push(last[day])
   }
  })
  if(entries.length||holidays.length)weeks.set(start,{start,end,title,entries,holidays})
 }
 return [...weeks.values()].sort((a,b)=>a.start.localeCompare(b.start))
}
function stable(v){return !v||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(stable).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}'}
function snapshot(weeks,cutoff){
 const result={}
 for(const w of weeks)for(const e of w.entries){
  if(!e.classes.includes('02'))continue
  const date=new Date(Date.parse(w.start)+e.day*86400000).toISOString().slice(0,10)
  if(date<cutoff)continue
  const k=date+'|'+e.session
  ;(result[k]??=[]).push(e.subject+' · '+(e.room==='ONL'?'Online':e.room)+(e.th?' · TH':''))
  result[k].sort()
 }
 return result
}
async function download(url){
 const r=await fetch(url,{signal:AbortSignal.timeout(18000)})
 if(!r.ok)throw Error('Download '+r.status)
 return r
}
Deno.serve(async req=>{
 const key=req.headers.get('x-sync-token')
 if(req.method!=='POST'||!key||key.length!==72)return new Response(null,{status:403})
 try{
  const [state]=await sql`select data from hoho_tkb.state where id=1 and token=${key}`
  if(!state)return new Response(null,{status:403})
  const updated=new Date().toISOString()
  const old=state.data||await (await download(github+'?t='+Date.now())).json()
  const raw=await (await download(source+'&t='+Date.now())).arrayBuffer()
  const book=loadValues(raw)
  const weeks=parse(book),today=new Date(Date.now()+25200000).toISOString().slice(0,10)
  if(!weeks.length||old.weeks.some(w=>w.end>=today&&!weeks.some(x=>x.start===w.start)))throw Error('Missing weeks')
  const a=snapshot(old.weeks,today),b=snapshot(weeks,today)
  if(!Object.keys(b).length&&Object.keys(a).length)throw Error('Empty class')
  const changes=[...new Set([...Object.keys(a),...Object.keys(b)])].sort().filter(k=>JSON.stringify(a[k])!==JSON.stringify(b[k])).map(k=>({k,before:a[k]||[],after:b[k]||[]}))
  const data={updated,weeks,changes:[...(changes.length?[{at:updated,changes}]:[]),...(old.changes||[])].slice(0,20)}
  const dry=(await req.json().catch(()=>({}))).dryRun===true
  if(dry)return Response.json({weeks:weeks.length,previousWeeks:old.weeks.length,entries:weeks.reduce((n,w)=>n+w.entries.length,0),previousEntries:old.weeks.reduce((n,w)=>n+w.entries.length,0),changes:changes.length,changedWeeks:weeks.filter(w=>{const prior=old.weeks.find(x=>x.start===w.start);return !prior||stable(prior.entries)!==stable(w.entries)||stable(prior.holidays||[])!==stable(w.holidays)}).map(w=>w.start),bytes:raw.byteLength})
  await sql`update hoho_tkb.state set data=${sql.json(data)} where id=1 and (data is null or data->>'updated'<${updated})`
  return Response.json({weeks:weeks.length,changes:changes.length})
 }catch(e){console.error(e.message);return Response.json({error:String(e.message).slice(0,150)},{status:500})}
})
