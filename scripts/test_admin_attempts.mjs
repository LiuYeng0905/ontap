import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
import {validQuizState,attemptCounts,mergeAttempts,latestIncomplete,mergeHistory} from '../lesson-attempts.js';

const source=fs.readFileSync(new URL('../accounts.js',import.meta.url),'utf8');
const segment=(from,to)=>source.slice(source.indexOf(from),source.indexOf(to,source.indexOf(from)));
const functions=[
 segment('function canSaveStudyProgress(','function configureEntry('),
 segment('function combinedAttempts(','function lessonAnswerBridge('),
 segment('function examData(){','async function captureBookmark('),
 segment('async function loadHistory(){','function bindLibrary('),
].join('\n');
const history=[],cloud=new Map(),storage=new Map(),nodes=new Map(),queries=[];
const el=(tag,text='',cls='')=>({tag,textContent:text,className:cls,children:[],append(...items){this.children.push(...items)},replaceChildren(){this.children=[]},setAttribute(){}});
const $=id=>{if(!nodes.has(id))nodes.set(id,el(id));return nodes.get(id)};
const frame=$('lessonFrame');frame.contentWindow={};
const lesson={id:'l',title:'Bào chế',path:'test.html'};
const db={
 storage:{from(){return {download:async()=>({data:{text:async()=>'<html></html>'}})}}},
 from(table){
  if(table==='study_history')return {
   insert:async row=>{history.push({...row,user_id:context.profile.id,opened_at:new Date().toISOString()});return{}},
   select(){return {eq(field,id){assert.equal(field,'user_id');queries.push({table,id});return {order(){return {limit:async()=>({data:history.filter(h=>h.user_id===id)})}}}}}}
  };
  assert.equal(table,'study_student_progress');
  return {
   upsert:async row=>{assert.equal(row.user_id,context.profile.id);cloud.set(row.user_id+':'+row.device_id,structuredClone(row));return{}},
   select(){return {eq:async(field,id)=>{assert.equal(field,'user_id');queries.push({table,id});return {data:[...cloud.values()].filter(x=>x.user_id===id)}}}}
  };
 }
};
const context=vm.createContext({
 validQuizState,attemptCounts,mergeAttempts,latestIncomplete,mergeHistory,
 crypto:{randomUUID},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},
 rememberOpenLesson(){},db,profile:null,adminTab:'study',studentTab:'study',historyRows:[],library:[lesson],lessonOpenNumber:0,openedLesson:null,wrongSession:null,answerFixes:[],
 $,el,notify(){},show(){},showLibrarySections(){},loadCorrections:async()=>{},
 bridgeLesson:(_content,_nonce,_fixes,config)=>config,
 clearLesson(){context.lessonOpenNumber++;context.wrongSession=null},
 setTimeout:()=>1,clearTimeout(){},Date,console
});
vm.runInContext(functions,context);
const run=code=>vm.runInContext(code,context);
const state={order:[[0,[1,0]],[1,[0,1]]],answers:[0,null],last:0};
for(const role of ['admin','student']){
 context.profile={id:role,role,active:true,must_change:false};
 context.historyRows=[];
 context.adminTab='study';context.studentTab='study';
 assert(run('canSaveStudyProgress()'));
 await run('openLesson(library[0])');
 assert.equal(frame.srcdoc.state,null);
 const id=context.wrongSession.attempt.id,nonce=context.wrongSession.nonce;
 context.event={source:frame.contentWindow,data:{type:'hoho-attempt-v1',nonce,state}};
 run('captureAttempt(event)');
 assert.equal(run('combinedAttempts()')[id].state.answers[0],0);
 // Invalid nonce, disabled account or mismatched identity cannot modify progress.
 context.event.data.nonce='invalid';context.event.data.state={...state,answers:[0,1],last:1};
 run('captureAttempt(event)');assert.equal(run('attemptCounts(combinedAttempts()[wrongSession.attempt.id]).answered'),1);
 context.event.data.nonce=nonce;
 context.profile.active=false;run('captureAttempt(event)');assert.equal(run('canSaveStudyProgress()'),false);
 context.profile.active=true;
 await run('flushStudySync()');
 assert.equal([...cloud.values()].find(x=>x.user_id===role).data.attempts[id].state.answers[0],0);
 // The history tab uses the matching role's navigation, and finds the saved attempt.
 if(role==='admin')context.adminTab='history';else context.studentTab='history';
 await run('loadHistory()');
 let row=$('historyList').children[0];
 assert.match(row.children[0].children[1].textContent,/Chưa hoàn thành · 1\/2 câu/);
 assert.equal(row.children[1].textContent,'Tiếp tục');
 await row.children[1].onclick();
 assert.equal($('back').textContent,'← Lịch sử');
 assert.equal(context.wrongSession.attempt.id,id);
 assert.equal(frame.srcdoc.state.answers[0],0);
 assert.equal(history.filter(x=>x.user_id===role).length,1);
 context.event={source:frame.contentWindow,data:{type:'hoho-attempt-v1',nonce:context.wrongSession.nonce,state:{...state,answers:[0,1],last:1}}};
 run('captureAttempt(event)');await run('loadHistory()');
 row=$('historyList').children[0];assert.match(row.children[0].children[1].textContent,/Đã hoàn thành · 2\/2 câu/);
 assert.equal(row.children[1].textContent,'Xem lại');await row.children[1].onclick();
 assert.equal(history.filter(x=>x.user_id===role).length,1);
 assert.equal(frame.srcdoc.state.answers[1],1);
 // Reset is a separate attempt, with previous history preserved.
 context.event={source:frame.contentWindow,data:{type:'hoho-attempt-v1',nonce:context.wrongSession.nonce,reset:true,state:{...state,answers:[null,null],last:-1}}};
 run('captureAttempt(event)');await run('flushStudySync()');
 assert.equal(Object.keys(run('combinedAttempts()')).length,2);
 assert.equal(history.filter(x=>x.user_id===role).length,2);
 assert(queries.some(q=>q.table==='study_history'&&q.id===role));
 // Simulate a different device: account progress remains retrievable via cloud.
 storage.delete('hoho-exam:'+role);storage.delete('hoho-study-device');
 await run('loadStudyCloud()');assert.equal(run('attemptCounts(combinedAttempts()["'+id+'"]).answered'),2);
 // The same verified user/device reuses a recent cloud read, but invalidating
 // the freshness window requests current server data again.
 const before=queries.filter(q=>q.table==='study_student_progress'&&q.id===role).length;
 await run('loadStudyCloud()');
 assert.equal(queries.filter(q=>q.table==='study_student_progress'&&q.id===role).length,before);
 run('cloudFresh.at-=READ_FRESH_MS');
 await run('loadStudyCloud()');
 assert.equal(queries.filter(q=>q.table==='study_student_progress'&&q.id===role).length,before+1);

}
context.profile={id:'admin',role:'admin',active:true,must_change:true};assert.equal(run('canSaveStudyProgress()'),false);
assert.match(source,/if\(tab==="history"\)loadHistory\(\)/);
assert.match(source,/if\(isStudent\)void recordStudent\(\)/);
assert.match(fs.readFileSync(new URL('../admin.html',import.meta.url),'utf8'),/id="history-attempt-style"/);
console.log('PASS: admin and student private progress, history loading, resume, completion, reset, cloud sync, account isolation, blocked accounts and student-only analytics');
