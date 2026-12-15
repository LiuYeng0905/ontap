import template from './conduct-template.js?v=1';
const activityRows={
 'II.1':[[25,'Hoạt động học thuật, hội thảo, khảo sát'],[26,'Nghiên cứu khoa học, bài báo']],
 'II.2':[[28,'Tham gia cuộc thi'],[29,'Thành viên đội tuyển']],
 'III.1':[[40,'Chính trị, văn nghệ, thể thao']],
 'III.2':[[42,'Tình nguyện, từ thiện','community'],[43,'Công tác xã hội','social'],[44,'Tuyên truyền','outreach'],[45,'Việc tử tế, dũng cảm','kindness'],[46,'Tình nguyện viên cấp trường','school_volunteer'],[47,'Hiến máu','blood']],
 'IV.2':[[53,'Thành viên CLB, đội, nhóm'],[54,'Cộng tác viên tổ chuyên trách']],
 'IV.3':[[56,'Địa chỉ đỏ, bảo tàng, thư viện','heritage'],[57,'Giao lưu, kết nghĩa','exchange'],[58,'Công trình thanh niên','project']],
 'V.3':[[65,'Chứng chỉ tiếng Anh'],[66,'Chứng chỉ tin học'],[67,'Giấy khen cấp trường'],[68,'Bằng khen cấp tỉnh'],[69,'Bằng khen cấp khu vực, Trung ương'],[70,'Tập thể lớp/chi đoàn được khen thưởng']]
};
const point=(entries,c)=>entries.find(e=>e.criterion===c&&e.entry_key==='score');
const n=e=>Math.max(0,Number(e?.points)||0);
const entryId=e=>e.criterion+':'+e.entry_key;
const participation=(v,max)=>v===undefined?'Chưa tự chấm':v===0?'Không tham gia':v===max?'Tham gia đầy đủ (+'+v+' điểm)':'Tự chấm '+v+' điểm';
export function reviewItems(entries){
 const out=[];
 for(const e of entries){const options=activityRows[e.criterion];if(options?.length>1&&!options.some(o=>o[2]&&o[2]===e.activity_type))out.push({id:entryId(e),label:e.criterion+' · '+e.title+' (+'+n(e)+'đ)',options:options.map(([r,l])=>[String(r),l])})}
 if(n(point(entries,'I.1'))===5)out.push({id:'I.1',label:'I.1 · Nội dung được 5 điểm',options:[['11','Chấp hành pháp luật'],['12','Phòng chống tệ nạn xã hội']]});
 const citizen=n(point(entries,'II.3'));if(citizen>0&&citizen<4){const options=[];for(let a=0;a<=2;a++){let b=citizen-a;if(b===0||b===2)options.push([String(a),'Tham gia: '+a+'đ · Bài thu hoạch: '+b+'đ'])}if(options.length>1)out.push({id:'II.3',label:'II.3 · Sinh hoạt công dân ('+citizen+'đ)',options})}
 if(n(point(entries,'IV.1'))===4)out.push({id:'IV.1',label:'IV.1 · Tình nguyện hè',options:[['summer','Tham gia hoạt động hè'],['first','Sinh viên năm nhất']]});
 return out;
}
export function exportCells(entries,semester,stats,answers={}){
 const cells={A7:'- Họ tên sinh viên: __________________    - Lớp: __________    - Khoa: __________\n- Học kỳ: '+semester+'    - Năm học: __________    - Link minh chứng: __________________'};
 const set=(row,val)=>{cells['B'+row]=val};
 for(const [c,opts] of Object.entries(activityRows)){
  const matches=entries.filter(e=>e.criterion===c);
  for(const [r,,type] of opts){
   const list=matches.filter(e=>type&&e.activity_type===type||!opts.some(o=>o[2]&&o[2]===e.activity_type)&&(opts.length===1||answers[entryId(e)]===String(r)));
   if(list.length)set(r,'Tham gia '+list.length+' hoạt động:\n'+list.map((e,i)=>(i+1)+'. '+e.title+' (+'+n(e)+' điểm)').join('\n'));
   else set(r,c==='V.3'||c==='IV.2'||r===29?'Không có':'Không tham gia');
  }
 }
 let p=point(entries,'I.1'),v=n(p),a=v===10?5:v===5&&answers['I.1']==='11'?5:0,b=v-a;
 set(11,!p?'Chưa tự chấm':a?'Chấp hành tốt quy định (+5 điểm)':'Không có điểm');set(12,!p?'Chưa tự chấm':b?'Chấp hành tốt quy định (+5 điểm)':'Không có điểm');cells.D11=a;cells.D12=b;cells.E11=0;cells.E12=0;
 p=point(entries,'I.2');v=n(p);set(14,!p?'Chưa tự chấm':v===15?'Chấp hành tốt (+15 điểm)':'Tự chấm '+v+'/15 điểm');
 for(let r=16;r<=22;r++)set(r,p&&v===15?'Không có':'Chưa ghi nhận chi tiết');
 p=point(entries,'II.3');v=n(p);a=v===4?2:v===3?1:v===1?1:v===2?Number(answers['II.3']||0):0;b=v-a;
 set(31,participation(p?a:undefined,2));set(32,!p?'Chưa tự chấm':b===2?'Bài thu hoạch đạt (+2 điểm)':'Không có điểm');
 p=point(entries,'II.4');v=n(p);for(let r=34;r<=37;r++)set(r,!p?'Chưa tự chấm':v===r-32?'Mức điểm tự chấm: '+v+' điểm':'Không áp dụng');
 p=point(entries,'IV.1');v=n(p);set(50,!p?'Chưa tự chấm':v===0?'Không tham gia':answers['IV.1']==='first'?'Sinh viên năm nhất (+4 điểm)':'Tham gia hoạt động hè (+4 điểm)');
 p=point(entries,'V.1');set(61,participation(p?n(p):undefined,5));
 p=point(entries,'V.2');v=n(p);set(63,!p?'Chưa tự chấm':v===10?'Vai trò cán bộ theo tiêu chí (+10 điểm)':v===8?'Tổ trưởng, tổ phó hoặc nhóm trưởng (+8 điểm)':v===5?'Thành viên lớp (+5 điểm)':'Không có điểm');
 const positions=[[9,[[10,11],[13,14]]],[23,[[24,25],[27,28],[30,31],[33,34]]],[38,[[39,40],[41,42]]],[48,[[49,50],[52,53],[55,56]]],[59,[[60,61],[62,63],[64,65]]]];
 positions.forEach(([g,rs],i)=>{const s=stats.groups[i];cells['D'+g]=s.base;cells['E'+g]=s.extra;rs.forEach(([r,detail],j)=>{const it=s.items[j];cells['D'+r]=it.base;cells['E'+r]=it.extra;if(r!==10){cells['D'+detail]=it.base;cells['E'+detail]=it.extra}})});
 cells.D71=stats.base;cells.E71=stats.extra;cells.C72=stats.total;
 return cells;
}
const esc=s=>String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const encoder=new TextEncoder();
function sheetXml(cells){
 let sheet=template['xl/worksheets/sheet1.xml'];
 for(const [addr,val] of Object.entries(cells)){
  const re=new RegExp('<c\\b([^>]*\\br="'+addr+'"[^>]*?)(?:\\s*/>|>([\\s\\S]*?)</c>)');
  if(!re.test(sheet))throw Error('Thiếu ô '+addr+' trong mẫu.');
  sheet=sheet.replace(re,(_,attrs,body)=>{attrs=attrs.replace(/\s+t="[^"]*"/g,'');const formula=(body||'').match(/<f(?:\s[^>]*)?>[\s\S]*?<\/f>/)?.[0];if(typeof val==='number')return '<c'+attrs+'>'+(addr==='C72'?'<f>MIN(100,D71+E71)</f>':formula||'')+'<v>'+val+'</v></c>';return '<c'+attrs+' t="inlineStr"><is><t xml:space="preserve">'+esc(val)+'</t></is></c>'});
 }
 // Keep original template row sizes unless a long activity list needs extra space.
 for(const [addr,val] of Object.entries(cells)){if(!addr.startsWith('B')||typeof val!=='string')continue;const row=addr.slice(1),lines=val.split('\n').reduce((a,l)=>a+Math.max(1,Math.ceil(l.length/48)),0),needed=Math.min(409,lines*16+10);
 sheet=sheet.replace(new RegExp('<row r="'+row+'"[^>]*>'),tag=>{const h=Number(tag.match(/\bht="([^"]+)"/)?.[1]||18);return needed>h?tag.replace(/\sht="[^"]*"/,'').replace(/\scustomHeight="[^"]*"/,'').replace('>',' ht="'+needed+'" customHeight="1">'):tag})}
 sheet=sheet.replace(/topLeftCell="A8"/,'topLeftCell="A1"').replace(/topLeftCell="A67"/,'topLeftCell="A2"').replace(/activeCell="G69" sqref="G69"/,'activeCell="A8" sqref="A8"');
 return sheet;
}
const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0});
function crc(bytes){let n=0xffffffff;for(const b of bytes)n=crcTable[(n^b)&255]^(n>>>8);return (n^0xffffffff)>>>0}
function zip(files){const parts=[],central=[];let offset=0,total=0;for(const [path,value] of Object.entries(files)){const name=encoder.encode(path),data=encoder.encode(value),sum=crc(data),h=new Uint8Array(30+name.length),v=new DataView(h.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,2048,true);v.setUint16(12,33,true);v.setUint32(14,sum,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,name.length,true);h.set(name,30);parts.push(h,data);const c=new Uint8Array(46+name.length),d=new DataView(c.buffer);d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,2048,true);d.setUint16(14,33,true);d.setUint32(16,sum,true);d.setUint32(20,data.length,true);d.setUint32(24,data.length,true);d.setUint16(28,name.length,true);d.setUint32(42,offset,true);c.set(name,46);central.push(c);offset+=h.length+data.length;total+=c.length}
 const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,central.length,true);e.setUint16(10,central.length,true);e.setUint32(12,total,true);e.setUint32(16,offset,true);return new Blob([...parts,...central,end],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})}
export function makeConductExcel(entries,semester,stats,answers){return zip({...template,'xl/worksheets/sheet1.xml':sheetXml(exportCells(entries,semester,stats,answers))})}
export function downloadConductExcel(entries,semester,stats,answers){const blob=makeConductExcel(entries,semester,stats,answers),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Diem-ren-luyen-HK'+semester+'.xlsx';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
