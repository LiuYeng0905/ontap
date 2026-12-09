const $ = id => document.getElementById(id);
const show = (id,visible) => $(id).hidden = !visible;
const notify = msg => $("message").textContent = msg || "";
let db, profile, accounts=[], resetId=null, openedLesson=null, refreshNumber=0;
const cfg=window.STUDY_CONFIG||{};
const clearLesson=()=>{openedLesson=null;$("lessonFrame").removeAttribute("srcdoc");show("lessonView",false)};
const clearPrivate=()=>{profile=null;accounts=[];resetId=null;clearLesson();$("accountList").replaceChildren();$("memberName").textContent="";$("role").textContent="";$("accountCount").textContent="";["account","change","admin","lessons","resetForm"].forEach(id=>show(id,false));["adminForm","resetForm","passwordForm"].forEach(id=>$(id).reset())};
async function api(payload){
  const {data:{session},error}=await db.auth.getSession();
  if(error||!session)throw Error("Phiên đăng nhập đã hết hạn.");
  const res=await fetch(cfg.url.replace(/\/$/,"")+"/functions/v1/study-admin",{method:"POST",headers:{apikey:cfg.key,Authorization:"Bearer "+session.access_token,"Content-Type":"application/json"},body:JSON.stringify(payload),cache:"no-store"});
  let body;try{body=await res.json()}catch{throw Error("Máy chủ không phản hồi hợp lệ.")}
  if(!res.ok)throw Error(body.error||"Thao tác thất bại.");
  return body;
}
async function refresh({quiet=false}={}){
  const num=++refreshNumber;
  const {data:{user},error}=await db.auth.getUser();
  if(num!==refreshNumber)return;
  if(error||!user){clearPrivate();show("login",true);if(!quiet)notify("");return}
  const result=await db.from("study_accounts").select("id,email,full_name,student_code,role,active,must_change").eq("id",user.id).maybeSingle();
  if(num!==refreshNumber)return;
  const p=result.data;
  if(result.error||!p?.active){clearPrivate();show("login",true);notify(result.error?"Không kiểm tra được tài khoản. Vui lòng thử lại.":"Tài khoản chưa được cấp hoặc đã bị khóa.");await db.auth.signOut({scope:"local"});return}
  const changed=profile?.id!==p.id||profile?.must_change!==p.must_change||profile?.role!==p.role;
  if(changed)clearPrivate();
  profile=p;
  show("login",false);show("account",true);
  $("memberName").textContent=p.full_name;$("role").textContent=p.role==="admin"?"Quản trị viên":("Sinh viên • "+(p.student_code||""));
  $("changeHint").textContent=p.must_change?"Bạn cần đổi mật khẩu tạm thời trước khi vào bài ôn tập.":"Mật khẩu mới tối thiểu 12 ký tự.";
  if(p.must_change){clearLesson();show("change",true);show("admin",false);show("lessons",false);notify("Vui lòng đổi mật khẩu tạm thời.")}
  else{
    show("lessons",!openedLesson);show("admin",p.role==="admin"&&!openedLesson);
    if(!quiet)notify("");
    if(p.role==="admin"&&changed)try{await loadAccounts()}catch(err){notify(err.message)}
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
  $("accountCount").textContent=accounts.length+" tài khoản • "+accounts.filter(a=>a.active).length+" đang hoạt động";
  for(const a of accounts.filter(a=>[a.full_name,a.email,a.student_code].some(v=>String(v||"").toLocaleLowerCase("vi").includes(term)))){
    const row=document.createElement("div");row.className="list-account";
    const name=document.createElement("b");name.textContent=a.full_name;row.append(name);
    const info=document.createElement("div");info.className="muted";info.textContent=[a.email,a.student_code,a.role==="admin"?"Admin":"Sinh viên"].filter(Boolean).join(" • ");row.append(info);
    const status=document.createElement("p");status.className=a.active?"active small":"locked small";status.textContent=a.active?(a.must_change?"Hoạt động • Chờ đổi mật khẩu":"Hoạt động"):"Đã khóa";row.append(status);
    if(a.role==="student"){
      const actions=document.createElement("div");actions.className="row";
      const lock=document.createElement("button");lock.type="button";lock.className="secondary";lock.textContent=a.active?"Khóa":"Mở khóa";
      lock.onclick=async()=>{if(!confirm((a.active?"Khóa":"Mở khóa")+" tài khoản "+a.full_name+"?"))return;lock.disabled=true;try{await api({action:"set_active",id:a.id,active:!a.active});await loadAccounts();notify("Đã cập nhật trạng thái.")}catch(err){notify(err.message)}finally{lock.disabled=false}};
      const reset=document.createElement("button");reset.type="button";reset.className="secondary";reset.textContent="Đặt lại mật khẩu";reset.onclick=()=>{resetId=a.id;$("resetName").textContent="Đặt lại mật khẩu: "+a.full_name;$("resetForm").reset();show("resetForm",true);$("resetPassword").focus()};
      actions.append(lock,reset);row.append(actions);
    }
    list.append(row);
  }
}
async function loadAccounts(){const id=profile?.id;const result=await api({action:"list"});if(profile?.id!==id||profile?.role!=="admin")return;accounts=result.accounts;renderAccounts()}
async function openLesson(a){
  if(!profile?.active||profile.must_change)return;
  const path=a.dataset.lesson;
  const id=profile.id;clearLesson();notify("Đang mở bài ôn tập…");
  try{
    const {data,error}=await db.storage.from("study-lessons").download(path);
    if(error||!data)throw Error("Chưa tải được bài này. Liên hệ quản trị viên.");
    const content=await data.text();
    if(profile?.id!==id||!profile.active||profile.must_change)return;
    openedLesson=path;$("lessonTitle").textContent=a.textContent.replace(/›/g,"").trim();$("lessonFrame").srcdoc=content;
    show("lessons",false);show("admin",false);show("lessonView",true);notify("");
  }catch(err){notify(err.message)}
}
async function init(){
  if(!cfg.url||!cfg.key){notify("Trang đang chờ kết nối Supabase. Admin cần cấu hình dự án trước khi sử dụng.");return}
  try{
    const {createClient}=await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
    db=createClient(cfg.url,cfg.key);
  }catch{notify("Không kết nối được hệ thống tài khoản. Vui lòng thử lại.");return}
  bindForm("loginForm",async()=>{const {error}=await db.auth.signInWithPassword({email:$("email").value.trim(),password:$("password").value});$("password").value="";if(error)throw Error("Email hoặc mật khẩu không đúng, hoặc tài khoản bị khóa.");await refresh()});
  bindForm("passwordForm",async()=>{if($("newPassword").value!==$("confirmPassword").value)throw Error("Mật khẩu nhập lại không khớp.");try{await api({action:"change_password",current_password:$("oldPassword").value,password:$("newPassword").value});await db.auth.signOut();clearPrivate();show("login",true);notify("Đã đổi mật khẩu. Vui lòng đăng nhập lại.")}finally{$("passwordForm").reset()}});
  bindForm("adminForm",async()=>{try{await api({action:"create",full_name:$("fullName").value,student_code:$("studentCode").value,email:$("studentEmail").value,password:$("tempPassword").value});$("adminForm").reset();await loadAccounts();notify("Đã cấp tài khoản sinh viên.")}finally{$("tempPassword").value=""}});
  bindForm("resetForm",async()=>{if(!resetId)return;try{await api({action:"reset_password",id:resetId,password:$("resetPassword").value});resetId=null;show("resetForm",false);await loadAccounts();notify("Đã đặt lại mật khẩu tạm thời.")}finally{$("resetPassword").value=""}});
  $("logout").onclick=async()=>{++refreshNumber;clearPrivate();show("login",true);const {error}=await db.auth.signOut({scope:"local"});notify(error?"Không thể kết thúc phiên trên máy chủ. Hãy thử lại.":"Đã đăng xuất.")};
  $("changeButton").onclick=()=>show("change",profile?.must_change||$("change").hidden);
  $("cancelReset").onclick=()=>{resetId=null;$("resetForm").reset();show("resetForm",false)};
  $("reloadAccounts").onclick=()=>loadAccounts().catch(err=>notify(err.message));
  $("searchAccounts").oninput=renderAccounts;
  document.querySelectorAll("[data-lesson]").forEach(a=>a.addEventListener("click",e=>{e.preventDefault();openLesson(a)}));
  $("back").onclick=()=>{clearLesson();if(profile&&!profile.must_change){show("lessons",true);show("admin",profile.role==="admin")}};
  db.auth.onAuthStateChange((event)=>{if(event==="SIGNED_OUT"){++refreshNumber;clearPrivate();show("login",true)}});
  await refresh();
  setInterval(()=>{if(profile)refresh({quiet:true}).catch(()=>{clearPrivate();show("login",true);notify("Không thể xác minh phiên đăng nhập.")})},30000);
}
init().catch(()=>notify("Không tải được hệ thống. Vui lòng thử lại."));
