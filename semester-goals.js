// Private, self-entered semester plans; calculation follows the supplied grade workbook.
export const SCORE_FIELDS=[
 ["hs1_1","HS1 · Lần 1",1],["hs1_2","HS1 · Lần 2",1],
 ["hs2_1","HS2 · Lần 1",2],["hs2_2","HS2 · Lần 2",2],["hs2_3","HS2 · Lần 3",2],
 ["lt","Thi LT",0],["th","Thi TH",0]
];
const seed=[["Vi sinh - Ký sinh trùng",1],["Tâm lý",2],["Dược liệu",4],["Tin học",3],["Nghiên cứu khoa học",2],["Hóa dược",4],["Bào chế",5]];
const round=(n,d=1)=>Math.round((n+1e-9)*10**d)/10**d;
const validScore=n=>typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=10;
export function parseScore(s){
 const t=String(s).trim().replace(",",".");
 if(!t)return null;
 if(!/^\d{1,2}(?:\.\d{0,2})?$/.test(t)||!validScore(Number(t)))return undefined;
 return Number(t);
}
const numberOrNull=n=>validScore(n)?n:null;
export function makeSubject(id,name,credits=1){return {id,name,credits,actual:{},forecast:{},examMode:"equal"}}
export function defaultSemester(){return {id:"hk3",title:"Học kỳ 3",target:null,updatedAt:0,subjects:seed.map(([n,c],i)=>makeSubject("hk3-"+(i+1),n,c))}}
export function newSemester(id,title){return {id,title,target:null,updatedAt:0,subjects:[]}}
export function subjectResult(subject,projected=false){
 const get=k=>numberOrNull(subject.actual?.[k])??(projected?numberOrNull(subject.forecast?.[k]):null);
 let sum=0,weight=0;
 for(const [key,,w] of SCORE_FIELDS){const n=get(key);if(w&&n!==null){sum+=n*w;weight+=w}}
 const tbkt=weight?round(sum/weight):null,lt=get("lt"),th=get("th");
 let exam=null;
 if(lt!==null&&th!==null)exam=(lt+th)/2;
 else exam=lt??th;
 const hp=tbkt===null||exam===null?null:round((tbkt*2+exam*3)/5);
 return {tbkt,exam:exam===null?null:round(exam),hp};
}
export function semesterResult(plan,projected=false){
 let totalCredits=0,coveredCredits=0,weighted=0,coveredSubjects=0;
 for(const s of plan.subjects){
  const c=s.credits,grade=subjectResult(s,projected).hp;
  if(!Number.isFinite(c)||c<=0)continue;
  totalCredits+=c;
  if(grade!==null){coveredCredits+=c;coveredSubjects++;weighted+=grade*c}
 }
 return {average:coveredCredits?round(weighted/coveredCredits,2):null,coveredCredits,totalCredits,coveredSubjects,totalSubjects:plan.subjects.length,weighted};
}
export function goalStatus(plan){
 const result=semesterResult(plan,true),target=numberOrNull(plan.target);
 if(target===null||!result.totalCredits)return {kind:"empty",result};
 const remaining=result.totalCredits-result.coveredCredits;
 if(remaining>0){
  const required=Math.max(0,(target*result.totalCredits-result.weighted)/remaining);
  return {kind:required>10+1e-9?"impossible":"remaining",required:Math.ceil((required-1e-9)*100)/100,result};
 }
 const gap=round(result.average-target,2);
 return {kind:gap>=0?"met":"below",gap,result};
}
// Read-only simulation of missing course totals; never touches actual/forecast.
export function simulateRemaining(plan,anchorId=null,anchorScore=null){
 const g=goalStatus(plan),r=g.result,target=numberOrNull(plan.target);
 const missing=plan.subjects.filter(s=>Number.isFinite(s.credits)&&s.credits>0&&subjectResult(s,true).hp===null);
 const anchor=validScore(anchorScore)?missing.find(s=>s.id===anchorId):null;
 const fixed=anchor?round(anchorScore):null;
 const left=missing.reduce((n,s)=>n+(s===anchor?0:s.credits),0);
 const budget=target===null?0:target*r.totalCredits-r.weighted-(anchor?fixed*anchor.credits:0);
 const need=left?Math.max(0,budget/left):0;
 const suggested=Math.min(10,Math.ceil((need-1e-9)*10)/10);
 const rows=missing.map(s=>({id:s.id,name:s.name,credits:s.credits,score:s===anchor?fixed:Math.max(0,suggested)}));
 const weighted=r.weighted+rows.reduce((n,s)=>n+s.credits*s.score,0);
 const average=r.totalCredits?weighted/r.totalCredits:null;
 return {rows,average,met:target!==null&&average!==null&&round(average,2)+1e-9>=target,target};
}
const validId=id=>typeof id==="string"&&/^[a-zA-Z0-9_-]{1,80}$/.test(id);
function validPlan(id,p){
 if(!validId(id)||!p||p.id!==id||typeof p.title!=="string"||p.title.length>80||!Number.isFinite(p.updatedAt)||p.updatedAt<0||!Array.isArray(p.subjects)||p.subjects.length>60||!(p.target===null||validScore(p.target)))return false;
 const seen=new Set();
 for(const s of p.subjects){
  if(!s||!validId(s.id)||seen.has(s.id)||typeof s.name!=="string"||!s.name.trim()||s.name.length>150||!Number.isInteger(s.credits)||s.credits<1||s.credits>30||!["equal","30-70"].includes(s.examMode))return false;
  seen.add(s.id);
  for(const group of ["actual","forecast"])if(!s[group]||typeof s[group]!=="object"||Array.isArray(s[group])||Object.entries(s[group]).some(([k,v])=>!SCORE_FIELDS.some(f=>f[0]===k)||!(v===null||validScore(v))))return false;
 }
 return true;
}
// Each semester is an independent versioned snapshot. Editing HK4 on a second
// device cannot overwrite HK3, and a subject removed on a newer version stays removed.
export function mergeGradePlans(...sets){
 const result=Object.create(null);
 for(const set of sets)for(const [id,p] of Object.entries(set||{})){
  if(validPlan(id,p)&&(!result[id]||p.updatedAt>=result[id].updatedAt))result[id]=p;
 }
 return {...result};
}
// Shared catalog is authoritative for metadata. Account data contains only
// the private scores and target; stable subject ids preserve existing scores.
export function composeCatalogPlans(rows,personal){
 const result={};
 for(const semester of (rows||[]).slice().sort((a,b)=>a.position-b.position||a.id.localeCompare(b.id))){
  const old=personal[semester.id];
  const subjects=(semester.study_grade_subjects||[]).filter(x=>!x.archived&&!x.deleted).slice().sort((a,b)=>a.position-b.position||a.id.localeCompare(b.id)).map(x=>{
   const prev=old?.subjects.find(s=>s.id===x.id);
   return {id:x.id,name:x.name,credits:x.credits,examMode:x.exam_mode,actual:{...prev?.actual},forecast:{...prev?.forecast}};
  });
  result[semester.id]={id:semester.id,title:semester.title,updatedAt:old?.updatedAt||0,target:old?.target??null,subjects};
 }
 return result;
}
export function retainPrivateSubjects(plan,previous){
 if(!previous)return plan;
 const ids=new Set(plan.subjects.map(s=>s.id));
 return {...plan,subjects:[...plan.subjects,...previous.subjects.filter(s=>!ids.has(s.id)&&SCORE_FIELDS.some(([k])=>validScore(s.actual[k])||validScore(s.forecast[k])))]};
}
const format=(n,d=1)=>n===null?"—":n.toFixed(d);
const node=(tag,cls="",text="")=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e};
const button=(text,cls="gp-quiet")=>{const b=node("button",cls,text);b.type="button";return b};
const input=(value,aria,kind="score")=>{const e=node("input","gp-input");e.type="text";e.value=value??"";e.inputMode=kind==="score"?"decimal":kind==="credits"?"numeric":"text";e.autocomplete="off";e.setAttribute("aria-label",aria);if(kind==="score"){e.placeholder="—";e.maxLength=5}if(kind==="credits"){e.maxLength=2}return e};
const iconArrow=()=>{const e=node("span","gp-chevron","›");e.setAttribute("aria-hidden","true");return e};
function inputScore(e,onValue,refresh,decimals=null){
 let last=e.value;
 const normalize=n=>n===null?"":decimals===null?String(n):n.toFixed(decimals);
 if(decimals!==null){const n=parseScore(e.value);if(n!==undefined)e.value=last=normalize(n)}
 e.oninput=()=>{
  const n=parseScore(e.value);e.setAttribute("aria-invalid",String(n===undefined));
  if(n===undefined)return;
  last=normalize(n);onValue(n);refresh();
 };
 e.onblur=()=>{if(decimals!==null||e.getAttribute("aria-invalid")==="true"){e.value=last;e.removeAttribute("aria-invalid")}};
}
function labeledText(label,el){const wrap=node("label","gp-field");wrap.append(node("span","",label),el);return wrap}
function showRemainingDialog(plan,trigger,host){
 const dialog=node("dialog","gp-simulation");
 const title=node("h2","","Điểm cần đạt từng môn"),heading=node("div","gp-simulation-heading");
 title.id="gp-simulation-title";dialog.setAttribute("aria-labelledby",title.id);
 const close=button("Đóng","gp-quiet");close.onclick=()=>dialog.close();heading.append(title,close);
 const list=node("div","gp-simulation-list"),summary=node("div","gp-simulation-total");
 const avg=node("strong"),status=node("p","gp-simulation-status");status.setAttribute("aria-live","polite");
 const top=node("div","gp-simulation-result");top.append(node("span","","TB cuối kỳ tính thử"),avg);summary.append(top,status);
 const reset=button("Đặt lại","gp-quiet gp-simulation-reset");
 const fields=new Map();
 function refresh(result,except=null){
  for(const row of result.rows){const e=fields.get(row.id);if(e&&row.id!==except){e.value=row.score.toFixed(1);e.removeAttribute("aria-invalid")}}
  avg.textContent=format(result.average,2);
  status.textContent=result.met?"Đạt mục tiêu học kỳ":"Chưa đạt mục tiêu với mức điểm này.";
  summary.classList.toggle("gp-simulation-missed",!result.met);
 }
 const original=simulateRemaining(plan);
 for(const row of original.rows){
  const item=node("div","gp-simulation-row"),label=node("div","gp-simulation-label");
  label.append(node("strong","",row.name),node("small","gp-muted",row.credits+" tín chỉ"));
  const e=input(row.score.toFixed(1),"Điểm mục tiêu môn "+row.name);fields.set(row.id,e);
  let latest=row.score;
  e.oninput=()=>{
   const n=parseScore(e.value),valid=n!==undefined&&n!==null&&Math.abs(n*10-Math.round(n*10))<1e-8;
   e.setAttribute("aria-invalid",String(!valid));if(!valid)return;
   latest=n;refresh(simulateRemaining(plan,row.id,n),row.id);
  };
  e.onfocus=()=>{const n=parseScore(e.value);if(validScore(n))latest=n};
  e.onblur=()=>{const n=parseScore(e.value);if(e.getAttribute("aria-invalid")==="true"||!validScore(n))e.value=latest.toFixed(1);else e.value=n.toFixed(1);e.removeAttribute("aria-invalid")};
  item.append(label,e);list.append(item);
 }
 reset.onclick=()=>refresh(original);
 const note=node("small","gp-muted","Chỉ tính thử điểm tổng kết môn, không thay đổi điểm đã nhập.");
 dialog.append(heading,list,summary,note,reset);host.append(dialog);
 dialog.addEventListener("close",()=>{dialog.remove();if(trigger.isConnected)trigger.focus()},{once:true});
 dialog.addEventListener("click",e=>{if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()});
 refresh(original);dialog.showModal();close.focus();
}
export function createSemesterGoals({host,readPlans,savePlan,readCatalog,writeCatalog,canManageCatalog=false,uuid=()=>crypto.randomUUID(),confirmRemove=message=>confirm(message)}){
 let scope="semester",plans={},selected="hk3",plan=null,openSubjects=new Set(),scoreModes=new Map(),editingSubject=null,lastSave="",active=true,busy=false;
 const displayPlans=()=>{const loaded=mergeGradePlans(readPlans());plans=composeCatalogPlans(readCatalog()||[],loaded);if(!plans[selected])selected=Object.keys(plans)[0];plan=plans[selected]?structuredClone(plans[selected]):null};
 const catalogChange=async(control,kind,action,row,nextSelected=selected)=>{
  if(!active||!canManageCatalog||busy)return;
  busy=true;control.disabled=true;
  try{await writeCatalog(kind,action,row);if(!active)return;selected=nextSelected;lastSave="Đã cập nhật danh sách môn chung.";displayPlans();render()}
  catch(e){if(active){lastSave="Không cập nhật được danh sách chung. "+(e?.message||"Vui lòng thử lại.");const label=host.querySelector(".gp-save");if(label)label.textContent=lastSave;}}
  finally{busy=false;control.disabled=false}
 };
 const save=()=>{
  if(!active||!plan)return;
  const copy={...plan,updatedAt:Math.max(Date.now(),plan.updatedAt+1)};
  plan.updatedAt=copy.updatedAt;plans[plan.id]=structuredClone(copy);
  lastSave=savePlan(copy)===false?"Không lưu được. Kiểm tra bộ nhớ thiết bị.":"Đã lưu trên thiết bị";
  const label=host.querySelector(".gp-save");if(label)label.textContent=lastSave.startsWith("Không")?lastSave:"";
 };
 function renderWhole(){
  const key="whole-course-v1",old=readPlans()[key];
  const p=old?structuredClone(old):{id:key,title:"Toàn khóa",target:null,updatedAt:0,subjects:Array.from({length:6},(_,i)=>makeSubject("term-"+(i+1),"Học kỳ "+(i+1),1))};
  const persist=()=>{p.updatedAt=Math.max(Date.now(),p.updatedAt+1);status.textContent=savePlan(structuredClone(p))===false?"Không lưu được. Vui lòng thử lại.":""};
  const head=node("h2","","Mục tiêu tốt nghiệp"),overview=node("div","gp-overview"),target=input(p.target,"Điểm mục tiêu tốt nghiệp"),targetRow=node("div","gp-target-row"),targetText=node("div","gp-target-text"),control=node("div","gp-target-control");
  targetText.append(node("strong","","Điểm mục tiêu"));control.append(target,node("span","gp-muted","/ 10"));targetRow.append(targetText,control);
  const metrics=node("div","gp-metrics"),values=[];
  for(const label of ["Trung bình đã có","Trung bình cần đạt"]){const box=node("div","gp-metric"),v=node("strong","gp-number","—");box.append(node("span","gp-metric-label",label),v);metrics.append(box);values.push(v)}
  const insight=node("div","gp-insight");insight.setAttribute("role","status");overview.append(targetRow,metrics,insight);
  const list=node("div","gp-list"),status=node("small","gp-save");status.setAttribute("aria-live","polite");
  function update(){
   const scores=p.subjects.map(s=>numberOrNull(s.actual.lt)).filter(n=>n!==null),sum=scores.reduce((a,b)=>a+b,0),left=6-scores.length,t=p.target;
   const need=t===null||!left?null:Math.max(0,Math.ceil(((t*6-sum)/left-1e-9)*100)/100);
   values[0].textContent=format(scores.length?sum/scores.length:null,2);values[1].textContent=format(need,2);insight.className="gp-insight";
   if(!left){insight.textContent="Điểm tổng kết toàn khóa: "+format(sum/6,2)+(t===null?".":sum/6+1e-9>=t?". Đã đạt mục tiêu.":". Chưa đạt mục tiêu.");}
   else if(t===null)insight.textContent="Nhập điểm mục tiêu để tính điểm cần đạt.";
   else if(need>10){insight.textContent="Không thể đạt mục tiêu này với điểm hiện tại.";insight.classList.add("gp-warning")}
   else insight.replaceChildren(node("span","gp-required-label",left+" học kỳ còn lại cần đạt trung bình"),node("strong","gp-required-score",format(need,2)));
  }
  inputScore(target,n=>{p.target=n;persist()},update,2);
  for(const [i,term] of p.subjects.entries()){const row=node("div","gp-subject-summary");row.style.borderBottom="1px solid #dce8e0";const label=node("div","gp-subject-text"),field=input(term.actual.lt,"Điểm học kỳ "+(i+1));field.style.width="90px";field.style.flex="0 0 90px";label.append(node("strong","",term.name));row.append(label,field);list.append(row);inputScore(field,n=>{term.actual.lt=n;persist()},update)}
  host.append(head,overview,node("h3","","Điểm từng học kỳ"),list,status);update();
 }
 function render(){
  host.replaceChildren();if(!active)return;
  const nav=node("div","gp-score-switch");nav.style.marginBottom="8px";
  for(const [key,label] of [["semester","Học kỳ"],["whole","Toàn khóa"]]){const b=button(label,"gp-switch-btn");b.setAttribute("aria-pressed",String(scope===key));b.onclick=()=>{scope=key;render()};nav.append(b)}
  host.append(nav);
  if(scope==="whole"){renderWhole();return;}
  if(!plan){host.append(node("h2","","Mục tiêu học kỳ"),node("p","gp-muted","Chưa tải được danh sách môn học chung. Vui lòng mở lại mục Mục tiêu để thử lại."));return}

  const semBar=node("div","gp-semester");const select=node("select","gp-input");select.setAttribute("aria-label","Chọn học kỳ");
  for(const p of Object.values(plans)){const o=node("option","",p.title);o.value=p.id;select.append(o)}select.value=selected;
  select.onchange=()=>{selected=select.value;plan=structuredClone(plans[selected]);openSubjects.clear();scoreModes.clear();editingSubject=null;render()};
  semBar.append(select);
  if(canManageCatalog){const addSemester=button("+ Học kỳ");addSemester.onclick=()=>{const rows=readCatalog(),n=Math.max(3,...rows.map(p=>Math.max(p.position,Number(p.title.match(/Học kỳ (\d+)/i)?.[1])||0)))+1,id=uuid();openSubjects.clear();scoreModes.clear();editingSubject=null;return catalogChange(addSemester,"semester","insert",{id,title:"Học kỳ "+n,position:n},id)};semBar.append(addSemester)}


  const overview=node("div","gp-overview"),target=input(plan.target,"Điểm trung bình học kỳ mục tiêu");
  target.placeholder="VD: 8,5";
  const targetRow=node("div","gp-target-row"),targetText=node("div","gp-target-text");
  const targetLabel=node("label","","Điểm mục tiêu");target.id="gp-target-score";targetLabel.htmlFor=target.id;
  targetText.append(targetLabel);
  const targetControl=node("div","gp-target-control");targetControl.append(target,node("span","gp-muted","/ 10"));
  targetRow.append(targetText,targetControl);
  const metrics=node("div","gp-metrics");
  const metric=(label,cls="")=>{const box=node("div","gp-metric "+cls),v=node("strong","gp-number","—"),detail=node("small","gp-muted");box.append(node("span","gp-metric-label",label),v);metrics.append(box);return {v,detail}};
  const current=metric("TB đã có"),forecast=metric("TB dự kiến","gp-accent");
  const insight=node("div","gp-insight");insight.setAttribute("role","status");
  overview.append(targetRow,metrics,insight);
  const listHeader=node("div","gp-list-head");
  
  const count=node("small","gp-muted gp-count");listHeader.append(count,node("small","gp-muted gp-credit-heading","Tín chỉ"));
  const list=node("div","gp-list"),summaries=[];
  function update(){
   const a=semesterResult(plan,false),p=semesterResult(plan,true),g=goalStatus(plan);
   current.v.textContent=format(a.average,2);
   forecast.v.textContent=format(p.average,2);
   count.textContent=plan.subjects.length+" môn học · "+p.totalCredits+" tín chỉ";
   insight.className="gp-insight";
   if(g.kind==="empty")insight.textContent=plan.target===null?"Đặt điểm mục tiêu để xem bạn cần cố gắng bao nhiêu.":"Thêm môn học để bắt đầu.";
   else if(g.kind==="remaining"){
     const trigger=button("","gp-required-trigger");trigger.setAttribute("aria-haspopup","dialog");trigger.setAttribute("aria-label","Xem điểm cần đạt từng môn, trung bình "+format(g.required,2));
     trigger.append(node("span","gp-required-label","Các môn còn lại cần đạt trung bình"),node("strong","gp-required-score",format(g.required,2)),iconArrow());
     trigger.onclick=()=>showRemainingDialog(plan,trigger,host);insight.replaceChildren(trigger);
    }
   else if(g.kind==="impossible"){insight.textContent="Điểm còn thiếu vượt quá 10. Hãy điều chỉnh điểm dự kiến hoặc mục tiêu.";insight.classList.add("gp-warning")}
   else if(g.kind==="met"){insight.textContent=g.gap===0?"Bạn dự kiến vừa đạt mục tiêu.":"Bạn dự kiến vượt mục tiêu "+format(g.gap,2)+" điểm.";insight.classList.add("gp-success")}
   else {insight.textContent="Bạn dự kiến còn thiếu "+format(-g.gap,2)+" điểm để đạt mục tiêu.";insight.classList.add("gp-warning")}
   for(const item of summaries)item.update();
  }
  inputScore(target,n=>{plan.target=n;save()},update,2);
  const name=input(plan.title,"Tên học kỳ","text");name.maxLength=80;
  const renameSemester=button("Lưu tên học kỳ","gp-quiet");renameSemester.onclick=()=>{const v=name.value.trim();if(!v){name.value=plan.title;return}return catalogChange(renameSemester,"semester","update",{id:plan.id,title:v})};
  function renderSubject(s){
   const d=node("details","gp-subject"),summary=node("summary","gp-subject-summary"),summaryText=node("div","gp-subject-text"),title=node("strong","",s.name),credits=node("small","gp-muted gp-credit-value"),chip=node("div","gp-subject-score"),hp=node("strong","","—"),scoreLabel=node("small","gp-muted");
   summaryText.append(title);chip.append(hp,scoreLabel);summary.append(summaryText,credits,chip,iconArrow());d.append(summary);d.open=openSubjects.has(s.id);d.setAttribute("name","gp-subject");
   d.ontoggle=()=>{if(d.open)openSubjects.add(s.id);else openSubjects.delete(s.id)};
   const body=node("div","gp-subject-body");
   let settings=null;
   if(canManageCatalog){
    settings=node("details","gp-settings");const metadata=node("div","gp-meta");
    settings.open=editingSubject===s.id;settings.ontoggle=()=>{if(settings.open)editingSubject=s.id;else if(editingSubject===s.id)editingSubject=null};
    const subjName=input(s.name,"Tên môn học","text");subjName.maxLength=150;
    const credit=input(s.credits,"Số tín chỉ","credits");
    metadata.append(labeledText("Tên môn",subjName),labeledText("Tín chỉ",credit));
    const saveSettings=button("Lưu thay đổi chung","gp-quiet");saveSettings.onclick=()=>{const v=subjName.value.trim(),c=Number(credit.value);if(!v||!Number.isInteger(c)||c<1||c>30){credit.setAttribute("aria-invalid","true");return}return catalogChange(saveSettings,"subject","update",{id:s.id,name:v,credits:c,exam_mode:"equal"})};
    const remove=button("Ẩn môn khỏi danh sách chung","gp-danger");remove.onclick=()=>{if(!confirmRemove("Ẩn môn "+s.name+" khỏi kế hoạch của cả lớp? Điểm đã nhập vẫn được giữ lại."))return;openSubjects.delete(s.id);scoreModes.delete(s.id);editingSubject=null;return catalogChange(remove,"subject","update",{id:s.id,archived:true})};
    const actions=node("div","gp-catalog-actions");const del=button("Xóa môn học","gp-danger");del.onclick=()=>{if(!confirmRemove("Xóa môn "+s.name+" khỏi danh sách cả lớp? Điểm cũ vẫn được bảo toàn."))return;openSubjects.delete(s.id);scoreModes.delete(s.id);editingSubject=null;return catalogChange(del,"subject","update",{id:s.id,deleted:true,archived:true})};actions.append(saveSettings,remove,del);
    settings.append(node("summary","","Cài đặt môn học (cả lớp)"),metadata,actions);
   }

   let projected=scoreModes.get(s.id)==="forecast";
   const switcher=node("div","gp-score-switch gp-grade-mode");switcher.setAttribute("role","group");switcher.setAttribute("aria-label","Loại điểm "+s.name);
   const actualTab=button("Điểm đã có","gp-switch-btn"),forecastTab=button("Điểm dự kiến","gp-switch-btn");
   switcher.append(actualTab,forecastTab);
   const tip=node("p","gp-entry-tip"),fields=node("div","gp-entry"),result=node("div","gp-course-result");
   const tbkt=node("strong"),exam=node("strong"),courseHP=node("strong"),hpLabel=node("small","gp-result-label");
   for(const [label,v] of [["TB kiểm tra",tbkt],["TB thi",exam],[hpLabel,courseHP]]){const item=node("div");item.append(typeof label==="string"?node("small","gp-result-label",label):label,v);result.append(item)}
   function showFields(){
    actualTab.setAttribute("aria-pressed",String(!projected));forecastTab.setAttribute("aria-pressed",String(projected));
    tip.textContent=projected?"Chỉ dự kiến các điểm còn thiếu.":"Chưa có điểm thì để trống.";
    fields.replaceChildren();
    for(const [groupTitle,subTitle,keys] of [
     ["Kiểm tra hệ số 1","",["hs1_1","hs1_2"]],
     ["Kiểm tra hệ số 2","",["hs2_1","hs2_2","hs2_3"]],
     ["Điểm thi lần 1","",["lt","th"]]
    ]){
     const group=node("div","gp-entry-group"),groupHead=node("div","gp-group-head");groupHead.append(node("strong","",groupTitle));if(subTitle)groupHead.append(node("small","gp-muted",subTitle));
     const grid=node("div","gp-field-grid");grid.style.setProperty("--gp-fields",String(keys.length));
     for(const [i,key] of keys.entries()){
      const label=key==="lt"?"Lý thuyết":key==="th"?"Thực hành":"Lần "+(i+1);
      const locked=projected&&validScore(s.actual[key]),value=projected?(locked?s.actual[key]:s.forecast[key]):s.actual[key];
      const e=input(value,s.name+" "+SCORE_FIELDS.find(f=>f[0]===key)[1]+(projected?" dự kiến":" đã có"));
      const slot=node("label","gp-score-slot"),labelRow=node("span","gp-slot-label",label);if(key==="lt"||key==="th"||locked)slot.append(labelRow);slot.append(e);
      if(locked){e.disabled=true;slot.classList.add("gp-locked");labelRow.append(node("small","gp-known","Đã có"))}
      else {const scores=projected?s.forecast:s.actual;inputScore(e,n=>{scores[key]=n;save()},update)}
      grid.append(slot);
     }
     group.append(groupHead,grid);fields.append(group);
    }
   }
   actualTab.onclick=()=>{projected=false;scoreModes.set(s.id,"actual");showFields();update()};
   forecastTab.onclick=()=>{projected=true;scoreModes.set(s.id,"forecast");showFields();update()};
   showFields();body.append(switcher,fields,result);if(settings)body.append(settings);d.append(body);list.append(d);
   summaries.push({update(){
    const a=subjectResult(s,false),p=subjectResult(s,true),v=projected?p:a;
    const forecastCount=SCORE_FIELDS.filter(([k])=>!validScore(s.actual[k])&&validScore(s.forecast[k])).length;
    credits.textContent=String(s.credits);credits.setAttribute("aria-label",s.credits+" tín chỉ");
    hp.textContent=format(p.hp);scoreLabel.textContent=p.hp===null?"Chưa đủ điểm":forecastCount?"Điểm môn dự kiến":"Điểm môn học";
    chip.classList.toggle("gp-estimated",p.hp!==null&&forecastCount>0);chip.classList.toggle("gp-ungraded",p.hp===null);result.classList.toggle("gp-estimated",projected);
    tbkt.textContent=format(v.tbkt);exam.textContent=format(v.exam);courseHP.textContent=format(v.hp);hpLabel.textContent=projected?"Điểm dự kiến":"Điểm môn";
   }})
  }
  for(const s of plan.subjects)renderSubject(s);
  if(!plan.subjects.length)list.append(node("p","gp-muted gp-empty",canManageCatalog?"Chưa có môn nào. Thêm môn cho cả lớp.":"Chưa có môn học. Admin sẽ cập nhật danh sách."));
  const legend=node("div","gp-legend");legend.append(node("span","","● Điểm đã có"),node("span","","● Điểm dự kiến"));host.append(semBar,overview,listHeader,list,legend);
  if(canManageCatalog){
   const form=node("details","gp-add-form");form.append(node("summary","gp-add","+ Thêm môn học"));
   const newName=input("","Tên môn mới","text");newName.placeholder="Nhập tên môn học";newName.maxLength=150;
   const newCredit=input("","Số tín chỉ môn mới","credits");newCredit.placeholder="VD: 3";
   const row=node("div","gp-meta");row.append(labeledText("Tên môn",newName),labeledText("Tín chỉ",newCredit));
   const add=button("Thêm cho cả lớp","gp-quiet");
   const error=node("p","gp-muted");error.setAttribute("role","status");
   add.onclick=()=>{const name=newName.value.trim(),credits=Number(newCredit.value),semester=readCatalog().find(s=>s.id===plan.id);
    if(!name||!Number.isInteger(credits)||credits<1||credits>30){error.textContent="Nhập tên môn và số tín chỉ từ 1 đến 30.";return}
    if(!semester||(semester.study_grade_subjects||[]).filter(s=>!s.deleted).length>=60){error.textContent="Không thể thêm môn: đã đạt giới hạn môn của học kỳ.";return}
    const id=uuid(),position=Math.max(0,...(semester.study_grade_subjects||[]).map(s=>s.position))+1;
    return catalogChange(add,"subject","insert",{id,semester_id:plan.id,name,credits,position,exam_mode:"equal"});
   };
   form.append(row,add,error);host.append(form);
   const archived=(readCatalog().find(s=>s.id===plan.id)?.study_grade_subjects||[]).filter(s=>s.archived&&!s.deleted);
   if(archived.length){const box=node("details","gp-formula");box.append(node("summary","","Môn đã ẩn"));for(const s of archived){const row=node("div","gp-archived-row"),restore=button("Hiện lại","gp-quiet");restore.onclick=()=>catalogChange(restore,"subject","update",{id:s.id,archived:false});row.append(node("span","",s.name),restore);box.append(row)}host.append(box)}
  }
  if(canManageCatalog){const settings=node("details","gp-formula");settings.append(node("summary","","Đổi tên học kỳ"),labeledText("Tên học kỳ",name),renameSemester);host.append(settings)}
  const saved=node("small","gp-save",lastSave.startsWith("Không")?lastSave:"");saved.setAttribute("aria-live","polite");
  host.append(saved);update();
 }
 return {refresh(){active=true;displayPlans();render()},clear(){active=false;scope="semester";plan=null;plans={};openSubjects.clear();scoreModes.clear();editingSubject=null;selected="hk3";lastSave="";host.replaceChildren()}};
}
