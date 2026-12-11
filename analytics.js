export function createStudentRecorder({getDb,getProfile,storage=()=>localStorage,now=Date.now}){
  let busy=false,lastAttempt=0;
  return async function record(){
    const p=getProfile();
    if(!p?.active||p.must_change||p.role!=='student'||busy)return;
    const ts=now(),key='hoho.access.student.session:'+p.id;
    let last=0;try{last=Number(storage().getItem(key)||0)}catch{}
    if(ts>=last&&ts-last<1800000||lastAttempt&&ts-lastAttempt<60000)return;
    lastAttempt=ts;busy=true;
    try{const {error}=await getDb().rpc('hoho_record_student');if(!error)try{storage().setItem(key,String(ts))}catch{}}catch{}finally{busy=false}
  };
}
export function renderAnalytics(host,data){
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
 const fmt=n=>Number(n||0).toLocaleString('vi-VN');
 const grid=el('div',undefined,'access-metrics');
 for(const [label,value] of [['Lượt truy cập',data.visits],['Trình duyệt',data.browsers],['Học viên',data.students]]){
  const box=el('div',undefined,'access-metric');box.style.cssText='text-align:center;gap:6px';box.append(el('span',label),el('strong',fmt(value)));grid.append(box);
 }
 host.replaceChildren(grid);
 const tabs=el('div');tabs.style.cssText='display:flex;gap:8px;margin:20px 0 12px';
 const content=el('div');host.append(tabs,content);
 const buttons=['Học viên','Chức năng'].map(label=>{const b=el('button',label);b.type='button';b.style.cssText='flex:1;min-width:0;padding:10px;margin:0;border:0;border-radius:9px;font-size:1rem;font-weight:600;box-shadow:none';tabs.append(b);return b});
 const line=(left,right,rank)=>{const row=el('div');row.style.cssText='display:grid;grid-template-columns:'+(rank?'26px ':'')+'minmax(0,1fr) auto;gap:10px;align-items:center;padding:12px 2px;border-bottom:1px solid #e0ebe5';if(rank)row.append(el('span',rank));row.append(left,right);return row};
 const detail=(title,subtitle)=>{const box=el('div');box.style.cssText='display:grid;gap:4px;min-width:0';box.append(el('strong',title));if(subtitle)box.append(el('small',subtitle,'muted'));return box};
 function render(tab){
  buttons.forEach((b,i)=>{b.setAttribute('aria-pressed',String(i===tab));b.style.background=i===tab?'#176b50':'#e8f2ed';b.style.color=i===tab?'#fff':'#21483b'});
  content.replaceChildren();
  if(tab===0){
   if(!Array.isArray(data.student_ranking)){content.append(el('p','Chưa có dữ liệu học viên.','muted'));return}
   for(const [i,r] of data.student_ranking.entries()){
    const last=r.last_seen?'Gần nhất: '+new Date(r.last_seen).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'Chưa truy cập';
    const right=detail(fmt(r.sessions)+' lượt',fmt(r.days)+' ngày');right.style.textAlign='right';right.style.color='#176b50';
    content.append(line(detail(r.full_name||r.student_code,last),right,String(i+1)+'.'));
   }
   if(!data.student_ranking.length)content.append(el('p','Chưa có học viên.','muted'));
   content.append(el('small','Phiên cách nhau tối thiểu 30 phút. Dữ liệu cũ tối đa 1 lượt/ngày.','muted'));
  }else{
   if(!Array.isArray(data.features)){content.append(el('p','Chưa có dữ liệu chức năng.','muted'));return}
   const names={study:'Ôn tập',grade_calc:'Tính điểm môn học',attendance:'Theo dõi số tiết nghỉ',timetable:'Thời khóa biểu',grade_lookup:'Tra cứu điểm',wrong:'Ôn câu sai',history:'Lịch sử ôn tập',reports:'Góp ý của tôi',exam:'Thi thử',exam_schedule:'Lịch ôn thi'};
   const rows=Object.entries(names).map(([id,label])=>({label,...data.features.find(r=>r.feature===id)})).sort((a,b)=>(b.opens||0)-(a.opens||0));
   for(const r of rows){const right=detail(fmt(r.opens)+' lượt',fmt(r.browsers)+' trình duyệt');right.style.textAlign='right';right.style.color='#176b50';const row=line(detail(r.label),right);
    const counts=Array.isArray(r.browser_counts)?r.browser_counts.map(Number):[];
    if(!counts.length){content.append(row);continue}
    const group=el('details');group.style.cssText='border-bottom:1px solid #e0ebe5';
    const summary=el('summary');summary.style.cssText='list-style:none;cursor:pointer;padding:0;display:block';
    row.style.borderBottom='0';
    const arrow=el('span','⌄');arrow.setAttribute('aria-hidden','true');arrow.style.cssText='display:inline-block;margin-left:6px;font-size:16px';
    right.lastChild.append(arrow);summary.append(row);group.append(summary);
    const breakdown=el('div');breakdown.style.cssText='padding:4px 8px 12px;display:grid;gap:10px';
    counts.forEach((n,i)=>{
     const item=el('div');item.style.cssText='display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:center';
     const left=detail('Trình duyệt '+String(i+1).padStart(2,'0'));
     const track=el('div');track.style.cssText='height:6px;border-radius:5px;background:#e5f0eb;overflow:hidden';
     const bar=el('div');bar.style.cssText='height:100%;border-radius:5px;background:#39866b;width:'+Math.min(100,100*n/Math.max(1,counts[0]))+'%';
     track.append(bar);left.append(track);item.append(left,el('strong',fmt(n)+' lượt'));breakdown.append(item);
    });
    group.append(breakdown);group.addEventListener('toggle',()=>{arrow.textContent=group.open?'⌃':'⌄'});content.append(group)}
   content.append(el('small','Lượt mở cách nhau tối thiểu 30 giây; không lưu IP. Số thứ tự trình duyệt được xếp riêng theo từng chức năng.','muted'));
  }
 }
 buttons.forEach((b,i)=>b.onclick=()=>render(i));render(0);
}
