import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {validateDocumentTemplate,buildContractDocument,buildAddendumDocument,applyDocumentSignature,createRemoteLink,consumeRemoteLink,applyPhysicalSignature,verifyDocumentCode,anamnesisAlertsFromResponses} from '../lib/patient-chart-documents.js';
import {buildWorkflow,DEFAULT_ROUTINE,messageDraft} from '../lib/workflow.js';
import {summarizeOperations} from '../lib/operations.js';
import {buildRelationshipState} from '../lib/relationship-engine.js';
import {CRM_STAGES,classifyCrmStage} from '../lib/crm-stages.js';
import {buildFinanceReceivables} from '../lib/finance-receivables.js';
import {buildContractControl,validateContractTerms} from '../lib/contract-control.js';
import {buildFinanceState} from '../lib/finance-engine.js';
import {patientFinancialState,projectFinancialItems,financeCommercialRows} from '../lib/integration.js';
import {validateChartData,chartFingerprint} from '../lib/patient-chart.js';
import {buildPatientChartOverview} from '../lib/patient-chart-overview.js';
import {botoxClubSummary,validateBotoxClubReferences} from '../lib/botox-club.js';
import {validateComboSessionReferences,comboSessionSummary} from '../lib/patient-chart-planning.js';
import {mutateFinance,readPaymentSettings,financeReceiptIdentity} from '../lib/finance-repository.js';
import {buildClinicCatalog,validateClinicCatalogItem,clinicPricingPayload} from '../lib/clinic-settings.js';
import {prepareContractPayment,prepareContractPriceCorrection} from '../lib/patient-chart-contract-payment.js';
import {readFinanceContexts} from '../lib/finance-context.js';
import {displayClinicPayload} from '../lib/display-content.js';
import {proposalQuote,proposalGroup,assertProposalEdit,assertProposalContract,isProposal} from '../lib/proposals.js';
await import('../public/agenda-grade-lib.js');
const {normalizeAgendaEvent,expandRecurrence,findConflicts}=globalThis.GeaneAgendaGrade;

// Persistent preview using only synthetic in-memory storage. No browser driver,
// runtime credentials, SQL execution, production records or external service calls.
const output='private/routine-e2e-2026-11-08/browser',today=process.env.REFINED_PREVIEW_DAY||'2026-11-08',personId=randomUUID(),recordId=randomUUID(),installmentId=randomUUID();
const name='Paciente da ficha de teste',clone=value=>structuredClone(value);
// The pricing source is a local data literal too; never make outbound requests.
const pricingBundle='const model={procedureCatalog:[{sourceRow:1,name:"Peeling sintético"}],pricing:[{sourceRow:1,name:"Peeling sintético",currentPrice:450}]}';
globalThis.fetch=async input=>{const url=new URL(String(input));if(url.origin==='https://painel-precificacao-geane.vercel.app')return new Response(url.pathname==='/'?'<script src="/assets/preview.js"></script>':pricingBundle,{status:200,headers:{'Content-Type':'text/plain'}});throw Error('A prévia fictícia não acessa serviços externos.');};
const db={people:[{id:personId,name,phone:'31987654321',primary_record_id:recordId}],records:[{id:recordId,person_id:personId,version:1,person_version:1,cells:['Em andamento',name,'31987654321','Anotações sintéticas preservadas.','20/10/2026','Interesse de teste'],archived:false,source_id:null}],profiles:[{id:personId,person_id:personId,version:1,contact_preference:'allowed',club_botox:false,club_skin:false,lost:false}],procedures:[],quotes:[],cadences:[],tasks:[],appointments:[{id:randomUUID(),person_id:personId,scheduled_on:'2026-11-06',procedure_name:'Agendamento anterior preservado',status:'scheduled',notes:'Origem da agenda anterior'}],events:[],agendaEvents:[],agendaEventMeta:{},waitlist:[]};
const catalogRows=[],catalogRequests=new Map(),catalogEvents=[],customProtocols=[];
const proposalRequests=new Map();
const agendaRequests=new Map();
const entries=[],history=[],calls=[],failures=[],pageErrors=[],externalRequests=[],checks=[];let expectedConflicts=0,expectedInputRejections=0;
const documentTemplates=[],templateRequests=new Map();
// Modelos/etiquetas/regras do Relacionamento (auditoria 14/12/2026): a
// prévia roda a rota real (lib/relationship-settings-repository.js) sobre
// um clinic_catalog fictício em memória — mesmo contrato de versão e
// idempotência do banco, sem tocar produção.
const {relationshipSettingsRoute}=await import('../lib/relationship-settings-repository.js');
const relCatalogRows=[],relCatalogRequests=new Map();
const relCatalogDb=(strings,...values)=>{
 const sql=strings.join('?');
 if(sql.includes('apply_clinic_catalog')){
  const payload=JSON.parse(values[0]);
  const prior=relCatalogRequests.get(payload.requestId);
  if(prior)return [{result:{...prior,replayed:true}}];
  let row=relCatalogRows.find(item=>item.id===payload.id);
  if((row?.version||0)!==payload.version){const error=Error('O item mudou em outra janela. Atualize antes de salvar');error.code='40001';throw error;}
  if(!row){row={id:payload.id,version:0,data:null};relCatalogRows.push(row);}
  row.data=clone(payload.data);row.version++;
  const result={id:row.id,version:row.version};
  relCatalogRequests.set(payload.requestId,result);
  return [{result}];
 }
 if(sql.includes('WHERE id LIKE')){const prefix=String(values[0]).replace(/%$/,'');return relCatalogRows.filter(row=>row.id.startsWith(prefix)).map(row=>clone(row));}
 if(sql.includes('WHERE id='))return relCatalogRows.filter(row=>row.id===values[0]).map(row=>clone(row));
 throw Error('Consulta fictícia não prevista: '+sql.slice(0,80));
};
const items=[{id:installmentId,kind:'installment',version:1,archived:false,data:{patient:name,description:'Parcelamento sem vínculo',saleDate:'2026-11-01',total:600,downPayment:100,installments:5,paidCount:1,firstDueOn:'2026-11-06'}}];
const deploymentConfig=JSON.parse(await readFile('vercel.json','utf8')),contentSecurityPolicy=deploymentConfig.headers.flatMap(group=>group.headers).find(header=>header.key==='Content-Security-Policy')?.value;
const settings={year:2026,selectedMonth:11,reportMonth:11,catalogs:{paymentMethods:['Pix','Dinheiro','Cartão de crédito'],procedures:['Botox','Preenchimento']}};
const session={user:{id:'chart-browser-qa',name:'Verificação isolada'},permissions:{read:true,write:true,manage:true,settings:true,export:true}};
const check=(label,value=true)=>{assert(value,label);checks.push(label);};
const relation=()=>{
 const state=buildRelationshipState({...db,chartActivities:entries,installments:items.filter(row=>row.kind==='installment'),clinicCatalog:catalogRows},today,new Date(today+'T15:00:00-03:00'));
 state.stages=CRM_STAGES;
 state.patients=state.patients.map(patient=>{
  const own=rows=>rows.filter(row=>row.person_id===patient.id);
  const record=own(db.records).find(row=>!row.archived),manual=CRM_STAGES.find(stage=>stage.label===record?.cells[0]);
  const crm_stage=manual?{...manual,manual:true,reason:'Fase fictícia selecionada.'}:classifyCrmStage(patient,{records:own(db.records),tasks:own(db.tasks),events:own(db.events),entries:own(entries),today});
  return {...patient,crm_stage,stage_version:record?.person_version??1,relationship_profile:clone(db.profiles.find(row=>row.person_id===patient.id))};
 });
 return state;
};
const finances=(url=null)=>{
 const patients=relation().patients,projected=projectFinancialItems(items,{patients,procedures:db.procedures,contracts:entries.filter(row=>row.kind==='contract'),contextEntries:entries});
 const commercialRows=financeCommercialRows(projected,{entries,contracts:entries.filter(row=>row.kind==='contract'),quotes:db.quotes,patients,today});
 const state=buildFinanceState(projected,settings,{today,year:Number(url?.searchParams.get('year')||2026),month:Number(url?.searchParams.get('month')||11),commercialRows});
 return {...state,receivables:buildFinanceReceivables(state),patients,settingsVersion:paymentSettingsVersion};
};
const chart=(id=personId)=>{
 const own=entries.filter(e=>e.person_id===id),procedures=db.procedures.filter(row=>row.person_id===id);
 const linked=items.filter(row=>row.data.personId===id),installments=linked.filter(row=>row.kind==='installment');
 const inputs={entries:own,procedures,installments,revenue:items.filter(row=>row.kind==='revenue'&&(row.data.personId===id||!row.data.personId&&installments.some(item=>item.id===row.data.installmentId))),today};
 const contractControl=buildContractControl(inputs);
 return {personId:id,entries:clone(own),history:clone(history.filter(e=>e.person_id===id)),comboSummary:comboSessionSummary(own,procedures),botoxClub:botoxClubSummary(own,installments),contractControl,patientOverview:buildPatientChartOverview({...inputs,contractControl,legacyAppointments:db.appointments.filter(row=>row.person_id===id)})};
};
const detail=(id=personId)=>{const state=relation(),patient=state.patients.find(row=>row.id===id),financial=patientFinancialState(finances(),id);return {patient,records:clone(db.records.filter(row=>row.person_id===id)),procedures:db.procedures.filter(row=>row.person_id===id).map(row=>({...row,financeReceipt:financial.items.find(item=>item.data.crmProcedureId===row.id)||null})),quotes:clone(db.quotes.filter(row=>row.person_id===id)),appointments:clone(db.appointments.filter(row=>row.person_id===id)),tasks:state.tasks.filter(row=>row.person_id===id),cadences:clone(db.cadences.filter(row=>row.person_id===id)),history:clone(history.filter(e=>e.person_id===id)),financial};};
const base=()=>({revision:'chart-synthetic',today,session,records:clone(db.records),relatedRecords:[],sources:clone(sourceFixtures),lists:[{id:'maintenance',name:'Manutenção e acompanhamento de pacientes',primary_source_id:sourceFixtures[0].id,source_ids:sourceFixtures.map(s=>s.id)}],headers:['Status','Nome','Telefone','Observações','Último contato','Interesse'],workflow:buildWorkflow({records:db.records,sources:sourceFixtures,people:db.people,conversations:[],workflowEvents:[],setting:{version:1,value:DEFAULT_ROUTINE}},today),users:[{id:ownerId,name:'Willian',active:true}]});
const stale=()=>{const error=Error('Este registro mudou em outra janela. Atualize a ficha.');error.status=409;throw error;};
function saveEntry(body){
 assert(db.people.some(row=>row.id===body.personId),'Paciente fictícia não encontrada.');let row=entries.find(row=>row.id===body.id);if(row&&row.version!==body.version)stale();
 const normalized=validateChartData(body.kind,body.data,{today});if(['budget','planning'].includes(body.kind)&&normalized.items)assertProposalEdit(row?.data,normalized);
 if(normalized.mode==='botox-club'||normalized.botoxClubId)validateBotoxClubReferences(normalized,{entries:entries.filter(row=>row.person_id===body.personId),installments:items.filter(row=>row.data?.personId===body.personId),currentId:body.id,personId:body.personId});
 if(body.kind==='combo-session')validateComboSessionReferences(normalized,{personId:body.personId,entries,procedures:db.procedures,currentId:body.id});
 if(!row){assert.equal(body.version??0,0);row={id:body.id||randomUUID(),person_id:body.personId,kind:body.kind,version:0,archived:false,created_at:new Date().toISOString()};entries.push(row);}
 row.version++;row.data=clone(normalized);row.updated_at=new Date().toISOString();history.unshift({id:randomUUID(),person_id:body.personId,kind:row.kind,title:'Ficha atualizada',created_at:row.updated_at,payload:{after:clone(row)}});return row;
}
function saveProcedure(body){
 const patientId=body.personId||personId;
 let row=db.procedures.find(row=>row.id===body.id);if(row&&row.version!==body.version)stale();
 if(!row){row={id:body.id||randomUUID(),person_id:patientId,version:0};db.procedures.push(row);}
 Object.assign(row,{procedure_key:body.procedureKey,performed_on:body.performedOn,maintenance_on:body.maintenanceOn||null,amount:body.amount??null,notes:body.notes||'',manual_steps:body.manualSteps||[],status:body.status||'active',version:row.version+1});
 const metadata=entries.find(entry=>entry.kind==='procedure-detail'&&entry.id===row.id);saveEntry({id:row.id,kind:'procedure-detail',personId:patientId,version:metadata?.version||0,data:{...body.chartData,procedureId:row.id}});
 if(body.receiptData){const existing=items.find(item=>item.id===row.id);if(existing){existing.version++;existing.data={...clone(body.receiptData),personId:patientId,crmProcedureId:row.id,sale:row.amount};}else items.push({id:row.id,kind:'revenue',version:1,archived:false,data:{...clone(body.receiptData),personId:patientId,crmProcedureId:row.id,sale:row.amount}});}
 for(const data of body.additionalReceipts||[])items.push({id:randomUUID(),kind:'revenue',version:1,archived:false,data:{...clone(data),personId:patientId,chartProcedureId:row.id,sale:0,quoted:0}});
 return row;
}
async function legacyApi(action,body,url){
 if(action==='recovery-status')return {configured:true,retentionDays:30,backups:[{id:randomUUID(),status:'complete',created_at:today+'T06:00:00Z',completed_at:today+'T06:01:00Z',verified_at:today+'T06:01:00Z',mode:'daily',actor_name:'Rotina automática',counts:{records:db.records.length},size_bytes:23456,cipher_sha256:'a'.repeat(64)}]};
 if(action==='operations-summary'){const w=base().workflow;return summarizeOperations({...w,people:db.people,conversations:[]},today,[{id:ownerId,name:'Willian responsável pela continuidade e acompanhamento dos pacientes'}]);}
 if(action==='finance-history')return {events:[]};
 if(action==='history')return {events:history};
 if(action==='finance-source'){const requested=url.searchParams.get('sheet')||'LANÇAMENTOS',sheets=['LANÇAMENTOS','RESUMO ANUAL','PARCELAMENTOS DAS PACIENTES'].map(name=>({name,dimension:'A1:Q42',maxRow:42,maxColumn:17,nonemptyCount:3,formulaCount:1}));return {source:{name:'Planilha original de controle financeiro preservada.xlsx'},sheets,sheet:{...sheets.find(s=>s.name===requested),cells:[{address:'A1',value:'Nome da paciente e descrição de um procedimento com conteúdo completo',numberFormat:'Geral'},{address:'M31',value:'=SUMIFS(LANÇAMENTOS!$M$3:$M$800;LANÇAMENTOS!$A$3:$A$800;A1)',cached:3245.6789,numberFormat:'R$ #,##0.00',comment:{text:'Conferir o resultado completo preservado e o vínculo com a ficha.'}},{address:'Q42',value:'Detalhe original com uma observação longa e espaços preservados para consulta sem perda dos dados.',cached:'',numberFormat:'Texto'}],totalCells:3,offset:0,nextOffset:null}};}
 if(action==='list')return base();if(action==='sync')return {revision:'chart-synthetic',today,session};if(action==='procedure-pricing')return {items:[{id:'skin-club',name:'Clube da Pele em Dia',procedureKey:'other',price:1200,sessions:null,isCombo:false,source:'https://painel-precificacao-geane.vercel.app/'},{id:'botox-club',name:'Clube do Botox',procedureKey:'botox',price:2400,sessions:null,isCombo:false,source:'https://painel-precificacao-geane.vercel.app/'},{id:'hair-combo',name:'Combo capilar',procedureKey:'hair',price:1600,sessions:null,isCombo:false,source:'https://painel-precificacao-geane.vercel.app/'}],source:'https://painel-precificacao-geane.vercel.app/'};
 if(action==='relationship-state')return relation();if(action==='relationship-patient')return detail();if(action==='finance-state')return finances();if(action==='patient-chart')return chart();
 if(action==='patient-chart-document'){const row=entries.find(row=>row.id===url.searchParams.get('id'));assert(row&&row.kind==='document');return {document:row.data,...row.data};}
 if(action==='patient-chart-save'){const row=saveEntry(body);return {ok:true,result:{id:row.id,version:row.version},chart:chart(body.personId)};}
 if(action==='patient-chart-archive'){const row=entries.find(row=>row.id===body.id);assert(row);if(row.version!==body.version)stale();row.archived=true;row.version++;return {ok:true,result:{id:row.id,version:row.version},chart:chart()};}
 if(action==='patient-chart-procedure'){const row=saveProcedure(body);return {ok:true,result:{id:row.id,version:row.version},chart:chart(),detail:detail()};}
 if(action==='patient-chart-perform'){
  const budget=entries.find(row=>row.id===body.id);assert(budget&&budget.kind==='budget');if(budget.version!==body.version)stale();const line=budget.data.items.find(row=>row.id===body.itemId);assert(line&&line.status!=='performed');if(budget.data.mode==='proposal')throw Error('Contrate este item pelo orçamento antes de realizar.');const quote=proposalQuote(budget,body.itemId),row=saveProcedure({...body.procedure,amount:quote.quotedAmount,personId});line.status='performed';line.procedureId=row.id;budget.version++;return {ok:true,result:{id:row.id},chart:chart(),detail:detail()};
 }
 if(action==='finance-save'){
  assert(['installment','revenue'].includes(body.kind));let row=items.find(row=>row.id===body.id);if(row&&row.version!==body.version)stale();
  if(!row){row={id:body.id||randomUUID(),kind:'installment',version:0,archived:false};items.push(row);}row.version++;row.data=clone(body.data);if(Object.hasOwn(body,'patientLinkId')){if(body.patientLinkId){row.data.personId=body.patientLinkId;row.data.patient=relation().patients.find(p=>p.id===body.patientLinkId)?.name||row.data.patient;}else delete row.data.personId;}
  if(body.receiptData)items.push({id:randomUUID(),kind:'revenue',version:1,archived:false,data:{...clone(body.receiptData),personId,sale:0,quoted:0,installmentId:row.id,installmentReceipt:'installment:'+row.data.paidCount}});
  return {ok:true,result:{id:row.id,version:row.version}};
 }

 if(action==='relationship-save'){const p=db.profiles.find(p=>p.person_id===body.personId);assert.equal(p.version,body.version);for(const [key,target]of [['categoryOverride','category_override'],['clubBotox','club_botox'],['clubSkin','club_skin'],['contactPreference','contact_preference'],['totalSpent','total_spent']])if(Object.hasOwn(body,key))p[target]=body[key];p.version++;return {ok:true};}
 if(action==='relationship-ai')return {text:body.currentMessage||'Sugestão sintética',source:'template',available:false,editable:true,automaticSending:false};
 if(action==='relationship-start'){const cadence={id:randomUUID(),person_id:body.personId,version:1,kind:body.kind,status:'active',started_on:today,payload:{offer_key:body.offerKey||null,offer_name:body.offerName||''}};db.cadences.push(cadence);db.tasks.push({id:randomUUID(),person_id:body.personId,cadence_id:cadence.id,version:1,kind:body.kind,step_key:body.kind,step_index:0,scheduled_on:body.scheduledOn,status:'pending',reason:body.reason});return {ok:true};}
 if(action==='relationship-task'){const t=db.tasks.find(t=>t.id===body.id);assert(t);assert.equal(t.version,body.version);const cadence=db.cadences.find(c=>c.id===t.cadence_id);if(body.action==='edit'){t.scheduled_on=body.scheduledOn;t.scheduled_at=body.scheduledAt||null;t.message=body.message;if(body.offerKey){cadence.payload={...cadence.payload,offer_key:body.offerKey,offer_name:body.offerName||''};}}
 else if(body.action==='cancel'){t.status='cancelled';t.cancel_reason=body.notes||body.reason||'';}
 else if(body.action==='sent'){t.status='sent';t.sent_on=today;t.sent_at=today+'T15:00:00-03:00';t.message=body.message;}
 else if(body.action==='later'){t.scheduled_on=body.date;cadence.status='paused';cadence.manual_resume_on=body.date;}
 else if(body.action==='respond'){cadence.response=body.outcome;cadence.last_response_on=today;db.profiles.find(p=>p.person_id===t.person_id).last_response_on=today;t.response=body.outcome;t.response_on=today;t.response_notes=body.notes||'';if(body.outcome==='scheduled'){cadence.appointment_on=body.appointmentOn;db.appointments.push({id:randomUUID(),person_id:t.person_id,scheduled_on:body.appointmentOn,status:'scheduled',procedure_name:'Agenda combinada no contato'});}else if(body.outcome==='wait'){cadence.status='paused';cadence.manual_resume_on=body.date;t.scheduled_on=body.date;}else if(body.outcome==='no_interest')db.profiles.find(p=>p.person_id===t.person_id).contact_preference='no_interest';else if(body.outcome==='do_not_contact'){const p=db.profiles.find(p=>p.person_id===t.person_id);p.contact_preference='do_not_contact';p.lost=true;}}
 else throw Error('Unexpected synthetic task action '+body.action);t.version++;history.unshift({id:randomUUID(),person_id:t.person_id,kind:'task:'+body.action,title:body.action==='cancel'?'Contato cancelado':body.action==='respond'?'Resposta registrada':'Contato atualizado',notes:body.notes||'',outcome:body.outcome,occurred_at:today+'T15:00:00-03:00'});return {ok:true};}
 if(action==='update'){const row=db.records[0];if(row.version!==body.version)stale();row.cells=clone(body.cells);row.version++;return clone(row);}
 throw Error('Unexpected synthetic API operation: '+action);
}

const baseline=false;
const ownerId=randomUUID(),sourceFixtures=[{id:randomUUID(),sheet_name:'Lista de manutenção e acompanhamento da clínica',file_kind:'xlsx',populated_count:8,blank_count:0,file_sha256:'b'.repeat(64)}];
for(let i=0;i<5;i++){if(i){const id=randomUUID(),rid=randomUUID();db.people.push({id,name:'Paciente '+i+' com nome completo para conferência de layout',phone:'31987654321',primary_record_id:rid});db.records.push({id:rid,person_id:id,version:1,person_version:1,cells:[['Não iniciada','Em andamento','Concluído','Sem interesse'][i%4],'Paciente '+i+' com nome completo para conferência de layout','31987654321','Observação anterior longa que precisa permanecer preservada e acessível dentro do cartão.','01/11/2026','Microagulhamento + Peeling e tratamento de continuidade'],archived:false,source_id:sourceFixtures[0].id});db.profiles.push({id,person_id:id,version:1,contact_preference:'allowed',club_botox:false,club_skin:false,lost:false});}const p=db.people[i],cid=randomUUID();db.cadences.push({id:cid,person_id:p.id,version:1,kind:'manual',status:'active',started_on:'2026-11-01'});db.tasks.push({id:randomUUID(),person_id:p.id,cadence_id:cid,version:1,kind:'manual',step_key:'manual',step_index:0,scheduled_on:i<2?today:'2026-11-09',status:'pending',reason:'Conferir evolução, descrição completa e combinar próximo atendimento '+(i+1)});}
db.records[0].source_id=sourceFixtures[0].id;db.profiles[0].club_botox=true;db.people[0].owner_id=ownerId;
const archivedId=randomUUID();db.records.push({id:archivedId,person_id:randomUUID(),version:1,person_version:1,cells:['Concluído','Paciente arquivada de teste com nome completo','31987654321','Histórico arquivado preservado para conferência de layout.','01/11/2026','Tratamento de continuidade e acompanhamento'],archived:true,source_id:sourceFixtures[0].id});
const revenueId=randomUUID(),expenseId=randomUUID();items[0].data.personId=personId;items[0].data.notes='Observação integral do parcelamento para ser apresentada apenas nos detalhes do cartão.';
items.push({id:revenueId,kind:'revenue',version:1,archived:false,data:{personId,date:today,patient:name,procedure:'Microagulhamento + Peeling e protocolo de continuidade',quoted:1800.25,sale:1600.15,gross:1600.15,net:1518.2675,paymentMethod:'Pix',status:'Recebido',notes:'Observação financeira integral: todos os detalhes devem continuar acessíveis dentro do cartão, com o botão Editar sempre visível.'}},{id:expenseId,kind:'expense',version:1,archived:false,data:{date:today,description:'Materiais e produtos para atendimento de todos os protocolos',category:'Insumos clínicos',amount:543.21999,paymentMethod:'Pix',status:'Pago',notes:'Referência de compra e observação integral que devem permanecer acessíveis nos detalhes.'}},{id:randomUUID(),kind:'expense',version:1,archived:true,data:{date:today,description:'Despesa arquivada preservada',category:'Outros',amount:100,status:'Pago',notes:'Todos os valores históricos devem ser mantidos.'}});
const groupId=randomUUID(),proc=saveProcedure({procedureKey:'microneedling',performedOn:today,amount:2500,notes:'Descrição clínica completa para abrir somente quando precisar consultar os detalhes.',chartData:{name:'Microagulhamento + Peeling',quantity:1,sessionCount:3,groupId,groupName:'Combo 3 sessões',product:'Produtos originais do protocolo',lot:'LOTE-123'}});
saveEntry({personId,kind:'combo-session',version:0,data:{groupId,sessionNumber:1,performedOn:today,status:'completed',items:[{procedureId:proc.id,quantity:1,procedureName:'Microagulhamento e Peeling da primeira sessão',product:'Sérum de teste e solução de limpeza',lot:'LOTE-ABC',applicationUnits:2,notes:'Evolução clínica integral preservada nesta sessão.'}],notes:'Observação integral da primeira sessão.'}});
saveEntry({personId,kind:'appointment',version:0,data:{title:'Retorno para avaliação e continuidade do protocolo',scheduledOn:'2027-01-15',scheduledTime:'14:30',status:'scheduled',notes:'Anotações do agendamento com todos os detalhes preservados.'}});
saveEntry({personId,kind:'budget',version:0,data:{title:'Orçamento integral de procedimentos e continuidade',presentedOn:today,items:[{id:randomUUID(),name:'Microagulhamento e Peeling com avaliação',procedureKey:'microneedling',quantity:3,unitPrice:833.33,status:'pending'}],notes:'Observação completa do orçamento para leitura nos detalhes.'}});
saveEntry({personId,kind:'planning',version:0,data:{mode:'procedure-plan',title:'Planejamento integral de continuidade',scheduledOn:'2027-02-20',status:'planned',items:[{id:randomUUID(),name:'Bioestimulador de colágeno e avaliação de evolução',procedureKey:'biostimulator',quantity:2,unitPrice:1500,notes:'Detalhes previstos do tratamento.'}],discount:100,downPayment:0,installments:3,paymentMethod:'Pix',notes:'Planejamento sem qualquer confirmação de dinheiro recebido.'}});
entries.push({id:randomUUID(),person_id:personId,kind:'document',version:1,archived:false,created_at:today,data:{title:'Documento de consentimento do protocolo',filename:'consentimento-de-procedimentos-e-tratamento.pdf',mime:'application/pdf',size:1234,notes:'Descrição integral do documento preservada para consulta.'}});
for(const [i,r]of db.records.entries()){r.created_at=today+'T09:00:00Z';r.updated_at=today+'T09:00:00Z';r.source_row=i+2;}for(const p of db.people){p.version=1;p.identity_name=p.name;p.identity_phone=p.phone;}

import {buildCampaignState,campaignInterestEvidence,validateCampaignRecipientPatch,validateCampaignSettings,DEFAULT_CAMPAIGN} from '../lib/campaign-engine.js';
// Realistic names below are invented preview fixtures, never imported from CRM.
const labels=['Marina Costa','Clara Mendes','Helena Alves','Luiza Rocha','Beatriz Souza','Rafaela Lima','Sofia Martins','Carolina Dias'];
for(let index=5;index<labels.length;index++){const id=randomUUID(),rid=randomUUID();db.people.push({id,name:labels[index],phone:'3190000000'+index,primary_record_id:rid,version:1});db.records.push({id:rid,person_id:id,version:1,person_version:1,cells:['Não iniciada',labels[index],'3190000000'+index,'Atendimento de demonstração.','06/11/2026',index%2?'Bioestimulador':'Botox'],archived:false,source_id:sourceFixtures[0].id,created_at:today+'T09:00:00Z'});db.profiles.push({id,person_id:id,version:1,contact_preference:'allowed',category_override:index===6?'interested':'active',club_botox:false,club_skin:false,lost:false});}
for(const [index,person]of db.people.entries()){person.name=labels[index];person.identity_name=labels[index];person.phone='3190000000'+index;person.identity_phone=person.phone;for(const record of db.records.filter(r=>r.person_id===person.id)){record.cells[1]=person.name;record.cells[2]=person.phone;record.cells[5]=index%2?'Bioestimulador':'Botox';}const profile=db.profiles.find(p=>p.person_id===person.id);profile.category_override=['active','active','interested','overdue','inactive','active','interested','lost'][index];profile.club_skin=index===1;profile.club_botox=index===0;}
const previewName=db.people[0].name;items[0].data.patient=previewName;items.find(i=>i.id===revenueId).data.patient=previewName;items.find(i=>i.id===revenueId).data.crmProcedureId=proc.id;
settings.months={'2026-11':{goal:18000,workdays:20}};settings.catalogs.categories=['Insumos clínicos','Estrutura','Serviços'];settings.catalogs.expenseStatuses=['Pago','A pagar'];settings.catalogs.revenueStatuses=['Recebido','A receber','Agendado'];
items.push({id:randomUUID(),kind:'revenue',version:1,archived:false,data:{personId:db.people[1].id,date:'2026-10-07',patient:db.people[1].name,procedure:'Clube da pele',sale:1200,quoted:1200,gross:1200,net:1140,status:'A receber',paymentMethod:'Crédito',receiptPlan:{version:1,mode:'monthly',installments:3,confirmations:{1:today}},notes:'Plano de recebimento fictício para avaliar previsão e caixa.'}},{id:randomUUID(),kind:'expense',version:1,archived:false,data:{date:today,description:'Reposição de materiais',category:'Insumos clínicos',amount:350,status:'A pagar',paymentMethod:'Pix',notes:'Somente demonstração.'}},{id:randomUUID(),kind:'expense',version:1,archived:false,data:{date:'2026-10-05',description:'Estrutura da clínica',category:'Estrutura',amount:900,status:'Pago',paymentMethod:'Pix',recurrence:{mode:'infinite'},notes:'Recorrência de demonstração.'}});
for(const [index,title]of ['Avaliação facial','Limpeza de pele','Retorno'].entries()){const id=db.people[index].id;entries.push({id:randomUUID(),person_id:id,kind:'appointment',version:1,archived:false,created_at:today+'T08:00:00Z',data:{title,scheduledOn:today,scheduledTime:['09:00','10:30','14:00'][index],status:index===0?'confirmed':'scheduled',notes:'Agendamento fictício para revisão visual.'}});}
db.quotes.push({id:randomUUID(),person_id:personId,version:1,procedure_key:'biostimulator',procedure_name:'Bioestimulador',presented_on:today,amount:2400,status:'presented',notes:'Orçamento de demonstração.'});

const campaignId='black-friday-2026',now=today+'T15:00:00-03:00',campaignRows=[],campaignEvents=[],campaignRequests=new Map();let campaignConfig={id:campaignId,version:1,data:{...DEFAULT_CAMPAIGN,name:'Black Friday 2026'}},conflictRecipient=null;
const campaignState=()=>buildCampaignState({campaigns:[campaignConfig],recipients:campaignRows,events:campaignEvents,patients:relation().patients,records:db.records},{campaignId,today});
function newCampaignRow(patient,source='manual'){const evidence=campaignInterestEvidence(patient,db.records),row={id:randomUUID(),campaign_id:campaignId,person_id:patient.id,version:1,stage:'contact',removed:false,source,interests:evidence.interests,evidence:evidence.evidence,drafts:{},sent_by_stage:{},next_on:null,appointment_on:null,notes:'Contato fictício para revisar a campanha.',last_sent_on:null,last_sent_stage:null,created_at:now,updated_at:now};campaignRows.push(row);return row;}
for(const [index,patient]of relation().patients.entries()){const row=newCampaignRow(patient,index%2?'manual':'auto');row.stage=['contact','contact','waiting','interested','scheduled','won','contact','lost'][index];if(row.stage==='waiting')row.next_on='2026-11-09';if(row.stage==='scheduled')row.appointment_on='2026-11-10';}
async function campaignApi(action,body){if(action==='campaign-state')return campaignState();assert.equal(body.campaignId,campaignId);if(action==='campaign-sync'){for(const candidate of campaignState().patients.filter(p=>p.autoEligible&&!p.enrolled&&!p.removed))newCampaignRow(relation().patients.find(p=>p.id===candidate.id),'auto');}else if(action==='campaign-add'){for(const id of body.personIds){let row=campaignRows.find(r=>r.person_id===id);if(row){row.removed=false;row.source='manual';row.stage='contact';row.version++;}else newCampaignRow(relation().patients.find(p=>p.id===id));}}else if(action==='campaign-settings'){assert.equal(campaignConfig.version,body.version);const patch=validateCampaignSettings(body.data);campaignConfig.data={...campaignConfig.data,...patch,templates:{...campaignConfig.data.templates,...patch.templates}};campaignConfig.version++;}else{const row=campaignRows.find(r=>r.id===body.id);assert(row);if(row.version!==body.version)stale();if(action==='campaign-remove')row.removed=true;else if(action==='campaign-recipient'){const patch=validateCampaignRecipientPatch(body.data);if(patch.stage)row.stage=patch.stage;if(patch.drafts)row.drafts={...row.drafts,...patch.drafts};for(const [from,to]of [['nextOn','next_on'],['appointmentOn','appointment_on'],['notes','notes']])if(Object.hasOwn(patch,from))row[to]=patch[from];}else if(action==='campaign-sent'){row.last_sent_on=body.sentOn;row.last_sent_stage=body.stage;row.drafts[body.stage]=body.message;row.sent_by_stage[body.stage]={on:body.sentOn};}else throw Error('Unsupported synthetic campaign action '+action);row.version++;}return {ok:true,result:{changed:1},state:campaignState()};}
// New payment/settings flows use the actual repository against memory-only tables.
let paymentSettingsVersion=1;const paymentRequests=new Map(),paymentEvents=[];
const clinicState=()=>({items:buildClinicCatalog(catalogRows,{items:[{id:'pricing-001',name:'Peeling sintético',procedureKey:'peeling',price:450,isCombo:false}]}),notice:'Catálogo totalmente fictício desta prévia.'});
const paymentLedgerId=randomUUID();items.push({id:paymentLedgerId,kind:'installment',version:1,archived:false,data:{personId,patient:previewName,description:'Parcial de 450 — demonstração fictícia',saleDate:today,total:1350,downPayment:0,installments:3,paidCount:0,firstDueOn:today}});
const memorySnapshot=()=>({proposalRequests:clone([...proposalRequests]),items:clone(items),entries:clone(entries),history:clone(history),settings:clone(settings),version:paymentSettingsVersion,requests:clone([...paymentRequests]),events:clone(paymentEvents),catalog:clone(catalogRows),catalogRequests:clone([...catalogRequests]),catalogEvents:clone(catalogEvents),agendaEvents:clone(db.agendaEvents),agendaMeta:clone(db.agendaEventMeta),waitlist:clone(db.waitlist),agendaRequests:clone([...agendaRequests])});
function restoreMemory(state){proposalRequests.clear();for(const [id,row]of state.proposalRequests||[])proposalRequests.set(id,row);items.splice(0,items.length,...state.items);entries.splice(0,entries.length,...state.entries);history.splice(0,history.length,...state.history);for(const key of Object.keys(settings))delete settings[key];Object.assign(settings,state.settings);paymentSettingsVersion=state.version;paymentRequests.clear();for(const [id,row]of state.requests)paymentRequests.set(id,row);paymentEvents.splice(0,paymentEvents.length,...state.events);catalogRows.splice(0,catalogRows.length,...state.catalog);catalogRequests.clear();for(const [id,row]of state.catalogRequests)catalogRequests.set(id,row);catalogEvents.splice(0,catalogEvents.length,...state.catalogEvents);db.agendaEvents.splice(0,db.agendaEvents.length,...clone(state.agendaEvents||[]));for(const key of Object.keys(db.agendaEventMeta))delete db.agendaEventMeta[key];Object.assign(db.agendaEventMeta,clone(state.agendaMeta||{}));db.waitlist.splice(0,db.waitlist.length,...clone(state.waitlist||[]));agendaRequests.clear();for(const [id,row]of state.agendaRequests||[])agendaRequests.set(id,row);}
function applyMemoryFinance(op,payload,reason=''){
 const prior=paymentRequests.get(payload.requestId);if(prior){assert.equal(prior.fingerprint,payload.fingerprint);return {...prior.result,replayed:true};}let before,result;
 if(op==='settings'){if(paymentSettingsVersion!==payload.version)stale();before=clone(settings);for(const key of Object.keys(settings))delete settings[key];Object.assign(settings,clone(payload.settings));paymentSettingsVersion++;result={id:'main',version:paymentSettingsVersion};}
 else{let row=items.find(row=>row.id===payload.id);if(row&&row.version!==payload.version||!row&&payload.version!==0)stale();before=clone(row||null);if(!row){row={id:payload.id,kind:payload.kind,version:0,archived:false};items.push(row);}if(op==='archive')row.archived=payload.archived;else row.data=clone(payload.data);row.version++;result={id:row.id,version:row.version};}
 paymentRequests.set(payload.requestId,{fingerprint:payload.fingerprint,result});paymentEvents.push({id:payload.eventId,kind:op,item_id:payload.id,actor_name:payload.actorName,payload:{before,after:clone(items.find(row=>row.id===payload.id)||settings),reason},created_at:new Date().toISOString()});return result;
}
const paymentRun=({sql,values})=>{
 if(sql.includes('apply_finance_correction')){const payload=JSON.parse(values[0]),before=memorySnapshot();try{const result=applyMemoryFinance('save',payload.main,payload.reason);for(const operation of payload.operations||[])applyMemoryFinance(operation.op,operation.payload,payload.reason);return [{result}];}catch(error){restoreMemory(before);throw error;}}
 if(sql.includes('clinic_catalog_history')){const needle=String(values[0]||'').replaceAll('%','');const count=[...entries,...items].filter(row=>JSON.stringify(row.data||{}).includes(needle)).length;return [{count}];}
 if(sql.includes('apply_finance'))return [{result:applyMemoryFinance(values[0],JSON.parse(values[1]))}];
 if(sql.includes('apply_clinic_catalog')){const payload=JSON.parse(values[0]),prior=catalogRequests.get(payload.requestId);if(prior){assert.equal(prior.fingerprint,payload.fingerprint);return [{result:{...prior.result,replayed:true}}];}let row=catalogRows.find(row=>row.id===payload.id);if(row&&row.version!==payload.version||!row&&payload.version!==0)stale();if(!row){row={id:payload.id,version:0};catalogRows.push(row);}row.data=clone(payload.data);row.version++;const result={id:row.id,version:row.version};catalogRequests.set(payload.requestId,{fingerprint:payload.fingerprint,result});catalogEvents.push({id:payload.eventId,catalog_id:row.id,kind:'saved'});return [{result}];}
 if(sql.includes('finance_requests'))return paymentRequests.has(values[0])?[clone(paymentRequests.get(values[0]))]:[];
 if(sql.includes('finance_settings'))return [{version:paymentSettingsVersion,value:clone(settings)}];
 if(sql.includes('finance_items')){if(sql.includes("initialReceiptId"))return clone(items.filter(row=>row.kind==='installment'&&row.data?.initialReceiptId===values[0]));if(sql.includes('id=ANY'))return clone(items.filter(row=>row.kind==='revenue'&&((values[0]||[]).includes(row.id)||row.data?.installmentId===values[1])));return clone(values[0]?items.filter(row=>row.id===values[0]):items);}
 if(sql.includes('FROM geane_sheet.people'))return clone(values[0]?db.people.filter(row=>row.id===values[0]):db.people);
 if(sql.includes('FROM geane_sheet.records'))return clone(values[0]?db.records.filter(row=>row.person_id===values[0]):db.records);
 if(sql.includes('FROM geane_sheet.relationship_procedures'))return clone(values[0]?db.procedures.filter(row=>sql.includes('WHERE id=')?row.id===values[0]:row.person_id===values[0]):db.procedures);
 if(sql.includes('FROM geane_sheet.patient_chart_entries'))return clone(values[0]?entries.filter(row=>sql.includes('WHERE id=')?row.id===values[0]:row.person_id===values[0]&&['contract','planning','procedure-detail'].includes(row.kind)):entries);
 if(sql.includes('FROM geane_sheet.campaign_recipients'))return clone(campaignRows.filter(row=>row.person_id===values[0]).map(row=>({...row,campaign_data:campaignConfig.data})));
 if(sql.includes('FROM geane_sheet.clinic_catalog'))return clone(catalogRows);
 throw Error('Unsupported memory-only payment query '+sql);
};
const paymentDb=(parts,...values)=>{const query={sql:parts.join('?'),values};return {query,then:(resolve,reject)=>Promise.resolve().then(()=>paymentRun(query)).then(resolve,reject)};};
paymentDb.transaction=async queries=>{const before=memorySnapshot();try{const results=[];for(const query of queries)results.push(paymentRun(query.query));return results;}catch(error){restoreMemory(before);throw error;}};

// Extra records are invented examples, never copied from real patient rows.
settings.paymentSettings={version:1,banks:[{id:'bank-demo',name:'Conta fictícia Alfa',active:true}],methods:[{id:'pix-demo',name:'Pix de demonstração',type:'pix',collection:'once',mode:'immediate',bankId:'bank-demo',active:true,maxInstallments:1,feeRules:[{from:1,to:1,percent:0,fixed:0,settlementDays:0}]},{id:'card-demo',name:'Crédito mensal fictício',type:'credit',collection:'installments',mode:'monthly',bankId:'bank-demo',active:true,maxInstallments:12,feeRules:[{from:1,to:12,percent:3,fixed:0,settlementDays:30}]}]};
const skinContext={type:'catalog',id:'club-skin'},skinSnapshot={...skinContext,label:'Clube da Pele em Dia',catalogType:'annual-club',clubKind:'skin'};Object.assign(items.find(row=>row.id===paymentLedgerId).data,{context:skinContext,contextLabel:skinSnapshot.label,contextSnapshot:skinSnapshot});
Object.assign(items.find(row=>row.id===installmentId).data,{personId,context:{type:'catalog',id:'club-botox'},contextLabel:'Clube do Botox',contextSnapshot:{type:'catalog',id:'club-botox',label:'Clube do Botox',catalogType:'annual-club',clubKind:'botox'}});
for(const label of ['Aline Exemplo','Bruna Demonstração','Cecília Teste']){const id=randomUUID(),rid=randomUUID(),ledgerId=randomUUID(),protocolId=randomUUID();db.people.push({id,name:label,identity_name:label,primary_record_id:rid,version:1,phone:'31987654321'});db.records.push({id:rid,person_id:id,version:1,cells:['Em andamento',label,'31987654321','Planejamento individual fictício para conferência.','',''],archived:false,source_id:null,created_at:today});db.profiles.push({id,person_id:id,version:1,contact_preference:'allowed',club_botox:false,club_skin:false,lost:false});const data=validateChartData('planning',{mode:'custom-protocol',title:'Protocolo personalizado',procedureKey:'other',status:'draft',items:[],sessionCount:null,startOn:null,endOn:null,notes:'',installmentId:ledgerId});entries.push({id:protocolId,person_id:id,kind:'planning',version:1,archived:false,created_at:today,data});items.push({id:ledgerId,kind:'installment',version:1,archived:false,data:{personId:id,patient:label,description:'Protocolo personalizado',saleDate:today,total:900,downPayment:0,installments:3,paidCount:0,firstDueOn:today,context:{type:'protocol',id:protocolId},contextLabel:'Protocolo personalizado',contextSnapshot:{type:'protocol',id:protocolId,label:'Protocolo personalizado',catalogType:'procedure',clubKind:null}}});customProtocols.push({id:protocolId,personId:id,ledgerId,name:label});}
const autoClubPersonId=db.people[2].id,autoClubLedgerId=randomUUID();db.profiles.find(row=>row.person_id===autoClubPersonId).club_skin=false;items.push({id:autoClubLedgerId,kind:'installment',version:1,archived:false,data:{personId:autoClubPersonId,patient:db.people[2].name,description:'Clube da Pele em Dia',saleDate:today,total:1200,downPayment:0,installments:12,paidCount:1,firstDueOn:today,context:skinContext,contextLabel:skinSnapshot.label,contextSnapshot:skinSnapshot}});
entries.push({id:randomUUID(),person_id:personId,kind:'contract',version:1,archived:false,created_at:today,data:validateChartData('contract',{title:'Contratação fictícia sem recebimento',procedureKey:'other',contractedOn:today,amount:450,chartData:{name:'Contratação fictícia sem recebimento'},notes:'Somente demonstração',status:'active'})});
entries.push({id:randomUUID(),person_id:personId,kind:'planning',version:1,archived:false,created_at:today,data:validateChartData('planning',{mode:'botox-club',plan:'4-month',startOn:today,status:'active',paidBaseline:0,linkedPaidBaseline:0,installmentId:null,notes:'Plano fictício para conferir os vínculos.'})});
const bankRevenueId=items.find(row=>row.kind==='revenue'&&row.data?.receiptPlan?.mode==='monthly')?.id;

async function api(action,body,url){
 if(action.startsWith('campaign-'))return campaignApi(action,body);
 if(action==='payment-settings')return readPaymentSettings(paymentDb);
 if(['finance-payment','finance-replan','finance-payment-settings','finance-payment-reverse','finance-receipt-reverse','finance-receipt-unconfirm','finance-save','finance-archive','finance-settings','finance-contract-credit','finance-contract-settlement','finance-contract-open','finance-card-settlement','finance-recurring-charge','finance-patient-deposit','finance-credit-transfer','finance-patient-refund','finance-credit-create','finance-credit-approve'].includes(action))return mutateFinance(paymentDb,action,body,{actorName:'Prévia fictícia'});
 if(action==='finance-contexts')return readFinanceContexts(paymentDb,url.searchParams.get('personId'),{readCatalog:async()=>clinicState()});
 if(action==='clinic-settings')return clinicState();
 if(action==='clinic-catalog-save'){const prior=catalogRequests.get(body.requestId);if(prior)return clone(prior);const data=validateClinicCatalogItem(body.data);let row=catalogRows.find(row=>row.id===body.id);if(row&&row.version!==body.version)stale();if(!row){row={id:body.id,version:0};catalogRows.push(row);}row.data=data;row.version++;const result={ok:true,result:{id:row.id,version:row.version},state:clinicState()};catalogRequests.set(body.requestId,clone(result));return result;}
 if(action==='procedure-pricing')return clinicPricingPayload(clinicState().items);
 if(['relationship-templates','relationship-tag-definitions','relationship-settings','relationship-templates-save','relationship-tag-definitions-save','relationship-settings-save'].includes(action)){
  const isSave=action.endsWith('-save');
  const request={method:isSave?'POST':'GET',text:async()=>JSON.stringify(body||{})};
  return relationshipSettingsRoute(relCatalogDb,action,request,{actorName:'Prévia fictícia'});
 }
 if(action==='patient-chart-save'){const fingerprint=chartFingerprint(action,body),prior=proposalRequests.get(body.requestId);if(prior){if(prior.fingerprint!==fingerprint)stale();return {ok:true,result:{...prior.result,replayed:true},chart:chart(body.personId)};}const row=saveEntry(body),result={id:row.id,version:row.version};proposalRequests.set(body.requestId,{fingerprint,result});return {ok:true,result,chart:chart(body.personId)};}
 // Documentos + EstetikSign (§05): biblioteca de modelos em memória e
 // ações de assinatura espelhando lib/patient-chart-documents.js. Sem
 // plataforma externa; os dados são fictícios e só existem na prévia.
 if(action==='document-templates')return {templates:clone(documentTemplates)};
 if(action==='document-template-save'){
  const prior=templateRequests.get(body.requestId);if(prior)return clone(prior);
  const data=validateDocumentTemplate(body.data);
  let row=documentTemplates.find(row=>row.id===body.id);
  if(row&&row.version!==body.version)stale();
  if(!row){row={id:body.id||randomUUID(),version:0};documentTemplates.push(row);}
  Object.assign(row,{...data,id:row.id,version:row.version+1});
  const result={ok:true,result:{id:row.id,version:row.version},templates:clone(documentTemplates)};
  templateRequests.set(body.requestId,clone(result));return result;
 }
 if(action==='patient-document-verify'){
  const code=String(url.searchParams.get('code')||'').trim().toUpperCase();
  if(!code)throw Error('Informe o código de verificação.');
  const entry=entries.find(row=>row.kind==='patient-document'&&!row.archived&&row.data.verificationCode===code);
  if(!entry)throw Error('Nenhum documento assinado foi encontrado com este código.');
  return verifyDocumentCode(code,[{id:entry.id,data:entry.data}]);
 }
 if(action==='patient-document-addendum'){
  const original=entries.find(row=>row.id===body.originalDocumentId&&row.kind==='patient-document');
  if(!original)throw Error('Documento original não encontrado.');
  const data=buildAddendumDocument({original:{id:original.id,...original.data},changes:body.changes,template:body.templateId?{id:body.templateId,body:body.templateBody||''}:null,today});
  const saved=saveEntry({personId:body.personId,id:financeReceiptIdentity(body.requestId+':addendum'),version:0,kind:'patient-document',data});
  return {ok:true,result:{id:saved.id,version:saved.version},chart:chart(body.personId)};
 }
 if(['patient-document-sign','patient-document-remote-link','patient-document-remote-sign','patient-document-physical'].includes(action)){
  const row=entries.find(row=>row.id===body.documentId&&row.kind==='patient-document');
  if(!row)throw Error('Documento não encontrado.');
  if(row.version!==body.documentVersion)stale();
  let data,evidence=null;
  if(action==='patient-document-sign'){const signed=applyDocumentSignature({id:row.id,...row.data},{...body.signature,modality:body.signature.modality||'estetiksign-presential'},{today,actorName:'Prévia fictícia'});data=signed.data;evidence=signed.evidence;}
  if(action==='patient-document-remote-link'){const link=createRemoteLink({channel:body.channel,contact:body.contact||'',daysValid:body.daysValid||7,today});data={...row.data,remoteLink:link,status:row.data.status==='draft'?'awaiting-signature':row.data.status,audit:[...(row.data.audit||[]),{on:today,by:'Prévia fictícia',action:'link-remoto',note:'Link de assinatura remota enviado por '+body.channel+'. Abrir o link não é assinar.'}]};}
  if(action==='patient-document-remote-sign'){const consumed=consumeRemoteLink({id:row.id,...row.data},{token:body.token,code:body.code,today});const signed=applyDocumentSignature({id:row.id,...consumed},{...body.signature,modality:'estetiksign-remote',identityConfirmed:true,documentAlternative:true,photoCaptured:false,professionalName:body.signature.professionalName||'Equipe da clínica'},{today,actorName:'Prévia fictícia'});data=signed.data;evidence=signed.evidence;}
  if(action==='patient-document-physical'){data=applyPhysicalSignature({id:row.id,...row.data},{...body,role:body.role||'patient'},{today});}
  const saved=saveEntry({personId:body.personId,id:row.id,kind:'patient-document',version:row.version,data});
  return {ok:true,result:{id:saved.id,version:saved.version},chart:chart(body.personId),evidence};
 }
 if(action==='patient-chart-proposal-contract'){
  const fingerprint=chartFingerprint(action,body),prior=proposalRequests.get(body.requestId);if(prior){if(prior.fingerprint!==fingerprint)stale();return {ok:true,result:{...prior.result,replayed:true},chart:chart(body.personId),detail:detail(body.personId)};}
  const source=entries.find(row=>row.id===body.id&&row.person_id===body.personId);assert(source,'Orçamento fictício não encontrado');if(source.version!==body.version)stale();const quote=proposalQuote(source,body.itemId),data={...validateChartData('contract',body.data,{today}),proposalSource:quote.source};assertProposalContract(quote,data);const before=memorySnapshot();try{const id=financeReceiptIdentity(body.requestId+':proposal-contract'),finance=await prepareContractPayment({body:{...body,data},contractId:id,personId:body.personId,patient:relation().patients.find(row=>row.id===body.personId),actor:{actorName:'Prévia fictícia'}});entries.push({id,person_id:body.personId,kind:'contract',version:1,archived:false,data,created_at:new Date().toISOString()});for(const payload of [finance.receipt,finance.installment,...finance.additionalReceipts].filter(Boolean))items.push({id:payload.id,kind:payload.kind,version:1,archived:false,data:clone(payload.data)});source.data.items=source.data.items.map(row=>row.id===body.itemId?{...row,contractId:id}:row);source.version++;if(body.appointment)saveEntry({personId:body.personId,kind:'appointment',version:0,data:{title:data.title,status:'scheduled',contractId:id,...body.appointment}});const result={id,version:1,proposalId:source.id,itemId:body.itemId,proposalVersion:source.version};proposalRequests.set(body.requestId,{fingerprint,result});history.unshift({id:randomUUID(),person_id:body.personId,title:'Orçamento contratado',kind:'chart:proposal-contract',created_at:new Date().toISOString(),payload:{result:clone(result)}});return {ok:true,result,chart:chart(body.personId),detail:detail(body.personId)};}catch(error){restoreMemory(before);throw error;}
 }
 if(action==='patient-chart-proposal-group'){
  const fingerprint=chartFingerprint(action,body),prior=proposalRequests.get(body.requestId);if(prior){if(prior.fingerprint!==fingerprint)stale();return {ok:true,result:{...prior.result,replayed:true},chart:chart(body.personId),detail:detail(body.personId)};}
  const source=entries.find(row=>row.id===body.id&&row.person_id===body.personId);assert(source&&isProposal(source),'Orçamento fictício não encontrado');if(source.version!==body.version)stale();
  const group=proposalGroup(source,body.itemIds),client=validateChartData('contract',body.data,{today});
  if(body.appointment||client.status!=='active'||client.amount!==group.amount||client.procedureId||client.chartData.pricing||client.chartData.protocol||client.chartData.groupId||client.terms?.type!=='package')throw Error('Confira os procedimentos, o total e as condições do orçamento.');
  const terms=validateContractTerms({...client.terms,type:'package',items:group.items}),data={...client,procedureKey:'other',terms,proposalSource:group.source,proposalItems:group.items};
  const before=memorySnapshot();try{
   const id=financeReceiptIdentity(body.requestId+':group'),finance=await prepareContractPayment({body:{...body,data},contractId:id,personId:body.personId,patient:relation().patients.find(row=>row.id===body.personId),actor:{actorName:'Prévia fictícia'}});
   entries.push({id,person_id:body.personId,kind:'contract',version:1,archived:false,data,created_at:new Date().toISOString()});
   for(const payload of [finance.receipt,finance.installment,...finance.additionalReceipts].filter(Boolean))items.push({id:payload.id,kind:payload.kind,version:1,archived:false,data:clone(payload.data)});
   source.data.items=source.data.items.map(row=>body.itemIds.includes(row.id)?{...row,contractId:id}:row);source.version++;
   const result={id,version:1,proposalId:source.id,itemIds:body.itemIds,proposalVersion:source.version};proposalRequests.set(body.requestId,{fingerprint,result});
   history.unshift({id:randomUUID(),person_id:body.personId,title:'Orçamento contratado em grupo',kind:'chart:proposal-group',created_at:new Date().toISOString(),payload:{result:clone(result)}});
   return {ok:true,result,chart:chart(body.personId),detail:detail(body.personId)};
  }catch(error){restoreMemory(before);throw error;}
 }
 if(action==='patient-chart-contract'){const data=validateChartData('contract',body.data,{today}),id=body.id||randomUUID();if(body.id){const row=entries.find(row=>row.id===id);assert(row);if(row.version!==body.version)stale();row.data.notes=data.notes;row.version++;return {ok:true,result:{id,version:row.version},chart:chart(body.personId),detail:detail(body.personId)};}const finance=await prepareContractPayment({body:{...body,data},contractId:id,personId:body.personId,patient:relation().patients.find(row=>row.id===body.personId),actor:{actorName:'Prévia fictícia'}});entries.push({id,person_id:body.personId,kind:'contract',version:1,archived:false,data,created_at:new Date().toISOString()});for(const payload of [finance.receipt,finance.installment,...finance.additionalReceipts].filter(Boolean))items.push({id:payload.id,kind:payload.kind,version:1,archived:false,data:clone(payload.data)});if(body.appointment)saveEntry({personId:body.personId,kind:'appointment',version:0,data:{title:data.title,status:'scheduled',contractId:id,...body.appointment}});return {ok:true,result:{id,version:1},chart:chart(body.personId),detail:detail(body.personId)};}

 if(action==='patient-chart-contract-price'){
  const agreement=entries.find(row=>row.id===body.id&&row.person_id===body.personId);
  const ledger=items.find(row=>row.id===body.ledgerId),sale=items.find(row=>row.id===body.id&&row.kind==='revenue');
  assert(agreement&&ledger&&sale);
  if(agreement.version!==body.version||ledger.version!==body.ledgerVersion)stale();
  const update=prepareContractPriceCorrection({...body,agreement,ledger,sale});
  agreement.data={...update.data,notes:body.notes};
  agreement.version++;
  ledger.data=update.ledger.data;
  ledger.version++;
  sale.data=update.sale.data;
  sale.version++;
  return {ok:true,result:{id:agreement.id,version:agreement.version},chart:chart(body.personId),detail:detail(body.personId)};
 }
 if(action==='patient-chart-contract-perform'){
 const fingerprint=chartFingerprint(action,body),prior=proposalRequests.get(body.requestId);if(prior){if(prior.fingerprint!==fingerprint)stale();return {ok:true,result:{...prior.result,replayed:true},chart:chart(body.personId),detail:detail(body.personId)};}
 const contract=entries.find(row=>row.id===body.id&&row.kind==='contract'&&row.person_id===body.personId);assert(contract);if(contract.version!==body.version||contract.data.status!=='active')stale();const before=memorySnapshot(),clinicalBefore=clone(db);try{
 const data=contract.data,p=body.procedure,procedure=saveProcedure({id:financeReceiptIdentity(body.requestId+':contract-clinical'),personId:body.personId,procedureKey:data.procedureKey,performedOn:p.performedOn,maintenanceOn:p.maintenanceOn,amount:data.amount,notes:p.notes||'',chartData:{...data.chartData,...p.chartData,contractId:contract.id,contractAmount:data.amount}});
 Object.assign(contract.data,{status:'performed',procedureId:procedure.id,performedOn:p.performedOn});contract.version++;
 if(data.chartData.groupId){const d={...data.chartData,...p.chartData};saveEntry({id:financeReceiptIdentity(body.requestId+':contract-first-session'),personId:body.personId,kind:'combo-session',version:0,data:{groupId:d.groupId,sessionNumber:1,performedOn:p.performedOn,performedTime:d.performedTime,status:'completed',notes:p.notes||'',items:[{procedureId:procedure.id,quantity:1,procedureName:d.name||data.title,product:d.product||'',lot:d.lot||'',applicationUnits:d.applicationUnits??null,notes:p.notes||''}]}});}
 for(const appointment of entries.filter(row=>row.person_id===body.personId&&row.kind==='appointment'&&row.data.contractId===contract.id&&row.data.scheduledOn===p.performedOn&&['scheduled','confirmed'].includes(row.data.status))){appointment.data={...appointment.data,status:'completed',procedureId:procedure.id};appointment.version++;}
 const result={id:contract.id,version:contract.version,procedureId:procedure.id};proposalRequests.set(body.requestId,{fingerprint,result});return {ok:true,result,chart:chart(body.personId),detail:detail(body.personId)};
 }catch(error){restoreMemory(before);Object.assign(db,clinicalBefore);throw error;}
 }

 if(action==='create'){
  const id=randomUUID(),stage=CRM_STAGES.find(row=>row.id===body.crmStage);assert(stage&&body.cells[1]);
  const cells=[...body.cells];cells[0]=stage.label;
  const person={id,name:cells[1],phone:cells[2],primary_record_id:id,version:1};
  db.people.push(person);db.profiles.push({id,person_id:id,version:1,contact_preference:body.contactPreference||'allowed'});
  const record={id,person_id:id,version:1,person_version:1,cells,archived:false,source_id:null};
  db.records.push(record);
  if(body.intake)entries.push({id:randomUUID(),person_id:id,kind:'identity',version:1,archived:false,data:{intake:clone(body.intake)}});
  return record;
 }
 if(action==='workflow-stage'){
  const record=db.records.find(row=>row.id===body.recordId),stage=CRM_STAGES.find(row=>row.label===body.stage);
  assert(record&&stage);if((record.person_version??1)!==body.personVersion)stale();
  record.cells[0]=stage.label;record.person_version=body.personVersion+1;record.version++;
  return {person_version:record.person_version};
 }
 if(action==='health')return {status:'ok',database:'synthetic-in-memory'};
 if(action==='assignable-users')return {users:[{id:ownerId,name:'Willian',active:true}]};
 if(action==='relationship-patient')return detail(url.searchParams.get('id')||personId);
 if(action==='patient-chart')return chart(url.searchParams.get('personId')||personId);
 if(action==='finance-state')return finances(url);
 if(action==='finance-history')return {events:clone(paymentEvents.filter(event=>event.item_id===url.searchParams.get('id')))};
 if(action==='history'){const own=history.filter(row=>!row.person_id||row.person_id===db.records.find(r=>r.id===url.searchParams.get('id'))?.person_id);return {items:clone(own),total:own.length,nextOffset:null};}
 if(action==='finance-save'){let row=items.find(r=>r.id===body.id);if(row&&row.version!==body.version)stale();if(!row){row={id:body.id||randomUUID(),kind:body.kind,version:0,archived:false,data:{}};items.push(row);}if(body.occurrenceMonth){row.data.recurrenceOverrides={...row.data.recurrenceOverrides,[body.occurrenceMonth]:{...row.data.recurrenceOverrides?.[body.occurrenceMonth],...clone(body.data)}};}else row.data=clone(body.data);if(Object.hasOwn(body,'patientLinkId')){if(body.patientLinkId)row.data.personId=body.patientLinkId;else delete row.data.personId;}row.version++;if(body.receiptData)items.push({id:randomUUID(),kind:'revenue',version:1,archived:false,data:{...clone(body.receiptData),personId:row.data.personId,installmentId:row.id,sale:0,quoted:0}});return {ok:true,result:{id:row.id,version:row.version}};}
 if(action==='finance-settings'){Object.assign(settings,clone(body.settings));return {ok:true};}

 if(action==='update'){
  const row=db.records.find(r=>r.id===body.id);
  assert(row);
  if(row.version!==body.version)stale();
  if(body.intake||body.chartIdentity){
   let identity=entries.find(entry=>entry.person_id===row.person_id&&entry.kind==='identity'&&!entry.archived);
   if((identity?.version??0)!==body.intakeVersion)stale();
   if(!identity){identity={id:randomUUID(),person_id:row.person_id,kind:'identity',version:0,archived:false,data:{}};entries.push(identity);}
   const data=body.chartIdentity?validateChartData('identity',{...identity.data,...body.chartIdentity},{today}):{};
   identity.data={...identity.data,...data,intake:{...identity.data.intake,...body.intake}};
   identity.version++;
  }
  row.cells=clone(body.cells);
  row.version++;
  const patient=db.people.find(item=>item.id===row.person_id);
  if(patient){patient.name=patient.identity_name=row.cells[1];patient.phone=patient.identity_phone=row.cells[2];}
  return clone(row);
 }
 if(action==='workflow-message'){const state=base().workflow,id=url.searchParams.get('id'),profile=state.profiles.find(p=>p.primary_record_id===id||p.id===id);return profile?messageDraft(profile,db.records.find(r=>r.id===id)): {text:'Olá! Como você está?',phone:'5531900000000',blocked:false};}
 if(action==='original-values')return {values:[],fields:[],source:{name:'Planilha fictícia'}};
 if(action==='finance-receipt-confirm'){const row=items.find(r=>r.id===body.id);assert(row);if(row.version!==body.version)stale();row.data.receiptPlan.confirmations[String(body.number)]=body.receivedOn||today;row.version++;return {ok:true};}
 if(action==='finance-archive'){const row=items.find(r=>r.id===body.id);assert(row);if(row.version!==body.version)stale();row.archived=Boolean(body.archived);row.version++;return {ok:true};}
 if(action==='workflow-settings')return {ok:true};
 if(action==='csv'||action==='finance-export')return {preview:true,notice:'Exportação apenas de dados fictícios.'};
 // ---- Reestruturação da Agenda (Geane, 10/12/2026): eventos próprios
 // da agenda, agendamento com metadados, reagendamento, cancelamento /
 // não comparecimento, situação e lista de espera. Tudo em memória e
 // fictício, como o resto da prévia. Agendar nunca cria venda nem
 // consome saldo: a baixa só acontece na execução no Prontuário.
 const agendaState=()=>relation().agenda;
 const agendaReplay=(requestId,fingerprint)=>{if(!requestId)return null;const seen=agendaRequests.get(requestId);if(seen&&seen.fingerprint===fingerprint)return seen.result;return null;};
 const agendaRecord=(requestId,fingerprint,result)=>{if(requestId)agendaRequests.set(requestId,{fingerprint,result});};
 const agendaConflictText=rows=>'Conflito de horário com: '+rows.map(row=>row.title+(row.time?' · '+row.time:'')).join('; ');
 if(action==='agenda-event-save'){
  const fingerprint=JSON.stringify(body.event||{});
  const replayed=agendaReplay(body.requestId,fingerprint);
  if(replayed)return {ok:true,result:{...replayed,replayed:true},agenda:agendaState()};
  const normalized=normalizeAgendaEvent({...body.event,id:body.event?.id||randomUUID()});
  const conflicts=findConflicts(agendaState(),normalized);
  if(conflicts.length&&!body.allowOverlap)throw Error(agendaConflictText(conflicts));
  const existing=normalized.id?db.agendaEvents.find(row=>row.id===normalized.id):null;
  if(existing){
   Object.assign(existing,normalized,{history:[...(existing.history||[]),{at:today+'T15:00:00-03:00',by:'Prévia fictícia',note:'Editado na Agenda.'}]});
   const result={id:existing.id,version:1,created:[]};
   agendaRecord(body.requestId,fingerprint,result);
   return {ok:true,result,agenda:agendaState()};
  }
  const recurrenceId=normalized.recurrence?randomUUID():null;
  let dates=[normalized.on];
  if(normalized.kind==='vacation'&&normalized.endOn){
   dates=[];let current=normalized.on;
   while(current<=normalized.endOn&&dates.length<31){dates.push(current);const next=new Date(current+'T12:00:00Z');next.setUTCDate(next.getUTCDate()+1);current=next.toISOString().slice(0,10);}
  }else if(normalized.recurrence){
   dates=expandRecurrence(normalized.recurrence,normalized.on);
  }
  const created=[];
  for(const on of dates){
   const row={...normalized,id:randomUUID(),on,recurrenceId:recurrenceId||'',history:[{at:today+'T15:00:00-03:00',by:'Prévia fictícia',note:'Criado na Agenda.'}]};
   db.agendaEvents.push(row);created.push(row);
  }
  const result={id:created[0]?.id,version:1,created:created.map(row=>row.id),recurrenceId};
  agendaRecord(body.requestId,fingerprint,result);
  return {ok:true,result,agenda:agendaState()};
 }
 if(action==='agenda-appointment-save'){
  const fingerprint=JSON.stringify({appointment:body.appointment,meta:body.meta});
  const replayed=agendaReplay(body.requestId,fingerprint);
  if(replayed)return {ok:true,result:{...replayed,replayed:true},chart:chart(body.personId),agenda:agendaState()};
  const person=relation().patients.find(row=>row.id===body.personId);
  assert(person,'Paciente fictícia não encontrada.');
  const appointment=body.appointment||{};
  const existingEntry=appointment.id?entries.find(row=>row.id===appointment.id&&row.kind==='appointment'):null;
  const data={title:appointment.title||'Atendimento',scheduledOn:appointment.scheduledOn,scheduledTime:appointment.scheduledTime,status:appointment.status||'scheduled',notes:appointment.notes??existingEntry?.data?.notes??''};
  if(appointment.contractId)data.contractId=appointment.contractId;
  const row=saveEntry({id:appointment.id,personId:body.personId,kind:'appointment',version:existingEntry?.version??0,data});
  const priorMeta=db.agendaEventMeta[row.id]||{};
  db.agendaEventMeta[row.id]={durationMinutes:appointment.durationMinutes??60,visitType:appointment.visitType||'patient',procedures:Array.isArray(appointment.procedures)?appointment.procedures:[],professional:appointment.professional||'Dra. Geane Lelis',room:appointment.room||'',history:[...(priorMeta.history||[]),{at:today+'T15:00:00-03:00',by:'Prévia fictícia',note:appointment.id?'Editado na Agenda.':'Criado na Agenda.'}]};
  const result={id:row.id,version:row.version};
  agendaRecord(body.requestId,fingerprint,result);
  return {ok:true,result,chart:chart(body.personId),agenda:agendaState()};
 }
 if(action==='agenda-event-reschedule'){
  const fingerprint=JSON.stringify({id:body.id,on:body.on,time:body.time,scope:body.scope});
  const replayed=agendaReplay(body.requestId,fingerprint);
  if(replayed)return {ok:true,result:{...replayed,replayed:true},agenda:agendaState()};
  const on=String(body.on||'');
  assert(/^\d{4}-\d{2}-\d{2}$/.test(on),'Informe a nova data.');
  const time=body.time?String(body.time):null;
  const eventRow=db.agendaEvents.find(row=>row.id===body.id);
  const entry=entries.find(row=>row.id===body.id&&row.kind==='appointment');
  assert(eventRow||entry,'Agendamento não encontrado.');
  const oldOn=eventRow?.on??entry.data.scheduledOn;
  const oldTime=eventRow?.time??entry.data.scheduledTime??null;
  const duration=eventRow?.durationMinutes??db.agendaEventMeta[body.id]?.durationMinutes??60;
  const candidate={id:body.id,on,time,durationMinutes:duration,allDay:eventRow?.allDay===true};
  const conflicts=findConflicts(agendaState(),candidate);
  if(conflicts.length&&!body.allowOverlap)throw Error(agendaConflictText(conflicts));
  const dayDelta=Math.round((Date.parse(on)-Date.parse(oldOn))/86400000);
  const shift=(value,delta)=>{const d=new Date(value+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+delta);return d.toISOString().slice(0,10);};
  const historyNote={at:today+'T15:00:00-03:00',by:'Prévia fictícia',from:{on:oldOn,time:oldTime},to:{on,time},note:'Reagendado na Agenda.'};
  let moved=[body.id];
  if(eventRow){
   eventRow.on=on;if(time!==null)eventRow.time=time;
   eventRow.history=[...(eventRow.history||[]),historyNote];
   if(eventRow.recurrenceId&&body.scope&&body.scope!=='single'){
    for(const row of db.agendaEvents.filter(row=>row.recurrenceId===eventRow.recurrenceId&&row.id!==eventRow.id)){
     if(body.scope==='following'&&row.on<oldOn)continue;
     row.on=shift(row.on,dayDelta);
     if(time!==null&&!row.allDay)row.time=time;
     row.history=[...(row.history||[]),historyNote];
     moved.push(row.id);
    }
   }
  }else{
   const data={...entry.data,scheduledOn:on};
   if(time!==null)data.scheduledTime=time;
   saveEntry({id:entry.id,personId:entry.person_id,kind:'appointment',version:entry.version,data});
   const meta=db.agendaEventMeta[entry.id]||{};
   db.agendaEventMeta[entry.id]={...meta,history:[...(meta.history||[]),historyNote]};
  }
  const result={id:body.id,moved};
  agendaRecord(body.requestId,fingerprint,result);
  return {ok:true,result,agenda:agendaState()};
 }
 if(action==='agenda-event-cancel'){
  const fingerprint=JSON.stringify({id:body.id,reason:body.reason,noShow:body.noShow});
  const replayed=agendaReplay(body.requestId,fingerprint);
  if(replayed)return {ok:true,result:{...replayed,replayed:true},agenda:agendaState()};
  const eventRow=db.agendaEvents.find(row=>row.id===body.id);
  const entry=entries.find(row=>row.id===body.id&&row.kind==='appointment');
  assert(eventRow||entry,'Agendamento não encontrado.');
  const status=body.noShow?'no_show':'cancelled';
  const freedOn=eventRow?.on??entry.data.scheduledOn;
  const note={at:today+'T15:00:00-03:00',by:'Prévia fictícia',note:(body.noShow?'Não compareceu. ':'Cancelado. ')+(body.reason||''),reason:body.reason||''};
  if(eventRow){
   eventRow.status=status;
   eventRow.history=[...(eventRow.history||[]),note];
  }else{
   saveEntry({id:entry.id,personId:entry.person_id,kind:'appointment',version:entry.version,data:{...entry.data,status}});
   const meta=db.agendaEventMeta[entry.id]||{};
   db.agendaEventMeta[entry.id]={...meta,history:[...(meta.history||[]),note]};
  }
  const suggestions=db.waitlist.filter(row=>!row.notified&&(row.preferredOn===freedOn||!row.preferredOn));
  const result={id:body.id,status,suggestions:suggestions.map(row=>({id:row.id,patient:row.patient,procedure:row.procedure,preferredOn:row.preferredOn,preferredTime:row.preferredTime}))};
  agendaRecord(body.requestId,fingerprint,result);
  return {ok:true,result,agenda:agendaState()};
 }
 if(action==='agenda-event-status'){
  const allowed=['scheduled','confirmed','arrived','in_progress','completed','attended'];
  assert(allowed.includes(body.status),'Situação inválida.');
  const eventRow=db.agendaEvents.find(row=>row.id===body.id);
  const entry=entries.find(row=>row.id===body.id&&row.kind==='appointment');
  assert(eventRow||entry,'Agendamento não encontrado.');
  if(eventRow)eventRow.status=body.status;
  else saveEntry({id:entry.id,personId:entry.person_id,kind:'appointment',version:entry.version,data:{...entry.data,status:body.status}});
  return {ok:true,result:{id:body.id,status:body.status},agenda:agendaState()};
 }
 if(action==='agenda-waitlist-save'){
  const row={id:body.id||randomUUID(),patient:String(body.patient||'').trim(),personId:body.personId||null,procedure:String(body.procedure||'').trim(),preferredOn:body.preferredOn||null,preferredTime:body.preferredTime||null,notes:String(body.notes||'').trim(),notified:false,createdOn:today};
  assert(row.patient,'Informe a paciente da lista de espera.');
  const existing=row.id?db.waitlist.find(item=>item.id===row.id):null;
  if(existing)Object.assign(existing,row);else db.waitlist.push(row);
  return {ok:true,result:{id:row.id},agenda:agendaState(),waitlist:clone(db.waitlist)};
 }
 if(action==='agenda-waitlist-remove'){
  const index=db.waitlist.findIndex(row=>row.id===body.id);
  assert(index>=0,'Registro da lista de espera não encontrado.');
  db.waitlist.splice(index,1);
  return {ok:true,result:{id:body.id},agenda:agendaState(),waitlist:clone(db.waitlist)};
 }
 return legacyApi(action,body,url);
}
const routinePatients={};
for(const [key,label]of Object.entries({combo:'Ana Rotina Fictícia',skin:'Bia Clube Fictício',botox4:'Carla Ciclo Quatro Fictício',botox6:'Dora Ciclo Seis Fictício'})){const id=randomUUID(),rid=randomUUID();routinePatients[key]={id,recordId:rid,name:label};db.people.push({id,name:label,identity_name:label,version:1,phone:'31999990000',primary_record_id:rid});db.records.push({id:rid,person_id:id,version:1,person_version:1,cells:['Não iniciada',label,'31999990000','Exemplo inteiramente fictício para rotina completa.','',''],archived:false,source_id:null,created_at:today+'T09:00:00Z'});db.profiles.push({id,person_id:id,version:1,contact_preference:'allowed',club_botox:false,club_skin:false,lost:false});}
for(const [id,data]of Object.entries({'routine-combo':{name:'Combo microagulhamento 3 sessões',type:'combo',procedureKey:'microneedling',price:1500,sessions:3},'routine-cleansing':{name:'Limpeza de pele de demonstração',type:'procedure',procedureKey:'cleansing',price:300,sessions:null},'club-skin':{name:'Clube da Pele em Dia',type:'annual-club',procedureKey:'cleansing',price:1200,sessions:null,clubKind:'skin'},'club-botox':{name:'Clube do Botox',type:'annual-club',procedureKey:'botox',price:2400,sessions:null,clubKind:'botox'}}))catalogRows.push({id,version:1,data:validateClinicCatalogItem({...data,active:true,description:'Catálogo fictício do teste ponta a ponta.'})});
// Demonstração do fim de vigência explícito do clube (Geane, 10/12/2026):
// Carla tem fim informado (03/08/2026 a 31/12/2026, como a Marcia); Dora
// não tem fim informado e a vigência segue o padrão de 12 meses. Nomes e
// dados inteiramente fictícios, nunca copiados de pacientes reais.
const demoCarlaId=routinePatients.botox4.id,demoDoraId=routinePatients.botox6.id;
db.profiles.find(row=>row.person_id===demoCarlaId).club_botox=true;
db.profiles.find(row=>row.person_id===demoDoraId).club_botox=true;
// Carla como no mockup da Geane (10/12/2026): 38 anos, (11) 99999-4444,
// carla@email.com e selo VIP (gasto total fictício ≥ R$ 20 mil).
db.profiles.find(row=>row.person_id===demoCarlaId).total_spent=21480;
db.people.find(row=>row.id===demoCarlaId).phone='11999994444';
const carlaClubEntryId=randomUUID();
entries.push({id:carlaClubEntryId,person_id:demoCarlaId,kind:'planning',version:1,archived:false,created_at:today,data:validateChartData('planning',{mode:'botox-club',plan:'4-month',startOn:'2026-08-03',endOn:'2026-12-31',status:'active',paidBaseline:8,linkedPaidBaseline:0,installmentId:null,notes:'Demonstração do fim de vigência explícito: agosto a dezembro de 2026.'})});
entries.push({id:randomUUID(),person_id:demoDoraId,kind:'planning',version:1,archived:false,created_at:today,data:validateChartData('planning',{mode:'botox-club',plan:'6-month',startOn:'2026-09-18',status:'active',paidBaseline:6,linkedPaidBaseline:0,installmentId:null,notes:'Demonstração do padrão: sem fim informado, a vigência é de 12 meses.'})});
// Ficha da Carla — Visão geral, tela 01 (Geane, 10/12/2026). Dados
// inteiramente fictícios e coerentes entre si, para demonstrar a tela nova:
// anamnese com alertas, 1ª aplicação do clube realizada, 2ª agendada e
// orçamento de preenchimento labial em aberto. Nada aqui é dado real.
const carlaRecord=db.records.find(row=>row.person_id===demoCarlaId);
carlaRecord.cells[2]='11999994444';
carlaRecord.cells[3]='Anamnese atualizada em 22/07/2026.\nAlergias: Dipirona — urticária; látex.\nMedicamentos em uso: Losartana 50 mg, 1x ao dia; vitamina D 2.000 UI.\nIntercorrências anteriores: Hematoma leve após botox em 2025, resolvido sem intervenção.\nCondições de atenção: Hipertensão arterial controlada.';
carlaRecord.cells[4]='22/07/2026';
carlaRecord.cells[5]='Botox · Preenchimento labial';
entries.push({id:randomUUID(),person_id:demoCarlaId,kind:'identity',version:1,archived:false,created_at:today,data:{cpf:'',status:'active',birthDate:'1988-03-14',notes:'',intake:{origin:'Instagram',city:'Viçosa',contactChannel:'WhatsApp',contactTime:'Tarde',email:'carla@email.com'}}});
const carlaBotox=saveProcedure({personId:demoCarlaId,procedureKey:'botox',performedOn:'2026-08-03',maintenanceOn:'2026-12-03',amount:890,notes:'Botox terço superior — 1ª aplicação do Clube do Botox.',chartData:{name:'Botox terço superior',procedureKey:'botox',quantity:1},receiptData:{date:'2026-08-03',procedure:'Botox terço superior',quoted:890,gross:890,net:890,paymentMethod:'Pix',status:'Recebido'}});
saveProcedure({personId:demoCarlaId,procedureKey:'microneedling',performedOn:'2026-07-22',maintenanceOn:'2026-08-21',amount:1500,notes:'Microagulhamento — sessão única.',chartData:{name:'Microagulhamento',procedureKey:'microneedling',quantity:1},receiptData:{date:'2026-07-22',procedure:'Microagulhamento',quoted:1500,gross:1500,net:1500,paymentMethod:'Pix',status:'Recebido'}});
saveEntry({personId:demoCarlaId,kind:'appointment',version:0,data:{title:'Botox — 1ª aplicação do Clube do Botox',scheduledOn:'2026-08-03',scheduledTime:'14:00',status:'completed',botoxClubId:carlaClubEntryId,botoxClubCycle:1,procedureId:carlaBotox.id,notes:'1ª aplicação do plano de 3 aplicações.'}});
const carlaNextAppointment=saveEntry({personId:demoCarlaId,kind:'appointment',version:0,data:{title:'Botox — 2ª aplicação do Clube do Botox',scheduledOn:'2026-12-03',scheduledTime:'14:00',status:'scheduled',botoxClubId:carlaClubEntryId,botoxClubCycle:2,notes:'2ª aplicação do plano de 3 aplicações.'}});
saveEntry({personId:demoCarlaId,kind:'budget',version:0,data:{title:'Preenchimento labial',presentedOn:'2026-10-26',items:[{id:randomUUID(),name:'Preenchimento labial',procedureKey:'filler',quantity:1,unitPrice:900,status:'pending'}],notes:'Orçamento apresentado em 26/10/2026. Aguardando decisão da paciente.'}});
const carlaCadenceId=randomUUID();
db.cadences.push({id:carlaCadenceId,person_id:demoCarlaId,version:1,kind:'manual',status:'active',started_on:today});
db.tasks.push({id:randomUUID(),person_id:demoCarlaId,cadence_id:carlaCadenceId,version:1,kind:'manual',step_key:'manual',step_index:0,scheduled_on:'2026-11-26',status:'pending',reason:'Confirmar 2ª aplicação do Clube do Botox em 03/12'});
// Ficha da Carla — Prontuário, tela 02 (Geane, 10/12/2026). Dados
// inteiramente fictícios e coerentes com a tela 01: protocolos com saldo
// (Lumina Skin 2/4, Bioestimulador 1/2), preenchimento mandibular por
// quantidade (4 mL planejado, 2 mL contratado, 1 mL executado) e avaliação
// clínica. Sem recebimentos novos: os totais financeiros da Visão geral
// (Contratado R$ 2.390,00) não mudam. Nada aqui é dado real.
const luminaGroupId=randomUUID(),bioGroupId=randomUUID();
const carlaLumina=saveProcedure({personId:demoCarlaId,procedureKey:'other',performedOn:'2026-09-10',amount:null,notes:'Protocolo Lumina Skin — 4 sessões contratadas. Sessões registradas uma a uma.',chartData:{name:'Protocolo Lumina Skin',procedureKey:'other',quantity:1,sessionCount:4,groupId:luminaGroupId,groupName:'Protocolo Lumina Skin',professional:'Dra. Geane Lelis'}});
saveEntry({personId:demoCarlaId,kind:'combo-session',version:0,data:{groupId:luminaGroupId,sessionNumber:1,performedOn:'2026-09-10',status:'completed',items:[{procedureId:carlaLumina.id,quantity:1,procedureName:'Protocolo Lumina Skin — Sessão 1',product:'Sérum renovador e solução de limpeza',lot:'LOTE-LS-01',applicationUnits:null,notes:'Pele com boa tolerância; sem intercorrências.'}],notes:'1ª sessão do Protocolo Lumina Skin realizada.'}});
saveEntry({personId:demoCarlaId,kind:'combo-session',version:0,data:{groupId:luminaGroupId,sessionNumber:2,performedOn:'2026-10-08',status:'completed',items:[{procedureId:carlaLumina.id,quantity:1,procedureName:'Protocolo Lumina Skin — Sessão 2',product:'Sérum renovador e solução de limpeza',lot:'LOTE-LS-02',applicationUnits:null,notes:'Evolução: textura mais uniforme; manter o protocolo.'}],notes:'2ª sessão do Protocolo Lumina Skin realizada.'}});
const carlaBio=saveProcedure({personId:demoCarlaId,procedureKey:'biostimulator',performedOn:'2026-10-15',amount:null,notes:'Bioestimulador de colágeno — 2 sessões contratadas.',chartData:{name:'Bioestimulador de colágeno',procedureKey:'biostimulator',quantity:1,sessionCount:2,groupId:bioGroupId,groupName:'Bioestimulador de colágeno',professional:'Dra. Geane Lelis'}});
saveEntry({personId:demoCarlaId,kind:'combo-session',version:0,data:{groupId:bioGroupId,sessionNumber:1,performedOn:'2026-10-15',status:'completed',items:[{procedureId:carlaBio.id,quantity:1,procedureName:'Bioestimulador de colágeno — Sessão 1',product:'Bioestimulador de colágeno',lot:'LOTE-BIO-07',applicationUnits:null,notes:'Aplicação sem intercorrências; retorno em 30 dias.'}],notes:'1ª sessão do bioestimulador realizada.'}});
const carlaMandibular=saveProcedure({personId:demoCarlaId,procedureKey:'filler',performedOn:'2026-10-10',amount:null,notes:'Preenchimento mandibular — 1 mL aplicado (1ª parte da contratação de 2 mL). Técnica: cânula 22G; sem intercorrências.',chartData:{name:'Preenchimento mandibular',procedureKey:'filler',quantity:2,volumeMl:1,product:'Ácido hialurônico',lot:'LOTE-HA-014',professional:'Dra. Geane Lelis',returnOn:'2027-01-10'}});
saveEntry({personId:demoCarlaId,kind:'planning',version:0,data:{mode:'procedure-plan',title:'Preenchimento mandibular',scheduledOn:'2026-10-26',status:'planned',items:[{id:randomUUID(),name:'Preenchimento mandibular',procedureKey:'filler',quantity:4,unitPrice:900,notes:'Plano original: 4 mL.'}],discount:0,downPayment:0,installments:1,paymentMethod:'Pix',notes:'Planejamento original preservado: 4 mL planejados, 2 mL contratados, 1 mL executado.'}});
// Ficha da Carla — Planejamento Clínico novo, tela 03 (Geane, 10/12/2026).
// Plano "Rejuvenescimento Global" com proposta apresentada em 26/10/2026,
// contratação em grupo (mandibular 2 mL + labial 1 mL, R$ 5.196,50) com
// entrada Pix confirmada e 2 parcelas de R$ 2.000, crédito de serviço de
// R$ 300 no parcelamento e 1 mL mandibular já executado em 10/10/2026.
// Dados inteiramente fictícios.
const carlaPlanItems=[
 {id:randomUUID(),name:'Preenchimento labial',procedureKey:'filler',quantity:1,unitPrice:1890,unit:'mL',region:'Lábios',priority:'alta'},
 {id:randomUUID(),name:'Preenchimento malar',procedureKey:'filler',quantity:2,unitPrice:1890,unit:'mL',region:'Malar',priority:'alta'},
 {id:randomUUID(),name:'Preenchimento mandibular',procedureKey:'filler',quantity:4,unitPrice:1790,unit:'mL',region:'Mandíbula',priority:'alta'},
 {id:randomUUID(),name:'Preenchimento de mento',procedureKey:'filler',quantity:2,unitPrice:1790,unit:'mL',region:'Mento',priority:'média'},
 {id:randomUUID(),name:'Protocolo Lumina Skin',procedureKey:'other',quantity:4,unitPrice:890,unit:'sessões',region:'Face',priority:'média'},
];
const carlaPlan=saveEntry({personId:demoCarlaId,kind:'planning',version:0,data:{mode:'procedure-plan',title:'Rejuvenescimento Global',scheduledOn:'2026-10-26',status:'in_progress',complaint:'Harmonização do rosto como um todo, com naturalidade.',objectives:['Suavizar o terço inferior','Valorizar o contorno mandibular','Uniformizar a textura da pele'],classification:'Full face',items:carlaPlanItems,notes:'Planejamento clínico completo, independente da capacidade financeira da paciente.'}});
carlaPlan.created_at='2026-10-26T12:00:00Z';
const carlaOldPlan=entries.find(row=>row.kind==='planning'&&row.data?.mode==='procedure-plan'&&row.data?.title==='Preenchimento mandibular');
if(carlaOldPlan)carlaOldPlan.created_at='2026-10-26T10:00:00Z';
const carlaProposalItems=[
 {id:randomUUID(),planItemId:carlaPlanItems[0].id,name:'Preenchimento labial',procedureKey:'filler',quantity:1,unitPrice:1890,unit:'mL',region:'Lábios',status:'pending'},
 {id:randomUUID(),planItemId:carlaPlanItems[1].id,name:'Preenchimento malar',procedureKey:'filler',quantity:1,unitPrice:1890,unit:'mL',region:'Malar',status:'pending'},
 {id:randomUUID(),planItemId:carlaPlanItems[2].id,name:'Preenchimento mandibular',procedureKey:'filler',quantity:2,unitPrice:1790,unit:'mL',region:'Mandíbula',status:'pending'},
 {id:randomUUID(),planItemId:carlaPlanItems[4].id,name:'Protocolo Lumina Skin',procedureKey:'other',quantity:4,unitPrice:890,unit:'sessões',region:'Face',status:'pending'},
];
const carlaProposal=saveEntry({personId:demoCarlaId,kind:'budget',version:0,data:{mode:'proposal',title:'Rejuvenescimento Global — proposta apresentada',status:'presented',presentedOn:'2026-10-26',planId:carlaPlan.id,items:carlaProposalItems,discountType:'percent',discountValue:5,paymentMethod:'Pix',installments:2,downPayment:1196.50,notes:'Proposta apresentada em 26/10/2026.'}});
const carlaGroup=proposalGroup(carlaProposal,[carlaProposalItems[0].id,carlaProposalItems[2].id]);
const carlaContractData={...validateChartData('contract',{title:'Rejuvenescimento Global — mandíbula e lábios',procedureKey:'other',contractedOn:'2026-10-26',amount:carlaGroup.amount,chartData:{name:'Rejuvenescimento Global — mandíbula e lábios'},notes:'Contratação em grupo a partir da proposta apresentada.',status:'active',terms:{type:'package',items:carlaGroup.items,release:'immediate',paymentMethod:'Pix'}},{today}),proposalSource:carlaGroup.source,proposalItems:carlaGroup.items};
const carlaContractId=randomUUID();
const carlaFinance=await prepareContractPayment({body:{data:carlaContractData,payment:{installments:2,firstDueOn:'2026-11-08',plannedPaymentMethod:'Pix'},receiptData:{date:'2026-10-26',procedure:'Rejuvenescimento Global — mandíbula e lábios',quoted:carlaGroup.amount,gross:1196.50,net:1196.50,paymentMethod:'Pix',status:'Recebido',receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{'1':'2026-10-26'}}}},contractId:carlaContractId,personId:demoCarlaId,patient:db.people.find(row=>row.id===demoCarlaId),actor:{actorName:'Prévia fictícia'}});
entries.push({id:carlaContractId,person_id:demoCarlaId,kind:'contract',version:1,archived:false,data:carlaContractData,created_at:'2026-10-26T12:00:00Z'});
for(const payload of [carlaFinance.receipt,carlaFinance.installment,...carlaFinance.additionalReceipts].filter(Boolean)){
 if(payload.kind==='installment')payload.data.settlementCredits=[{id:randomUUID(),label:'Crédito — sessão de microagulhamento (permuta)',amount:300,recordedOn:'2026-11-05'}];
 items.push({id:payload.id,kind:payload.kind,version:1,archived:false,data:clone(payload.data)});
}
carlaProposal.data.items=carlaProposal.data.items.map(row=>[carlaProposalItems[0].id,carlaProposalItems[2].id].includes(row.id)?{...row,contractId:carlaContractId}:row);
carlaProposal.version++;
saveEntry({personId:demoCarlaId,kind:'planning',version:0,data:{mode:'contract-use',targetType:'contract',targetId:carlaContractId,itemId:carlaProposalItems[2].id,procedureId:carlaMandibular.id,quantity:1,linked:true}});
saveEntry({personId:demoCarlaId,kind:'appointment',version:0,data:{title:'Avaliação clínica — Planejamento e ajustes',scheduledOn:'2026-10-20',scheduledTime:'15:00',status:'completed',notes:'Avaliação clínica com revisão do plano e ajustes.'}});
// Ficha da Carla — Documentos + EstetikSign, tela 05 (Geane, 10/12/2026).
// Modelos da clínica e documentos da Carla: contrato gerado da contratação
// confirmada (parcial: malar e mento não contratados nesta etapa), termo de
// consentimento do preenchimento pendente, anamnese revisada, autorização
// de imagem com publicidade recusada, orientação pré-botox enviada e sessão
// de assinatura aberta. Dados inteiramente fictícios.
const docTemplate=(name,category,body,extra={})=>{const row={id:randomUUID(),version:1,name,category,description:extra.description||'',header:'Clínica Geane · EstetikHub',footer:'EstetikHub — Sua clínica, em um só lugar.',logoText:'EstetikHub',body,clauses:extra.clauses||[],questions:extra.questions||[],procedureKeys:extra.procedureKeys||[],active:true};documentTemplates.push(row);return row;};
const contractTemplate=docTemplate('Contrato de prestação de serviços estéticos','contract','Contrato de prestação de serviços estéticos\n\nContratante: {{name}} ({{document}}), doravante PACIENTE.\nContratada: {{clinicTradeName}} — {{clinicName}}, doravante CLÍNICA.\n\nServiços contratados: {{contractedItems}}.\nValor total: {{total}}.\nForma de pagamento: {{paymentMethod}}.\nParcelamento: {{installments}} parcelas de {{installmentAmount}}.\nPrazo de execução: até {{executionDeadline}}.\n\nO presente contrato registra os serviços efetivamente contratados nesta etapa. Serviços planejados e não contratados ({{notContractedItems}}) podem ser contratados depois, sem obrigação.',{clauses:[{title:'Objeto',text:'Prestação dos serviços estéticos contratados, conforme o planejamento clínico aprovado.',optional:false},{title:'Prazo de execução',text:'Os serviços serão executados dentro do prazo de execução registrado, salvo reagendamento combinado.',optional:false},{title:'Cancelamento',text:'O cancelamento segue as condições combinadas na contratação, com registro por escrito.',optional:false},{title:'Substituição e transferência',text:'A substituição de procedimentos ou a transferência para outra pessoa segue avaliação clínica e registro por escrito.',optional:true},{title:'Obrigações da paciente',text:'Comparecer aos agendamentos, seguir as orientações pré e pós-procedimento e informar alterações de saúde.',optional:false}]});
const consentFillerTemplate=docTemplate('Termo de consentimento — Preenchimento com ácido hialurônico','consent','Termo de consentimento informado\n\nEu, {{name}}, declaro que recebi as informações sobre o preenchimento com ácido hialurônico, incluindo benefícios, riscos, cuidados pré e pós-procedimento e alternativas. Autorizo a realização do procedimento conforme o planejamento clínico.',{procedureKeys:['filler'],clauses:[{title:'Riscos e cuidados',text:'Inchaço, hematoma e sensibilidade local são comuns e transitórios. Seguir as orientações pós-procedimento reduz os riscos.',optional:false}]});
docTemplate('Termo de consentimento — Botox','consent','Termo de consentimento informado\n\nEu, {{name}}, declaro que recebi as informações sobre a aplicação de toxina botulínica (Botox), incluindo benefícios, riscos, cuidados pré e pós-procedimento e alternativas. Autorizo a realização do procedimento conforme o planejamento clínico.',{procedureKeys:['botox'],clauses:[{title:'Riscos e cuidados',text:'Dor leve no local, hematoma e assimetria temporária são possíveis. O efeito é temporário e a duração varia por pessoa.',optional:false}]});
const anamnesisTemplate=docTemplate('Anamnese — avaliação inicial','anamnesis','Anamnese — avaliação inicial da paciente {{name}}.',{questions:[
 {id:'q1',text:'Você tem alguma alergia conhecida (medicamentos, látex, alimentos)?',type:'open',required:true},
 {id:'q2',text:'Você usa algum medicamento atualmente?',type:'open',required:true},
 {id:'q3',text:'Já teve alguma intercorrência em procedimentos estéticos anteriores?',type:'yes-no',required:false},
 {id:'q4',text:'Descreva a intercorrência, se houver.',type:'open',required:false,dependsOn:{questionId:'q3',value:'Sim'}},
 {id:'q5',text:'Você tem alguma condição de saúde que a clínica deva conhecer (ex.: hipertensão, diabetes, gestação)?',type:'open',required:false},
 {id:'q6',text:'Você está gestante ou amamentando?',type:'yes-no',required:false},
]});
docTemplate('Autorização de uso de imagem','image-authorization','Autorização de uso de imagem\n\nEu, {{name}}, autorizo o uso da minha imagem conforme as finalidades registradas nesta autorização, podendo revogá-la a qualquer momento.',{});
const preGuidanceTemplate=docTemplate('Orientações pré-procedimento — Botox','pre-guidance','Orientações pré-procedimento — Botox\n\nEvite anti-inflamatórios e álcool nas 24 horas anteriores. Informe o uso de medicamentos. Chegue com a pele limpa, sem maquiagem na região.',{});
docTemplate('Orientações pós-procedimento — Botox','post-guidance','Orientações pós-procedimento — Botox\n\nNão deite nas 4 horas seguintes. Evite massagem na região por 24 horas. Atividade física leve após 24 horas.',{});
const carlaContractDoc=buildContractDocument({patient:{name:'Carla Silva',cpf:'',document:'',birthDate:'1988-03-14',phone:'11999994444',email:'carla@email.com',legalGuardian:''},clinic:{name:'Clínica Geane',tradeName:'EstetikHub',cnpj:'',address:'',professionalName:'Dra. Geane Lelis',professionalRegistration:''},contract:{id:carlaContractId,title:carlaContractData.title,contractedOn:'2026-10-26',amount:carlaGroup.amount,total:carlaGroup.amount,items:carlaGroup.items.map(item=>({id:item.id,name:item.name,quantity:item.quantity,unit:'mL',unitPrice:item.unitPrice})),terms:{endOn:null},plannedPaymentMethod:'Pix'},planning:{title:carlaPlan.data.title,objectives:carlaPlan.data.objectives,items:carlaPlanItems},ledger:{data:{installments:2,installmentAmount:2000,downPayment:1196.50,paymentMethod:'Pix',dueDates:[]}},template:contractTemplate,today});
const carlaContractDocRow=saveEntry({personId:demoCarlaId,kind:'patient-document',version:0,data:{...carlaContractDoc,contractId:carlaContractId,status:'awaiting-signature',audit:[{on:'2026-10-26',by:'Sistema',action:'gerado',note:'Contrato gerado da contratação confirmada e revisado.'}]}});
const carlaConsentDocRow=saveEntry({personId:demoCarlaId,kind:'patient-document',version:0,data:{category:'consent',title:'Termo de consentimento — Preenchimento com ácido hialurônico — filler',templateId:consentFillerTemplate.id,templateVersion:1,status:'awaiting-signature',procedureKeys:['filler'],body:consentFillerTemplate.body.replace('{{name}}','Carla Silva'),clauses:consentFillerTemplate.clauses.map(clause=>({title:clause.title,text:clause.text,included:true})),signatories:[{role:'patient',name:'Carla Silva',document:'',status:'pending'}],signatures:[],modality:null,verificationCode:null,hash:null,versionHistory:[],audit:[{on:'2026-10-26',by:'Sistema',action:'gerado',note:'Termo sugerido conforme os procedimentos contratados.'}]}});
const carlaAnamnesisResponses=[
 {questionId:'q1',question:'Você tem alguma alergia conhecida (medicamentos, látex, alimentos)?',answer:'Dipirona — urticária; látex'},
 {questionId:'q2',question:'Você usa algum medicamento atualmente?',answer:'Losartana 50 mg, 1x ao dia; vitamina D 2.000 UI'},
 {questionId:'q3',question:'Já teve alguma intercorrência em procedimentos estéticos anteriores?',answer:'Sim'},
 {questionId:'q4',question:'Descreva a intercorrência, se houver.',answer:'Hematoma leve após botox em 2025, resolvido sem intervenção.'},
 {questionId:'q5',question:'Você tem alguma condição de saúde que a clínica deva conhecer (ex.: hipertensão, diabetes, gestação)?',answer:'Hipertensão arterial controlada'},
 {questionId:'q6',question:'Você está gestante ou amamentando?',answer:'Não'},
];
saveEntry({personId:demoCarlaId,kind:'patient-document',version:0,data:{category:'anamnesis',title:'Anamnese',templateId:anamnesisTemplate.id,templateVersion:1,status:'reviewed',responses:carlaAnamnesisResponses,alerts:anamnesisAlertsFromResponses(carlaAnamnesisResponses),reviewedBy:'Dra. Geane Lelis',reviewedOn:'2026-10-26',professionalNotes:'Anamnese conferida na avaliação de 26/10/2026.',body:'Anamnese registrada conforme o modelo Anamnese — avaliação inicial.',clauses:[],signatories:[{role:'patient',name:'Carla Silva',document:'',status:'pending'}],signatures:[],modality:null,verificationCode:null,hash:null,versionHistory:[],audit:[{on:'2026-10-26',by:'Dra. Geane Lelis',action:'revisao-anamnese',note:'Anamnese conferida na avaliação.'}]}});
saveEntry({personId:demoCarlaId,kind:'image-authorization',version:0,data:{purposes:{clinical:'granted',social:'refused','before-after':'granted',advertising:'refused',classes:'pending',scientific:'pending'},notes:'Autoriza uso clínico e antes/depois; recusa redes sociais e publicidade.',signedOn:'2026-10-26',signedBy:'Carla Silva',status:'active',revokedOn:null,revokedReason:null,audit:[{on:'2026-10-26',by:'Equipe',action:'autorizacao-imagem',note:'Autorizações de uso de imagem registradas por finalidade.'}]}});
saveEntry({personId:demoCarlaId,kind:'patient-document',version:0,data:{category:'pre-guidance',title:'Orientações pré-procedimento — Botox — Botox — 2ª aplicação do Clube do Botox',templateId:preGuidanceTemplate.id,templateVersion:1,status:'sent',appointmentId:carlaNextAppointment.id,body:preGuidanceTemplate.body,clauses:[],signatories:[{role:'patient',name:'Carla Silva',document:'',status:'pending'}],signatures:[],modality:null,verificationCode:null,hash:null,sentOn:'2026-11-30',sentChannel:'whatsapp',readOn:null,versionHistory:[],audit:[{on:'2026-11-30',by:'Equipe',action:'envio-orientacao',note:'Orientações pré-procedimento enviadas por WhatsApp para o atendimento de 03/12/2026.'}]}});
saveEntry({personId:demoCarlaId,kind:'signature-session',version:0,data:{title:'Sessão de assinatura — Rejuvenescimento Global',mode:'presential',status:'open',documentIds:[carlaContractDocRow.id,carlaConsentDocRow.id],signatory:{name:'Carla Silva',document:'',role:'patient'},events:[{on:'2026-10-26',by:'Equipe',action:'sessao-aberta',note:'Sessão de assinatura aberta com 2 documento(s).'}]}});
// ---- Reestruturação da Agenda (Geane, 10/12/2026): eventos fictícios
// da semana 2026-11-02..08 para revisar a grade (almoço recorrente,
// reunião, curso, compromisso pessoal privado, férias de fim de ano)
// e agendamentos a mais na semana. Nomes e dados inteiramente fictícios.
const agendaSeedAppointment=(personId,title,on,time,status,durationMinutes,visitType,procedures)=>{
 const row=saveEntry({personId,kind:'appointment',version:0,data:{title,scheduledOn:on,scheduledTime:time,status,notes:'Agendamento fictício da semana de demonstração.'}});
 db.agendaEventMeta[row.id]={durationMinutes,visitType,procedures,professional:'Dra. Geane Lelis',room:'Sala 1',history:[]};
 return row;
};
agendaSeedAppointment(db.people[1].id,'Limpeza de pele','2026-11-04','10:00','confirmed',60,'patient',['Limpeza de pele']);
agendaSeedAppointment(db.people[0].id,'Microagulhamento — sessão 2','2026-11-05','15:00','scheduled',90,'patient',['Microagulhamento']);
agendaSeedAppointment(db.people[2].id,'Botox — manutenção','2026-11-06','09:30','confirmed',60,'return',['Botox']);
// Metadados dos três agendamentos já existentes no dia 2026-11-08.
for(const [index,durationMinutes,visitType]of [[0,60,'first'],[1,60,'patient'],[2,45,'return']]){
 const entry=entries.find(row=>row.kind==='appointment'&&row.data.scheduledOn===today&&row.data.scheduledTime===['09:00','10:30','14:00'][index]);
 if(entry)db.agendaEventMeta[entry.id]={durationMinutes,visitType,procedures:[entry.data.title],professional:'Dra. Geane Lelis',room:'Sala 1',history:[]};
}
const agendaSeedEvent=(event)=>{
 const row={...normalizeAgendaEvent(event),id:randomUUID(),history:[{at:today+'T15:00:00-03:00',by:'Prévia fictícia',note:'Evento fictício da semana de demonstração.'}]};
 db.agendaEvents.push(row);return row;
};
// Almoço recorrente seg–sex 12:30–14:00, na semana de demonstração.
for(const on of expandRecurrence({frequency:'custom',weekdays:[1,2,3,4,5],endOn:'2026-11-06'},'2026-11-02')){
 agendaSeedEvent({kind:'block',on,time:'12:30',durationMinutes:90,title:'Almoço'});
}
agendaSeedEvent({kind:'professional',on:'2026-11-03',time:'09:00',durationMinutes:30,title:'Reunião de equipe'});
agendaSeedEvent({kind:'professional',on:'2026-11-03',time:'14:00',durationMinutes:120,title:'Curso online'});
agendaSeedEvent({kind:'professional',on:'2026-11-06',time:'16:00',durationMinutes:60,title:'Planejamento administrativo'});
agendaSeedEvent({kind:'personal',on:'2026-11-07',time:'10:00',durationMinutes:120,title:'Consulta médica pessoal',private:true});
agendaSeedEvent({kind:'vacation',on:'2026-12-24',endOn:'2026-12-26',title:'Férias — fim de ano'});
db.waitlist.push(
 {id:randomUUID(),patient:'Sofia Martins',personId:db.people[6]?.id||null,procedure:'Botox',preferredOn:'2026-11-05',preferredTime:'manhã',notes:'Prefere manhã.',notified:false,createdOn:today},
 {id:randomUUID(),patient:'Carolina Dias',personId:db.people[7]?.id||null,procedure:'Preenchimento labial',preferredOn:'2026-11-06',preferredTime:'tarde',notes:'Prefere sexta à tarde.',notified:false,createdOn:today},
);
const initialMemory=memorySnapshot(),initialClinical=clone(db);
const previewScript="(()=>{document.addEventListener('click',event=>{const a=event.target.closest('a[href]');if(a&&/^(https?:\\/\\/wa[.]me|tel:)/.test(a.getAttribute('href'))){event.preventDefault();event.stopImmediatePropagation();alert('Prévia fictícia: nenhum contato será aberto ou enviado.');}},true);const requested=new URL(location.href).searchParams.get('previewView');if(!requested)return;const timer=setInterval(()=>{if(document.querySelector('#startup:not(.hidden)'))return;const button=document.querySelector('[data-view=\"'+requested+'\"]');if(button){button.click();clearInterval(timer);}},100);setTimeout(()=>clearInterval(timer),15000);})();";
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'};
const server=http.createServer(async(request,response)=>{try{
 response.setHeader('Cache-Control','no-store');if(contentSecurityPolicy)response.setHeader('Content-Security-Policy',contentSecurityPolicy);const url=new URL(request.url,'http://127.0.0.1');
 if(url.pathname==='/__qa/reset'&&request.method==='POST'){restoreMemory(clone(initialMemory));Object.assign(db,clone(initialClinical));calls.length=0;failures.length=0;response.setHeader('Content-Type','application/json');return response.end(JSON.stringify({reset:true,synthetic:true,productionWrites:0}));}
 if(url.pathname==='/__qa/state'){response.setHeader('Content-Type','application/json');return response.end(JSON.stringify({synthetic:true,databaseConnections:0,productionWrites:0,today,routinePatients,db,entries,items,history,calls,paymentEvents,requestCount:proposalRequests.size}));}
 if(url.pathname==='/__qa'){response.setHeader('Content-Type','application/json');return response.end(JSON.stringify({synthetic:true,databaseConnections:0,productionWrites:0,today,routinePatients,patients:db.people.length,personId,recordId,financeTabs:4,paymentLedgerId,legacyLedgerId:installmentId,bankRevenueId,customProtocols,autoClubPersonId,autoClubLedgerId,paymentSettingsVersion,financePaymentEvents:paymentEvents.length,catalogItems:catalogRows.length,campaignRecipients:campaignRows.length,apiCalls:calls.length,lastFailures:failures.slice(-5),links:{home:'/?previewView=dashboard',patients:'/?previewView=relationship-patients',relationship:'/?previewView=relationship-week',finance:'/?previewView=finance',campaigns:'/?previewView=campaigns',chart:'/?patient='+personId+'&patientTab=summary',queue:'/campaign-queue.html?campaign='+campaignId}}));}
 if(url.pathname==='/preview-navigation.js'){response.setHeader('Content-Type',mime['.js']);return response.end(previewScript);}
 if(url.pathname==='/api/data'){const chunks=[];for await(const chunk of request)chunks.push(chunk);const raw=Buffer.concat(chunks).toString(),body=raw?JSON.parse(raw):undefined,action=url.searchParams.get('action');calls.push({action,method:request.method,body:clone(body)});const value=await api(action,body,url);response.setHeader('Content-Type','application/json; charset=utf-8');return response.end(JSON.stringify(displayClinicPayload(value)));}
 assert(url.pathname==='/'||/^\/(?:assets\/)?[A-Za-z0-9-]+\.(?:js|css|svg|woff2|html|png|jpg)$/.test(url.pathname));const file=url.pathname==='/'?'public/index.html':'public'+url.pathname,ext=file.slice(file.lastIndexOf('.'));response.setHeader('Content-Type',mime[ext]||'application/octet-stream');let bytes=await readFile(file);if(ext==='.html')bytes=bytes.toString().replace('</body>','<script src="/preview-navigation.js" defer></script></body>');response.end(bytes);
 }catch(error){failures.push(error.message);response.writeHead(error.status||500,{'Content-Type':'application/json'});response.end(JSON.stringify({error:error.message}));}});
const port=Number(process.env.REFINED_PREVIEW_PORT||3344);await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));console.log(JSON.stringify({preview:'http://127.0.0.1:'+port,inspection:'http://127.0.0.1:'+port+'/__qa',personId,syntheticOnly:true,databaseConnections:0,productionWrites:0}));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{server.closeAllConnections();server.close(()=>process.exit(0));});
