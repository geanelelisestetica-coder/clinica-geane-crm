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
 const defaultAgendaMode=()=>{try{const saved=localStorage.getItem(AGENDA_MODE_KEY);if(saved==='day'||saved==='week'||saved==='month')return saved;}catch{} return window.matchMedia?.('(max-width: 768px)').matches?'day':'week';};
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
 const changeDay=(value,step)=>{const date=new Date(value+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+step);return date.toISOString().slice(0,10);};
 const agendaDate=value=>new Intl.DateTimeFormat('pt-BR',{weekday:'short',day:'2-digit',month:'2-digit',timeZone:'America/Sao_Paulo'}).format(new Date(value+'T12:00:00Z'));
 function dayKey(){return clinical?.today||state().workflow?.today||new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
 function ensureFrame(){
  if(section.children.length)return;
  section.innerHTML=`<div id="routine-today"><header class="pearl-overview"><div><h1 id="home-title">Meu dia</h1><p id="dashboard-date"></p></div><div class="dashboard-env" role="group" aria-label="Ambiente"><button type="button" data-env="sistema" aria-pressed="${prefs.env==='sistema'}">Sistema</button><button type="button" data-env="gestao" aria-pressed="${prefs.env==='gestao'}">Gestão</button><button type="button" data-env="crm" aria-pressed="${prefs.env==='crm'}">CRM</button></div><button type="button" class="btn secondary" data-theme-toggle>${prefs.theme==='luxury-dark'?'Tema claro':'Tema escuro'}</button><button type="button" class="btn secondary" data-view="metrics">Métricas</button><button type="button" class="btn primary" data-workspace-schedule>${icon('plus')}Novo agendamento</button></header><section class="grade-hero" id="grade-hero" aria-label="Próximo atendimento"></section><section class="day-panel day-counters-panel" id="day-counters-panel" aria-label="Contadores do dia"></section><section class="day-panel hidden" id="day-drill-panel" aria-label="Lista do contador"></section><div class="day-layout"><div class="routine-day-stack"><section class="day-panel routine-agenda" id="day-agenda-panel" aria-label="Agenda de hoje"></section><section class="day-panel" id="day-finance-panel" aria-label="Financeiro do dia"></section></div><div class="routine-day-stack"><section class="day-panel day-contact-panel" id="day-contact-panel" aria-label="Contatos prioritários do dia"></section><section class="day-panel" id="day-next-panel" aria-label="Próximos acompanhamentos"></section></div></div><div id="day-metrics" class="day-metrics" aria-label="Indicadores da clínica"></div><section class="day-panel" id="day-drafts-panel" aria-label="Rascunhos genéricos"></section></div><div id="routine-agenda" class="hidden"></div><div id="routine-metrics" class="hidden"></div>`;
  applyEnvTheme();
  section.addEventListener('click',event=>{
   // ---- Frente C: drill-down (painel em linha, sem modal), ambientes,
   // tema, favoritos, rascunhos e IA analítica ----
   const drillBtn=event.target.closest('[data-drill]');
   if(drillBtn){drill=drillBtn.dataset.drill;paintMetrics();return;}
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
   if(step){const value=step.dataset.agendaStep;const G=globalThis.GeaneAgendaGrade;agendaOn=value==='today'?dayKey():agendaMode==='month'?(G?G.addMonths(agendaOn,Number(value)):agendaOn):changeDay(agendaOn,Number(value)*(agendaMode==='week'?7:1));paintAgenda();section.querySelector(`[data-agenda-step="${value}"]`)?.focus();}
   const monthDay=event.target.closest('[data-agenda-month-day]');
   if(monthDay){agendaOn=monthDay.dataset.agendaMonthDay;agendaMode='day';try{localStorage.setItem(AGENDA_MODE_KEY,agendaMode);}catch{} paintAgenda();return;}
   const slotBtn=event.target.closest('[data-grade-slot]');
   if(slotBtn){openSlotModal(slotBtn.dataset.gradeSlot);return;}
   if(event.target.closest('[data-grade-slot-close]')){closeSlotModal();return;}
  });
  section.addEventListener('change',event=>{if(event.target.id==='routine-agenda-date'&&event.target.value){agendaOn=event.target.value;paintAgenda();$('routine-agenda-date')?.focus();}if(event.target.id==='routine-metrics-month'){metricsMonth=event.target.value;paintMetrics();$('routine-metrics-month')?.focus();}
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
  const head=`<header class="routine-heading grade-agenda-head"><div><p class="eyebrow grade-agenda-eyebrow">Clínica Geane · Grade Clínica</p><h1>Agenda</h1><p>Horários, intervalos e disponibilidade em um só calendário.</p></div>${write?`<button type="button" class="btn primary" data-workspace-schedule="${esc(agendaOn)}">${icon('plus')}Novo agendamento</button>`:''}</header>`;
  const controls=`<div class="routine-agenda-controls"><div class="routine-agenda-date"><button type="button" class="btn secondary grade-agenda-arrow" data-agenda-step="-1" aria-label="Período anterior">‹</button><strong class="grade-agenda-interval">${esc(label)}</strong><input type="date" id="routine-agenda-date" aria-label="Data da agenda" value="${esc(agendaOn)}"><button type="button" class="btn secondary grade-agenda-arrow" data-agenda-step="1" aria-label="Próximo período">›</button><button type="button" class="btn secondary" data-agenda-step="today">Hoje</button></div><div class="routine-segments" role="group" aria-label="Visualização da agenda"><button type="button" data-agenda-mode="day" aria-pressed="${agendaMode==='day'}">Dia</button><button type="button" data-agenda-mode="week" aria-pressed="${agendaMode==='week'}">Semana</button><button type="button" data-agenda-mode="month" aria-pressed="${agendaMode==='month'}">Mês</button></div></div>`;
  let body='';
  if(!clinical)body=agendaFeedback();
  else if(agendaMode==='month')body=monthGrid();
  else body=timeGrid();
  host.innerHTML=head+`<section class="grade-agenda-card" aria-label="Grade da agenda">${controls}${body}</section><div class="grade-slot-modal hidden" id="grade-slot-modal" role="dialog" aria-modal="true" aria-labelledby="grade-slot-title"></div>`;
 }
 function timeGrid(){
  const G=globalThis.GeaneAgendaGrade;
  const first=agendaMode==='week'?(G?G.weekFirstDay(agendaOn):agendaOn):agendaOn;
  const days=agendaMode==='week'?Array.from({length:7},(_,index)=>G?G.changeDay(first,index):first):[agendaOn];
  const rows=clinical?.agenda||[];
  const today=dayKey();
  const weekdays=['dom','seg','ter','qua','qui','sex','sáb'];
  const headCells=days.map(on=>{const date=new Date(on+'T12:00:00Z'),isToday=on===today;return `<div class="grade-day-head${isToday?' grade-today-col':''}"><span class="grade-day-num">${date.getUTCDate()}</span><span class="grade-day-week">${weekdays[date.getUTCDay()]}</span>${isToday?'<span class="grade-today-seal">Hoje</span>':''}</div>`;}).join('');
  const hourLabels=Array.from({length:9},(_,index)=>{const hour=9+index;return `<span class="grade-hour-label" data-hour="${hour}">${String(hour).padStart(2,'0')}:00</span>`;}).join('')+`<span class="grade-hour-label grade-hour-end" data-hour="18">18:00</span>`;
  const cols=days.map(on=>{
   const dayRows=rows.filter(row=>row.on===on);
   const isToday=on===today;
   const timed=dayRows.filter(row=>G&&G.slotIndex(row.time)!==null);
   const slots=Array.from({length:18},(_,index)=>`<div class="grade-slot" data-grade-row="${index+1}"></div>`).join('');
   const events=timed.map(row=>{const start=G.slotIndex(row.time),span=G.eventSlotSpan(row),tone=G.eventTone(row);return `<button type="button" class="grade-event" data-grade-tone="${tone}" data-grade-row="${start+1}" data-grade-span="${span}" data-grade-slot="${esc(row.id)}" aria-label="${esc(row.time||'Sem horário')} · ${esc(row.patient)} · ${esc(row.title)} · ${esc(G.eventToneLabel(row))}"><span class="grade-event-line"><strong>${esc(row.time||'')}</strong><span>${esc(row.patient)}</span></span><span class="grade-event-line grade-event-sub"><span>${esc(row.title)}</span><span>${esc(G.eventToneLabel(row))}</span></span></button>`;}).join('');
   const ghosts=Array.from({length:9},(_,index)=>{const hour=9+index;const occupied=timed.some(row=>{const start=G.slotIndex(row.time),dur=G.eventDurationMinutes(row);const eventStart=540+start*30;return hour*60<eventStart+dur&&hour*60+60>eventStart;});return occupied?'':`<button type="button" class="grade-ghost" data-grade-row="${index*2+1}" data-grade-span="2" data-workspace-schedule="${esc(on)}" aria-label="Agendar às ${String(hour).padStart(2,'0')}:00">+ Agendar</button>`;}).join('');
   return `<div class="grade-day-col${isToday?' grade-today-col':''}">${slots}${events}${ghosts}</div>`;
  }).join('');
  const untimedRows=days.flatMap(on=>rows.filter(row=>row.on===on&&(!G||G.slotIndex(row.time)===null)));
  const untimed=untimedRows.length?`<section class="grade-untimed"><h3>Sem horário</h3><ul>${untimedRows.map(row=>`<li><button type="button" class="grade-untimed-row" data-grade-slot="${esc(row.id)}"><strong>${esc(row.patient)}</strong><span>${esc(row.title)} · ${esc(agendaStatus[row.status]||'A conferir')}</span></button></li>`).join('')}</ul></section>`:'';
  return `<div class="grade-grid-scroll"><div class="grade-grid" data-grade-days="${days.length}"><div class="grade-grid-head"><span class="grade-grid-corner">Horário</span>${headCells}</div><div class="grade-grid-body"><div class="grade-time-gutter">${hourLabels}</div>${cols}</div></div></div><footer class="grade-agenda-legend"><span class="grade-legend-pill" data-grade-tone="confirmed">Confirmado</span><span class="grade-legend-pill" data-grade-tone="toconfirm">A confirmar</span><span class="grade-legend-pill" data-grade-tone="blocked">Bloqueado</span></footer>${untimed}`;
 }
 function monthGrid(){
  const G=globalThis.GeaneAgendaGrade;
  const [year,month]=agendaOn.split('-').map(Number);
  const cells=G?G.monthCells(year,month):[];
  const rows=clinical?.agenda||[];
  const today=dayKey();
  return `<div class="grade-month-grid" role="grid">${['seg','ter','qua','qui','sex','sáb','dom'].map(day=>`<span class="grade-month-weekday">${day}</span>`).join('')}${cells.map(cell=>{const count=rows.filter(row=>row.on===cell.date).length,date=new Date(cell.date+'T12:00:00Z');return `<button type="button" class="grade-month-cell${cell.inMonth?'':' grade-month-out'}${cell.date===today?' grade-today-col':''}" data-agenda-month-day="${cell.date}"><span class="grade-month-num">${date.getUTCDate()}</span>${count?`<span class="grade-month-count">${count} ${count===1?'item':'itens'}</span>`:''}</button>`;}).join('')}</div>`;
 }
 function openSlotModal(rowId){
  const modal=$('grade-slot-modal'),row=agendaRowsById[rowId];
  if(!modal||!row)return;
  const G=globalThis.GeaneAgendaGrade;
  const tone=G?G.eventTone(row):'scheduled';
  const label=G?G.eventToneLabel(row):agendaStatus[row.status]||'A conferir';
  const dateLabel=G?G.intervalLabel('day',row.on):row.on;
  modal.innerHTML=`<div class="grade-modal-backdrop" data-grade-slot-close></div><div class="grade-modal" role="document"><p class="eyebrow grade-modal-eyebrow">${esc(dateLabel)}</p><h2 id="grade-slot-title">${esc(row.patient)}</h2><p class="grade-modal-line">${esc(row.time||'Sem horário')} · ${esc(row.title)}</p><p><span class="grade-event-seal" data-grade-tone="${tone}">${esc(label)}</span></p><div class="grade-modal-actions"><button type="button" class="btn primary" data-day-patient="${esc(row.personId||'')}" data-day-tab="appointments" data-appointment-id="${esc(row.id||'')}">Ver ficha</button><button type="button" class="btn secondary" data-grade-slot-close>Fechar</button></div></div>`;
  modal.classList.remove('hidden');
  modal.querySelector('.grade-modal-actions .btn.primary')?.focus();
 }
 function closeSlotModal(){const modal=$('grade-slot-modal');if(!modal)return;modal.classList.add('hidden');modal.innerHTML='';}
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
 // Grade Clínica — herói do Início: saudação + próximo atendimento com
 // "Ver ficha" e "Confirmar no WhatsApp" (o número vem da ficha da
 // paciente; sem telefone, o botão de WhatsApp não aparece).
 function paintHero(today, overdue){
  const hero=$('grade-hero');if(!hero)return;
  const G=globalThis.GeaneAgendaGrade;
  const name=(B.session?.()?.user?.name||B.state?.()?.session?.user?.name||'Geane').split(' ')[0]||'Geane';
  const greet=G?G.greeting(new Date().getHours()):'Bom dia';
  const next=G?G.nextAppointment(clinical?.agenda||[],today):null;
  const confirmCount=(clinical?.agenda||[]).filter(row=>row.on===today&&row.status==='scheduled').length;
  const seals='<div class="grade-hero-seals"><span><strong>'+plural(confirmCount,'horário a confirmar','horários a confirmar')+'</strong><small>Na agenda de hoje</small></span><span><strong>'+plural(overdue.length,'acompanhamento atrasado','acompanhamentos atrasados')+'</strong><small>Para revisar</small></span></div>';
  if(!next){hero.innerHTML='<p class="eyebrow grade-hero-eyebrow">Clínica Geane · Hoje</p><h2><em>'+esc(greet)+', '+esc(name)+'.</em></h2><p class="grade-hero-next">Nenhum atendimento marcado para hoje.</p>'+seals;return;}
  const patient=(clinical?.patients||[]).find(p=>p.id===next.personId)||{};
  const wa=G?.whatsappLink(patient.phone,'Olá, '+(next.patient||'Paciente')+'! Confirmando seu atendimento de hoje às '+(next.time||'')+' ('+(next.title||'atendimento')+').');
  hero.innerHTML='<p class="eyebrow grade-hero-eyebrow">Clínica Geane · Hoje</p><h2><em>'+esc(greet)+', '+esc(name)+'.</em></h2><p class="grade-hero-next"><strong>'+esc(next.time||'')+'</strong> · Próximo atendimento — '+esc(next.patient||'Paciente')+' · '+esc(next.title||'Atendimento')+'</p><div class="grade-hero-actions"><button type="button" class="btn grade-hero-primary" data-day-patient="'+esc(next.personId||'')+'" data-day-tab="appointments" data-appointment-id="'+esc(next.id||'')+'">Ver ficha</button>'+(wa?'<a class="btn grade-hero-whats" href="'+esc(wa)+'" target="_blank" rel="noopener">Confirmar no WhatsApp</a>':'')+'</div>'+seals;
 }
 function paintDay(){
  if(!$('day-metrics'))return;const today=dayKey(),eligible=(clinical?.tasks||[]).filter(task=>task.status==='pending'&&task.can_message!==false),todayTasks=eligible.filter(task=>task.scheduled_on===today),overdue=eligible.filter(task=>task.scheduled_on&&task.scheduled_on<today),patients=(clinical?.patients||[]).filter(p=>!p.archived),numbers=dayNumbers(),t=finance?.totals||{},goal=amount(t.goal),achievement=goal>0&&amount(t.sales)!==null?Math.max(0,Number(t.sales)/goal):null,card=(label,value,hint)=>{const text=String(value),currency=text.startsWith('R$'),wide=currency&&text.length>=14,figure=currency?'<span class="day-currency">R$</span> <span class="day-number">'+esc(text.replace(/^R\$\s*/,''))+'</span>':esc(value);return '<article class="day-metric'+(wide?' wide-value':'')+'"><span>'+label+'</span><strong>'+figure+'</strong><small>'+esc(hint)+'</small></article>';},financialHint=financeError?'Não foi possível atualizar':'Consultando o financeiro…';
  $('day-metrics').innerHTML=card('Contatos de hoje',clinical?String(todayTasks.length):'—',clinical?overdue.length+' atrasados para revisar':clinicalError?'Não foi possível atualizar':'Consultando os acompanhamentos…')+card('Pacientes ativas',clinical?String(patients.filter(p=>p.category_id==='active').length):'—',clinical?plural(patients.length,'paciente no CRM','pacientes no CRM'):'Conforme os atendimentos registrados')+card('Recebido hoje',finance?money(numbers.received):'—',finance?'Entradas líquidas confirmadas':financialHint)+'<article class="day-metric"><span>Meta do mês</span><strong>'+(achievement===null?'—':new Intl.NumberFormat('pt-BR',{style:'percent',maximumFractionDigits:0}).format(achievement))+'</strong><small>'+esc(finance?(goal===null?'Meta ainda não definida':money(Number(t.sales||0))+' de '+money(goal)):financialHint)+'</small>'+(achievement===null?'':'<span class="goal-progress" role="img" aria-label="'+Math.round(achievement*100)+'% da meta"><span data-bar-width="'+(Math.round(Math.max(0,Math.min(100,achievement*100))/5)*5)+'"></span></span>')+'</article>';
  paintHero(today,overdue);
  // ---- Frente C: rascunhos genéricos (texto sem dados de paciente,
  // editável em linha, sem modal) ----
  const draftsHost=$('day-drafts-panel');
  if(draftsHost)draftsHost.innerHTML='<header><h2>Rascunhos genéricos</h2><button type="button" class="text-button" data-draft-add> Novo rascunho</button></header><p>Textos prontos para qualquer paciente — edite aqui e copie na hora de conversar. Nada aqui usa dados de paciente.</p><ul class="drafts-list">'+prefs.drafts.map(draft=>'<li><textarea data-draft-text="'+esc(draft.id)+'" rows="2" aria-label="Rascunho genérico">'+esc(draft.text)+'</textarea><div class="drafts-actions"><button type="button" class="btn secondary" data-draft-copy="'+esc(draft.id)+'">Copiar</button><button type="button" class="btn secondary" data-draft-delete="'+esc(draft.id)+'">Excluir</button></div></li>').join('')+'</ul>';
  const schedule=(clinical?.agenda||[]).filter(row=>row.on===today&&['scheduled','confirmed','completed','attended'].includes(row.status));
  $('day-agenda-panel').innerHTML='<header><h2>Hoje na agenda</h2><button type="button" class="text-button" data-view="agenda">Abrir agenda '+icon('right')+'</button></header>'+(clinical?(schedule.length?scheduleRows(schedule.slice(0,5)):'<p class="day-empty">Nenhum agendamento para hoje.</p>'):agendaFeedback());
  const sorted=[...overdue,...todayTasks].sort((a,b)=>String(a.scheduled_on).localeCompare(String(b.scheduled_on))||String(a.patient_name).localeCompare(String(b.patient_name),'pt-BR')),taskName=task=>task.patient_name||patients.find(p=>p.id===task.person_id)?.name||'Paciente',taskReason=task=>task.reason||task.procedure_name||task.step_label||'Acompanhamento registrado',shortDate=value=>value?new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'short',timeZone:'America/Sao_Paulo'}).format(new Date(value+'T12:00:00Z')).replace('.',''):'Sem data';
  const due=task=>task.scheduled_on&&task.scheduled_on<=today;
  const counters=[['Contatos atrasados',overdue.length,'overdue'],['Pós-procedimentos',eligible.filter(t=>t.kind==='procedure'&&due(t)).length,'procedure'],['Follow-ups comerciais',eligible.filter(t=>t.commercial&&due(t)).length,'commercial'],['Manutenções',eligible.filter(t=>(t.maintenance===true||t.step_key==='maintenance')&&due(t)).length,'maintenance'],['Agendamentos para confirmar',(clinical?.agenda||[]).filter(row=>row.on===today&&row.status==='scheduled').length,'confirm']];
  $('day-counters-panel').innerHTML='<h2>Hoje em números</h2><p>Toque em um contador para ver exatamente quem compõe o número.</p><div class="day-counters">'+counters.map(([label,count,key])=>`<button type="button" class="day-counter" data-day-drill="${key}" aria-pressed="${dayDrill===key}"><strong>${count}</strong><span>${label}</span></button>`).join('')+'</div>';
  const drillHost=$('day-drill-panel');
  if(drillHost){
   if(!dayDrill){drillHost.classList.add('hidden');drillHost.innerHTML='';}
   else{
    const drillTasks=dayDrill==='overdue'?overdue:dayDrill==='procedure'?eligible.filter(t=>t.kind==='procedure'&&due(t)):dayDrill==='commercial'?eligible.filter(t=>t.commercial&&due(t)):dayDrill==='maintenance'?eligible.filter(t=>(t.maintenance===true||t.step_key==='maintenance')&&due(t)):[];
    const drillLabel={overdue:'Contatos atrasados',procedure:'Pós-procedimentos',commercial:'Follow-ups comerciais',maintenance:'Manutenções',confirm:'Agendamentos para confirmar'}[dayDrill];
    const rows=dayDrill==='confirm'?(clinical?.agenda||[]).filter(row=>row.on===today&&row.status==='scheduled').map(row=>({personId:row.personId,title:row.patient+' · '+(row.title||'Agendamento'),on:row.time||''})):drillTasks.map(task=>({personId:task.person_id,title:(task.patient_name||patients.find(p=>p.id===task.person_id)?.name||'Paciente')+' · '+(task.reason||task.procedure_name||task.step_label||'Acompanhamento'),on:task.scheduled_on||''}));
    drillHost.classList.remove('hidden');
    drillHost.innerHTML='<header><h2>'+esc(drillLabel)+' · '+rows.length+'</h2><button type="button" class="text-button" data-day-drill-close>Fechar</button></header>'+(rows.length?'<ul class="drill-list">'+rows.map(row=>'<li><button type="button" data-day-patient="'+esc(row.personId||'')+'"><strong>'+esc(row.title)+'</strong><small>'+esc(row.on||'Sem data')+'</small></button></li>').join('')+'</ul>':'<p class="day-empty">Nenhum registro neste contador.</p>');
   }
  }
  const relReady=B.relationshipReady?.();
  if(!relReady&&clinical&&!relEnsurePending){relEnsurePending=true;void B.ensureRelationship?.().then(()=>{relEnsurePending=false;if(active&&screen==='dashboard')paintDay();}).catch(()=>{relEnsurePending=false;});}
  const fallbackRow=task=>'<button type="button" class="day-contact-row" data-day-patient="'+esc(task.person_id)+'"><time datetime="'+esc(task.scheduled_on)+'">'+esc(shortDate(task.scheduled_on))+'</time><span><strong>'+esc(taskName(task))+'</strong><small>'+esc(taskReason(task))+'</small></span><em class="day-contact-status '+(task.scheduled_on<today?'overdue':'today')+'">'+(task.scheduled_on<today?'Atrasado':'Hoje')+'</em>'+icon('right')+'</button>';
  const listHtml=sorted.slice(0,12).map(task=>relReady?(B.relationshipTaskCard(task,'cards')||fallbackRow(task)):fallbackRow(task)).join('');
  $('day-contact-panel').innerHTML='<header><h2>Resolver hoje</h2><button type="button" class="text-button" data-view="relationship-week">Ver todos '+icon('right')+'</button></header><div class="day-contact-list">'+(clinical?(listHtml||'<p class="day-empty">Nenhum contato pendente para hoje. Os próximos acompanhamentos continuam ao lado.</p>'):'<p class="day-empty">'+(clinicalError?esc(clinicalError):'Organizando os acompanhamentos…')+'</p>')+'</div>'+(sorted.length>12?'<p>Mostrando 12 de '+sorted.length+' tarefas de hoje e atrasadas.</p>':'')+(clinicalError?'<button type="button" class="text-button" data-day-refresh>Tentar novamente</button>':'');
  const financeLinks=[['A cobrar hoje','patient',numbers.patient],['Repasses de hoje','acquirer',numbers.operator],['Despesas de hoje','expense',numbers.payable]];
  $('day-finance-panel').innerHTML='<header><h2>Financeiro do dia</h2></header><div class="day-cash routine-day-cash">'+financeLinks.map(([label,key,value])=>'<button type="button" data-view="finance" data-finance-focus="'+key+'" data-finance-period="today"><span>'+label+'</span><strong>'+esc(finance?money(value):'—')+'</strong></button>').join('')+'</div>'+(financeError?'<p class="day-finance-error">'+esc(financeError)+' <button type="button" data-day-refresh>Tentar novamente</button></p>':'');
  const upcoming=eligible.filter(task=>task.scheduled_on&&task.scheduled_on>today).sort((a,b)=>a.scheduled_on.localeCompare(b.scheduled_on)||String(a.patient_name).localeCompare(String(b.patient_name),'pt-BR')).slice(0,4);$('day-next-panel').innerHTML='<header><h2>Próximos acompanhamentos</h2><button type="button" class="text-button" data-view="relationship-week">Ver todos '+icon('right')+'</button></header><div class="day-next-list">'+(upcoming.map(task=>'<button type="button" data-day-patient="'+esc(task.person_id)+'"><strong>'+esc(taskName(task))+'</strong><span>'+esc(shortDate(task.scheduled_on)+' · '+taskReason(task))+'</span></button>').join('')||'<p class="day-empty">'+(clinical?'Nenhum acompanhamento futuro nesta seleção.':clinicalError?'Aguardando uma nova consulta dos acompanhamentos.':'Consultando os acompanhamentos…')+'</p>')+'</div>';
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
  </div>${execPct===null?'':'<p>Valor executado: <span class="goal-progress" role="img" aria-label="'+execPct+'% do contratado executado"><span data-bar-width="'+(Math.round(Math.min(100,execPct)/5)*5)+'"></span></span> '+execPct+'% do contratado já virou atendimento.</p>'}<p>Rentabilidade por procedimento/paciente ainda não existe: o cadastro não tem custo por procedimento. Pendente de decisão da Geane (ver relatório da frente).</p></section>`;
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
  const drillPanel=drillInfo?`<section class="day-panel drill-panel" aria-label="Detalhe do indicador"><header><h2>${esc(drillInfo.title)} · ${drillInfo.members.length}</h2><button type="button" class="text-button" data-drill-close>Fechar</button></header>${drillInfo.members.length?'<ul class="drill-list">'+drillInfo.members.map(m=>'<li><button type="button" data-day-patient="'+esc(m.personId||'')+'"><strong>'+esc(m.name)+'</strong></button></li>').join('')+'</ul>':'<p class="day-empty">Nenhum registro compõe este número neste período.</p>'}</section>`:'';
  const funnelSection=`<section class="day-panel" aria-label="Funil completo"><header><h2>Funil completo</h2><span>${esc(plural(data.totals.contacts,'contato','contatos'))} · ${esc(plural(data.totals.attendedPatients,'paciente atendida','pacientes atendidas'))}</span></header><div class="day-metrics metrics-funnel">${data.stages.map(stage=>`<button type="button" class="day-metric drill-card" data-drill="stage:${stage.id}" aria-pressed="${drill==='stage:'+stage.id}"><span>${esc(stage.label)}</span><strong>${esc(String(stage.count))}</strong><small>${esc(rate(stage))}</small></button>`).join('')}</div>
  <details class="metrics-explainer"><summary>Como ler</summary><dl>${data.stages.map(stage=>`<div><dt>${esc(stage.label)}</dt><dd>${esc(dictDef(stage.id==='firstConsulted'?'primeiras-consultas':stage.id)||stage.definition)}</dd></div>`).join('')}</dl><p>Origens e cidades mostram as pacientes da primeira consulta do período escolhido. Toque em um cartão para ver quem compõe o número. Vendas e fechamento usam a mesma definição do financeiro (${esc(dictDef('vendas')||'ver dicionário')}).</p></details></section>`;
  const proceduresSection=`<section class="day-panel" aria-label="Procedimentos mais feitos"><h2>Procedimentos mais feitos${selected&&!hasFreePeriod?' · '+esc(monthName(selected)):''}</h2>${data.topProcedures.length?`<ul class="metrics-rank">${data.topProcedures.map(row=>`<li><button type="button" class="metrics-spender" data-drill="procedure:${esc(row.key||row.label)}"><span><strong>${esc(row.label)}</strong></span><strong>${esc(String(row.count))} ×</strong></button></li>`).join('')}</ul>`:'<p class="day-empty">Nenhum procedimento realizado neste período.</p>'}</section>`;
  const spendersSection=`<section class="day-panel" aria-label="Quem gastou mais"><h2>Quem gastou mais${selected&&!hasFreePeriod?' · '+esc(monthName(selected)):''}</h2>${data.topSpenders.length?`<ul class="metrics-rank">${data.topSpenders.map(row=>`<li><button type="button" class="metrics-spender" data-drill="spender:${esc(row.personId)}"><span><strong>${esc(row.name)}</strong><small>${esc(String(row.purchases))} ${esc(row.purchases===1?'compra':'compras')}</small></span><strong>${esc(money(row.total))}</strong></button></li>`).join('')}</ul>`:'<p class="day-empty">Nenhuma venda neste período.</p>'}</section>`;
  const originsSection=`<div class="day-layout metrics-lists"><section class="day-panel" aria-label="De onde vêm as pacientes"><h2>De onde vêm as pacientes</h2>${data.origins.length?`<ul class="metrics-rank">${data.origins.map(row=>`<li><button type="button" class="metrics-spender" data-drill="origin:${esc(row.origin)}"><span>${esc(row.origin)}</span><strong>${esc(plural(row.count,'paciente','pacientes'))}</strong></button></li>`).join('')}</ul>`:'<p class="day-empty">Nenhuma origem registrada.</p>'}</section>
  <section class="day-panel" aria-label="De quais cidades"><h2>De quais cidades</h2>${data.cities.length?`<ul class="metrics-rank">${data.cities.map(row=>`<li><button type="button" class="metrics-spender" data-drill="city:${esc(row.city)}"><span>${esc(row.city)}</span><strong>${esc(plural(row.count,'paciente','pacientes'))}</strong></button></li>`).join('')}</ul>`:'<p class="day-empty">Nenhuma cidade registrada.</p>'}</section></div>`;
  // ---- Frente C: IA analítica (perguntas sobre os dados, com origem) ----
  const analyticsSection=`<section class="day-panel" aria-label="Pergunte aos dados"><header><h2>Pergunte aos dados</h2><span>Só para usuários logados · a resposta cita a origem de cada número</span></header>
  <p>Exemplos: “quanto vendemos?”, “qual a retenção?”, “oportunidades em aberto?”, “taxa de resposta de campanhas?”. Nenhum dado sai do servidor para responder.</p>
  <div class="analytics-ask"><input id="analytics-question" type="text" maxlength="500" placeholder="Pergunte sobre vendas, retenção, oportunidades…" aria-label="Pergunta sobre os dados" value="${esc(analyticsAnswer?.asked||'')}"><button type="button" class="btn primary" data-analytics-ask ${analyticsLoading?'disabled':''}>${analyticsLoading?'Perguntando…':'Perguntar'}</button></div>
  ${analyticsAnswer?(analyticsAnswer.ok?`<div class="analytics-answer"><p><strong>${esc(analyticsAnswer.answer)}</strong></p>${analyticsAnswer.sources?.length?'<p>Origem: '+analyticsAnswer.sources.map(s=>esc(s.label)+' — '+esc(s.definition)).join(' | ')+'</p>':''}${analyticsAnswer.table?.length?'<table class="analytics-table"><thead><tr>'+Object.keys(analyticsAnswer.table[0]).map(k=>'<th>'+esc(k)+'</th>').join('')+'</tr></thead><tbody>'+analyticsAnswer.table.map(row=>'<tr>'+Object.values(row).map(v=>'<td>'+esc(String(v))+'</td>').join('')+'</tr>').join('')+'</tbody></table>':''}</div>`:`<p class="day-empty" role="alert">${esc(analyticsAnswer.error||'Não foi possível responder.')}</p>`):''}</section>`;
  const sections={funnel:funnelSection,review,charts,management,opportunities,procedures:`<div class="day-layout metrics-lists">${proceduresSection}${spendersSection}</div>`,spenders:'',origins:originsSection,analytics:analyticsSection};
  const ordered=orderedCards().filter(id=>cardVisible(id)&&sections[id]);
  const personalize=`<details class="metrics-personalize"><summary>Personalizar esta tela</summary>
   <div class="personalize-grid"><div><h3>Ambiente</h3><div class="dashboard-env" role="group" aria-label="Ambiente"><button type="button" data-env="sistema" aria-pressed="${prefs.env==='sistema'}">Sistema</button><button type="button" data-env="gestao" aria-pressed="${prefs.env==='gestao'}">Gestão</button><button type="button" data-env="crm" aria-pressed="${prefs.env==='crm'}">CRM</button></div>
   <h3>Tema</h3><button type="button" class="btn secondary" data-theme-toggle>${prefs.theme==='luxury-dark'?'Tema claro (Luxury)':'Tema escuro (Luxury Dark)'}</button>
   <h3>Página inicial</h3><label>Quando abrir o sistema, começar em <select id="prefs-home-view"><option value="dashboard" ${prefs.homeView==='dashboard'?'selected':''}>Meu dia</option><option value="metrics" ${prefs.homeView==='metrics'?'selected':''}>Métricas</option><option value="agenda" ${prefs.homeView==='agenda'?'selected':''}>Agenda</option></select></label></div>
   <div><h3>Cards</h3><ul class="personalize-cards">${METRIC_CARDS.map(([id,label])=>`<li><label><input type="checkbox" data-card-toggle="${id}" ${cardVisible(id)?'checked':''}> ${esc(label)}</label><span><button type="button" data-card="${id}" data-card-move="-1" aria-label="Mover ${esc(label)} para cima">↑</button><button type="button" data-card="${id}" data-card-move="1" aria-label="Mover ${esc(label)} para baixo">↓</button></span></li>`).join('')}</ul></div></div>
   <p>Suas preferências ficam salvas neste dispositivo, na sua conta (${esc(B.session?.()?.user?.username||B.state?.()?.session?.user?.username||'usuário')}).</p></details>`;
  const filters=`<div class="metrics-filters" role="group" aria-label="Filtros das métricas">
   <label>De <input id="metrics-from" type="date" value="${esc(metricsFilters.from)}"></label>
   <label>Até <input id="metrics-to" type="date" value="${esc(metricsFilters.to)}"></label>
   <label>Procedimento <select id="metrics-procedure"><option value="">Todos</option>${data.availableFilters.procedures.map(p=>`<option ${metricsFilters.procedure===p?'selected':''}>${esc(p)}</option>`).join('')}</select></label>
   <label>Origem <select id="metrics-origin"><option value="">Todas</option>${data.availableFilters.origins.map(o=>`<option ${metricsFilters.origin===o?'selected':''}>${esc(o)}</option>`).join('')}</select></label>
   <label>Forma de pagamento <select id="metrics-payment"><option value="">Todas</option>${data.availableFilters.paymentMethods.map(p=>`<option ${metricsFilters.paymentMethod===p?'selected':''}>${esc(p)}</option>`).join('')}</select></label>
   <button type="button" class="btn secondary" data-metrics-clear>Limpar filtros</button></div>
   ${hasFreePeriod?'<p>Período livre aplicado: o mês acima fica suspenso e o funil passa a contar a coorte do período.</p>':''}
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
  schedule.dataset.workspaceSchedule=today;
  schedule.hidden=B.canWrite?.()===false;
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
