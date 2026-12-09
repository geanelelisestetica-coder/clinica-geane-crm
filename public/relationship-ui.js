// A compact manual popover keeps the existing status message above native
// dialog pages without moving its node or changing keyboard focus.
const pageToast=document.getElementById('toast');
if(pageToast&&typeof pageToast.showPopover==='function'){
 pageToast.setAttribute('popover','manual');
 const syncToast=()=>{try{const visible=!pageToast.classList.contains('hidden');if(visible&&!pageToast.matches(':popover-open'))pageToast.showPopover();else if(!visible&&pageToast.matches(':popover-open'))pageToast.hidePopover();}catch{}};
 new MutationObserver(syncToast).observe(pageToast,{attributes:true,attributeFilter:['class']});
 syncToast();
}
// Keep keyboard navigation in the current full-page dialog, including pages
// whose only control is Voltar. Escape retains the native cancel/dirty flow.
document.addEventListener('keydown',event=>{
 if(event.key!=='Tab'||event.defaultPrevented)return;
 const dialog=event.target.closest?.('dialog[open]')||[...document.querySelectorAll('dialog[open]')].filter(node=>node.matches('.relationship-dialog,.relationship-editor,.finance-dialog,.record-dialog,.workflow-dialog,.operations-dialog')).at(-1);
 if(!dialog?.matches('.relationship-dialog,.relationship-editor,.finance-dialog,.record-dialog,.workflow-dialog,.operations-dialog'))return;
 const controls=[...dialog.querySelectorAll('button,input:not([type="hidden"]),select,textarea,a[href],[tabindex]')].filter(control=>!control.disabled&&control.tabIndex>=0&&control.getClientRects().length&&getComputedStyle(control).visibility!=='hidden'),first=controls[0],last=controls.at(-1);
 if(!first){event.preventDefault();dialog.focus();return;}
 if(event.shiftKey&&document.activeElement===first||!event.shiftKey&&document.activeElement===last){event.preventDefault();(event.shiftKey?last:first).focus();}
});
globalThis.GeaneRelationshipUI={install(B){
 'use strict';
 const R=globalThis.GeaneReceiptUI;
 const $=id=>document.getElementById(id),esc=B.esc,fold=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const WEEK='relationship-week',PATIENTS='relationship-patients',BOARD='relationship-board',RULES='relationship-settings',CLUBS='relationship-clubs',GROUPS=[['overdue','Atrasadas'],['today','Hoje'],['week','Esta semana'],['upcoming','Próximas'],['undated','Sem data definida']];
 let data=null,loading=null,active=WEEK,query='',weekStage='',patientStatus='active',selectedGroup='priority',boardScope='all',boardScroll=0,patientStage='',patientTypeFilter='all',stageMoving=false,stageDrag=null,weekMode='grouped',taskStatusFilter='pending',ownerFilter='',detail=null,detailTab='summary',modalDirty=false,saving=false,messageTask=null,generation=0,stale=true,dataGeneration=0,refreshQueued=false,weekGridCell=null;
 const shown=new Map(),pending=new Set(),detailPanels=new Map(),queries=new Map();let chart=null,detailSection=null,detailReturn=null,weekAdvanced=false;
 // Cobrança dos clubes: parcelamentos do financeiro (cobrados pelo Asaas).
 let clubFinance=null,clubFinanceLoading=null;

 const editAreas=[['registration','Cadastro'],['care','Atendimentos'],['financial','Valores e pagamentos'],['relationship','Relacionamento'],['documents','Documentos e propostas']];
 let editArea='registration',editReturn='summary';
 function enterEdit(){
  if(!detail||detail.patient.archived||B.canWrite?.()===false)return;
  if(detailTab!=='edit')editReturn=detailTab;
  editArea='registration';navigateDetail('edit');
  dialog.querySelector('[data-rel-edit-area="registration"]')?.focus();
 }
 function editWorkspace(){
  const p=detail.patient;
  const record=(detail.records||[]).find(row=>row.id===p.record_id||row.id===p.primary_record_id)||(detail.records||[]).find(row=>!row.merged_into);
  let content='';
  if(editArea==='registration'){
   const identity=chart?.identityData?.()||{};
   content=`<section class="rel-detail-section"><div class="rel-section-title"><h3>Dados da paciente</h3>${record?'<button type="button" class="btn primary" data-rel-edit-patient>Editar cadastro</button>':''}</div>
    <dl class="chart-edit-facts"><div><dt>Nome</dt><dd>${esc(p.name)}</dd></div><div><dt>Telefone</dt><dd>${esc(p.phone||'Não informado')}</dd></div><div><dt>CPF</dt><dd>${esc(identity.cpf||'Não informado')}</dd></div><div><dt>Nascimento</dt><dd>${identity.birthDate?fmt(identity.birthDate):'Não informado'}</dd></div></dl>
    <p class="rel-muted">O cadastro reúne identificação, contato, origem, interesses e observações.</p></section>`;
   if(B.canWrite?.()!==false)content+='<div class="chart-edit-secondary">'+(chart?.ready()?'<button type="button" class="rel-link" data-chart-action="archive-patient">Arquivar ficha</button> ':'')+'<button type="button" class="rel-link chart-danger" data-rel-delete-patient>Excluir definitivamente</button></div>';
  }else if(editArea==='relationship'){
   content=`<section class="rel-detail-section"><div class="rel-section-title"><h3>Classificação e contato</h3><button type="button" class="btn primary" data-rel-profile>Editar classificação e preferências</button></div><p>${esc(patientDisplayStatus(p)?.label||p.category?.label||'Paciente')}</p><div class="rel-detail-actions"><button type="button" class="btn secondary" data-rel-note>Adicionar anotação</button><button type="button" class="btn secondary" data-rel-edit-patient data-rel-focus-notes>Editar anotações</button></div></section>`+relationshipPanel();
  }else{
   content=chart?.ready()?chart.editSection(editArea):editArea==='care'?proceduresPanel():editArea==='documents'?approvalPanel():'<p class="rel-notice">Atualize a ficha para carregar os registros desta seção.</p>';
  }
  return `<section class="chart-edit-workspace" aria-labelledby="chart-edit-title"><h3 id="chart-edit-title">Editar ficha</h3>
   <nav class="chart-edit-nav" aria-label="O que editar">${editAreas.map(([id,title])=>`<button type="button" data-rel-edit-area="${id}" aria-pressed="${editArea===id}">${title}</button>`).join('')}</nav>
   <div class="chart-edit-section">${content}</div></section>`;
 }
 const detailLocations={edit:['edit'],summary:['summary'],care:['execution'],personal:['personal'],anamnesis:['anamnesis'],approval:['approval'],execution:['execution'],contracts:['financial','contracts'],protocols:['financial','contracts'],relationship:['relationship'],financial:['financial'],documents:['execution','documents'],appointments:['execution','appointments'],procedures:['execution','procedures'],clubs:['financial','contracts'],quotes:['approval','quotes'],proposals:['approval','proposals'],planning:['planning'],payments:['financial','payments'],history:['relationship','history']};
 function navigateDetail(value){const [tab,section]=detailLocations[value]||detailLocations.summary;detailTab=tab;detailSection=section||null;paintDetail();}
 function detailPanel(id,title,body,open=false){const expanded=detailSection===id||detailPanels.has(id)?detailSection===id||detailPanels.get(id):open;return `<details class="rel-workspace-panel" data-detail-section="${id}" ${expanded?'open':''}><summary>${title}</summary><div>${body}</div></details>`;}
 const host=document.createElement('section');host.id='relationship-section';host.className='relationship-section hidden';$('records-section').before(host);
 const dialog=document.createElement('dialog');dialog.id='relationship-dialog';dialog.className='relationship-dialog';dialog.setAttribute('aria-labelledby','relationship-dialog-title');document.body.append(dialog);
 const editor=document.createElement('dialog');editor.id='relationship-editor';editor.className='relationship-editor';editor.setAttribute('aria-labelledby','relationship-editor-title');document.body.append(editor);
 const dialogCurrency=globalThis.GeaneFinanceCurrency?.install(dialog),editorCurrency=globalThis.GeaneFinanceCurrency?.install(editor);
 const editorErrorObserver=new MutationObserver(changes=>{const error=$('rel-editor-error');if(!editor.open||!error?.textContent.trim()||!changes.some(change=>change.target===error||error.contains(change.target)))return;const footer=editor.querySelector('.rel-form-actions,.rel-message-actions'),space=footer?.getBoundingClientRect().height||0;error.style.scrollMarginBottom=space+16+'px';error.tabIndex=-1;error.scrollIntoView?.({block:'nearest',inline:'nearest'});error.focus({preventScroll:true});});editorErrorObserver.observe(editor,{childList:true,subtree:true,characterData:true});
 // A navegação da sidebar é do premium-ui (Início, Agenda, Pacientes,
 // Relacionamento, Gestão, Avisos, Clubes). Este módulo não a substitui mais:
 // abrir Pacientes voltava o menu antigo de quatro grupos.
 const fmt=value=>value?String(value).slice(0,10).split('-').reverse().join('/'):'Sem data definida';
 const money=value=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(value)||0);
 const today=()=>data?.today||new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const patient=id=>data?.patients.find(row=>row.id===id||row.person_id===id||row.record_id===id);
 const task=id=>(dialog.open&&detail?.tasks?.find(row=>row.id===id))||data?.tasks.find(row=>row.id===id);
 const classificationManual=p=>!p.category?.manual_override_superseded&&(p.category?.automatic===false||p.category?.automatic==null&&Boolean(p.category_override||p.relationship_profile?.category_override));
 const patientType=p=>p?.patient_type?.id||(p?.is_patient?'patient':'lead');
 const patientTypeLabel=p=>p?.patient_type?.label||(p?.is_patient?'Paciente':'Lead');
 const patientTypeBadge=p=>`<span class="rel-patient-type rel-type-${esc(patientType(p))}" title="${esc(p?.patient_type?.reason||'')}">${esc(patientTypeLabel(p))}</span>`;
 const matchesPatientType=p=>patientTypeFilter==='all'||patientType(p)===patientTypeFilter;
 const manualStatus=p=>{const id=p.category_id??p.category?.id;return ['active','inactive'].includes(id)&&(p.category?.automatic===false||(p.category_override===id&&!p.category?.manual_override_superseded))?{id,label:id==='active'?'Ativo':'Inativo',reason:p.category?.reason}:null;};
 const patientDisplayStatus=p=>manualStatus(p)||(p.category_id==='inactive'?{id:'inactive',label:'Inativo',reason:p.category?.reason}:p.crm_stage);
 const classificationControl=p=>`<div class="rel-classification-control"><span>Classificação clínica</span><button type="button" class="rel-category rel-${esc(p.category_id||p.category?.id||'interested')}" data-rel-classification aria-label="Alterar classificação: ${esc(manualStatus(p)?.label||p.category?.label||'Paciente')}">${esc(manualStatus(p)?.label||p.category?.label||'Pacientes interessados')}<span class="rel-classification-edit">Alterar</span></button><small>${classificationManual(p)?'Manual':'Automática'}</small></div>`;
 const badges=p=>(p.badges||[]).map(badge=>`<span class="rel-seal">${esc(badge.label||badge)}</span>`).join('');
 // Progresso de sessões no formato pedido pela Geane ("1/3 sessões realizadas").
 // O formatador vive em session-progress-lib.js (carregado antes deste
 // arquivo); o fallback de uma linha mantém os testes que avaliam só este
 // arquivo funcionando sem ele.
 const sessionProgressText=(done,total)=>globalThis.GeaneSessionProgress?.formatSessionProgress?.(done,total)??(Number.isInteger(total)&&total>0&&Number.isInteger(done)&&done>=0?done+'/'+total+' '+(total===1?'sessão realizada':'sessões realizadas'):null);
 const notice=(text,error=false)=>{if(dialog.open||editor.open){B.toast(text);return;}const el=$('rel-notice');if(el){el.className='rel-notice'+(error?' error':'');el.textContent=text;}else B.toast(text);};
 const confirmBox=document.createElement('dialog');confirmBox.className='confirm-dialog';confirmBox.setAttribute('aria-labelledby','confirm-dialog-message');document.body.append(confirmBox);
 function askConfirm(message,okLabel='Descartar alterações'){return new Promise(resolve=>{let settled=false;const previous=document.activeElement;const finish=value=>{if(settled)return;settled=true;confirmBox.removeEventListener('close',onClose);if(confirmBox.open)confirmBox.close();if(previous?.focus)previous.focus({preventScroll:true});resolve(value);};const onClose=()=>finish(false);confirmBox.addEventListener('close',onClose);confirmBox.innerHTML=`<p id="confirm-dialog-message">${esc(message)}</p><div class="confirm-dialog-actions"><button type="button" class="btn secondary" data-confirm-cancel>Voltar</button><button type="button" class="btn primary" data-confirm-ok>${esc(okLabel)}</button></div>`;confirmBox.querySelector('[data-confirm-ok]').addEventListener('click',()=>finish(true));confirmBox.querySelector('[data-confirm-cancel]').addEventListener('click',()=>finish(false));if(!confirmBox.open)confirmBox.showModal();confirmBox.querySelector('[data-confirm-ok]').focus();});}
 function reportRefreshError(){const banner=document.getElementById('banner');if(banner){banner.textContent='Não foi possível atualizar os dados. Verifique a conexão e tente novamente.';banner.classList.remove('hidden');return;}notice('Não foi possível atualizar os dados.',true);}
 const matches=row=>!query||(/^[+\d .()-]+$/.test(query)&&query.replace(/\D/g,'').length>=3&&String(row.phone||'').replace(/\D/g,'').includes(query.replace(/\D/g,'')))||fold([row.name,row.patient_name,row.phone,row.interest,row.intake?.origin,row.intake?.city,row.notes,row.reason,row.procedure_name,row.step_label].filter(Boolean).join(' ')).includes(fold(query));
 const field=(label,control,help='')=>`<label class="rel-field"><span>${label}</span>${control}${help?`<small>${help}</small>`:''}</label>`;
 const panelDetails=(label,body)=>body?`<details class="rel-card-details"><summary>${label}</summary><div>${body}</div></details>`:'';
 const dateInput=(name,value='',extra='')=>`<input type="date" name="${name}" value="${esc(value||'')}" ${extra}>`;
 function phoneHref(value,text){let digits=String(value||'').replace(/\D/g,'');if([10,11].includes(digits.length))digits='55'+digits;return /^55\d{10,11}$/.test(digits)?'https://wa.me/'+digits+'?text='+encodeURIComponent(text):null;}
 function setWorking(value){saving=value;editor.querySelectorAll('button,input,select,textarea').forEach(control=>control.disabled=value||control.hasAttribute('data-auto-club'));if(!value)editor.querySelector('form')?._syncReceipt?.();}
 function modal(title,content){if(editor.open&&modalDirty&&!confirm('Há alterações ainda não salvas. Deseja descartá-las?'))return false;modalDirty=false;messageTask=null;editor.innerHTML=`<header><div><span class="chart-page-kicker">Clínica Geane · Ficha da paciente</span><h2 id="relationship-editor-title">${esc(title)}</h2></div><button type="button" class="btn secondary chart-page-back" data-rel-editor-close aria-label="Voltar para a ficha">${B.icon('arrow')}Voltar</button></header><div class="rel-editor-body">${content}<p id="rel-editor-error" class="form-error" role="alert"></p></div>`;if(!editor.open)editor.showModal();return true;}
 async function closeEditor(){if(saving)return;if(modalDirty&&!(await askConfirm('Há alterações ainda não salvas. Deseja descartá-las?')))return;modalDirty=false;editor.close();}
 editor.addEventListener('close',()=>{if(stale)void refresh().catch(reportRefreshError);B.synchronize?.();});dialog.addEventListener('close',()=>{if(detailReturn?.isConnected)detailReturn.focus({preventScroll:true});B.synchronize?.();});editor.addEventListener('input',()=>{modalDirty=true;});editor.addEventListener('change',()=>{modalDirty=true;});editor.addEventListener('cancel',event=>{if(saving){event.preventDefault();return;}if(modalDirty){event.preventDefault();void askConfirm('Há alterações ainda não salvas. Deseja descartá-las?').then(ok=>{if(ok){modalDirty=false;editor.close();}});}});
 dialog.addEventListener('cancel',event=>{if(saving)event.preventDefault();});
 editor.addEventListener('click',event=>{if(event.target.closest('[data-rel-editor-close]'))void closeEditor();const price=event.target.closest('[data-rel-linked-price]');if(price)chart?.editContract?.(price.dataset.relLinkedPrice);});
 dialog.addEventListener('click',event=>{if(event.target.closest('[data-rel-detail-close]')&&!saving)dialog.close();const tab=event.target.closest('[data-rel-detail-tab]');if(tab){
  const {focusAppointment,focusContract}=tab.dataset;
  navigateDetail(tab.dataset.relDetailTab);
  const contract=focusContract&&[...dialog.querySelectorAll('[data-contract-control]')].find(node=>node.dataset.contractControl===focusContract);
  if(contract){contract.scrollIntoView?.({block:'nearest'});contract.focus({preventScroll:true});}
  else if(focusAppointment)chart?.focusAppointment?.(focusAppointment);
  else dialog.querySelector('.rel-detail-tabs [aria-pressed=true]')?.focus({preventScroll:true});
 }});
 function invalidate(){stale=true;dataGeneration++;}
 async function refresh(){
  if(loading){if(stale)refreshQueued=true;return loading;}const token=dataGeneration;
  if(stageDrag||stageMoving)return data; loading=B.api('relationship-state').then(value=>{if(token!==dataGeneration){stale=true;refreshQueued=true;return value;}if(stageDrag||stageMoving||editor.open&&modalDirty&&!saving){stale=true;return value;}data=value;stale=false;if([WEEK,PATIENTS,BOARD,RULES,CLUBS].includes(active))paint();return value;}).catch(error=>{if([WEEK,PATIENTS,BOARD,RULES,CLUBS].includes(active)&&!editor.open){host.innerHTML=(active===WEEK||active===BOARD?B.relationshipNav?.(active)||'':'')+`<div class="rel-empty" role="alert"><h2>Não foi possível carregar o relacionamento.</h2><p>${esc(error.message)}</p><button type="button" class="btn secondary" data-rel-refresh>Tentar novamente</button></div>`;}throw error;}).finally(()=>{loading=null;if(refreshQueued){refreshQueued=false;if(!editor.open)void refresh().catch(reportRefreshError);}});return loading;
 }

 function display(view){active=view;query=queries.get(view)||'';for(const id of ['source-tabs','stats','records-section','backup-section','priority-dashboard','workflow-section','operations-section','recovery-section'])$(id)?.classList.add('hidden');host.classList.remove('hidden');$('new-record')?.classList.add('hidden');$('export')?.classList.add('hidden');document.querySelector('.view-switch')?.classList.add('hidden');$('page-title').textContent=[WEEK,BOARD].includes(view)?'Relacionamento':view===RULES?'Regras do CRM':view===CLUBS?'Planos de Recorrência':'Pacientes';$('breadcrumb').textContent=$('page-title').textContent;$('page-subtitle').textContent=[WEEK,BOARD].includes(view)?'Organize as fases do CRM e acompanhe contatos e campanhas.':view===RULES?'Cadências e critérios usados no acompanhamento.':view===CLUBS?'Glow 365 · Clube do Botox e Clube da Pele — contrato, vigência e cobrança do Asaas juntos por paciente.':'Encontre, consulte e cadastre fichas de pacientes.';}
 function paint(){
  host.classList.toggle('rel-board-view',active===BOARD);
  if(!data){host.innerHTML='<p class="rel-loading" role="status">Organizando seus contatos…</p>';return;}
  if(active===WEEK)paintWeek();else if(active===BOARD)paintBoard();else if(active===RULES)paintRules();else if(active===CLUBS)paintClubs();else paintPatients();
 }
 function paintRules(){host.innerHTML=`<details class="rel-detail-section routine-crm-guide"><summary>Como o CRM organiza os contatos</summary><p>Os fluxos seguem a data real de cada procedimento ou conversa. As etapas automáticas anteriores a ${fmt(data.planning_skip_before_on)} foram consideradas cumpridas apenas para organizar o planejamento, sem registrar mensagens como enviadas. A próxima etapa mantém a data original do fluxo. Datas escolhidas por você são mantidas.</p><p>Exemplo: Botox realizado em 20/08 tem D90 em 18/11. D1, D15 e D30 já passaram e não viram tarefas atrasadas na entrada do CRM. Os próximos prazos passam a ser acompanhados normalmente.</p><p>As regras seguem o acompanhamento definido para a clínica. Em cada ficha você pode escolher a categoria, editar a data de uma tarefa ou usar Retomar depois.</p><p>Interessados: D0, D1 (24 horas), D3 (72 horas) e D7, contando do primeiro envio confirmado ou da conversa anterior registrada. Orçamentos: D1, D3 e D7, contando da apresentação. Etapas futuras seguem a sequência; etapas anteriores à entrada são dispensadas.</p><p>Sem resposta após a sequência inicial, a paciente recebe reativação a cada 60 dias. No histórico antigo, o CRM encontra o próximo marco futuro. Depois de um envio confirmado, os 60 dias contam da tentativa real. Uma resposta registrada suspende essa sequência. Não tem interesse retira da reativação periódica; Não quer mais contato cancela todas as mensagens futuras.</p></details><section class="rel-detail-section"><h2>Acompanhamentos por procedimento</h2><div class="rel-rules-grid">${(data.procedure_catalog||[]).map(c=>{const cad=c.cadence,cadParts=[];if(cad?.posDias?.length)cadParts.push('mensagens pós-procedimento D'+cad.posDias.join(', D'));if(cad?.avisoVencimentoDias!=null)cadParts.push('aviso de vencimento D'+cad.avisoVencimentoDias);if(cad?.retornoDias!=null)cadParts.push('retorno D'+cad.retornoDias);if(cad?.novaSessaoDias!=null)cadParts.push('nova sessão D'+cad.novaSessaoDias);return `<article class="rel-task-card"><h3>${esc(c.label)}</h3><p>${c.step_purposes?.length?c.step_purposes.map(step=>'D'+step.offset_days+' · '+({assistencial:'Assistencial',acompanhamento:'Acompanhamento',manutencao:'Manutenção'}[step.purpose]||'Acompanhamento')).join(', '):c.days?.length?c.days.map(d=>'D'+d).join(', '):'Cadência definida manualmente'}${c.id==='botox'?' · D15 pode ser ajustado até D28':''}</p><p>Manutenção: ${cad?.novaSessaoDias!=null?'D'+cad.novaSessaoDias:c.maintenance_months?c.maintenance_months+' meses':c.maintenance_days?'D'+c.maintenance_days:'conforme avaliação'}${c.maintenance_purpose?' · Manutenção':''}</p>${cadParts.length?`<p class="rel-cadence-custom">Cadência personalizada: ${esc(cadParts.join(' · '))} — editada em Gestão · Procedimentos e precificação.</p>`:''}</article>`;}).join('')}</div><p class="rel-muted">Preenchimento e bioestimulador incluem o contato D365. Cada contato tem uma finalidade: assistencial (sintomas e recuperação), acompanhamento (evolução e satisfação), manutenção (necessidade de nova sessão), comercial ou relacionamento.</p></section><details class="rel-detail-section routine-crm-guide"><summary>Fases e acompanhamento clínico</summary><p>Relacionamento e Pacientes mostram a mesma fase de cada ficha. Use o filtro de fases para encontrar os contatos e acompanhar seus prazos.</p><p>A classificação automática prioriza: perdido, inativo, atrasado, ativo e interessado. A manutenção atingida gera atraso; mais de 90 dias sem retorno gera inatividade. A categoria considera a manutenção real; ela não cria atraso nas mensagens antigas. Cada procedimento mantém suas próprias tarefas e seu histórico.</p><p>Um atendimento ou sessão realizado depois de uma escolha antiga de inativa, atrasada ou interessada retoma a classificação automática. As preferências de não receber contato e os bloqueios de mensagens são mantidos.</p><p>Clube do Botox e Clube da Pele em Dia são selos da ficha. VIP é calculado pelos gastos realizados a partir de R$ 20.000, sem incluir orçamentos.</p><p>O envio é manual. Abrir o WhatsApp prepara a mensagem; somente Mensagem enviada registra o envio e organiza a próxima etapa.</p></details>`;}
 const ownerId=row=>row.owner_id||patient(row.person_id||row.id)?.owner_id||'';
 const ownerName=id=>(B.state?.().users||data?.users||[]).find(user=>user.id===id)?.name||data?.patients.find(p=>p.owner_id===id)?.owner_name||(id?'Responsável cadastrado':'Sem responsável');
 const ownerChoices=()=>[...new Set((data?.patients||[]).filter(p=>!p.archived).map(ownerId).filter(Boolean))].map(id=>[id,ownerName(id)]).sort((a,b)=>a[1].localeCompare(b[1],'pt-BR'));
 const contactStatus=t=>t.response||t.response_on?'responded':t.status==='sent'?'sent':t.status==='cancelled'?'cancelled':'pending';
 const contactStatusLabel=t=>({pending:'Pendente',sent:'Mensagem enviada',responded:'Resposta registrada',cancelled:'Cancelado'}[contactStatus(t)]);
 function filters(week=false){const owners=ownerChoices();return `<div class="rel-filters"><label class="rel-search"><span class="sr-only">Buscar pacientes e contatos</span><input id="rel-search" type="search" value="${esc(query)}" placeholder="${week?'Buscar paciente ou contato':'Buscar nome, telefone ou interesse'}" aria-label="${week?'Buscar paciente ou contato':'Buscar nome, telefone ou interesse'}" maxlength="200"></label>${!week?`<label><span class="sr-only">Situação da ficha</span><select id="rel-patient-status">${[['active','Em uso'],['archived','Arquivadas'],['all','Todas']].map(([value,label])=>`<option value="${value}" ${patientStatus===value?'selected':''}>${label}</option>`).join('')}</select></label>`:''}<label><span class="sr-only">Paciente ou lead</span><select id="rel-patient-type">${[['all','Pacientes e leads'],['patient','Só pacientes'],['lead','Só leads']].map(([value,label])=>`<option value="${value}" ${patientTypeFilter===value?'selected':''}>${label}</option>`).join('')}</select></label>${week?`<label><span class="sr-only">Situação do contato</span><select id="rel-task-status">${[['pending','Pendentes'],['sent','Enviados'],['responded','Responderam'],['cancelled','Cancelados'],['all','Todas']].map(([value,label])=>`<option value="${value}" ${taskStatusFilter===value?'selected':''}>${label}</option>`).join('')}</select></label><label><span class="sr-only">Prazo previsto</span><select id="rel-due-filter"><option value="priority" ${selectedGroup==='priority'?'selected':''}>Atrasados e hoje</option><option value="all" ${selectedGroup==='all'?'selected':''}>Todos os prazos</option>${GROUPS.map(([id,label])=>`<option value="${id}" ${selectedGroup===id?'selected':''}>${label}</option>`).join('')}</select></label>${owners.length?`<label><span class="sr-only">Responsável</span><select id="rel-owner-filter"><option value="">Equipe: todos</option><option value="unassigned" ${ownerFilter==='unassigned'?'selected':''}>Sem responsável</option>${owners.map(([id,name])=>`<option value="${esc(id)}" ${ownerFilter===id?'selected':''}>${esc(name)}</option>`).join('')}</select></label>`:''}`:''}<button type="button" class="btn secondary" data-rel-refresh>Atualizar</button></div>`;}
 function weekTasks(){
  return (data.tasks||[]).filter(t=>{
   const p=patient(t.person_id),owner=ownerId(t);
   return p&&!p.archived&&matchesPatientType(p)&&(!weekStage||p.crm_stage?.id===weekStage)
    &&(contactStatus(t)!=='pending'||t.can_message!==false)
    &&(matches(t)||matches(p))
    &&(!ownerFilter||(ownerFilter==='unassigned'?!owner:owner===ownerFilter));
  });
 }
 function weekStageRoster(people){
  if(!weekStage)return '';
  const pendingCounts=new Map();
  for(const t of data.tasks||[])if(contactStatus(t)==='pending'&&t.can_message!==false)
   pendingCounts.set(t.person_id,(pendingCounts.get(t.person_id)||0)+1);
  const rows=people.filter(p=>p.crm_stage?.id===weekStage&&matches(p))
   .sort((a,b)=>a.name.localeCompare(b.name,'pt-BR',{sensitivity:'base'}));
  return panelDetails(`Pacientes nesta fase (${rows.length})`,rows.length
   ?`<ul class="rel-stage-roster">${rows.map(p=>{
    const count=pendingCounts.get(p.id)||0;
    return `<li><button type="button" class="rel-name" data-rel-patient="${esc(p.id)}" data-rel-open-tab="relationship">${esc(p.name)}</button><small>${count?`${count} ${count===1?'contato pendente':'contatos pendentes'}`:'Sem contato pendente'}</small></li>`;
   }).join('')}</ul>`
   :'<p class="rel-muted">Nenhum paciente encontrado nesta fase.</p>');
 }
 function patientAlerts(p,tasks){
  const items=[],todayStr=today();
  if((data.tasks||[]).some(t=>t.person_id===p.id&&t.status==='sent'&&t.sent_on===todayStr)||p.last_contact_on===todayStr)items.push('Já contatada hoje');
  if((data.tasks||[]).some(t=>t.person_id===p.id&&t.status==='sent'&&!t.response))items.push('Aguardando resposta');
  if(p.next_appointment)items.push('Consulta agendada em '+fmt(p.next_appointment.scheduled_on||p.next_appointment.appointment_on));
  const resume=(p.cadences||[]).map(c=>c.manual_resume_on).filter(Boolean).sort().at(-1);
  if(resume&&resume>todayStr)items.push('Retomar só em '+fmt(resume));
  if(p.contact_preference==='do_not_contact')items.push('Não receber contato');
  else if(p.contact_preference==='no_interest')items.push('Negociações pausadas');
  if((data.tasks||[]).some(t=>t.person_id===p.id&&t.response==='clinical_complaint'))items.push('Queixa clínica — encaminhar para a Dra. Geane');
  const collision=tasks.find(t=>t.coincidence);
  if(collision)items.push(collision.collision_note||'Vários contatos no mesmo dia — confira antes de enviar.');
  return items.join(' · ');
 }
 function patientTaskGroup(p,tasks){
  const overdueCount=tasks.filter(t=>t.group==='overdue').length,alerts=patientAlerts(p,tasks);
  return `<section class="rel-patient-task-group" aria-label="Ações de ${esc(p.name)}"><header><button type="button" class="rel-name" data-rel-patient="${esc(p.id)}" data-rel-open-tab="relationship">${esc(p.name)}</button>${patientTypeBadge(p)}<span class="rel-group-count">${tasks.length} ${tasks.length===1?'ação pendente':'ações pendentes'}</span>${overdueCount?`<span class="rel-group-overdue">${overdueCount} ${overdueCount===1?'atrasada':'atrasadas'}</span>`:''}</header>${alerts?`<p class="rel-group-alerts">${esc(alerts)}</p>`:''}<div class="rel-task-list">${tasks.map(t=>taskCard(t,'list',p)).join('')}</div></section>`;
 }
 function groupedTaskList(rows){
  const byPatient=new Map();
  for(const row of rows){if(!byPatient.has(row.person_id))byPatient.set(row.person_id,[]);byPatient.get(row.person_id).push(row);}
  const groups=[...byPatient.entries()].map(([personId,tasks])=>({p:patient(personId),tasks})).filter(group=>group.p);
  groups.sort((a,b)=>{const aOverdue=a.tasks.some(t=>t.group==='overdue'),bOverdue=b.tasks.some(t=>t.group==='overdue');if(aOverdue!==bOverdue)return aOverdue?-1:1;const aDate=a.tasks.map(t=>t.scheduled_on||'9999').sort()[0],bDate=b.tasks.map(t=>t.scheduled_on||'9999').sort()[0];return aDate.localeCompare(bDate)||a.p.name.localeCompare(b.p.name,'pt-BR');});
  return groups.map(group=>patientTaskGroup(group.p,group.tasks)).join('');
 }
 function paintWeek(){
  const people=(data.patients||[]).filter(p=>!p.archived),tasks=weekTasks(),openTasks=tasks.filter(t=>contactStatus(t)==='pending');
  const filtered=tasks.filter(t=>(taskStatusFilter==='all'||contactStatus(t)===taskStatusFilter)&&(selectedGroup==='all'||t.group===selectedGroup||selectedGroup==='priority'&&['overdue','today'].includes(t.group)));
  const gridCell=weekGridCell&&!historical?data.week_grid?.rows.find(row=>row.id===weekGridCell.category)?.cells.find(cell=>cell.date===weekGridCell.date):null;
  const visible=gridCell?filtered.filter(t=>gridCell.task_ids.includes(t.id)):filtered;
  const historical=taskStatusFilter!=='pending',filterActive=Boolean(query||weekStage||ownerFilter||patientTypeFilter!=='all'||!['priority','all'].includes(selectedGroup)||historical),groups=historical?[['responded','Respostas registradas'],['sent','Mensagens enviadas'],['cancelled','Contatos cancelados'],['pending','Contatos pendentes']]:GROUPS;
  const priorityCount=openTasks.filter(t=>['overdue','today'].includes(t.group)).length;
  const priorities=[['priority','Atrasados e hoje',priorityCount],['all','Todos os contatos',openTasks.length]];
  const grouped=weekMode==='grouped'&&!historical;
  host.innerHTML=`<div id="rel-notice" class="rel-notice hidden" role="status"></div>${B.relationshipNav?.(WEEK)||''}
   <div class="routine-queue-tools"><div class="routine-segments" role="group" aria-label="Prazo dos contatos">${priorities.map(([id,label,count])=>`<button type="button" data-rel-group="${id}" aria-pressed="${selectedGroup===id&&!historical}">${label} <span>${count}</span></button>`).join('')}</div><details class="routine-filter-panel" data-rel-advanced ${weekAdvanced?'open':''}><summary>Filtros e visualização${filterActive?' · ativos':''}</summary>${filters(true)}${stageFilters(people,weekStage)}<div class="rel-view-options" role="group" aria-label="Visualização dos contatos"><button type="button" class="btn secondary" data-rel-week-mode="list" aria-pressed="${weekMode==='list'}">Lista</button><button type="button" class="btn secondary" data-rel-week-mode="cards" aria-pressed="${weekMode==='cards'}">Cartões</button><button type="button" class="btn secondary" data-rel-week-mode="grouped" aria-pressed="${weekMode==='grouped'}">Por paciente</button></div>${filterActive?'<button type="button" class="rel-link rel-reset" data-rel-reset-filters>Limpar filtros</button>':''}</details></div>${weekGridSection()}${weekStageRoster(people)}<div id="rel-task-groups">${grouped?`<section class="rel-task-group grouped" aria-label="Contatos agrupados por paciente">${visible.length?groupedTaskList(visible):`<p class="rel-empty">${filterActive?'Nenhum contato corresponde aos filtros. Use Limpar filtros para ver todas as pendências.':'Nenhum contato atrasado ou previsto para este período.'}</p>`}</section>`:groups.map(([id,label])=>{
   const rows=visible.filter(row=>historical?contactStatus(row)===id:row.group===id).sort((a,b)=>String(historical?(b.response_on||b.sent_on||b.scheduled_on||''):(a.scheduled_on||'9999')).localeCompare(String(historical?(a.response_on||a.sent_on||a.scheduled_on||''):(b.scheduled_on||'9999')))||String(a.patient_name).localeCompare(String(b.patient_name),'pt-BR')),limit=shown.get(id)||12;if(!rows.length)return '';
   return `<section class="rel-task-group ${id}" aria-labelledby="rel-group-${id}"><header><h2 id="rel-group-${id}">${label}<span>${rows.length}</span></h2>${id==='undated'?'<p>Escolha a data conforme o combinado com a paciente.</p>':''}</header><div class="${weekMode==='list'?'rel-task-list':'rel-task-grid'}">${rows.slice(0,limit).map(row=>taskCard(row,weekMode)).join('')}</div>${rows.length>limit?`<button type="button" class="btn secondary rel-show-more" data-rel-more="${id}">Ver mais ${rows.length-limit} contatos</button>`:''}</section>`;
  }).join('')||`<p class="rel-empty">${filterActive?'Nenhum contato corresponde aos filtros. Use Limpar filtros para ver todas as pendências.':'Nenhum contato atrasado ou previsto para este período.'}</p>`}</div>`;
 }
 function taskCard(t,mode='cards',p=patient(t.person_id)){
  const busy=pending.has(t.id),future=t.can_send_now===false||t.due_now===false&&t.scheduled_at&&Date.parse(t.scheduled_at)>Date.now(),state=contactStatus(t),isPending=state==='pending',canRespond=state!=='cancelled'&&p?.contact_preference!=='do_not_contact'&&p?.category_id!=='lost',canSchedule=canRespond&&t.kind!=='procedure',compact=mode==='list',owner=ownerId(t),responseLabel={scheduled:'Agendou',interested:'Continua interessado',wait:'Pediu para aguardar',no_interest:'Não tem interesse',do_not_contact:'Não quer mais contato',no_response:'Sem resposta',satisfied:'Está satisfeita',clinical_complaint:'Queixa clínica'}[t.response],disabled=busy?'disabled':'';
  const extras=`${isPending?`<button type="button" class="rel-link" data-rel-sent="${esc(t.id)}" ${busy||t.can_message===false?'disabled':''}>Mensagem enviada</button>`:''}${canSchedule?`<button type="button" class="rel-link" data-rel-schedule-task="${esc(t.id)}" ${disabled}>Agendou</button>`:''}${isPending?`<button type="button" class="rel-link" data-rel-edit-task="${esc(t.id)}" ${disabled}>Ajustar contato</button><button type="button" class="rel-link" data-rel-later="${esc(t.id)}" ${disabled}>Retomar depois</button>`:''}<button type="button" class="rel-link" data-rel-note-task="${esc(t.id)}" ${disabled}>Adicionar anotação</button>${p?.contact_preference!=='do_not_contact'&&p?.category_id!=='lost'?`<button type="button" class="rel-link" data-rel-plan-task="${esc(t.id)}" ${disabled}>Planejar próximo contato</button>`:''}<button type="button" class="rel-link" data-rel-patient="${esc(t.person_id)}" data-rel-open-tab="relationship">Abrir ficha</button>`;
  return `<article class="rel-task-card ${compact?'compact':''}" data-rel-task="${esc(t.id)}"><div class="rel-task-main"><div class="rel-task-person"><button type="button" class="rel-name" data-rel-patient="${esc(t.person_id)}" data-rel-open-tab="relationship">${esc(t.patient_name)}</button>${stageBadge(p)}${badges(p||t)?`<div class="rel-seals" aria-label="Selos da paciente">${badges(p||t)}</div>`:''}</div><h3>${esc(t.reason||'Contato de relacionamento')}</h3><p class="rel-task-context">${esc(t.procedure_name||'Relacionamento')} · ${esc(t.step_label||t.step_key||'Próximo contato')}${t.purpose?` · ${esc(t.purpose.label||t.purpose)}`:''}${owner?' · '+esc(ownerName(owner)):''}</p>${t.response==='clinical_complaint'?'<p class="rel-clinical-alert" role="alert">Queixa clínica — encaminhar para a Dra. Geane.</p>':''}${t.coincidence?`<p class="rel-collision">${esc(t.collision_note||'Confira os outros contatos desta paciente antes de enviar.')}</p>`:''}${t.response_notes?panelDetails('Observações do resultado',`<p class="rel-preserved-notes rel-task-context">${esc(t.response_notes)}</p>`):''}</div><div class="rel-task-timing"><span class="rel-task-state routine-status ${state}" data-tone="${isPending?(t.group==='overdue'?'danger':'warning'):state==='cancelled'?'neutral':'success'}">${esc(responseLabel||contactStatusLabel(t))}</span>${isPending?`<button type="button" class="rel-task-date" data-rel-edit-task="${esc(t.id)}">${B.icon('clock')}${fmt(t.scheduled_on)}${t.scheduled_at?` · ${new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'}).format(new Date(t.scheduled_at))}`:''} <span class="rel-edit-label">Editar</span>${B.icon('down')}</button>`:`<span class="rel-task-date">${fmt(t.response_on||t.sent_on||t.scheduled_on)}</span>`}${future&&isPending?'<small>Envio no horário previsto</small>':''}</div><div class="rel-task-actions">${isPending?`<button type="button" class="btn primary" data-rel-message="${esc(t.id)}" ${disabled}>${B.icon('chat')}WhatsApp</button>`:''}${canRespond?`<button type="button" class="btn secondary" data-rel-answer="${esc(t.id)}" ${disabled}>Registrar resultado</button>`:''}<details class="rel-task-menu"><summary>Mais ações</summary><div>${extras}${isPending?`<button type="button" class="rel-link rel-danger rel-task-remove" data-rel-cancel-task="${esc(t.id)}" ${disabled}>Cancelar contato</button>`:''}</div></details></div></article>`;
 }
 function canMoveStage(p){return Boolean(!p.archived&&p.record_id&&Number.isInteger(p.stage_version)&&(!B.canWrite||B.canWrite()));}
 function stageBadge(p,s=p?.crm_stage){
  return s?`<span class="rel-crm-stage rel-stage-${esc(s.id)}" title="${esc(s.reason)}">${esc(s.label)}</span>`:'';
 }
 function stageFilters(eligible,selectedStage){
  const stages=data.stages??[];
  return `<div class="rel-category-grid rel-stage-filters" role="group" aria-label="Fases do CRM">
   ${[{id:'',label:'Todas'},...stages].map(s=>`<button type="button" class="rel-category-filter ${s.id?`rel-stage-${esc(s.id)} `:''}${selectedStage===s.id?'selected':''}" data-rel-stage-filter="${esc(s.id)}" aria-pressed="${selectedStage===s.id}"><span>${esc(s.label)}</span><strong>${s.id?eligible.filter(p=>p.crm_stage?.id===s.id).length:eligible.length}</strong></button>`).join('')}
  </div>`;
 }
 function patientSearch(placeholder){return `<label class="rel-search"><span class="sr-only">Buscar pacientes</span><input id="rel-search" type="search" value="${esc(query)}" placeholder="${placeholder}" aria-label="${placeholder}" maxlength="200"></label>`;}
 const byName=(a,b)=>a.name.localeCompare(b.name,'pt-BR',{sensitivity:'base'});
 function weekGridSection(){
  const grid=data.week_grid;
  if(!grid||!grid.rows?.length)return '';
  const selected=weekGridCell?grid.rows.find(row=>row.id===weekGridCell.category):null;
  return `<section class="rel-week-grid" aria-label="Relacionamento da semana"><div class="rel-section-title"><h2>Relacionamento da semana</h2><span>${fmt(grid.week_start)} a ${fmt(grid.week_end)}</span></div><p class="rel-muted">Planejamento da semana por categoria e dia. Toque em um número para ver a lista da categoria naquele dia.</p><div class="rel-week-grid-scroll"><table><thead><tr><th scope="col">Categoria</th>${grid.days.map(day=>`<th scope="col">${esc(day.label)}</th>`).join('')}<th scope="col">Total</th></tr></thead><tbody>${grid.rows.map(row=>`<tr><th scope="row">${esc(row.label)}</th>${row.cells.map(cell=>`<td>${cell.count?`<button type="button" class="rel-week-cell" data-rel-week-cell="${esc(row.id+':'+cell.date)}" aria-pressed="${weekGridCell?.category===row.id&&weekGridCell?.date===cell.date}">${cell.count}</button>`:'<span class="rel-week-zero">0</span>'}</td>`).join('')}<td><strong>${row.total}</strong></td></tr>`).join('')}</tbody><tfoot><tr><th scope="row">Total</th>${grid.totals.map(total=>`<td><strong>${total}</strong></td>`).join('')}<td><strong>${grid.total}</strong></td></tr></tfoot></table></div>${weekGridCell&&selected?`<p class="rel-week-grid-filter">Mostrando: ${esc(selected.label)} · ${fmt(weekGridCell.date)} <button type="button" class="btn secondary" data-rel-week-cell-clear>Limpar filtro da grade</button></p>`:''}</section>`;
 }
 function clubRenewalLabel(membership){
  const end=membership.endOn;if(!end)return 'Vigência a confirmar';
  const days=Math.round((Date.parse(end+'T12:00:00Z')-Date.parse(today()+'T12:00:00Z'))/86400000);
  if(days<0)return 'Vigência encerrada';
  if(days<=45)return days===0?'Renovação pendente · vence hoje':days===1?'Renovação pendente · vence amanhã':`Renovação pendente · ${days} dias restantes`;
  return `Ativo · ${days} dias restantes`;
 }
 // Planos de Recorrência têm tela própria ("Planos de Recorrência" no
 // menu), separada de Pacientes e de Gestão — decisão da Geane em
 // 2026-12-09. Na ficha da paciente fica só a marcação de que ela tem
 // clube (o selo no cabeçalho), sem a seção inteira.
 function loadClubFinance(){if(clubFinance||clubFinanceLoading)return;clubFinanceLoading=B.api('finance-state').then(value=>{clubFinance=value;}).catch(()=>{clubFinance={installments:[]};}).finally(()=>{clubFinanceLoading=null;if(active===CLUBS)paintClubs();});}
 function clubBilling(p,m){
  // A cobrança do clube vem dos parcelamentos registrados no sistema (a
  // clínica cobra pelo Asaas). O sistema ainda não guarda ID nem link do
  // Asaas — não inventar um. O Clube do Botox tem duas variantes no
  // catálogo ("Clube 2x", "Clube 3x" e "Clube Full Face" — exibidos como
  // "2 aplicações", "3 aplicações" e "Full face"); o id antigo
  // "club-botox" continua aceito para parcelamentos vinculados antes da
  // divisão em planos.
  if(!clubFinance)return '<p>Cobrança (Asaas): carregando…</p>';
  const catalogIds=m.kind==='botox'?['club-botox','club-botox-2x','club-botox-3x','club-botox-fullface']:m.kind==='skin'?['club-skin']:String(m.id||'').startsWith('club:')?[String(m.id).slice(5)]:[];
  const rows=(clubFinance.installments||[]).filter(row=>row.data?.personId===p.id&&((catalogIds.length&&catalogIds.includes(row.data?.context?.id))||(row.data?.contextSnapshot?.catalogType==='annual-club'&&row.data?.contextSnapshot?.clubKind===m.kind)));
  if(!rows.length)return '<p>Cobrança (Asaas): sem parcelamento registrado no sistema.</p>';
  return rows.map(row=>{const paid=row.paidCount??0,total=row.installments??0;const next=row.nextDueOn?`próxima em ${fmt(row.nextDueOn)} (${esc(row.nextLabel||'')})`:row.status==='paid'?'quitado':'sem próxima cobrança';return `<p>Cobrança (Asaas): ${money(row.total)} · ${paid} de ${total} pagas · ${next}</p>`;}).join('');
 }
 function clubCardLines(m,p){
  // Sem datas, a vigência aparecia duas vezes ("Vigência: a confirmar a
  // a confirmar" + "Vigência a confirmar"). Mostra uma vez só.
  const vigencia=!m.startOn&&!m.endOn?'Vigência a confirmar':`Vigência: ${m.startOn?fmt(m.startOn):'a confirmar'} a ${m.endOn?fmt(m.endOn):'a confirmar'}`;
  const renewal=clubRenewalLabel(m),parts=[];
  if(renewal!=='Vigência a confirmar')parts.push(renewal);
  if(m.automatic)parts.push('Automático pelo contrato');
  if(m.manual)parts.push('Registro manual');
  const progress=sessionProgressText(m.sessionsDone,m.sessionsTotal);
  return `<p>${vigencia}</p>${m.planLabel&&m.planLabel!==m.name?`<p>Plano: <strong>${esc(m.planLabel)}</strong></p>`:''}${progress?`<p class="rel-club-progress"><strong>${esc(progress)}</strong><progress class="rel-session-progress" value="${m.sessionsDone}" max="${m.sessionsTotal}" aria-label="${esc(progress)}"></progress></p>`:''}${parts.length?`<p>${esc(parts.join(' · '))}</p>`:''}<p>Contrato: ${m.entryId?'vinculado à contratação':'sem contrato vinculado'}</p>${clubBilling(p,m)}`;
 }
 function paintClubs(){
  loadClubFinance();
  const members=(data.patients||[]).filter(p=>!p.archived&&(p.club_memberships||[]).length);
  const groups=new Map();
  for(const p of members)for(const m of p.club_memberships){if(!groups.has(m.kind))groups.set(m.kind,[]);groups.get(m.kind).push({p,m});}
  const order=['botox','skin'];
  const sorted=[...groups.entries()].sort(([a],[b])=>((order.indexOf(a)<0?99:order.indexOf(a))-(order.indexOf(b)<0?99:order.indexOf(b)))||String(a).localeCompare(String(b)));
  host.innerHTML=`<div id="rel-notice" class="rel-notice hidden" role="status"></div>
  <section class="rel-detail-section"><h2>Glow 365 · Clube do Botox</h2><p>Glow 365 e Clube do Botox são o mesmo clube, com os planos 2 aplicações, 3 aplicações e Full face. Por paciente, ficam juntos o contrato, o vencimento e a cobrança do Asaas. O Clube da Pele continua separado, logo abaixo.</p><p class="rel-muted">A cobrança mostrada é a registrada no sistema (parcelamentos e recebimentos); o sistema ainda não guarda o link nem o status direto do Asaas. Benefícios, descontos e brindes ainda não têm controle no sistema — a Geane precisa definir o que cada clube oferece.</p></section>
  ${sorted.map(([kind,rows])=>`<section class="rel-detail-section"><div class="rel-section-title"><h3>${esc(kind==='botox'?'Glow 365 · Clube do Botox':(rows[0].m.name||rows[0].m.label||kind))}</h3><span>${rows.length} ${rows.length===1?'membro':'membros'}</span></div><div class="rel-club-list">${rows.sort((a,b)=>a.p.name.localeCompare(b.p.name,'pt-BR')).map(({p,m})=>`<article class="rel-club-card"><div><button type="button" class="rel-name" data-rel-patient="${esc(p.id)}" data-rel-open-tab="clubs">${esc(p.name)}</button>${clubCardLines(m,p)}</div><button type="button" class="btn secondary" data-rel-patient="${esc(p.id)}" data-rel-open-tab="clubs">Abrir ficha</button></article>`).join('')}</div></section>`).join('')||'<p class="rel-empty">Nenhum membro de clube encontrado.</p>'}`;
 }
 function paintPatients(){
  const rows=(data.patients??[]).filter(p=>(patientStatus==='all'||Boolean(p.archived)===(patientStatus==='archived'))&&matchesPatientType(p)&&(!patientStage||patientDisplayStatus(p)?.id===patientStage)&&matches(p)).sort(byName);
  host.innerHTML=`<div id="rel-notice" class="rel-notice hidden" role="status"></div>
   <div class="rel-patient-toolbar"><div class="rel-patient-tools"><div class="rel-filters">${patientSearch('Buscar nome ou telefone')}
   <label><span class="sr-only">Situação da ficha</span><select id="rel-patient-status">${[['active','Em uso'],['archived','Arquivadas'],['all','Todas as fichas']].map(([id,label])=>`<option value="${id}" ${patientStatus===id?'selected':''}>${label}</option>`).join('')}</select></label>
   <label><span class="sr-only">Paciente ou lead</span><select id="rel-patient-type">${[['all','Pacientes e leads'],['patient','Só pacientes'],['lead','Só leads']].map(([id,label])=>`<option value="${id}" ${patientTypeFilter===id?'selected':''}>${label}</option>`).join('')}</select></label>
   <label><span class="sr-only">Status da paciente</span><select id="rel-patient-stage"><option value="">Todos os status</option>${[...(data.stages??[]),{id:"inactive",label:"Inativo"}].map(s=>`<option value="${esc(s.id)}" ${patientStage===s.id?'selected':''}>${esc(s.label)}</option>`).join('')}</select></label></div>
   ${B.canWrite?.()===false?'':`<button type="button" class="btn primary" data-rel-new-patient>${B.icon('plus')}Nova paciente</button>`}</div><div class="rel-list-head"><span>${rows.length} ${rows.length===1?'ficha':'fichas'} · ordem alfabética</span></div></div>
   <div class="rel-patient-list">${rows.length?'<div class="routine-patient-columns" aria-hidden="true"><span>Paciente</span><span>Status</span><span>Ações</span></div>':''}${rows.map(patientRow).join('')||'<p class="rel-empty">Nenhuma ficha encontrada. Ajuste a busca ou os filtros.</p>'}</div>`;
 }
 function paintBoard(){
  const previous=host.querySelector('.rel-crm-board');
  boardScroll=previous?.scrollLeft??boardScroll;
  const laneScroll=new Map(Array.from(previous?.querySelectorAll('.rel-crm-column')||[],lane=>[
   lane.dataset.relStageColumn,lane.querySelector('.rel-crm-cards').scrollTop
  ]));
  const rows=(data.patients??[]).filter(p=>!p.archived&&matches(p)&&(boardScope==='all'||p.next_task&&(boardScope==='pending'||['overdue','today'].includes(p.next_task.group))))
   .sort((a,b)=>String(a.next_task?.scheduled_on||'9999').localeCompare(String(b.next_task?.scheduled_on||'9999'))||byName(a,b));
  $('page-subtitle').textContent='Acompanhe contatos e organize as fases do CRM.';
  host.innerHTML=`<div id="rel-notice" class="rel-notice hidden" role="status"></div>${B.relationshipNav?.(BOARD)||''}
   <div class="rel-board-toolbar">
    <label class="rel-board-search"><span class="sr-only">Buscar pacientes</span>${B.icon('search')}<input id="rel-search" type="search" value="${esc(query)}" placeholder="Buscar nome, telefone ou interesse" aria-label="Buscar nome, telefone ou interesse" maxlength="200"></label>
    <label class="rel-board-scope"><span class="sr-only">Próximo contato</span><select id="rel-board-scope">${[['all','Todos os contatos'],['priority','Atrasados e hoje'],['pending','Com contato pendente']].map(([id,label])=>`<option value="${id}" ${boardScope===id?'selected':''}>${label}</option>`).join('')}</select></label>
    <div class="rel-board-navigation" role="group" aria-label="Navegar pelas fases">
     <button type="button" data-rel-board-scroll="-1" aria-controls="rel-crm-board" aria-label="Fases anteriores">${B.icon('left')}</button>
     <button type="button" data-rel-board-scroll="1" aria-controls="rel-crm-board" aria-label="Próximas fases">${B.icon('right')}</button>
    </div>
   </div>
   ${stageBoard(rows)}
   <input class="rel-board-scrollbar" type="range" min="0" max="0" value="0" aria-label="Rolar o quadro entre as fases" aria-controls="rel-crm-board">`;
  const board=host.querySelector('.rel-crm-board');
  board.scrollLeft=boardScroll;
  for(const lane of board.querySelectorAll('.rel-crm-column')){
   const cards=lane.querySelector('.rel-crm-cards');
   cards.scrollTop=laneScroll.get(lane.dataset.relStageColumn)||0;
  }
  board.addEventListener('scroll',syncBoardArrows,{passive:true});
  syncBoardArrows();
 }
 function syncBoardArrows(){
  const board=host.querySelector('.rel-crm-board');
  if(!board)return;
  const scrollbar=host.querySelector('.rel-board-scrollbar');
  const max=board.scrollWidth-board.clientWidth;
  scrollbar.max=max;
  scrollbar.value=Math.round(board.scrollLeft);
  scrollbar.hidden=max<3;
  host.querySelector('[data-rel-board-scroll="-1"]').disabled=board.scrollLeft<=2;
  host.querySelector('[data-rel-board-scroll="1"]').disabled=board.scrollLeft>=max-2;
 }
 window.addEventListener('resize',syncBoardArrows);
 function patientRow(p){
  // Grade Clínica: avatar com as iniciais + "procedimento · última
  // visita" em cinza, como o protótipo. Sem procedimento nem visita,
  // mostra o telefone para a linha não ficar vazia.
  const G=globalThis.GeaneAgendaGrade;
  const lastProc=(p.procedures||[]).filter(item=>item.status!=='cancelled'&&item.performed_on).sort((a,b)=>String(b.performed_on).localeCompare(String(a.performed_on)))[0];
  const lastVisit=p.last_activity_on;
  const sub=lastProc?(lastProc.procedure_name||'Procedimento')+(lastVisit?' · última visita '+fmt(lastVisit):''):(lastVisit?'Última visita '+fmt(lastVisit):(p.phone||'Sem telefone'));
  const initials=G?G.initials(p.name):(p.name||'?').slice(0,2).toUpperCase();
  return `<article class="rel-patient-card routine-patient-row" data-rel-person="${esc(p.id)}"><div class="grade-patient-cell"><span class="grade-patient-avatar" aria-hidden="true">${esc(initials)}</span><div><button type="button" class="rel-name" data-rel-patient="${esc(p.id)}">${esc(p.name)}</button><small>${esc(sub)}${p.archived?' · Arquivada':''}</small></div></div><div>${stageBadge(p,patientDisplayStatus(p))}${patientTypeBadge(p)}</div><button type="button" class="btn secondary" data-rel-patient="${esc(p.id)}" aria-label="Abrir ficha de ${esc(p.name)}">Abrir ficha</button></article>`;
 }
 function stageBoard(rows){
  return `<p id="rel-board-help" class="sr-only">Use as setas para navegar entre as fases. Arraste pelo ícone ou use Mover para no menu de ações do cartão.</p>
   <div id="rel-crm-board" class="rel-patient-board rel-crm-board" tabindex="0" aria-label="Kanban com as fases do CRM" aria-describedby="rel-board-help">
   ${(data.stages??[]).map(s=>{
    const patients=rows.filter(p=>p.crm_stage?.id===s.id);
    return `<section class="rel-patient-column rel-crm-column rel-stage-${esc(s.id)}" data-rel-stage-column="${esc(s.id)}" aria-label="${esc(s.label)}">
     <header class="rel-board-lane-head"><h2 title="${esc(s.label)}"><span>${esc(s.label)}</span></h2><span class="rel-board-count">${patients.length}</span></header>
     ${s.action?`<p class="rel-board-lane-hint">${esc(s.action)}</p>`:''}
     <div class="rel-crm-cards" ${patients.length?'tabindex="0" role="region" aria-label="Cartões em '+esc(s.label)+'"':''}>${patients.map(boardCard).join('')||'<p class="rel-group-empty">Sem pendências aqui.</p>'}</div>
    </section>`;
   }).join('')}</div>`;
 }
 const boardDate=new Intl.DateTimeFormat('pt-BR',{day:'numeric',month:'short',timeZone:'UTC'});
 function shortBoardDate(value){
  const date=new Date(String(value||'').slice(0,10)+'T12:00:00Z');
  if(!Number.isFinite(+date))return '';
  const parts=boardDate.formatToParts(date);
  return parts.find(part=>part.type==='day').value+' '+parts.find(part=>part.type==='month').value.replace('.','');
 }
 function boardCard(p){
  const move=canMoveStage(p),next=p.next_task;
  const visit=p.crm_stage?.id==='scheduled'?p.next_appointment:null;
  const visitDate=visit?.scheduled_on||visit?.appointment_on;
  const visitTime=(visit?.scheduled_time||'').slice(0,5).replace(':','h');
  const canContact=next?.id&&next.can_message!==false;
  const context=visit?.procedure_name||next?.reason||next?.step_label||p.interest||'Sem contato pendente';
  const nextLabel=visitDate?'Agendamento:':next?'Próxima ação:':'';
  const nextDate=shortBoardDate(next?.scheduled_on);
  const deadline=next?.group==='overdue'?'Atrasado':next?.group==='today'?'Hoje':nextDate||'Sem prazo';
  const tone=next?.group==='overdue'?'late':next?.group==='today'?'today':nextDate?'upcoming':'neutral';
  const controls=move?`<label class="rel-crm-move">Mover para<select data-rel-stage-move="${esc(p.id)}" aria-label="Mover ${esc(p.name)} para outra fase" ${stageMoving?'disabled':''}>
   ${(data.stages??[]).map(s=>`<option value="${esc(s.id)}" ${p.crm_stage?.id===s.id?'selected':''}>${esc(s.label)}</option>`).join('')}</select></label>`:'';
  const open=`data-rel-patient="${esc(p.id)}" data-rel-open-tab="relationship"`;
  const menuId='rel-board-actions-'+esc(p.id);
  return `<article class="rel-patient-card board rel-board-card" data-rel-person="${esc(p.id)}">
   <header class="rel-board-card-head">
    ${move?`<button type="button" class="rel-crm-grip" data-rel-stage-grip="${esc(p.id)}" aria-label="Mover cartão de ${esc(p.name)}" title="Arraste para mudar de fase">${B.icon('grip')}</button>`:''}
    <button type="button" class="rel-name" data-rel-patient="${esc(p.id)}" title="${esc(p.name)}">${esc(p.name)}</button>
    <button type="button" class="rel-board-more" data-rel-board-menu aria-controls="${menuId}" aria-expanded="false" aria-label="Ações de ${esc(p.name)}">${B.icon('more')}</button>
   </header>
   <p class="rel-board-context" title="${esc(context)}">${nextLabel?`<span class="rel-board-next-label">${nextLabel}</span> `:''}${esc(context)}</p>
   <div class="rel-board-card-foot">
    <div class="rel-board-statuses">
     ${visitDate?`<time class="rel-board-badge neutral" datetime="${esc(visitDate)}">${esc(shortBoardDate(visitDate)+(visitTime?' · '+visitTime:''))}</time>
      ${visit.status==='confirmed'?'<span class="rel-board-badge today">Confirmado</span>':''}`:
      next?`<span class="rel-board-badge ${tone}" title="${esc(fmt(next.scheduled_on))}">${esc(deadline)}</span>`:''}
    </div>
    ${visitDate?`<button type="button" class="rel-board-action" ${open}>Abrir ficha</button>`:
     canContact?`<button type="button" class="rel-board-action" data-rel-message="${esc(next.id)}">${B.icon('whatsapp')}WhatsApp</button>`:''}
   </div>
   <div id="${menuId}" class="rel-board-menu" popover aria-label="Ações do cartão">
    <button type="button" ${open}>Abrir ficha</button>
    ${visitDate&&canContact?`<button type="button" data-rel-message="${esc(next.id)}">WhatsApp</button>`:''}
    ${canContact?`<button type="button" data-rel-answer="${esc(next.id)}">Registrar resultado</button>`:''}
    ${controls}
    ${panelDetails('Contato e detalhes da paciente',`<p>${esc(p.phone||'Telefone não informado')}</p>${p.interest?`<p>Interesse: ${esc(p.interest)}</p>`:''}${next?`<p>${esc(context)} · ${esc(fmt(next.scheduled_on))}</p>`:''}${p.crm_stage?`<p>Fase: ${esc(p.crm_stage.label)}. ${esc(p.crm_stage.reason)}</p>`:''}<p>Situação do contato: ${esc(p.contact_status?.label||'Sem ação pendente')}</p>${(p.tags||[]).length?`<p>Etiquetas: ${esc(p.tags.map(tag=>tag.label).join(', '))}</p>`:''}${badges(p)}`)}
   </div></article>`;
 }
 function toggleBoardMenu(trigger){
  const menu=$(trigger.getAttribute('aria-controls'));
  if(menu.matches(':popover-open')){menu.hidePopover();return;}
  menu.showPopover({source:trigger});
  positionBoardMenu(menu,trigger);
  menu.querySelector('button')?.focus({preventScroll:true});
 }
 function positionBoardMenu(menu,trigger){
  const anchor=trigger.getBoundingClientRect(),rect=menu.getBoundingClientRect(),gutter=8;
  const below=anchor.bottom+4,above=anchor.top-rect.height-4;
  menu.style.left=Math.max(gutter,Math.min(anchor.right-rect.width,document.documentElement.clientWidth-rect.width-gutter))+'px';
  menu.style.top=Math.max(gutter,below+rect.height+gutter<=innerHeight?below:above)+'px';
 }
 host.addEventListener('toggle',event=>{
  if(event.target.tagName==='DETAILS'){
   const menu=event.target.closest('.rel-board-menu:popover-open');
   if(menu)positionBoardMenu(menu,menu.closest('.rel-board-card').querySelector('[data-rel-board-menu]'));
   return;
  }
  if(!event.target.classList.contains('rel-board-menu'))return;
  const trigger=event.target.closest('.rel-board-card')?.querySelector('[data-rel-board-menu]');
  trigger?.setAttribute('aria-expanded',String(event.target.matches(':popover-open')));
 },true);
 function closeBoardMenuOnScroll(event){
  const menu=host.querySelector('.rel-board-menu:popover-open');
  if(menu&&!(event.target instanceof Node&&menu.contains(event.target)))menu.hidePopover();
 }
 window.addEventListener('scroll',closeBoardMenuOnScroll,{capture:true,passive:true});
 window.addEventListener('resize',closeBoardMenuOnScroll);
 async function moveStage(id,stageId,fromMenu=false){
  const p=patient(id),stage=data?.stages?.find(s=>s.id===stageId);
  if(stageMoving||!p||!stage||!canMoveStage(p)||p.crm_stage?.id===stageId)return;
  stageMoving=true;
  const card=host.querySelector(`[data-rel-person="${p.id}"]`);
  card?.setAttribute('aria-busy','true');
  host.querySelectorAll('[data-rel-stage-move]').forEach(control=>{control.disabled=true;});
  try{
   const saved=await B.api('workflow-stage',{recordId:p.record_id,personVersion:p.stage_version,stage:stage.label});
   const current=patient(id);
   if(current){
    current.crm_stage={...stage,reason:'Fase escolhida no quadro pela equipe.',manual:true};
    current.stage_version=saved.person_version;
   }
   stageMoving=false;
   if(active===BOARD){
    paintBoard();
    if(fromMenu)host.querySelector(`[data-rel-person="${id}"] [data-rel-board-menu]`)?.focus();
   }
   notice(`Paciente movida para ${stage.label}.`);
  }catch(error){
   const select=card?.querySelector('[data-rel-stage-move]');
   if(select)select.value=p.crm_stage?.id??'';
   notice(error.message,true);
  }finally{
   stageMoving=false;
   card?.removeAttribute('aria-busy');
   host.querySelectorAll('[data-rel-stage-move]').forEach(control=>{control.disabled=false;});
   B.synchronize?.();
  }
 }
 function updateStageDrag(){
  const drag=stageDrag;
  if(!drag?.ghost)return;
  drag.ghost.style.transform=`translate(${drag.x+14}px,${drag.y+14}px)`;
  const bounds=drag.board.getBoundingClientRect();
  if(drag.y>=bounds.top&&drag.y<=bounds.bottom){
   if(drag.x>bounds.right-44&&drag.x<=bounds.right)drag.board.scrollLeft+=12;
   if(drag.x<bounds.left+44&&drag.x>=bounds.left)drag.board.scrollLeft-=12;
  }
  const column=document.elementFromPoint(drag.x,drag.y)?.closest('[data-rel-stage-column]');
  if(column!==drag.column){
   drag.column?.classList.remove('drop-ready');
   drag.column=column;
   column?.classList.add('drop-ready');
  }
  drag.frame=requestAnimationFrame(updateStageDrag);
 }
 function finishStageDrag(event,drop){
  const drag=stageDrag;
  if(!drag||event&&event.pointerId!==drag.pointerId)return;
  const column=drop&&drag.ghost?document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-rel-stage-column]'):null;
  stageDrag=null;
  cancelAnimationFrame(drag.frame);
  drag.column?.classList.remove('drop-ready');
  drag.card.classList.remove('dragging');
  drag.ghost?.remove();
  if(drag.handle.hasPointerCapture(drag.pointerId))drag.handle.releasePointerCapture(drag.pointerId);
  if(column&&drag.board.contains(column))void moveStage(drag.id,column.dataset.relStageColumn);
  else B.synchronize?.();
 }
 host.addEventListener('pointerdown',event=>{
  const handle=event.target.closest('[data-rel-stage-grip]');
  if(!handle||stageMoving||stageDrag||event.button!==0)return;
  const p=patient(handle.dataset.relStageGrip);
  if(!p||!canMoveStage(p))return;
  stageDrag={id:p.id,name:p.name,handle,pointerId:event.pointerId,card:handle.closest('[data-rel-person]'),
    board:handle.closest('.rel-crm-board'),startX:event.clientX,startY:event.clientY};
  handle.setPointerCapture(event.pointerId);
 });
 host.addEventListener('pointermove',event=>{
  const drag=stageDrag;
  if(!drag||drag.pointerId!==event.pointerId)return;
  drag.x=event.clientX;drag.y=event.clientY;
  if(drag.ghost||Math.hypot(drag.x-drag.startX,drag.y-drag.startY)<6)return;
  drag.ghost=document.createElement('div');
  drag.ghost.className='rel-crm-drag-ghost';
  drag.ghost.textContent=drag.name;
  drag.ghost.setAttribute('aria-hidden','true');
  document.body.append(drag.ghost);
  drag.card.classList.add('dragging');
  updateStageDrag();
 });
 host.addEventListener('pointerup',event=>finishStageDrag(event,true));
 host.addEventListener('pointercancel',event=>finishStageDrag(event,false));
 host.addEventListener('lostpointercapture',event=>finishStageDrag(event,false));
 async function openPatient(id,tab='summary'){
  if(!dialog.open)detailReturn=document.activeElement;
  const token=++generation;dialog.innerHTML='<p class="rel-loading">Carregando ficha atualizada…</p>';if(!dialog.open)dialog.showModal();
  try{const result=await B.api('relationship-patient&id='+encodeURIComponent(id));await chart?.load(result.patient.id);if(token!==generation||!dialog.open)return false;detail=result;const [realTab,realSection]=detailLocations[tab]||[tab,null];detailTab=realTab;detailSection=realSection||null;if(tab!=='edit'){editArea='registration';editReturn='summary';}detailPanels.clear();dialog.dataset.patientId=result.patient.id;paintDetail();return true;}catch(error){if(token!==generation||!dialog.open)return false;dialog.innerHTML=`<header><h2 id="relationship-dialog-title">Ficha da paciente</h2><button class="btn secondary chart-page-back" data-rel-detail-close aria-label="Voltar para pacientes">Voltar</button></header><p class="rel-empty" role="alert">${esc(error.message)}</p>`;return false;}
 }
 function paintDetail(){
  if(!detail)return;const p=detail.patient;
  dialog.dataset.chartSection=detailTab;
  if(dialog.dataset.patientId===p.id)for(const panel of dialog.querySelectorAll('[data-detail-section]'))detailPanels.set(panel.dataset.detailSection,panel.open);
 // A ficha segue o fluxo da Geane, nesta ordem: Dados pessoais → Ficha de
 // anamnese → Avaliação e plano de tratamento → Aprovou o plano →
 // Pagamento → Execução do plano e assinatura de termos e contratos.
 // "Resumo" continua como visão geral de abertura e "Relacionamento"
 // fecha a ficha. Nada foi removido: cada painel antigo mora numa das
 // etapas — os orçamentos ficam em "Aprovou o plano" e as anotações do
 // tratamento já estão dentro de "Avaliação e plano de tratamento".
  const rich=chart?.ready(),tabs=[['summary','Resumo'],['personal','Dados pessoais'],['anamnesis','Ficha de anamnese'],['planning','Avaliação e plano de tratamento'],['approval','Aprovou o plano'],['financial','Pagamento'],['execution','Execução do plano e assinatura de termos e contratos'],['relationship','Relacionamento']];
  const content={
   summary:()=>(rich?chart.summary():'')+summaryPanel(),
   edit:()=>editWorkspace(),
   personal:()=>personalPanel(),
   anamnesis:()=>anamnesisPanel(),
   planning:()=>rich?chart.planning():'<p class="rel-notice">Atualize a ficha para carregar o plano de tratamento.</p>',
   approval:()=>rich?detailPanel('quotes','Planos apresentados e aprovação',approvalPanel(),true)+detailPanel('proposals','Orçamentos e propostas',chart.proposals?.()||chart.budgets(),true):detailPanel('quotes','Planos apresentados e aprovação',approvalPanel(),true),
   financial:()=> (rich?detailPanel('contracts','Contratos e sessões',chart.contracts(),true)+detailPanel('payments','Outros parcelamentos e vínculos',chart.payments()):'')+detailPanel('receipts','Totais da ficha e entradas no caixa',(rich?chart.financialSummary():'')+financialPanel()),
   execution:()=>rich?detailPanel('appointments','Agenda e retornos',chart.appointments(),true)+detailPanel('procedures','Procedimentos',chart.careHistory(),true)+importedOffersPanel('care')+detailPanel('documents','Arquivos da paciente',chart.documents(),true):importedOffersPanel('care')+proceduresPanel(),
   relationship:()=>relationshipPanel()+importedOffersPanel('relationship'),
  }[detailTab]?.()||'';
  dialog.innerHTML=`<header class="rel-detail-heading"><div><div class="routine-chart-title"><h2 id="relationship-dialog-title">${esc(p.name)}</h2>${p.crm_stage&&!manualStatus(p)&&p.category_id!=='inactive'?`<div class="rel-crm-phase-heading"><span>Fase do CRM</span>${stageBadge(p)}</div>`:''}${patientTypeBadge(p)}</div><div class="chart-heading-context"><p>${esc(p.phone||'Telefone não informado')}</p><div class="rel-seals">${detailTab==='edit'?'':classificationControl(p)+badges(p)}</div>${rich&&detailTab!=='edit'?chart.header():''}</div></div><div class="chart-heading-actions">${detailTab==='edit'?'<button type="button" class="btn primary" data-rel-finish-edit>Concluir edição</button>':!p.archived&&B.canWrite?.()!==false?'<button type="button" class="btn primary" data-rel-edit-chart>Editar ficha</button>':''}<button type="button" class="btn secondary chart-page-back" data-rel-detail-close aria-label="Voltar para pacientes">${B.icon('arrow')}Voltar</button></div></header>${yearTotalsStrip()}${p.archived?'<div class="rel-notice" role="status"><strong>Ficha arquivada.</strong> O histórico está preservado. Restaure a ficha para incluí-la novamente entre as pacientes em uso. <button type="button" class="btn secondary" data-rel-restore-patient>Restaurar ficha</button> '+(B.canWrite?.()!==false?'<button type="button" class="rel-link chart-danger" data-rel-delete-patient>Excluir definitivamente</button>':'')+'</div>':''}${rich?chart.quickActions(detailTab):''}<div class="rel-detail-tabs" ${detailTab==='edit'?'hidden':''} role="group" aria-label="Seções da ficha">${tabs.map(([id,label])=>`<button type="button" data-rel-detail-tab="${id}" class="${detailTab===id?'active':''}" aria-pressed="${detailTab===id}">${label}</button>`).join('')}</div><div class="rel-detail-body">${chart?.error()?`<p class="rel-notice error">${esc(chart.error())}</p>`:''}${content}</div>`;if(p.archived)dialog.querySelector('[data-chart-action="archive-patient"]')?.remove();layoutPatientHeading();if(detailSection){const panel=dialog.querySelector('[data-detail-section="'+detailSection+'"]');panel?.scrollIntoView?.({block:'start'});detailSection=null;}
 }
 function layoutPatientHeading(){const context=dialog.querySelector('.chart-heading-context'),body=dialog.querySelector('.rel-detail-body'),heading=dialog.querySelector('.rel-detail-heading>div');if(!context||!body||!heading)return;const short=matchMedia('(max-height:600px)').matches;context.classList.toggle('in-page-body',short);if(short&&context.parentElement!==body)body.prepend(context);else if(!short&&context.parentElement!==heading)heading.append(context);}
  function yearTotalsStrip(){
  if(!detail)return '';
  const year=today().slice(0,4);
  const items=(detail.financial?.items||[]).filter(row=>!row.archived&&String(row.data?.date||'').startsWith(year));
  const contracted=items.reduce((sum,row)=>sum+Number(row.sale??row.data?.sale??0),0);
  const received=(detail.financial?.receipts||[]).filter(row=>row.receivedOn&&String(row.receivedOn).startsWith(year)).reduce((sum,row)=>sum+Number(row.net||0),0);
  const open=(detail.quotes||[]).filter(q=>['open','presented','pending'].includes(q.status));
  const openTotal=open.reduce((sum,q)=>sum+Number(q.amount||0),0);
  return `<dl class="rel-year-totals"><div><dt>Contratado em ${year}</dt><dd>${money(contracted)}</dd></div><div><dt>Recebido em ${year}</dt><dd>${money(received)}</dd></div><div><dt>Orçamentos em aberto</dt><dd>${open.length?money(openTotal)+' · '+open.length:'Nenhum'}</dd></div></dl>`;
 }
 function summaryPanel(){const p=detail.patient,next=(detail.tasks||[]).find(t=>t.status==='pending'&&t.can_message!==false);return `<details class="routine-chart-relationship"><summary>Relacionamento</summary><div class="routine-chart-relationship-body"><div><p>${esc(p.crm_stage?.label||'Paciente')} · ${p.last_activity_on?'Última atividade: '+fmt(p.last_activity_on)+' · '+esc(p.last_activity?.label||'Registro na ficha'):'Sem atividade registrada'}${ownerId(p)?' · '+esc(ownerName(ownerId(p))):''}</p><p>${next?'Próximo: '+esc(next.reason||next.step_label||'Contato')+' · '+fmt(next.scheduled_on):'Nenhum contato pendente.'}</p></div><button type="button" class="btn secondary" data-rel-detail-tab="relationship">Abrir relacionamento</button></div></details>`;}
 function importedOffersPanel(section){
  const offers=detail?.importedOffers||[];
  const labels={interest:'Interesse registrado',quote:'Orçamento citado',scheduled:'Agendamento citado',
   performed:'Realização informada',membership:'Clube informado',reference:'Citado na planilha'};
  const cards=offers.map((offer,index)=>{
   const commercial=['interest','quote'].includes(offer.status);
   if(section==='relationship'&&!commercial||section==='care'&&(commercial||offer.procedureId))return '';
   const canPlan=commercial&&!detail.patient.archived&&detail.patient.contact_preference==='allowed'&&detail.patient.crm_stage?.id!=='lost';
   const action=(name,label)=>`<button type="button" class="rel-link" data-rel-imported-offer="${index}" data-rel-imported-action="${name}">${label}</button>`;
   const linked=offer.procedureId?`<button type="button" class="rel-link" data-rel-procedure="${esc(offer.procedureId)}">Abrir atendimento</button>`:'';
   return `<div class="rel-imported-offer" data-catalog-id="${esc(offer.catalogId||offer.procedureKey)}">
    <span>${esc(labels[offer.status]||labels.reference)}${offer.date?' · '+fmt(offer.date):''}</span>
    <strong>${esc(offer.name)}</strong>
    <small>${offer.categoryOnly?'Categoria de acompanhamento':'Item do catálogo da clínica'}</small>
    ${linked}${canPlan?action('contact','Planejar contato'):''}
    ${commercial&&offer.catalogId&&chart?.ready()&&!detail.patient.archived?action('proposal','Abrir novo orçamento'):''}
   </div>`;
  }).filter(Boolean).join('');
  if(!cards)return '';
  return `<section class="rel-detail-section rel-imported-offers"><div class="rel-section-title"><h3>Procedimentos e clubes da importação</h3></div>
   <p class="rel-muted">A identificação segue o contexto da planilha. As anotações originais continuam no histórico.</p>
   <div class="rel-relationship-facts">${cards}</div>
  </section>`;
 }
 // Etapa 1 do fluxo da ficha: dados pessoais — telefone, endereço e de
 // onde surgiu (origem). O cadastro não tem campo de endereço: mostra
 // "não informado" sem inventar, com botão para editar o cadastro.
 function personalPanel(){
  const p=detail.patient,intake=p.intake||{},identity=chart?.identityData?.()||{};
  const facts=[['Telefone',p.phone||'Não informado'],['Endereço','Não informado'],['Origem do contato',intake.origin||'Não informada'],['Cidade',intake.city||'Não informada'],['E-mail',intake.email||'Não informado'],['Canal preferido',intake.contactChannel||'Não informado'],['Melhor horário para contato',intake.contactTime||'Não informado'],['CPF',identity.cpf||'Não informado']];
  const cards=facts.map(([label,value])=>`<div><span>${label}</span><strong>${esc(value)}</strong></div>`).join('');
  return `<section class="rel-detail-section"><div class="rel-section-title"><h3>Dados pessoais</h3><button type="button" class="rel-link" data-rel-edit-patient>Editar cadastro</button></div><div class="rel-relationship-facts">${cards}</div><p class="rel-muted">O endereço ainda não tem campo no cadastro — por isso aparece como não informado. Edite o cadastro para completar os dados.</p></section>`;
 }
 // Etapa 2 do fluxo da ficha: ficha de anamnese — as respostas da
 // anamnese registradas no sistema (interesses e anotações clínicas).
 function anamnesisPanel(){
  const p=detail.patient;
  const interest=p.interest?`<div class="rel-intake-interest"><h4>Procedimentos de interesse</h4><p class="rel-preserved-notes">${esc(p.interest)}</p></div>`:'';
  const notes=`<section class="rel-detail-section"><div class="rel-section-title"><h3>Anotações da paciente</h3><button type="button" class="rel-link" data-rel-edit-patient>Editar anotações anteriores</button></div>${panelDetails('Ler anotações registradas',globalThis.GeanePatientNotes?.render(p.notes,esc)||`<p class="rel-preserved-notes">${esc(p.notes||'Nenhuma anotação registrada.')}</p>`)}</section>`;
  if(!p.interest&&!p.notes)return `<section class="rel-detail-section"><div class="rel-section-title"><h3>Ficha de anamnese</h3></div><p class="rel-muted">Ficha de anamnese ainda não preenchida. Registre os interesses e as anotações da paciente no atendimento.</p></section>`;
  return `<section class="rel-detail-section"><div class="rel-section-title"><h3>Ficha de anamnese</h3><button type="button" class="rel-link" data-rel-edit-patient>Editar cadastro</button></div>${interest||'<p class="rel-muted">Nenhum procedimento de interesse registrado.</p>'}</section>`+notes;
 }
 function relationshipPanel(){const p=detail.patient,rows=(detail.tasks||[]).filter(t=>t.status==='pending'&&t.can_message!==false),lastSent=(detail.tasks||[]).filter(t=>t.status==='sent').sort((a,b)=>String(b.sent_at||b.sent_on||'').localeCompare(String(a.sent_at||a.sent_on||'')))[0],complaint=(detail.tasks||[]).filter(t=>t.response==='clinical_complaint').sort((a,b)=>String(b.response_on||'').localeCompare(String(a.response_on||'')))[0],preferences={allowed:'Pode receber contato',no_interest:'Negociações pausadas no cadastro',do_not_contact:'Não quer mais contato'},timeline=(detail.history||[]).filter(event=>event.kind==='legacy'||event.kind==='profile'||event.kind==='start'||String(event.kind).startsWith('task:'));
  return `<section class="rel-detail-section rel-relationship-overview"><div class="rel-section-title"><div><h3>Relacionamento com a paciente</h3><p>${esc(p.crm_stage?.reason||'Fase conforme o histórico registrado.')}</p></div><button type="button" class="btn secondary" data-rel-profile>Classificação clínica e selos</button></div>${complaint?`<p class="rel-clinical-alert" role="alert">Queixa clínica registrada em ${fmt(complaint.response_on)} — encaminhar para a Dra. Geane.${complaint.response_notes?` ${esc(complaint.response_notes)}`:''}</p>`:''}<div class="rel-relationship-facts"><div><span>Tipo</span><strong>${esc(patientTypeLabel(p))}</strong><small>${esc(p.patient_type?.reason||'')}</small></div><div><span>Preferência de contato</span><strong>${esc(p.special_offer_only?'Sem resposta · só condição especial':preferences[p.contact_preference]||preferences.allowed)}</strong><button type="button" class="rel-link" data-rel-preference>Atualizar preferência</button></div><div><span>Última atividade</span><strong>${p.last_activity_on?fmt(p.last_activity_on):'Sem registro'}</strong><small>${esc(p.last_activity?.label||'Conforme o histórico')}</small><small>Contato confirmado: ${p.last_contact_on?fmt(p.last_contact_on):'Sem registro'}</small></div><div><span>Situação do contato</span><strong>${esc(p.contact_status?.label||'Sem ação pendente')}</strong><small>A fase do CRM não muda por aqui.</small></div><div><span>Etiquetas</span><strong>${(p.tags||[]).map(tag=>esc(tag.label)).join(' · ')||'Nenhuma etiqueta'}</strong><small>Parceira, Noiva e Paciente modelo ainda não têm campo no sistema.</small></div><div><span>Responsável</span><strong>${esc(ownerName(ownerId(p)))}</strong><small>${p.crm_stage?.manual?'Fase escolhida pela equipe':'Fase automática'}</small></div></div>${p.special_offer_only?'<p class="rel-notice">Sem resposta após várias tentativas. Não entra em cadências automáticas. Planeje apenas uma condição especial escolhida pela equipe.</p>':p.contact_preference==='no_interest'?'<p class="rel-notice">Negociações pausadas no cadastro. Fora da reativação periódica; campanhas específicas continuam possíveis.</p>':''}${!p.special_offer_only&&(p.category_id==='lost'||p.contact_preference==='do_not_contact')?'<p class="rel-notice">Novas mensagens estão interrompidas. Atualize a preferência somente quando houver autorização da paciente.</p>':''}<div class="rel-detail-actions">${p.special_offer_only?'<button type="button" class="btn secondary" data-rel-campaign>Planejar condição especial</button>':p.category_id!=='lost'&&p.contact_preference!=='do_not_contact'?'<button type="button" class="btn primary" data-rel-plan>Planejar contato</button><button type="button" class="btn secondary" data-rel-campaign>Campanha específica</button>':''}<button type="button" class="btn secondary" data-rel-note>Adicionar anotação</button><button type="button" class="rel-link" data-rel-edit-patient>Editar dados</button></div></section><section class="rel-detail-section"><div class="rel-section-title"><h3>Próximos contatos <span class="rel-inline-count">${rows.length}</span></h3></div><div class="rel-task-list">${rows.map(t=>taskCard(t,'list',p)).join('')||'<p class="rel-muted">Nenhum contato pendente.</p>'}</div>${lastSent?`<div class="rel-last-sent"><p>Última mensagem enviada: ${fmt(lastSent.sent_on||lastSent.sent_at)} · ${esc(lastSent.step_label||lastSent.step_key||'Contato')}</p><button type="button" class="btn secondary" data-rel-answer="${esc(lastSent.id)}">Registrar resposta à última mensagem</button></div>`:''}</section>${detailPanel('history','Histórico completo · '+(detail.history||[]).length,historyPanel())}`;
 }
 function appendNoteEditor(){const p=detail?.patient,record=(detail?.records||[]).find(r=>r.id===p?.record_id||r.id===p?.primary_record_id)||(detail?.records||[]).find(r=>!r.merged_into);if(!p||!record)return B.toast('Atualize a ficha antes de adicionar uma anotação.');if(modal('Adicionar anotação',`<form id="rel-note-form"><p><strong>${esc(p.name)}</strong></p>${field('Nova anotação *','<textarea name="note" rows="5" maxlength="5000" required placeholder="Registre o combinado, uma preferência ou um detalhe para o próximo atendimento."></textarea>')}<p class="rel-muted">A anotação será acrescentada à ficha com a data de hoje.</p><details><summary>Anotações já registradas</summary><p class="rel-preserved-notes">${esc(record.cells?.[3]||'Nenhuma anotação anterior.')}</p></details><div class="rel-form-actions"><button class="btn primary">Salvar anotação</button></div></form>`)===false)return;const form=$('rel-note-form');form.elements.note.focus();form.onsubmit=async event=>{event.preventDefault();const note=form.elements.note.value.trim();if(!note){form.elements.note.setCustomValidity('Escreva a anotação antes de salvar.');form.reportValidity();return;}if(saving)return;const cells=[...(record.cells||[])];cells[3]=[cells[3],fmt(today())+' — '+note].filter(Boolean).join('\n\n');setWorking(true);$('rel-editor-error').textContent='';try{await B.api('update',{id:record.id,version:record.version,personVersion:record.person_version,cells,archived:record.archived});await B.load();await refresh();detail=await B.api('relationship-patient&id='+encodeURIComponent(p.id));paintDetail();modalDirty=false;editor.close();notice('Anotação acrescentada à ficha.');}catch(error){$('rel-editor-error').textContent=error.message;}finally{setWorking(false);B.synchronize?.();}};form.elements.note.addEventListener('input',()=>form.elements.note.setCustomValidity(''));}
 function cancelTaskEditor(t){if(modal('Cancelar este contato',`<form id="rel-cancel-task-form"><p><strong>${esc(t.patient_name||detail?.patient?.name||'Paciente')}</strong></p><p>${esc(t.reason||t.procedure_name||'Contato de relacionamento')} · ${fmt(t.scheduled_on)}</p>${field('Motivo do cancelamento *','<textarea name="notes" rows="3" maxlength="5000" required placeholder="Ex.: contato duplicado ou ação que deixou de ser necessária."></textarea>')}<p class="rel-muted">Esta tarefa será cancelada. Os procedimentos, os demais contatos e o histórico permanecem disponíveis.</p><div class="rel-form-actions"><button class="btn primary">Confirmar cancelamento</button></div></form>`)===false)return;const form=$('rel-cancel-task-form');form.onsubmit=event=>{event.preventDefault();const notes=form.elements.notes.value.trim();if(!notes){form.elements.notes.setCustomValidity('Informe o motivo do cancelamento.');form.reportValidity();return;}submit(form,'relationship-task',{id:t.id,version:t.version,action:'cancel',notes,requestId:crypto.randomUUID()},'Contato cancelado. Motivo preservado no histórico.');};form.elements.notes.addEventListener('input',()=>form.elements.notes.setCustomValidity(''));}
 function proceduresPanel(){return `<div class="rel-section-title"><h3>Procedimentos realizados</h3><button type="button" class="btn primary" data-rel-procedure>${B.icon('plus')}Registrar procedimento</button></div><p class="rel-muted">Cada procedimento mantém sua própria cadência. Registrar aqui não envia mensagens.</p>${(detail.procedures||[]).map(proc=>`<article class="rel-detail-section ${proc.status==='cancelled'?'cancelled':''}"><div class="rel-section-title"><h3>${esc(proc.procedure_name||data.procedure_catalog?.find(c=>c.id===proc.procedure_key)?.label||proc.procedure_key)}</h3><button type="button" class="rel-link" data-rel-procedure="${esc(proc.id)}">Editar</button></div><p>Realizado em ${fmt(proc.performed_on)}</p><p>Manutenção: ${proc.computed_maintenance_on||proc.maintenance_on?fmt(proc.computed_maintenance_on||proc.maintenance_on):'Conforme avaliação'}</p>${proc.amount!=null?`<p>Valor realizado: ${money(proc.amount)}</p>`:''}${proc.financeReceipt?`<p>Recebimento no financeiro: ${esc(proc.financeReceipt.data.paymentMethod||'')} · ${esc({advance:'Antecipado · crédito total no dia seguinte',monthly:'Sem antecipar · parcelas mensais',immediate:'À vista'}[proc.financeReceipt.data.receiptPlan?.mode]||'Lançamento vinculado')}</p>`:''}${proc.notes?panelDetails('Descrição clínica',`<p class="rel-preserved-notes">${esc(proc.notes)}</p>`):''}${proc.status==='cancelled'?'<small>Registro cancelado. Histórico preservado.</small>':''}</article>`).join('')||'<div class="rel-empty">Ainda não há procedimentos cadastrados. Interesses anotados anteriormente não são considerados procedimentos realizados.</div>'}`;}
 // Etapa 4 do fluxo da ficha: a aprovação do plano como status. O status
 // vem da negociação/orçamento apresentado: fechado = aprovou; agendou =
 // aprovou e agendou; em negociação = aguardando; sem interesse = não
 // aprovou. Nada é presumido: sem plano apresentado, a etapa fica vazia.
 function approvalPanel(){
  const quotes=detail.quotes||[];
  const approval=q=>({closed:'Aprovou o plano',scheduled:'Aprovou o plano · agendou',open:'Aguardando aprovação',lost:'Não aprovou o plano'}[q.status]||'Aguardando aprovação');
  return `<div class="rel-section-title"><h3>Planos apresentados</h3><button type="button" class="btn primary" data-rel-quote>${B.icon('plus')}Nova negociação</button></div>${quotes.map(q=>`<article class="rel-detail-section"><div class="rel-section-title"><h3>${esc(q.procedure_name)}</h3><button type="button" class="rel-link" data-rel-quote="${esc(q.id)}">Editar</button></div><p>${money(q.amount)} · Apresentado em ${fmt(q.presented_on)}</p><p><strong>${esc(approval(q))}</strong></p>${q.notes?panelDetails('Observações do orçamento',`<p class="rel-preserved-notes">${esc(q.notes)}</p>`):''}</article>`).join('')||'<p class="rel-empty">Nenhum plano apresentado ainda. Quando um orçamento for apresentado, a aprovação da paciente aparece aqui.</p>'}`;
 }
 function financialPanel(){const financial=detail.financial||{},summary=financial.summary||{},items=financial.items||[],receipts=financial.receipts||[];return `<section class="rel-detail-section"><h3>Caixa e vendas lançadas</h3><p class="rel-muted">Os valores abaixo correspondem às receitas vinculadas. Pagamentos informados no parcelamento só entram no caixa quando há confirmação financeira.</p><div class="rel-financial-summary">${[['Vendas vinculadas',summary.sales],['Líquido recebido',summary.netReceived],['Líquido a receber',summary.netPending]].map(([label,value])=>`<p><span>${label}</span><strong>${money(value)}</strong></p>`).join('')}</div>${panelDetails('Valores brutos e taxas',`<p>Bruto registrado: <strong>${money(summary.gross)}</strong></p><p>Taxas descontadas: <strong>${money(summary.feesReceived)}</strong></p><p>A venda é contada uma vez. Pagamentos e parcelas atualizam o caixa conforme a data real de recebimento.</p>`)}</section><section class="rel-detail-section"><h3>Lançamentos vinculados</h3>${items.map(row=>`<article class="rel-financial-item"><strong>${esc(row.data?.procedure||row.data?.patient||'Receita')}</strong><p>${fmt(row.data?.date)} · ${money(row.data?.sale)}${row.archived?' · Arquivado':''}</p>${panelDetails('Condições do lançamento',`<p>${esc(row.data?.paymentMethod||'Forma não informada')}</p><p>${esc(row.receiptModeLabel||row.computed?.receiptModeLabel||'Lançamento registrado')}</p>`)}</article>`).join('')||'<p class="rel-muted">Nenhum lançamento financeiro vinculado a esta paciente.</p>'}</section><section class="rel-detail-section"><h3>Recebimentos</h3>${receipts.map(row=>`<article class="rel-financial-item"><strong>${money(row.net)} · ${row.receivedOn?'Recebido':'A receber'}</strong><p>Previsto ${fmt(row.dueOn)}${row.receivedOn?' · Confirmado '+fmt(row.receivedOn):''}</p>${panelDetails('Detalhes do recebimento',`<p>${esc(row.receiptModeLabel||'')} · ${row.number}ª entrada</p>`)}</article>`).join('')||'<p class="rel-muted">Nenhuma confirmação de recebimento vinculada.</p>'}</section><p class="rel-muted">Lançamentos históricos sem vínculo continuam disponíveis no Financeiro. Para vinculá-los, escolha a paciente no lançamento.</p>`;}
 function historyPanel(){
  const future=(detail.tasks||[]).filter(t=>t.status==='pending').sort((a,b)=>String(a.scheduled_on||'9999').localeCompare(String(b.scheduled_on||'9999')));
  const futureHtml=future.length?`<section class="rel-history-future"><h4>Próximos contatos programados</h4>${future.map(t=>`<article><time>${fmt(t.scheduled_on)}</time><h4>${esc(t.reason||t.procedure_name||'Contato')}</h4><p>${esc(t.procedure_name||'Relacionamento')} · ${esc(t.step_label||t.step_key||'')}${t.purpose?` · ${esc(t.purpose.label||t.purpose)}`:''}</p></article>`).join('')}</section>`:'';
  const past=(detail.history||[]).map(event=>`<article><time>${fmt(event.sent_on||event.occurred_at||event.created_at)}</time><h4>${esc(chart?.historyTitle(event)||event.title||event.kind||'Registro do relacionamento')}</h4>${event.type?`<p>Tipo: ${esc({interested:'Interessado',quote:'Orçamento',procedure:'Pós-procedimento',reactivation:'Reativação',manual:'Contato manual'}[event.type]||event.type)}</p>`:''}${event.procedure_name||event.step_key?`<p>${esc(event.procedure_name||'Relacionamento')} · ${esc(event.step_key||'')}</p>`:''}${event.outcome?`<p>Resultado: ${esc({scheduled:'Agendou',interested:'Continua interessado',wait:'Pediu para aguardar',no_interest:'Não tem interesse',do_not_contact:'Não quer mais contato',no_response:'Sem resposta',satisfied:'Está satisfeita',clinical_complaint:'Queixa clínica'}[event.outcome]||event.outcome)}</p>`:''}${event.description||event.notes?panelDetails('Ver detalhes deste registro',`<p class="rel-preserved-notes">${esc(event.description||event.notes)}</p>`):''}${event.next_scheduled_on?`<p>Próxima data: ${fmt(event.next_scheduled_on)}</p>`:''}</article>`).join('');
  return `<div class="rel-history">${futureHtml}${past||'<p class="rel-muted">Os contatos e alterações registrados aparecerão aqui.</p>'}</div>`;}
 async function saved(action,body,text){
  const result=await B.api(action,body);await B.load();await refresh();
  if(detail&&dialog.open){detail=await B.api('relationship-patient&id='+encodeURIComponent(detail.patient.id));await chart?.load(detail.patient.id);paintDetail();}
  notice(text);return result;
 }
 async function submit(form,action,body,text){if(saving)return;setWorking(true);$('rel-editor-error').textContent='';try{await saved(action,body,text);modalDirty=false;editor.close();}catch(error){$('rel-editor-error').textContent=error.message;}finally{setWorking(false);B.synchronize?.();}}
 function deletePatientEditor(){
  const p=detail?.patient,personVersion=p?.stage_version??detail?.records?.[0]?.person_version;
  if(!p||!Number.isInteger(personVersion))return B.toast('Atualize a ficha antes de excluir.');
  if(modal('Excluir definitivamente',`<form id="rel-delete-patient-form">
   <p>Excluir a ficha de <strong>${esc(p.name)}</strong>?</p>
   <p class="rel-notice">Isso apaga a ficha, a agenda, os documentos e os lançamentos vinculados. Os valores deixam de entrar no caixa e nos relatórios. A exclusão é definitiva.</p>
   ${field('Chave de exclusão','<input type="password" name="key" autocomplete="off" spellcheck="false" maxlength="80" required>')}
   <div class="rel-form-actions"><button type="submit" class="btn secondary chart-danger">Excluir ficha e lançamentos</button></div>
  </form>`)===false)return;
  const form=$('rel-delete-patient-form');
  form.onsubmit=async event=>{
   event.preventDefault();
   if(saving||!form.reportValidity())return;
   const body={personId:p.id,personVersion,key:form.elements.key.value};
   $('rel-editor-error').textContent='';
   setWorking(true);
   try{
    await B.api('relationship-delete-patient',body);
   }catch(error){
    $('rel-editor-error').textContent=error.message;
    setWorking(false);
    return;
   }
   form.reset();
   modalDirty=false;
   detail=null;
   editor.close();
   dialog.close();
   setWorking(false);
   B.toast('Ficha e lançamentos vinculados excluídos.');
   try{await B.load();await refresh();}catch{B.synchronize?.();}
  };
 }
 function restorePatientEditor(){
  const p=detail?.patient,records=(detail?.records||[]).filter(row=>!row.merged_into),record=records.find(row=>row.id===p?.record_id||row.id===p?.primary_record_id)||records[0];if(!p?.archived||!record)return B.toast('Atualize a ficha antes de restaurar.');
  if(modal('Restaurar ficha',`<form id="rel-restore-patient-form"><p><strong>${esc(p.name)}</strong></p><p>A ficha voltará a aparecer entre as pacientes em uso. Os dados, as anotações, a classificação e as preferências de contato serão mantidos.</p><p class="rel-muted">Outros registros históricos arquivados continuam preservados.</p><div class="rel-form-actions"><button class="btn primary">Restaurar ficha</button></div></form>`)===false)return;
  const form=$('rel-restore-patient-form');form.onsubmit=event=>{event.preventDefault();submit(form,'update',{id:record.id,version:record.version,personVersion:record.person_version,cells:[...(record.cells||[])],archived:false},'Ficha restaurada. Histórico preservado.');};
 }
 function profileEditor(){const p=detail.patient,profile=p.relationship_profile||p,storedCategory=p.category_override??profile.category_override??null,manual=classificationManual(p),initialSpent=(p.recorded_total_spent??profile.total_spent)==null?'':String(p.total_spent??p.recorded_total_spent??profile.total_spent),automaticClubs=p.club_memberships?.filter(item=>item.automatic)||[],initial={categoryOverride:storedCategory,clubBotox:Boolean(profile.club_botox),clubSkin:Boolean(profile.club_skin),contactPreference:p.special_offer_only?'special_offer_only':p.contact_preference||'allowed'},selected=p.category?.manual_override_superseded?'':storedCategory||'';let categoryChanged=false;
  if(modal('Classificação, categoria e selos',`<form id="rel-profile-form"><div class="rel-classification-current"><strong>Classificação atual: ${esc(p.category?.label||'Paciente')}</strong><span>${manual?'Escolha manual da equipe':'Classificação automática pelo histórico'}</span><p>${esc(p.category?.reason||'Classificação conforme os atendimentos e retornos registrados.')}</p>${p.category?.manual_override_superseded?'<p>A escolha manual anterior foi atualizada porque houve um atendimento mais recente.</p>':''}</div>${field('Classificação da paciente',`<select name="category" aria-describedby="rel-classification-help"><option value="" ${selected===''?'selected':''}>Automática — acompanhar o histórico</option>${data.categories.map(c=>`<option value="${c.id}" ${selected===c.id?'selected':''}>${esc(c.label)} — manual</option>`).join('')}</select>`)}<p id="rel-classification-help" class="rel-muted" role="status"></p><fieldset class="rel-checks"><legend>Selos</legend><label><input type="checkbox" name="clubBotox" ${initial.clubBotox||automaticClubs.some(item=>item.kind==='botox')?'checked':''} ${automaticClubs.some(item=>item.kind==='botox')?'disabled data-auto-club':''}>Membro Clube do Botox</label><label><input type="checkbox" name="clubSkin" ${initial.clubSkin||automaticClubs.some(item=>item.kind==='skin')?'checked':''} ${automaticClubs.some(item=>item.kind==='skin')?'disabled data-auto-club':''}>Membro Clube da Pele em Dia</label>${p.club_botox?'<button type="button" class="btn secondary" data-chart-botox-club>Configurar plano do Clube do Botox</button>':''}${automaticClubs.length?`<p>Selos automáticos pelo clube vigente: ${automaticClubs.map(item=>esc(item.name)).join(', ')}. A vigência é atualizada pelo cadastro do clube.</p>`:''}<p>VIP é automático a partir de R$ 20.000 gastos de fato. Orçamentos não contam.</p></fieldset>${field('Total conhecido já gasto na clínica (R$)',`<input type="number" name="totalSpent" min="0" step="0.01" value="${esc(initialSpent)}">`,'Informe o total conhecido, incluindo os procedimentos já cadastrados. O sistema evita contar esse valor duas vezes.')}<details><summary>Preferência de contato</summary>${field('Contato permitido',`<select name="contactPreference"><option value="allowed" ${initial.contactPreference==='allowed'?'selected':''}>Pode receber contato</option><option value="no_interest" ${initial.contactPreference==='no_interest'?'selected':''}>Pausar negociações em geral</option><option value="special_offer_only" ${initial.contactPreference==='special_offer_only'?'selected':''}>Perdido: não respondeu · só condição especial</option><option value="do_not_contact" ${initial.contactPreference==='do_not_contact'?'selected':''}>Não quer mais contato</option></select>`,'A classificação clínica não altera a permissão de contato. A opção de condição especial não retoma contatos automaticamente.')}</details><div class="rel-form-actions"><button class="btn primary">Salvar classificação e selos</button></div></form>`)===false)return false;
  const form=$('rel-profile-form'),explain=()=>{$('rel-classification-help').textContent=form.elements.category.value==='lost'?'Perdido interrompe novas mensagens. A preferência de contato continua sendo respeitada.':form.elements.category.value?'A equipe está escolhendo esta categoria. Atendimentos e sessões realizados depois desta escolha podem atualizar uma classificação antiga de inatividade, atraso ou interesse.':'Automática acompanha atendimentos, sessões realizadas e retornos. Um novo atendimento pode atualizar uma classificação anterior; as preferências de contato permanecem preservadas.';};form.elements.category.addEventListener('change',()=>{categoryChanged=true;explain();});explain();
  form.onsubmit=event=>{event.preventDefault();const f=new FormData(form),body={personId:p.id,version:p.profile_version};if(categoryChanged)body.categoryOverride=f.get('category')||null;const changes={clubBotox:automaticClubs.some(item=>item.kind==='botox')?initial.clubBotox:f.has('clubBotox'),clubSkin:automaticClubs.some(item=>item.kind==='skin')?initial.clubSkin:f.has('clubSkin'),contactPreference:f.get('contactPreference')};for(const [key,value]of Object.entries(changes))if(value!==initial[key])body[key]=value;if(body.contactPreference==='special_offer_only'){body.contactPreference='no_interest';body.specialOfferOnly=true;if(body.categoryOverride==='lost')delete body.categoryOverride;}const input=String(f.get('totalSpent'));if(input!==initialSpent)body.totalSpent=input===''?null:Number(input);submit(form,'relationship-save',body,'Classificação e selos atualizados.');};return true;
 }
 const intakeOrigins=['Instagram','Indicação','WhatsApp','Google','Facebook','Anúncio','Evento','Passou pela clínica'];
 const intakeChannels=['WhatsApp','Telefone','E-mail','Instagram','Presencial'];
 const intakeKeys=['origin','email','city','contactChannel','contactTime'];
 const intakeOptions=(choices,selected)=>choices.map(value=>`<option value="${esc(value)}" ${value===selected?'selected':''}>${esc(value)}</option>`).join('');
 function bindInterestSuggestions(form){
  const {interest,interestSuggestion}=form.elements;
  const addOptions=names=>{
   const known=new Set(Array.from(interestSuggestion.options,option=>fold(option.value)));
   for(const name of names){
    if(typeof name!=='string'||!name.trim()||known.has(fold(name)))continue;
    interestSuggestion.append(new Option(name,name));
    known.add(fold(name));
   }
  };
  addOptions((data?.procedure_catalog||[]).filter(item=>item.id!=='other').map(item=>item.label));
  void B.api('clinic-settings').then(value=>{
   if(form.isConnected)addOptions((value?.items||[]).filter(item=>item.active!==false&&item.type==='procedure').map(item=>item.name));
  }).catch(()=>{notice('Não foi possível atualizar as sugestões do catálogo.',true);});
  interestSuggestion.addEventListener('change',()=>{
   const name=interestSuggestion.value;
   interestSuggestion.value='';
   if(!name)return;
   const existing=interest.value.trimEnd();
   if(existing.split(/[,;\n]/).some(item=>fold(item.trim())===fold(name)))return;
   const updated=[existing,name].filter(Boolean).join('\n');
   if(updated.length>interest.maxLength){
    $('rel-editor-error').textContent='A lista de procedimentos de interesse atingiu o limite de caracteres.';
    return;
   }
   $('rel-editor-error').textContent='';
   interest.value=updated;
   interest.dispatchEvent(new Event('input',{bubbles:true}));
  });
 }
 function basicEditor(isNew=false){
  const p=isNew?null:detail?.patient,records=isNew?[]:detail?.records||[];
  const record=records.find(row=>row.id===p?.record_id||row.id===p?.primary_record_id)||records.find(row=>!row.merged_into);
  if(!isNew&&!record)return B.toast('Atualize a ficha antes de editar o cadastro.');
  const cells=record?.cells||['Não iniciada','','','','',''];
  const identity=!isNew&&chart?.ready()?chart.identityData():null;
  const intake=p?.intake||{},origin=intake.origin||'',customOrigin=Boolean(origin&&!intakeOrigins.includes(origin));
  const currentChannel=intake.contactChannel||'';
  const channels=currentChannel&&!intakeChannels.includes(currentChannel)?[...intakeChannels,currentChannel]:intakeChannels;
  const stages=data?.stages||[];
  const phase=isNew?field('Fase inicial no CRM',`<select name="crmStage">${stages.map(({id,label})=>`<option value="${esc(id)}" ${id==='new'?'selected':''}>${esc(label)}</option>`).join('')}</select>`,'A fase aparece em Pacientes e Relacionamento.'):'';
  const permission=isNew?field('Permissão de contato',`<select name="contactPreference"><option value="allowed">Pode receber contato</option><option value="no_interest">Pausar negociações em geral</option><option value="do_not_contact">Não quer mais contato</option></select>`):'';
  if(modal(isNew?'Nova paciente':'Editar dados da paciente',`<form id="rel-basic-form" class="rel-intake-form">
   <p class="rel-intake-intro">${isNew?'Só o nome é obrigatório. Preencha o que já souber para facilitar os próximos contatos.':'Atualize os dados de contato e o contexto do cadastro.'}</p>
   <section class="rel-intake-section" aria-labelledby="rel-intake-id-title">
    <h3 id="rel-intake-id-title">Identificação</h3>
    <div class="rel-intake-grid">
     ${field('Nome completo *',`<input name="name" required maxlength="200" value="${esc(cells[1])}" autocomplete="name" placeholder="Nome da paciente" autofocus>`)}
     ${field('Telefone / WhatsApp',`<input name="phone" type="tel" maxlength="60" value="${esc(cells[2])}" autocomplete="tel" placeholder="(00) 00000-0000">`)}
     ${identity?field('CPF',`<input name="cpf" maxlength="14" inputmode="numeric" value="${esc(identity.cpf||'')}">`)+field('Nascimento',dateInput('birthDate',identity.birthDate||'','max="'+today()+'"'))+field('Situação do cadastro',`<select name="status"><option value="active">Cadastro ativo</option><option value="inactive" ${identity.status==='inactive'?'selected':''}>Cadastro inativo</option></select>`):''}
    </div>
   </section>
   <section class="rel-intake-section" aria-labelledby="rel-intake-context-title">
    <h3 id="rel-intake-context-title">Origem e interesses</h3>
    <div class="rel-intake-grid">
     ${phase}
     ${field('Origem do cliente',`<select name="origin"><option value="">Não informada</option>${intakeOptions(intakeOrigins,origin)}<option value="other" ${customOrigin?'selected':''}>Outra origem</option></select>`,'Como essa pessoa conheceu a clínica?')}
     <div data-rel-intake-origin-other class="rel-intake-wide" ${customOrigin?'':'hidden'}>${field('Qual foi a origem?',`<input name="originOther" maxlength="160" value="${esc(customOrigin?origin:'')}" placeholder="Ex.: indicação de outra clínica">`)}</div>
     ${field('Adicionar do catálogo','<select name="interestSuggestion"><option value="">Selecione um procedimento</option></select>','Cada escolha é acrescentada à lista de interesses.')}
     ${field('Procedimentos de interesse',`<textarea name="interest" rows="3" maxlength="2000" placeholder="Ex.: Botox, limpeza de pele, microagulhamento">${esc(cells[5])}</textarea>`,'Você pode informar vários procedimentos em texto livre.')}
    </div>
   </section>
   <details class="rel-intake-more">
    <summary>Observações do cadastro</summary>
    ${field('Observações',`<textarea name="notes" rows="3" maxlength="10000" placeholder="O que a paciente procura, o que foi combinado ou o que a equipe precisa lembrar.">${esc(cells[3])}</textarea>`)}
   </details>
   <details class="rel-intake-more">
    <summary>Mais dados e preferências de contato</summary>
    <div class="rel-intake-grid">
     ${field('E-mail',`<input name="email" type="email" maxlength="254" value="${esc(intake.email||'')}" autocomplete="email" placeholder="nome@exemplo.com">`)}
     ${field('Cidade / bairro',`<input name="city" maxlength="160" value="${esc(intake.city||'')}" placeholder="Ex.: Campinas, Centro">`)}
     ${field('Canal preferido',`<select name="contactChannel"><option value="">Sem preferência informada</option>${intakeOptions(channels,currentChannel)}</select>`)}
     ${field('Melhor horário para contato',`<input name="contactTime" maxlength="160" value="${esc(intake.contactTime||'')}" placeholder="Ex.: dias úteis, após as 16h">`)}
     ${permission}
    </div>
   </details>
   ${isNew?`<details class="rel-intake-more" data-rel-intake-followup>
    <summary>Planejar o primeiro contato</summary>
    <div class="rel-intake-grid">
     ${field('Próxima ação',`<input name="nextActionDescription" maxlength="2000" placeholder="Ex.: Enviar informações sobre limpeza de pele">`,'Cria uma tarefa em Relacionamento.')}
     ${field('Data do próximo contato',dateInput('nextActionDate','','min="'+today()+'"'))}
    </div>
   </details>`:''}
   <div class="rel-form-actions"><button type="submit" class="btn primary">Salvar paciente</button></div>
  </form>`)===false)return;
  const form=$('rel-basic-form'),controls=form.elements;
  const customOriginBox=form.querySelector('[data-rel-intake-origin-other]');
  const followup=form.querySelector('[data-rel-intake-followup]');
  const canPlan=()=>isNew&&controls.crmStage.value!=='lost'&&controls.contactPreference.value==='allowed';
  const syncOptions=()=>{
   const custom=controls.origin.value==='other';
   customOriginBox.hidden=!custom;
   controls.originOther.required=custom;
   if(followup){
    followup.hidden=!canPlan();
    controls.nextActionDescription.disabled=followup.hidden;
    controls.nextActionDate.disabled=followup.hidden;
   }
  };
  controls.origin.addEventListener('change',syncOptions);
  controls.crmStage?.addEventListener('change',syncOptions);
  controls.contactPreference?.addEventListener('change',syncOptions);
  controls.name.addEventListener('input',()=>controls.name.setCustomValidity(''));
  controls.originOther.addEventListener('input',()=>controls.originOther.setCustomValidity(''));
  controls.origin.addEventListener('change',()=>controls.originOther.setCustomValidity(''));
  const clearFollowupError=()=>controls.nextActionDescription.setCustomValidity('');
  controls.nextActionDate?.addEventListener('change',clearFollowupError);
  controls.nextActionDescription?.addEventListener('input',clearFollowupError);
  form.addEventListener('invalid',event=>event.target.closest('details')?.setAttribute('open',''),true);
  syncOptions();
  bindInterestSuggestions(form);
  form.onsubmit=async event=>{
   event.preventDefault();
   if(saving)return;
   const values=new FormData(form),read=name=>String(values.get(name)||'').trim();
   const next=[...cells];
   next[1]=read('name');next[2]=read('phone');next[3]=String(values.get('notes'));next[5]=String(values.get('interest'));
   const entry=Object.fromEntries(intakeKeys.map(key=>[key,read(key)]));
   if(entry.origin==='other')entry.origin=read('originOther');
   const description=canPlan()?read('nextActionDescription'):'';
   const date=canPlan()?read('nextActionDate')||null:null;
   for(const [invalid,input,message] of [
    [!next[1],controls.name,'Informe o nome da paciente.'],
    [read('origin')==='other'&&!entry.origin,controls.originOther,'Informe qual foi a origem.'],
    [date&&!description,controls.nextActionDescription,'Informe a próxima ação para esta data.'],
   ]){
    if(!invalid)continue;
    input.setCustomValidity(message);
    input.reportValidity();
    return;
   }
   const identityChanges=identity?{cpf:read('cpf'),birthDate:read('birthDate')||null,status:read('status')}:null;
   const changedIdentity=identityChanges&&Object.entries(identityChanges).some(([key,value])=>value!==(identity[key]??({cpf:'',birthDate:null,status:'active'})[key]));
   const body=isNew?{cells:next,sourceId:null,crmStage:read('crmStage')||'new',contactPreference:read('contactPreference'),intake:entry,...(description?{nextAction:{description,date,done:false}}:{})}
    :{id:record.id,version:record.version,personVersion:record.person_version,cells:next,archived:record.archived,...(intakeKeys.some(key=>entry[key]!==String(intake[key]||''))?{intake:entry,intakeVersion:p?.intake_version??0}:{}),...(changedIdentity?{chartIdentity:identityChanges,intakeVersion:identity.version}: {})};
   $('rel-editor-error').textContent='';
   setWorking(true);
   let result;
   try{result=await B.api(isNew?'create':'update',body);}
   catch(error){$('rel-editor-error').textContent=error.message;return;}
   finally{setWorking(false);syncOptions();}
   modalDirty=false;
   editor.close();
   const target=isNew?result?.person_id||result?.id:p.id;
   const updatedList=B.load().then(()=>refresh()).catch(()=>null);
   const opened=target&&await openPatient(target,isNew?'summary':detailTab);
   await updatedList;
   notice(opened?(isNew?'Paciente cadastrada.':'Cadastro atualizado.'):'Cadastro salvo. Atualize a lista para abrir a ficha.');
  };
 }
 function procedureEditor(id,context={}){const p=detail.patient,current=(detail.procedures||[]).find(row=>row.id===id),catalog=data.procedure_catalog||[],rich=chart?.ready(),budgetItem=context.item,pricingUI=rich&&globalThis.GeaneProcedurePricingUI,procedureMetadata=rich?chart.metadata(current||{}):{};
  if(procedureMetadata.contractSession)return chart.editSession(current.id);
  if(modal(current?'Editar procedimento':'Registrar procedimento realizado',`<form id="rel-procedure-form">${pricingUI?pricingUI.render({esc,field,current,metadata:procedureMetadata,budget:Boolean(budgetItem)}):''}${field('Data em que foi realizado *',dateInput('performedOn',current?.performed_on||context.scheduledOn,'required max="'+today()+'"'))}${field('Valor total do procedimento (R$)',`<input name="amount" type="number" min="0" step="0.01" value="${esc(current?.amount??(budgetItem?(globalThis.GeaneOfferEditorUI?.totals(context.budget?.data||{items:[budgetItem]}).lines.find(line=>line.id===budgetItem.id)?.total??chart.lineAmount(budgetItem.quantity,budgetItem.unitPrice)):''))}">`,current?'A correção do valor do atendimento preserva o recebimento. Use o campo abaixo se também precisar editar o pagamento.':'Valor combinado após o desconto.')}${rich?chart.procedureFields(current,{...(budgetItem?{name:budgetItem.name,quantity:budgetItem.quantity}:{}),...(context.groupId?{groupId:context.groupId}:{}),...(context.appointmentTitle?{name:context.appointmentTitle}:{})}):''}${field('Descrição do procedimento realizado',`<textarea name="notes" rows="6" maxlength="5000" placeholder="Descreva tudo o que foi realizado no atendimento da paciente.">${esc(current?.notes||'')}</textarea>`)}<div id="rel-procedure-receipt"></div><details class="procedure-followup-details"><summary>Acompanhamento e manutenção</summary>${field('Categoria de acompanhamento',`<select name="procedureKey" id="rel-procedure-key">${catalog.map(c=>`<option value="${c.id}" ${(current?.procedure_key||budgetItem?.procedureKey)===c.id?'selected':''}>${esc(c.label)}</option>`).join('')}</select>`,'A categoria organiza os retornos e é preenchida ao escolher o procedimento.')}<p id="rel-procedure-plan" class="rel-notice"></p>${field('Manutenção definida na avaliação (opcional)',dateInput('maintenanceOn',current?.maintenance_on),'Deixe em branco para usar a regra do procedimento. Peeling, microagulhamento e capilar dependem da avaliação.')}<div id="rel-hair-fields" class="hidden">${field('Dias de acompanhamento após o procedimento',`<input name="manualDays" value="${esc((current?.manual_steps||[]).map(step=>step.days).join(', '))}" inputmode="numeric" placeholder="Dias separados por vírgula">`,'Preencha somente a cadência definida pela equipe para o tratamento capilar.')}</div></details>${current?field('Situação',`<select name="status"><option value="active" ${current.status!=='cancelled'?'selected':''}>Realizado</option><option value="cancelled" ${current.status==='cancelled'?'selected':''}>Cancelar registro e acompanhamentos</option></select>`):''}<div class="rel-form-actions"><button class="btn primary">Salvar procedimento</button></div></form>`)===false)return;
  const updatePlan=()=>{const c=catalog.find(c=>c.id===$('rel-procedure-key').value);$('rel-hair-fields').classList.toggle('hidden',c?.id!=='hair');$('rel-procedure-plan').textContent=c?.days?.length?'Acompanhamentos: '+c.days.map(day=>'D'+day).join(', ')+'. '+(c.maintenance_months?'Manutenção em '+c.maintenance_months+' meses.':c.maintenance_days?'Manutenção em '+c.maintenance_days+' dias.':'Manutenção conforme avaliação.'):'Cadência e manutenção definidas manualmente na avaliação.';};updatePlan();$('rel-procedure-key').onchange=updatePlan;
  const contractLinked=Boolean(procedureMetadata?.contractId);
  const procedureForm=$('rel-procedure-form');procedureForm.dataset.requestId=crypto.randomUUID();const linked=current?.financeReceipt,previousReceipt=linked?.data||{},capture=$('rel-procedure-receipt');
  const lastPaymentMethod=previousReceipt.paymentMethod||[...(detail.procedures||[])].filter(row=>row.financeReceipt?.data?.paymentMethod).sort((a,b)=>String(b.performed_on||'').localeCompare(String(a.performed_on||'')))[0]?.financeReceipt.data.paymentMethod||[...(detail.financial?.items||[])].filter(row=>row.data?.paymentMethod).sort((a,b)=>String(b.data?.date||'').localeCompare(String(a.data?.date||'')))[0]?.data.paymentMethod||'';
  capture.innerHTML=(current?'<label class="finance-check"><input type="checkbox" id="rel-register-receipt"> '+(linked?'Editar recebimento vinculado':'Registrar este recebimento histórico no financeiro')+'</label>':'')+'<div id="rel-procedure-receipt-fields">'+R.render({...previousReceipt,...(lastPaymentMethod?{paymentMethod:lastPaymentMethod}:{}),date:previousReceipt.date||current?.performed_on||today(),gross:previousReceipt.gross??current?.amount??(budgetItem?Number(procedureForm.elements.amount.value):''),net:previousReceipt.net??current?.amount??(budgetItem?Number(procedureForm.elements.amount.value):'')},{patientInstallments:true})+'</div>';
  if(contractLinked){
   capture.innerHTML='';
   procedureForm.elements.amount.readOnly=true;
   procedureForm.elements.amount.closest('label').insertAdjacentHTML('afterend',`<p class="rel-muted">Este valor vem da contratação. <button type="button" class="rel-link" data-rel-linked-price="${esc(procedureMetadata.contractId)}">Editar valor contratado</button></p>`);
  }
  const receiptControls=contractLinked?{sync(){}}:R.bind(procedureForm);let lastAmount=Number(procedureForm.elements.amount.value)||0;
  const syncReceipt=()=>{if(contractLinked||procedureForm.elements.status?.value==='cancelled'){capture.hidden=true;procedureForm.dataset.receiptEnabled='false';return;}const value=Number(procedureForm.elements.amount.value)||0,enabled=(value>0||Boolean(linked))&&(!current||$('rel-register-receipt')?.checked);capture.hidden=current?value<=0&&!linked:false;const fields=$('rel-procedure-receipt-fields');fields.hidden=current?!enabled:false;receiptControls.sync();fields.querySelectorAll('input,select').forEach(control=>{if(!enabled)control.disabled=true;});if(enabled&&!linked&&value!==lastAmount){const gross=fields.querySelector('[name="gross"]'),net=fields.querySelector('[name="net"]');if(!gross.value||Number(gross.value)===lastAmount){gross.value=String(value);gross.dispatchEvent(new Event('input',{bubbles:true}));if(!net.value||Number(net.value)===lastAmount)net.value=String(value);}}lastAmount=value;procedureForm.dataset.receiptEnabled=String(Boolean(enabled));};
  procedureForm.elements.amount.addEventListener('input',syncReceipt);procedureForm.elements.status?.addEventListener('change',syncReceipt);$('rel-register-receipt')?.addEventListener('change',syncReceipt);procedureForm._syncReceipt=syncReceipt;syncReceipt();if(rich)chart.bindProcedure(procedureForm,current);if(budgetItem)procedureForm.elements.amount.readOnly=true;if(pricingUI&&!contractLinked)pricingUI.bind(procedureForm,{api:B.api,current,metadata:procedureMetadata,budget:Boolean(budgetItem),money,categoryChanged:updatePlan});
  $('rel-procedure-form').onsubmit=event=>{event.preventDefault();const f=new FormData(event.currentTarget),raw=String(f.get('manualDays')||'').trim(),days=raw?raw.split(',').map(v=>Number(v.trim())):[];if(days.some(day=>!Number.isInteger(day)||day<0||day>3650)||new Set(days).size!==days.length){$('rel-editor-error').textContent='Informe dias inteiros, sem repetição, separados por vírgula.';return;}const body={requestId:procedureForm.dataset.requestId,personId:p.id,personVersion:p.profile_version,...(current?{id:current.id,version:current.version}:{}),procedureKey:f.get('procedureKey'),performedOn:f.get('performedOn'),maintenanceOn:f.get('maintenanceOn')||null,amount:f.get('amount')===''?null:Number(f.get('amount')),notes:f.get('notes'),...(f.get('procedureKey')==='hair'?{manualSteps:days.map(day=>({days:day,label:'D'+day}))}:{}),...(current?{status:f.get('status')}:{})};if(procedureForm.dataset.receiptEnabled==='true'){try{body.receiptData={...previousReceipt,...R.read(procedureForm,previousReceipt),sale:body.amount,patient:p.name||'',procedure:catalog.find(entry=>entry.id===body.procedureKey)?.label||body.procedureKey,notes:body.notes};body.receiptVersion=linked?.version??0;}catch(error){$('rel-editor-error').textContent=error.message;return;}}if(rich){try{body.chartData=chart.readProcedure(procedureForm,current);body.chartVersion=chart.metadataVersion(current);body.additionalReceipts=chart.readAdditionalReceipts(procedureForm);}catch(error){$('rel-editor-error').textContent=error.message;return;}if(context.budget){const clinical={...body};delete clinical.personId;delete clinical.personVersion;delete clinical.requestId;submit(event.currentTarget,'patient-chart-perform',{personId:p.id,personVersion:p.profile_version,id:context.budget.id,version:context.budget.version,itemId:budgetItem.id,procedure:clinical,requestId:procedureForm.dataset.requestId},'Item marcado como realizado. Atendimento e financeiro vinculados.');return;}}submit(event.currentTarget,rich?'patient-chart-procedure':'relationship-procedure',body,body.receiptData?'Procedimento e recebimento salvos juntos.':'Procedimento salvo. Os acompanhamentos foram organizados.');};
 }
 function quoteEditor(id){const p=detail.patient,current=(detail.quotes||[]).find(row=>row.id===id);
  modal(current?'Editar orçamento':'Novo orçamento',`<form id="rel-quote-form">${field('Procedimento orçado *',`<input name="procedureName" required maxlength="200" value="${esc(current?.procedure_name||'')}">`)}${field('Valor do orçamento (R$) *',`<input name="amount" required type="number" min="0" step="0.01" value="${esc(current?.amount??'')}">`)}${field('Data de apresentação *',dateInput('presentedOn',current?.presented_on,'required max="'+today()+'"'))}${field('Status da negociação',`<select name="status">${[['open','Em negociação'],['scheduled','Agendou'],['closed','Fechado'],['lost','Sem interesse']].map(([key,label])=>`<option value="${key}" ${(current?.status||'open')===key?'selected':''}>${label}</option>`).join('')}</select>`)}${field('Observações',`<textarea name="notes" rows="3" maxlength="5000">${esc(current?.notes||'')}</textarea>`)}<p class="rel-muted">Sem resposta, os retornos seguem D1, D3, D7 e depois a cada 60 dias. Agendar encerra a negociação desse orçamento.</p><div class="rel-form-actions"><button class="btn primary">Salvar orçamento</button></div></form>`);
  $('rel-quote-form').onsubmit=event=>{event.preventDefault();const f=new FormData(event.currentTarget);submit(event.currentTarget,'relationship-quote',{personId:p.id,personVersion:p.profile_version,...(current?{id:current.id,version:current.version}:{}),procedureName:f.get('procedureName'),amount:Number(f.get('amount')),presentedOn:f.get('presentedOn'),notes:f.get('notes'),status:f.get('status')},'Orçamento e cadência atualizados.');};
 }
 function planEditor(campaign=false,offer=null,preset={}){const p=detail.patient;
  if(campaign&&p.special_offer_only){
   if(modal('Planejar condição especial',`<form id="rel-plan-special-form">${field("Condição especial (opcional)", '<textarea name="reason" rows="3" maxlength="2000" placeholder="Ex.: condição especial deste mês"></textarea>',"O registro é manual. Não envia mensagem nem ativa uma sequência.")}${field("Data do contato (opcional)",dateInput("scheduledOn"))}<div class="rel-form-actions"><button class="btn primary">Salvar contato</button></div></form>`)===false)return;
   $('rel-plan-special-form').onsubmit=event=>{event.preventDefault();const form=event.currentTarget,f=new FormData(form);submit(form,'relationship-start',{personId:p.id,personVersion:p.profile_version,kind:'campaign',reason:String(f.get('reason')||'').trim()||'Condição especial',scheduledOn:f.get('scheduledOn')||null},'Contato pontual planejado. Nenhuma mensagem enviada.');};return;
  }
  const selectedKey=offer?.catalogId?'catalog:'+offer.catalogId:offer?.procedureKey||(offer?.name?'name:'+offer.name:'');
  modal(campaign?(p.special_offer_only?'Planejar condição especial':'Contato de campanha específica'):'Planejar contato',`<form id="rel-plan-form">${field('Oferta deste retorno',`<select name="offerKey" required><option value="">Escolha a oferta</option>${selectedKey?`<option value="${esc(selectedKey)}" selected>${esc(offer.name)}</option>`:''}${(data.procedure_catalog||[]).filter(item=>item.id!=='other').map(item=>`<option value="${esc(item.id)}" ${selectedKey===item.id?'selected':''}>${esc(item.label)}</option>`).join('')}${p.special_offer_only?'':'<option value="name:contato geral">Contato geral / outro motivo</option>'}</select>`,'Cada oferta mantém seu retorno. Outro atendimento não encerra este acompanhamento.')}${campaign?'':field('Acompanhamento',`<select name="kind"><option value="manual">Contato avulso</option><option value="interested">Iniciar acompanhamento de interessado</option></select>`,'O acompanhamento de interessado segue D0, D1, D3 e D7, contando a partir do primeiro envio confirmado.')}${field('Próxima ação',`<select name="reason">${['Entrar em contato','Retomar conversa','Enviar informações','Confirmar interesse','Convidar para avaliação','Contato de campanha específica'].map(label=>`<option ${campaign&&label==='Contato de campanha específica'||preset.reason===label?'selected':''}>${label}</option>`).join('')}</select>`)}${field('Data do contato (opcional)',dateInput('scheduledOn',preset.scheduledOn||''),'A data escolhida prevalece sobre o planejamento automático. Deixe vazia para aguardar uma oportunidade.')}<div class="rel-form-actions"><button class="btn primary">Salvar contato</button></div></form>`);
  loadOfferChoices($('rel-plan-form'));$('rel-plan-form').onsubmit=event=>{event.preventDefault();const f=new FormData(event.currentTarget);submit(event.currentTarget,'relationship-start',{personId:p.id,personVersion:p.profile_version,kind:campaign?'campaign':f.get('kind'),offerKey:f.get('offerKey'),offerName:event.currentTarget.elements.offerKey.selectedOptions[0]?.textContent||'',scheduledOn:f.get('scheduledOn')||null,reason:f.get('reason')},'Próximo contato planejado.');};
 }
 function laterEditor(t){modal('Retomar depois',`<form id="rel-later-form"><p>${esc(t.patient_name||detail?.patient.name)} · ${esc(t.procedure_name||t.reason||'Contato')}</p>${field('Data solicitada *',dateInput('date','','required min="'+today()+'"'),'A cadência atual será suspensa até esta data. Outros procedimentos continuam independentes.')}${field('Observação (opcional)','<textarea name="notes" rows="2" maxlength="5000"></textarea>')}<div class="rel-form-actions"><button class="btn primary">Salvar nova data</button></div></form>`);$('rel-later-form').onsubmit=event=>{event.preventDefault();const f=new FormData(event.currentTarget);submit(event.currentTarget,'relationship-task',{id:t.id,version:t.version,action:'later',date:f.get('date'),notes:f.get('notes')},'Retomada salva na data escolhida.');};}
 function loadOfferChoices(form){
  const select=form?.elements.offerKey;if(!select)return;
  void B.api('clinic-settings').then(value=>{
   if(!form.isConnected)return;
   const present=new Set([...select.options].map(option=>option.value));
   const catalog=document.createElement('optgroup');catalog.label='Itens do catálogo';
   for(const item of value.items||[]){
    const key='catalog:'+item.id;
    if(item.active===false||present.has(key))continue;
    catalog.append(new Option(item.name,key));
   }
   if(catalog.children.length)select.append(catalog);
  }).catch(()=>{notice('Não foi possível atualizar as sugestões do catálogo.',true);});
 }
 function editTask(t){modal('Ajustar próximo contato',`<form id="rel-task-form"><p>${esc(t.patient_name)} · ${esc(t.procedure_name||t.reason||'Contato')} · ${esc(t.step_label||t.step_key||'')}</p>${field('Oferta deste retorno',`<select name="offerKey"><option value="">Manter motivo registrado</option>${(data.procedure_catalog||[]).filter(item=>item.id!=='other').map(item=>`<option value="${esc(item.id)}" ${t.offer_key===item.id?'selected':''}>${esc(item.label)}</option>`).join('')}${t.offer_key&&!data.procedure_catalog?.some(item=>item.id===t.offer_key)?`<option value="${esc(t.offer_key)}" selected>${esc(t.procedure_name||'Oferta registrada')}</option>`:''}</select>`,'A realização de outra oferta não encerra este retorno.')}${field('Data prevista (opcional)',dateInput('scheduledOn',t.scheduled_on),'Esta escolha prevalece sobre a data automática desta tarefa.')}${field('Mensagem preparada',`<textarea name="message" rows="5" maxlength="5000">${esc(t.message||t.draft?.text||'')}</textarea>`)}<div class="rel-form-actions"><button class="btn primary">Salvar ajuste</button></div></form>`);loadOfferChoices($('rel-task-form'));$('rel-task-form').onsubmit=event=>{event.preventDefault();const f=new FormData(event.currentTarget),offer=f.get('offerKey');submit(event.currentTarget,'relationship-task',{id:t.id,version:t.version,action:'edit',...(offer?{offerKey:offer,offerName:event.currentTarget.elements.offerKey.selectedOptions[0]?.textContent||''}:{}),scheduledOn:f.get('scheduledOn')||null,message:f.get('message')},'Contato ajustado.');};}
 function answerEditor(t,preset=''){const procedureTask=t.kind==='procedure',options=[['scheduled','Agendou'],['interested','Continua interessado'],['wait','Pediu para aguardar'],['no_response','Sem resposta'],['satisfied','Está satisfeita'],['clinical_complaint','Relatou queixa clínica'],['no_interest','Não tem interesse'],['do_not_contact','Não quer mais contato']].filter(([value])=>!procedureTask||!['scheduled','no_interest'].includes(value));
  if(modal('Registrar resposta',`<form id="rel-answer-form"><p>${esc(t.patient_name)} · ${esc(t.procedure_name||'Relacionamento')}</p>${field('O que a paciente respondeu? *',`<select name="outcome" id="rel-response-outcome" required><option value="">Escolha uma resposta</option>${options.map(([value,label])=>`<option value="${value}">${label}</option>`).join('')}</select>`)}<div id="rel-response-fields"></div>${field('Observações (opcional)','<textarea name="notes" rows="3" maxlength="5000"></textarea>')}<div class="rel-form-actions"><button class="btn primary">Salvar resposta</button></div></form>`)===false)return;
  $('rel-response-outcome').onchange=event=>{const value=event.target.value,procedureNote='<p class="rel-muted">O próximo acompanhamento segue o plano do procedimento.</p>';$('rel-response-fields').innerHTML=value==='scheduled'?field('Data do agendamento *',dateInput('appointmentOn','','required')):value==='wait'?field('Data solicitada para retomar *',dateInput('date','','required min="'+today()+'"')):value==='interested'?field('Próxima data de contato (opcional)',dateInput('date')):value==='no_response'?procedureTask?procedureNote:field('Próxima data de contato (opcional)',dateInput('date'),'Sem resposta: o acompanhamento segue a regra e a próxima data combina o retorno.'):value==='satisfied'?procedureTask?procedureNote:field('Próxima data de contato (opcional)',dateInput('date'),'A paciente está satisfeita. A próxima data é só se houver outro contato combinado.'):value==='clinical_complaint'?`<p class="rel-clinical-alert" role="alert">Queixa clínica registrada. A Dra. Geane precisa avaliar — registre os detalhes nas observações.</p>${procedureTask?procedureNote:field('Próxima data de contato (opcional)',dateInput('date'))}`:value==='no_interest'?'<p class="rel-notice">Somente esta oferta será encerrada. Os retornos de outras ofertas e os acompanhamentos clínicos continuam independentes.</p>':value==='do_not_contact'?'<p class="rel-notice error">A paciente será classificada como perdida. Todas as tarefas futuras de mensagens serão canceladas.</p>':'';};
  if(preset){$('rel-response-outcome').value=preset;$('rel-response-outcome').dispatchEvent(new Event('change',{bubbles:true}));}
  const requestId=crypto.randomUUID();
  $('rel-answer-form').onsubmit=async event=>{event.preventDefault();if(saving)return;const form=event.currentTarget,f=new FormData(form);let version=t.version;if(f.get('outcome')==='no_interest'){setWorking(true);try{const fresh=await B.api('relationship-patient&id='+encodeURIComponent(t.person_id));const latest=fresh.tasks?.find(row=>row.id===t.id);const same=latest&&['person_id','cadence_id','offer_key','kind','step_key','status','response','legacy_signature'].every(key=>(t[key]??null)===(latest[key]??null));if(!same)throw Error('Este contato mudou de etapa, oferta ou resultado. Reabra a ficha antes de registrar a resposta.');version=latest.version;}catch(error){$('rel-editor-error').textContent=error.message;return;}finally{setWorking(false);}}submit(form,'relationship-task',{id:t.id,version,action:'respond',requestId,outcome:f.get('outcome'),date:f.get('date')||null,appointmentOn:f.get('appointmentOn')||null,notes:f.get('notes')},'Resposta registrada. O planejamento foi atualizado.');};
 }
 function messageContext(t){const p=patient(t.person_id)||detail?.patient;return `<details class="rel-message-context"><summary>Informações usadas neste contato</summary>${t.draft?.context?`<p>${esc(t.draft.context)}</p>`:''}${p?.last_contact_on?`<p>Último contato registrado: ${fmt(p.last_contact_on)}</p>`:''}${p?.notes?`<p class="rel-preserved-notes">${esc(p.notes)}</p>`:''}<p class="rel-muted">Confira o histórico antes de enviar. Anotações não são tratadas como procedimentos realizados.</p></details>`;}
 function messageEditor(t){const library=data?.message_templates;
  const templateOptions=category=>(library?.templates||[]).filter(item=>item.category===category).map(item=>`<option value="${esc(item.id)}">${esc(item.label)}</option>`).join('');
  const fillTemplate=text=>String(text||'').replaceAll('{nome}',(t.patient_name||'').split(/\s+/)[0]||'').replaceAll('{procedimento}',t.procedure_name||'').replaceAll('{data}',fmt(t.scheduled_on)).replace(/\s+([,.!?])/g,'$1').replace(/\s{2,}/g,' ').trim();
  modal('Mensagem preparada',`<div class="rel-message-context"><strong>${esc(t.patient_name)}</strong><p>${esc(t.reason||'Contato de relacionamento')} · ${esc(t.step_label||t.step_key||'')}</p>${t.procedure_name?`<p>${esc(t.procedure_name)}</p>`:''}</div>${messageContext(t)}${library?`<div class="rel-message-templates"><p class="rel-muted">Biblioteca de mensagens — escolha um modelo e revise antes de enviar.</p><div class="rel-template-pickers">${field('Categoria',`<select id="rel-template-category">${library.categories.map(category=>`<option value="${esc(category.id)}">${esc(category.label)}</option>`).join('')}</select>`)}${field('Modelo',`<select id="rel-template-model">${templateOptions(library.categories[0]?.id)}</select>`)}</div><button type="button" class="btn secondary" id="rel-template-apply">Usar modelo</button></div>`:''}${field('Revise antes de enviar',`<textarea id="rel-message-text" rows="7" maxlength="5000">${esc(t.message||t.draft?.text||'')}</textarea>`)}<div class="rel-message-actions"><button type="button" class="btn secondary" id="rel-improve-ai">Melhorar texto com IA</button><a id="rel-open-whatsapp" class="btn primary" target="_blank" rel="noopener noreferrer">Abrir WhatsApp</a></div><p id="rel-ai-status" class="rel-muted" role="status">A IA é opcional. Os fatos registrados serão preservados.</p><p class="rel-muted">Abrir o WhatsApp não registra envio. Depois de enviar, confirme abaixo.</p>${sentDateForm(t)}`);messageTask=t;
  const categorySelect=$('rel-template-category'),modelSelect=$('rel-template-model');
  if(categorySelect&&modelSelect){
   const syncModels=()=>{const items=(data?.message_templates?.templates||[]).filter(item=>item.category===categorySelect.value);modelSelect.innerHTML=items.map(item=>`<option value="${esc(item.id)}">${esc(item.label)}</option>`).join('');};
   categorySelect.addEventListener('change',syncModels);
   $('rel-template-apply')?.addEventListener('click',()=>{const item=(data?.message_templates?.templates||[]).find(row=>row.id===modelSelect.value);if(!item)return;const textEl=$('rel-message-text');textEl.value=fillTemplate(item.text);textEl.dispatchEvent(new Event('input',{bubbles:true}));textEl.focus();});
  }
  const text=$('rel-message-text'),link=$('rel-open-whatsapp'),updateLink=()=>{const href=phoneHref(t.phone||patient(t.person_id)?.phone,text.value);if(href&&t.can_message!==false&&t.can_send_now!==false){link.href=href;link.removeAttribute('aria-disabled');link.textContent='Abrir WhatsApp';}else{link.removeAttribute('href');link.setAttribute('aria-disabled','true');link.textContent=t.can_send_now===false?'Disponível no horário previsto':'Confira o telefone e a preferência de contato';}};updateLink();text.addEventListener('input',updateLink);
  bindSentDate(t,()=>text.value);
  $('rel-improve-ai').onclick=async event=>{const button=event.currentTarget,original=text.value;button.disabled=true;$('rel-ai-status').textContent='Preparando uma alternativa… Pode levar até 30 segundos.';try{const result=await B.api('relationship-ai',{personId:t.person_id,taskId:t.id,currentMessage:original});if(messageTask?.id!==t.id||!editor.open)return;if(text.value===original){text.value=result.text;updateLink();}else{$('rel-ai-status').textContent='Seu texto foi preservado porque você continuou editando.';return;}$('rel-ai-status').textContent=result.source==='ai'?'Texto revisado com IA. Confira e ajuste antes de enviar.':'Modelo personalizado disponível. '+({not_configured:'A IA ainda não está configurada.',invalid_model:'A IA está indisponível no momento.',timeout:'A IA demorou a responder. Você pode usar este texto.',rate_limited:'Aguarde um momento antes de pedir outra sugestão.',quota_unavailable:'O limite da IA foi atingido. Você pode usar este texto.',provider_unavailable:'A IA está indisponível no momento.',invalid_response:'A sugestão não pôde ser aproveitada. O modelo original foi mantido.',edited_template_preserved:'Seu texto editado foi preservado.'}[result.reason]||'Seu texto foi preservado.');}catch(error){$('rel-ai-status').textContent='A sugestão original foi mantida. '+error.message;}finally{if(button.isConnected)button.disabled=false;}};
 }
 function sentDateForm(t){return `<form id="rel-sent-form">${field('Em que data você enviou a mensagem? *',dateInput('sentDate',today(),'required max="'+today()+'"'),'A data deve ser a do envio real. Este registro não envia nada pelo WhatsApp.')}<div class="rel-form-actions"><button class="btn secondary" id="rel-message-confirm-sent" ${t.can_message===false?'disabled':''}>Registrar envio</button></div></form>`;}
 function bindSentDate(t,message){const form=$('rel-sent-form');const requestId=crypto.randomUUID();form.onsubmit=event=>{event.preventDefault();if(t.can_message===false)return;const date=form.elements.sentDate.value;if(!date||date>today())return;const text=message?.();submit(form,'relationship-task',{id:t.id,version:t.version,action:'sent',requestId,date,manualRecord:true,...(typeof text==='string'?{message:text}:{})},'Mensagem registrada como enviada.');};}
 function markSent(t){if(t.can_message===false)return;if(modal('Registrar mensagem enviada',sentDateForm(t))===false)return;bindSentDate(t);}
 host.addEventListener('toggle',event=>{if(event.target.hasAttribute('data-rel-advanced'))weekAdvanced=event.target.open;},true);
 host.addEventListener('input',event=>{
  if(event.target.matches('.rel-board-scrollbar')){$('rel-crm-board').scrollLeft=event.target.valueAsNumber;return;}
  if(event.target.id==='rel-search'){query=event.target.value;queries.set(active,query);const pos=event.target.selectionStart;paint();$('rel-search')?.focus();$('rel-search')?.setSelectionRange(pos,pos);}
 });
 host.addEventListener('change',event=>{if(event.target.matches('[data-rel-stage-move]')){void moveStage(event.target.dataset.relStageMove,event.target.value,true);return;}if(event.target.id==='rel-patient-status')patientStatus=event.target.value;else if(event.target.id==='rel-patient-stage')patientStage=event.target.value;else if(event.target.id==='rel-patient-type')patientTypeFilter=event.target.value;else if(event.target.id==='rel-board-scope')boardScope=event.target.value;else if(event.target.id==='rel-task-status')taskStatusFilter=event.target.value;else if(event.target.id==='rel-due-filter')selectedGroup=event.target.value;else if(event.target.id==='rel-owner-filter')ownerFilter=event.target.value;else return;shown.clear();paint();});
 async function handleClick(event){const target=event.target.closest('button');if(!target)return;
  if(target.dataset.relBoardScroll){
   const board=$('rel-crm-board');
   const lane=board.querySelector('.rel-crm-column');
   if(lane){
    const stride=lane.getBoundingClientRect().width+parseFloat(getComputedStyle(board).columnGap);
    const behavior=matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';
    board.scrollBy({left:stride*Number(target.dataset.relBoardScroll),behavior});
   }
   return;
  }
  if(target.hasAttribute('data-rel-board-menu')){toggleBoardMenu(target);return;}
  if(target.hasAttribute('data-rel-stage-grip')&&event.detail===0){
   toggleBoardMenu(target.closest('.rel-board-card').querySelector('[data-rel-board-menu]'));
   return;
  }
  target.closest('.rel-board-menu')?.hidePopover();
  if(target.hasAttribute('data-rel-refresh')){try{await B.load();await refresh();}catch{}};
  if(target.hasAttribute('data-rel-group')){selectedGroup=target.dataset.relGroup;taskStatusFilter='pending';shown.clear();paint();}
  if(target.hasAttribute('data-rel-week-cell')){const [category,date]=target.dataset.relWeekCell.split(':');weekGridCell={category,date};shown.clear();paint();}
  if(target.hasAttribute('data-rel-week-cell-clear')){weekGridCell=null;shown.clear();paint();}
  if(target.hasAttribute('data-rel-week-mode')){weekMode=target.dataset.relWeekMode;paint();}
  if(target.hasAttribute('data-rel-reset-filters')){query='';queries.delete(active);weekStage='';selectedGroup='all';ownerFilter='';patientTypeFilter='all';taskStatusFilter='pending';weekGridCell=null;shown.clear();paint();}
  if(target.hasAttribute('data-rel-stage-filter')){weekStage=target.dataset.relStageFilter;shown.clear();paint();}
  
  if(target.dataset.relMore){shown.set(target.dataset.relMore,(shown.get(target.dataset.relMore)||8)+16);paint();}
  if(target.dataset.relPatient)await openPatient(target.dataset.relPatient,target.dataset.relOpenTab);
  if(target.dataset.relPatientEdit&&await openPatient(target.dataset.relPatientEdit))enterEdit();
  if(target.hasAttribute('data-rel-edit-chart'))enterEdit();
  if(target.hasAttribute('data-rel-finish-edit')){navigateDetail(editReturn);dialog.querySelector('[data-rel-edit-chart]')?.focus();}
  if(target.dataset.relEditArea&&detailTab==='edit'&&editAreas.some(([id])=>id===target.dataset.relEditArea)){
   editArea=target.dataset.relEditArea;paintDetail();dialog.querySelector('[data-rel-edit-area="'+editArea+'"]')?.focus();
  }
  if(target.hasAttribute('data-rel-new-patient'))basicEditor(true);
  if(target.hasAttribute('data-rel-delete-patient'))return deletePatientEditor();
  if(target.hasAttribute('data-rel-restore-patient'))restorePatientEditor();
  if(target.hasAttribute('data-rel-profile')||target.hasAttribute('data-rel-classification'))profileEditor();
  if(target.hasAttribute('data-rel-preference')){if(profileEditor()===false)return;const preference=editor.querySelector('[name=contactPreference]');preference?.closest('details')?.setAttribute('open','');preference?.focus();}
  if(target.hasAttribute('data-rel-note'))appendNoteEditor();
  if(target.dataset.relScheduleTask){const t=task(target.dataset.relScheduleTask);if(t)answerEditor(t,'scheduled');}
  if(target.dataset.relCancelTask){const t=task(target.dataset.relCancelTask);if(t)cancelTaskEditor(t);}
  if(target.dataset.relNoteTask){const t=task(target.dataset.relNoteTask);if(t){if(!await openPatient(t.person_id))return;detailTab='relationship';paintDetail();appendNoteEditor();}}
  if(target.dataset.relPlanTask){const t=task(target.dataset.relPlanTask);if(t){if(!await openPatient(t.person_id))return;detailTab='relationship';paintDetail();planEditor();}}
  if(target.hasAttribute('data-rel-edit-patient')){
   basicEditor(false);
   if(target.hasAttribute('data-rel-focus-notes')){const notes=$('rel-basic-form')?.elements.notes;notes?.closest('details')?.setAttribute('open','');notes?.focus();}
  }
  if(target.hasAttribute('data-rel-imported-offer')){
   const offer=detail?.importedOffers?.[Number(target.dataset.relImportedOffer)];
   if(offer&&target.dataset.relImportedAction==='contact')planEditor(false,offer);
   if(offer?.catalogId&&target.dataset.relImportedAction==='proposal')chart?.catalogProposal?.(offer);
  }
  if(target.hasAttribute('data-rel-procedure')){
   procedureEditor(target.dataset.relProcedure);
   if(target.hasAttribute('data-rel-focus-amount'))$('rel-procedure-form')?.elements.amount?.focus();
  }
  if(target.hasAttribute('data-rel-quote'))quoteEditor(target.dataset.relQuote);
  if(target.hasAttribute('data-rel-plan'))planEditor(false);
  if(target.hasAttribute('data-rel-campaign'))planEditor(true);
  for(const [attr,handler]of [['relMessage',messageEditor],['relAnswer',answerEditor],['relLater',laterEditor],['relEditTask',editTask],['relSent',markSent]])if(target.dataset[attr]){const value=task(target.dataset[attr]);if(value)await handler(value);}
 }
 host.addEventListener('click',event=>{handleClick(event).catch(error=>notice(error.message,true));});dialog.addEventListener('click',event=>{handleClick(event).catch(error=>B.toast(error.message));});
 chart=globalThis.GeanePatientChartUI?.install({...B,dialog,editor,detail:()=>detail,data:()=>data,field,today,money,fmt,modal,submit,saved,procedureEditor,async afterPatientArchive(){dialog.close();await B.load();await refresh();B.toast('Paciente arquivada. Histórico preservado.');},setTab(tab){navigateDetail(tab);}});
 window.addEventListener('geane:open-patient',event=>{const personId=event.detail?.personId;if(typeof personId!=='string'||!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(personId))return;openPatient(personId).then(opened=>{if(opened){navigateDetail(event.detail?.tab||'summary');const {appointmentId,newAppointment,on}=event.detail||{};
   if(appointmentId)chart?.focusAppointment?.(appointmentId);
   if(newAppointment&&B.canWrite?.()!==false)chart?.editAppointment?.('',/^\d{4}-\d{2}-\d{2}$/.test(on||'')?{scheduledOn:on}:{});
   const protocolId=event.detail?.protocolId;if(typeof protocolId==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(protocolId)){const card=dialog.querySelector('[data-custom-protocol="'+protocolId+'"]');const group=card?.closest('details');if(group)group.open=true;card?.scrollIntoView?.({block:'start'});card?.querySelector('[data-chart-custom-protocol]')?.focus({preventScroll:true});}}}).catch(error=>B.toast(error.message));});
 window.addEventListener('geane:plan-followup',event=>{
  const {personId,title,date}=event.detail||{};
  if(typeof personId!=='string'||!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(personId))return;
  openPatient(personId,'relationship').then(opened=>{if(opened)planEditor(false,{name:title},{scheduledOn:date,reason:'Retomar conversa'});}).catch(error=>B.toast(error.message));
 });
 window.addEventListener('resize',()=>{if(dialog.open)layoutPatientHeading();});
 /* I22: sem polling próprio — a sincronização é feita pelo agendador único
    de public/app.js (scheduleSyncCycle), que chama pollSync e invalida as
    visões; este módulo só reage via refresh()/invalidate(). */
 return {render(view){if(active===BOARD)boardScroll=host.querySelector('.rel-crm-board')?.scrollLeft??boardScroll;if(![WEEK,PATIENTS,BOARD,RULES,CLUBS].includes(view)){active=null;host.classList.add('hidden');return false;}const entering=active!==view;display(view);if(!editor.open){if(data&&view!==BOARD&&(stale||entering))host.innerHTML='<p class="rel-loading" role="status">Atualizando pacientes…</p>';else paint();}if((!data||stale||entering)&&!editor.open)refresh().catch(reportRefreshError);return true;},refresh,invalidate,hasUnsavedChanges(){return modalDirty&&editor.open;},canRefresh(){return !dialog.open&&!editor.open&&!saving&&!stageDrag&&!stageMoving;},clear(){finishStageDrag(null,false);editorErrorObserver.disconnect();dialogCurrency?.clear();editorCurrency?.clear();confirmBox.remove();},state:()=>data,taskCard,handleAction(event){return handleClick(event);},ensureData(){if(data)return Promise.resolve(data);if(loading)return loading;return refresh().catch(()=>null);}};
}};
