// Only show the entry when Supabase confirms the signed-in account has the admin role.
// No network access for anonymous visitors, no SDK download, no polling.
const link=document.getElementById('systemAdminLink');
const cfg=window.STUDY_CONFIG||{};
let check=0;
async function update(){
  const current=++check;
  link.hidden=true;
  try{
    const project=new URL(cfg.url).hostname.split('.')[0];
    const key='sb-'+project+'-auth-token';
    const session=JSON.parse(localStorage.getItem(key)||'null');
    if(!session?.access_token||!session.user?.id||session.expires_at<=Date.now()/1000)return;
    const response=await fetch(cfg.url.replace(/\/$/,'')+'/rest/v1/study_accounts?select=role,active,must_change&id=eq.'+encodeURIComponent(session.user.id),{
      headers:{apikey:cfg.key,Authorization:'Bearer '+session.access_token},
      cache:'no-store'
    });
    if(!response.ok)return;
    const rows=await response.json();
    if(current!==check)return;
    const verified=rows.length===1&&rows[0].role==='admin'&&rows[0].active===true;
    const latest=JSON.parse(localStorage.getItem(key)||'null');
    if(latest?.access_token===session.access_token)link.hidden=!verified;
  }catch{}
}
if(link){
  void update();
  window.addEventListener('pageshow',e=>{if(e.persisted)void update()});
  window.addEventListener('storage',e=>{if(e.key===null||e.key?.endsWith('-auth-token'))void update()});
}
