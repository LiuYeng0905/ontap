// Shared anonymous ID for Hoho analytics. No IP, fingerprint or account data.
export const VISIT_KEY='hoho.access.browser.v2';
const TEST_KEY='hoho.analytics.test';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function browserBackup(){
  try{return globalThis.sessionStorage}catch{return undefined}
}
function read(storage){
  try{const state=JSON.parse(storage?.getItem(VISIT_KEY)||'null');return UUID.test(state?.id||'')?state:null}catch{return null}
}
export function writeBrowserState(storage,backup,state){
  // Persist in localStorage before sending; sessionStorage only backs up the same ID.
  const raw=JSON.stringify(state);
  storage.setItem(VISIT_KEY,raw);
  try{backup?.setItem(VISIT_KEY,raw)}catch{}
  return state;
}
export function browserState(storage,backup,uuid){
  const primary=read(storage),saved=read(backup);
  const state=primary||saved||{id:uuid(),last:0,sent:0};
  return writeBrowserState(storage,backup,state);
}
export async function withBrowserLock(task){
  // Hold the lock only while reading/writing local state, never during a request.
  const locks=globalThis.navigator?.locks;
  if(!locks?.request)return task();
  let entered=false;
  try{return await locks.request('hoho-analytics-browser',()=>{entered=true;return task()})}
  catch(error){if(entered)throw error;return task()}
}
export function analyticsDisabled({search=globalThis.location?.search||'',session=browserBackup(),automated=globalThis.navigator?.webdriver===true}={}){
  if(automated)return true;
  const flag=new URLSearchParams(search).get('hoho_test');
  try{
    if(flag==='1')session?.setItem(TEST_KEY,'1');
    if(flag==='0')session?.removeItem(TEST_KEY);
    return flag==='1'||session?.getItem(TEST_KEY)==='1';
  }catch{return flag==='1'}
}
