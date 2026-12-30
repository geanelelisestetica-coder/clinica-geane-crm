const $=id=>document.getElementById(id);
const icon=name=>globalThis.GeaneIcons.icon(name);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const initials=name=>String(name||'').trim().split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]).join('').toUpperCase()||'G';
const timestamp=value=>new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(new Date(value));
let records=[],sources=[],lists=[],assignableUsers=[],workflowState=null,workspaceState=null,revision='',view='dashboard',sessionGeneration=0;
let dashboardUI=null,premiumUI=null,recoveryUI=null,relationshipUI=null,financeUI=null,campaignUI=null,settingsUI=null,pricingUI=null,avisosUI=null;
let sharedDataStale=false,syncRequested=false,syncBusy=false,syncTimer=null,loadGeneration=0,starting=false;
const controllers=()=>[dashboardUI,recoveryUI,relationshipUI,financeUI,campaignUI,settingsUI,pricingUI,avisosUI];
const can=permission=>Boolean(workspaceState?.permissions?.[permission]);
const relationshipViews=['relationship-patients','relationship-week','relationship-post','relationship-board','relationship-birthdays','relationship-settings','relationship-clubs','documentos'];
/* Gestão em abas (Financeiro / Métricas / Precificação — ordem e abertura
   no Financeiro decididas pela Geane em 13/12/2026): a última aba escolhida
   fica salva; sem escolha salva, abre no Financeiro. A chave ganhou versão
   (v2) para a escolha antiga, salva quando Métricas era o padrão, não
   prender a abertura fora do Financeiro. A visibilidade por aba é CSS
   (grade-clinica.css, body[data-gestao-tab]) porque os módulos voltam a
   mostrar suas seções ao repintar. */
const GESTAO_TAB_KEY='geane-gestao-tab-v2';
const GESTAO_TABS=[['financeiro','Financeiro'],['metricas','Métricas'],['precificacao','Precificação']];
function gestaoTab(){
 try{const saved=localStorage.getItem(GESTAO_TAB_KEY);if(GESTAO_TABS.some(([value])=>value===saved))return saved;}catch{}
 return 'financeiro';
}
function applyGestaoTab(tab){
 const value=GESTAO_TABS.some(([item])=>item===tab)?tab:'financeiro';
 try{localStorage.setItem(GESTAO_TAB_KEY,value);}catch{}
 document.body.dataset.gestaoTab=value;
 document.querySelectorAll('#gestao-tabs [data-gestao-tab]').forEach(button=>{button.setAttribute('aria-pressed',String(button.dataset.gestaoTab===value));});
}
function ensureGestaoTabs(){
 let bar=$('gestao-tabs');
 if(!bar){
  bar=document.createElement('div');
  bar.id='gestao-tabs';bar.className='gestao-tabs hidden';bar.setAttribute('role','group');bar.setAttribute('aria-label','Abas da Gestão');
  bar.innerHTML=GESTAO_TABS.map(([value,label])=>`<button type="button" data-gestao-tab="${value}" aria-pressed="false">${label}</button>`).join('');
  bar.addEventListener('click',event=>{const button=event.target.closest('[data-gestao-tab]');if(button)applyGestaoTab(button.dataset.gestaoTab);});
  document.querySelector('.page-heading')?.after(bar);
 }
 return bar;
}
const routes=new Set(['dashboard','agenda','metrics','gestao','avisos',...relationshipViews,'finance','campaigns','settings','backup']);
const oldRoutes={contacts:'relationship-patients',board:'relationship-board',archive:'relationship-patients',actions:'relationship-week',daily:'relationship-week',operations:'relationship-week',routine:'settings'};
const routeFor=value=>routes.has(value)?value:oldRoutes[value]||'dashboard';
function setSession(value){if(value?.user?.id!==workspaceState?.user?.id)sessionGeneration++;workspaceState=value;const name=value?.user?.name||'Equipe Geane';document.querySelectorAll('.topbar-avatar').forEach(node=>node.textContent=initials(name));applySavedTheme();}
/* Tema Luxury (claro/escuro): fica salvo nas preferências do usuário
   (geane-dashboard-prefs:<usuário>, a mesma chave do painel) e precisa
   valer em TODAS as telas. Antes só o Meu dia/Métricas aplicavam, porque
   só eles carregavam dashboard-ui.js — kanban, pacientes, clubes,
   campanhas, financeiro e configurações abriam claras após recarregar.
   O botão de troca vive no topbar (index.html) e existe em todas as
   telas; o botão do Meu dia usa o mesmo mecanismo (dashboard-ui.js).
   Fica aqui (antes de uiState) porque setSession() aplica o tema salvo
   e precisa da função definida no mesmo trecho. */
const THEME_FALLBACK_KEY='geane-theme';
const themePrefsKey=username=>`geane-dashboard-prefs:${username||'default'}`;
function readStoredTheme(username){
 try{
  const saved=JSON.parse(localStorage.getItem(themePrefsKey(username))||'null');
  if(saved&&typeof saved==='object'&&typeof saved.theme==='string')return saved.theme;
 }catch{}
 return null;
}
function applyTheme(theme){
 const dark=theme==='luxury-dark';
 if(document.body){document.body.classList.toggle('luxury-dark',dark);document.body.dataset.dashboardTheme=theme;}
 document.querySelectorAll('[data-theme-toggle]').forEach(button=>{button.textContent=dark?'Tema claro':'Tema escuro';});
}
function applySavedTheme(){
 let fallback=null;
 try{fallback=localStorage.getItem(THEME_FALLBACK_KEY);}catch{}
 applyTheme(readStoredTheme(workspaceState?.user?.username)||readStoredTheme('default')||fallback||'luxury');
}
function toggleTheme(){
 const next=document.body.classList.contains('luxury-dark')?'luxury':'luxury-dark';
 try{
  const key=themePrefsKey(workspaceState?.user?.username);
  const saved=JSON.parse(localStorage.getItem(key)||'null');
  const base=saved&&typeof saved==='object'?saved:{};
  localStorage.setItem(key,JSON.stringify({...base,theme:next}));
  localStorage.setItem(THEME_FALLBACK_KEY,next);
 }catch{}
 applyTheme(next);
}
globalThis.GeaneTheme={apply:applyTheme,applySaved:applySavedTheme,toggle:toggleTheme,read:readStoredTheme};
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
 if(data&&action!=='relationship-ai'&&(action!=='campaign-sync'||payload.result?.changed!==0))dataChanged();
 if(data)showSavedIndicator(action,payload);
 return payload;
}
/* Regra global da Geane (13/12/2026): sempre que salvar qualquer coisa,
   indicador visível "Salvo ✓" com horário, em todas as telas. Centralizado
   aqui, no api(), para nenhum salvamento ficar sem confirmação. Não
   dispara em leitura (GET), login/sessão, pergunta à IA, sincronização
   sem mudança nem conferências que não gravam. O toast específico de cada
   tela continua existindo; este selo é discreto, no canto, e some sozinho. */
const SAVED_INDICATOR_EXCLUDED=new Set(['relationship-ai','recovery-verify','recovery-upload']);
function savedIndicatorApplies(action,payload){
 if(!action||action.startsWith('access-')||action.startsWith('analytics-'))return false;
 if(SAVED_INDICATOR_EXCLUDED.has(action))return false;
 if(action==='campaign-sync'&&payload?.result?.changed===0)return false;
 return true;
}
let savedIndicatorTimer=null;
function showSavedIndicator(action,payload){
 if(!savedIndicatorApplies(action,payload))return;
 try{
  let el=document.getElementById('saved-indicator');
  if(!el){
   el=document.createElement('div');
   el.id='saved-indicator';el.setAttribute('role','status');el.setAttribute('aria-live','polite');
   el.style.cssText='position:fixed;right:18px;bottom:18px;z-index:120;background:#51463C;color:#F9F6F2;border:1px solid #D4AF72;border-radius:999px;padding:7px 14px;font:600 12.5px Montserrat,system-ui,sans-serif;box-shadow:0 8px 24px rgba(81,70,60,.35);opacity:0;transition:opacity .25s;pointer-events:none';
   document.body.appendChild(el);
  }
  const time=new Intl.DateTimeFormat('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'}).format(new Date());
  el.textContent='Salvo \u2713 '+time;
  el.style.opacity='1';
  clearTimeout(savedIndicatorTimer);
  savedIndicatorTimer=setTimeout(()=>{el.style.opacity='0';},4000);
 }catch{}
}
globalThis.GeaneSavedIndicator={show:showSavedIndicator,applies:savedIndicatorApplies};
let toastDismissBound=false;
function toast(text){
 const el=$('toast'),label=$('toast-text');
 if(label)label.textContent=text;else el.textContent=text;
 el.classList.remove('hidden');
 const dismiss=$('toast-dismiss');
 if(dismiss&&!toastDismissBound){toastDismissBound=true;dismiss.addEventListener?.('click',()=>{el.classList.add('hidden');clearTimeout(toast.timer);});}
 clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.add('hidden'),8000);
}
function showError(text){$('banner').textContent=text;$('banner').classList.remove('hidden');$('connection').textContent='Falha na sincronização';}
async function load(options={}){
 const generation=++loadGeneration,data=await api('list&compact=1');if(generation!==loadGeneration)return;if(options.background&&!canRefresh()){sharedDataStale=true;syncRequested=true;return;}
 sharedDataStale=false;if(data.session)setSession(data.session);globalThis.GeaneLoginUI?.onSignedIn?.();revision=data.revision||'';records=data.records||[];sources=data.sources||[];lists=data.lists||[];workflowState=data.workflow||null;assignableUsers=data.users||[];
 $('startup').classList.add('hidden');$('app').classList.remove('hidden');$('banner').classList.add('hidden');$('connection').textContent='Conectado';render();/* Otimização 19/12/2026: relationship-state só quando a tela de relacionamento está aberta (antes: a cada load, em qualquer tela). */if(relationshipViews.includes(view)&&relationshipUI?.canRefresh?.())await relationshipUI.refresh().catch(()=>{});
}
function render(){
 if(!workspaceState)return;if(view==='backup'&&!can('manage'))view='settings';for(const id of ['priority-dashboard','recovery-section','relationship-section','finance-section','campaign-section','clinic-settings-section','pricing-section','avisos-section'])$(id)?.classList.add('hidden');
 document.querySelector('.main')?.classList.remove('showing-priority-dashboard');document.querySelector('.page-heading')?.classList.toggle('hidden',['settings','agenda','metrics'].includes(view));for(const ui of controllers())ui?.render?.(view);
 const gestaoBar=ensureGestaoTabs();gestaoBar.classList.toggle('hidden',view!=='gestao');
 if(view==='gestao')applyGestaoTab(gestaoTab());else delete document.body.dataset.gestaoTab;
 if(view==='gestao'){$('page-title').textContent=$('breadcrumb').textContent='Gestão';$('page-subtitle').textContent='Financeiro, métricas e precificação da clínica.';}
 if(view==='avisos'){$('page-title').textContent=$('breadcrumb').textContent='Avisos';$('page-subtitle').textContent='Confirmações de hoje, renovações e recebíveis.';}
 premiumUI?.afterRender?.(view);
 document.querySelectorAll('[data-view="backup"]').forEach(node=>node.classList.toggle('hidden',!can('manage')));
 let settingsReturn=$('settings-context-return');if(!settingsReturn){settingsReturn=document.createElement('div');settingsReturn.id='settings-context-return';settingsReturn.className='settings-context-return';settingsReturn.innerHTML='<button type="button" class="btn secondary" data-view="settings">Voltar para Configurações</button>';$('relationship-section')?.before(settingsReturn);}settingsReturn.classList.toggle('hidden',view!=='relationship-settings');
}
async function navigate(value,{historyMode='push',finance}={}){
 const next=routeFor(value);
 if(historyMode==='push'&&next!==view){
  const url=new URL(location.href);url.searchParams.delete('patient');url.searchParams.delete('patientTab');
  if(next==='dashboard')url.searchParams.delete('view');else url.searchParams.set('view',next);
  window.history.pushState(null,'',url);
 }
 view=next;
 try{await ensureViewLoaded(next);}
 catch(error){showError(error.message||'Não foi possível carregar esta visão. Tente novamente.');}
 if(finance)financeUI?.setWorklist?.(finance);
 render();
}
function openPatient(id,tab='summary'){
 const record=records.find(row=>row.id===id),personId=record?.person_id||id;if(!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(personId||''))return;
 window.dispatchEvent(new CustomEvent('geane:open-patient',{detail:{personId,tab}}));
}
function canRefresh(){return Boolean(workspaceState&&!document.hidden&&!$('app').classList.contains('hidden')&&controllers().every(ui=>!ui?.canRefresh||ui.canRefresh()));}
async function pollSync(force=false){
 if(syncBusy||!canRefresh()){if(force)syncRequested=true;return;}syncBusy=true;syncRequested=false;
 try{const next=await api('sync');if(next.session)setSession(next.session);if(next.revision!==revision||sharedDataStale){invalidateViews();await load({background:true});}else{$('connection').textContent='Conectado';}/* Otimização 19/12/2026: revisão igual = nada mudou no banco; antes, a cada 60s a tela aberta recarregava relationship-state/finance-state inteiros sem necessidade. Mudança real muda a revisão e recarrega acima. */}
 catch(error){if(error.status===401||error.status===428){globalThis.GeaneLoginUI?.showLogin(error.status===428?'password-change':'login');}else if(error.status!==499)showError(error.message);}finally{syncBusy=false;if(syncRequested&&canRefresh())requestSync();}
}
const uiState=()=>({workflow:workflowState,records,sources,lists,users:assignableUsers,session:workspaceState});
const relationshipNav=active=>'<nav class="routine-context-nav" aria-label="Relacionamento">'+[['relationship-week','Contatos'],['relationship-post','Pós-procedimento'],['relationship-board','Kanban'],['relationship-birthdays','Aniversariantes do mês'],['campaigns','Campanhas'],['relationship-settings','Regras']].map(([route,label])=>`<button type="button" data-view="${route}"${active===route?' aria-current="page"':''}>${label}</button>`).join('')+'</nav>';
const bridge={esc,api,load,render,navigate,relationshipNav,route:()=>view,synchronize:requestSync,openRecord:openPatient,openHistory:id=>openPatient(id,'relationship'),sourceName:()=>'',toast,timestamp,icon,canWrite:()=>can('write'),session:()=>workspaceState,setSession,state:uiState,setBellCount(count){const badge=$('alerts-bell-count');if(!badge)return;badge.textContent=count>99?'99+':String(count);badge.classList.toggle('hidden',!count);},relationshipTaskCard:(task,mode)=>relationshipUI?.taskCard?.(task,mode)||'',relationshipAction:event=>relationshipUI?.handleAction?.(event),relationshipReady:()=>Boolean(relationshipUI?.state?.()),ensureRelationship:()=>ensureViewLoaded('relationship-patients').then(()=>relationshipUI?.ensureData?.())};
/* C6/I23 — carregamento por visão. No primeiro acesso só vêm ícones,
   navegação e este arquivo; cada visão baixa seus scripts e CSS quando é
   aberta pela primeira vez e fica em cache na sessão. Versão única de cache
   (ASSET_VERSION): o mesmo valor vai nos <link> estáticos do index.html —
   ao mudar qualquer arquivo em public/, suba este valor nos dois lugares.
   Os módulos de visão são scripts clássicos que registram um global
   (globalThis.Geane*UI); import() dinâmico executa o arquivo como módulo,
   o que preserva esse registro e isola as variáveis de topo de cada um.
   A ordem dos scripts de cada pacote respeita as dependências lidas na
   instalação (ex.: receipt/finance antes de relationship; offer-editor
   antes de procedure-pricing; proposta e simulador antes da ficha). */
const ASSET_VERSION='2026-12-30.17';
const assetUrl=path=>path+'?v='+ASSET_VERSION;
const loadedStyles=new Set([...document.querySelectorAll('link[rel="stylesheet"]')].map(link=>new URL(link.href).pathname+'?v='+ASSET_VERSION)),loadedScripts=new Set(),loadingBundles=new Map();
function loadStyle(path){
 const href=assetUrl(path);
 if(loadedStyles.has(href))return Promise.resolve();
 loadedStyles.add(href);
 return new Promise((resolve,reject)=>{
  const link=document.createElement('link');
  link.rel='stylesheet';link.href=href;
  link.onload=()=>resolve();
  link.onerror=()=>{loadedStyles.delete(href);reject(new Error('Não foi possível carregar o estilo desta visão.'));};
  document.head.append(link);
 });
}
async function loadScript(path){
 const src=assetUrl(path);
 if(loadedScripts.has(src))return;
 loadedScripts.add(src);
 await import(src);
}
const relationshipBundle={scripts:['/session-progress-lib.js','/receipt-ui.js','/finance-ui.js','/patient-chart-financial.js','/offer-editor-ui.js','/procedure-pricing-ui.js','/proposal-ui.js','/botox-club-ui.js','/payment-simulator-ui.js','/patient-notes-ui.js','/documents-lib.js','/patient-chart-documents-ui.js','/relationship-lib.js','/patient-chart-relationship-ui.js','/patient-chart-ui.js','/relationship-ui.js'],styles:['/relationship.css','/patient-chart.css'],install(){if(!relationshipUI)relationshipUI=globalThis.GeaneRelationshipUI?.install(bridge)||null;patientChartReady=true;}};
const dashboardBundle={scripts:['/avisos-lib.js','/clinic-metrics.js','/dashboard-ui.js'],styles:['/dashboard.css'],install(){if(!dashboardUI)dashboardUI=globalThis.GeaneDashboardUI?.install(bridge)||null;}};
const gestaoBundle={scripts:['/avisos-lib.js','/clinic-metrics.js','/dashboard-ui.js','/receipt-ui.js','/payment-simulator-ui.js','/finance-ui.js','/pricing-lib.js','/pricing-ui.js'],styles:['/dashboard.css','/finance.css','/grade-clinica.css'],install(){if(!dashboardUI)dashboardUI=globalThis.GeaneDashboardUI?.install(bridge)||null;if(!financeUI)financeUI=globalThis.GeaneFinanceUI?.install(bridge)||null;if(!pricingUI)pricingUI=globalThis.GeanePricingUI?.install(bridge)||null;}};
const avisosBundle={scripts:['/avisos-lib.js','/avisos-ui.js'],styles:['/grade-clinica.css'],install(){if(!avisosUI)avisosUI=globalThis.GeaneAvisosUI?.install(bridge)||null;}};
const viewBundles={
 dashboard:dashboardBundle,
 agenda:dashboardBundle,
 metrics:dashboardBundle,
 gestao:gestaoBundle,
 avisos:avisosBundle,
 backup:{scripts:['/recovery-ui.js'],styles:['/recovery.css'],install(){if(!recoveryUI)recoveryUI=globalThis.GeaneRecoveryUI?.install(bridge)||null;}},
 'relationship-patients':relationshipBundle,
 'relationship-week':relationshipBundle,
 'relationship-post':relationshipBundle,
 'relationship-board':relationshipBundle,
 'relationship-birthdays':relationshipBundle,
 'relationship-settings':relationshipBundle,
 'relationship-clubs':relationshipBundle,
 documentos:relationshipBundle,
 finance:{scripts:['/receipt-ui.js','/payment-simulator-ui.js','/finance-ui.js'],styles:['/finance.css'],install(){if(!financeUI)financeUI=globalThis.GeaneFinanceUI?.install(bridge)||null;}},
 campaigns:{scripts:['/campaign-ui.js'],styles:['/campaign.css'],install(){if(!campaignUI)campaignUI=globalThis.GeaneCampaignUI?.install(bridge)||null;}},
 settings:{scripts:['/receipt-ui.js','/payment-simulator-ui.js','/finance-ui.js','/documents-lib.js','/settings-ui.js'],styles:['/settings.css'],install(){if(!settingsUI)settingsUI=globalThis.GeaneSettingsUI?.install(bridge)||null;}},
};
function ensureViewLoaded(route){
 const bundle=viewBundles[routeFor(route)];
 if(!bundle)return Promise.resolve(false);
 if(loadingBundles.has(bundle))return loadingBundles.get(bundle);
 const job=(async()=>{
  await Promise.all(bundle.styles.map(loadStyle));
  for(const script of bundle.scripts)await loadScript(script);
  bundle.install();
  return true;
 })().catch(error=>{loadingBundles.delete(bundle);throw error;});
 loadingBundles.set(bundle,job);
 return job;
}
/* A ficha da paciente vive no pacote de Relacionamento, que só é carregado
   sob demanda. Se o evento chegar antes dele (ex.: um contato clicado em
   "Meu dia"), segura o evento, carrega o pacote e redispara — o ouvinte da
   ficha só existe depois da instalação. */
let patientChartReady=false;
window.addEventListener('geane:open-patient',async event=>{
 if(patientChartReady)return;
 event.stopImmediatePropagation();
 try{
  await ensureViewLoaded('relationship-patients');
  window.dispatchEvent(new CustomEvent('geane:open-patient',{detail:event.detail}));
 }catch(error){toast(error.message||'Não foi possível abrir a ficha da paciente.');}
},true);
premiumUI=globalThis.GeanePremiumUI?.install(bridge)||null;
premiumUI?.finalizeNavigation?.();
document.querySelectorAll('[data-icon]').forEach(node=>node.innerHTML=icon(node.dataset.icon));
document.addEventListener('click',event=>{const button=event.target.closest('[data-view]');if(button)navigate(button.dataset.view,button.dataset.financeFocus?{finance:{view:button.dataset.financeFocus,period:button.dataset.financePeriod}}:undefined);});
/* Troca de tema no topbar: vale em todas as telas. O botão do Meu dia
   é tratado pelo próprio dashboard-ui.js (mesmo mecanismo) — o guarda
   abaixo evita trocar duas vezes no mesmo clique. */
document.addEventListener('click',event=>{const toggle=event.target.closest('[data-theme-toggle]');if(toggle&&!toggle.closest('#priority-dashboard'))toggleTheme();});
window.addEventListener('popstate',()=>{
 const link=new URL(location.href);navigate(link.searchParams.get('view'),{historyMode:'none'});
 const personId=link.searchParams.get('patient');if(personId)openPatient(personId,link.searchParams.get('patientTab')||'summary');
});
window.addEventListener('beforeunload',event=>{if(controllers().some(ui=>ui?.hasUnsavedChanges?.())){event.preventDefault();event.returnValue='';}});
window.addEventListener('offline',()=>showError('Sem conexão. As alterações ainda não salvas continuam nesta janela.'));
window.addEventListener('online',requestSync);
/* I22 — um único agendador de sincronização (antes: setInterval de 60 s em
   app.js + outro setInterval de 60 s em relationship-ui.js). O próximo ciclo
   só é marcado depois que o anterior termina, sem sobreposição; o foco da
   janela espera 2 s parado antes de pedir sincronização (debounce), para
   não disparar uma sincronização a cada ida e volta rápida de janela. */
let syncCycleTimer=null,focusSyncTimer=null;
function scheduleSyncCycle(){clearTimeout(syncCycleTimer);syncCycleTimer=setTimeout(()=>{void pollSync().finally(scheduleSyncCycle);},60000);}
window.addEventListener('focus',()=>{clearTimeout(focusSyncTimer);focusSyncTimer=setTimeout(requestSync,2000);});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)requestSync();});
window.addEventListener('storage',event=>{if(event.key==='geane-data-changed'){invalidateViews();requestSync();}});document.addEventListener('close',()=>{if(syncRequested||sharedDataStale)requestSync();},true);
async function startWorkspace(){
 if(starting)return;starting=true;$('startup-message').textContent='Preparando seu espaço…';$('startup-retry').classList.add('hidden');
 try{const link=new URL(location.href);view=routeFor(link.searchParams.get('view')||'dashboard');await ensureViewLoaded(view);await load();const personId=link.searchParams.get('patient');if(personId)openPatient(personId,link.searchParams.get('patientTab')||'summary');}
 catch(error){if(error.status===401||error.status===428){globalThis.GeaneLoginUI?.showLogin(error.status===428?'password-change':'login');$('startup-message').textContent='Entre com seu usuário e senha para acessar o sistema.';return;}$('startup-message').textContent=error instanceof TypeError?'Não foi possível conectar. Confira a conexão e tente novamente.':error.message||'Não foi possível carregar o sistema.';$('startup-retry').classList.remove('hidden');}finally{starting=false;}
}
$('startup-retry').addEventListener('click',startWorkspace);applySavedTheme();startWorkspace();scheduleSyncCycle();
