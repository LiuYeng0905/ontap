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
 let semester=3,cache=new Map(),groupIndex=-1,criterionIndex=-1,busy=false,request=0,disposed=false,lastLoaded=0;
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
  cache.set(term,result.data||[]);lastLoaded=Date.now();render();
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
 function move(g=-1,c=-1){
  if(busy)return;
  groupIndex=g;criterionIndex=c;
  history.pushState({...history.state,hohoConductView:{g,c}},'');
  render();window.scrollTo(0,0);
 }
 function readView(){const v=history.state?.hohoConductView;groupIndex=Number.isInteger(v?.g)&&groups[v.g]?v.g:-1;criterionIndex=groupIndex>=0&&Number.isInteger(v?.c)&&groups[groupIndex][2][v.c]?v.c:-1}
 function status(){const s=el('p','','conduct-status');s.setAttribute('role','status');host.append(s)}
 function scoreCard(value,max,label,extra=0){
  const root=el('div',undefined,'conduct-summary');root.append(el('span',label));
  const score=el('div',undefined,'conduct-total');score.append(el('strong',String(value)),el('span',' / '+max));root.append(score);
  const bar=el('div',undefined,'conduct-bar'),fill=el('div');fill.style.width=Math.min(100,100*value/max)+'%';bar.append(fill);root.append(bar);
  if(extra)root.append(el('span','+'+extra+' điểm vượt khung','conduct-extra'));
  return root;
 }
 function navRow(label,value,fn){const b=button('',fn,'conduct-nav-row');b.append(el('span',label),el('strong',value),el('span','›','conduct-arrow'));return b}
 function guide(c){const d=el('details',undefined,'conduct-guide');d.append(el('summary','Cách tính điểm'),el('p',c[3]));return d}
 function entryForm(c,existing){
  const f=el('form',undefined,'conduct-editor');
  const name=el('input');name.type='text';name.placeholder='VD: Hỗ trợ khám sức khỏe';name.required=true;name.maxLength=160;name.value=existing?.title||'';
  const nameLabel=el('label','Tên phong trào');nameLabel.append(name);
  const points=el('input');points.type='number';points.min='1';points.max='100';points.step='1';points.required=true;points.placeholder='0';points.value=existing?.points??'';points.inputMode='numeric';
  const pointLabel=el('label','Số điểm được cộng');pointLabel.append(points);
  const actions=el('div',undefined,'conduct-editor-actions'),add=el('button','Lưu');add.type='submit';
  actions.append(button('Hủy',render,'conduct-secondary'),add);f.append(nameLabel,pointLabel,actions);
  const key=existing?.entry_key||crypto.randomUUID();
  f.onsubmit=e=>{e.preventDefault();const value=Number(points.value);if(!name.value.trim()||!Number.isInteger(value)||value<1||value>100)return;void save(c[0],key,name.value.trim(),value)};
  return f;
 }
 function showEditor(c,existing){
  const formArea=host.querySelector('.conduct-form-area');if(!formArea)return;formArea.replaceChildren(entryForm(c,existing));formArea.querySelector('input')?.focus();
 }
 function directScore(c){
  const r=rows().find(e=>e.criterion===c[0]&&e.entry_key==='score'),value=r?.points??0;
  const choices={'I.1':[0,5,10],'II.3':[0,1,2,3,4],'II.4':[0,2,3,4,5],'IV.1':[0,4],'V.1':[0,1,2,3,4,5],'V.2':[0,5,8,10]}[c[0]];
  const wrap=el('div',undefined,'conduct-direct');wrap.append(el('h3','Chọn điểm tự chấm'));
  if(choices){const grid=el('div',undefined,'conduct-options');for(const n of choices){const b=button(n+'đ',()=>{if(n!==value)void save(c[0],'score','',n)});b.setAttribute('aria-pressed',String(n===value));grid.append(b)}wrap.append(grid)}
  else{
   const input=el('input');input.type='number';input.min='0';input.max=String(c[2]);input.step='1';input.value=value;input.inputMode='numeric';input.setAttribute('aria-label','Điểm tự chấm '+c[0]);
   const f=el('form',undefined,'conduct-direct-form'),submit=el('button','Lưu');submit.type='submit';f.append(input,submit);const commit=()=>{const n=Number(input.value);if(input.value!==''&&Number.isInteger(n)&&n>=0&&n<=c[2]&&n!==value)void save(c[0],'score','',n)};f.onsubmit=e=>{e.preventDefault();commit()};input.onchange=commit;wrap.append(f)
  }
  return wrap;
 }
 function render(){
  if(!valid())return;
  const s=calculateConduct(rows());host.replaceChildren();
  const header=el('div',undefined,'conduct-line');
  if(groupIndex<0){
   header.append(el('h2','Điểm rèn luyện'));const select=el('select');select.setAttribute('aria-label','Học kỳ');for(let n=1;n<=6;n++){const o=el('option','HK '+n);o.value=n;select.append(o)}select.value=semester;select.onchange=()=>{semester=Number(select.value);try{localStorage.setItem('hoho-conduct-semester:'+userId,semester)}catch{}void load()};header.append(select);host.append(header,scoreCard(s.total,100,'Điểm hiện tại',s.extra));
   const labels=['Nội quy','Học tập','Phong trào','Cộng đồng','Trách nhiệm và thành tích'];groups.forEach((g,i)=>host.append(navRow(g[0]+'. '+labels[i],s.groups[i].base+'/'+s.groups[i].max,()=>move(i))));
   host.append(el('p','Điểm tự đánh giá, không phải điểm chính thức.','conduct-note'));status();return;
  }
  const g=groups[groupIndex],v=s.groups[groupIndex];
  if(criterionIndex<0){
   header.append(el('h2',g[0]+'. '+g[1]));host.append(header,scoreCard(v.base,v.max,'Điểm đã có',v.extra));
   g[2].forEach((c,j)=>host.append(navRow(c[0]+' · '+c[1],v.items[j].base+'/'+c[2],()=>move(groupIndex,j))));status();return;
  }
  const c=g[2][criterionIndex],stat=v.items[criterionIndex];header.append(el('h2',c[0]+' · '+c[1]));host.append(header,scoreCard(stat.base,c[2],'Điểm đã có',stat.extra));
  if(c[4])host.append(directScore(c));
  else{
   const items=rows().filter(e=>e.criterion===c[0]),list=el('div',undefined,'conduct-entries');
   if(!items.length)list.append(el('p','Chưa có phong trào','conduct-empty'));
   for(const r of items){const line=el('div',undefined,'conduct-entry');const data=el('div',undefined,'conduct-entry-name');data.append(el('strong',r.title),el('span','+'+r.points+' điểm'));line.append(data,button('Sửa',()=>showEditor(c,r),'conduct-small'),button('Xóa',()=>{if(confirm('Xóa phong trào này?'))void save(c[0],r.entry_key,r.title,r.points,true)},'conduct-small'));list.append(line)}
   const area=el('div',undefined,'conduct-form-area');area.append(button('+ Thêm phong trào',()=>showEditor(c),'conduct-add'));host.append(list,area);
  }
  host.append(guide(c));status();
 }
 return {open:()=>{readView();return load(!cache.has(semester)||Date.now()-lastLoaded>30000)},back:()=>{if(busy)return true;if(groupIndex<0)return false;history.back();return true},clear:()=>{disposed=true;request++;host.replaceChildren();cache.clear()}};
}
