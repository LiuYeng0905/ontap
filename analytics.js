// No raw URLs, IP addresses, email addresses or user agents are stored.
export function createAccessTracker({getDb,getProfile,getFeature,visible=()=>!document.hidden,now=Date.now,device=()=>matchMedia('(pointer: coarse)').matches?'mobile':'desktop'}){
  let last=0, user=null, day='', seen=new Set(), busy=false, generation=0;
  function reset(){generation++;last=0;user=null;day='';seen=new Set();busy=false}
  async function record(){
    const p=getProfile();
    if(!p?.active||p.must_change||p.role!=='student'||!visible()||busy)return;
    const ts=now(), today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date(ts));
    if(user!==p.id||day!==today){reset();user=p.id;day=today}
    const feature=getFeature(), kind=device(), key=feature+':'+kind;
    if(last&&ts-last<300000&&seen.has(key))return;
    const current=generation;busy=true;
    try{
      const {error}=await getDb().rpc('hoho_record_access',{p_feature:feature,p_device:kind});
      if(current===generation){last=ts;seen.add(key)}
    }catch{if(current===generation){last=ts;seen.add(key)}}finally{if(current===generation)busy=false}
  }
  return {record,reset};
}
export function renderAnalytics(host,data){
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
  const fmt=n=>Number(n||0).toLocaleString('vi-VN');
  host.replaceChildren();
  const grid=el('div',undefined,'access-metrics');
  const delta=data.yesterday?Math.round((data.today-data.yesterday)/data.yesterday*100):null;
  for(const [label,value,hint] of [
    ['Lượt truy cập hôm nay',fmt(data.today),delta===null?'Chưa có mốc so sánh':(delta>0?'+':'')+delta+'% so với hôm qua'],
    ['Học viên hoạt động hôm nay',fmt(data.active)+' / '+fmt(data.students),'Tài khoản không trùng lặp'],
    ['Tổng lượt truy cập',fmt(data.total),'Từ khi bật thống kê'],
    ['Đang trực tuyến',fmt(data.online),'Trang đang mở trong 10 phút qua (ước tính)']
  ]){
    const box=el('div',undefined,'access-metric');box.append(el('span',label),el('strong',value),el('small',hint));grid.append(box)
  }
  host.append(grid,el('p','Học viên không trùng lặp trong khoảng chọn: '+fmt(data.unique),'access-note'),el('h3','Lượt truy cập theo ngày'));
  const chart=el('div',undefined,'access-chart');const max=Math.max(1,...data.daily.map(d=>Number(d.visits)));
  for(const d of data.daily){
    const row=el('div',undefined,'access-bar-row'),track=el('div',undefined,'access-track'),bar=el('div',undefined,'access-fill');
    bar.style.width=(Number(d.visits)/max*100)+'%';track.append(bar);
    row.append(el('span',d.day.slice(8,10)+'/'+d.day.slice(5,7)),track,el('b',fmt(d.visits)));chart.append(row)
  }
  host.append(chart);
  function breakdown(title,values,labels){
    host.append(el('h3',title));const total=Object.values(values).reduce((n,v)=>n+Number(v),0);
    if(!total){host.append(el('p','Chưa có dữ liệu.','access-note'));return}
    for(const [key,value] of Object.entries(values).sort((a,b)=>b[1]-a[1])){
      const row=el('div',undefined,'access-bar-row'),track=el('div',undefined,'access-track'),bar=el('div',undefined,'access-fill');
      const pct=Math.round(Number(value)/total*100);bar.style.width=pct+'%';track.append(bar);row.append(el('span',labels[key]||key),track,el('b',pct+'%'));host.append(row)
    }
  }
  breakdown('Tính năng được sử dụng',data.features,{study:'Ôn tập',wrong:'Ôn câu sai',exam:'Thi thử',history:'Lịch sử',reports:'Góp ý',account:'Tài khoản'});
  breakdown('Thiết bị sử dụng (ước tính)',data.devices,{mobile:'Điện thoại / cảm ứng',desktop:'Máy tính / chuột'});
  host.append(el('p','Tỷ lệ tính theo số ngày-học viên sử dụng từng tính năng hoặc loại thiết bị, không phải số lần bấm.','access-note'));
}
