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
 if(lt!==null&&th!==null)exam=subject.examMode==="30-70"?lt*.3+th*.7:(lt+th)/2;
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
const format=(n,d=1)=>n===null?"—":n.toLocaleString("vi-VN",{minimumFractionDigits:d,maximumFractionDigits:d});
const node=(tag,cls="",text="")=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e};
const button=(text,cls="gp-quiet")=>{const b=node("button",cls,text);b.type="button";return b};
const input=(value,aria,kind="score")=>{const e=node("input","gp-input");e.type="text";e.value=value??"";e.inputMode=kind==="score"?"decimal":kind==="credits"?"numeric":"text";e.autocomplete="off";e.setAttribute("aria-label",aria);if(kind==="score"){e.placeholder="—";e.maxLength=5}if(kind==="credits"){e.maxLength=2}return e};
const iconArrow=()=>{const e=node("span","gp-chevron","›");e.setAttribute("aria-hidden","true");return e};
function inputScore(e,onValue,refresh){
 let last=e.value;
 e.oninput=()=>{
  const n=parseScore(e.value);e.setAttribute("aria-invalid",String(n===undefined));
  if(n===undefined)return;
  last=n===null?"":String(n);onValue(n);refresh();
 };
 e.onblur=()=>{if(e.getAttribute("aria-invalid")==="true"){e.value=last;e.removeAttribute("aria-invalid")}};
}
function labeledText(label,el){const wrap=node("label","gp-field");wrap.append(node("span","",label),el);return wrap}
export function createSemesterGoals({host,readPlans,savePlan,uuid=()=>crypto.randomUUID(),confirmRemove=message=>confirm(message)}){
 let plans={},selected="hk3",plan=null,openSubjects=new Set(),lastSave="",active=true;
 const displayPlans=()=>{const loaded=readPlans();plans=mergeGradePlans(loaded);if(!plans.hk3)plans.hk3=defaultSemester();if(!plans[selected])selected=Object.keys(plans)[0];plan=structuredClone(plans[selected])};
 const save=()=>{
  if(!active||!plan)return;
  const copy={...plan,updatedAt:Math.max(Date.now(),plan.updatedAt+1)};
  plan.updatedAt=copy.updatedAt;plans[plan.id]=structuredClone(copy);
  lastSave=savePlan(copy)===false?"Không lưu được. Kiểm tra bộ nhớ thiết bị.":"Đã lưu trên thiết bị";
  const label=host.querySelector(".gp-save");if(label)label.textContent=lastSave;
 };
 function render(){
  host.replaceChildren();if(!active||!plan)return;
  const head=node("div","gp-head");head.append(node("div","gp-eyebrow","KẾ HOẠCH CÁ NHÂN"),node("h2","","Mục tiêu học kỳ"),node("p","gp-muted","Nhập điểm đã có và thử các mức điểm dự kiến. Đây là kế hoạch cá nhân, không phải bảng điểm của trường."));
  const semBar=node("div","gp-semester");const select=node("select","gp-input");select.setAttribute("aria-label","Chọn học kỳ");
  for(const p of Object.values(plans)){const o=node("option","",p.title);o.value=p.id;select.append(o)}select.value=selected;
  select.onchange=()=>{selected=select.value;plan=structuredClone(plans[selected]);openSubjects.clear();render()};
  const addSemester=button("+ Học kỳ");addSemester.onclick=()=>{const n=Math.max(3,...Object.values(plans).map(p=>Number(p.title.match(/Học kỳ (\d+)/i)?.[1])||0))+1;selected=uuid();plan=newSemester(selected,"Học kỳ "+n);openSubjects.clear();save();render()};
  semBar.append(select,addSemester);
  const target=input(plan.target,"Điểm trung bình học kỳ mục tiêu");const targetWrap=labeledText("Mục tiêu học kỳ (0–10)",target);targetWrap.classList.add("gp-target");
  const metrics=node("div","gp-metrics");const metric=(label,cls="")=>{const box=node("div","gp-metric "+cls),v=node("strong","gp-number","—"),detail=node("small","gp-muted");box.append(node("span","gp-metric-label",label),v,detail);metrics.append(box);return {v,detail}};
  const current=metric("TB thực tế"),forecast=metric("TB dự kiến","gp-accent"),goal=metric("Mục tiêu");
  const insight=node("div","gp-insight");insight.setAttribute("role","status");
  const listHeader=node("div","gp-list-head");listHeader.append(node("h3","","Môn học"),node("small","gp-muted",""));
  const list=node("div","gp-list");
  const summaries=[];
  function update(){
   const a=semesterResult(plan,false),p=semesterResult(plan,true),g=goalStatus(plan);
   current.v.textContent=format(a.average,2);current.detail.textContent=a.coveredCredits+"/"+a.totalCredits+" ĐVHP";
   forecast.v.textContent=format(p.average,2);forecast.detail.textContent=p.coveredCredits+"/"+p.totalCredits+" ĐVHP";
   goal.v.textContent=format(plan.target,2);goal.detail.textContent="Thang điểm 10";
   listHeader.lastChild.textContent=plan.subjects.length+" môn · "+p.totalCredits+" ĐVHP";
   insight.className="gp-insight";
   if(g.kind==="empty")insight.textContent=plan.target===null?"Nhập mục tiêu để biết mức điểm cần đạt.":"Thêm môn học để tính mục tiêu.";
   else if(g.kind==="remaining"){insight.textContent="Các môn chưa có điểm học phần dự kiến cần đạt trung bình "+format(g.required,2)+" nếu giữ nguyên các điểm đã nhập."}
   else if(g.kind==="impossible"){insight.textContent="Với các điểm dự kiến đã nhập, các môn còn lại cần trên 10 điểm. Hãy điều chỉnh kế hoạch.";insight.classList.add("gp-warning")}
   else if(g.kind==="met"){insight.textContent=g.gap===0?"Điểm dự kiến vừa đạt mục tiêu.":"Điểm dự kiến cao hơn mục tiêu "+format(g.gap,2)+" điểm.";insight.classList.add("gp-success")}
   else {insight.textContent="Điểm dự kiến còn thiếu "+format(-g.gap,2)+" điểm so với mục tiêu.";insight.classList.add("gp-warning")}
   for(const item of summaries)item.update();
  }
  inputScore(target,n=>{plan.target=n;save()},update);
  const name=input(plan.title,"Tên học kỳ","text");name.maxLength=80;
  name.onchange=()=>{const v=name.value.trim();if(!v){name.value=plan.title;return}plan.title=v;select.selectedOptions[0].textContent=v;save()};
  function renderSubject(s){
   const d=node("details","gp-subject"),summary=node("summary","gp-subject-summary"),summaryText=node("div","gp-subject-text"),title=node("strong","",s.name),credits=node("small","gp-muted",s.credits+" ĐVHP"),chip=node("div","gp-subject-score"),hp=node("strong","","—");
   summaryText.append(title,credits);chip.append(hp,node("small","gp-muted","Dự kiến"));summary.append(summaryText,chip,iconArrow());d.append(summary);d.open=openSubjects.has(s.id);
   d.ontoggle=()=>{if(d.open)openSubjects.add(s.id);else openSubjects.delete(s.id)};
   const body=node("div","gp-subject-body"),metadata=node("div","gp-meta");
   const subjName=input(s.name,"Tên môn học","text");subjName.maxLength=150;subjName.onchange=()=>{const v=subjName.value.trim();if(!v){subjName.value=s.name;return}s.name=v;title.textContent=v;save()};
   const credit=input(s.credits,"Số đơn vị học phần","credits");credit.oninput=()=>{const v=Number(credit.value);const ok=/^\d{1,2}$/.test(credit.value)&&Number.isInteger(v)&&v>=1&&v<=30;credit.setAttribute("aria-invalid",String(!ok));if(ok){s.credits=v;credits.textContent=v+" ĐVHP";save();update()}};credit.onblur=()=>{credit.value=s.credits;credit.removeAttribute("aria-invalid")};
   metadata.append(labeledText("Tên môn",subjName),labeledText("ĐVHP",credit));
   const result=node("div","gp-course-result"),tbkt=node("strong"),exam=node("strong"),actualHP=node("strong");
   for(const [label,v] of [["TBKT dự kiến",tbkt],["TB thi dự kiến",exam],["HP thực tế",actualHP]]){const item=node("div");item.append(node("small","gp-muted",label),v);result.append(item)}
   const grid=node("div","gp-scores");
   grid.append(node("span","gp-col-label","Điểm"),node("span","gp-col-label","Đã có"),node("span","gp-col-label","Dự kiến"));
   for(const [key,label] of SCORE_FIELDS){
    const a=input(s.actual[key],s.name+" "+label+" đã có"),p=input(s.forecast[key],s.name+" "+label+" dự kiến");
    p.disabled=validScore(s.actual[key]);p.title=p.disabled?"Điểm thực tế được ưu tiên":"";
    inputScore(a,n=>{s.actual[key]=n;p.disabled=n!==null;p.title=p.disabled?"Điểm thực tế được ưu tiên":"";save()},update);
    inputScore(p,n=>{s.forecast[key]=n;save()},update);
    grid.append(node("span","gp-score-label",label),a,p);
   }
   const mode=node("select","gp-input");mode.setAttribute("aria-label","Cách tính điểm thi lý thuyết và thực hành "+s.name);
   for(const [val,label] of [["equal","Trung bình LT/TH (theo file)"],["30-70","LT 30% · TH 70%"]]){const o=node("option","",label);o.value=val;mode.append(o)}mode.value=s.examMode;mode.onchange=()=>{s.examMode=mode.value;save();update()};
   const remove=button("Xóa môn","gp-danger");remove.onclick=()=>{if(!confirmRemove("Xóa môn "+s.name+" khỏi kế hoạch và các điểm đã nhập?"))return;plan.subjects=plan.subjects.filter(x=>x.id!==s.id);openSubjects.delete(s.id);save();render()};
   body.append(metadata,result,grid,labeledText("Cách tính thi khi có cả LT và TH",mode),remove);d.append(body);list.append(d);
   summaries.push({update(){const a=subjectResult(s,false),p=subjectResult(s,true);hp.textContent=format(p.hp);tbkt.textContent=format(p.tbkt);exam.textContent=format(p.exam);actualHP.textContent=format(a.hp)}})
  }
  for(const s of plan.subjects)renderSubject(s);
  if(!plan.subjects.length)list.append(node("p","gp-muted gp-empty","Chưa có môn nào. Thêm môn và số ĐVHP để bắt đầu."));
  const addSubject=button("+ Thêm môn học","gp-add");addSubject.disabled=plan.subjects.length>=60;addSubject.onclick=()=>{const s=makeSubject(uuid(),"Môn mới",1);plan.subjects.push(s);openSubjects.add(s.id);save();render();host.querySelector(".gp-subject:last-child .gp-meta input")?.focus()};
  const details=node("details","gp-formula");details.append(node("summary","","Cách tính & thông tin học kỳ"),labeledText("Tên học kỳ",name),node("p","gp-muted","TBKT = (tổng HS1 + 2 × tổng HS2) / (số điểm HS1 + 2 × số điểm HS2), làm tròn 1 chữ số. Điểm HP = (TBKT × 2 + TB thi × 3) / 5. TB học kỳ = tổng (điểm HP × ĐVHP) / tổng ĐVHP của môn có điểm HP. Ô trống không tính; điểm đã có luôn ưu tiên hơn dự kiến."));
  const saved=node("small","gp-save",lastSave||"Tự động lưu riêng theo tài khoản khi nhập điểm");saved.setAttribute("aria-live","polite");
  host.append(head,semBar,targetWrap,metrics,insight,listHeader,list,addSubject,details,saved);update();
 }
 return {refresh(){active=true;displayPlans();render()},clear(){active=false;plan=null;plans={};openSubjects.clear();selected="hk3";lastSave="";host.replaceChildren()}};
}
