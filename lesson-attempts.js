// Compact snapshots of compatible HTML quizzes. No question text or answer keys
// are duplicated in progress storage; the immutable lesson path identifies the file.
export function validQuizState(value){
  if(!value||!Array.isArray(value.order)||!Array.isArray(value.answers))return false;
  const n=value.order.length;
  if(!n||n>2000||value.answers.length!==n)return false;
  const seen=new Set();
  for(let i=0;i<n;i++){
    const entry=value.order[i];
    if(!Array.isArray(entry)||entry.length!==2)return false;
    const [q,opts]=entry;
    if(!Number.isInteger(q)||q<0||q>=n||seen.has(q)||!Array.isArray(opts)||opts.length<2||opts.length>8||new Set(opts).size!==opts.length||opts.some(x=>!Number.isInteger(x)||x<0||x>=opts.length))return false;
    seen.add(q);
    const a=value.answers[i];
    if(a!==null&&(!Number.isInteger(a)||a<0||a>=opts.length))return false;
  }
  return Number.isInteger(value.last)&&value.last>=-1&&value.last<n;
}
export function attemptCounts(a){
  if(!validQuizState(a?.state))return null;
  return {answered:a.state.answers.filter(x=>x!==null).length,total:a.state.order.length};
}
export function mergeAttempts(...sets){
  const out={};
  for(const set of sets)for(const [id,a] of Object.entries(set||{})){
    if(!a||a.id!==id||typeof a.lessonId!=="string"||typeof a.path!=="string"||!Number.isFinite(a.openedAt)||!Number.isFinite(a.updatedAt))continue;
    if(a.state!==null&&!validQuizState(a.state))continue;
    const old=out[id];
    if(!old){out[id]=a;continue}
    if(old.lessonId!==a.lessonId||old.path!==a.path)continue;
    const newer=a.updatedAt>=old.updatedAt?a:old,older=newer===a?old:a;
    if(!newer.state){out[id]=older.state?older:newer;continue}
    if(!older.state){out[id]=newer;continue}
    // The same attempt may have been resumed on another device. Retain any
    // non-conflicting answers, preferring the latest choice if both answered.
    if(JSON.stringify(newer.state.order)===JSON.stringify(older.state.order)){
      out[id]={...newer,state:{...newer.state,answers:newer.state.answers.map((v,i)=>v===null?older.state.answers[i]:v)}};
    }else out[id]=attemptCounts(newer).answered>=attemptCounts(older).answered?newer:older;
  }
  return out;
}
export function latestIncomplete(attempts,lesson){
  return Object.values(attempts).filter(a=>{
    const c=attemptCounts(a);
    return a.lessonId===lesson.id&&a.path===lesson.path&&c&&c.answered<c.total;
  }).sort((a,b)=>b.updatedAt-a.updatedAt)[0]||null;
}
export function mergeHistory(rows,attempts,library){
  const merged=new Map(rows.map(r=>[r.id,r]));
  const visible=new Set(library.map(l=>l.id));
  for(const a of Object.values(attempts)){
    if(!visible.has(a.lessonId))continue;
    merged.set(a.id,{id:a.id,lesson_id:a.lessonId,opened_at:new Date(a.openedAt).toISOString(),attempt:a});
  }
  return [...merged.values()].sort((a,b)=>Date.parse(b.opened_at)-Date.parse(a.opened_at)).slice(0,50);
}
