// A random browser ID, shared across pages on this origin. Never stores IP or fingerprint.
import {VISIT_KEY,browserState,writeBrowserState,browserBackup,withBrowserLock,analyticsDisabled} from './analytics-identity.js?v=1';
export {VISIT_KEY};
export const SESSION_MS=30*60*1000;
export const STUDENT_FEATURE_TABS=Object.freeze({study:'study',wrong:'wrong',history:'history',reports:'reports',exam:'exam',goals:'goals',conduct:'conduct'});
export function createVisitorRecorder({storage,backup=browserBackup(),now=Date.now,uuid,send,disabled=analyticsDisabled}){
  let busy=false;
  return async function record(){
    if(busy||disabled())return;
    busy=true;
    try{
      const ts=now();
      const day=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Ho_Chi_Minh"}).format(new Date(ts));
      const id=await withBrowserLock(()=>{
        const state=browserState(storage,backup,uuid);
        const recent=state.sent&&state.day===day&&ts>=state.last&&ts-state.last<SESSION_MS;
        state.last=ts;
        if(recent||(state.attempt&&ts>=state.attempt&&ts-state.attempt<300000)){
          writeBrowserState(storage,backup,state);return null;
        }
        state.sent=0;state.attempt=ts;writeBrowserState(storage,backup,state);
        return state.id;
      });
      if(id&&await send(id)){
        await withBrowserLock(()=>{
          const latest=browserState(storage,backup,()=>id);
          if(latest.id===id){latest.sent=ts;latest.day=day;writeBrowserState(storage,backup,latest)}
        });
      }
    }catch{}finally{busy=false}
  };
}
function start(){
  if(document.body.dataset.portal==='admin'||analyticsDisabled())return;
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
  const tabs=STUDENT_FEATURE_TABS;
  const track=feature=>{
    if(!feature||document.body.dataset.portal==='admin'||analyticsDisabled())return;
    try{
      const key='hoho.feature.last:'+feature, ts=Date.now();
      if(ts-Number(sessionStorage.getItem(key)||0)<30000)return;
      sessionStorage.setItem(key,String(ts));
      // Queue keepalive before an anchor navigation unloads this page.
      const state=browserState(localStorage,browserBackup(),()=>crypto.randomUUID());
      void fetch(cfg.url.replace(/\/$/,'')+'/rest/v1/rpc/hoho_record_feature',{
        method:'POST',headers:headers(),
        body:JSON.stringify({p_browser:state.id,p_feature:feature}),keepalive:true,cache:'no-store'
      }).then(r=>{if(!r.ok)sessionStorage.removeItem(key)}).catch(()=>{try{sessionStorage.removeItem(key)}catch{}});
    }catch{}
  };
  document.addEventListener('click',e=>{
    const target=e.target;
    if(!(target instanceof Element))return;
    if(target.closest('#lessonNotices button')){track('lesson_notice');return}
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

