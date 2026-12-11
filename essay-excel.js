// Read only the text cells of the Hoho XLSX template. No file upload or external library.
const MAX_FILE=4*1024*1024,MAX_XML=8*1024*1024;
export async function unzipXlsx(buffer){
 const a=new Uint8Array(buffer),v=new DataView(a.buffer,a.byteOffset,a.byteLength),u16=p=>v.getUint16(p,true),u32=p=>v.getUint32(p,true);
 if(a.length>MAX_FILE||a.length<22)throw Error('File Excel không hợp lệ hoặc lớn hơn 4 MB.');
 let end=-1;for(let p=a.length-22;p>=Math.max(0,a.length-65557);p--)if(u32(p)===0x06054b50&&p+22+u16(p+20)===a.length){end=p;break}
 if(end<0||u16(end+4)||u16(end+6))throw Error('File .xlsx không hợp lệ.');
 const n=u16(end+10),files=new Map();let p=u32(end+16);if(n>300)throw Error('File Excel quá phức tạp.');
 const dec=new TextDecoder();
 for(let i=0;i<n;i++){if(p+46>a.length||u32(p)!==0x02014b50)throw Error('File Excel bị hỏng.');const flags=u16(p+8),method=u16(p+10),compressed=u32(p+20),size=u32(p+24),nl=u16(p+28),xl=u16(p+30),cl=u16(p+32),offset=u32(p+42);if(p+46+nl+xl+cl>a.length)throw Error('File Excel bị hỏng.');const name=dec.decode(a.subarray(p+46,p+46+nl));p+=46+nl+xl+cl;if(!name.endsWith('.xml')&&!name.endsWith('.rels'))continue;if(files.has(name)||flags&1||size>MAX_XML||offset+30>a.length||u32(offset)!==0x04034b50)throw Error('File Excel không được hỗ trợ.');const start=offset+30+u16(offset+26)+u16(offset+28);if(start+compressed>a.length)throw Error('File Excel bị hỏng.');files.set(name,{method,size,bytes:a.subarray(start,start+compressed)})}
 return async name=>{const f=files.get(name);if(!f)return null;let out;if(f.method===0){out=f.bytes;if(out.length!==f.size)throw Error('File Excel bị hỏng.')}else if(f.method===8){let stream;try{stream=new Blob([f.bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))}catch{throw Error('Trình duyệt chưa hỗ trợ đọc Excel. Hãy dùng Chrome, Edge hoặc Safari phiên bản mới.')}const reader=stream.getReader(),chunks=[];let count=0;try{while(true){const {value,done}=await reader.read();if(done)break;count+=value.length;if(count>f.size||count>MAX_XML)throw Error('File Excel quá lớn hoặc bị hỏng.');chunks.push(value)}}finally{await reader.cancel().catch(()=>{})}if(count!==f.size)throw Error('File Excel bị hỏng.');out=new Uint8Array(count);let off=0;for(const c of chunks){out.set(c,off);off+=c.length}}else throw Error('Định dạng nén không hỗ trợ.');return dec.decode(out)}
}
const xml=s=>{if(!s||/<!DOCTYPE|<!ENTITY/i.test(s))throw Error('File Excel thiếu dữ liệu hoặc không hợp lệ.');const d=new DOMParser().parseFromString(s,'application/xml');if(d.getElementsByTagName('parsererror').length)throw Error('Dữ liệu Excel bị hỏng.');return d};
const elements=(e,name)=>Array.from(e.getElementsByTagNameNS('*',name));
const textValue=e=>elements(e,'t').map(t=>t.textContent).join('');
const headers=['Câu hỏi','Đáp án','Gợi ý','Ý tự chấm','Lưu ý'];
const norm=s=>String(s??'').trim().normalize('NFC').toLocaleLowerCase('vi');
export function parseRows(rows,makeId=()=>crypto.randomUUID()){
 const header=rows.find(r=>r.number===1);if(!header)throw Error('Thiếu dòng tiêu đề 1.');
 const idx=headers.map(h=>header.cells.findIndex(c=>norm(c)===norm(h)));
 if(idx.slice(0,4).some(i=>i<0))throw Error('Thiếu cột bắt buộc: Câu hỏi, Đáp án, Gợi ý, Ý tự chấm. Dùng file mẫu.');
 const out=[];
 for(const r of rows.filter(r=>r.number>1)){const values=idx.map(i=>i<0?'':String(r.cells[i]??'').trim());if(values.every(x=>!x))continue;
  const [question,answer,hint,raw,warning]=values,criteria=raw.split(/\r?\n|\r/).map(x=>x.trim()).filter(Boolean);
  if(!question||!answer||!hint||!criteria.length)throw Error('Dòng '+r.number+': thiếu câu hỏi, đáp án, gợi ý hoặc ý tự chấm.');
  if(values.some(x=>x.length>32767))throw Error('Dòng '+r.number+': nội dung quá dài.');
  out.push({id:makeId(),question,answer,hint,criteria,warning});if(out.length>100)throw Error('Tối đa 100 câu mỗi bài.');
 }
 if(!out.length)throw Error('Chưa có câu hỏi. Hãy nhập dữ liệu từ dòng 2.');
 return out;
}
export async function readEssayExcel(file){
 if(!/\.xlsx$/i.test(file.name)||file.size>MAX_FILE)throw Error('Chọn file .xlsx tối đa 4 MB.');
 const get=await unzipXlsx(await file.arrayBuffer()),workbook=xml(await get('xl/workbook.xml')),rels=xml(await get('xl/_rels/workbook.xml.rels'));
 const sheet=elements(workbook,'sheet').find(s=>s.getAttribute('name')==='Cau hoi');if(!sheet)throw Error('Không tìm thấy sheet Cau hoi. Dùng file mẫu.');
 const rid=sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id')||sheet.getAttribute('r:id');
 const rel=elements(rels,'Relationship').find(x=>x.getAttribute('Id')===rid);if(!rel||rel.getAttribute('TargetMode')==='External')throw Error('Không đọc được sheet Cau hoi.');
 const target=rel.getAttribute('Target');if(!target)throw Error('Thiếu sheet Cau hoi.');
 const path=target.startsWith('/')?target.slice(1):'xl/'+target;if(!/^xl\/worksheets\/[^/]+\.xml$/.test(path))throw Error('Đường dẫn sheet không hợp lệ.');
 const ss=await get('xl/sharedStrings.xml'),strings=ss?elements(xml(ss),'si').map(textValue):[];
 const rows=elements(xml(await get(path)),'row').map(r=>{const number=Number(r.getAttribute('r')),cells=[];
  for(const c of elements(r,'c')){const address=c.getAttribute('r')||'',match=address.match(/^([A-Z]+)\d+$/);if(!match)continue;let col=0;for(const ch of match[1])col=col*26+ch.charCodeAt(0)-64;if(col>100)continue;if(elements(c,'f').length)throw Error('Ô '+address+': chỉ nhập văn bản, không dùng công thức.');const type=c.getAttribute('t'),value=elements(c,'v')[0]?.textContent??'';cells[col-1]=type==='s'?strings[Number(value)]??'':type==='inlineStr'?textValue(c):value}
  return {number,cells};
 });
 return parseRows(rows);
}
