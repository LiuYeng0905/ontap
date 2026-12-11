export function createStudentRecorder({getDb,getProfile,storage=()=>localStorage,now=Date.now}){
  let busy=false,attempted=new Set();
  return async function record(){
    const p=getProfile();
    if(!p?.active||p.must_change||p.role!=='student'||busy)return;
    const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date(now()));
    const key='hoho.access.student:'+p.id;
    const attemptKey=key+':'+day;
    if(attempted.has(attemptKey))return;
    try{if(storage().getItem(key)===day)return}catch{}
    attempted.add(attemptKey);busy=true;
    try{
      const {error}=await getDb().rpc('hoho_record_student');
      if(!error)try{storage().setItem(key,day)}catch{}
    }catch{}finally{busy=false}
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
