const $=id=>document.getElementById(id);
const icon=name=>globalThis.GeaneIcons.icon(name);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const initials=name=>String(name||'').trim().split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]).join('').toUpperCase()||'G';
const timestamp=value=>new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(new Date(value));
let records=[],sources=[],lists=[],assignableUsers=[],workflowState=null,workspaceState=null,revision='',view='dashboard',sessionGeneration=0;
let dashboardUI=null,premiumUI=null,recoveryUI=null,relationshipUI=null,financeUI=null,campaignUI=null,settingsUI=null;
let sharedDataStale=false,syncRequested=false,syncBusy=false,syncTimer=null,loadGeneration=0,starting=false;
const controllers=()=>[dashboardUI,recoveryUI,relationshipUI,financeUI,campaignUI,settingsUI];
const can=permission=>Boolean(workspaceState?.permissions?.[permission]);
const relationshipViews=['relationship-patients','relationship-week','relationship-board','relationship-settings'];
const routes=new Set(['dashboard','agenda',...relationshipViews,'finance','campaigns','settings','backup']);
const oldRoutes={contacts:'relationship-patients',board:'relationship-board',archive:'relationship-patients',actions:'relationship-week',daily:'relationship-week',operations:'relationship-week',metrics:'finance',routine:'settings'};
const routeFor=value=>routes.has(value)?value:oldRoutes[value]||'dashboard';
function setSession(value){if(value?.user?.id!==workspaceState?.user?.id)sessionGeneration++;workspaceState=value;const name=value?.user?.name||'Equipe Geane';document.querySelectorAll('.topbar-avatar').forEach(node=>node.textContent=initials(name));}
function invalidateViews(){sharedDataStale=true;loadGeneration++;for(const ui of controllers())ui?.invalidate?.();}
function requestSync(){syncRequested=true;clearTimeout(syncTimer);syncTimer=setTimeout(()=>{if(canRefresh())void pollSync(true);},0);}
function dataChanged(){invalidateViews();try{localStorage.setItem('geane-data-changed',JSON.stringify({at:Date.now(),id:crypto.randomUUID()}));}catch{}requestSync();}
async function api(action,data){
 if(data&&!can(action.startsWith('recovery-')?'manage':'write')){const error=new Error('Seu perfil permite apenas consulta.');error.status=403;throw error;}
 const expectedSession=sessionGeneration;
 let response;
 // A suspended connection must not hold syncBusy forever after reconnecting.
 const readOnly=!data,abort=readOnly?new AbortController():null;
 const timeout=abort?setTimeout(()=>abort.abort(),action==='sync'?15000:60000):null;
 try{response=await fetch('/api/data?action='+action,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json'}:{},...(data?{body:JSON.stringify(data)}:{}),...(abort?{signal:abort.signal}:{})});}
 catch{if(timeout!==null)clearTimeout(timeout);throw new Error('Não foi possível conectar. Confira sua conexão e tente novamente.');}
 let payload;
 try{payload=await response.json();}
 catch{const error=new Error('O servidor não respondeu como esperado. Tente novamente.');error.status=response.status;throw error;}
 finally{if(timeout!==null)clearTimeout(timeout);}
 if(!data&&expectedSession!==sessionGeneration){const error=new Error('Resposta de uma sessão anterior descartada.');error.status=499;throw error;}
 if(!response.ok){const error=new Error(payload.error||'Não foi possível concluir.');error.status=response.status;error.code=payload.code;throw error;}
 if(data&&action!=='relationship-ai'&&(action!=='campaign-sync'||payload.result?.changed!==0))dataChanged();return payload;
}
function toast(text){$('toast').textContent=text;$('toast').classList.remove('hidden');clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').classList.add('hidden'),4500);}
function showError(text){$('banner').textContent=text;$('banner').classList.remove('hidden');$('connection').textContent='Falha na sincronização';}
async function load(options={}){
 const generation=++loadGeneration,data=await api('list&compact=1');if(generation!==loadGeneration)return;if(options.background&&!canRefresh()){sharedDataStale=true;syncRequested=true;return;}
 sharedDataStale=false;if(data.session)setSession(data.session);revision=data.revision||'';records=data.records||[];sources=data.sources||[];lists=data.lists||[];workflowState=data.workflow||null;assignableUsers=data.users||[];
 $('startup').classList.add('hidden');$('app').classList.remove('hidden');$('banner').classList.add('hidden');$('connection').textContent='Conectado';render();if(relationshipUI?.canRefresh?.())await relationshipUI.refresh().catch(()=>{});
}
function render(){
 if(!workspaceState)return;if(view==='backup'&&!can('manage'))view='settings';for(const id of ['priority-dashboard','recovery-section','relationship-section','finance-section','campaign-section','clinic-settings-section'])$(id)?.classList.add('hidden');
 document.querySelector('.main')?.classList.remove('showing-priority-dashboard');document.querySelector('.page-heading')?.classList.toggle('hidden',['settings','agenda'].includes(view));for(const ui of controllers())ui?.render?.(view);premiumUI?.afterRender?.(view);
 document.querySelectorAll('[data-view="backup"]').forEach(node=>node.classList.toggle('hidden',!can('manage')));
 let settingsReturn=$('settings-context-return');if(!settingsReturn){settingsReturn=document.createElement('div');settingsReturn.id='settings-context-return';settingsReturn.className='settings-context-return';settingsReturn.innerHTML='<button type="button" class="btn secondary" data-view="settings">Voltar para Configurações</button>';$('relationship-section')?.before(settingsReturn);}settingsReturn.classList.toggle('hidden',view!=='relationship-settings');
}
function navigate(value,{historyMode='push',finance}={}){
 const next=routeFor(value);
 if(historyMode==='push'&&next!==view){
  const url=new URL(location.href);url.searchParams.delete('patient');url.searchParams.delete('patientTab');
  if(next==='dashboard')url.searchParams.delete('view');else url.searchParams.set('view',next);
  window.history.pushState(null,'',url);
 }
 if(finance)financeUI?.setWorklist?.(finance);
 view=next;render();
}
function openPatient(id,tab='summary'){
 const record=records.find(row=>row.id===id),personId=record?.person_id||id;if(!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(personId||''))return;
 window.dispatchEvent(new CustomEvent('geane:open-patient',{detail:{personId,tab}}));
}
function canRefresh(){return Boolean(workspaceState&&!document.hidden&&!$('app').classList.contains('hidden')&&controllers().every(ui=>!ui?.canRefresh||ui.canRefresh()));}
async function pollSync(force=false){
 if(syncBusy||!canRefresh()){if(force)syncRequested=true;return;}syncBusy=true;syncRequested=false;
 try{const next=await api('sync');if(next.session)setSession(next.session);if(next.revision!==revision||sharedDataStale){invalidateViews();await load({background:true});}else if(canRefresh()){const ui=view==='backup'?recoveryUI:view==='finance'?financeUI:view==='campaigns'?campaignUI:view==='settings'?settingsUI:relationshipViews.includes(view)?relationshipUI:['dashboard','agenda'].includes(view)?dashboardUI:null;await ui?.refresh?.();$('connection').textContent='Conectado';}}
 catch(error){if(![401,428,499].includes(error.status))showError(error.message);}finally{syncBusy=false;if(syncRequested&&canRefresh())requestSync();}
}
const uiState=()=>({workflow:workflowState,records,sources,lists,users:assignableUsers,session:workspaceState});
const relationshipNav=active=>'<nav class="routine-context-nav" aria-label="Relacionamento">'+[['relationship-week','Contatos'],['relationship-board','Kanban'],['campaigns','Campanhas']].map(([route,label])=>`<button type="button" data-view="${route}"${active===route?' aria-current="page"':''}>${label}</button>`).join('')+'</nav>';
const bridge={esc,api,load,render,navigate,relationshipNav,route:()=>view,synchronize:requestSync,openRecord:openPatient,openHistory:id=>openPatient(id,'relationship'),sourceName:()=>'',toast,timestamp,icon,canWrite:()=>can('write'),session:()=>workspaceState,setSession,state:uiState};
recoveryUI=globalThis.GeaneRecoveryUI?.install(bridge)||null;
dashboardUI=globalThis.GeaneDashboardUI?.install(bridge)||null;
premiumUI=globalThis.GeanePremiumUI?.install(bridge)||null;
relationshipUI=globalThis.GeaneRelationshipUI?.install(bridge)||null;
financeUI=globalThis.GeaneFinanceUI?.install(bridge)||null;
campaignUI=globalThis.GeaneCampaignUI?.install(bridge)||null;
settingsUI=globalThis.GeaneSettingsUI?.install(bridge)||null;
premiumUI?.finalizeNavigation?.();
document.querySelectorAll('[data-icon]').forEach(node=>node.innerHTML=icon(node.dataset.icon));
document.addEventListener('click',event=>{const button=event.target.closest('[data-view]');if(button)navigate(button.dataset.view,button.dataset.financeFocus?{finance:{view:button.dataset.financeFocus,period:button.dataset.financePeriod}}:undefined);});
window.addEventListener('popstate',()=>{
 const link=new URL(location.href);navigate(link.searchParams.get('view'),{historyMode:'none'});
 const personId=link.searchParams.get('patient');if(personId)openPatient(personId,link.searchParams.get('patientTab')||'summary');
});
window.addEventListener('beforeunload',event=>{if(controllers().some(ui=>ui?.hasUnsavedChanges?.())){event.preventDefault();event.returnValue='';}});
window.addEventListener('offline',()=>showError('Sem conexão. As alterações ainda não salvas continuam nesta janela.'));
window.addEventListener('online',requestSync);window.addEventListener('focus',requestSync);document.addEventListener('visibilitychange',()=>{if(!document.hidden)requestSync();});
window.addEventListener('storage',event=>{if(event.key==='geane-data-changed'){invalidateViews();requestSync();}});document.addEventListener('close',()=>{if(syncRequested||sharedDataStale)requestSync();},true);setInterval(pollSync,60000);
async function startWorkspace(){
 if(starting)return;starting=true;$('startup-message').textContent='Preparando seu espaço…';$('startup-retry').classList.add('hidden');
 try{const link=new URL(location.href);view=routeFor(link.searchParams.get('view')||'dashboard');await load();const personId=link.searchParams.get('patient');if(personId)openPatient(personId,link.searchParams.get('patientTab')||'summary');}
 catch(error){$('startup-message').textContent=error instanceof TypeError?'Não foi possível conectar. Confira a conexão e tente novamente.':error.message||'Não foi possível carregar o sistema.';$('startup-retry').classList.remove('hidden');}finally{starting=false;}
}
$('startup-retry').addEventListener('click',startWorkspace);startWorkspace();
