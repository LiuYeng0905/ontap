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
    ['Tổng lượt truy cập',fmt(data.visits),'Số phiên mở trang'],
    ['Khách truy cập riêng biệt',fmt(data.browsers),'Ước tính theo trình duyệt, gồm cả học viên'],
    ['Học viên đã đăng nhập',fmt(data.students),'Số tài khoản khác nhau']
  ]){
    const box=el('div',undefined,'access-metric');box.append(el('span',label),el('strong',value),el('small',hint));grid.append(box)
  }
  host.replaceChildren(grid);
}
