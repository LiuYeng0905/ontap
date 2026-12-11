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
  for(const [label,value,hint] of [
    ['Lượt truy cập',fmt(data.visits),'Số phiên mở trang'],
    ['Khách riêng biệt',fmt(data.browsers),'Số trình duyệt khác nhau'],
    ['Học viên truy cập',fmt(data.students),'Số tài khoản đã đăng nhập']
  ]){
    const box=el('div',undefined,'access-metric');box.append(el('span',label),el('strong',value),el('small',hint));grid.append(box)
  }
  host.replaceChildren(grid);
  if(Array.isArray(data.student_ranking)){
    const title=el('h3','Thống kê theo học viên');title.style.margin='24px 0 6px';host.append(title,el('small','Phiên truy cập cách nhau tối thiểu 30 phút · Dữ liệu cũ ghi tối đa 1 lần/ngày.'));
    const max=Math.max(1,...data.student_ranking.map(r=>Number(r.sessions||0)));
    for(const [i,r] of data.student_ranking.entries()){
      const line=el('div');line.style.cssText='display:grid;grid-template-columns:28px minmax(0,1fr) auto;gap:10px;align-items:center;padding:12px 0;border-bottom:1px solid #e0ebe5';
      const index=el('span',String(i+1)+'.');index.style.color='#64776b';
      const info=el('div');info.style.cssText='display:grid;gap:5px;min-width:0';info.append(el('strong',r.full_name||r.student_code),el('small',r.last_seen?'Gần nhất: '+new Date(r.last_seen).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}):'Chưa truy cập trong kỳ'));
      const p=el('progress');p.max=max;p.value=Number(r.sessions||0);p.style.cssText='width:100%;height:6px;accent-color:#176b50';info.append(p);
      const count=el('div');count.style.cssText='display:grid;gap:4px;text-align:right;white-space:nowrap;color:#176b50';count.append(el('strong',fmt(r.sessions)+' lượt'),el('small',fmt(r.days)+' ngày'));line.append(index,info,count);host.append(line);
    }
  }
  const title=el('h3','Mức độ sử dụng chức năng');title.style.margin='24px 0 6px';host.append(title);
  host.append(el('small','Lượt mở cách nhau ít nhất 30 giây · Người dùng ước tính theo trình duyệt, không lưu IP.'));
  if(!Array.isArray(data.features)){host.append(el('p','Cần cập nhật SQL thống kê để kích hoạt mục này.','muted'));return}
  const names={study:'Ôn tập',grade_calc:'Tính điểm môn học',attendance:'Theo dõi số tiết nghỉ',timetable:'Thời khóa biểu',grade_lookup:'Tra cứu điểm',wrong:'Ôn câu sai',history:'Lịch sử ôn tập',reports:'Góp ý của tôi',exam:'Thi thử',exam_schedule:'Lịch ôn thi'};
  const rows=Object.entries(names).map(([id,label])=>({label,...data.features.find(r=>r.feature===id)})).sort((a,b)=>(b.opens||0)-(a.opens||0));
  const max=Math.max(1,...rows.map(r=>Number(r.opens||0))),total=rows.reduce((s,r)=>s+Number(r.opens||0),0);
  for(const r of rows){
    const line=el('div');line.style.cssText='padding:12px 0;border-bottom:1px solid #e0ebe5';
    const head=el('div');head.style.cssText='display:flex;justify-content:space-between;gap:12px;align-items:center';
    head.append(el('strong',r.label),el('span',fmt(r.opens)+' lượt · '+fmt(r.browsers)+' trình duyệt'));
    const progress=el('progress');progress.max=max;progress.value=Number(r.opens||0);progress.style.cssText='width:100%;height:8px;accent-color:#689b99';
    line.append(head,progress,el('small',total?Math.round(Number(r.opens||0)*100/total)+'% lượt mở':'0% lượt mở'));host.append(line);
  }
  host.append(el('small','Các mục dẫn ra website khác chỉ tính lượt mở từ Hoho Study Hub.'));
}
