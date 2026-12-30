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
 const WEEK='relationship-week',POST='relationship-post',PATIENTS='relationship-patients',BOARD='relationship-board',BIRTHDAYS='relationship-birthdays',RULES='relationship-settings',CLUBS='relationship-clubs',DOCS='documentos',GROUPS=[['overdue','Vencidas'],['today','Hoje'],['week','Esta semana'],['upcoming','Próximas'],['undated','Sem data definida']];
 let data=null,loading=null,active=WEEK,query='',weekStage='',patientStatus='active',selectedGroup='priority',boardScope='all',boardScroll=0,patientStage='',patientTypeFilter='all',stageMoving=false,stageDrag=null,weekMode='grouped',taskStatusFilter='pending',postFilter='pending',ownerFilter='',detail=null,detailTab='visao-geral',modalDirty=false,saving=false,messageTask=null,generation=0,stale=true,dataGeneration=0,refreshQueued=false,weekGridCell=null,birthdayMonth=null;
 const shown=new Map(),pending=new Set(),detailPanels=new Map(),queries=new Map();let chart=null,detailSection=null,detailReturn=null,weekAdvanced=false;
 // Cobrança dos clubes: parcelamentos do financeiro (cobrados pelo Asaas).
 let clubFinance=null,clubFinanceLoading=null;
 let docsPending=null,docsPendingError='',docsPendingLoading=false;

 const editAreas=[['registration','Cadastro'],['care','Atendimentos'],['financial','Valores e pagamentos'],['relationship','Relacionamento'],['documents','Documentos e propostas']];
 let editArea='registration',editReturn='visao-geral';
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
 // Visão geral (tela 01, Geane 10/12/2026): as abas novas são Visão geral,
 // Prontuário, Planejamento, Financeiro, Documentos e Relacionamento. Os
 // nomes antigos continuam funcionando como atalhos para não quebrar links
 // e botões existentes. A Execução não tem aba própria no mockup: fica
 // dentro do Prontuário, na seção "Execução", e a Geane vai dizer onde ela
 // fica em definitivo.
 const detailLocations={edit:['edit'],summary:['visao-geral'],'visao-geral':['visao-geral'],dados:['prontuario'],prontuario:['prontuario'],care:['prontuario','execucao'],personal:['prontuario'],anamnesis:['prontuario'],documentos:['documentos'],approval:['planejamento','quotes'],planejamento:['planejamento'],execution:['prontuario','execucao'],execucao:['prontuario','execucao'],contracts:['planejamento','contracts'],protocols:['planejamento','contracts'],relationship:['relacionamento'],relacionamento:['relacionamento'],financial:['financeiro'],financeiro:['financeiro'],documents:['documentos'],appointments:['prontuario','execucao'],procedures:['prontuario','execucao'],clubs:['prontuario','execucao'],quotes:['planejamento','quotes'],proposals:['planejamento'],planning:['planejamento'],payments:['financeiro','payments'],history:['relacionamento','history']};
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
 // Selos do cabeçalho da ficha como no mockup da Geane (10/12/2026):
 // clube, "Recorrente" (quem tem clube ativo) e "VIP" — rótulos curtos,
 // só na ficha; os rótulos completos do sistema continuam nas listas.
 const fichaSeals=p=>{
  const ids=(p.badges||[]).map(badge=>badge.id||badge),out=[];
  if(ids.includes('botox'))out.push(`<span class="rel-seal ficha-seal-club">${B.icon('users')}Clube do Botox</span>`);
  if(ids.includes('skin'))out.push(`<span class="rel-seal ficha-seal-club">${B.icon('users')}Clube da Pele em Dia</span>`);
  if(ids.includes('botox')||ids.includes('skin'))out.push('<span class="rel-seal ficha-seal-recorrente">Recorrente</span>');
  if(ids.includes('vip'))out.push('<span class="rel-seal ficha-seal-vip">VIP</span>');
  return out.join('');
 };
 function formatPhone(value){const digits=String(value||'').replace(/\D/g,'');if(digits.length===11)return '('+digits.slice(0,2)+') '+digits.slice(2,7)+'-'+digits.slice(7);if(digits.length===10)return '('+digits.slice(0,2)+') '+digits.slice(2,6)+'-'+digits.slice(6);return value||'';}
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
 function modal(title,content,options={}){if(editor.open&&modalDirty&&!options.force&&!confirm('Há alterações ainda não salvas. Deseja descartá-las?'))return false;modalDirty=false;messageTask=null;editor.classList.toggle('rel-editor-compact',!!options.compact);editor.classList.toggle('rel-editor-sheet',options.compact==='sheet');editor.innerHTML=`<header><div><span class="chart-page-kicker">${options.compact===true?'Aviso rápido':'EstetikHub · Ficha da paciente'}</span><h2 id="relationship-editor-title">${esc(title)}</h2></div><button type="button" class="btn secondary chart-page-back" data-rel-editor-close aria-label="Voltar para a ficha">${B.icon('arrow')}Voltar</button></header><div class="rel-editor-body">${content}<p id="rel-editor-error" class="form-error" role="alert"></p></div>`;if(!editor.open)editor.showModal();return true;}
 async function closeEditor(){if(saving)return;if(modalDirty&&!(await askConfirm('Há alterações ainda não salvas. Deseja descartá-las?')))return;modalDirty=false;editor.close();}
 editor.addEventListener('close',()=>{if(stale)void refresh().catch(reportRefreshError);B.synchronize?.();});dialog.addEventListener('close',()=>{if(detailReturn?.isConnected)detailReturn.focus({preventScroll:true});B.synchronize?.();});editor.addEventListener('input',()=>{modalDirty=true;});editor.addEventListener('change',()=>{modalDirty=true;});editor.addEventListener('cancel',event=>{if(saving){event.preventDefault();return;}if(modalDirty){event.preventDefault();void askConfirm('Há alterações ainda não salvas. Deseja descartá-las?').then(ok=>{if(ok){modalDirty=false;editor.close();}});}});
 dialog.addEventListener('cancel',event=>{if(saving)event.preventDefault();});
 editor.addEventListener('click',event=>{if(event.target.closest('[data-rel-editor-close]'))void closeEditor();const price=event.target.closest('[data-rel-linked-price]');if(price)chart?.editContract?.(price.dataset.relLinkedPrice);});
 dialog.addEventListener('click',event=>{if(event.target.closest('[data-rel-detail-close]')&&!saving)dialog.close();
  const newRecord=event.target.closest('[data-rel-new-clinical-record]');
  if(newRecord){newClinicalRecordModal();return;}
  const newProntuario=event.target.closest('[data-prontuario-new]');
  if(newProntuario){newClinicalRecordModal(newProntuario.dataset.prontuarioPreselect||null);return;}
  // Painel lateral do Prontuário (mockup): escolhe o contratado e abre o
  // mesmo formulário do picker; "Outro registro clínico" abre sem pré-seleção.
  const railStart=event.target.closest('[data-rail-start-record]');
  if(railStart){const checked=dialog.querySelector('input[name="ficha-rail-pick"]:checked');if(!checked){notice('Escolha um tratamento contratado ou "Outro registro clínico".');return;}if(checked.value==='other'){newClinicalRecordModal();return;}const item=contractedPickerItems().find(row=>row.key===checked.value);newClinicalRecordModal(item?item.key:null);return;}
  const railBack=event.target.closest('[data-rail-protocol-back]');
  if(railBack){dialog.querySelector('.ficha-pront-protocols')?.scrollIntoView({block:'nearest'});return;}
  const preNone=event.target.closest('[data-prontuario-pre-none]');
  if(preNone){void confirmPreAttendanceNone(preNone).catch(error=>showPreAttendanceError(error));return;}
  const preChange=event.target.closest('[data-prontuario-pre-change]');
  if(preChange){preAttendanceChangeModal();return;}
  const preDismiss=event.target.closest('[data-prontuario-pre-dismiss]');
  if(preDismiss){preAttendanceFlash=null;paintDetail();return;}
  const preTerms=event.target.closest('[data-prontuario-pre-terms]');
  if(preTerms){void preparePreAttendanceTerms(preTerms).catch(error=>showPreAttendanceError(error));return;}
  const preAnamnesis=event.target.closest('[data-prontuario-pre-anamnesis]');
  if(preAnamnesis){void chart?.openAnamnesisUpdate?.('Atualize a anamnese do ciclo anual e colha a assinatura da paciente.').catch(error=>showPreAttendanceError(error));return;}
  const auth=event.target.closest('[data-prontuario-auth]');
  if(auth){photoAuthorizationModal(auth.dataset.prontuarioAuth);return;}
  const draftContinue=event.target.closest('[data-prontuario-draft-continue]');
  if(draftContinue){const draft=clinicalDrafts.find(row=>row.id===draftContinue.dataset.prontuarioDraftContinue);if(draft){clinicalSelection=draft.selection;clinicalRecordFormModal(draft);}return;}
  const draftDiscard=event.target.closest('[data-prontuario-draft-discard]');
  if(draftDiscard){clinicalDrafts=clinicalDrafts.filter(row=>row.id!==draftDiscard.dataset.prontuarioDraftDiscard);paintDetail();notice('Rascunho descartado.');return;}
  const dismissSaved=event.target.closest('[data-prontuario-dismiss-saved]');
  if(dismissSaved){prontuarioSavedFlash=null;paintDetail();return;}
  const tab=event.target.closest('[data-rel-detail-tab]');if(tab){
  const {focusAppointment,focusContract}=tab.dataset;
  navigateDetail(tab.dataset.relDetailTab);
  const contract=focusContract&&[...dialog.querySelectorAll('[data-contract-control]')].find(node=>node.dataset.contractControl===focusContract);
  if(contract){contract.scrollIntoView?.({block:'nearest'});contract.focus({preventScroll:true});}
  else if(focusAppointment)chart?.focusAppointment?.(focusAppointment);
  else dialog.querySelector('.rel-detail-tabs [aria-pressed=true]')?.focus({preventScroll:true});
 }});
 function invalidate(){stale=true;dataGeneration++;docsPending=null;}
 async function refresh(){
  if(loading){if(stale)refreshQueued=true;return loading;}const token=dataGeneration;
  if(stageDrag||stageMoving)return data; loading=B.api('relationship-state').then(value=>{if(token!==dataGeneration){stale=true;refreshQueued=true;return value;}if(stageDrag||stageMoving||editor.open&&modalDirty&&!saving){stale=true;return value;}data=value;stale=false;if([WEEK,POST,PATIENTS,BOARD,BIRTHDAYS,RULES,CLUBS].includes(active))paint();return value;}).catch(error=>{if([WEEK,POST,PATIENTS,BOARD,BIRTHDAYS,RULES,CLUBS].includes(active)&&!editor.open){host.innerHTML=([WEEK,POST,BOARD,BIRTHDAYS].includes(active)?relationshipNav(active):'')+`<div class="rel-empty" role="alert"><h2>Não foi possível carregar o relacionamento.</h2><p>${esc(error.message)}</p><button type="button" class="btn secondary" data-rel-refresh>Tentar novamente</button></div>`;}throw error;}).finally(()=>{loading=null;if(refreshQueued){refreshQueued=false;if(!editor.open)void refresh().catch(reportRefreshError);}});return loading;
 }

 function display(view){active=view;query=queries.get(view)||'';for(const id of ['source-tabs','stats','records-section','backup-section','priority-dashboard','workflow-section','operations-section','recovery-section'])$(id)?.classList.add('hidden');host.classList.remove('hidden');$('new-record')?.classList.add('hidden');$('export')?.classList.add('hidden');document.querySelector('.view-switch')?.classList.add('hidden');$('page-title').textContent=[WEEK,POST,BOARD,BIRTHDAYS].includes(view)?'Relacionamento':view===RULES?'Regras do CRM':view===CLUBS?'Planos de Recorrência':view===DOCS?'Documentos':'Pacientes';$('breadcrumb').textContent=$('page-title').textContent;$('page-subtitle').textContent=view===POST?'Contatos pós-procedimento: o que falta fazer, o que foi realizado e o que não foi.':view===BIRTHDAYS?'Quem faz aniversário no mês, por dia — com o crédito do Clube do Botox.':[WEEK,BOARD].includes(view)?'Organize as fases do CRM e acompanhe contatos e campanhas.':view===RULES?'Cadências e critérios usados no acompanhamento.':view===CLUBS?'Quantos pacientes fazem parte de cada plano de cuidado planejado por 1 ano.':view===DOCS?'':'Encontre, consulte e cadastre fichas de pacientes.';}
 function paint(){
  host.classList.toggle('rel-board-view',active===BOARD);
  if(active===DOCS){paintDocuments();return;}
  if(!data){host.innerHTML='<p class="rel-loading" role="status">Organizando seus contatos…</p>';return;}
  if(active===WEEK)paintWeek();else if(active===POST)paintPost();else if(active===BOARD)paintBoard();else if(active===BIRTHDAYS)paintBirthdays();else if(active===RULES)paintRules();else if(active===CLUBS)paintClubs();else paintPatients();
 }
 // Documentos (menu lateral, Geane 30/12/2026): tudo que falta a
 // profissional assinar, de todas as pacientes. Sem textinho.
 async function loadDocumentsPending(){
  if(docsPendingLoading)return;docsPendingLoading=true;docsPendingError='';
  try{const result=await B.api('patient-chart-documents-pending');docsPending=result.items||[];}
  catch(error){docsPendingError=error.message||'Não foi possível carregar os documentos.';}
  finally{docsPendingLoading=false;if(active===DOCS)paintDocuments();}
 }
 function paintDocuments(){
  if(docsPending===null&&!docsPendingError){host.innerHTML='<p class="rel-loading" role="status">Carregando documentos…</p>';void loadDocumentsPending();return;}
  if(docsPendingError){host.innerHTML=`<div class="rel-empty" role="alert"><p>${esc(docsPendingError)}</p><button type="button" class="btn secondary" data-rel-docs-retry>Tentar novamente</button></div>`;return;}
  const rows=docsPending||[];
  host.innerHTML=`<section class="rel-detail-section"><h2>Aguardando assinatura do profissional (${rows.length})</h2>${rows.length?`<div class="doc-pending-list">${rows.map(row=>`<article class="doc-pending-row"><div class="doc-pending-info"><h4>${esc(row.patientName||'Paciente')}</h4><p>${esc(row.title||'Documento')}</p></div><div class="doc-pending-actions"><button type="button" class="btn primary" data-rel-doc-sign="${esc(row.id)}" data-rel-doc-person="${esc(row.personId)}">Assinar aqui</button><button type="button" class="btn secondary" data-rel-doc-open="${esc(row.personId)}">Abrir ficha</button></div><div class="doc-pending-status"><span class="chart-status pending">Aguardando assinatura do profissional</span></div></article>`).join('')}</div>`:'<p class="rel-muted">Nada aguardando sua assinatura.</p>'}</section>`;
 }
 function paintRules(){
  // Auditoria 14/12/2026: nomes humanos no lugar dos códigos D
  // (pedido da Geane de 09/12 — "D15" não diz nada para quem lê).
  const diasDepois=n=>n===0?'no dia do procedimento':n===1?'1 dia depois':n+' dias depois';
  const emDias=n=>n===0?'no mesmo dia':n===1?'em 1 dia':'em '+n+' dias';
  host.innerHTML=`<details class="rel-detail-section routine-crm-guide"><summary>Como o CRM organiza os contatos</summary></details><section class="rel-detail-section"><h2>Acompanhamentos por procedimento</h2><div class="rel-rules-grid">${(data.procedure_catalog||[]).map(c=>{const cad=c.cadence,cadParts=[];if(cad?.posDias?.length)cadParts.push('mensagens pós-procedimento '+cad.posDias.map(diasDepois).join(', '));if(cad?.avisoVencimentoDias!=null)cadParts.push('aviso de vencimento '+emDias(cad.avisoVencimentoDias));if(cad?.retornoDias!=null)cadParts.push('retorno '+emDias(cad.retornoDias));if(cad?.novaSessaoDias!=null)cadParts.push('nova sessão '+emDias(cad.novaSessaoDias));return `<article class="rel-task-card"><h3>${esc(c.label)}</h3><p>${c.step_purposes?.length?c.step_purposes.map(step=>diasDepois(step.offset_days)+' · '+({assistencial:'Assistencial',acompanhamento:'Acompanhamento',manutencao:'Manutenção'}[step.purpose]||'Acompanhamento')).join(', '):c.days?.length?c.days.map(diasDepois).join(', '):'Cadência definida manualmente'}${c.id==='botox'?' · o retorno de 15 dias pode ser ajustado até 28 dias':''}</p><p>Manutenção: ${cad?.novaSessaoDias!=null?emDias(cad.novaSessaoDias):c.maintenance_months?c.maintenance_months+' meses':c.maintenance_days?emDias(c.maintenance_days):'conforme avaliação'}${c.maintenance_purpose?' · Manutenção':''}</p>${cadParts.length?`<p class="rel-cadence-custom">Cadência personalizada: ${esc(cadParts.join(' · '))} — editada por você.</p>`:''}<button type="button" class="btn secondary" data-rel-edit-cadence="${esc(c.id)}">Editar cadência</button></article>`;}).join('')}</div></section><details class="rel-detail-section routine-crm-guide"><summary>Fases e acompanhamento clínico</summary></details>`;}
 function cadenceEditor(procedureId){
  const entry=(data.procedure_catalog||[]).find(item=>item.id===procedureId);
  if(!entry)return;
  const cadence=entry.cadence||{};
  const purposeOptions=selected=>[['assistencial','Assistencial'],['acompanhamento','Acompanhamento'],['manutencao','Manutenção'],['comercial','Comercial'],['relacionamento','Relacionamento']].map(([value,label])=>`<option value="${value}" ${value===selected?'selected':''}>${label}</option>`).join('');
  const steps=(entry.step_purposes||[]).map(step=>({dias:step.offset_days,finalidade:step.purpose,mensagem:step.mensagem??step.mensagem_padrao??'',padrao:step.mensagem_padrao??''}));
  if(!steps.length)steps.push({dias:1,finalidade:'acompanhamento',mensagem:'',padrao:''});
  const stepRow=(step,index)=>`<fieldset class="rel-cadence-step" data-cadence-step><legend>Etapa ${index+1}</legend>${field('Dias depois do procedimento *','<input type="number" name="dias" min="0" max="365" step="1" required value="'+step.dias+'">')}${field('Finalidade','<select name="finalidade">'+purposeOptions(step.finalidade)+'</select>')}${field('Mensagem desta etapa','<textarea name="mensagem" rows="4" maxlength="2000" placeholder="Escreva a mensagem que a paciente vai receber.">'+esc(step.mensagem)+'</textarea>')}<button type="button" class="btn secondary" data-cadence-remove>Remover esta etapa</button></fieldset>`;
  const formHtml=`<form id="rel-cadence-form"><p><strong>${esc(entry.label)}</strong></p><div id="rel-cadence-steps">${steps.map(stepRow).join('')}</div><button type="button" class="btn secondary" data-cadence-add>Adicionar etapa</button><hr>${field('Aviso de vencimento (dias)','<input type="number" name="avisoVencimentoDias" min="0" max="730" step="1" value="'+(cadence.avisoVencimentoDias??'')+'">')}${field('Retorno (dias)','<input type="number" name="retornoDias" min="0" max="730" step="1" value="'+(cadence.retornoDias??'')+'">')}${field('Nova sessão (dias)','<input type="number" name="novaSessaoDias" min="0" max="730" step="1" value="'+(cadence.novaSessaoDias??'')+'">')}<div class="rel-form-actions"><button type="button" class="btn secondary" data-cadence-reset>Voltar ao padrão</button><button class="btn primary">Salvar cadência</button></div></form>`;
  if(modal('Editar cadência — '+entry.label,formHtml)===false)return;
  const form=$('rel-cadence-form'),stepsHost=$('rel-cadence-steps');
  const collectSteps=()=>{const rows=[...stepsHost.querySelectorAll('[data-cadence-step]')];rows.forEach((row,index)=>{steps[index]={dias:Number(row.querySelector('[name="dias"]').value)||0,finalidade:row.querySelector('[name="finalidade"]').value||'acompanhamento',mensagem:row.querySelector('[name="mensagem"]').value,padrao:steps[index]?.padrao??''};});steps.length=rows.length;};
  const renderSteps=()=>{stepsHost.innerHTML=steps.map(stepRow).join('');};
  stepsHost.addEventListener('click',event=>{
    const remove=event.target.closest('[data-cadence-remove]');
    if(!remove)return;
    collectSteps();
    const row=remove.closest('[data-cadence-step]');
    const index=[...stepsHost.querySelectorAll('[data-cadence-step]')].indexOf(row);
    if(index>=0)steps.splice(index,1);
    if(!steps.length)steps.push({dias:1,finalidade:'acompanhamento',mensagem:'',padrao:''});
    renderSteps();
  });
  form.querySelector('[data-cadence-add]').addEventListener('click',()=>{
    collectSteps();
    const last=steps[steps.length-1];
    steps.push({dias:last?last.dias+7:1,finalidade:'acompanhamento',mensagem:'',padrao:''});
    renderSteps();
    stepsHost.querySelector('[data-cadence-step]:last-child [name="dias"]')?.focus();
  });
  form.querySelector('[data-cadence-reset]').addEventListener('click',async ()=>{
    const item=(data.clinic_catalog||[]).find(row=>(row.data?.procedureKey??row.procedureKey)===entry.id);
    if(!item||!item.data?.cadencia){notice('Esta cadência já está no padrão.');return;}
    if(!(await askConfirm('Voltar ao padrão apaga a cadência personalizada de '+entry.label+'. Continuar?','Voltar ao padrão')))return;
    submit(form,'clinic-catalog-save',{id:item.id,version:item.version,requestId:crypto.randomUUID(),data:{...(item.data||{}),cadencia:null}},'Cadência voltou ao padrão.');
  });
  form.onsubmit=event=>{
    event.preventDefault();
    collectSteps();
    const error=$('rel-editor-error');
    const days=steps.map(step=>step.dias);
    if(!steps.length||days.some(dia=>!Number.isInteger(dia)||dia<0||dia>365)||new Set(days).size!==days.length){error.textContent='Confira os dias das etapas: números inteiros de 0 a 365, sem repetir.';return;}
    const numOrNull=name=>{const raw=form.elements[name]?.value;return raw===''||raw==null?null:Number(raw);};
    const aviso=numOrNull('avisoVencimentoDias'),retorno=numOrNull('retornoDias'),nova=numOrNull('novaSessaoDias');
    if([aviso,retorno,nova].some(value=>value!=null&&(!Number.isInteger(value)||value<0||value>730))){error.textContent='Confira os dias de aviso, retorno e nova sessão (0 a 730).';return;}
    const passos=steps.map(step=>({dias:step.dias,finalidade:step.finalidade||null,mensagem:step.mensagem.trim()&&step.mensagem.trim()!==step.padrao?step.mensagem.trim():null}));
    const cadence={posDias:days,avisoVencimentoDias:aviso,retornoDias:retorno,novaSessaoDias:nova,passos};
    const item=(data.clinic_catalog||[]).find(row=>(row.data?.procedureKey??row.procedureKey)===entry.id);
    const body=item
      ?{id:item.id,version:item.version,requestId:crypto.randomUUID(),data:{...(item.data||{}),cadencia:cadence}}
      :{id:'clinic-'+crypto.randomUUID(),version:0,requestId:crypto.randomUUID(),data:{name:entry.label,type:'procedure',procedureKey:entry.id,price:null,sessions:null,clubKind:null,description:'',active:true,minutes:null,marginPercent:null,otherCostsCents:null,insumos:[],cadencia:cadence}};
    submit(form,'clinic-catalog-save',body,'Cadência salva. As próximas mensagens seguem a nova cadência.');
  };
 }
 const ownerId=row=>row.owner_id||patient(row.person_id||row.id)?.owner_id||'';
 const ownerName=id=>(B.state?.().users||data?.users||[]).find(user=>user.id===id)?.name||data?.patients.find(p=>p.owner_id===id)?.owner_name||(id?'Responsável cadastrado':'Sem responsável');
 const ownerChoices=()=>[...new Set((data?.patients||[]).filter(p=>!p.archived).map(ownerId).filter(Boolean))].map(id=>[id,ownerName(id)]).sort((a,b)=>a[1].localeCompare(b[1],'pt-BR'));
 const contactStatus=t=>t.response||t.response_on?'responded':t.status==='sent'?'sent':t.status==='cancelled'?'cancelled':t.status==='expired'?'expired':'pending';
 const contactStatusLabel=t=>({pending:'Pendente',sent:'Mensagem enviada',responded:'Resposta registrada',cancelled:'Cancelado',expired:'Expirada'}[contactStatus(t)]);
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

 // Abas do Relacionamento: todas são rotas de verdade (data-view).
 // Pós-procedimento e Aniversariantes eram abas internas sem rota
 // (17/12/2026): ao salvar (marcar Realizado/Não realizado), o
 // recarregamento do app renderizava a rota da URL — Contatos — e a
 // Geane caía fora da aba. Com rota própria, salvar e sincronizar
 // mantêm a aba aberta.
 function relationshipNav(current){
  const items=[[WEEK,'Contatos'],[POST,'Pós-procedimento'],[BOARD,'Kanban'],[BIRTHDAYS,'Aniversariantes do mês'],['campaigns','Campanhas'],[RULES,'Regras']];
  return '<nav class="routine-context-nav" aria-label="Relacionamento">'+items.map(([route,label])=>`<button type="button" data-view="${route}"${current===route?' aria-current="page"':''}>${label}</button>`).join('')+'</nav>';
 }
 const relLib=()=>globalThis.GeaneRelationshipLib||{};
 const MONTH_NAMES=['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
 const monthLabel=(year,month)=>MONTH_NAMES[month-1][0].toUpperCase()+MONTH_NAMES[month-1].slice(1)+' de '+year;
 function paintBirthdays(){
  const lib=relLib(),rule=lib.birthdayCreditRule?lib.birthdayCreditRule(data.clinic_catalog||[]):{amount:200,validity:'birthday-month',excluded:['limpeza de pele']};
  if(!birthdayMonth)birthdayMonth=today().slice(0,7);
  const [year,month]=birthdayMonth.split('-').map(Number);
  const result=lib.birthdaysForMonth?lib.birthdaysForMonth(data.patients||[],year,month,today()):(()=>{const lastDay=new Date(Date.UTC(year,month,0)).getUTCDate(),rows=[];let withBirthDate=0,withoutBirthDate=0;for(const patient of data.patients||[]){if(patient.archived)continue;const birth=patient.birth_date||patient.birthDate;if(!/^\d{4}-\d{2}-\d{2}$/.test(birth||'')){withoutBirthDate++;continue;}withBirthDate++;if(Number(birth.slice(5,7))!==month)continue;const day=Math.min(Number(birth.slice(8,10)),lastDay),occurrence=year+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0');rows.push({patient,birthDate:birth,day,occurrence,adjusted:day!==Number(birth.slice(8,10)),diffDays:Math.round((Date.parse(occurrence+'T12:00:00Z')-Date.parse(today()+'T12:00:00Z'))/86400000),botoxClub:Boolean(patient.club_botox)||(patient.club_memberships||[]).some(m=>m.kind==='botox')});}rows.sort((a,b)=>a.day-b.day||a.patient.name.localeCompare(b.patient.name,'pt-BR'));return {rows,withBirthDate,withoutBirthDate,lastDay};})();
  const rows=result.rows,clubCount=rows.filter(row=>row.botoxClub).length;
  const prev=new Date(Date.UTC(year,month-2,1)),next=new Date(Date.UTC(year,month,1));
  const prevKey=prev.toISOString().slice(0,7),nextKey=next.toISOString().slice(0,7);
  const excludedText=rule.excluded.length?'menos '+rule.excluded.join(', '):'sem procedimentos excluídos';
  const validityText=rule.validity==='birthday-month'||rule.validity==='mes-do-aniversario'
   ?'para usar durante todo o mês do aniversário'
   :'validade: '+rule.validity;
  const weekday=new Intl.DateTimeFormat('pt-BR',{weekday:'short',timeZone:'UTC'});
  const whenText=row=>{
   const base='Aniversário em '+row.day+' de '+MONTH_NAMES[month-1];
   if(row.diffDays===0)return 'Aniversário hoje, '+row.day+' de '+MONTH_NAMES[month-1];
   if(row.diffDays===1)return base+' · amanhã';
   if(row.diffDays>1)return base+' · em '+row.diffDays+' dias';
   if(row.diffDays===-1)return base+' · ontem, já passou';
   return base+' · já passou';
  };
  const creditUntil=String(result.lastDay).padStart(2,'0')+'/'+String(month).padStart(2,'0');
  const rowHtml=row=>{
   const p=row.patient,firstName=String(p.name||'').trim().split(/\s+/)[0]||'';
   const message='Oi, '+firstName+'! Feliz aniversário! A equipe da Dra. Geane deseja um ano lindo para você.'+(row.botoxClub?' Como membro do Clube do Botox, você tem '+money(rule.amount)+' de crédito para usar em '+MONTH_NAMES[month-1]+' — em qualquer procedimento, '+excludedText+'. Quer agendar?':' Quando quiser, passa aqui para um cuidado com você.');
   const href=p.contact_preference==='do_not_contact'?null:phoneHref(p.phone,message);
   const wa=p.contact_preference==='do_not_contact'
    ?'<span class="rel-bday-nophone">Não quer contato</span>'
    :href?`<a class="btn rel-wa-btn" href="${esc(href)}" target="_blank" rel="noopener" aria-label="WhatsApp de ${esc(p.name)}">${B.icon('whatsapp')}WhatsApp</a>`
    :'<span class="rel-bday-nophone">Sem telefone</span>';
   const seal=row.botoxClub?`<span class="rel-seal-gold">Clube do Botox · ${esc(money(rule.amount))} de crédito · válido em ${MONTH_NAMES[month-1]}</span>`:'';
   const creditNote=row.botoxClub?` · crédito válido até ${creditUntil}, exceto ${esc(rule.excluded.join(', ')||'nenhum procedimento')}`:'';
   const adjustedNote=row.adjusted?' · nasceu em 29 de fevereiro, celebrado em 28/02 neste ano':'';
   return `<article class="rel-bday${row.diffDays===0?' today':''}">
    <div class="rel-bday-date"><strong>${String(row.day).padStart(2,'0')}</strong><span>${esc(weekday.format(new Date(row.occurrence+'T12:00:00Z')).replace('.',''))} · ${MONTH_NAMES[month-1].slice(0,3)}</span></div>
    <div class="rel-bday-who"><button type="button" class="rel-name" data-rel-patient="${esc(p.id)}">${esc(p.name)}</button><span>${esc(whenText(row))}${creditNote}${adjustedNote}</span></div>
    <div class="rel-bday-acts">${seal}${wa}</div>
   </article>`;
  };
  const empty=!rows.length
   ?result.withBirthDate===0
    ?`<p class="rel-empty">Nenhuma data de nascimento cadastrada ainda — por isso ninguém aparece aqui. Preencha o nascimento na ficha da paciente (Editar ficha → Dados da paciente) e ela passa a aparecer no mês do aniversário.</p>`
    :`<p class="rel-empty">Nenhum aniversariante em ${MONTH_NAMES[month-1]} de ${year} entre as fichas com data de nascimento cadastrada.</p>`
   :'';
  host.innerHTML=`<div id="rel-notice" class="rel-notice hidden" role="status"></div>${relationshipNav(BIRTHDAYS)}
   <div class="rel-bday-head"><div><h2>Aniversariantes do mês</h2><p>${monthLabel(year,month)} · ${rows.length} ${rows.length===1?'aniversariante':'aniversariantes'} · ${clubCount} do Clube do Botox com crédito</p></div>
   <div class="rel-bday-month" role="group" aria-label="Escolher o mês">
    <button type="button" class="btn secondary" data-rel-birthday-month="${prevKey}" aria-label="Mês anterior">‹ ${MONTH_NAMES[prev.getUTCMonth()][0].toUpperCase()+MONTH_NAMES[prev.getUTCMonth()].slice(1)}</button>
    <label><span class="sr-only">Mês</span><select id="rel-birthday-month-select" aria-label="Mês dos aniversariantes">${MONTH_NAMES.map((name,index)=>`<option value="${year}-${String(index+1).padStart(2,'0')}" ${index+1===month?'selected':''}>${name[0].toUpperCase()+name.slice(1)} de ${year}</option>`).join('')}</select></label>
    <button type="button" class="btn secondary" data-rel-birthday-month="${nextKey}" aria-label="Próximo mês">${MONTH_NAMES[next.getUTCMonth()][0].toUpperCase()+MONTH_NAMES[next.getUTCMonth()].slice(1)} ›</button>
   </div></div>
   <div class="rel-bday-rule" role="note"><strong>Crédito de aniversário do Clube do Botox: ${esc(money(rule.amount))}</strong><span>Membros do clube têm ${esc(money(rule.amount))} de crédito ${esc(validityText)} — em qualquer procedimento, <strong>${esc(excludedText)}</strong>.</span></div>
   ${rows.length?`<div class="rel-bday-list">${rows.map(rowHtml).join('')}</div>`:empty}
   ${result.withoutBirthDate?`<p class="rel-bday-note">${result.withoutBirthDate} ${result.withoutBirthDate===1?'ficha ativa ainda não tem':'fichas ativas ainda não têm'} data de nascimento cadastrada e não ${result.withoutBirthDate===1?'aparece':'aparecem'} nesta lista.</p>`:''}
   <p class="rel-bday-note">O crédito vale o mês inteiro do aniversário, não só no dia — dá para lembrar a paciente com calma e já agendar o procedimento.</p>`;
 }
 // Pós-procedimento (Geane, 17/12/2026): lista só dos contatos de
 // acompanhamento depois do procedimento (kind 'procedure'), separando
 // o que falta fazer do que foi realizado e do que não foi — para marcar
 // Realizado / Não realizado direto no cartão, sem caçar na fila geral.
 const postBucket=t=>{const state=contactStatus(t);return state==='pending'?'pending':state==='cancelled'||state==='expired'?'notdone':'done';};
 function paintPost(){
  const rows=(data.tasks||[]).filter(t=>{const p=patient(t.person_id);return t.kind==='procedure'&&p&&!p.archived&&(matches(t)||matches(p));});
  const counts={pending:0,done:0,notdone:0};for(const t of rows)counts[postBucket(t)]++;
  const visible=rows.filter(t=>postFilter==='all'||postBucket(t)===postFilter)
   .sort((a,b)=>postFilter==='pending'||postFilter==='all'
    ?String(a.scheduled_on||'9999').localeCompare(String(b.scheduled_on||'9999'))||String(a.patient_name).localeCompare(String(b.patient_name),'pt-BR')
    :String(b.response_on||b.sent_on||b.scheduled_on||'').localeCompare(String(a.response_on||a.sent_on||a.scheduled_on||''))||String(a.patient_name).localeCompare(String(b.patient_name),'pt-BR'));
  const key='post-'+postFilter,limit=shown.get(key)||30;
  const segments=[['pending','A fazer',counts.pending],['done','Realizados',counts.done],['notdone','Não realizados',counts.notdone],['all','Todos',rows.length]];
  const empty={pending:'Nenhum contato pós-procedimento a fazer. Quando um procedimento gerar acompanhamento, ele aparece aqui.',done:'Nenhum contato pós-procedimento realizado ainda.',notdone:'Nenhum contato pós-procedimento marcado como não realizado.',all:'Nenhum contato pós-procedimento encontrado.'}[postFilter];
  host.innerHTML=`<div id="rel-notice" class="rel-notice hidden" role="status"></div>${relationshipNav(POST)}
   <div class="routine-queue-tools"><div class="routine-segments" role="group" aria-label="Situação dos contatos pós-procedimento">${segments.map(([id,label,count])=>`<button type="button" data-rel-post-filter="${id}" aria-pressed="${postFilter===id}">${label} <span>${count}</span></button>`).join('')}</div>
   <label class="rel-search"><span class="sr-only">Buscar paciente ou procedimento</span><input id="rel-search" type="search" value="${esc(query)}" placeholder="Buscar paciente ou procedimento" aria-label="Buscar paciente ou procedimento" maxlength="200"></label></div>
   <div id="rel-task-groups"><section class="rel-task-group post" aria-label="Contatos pós-procedimento"><div class="rel-task-list">${visible.slice(0,limit).map(row=>taskCard(row,'list')).join('')||`<p class="rel-empty">${query?'Nenhum contato pós-procedimento corresponde à busca.':empty}</p>`}</div>${visible.length>limit?`<button type="button" class="btn secondary rel-show-more" data-rel-post-more>Ver mais ${visible.length-limit} contatos</button>`:''}</section></div>`;
 }
 function paintWeek(){
  const people=(data.patients||[]).filter(p=>!p.archived),tasks=weekTasks(),openTasks=tasks.filter(t=>contactStatus(t)==='pending');
  const filtered=tasks.filter(t=>(taskStatusFilter==='all'||contactStatus(t)===taskStatusFilter)&&(selectedGroup==='all'||t.group===selectedGroup||selectedGroup==='priority'&&t.group==='today'));
  const gridCell=weekGridCell&&!historical?data.week_grid?.rows.find(row=>row.id===weekGridCell.category)?.cells.find(cell=>cell.date===weekGridCell.date):null;
  const visible=gridCell?filtered.filter(t=>gridCell.task_ids.includes(t.id)):filtered;
  const historical=taskStatusFilter!=='pending',filterActive=Boolean(query||weekStage||ownerFilter||patientTypeFilter!=='all'||!['priority','all'].includes(selectedGroup)||historical),groups=historical?[['responded','Respostas registradas'],['sent','Mensagens enviadas'],['cancelled','Contatos cancelados'],['expired','Tarefas expiradas'],['pending','Contatos pendentes']]:GROUPS;
  const priorityCount=openTasks.filter(t=>t.group==='today').length;
  const priorities=[['priority','Hoje',priorityCount],['all','Todos os contatos',openTasks.length]];
  const grouped=weekMode==='grouped'&&!historical;
  host.innerHTML=`<div id="rel-notice" class="rel-notice hidden" role="status"></div>${relationshipNav(WEEK)}
   <div class="routine-queue-tools"><div class="routine-segments" role="group" aria-label="Prazo dos contatos">${priorities.map(([id,label,count])=>`<button type="button" data-rel-group="${id}" aria-pressed="${selectedGroup===id&&!historical}">${label} <span>${count}</span></button>`).join('')}</div><details class="routine-filter-panel" data-rel-advanced ${weekAdvanced?'open':''}><summary>Filtros e visualização${filterActive?' · ativos':''}</summary>${filters(true)}${stageFilters(people,weekStage)}<div class="rel-view-options" role="group" aria-label="Visualização dos contatos"><button type="button" class="btn secondary" data-rel-week-mode="list" aria-pressed="${weekMode==='list'}">Lista</button><button type="button" class="btn secondary" data-rel-week-mode="cards" aria-pressed="${weekMode==='cards'}">Cartões</button><button type="button" class="btn secondary" data-rel-week-mode="grouped" aria-pressed="${weekMode==='grouped'}">Por paciente</button></div>${filterActive?'<button type="button" class="rel-link rel-reset" data-rel-reset-filters>Limpar filtros</button>':''}</details></div>${weekGridSection()}${weekStageRoster(people)}<div id="rel-task-groups">${grouped?`<section class="rel-task-group grouped" aria-label="Contatos agrupados por paciente">${visible.length?groupedTaskList(visible):`<p class="rel-empty">${filterActive?'Nenhum contato corresponde aos filtros. Use Limpar filtros para ver todas as pendências.':'Nenhum contato atrasado ou previsto para este período.'}</p>`}</section>`:groups.map(([id,label])=>{
   const rows=visible.filter(row=>historical?contactStatus(row)===id:row.group===id).sort((a,b)=>String(historical?(b.response_on||b.sent_on||b.scheduled_on||''):(a.scheduled_on||'9999')).localeCompare(String(historical?(a.response_on||a.sent_on||a.scheduled_on||''):(b.scheduled_on||'9999')))||String(a.patient_name).localeCompare(String(b.patient_name),'pt-BR')),limit=shown.get(id)||12;if(!rows.length)return '';
   return `<section class="rel-task-group ${id}" aria-labelledby="rel-group-${id}"><header><h2 id="rel-group-${id}">${label}<span>${rows.length}</span></h2></header><div class="${weekMode==='list'?'rel-task-list':'rel-task-grid'}">${rows.slice(0,limit).map(row=>taskCard(row,weekMode)).join('')}</div>${rows.length>limit?`<button type="button" class="btn secondary rel-show-more" data-rel-more="${id}">Ver mais ${rows.length-limit} contatos</button>`:''}</section>`;
  }).join('')||`<p class="rel-empty">${filterActive?'Nenhum contato corresponde aos filtros. Use Limpar filtros para ver todas as pendências.':'Nenhum contato atrasado ou previsto para este período.'}</p>`}</div>`;
 }
 function taskCard(t,mode='cards',p=patient(t.person_id)){
  const busy=pending.has(t.id),future=t.can_send_now===false||t.due_now===false&&t.scheduled_at&&Date.parse(t.scheduled_at)>Date.now(),state=contactStatus(t),isPending=state==='pending',canRespond=state!=='cancelled'&&p?.contact_preference!=='do_not_contact'&&p?.category_id!=='lost',canSchedule=canRespond&&t.kind!=='procedure',compact=mode==='list',owner=ownerId(t),responseLabel={scheduled:'Agendou',interested:'Continua interessado',wait:'Pediu para aguardar',no_interest:'Não tem interesse',do_not_contact:'Não quer mais contato',no_response:'Sem resposta',satisfied:'Está satisfeita',clinical_complaint:'Queixa clínica'}[t.response],disabled=busy?'disabled':'';
  const isPost=t.kind==='procedure';const extras=`${isPending?`<button type="button" class="rel-link" data-rel-sent="${esc(t.id)}" ${busy||t.can_message===false?'disabled':''}>Mensagem enviada</button>`:''}${canSchedule?`<button type="button" class="rel-link" data-rel-schedule-task="${esc(t.id)}" ${disabled}>Agendou</button>`:''}${isPending?`<button type="button" class="rel-link" data-rel-edit-task="${esc(t.id)}" ${disabled}>Ajustar contato</button><button type="button" class="rel-link" data-rel-later="${esc(t.id)}" ${disabled}>Retomar depois</button>`:''}<button type="button" class="rel-link" data-rel-note-task="${esc(t.id)}" ${disabled}>Adicionar anotação</button>${p?.contact_preference!=='do_not_contact'&&p?.category_id!=='lost'?`<button type="button" class="rel-link" data-rel-plan-task="${esc(t.id)}" ${disabled}>Planejar próximo contato</button>`:''}<button type="button" class="rel-link" data-rel-patient="${esc(t.person_id)}" data-rel-open-tab="relationship">Abrir ficha</button>`;
  return `<article class="rel-task-card ${compact?'compact':''}" data-rel-task="${esc(t.id)}"><div class="rel-task-main"><div class="rel-task-person"><button type="button" class="rel-name" data-rel-patient="${esc(t.person_id)}" data-rel-open-tab="relationship">${esc(t.patient_name)}</button>${stageBadge(p)}${badges(p||t)?`<div class="rel-seals" aria-label="Selos da paciente">${badges(p||t)}</div>`:''}</div><h3>${esc(t.display_name||t.reason||'Contato de relacionamento')}</h3><p class="rel-task-context">${esc(t.procedure_name||'Relacionamento')}${t.purpose?` · ${esc(t.purpose.label||t.purpose)}`:''}${owner?' · '+esc(ownerName(owner)):''}</p>${t.response==='clinical_complaint'?'<p class="rel-clinical-alert" role="alert">Queixa clínica — encaminhar para a Dra. Geane.</p>':''}${t.coincidence?`<p class="rel-collision">${esc(t.collision_note||'Confira os outros contatos desta paciente antes de enviar.')}</p>`:''}${t.response_notes?panelDetails('Observações do resultado',`<p class="rel-preserved-notes rel-task-context">${esc(t.response_notes)}</p>`):''}</div><div class="rel-task-timing"><span class="rel-task-state routine-status ${state}" data-tone="${isPending?(t.group==='overdue'?'danger':'warning'):state==='cancelled'?'neutral':'success'}">${esc(isPost&&state!=='pending'?(state==='cancelled'||state==='expired'?'Não realizado':'Realizado'):responseLabel||contactStatusLabel(t))}</span>${isPending?`<button type="button" class="rel-task-date" data-rel-edit-task="${esc(t.id)}">${B.icon('clock')}${fmt(t.scheduled_on)}${t.scheduled_at?` · ${new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'}).format(new Date(t.scheduled_at))}`:''} <span class="rel-edit-label">Editar</span>${B.icon('down')}</button>`:`<span class="rel-task-date">${fmt(t.response_on||t.sent_on||t.scheduled_on)}</span>`}${future&&isPending?'<small>Envio no horário previsto</small>':''}</div><div class="rel-task-actions">${isPending?`<button type="button" class="btn primary" data-rel-message="${esc(t.id)}" ${disabled}>${B.icon('chat')}WhatsApp</button>`:''}${isPending&&isPost?`<button type="button" class="btn secondary" data-rel-post-done="${esc(t.id)}" ${busy||t.can_message===false?'disabled':''}>Realizado</button><button type="button" class="btn secondary" data-rel-post-notdone="${esc(t.id)}" ${disabled}>Não realizado</button>${t.group==='overdue'?`<button type="button" class="btn secondary" data-rel-later="${esc(t.id)}" ${disabled}>Remarcar</button>`:''}`:isPending&&t.group==='overdue'?`<button type="button" class="btn secondary" data-rel-sent="${esc(t.id)}" ${disabled}>Feito</button><button type="button" class="btn secondary" data-rel-later="${esc(t.id)}" ${disabled}>Remarcar</button><button type="button" class="btn secondary" data-rel-discard="${esc(t.id)}" ${disabled}>Não vou fazer</button>`:''}${canRespond?`<button type="button" class="btn secondary" data-rel-answer="${esc(t.id)}" ${disabled}>Registrar resultado</button>`:''}<details class="rel-task-menu"><summary>Mais ações</summary><div>${extras}${isPending?`<button type="button" class="rel-link rel-danger rel-task-remove" data-rel-cancel-task="${esc(t.id)}" ${disabled}>Cancelar contato</button>`:''}</div></details></div></article>`;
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
  return `<section class="rel-week-grid" aria-label="Relacionamento da semana"><div class="rel-section-title"><h2>Relacionamento da semana</h2><span>${fmt(grid.week_start)} a ${fmt(grid.week_end)}</span></div><div class="rel-week-grid-scroll"><table><thead><tr><th scope="col">Categoria</th>${grid.days.map(day=>`<th scope="col">${esc(day.label)}</th>`).join('')}<th scope="col">Total</th></tr></thead><tbody>${grid.rows.map(row=>`<tr><th scope="row">${esc(row.label)}</th>${row.cells.map(cell=>`<td>${cell.count?`<button type="button" class="rel-week-cell" data-rel-week-cell="${esc(row.id+':'+cell.date)}" aria-pressed="${weekGridCell?.category===row.id&&weekGridCell?.date===cell.date}">${cell.count}</button>`:'<span class="rel-week-zero">0</span>'}</td>`).join('')}<td><strong>${row.total}</strong></td></tr>`).join('')}</tbody><tfoot><tr><th scope="row">Total</th>${grid.totals.map(total=>`<td><strong>${total}</strong></td>`).join('')}<td><strong>${grid.total}</strong></td></tr></tfoot></table></div>${weekGridCell&&selected?`<p class="rel-week-grid-filter">Mostrando: ${esc(selected.label)} · ${fmt(weekGridCell.date)} <button type="button" class="btn secondary" data-rel-week-cell-clear>Limpar filtro da grade</button></p>`:''}</section>`;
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
  if(!clubFinance)return '<p>Cobrança: carregando…</p>';
  const catalogIds=m.kind==='botox'?['club-botox','club-botox-2x','club-botox-3x','club-botox-fullface']:m.kind==='skin'?['club-skin']:String(m.id||'').startsWith('club:')?[String(m.id).slice(5)]:[];
  const rows=(clubFinance.installments||[]).filter(row=>row.data?.personId===p.id&&((catalogIds.length&&catalogIds.includes(row.data?.context?.id))||(row.data?.contextSnapshot?.catalogType==='annual-club'&&row.data?.contextSnapshot?.clubKind===m.kind)));
  if(!rows.length)return '<p>Cobrança: sem parcelamento registrado no sistema.</p>';
  return rows.map(row=>{const paid=row.paidCount??0,total=row.installments??0;const next=row.nextDueOn?`próxima em ${fmt(row.nextDueOn)} (${esc(row.nextLabel||'')})`:row.status==='paid'?'quitado':'sem próxima cobrança';return `<p>Cobrança: ${money(row.total)} · ${paid} de ${total} pagas · ${next}</p>`;}).join('');
 }
 function clubLedgerRows(p,m){
  if(!clubFinance)return [];
  const catalogIds=m.kind==='botox'?['club-botox','club-botox-2x','club-botox-3x','club-botox-fullface']:m.kind==='skin'?['club-skin']:String(m.id||'').startsWith('club:')?[String(m.id).slice(5)]:[];
  return (clubFinance.installments||[]).filter(row=>!row.archived&&!row.data?.clubCancellation&&row.data?.personId===p.id&&((catalogIds.length&&catalogIds.includes(row.data?.context?.id))||(row.data?.contextSnapshot?.catalogType==='annual-club'&&row.data?.contextSnapshot?.clubKind===m.kind)||row.data?.chartContractId===m.entryId));
 }
 function cancelClubFromPlans(patientId,kind){
  const p=(data.patients||[]).find(row=>row.id===patientId),m=(p?.club_memberships||[]).find(row=>row.kind===kind);
  if(!p||!m)return notice('Atualize a tela para cancelar o clube.',true);
  const rows=clubLedgerRows(p,m),ledger=rows.find(row=>Number((row.computed||row).balance||0)>0)||rows[0];
  if(!ledger)return notice('Sem parcelamento do clube para cancelar aqui. Abra a ficha para conferir.',true);
  const d=ledger.data||{},computed=ledger.computed||ledger,refunded=(d.refunds||[]).reduce((sum,row)=>sum+Number(row.amount||0),0),future=Math.max(0,Number(d.installments||0)-Number(computed.paidCount??d.paidCount??0));
  if(modal('Cancelar clube',`<form id="rel-club-cancel-form"><p><strong>${esc(p.name)} · ${esc(m.name||'Clube')}</strong></p><p>Parcelas futuras canceladas: <strong>${future}</strong> · Saldo que sai da cobrança: <strong>${money(computed.balance)}</strong> · Devolução já registrada: <strong>${money(refunded)}</strong></p><p>Encerra o clube e cancela as parcelas futuras. Pagamentos, devolução e histórico ficam como estão.</p>${field('Motivo do cancelamento *','<textarea name="reason" rows="3" maxlength="1000" required placeholder="Ex.: paciente gestante, cancelou o clube"></textarea>')}<label><input type="checkbox" name="distrato"> Gerar o distrato depois (abre a ficha em Documentos)</label><div class="rel-form-actions"><button class="btn primary">Confirmar cancelamento do clube</button></div></form>`,{compact:'sheet'})===false)return;
  const form=$('rel-club-cancel-form'),requestId=crypto.randomUUID();
  form.onsubmit=async event=>{event.preventDefault();const reason=form.elements.reason.value.trim(),distrato=form.elements.distrato.checked;if(!reason)return;
   try{await B.api('finance-club-cancel',{id:ledger.id,version:ledger.version,reason,requestId});modalDirty=false;editor.close();clubFinance=null;await refresh();notice('Clube cancelado. Parcelas futuras canceladas e histórico preservado.');if(distrato)await openPatient(p.id,'documentos');}catch(error){$('rel-editor-error').textContent=error.message;}};
 }
 function clubCardLines(m,p){
  // Sem datas, a vigência aparecia duas vezes ("Vigência: a confirmar a
  // a confirmar" + "Vigência a confirmar"). Mostra uma vez só.
  const vigencia=!m.startOn&&!m.endOn?'Vigência a confirmar':`Vigência: ${m.startOn?fmt(m.startOn):'a confirmar'} a ${m.endOn?fmt(m.endOn):'a confirmar'}`;
  const renewal=clubRenewalLabel(m),parts=[];
  if(renewal!=='Vigência a confirmar')parts.push(renewal);
  if(m.automatic)parts.push('Automático pelo contrato');
  if(m.manual)parts.push('Registro manual');
  // Sem sessões a executar nesta tela (13/12/2026): o progresso x/y fica
  // na ficha da paciente; aqui o destaque é quantas pacientes fazem parte.
  return `<p>${vigencia}</p>${m.planLabel&&m.planLabel!==m.name?`<p>Plano: <strong>${esc(m.planLabel)}</strong></p>`:''}${parts.length?`<p>${esc(parts.join(' · '))}</p>`:''}<p>Contrato: ${m.entryId?'vinculado à contratação':'sem contrato vinculado'}</p>${clubBilling(p,m)}`;
 }
 function paintClubs(){
  loadClubFinance();
  // Planos de Recorrência (13/12/2026): visão de gestão — número de
  // pacientes por plano em destaque, puxando dos procedimentos
  // classificados como plano quando eles existem no catálogo (sem
  // cadastro duplicado) e contando pelos contratos/clubes atuais.
  // Sem sessões a executar e sem atalhos para a Precificação.
  const lib=relLib();
  const plans=lib.recurrencePlans?lib.recurrencePlans(data.clinic_catalog||[],data.patients||[]):(()=>{const byKind=new Map();for(const patient of data.patients||[]){if(patient.archived)continue;for(const membership of patient.club_memberships||[]){const kind=membership.kind==='skin'?'skin':membership.kind==='botox'?'botox':'other';if(!byKind.has(kind))byKind.set(kind,[]);byKind.get(kind).push({patient,membership});}}return [...byKind.entries()].sort(([a],[b])=>({botox:0,skin:1,other:2}[a]-{botox:0,skin:1,other:2}[b])).map(([kind,members])=>({kind,title:kind==='botox'?'Glow 365 · Clube do Botox':kind==='skin'?'Clube da Pele em Dia':members[0].membership.name||'Plano de recorrência',patients:new Set(members.map(row=>row.patient.id)).size,members,variants:[],fromCatalog:false}));})();
  const totalPatients=new Set(plans.flatMap(plan=>plan.members.map(row=>row.patient.id))).size;
  const careText=kind=>kind==='botox'
   ?'Cuidado planejado por 1 ano: botox nas épocas certas, mensalidade no Pix ou cartão.'
   :kind==='skin'
   ?'Cuidado planejado por 1 ano: pele cuidada o ano inteiro, com as sessões combinadas na contratação.'
   :'Cuidado planejado por 1 ano, com as sessões combinadas na contratação.';
  const variantLine=variant=>{
   const parts=[];
   if(variant.sessions)parts.push(variant.sessions+(variant.sessions===1?' sessão':' sessões')+' em 1 ano de cuidado');
   if(variant.monthlyPrice)parts.push(money(variant.monthlyPrice)+'/mês');
   if(variant.totalPrice)parts.push('total '+money(variant.totalPrice));
   // Nunca "0 pacientes" ao lado das pacientes do plano: variante sem
   // ninguém ainda diz isso por extenso (a contagem real vem da
   // atribuição em recurrencePlans, que não deixa paciente órfã).
   const count=variant.patients>0?`${variant.patients} ${variant.patients===1?'paciente':'pacientes'}`:'nenhuma paciente nesta variante ainda';
   return `<div class="rel-plan-variant"><div><strong>${esc(variant.name)}</strong>${parts.length?`<span>${esc(parts.join(' · '))}</span>`:''}</div><span class="rel-plan-variant-count">${count}</span></div>`;
  };
  const planSection=plan=>{
   const names=[...new Map(plan.members.map(row=>[row.patient.id,row.patient.name])).values()].sort((a,b)=>a.localeCompare(b,'pt-BR'));
   // "Abrir ficha" sempre no canto superior direito do cartão
   // (rel-club-open + grade no CSS, sem flex-wrap empurrando o botão
   // para baixo à esquerda nos cartões mais longos).
   const memberCards=[...plan.members].sort((a,b)=>a.patient.name.localeCompare(b.patient.name,'pt-BR')).map(({patient:p,membership:m})=>`<article class="rel-club-card"><div class="rel-club-card-main"><button type="button" class="rel-name" data-rel-patient="${esc(p.id)}" data-rel-open-tab="clubs">${esc(p.name)}</button>${clubCardLines(m,p)}</div><button type="button" class="btn secondary rel-club-open" data-rel-patient="${esc(p.id)}" data-rel-open-tab="clubs" aria-label="Abrir ficha de ${esc(p.name)}">Abrir ficha</button><button type="button" class="btn secondary" data-rel-club-cancel="${esc(p.id)}" data-rel-club-kind="${esc(m.kind)}">Cancelar clube</button></article>`).join('');
   const closedCards=[...(plan.closedMembers||[])].sort((a,b)=>a.patient.name.localeCompare(b.patient.name,'pt-BR')).map(({patient:p,membership:m})=>`<article class="rel-club-card rel-club-card-closed"><div class="rel-club-card-main"><button type="button" class="rel-name" data-rel-patient="${esc(p.id)}" data-rel-open-tab="clubs">${esc(p.name)}</button> <span class="rel-club-closed-badge">Encerrado</span><p>${m.sessionsTotal?esc((m.sessionsDone??m.sessionsTotal)+' de '+m.sessionsTotal+' sessões realizadas · '):''}todas as sessões realizadas</p></div><button type="button" class="btn secondary rel-club-open" data-rel-patient="${esc(p.id)}" data-rel-open-tab="clubs" aria-label="Abrir ficha de ${esc(p.name)}">Abrir ficha</button></article>`).join('');
   return `<section class="rel-detail-section rel-plan-section">
    <div class="rel-section-title"><h3>${esc(plan.title)}</h3></div>
    <div class="rel-plan-bigcount"><span class="rel-plan-bigcount-n">${plan.patients}</span><span class="rel-plan-bigcount-t">${plan.patients===1?'paciente faz parte':'pacientes fazem parte'}</span></div>
    <p class="rel-plan-care">${careText(plan.kind)}</p>
    ${plan.variants.length?`<div class="rel-plan-variants">${plan.variants.map(variantLine).join('')}</div>`:''}
    ${names.length?`<p class="rel-plan-names">Pacientes: ${esc(names.slice(0,5).join(', '))}${names.length>5?' e mais '+(names.length-5)+'.':'.'}</p>`:''}
    ${memberCards?`<details class="rel-plan-members"><summary>Ver as pacientes do plano (${plan.patients})</summary><div class="rel-club-list">${memberCards}</div></details>`:''}
    ${closedCards?`<details class="rel-plan-members rel-plan-closed"><summary>Clubes encerrados (${plan.closedMembers.length})</summary><div class="rel-club-list">${closedCards}</div></details>`:''}
   </section>`;
  };
  host.innerHTML=`<div id="rel-notice" class="rel-notice hidden" role="status"></div>
  <p class="rel-plans-intro">${totalPatients} ${totalPatients===1?'paciente nos planos':'pacientes nos planos'} · cuidado planejado por 1 ano — Glow 365 para o botox, Pele em Dia para a pele. O progresso de sessões de cada paciente fica na ficha dela.</p>
  ${plans.length?`<div class="rel-plans-grid">${plans.map(planSection).join('')}</div>`:'<p class="rel-empty">Nenhum plano de recorrência encontrado. Quando um procedimento for classificado como plano de recorrência, ele aparece aqui automaticamente, com as pacientes dos contratos atuais.</p>'}`;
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
  const rows=(data.patients??[]).filter(p=>!p.archived&&matches(p)&&(boardScope==='all'||p.next_task&&(boardScope==='pending'||p.next_task.group==='today')))
   .sort((a,b)=>String(a.next_task?.scheduled_on||'9999').localeCompare(String(b.next_task?.scheduled_on||'9999'))||byName(a,b));
  $('page-subtitle').textContent='Todas as pacientes de cada fase — role dentro de cada coluna para ver todas.';
  host.innerHTML=`<div id="rel-notice" class="rel-notice hidden" role="status"></div>${relationshipNav(BOARD)}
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
     <header class="rel-board-lane-head"><h2 title="${esc(s.label)}"><span>${esc(s.label)}</span></h2><span class="rel-board-count" aria-label="${patients.length} ${patients.length===1?'paciente':'pacientes'} nesta fase">${patients.length} ${patients.length===1?'paciente':'pacientes'}</span></header>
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
  const deadline=next?.group==='today'?'Hoje':nextDate||'Sem prazo';
  const tone=next?.group==='today'?'today':nextDate?'upcoming':'neutral';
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
  try{const result=await B.api('relationship-patient&id='+encodeURIComponent(id));await chart?.load(result.patient.id);if(token!==generation||!dialog.open)return false;detail=result;const [realTab,realSection]=detailLocations[tab]||[tab,null];detailTab=realTab;detailSection=realSection||null;if(tab!=='edit'){editArea='registration';editReturn='visao-geral';}detailPanels.clear();dialog.dataset.patientId=result.patient.id;paintDetail();return true;}catch(error){if(token!==generation||!dialog.open)return false;dialog.innerHTML=`<header><h2 id="relationship-dialog-title">Ficha da paciente</h2><button class="btn secondary chart-page-back" data-rel-detail-close aria-label="Voltar para pacientes">Voltar</button></header><p class="rel-empty" role="alert">${esc(error.message)}</p>`;return false;}
 }
 function paintDetail(){
  if(!detail)return;const p=detail.patient;
  dialog.dataset.chartSection=detailTab;
  if(dialog.dataset.patientId===p.id)for(const panel of dialog.querySelectorAll('[data-detail-section]'))detailPanels.set(panel.dataset.detailSection,panel.open);
 // A ficha segue o desenho da Geane (mockup + descritivo da tela 01,
 // 10/12/2026): cabeçalho com identificação, idade, classificação e
 // selos; seis abas — Visão geral, Prontuário, Planejamento, Financeiro,
 // Documentos e Relacionamento. A Visão geral é só informação e atalhos.
  const rich=chart?.ready(),age=patientAge(),tabs=[['visao-geral','Visão geral','home'],['prontuario','Prontuário','file'],['planejamento','Planejamento','target'],['financeiro','Financeiro','chart'],['documentos','Documentos','archive'],['relacionamento','Relacionamento','users']];
  const content={
   'visao-geral':()=>overviewPanel(),
   prontuario:()=>prontuarioPanel(),
   planejamento:()=>`<div data-detail-section="contracts">${rich?chart.planning():detailPanel('quotes','Planos apresentados e aprovação',approvalPanel(),true)}</div>`,
   financeiro:()=>rich?`<div data-detail-section="payments">${chart.finance()}</div>`:'',
   documentos:()=>rich?chart.documents():'',
   relacionamento:()=>rich?chart.relationship():relationshipPanel(),
   edit:()=>editWorkspace(),
  }[detailTab]?.()||'';
  // Linha de contato do cabeçalho, como no mockup: idade · telefone · e-mail.
  const identity=chart?.identityData?.()||{};
  const contact=[age!=null?age+' anos':null,formatPhone(p.phone),identity.intake?.email||null].filter(Boolean).join(' · ');
  dialog.innerHTML=`<header class="rel-detail-heading ficha-head"><p class="ficha-breadcrumb">Pacientes <span aria-hidden="true">›</span> Ficha da Paciente</p><div class="ficha-head-main"><div class="ficha-identity"><span class="ficha-avatar" aria-hidden="true">${esc(patientInitials(p.name))}</span><div class="ficha-identity-text"><h2 id="relationship-dialog-title">${esc(p.name)}${detailTab==='edit'?'':' <button type="button" class="rel-link ficha-edit-name" data-rel-edit-patient title="Editar cadastro">Editar</button>'}</h2><p class="ficha-sub">${esc(patientStatusLabel(p))} · Cadastro individual</p>${contact?`<p class="ficha-contact">${esc(contact)}</p>`:''}${detailTab==='edit'?'':`<div class="rel-seals">${classificationControl(p)+fichaSeals(p)}</div>`}</div></div><div class="ficha-actions">${detailTab==='edit'?'<button type="button" class="btn primary" data-rel-finish-edit>Concluir edição</button>':!p.archived&&B.canWrite?.()!==false?fichaHeaderActions(p):''}<button type="button" class="btn secondary chart-page-back" data-rel-detail-close aria-label="Voltar para pacientes">${B.icon('arrow')}Voltar</button></div></div></header>${p.archived?'<div class="rel-notice" role="status"><strong>Ficha arquivada.</strong> O histórico está preservado. Restaure a ficha para incluí-la novamente entre as pacientes em uso. <button type="button" class="btn secondary" data-rel-restore-patient>Restaurar ficha</button> '+(B.canWrite?.()!==false?'<button type="button" class="rel-link chart-danger" data-rel-delete-patient>Excluir definitivamente</button>':'')+'</div>':''}<div class="rel-detail-tabs" ${detailTab==='edit'?'hidden':''} role="group" aria-label="Seções da ficha">${tabs.map(([id,label,icon])=>`<button type="button" data-rel-detail-tab="${id}" class="${detailTab===id?'active':''}" aria-pressed="${detailTab===id}">${B.icon(icon)}${label}</button>`).join('')}</div><div class="rel-detail-body">${chart?.error()?`<p class="rel-notice error">${esc(chart.error())}</p>`:''}${content}</div>`;
  bindOverviewTimeline();
  bindProntuario();if(detailTab==='planejamento')chart?.bindPlanning?.();
  if(detailTab==='financeiro')chart?.bindFinance?.();
  if(detailTab==='documentos')chart?.bindDocuments?.();
  if(detailTab==='relacionamento')chart?.bindRelationship?.();
  if(detailSection){const panel=dialog.querySelector('[data-detail-section="'+detailSection+'"]');panel?.scrollIntoView?.({block:'start'});detailSection=null;}
 }
 function patientInitials(name){return String(name||'').trim().split(/\s+/).filter(Boolean).filter((_,index,parts)=>index===0||index===parts.length-1).map(part=>part[0]).join('').toUpperCase().slice(0,2)||'P';}
 function patientStatusLabel(p){
  if(p.archived)return 'Ficha arquivada';
  if(chart?.identityData?.()?.status==='inactive')return 'Cadastro inativo';
  return 'Paciente ativa';
 }
 function patientAge(){
  const birth=chart?.identityData?.()?.birthDate;
  if(!birth||!/^\d{4}-\d{2}-\d{2}$/.test(birth))return null;
  const born=new Date(birth+'T12:00:00'),now=new Date(today()+'T12:00:00');
  let age=now.getFullYear()-born.getFullYear();
  if(now.getMonth()<born.getMonth()||now.getMonth()===born.getMonth()&&now.getDate()<born.getDate())age--;
  return age>=0&&age<130?age:null;
 }
 // Botões do cabeçalho da ficha: "+ Novo atendimento" abre o novo registro
 // clínico (tela 02, seção 6): só o contratado com saldo, por categoria;
 // "Agendar" abre o novo agendamento; "WhatsApp" abre a conversa (na
 // prévia, o clique só avisa que nada será enviado); "..." reúne as demais
 // ações da ficha. A Geane vai mandar como vai ser cada botão — o
 // comportamento final de cada um ainda pode mudar quando chegarem as
 // telas 03, 04...
 function fichaHeaderActions(p){
  const wa=phoneHref(p.phone,'Olá, '+(p.name||'')+'! Aqui é da clínica da Geane. Tudo bem?');
  return `<button type="button" class="btn primary" data-rel-new-clinical-record>${B.icon('plus')}Novo atendimento</button>`
   +`<button type="button" class="btn secondary" data-chart-appointment>${B.icon('calendar')}Agendar</button>`
   +(wa?`<a class="btn secondary ficha-whatsapp" href="${esc(wa)}" target="_blank" rel="noopener noreferrer">${B.icon('whatsapp')}WhatsApp</a>`:'')
   +`<details class="ficha-more"><summary class="btn secondary" aria-label="Mais ações">${B.icon('more')}</summary><div class="ficha-more-menu"><button type="button" class="rel-link" data-rel-edit-chart>Editar ficha</button><button type="button" class="rel-link" data-rel-profile>Classificação clínica e selos</button><button type="button" class="rel-link" data-rel-note>Adicionar anotação</button><button type="button" class="rel-link" data-chart-action="identity">Dados da ficha</button><button type="button" class="rel-link" data-chart-action="archive-patient">Arquivar ficha</button><button type="button" class="rel-link chart-danger" data-rel-delete-patient>Excluir definitivamente</button></div></details>`;
 }
 // ---- Visão geral (tela 01) ----
 // Central de informações e atalhos, sem formulários de cadastro ou
 // execução: os botões levam para as outras abas e fluxos. Os alertas
 // clínicos mostram a origem e a data da última atualização e usam
 // linguagem neutra — nenhuma condição é apresentada como
 // contraindicação absoluta.
 const OVERVIEW_MONTHS=['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
 const overviewShortDate=iso=>{if(!iso)return 'Sem data definida';const [y,m,d]=String(iso).slice(0,10).split('-');return Number(y)&&Number(m)&&Number(d)?Number(d)+' '+OVERVIEW_MONTHS[Number(m)-1]+' '+y:fmt(iso);};
 // Data do histórico como no mockup: caixinha bege com dia em destaque
 // e mês/ano abaixo, horário (quando houver) fora da caixa.
 const timelineDateHtml=(on,time)=>{const [y,m,d]=String(on||'').slice(0,10).split('-').map(Number);if(!y||!m||!d||m>12||d>31)return `<div class="ficha-timeline-date"><time>${esc(overviewShortDate(on))}</time>${time?`<span>${esc(time)}</span>`:''}</div>`;return `<div class="ficha-timeline-date"><span class="ficha-date-box"><strong>${d}</strong><span>${OVERVIEW_MONTHS[m-1]} ${y}</span></span>${time?`<span class="ficha-date-time">${esc(time)}</span>`:''}</div>`;};
 const overviewIsoFromBr=br=>{const m=String(br||'').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);return m?m[3]+'-'+m[2]+'-'+m[1]:null;};
 let overviewTimelineFilter='todos';
 // Alertas clínicos lidos da anamnese em texto (formato usado na prévia):
 // cada linha "Rótulo: itens separados por ;". A anamnese estruturada,
 // com campos próprios, vem no ciclo de Documentos/Prontuário.
 function parseAnamnesisAlerts(){
  const notes=String(detail.patient.notes||''),out={updatedOn:null,allergies:[],medications:[],incidents:[],conditions:[]};
  const found=[...notes.matchAll(/Anamnese atualizada em (\d{2}\/\d{2}\/\d{4})/g)].at(-1);
  if(found)out.updatedOn=found[1];
  if(!out.updatedOn){const record=(detail.records||[]).find(row=>row.id===detail.patient.record_id||row.id===detail.patient.primary_record_id);const raw=record?.cells?.[4];if(/^\d{2}\/\d{2}\/\d{4}$/.test(raw||''))out.updatedOn=raw;}
  const split=value=>String(value||'').split(';').map(item=>item.trim()).filter(Boolean);
  for(const line of notes.split('\n')){
   const cut=line.indexOf(':');if(cut<0)continue;
   const label=line.slice(0,cut).trim(),value=line.slice(cut+1).trim();
   if(/^Alergias$/i.test(label))out.allergies=split(value);
   else if(/^Medicamentos em uso$/i.test(label))out.medications=split(value);
   else if(/^Intercorrências anteriores$/i.test(label))out.incidents=split(value);
   else if(/^Condições de atenção$/i.test(label))out.conditions=split(value);
  }
  // Anamnese estruturada da aba Documentos: as respostas alimentam os
  // mesmos alertas; a fusão evita duplicar itens já nas observações.
  const structured=chart?.anamnesisAlerts?.()||{},merge=(a,b)=>[...new Set([...(a||[]),...(b||[])])];
  // Alertas temporários da sessão ("algo mudou?"): linhas
  // "Alerta temporário até DD/MM/AAAA: texto" valem até a data.
  const temporary=[];
  for(const match of notes.matchAll(/Alerta temporário até (\d{2})\/(\d{2})\/(\d{4}): ([^\n]+)/g)){
   const until=match[3]+'-'+match[2]+'-'+match[1];
   if(until>=today())temporary.push({kind:'temporary-'+until+'-'+match[4].slice(0,24),severity:'warn',label:match[4].trim()+' (alerta temporário até '+match[1]+'/'+match[2]+'/'+match[3]+')'});
  }
  const clinical=[...(structured.clinical||[])];
  for(const alert of temporary)if(!clinical.some(row=>row.label===alert.label))clinical.push(alert);
  return {updatedOn:structured.updatedOn||out.updatedOn,allergies:merge(out.allergies,structured.allergies),medications:merge(out.medications,structured.medications),incidents:merge(out.incidents,structured.incidents),conditions:merge(out.conditions,structured.conditions),clinical};
 }
 function overviewData(){
  const data=chart?.overviewData?.()||{},overview=data.patientOverview||{},club=data.botoxClub||null;
  const visits=[...(overview.visits||[])].sort((a,b)=>String(b.on||'').localeCompare(String(a.on||'')));
  const appointments=[...(overview.appointments||[])].sort((a,b)=>String(a.on||'').localeCompare(String(b.on||''))||String(a.time||'').localeCompare(String(b.time||'')));
  // O próximo agendamento vem do detalhe da paciente, calculado no
  // servidor com o dia de referência — o estado do Relacionamento pode
  // ainda não estar carregado quando a ficha abre direto pelo link.
  const detailNext=detail.patient.next_appointment;
  const nextAppointment=detailNext?{on:detailNext.scheduled_on||detailNext.appointment_on,time:detailNext.scheduled_time||'',title:detailNext.procedure_name||detailNext.title||'',status:detailNext.status}:appointments.find(row=>['scheduled','confirmed'].includes(row.status)&&row.on>=today());
  const budgets=(data.budgets||[]).filter(row=>row.status!=='cancelled').map(row=>({...row,pendingItems:(row.items||[]).filter(item=>!['performed','cancelled','completed'].includes(item.status)&&!item.contractId&&!item.procedureId)}));
  // Geane 30/12: 1 planejamento pode ter vários orçamentos (propostas).
  // Orçamento do mesmo planejamento NÃO soma no planejado: conta 1 vez
  // só, pelo orçamento mais recente daquele planejamento.
  const budgetWhen=row=>String(row.created_at||row.presentedOn||'');
  const openByPlan=new Map();
  for(const row of budgets.filter(row=>row.pendingItems.length)){
   const key=row.planId?('plan:'+row.planId):('budget:'+row.id);
   const prev=openByPlan.get(key);
   if(!prev)openByPlan.set(key,{...row,budgetCount:1});
   else{prev.budgetCount+=1;if(budgetWhen(row)>=budgetWhen(prev))openByPlan.set(key,{...row,budgetCount:prev.budgetCount});}
  }
  const openBudgets=[...openByPlan.values()];
  const budgetTotal=row=>row.pendingItems.reduce((sum,item)=>sum+Number(item.quantity||0)*Number(item.unitPrice||0),0);
  const openBudgetTotal=openBudgets.reduce((sum,row)=>sum+budgetTotal(row),0);
  const cycles=(club?.cycles||[]).map(cycle=>({...cycle}));
  const attendedCycles=cycles.filter(cycle=>cycle.attended);
  const pendingClubCycles=cycles.filter(cycle=>!cycle.attended);
  const contracts=(overview.contracts||[]).filter(row=>row.sessionProgress&&row.sessionProgress.pending>0);
  const financial=detail.financial?.summary||{};
  return {club,visits,appointments,nextAppointment,budgets,openBudgets,budgetTotal,openBudgetTotal,cycles,attendedCycles,pendingClubCycles,contracts,financial,planning:data.planning||[]};
 }
 function overviewTimelineItems(){
  const data=overviewData(),alerts=parseAnamnesisAlerts(),items=[];
  const rank={procedimento:0,agendamento:1,anamnese:2,planejamento:3};
  const push=(on,time,kind,title,description,tab)=>{if(!on)return;items.push({on,time:time||'',kind,title,description,tab});};
  const procedureById=new Map((detail.procedures||[]).map(row=>[row.id,row]));
  for(const visit of data.visits){
   const proc=procedureById.get(visit.id);
   push(visit.on,'','procedimento','Procedimento realizado',visit.title+(proc?.amount!=null?' · '+money(proc.amount):'')+(visit.contractTitle?' · '+visit.contractTitle:''),'execucao');
  }
  const visitedIds=new Set(data.visits.map(row=>row.id));
  const sameVisitTitle=(a,b)=>{const x=fold(a).trim(),y=fold(b).trim();return x&&y&&(x===y||(x.length>=8&&y.includes(x))||(y.length>=8&&x.includes(y)));};
  for(const appointment of data.appointments){
   if(appointment.procedureId&&visitedIds.has(appointment.procedureId))continue;
   if(appointment.status==='completed'&&data.visits.some(visit=>visit.on===appointment.on&&sameVisitTitle(visit.title,appointment.title)))continue;
   if(!['scheduled','confirmed','completed'].includes(appointment.status))continue;
   push(appointment.on,appointment.time||'','agendamento',appointment.status==='completed'?'Atendimento realizado':'Agendamento',appointment.title,'execucao');
  }
  if(alerts.updatedOn){
   const summary=[alerts.conditions[0],alerts.medications[0]?('uso de '+alerts.medications[0]):'',alerts.allergies[0]?('alergia a '+alerts.allergies[0]):''].filter(Boolean).join(' · ');
   push(overviewIsoFromBr(alerts.updatedOn),'','anamnese','Registro de anamnese','Anamnese atualizada'+(summary?' — '+summary:''),'prontuario');
  }
  if(data.club)push(data.club.startOn,'','planejamento','Planejamento',data.club.title+' — plano de '+data.cycles.length+' aplicações · '+data.attendedCycles.length+' de '+data.cycles.length+' realizadas'+(data.club.endOn?' · vigência até '+fmt(data.club.endOn):''),'planejamento');
  for(const budget of data.openBudgets)push(budget.presentedOn||null,'','planejamento','Planejamento',budget.title+' — orçamento mais recente apresentado em '+fmt(budget.presentedOn)+' · '+money(data.budgetTotal(budget))+(budget.budgetCount>1?' · '+budget.budgetCount+' orçamentos deste planejamento, conta só o mais recente':'')+' · aguardando decisão','planejamento');
  for(const plan of data.planning.filter(row=>row.mode==='procedure-plan'&&row.status!=='cancelled'))push(plan.scheduledOn||null,'','planejamento','Planejamento',plan.title,'planejamento');
  return items.sort((a,b)=>String(b.on).localeCompare(String(a.on))||rank[a.kind]-rank[b.kind]);
 }
 function overviewTimelineHtml(){
  const items=overviewTimelineItems().filter(item=>overviewTimelineFilter==='todos'||item.kind===overviewTimelineFilter);
  if(!items.length)return '<p class="rel-muted">Nenhum registro neste filtro.</p>';
  const iconFor=kind=>kind==='procedimento'?'target':kind==='agendamento'?'calendar':kind==='anamnese'?'file':'board';
  const tabLabel=tab=>tab==='planejamento'?'no Planejamento':tab==='prontuario'?'no Prontuário':'na Execução';
  return `<ol class="ficha-timeline-list">${items.map(item=>`<li class="ficha-timeline-item">${timelineDateHtml(item.on,item.time)}<span class="ficha-timeline-icon" aria-hidden="true">${B.icon(iconFor(item.kind))}</span><div class="ficha-timeline-text"><strong>${esc(item.title)}</strong><p>${esc(item.description)}</p></div><details class="ficha-timeline-menu"><summary aria-label="Ações deste registro">•••</summary><div class="ficha-timeline-menu-items"><button type="button" class="rel-link" data-rel-detail-tab="${esc(item.tab)}">Ver ${tabLabel(item.tab)}</button></div></details></li>`).join('')}</ol>`;
 }
 function bindOverviewTimeline(){
  const select=dialog.querySelector('[data-overview-filter]');
  if(!select)return;
  select.value=overviewTimelineFilter;
  select.addEventListener('change',()=>{
   overviewTimelineFilter=select.value;
   const list=dialog.querySelector('[data-overview-timeline]');
   if(list)list.innerHTML=overviewTimelineHtml();
  });
 }
 function overviewPanel(){
  if(!chart?.ready())return '<p class="rel-notice">Atualize a ficha para carregar a Visão geral.</p>';
  const p=detail.patient,data=overviewData(),alerts=parseAnamnesisAlerts(),fin=data.financial;
  const lastVisit=data.visits[0]||null,next=data.nextAppointment;
  const clinicalParts=[];
  if(data.club)clinicalParts.push('Paciente do Clube do Botox (plano de '+data.cycles.length+' aplicações, '+data.attendedCycles.length+' de '+data.cycles.length+' realizadas)');
  else clinicalParts.push('Paciente em acompanhamento estético');
  if(lastVisit)clinicalParts.push('Último procedimento: '+lastVisit.title+' em '+fmt(lastVisit.on));
  if(data.openBudgets.length)clinicalParts.push('Interesse atual: '+data.openBudgets[0].title+' (orçamento em aberto)');
  if(alerts.conditions.length)clinicalParts.push('Condição clínica relevante: '+alerts.conditions[0].charAt(0).toLowerCase()+alerts.conditions[0].slice(1));
  const clinicalText=clinicalParts.join('. ')+'.';
  const alertColumn=(label,items,icon,empty)=>`<div class="ficha-alert-col"><span class="ficha-alert-icon" aria-hidden="true">${B.icon(icon)}</span><span>${esc(label)}</span><strong>${items.length?esc(items.join('; ')):esc(empty)}</strong></div>`;
  const miniCards=[
   {icon:'calendar',label:'Próximo atendimento',value:next?overviewShortDate(next.on)+(next.time?', às '+next.time:''):'Nenhum agendamento',sub:next?next.title:'Sem compromisso futuro',tab:'execucao',link:'Ver agenda'},
   {icon:'target',label:'Último procedimento',value:lastVisit?lastVisit.title:'Nenhum procedimento',sub:lastVisit?fmt(lastVisit.on):'Sem registro',tab:'execucao',link:'Ver procedimentos'},
   {icon:'board',label:'Planejamento em aberto',value:data.openBudgets.length?money(data.openBudgetTotal):'Nenhum',sub:data.openBudgets.length?[...new Set(data.openBudgets.map(row=>row.title))].join(' · '):'Sem planejamento em aberto',tab:'planejamento',link:'Ver planejamento'},
   {icon:'chart',label:'Falta a paciente pagar',value:money(fin.patientPending??fin.netPending??0),sub:(fin.bankPending||0)>0?'Aguardando banco repassar: '+money(fin.bankPending):(fin.patientPending??fin.netPending??0)>0?'Pix, dinheiro ou boleto em aberto':'Nada em aberto',tab:'financeiro',link:(fin.patientPending??fin.netPending??0)>0?'Ver cobranças':'Ver repasses'},
  ];
  const doneRows=data.visits.map(visit=>`<li><strong>${esc(visit.title)}</strong><span>${esc(fmt(visit.on))}</span></li>`).join('')||'<li class="rel-muted">Nenhum procedimento realizado registrado.</li>';
  const contractedRows=[];
  for(const cycle of data.pendingClubCycles){
   if(cycle.status==='booked')contractedRows.push(`<li><strong>${esc(data.club.title)} — ${cycle.cycle}ª aplicação</strong><span>${cycle.scheduledOn?'Agendada para '+fmt(cycle.scheduledOn):'A agendar'}</span></li>`);
   else contractedRows.push(`<li><strong>${esc(data.club.title)} — ${cycle.cycle}ª aplicação</strong><span>Aguardando liberação (${cycle.requiredPaid}ª parcela do clube)</span></li>`);
  }
  for(const contract of data.contracts)contractedRows.push(`<li><strong>${esc(contract.title||'Contratação')}</strong><span>${contract.sessionProgress.pending} ${contract.sessionProgress.pending===1?'sessão':'sessões'} a realizar</span></li>`);
  const contractedHtml=contractedRows.join('')||'<li class="rel-muted">Nenhuma sessão contratada pendente.</li>';
  const plannedRows=data.openBudgets.map(row=>`<li><strong>${esc(row.title)}</strong><span>${esc(money(data.budgetTotal(row)))} · orçamento mais recente, apresentado em ${esc(fmt(row.presentedOn))}${row.budgetCount>1?' · '+row.budgetCount+' orçamentos deste planejamento — conta só o mais recente, não soma':''}</span></li>`).join('')||'<li class="rel-muted">Nenhum planejamento em aberto.</li>';
  const nextActionRows=[];
  if(next)nextActionRows.push(`<li><strong>${esc(overviewShortDate(next.on))}${next.time?' às '+esc(next.time):''} — ${esc(next.title)}</strong><button type="button" class="rel-link" data-rel-detail-tab="execucao">Ver agendamento</button></li>`);
  for(const task of (detail.tasks||[]).filter(t=>t.status==='pending'))nextActionRows.push(`<li><strong>${esc(task.display_name||task.reason||task.step_label||'Contato')} — ${esc(fmt(task.scheduled_on))}</strong><button type="button" class="rel-link" data-rel-detail-tab="relacionamento">Ver contato</button></li>`);
  for(const cycle of data.pendingClubCycles.filter(cycle=>cycle.status==='locked'))nextActionRows.push(`<li><strong>${esc(data.club.title)} — ${cycle.cycle}ª aplicação</strong><span>Aguardando ${cycle.requiredPaid}ª parcela do clube</span></li>`);
  for(const pending of (chart?.documentPendingItems?.()||[]).slice(0,3))nextActionRows.push(`<li><strong>Documento — ${esc(pending.label)}</strong><span>${esc(pending.detail||'')}</span><button type="button" class="rel-link" data-rel-detail-tab="documentos">Ver em Documentos</button></li>`);
  for(const action of (chart?.relationshipNextActions?.()||[]).slice(0,3))nextActionRows.push(`<li><strong>Relacionamento — ${esc(action.label)}</strong><span>${esc(action.detail||'')}</span><button type="button" class="rel-link" data-rel-detail-tab="relacionamento">Ver em Relacionamento</button></li>`);
  const nextActionsHtml=nextActionRows.join('')||'<li class="rel-muted">Nada pendente: sessões e pagamentos em dia.</li>';
  return `<div class="ficha-overview">
  <div class="ficha-overview-top">
   <section class="ficha-card ficha-clinical"><header><span class="ficha-card-icon" aria-hidden="true">${B.icon('file')}</span><h3>Resumo clínico</h3></header><p>${esc(clinicalText)}</p></section>
   <section class="ficha-card ficha-alerts"><header><span class="ficha-card-icon" aria-hidden="true">${B.icon('warning')}</span><h3>Alertas da anamnese</h3><span class="ficha-seal">${B.icon('file')}Informações filtradas da anamnese</span></header>
    ${(alerts.clinical||[]).map(alert=>`<p class="doc-clinical-alert${alert.severity==='contra'?' doc-clinical-alert-contra':''}" role="alert">${alert.severity==='contra'?'⛔':'⚠'} ${esc(alert.label)}</p>`).join('')}
    <div class="ficha-alert-grid">${alertColumn('Alergias',alerts.allergies,'warning','Nenhuma alergia registrada')+alertColumn('Medicamentos em uso',alerts.medications,'leaf','Nenhum medicamento registrado')+alertColumn('Intercorrências',alerts.incidents,'clock','Nenhuma intercorrência')+alertColumn('Condições de atenção',alerts.conditions,'shield','Nenhuma condição registrada')}</div>
    <p class="ficha-alert-source">Origem: Anamnese${alerts.updatedOn?' · Última atualização: '+esc(alerts.updatedOn):''}</p>
    <p class="ficha-alert-note">Alertas ⛔ são contraindicações para o procedimento indicado; ⚠ pede cautela. Nada bloqueia o atendimento automaticamente — a decisão clínica é da profissional.</p>
   </section>
  </div>
  <div class="ficha-minis">${miniCards.map(card=>`<article class="ficha-mini"><span class="ficha-mini-icon" aria-hidden="true">${B.icon(card.icon)}</span><div><span>${esc(card.label)}</span><strong>${esc(card.value)}</strong><small>${esc(card.sub)}</small></div><button type="button" class="rel-link" data-rel-detail-tab="${card.tab}">${esc(card.link)}</button></article>`).join('')}</div>
  <section class="ficha-card ficha-treatments"><header><h3>Resumo de tratamentos</h3></header><div class="ficha-treatments-grid">
   <div><h4>Realizado</h4><ul>${doneRows}</ul></div>
   <div><h4>Contratado — falta realizar</h4><ul>${contractedHtml}</ul></div>
   <div><h4>Planejado — não contratado</h4><ul>${plannedRows}</ul></div>
  </div></section>
  <div class="ficha-overview-duo">
   <section class="ficha-card"><header><h3>Resumo financeiro</h3><button type="button" class="rel-link" data-rel-detail-tab="financeiro">Ver no Financeiro</button></header>
    <dl class="ficha-finance"><div><dt>Contratado</dt><dd>${esc(money(fin.sales||0))}</dd></div><div><dt>Recebido</dt><dd>${esc(money(fin.netReceived||0))}</dd></div><div><dt>Falta a paciente pagar</dt><dd>${esc(money(fin.patientPending??fin.netPending??0))}</dd></div><div><dt>Aguardando banco repassar</dt><dd>${esc(money(fin.bankPending||0))}</dd></div></dl>
    ${data.openBudgetTotal?`<p class="rel-muted">Planejado ainda não contratado: ${esc(money(data.openBudgetTotal))} — conta 1 orçamento por planejamento, o mais recente. Não entra no a receber.</p>`:''}
   </section>
   <section class="ficha-card"><header><h3>Próximas ações</h3></header><ul class="ficha-actions-list">${nextActionsHtml}</ul></section>
  </div>
  <section class="ficha-card ficha-timeline"><header><span class="ficha-card-icon" aria-hidden="true">${B.icon('clock')}</span><div><h3>Linha do tempo</h3><p>Histórico de atendimentos, procedimentos, registros e evoluções.</p></div><label class="ficha-filter"><span>Filtrar</span><select data-overview-filter><option value="todos">Todos os registros</option><option value="procedimento">Procedimentos</option><option value="agendamento">Agendamentos</option><option value="anamnese">Anamnese</option><option value="planejamento">Planejamentos</option></select></label></header>
   <div data-overview-timeline>${overviewTimelineHtml()}</div>
  </section>
 </div>`;
 }
 // ---- Prontuário (tela 02) ----
 // Registro clínico integrado a planejamentos e contratações: protocolos
 // agrupados com progresso, histórico cronológico, atualização
 // pré-atendimento, novo registro com saldos, evoluções e autorizações de
 // foto. A anamnese fica em Documentos; aqui só aparecem os alertas dela.
 // Nada é apagado: anamnese, evoluções e registros antigos ficam no
 // histórico. O registro clínico não gera venda ou cobrança.
 let prontuarioQuery='',prontuarioType='todos',prontuarioPeriod='todos',clinicalSelection=null,clinicalDrafts=[];
 let prontuarioSavedFlash=null; // último registro clínico salvo: {patientId,title,on,time} — alimenta o aviso e o destaque no histórico
 let preAttendanceFlash=null; // confirmação "algo mudou?" recém-registrada: {patientId,title,text} — banner dentro da ficha
 let preAttendanceSaving=false;
 const PRONTUARIO_TYPES=[['todos','Todos os tipos'],['procedimento','Procedimentos'],['sessao','Sessões de protocolo'],['avaliacao','Avaliações'],['retorno','Retornos'],['intercorrencia','Intercorrências']];
 const PRONTUARIO_PERIODS=[['todos','Todos os períodos'],['30','Últimos 30 dias'],['90','Últimos 90 dias'],['180','Últimos 180 dias']];
 const fmtMl=value=>Number(value).toLocaleString('pt-BR',{maximumFractionDigits:2})+' mL';
 const unitForKey=(key,name='')=>key==='filler'||/preenchimento|filler|hialur/i.test(name)?'mL':key==='botox'||/botox|toxina|terço superior|full face/i.test(name)?'U':'sessões';
 const clampPercent=(done,total)=>total>0?Math.max(0,Math.min(100,Math.round(done/total*100))):0;
 const fmtUnit=(value,unit)=>unit==='mL'?fmtMl(value):Number(value).toLocaleString('pt-BR')+' '+unit;
 const isBotoxItem=(key,name='')=>key==='botox'||/botox|toxina|terço superior|full face|nefertite/i.test(name||'');
 // Avulso soma saldos de todas as contratações num bloco só (Geane,
 // 30/12/2026 19:14): sobrou 1 mL do plano passado + contratou 4 mL
 // hoje = faltam 5 mL de preenchedor. Só pacote fechado e clube não
 // se misturam entre si — cada um continua separado. A chave é a do
 // procedimento (preenchedor/preenchimento = filler), não o nome
 // escrito nem o plano; botox segue por região.
 const canonicalProcedureKey=(key,name='')=>{if(key&&key!=='other')return key;const text=fold(name);if(/preenchedor|preenchimento|filler|hialuron/.test(text))return 'filler';if(/capilar/.test(text))return 'hair';if(/microagulhamento/.test(text))return 'microneedling';if(/bioestimulador|radiesse|sculptra/.test(text))return 'biostimulator';if(isBotoxItem(key,name))return 'botox';return key||'';};
 const procedureBlockKey=(key,name,unit='',botox=false)=>botox?'botox|'+fold(name):(canonicalProcedureKey(key,name)?'key:'+canonicalProcedureKey(key,name)+'|'+unit:'name:'+fold(name)+'|'+unit);
 const regionOfName=name=>{const text=String(name||'').toLowerCase();if(/terço superior/.test(text))return 'Terço superior da face';if(/mandib/.test(text))return 'Mandíbula';if(/labial|lábio/.test(text))return 'Lábios';if(/olheira/.test(text))return 'Olheiras';return '';};
 const regionOf=(proc,meta)=>regionOfName((meta?.name||'')+' '+(proc?.procedure_name||''));
 const nowTime=()=>new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date());
 const lastPreAttendance=()=>{
  const notes=String(detail.patient.notes||'');
  const found=[...notes.matchAll(/^(Confirmação|Atualização) pré-atendimento em (\d{2}\/\d{2}\/\d{4})(?: às (\d{2}:\d{2}))?([^\n]*)/gm)].at(-1);
  if(!found)return null;
  const [date,month,year]=found[2].split('/');
  return {kind:found[1],date:found[2],on:`${year}-${month}-${date}`,time:found[3]||null,detail:String(found[4]||'').replace(/^[:.\s]+/,'')};
 };
 const preAttendanceCycle=()=>{try{return chart?.documentsCycle?.()||null;}catch{return null;}};
 const cycleStateLabel=state=>({current:'vigente',expiring:'vencendo',expired:'vencido',unsigned:'aguardando assinatura',missing:'sem assinatura'}[state]||state);
 function showPreAttendanceError(error){
  preAttendanceFlash={patientId:detail?.patient?.id,title:'Não foi possível registrar',text:error.message,error:true};
  paintDetail();
  requestAnimationFrame(()=>dialog.querySelector('.ficha-pront-pre')?.scrollIntoView({block:'nearest'}));
 }
 async function confirmPreAttendanceNone(button){
  if(preAttendanceSaving)return;
  preAttendanceSaving=true;
  const label=button?.textContent;
  if(button){button.disabled=true;button.textContent='Registrando…';}
  const on=today(),time=nowTime(),name=detail.patient.name;
  try{
   await appendToPatientNotes(`Confirmação pré-atendimento em ${fmt(on)} às ${time}: nada mudou. Confirmado por ${name}; registrado pela equipe.`);
   preAttendanceFlash={patientId:detail.patient.id,title:`Condições confirmadas em ${fmt(on)} às ${time} — nada mudou`,text:`Registrado na ficha de ${name}. Anamnese e termo do ciclo anual seguem valendo; na próxima sessão, pergunte de novo se algo mudou.`};
   paintDetail();
   requestAnimationFrame(()=>dialog.querySelector('[data-prontuario-pre-card]')?.scrollIntoView({block:'nearest'}));
  }finally{
   preAttendanceSaving=false;
   if(button&&button.isConnected){button.disabled=false;button.textContent=label;}
  }
 }
 async function preparePreAttendanceTerms(button){
  if(preAttendanceSaving)return;
  preAttendanceSaving=true;
  const label=button?.textContent;
  if(button){button.disabled=true;button.textContent='Preparando…';}
  try{
   const created=await chart?.prepareConsentTerms?.()||0;
   preAttendanceFlash={patientId:detail.patient.id,title:created?'Termo novo preparado para assinar':'Nenhum termo novo a preparar',text:created?`${created} termo(s) aguardando assinatura em Documentos. Colha a assinatura da paciente antes do procedimento.`:'Os termos dos procedimentos contratados estão vigentes ou já aguardam assinatura.'};
   paintDetail();
   requestAnimationFrame(()=>dialog.querySelector('[data-prontuario-pre-card]')?.scrollIntoView({block:'nearest'}));
  }finally{
   preAttendanceSaving=false;
   if(button&&button.isConnected){button.disabled=false;button.textContent=label;}
  }
 }
 const photoAuthorizations=()=>{
  const notes=String(detail.patient.notes||'');
  const find=re=>{const m=[...notes.matchAll(re)].at(-1);return m?m[1]:null;};
  return {
   clinical:find(/Autorização de foto para documentação clínica: ([^\n]+)/g),
   social:find(/Autorização de uso de imagem (?:em redes sociais|para divulgação \(Instagram, site e materiais da clínica\)): ([^\n]+)/g),
  };
 };
 function prontuarioData(){
  const data=overviewData(),groups=chart?.clinicalGroups?.()||[];
  const procById=new Map((detail.procedures||[]).map(row=>[row.id,row]));
  const metaOf=proc=>chart?.ready()?chart.metadata(proc):{};
  const groupedIds=new Set(groups.flatMap(group=>group.procedures.map(proc=>proc.id)));
  const history=[];
  for(const group of groups)for(const session of group.sessions){
   if(session.status!=='completed')continue;
   const first=session.items[0];
   history.push({on:session.performedOn,time:session.performedTime||'',kind:'sessao',title:group.name+' — Sessão '+session.number+' de '+group.total,region:'',quantity:'1 sessão',status:'Realizado',sessionId:session.id,groupId:group.id,notes:session.notes||first?.notes||'',professional:''});
  }
  for(const proc of detail.procedures||[]){
   if(proc.status==='cancelled'||groupedIds.has(proc.id))continue;
   const meta=metaOf(proc);
   const procTitle=chart?.ready()?chart.procedureName(proc):(proc.procedure_name||proc.procedure_key);history.push({on:proc.performed_on,kind:/^retorno$/i.test(procTitle)?'retorno':/^intercorr/i.test(procTitle)?'intercorrencia':'procedimento',title:procTitle,region:regionOf(proc,meta),quantity:meta.volumeMl!=null?fmtUnit(meta.volumeMl,proc.procedure_key==='botox'||/botox|toxina/i.test(chart?.procedureName?.(proc)||proc.procedure_name||'')?'U':'mL'):'',status:'Realizado',procedureId:proc.id,notes:proc.notes||'',professional:meta.professional||''});
  }
  const linkedProcIds=new Set(history.map(item=>item.procedureId).filter(Boolean));
  // Um atendimento, um registro (Ingrid, 15/12/2026): agendamento concluído
  // sem procedureId que casa em data+título com o registro clínico é o
  // mesmo atendimento — funde horário/vínculo e não duplica a linha.
  // Nada é apagado; só a exibição deduplica.
  const sameVisit=(a,b)=>{const x=fold(a).replace(/\s*—.*$/,'').trim(),y=fold(b).replace(/\s*—.*$/,'').trim();return x&&y&&(x===y||(x.length>=8&&y.includes(x))||(y.length>=8&&x.includes(y)));};
  for(const appt of data.appointments||[]){
   if(appt.status!=='completed')continue;
   const match=(appt.procedureId&&history.find(item=>item.procedureId===appt.procedureId))||history.find(item=>item.on===appt.on&&sameVisit(item.title,appt.title));
   if(match){if(!match.time&&appt.time)match.time=appt.time;if(!match.appointmentId)match.appointmentId=appt.id;continue;}
   const kind=/avalia/i.test(appt.title)?'avaliacao':/retorno/i.test(appt.title)?'retorno':'agendamento';
   history.push({on:appt.on,time:appt.time||'',kind,title:appt.title,region:'',quantity:'',status:'Realizado',appointmentId:appt.id,notes:'',professional:''});
  }
  history.sort((a,b)=>String(b.on).localeCompare(String(a.on))||String(b.time||'').localeCompare(String(a.time||'')));
  // Saldos por quantidade: só o contratado registrado, nunca o
  // planejado (Geane, 30/12/2026 19:58 — planejou 10 mL, contratou
  // 7 mL, bloco mostrava "10 de 17 feitos"). Planejado não vira
  // contratado aqui nem em nenhum bloco; quem manda no contratado é
  // a contratação. Este saldo é só reserva para procedimento sem
  // contratação correspondente (ver dedupe por chave nos blocos e
  // no Novo Registro — as duas fontes nunca somam).
  const byName=new Map();
  for(const proc of detail.procedures||[]){
   if(proc.status==='cancelled')continue;
   const meta=metaOf(proc);
   if(meta.volumeMl==null)continue;
   // Botox não vira saldo de unidades: U usada fica só no histórico.
   if(isBotoxItem(proc.procedure_key,chart?.ready()?chart.procedureName(proc):proc.procedure_name))continue;
   const name=chart?.ready()?chart.procedureName(proc):proc.procedure_name,key=procedureBlockKey(proc.procedure_key,name,unitForKey(proc.procedure_key,name));
   if(!byName.has(key))byName.set(key,{name,contracted:Number(meta.quantity||0),executed:0,unit:unitForKey(proc.procedure_key,name),procedureKey:proc.procedure_key,procedureId:proc.id,region:regionOf(proc,meta),product:meta.product||'',lot:meta.lot||'',firstOn:proc.performed_on});
   const balance=byName.get(key);
   balance.executed+=Number(meta.volumeMl||0);
   if(proc.performed_on<balance.firstOn){balance.firstOn=proc.performed_on;balance.contracted=Number(meta.quantity||0);balance.procedureId=proc.id;}
  }
  const balances=[...byName.values()].map(balance=>({...balance,planned:null,plannedNotContracted:null,remaining:Math.max(0,balance.contracted-balance.executed)}));
  return {data,groups,history,balances};
 }
 const taggedName=(title,tag)=>tag&&!new RegExp(tag,'i').test(title)?title+' — '+tag:title;
 const pickName=item=>taggedName(item.title,item.type==='club'?'Clube':item.isPackage?'Pacote':'');
 function prontuarioProtocols(){
  const {data,groups,balances}=prontuarioData(),cards=[];
  if(data.club){
   const cycles=data.cycles||[],done=data.attendedCycles.length;
   cards.push({kind:'clube',icon:'users',title:data.club.title,sub:'Clube',done,total:cycles.length,remaining:Math.max(0,cycles.length-done),unit:'sessões',sessions:cycles.map(cycle=>{
    if(cycle.attended){const appt=(data.appointments||[]).find(row=>row.on===cycle.scheduledOn&&row.status==='completed');return {label:'Sessão '+cycle.cycle+' de '+cycles.length,date:cycle.scheduledOn,status:'Realizado',action:appt?.procedureId?{kind:'procedure',id:appt.procedureId,label:'Ver registro'}:null};}
    if(cycle.status==='booked')return {label:'Sessão '+cycle.cycle+' de '+cycles.length,date:cycle.scheduledOn,status:'Agendada',action:{kind:'appointment',id:cycle.appointmentId,label:'Ver agendamento'}};
    return {label:'Sessão '+cycle.cycle+' de '+cycles.length,date:null,status:'Aguardando liberação da '+cycle.requiredPaid+'ª parcela',action:null};
   })});
  }
  for(const group of groups){
   if(group.kind&&group.kind!=='package')continue;
   const total=group.openEnded?null:group.total;
   cards.push({kind:'protocolo',icon:'board',title:group.name,sub:'Pacote',done:group.done,total,remaining:total==null?null:Math.max(0,total-group.done),unit:'sessões',sessions:Array.from({length:total||Math.max(group.done,1)},(_,index)=>{
    const n=index+1,session=group.sessions.find(row=>row.number===n);
    if(session)return {label:'Sessão '+n+(total?' de '+total:''),date:session.performedOn,status:'Realizado',action:{kind:'session',id:session.id,groupId:group.id,label:'Ver registro'}};
    return {label:'Sessão '+n+(total?' de '+total:''),date:null,status:'A realizar',action:{kind:'session-new',groupId:group.id,number:n,label:'Registrar sessão'}};
   })});
  }
  // Blocos por procedimento (Geane, 30/12/2026): procedimento avulso
  // não é sessão e não aparece por contratação. Preenchimento é volume
  // (mL, usa tudo ou fraciona), botox é contratado por região, 1
  // aplicação, sem unidade fixa (U só no atendimento), o resto é
  // quantidade contratado/feito/falta. Sessão definida só em pacote e
  // clube — cada pacote/clube continua separado, porque é um pacote.
  // Sem vincular ao plano (Geane, 30/12/2026 19:13): só blocos dos
  // procedimentos contratados, sem agrupar pelo nome do planejamento
  // (Rejuvenescimento global não aparece aqui). Avulso soma os saldos
  // de todas as contratações (19:14: 1 mL que sobrou + 4 mL novos =
  // faltam 5 mL); só pacote fechado e clube não se misturam entre si.
  const isPackageControl=control=>!control.planningItems&&(['package','continuity'].includes(control.contractType)||/pacote|combo|protocolo/i.test(control.title||''));
  const blocks=new Map();
  const blockFor=(name,unit,botox=false,procedureKey='')=>{
   const key=procedureBlockKey(procedureKey,name,unit,botox);
   if(!blocks.has(key))blocks.set(key,{kind:'bloco',icon:'target',title:name,sub:botox?'Botox':'Procedimento',done:0,total:0,unit:botox?'':unit,botox,remaining:0,sessions:[],action:null});
   return blocks.get(key);
  };
  // Uma fonte só por procedimento (Geane, 30/12/2026 19:58): havendo
  // contratação do procedimento, o bloco lê só ela (contratado/feito/
  // falta da contratação). O saldo por quantidade dos registros é o
  // mesmo feito contado de novo — somar os dois dava "10 de 17"
  // (5 feitos + 5 de novo; 10 planejados + 7 contratados). Saldo por
  // quantidade só entra sem contratação correspondente.
  const contractBlockKeys=new Set();
  for(const control of data.contracts||[]){
   if(control.club||isPackageControl(control))continue;
   for(const item of control.items||[]){
    if(control.planningItems&&(item.isPackage||/pacote/i.test(item.name||'')))continue;
    const botox=isBotoxItem(item.procedureKey,item.name||control.title)||item.unit==='U';
    const unit=botox?'':item.unit==='sessões'?'':(item.unit||'');
    const contracted=botox?Number(item.quantity||0):unit?Number(item.contractedQuantity||0):Number(item.quantity||0);
    const done=botox?Number(item.used||0):unit?Number(item.executedQuantity||0):Number(item.used||0);
    if(contracted>0||done>0)contractBlockKeys.add(procedureBlockKey(item.procedureKey,item.name||control.title,unit,botox));
   }
  }
  for(const balance of balances){
   const unit=balance.unit==='sessões'?'':balance.unit;
   if(contractBlockKeys.has(procedureBlockKey(balance.procedureKey,balance.name,unit)))continue;
   const block=blockFor(balance.name,unit,false,balance.procedureKey);
   block.done+=balance.executed;block.total+=balance.contracted;block.remaining+=balance.remaining;
   if(balance.region&&!block.sub.includes(balance.region))block.sub=balance.region;
   if(balance.remaining>0&&!block.action)block.action={kind:'new-quantity',name:balance.name,label:'Registrar o que foi feito',key:'quantity:'+fold(balance.name)};
  }
  const groupProcedureIds=new Set(groups.filter(group=>!group.kind||group.kind==='package').flatMap(group=>group.procedures.map(proc=>proc.id)));
  for(const control of data.contracts||[]){
   if(control.club)continue;
   const procedureIds=control.procedureIds||[];
   if(procedureIds.some(id=>groupProcedureIds.has(id)))continue;
   if(isPackageControl(control)){
    const total=control.count,used=control.used||0;
    if(total==null)continue;
    const pending=Math.max(0,total-used);
    if(pending<=0&&used<=0)continue;
    const performed=[...(control.uses||[])].filter(use=>use.on).sort((a,b)=>String(a.on).localeCompare(String(b.on)));
    const sessions=[];
    for(let n=1;n<=total;n++){
     if(n<=used){const use=performed[n-1];sessions.push({label:'Sessão '+n+' de '+total,date:use?.on||null,status:'Realizado',action:use?.procedureId?{kind:'procedure',id:use.procedureId,label:'Ver registro'}:null});}
     else sessions.push({label:'Sessão '+n+' de '+total,date:null,status:control.releaseHold==='awaiting-payment'?'Aguardando pagamento':'A realizar',action:null});
    }
    const balance=Number(control.balance||0);
    const firstPending=(control.items||[]).find(item=>Math.max(0,(item.quantity??0)-(item.used??0))>0);
    cards.push({kind:'pacote',icon:'board',title:control.title,sub:'Pacote',done:used,total,remaining:pending,unit:'sessões',sessions,action:pending>0?{name:control.title,label:'Registrar sessão do pacote',key:'contract:'+control.targetId+':'+(firstPending?.id||'primary')}:null});
    continue;
   }
   for(const item of control.items||[]){
    if(control.planningItems&&(item.isPackage||/pacote/i.test(item.name||''))){
     const total=item.quantity,used=item.used||0,pending=Math.max(0,total-used);
     if(total>0)cards.push({kind:'pacote',icon:'board',title:item.name,sub:'Pacote',done:used,total,remaining:pending,unit:'sessões',sessions:[],action:pending>0?{name:item.name,label:'Registrar sessão do pacote',key:'contract:'+control.targetId+':'+item.id}:null});
     continue;
    }
    const botox=isBotoxItem(item.procedureKey,item.name||control.title)||item.unit==='U';
    const unit=botox?'':item.unit==='sessões'?'':(item.unit||'');
    // Botox conta aplicações da região, nunca unidades contratadas.
    const contracted=botox?Number(item.quantity||0):unit?Number(item.contractedQuantity||0):Number(item.quantity||0);
    const done=botox?Number(item.used||0):unit?Number(item.executedQuantity||0):Number(item.used||0);
    const remaining=botox?Math.max(0,contracted-done):unit?Number(item.remainingQuantity??Math.max(0,contracted-done)):Math.max(0,contracted-done);
    if(contracted<=0&&done<=0)continue;
    const block=blockFor(item.name||control.title,unit,botox,item.procedureKey);
    block.done+=done;block.total+=contracted;block.remaining+=remaining;
    if(remaining>0&&!block.action)block.action={name:item.name||control.title,label:'Registrar o que foi feito',key:'contract:'+control.targetId+':'+item.id};
   }
  }
  for(const block of blocks.values())cards.push(block);
  return cards;
 }
 function prontuarioHistoryHtml(){
  const {history}=prontuarioData(),q=fold(prontuarioQuery);
  const cutoff=prontuarioPeriod==='todos'?null:(()=>{const d=new Date(today()+'T12:00:00');d.setDate(d.getDate()-Number(prontuarioPeriod));return d.toISOString().slice(0,10);})();
  const filtered=history.filter(item=>{
   if(prontuarioType!=='todos'&&item.kind!==prontuarioType)return false;
   if(cutoff&&item.on<cutoff)return false;
   if(q&&!fold([item.title,item.region,item.notes].filter(Boolean).join(' ')).includes(q))return false;
   return true;
  });
  if(!filtered.length)return '<p class="rel-muted">Nenhum registro neste filtro.</p>';
  const iconFor=kind=>kind==='sessao'?'board':kind==='avaliacao'?'file':kind==='retorno'?'calendar':kind==='intercorrencia'?'warning':'target';
  let newMarked=false;
  return `<ol class="ficha-timeline-list">${filtered.map(item=>{
   const isNew=!newMarked&&prontuarioSavedFlash?.patientId===detail.patient.id&&item.on===prontuarioSavedFlash.on&&fold(item.title).includes(fold(prontuarioSavedFlash.title));
   if(isNew)newMarked=true;
   const detailAction=item.procedureId?`<button type="button" class="rel-link" data-rel-procedure="${esc(item.procedureId)}">Ver registro</button><button type="button" class="rel-link chart-danger" data-rel-delete-procedure="${esc(item.procedureId)}">Excluir registro</button>`
    :item.sessionId?`<button type="button" class="rel-link" data-chart-session="${esc(item.sessionId)}" data-group-id="${esc(item.groupId)}">Ver registro</button>`
    :item.appointmentId?`<button type="button" class="rel-link" data-chart-appointment="${esc(item.appointmentId)}">Ver agendamento</button>`:'';
   const details=item.notes?`<details class="ficha-pront-details"><summary>Ver detalhes deste registro</summary><p class="rel-preserved-notes">${esc(item.notes)}</p></details>`:'';
   return `<li class="ficha-timeline-item${isNew?' ficha-timeline-item-new':''}">${timelineDateHtml(item.on,item.time)}<span class="ficha-timeline-icon" aria-hidden="true">${B.icon(iconFor(item.kind))}</span><div class="ficha-timeline-text"><strong>${esc(item.title)}</strong><p>${[item.region,item.quantity].filter(Boolean).join(' · ')||'Registro clínico'}</p>${details}</div><div class="ficha-pront-status">${isNew?'<span class="ficha-pront-new-badge">Novo</span>':''}<span class="ficha-pront-chip">${esc(item.status)}</span>${detailAction}</div></li>`;
  }).join('')}</ol>`;
 }
 function bindProntuario(){
  const query=dialog.querySelector('[data-prontuario-query]');
  if(query){query.value=prontuarioQuery;query.addEventListener('input',()=>{prontuarioQuery=query.value;const list=dialog.querySelector('[data-prontuario-history]');if(list)list.innerHTML=prontuarioHistoryHtml();});}
  const type=dialog.querySelector('[data-prontuario-type]');
  if(type){type.value=prontuarioType;type.addEventListener('change',()=>{prontuarioType=type.value;const list=dialog.querySelector('[data-prontuario-history]');if(list)list.innerHTML=prontuarioHistoryHtml();});}
  const period=dialog.querySelector('[data-prontuario-period]');
  if(period){period.value=prontuarioPeriod;period.addEventListener('change',()=>{prontuarioPeriod=period.value;const list=dialog.querySelector('[data-prontuario-history]');if(list)list.innerHTML=prontuarioHistoryHtml();});}
 }
 function prontuarioPanel(){
  if(!chart?.ready())return '<p class="rel-notice">Atualize a ficha para carregar o Prontuário.</p>';
  const alerts=parseAnamnesisAlerts(),last=lastPreAttendance(),auth=photoAuthorizations();
  const {history,balances}=prontuarioData(),cards=prontuarioProtocols();
  // Painéis laterais do mockup: o "Novo Registro Clínico" usa os mesmos
  // itens do picker (só o contratado com saldo); o detalhe do protocolo
  // mostra o Lumina Skin aberto, com as mesmas ações do cartão.
  const pickerItems=contractedPickerItems();
  const featured=cards.find(card=>card.kind==='protocolo'&&/lumina/i.test(card.title))||cards.find(card=>card.kind==='protocolo')||null;
  const alertSummary=[alerts.allergies[0]?('alergia a '+alerts.allergies[0]):'',alerts.medications[0]?('uso de '+alerts.medications[0]):'',alerts.conditions[0]||''].filter(Boolean).join(' · ');
  const evolutions=history.filter(item=>item.notes).map((item,index,rows)=>{
   const prev=rows[index+1];
   return `<article class="ficha-pront-evolution"><header><div><strong>${esc(item.title)}</strong><p>${esc(overviewShortDate(item.on))}${item.professional?' · '+esc(item.professional):''}</p></div></header><p class="rel-preserved-notes">${esc(item.notes)}</p>${prev?`<p class="ficha-pront-prev">Evolução anterior: ${esc(prev.title)} em ${esc(overviewShortDate(prev.on))}.</p>`:''}</article>`;
  }).join('')||'<p class="rel-muted">Nenhuma evolução registrada ainda.</p>';
  const drafts=clinicalDrafts.filter(draft=>draft.patientId===detail.patient.id);
  // Linhas de sessão de um protocolo — usadas no cartão e no painel lateral.
  const protocolSessionRows=card=>(card.sessions||[]).map(session=>`<li><div><strong>${esc(session.label)}</strong><span>${session.date?esc(overviewShortDate(session.date)):esc(session.status)}</span></div>${session.action?session.action.kind==='procedure'?`<button type="button" class="rel-link" data-rel-procedure="${esc(session.action.id)}">${esc(session.action.label)}</button>`:session.action.kind==='appointment'?`<button type="button" class="rel-link" data-chart-appointment="${esc(session.action.id)}">${esc(session.action.label)}</button>`:session.action.kind==='session'?`<button type="button" class="rel-link" data-chart-session="${esc(session.action.id)}" data-group-id="${esc(session.action.groupId)}">${esc(session.action.label)}</button>`:`<button type="button" class="rel-link" data-chart-session="" data-group-id="${esc(session.action.groupId)}" data-session-number="${esc(session.action.number)}">${esc(session.action.label)}</button>`:''}</li>`).join('');
  // Blocos simples (Geane, 30/12/2026): nome — Clube/Pacote quando
  // for, progresso curto feito de contratado e saldo que falta.
  const cardName=card=>{
   const tag=card.kind==='clube'?'Clube':['pacote','protocolo'].includes(card.kind)?'Pacote':'';
   return taggedName(card.title,tag);
  };
  const qtyWord=(card,value)=>{
   if(card.botox)return value===1?'aplicação':'aplicações';
   if(card.unit==='sessões')return value===1?'sessão':'sessões';
   return card.unit||'';
  };
  const num=value=>String(Math.round(Number(value||0)*100)/100).replace('.',',');
  const progressText=card=>{
   if(card.total==null)return num(card.done)+' '+(qtyWord(card,card.done)||'')+' feitos';
   if(card.botox)return num(card.done)+' '+(card.done===1?'aplicação':'aplicações')+' de '+num(card.total)+' '+(card.done===1?'feita':'feitas');
   if(card.unit==='sessões')return num(card.done)+' '+(card.done===1?'sessão':'sessões')+' de '+num(card.total)+' '+(card.done===1?'feita':'feitas');
   if(card.unit)return num(card.done)+' '+card.unit+' de '+num(card.total)+' feitos';
   return num(card.done)+' de '+num(card.total)+' feitos';
  };
  const saldoText=card=>{
   if(card.remaining==null)return '';
   if(card.remaining<=0)return 'Concluído';
   const word=qtyWord(card,card.remaining);
   return (card.remaining===1?'Falta ':'Faltam ')+num(card.remaining)+(word?' '+word:'');
  };
  const protocolCardHtml=card=>{
   const sessionRows=protocolSessionRows(card);
   const pct=card.total?Math.round(clampPercent(card.done,card.total)/5)*5:0;
   const sub=card.kind==='bloco'&&card.sub&&!['Procedimento','Botox'].includes(card.sub)?card.sub:'';
   return `<details class="ficha-pront-protocol${card===featured?' ficha-pront-protocol-featured':''}"><summary class="ficha-pront-block-row"><span class="ficha-pront-protocol-text"><strong>${esc(cardName(card))}</strong>${sub?`<small>${esc(sub)}</small>`:''}<span class="ficha-pront-bar"><span data-bar-width="${pct}"></span></span></span><span class="ficha-pront-block-progress"><strong>${esc(progressText(card))}</strong><small>${esc(saldoText(card))}</small></span></summary><div class="ficha-pront-protocol-body">${sessionRows?`<ul class="ficha-pront-sessions">${sessionRows}</ul>`:''}<div class="ficha-pront-action">${card.action?`<button type="button" class="btn secondary" data-prontuario-new data-prontuario-preselect="${esc(card.action.key||card.action.name||'')}">${esc(card.action.label)}</button>`:''}</div></div></details>`;
  };
  // Só blocos de procedimentos, sem agrupar pelo plano.
  const protocolCards=cards.map(protocolCardHtml).join('')||'<p class="rel-muted">Nenhum protocolo ou contratação com saldo.</p>';
  const railNew=`<section class="ficha-card ficha-rail-new"><header><span class="ficha-card-icon" aria-hidden="true">${B.icon('file')}</span><h3>Novo Registro Clínico</h3></header>
   <p><strong>O que será realizado hoje?</strong></p>
   <p class="rel-muted">Tratamentos contratados disponíveis</p>
   <div class="ficha-rail-picks">${pickerItems.map(item=>`<label class="ficha-rail-pick"><input type="radio" name="ficha-rail-pick" value="${esc(item.key)}"><span><strong>${esc(pickName(item))}</strong><small>${esc(item.sub||'')}</small></span></label>`).join('')}<label class="ficha-rail-pick"><input type="radio" name="ficha-rail-pick" value="other"><span><strong>Registro clínico</strong><small>Escrevo o que fiz</small></span></label></div>
   <button type="button" class="btn primary" data-rail-start-record>Iniciar registro clínico</button>
  </section>`;
  const railProtocol=featured?`<section class="ficha-card ficha-rail-protocol"><header><button type="button" class="rel-link ficha-rail-back" data-rail-protocol-back aria-label="Voltar aos protocolos">‹</button><span class="ficha-card-icon" aria-hidden="true">${B.icon(featured.icon)}</span><div><h3>${esc(cardName(featured))}</h3></div></header>
   <p class="ficha-rail-progress"><strong>${esc(progressText(featured))}</strong><span class="ficha-pront-bar"><span data-bar-width="${Math.round(clampPercent(featured.done,featured.total)/5)*5}"></span></span></p>
   ${featured.sessions?.length?`<ul class="ficha-pront-sessions">${protocolSessionRows(featured)}</ul>`:''}
  </section>`:'';
  return `<div class="ficha-pront">
   ${prontuarioSavedFlash&&prontuarioSavedFlash.patientId===detail.patient.id?`<div class="ficha-pront-saved" role="status"><span class="ficha-pront-saved-check" aria-hidden="true">✓</span><div><strong>Registro clínico salvo — ${esc(prontuarioSavedFlash.title)}</strong><p>${esc(fmt(prontuarioSavedFlash.on))}${prontuarioSavedFlash.time?' às '+esc(prontuarioSavedFlash.time):''} · Já está no histórico abaixo, marcado como novo. Nenhuma venda ou cobrança foi gerada.</p></div><button type="button" class="rel-link" data-prontuario-dismiss-saved>Dispensar</button></div>`:''}
   ${preAttendanceFlash&&preAttendanceFlash.patientId===detail.patient.id?`<div class="ficha-pront-saved${preAttendanceFlash.error?' ficha-pront-saved-error':''}" role="status"><span class="ficha-pront-saved-check" aria-hidden="true">${preAttendanceFlash.error?'!':'✓'}</span><div><strong>${esc(preAttendanceFlash.title)}</strong><p>${esc(preAttendanceFlash.text)}</p></div><button type="button" class="rel-link" data-prontuario-pre-dismiss>Dispensar</button></div>`:''}
   <section class="ficha-card ficha-pront-head"><header><span class="ficha-card-icon" aria-hidden="true">${B.icon('file')}</span><div><h3>Prontuário clínico</h3><p>Histórico de atendimentos, procedimentos e protocolos.</p></div><button type="button" class="btn primary" data-rel-new-clinical-record>${B.icon('plus')}Novo registro clínico</button></header>
    <div class="ficha-pront-filters"><label class="ficha-pront-search"><span class="sr-only">Buscar no prontuário</span><input type="search" data-prontuario-query placeholder="Buscar no prontuário…" maxlength="200"></label><label class="ficha-filter"><span>Tipo</span><select data-prontuario-type>${PRONTUARIO_TYPES.map(([value,label])=>`<option value="${value}">${label}</option>`).join('')}</select></label><label class="ficha-filter"><span>Período</span><select data-prontuario-period>${PRONTUARIO_PERIODS.map(([value,label])=>`<option value="${value}">${label}</option>`).join('')}</select></label></div>
   </section>
   <div class="ficha-pront-duo">
   <section class="ficha-card ficha-pront-alerts"><header><span class="ficha-card-icon" aria-hidden="true">${B.icon('warning')}</span><h3>Alertas clínicos</h3></header>
    ${(alerts.clinical||[]).map(alert=>`<p class="doc-clinical-alert${alert.severity==='contra'?' doc-clinical-alert-contra':''}" role="alert">${alert.severity==='contra'?'⛔':'⚠'} ${esc(alert.label)}</p>`).join('')}
    ${alertSummary?`<p>${esc(alertSummary)}</p>`:((alerts.clinical||[]).length?'':'<p>Nenhum alerta na anamnese.</p>')}
    <button type="button" class="rel-link" data-rel-detail-tab="documentos">Ver anamnese</button>
   </section>
   ${(()=>{const cycle=preAttendanceCycle();const anamnesis=cycle?.anamnesis;const consents=cycle?.consents||[];const needsTerm=consents.some(row=>row.needsTerm);const anamnesisNeeds=anamnesis&&['missing','unsigned','expired','expiring'].includes(anamnesis.state);const confirmedToday=last&&last.on===today();
   const termName=key=>({botox:'Botox',filler:'Preenchimento',biostimulator:'Bioestimulador de colágeno',cleansing:'Limpeza de pele',peeling:'Peeling químico',microneedling:'Microagulhamento',hair:'Tratamento capilar',skinbooster:'Skinbooster',peim:'PEIM (escleroterapia)',intradermotherapy:'Intradermoterapia / mesoterapia','hydration-detox':'Hidratação profunda e detox de pele',other:'Outro procedimento'}[key]||key);
   const vigenteAte=[anamnesis?.expiresOn,...consents.map(row=>row.expiresOn)].filter(Boolean).sort().at(-1);
   const docsOk=anamnesis&&!anamnesisNeeds&&!needsTerm;
   return `<section class="ficha-card ficha-pront-pre" data-prontuario-pre-card><header><span class="ficha-card-icon" aria-hidden="true">${B.icon('chat')}</span><h3>Algo mudou desde a última vez?</h3></header>
    <p><strong>Medicamento novo, doença nova, gravidez, alergia nova ou procedimento em outro lugar?</strong></p>
    ${last?`<p class="ficha-pront-pre-seal" role="status">✓ ${last.kind==='Confirmação'?`Nada mudou · confirmado em ${esc(last.date)}${last.time?' às '+esc(last.time):''}`:`Algo mudou · registrado em ${esc(last.date)}${last.time?' às '+esc(last.time):''}`}${confirmedToday?' · hoje':''}</p>`:''}
    ${anamnesisNeeds?`<p class="rel-notice" role="alert">Anamnese ${esc(cycleStateLabel(anamnesis.state))} — atualizar antes do atendimento.</p>`:''}
    ${needsTerm?`<p class="rel-notice" role="alert">Falta termo vigente — preparar antes do procedimento.</p>`:''}
    ${docsOk?`<p class="ficha-alert-source">Anamnese e ${consents.length} ${consents.length===1?'termo vigentes':'termos vigentes'}${vigenteAte?' até '+esc(fmt(vigenteAte)):''}.</p>`:''}
    ${consents.length?`<details class="ficha-pront-terms"><summary>Ver termos</summary><ul>${consents.map(row=>`<li>${esc(termName(row.procedureKey))}: ${esc(cycleStateLabel(row.state))}${row.expiresOn?' · válido até '+esc(fmt(row.expiresOn)):''}${row.awaitingDocumentId?' · aguardando assinatura':''}</li>`).join('')}</ul></details>`:''}
    <div class="ficha-pront-pre-actions"><button type="button" class="btn primary" data-prontuario-pre-none>Não mudou nada</button><button type="button" class="btn secondary" data-prontuario-pre-change>Sim, mudou algo</button>${anamnesisNeeds?'<button type="button" class="btn secondary" data-prontuario-pre-anamnesis>Atualizar anamnese</button>':''}${needsTerm?'<button type="button" class="btn secondary" data-prontuario-pre-terms>Preparar termo novo</button>':''}</div>
   </section>`;})()}
   </div>
   ${drafts.length?`<section class="ficha-card"><header><h3>Rascunhos de registro clínico</h3></header><p class="rel-muted">Rascunhos não consomem sessões ou quantidades contratadas.</p><ul class="ficha-actions-list">${drafts.map(draft=>`<li><strong>${esc(draft.title)}</strong><span>Salvo em ${esc(fmt(draft.createdOn))}</span><span><button type="button" class="rel-link" data-prontuario-draft-continue="${esc(draft.id)}">Continuar</button> · <button type="button" class="rel-link" data-prontuario-draft-discard="${esc(draft.id)}">Descartar</button></span></li>`).join('')}</ul></section>`:''}
   <div class="ficha-pront-layout"><div class="ficha-pront-main"><div class="ficha-pront-cols">
    <section class="ficha-card" data-detail-section="execucao"><header><h3>Procedimentos, pacotes e clubes</h3></header>${chart.clubs?.()||''}<div class="ficha-pront-protocols">${protocolCards}</div>
    </section>
    <section class="ficha-card ficha-timeline"><header><span class="ficha-card-icon" aria-hidden="true">${B.icon('clock')}</span><div><h3>Histórico de atendimentos</h3><p>Do mais recente para o mais antigo. Detalhes só ao abrir o registro.</p></div></header>
     <div data-prontuario-history>${prontuarioHistoryHtml()}</div>
    </section>
   </div>
   <section class="ficha-card"><header><h3>Evoluções por atendimento</h3></header><div class="ficha-pront-evolutions">${evolutions}</div></section>
   <section class="ficha-card"><header><h3>Fotos e documentos</h3></header>
    <p class="rel-muted">As fotografias ficam armazenadas internamente e não aparecem na tela principal do prontuário.</p>
    <div class="ficha-pront-pre-actions"><button type="button" class="btn secondary" data-rel-detail-tab="documentos">Fotografias</button><button type="button" class="btn secondary" data-rel-detail-tab="documentos">Documentos</button></div>
    <ul class="ficha-actions-list">
     <li><strong>Autorização de foto para documentação clínica</strong><span>${auth.clinical?esc(auth.clinical):'Não registrada'}</span><button type="button" class="rel-link" data-prontuario-auth="clinical">Registrar</button></li>
     <li><strong>Autorização de uso de imagem para divulgação (Instagram, site e materiais da clínica)</strong><span>${auth.social?esc(auth.social):'Não registrada'}</span><button type="button" class="rel-link" data-prontuario-auth="social">Registrar</button></li>
    </ul>
    <p class="rel-muted">A autorização para documentação clínica é separada da autorização de uso de imagem em redes sociais.</p>
   </section>
    </div>
    <aside class="ficha-pront-rail">${railNew}${railProtocol}</aside>
   </div>
   <section class="ficha-card ficha-pront-how"><div class="ficha-pront-how-head"><span class="ficha-card-icon" aria-hidden="true">${B.icon('target')}</span><h3>Como funciona na prática</h3></div>
    <ol class="ficha-pront-steps"><li><span class="ficha-pront-step-num">1</span><div><strong>Planeje</strong><span>Monte o plano clínico da paciente na aba Planejamento.</span></div></li><li><span class="ficha-pront-step-num">2</span><div><strong>Contrate</strong><span>Defina o que será executado agora (procedimento, sessão, protocolo ou ciclo).</span></div></li><li><span class="ficha-pront-step-num">3</span><div><strong>Registre</strong><span>Selecione o que está contratado, preencha o registro clínico adaptado ao procedimento e salve.</span></div></li><li><span class="ficha-pront-step-num">4</span><div><strong>Acompanhe</strong><span>O sistema atualiza automaticamente o saldo, o progresso do protocolo e o histórico da paciente.</span></div></li></ol>
   </section>
  </div>`;
 }
 // ---- Novo registro clínico (tela 02, seção 6) ----
 // Mostra só o contratado com saldo disponível, por categoria. O
 // planejado nunca aparece como contratado. O registro não gera venda ou
 // cobrança: o financeiro é independente da execução.
 function contractedPickerItems(){
  const {data,groups,balances}=prontuarioData(),items=[];
  for(const group of groups){
   if(group.kind&&group.kind!=='package')continue;
   const total=group.openEnded?null:group.total;
   const next=Array.from({length:total||Math.max(group.done+1,1)},(_,i)=>i+1).find(n=>!group.sessions.some(row=>row.number===n&&row.status==='completed'));
   if(next==null)continue;
   const proc=group.procedures.find(row=>row.status!=='cancelled'&&row.consumed<(row.sessionCount||group.total||1));
   items.push({key:'protocol:'+group.id,type:'protocol',category:'protocolos',title:group.name,sub:'Sessão '+next+(total?' de '+total:''),groupId:group.id,sessionNumber:next,total,done:group.done,procedureId:proc?.id||group.procedures[0]?.id});
  }
  if(data.club){
   const cycles=data.cycles||[],nextBooked=cycles.find(cycle=>cycle.status==='booked'&&!cycle.attended);
   items.push({key:'club',type:'club',category:'recorrencia',title:data.club.title,sub:nextBooked?'Aplicação disponível no ciclo atual':'Sem aplicação liberada no ciclo atual',disabled:nextBooked?null:'Sem aplicação liberada no ciclo atual',disabledReason:nextBooked?'2ª aplicação agendada para '+fmt(nextBooked.scheduledOn)+' — o registro é feito no dia do atendimento.':null});
  }
  // Uma fonte só também no Novo Registro: havendo contratação do
  // procedimento, o saldo oferecido é o dela; o saldo por quantidade
  // dos registros não soma por cima (era a outra metade do "10 de 17").
  const pickerContractKeys=new Set();
  for(const control of data.contracts||[]){
   if(control.club)continue;
   const controlIsPackage=!control.planningItems&&(['package','continuity'].includes(control.contractType)||/pacote|combo|protocolo/i.test(control.title||''));
   for(const item of control.items||[]){
    if(controlIsPackage||(control.planningItems&&(item.isPackage||/pacote/i.test(item.name||''))))continue;
    const title=control.items.length>1?item.name:control.title;
    const botox=isBotoxItem(item.procedureKey,title)||item.unit==='U';
    const unit=botox?'':item.unit==='sessões'?'':(item.unit||'');
    const contracted=botox?Number(item.quantity||0):unit?Number(item.contractedQuantity||0):Number(item.quantity||0);
    if(contracted>0)pickerContractKeys.add(procedureBlockKey(item.procedureKey,title,unit,botox));
   }
  }
  for(const balance of balances){
   if(balance.remaining<=0)continue;
   if(pickerContractKeys.has(procedureBlockKey(balance.procedureKey,balance.name,balance.unit==='sessões'?'':balance.unit)))continue;
   items.push({key:'quantity:'+fold(balance.name),type:'quantity',category:'quantidade',title:balance.name,sub:'Saldo: '+fmtUnit(balance.remaining,balance.unit),unit:balance.unit,max:balance.remaining,contracted:balance.contracted,procedureKey:balance.procedureKey,name:balance.name});
  }
  // Pacotes contratados (mesmo critério dos cartões acima): entram no
  // "Novo Registro Clínico" quando ainda há sessões contratadas a
  // realizar, mesmo com saldo devedor — nesse caso o registro pede a
  // confirmação do aviso, sem bloquear (Geane, 12/12/2026).
  const groupProcedureIds=new Set(groups.filter(group=>!group.kind||group.kind==='package').flatMap(group=>group.procedures.map(proc=>proc.id)));
  const pickerBlocks=new Map();
  for(const control of data.contracts||[]){
   if(control.club)continue;
   const procedureIds=control.procedureIds||[];
   if(procedureIds.some(id=>groupProcedureIds.has(id)))continue;
   const controlIsPackage=!control.planningItems&&(['package','continuity'].includes(control.contractType)||/pacote|combo|protocolo/i.test(control.title||''));
   for(const item of control.items||[]){
    const isPackage=controlIsPackage||Boolean(control.planningItems&&(item.isPackage||/pacote/i.test(item.name||'')));
    const pending=item.quantity==null?null:Math.max(0,item.quantity-item.used);
    const remainingQuantity=item.remainingQuantity??null;
    if((pending==null||pending<=0)&&!(remainingQuantity>0))continue;
    const openBalance=(Number(control.balance)>0||Number(control.ledgerBalance)>0)&&!control.paidInFullByCard;
    const title=control.items.length>1?item.name:control.title;
    const botox=!isPackage&&(isBotoxItem(item.procedureKey,title)||item.unit==='U');
    const entry={key:'contract:'+control.targetId+':'+item.id,type:'contract',category:isPackage?'pacotes':'procedimentos',title,sub:'',targetType:control.targetType,targetId:control.targetId,itemId:item.id,procedureKey:botox?'botox':item.procedureKey||'other',contractedQuantity:botox?null:item.contractedQuantity,unit:botox?'U':item.unit,pending,remainingQuantity:botox?null:remainingQuantity,executedQuantity:item.executedQuantity??null,control,openBalance,isPackage,botox};
    if(isPackage){
     entry.sub='Saldo: '+(pending===1?'1 sessão':pending+' sessões');
     items.push(entry);
    }else{
     // Bloco do procedimento: várias contratações do mesmo procedimento
     // viram uma escolha só, com o saldo somado. A baixa distribui pelas
     // contratações na ordem, sem o usuário ver contratação por contratação.
     const blockKey=procedureBlockKey(item.procedureKey,title,botox?'':(item.unit||''),botox);
     if(!pickerBlocks.has(blockKey)){entry.allocations=[];entry.remainingQuantity=0;entry.pending=0;entry.contractedQuantity=0;pickerBlocks.set(blockKey,entry);items.push(entry);}
     const block=pickerBlocks.get(blockKey);
     block.allocations.push({control,itemId:item.id,remainingQuantity,pending,openBalance});
     block.remainingQuantity=remainingQuantity!=null?Math.round(((block.remainingQuantity||0)+remainingQuantity)*100)/100:null;
     block.pending+=(pending||0);block.contractedQuantity+=(item.contractedQuantity||0);
     block.openBalance=block.openBalance||openBalance;
     block.sub=block.botox?'Saldo: '+block.pending+(block.pending===1?' aplicação':' aplicações'):block.unit==='mL'?'Saldo: '+fmtUnit(block.remainingQuantity,'mL'):'Saldo: '+block.pending;
     if(block.openBalance)block.sub+=' · Saldo em aberto — registra com aviso';
    }
   }
  }
  // Um bloco por procedimento também no Novo Registro: uma escolha
  // só por procedimento, sem somar fontes diferentes. Pacote e clube
  // ficam separados.
  const merged=[],byBlock=new Map();
  for(const item of items){
   if(item.isPackage||item.type==='protocol'||item.type==='club'){merged.push(item);continue;}
   const key=procedureBlockKey(item.procedureKey,item.title,item.botox?'':(item.unit||''),item.botox);
   if(!byBlock.has(key)){byBlock.set(key,item);merged.push(item);continue;}
   const block=byBlock.get(key);
   if(item.allocations?.length){block.allocations=[...(block.allocations||[]),...item.allocations];block.type='contract';block.key=item.key;block.unit=item.unit;block.procedureKey=item.procedureKey;block.botox=block.botox||item.botox;}
   if(item.remainingQuantity!=null&&block.remainingQuantity!=null&&item.unit===block.unit)block.remainingQuantity=Math.round((block.remainingQuantity+item.remainingQuantity)*100)/100;
   else if(block.remainingQuantity==null)block.remainingQuantity=item.remainingQuantity??null;
   if(item.pending)block.pending=(block.pending||0)+item.pending;
   if(block.remainingQuantity!=null)block.max=block.remainingQuantity;
   block.sub=block.botox?'Saldo: '+(block.pending||1)+((block.pending||1)===1?' aplicação':' aplicações'):block.unit==='mL'&&block.remainingQuantity!=null?'Saldo: '+fmtUnit(block.remainingQuantity,'mL'):block.pending?'Saldo: '+block.pending:block.sub;
  }
  return merged;
 }
 function newClinicalRecordModal(preselect,options={}){
  const last=lastPreAttendance();
  if(!options.skipPreAttendance&&(!last||last.on!==today())){
   const cycle=preAttendanceCycle();
   const warnings=[cycle?.anamnesis&&['missing','unsigned','expired','expiring'].includes(cycle.anamnesis.state)?`Anamnese ${cycleStateLabel(cycle.anamnesis.state)}${cycle.anamnesis.expiresOn?' (válida até '+fmt(cycle.anamnesis.expiresOn)+')':''}.`:'',cycle?.consents?.some(row=>row.needsTerm)?'Há procedimento sem termo vigente: prepare o termo novo antes do procedimento.':''].filter(Boolean);
   if(modal('Algo mudou desde a última vez?',`<div class="ficha-pront-pre-gate"><p><strong>${esc(detail.patient.name)}</strong> · Antes da sessão, confirme: medicamento novo, doença nova, gravidez, alergia nova ou procedimento em outro lugar?</p>
    ${last?`<p class="ficha-alert-source">Última confirmação: ${esc(last.date)}${last.time?' às '+esc(last.time):''} — ${last.kind==='Confirmação'?'nada mudou':'algo mudou'}.</p>`:'<p class="ficha-alert-source">Nenhuma confirmação registrada ainda.</p>'}
    ${warnings.map(text=>`<p class="rel-notice" role="alert">${esc(text)}</p>`).join('')}
    <p class="rel-muted">Anamnese e termo valem por 1 ano. Se nada mudou, a confirmação de hoje fica registrada com data e hora na ficha.</p>
    <div class="rel-form-actions"><button type="button" class="btn primary" data-pre-gate-none>Nada mudou</button><button type="button" class="btn secondary" data-pre-gate-change>Sim, mudou</button><button type="button" class="rel-link" data-pre-gate-skip>Continuar sem confirmar</button></div></div>`,{compact:true})===false)return;
   editor.querySelector('[data-pre-gate-none]').onclick=async event=>{
    try{await confirmPreAttendanceNone(event.currentTarget);modalDirty=false;editor.close();newClinicalRecordModal(preselect,{skipPreAttendance:true});}
    catch(error){const el=$('rel-editor-error');if(el)el.textContent=error.message;}
   };
   editor.querySelector('[data-pre-gate-change]').onclick=()=>preAttendanceChangeModal();
   editor.querySelector('[data-pre-gate-skip]').onclick=()=>{modalDirty=false;newClinicalRecordModal(preselect,{skipPreAttendance:true});};
   return;
  }
  const items=contractedPickerItems();
  // Opção B (Geane, 16/12/2026): tela única compacta — escolher o que
  // fez, quantidade com unidade, produto/lote e salvar, tudo na mesma
  // folha por cima. Sem etapa separada de seleção.
  clinicalSelection=null;modalDirty=false;
  clinicalRecordFormModal(null,{pickerItems:items,preselect});
 }
 function clinicalRecordFormModal(draft,options={}){
  const pickerItems=options.pickerItems||null;
  const selection=clinicalSelection||{items:[],otherType:''};
  const values=draft?.values||{};
  const firstTitle=selection.items[0]?.title||'Registro clínico';
  const alerts=parseAnamnesisAlerts();
  const alertText=[alerts.allergies[0]?('alergia a '+alerts.allergies[0]):'',alerts.medications[0]?('uso de '+alerts.medications[0]):'',alerts.conditions[0]||''].filter(Boolean).join(' · ');
  const unit=selection.items.find(item=>item.unit)?.unit||pickerItems?.find(item=>item.unit)?.unit||'';
  const val=name=>esc(values[name]||'');
  if(modal('Registro clínico — '+firstTitle,`<form id="prontuario-record-form">
   <p class="ficha-alert-note"><strong>Alertas da anamnese:</strong> ${alertText?esc(alertText):'nenhum alerta registrado.'} Origem: Anamnese${alerts.updatedOn?' · Última atualização: '+esc(alerts.updatedOn):''}.</p>
   ${pickerItems?`<section class="ficha-pront-single-pick"><h4>O que foi feito hoje?</h4><div class="ficha-pront-single-items">${pickerItems.length?pickerItems.map(item=>item.disabled||item.disabledReason?`<label class="ficha-pront-pick ficha-pront-pick-disabled"><input type="checkbox" disabled><span><strong>${esc(pickName(item))}</strong><small>${esc(item.sub)}</small>${item.disabledReason?`<small>${esc(item.disabledReason)}</small>`:''}</span></label>`:`<label class="ficha-pront-pick"><input type="checkbox" name="item" value="${esc(item.key)}" ${options.preselect&&(options.preselect===item.key||fold(options.preselect)===fold(item.title))?'checked':''}><span><strong>${esc(pickName(item))}</strong><small>${esc(item.sub)}</small></span></label>`).join(''):'<p class="rel-muted">Nenhum contratado com saldo. Use Registro clínico abaixo.</p>'}</div><div class="ficha-pront-other"><label><input type="radio" name="otherType" value="registro"> Registro clínico</label><label><input type="radio" name="otherType" value="retorno"> Retorno</label><label><input type="radio" name="otherType" value="intercorrencia"> Intercorrência</label></div></section>`:''}
   ${field('Data do atendimento',`<input type="date" name="performedOn" value="${esc(values.performedOn||today())}" max="${esc(today())}" required>`)}<input type="hidden" name="performedTime" value="${esc(values.performedTime||new Date().toTimeString().slice(0,5))}"><input type="hidden" name="professional" value="Dra. Geane Lelis"><input type="hidden" name="procedureName" value="${esc(values.procedureName||firstTitle)}">
   <div data-prontuario-item-fields></div>
   <div class="ficha-pront-deduction" data-prontuario-deduction aria-live="polite"></div>
   <div class="ficha-pront-duplicate" data-prontuario-duplicate role="alert" hidden></div>
   <div class="rel-form-actions"><button class="btn primary">Salvar registro clínico</button></div></form>`,{compact:'sheet'})===false)return;
  const form=$('prontuario-record-form');
  // Um requestId só para o lote inteiro, estável no retry: se a
  // resposta se perder, reenviar não duplica nada.
  const batchRequestId=crypto.randomUUID();let autoRetriedAfterRefresh=false;
  // Campo próprio por procedimento (Geane, 30/12/2026 19:25): marcar
  // mais de um junto abre quantidade/unidades e "O que fiz" de cada um,
  // com baixa separada — nada de um campo global misturando botox (U)
  // com preenchimento (mL) e um texto só para todos.
  const itemQtyLabel=item=>item.botox?'Unidades usadas (U)':item.isPackage||item.type==='protocol'?'Quantidade (sessões)':item.type==='club'?'Quantidade (aplicações)':'Quantidade'+(item.unit?' ('+item.unit+')':'');
  const itemQtyMax=item=>item.botox?'':item.type==='quantity'?item.max:item.unit==='mL'&&item.remainingQuantity!=null?item.remainingQuantity:item.isPackage||item.type==='club'?item.pending||'':item.type==='protocol'?1:item.pending||'';
  const itemQtyDefault=item=>item.isPackage||item.type==='protocol'||item.type==='club'?1:item.botox||item.unit==='mL'||item.type==='quantity'?'':1;
  const currentSelection=()=>{
   const f=new FormData(form);
   const enrich=item=>({...item,qty:Number(f.get('qty-'+item.key))||0,notes:String(f.get('whatDid-'+item.key)||'').trim()});
   if(!pickerItems)return {items:(selection.items||[]).map(enrich),otherType:selection.otherType||''};
   const items=f.getAll('item').map(key=>pickerItems.find(item=>item.key===key)).filter(Boolean).map(enrich);
   return {items,otherType:f.get('otherType')||''};
  };
  let itemFieldsKey=null;
  const paintItemFields=sel=>{
   const box=form.querySelector('[data-prontuario-item-fields]');if(!box)return;
   const key=sel.items.map(item=>item.key).join('|')+'#'+(sel.otherType||'');
   if(key===itemFieldsKey)return; // digitar não reconstrói nem perde foco/texto
   const kept={};
   box.querySelectorAll('[data-item-field]').forEach(el=>{kept[el.name]=el.value;});
   itemFieldsKey=key;
   const block=(title,qtyName,qtyLabel,qtyMax,qtyValue,noteName,noteValue)=>`<section class="ficha-pront-item-fields"><h4>${esc(title)}</h4><div class="ficha-pront-item-grid">${qtyName?field(qtyLabel,`<input data-item-field name="${esc(qtyName)}" type="number" min="0.01" step="0.01"${qtyMax?` max="${esc(qtyMax)}"`:''} value="${esc(qtyValue)}">`):''}${field('O que fiz',`<textarea data-item-field name="${esc(noteName)}" rows="3" maxlength="5000" placeholder="Escreva o que fez, região, produto e lote">${esc(noteValue)}</textarea>`)}</div></section>`;
   box.innerHTML=sel.items.map(item=>block(pickName(item),'qty-'+item.key,itemQtyLabel(item),itemQtyMax(item),kept['qty-'+item.key]??itemQtyDefault(item),'whatDid-'+item.key,kept['whatDid-'+item.key]??'')).join('')
    +(sel.otherType||!pickerItems?block(({retorno:'Retorno',intercorrencia:'Intercorrência'})[sel.otherType]||'Registro clínico','','','','','whatDid-other',kept['whatDid-other']??values.whatDid??''):'');
  };
  const deductionText=item=>{
   const qty=Number(item.qty)||0;
   if(item.type==='protocol')return item.title+': sessão '+item.sessionNumber+(item.total?' de '+item.total:'')+(item.total?' · ficam '+(item.total-item.sessionNumber):'')+'.';
   if(item.type==='quantity'){const used=qty||item.max;return item.title+': baixa '+fmtUnit(used,item.unit)+' de '+fmtUnit(item.max,item.unit)+' contratados · saldo fica '+fmtUnit(Math.max(0,item.max-used),item.unit)+' · 1 atendimento.';}
   if(item.botox)return item.title+': 1 aplicação'+(qty?' · '+fmtUnit(qty,'U'):' · informe as unidades')+'.';
   if(item.type==='contract'&&item.remainingQuantity!=null&&item.unit==='mL'){const used=qty;return item.title+': baixa '+fmtUnit(used,item.unit)+' de '+fmtUnit(item.remainingQuantity,item.unit)+' de saldo · saldo fica '+fmtUnit(Math.max(0,item.remainingQuantity-used),item.unit)+' para depois · 1 atendimento. Quantidade não vira sessão.';}
   if(item.type==='contract'&&item.isPackage){const used=qty||1;return item.title+': '+used+(used===1?' sessão':' sessões')+(item.pending?' · falta fica '+(item.pending-used):'')+'.';}
   if(item.type==='contract'){const used=qty||1;return item.title+': '+used+(item.pending?' · falta fica '+(item.pending-used):'')+'.';}
   if(item.type==='club')return item.title+': '+(qty||1)+((qty||1)===1?' aplicação':' aplicações')+'.';
   return item.title+'.';
  };
  const duplicateOf=(sel,f)=>{
   const on=f.get('performedOn')||today();
   const titles=sel.items.map(item=>item.title).concat(sel.otherType?[f.get('procedureName')]:[]);
   return (prontuarioData().history||[]).find(row=>row.on===on&&titles.some(title=>{const a=fold(title).replace(/\s*—.*$/,'').trim(),b=fold(row.title).replace(/\s*—.*$/,'').trim();return a&&b&&(a===b||(a.length>=8&&b.includes(a))||(b.length>=8&&a.includes(b)));}));
  };
  const paintDeduction=()=>{
   paintItemFields(currentSelection());
   const f=new FormData(form),sel=currentSelection(),box=form.querySelector('[data-prontuario-deduction]'),dupBox=form.querySelector('[data-prontuario-duplicate]');
   if(box)box.innerHTML='<strong>Baixa:</strong>'+(sel.items.length?'<ul>'+sel.items.map(item=>'<li>'+esc(deductionText(item))+'</li>').join('')+'</ul>':sel.otherType?'<p>'+esc(({retorno:'Retorno — não conta sessão.',intercorrencia:'Intercorrência — não conta sessão.'})[sel.otherType]||'Registro clínico.')+'</p>':'<p>Marque acima.</p>');
   const nameInput=form.querySelector('[name="procedureName"]');
   if(nameInput&&sel.items[0]&&(!nameInput.value||nameInput.value==='Registro clínico'||pickerItems.some(item=>item.title===nameInput.value)))nameInput.value=sel.items[0].title;
   const dup=duplicateOf(sel,f);
   if(dupBox){dupBox.hidden=!dup;if(dup)dupBox.textContent='Atenção: já existe “'+dup.title+'” em '+fmt(dup.on)+' nesta ficha. Conferir para não duplicar o atendimento.';}
   return dup;
  };
  form.addEventListener('input',paintDeduction);form.addEventListener('change',paintDeduction);paintDeduction();
  form.onsubmit=async event=>{
   event.preventDefault();
   if(saving)return;
   const f=new FormData(form);
   const selection=currentSelection();
   if(!selection.items.length&&!selection.otherType){$('rel-editor-error').textContent='Marque o bloco, Registro clínico, Retorno ou Intercorrência.';return;}
   for(const item of selection.items){
    if(item.botox&&!item.qty){$('rel-editor-error').textContent='Informe as unidades usadas em '+item.title+'.';return;}
    if(item.unit==='mL'&&item.remainingQuantity!=null&&(!item.qty||item.qty>item.remainingQuantity)){$('rel-editor-error').textContent='Informe quanto executou em '+item.title+', até o saldo de '+fmtUnit(item.remainingQuantity,item.unit)+'. Pode ser parcial — o resto fica de saldo.';return;}
    if(item.type==='quantity'&&(!item.qty||item.qty>item.max)){$('rel-editor-error').textContent='Informe a quantidade de '+item.title+', até '+fmtUnit(item.max,item.unit)+'.';return;}
    if(!item.qty){$('rel-editor-error').textContent='Informe a quantidade de '+item.title+'.';return;}
    const maxQty=itemQtyMax(item);
    if(maxQty&&item.qty>maxQty){$('rel-editor-error').textContent='Quantidade de '+item.title+' acima do saldo ('+maxQty+').';return;}
   }
   // Data editável retroativa (Geane, 30/12/2026 19:57): atendimento
   // de outro dia entra no histórico daquele dia, baixa normal.
   // Futura não: registro é do que já foi feito.
   const performedOn=String(f.get('performedOn')||'');
   if(!/^\d{4}-\d{2}-\d{2}$/.test(performedOn)||performedOn>today()){$('rel-editor-error').textContent='Confira a data do atendimento: pode ser hoje ou um dia que já passou, sem data futura.';form.querySelector('[name="performedOn"]')?.focus();return;}
   const dup=duplicateOf(selection,f);
   if(dup&&!(await askConfirm('Já existe “'+dup.title+'” em '+fmt(dup.on)+' nesta ficha. Salvar outro registro mesmo assim?','Salvar mesmo assim')))return;
   // Retroativo não inventa hora: hora atual só vale para hoje.
   const performedTime=performedOn===today()?(f.get('performedTime')||''):'';
   const products=[];
   const otherNotes=String(f.get('whatDid-other')||'').trim();
   const p=detail.patient;
   const confirmBtn=event.submitter?.closest?.('.btn')||form.querySelector('.rel-form-actions .btn.primary');
   const confirmLabel=confirmBtn?.textContent||'';
   if(confirmBtn)confirmBtn.textContent='Salvando…';
   setWorking(true);$('rel-editor-error').textContent='';
   try{
    // Salvar vários de uma vez (Geane, 30/12/2026 19:43): monta todas
    // as entradas e manda num envio só. Antes era uma chamada por
    // item: a primeira gravava e mudava a versão da ficha, as demais
    // batiam em "Atualize a ficha" e ficava parcial. Agora o servidor
    // valida tudo contra uma versão só e grava tudo ou nada.
    const entries=[];
    for(const item of selection.items){
     if(item.type==='protocol'){
      entries.push({type:'combo-session',data:{groupId:item.groupId,sessionNumber:item.sessionNumber,performedOn,performedTime,status:'completed',notes:item.notes,items:[{procedureId:item.procedureId,quantity:item.qty||1,procedureName:item.title,product:'',lot:'',executor:f.get('professional')||'',guidanceDelivered:'',applicationUnits:item.botox&&item.qty?item.qty:null,notes:item.notes}]}});
     }else if(item.type==='quantity'){
      const qty=Number(item.qty)||0;
      entries.push({type:'procedure',procedureKey:item.procedureKey,performedOn,maintenanceOn:null,amount:null,notes:item.notes,chartData:{name:item.name,quantity:item.contracted,volumeMl:qty>0?qty:undefined,product:'',lot:'',professional:f.get('professional')||'',guidanceDelivered:'',returnOn:null,performedTime}});
     }else if(item.type==='contract'){
      // Pacote baixa 1 sessão; bloco de procedimento baixa o volume/
      // quantidade informado, distribuindo pelas contratações do bloco
      // na ordem (preenchimento pode fracionar). Saldo devedor só avisa.
      const allocations=item.allocations?.length?item.allocations:[{control:item.control,itemId:item.itemId,remainingQuantity:item.remainingQuantity}];
      let qtyLeft=item.unit==='mL'?(Number(item.qty)||0):null;
      for(const alloc of allocations){
       if(qtyLeft!=null&&qtyLeft<=0)break;
       const control=alloc.control;
       const openBalance=(Number(control.balance)>0||Number(control.ledgerBalance)>0)&&!control.paidInFullByCard;
       const due=Math.max(Number(control.balance||0),0);
       if(openBalance&&!(await askConfirm('Essa paciente tem um saldo em aberto'+(due>0?' de '+money(due):'')+'. Registrar mesmo assim?','Registrar mesmo assim')))return;
       const volume=qtyLeft!=null?Math.min(qtyLeft,alloc.remainingQuantity??qtyLeft):item.botox?(Number(item.qty)||null):null;
       entries.push({type:'contract-session',targetType:control.targetType,targetId:control.targetId,itemId:alloc.itemId,controlVersion:control.controlVersion,targetVersion:control.targetVersion,mode:'record',performedOn,notes:item.notes||('Registro de '+item.title),procedureKey:['botox','filler','biostimulator','cleansing','peeling','microneedling','hair','other'].includes(item.procedureKey)?item.procedureKey:'other',volumeMl:volume,product:'',lot:'',executor:f.get('professional')||'',guidanceDelivered:'',...(openBalance?{confirmOpenInstallment:true}:{})});
       if(qtyLeft!=null)qtyLeft=Math.round((qtyLeft-volume)*100)/100;
       if(qtyLeft==null)break;
      }
     }else if(item.type==='club'){
      $('rel-editor-error').textContent='A aplicação do clube é registrada no ciclo do clube, não neste registro.';return;
     }
    }
    if(selection.otherType||!selection.items.length){
     entries.push({type:'procedure',procedureKey:'other',performedOn,maintenanceOn:null,amount:null,notes:otherNotes||(({retorno:'Retorno',intercorrencia:'Intercorrência'})[selection.otherType]||'Registro clínico'),chartData:{name:({retorno:'Retorno',intercorrencia:'Intercorrência'})[selection.otherType]||'Registro clínico',quantity:1,product:'',lot:'',professional:f.get('professional')||'',guidanceDelivered:'',returnOn:null,performedTime}});
    }
    await B.api('patient-chart-clinical-batch',{personId:p.id,personVersion:detail.patient.profile_version,requestId:batchRequestId,entries});
    if(draft)clinicalDrafts=clinicalDrafts.filter(row=>row.id!==draft.id);
    prontuarioSavedFlash={patientId:p.id,title:String(f.get('procedureName')||firstTitle),on:performedOn,time:performedTime};
    clinicalSelection=null;
    await B.load();await refresh();
    if(detail&&dialog.open){detail=await B.api('relationship-patient&id='+encodeURIComponent(p.id));await chart?.load(p.id);paintDetail();}
    modalDirty=false;editor.close();
    notice('Registro clínico salvo. Saldos atualizados — nenhuma venda ou cobrança foi gerada.');
    requestAnimationFrame(()=>{dialog.querySelector('.ficha-pront-saved')?.scrollIntoView({block:'nearest'});});
   }catch(error){
    const conflict=error.status===409||/mudou em outra janela|Atualize a ficha/i.test(error.message||'');
    if(conflict&&!autoRetriedAfterRefresh){
     autoRetriedAfterRefresh=true;
     try{
      $('rel-editor-error').textContent='A ficha mudou. Atualizando e salvando de novo, sem perder o que você digitou…';
      const oldItems=[...(pickerItems||[])];
      detail=await B.api('relationship-patient&id='+encodeURIComponent(p.id));await chart?.load(p.id);
      if(pickerItems){const fresh=contractedPickerItems();for(const item of fresh){const old=oldItems.find(row=>row.key===item.key)||oldItems.find(row=>row.type===item.type&&fold(row.title)===fold(item.title));if(old)item.key=old.key;}pickerItems.splice(0,pickerItems.length,...fresh);}
      setWorking(false);if(confirmBtn)confirmBtn.textContent=confirmLabel;
      setTimeout(()=>form.requestSubmit(),0);return;
     }catch(refreshError){$('rel-editor-error').textContent='Não consegui atualizar a ficha agora. O que você digitou continua aqui — toque em Salvar de novo.';autoRetriedAfterRefresh=false;}
    }else $('rel-editor-error').textContent=conflict?'A ficha mudou de novo. O que você digitou continua aqui — confira os saldos e toque em Salvar.':error.message;
   }
   finally{if(confirmBtn)confirmBtn.textContent=confirmLabel;setWorking(false);B.synchronize?.();}
  };
 }
 async function appendToPatientNotes(block){
  const p=detail?.patient,record=(detail?.records||[]).find(r=>r.id===p?.record_id||r.id===p?.primary_record_id)||(detail?.records||[]).find(r=>!r.merged_into);
  if(!p||!record)throw new Error('Não foi possível registrar: atualize a ficha e tente de novo.');
  const cells=[...(record.cells||[])];
  cells[3]=[cells[3],block].filter(Boolean).join('\n\n');
  await B.api('update',{id:record.id,version:record.version,personVersion:record.person_version,cells,archived:record.archived});
  await B.load();await refresh();
  detail=await B.api('relationship-patient&id='+encodeURIComponent(p.id));await chart?.load(p.id);paintDetail();
 }
 function preAttendanceChangeModal(){
  const alerts=parseAnamnesisAlerts();
  const join=items=>items.join('; ');
  if(modal('Algo mudou — atualizar condições',`<form id="prontuario-pre-form"><p><strong>${esc(detail.patient.name)}</strong> · O que mudou desde a última vez?</p><p class="rel-muted">Registre a mudança. Ao salvar, a atualização da anamnese abre para conferir e assinar, e um termo novo é gerado para assinatura. O histórico anterior fica preservado.</p>
   ${field('Medicamento novo ou alteração de dose',`<textarea name="medications" rows="2" maxlength="2000">${esc(join(alerts.medications))}</textarea>`)}
   ${field('Doença nova ou condição de saúde',`<textarea name="conditions" rows="2" maxlength="2000">${esc(join(alerts.conditions))}</textarea>`)}
   ${field('Gravidez ou amamentação',`<select name="pregnancy"><option value="">Sem alteração</option><option value="Gravidez relatada">Gravidez</option><option value="Amamentando">Amamentando</option><option value="Não está grávida nem amamentando">Não está grávida nem amamentando</option></select>`)}
   ${field('Alergia nova',`<textarea name="allergies" rows="2" maxlength="2000">${esc(join(alerts.allergies))}</textarea>`)}
   ${field('Procedimento em outro lugar / intercorrência',`<textarea name="incidents" rows="2" maxlength="2000">${esc(join(alerts.incidents))}</textarea>`)}
   ${field('Outras alterações',`<textarea name="other" rows="2" maxlength="2000" placeholder="Ex.: novo suplemento, cirurgia recente, outro procedimento."></textarea>`)}
   <fieldset class="rel-field"><span>Alertas temporários desta sessão</span>
    <label><input type="checkbox" name="temp-infeccao"> Infecção/ferida na área hoje — adiar injetáveis/micro/peeling</label>
    <label><input type="checkbox" name="temp-vacina"> Vacina recente — botox pode durar menos; preenchimento: reação tardia</label>
    <label><input type="checkbox" name="temp-dentario"> Dentário invasivo recente — aguardar 2 semanas p/ preenchimento</label>
    <label><input type="checkbox" name="temp-medicamento"> Medicamento novo — conferir interação antes do procedimento</label>
   </fieldset>
   <div class="rel-form-actions"><button class="btn primary">Salvar e atualizar anamnese</button></div></form>`)===false)return;
  const form=$('prontuario-pre-form');
  form.onsubmit=async event=>{
   event.preventDefault();
   if(saving)return;
   const f=new FormData(form),get=name=>String(f.get(name)||'').trim();
   const on=today(),time=nowTime();
   const tempUntil=days=>{const date=new Date(on+'T12:00:00');date.setDate(date.getDate()+days);return fmt(date.toISOString().slice(0,10));};
   const temporary=[f.get('temp-infeccao')?'Alerta temporário até '+tempUntil(14)+': Infecção/ferida na área — adiar injetáveis, microagulhamento e peeling até resolver':'',f.get('temp-vacina')?'Alerta temporário até '+tempUntil(30)+': Vacina recente — o botox pode não pegar bem; preenchimento: risco de reação inflamatória tardia':'',f.get('temp-dentario')?'Alerta temporário até '+tempUntil(14)+': Dentário invasivo recente — aguardar 2 semanas para preenchimento/bioestimulador':'',f.get('temp-medicamento')?'Alerta temporário até '+tempUntil(30)+': Medicamento novo — conferir interação antes do procedimento':''].filter(Boolean);
   const block=[`Atualização pré-atendimento em ${fmt(on)} às ${time}: algo mudou. Relatado por ${detail.patient.name}; registrado pela equipe.`,'Alergias: '+get('allergies'),'Medicamentos em uso: '+get('medications'),'Intercorrências anteriores: '+get('incidents'),'Condições de atenção: '+get('conditions'),get('pregnancy')?'Gravidez/amamentação: '+get('pregnancy'):'',get('other')?'Outras alterações: '+get('other'):'',...temporary].filter(Boolean).join('\n');
   setWorking(true);$('rel-editor-error').textContent='';
   try{
    await appendToPatientNotes(block);
    let terms=0;
    try{terms=await chart?.prepareConsentTerms?.({forceRenew:true})||0;}catch{terms=0;}
    preAttendanceFlash={patientId:detail.patient.id,title:`Mudança registrada em ${fmt(on)} às ${time}`,text:terms?`Atualize a anamnese e assine. ${terms} termo(s) novo(s) aguardando assinatura em Documentos.`:'Atualize a anamnese e assine. Confira o termo novo em Documentos.'};
    modalDirty=false;
    await chart?.openAnamnesisUpdate?.(`Mudança registrada em ${fmt(on)} às ${time}. Confira as respostas, salve e colha a assinatura da paciente.${terms?' O termo novo já foi gerado e aguarda assinatura em Documentos.':''}`);
   }catch(error){$('rel-editor-error').textContent=error.message;}
   finally{setWorking(false);B.synchronize?.();}
  };
 }
 function photoAuthorizationModal(kind){
  const label=kind==='clinical'?'Autorização de foto para documentação clínica':'Autorização de uso de imagem para divulgação (Instagram, site e materiais da clínica)';
  if(modal(label,`<form id="prontuario-auth-form"><p><strong>${esc(detail.patient.name)}</strong></p>${field('Situação da autorização',`<select name="status"><option value="concedida">Concedida</option><option value="não concedida">Não concedida</option></select>`)}<div class="rel-form-actions"><button class="btn primary">Salvar autorização</button></div></form>`)===false)return;
  const form=$('prontuario-auth-form');
  form.onsubmit=async event=>{
   event.preventDefault();
   if(saving)return;
   const status=form.elements.status.value;
   setWorking(true);$('rel-editor-error').textContent='';
   try{await appendToPatientNotes(label+': '+status+' em '+fmt(today())+'.');modalDirty=false;editor.close();notice('Autorização registrada.');}
   catch(error){$('rel-editor-error').textContent=error.message;}
   finally{setWorking(false);B.synchronize?.();}
  };
 }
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
  return `<section class="rel-detail-section"><div class="rel-section-title"><h3>Dados pessoais</h3><button type="button" class="rel-link" data-rel-edit-patient>Editar cadastro</button></div><div class="rel-relationship-facts">${cards}</div></section>`;
 }
 // Etapa 2 do fluxo da ficha: ficha de anamnese — as respostas da
 // anamnese registradas no sistema (interesses e anotações clínicas).
 function anamnesisPanel(){
  const p=detail.patient;
  const interest=p.interest?`<div class="rel-intake-interest"><h4>Procedimentos de interesse</h4><p class="rel-preserved-notes">${esc(p.interest)}</p></div>`:'';
  const notes=`<section class="rel-detail-section"><div class="rel-section-title"><h3>Anotações da paciente</h3><button type="button" class="rel-link" data-rel-edit-patient>Editar anotações anteriores</button></div>${panelDetails('Ler anotações registradas',globalThis.GeanePatientNotes?.render(p.notes,esc)||`<p class="rel-preserved-notes">${esc(p.notes||'Nenhuma anotação registrada.')}</p>`)}</section>`;
  if(!p.interest&&!p.notes)return `<section class="rel-detail-section"><div class="rel-section-title"><h3>Ficha de anamnese</h3></div></section>`;
  return `<section class="rel-detail-section"><div class="rel-section-title"><h3>Ficha de anamnese</h3><button type="button" class="rel-link" data-rel-edit-patient>Editar cadastro</button></div>${interest||'<p class="rel-muted">Nenhum procedimento de interesse registrado.</p>'}</section>`+notes;
 }
 function relationshipPanel(){const p=detail.patient,rows=(detail.tasks||[]).filter(t=>t.status==='pending'&&t.can_message!==false),lastSent=(detail.tasks||[]).filter(t=>t.status==='sent').sort((a,b)=>String(b.sent_at||b.sent_on||'').localeCompare(String(a.sent_at||a.sent_on||'')))[0],complaint=(detail.tasks||[]).filter(t=>t.response==='clinical_complaint').sort((a,b)=>String(b.response_on||'').localeCompare(String(a.response_on||'')))[0],preferences={allowed:'Pode receber contato',no_interest:'Negociações pausadas no cadastro',do_not_contact:'Não quer mais contato'},timeline=(detail.history||[]).filter(event=>event.kind==='legacy'||event.kind==='profile'||event.kind==='start'||String(event.kind).startsWith('task:'));
  return `<section class="rel-detail-section rel-relationship-overview"><div class="rel-section-title"><div><h3>Relacionamento com a paciente</h3><p>${esc(p.crm_stage?.reason||'Fase conforme o histórico registrado.')}</p></div><button type="button" class="btn secondary" data-rel-profile>Classificação clínica e selos</button></div>${complaint?`<p class="rel-clinical-alert" role="alert">Queixa clínica registrada em ${fmt(complaint.response_on)} — encaminhar para a Dra. Geane.${complaint.response_notes?` ${esc(complaint.response_notes)}`:''}</p>`:''}<div class="rel-relationship-facts"><div><span>Tipo</span><strong>${esc(patientTypeLabel(p))}</strong><small>${esc(p.patient_type?.reason||'')}</small></div><div><span>Preferência de contato</span><strong>${esc(p.special_offer_only?'Sem resposta · só condição especial':preferences[p.contact_preference]||preferences.allowed)}</strong><button type="button" class="rel-link" data-rel-preference>Atualizar preferência</button></div><div><span>Última atividade</span><strong>${p.last_activity_on?fmt(p.last_activity_on):'Sem registro'}</strong><small>${esc(p.last_activity?.label||'Conforme o histórico')}</small><small>Contato confirmado: ${p.last_contact_on?fmt(p.last_contact_on):'Sem registro'}</small></div><div><span>Situação do contato</span><strong>${esc(p.contact_status?.label||'Sem ação pendente')}</strong></div><div><span>Etiquetas</span><strong>${(p.tags||[]).map(tag=>esc(tag.label)).join(' · ')||'Nenhuma etiqueta'}</strong></div><div><span>Responsável</span><strong>${esc(ownerName(ownerId(p)))}</strong><small>${p.crm_stage?.manual?'Fase escolhida pela equipe':'Fase automática'}</small></div></div><div class="rel-detail-actions">${p.special_offer_only?'<button type="button" class="btn secondary" data-rel-campaign>Planejar condição especial</button>':p.category_id!=='lost'&&p.contact_preference!=='do_not_contact'?'<button type="button" class="btn primary" data-rel-plan>Planejar contato</button><button type="button" class="btn secondary" data-rel-campaign>Campanha específica</button>':''}<button type="button" class="btn secondary" data-rel-note>Adicionar anotação</button><button type="button" class="rel-link" data-rel-edit-patient>Editar dados</button></div></section><section class="rel-detail-section"><div class="rel-section-title"><h3>Próximos contatos <span class="rel-inline-count">${rows.length}</span></h3></div><div class="rel-task-list">${rows.map(t=>taskCard(t,'list',p)).join('')||'<p class="rel-muted">Nenhum contato pendente.</p>'}</div>${lastSent?`<div class="rel-last-sent"><p>Última mensagem enviada: ${fmt(lastSent.sent_on||lastSent.sent_at)} · ${esc(lastSent.display_name||lastSent.step_label||lastSent.step_key||'Contato')}</p><button type="button" class="btn secondary" data-rel-answer="${esc(lastSent.id)}">Registrar resposta à última mensagem</button></div>`:''}</section>${detailPanel('history','Histórico completo · '+(detail.history||[]).length,historyPanel())}`;
 }
 function appendNoteEditor(){const p=detail?.patient,record=(detail?.records||[]).find(r=>r.id===p?.record_id||r.id===p?.primary_record_id)||(detail?.records||[]).find(r=>!r.merged_into);if(!p||!record)return B.toast('Atualize a ficha antes de adicionar uma anotação.');if(modal('Adicionar anotação',`<form id="rel-note-form"><p><strong>${esc(p.name)}</strong></p>${field('Nova anotação *','<textarea name="note" rows="5" maxlength="5000" required placeholder="Registre o combinado, uma preferência ou um detalhe para o próximo atendimento."></textarea>')}<p class="rel-muted">A anotação será acrescentada à ficha com a data de hoje.</p><details><summary>Anotações já registradas</summary><p class="rel-preserved-notes">${esc(record.cells?.[3]||'Nenhuma anotação anterior.')}</p></details><div class="rel-form-actions"><button class="btn primary">Salvar anotação</button></div></form>`)===false)return;const form=$('rel-note-form');form.elements.note.focus();form.onsubmit=async event=>{event.preventDefault();const note=form.elements.note.value.trim();if(!note){form.elements.note.setCustomValidity('Escreva a anotação antes de salvar.');form.reportValidity();return;}if(saving)return;const cells=[...(record.cells||[])];cells[3]=[cells[3],fmt(today())+' — '+note].filter(Boolean).join('\n\n');setWorking(true);$('rel-editor-error').textContent='';try{await B.api('update',{id:record.id,version:record.version,personVersion:record.person_version,cells,archived:record.archived});await B.load();await refresh();detail=await B.api('relationship-patient&id='+encodeURIComponent(p.id));paintDetail();modalDirty=false;editor.close();notice('Anotação acrescentada à ficha.');}catch(error){$('rel-editor-error').textContent=error.message;}finally{setWorking(false);B.synchronize?.();}};form.elements.note.addEventListener('input',()=>form.elements.note.setCustomValidity(''));}
 function cancelTaskEditor(t){if(modal('Cancelar este contato',`<form id="rel-cancel-task-form"><p><strong>${esc(t.patient_name||detail?.patient?.name||'Paciente')}</strong></p><p>${esc(t.reason||t.procedure_name||'Contato de relacionamento')} · ${fmt(t.scheduled_on)}</p>${field('Motivo do cancelamento *','<textarea name="notes" rows="3" maxlength="5000" required placeholder="Ex.: contato duplicado ou ação que deixou de ser necessária."></textarea>')}<p class="rel-muted">Esta tarefa será cancelada. Os procedimentos, os demais contatos e o histórico permanecem disponíveis.</p><div class="rel-form-actions"><button class="btn primary">Confirmar cancelamento</button></div></form>`)===false)return;const form=$('rel-cancel-task-form');form.onsubmit=event=>{event.preventDefault();const notes=form.elements.notes.value.trim();if(!notes){form.elements.notes.setCustomValidity('Informe o motivo do cancelamento.');form.reportValidity();return;}submit(form,'relationship-task',{id:t.id,version:t.version,action:'cancel',notes,requestId:crypto.randomUUID()},'Contato cancelado. Motivo preservado no histórico.');};form.elements.notes.addEventListener('input',()=>form.elements.notes.setCustomValidity(''));}
 function proceduresPanel(){return `<div class="rel-section-title"><h3>Procedimentos realizados</h3><button type="button" class="btn primary" data-rel-procedure>${B.icon('plus')}Registrar procedimento</button></div>${(detail.procedures||[]).map(proc=>`<article class="rel-detail-section ${proc.status==='cancelled'?'cancelled':''}"><div class="rel-section-title"><h3>${esc(proc.procedure_name||data.procedure_catalog?.find(c=>c.id===proc.procedure_key)?.label||proc.procedure_key)}</h3><button type="button" class="rel-link" data-rel-procedure="${esc(proc.id)}">Editar</button></div><p>Realizado em ${fmt(proc.performed_on)}</p><p>Manutenção: ${proc.computed_maintenance_on||proc.maintenance_on?fmt(proc.computed_maintenance_on||proc.maintenance_on):'Conforme avaliação'}</p>${proc.amount!=null?`<p>Valor realizado: ${money(proc.amount)}</p>`:''}${proc.financeReceipt?`<p>Recebimento no financeiro: ${esc(proc.financeReceipt.data.paymentMethod||'')} · ${esc({advance:'Antecipado · crédito total no dia seguinte',monthly:'Sem antecipar · parcelas mensais',immediate:'À vista'}[proc.financeReceipt.data.receiptPlan?.mode]||'Lançamento vinculado')}</p>`:''}${proc.notes?panelDetails('Descrição clínica',`<p class="rel-preserved-notes">${esc(proc.notes)}</p>`):''}${proc.status==='cancelled'?'<small>Registro cancelado. Histórico preservado.</small>':''}</article>`).join('')||'<div class="rel-empty">Ainda não há procedimentos cadastrados. Interesses anotados anteriormente não são considerados procedimentos realizados.</div>'}`;}
 // Etapa 4 do fluxo da ficha: a aprovação do plano como status. O status
 // vem da negociação/orçamento apresentado: fechado = aprovou; agendou =
 // aprovou e agendou; em negociação = aguardando; sem interesse = não
 // aprovou. Nada é presumido: sem plano apresentado, a etapa fica vazia.
 function approvalPanel(){
  const quotes=detail.quotes||[];
  const approval=q=>({closed:'Aprovou o plano',scheduled:'Aprovou o plano · agendou',open:'Aguardando aprovação',lost:'Não aprovou o plano'}[q.status]||'Aguardando aprovação');
  return `<div class="rel-section-title"><h3>Planos apresentados</h3><button type="button" class="btn primary" data-rel-quote>${B.icon('plus')}Nova negociação</button></div>${quotes.map(q=>`<article class="rel-detail-section"><div class="rel-section-title"><h3>${esc(q.procedure_name)}</h3><button type="button" class="rel-link" data-rel-quote="${esc(q.id)}">Editar</button></div><p>${money(q.amount)} · Apresentado em ${fmt(q.presented_on)}</p><p><strong>${esc(approval(q))}</strong></p>${q.notes?panelDetails('Observações do orçamento',`<p class="rel-preserved-notes">${esc(q.notes)}</p>`):''}</article>`).join('')||'<p class="rel-empty">Nenhum plano apresentado ainda. Quando um orçamento for apresentado, a aprovação da paciente aparece aqui.</p>'}`;
 }
 function financialPanel(){const financial=detail.financial||{},summary=financial.summary||{},items=financial.items||[],receipts=financial.receipts||[];return `<section class="rel-detail-section"><h3>Caixa e vendas lançadas</h3><div class="rel-financial-summary">${[['Vendas vinculadas',summary.sales],['Líquido recebido',summary.netReceived],['Falta a paciente pagar',summary.patientPending??summary.netPending],['Aguardando banco repassar',summary.bankPending||0]].map(([label,value])=>`<p><span>${label}</span><strong>${money(value)}</strong></p>`).join('')}</div>${panelDetails('Valores brutos e taxas',`<p>Bruto registrado: <strong>${money(summary.gross)}</strong></p><p>Taxas descontadas: <strong>${money(summary.feesReceived)}</strong></p>`)}</section><section class="rel-detail-section"><h3>Lançamentos vinculados</h3>${items.map(row=>`<article class="rel-financial-item"><strong>${esc(row.data?.procedure||row.data?.patient||'Receita')}</strong><p>${fmt(row.data?.date)} · ${money(row.data?.sale)}${row.archived?' · Arquivado':''}</p>${panelDetails('Condições do lançamento',`<p>${esc(row.data?.paymentMethod||'Forma não informada')}</p><p>${esc(row.receiptModeLabel||row.computed?.receiptModeLabel||'Lançamento registrado')}</p>`)}</article>`).join('')||'<p class="rel-muted">Nenhum lançamento financeiro vinculado a esta paciente.</p>'}</section><section class="rel-detail-section"><h3>Recebimentos</h3>${receipts.map(row=>`<article class="rel-financial-item"><strong>${money(row.net)} · ${row.receivedOn?'Recebido':'A receber'}</strong><p>Previsto ${fmt(row.dueOn)}${row.receivedOn?' · Confirmado '+fmt(row.receivedOn):''}</p>${panelDetails('Detalhes do recebimento',`<p>${esc(row.receiptModeLabel||'')} · ${row.number}ª entrada</p>`)}</article>`).join('')||'<p class="rel-muted">Nenhuma confirmação de recebimento vinculada.</p>'}</section>`;}
 function historyPanel(){
  const future=(detail.tasks||[]).filter(t=>t.status==='pending').sort((a,b)=>String(a.scheduled_on||'9999').localeCompare(String(b.scheduled_on||'9999')));
  const futureHtml=future.length?`<section class="rel-history-future"><h4>Próximos contatos programados</h4>${future.map(t=>`<article><time>${fmt(t.scheduled_on)}</time><h4>${esc(t.display_name||t.reason||t.procedure_name||'Contato')}</h4><p>${esc(t.procedure_name||'Relacionamento')}${t.purpose?` · ${esc(t.purpose.label||t.purpose)}`:''}</p></article>`).join('')}</section>`:'';
  const past=(detail.history||[]).map(event=>`<article><time>${fmt(event.sent_on||event.occurred_at||event.created_at)}</time><h4>${esc(chart?.historyTitle(event)||event.title||event.kind||'Registro do relacionamento')}</h4>${event.type?`<p>Tipo: ${esc({interested:'Interessado',quote:'Orçamento',procedure:'Pós-procedimento',reactivation:'Reativação',manual:'Contato manual'}[event.type]||event.type)}</p>`:''}${event.procedure_name||event.step_key?`<p>${esc(event.procedure_name||'Relacionamento')} · ${esc(event.step_key||'')}</p>`:''}${event.outcome?`<p>Resultado: ${esc({scheduled:'Agendou',interested:'Continua interessado',wait:'Pediu para aguardar',no_interest:'Não tem interesse',do_not_contact:'Não quer mais contato',no_response:'Sem resposta',satisfied:'Está satisfeita',clinical_complaint:'Queixa clínica'}[event.outcome]||event.outcome)}</p>`:''}${event.description||event.notes?panelDetails('Ver detalhes deste registro',`<p class="rel-preserved-notes">${esc(event.description||event.notes)}</p>`):''}${event.next_scheduled_on?`<p>Próxima data: ${fmt(event.next_scheduled_on)}</p>`:''}</article>`).join('');
  return `<div class="rel-history">${futureHtml}${past||'<p class="rel-muted">Os contatos e alterações registrados aparecerão aqui.</p>'}</div>`;}
 async function saved(action,body,text){
  const result=await B.api(action,body);modalDirty=false;await B.load();await refresh();
  if(detail&&dialog.open){detail=await B.api('relationship-patient&id='+encodeURIComponent(detail.patient.id));await chart?.load(detail.patient.id);paintDetail();}
  // Ciclo fácil (Geane, 14/12/2026): ao lançar a contratação, o
  // contrato, o(s) TCLE(s) e o termo de imagem nascem sozinhos na aba
  // Documentos, para conferir e enviar para a paciente assinar.
  if(['patient-chart-contract','patient-chart-proposal-contract','patient-chart-proposal-group'].includes(action)&&detail&&dialog.open){
   try{const created=await chart?.generateCycleDocuments?.({quiet:true})||0;
    if(created){detail=await B.api('relationship-patient&id='+encodeURIComponent(detail.patient.id));await chart?.load(detail.patient.id);paintDetail();text=text+' Documentos gerados automaticamente em Documentos: confira e envie para a paciente assinar.';}
   }catch{/* a contratação já salvou; gerar depois pelo botão do ciclo */}
  }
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
  if(modal('Classificação, categoria e selos',`<form id="rel-profile-form"><div class="rel-classification-current"><strong>Classificação atual: ${esc(p.category?.label||'Paciente')}</strong><span>${manual?'Escolha manual da equipe':'Classificação automática pelo histórico'}</span><p>${esc(p.category?.reason||'Classificação conforme os atendimentos e retornos registrados.')}</p>${p.category?.manual_override_superseded?'<p>A escolha manual anterior foi atualizada porque houve um atendimento mais recente.</p>':''}</div>${field('Classificação da paciente',`<select name="category" aria-describedby="rel-classification-help"><option value="" ${selected===''?'selected':''}>Automática — acompanhar o histórico</option>${data.categories.map(c=>`<option value="${c.id}" ${selected===c.id?'selected':''}>${esc(c.label)} — manual</option>`).join('')}</select>`)}<p id="rel-classification-help" class="rel-muted" role="status"></p><fieldset class="rel-checks"><legend>Selos</legend><label><input type="checkbox" name="clubBotox" ${initial.clubBotox||automaticClubs.some(item=>item.kind==='botox')?'checked':''} ${automaticClubs.some(item=>item.kind==='botox')?'disabled data-auto-club':''}>Membro Clube do Botox</label><label><input type="checkbox" name="clubSkin" ${initial.clubSkin||automaticClubs.some(item=>item.kind==='skin')?'checked':''} ${automaticClubs.some(item=>item.kind==='skin')?'disabled data-auto-club':''}>Membro Clube da Pele em Dia</label>${p.club_botox?'<button type="button" class="btn secondary" data-chart-botox-club>Configurar plano do Clube do Botox</button>':''}</fieldset>${field('Total conhecido já gasto na clínica (R$)',`<input type="number" name="totalSpent" min="0" step="0.01" value="${esc(initialSpent)}">`)}<details><summary>Preferência de contato</summary>${field('Contato permitido',`<select name="contactPreference"><option value="allowed" ${initial.contactPreference==='allowed'?'selected':''}>Pode receber contato</option><option value="no_interest" ${initial.contactPreference==='no_interest'?'selected':''}>Pausar negociações em geral</option><option value="special_offer_only" ${initial.contactPreference==='special_offer_only'?'selected':''}>Perdido: não respondeu · só condição especial</option><option value="do_not_contact" ${initial.contactPreference==='do_not_contact'?'selected':''}>Não quer mais contato</option></select>`)}</details><div class="rel-form-actions"><button class="btn primary">Salvar classificação e selos</button></div></form>`)===false)return false;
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
  const phase=isNew?field('Fase inicial no CRM',`<select name="crmStage">${stages.map(({id,label})=>`<option value="${esc(id)}" ${id==='new'?'selected':''}>${esc(label)}</option>`).join('')}</select>`):'';
  const permission=isNew?field('Permissão de contato',`<select name="contactPreference"><option value="allowed">Pode receber contato</option><option value="no_interest">Pausar negociações em geral</option><option value="do_not_contact">Não quer mais contato</option></select>`):'';
  if(modal(isNew?'Nova paciente':'Editar dados da paciente',`<form id="rel-basic-form" class="rel-intake-form">
   ${isNew?'':'<p class="rel-intake-intro">Atualize os dados de contato e o contexto do cadastro.</p>'}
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
     ${field('Origem do cliente',`<select name="origin"><option value="">Não informada</option>${intakeOptions(intakeOrigins,origin)}<option value="other" ${customOrigin?'selected':''}>Outra origem</option></select>`)}
     <div data-rel-intake-origin-other class="rel-intake-wide" ${customOrigin?'':'hidden'}>${field('Qual foi a origem?',`<input name="originOther" maxlength="160" value="${esc(customOrigin?origin:'')}" placeholder="Ex.: indicação de outra clínica">`)}</div>
     ${field('Adicionar do catálogo','<select name="interestSuggestion"><option value="">Selecione um procedimento</option></select>')}
     ${field('Procedimentos de interesse',`<textarea name="interest" rows="3" maxlength="2000" placeholder="Ex.: Botox, limpeza de pele, microagulhamento">${esc(cells[5])}</textarea>`)}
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
     ${field('Próxima ação',`<input name="nextActionDescription" maxlength="2000" placeholder="Ex.: Enviar informações sobre limpeza de pele">`)}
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
  if(modal(current?'Editar procedimento':'Registrar procedimento realizado',`<form id="rel-procedure-form">${pricingUI?pricingUI.render({esc,field,current,metadata:procedureMetadata,budget:Boolean(budgetItem)}):''}${field('Data em que foi realizado *',dateInput('performedOn',current?.performed_on||context.scheduledOn,'required max="'+today()+'"'))}${field('Valor total do procedimento (R$)',`<input name="amount" type="number" min="0" step="0.01" value="${esc(current?.amount??(budgetItem?(globalThis.GeaneOfferEditorUI?.totals(context.budget?.data||{items:[budgetItem]}).lines.find(line=>line.id===budgetItem.id)?.total??chart.lineAmount(budgetItem.quantity,budgetItem.unitPrice)):''))}">`)}${rich?chart.procedureFields(current,{...(budgetItem?{name:budgetItem.name,quantity:budgetItem.quantity}:{}),...(context.groupId?{groupId:context.groupId}:{}),...(context.appointmentTitle?{name:context.appointmentTitle}:{})}):''}${field('Descrição do procedimento realizado',`<textarea name="notes" rows="6" maxlength="5000" placeholder="Descreva tudo o que foi realizado no atendimento da paciente.">${esc(current?.notes||'')}</textarea>`)}<div id="rel-procedure-receipt"></div><details class="procedure-followup-details"><summary>Acompanhamento e manutenção</summary>${field('Categoria de acompanhamento',`<select name="procedureKey" id="rel-procedure-key">${catalog.map(c=>`<option value="${c.id}" ${(current?.procedure_key||budgetItem?.procedureKey)===c.id?'selected':''}>${esc(c.label)}</option>`).join('')}</select>`)}<p id="rel-procedure-plan" class="rel-notice"></p>${field('Manutenção definida na avaliação (opcional)',dateInput('maintenanceOn',current?.maintenance_on))}<div id="rel-hair-fields" class="hidden">${field('Dias de acompanhamento após o procedimento',`<input name="manualDays" value="${esc((current?.manual_steps||[]).map(step=>step.days).join(', '))}" inputmode="numeric" placeholder="Dias separados por vírgula">`)}</div></details>${current?field('Situação',`<select name="status"><option value="active" ${current.status!=='cancelled'?'selected':''}>Realizado</option><option value="cancelled" ${current.status==='cancelled'?'selected':''}>Cancelar registro e acompanhamentos</option></select>`):''}<div class="rel-form-actions">${current&&current.status!=='cancelled'?'<button type="button" class="btn danger" id="rel-delete-procedure">Excluir registro</button>':''}<button class="btn primary">Salvar procedimento</button></div></form>`)===false)return;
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
  $('rel-delete-procedure')?.addEventListener('click',async()=>{if(!(await askConfirm('Excluir este registro clínico? Ele sai do histórico ativo e da contagem, com histórico preservado.')))return;procedureForm.elements.status.value='cancelled';procedureForm.requestSubmit();});
  if(context.deleteRecord&&current&&current.status!=='cancelled')setTimeout(()=>$('rel-delete-procedure')?.focus(),0);
  $('rel-procedure-form').onsubmit=event=>{event.preventDefault();const f=new FormData(event.currentTarget),raw=String(f.get('manualDays')||'').trim(),days=raw?raw.split(',').map(v=>Number(v.trim())):[];if(days.some(day=>!Number.isInteger(day)||day<0||day>3650)||new Set(days).size!==days.length){$('rel-editor-error').textContent='Informe dias inteiros, sem repetição, separados por vírgula.';return;}const body={requestId:procedureForm.dataset.requestId,personId:p.id,personVersion:p.profile_version,...(current?{id:current.id,version:current.version}:{}),procedureKey:f.get('procedureKey'),performedOn:f.get('performedOn'),maintenanceOn:f.get('maintenanceOn')||null,amount:f.get('amount')===''?null:Number(f.get('amount')),notes:f.get('notes'),...(f.get('procedureKey')==='hair'?{manualSteps:days.map(day=>({days:day,label:'D'+day}))}:{}),...(current?{status:f.get('status')}:{})};if(procedureForm.dataset.receiptEnabled==='true'){try{body.receiptData={...previousReceipt,...R.read(procedureForm,previousReceipt),sale:body.amount,patient:p.name||'',procedure:catalog.find(entry=>entry.id===body.procedureKey)?.label||body.procedureKey,notes:body.notes};body.receiptVersion=linked?.version??0;}catch(error){$('rel-editor-error').textContent=error.message;return;}}if(rich){try{body.chartData=chart.readProcedure(procedureForm,current);body.chartVersion=chart.metadataVersion(current);body.additionalReceipts=chart.readAdditionalReceipts(procedureForm);}catch(error){$('rel-editor-error').textContent=error.message;return;}if(context.budget){const clinical={...body};delete clinical.personId;delete clinical.personVersion;delete clinical.requestId;submit(event.currentTarget,'patient-chart-perform',{personId:p.id,personVersion:p.profile_version,id:context.budget.id,version:context.budget.version,itemId:budgetItem.id,procedure:clinical,requestId:procedureForm.dataset.requestId},'Item marcado como realizado. Atendimento e financeiro vinculados.');return;}}submit(event.currentTarget,rich?'patient-chart-procedure':'relationship-procedure',body,body.receiptData?'Procedimento e recebimento salvos juntos.':'Procedimento salvo. Os acompanhamentos foram organizados.');};
 }
 function quoteEditor(id){const p=detail.patient,current=(detail.quotes||[]).find(row=>row.id===id);
  modal(current?'Editar orçamento':'Novo orçamento',`<form id="rel-quote-form">${field('Procedimento orçado *',`<input name="procedureName" required maxlength="200" value="${esc(current?.procedure_name||'')}">`)}${field('Valor do orçamento (R$) *',`<input name="amount" required type="number" min="0" step="0.01" value="${esc(current?.amount??'')}">`)}${field('Data de apresentação *',dateInput('presentedOn',current?.presented_on,'required max="'+today()+'"'))}${field('Status da negociação',`<select name="status">${[['open','Em negociação'],['scheduled','Agendou'],['closed','Fechado'],['lost','Sem interesse']].map(([key,label])=>`<option value="${key}" ${(current?.status||'open')===key?'selected':''}>${label}</option>`).join('')}</select>`)}${field('Observações',`<textarea name="notes" rows="3" maxlength="5000">${esc(current?.notes||'')}</textarea>`)}<div class="rel-form-actions"><button class="btn primary">Salvar orçamento</button></div></form>`);
  $('rel-quote-form').onsubmit=event=>{event.preventDefault();const f=new FormData(event.currentTarget);submit(event.currentTarget,'relationship-quote',{personId:p.id,personVersion:p.profile_version,...(current?{id:current.id,version:current.version}:{}),procedureName:f.get('procedureName'),amount:Number(f.get('amount')),presentedOn:f.get('presentedOn'),notes:f.get('notes'),status:f.get('status')},'Orçamento e cadência atualizados.');};
 }
 function planEditor(campaign=false,offer=null,preset={}){const p=detail.patient;
  if(campaign&&p.special_offer_only){
   if(modal('Planejar condição especial',`<form id="rel-plan-special-form">${field("Condição especial (opcional)", '<textarea name="reason" rows="3" maxlength="2000" placeholder="Ex.: condição especial deste mês"></textarea>')}${field("Data do contato (opcional)",dateInput("scheduledOn"))}<div class="rel-form-actions"><button class="btn primary">Salvar contato</button></div></form>`)===false)return;
   $('rel-plan-special-form').onsubmit=event=>{event.preventDefault();const form=event.currentTarget,f=new FormData(form);submit(form,'relationship-start',{personId:p.id,personVersion:p.profile_version,kind:'campaign',reason:String(f.get('reason')||'').trim()||'Condição especial',scheduledOn:f.get('scheduledOn')||null},'Contato pontual planejado. Nenhuma mensagem enviada.');};return;
  }
  const selectedKey=offer?.catalogId?'catalog:'+offer.catalogId:offer?.procedureKey||(offer?.name?'name:'+offer.name:'');
  modal(campaign?(p.special_offer_only?'Planejar condição especial':'Contato de campanha específica'):'Planejar contato',`<form id="rel-plan-form">${field('Oferta deste retorno',`<select name="offerKey" required><option value="">Escolha a oferta</option>${selectedKey?`<option value="${esc(selectedKey)}" selected>${esc(offer.name)}</option>`:''}${(data.procedure_catalog||[]).filter(item=>item.id!=='other').map(item=>`<option value="${esc(item.id)}" ${selectedKey===item.id?'selected':''}>${esc(item.label)}</option>`).join('')}${p.special_offer_only?'':'<option value="name:contato geral">Contato geral / outro motivo</option>'}</select>`)}${campaign?'':field('Acompanhamento',`<select name="kind"><option value="manual">Contato avulso</option><option value="interested">Iniciar acompanhamento de interessado</option></select>`)}${field('Próxima ação',`<select name="reason">${['Entrar em contato','Retomar conversa','Enviar informações','Confirmar interesse','Convidar para avaliação','Contato de campanha específica'].map(label=>`<option ${campaign&&label==='Contato de campanha específica'||preset.reason===label?'selected':''}>${label}</option>`).join('')}</select>`)}${field('Data do contato (opcional)',dateInput('scheduledOn',preset.scheduledOn||''))}<div class="rel-form-actions"><button class="btn primary">Salvar contato</button></div></form>`);
  loadOfferChoices($('rel-plan-form'));$('rel-plan-form').onsubmit=event=>{event.preventDefault();const f=new FormData(event.currentTarget);submit(event.currentTarget,'relationship-start',{personId:p.id,personVersion:p.profile_version,kind:campaign?'campaign':f.get('kind'),offerKey:f.get('offerKey'),offerName:event.currentTarget.elements.offerKey.selectedOptions[0]?.textContent||'',scheduledOn:f.get('scheduledOn')||null,reason:f.get('reason')},'Próximo contato planejado.');};
 }
 function laterEditor(t){modal('Remarcar',`<form id="rel-later-form"><p>${esc(t.patient_name||detail?.patient.name)} · ${esc(t.procedure_name||t.reason||'Contato')}</p>${field('Data solicitada *',dateInput('date','','required min="'+today()+'"'))}${field('Observação (opcional)','<textarea name="notes" rows="2" maxlength="5000"></textarea>')}<div class="rel-form-actions"><button class="btn primary">Salvar nova data</button></div></form>`);$('rel-later-form').onsubmit=event=>{event.preventDefault();const f=new FormData(event.currentTarget);submit(event.currentTarget,'relationship-task',{id:t.id,version:t.version,action:'later',date:f.get('date'),notes:f.get('notes')},'Remarcada para a data escolhida.');};}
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
 function editTask(t){modal('Ajustar próximo contato',`<form id="rel-task-form"><p>${esc(t.patient_name)} · ${esc(t.display_name||t.procedure_name||t.reason||'Contato')}</p>${field('Oferta deste retorno',`<select name="offerKey"><option value="">Manter motivo registrado</option>${(data.procedure_catalog||[]).filter(item=>item.id!=='other').map(item=>`<option value="${esc(item.id)}" ${t.offer_key===item.id?'selected':''}>${esc(item.label)}</option>`).join('')}${t.offer_key&&!data.procedure_catalog?.some(item=>item.id===t.offer_key)?`<option value="${esc(t.offer_key)}" selected>${esc(t.procedure_name||'Oferta registrada')}</option>`:''}</select>`)}${field('Data prevista (opcional)',dateInput('scheduledOn',t.scheduled_on))}${field('Mensagem preparada',`<textarea name="message" rows="5" maxlength="5000">${esc(t.message||t.draft?.text||'')}</textarea>`)}<div class="rel-form-actions"><button class="btn primary">Salvar ajuste</button></div></form>`);loadOfferChoices($('rel-task-form'));$('rel-task-form').onsubmit=event=>{event.preventDefault();const f=new FormData(event.currentTarget),offer=f.get('offerKey');submit(event.currentTarget,'relationship-task',{id:t.id,version:t.version,action:'edit',...(offer?{offerKey:offer,offerName:event.currentTarget.elements.offerKey.selectedOptions[0]?.textContent||''}:{}),scheduledOn:f.get('scheduledOn')||null,message:f.get('message')},'Contato ajustado.');};}
 function answerEditor(t,preset=''){const procedureTask=t.kind==='procedure',options=[['scheduled','Agendou'],['interested','Continua interessado'],['wait','Pediu para aguardar'],['no_response','Sem resposta'],['satisfied','Está satisfeita'],['clinical_complaint','Relatou queixa clínica'],['no_interest','Não tem interesse'],['do_not_contact','Não quer mais contato']].filter(([value])=>!procedureTask||!['scheduled','no_interest'].includes(value));
  if(modal('Registrar resposta',`<form id="rel-answer-form"><p>${esc(t.patient_name)} · ${esc(t.procedure_name||'Relacionamento')}</p>${field('O que a paciente respondeu? *',`<select name="outcome" id="rel-response-outcome" required><option value="">Escolha uma resposta</option>${options.map(([value,label])=>`<option value="${value}">${label}</option>`).join('')}</select>`)}<div id="rel-response-fields"></div>${field('Observações (opcional)','<textarea name="notes" rows="3" maxlength="5000"></textarea>')}<div class="rel-form-actions"><button class="btn primary">Salvar resposta</button></div></form>`)===false)return;
  $('rel-response-outcome').onchange=event=>{const value=event.target.value;$('rel-response-fields').innerHTML=value==='scheduled'?field('Data do agendamento *',dateInput('appointmentOn','','required')):value==='wait'?field('Data solicitada para retomar *',dateInput('date','','required min="'+today()+'"')):value==='interested'?field('Próxima data de contato (opcional)',dateInput('date')):value==='no_response'?field('Próxima data de contato (opcional)',dateInput('date')):value==='satisfied'?field('Próxima data de contato (opcional)',dateInput('date')):value==='clinical_complaint'?`<p class="rel-clinical-alert" role="alert">Queixa clínica registrada. A Dra. Geane precisa avaliar — registre os detalhes nas observações.</p>${field('Próxima data de contato (opcional)',dateInput('date'))}`:value==='no_interest'?'':value==='do_not_contact'?'':'';};
  if(preset){$('rel-response-outcome').value=preset;$('rel-response-outcome').dispatchEvent(new Event('change',{bubbles:true}));}
  const requestId=crypto.randomUUID();
  $('rel-answer-form').onsubmit=async event=>{event.preventDefault();if(saving)return;const form=event.currentTarget,f=new FormData(form);let version=t.version;if(f.get('outcome')==='no_interest'){setWorking(true);try{const fresh=await B.api('relationship-patient&id='+encodeURIComponent(t.person_id));const latest=fresh.tasks?.find(row=>row.id===t.id);const same=latest&&['person_id','cadence_id','offer_key','kind','step_key','status','response','legacy_signature'].every(key=>(t[key]??null)===(latest[key]??null));if(!same)throw Error('Este contato mudou de etapa, oferta ou resultado. Reabra a ficha antes de registrar a resposta.');version=latest.version;}catch(error){$('rel-editor-error').textContent=error.message;return;}finally{setWorking(false);}}submit(form,'relationship-task',{id:t.id,version,action:'respond',requestId,outcome:f.get('outcome'),date:f.get('date')||null,appointmentOn:f.get('appointmentOn')||null,notes:f.get('notes')},'Resposta registrada. O planejamento foi atualizado.');};
 }
 function messageContext(t){const p=patient(t.person_id)||detail?.patient;return `<details class="rel-message-context"><summary>Informações usadas neste contato</summary>${t.draft?.context?`<p>${esc(t.draft.context)}</p>`:''}${p?.last_contact_on?`<p>Último contato registrado: ${fmt(p.last_contact_on)}</p>`:''}${p?.notes?`<p class="rel-preserved-notes">${esc(p.notes)}</p>`:''}</details>`;}
 function messageEditor(t){const library=data?.message_templates;
  const templateOptions=category=>(library?.templates||[]).filter(item=>item.category===category).map(item=>`<option value="${esc(item.id)}">${esc(item.label)}</option>`).join('');
  const fillTemplate=text=>String(text||'').replaceAll('{nome}',(t.patient_name||'').split(/\s+/)[0]||'').replaceAll('{procedimento}',t.procedure_name||'').replaceAll('{data}',fmt(t.scheduled_on)).replace(/\s+([,.!?])/g,'$1').replace(/\s{2,}/g,' ').trim();
  modal('Mensagem preparada',`<div class="rel-message-context"><strong>${esc(t.patient_name)}</strong><p>${esc(t.display_name||t.reason||'Contato de relacionamento')}</p>${t.procedure_name?`<p>${esc(t.procedure_name)}</p>`:''}</div>${messageContext(t)}${library?`<div class="rel-message-templates"><div class="rel-template-pickers">${field('Categoria',`<select id="rel-template-category">${library.categories.map(category=>`<option value="${esc(category.id)}">${esc(category.label)}</option>`).join('')}</select>`)}${field('Modelo',`<select id="rel-template-model">${templateOptions(library.categories[0]?.id)}</select>`)}</div><button type="button" class="btn secondary" id="rel-template-apply">Usar modelo</button></div>`:''}${field('Revise antes de enviar',`<textarea id="rel-message-text" rows="7" maxlength="5000">${esc(t.message||t.draft?.text||'')}</textarea>`)}<div class="rel-message-actions"><button type="button" class="btn secondary" id="rel-improve-ai">Melhorar texto com IA</button><a id="rel-open-whatsapp" class="btn primary" target="_blank" rel="noopener noreferrer">Abrir WhatsApp</a></div><p id="rel-ai-status" class="rel-muted" role="status"></p>${sentDateForm(t)}`);messageTask=t;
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
 function sentDateForm(t){return `<form id="rel-sent-form">${field('Em que data você enviou a mensagem? *',dateInput('sentDate',today(),'required max="'+today()+'"'))}<div class="rel-form-actions"><button class="btn secondary" id="rel-message-confirm-sent" ${t.can_message===false?'disabled':''}>Registrar envio</button></div></form>`;}
 function bindSentDate(t,message){const form=$('rel-sent-form');const requestId=crypto.randomUUID();form.onsubmit=event=>{event.preventDefault();if(t.can_message===false)return;const date=form.elements.sentDate.value;if(!date||date>today())return;const text=message?.();submit(form,'relationship-task',{id:t.id,version:t.version,action:'sent',requestId,date,manualRecord:true,...(typeof text==='string'?{message:text}:{})},'Mensagem registrada como enviada.');};}
 function markSent(t){if(t.can_message===false)return;if(modal('Registrar mensagem enviada',sentDateForm(t))===false)return;bindSentDate(t);}
 host.addEventListener('toggle',event=>{if(event.target.hasAttribute('data-rel-advanced'))weekAdvanced=event.target.open;},true);
 host.addEventListener('input',event=>{
  if(event.target.matches('.rel-board-scrollbar')){$('rel-crm-board').scrollLeft=event.target.valueAsNumber;return;}
  if(event.target.id==='rel-search'){query=event.target.value;queries.set(active,query);const pos=event.target.selectionStart;paint();$('rel-search')?.focus();$('rel-search')?.setSelectionRange(pos,pos);}
 });
 host.addEventListener('change',event=>{if(event.target.matches('[data-rel-stage-move]')){void moveStage(event.target.dataset.relStageMove,event.target.value,true);return;}if(event.target.id==='rel-patient-status')patientStatus=event.target.value;else if(event.target.id==='rel-patient-stage')patientStage=event.target.value;else if(event.target.id==='rel-patient-type')patientTypeFilter=event.target.value;else if(event.target.id==='rel-board-scope')boardScope=event.target.value;else if(event.target.id==='rel-task-status')taskStatusFilter=event.target.value;else if(event.target.id==='rel-due-filter')selectedGroup=event.target.value;else if(event.target.id==='rel-owner-filter')ownerFilter=event.target.value;else if(event.target.id==='rel-birthday-month-select')birthdayMonth=event.target.value;else return;shown.clear();paint();});
 async function handleClick(event){const target=event.target.closest('button');if(!target)return;if(target.hasAttribute('data-rel-docs-retry')){docsPending=null;docsPendingError='';paintDocuments();return;}
  if(target.dataset.relDocOpen){await openPatient(target.dataset.relDocOpen,'documentos');chart?.bindDocuments?.();return;}
  if(target.dataset.relDocSign){const opened=await openPatient(target.dataset.relDocPerson,'documentos');if(opened){chart?.bindDocuments?.();chart?.signProfessionalDocument?.(target.dataset.relDocSign);}return;}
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
  if(target.dataset.relPostFilter){postFilter=target.dataset.relPostFilter;paint();return;}
  if(target.hasAttribute('data-rel-post-more')){const key='post-'+postFilter;shown.set(key,(shown.get(key)||30)+30);paint();return;}
  if(target.dataset.relPostDone){const t=task(target.dataset.relPostDone);if(t&&!pending.has(t.id)){pending.add(t.id);try{await saved('relationship-task',{id:t.id,version:t.version,action:'sent',requestId:crypto.randomUUID(),date:today(),manualRecord:true},'Contato pós-procedimento marcado como realizado.');}finally{pending.delete(t.id);}}return;}
  if(target.dataset.relPostNotdone){const t=task(target.dataset.relPostNotdone);if(t&&!pending.has(t.id)){pending.add(t.id);try{await saved('relationship-task',{id:t.id,version:t.version,action:'cancel',notes:'Não realizado (marcado na lista de pós-procedimento).',requestId:crypto.randomUUID()},'Contato pós-procedimento marcado como não realizado.');}finally{pending.delete(t.id);}}return;}
  if(target.dataset.relBirthdayMonth){birthdayMonth=target.dataset.relBirthdayMonth;paint();return;}
  if(target.hasAttribute('data-rel-refresh')){try{await B.load();await refresh();}catch{}};
  if(target.dataset.relEditCadence){cadenceEditor(target.dataset.relEditCadence);return;}
  if(target.hasAttribute('data-rel-group')){selectedGroup=target.dataset.relGroup;taskStatusFilter='pending';shown.clear();paint();}
  if(target.hasAttribute('data-rel-week-cell')){const [category,date]=target.dataset.relWeekCell.split(':');weekGridCell={category,date};shown.clear();paint();}
  if(target.hasAttribute('data-rel-week-cell-clear')){weekGridCell=null;shown.clear();paint();}
  if(target.hasAttribute('data-rel-week-mode')){weekMode=target.dataset.relWeekMode;paint();}
  if(target.hasAttribute('data-rel-reset-filters')){query='';queries.delete(active);weekStage='';selectedGroup='all';ownerFilter='';patientTypeFilter='all';taskStatusFilter='pending';weekGridCell=null;shown.clear();paint();}
  if(target.hasAttribute('data-rel-stage-filter')){weekStage=target.dataset.relStageFilter;shown.clear();paint();}
  
  if(target.dataset.relMore){shown.set(target.dataset.relMore,(shown.get(target.dataset.relMore)||8)+16);paint();}
  if(target.dataset.relClubCancel){cancelClubFromPlans(target.dataset.relClubCancel,target.dataset.relClubKind);return;}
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
  if(target.dataset.relDiscard){const t=task(target.dataset.relDiscard);if(t)saved('relationship-task',{id:t.id,version:t.version,action:'cancel',notes:'Não vou fazer (decisão registrada na tarefa vencida).',requestId:crypto.randomUUID()},'Descartada — não vou fazer.');}
  if(target.dataset.relNoteTask){const t=task(target.dataset.relNoteTask);if(t){if(!await openPatient(t.person_id))return;detailTab='prontuario';paintDetail();appendNoteEditor();}}
  if(target.dataset.relPlanTask){const t=task(target.dataset.relPlanTask);if(t){if(!await openPatient(t.person_id))return;detailTab='prontuario';paintDetail();planEditor();}}
  if(target.hasAttribute('data-rel-edit-patient')){
   basicEditor(false);
   if(target.hasAttribute('data-rel-focus-notes')){const notes=$('rel-basic-form')?.elements.notes;notes?.closest('details')?.setAttribute('open','');notes?.focus();}
  }
  if(target.hasAttribute('data-rel-imported-offer')){
   const offer=detail?.importedOffers?.[Number(target.dataset.relImportedOffer)];
   if(offer&&target.dataset.relImportedAction==='contact')planEditor(false,offer);
   if(offer?.catalogId&&target.dataset.relImportedAction==='proposal')chart?.catalogProposal?.(offer);
  }
  if(target.hasAttribute('data-rel-delete-procedure')){procedureEditor(target.dataset.relDeleteProcedure,{deleteRecord:true});return;}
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
 chart=globalThis.GeanePatientChartUI?.install({...B,dialog,editor,detail:()=>detail,data:()=>data,field,today,money,fmt,modal,submit,saved,procedureEditor,askConfirm,async afterPatientArchive(){dialog.close();await B.load();await refresh();B.toast('Paciente arquivada. Histórico preservado.');},setTab(tab){navigateDetail(tab);}});
 window.addEventListener('geane:open-patient',event=>{const personId=event.detail?.personId;if(typeof personId!=='string'||!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(personId))return;openPatient(personId).then(opened=>{if(opened){navigateDetail(event.detail?.tab||'summary');const {appointmentId,newAppointment,on}=event.detail||{};
   if(appointmentId)chart?.focusAppointment?.(appointmentId);
   if(newAppointment&&B.canWrite?.()!==false)chart?.editAppointment?.('',/^\d{4}-\d{2}-\d{2}$/.test(on||'')?{scheduledOn:on}:{});
   const protocolId=event.detail?.protocolId;if(typeof protocolId==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(protocolId)){const card=dialog.querySelector('[data-custom-protocol="'+protocolId+'"]');const group=card?.closest('details');if(group)group.open=true;card?.scrollIntoView?.({block:'start'});card?.querySelector('[data-chart-custom-protocol]')?.focus({preventScroll:true});}}}).catch(error=>B.toast(error.message));});
 window.addEventListener('geane:plan-followup',event=>{
  const {personId,title,date}=event.detail||{};
  if(typeof personId!=='string'||!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(personId))return;
  openPatient(personId,'prontuario').then(opened=>{if(opened)planEditor(false,{name:title},{scheduledOn:date,reason:'Retomar conversa'});}).catch(error=>B.toast(error.message));
 });
 /* I22: sem polling próprio — a sincronização é feita pelo agendador único
    de public/app.js (scheduleSyncCycle), que chama pollSync e invalida as
    visões; este módulo só reage via refresh()/invalidate(). */
 return {render(view){if(active===BOARD)boardScroll=host.querySelector('.rel-crm-board')?.scrollLeft??boardScroll;if(![WEEK,POST,PATIENTS,BOARD,BIRTHDAYS,RULES,CLUBS,DOCS].includes(view)){active=null;host.classList.add('hidden');return false;}const entering=active!==view;display(view);if(!editor.open){if(data&&view!==BOARD&&stale)host.innerHTML='<p class="rel-loading" role="status">Atualizando pacientes…</p>';else paint();}if(view!==DOCS&&(!data||stale)&&!editor.open)refresh().catch(reportRefreshError);return true;},refresh,invalidate,hasUnsavedChanges(){return modalDirty&&editor.open;},canRefresh(){return !dialog.open&&!editor.open&&!saving&&!stageDrag&&!stageMoving;},clear(){finishStageDrag(null,false);editorErrorObserver.disconnect();dialogCurrency?.clear();editorCurrency?.clear();confirmBox.remove();},state:()=>data,taskCard,handleAction(event){return handleClick(event);},ensureData(){if(data)return Promise.resolve(data);if(loading)return loading;return refresh().catch(()=>null);}};
}};
