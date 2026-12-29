import {createConduct} from "./conduct.js?v=25";
import {mergeGradePlans,retainPrivateSubjects,createSemesterGoals} from "./semester-goals.js?v=18";
import {validQuizState,attemptCounts,mergeAttempts,latestIncomplete,mergeHistory} from "./lesson-attempts.js?v=1";
import {extractTimetableExams,combineUpcoming,appendUpcoming,loadSchoolSnapshot,fetchScheduleRows,manualEvents,scheduleTable,SCHEDULE_REFRESH_MS} from "./upcoming-events.js?v=5";
import {createStudentRecorder,renderAnalytics} from "./analytics.js?v=14";
const $ = id => document.getElementById(id);
const show = (id,visible) => $(id).hidden = !visible;
let noticeTimer;
const notify = msg => {clearTimeout(noticeTimer);$("message").textContent=msg||"";if(msg==="Đã gửi góp ý cho Admin.")noticeTimer=setTimeout(()=>{if($("message").textContent===msg)$("message").textContent="";if($("wrongSaveStatus").textContent===msg){$("wrongSaveStatus").textContent="";show("wrongSaveStatus",false)}},3000);};
let pendingGoogle=false,adminTab="choose",studentTab="home",expandedSubjects=new Set();
let subjects=[], library=[], historyRows=[], libraryLoad=0;
let db, profile, accounts=[], openedLesson=null, refreshNumber=0, lessonOpenNumber=0;
const cfg=window.STUDY_CONFIG||{};
const adminMode=document.body.dataset.portal==="admin";
// Studying is personal to the approved account; administration and learner analytics remain role-specific.
function canSaveStudyProgress(p=profile){return !!p?.id&&p.active&&!p.must_change&&(p.role==="student"||p.role==="admin")}
function activeStudyTab(){return profile?.role==="admin"?adminTab:studentTab}
function configureEntry(){
  show("studentCredentials",!adminMode);
  show("adminCredentials",adminMode);
  if(adminMode){
    document.title="Quản trị hệ thống · Hoho Study Hub";
    document.querySelector(".study-title h1").textContent="Quản trị hệ thống";
    $("loginHeading").textContent="Đăng nhập quản trị";
    document.querySelector(".study-mark svg").innerHTML='<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>';
  }
}

const recordStudent=createStudentRecorder({getDb:()=>db,getProfile:()=>profile});
let analyticsRequest=0;
async function loadAccessAnalytics(){
  if(profile?.role!=="admin"||!profile.active||profile.must_change||adminTab!=="analytics")return;
  const request=++analyticsRequest,id=profile.id,host=$("accessResults");
  host.textContent="Đang tải thống kê…";
  try{
    const {data,error}=await db.rpc("hoho_access_summary",{p_days:Number($("accessPeriod").value)});
    if(request!==analyticsRequest||profile?.id!==id||adminTab!=="analytics")return;
    if(error)throw error;
    renderAnalytics(host,data);
  }catch(error){
    if(request===analyticsRequest&&profile?.id===id&&adminTab==="analytics")host.textContent="Không tải được thống kê. Nếu chưa kích hoạt, hãy chạy access-analytics.sql trong Supabase SQL Editor, rồi mở lại mục Thống kê.";
  }
}

const resumeKey=id=>"hoho-open-lesson:"+id;
// Store the lesson pointer durably, not the login credentials or HTML content.
function rememberOpenLesson(id,value){
 const key=resumeKey(id),raw=value?JSON.stringify({...value,savedAt:Date.now()}):null;
 for(const kind of ["localStorage","sessionStorage"]){try{const s=window[kind];if(raw)s.setItem(key,raw);else s.removeItem(key)}catch{}}
}
function readOpenLesson(id){
 for(const kind of ["localStorage","sessionStorage"]){try{const s=window[kind],v=JSON.parse(s.getItem(resumeKey(id))||"null");if(v?.lessonId&&v.path&&(!v.savedAt||Date.now()-v.savedAt<86400000))return v}catch{}}
 return null
}
function checkpointOpenLesson(){
 if(!wrongSession||!canSaveStudyProgress()||wrongSession.userId!==profile.id)return;
 const s=wrongSession;rememberOpenLesson(s.userId,{lessonId:s.lessonId,path:s.path,attemptId:s.attempt?.id,tab:activeStudyTab()});
}
const clearLesson=(forget=true)=>{if(forget&&profile?.id)rememberOpenLesson(profile.id,null);lessonOpenNumber++;flushStudySync();$("lessonSearch").value="";$("lessonSearchCount").textContent="";closeReport();wrongSession=null;show("wrongSaveStatus",false);openedLesson=null;$("lessonFrame").removeAttribute("srcdoc");show("lessonView",false)};
const clearPrivate=()=>{resetLessonNotices();cloudFresh=null;libraryFresh=null;resetGoals();resetConduct();if($("adminModeChooser"))show("adminModeChooser",false);if($("adminModeSwitch"))show("adminModeSwitch",false);if($("adminStudentSchedule"))$("adminStudentSchedule").textContent="Đang tải lịch thi và kiểm tra…";analyticsRequest++;show("accessAnalytics",false);$("accessResults").replaceChildren();$("examSchedule")?.remove();stopExam();profile=null;resetReports();resetWrong();answerFixes=[];setStudentReportBadge(0);pendingGoogle=false;adminTab="choose";studentTab="home";expandedSubjects.clear();show("studentNav",false);$("studentGreeting").textContent="";show("adminNav",false);accounts=[];$("googleRequests").replaceChildren();$("googleRequestForm").reset();$("googleEmail").textContent="";show("googlePending",false);subjects=[];library=[];historyRows=[];++libraryLoad;["libraryList","manageLessons","historyList","uploadSubject"].forEach(id=>$(id).replaceChildren());["subjectForm","uploadForm"].forEach(id=>$(id).reset());$("searchLessons").value="";clearLesson(false);$("accountList").replaceChildren();$("memberName").textContent="";$("role").textContent="";$("accountCount").textContent="";["account","change","admin","lessons","libraryAdmin","history"].forEach(id=>show(id,false));["passwordForm"].forEach(id=>$(id).reset())};
async function api(payload){
  const {data:{session},error}=await db.auth.getSession();
  if(error||!session)throw Error("Phiên đăng nhập đã hết hạn.");
  const res=await fetch(cfg.url.replace(/\/$/,"")+"/functions/v1/study-admin",{method:"POST",headers:{apikey:cfg.key,Authorization:"Bearer "+session.access_token,"Content-Type":"application/json"},body:JSON.stringify(payload),cache:"no-store"});
  let body;try{body=await res.json()}catch{throw Error("Máy chủ không phản hồi hợp lệ.")}
  if(!res.ok)throw Error(body.error||"Thao tác thất bại.");
  return body;
}
let authCheck=null,lastAuthCheck=0;
function refresh(options={}){
 if(authCheck)return authCheck;
 lastAuthCheck=Date.now();authCheck=verifyAccount(options).finally(()=>{authCheck=null});return authCheck;
}
async function verifyAccount({quiet=false}={}){
  const num=++refreshNumber;
  const {data:{session},error:sessionError}=await db.auth.getSession();
  if(num!==refreshNumber)return;
  if(sessionError){notify("Kết nối tạm gián đoạn. Hoho sẽ tự thử lại.");return}
  if(!session){const wasSignedIn=!!profile;clearPrivate();show("login",true);if(wasSignedIn)notify("Phiên đăng nhập không còn hợp lệ. Tiến độ ôn tập đã lưu.");else if(!quiet)notify("");return}
  let {data:{user},error}=await db.auth.getUser();
  // A token can expire while Android suspends JS. Recover once through Supabase, never bypass verification.
  if(error?.status===401){
    const renewed=await db.auth.refreshSession();
    if(num!==refreshNumber)return;
    if(renewed.error&&![400,401,403].includes(renewed.error.status)){notify("Kết nối tạm gián đoạn. Hoho sẽ tự thử lại.");return}
    if(renewed.data?.session)({data:{user},error}=await db.auth.getUser());
  }
  if(num!==refreshNumber)return;
  if(error||!user){
    if(error&&![401,403].includes(error.status)){notify("Kết nối tạm gián đoạn. Hoho sẽ tự thử lại.");return}
    clearPrivate();show("login",true);notify("Phiên đăng nhập không còn hợp lệ. Tiến độ ôn tập đã lưu.");return
  }
  const result=await db.from("study_accounts").select("id,email,full_name,student_code,role,active,must_change").eq("id",user.id).maybeSingle();
  if(num!==refreshNumber)return;
  const p=result.data;
  if(result.error){notify("Kết nối tạm gián đoạn. Hoho sẽ tự thử lại.");return}
  // Only the verified database role grants admin access; a URL parameter never does.
  if(adminMode&&(result.error||!p?.active||p.role!=="admin")){
    clearPrivate();show("login",true);
    notify(result.error?"Không kiểm tra được tài khoản. Vui lòng thử lại.":"Vui lòng đăng nhập bằng tài khoản quản trị hệ thống.");
    return;
  }
  if(!adminMode&&!result.error&&p?.active&&p.role==="admin"){
    location.replace("admin.html");return;
  }

  if(!result.error&&!p&&user.identities?.some(i=>i.provider==="google")){await showGooglePending(user,num);return}
  if(!p?.active){rememberOpenLesson(user.id,null);clearPrivate();show("login",true);notify(result.error?"Không kiểm tra được tài khoản. Vui lòng thử lại.":"Tài khoản chưa được cấp hoặc đã bị khóa.");await db.auth.signOut({scope:"local"});return}
  const changed=profile?.id!==p.id||profile?.must_change!==p.must_change||profile?.role!==p.role;
  if(changed)clearPrivate();
  const previous=profile;profile=p;if(changed&&studentReady())window.history.replaceState(studentHistoryState("home"),"");if(changed&&adminReady())window.history.replaceState(adminHistoryState("choose"),"");pendingGoogle=false;show("googlePending",false);show("changeButton",p.role==="admin");
  show("login",false);if(changed||!quiet)show("account",true);
  $("memberName").textContent=p.full_name;$("role").textContent=p.role==="admin"?"Quản trị viên":("Sinh viên • "+(p.student_code||""));
  $("changeHint").textContent=p.must_change?"Bạn cần đổi mật khẩu tạm thời trước khi vào bài ôn tập.":"Mật khẩu mới tối thiểu 9 ký tự.";
  if(p.must_change){clearLesson();show("change",true);show("admin",false);show("lessons",false);show("libraryAdmin",false);show("history",false);show("adminNav",false);show("studentNav",false);show("wrongReview",false);show("reportsView",false);notify("Vui lòng đổi mật khẩu tạm thời.")}
  else{
    if(!quiet||changed||!previous||previous.full_name!==p.full_name||previous.student_code!==p.student_code)showLibrarySections();
    if(!quiet)notify("");
    if(changed||(!openedLesson&&readOpenLesson(p.id)))try{
      await Promise.all([loadLibrary(),...(p.role==="admin"?[loadGoogleRequests(),refreshAdminReportBadge().catch(()=>{})]:[refreshReportBadge()])]);
      if(num!==refreshNumber||profile?.id!==p.id||openedLesson)return;
      const saved=readOpenLesson(p.id);
      const lesson=saved&&library.find(l=>l.id===saved.lessonId&&l.path===saved.path&&(p.role==="admin"||l.visible));
      if(lesson){if(p.role==="admin"){adminTab=adminLearnerRoutes.has(saved.tab)?saved.tab:"study";if(adminFocusRoutes.has(adminTab)){history.replaceState(adminHistoryState("learnerHome"),"");history.pushState(adminHistoryState(adminTab),"")}else history.replaceState(adminHistoryState(adminTab),"")}else{studentTab=studentRoutes.has(saved.tab)?saved.tab:"study";if(studentTab!=="home"){history.replaceState(studentHistoryState("home"),"");history.pushState(studentHistoryState(studentTab),"")}else history.replaceState(studentHistoryState(studentTab),"")}await openLesson(lesson,{attempt:combinedAttempts()[saved.attemptId]||null,restoring:true})}
      else if(saved)rememberOpenLesson(p.id,null);
    }catch(err){notify(err.message)}
  }
}
function bindForm(id,task){
  $(id).addEventListener("submit",async event=>{
    event.preventDefault();const b=$(id).querySelector("button[type=submit]");b.disabled=true;notify("");
    try{await task()}catch(err){notify(err.message||"Có lỗi xảy ra.")}finally{b.disabled=false}
  });
}
function renderAccounts(){
  const term=$("searchAccounts").value.trim().toLocaleLowerCase("vi");
  const list=$("accountList");list.replaceChildren();
  $("accountCount").textContent=accounts.length+" tài khoản";
  for(const a of accounts.filter(a=>[a.full_name,a.email,a.student_code].some(v=>String(v||"").toLocaleLowerCase("vi").includes(term)))){
    const row=document.createElement("div");row.className="list-account";
    const name=document.createElement("b");name.textContent=a.full_name;row.append(name);
    const info=document.createElement("div");info.className="muted";info.textContent=[a.email,a.student_code,a.role==="admin"?"Admin":"Sinh viên"].filter(Boolean).join(" • ");row.append(info);
    const status=document.createElement("p");status.className=a.active?"active small":"locked small";status.textContent=a.active?(a.must_change?"Đã duyệt • Chờ đổi mật khẩu":"Đã duyệt"):"Đã khóa";row.append(status);
    if(a.role==="student"){
      const actions=document.createElement("div");actions.className="row";
      const lock=document.createElement("button");lock.type="button";lock.className="secondary";lock.textContent=a.active?"Khóa":"Mở khóa";
      lock.onclick=async()=>{if(!confirm((a.active?"Khóa":"Mở khóa")+" tài khoản "+a.full_name+"?"))return;lock.disabled=true;try{await api({action:"set_active",id:a.id,active:!a.active});await loadAccounts();notify("Đã cập nhật trạng thái.")}catch(err){notify(err.message)}finally{lock.disabled=false}};
      const remove=document.createElement("button");remove.type="button";remove.style.background="#a62c36";remove.textContent="Xóa tài khoản";
      remove.onclick=async()=>{if(!confirm("Xóa vĩnh viễn tài khoản "+a.full_name+" ("+a.email+") và lịch sử ôn tập? Mã sinh viên sẽ được giải phóng. Không thể hoàn tác."))return;const entered=prompt("Nhập chính xác email của học viên để xác nhận xóa:", "");if(entered===null)return;if(entered.trim().toLowerCase()!==a.email.toLowerCase()){notify("Email xác nhận không khớp. Chưa xóa tài khoản.");return}remove.disabled=true;try{await api({action:"delete_student",id:a.id,confirm_email:entered.trim()});await loadAccounts();notify("Đã xóa tài khoản học viên.")}catch(err){notify(err.message)}finally{remove.disabled=false}};
      actions.append(lock,remove);row.append(actions);
    }
    list.append(row);
  }
}
async function loadAccounts(){const id=profile?.id;const result=await api({action:"list"});if(profile?.id!==id||profile?.role!=="admin")return;accounts=result.accounts;renderAccounts()}
function combinedAttempts(){
 if(!canSaveStudyProgress())return {};
 return mergeAttempts(examData().attempts,...(remoteStudy[profile.id]||[]).map(d=>d.attempts));
}
function persistAttempt(a){
 if(!canSaveStudyProgress())return;
 try{const data=examData(),old=data.attempts?.[a.id];data.attempts={...data.attempts,...mergeAttempts(old?{[a.id]:old}:{},{[a.id]:a})};saveExamData(data)}
 catch{notify("Không lưu được tiến độ trên thiết bị. Vui lòng kiểm tra bộ nhớ.")}
}
function startLessonAttempt(session){
 const now=Date.now(),a={id:crypto.randomUUID(),lessonId:session.lessonId,path:session.path,openedAt:now,updatedAt:now,state:null};
 session.attempt=a;
 persistAttempt(a);
 void logLessonAttempt(session.userId,session.lessonId,a.id);
 return a;
}
async function logLessonAttempt(id,lessonId,attemptId){
 try{
  const result=await db.from("study_history").insert({id:attemptId,lesson_id:lessonId});
  if(profile?.id===id&&result.error&&profile.role!=="student")notify("Đã mở bài nhưng chưa lưu được lịch sử.");
 }catch{if(profile?.id===id&&profile.role!=="student")notify("Đã mở bài nhưng chưa lưu được lịch sử.")}
}
function captureAttempt(event){
 const s=wrongSession,d=event.data;
 if(!s||!canSaveStudyProgress()||profile.id!==s.userId||event.source!==$("lessonFrame").contentWindow||d?.nonce!==s.nonce||d.type!=="hoho-attempt-v1"||!validQuizState(d.state))return;
 if(d.reset||d.restoreFailed||!s.attempt){s.answered.clear();startLessonAttempt(s);rememberOpenLesson(s.userId,{lessonId:s.lessonId,path:s.path,attemptId:s.attempt.id,tab:activeStudyTab()})}
 const a=s.attempt;
 if(a.state&&JSON.stringify(a.state.order)!==JSON.stringify(d.state.order))return;
 s.attempt={...a,updatedAt:Math.max(Date.now(),a.updatedAt+1),state:d.state};
 persistAttempt(s.attempt);
}
async function openLesson(lesson,{attempt=null,fresh=false,restoring=false}={}){
  if(!canSaveStudyProgress())return;
  const id=profile.id;clearLesson(!restoring);const request=lessonOpenNumber;notify("Đang mở bài ôn tập…");
  try{
    const [{data,error}]=await Promise.all([db.storage.from("study-lessons").download(lesson.path),loadCorrections(),cloudLoad?.id===id?cloudLoad.task.catch(()=>{}):Promise.resolve()]);
    if(error||!data)throw Error("Chưa tải được bài này hoặc bài đã bị ẩn.");
    const content=await data.text();
    if(profile?.id!==id||!canSaveStudyProgress()||request!==lessonOpenNumber)return;
    const attempts=combinedAttempts();const chosen=attempt&&attempts[attempt.id]||attempt;
    const resume=!fresh?(chosen?.path===lesson.path&&chosen.state?chosen:latestIncomplete(attempts,lesson)):null;
    $("lessonSearch").value="";$("lessonSearchCount").textContent="";
    openedLesson=lesson.path;$("lessonTitle").textContent=lesson.title;
    $("back").textContent=activeStudyTab()==="history"?"← Lịch sử":["home","learnerHome"].includes(activeStudyTab())?(studentReady()?"← Trang chính":"← Lịch thi & kiểm tra"):"← Danh sách";
    const session={nonce:crypto.randomUUID(),userId:id,lessonId:lesson.id,path:lesson.path,answered:new Map(),attempt:resume};
    wrongSession=session;
    if(!resume)startLessonAttempt(session);
    rememberOpenLesson(id,{lessonId:lesson.id,path:lesson.path,attemptId:session.attempt.id,tab:activeStudyTab()});
    $("lessonFrame").srcdoc=bridgeLesson(content,session.nonce,answerFixes.filter(f=>f.lesson_id===lesson.id&&f.lesson_path===lesson.path),{state:resume?.state||null});
    showLibrarySections();show("lessonView",true);notify("");
    if(studentReady())markLessonOpened(lesson.id);
  }catch(err){if(request===lessonOpenNumber)notify(err.message)}
}


function lessonAnswerBridge(nonce,fixes=[],attemptConfig=null){
 const clean=x=>{const t=document.createElement("template");t.innerHTML=String(x);return t.content.textContent.trim()};
 const applyFixes=()=>{
  if(typeof quizData==="undefined"||!Array.isArray(quizData.questions))return;
  for(const q of quizData.questions){
   const opts=q.a.map(clean),matches=fixes.filter(f=>f.question===clean(q.q)&&JSON.stringify(f.choices)===JSON.stringify(opts.slice().sort()));
   if(matches.length===1&&opts.filter(x=>x===matches[0].answer).length===1){
    q.correct=opts.indexOf(matches[0].answer);
    if(typeof activeQuestions!=="undefined"&&Array.isArray(activeQuestions))for(const a of activeQuestions)if(a.num===q.num&&a.q===q.q){const i=a.a.map(clean).indexOf(matches[0].answer);if(i>=0)a.correct=i;}
   }
  }
 };
 applyFixes();
 const send=(question,choices,correctIndex,selectedIndex,restored=false)=>{
  if(!Array.isArray(choices))return;
  parent.postMessage({type:"hoho-answer-v1",nonce,question:clean(question),choices:choices.map(clean),correctIndex,selectedIndex,restored},"*");
 };
 window.hohoRecordAnswer=send;
 const answered=new Map();const answerKey=(question,choices)=>JSON.stringify([clean(question),choices.map(clean).sort()]);
 const sendReport=(question,choices)=>{if(!Array.isArray(choices))return;const correct=answered.get(answerKey(question,choices));if(typeof correct!=="string")return;const display=choices.map(clean),correctIndex=display.indexOf(correct);if(correctIndex<0)return;parent.postMessage({type:"hoho-report-v1",nonce,question:clean(question),choices:display,correctIndex},"*")};
 window.hohoReportQuestion=sendReport;
 let lastScenarioAnswer=null;
 const attachReports=()=>{
  if(document.querySelector(".question-card")){
   document.querySelectorAll(".question-card").forEach(card=>{
    const existing=card.querySelector("[data-hoho-report]");if(existing){existing.disabled=!card.classList.contains("answered");existing.style.opacity=existing.disabled?".45":"1";return;}
    const idx=Number(card.id.replace("q-card-",""));const q=typeof activeQuestions!=="undefined"?activeQuestions[idx]:null;
    const b=document.createElement("button");b.type="button";b.dataset.hohoReport="1";b.textContent="⚑ Báo lỗi";b.style.cssText="display:block;margin:0 0 10px auto;background:#fff4d7;border:1px solid #e8d39a;border-radius:8px;color:#795b12;font:600 13px system-ui;cursor:pointer;padding:7px 10px";b.disabled=!card.classList.contains("answered");b.onclick=()=>{if(q&&card.classList.contains("answered"))sendReport(q.q,q.a)};const actions=document.createElement("div");actions.style.cssText="display:flex;justify-content:flex-end;align-items:center;gap:14px;margin:0 0 8px";b.style.cssText="background:transparent;border:0;color:#64748b;font:500 13px system-ui;cursor:pointer;padding:6px 0;margin:0";b.style.opacity=b.disabled?".45":"1";b.title="Chọn đáp án trước khi báo lỗi";actions.append(b);card.prepend(actions);if(q&&typeof quizData!=="undefined"){const canonical=quizData.questions.find(x=>x.num===q.num&&x.q===q.q);if(canonical){const mark=document.createElement("button");mark.type="button";mark.textContent="☆ Lưu câu";mark.style.cssText="background:transparent;border:0;color:#176b50;font:500 13px system-ui;cursor:pointer;padding:6px 0;margin:0";mark.onclick=()=>parent.postMessage({type:"hoho-bookmark-v1",nonce,question:clean(canonical.q),choices:canonical.a.map(clean),correctIndex:canonical.correct},"*");window.addEventListener("message",e=>{if(e.source===parent&&e.data?.type==="hoho-bookmark-state"&&e.data.nonce===nonce&&e.data.question===clean(canonical.q))mark.textContent=e.data.saved?"★ Đã lưu":"☆ Lưu câu"});actions.prepend(mark);parent.postMessage({type:"hoho-bookmark-query",nonce,question:clean(canonical.q),choices:canonical.a.map(clean),correctIndex:canonical.correct},"*")}}
   });
  }else if(typeof S!=="undefined"&&typeof cur!=="undefined"&&cur&&typeof st!=="undefined"&&S[st]){
   const app=document.getElementById("app");if(app&&!app.querySelector("[data-hoho-report]")&&app.querySelector(".res")&&lastScenarioAnswer){
    const b=document.createElement("button");b.type="button";b.dataset.hohoReport="1";b.textContent="⚑ Báo lỗi tình huống";b.style.cssText="display:block;margin:12px auto;background:transparent;border:0;color:#386957;font:13px system-ui;cursor:pointer;padding:8px";b.onclick=()=>{if(lastScenarioAnswer)sendReport(lastScenarioAnswer.question,lastScenarioAnswer.choices)};app.appendChild(b);
   }
  }
 };
 const searchNorm=x=>String(x||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/gi,"d").toLowerCase().trim();let query="";const searchStyle=document.createElement("style");searchStyle.textContent=".question-card[data-hoho-filtered]{display:none!important}";document.head.append(searchStyle);const searchCards=()=>{const cards=[...document.querySelectorAll(".question-card")];let count=0;for(const card of cards){const title=card.querySelector(".question-title");const hit=!query||searchNorm(title?.textContent||card.textContent).includes(query)||searchNorm(card.textContent).includes(query);card.toggleAttribute("data-hoho-filtered",!hit);if(hit)count++}parent.postMessage({type:"hoho-search-result",nonce,count,total:cards.length},"*")};window.addEventListener("message",e=>{if(e.source===parent&&e.data?.type==="hoho-search"&&e.data.nonce===nonce){query=searchNorm(e.data.query);searchCards()}});
 const safeAttach=()=>{try{applyFixes();attachReports();searchCards()}catch(e){console.warn("Hoho report buttons:",e)}};safeAttach();window.addEventListener("load",safeAttach);const host=document.getElementById("quiz-box")||document.getElementById("app")||document.body;if(host)new MutationObserver(safeAttach).observe(host,{childList:true,subtree:true});
 if(typeof selectAnswer==="function"&&typeof quizData!=="undefined"&&typeof activeQuestions!=="undefined"){
  const original=selectAnswer;
  let progress=null,restoring=false;
  const canonicalOf=q=>quizData.questions.find(x=>x.num===q.num&&x.q===q.q);
  const remember=(q,selectedOptIndex,record)=>{
   const canonical=canonicalOf(q);if(!canonical)return;
   const selected=canonical.a.indexOf(q.a[selectedOptIndex]);
   const correctText=clean(q.a[q.correct]),actualCorrect=canonical.a.map(clean).indexOf(correctText);
   if(selected>=0&&actualCorrect>=0){answered.set(answerKey(canonical.q,canonical.a),correctText);send(canonical.q,canonical.a,actualCorrect,selected,!record)}
  };
  const snapshot=(flags={})=>{
   if(progress)parent.postMessage({type:"hoho-attempt-v1",nonce,state:progress,...flags},"*");
  };
  const captureLayout=()=>{
   if(!activeQuestions.length||activeQuestions.length!==quizData.questions.length)return null;
   const used=new Set(),order=[];
   for(const q of activeQuestions){
    const i=quizData.questions.findIndex((x,j)=>!used.has(j)&&x.num===q.num&&x.q===q.q);
    if(i<0)return null;used.add(i);
    const canonical=quizData.questions[i],usedOptions=new Set(),opts=[];
    for(const value of q.a){const j=canonical.a.findIndex((x,k)=>x===value&&!usedOptions.has(k));if(j<0)return null;usedOptions.add(j);opts.push(j)}
    if(opts.length!==canonical.a.length)return null;order.push([i,opts]);
   }
   return {order,answers:order.map(()=>null),last:-1};
  };
  const restore=state=>{
   if(!state||typeof renderQuiz!=="function"||state.order.length!==quizData.questions.length)return false;
   const qs=[];
   for(const [i,opts] of state.order){
    const q=quizData.questions[i];if(!q||opts.length!==q.a.length||opts.some(j=>j<0||j>=q.a.length))return false;
    qs.push({...q,a:opts.map(j=>q.a[j]),correct:opts.indexOf(q.correct)});
   }
   activeQuestions=qs;renderQuiz();answered.clear();restoring=true;
   try{
    progress=JSON.parse(JSON.stringify(state));
    progress.answers.forEach((choice,i)=>{if(choice===null)return;original(i,choice);remember(activeQuestions[i],choice,false)});
   }finally{restoring=false}
   safeAttach();
   if(progress.answers.some(x=>x===null)){
    const after=progress.answers.findIndex((x,i)=>i>progress.last&&x===null),next=after<0?progress.answers.indexOf(null):after;
    requestAnimationFrame(()=>document.getElementById("q-card-"+next)?.scrollIntoView({block:"start"}));
   }
   return true;
  };
  selectAnswer=function(qIndex,selectedOptIndex){
   const card=document.getElementById("q-card-"+qIndex);
   if(!card||card.classList.contains("answered"))return original.apply(this,arguments);
   applyFixes();const q=activeQuestions[qIndex];
   const result=original.apply(this,arguments);
   if(card.classList.contains("answered")){
    remember(q,selectedOptIndex,!restoring);
    if(progress&&!restoring&&Number.isInteger(qIndex)&&Number.isInteger(selectedOptIndex)&&qIndex>=0&&qIndex<progress.answers.length&&selectedOptIndex>=0&&selectedOptIndex<progress.order[qIndex][1].length){
     progress.answers[qIndex]=selectedOptIndex;progress.last=qIndex;snapshot();
    }
   }
   safeAttach();return result;
  };
  if(attemptConfig){
   const setup=()=>{
    applyFixes();
    if(attemptConfig.state&&restore(attemptConfig.state))return;
    progress=captureLayout();snapshot(attemptConfig.state?{restoreFailed:true}:{});
   };
   if(document.readyState==="complete")setup();else window.addEventListener("load",setup,{once:true});
   if(typeof resetQuiz==="function"){
    const originalReset=resetQuiz;
    resetQuiz=function(){
     const result=originalReset.apply(this,arguments);
     answered.clear();applyFixes();progress=captureLayout();snapshot({reset:true});return result;
    };
   }
  }

 }else if(typeof finish==="function"&&typeof S!=="undefined"&&typeof react==="function"&&typeof R!=="undefined"){
  const original=finish;
  finish=function(say){
   const s=S[st],scenario=cur;
   const clues=s.rs.map(r=>R[r]+": "+react(r,scenario.h).t).join("\n");
   const result=original.apply(this,arguments);
   const question="Trạm "+s.n+" – Dựa vào các phản ứng sau, dịch chiết có chứa "+s.n.toLowerCase()+" không?\n"+clues,choices=["Có","Không"];lastScenarioAnswer={question,choices};const correctIndex=scenario.h.indexOf(st)>-1?0:1;answered.set(answerKey(question,choices),choices[correctIndex]);send(question,choices,correctIndex,say?0:1);safeAttach();
   return result;
  };
 }
}
function bridgeLesson(content,nonce,fixes=[],attemptConfig=null){
 // Only add a small bridge to the isolated frame; no credentials are passed to it.
 const script="<scr"+"ipt>("+lessonAnswerBridge.toString()+")("+JSON.stringify(nonce)+","+JSON.stringify(fixes).replace(/</g,"\\u003c")+","+JSON.stringify(attemptConfig).replace(/</g,"\\u003c")+");</scr"+"ipt>";
 const i=content.toLowerCase().lastIndexOf("</body>");
 return i>=0?content.slice(0,i)+script+content.slice(i):content+script;
}
let wrongRows=[],wrongSession=null,wrongLoad=0,wrongQueue=Promise.resolve(),reviewItems=[],reviewIndex=0;
function resetWrong(){
 wrongSession=null;++wrongLoad;wrongRows=[];reviewItems=[];reviewIndex=0;show("wrongReview",false);show("wrongPractice",false);show("wrongGroups",true);$("wrongGroups").replaceChildren();$("wrongChoices").replaceChildren();$("wrongQuestion").textContent="";$("wrongFeedback").textContent="";$("wrongProgress").textContent="";$("wrongTotal").textContent=$("wrongResolved").textContent=$("wrongRemaining").textContent="0";$("wrongFilter").replaceChildren(new Option("Tất cả môn học",""));show("wrongSaveStatus",false);
}
function validAnswer(d){
 return typeof d.question==="string"&&d.question.trim().length>0&&d.question.length<=5000&&Array.isArray(d.choices)&&d.choices.length>=2&&d.choices.length<=8&&d.choices.every(x=>typeof x==="string"&&x.length<=3000)&&Number.isInteger(d.correctIndex)&&Number.isInteger(d.selectedIndex)&&d.correctIndex>=0&&d.correctIndex<d.choices.length&&d.selectedIndex>=0&&d.selectedIndex<d.choices.length&&new TextEncoder().encode(JSON.stringify(d.choices)).length<=19000;
}
// Register the whole submission synchronously so loadWrong waits for every answer.
function queueAnswers(id,answers){
 if(!answers.length)return Promise.resolve();
 const save=wrongQueue.then(async()=>{
  if(profile?.id!==id||!canSaveStudyProgress())return;
  const keys=checkResult(await db.rpc("hoho_sync_answers",{p_user:id,p_answers:answers}));
  if(profile?.id!==id)return;
  if(!Array.isArray(keys)||keys.length!==answers.length)throw Error("Chưa đồng bộ đủ câu trả lời.");
  recordStudy(id,answers,keys);
 });
 wrongQueue=save.catch(()=>{});
 return save;
}
function storeAnswer(id,lessonId,d){
 const {question,choices,correctIndex,selectedIndex}=d;
 return queueAnswers(id,[{lesson_id:lessonId,question,choices,correctIndex,selectedIndex}]);
}
function captureAnswer(event){
 const d=event.data,s=wrongSession;
 if(!s||event.source!==$("lessonFrame").contentWindow||!d||d.type!=="hoho-answer-v1"||d.nonce!==s.nonce||!validAnswer(d)||profile?.id!==s.userId)return;
 s.answered.set(JSON.stringify([d.question,d.choices.slice().sort()]),d);
 if(d.restored===true&&s.attempt?.state)return;
 void storeAnswer(s.userId,s.lessonId,d).catch(()=>{if(profile?.id===s.userId){$("wrongSaveStatus").textContent="Chưa lưu được câu trả lời. Kiểm tra kết nối.";show("wrongSaveStatus",true);notify("Có câu trả lời chưa được lưu.")}});
}
async function loadWrong(){
 const id=profile?.id;if(!id)return;
 const n=++wrongLoad;await wrongQueue;
 let rows=[];
 const corrections=loadCorrections().then(()=>null,error=>error);
 for(let offset=0;offset<5000;offset+=200){
  const result=await db.from("study_wrong_answers").select("*").eq("user_id",id).order("updated_at",{ascending:false}).order("lesson_id").order("question_key").range(offset,offset+199);
  if(profile?.id!==id||n!==wrongLoad)return;
  const page=checkResult(result)||[];rows.push(...page);if(page.length<200)break;
 }
 if(profile?.id!==id||n!==wrongLoad)return;
 const correctionError=await corrections;if(correctionError)throw correctionError;if(profile?.id!==id||n!==wrongLoad)return;wrongRows=rows.filter(r=>library.some(l=>l.id===r.lesson_id)).map(r=>({...r,correct_index:correctedIndex(r)}));
 $("wrongHint").hidden=rows.length<5000;$("wrongHint").textContent=rows.length>=5000?"Hiển thị tối đa 5.000 câu đã lưu gần nhất.":"";
 const filter=$("wrongFilter"),selected=filter.value;filter.replaceChildren(new Option("Tất cả môn học",""));for(const s of subjects)filter.append(new Option(s.title,s.id));filter.value=selected;if(filter.selectedIndex<0)filter.value="";
 renderWrongGroups();
}
function renderWrongGroups(){
 const selected=$("wrongFilter").value;
 const rows=wrongRows.filter(r=>!selected||library.find(l=>l.id===r.lesson_id)?.subject_id===selected);
 const remaining=rows.filter(r=>!r.resolved);
 $("wrongTotal").textContent=rows.length;$("wrongResolved").textContent=rows.length-remaining.length;$("wrongRemaining").textContent=remaining.length;
 const list=$("wrongGroups");list.replaceChildren();
 if(!remaining.length){list.append(el("p",rows.length?"Bạn đã khắc phục hết câu sai trong mục này.":"Chưa có câu sai được lưu.","muted"));return}
 for(const s of subjects){
  if(selected&&selected!==s.id)continue;
  for(const l of library.filter(l=>l.subject_id===s.id)){
   const records=remaining.filter(r=>r.lesson_id===l.id);if(!records.length)continue;
   const row=el("div",undefined,"wrong-group review-list-row");const info=el("div",undefined,"review-list-info"),count=el("p",undefined,"review-list-count");count.append(el("b",String(records.length))," câu cần ôn lại");info.append(el("b",s.title+" • "+l.title),count);row.append(info);const b=el("button","Ôn ngay","review-list-action");b.onclick=()=>startWrong(records);row.append(b);list.append(row);
  }
 }
}
function startWrong(records){reviewItems=records.slice();reviewIndex=0;show("wrongGroups",false);show("wrongPractice",true);renderWrongQuestion()}
function renderWrongQuestion(){
 const r=reviewItems[reviewIndex];if(!r){exitWrong();notify("Đã hoàn thành lượt ôn câu sai.");return}
 $("wrongProgress").textContent="Câu "+(reviewIndex+1)+" / "+reviewItems.length;
 bindWrongBookmark(r);$("wrongQuestion").textContent=r.question;$("wrongFeedback").textContent="";show("wrongNext",false);$("reportWrong").disabled=true;
 const list=$("wrongChoices");list.replaceChildren();
 r.choices.forEach((choice,i)=>{const b=el("button",undefined,"wrong-choice");b.type="button";b.append(el("span",String.fromCharCode(65+i)+".","wrong-choice-letter"),el("span",choice,"wrong-choice-text"));b.onclick=async()=>{
  const id=profile?.id;if(!id||activeStudyTab()!=="wrong")return;
  const buttons=[...list.querySelectorAll("button")];buttons.forEach(x=>x.disabled=true);
  const d={question:r.question,choices:r.choices,correctIndex:r.correct_index,selectedIndex:i};
  try{await storeAnswer(id,r.lesson_id,d);if(profile?.id!==id||reviewItems[reviewIndex]!==r)return;buttons[r.correct_index].classList.add("good");if(i!==r.correct_index)b.classList.add("bad");$("wrongFeedback").textContent=i===r.correct_index?"Chính xác! Câu này đã được khắc phục.":"Chưa đúng. Câu này vẫn nằm trong danh sách cần ôn.";show("wrongNext",true);$("reportWrong").disabled=false}catch(e){if(profile?.id===id){$("wrongFeedback").textContent="Chưa lưu được kết quả. Vui lòng thử lại.";buttons.forEach(x=>x.disabled=false)}}
 };list.append(b)});
}
function exitWrong(){reviewItems=[];reviewIndex=0;show("wrongPractice",false);show("wrongGroups",true);$("wrongChoices").replaceChildren();loadWrong().catch(e=>notify(e.message))}
function bindWrong(){
 window.addEventListener("message",captureAnswer);window.addEventListener("message",captureBookmark);window.addEventListener("message",captureAttempt);
 $("wrongReload").onclick=()=>loadWrong().catch(e=>notify(e.message));
 $("wrongFilter").onchange=()=>{if(!$("wrongPractice").hidden)exitWrong();else renderWrongGroups()};
 $("wrongExit").onclick=exitWrong;$("wrongNext").onclick=()=>{reviewIndex++;renderWrongQuestion()};
}


let answerFixes=[];
async function loadCorrections(){
 const id=profile?.id;if(!id)return;
 const r=await db.from("study_answer_corrections").select("lesson_id,lesson_path,question,choices,answer");
 if(profile?.id!==id)return;
 if(r.error){if(["42P01","PGRST205"].includes(r.error.code)){answerFixes=[];return}throw Error("Không tải được đáp án cập nhật.");}
 answerFixes=r.data||[];
}
function correctedIndex(q){
 const l=library.find(x=>x.id===q.lesson_id),opts=q.choices;
 if(!l||!Array.isArray(opts))return q.correct_index;
 const f=answerFixes.find(x=>x.lesson_id===l.id&&x.lesson_path===l.path&&x.question===q.question&&JSON.stringify(x.choices)===JSON.stringify(opts.slice().sort()));
 return f&&opts.filter(x=>x===f.answer).length===1?opts.indexOf(f.answer):q.correct_index;
}
async function inspectReport(r,l){
 const opts=reportChoices(r.question).map(x=>x.text).sort(),stem=r.question.split(/\n\s*[A-Z]\.\s*/)[0].trim();
 if(opts.length<2||new Set(opts).size!==opts.length)throw Error("Không xác định được các lựa chọn.");
 const {data,error}=await db.storage.from("study-lessons").download(l.path);
 if(error||!data)throw Error("Không tải được bài.");
 const content=await data.text(),nonce=crypto.randomUUID();
 const frame=el("iframe");frame.hidden=true;frame.setAttribute("sandbox","allow-scripts");
 const probe=function(n,stem,opts){const clean=x=>{const t=document.createElement("template");t.innerHTML=String(x);return t.content.textContent.trim()};let matches=[];if(typeof quizData!=="undefined"&&Array.isArray(quizData.questions))matches=quizData.questions.filter(q=>clean(q.q)===stem&&JSON.stringify(q.a.map(clean).sort())===JSON.stringify(opts)).map(q=>({question:clean(q.q),choices:q.a.map(clean),correct:q.correct}));parent.postMessage({type:"hoho-inspect",nonce:n,matches},"*")};
 return new Promise((resolve,reject)=>{
  const end=()=>{clearTimeout(timer);window.removeEventListener("message",receive);frame.remove()};
  const receive=e=>{if(e.source!==frame.contentWindow||e.data?.type!=="hoho-inspect"||e.data.nonce!==nonce)return;end();const m=e.data.matches;if(!Array.isArray(m)||m.length!==1||!Number.isInteger(m[0].correct)||!m[0].choices[m[0].correct])return reject(Error("Không tìm được duy nhất câu hỏi trong bài hiện tại."));resolve(m[0])};
  const timer=setTimeout(()=>{end();reject(Error("Không đọc được cấu trúc câu hỏi."))},6000);
  window.addEventListener("message",receive);
  const script="<scr"+"ipt>("+probe.toString()+")("+[nonce,stem,opts].map(x=>JSON.stringify(x).replace(/</g,"\\u003c")).join(",")+");</scr"+"ipt>";
  frame.srcdoc=content+script;document.body.append(frame);
 });
}
let reportContext=null,reportRows=[],reportLoad=0,adminReportBadgeRequest=0;
function setAdminReportBadge(count){
 const button=document.querySelector('[data-admin-tab="reports"]');if(!button)return;
 let badge=button.querySelector('.admin-report-count');
 if(!count){badge?.remove();button.removeAttribute("aria-label");return}
 if(!badge){badge=el("span",undefined,"admin-report-count");badge.style.cssText="position:absolute;top:4px;right:5px;min-width:18px;height:18px;padding:0 4px;box-sizing:border-box;border-radius:999px;background:#b42336;color:white;display:grid;place-items:center;font:700 11px/1 system-ui;pointer-events:none";badge.setAttribute("aria-hidden","true");button.style.position="relative";button.append(badge)}
 badge.textContent=count>99?"99+":String(count);button.setAttribute("aria-label","Báo lỗi: "+count+" chưa xử lý");
}
async function refreshAdminReportBadge(){
 const p=profile;if(!p?.active||p.role!=="admin"||p.must_change||!document.querySelector('[data-admin-tab="reports"]'))return;
 const request=++adminReportBadgeRequest;
 const {count,error}=await db.from("study_question_reports").select("id",{count:"exact",head:true}).eq("status","pending");
 if(!error&&request===adminReportBadgeRequest&&profile?.id===p.id&&profile.role==="admin"&&profile.active&&!profile.must_change&&Number.isInteger(count))setAdminReportBadge(count);
}
const reasonLabels={answer:"Đáp án chưa chính xác",content:"Nội dung câu hỏi bị sai",typo:"Lỗi chính tả",display:"Lỗi hiển thị",other:"Khác"};
const reportLabels={pending:"Chưa xử lý",resolved:"Đã xử lý",no_issue:"Không có lỗi"};
function closeReport(){reportContext=null;const dialog=$("reportDialog");if(dialog.open)dialog.close();$("reportForm").reset();$("reportQuestion").textContent="";$("reportMessage").textContent=""}
function resetReports(){++reportLoad;++adminReportBadgeRequest;setAdminReportBadge(0);reportRows=[];closeReport();$("reportList").replaceChildren();$("reportFilter").value="";$("reportSearch").value="";show("reportsView",false)}
function reportChoices(question){return Array.from(question.matchAll(/(?:^|\n)\s*([A-Z])\.\s*([^\n]+)/g),m=>({key:m[1],text:m[2].trim()}))}
function proposalChoices(c){return Array.isArray(c?.choices)&&Number.isInteger(c.correctIndex)&&c.correctIndex>=0&&c.correctIndex<c.choices.length?c.choices.map((text,i)=>({key:String.fromCharCode(65+i),text,index:i})).filter(x=>(x.index!==c.correctIndex&&reportNorm(x.text)!==reportNorm(c.choices[c.correctIndex]))):[]}
function refreshReportProposal(){const select=$("reportProposal"),choices=proposalChoices(reportContext);select.replaceChildren(new Option("Chọn đáp án đề xuất",""));for(const c of choices)select.add(new Option(c.key+". "+c.text,c.key+". "+c.text));select.add(new Option("Không có đáp án phù hợp","Không có đáp án phù hợp"));const visible=$("reportReason").value==="answer"&&Array.isArray(reportContext?.choices);$("reportProposalWrap").hidden=!visible;select.required=visible;}
function openReport(lessonId,question,choices=null,correctIndex=null){
 if(!profile?.active||profile.must_change||!library.some(l=>l.id===lessonId)||typeof question!=="string")return;
 const q=question.trim().slice(0,5000);if(!q)return;
 closeReport();const valid=Array.isArray(choices)&&Number.isInteger(correctIndex)&&correctIndex>=0&&correctIndex<choices.length;reportContext={userId:profile.id,lessonId,question:q,choices:valid?choices.slice():null,correctIndex:valid?correctIndex:null};const reason=$("reportReason").querySelector('option[value="answer"]');reason.disabled=!valid;if(reason.disabled&&$("reportReason").value==="answer")$("reportReason").value="other";$("reportQuestion").textContent=q;const lesson=library.find(l=>l.id===lessonId),subject=subjects.find(x=>x.id===lesson?.subject_id);if($("reportLessonName"))$("reportLessonName").textContent=[subject?.title,lesson?.title].filter(Boolean).join(" · ");refreshReportProposal();$("reportDialog").showModal();
}
function captureReport(event){
 const d=event.data,s=wrongSession;
 if(!s||event.source!==$("lessonFrame").contentWindow||!d||d.type!=="hoho-report-v1"||d.nonce!==s.nonce||profile?.id!==s.userId||typeof d.question!=="string")return;
 if(!Array.isArray(d.choices)||!d.choices.every(x=>typeof x==="string"))return;const a=s.answered.get(JSON.stringify([d.question,d.choices.slice().sort()]));if(!a)return;
 const correctIndex=d.choices.indexOf(a.choices[a.correctIndex]);if(correctIndex<0||correctIndex!==d.correctIndex)return;
 openReport(s.lessonId,d.question+"\n"+d.choices.map((x,i)=>String.fromCharCode(65+i)+". "+x).join("\n"),d.choices,correctIndex);
}
async function loadReports(){
 const id=profile?.id;if(!id)return;const n=++reportLoad;
 let rows=[];
 for(let offset=0;offset<5000;offset+=200){
  let query=db.from("study_question_reports").select("*").order("created_at",{ascending:false}).order("id").range(offset,offset+199);
  if(profile.role!=="admin")query=query.eq("user_id",id);
  const result=await query;if(profile?.id!==id||n!==reportLoad)return;
  const page=checkResult(result)||[];rows.push(...page);if(page.length<200)break;
 }
 if(profile?.id!==id||n!==reportLoad)return;
 reportRows=rows;renderReports();if(profile.role==="admin")void refreshAdminReportBadge().catch(()=>{});if(profile.role==='student'&&studentTab==='reports'){const latest=rows.reduce((a,r)=>r.handled_at&&r.handled_at>a?r.handled_at:a,'');if(latest)try{const key='hoho-report-seen:'+id;const seen=localStorage.getItem(key)||'';if(latest>seen)localStorage.setItem(key,latest)}catch{};setStudentReportBadge(0);refreshReportBadge().catch(()=>{});}
}
function setStudentReportBadge(count){
 for(const tab of ["account","reports"]){
  const b=document.querySelector('[data-student-tab="'+tab+'"]');if(!b)continue;
  b.classList.toggle("has-report-update",count>0);
  if(count>0)b.setAttribute("aria-label",(tab==="account"?"Tài khoản":"Góp ý")+", "+count+" phản hồi mới");
  else b.removeAttribute("aria-label");
  b.querySelector(".report-update-count")?.remove();
 }
}
async function refreshReportBadge(){const id=profile?.id;if(profile?.role!=="student")return;const r=await db.from("study_question_reports").select("id,handled_at").eq("user_id",id).neq("status","pending");if(r.error||profile?.id!==id)return;const seen=localStorage.getItem('hoho-report-seen:'+id)||'';const count=(r.data||[]).filter(x=>x.handled_at&&x.handled_at>seen).length;setStudentReportBadge(count);}
function reportNorm(x){return String(x||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/gi,"d").toLowerCase().trim()}
function filterReportCards(){const q=reportNorm($("reportSearch").value);const cards=[...$("reportList").querySelectorAll(".report-item")];let n=0;for(const card of cards){const hit=!q||card.dataset.search.includes(q);card.hidden=!hit;if(hit)n++} $("reportSearchCount").textContent=q?`${n}/${cards.length} góp ý`:`${cards.length} góp ý`; $("reportEmpty").hidden=!q||n>0;}
function responseParts(value){const lines=String(value||"").split("\n");if(!lines[0].startsWith("Đáp án đã xác nhận: "))return {answer:"",reason:"",note:String(value||"")};const answer=lines.shift().slice("Đáp án đã xác nhận: ".length);const reason=lines[0]?.startsWith("Lý do: ")?lines.shift().slice(6):"";const old=lines.findIndex(x=>x.startsWith("Đáp án đã xác nhận: "));return {answer,reason,note:lines.slice(0,old<0?lines.length:old).join("\n").trim()}}
function renderReports(){
 if(!profile)return;
 const admin=profile.role==="admin",filter=$("reportFilter").value,list=$("reportList");list.replaceChildren();
 const rows=reportRows.filter(r=>!filter||r.status===filter);
 if(!rows.length){list.append(el("p","Chưa có góp ý trong mục này.","muted"));filterReportCards();return}
 for(const r of rows){
  const l=library.find(x=>x.id===r.lesson_id),s=subjects.find(x=>x.id===l?.subject_id),a=accounts.find(x=>x.id===r.user_id);
  const item=el("div",undefined,"report-item");item.dataset.search=reportNorm([s?.title,l?.title,a?.full_name,a?.email,a?.student_code,r.question,r.detail,r.response,reasonLabels[r.reason]].join(" "));
  item.classList.add("report-flat");
  const head=el("div",undefined,"report-flat-head");
  head.append(el("b",[s?.title,l?.title||"Bài hiện không khả dụng"].filter(Boolean).join(" • ")),el("span",reportLabels[r.status]||r.status,"report-badge"+(r.status==="pending"?"":" done")));
  const meta=el("div",undefined,"report-flat-meta");
  if(admin)meta.append(el("span",a?.full_name||"Học viên"));
  meta.append(el("span",new Date(r.created_at).toLocaleString("vi-VN",{timeZone:"Asia/Ho_Chi_Minh"})));
  item.append(head,meta);
  const opts=reportChoices(r.question),general=r.question.startsWith("Lỗi chung của bài:");
  const content=item;
  const qbox=el("div",undefined,"report-question-box");qbox.append(el("strong",opts.length?r.question.split(/\n\s*[A-Z]\.\s*/)[0]:r.question));for(const c of opts){const row=el("div",undefined,"report-option");row.append(el("b",c.key+"."),el("span",c.text));qbox.append(row)}
  if(!general)content.append(qbox);
  if(r.detail){const parts=r.detail.split("\n");if(parts[0].startsWith("Đáp án đề xuất: ")){content.append(el("p",parts.shift(),"report-proposal"));if(parts.length)content.append(el("p",parts.join("\n")));}else content.append(el("p",r.detail));}
  content.append(el("div",(general?"Góp ý chung · ":"")+(reasonLabels[r.reason]||r.reason),"report-reason"));
  const resultParts=responseParts(r.response);
  if(r.response){
   const result=el("div",undefined,"report-flat-response");
   result.append(el("small","Phản hồi của Admin"));
   if(resultParts.answer){const option=opts.find(c=>c.text===resultParts.answer);result.append(el("strong",(option?option.key+". ":"")+resultParts.answer));if(resultParts.reason)result.append(el("div","Lý do: "+resultParts.reason));}
   if(resultParts.note)result.append(el("div",resultParts.note));
   item.append(result);
  }
  if(admin){
   const response=el("textarea");response.rows=3;response.maxLength=2000;response.placeholder="Phản hồi cho học viên";response.value=resultParts.note;response.setAttribute("aria-label","Phản hồi Admin");
   const actions=el("div",undefined,"row");
   const editActions=el("div",undefined,"report-edit-actions");item.append(editActions);
   if(r.reason==="answer"&&l&&reportChoices(r.question).length>=2){
    const panel=el("div");panel.style.cssText="padding:12px;margin:12px 0;background:#edf6f0;border:1px solid #c9dfd2;border-radius:12px;display:grid;gap:8px";
    const current=el("p","Đáp án hiện tại: chưa kiểm tra");current.style.margin="0";
    const choices=el("div");choices.setAttribute("role","group");choices.setAttribute("aria-label","Chọn đáp án đúng theo báo lỗi");choices.style.cssText="display:grid;gap:8px";
    const inspect=el("button","Kiểm tra đáp án hiện tại","secondary");const save=el("button",r.status==="pending"?"Lưu đáp án và hoàn tất":"Lưu chỉnh sửa mới");save.disabled=true;
    let matched=null,selected=null,currentText=null,originalText=null,busy=false;
    const reason=el("textarea");reason.rows=2;reason.maxLength=2000;reason.placeholder="Lý do chỉnh sửa (bắt buộc)";reason.setAttribute("aria-label","Lý do chỉnh sửa");const history=el("div");history.style.cssText="display:grid;gap:6px";const restore=el("button","Chọn lại đáp án gốc","secondary");restore.disabled=true;restore.onclick=()=>{selected=options.find(c=>c.text===originalText);save.disabled=!selected;renderChoices()};
    const proposed=(r.detail||"").split("\n")[0].replace(/^Đáp án đề xuất: /,"");
    const options=reportChoices(r.question);
    function renderChoices(){choices.replaceChildren();for(const c of options){
      const b=el("button");b.type="button";b.disabled=!matched||busy;b.setAttribute("aria-pressed",String(selected===c));b.style.cssText="display:grid;gap:5px;text-align:left;white-space:normal;line-height:1.45;padding:12px;border-radius:10px;border:2px solid "+(selected===c?"#18765b":"#c9dfd2")+";background:"+(selected===c?"#d4f0e2":"#fff")+";color:#234038";
      b.append(el("span",c.key+". "+c.text));
      const tags=[];if(c.text===originalText)tags.push("Đáp án gốc");if(c.text===currentText)tags.push("Đáp án hiện tại");if(proposed===c.key+". "+c.text)tags.push("Học viên đề xuất");if(selected===c)tags.push("Đã chọn để lưu");
      if(tags.length){const tag=el("small",tags.join(" • "));tag.style.cssText="font-weight:600;color:#365b4c";b.append(tag);}
      b.onclick=()=>{selected=c;save.disabled=false;renderChoices();};choices.append(b);
    }}
    renderChoices();
    inspect.onclick=async()=>{inspect.disabled=true;matched=null;selected=null;currentText=null;originalText=null;restore.disabled=true;history.replaceChildren();save.disabled=true;renderChoices();try{adminGuard();await loadCorrections();const found=await inspectReport(r,l);const idx=correctedIndex({lesson_id:l.id,question:found.question,choices:found.choices,correct_index:found.correct});if(!options.every(c=>found.choices.filter(x=>x===c.text).length===1))throw Error("Không khớp đáp án trong báo lỗi.");const log=await db.from("study_answer_history").select("original_answer,previous_answer,new_answer,reason,changed_at").eq("lesson_id",l.id).eq("lesson_path",l.path).eq("question",found.question).eq("choices",JSON.stringify(found.choices.slice().sort())).order("changed_at",{ascending:true});if(log.error)throw Error("Chưa tải được lịch sử. Kiểm tra SQL answer-history.sql.");matched=found;originalText=found.choices[found.correct];currentText=matched.choices[idx];restore.disabled=false;history.append(el("strong","Lịch sử chỉnh sửa"),el("p","Đáp án gốc: "+originalText));if(!(log.data||[]).length)history.append(el("small",currentText===originalText?"Chưa có lịch sử chỉnh sửa.":"Đã sửa trước khi bật lịch sử; không có thông tin các lần sửa cũ.","muted"));for(const row of log.data||[]){const entry=el("div");entry.style.cssText="background:#fff;padding:10px;border-radius:8px";entry.append(el("b",row.previous_answer+" → "+row.new_answer),el("p",row.reason),el("small",new Date(row.changed_at).toLocaleString("vi-VN",{timeZone:"Asia/Ho_Chi_Minh"}),"muted"));history.append(entry)}const currentChoice=options.find(c=>c.text===currentText);current.textContent="Đáp án hiện tại: "+currentChoice.key+". "+currentText;renderChoices()}catch(e){matched=null;current.textContent=e.message;renderChoices()}finally{inspect.disabled=false}};
    save.onclick=async()=>{if(!matched||selected===null){notify("Chọn đáp án chính xác trước khi lưu.");return}const answer=selected.text;const why=reason.value.trim();if(!why){notify("Nhập lý do chỉnh sửa.");return}if(!confirm("Xác nhận đáp án đúng: "+selected.key+". "+answer+"?"))return;save.disabled=true;busy=true;inspect.disabled=true;restore.disabled=true;renderChoices();try{adminGuard();const result=await db.rpc("hoho_revise_answer",{p_report:r.id,p_path:l.path,p_question:matched.question,p_choices:matched.choices.slice().sort(),p_original:originalText,p_expected:currentText,p_answer:answer,p_reason:why,p_response:("Đáp án đã xác nhận: "+answer+"\nLý do: "+why+(response.value.trim()?"\n"+response.value.trim():"")).slice(0,2000)});if(result.error)throw Error("Chưa lưu được đáp án. Kiểm tra SQL nâng cấp hoặc tải lại nếu đáp án vừa thay đổi.");await loadCorrections();await loadReports();notify("Đã sửa đáp án và hoàn tất báo lỗi.")}catch(e){notify(e.message)}finally{busy=false;inspect.disabled=false;restore.disabled=!matched;save.disabled=selected===null;renderChoices()}};
    const edit=el("details",undefined,"report-edit report-edit-answer");edit.append(el("summary",r.status==="pending"?"Xử lý đáp án":"Sửa đáp án"));panel.append(current,inspect,el("strong","Chọn đáp án đúng (theo thứ tự học viên)"),choices,restore,reason,save,history);edit.append(panel);editActions.append(edit);
   }
   for(const [status,label] of [["resolved","Lưu và hoàn tất"],["no_issue","Không có lỗi"],["pending","Mở lại"]]){
    if(status===r.status||status==="resolved"&&r.reason==="answer"&&r.status==="pending"&&l&&reportChoices(r.question).length>=2)continue;
    const b=el("button",label,status==="resolved"?undefined:"secondary");b.onclick=async()=>{b.disabled=true;try{adminGuard();checkResult(await db.from("study_question_reports").update({status,response:response.value.trim(),handled_at:status==="pending"?null:new Date().toISOString()}).eq("id",r.id).select("id").single());await loadReports();notify("Đã cập nhật báo lỗi.")}catch(e){notify(e.message)}finally{b.disabled=false}};actions.append(b)
   }
   const save=el("button","Lưu phản hồi","secondary");save.onclick=async()=>{save.disabled=true;try{adminGuard();checkResult(await db.from("study_question_reports").update({response:(resultParts.answer?"Đáp án đã xác nhận: "+resultParts.answer+"\nLý do: "+resultParts.reason+"\n":"")+response.value.trim()}).eq("id",r.id).select("id").single());await loadReports();notify("Đã lưu phản hồi.")}catch(e){notify(e.message)}finally{save.disabled=false}};if(r.status!=="pending")actions.append(save);const reply=el("details",undefined,"report-edit report-edit-reply");reply.append(el("summary",r.status==="pending"?"Phản hồi và xử lý":"Sửa phản hồi"),response,actions);editActions.append(reply);
  }
  list.append(item);
 }
 filterReportCards();if(reportRows.length>=5000)list.append(el("p","Hiển thị tối đa 5.000 góp ý mới nhất.","muted"));
}
function bindReports(){
 $("lessonSearch").oninput=()=>{const w=wrongSession;if(w)$("lessonFrame").contentWindow.postMessage({type:"hoho-search",nonce:w.nonce,query:$("lessonSearch").value},"*")};window.addEventListener("message",e=>{if(e.source!==$("lessonFrame").contentWindow||e.data?.nonce!==wrongSession?.nonce||e.data?.type!=="hoho-search-result")return;const {count,total}=e.data;$("lessonSearchCount").textContent=$("lessonSearch").value.trim()?(total?`${count}/${total} câu`:"Bài này không hỗ trợ tìm câu"):""});$("reportSearch").oninput=filterReportCards;
 const wrap=el("div");wrap.id="reportProposalWrap";wrap.hidden=true;const label=el("label","Đáp án bạn cho là đúng");label.htmlFor="reportProposal";const select=el("select");select.id="reportProposal";wrap.append(label,select);$("reportReason").after(wrap);$("reportReason").addEventListener("change",refreshReportProposal);
 window.addEventListener("message",captureReport);
 $("reportLesson").onclick=()=>{const l=library.find(x=>x.path===openedLesson);if(l)openReport(l.id,"Lỗi chung của bài: "+l.title)};
 $("reportWrong").onclick=()=>{const r=reviewItems[reviewIndex];if(r&&!$("reportWrong").disabled&&!$("wrongNext").hidden)reportReviewQuestion(r)};
 $("reportCancel").onclick=closeReport;$("reportDialog").addEventListener("close",()=>{if(!$("reportDialog").open)reportContext=null});
 $("reportReload").onclick=()=>loadReports().catch(e=>notify(e.message));$("reportFilter").onchange=renderReports;
 $("reportForm").onsubmit=async e=>{
  e.preventDefault();const c=reportContext,b=$("reportForm").querySelector("button[type=submit]");if(!c||profile?.id!==c.userId)return;
  const reason=$("reportReason").value;if(reason==="answer"&&c.correctIndex===null){$("reportMessage").textContent="Chọn đáp án trước khi báo lỗi đáp án.";return}let detail=$("reportDetail").value.trim();if(reason==="answer"){const proposal=$("reportProposal").value;if(!proposal||!(proposal==="Không có đáp án phù hợp"||proposalChoices(c).some(x=>x.key+". "+x.text===proposal))){$("reportMessage").textContent="Vui lòng chọn đáp án khác đáp án hiện tại.";return}if(proposal==="Không có đáp án phù hợp"&&!detail){$("reportMessage").textContent="Vui lòng nhập đáp án đúng hoặc giải thích.";return}detail="Đáp án đề xuất: "+proposal+(detail?"\n"+detail:"");}if(reason==="other"&&!detail){$("reportMessage").textContent="Vui lòng mô tả lỗi.";return}
  b.disabled=true;try{checkResult(await db.from("study_question_reports").insert({user_id:c.userId,lesson_id:c.lessonId,question:c.question,reason,detail}));if(profile?.id!==c.userId)return;closeReport();notify("Đã gửi góp ý cho Admin.");if(openedLesson){$("wrongSaveStatus").textContent="Đã gửi góp ý cho Admin.";show("wrongSaveStatus",true)}else if(studentTab==="reports"||adminTab==="reports")await loadReports()}catch(e){if(reportContext===c)$("reportMessage").textContent="Chưa gửi được, vui lòng thử lại."}finally{b.disabled=false}
 };
}

function reportReviewQuestion(q){const lesson=library.find(l=>l.id===q.lesson_id);if(!lesson||(!lesson.visible&&profile?.role!=="admin"))return;openReport(lesson.id,q.question+"\n"+q.choices.map((c,i)=>String.fromCharCode(65+i)+". "+c).join("\n"),q.choices,correctedIndex(q))}
function renderSavedReview(){
 const owner=profile.id,saved=$("savedReview"),ls=library.filter(l=>l.visible||profile?.role==="admin");
 let selectedLesson=null,selectedSubject="";
 const drawSaved=()=>{
  saved.replaceChildren();const rows=Object.values(combinedStudy().bookmarks).filter(v=>v.done&&ls.some(l=>l.id===v.lesson_id));
  if(!rows.length){saved.append(el("p","Chưa lưu câu hỏi nào.","muted"));return}
  if(!selectedLesson){
   const stats=el("div",undefined,"review-saved-total");stats.append(el("b",String(rows.length)),el("small","Câu đã lưu"));saved.append(stats);
   const filter=el("select");filter.id="savedSubjectFilter";filter.append(new Option("Tất cả môn học",""));for(const subject of subjects)filter.append(new Option(subject.title,subject.id));filter.value=selectedSubject;filter.onchange=()=>{selectedSubject=filter.value;drawSaved()};const label=el("label","Môn học");label.htmlFor=filter.id;saved.append(label,filter);
   const filtered=ls.filter(l=>(!selectedSubject||l.subject_id===selectedSubject)&&rows.some(v=>v.lesson_id===l.id));if(!filtered.length)saved.append(el("p","Chưa có câu đã lưu trong mục này.","muted"));
   for(const lesson of filtered){const subject=subjects.find(s=>s.id===lesson.subject_id),row=el("div",undefined,"review-list-row"),info=el("div",undefined,"review-list-info"),count=el("p",undefined,"review-list-count saved-list-count");count.append(el("b",String(rows.filter(v=>v.lesson_id===lesson.id).length))," câu đã lưu");info.append(el("b",[subject?.title,lesson.title].filter(Boolean).join(" • ")),count);const open=el("button","Ôn ngay","review-list-action");open.onclick=()=>{selectedLesson=lesson.id;drawSaved()};row.append(info,open);saved.append(row)}return;
  }
  const back=el("button","← Danh sách bài","review-list-back");back.onclick=()=>{selectedLesson=null;drawSaved()};saved.append(back);
  const activeRows=rows.filter(v=>v.lesson_id===selectedLesson);if(!activeRows.length)saved.append(el("p","Không còn câu đã lưu trong bài này.","muted"));
  for(const v of activeRows){
   const lesson=ls.find(l=>l.id===v.lesson_id),item=el("article",undefined,"saved-card"),head=el("div",undefined,"saved-head"),actions=el("div",undefined,"saved-actions"),remove=el("button","★ Đã lưu","saved-remove"),report=el("button","⚑ Báo lỗi","saved-report");
   remove.type=report.type="button";remove.title="Bỏ lưu";remove.setAttribute("aria-label","Bỏ lưu câu hỏi");remove.onclick=()=>{try{toggleStudyBookmark(v);drawSaved()}catch{notify("Chưa bỏ lưu được câu hỏi.")}};
   report.disabled=true;report.title="Chọn đáp án trước khi báo lỗi";report.onclick=()=>{if(!report.disabled)reportReviewQuestion(v)};
   actions.append(remove,report);head.append(el("small",lesson.title),actions);item.append(head,el("strong",v.question,"saved-question"));
   const choices=el("div",undefined,"saved-choices");v.choices.forEach((c,i)=>{const btn=el("button",undefined,"saved-choice");btn.type="button";btn.append(el("span",String.fromCharCode(65+i)+".","wrong-choice-letter"),el("span",c,"wrong-choice-text"));btn.onclick=()=>{
    if(profile?.id!==owner||!canSaveStudyProgress()||!item.isConnected)return;
    void storeAnswer(owner,v.lesson_id,{question:v.question,choices:v.choices,correctIndex:v.correct_index,selectedIndex:i})
     .catch(()=>{if(profile?.id===owner)notify("Chưa lưu được kết quả. Vui lòng thử lại.")});
    choices.querySelectorAll("button").forEach((b,j)=>{b.classList.toggle("correct",j===v.correct_index);b.classList.toggle("incorrect",j===i&&i!==v.correct_index)});report.disabled=false};choices.append(btn)});item.append(choices);saved.append(item)
  }
 };drawSaved()
}
let reviewMode="wrong";function setupReviewTabs(){if($("reviewSwitch"))return;const host=$("wrongReview"),nav=el("div",undefined,"review-switch");nav.id="reviewSwitch";const a=el("button","Ôn câu sai"),b=el("button","Câu đã lưu");const saved=el("section");saved.id="savedReview";const original=el("div");original.id="wrongOriginal";while(host.firstChild)original.append(host.firstChild);host.append(nav,original,saved);nav.append(a,b);const update=()=>{original.hidden=reviewMode!=="wrong";saved.hidden=reviewMode!=="saved";a.setAttribute("aria-pressed",String(reviewMode==="wrong"));b.setAttribute("aria-pressed",String(reviewMode==="saved"));if(reviewMode==="saved")renderSavedReview()};a.onclick=()=>{
 if(reviewMode==="wrong")return;
 reviewMode="wrong";update();
 loadWrong().catch(e=>notify(e.message));
};b.onclick=()=>{
 if(!$("wrongPractice").hidden){reviewItems=[];reviewIndex=0;show("wrongPractice",false);show("wrongGroups",true);$("wrongChoices").replaceChildren()}
 reviewMode="saved";update()
};update()}
// Keep browser/Android Back in the student portal before leaving the site.
const studentRoutes=new Set(["home","study","wrong","exam","history","goals","conduct","account","reports"]);
function studentHistoryState(tab){return {...window.history.state,hohoStudentTab:tab,hohoConductView:null,hohoFeedbackFromAccount:false}}
function studentReady(){return profile?.role==="student"&&profile.active&&!profile.must_change}
function renderStudentTab(tab){
 if(!studentReady()||!studentRoutes.has(tab))return;
 if(openedLesson)clearLesson();
 if(studentTab==="wrong"&&tab!=="wrong"&&!$("wrongPractice").hidden)$("wrongExit").click();
 studentTab=tab;showLibrarySections();window.scrollTo(0,0);
 if(tab==="exam")Promise.all([loadWrong(),loadStudyCloud()]).then(examHome).catch(examHome);
 if(tab==="goals")void openGradeGoals().catch(e=>notify(e.message));
 if(tab==="conduct")void openConduct().catch(e=>notify(e.message));
 if(tab==="history")loadHistory().catch(e=>notify(e.message));
 if(tab==="wrong")Promise.all([loadWrong(),loadStudyCloud()]).then(()=>{if(activeStudyTab()==="wrong"&&reviewMode==="saved")renderSavedReview()}).catch(e=>notify(e.message));
 if(tab==="reports")loadReports().catch(e=>notify(e.message));
}
function navigateStudentTab(tab){
 if(!studentReady()||!studentRoutes.has(tab)||tab===studentTab)return;
 const current=window.history.state?.hohoStudentTab;
 if(studentTab==="account"&&tab==="reports"){
  window.history.replaceState(studentHistoryState("account"),"",location.pathname+location.search+"#tai-khoan");
  window.history.pushState({...studentHistoryState("reports"),hohoFeedbackFromAccount:true},"",location.pathname+location.search+"#gop-y");
  renderStudentTab(tab);return;
 }
 if(studentTab==="reports"&&tab==="account"&&current==="reports"&&window.history.state?.hohoFeedbackFromAccount){window.history.back();return;}
 if(tab==="home"){
  if(current&&current!=="home"){window.history.back();return}
  window.history.replaceState(studentHistoryState("home"),"");renderStudentTab("home");return;
 }
 if(studentTab==="home"){
  window.history.replaceState(studentHistoryState("home"),"");
  window.history.pushState(studentHistoryState(tab),"",location.pathname+location.search+(tab==="account"?"#tai-khoan":""));
 }else window.history.replaceState(studentHistoryState(tab),"",location.pathname+location.search+(tab==="account"?"#tai-khoan":""));
 renderStudentTab(tab);
}
window.addEventListener("popstate",event=>{
 if(!studentReady())return;
 const tab=event.state?.hohoStudentTab;
 // Android may skip an intermediate same-document history entry.
 if(studentTab==="reports"&&tab!=="account"&&tab!=="reports"){
  window.history.pushState(studentHistoryState("account"),"",location.pathname+location.search+"#tai-khoan");
  renderStudentTab("account");return;
 }
 renderStudentTab(studentRoutes.has(tab)?tab:"home");
});

const adminFocusRoutes=new Set(["study","wrong","exam","history","goals","conduct"]);
const adminPrivateRoutes=new Set(["requests","accounts","manage","reports","analytics","choose","learnerHome"]);
const adminLearnerRoutes=new Set(["learnerHome","study","wrong","exam","history","goals","conduct"]);
function adminReady(){return profile?.role==="admin"&&profile.active&&!profile.must_change}
function adminHistoryState(tab){return {...window.history.state,hohoAdminTab:tab,hohoConductView:null}}
function renderAdminTab(tab){
 if(!adminReady()||!adminFocusRoutes.has(tab)&&!adminPrivateRoutes.has(tab))return;
 if(openedLesson)clearLesson();
 if(adminTab==="wrong"&&tab!=="wrong"&&!$("wrongPractice").hidden)$("wrongExit").click();
 if(tab==="reports"&&adminTab!=="reports"){$("reportFilter").value="pending";$("reportSearch").value="";renderReports()}
 adminTab=tab;showLibrarySections();window.scrollTo(0,0);
 if(tab==="analytics")void loadAccessAnalytics();
 if(tab==="goals")void openGradeGoals().catch(e=>notify(e.message));
 if(tab==="conduct")void openConduct().catch(e=>notify(e.message));
 if(tab==="history")loadHistory().catch(e=>notify(e.message));
 if(tab==="study")loadStudyCloud().catch(()=>{});
 if(tab==="wrong")Promise.all([loadWrong(),loadStudyCloud()]).then(()=>{if(activeStudyTab()==="wrong"&&reviewMode==="saved")renderSavedReview()}).catch(e=>notify(e.message));
 if(tab==="exam")Promise.all([loadWrong(),loadStudyCloud()]).then(examHome).catch(examHome);
 if(tab==="requests")loadGoogleRequests().catch(e=>notify(e.message));
 if(tab==="accounts")loadAccounts().catch(e=>notify(e.message));
 if(tab==="reports")Promise.all([loadAccounts(),loadReports()]).then(()=>renderReports()).catch(e=>notify(e.message));
}
function navigateAdminTab(tab){
 if(!adminReady()||tab===adminTab||!adminFocusRoutes.has(tab)&&!adminPrivateRoutes.has(tab))return;
 if(tab==="choose"&&adminTab!=="choose"&&!adminFocusRoutes.has(adminTab)&&window.history.state?.hohoAdminTab===adminTab){window.history.back();return}
 if((adminTab==="choose"&&tab!=="choose")||(adminFocusRoutes.has(tab)&&!adminFocusRoutes.has(adminTab))){
  window.history.replaceState(adminHistoryState(adminTab),"");
  window.history.pushState(adminHistoryState(tab),"");
 }else window.history.replaceState(adminHistoryState(tab),"");
 renderAdminTab(tab);
}
function backAdminStudy(){
 if(adminFocusRoutes.has(window.history.state?.hohoAdminTab))window.history.back();
 else renderAdminTab(adminLearnerRoutes.has(adminTab)?"learnerHome":"requests");
}
window.addEventListener("popstate",event=>{
 if(!adminReady())return;
 const tab=event.state?.hohoAdminTab;
 renderAdminTab(adminFocusRoutes.has(tab)||adminPrivateRoutes.has(tab)?tab:"choose");
});

function showLibrarySections(){setupReviewTabs();
 // Keep the learner-mode study tab label consistent for Admin and students.
 for(const selector of ['#studentNav [data-student-tab="study"]','#adminNav [data-admin-tab="study"]']){
  const button=$(selector);if(button){const textNode=Array.from(button.childNodes).find(n=>n.nodeType===Node.TEXT_NODE);if(textNode)textNode.nodeValue=" Bài học";else button.append(document.createTextNode(" Bài học"));}
 }
 if(!$("examPanel")){const p=el("div");p.id="examPanel";p.hidden=true;$("history").after(p)}
 const ready=!!profile?.active&&!profile.must_change&&!openedLesson;
 const isAdmin=ready&&profile.role==="admin";
 const isStudent=ready&&profile.role==="student";
 const adminLearner=isAdmin&&adminLearnerRoutes.has(adminTab);
 const adminChoosing=isAdmin&&adminTab==="choose";
 const adminManaging=isAdmin&&!adminLearner&&!adminChoosing;
 if($("adminModeChooser"))show("adminModeChooser",adminChoosing);
 if($("adminModeSwitch"))show("adminModeSwitch",isAdmin&&!adminChoosing&&!adminFocusRoutes.has(adminTab));
 show("examPanel",ready&&activeStudyTab()==="exam");if((!ready||activeStudyTab()!=="exam")&&examState)stopExam();show("studentNav",isStudent||adminLearner);show("reportsView",ready&&(isAdmin?adminTab==="reports":studentTab==="reports"));$("reportsHeading").textContent=isAdmin?"Báo lỗi câu hỏi":"Góp ý của tôi";show("wrongReview",ready&&activeStudyTab()==="wrong");if(ready&&activeStudyTab()==="wrong"&&reviewMode==="saved")renderSavedReview();if(isStudent||adminLearner)$("studentGreeting").textContent="Xin chào, "+profile.full_name;
 show("account",!!profile?.active&&!openedLesson&&(profile.must_change||(profile.role==="admin"?adminChoosing:studentTab==="account"||studentTab==="reports")));
 if($("accountFeedback"))show("accountFeedback",isStudent&&(studentTab==="account"||studentTab==="reports"));if((isStudent&&studentTab!=="account")||(isAdmin&&!adminChoosing))show("change",false);
 document.querySelectorAll("#studentNav [data-student-tab]").forEach(b=>{b.hidden=adminLearner&&!adminLearnerRoutes.has(b.dataset.studentTab);b.setAttribute("aria-pressed",String(b.dataset.studentTab===activeStudyTab()||(b.dataset.studentTab==="account"&&studentTab==="reports")))});
 show("adminNav",adminManaging);
 show("accessAnalytics",isAdmin&&adminTab==="analytics");
 if(isStudent)void recordStudent();
 const studentHome=isStudent&&studentTab==="home";
 const studentFocus=isStudent&&["study","wrong","exam","history","goals","conduct","reports"].includes(studentTab);
 const adminFocus=isAdmin&&adminFocusRoutes.has(adminTab);
 show("lessons",ready&&(isAdmin?adminTab==="study"||adminTab==="learnerHome":studentTab==="study"||studentHome));
 $("lessons").classList.toggle("admin-learner-home",adminLearner&&adminTab==="learnerHome");
 $("lessons").classList.toggle("admin-learner-study",adminLearner&&adminTab==="study");
 $("lessons").classList.toggle("student-home",studentHome);
 $("lessons").classList.toggle("student-study",isStudent&&studentTab==="study");
 show("history",ready&&(isAdmin?adminTab==="history":studentTab==="history"));
 const goalsVisible=ready&&(isAdmin||isStudent)&&activeStudyTab()==="goals";
 if(!goalsVisible&&!$("gradePanel").hidden)void flushStudySync();
 show("gradePanel",goalsVisible);
 show("conductPanel",ready&&(isAdmin||isStudent)&&activeStudyTab()==="conduct");
 // Focus mode: temporarily replace the menu with one back action.
 let goalBack=$("goalBack");
 if(!goalBack){
  goalBack=el("button","← Quay lại");goalBack.id="goalBack";goalBack.type="button";goalBack.hidden=true;
  goalBack.onclick=()=>{
   if(activeStudyTab()==="conduct"&&conductView?.back())return;
   if(profile?.role==="admin")backAdminStudy();
   else if(profile?.role==="student")navigateStudentTab(studentTab==="reports"?"account":"home");
   window.scrollTo(0,0);
  };
  $("studentNav").before(goalBack);
 }
 show("goalBack",goalsVisible||studentFocus||adminFocus);
 if(goalsVisible||studentFocus||adminFocus){show("studentNav",false);show("adminNav",false);show("account",false);}

 show("admin",isAdmin&&["requests","accounts"].includes(adminTab));
 show("requestPanel",adminTab==="requests");show("studentPanel",adminTab==="accounts");
 show("libraryAdmin",isAdmin&&adminTab==="manage");
 document.querySelectorAll("[data-admin-tab]").forEach(b=>{b.hidden=adminManaging&&adminLearnerRoutes.has(b.dataset.adminTab);b.setAttribute("aria-pressed",String(b.dataset.adminTab===adminTab))});
}

let examState=null,examTimer=null;
function examData(){try{return JSON.parse(localStorage.getItem("hoho-exam:"+profile.id))||{bank:{},stats:{},results:[]}}catch{return {bank:{},stats:{},results:[]}}}
let cloudQueue=Promise.resolve(),cloudReady=new Set(),cloudTimer=null;
const pendingStudy=new Map();
function deviceStudyId(){let id=localStorage.getItem("hoho-study-device");if(!id){id=crypto.randomUUID();localStorage.setItem("hoho-study-device",id)}return id}
function saveExamData(a){const id=profile.id;localStorage.setItem("hoho-exam:"+id,JSON.stringify(a));queueStudySync(id,a)}
function queueStudySync(id,a){
 pendingStudy.set(id,JSON.parse(JSON.stringify(a)));
 if(!cloudTimer)cloudTimer=setTimeout(()=>{cloudTimer=null;void flushStudySync()},4000);
}
function flushStudySync(){
 clearTimeout(cloudTimer);cloudTimer=null;
 const id=profile?.id;
 if(!canSaveStudyProgress()||!db||!pendingStudy.has(id))return cloudQueue;
 const device=deviceStudyId();const snapshot=pendingStudy.get(id);pendingStudy.delete(id);
 cloudQueue=cloudQueue.catch(()=>{}).then(async()=>{
  if(profile?.id!==id||!canSaveStudyProgress()){if(!pendingStudy.has(id))pendingStudy.set(id,snapshot);return}
  try{
   const result=await db.from("study_student_progress").upsert({user_id:id,device_id:device,data:snapshot,updated_at:new Date().toISOString()},{onConflict:"user_id,device_id"});
   if(result.error)throw result.error;cloudReady.add(id);
  }catch{cloudReady.delete(id);if(!pendingStudy.has(id))pendingStudy.set(id,snapshot)}
 });
 return cloudQueue;
}
let remoteStudy={};
let cloudLoad=null,cloudFresh=null;
const READ_FRESH_MS=30000;
async function loadStudyCloud(){
 const id=profile?.id;if(!canSaveStudyProgress())return;
 if(cloudLoad?.id===id)return cloudLoad.task;
 if(cloudFresh?.id===id&&cloudFresh.device===deviceStudyId()&&Date.now()-cloudFresh.at<READ_FRESH_MS){void flushStudySync();return;}
 const task=(async()=>{
  await flushStudySync();if(profile?.id!==id||!canSaveStudyProgress())return;
  const device=deviceStudyId();const result=await db.from("study_student_progress").select("device_id,data").eq("user_id",id);
  if(profile?.id!==id||!canSaveStudyProgress())return;
  if(result.error){cloudReady.delete(id);return}
  cloudReady.add(id);
  const own=result.data.find(x=>x.device_id===device);let local=examData();
  if(!localStorage.getItem("hoho-exam:"+id)&&own){local=own.data;localStorage.setItem("hoho-exam:"+id,JSON.stringify(local))}
  else if(own?.data?.attempts||own?.data?.gradePlans){
   local={...local,...(own.data.attempts?{attempts:mergeAttempts(own.data.attempts,local.attempts)}:{}),...(own.data.gradePlans?{gradePlans:mergeGradePlans(own.data.gradePlans,local.gradePlans)}:{})};
   localStorage.setItem("hoho-exam:"+id,JSON.stringify(local));
  }
  remoteStudy[id]=result.data.filter(x=>x.device_id!==device).map(x=>x.data);
  cloudFresh={id,device,at:Date.now()};
  // Recover locally saved changes after a tab was closed or the network failed.
  if(localStorage.getItem("hoho-exam:"+id)&&JSON.stringify(local)!==JSON.stringify(own?.data))queueStudySync(id,local);
 })();
 cloudLoad={id,task};try{await task}finally{if(cloudLoad?.task===task)cloudLoad=null}
}

let conductView=null,conductOwner=null;
function resetConduct(){conductView?.clear();conductView=null;conductOwner=null;if($("conductPanel"))show("conductPanel",false)}
async function openConduct(){if(!canSaveStudyProgress()||activeStudyTab()!=="conduct")return;const id=profile.id;if(!conductView||conductOwner!==id){resetConduct();show("conductPanel",true);conductView=createConduct({host:$("conductPanel"),db,userId:id,isCurrent:()=>canSaveStudyProgress()&&profile.id===id});conductOwner=id}await conductView.open()}
let gradeView=null,gradeOwner=null,goalsRequest=0,gradeCatalog=null;
function readGradePlans(){
 if(!canSaveStudyProgress())return {};
 return mergeGradePlans(...(remoteStudy[profile.id]||[]).map(d=>d.gradePlans),examData().gradePlans);
}
function persistGradePlan(id,plan){
 if(!canSaveStudyProgress()||profile.id!==id)return false;
 try{const d=examData(),previous=readGradePlans()[plan.id];d.gradePlans=mergeGradePlans(d.gradePlans,{[plan.id]:retainPrivateSubjects(plan,previous)});saveExamData(d);return true}catch{return false}
}
function resetGoals(){
 goalsRequest++;gradeView?.clear();gradeView=null;gradeOwner=null;gradeCatalog=null;
 $("gradePanel")?.replaceChildren();if($("gradePanel"))show("gradePanel",false);if($("goalBack"))show("goalBack",false);
}
async function loadGradeCatalog(id){
 if(!canSaveStudyProgress()||profile.id!==id)return;
 const result=await db.from("study_grade_semesters").select("id,title,position,study_grade_subjects(id,semester_id,name,credits,exam_mode,position,archived,deleted)").order("position");
 if(profile?.id!==id||!canSaveStudyProgress())return;
 if(result.error)throw Error("Không tải được danh sách môn chung.");
 gradeCatalog=result.data||[];
}
async function writeGradeCatalog(id,kind,action,row){
 if(!canSaveStudyProgress()||profile.id!==id||profile.role!=="admin"||!gradeCatalog)throw Error("Chỉ Admin được quản lý danh sách môn.");
 if(!["semester","subject"].includes(kind)||!["insert","update"].includes(action))throw Error("Thao tác không hợp lệ.");
 const table=kind==="semester"?"study_grade_semesters":"study_grade_subjects",{id:rowId,...changes}=row;
 const query=action==="insert"?db.from(table).insert(row):db.from(table).update(changes).eq("id",rowId);
 const result=await query.select("*").single();
 if(result.error||!result.data)throw Error("Máy chủ chưa lưu thay đổi. Vui lòng thử lại.");
 if(profile?.id!==id||!canSaveStudyProgress()||profile.role!=="admin"||!gradeCatalog)return;
 const data=result.data;
 if(kind==="semester"){
  const old=gradeCatalog.find(s=>s.id===data.id);
  if(old)Object.assign(old,data);else gradeCatalog.push({...data,study_grade_subjects:[]});
 }else{
  const semester=gradeCatalog.find(s=>s.id===data.semester_id);
  if(!semester){await loadGradeCatalog(id);return}
  const subjects=semester.study_grade_subjects||(semester.study_grade_subjects=[]),old=subjects.find(s=>s.id===data.id);
  if(old)Object.assign(old,data);else subjects.push(data);
 }
}
async function openGradeGoals(){
 if(!canSaveStudyProgress()||activeStudyTab()!=="goals")return;
 const id=profile.id,request=++goalsRequest,host=$("gradePanel");
 if(!gradeView||gradeOwner!==id){
  host.textContent="Đang tải kế hoạch…";gradeCatalog=null;
  gradeView=createSemesterGoals({host,readPlans:()=>profile?.id===id?readGradePlans():{},savePlan:p=>persistGradePlan(id,p),
   readCatalog:()=>profile?.id===id?gradeCatalog:null,writeCatalog:(kind,action,row)=>writeGradeCatalog(id,kind,action,row),canManageCatalog:profile.role==="admin"});
  gradeOwner=id;
 }
 const [,catalog]=await Promise.allSettled([loadStudyCloud(),loadGradeCatalog(id)]);
 if(profile?.id!==id||!canSaveStudyProgress()||activeStudyTab()!=="goals"||request!==goalsRequest)return;
 gradeView.refresh();
 if(catalog.status==="rejected"&&gradeCatalog)notify("Chưa cập nhật được danh sách môn mới nhất. Đang dùng danh sách đã tải.");
}

// Bookmarks share one identity across lesson and wrong-answer review, independent of answer order or corrections.
function bookmarkKey(q){return JSON.stringify([q.lesson_id,q.question,q.choices.slice().sort()])}
function toggleStudyBookmark(q){if(!canSaveStudyProgress())return false;const key=bookmarkKey(q),current=combinedStudy().bookmarks[key],a=examData();a.bookmarks=a.bookmarks||{};const done=!current?.done;for(const [k,v] of Object.entries(a.bookmarks)){if(Array.isArray(v.choices)&&bookmarkKey(v)===key)delete a.bookmarks[k]}a.bookmarks[key]={done,at:Math.max(Date.now(),(current?.at||0)+1),lesson_id:q.lesson_id,question:q.question,choices:q.choices,correct_index:q.correct_index};saveExamData(a);return done}
function bindWrongBookmark(q){const b=$("saveWrong");if(!b)return;b.disabled=!canSaveStudyProgress();const draw=done=>{b.textContent=done?"★ Đã lưu":"☆ Lưu câu";b.setAttribute("aria-pressed",String(done))};draw(!!combinedStudy().bookmarks[bookmarkKey(q)]?.done);b.onclick=()=>{if(!canSaveStudyProgress()||reviewItems[reviewIndex]!==q)return;try{draw(toggleStudyBookmark(q))}catch(e){notify("Chưa lưu được câu hỏi. Vui lòng thử lại.")}}}
async function captureBookmark(event){const d=event.data,w=wrongSession;if(!w||event.source!==$("lessonFrame").contentWindow||!d||!["hoho-bookmark-v1","hoho-bookmark-query"].includes(d.type)||d.nonce!==w.nonce||profile?.id!==w.userId||!canSaveStudyProgress()||!validAnswer({...d,selectedIndex:d.correctIndex}))return;const q={lesson_id:w.lessonId,question:d.question,choices:d.choices,correct_index:d.correctIndex};let saved=!!combinedStudy().bookmarks[bookmarkKey(q)]?.done;if(d.type==="hoho-bookmark-v1")saved=toggleStudyBookmark(q);event.source.postMessage({type:"hoho-bookmark-state",nonce:w.nonce,question:d.question,saved},"*")}
function combinedStudy(){const a=examData();const out={bank:{...a.bank},stats:{},results:[],completed:{},bookmarks:{}};for(const d of [a,...(remoteStudy[profile.id]||[])]){Object.assign(out.bank,d.bank||{});for(const v of Object.values(d.bookmarks||{})){if(!v||!Array.isArray(v.choices))continue;const k=bookmarkKey(v);if(!out.bookmarks[k]||v.at>out.bookmarks[k].at)out.bookmarks[k]=v}for(const [k,v] of Object.entries(d.completed||{})){if(!out.completed[k]||v.at>out.completed[k].at)out.completed[k]=v}for(const [k,v] of Object.entries(d.stats||{})){const t=out.stats[k]||{n:0,c:0};t.n+=v.n;t.c+=v.c;out.stats[k]=t}out.results.push(...(d.results||[]))}for(const type of ["bank","bookmarks"])for(const [k,q] of Object.entries(out[type]))out[type][k]={...q,correct_index:correctedIndex(q)};return out}

function recordStudy(id,answers,keys){
 if(profile?.id!==id||!canSaveStudyProgress())return;
 try{
  const a=examData();
  answers.forEach((d,i)=>{
   const lesson_id=d.lesson_id;
   a.bank[lesson_id+":"+keys[i]]={lesson_id,question:d.question,choices:d.choices,correct_index:d.correctIndex};
   const t=a.stats[lesson_id]||{n:0,c:0};
   t.n++;t.c+=Number(d.correctIndex===d.selectedIndex);a.stats[lesson_id]=t;
  });
  saveExamData(a);
 }catch{notify("Không lưu được thống kê trên thiết bị.")}
}
function mix(a){a=a.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function stopExam(){clearInterval(examTimer);examState=null;$("examPanel")?.replaceChildren()}
// Reuse the same per-lesson bookmark identity and cloud queue as lesson practice.
function examResultActions(bookmarks){
 const owner=profile.id,buttons=new Map();
 function draw(key,saved){
  for(const b of buttons.get(key)){
   b.textContent=saved?"★ Đã lưu":"☆ Lưu câu";
   b.setAttribute("aria-pressed",String(saved));
   b.title=saved?"Bỏ lưu câu hỏi":"Lưu vào Câu đã lưu";
  }
 }
 return q=>{
  const key=bookmarkKey(q),row=el("div",undefined,"exam-actions");
  const save=el("button"),report=el("button","⚑ Báo lỗi");
  save.type=report.type="button";
  if(!buttons.has(key))buttons.set(key,[]);
  buttons.get(key).push(save);
  draw(key,!!bookmarks[key]?.done);
  const current=()=>row.isConnected&&profile?.id===owner&&canSaveStudyProgress()&&activeStudyTab()==="exam";
  save.onclick=()=>{
   if(!current())return;
   try{draw(key,toggleStudyBookmark(q))}
   catch{notify("Chưa lưu được câu hỏi. Vui lòng thử lại.")}
  };
  report.onclick=()=>{
   if(!current())return;
   reportReviewQuestion(q);
  };
  row.append(save,report);
  return row;
 };
}
function examHome(){if(!canSaveStudyProgress()||activeStudyTab()!=="exam")return;const p=$("examPanel"),a=combinedStudy();p.replaceChildren();const ls=library.filter(l=>l.visible||profile?.role==="admin");const unique=new Map();
for(const q of [...Object.values(a.bank),...wrongRows]){
 if(ls.some(l=>l.id===q.lesson_id))unique.set(bookmarkKey(q),q);
}
const bank=[...unique.values()];
const stats=el("section");stats.append(el("h2","Thống kê cá nhân"));let n=0,c=0;const breakdown=el("div",undefined,"exam-breakdown");for(const sub of subjects){let sn=0,sc=0;for(const l of ls.filter(l=>l.subject_id===sub.id)){const t=a.stats[l.id];if(t){sn+=t.n;sc+=t.c}}n+=sn;c+=sc;if(sn){const row=el("div",undefined,"exam-subject");const head=el("div",undefined,"exam-subject-head");head.append(el("b",sub.title),el("span",sc+"/"+sn+" đúng"));const bar=el("progress");bar.max=sn;bar.value=sc;row.append(head,bar);breakdown.append(row)}}const metrics=el("div",undefined,"exam-metrics");for(const [value,label] of [[n,"Lượt trả lời"],[c,"Câu đúng"],[n?Math.round(c/n*100)+"%":"—","Tỷ lệ đúng"]]){const tile=el("div");tile.append(el("strong",String(value)),el("small",label));metrics.append(tile)}stats.append(metrics);if(n)stats.append(breakdown);else stats.append(el("p","Hãy ôn tập để xem tiến độ.","muted"));if(a.results.length){stats.append(el("h3","Thi thử gần đây"));for(const r of a.results.slice(-5).reverse()){const row=el("div",undefined,"exam-result");row.append(el("span",r.date),el("b",r.score+"/"+r.total+" câu"));stats.append(row)}}stats.append(el("small",cloudReady.has(profile.id)?"Đồng bộ tài khoản":"Đang lưu trên thiết bị; chưa đồng bộ online.","muted"));
const sec=el("section");sec.append(el("h2","Thi thử"),el("p","Ngân hàng gồm các câu đã gặp và câu sai đã lưu. Có "+bank.length+" câu.","muted"));const sub=el("select");sub.append(new Option("Tất cả môn",""));for(const x of subjects)sub.append(new Option(x.title,x.id));const count={value:60},time={value:60};const b=el("button","Bắt đầu");const info=el("p");const refreshCount=()=>{const available=bank.filter(q=>!sub.value||ls.find(l=>l.id===q.lesson_id)?.subject_id===sub.value).length;info.textContent=Math.min(60,available)+" câu • 60 phút"+(available<60?" (chưa đủ 60 câu)":"");b.disabled=!available};sub.onchange=refreshCount;refreshCount();sec.append(sub,info,b);p.append(sec,stats);b.onclick=()=>{const pool=bank.filter(q=>!sub.value||ls.find(l=>l.id===q.lesson_id)?.subject_id===sub.value);if(!pool.length){notify("Môn này chưa có câu hỏi. Hãy ôn bài trước.");return}const qs=mix(pool).slice(0,Number(count.value));examState={id:profile.id,qs,answers:{},end:Date.now()+Number(time.value)*60000};p.replaceChildren();const clock=el("h2","Đang thi");p.append(clock);qs.forEach((q,i)=>{const box=el("section");box.append(el("b",(i+1)+". "+q.question));const order=mix(q.choices.map((_,k)=>k));for(const j of order){const label=el("label"),input=el("input");input.type="radio";input.name="exam-"+i;input.style.width="auto";input.onchange=()=>{if(examState)examState.answers[i]=j};label.append(input,document.createTextNode(" "+q.choices[j]));box.append(label)}p.append(box)});const submit=el("button","Nộp bài");submit.onclick=()=>{if(confirm("Nộp bài?"))finishExam()};p.append(submit);const tick=()=>{if(!examState)return;const t=Math.ceil((examState.end-Date.now())/1000);clock.textContent=String(Math.floor(Math.max(0,t)/60)).padStart(2,"0")+":"+String(Math.max(0,t)%60).padStart(2,"0");if(t<=0)finishExam()};examTimer=setInterval(tick,500);tick()}}
async function finishExam(){const e=examState;if(!e||profile?.id!==e.id)return;stopExam();const p=$("examPanel"),a=examData(),actions=examResultActions(combinedStudy().bookmarks);let score=0;e.qs.forEach((q,i)=>{if(e.answers[i]===q.correct_index)score++;const selected=e.answers[i],ok=selected===q.correct_index,empty=selected===undefined;const box=el("section",undefined,"exam-review "+(ok?"is-correct":empty?"is-empty":"is-wrong"));box.append(el("b",(i+1)+". "+q.question));if(!ok&&!empty)box.append(el("p","✕ "+q.choices[selected],"exam-answer-wrong"));box.append(el("p","✓ "+q.choices[q.correct_index],"exam-answer-correct"));box.prepend(actions(q));p.append(box)});const summary=el("section");summary.append(el("h2","Kết quả: "+score+"/"+e.qs.length));const metrics=el("div",undefined,"exam-metrics");const answered=Object.keys(e.answers).length;const filterBar=el("div",undefined,"exam-filter-bar");const all=el("button","Tất cả "+e.qs.length+" câu");all.type="button";filterBar.append(all);const hint=el("small","Chạm vào từng ô để lọc câu hỏi.","muted");const controls=[];function filterResults(kind){for(const card of p.querySelectorAll(".exam-review"))card.hidden=kind!=="all"&&!card.classList.contains(kind);for(const [button,k] of controls)button.setAttribute("aria-pressed",String(k===kind));hint.textContent=kind==="all"?"Đang xem tất cả câu hỏi.":kind==="is-wrong"?"Đang xem câu sai.":kind==="is-correct"?"Đang xem câu đúng.":"Đang xem câu chưa trả lời."}controls.push([all,"all"]);all.onclick=()=>filterResults("all");for(const [v,l,k] of [[score,"Đúng","is-correct"],[answered-score,"Sai","is-wrong"],[e.qs.length-answered,"Bỏ qua","is-empty"]]){const tile=el("button",undefined,"exam-filter "+k);tile.type="button";tile.append(el("strong",String(v)),el("small",l));tile.onclick=()=>filterResults(k);controls.push([tile,k]);metrics.append(tile)}summary.append(metrics,filterBar,hint);filterResults("is-wrong");p.prepend(summary);window.scrollTo({top:0,behavior:"smooth"});a.results.push({date:new Date().toLocaleDateString("vi-VN"),score,total:e.qs.length});a.results=a.results.slice(-50);try{saveExamData(a)}catch{notify("Chưa lưu được điểm.")}const b=el("button","← Quay lại","study-back");b.onclick=examHome;p.append(b);
 const answers=[];
 e.qs.forEach((q,i)=>{
  if(e.answers[i]!==undefined)answers.push({lesson_id:q.lesson_id,question:q.question,choices:q.choices,correctIndex:q.correct_index,selectedIndex:e.answers[i]});
 });
 try{await queueAnswers(e.id,answers)}
 catch{if(profile?.id===e.id)notify("Chưa đồng bộ được câu trả lời thi thử. Kiểm tra kết nối.")}
}

function vnDay(){return new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Ho_Chi_Minh"}).format(new Date())}
function dayAdd(d,n){const x=new Date(d+"T00:00:00Z");x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)}
function dayDiff(a,b){return Math.round((Date.parse(b)-Date.parse(a))/86400000)}
function revisionPlan(lessons,days){const plan=Array.from({length:days},()=>[]),last=days-1,review=lessons.filter(l=>/ôn tổng hợp|thi thử|ôn tập tổng hợp/i.test(l.title)),core=lessons.filter(l=>!review.includes(l)),learningDays=Math.max(1,Math.min(core.length,Math.max(1,last-1)));core.forEach((l,j)=>{const first=Math.floor(j*learningDays/core.length);plan[first].push({...l,round:0});[3,5,7,14].forEach((offset,k)=>{if(first+offset<last)plan[first+offset].push({...l,round:k+1,offset})})});review.forEach(l=>plan[Math.max(0,last-1)].push({...l,round:0,summary:true}));return plan}
async function fetchSchedules(){const [rows,settings]=await Promise.all([fetchScheduleRows(db),db.from("study_schedule_settings").select("visible").eq("id",true).single()]);return {...rows,settings}}
const scheduleKey=(r,l)=>(r.kind==="test"?"test:":"")+r.subject_id+":"+r.exam_date+(r.format&&r.format!=="unspecified"?":"+r.format:"")+":"+l.id+(l.round?":review:"+l.round:"");
// Both portals read the same public snapshot and share a five-minute cache.
let timetableCountdownTimer=null;
async function loadTimetableExams(){const state=await loadSchoolSnapshot();return {exams:state.data?extractTimetableExams(state.data,subjects):[],stale:state.stale}}
async function renderExamSchedule(prefetched){const id=profile?.id;if(!id)return;const admin=profile.role==="admin",host=$(admin?"libraryAdmin":"lessons");if(!host)return;let panel=$("examSchedule");if(panel)panel.remove();panel=el("section",undefined,"schedule-panel");panel.id="examSchedule";host.prepend(panel);if($("lessonNotices"))host.prepend($("lessonNotices"));const scheduleTitle=el("h2","Lịch ôn thi & kiểm tra");panel.append(scheduleTitle);const result=await (prefetched||fetchSchedules());if(profile?.id!==id||!panel.isConnected)return;if(admin&&result.exam.error&&result.test.error){panel.append(el("p","Lịch ôn tập chưa được kích hoạt.","muted"));}if(admin&&result.test.error)panel.append(el("p","Lịch ôn kiểm tra chưa được kích hoạt. Chạy test-schedule.sql trong Supabase.","muted"));const scheduleVisible=result.settings?.data?.visible===true;if(!admin)scheduleTitle.hidden=!scheduleVisible;const rows=["exam","test"].flatMap(kind=>(result[kind].data||[]).map(r=>({...r,kind}))).sort((a,b)=>a.exam_date.localeCompare(b.exam_date)),today=vnDay();const dashboard=el("div",undefined,"today-dashboard");let upcoming=[],timetableStatus=null,manualStatus=(result.exam.error||result.test.error)?"error":"ready";const card=el("div",undefined,"today-card");
const heading=el("div",undefined,"today-heading");
heading.append(el("h2","Thi & kiểm tra sắp tới"),el("span","…","reminder-count"));
dashboard.append(heading,card);
function drawToday(){
 card.replaceChildren();
 const count=dashboard.querySelector(".reminder-count");
 if(count){
 count.textContent=timetableStatus||upcoming.length?String(upcoming.length):"…";
 count.setAttribute("aria-label",count.textContent+" lịch sắp tới");
 count.classList.toggle("urgent",upcoming.some(x=>x.days<=3));
 }
 if(!upcoming.length){card.append(el("p",!timetableStatus?"Đang tải lịch thi từ thời khóa biểu…":manualStatus==="error"?"Chưa xác minh được lịch do lớp bổ sung mới nhất.":"Chưa có lịch thi hoặc kiểm tra sắp tới.","muted"));return}appendUpcoming(card,upcoming,{subjects,stale:timetableStatus?.stale});if(manualStatus==="error")card.append(el("small","Chưa xác minh được lịch do lớp bổ sung mới nhất.","muted"));}if(admin){$("adminStudentSchedule")?.replaceChildren(dashboard)}else panel.prepend(dashboard);if(admin&&!(result.exam.error&&result.test.error)){const visibility=el("button",undefined,"schedule-visibility-toggle");visibility.type="button";visibility.disabled=!!result.settings?.error;visibility.setAttribute("aria-label",scheduleVisible?"Lịch ôn đang hiện với học viên; bấm để ẩn":"Lịch ôn đang ẩn với học viên; bấm để hiện");visibility.setAttribute("aria-pressed",String(scheduleVisible));visibility.style.cssText="display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;min-width:44px;padding:0;margin:0;border:0;border-radius:10px;box-shadow:none;background:"+(scheduleVisible?"#d9f0e3;color:#11613f":"#fff0d9;color:#924b10");const eye=document.createElementNS("http://www.w3.org/2000/svg","svg");eye.setAttribute("viewBox","0 0 24 24");eye.setAttribute("width","24");eye.setAttribute("height","24");eye.setAttribute("fill","none");eye.setAttribute("stroke","currentColor");eye.setAttribute("stroke-width","1.8");eye.setAttribute("stroke-linecap","round");eye.setAttribute("stroke-linejoin","round");eye.setAttribute("aria-hidden","true");const path=document.createElementNS(eye.namespaceURI,"path");path.setAttribute("d",scheduleVisible?"M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6":"M3 3l18 18M10.6 10.7a2 2 0 0 0 2.7 2.7M9 5.4A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3 3.5M6 6.5C3 8.5 2 12 2 12s4 7 10 7a9 9 0 0 0 4-.9");eye.append(path);visibility.append(eye);const titleRow=el("div");titleRow.style.cssText="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px";scheduleTitle.style.margin="0";scheduleTitle.replaceWith(titleRow);titleRow.append(scheduleTitle,visibility);visibility.onclick=async()=>{visibility.disabled=true;try{adminGuard();const updated=await db.from("study_schedule_settings").update({visible:!scheduleVisible}).eq("id",true).select("visible").single();checkResult(updated);await renderExamSchedule()}catch(e){notify(e.message);visibility.disabled=false}};const kind=el("select"),sub=el("select"),date=el("input"),session=el("select"),format=el("select");format.setAttribute("aria-label","Hình thức thi hoặc kiểm tra");format.append(new Option("Lý thuyết","theory"),new Option("Thực hành","practice"),new Option("Chưa phân loại (lịch cũ)","unspecified"));session.setAttribute("aria-label","Buổi thi hoặc kiểm tra");session.append(new Option("Chọn buổi",""),new Option("Sáng","Sáng"),new Option("Chiều","Chiều"),new Option("Tối","Tối"));kind.setAttribute("aria-label","Loại lịch ôn");kind.append(new Option("Ôn thi","exam"),new Option("Ôn kiểm tra","test"));kind.options[0].disabled=!!result.exam.error;kind.options[1].disabled=!!result.test.error;if(result.exam.error)kind.value="test";sub.setAttribute("aria-label","Môn học");date.setAttribute("aria-label","Ngày thi hoặc kiểm tra");date.type="date";date.min=dayAdd(today,1);for(const x of subjects)sub.append(new Option(x.title,x.id));const save=el("button","Lưu lịch ôn");const sync=()=>{const legacy=rows.some(x=>x.subject_id===sub.value&&x.kind===kind.value&&x.format==="unspecified");format.options[2].hidden=!legacy;if(!legacy&&format.value==="unspecified")format.value="theory";const existing=rows.find(x=>x.subject_id===sub.value&&x.kind===kind.value&&x.format===format.value);date.value=existing?.exam_date||"";session.value=existing?.session||"";save.textContent=kind.value==="test"?"Lưu lịch ôn kiểm tra":"Lưu lịch ôn thi"};kind.onchange=sub.onchange=format.onchange=sync;sync();panel.append(kind,sub,format,date,session,save);save.onclick=async()=>{try{adminGuard();if(!sub.value||!date.value||date.value<=today)throw Error("Chọn ngày thi hoặc kiểm tra sau hôm nay.");if(!session.value)throw Error("Chọn buổi thi hoặc kiểm tra.");if(!format.value)throw Error("Chọn hình thức lý thuyết hoặc thực hành.");checkResult(await db.from(scheduleTable(kind.value)).upsert({subject_id:sub.value,exam_date:date.value,start_date:today,session:session.value,format:format.value},{onConflict:"subject_id,format"}));await renderExamSchedule()}catch(e){notify(e.message)}}}
for(const r of (admin||scheduleVisible?rows:[])){const sub=subjects.find(x=>x.id===r.subject_id);if(!sub||r.exam_date<today&&!admin)continue;const lessons=library.filter(l=>l.subject_id===sub.id&&l.visible);const days=Math.max(1,dayDiff(r.start_date,r.exam_date)+1);const box=el("details");box.open=false;const test=r.kind==="test",eventLabel=test?"kiểm tra":"thi";const head=el("summary",undefined,"schedule-heading");head.append(el("strong",sub.title+" · "+(test?"Ôn kiểm tra":"Ôn thi")+(r.format==="theory"?" lý thuyết":r.format==="practice"?" thực hành":"")),el("span","Còn "+Math.max(0,dayDiff(today,r.exam_date))+" ngày"));box.append(head,el("p","Ngày "+eventLabel+" "+r.exam_date.split("-").reverse().join("/")+(r.session?" · "+r.session:"")+" · "+lessons.length+" tài liệu","muted schedule-meta"));if(admin){const del=el("button","Hủy lịch");del.onclick=async()=>{if(!confirm("Hủy lịch ôn "+eventLabel+" môn "+sub.title+"?"))return;try{adminGuard();checkResult(await db.from(scheduleTable(r.kind)).delete().eq("subject_id",sub.id).eq("format",r.format));await renderExamSchedule()}catch(e){notify(e.message)}};box.append(del)}const progress=el("progress"),progressText=el("small");function refreshProgress(){if(admin)return;const a=combinedStudy();const tasks=revisionPlan(lessons,days).flat();const done=tasks.filter(l=>a.completed?.[scheduleKey(r,l)]?.done).length;progress.max=Math.max(1,tasks.length);progress.value=done;progressText.textContent="Tiến độ ôn tập · "+done+"/"+tasks.length+" · "+(tasks.length?Math.round(done/tasks.length*100):0)+"%"}if(!admin){box.append(progressText,progress);refreshProgress()}const slots=days,plan=revisionPlan(lessons,days);for(let i=0;i<slots;i++){const d=dayAdd(r.start_date,i);const group=el("div",undefined,"schedule-day");group.append(el("strong",d.split("-").reverse().slice(0,2).join("/")+(d===today?" · Hôm nay":"")+(d===r.exam_date?" · Ngày "+eventLabel:"")));if(i===slots-1)group.append(el("small","Xem nhanh kiến thức trọng tâm và câu sai trước khi "+eventLabel,"muted"));else if(!plan[i].length)group.append(el("small",i===slots-2?"Ôn tổng hợp và thi thử":"Nghỉ hoặc hoàn thành bài còn thiếu","muted"));for(const l of plan[i].slice().sort((a,b)=>Number(!!a.round)-Number(!!b.round))){const b=el("button",l.title);b.classList.add(l.round?"schedule-review-task":"schedule-new-task");b.append(el("small",l.round?"Ôn lại":l.summary?"Ôn tổng hợp":"Bài mới","schedule-task-label"));b.onclick=()=>openLesson(l);if(admin){group.append(b)}else{const key=scheduleKey(r,l);const row=el("div",undefined,"schedule-check-row");const check=el("input");check.type="checkbox";check.setAttribute("aria-label","Đã ôn "+l.title);const update=()=>{const a=combinedStudy();check.checked=!!a.completed?.[key]?.done;row.classList.toggle("completed",check.checked)};update();check.onchange=()=>{if(profile?.id!==id)return;const a=examData();a.completed=a.completed||{};a.completed[key]={done:check.checked,at:Date.now()};try{saveExamData(a);update();refreshProgress()}catch{update();notify("Chưa lưu được tiến độ.")}};row.append(check,b);group.append(row)}}box.append(group)}if(days>slots)box.append(el("p","Các ngày còn lại: ôn tổng hợp và thi thử.","muted"));panel.append(box)}if(!rows.length&&!admin&&scheduleVisible)panel.append(el("p","Chưa có lịch thi hoặc kiểm tra.","muted"));drawToday();{clearTimeout(timetableCountdownTimer);let manual=manualEvents(result,subjects),lastManualRead=Date.now();const refreshCountdown=async()=>{if(!panel.isConnected||profile?.id!==id)return;if(!document.hidden&&(!admin||adminTab==="learnerHome"||!timetableStatus)){try{const needsRefresh=Date.now()-lastManualRead>=SCHEDULE_REFRESH_MS;const [school,latest]=await Promise.all([loadTimetableExams(),needsRefresh?fetchScheduleRows(db,{upcomingOnly:true}):Promise.resolve(null)]);if(!panel.isConnected||profile?.id!==id)return;timetableStatus=school;if(latest){lastManualRead=Date.now();if(latest.exam.error||latest.test.error){manualStatus="error";manual=[]}else{manualStatus="ready";manual=manualEvents(latest,subjects)}}upcoming=combineUpcoming(timetableStatus.exams,manual);drawToday()}catch{manualStatus="error";drawToday()}}if(panel.isConnected&&profile?.id===id)timetableCountdownTimer=setTimeout(refreshCountdown,SCHEDULE_REFRESH_MS)};void refreshCountdown()}}

function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n}
function checkResult(result){if(result.error)throw Error("Không thực hiện được thao tác. Kiểm tra kết nối hoặc quyền truy cập.");return result.data}
function adminGuard(){if(profile?.role!=="admin"||!profile.active||profile.must_change)throw Error("Bạn không có quyền quản trị.")}
let noticeRequest=0,noticeIds=[];
const openedThisSession=new Set(),pendingSubjects=new Set();
let loadingNotices=false;
function resetLessonNotices(){
 ++noticeRequest;noticeIds=[];openedThisSession.clear();pendingSubjects.clear();loadingNotices=false;
 $("lessonNotices")?.remove();
}
function markLessonOpened(id){
 openedThisSession.add(id);
 if(noticeIds.includes(id))drawLessonNotices(noticeIds.filter(x=>x!==id));
}
async function acknowledgeSubject(subject){
 if(!studentReady())return;
 if(loadingNotices)pendingSubjects.add(subject);
 const user=profile.id;
 const ids=noticeIds.filter(id=>library.some(l=>l.id===id&&l.subject_id===subject));
 if(!ids.length)return;
 ids.forEach(id=>openedThisSession.add(id));
 drawLessonNotices(noticeIds.filter(id=>!openedThisSession.has(id)));
 try{
  checkResult(await db.from("study_notice_reads").upsert(
   ids.map(lesson_id=>({user_id:user,lesson_id})),{onConflict:"user_id,lesson_id",ignoreDuplicates:true}));
 }catch{
  if(profile?.id!==user)return;
  ids.forEach(id=>openedThisSession.delete(id));
  notify("Chưa lưu được trạng thái đã xem. Thông báo có thể hiện lại khi tải trang.");
 }
}
function openNoticeSubject(subject){
 if(!studentReady())return;
 void acknowledgeSubject(subject);
 navigateStudentTab("study");
 const group=$("libraryList").querySelector('[data-subject="'+CSS.escape(subject)+'"]');
 if(group){group.open=true;group.scrollIntoView({block:"start"})}
}
function drawLessonNotices(ids){
 $("lessonNotices")?.remove();noticeIds=ids;
 if(!ids.length)return;
 const box=el("aside");box.id="lessonNotices";box.setAttribute("aria-label","Bài học mới");
 const counts=new Map();
 for(const id of ids){
  const subject=library.find(l=>l.id===id)?.subject_id;
  if(subject)counts.set(subject,(counts.get(subject)||0)+1);
 }
 for(const [subject,count] of counts){
  const title=subjects.find(s=>s.id===subject)?.title||"Ôn tập";
  const button=el("button");button.type="button";
  button.append(el("span","Có "+count+" bài học mới · "),el("strong",title));
  button.title=button.textContent;button.onclick=()=>openNoticeSubject(subject);
  box.append(button);
 }
 if(box.childElementCount)$("lessons").prepend(box);
}
// Check only alongside a library load. No separate timer or focus requests.
async function refreshLessonNotices(){
 if(!studentReady())return;
 const user=profile.id,request=++noticeRequest;
 loadingNotices=true;
 try{
  const rows=checkResult(await db.from("hoho_new_lessons").select("id,first_published_at").order("first_published_at",{ascending:false}).order("id"))||[];
  if(request!==noticeRequest||profile?.id!==user||!studentReady())return;
  drawLessonNotices(rows.filter(r=>!openedThisSession.has(r.id)&&library.some(l=>l.visible&&l.id===r.id)).map(r=>r.id));
  loadingNotices=false;
  for(const subject of pendingSubjects)void acknowledgeSubject(subject);
  pendingSubjects.clear();
 }catch{ /* A notice failure must not block the library. */ }
 finally{if(request===noticeRequest)loadingNotices=false}
}
let libraryFresh=null;
async function loadLibrary({reuse=false}={}){
 if(!profile?.active||profile.must_change)return;
 const id=profile.id;if(reuse&&libraryFresh?.id===id&&Date.now()-libraryFresh.at<READ_FRESH_MS)return;
 const n=++libraryLoad;
 const schedule=fetchSchedules();const cloud=profile.role==="student"||activeStudyTab()==="study"?loadStudyCloud():Promise.resolve();
 const [s,l]=await Promise.all([db.from("study_subjects").select("*").order("position").order("title"),db.from("study_library").select("*").order("position").order("title"),loadCorrections()]);
 if(profile?.id!==id||n!==libraryLoad)return;
 subjects=checkResult(s)||[];library=checkResult(l)||[];libraryFresh={id,at:Date.now()};renderLibrary();void refreshLessonNotices();
 if(profile.role==="admin")renderManagement();await cloud;if(profile?.id!==id||n!==libraryLoad)return;await renderExamSchedule(schedule);
}
function renderLibrary(){
 if(!profile)return;
 const list=$("libraryList");list.replaceChildren();
 const term=$("searchLessons").value.trim().toLocaleLowerCase("vi");
 for(const s of subjects){
  const lessons=library.filter(l=>l.subject_id===s.id&&(l.visible||profile.role==="admin")&&(s.title+" "+l.title).toLocaleLowerCase("vi").includes(term));
  if(!lessons.length&&(term||profile.role==="student"))continue;
  const student=true;const group=el(student?"details":"div",undefined,student?"library-group subject-group":"library-group");let body=group;
  if(student){const summary=el("summary");const label=el("div",undefined,"subject-name");label.append(el("strong",s.title),el("small",lessons.length+" bài"));summary.append(el("span",s.title==="Dược liệu"?"🌿":s.title==="Bào chế"?"💊":"📚","subject-icon"),label);body=el("div",undefined,"subject-body");group.dataset.subject=s.id;
  summary.addEventListener("click",()=>{if(studentReady()&&!group.open)void acknowledgeSubject(s.id)});
  group.append(summary,body);group.open=!!term||expandedSubjects.has(s.id);group.ontoggle=()=>{if(term||!group.isConnected)return;if(group.open)expandedSubjects.add(s.id);else expandedSubjects.delete(s.id)};}else group.append(el("h3",s.title));
  if(!lessons.length)body.append(el("p","Chưa có bài ôn tập.","muted"));
  for(const [i,l] of lessons.entries()){const a=el("a",undefined,student?"student-lesson":undefined);a.href="#";a.dataset.lesson=l.path;if(student){a.append(el("span",String(i+1).padStart(2,"0"),"lesson-number"),el("div",l.title+(l.visible?"":" · Đang ẩn"),"student-lesson-title"),el("b","›","study-arrow"));}else a.append(el("span",l.visible?"Bài học":"Đang ẩn"),el("div",l.title),el("b","›"));a.onclick=e=>{e.preventDefault();openLesson(l)};body.append(a)}
  list.append(group);
 }
 if(!list.children.length)list.append(el("p","Không tìm thấy bài học.","muted"));
}
function fillSubjects(select,selected){select.replaceChildren();for(const s of subjects){const o=el("option",s.title);o.value=s.id;select.append(o)}if(selected)select.value=selected}
function renderManagement(){
 const selected=$("uploadSubject").value;fillSubjects($("uploadSubject"),selected);
 const list=$("manageLessons");const expanded=new Set(Array.from(list.querySelectorAll("details.admin-subject[open]"),d=>d.dataset.subject));list.replaceChildren();
 for(const s of subjects){
  const lessons=library.filter(x=>x.subject_id===s.id);
  const group=el("details",undefined,"library-group admin-subject");group.dataset.subject=s.id;group.open=expanded.has(s.id);
  const heading=el("summary");heading.insertAdjacentHTML("afterbegin",'<svg class="admin-action-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 7h18"/></svg>');const name=el("div",undefined,"subject-name");name.append(el("strong",s.title),el("small",lessons.length+" bài ôn tập"));heading.append(name);const body=el("div",undefined,"admin-subject-body");group.append(heading,body);
  const bulk=el("div",undefined,"subject-bulk-actions");
  const showAll=el("button","Hiện tất cả","bulk-show"),hideAll=el("button","Ẩn tất cả","bulk-hide");
  const deleteSubject=el("button","Xóa môn học","lesson-danger");
  showAll.type=hideAll.type=deleteSubject.type="button";
  const visibleCount=lessons.filter(l=>l.visible).length;
  const resetBulk=()=>{showAll.disabled=visibleCount===lessons.length;hideAll.disabled=visibleCount===0};
  resetBulk();
  const changeAll=async visible=>{
   if(!confirm((visible?"Hiện":"Ẩn")+" tất cả bài học môn "+s.title+"?"))return;
   showAll.disabled=hideAll.disabled=true;
   try{adminGuard();const changed=checkResult(await db.from("study_library").update({visible}).eq("subject_id",s.id).eq("visible",!visible).select("id"))||[];await loadLibrary();notify("Đã "+(visible?"hiện":"ẩn")+" "+changed.length+" bài môn "+s.title+".")}catch(e){notify(e.message)}finally{resetBulk()}
  };
  showAll.onclick=()=>changeAll(true);hideAll.onclick=()=>changeAll(false);
  deleteSubject.onclick=async()=>{
   const warning="Xóa môn học \""+s.title+"\"?\n\n"+
    "• "+lessons.length+" bài ôn tập thuộc môn này.\n"+
    "• Lịch sử ôn tập, câu sai, lịch sử chỉnh đáp án và báo lỗi liên quan.\n"+
    "• Lịch thi và lịch kiểm tra gắn với môn học.\n\n"+
    "Thao tác không thể hoàn tác. Bạn có chắc chắn muốn xóa?";
   if(!confirm(warning))return;
   showAll.disabled=hideAll.disabled=deleteSubject.disabled=true;
   try{
    adminGuard();
    const result=checkResult(await db.rpc("hoho_delete_subject",{p_id:s.id}));
    const paths=Array.isArray(result?.paths)?result.paths.filter(path=>typeof path==="string"):[];
    let filesCleaned=true;
    if(paths.length){
     const removed=await db.storage.from("study-lessons").remove(paths);
     filesCleaned=!removed.error&&Array.isArray(removed.data)&&removed.data.length===paths.length;
    }
    await loadLibrary();
    notify(filesCleaned?"Đã xóa môn \""+s.title+"\" và "+lessons.length+" bài học.":"Đã xóa môn \""+s.title+"\"; một số file lưu trữ chưa được dọn.");
   }catch(e){notify(e.message)}
   finally{resetBulk();deleteSubject.disabled=false}
  };
  bulk.append(showAll,hideAll,deleteSubject,el("span",visibleCount+" hiện · "+(lessons.length-visibleCount)+" ẩn","bulk-count"));body.append(bulk);
  for(const l of lessons){
   const form=el("form",undefined,"lesson-edit");
   const pos=el("input");pos.type="number";pos.min=0;pos.max=100000;pos.step=1;pos.required=true;pos.value=l.position;pos.setAttribute("aria-label","Thứ tự");
   const visible=el("input");visible.type="checkbox";visible.checked=l.visible;const label=el("label");label.append(visible,document.createTextNode(" Hiện cho học viên"));
   const submit=el("button","Lưu thay đổi");submit.type="submit";const row=el("div",undefined,"row");row.append(el("span","Thứ tự"),pos,label,submit);form.append(row);
   form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{adminGuard();checkResult(await db.from("study_library").update({position:Number(pos.value),visible:visible.checked}).eq("id",l.id).select("id").single());await loadLibrary();notify("Đã lưu thay đổi.")}catch(err){notify(err.message)}finally{submit.disabled=false}};
   const detail=el("details");const summary=el("summary");const titleLabel=el("span",l.title,"lesson-title-label");const stateLabel=el("span",l.visible?"Đang hiện":"Đang ẩn",l.visible?"lesson-state is-visible":"lesson-state is-hidden");summary.append(titleLabel,stateLabel);
   const tools=el("div",undefined,"lesson-tools");
   const file=el("input");file.type="file";file.accept=".html,text/html";file.setAttribute("aria-label","File HTML mới");file.hidden=true;
   const replace=el("button","Thay file HTML","secondary");replace.type="button";replace.insertAdjacentHTML("afterbegin","<svg class=\"admin-action-icon\" width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M12 18v-7m-3 3 3-3 3 3\"/></svg>");
   const remove=el("button","Xóa bài","lesson-danger");remove.type="button";remove.insertAdjacentHTML("afterbegin","<svg class=\"admin-action-icon\" width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 6h18M8 6V3h8v3M5 6l1 15h12l1-15M10 10v7m4-7v7\"/></svg>");
   const busy=v=>{submit.disabled=v;replace.disabled=v;remove.disabled=v;file.disabled=v};
   const bucket=db.storage.from("study-lessons");
   const cleanup=async path=>{try{const r=await bucket.remove([path]);return !r.error&&Array.isArray(r.data)&&r.data.length>0}catch{return false}};
   replace.onclick=()=>{file.value="";file.click()};
   file.onchange=async()=>{
    const f=file.files[0];if(!f||!/\.html$/i.test(f.name)||!f.size||f.size>20*1024*1024){notify("Chọn file HTML hợp lệ (tối đa 20 MB).");return}
    if(!confirm("Thay nội dung bài "+l.title+"? Lịch sử và báo lỗi vẫn được giữ; câu sai cũ sẽ được đặt lại."))return;
    busy(true);let path=null,committed=false;
    try{adminGuard();path="lesson-"+crypto.randomUUID()+".html";checkResult(await bucket.upload(path,f,{contentType:"text/html",upsert:false}));
     checkResult(await db.rpc("hoho_replace_lesson",{p_id:l.id,p_old:l.path,p_new:path}));committed=true;
     const cleaned=await cleanup(l.path);await loadLibrary();notify(cleaned?"Đã thay file HTML.":"Đã thay file HTML; file cũ chưa dọn được.");
    }catch(e){if(path&&!committed)await cleanup(path);notify(e.message)}finally{busy(false)}
   };
   remove.onclick=async()=>{
    if(!confirm("Xóa vĩnh viễn bài "+l.title+" cùng lịch sử, câu sai và báo lỗi liên quan? Không thể hoàn tác."))return;
    busy(true);try{adminGuard();checkResult(await db.rpc("hoho_delete_lesson",{p_id:l.id,p_old:l.path}));
     const cleaned=await cleanup(l.path);await loadLibrary();notify(cleaned?"Đã xóa bài và file HTML.":"Đã xóa bài; file HTML cũ chưa dọn được.");
    }catch(e){notify(e.message)}finally{busy(false)}
   };
   tools.append(file,replace,remove);
   detail.append(summary,form);const card=el("div",undefined,"lesson-admin-item");card.append(detail,tools);body.append(card);
  }
  if(!lessons.length)body.append(el("p","Chưa có bài ôn tập.","muted"));
  list.append(group);
 }
}
async function loadHistory(){
 if(!canSaveStudyProgress())return;
 const id=profile.id;
 renderHistory(mergeHistory(historyRows,combinedAttempts(),library));
 const [result]=await Promise.all([db.from("study_history").select("id,lesson_id,opened_at").eq("user_id",id).order("opened_at",{ascending:false}).limit(50),loadStudyCloud()]);
 if(profile?.id!==id||!canSaveStudyProgress())return;
 if(!result.error)historyRows=result.data||[];
 renderHistory(mergeHistory(historyRows,combinedAttempts(),library),!!result.error);
}
function renderHistory(rows,offline=false){
 const list=$("historyList");list.replaceChildren();
 if(!rows.length)list.append(el("p",offline?"Chưa tải được lịch sử. Hãy thử lại khi có mạng.":"Bạn chưa mở bài ôn tập nào.","muted"));
 for(const h of rows){
  const l=library.find(x=>x.id===h.lesson_id),a=h.attempt,c=attemptCounts(a);
  const row=el("div",undefined,"history-row"),info=el("div",undefined,"history-info");
  info.append(el("b",l?.title||"Bài hiện không khả dụng"));
  const complete=c&&c.answered===c.total;
  const status=el("div",c?(complete?"Đã hoàn thành":"Chưa hoàn thành")+" · "+c.answered+"/"+c.total+" câu":a?"Không có tiến độ trắc nghiệm":"Chưa có dữ liệu tiến độ","history-status "+(c?(complete?"is-complete":"is-incomplete"):"is-unknown"));
  info.append(status);
  if(c&&!complete){const bar=el("progress",undefined,"history-progress");bar.max=c.total;bar.value=c.answered;bar.setAttribute("aria-label","Tiến độ "+c.answered+"/"+c.total+" câu");info.append(bar)}
  if(a&&l&&a.path!==l.path)info.append(el("small","Bài đã được cập nhật nội dung","muted"));
  info.append(el("small",new Date(h.opened_at).toLocaleString("vi-VN",{timeZone:"Asia/Ho_Chi_Minh"}),"muted"));row.append(info);
  if(l){
   const canResume=c&&a.path===l.path;
   const b=el("button",canResume?(complete?"Xem lại":"Tiếp tục"):"Mở lại","secondary");b.type="button";
   b.onclick=()=>openLesson(l,{attempt:canResume?a:null,fresh:!canResume});row.append(b);
  }
  list.append(row);
 }
 if(offline&&rows.length)list.append(el("p","Đang hiển thị lịch sử đã lưu trên thiết bị.","muted"));
}

function bindLibrary(){
 $("searchLessons").oninput=renderLibrary;
 $("refreshLibrary").onclick=()=>loadLibrary().catch(e=>notify(e.message));
 bindForm("subjectForm",async()=>{adminGuard();checkResult(await db.from("study_subjects").insert({title:$("subjectTitle").value.trim(),position:Math.min(100000,Math.max(0,...subjects.map(s=>s.position))+10)}));$("subjectForm").reset();await loadLibrary();notify("Đã thêm môn học.")});
 $("uploadFile").onchange=()=>{$("uploadStatus").textContent=$("uploadFile").files.length?"Đã chọn "+$("uploadFile").files.length+" file.":""};
 bindForm("uploadForm",async()=>{
  adminGuard();const input=$("uploadFile"),subject=$("uploadSubject"),files=Array.from(input.files),subject_id=subject.value,status=$("uploadStatus");
  if(!files.length||!subject_id)throw Error("Chọn môn và ít nhất một file HTML.");
  const entries=files.map(f=>({f,title:f.name.replace(/\.html$/i,"").trim()}));
  const invalid=entries.filter(({f,title})=>!/\.html$/i.test(f.name)||!f.size||f.size>20*1024*1024||!title||Array.from(title).length>150);
  if(invalid.length){status.textContent="File không hợp lệ: "+invalid.map(x=>x.f.name).join(", ");throw Error("Mỗi file phải là HTML hợp lệ, tối đa 20 MB và tên bài tối đa 150 ký tự.")}
  const bucket=db.storage.from("study-lessons"),failed=[];let success=0,pos=Math.max(0,...library.filter(l=>l.subject_id===subject_id).map(l=>l.position));
  input.disabled=true;subject.disabled=true;
  try{
   for(let i=0;i<entries.length;i++){
    const {f,title}=entries[i];status.textContent="Đang tải "+(i+1)+"/"+entries.length+": "+f.name;
    let path=null,uploaded=false;
    try{adminGuard();path="lesson-"+crypto.randomUUID()+".html";checkResult(await bucket.upload(path,f,{contentType:"text/html",upsert:false}));uploaded=true;
     const next=Math.min(100000,pos+10);checkResult(await db.from("study_library").insert({title,subject_id,path,position:next,visible:false}));pos=next;success++;
    }catch(e){if(uploaded)try{await bucket.remove([path])}catch{}failed.push(f.name)}
   }
   input.value="";status.textContent="Đã tải "+success+"/"+entries.length+" bài (mặc định ẩn)."+(failed.length?" Chưa tải được: "+failed.join(", ")+". Hãy chọn lại riêng các file này.":"");
   await loadLibrary();notify(failed.length?"Đã hoàn tất, một số file cần tải lại.":"Đã tải tất cả bài lên ở trạng thái ẩn.");
  }finally{input.disabled=false;subject.disabled=false}
 });
}


async function showGooglePending(user,num){
 if(profile)clearPrivate();
 pendingGoogle=true;show("login",false);show("googlePending",true);
 $("googleEmail").textContent=user.email||"";
 const r=await db.from("study_google_requests").select("user_id").eq("user_id",user.id).maybeSingle();
 if(num!==refreshNumber||!pendingGoogle)return;
 if(r.error){show("googleRequestForm",false);show("pendingText",false);show("cancelGoogle",false);notify("Không kiểm tra được yêu cầu. Hãy thử lại.");return}
 show("googleRequestForm",!r.data);show("pendingText",!!r.data);show("cancelGoogle",!!r.data);
 if(!$("googleName").value)$("googleName").value=user.user_metadata?.full_name||user.user_metadata?.name||"";
 notify("");
}
async function loadGoogleRequests(){
 const id=profile?.id;if(profile?.role!=="admin")return;
 const r=await db.from("study_google_requests").select("*").order("created_at");
 if(profile?.id!==id||profile?.role!=="admin")return;
 const rows=checkResult(r)||[], container=$("googleRequests");container.replaceChildren();
 if(!rows.length)container.append(el("p","Không có yêu cầu chờ duyệt.","muted"));
 for(const x of rows){const row=el("div",undefined,"list-account");row.append(el("b",x.full_name),el("div",x.email+" • "+x.student_code,"muted"));const b=el("button","Duyệt tài khoản");b.onclick=async()=>{if(!confirm("Duyệt "+x.full_name+" ("+x.email+")?"))return;b.disabled=true;try{adminGuard();checkResult(await db.rpc("hoho_approve_google",{p_user:x.user_id}));await Promise.all([loadAccounts(),loadGoogleRequests()]);notify("Đã duyệt tài khoản Google.")}catch(e){notify("Không duyệt được. Kiểm tra MSSV có bị trùng hoặc kết nối.")}finally{b.disabled=false}};const reject=el("button","Từ chối","secondary");reject.onclick=async()=>{if(!confirm("Từ chối yêu cầu của "+x.full_name+"? Học viên có thể đăng ký lại."))return;reject.disabled=true;try{adminGuard();checkResult(await db.rpc("hoho_reject_google",{p_user:x.user_id}));await loadGoogleRequests();notify("Đã từ chối yêu cầu.")}catch(e){notify(e.message)}finally{reject.disabled=false}};const actions=el("div",undefined,"row");actions.append(b,reject);row.append(actions);container.append(row)}
}
function bindGoogle(){
 $("googleLogin").onclick=async()=>{if(adminMode)return;try{const redirectTo=location.origin+location.pathname;const {error}=await db.auth.signInWithOAuth({provider:"google",options:{redirectTo,queryParams:{prompt:"select_account"}}});if(error)throw error}catch{notify("Không đăng nhập được Google. Kiểm tra cấu hình OAuth.")}};
 bindForm("googleRequestForm",async()=>{const result=await db.rpc("hoho_request_google",{p_name:$("googleName").value.trim(),p_code:$("googleCode").value.trim()});if(result.error){if(result.error.message.includes("MSSV_ALREADY_USED"))throw Error("Mã sinh viên đã thuộc tài khoản khác. Kiểm tra MSSV hoặc liên hệ Admin nếu bạn đã có tài khoản.");if(result.error.message.includes("MSSV_PENDING"))throw Error("Mã sinh viên này đã có yêu cầu chờ duyệt. Liên hệ Admin.");checkResult(result)}await refresh()});
 $("cancelGoogle").onclick=async()=>{if(!confirm("Hủy yêu cầu hiện tại để đăng ký lại?"))return;const b=$("cancelGoogle");b.disabled=true;try{checkResult(await db.rpc("hoho_cancel_google"));await refresh();notify("Đã hủy yêu cầu. Bạn có thể nhập lại mã sinh viên.")}catch(e){await refresh();notify("Không hủy được yêu cầu. Hãy kiểm tra trạng thái.")}finally{b.disabled=false}};
 $("checkApproval").onclick=()=>refresh().catch(e=>notify(e.message));
 $("pendingLogout").onclick=async()=>{++refreshNumber;clearPrivate();show("login",true);await db.auth.signOut({scope:"local"})};
}

async function init(){
  if(!adminMode&&new URLSearchParams(location.search).get("admin")==="1"){location.replace("admin.html");return;}
  configureEntry();
  if(!cfg.url||!cfg.key){notify("Trang đang chờ kết nối Supabase. Admin cần cấu hình dự án trước khi sử dụng.");return}
  try{
    const {createClient}=await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
    db=createClient(cfg.url,cfg.key,{auth:{persistSession:true,autoRefreshToken:true}});
  }catch{notify("Không kết nối được hệ thống tài khoản. Vui lòng thử lại.");return}
  bindForm("loginForm",async()=>{if(!adminMode)return;const {error}=await db.auth.signInWithPassword({email:$("email").value.trim(),password:$("password").value});$("password").value="";if(error)throw Error("Email hoặc mật khẩu không đúng, hoặc tài khoản bị khóa.");await refresh()});
  bindForm("passwordForm",async()=>{if($("newPassword").value!==$("confirmPassword").value)throw Error("Mật khẩu nhập lại không khớp.");try{await api({action:"change_password",current_password:$("oldPassword").value,password:$("newPassword").value});if(profile?.id)rememberOpenLesson(profile.id,null);await db.auth.signOut();clearPrivate();show("login",true);notify("Đã đổi mật khẩu. Vui lòng đăng nhập lại.")}finally{$("passwordForm").reset()}});
  $("logout").onclick=async()=>{++refreshNumber;await flushStudySync();if(profile?.id)rememberOpenLesson(profile.id,null);clearPrivate();show("login",true);const {error}=await db.auth.signOut({scope:"local"});notify(error?"Không thể kết thúc phiên trên máy chủ. Hãy thử lại.":"Đã đăng xuất.")};
  $("changeButton").onclick=()=>show("change",profile?.must_change||$("change").hidden);
  $("reloadAccounts").onclick=()=>Promise.all([loadAccounts(),loadGoogleRequests()]).catch(err=>notify(err.message));
  $("searchAccounts").oninput=renderAccounts;
  bindLibrary();bindGoogle();bindWrong();bindReports();
 document.querySelectorAll("[data-student-tab]").forEach(b=>b.onclick=()=>{if(adminReady()&&adminLearnerRoutes.has(adminTab)&&adminLearnerRoutes.has(b.dataset.studentTab))navigateAdminTab(b.dataset.studentTab);else navigateStudentTab(b.dataset.studentTab==="account"&&["account","reports"].includes(studentTab)?"home":b.dataset.studentTab)});
 if($("chooseLearnerMode"))$("chooseLearnerMode").onclick=()=>navigateAdminTab("learnerHome");
 if($("chooseAdminMode"))$("chooseAdminMode").onclick=()=>navigateAdminTab("requests");
 if($("adminModeSwitch"))$("adminModeSwitch").onclick=()=>navigateAdminTab("choose");
 document.querySelectorAll("[data-admin-tab]").forEach(b=>b.onclick=()=>navigateAdminTab(b.dataset.adminTab));
  $("back").onclick=()=>{clearLesson();if(profile&&!profile.must_change){showLibrarySections();if(activeStudyTab()==="history")loadHistory().catch(err=>notify(err.message));else loadLibrary({reuse:true}).catch(err=>notify(err.message))}};
  db.auth.onAuthStateChange((event)=>{if(event==="SIGNED_OUT"){++refreshNumber;checkpointOpenLesson();clearPrivate();show("login",true);notify("Phiên đăng nhập đã kết thúc. Nếu đang ôn, tiến độ vẫn được lưu.")}});
  $("accessPeriod").onchange=loadAccessAnalytics;
  await refresh().catch(()=>notify("Kết nối tạm gián đoạn. Hoho sẽ tự thử lại."));
  const resumeConnection=()=>{
    if(document.hidden)return;
    void flushStudySync();
    if(Date.now()-lastAuthCheck>=60000&&(profile||pendingGoogle||$("login").hidden))void refresh({quiet:true}).catch(()=>notify("Kết nối tạm gián đoạn. Hoho sẽ tự thử lại."));
  };
  const suspend=()=>{checkpointOpenLesson();void flushStudySync()};
  document.addEventListener("visibilitychange",()=>document.hidden?suspend():resumeConnection());
  window.addEventListener("pagehide",suspend);
  window.addEventListener("pageshow",e=>{if(e.persisted)resumeConnection()});
  window.addEventListener("online",resumeConnection);
  setInterval(()=>{if(document.hidden)return;if(profile?.role==="admin")void refreshAdminReportBadge().catch(()=>{});if(profile?.role==="student")void refreshReportBadge().catch(()=>{});if(profile||pendingGoogle||$("login").hidden)refresh({quiet:true}).catch(()=>notify("Kết nối tạm gián đoạn. Hoho sẽ tự thử lại."))},60000);
}
init().catch(()=>notify("Không tải được hệ thống. Vui lòng thử lại."));
