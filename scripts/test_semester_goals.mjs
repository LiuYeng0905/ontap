import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
import {mergeAttempts} from '../lesson-attempts.js';
import {parseScore,defaultSemester,newSemester,makeSubject,subjectResult,semesterResult,goalStatus,mergeGradePlans,createSemesterGoals} from '../semester-goals.js';
const seed=defaultSemester();
assert.equal(seed.subjects.length,7);
assert.equal(semesterResult(seed).totalCredits,21);
assert.equal(semesterResult(seed).average,null);
assert.equal(parseScore(''),null);assert.equal(parseScore('8,25'),8.25);assert.equal(parseScore('0'),0);assert.equal(parseScore('10'),10);
for(const invalid of ['-1','11','3x','9.999','1e1','Infinity'])assert.equal(parseScore(invalid),undefined);
const a=makeSubject('a','A',2);
a.actual={hs1_1:8,hs1_2:9,hs2_1:7,hs2_2:0,lt:8};a.forecast={hs1_1:10,hs2_2:10,hs2_3:10,th:9};
assert.deepEqual(subjectResult(a),{tbkt:5.2,exam:8,hp:6.9});
assert.deepEqual(subjectResult(a,true),{tbkt:6.4,exam:8.5,hp:7.7});
a.examMode="30-70";assert.deepEqual(subjectResult(a,true),{tbkt:6.4,exam:8.7,hp:7.8});
const b=makeSubject('b','B',3), c=makeSubject('c','C',5);
b.actual={hs1_1:9,lt:9};c.forecast={hs2_1:8,th:9};
const p={...newSemester('hk4','Học kỳ 4'),subjects:[a,b,c],target:8.5,updatedAt:1};
assert.equal(semesterResult(p).average,8.16);assert.equal(semesterResult(p).coveredCredits,5);
assert.equal(semesterResult(p,true).average,8.56);
assert.equal(goalStatus(p).kind,'met');assert.equal(goalStatus(p).gap,.06);
c.forecast={};assert.equal(goalStatus(p).kind,'remaining');assert.equal(goalStatus(p).required,8.48);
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
const db={from(table){assert.equal(table,'study_student_progress');return{
 upsert:async row=>{assert.equal(row.user_id,ctx.profile.id);cloud.set(row.user_id+':'+row.device_id,structuredClone(row));return{}},
 select(){return{eq:async(field,id)=>{assert.equal(field,'user_id');assert.equal(id,ctx.profile.id);return{data:[...cloud.values()].filter(r=>r.user_id===id)}}}}
}}};
let views=0,clears=0,rendered;
const ctx=vm.createContext({profile:null,studentTab:'goals',adminTab:'goals',db,Date,crypto:{randomUUID},mergeAttempts,mergeGradePlans,$:id=>id==='gradePanel'?host:null,show:(id,v)=>host.hidden=!v,
 createSemesterGoals({readPlans,savePlan}){views++;return{refresh(){rendered=readPlans()},clear(){clears++;rendered=null},savePlan}},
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
 await run('openGradeGoals()');assert.equal(rendered.hk3.subjects.length,6);assert.equal(rendered.hk4.id,'hk4');
 assert.equal(rendered.hk3.target,ctx.plan.target);
 assert.equal(run('persistGradePlan("other",plan)'),false);
 ctx.profile.active=false;assert.equal(run('persistGradePlan(profile.id,plan)'),false);assert.equal(Object.keys(run('readGradePlans()')).length,0);
 run('resetGoals()');assert.equal(rendered,null);assert.equal(host.hidden,true);
}
assert.equal(views,2);assert.equal(clears,2);
for (const file of ['on-tap.html','admin.html']){
 const html=fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
 for(const token of ['data-student-tab="goals"','data-admin-tab="goals"','id="gradePanel" hidden','semester-goals.css?v=1','accounts.js?v=semester-goals-1'])assert(html.includes(token),file+' missing '+token);
}
console.log('PASS: workbook formulas, blank/zero handling, actual vs forecast, exam weighting, goal calculations, per-semester merging, admin/student private account saving, cloud restore, sign-out cleanup, portal integration');
