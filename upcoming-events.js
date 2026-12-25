const vnDay=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Ho_Chi_Minh"}).format(new Date());
const dayAdd=(d,n)=>{const x=new Date(d+"T00:00:00Z");x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
const dayDiff=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const norm=v=>String(v||"").toLocaleLowerCase("vi").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/g,"d").replace(/[^a-z0-9]+/g," ").trim();
export const SCHEDULE_REFRESH_MS=300000;
export const CLASS_CODE="02";
export const scheduleTable=kind=>kind==="test"?"study_test_schedule":"study_exam_schedule";
export const isExam=e=>/(^|[\s/(:-])thi(?=$|[\s/):.-])/iu.test(e.subject||"");
export function scheduleSubjectName(value,subjects=[]){const raw=String(value||"").trim().replace(/\s+/g," ");const match=subjects.find(x=>norm(x.title)===norm(raw));if(match)return match.title;if(raw===raw.toLocaleUpperCase("vi")){const lower=raw.toLocaleLowerCase("vi");return lower.charAt(0).toLocaleUpperCase("vi")+lower.slice(1)}return raw}
export function extractTimetableExams(data,subjects=[]){
 if(!Array.isArray(data?.weeks))throw Error("Invalid timetable");
 return data.weeks.flatMap(w=>(w.entries||[]).filter(e=>e.classes?.includes(CLASS_CODE)&&isExam(e)).map(e=>({title:scheduleSubjectName(e.subject.replace(/^THI\s*/iu,"").replace(/^(?:TH|LT)\s*\/\s*/iu,"").replace(/^KẾT THÚC MÔN\s*/iu,"").trim()||e.subject,subjects),format:/^THI\s+TH\s*\//iu.test(e.subject)?"practice":/^THI\s+LT\s*\//iu.test(e.subject)?"theory":e.th?"practice":"theory",date:dayAdd(w.start,e.day),kind:"official",session:e.session,room:e.room})));
}
export function combineUpcoming(official,manual){
 const now=vnDay(),key=e=>[norm(e.title),e.date,e.kind==="test"?"test":"exam",e.format||"unspecified",e.session||""].join("|");
 const seen=new Set(),unique=official.filter(e=>{const k=key(e);if(seen.has(k))return false;seen.add(k);return true});
 const extra=manual.filter(r=>r.kind==="test"||!unique.some(e=>e.date===r.date&&norm(e.title)===norm(r.title)&&(r.format==="unspecified"||!r.format||r.format===e.format)));
 return [...unique,...extra].filter(r=>r.date>=now).sort((a,b)=>a.date.localeCompare(b.date)||Number(b.kind==="official")-Number(a.kind==="official")||["Sáng","Chiều","Tối"].indexOf(a.session)-["Sáng","Chiều","Tối"].indexOf(b.session)||String(a.format).localeCompare(String(b.format))).map(r=>({...r,days:dayDiff(now,r.date)}));
}
export async function fetchScheduleRows(db,{upcomingOnly=false}={}){
 const [exam,test]=await Promise.all(["exam","test"].map(kind=>{let q=db.from(scheduleTable(kind)).select("subject_id,exam_date,start_date,session,format,study_subjects(title)");if(upcomingOnly)q=q.gte("exam_date",vnDay());return q.order("exam_date").order("format")}));
 return {exam,test};
}
export function manualEvents(result,subjects=[]){
 return ["exam","test"].flatMap(kind=>(result[kind]?.data||[]).map(r=>({title:r.study_subjects?.title||subjects.find(x=>x.id===r.subject_id)?.title,date:r.exam_date,kind,session:r.session,format:r.format}))).filter(r=>r.title);
}
const SNAPSHOT_KEY="hoho-tkb-cache-v4",FETCH_KEY="hoho-tkb-fetch-v4",URL="https://raw.githubusercontent.com/LiuYeng0905/ontap/main/timetable-data.json";
let snapshotPending=null;
function readSnapshot(){try{const data=JSON.parse(localStorage.getItem(SNAPSHOT_KEY)||"null");return data?.weeks?.length?data:null}catch{return null}}
function staleSnapshot(data){
 const at=Date.parse(data?.updated)
 return !Number.isFinite(at)||Date.now()-at>75*60000
}
async function getSchedule(url,options={}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000)
 try{
  const response=await fetch(url,{...options,cache:'no-store',signal:controller.signal})
  if(!response.ok)throw Error('Schedule unavailable')
  const d=await response.json()
  if(!Number.isFinite(Date.parse(d?.updated))||!Array.isArray(d.weeks)||!d.weeks.length||!d.weeks.every(w=>Array.isArray(w.entries)&&w.start&&w.end))throw Error('Invalid data')
  return d
 }finally{clearTimeout(timer)}
}
export async function loadSchoolSnapshot({force=false}={}){
 if(snapshotPending)return snapshotPending
 const cached=readSnapshot()
 let age=Infinity
 try{age=Date.now()-Number(localStorage.getItem(FETCH_KEY))}catch{}
 if(!force&&cached&&!staleSnapshot(cached)&&age>=0&&age<SCHEDULE_REFRESH_MS)return {data:cached,stale:false,offline:false}
 snapshotPending=(async()=>{
  const cfg=window.STUDY_CONFIG
  let live=null,backup=null
  if(cfg?.url&&cfg.key)live=await getSchedule(cfg.url+'/rest/v1/rpc/hoho_school_schedule',{method:'POST',headers:{apikey:cfg.key,'Content-Type':'application/json'},body:'{}'}).catch(()=>null)
  if(force||staleSnapshot(live))backup=await getSchedule(URL+'?v='+Date.now()).catch(()=>null)
  const candidates=[live,backup,readSnapshot(),cached].filter(d=>d&&Number.isFinite(Date.parse(d.updated))).sort((a,b)=>Date.parse(b.updated)-Date.parse(a.updated))
  const data=candidates[0]||null
  // GitHub JSON is the canonical output synced from the school's spreadsheet.
  // Prefer its version of a week over stale copies in Supabase/local cache.
  if(data){
   if(backup?.weeks?.length){
    const merged=new Map((data.weeks||[]).map(w=>[w.start,w]))
    for(const week of backup.weeks)merged.set(week.start,week)
    for(const source of candidates.slice(1))for(const week of source.weeks||[])if(!merged.has(week.start))merged.set(week.start,week)
    data.weeks=[...merged.values()].sort((a,b)=>a.start.localeCompare(b.start))
    data.updated=backup.updated
   }else{
    const known=new Set((data.weeks||[]).map(w=>w.start))
    for(const source of candidates.slice(1))for(const week of source.weeks||[])if(!known.has(week.start)){
     data.weeks.push(week);known.add(week.start)
    }
    data.weeks.sort((a,b)=>a.start.localeCompare(b.start))
   }
  }
  const offline=!live&&!backup
  if(data&&!offline)try{localStorage.setItem(SNAPSHOT_KEY,JSON.stringify(data));localStorage.setItem(FETCH_KEY,String(Date.now()))}catch{}
  return {data,stale:staleSnapshot(data),offline}
 })()
 try{return await snapshotPending}finally{snapshotPending=null}
}
export function appendUpcoming(card,upcoming,{subjects=[],stale=false}={}){for(const nextExam of upcoming){const test=nextExam.kind==="test";const row=el("div",undefined,"upcoming-event "+(test?"is-test":"is-exam"));const info=el("div",undefined,"upcoming-info");const title=el("div",undefined,"upcoming-title");const name=el("strong",scheduleSubjectName(nextExam.title,subjects));const type=el("span",(test?"Kiểm tra":"Thi")+(nextExam.format==="theory"?" LT":nextExam.format==="practice"?" TH":""),"upcoming-badge");title.append(name,type);const meta=el("small",nextExam.date.split("-").reverse().join("/")+(nextExam.session?" · "+nextExam.session:"")+(nextExam.room?" · "+nextExam.room:""),"upcoming-meta");info.append(title,meta);const count=el("div",undefined,"upcoming-count");const number=el("b",nextExam.days===0?"Hôm nay":String(nextExam.days));if(nextExam.days===0)number.classList.add("is-today");count.append(number);if(nextExam.days>0)count.append(el("small","ngày nữa"));row.append(info,count);card.append(row)}}
