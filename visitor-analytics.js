// A random browser ID, shared across pages on this origin. Never stores IP or fingerprint.
export const VISIT_KEY='hoho.access.browser.v2';
export const SESSION_MS=30*60*1000;
export function createVisitorRecorder({storage,now=Date.now,uuid,send}){
  let busy=false;
  return async function record(){
    if(busy)return;
    busy=true;
    try{
      const ts=now();
      const day=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Ho_Chi_Minh"}).format(new Date(ts));
      let state;
      try{state=JSON.parse(storage.getItem(VISIT_KEY)||'null')}catch{}
      if(!state||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(state.id))state={id:uuid(),last:0,sent:0};
      const recent=state.sent&&state.day===day&&ts>=state.last&&ts-state.last<SESSION_MS;
      // Update local activity only; consecutive page visits do not need a network request.
      state.last=ts;
      storage.setItem(VISIT_KEY,JSON.stringify(state));
      if(recent)return;
      if(state.attempt&&ts>=state.attempt&&ts-state.attempt<300000)return;
      state.sent=0;state.attempt=ts;storage.setItem(VISIT_KEY,JSON.stringify(state));
      if(await send(state.id)){
        // Re-read to avoid overwriting activity recorded by another tab.
        const latest=JSON.parse(storage.getItem(VISIT_KEY)||'null');
        if(latest?.id===state.id){latest.sent=ts;latest.day=day;storage.setItem(VISIT_KEY,JSON.stringify(latest))}
      }
    }catch{}finally{busy=false}
  };
}
function start(){
  if(document.body.dataset.portal==='admin')return;
  const cfg=window.STUDY_CONFIG;
  if(!cfg?.url||!cfg.key||!crypto.randomUUID)return;
  // Use the current auth session (when present), so the server can exclude admins.
  // Do not fall back to anonymous if a stored session token is expired or rejected.
  const authKey='sb-'+new URL(cfg.url).hostname.split('.')[0]+'-auth-token';
  const headers=()=>{
    const h={apikey:cfg.key,'Content-Type':'application/json'};
    try{const session=JSON.parse(localStorage.getItem(authKey)||'null');if(session?.access_token)h.Authorization='Bearer '+session.access_token}catch{}
    return h;
  };
  const record=createVisitorRecorder({storage:localStorage,uuid:()=>crypto.randomUUID(),send:async id=>{
    const res=await fetch(cfg.url.replace(/\/$/,'')+'/rest/v1/rpc/hoho_record_browser',{
      method:'POST',headers:headers(),
      body:JSON.stringify({p_browser:id}),keepalive:true,cache:'no-store'
    });return res.ok;
  }});

  // Count deliberate opens, not background refreshes. Keep navigation non-blocking.
  const features={study:'study',grade:'grade_calc',absence:'attendance',schedule:'timetable','grade-lookup':'grade_lookup'};
  const tabs={study:'study',wrong:'wrong',history:'history',reports:'reports',exam:'exam',goals:'goals'};
  const track=feature=>{
    if(!feature||document.body.dataset.portal==='admin')return;
    try{
      let state=JSON.parse(localStorage.getItem(VISIT_KEY)||'null');
      if(!state?.id){state={id:crypto.randomUUID(),last:0,sent:0};localStorage.setItem(VISIT_KEY,JSON.stringify(state))}
      const key='hoho.feature.last:'+feature, ts=Date.now();
      if(ts-Number(sessionStorage.getItem(key)||0)<30000)return;
      sessionStorage.setItem(key,String(ts));
      void fetch(cfg.url.replace(/\/$/,'')+'/rest/v1/rpc/hoho_record_feature',{
        method:'POST',headers:headers(),
        body:JSON.stringify({p_browser:state.id,p_feature:feature}),keepalive:true,cache:'no-store'
      }).then(r=>{if(!r.ok)sessionStorage.removeItem(key)}).catch(()=>{try{sessionStorage.removeItem(key)}catch{}});
    }catch{}
  };
  document.addEventListener('click',e=>{
    const target=e.target;
    if(!(target instanceof Element))return;
    if(target.closest('#openSupport')){track('support');return}
    const card=target.closest('a.card');
    if(card){track(features[Object.keys(features).find(k=>card.classList.contains(k))]);return}
    const tab=target.closest('[data-student-tab]');
    if(tab){track(tabs[tab.dataset.studentTab]);return}
    const summary=target.closest('#examSchedule details > summary');
    if(summary&&!summary.parentElement.open)track('exam_schedule');
  },true);
  const schedule=()=>{if(!document.hidden){if('requestIdleCallback' in window)window.requestIdleCallback(()=>{if(!document.hidden)void record()},{timeout:3000});else setTimeout(()=>{if(!document.hidden)void record()},1000)}};
  if(document.readyState==='complete')schedule();else window.addEventListener('load',schedule,{once:true});
  window.addEventListener('pageshow',e=>{if(e.persisted)schedule()});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule()});
}
if(typeof window!=='undefined')try{start()}catch{}
