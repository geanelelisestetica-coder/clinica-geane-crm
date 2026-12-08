import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {buildWorkflow,DEFAULT_ROUTINE,messageDraft} from '../lib/workflow.js';
import {summarizeOperations} from '../lib/operations.js';
import {buildRelationshipState} from '../lib/relationship-engine.js';
import {CRM_STAGES,classifyCrmStage} from '../lib/crm-stages.js';
import {buildFinanceReceivables} from '../lib/finance-receivables.js';
import {buildContractControl} from '../lib/contract-control.js';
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
import {proposalQuote,assertProposalEdit,assertProposalContract} from '../lib/proposals.js';

// Persistent preview using only synthetic in-memory storage. No browser driver,
// runtime credentials, SQL execution, production records or external service calls.
const output='private/routine-e2e-2026-11-08/browser',today=process.env.REFINED_PREVIEW_DAY||'2026-11-08',personId=randomUUID(),recordId=randomUUID(),installmentId=randomUUID();
const name='Paciente da ficha de teste',clone=value=>structuredClone(value);
// The pricing source is a local data literal too; never make outbound requests.
const pricingBundle='const model={procedureCatalog:[{sourceRow:1,name:"Peeling sintético"}],pricing:[{sourceRow:1,name:"Peeling sintético",currentPrice:450}]}';
globalThis.fetch=async input=>{const url=new URL(String(input));if(url.origin==='https://painel-precificacao-geane.vercel.app')return new Response(url.pathname==='/'?'<script src="/assets/preview.js"></script>':pricingBundle,{status:200,headers:{'Content-Type':'text/plain'}});throw Error('A prévia fictícia não acessa serviços externos.');};
const db={people:[{id:personId,name,phone:'31987654321',primary_record_id:recordId}],records:[{id:recordId,person_id:personId,version:1,person_version:1,cells:['Em andamento',name,'31987654321','Anotações sintéticas preservadas.','20/10/2026','Interesse de teste'],archived:false,source_id:null}],profiles:[{id:personId,person_id:personId,version:1,contact_preference:'allowed',club_botox:false,club_skin:false,lost:false}],procedures:[],quotes:[],cadences:[],tasks:[],appointments:[{id:randomUUID(),person_id:personId,scheduled_on:'2026-11-06',procedure_name:'Agendamento anterior preservado',status:'scheduled',notes:'Origem da agenda anterior'}],events:[]};
const catalogRows=[],catalogRequests=new Map(),catalogEvents=[],customProtocols=[];
const proposalRequests=new Map();
const entries=[],history=[],calls=[],failures=[],pageErrors=[],externalRequests=[],checks=[];let expectedConflicts=0,expectedInputRejections=0;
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
 const state=buildFinanceState(projected,settings,{today,year:Number(url?.searchParams.get('year')||2026),month:Number(url?.searchParams.get('month')||11),reportFrom:url?.searchParams.get('reportFrom')??undefined,reportTo:url?.searchParams.get('reportTo')??undefined,commercialRows});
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
const memorySnapshot=()=>({proposalRequests:clone([...proposalRequests]),items:clone(items),entries:clone(entries),history:clone(history),settings:clone(settings),version:paymentSettingsVersion,requests:clone([...paymentRequests]),events:clone(paymentEvents),catalog:clone(catalogRows),catalogRequests:clone([...catalogRequests]),catalogEvents:clone(catalogEvents)});
function restoreMemory(state){proposalRequests.clear();for(const [id,row]of state.proposalRequests||[])proposalRequests.set(id,row);items.splice(0,items.length,...state.items);entries.splice(0,entries.length,...state.entries);history.splice(0,history.length,...state.history);for(const key of Object.keys(settings))delete settings[key];Object.assign(settings,state.settings);paymentSettingsVersion=state.version;paymentRequests.clear();for(const [id,row]of state.requests)paymentRequests.set(id,row);paymentEvents.splice(0,paymentEvents.length,...state.events);catalogRows.splice(0,catalogRows.length,...state.catalog);catalogRequests.clear();for(const [id,row]of state.catalogRequests)catalogRequests.set(id,row);catalogEvents.splice(0,catalogEvents.length,...state.catalogEvents);}
function applyMemoryFinance(op,payload,reason=''){
 const prior=paymentRequests.get(payload.requestId);if(prior){assert.equal(prior.fingerprint,payload.fingerprint);return {...prior.result,replayed:true};}let before,result;
 if(op==='settings'){if(paymentSettingsVersion!==payload.version)stale();before=clone(settings);for(const key of Object.keys(settings))delete settings[key];Object.assign(settings,clone(payload.settings));paymentSettingsVersion++;result={id:'main',version:paymentSettingsVersion};}
 else{let row=items.find(row=>row.id===payload.id);if(row&&row.version!==payload.version||!row&&payload.version!==0)stale();before=clone(row||null);if(!row){row={id:payload.id,kind:payload.kind,version:0,archived:false};items.push(row);}if(op==='archive')row.archived=payload.archived;else row.data=clone(payload.data);row.version++;result={id:row.id,version:row.version};}
 paymentRequests.set(payload.requestId,{fingerprint:payload.fingerprint,result});paymentEvents.push({id:payload.eventId,kind:op,item_id:payload.id,actor_name:payload.actorName,payload:{before,after:clone(items.find(row=>row.id===payload.id)||settings),reason},created_at:new Date().toISOString()});return result;
}
const paymentRun=({sql,values})=>{
 if(sql.includes('apply_finance_correction')){const payload=JSON.parse(values[0]),before=memorySnapshot();try{const result=applyMemoryFinance('save',payload.main,payload.reason);for(const operation of payload.operations||[])applyMemoryFinance(operation.op,operation.payload,payload.reason);return [{result}];}catch(error){restoreMemory(before);throw error;}}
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
 if(['finance-payment','finance-replan','finance-payment-settings','finance-payment-reverse','finance-receipt-reverse','finance-receipt-unconfirm','finance-save','finance-archive','finance-settings'].includes(action))return mutateFinance(paymentDb,action,body,{actorName:'Prévia fictícia'});
 if(action==='finance-contexts')return readFinanceContexts(paymentDb,url.searchParams.get('personId'),{readCatalog:async()=>clinicState()});
 if(action==='clinic-settings')return clinicState();
 if(action==='clinic-catalog-save'){const prior=catalogRequests.get(body.requestId);if(prior)return clone(prior);const data=validateClinicCatalogItem(body.data);let row=catalogRows.find(row=>row.id===body.id);if(row&&row.version!==body.version)stale();if(!row){row={id:body.id,version:0};catalogRows.push(row);}row.data=data;row.version++;const result={ok:true,result:{id:row.id,version:row.version},state:clinicState()};catalogRequests.set(body.requestId,clone(result));return result;}
 if(action==='procedure-pricing')return clinicPricingPayload(clinicState().items);
 if(action==='patient-chart-save'){const fingerprint=chartFingerprint(action,body),prior=proposalRequests.get(body.requestId);if(prior){if(prior.fingerprint!==fingerprint)stale();return {ok:true,result:{...prior.result,replayed:true},chart:chart(body.personId)};}const row=saveEntry(body),result={id:row.id,version:row.version};proposalRequests.set(body.requestId,{fingerprint,result});return {ok:true,result,chart:chart(body.personId)};}
 if(action==='patient-chart-proposal-contract'){
  const fingerprint=chartFingerprint(action,body),prior=proposalRequests.get(body.requestId);if(prior){if(prior.fingerprint!==fingerprint)stale();return {ok:true,result:{...prior.result,replayed:true},chart:chart(body.personId),detail:detail(body.personId)};}
  const source=entries.find(row=>row.id===body.id&&row.person_id===body.personId);assert(source,'Orçamento fictício não encontrado');if(source.version!==body.version)stale();const quote=proposalQuote(source,body.itemId),data={...validateChartData('contract',body.data,{today}),proposalSource:quote.source};assertProposalContract(quote,data);const before=memorySnapshot();try{const id=financeReceiptIdentity(body.requestId+':proposal-contract'),finance=await prepareContractPayment({body:{...body,data},contractId:id,personId:body.personId,patient:relation().patients.find(row=>row.id===body.personId),actor:{actorName:'Prévia fictícia'}});entries.push({id,person_id:body.personId,kind:'contract',version:1,archived:false,data,created_at:new Date().toISOString()});for(const payload of [finance.receipt,finance.installment,...finance.additionalReceipts].filter(Boolean))items.push({id:payload.id,kind:payload.kind,version:1,archived:false,data:clone(payload.data)});source.data.items=source.data.items.map(row=>row.id===body.itemId?{...row,contractId:id}:row);source.version++;if(body.appointment)saveEntry({personId:body.personId,kind:'appointment',version:0,data:{title:data.title,status:'scheduled',contractId:id,...body.appointment}});const result={id,version:1,proposalId:source.id,itemId:body.itemId,proposalVersion:source.version};proposalRequests.set(body.requestId,{fingerprint,result});history.unshift({id:randomUUID(),person_id:body.personId,title:'Orçamento contratado',kind:'chart:proposal-contract',created_at:new Date().toISOString(),payload:{result:clone(result)}});return {ok:true,result,chart:chart(body.personId),detail:detail(body.personId)};}catch(error){restoreMemory(before);throw error;}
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
 return legacyApi(action,body,url);
}
const routinePatients={};
for(const [key,label]of Object.entries({combo:'Ana Rotina Fictícia',skin:'Bia Clube Fictício',botox4:'Carla Ciclo Quatro Fictício',botox6:'Dora Ciclo Seis Fictício'})){const id=randomUUID(),rid=randomUUID();routinePatients[key]={id,recordId:rid,name:label};db.people.push({id,name:label,identity_name:label,version:1,phone:'31999990000',primary_record_id:rid});db.records.push({id:rid,person_id:id,version:1,person_version:1,cells:['Não iniciada',label,'31999990000','Exemplo inteiramente fictício para rotina completa.','',''],archived:false,source_id:null,created_at:today+'T09:00:00Z'});db.profiles.push({id,person_id:id,version:1,contact_preference:'allowed',club_botox:false,club_skin:false,lost:false});}
for(const [id,data]of Object.entries({'routine-combo':{name:'Combo microagulhamento 3 sessões',type:'combo',procedureKey:'microneedling',price:1500,sessions:3},'routine-cleansing':{name:'Limpeza de pele de demonstração',type:'procedure',procedureKey:'cleansing',price:300,sessions:null},'club-skin':{name:'Clube da Pele em Dia',type:'annual-club',procedureKey:'cleansing',price:1200,sessions:null,clubKind:'skin'},'club-botox':{name:'Clube do Botox',type:'annual-club',procedureKey:'botox',price:2400,sessions:null,clubKind:'botox'}}))catalogRows.push({id,version:1,data:validateClinicCatalogItem({...data,active:true,description:'Catálogo fictício do teste ponta a ponta.'})});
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
