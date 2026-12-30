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
  if(open){closeNotifDrawer();window.dispatchEvent(new CustomEvent('geane:open-patient',{detail:{personId:open.dataset.gradeNotifOpen,tab:open.dataset.gradeNotifTab||'appointments'}}));return;}
  const viewBtn=event.target.closest('[data-grade-notif-view]');
  if(viewBtn){closeNotifDrawer();B.navigate?.(viewBtn.dataset.gradeNotifView);return;}
  if(event.target.closest('#grade-notif-close')||event.target.closest('#grade-notif-backdrop')){closeNotifDrawer();return;}
  const readAll=event.target.closest('#grade-notif-read-all');
  if(readAll){const lib=globalThis.GeaneAvisosLib;if(lib&&clinical&&finance){saveAvisoIds(lib.markAllReadIds(lib.buildAvisos(lib.avisosInputs(clinical,finance)),readAvisoIds()));renderNotifDrawer();updateBell();}return;}
 });
 document.addEventListener('keydown',event=>{if(event.key==='Escape'){closeNotifDrawer();if(section.querySelector('#grade-event-form,#grade-cancel-form,#grade-reschedule-form')){B.toast?.('Formulário aberto: use Cancelar para fechar sem salvar.');return;}closeSlotModal();}});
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
 // Início da contagem das métricas (Geane, 16/12/2026): padrão
 // 01/12/2026 (antes era 14/12/2026), editável na própria tela de
 // Métricas e guardado nas preferências do painel. Quem tinha o
 // padrão antigo salvo migra uma vez para 01/12/2026.
 // É recorte de exibição: nada do histórico é apagado ou alterado.
 const DEFAULT_COUNTING_FROM='2026-12-01';
 const countingFromOf=()=>/^\d{4}-\d{2}-\d{2}$/.test(prefs.metricsCountingFrom||'')?prefs.metricsCountingFrom:DEFAULT_COUNTING_FROM;
 const defaultPrefs=()=>({env:'gestao',theme:'luxury',homeView:'dashboard',metricsCountingFrom:DEFAULT_COUNTING_FROM,hiddenCards:[],cardOrder:['funnel','review','procedures','spenders','origins','management','opportunities','charts','analytics'],favorites:[],drafts:DEFAULT_DRAFTS.map(d=>({...d}))});
 let prefs=defaultPrefs();
 try{const saved=JSON.parse(localStorage.getItem(prefsKey())||'null');if(saved&&typeof saved==='object'){prefs={...defaultPrefs(),...saved,drafts:Array.isArray(saved.drafts)&&saved.drafts.length?saved.drafts:defaultPrefs().drafts};if(prefs.metricsCountingFrom==='2026-12-14'&&!prefs.metricsCountingMigrated20261201){prefs.metricsCountingFrom=DEFAULT_COUNTING_FROM;prefs.metricsCountingMigrated20261201=true;try{localStorage.setItem(prefsKey(),JSON.stringify(prefs));}catch{}}}}catch{}
 const savePrefs=()=>{try{localStorage.setItem(prefsKey(),JSON.stringify(prefs));}catch{}};
 let metricsFilters={from:'',to:'',procedure:'',origin:'',paymentMethod:''},metricsPeriod='month',drill=null,dictionary=null,dictionaryLoading=null,analyticsAnswer=null,analyticsLoading=false,analyticsDraft='',homeRedirected=false,lastMetricsData=null;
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
 const agendaStatus={scheduled:'Agendado',confirmed:'Confirmado',arrived:'Paciente chegou',in_progress:'Em atendimento',completed:'Concluído',attended:'Concluído',cancelled:'Cancelado',no_show:'Não compareceu',missed:'Não compareceu'};
 const agendaTone={confirmed:'success',arrived:'success',in_progress:'success',completed:'success',attended:'success',scheduled:'warning',no_show:'warning',missed:'warning',cancelled:'danger'};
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
  const clubs=(patient.club_memberships||[]).filter(row=>!row.archived&&row.status!=='encerrado');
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
  section.innerHTML=`<div id="routine-today"><header class="eh-home-head"><div><h1 id="home-title">Olá, Geane!</h1><p class="eh-home-date" id="dashboard-date"></p></div><div class="eh-home-actions"><button type="button" class="btn primary" data-workspace-schedule="">+ Agendar</button><button type="button" class="btn secondary eh-home-theme" data-theme-toggle>Tema escuro</button><button type="button" class="btn secondary" data-view="agenda">Ver agenda</button></div></header><section class="day-panel eh-agenda-card" id="day-agenda-panel" aria-label="Atendimentos de hoje"></section><section class="day-panel eh-reminders-card" id="eh-reminders-panel" aria-label="Lembretes de mensagens"></section><section class="eh-day-total" id="eh-day-total" aria-label="Faturamento do dia"></section></div><div id="routine-agenda" class="hidden"></div><div id="routine-metrics" class="hidden"></div>`;
  applyEnvTheme();
  section.addEventListener('click',async event=>{
   // ---- Frente C: drill-down (painel em linha, sem modal), ambientes,
   // tema, favoritos, rascunhos e IA analítica ----
   const drillBtn=event.target.closest('[data-drill]');
   if(drillBtn){drill=drillBtn.dataset.drill;paintMetrics();return;}
   const periodBtn=event.target.closest('[data-metrics-period]');
   if(periodBtn){metricsPeriod=periodBtn.dataset.metricsPeriod;if(metricsPeriod==='custom'&&!metricsFilters.from&&!metricsFilters.to){const t=dayKey();metricsFilters.from=t.slice(0,8)+'01';metricsFilters.to=t;}drill=null;paintMetrics();section.querySelector(`[data-metrics-period="${metricsPeriod}"]`)?.focus();return;}
   if(event.target.closest('[data-drill-close]')){drill=null;paintMetrics();return;}
   const envBtn=event.target.closest('[data-env]');
   if(envBtn){prefs.env=envBtn.dataset.env;savePrefs();applyEnvTheme();paint();return;}
   // ---- Frente C: drill-down dos contadores do Meu dia (lista exata,
   // em linha, sem modal; o botão "Ver todos" continua levando à lista) ----
   if(event.target.closest('[data-theme-toggle]')){if(globalThis.GeaneTheme)globalThis.GeaneTheme.toggle();else{prefs.theme=prefs.theme==='luxury-dark'?'luxury':'luxury-dark';savePrefs();}applyEnvTheme();paint();return;}
   const favSave=event.target.closest('[data-fav-save]');
   if(favSave){const name=($('metrics-fav-name')?.value||'').trim();if(!name){B.toast?.('Dê um nome ao filtro favorito.');return;}prefs.favorites=[...prefs.favorites.filter(f=>f.name!==name),{name,filters:{...metricsFilters},period:metricsPeriod,month:metricsMonth}];savePrefs();paintMetrics();B.toast?.('Filtro favorito salvo.');return;}
   const favLoad=event.target.closest('[data-fav-load]');
   if(favLoad){const fav=prefs.favorites[Number(favLoad.dataset.favLoad)];if(fav){metricsFilters={...fav.filters};metricsPeriod=['month','3m','6m','year','custom'].includes(fav.period)?fav.period:(fav.filters?.from||fav.filters?.to?'custom':'month');metricsMonth=fav.month&&fav.month!=='all'?fav.month:'';drill=null;paintMetrics();}return;}
   const favDelete=event.target.closest('[data-fav-delete]');
   if(favDelete){prefs.favorites=prefs.favorites.filter((_,i)=>i!==Number(favDelete.dataset.favDelete));savePrefs();paintMetrics();return;}
   if(event.target.closest('[data-metrics-clear]')){metricsFilters={from:'',to:'',procedure:'',origin:'',paymentMethod:''};metricsMonth='';metricsPeriod='month';drill=null;paintMetrics();return;}
   const draftCopy=event.target.closest('[data-draft-copy]');
   if(draftCopy){const draft=prefs.drafts.find(d=>d.id===draftCopy.dataset.draftCopy);if(draft){const done=()=>B.toast?.('Rascunho copiado. Cole na conversa da paciente.');if(navigator.clipboard?.writeText)navigator.clipboard.writeText(draft.text).then(done,()=>B.toast?.(draft.text));else B.toast?.(draft.text);}return;}
   const draftDelete=event.target.closest('[data-draft-delete]');
   if(draftDelete){prefs.drafts=prefs.drafts.filter(d=>d.id!==draftDelete.dataset.draftDelete);savePrefs();paint();return;}
   if(event.target.closest('[data-draft-add]')){prefs.drafts=[...prefs.drafts,{id:'rascunho-'+Date.now(),text:'Novo rascunho genérico — escreva aqui o texto que vale para qualquer paciente.'}];savePrefs();paint();return;}
   const cardMove=event.target.closest('[data-card-move]');
   if(cardMove){const order=orderedCards(),index=order.indexOf(cardMove.dataset.card),swap=index+Number(cardMove.dataset.cardMove);if(index>=0&&swap>=0&&swap<order.length){[order[index],order[swap]]=[order[swap],order[index]];prefs.cardOrder=order;savePrefs();paintMetrics();}return;}
   const askBtn=event.target.closest('[data-analytics-ask]');
   if(askBtn){const question=($('analytics-question')?.value||'').trim();if(!question){B.toast?.('Escreva a pergunta sobre os dados.');return;}analyticsDraft=question;analyticsLoading=true;paintMetrics();B.api('analytics-ask',{question,from:(metricsFilters.from&&metricsFilters.from>countingFromOf()?metricsFilters.from:countingFromOf()),to:metricsFilters.to||undefined}).then(value=>{analyticsAnswer=value;}).catch(error=>{analyticsAnswer={ok:false,error:error.message||'Não foi possível perguntar aos dados.'};}).finally(()=>{analyticsLoading=false;if(active&&screen==='metrics')paintMetrics();});return;}
   const relAction=event.target.closest('[data-rel-message],[data-rel-answer],[data-rel-sent],[data-rel-edit-task],[data-rel-later],[data-rel-note-task],[data-rel-plan-task],[data-rel-cancel-task],[data-rel-schedule-task],[data-rel-patient]');
   if(relAction){
    if(B.relationshipReady?.()){void B.relationshipAction?.(event);}
    else{void B.ensureRelationship?.().then(()=>{void B.relationshipAction?.(event);if(active&&screen==='dashboard')paintDay();}).catch(()=>{B.toast?.('Não foi possível carregar os contatos agora.');});}
    return;
   }
   const sentBtn=event.target.closest('[data-reminder-sent]');
   if(sentBtn){void toggleReminderSent(sentBtn.dataset.reminderSent);return;}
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
   if(wlBook){const item=(clinical?.waitlist||[]).find(w=>w.id===wlBook.dataset.agendaWaitlistBook);if(item)openEventForm('appointment',{on:item.preferredOn||agendaOn,time:item.preferredTime==='tarde'?'14:00':'09:00',personId:item.personId||'',patientName:item.patient||'',procedure:item.procedure||'',notes:item.notes||''});return;}
   const wlRemove=event.target.closest('[data-agenda-waitlist-remove]');
   if(wlRemove){try{await B.api('agenda-waitlist-remove',{id:wlRemove.dataset.agendaWaitlistRemove});await agendaRefresh();B.toast?.('Removido da lista de espera.');}catch(error){B.toast?.(error.message||'Não foi possível remover.');}return;}
   const cancelBack=event.target.closest('[data-grade-cancel-back],[data-grade-reschedule-back]');
   if(cancelBack){openSlotModal(cancelBack.dataset.gradeCancelBack||cancelBack.dataset.gradeRescheduleBack);return;}
   const slotBtn=event.target.closest('[data-grade-slot]');
   if(slotBtn){if(agendaSuppressClick){agendaSuppressClick=false;return;}openSlotModal(slotBtn.dataset.gradeSlot);return;}
   if(event.target.closest('[data-grade-slot-close]')){const isBackdrop=event.target.classList?.contains('grade-modal-backdrop');if(isBackdrop&&section.querySelector('#grade-event-form,#grade-cancel-form,#grade-reschedule-form')){B.toast?.('Formulário aberto: use Cancelar para fechar sem salvar.');return;}closeSlotModal();return;}
  });
  // ---- Reestruturação da Agenda: arrastar para reagendar e arrastar a
  // borda inferior para mudar a duração (a altura do slot é medida na
  // tela: 28px no Dia, 44px na Semana do computador). ----
  section.addEventListener('dragstart',event=>{
   const ev=event.target.closest('[data-grade-event-id]');
   if(!ev)return;
   event.dataTransfer.setData('text/plain',ev.dataset.gradeEventId);
   event.dataTransfer.effectAllowed='move';
  });
  section.addEventListener('dragover',event=>{
   const slot=event.target.closest('[data-agenda-daycol]');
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
   const slot=event.target.closest('[data-agenda-daycol]');
   if(!slot)return;
   event.preventDefault();
   const id=event.dataTransfer.getData('text/plain');
   if(!id||!agendaRowsById[id])return;
   if(slot.dataset.agendaDaycol!==agendaRowsById[id].on)openRescheduleConfirm(id,slot.dataset.agendaDaycol,agendaRowsById[id].time||'');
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
  // Auditoria 14/12/2026: a pergunta digitada em "Pergunte aos dados"
  // mora fora do DOM — repintura (sincronização, filtro, resposta)
  // não pode apagar o texto nem roubar o foco de quem está digitando.
  section.addEventListener('input',event=>{if(event.target.id==='analytics-question')analyticsDraft=event.target.value;});
  let agendaFilterTimer=null;
  section.addEventListener('input',event=>{
   const agendaFilter=event.target.closest('input[data-agenda-filter]');
   if(!agendaFilter)return;
   const key=agendaFilter.dataset.agendaFilter,value=agendaFilter.value;
   clearTimeout(agendaFilterTimer);
   agendaFilterTimer=setTimeout(()=>{
    agendaFilters[key]=value;paintAgenda();
    const again=section.querySelector(`input[data-agenda-filter="${key}"]`);
    if(again){again.focus();try{again.setSelectionRange(again.value.length,again.value.length);}catch{}}
   },180);
  });
  section.addEventListener('change',event=>{const agendaFilter=event.target.closest('[data-agenda-filter]');
  if(agendaFilter){if(agendaFilter.tagName==='INPUT')return;agendaFilters[agendaFilter.dataset.agendaFilter]=agendaFilter.value;paintAgenda();return;}
  const agendaCheck=event.target.closest('[data-agenda-filter-check]');
  if(agendaCheck){agendaFilters[agendaCheck.dataset.agendaFilterCheck]=agendaCheck.checked;paintAgenda();return;}
  if(event.target.id==='routine-agenda-date'&&event.target.value){agendaOn=event.target.value;paintAgenda();$('routine-agenda-date')?.focus();}if(event.target.id==='routine-metrics-month'){metricsMonth=event.target.value;metricsPeriod='month';drill=null;paintMetrics();$('routine-metrics-month')?.focus();}
  // ---- Frente C: filtros livres, personalização e rascunhos ----
  if(event.target.id==='metrics-from'||event.target.id==='metrics-to'){metricsFilters.from=$('metrics-from')?.value||'';metricsFilters.to=$('metrics-to')?.value||'';if(metricsFilters.from&&metricsFilters.to&&metricsFilters.from>metricsFilters.to){B.toast?.('A data inicial precisa ser anterior à data final.');return;}metricsPeriod='custom';drill=null;paintMetrics();$(event.target.id)?.focus();return;}
  if(event.target.id==='metrics-procedure'||event.target.id==='metrics-origin'||event.target.id==='metrics-payment'){metricsFilters.procedure=$('metrics-procedure')?.value||'';metricsFilters.origin=$('metrics-origin')?.value||'';metricsFilters.paymentMethod=$('metrics-payment')?.value||'';drill=null;paintMetrics();return;}
  if(event.target.id==='metrics-counting-from'){const value=event.target.value;if(!/^\d{4}-\d{2}-\d{2}$/.test(value)){B.toast?.('Escolha a data de início da contagem. Para contar tudo, escolha uma data antiga.');paintMetrics();return;}prefs.metricsCountingFrom=value;savePrefs();drill=null;paintMetrics();const saved=$('metrics-counting-saved');if(saved)saved.textContent='Salvo \u2713 '+new Intl.DateTimeFormat('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'}).format(new Date());globalThis.GeaneSavedIndicator?.show?.('metrics-counting-from',{});$('metrics-counting-from')?.focus();return;}
  if(event.target.id==='prefs-home-view'){prefs.homeView=event.target.value;savePrefs();B.toast?.('Página inicial salva.');return;}
  if(event.target.dataset.cardToggle!==undefined){const id=event.target.dataset.cardToggle;prefs.hiddenCards=event.target.checked?prefs.hiddenCards.filter(c=>c!==id):[...new Set([...prefs.hiddenCards,id])];savePrefs();paintMetrics();return;}
  if(event.target.dataset.draftText){const draft=prefs.drafts.find(d=>d.id===event.target.dataset.draftText);if(draft){draft.text=event.target.value;savePrefs();}return;}
 });
 }
 function scheduleRows(rows){
  return `<div class="routine-agenda-columns"><span>Horário</span><span>Paciente e atendimento</span><span>Situação</span></div><ul class="routine-agenda-list">${rows.map(row=>`<li><button type="button" class="routine-agenda-row" aria-label="${esc(row.time||'Sem horário')} · ${esc(row.patient)} · ${esc(row.title)} · ${esc(agendaStatus[row.status]||'A conferir')}" data-day-patient="${esc(row.personId)}" data-day-tab="appointments" data-appointment-id="${esc(row.id)}"><span>${esc(row.time||'Sem horário')}</span><span><strong>${esc(row.patient)}</strong><small>${esc(row.title)}</small></span><span class="routine-agenda-status routine-status" data-tone="${agendaTone[row.status]||'neutral'}">${esc(agendaStatus[row.status]||'A conferir')}</span></button></li>`).join('')}</ul>`;
 }
 function agendaFeedback(){return clinicalError?`<p class="day-empty" role="alert">${esc(clinicalError)}</p><button type="button" class="btn secondary" data-day-refresh>Tentar novamente</button>`:'<p class="day-empty" role="status">Consultando a agenda…</p>';}
 let agendaRowsById={};
 // Agenda no formato aprovado no compilado (Geane, 13/12/2026):
 // cabeçalho enxuto, Semana em colunas seg–sex com cartões (nomes
 // inteiros, status só pela cor), Dia em linha do tempo com a próxima
 // ação de cada atendimento e Mês em grade. Sem KPIs nem grade de
 // horários: o cartão é o atendimento, clicar abre o detalhe.
 function agendaCardTone(row){
  const G=globalThis.GeaneAgendaGrade;
  if((row.kind||'appointment')!=='appointment')return '';
  if(['cancelled','no_show','missed'].includes(row.status))return 'cancelled';
  if(G&&G.visitTypeOf&&G.visitTypeOf(row)==='first')return 'new';
  if(['confirmed','arrived','in_progress','completed','attended'].includes(row.status))return 'ok';
  return 'wait';
 }
 function agendaHourLabel(row){
  const G=globalThis.GeaneAgendaGrade;
  if(row.allDay)return 'Dia todo';
  if(!row.time)return 'Sem horário';
  const start=row.time.replace(':','h');
  const end=G&&G.agendaEventEnd?G.agendaEventEnd(row):null;
  // Compilado: intervalo quando dura mais de 1h (10h00–12h00), só o
  // início nos demais (09h00, 16h40).
  return end&&(row.durationMinutes||60)>60?`${start}–${end.replace(':','h')}`:start;
 }
 function paintAgenda(){
  if(!agendaOn)agendaOn=dayKey();
  if(agendaMode==='list')agendaMode='week';
  const G=globalThis.GeaneAgendaGrade;
  const write=B.canWrite?.()!==false;
  const host=$('routine-agenda');
  host.dataset.mode=agendaMode;
  agendaRowsById={};
  for(const row of clinical?.agenda||[])agendaRowsById[row.id]=row;
  const months=['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
  const weekdaysLong=['Domingo','Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado'];
  const dateOf=on=>new Date(on+'T12:00:00Z');
  let title='Agenda',sub='';
  if(agendaMode==='week'){
   const first=G?G.weekFirstDay(agendaOn):agendaOn,last=G?G.changeDay(first,6):agendaOn;
   const a=dateOf(first),b=dateOf(last);
   sub=a.getUTCMonth()===b.getUTCMonth()?`Semana de ${a.getUTCDate()} a ${b.getUTCDate()} de ${months[b.getUTCMonth()]} de ${b.getUTCFullYear()}`:`Semana de ${a.getUTCDate()} de ${months[a.getUTCMonth()]} a ${b.getUTCDate()} de ${months[b.getUTCMonth()]} de ${b.getUTCFullYear()}`;
  }else if(agendaMode==='day'){
   const d=dateOf(agendaOn);
   title=`${weekdaysLong[d.getUTCDay()]}, ${d.getUTCDate()} de ${months[d.getUTCMonth()]}`;
   const rows=agendaVisibleRows().filter(row=>row.on===agendaOn&&row.kind==='appointment'&&!['cancelled','no_show','missed'].includes(row.status));
   const toConfirm=rows.filter(row=>row.status==='scheduled').length;
   sub=clinical?`${rows.length} ${rows.length===1?'atendimento':'atendimentos'}${toConfirm?` · ${toConfirm} aguardando confirmação`:''}`:'';
  }else{
   const d=dateOf(agendaOn);
   sub=`${months[d.getUTCMonth()]} de ${d.getUTCFullYear()}`;
  }
  const tab=(mode,label)=>`<button type="button" class="ag-tab${agendaMode===mode?' on':''}" data-agenda-mode="${mode}" aria-pressed="${agendaMode===mode}">${label}</button>`;
  const head=`<header class="ag-head"><div class="ag-head-text"><h1>${esc(title)}</h1>${sub?`<p>${esc(sub)}</p>`:''}</div><div class="ag-head-actions"><div class="ag-tabs" role="group" aria-label="Visualização da agenda">${tab('week','Semana')}${tab('day','Dia')}${tab('month','Mês')}</div>${write?`<button type="button" class="btn ag-new-btn" data-agenda-new aria-haspopup="true" aria-expanded="${agendaMenu?'true':'false'}">+ Agendar</button>`:''}${agendaMenu?agendaNewMenu():''}</div></header>`;
  const nav=`<div class="ag-nav"><button type="button" class="ag-nav-btn" data-agenda-step="-1" aria-label="Período anterior">‹</button><button type="button" class="ag-nav-btn" data-agenda-step="today">Hoje</button><button type="button" class="ag-nav-btn" data-agenda-step="1" aria-label="Próximo período">›</button><input type="date" id="routine-agenda-date" class="ag-nav-date" aria-label="Data da agenda" value="${esc(agendaOn)}"><span class="ag-nav-spacer"></span><button type="button" class="ag-nav-btn" data-agenda-filters aria-expanded="${agendaFiltersOpen?'true':'false'}">${icon('search')}Filtros</button><button type="button" class="ag-nav-btn" data-agenda-settings-link>${icon('settings')}Configurar agenda</button></div>${agendaFiltersOpen?agendaFiltersPanel():''}`;
  let body='';
  if(!clinical)body=agendaFeedback();
  else if(agendaMode==='month')body=monthGrid();
  else if(agendaMode==='day')body=agendaDayTimeline();
  else body=agendaWeekColumns();
  // Painel/formulário aberto sobrevive à repintura (bug relatado pela
  // Geane em 13/12/2026: a telinha fechava sozinha): a sincronização
  // em segundo plano repinta a Agenda, e o innerHTML novo trazia o
  // modal vazio e escondido. O nó aberto é reaproveitado como está —
  // mesmo agendamento, mesmo formulário, mesmo texto digitado — e só
  // fecha em Fechar, Esc ou ao concluir uma ação.
  const openModal=host.querySelector('#grade-slot-modal:not(.hidden)');
  const keepModal=openModal&&openModal.innerHTML.trim()?openModal:null;
  const keepFocus=keepModal&&keepModal.contains(document.activeElement)?document.activeElement:null;
  const keepSel=keepFocus&&typeof keepFocus.selectionStart==='number'?[keepFocus.selectionStart,keepFocus.selectionEnd]:null;
  host.innerHTML=head+nav+`<section class="ag-body" aria-label="Agenda">${body}</section>${clinical?agendaWaitlist():''}<div class="grade-slot-modal hidden" id="grade-slot-modal" role="dialog" aria-modal="true" aria-labelledby="grade-slot-title"></div>`;
  if(keepModal){
   host.querySelector('#grade-slot-modal')?.replaceWith(keepModal);
   document.body.classList.add('grade-modal-open');
   if(keepFocus&&keepModal.contains(keepFocus)){try{keepFocus.focus({preventScroll:true});}catch{keepFocus.focus?.();}if(keepSel)try{keepFocus.setSelectionRange(keepSel[0],keepSel[1]);}catch{}}
  }
 }
 // Grade de horários (referência da Geane, 13/12/2026): eixo de horas
 // à esquerda, colunas por dia, bloco com altura proporcional à
 // duração e o horário livre como espaço vazio da grade — clicar no
 // vazio abre o agendamento naquele dia/hora. Identidade terrosa:
 // status pela cor do bloco, nome inteiro legível.
 function agendaFreeLabel(minutes){
  const h=Math.floor(minutes/60),m=minutes%60;
  return h&&m?`${h}h${String(m).padStart(2,'0')}`:h?`${h}h`:`${m}min`;
 }
 function agendaTimeGrid(days,{dayView=false}={}){
  const G=globalThis.GeaneAgendaGrade;
  const settings=agendaSettings();
  const write=B.canWrite?.()!==false;
  const visible=agendaExpandDays(agendaVisibleRows(),days);
  const all=agendaExpandDays(agendaRows(),days);
  // Expediente configurado, expandindo se houver atendimento fora dele.
  let start=settings.startMinutes,end=settings.endMinutes;
  for(const row of visible){const t=G?G.parseTime(row.time):null;if(t!==null){start=Math.min(start,t);end=Math.max(end,t+(G?G.eventDurationMinutes(row):60));}}
  start=Math.floor(start/60)*60;end=Math.ceil(end/60)*60;
  
  const today=dayKey();
  const weekdays=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
  const hours=[];
  for(let m=start;m<end;m+=60)hours.push(`<span class="ag-ghour" data-gtop="${(m-start)/10}">${String(Math.floor(m/60)).padStart(2,'0')}h00</span>`);
  const cols=days.map(on=>{
   const date=new Date(on+'T12:00:00Z');
   const dow=date.getUTCDay();
   const holiday=settings.holidays.includes(on);
   const weekend=dow===0||dow===6;
   const working=settings.workingDays.includes(dow)&&!holiday;
   // Fim de semana aparece na grade e agenda como dia normal (a Geane
   // atende alguns sábados); feriado continua indicado e sem clique,
   // e folga em dia de semana continua folga.
   const bookable=!holiday&&(working||weekend);
   const dayRows=visible.filter(row=>row.on===on);
   const timed=dayRows.filter(row=>!row.allDay&&row.time);
   const untimed=dayRows.filter(row=>row.allDay||!row.time);
   const free=bookable&&G?G.freeIntervals(all,on,{startMinutes:settings.startMinutes,endMinutes:settings.endMinutes,minMinutes:settings.slotMinutes||30}):[];
   const freeTotal=free.reduce((sum,item)=>sum+item.minutes,0);
   const chips=untimed.map(row=>`<button type="button" class="ag-chip ${agendaCardTone(row)}" data-grade-slot="${esc(row.id)}" title="${esc(row.patient||row.title)} · ${esc(row.title)}">${esc(row.allDay?'Dia todo · ':'')}${esc(row.patient||row.title)}</button>`).join('');
   // Camada clicável dos espaços livres (blocos de 30 min do expediente).
   let slots='';
   if(write&&bookable){
    for(let m=settings.startMinutes;m<settings.endMinutes;m+=30){
     const time=G.minutesLabel(m);
     slots+=`<button type="button" class="ag-gslot" data-gtop="${(m-start)/10}" data-grade-slot-open data-grade-slot-on="${on}" data-grade-slot-time="${time}" aria-label="Horário livre ${time} — agendar" title="Livre · ${time.replace(':','h')} — clique para agendar"></button>`;
    }
   }
   const blocks=(G?G.gridLayout(timed,on,{startMinutes:start,endMinutes:end}):[]).map(block=>{
    const row=block.row,tone=agendaCardTone(row);
    const statusLabel=row.kind==='appointment'?(agendaStatus[row.status]||'A conferir'):(G?G.eventToneLabel(row):'');
    const extra=(row.procedures||[]).length>1?` +${(row.procedures||[]).length-1}`:'';
    const range=`${block.startTime.replace(':','h')}–${block.endTime.replace(':','h')}`;
    const name=row.patient||row.title;
    const sub=row.patient?row.title:statusLabel;
    const short=block.height<45;
    const patient=(clinical?.patients||[]).find(p=>p.id===row.personId);
    const needsWhats=dayView&&row.kind==='appointment'&&row.status==='scheduled'&&patient?.phone;
    const whats=needsWhats&&G.whatsappLink?G.whatsappLink(patient.phone,`Olá, ${row.patient}! Confirmando seu atendimento de hoje${row.time?` às ${row.time}`:''} — ${row.title}.`):null;
    const action=whats?`<a class="ag-gact" href="${esc(whats)}" target="_blank" rel="noopener">WhatsApp</a>`:'';
    return `<div class="ag-gblock ${tone}${short?' short':''}" draggable="true" data-grade-event-id="${esc(row.id)}" data-gtop="${Math.round(block.top/10)}" data-gspan="${Math.max(1,Math.round(block.height/10))}" data-glane="${Math.min(3,block.lane)}" data-glanes="${Math.min(4,block.lanes)}" title="${esc(range)} · ${esc(name)} · ${esc(sub)} · ${esc(statusLabel)}"><button type="button" class="ag-gmain" data-grade-slot="${esc(row.id)}" aria-label="${esc(range)} · ${esc(name)} · ${esc(sub)} · ${esc(statusLabel)}"><span class="ag-ghour-label">${esc(range)}</span><b>${esc(name)}</b>${short?'':`<span class="ag-gsub">${esc(sub)}${extra}</span>`}</button>${action}</div>`;
   }).join('');
   const freeNote=bookable?`<span class="ag-dh-free">${freeTotal?`${agendaFreeLabel(freeTotal)} livres`:'sem horário livre'}</span>`:`<span class="ag-dh-free">${holiday?'feriado':'folga'}</span>`;
   return `<div class="ag-gcol${weekend?' weekend':''}${on===today?' today':''}" data-agenda-daycol="${on}"><div class="ag-gdh"><span>${weekdays[dow]} · ${date.getUTCDate()}${on===today?' · hoje':''}</span><span class="ag-gcount">${timed.length+untimed.length}</span>${freeNote}</div>${chips?`<div class="ag-chips">${chips}</div>`:''}<div class="ag-gbody" data-grows="${(end-start)/30}">${slots}${blocks}</div></div>`;
  }).join('');
  return `<div class="ag-grid${dayView?' ag-grid-day':''}" data-cols="${days.length}"><div class="ag-gaxis"><div class="ag-gdh ag-gdh-axis"></div><div class="ag-gaxis-body" data-grows="${(end-start)/30}">${hours.join('')}</div></div>${cols}</div><footer class="ag-legend"><span><i class="ag-i-ok"></i>Confirmado</span><span><i class="ag-i-wait"></i>Aguardando confirmação</span><span><i class="ag-i-new"></i>Primeira vez</span><span><i class="ag-i-free"></i>Livre — clique no espaço vazio para agendar</span></footer>`;
 }
 function agendaWeekColumns(){
  const G=globalThis.GeaneAgendaGrade;
  const first=G?G.weekFirstDay(agendaOn):agendaOn;
  // Semana inteira visível, segunda a domingo: sábado funciona como
  // dia normal de atendimento e domingo aparece também.
  const days=Array.from({length:7},(_,index)=>G?G.changeDay(first,index):first);
  return agendaTimeGrid(days);
 }
 function agendaDayTimeline(){
  return agendaTimeGrid([agendaOn],{dayView:true});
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
  const write=B.canWrite?.()!==false;
  return `<section class="grade-waitlist" aria-label="Lista de espera"><header><h3>Lista de espera</h3>${write?`<button type="button" class="btn secondary" data-agenda-waitlist-add>${icon('plus')}Adicionar</button>`:''}</header>${list.length?`<ul>${list.map(item=>`<li><div><strong>${esc(item.patient)}</strong><span>${esc(item.procedure||'Procedimento a combinar')}${item.preferredTime?` · prefere ${esc(item.preferredTime)}`:''}${item.preferredOn?` · ${esc(item.preferredOn)}`:''}</span></div>${write?`<div class="grade-waitlist-actions"><button type="button" class="btn secondary" data-agenda-waitlist-book="${esc(item.id)}">Agendar</button><button type="button" class="rel-link" data-agenda-waitlist-remove="${esc(item.id)}" aria-label="Remover ${esc(item.patient)} da lista de espera">Remover</button></div>`:''}</li>`).join('')}</ul>`:'<p class="day-empty">Nenhuma paciente na lista de espera.</p>'}</section>`;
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
  const write=B.canWrite?.()!==false;
  const actions=isAppointment?[
   write&&row.status==='scheduled'?action('confirm','check','Confirmar presença','primary'):'',
   action('chart','home','Abrir ficha','primary'),
   whats?`<a class="btn btn-wa" href="${esc(whats)}" target="_blank" rel="noopener">${icon('whatsapp')}WhatsApp</a>`:'',
   write?action('reschedule','calendar','Reagendar'):'',
   write?action('cancel','close','Cancelar'):'',
   write&&row.status==='confirmed'?action('arrived','users','Paciente chegou'):'',
   write&&['confirmed','arrived'].includes(row.status)?action('start','file','Iniciar atendimento'):'',
   write?action('edit','reset','Editar'):'',
   write&&row.status!=='no_show'?action('noshow','warning','Não compareceu'):'',
   action('documents','archive','Documentos'),
   action('finance','chart','Financeiro'),
  ].filter(Boolean).join(''):write?[action('edit','reset','Editar'),action('cancel','close','Cancelar')].join(''):'';
  modal.innerHTML=`<div class="grade-modal-backdrop"></div><div class="grade-modal grade-modal-wide" role="document"><p class="eyebrow grade-modal-eyebrow">${esc(dateLabel)}</p><h2 id="grade-slot-title">${esc(row.patient||row.title)}</h2><p class="grade-modal-line">${row.allDay?'Dia todo':esc(row.time||'Sem horário')}${end?` – ${esc(end)}`:''} · ${esc(row.title)}</p><p><span class="grade-event-seal" data-grade-tone="${tone}">${esc(label)}</span>${visit?` <span class="grade-event-seal grade-seal-soft">${esc(visit)}</span>`:''}${row.recurrenceId?` <span class="grade-event-seal grade-seal-soft">Recorrente</span>`:''}</p>${isAppointment?`<dl class="grade-detail-list">${(row.procedures||[]).length?`<div><dt>Procedimentos</dt><dd>${esc(row.procedures.join(', '))}</dd></div>`:''}${row.professional?`<div><dt>Profissional</dt><dd>${esc(row.professional)}</dd></div>`:''}${row.room?`<div><dt>Sala / recurso</dt><dd>${esc(row.room)}</dd></div>`:''}${phone?`<div><dt>Telefone</dt><dd>${esc(phone)}</dd></div>`:''}${patient?`<div><dt>Financeiro</dt><dd>${patient.total_spent_calculated?'Total já investido: '+money(patient.total_spent_calculated):'Sem valores registrados'}</dd></div>`:''}</dl>`:''}${row.location?`<p class="grade-modal-line">Local: ${esc(row.location)}</p>`:''}${row.notes?`<p class="grade-modal-line">Observações: ${esc(row.notes)}</p>`:''}${history.length?`<details class="grade-history"><summary>Histórico de reagendamentos (${history.length})</summary><ul>${history.map(h=>`<li>${esc(h.note||'Alteração')}${h.from?` — de ${esc(h.from.on)} ${esc(h.from.time||'')} para ${esc(h.to?.on||'')} ${esc(h.to?.time||'')}`:''}</li>`).join('')}</ul></details>`:''}<div class="grade-modal-actions">${actions}<button type="button" class="btn secondary" data-grade-slot-close>Fechar</button></div></div>`;
  showSlotModal(modal);
  modal.querySelector('.grade-modal-actions .btn.primary')?.focus();
 }
 function showSlotModal(modal){modal.classList.remove('hidden');document.body.classList.add('grade-modal-open');}
 function closeSlotModal(){const modal=$('grade-slot-modal');document.body.classList.remove('grade-modal-open');if(!modal)return;modal.classList.add('hidden');modal.innerHTML='';agendaFormCtx=null;}
 async function agendaAction(action,id){
  const row=agendaRowsById[id];
  if(!row)return;
  if(action==='edit'){openEventForm(row.kind,{on:row.on,time:row.time||''},row);return;}
  if(action==='reschedule'){openRescheduleForm(id);return;}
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
 // Busca de paciente com sugestões ao digitar (pedido da Geane,
 // 13/12/2026): campo único, a janela nunca fecha sozinha durante a
 // digitação/seleção; nome novo vira cadastro rápido ao salvar.
 function setupPatientSearch(form,patients){
  const search=form.querySelector('#grade-form-patient-search');
  if(!search)return;
  const hiddenId=form.querySelector('#grade-form-patient');
  const hiddenNew=form.querySelector('#grade-form-new-patient');
  const hiddenName=form.querySelector('#grade-form-new-name');
  const list=form.querySelector('#grade-form-patient-list');
  const note=form.querySelector('#grade-form-patient-note');
  const newFields=form.querySelector('#grade-form-new-fields');
  const plan=form.querySelector('#grade-form-planning');
  let highlight=-1,options=[];
  const setNote=text=>{if(note)note.textContent=text;};
  const hideList=()=>{list.hidden=true;list.innerHTML='';options=[];highlight=-1;search.setAttribute('aria-expanded','false');};
  const clearSelection=()=>{hiddenId.value='';hiddenNew.value='';hiddenName.value='';if(newFields)newFields.hidden=true;if(plan)plan.innerHTML='';};
  const selectPatient=patient=>{hiddenId.value=patient.id;hiddenNew.value='';hiddenName.value='';search.value=patient.name;if(newFields)newFields.hidden=true;if(plan)plan.innerHTML=agendaPatientPlanning(patient.id);setNote('Paciente selecionada. Para trocar, apague e digite outro nome.');hideList();search.focus();};
  const selectNew=name=>{hiddenId.value='';hiddenNew.value='1';hiddenName.value=name;search.value=name;if(newFields)newFields.hidden=false;if(plan)plan.innerHTML='';setNote('Nova paciente: será criada ao salvar o atendimento, sem sair da Agenda.');hideList();form.querySelector('[name="newPhone"]')?.focus();};
  const render=()=>{
   const query=search.value.trim(),folded=fold(query);
   if(!folded){hideList();return;}
   const digits=query.replace(/\D/g,'');
   const matches=patients.filter(p=>fold(p.name).includes(folded)||(digits.length>=4&&String(p.phone||'').replace(/\D/g,'').includes(digits)))
    .sort((a,b)=>(fold(a.name).startsWith(folded)?0:1)-(fold(b.name).startsWith(folded)?0:1)||a.name.localeCompare(b.name,'pt-BR')).slice(0,8);
   const exact=matches.some(p=>fold(p.name)===folded);
   options=[...matches.map(p=>({type:'patient',patient:p})),...(exact?[]:[{type:'new',name:query}])];
   highlight=options.length?0:-1;
   list.innerHTML=(matches.length?matches.map((p,i)=>`<li role="option" id="grade-patient-option-${i}" data-patient-option="${i}" aria-selected="${i===highlight}"><strong>${esc(p.name)}</strong>${p.phone?`<small>${esc(p.phone)}</small>`:''}</li>`).join(''):'<li class="grade-patient-empty">Nenhuma paciente encontrada com esse nome.</li>')
    +(exact?'':`<li role="option" class="grade-patient-new" data-patient-option="${matches.length}" aria-selected="${highlight===matches.length}">+ Nova paciente: <strong>${esc(query)}</strong></li>`);
   list.hidden=false;search.setAttribute('aria-expanded','true');
  };
  const choose=index=>{const option=options[index];if(!option)return;if(option.type==='patient')selectPatient(option.patient);else selectNew(option.name);};
  search.addEventListener('input',()=>{
   if(hiddenNew.value==='1'){hiddenName.value=search.value.trim();render();return;}
   if(hiddenId.value){const selected=patients.find(p=>p.id===hiddenId.value);if(!selected||search.value!==selected.name){clearSelection();setNote('Digite o nome e escolha nas sugestões — ou cadastre uma nova, sem sair da Agenda.');}}
   render();
  });
  // Clicar/focar no campo não abre lista nenhuma: sugestões só ao digitar.
  search.addEventListener('keydown',event=>{
   if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();if(list.hidden){render();return;}if(!options.length)return;highlight=(highlight+(event.key==='ArrowDown'?1:-1)+options.length)%options.length;[...list.querySelectorAll('[data-patient-option]')].forEach(el=>el.setAttribute('aria-selected',String(Number(el.dataset.patientOption)===highlight)));try{list.querySelector(`[data-patient-option="${highlight}"]`)?.scrollIntoView({block:'nearest'});}catch{}}
   else if(event.key==='Enter'&&!list.hidden&&highlight>=0){event.preventDefault();choose(highlight);}
   else if(event.key==='Escape'&&!list.hidden){event.preventDefault();event.stopPropagation();hideList();}
   else if(event.key==='Tab'){hideList();}
  });
  list.addEventListener('mousedown',event=>{const item=event.target.closest('[data-patient-option]');if(!item)return;event.preventDefault();choose(Number(item.dataset.patientOption));});
  form.addEventListener('mousedown',event=>{if(!event.target.closest('.grade-patient-combo'))hideList();});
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
  const currentPatient=patients.find(p=>p.id===(row?.personId||preset.personId))||(preset.patientName?patients.find(p=>fold(p.name)===fold(preset.patientName)):null)||null;
  const presetNewName=!currentPatient&&preset.patientName?preset.patientName:'';
  const catalog=(clinical?.procedure_catalog||[]).map(item=>item.label||item.name).filter(Boolean);
  const procedures=row?.procedures||(preset.procedure?[preset.procedure]:[]);
  const title=isAppointment?(row?.title||procedures[0]||''):(row?.title||'');
  const duration=row?.durationMinutes||settings.defaultDuration||60;
  const end=G.endTime?G.endTime(time,duration):null;
  const field=(label,control)=>`<label class="grade-field">${label}${control}</label>`;
  const input=(name,value,attrs)=>`<input name="${name}" value="${esc(value??'')}" ${attrs||''}>`;
  const select=(name,options,current)=>`<select name="${name}">${options.map(([v,l])=>`<option value="${esc(v)}"${String(v)===String(current)?' selected':''}>${esc(l)}</option>`).join('')}</select>`;
  const formFields=isAppointment?`
   ${`<div class="grade-field grade-patient-field"><span>Paciente *</span><span class="grade-patient-combo"><input type="text" id="grade-form-patient-search" value="${esc(currentPatient?.name||presetNewName)}" placeholder="Digite o nome da paciente" autocomplete="off" maxlength="120" role="combobox" aria-expanded="false" aria-controls="grade-form-patient-list" aria-autocomplete="list"><input type="hidden" name="personId" id="grade-form-patient" value="${esc(currentPatient?.id||'')}"><input type="hidden" name="newName" id="grade-form-new-name" value="${esc(presetNewName)}"><input type="hidden" id="grade-form-new-patient" value="${presetNewName?'1':''}"><ul class="grade-patient-suggestions" id="grade-form-patient-list" role="listbox" hidden></ul></span><span class="grade-form-note" id="grade-form-patient-note">${currentPatient?'Paciente selecionada. Para trocar, apague e digite outro nome.':presetNewName?'Nova paciente: será criada ao salvar o atendimento, sem sair da Agenda.':'Digite o nome e escolha nas sugestões — ou cadastre uma nova, sem sair da Agenda.'}</span><span id="grade-form-new-fields"${presetNewName?'':' hidden'}>${input('newPhone','','placeholder="Telefone da nova paciente (opcional)" maxlength="20"')}<span class="grade-form-note">Cadastro rápido: a paciente será criada ao salvar o atendimento.</span></span></div>`}
   ${row?`<input type="hidden" name="status" value="${esc(row.status)}">`:''}
   <div id="grade-form-planning" class="grade-planning">${agendaPatientPlanning(row?.personId||'')}</div>
   ${field('Tipo de atendimento',`<span class="grade-radios">${[['first','Primeira consulta'],['return','Retorno'],['patient','Paciente']].map(([v,l])=>`<label><input type="radio" name="visitType" value="${v}"${(row?.visitType||'patient')===v?' checked':''}> ${l}</label>`).join('')}</span><span class="grade-form-note">Sem marcar nada, é paciente que já faz tratamento.</span>`)}
   ${field('Procedimentos',catalog.length?`<span class="grade-checks">${catalog.map(name=>`<label><input type="checkbox" name="procedures" value="${esc(name)}"${procedures.some(p=>fold(p)===fold(name))?' checked':''}> ${esc(name)}</label>`).join('')}</span>`:'<span class="grade-form-note">Catálogo indisponível.</span>')}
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
   ${field('Observações',`<textarea name="notes" rows="2" maxlength="2000">${esc(row?.notes||preset.notes||'')}</textarea>`)}
  `;
  const extras=kind==='block'?`<label class="grade-check"><input type="checkbox" name="blocksAvailability" checked> Bloqueia a disponibilidade neste horário</label>`
   :kind==='personal'?`<label class="grade-check"><input type="checkbox" name="private" checked> Compromisso privado — sem autorização, aparece só como "Indisponível"</label><label class="grade-check"><input type="checkbox" name="blocksAvailability" checked> Bloqueia a disponibilidade neste horário</label>`
   :kind==='professional'?`<label class="grade-check"><input type="checkbox" name="blocksAvailability" checked> Bloqueia a disponibilidade neste horário</label>`
   :'';
  const recurrence=(!isAppointment&&kind!=='vacation')?`<fieldset class="grade-fieldset"><legend>Recorrência</legend>${field('Frequência',select('recurrenceFrequency',[['','Não se repete'],['daily','Diária'],['weekly','Semanal'],['biweekly','Quinzenal'],['monthly','Mensal'],['yearly','Anual'],['custom','Personalizada (dias da semana)']],''))}<span class="grade-checks" data-agenda-weekdays hidden>${['dom','seg','ter','qua','qui','sex','sáb'].map((d,i)=>`<label><input type="checkbox" name="weekdays" value="${i}"> ${d}</label>`).join('')}</span><div class="grade-form-row">${field('Até',input('recurrenceEndOn','','type="date"'))}${field('ou repetições',input('recurrenceCount','','type="number" min="2" max="366" placeholder="Ex.: 12"'))}</div></fieldset>`:'';
  const confirm=isAppointment?`<fieldset class="grade-fieldset"><legend>Confirmação e lembrete</legend><label class="grade-check"><input type="checkbox" name="confirmNow"> Confirmar atendimento ao salvar</label><p class="grade-form-note">O lembrete segue a rotina de confirmação da clínica; nada é enviado automaticamente ao salvar.</p></fieldset>`:'';
  const titles={appointment:'Novo atendimento',block:'Bloquear horário',personal:'Compromisso pessoal',professional:'Compromisso profissional',vacation:'Férias ou ausência'};
  modal.innerHTML=`<div class="grade-modal-backdrop" data-grade-slot-close></div><div class="grade-modal grade-modal-wide" role="document"><p class="eyebrow grade-modal-eyebrow">${esc(G?G.intervalLabel('day',on):on)}</p><h2 id="grade-slot-title">${row?'Editar — ':''}${esc(titles[kind]||'Novo item')}</h2><form id="grade-event-form" data-agenda-kind="${kind}" data-agenda-existing="${esc(row?.id||'')}"><div class="grade-form-body">${formFields}${common}${extras}${recurrence}${confirm}<p class="grade-form-conflict hidden" id="grade-form-conflict" role="alert"></p><label class="grade-check hidden" id="grade-form-allow-wrap"><input type="checkbox" name="allowOverlap"> Salvar mesmo assim (encaixe autorizado pela clínica)</label></div><footer class="grade-modal-actions"><button type="submit" class="btn primary">Salvar</button><button type="button" class="btn secondary" data-grade-slot-close>Cancelar</button></footer></form></div>`;
  showSlotModal(modal);
  const form=$('grade-event-form');
  agendaFormCtx={kind,existingId:row?.id||null};
  form.addEventListener('change',event=>{
   if(event.target.name==='time'||event.target.name==='durationMinutes'){const endEl=form.querySelector('[data-agenda-end-preview]');if(endEl&&G.endTime){const endV=G.endTime(form.elements.time?.value,Number(form.elements.durationMinutes?.value||60));endEl.textContent=endV||'—';}}
   if(event.target.name==='recurrenceFrequency'){const box=form.querySelector('[data-agenda-weekdays]');if(box)box.hidden=!['weekly','biweekly','custom'].includes(event.target.value);}
  });
  form.addEventListener('input',event=>{
   if(event.target.name==='procedures'){const checked=[...form.querySelectorAll('input[name="procedures"]:checked')].map(n=>n.value);const titleEl=form.elements.title;if(titleEl&&checked.length)titleEl.value=checked[0]+(checked.length>1?` +${checked.length-1}`:'');}
  });
  form.onsubmit=async event=>{event.preventDefault();await submitAgendaForm(form);};
  setupPatientSearch(form,patients);
  form.querySelector('#grade-form-patient-search,[name="title"],[name="on"],[name="time"]')?.focus();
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
    if(form.querySelector('#grade-form-new-patient')?.value==='1'){
     const name=String(values.get('newName')||'').trim();
     if(!name){B.toast?.('Informe o nome da nova paciente.');form.querySelector('#grade-form-patient-search')?.focus();return;}
     const record=await B.api('create',{cells:['Agendados',name,String(values.get('newPhone')||''),'Cadastro rápido pela Agenda.','',''],crmStage:'scheduled'});
     personId=record.person_id||record.id;
     await loadClinical(true);
    }else if(!personId){
     B.toast?.('Escolha a paciente nas sugestões ou cadastre uma nova.');
     form.querySelector('#grade-form-patient-search')?.focus();
     return;
    }
    const procedures=[...form.querySelectorAll('input[name="procedures"]:checked')].map(n=>n.value);
    const status=form.elements.confirmNow?.checked?'confirmed':(values.get('status')||'scheduled');
    const payload={id:existingId||undefined,title:String(values.get('title')||procedures[0]||'Atendimento').trim(),scheduledOn:values.get('on'),scheduledTime:values.get('time'),status,notes:String(values.get('notes')||''),durationMinutes:Number(values.get('durationMinutes')||60),visitType:values.get('visitType')||'patient',procedures,professional:values.get('professional')||'',room:values.get('room')||''};
    await B.api('agenda-appointment-save',{requestId:agendaRequestId(),personId,appointment:payload,allowOverlap});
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
  modal.innerHTML=`<div class="grade-modal-backdrop" data-grade-slot-close></div><div class="grade-modal" role="document"><p class="eyebrow grade-modal-eyebrow">${esc(G?G.intervalLabel('day',row.on):row.on)}</p><h2 id="grade-slot-title">${noShow?'Não compareceu':'Cancelar atendimento'}</h2><p class="grade-modal-line">${esc(row.time||'Dia todo')} · ${esc(row.patient||row.title)} · ${esc(row.title)}</p><form id="grade-cancel-form"><div class="grade-form-body"><label class="grade-field">Motivo *<textarea name="reason" rows="2" required maxlength="500" placeholder="Ex.: paciente pediu para remarcar"></textarea></label><label class="grade-check"><input type="checkbox" name="noShow"${noShow?' checked':''}> A paciente não compareceu (sem aviso)</label><p class="grade-form-note">Cancelar não apaga a contratação nem consome sessões. O horário liberado pode ir para a lista de espera.</p><p class="grade-form-result hidden" id="grade-cancel-result" role="status"></p></div><footer class="grade-modal-actions"><button type="submit" class="btn primary">Confirmar</button><button type="button" class="btn secondary" data-grade-cancel-back="${esc(rowId)}">Voltar</button></footer></form></div>`;
  showSlotModal(modal);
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
 function openRescheduleForm(rowId){
  const modal=$('grade-slot-modal'),row=agendaRowsById[rowId];
  if(!modal||!row||B.canWrite?.()===false)return;
  const G=globalThis.GeaneAgendaGrade;
  modal.innerHTML=`<div class="grade-modal-backdrop" data-grade-slot-close></div><div class="grade-modal" role="document"><p class="eyebrow grade-modal-eyebrow">Reagendar</p><h2 id="grade-slot-title">${esc(row.patient||row.title)}</h2><p class="grade-modal-line">${esc(row.title)} · agora: ${esc(G?G.intervalLabel('day',row.on):row.on)}${row.time?` às ${esc(row.time)}`:''}</p><form id="grade-reschedule-pick-form"><div class="grade-form-body"><label class="grade-field">Nova data *<input type="date" name="newOn" value="${esc(row.on)}" required></label><label class="grade-field">Novo horário *<input type="time" name="newTime" value="${esc(row.time||'09:00')}" required></label></div><footer class="grade-modal-actions"><button type="submit" class="btn primary">Continuar</button><button type="button" class="btn secondary" data-grade-reschedule-back="${esc(rowId)}">Voltar</button></footer></form></div>`;
  showSlotModal(modal);
  const form=$('grade-reschedule-pick-form');
  form.onsubmit=event=>{event.preventDefault();const values=new FormData(form);openRescheduleConfirm(rowId,String(values.get('newOn')||row.on),String(values.get('newTime')||row.time||''),true);};
  form.querySelector('[name="newOn"]')?.focus();
 }
 function openRescheduleConfirm(rowId,newOn,newTime,backToDetail=false){
  const modal=$('grade-slot-modal'),row=agendaRowsById[rowId];
  if(!modal||!row)return;
  const G=globalThis.GeaneAgendaGrade;
  const oldLabel=`${G?G.intervalLabel('day',row.on):row.on}${row.time?` às ${row.time}`:''}`;
  const newLabel=`${G?G.intervalLabel('day',newOn):newOn}${newTime?` às ${newTime}`:''}`;
  const scopeField=row.recurrenceId?`<label class="grade-field">Aplicar a<select name="scope"><option value="single">Só este evento</option><option value="following">Este e os próximos</option><option value="series">Toda a série</option></select></label>`:'';
  modal.innerHTML=`<div class="grade-modal-backdrop" data-grade-slot-close></div><div class="grade-modal" role="document"><p class="eyebrow grade-modal-eyebrow">Reagendar</p><h2 id="grade-slot-title">${esc(row.patient||row.title)}</h2><p class="grade-modal-line">${esc(row.title)}</p><form id="grade-reschedule-form"><div class="grade-form-body"><p>De: <strong>${esc(oldLabel)}</strong></p><p>Para: <strong>${esc(newLabel)}</strong></p>${scopeField}<p class="grade-form-conflict hidden" id="grade-reschedule-conflict" role="alert"></p><label class="grade-check hidden" id="grade-reschedule-allow-wrap"><input type="checkbox" name="allowOverlap"> Mover mesmo assim (encaixe autorizado pela clínica)</label></div><footer class="grade-modal-actions"><button type="submit" class="btn primary">Confirmar reagendamento</button>${backToDetail?`<button type="button" class="btn secondary" data-grade-reschedule-back="${esc(rowId)}">Manter como está</button>`:'<button type="button" class="btn secondary" data-grade-slot-close>Manter como está</button>'}</footer></form></div>`;
  showSlotModal(modal);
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
  showSlotModal(modal);
  const form=$('grade-resize-form');
  form.onsubmit=async event=>{
   event.preventDefault();
   try{
    if(row.kind==='appointment'){
     await B.api('agenda-appointment-save',{requestId:agendaRequestId(),personId:row.personId,appointment:{id:row.id,title:row.title,scheduledOn:row.on,scheduledTime:row.time,status:row.status,durationMinutes:newDuration,visitType:row.visitType||'patient',procedures:row.procedures||[],professional:row.professional||'',room:row.room||''},allowOverlap:true});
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
  showSlotModal(modal);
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
 // ---- Início enxuto (decisão da Geane, 13/12/2026): atendimentos de
 // hoje, lembretes de mensagens agrupados (aniversário, pós-procedimento
 // e confirmação de agenda) e, no fim, o faturamento do dia. Saíram o
 // resumo da agenda/KPIs, "Precisa da sua atenção", o resumo da gestão e
 // as sessões pagas a executar desta tela. Tudo é derivado dos dados já
 // carregados (clinical/finance) — nenhuma paciente é inventada. A data
 // de nascimento só entra quando o estado carregado a traz (birthDate);
 // sem esse campo, o grupo de aniversário fica vazio em vez de chutar.
 const addDays=(key,n)=>{const d=new Date(key+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
 // Dias úteis (decisão da Geane, 13/12/2026): mensagem só cai em dia
 // útil. Confirmação de agenda e aniversário antecipam para o dia útil
 // anterior (quem atende na segunda ou depois de feriado é confirmado
 // na sexta); pós-procedimento empurra para o próximo dia útil. Dia
 // útil = dia de funcionamento configurado na agenda, fora feriado
 // nacional e feriado configurado na agenda.
 const easterSunday=year=>{const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),month=Math.floor((h+l-7*m+114)/31),day=((h+l-7*m+114)%31)+1;return `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;};
 const nationalHolidays=year=>{const easter=easterSunday(year);return new Set([`${year}-01-01`,`${year}-04-21`,`${year}-05-01`,`${year}-09-07`,`${year}-10-12`,`${year}-11-02`,`${year}-11-15`,`${year}-11-20`,`${year}-12-25`,addDays(easter,-48),addDays(easter,-47),addDays(easter,-2),addDays(easter,60)]);};
 const holidayCache=new Map();
 const isNationalHoliday=key=>{const year=Number(key.slice(0,4));if(!holidayCache.has(year))holidayCache.set(year,nationalHolidays(year));return holidayCache.get(year).has(key);};
 function businessDayHelpers(){
  const settings=agendaSettings();
  const working=new Set(Array.isArray(settings.workingDays)&&settings.workingDays.length?settings.workingDays:[1,2,3,4,5]);
  const configured=new Set((settings.holidays||[]).map(value=>String(value).slice(0,10)));
  const isBusinessDay=key=>working.has(new Date(key+'T12:00:00Z').getUTCDay())&&!isNationalHoliday(key)&&!configured.has(key);
  const shift=(key,step)=>{let cursor=key;for(let guard=0;guard<31&&!isBusinessDay(cursor);guard++)cursor=addDays(cursor,step);return cursor;};
  return {isBusinessDay,prevBusinessDay:key=>shift(addDays(key,-1),-1),nextBusinessDay:key=>shift(key,1),sameOrPrevBusinessDay:key=>shift(key,-1)};
 }
 const weekdayLabel=value=>new Intl.DateTimeFormat('pt-BR',{weekday:'long',timeZone:'America/Sao_Paulo'}).format(new Date(value+'T12:00:00Z'));
 const homeDateLabel=value=>{const text=new Intl.DateTimeFormat('pt-BR',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'America/Sao_Paulo'}).format(new Date(value+'T12:00:00Z'));return text.charAt(0).toUpperCase()+text.slice(1);};
 const shortDayLabel=value=>new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'2-digit',timeZone:'America/Sao_Paulo'}).format(new Date(value+'T12:00:00Z'));
 function whatsappHref(phone,text){
  let digits=String(phone||'').replace(/\D/g,'');
  if([10,11].includes(digits.length))digits='55'+digits;
  return /^55\d{10,11}$/.test(digits)?'https://wa.me/'+digits+'?text='+encodeURIComponent(text||''):null;
 }
 const firstNameOf=name=>String(name||'').trim().split(/\s+/)[0]||'';
 const contactBlocked=patient=>['do_not_contact','no_interest'].includes(patient?.contact_preference);
 function catalogLabelOf(key,name){
  const wanted=fold(key)||fold(name);
  const found=(clinical?.procedure_catalog||[]).find(item=>[item.id,item.key,item.label,item.name].some(field=>field&&fold(field)===wanted));
  return found?.label||found?.name||name||key||'Procedimento';
 }
 // Confirmação de agenda (Geane, 15/12/2026): modelo editável em
 // Configurações → Mensagens e marcação "Mensagem enviada", os dois
 // gravados no servidor (clinic-confirmation) para valer em todos os
 // aparelhos. Enquanto a leitura não chega, vale o modelo padrão.
 const DEFAULT_CONFIRM_TEMPLATE='Olá, {nome}! Confirmando seu atendimento de {data} às {hora} — {procedimento}. Pode confirmar por aqui?';
 let confirmation={template:DEFAULT_CONFIRM_TEMPLATE,templateVersion:0,sent:{},sentVersion:0},confirmationLoading=null,confirmationSaving=false,confirmationLoaded=false;
 const renderConfirm=(name,on,time,title)=>confirmation.template.replaceAll('{nome}',firstNameOf(name)).replaceAll('{data}',shortDayLabel(on)).replaceAll('{hora}',time||'').replaceAll('{procedimento}',title||'atendimento').replace(/\s+/g,' ').trim();
 function loadConfirmation(force=false){
  if(confirmationLoaded&&!force)return Promise.resolve(confirmation);
  if(confirmationLoading)return confirmationLoading;
  confirmationLoading=B.api('clinic-confirmation').then(value=>{confirmationLoaded=true;if(value&&typeof value.template==='string')confirmation={template:value.template,templateVersion:value.templateVersion||0,sent:value.sent||{},sentVersion:value.sentVersion||0};paintDay();return value;}).catch(()=>null).finally(()=>{confirmationLoading=null;});
  return confirmationLoading;
 }
 async function toggleReminderSent(key){
  if(confirmationSaving)return;
  const sent={...confirmation.sent};
  if(sent[key])delete sent[key];else sent[key]=new Date().toISOString();
  confirmationSaving=true;
  try{
   const result=await B.api('clinic-confirmation-sent-save',{version:confirmation.sentVersion,requestId:crypto.randomUUID(),data:{sent}});
   confirmation={template:result.template||confirmation.template,templateVersion:result.templateVersion??confirmation.templateVersion,sent:result.sent||sent,sentVersion:result.sentVersion??confirmation.sentVersion+1};
   paintDay();
   section.querySelector(`[data-reminder-sent="${CSS.escape(key)}"]`)?.focus();
   globalThis.GeaneSavedIndicator?.show?.('eh-reminders-panel',{});
  }catch(error){
   B.toast?.(error.message||'Não foi possível salvar a marcação.');
   void loadConfirmation(true);
  }finally{confirmationSaving=false;}
 }
 function buildReminders(today){
  const biz=businessDayHelpers();
  const patients=(clinical?.patients||[]).filter(patient=>!patient.archived);
  const byId=new Map();
  for(const patient of patients){if(patient.id)byId.set(patient.id,patient);if(patient.person_id)byId.set(patient.person_id,patient);}
  const groups=[
   {id:'aniversario',label:'Aniversário',dot:'#B08D4F',items:[]},
   {id:'pos',label:'Pós-procedimento',dot:'#2E7D5B',items:[]},
   {id:'confirmacao',label:'Confirmação de agenda',dot:'#C9932B',items:[]},
  ];
  const seen=new Set();
  const push=(group,item)=>{const key=group.id+':'+item.dedupe;if(seen.has(key))return;seen.add(key);group.items.push(item);};
  // Domingo e feriado não pedem envio: o lembrete aparece no dia útil
  // de envio correto (antes ou depois, conforme o grupo). Sábado com
  // atendimento marcado é dia normal de trabalho (a Geane atende
  // alguns sábados): confirmação e pós-procedimento aparecem nele.
  const saturdayAttendance=new Date(today+'T12:00:00Z').getUTCDay()===6&&(clinical?.agenda||[]).some(row=>row.on===today&&(!row.kind||row.kind==='appointment')&&!['cancelled','no_show','missed'].includes(row.status));
  if(!biz.isBusinessDay(today)&&!saturdayAttendance)return groups;
  // Aniversário da data de nascimento quando ela vem no estado. Se cair
  // em fim de semana ou feriado, aparece no dia útil anterior para dar
  // tempo de mandar (inclusive virando o ano, ex.: 01/01 → 31/12).
  for(const patient of patients){
   if(contactBlocked(patient))continue;
   const birth=patient.birthDate||patient.birth_date||patient.identity?.birthDate||patient.intake?.birthDate||'';
   if(!/^\d{4}-\d{2}-\d{2}/.test(String(birth)))continue;
   const monthDay=String(birth).slice(5,10),year=Number(today.slice(0,4));
   const birthday=[year,year+1].map(candidate=>`${candidate}-${monthDay}`).find(candidate=>biz.sameOrPrevBusinessDay(candidate)===today);
   if(!birthday)continue;
   const anticipated=birthday!==today;
   push(groups[0],{dedupe:patient.id||patient.name,personId:patient.id||patient.person_id,name:patient.name,
    reason:anticipated?`Aniversário ${weekdayLabel(birthday)} (${shortDayLabel(birthday)}) — mandar hoje`:'Aniversário hoje',
    href:whatsappHref(patient.phone,anticipated
     ?`Olá, ${firstNameOf(patient.name)}! Passando adiantado para te desejar um feliz aniversário! Que seu novo ano venha com muita saúde — e, se quiser, agendamos um cuidado para celebrar.`
     :`Olá, ${firstNameOf(patient.name)}! Feliz aniversário! Que seu novo ano venha com muita saúde — e, se quiser, agendamos um cuidado para celebrar.`)});
  }
  // Pós-procedimento: tarefas de acompanhamento do dia (vencimento em
  // fim de semana/feriado empurra para o próximo dia útil) e, de forma
  // defensiva, procedimentos com D+1/D+7 cujo dia de envio é hoje.
  // Tarefa vencida expira (regra da Geane, 13/12/2026): não acumula aqui.
  for(const task of clinical?.tasks||[]){
   if(task.status!=='pending'||task.can_message===false||!task.scheduled_on||(saturdayAttendance?task.scheduled_on!==today:biz.nextBusinessDay(task.scheduled_on)!==today))continue;
   const isPost=task.kind==='procedure'||['D1','D7'].includes(task.step_key)||/pós|pos-procedimento/i.test(task.purpose||task.display_name||task.reason||'');
   if(!isPost)continue;
   const patient=byId.get(task.person_id);
   if(patient&&(patient.archived||contactBlocked(patient)))continue;
   const name=task.patient_name||patient?.name;
   if(!name)continue;
   const reason=task.display_name||task.reason||task.procedure_name||'Pós-procedimento';
   push(groups[1],{dedupe:(task.person_id||name)+':'+fold(reason),personId:task.person_id,name,reason,
    href:whatsappHref(task.phone||patient?.phone,`Olá, ${firstNameOf(name)}! Passando para saber como você está após o procedimento. Qualquer dúvida ou desconforto, me chame por aqui.`)});
  }
  for(const patient of patients){
   if(contactBlocked(patient))continue;
   for(const procedure of patient.procedures||[]){
    const on=String(procedure.performed_on||procedure.on||'').slice(0,10);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(on)||['cancelled','cancelado','superseded','postponed','adiado'].includes(fold(procedure.status)))continue;
    // D+1/D+7 em fim de semana ou feriado manda no próximo dia útil.
    // Passou o dia de envio, expira — não ressuscita como vencida.
    const offset=[1,7].find(days=>{const due=addDays(on,days),send=saturdayAttendance?due:biz.nextBusinessDay(due);return send===today;})||0;
    if(!offset)continue;
    const label=catalogLabelOf(procedure.procedure_key||procedure.kind,procedure.procedure_name||procedure.name);
    const reason=`D+${offset} · ${label}`;
    if(groups[1].items.some(item=>item.personId===(patient.id||patient.person_id)&&fold(item.reason).includes(fold(label))))continue;
    push(groups[1],{dedupe:(patient.id||patient.name)+':'+fold(reason),personId:patient.id||patient.person_id,name:patient.name,reason,
     href:whatsappHref(patient.phone,`Olá, ${firstNameOf(patient.name)}! Passando para saber como você está após ${label}. Qualquer dúvida ou desconforto, me chame por aqui.`)});
   }
  }
  // Confirmação: no dia útil anterior ao atendimento ainda "a
  // confirmar" — segunda e pós-feriado confirmam na sexta/dia útil
  // anterior. Se o dia chegou e continua aberto, aparece hoje também.
  for(const row of clinical?.agenda||[]){
   if(!row.on||row.on<today||row.on>addDays(today,31)||row.status!=='scheduled'||(row.kind&&row.kind!=='appointment'))continue;
   if(biz.prevBusinessDay(row.on)!==today&&row.on!==today)continue;
   const patient=byId.get(row.personId);
   if(patient&&contactBlocked(patient))continue;
   const name=row.patient||patient?.name;
   if(!name)continue;
   const when=row.on===today?'hoje':row.on===addDays(today,1)?'amanhã':`${weekdayLabel(row.on)} (${shortDayLabel(row.on)})`;
   const whenText=row.on===today||row.on===addDays(today,1)?`de ${when} (${shortDayLabel(row.on)})`:`de ${weekdayLabel(row.on)}, ${shortDayLabel(row.on)}`;
   const sentKey='confirmacao:'+(row.personId||name)+':'+row.on+':'+(row.time||'');
   push(groups[2],{dedupe:(row.personId||name)+':'+row.on+':'+(row.time||''),personId:row.personId,name,sentKey,sent:!!confirmation.sent[sentKey],
    reason:`Confirmar ${when}${row.time?' às '+row.time:''} · ${row.title||'Atendimento'}`,
    href:whatsappHref(patient?.phone,renderConfirm(name,row.on,row.time,row.title))});
  }
  for(const group of groups)group.items.sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')||a.reason.localeCompare(b.reason,'pt-BR'));
  return groups;
 }
 function paintDay(){
  void loadConfirmation();
  const agendaHost=$('day-agenda-panel');
  if(!agendaHost)return;
  const today=dayKey();
  const dateEl=$('dashboard-date');if(dateEl)dateEl.textContent=homeDateLabel(today);
  const rows=(clinical?.agenda||[]).filter(row=>row.on===today&&['scheduled','confirmed','arrived','in_progress','completed','attended'].includes(row.status)).sort((a,b)=>String(a.time||'99').localeCompare(String(b.time||'99')));
  const timed=rows.filter(row=>row.time);
  const summary=clinical?(rows.length?`${plural(rows.length,'atendimento','atendimentos')}${timed.length?` · primeiro às ${timed[0].time}, último às ${timed[timed.length-1].time}`:''}`:'Nenhum atendimento para hoje'):'Consultando a agenda…';
  agendaHost.innerHTML=`<header class="eh-card-head"><div><p class="eh-sec-title">Atendimentos de hoje</p><h2>${esc(summary)}</h2></div><div class="eh-card-actions"><button type="button" class="text-button" data-view="agenda">Ver agenda completa ${icon('right')}</button></div></header>`+(clinical?(rows.length?`<ul class="eh-agenda-list">${rows.map(row=>{const label=agendaStatus[row.status]||'A conferir';const tone=agendaTone[row.status]||'neutral';const inner=`<span class="eh-agenda-time">${esc(row.time||'Sem horário')}</span><span class="eh-agenda-main"><strong>${esc(row.patient||row.title)}</strong><small>${esc(row.patient?row.title:'')}</small></span><span class="eh-status-dot" data-tone="${tone}" aria-hidden="true"></span>`;return `<li>${row.personId?`<button type="button" class="eh-agenda-row" data-tone="${tone}" aria-label="${esc(row.time||'Sem horário')} · ${esc(row.patient||row.title)} · ${esc(row.title)} · ${esc(label)}" data-day-patient="${esc(row.personId)}" data-day-tab="appointments" data-appointment-id="${esc(row.id)}">${inner}</button>`:`<button type="button" class="eh-agenda-row" data-tone="${tone}" aria-label="${esc(row.time||'Sem horário')} · ${esc(row.title)} · ${esc(label)}" data-view="agenda">${inner}</button>`}</li>`;}).join('')}</ul>`:'<p class="day-empty">Nenhum agendamento para hoje.</p>'):agendaFeedback());
  const remindersHost=$('eh-reminders-panel');
  if(remindersHost){
   if(!clinical)remindersHost.innerHTML=`<header class="eh-card-head"><div><p class="eh-sec-title">Lembretes de mensagens</p><h2>Consultando os lembretes…</h2></div></header>${agendaFeedback()}`;
   else{
    const groups=buildReminders(today);
    const total=groups.reduce((sum,group)=>sum+group.items.filter(item=>!item.sent).length,0);
    remindersHost.innerHTML=`<header class="eh-card-head"><div><p class="eh-sec-title">Lembretes de mensagens</p><h2>${total?plural(total,'mensagem para mandar hoje','mensagens para mandar hoje'):'Nenhuma mensagem para mandar hoje'}</h2></div></header><div class="eh-reminder-grid">${groups.map(group=>`<section class="eh-reminder-group" aria-label="${esc(group.label)}"><h3><span class="eh-reminder-dot" data-group="${group.id}"></span>${esc(group.label)}<span class="eh-reminder-count">${group.items.length}</span></h3>${group.items.length?group.items.map(item=>`<div class="eh-reminder-row${item.sent?' eh-reminder-sent':''}"><div><strong>${esc(item.name)}</strong><span>${item.sent?'Mensagem enviada \u2713 · ':''}${esc(item.reason)}</span></div><div class="eh-reminder-actions">${item.href?`<a class="btn btn-wa" href="${esc(item.href)}" target="_blank" rel="noopener" aria-label="WhatsApp para ${esc(item.name)}">${icon('whatsapp')}WhatsApp</a>`:'<span class="eh-no-phone">Sem telefone</span>'}${item.sentKey?`<button type="button" class="btn secondary eh-sent-toggle" data-reminder-sent="${esc(item.sentKey)}">${item.sent?'Desmarcar':'Mensagem enviada'}</button>`:''}</div></div>`).join(''):'<p class="eh-reminder-empty">Nada neste grupo hoje.</p>'}</section>`).join('')}</div>`;
   }
  }
  const totalHost=$('eh-day-total');
  if(totalHost){
   const numbers=dayNumbers();
   const received=finance?numbers.received:null;
   const toReceive=finance?exactMoney([numbers.patient,numbers.operator].filter(value=>value!==null)):null;
   const total=received===null||toReceive===null?null:exactMoney([received,toReceive]);
   totalHost.innerHTML=`<div><p class="eh-day-total-k">Faturamento do dia</p><p class="eh-day-total-v">${finance?(total===null?'A confirmar':money(total)):'—'}</p></div><p class="eh-day-total-s">${finance?`Recebido hoje: ${received===null?'a confirmar':money(received)} · a receber hoje: ${money(toReceive)}<br>Este resumo aparece no fim do dia.`:financeError?esc(financeError):'Consultando o financeiro…'}</p>`;
  }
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
  list.innerHTML=items.slice(0,20).map(item=>{const isNew=!read.includes(item.id);return '<li class="grade-notif-item'+(isNew?' grade-notif-new':'')+'"><div><p>'+esc(item.title||'')+'</p><span>'+esc(item.detail||'')+'</span></div>'+(isNew?'<span class="grade-notif-seal">Novo</span>':'')+(item.kind==='confirmar-hoje'?'<button type="button" class="btn secondary" data-grade-notif-view="agenda">Abrir</button>':item.personId?'<button type="button" class="btn secondary" data-grade-notif-open="'+esc(item.personId)+'" data-grade-notif-tab="'+esc({'recebivel-vencido':'financeiro','renovacao-clube':'clubs','procedimento-vencido':'prontuario'}[item.kind]||'relacionamento')+'">Abrir</button>':'<button type="button" class="btn secondary" data-grade-notif-view="avisos">Abrir</button>')+'</li>';}).join('');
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
  const questionBefore=$('analytics-question');
  const questionFocus=questionBefore&&document.activeElement===questionBefore?{start:questionBefore.selectionStart,end:questionBefore.selectionEnd}:null;
  if(questionBefore)analyticsDraft=questionBefore.value;
  if(!clinical){host.innerHTML=clinicalError?`<p class="day-empty" role="alert">${esc(clinicalError)}</p><button type="button" class="btn secondary" data-day-refresh>Tentar novamente</button>`:'<p class="day-empty" role="status">Consultando as métricas…</p>';return;}
  const M=globalThis.GeaneClinicMetrics;
  if(!M){host.innerHTML='<p class="day-empty" role="alert">As métricas não carregaram. Atualize a página.</p>';return;}
  // Só busca o dicionário uma vez: repintar a cada resolução criaria
  // um loop (toda pintura pediria outra pintura).
  if(!dictionary)void loadDictionary().then(()=>{if(active&&screen==='metrics'&&dictionary)paintMetrics();});
  const today=dayKey(),current=today.slice(0,7),selected=metricsMonth||current;
  if(!['month','3m','6m','year','custom'].includes(metricsPeriod))metricsPeriod='month';
  // Seletor de período (Geane, 13/12/2026, noite): Este mês, Últimos
  // 3 meses, Últimos 6 meses, Este ano e Personalizado (de/até). Todo
  // número da tela responde ao período e traz o período escrito; o
  // funil conta cada etapa pela data do evento dela (clinic-metrics).
  // No "Este mês" o seletor de mês ao lado permite rever um mês
  // anterior, sempre com o mês escrito nos títulos.
  const monthBounds=key=>{const [y,m]=key.split('-').map(Number);return {from:key+'-01',to:new Date(Date.UTC(y,m,0)).toISOString().slice(0,10)};};
  const monthsAgoStart=n=>{const [y,m]=current.split('-').map(Number);return new Date(Date.UTC(y,m-n,1)).toISOString().slice(0,10);};
  const countingFrom=countingFromOf();
  const rawBounds=metricsPeriod==='3m'?{from:monthsAgoStart(3),to:today}
   :metricsPeriod==='6m'?{from:monthsAgoStart(6),to:today}
   :metricsPeriod==='year'?{from:today.slice(0,4)+'-01-01',to:today}
   :metricsPeriod==='custom'?{from:metricsFilters.from||null,to:metricsFilters.to||null}
   :monthBounds(selected);
  // Período efetivo nunca começa antes do início da contagem.
  const bounds={from:!rawBounds.from||rawBounds.from<countingFrom?countingFrom:rawBounds.from,to:rawBounds.to};
  const fullDay=value=>new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'America/Sao_Paulo'}).format(new Date(value+'T12:00:00Z'));
  const periodPhrase=metricsPeriod==='3m'?'nos últimos 3 meses'
   :metricsPeriod==='6m'?'nos últimos 6 meses'
   :metricsPeriod==='year'?'em '+today.slice(0,4)+' (de janeiro até hoje)'
   :metricsPeriod==='custom'?('de '+(bounds.from?fullDay(bounds.from):'o início')+' a '+(bounds.to?fullDay(bounds.to):'hoje'))
   :'em '+monthName(selected);
  const inBounds=value=>{const d=String(value||'').slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(d)&&(!bounds.from||d>=bounds.from)&&(!bounds.to||d<=bounds.to);};
  const data=M.buildClinicMetrics({patients:clinical.patients||[],commercialRows:finance?.commercialRows||[],receipts:finance?.receipts||[],tasks:clinical.tasks||[],cadences:clinical.cadences||[],procedureCatalog:clinical.procedure_catalog||[],month:metricsPeriod==='month'?selected:null,today,from:bounds.from,to:bounds.to,countingFrom,procedure:metricsFilters.procedure||null,origin:metricsFilters.origin||null,paymentMethod:metricsFilters.paymentMethod||null});
  lastMetricsData=data;
  const months=[...new Set([current,...data.months])].sort().reverse();
  const metric=(label,value,hint)=>`<article class="day-metric"><span>${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(hint)}</small></article>`;
  const rate=stage=>stage.rate===null?'topo do funil '+periodPhrase:stage.rate>1?'mais que a etapa anterior '+periodPhrase+' (turmas diferentes)':new Intl.NumberFormat('pt-BR',{style:'percent',maximumFractionDigits:0}).format(stage.rate)+' da etapa anterior '+periodPhrase;
  const rank=(rows,empty,format)=>rows.length?`<ul class="metrics-rank">${rows.map(row=>`<li><span>${esc(row.label)}</span><strong>${esc(format(row))}</strong></li>`).join('')}</ul>`:`<p class="day-empty">${esc(empty)}</p>`;
  // Gráficos estilo C (13/12/2026): barras horizontais arredondadas
  // terrosas, nome inteiro à esquerda, valor e percentual à direita,
  // trilho claro atrás. A largura vai em data-bar-width (passos de 5)
  // porque a CSP bloqueia style inline.
  const barWidth=(value,max)=>max>0?Math.round(Math.min(100,Math.max(0,value/max*100))/5)*5:0;
  const shareText=(value,total)=>total>0?new Intl.NumberFormat('pt-BR',{style:'percent',maximumFractionDigits:0}).format(value/total):'—';
  const rankC=(rows,empty)=>rows.length?`<ul class="eh-rank">${rows.map((row,index)=>{const inner=`<span class="eh-rank-name">${esc(row.label)}${row.sub?`<small>${esc(row.sub)}</small>`:''}${row.current?'<span class="eh-rank-tag">Atual</span>':''}</span><span class="eh-rank-track"><span class="eh-rank-fill" data-tone="${row.current?'gold':index===0?'deep':index<3?'mid':'soft'}" data-bar-width="${row.width}"></span></span><span class="eh-rank-num">${esc(row.value)}<small>${esc(row.share)}</small></span>`;return `<li>${row.drill?`<button type="button" class="eh-rank-line" data-drill="${esc(row.drill)}" aria-pressed="${drill===row.drill}">${inner}</button>`:`<div class="eh-rank-line">${inner}</div>`}</li>`;}).join('')}</ul>`:`<p class="day-empty">${esc(empty)}</p>`;
  // KPIs do período, dos mesmos dados carregados.
  const salesRows=(finance?.commercialRows||[]).filter(row=>Number(row.sale)>0&&inBounds(row.date));
  const salesTotal=salesRows.reduce((sum,row)=>sum+Number(row.sale||0),0);
  const attendedIds=new Set();
  for(const patient of clinical.patients||[]){if(patient.archived)continue;if((patient.procedures||[]).some(row=>inBounds(row.performed_on||row.on)&&!['cancelled','cancelado','superseded'].includes(fold(row.status))))attendedIds.add(patient.id||patient.person_id);}
  const receivableOpen=(finance?.receivables||[]).filter(row=>row.status==='open').reduce((sum,row)=>sum+(amount(row.gross)??0),0);
  const kpis=`<section class="eh-metrics-kpis" aria-label="Indicadores ${esc(periodPhrase)}">
   ${metric('Faturamento',finance?money(salesTotal):'—','vendas '+periodPhrase)}
   ${metric('Pacientes atendidas',String(attendedIds.size),'com procedimento '+periodPhrase)}
   ${metric('Ticket médio',finance&&salesRows.length?money(salesTotal/salesRows.length):'—','por venda '+periodPhrase)}
   ${metric('A receber',finance?money(receivableOpen):'—','em aberto hoje — não é do período')}
  </section>`;
  const month=data.month;
  const prevBeforeCounting=Boolean(month&&month.previous.key<countingFrom.slice(0,7));
  const reviewHint=(current,previous,format)=>prevBeforeCounting?'mês anterior fora da contagem':compareText(current,previous,format);
  const review=month?`<section class="day-panel" aria-label="Revisão do mês"><header><h2>Revisão de ${esc(month.label)}</h2><span>${prevBeforeCounting?'Contando a partir de '+esc(fullDay(countingFrom))+' — o mês anterior não entra':'Comparado com '+esc(month.previous.label)}</span></header><div class="day-metrics metrics-review">
   ${metric('Primeiras consultas',String(month.firstConsultations),reviewHint(month.firstConsultations,month.previous.firstConsultations,value=>String(value)))}
   ${metric('Fecharam',String(month.closed),reviewHint(month.closed,month.previous.closed,value=>String(value)))}
   ${metric('Retornos',String(month.returned),reviewHint(month.returned,month.previous.returned,value=>String(value)))}
   ${metric('Atendimentos no mês',String(month.attendedInMonth),reviewHint(month.attendedInMonth,month.previous.attendedInMonth,value=>String(value)))}
   ${metric('Procedimentos no mês',String(month.proceduresInMonth),reviewHint(month.proceduresInMonth,month.previous.proceduresInMonth,value=>String(value)))}
   ${metric('Vendas no mês',money(month.salesInMonth),reviewHint(month.salesInMonth,month.previous.salesInMonth,value=>money(value)))}
  </div><p>Coorte do mês: das primeiras consultas de ${esc(month.label)}, quantas já fecharam e quantas já voltaram. O fechamento conta vendas já registradas, mesmo que tenham acontecido depois do mês.</p></section>`:'';
  // ---- Gráficos estilo C: faturamento recebido no período, funil com
  // percentual sobre o topo e distribuições com percentual do grupo.
  // No mês, a série mostra os últimos 6 meses até o mês escolhido (mês
  // atual em dourado); na semana/personalizado curto, dia a dia; no ano
  // e no personalizado longo, mês a mês dentro do período.
  const monthShort=key=>{const [y,m]=key.split('-');return ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'][Number(m)-1]+'/'+y.slice(2);};
  const receivedOnDay=day=>exactMoney((finance?.receipts||[]).filter(row=>row.receivedOn===day).map(row=>amount(row.net)).filter(value=>value!==null));
  const salesOnDay=day=>(finance?.commercialRows||[]).filter(row=>row.date===day&&Number(row.sale)>0).reduce((sum,row)=>sum+Number(row.sale||0),0);
  const seriesBuckets=(()=>{
   if(metricsPeriod==='month'&&selected){
    const [y,m]=selected.split('-').map(Number);
    return Array.from({length:6},(_,index)=>{const date=new Date(Date.UTC(y,m-6+index,1));const key=date.toISOString().slice(0,7);const row=data.monthlySeries.find(item=>item.month===key);return {key,label:monthShort(key),sub:'vendas '+money(row?.sales||0),received:row?.received||0,current:key===current};}).filter(row=>row.key>=countingFrom.slice(0,7));
   }
   const from=bounds.from||bounds.to||today,to=bounds.to||bounds.from||today;
   const spanDays=Math.round((Date.parse(to+'T12:00:00Z')-Date.parse(from+'T12:00:00Z'))/86400000);
   if(spanDays<=31)return Array.from({length:spanDays+1},(_,index)=>{const day=addDays(from,index);return {label:shortDayLabel(day),sub:'vendas '+money(salesOnDay(day)),received:receivedOnDay(day),current:day===today};});
   const buckets=[];let cursor=from.slice(0,7);const last=to.slice(0,7);
   while(cursor<=last&&buckets.length<24){const row=data.monthlySeries.find(item=>item.month===cursor);buckets.push({label:monthShort(cursor),sub:'vendas '+money(row?.sales||0),received:row?.received||0,current:cursor===current});const [y,m]=cursor.split('-').map(Number);cursor=new Date(Date.UTC(y,m,1)).toISOString().slice(0,7);}
   return buckets;
  })();
  const seriesMax=Math.max(0,...seriesBuckets.map(row=>row.received));
  const seriesTotal=seriesBuckets.reduce((sum,row)=>sum+row.received,0);
  const seriesChart=rankC(seriesBuckets.map(row=>({label:row.label,sub:row.sub,value:money(row.received),share:shareText(row.received,seriesTotal),width:barWidth(row.received,seriesMax),current:row.current})),'Sem recebimentos para desenhar o faturamento neste período.');
  const funnelTop=data.stages[0]?.count||0;
  const funnelChart=rankC(data.stages.map(stage=>({label:stage.label,sub:stage.basis+' · '+(stage.rate===null?'topo do funil':stage.rate>1?'mais que a etapa anterior':pctFmt(stage.rate)+' da etapa anterior'),value:String(stage.count),share:shareText(stage.count,funnelTop),width:barWidth(stage.count,funnelTop),drill:'stage:'+stage.id})),'Sem eventos do funil '+periodPhrase+'.');
  const distBars=(rows,labelOf,valueOf,note)=>{const total=rows.reduce((sum,row)=>sum+valueOf(row),0);const max=Math.max(0,...rows.map(valueOf));return rankC(rows.map(row=>({label:labelOf(row),value:String(valueOf(row)),share:shareText(valueOf(row),total),width:barWidth(valueOf(row),max)})),'Sem dados neste período.')+(rows.length?`<p class="eh-chart-note">${esc(note)}</p>`:'');};
  const charts=`<section class="day-panel" aria-label="Gráficos ${esc(periodPhrase)}"><header><h2>Gráficos · ${esc(periodPhrase)}</h2><span>valor e percentual em cada barra</span></header>
   <h3>Faturamento recebido ${esc(metricsPeriod==='month'?'contando a partir de '+fullDay(countingFrom)+' até '+monthName(selected):periodPhrase)}</h3>${seriesChart}
   <h3>Funil em gráfico · ${esc(periodPhrase)}</h3>${funnelChart}
   <div class="day-layout metrics-lists"><section><h3>Procedimentos · ${esc(periodPhrase)}</h3>${distBars(data.topProcedures,row=>row.label,row=>row.count,'Quantidade de procedimentos realizados '+periodPhrase+'.')}</section>
   <section><h3>Origens · ${esc(periodPhrase)}</h3>${distBars(data.origins,row=>row.origin,row=>row.count,'Pacientes com movimento '+periodPhrase+', por origem do cadastro.')}</section></div>
   <h3>Formas de pagamento · ${esc(periodPhrase)}</h3>${distBars(data.distributions.paymentMethods,row=>row.label,row=>row.count,'Recebimentos '+periodPhrase+' por forma de pagamento (quantidade; valor no financeiro).')}</section>`;
  // ---- Frente C: gestão (retenção, churn, recorrência, valor executado, clubes, campanhas) ----
  const mgmt=data.management,execPct=mgmt.executedValue.ratio===null?null:Math.round(mgmt.executedValue.ratio*100);
  const management=`<section class="day-panel" aria-label="Indicadores de gestão"><header><h2>Gestão · contando a partir de ${esc(fullDay(countingFrom))}</h2><span>${esc(dictDef('retencao')||'Retenção, recorrência e valor executado')} — não mudam com o período acima, mas respeitam o início da contagem</span></header><div class="day-metrics metrics-review">
   ${metric('Retenção',pctFmt(mgmt.retention.rate),mgmt.retention.returned+' de '+mgmt.retention.closed+' que fecharam voltaram')}
   ${metric('Churn (perda)',pctFmt(mgmt.churn.rate),mgmt.churn.lost+' Perdidos de '+mgmt.churn.contacts+' contatos contando a partir de '+fullDay(countingFrom))}
   ${metric('Recorrência',mgmt.recurrence.averagePerAttended===null?'—':mgmt.recurrence.averagePerAttended.toFixed(1)+' proc./paciente',mgmt.recurrence.repeaters+' de '+mgmt.recurrence.attended+' atendidas fizeram mais de um procedimento')}
   ${metric('Valor executado',money(mgmt.executedValue.executed),money(mgmt.executedValue.executed)+' de '+money(mgmt.executedValue.contracted)+' contratados')}
   ${metric('Clubes ativos',String(mgmt.clubs.active),mgmt.clubs.renewalSoon+' renovações pendentes (até 45 dias) · hoje')}
   ${metric('Resposta de campanhas',pctFmt(mgmt.campaign.responseRate),mgmt.campaign.responded+' respostas em '+mgmt.campaign.sent+' mensagens de campanha')}
  </div>${execPct===null?'':'<p>Valor executado: <span class="goal-progress" role="img" aria-label="'+execPct+'% do contratado executado"><span data-bar-width="'+(Math.round(Math.min(100,execPct)/5)*5)+'"></span></span> '+execPct+'% do contratado já virou atendimento.</p>'}</section>`;
  // ---- Frente C: oportunidades — potencial, separado da receita ----
  const opp=data.opportunities;
  const opportunities=`<section class="day-panel" aria-label="Oportunidades em aberto"><header><h2>Oportunidades em aberto · hoje</h2><span>${esc(money(opp.total))} em potencial · não é receita · orçamentos e adiados contando a partir de ${esc(fullDay(countingFrom))}</span></header><p>${esc(opp.note)}</p><div class="day-metrics metrics-review">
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
  const drillPanel=drillInfo?`<section class="day-panel drill-panel" aria-label="Detalhe do indicador"><header><h2>${esc(drillInfo.title)} · ${drillInfo.members.length} · ${esc(periodPhrase)}</h2><button type="button" class="btn secondary" data-drill-close>← Voltar</button></header>${drillInfo.members.length?'<ul class="drill-list">'+drillInfo.members.map(m=>'<li><button type="button" data-day-patient="'+esc(m.personId||'')+'"><strong>'+esc(m.name)+'</strong></button></li>').join('')+'</ul>':'<p class="day-empty">Nenhum registro compõe este número neste período.</p>'}</section>`:'';
  const undatedNotes=data.stages.filter(stage=>stage.undated>0).map(stage=>plural(stage.undated,'pessoa','pessoas')+' já em “'+stage.label+'” sem data confiável não '+(stage.undated===1?'entra':'entram')+' no recorte (acumulado: '+stage.accumulated+')');
  const funnelSection=`<section class="day-panel" aria-label="Funil completo ${esc(periodPhrase)}"><header><h2>Funil completo · ${esc(periodPhrase)}</h2><span>${esc(plural(data.totals.contacts,'contato registrado','contatos registrados'))} ${esc(periodPhrase)} · ${esc(plural(data.totals.attendedPatients,'paciente atendida','pacientes atendidas'))} ${esc(periodPhrase)}</span></header>
  <p class="metrics-funnel-basis">Cada etapa conta pela data do evento dela ${esc(periodPhrase)} — as etapas não são a mesma turma, por isso uma pode passar da anterior.</p>
  <div class="day-metrics metrics-funnel">${data.stages.map(stage=>`<button type="button" class="day-metric drill-card" data-drill="stage:${stage.id}" aria-pressed="${drill==='stage:'+stage.id}"><span>${esc(stage.label)}</span><strong>${esc(String(stage.count))}</strong><small>${esc(stage.basis)} ${esc(periodPhrase)}</small><small>${esc(rate(stage))}</small></button>`).join('')}</div>
  ${undatedNotes.length?`<p class="metrics-funnel-basis">${esc(undatedNotes.join('. '))}.</p>`:''}
  <details class="metrics-explainer"><summary>Como ler</summary><dl>${data.stages.map(stage=>`<div><dt>${esc(stage.label)} · ${esc(periodPhrase)}</dt><dd>${esc(stage.definition)}</dd></div>`).join('')}</dl></details></section>`;
  const proceduresTotal=data.topProcedures.reduce((sum,row)=>sum+row.count,0),proceduresMax=Math.max(0,...data.topProcedures.map(row=>row.count));
  const proceduresSection=`<section class="day-panel" aria-label="Procedimentos mais feitos"><h2>Procedimentos mais feitos · ${esc(periodPhrase)}</h2>${rankC(data.topProcedures.map(row=>({label:row.label,sub:plural(row.members?.length||0,'paciente','pacientes'),value:row.count+' ×',share:shareText(row.count,proceduresTotal),width:barWidth(row.count,proceduresMax),drill:'procedure:'+(row.key||row.label)})),'Nenhum procedimento realizado '+periodPhrase+'.')}</section>`;
  const spendersMax=Math.max(0,...data.topSpenders.map(row=>row.total));
  const spendersSection=`<section class="day-panel" aria-label="Quem gastou mais"><h2>Quem gastou mais · ${esc(periodPhrase)}</h2>${rankC(data.topSpenders.map(row=>({label:row.name,sub:plural(row.purchases,'compra','compras'),value:money(row.total),share:shareText(row.total,salesTotal||data.topSpenders.reduce((sum,item)=>sum+item.total,0)),width:barWidth(row.total,spendersMax),drill:'spender:'+row.personId})),'Nenhuma venda '+periodPhrase+'.')}</section>`;
  const originsTotal=data.origins.reduce((sum,row)=>sum+row.count,0),originsMax=Math.max(0,...data.origins.map(row=>row.count));
  const citiesTotal=data.cities.reduce((sum,row)=>sum+row.count,0),citiesMax=Math.max(0,...data.cities.map(row=>row.count));
  const originsSection=`<div class="day-layout metrics-lists"><section class="day-panel" aria-label="De onde vêm as pacientes"><h2>De onde vêm as pacientes com movimento · ${esc(periodPhrase)}</h2>${rankC(data.origins.map(row=>({label:row.origin,value:plural(row.count,'paciente','pacientes'),share:shareText(row.count,originsTotal),width:barWidth(row.count,originsMax),drill:'origin:'+row.origin})),'Nenhuma paciente com movimento '+periodPhrase+'.')}</section>
  <section class="day-panel" aria-label="De quais cidades"><h2>De quais cidades · ${esc(periodPhrase)}</h2>${rankC(data.cities.map(row=>({label:row.city,value:plural(row.count,'paciente','pacientes'),share:shareText(row.count,citiesTotal),width:barWidth(row.count,citiesMax),drill:'city:'+row.city})),'Nenhuma paciente com movimento '+periodPhrase+'.')}</section></div>`;
  // ---- Frente C: IA analítica (perguntas sobre os dados, com origem) ----
  const analyticsSection=`<section class="day-panel" aria-label="Pergunte aos dados"><header><h2>Pergunte aos dados · ${esc(periodPhrase)}</h2><span>Só para usuários logados · a resposta cita a origem de cada número</span></header>
  <div class="analytics-ask"><input id="analytics-question" type="text" maxlength="500" placeholder="Pergunte sobre vendas, retenção, oportunidades…" aria-label="Pergunta sobre os dados" value="${esc(analyticsDraft||analyticsAnswer?.asked||'')}"><button type="button" class="btn primary" data-analytics-ask ${analyticsLoading?'disabled':''}>${analyticsLoading?'Perguntando…':'Perguntar'}</button></div>
  ${analyticsAnswer?(analyticsAnswer.ok?`<div class="analytics-answer"><p><strong>${esc(analyticsAnswer.answer)}</strong></p>${analyticsAnswer.sources?.length?'<p>Origem: '+analyticsAnswer.sources.map(s=>esc(s.label)+' — '+esc(s.definition)).join(' | ')+'</p>':''}${analyticsAnswer.table?.length?'<table class="analytics-table"><thead><tr>'+Object.keys(analyticsAnswer.table[0]).map(k=>'<th>'+esc(k)+'</th>').join('')+'</tr></thead><tbody>'+analyticsAnswer.table.map(row=>'<tr>'+Object.values(row).map(v=>'<td>'+esc(String(v))+'</td>').join('')+'</tr>').join('')+'</tbody></table>':''}</div>`:`<p class="day-empty" role="alert">${esc(analyticsAnswer.error||'Não foi possível responder.')}</p>`):''}</section>`;
  const sections={funnel:funnelSection,review,charts,management,opportunities,procedures:`<div class="day-layout metrics-lists">${proceduresSection}${spendersSection}</div>`,spenders:'',origins:originsSection,analytics:analyticsSection};
  // Números primeiro, gráficos mais embaixo (Geane, 13/12/2026):
  // a ordem personalizada vale entre os cartões de números, mas
  // Gráficos e Pergunte aos dados ficam depois deles.
  const orderedAll=orderedCards().filter(id=>cardVisible(id)&&sections[id]);
  const ordered=[...orderedAll.filter(id=>!['charts','analytics'].includes(id)),...['charts','analytics'].filter(id=>orderedAll.includes(id))];
  const personalize=`<details class="metrics-personalize"><summary>Personalizar esta tela</summary>
   <div class="personalize-grid"><div><h3>Ambiente</h3><div class="dashboard-env" role="group" aria-label="Ambiente"><button type="button" data-env="sistema" aria-pressed="${prefs.env==='sistema'}">Sistema</button><button type="button" data-env="gestao" aria-pressed="${prefs.env==='gestao'}">Gestão</button><button type="button" data-env="crm" aria-pressed="${prefs.env==='crm'}">CRM</button></div>
   <h3>Tema</h3><button type="button" class="btn secondary" data-theme-toggle>${prefs.theme==='luxury-dark'?'Tema claro (Luxury)':'Tema escuro (Luxury Dark)'}</button>
   <h3>Página inicial</h3><label>Quando abrir o sistema, começar em <select id="prefs-home-view"><option value="dashboard" ${prefs.homeView==='dashboard'?'selected':''}>Meu dia</option><option value="metrics" ${prefs.homeView==='metrics'?'selected':''}>Métricas</option><option value="agenda" ${prefs.homeView==='agenda'?'selected':''}>Agenda</option></select></label></div>
   <div><h3>Cards</h3><ul class="personalize-cards">${METRIC_CARDS.map(([id,label])=>`<li><label><input type="checkbox" data-card-toggle="${id}" ${cardVisible(id)?'checked':''}> ${esc(label)}</label><span><button type="button" data-card="${id}" data-card-move="-1" aria-label="Mover ${esc(label)} para cima">↑</button><button type="button" data-card="${id}" data-card-move="1" aria-label="Mover ${esc(label)} para baixo">↓</button></span></li>`).join('')}</ul></div></div>
   </details>`;
  const periodBar=`<div class="eh-period" role="group" aria-label="Período das métricas">
   <div class="eh-period-tabs">${[['month','Este mês'],['3m','Últimos 3 meses'],['6m','Últimos 6 meses'],['year','Este ano'],['custom','Personalizado']].map(([value,label])=>`<button type="button" data-metrics-period="${value}" aria-pressed="${metricsPeriod===value}">${label}</button>`).join('')}</div>
   ${metricsPeriod==='month'?`<label class="metrics-period">Mês <select id="routine-metrics-month" aria-label="Mês das métricas">${months.map(key=>`<option value="${esc(key)}" ${selected===key?'selected':''}>${esc(monthName(key))}</option>`).join('')}</select></label>`:''}
   ${metricsPeriod==='custom'?`<span class="eh-period-range"><label>De <input id="metrics-from" type="date" value="${esc(metricsFilters.from)}"></label><label>Até <input id="metrics-to" type="date" value="${esc(metricsFilters.to)}"></label></span>`:''}
   <span class="eh-period-label">Mostrando ${esc(periodPhrase)} · contando a partir de ${esc(fullDay(countingFrom))}</span>
   <div class="eh-counting-from"><span><strong>Contando a partir de ${esc(fullDay(countingFrom))}</strong> — consultas, pacientes, procedimentos, retornos e conversões anteriores não entram nestes números. O histórico continua guardado nas fichas.</span><label>Início da contagem <input id="metrics-counting-from" type="date" value="${esc(countingFrom)}" aria-label="Data de início da contagem das métricas"></label><span id="metrics-counting-saved" class="eh-counting-saved" role="status"></span></div>
  </div>`;
  const filters=`<div class="metrics-filters" role="group" aria-label="Filtros das métricas">
   <label>Procedimento <select id="metrics-procedure"><option value="">Todos</option>${data.availableFilters.procedures.map(p=>`<option ${metricsFilters.procedure===p?'selected':''}>${esc(p)}</option>`).join('')}</select></label>
   <label>Origem <select id="metrics-origin"><option value="">Todas</option>${data.availableFilters.origins.map(o=>`<option ${metricsFilters.origin===o?'selected':''}>${esc(o)}</option>`).join('')}</select></label>
   <label>Forma de pagamento <select id="metrics-payment"><option value="">Todas</option>${data.availableFilters.paymentMethods.map(p=>`<option ${metricsFilters.paymentMethod===p?'selected':''}>${esc(p)}</option>`).join('')}</select></label>
   <button type="button" class="btn secondary" data-metrics-clear>Limpar filtros</button></div>
   <div class="metrics-favorites"><label>Favorito <input id="metrics-fav-name" type="text" maxlength="60" placeholder="Nome do filtro"></label><button type="button" class="btn secondary" data-fav-save>Salvar filtro atual</button>${prefs.favorites.map((fav,i)=>`<span class="fav-chip"><button type="button" data-fav-load="${i}">${esc(fav.name)}</button><button type="button" data-fav-delete="${i}" aria-label="Excluir favorito ${esc(fav.name)}">✕</button></span>`).join('')}</div>`;
  host.innerHTML=`<header class="pearl-overview eh-metrics-head"><div><h1>Métricas</h1><p>Funil, procedimentos, pacientes e origens ${esc(periodPhrase)}, contando a partir de ${esc(fullDay(countingFrom))} — sem planilha.</p></div></header>
  ${periodBar}
  ${kpis}
  ${personalize}
  ${filters}
  ${drillPanel}
  ${ordered.map(id=>sections[id]).join('')}
  ${finance?'':'<p class="day-empty">O financeiro ainda não carregou: os fechamentos usam só contratos e procedimentos.</p>'}`;
  if(questionFocus){const questionAfter=$('analytics-question');if(questionAfter){questionAfter.focus();try{questionAfter.setSelectionRange(questionFocus.start,questionFocus.end);}catch{}}}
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
  if(view!=='agenda')closeSlotModal();
  section.classList.toggle('hidden',!active);
  document.querySelector('.main')?.classList.toggle('showing-priority-dashboard',active);
  if(!active)return false;
  for(const id of ['records-section','stats','source-tabs','backup-section','new-record','export'])$(id)?.classList.add('hidden');
  $('page-title').textContent=$('breadcrumb').textContent=view==='agenda'?'Agenda':view==='metrics'?'Métricas':view==='gestao'?'Gestão':'Meu dia';
  $('page-subtitle').textContent=view==='metrics'?'Funil, procedimentos, pacientes e origens.':view==='gestao'?'Financeiro, métricas e precificação da clínica.':'';
  paint();if(view!=='agenda')void loadFinance();void loadClinical();
  return true;
 }
 return {render,refresh(){if(active){if(screen!=='agenda')void loadFinance(true);void loadClinical(true);}},canRefresh:()=>true,invalidate(){financeLoadedKey='';clinicalLoadedKey='';},clear(){financeGeneration++;finance=null;financeError='';financeLoadedKey='';clinical=null;clinicalError='';clinicalLoadedKey='';agendaOn='';agendaFormCtx=null;document.body.classList.remove('grade-modal-open');agendaMode=defaultAgendaMode();metricsMonth='';metricsPeriod='month';drill=null;dayDrill=null;analyticsAnswer=null;section.replaceChildren();}};
}};
