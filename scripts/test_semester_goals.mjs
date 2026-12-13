import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
import {mergeAttempts} from '../lesson-attempts.js';
import {parseScore,defaultSemester,newSemester,makeSubject,subjectResult,semesterResult,goalStatus,mergeGradePlans,composeCatalogPlans,retainPrivateSubjects,createSemesterGoals} from '../semester-goals.js';
const seed=defaultSemester();
const catalog=[{id:"hk3",title:"Học kỳ 3",position:3,study_grade_subjects:seed.subjects.map((s,i)=>({id:s.id,semester_id:"hk3",name:s.name,credits:s.credits,exam_mode:s.examMode,position:i+1,archived:false}))}];
assert.equal(seed.subjects.length,7);
assert.equal(semesterResult(seed).totalCredits,21);
assert.equal(semesterResult(seed).average,null);
assert.equal(parseScore(''),null);assert.equal(parseScore('8,25'),8.25);assert.equal(parseScore('0'),0);assert.equal(parseScore('10'),10);
for(const invalid of ['-1','11','3x','9.999','1e1','Infinity'])assert.equal(parseScore(invalid),undefined);
const a=makeSubject('a','A',2);
a.actual={hs1_1:8,hs1_2:9,hs2_1:7,hs2_2:0,lt:8};a.forecast={hs1_1:10,hs2_2:10,hs2_3:10,th:9};
assert.deepEqual(subjectResult(a),{tbkt:5.2,exam:8,hp:6.9});
assert.deepEqual(subjectResult(a,true),{tbkt:6.4,exam:8.5,hp:7.7});
a.examMode="30-70";assert.deepEqual(subjectResult(a,true),{tbkt:6.4,exam:8.5,hp:7.7});
const b=makeSubject('b','B',3), c=makeSubject('c','C',5);
b.actual={hs1_1:9,lt:9};c.forecast={hs2_1:8,th:9};
const p={...newSemester('hk4','Học kỳ 4'),subjects:[a,b,c],target:8.5,updatedAt:1};
assert.equal(semesterResult(p).average,8.16);assert.equal(semesterResult(p).coveredCredits,5);
assert.equal(semesterResult(p,true).average,8.54);
assert.equal(goalStatus(p).kind,'met');assert.equal(goalStatus(p).gap,.04);
c.forecast={};assert.equal(goalStatus(p).kind,'remaining');assert.equal(goalStatus(p).required,8.52);
p.target=10;assert.equal(goalStatus(p).kind,'impossible');
p.target=null;assert.equal(goalStatus(p).kind,'empty');
const original={...seed,updatedAt:1}, newer={...seed,subjects:seed.subjects.slice(1),updatedAt:2};
assert.deepEqual(mergeGradePlans({hk3:newer},{hk3:original,hk4:p}),{hk3:newer,hk4:p});
assert.deepEqual(mergeGradePlans({hk3:{...original,target:99}}),{});
assert.equal(mergeGradePlans({hk3:{...original,subjects:[{...a,actual:{lt:11}}]}}).hk3,undefined);

// Actual portal integration: no cross-account reads/writes, per-account sync and
// independent semester merging across devices using the existing progress table.
const source=fs.readFileSync(new URL('../accounts.js',import.meta.url),'utf8');
const segment=(from,to)=>source.slice(source.indexOf(from),source.indexOf(to,source.indexOf(from)));
const code=segment('function canSaveStudyProgress(','function configureEntry(')+segment('function examData(){','async function captureBookmark(');
const storage=new Map(),cloud=new Map(),host={hidden:true,replaceChildren(){this.textContent=''},textContent:''};
const shared=structuredClone(catalog);
const db={from(table){
 if(table==='study_grade_semesters'||table==='study_grade_subjects'){
  let insert=null,patch=null,id=null;
  const query={select(){return query},order:async()=>({data:structuredClone(shared)}),insert(row){insert=row;return query},update(row){patch=row;return query},eq(field,value){id=value;return query},async single(){
   assert.equal(ctx.profile.role,'admin');
   if(table==='study_grade_semesters'){if(insert){shared.push({...insert,study_grade_subjects:[]});return {data:insert}}const row=shared.find(x=>x.id===id);Object.assign(row,patch);return {data:row}}
   if(insert){const row={archived:false,...insert};shared.find(x=>x.id===row.semester_id).study_grade_subjects.push(row);return {data:row}}
   const row=shared.flatMap(x=>x.study_grade_subjects).find(x=>x.id===id);Object.assign(row,patch);return {data:row}
  }};return query;
 }
 assert.equal(table,'study_student_progress');return{
 upsert:async row=>{assert.equal(row.user_id,ctx.profile.id);cloud.set(row.user_id+':'+row.device_id,structuredClone(row));return{}},
 select(){return{eq:async(field,id)=>{assert.equal(field,'user_id');assert.equal(id,ctx.profile.id);return{data:[...cloud.values()].filter(r=>r.user_id===id)}}}}
}}};
let views=0,clears=0,rendered;
const ctx=vm.createContext({profile:null,studentTab:'goals',adminTab:'goals',db,Date,crypto:{randomUUID},mergeAttempts,mergeGradePlans,retainPrivateSubjects,$:id=>id==='gradePanel'?host:null,show:(id,v)=>host.hidden=!v,
 createSemesterGoals({readPlans,savePlan,readCatalog,canManageCatalog}){views++;return{refresh(){rendered=composeCatalogPlans(readCatalog(),readPlans())},clear(){clears++;rendered=null},savePlan,canManageCatalog}},
 localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},setTimeout:()=>1,clearTimeout(){}});
vm.runInContext(code,ctx);const run=code=>vm.runInContext(code,ctx);
for(const role of ['student','admin']){
 ctx.profile={id:role,role,active:true,must_change:false};ctx.plan=structuredClone(original);
 ctx.plan.target=role==='student'?8:9;
 run('saveExamData({bank:{preserve:1},stats:{},results:[]})');
 assert(run('persistGradePlan(profile.id,plan)'));
 assert.equal(run('examData().bank.preserve'),1);
 await run('flushStudySync()');assert.equal([...cloud.values()].find(x=>x.user_id===role).data.gradePlans.hk3.target,ctx.plan.target);
 const remote={...newer,target:ctx.plan.target,updatedAt:3};cloud.set(role+':remote',{user_id:role,device_id:'remote',data:{gradePlans:{hk3:remote,hk4:p}}});
 await run('openGradeGoals()');assert.equal(rendered.hk3.subjects.length,7);assert.equal(rendered.hk4,undefined);
 assert.equal(rendered.hk3.target,ctx.plan.target);
 assert.equal(run('persistGradePlan("other",plan)'),false);
 assert.equal(run('gradeView.canManageCatalog'),role==='admin');
 ctx.newRow={id:'shared-new',semester_id:'hk3',name:'Môn chung',credits:2,position:8,exam_mode:'equal'};
 if(role==='student')await assert.rejects(run('writeGradeCatalog(profile.id,"subject","insert",newRow)'),/Chỉ Admin/);
 else{await run('writeGradeCatalog(profile.id,"subject","insert",newRow)');assert.equal(shared[0].study_grade_subjects.length,8);assert.equal(run('gradeCatalog[0].study_grade_subjects.length'),8)}

 ctx.profile.active=false;assert.equal(run('persistGradePlan(profile.id,plan)'),false);assert.equal(Object.keys(run('readGradePlans()')).length,0);
 run('resetGoals()');assert.equal(rendered,null);assert.equal(host.hidden,true);
}
assert.equal(views,2);assert.equal(clears,2);
for (const file of ['on-tap.html','admin.html']){
 const html=fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
 for(const token of ['data-student-tab="goals"','data-admin-tab="goals"','id="gradePanel" hidden','semester-goals.css?v=18','accounts.js?v=performance-43'])assert(html.includes(token),file+' missing '+token);
}
console.log('PASS: workbook formulas, blank/zero handling, actual vs forecast, exam weighting, goal calculations, per-semester merging, admin/student private account saving, cloud restore, sign-out cleanup, portal integration');

// Render the real planner UI using a small DOM adapter; exercise actual versus
// expected score modes, defaults, input locking and preservation when switching.
class UINode{
 constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.className='';this.textContent='';this.value='';this.style={setProperty(){}};this.classList={add:c=>{this.className+=' '+c},toggle:(c,v)=>{this.className=this.className.split(/\s+/).filter(x=>x&&x!==c).concat(v?[c]:[]).join(' ')}};}
 append(...nodes){this.children.push(...nodes)}
 replaceChildren(...nodes){this.children=nodes}
 setAttribute(k,v){this.attrs[k]=String(v)}
 getAttribute(k){return this.attrs[k]??null}
 removeAttribute(k){delete this.attrs[k]}
 querySelector(selector){return find(this,n=>n.className.split(' ').includes(selector.slice(1)))}
}
function walk(node){return [node,...node.children.flatMap(walk)]}
function find(node,fn){return walk(node).find(fn)}
const uiHost=new UINode('section'),savedPlans={hk3:defaultSemester()};
globalThis.document={createElement:tag=>new UINode(tag)};
const ui=createSemesterGoals({host:uiHost,readPlans:()=>savedPlans,savePlan:p=>{savedPlans[p.id]=structuredClone(p);return true},readCatalog:()=>catalog});
ui.refresh();
const btn=(root,label)=>find(root,n=>n.tag==='button'&&n.textContent===label);
const firstCourse=find(uiHost,n=>n.className==='gp-subject');
const byAria=(root,label)=>find(root,n=>n.attrs['aria-label']?.endsWith(label));
const score=(root,label,value)=>{const el=byAria(root,label);assert(el,label);el.value=String(value);el.oninput()};
assert.equal(btn(firstCourse,'Điểm đã có').attrs['aria-pressed'],'true');
assert.equal(btn(firstCourse,'Điểm dự kiến').attrs['aria-pressed'],'false');
assert.equal(walk(firstCourse).filter(n=>n.tag==='input'&&n.attrs['aria-label']?.endsWith('đã có')).length,7);
score(firstCourse,'HS1 · Lần 1 đã có',8);
score(firstCourse,'Thi LT đã có',9);
btn(firstCourse,'Điểm dự kiến').onclick();
assert.equal(btn(firstCourse,'Điểm dự kiến').attrs['aria-pressed'],'true');
assert.equal(byAria(firstCourse,'HS1 · Lần 1 dự kiến').value,8);
assert.equal(byAria(firstCourse,'HS1 · Lần 1 dự kiến').disabled,true);
score(firstCourse,'HS2 · Lần 1 dự kiến',10);
assert.equal(savedPlans.hk3.subjects[0].actual.hs1_1,8);
assert.equal(savedPlans.hk3.subjects[0].forecast.hs2_1,10);
btn(firstCourse,'Điểm đã có').onclick();
assert.equal(byAria(firstCourse,'HS2 · Lần 1 đã có').value,'');
score(firstCourse,'HS2 · Lần 1 đã có',7);
btn(firstCourse,'Điểm dự kiến').onclick();
assert.equal(byAria(firstCourse,'HS2 · Lần 1 dự kiến').value,7);
assert.equal(byAria(firstCourse,'HS2 · Lần 1 dự kiến').disabled,true);
assert.equal(savedPlans.hk3.subjects[0].forecast.hs2_1,10);
assert.equal(subjectResult(savedPlans.hk3.subjects[0],true).hp,8.3);
ui.refresh();
const reloaded=find(uiHost,n=>n.className==='gp-subject');
assert.equal(byAria(reloaded,'HS2 · Lần 1 dự kiến').value,7);
assert.equal(find(reloaded,n=>n.className==='gp-settings'),undefined);
assert.equal(find(uiHost,n=>n.textContent==='+ Thêm môn học'),undefined);
assert.equal(btn(uiHost,'+ Học kỳ'),undefined);
assert.equal(find(reloaded,n=>n.className.includes('gp-credit-value')).attrs['aria-label'],'1 tín chỉ');
assert.equal(find(uiHost,n=>n.textContent==='7 môn học · 21 tín chỉ').textContent,'7 môn học · 21 tín chỉ');
assert(!walk(uiHost).some(n=>/\d+ điểm đã có/.test(n.textContent)));
const adminUI=createSemesterGoals({host:uiHost,readPlans:()=>savedPlans,savePlan:p=>{savedPlans[p.id]=structuredClone(p);return true},readCatalog:()=>catalog,canManageCatalog:true,uuid:()=>'new-course',writeCatalog:async(kind,action,row)=>{assert.equal(kind,'subject');assert.equal(action,'insert');catalog[0].study_grade_subjects.push({...row,archived:false})}});
adminUI.refresh();assert(btn(uiHost,'+ Học kỳ'));assert(find(uiHost,n=>n.className==='gp-settings'));
byAria(uiHost,'Tên môn mới').value='Môn mới thử nghiệm';byAria(uiHost,'Số tín chỉ môn mới').value='2';await btn(uiHost,'Thêm cho cả lớp').onclick();
assert.equal(catalog[0].study_grade_subjects.length,8);
ui.refresh();assert.equal(walk(uiHost).filter(n=>n.className==='gp-subject').length,8);
assert.equal(savedPlans.hk3.subjects[0].actual.hs1_1,8);
const archived=structuredClone(catalog);archived[0].study_grade_subjects[0].archived=true;
const projected=composeCatalogPlans(archived,savedPlans).hk3;
assert(!projected.subjects.some(s=>s.id==='hk3-1'));
assert.equal(retainPrivateSubjects(projected,savedPlans.hk3).subjects.find(s=>s.id==='hk3-1').actual.hs1_1,8);
assert.equal(composeCatalogPlans(catalog,{hk3:retainPrivateSubjects(projected,savedPlans.hk3)}).hk3.subjects[0].actual.hs1_1,8);

ui.clear();assert.equal(uiHost.children.length,0);
delete globalThis.document;
console.log('PASS: role-specific controls, shared catalog add, score preservation, archived course restoration, simplified labels and both score modes');
