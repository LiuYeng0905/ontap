import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import {validQuizState,attemptCounts,mergeAttempts,latestIncomplete,mergeHistory} from '../lesson-attempts.js';
const s={order:[[0,[1,0]],[1,[0,1]]],answers:[0,null],last:0};
assert.equal(validQuizState(s),true);
assert.equal(validQuizState({...s,answers:[3,null]}),false);
assert.equal(validQuizState({...s,order:[[0,[1,0]],[0,[0,1]]]}),false);
const a={id:'a',lessonId:'l',path:'test.html',openedAt:10,updatedAt:11,state:s};
const b={...a,updatedAt:12,state:{...s,answers:[null,1],last:1}};
const m=mergeAttempts({a},{a:b});
assert.deepEqual(attemptCounts(m.a),{answered:2,total:2});
assert.equal(latestIncomplete(m,{id:'l',path:'test.html'}),null);
assert.equal(latestIncomplete({a},{id:'l',path:'test.html'}).id,'a');
assert.equal(latestIncomplete({a},{id:'l',path:'updated.html'}),null);
const legacy={id:'old',lesson_id:'l',opened_at:new Date(5).toISOString()};
assert.equal(mergeHistory([legacy,{id:'a',lesson_id:'l',opened_at:new Date(10).toISOString()}],{a},[{id:'l'}]).length,2);
assert.equal(mergeHistory([],{a},[]).length,0);
console.log('PASS: validation, per-attempt history, version isolation, cross-device merge');
const source=fs.readFileSync(new URL('../accounts.js',import.meta.url),'utf8');
const bridge=source.slice(source.indexOf('function lessonAnswerBridge('),source.indexOf('let wrongRows=[]'));
const html=execFileSync('git',['show','ce1e3d5:bao-che-1.html'],{encoding:'utf8',cwd:new URL('..',import.meta.url)});
// Execute the real HTML quiz script and production bridge with a minimal DOM
// adapter. This path also runs on CI environments without browser binaries.
function simulate(saved){
 const nodes=[],messages=[],listeners={};
 class Element{
  constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.style={};this._class='';this.id='';this.textContent='';this.classList={contains:c=>this._class.split(' ').includes(c),add:c=>{if(!this.classList.contains(c))this._class+=' '+c}}}
  set className(v){this._class=v} get className(){return this._class}
  set innerHTML(v){this.children=[];this._html=v;if(this.tag==='template')this.content={textContent:String(v).replace(/<[^>]*>/g,'')}}
  get innerHTML(){return this._html||''}
  appendChild(c){this.children.push(c);return c} append(...cs){cs.forEach(c=>this.appendChild(c))} prepend(c){this.children.unshift(c)}
  matches(s){return s==='.question-card'?this.classList.contains('question-card'):s==='.question-title'?this.classList.contains('question-title'):s==='.option-item'?this.classList.contains('option-item'):s==='[data-hoho-report]'?!!this.dataset.hohoReport:false}
  querySelectorAll(s){return this.children.flatMap(c=>[...(c.matches(s)?[c]:[]),...c.querySelectorAll(s)])}
  querySelector(s){return this.querySelectorAll(s)[0]||null} toggleAttribute(){} scrollIntoView(){}
 }
 const root=new Element('body'),head=new Element('head');
 const create=tag=>new Element(tag);
 for(const id of ['quiz-box','correct-count','incorrect-count','score','percent-complete','progress-bar']){const n=create('div');n.id=id;root.appendChild(n)}
 const document={head,body:root,readyState:'loading',createElement:create,getElementById(id){function find(n){if(n.id===id)return n;for(const c of n.children){const r=find(c);if(r)return r}return null}return find(root)},querySelector:s=>root.querySelector(s),querySelectorAll:s=>root.querySelectorAll(s)};
 const ctx=vm.createContext({document,console,parent:{postMessage:d=>messages.push(structuredClone(d))},MutationObserver:class{observe(){}},requestAnimationFrame:fn=>fn(),addEventListener:(type,fn)=>(listeners[type]??=[]).push(fn),scrollTo(){}});
 ctx.window=ctx;
 vm.runInContext(html.match(/<script>([\s\S]*?)<\/script>/)[1],ctx);
 vm.runInContext(bridge+';lessonAnswerBridge("test",[],'+JSON.stringify({state:saved})+')',ctx);
 ctx.onload();document.readyState='complete';for(const fn of listeners.load||[])fn();
 return {ctx,document,messages,state:()=>messages.filter(x=>x.type==='hoho-attempt-v1').at(-1)?.state};
}
const original=simulate(null);assert(validQuizState(original.state()));
vm.runInContext('selectAnswer(0,1);selectAnswer(3,2)',original.ctx);
const saved=original.state(),restored=simulate(saved);
assert.equal(restored.document.querySelectorAll('.question-card').filter(c=>c.classList.contains('answered')).length,2);
assert.deepEqual(restored.messages.filter(x=>x.type==='hoho-answer-v1').map(x=>x.restored),[true,true]);
assert.equal(restored.document.getElementById('q-card-0').querySelector('[data-hoho-report]').disabled,false);
assert.equal(restored.document.getElementById('q-card-1').querySelector('[data-hoho-report]').disabled,true);
assert.equal(vm.runInContext('JSON.stringify(activeQuestions.map(q=>[q.num,q.a]))',original.ctx),vm.runInContext('JSON.stringify(activeQuestions.map(q=>[q.num,q.a]))',restored.ctx));
vm.runInContext('for(let i=0;i<activeQuestions.length;i++)selectAnswer(i,0)',restored.ctx);
assert(restored.state().answers.every(x=>x!==null));
vm.runInContext('resetQuiz()',restored.ctx);
assert(restored.state().answers.every(x=>x===null));
assert(restored.messages.some(x=>x.type==='hoho-attempt-v1'&&x.reset));
console.log('PASS: actual Bào chế quiz script, restored answers/order, report guard, completion and reset (DOM adapter)');
if(process.env.UNIT_ONLY==='1')process.exit(0);
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setContent('<iframe id="frame" sandbox="allow-scripts" style="width:100%;height:700px"></iframe>');
 await page.evaluate(bridge=>{
   window.messages=[];addEventListener('message',e=>messages.push(e.data));
   window.bridge=new Function(bridge+';return bridgeLesson')();
 },bridge);
 const open=async state=>{
   await page.evaluate(({html,state})=>{messages.length=0;document.querySelector('#frame').srcdoc=window.bridge(html,'test',[],{state})},{html,state});
   const frame=page.frameLocator('#frame');
   await frame.locator('#q-card-0 .option-item').first().waitFor();
   return frame;
 };
 let frame=await open(null);
 await page.waitForFunction(()=>messages.some(x=>x.type==='hoho-attempt-v1'));
 const initial=await page.evaluate(()=>messages.find(x=>x.type==='hoho-attempt-v1').state);
 assert(validQuizState(initial));assert(initial.answers.every(x=>x===null));
 const firstTitle=await frame.locator('#q-card-0 .question-title').textContent();
 const firstOptions=await frame.locator('#q-card-0 .option-item').allTextContents();
 await frame.locator('#opt-0-1').click();
 await frame.locator('#opt-3-2').click();
 await page.waitForFunction(()=>messages.filter(x=>x.type==='hoho-attempt-v1').at(-1)?.state.answers.filter(x=>x!==null).length===2);
 const partial=await page.evaluate(()=>messages.filter(x=>x.type==='hoho-attempt-v1').at(-1).state);
 const beforeFeedback=await frame.locator('#opt-0-1').getAttribute('class');
 frame=await open(partial);
 await frame.locator('#q-card-3.answered').waitFor();
 assert.equal(await frame.locator('#q-card-0 .question-title').textContent(),firstTitle);
 assert.deepEqual(await frame.locator('#q-card-0 .option-item').allTextContents(),firstOptions);
 assert.equal(await frame.locator('#opt-0-1').getAttribute('class'),beforeFeedback);
 assert.equal(await frame.locator('.question-card.answered').count(),2);
 assert.equal(await frame.locator('#q-card-0 [data-hoho-report]').isEnabled(),true);
 assert.equal(await frame.locator('#q-card-1 [data-hoho-report]').isEnabled(),false);
 await page.waitForFunction(()=>messages.filter(x=>x.type==='hoho-answer-v1'&&x.restored).length===2);
 assert.equal(await page.evaluate(()=>messages.filter(x=>x.type==='hoho-answer-v1'&&!x.restored).length),0);
 // Finish without repeated scrolling/click animation.
 await page.frames().find(f=>f!==page.mainFrame()).evaluate(()=>{for(let i=0;i<activeQuestions.length;i++)selectAnswer(i,0)});
 await page.waitForFunction(()=>messages.filter(x=>x.type==='hoho-attempt-v1').at(-1)?.state.answers.every(x=>x!==null));
 const complete=await page.evaluate(()=>messages.filter(x=>x.type==='hoho-attempt-v1').at(-1).state);
 assert.equal(attemptCounts({state:complete}).answered,initial.order.length);
 frame=await open(complete);
 await frame.locator('#q-card-0.answered').waitFor();
 assert.equal(await frame.locator('.question-card.answered').count(),initial.order.length);
 await frame.locator('.btn-reset').click();
 await page.waitForFunction(()=>messages.some(x=>x.type==='hoho-attempt-v1'&&x.reset));
 assert.equal(await frame.locator('.question-card.answered').count(),0);
 assert.equal(await page.evaluate(()=>messages.find(x=>x.type==='hoho-attempt-v1'&&x.reset).state.answers.filter(x=>x!==null).length),0);
 assert.deepEqual(errors,[]);
 console.log('PASS: actual legacy Bào chế HTML, sandbox, shuffled order, two answers restored, report guard, completion, reset');
}finally{await browser.close()}
