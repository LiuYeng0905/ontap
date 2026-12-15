export const groups=[
 ['I','Chấp hành nội quy',[['I.1','Chấp hành pháp luật',10,'Chấp hành tốt: 5 + 5 điểm.',true],['I.2','Nội quy nhà trường',15,'Chấp hành tốt: 15 điểm; tự trừ điểm vi phạm theo quy định.',true]]],
 ['II','Học tập',[['II.1','Hoạt động học thuật',6,'Hội thảo, tập huấn: 3đ; khảo sát: 2đ; nghiên cứu: 5đ.'],['II.2','Tham gia cuộc thi',5,'Cuộc thi hoặc đội tuyển: 4đ.'],['II.3','Sinh hoạt công dân',4,'Tham gia đầy đủ và bài thu hoạch đạt: 4đ; trừ điểm vắng.',true],['II.4','Kết quả học tập',5,'Điểm TB kỳ 5–<7: 2đ; 7–<8: 3đ; 8–<9: 4đ; từ 9: 5đ.',true]]],
 ['III','Hoạt động phong trào',[['III.1','Chính trị, văn nghệ, thể thao',10,'Hoạt động do trường tổ chức hoặc huy động: 3đ/lượt.'],['III.2','Tình nguyện, công tác xã hội',10,'Tình nguyện: 3đ; tuyên truyền: 1–2đ; hiến máu: 6đ; việc tốt theo quy định.']]],
 ['IV','Quan hệ cộng đồng',[['IV.1','Tình nguyện hè',4,'Hoạt động hè hoặc sinh viên năm nhất theo quy định: 4đ.',true],['IV.2','CLB, đội, nhóm',3,'Thành viên hoặc cộng tác viên: 2đ.'],['IV.3','Công trình thanh niên',8,'Địa chỉ đỏ, giao lưu: 3đ; công trình: 2–4đ.']]],
 ['V','Trách nhiệm và thành tích',[['V.1','Sinh hoạt lớp, chi đoàn',5,'Tham gia đầy đủ: 5đ; trừ 1đ/lần vắng.',true],['V.2','Vai trò trong lớp và đoàn thể',10,'Ban cán sự/BCH: 10đ; tổ trưởng/phó, nhóm trưởng thực tập: 8đ; thành viên: 5đ.',true],['V.3','Khen thưởng',5,'Chứng chỉ: 3đ; giấy khen: 3đ; bằng khen tỉnh: 4đ; trung ương hoặc tập thể: 5đ.']]]
];
export function calculateConduct(entries){
 const totals=groups.map(g=>{const items=g[2].map(c=>{const raw=entries.filter(e=>e.criterion===c[0]).reduce((a,e)=>a+Math.max(0,Number(e.points)||0),0);return {raw,base:Math.min(raw,c[2]),extra:c[4]?0:Math.max(0,raw-c[2])}});return {items,base:items.reduce((a,i)=>a+i.base,0),extra:items.reduce((a,i)=>a+i.extra,0),max:g[2].reduce((a,c)=>a+c[2],0)}});
 const base=totals.reduce((a,g)=>a+g.base,0),extra=Math.min(10,totals.reduce((a,g)=>a+g.extra,0));
 return {groups:totals,base,extra,total:Math.min(100,base+extra)};
}
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
const button=(label,fn,cls)=>{const b=el('button',label,cls);b.type='button';b.onclick=fn;return b};
export function createConduct({host,db,userId,isCurrent}){
 let semester=3,cache=new Map(),opened=new Set(),busy=false,request=0,disposed=false;
 try{const v=Number(localStorage.getItem('hoho-conduct-semester:'+userId));if(v>=1&&v<=6)semester=v}catch{}
 const valid=()=>!disposed&&isCurrent();
 const rows=()=>cache.get(semester)||[];
 const setStatus=(msg)=>{const s=host.querySelector('.conduct-status');if(s)s.textContent=msg};
 async function load(force=false){
  const term=semester,seq=++request;
  if(!force&&cache.has(term)){render();return}
  host.replaceChildren(el('p','Đang tải điểm rèn luyện…','muted'));
  const result=await db.from('study_conduct_entries').select('criterion,entry_key,title,points').eq('user_id',userId).eq('semester',term).order('entry_key');
  if(!valid()||seq!==request)return;
  if(result.error){host.replaceChildren(el('p','Chưa tải được điểm rèn luyện.'),button('Thử lại',()=>load(true)));return}
  cache.set(term,result.data||[]);render();
 }
 async function save(c,key,title,points,isDelete=false){
  if(busy||!valid())return false;
  busy=true;const term=semester;
  host.querySelectorAll('input,button,select').forEach(n=>n.disabled=true);setStatus('Đang lưu…');
  try{
   const table=db.from('study_conduct_entries');
   const record={user_id:userId,semester:term,criterion:c,entry_key:key,title,points};
   const result=isDelete?await table.delete().eq('user_id',userId).eq('semester',term).eq('criterion',c).eq('entry_key',key):await table.upsert(record,{onConflict:'user_id,semester,criterion,entry_key'});
   if(result.error)throw result.error;
   if(!valid())return false;
   const next=(cache.get(term)||[]).filter(e=>e.criterion!==c||e.entry_key!==key);
   if(!isDelete)next.push({criterion:c,entry_key:key,title,points});
   cache.set(term,next);render();setStatus('Đã lưu');return true;
  }catch{if(valid()){setStatus('Chưa lưu được. Vui lòng thử lại.');host.querySelectorAll('input,button,select').forEach(n=>n.disabled=false)}return false}
  finally{busy=false}
 }
 function entryForm(c,existing){
  const f=el('form',undefined,'conduct-form');
  const name=el('input');name.type='text';name.placeholder='Tên hoạt động';name.required=true;name.maxLength=160;name.value=existing?.title||'';name.setAttribute('aria-label','Tên hoạt động');
  const points=el('input');points.type='number';points.min='1';points.max='100';points.step='1';points.required=true;points.placeholder='Điểm';points.value=existing?.points??'';points.setAttribute('aria-label','Điểm hoạt động');
  const add=el('button',existing?'Lưu':'Thêm');add.type='submit';
  f.append(name,points,add);
  f.onsubmit=e=>{e.preventDefault();const value=Number(points.value);if(!name.value.trim()||!Number.isInteger(value)||value<1||value>100)return;void save(c[0],existing?.entry_key||crypto.randomUUID(),name.value.trim(),value)};
  return f;
 }
 function section(c,stat){
  const box=el('div',undefined,'conduct-criterion'),header=el('div',undefined,'conduct-line');header.append(el('strong',c[0]+' · '+c[1]),el('b',stat.base+'/'+c[2]+'đ'));box.append(header,el('p',c[3],'conduct-rule'));
  if(c[4]){
   const r=rows().find(e=>e.criterion===c[0]&&e.entry_key==='score');const input=el('input');input.type='number';input.min='0';input.max=String(c[2]);input.step='1';input.placeholder='0';input.value=r?.points??'';input.setAttribute('aria-label','Điểm tự chấm '+c[0]);
   const label=el('label','Điểm tự chấm','conduct-score');label.append(input);box.append(label);
   input.onchange=()=>{const n=Number(input.value);if(!Number.isInteger(n)||n<0||n>c[2]){input.reportValidity();return}if(n!==(r?.points??0))void save(c[0],'score','',n)};
  }else{
   for(const r of rows().filter(e=>e.criterion===c[0])){
    const line=el('div',undefined,'conduct-entry'),name=el('span',r.title),point=el('b','+'+r.points+'đ');line.append(name,point,button('Sửa',()=>line.replaceWith(entryForm(c,r)),'conduct-small'),button('Xóa',()=>{if(confirm('Xóa hoạt động này?'))void save(c[0],r.entry_key,r.title,r.points,true)},'conduct-small'));box.append(line);
   }
   box.append(entryForm(c));
  }
  return box;
 }
 function render(){
  if(!valid())return;
  const s=calculateConduct(rows());host.replaceChildren();
  const header=el('div',undefined,'conduct-line');header.append(el('h2','Điểm rèn luyện'));const select=el('select');select.setAttribute('aria-label','Học kỳ');for(let n=1;n<=6;n++){const o=el('option','Học kỳ '+n);o.value=n;select.append(o)}select.value=semester;select.onchange=()=>{semester=Number(select.value);opened.clear();try{localStorage.setItem('hoho-conduct-semester:'+userId,semester)}catch{}void load()};header.append(select);host.append(header);
  const summary=el('div',undefined,'conduct-summary');summary.append(el('span','Điểm tự đánh giá'),el('strong',s.total+' / 100'));const bar=el('div',undefined,'conduct-bar'),fill=el('div');fill.style.width=s.total+'%';bar.append(fill);summary.append(bar);const meta=el('div',undefined,'conduct-line');meta.append(el('span','Vượt khung: '+s.extra+'/10'),el('span','Còn thiếu: '+(100-s.total)));summary.append(meta);host.append(summary,el('p','Tự đánh giá, không phải điểm chính thức.','conduct-note'));
  groups.forEach((g,i)=>{const v=s.groups[i],d=el('details',undefined,'conduct-group');d.open=opened.has(g[0]);d.ontoggle=()=>d.open?opened.add(g[0]):opened.delete(g[0]);const sum=el('summary');sum.append(el('span',g[0]+'. '+g[1]),el('b',v.base+'/'+v.max+'đ'));d.append(sum);g[2].forEach((c,j)=>d.append(section(c,v.items[j])));host.append(d)});
  const status=el('p','','conduct-status');status.setAttribute('role','status');host.append(status);
 }
 return {open:()=>load(true),clear:()=>{disposed=true;request++;host.replaceChildren();cache.clear()}};
}
