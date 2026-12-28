import {browserState,writeBrowserState,browserBackup,withBrowserLock,analyticsDisabled} from './analytics-identity.js?v=1';
export function createStudentRecorder({getDb,getProfile,storage=()=>localStorage,backup=browserBackup,now=Date.now,disabled=analyticsDisabled}){
  let busy=false,lastAttempt=0;
  return async function record(){
    const p=getProfile();
    if(!p?.active||p.must_change||p.role!=='student'||busy||disabled())return;
    const ts=now(),day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date(ts)),key='hoho.access.student.session:v2:'+p.id+':'+day;
    let last=0;try{last=Number(storage().getItem(key)||0)}catch{}
    if(ts>=last&&ts-last<1800000||lastAttempt&&ts-lastAttempt<60000)return;
    lastAttempt=ts;busy=true;
    try{
      const st=storage(),mirror=backup();
      const browser=await withBrowserLock(()=>browserState(st,mirror,()=>crypto.randomUUID()));
      const {error}=await getDb().rpc('hoho_record_student',{p_browser:browser.id});
      if(!error){
        try{st.setItem(key,String(ts))}catch{}
        // The student RPC already records the browser. Avoid a redundant visitor RPC.
        await withBrowserLock(()=>{
          const latest=browserState(st,mirror,()=>browser.id);
          if(latest.id===browser.id&&(!latest.sent||latest.sent<ts)){
            latest.last=Math.max(latest.last||0,ts);latest.sent=ts;latest.day=day;
            writeBrowserState(st,mirror,latest);
          }
        });
      }
    }catch{}finally{busy=false}
  };
}
export const FEATURE_NAMES=Object.freeze({study:'Học tập · Thư viện bài học',grade_calc:'Tính điểm môn học',attendance:'Theo dõi số tiết nghỉ',timetable:'Thời khóa biểu',grade_lookup:'Tra cứu điểm',wrong:'Câu sai · Ôn lại',history:'Lịch sử luyện tập',reports:'Góp ý của tôi',exam:'Thi thử',exam_schedule:'Lịch thi và kiểm tra',goals:'Mục tiêu',conduct:'Điểm rèn luyện',support:'Tiếp năng lượng',lesson_notice:'Thông báo bài học mới'});
export function renderAnalytics(host,data){
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
 const fmt=n=>Number(n||0).toLocaleString('vi-VN');
 const grid=el('div',undefined,'access-metrics');
 for(const [label,value] of [['Lượt truy cập',data.visits],['Trình duyệt',data.browsers],['Học viên',data.students]]){
  const box=el('div',undefined,'access-metric');box.style.cssText='text-align:center;gap:6px';box.append(el('span',label),el('strong',fmt(value)));grid.append(box);
 }
 host.replaceChildren(grid);
 const tabs=el('div');tabs.style.cssText='display:flex;gap:8px;margin:20px 0 12px';
 const content=el('div');content.className='access-ranking';const style=el('style');style.textContent='#accessAnalytics .access-ranking details > summary::-webkit-details-marker{display:none} #accessAnalytics .access-ranking details > summary::marker{content:""} #accessAnalytics .access-ranking details > summary::after,#accessAnalytics .access-ranking details > summary::before{content:none!important}';host.append(style,tabs,content);
 const buttons=['Học viên','Chức năng'].map(label=>{const b=el('button',label);b.type='button';b.style.cssText='flex:1;min-width:0;padding:10px;margin:0;border:0;border-radius:9px;font-size:1rem;font-weight:600;box-shadow:none';tabs.append(b);return b});
 const line=(left,right,rank)=>{const row=el('div');row.style.cssText='display:grid;grid-template-columns:26px minmax(0,1fr) auto 18px;gap:10px;align-items:center;min-height:74px;box-sizing:border-box;padding:12px 2px;border-bottom:1px solid #e0ebe5';row.append(el('span',rank||''),left,right,el('span'));return row};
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
   const names=FEATURE_NAMES;
   const rows=Object.entries(names).map(([id,label])=>({label,...data.features.find(r=>r.feature===id)})).sort((a,b)=>(b.opens||0)-(a.opens||0));
   for(const [i,r] of rows.entries()){const right=detail(fmt(r.opens)+' lượt',fmt(r.browsers)+' trình duyệt');right.style.textAlign='right';right.style.color='#176b50';const row=line(detail(r.label),right,String(i+1)+'.');
    const counts=Array.isArray(r.browser_counts)?r.browser_counts.map(Number):[];
    if(!counts.length){content.append(row);continue}
    const group=el('details');group.style.cssText='display:block;margin:0;padding:0;background:transparent;border:0;border-bottom:1px solid #e0ebe5;border-radius:0;box-shadow:none';
    const summary=el('summary');summary.style.cssText='list-style:none;cursor:pointer;padding:0;margin:0;display:block;background:transparent;border:0;border-radius:0;box-shadow:none';
    row.style.borderBottom='0';
    const arrow=document.createElementNS('http://www.w3.org/2000/svg','svg');arrow.setAttribute('viewBox','0 0 24 24');arrow.setAttribute('aria-hidden','true');arrow.style.cssText='width:18px;height:18px;display:block;color:#527064;transition:transform .18s ease';const path=document.createElementNS(arrow.namespaceURI,'path');path.setAttribute('d','m6 9 6 6 6-6');path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.8');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');arrow.append(path);row.lastChild.replaceWith(arrow);summary.append(row);group.append(summary);
    const breakdown=el('div');breakdown.style.cssText='padding:4px 8px 12px;display:grid;gap:10px';
    counts.forEach((n,i)=>{
     const item=el('div');item.style.cssText='display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:center';
     const left=detail('Trình duyệt '+String(i+1).padStart(2,'0'));
     const track=el('div');track.style.cssText='height:6px;border-radius:5px;background:#e5f0eb;overflow:hidden';
     const bar=el('div');bar.style.cssText='height:100%;border-radius:5px;background:#39866b;width:'+Math.min(100,100*n/Math.max(1,counts[0]))+'%';
     track.append(bar);left.append(track);item.append(left,el('strong',fmt(n)+' lượt'));breakdown.append(item);
    });
    group.append(breakdown);group.addEventListener('toggle',()=>{arrow.style.transform=group.open?'rotate(180deg)':'rotate(0deg)'});content.append(group)}
   content.append(el('small','Lượt mở cách nhau tối thiểu 30 giây; không lưu IP. Số thứ tự trình duyệt được xếp riêng theo từng chức năng.','muted'));
  }
 }
 buttons.forEach((b,i)=>b.onclick=()=>render(i));render(0);
}

