globalThis.GeaneDashboardUI={install(B){
 const $=id=>document.getElementById(id),esc=B.esc,icon=B.icon,state=()=>B.state();let active=false,finance=null,financeLoading=null,financeError='',financeGeneration=0,financeLoadedKey='',clinical=null,clinicalLoading=null,clinicalError='',clinicalLoadedKey='';
 const section=document.createElement('section');section.id='priority-dashboard';section.className='priority-dashboard pearl-home hidden';section.setAttribute('aria-label','Rotina da clínica');$('records-section').before(section);
 let screen='',agendaOn='',agendaMode='day',metricsMonth='';
 const agendaStatus={scheduled:'Agendado',confirmed:'Confirmado',completed:'Concluído',attended:'Concluído',cancelled:'Cancelado',no_show:'Não compareceu',missed:'Não compareceu'};
 const agendaTone={confirmed:'success',completed:'success',attended:'success',no_show:'warning',missed:'warning',cancelled:'danger'};
 const changeDay=(value,step)=>{const date=new Date(value+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+step);return date.toISOString().slice(0,10);};
 const agendaDate=value=>new Intl.DateTimeFormat('pt-BR',{weekday:'short',day:'2-digit',month:'2-digit',timeZone:'America/Sao_Paulo'}).format(new Date(value+'T12:00:00Z'));
 function dayKey(){return clinical?.today||state().workflow?.today||new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
 function ensureFrame(){
  if(section.children.length)return;
  section.innerHTML=`<div id="routine-today"><header class="pearl-overview"><div><h1 id="home-title">Meu dia</h1><p id="dashboard-date"></p></div><button type="button" class="btn secondary" data-view="metrics">Métricas</button><button type="button" class="btn primary" data-workspace-schedule>${icon('plus')}Novo agendamento</button></header><div class="day-layout"><div class="routine-day-stack"><section class="day-panel routine-agenda" id="day-agenda-panel" aria-label="Agenda de hoje"></section><section class="day-panel" id="day-finance-panel" aria-label="Financeiro do dia"></section></div><div class="routine-day-stack"><section class="day-panel day-contact-panel" id="day-contact-panel" aria-label="Contatos prioritários do dia"></section><section class="day-panel" id="day-next-panel" aria-label="Próximos acompanhamentos"></section></div></div><div id="day-metrics" class="day-metrics" aria-label="Indicadores da clínica"></div></div><div id="routine-agenda" class="hidden"></div><div id="routine-metrics" class="hidden"></div>`;
  section.addEventListener('click',event=>{
   const person=event.target.closest('[data-day-patient]');
   if(person)window.dispatchEvent(new CustomEvent('geane:open-patient',{detail:{personId:person.dataset.dayPatient,tab:person.dataset.dayTab||'relationship',appointmentId:person.dataset.appointmentId}}));
   if(event.target.closest('[data-day-refresh]')){if(screen==='dashboard')void loadFinance(true);void loadClinical(true);}
   const mode=event.target.closest('[data-agenda-mode]'),step=event.target.closest('[data-agenda-step]');
   if(mode){agendaMode=mode.dataset.agendaMode;paintAgenda();section.querySelector(`[data-agenda-mode="${agendaMode}"]`)?.focus();}
   if(step){const value=step.dataset.agendaStep;agendaOn=value==='today'?dayKey():changeDay(agendaOn,Number(value)*(agendaMode==='week'?7:1));paintAgenda();section.querySelector(`[data-agenda-step="${value}"]`)?.focus();}
  });
  section.addEventListener('change',event=>{if(event.target.id==='routine-agenda-date'&&event.target.value){agendaOn=event.target.value;paintAgenda();$('routine-agenda-date')?.focus();}if(event.target.id==='routine-metrics-month'){metricsMonth=event.target.value;paintMetrics();$('routine-metrics-month')?.focus();}});
 }
 function scheduleRows(rows){
  return `<div class="routine-agenda-columns"><span>Horário</span><span>Paciente e atendimento</span><span>Situação</span></div><ul class="routine-agenda-list">${rows.map(row=>`<li><button type="button" class="routine-agenda-row" aria-label="${esc(row.time||'Sem horário')} · ${esc(row.patient)} · ${esc(row.title)} · ${esc(agendaStatus[row.status]||'A conferir')}" data-day-patient="${esc(row.personId)}" data-day-tab="appointments" data-appointment-id="${esc(row.id)}"><span>${esc(row.time||'Sem horário')}</span><span><strong>${esc(row.patient)}</strong><small>${esc(row.title)}</small></span><span class="routine-agenda-status routine-status" data-tone="${agendaTone[row.status]||'neutral'}">${esc(agendaStatus[row.status]||'A conferir')}</span></button></li>`).join('')}</ul>`;
 }
 function agendaFeedback(){return clinicalError?`<p class="day-empty" role="alert">${esc(clinicalError)}</p><button type="button" class="btn secondary" data-day-refresh>Tentar novamente</button>`:'<p class="day-empty" role="status">Consultando a agenda…</p>';}
 function paintAgenda(){
  if(!agendaOn)agendaOn=dayKey();
  const first=agendaMode==='week'?changeDay(agendaOn,-(new Date(agendaOn+'T12:00:00Z').getUTCDay()+6)%7):agendaOn;
  const days=Array.from({length:agendaMode==='week'?7:1},(_,index)=>changeDay(first,index));
  const write=B.canWrite?.()!==false;
  $('routine-agenda').dataset.mode=agendaMode;
  $('routine-agenda').innerHTML=`<header class="routine-heading"><div><h1>Agenda</h1><p>Horários e retornos da clínica.</p></div>${write?`<button type="button" class="btn primary" data-workspace-schedule="${esc(agendaOn)}">${icon('plus')}Novo agendamento</button>`:''}</header>
  <div class="routine-agenda-controls"><div class="routine-segments" role="group" aria-label="Visualização da agenda"><button type="button" data-agenda-mode="day" aria-pressed="${agendaMode==='day'}">Dia</button><button type="button" data-agenda-mode="week" aria-pressed="${agendaMode==='week'}">Semana</button></div><div class="routine-agenda-date"><button type="button" class="btn secondary" data-agenda-step="-1" aria-label="Período anterior">‹</button><input type="date" id="routine-agenda-date" aria-label="Data da agenda" value="${esc(agendaOn)}"><button type="button" class="btn secondary" data-agenda-step="1" aria-label="Próximo período">›</button><button type="button" class="btn secondary" data-agenda-step="today">Hoje</button></div></div>
  ${clinical?days.map(on=>{const rows=(clinical.agenda||[]).filter(row=>row.on===on);return `<section class="day-panel routine-agenda"><h2>${esc(agendaDate(on))}</h2>${rows.length?scheduleRows(rows):'<p class="day-empty">Nenhum agendamento neste dia.</p>'}</section>`;}).join(''):agendaFeedback()}`;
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
 function paintDay(){
  if(!$('day-metrics'))return;const today=dayKey(),eligible=(clinical?.tasks||[]).filter(task=>task.status==='pending'&&task.can_message!==false),todayTasks=eligible.filter(task=>task.scheduled_on===today),overdue=eligible.filter(task=>task.scheduled_on&&task.scheduled_on<today),patients=(clinical?.patients||[]).filter(p=>!p.archived),numbers=dayNumbers(),t=finance?.totals||{},goal=amount(t.goal),achievement=goal>0&&amount(t.sales)!==null?Math.max(0,Number(t.sales)/goal):null,card=(label,value,hint)=>{const text=String(value),currency=text.startsWith('R$'),wide=currency&&text.length>=14,figure=currency?'<span class="day-currency">R$</span> <span class="day-number">'+esc(text.replace(/^R\$\s*/,''))+'</span>':esc(value);return '<article class="day-metric'+(wide?' wide-value':'')+'"><span>'+label+'</span><strong>'+figure+'</strong><small>'+esc(hint)+'</small></article>';},financialHint=financeError?'Não foi possível atualizar':'Consultando o financeiro…';
  $('day-metrics').innerHTML=card('Contatos de hoje',clinical?String(todayTasks.length):'—',clinical?overdue.length+' atrasados para revisar':clinicalError?'Não foi possível atualizar':'Consultando os acompanhamentos…')+card('Pacientes ativas',clinical?String(patients.filter(p=>p.category_id==='active').length):'—',clinical?patients.length+' pacientes no CRM':'Conforme os atendimentos registrados')+card('Recebido hoje',finance?money(numbers.received):'—',finance?'Entradas líquidas confirmadas':financialHint)+card('Meta do mês',achievement===null?'—':new Intl.NumberFormat('pt-BR',{style:'percent',maximumFractionDigits:0}).format(achievement),finance?(goal===null?'Meta ainda não definida':money(Number(t.sales||0))+' de '+money(goal)):financialHint);
  const schedule=(clinical?.agenda||[]).filter(row=>row.on===today&&['scheduled','confirmed','completed','attended'].includes(row.status));
  $('day-agenda-panel').innerHTML='<header><h2>Agenda de hoje</h2><button type="button" class="text-button" data-view="agenda">Abrir agenda '+icon('right')+'</button></header>'+(clinical?(schedule.length?scheduleRows(schedule.slice(0,5)):'<p class="day-empty">Nenhum agendamento para hoje.</p>'):agendaFeedback());
  const sorted=[...overdue,...todayTasks].sort((a,b)=>String(a.scheduled_on).localeCompare(String(b.scheduled_on))||String(a.patient_name).localeCompare(String(b.patient_name),'pt-BR')),taskName=task=>task.patient_name||patients.find(p=>p.id===task.person_id)?.name||'Paciente',taskReason=task=>task.reason||task.procedure_name||task.step_label||'Acompanhamento registrado',shortDate=value=>value?new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'short',timeZone:'America/Sao_Paulo'}).format(new Date(value+'T12:00:00Z')).replace('.',''):'Sem data';
  $('day-contact-panel').innerHTML='<header><h2>Contatos prioritários</h2><button type="button" class="text-button" data-view="relationship-week">Ver todos '+icon('right')+'</button></header><div class="day-contact-list">'+(clinical?(sorted.slice(0,5).map(task=>'<button type="button" class="day-contact-row" data-day-patient="'+esc(task.person_id)+'"><time datetime="'+esc(task.scheduled_on)+'">'+esc(shortDate(task.scheduled_on))+'</time><span><strong>'+esc(taskName(task))+'</strong><small>'+esc(taskReason(task))+'</small></span><em class="day-contact-status '+(task.scheduled_on<today?'overdue':'today')+'">'+(task.scheduled_on<today?'Atrasado':'Hoje')+'</em>'+icon('right')+'</button>').join('')||'<p class="day-empty">Nenhum contato pendente para hoje. Os próximos acompanhamentos continuam ao lado.</p>'):'<p class="day-empty">'+(clinicalError?esc(clinicalError):'Organizando os acompanhamentos…')+'</p>')+'</div>'+(sorted.length>5?'<p>Mostrando 5 de '+sorted.length+' contatos de hoje e atrasados.</p>':'')+(clinicalError?'<button type="button" class="text-button" data-day-refresh>Tentar novamente</button>':'');
  const financeLinks=[['A cobrar hoje','patient',numbers.patient],['Repasses de hoje','acquirer',numbers.operator],['Despesas de hoje','expense',numbers.payable]];
  $('day-finance-panel').innerHTML='<header><h2>Financeiro do dia</h2></header><div class="day-cash routine-day-cash">'+financeLinks.map(([label,key,value])=>'<button type="button" data-view="finance" data-finance-focus="'+key+'" data-finance-period="today"><span>'+label+'</span><strong>'+esc(finance?money(value):'—')+'</strong></button>').join('')+'</div>'+(financeError?'<p class="day-finance-error">'+esc(financeError)+' <button type="button" data-day-refresh>Tentar novamente</button></p>':'');
  const upcoming=eligible.filter(task=>task.scheduled_on&&task.scheduled_on>today).sort((a,b)=>a.scheduled_on.localeCompare(b.scheduled_on)||String(a.patient_name).localeCompare(String(b.patient_name),'pt-BR')).slice(0,4);$('day-next-panel').innerHTML='<header><h2>Próximos acompanhamentos</h2><button type="button" class="text-button" data-view="relationship-week">Ver todos '+icon('right')+'</button></header><div class="day-next-list">'+(upcoming.map(task=>'<button type="button" data-day-patient="'+esc(task.person_id)+'"><strong>'+esc(taskName(task))+'</strong><span>'+esc(shortDate(task.scheduled_on)+' · '+taskReason(task))+'</span></button>').join('')||'<p class="day-empty">'+(clinical?'Nenhum acompanhamento futuro nesta seleção.':clinicalError?'Aguardando uma nova consulta dos acompanhamentos.':'Consultando os acompanhamentos…')+'</p>')+'</div>';
 }
 function paintScreen(){if(screen==='agenda')paintAgenda();else if(screen==='metrics')paintMetrics();else paintDay();}
 async function loadClinical(force=false){if(clinicalLoading)return clinicalLoading;const key=dayKey();if(!force&&clinicalLoadedKey===key)return;const token=financeGeneration;clinicalError='';clinicalLoading=B.api('relationship-state').then(value=>{if(token!==financeGeneration)return;clinical=value;clinicalLoadedKey=key;}).catch(()=>{if(token===financeGeneration)clinicalError='Não foi possível consultar os acompanhamentos.';}).finally(()=>{clinicalLoading=null;if(active&&token===financeGeneration)paintScreen();});return clinicalLoading;}
 async function loadFinance(force=false){if(financeLoading)return financeLoading;const key=dayKey().slice(0,7);if(!force&&financeLoadedKey===key)return;const token=financeGeneration;financeError='';financeLoading=B.api('finance-state&year='+key.slice(0,4)+'&month='+Number(key.slice(5,7))).then(value=>{if(token!==financeGeneration)return;finance=value;financeLoadedKey=key;}).catch(()=>{if(token===financeGeneration)financeError='O financeiro não está disponível agora.';}).finally(()=>{financeLoading=null;if(active&&token===financeGeneration)paintScreen();});return financeLoading;}
 function monthName(key){return new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric'}).format(new Date(key+'-01T12:00:00Z'));}
 function compareText(current,previous,format){const diff=current-previous;if(diff===0)return 'igual ao mês anterior';return (diff>0?'+':'−')+format(Math.abs(diff))+' vs. mês anterior';}
 function paintMetrics(){
  const host=$('routine-metrics');if(!host)return;
  if(!clinical){host.innerHTML=clinicalError?`<p class="day-empty" role="alert">${esc(clinicalError)}</p><button type="button" class="btn secondary" data-day-refresh>Tentar novamente</button>`:'<p class="day-empty" role="status">Consultando as métricas…</p>';return;}
  const M=globalThis.GeaneClinicMetrics;
  if(!M){host.innerHTML='<p class="day-empty" role="alert">As métricas não carregaram. Atualize a página.</p>';return;}
  const current=dayKey().slice(0,7),selected=metricsMonth==='all'?null:(metricsMonth||current);
  const data=M.buildClinicMetrics({patients:clinical.patients||[],commercialRows:finance?.commercialRows||[],procedureCatalog:clinical.procedure_catalog||[],month:selected,today:dayKey()});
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
  host.innerHTML=`<header class="pearl-overview"><div><h1>Métricas</h1><p>Funil, procedimentos, pacientes e origens — sem planilha.</p></div><label class="metrics-period">Período <select id="routine-metrics-month" aria-label="Período das métricas">${months.map(key=>`<option value="${esc(key)}" ${selected===key?'selected':''}>${esc(monthName(key))}</option>`).join('')}<option value="all" ${selected===null?'selected':''}>Todo o período</option></select></label></header>
  <section class="day-panel" aria-label="Funil completo"><header><h2>Funil completo</h2><span>${esc(String(data.totals.contacts))} contatos · ${esc(String(data.totals.attendedPatients))} pacientes atendidas</span></header><div class="day-metrics metrics-funnel">${data.stages.map(stage=>metric(stage.label,String(stage.count),rate(stage))).join('')}</div>
  <details class="metrics-explainer"><summary>Como ler</summary><dl>${data.stages.map(stage=>`<div><dt>${esc(stage.label)}</dt><dd>${esc(stage.definition)}</dd></div>`).join('')}</dl><p>Origens e cidades mostram as pacientes da primeira consulta do período escolhido.</p></details></section>
  ${review}
  <div class="day-layout metrics-lists"><section class="day-panel" aria-label="Procedimentos mais feitos"><h2>Procedimentos mais feitos${selected?' · '+esc(monthName(selected)):''}</h2>${rank(data.topProcedures,'Nenhum procedimento realizado neste período.',row=>row.count+' ×')}</section>
  <section class="day-panel" aria-label="Quem gastou mais"><h2>Quem gastou mais${selected?' · '+esc(monthName(selected)):''}</h2>${data.topSpenders.length?`<ul class="metrics-rank">${data.topSpenders.map(row=>`<li><button type="button" class="metrics-spender" data-day-patient="${esc(row.personId)}"><span><strong>${esc(row.name)}</strong><small>${esc(String(row.purchases))} ${esc(row.purchases===1?'compra':'compras')}</small></span><strong>${esc(money(row.total))}</strong></button></li>`).join('')}</ul>`:'<p class="day-empty">Nenhuma venda neste período.</p>'}</section></div>
  <div class="day-layout metrics-lists"><section class="day-panel" aria-label="De onde vêm as pacientes"><h2>De onde vêm as pacientes</h2>${rank(data.origins.map(row=>({label:row.origin,count:row.count})),'Nenhuma origem registrada.',row=>row.count+' pacientes')}</section>
  <section class="day-panel" aria-label="De quais cidades"><h2>De quais cidades</h2>${rank(data.cities.map(row=>({label:row.city,count:row.count})),'Nenhuma cidade registrada.',row=>row.count+' pacientes')}</section></div>
  ${finance?'':'<p class="day-empty">O financeiro ainda não carregou: os fechamentos usam só contratos e procedimentos.</p>'}`;
 }
 function paint(){
  ensureFrame();
  $('routine-today').classList.toggle('hidden',screen!=='dashboard');
  $('routine-agenda').classList.toggle('hidden',screen!=='agenda');
  $('routine-metrics').classList.toggle('hidden',screen!=='metrics');
  if(screen==='agenda'){paintAgenda();return;}
  if(screen==='metrics'){paintMetrics();return;}
  const today=dayKey();
  $('dashboard-date').textContent=new Intl.DateTimeFormat('pt-BR',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'America/Sao_Paulo'}).format(new Date(today+'T12:00:00Z'));
  const schedule=section.querySelector('#routine-today [data-workspace-schedule]');
  schedule.dataset.workspaceSchedule=today;
  schedule.hidden=B.canWrite?.()===false;
  paintDay();
 }
 function render(view){
  const entering=screen!==view;
  screen=view;active=['dashboard','agenda','metrics'].includes(view);
  section.classList.toggle('hidden',!active);
  document.querySelector('.main')?.classList.toggle('showing-priority-dashboard',active);
  if(!active)return false;
  for(const id of ['records-section','stats','source-tabs','backup-section','new-record','export'])$(id)?.classList.add('hidden');
  $('page-title').textContent=$('breadcrumb').textContent=view==='agenda'?'Agenda':view==='metrics'?'Métricas':'Meu dia';
  $('page-subtitle').textContent=view==='metrics'?'Funil, procedimentos, pacientes e origens.':'';
  paint();if(view!=='agenda')void loadFinance(entering);void loadClinical(entering);
  return true;
 }
 return {render,refresh(){if(active){if(screen!=='agenda')void loadFinance(true);void loadClinical(true);}},canRefresh:()=>true,invalidate(){financeLoadedKey='';clinicalLoadedKey='';},clear(){financeGeneration++;finance=null;financeError='';financeLoadedKey='';clinical=null;clinicalError='';clinicalLoadedKey='';agendaOn='';agendaMode='day';metricsMonth='';section.replaceChildren();}};
}};
