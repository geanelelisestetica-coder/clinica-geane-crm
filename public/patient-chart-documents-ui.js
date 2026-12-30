/* Documentos da paciente + EstetikSign (§05, Geane 10/12/2026).
 * A aba Documentos centraliza a documentação clínica, contratual,
 * financeira e administrativa, com a assinatura eletrônica nativa
 * EstetikSign (sem Clicksign, sem plataforma externa). Os documentos
 * nascem dos registros compartilhados (Planejamento/Financeiro/
 * Prontuário) sem recadastro: emitir um documento nunca cria
 * movimentação financeira, e um documento assinado nunca é alterado
 * em silêncio — alteração gera nova versão ou termo aditivo.
 * Carregado como script clássico; instalado pela ficha da paciente. */
globalThis.GeanePatientDocumentsUI={install(ctx){
 'use strict';
 const D=globalThis.GeaneDocumentsLib;
 const $=id=>document.getElementById(id);
 const esc=ctx.esc,field=ctx.field,input=ctx.input,textarea=ctx.textarea,options=ctx.options;
 const button=ctx.button,section=ctx.section,status=ctx.status,cardDetails=ctx.cardDetails,empty=ctx.empty;
 const money=ctx.money,fmt=ctx.fmt,today=ctx.today;
 const canWrite=()=>ctx.canWrite?.()!==false;
 let view={mode:'overview',category:'',status:'',query:''};
 let templates=null,templatesError='',templatesLoading=false,templatesPromise=null;
 let currentPad=null,currentSessionDocs=[],whatsappSending=false,generatingDocuments=false,documentSaving=false;
 // Identidade da clínica nos documentos (harmonizada em 13/12/2026 a
 // partir do contrato e do termo de uso de imagem da Geane).
 const CLINIC_DEFAULTS={name:'Geane Lelis Estética Avançada e Saúde LTDA',tradeName:'EstetikHub',cnpj:'59.430.636/0001-16',address:'Avenida Bernardes Filho, nº 155, Bairro Lourdes, CEP 36572-016 – Viçosa/MG',phone:'(31) 99312-6906',email:'geane.biomed@yahoo.com',clinicName:'Geane Lelis Estética Avançada e Saúde LTDA',clinicTradeName:'EstetikHub',clinicCnpj:'59.430.636/0001-16',clinicAddress:'Avenida Bernardes Filho, nº 155, Bairro Lourdes, CEP 36572-016 – Viçosa/MG',clinicPhone:'(31) 99312-6906',clinicEmail:'geane.biomed@yahoo.com',professionalName:'Dra. Geane Aparecida Simões Lelis',professionalRegistration:'CRBM 3ª região nº 13923'};
 const uuid=()=>crypto.randomUUID();
 const DOC_VIEWS=[['overview','Visão geral'],['anamnesis','Anamnese'],['contracts','Autorização de imagem e contratos'],['terms','Termos'],['post','Recomendações pós-procedimento'],['templates','Modelos'],['signatures','Assinaturas']];
 const docNav=active=>`<nav class="doc-subnav" aria-label="Áreas dos documentos">${DOC_VIEWS.map(([mode,label])=>`<button type="button" class="${active===mode?'active':''}" data-doc-view="${mode}">${label}</button>`).join('')}</nav>`;
 const docBack=(label='Voltar à visão geral')=>`<div class="chart-row-actions"><button type="button" class="btn secondary" data-doc-view="overview">${ctx.icon?ctx.icon('arrow'):''}${label}</button></div>`;
 const setView=(mode,extra={})=>{view={mode,category:view.category,status:view.status,query:view.query,...extra};ctx.setTab('documentos');};
 const documents=()=>ctx.entries('patient-document');
 const attachments=()=>ctx.entries('document');
 const historicalAttachments=()=>attachments().filter(row=>D.isHistoricalDocumentData(row.data));
 const regularAttachments=()=>attachments().filter(row=>!D.isHistoricalDocumentData(row.data));
 const authorizations=()=>ctx.entries('image-authorization');
 const sessions=()=>ctx.entries('signature-session');
 const latestAnamnesis=()=>documents().filter(row=>row.data.category==='anamnesis').sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')))[0]||null;
 const latestAuthorization=()=>authorizations().sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')))[0]||null;
 const docStatusChip=row=>status(D.DOCUMENT_PENDING_STATUSES.includes(row.data.status)?'pending':row.data.status==='signed'?'completed':['cancelled','superseded','archived','refused'].includes(row.data.status)?'cancelled':'in_progress',D.documentDisplayStatusLabel(row.data));
 const categoryChip=row=>`<span class="doc-category">${esc(D.documentCategoryLabel(row.data.category))}</span>`;
 const procLabel=key=>D.procedureLabel?D.procedureLabel(key):String(key||'');
 const cleanDocTitle=title=>String(title||'Documento').replace(/\bfiller\b/gi,'Preenchimento').replace(/\bbiostimulator\b/gi,'Bioestimulador de colágeno').replace(/\bmicroneedling\b/gi,'Microagulhamento').replace(/\bcleansing\b/gi,'Limpeza de pele').replace(/\bintradermotherapy\b/gi,'Intradermoterapia / mesoterapia').replace(/\bhydration-detox\b/gi,'Hidratação profunda e detox de pele').replace(/\bhair\b/gi,'Tratamento capilar');
 const signedOnOf=row=>D.documentSignedOn?D.documentSignedOn(row.data):null;
 const validityText=row=>{const signed=signedOnOf(row);if(row.data.category==='consent'){if(!signed)return 'Validade: 1 ano, começa quando assinar';const exp=D.addOneYear(signed);return exp<today()?'Vencido em '+fmt(exp)+' — gerar termo novo':exp<=new Date(Date.parse(today()+'T12:00:00')+30*864e5).toISOString().slice(0,10)?'Válido até '+fmt(exp)+' — vencendo, renovar':'Válido até '+fmt(exp);}if(row.data.category==='anamnesis'&&signed)return 'Válida até '+fmt(D.addOneYear(signed));return signed?'Assinado em '+fmt(signed):'Ainda não assinado';};
 const docRow=(row,detail='')=>`<article class="doc-pending-row"><div class="doc-pending-info"><h4>${esc(cleanDocTitle(row.data.title))}</h4><p>${esc(D.documentCategoryLabel(row.data.category))}${row.created_at?' · '+fmt(String(row.created_at).slice(0,10)):''} · ${esc(detail||validityText(row))}</p></div><div class="doc-pending-actions"><button type="button" class="btn secondary" data-doc-view-doc="${esc(row.id)}">Ver documento</button>${['awaiting-signature','partially-signed'].includes(row.data.status)||(row.data.category==='anamnesis'&&['filled','reviewed'].includes(row.data.status))?`<button type="button" class="btn primary" data-doc-sign="${esc(row.id)}">Assinar presencial</button><button type="button" class="btn doc-wa-btn" data-doc-remote="${esc(row.id)}">${row.data.category==='anamnesis'?'Reenviar no WhatsApp':'Enviar no WhatsApp'}</button>`:''}${row.data.status==='awaiting-review'?`<button type="button" class="btn primary" data-doc-review="${esc(row.id)}">Conferir e aprovar</button>`:''}${row.data.status!=='signed'?`<button type="button" class="rel-link" data-doc-physical="${esc(row.id)}">Anexar versão assinada</button><button type="button" class="rel-link chart-danger" data-doc-archive="${esc(row.id)}">Arquivar</button>`:''}</div><div class="doc-pending-status">${docStatusChip(row)}</div></article>`;
 const docList=rows=>rows.length?`<div class="doc-pending-list">${rows.map(row=>docRow(row)).join('')}</div>`:'';
 const person=()=>ctx.person();
 function patientFields(){
  const p=person()||{},id=ctx.identityData?.()||{};
  return {name:p.name||'',cpf:id.cpf||'',document:id.document||'',birthDate:id.birthDate||'',phone:p.phone||id.phone||'',email:id.intake?.email||id.email||p.email||'',address:id.address||id.intake?.address||p.address||'',legalGuardian:id.intake?.legalGuardian||''};
 }
 // Documento gerado de modelo nasce com os campos dinâmicos resolvidos
 // (paciente/clínica) e com os signatários das áreas de assinatura do
 // modelo — paciente e profissional nos termos harmonizados.
 const renderTemplateBody=template=>D.renderDocumentBody(template,{patient:patientFields(),clinic:CLINIC_DEFAULTS,contract:null,planning:null,ledger:null,today:today()}).body;
 const templateSignatories=template=>{
  const areas=template?.signatureAreas?.length?template.signatureAreas:[{role:'patient',label:'Assinatura da paciente'}];
  return areas.map(area=>({role:area.role,name:area.role==='patient'?patientFields().name:area.role==='professional'?CLINIC_DEFAULTS.professionalName:'',document:area.role==='patient'?patientFields().cpf:area.role==='professional'?CLINIC_DEFAULTS.professionalRegistration:'',status:'pending'}));
 };
 function planForContract(control){
  const contractRow=ctx.entries('contract').find(row=>row.id===control.targetId);
  const planId=contractRow?.data?.proposalSource?.entryId?ctx.entries('budget').find(row=>row.id===contractRow.data.proposalSource.entryId)?.data?.planId:null;
  const plans=ctx.entries('planning').filter(row=>row.data.mode==='procedure-plan');
  return plans.find(row=>row.id===planId)||null; // sem vínculo, não presume planejamento (evita parcial falso)
 }
 function contractContext(control,template){
  const plan=planForContract(control);
  const ledger=(ctx.financeInstallments?.()||[]).find(item=>item.id===control.ledgerId);
  return {
   patient:patientFields(),clinic:CLINIC_DEFAULTS,
   contract:{
    id:control.targetId,title:control.title,contractedOn:control.purchaseOn||control.startOn||'',
    amount:control.total,total:control.grossTotal??null,discount:control.discount??null,finalAmount:control.total,
    items:(control.items||[]).map(item=>({id:item.id,name:item.name,quantity:item.quantity,unit:item.unit||'un.',unitPrice:item.unitPrice||0,region:item.region||''})),
    terms:{endOn:control.endOn||null},plannedPaymentMethod:control.plannedPaymentMethod||'',
   },
   planning:plan?{title:plan.data.title,objectives:plan.data.objectives||[],items:(plan.data.items||[]).map(item=>({id:item.id||item.planItemId||item.name,name:item.name,quantity:item.quantity,unit:item.unit||'un.',unitPrice:item.unitPrice||0,procedureKey:item.procedureKey}))}:null,
   ledger:ledger?{data:{installments:ledger.data.installments,installmentAmount:ledger.data.installmentAmount,downPayment:ledger.data.downPayment,paymentMethod:ledger.data.paymentMethod||ledger.data.plannedPaymentMethod||ledger.data.description||'',dueDates:ledger.data.firstDueOn?[ledger.data.firstDueOn]:[]}}:null,
   template:template||null,today:today(),
  };
 }

 // Contrato único do dia: junta as contratações da mesma data, soma o
 // total e resume a forma de pagamento de cada uma nos campos automáticos.
 function contractGroupContext(group,template){
  const summaries=group.controls.map(control=>{
   const ledger=(ctx.financeInstallments?.()||[]).find(item=>item.id===control.ledgerId);
   const method=control.plannedPaymentMethod||ledger?.data?.paymentMethod||ledger?.data?.plannedPaymentMethod||(control.paymentMethods||[]).join(' + ')||'';
   const installments=Number(ledger?.data?.installments||0),amount=Number(ledger?.data?.installmentAmount||0),down=Number(ledger?.data?.downPayment||0);
   const paymentParts=[method,installments>1?installments+'x de '+money(amount):'',down>0?'entrada de '+money(down):'',ledger?.data?.firstDueOn?'primeiro vencimento em '+fmt(ledger.data.firstDueOn):''].filter(Boolean);return {control,ledger,method,installments,amount,down,text:paymentParts.length?[control.title,...paymentParts].join(' · '):''};
  });
  const first=contractContext(group.controls[0],template);
  const single=summaries.length===1?summaries[0]:null;
  return {...first,contract:{id:group.controls[0].targetId,contractIds:group.controls.map(control=>control.targetId),title:group.items.map(item=>item.name).join(' + ')||group.controls.map(control=>control.title).join(' + '),contractedOn:group.contractedOn||today(),amount:group.total,total:null,discount:null,finalAmount:group.total,items:group.items.map(item=>({id:item.id,name:item.name,quantity:item.quantity,unit:item.unit||'un.',unitPrice:item.unitPrice||0,region:item.region||''})),terms:{endOn:group.controls.map(control=>control.endOn).filter(Boolean).sort().at(-1)||null},plannedPaymentMethod:single?.method||'',paymentSummary:summaries.map(row=>row.text).filter(Boolean).join('; '),installmentsSummary:single?(single.installments||null):summaries.map(row=>row.installments>1?row.control.title+': '+row.installments+' parcelas':'').filter(Boolean).join('; ')||null,installmentAmount:single?.amount||null,downPayment:summaries.reduce((sum,row)=>sum+row.down,0)||null,dueDates:summaries.map(row=>row.ledger?.data?.firstDueOn).filter(Boolean)},ledger:single?.ledger?first.ledger:null};
 }
 const contractGroups=()=>D.groupContractControlsByDay([...new Map((ctx.contractControls?.()||[]).map(row=>[row.targetId,row])).values()]);
 const contractDocExists=group=>{const key=D.duplicateDocumentKey({category:'contract',contractedOn:group.contractedOn,contractIds:group.controls.map(control=>control.targetId),title:group.items.map(item=>item.name).join(' + ')});return documents().some(row=>row.data.category==='contract'&&!['cancelled','superseded','archived'].includes(row.data.status)&&(D.duplicateDocumentKey(row.data)===key||[row.data.contractId,...(row.data.contractIds||[])].some(id=>group.controls.some(control=>control.targetId===id))));};
 const duplicateGroups=()=>D.duplicateDocumentGroups(documents());
 const duplicateArchiveCount=()=>duplicateGroups().reduce((sum,group)=>sum+group.archive.length,0);
 async function archiveDuplicateDocuments(){
  if(documentSaving)return ctx.toast('Arquivando duplicados, aguarde um instante.');
  const extras=duplicateGroups().flatMap(group=>group.archive);
  if(!extras.length)return ctx.toast('Nenhum documento duplicado nesta ficha.');
  if(!(await ctx.askConfirm?.('Arquivar '+extras.length+' documento(s) duplicado(s) ainda sem assinatura, mantendo um único de cada? O histórico é preservado.','Arquivar duplicados')))return;
  documentSaving=true;
  try{for(const row of extras){const data={...row.data,status:'archived',audit:[...(row.data.audit||[]),{on:today(),by:'Equipe',action:'arquivamento-duplicado',note:'Documento duplicado arquivado; mantido um único documento aguardando assinatura. Histórico preservado.'}]};await ctx.saved('patient-chart-save',{personId:person().id,id:row.id,version:row.version,kind:'patient-document',data,requestId:uuid()});}ctx.toast(extras.length+' duplicado(s) arquivado(s). Ficou um único de cada.');ctx.setTab('documentos');}finally{documentSaving=false;}
 }
 // Exclusão DEFINITIVA sem assinatura (Geane, 17/12/2026, Maria
 // Eduarda em teste: apagar os gerados errados, deixar só a anamnese,
 // sem arquivar). Lista tudo que vai sumir, anamnese e assinados
 // ficam, e pede a chave de exclusão — conferida no servidor.
 const deletableDocuments=()=>documents().filter(row=>D.deletableUnsignedDocument(row));
 function deleteUnsignedDocumentsModal(){
  const rows=deletableDocuments();
  if(!rows.length)return ctx.toast('Nenhum documento sem assinatura para excluir nesta ficha.');
  const kept=documents().filter(row=>!rows.includes(row));
  const groups=new Map();
  for(const row of rows){
   const key=row.data.title+'|'+row.data.status;
   groups.set(key,{title:row.data.title,status:row.data.status,count:(groups.get(key)?.count||0)+1});
  }
  const list=[...groups.values()].map(group=>`<li><strong>${esc(group.title)}</strong> · ${esc(D.documentStatusLabel(group.status))}${group.count>1?' · '+group.count+' documentos':''}</li>`).join('');
  if(ctx.modal('Excluir definitivamente sem assinatura',`<form id="doc-delete-unsigned-form"><p>Estes <strong>${rows.length} documento(s)</strong> ainda sem assinatura vão <strong>sumir de vez</strong> da ficha e do histórico. Não é arquivar e não dá para desfazer:</p><ul>${list}</ul><p class="rel-muted">Ficam na ficha: ${kept.length?kept.map(row=>esc(row.data.title)).join(', '):'nenhum outro documento'}. Anamnese e documento assinado nunca são excluídos por aqui.</p>${field('Chave de exclusão *',input('key','','password','required maxlength="80" autocomplete="off" placeholder="Digite a chave de exclusão"'))}<div class="rel-form-actions"><button class="btn primary">Excluir definitivamente (${rows.length})</button></div></form>`)===false)return;
  const form=$('doc-delete-unsigned-form');
  form.onsubmit=event=>{event.preventDefault();
   ctx.submit(form,'patient-document-delete-unsigned',{personId:person().id,documents:rows.map(row=>({id:row.id,version:row.version})),key:form.elements.key.value,requestId:uuid()},rows.length+' documento(s) excluído(s) definitivamente. Ficou só a anamnese e o que já estava assinado.');};
 }
 const isManualDoc=doc=>Boolean(D.isManualFieldsDocument&&D.isManualFieldsDocument(doc));
 const docNoun=doc=>doc.category==='contract'?'contrato':/distrato/i.test(doc.title||'')?'distrato':'documento';
 const fieldLabel=(doc,key)=>D.manualFieldLabel?D.manualFieldLabel(doc,key):(D.DOCUMENT_FIELD_LABELS[key]||key);
 const previewFieldsHtml=doc=>doc.fields&&Object.keys(doc.fields).length?'<h4>Prévia dos campos personalizados</h4><dl>'+Object.entries(doc.fields).filter(([key,value])=>String(value||'').trim()&&!(key==='contractTitle'&&D.isDuplicateContractTitle&&D.isDuplicateContractTitle(doc.fields))).map(([key,value])=>`<div><dt>${esc(fieldLabel(doc,key))}</dt><dd>${esc(String(value))}</dd></div>`).join('')+'</dl>':'';
 const CONTRACT_REVIEW_FIELDS=['paymentTerms','specificConditions','name','cpf','birthDate','phone','email','address','clinicName','clinicCnpj','professionalName','professionalRegistration','contractTitle','contractedItems','contractedOn','sessionValidity','total','discount','finalAmount'];
 const editableFieldsHtml=doc=>{
  const fields=doc.fields||{};
  // Distrato/modelo personalizado (29/12/2026): campos manuais no
  // topo, vazios sem inventar; dados da ficha/clínica logo abaixo,
  // preenchidos sozinhos e editáveis.
  if(isManualDoc(doc)){
   const manual=(doc.manualFields||[]).filter(row=>row.source==='manual');
   const automatic=(doc.manualFields||[]).filter(row=>row.source!=='manual');
   const renderField=row=>field(row.label,textarea('field-'+row.key,String(fields[row.key]??''),String(fields[row.key]??'').length>90||/motivo|procedimento|condi|observa/i.test(row.label)?3:1));
   return '<h4>Campos para preencher — pode editar</h4><p class="rel-muted">Estes campos são preenchidos por você neste documento. Campo vazio é campo sem fonte no sistema: complete aqui se precisar, nada é inventado.</p>'
    +manual.map(renderField).join('')
    +(automatic.length?'<h4>Dados da ficha e da clínica — pode editar</h4><p class="rel-muted">Preenchidos automaticamente da ficha e da clínica; confira e corrija aqui se precisar.</p>'+automatic.map(renderField).join(''):'');
  }
  const keys=(doc.category==='contract'?CONTRACT_REVIEW_FIELDS:Object.keys(fields).filter(key=>String(fields[key]||'').trim())).filter(key=>!(key==='contractTitle'&&D.isDuplicateContractTitle&&D.isDuplicateContractTitle(fields)));
  if(!keys.length)return '';
  return '<h4>'+(doc.category==='contract'?'Campos do contrato — pode editar':'Campos do documento — pode editar')+'</h4><p class="rel-muted">'+(doc.category==='contract'?'Forma e condições de pagamento e condições específicas são preenchidas por você em cada contrato. ':'')+'Campo vazio é campo sem fonte no sistema: complete aqui se precisar, nada é inventado.</p>'+keys.map(key=>field(fieldLabel(doc,key),textarea('field-'+key,String(fields[key]??''),String(fields[key]??'').length>90||['paymentTerms','specificConditions','contractedItems','objectives'].includes(key)?3:1))).join('');
 };
 const missingAfterEdit=(doc,fields)=>isManualDoc(doc)?(doc.manualFields||[]).filter(row=>!String(fields[row.key]||'').trim()).map(row=>row.key):(doc.missingFields||[]).filter(key=>!String(fields[key]||'').trim());
 const readEditedFields=(form,d)=>{const fields={...(d.fields||{})};let body=form.elements.body?form.elements.body.value:(d.body||'');let clauses=(d.clauses||[]).map(c=>({...c}));const manualKeys=new Set((d.manualFields||[]).map(row=>row.key));for(const key of [...new Set([...Object.keys(fields),...(d.category==='contract'?CONTRACT_REVIEW_FIELDS:[])])]){const el=form.elements['field-'+key];if(!el)continue;const old=String(fields[key]||''),next=el.value.trim();fields[key]=next;if(old&&next&&old!==next&&!['paymentTerms','specificConditions'].includes(key)&&!manualKeys.has(key)){body=body.split(old).join(next);clauses=clauses.map(c=>({...c,text:String(c.text||'').split(old).join(next)}));}}if(d.category==='contract'&&D.applyContractFieldLines)body=D.applyContractFieldLines(body,fields);else if(isManualDoc(d)&&D.applyManualFields){const applied=D.applyManualFields(body,clauses,d.manualFields,fields,d.fields||{});body=applied.body;clauses=applied.clauses;}return {fields,body,clauses};};
 function contractedProcedureKeys(){
  const keys=new Set();
  for(const control of ctx.contractControls?.()||[])for(const item of control.items||[]){const key=item.procedureKey&&item.procedureKey!=='other'?item.procedureKey:(item.name||item.procedureKey);if(key)keys.add(key);}
  for(const plan of ctx.entries('planning'))for(const item of plan.data.items||[]){const key=item.procedureKey&&item.procedureKey!=='other'?item.procedureKey:(item.name||item.procedureKey);if(key)keys.add(key);}
  return [...keys];
 }
 function nextAppointment(){
  return ctx.entries('appointment').filter(row=>['scheduled','confirmed'].includes(row.data.status)).sort((a,b)=>String(a.data.scheduledOn).localeCompare(String(b.data.scheduledOn)))[0]||null;
 }
 function pendingItems(){
  const contracts=(ctx.contractControls?.()||[]).map(control=>({items:(control.items||[]).map(item=>({procedureKey:item.procedureKey||null,name:item.name}))}));
  const plans=ctx.entries('planning').filter(row=>row.data.mode==='procedure-plan').map(row=>({items:(row.data.items||[]).map(item=>({procedureKey:item.procedureKey||null,name:item.name}))}));
  // Escopo da ficha: aqui dentro o aviso de nova assinatura aparece.
  // Fora da ficha (Avisos/pendências globais) ele nunca entra.
  return D.documentPendingItems({
   documents:documents(),historicalDocuments:historicalAttachments(),authorizations:authorizations(),anamnesis:latestAnamnesis(),
   contracts,plans,appointments:ctx.entries('appointment'),today:today(),scope:'chart',
  });
 }
 function cycleStatus(){
  return D.annualDocumentCycle({documents:documents(),historicalDocuments:historicalAttachments(),procedureKeys:contractedProcedureKeys(),today:today()});
 }
 const cycleStateLabel=state=>({current:'Vigente',expiring:'Vencendo',expired:'Vencido',unsigned:'Aguardando assinatura','awaiting-fill':'Aguardando preenchimento',missing:'Sem assinatura'}[state]||state);
 const cycleLine=(label,row)=>`<li><strong>${esc(label)}</strong> · ${esc(cycleStateLabel(row.state))}${row.signedOn?` · assinado em ${fmt(row.signedOn)} · válido até ${fmt(row.expiresOn)}`:''}${row.state==='expiring'?` · faltam ${row.daysLeft} dia(s)`:''}</li>`;
 function cycleSection(){
  const cycle=cycleStatus();
  const needsTerm=cycle.consents.some(row=>row.needsTerm);
  return section('Ciclo anual — anamnese e termos',`<div class="chart-row-actions">${button('Atualizar anamnese','data-doc-anamnesis-fill',true)}${needsTerm?button('Preparar termo novo','data-doc-new-consent',true):''}</div>`,
   `<p class="rel-muted">Anamnese completa e termo de cada procedimento são assinados 1 vez por ano. A cada sessão, a pergunta “algo mudou?” confirma as condições; mudança, vencimento ou procedimento novo gera atualização e termo novo para assinar.</p>
   <ul class="fin-list">${cycleLine('Anamnese',cycle.anamnesis)}${cycle.consents.map(row=>cycleLine('Termo — '+procLabel(row.procedureKey),row)).join('')||'<li>Nenhum procedimento contratado com termo vinculado ainda.</li>'}</ul>
   ${(cycle.historicalNotes||[]).map(note=>`<p class="migrated-cycle-note" role="status"><strong>${esc(note.target==='anamnesis'?'Anamnese':('Termo — '+procLabel(note.target)))}:</strong> ${esc(note.note)}</p>`).join('')}`);
 }
 const formatBytes=value=>{const bytes=Number(value||0);if(!bytes)return 'tamanho a conferir';if(bytes<1024)return bytes+' B';if(bytes<1024*1024)return (bytes/1024).toLocaleString('pt-BR',{maximumFractionDigits:1})+' KB';return (bytes/(1024*1024)).toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})+' MB';};
 const historicalSignedLabel=data=>{
  if(data.signatureStatus!=='signed')return D.historicalSignatureStatusLabel(data.signatureStatus);
  const time=String(data.originalSignedAt||'').match(/[T ]([01]\d|2[0-3]):([0-5]\d)/);
  return `Assinado em ${fmt(data.originalSignedOn)}${time?` às ${time[1]}:${time[2]}`:''} · ${D.historicalSignatureMethodLabel(data.signatureMethod)}`;
 };
 function migratedDocumentCard(row){
  const d=row.data,restricted=!d.filename;
  const details=[
   d.filename?`<p><strong>Arquivo original:</strong> ${esc(d.filename)}</p>`:'<p><strong>Arquivo original:</strong> restrito ao administrador.</p>',
   d.sourceDocumentId?`<p><strong>ID no sistema de origem:</strong> ${esc(d.sourceDocumentId)}</p>`:'',
   d.sourcePatientId?`<p><strong>Paciente no sistema de origem:</strong> ${esc(d.sourcePatientId)}</p>`:'',
   d.sourceHash?`<p class="migrated-hash"><strong>Hash de origem:</strong> ${esc(d.sourceHash)}</p>`:'',
   d.sha256?`<p class="migrated-hash"><strong>SHA-256 do arquivo preservado:</strong> ${esc(d.sha256)}</p>`:'',
   d.notes?`<p class="rel-preserved-notes">${esc(d.notes)}</p>`:'',
   '<p>Histórico somente leitura: o arquivo original foi preservado sem recompressão nem alteração e não conta para o ciclo anual.</p>',
  ].join('');
  return `<article class="chart-document migrated-document" data-migrated-document="${esc(row.id)}"><header class="chart-record-header"><div><strong>${esc(d.title||D.historicalDocumentCategoryLabel(d.category))}</strong><p>${esc(D.historicalDocumentCategoryLabel(d.category))} · ${esc(historicalSignedLabel(d))}</p><p>${d.originalDocumentOn?`Documento original de ${fmt(d.originalDocumentOn)} · `:''}Migrado em ${fmt(d.migratedOn)} · ${esc(d.mime==='application/pdf'?'PDF':d.mime)} · ${esc(formatBytes(d.size))}</p></div><div class="chart-record-actions">${status(d.signatureStatus==='signed'?'completed':'pending',D.historicalSignatureStatusLabel(d.signatureStatus))}${restricted?'':`<button type="button" class="btn secondary migrated-download" data-chart-document-download="${esc(row.id)}">Baixar original</button>`}</div></header>${cardDetails('Origem e preservação',details)}</article>`;
 }
 function migratedDocumentsSection(){
  const groups=D.groupHistoricalDocuments(historicalAttachments());
  if(!groups.length)return '';
  const total=groups.reduce((sum,group)=>sum+group.rows.length,0);
  return section('Documentos migrados','',
   `<p class="rel-muted">${total} documento(s) de sistemas anteriores, preservados como histórico assinado. Eles não substituem a anamnese nem o termo novo do ciclo anual — no retorno, colha a assinatura nova.</p>`
   +groups.map(group=>`<div class="migrated-group" data-migrated-source="${esc(group.sourceSystem)}"><h4>${esc(group.label)} · ${group.rows.length}</h4>${group.rows.map(migratedDocumentCard).join('')}</div>`).join(''));
 }
 async function prepareConsentTerms({forceRenew=false}={}){
  await loadTemplates();
  const suggested=D.suggestConsentTerms({contractedProcedureKeys:contractedProcedureKeys(),templates:templates||[],documents:documents(),today:today(),forceRenew});
  let created=0;
  for(const item of suggested){
   const template=(templates||[]).find(row=>row.id===item.templateId);
   if(!template)continue;
   const data={category:'consent',title:`${template.name} — ${procLabel(item.procedureKey)}`,templateId:item.templateId,templateVersion:template.version||null,status:'awaiting-signature',procedureKeys:[item.procedureKey],body:renderTemplateBody(template),clauses:(template.clauses||[]).map(clause=>({title:clause.title,text:clause.text,included:!clause.optional})),signatories:templateSignatories(template),signatures:[],modality:null,verificationCode:null,hash:null,versionHistory:[],audit:[{on:today(),by:'Sistema',action:'gerado',note:forceRenew?'Termo novo gerado após relato de mudança nas condições da paciente.':'Termo gerado pelo ciclo anual (procedimento novo, vencido ou vencendo).'}]};
   await ctx.saved('patient-chart-save',{personId:person().id,version:0,kind:'patient-document',data,requestId:uuid()});
   created++;
  }
  return created;
 }
 async function openAnamnesisUpdate(notice=''){
  await loadTemplates();
  anamnesisFillModal(notice);
 }
 function anamnesisAlerts(){
  const anamnesis=latestAnamnesis();
  if(!anamnesis)return {updatedOn:null,allergies:[],medications:[],incidents:[],conditions:[]};
  const stored=anamnesis.data.alerts||{};
  const derived=D.anamnesisAlertsFromResponses(anamnesis.data.responses||[]);
  const alerts={allergies:stored.allergies||derived.allergies,medications:stored.medications||derived.medications,incidents:stored.incidents||derived.incidents,conditions:stored.conditions||derived.conditions,clinical:derived.clinical};
  return {...alerts,updatedOn:anamnesis.data.reviewedOn||String(anamnesis.created_at||'').slice(0,10)||null};
 }
 async function loadTemplates(force=false){
  if(templates&&!force)return templates;
  if(templatesPromise&&!force)return templatesPromise;
  templatesLoading=true;
  templatesPromise=(async()=>{try{const result=await ctx.api('document-templates');templates=result.templates||[];templatesError='';}catch(error){templatesError=error.message;templates=[];}finally{templatesLoading=false;templatesPromise=null;}return templates;})();
  return templatesPromise;
 }
 function templateOptions(category){
  const found=(templates||[]).filter(row=>row.active!==false&&(!category||row.category===category));
  if(category==='contract')found.sort((a,b)=>(b.id==='tpl-contract')-(a.id==='tpl-contract'));
  if(found.length||!category)return found;
  return (D.defaultDocumentTemplates?.()||[]).filter(row=>row.category===category);
 }
 function missingFieldsNote(doc){
  return (doc.data.missingFields||[]).length?`<p class="chart-record-review" role="status">Campos a conferir antes da emissão definitiva: ${doc.data.missingFields.map(key=>esc(fieldLabel(doc.data,key))).join(', ')}.</p>`:'';
 }
 function divergencesNote(doc){
  const control=(ctx.contractControls?.()||[]).find(row=>row.targetId===doc.data.contractId);
  if(!control)return '';
  const ledger=(ctx.financeInstallments?.()||[]).find(item=>item.id===control.ledgerId);
  const divergences=D.checkContractDivergences(doc.data,{total:control.total,amount:control.total,terms:{endOn:control.endOn}},ledger);
  return divergences.length?`<p class="chart-record-review" role="status">Divergência com a contratação atual: ${divergences.map(row=>esc(row.label)).join(' · ')}. Corrija nos registros de origem; o documento emitido não muda sozinho.</p>`:'';
 }
 function docActions(row){
  const d=row.data,signed=d.status==='signed',archived=['cancelled','superseded','archived'].includes(d.status);
  const actions=[];
  actions.push(`<button type="button" class="rel-link" data-doc-view-doc="${esc(row.id)}">Ver</button>`);
  actions.push(`<button type="button" class="rel-link" data-doc-print="${esc(row.id)}">Imprimir</button>`);
  if(!signed&&!archived){
   if(d.status==='draft'||d.status==='awaiting-review')actions.push(`<button type="button" class="rel-link" data-doc-edit="${esc(row.id)}">Editar rascunho</button>`);
   if(d.status==='awaiting-review')actions.push(`<button type="button" class="rel-link" data-doc-review="${esc(row.id)}">${d.category==='contract'?'Conferir contrato inteiro':isManualDoc(d)?'Conferir inteiro':'Revisar'}</button>`);
   if((d.category==='contract'||isManualDoc(d))&&['awaiting-signature','sent'].includes(d.status)&&!(d.signatures||[]).length)actions.push(`<button type="button" class="rel-link" data-doc-edit-resend="${esc(row.id)}">Editar e reenviar</button>`);
   if(D.DOCUMENT_SIGNABLE_STATUSES.includes(d.status)||d.status==='sent')actions.push(`<button type="button" class="rel-link" data-doc-sign="${esc(row.id)}">Assinar presencial</button>`);
   if(d.status==='awaiting-signature'||d.status==='partially-signed')actions.push(`<button type="button" class="rel-link" data-doc-remote="${esc(row.id)}">Enviar no WhatsApp da paciente</button>`);
   if(d.status!=='draft'&&!(isManualDoc(d)&&d.status==='awaiting-review'))actions.push(`<button type="button" class="rel-link" data-doc-physical="${esc(row.id)}">Anexar versão assinada</button>`);
  }
  if(signed)actions.push(`<button type="button" class="rel-link" data-doc-evidence="${esc(row.id)}">Relatório de evidências</button>`);
  if(!archived){
   actions.push(`<button type="button" class="rel-link" data-doc-addendum="${esc(row.id)}">Gerar termo aditivo</button>`);
   actions.push(`<button type="button" class="rel-link" data-doc-history="${esc(row.id)}">Histórico</button>`);
   actions.push(`<button type="button" class="rel-link chart-danger" data-doc-archive="${esc(row.id)}">Arquivar</button>`);
  }
  return `<div class="chart-row-actions">${actions.join('')}</div>`;
 }
 function docCard(row){
  const d=row.data;
  return `<article class="chart-plan" data-doc-record="${esc(row.id)}"><header class="chart-record-header"><div><h4>${esc(cleanDocTitle(d.title))}</h4><p>${categoryChip(row)} · ${row.created_at?fmt(String(row.created_at).slice(0,10)):'Sem data'}${d.contractId?' · Vinculado a uma contratação':''}${d.templateVersion?` · Modelo v${esc(d.templateVersion)}`:''}</p></div><div class="chart-record-actions">${docStatusChip(row)}</div></header>${d.remoteLink?.status==='active'?`<p>Link remoto ativo até ${fmt(d.remoteLink.expiresOn)} · canal ${esc(d.remoteLink.channel)}.</p>`:''}${d.verificationCode?`<p>Código de verificação: <strong>${esc(d.verificationCode)}</strong></p>`:''}${missingFieldsNote(row)}${divergencesNote(row)}${docActions(row)}</article>`;
 }
 // Ciclo fácil de documentos (Geane, 14/12/2026): uma tela só na ficha —
 // 1) anamnese (fazer aqui e assinar, ou enviar no WhatsApp para a
 // paciente preencher), 2) contrato + TCLE(s) + termo de imagem gerados
 // automaticamente da contratação, para ela conferir, 3) enviar para a
 // paciente assinar no WhatsApp (link individual + código) ou assinar
 // presencial. Documento assinado válido nunca é duplicado.
 const waPhone=(phone=patientFields().phone)=>D.normalizeWhatsappPhone?D.normalizeWhatsappPhone(phone):'';
 const cycleDocuments=()=>D.dedupedCycleDocuments(documents().filter(row=>['contract','consent','image-authorization'].includes(row.data.category)&&!['cancelled','superseded','archived'].includes(row.data.status)));
 const unsignedCycleDocuments=()=>cycleDocuments().filter(row=>row.data.status!=='signed');
 const professionalPending=()=>documents().filter(row=>row.data.status==='partially-signed'&&(row.data.signatories||[]).some(signatory=>signatory.role==='professional'&&signatory.status!=='signed'));
 async function generateCycleDocuments({quiet=false}={}){
  if(generatingDocuments)return 0;
  generatingDocuments=true;
  try{return await generateCycleDocumentsNow({quiet});}finally{generatingDocuments=false;}
 }
 async function generateCycleDocumentsNow({quiet=false}={}){
  await loadTemplates();
  if(templatesError)throw Error('Não consegui carregar os modelos de documento: '+templatesError);
  let created=0;const failures=[];
  let controls=[...new Map((ctx.contractControls?.()||[]).map(row=>[row.targetId,row])).values()];
  if(!controls.length)controls=ctx.entries('contract').filter(row=>row.data.status!=='cancelled').map(row=>({targetType:'contract',targetId:row.id,title:row.data.title,total:row.data.amount,purchaseOn:row.data.contractedOn,items:[{id:'primary',name:row.data.title,quantity:row.data.chartData?.quantity||1,procedureKey:row.data.procedureKey}],plannedPaymentMethod:row.data.terms?.paymentMethod||''}));
  for(const group of D.groupContractControlsByDay(controls)){
   const template=templateOptions('contract')[0];
   if(contractDocExists(group)||!template)continue;
   try{const doc=D.buildContractDocument({...contractGroupContext(group,template),template});
   await ctx.saved('patient-chart-save',{personId:person().id,version:0,kind:'patient-document',data:doc,requestId:uuid()});
   created++;}catch(error){failures.push('contrato: '+error.message);}
  }
  let consentCreated=0;
  try{consentCreated=await prepareConsentTerms();created+=consentCreated;}catch(error){failures.push('TCLE: '+error.message);}
  // documents() ainda é a lista de antes de gerar: sem esta trava o
  // segundo passe criava o mesmo TCLE de novo.
  if(controls.length&&!consentCreated&&!documents().some(row=>row.data.category==='consent'&&!['cancelled','superseded','archived'].includes(row.data.status))){
   try{created+=await prepareConsentTerms({forceRenew:true});}catch(error){failures.push('TCLE: '+error.message);}
  }
  const imageStatus=D.imageAuthorizationStatus({authorizations:authorizations(),documents:documents(),today:today()});
  const imageTemplate=templateOptions('image-authorization')[0];
  const imageDocMissing=!documents().some(row=>row.data.category==='image-authorization'&&!['cancelled','superseded','archived'].includes(row.data.status));
  if(imageTemplate&&imageDocMissing&&!['active','refused','revoked'].includes(imageStatus.state)){
   const existing=latestAuthorization();
   const purposes={...(existing?.data?.purposes||{}),clinical:'granted'};
   const documentId=uuid();
   const doc=D.buildImageAuthorizationDocument({patient:patientFields(),clinic:CLINIC_DEFAULTS,template:imageTemplate,purposes,term:existing?.data?.term||'until-revoked',today:today(),notes:existing?.data?.notes||''});
   await ctx.saved('patient-chart-save',{personId:person().id,id:documentId,version:0,kind:'patient-document',data:doc,requestId:uuid()});
   const decided=Object.values(purposes).filter(value=>value&&value!=='pending');
   await ctx.saved('patient-chart-save',{personId:person().id,id:existing?.id,version:existing?.version||0,kind:'image-authorization',data:{purposes,term:existing?.data?.term||'until-revoked',notes:existing?.data?.notes||'',signedOn:null,expiresOn:null,signedBy:patientFields().name,documentId,status:'pending',revokedOn:null,revokedReason:null,audit:[...(existing?.data?.audit||[]),{on:today(),by:'Sistema',action:'termo-imagem-gerado',note:'Termo de uso de imagem gerado automaticamente no ciclo de documentos: acompanhamento clínico obrigatório e a paciente responde Sim ou Não à divulgação ao assinar.'}]},requestId:uuid()});
   created++;
  }
  if(failures.length&&!created)throw Error('Não consegui gerar: '+failures.join(' · '));
  if(!quiet)ctx.toast(failures.length?created+' documento(s) gerado(s). Falhou: '+failures.join(' · '):created?created+' documento(s) gerado(s). Aprove a prévia do contrato antes de enviar para assinar.':controls.length?'Nada novo para gerar: contrato, termos e autorização já estão na ficha.':'Sem contratação lançada nesta ficha ainda: lance a contratação para gerar contrato e TCLE. O termo de imagem é gerado mesmo sem contratação.');
  return created;
 }
 async function sendWhatsAppSession(docs,purpose,options={}){
  if(whatsappSending)return ctx.toast('Gerando o link, aguarde um instante.');
  const pendingPreview=docs.filter(row=>(row.data.category==='contract'||isManualDoc(row.data))&&['draft','awaiting-review'].includes(row.data.status));
  if(pendingPreview.length){const manual=pendingPreview.find(row=>isManualDoc(row.data));ctx.toast(manual?'Confira o documento inteiro e aprove antes de enviar para a paciente.':'Aprove a prévia do contrato antes de enviar para a paciente.');if(manual)reviewDocumentModal(manual);else conferModal();return;}
  docs=docs.filter(row=>purpose==='anamnesis'||['awaiting-signature','partially-signed'].includes(row.data.status)||(row.data.category==='anamnesis'&&D.DOCUMENT_SIGNABLE_STATUSES.includes(row.data.status)));
  if(!docs.length)return ctx.toast('Nenhum documento liberado aguardando assinatura para enviar.');
  whatsappSending=true;
  try{return await sendWhatsAppSessionNow(docs,purpose,null,options);}finally{whatsappSending=false;}
 }
 async function sendWhatsAppSessionNow(docs,purpose,phoneOverride,options={}){
  const phone=waPhone(phoneOverride||patientFields().phone);
  const token=uuid(),code=String(Math.floor(100000+Math.random()*900000));
  const expires=new Date(today()+'T12:00:00');expires.setDate(expires.getDate()+7);
  const data={title:(purpose==='anamnesis'?'Anamnese pelo WhatsApp — ':'Documentos para assinar — ')+fmt(today()),mode:'remote',status:'open',purpose,documentIds:docs.map(row=>row.id),signatory:{name:patientFields().name,document:patientFields().cpf,role:'patient',contact:patientFields().phone},remoteLink:{token,code,expiresOn:expires.toISOString().slice(0,10),channel:'whatsapp',contact:patientFields().phone||'',status:'active',createdOn:today()},events:[{on:today(),by:'Equipe',action:'sessao-remota-criada',note:'Link individual enviado para a paciente pelo WhatsApp.'}]};
  await ctx.saved('patient-chart-save',{personId:person().id,version:0,kind:'signature-session',data,requestId:uuid()},'Link gerado para a paciente.');
  const link=location.origin+'/assinar.html?t='+token;
  const firstName=String(patientFields().name||'').trim().split(/\s+/)[0]||'';
  const message=purpose==='anamnesis'
   ?'Oi'+(firstName?', '+firstName:'')+'! Aqui é da clínica da Dra. Geane 💛\nAntes do seu atendimento, você preenche sua anamnese neste link? É rápido e ajuda a Dra. a cuidar de você do jeito certo: '+link+'\nSeu código é '+code+'.\nTravou em alguma pergunta? Me chama aqui que eu te ajudo.'
   :'Olá'+(firstName?', '+firstName:'')+'! Aqui é da clínica da Dra. Geane. Preparei seus documentos ('+docs.map(row=>cleanDocTitle(row.data.title)).join(', ')+') para você ler e assinar neste link: '+link+'\nSeu código para concluir é: '+code+'\nQualquer dúvida, me chama por aqui.';
  ctx.setTab('documentos');
  // Não usar window.open depois das gravações assíncronas: o navegador
  // pode bloquear como pop-up e a Geane fica sem saber que o link foi
  // gerado. A janela abaixo deixa o próximo clique visível e direto.
  const whatsappHref=D.whatsappHref(phoneOverride||patientFields().phone,message);
  const intro=phone
   ?'<p><strong>Link pronto.</strong> Toque em <strong>Abrir WhatsApp da paciente</strong> — abre direto na conversa dela, com a mensagem preenchida.</p>'
   :'<p>Telefone inválido ou faltando na ficha. Copie a mensagem e envie pelo WhatsApp, ou corrija o telefone da paciente e gere de novo:</p>';
  if(ctx.modal(purpose==='anamnesis'?'Enviar anamnese no WhatsApp':'Enviar documentos no WhatsApp',`${intro}${field('Mensagem',textarea('waMessage',message,6))}<div class="rel-form-actions">${whatsappHref?`<a class="btn doc-wa-btn" data-doc-cycle-open-wa href="${esc(whatsappHref)}" target="_blank" rel="noopener">Abrir WhatsApp da paciente</a>`:''}<button type="button" class="btn secondary" data-doc-cycle-copy>Copiar mensagem</button></div>`,options.force?{force:true}:undefined)!==false){
   const copyButton=document.querySelector('[data-doc-cycle-copy]');
   if(copyButton)copyButton.onclick=async()=>{try{await navigator.clipboard.writeText(message);ctx.toast('Mensagem copiada.');}catch{const area=document.querySelector('[name="waMessage"]');area?.focus();area?.select();ctx.toast('Selecione e copie a mensagem.');}};
  }
 }
 async function anamnesisWhatsApp(){
  if(whatsappSending)return ctx.toast('Gerando o link, aguarde um instante.');
  whatsappSending=true;
  try{return await anamnesisWhatsAppNow();}finally{whatsappSending=false;}
 }
 async function anamnesisWhatsAppNow(){
  await loadTemplates();
  const rank=template=>/geral/i.test(template.id+' '+template.name)?0:/capilar|tricologia/i.test(template.id+' '+template.name)?1:/pele/i.test(template.id+' '+template.name)?2:/corporal/i.test(template.id+' '+template.name)?3:4;
  const options=[...templateOptions('anamnesis')].sort((a,b)=>rank(a)-rank(b)||String(a.name).localeCompare(String(b.name),'pt-BR'));
  if(!options.length)return ctx.toast('Crie primeiro um modelo de anamnese na aba Modelos.');
  const existing=latestAnamnesis();
  const defaultId=options.find(row=>/geral/i.test(row.id+' '+row.name))?.id||options[0].id;
  const selectedId=existing?.data?.status==='awaiting-fill'&&options.some(row=>row.id===existing.data.templateId)?existing.data.templateId:defaultId;
  const phone=patientFields().phone||'';
  if(ctx.modal('Escolher tipo de anamnese',`<form id="doc-anamnesis-wa-form"><p class="rel-muted">Escolha o tipo antes de gerar o link. Se não for um caso específico, deixe na <strong>geral</strong>.</p>${field('Tipo de anamnese *',`<select name="templateId" required>${options.map(template=>`<option value="${esc(template.id)}" ${template.id===selectedId?'selected':''}>${esc(template.name)}</option>`).join('')}</select>`)}<p class="rel-muted" data-anamnesis-type-description></p>${field('WhatsApp da paciente *',input('phone',phone,'tel','required inputmode="tel" placeholder="(31) 99999-9999"'))}<p class="rel-muted">O botão abre direto na conversa dela, com a mensagem pronta.</p><div class="rel-form-actions"><button class="btn doc-wa-btn">Gerar link e abrir WhatsApp</button></div></form>`)===false)return;
  const form=$('doc-anamnesis-wa-form');
  const describe=()=>{const template=options.find(row=>row.id===form.elements.templateId.value);form.querySelector('[data-anamnesis-type-description]').textContent=template?.description||'';};
  form.elements.templateId.addEventListener('change',describe);describe();
  form.onsubmit=async event=>{
   event.preventDefault();
   const template=options.find(row=>row.id===form.elements.templateId.value);
   const chosenPhone=form.elements.phone.value;
   if(!template)return;
   if(!waPhone(chosenPhone))return ctx.toast('Confira o WhatsApp da paciente: precisa DDD + número.');
   let anamnesis=latestAnamnesis();
   const reuse=anamnesis&&anamnesis.data.status==='awaiting-fill'&&anamnesis.data.templateId===template.id;
   if(!reuse){
    const renewing=Boolean(anamnesis&&['signed','reviewed'].includes(anamnesis.data.status));
    const replacing=Boolean(anamnesis&&anamnesis.data.status==='awaiting-fill');
    const data={category:'anamnesis',title:'Anamnese — '+template.name,templateId:template.id,templateVersion:template.version||null,status:'awaiting-fill',responses:[],alerts:{allergies:[],medications:[],incidents:[],conditions:[],clinical:[]},professionalNotes:'',signatories:[{role:'patient',name:patientFields().name,document:patientFields().cpf,status:'pending'}],signatures:[],modality:null,verificationCode:null,hash:null,body:'Anamnese registrada conforme o modelo '+template.name+'.',clauses:[],versionHistory:anamnesis?[...(anamnesis.data.versionHistory||[]),{version:(anamnesis.data.versionHistory||[]).length+1,on:today(),by:'Equipe',note:renewing?'Nova anamnese do ciclo anual; a anterior assinada foi preservada.':replacing?'Tipo de anamnese trocado antes do preenchimento para '+template.name+'.':'Anamnese reenviada para preenchimento.'}]:[],audit:[...(renewing?[]:anamnesis?.data?.audit||[]),{on:today(),by:'Equipe',action:'anamnesis-link',note:'Anamnese ('+template.name+') enviada para a paciente preencher pelo WhatsApp.'}]};
    const id=renewing||!anamnesis?uuid():anamnesis.id;
    await ctx.saved('patient-chart-save',{personId:person().id,id,version:renewing||!anamnesis?0:anamnesis.version,kind:'patient-document',data,requestId:uuid()});
    anamnesis={id,data};
   }
   await sendWhatsAppSessionNow([anamnesis],'anamnesis',chosenPhone);
  };
 }
 function conferModal(){
  const docs=cycleDocuments();
  if(!docs.length)return ctx.toast('Nenhum documento gerado ainda. Use "Gerar documentos da contratação".');
  if(ctx.modal('Conferir documentos',`<p class="rel-muted">Confira se está tudo certo antes de enviar para a paciente assinar. Documento assinado não muda — correção gera nova versão ou termo aditivo.</p>${docs.map(row=>`<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(cleanDocTitle(row.data.title))}</h4><p>${esc(D.documentCategoryLabel(row.data.category))}${row.data.contractId?' · da contratação':''}</p></div><div class="chart-record-actions">${docStatusChip(row)}</div></header>${row.data.category==='contract'?previewFieldsHtml(row.data):''}${missingFieldsNote(row)}${divergencesNote(row)}<div class="chart-row-actions"><button type="button" class="btn secondary" data-doc-view-doc="${esc(row.id)}">Abrir e conferir</button>${['draft','awaiting-review'].includes(row.data.status)?`<button type="button" class="rel-link" data-doc-edit="${esc(row.id)}">Editar rascunho</button>`:''}${row.data.status==='awaiting-review'?`<button type="button" class="rel-link" data-doc-review="${esc(row.id)}">${row.data.category==='contract'?'Conferir contrato inteiro e aprovar':isManualDoc(row.data)?'Conferir inteiro e aprovar':'Aprovar prévia'}</button>`:''}${(row.data.category==='contract'||isManualDoc(row.data))&&['awaiting-signature','sent'].includes(row.data.status)&&!(row.data.signatures||[]).length?`<button type="button" class="rel-link" data-doc-edit-resend="${esc(row.id)}">Editar e reenviar</button>`:''}${row.data.category==='image-authorization'&&row.data.status!=='signed'?'<button type="button" class="rel-link" data-doc-auth-edit>Destinos do termo</button>':''}</div></article>`).join('')}`)===false)return;
 }
 function cycleStep(number,title,stateHtml,actionsHtml,bodyHtml){
  return `<article class="doc-cycle-step"><header><span class="doc-cycle-num" aria-hidden="true">${number}</span><div><h4>${title}</h4>${stateHtml}</div></header>${bodyHtml||''}<div class="chart-row-actions doc-cycle-actions">${actionsHtml}</div></article>`;
 }
 function cycleEasySection(){
  const cycle=cycleStatus();
  const anamnesis=latestAnamnesis();
  const docs=cycleDocuments(),unsigned=unsignedCycleDocuments(),profPending=professionalPending();
  const controls=(ctx.contractControls?.()||[]);
  const anamnesisState={current:'<p><strong>Assinada e vigente</strong>'+(cycle.anamnesis.signedOn?' · '+fmt(cycle.anamnesis.signedOn)+' · válida até '+fmt(cycle.anamnesis.expiresOn):'')+'</p>',expiring:'<p><strong>Vencendo</strong> · válida até '+fmt(cycle.anamnesis.expiresOn)+' — renove no retorno.</p>',expired:'<p><strong>Vencida</strong> · assinada em '+fmt(cycle.anamnesis.signedOn)+' — precisa de anamnese nova.</p>',unsigned:'<p><strong>Preenchida, aguardando assinatura</strong> da paciente.</p>',missing:'<p><strong>Sem anamnese assinada</strong> do ciclo anual.</p>','awaiting-fill':'<p><strong>Enviada para preencher</strong> — aguardando a paciente responder pelo link.</p>'}[cycle.anamnesis.state]||'';
  const anamnesisActions=[
   button(anamnesis?'Fazer anamnese':'Fazer anamnese','data-doc-anamnesis-fill',true),
   ...(cycle.anamnesis.state==='unsigned'&&anamnesis?[`<button type="button" class="btn doc-wa-btn" data-doc-remote="${esc(anamnesis.id)}">Reenviar no WhatsApp</button>`]:[`<button type="button" class="btn doc-wa-btn" data-doc-cycle-anamnesis-wa>${anamnesis?.data?.status==='awaiting-fill'?'Reenviar no WhatsApp':'Enviar anamnese no WhatsApp'}</button>`]),
   ...(cycle.anamnesis.state==='unsigned'&&anamnesis?[`<button type="button" class="btn secondary" data-doc-sign="${esc(anamnesis.id)}">Assinar presencial</button>`]:[]),
  ].join('');
  const docsState=docs.length
   ?'<ul class="fin-list doc-cycle-list">'+docs.map(row=>`<li><strong class="doc-cycle-doc">${esc(cleanDocTitle(row.data.title))}</strong><span class="doc-cycle-status">${docStatusChip(row)}</span></li>`).join('')+'</ul>'
   :'<p>'+(controls.length?'Contratação lançada — gere o contrato, o(s) TCLE(s) e o termo de imagem de uma vez.':'Ao lançar a contratação, o contrato, o(s) TCLE(s) e o termo de imagem são gerados automaticamente aqui.')+'</p>';
  const docsActions=[
   button('Gerar documentos da contratação','data-doc-cycle-generate',!docs.length),
   ...(docs.length?[button('Conferir documentos','data-doc-cycle-confer')]:[]),
  ].join('');
  const signState=unsigned.length
   ?'<p><strong>'+unsigned.length+' documento(s) aguardando a assinatura</strong> da paciente.</p>'
   :docs.length?'<p><strong>Tudo assinado pela paciente.</strong></p>':'<p>Gere os documentos no passo 2 para enviar.</p>';
  const signActions=[
   ...(unsigned.length?['<button type="button" class="btn doc-wa-btn" data-doc-cycle-send-wa>Enviar para assinar no WhatsApp</button>']:[]),
   ...unsigned.map(row=>`<button type="button" class="btn secondary" data-doc-sign="${esc(row.id)}">Assinar presencial · ${esc(cleanDocTitle(row.data.title))}</button>`),
   ...profPending.map(row=>`<button type="button" class="btn primary" data-doc-cycle-sign-professional="${esc(row.id)}">Assinar como profissional · ${esc(cleanDocTitle(row.data.title))}</button>`),
  ].join('');
  return section('Ciclo de documentos','',
   '<p class="rel-muted">O caminho fácil, numa tela só: anamnese, documentos da contratação gerados automaticamente, conferência e assinatura — presencial ou pelo WhatsApp da paciente.</p>'
   +cycleStep(1,'Anamnese',anamnesisState,anamnesisActions)
   +cycleStep(2,'Contrato, TCLE e termo de imagem',docsState,docsActions)
   +cycleStep(3,'Assinatura da paciente',signState,signActions)
   +((cycle.historicalNotes||[]).map(note=>`<p class="migrated-cycle-note" role="status"><strong>${esc(note.target==='anamnesis'?'Anamnese':('Termo — '+procLabel(note.target)))}:</strong> ${esc(note.note)}</p>`).join('')));
 }
 function overviewView(){
  const docs=documents(),pending=pendingItems();
  const faltaGerar=pending.filter(item=>!item.documentId&&!/Outro procedimento/.test(item.label));
  const faltaAssinar=docs.filter(row=>['awaiting-signature','partially-signed'].includes(row.data.status)||(row.data.category==='anamnesis'&&['filled','reviewed','awaiting-fill'].includes(row.data.status)));
  const pendingLine=item=>`<li><strong>${esc(cleanDocTitle(item.label))}</strong>${item.detail?' · '+esc(item.detail):''}</li>`;
  const notes=ctx.entries('fiscal-note');
  return docNav('overview')
  +section('Visão geral',`<div class="chart-row-actions">${button('Gerar novo documento','data-doc-new',true)}${button('Preparar documentos','data-doc-prepare')}</div>`,
   `<p class="rel-muted">Só o que falta, sem rodeio. Contrato é novo a cada serviço contratado; termo tem validade de 1 ano depois de assinado.</p>
   <div class="doc-overview-grid">
    <div><h4>Falta gerar (${faltaGerar.length})</h4>${faltaGerar.length?`<ul class="fin-list">${faltaGerar.map(pendingLine).join('')}</ul>`:empty('Nada faltando gerar.')}</div>
    <div><h4>Falta assinar (${faltaAssinar.length})</h4>${faltaAssinar.length?`<ul class="fin-list">${faltaAssinar.map(row=>`<li><strong>${esc(cleanDocTitle(row.data.title))}</strong> · ${esc(D.documentDisplayStatusLabel(row.data))} <button type="button" class="rel-link" data-doc-view-doc="${esc(row.id)}">Abrir</button></li>`).join('')}</ul>`:empty('Nada aguardando assinatura.')}</div>
   </div>
   <div class="chart-row-actions">${duplicateArchiveCount()?button('Arquivar duplicados ('+duplicateArchiveCount()+')','data-doc-archive-duplicates',true):''}${deletableDocuments().length?button('Excluir definitivamente sem assinatura ('+deletableDocuments().length+')','data-doc-delete-unsigned'):''}</div>`)
  +cycleEasySection()
  +migratedDocumentsSection()
  +(notes.length?section('Notas fiscais registradas','',notes.map(row=>{const d=row.data;return `<article class="chart-plan"><header class="chart-record-header"><div><h4>Nota ${esc(d.number)} · ${money(d.amount)}</h4><p>Emitida em ${fmt(d.issuedOn)} · ${esc(d.issuer)} → ${esc(d.taker)}</p></div>${status(d.status==='emitida'?'completed':'pending',d.status)}</header></article>`;}).join('')):'')
  +section('Arquivos anexados',button('Adicionar arquivo','data-chart-document',true),regularAttachments().length?regularAttachments().map(row=>`<article class="chart-document"><header class="chart-record-header"><div><strong>${esc(row.data.title||row.data.filename)}</strong><p>${esc(row.data.filename)} · ${esc(row.data.mime)}</p></div><div class="chart-record-actions"><button type="button" class="rel-link" data-chart-document-download="${esc(row.id)}">Baixar</button><button type="button" class="rel-link chart-danger" data-chart-archive="${esc(row.id)}">Excluir documento</button></div></header></article>`).join(''):empty('Nenhum arquivo anexado.'));
 }
 function anamnesisView(){
  const anamnesis=latestAnamnesis();
  const alerts=anamnesisAlerts();
  const alertLine=(label,items)=>`<p><strong>${esc(label)}:</strong> ${items.length?esc(items.join('; ')):'Nenhum registro'}</p>`;
  const history=documents().filter(row=>row.data.category==='anamnesis').sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));
  const cycle=cycleStatus();
  return docNav('anamnesis')+docBack()
  +section('Anamnese',anamnesis?`<div class="chart-row-actions">${button('Atualizar anamnese','data-doc-anamnesis-fill',true)}${anamnesis.data.status==='filled'?button('Confirmar revisão','data-doc-anamnesis-review',true):''}${cycle.anamnesis.state==='unsigned'?`<button type="button" class="btn doc-wa-btn" data-doc-remote="${esc(anamnesis.id)}">Reenviar no WhatsApp</button><button type="button" class="btn primary" data-doc-sign="${esc(anamnesis.id)}">Assinar anamnese</button>`:anamnesis.data.status==='awaiting-fill'?'<button type="button" class="btn doc-wa-btn" data-doc-cycle-anamnesis-wa>Reenviar no WhatsApp</button>':''}</div>`:button('Iniciar anamnese','data-doc-anamnesis-fill',true),
   anamnesis?`<p class="rel-muted">Ciclo anual: <strong>${esc(cycleStateLabel(cycle.anamnesis.state))}</strong>${cycle.anamnesis.signedOn?` · assinada em ${fmt(cycle.anamnesis.signedOn)} · válida até ${fmt(cycle.anamnesis.expiresOn)}`:' · ainda não assinada'} · Última atualização: ${alerts.updatedOn?fmt(alerts.updatedOn):'a conferir'}${anamnesis.data.reviewedBy?` · Revisada por ${esc(anamnesis.data.reviewedBy)} em ${fmt(anamnesis.data.reviewedOn||'')}`:''} · Modelo v${esc(anamnesis.data.templateVersion||'—')}</p>
   ${(alerts.clinical||[]).map(alert=>`<p class="doc-clinical-alert${alert.severity==='contra'?' doc-clinical-alert-contra':''}" role="alert">${alert.severity==='contra'?'⛔':'⚠'} ${esc(alert.label)}</p>`).join('')}
   <div class="ficha-alert-grid"><div class="ficha-alert-col"><span>Alergias</span><strong>${alerts.allergies.length?esc(alerts.allergies.join('; ')):'Nenhuma alergia registrada'}</strong></div><div class="ficha-alert-col"><span>Medicamentos em uso</span><strong>${alerts.medications.length?esc(alerts.medications.join('; ')):'Nenhum medicamento registrado'}</strong></div><div class="ficha-alert-col"><span>Intercorrências</span><strong>${alerts.incidents.length?esc(alerts.incidents.join('; ')):'Nenhuma intercorrência'}</strong></div><div class="ficha-alert-col"><span>Condições de atenção</span><strong>${alerts.conditions.length?esc(alerts.conditions.join('; ')):'Nenhuma condição registrada'}</strong></div></div>
   <p class="ficha-alert-note">Alertas ⛔ são contraindicações para o procedimento indicado; ⚠ pede cautela. Nada bloqueia o atendimento automaticamente — a decisão clínica é da profissional.</p>
   <p>${alertLine('Alergias',alerts.allergies)}${alertLine('Medicamentos em uso',alerts.medications)}${alertLine('Intercorrências anteriores',alerts.incidents)}${alertLine('Condições de atenção',alerts.conditions)}</p>
   ${anamnesis.data.professionalNotes?`<p><strong>Complementação profissional:</strong> ${esc(anamnesis.data.professionalNotes)}</p>`:''}
   ${cardDetails('Respostas registradas',`<ol class="doc-answers">${(anamnesis.data.responses||[]).map(response=>`<li><strong>${esc(response.question)}</strong><br>${esc(Array.isArray(response.answer)?response.answer.join(', '):String(response.answer??''))}</li>`).join('')}</ol>`)}
   ${cardDetails('Versões anteriores',history.slice(1).map(row=>`<p>Versão de ${row.created_at?fmt(String(row.created_at).slice(0,10)):'data a conferir'} · ${(row.data.versionHistory||[]).length} registro(s) de alteração.</p>`).join('')||'<p>Primeira versão registrada.</p>')}`
   :empty('Nenhuma anamnese registrada. A anamnese pode ser preenchida presencialmente no dispositivo da clínica ou por link seguro antes da consulta. As respostas originais são preservadas e a atualização é parcial, com histórico.'))
  +section('Todas as fichas de anamnese','',history.length?docList(history):empty('Nenhuma ficha de anamnese ainda.'))
  +section('Como funciona','',`<p class="rel-muted">A paciente responde o modelo de anamnese; a profissional confere na avaliação, registra complementações e confirma a revisão. As informações relevantes alimentam os alertas clínicos do Prontuário e da Visão geral, com origem e data da última atualização.</p>`);
 }
 function templatesView(){
  const rows=templates||[];
  return docNav('templates')+docBack()
  +section('Biblioteca de modelos',button('Novo modelo','data-doc-template-new',true),
   templatesError?`<p class="rel-notice error">${esc(templatesError)}</p>`:
   templatesLoading?'<p class="rel-muted">Carregando modelos…</p>':
   `<p class="rel-muted">Modelos personalizáveis da clínica, editáveis sem a desenvolvedora. Alterar um modelo nunca muda um documento já emitido ou assinado — o documento emitido guarda a versão do modelo e o corpo congelado.</p>
   ${rows.length?rows.map(row=>`<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(row.name)}</h4><p>${esc(D.documentCategoryLabel(row.category))} · versão ${esc(row.version||1)}${row.active===false?' · Inativo':''}${row.category==='anamnesis'?` · ${(row.questions||[]).length} perguntas`:''}${row.category==='consent'&&row.procedureKeys?.length?` · ${(row.procedureKeys||[]).map(procLabel).join(', ')}`:''}</p></div><div class="chart-record-actions">${D.isManualFieldsTemplate&&D.isManualFieldsTemplate(row)?button('Gerar para esta paciente',`data-doc-template-generate="${esc(row.id)}"`,true):''}${button('Pré-visualizar',`data-doc-template-preview="${esc(row.id)}"`)}${button('Editar',`data-doc-template-edit="${esc(row.id)}`)}${button('Duplicar',`data-doc-template-duplicate="${esc(row.id)}"`)}${row.active!==false?`<button type="button" class="rel-link chart-danger" data-doc-template-archive="${esc(row.id)}">Arquivar</button>`:`<button type="button" class="rel-link" data-doc-template-restore="${esc(row.id)}">Reativar</button>`}</div></header>${row.description?`<p>${esc(row.description)}</p>`:''}<p class="rel-muted">${esc(String(row.body||'').slice(0,220))}${String(row.body||'').length>220?'…':''}</p></article>`).join(''):empty('Nenhum modelo cadastrado. Crie o primeiro modelo — contrato, termo de consentimento, anamnese ou orientação — e use-o para gerar documentos sem redigitar.')}`);
 }
 function authorizationsView(){
  const auth=latestAuthorization();
  const st=D.imageAuthorizationStatus({authorizations:authorizations(),documents:documents(),today:today()});
  const doc=st.document;
  const purposeRow=([id,label])=>{const state=id==='clinical'?'granted':(st.purposes?.[id]||'pending');return `<li><strong>${esc(label)}</strong> · ${id==='clinical'?'Obrigatório — autorizado (prontuário, sem divulgação)':state==='granted'?'Sim — autorizada':state==='refused'?'Não — não autorizada':'Sem resposta — não autorizada'}</li>`;};
  const stateLine={
   none:'<strong>Sem termo de uso de imagem.</strong> Gere o documento e colha a assinatura da paciente: acompanhamento clínico é obrigatório e divulgação ela responde Sim ou Não.',
   'registered-unsigned':'<strong>Finalidades registradas, mas sem documento assinado.</strong> A autorização só vale com o termo assinado — gere o termo abaixo.',
   'pending-signature':'<strong>Termo gerado, aguardando assinatura.</strong> Nada está autorizado até a paciente assinar.',
   active:`<strong>Termo assinado${st.signedOn?' em '+fmt(st.signedOn):''}</strong> · prazo ${esc(st.termLabel||'')}${st.expiresOn?' · válido até '+fmt(st.expiresOn):' · até revogação'}.`,
   refused:`<strong>Termo assinado${st.signedOn?' em '+fmt(st.signedOn):''} sem divulgação autorizada.</strong> Não usar a imagem para divulgação; o acompanhamento clínico segue no prontuário.`,
   expired:`<strong>Termo vencido</strong> · assinado em ${fmt(st.signedOn)} · válido até ${fmt(st.expiresOn)}. Novos usos dependem de nova autorização.`,
   revoked:`<strong>Autorização revogada${st.revokedOn?' em '+fmt(st.revokedOn):''}</strong>${st.revokedReason?' — '+esc(st.revokedReason):''}. A revogação vale para usos futuros; o material já publicado de boa-fé não é apagado automaticamente.`,
  }[st.state]||'';
  const actions=[];
  actions.push(button(doc&&st.state!=='pending-signature'?'Gerar novo termo de uso de imagem':'Gerar termo de uso de imagem','data-doc-auth-edit',true));
  if(doc)actions.push(`<button type="button" class="btn secondary" data-doc-view-doc="${esc(doc.id)}">Ver termo</button>`);
  if(doc&&st.state==='pending-signature'){
   actions.push(`<button type="button" class="btn primary" data-doc-sign="${esc(doc.id)}">Assinar presencial</button>`);
   actions.push(`<button type="button" class="btn secondary" data-doc-remote="${esc(doc.id)}">Enviar no WhatsApp da paciente</button>`);
   actions.push(`<button type="button" class="rel-link" data-doc-print="${esc(doc.id)}">Imprimir</button>`);
  }
  if(doc&&doc.data.status==='signed')actions.push(`<button type="button" class="rel-link" data-doc-print="${esc(doc.id)}">Imprimir termo assinado</button>`);
  if(auth&&!auth.data.revokedOn&&['active','refused','expired'].includes(st.state))actions.push('<button type="button" class="btn secondary" data-doc-auth-revoke>Revogar autorização</button>');
  return docNav('contracts')+docBack()
  +section('Termo de uso de imagem',`<div class="chart-row-actions">${actions.join('')}</div>`,
   `<p role="status">${stateLine}</p>
   ${st.state!=='none'?`<ul class="fin-list">${D.IMAGE_PURPOSES.map(purposeRow).join('')}</ul>`:''}
   ${st.notes?`<p>${esc(st.notes)}</p>`:''}
   <p class="rel-muted">O registro e acompanhamento clínico é obrigatório, como respaldo clínico, e fica restrito ao prontuário, sem divulgação. Divulgação é opcional, como pergunta de Sim ou Não por destino: destino respondido Não não está autorizado, e responder Não nunca impede o atendimento. Antes de publicar qualquer imagem, confira os Sim acima.</p>`)
  +(authorizations().length>1?section('Histórico de autorizações','',authorizations().slice(1).map(row=>`<p>Versão de ${row.created_at?fmt(String(row.created_at).slice(0,10)):'data a conferir'}${row.data.revokedOn?` · revogada em ${fmt(row.data.revokedOn)}`:''}.</p>`).join('')):'');
 }
 function contractsView(){
  const rows=documents().filter(row=>row.data.category==='contract'&&!['cancelled','superseded','archived'].includes(row.data.status)).sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));
  return authorizationsView()
  +section('Contratos',`<div class="chart-row-actions">${button('Gerar contrato novo','data-doc-contract-new',true)}</div>`,
   `<p class="rel-muted">Um contrato novo a cada serviço contratado. Aqui você vê se cada um já foi assinado ou ainda falta assinar.</p>${rows.length?docList(rows):empty('Nenhum contrato gerado ainda para esta paciente.')}`);
 }
 function termsView(){
  const rows=documents().filter(row=>['consent','addendum'].includes(row.data.category)&&!['cancelled','superseded','archived'].includes(row.data.status)).sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));
  const cycle=cycleStatus();
  return docNav('terms')+docBack()
  +section('Termos da paciente',`<div class="chart-row-actions">${button('Gerar termo — escolher qual','data-doc-new-consent',true)}</div>`,
   `<p class="rel-muted">Termo vale por 1 ano depois de assinado. Vencido ou vencendo pede termo novo.</p>
   ${cycle.consents.length?`<ul class="fin-list">${cycle.consents.filter(row=>row.procedureKey!=='other').map(row=>`<li><strong>Termo — ${esc(procLabel(row.procedureKey))}</strong> · ${esc(cycleStateLabel(row.state))}${row.signedOn?' · assinado em '+fmt(row.signedOn)+' · válido até '+fmt(row.expiresOn):''}${row.state==='expiring'?' · faltam '+row.daysLeft+' dia(s)':''}</li>`).join('')}</ul>`:''}
   ${rows.length?docList(rows):empty('Nenhum termo gerado ainda. Toque em Gerar termo e escolha qual.')}`);
 }
 function postView(){
  const rows=documents().filter(row=>row.data.category==='post-guidance'&&!['cancelled','superseded','archived'].includes(row.data.status)).sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));
  return docNav('post')+docBack()
  +section('Recomendações pós-procedimento',`<div class="chart-row-actions">${button('Gerar recomendação — escolher modelo','data-doc-post-new',true)}</div>`,
   rows.length?docList(rows):empty('Nenhuma recomendação pós-procedimento gerada ainda. Toque em Gerar recomendação e escolha o modelo do procedimento.'));
 }
 function signaturesView(){
  const openSessions=sessions().filter(row=>row.data.status==='open');
  const signedDocs=documents().filter(row=>row.data.status==='signed');
  const pendingDocs=documents().filter(row=>D.DOCUMENT_SIGNABLE_STATUSES.includes(row.data.status)||row.data.status==='awaiting-signature'||row.data.status==='partially-signed');
  return docNav('signatures')+docBack()
  +section('EstetikSign — assinatura eletrônica',`<div class="chart-row-actions">${button('Nova sessão de assinatura','data-doc-session-new',true)}${button('Verificar autenticidade','data-doc-verify',true)}</div>`,
   `<p class="rel-muted">Assinatura eletrônica própria do EstetikHub, sem depender de plataforma externa. Presencial no dispositivo da clínica — sem exigir telefone ou e-mail pessoal da paciente — ou remota por link seguro com código de uso único. Abrir o link não é assinar. O EstetikSign não é certificado ICP-Brasil e não é apresentado como assinatura qualificada.</p>`)
  +section('Documentos aguardando assinatura','',pendingDocs.length?`<div class="doc-pending-list">${pendingDocs.map(row=>`<article class="doc-pending-row"><div class="doc-pending-info"><h4>${esc(cleanDocTitle(row.data.title))}</h4><p>${esc(D.documentCategoryLabel(row.data.category))}</p></div><div class="doc-pending-actions"><button type="button" class="btn primary" data-doc-sign="${esc(row.id)}">Assinar presencial</button><button type="button" class="btn doc-wa-btn" data-doc-remote="${esc(row.id)}">${row.data.category==='anamnesis'?'Reenviar no WhatsApp':'Enviar no WhatsApp'}</button><button type="button" class="btn secondary" data-doc-view-doc="${esc(row.id)}">Ver documento</button></div><div class="doc-pending-status">${docStatusChip(row)}</div></article>`).join('')}</div>`:empty('Nenhum documento aguardando assinatura.'))
  +section('Sessões de assinatura','',openSessions.length?`<div class="doc-pending-list">${openSessions.map(row=>{const d=row.data;return `<article class="doc-pending-row"><div class="doc-pending-info"><h4>${esc(cleanDocTitle(d.title))}</h4><p>${d.mode==='presential'?'Presencial':'Remota'} · ${esc(d.signatory?.name||'')} · ${d.documentIds.length} documento(s)${d.remoteLink?.status==='active'?' · Link ativo até '+fmt(d.remoteLink.expiresOn):''}</p></div><div class="doc-pending-actions"><button type="button" class="btn secondary" data-doc-session-open="${esc(row.id)}">Abrir sessão</button></div><div class="doc-pending-status">${status(d.status==='open'?'in_progress':'completed',d.status==='open'?'Aberta':'Concluída')}</div></article>`;}).join('')}</div>`:empty('Nenhuma sessão aberta. Uma sessão reúne vários documentos — anamnese, contrato, termos e autorização — numa só assinatura, cada um com aceite e evidências próprios.'))
  +section('Documentos assinados','',signedDocs.length?`<div class="doc-pending-list">${signedDocs.map(row=>`<article class="doc-pending-row"><div class="doc-pending-info"><h4>${esc(cleanDocTitle(row.data.title))}</h4><p>Assinado em ${row.data.signatures?.at(-1)?.signedOn?fmt(row.data.signatures.at(-1).signedOn):'data a conferir'}${row.data.signatures?.at(-1)?.modality?' · '+esc(D.signatureModalityLabel(row.data.signatures.at(-1).modality)):''} · Código: <strong>${esc(row.data.verificationCode||'—')}</strong></p></div><div class="doc-pending-actions"><button type="button" class="btn secondary" data-doc-evidence="${esc(row.id)}">Relatório de evidências</button><button type="button" class="btn secondary" data-doc-print="${esc(row.id)}">Imprimir</button></div><div class="doc-pending-status">${docStatusChip(row)}</div></article>`).join('')}</div>`:empty('Nenhum documento assinado ainda.'));
 }

 function printDocument(row){
  const d=row.data;
  const frame=document.createElement('iframe');
  frame.id='doc-print-frame';frame.title='Impressão do documento';frame.style.cssText='position:fixed;left:-10000px;width:800px;height:1000px;border:0';
  document.body.append(frame);
  const doc=frame.contentDocument;
  doc.open();
  doc.write(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${esc(cleanDocTitle(d.title))}</title><link rel="stylesheet" href="/patient-chart.css"><body class="chart-print-body"><h1>Clínica Geane · EstetikHub</h1><h2>${esc(cleanDocTitle(d.title))}</h2><p>Paciente: ${esc(person()?.name||'')}</p><p>Categoria: ${esc(D.documentCategoryLabel(d.category))} · Situação: ${esc(D.documentStatusLabel(d.status))}</p><div class="doc-print-body">${esc(d.body||'')}</div>${(d.clauses||[]).filter(clause=>clause.included).map(clause=>`<h3>${esc(clause.title)}</h3><p>${esc(clause.text)}</p>`).join('')}${(d.signatures||[]).length?`<h3>Assinaturas</h3>${d.signatures.map(signature=>`<p>${esc(signature.name)} · ${esc(D.signatureModalityLabel(signature.modality))} · ${fmt(signature.signedOn)}${signature.selfieData?' · selfie registrada ao assinar':''}</p>${signature.signatureData?`<img class="doc-signature-proof" src="${signature.signatureData}" alt="Assinatura de ${esc(signature.name)}">`:''}${signature.selfieData?`<img class="doc-selfie-proof" src="${signature.selfieData}" alt="Selfie de ${esc(signature.name)} ao assinar">`:''}`).join('')}`:''}${d.verificationCode?`<p>Código de verificação EstetikSign: <strong>${esc(d.verificationCode)}</strong></p>`:''}${d.hash?`<p>Hash SHA-256: ${esc(d.hash)}</p>`:''}<p>Documento gerado pelo EstetikHub. A versão assinada é a preservada no sistema.</p></body></html>`);
  doc.close();frame.contentWindow.focus();setTimeout(()=>frame.contentWindow.print(),100);
 }
 function viewDocumentModal(row){
  const d=row.data;
  if(ctx.modal('Ver documento',`<div class="doc-view"><p><strong>${esc(D.documentCategoryLabel(d.category))}</strong> · ${docStatusChip(row)}</p><div class="doc-body">${esc(d.body||'Sem texto registrado.')}</div>${(d.clauses||[]).length?`<h4>Cláusulas</h4><ul>${d.clauses.map(clause=>`<li><strong>${esc(clause.title)}</strong> — ${clause.included?'incluída':'não incluída'}<br>${esc(clause.text)}</li>`).join('')}</ul>`:''}${d.fields&&Object.keys(d.fields).length?`<h4>Campos</h4><dl>${Object.entries(d.fields).map(([key,value])=>`<div><dt>${esc(fieldLabel(d,key))}</dt><dd>${esc(String(value)||'—')}</dd></div>`).join('')}</dl>`:''}<h4>Signatários</h4><ul>${(d.signatories||[]).map(signatory=>`<li>${esc(signatory.name||'A definir')} · ${esc(D.signatoryRoleLabel(signatory.role))} · ${signatory.status==='signed'?'assinou':'pendente'}</li>`).join('')}</ul>${(d.signatures||[]).length?`<h4>Assinaturas registradas</h4><ul>${d.signatures.map(signature=>`<li>${esc(signature.name)} · ${esc(D.signatureModalityLabel(signature.modality))} · ${fmt(signature.signedOn)} · ${esc(signature.professional||'')}</li>`).join('')}</ul>`:''}${missingFieldsNote(row)}${divergencesNote(row)}</div>`)===false)return;
 }
 function editDocumentModal(row){
  const d=D.refreshLegacyContract?D.refreshLegacyContract(row.data):row.data;
  if(!['draft','awaiting-review'].includes(d.status))return ctx.toast('Documentos assinados ou em assinatura só mudam por nova versão ou termo aditivo.');
  if(ctx.modal('Editar rascunho',`<form id="doc-edit-form">${field('Título *',input('title',d.title,'text','required maxlength="240"'))}${field('Validade das sessões',input('executionDeadline',d.executionDeadline||'','date'))}${d.category==='contract'||isManualDoc(d)?editableFieldsHtml(d):''}${field(d.category==='contract'?'Texto integral do contrato *':isManualDoc(d)?'Texto integral do documento *':'Texto do documento *',textarea('body',d.body||'',18))}${(d.clauses||[]).map((clause,index)=>`<label class="finance-check"><input type="checkbox" name="clause-${index}" ${clause.included?'checked':''}> Incluir cláusula: ${esc(clause.title)}</label>`).join('')}${field('Observações internas (não vão no documento)',textarea('notes',d.notes||'',2))}<div class="rel-form-actions"><button class="btn primary">Salvar rascunho</button></div></form>`)===false)return;
  const form=$('doc-edit-form');
  form.onsubmit=event=>{event.preventDefault();
   const clauses=(d.clauses||[]).map((clause,index)=>({...clause,included:form.elements['clause-'+index]?.checked===true}));
   const edited=d.category==='contract'||isManualDoc(d)?readEditedFields(form,d):{fields:d.fields,body:form.elements.body.value,clauses};
   const body=edited.body;
   const data={...d,title:form.elements.title.value.trim(),executionDeadline:form.elements.executionDeadline.value||null,fields:edited.fields,body,clauses:edited.clauses.map((clause,index)=>({...clause,included:clauses[index]?.included})),notes:form.elements.notes.value,missingFields:missingAfterEdit(d,edited.fields),audit:[...(d.audit||[]),{on:today(),by:'Equipe',action:'edicao-rascunho',note:'Rascunho editado antes da emissão definitiva.'}]};
   ctx.submit(form,'patient-chart-save',ctx.request(row,'patient-document',data),'Rascunho salvo.');};
 }
 function reviewDocumentModal(row,{resend=false}={}){
  const d=D.refreshLegacyContract?D.refreshLegacyContract(row.data):row.data;
  const isContract=d.category==='contract',noun=docNoun(d),nounTitle=noun[0].toUpperCase()+noun.slice(1);
  if(resend&&((d.signatures||[]).length||['signed','partially-signed'].includes(d.status)))return ctx.toast(nounTitle+' já assinado não muda. Correção só por novo documento ou termo aditivo.');
  const missing=(d.missingFields||[]).filter(key=>!String(d.fields?.[key]||'').trim()).map(key=>fieldLabel(d,key));
  const title=resend?'Editar e reenviar '+noun:isContract?'Conferir contrato inteiro antes de enviar':'Conferir '+noun+' inteiro antes de enviar';
  const intro=resend
   ?'Corrija o que a cliente apontou, confira o '+noun+' inteiro e aprove: nasce uma nova versão, o link anterior é invalidado e você reenvia no WhatsApp da paciente. O histórico fica preservado.'
   :isContract
    ?'Confira o contrato inteiro — quadro-resumo, campos que você escreve e todas as cláusulas — antes de aprovar. Só depois de aprovar ele pode ir para a paciente assinar.'
    :'Confira o '+noun+' inteiro — campos que você preenche no topo, dados da ficha e da clínica e o texto integral — antes de aprovar. Só depois de aprovar ele pode ir para a paciente assinar.';
  const version=d.contractVersion||d.documentVersion;
  if(ctx.modal(title,`<form id="doc-review-form"><p><strong>${esc(cleanDocTitle(d.title))}</strong>${version?` · versão ${esc(version)}`:''}</p><p class="rel-muted">${intro}</p>${editableFieldsHtml(d)}${field('Texto integral do '+noun+' (editável)',textarea('body',d.body||'',18))}<p class="rel-muted">${isContract?'As linhas do quadro-resumo seguem os campos acima; o restante do texto é o que estiver escrito aqui.':'Os campos acima entram no texto nas linhas correspondentes; o restante do texto é o que estiver escrito aqui.'}</p>${missing.length?`<p class="chart-record-review" role="status">Campos vazios a conferir (sem fonte no sistema): ${missing.map(esc).join(', ')}.</p>`:`<p class="rel-muted">Todos os campos dinâmicos foram preenchidos.</p>`}${divergencesNote(row)}${field('Observações internas (não vão no '+noun+')',textarea('notes',d.notes||'',3))}<div class="rel-form-actions"><button class="btn primary">${resend?'Salvar nova versão, aprovar e reenviar':'Aprovar e liberar para enviar'}</button></div></form>`)===false)return;
  const form=$('doc-review-form');
  form.onsubmit=async event=>{event.preventDefault();
   const edited=readEditedFields(form,d);
   const body=edited.body;
   const data={...d,fields:edited.fields,body,clauses:edited.clauses,...(isContract?{partial:{isPartial:!!d.partial?.isPartial,notContracted:d.partial?.notContracted||[],clause:null,motive:null}}:{}),status:'awaiting-signature',previewApprovedOn:today(),previewApprovedBy:CLINIC_DEFAULTS.professionalName,reviewedOn:today(),reviewedBy:CLINIC_DEFAULTS.professionalName,notes:form.elements.notes.value,missingFields:missingAfterEdit(d,edited.fields),audit:[...(d.audit||[]),{on:today(),by:'Equipe',action:resend?'editar-e-reenviar':'previa-aprovada',note:resend?nounTitle+' corrigido antes da assinatura, conferido inteiro e aprovado para reenviar em nova versão.':nounTitle+' conferido inteiro e aprovado; liberado para enviar à paciente.'}]};
   if(!resend){ctx.submit(form,'patient-chart-save',ctx.request(row,'patient-document',data),nounTitle+' aprovado. Agora pode enviar para a paciente assinar.');return;}
   // Salvar uma vez só: a nova versão já nasce aprovada e a tela troca
   // direto para o WhatsApp — sem deixar o formulário velho aberto
   // para um segundo salvar cair no conflito de versão.
   if(form.dataset.saving)return;
   form.dataset.saving='1';
   const submitButton=form.querySelector('.rel-form-actions .btn.primary');
   if(submitButton)submitButton.disabled=true;
   try{
    const result=await ctx.saved('patient-document-edit-resend',{personId:person().id,documentId:row.id,documentVersion:row.version,data,requestId:uuid()},'Nova versão do '+noun+' salva e aprovada. Link anterior invalidado.');
    const newId=result?.result?.id;
    ctx.setTab('documentos');
    if(newId)await sendWhatsAppSession([{id:newId,data:{...data,...(isContract?{contractVersion:(d.contractVersion||1)+1}:{documentVersion:(d.documentVersion||1)+1})}}],'documents',{force:true});
   }catch(error){delete form.dataset.saving;if(submitButton)submitButton.disabled=false;ctx.toast(error.message);}
  };
 }
 // Distrato/modelo personalizado (29/12/2026): gerar do modelo dela
 // abre direto a conferência inteira, com os campos manuais no topo.
 async function generateManualDocument(template,title){
  if(documentSaving)return ctx.toast('Gerando documento, aguarde um instante.');
  documentSaving=true;
  try{
   const doc=D.buildManualFieldsDocument({template,patient:patientFields(),clinic:CLINIC_DEFAULTS,title:title||template.name,signatories:templateSignatories(template),today:today()});
   const result=await ctx.saved('patient-chart-save',{personId:person().id,version:0,kind:'patient-document',data:doc,requestId:uuid()},'Documento gerado. Confira inteiro e preencha os campos antes de enviar.');
   const id=result?.result?.id;
   view={...view,mode:'overview'};
   ctx.setTab('documentos');
   if(id)reviewDocumentModal({id,version:result?.result?.version||1,data:doc});
   return doc;
  }finally{documentSaving=false;}
 }
 function contractModal(){
  const groups=contractGroups();
  if(!groups.length)return ctx.toast('Nenhuma contratação confirmada para gerar o contrato. Confirme a contratação no Planejamento primeiro.');
  if(ctx.modal('Gerar contrato da contratação',`<form id="doc-contract-form">${field('Contratações do dia (contrato único) *',`<select name="contractDay" required>${groups.map((group,index)=>`<option value="${index}">${group.contractedOn?fmt(group.contractedOn):'Sem data'} · ${esc(group.items.map(item=>item.name).join(' + '))} · ${money(group.total)}</option>`).join('')}</select>`)}${field('Modelo de contrato *',`<select name="templateId" required>${templateOptions('contract').map(template=>`<option value="${esc(template.id)}">${esc(template.name)} · v${esc(template.version||1)}</option>`).join('')||'<option value="">Nenhum modelo de contrato — crie um em Modelos</option>'}</select>`)}<div id="doc-contract-preview"></div><div class="rel-form-actions"><button class="btn primary">Gerar contrato para aprovar a prévia</button></div></form>`)===false)return;
  const form=$('doc-contract-form');
  const preview=()=>{
   const group=groups[Number(form.elements.contractDay.value)];
   const template=(templates||[]).find(row=>row.id===form.elements.templateId.value);
   if(!group||!template){$('doc-contract-preview').innerHTML='<p class="rel-muted">Escolha o dia e o modelo para ver a prévia.</p>';return;}
   const doc=D.buildContractDocument({...contractGroupContext(group,template),template});
   $('doc-contract-preview').innerHTML=`${previewFieldsHtml(doc)}<div class="doc-body">${esc(doc.body)}</div>${doc.missingFields.length?`<p class="chart-record-review" role="status">Campos a conferir: ${doc.missingFields.map(key=>esc(D.DOCUMENT_FIELD_LABELS[key]||key)).join(', ')}.</p>`:''}`;
  };
  form.addEventListener('change',preview);preview();
  form.onsubmit=event=>{event.preventDefault();
   const group=groups[Number(form.elements.contractDay.value)];
   const template=(templates||[]).find(row=>row.id===form.elements.templateId.value);
   if(!group||!template)return;
   if(contractDocExists(group))return ctx.toast('Já existe contrato para as contratações deste dia. Aprove a prévia dele em Conferir documentos.');
   const doc=D.buildContractDocument({...contractGroupContext(group,template),template});
   ctx.submit(form,'patient-chart-save',ctx.request(null,'patient-document',doc),'Contrato único do dia gerado. Aprove a prévia antes de enviar para a paciente.');};
 }
 async function consentModal(preselectedTemplateId){
  // Geane, 14/12/2026: a tela de criar termos vinha vazia porque só
  // listava os sugeridos pelos procedimentos contratados. Agora lista
  // TODOS os termos de consentimento ativos (sugeridos pré-marcados) e o
  // termo de uso de imagem, para ela criar o que quiser e ver como fica.
  if(!templates)await loadTemplates();
  const consentTemplates=templateOptions('consent');
  const imageTemplate=templateOptions('image-authorization')[0]||null;
  const suggested=D.suggestConsentTerms({contractedProcedureKeys:contractedProcedureKeys(),templates:templates||[],documents:documents(),today:today()});
  const suggestedKeys=new Set(suggested.map(item=>item.templateId+':'+item.procedureKey));
  const items=[];
  for(const template of consentTemplates){
   const keys=(template.procedureKeys||[]).length?template.procedureKeys:[null];
   for(const key of keys)items.push({kind:'consent',templateId:template.id,templateName:template.name,procedureKey:key,suggested:suggestedKeys.has(template.id+':'+key)||template.id===preselectedTemplateId});
  }
  if(imageTemplate)items.unshift({kind:'image-authorization',templateId:imageTemplate.id,templateName:imageTemplate.name,procedureKey:null,suggested:!['active','refused','revoked'].includes(D.imageAuthorizationStatus({authorizations:authorizations(),documents:documents(),today:today()}).state)});
  if(!items.length)return ctx.toast('Nenhum modelo de termo ativo. Crie um modelo em Documentos → Modelos.');
  if(ctx.modal('Criar termos',`<form id="doc-consent-form"><p class="rel-muted">Marque os termos que quer criar para esta paciente. Os <strong>sugeridos</strong> (procedimento contratado sem termo vigente) já vêm marcados; os demais você marca se quiser. Termo vigente assinado não precisa ser recriado.</p>${items.map((item,index)=>`<label class="finance-check"><input type="checkbox" name="term-${index}" ${item.suggested?'checked':''}> <strong>${esc(item.templateName)}</strong>${item.procedureKey?` · procedimento ${esc(procLabel(item.procedureKey))}`:''}${item.kind==='image-authorization'?' · documento com destinos assinalados':''}${item.suggested?' · <em>sugerido</em>':''}</label>`).join('')}<div class="rel-form-actions"><button class="btn primary">Criar termos selecionados</button></div></form>`)===false)return;
  const form=$('doc-consent-form');
  form.onsubmit=async event=>{event.preventDefault();
   if(documentSaving)return;documentSaving=true;
   try{
   const selected=items.filter((item,index)=>form.elements['term-'+index]?.checked);
   if(!selected.length)return ctx.toast('Marque ao menos um termo para criar.');
   let wantsImage=false;
   for(const item of selected){
    if(item.kind==='image-authorization'){wantsImage=true;continue;}
    const template=(templates||[]).find(row=>row.id===item.templateId);
    if(!template)continue;
    if(documents().some(row=>row.data.category==='consent'&&D.DOCUMENT_DEDUP_UNSIGNED_STATUSES.includes(row.data.status)&&D.duplicateDocumentKey(row.data)===D.duplicateDocumentKey({category:'consent',templateId:item.templateId,procedureKeys:item.procedureKey?[item.procedureKey]:[]})))continue;
    const data={category:'consent',title:item.procedureKey?`${template.name} — ${procLabel(item.procedureKey)}`:template.name,templateId:item.templateId,templateVersion:template.version||null,status:'awaiting-signature',procedureKeys:item.procedureKey?[item.procedureKey]:[],body:renderTemplateBody(template),clauses:(template.clauses||[]).map(clause=>({title:clause.title,text:clause.text,included:!clause.optional})),signatories:templateSignatories(template),signatures:[],modality:null,verificationCode:null,hash:null,versionHistory:[],audit:[{on:today(),by:'Sistema',action:'gerado',note:item.suggested?'Termo sugerido conforme os procedimentos contratados.':'Termo criado manualmente pela equipe.'}]};
    await ctx.saved('patient-chart-save',{personId:person().id,version:0,kind:'patient-document',data,requestId:uuid()});
   }
   ctx.editor.close();
   if(wantsImage){authEditorModal();return;}
   ctx.setTab('documentos');}finally{documentSaving=false;}};
 }
 function prepareModal(){
  const controls=(ctx.contractControls?.()||[]);
  const unsignedGroups=contractGroups().filter(group=>!contractDocExists(group));
  const suggested=D.suggestConsentTerms({contractedProcedureKeys:contractedProcedureKeys(),templates:templates||[],documents:documents(),today:today()});
  const anamnesis=latestAnamnesis();
  const cycle=cycleStatus();
  const auth=latestAuthorization();
  const next=nextAppointment();
  const items=[];
  unsignedGroups.forEach((group,index)=>items.push({key:'contractday:'+index,label:`Contrato único — ${group.items.map(item=>item.name).join(' + ')}`,hint:'Todos os procedimentos contratados no mesmo dia num contrato só; você aprova a prévia antes de enviar.'}));
  for(const item of suggested)items.push({key:'consent:'+item.templateId+':'+item.procedureKey,label:`Termo de consentimento — ${item.templateName} (${procLabel(item.procedureKey)})`,hint:'Identificado conforme os procedimentos contratados.'});
  if(!anamnesis||['expired','expiring','unsigned'].includes(cycle.anamnesis.state))items.push({key:'anamnesis',label:'Anamnese do ciclo anual',hint:cycle.anamnesis.signedOn?`Assinada em ${fmt(cycle.anamnesis.signedOn)}, válida até ${fmt(cycle.anamnesis.expiresOn)} — atualizar e assinar.`:'Preencha e assine antes da próxima avaliação. Vale por 1 ano.'});
  const imageStatus=D.imageAuthorizationStatus({authorizations:authorizations(),documents:documents(),today:today()});
  if(!['active','refused','revoked'].includes(imageStatus.state))items.push({key:'image-authorization',label:'Termo de uso de imagem',hint:imageStatus.state==='pending-signature'?'Termo gerado, aguardando assinatura da paciente.':'Gere o documento com os destinos assinalados e colha a assinatura.'});
  if(next)items.push({key:'guidance:'+next.id,label:`Orientações pré-procedimento — ${next.data.title}`,hint:'Para o atendimento de '+fmt(next.data.scheduledOn)+'.'});
  if(!items.length)return ctx.toast('Nada a preparar: contratos assinados, anamnese em dia e termos conforme os procedimentos.');
  if(ctx.modal('Preparar documentos',`<form id="doc-prepare-form"><p class="rel-muted">Documentos necessários para os tratamentos atuais, numa única operação. Cada um fica em rascunho ou aguardando assinatura, para revisar antes.</p>${items.map((item,index)=>`<label class="finance-check"><input type="checkbox" name="item-${index}" checked> <strong>${esc(item.label)}</strong><br><small>${esc(item.hint)}</small></label>`).join('')}<div class="rel-form-actions"><button class="btn primary">Preparar selecionados</button></div></form>`)===false)return;
  const form=$('doc-prepare-form');
  form.onsubmit=async event=>{event.preventDefault();
   const selected=items.filter((item,index)=>form.elements['item-'+index]?.checked);
   for(const item of selected){
    const [kind,rest]=item.key.split(':');
    if(kind==='contractday'){
     const group=unsignedGroups[Number(rest)];
     const template=templateOptions('contract')[0];
     if(!group||!template)continue;
     const doc=D.buildContractDocument({...contractGroupContext(group,template),template});
     await ctx.saved('patient-chart-save',{personId:person().id,version:0,kind:'patient-document',data:doc,requestId:uuid()});
    }else if(kind==='consent'){
     const [,templateId,procedureKey]=item.key.split(':');
     const template=(templates||[]).find(row=>row.id===templateId);
     if(!template)continue;
     await ctx.saved('patient-chart-save',{personId:person().id,version:0,kind:'patient-document',data:{category:'consent',title:`${template.name} — ${procLabel(procedureKey)}`,templateId:template.id,templateVersion:template.version||null,status:'awaiting-signature',procedureKeys:[procedureKey],body:renderTemplateBody(template),clauses:(template.clauses||[]).map(clause=>({title:clause.title,text:clause.text,included:!clause.optional})),signatories:templateSignatories(template),signatures:[],modality:null,verificationCode:null,hash:null,versionHistory:[],audit:[{on:today(),by:'Sistema',action:'gerado',note:'Termo preparado em lote.'}]},requestId:uuid()});
    }else if(kind==='anamnesis'){
     ctx.toast('Anamnese: preencha na aba Anamnese.');
    }else if(kind==='image-authorization'){
     ctx.editor.close();authEditorModal();return;
    }else if(kind==='guidance'){
     const appointment=ctx.entries('appointment').find(row=>row.id===rest);
     const template=templateOptions('pre-guidance')[0];
     if(!appointment||!template)continue;
     await ctx.saved('patient-chart-save',{personId:person().id,version:0,kind:'patient-document',data:{category:'pre-guidance',title:`${template.name} — ${appointment.data.title}`,templateId:template.id,templateVersion:template.version||null,status:'awaiting-review',appointmentId:appointment.id,body:renderTemplateBody(template),clauses:[],signatories:templateSignatories(template),signatures:[],modality:null,verificationCode:null,hash:null,versionHistory:[],audit:[{on:today(),by:'Sistema',action:'gerado',note:'Orientação preparada para o próximo atendimento.'}]},requestId:uuid()});
    }
   }
   ctx.editor.close();ctx.setTab('documentos');};
 }
 function addendumModal(row){
  const d=row.data;
  if(ctx.modal('Gerar termo aditivo',`<form id="doc-addendum-form"><p><strong>${esc(cleanDocTitle(d.title))}</strong> · o original é preservado; o aditivo vincula-se a ele com todas as versões.</p><div data-doc-changes>${field('Alteração 1 *','<textarea name="change-0" rows="2" required maxlength="2000" placeholder="Ex.: prorrogar a validade das sessões para 30/06/2027."></textarea>')}</div><button type="button" class="btn secondary" data-doc-add-change>Adicionar alteração</button><div class="rel-form-actions"><button class="btn primary">Gerar termo aditivo</button></div></form>`)===false)return;
  const form=$('doc-addendum-form');
  form.querySelector('[data-doc-add-change]').addEventListener('click',()=>{
   const count=form.querySelectorAll('[data-doc-changes] textarea').length;
   form.querySelector('[data-doc-changes]').insertAdjacentHTML('beforeend',field('Alteração '+(count+1)+' *',`<textarea name="change-${count}" rows="2" required maxlength="2000"></textarea>`));
  });
  form.onsubmit=event=>{event.preventDefault();
   const changes=[...form.querySelectorAll('[data-doc-changes] textarea')].map(area=>({description:area.value.trim()})).filter(change=>change.description);
   if(!changes.length)return;
   ctx.submit(form,'patient-document-addendum',{personId:person().id,originalDocumentId:row.id,changes,requestId:uuid()},'Termo aditivo gerado. O documento original permanece preservado.');};
 }
 function historyModal(row){
  const d=row.data;
  if(ctx.modal('Histórico do documento',`<div><p><strong>${esc(cleanDocTitle(d.title))}</strong></p><h4>Versões</h4>${(d.versionHistory||[]).length?`<ol>${d.versionHistory.map(version=>`<li>${version.on?fmt(version.on):'Sem data'} · ${esc(version.by||'')} · ${esc(version.note||'')}</li>`).join('')}</ol>`:'<p class="rel-muted">Nenhuma versão registrada além da atual.</p>'}<h4>Auditoria</h4>${(d.audit||[]).length?`<ol>${d.audit.map(event=>`<li>${event.on?fmt(event.on):'Sem data'} · ${esc(event.by||'')} · ${esc(event.action||'')} — ${esc(event.note||'')}</li>`).join('')}</ol>`:'<p class="rel-muted">Nenhum evento de auditoria registrado.</p>'}<p class="rel-muted">Alterações em documentos assinados geram nova versão ou termo aditivo; o original e as assinaturas são preservados.</p></div>`)===false)return;
 }
 async function archiveDocument(row){
  // Modal próprio da página (B.askConfirm), nunca o confirm() nativo:
  // automação e alguns navegadores cancelam o nativo em silêncio e o
  // arquivamento parecia não funcionar. Sem askConfirm, não arquiva.
  if(!(await ctx.askConfirm?.('Arquivar este documento? O histórico é preservado e o documento pode ser consultado depois.','Arquivar documento')))return;
  const data={...row.data,status:'archived',audit:[...(row.data.audit||[]),{on:today(),by:'Equipe',action:'arquivamento',note:'Documento arquivado; histórico preservado.'}]};
  await ctx.saved('patient-chart-save',{personId:person().id,id:row.id,version:row.version,kind:'patient-document',data,requestId:uuid()},'Documento arquivado. Histórico preservado.');
  ctx.setTab('documentos');
 }

 // Anamnese bonita (Geane, 14/12/2026): perguntas em cartões numerados,
 // duas colunas no desktop, bolinha para marcar — radio nas de escolha,
 // checkbox nas de múltipla escolha — em vez dos selects "Escolha…".
 // Perguntas, obrigatoriedade e fluxo de assinatura não mudam: os nomes
 // q-<id> e os valores salvos são os mesmos de antes.
 function questionFields(template){
  return (template?.questions||[]).map((question,index)=>{const type=question.type||'open';const name='q-'+esc(question.id);
   const head=`<span class="doc-q-head"><span class="doc-q-num" aria-hidden="true">${index+1}</span><span class="doc-q-label">${esc(question.text||question.id)}${question.required?' <span class="doc-q-req" aria-hidden="true">*</span>':''}</span></span>`;
   const pills=(options,inputType)=>`<span class="doc-pills" role="${inputType==='radio'?'radiogroup':'group'}">${options.map(option=>`<label class="doc-pill"><input type="${inputType}" name="${name}" value="${esc(option)}" ${inputType==='radio'&&question.required?'required':''}><span>${esc(option)}</span></label>`).join('')}</span>`;
   let control;
   if(type==='yes-no')control=pills(['Sim','Não'],'radio');
   else if(type==='choice')control=(question.options||[]).length<=8?pills(question.options||[],'radio'):`<select name="${name}" ${question.required?'required':''}><option value="">Escolha…</option>${(question.options||[]).map(option=>`<option value="${esc(option)}">${esc(option)}</option>`).join('')}</select>`;
   else if(type==='multi')control=pills(question.options||[],'checkbox');
   else if(type==='number')control=`<input name="${name}" type="number" step="any" ${question.required?'required':''}>`;
   else if(type==='date')control=`<input name="${name}" type="date" ${question.required?'required':''}>`;
   else control=`<textarea name="${name}" rows="2" ${question.required?'required':''} placeholder="Escreva aqui…"></textarea>`;
   return `<div class="rel-field doc-q doc-q-${esc(type)}" data-doc-question="${esc(question.id)}">${head}${control}</div>`;}).join('');
 }
 // Valor atual de uma pergunta, qualquer que seja o controle (bolinhas,
 // select, texto). Grupo de checkbox devolve a lista marcada.
 function questionValue(form,question){
  const input=form.elements['q-'+question.id];if(!input)return question.type==='multi'?[]:'';
  if(question.type==='multi'){const boxes=input.length!==undefined&&!input.tagName?[...input]:[input];return boxes.filter(box=>box.checked).map(box=>box.value);}
  return input.value??'';
 }
 function setQuestionValue(form,question,answer){
  const input=form.elements['q-'+question.id];if(!input)return;
  if(question.type==='multi'){const boxes=input.length!==undefined&&!input.tagName?[...input]:[input];const values=Array.isArray(answer)?answer:[answer];for(const box of boxes)box.checked=values.includes(box.value);return;}
  input.value=Array.isArray(answer)?answer[0]||'':answer??'';
 }
 function anamnesisFillModal(notice=''){
  const existing=latestAnamnesis();
  const anamnesisTemplates=[...templateOptions('anamnesis')].sort((a,b)=>(/geral/i.test(a.id+' '+a.name)?0:1)-(/geral/i.test(b.id+' '+b.name)?0:1));
  if(!anamnesisTemplates.length)return ctx.toast('Crie primeiro um modelo de anamnese na aba Modelos.');
  const patientName=patientFields().name||'Paciente';
  const initials=patientName.trim().split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]).join('').toUpperCase()||'P';
  if(ctx.modal(existing?'Atualizar anamnese':'Iniciar anamnese',`<form id="doc-anamnesis-form" class="doc-anamnesis-form" novalidate>${notice?`<p class="rel-notice" role="status">${esc(notice)}</p>`:''}<div class="doc-anamnesis-head"><div class="doc-anamnesis-who"><span class="doc-anamnesis-avatar" aria-hidden="true">${esc(initials)}</span><div><strong>${esc(patientName)}</strong><small>Anamnese do ciclo anual · vale por 1 ano · depois de salvar, a paciente assina. A cada sessão, a pergunta “algo mudou?” confirma as condições.</small></div></div>${field('Modelo de anamnese *',`<select name="templateId" required>${anamnesisTemplates.map(template=>`<option value="${esc(template.id)}" ${existing?.data?.templateId===template.id?'selected':''}>${esc(template.name)} · v${esc(template.version||1)}</option>`).join('')}</select>`)}</div><div id="doc-anamnesis-questions" class="doc-questions"></div><div class="rel-field doc-q doc-q-notes"><span class="doc-q-head"><span class="doc-q-num" aria-hidden="true">✎</span><span class="doc-q-label">Complementação profissional</span></span><textarea name="professionalNotes" rows="3" placeholder="Observações da profissional…">${esc(existing?.data?.professionalNotes||'')}</textarea></div><div class="rel-form-actions doc-anamnesis-actions"><div class="doc-progress" role="status"><span class="doc-progress-text"></span><span class="doc-progress-bar"><span></span></span></div><button class="btn primary">${existing?'Salvar atualização':'Salvar anamnese'}</button></div></form>`)===false)return;
  const form=$('doc-anamnesis-form');
  const renderQuestions=()=>{
   const template=(templates||[]).find(row=>row.id===form.elements.templateId.value);
   if(!template){$('doc-anamnesis-questions').innerHTML='';return;}
   $('doc-anamnesis-questions').innerHTML=questionFields(template);
   const existingResponses=existing?.data?.responses||[];
   for(const response of existingResponses){const question=(template.questions||[]).find(row=>row.id===response.questionId);if(question)setQuestionValue(form,question,response.answer);}
   const applyConditions=()=>{
    for(const question of template.questions||[]){const wrapper=form.querySelector(`[data-doc-question="${question.id}"]`);if(!wrapper)continue;if(question.dependsOn){const source=(template.questions||[]).find(row=>row.id===question.dependsOn.questionId);const value=source?questionValue(form,source):'';const shown=value===question.dependsOn.value;wrapper.style.display=shown?'':'none';// Campo escondido desabilitado: senão o navegador bloqueia o envio em silêncio (controle inválido não focável) e o Salvar parece morto.
     wrapper.querySelectorAll('input,select,textarea').forEach(control=>{control.disabled=!shown;});}}
    const visible=(template.questions||[]).filter(question=>question.required&&form.querySelector(`[data-doc-question="${question.id}"]`)?.style.display!=='none');
    const answered=visible.filter(question=>{const value=questionValue(form,question);return Array.isArray(value)?value.length>0:String(value).trim()!=='';}).length;
    const text=form.querySelector('.doc-progress-text'),bar=form.querySelector('.doc-progress-bar>span');
    if(text)text.textContent=visible.length?answered+' de '+visible.length+' obrigatórias respondidas':'';
    if(bar)bar.style.width=(visible.length?Math.round(answered/visible.length*100):0)+'%';
   };
   form.addEventListener('change',applyConditions);form.addEventListener('input',applyConditions);applyConditions();
  };
  form.elements.templateId.addEventListener('change',renderQuestions);renderQuestions();
  form.onsubmit=event=>{event.preventDefault();
   const template=(templates||[]).find(row=>row.id===form.elements.templateId.value);
   if(!template)return;
   const responses=(template.questions||[]).map(question=>{const wrapper=form.querySelector(`[data-doc-question="${question.id}"]`);if(!wrapper||wrapper.style.display==='none')return null;return {questionId:question.id,question:question.text,answer:questionValue(form,question)};}).filter(Boolean);
   const missing=(template.questions||[]).find(question=>{if(!question.required)return false;const wrapper=form.querySelector(`[data-doc-question="${question.id}"]`);if(!wrapper||wrapper.style.display==='none')return false;const value=questionValue(form,question);return Array.isArray(value)?!value.length:String(value).trim()==='';});
   if(missing){const wrapper=form.querySelector(`[data-doc-question="${missing.id}"]`);wrapper?.scrollIntoView?.({behavior:'smooth',block:'center'});wrapper?.querySelector('input,select,textarea')?.focus({preventScroll:true});return ctx.toast('Responda a pergunta obrigatória: '+missing.text);}
   let normalized;
   try{normalized=D.validateAnamnesisResponses(template,responses);}
   catch(error){return ctx.toast(error.message);}
   const renewing=Boolean(existing&&['signed','reviewed'].includes(existing.data.status));
   const data={category:'anamnesis',title:'Anamnese',templateId:template.id,templateVersion:template.version||null,status:'filled',responses:normalized,alerts:D.anamnesisAlertsFromResponses(normalized),professionalNotes:form.elements.professionalNotes.value,signatories:[{role:'patient',name:patientFields().name,document:patientFields().cpf,status:'pending'}],signatures:[],modality:null,verificationCode:null,hash:null,body:'Anamnese registrada conforme o modelo '+template.name+'.',clauses:[],versionHistory:existing?[...(existing.data.versionHistory||[]),{version:(existing.data.versionHistory||[]).length+1,on:today(),by:'Equipe',note:renewing?'Nova anamnese do ciclo anual; a anterior assinada foi preservada.':'Anamnese atualizada; respostas anteriores preservadas.'}]:[],audit:[...(renewing?[]:existing?.data?.audit||[]),{on:today(),by:'Equipe',action:'anamnesis-update',note:renewing?'Nova anamnese gerada para assinatura (ciclo anual ou mudança relatada).':existing?'Anamnese atualizada parcialmente, com histórico.':'Anamnese preenchida.'}]};
   ctx.submit(form,'patient-chart-save',ctx.request(renewing?null:existing||null,'patient-document',data),'Anamnese registrada. Agora colha a assinatura da paciente em Documentos.');};
 }
 function anamnesisReviewModal(){
  const anamnesis=latestAnamnesis();
  if(!anamnesis)return;
  if(ctx.modal('Confirmar revisão da anamnese',`<form id="doc-anamnesis-review-form" class="doc-anamnesis-form"><p><strong>${esc(anamnesis.data.title)}</strong> · preenchida${anamnesis.data.reviewedOn?' e revisada em '+fmt(anamnesis.data.reviewedOn):''}.</p>${field('Complementação profissional',textarea('professionalNotes',anamnesis.data.professionalNotes||'',3))}<div class="rel-form-actions"><button class="btn primary">Confirmar revisão</button></div></form>`)===false)return;
  const form=$('doc-anamnesis-review-form');
  form.onsubmit=event=>{event.preventDefault();
   const data={...anamnesis.data,status:'reviewed',reviewedBy:'Dra. Geane Lelis',reviewedOn:today(),professionalNotes:form.elements.professionalNotes.value,audit:[...(anamnesis.data.audit||[]),{on:today(),by:'Dra. Geane Lelis',action:'revisao-anamnese',note:'Anamnese conferida na avaliação; complementação profissional registrada.'}]};
   ctx.submit(form,'patient-chart-save',ctx.request(anamnesis,'patient-document',data),'Revisão da anamnese confirmada.');};
 }
 function authEditorModal(){
  if(!templates){loadTemplates().then(()=>authEditorModal());return;}
  const existing=latestAuthorization();
  const st=D.imageAuthorizationStatus({authorizations:authorizations(),documents:documents(),today:today()});
  const purposes=st.purposes&&Object.keys(st.purposes).length?st.purposes:(existing?.data?.purposes||{});
  const template=templateOptions('image-authorization')[0]||null;
  const purposeField=([id,label])=>id==='clinical'
   ?field(label,`<input type="hidden" name="purpose-clinical" value="granted"><p class="rel-muted"><strong>Obrigatório</strong> — autorizado para acompanhamento clínico e prontuário, sem divulgação. Não é pergunta.</p>`)
   :field(D.imagePurposeQuestion?D.imagePurposeQuestion(id):('Você autoriza: '+label+'?'),`<select name="purpose-${id}"><option value="pending" ${purposes[id]==='pending'||!purposes[id]?'selected':''}>A paciente responde Sim ou Não ao assinar</option><option value="granted" ${purposes[id]==='granted'?'selected':''}>Sim — autoriza</option><option value="refused" ${purposes[id]==='refused'?'selected':''}>Não — não autoriza</option></select>`);
  if(ctx.modal('Gerar termo de uso de imagem',`<form id="doc-auth-form" class="doc-anamnesis-form"><p class="rel-muted">Acompanhamento clínico é <strong>obrigatório</strong> (respaldo, prontuário, sem divulgação). Divulgação vem como <strong>pergunta de Sim ou Não</strong> por destino — a paciente responde ao assinar, e responder Não nunca impede o atendimento.</p>${D.IMAGE_PURPOSES.map(purposeField).join('')}${field('Prazo da autorização de divulgação *',`<select name="term" required>${D.IMAGE_TERM_OPTIONS.map(([id,label])=>`<option value="${id}" ${String(st.term||'until-revoked')===id?'selected':''}>${esc(label)}</option>`).join('')}</select>`)}${field('Observações',textarea('notes',existing?.data?.notes||'',2))}${template?'':'<p class="rel-notice error">Nenhum modelo de termo de uso de imagem ativo — crie um em Modelos antes de gerar.</p>'}<div class="rel-form-actions"><button class="btn primary" ${template?'':'disabled'}>Gerar termo para assinatura</button></div></form>`)===false)return;
  const form=$('doc-auth-form');
  form.onsubmit=async event=>{event.preventDefault();
   if(!template||documentSaving)return;
   documentSaving=true;
   try{
   const nextPurposes={};for(const [id]of D.IMAGE_PURPOSES)nextPurposes[id]=id==='clinical'?'granted':form.elements['purpose-'+id].value;
   const term=form.elements.term.value;
   // Termo de imagem aguardando assinatura é um só: gerar de novo
   // atualiza o mesmo documento, nunca cria outro.
   const pendingImage=documents().filter(row=>row.data.category==='image-authorization'&&D.DOCUMENT_DEDUP_UNSIGNED_STATUSES.includes(row.data.status)).sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')))[0]||null;
   const documentId=pendingImage?.id||uuid();
   const doc=D.buildImageAuthorizationDocument({patient:patientFields(),clinic:CLINIC_DEFAULTS,template,purposes:nextPurposes,term,today:today(),notes:form.elements.notes.value});
   await ctx.saved('patient-chart-save',{personId:person().id,id:documentId,version:pendingImage?.version||0,kind:'patient-document',data:pendingImage?{...doc,audit:[...(pendingImage.data.audit||[]),...doc.audit]}:doc,requestId:uuid()});
   const decided=Object.values(nextPurposes).filter(value=>value!=='pending');
   const data={purposes:nextPurposes,term,notes:form.elements.notes.value,signedOn:null,expiresOn:null,signedBy:patientFields().name,documentId,status:'pending',revokedOn:null,revokedReason:null,audit:[...(existing?.data?.audit||[]),{on:today(),by:'Equipe',action:'termo-imagem-gerado',note:'Termo de uso de imagem gerado como documento: acompanhamento clínico obrigatório e divulgação como pergunta de Sim ou Não; aguardando assinatura.'}]};
   await ctx.saved('patient-chart-save',{personId:person().id,id:existing?.id,version:existing?.version||0,kind:'image-authorization',data,requestId:uuid()},'Termo de uso de imagem gerado. Agora colha a assinatura da paciente.');
   ctx.editor.close();setView('authorizations');}finally{documentSaving=false;}};
 }
 function authRevokeModal(){
  const auth=latestAuthorization();
  if(!auth)return;
  if(ctx.modal('Revogar autorização de uso de imagem',`<form id="doc-auth-revoke-form"><p>Esta ação revoga as autorizações de divulgação para usos futuros e impede novas publicações. O material já publicado de boa-fé antes da revogação não é apagado automaticamente por este registro, e os registros de acompanhamento clínico já feitos permanecem no prontuário. O atendimento continua normalmente.</p>${field('Motivo da revogação',textarea('reason','',3))}<div class="rel-form-actions"><button class="btn primary">Confirmar revogação</button></div></form>`)===false)return;
  const form=$('doc-auth-revoke-form');
  form.onsubmit=event=>{event.preventDefault();
   const data={...auth.data,status:'revoked',revokedOn:today(),revokedReason:form.elements.reason.value,audit:[...(auth.data.audit||[]),{on:today(),by:'Equipe',action:'revogacao-imagem',note:'Autorização de uso de imagem revogada.'}]};
   ctx.submit(form,'patient-chart-save',ctx.request(auth,'image-authorization',data),'Autorização revogada.');};
 }
 function templatePreviewModal(template){
  const rendered=D.renderDocumentBody(template,{patient:patientFields(),clinic:CLINIC_DEFAULTS,contract:{title:'Exemplo de documento',amount:5196.50,total:5196.50,items:[{name:'Botox — 3 aplicações',quantity:3,unitPrice:800}],executionDeadline:today(),sessionValidity:'1 ano, contado da contratação',terms:{endOn:today()}},planning:null,ledger:null,today:today()});
  if(ctx.modal('Pré-visualização — '+template.name,`<div class="doc-view"><p><strong>${esc(D.documentCategoryLabel(template.category))}</strong> · versão ${esc(template.version||1)}</p><div class="doc-body">${esc(rendered.body)}</div>${(template.clauses||[]).map(clause=>`<h4>${esc(clause.title)}</h4><p>${esc(clause.text)}</p>`).join('')}</div>`)===false)return;
 }
 function templateEditorModal(template){
  const isNew=!template;
  const base=template||{name:'',category:'contract',description:'',version:1,body:'',clauses:[],questions:[],procedureKeys:[],header:'',footer:'',logoText:'',active:true};
  if(ctx.modal(isNew?'Novo modelo':'Editar modelo — '+base.name,`<form id="doc-template-form">${field('Nome *',input('name',base.name,'text','required maxlength="240"'))}${field('Categoria *',`<select name="category" required>${options(D.DOCUMENT_CATEGORIES,base.category)}</select>`)}${field('Descrição',input('description',base.description||'','text','maxlength="500"'))}${field('Cabeçalho',input('header',base.header||'','text','maxlength="500" placeholder="Ex.: Clínica Geane · EstetikHub"'))}${field('Rodapé',input('footer',base.footer||'','text','maxlength="500"'))}${field('Logotipo (texto)',input('logoText',base.logoText||'','text','maxlength="200" placeholder="Ex.: EstetikHub"'))}${field('Procedimentos vinculados (separados por vírgula, para termos de consentimento)',input('procedureKeys',(base.procedureKeys||[]).map(procLabel).join(', '),'text','maxlength="500" placeholder="Ex.: Botox, Preenchimento, Tratamento capilar"'))}${field('Texto do modelo *',textarea('body',base.body||'',10))}<p class="rel-muted">Campos dinâmicos disponíveis: ${esc(Object.values(D.DOCUMENT_FIELD_SOURCES).flat().map(key=>`{{${key}}}`).join(', '))}. Tabelas dinâmicas: {{#each items}} … {{/each}}; blocos condicionais: {{#if field}} … {{/if}}.</p><div data-doc-clauses><h4>Cláusulas</h4>${(base.clauses||[]).map((clause,index)=>`<div class="doc-clause-row" data-doc-clause><div class="doc-clause-fields">${field('Título da cláusula',`<input name="clause-title-${index}" value="${esc(clause.title||'')}" maxlength="240">`)}${field('Texto da cláusula',`<textarea name="clause-text-${index}" rows="2" maxlength="4000">${esc(clause.text||'')}</textarea>`)}<label class="finance-check"><input type="checkbox" name="clause-optional-${index}" ${clause.optional?'checked':''}> Cláusula opcional</label></div><button type="button" class="rel-link chart-danger" data-doc-remove-row>Remover</button></div>`).join('')}</div><button type="button" class="btn secondary" data-doc-add-clause>Adicionar cláusula</button><div data-doc-questions><h4>Perguntas da anamnese</h4><p class="rel-muted">Só para modelos de anamnese. Tipos: aberta, múltipla escolha, sim/não, numérica, data, seleção múltipla.</p>${(base.questions||[]).map((question,index)=>`<div class="doc-question-row" data-doc-question><div class="doc-clause-fields">${field('Pergunta',`<input name="q-text-${index}" value="${esc(question.text||'')}" maxlength="500">`)}${field('Tipo',`<select name="q-type-${index}">${[['open','Aberta'],['choice','Múltipla escolha'],['yes-no','Sim ou não'],['number','Número'],['date','Data'],['multi','Seleção múltipla']].map(([type,label])=>`<option value="${type}" ${question.type===type?'selected':''}>${esc(label)}</option>`).join('')}</select>`)}${field('Opções (separadas por vírgula)',`<input name="q-options-${index}" value="${esc((question.options||[]).join(', '))}" maxlength="1000">`)}<label class="finance-check"><input type="checkbox" name="q-required-${index}" ${question.required?'checked':''}> Obrigatória</label></div><button type="button" class="rel-link chart-danger" data-doc-remove-row>Remover</button></div>`).join('')}</div><button type="button" class="btn secondary" data-doc-add-question>Adicionar pergunta</button><div class="rel-form-actions"><button class="btn primary">${isNew?'Criar modelo':'Salvar nova versão'}</button></div></form>`)===false)return;
  const form=$('doc-template-form');
  const renumber=()=>{form.querySelectorAll('[data-doc-clause]').forEach((row,index)=>{row.querySelector('[name^="clause-title-"]').name='clause-title-'+index;row.querySelector('[name^="clause-text-"]').name='clause-text-'+index;row.querySelector('[name^="clause-optional-"]').name='clause-optional-'+index;});form.querySelectorAll('[data-doc-question]').forEach((row,index)=>{row.querySelector('[name^="q-text-"]').name='q-text-'+index;row.querySelector('[name^="q-type-"]').name='q-type-'+index;row.querySelector('[name^="q-options-"]').name='q-options-'+index;row.querySelector('[name^="q-required-"]').name='q-required-'+index;});};
  form.addEventListener('click',event=>{
   if(event.target.closest('[data-doc-remove-row]')){event.target.closest('[data-doc-clause],[data-doc-question]').remove();renumber();}
   if(event.target.closest('[data-doc-add-clause]')){const index=form.querySelectorAll('[data-doc-clause]').length;form.querySelector('[data-doc-clauses]').insertAdjacentHTML('beforeend',`<div class="doc-clause-row" data-doc-clause><div class="doc-clause-fields">${field('Título da cláusula',`<input name="clause-title-${index}" maxlength="240">`)}${field('Texto da cláusula',`<textarea name="clause-text-${index}" rows="2" maxlength="4000"></textarea>`)}<label class="finance-check"><input type="checkbox" name="clause-optional-${index}"> Cláusula opcional</label></div><button type="button" class="rel-link chart-danger" data-doc-remove-row>Remover</button></div>`);}
   if(event.target.closest('[data-doc-add-question]')){const index=form.querySelectorAll('[data-doc-question]').length;form.querySelector('[data-doc-questions]').insertAdjacentHTML('beforeend',`<div class="doc-question-row" data-doc-question><div class="doc-clause-fields">${field('Pergunta',`<input name="q-text-${index}" maxlength="500">`)}${field('Tipo',`<select name="q-type-${index}">${['open','choice','yes-no','number','date','multi'].map(type=>`<option value="${type}">${esc(type)}</option>`).join('')}</select>`)}${field('Opções (separadas por vírgula)',`<input name="q-options-${index}" maxlength="1000">`)}<label class="finance-check"><input type="checkbox" name="q-required-${index}"> Obrigatória</label></div><button type="button" class="rel-link chart-danger" data-doc-remove-row>Remover</button></div>`);}
  });
  form.onsubmit=async event=>{event.preventDefault();
   const clauses=[...form.querySelectorAll('[data-doc-clause]')].map(row=>({title:row.querySelector('[name^="clause-title-"]').value.trim(),text:row.querySelector('[name^="clause-text-"]').value.trim(),optional:row.querySelector('[name^="clause-optional-"]').checked})).filter(clause=>clause.title);
   const questions=[...form.querySelectorAll('[data-doc-question]')].map((row,index)=>({id:'q'+(index+1),text:row.querySelector('[name^="q-text-"]').value.trim(),type:row.querySelector('[name^="q-type-"]').value,options:row.querySelector('[name^="q-options-"]').value.split(',').map(value=>value.trim()).filter(Boolean),required:row.querySelector('[name^="q-required-"]').checked})).filter(question=>question.text);
   const data={...base,name:form.elements.name.value.trim(),category:form.elements.category.value,description:form.elements.description.value,header:form.elements.header.value,footer:form.elements.footer.value,logoText:form.elements.logoText.value,procedureKeys:[...new Set(form.elements.procedureKeys.value.split(',').map(value=>D.normalizeProcedureKey?D.normalizeProcedureKey(value):value.trim()).filter(Boolean))],body:form.elements.body.value,clauses,questions,version:isNew?1:(base.version||1)+1,active:true};
   let normalized;
   try{normalized=D.validateDocumentTemplate(data);}
   catch(error){return ctx.toast(error.message);}
   await ctx.saved('document-template-save',{id:isNew?uuid():base.id,version:isNew?0:base.version,requestId:uuid(),data:{...normalized,version:data.version}},isNew?'Modelo criado.':'Modelo atualizado para a versão '+data.version+'. Documentos já emitidos não mudam.');
   ctx.editor.close();await loadTemplates(true);ctx.setTab('documentos');};
 }

 function bindSignaturePad(){
  const canvas=$('doc-signature-canvas');
  if(!canvas)return null;
  // Rebind no requestAnimationFrame não pode apagar traço já desenhado.
  if(canvas.dataset.docPadBound&&currentPad)return currentPad;
  canvas.dataset.docPadBound='1';
  const context=canvas.getContext('2d');
  if(!context)return null;
  const dpr=window.devicePixelRatio||1,width=Math.max(280,canvas.clientWidth||600),height=180;
  canvas.width=width*dpr;canvas.height=height*dpr;canvas.style.height=height+'px';
  context.scale(dpr,dpr);context.lineWidth=2;context.lineCap='round';context.strokeStyle='#3A3230';
  context.fillStyle='#fff';context.fillRect(0,0,width,height);
  let drawing=false,last=null,hasStrokes=false;
  const pos=event=>{const rect=canvas.getBoundingClientRect();const point=event.touches?.[0]||event;return {x:point.clientX-rect.left,y:point.clientY-rect.top};};
  canvas.addEventListener('pointerdown',event=>{event.preventDefault();drawing=true;last=pos(event);});
  canvas.addEventListener('pointermove',event=>{if(!drawing)return;event.preventDefault();const point=pos(event);context.beginPath();context.moveTo(last.x,last.y);context.lineTo(point.x,point.y);context.stroke();last=point;hasStrokes=true;});
  canvas.addEventListener('pointerup',()=>{drawing=false;});
  canvas.addEventListener('pointerleave',()=>{drawing=false;});
  currentPad={hasStrokes:()=>hasStrokes,data:()=>canvas.toDataURL('image/png'),clear:()=>{context.clearRect(0,0,width,height);context.fillStyle='#fff';context.fillRect(0,0,width,height);hasStrokes=false;}};
  $('doc-signature-clear')?.addEventListener('click',()=>currentPad.clear());
  return currentPad;
 }

 // Selfie da paciente no momento de assinar (Geane, 17/12/2026): foto de
 // verdade, não caixinha. Abre a câmera da frente, mostra a prévia, ela
 // tira e pode tirar outra; sem câmera, escolhe/tirar foto pelo aparelho.
 // A foto é reduzida aqui (até 640px, JPEG) e guardada junto da
 // assinatura como prova — não é divulgação nem reconhecimento facial.
 function selfieFields(){
  return `<section class="doc-selfie"><h4>Selfie da paciente ao assinar *</h4><p class="rel-muted">Foto tirada agora, para comprovar que foi a paciente quem assinou. Fica guardada no documento, só a clínica vê — não é divulgação.</p><video id="doc-selfie-video" class="doc-selfie-media" autoplay playsinline muted hidden></video><img id="doc-selfie-preview" class="doc-selfie-media" alt="Selfie da paciente" hidden><div class="chart-row-actions"><button type="button" class="btn secondary" id="doc-selfie-open">Abrir câmera</button><button type="button" class="btn primary" id="doc-selfie-shoot" hidden>Tirar selfie</button><label class="btn secondary doc-selfie-file">Tirar/escolher foto<input type="file" id="doc-selfie-file" accept="image/*" capture="user" hidden></label></div><p class="rel-muted" id="doc-selfie-status" role="status">Nenhuma selfie ainda — sem ela não assina.</p></section>`;
 }
 function shrinkSelfie(source,width,height){
  const scale=Math.min(1,640/Math.max(width,height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
  canvas.getContext('2d').drawImage(source,0,0,canvas.width,canvas.height);
  return canvas.toDataURL('image/jpeg',0.72);
 }
 function bindSelfieCapture(form){
  const video=$('doc-selfie-video'),preview=$('doc-selfie-preview'),openBtn=$('doc-selfie-open'),shootBtn=$('doc-selfie-shoot'),file=$('doc-selfie-file'),status=$('doc-selfie-status');
  if(!video||!preview)return {data:()=>form._selfieData||null};
  let stream=null;
  const stop=()=>{stream?.getTracks?.().forEach(track=>track.stop());stream=null;video.hidden=true;shootBtn.hidden=true;openBtn.textContent=form._selfieData?'Tirar outra selfie':'Abrir câmera';};
  const setSelfie=dataUrl=>{form._selfieData=dataUrl;preview.src=dataUrl;preview.hidden=false;status.textContent='Selfie registrada ✓ Pode tirar outra se ficou ruim.';stop();};
  openBtn.addEventListener('click',async()=>{
   if(!navigator.mediaDevices?.getUserMedia){status.textContent='Este aparelho não abriu a câmera aqui — use “Tirar/escolher foto”.';return;}
   try{
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'},audio:false});
    video.srcObject=stream;video.hidden=false;preview.hidden=true;shootBtn.hidden=false;openBtn.textContent='Câmera aberta';
    status.textContent='Enquadre o rosto e toque em “Tirar selfie”.';
    const watcher=setInterval(()=>{if(!document.contains(video)){stop();clearInterval(watcher);}},1000);
   }catch(error){status.textContent='Câmera não autorizada — use “Tirar/escolher foto” aqui embaixo.';}
  });
  shootBtn.addEventListener('click',()=>{
   if(!video.videoWidth)return;
   setSelfie(shrinkSelfie(video,video.videoWidth,video.videoHeight));
  });
  file.addEventListener('change',()=>{
   const chosen=file.files?.[0];if(!chosen)return;
   const url=URL.createObjectURL(chosen),image=new Image();
   image.onload=()=>{setSelfie(shrinkSelfie(image,image.naturalWidth,image.naturalHeight));URL.revokeObjectURL(url);};
   image.onerror=()=>{status.textContent='Não consegui ler essa foto — tente outra.';URL.revokeObjectURL(url);};
   image.src=url;file.value='';
  });
  return {data:()=>form._selfieData||null,stop};
 }
 function signatureFormFields(row,role='patient'){
  const fields=patientFields();
  const professional=role==='professional';
  return `${field('Nome completo *',input('signatoryName',professional?CLINIC_DEFAULTS.professionalName:fields.name,'text','required maxlength="240"'))}${field(professional?'Registro profissional *':'CPF ou documento *',input('signatoryDocument',professional?CLINIC_DEFAULTS.professionalRegistration:fields.cpf,'text','required maxlength="60"'))}${field('Profissional acompanhante *',input('professionalName',CLINIC_DEFAULTS.professionalName,'text','required maxlength="240"'))}<label class="finance-check"><input type="checkbox" name="identityConfirmed" required> Conferi a identidade de quem assina (nome, CPF ou documento e foto do documento, quando disponível).</label>${professional?'<p class="rel-muted">A selfie da paciente já foi registrada na assinatura dela — não precisa repetir.</p>':selfieFields()}<label class="finance-check"><input type="checkbox" name="acceptance" required> ${professional?'Li o documento integral e aceito expressamente este documento.':'A paciente leu o documento integral e aceita expressamente este documento.'}</label><label>Assinatura (dedo, mouse ou caneta) *</label><canvas id="doc-signature-canvas" class="doc-signature-canvas" aria-label="Área de assinatura"></canvas><div class="chart-row-actions"><button type="button" class="btn secondary" id="doc-signature-clear">Limpar assinatura</button></div>`;
 }
 // Termo de imagem na assinatura presencial (Geane, 17/12/2026): o texto
 // sozinho não basta — a paciente responde Sim ou Não em cada destino de
 // divulgação na própria tela de assinar, igual ao link remoto. O uso
 // para acompanhamento clínico vem marcado como obrigatório, sem
 // seletor: é respaldo clínico/prontuário e não é pergunta.
 function imagePurposeSignFields(row,role='patient'){
  const d=row.data;
  if(d.category!=='image-authorization')return '';
  const purposes=d.imageAuthorization?.purposes||{};
  const clinical=`<div class="doc-image-clinical"><span class="doc-image-check" aria-hidden="true">✓</span><p><strong>Registro e acompanhamento clínico (prontuário) — obrigatório.</strong> Autorizo o registro de fotos e vídeos para acompanhar a evolução do tratamento, sem divulgação. Este uso faz parte do atendimento e do prontuário, como respaldo clínico da profissional e da paciente, e não depende de assinalar.</p></div>`;
  if(role!=='patient'){
   const answers=D.IMAGE_PURPOSES.filter(([id])=>id!=='clinical').map(([id,label])=>`<li>${esc(label)}: <strong>${purposes[id]==='granted'?'Sim':purposes[id]==='refused'?'Não':'sem resposta'}</strong></li>`).join('');
   return `<section class="doc-image-purposes"><h4>Uso de imagem — respostas da paciente</h4>${clinical}<ul class="doc-image-answers">${answers}</ul></section>`;
  }
  const questions=D.IMAGE_PURPOSES.filter(([id])=>id!=='clinical').map(([id])=>`<div class="doc-image-question"><span>${esc(D.imagePurposeQuestion(id))} <span aria-hidden="true">*</span></span><span class="doc-image-pills"><label class="doc-image-pill"><input type="radio" name="purpose-${id}" value="granted" ${purposes[id]==='granted'?'checked':''}><span>Sim</span></label><label class="doc-image-pill"><input type="radio" name="purpose-${id}" value="refused" ${purposes[id]==='refused'?'checked':''}><span>Não</span></label></span></div>`).join('');
  return `<section class="doc-image-purposes"><h4>Uso de imagem — responda antes de assinar</h4>${clinical}<p class="rel-muted">Para cada destino de divulgação, responda <strong>Sim</strong> ou <strong>Não</strong>. Responder Não nunca impede o atendimento.</p>${questions}</section>`;
 }
 function readImagePurposes(form,row,role='patient'){
  if(row.data.category!=='image-authorization'||role!=='patient')return null;
  const purposes={clinical:'granted'};
  for(const [id] of D.IMAGE_PURPOSES){
   if(id==='clinical')continue;
   const answer=form.elements['purpose-'+id]?.value||'';
   if(!['granted','refused'].includes(answer))return null;
   purposes[id]=answer;
  }
  return purposes;
 }
 function signModal(row,role='patient'){
  const d=row.data;
  if(ctx.modal((role==='professional'?'Assinar como profissional — ':'Assinar presencialmente — ')+d.title,`<form id="doc-sign-form"><div class="doc-body">${esc(d.body||'')}</div>${imagePurposeSignFields(row,role)}${signatureFormFields(row,role)}<div class="rel-form-actions"><button class="btn primary">Assinar com EstetikSign</button></div></form>`,{force:true})===false)return;
  const form=$('doc-sign-form');let pad=bindSignaturePad();const selfie=bindSelfieCapture(form);(globalThis.requestAnimationFrame||((callback)=>setTimeout(callback,0)))(()=>{pad=bindSignaturePad()||pad;});
  form.onsubmit=event=>{event.preventDefault();
   const imagePurposes=readImagePurposes(form,row,role);
   if(d.category==='image-authorization'&&role==='patient'&&!imagePurposes)return ctx.toast('Responda Sim ou Não em cada pergunta de divulgação do termo de uso de imagem.');
   if(!form.elements.identityConfirmed.checked)return ctx.toast('Confirme a conferência de identidade antes de assinar.');
   if(role==='patient'&&!selfie.data())return ctx.toast('Tire a selfie da paciente no momento de assinar para concluir.');
   if(!pad?.hasStrokes())return ctx.toast('Desenhe a assinatura na área indicada. Não reutilizamos assinaturas antigas.');
   selfie.stop?.();
   ctx.submit(form,'patient-document-sign',{personId:person().id,documentId:row.id,documentVersion:row.version,...(imagePurposes?{imagePurposes}:{}),signature:{name:form.elements.signatoryName.value.trim(),document:form.elements.signatoryDocument.value.trim(),role,identityConfirmed:true,photoCaptured:!!selfie.data(),documentAlternative:false,selfieData:selfie.data()||undefined,signatureData:pad.data(),acceptance:true,professionalName:form.elements.professionalName.value.trim()},requestId:uuid()},role==='professional'?'Assinatura da profissional registrada. Documento concluído.':'Documento assinado com EstetikSign, com selfie registrada.');};
 }
 function remoteModal(row){
  const d=row.data;
  if((d.category==='contract'||isManualDoc(d))&&['draft','awaiting-review'].includes(d.status)){ctx.toast(d.category==='contract'?'Aprove a prévia do contrato antes de enviar para a paciente.':'Confira o documento inteiro e aprove antes de enviar para a paciente.');reviewDocumentModal(row);return;}
  sendWhatsAppSession([row],'documents').catch(error=>ctx.toast(error.message));
 }
 function remoteSignModal(row){
  const link=row.data.remoteLink;
  if(!link||link.status!=='active')return ctx.toast('Este documento não tem link remoto ativo. Envie o link primeiro.');
  if(ctx.modal('Simular assinatura remota — EstetikSign',`<form id="doc-remote-sign-form"><p><strong>${esc(cleanDocTitle(row.data.title))}</strong></p><p class="rel-muted">Link válido até ${fmt(link.expiresOn)} · canal ${esc(link.channel)}. Na prévia, o código gerado aparece aqui apenas para simular o recebimento pela paciente — na versão definitiva, o código só chega ao contato validado da paciente.</p><p>Código de uso único (prévia): <strong>${esc(link.code)}</strong></p>${field('Link (token) *',`<input name="token" value="${esc(link.token)}" readonly>`)}${field('Código de 6 dígitos *',input('code','','text','required maxlength="6" inputmode="numeric" placeholder="000000"'))}${imagePurposeSignFields(row,'patient')}${signatureFormFields(row)}<div class="rel-form-actions"><button class="btn primary">Assinar remotamente</button></div></form>`)===false)return;
  const form=$('doc-remote-sign-form'),pad=bindSignaturePad(),selfie=bindSelfieCapture(form);
  form.onsubmit=event=>{event.preventDefault();
   const imagePurposes=readImagePurposes(form,row,'patient');
   if(row.data.category==='image-authorization'&&!imagePurposes)return ctx.toast('Responda Sim ou Não em cada pergunta de divulgação do termo de uso de imagem.');
   if(!form.elements.identityConfirmed.checked)return ctx.toast('Confirme a conferência de identidade antes de assinar.');
   if(!selfie.data())return ctx.toast('Tire a selfie da paciente no momento de assinar para concluir.');
   if(!pad?.hasStrokes())return ctx.toast('Desenhe a assinatura na área indicada.');
   selfie.stop?.();
   ctx.submit(form,'patient-document-remote-sign',{personId:person().id,documentId:row.id,documentVersion:row.version,token:form.elements.token.value,code:form.elements.code.value.trim(),...(imagePurposes?{imagePurposes}:{}),signature:{name:form.elements.signatoryName.value.trim(),document:form.elements.signatoryDocument.value.trim(),role:'patient',identityConfirmed:true,photoCaptured:true,documentAlternative:false,selfieData:selfie.data(),signatureData:pad.data(),acceptance:true,professionalName:form.elements.professionalName.value.trim()},requestId:uuid()},'Documento assinado remotamente com EstetikSign, com selfie registrada.');};
 }
 function physicalModal(row){
  const d=row.data;
  if(ctx.modal('Anexar versão física assinada',`<form id="doc-physical-form"><p><strong>${esc(cleanDocTitle(d.title))}</strong></p><p class="rel-muted">Para documentos assinados no papel: digitalize, anexe e registre quem conferiu. Nenhuma evidência eletrônica é atribuída a quem não passou pelo processo.</p>${field('Nome do signatário *',input('name',patientFields().name,'text','required maxlength="240"'))}${field('Data real da assinatura *',input('signedOn',today(),'date','required'))}${field('Quem conferiu a versão assinada *',input('checkedBy',CLINIC_DEFAULTS.professionalName,'text','required maxlength="240"'))}${field('Nome do arquivo digitalizado *',input('attachmentName','','text','required maxlength="240" placeholder="Ex.: contrato-assinado.pdf"'))}<div class="rel-form-actions"><button class="btn primary">Registrar assinatura física</button></div></form>`)===false)return;
  const form=$('doc-physical-form');
  form.onsubmit=event=>{event.preventDefault();
   ctx.submit(form,'patient-document-physical',{personId:person().id,documentId:row.id,documentVersion:row.version,role:'patient',name:form.elements.name.value.trim(),signedOn:form.elements.signedOn.value,checkedBy:form.elements.checkedBy.value.trim(),attachmentName:form.elements.attachmentName.value.trim(),requestId:uuid()},'Assinatura física registrada e conferida.');};
 }
 function evidenceModal(row){
  const d=row.data;
  const signatures=d.signatures||[];
  const signature=signatures.at(-1);
  const signatureBlocks=signatures.map(sig=>`<article class="doc-signature-evidence"><h4>${esc(sig.name)} · ${esc(D.signatoryRoleLabel(sig.role||'patient'))}</h4><dl class="doc-evidence"><div><dt>Modalidade</dt><dd>${esc(D.signatureModalityLabel(sig.modality))} · ${esc(sig.method||'')}</dd></div><div><dt>Data e hora</dt><dd>${fmt(sig.signedOn)} · ${esc(sig.signedAt||'')}</dd></div><div><dt>Selfie ao assinar</dt><dd>${sig.selfieData?'Registrada ✓ (foto abaixo, só a clínica vê)':sig.photoCaptured?'Fotografia registrada (sem a foto guardada — assinatura antiga)':'Sem selfie registrada'}</dd></div>${sig.selfieHash?`<div><dt>Hash da selfie</dt><dd><code>${esc(sig.selfieHash)}</code></dd></div>`:''}<div><dt>IP e dispositivo</dt><dd>${esc(sig.ip||'—')} · ${esc(sig.userAgent||'—')}</dd></div></dl>${sig.selfieData?`<img class="doc-selfie-proof" src="${sig.selfieData}" alt="Selfie de ${esc(sig.name)} no momento da assinatura">`:''}${sig.signatureData?`<img class="doc-signature-proof" src="${sig.signatureData}" alt="Assinatura desenhada de ${esc(sig.name)}">`:''}</article>`).join('');
  if(ctx.modal('Relatório de evidências — EstetikSign',`<div><p><strong>${esc(cleanDocTitle(d.title))}</strong> · identificador <code>${esc(row.id)}</code></p>${signature?`<dl class="doc-evidence"><div><dt>Hash SHA-256</dt><dd><code>${esc(signature.hash||d.hash||'—')}</code></dd></div><div><dt>Código de verificação</dt><dd><strong>${esc(d.verificationCode||'—')}</strong></dd></div></dl>${signatureBlocks}`:'<p class="rel-muted">Nenhuma assinatura registrada neste documento.</p>'}<h4>Cronologia</h4><ol>${(d.audit||[]).map(event=>`<li>${event.on?fmt(event.on):'Sem data'} · ${esc(event.by||'')} · ${esc(event.action||'')} — ${esc(event.note||'')}</li>`).join('')||'<li>Sem eventos registrados.</li>'}</ol><p class="rel-muted">Selfie, IP e assinatura desenhada, juntos, são a prova de quem assinou e quando. Isoladamente, nenhum deles comprova definitivamente a identidade, e o EstetikSign não é certificado ICP-Brasil.</p></div>`)===false)return;
 }
 function verifyModal(){
  if(ctx.modal('Verificar autenticidade — EstetikSign',`<form id="doc-verify-form"><p class="rel-muted">Informe o código único do documento (formato EST-XXXX-XXXX-XXXX). A verificação mostra apenas dados públicos de autenticidade — sem foto, sem dados clínicos, sem CPF completo e sem o conteúdo do documento.</p>${field('Código de verificação *',input('code','','text','required maxlength="20" placeholder="EST-0000-0000-0000"'))}<div class="rel-form-actions"><button class="btn primary">Verificar documento</button></div><div id="doc-verify-result"></div></form>`)===false)return;
  const form=$('doc-verify-form');
  form.onsubmit=async event=>{event.preventDefault();
   const resultEl=$('doc-verify-result');resultEl.innerHTML='<p class="rel-muted">Verificando…</p>';
   try{const result=await ctx.api('patient-document-verify&code='+encodeURIComponent(form.elements.code.value.trim().toUpperCase()));
    resultEl.innerHTML=`<div class="doc-verify-result"><h4>Documento autêntico</h4><p><strong>${esc(result.title||'')}</strong> · ${esc(result.category?D.documentCategoryLabel(result.category):'')} · ${esc(result.status?D.documentStatusLabel(result.status):'')}</p><p>Signatário: ${esc(result.signatoryName||'')} · documento ${esc(result.maskedDocument||'')}</p><p>Modalidade: ${esc(result.modality?D.signatureModalityLabel(result.modality):'—')} · assinado em ${result.signedOn?fmt(result.signedOn):'—'}</p><p>Hash SHA-256: <code>${esc(result.hash||'')}</code></p></div>`;}
   catch(error){resultEl.innerHTML=`<p class="rel-notice error">${esc(error.message||'Código não encontrado.')}</p>`;}};
 }
 function sessionNewModal(){
  const signable=documents().filter(row=>D.DOCUMENT_SIGNABLE_STATUSES.includes(row.data.status)||row.data.status==='awaiting-signature');
  if(!signable.length)return ctx.toast('Nenhum documento aguardando assinatura para incluir numa sessão.');
  if(ctx.modal('Nova sessão de assinatura',`<form id="doc-session-form">${field('Título da sessão *',input('title','Sessão de assinatura — '+fmt(today()),'text','required maxlength="240"'))}${field('Modalidade *',`<select name="mode" required><option value="presential">Presencial — no dispositivo da clínica</option><option value="remote">Remota — link seguro</option></select>`)}<h4>Documentos da sessão</h4>${signable.map((row,index)=>`<label class="finance-check"><input type="checkbox" name="doc-${index}" checked> ${esc(cleanDocTitle(row.data.title))} · ${esc(D.documentCategoryLabel(row.data.category))}</label>`).join('')}${field('Nome do signatário *',input('signatoryName',patientFields().name,'text','required maxlength="240"'))}${field('CPF ou documento *',input('signatoryDocument',patientFields().cpf,'text','required maxlength="60"'))}<div class="rel-form-actions"><button class="btn primary">Abrir sessão</button></div></form>`)===false)return;
  const form=$('doc-session-form');
  form.onsubmit=event=>{event.preventDefault();
   const documentIds=signable.filter((row,index)=>form.elements['doc-'+index]?.checked).map(row=>row.id);
   if(!documentIds.length)return ctx.toast('Escolha ao menos um documento para a sessão.');
   const data={title:form.elements.title.value.trim(),mode:form.elements.mode.value,status:'open',documentIds,signatory:{name:form.elements.signatoryName.value.trim(),document:form.elements.signatoryDocument.value.trim(),role:'patient'},events:[{on:today(),by:'Equipe',action:'sessao-aberta',note:'Sessão de assinatura aberta com '+documentIds.length+' documento(s).'}]};
   ctx.submit(form,'patient-chart-save',ctx.request(null,'signature-session',data),'Sessão de assinatura aberta.');};
 }
 function sessionOpenModal(row){
  const d=row.data;
  const docs=d.documentIds.map(id=>documents().find(item=>item.id===id)).filter(Boolean);
  const allSigned=docs.length&&docs.every(item=>item.data.status==='signed');
  if(ctx.modal('Sessão de assinatura — '+d.title,`<div>${docs.map(item=>`<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(item.data.title)}</h4><p>${esc(D.documentCategoryLabel(item.data.category))}</p></div><div class="chart-record-actions">${docStatusChip(item)}</div></header><div class="chart-row-actions">${item.data.status==='signed'?`<button type="button" class="rel-link" data-doc-evidence="${esc(item.id)}">Relatório de evidências</button>`:`<button type="button" class="btn primary" data-doc-sign="${esc(item.id)}">Assinar presencial</button><button type="button" class="btn secondary" data-doc-remote="${esc(item.id)}">Enviar no WhatsApp da paciente</button>`}</div></article>`).join('')||'<p class="rel-muted">Nenhum documento nesta sessão.</p>'}${allSigned?'<p class="rel-notice">Todos os documentos desta sessão foram assinados.</p>':''}<div class="rel-form-actions"><button type="button" class="btn secondary" data-doc-session-close="${esc(row.id)}" ${allSigned?'':'disabled'}>Concluir sessão</button></div></div>`)===false)return;
  // O modal vive no editor, fora do listener de cliques da ficha:
  // liga os botões da sessão ao mesmo handleClick dos documentos.
  ctx.editor?.querySelectorAll('[data-doc-evidence],[data-doc-sign],[data-doc-remote],[data-doc-session-close]').forEach(button=>button.addEventListener('click',()=>handleClick(button)));
 }
 async function closeSession(row){
  const data={...row.data,status:'completed',completedOn:today(),events:[...(row.data.events||[]),{on:today(),by:'Equipe',action:'sessao-concluida',note:'Sessão concluída; todos os documentos assinados.'}]};
  await ctx.saved('patient-chart-save',{personId:person().id,id:row.id,version:row.version,kind:'signature-session',data,requestId:uuid()},'Sessão concluída.');
  ctx.editor.close();ctx.setTab('documentos');
 }
 function newDocumentModal(category='contract'){
  if(!templates){loadTemplates().then(()=>newDocumentModal(category));return;}
  if(ctx.modal('Novo documento',`<form id="doc-new-form">${field('Categoria *',`<select name="category" required>${options(D.DOCUMENT_CATEGORIES,category)}</select>`)}${field('Modelo *',`<select name="templateId" required id="doc-new-template"></select>`)}${field('Título *',input('title','','text','required maxlength="240"'))}<div class="rel-form-actions"><button class="btn primary">Criar rascunho</button></div></form>`)===false)return;
  const form=$('doc-new-form');
  // Trocar o modelo NÃO pode reconstruir a lista: innerHTML novo volta
  // para a primeira opção (bioestimulador) e apaga a escolha dela.
  const refreshTemplates=()=>{const previous=form.elements.templateId.value;const rows=templateOptions(form.elements.category.value);form.elements.templateId.innerHTML=rows.map(template=>`<option value="${esc(template.id)}">${esc(template.name)} · v${esc(template.version||1)}</option>`).join('')||'<option value="">Nenhum modelo nesta categoria</option>';if(rows.some(template=>template.id===previous))form.elements.templateId.value=previous;const selected=(templates||[]).find(row=>row.id===form.elements.templateId.value);if(selected)form.elements.title.value=selected.name;};
  form.elements.category.addEventListener('change',()=>{form.elements.templateId.value='';refreshTemplates();});
  form.elements.templateId.addEventListener('change',()=>{const selected=(templates||[]).find(row=>row.id===form.elements.templateId.value);if(selected)form.elements.title.value=selected.name;});
  refreshTemplates();
  form.onsubmit=event=>{event.preventDefault();
   const category=form.elements.category.value;
   const chosenTemplate=(templates||[]).find(row=>row.id===form.elements.templateId.value);
   if(chosenTemplate&&D.isManualFieldsTemplate&&D.isManualFieldsTemplate(chosenTemplate)){generateManualDocument(chosenTemplate,form.elements.title.value.trim()||chosenTemplate.name).catch(error=>ctx.toast(error.message));return;}
   if(category==='contract'){ctx.editor.close();contractModal();return;}
   if(category==='anamnesis'){ctx.editor.close();anamnesisFillModal();return;}
   if(category==='consent'){const chosen=form.elements.templateId.value;ctx.editor.close();consentModal(chosen);return;}
   if(category==='image-authorization'){ctx.editor.close();authEditorModal();return;}
   const template=(templates||[]).find(row=>row.id===form.elements.templateId.value);
   if(!template)return ctx.toast('Escolha um modelo para criar o documento.');
   const rendered=D.renderDocumentBody(template,{patient:patientFields(),clinic:CLINIC_DEFAULTS,contract:null,planning:null,ledger:null,today:today()});
   const data={category,title:form.elements.title.value.trim(),templateId:template.id,templateVersion:template.version||null,status:'awaiting-review',body:rendered.body,fields:D.resolveDocumentFields?D.resolveDocumentFields(template,{patient:patientFields(),clinic:CLINIC_DEFAULTS}).values:{},clauses:(template.clauses||[]).map(clause=>({title:clause.title,text:clause.text,included:!clause.optional})),missingFields:rendered.missing,signatories:templateSignatories(template),signatures:[],modality:null,verificationCode:null,hash:null,versionHistory:[],audit:[{on:today(),by:'Equipe',action:'gerado',note:'Documento criado a partir do modelo '+template.name+'.'}]};
   ctx.submit(form,'patient-chart-save',ctx.request(null,'patient-document',data),'Documento criado em rascunho. Revise antes de liberar para assinatura.');};
 }
 function render(){
  if(!templates&&!templatesLoading)loadTemplates().then(()=>ctx.setTab('documentos'));
  if(view.mode==='anamnesis')return anamnesisView();
  if(view.mode==='templates')return templatesView();
  if(view.mode==='contracts'||view.mode==='authorizations')return contractsView();
  if(view.mode==='terms')return termsView();
  if(view.mode==='post')return postView();
  if(view.mode==='signatures')return signaturesView();
  return overviewView();
 }
 function bind(){
  const form=$('doc-filter-form');
  if(form)form.onsubmit=event=>{event.preventDefault();view={...view,category:form.elements.category.value,status:form.elements.status.value,query:form.elements.query.value.trim()};ctx.setTab('documentos');};
 }
 function handleClick(target){
  const byAttr=(name)=>target.closest(`[data-doc-${name}]`);
  const viewButton=byAttr('view');
  if(viewButton){const mode=viewButton.getAttribute('data-doc-view');if(DOC_VIEWS.some(([id])=>id===mode))setView(mode);return true;}
  const findDoc=(name)=>{const element=byAttr(name);if(!element)return null;return documents().find(row=>row.id===element.getAttribute('data-doc-'+name))||null;};
  const viewDoc=findDoc('view-doc');if(viewDoc){viewDocumentModal(viewDoc);return true;}
  const printDoc=findDoc('print');if(printDoc){printDocument(printDoc);return true;}
  const editDoc=findDoc('edit');if(editDoc){editDocumentModal(editDoc);return true;}
  const reviewDoc=findDoc('review');if(reviewDoc){reviewDocumentModal(reviewDoc);return true;}
  const resendDoc=findDoc('edit-resend');if(resendDoc){reviewDocumentModal(resendDoc,{resend:true});return true;}
  const signDoc=findDoc('sign');if(signDoc){signModal(signDoc);return true;}
  const remoteDoc=findDoc('remote');if(remoteDoc){remoteModal(remoteDoc);return true;}
  const remoteSignDoc=findDoc('remote-sign');if(remoteSignDoc){remoteSignModal(remoteSignDoc);return true;}
  const physicalDoc=findDoc('physical');if(physicalDoc){physicalModal(physicalDoc);return true;}
  const evidenceDoc=findDoc('evidence');if(evidenceDoc){evidenceModal(evidenceDoc);return true;}
  const addendumDoc=findDoc('addendum');if(addendumDoc){addendumModal(addendumDoc);return true;}
  const historyDoc=findDoc('history');if(historyDoc){historyModal(historyDoc);return true;}
  const archiveDoc=findDoc('archive');if(archiveDoc){archiveDocument(archiveDoc);return true;}
  const sessionDoc=findDoc('session-open');if(sessionDoc){sessionOpenModal(sessionDoc);return true;}
  if(byAttr('new')){newDocumentModal();return true;}
  if(byAttr('contract-new')){loadTemplates().then(()=>contractModal());return true;}
  if(byAttr('post-new')){newDocumentModal('post-guidance');return true;}
  if(byAttr('new-consent')){consentModal();return true;}
  if(byAttr('archive-duplicates')){archiveDuplicateDocuments().catch(error=>ctx.toast(error.message));return true;}
  if(byAttr('delete-unsigned')){deleteUnsignedDocumentsModal();return true;}
  if(byAttr('cycle-generate')){generateCycleDocuments().then(()=>ctx.setTab('documentos')).catch(error=>ctx.toast(error.message));return true;}
  if(byAttr('cycle-confer')){conferModal();return true;}
  if(byAttr('cycle-send-wa')){sendWhatsAppSession(unsignedCycleDocuments(),'documents').catch(error=>ctx.toast(error.message));return true;}
  if(byAttr('cycle-anamnesis-wa')){anamnesisWhatsApp().catch(error=>ctx.toast(error.message));return true;}
  const professionalDoc=findDoc('cycle-sign-professional');if(professionalDoc){signModal(professionalDoc,'professional');return true;}
  if(byAttr('prepare')){prepareModal();return true;}
  if(byAttr('anamnesis-fill')){anamnesisFillModal();return true;}
  if(byAttr('anamnesis-review')){anamnesisReviewModal();return true;}
  if(byAttr('auth-edit')){authEditorModal();return true;}
  if(byAttr('auth-revoke')){authRevokeModal();return true;}
  if(byAttr('session-new')){sessionNewModal();return true;}
  if(byAttr('verify')){verifyModal();return true;}
  if(byAttr('template-new')){templateEditorModal(null);return true;}
  const generateTemplate=byAttr('template-generate');if(generateTemplate){const template=(templates||[]).find(row=>row.id===generateTemplate.getAttribute('data-doc-template-generate'));if(template)generateManualDocument(template).catch(error=>ctx.toast(error.message));return true;}
  const previewTemplate=byAttr('template-preview');if(previewTemplate){const template=(templates||[]).find(row=>row.id===previewTemplate.getAttribute('data-doc-template-preview'));if(template)templatePreviewModal(template);return true;}
  const editTemplate=byAttr('template-edit');if(editTemplate){const template=(templates||[]).find(row=>row.id===editTemplate.getAttribute('data-doc-template-edit'));if(template)templateEditorModal(template);return true;}
  const duplicateTemplate=byAttr('template-duplicate');if(duplicateTemplate){const template=(templates||[]).find(row=>row.id===duplicateTemplate.getAttribute('data-doc-template-duplicate'));if(template)templateEditorModal({...template,id:undefined,name:template.name+' (cópia)',version:1});return true;}
  const archiveTemplate=byAttr('template-archive');if(archiveTemplate){const template=(templates||[]).find(row=>row.id===archiveTemplate.getAttribute('data-doc-template-archive'));if(template)ctx.saved('document-template-save',{id:template.id,version:template.version,requestId:uuid(),data:{...template,active:false}},'Modelo arquivado.').then(async()=>{await loadTemplates(true);ctx.setTab('documentos');});return true;}
  const restoreTemplate=byAttr('template-restore');if(restoreTemplate){const template=(templates||[]).find(row=>row.id===restoreTemplate.getAttribute('data-doc-template-restore'));if(template)ctx.saved('document-template-save',{id:template.id,version:template.version,requestId:uuid(),data:{...template,active:true}},'Modelo reativado.').then(async()=>{await loadTemplates(true);ctx.setTab('documentos');});return true;}
  const closeSessionButton=byAttr('session-close');if(closeSessionButton){const session=sessions().find(row=>row.id===closeSessionButton.getAttribute('data-doc-session-close'));if(session)closeSession(session);return true;}
  return false;
 }
 return {
  render,bind,handleClick,
  reset(){view={mode:'overview',category:'',status:'',query:''};templates=null;templatesError='';currentPad=null;currentSessionDocs=[];},
  pendingItems,anamnesisAlerts,cycleStatus,openAnamnesisUpdate,prepareConsentTerms,generateCycleDocuments,
 };
}};
