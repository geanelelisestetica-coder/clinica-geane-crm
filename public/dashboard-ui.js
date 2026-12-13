globalThis.GeaneDashboardUI={install(B){
 const $=id=>document.getElementById(id),esc=B.esc,icon=B.icon,state=()=>B.state();let active=false,finance=null,financeLoading=null,financeError='',financeGeneration=0,financeLoadedKey='',clinical=null,clinicalLoading=null,clinicalError='',clinicalLoadedKey='',relEnsurePending=false;
 const section=document.createElement('section');section.id='priority-dashboard';section.className='priority-dashboard pearl-home hidden';section.setAttribute('aria-label','Rotina da clínica');$('records-section').before(section);
 // Grade Clínica: o sino abre a gaveta de notificações (não navega).
 // O botão continua com data-view="avisos" como reserva: se este módulo
 // ainda não carregou, o clique leva à tela de Avisos.
 const bell=$('alerts-bell');
 bell?.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();openNotifDrawer();});
 document.addEventListener('click',event=>{
  const open=event.target.closest('[data-grade-notif-open]');
  if(open){closeNotifDrawer();window.dispatchEvent(new CustomEvent('geane:open-patient',{detail:{personId:open.dataset.gradeNotifOpen,tab:'appointments'}}));return;}
  const viewBtn=event.target.closest('[data-grade-notif-view]');
  if(viewBtn){closeNotifDrawer();B.navigate?.(viewBtn.dataset.gradeNotifView);return;}
  if(event.target.closest('#grade-notif-close')||event.target.closest('#grade-notif-backdrop')){closeNotifDrawer();return;}
  const readAll=event.target.closest('#grade-notif-read-all');
  if(readAll){const lib=globalThis.GeaneAvisosLib;if(lib&&clinical&&finance){saveAvisoIds(lib.markAllReadIds(lib.buildAvisos(lib.avisosInputs(clinical,finance)),readAvisoIds()));renderNotifDrawer();updateBell();}return;}
 });
 document.addEventListener('keydown',event=>{if(event.key==='Escape'){closeNotifDrawer();closeSlotModal();}});
 // Agenda: Dia no celular e Semana no computador, salvo quando a Geane escolhe.
 const AGENDA_MODE_KEY='geane-agenda-mode';
 const defaultAgendaMode=()=>{try{const saved=localStorage.getItem(AGENDA_MODE_KEY);if(saved==='day'||saved==='week'||saved==='month'||saved==='list')return saved;}catch{} return window.matchMedia?.('(max-width: 768px)').matches?'day':'week';};
 let screen='',agendaOn='',agendaMode=defaultAgendaMode(),metricsMonth='';
 let dayDrill=null;
 const pctFmt=value=>value===null||value===undefined?'—':new Intl.NumberFormat('pt-BR',{style:'percent',maximumFractionDigits:0}).format(value);
 const plural=(count,one,many)=>`${count} ${Number(count)===1?one:many}`;
 const fold=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
 // ---- Frente C (2026-12-08): dashboards ----
 // Preferências por usuário (o login entrou na Frente D): ficam no
 // navegador sob a chave do nome de usuário. Sincronização no servidor
 // depende de uma tabela própria (geane_sheet.user_preferences) — ver
 // pendências no relatório da frente. Até lá, cada usuário tem suas
 // preferências neste dispositivo.
 const prefsKey=()=>`geane-dashboard-prefs:${B.session?.()?.user?.username||B.state?.()?.session?.user?.username||'default'}`;
 const DEFAULT_DRAFTS=[
  {id:'retorno',text:'Olá! Faz um tempo desde sua última visita. Que tal agendarmos seu retorno e avaliarmos como está o resultado?'},
  {id:'pos',text:'Olá! Passando para saber como você está após o procedimento. Qualquer dúvida ou desconforto, me chame por aqui.'},
  {id:'aniversario',text:'Feliz aniversário! Que seu novo ano venha com muita saúde — e, se quiser, agendamos um cuidado para celebrar.'},
  {id:'manutencao',text:'Olá! Está na hora de agendar sua manutenção para manter o resultado. Tenho horários nesta e na próxima semana.'},
 ];
 const defaultPrefs=()=>({env:'gestao',theme:'luxury',homeView:'dashboard',hiddenCards:[],cardOrder:['funnel','review','charts','management','opportunities','procedures','spenders','origins','analytics'],favorites:[],drafts:DEFAULT_DRAFTS.map(d=>({...d}))});
 let prefs=defaultPrefs();
 try{const saved=JSON.parse(localStorage.getItem(prefsKey())||'null');if(saved&&typeof saved==='object')prefs={...defaultPrefs(),...saved,drafts:Array.isArray(saved.drafts)&&saved.drafts.length?saved.drafts:defaultPrefs().drafts};}catch{}
 const savePrefs=()=>{try{localStorage.setItem(prefsKey(),JSON.stringify(prefs));}catch{}};
 let metricsFilters={from:'',to:'',procedure:'',origin:'',paymentMethod:''},drill=null,dictionary=null,dictionaryLoading=null,analyticsAnswer=null,analyticsLoading=false,homeRedirected=false,lastMetricsData=null;
 const METRIC_CARDS=[['funnel','Funil completo'],['review','Revisão do mês'],['charts','Gráficos'],['management','Gestão'],['opportunities','Oportunidades'],['procedures','Procedimentos mais feitos'],['spenders','Quem gastou mais'],['origins','Origens e cidades'],['analytics','Pergunte aos dados']];
 const cardVisible=id=>!prefs.hiddenCards.includes(id);
 const orderedCards=()=>{const known=METRIC_CARDS.map(([id])=>id),order=(prefs.cardOrder||[]).filter(id=>known.includes(id));for(const id of known)if(!order.includes(id))order.push(id);return order;};
 function applyEnvTheme(){
  // O tema também pode ser trocado no topbar, em telas que não carregam
  // este módulo — relê do armazenamento a cada aplicação para não
  // voltar ao tema antigo guardado em memória.
  try{const saved=JSON.parse(localStorage.getItem(prefsKey())||'null');if(saved&&typeof saved.theme==='string')prefs.theme=saved.theme;}catch{}
  document.body.dataset.dashboardEnv=prefs.env;document.body.dataset.dashboardTheme=prefs.theme;document.body.classList.toggle('luxury-dark',prefs.theme==='luxury-dark');
 }
 async function loadDictionary(){if(dictionary||dictionaryLoading)return dictionaryLoading;dictionaryLoading=B.api('analytics-dictionary').then(value=>{dictionary=value?.dictionary||null;}).catch(()=>{dictionary=null;}).finally(()=>{dictionaryLoading=null;});return dictionaryLoading;}
 const dictDef=id=>dictionary?.find(row=>row.id===id)?.definition||null;
 const agendaStatus={scheduled:'Agendado',confirmed:'Confirmado',completed:'Concluído',attended:'Concluído',cancelled:'Cancelado',no_show:'Não compareceu',missed:'Não compareceu'};
 const agendaTone={confirmed:'success',completed:'success',attended:'success',no_show:'warning',missed:'warning',cancelled:'danger'};
 // ---- Reestruturação da Agenda (Geane, 10/12/2026) ----
 // Configurações da Agenda (aba "Agenda" em Configurações): ficam no
 // navegador, como as preferências do painel. O padrão é a grade atual
 // (09:00–18:00, blocos de 30 min) — os testes prendem esse padrão.
 const AGENDA_SETTINGS_KEY='geane-agenda-settings';
 const defaultAgendaSettings=()=>({startMinutes:540,endMinutes:1080,slotMinutes:30,workingDays:[1,2,3,4,5],defaultDuration:60,professionals:['Dra. Geane Lelis'],rooms:['Sala 1','Sala 2'],holidays:[],statusColors:{}});
 const agendaSettings=()=>{try{const saved=JSON.parse(localStorage.getItem(AGENDA_SETTINGS_KEY)||'null');if(saved&&typeof saved==='object')return {...defaultAgendaSettings(),...saved};}catch{} return defaultAgendaSettings();};
 const agendaRequestId=()=>{try{return crypto.randomUUID();}catch{return 'agenda-'+Date.now()+'-'+Math.random().toString(36).slice(2);}};
 let agendaFilters={professional:'',kind:'all',status:'all',procedure:'',patient:'',showCancelled:false,showPersonal:true,showProfessional:true,showBlocks:true};
 let agendaFiltersOpen=false,agendaMenu=null,agendaFormCtx=null,agendaResize=null,agendaSuppressClick=false;
 const agendaRows=()=>clinical?.agenda||[];
 const agendaPeriodDays=()=>{
  const G=globalThis.GeaneAgendaGrade;
  if(agendaMode==='week'||agendaMode==='list'){const first=G?G.weekFirstDay(agendaOn):agendaOn;return Array.from({length:7},(_,index)=>G?G.changeDay(first,index):first);}
  if(agendaMode==='month'){const [year,month]=agendaOn.split('-').map(Number);return (G?G.monthCells(year,month):[]).map(cell=>cell.date);}
  return [agendaOn];
 };
 // Evento de vários dias (férias com fim): um cartão por dia do período.
 const agendaExpandDays=(rows,days)=>{
  const out=[];
  for(const row of rows){
   if(row.endOn&&row.endOn>row.on){for(const day of days)if(day>=row.on&&day<=row.endOn)out.push({...row,on:day,spanDay:true});}
   else out.push(row);
  }
  return out;
 };
 const agendaVisibleRows=()=>{
  const days=new Set(agendaPeriodDays());
  return agendaRows().filter(row=>days.has(row.on)).filter(row=>{
   if(row.status==='cancelled'&&!agendaFilters.showCancelled)return false;
   if(row.kind==='personal'&&!agendaFilters.showPersonal)return false;
   if(row.kind==='professional'&&!agendaFilters.showProfessional)return false;
   if(row.kind==='block'&&!agendaFilters.showBlocks)return false;
   if(agendaFilters.kind!=='all'&&row.kind!==agendaFilters.kind)return false;
   if(agendaFilters.status!=='all'&&row.status!==agendaFilters.status)return false;
   if(agendaFilters.professional&&row.professional!==agendaFilters.professional)return false;
   if(agendaFilters.procedure&&!(row.procedures||[]).some(p=>fold(p).includes(fold(agendaFilters.procedure)))&&fold(row.title).indexOf(fold(agendaFilters.procedure))<0)return false;
   if(agendaFilters.patient&&fold(row.patient||'').indexOf(fold(agendaFilters.patient))<0&&fold(row.title||'').indexOf(fold(agendaFilters.patient))<0)return false;
   return true;
  });
 };
 // Indicadores do período, sempre dos dados carregados — nada inventado.
 const agendaKpis=()=>{
  const days=agendaPeriodDays();
  const rows=agendaRows().filter(row=>days.includes(row.on));
  const appointments=rows.filter(row=>row.kind==='appointment'&&!['cancelled','no_show','missed'].includes(row.status));
  const G=globalThis.GeaneAgendaGrade,settings=agendaSettings();
  const free=days.reduce((total,day)=>total+(G?G.freeSlots(rows,day,{startMinutes:settings.startMinutes,endMinutes:settings.endMinutes,slotMinutes:settings.slotMinutes}):0),0);
  return {total:appointments.length,confirmed:appointments.filter(row=>row.status==='confirmed').length,toConfirm:appointments.filter(row=>row.status==='scheduled').length,free,days:days.length};
 };
 // Resumo do Planejamento da paciente para o formulário de agendamento:
 // contratados, clubes, orçamentos abertos — agendar não cria venda nem
 // consome saldo; a baixa só acontece após a execução no Prontuário.
 const agendaPatientPlanning=personId=>{
  const patient=(clinical?.patients||[]).find(row=>row.id===personId);
  if(!patient)return '';
  const contracts=(patient.contracts||[]).filter(row=>row.data?.status!=='cancelled');
  const clubs=(patient.club_memberships||[]).filter(row=>!row.archived);
  const quotes=(patient.quotes||[]).filter(row=>row.status==='presented');
  const lines=[];
  if(contracts.length)lines.push(`<strong>Contratado:</strong> ${contracts.map(row=>esc(row.data?.title||'Contrato')).join('; ')}`);
  if(clubs.length)lines.push(`<strong>Planos ativos:</strong> ${clubs.map(row=>esc(row.label||row.kind||'Clube')).join('; ')}`);
  if(quotes.length)lines.push(`<strong>Orçamentos abertos:</strong> ${quotes.map(row=>esc(row.procedure_name||'Orçamento')).join('; ')}`);
  if(!lines.length)return '<p class="grade-form-note">Sem contratações, clubes ou orçamentos abertos para esta paciente.</p>';
  return `<ul class="grade-planning-list">${lines.map(line=>`<li>${line}</li>`).join('')}</ul><p class="grade-form-note">Agendar não cria venda nem consome saldo — a baixa só acontece após a execução no Prontuário.</p>`;
 };
 const changeDay=(value,step)=>{const date=new Date(value+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+step);return date.toISOString().slice(0,10);};
 const agendaDate=value=>new Intl.DateTimeFormat('pt-BR',{weekday:'short',day:'2-digit',month:'2-digit',timeZone:'America/Sao_Paulo'}).format(new Date(value+'T12:00:00Z'));
 function dayKey(){return clinical?.today||state().workflow?.today||new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
 function ensureFrame(){
  if(section.children.length)return;
  section.innerHTML=`<div id="routine-today"><header class="eh-home-head"><div><h1 id="home-title">Olá, Geane!</h1><p class="eh-home-sub">Conectada à sua clínica, todos os dias.</p><p class="eh-home-date" id="dashboard-date"></p></div></header><section class="eh-kpis" id="eh-kpis" aria-label="Indicadores de hoje"></section><div class="eh-home-row"><section class="day-panel eh-agenda-card" id="day-agenda-panel" aria-label="Agenda de hoje"></section><section class="day-panel eh-attention-card" id="eh-attention-panel" aria-label="Precisa da sua atenção"></section></div><section class="day-panel eh-mgmt-card" id="eh-mgmt-panel" aria-label="Resumo da gestão"></section></div><div id="routine-agenda" class="hidden"></div><div id="routine-metrics" class="hidden"></div>`;
  applyEnvTheme();
  section.addEventListener('click',async event=>{
   // ---- Frente C: drill-down (painel em linha, sem modal), ambientes,
   // tema, favoritos, rascunhos e IA analítica ----
   const drillBtn=event.target.closest('[data-drill]');
   if(drillBtn){drill=drillBtn.dataset.drill;paintMetrics();return;}
   const mgmtBtn=event.target.closest('[data-mgmt-period]');
   if(mgmtBtn){mgmtPeriod=mgmtBtn.dataset.mgmtPeriod;paintMgmt();return;}
   if(event.target.closest('[data-drill-close]')){drill=null;paintMetrics();return;}
   const envBtn=event.target.closest('[data-env]');
   if(envBtn){prefs.env=envBtn.dataset.env;savePrefs();applyEnvTheme();paint();return;}
   // ---- Frente C: drill-down dos contadores do Meu dia (lista exata,
   // em linha, sem modal; o botão "Ver todos" continua levando à lista) ----
   const dayDrillBtn=event.target.closest('[data-day-drill]');
   if(dayDrillBtn){dayDrill=dayDrill===dayDrillBtn.dataset.dayDrill?null:dayDrillBtn.dataset.dayDrill;paintDay();return;}
   if(event.target.closest('[data-day-drill-close]')){dayDrill=null;paintDay();return;}
   if(event.target.closest('[data-theme-toggle]')){if(globalThis.GeaneTheme)globalThis.GeaneTheme.toggle();else{prefs.theme=prefs.theme==='luxury-dark'?'luxury':'luxury-dark';savePrefs();}applyEnvTheme();paint();return;}
   const favSave=event.target.closest('[data-fav-save]');
   if(favSave){const name=($('metrics-fav-name')?.value||'').trim();if(!name){B.toast?.('Dê um nome ao filtro favorito.');return;}prefs.favorites=[...prefs.favorites.filter(f=>f.name!==name),{name,filters:{...metricsFilters}}];savePrefs();paintMetrics();B.toast?.('Filtro favorito salvo.');return;}
   const favLoad=event.target.closest('[data-fav-load]');
   if(favLoad){const fav=prefs.favorites[Number(favLoad.dataset.favLoad)];if(fav){metricsFilters={...fav.filters};metricsMonth='';drill=null;paintMetrics();}return;}
   const favDelete=event.target.closest('[data-fav-delete]');
   if(favDelete){prefs.favorites=prefs.favorites.filter((_,i)=>i!==Number(favDelete.dataset.favDelete));savePrefs();paintMetrics();return;}
   if(event.target.closest('[data-metrics-clear]')){metricsFilters={from:'',to:'',procedure:'',origin:'',paymentMethod:''};metricsMonth='';drill=null;paintMetrics();return;}
   const draftCopy=event.target.closest('[data-draft-copy]');
   if(draftCopy){const draft=prefs.drafts.find(d=>d.id===draftCopy.dataset.draftCopy);if(draft){const done=()=>B.toast?.('Rascunho copiado. Cole na conversa da paciente.');if(navigator.clipboard?.writeText)navigator.clipboard.writeText(draft.text).then(done,()=>B.toast?.(draft.text));else B.toast?.(draft.text);}return;}
   const draftDelete=event.target.closest('[data-draft-delete]');
   if(draftDelete){prefs.drafts=prefs.drafts.filter(d=>d.id!==draftDelete.dataset.draftDelete);savePrefs();paint();return;}
   if(event.target.closest('[data-draft-add]')){prefs.drafts=[...prefs.drafts,{id:'rascunho-'+Date.now(),text:'Novo rascunho genérico — escreva aqui o texto que vale para qualquer paciente.'}];savePrefs();paint();return;}
   const cardMove=event.target.closest('[data-card-move]');
   if(cardMove){const order=orderedCards(),index=order.indexOf(cardMove.dataset.card),swap=index+Number(cardMove.dataset.cardMove);if(index>=0&&swap>=0&&swap<order.length){[order[index],order[swap]]=[order[swap],order[index]];prefs.cardOrder=order;savePrefs();paintMetrics();}return;}
   const askBtn=event.target.closest('[data-analytics-ask]');
   if(askBtn){const question=($('analytics-question')?.value||'').trim();if(!question){B.toast?.('Escreva a pergunta sobre os dados.');return;}analyticsLoading=true;paintMetrics();B.api('analytics-ask',{question,from:metricsFilters.from||undefined,to:metricsFilters.to||undefined}).then(value=>{analyticsAnswer=value;}).catch(error=>{analyticsAnswer={ok:false,error:error.message||'Não foi possível perguntar aos dados.'};}).finally(()=>{analyticsLoading=false;if(active&&screen==='metrics')paintMetrics();});return;}
   const relAction=event.target.closest('[data-rel-message],[data-rel-answer],[data-rel-sent],[data-rel-edit-task],[data-rel-later],[data-rel-note-task],[data-rel-plan-task],[data-rel-cancel-task],[data-rel-schedule-task],[data-rel-patient]');
   if(relAction){
    if(B.relationshipReady?.()){void B.relationshipAction?.(event);}
    else{void B.ensureRelationship?.().then(()=>{void B.relationshipAction?.(event);if(active&&screen==='dashboard')paintDay();}).catch(()=>{B.toast?.('Não foi possível carregar os contatos agora.');});}
    return;
   }
   const person=event.target.closest('[data-day-patient]');
   if(person){closeSlotModal();window.dispatchEvent(new CustomEvent('geane:open-patient',{detail:{personId:person.dataset.dayPatient,tab:person.dataset.dayTab||'relationship',appointmentId:person.dataset.appointmentId}}));}
   if(event.target.closest('[data-day-refresh]')){if(screen==='dashboard')void loadFinance(true);void loadClinical(true);}
   const mode=event.target.closest('[data-agenda-mode]'),step=event.target.closest('[data-agenda-step]');
   if(mode){agendaMode=mode.dataset.agendaMode;try{localStorage.setItem(AGENDA_MODE_KEY,agendaMode);}catch{} paintAgenda();section.querySelector(`[data-agenda-mode="${agendaMode}"]`)?.focus();}
   if(step){const value=step.dataset.agendaStep;const G=globalThis.GeaneAgendaGrade;agendaOn=value==='today'?dayKey():agendaMode==='month'?(G?G.addMonths(agendaOn,Number(value)):agendaOn):changeDay(agendaOn,Number(value)*((agendaMode==='week'||agendaMode==='list')?7:1));paintAgenda();section.querySelector(`[data-agenda-step="${value}"]`)?.focus();}
   const monthDay=event.target.closest('[data-agenda-month-day]');
   if(monthDay){agendaOn=monthDay.dataset.agendaMonthDay;agendaMode='day';try{localStorage.setItem(AGENDA_MODE_KEY,agendaMode);}catch{} paintAgenda();return;}
   // ---- Reestruturação da Agenda: menu "+ Novo", slots, ações, espera ----
   const newBtn=event.target.closest('[data-agenda-new]');
   if(newBtn){agendaMenu=agendaMenu?null:{on:agendaOn,time:''};paintAgenda();return;}
   const newKind=event.target.closest('[data-agenda-new-kind]');
   if(newKind){const kind=newKind.dataset.agendaNewKind;agendaMenu=null;openEventForm(kind,{on:newKind.dataset.agendaNewOn||agendaOn,time:newKind.dataset.agendaNewTime||''});return;}
   if(agendaMenu&&!event.target.closest('.grade-new-menu')){agendaMenu=null;paintAgenda();}
   const settingsLink=event.target.closest('[data-agenda-settings-link]');
   if(settingsLink){try{localStorage.setItem('geane-settings-tab','agenda');}catch{} B.navigate?.('settings');return;}
   const filtersBtn=event.target.closest('[data-agenda-filters]');
   if(filtersBtn){agendaFiltersOpen=!agendaFiltersOpen;paintAgenda();return;}
   if(event.target.closest('[data-agenda-filters-clear]')){agendaFilters={professional:'',kind:'all',status:'all',procedure:'',patient:'',showCancelled:false,showPersonal:true,showProfessional:true,showBlocks:true};paintAgenda();return;}
   const slotOpen=event.target.closest('[data-grade-slot-open]');
   if(slotOpen){openEventForm('appointment',{on:slotOpen.dataset.gradeSlotOn,time:slotOpen.dataset.gradeSlotTime});return;}
   const actBtn=event.target.closest('[data-agenda-action]');
   if(actBtn){await agendaAction(actBtn.dataset.agendaAction,actBtn.dataset.agendaId);return;}
   const wlAdd=event.target.closest('[data-agenda-waitlist-add]');
   if(wlAdd){openWaitlistForm();return;}
   const wlBook=event.target.closest('[data-agenda-waitlist-book]');
   if(wlBook){const item=(clinical?.waitlist||[]).find(w=>w.id===wlBook.dataset.agendaWaitlistBook);if(item)openEventForm('appointment',{on:item.preferredOn||agendaOn,time:item.preferredTime==='tarde'?'14:00':'09:00'});return;}
   const wlRemove=event.target.closest('[data-agenda-waitlist-remove]');
   if(wlRemove){try{await B.api('agenda-waitlist-remove',{id:wlRemove.dataset.agendaWaitlistRemove});await agendaRefresh();B.toast?.('Removido da lista de espera.');}catch(error){B.toast?.(error.message||'Não foi possível remover.');}return;}
   const slotBtn=event.target.closest('[data-grade-slot]');
   if(slotBtn){if(agendaSuppressClick){agendaSuppressClick=false;return;}openSlotModal(slotBtn.dataset.gradeSlot);return;}
   if(event.target.closest('[data-grade-slot-close]')){closeSlotModal();return;}
  });
  // ---- Reestruturação da Agenda: arrastar para reagendar e arrastar a
  // borda inferior para mudar a duração (28px = 30 min na grade). ----
  section.addEventListener('dragstart',event=>{
   const ev=event.target.closest('[data-grade-event-id]');
   if(!ev)return;
   event.dataTransfer.setData('text/plain',ev.dataset.gradeEventId);
   event.dataTransfer.effectAllowed='move';
  });
  section.addEventListener('dragover',event=>{
   const slot=event.target.closest('[data-grade-slot-open]');
   if(!slot)return;
   event.preventDefault();
   event.dataTransfer.dropEffect='move';
   slot.classList.add('grade-slot-drop');
  });
  section.addEventListener('dragleave',event=>{
   const slot=event.target.closest('[data-grade-slot-open]');
   if(slot)slot.classList.remove('grade-slot-drop');
  });
  section.addEventListener('drop',event=>{
   const slot=event.target.closest('[data-grade-slot-open]');
   if(!slot)return;
   event.preventDefault();
   const id=event.dataTransfer.getData('text/plain');
   if(!id||!agendaRowsById[id])return;
   openRescheduleConfirm(id,slot.dataset.gradeSlotOn,slot.dataset.gradeSlotTime);
  });
  section.addEventListener('mousedown',event=>{
   const handle=event.target.closest('[data-grade-resize]');
   if(!handle)return;
   event.preventDefault();event.stopPropagation();
   const id=handle.dataset.gradeResize,row=agendaRowsById[id],btn=handle.closest('.grade-event');
   if(!row||!btn)return;
   const G=globalThis.GeaneAgendaGrade;
   const startRow=G?G.slotIndex(row.time):null;
   if(startRow===null)return;
   const startSpan=G?G.eventSlotSpan(row):1;
   const startY=event.clientY;
   let currentSpan=startSpan;
   const onMove=move=>{
    const slotEl=btn.closest('.grade-day-col')?.querySelector('.grade-slot-open');
    const slotH=slotEl?Math.max(1,slotEl.getBoundingClientRect().height):28;
    const delta=Math.round((move.clientY-startY)/slotH);
    currentSpan=Math.max(1,Math.min(18-startRow,startSpan+delta));
    btn.dataset.gradeSpan=String(currentSpan);
   };
   const onUp=()=>{
    document.removeEventListener('mousemove',onMove);
    document.removeEventListener('mouseup',onUp);
    if(currentSpan!==startSpan){
     agendaSuppressClick=true;
     openResizeConfirm(id,currentSpan*30);
    }
   };
   document.addEventListener('mousemove',onMove);
   document.addEventListener('mouseup',onUp);
  });
  section.addEventListener('change',event=>{const agendaFilter=event.target.closest('[data-agenda-filter]');
  if(agendaFilter){agendaFilters[agendaFilter.dataset.agendaFilter]=agendaFilter.value;paintAgenda();return;}
  const agendaCheck=event.target.closest('[data-agenda-filter-check]');
  if(agendaCheck){agendaFilters[agendaCheck.dataset.agendaFilterCheck]=agendaCheck.checked;paintAgenda();return;}
  if(event.target.id==='routine-agenda-date'&&event.target.value){agendaOn=event.target.value;paintAgenda();$('routine-agenda-date')?.focus();}if(event.target.id==='routine-metrics-month'){metricsMonth=event.target.value;paintMetrics();$('routine-metrics-month')?.focus();}
  // ---- Frente C: filtros livres, personalização e rascunhos ----
  if(event.target.id==='metrics-from'||event.target.id==='metrics-to'){metricsFilters.from=$('metrics-from')?.value||'';metricsFilters.to=$('metrics-to')?.value||'';if(metricsFilters.from&&metricsFilters.to&&metricsFilters.from>metricsFilters.to){B.toast?.('A data inicial precisa ser anterior à data final.');return;}metricsMonth='';drill=null;paintMetrics();return;}
  if(event.target.id==='metrics-procedure'||event.target.id==='metrics-origin'||event.target.id==='metrics-payment'){metricsFilters.procedure=$('metrics-procedure')?.value||'';metricsFilters.origin=$('metrics-origin')?.value||'';metricsFilters.paymentMethod=$('metrics-payment')?.value||'';drill=null;paintMetrics();return;}
  if(event.target.id==='prefs-home-view'){prefs.homeView=event.target.value;savePrefs();B.toast?.('Página inicial salva.');return;}
  if(event.target.dataset.cardToggle!==undefined){const id=event.target.dataset.cardToggle;prefs.hiddenCards=event.target.checked?prefs.hiddenCards.filter(c=>c!==id):[...new Set([...prefs.hiddenCards,id])];savePrefs();paintMetrics();return;}
  if(event.target.dataset.draftText){const draft=prefs.drafts.find(d=>d.id===event.target.dataset.draftText);if(draft){draft.text=event.target.value;savePrefs();}return;}
 });
 }
 function scheduleRows(rows){
  return `<div class="routine-agenda-columns"><span>Horário</span><span>Paciente e atendimento</span><span>Situação</span></div><ul class="routine-agenda-list">${rows.map(row=>`<li><button type="button" class="routine-agenda-row" aria-label="${esc(row.time||'Sem horário')} · ${esc(row.patient)} · ${esc(row.title)} · ${esc(agendaStatus[row.status]||'A conferir')}" data-day-patient="${esc(row.personId)}" data-day-tab="appointments" data-appointment-id="${esc(row.id)}"><span>${esc(row.time||'Sem horário')}</span><span><strong>${esc(row.patient)}</strong><small>${esc(row.title)}</small></span><span class="routine-agenda-status routine-status" data-tone="${agendaTone[row.status]||'neutral'}">${esc(agendaStatus[row.status]||'A conferir')}</span></button></li>`).join('')}</ul>`;
 }
 function agendaFeedback(){return clinicalError?`<p class="day-empty" role="alert">${esc(clinicalError)}</p><button type="button" class="btn secondary" data-day-refresh>Tentar novamente</button>`:'<p class="day-empty" role="status">Consultando a agenda…</p>';}
 // Grade Clínica — agenda em grade de horários (09:00–18:00, blocos de
 // 30 min), como o protótipo: coluna de hoje em destaque, eventos com o
 // tom do status e "+ Agendar" nas horas livres. A visão Mês é uma grade
 // 7×6 com a contagem de itens por dia. Sem horário → faixa "Sem horário".
 let agendaRowsById={};
 function paintAgenda(){
  if(!agendaOn)agendaOn=dayKey();
  const G=globalThis.GeaneAgendaGrade;
  const write=B.canWrite?.()!==false;
  const host=$('routine-agenda');
  host.dataset.mode=agendaMode;
  const label=G?G.intervalLabel(agendaMode,agendaOn):agendaOn;
  agendaRowsById={};
  for(const row of clinical?.agenda||[])agendaRowsById[row.id]=row;
  const kpi=clinical?agendaKpis():null;
  // Cores por situação configuradas em Configurações → Agenda: aplicadas
  // como variáveis CSS no cartão (o CSS usa var() com o padrão de cada tom).
  const settingsColors=agendaSettings().statusColors||{};
  for(const tone of ['scheduled','confirmed','arrived','inprogress','done','toconfirm','blocked','personal','professional','vacation']){const color=settingsColors[tone];if(color)host.style.setProperty('--tone-'+tone+'-bg',color);else host.style.removeProperty('--tone-'+tone+'-bg');}
  const head=`<header class="routine-heading grade-agenda-head"><div><p class="eyebrow grade-agenda-eyebrow">EstetikHub · Grade Clínica</p><h1>Agenda</h1><p>Horários, intervalos e disponibilidade em um só calendário.</p></div><div class="grade-agenda-head-actions">${write?`<button type="button" class="btn primary grade-new-btn" data-agenda-new aria-haspopup="true" aria-expanded="${agendaMenu?'true':'false'}">${icon('plus')}<span>Novo</span>${icon('down')}</button>`:''}<button type="button" class="btn secondary" data-agenda-settings-link>${icon('settings')}Configurar agenda</button>${agendaMenu?agendaNewMenu():''}</div></header>`;
  const kpis=kpi?`<div class="grade-kpis" role="group" aria-label="Indicadores do período"><div class="grade-kpi"><strong>${kpi.total}</strong><span>Atendimentos</span><small>${kpi.days===1?'no dia':`em ${kpi.days} dias`}</small></div><div class="grade-kpi"><strong>${kpi.confirmed}</strong><span>Confirmados</span></div><div class="grade-kpi"><strong>${kpi.toConfirm}</strong><span>A confirmar</span></div><div class="grade-kpi"><strong>${kpi.free}</strong><span>Horários livres</span><small>blocos de 30 min</small></div></div>`:'';
  const controls=`<div class="routine-agenda-controls"><div class="routine-agenda-date"><button type="button" class="btn secondary grade-agenda-arrow" data-agenda-step="-1" aria-label="Período anterior">‹</button><strong class="grade-agenda-interval">${esc(label)}</strong><input type="date" id="routine-agenda-date" aria-label="Data da agenda" value="${esc(agendaOn)}"><button type="button" class="btn secondary grade-agenda-arrow" data-agenda-step="1" aria-label="Próximo período">›</button><button type="button" class="btn secondary" data-agenda-step="today">Hoje</button></div><div class="routine-segments" role="group" aria-label="Visualização da agenda"><button type="button" data-agenda-mode="day" aria-pressed="${agendaMode==='day'}">Dia</button><button type="button" data-agenda-mode="week" aria-pressed="${agendaMode==='week'}">Semana</button><button type="button" data-agenda-mode="month" aria-pressed="${agendaMode==='month'}">Mês</button><button type="button" data-agenda-mode="list" aria-pressed="${agendaMode==='list'}">Lista</button></div><button type="button" class="btn secondary" data-agenda-filters aria-expanded="${agendaFiltersOpen?'true':'false'}">${icon('search')}Filtros</button></div>${agendaFiltersOpen?agendaFiltersPanel():''}`;
  let body='';
  if(!clinical)body=agendaFeedback();
  else if(agendaMode==='month')body=monthGrid();
  else if(agendaMode==='list')body=listView();
  else body=timeGrid();
  host.innerHTML=head+kpis+`<section class="grade-agenda-card" aria-label="Grade da agenda">${controls}${body}</section>${write?`<div class="grade-fab-wrap"><button type="button" class="grade-fab" data-agenda-new aria-haspopup="true" aria-expanded="${agendaMenu?'true':'false'}" aria-label="Novo na agenda">${icon('plus')}</button>${agendaMenu?agendaNewMenu():''}</div>`:''}${clinical?agendaWaitlist():''}<div class="grade-slot-modal hidden" id="grade-slot-modal" role="dialog" aria-modal="true" aria-labelledby="grade-slot-title"></div>`;
 }
 function agendaNewMenu(){
  const on=agendaMenu?.on||agendaOn,time=agendaMenu?.time||'';
  const item=(kind,label,icn)=>`<button type="button" role="menuitem" class="grade-new-item" data-agenda-new-kind="${kind}" data-agenda-new-on="${esc(on)}" data-agenda-new-time="${esc(time)}">${icon(icn)}<span>${label}</span></button>`;
  return `<div class="grade-new-menu" role="menu" aria-label="Novo na agenda">${item('appointment','Novo atendimento','calendar')}${item('block','Bloquear horário','shield')}${item('personal','Compromisso pessoal','home')}${item('professional','Compromisso profissional','users')}${item('vacation','Férias ou ausência','leaf')}</div>`;
 }
 function agendaFiltersPanel(){
  const professionals=[...new Set(agendaRows().map(row=>row.professional).filter(Boolean))];
  const option=(value,label,current)=>`<option value="${esc(value)}"${String(current)===String(value)?' selected':''}>${label}</option>`;
  return `<div class="grade-filters" role="group" aria-label="Filtros da agenda">
   <label>Profissional<select data-agenda-filter="professional"><option value="">Todas</option>${professionals.map(p=>option(p,p,agendaFilters.professional)).join('')}</select></label>
   <label>Tipo<select data-agenda-filter="kind">${[['all','Todos os tipos'],['appointment','Atendimento'],['block','Bloqueio'],['personal','Pessoal'],['professional','Profissional'],['vacation','Férias / Ausência']].map(([v,l])=>option(v,l,agendaFilters.kind)).join('')}</select></label>
   <label>Situação<select data-agenda-filter="status">${[['all','Todas as situações'],['scheduled','Agendado'],['confirmed','Confirmado'],['arrived','Paciente chegou'],['in_progress','Em atendimento'],['completed','Concluído'],['cancelled','Cancelado'],['no_show','Não compareceu']].map(([v,l])=>option(v,l,agendaFilters.status)).join('')}</select></label>
   <label>Procedimento<input type="search" data-agenda-filter="procedure" value="${esc(agendaFilters.procedure)}" placeholder="Ex.: Botox"></label>
   <label>Paciente<input type="search" data-agenda-filter="patient" value="${esc(agendaFilters.patient)}" placeholder="Nome da paciente"></label>
   <label class="grade-filter-check"><input type="checkbox" data-agenda-filter-check="showCancelled"${agendaFilters.showCancelled?' checked':''}> Mostrar cancelados</label>
   <label class="grade-filter-check"><input type="checkbox" data-agenda-filter-check="showPersonal"${agendaFilters.showPersonal?' checked':''}> Compromissos pessoais</label>
   <label class="grade-filter-check"><input type="checkbox" data-agenda-filter-check="showProfessional"${agendaFilters.showProfessional?' checked':''}> Compromissos profissionais</label>
   <label class="grade-filter-check"><input type="checkbox" data-agenda-filter-check="showBlocks"${agendaFilters.showBlocks?' checked':''}> Bloqueios</label>
   <button type="button" class="btn secondary" data-agenda-filters-clear>Limpar filtros</button>
   <div class="grade-filters-foot"><button type="button" class="btn secondary" data-agenda-settings-link>${icon('settings')}Configurar agenda</button></div>
  </div>`;
 }
 function agendaWaitlist(){
  const list=clinical?.waitlist||[];
  return `<section class="grade-waitlist" aria-label="Lista de espera"><header><h3>Lista de espera</h3><button type="button" class="btn secondary" data-agenda-waitlist-add>${icon('plus')}Adicionar</button></header>${list.length?`<ul>${list.map(item=>`<li><div><strong>${esc(item.patient)}</strong><span>${esc(item.procedure||'Procedimento a combinar')}${item.preferredTime?` · prefere ${esc(item.preferredTime)}`:''}${item.preferredOn?` · ${esc(item.preferredOn)}`:''}</span></div><div class="grade-waitlist-actions"><button type="button" class="btn secondary" data-agenda-waitlist-book="${esc(item.id)}">Agendar</button><button type="button" class="rel-link" data-agenda-waitlist-remove="${esc(item.id)}" aria-label="Remover ${esc(item.patient)} da lista de espera">Remover</button></div></li>`).join('')}</ul>`:'<p class="day-empty">Nenhuma paciente na lista de espera.</p>'}</section>`;
 }
 function timeGrid(){
  const G=globalThis.GeaneAgendaGrade;
  const first=agendaMode==='week'?(G?G.weekFirstDay(agendaOn):agendaOn):agendaOn;
  const days=agendaMode==='week'?Array.from({length:7},(_,index)=>G?G.changeDay(first,index):first):[agendaOn];
  const rows=agendaExpandDays(agendaVisibleRows(),days);
  const today=dayKey();
  const weekdays=['dom','seg','ter','qua','qui','sex','sáb'];
  const settings=agendaSettings();
  const headCells=days.map(on=>{const date=new Date(on+'T12:00:00Z'),isToday=on===today;const allDay=rows.filter(row=>row.on===on&&row.allDay);const holiday=settings.holidays.includes(on);return `<div class="grade-day-head${isToday?' grade-today-col':''}"><span class="grade-day-num">${date.getUTCDate()}</span><span class="grade-day-initial">${weekdays[date.getUTCDay()][0]}</span><span class="grade-day-week">${weekdays[date.getUTCDay()]}</span>${isToday?'<span class="grade-today-seal">Hoje</span>':''}${holiday?'<span class="grade-holiday-seal">Feriado</span>':''}${allDay.map(row=>`<button type="button" class="grade-allday-chip" data-grade-tone="${G.eventTone(row)}" data-grade-slot="${esc(row.id)}">${icon('calendar')}<span>${esc(row.title)}</span>${row.endOn&&row.endOn!==on?`<span>até ${esc(row.endOn)}</span>`:''}</button>`).join('')}</div>`;}).join('');
  const hourLabels=Array.from({length:9},(_,index)=>{const hour=9+index;return `<span class="grade-hour-label" data-hour="${hour}">${String(hour).padStart(2,'0')}:00</span>`;}).join('')+`<span class="grade-hour-label grade-hour-end" data-hour="18">18:00</span>`;
  const slotTime=index=>{const minutes=540+index*30;return String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');};
  const cols=days.map(on=>{
   const dayRows=rows.filter(row=>row.on===on);
   const isToday=on===today;
   const workingDay=settings.workingDays.includes(new Date(on+'T12:00:00Z').getUTCDay())&&!settings.holidays.includes(on);
   const timed=dayRows.filter(row=>!row.allDay&&G&&G.slotIndex(row.time)!==null);
   const slots=Array.from({length:18},(_,index)=>`<button type="button" class="grade-slot-open${workingDay?'':' grade-slot-off'}" data-grade-row="${index+1}" data-grade-slot-on="${on}" data-grade-slot-time="${slotTime(index)}" aria-label="Novo às ${slotTime(index)}"><span aria-hidden="true">+</span></button>`).join('');
   const events=timed.map(row=>{
    const start=G.slotIndex(row.time),span=G.eventSlotSpan(row),tone=G.eventTone(row);
    const end=G.agendaEventEnd?G.agendaEventEnd(row):null;
    const visit=G.visitTypeLabel?G.visitTypeLabel(row):'';
    const statusLabel=row.kind==='appointment'?(agendaStatus[row.status]||'A conferir'):G.eventToneLabel(row);
    const extra=(row.procedures||[]).length>1?` +${(row.procedures||[]).length-1}`:'';
    const lock=(row.kind==='block'||row.kind==='vacation')?icon('shield'):'';
    return `<button type="button" class="grade-event${span<=1?' grade-event-compact':''}${['cancelled','no_show','missed'].includes(row.status)?' grade-event-cancelled':''}" draggable="true" data-grade-tone="${tone}" data-grade-kind="${esc(row.kind||'appointment')}" data-grade-visit="${esc(G.visitTypeOf?G.visitTypeOf(row)||'':'')}" data-grade-row="${start+1}" data-grade-span="${span}" data-grade-slot="${esc(row.id)}" data-grade-event-id="${esc(row.id)}" aria-label="${esc(row.time||'Sem horário')} · ${esc(row.patient||row.title)} · ${esc(row.title)} · ${esc(statusLabel)}"><span class="grade-event-line"><strong>${esc(row.time||'')}</strong>${end?`<span class="grade-event-end">– ${esc(end)}</span>`:''}<span>${esc(row.patient||row.title)}</span></span><span class="grade-event-line grade-event-sub"><span>${esc(row.title)}${extra}</span><span>${lock}</span></span>${visit&&span>=3?`<span class="grade-event-visit">${esc(visit)}</span>`:''}<span class="grade-event-resize" data-grade-resize="${esc(row.id)}" title="Arrastar para mudar a duração" aria-hidden="true"></span></button>`;
   }).join('');
   return `<div class="grade-day-col${isToday?' grade-today-col':''}">${slots}${events}</div>`;
  }).join('');
  const untimedRows=days.flatMap(on=>rows.filter(row=>row.on===on&&!row.allDay&&(!G||G.slotIndex(row.time)===null)));
  const untimed=untimedRows.length?`<section class="grade-untimed"><h3>Sem horário</h3><ul>${untimedRows.map(row=>`<li><button type="button" class="grade-untimed-row" data-grade-slot="${esc(row.id)}"><strong>${esc(row.patient||row.title)}</strong><span>${esc(row.title)}</span></button></li>`).join('')}</ul></section>`:'';
  return `<div class="grade-grid-scroll"><div class="grade-grid" data-grade-days="${days.length}"><div class="grade-grid-head"><span class="grade-grid-corner">Horário</span>${headCells}</div><div class="grade-grid-body"><div class="grade-time-gutter">${hourLabels}</div>${cols}</div></div></div><footer class="grade-agenda-legend"><span class="grade-legend-pill" data-grade-tone="confirmed">Confirmado</span><span class="grade-legend-pill" data-grade-tone="scheduled">Agendado</span><span class="grade-legend-pill" data-grade-tone="toconfirm">A confirmar</span><span class="grade-legend-pill" data-grade-tone="arrived">Paciente chegou</span><span class="grade-legend-pill" data-grade-tone="inprogress">Em atendimento</span><span class="grade-legend-pill" data-grade-tone="done">Concluído</span><span class="grade-legend-pill" data-grade-tone="personal">Pessoal</span><span class="grade-legend-pill" data-grade-tone="professional">Profissional</span><span class="grade-legend-pill" data-grade-tone="vacation">Férias / Ausência</span><span class="grade-legend-pill" data-grade-tone="blocked">Bloqueado</span></footer>${untimed}`;
 }
 function monthGrid(){
  const G=globalThis.GeaneAgendaGrade;
  const [year,month]=agendaOn.split('-').map(Number);
  const cells=G?G.monthCells(year,month):[];
  const rows=agendaExpandDays(agendaVisibleRows(),cells.map(cell=>cell.date));
  const today=dayKey();
  return `<div class="grade-month-grid" role="grid">${['seg','ter','qua','qui','sex','sáb','dom'].map(day=>`<span class="grade-month-weekday">${day}</span>`).join('')}${cells.map(cell=>{const dayRows=rows.filter(row=>row.on===cell.date),count=dayRows.length,date=new Date(cell.date+'T12:00:00Z');const titles=dayRows.slice(0,2).map(row=>`<span class="grade-month-title">${esc(row.time?row.time+' ':'')}${esc(row.patient||row.title)}</span>`).join('');return `<button type="button" class="grade-month-cell${cell.inMonth?'':' grade-month-out'}${cell.date===today?' grade-today-col':''}" data-agenda-month-day="${cell.date}"><span class="grade-month-num">${date.getUTCDate()}</span>${count?`<span class="grade-month-count">${count} ${count===1?'item':'itens'}</span>`:''}${titles}</button>`;}).join('')}</div>`;
 }
 function listView(){
  const G=globalThis.GeaneAgendaGrade;
  const rows=agendaExpandDays(agendaVisibleRows(),agendaPeriodDays()).sort((a,b)=>a.on.localeCompare(b.on)||(a.time||'99').localeCompare(b.time||'99'));
  if(!rows.length)return '<p class="day-empty">Nenhum item neste período com os filtros atuais.</p>';
  return `<ul class="grade-list">${rows.map(row=>{const tone=G?G.eventTone(row):'scheduled',label=row.kind==='appointment'?(agendaStatus[row.status]||'A conferir'):G.eventToneLabel(row);return `<li><button type="button" class="grade-list-row" data-grade-slot="${esc(row.id)}"><span class="grade-list-date">${esc(G?G.intervalLabel('day',row.on):row.on)}</span><span class="grade-list-time">${esc(row.time||'Dia todo')}</span><span class="grade-list-main"><strong>${esc(row.patient||row.title)}</strong><small>${esc(row.title)}</small></span><span class="grade-event-seal" data-grade-tone="${tone}" aria-label="${esc(label)}"></span></button></li>`;}).join('')}</ul>`;
 }
 function agendaRefresh(){return loadClinical(true).then(()=>{if(active&&screen==='agenda')paintAgenda();}).catch(()=>{if(active&&screen==='agenda')paintAgenda();});}
 function closeAgendaMenu(){agendaMenu=null;document.querySelectorAll('.grade-new-menu').forEach(el=>el.remove());}
 function openSlotModal(rowId){
  closeAgendaMenu();
  const modal=$('grade-slot-modal'),row=agendaRowsById[rowId];
  if(!modal||!row)return;
  const G=globalThis.GeaneAgendaGrade;
  const tone=G?G.eventTone(row):'scheduled';
  const label=row.kind==='appointment'?(agendaStatus[row.status]||'A conferir'):G.eventToneLabel(row);
  const dateLabel=G?G.intervalLabel('day',row.on):row.on;
  const end=G.agendaEventEnd?G.agendaEventEnd(row):null;
  const visit=G.visitTypeLabel?G.visitTypeLabel(row):'';
  const isAppointment=row.kind==='appointment';
  const patient=(clinical?.patients||[]).find(p=>p.id===row.personId);
  const phone=patient?.phone||'';
  const whats=phone&&G.whatsappLink?G.whatsappLink(phone,`Olá, ${row.patient}! Confirmando seu atendimento de ${dateLabel}${row.time?` às ${row.time}`:''} — ${row.title}.`):null;
  const history=(row.history||[]).slice(-3);
  const action=(id,icn,text,cls)=>`<button type="button" class="btn ${cls||'secondary'}" data-agenda-action="${id}" data-agenda-id="${esc(row.id)}">${icon(icn)}${text}</button>`;
  const actions=isAppointment?[
   row.status==='scheduled'?action('confirm','check','Confirmar','primary'):'',
   row.status==='confirmed'?action('arrived','users','Paciente chegou'):'',
   ['confirmed','arrived'].includes(row.status)?action('start','file','Iniciar atendimento','primary'):'',
   action('edit','reset','Editar'),
   action('reschedule','calendar','Reagendar'),
   action('cancel','close','Cancelar'),
   row.status!=='no_show'?action('noshow','warning','Não compareceu'):'',
   whats?`<a class="btn secondary" href="${esc(whats)}" target="_blank" rel="noopener">${icon('whatsapp')}WhatsApp</a>`:'',
   action('documents','archive','Documentos'),
   action('finance','chart','Financeiro'),
   action('chart','home','Ver ficha','primary'),
  ].filter(Boolean).join(''):[action('edit','reset','Editar'),action('cancel','close','Cancelar')].join('');
  modal.innerHTML=`<div class="grade-modal-backdrop" data-grade-slot-close></div><div class="grade-modal grade-modal-wide" role="document"><p class="eyebrow grade-modal-eyebrow">${esc(dateLabel)}</p><h2 id="grade-slot-title">${esc(row.patient||row.title)}</h2><p class="grade-modal-line">${row.allDay?'Dia todo':esc(row.time||'Sem horário')}${end?` – ${esc(end)}`:''} · ${esc(row.title)}</p><p><span class="grade-event-seal" data-grade-tone="${tone}">${esc(label)}</span>${visit?` <span class="grade-event-seal grade-seal-soft">${esc(visit)}</span>`:''}${row.recurrenceId?` <span class="grade-event-seal grade-seal-soft">Recorrente</span>`:''}</p>${isAppointment?`<dl class="grade-detail-list">${(row.procedures||[]).length?`<div><dt>Procedimentos</dt><dd>${esc(row.procedures.join(', '))}</dd></div>`:''}${row.professional?`<div><dt>Profissional</dt><dd>${esc(row.professional)}</dd></div>`:''}${row.room?`<div><dt>Sala / recurso</dt><dd>${esc(row.room)}</dd></div>`:''}${phone?`<div><dt>Telefone</dt><dd>${esc(phone)}</dd></div>`:''}${patient?`<div><dt>Financeiro</dt><dd>${patient.total_spent_calculated?'Total já investido: '+money(patient.total_spent_calculated):'Sem valores registrados'}</dd></div>`:''}</dl>`:''}${row.location?`<p class="grade-modal-line">Local: ${esc(row.location)}</p>`:''}${row.notes?`<p class="grade-modal-line">Observações: ${esc(row.notes)}</p>`:''}${history.length?`<details class="grade-history"><summary>Histórico de reagendamentos (${history.length})</summary><ul>${history.map(h=>`<li>${esc(h.note||'Alteração')}${h.from?` — de ${esc(h.from.on)} ${esc(h.from.time||'')} para ${esc(h.to?.on||'')} ${esc(h.to?.time||'')}`:''}</li>`).join('')}</ul></details>`:''}<div class="grade-modal-actions">${actions}<button type="button" class="btn secondary" data-grade-slot-close>Fechar</button></div></div>`;
  modal.classList.remove('hidden');
  modal.querySelector('.grade-modal-actions .btn.primary')?.focus();
 }
 function closeSlotModal(){const modal=$('grade-slot-modal');if(!modal)return;modal.classList.add('hidden');modal.innerHTML='';agendaFormCtx=null;}
 async function agendaAction(action,id){
  const row=agendaRowsById[id];
  if(!row)return;
  if(action==='edit'||action==='reschedule'){openEventForm(row.kind,{on:row.on,time:row.time||''},row);return;}
  if(action==='cancel'){openCancelForm(id,false);return;}
  if(action==='noshow'){openCancelForm(id,true);return;}
  if(action==='documents'){closeSlotModal();window.dispatchEvent(new CustomEvent('geane:open-patient',{detail:{personId:row.personId,tab:'documentos',appointmentId:id}}));return;}
  if(action==='finance'){closeSlotModal();window.dispatchEvent(new CustomEvent('geane:open-patient',{detail:{personId:row.personId,tab:'financeiro',appointmentId:id}}));return;}
  if(action==='chart'){closeSlotModal();window.dispatchEvent(new CustomEvent('geane:open-patient',{detail:{personId:row.personId,tab:'visao-geral',appointmentId:id}}));return;}
  if(action==='start'){closeSlotModal();window.dispatchEvent(new CustomEvent('geane:open-patient',{detail:{personId:row.personId,tab:'prontuario',appointmentId:id}}));return;}
  const statusMap={confirm:'confirmed',arrived:'arrived'};
  if(statusMap[action]){
   try{await B.api('agenda-event-status',{id,status:statusMap[action]});closeSlotModal();await agendaRefresh();B.toast?.(action==='confirm'?'Atendimento confirmado.':'Chegada registrada.');}
   catch(error){B.toast?.(error.message||'Não foi possível atualizar.');}
  }
 }
 function openEventForm(kind,preset={},existing=null){
  closeAgendaMenu();
  const modal=$('grade-slot-modal');
  if(!modal||B.canWrite?.()===false)return;
  const G=globalThis.GeaneAgendaGrade;
  const settings=agendaSettings();
  const row=existing||null;
  const on=preset.on||row?.on||agendaOn;
  const time=preset.time||row?.time||'09:00';
  const isAppointment=kind==='appointment';
  const patients=[...(clinical?.patients||[])].filter(p=>!p.archived).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
  const catalog=(clinical?.procedure_catalog||[]).map(item=>item.label||item.name).filter(Boolean);
  const procedures=row?.procedures||[];
  const title=isAppointment?(row?.title||procedures[0]||''):(row?.title||'');
  const duration=row?.durationMinutes||settings.defaultDuration||60;
  const end=G.endTime?G.endTime(time,duration):null;
  const field=(label,control)=>`<label class="grade-field">${label}${control}</label>`;
  const input=(name,value,attrs)=>`<input name="${name}" value="${esc(value??'')}" ${attrs||''}>`;
  const select=(name,options,current)=>`<select name="${name}">${options.map(([v,l])=>`<option value="${esc(v)}"${String(v)===String(current)?' selected':''}>${esc(l)}</option>`).join('')}</select>`;
  const formFields=isAppointment?`
   ${`<div class="grade-field"><span>Paciente *</span><select name="personId" id="grade-form-patient">${patients.map(p=>`<option value="${esc(p.id)}"${row?.personId===p.id?' selected':''}>${esc(p.name)}${p.phone?` · ${esc(p.phone)}`:''}</option>`).join('')}</select><label class="grade-check"><input type="checkbox" id="grade-form-new-patient"> Nova paciente (cadastro rápido, sem sair da Agenda)</label><span id="grade-form-new-fields" hidden>${input('newName','','placeholder="Nome da nova paciente" maxlength="120"')} ${input('newPhone','','placeholder="Telefone (opcional)" maxlength="20"')}</span></div>`}
   ${row?`<input type="hidden" name="status" value="${esc(row.status)}">`:''}
   <div id="grade-form-planning" class="grade-planning">${agendaPatientPlanning(row?.personId||patients[0]?.id)}</div>
   ${field('Tipo de atendimento',`<span class="grade-radios">${[['first','Primeira consulta'],['return','Retorno'],['patient','Paciente']].map(([v,l])=>`<label><input type="radio" name="visitType" value="${v}"${(row?.visitType||'patient')===v?' checked':''}> ${l}</label>`).join('')}</span><span class="grade-form-note">Sem marcar nada, é paciente que já faz tratamento.</span>`)}
   ${field('Procedimentos',catalog.length?`<span class="grade-checks">${catalog.map(name=>`<label><input type="checkbox" name="procedures" value="${esc(name)}"${procedures.includes(name)?' checked':''}> ${esc(name)}</label>`).join('')}</span>`:'<span class="grade-form-note">Catálogo indisponível.</span>')}
   ${field('Título do atendimento',input('title',title,'maxlength="200"'))}
  `:`
   ${field('Título *',input('title',title,'required maxlength="200" placeholder="Ex.: Almoço, Reunião de equipe, Férias"'))}
   ${kind==='vacation'?field('Fim *',input('endOn',row?.endOn||on,'type="date" required')):''}
   ${kind==='personal'||kind==='professional'?field('Local',input('location',row?.location||'','maxlength="200"')):''}
  `;
  const common=`
   ${field('Data *',input('on',on,'type="date" required'))}
   ${kind!=='vacation'?field('Horário inicial *',input('time',time,'type="time" required')):''}
   ${kind!=='vacation'?`<div class="grade-form-row">${field('Duração prevista',select('durationMinutes',[['30','30 min'],['45','45 min'],['60','1 hora'],['90','1h30'],['120','2 horas'],['150','2h30'],['180','3 horas']],String(duration)))}<p class="grade-form-end">Término previsto: <strong data-agenda-end-preview>${end||'—'}</strong></p></div>`:''}
   ${field('Profissional',select('professional',settings.professionals.map(p=>[p,p]),row?.professional||settings.professionals[0]))}
   ${field('Sala / recurso',select('room',[['','—'],...settings.rooms.map(r=>[r,r])],row?.room||''))}
   ${field('Observações',`<textarea name="notes" rows="2" maxlength="2000">${esc(row?.notes||'')}</textarea>`)}
  `;
  const extras=kind==='block'?`<label class="grade-check"><input type="checkbox" name="blocksAvailability" checked> Bloqueia a disponibilidade neste horário</label>`
   :kind==='personal'?`<label class="grade-check"><input type="checkbox" name="private" checked> Compromisso privado — sem autorização, aparece só como "Indisponível"</label><label class="grade-check"><input type="checkbox" name="blocksAvailability" checked> Bloqueia a disponibilidade neste horário</label>`
   :kind==='professional'?`<label class="grade-check"><input type="checkbox" name="blocksAvailability" checked> Bloqueia a disponibilidade neste horário</label>`
   :'';
  const recurrence=(!isAppointment&&kind!=='vacation')?`<fieldset class="grade-fieldset"><legend>Recorrência</legend>${field('Frequência',select('recurrenceFrequency',[['','Não se repete'],['daily','Diária'],['weekly','Semanal'],['biweekly','Quinzenal'],['monthly','Mensal'],['yearly','Anual'],['custom','Personalizada (dias da semana)']],''))}<span class="grade-checks" data-agenda-weekdays hidden>${['dom','seg','ter','qua','qui','sex','sáb'].map((d,i)=>`<label><input type="checkbox" name="weekdays" value="${i}"> ${d}</label>`).join('')}</span><div class="grade-form-row">${field('Até',input('recurrenceEndOn','','type="date"'))}${field('ou repetições',input('recurrenceCount','','type="number" min="2" max="366" placeholder="Ex.: 12"'))}</div></fieldset>`:'';
  const confirm=isAppointment?`<fieldset class="grade-fieldset"><legend>Confirmação e lembrete</legend><label class="grade-check"><input type="checkbox" name="confirmNow"> Confirmar atendimento ao salvar</label><p class="grade-form-note">O lembrete segue a rotina de confirmação da clínica; nada é enviado automaticamente ao salvar.</p></fieldset>`:'';
  const titles={appointment:'Novo atendimento',block:'Bloquear horário',personal:'Compromisso pessoal',professional:'Compromisso profissional',vacation:'Férias ou ausência'};
  modal.innerHTML=`<div class="grade-modal-backdrop" data-grade-slot-close></div><div class="grade-modal grade-modal-wide" role="document"><p class="eyebrow grade-modal-eyebrow">${esc(G?G.intervalLabel('day',on):on)}</p><h2 id="grade-slot-title">${row?'Editar — ':''}${esc(titles[kind]||'Novo item')}</h2><form id="grade-event-form" data-agenda-kind="${kind}" data-agenda-existing="${esc(row?.id||'')}"><div class="grade-form-body">${formFields}${common}${extras}${recurrence}${confirm}<p class="grade-form-conflict hidden" id="grade-form-conflict" role="alert"></p><label class="grade-check hidden" id="grade-form-allow-wrap"><input type="checkbox" name="allowOverlap"> Salvar mesmo assim (encaixe autorizado pela clínica)</label></div><footer class="grade-modal-actions"><button type="submit" class="btn primary">Salvar</button><button type="button" class="btn secondary" data-grade-slot-close>Cancelar</button></footer></form></div>`;
  modal.classList.remove('hidden');
  const form=$('grade-event-form');
  agendaFormCtx={kind,existingId:row?.id||null};
  form.addEventListener('change',event=>{
   if(event.target.name==='personId'){const box=$('grade-form-planning');if(box)box.innerHTML=agendaPatientPlanning(event.target.value);}
   if(event.target.name==='time'||event.target.name==='durationMinutes'){const endEl=form.querySelector('[data-agenda-end-preview]');if(endEl&&G.endTime){const endV=G.endTime(form.elements.time?.value,Number(form.elements.durationMinutes?.value||60));endEl.textContent=endV||'—';}}
   if(event.target.name==='recurrenceFrequency'){const box=form.querySelector('[data-agenda-weekdays]');if(box)box.hidden=!['weekly','biweekly','custom'].includes(event.target.value);}
   if(event.target.id==='grade-form-new-patient'){const box=$('grade-form-new-fields');if(box)box.hidden=!event.target.checked;const sel=$('grade-form-patient');if(sel)sel.disabled=event.target.checked;const plan=$('grade-form-planning');if(plan)plan.innerHTML=event.target.checked?'<p class="grade-form-note">Cadastro rápido: a paciente será criada ao salvar o atendimento.</p>':agendaPatientPlanning(sel?.value);}
  });
  form.addEventListener('input',event=>{
   if(event.target.name==='procedures'){const checked=[...form.querySelectorAll('input[name="procedures"]:checked')].map(n=>n.value);const titleEl=form.elements.title;if(titleEl&&checked.length)titleEl.value=checked[0]+(checked.length>1?` +${checked.length-1}`:'');}
  });
  form.onsubmit=async event=>{event.preventDefault();await submitAgendaForm(form);};
  form.querySelector('[name="personId"],[name="title"],[name="on"],[name="time"]')?.focus();
 }
 async function submitAgendaForm(form){
  const kind=form.dataset.agendaKind,existingId=form.dataset.agendaExisting||null;
  const values=new FormData(form);
  const allowOverlap=form.elements.allowOverlap?.checked===true;
  const submitBtn=form.querySelector('button[type=submit]');
  const conflictEl=$('grade-form-conflict'),allowWrap=$('grade-form-allow-wrap');
  const showConflict=message=>{if(conflictEl){conflictEl.textContent=message;conflictEl.classList.remove('hidden');}if(allowWrap)allowWrap.classList.remove('hidden');};
  try{
   submitBtn.disabled=true;
   if(kind==='appointment'){
    let personId=values.get('personId');
    if(form.querySelector('#grade-form-new-patient')?.checked){
     const name=String(values.get('newName')||'').trim();
     if(!name){B.toast?.('Informe o nome da nova paciente.');return;}
     const record=await B.api('create',{cells:['Agendados',name,String(values.get('newPhone')||''),'Cadastro rápido pela Agenda.','',''],crmStage:'scheduled'});
     personId=record.person_id||record.id;
     await loadClinical(true);
    }
    const procedures=[...form.querySelectorAll('input[name="procedures"]:checked')].map(n=>n.value);
    const status=form.elements.confirmNow?.checked?'confirmed':(values.get('status')||'scheduled');
    const payload={id:existingId||undefined,title:String(values.get('title')||procedures[0]||'Atendimento').trim(),scheduledOn:values.get('on'),scheduledTime:values.get('time'),status,notes:String(values.get('notes')||''),durationMinutes:Number(values.get('durationMinutes')||60),visitType:values.get('visitType')||'patient',procedures,professional:values.get('professional')||'',room:values.get('room')||''};
    await B.api('agenda-appointment-save',{requestId:agendaRequestId(),personId,appointment:payload});
    B.toast?.('Atendimento agendado. Agendar não cria venda nem consome saldo.');
   }else{
    const weekdays=[...form.querySelectorAll('input[name="weekdays"]:checked')].map(n=>Number(n.value));
    const frequency=values.get('recurrenceFrequency')||'';
    const recurrence=frequency?{frequency,weekdays:weekdays.length?weekdays:null,endOn:values.get('recurrenceEndOn')||null,count:values.get('recurrenceCount')?Number(values.get('recurrenceCount')):null}:null;
    const payload={id:existingId||undefined,kind,on:values.get('on'),endOn:kind==='vacation'?values.get('endOn'):null,time:kind==='vacation'?null:values.get('time'),durationMinutes:kind==='vacation'?null:Number(values.get('durationMinutes')||60),title:String(values.get('title')||'').trim(),professional:values.get('professional')||'',room:values.get('room')||'',location:String(values.get('location')||''),notes:String(values.get('notes')||''),private:form.elements.private?.checked===true,blocksAvailability:form.elements.blocksAvailability?.checked!==false,recurrence};
    await B.api('agenda-event-save',{requestId:agendaRequestId(),event:payload,allowOverlap});
    B.toast?.('Evento salvo na agenda.');
   }
   closeSlotModal();
   await agendaRefresh();
  }catch(error){
   if(/Conflito de horário/.test(error.message||'')){showConflict(error.message+' Confira antes de confirmar — nada foi cancelado automaticamente.');}
   else B.toast?.(error.message||'Não foi possível salvar.');
  }finally{submitBtn.disabled=false;}
 }
 function openCancelForm(rowId,noShow){
  const modal=$('grade-slot-modal'),row=agendaRowsById[rowId];
  if(!modal||!row)return;
  const G=globalThis.GeaneAgendaGrade;
  modal.innerHTML=`<div class="grade-modal-backdrop" data-grade-slot-close></div><div class="grade-modal" role="document"><p class="eyebrow grade-modal-eyebrow">${esc(G?G.intervalLabel('day',row.on):row.on)}</p><h2 id="grade-slot-title">${noShow?'Não compareceu':'Cancelar atendimento'}</h2><p class="grade-modal-line">${esc(row.time||'Dia todo')} · ${esc(row.patient||row.title)} · ${esc(row.title)}</p><form id="grade-cancel-form"><div class="grade-form-body"><label class="grade-field">Motivo *<textarea name="reason" rows="2" required maxlength="500" placeholder="Ex.: paciente pediu para remarcar"></textarea></label><label class="grade-check"><input type="checkbox" name="noShow"${noShow?' checked':''}> A paciente não compareceu (sem aviso)</label><p class="grade-form-note">Cancelar não apaga a contratação nem consome sessões. O horário liberado pode ir para a lista de espera.</p><p class="grade-form-result hidden" id="grade-cancel-result" role="status"></p></div><footer class="grade-modal-actions"><button type="submit" class="btn primary">Confirmar</button><button type="button" class="btn secondary" data-grade-slot-close>Voltar</button></footer></form></div>`;
  modal.classList.remove('hidden');
  const form=$('grade-cancel-form');
  form.onsubmit=async event=>{
   event.preventDefault();
   const values=new FormData(form);
   const isNoShow=values.get('noShow')==='on';
   try{
    const result=await B.api('agenda-event-cancel',{requestId:agendaRequestId(),id:rowId,reason:String(values.get('reason')||''),noShow:isNoShow});
    const suggestions=result?.result?.suggestions||[];
    if(suggestions.length){
     const el=$('grade-cancel-result');
     if(el){el.innerHTML=`Horário liberado — lista de espera: ${suggestions.map(s=>esc(s.patient+' · '+(s.procedure||''))).join('; ')}`;el.classList.remove('hidden');}
     B.toast?.('Cancelado. Há pacientes na lista de espera para este horário.');
     await agendaRefresh();
     setTimeout(()=>closeSlotModal(),2500);
    }else{
     closeSlotModal();
     await agendaRefresh();
     B.toast?.(isNoShow?'Registrado como não comparecimento.':'Atendimento cancelado.');
    }
   }catch(error){B.toast?.(error.message||'Não foi possível cancelar.');}
  };
  form.querySelector('[name="reason"]')?.focus();
 }
 function openRescheduleConfirm(rowId,newOn,newTime){
  const modal=$('grade-slot-modal'),row=agendaRowsById[rowId];
  if(!modal||!row)return;
  const G=globalThis.GeaneAgendaGrade;
  const oldLabel=`${G?G.intervalLabel('day',row.on):row.on}${row.time?` às ${row.time}`:''}`;
  const newLabel=`${G?G.intervalLabel('day',newOn):newOn}${newTime?` às ${newTime}`:''}`;
  const scopeField=row.recurrenceId?`<label class="grade-field">Aplicar a<select name="scope"><option value="single">Só este evento</option><option value="following">Este e os próximos</option><option value="series">Toda a série</option></select></label>`:'';
  modal.innerHTML=`<div class="grade-modal-backdrop" data-grade-slot-close></div><div class="grade-modal" role="document"><p class="eyebrow grade-modal-eyebrow">Reagendar</p><h2 id="grade-slot-title">${esc(row.patient||row.title)}</h2><p class="grade-modal-line">${esc(row.title)}</p><form id="grade-reschedule-form"><div class="grade-form-body"><p>De: <strong>${esc(oldLabel)}</strong></p><p>Para: <strong>${esc(newLabel)}</strong></p>${scopeField}<p class="grade-form-conflict hidden" id="grade-reschedule-conflict" role="alert"></p><label class="grade-check hidden" id="grade-reschedule-allow-wrap"><input type="checkbox" name="allowOverlap"> Mover mesmo assim (encaixe autorizado pela clínica)</label></div><footer class="grade-modal-actions"><button type="submit" class="btn primary">Confirmar reagendamento</button><button type="button" class="btn secondary" data-grade-slot-close>Manter como está</button></footer></form></div>`;
  modal.classList.remove('hidden');
  const form=$('grade-reschedule-form');
  form.onsubmit=async event=>{
   event.preventDefault();
   const values=new FormData(form);
   try{
    await B.api('agenda-event-reschedule',{requestId:agendaRequestId(),id:rowId,on:newOn,time:newTime,scope:values.get('scope')||'single',allowOverlap:values.get('allowOverlap')==='on'});
    closeSlotModal();
    await agendaRefresh();
    B.toast?.('Reagendado.');
   }catch(error){
    if(/Conflito de horário/.test(error.message||'')){const el=$('grade-reschedule-conflict');if(el){el.textContent=error.message;el.classList.remove('hidden');}const wrap=$('grade-reschedule-allow-wrap');if(wrap)wrap.classList.remove('hidden');}
    else B.toast?.(error.message||'Não foi possível reagendar.');
   }
  };
  form.querySelector('button[type=submit]')?.focus();
 }
 function openResizeConfirm(rowId,newDuration){
  const modal=$('grade-slot-modal'),row=agendaRowsById[rowId];
  if(!modal||!row)return;
  const oldDuration=row.durationMinutes||60;
  modal.innerHTML=`<div class="grade-modal-backdrop" data-grade-slot-close></div><div class="grade-modal" role="document"><p class="eyebrow grade-modal-eyebrow">Mudar a duração</p><h2 id="grade-slot-title">${esc(row.patient||row.title)}</h2><p class="grade-modal-line">${esc(row.title)}</p><form id="grade-resize-form"><div class="grade-form-body"><p>De: <strong>${oldDuration} min</strong></p><p>Para: <strong>${newDuration} min</strong></p></div><footer class="grade-modal-actions"><button type="submit" class="btn primary">Confirmar duração</button><button type="button" class="btn secondary" data-grade-slot-close>Manter como está</button></footer></form></div>`;
  modal.classList.remove('hidden');
  const form=$('grade-resize-form');
  form.onsubmit=async event=>{
   event.preventDefault();
   try{
    if(row.kind==='appointment'){
     await B.api('agenda-appointment-save',{requestId:agendaRequestId(),personId:row.personId,appointment:{id:row.id,title:row.title,scheduledOn:row.on,scheduledTime:row.time,status:row.status,durationMinutes:newDuration,visitType:row.visitType||'patient',procedures:row.procedures||[],professional:row.professional||'',room:row.room||''}});
    }else{
     await B.api('agenda-event-save',{requestId:agendaRequestId(),event:{...row,durationMinutes:newDuration},allowOverlap:true});
    }
    closeSlotModal();
    await agendaRefresh();
    B.toast?.('Duração atualizada.');
   }catch(error){B.toast?.(error.message||'Não foi possível mudar a duração.');}
  };
  form.querySelector('button[type=submit]')?.focus();
 }
 function openWaitlistForm(item=null){
  const modal=$('grade-slot-modal');
  if(!modal)return;
  const patients=[...(clinical?.patients||[])].filter(p=>!p.archived).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
  modal.innerHTML=`<div class="grade-modal-backdrop" data-grade-slot-close></div><div class="grade-modal" role="document"><p class="eyebrow grade-modal-eyebrow">Lista de espera</p><h2 id="grade-slot-title">${item?'Editar':'Adicionar à lista de espera'}</h2><form id="grade-waitlist-form"><div class="grade-form-body"><label class="grade-field">Paciente *<select name="patient">${patients.map(p=>`<option value="${esc(p.name)}" data-person-id="${esc(p.id)}"${item?.personId===p.id?' selected':''}>${esc(p.name)}</option>`).join('')}</select></label><label class="grade-field">Procedimento<input name="procedure" value="${esc(item?.procedure||'')}" maxlength="200" placeholder="Ex.: Botox"></label><label class="grade-field">Dia preferido<input name="preferredOn" type="date" value="${esc(item?.preferredOn||'')}"></label><label class="grade-field">Horário preferido<select name="preferredTime"><option value="">Sem preferência</option><option${item?.preferredTime==='manhã'?' selected':''}>manhã</option><option${item?.preferredTime==='tarde'?' selected':''}>tarde</option></select></label><label class="grade-field">Observações<textarea name="notes" rows="2" maxlength="500">${esc(item?.notes||'')}</textarea></label></div><footer class="grade-modal-actions"><button type="submit" class="btn primary">Salvar na lista</button><button type="button" class="btn secondary" data-grade-slot-close>Cancelar</button></footer></form></div>`;
  modal.classList.remove('hidden');
  const form=$('grade-waitlist-form');
  form.onsubmit=async event=>{
   event.preventDefault();
   const values=new FormData(form);
   const select=form.elements.patient;
   const personId=select?.selectedOptions?.[0]?.dataset?.personId||null;
   try{
    await B.api('agenda-waitlist-save',{id:item?.id,patient:values.get('patient'),personId,procedure:values.get('procedure'),preferredOn:values.get('preferredOn')||null,preferredTime:values.get('preferredTime')||null,notes:values.get('notes')});
    closeSlotModal();
    await agendaRefresh();
    B.toast?.('Adicionado à lista de espera.');
   }catch(error){B.toast?.(error.message||'Não foi possível salvar.');}
  };
 }
 const normalizedStatus=row=>String(row.data?.status||'').trim().toLowerCase();
 const amount=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value))?Number(value):null;
 function exactMoney(values){const parts=values.map(amount).filter(v=>v!==null).map(value=>{const [base,exponent='0']=String(value).toLowerCase().split('e'),[whole,fraction='']=base.split('.');let units=BigInt(whole+fraction),scale=fraction.length-Number(exponent);if(scale<0){units*=10n**BigInt(-scale);scale=0;}return {units,scale};});if(!parts.length)return 0;const scale=Math.max(...parts.map(p=>p.scale)),units=parts.reduce((n,p)=>n+p.units*10n**BigInt(scale-p.scale),0n);return Number(units)/10**scale;}
 const money=value=>value===null?'A confirmar':new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(value);
 function dayNumbers(){
  const today=dayKey(),rows=finance?.revenue||[],receipts=finance?.receipts||[];
  const legacy=rows.filter(row=>!row.data?.receiptPlan&&!row.archived&&!(row.quoted>0&&!row.sale&&!row.gross&&!row.net));
  const worklist=finance?.receivables,due=worklist?.filter(row=>row.status!=='received'&&row.dueOn===today)||[];
  const received=worklist?worklist.filter(row=>row.receivedOn===today).map(row=>row.receivedNet):
   [...receipts.filter(row=>row.receivedOn===today).map(row=>row.net),...legacy.filter(row=>row.date===today&&normalizedStatus(row)==='recebido').map(row=>row.net)];
  const patient=due.filter(row=>row.origin==='patient').map(row=>row.gross);
  const operator=due.filter(row=>row.origin==='acquirer').map(row=>row.expectedNet);
  const expenses=(finance?.expenses||[]).filter(row=>!row.archived&&row.date===today&&normalizedStatus(row)==='a pagar').map(row=>row.amount);
  const total=values=>values.length&&values.every(v=>amount(v)===null)?null:exactMoney(values);
  return {received:total(received),patient:total(patient),operator:total(operator),payable:total(expenses)};
 }
 // ---- Início no layout do painel de gestão (mockup aprovado pela Geane,
 // 10/12/2026): saudação, 4 cartões de indicadores, agenda de hoje +
 // "Precisa da sua atenção" lado a lado e resumo da gestão com abas de
 // período e gráfico de faturamento. Todos os números vêm dos dados
 // carregados (clinical/finance); nada é inventado.
 let mgmtPeriod='today';
 const MGMT_PERIODS=[['today','Hoje'],['week','7 dias'],['month30','30 dias'],['month','Este mês']];
 const addDays=(key,n)=>{const d=new Date(key+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
 const homeDateLabel=value=>{const text=new Intl.DateTimeFormat('pt-BR',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'America/Sao_Paulo'}).format(new Date(value+'T12:00:00Z'));return text.charAt(0).toUpperCase()+text.slice(1);};
 const shortWeekday=value=>new Intl.DateTimeFormat('pt-BR',{weekday:'short',timeZone:'America/Sao_Paulo'}).format(new Date(value+'T12:00:00Z')).replace('.','');
 function receivedInRange(from,to){
  if(!finance)return null;
  const list=finance.receivables||[];
  if(list.length)return exactMoney(list.filter(row=>row.receivedOn&&row.receivedOn>=from&&row.receivedOn<=to).map(row=>amount(row.receivedNet??row.net??row.gross)).filter(v=>v!==null));
  const recs=(finance.receipts||[]).filter(row=>row.receivedOn&&row.receivedOn>=from&&row.receivedOn<=to).map(row=>row.net);
  const legacy=(finance.revenue||[]).filter(row=>row.date>=from&&row.date<=to&&normalizedStatus(row)==='recebido').map(row=>row.net);
  return exactMoney([...recs,...legacy].map(amount).filter(v=>v!==null));
 }
 function mgmtNumbers(period){
  const today=dayKey();
  const [from,to]=period==='week'?[addDays(today,-6),today]:period==='month30'?[addDays(today,-29),today]:period==='month'?[today.slice(0,7)+'-01',today]:[today,today];
  const rows=(clinical?.agenda||[]).filter(row=>row.on>=from&&row.on<=to&&['scheduled','confirmed','completed','attended'].includes(row.status));
  const received=receivedInRange(from,to);
  const plans=(clinical?.patients||[]).reduce((n,p)=>n+(p.club_memberships||[]).filter(m=>!m.archived&&m.status!=='cancelled').length,0);
  const leads=clinical?.counts?.patient_types?.lead??(clinical?.patients||[]).filter(p=>!p.archived&&p.is_patient===false).length;
  return {appointments:rows.length,received,ticket:received===null||!rows.length?null:received/rows.length,plans,leads};
 }
 function homeBadge(status){
  if(status==='completed'||status==='attended')return ['done','Concluído'];
  if(status==='confirmed')return ['doing','Em atendimento'];
  return ['todo','Agendado'];
 }
 function paintMgmt(){
  const host=$('eh-mgmt-panel');if(!host)return;
  if(!clinical){host.innerHTML='<header class="eh-mgmt-head"><h2>Resumo da gestão</h2></header><p class="day-empty">Consultando os dados…</p>';return;}
  const m=mgmtNumbers(mgmtPeriod);
  const today=dayKey();
  const week=Array.from({length:7},(_,i)=>{const d=addDays(today,-6+i);return {date:d,value:receivedInRange(d,d)};});
  const total=week.reduce((sum,row)=>sum+(row.value||0),0);
  const max=Math.max(1,...week.map(row=>row.value||0));
  const W=560,H=170,PL=8,PR=8,PT=24,PB=26;
  const x=i=>PL+i*(W-PL-PR)/6, y=v=>PT+(1-(v||0)/max)*(H-PT-PB);
  const points=week.map((row,i)=>x(i)+','+y(row.value).toFixed(1)).join(' ');
  const area=PL+','+(H-PB)+' '+points+' '+x(6)+','+(H-PB);
  const chart=finance?`<svg class="eh-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Faturamento dos últimos 7 dias: ${money(total)}"><defs><linearGradient id="eh-chart-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#D4AF72" stop-opacity=".34"/><stop offset=".6" stop-color="#D4AF72" stop-opacity=".10"/><stop offset="1" stop-color="#D4AF72" stop-opacity="0"/></linearGradient></defs>${week.map((row,i)=>`<line x1="${x(i)}" y1="${PT}" x2="${x(i)}" y2="${H-PB}" class="eh-chart-grid"/>`).join('')}<polygon points="${area}" class="eh-chart-area"/><polyline points="${points}" class="eh-chart-line" fill="none"/>${week.map((row,i)=>`${i===week.length-1?`<circle cx="${x(i)}" cy="${y(row.value)}" r="9" class="eh-chart-halo"/>`:''}<circle cx="${x(i)}" cy="${y(row.value)}" r="4.5" class="eh-chart-dot"/>`).join('')}${week.map((row,i)=>`<text x="${x(i)}" y="${H-8}" class="eh-chart-label" text-anchor="middle">${shortWeekday(row.date)}</text>`).join('')}${week.map((row,i)=>{if(!row.value)return '';const last=i===week.length-1,first=i===0;return `<text x="${last?x(i)-8:first?x(i)+8:x(i)}" y="${(y(row.value)-10).toFixed(1)}" class="eh-chart-value" text-anchor="${last?'end':first?'start':'middle'}">${money(row.value)}</text>`;}).join('')}</svg>`:'<p class="day-empty">Consultando o financeiro…</p>';
  const mini=(label,value,hint)=>`<article class="eh-mini"><span>${label}</span><strong>${value}</strong><small>${hint}</small></article>`;
  host.innerHTML=`<header class="eh-mgmt-head"><h2>Resumo da gestão</h2><div class="eh-mgmt-tabs" role="group" aria-label="Período do resumo">${MGMT_PERIODS.map(([id,label])=>`<button type="button" data-mgmt-period="${id}" aria-pressed="${mgmtPeriod===id}">${label}</button>`).join('')}</div></header><div class="eh-mini-metrics">${mini('Atendimentos',String(m.appointments),mgmtPeriod==='today'?'na agenda de hoje':'no período selecionado')}${mini('Faturamento',m.received===null?'—':money(m.received),'recebido líquido')}${mini('Ticket médio',m.ticket===null?'—':money(m.ticket),'recebido por atendimento')}${mini('Planos ativos',String(m.plans),'clubes em vigência')}${mini('Novos leads (CRM)',String(m.leads),'leads no CRM')}</div><div class="eh-chart-block"><div class="eh-chart-head"><h3>Faturamento – últimos 7 dias</h3><strong>${money(total)}</strong></div>${chart}</div>`;
 }
 function paintDay(){
  if(!$('eh-kpis'))return;
  const today=dayKey();
  const dateEl=$('dashboard-date');if(dateEl)dateEl.textContent=homeDateLabel(today);
  const rows=(clinical?.agenda||[]).filter(row=>row.on===today&&['scheduled','confirmed','completed','attended'].includes(row.status)).sort((a,b)=>String(a.time||'99').localeCompare(String(b.time||'99')));
  const toConfirm=rows.filter(row=>row.status==='scheduled').length;
  const returnsToday=rows.filter(row=>/retorno/i.test(row.title||'')).length;
  const numbers=dayNumbers();
  const receivedCount=(finance?.receivables||[]).filter(row=>row.receivedOn===today).length;
  const tasks=(clinical?.tasks||[]).filter(task=>task.status==='pending'&&task.can_message!==false);
  const todayTasks=tasks.filter(task=>task.scheduled_on===today);
  const pendencias=toConfirm+todayTasks.length;
  const kpi=(view,icn,label,value,sub)=>`<button type="button" class="eh-kpi" data-view="${view}"><span class="eh-kpi-top"><span class="eh-kpi-icon">${icon(icn)}</span><span class="eh-kpi-label">${label}</span></span><strong class="eh-kpi-value">${value}</strong><small class="eh-kpi-sub">${sub}</small></button>`;
  $('eh-kpis').innerHTML=
   kpi('agenda','calendar','Atendimentos hoje',clinical?String(rows.length):'—',clinical?plural(toConfirm,'a confirmar','a confirmar')+' · '+plural(rows.length-toConfirm,'confirmado','confirmados'):'Consultando a agenda…')+
   kpi('relationship-week','reset','Retornos',clinical?String(returnsToday):'—',clinical?(returnsToday===1?'Agendado para hoje':'Agendados para hoje'):'Consultando a agenda…')+
   kpi('finance','chart','Recebimentos do dia',finance?money(numbers.received):'—',finance?plural(receivedCount,'recebimento confirmado','recebimentos confirmados')+' hoje':'Consultando o financeiro…')+
   kpi('avisos','warning','Pendências',clinical?String(pendencias):'—',clinical?toConfirm+' de agenda · '+todayTasks.length+' de contato':'Consultando os acompanhamentos…');
  const agendaHost=$('day-agenda-panel');
  if(agendaHost)agendaHost.innerHTML=`<header class="eh-card-head"><h2>Agenda de hoje</h2><div class="eh-card-actions"><button type="button" class="text-button" data-view="agenda">Ver agenda completa ${icon('right')}</button></div></header>`+(clinical?(rows.length?`<ul class="eh-agenda-list">${rows.map(row=>{const [tone,label]=homeBadge(row.status);return `<li><button type="button" class="eh-agenda-row" data-day-patient="${esc(row.personId)}" data-day-tab="appointments" data-appointment-id="${esc(row.id)}"><span class="eh-agenda-time">${esc(row.time||'Sem horário')}</span><span class="eh-agenda-patient">${esc(row.patient)}</span><span class="eh-agenda-proc">${esc(row.title)}</span><span class="eh-badge eh-badge-${tone}">${label}</span></button></li>`;}).join('')}</ul>`:'<p class="day-empty">Nenhum agendamento para hoje.</p>'):agendaFeedback());
  const leads=clinical?.counts?.patient_types?.lead??(clinical?.patients||[]).filter(p=>!p.archived&&p.is_patient===false).length;
  const dueSoon=(finance?.installments||[]).filter(row=>row.status==='due_soon').length;
  const openDue=(finance?.receivables||[]).filter(row=>row.status==='open'&&row.dueOn&&row.dueOn<=today).length;
  const attHost=$('eh-attention-panel');
  if(attHost){
   const item=(view,icn,title,sub,count,extra='')=>`<li><button type="button" class="eh-attention-row" data-view="${view}" ${extra}><span class="eh-attention-icon">${icon(icn)}</span><span class="eh-attention-text"><strong>${title}</strong><small>${sub}</small></span><span class="eh-attention-count">${count}</span><span class="eh-attention-arrow">${icon('right')}</span></button></li>`;
   attHost.innerHTML=`<header class="eh-card-head"><h2>Precisa da sua atenção</h2></header><ul class="eh-attention-list">`+
    item('relationship-week','calendar','Retornos a agendar','Acompanhamentos para combinar o retorno',clinical?String(tasks.length):'—')+
    item('relationship-patients','chat','Contatos no CRM','Leads e oportunidades sem resposta',clinical?String(leads):'—')+
    item('relationship-clubs','reset','Recorrências a vencer','Planos com próxima cobrança em até 7 dias',finance?String(dueSoon):'—')+
    item('finance','file','Pendências financeiras','Pagamentos em aberto ou vencidos',finance?String(openDue):'—','data-finance-focus="patient" data-finance-period="today"')+
    `</ul>`;
  }
  paintMgmt();
 }
 function updateBell(){
  // O sino do topbar mostra quantos avisos ainda não foram lidos; o
  // cálculo é o mesmo da tela de Avisos (avisos-lib.js), com os dados
  // já carregados aqui. Os ids lidos ficam neste navegador, por usuário.
  const lib=globalThis.GeaneAvisosLib;
  if(!lib||!clinical||!finance)return;
  try{const items=lib.buildAvisos(lib.avisosInputs(clinical,finance));B.setBellCount?.(lib.unreadCount?lib.unreadCount(items,readAvisoIds()):items.length);}catch{}
 }
 // Gaveta de notificações (sino): lista os avisos com selo "Novo" nos
 // não lidos; "Marcar todas como lidas" guarda os ids neste navegador.
 const AVISO_READ_KEY='geane-avisos-read';
 const readAvisoIds=()=>{try{const saved=JSON.parse(localStorage.getItem(AVISO_READ_KEY)||'null');if(Array.isArray(saved))return saved;}catch{}return [];};
 const saveAvisoIds=ids=>{try{localStorage.setItem(AVISO_READ_KEY,JSON.stringify(ids));}catch{}};
 function closeNotifDrawer(){const drawer=$('grade-notif-drawer');if(!drawer)return;drawer.classList.add('hidden');$('grade-notif-backdrop')?.classList.add('hidden');document.body.classList.remove('grade-drawer-open');}
 function renderNotifDrawer(){
  const lib=globalThis.GeaneAvisosLib,drawer=$('grade-notif-drawer'),list=$('grade-notif-list');
  if(!lib||!drawer||!list)return;
  const items=clinical&&finance?lib.buildAvisos(lib.avisosInputs(clinical,finance)):[];
  const read=readAvisoIds();
  $('grade-notif-empty')?.classList.toggle('hidden',items.length>0);
  list.innerHTML=items.slice(0,20).map(item=>{const isNew=!read.includes(item.id);return '<li class="grade-notif-item'+(isNew?' grade-notif-new':'')+'"><div><p>'+esc(item.title||'')+'</p><span>'+esc(item.detail||'')+'</span></div>'+(isNew?'<span class="grade-notif-seal">Novo</span>':'')+(item.personId?'<button type="button" class="btn secondary" data-grade-notif-open="'+esc(item.personId)+'">Abrir</button>':'<button type="button" class="btn secondary" data-grade-notif-view="avisos">Abrir</button>')+'</li>';}).join('');
 }
 async function openNotifDrawer(){
  const drawer=$('grade-notif-drawer');
  if(!drawer)return;
  if(!clinical)await loadClinical();
  if(!finance)await loadFinance();
  renderNotifDrawer();
  drawer.classList.remove('hidden');$('grade-notif-backdrop')?.classList.remove('hidden');document.body.classList.add('grade-drawer-open');
  $('grade-notif-close')?.focus();
 }
 function paintScreen(){if(screen==='agenda')paintAgenda();else if(screen==='metrics'||screen==='gestao')paintMetrics();else paintDay();updateBell();}
 async function loadClinical(force=false){if(clinicalLoading)return clinicalLoading;const key=dayKey();if(!force&&clinicalLoadedKey===key)return;const token=financeGeneration;clinicalError='';clinicalLoading=B.api('relationship-state').then(value=>{if(token!==financeGeneration)return;clinical=value;clinicalLoadedKey=key;}).catch(()=>{if(token===financeGeneration)clinicalError='Não foi possível consultar os acompanhamentos.';}).finally(()=>{clinicalLoading=null;if(active&&token===financeGeneration)paintScreen();});return clinicalLoading;}
 async function loadFinance(force=false){if(financeLoading)return financeLoading;const key=dayKey().slice(0,7);if(!force&&financeLoadedKey===key)return;const token=financeGeneration;financeError='';financeLoading=B.api('finance-state&year='+key.slice(0,4)+'&month='+Number(key.slice(5,7))).then(value=>{if(token!==financeGeneration)return;finance=value;financeLoadedKey=key;}).catch(()=>{if(token===financeGeneration)financeError='O financeiro não está disponível agora.';}).finally(()=>{financeLoading=null;if(active&&token===financeGeneration)paintScreen();});return financeLoading;}
 function monthName(key){return new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric'}).format(new Date(key+'-01T12:00:00Z'));}
 function compareText(current,previous,format){const diff=current-previous;if(diff===0)return 'igual ao mês anterior';return (diff>0?'+':'−')+format(Math.abs(diff))+' vs. mês anterior';}
function paintMetrics(){
  const host=$('routine-metrics');if(!host)return;
  if(!clinical){host.innerHTML=clinicalError?`<p class="day-empty" role="alert">${esc(clinicalError)}</p><button type="button" class="btn secondary" data-day-refresh>Tentar novamente</button>`:'<p class="day-empty" role="status">Consultando as métricas…</p>';return;}
  const M=globalThis.GeaneClinicMetrics;
  if(!M){host.innerHTML='<p class="day-empty" role="alert">As métricas não carregaram. Atualize a página.</p>';return;}
  // Só busca o dicionário uma vez: repintar a cada resolução criaria
  // um loop (toda pintura pediria outra pintura).
  if(!dictionary)void loadDictionary().then(()=>{if(active&&screen==='metrics'&&dictionary)paintMetrics();});
  const current=dayKey().slice(0,7),selected=metricsMonth==='all'?null:(metricsMonth||current);
  const hasFreePeriod=Boolean(metricsFilters.from||metricsFilters.to);
  const data=M.buildClinicMetrics({patients:clinical.patients||[],commercialRows:finance?.commercialRows||[],receipts:finance?.receipts||[],tasks:clinical.tasks||[],cadences:clinical.cadences||[],procedureCatalog:clinical.procedure_catalog||[],month:hasFreePeriod?null:selected,today:dayKey(),from:metricsFilters.from||null,to:metricsFilters.to||null,procedure:metricsFilters.procedure||null,origin:metricsFilters.origin||null,paymentMethod:metricsFilters.paymentMethod||null});
  lastMetricsData=data;
  const months=[...new Set([current,...data.months])].sort().reverse();
  const metric=(label,value,hint)=>`<article class="day-metric"><span>${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(hint)}</small></article>`;
  const rate=stage=>stage.rate===null?'Acumulado':new Intl.NumberFormat('pt-BR',{style:'percent',maximumFractionDigits:0}).format(stage.rate)+' da etapa anterior';
  const rank=(rows,empty,format)=>rows.length?`<ul class="metrics-rank">${rows.map(row=>`<li><span>${esc(row.label)}</span><strong>${esc(format(row))}</strong></li>`).join('')}</ul>`:`<p class="day-empty">${esc(empty)}</p>`;
  const month=data.month;
  const review=month?`<section class="day-panel" aria-label="Revisão do mês"><header><h2>Revisão de ${esc(month.label)}</h2><span>Comparado com ${esc(month.previous.label)}</span></header><div class="day-metrics metrics-review">
   ${metric('Primeiras consultas',String(month.firstConsultations),compareText(month.firstConsultations,month.previous.firstConsultations,value=>String(value)))}
   ${metric('Fecharam',String(month.closed),compareText(month.closed,month.previous.closed,value=>String(value)))}
   ${metric('Retornos',String(month.returned),compareText(month.returned,month.previous.returned,value=>String(value)))}
   ${metric('Atendimentos no mês',String(month.attendedInMonth),compareText(month.attendedInMonth,month.previous.attendedInMonth,value=>String(value)))}
   ${metric('Procedimentos no mês',String(month.proceduresInMonth),compareText(month.proceduresInMonth,month.previous.proceduresInMonth,value=>String(value)))}
   ${metric('Vendas no mês',money(month.salesInMonth),compareText(month.salesInMonth,month.previous.salesInMonth,value=>money(value)))}
  </div><p>Coorte do mês: das primeiras consultas de ${esc(month.label)}, quantas já fecharam e quantas já voltaram. O fechamento conta vendas já registradas, mesmo que tenham acontecido depois do mês.</p></section>`:'';
  // ---- Frente C: gráficos reais no padrão das barras SVG do financeiro ----
  const maxSeries=Math.max(1,...data.monthlySeries.map(row=>Math.max(row.sales,row.received)));
  const monthShort=key=>{const [y,m]=key.split('-');return ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'][Number(m)-1]+'/'+y.slice(2);};
  const seriesChart=data.monthlySeries.length?`<div class="lux-chart" role="group" aria-label="Vendas e recebido por mês">${data.monthlySeries.map(row=>{const s=Math.round(row.sales/maxSeries*120),r=Math.round(row.received/maxSeries*120);return `<button class="lux-chart-month" type="button" title="${esc(monthShort(row.month))}: vendas ${money(row.sales)}; recebido ${money(row.received)}"><span class="lux-bars"><svg class="finance-bar-drawing" viewBox="0 0 36 148" width="36" height="148" aria-hidden="true" focusable="false"><rect class="lux-sales" x="1" y="${148-s}" width="15" height="${s}" rx="3"></rect><rect class="lux-received" x="20" y="${148-r}" width="15" height="${r}" rx="3"></rect></svg></span><span>${esc(monthShort(row.month))}</span></button>`;}).join('')}</div><p class="finance-chart-legend"><span class="lux-sales-legend">Vendas</span><span class="lux-received-legend">Recebido líquido</span></p>`:'<p class="day-empty">Sem vendas ou recebimentos para desenhar a evolução.</p>';
  const funnelMax=Math.max(1,...data.stages.map(s=>s.count));
  const funnelChart=`<ul class="lux-funnel">${data.stages.map(stage=>`<li><button type="button" data-drill="stage:${stage.id}"><span>${esc(stage.label)}</span><span class="lux-funnel-bar"><span data-bar-width="${Math.round(stage.count/funnelMax*100/5)*5}"></span></span><strong>${stage.count}</strong><small>${stage.rate===null?'—':pctFmt(stage.rate)+' da etapa anterior'}</small></button></li>`).join('')}</ul>`;
  const distBars=(rows,labelOf,valueOf,total)=>{const max=Math.max(1,...rows.map(valueOf));return rows.length?`<ul class="lux-dist">${rows.map(row=>`<li><span>${esc(labelOf(row))}</span><span class="lux-funnel-bar"><span data-bar-width="${Math.round(valueOf(row)/max*100/5)*5}"></span></span><strong>${esc(String(valueOf(row)))}</strong></li>`).join('')}</ul><p>${esc(total)}</p>`:'<p class="day-empty">Sem dados neste período.</p>';};
  const charts=`<section class="day-panel" aria-label="Gráficos"><header><h2>Gráficos</h2><span>Evolução, distribuição e funil — mesmos números do financeiro</span></header>
   <h3>Evolução mensal</h3>${seriesChart}
   <h3>Funil em gráfico</h3>${funnelChart}
   <div class="day-layout metrics-lists"><section><h3>Procedimentos</h3>${distBars(data.topProcedures,row=>row.label,row=>row.count,'Quantidade de procedimentos realizados no período.')}</section>
   <section><h3>Origens</h3>${distBars(data.origins,row=>row.origin,row=>row.count,'Pacientes por origem no período.')}</section></div>
   <h3>Formas de pagamento</h3>${distBars(data.distributions.paymentMethods,row=>row.label,row=>row.count,'Recebimentos por forma de pagamento (quantidade; valor no financeiro).')}</section>`;
  // ---- Frente C: gestão (retenção, churn, recorrência, valor executado, clubes, campanhas) ----
  const mgmt=data.management,execPct=mgmt.executedValue.ratio===null?null:Math.round(mgmt.executedValue.ratio*100);
  const management=`<section class="day-panel" aria-label="Indicadores de gestão"><header><h2>Gestão</h2><span>${esc(dictDef('retencao')||'Retenção, recorrência e valor executado')}</span></header><div class="day-metrics metrics-review">
   ${metric('Retenção',pctFmt(mgmt.retention.rate),mgmt.retention.returned+' de '+mgmt.retention.closed+' que fecharam voltaram')}
   ${metric('Churn (perda)',pctFmt(mgmt.churn.rate),mgmt.churn.lost+' Perdidos de '+mgmt.churn.contacts+' contatos')}
   ${metric('Recorrência',mgmt.recurrence.averagePerAttended===null?'—':mgmt.recurrence.averagePerAttended.toFixed(1)+' proc./paciente',mgmt.recurrence.repeaters+' de '+mgmt.recurrence.attended+' atendidas fizeram mais de um procedimento')}
   ${metric('Valor executado',money(mgmt.executedValue.executed),money(mgmt.executedValue.executed)+' de '+money(mgmt.executedValue.contracted)+' contratados')}
   ${metric('Clubes ativos',String(mgmt.clubs.active),mgmt.clubs.renewalSoon+' renovações pendentes (até 45 dias)')}
   ${metric('Resposta de campanhas',pctFmt(mgmt.campaign.responseRate),mgmt.campaign.responded+' respostas em '+mgmt.campaign.sent+' mensagens de campanha')}
  </div>${execPct===null?'':'<p>Valor executado: <span class="goal-progress" role="img" aria-label="'+execPct+'% do contratado executado"><span data-bar-width="'+(Math.round(Math.min(100,execPct)/5)*5)+'"></span></span> '+execPct+'% do contratado já virou atendimento.</p>'}</section>`;
  // ---- Frente C: oportunidades — potencial, separado da receita ----
  const opp=data.opportunities;
  const opportunities=`<section class="day-panel" aria-label="Oportunidades em aberto"><header><h2>Oportunidades em aberto</h2><span>${esc(money(opp.total))} em potencial · não é receita</span></header><p>${esc(opp.note)}</p><div class="day-metrics metrics-review">
   ${metric('Orçamentos em aberto',money(opp.openBudgets.reduce((s,r)=>s+r.open,0)),opp.openBudgets.length+' orçamentos')}
   ${metric('Procedimentos adiados',money(opp.postponed.reduce((s,r)=>s+r.amount,0)),opp.postponed.length+' adiados')}
   ${metric('Manutenções previstas',String(opp.upcomingMaintenance.length),'próximas manutenções')}
  </div><div class="drill-actions"><button type="button" class="btn secondary" data-drill="opportunity:budgets">Ver orçamentos</button><button type="button" class="btn secondary" data-drill="opportunity:postponed">Ver adiados</button><button type="button" class="btn secondary" data-drill="opportunity:maintenance">Ver manutenções</button></div></section>`;
  // ---- Frente C: drill-down — a lista exata que compõe cada número ----
  const drillMembers=()=>{
   if(!drill)return null;
   const [kind,key]=drill.split(':');
   if(kind==='stage'){const stage=data.stages.find(s=>s.id===key);return stage?{title:stage.label,members:stage.members||[]}:null;}
   if(kind==='procedure'){const row=data.topProcedures.find(r=>fold(r.label)===fold(key)||fold(r.key)===fold(key));return row?{title:'Procedimento · '+row.label,members:row.members||[]}:null;}
   if(kind==='origin'){const row=data.origins.find(r=>fold(r.origin)===fold(key));return row?{title:'Origem · '+row.origin,members:row.members||[]}:null;}
   if(kind==='city'){const row=data.cities.find(r=>fold(r.city)===fold(key));return row?{title:'Cidade · '+row.city,members:row.members||[]}:null;}
   if(kind==='spender'){const row=data.topSpenders.find(r=>r.personId===key);return row?{title:'Quem gastou mais · '+row.name,members:row.members||[]}:null;}
   if(kind==='opportunity'){
    if(key==='budgets')return {title:'Orçamentos em aberto',members:opp.openBudgets.map(r=>({personId:r.personId,name:r.patient+' · '+r.title+' · '+money(r.open)}))};
    if(key==='postponed')return {title:'Procedimentos adiados',members:opp.postponed.map(r=>({personId:r.personId,name:r.patient+' · '+r.procedure+' · '+money(r.amount)}))};
    if(key==='maintenance')return {title:'Manutenções previstas',members:opp.upcomingMaintenance.map(r=>({personId:r.personId,name:r.patient+' · '+(r.on||'sem data')+' · '+r.reason}))};
   }
   return null;
  };
  const drillInfo=drillMembers();
  const drillPanel=drillInfo?`<section class="day-panel drill-panel" aria-label="Detalhe do indicador"><header><h2>${esc(drillInfo.title)} · ${drillInfo.members.length}</h2><button type="button" class="btn secondary" data-drill-close>← Voltar</button></header>${drillInfo.members.length?'<ul class="drill-list">'+drillInfo.members.map(m=>'<li><button type="button" data-day-patient="'+esc(m.personId||'')+'"><strong>'+esc(m.name)+'</strong></button></li>').join('')+'</ul>':'<p class="day-empty">Nenhum registro compõe este número neste período.</p>'}</section>`:'';
  const funnelSection=`<section class="day-panel" aria-label="Funil completo"><header><h2>Funil completo</h2><span>${esc(plural(data.totals.contacts,'contato','contatos'))} · ${esc(plural(data.totals.attendedPatients,'paciente atendida','pacientes atendidas'))}</span></header><div class="day-metrics metrics-funnel">${data.stages.map(stage=>`<button type="button" class="day-metric drill-card" data-drill="stage:${stage.id}" aria-pressed="${drill==='stage:'+stage.id}"><span>${esc(stage.label)}</span><strong>${esc(String(stage.count))}</strong><small>${esc(rate(stage))}</small></button>`).join('')}</div>
  <details class="metrics-explainer"><summary>Como ler</summary><dl>${data.stages.map(stage=>`<div><dt>${esc(stage.label)}</dt><dd>${esc(dictDef(stage.id==='firstConsulted'?'primeiras-consultas':stage.id)||stage.definition)}</dd></div>`).join('')}</dl></details></section>`;
  const proceduresSection=`<section class="day-panel" aria-label="Procedimentos mais feitos"><h2>Procedimentos mais feitos${selected&&!hasFreePeriod?' · '+esc(monthName(selected)):''}</h2>${data.topProcedures.length?`<ul class="metrics-rank">${data.topProcedures.map(row=>`<li><button type="button" class="metrics-spender" data-drill="procedure:${esc(row.key||row.label)}"><span><strong>${esc(row.label)}</strong></span><strong>${esc(String(row.count))} ×</strong></button></li>`).join('')}</ul>`:'<p class="day-empty">Nenhum procedimento realizado neste período.</p>'}</section>`;
  const spendersSection=`<section class="day-panel" aria-label="Quem gastou mais"><h2>Quem gastou mais${selected&&!hasFreePeriod?' · '+esc(monthName(selected)):''}</h2>${data.topSpenders.length?`<ul class="metrics-rank">${data.topSpenders.map(row=>`<li><button type="button" class="metrics-spender" data-drill="spender:${esc(row.personId)}"><span><strong>${esc(row.name)}</strong><small>${esc(String(row.purchases))} ${esc(row.purchases===1?'compra':'compras')}</small></span><strong>${esc(money(row.total))}</strong></button></li>`).join('')}</ul>`:'<p class="day-empty">Nenhuma venda neste período.</p>'}</section>`;
  const originsSection=`<div class="day-layout metrics-lists"><section class="day-panel" aria-label="De onde vêm as pacientes"><h2>De onde vêm as pacientes</h2>${data.origins.length?`<ul class="metrics-rank">${data.origins.map(row=>`<li><button type="button" class="metrics-spender" data-drill="origin:${esc(row.origin)}"><span>${esc(row.origin)}</span><strong>${esc(plural(row.count,'paciente','pacientes'))}</strong></button></li>`).join('')}</ul>`:'<p class="day-empty">Nenhuma origem registrada.</p>'}</section>
  <section class="day-panel" aria-label="De quais cidades"><h2>De quais cidades</h2>${data.cities.length?`<ul class="metrics-rank">${data.cities.map(row=>`<li><button type="button" class="metrics-spender" data-drill="city:${esc(row.city)}"><span>${esc(row.city)}</span><strong>${esc(plural(row.count,'paciente','pacientes'))}</strong></button></li>`).join('')}</ul>`:'<p class="day-empty">Nenhuma cidade registrada.</p>'}</section></div>`;
  // ---- Frente C: IA analítica (perguntas sobre os dados, com origem) ----
  const analyticsSection=`<section class="day-panel" aria-label="Pergunte aos dados"><header><h2>Pergunte aos dados</h2><span>Só para usuários logados · a resposta cita a origem de cada número</span></header>
  <div class="analytics-ask"><input id="analytics-question" type="text" maxlength="500" placeholder="Pergunte sobre vendas, retenção, oportunidades…" aria-label="Pergunta sobre os dados" value="${esc(analyticsAnswer?.asked||'')}"><button type="button" class="btn primary" data-analytics-ask ${analyticsLoading?'disabled':''}>${analyticsLoading?'Perguntando…':'Perguntar'}</button></div>
  ${analyticsAnswer?(analyticsAnswer.ok?`<div class="analytics-answer"><p><strong>${esc(analyticsAnswer.answer)}</strong></p>${analyticsAnswer.sources?.length?'<p>Origem: '+analyticsAnswer.sources.map(s=>esc(s.label)+' — '+esc(s.definition)).join(' | ')+'</p>':''}${analyticsAnswer.table?.length?'<table class="analytics-table"><thead><tr>'+Object.keys(analyticsAnswer.table[0]).map(k=>'<th>'+esc(k)+'</th>').join('')+'</tr></thead><tbody>'+analyticsAnswer.table.map(row=>'<tr>'+Object.values(row).map(v=>'<td>'+esc(String(v))+'</td>').join('')+'</tr>').join('')+'</tbody></table>':''}</div>`:`<p class="day-empty" role="alert">${esc(analyticsAnswer.error||'Não foi possível responder.')}</p>`):''}</section>`;
  const sections={funnel:funnelSection,review,charts,management,opportunities,procedures:`<div class="day-layout metrics-lists">${proceduresSection}${spendersSection}</div>`,spenders:'',origins:originsSection,analytics:analyticsSection};
  const ordered=orderedCards().filter(id=>cardVisible(id)&&sections[id]);
  const personalize=`<details class="metrics-personalize"><summary>Personalizar esta tela</summary>
   <div class="personalize-grid"><div><h3>Ambiente</h3><div class="dashboard-env" role="group" aria-label="Ambiente"><button type="button" data-env="sistema" aria-pressed="${prefs.env==='sistema'}">Sistema</button><button type="button" data-env="gestao" aria-pressed="${prefs.env==='gestao'}">Gestão</button><button type="button" data-env="crm" aria-pressed="${prefs.env==='crm'}">CRM</button></div>
   <h3>Tema</h3><button type="button" class="btn secondary" data-theme-toggle>${prefs.theme==='luxury-dark'?'Tema claro (Luxury)':'Tema escuro (Luxury Dark)'}</button>
   <h3>Página inicial</h3><label>Quando abrir o sistema, começar em <select id="prefs-home-view"><option value="dashboard" ${prefs.homeView==='dashboard'?'selected':''}>Meu dia</option><option value="metrics" ${prefs.homeView==='metrics'?'selected':''}>Métricas</option><option value="agenda" ${prefs.homeView==='agenda'?'selected':''}>Agenda</option></select></label></div>
   <div><h3>Cards</h3><ul class="personalize-cards">${METRIC_CARDS.map(([id,label])=>`<li><label><input type="checkbox" data-card-toggle="${id}" ${cardVisible(id)?'checked':''}> ${esc(label)}</label><span><button type="button" data-card="${id}" data-card-move="-1" aria-label="Mover ${esc(label)} para cima">↑</button><button type="button" data-card="${id}" data-card-move="1" aria-label="Mover ${esc(label)} para baixo">↓</button></span></li>`).join('')}</ul></div></div>
   </details>`;
  const filters=`<div class="metrics-filters" role="group" aria-label="Filtros das métricas">
   <label>De <input id="metrics-from" type="date" value="${esc(metricsFilters.from)}"></label>
   <label>Até <input id="metrics-to" type="date" value="${esc(metricsFilters.to)}"></label>
   <label>Procedimento <select id="metrics-procedure"><option value="">Todos</option>${data.availableFilters.procedures.map(p=>`<option ${metricsFilters.procedure===p?'selected':''}>${esc(p)}</option>`).join('')}</select></label>
   <label>Origem <select id="metrics-origin"><option value="">Todas</option>${data.availableFilters.origins.map(o=>`<option ${metricsFilters.origin===o?'selected':''}>${esc(o)}</option>`).join('')}</select></label>
   <label>Forma de pagamento <select id="metrics-payment"><option value="">Todas</option>${data.availableFilters.paymentMethods.map(p=>`<option ${metricsFilters.paymentMethod===p?'selected':''}>${esc(p)}</option>`).join('')}</select></label>
   <button type="button" class="btn secondary" data-metrics-clear>Limpar filtros</button></div>
   <div class="metrics-favorites"><label>Favorito <input id="metrics-fav-name" type="text" maxlength="60" placeholder="Nome do filtro"></label><button type="button" class="btn secondary" data-fav-save>Salvar filtro atual</button>${prefs.favorites.map((fav,i)=>`<span class="fav-chip"><button type="button" data-fav-load="${i}">${esc(fav.name)}</button><button type="button" data-fav-delete="${i}" aria-label="Excluir favorito ${esc(fav.name)}">✕</button></span>`).join('')}</div>`;
  host.innerHTML=`<header class="pearl-overview"><div><h1>Métricas</h1><p>Funil, procedimentos, pacientes e origens — sem planilha.</p></div><label class="metrics-period">Período <select id="routine-metrics-month" aria-label="Período das métricas">${months.map(key=>`<option value="${esc(key)}" ${selected===key&&!hasFreePeriod?'selected':''}>${esc(monthName(key))}</option>`).join('')}<option value="all" ${selected===null&&!hasFreePeriod?'selected':''}>Todo o período</option></select></label></header>
  ${personalize}
  ${filters}
  ${drillPanel}
  ${ordered.map(id=>sections[id]).join('')}
  ${finance?'':'<p class="day-empty">O financeiro ainda não carregou: os fechamentos usam só contratos e procedimentos.</p>'}`;
}
 function paint(){
  ensureFrame();
  applyEnvTheme();
  $('routine-today').classList.toggle('hidden',screen!=='dashboard');
  $('routine-agenda').classList.toggle('hidden',screen!=='agenda');
  $('routine-metrics').classList.toggle('hidden',screen!=='metrics'&&screen!=='gestao');
  if(screen==='agenda'){paintAgenda();return;}
  if(screen==='metrics'||screen==='gestao'){paintMetrics();updateBell();return;}
  const today=dayKey();
  $('dashboard-date').textContent=new Intl.DateTimeFormat('pt-BR',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'America/Sao_Paulo'}).format(new Date(today+'T12:00:00Z'));
  const schedule=section.querySelector('#routine-today [data-workspace-schedule]');
  if(schedule){schedule.dataset.workspaceSchedule=today;schedule.hidden=B.canWrite?.()===false;}
  paintDay();
 }
 function render(view){
  const entering=screen!==view;
  screen=view;active=['dashboard','agenda','metrics','gestao'].includes(view);
  // ---- Frente C: página inicial escolhida pelo usuário ----
  if(view==='dashboard'&&prefs.homeView&&prefs.homeView!=='dashboard'&&!homeRedirected){homeRedirected=true;B.navigate?.(prefs.homeView);return true;}
  section.classList.toggle('hidden',!active);
  document.querySelector('.main')?.classList.toggle('showing-priority-dashboard',active);
  if(!active)return false;
  for(const id of ['records-section','stats','source-tabs','backup-section','new-record','export'])$(id)?.classList.add('hidden');
  $('page-title').textContent=$('breadcrumb').textContent=view==='agenda'?'Agenda':view==='metrics'?'Métricas':view==='gestao'?'Gestão':'Meu dia';
  $('page-subtitle').textContent=view==='metrics'?'Funil, procedimentos, pacientes e origens.':view==='gestao'?'Financeiro, métricas e precificação da clínica.':'';
  paint();if(view!=='agenda')void loadFinance(entering);void loadClinical(entering);
  return true;
 }
 return {render,refresh(){if(active){if(screen!=='agenda')void loadFinance(true);void loadClinical(true);}},canRefresh:()=>true,invalidate(){financeLoadedKey='';clinicalLoadedKey='';},clear(){financeGeneration++;finance=null;financeError='';financeLoadedKey='';clinical=null;clinicalError='';clinicalLoadedKey='';agendaOn='';agendaMode=defaultAgendaMode();metricsMonth='';drill=null;dayDrill=null;analyticsAnswer=null;section.replaceChildren();}};
}};
