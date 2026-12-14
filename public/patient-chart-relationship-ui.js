/* Relacionamento da paciente (§06, Geane 10/12/2026).
 * A aba Relacionamento centraliza experiência, fidelização,
 * pós-procedimento, comunicação personalizada, satisfação e
 * oportunidades — lendo Planejamento, Prontuário, Agenda, Financeiro e
 * Documentos, sem recadastrar e sem duplicar. Créditos monetários
 * continuam no Financeiro e aqui só são visualizados; cobranças
 * financeiras nunca são automáticas; o WhatsApp não é simulado quando a
 * integração oficial não está configurada; nenhuma recompensa, ponto,
 * cashback ou mensagem é registrada duas vezes.
 * Carregado como script clássico; instalado pela ficha da paciente. */
globalThis.GeanePatientRelationshipUI={install(ctx){
 'use strict';
 const R=globalThis.GeaneRelationshipLib;
 const $=id=>document.getElementById(id);
 const esc=ctx.esc,field=ctx.field,input=ctx.input,textarea=ctx.textarea,options=ctx.options;
 const button=ctx.button,section=ctx.section,status=ctx.status,cardDetails=ctx.cardDetails,empty=ctx.empty;
 const money=ctx.money,fmt=ctx.fmt,today=ctx.today;
 const canWrite=()=>ctx.canWrite?.()!==false;
 const uuid=()=>crypto.randomUUID();
 let view={mode:'overview',filter:'all',query:''};
 let templates=null,templatesError='',templatesLoading=false;
 let tagDefinitions=null,tagDefinitionsError='',tagDefinitionsLoading=false;
 let settings=null,settingsError='',settingsLoading=false;
 const REL_VIEWS=[['overview','Visão geral'],['preferences','Preferências'],['loyalty','Fidelidade'],['referrals','Indicações'],['satisfaction','Satisfação'],['automations','Automações'],['history','Histórico'],['settings','Modelos e regras']];
 const relNav=active=>`<nav class="relx-subnav" aria-label="Áreas do relacionamento">${REL_VIEWS.map(([mode,label])=>`<button type="button" class="${active===mode?'active':''}" data-relx-view="${mode}">${label}</button>`).join('')}</nav>`;
 const relBack=(label='Voltar à visão geral')=>`<div class="chart-row-actions"><button type="button" class="btn secondary" data-relx-view="overview">${ctx.icon?ctx.icon('arrow'):''}${label}</button></div>`;
 const setView=(mode,extra={})=>{view={mode,filter:view.filter,query:view.query,...extra};ctx.setTab('relacionamento');};
 const person=()=>ctx.person();
 const detail=()=>ctx.detail?.()||null;
 const preferences=()=>ctx.entries('relationship-preferences')[0]||null;
 const tagRows=()=>ctx.entries('relationship-tag');
 const loyaltyRows=()=>ctx.entries('relationship-loyalty');
 const referralRows=()=>ctx.entries('relationship-referral');
 const surveyRows=()=>ctx.entries('relationship-survey');
 const automationRows=()=>ctx.entries('relationship-automation');
 const cashbackRows=()=>ctx.entries('relationship-cashback');
 const complaintRows=()=>ctx.entries('relationship-complaint');
 const interactionRows=()=>ctx.entries('relationship-interaction');
 const opportunityRows=()=>ctx.entries('relationship-opportunity');
 const procName=proc=>ctx.procedureName?ctx.procedureName(proc):(proc.procedure_name||proc.procedure_key||'Procedimento');
 const procedures=()=> (detail()?.procedures||[]).map(proc=>({...proc,procedure_name:procName(proc)}));
 const chartAppointments=()=>ctx.entries('appointment');
 const allAppointments=()=>[...chartAppointments(),...(detail()?.appointments||[]).map(row=>({id:row.id,data:{scheduledOn:row.scheduled_on,scheduledTime:row.scheduled_time,status:row.status,title:row.procedure_name||row.title||'',procedureId:row.procedure_id}}))];
 const contractControls=()=>ctx.contractControls?.()||[];
 const wallet=()=>ctx.walletLedger?.()||null;
 const walletCredits=()=>ctx.walletCredits?.()||[];
 const clubRows=()=>{const club=ctx.overviewData?.()?.botoxClub;return club?[{id:'botox-club',data:{endOn:club.endOn||null,status:'active'}}]:[];};
 const contactPreference=()=>detail()?.patient?.relationship_profile?.contact_preference||detail()?.patient?.contact_preference||'allowed';
 const prefs=()=>preferences()?.data||{};
 function settingsValue(){
  return settings||R.DEFAULT_RELATIONSHIP_SETTINGS;
 }
 async function loadTemplates(force=false){
  if(templates&&!force)return templates;
  if(templatesLoading)return templates||[];
  templatesLoading=true;
  try{const result=await ctx.api('relationship-templates');templates=result.templates||[];templatesError='';}
  catch(error){templatesError=error.message;templates=[];}
  finally{templatesLoading=false;}
  return templates;
 }
 async function loadTagDefinitions(force=false){
  if(tagDefinitions&&!force)return tagDefinitions;
  if(tagDefinitionsLoading)return tagDefinitions||[];
  tagDefinitionsLoading=true;
  try{const result=await ctx.api('relationship-tag-definitions');tagDefinitions=result.definitions||[];tagDefinitionsError='';}
  catch(error){tagDefinitionsError=error.message;tagDefinitions=[];}
  finally{tagDefinitionsLoading=false;}
  return tagDefinitions;
 }
 async function loadSettings(force=false){
  if(settings&&!force)return settings;
  if(settingsLoading)return settings||null;
  settingsLoading=true;
  try{const result=await ctx.api('relationship-settings');settings=result.settings||R.DEFAULT_RELATIONSHIP_SETTINGS;settingsError='';}
  catch(error){settingsError=error.message;settings=null;}
  finally{settingsLoading=false;}
  return settings;
 }
 function alerts(){
  return R.relationshipAlerts({complaints:complaintRows(),surveys:surveyRows()});
 }
 function hasOpenComplaint(){return alerts().complaints.length>0;}
 function followUps(){
  return R.followUpSteps({procedures:procedures(),rules:R.DEFAULT_FOLLOW_UP_RULES,interactions:interactionRows(),paused:hasOpenComplaint(),today:today()});
 }
 function opportunities(){
  const hidden=new Map(opportunityRows().map(row=>[row.data.opportunityId,row.data]));
  const all=R.relationshipOpportunities({planning:ctx.entries('planning'),budgets:ctx.entries('budget'),contracts:ctx.entries('contract'),controls:contractControls(),procedures:procedures(),appointments:allAppointments(),clubs:clubRows(),today:today()});
  return all.filter(item=>{
   const state=hidden.get(item.id);
   if(!state)return true;
   if(state.status==='done'||state.status==='not-interested')return false;
   if(state.status==='snoozed'&&state.snoozeUntil&&state.snoozeUntil>=today())return false;
   return true;
  });
 }
 function nextActions(){
  return R.relationshipNextActions({tasks:detail()?.tasks||[],followUps:followUps(),surveys:surveyRows(),referrals:referralRows(),clubs:clubRows(),today:today()});
 }
 function pendingItems(){
  const items=[];
  for(const action of nextActions())items.push({label:action.label,detail:action.detail,tab:'relacionamento'});
  return items;
 }
 function loyaltyBalance(){return R.loyaltyBalance(loyaltyRows());}
 function cashbackBalance(){return R.cashbackBalance(cashbackRows());}
 function nps(){return R.npsSummary(surveyRows());}
 function automaticTags(){
  const p=detail()?.patient||{};
  return R.automaticTagsFor({totalSpent:Number(p.total_spent||0),clubBotox:Boolean(p.club_botox||clubRows().length),clubSkin:Boolean(p.club_skin),procedures:procedures(),referralsMade:referralRows().filter(row=>row.data.status==='converted').length,firstVisitOn:procedures().map(row=>row.performed_on).filter(Boolean).sort()[0]||null,today:today()});
 }
 function allTags(){
  const auto=automaticTags().map(tag=>({...tag,source:'automatic'}));
  const manual=tagRows().map(row=>({id:row.data.tagId,label:row.data.tagLabel,color:row.data.color,automatic:false,source:'manual',row}));
  const seen=new Set(auto.map(tag=>tag.id));
  return [...auto,...manual.filter(tag=>!seen.has(tag.id))];
 }
 function lastVisit(){
  return [...procedures()].filter(row=>row.performed_on).sort((a,b)=>String(b.performed_on).localeCompare(String(a.performed_on)))[0]||null;
 }
 function lastSurvey(){
  return [...surveyRows()].filter(row=>row.data.status==='responded').sort((a,b)=>String(b.data.respondedOn||'').localeCompare(String(a.data.respondedOn||'')))[0]||null;
 }
 function historyItems(){
  return R.relationshipHistoryItems({detailHistory:detail()?.history||[],chartHistory:ctx.history?.()||[],interactions:interactionRows(),surveys:surveyRows(),referrals:referralRows(),loyalty:loyaltyRows(),cashback:cashbackRows(),complaints:complaintRows()});
 }
 function tagChip(tag){
  const color=tag.color||'gold';
  return `<span class="relx-tag relx-tag-${esc(color)}">${esc(tag.label)}${tag.automatic?' · automática':''}</span>`;
 }
 function kpiCards(){
  const last=lastVisit(),balance=loyaltyBalance(),cash=cashbackBalance(),survey=lastSurvey(),summary=nps();
  const converted=referralRows().filter(row=>row.data.status==='converted').length;
  const walletAvailable=walletCredits().filter(credit=>credit.status==='active').reduce((sum,credit)=>sum+Number(credit.amount||0),0);
  return `<div class="relx-kpis">
   <article class="relx-kpi"><span>Último atendimento</span><strong>${last?esc(last.procedure_name||last.procedure_key||'Procedimento'):'Nenhum'}</strong><small>${last?fmt(last.performed_on):'Sem registro'}</small></article>
   <article class="relx-kpi"><span>Indicações</span><strong>${converted} convertida${converted===1?'':'s'}</strong><small>${referralRows().length} registrada${referralRows().length===1?'':'s'} no total</small></article>
   <article class="relx-kpi"><span>Pontos de fidelidade</span><strong>${balance.available} disponíveis</strong><small>${balance.pending} pendentes · ${balance.used} usados</small></article>
   <article class="relx-kpi"><span>Satisfação</span><strong>${survey?('NPS '+survey.data.score+'/10'):'Sem resposta'}</strong><small>${summary.count?('NPS geral '+summary.nps+' · '+summary.count+' resposta'+(summary.count===1?'':'s')):'Nenhuma pesquisa respondida'}</small></article>
   <article class="relx-kpi"><span>Créditos na carteira</span><strong>${money(walletAvailable)}</strong><small>${cash.available?('Cashback disponível: '+money(cash.available)+' · '):''}Ver no Financeiro</small></article>
  </div>`;
 }
 function nextActionsHtml(){
  const actions=nextActions();
  if(!actions.length)return '<p class="rel-muted">Nada pendente: acompanhamentos, pesquisas e recompensas em dia.</p>';
  return `<ol class="relx-actions">${actions.map(action=>`<li class="${action.urgent?'urgent':''}"><div><strong>${esc(action.label)}</strong><p>${esc(action.detail||'')}</p></div>${action.dueOn?`<span>${fmt(action.dueOn)}</span>`:''}</li>`).join('')}</ol>`;
 }
 function overviewView(){
  const open=alerts();
  const pref=prefs();
  const balance=loyaltyBalance(),cash=cashbackBalance();
  const survey=lastSurvey(),summary=nps();
  const autos=automationRows();
  const activeAutos=autos.filter(row=>R.automationEffectiveStatus({automation:row.data,hasOpenComplaint:hasOpenComplaint(),promoOptOut:pref.promoOptOut===true,contactPreference:contactPreference()})==='active');
  const opps=opportunities().slice(0,3);
  const recent=historyItems().slice(0,5);
  return `<div class="relx-view">
  ${open.complaints.length?`<p class="rel-notice error" role="alert"><strong>Intercorrência em acompanhamento.</strong> ${esc(open.complaints[0].data.description||'Relato registrado')} — mensagens comerciais estão pausadas até a resolução. <button type="button" class="rel-link" data-relx-view="automations">Ver automações</button></p>`:''}
  ${open.negativeSurveys.length?`<p class="rel-notice" role="alert"><strong>Avaliação negativa registrada.</strong> NPS ${open.negativeSurveys[0].data.score}/10 — acompanhe a resolução antes de qualquer novo convite. <button type="button" class="rel-link" data-relx-view="satisfaction">Ver em Satisfação</button></p>`:''}
  <div class="chart-row-actions relx-top-actions"><button type="button" class="btn primary" data-relx-new-interaction>Nova interação</button><button type="button" class="btn secondary" data-relx-new-referral>Nova indicação</button><button type="button" class="btn secondary" data-relx-new-survey>Registrar pesquisa</button></div>
  ${kpiCards()}
  <div class="relx-grid">
   <section class="ficha-card">${section('Próximas ações','',nextActionsHtml())}</section>
   <section class="ficha-card"><header><h3>Preferências</h3><button type="button" class="rel-link" data-relx-view="preferences">Editar preferências</button></header>
    <dl class="relx-dl">
     <div><dt>Nome de preferência</dt><dd>${esc(pref.preferredName||person()?.name||'—')}</dd></div>
     <div><dt>Canal preferido</dt><dd>${esc(R.relationshipChannelLabel(pref.channel||'whatsapp'))}</dd></div>
     <div><dt>Horário preferido</dt><dd>${esc(R.relationshipContactTimeLabel(pref.contactTime||'afternoon'))}</dd></div>
     <div><dt>Preferência estética</dt><dd>${esc(R.relationshipAestheticPreferenceLabel(pref.aestheticPreference||'undecided'))}</dd></div>
     <div><dt>Mensagens promocionais</dt><dd>${pref.promoOptOut===true?'Não quer receber':'Pode receber'}</dd></div>
    </dl>
    <div class="relx-tags">${allTags().map(tagChip).join('')||'<span class="rel-muted">Sem etiquetas.</span>'}</div>
    <p class="rel-muted">Etiquetas automáticas derivam dos registros (VIP, clubes, recorrência). As manuais são criadas pela equipe e nunca transformam informações pessoais em julgamento subjetivo.</p>
   </section>
  </div>
  <div class="relx-grid">
   <section class="ficha-card"><header><h3>Fidelidade e benefícios</h3><button type="button" class="rel-link" data-relx-view="loyalty">Ver fidelidade</button></header>
    <p><strong>${balance.available} pontos disponíveis</strong> · ${balance.pending} pendentes · ${balance.used} usados</p>
    <p>Cashback: <strong>${money(cash.available)}</strong> disponível · ${money(cash.pending)} pendente · ${money(cash.used)} utilizado</p>
    <p class="rel-muted">Créditos monetários continuam na carteira do Financeiro — aqui só a visualização. Pontos e cashback nunca são contados duas vezes sem regra expressa.</p>
   </section>
   <section class="ficha-card"><header><h3>Indicações</h3><button type="button" class="rel-link" data-relx-view="referrals">Ver indicações</button></header>
    <p><strong>${referralRows().filter(row=>row.data.status==='converted').length} convertidas</strong> de ${referralRows().length} registradas</p>
    <p class="rel-muted">A recompensa é livre, sem obrigação, e a financeira vai para a carteira de créditos depois da aprovação — nunca como entrada fictícia.</p>
   </section>
  </div>
  <div class="relx-grid">
   <section class="ficha-card"><header><h3>Satisfação e avaliações</h3><button type="button" class="rel-link" data-relx-view="satisfaction">Ver satisfação</button></header>
    ${survey?`<p>Última resposta: <strong>NPS ${survey.data.score}/10</strong> · ${esc(R.npsBandLabel(R.npsBand(survey.data.score)))} · ${fmt(survey.data.respondedOn)}</p>`:'<p class="rel-muted">Nenhuma pesquisa respondida.</p>'}
    ${summary.count?`<p>NPS geral: <strong>${summary.nps}</strong> · ${summary.promoters} promotoras · ${summary.neutrals} neutras · ${summary.detractors} detratoras</p>`:''}
    <p class="rel-muted">O convite para avaliar no Google nunca é condicionado à nota interna e não tem incentivo em troca de avaliação pública. Abrir o link não é avaliar.</p>
   </section>
   <section class="ficha-card"><header><h3>Automações ativas</h3><button type="button" class="rel-link" data-relx-view="automations">Ver automações</button></header>
    <p><strong>${activeAutos.length} de ${autos.length} ativa${autos.length===1?'':'s'}</strong></p>
    <p class="rel-muted">Cobranças financeiras nunca são automáticas: o sistema avisa a profissional para conferência e autorização manual.</p>
   </section>
  </div>
  <section class="ficha-card"><header><h3>Oportunidades</h3><span class="rel-muted">De Planejamento, Prontuário, Agenda e Financeiro — sem recadastro</span></header>
   ${opps.length?`<ol class="relx-opps">${opps.map(item=>`<li><div><strong>${esc(item.title)}</strong><p>${esc(item.detail)}</p></div><span class="relx-kind">${esc(R.relationshipOpportunityKindLabel(item.kind))}</span><span>${item.amount?money(item.amount):''}</span><button type="button" class="rel-link" data-relx-opportunity="${esc(item.id)}">Adiar / descartar</button></li>`).join('')}</ol>`:'<p class="rel-muted">Nenhuma oportunidade em aberto: tudo contratado, agendado ou já realizado.</p>'}
  </section>
  <section class="ficha-card"><header><h3>Histórico de contatos</h3><button type="button" class="rel-link" data-relx-view="history">Ver histórico completo</button></header>
   ${recent.length?`<ol class="relx-history">${recent.map(item=>`<li><time>${fmt(item.on)}</time><div><strong>${esc(item.title)}</strong><p>${esc(item.detail||'')}</p></div><span>${esc(item.source||'')}</span></li>`).join('')}</ol>`:'<p class="rel-muted">Nenhum registro de contato ainda.</p>'}
  </section>
 </div>`;
 }
 function preferencesView(){
  const pref=prefs(),row=preferences();
  const channelOptions=R.RELATIONSHIP_CHANNELS,timeOptions=R.RELATIONSHIP_CONTACT_TIMES,aestheticOptions=R.RELATIONSHIP_AESTHETIC_PREFERENCES;
  return `<div class="relx-view">${relNav('preferences')}${relBack()}
  <p class="rel-muted">Preferências de relacionamento e atendimento personalizado. Não duplicam o Prontuário nem a classificação clínica — só o que é pertinente ao relacionamento. A preferência de contato (pode receber / pausar / não quer contato) continua no cadastro do CRM.</p>
  <form id="relx-preferences-form">
   <div class="chart-form-grid">
    ${field('Nome de preferência',input('preferredName',pref.preferredName||'','text','maxlength="240" placeholder="Como gosta de ser chamada"'))}
    ${field('Canal preferido *',`<select name="channel" required>${options(channelOptions,pref.channel||'whatsapp')}</select>`)}
    ${field('Horário preferido *',`<select name="contactTime" required>${options(timeOptions,pref.contactTime||'afternoon')}</select>`)}
    ${field('Preferência estética *',`<select name="aestheticPreference" required>${options(aestheticOptions,pref.aestheticPreference||'undecided')}</select>`)}
   </div>
   ${field('Interesses (separados por vírgula)',input('interests',(pref.interests||[]).join(', '),'text','maxlength="2000" placeholder="Ex.: skincare, autocuidado, maquiagem"'))}
   ${field('Particularidades do atendimento',textarea('particularities',pref.particularities||'',2))}
   <div class="chart-form-grid">
    ${field('Bebida preferida',input('drink',pref.drink||'','text','maxlength="240" placeholder="Ex.: água com gás, café"'))}
    ${field('Ambiente preferido',input('environment',pref.environment||'','text','maxlength="240" placeholder="Ex.: música baixa, silêncio"'))}
    ${field('Acessibilidade',input('accessibility',pref.accessibility||'','text','maxlength="240" placeholder="Ex.: rampa, intérprete"'))}
   </div>
   ${field('Observações de relacionamento',textarea('notes',pref.notes||'',3))}
   <label class="finance-check"><input type="checkbox" name="promoOptOut" ${pref.promoOptOut===true?'checked':''}> Não quer receber mensagens promocionais (o opt-out é respeitado pelas automações).</label>
   <div class="rel-form-actions"><button class="btn primary">Salvar preferências</button></div>
  </form>
  <section class="ficha-card"><header><h3>Etiquetas</h3><button type="button" class="btn secondary" data-relx-tag-new>Adicionar etiqueta</button></header>
   <div class="relx-tags">${allTags().map(tag=>`<span class="relx-tag-row">${tagChip(tag)}${tag.source==='manual'?`<button type="button" class="rel-link chart-danger" data-relx-tag-remove="${esc(tag.row.id)}" aria-label="Remover etiqueta ${esc(tag.label)}">Remover</button>`:''}</span>`).join('')||'<span class="rel-muted">Sem etiquetas.</span>'}</div>
   <p class="rel-muted">Etiquetas automáticas (VIP, clubes, recorrente, indicadora) derivam dos registros e não podem ser removidas à mão. As manuais são atribuídas pela equipe.</p>
  </section>
 </div>`;
 }
 function loyaltyView(){
  const balance=loyaltyBalance(),cash=cashbackBalance(),rule=settingsValue().loyaltyRule||R.DEFAULT_LOYALTY_RULE;
  const movements=[...loyaltyRows()].sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));
  const cashRows=[...cashbackRows()].sort((a,b)=>String(b.data.generatedOn||'').localeCompare(String(a.data.generatedOn||'')));
  return `<div class="relx-view">${relNav('loyalty')}${relBack()}
  <div class="relx-kpis">
   <article class="relx-kpi"><span>Pontos disponíveis</span><strong>${balance.available}</strong><small>Para resgatar</small></article>
   <article class="relx-kpi"><span>Pontos pendentes</span><strong>${balance.pending}</strong><small>Aguardando aprovação</small></article>
   <article class="relx-kpi"><span>Pontos usados</span><strong>${balance.used}</strong><small>Resgatados</small></article>
   <article class="relx-kpi"><span>Cashback disponível</span><strong>${money(cash.available)}</strong><small>${money(cash.pending)} pendente · ${money(cash.used)} utilizado</small></article>
  </div>
  <p class="rel-muted">${esc(rule.description||'')} Resgate mínimo: ${rule.minRedeem||0} pontos. Pontos manuais e automáticos passam por aprovação; ajustes em cancelamento, devolução ou correção ficam no histórico. A fidelidade nunca incentiva procedimento desnecessário.</p>
  <div class="chart-row-actions"><button type="button" class="btn primary" data-relx-loyalty-earn>Registrar pontos</button><button type="button" class="btn secondary" data-relx-loyalty-redeem>Resgatar pontos</button></div>
  <section class="ficha-card"><header><h3>Movimentos de pontos</h3></header>
   ${movements.length?`<ol class="relx-history">${movements.map(row=>{const d=row.data;return `<li><time>${fmt(d.recordedOn||String(row.created_at||'').slice(0,10))}</time><div><strong>${esc(d.reason)}</strong><p>${d.source==='automatic'?'Automático':'Manual'} · ${esc(R.relationshipLoyaltyStatusLabel(d.status||''))}</p></div><span>${d.points>0?'+':''}${d.points} pts</span>${d.status==='pending'?`<button type="button" class="rel-link" data-relx-loyalty-approve="${esc(row.id)}">Aprovar</button>`:''}</li>`;}).join('')}</ol>`:'<p class="rel-muted">Nenhum movimento de pontos registrado.</p>'}
  </section>
  <section class="ficha-card"><header><h3>Cashback</h3><span class="rel-muted">Crédito promocional na carteira — sem entrada bancária</span></header>
   ${cashRows.length?`<ol class="relx-history">${cashRows.map(row=>{const d=row.data,remaining=Number(d.amount||0)-Number(d.usedAmount||0);return `<li><time>${fmt(d.generatedOn)}</time><div><strong>${esc(d.campaignName)}</strong><p>${esc(R.relationshipCashbackStatusLabel(d.status))}${d.restriction?' · '+esc(d.restriction):''}${d.combineWithPoints?' · Também conta como pontos (regra expressa)':''}</p></div><span>${money(d.amount)}${d.status==='available'&&remaining<Number(d.amount||0)?' · restante '+money(remaining):''}</span>${d.status==='available'?`<button type="button" class="rel-link" data-relx-cashback-use="${esc(row.id)}">Utilizar</button>`:''}</li>`;}).join('')}</ol>`:'<p class="rel-muted">Nenhum cashback registrado. As campanhas são configuradas em Modelos e regras.</p>'}
  </section>
  <section class="ficha-card"><header><h3>Créditos na carteira (Financeiro)</h3><button type="button" class="rel-link" data-rel-detail-tab="financeiro">Ver no Financeiro</button></header>
   ${walletCredits().length?`<ol class="relx-history">${walletCredits().map(credit=>`<li><time>${fmt(credit.recordedOn)}</time><div><strong>${esc(credit.label)}</strong><p>${esc(credit.origin||'')}${credit.status==='pending-approval'?' · Aguardando aprovação':''}</p></div><span>${money(credit.amount)}</span></li>`).join('')}</ol>`:'<p class="rel-muted">Nenhum crédito na carteira. Os créditos monetários continuam no Financeiro; aqui só a visualização.</p>'}
  </section>
 </div>`;
 }
 function referralsView(){
  const rows=[...referralRows()].sort((a,b)=>String(b.data.referredOn||'').localeCompare(String(a.data.referredOn||'')));
  return `<div class="relx-view">${relNav('referrals')}${relBack()}
  <p class="rel-muted">Indicações com indicadora, indicada, data, agendamento, comparecimento, conversão, recompensa e situação. A recompensa é livre, sem obrigação; a financeira vai para a carteira de créditos depois da aprovação — sem entrada fictícia e sem recompensa duplicada.</p>
  <div class="chart-row-actions"><button type="button" class="btn primary" data-relx-new-referral>Nova indicação</button></div>
  ${rows.length?rows.map(row=>{const d=row.data;return `<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(d.referredName)}</h4><p>Indicada em ${d.referredOn?fmt(d.referredOn):'data a conferir'} · ${esc(R.relationshipReferralStatusLabel(d.status))}</p></div><div class="chart-record-actions">${status(d.status==='converted'?'completed':d.status==='lost'?'cancelled':'in_progress',R.relationshipReferralStatusLabel(d.status))}</div></header>
   <p>Recompensa: <strong>${esc(R.relationshipRewardTypeLabel(d.rewardType))}</strong>${d.rewardType==='fixed'||d.rewardType==='custom'?` · ${money(d.rewardValue||0)}`:d.rewardType==='percent'?` · ${esc(d.rewardValue||0)}% da contratação`:d.rewardType==='points'?` · ${esc(d.rewardPoints||0)} pontos`:''} · ${esc(R.relationshipRewardStatusLabel(d.rewardStatus))}</p>
   ${d.rewardDescription?`<p>${esc(d.rewardDescription)}</p>`:''}${d.notes?`<p class="rel-muted">${esc(d.notes)}</p>`:''}
   <div class="chart-row-actions">
    <button type="button" class="rel-link" data-relx-referral-edit="${esc(row.id)}">Editar</button>
    ${d.status==='converted'&&d.rewardType!=='none'&&d.rewardStatus==='pending-approval'?`<button type="button" class="rel-link" data-relx-referral-approve="${esc(row.id)}">Aprovar recompensa</button>`:''}
    ${d.status==='converted'&&d.rewardStatus==='approved'?`<button type="button" class="rel-link" data-relx-referral-release="${esc(row.id)}">Liberar recompensa</button>`:''}
   </div></article>`;}).join(''):'<p class="rel-muted">Nenhuma indicação registrada.</p>'}
 </div>`;
 }
 function satisfactionView(){
  const summary=nps();
  const rows=[...surveyRows()].sort((a,b)=>String(b.data.sentOn||'').localeCompare(String(a.data.sentOn||'')));
  const reviewUrl=settingsValue().googleReviewUrl||'';
  return `<div class="relx-view">${relNav('satisfaction')}${relBack()}
  <p class="rel-muted">Pesquisas de satisfação personalizáveis, por link seguro ou presenciais. Avaliações negativas (NPS 0–6) geram alerta e acompanhamento da resolução — nunca são alteradas, escondidas ou excluídas. O NPS é a diferença entre % de promotoras e % de detratoras, não uma média.</p>
  <div class="relx-kpis">
   <article class="relx-kpi"><span>NPS geral</span><strong>${summary.count?summary.nps:'—'}</strong><small>${summary.count} resposta${summary.count===1?'':'s'}</small></article>
   <article class="relx-kpi"><span>Promotoras (9–10)</span><strong>${summary.promoters}</strong><small>Recomendam</small></article>
   <article class="relx-kpi"><span>Neutras (7–8)</span><strong>${summary.neutrals}</strong><small>Satisfeitas, sem indicar</small></article>
   <article class="relx-kpi"><span>Detratoras (0–6)</span><strong>${summary.detractors}</strong><small>Precisam de acompanhamento</small></article>
  </div>
  <div class="chart-row-actions"><button type="button" class="btn primary" data-relx-new-survey>Registrar pesquisa</button>${reviewUrl?`<a class="btn secondary" href="${esc(reviewUrl)}" target="_blank" rel="noopener noreferrer" data-relx-review-invite>Avaliar no Google</a>`:`<button type="button" class="btn secondary" data-relx-view="settings">Configurar link do Google</button>`}</div>
  <p class="rel-muted">O convite para avaliar no Google é honesto: nunca condicionado à nota interna, sem incentivo em troca de avaliação pública e sem pedir só avaliações positivas. Abrir o link não é avaliar.</p>
  ${rows.length?rows.map(row=>{const d=row.data,negative=d.kind==='nps'&&Number.isInteger(d.score)&&d.score<=6,needsFollowUp=negative&&d.followUp?.status!=='resolved';return `<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(d.templateName||R.relationshipSurveyKindLabel(d.kind))}</h4><p>Enviada em ${d.sentOn?fmt(d.sentOn):'data a conferir'}${d.respondedOn?' · Respondida em '+fmt(d.respondedOn):''}${d.channel?' · '+esc(d.channel):''}</p></div><div class="chart-record-actions">${status(d.status==='responded'?(negative?'pending':'completed'):d.status==='expired'?'cancelled':'in_progress',d.status==='responded'?'Respondida':d.status==='expired'?'Expirada':'Enviada')}</div></header>
   ${d.score!==null&&d.score!==undefined?`<p><strong>${d.kind==='stars'?d.score+' de 5 estrelas':d.score+'/10'}</strong> · ${esc(R.npsBandLabel(R.npsBand(d.score)))}</p>`:''}
   ${d.comment?`<p>“${esc(d.comment)}”</p>`:''}
   ${(d.answers||[]).length?`<div>${d.answers.map(answer=>`<p><strong>${esc(answer.question)}</strong> — ${esc(answer.answer)}</p>`).join('')}</div>`:''}
   ${negative?`<p class="rel-notice ${needsFollowUp?'error':''}" role="status">Avaliação negativa — acompanhamento: <strong>${esc(d.followUp?R.relationshipComplaintStatusLabel(d.followUp.status):'sem acompanhamento')}</strong>${d.followUp?.actions?' · '+esc(d.followUp.actions):''}</p>`:''}
   <div class="chart-row-actions">${needsFollowUp?`<button type="button" class="rel-link" data-relx-survey-followup="${esc(row.id)}">Acompanhar resolução</button>`:''}${d.status!=='responded'?`<button type="button" class="rel-link" data-relx-survey-answer="${esc(row.id)}">Registrar resposta</button>`:''}</div></article>`;}).join(''):'<p class="rel-muted">Nenhuma pesquisa registrada.</p>'}
 </div>`;
 }
 function automationsView(){
  const rows=[...automationRows()].sort((a,b)=>String(a.created_at||'').localeCompare(String(b.created_at||'')));
  const steps=followUps();
  const pref=prefs();
  return `<div class="relx-view">${relNav('automations')}${relBack()}
  <p class="rel-notice" role="status"><strong>Cobranças financeiras nunca são automáticas.</strong> O sistema avisa a profissional para conferência e autorização manual, preservando a regra do Financeiro. Não há tipo de automação financeira disponível.</p>
  ${hasOpenComplaint()?'<p class="rel-notice error" role="alert"><strong>Intercorrência em acompanhamento:</strong> mensagens comerciais e convites de avaliação estão pausados até a resolução.</p>':''}
  <p class="rel-muted">Automações com limites de frequência, sem envios duplicados e com opt-out promocional respeitado. A integração oficial com o WhatsApp ${settingsValue().whatsappConfigured?'está configurada':'não está configurada — nenhum envio é simulado; só registros manuais'}.</p>
  <div class="chart-row-actions"><button type="button" class="btn primary" data-relx-automation-new>Nova automação</button></div>
  <section class="ficha-card"><header><h3>Régua pós-procedimento</h3><span class="rel-muted">Começa da execução no Prontuário</span></header>
   ${steps.length?`<ol class="relx-history">${steps.map(step=>`<li><time>${fmt(step.date)}</time><div><strong>${esc([...new Set(step.procedures)].join(' · '))}</strong><p>${esc(step.steps.map(item=>item.label).join(' · '))}</p></div><span>${step.status==='done'?'Concluído':step.status==='overdue'?'Atrasado':step.status==='paused'?'Pausado':'Agendado'}</span>${step.status!=='done'?`<button type="button" class="rel-link" data-relx-followup="${esc(step.steps.find(item=>item.status!=='done')?.followUpKey||'')}">Registrar acompanhamento</button>`:''}</li>`).join('')}</ol>`:'<p class="rel-muted">Nenhum acompanhamento pós-procedimento no período (últimos 60 dias).</p>'}
  </section>
  <section class="ficha-card"><header><h3>Automações configuradas</h3></header>
   ${rows.length?rows.map(row=>{const d=row.data,effective=R.automationEffectiveStatus({automation:d,hasOpenComplaint:hasOpenComplaint(),promoOptOut:pref.promoOptOut===true,contactPreference:contactPreference()});return `<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(R.relationshipAutomationKindLabel(d.kind))}</h4><p>${d.frequencyDays!=null?'Intervalo mínimo de '+d.frequencyDays+' dias entre envios':'Sem limite de frequência definido'}${d.nextRunOn?' · Próximo envio: '+fmt(d.nextRunOn):''}${d.lastRunOn?' · Último envio: '+fmt(d.lastRunOn):''}</p></div><div class="chart-record-actions">${status(effective==='active'?'completed':'pending',effective==='active'?'Ativa':'Pausada')}</div></header>
   ${d.templateId?`<p>Modelo: ${esc((templates||[]).find(template=>template.id===d.templateId)?.name||d.templateId)}</p>`:''}${d.notes?`<p class="rel-muted">${esc(d.notes)}</p>`:''}
   ${effective==='paused'&&d.status==='active'?`<p class="rel-muted">Pausada por intercorrência em acompanhamento, opt-out promocional ou preferência de contato — não por decisão manual.</p>`:''}
   <div class="chart-row-actions"><button type="button" class="rel-link" data-relx-automation-edit="${esc(row.id)}">Editar</button><button type="button" class="rel-link" data-relx-automation-toggle="${esc(row.id)}">${d.status==='active'?'Pausar':'Reativar'}</button></div></article>`;}).join(''):'<p class="rel-muted">Nenhuma automação configurada. Crie a primeira (aniversário, boas-vindas, pós-procedimento, pesquisa de satisfação, renovação).</p>'}
  </section>
 </div>`;
 }
 function historyView(){
  const items=historyItems().filter(item=>view.filter==='all'||item.kind===view.filter);
  const query=view.query.trim().toLowerCase();
  const filtered=query?items.filter(item=>(item.title+' '+(item.detail||'')).toLowerCase().includes(query)):items;
  const filters=[['all','Todos'],['interaction','Interações'],['survey','Pesquisas'],['referral','Indicações'],['loyalty','Pontos'],['cashback','Cashback'],['complaint','Intercorrências'],['crm','CRM'],['chart','Ficha']];
  return `<div class="relx-view">${relNav('history')}${relBack()}
  <p class="rel-muted">Histórico cronológico do relacionamento: eventos automáticos e manuais, com observações. Sem duplicar o CRM — os registros do CRM aparecem aqui como referência.</p>
  <form id="relx-history-form" class="doc-filters">
   ${field('Tipo',`<select name="filter">${filters.map(([id,label])=>`<option value="${id}" ${view.filter===id?'selected':''}>${label}</option>`).join('')}</select>`)}
   ${field('Buscar',input('query',view.query,'search','maxlength="240" placeholder="Assunto ou detalhe"'))}
   <div class="rel-form-actions"><button class="btn secondary">Filtrar</button></div>
  </form>
  ${filtered.length?`<ol class="relx-history">${filtered.map(item=>`<li><time>${fmt(item.on)}</time><div><strong>${esc(item.title)}</strong><p>${esc(item.detail||'')}</p></div><span>${esc(item.source||'')}${item.automatic?' · automático':''}</span></li>`).join('')}</ol>`:'<p class="rel-muted">Nenhum registro neste filtro.</p>'}
 </div>`;
 }
 function settingsView(){
  if(!templates&&!templatesLoading)loadTemplates().then(()=>ctx.setTab('relacionamento'));
  if(!tagDefinitions&&!tagDefinitionsLoading)loadTagDefinitions().then(()=>ctx.setTab('relacionamento'));
  if(!settings&&!settingsLoading)loadSettings().then(()=>ctx.setTab('relacionamento'));
  const rule=settingsValue().loyaltyRule||R.DEFAULT_LOYALTY_RULE;
  const campaigns=settingsValue().cashbackCampaigns||[];
  return `<div class="relx-view">${relNav('settings')}${relBack()}
  <p class="rel-muted">Configurações de nível da clínica, compartilhadas por todas as pacientes. A biblioteca de mensagens fica nas Configurações; esta tela é a mesma configuração, sem duplicar.</p>
  ${templatesError?`<p class="rel-notice error">${esc(templatesError)}</p>`:''}${tagDefinitionsError?`<p class="rel-notice error">${esc(tagDefinitionsError)}</p>`:''}${settingsError?`<p class="rel-notice error">${esc(settingsError)}</p>`:''}
  <section class="ficha-card"><header><h3>Modelos de mensagens</h3><button type="button" class="btn secondary" data-relx-template-new>Novo modelo</button></header>
   <p class="rel-muted">Campos dinâmicos: ${R.MESSAGE_TEMPLATE_FIELDS.map(field=>`{{${field}}}`).join(' ')}. Categorias: administrativa, clínica e promocional. Sem dados clínicos sensíveis em notificações visíveis a terceiros.</p>
   ${(templates||[]).length?(templates||[]).map(template=>`<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(template.name)}</h4><p>${esc(R.messageTemplateCategoryLabel(template.category))} · ${template.active===false?'Arquivado':'Ativo'}</p></div></header><p class="relx-template-body">${esc(template.body)}</p><div class="chart-row-actions"><button type="button" class="rel-link" data-relx-template-preview="${esc(template.id)}">Pré-visualizar</button><button type="button" class="rel-link" data-relx-template-edit="${esc(template.id)}">Editar</button><button type="button" class="rel-link chart-danger" data-relx-template-archive="${esc(template.id)}">${template.active===false?'Reativar':'Arquivar'}</button></div></article>`).join(''):'<p class="rel-muted">Nenhum modelo configurado.</p>'}
  </section>
  <section class="ficha-card"><header><h3>Etiquetas disponíveis</h3><button type="button" class="btn secondary" data-relx-tagdef-new>Nova etiqueta</button></header>
   ${(tagDefinitions||[]).length?`<div class="relx-tags">${(tagDefinitions||[]).map(def=>tagChip({label:def.label,color:def.color,automatic:false})).join('')}</div>`:'<p class="rel-muted">Nenhuma etiqueta definida.</p>'}
  </section>
  <section class="ficha-card"><header><h3>Regras de fidelidade, cashback e pesquisas</h3></header>
   <form id="relx-settings-form">
    ${field('Pontos por real (ex.: 0,1 = 1 ponto a cada R$ 10)',input('pointsPerReal',String(rule.pointsPerReal??0.1),'number','min="0.01" max="10" step="0.01" required'))}
    ${field('Resgate mínimo de pontos',input('minRedeem',String(rule.minRedeem??50),'number','min="0" step="1" required'))}
    ${field('Descrição da regra de fidelidade',textarea('loyaltyDescription',rule.description||'',2))}
    ${field('Prazo da pesquisa de satisfação após o procedimento (dias)',input('surveyDelayDays',String(settingsValue().surveyDelayDays??30),'number','min="0" max="120" step="1" required'))}
    ${field('Link de avaliação do Google',input('googleReviewUrl',settingsValue().googleReviewUrl||'','url','maxlength="500" placeholder="https://g.page/..."'))}
    <div class="rel-form-actions"><button class="btn primary">Salvar regras</button></div>
   </form>
   <h4>Campanhas de cashback</h4>
   ${campaigns.length?`<ol class="relx-history">${campaigns.map(campaign=>`<li><div><strong>${esc(campaign.name)}</strong><p>${campaign.percent!=null?campaign.percent+'%':''} · liberação em ${campaign.releaseDays||30} dias · ${campaign.active===false?'Inativa':'Ativa'}${campaign.combineWithPoints?' · Também conta como pontos (regra expressa)':''}</p></div></li>`).join('')}</ol>`:'<p class="rel-muted">Nenhuma campanha de cashback configurada.</p>'}
   <p class="rel-muted">O cashback é crédito promocional na carteira — nunca é contado como pontos E crédito sem regra expressa.</p>
  </section>
 </div>`;
 }
 function render(){
  if(view.mode==='preferences')return preferencesView();
  if(view.mode==='loyalty')return loyaltyView();
  if(view.mode==='referrals')return referralsView();
  if(view.mode==='satisfaction')return satisfactionView();
  if(view.mode==='automations')return automationsView();
  if(view.mode==='history')return historyView();
  if(view.mode==='settings')return settingsView();
  return relNav('overview')+overviewView();
 }
 function bind(){
  const prefForm=$('relx-preferences-form');
  if(prefForm)prefForm.onsubmit=event=>{event.preventDefault();
   const values=new FormData(prefForm);
   const data={preferredName:values.get('preferredName')?.trim()||'',channel:values.get('channel'),contactTime:values.get('contactTime'),aestheticPreference:values.get('aestheticPreference'),interests:String(values.get('interests')||'').split(',').map(item=>item.trim()).filter(Boolean),particularities:values.get('particularities')?.trim()||'',drink:values.get('drink')?.trim()||'',environment:values.get('environment')?.trim()||'',accessibility:values.get('accessibility')?.trim()||'',notes:values.get('notes')?.trim()||'',promoOptOut:values.get('promoOptOut')==='on'};
   ctx.submit(prefForm,'patient-chart-save',ctx.request(preferences(),'relationship-preferences',data),'Preferências de relacionamento salvas.');};
  const historyForm=$('relx-history-form');
  if(historyForm)historyForm.onsubmit=event=>{event.preventDefault();view={...view,filter:historyForm.elements.filter.value,query:historyForm.elements.query.value.trim()};ctx.setTab('relacionamento');};
  const settingsForm=$('relx-settings-form');
  if(settingsForm)settingsForm.onsubmit=async event=>{event.preventDefault();
   const values=new FormData(settingsForm);
   const current=settingsValue();
   const data={googleReviewUrl:values.get('googleReviewUrl')?.trim()||'',loyaltyRule:{pointsPerReal:Number(values.get('pointsPerReal')),minRedeem:Number(values.get('minRedeem')),pointsPerAction:current.loyaltyRule?.pointsPerAction||R.DEFAULT_LOYALTY_RULE.pointsPerAction,description:values.get('loyaltyDescription')?.trim()||''},cashbackCampaigns:current.cashbackCampaigns||R.DEFAULT_CASHBACK_CAMPAIGNS,surveyDelayDays:Number(values.get('surveyDelayDays')),whatsappConfigured:current.whatsappConfigured===true};
   try{await ctx.saved('relationship-settings-save',{requestId:uuid(),data},'Regras de relacionamento salvas.');settings=null;await loadSettings(true);ctx.setTab('relacionamento');}
   catch(error){ctx.toast(error.message);}};
 }
 function interactionModal(preset={}){
  const types=R.RELATIONSHIP_INTERACTION_TYPES;
  if(ctx.modal('Nova interação',`<form id="relx-interaction-form"><p class="rel-muted">Registre um contato ou acompanhamento. Sem simular envio: mensagens pelo WhatsApp oficial só são registradas depois de enviadas pelo canal oficial.</p>
   ${field('Tipo *',`<select name="type" required>${options(types,preset.type||'whatsapp')}</select>`)}
   ${field('Assunto *',input('subject',preset.subject||'','text','required maxlength="240"'))}
   <div class="chart-form-grid">${field('Data *',input('occurredOn',preset.occurredOn||today(),'date','required'))}${field('Canal',`<select name="channel"><option value="">A combinar</option>${options(R.RELATIONSHIP_CHANNELS,preset.channel||'')}</select>`)}</div>
   ${field('Procedimento vinculado',`<select name="procedureId"><option value="">Nenhum</option>${procedures().map(proc=>`<option value="${esc(proc.id)}" ${preset.procedureId===proc.id?'selected':''}>${esc(proc.procedure_name||proc.procedure_key||'Procedimento')} · ${fmt(proc.performed_on)}</option>`).join('')}</select>`)}
   ${field('Observações',textarea('notes',preset.notes||'',3))}
   ${field('Resultado',input('outcome',preset.outcome||'','text','maxlength="240" placeholder="Ex.: paciente satisfeita, retorno agendado"'))}
   <div id="relx-complaint-fields" hidden>
    <p class="rel-notice error" role="alert"><strong>Relato de intercorrência:</strong> gera alerta prioritário, vincula ao atendimento e pausa as mensagens comerciais até a resolução. O sistema não diagnostica nem descarta complicações automaticamente — a avaliação é da profissional.</p>
    ${field('Condutas registradas',textarea('conducts','',3))}
   </div>
   <div class="rel-form-actions"><button class="btn primary">Registrar interação</button></div></form>`)===false)return;
  const form=$('relx-interaction-form');
  form.elements.type.addEventListener('change',()=>{$('relx-complaint-fields').hidden=form.elements.type.value!=='complaint';});
  form.elements.type.dispatchEvent(new Event('change'));
  form.onsubmit=async event=>{event.preventDefault();
   const values=new FormData(form);
   const data={type:values.get('type'),subject:values.get('subject').trim(),occurredOn:values.get('occurredOn'),channel:values.get('channel')||null,procedureId:values.get('procedureId')||null,notes:values.get('notes')?.trim()||'',outcome:values.get('outcome')?.trim()||'',sentVia:'manual',automatic:false,...(preset.followUpKey?{followUpKey:preset.followUpKey}:{})};
   try{
    await ctx.saved('patient-chart-save',ctx.request(null,'relationship-interaction',data),'Interação registrada.');
    if(data.type==='complaint'){
     const complaint={description:data.notes||data.subject,status:'open',reportedOn:data.occurredOn,procedureId:data.procedureId,conducts:values.get('conducts')?.trim()||''};
     await ctx.saved('patient-chart-save',ctx.request(null,'relationship-complaint',complaint),'Alerta de intercorrência aberto e vinculado ao atendimento.');
    }
    ctx.editor.close();ctx.setTab('relacionamento');
   }catch(error){ctx.toast(error.message);}};
 }
 function tagModal(){
  if(!tagDefinitions){loadTagDefinitions().then(()=>tagModal());return;}
  const assigned=new Set(tagRows().map(row=>row.data.tagId));
  const available=(tagDefinitions||[]).filter(def=>!assigned.has(def.id));
  if(ctx.modal('Adicionar etiqueta',`<form id="relx-tag-form">${field('Etiqueta *',`<select name="tagId" required>${available.map(def=>`<option value="${esc(def.id)}">${esc(def.label)}</option>`).join('')||'<option value="">Nenhuma etiqueta disponível — crie uma em Modelos e regras</option>'}</select>`)}<div class="rel-form-actions"><button class="btn primary">Atribuir etiqueta</button></div></form>`)===false)return;
  const form=$('relx-tag-form');
  form.onsubmit=event=>{event.preventDefault();
   const def=(tagDefinitions||[]).find(row=>row.id===form.elements.tagId.value);
   if(!def)return ctx.toast('Escolha uma etiqueta.');
   ctx.submit(form,'patient-chart-save',ctx.request(null,'relationship-tag',{tagId:def.id,tagLabel:def.label,color:def.color,assignedOn:today()}),'Etiqueta atribuída.');};
 }
 function tagDefinitionModal(){
  if(ctx.modal('Nova etiqueta',`<form id="relx-tagdef-form">${field('Nome da etiqueta *',input('label','','text','required maxlength="60"'))}${field('Cor *',`<select name="color" required>${options(R.RELATIONSHIP_TAG_COLORS,'gold')}</select>`)}<div class="rel-form-actions"><button class="btn primary">Criar etiqueta</button></div></form>`)===false)return;
  const form=$('relx-tagdef-form');
  form.onsubmit=async event=>{event.preventDefault();
   const data={label:form.elements.label.value.trim(),color:form.elements.color.value};
   try{await ctx.saved('relationship-tag-definitions-save',{id:uuid(),version:0,requestId:uuid(),data},'Etiqueta criada.');tagDefinitions=null;await loadTagDefinitions(true);ctx.editor.close();ctx.setTab('relacionamento');}
   catch(error){ctx.toast(error.message);}};
 }
 function loyaltyModal(mode){
  const balance=loyaltyBalance(),rule=settingsValue().loyaltyRule||R.DEFAULT_LOYALTY_RULE;
  const isRedeem=mode==='redeem';
  if(ctx.modal(isRedeem?'Resgatar pontos':'Registrar pontos',`<form id="relx-loyalty-form"><p class="rel-muted">Saldo disponível: <strong>${balance.available} pontos</strong>${isRedeem?` · Resgate mínimo: ${rule.minRedeem||0} pontos`:''}. Pontos ganhos por procedimento usam a regra (${rule.pointsPerReal||0.1} por real) e passam por aprovação.</p>
   ${field('Pontos *',input('points','','number','required min="1" max="100000" step="1" placeholder="Ex.: 80"'))}
   ${field('Motivo *',input('reason','','text','required maxlength="240" placeholder="Ex.: indicação convertida, pesquisa respondida"'))}
   ${field('Procedimento (para pontos automáticos)',`<select name="procedureId"><option value="">Nenhum — pontos manuais</option>${procedures().map(proc=>`<option value="${esc(proc.id)}">${esc(proc.procedure_name||proc.procedure_key||'Procedimento')} · ${fmt(proc.performed_on)}</option>`).join('')}</select>`)}
   <div class="rel-form-actions"><button class="btn primary">${isRedeem?'Confirmar resgate':'Registrar pontos'}</button></div></form>`)===false)return;
  const form=$('relx-loyalty-form');
  form.onsubmit=event=>{event.preventDefault();
   const points=Number(form.elements.points.value);
   if(!Number.isInteger(points)||points<=0)return ctx.toast('Informe os pontos como número inteiro maior que zero.');
   if(isRedeem&&points>balance.available)return ctx.toast('O resgate usa mais pontos do que o saldo disponível.');
   const movement={type:isRedeem?'redeem':'earn',points:isRedeem?-points:points,reason:form.elements.reason.value.trim(),source:form.elements.procedureId.value?'automatic':'manual',status:isRedeem?'used':form.elements.procedureId.value?'pending':'available',procedureId:form.elements.procedureId.value||null,recordedOn:today()};
   ctx.submit(form,'patient-chart-relationship-loyalty',{personId:person().id,movement,requestId:uuid()},isRedeem?'Resgate de pontos registrado.':'Pontos registrados.');};
 }
 function cashbackUseModal(row){
  const d=row.data,remaining=Number(d.amount||0)-Number(d.usedAmount||0);
  if(ctx.modal('Utilizar cashback — '+d.campaignName,`<form id="relx-cashback-form"><p>Disponível: <strong>${money(remaining)}</strong> de ${money(d.amount)}${d.restriction?' · Restrição: '+esc(d.restriction):''}.</p><p class="rel-muted">O valor vira crédito promocional na carteira e precisa de aprovação no Financeiro — nunca é entrada bancária.</p>${field('Valor a utilizar (R$) *',input('amount',String(remaining),'number','required min="0.01" step="0.01"'))}<div class="rel-form-actions"><button class="btn primary">Utilizar cashback</button></div></form>`)===false)return;
  const form=$('relx-cashback-form');
  form.onsubmit=event=>{event.preventDefault();
   const amount=Number(form.elements.amount.value);
   if(!Number.isFinite(amount)||amount<=0||amount>remaining)return ctx.toast('Informe um valor até '+money(remaining)+'.');
   ctx.submit(form,'patient-chart-relationship-cashback-use',{personId:person().id,cashbackId:row.id,cashbackVersion:row.version,amount,requestId:uuid()},'Cashback enviado para a carteira como crédito promocional, aguardando aprovação.');};
 }
 function referralModal(row){
  const d=row?.data||{};
  if(ctx.modal(row?'Editar indicação':'Nova indicação',`<form id="relx-referral-form">
   ${field('Nome da pessoa indicada *',input('referredName',d.referredName||'','text','required maxlength="120"'))}
   <div class="chart-form-grid">${field('Situação *',`<select name="status" required>${options(R.RELATIONSHIP_REFERRAL_STATUSES,d.status||'referred')}</select>`)}${field('Data da indicação *',input('referredOn',d.referredOn||today(),'date','required'))}</div>
   <div class="chart-form-grid">${field('Agendamento',input('scheduledOn',d.scheduledOn||'','date'))}${field('Comparecimento',input('attendedOn',d.attendedOn||'','date'))}${field('Conversão',input('convertedOn',d.convertedOn||'','date'))}</div>
   <div class="chart-form-grid">${field('Tipo de recompensa *',`<select name="rewardType" required>${options(R.RELATIONSHIP_REWARD_TYPES,d.rewardType||'none')}</select>`)}${field('Situação da recompensa *',`<select name="rewardStatus" required>${options(R.RELATIONSHIP_REWARD_STATUSES,d.rewardStatus||'none')}</select>`)}</div>
   <div class="chart-form-grid">${field('Valor (R$) ou percentual',input('rewardValue',d.rewardValue??'','number','min="0" step="0.01"'))}${field('Pontos da recompensa',input('rewardPoints',d.rewardPoints??'','number','min="1" step="1"'))}</div>
   ${field('Descrição da recompensa',input('rewardDescription',d.rewardDescription||'','text','maxlength="240" placeholder="Ex.: R$ 200 de crédito na carteira"'))}
   ${field('Observações',textarea('notes',d.notes||'',2))}
   <div class="rel-form-actions"><button class="btn primary">${row?'Salvar indicação':'Registrar indicação'}</button></div></form>`)===false)return;
  const form=$('relx-referral-form');
  form.onsubmit=event=>{event.preventDefault();
   const values=new FormData(form);
   const data={referredName:values.get('referredName').trim(),referredPersonId:d.referredPersonId||null,status:values.get('status'),referredOn:values.get('referredOn')||null,scheduledOn:values.get('scheduledOn')||null,attendedOn:values.get('attendedOn')||null,convertedOn:values.get('convertedOn')||null,rewardType:values.get('rewardType'),rewardValue:values.get('rewardValue')===''?null:Number(values.get('rewardValue')),rewardPoints:values.get('rewardPoints')===''?null:Number(values.get('rewardPoints')),rewardDescription:values.get('rewardDescription')?.trim()||'',rewardStatus:values.get('rewardStatus'),walletCreditId:d.walletCreditId||null,notes:values.get('notes')?.trim()||''};
   ctx.submit(form,'patient-chart-save',ctx.request(row,'relationship-referral',data),row?'Indicação atualizada.':'Indicação registrada.');};
 }
 function referralReleaseModal(row){
  const d=row.data,needsAmount=d.rewardType==='percent';
  if(ctx.modal('Liberar recompensa — '+d.referredName,`<form id="relx-release-form"><p>Recompensa: <strong>${esc(R.relationshipRewardTypeLabel(d.rewardType))}</strong>${d.rewardType==='fixed'||d.rewardType==='custom'?` · ${money(d.rewardValue||0)}`:d.rewardType==='points'?` · ${esc(d.rewardPoints||0)} pontos`:''}.</p>
   ${needsAmount?field('Valor da contratação da indicada (R$) *',input('contractAmount','','number','required min="0.01" step="0.01"')):''}
   ${d.rewardType==='points'?'<p class="rel-muted">A recompensa em pontos é registrada como movimento de fidelidade, sem passar pela carteira.</p>':d.rewardType==='courtesy'||d.rewardType==='benefit'?'<p class="rel-muted">Cortesia ou benefício específico: a liberação é só o registro — nenhum valor vai para a carteira.</p>':'<p class="rel-muted">O valor vai para a carteira de créditos como crédito promocional (origem indicação) e precisa de aprovação no Financeiro.</p>'}
   <div class="rel-form-actions"><button class="btn primary">Liberar recompensa</button></div></form>`)===false)return;
  const form=$('relx-release-form');
  form.onsubmit=async event=>{event.preventDefault();
   try{
    if(d.rewardType==='points'){
     await ctx.saved('patient-chart-relationship-loyalty',{personId:person().id,movement:{type:'earn',points:Number(d.rewardPoints),reason:'Indicação de '+d.referredName,source:'automatic',status:'available',relatedId:row.id,recordedOn:today()},requestId:uuid()},'Pontos da indicação registrados.');
     await ctx.saved('patient-chart-save',ctx.request(row,'relationship-referral',{...d,rewardStatus:'released'}),'Recompensa liberada em pontos.');
    }else if(d.rewardType==='courtesy'||d.rewardType==='benefit'){
     await ctx.saved('patient-chart-save',ctx.request(row,'relationship-referral',{...d,rewardStatus:'released'}),'Recompensa liberada.');
    }else{
     const contractAmount=needsAmount?Number(form.elements.contractAmount.value):null;
     ctx.submit(form,'patient-chart-relationship-referral-release',{personId:person().id,referralId:row.id,referralVersion:row.version,contractAmount,requestId:uuid()},'Recompensa enviada para a carteira, aguardando aprovação no Financeiro.');
     return;
    }
    ctx.editor.close();ctx.setTab('relacionamento');
   }catch(error){ctx.toast(error.message);}};
 }
 function surveyModal(row){
  const d=row?.data||{};
  if(ctx.modal(row?'Registrar resposta da pesquisa':'Nova pesquisa de satisfação',`<form id="relx-survey-form">
   ${field('Tipo *',`<select name="kind" required>${options(R.RELATIONSHIP_SURVEY_KINDS,d.kind||'nps')}</select>`)}
   ${field('Nome do modelo',input('templateName',d.templateName||'Pesquisa de satisfação','text','maxlength="240"'))}
   <div class="chart-form-grid">${field('Nota (0 a 10)',input('score',d.score??'','number','min="0" max="10" step="1"'))}${field('Data de envio *',input('sentOn',d.sentOn||today(),'date','required'))}${field('Data da resposta',input('respondedOn',d.respondedOn||'','date'))}</div>
   ${field('Comentário',textarea('comment',d.comment||'',3))}
   ${field('Canal',`<select name="channel"><option value="">A combinar</option>${options(R.RELATIONSHIP_CHANNELS,d.channel||'')}</select>`)}
   <div class="rel-form-actions"><button class="btn primary">${row?'Salvar resposta':'Registrar pesquisa'}</button></div></form>`)===false)return;
  const form=$('relx-survey-form');
  form.onsubmit=event=>{event.preventDefault();
   const values=new FormData(form);
   const score=values.get('score')===''?null:Number(values.get('score'));
   const data={kind:values.get('kind'),templateName:values.get('templateName')?.trim()||'',score,answers:d.answers||[],comment:values.get('comment')?.trim()||'',status:score===null?'sent':'responded',sentOn:values.get('sentOn')||null,respondedOn:values.get('respondedOn')||null,appointmentId:d.appointmentId||null,channel:values.get('channel')||null,followUp:d.followUp||null};
   ctx.submit(form,'patient-chart-save',ctx.request(row,'relationship-survey',data),row?'Resposta registrada.':'Pesquisa registrada.');};
 }
 function surveyFollowUpModal(row){
  const d=row.data,follow=d.followUp||{status:'open',reason:'',contactedOn:null,actions:'',responsible:''};
  if(ctx.modal('Acompanhar avaliação negativa — NPS '+d.score+'/10',`<form id="relx-survey-followup-form"><p class="rel-muted">Avaliações negativas nunca são alteradas, escondidas ou excluídas. Registre o acompanhamento até a resolução.</p>
   ${field('Situação *',`<select name="status" required>${options(R.RELATIONSHIP_COMPLAINT_STATUSES,follow.status||'open')}</select>`)}
   ${field('Motivo',textarea('reason',follow.reason||'',2))}
   ${field('Ações tomadas',textarea('actions',follow.actions||'',3))}
   <div class="chart-form-grid">${field('Contato em',input('contactedOn',follow.contactedOn||today(),'date'))}${field('Responsável',input('responsible',follow.responsible||'Dra. Geane Lelis','text','maxlength="120"'))}</div>
   <div class="rel-form-actions"><button class="btn primary">Salvar acompanhamento</button></div></form>`)===false)return;
  const form=$('relx-survey-followup-form');
  form.onsubmit=event=>{event.preventDefault();
   const values=new FormData(form);
   const data={...d,followUp:{status:values.get('status'),reason:values.get('reason')?.trim()||'',contactedOn:values.get('contactedOn')||null,actions:values.get('actions')?.trim()||'',responsible:values.get('responsible')?.trim()||''}};
   ctx.submit(form,'patient-chart-save',ctx.request(row,'relationship-survey',data),'Acompanhamento registrado.');};
 }
 function automationModal(row){
  const d=row?.data||{};
  if(!templates){loadTemplates().then(()=>automationModal(row));return;}
  if(ctx.modal(row?'Editar automação':'Nova automação',`<form id="relx-automation-form">
   ${field('Tipo *',`<select name="kind" required>${options(R.RELATIONSHIP_AUTOMATION_KINDS,d.kind||'post-procedure')}</select>`)}
   <div class="chart-form-grid">${field('Situação *',`<select name="status" required>${options(R.RELATIONSHIP_AUTOMATION_STATUSES,d.status||'active')}</select>`)}${field('Intervalo mínimo entre envios (dias)',input('frequencyDays',d.frequencyDays??'','number','min="0" max="365" step="1"'))}</div>
   ${field('Modelo de mensagem',`<select name="templateId"><option value="">Nenhum</option>${(templates||[]).filter(template=>template.active!==false).map(template=>`<option value="${esc(template.id)}" ${d.templateId===template.id?'selected':''}>${esc(template.name)}</option>`).join('')}</select>`)}
   ${field('Próximo envio',input('nextRunOn',d.nextRunOn||'','date'))}
   ${field('Observações',textarea('notes',d.notes||'',2))}
   <div class="rel-form-actions"><button class="btn primary">${row?'Salvar automação':'Criar automação'}</button></div></form>`)===false)return;
  const form=$('relx-automation-form');
  form.onsubmit=event=>{event.preventDefault();
   const values=new FormData(form);
   const data={kind:values.get('kind'),status:values.get('status'),frequencyDays:values.get('frequencyDays')===''?null:Number(values.get('frequencyDays')),nextRunOn:values.get('nextRunOn')||null,lastRunOn:d.lastRunOn||null,templateId:values.get('templateId')||null,notes:values.get('notes')?.trim()||''};
   ctx.submit(form,'patient-chart-save',ctx.request(row,'relationship-automation',data),row?'Automação atualizada.':'Automação criada.');};
 }
 function opportunityModal(opportunityId){
  const item=opportunities().find(row=>row.id===opportunityId);
  if(!item)return ctx.toast('Oportunidade não encontrada.');
  const existing=opportunityRows().find(row=>row.data.opportunityId===opportunityId);
  if(ctx.modal('Adiar ou descartar oportunidade',`<form id="relx-opportunity-form"><p><strong>${esc(item.title)}</strong></p><p class="rel-muted">${esc(item.detail)}</p>
   ${field('Decisão *',`<select name="status" required><option value="snoozed">Adiar</option><option value="not-interested">Não tem interesse</option><option value="done">Já resolvido</option></select>`)}
   ${field('Adiar até',input('snoozeUntil','','date'))}
   ${field('Motivo',textarea('reason','',2))}
   <div class="rel-form-actions"><button class="btn primary">Salvar decisão</button></div></form>`)===false)return;
  const form=$('relx-opportunity-form');
  form.onsubmit=event=>{event.preventDefault();
   const values=new FormData(form);
   const data={opportunityId,status:values.get('status'),snoozeUntil:values.get('snoozeUntil')||null,reason:values.get('reason')?.trim()||''};
   ctx.submit(form,'patient-chart-save',ctx.request(existing,'relationship-opportunity',data),'Decisão registrada. A oportunidade não é uma recusa definitiva e pode voltar.');};
 }
 function templatePreviewModal(template){
  const fields={name:person()?.name||'',preferredName:prefs().preferredName||person()?.name||'',professionalName:'Dra. Geane Lelis',clinicName:'Clínica Geane',appointmentDate:'',appointmentTime:'',bookingLink:'',documentsLink:'',surveyLink:'',reviewLink:settingsValue().googleReviewUrl||'',benefits:'',points:String(loyaltyBalance().available)};
  const rendered=R.renderMessageTemplate(template,fields);
  if(ctx.modal('Pré-visualizar modelo — '+template.name,`<div><p class="rel-muted">Categoria: ${esc(R.messageTemplateCategoryLabel(template.category))}</p><div class="doc-body">${esc(rendered.text)}</div>${rendered.missing.length?`<p class="rel-notice">Campos sem valor nesta pré-visualização: ${rendered.missing.map(field=>esc(field)).join(', ')}.</p>`:''}</div>`)===false)return;
 }
 function templateModal(template){
  const d=template||{};
  if(ctx.modal(template?'Editar modelo de mensagem':'Novo modelo de mensagem',`<form id="relx-template-form">
   ${field('Nome do modelo *',input('name',d.name||'','text','required maxlength="120"'))}
   ${field('Categoria *',`<select name="category" required>${options(R.MESSAGE_TEMPLATE_CATEGORIES,d.category||'administrative')}</select>`)}
   ${field('Texto do modelo *',textarea('body',d.body||'',6))}
   <p class="rel-muted">Campos dinâmicos: ${R.MESSAGE_TEMPLATE_FIELDS.map(field=>`{{${field}}}`).join(' ')}. Sem dados clínicos sensíveis em notificações visíveis a terceiros.</p>
   <label class="finance-check"><input type="checkbox" name="active" ${d.active!==false?'checked':''}> Modelo ativo</label>
   <div class="rel-form-actions"><button class="btn primary">${template?'Salvar modelo':'Criar modelo'}</button></div></form>`)===false)return;
  const form=$('relx-template-form');
  form.onsubmit=async event=>{event.preventDefault();
   const values=new FormData(form);
   const data={name:values.get('name').trim(),category:values.get('category'),body:values.get('body'),active:values.get('active')==='on'};
   try{await ctx.saved('relationship-templates-save',{id:template?.id||uuid(),version:template?.version||0,requestId:uuid(),data},template?'Modelo atualizado.':'Modelo criado.');templates=null;await loadTemplates(true);ctx.editor.close();ctx.setTab('relacionamento');}
   catch(error){ctx.toast(error.message);}};
 }
 function handleClick(target){
  const byAttr=name=>target.closest(`[data-relx-${name}]`);
  const viewButton=byAttr('view');
  if(viewButton){const mode=viewButton.getAttribute('data-relx-view');if(REL_VIEWS.some(([id])=>id===mode))setView(mode);return true;}
  if(byAttr('new-interaction')){interactionModal();return true;}
  if(byAttr('new-referral')){referralModal(null);return true;}
  if(byAttr('new-survey')){surveyModal(null);return true;}
  if(byAttr('tag-new')){tagModal();return true;}
  if(byAttr('tagdef-new')){tagDefinitionModal();return true;}
  if(byAttr('loyalty-earn')){loyaltyModal('earn');return true;}
  if(byAttr('loyalty-redeem')){loyaltyModal('redeem');return true;}
  if(byAttr('automation-new')){automationModal(null);return true;}
  const tagRemove=byAttr('tag-remove');
  if(tagRemove){const row=tagRows().find(item=>item.id===tagRemove.getAttribute('data-relx-tag-remove'));if(row&&confirm('Remover esta etiqueta da paciente?'))ctx.saved('patient-chart-archive',{personId:person().id,id:row.id,version:row.version,requestId:uuid()},'Etiqueta removida.');return true;}
  const loyaltyApprove=byAttr('loyalty-approve');
  if(loyaltyApprove){const row=loyaltyRows().find(item=>item.id===loyaltyApprove.getAttribute('data-relx-loyalty-approve'));if(row)ctx.saved('patient-chart-save',ctx.request(row,'relationship-loyalty',{...row.data,status:'available',approvedBy:'Equipe',approvedOn:today()}),'Pontos aprovados e disponíveis.');return true;}
  const cashbackUse=byAttr('cashback-use');
  if(cashbackUse){const row=cashbackRows().find(item=>item.id===cashbackUse.getAttribute('data-relx-cashback-use'));if(row)cashbackUseModal(row);return true;}
  const referralEdit=byAttr('referral-edit');
  if(referralEdit){const row=referralRows().find(item=>item.id===referralEdit.getAttribute('data-relx-referral-edit'));if(row)referralModal(row);return true;}
  const referralApprove=byAttr('referral-approve');
  if(referralApprove){const row=referralRows().find(item=>item.id===referralApprove.getAttribute('data-relx-referral-approve'));if(row)ctx.saved('patient-chart-save',ctx.request(row,'relationship-referral',{...row.data,rewardStatus:'approved'}),'Recompensa aprovada. Libere na carteira quando quiser.');return true;}
  const referralRelease=byAttr('referral-release');
  if(referralRelease){const row=referralRows().find(item=>item.id===referralRelease.getAttribute('data-relx-referral-release'));if(row)referralReleaseModal(row);return true;}
  const surveyFollowUp=byAttr('survey-followup');
  if(surveyFollowUp){const row=surveyRows().find(item=>item.id===surveyFollowUp.getAttribute('data-relx-survey-followup'));if(row)surveyFollowUpModal(row);return true;}
  const surveyAnswer=byAttr('survey-answer');
  if(surveyAnswer){const row=surveyRows().find(item=>item.id===surveyAnswer.getAttribute('data-relx-survey-answer'));if(row)surveyModal(row);return true;}
  const automationEdit=byAttr('automation-edit');
  if(automationEdit){const row=automationRows().find(item=>item.id===automationEdit.getAttribute('data-relx-automation-edit'));if(row)automationModal(row);return true;}
  const automationToggle=byAttr('automation-toggle');
  if(automationToggle){const row=automationRows().find(item=>item.id===automationToggle.getAttribute('data-relx-automation-toggle'));if(row)ctx.saved('patient-chart-save',ctx.request(row,'relationship-automation',{...row.data,status:row.data.status==='active'?'paused':'active'}),row.data.status==='active'?'Automação pausada.':'Automação reativada.');return true;}
  const followUp=byAttr('followup');
  if(followUp){const key=followUp.getAttribute('data-relx-followup');const step=followUps().flatMap(item=>item.steps).find(item=>item.followUpKey===key);if(step)interactionModal({type:'follow-up',subject:step.label,procedureId:step.procedureId,occurredOn:today(),followUpKey:key});return true;}
  const opportunity=byAttr('opportunity');
  if(opportunity){opportunityModal(opportunity.getAttribute('data-relx-opportunity'));return true;}
  const templatePreview=byAttr('template-preview');
  if(templatePreview){const template=(templates||[]).find(row=>row.id===templatePreview.getAttribute('data-relx-template-preview'));if(template)templatePreviewModal(template);return true;}
  const templateEdit=byAttr('template-edit');
  if(templateEdit){const template=(templates||[]).find(row=>row.id===templateEdit.getAttribute('data-relx-template-edit'));if(template)templateModal(template);return true;}
  const templateArchive=byAttr('template-archive');
  if(templateArchive){const template=(templates||[]).find(row=>row.id===templateArchive.getAttribute('data-relx-template-archive'));if(template)ctx.saved('relationship-templates-save',{id:template.id,version:template.version,requestId:uuid(),data:{...template,active:template.active===false}},template.active===false?'Modelo reativado.':'Modelo arquivado.').then(async()=>{templates=null;await loadTemplates(true);ctx.setTab('relacionamento');});return true;}
  if(byAttr('template-new')){templateModal(null);return true;}
  if(byAttr('review-invite')){interactionModal({type:'manual-message',subject:'Convite para avaliação no Google',notes:'Convite enviado sem condicionar à nota interna e sem incentivo.'});return true;}
  return false;
 }
 return {
  render,bind,handleClick,
  reset(){view={mode:'overview',filter:'all',query:''};templates=null;templatesError='';tagDefinitions=null;tagDefinitionsError='';settings=null;settingsError='';},
  pendingItems,alerts,nextActions,
 };
}};
