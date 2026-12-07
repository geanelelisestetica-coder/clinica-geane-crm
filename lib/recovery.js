import {createCipheriv,createDecipheriv,createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {offerTotals,chartMoneyCents} from './offer-pricing.js';
export const RECOVERY_VERSION='clinica-geane-recovery-v1';
export const RETENTION_DAYS=30;
export const BACKUP_PREFIX='clinica-geane/recovery/';
export const RECOVERY_TABLES={sources:'sources',records:'records',events:'events',people:'people',conversations:'conversations',workflow_events:'workflowEvents',clinic_settings:'settings',access_users:'accessUsers',access_events:'accessEvents',relationship_profiles:'relationshipProfiles',relationship_procedures:'relationshipProcedures',relationship_quotes:'relationshipQuotes',relationship_cadences:'relationshipCadences',relationship_tasks:'relationshipTasks',relationship_events:'relationshipEvents',relationship_appointments:'relationshipAppointments',relationship_requests:'relationshipRequests',finance_sources:'financeSources',finance_items:'financeItems',finance_settings:'financeSettings',finance_events:'financeEvents',finance_requests:'financeRequests'};
const relationshipTables=Object.entries(RECOVERY_TABLES).filter(([table])=>table.startsWith('relationship_'));
Object.assign(RECOVERY_TABLES,{patient_chart_entries:'patientChartEntries',patient_chart_requests:'patientChartRequests'});
Object.assign(RECOVERY_TABLES,{patient_merges:'patientMerges',clinic_catalog:'clinicCatalog',clinic_catalog_events:'clinicCatalogEvents',clinic_catalog_requests:'clinicCatalogRequests'});
Object.assign(RECOVERY_TABLES,{campaigns:'campaigns',campaign_recipients:'campaignRecipients',campaign_events:'campaignEvents',campaign_requests:'campaignRequests'});
const digest=v=>createHash('sha256').update(v).digest('hex');
const fail=(message,status=400)=>{const e=new Error(message);e.status=status;throw e;};
const own=v=>v&&typeof v==='object'&&!Array.isArray(v);
const json=v=>JSON.parse(JSON.stringify(v));
function keyBytes(value){const key=typeof value==='string'&&/^[a-f\d]{64}$/i.test(value.trim())?Buffer.from(value.trim(),'hex'):null;if(!key||key.length!==32)fail('Chave de recuperação indisponível ou inválida.',503);return key;}
function safeEqual(a,b){const aa=Buffer.from(a||''),bb=Buffer.from(b||'');return aa.length===bb.length&&timingSafeEqual(aa,bb);}
export function validCronSecret(request,secret=process.env.CRON_SECRET){return typeof secret==='string'&&secret.length>=32&&safeEqual(request.headers.get('authorization'),'Bearer '+secret);}
function assertUnique(rows,key,label){const ids=new Set();for(const r of rows){if(!own(r)||r[key]===undefined||ids.has(String(r[key])))fail('Backup inválido: identificadores repetidos ou ausentes em '+label+'.');ids.add(String(r[key]));}return ids;}
function array(value,key,required=true){if(value[key]===undefined&&!required)return [];if(!Array.isArray(value[key]))fail('Backup inválido: tabela '+key+' ausente.');return value[key];}
function validateRelationshipBackup(value,peopleIds,records,userIds,samePatient){
 if(!relationshipTables.some(([,key])=>Object.hasOwn(value,key)))return {};
 const tables=Object.fromEntries(relationshipTables.map(([,key])=>[key,array(value,key)])),counts={};
 for(const [key,rows]of Object.entries(tables)){
  assertUnique(rows,'id',key);counts[key]=rows.length;
  for(const row of rows){
   if(typeof row.id!=='string'||!row.id.trim()||!peopleIds.has(row.person_id))fail('Backup inválido: '+key+' sem paciente ou identificador correspondente.');
   if(row.actor_id!=null&&!userIds.has(row.actor_id))fail('Backup inválido: autor do relacionamento não encontrado.');
  }
 }
 const profiles=tables.relationshipProfiles,procedures=new Map(tables.relationshipProcedures.map(row=>[row.id,row])),quotes=new Map(tables.relationshipQuotes.map(row=>[row.id,row])),cadences=new Map(tables.relationshipCadences.map(row=>[row.id,row])),tasks=new Map(tables.relationshipTasks.map(row=>[row.id,row])),recordMap=new Map(records.map(row=>[row.id,row]));
 const reference=(row,field,map,label,required=false)=>{
  if(row[field]==null){if(required)fail('Backup inválido: '+label+' sem '+field+'.');return null;}
  const target=map.get(row[field]);if(!target||!samePatient(target.person_id,row.person_id))fail('Backup inválido: '+label+' com vínculo '+field+' ausente ou de outro paciente.');return target;
 };
 const sameParent=(row,parent,field,label)=>{if(row[field]!=null&&parent?.[field]!=null&&row[field]!==parent[field])fail('Backup inválido: '+label+' diverge do vínculo '+field+' da cadência ou tarefa.');};
 for(const row of profiles)if(row.id!==row.person_id)fail('Backup inválido: perfil de relacionamento não corresponde ao paciente.');
 const cadenceProcedures=new Set(),cadenceQuotes=new Set();
 for(const row of cadences.values()){
  reference(row,'procedure_id',procedures,'Cadência');reference(row,'quote_id',quotes,'Cadência');
  for(const [kind,field,seen]of [['procedure','procedure_id',cadenceProcedures],['quote','quote_id',cadenceQuotes]])if(row.kind===kind&&row[field]!=null){if(seen.has(row[field]))fail('Backup inválido: cadência repetida para o mesmo procedimento ou orçamento.');seen.add(row[field]);}
 }
 const stages=new Map(),legacyTasks=new Map();
 for(const row of tasks.values()){
  const parent=reference(row,'cadence_id',cadences,'Tarefa de relacionamento',true);
  reference(row,'procedure_id',procedures,'Tarefa de relacionamento');reference(row,'quote_id',quotes,'Tarefa de relacionamento');reference(row,'legacy_record_id',recordMap,'Tarefa de relacionamento');
  sameParent(row,parent,'procedure_id','Tarefa de relacionamento');sameParent(row,parent,'quote_id','Tarefa de relacionamento');
  if(typeof row.step_key!=='string'||!row.step_key.trim())fail('Backup inválido: tarefa de relacionamento sem etapa.');
  const steps=stages.get(row.cadence_id)||new Set();if(steps.has(row.step_key))fail('Backup inválido: etapa repetida na mesma cadência.');steps.add(row.step_key);stages.set(row.cadence_id,steps);
  if(row.legacy_record_id!=null&&row.legacy_signature!=null){const signatures=legacyTasks.get(row.legacy_record_id)||new Set();if(signatures.has(row.legacy_signature))fail('Backup inválido: ação original de contato repetida.');signatures.add(row.legacy_signature);legacyTasks.set(row.legacy_record_id,signatures);}
 }
 for(const row of tables.relationshipAppointments){reference(row,'procedure_id',procedures,'Agendamento de relacionamento');reference(row,'quote_id',quotes,'Agendamento de relacionamento');}
 for(const row of tables.relationshipEvents){
  const task=reference(row,'task_id',tasks,'Histórico de relacionamento'),cadence=reference(row,'cadence_id',cadences,'Histórico de relacionamento');
  reference(row,'procedure_id',procedures,'Histórico de relacionamento');reference(row,'quote_id',quotes,'Histórico de relacionamento');
  for(const field of ['cadence_id','procedure_id','quote_id'])sameParent(row,task,field,'Histórico de relacionamento');
  for(const field of ['procedure_id','quote_id'])sameParent(row,cadence,field,'Histórico de relacionamento');
 }
 return counts;
}
export function validateBackup(value){
 if(!own(value)||!['clinica-geane-v6','clinica-geane-v7'].includes(value.format))fail('Formato de backup não suportado.');
 if(['sessions','accessSessions','access_sessions','loginAttempts','environment','secrets','DATABASE_URL','CRON_SECRET','BACKUP_ENCRYPTION_KEY','BLOB_READ_WRITE_TOKEN'].some(k=>Object.hasOwn(value,k)))fail('Backup contém segredos ou sessões que não devem ser restaurados.');
 const sources=array(value,'sources'),records=array(value,'records'),events=array(value,'events'),people=array(value,'people'),conversations=array(value,'conversations'),workflowEvents=array(value,'workflowEvents'),settings=array(value,'settings'),users=array(value,'accessUsers',false),accessEvents=array(value,'accessEvents',false);
 const sourceIds=assertUnique(sources,'id','origens'),recordIds=assertUnique(records,'id','registros'),peopleIds=assertUnique(people,'id','pacientes'),userIds=assertUnique(users,'id','usuários');assertUnique(events,'id','histórico');assertUnique(conversations,'id','conversas');assertUnique(workflowEvents,'id','decisões');assertUnique(settings,'id','regras');assertUnique(accessEvents,'id','acessos');
 let originalBytes=0;for(const source of sources){if(typeof source.original_base64!=='string'||!Array.isArray(source.raw_rows)||!Array.isArray(source.headers))fail('Backup incompleto: origem sem arquivo ou linhas originais.');const bytes=Buffer.from(source.original_base64,'base64'),expected=source.file_sha256||source.sha256;if(!/^[a-f\d]{64}$/i.test(expected||'')||digest(bytes)!==expected)fail('O arquivo original de uma origem não confere com o SHA-256.');originalBytes+=bytes.length;}
 for(const r of records){if(!Array.isArray(r.cells)||r.cells.length!==6||r.cells.some(c=>typeof c!=='string')||r.original_cells!==null&&r.original_cells!==undefined&&(!Array.isArray(r.original_cells)||r.original_cells.length!==6||r.original_cells.some(c=>typeof c!=='string')))fail('Backup inválido: campos de contato incompletos.');if(r.source_id&&!sourceIds.has(r.source_id)||r.person_id&&!peopleIds.has(r.person_id)||r.merged_into&&(!recordIds.has(r.merged_into)||r.merged_into===r.id))fail('Backup inválido: vínculo de contato não encontrado.');}
 for(const r of records)if(r.list_assignment!=null&&(!own(r.list_assignment)||!Object.hasOwn(r.list_assignment,'source_id')||r.list_assignment.source_id!==null&&!sourceIds.has(r.list_assignment.source_id)))fail('Backup inválido: lista atual do contato não encontrada.');
 const patientRows=new Map(people.map(row=>[row.id,row]));const canonicalPatient=id=>{const seen=new Set();let row=patientRows.get(id);while(row?.merged_into){if(seen.has(row.id))fail('Backup inválido: alias de paciente cíclico.');seen.add(row.id);row=patientRows.get(row.merged_into);}if(!row)fail('Backup inválido: alias de paciente sem destino.');return row.id;};for(const person of people)if(!canonicalPatient(person.id))fail('Backup inválido: identificador de paciente.');const samePatient=(a,b)=>Boolean(a&&b&&canonicalPatient(a)===canonicalPatient(b));
 const byRecord=new Map(records.map(r=>[r.id,r]));for(const r of records){const seen=new Set([r.id]);let next=r.merged_into;while(next){if(seen.has(next))fail('Backup inválido: ciclo entre versões de contato.');seen.add(next);next=byRecord.get(next)?.merged_into;}}
 for(const p of people)for(const field of ['primary_record_id','action_record_id'])if(p[field]&&(!recordIds.has(p[field])||!samePatient(byRecord.get(p[field]).person_id,p.id)))fail('Backup inválido: ficha do paciente não pertence ao mesmo paciente.');
 for(const e of events)if(!recordIds.has(e.record_id))fail('Backup inválido: histórico sem contato.');
 for(const c of conversations)if(!recordIds.has(c.record_id)||!peopleIds.has(c.person_id)||!samePatient(byRecord.get(c.record_id).person_id,c.person_id))fail('Backup inválido: conversa sem paciente ou contato correspondente.');
 for(const e of workflowEvents)if(e.person_id&&!peopleIds.has(e.person_id)||e.record_id&&!recordIds.has(e.record_id))fail('Backup inválido: decisão com vínculo ausente.');
 for(const user of users)if(typeof user.password_hash!=='string'||user.password_hash.length<32||Object.keys(user).some(k=>/^(?:password|token|session|secret)$/i.test(k)))fail('Backup de contas inválido: senha deve estar somente em hash.');
 for(const row of [...events,...conversations,...workflowEvents,...accessEvents])if(row.actor_id&&!userIds.has(row.actor_id))fail('Backup inválido: autor do histórico não encontrado.');
 const relationshipCounts=validateRelationshipBackup(value,peopleIds,records,userIds,samePatient),financeKeys=['financeSources','financeItems','financeSettings','financeEvents','financeRequests'],financeCounts={};
 if(financeKeys.some(k=>Object.hasOwn(value,k))){
  for(const key of financeKeys){const rows=array(value,key);assertUnique(rows,'id',key);financeCounts[key]=rows.length;}
  const sourceIds=new Set(value.financeSources.map(r=>r.id)),itemIds=new Set(value.financeItems.map(r=>r.id));
  for(const source of value.financeSources){if(typeof source.original_base64!=='string'||digest(Buffer.from(source.original_base64,'base64'))!==source.sha256)fail('O arquivo financeiro original não confere com o SHA-256.');originalBytes+=Buffer.from(source.original_base64,'base64').length;try{const m=JSON.parse(gunzipSync(Buffer.from(source.manifest_gzip_base64,'base64'),{maxOutputLength:40*1024*1024}));if(m.sha256!==source.sha256||!Array.isArray(m.sheets))throw Error();}catch{fail('O inventário completo da planilha financeira não confere.');}}
  const linkedProcedures=new Map((value.relationshipProcedures||[]).map(row=>[row.id,row]));
  for(const row of value.financeItems){
   if(!['revenue','expense','installment'].includes(row.kind)||!own(row.data)||!Number.isInteger(row.version)||row.version<1||typeof row.archived!=='boolean'||row.source_id&&!sourceIds.has(row.source_id))fail('Backup financeiro com lançamento ou origem inválida.');
   if(row.data.chartProcedureId&&(!['revenue','installment'].includes(row.kind)||linkedProcedures.get(row.data.chartProcedureId)?.person_id!==row.data.personId||row.kind==='revenue'&&(Number(row.data.sale)!==0||Number(row.data.quoted)!==0)))fail('Backup inválido: pagamento adicional sem vínculo clínico ou com venda duplicada.');
  }
  for(const row of value.financeEvents)if(row.item_id&&!itemIds.has(row.item_id))fail('Histórico financeiro sem lançamento correspondente.');
  for(const row of value.financeSettings)if(!own(row.value)||!Number.isInteger(row.version)||row.version<1)fail('Configuração financeira incompleta no backup.');
  for(const row of value.financeRequests)if(!own(row.result)||typeof row.fingerprint!=='string'||!row.fingerprint)fail('Solicitação financeira incompleta no backup.');
 }
 const chartCounts={};
 if(['patientChartEntries','patientChartRequests'].some(key=>Object.hasOwn(value,key))){
  for(const key of ['patientChartEntries','patientChartRequests']){const rows=array(value,key);assertUnique(rows,'id',key);chartCounts[key]=rows.length;for(const row of rows)if(!peopleIds.has(row.person_id))fail('Backup inválido: ficha clínica sem paciente correspondente.');}
  const procedures=new Map((value.relationshipProcedures||[]).map(row=>[row.id,row]));
  const checkProcedure=(id,personId)=>{if(id&&procedures.get(id)?.person_id!==personId)fail('Backup inválido: ficha clínica com procedimento de outra paciente ou ausente.');};
  const comboLinks=new Set(value.patientChartEntries.filter(row=>row.kind==='procedure-detail'&&row.data?.groupId).map(row=>[row.person_id,row.data.procedureId,row.data.groupId].join('\0')));
  for(const row of value.patientChartEntries){
   if(!['identity','appointment','budget','planning','document','procedure-detail','combo-session','contract'].includes(row.kind)||!own(row.data)||!Number.isInteger(row.version)||row.version<1||typeof row.archived!=='boolean')fail('Backup inválido: registro da ficha clínica incompleto.');
   if(row.kind==='contract'&&row.data.procedureId)checkProcedure(row.data.procedureId,row.person_id);
   if(row.kind==='procedure-detail')checkProcedure(row.data.procedureId,row.person_id);
   if(row.kind==='appointment')checkProcedure(row.data.procedureId,row.person_id);
   if(row.kind==='budget'){if(!Array.isArray(row.data.items))fail('Backup inválido: itens de orçamento ausentes.');for(const item of row.data.items)checkProcedure(item.procedureId,row.person_id);}
   if(row.kind==='combo-session'){
    if(!row.data.groupId||!['completed','cancelled'].includes(row.data.status)||!Array.isArray(row.data.items)||!row.data.items.length)fail('Backup inválido: sessão do combo incompleta.');
    const seen=new Set();for(const item of row.data.items){checkProcedure(item.procedureId,row.person_id);if(!item.procedureId||!Number.isInteger(item.quantity)||item.quantity<1||item.quantity>1000||seen.has(item.procedureId)||!comboLinks.has([row.person_id,item.procedureId,row.data.groupId].join('\0')))fail('Backup inválido: sessão sem procedimento do mesmo combo e paciente.');seen.add(item.procedureId);}
   }
   if(row.kind==='document'){const bytes=typeof row.data.base64==='string'?Buffer.from(row.data.base64,'base64'):null;if(!bytes||bytes.length!==row.data.size||digest(bytes)!==row.data.sha256)fail('Backup inválido: conteúdo do documento clínico não confere com o SHA-256.');}
  }
  for(const row of value.patientChartRequests)if(!own(row.result)||typeof row.fingerprint!=='string'||!row.fingerprint)fail('Backup inválido: solicitação da ficha clínica incompleta.');
  const chartEntries=new Map(value.patientChartEntries.map(row=>[row.id,row]));
  for(const contract of value.patientChartEntries.filter(row=>row.kind==='contract'&&row.data.proposalSource)){
   const source=contract.data.proposalSource,proposal=chartEntries.get(source.entryId),item=proposal?.data.items?.find(row=>row.id===source.itemId);
   if(!proposal||!samePatient(proposal.person_id,contract.person_id)||!(proposal.kind==='budget'||proposal.kind==='planning'&&proposal.data.mode==='procedure-plan')||item?.contractId!==contract.id||typeof source.quotedAmount!=='number'||chartMoneyCents(offerTotals(proposal.data).lines.find(row=>row.id===source.itemId)?.total??-1)!==chartMoneyCents(source.quotedAmount))fail('Backup inválido: contratação sem seu item e valor original de orçamento.');
  }
  for(const proposal of value.patientChartEntries.filter(row=>row.kind==='budget'||row.kind==='planning'&&row.data.mode==='procedure-plan'))for(const item of proposal.data.items||[]){if(!item.contractId)continue;const contract=chartEntries.get(item.contractId);if(contract?.kind!=='contract'||!samePatient(contract.person_id,proposal.person_id)||contract.data.proposalSource?.entryId!==proposal.id||!(contract.data.proposalSource?.itemId===item.id||Array.isArray(contract.data.proposalItems)&&contract.data.proposalItems.some(member=>member?.id===item.id)))fail('Backup inválido: item de orçamento sem contratação correspondente.');}
 }
 const campaignCounts=validateCampaignBackup(value,peopleIds,samePatient),maintenanceCounts={};
 if(Object.hasOwn(value,'patientMerges')){const rows=array(value,'patientMerges');assertUnique(rows,'id','patientMerges');maintenanceCounts.patientMerges=rows.length;for(const row of rows)if(!peopleIds.has(row.canonical_id)||!Array.isArray(row.alias_ids)||!row.alias_ids.length||row.alias_ids.some(id=>!peopleIds.has(id)||!samePatient(id,row.canonical_id))||!own(row.before_state)||!own(row.after_state)||!own(row.result)||typeof row.fingerprint!=='string')fail('Backup inválido: auditoria da unificação incompleta.');}
 if(['clinicCatalog','clinicCatalogEvents','clinicCatalogRequests'].some(key=>Object.hasOwn(value,key))){for(const key of ['clinicCatalog','clinicCatalogEvents','clinicCatalogRequests']){const rows=array(value,key);assertUnique(rows,'id',key);maintenanceCounts[key]=rows.length;}const catalogIds=new Set(value.clinicCatalog.map(row=>row.id));for(const row of value.clinicCatalog)if(!own(row.data)||!Number.isInteger(row.version)||row.version<1)fail('Backup inválido: catálogo incompleto.');for(const row of [...value.clinicCatalogEvents,...value.clinicCatalogRequests])if(!catalogIds.has(row.catalog_id))fail('Backup inválido: histórico do catálogo sem item correspondente.');}

 const removedContracts=new Map((value.patientChartRequests||[]).filter(row=>row.operation==='patient-chart-remove-contract'&&row.result?.deleted===true&&typeof row.result.id==='string').map(row=>[row.result.id,row.person_id]));
 const contextCharts=new Map((value.patientChartEntries||[]).map(row=>[row.id,row])),contextProcedures=new Map((value.relationshipProcedures||[]).map(row=>[row.id,row])),contextCampaigns=new Map((value.campaignRecipients||[]).map(row=>[row.id,row])),contextCatalog=new Map((value.clinicCatalog||[]).map(row=>[row.id,row]));
 for(const row of value.financeItems||[]){const context=row.data?.context;if(context==null)continue;if(!own(context)||typeof context.id!=='string'||!['procedure','contract','club','campaign','catalog','protocol'].includes(context.type)||!peopleIds.has(row.data.personId))fail('Backup inválido: parcelamento sem paciente e oferta válidos.');let target;
  if(context.type==='catalog'){if(!contextCatalog.has(context.id))fail('Backup inválido: oferta do parcelamento não encontrada no catálogo.');continue;}
  if(context.type==='procedure')target=contextProcedures.get(context.id);
  else if(context.type==='campaign')target=contextCampaigns.get(context.id);
  else{target=contextCharts.get(context.id);if(context.type==='contract'&&target?.kind!=='contract')target=null;if(context.type==='protocol'&&!(target?.kind==='planning'&&target.data?.mode==='custom-protocol'&&(!target.data.installmentId||target.data.installmentId===row.id)))target=null;if(context.type==='club'&&!(target?.kind==='planning'&&target.data?.mode==='botox-club'||target?.data?.protocol?.type==='annual-club'||target?.data?.chartData?.protocol?.type==='annual-club'))target=null;}
  if(!target&&['contract','club'].includes(context.type)&&!contextCharts.has(context.id)&&removedContracts.has(context.id)&&samePatient(removedContracts.get(context.id),row.data.personId))continue;
  if(!target||!samePatient(target.person_id,row.data.personId))fail('Backup inválido: oferta do parcelamento ausente ou de outra paciente.');
 }

 return {valid:true,format:value.format,counts:{sources:sources.length,records:records.length,patients:people.length,events:events.length,conversations:conversations.length,workflowEvents:workflowEvents.length,settings:settings.length,users:users.length,accessEvents:accessEvents.length,...relationshipCounts,...financeCounts,...chartCounts,...campaignCounts,...maintenanceCounts},originalBytes,originalHashesVerified:sources.length+(financeCounts.financeSources||0),relationshipsVerified:true,sessionsExcluded:true};
}
function validateCampaignBackup(value,peopleIds,samePatient){
 const keys=['campaigns','campaignRecipients','campaignEvents','campaignRequests'];if(!keys.some(k=>Object.hasOwn(value,k)))return {};
 const counts={};for(const key of keys){const rows=array(value,key);assertUnique(rows,'id',key);counts[key]=rows.length;}
 const campaigns=new Map(value.campaigns.map(r=>[r.id,r])),members=new Map(value.campaignRecipients.map(r=>[r.id,r])),seen=new Set();
 for(const row of campaigns.values())if(typeof row.id!=='string'||!row.id||!Number.isInteger(row.version)||row.version<1||!own(row.data))fail('Backup inválido: configuração de campanha incompleta.');
 for(const row of members.values()){
  const identity=row.campaign_id+'\0'+row.person_id;if(!campaigns.has(row.campaign_id)||!peopleIds.has(row.person_id)||seen.has(identity))fail('Backup inválido: participante sem paciente ou campanha correspondente.');seen.add(identity);
  if(!Number.isInteger(row.version)||row.version<1||typeof row.removed!=='boolean'||!['contact','waiting','interested','scheduled','won','lost'].includes(row.stage)||row.drafts!==undefined&&!own(row.drafts))fail('Backup inválido: participante de campanha incompleto.');
 }
 for(const row of members.values())if(row.merged_into){const visited=new Set([row.id]);let current=row;while(current.merged_into){const target=members.get(current.merged_into);if(!target||visited.has(target.id)||!current.removed||target.campaign_id!==row.campaign_id||!samePatient(target.person_id,row.person_id))fail('Backup inválido: alias de campanha divergente.');visited.add(target.id);current=target;}}
 for(const row of value.campaignEvents){const member=members.get(row.recipient_id);if(!campaigns.has(row.campaign_id)||row.person_id!=null&&!peopleIds.has(row.person_id)||row.recipient_id!=null&&(!member||member.campaign_id!==row.campaign_id||!samePatient(member.person_id,row.person_id)))fail('Backup inválido: histórico de campanha com vínculo ausente ou divergente.');}
 for(const row of value.campaignRequests)if(!campaigns.has(row.campaign_id)||!own(row.result)||typeof row.fingerprint!=='string'||!row.fingerprint)fail('Backup inválido: solicitação de campanha incompleta.');
 return counts;
}
export function createBackup(snapshot,{key=process.env.BACKUP_ENCRYPTION_KEY,now=new Date()}={}){
 const verification=validateBackup(snapshot),plain=Buffer.from(JSON.stringify(snapshot)),keyData=keyBytes(key),meta={format:RECOVERY_VERSION,algorithm:'AES-256-GCM',encoding:'gzip+json',createdAt:new Date(now).toISOString(),keyId:digest(keyData).slice(0,16),payloadSha256:digest(plain)},iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',keyData,iv);cipher.setAAD(Buffer.from(JSON.stringify(meta)));const ciphertext=Buffer.concat([cipher.update(gzipSync(plain)),cipher.final()]);const envelope={...meta,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')},bytes=Buffer.from(JSON.stringify(envelope));
 return {bytes,manifest:{format:RECOVERY_VERSION,createdAt:meta.createdAt,keyId:meta.keyId,payloadSha256:meta.payloadSha256,cipherSha256:digest(bytes),bytes:bytes.length,payloadBytes:plain.length,counts:verification.counts,status:'verified'},verification};
}
export function decryptBackup(bytes,{key=process.env.BACKUP_ENCRYPTION_KEY,expectedSha256}={}){
 const raw=Buffer.from(bytes);if(expectedSha256&&digest(raw)!==expectedSha256)fail('O arquivo cifrado não confere com o SHA-256 do catálogo.');let envelope;try{envelope=JSON.parse(raw.toString('utf8'));}catch{fail('Arquivo cifrado incompleto ou inválido.');}
 const {format,algorithm,encoding,createdAt,keyId,payloadSha256}=envelope||{},meta={format,algorithm,encoding,createdAt,keyId,payloadSha256};if(format!==RECOVERY_VERSION||algorithm!=='AES-256-GCM'||encoding!=='gzip+json'||!/^\w{64}$/.test(payloadSha256||''))fail('Envelope de recuperação não suportado.');const keyData=keyBytes(key);if(digest(keyData).slice(0,16)!==keyId)fail('A chave fornecida não corresponde a este backup.');let plain;
 try{const iv=Buffer.from(envelope.iv,'base64'),tag=Buffer.from(envelope.tag,'base64');if(iv.length!==12||tag.length!==16)fail('Envelope inválido.');const decipher=createDecipheriv('aes-256-gcm',keyData,iv);decipher.setAAD(Buffer.from(JSON.stringify(meta)));decipher.setAuthTag(tag);plain=gunzipSync(Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext,'base64')),decipher.final()]),{maxOutputLength:64*1024*1024});}catch{fail('Não foi possível autenticar ou abrir o backup cifrado.');}
 if(digest(plain)!==payloadSha256)fail('O conteúdo do backup não confere com seu SHA-256.');let snapshot;try{snapshot=JSON.parse(plain.toString('utf8'));}catch{fail('Conteúdo do backup inválido.');}return {snapshot,verification:validateBackup(snapshot),payloadSha256,metadata:meta};
}
function storageConfigured(options){return Boolean(options.token||process.env.BLOB_READ_WRITE_TOKEN||options.storeId||process.env.BLOB_STORE_ID);}
async function sdkFor(options){return options.sdk||await import('@vercel/blob');}
function storeOptions(options){return {access:'private',...(options.abortSignal?{abortSignal:options.abortSignal}:{}),...(options.storeId?{storeId:options.storeId}:{}),...(options.token||process.env.BLOB_READ_WRITE_TOKEN?{token:options.token||process.env.BLOB_READ_WRITE_TOKEN}:{})};}
function safePath(path){if(typeof path!=='string'||!path.startsWith(BACKUP_PREFIX)||path.includes('..')||!/^clinica-geane\/recovery\/[a-f\d-]+\/(?:backup\.json\.enc|manifest\.json)$/.test(path))fail('Caminho de backup inválido.');return path;}
async function readStored(sdk,path,options){const result=await sdk.get(safePath(path),{...storeOptions(options),useCache:false});if(!result||result.statusCode!==200||!result.stream)fail('Arquivo de backup privado não encontrado.',404);return Buffer.from(await new Response(result.stream).arrayBuffer());}
export async function captureSnapshot(db){const [row]=await db`SELECT geane_sheet.recovery_capture() AS snapshot`;const snapshot=json(row.snapshot);validateBackup(snapshot);return snapshot;}
export async function listBackups(db,{limit=40}={}){const rows=await db`SELECT id,day::text AS day,mode,status,created_at,completed_at,verified_at,deleted_at,cipher_sha256,payload_sha256,size_bytes,payload_bytes,counts,error_code,actor_id,actor_name FROM geane_sheet.backup_runs ORDER BY created_at DESC LIMIT ${Math.max(1,Math.min(100,limit))}`;return json(rows);}
function validCloudManifest(manifest,path){
 const match=/^clinica-geane\/recovery\/([a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12})\/manifest\.json$/.exec(path||'');
 if(!match||!own(manifest)||manifest.format!==RECOVERY_VERSION||manifest.status!=='complete'||manifest.manifestPath!==path||manifest.path!==BACKUP_PREFIX+match[1]+'/backup.json.enc'||(manifest.id&&manifest.id!==match[1])||!Number.isFinite(Date.parse(manifest.createdAt))||!/^[a-f\d]{64}$/.test(manifest.cipherSha256||'')||!/^[a-f\d]{64}$/.test(manifest.payloadSha256||''))fail('Catálogo de recuperação inválido.');
 return {...manifest,id:match[1]};
}
async function cloudCatalog(options={}){
 if(!storageConfigured(options))fail('Armazenamento privado não configurado.',503);
 options={...options,abortSignal:options.abortSignal||AbortSignal.timeout(options.catalogTimeoutMs??10000)};const sdk=await sdkFor(options),paths=[],seen=new Set(),cursors=new Set(),result=[];let cursor,incomplete=false,invalid=0;const deadline=Date.now()+(options.catalogTimeoutMs??10000);
 do{if(Date.now()>deadline){incomplete=true;break;}const page=await sdk.list({...storeOptions(options),prefix:BACKUP_PREFIX,limit:1000,...(cursor?{cursor}:{})});if(!page||!Array.isArray(page.blobs)||typeof page.hasMore!=='boolean')fail('Catálogo remoto indisponível.',503);
 for(const blob of page.blobs){if(typeof blob.pathname==='string'&&blob.pathname.endsWith('/manifest.json')&&!seen.has(blob.pathname)){seen.add(blob.pathname);paths.push(blob.pathname);}}
 if(paths.length>1000){incomplete=true;paths.length=1000;break;}if(!page.hasMore)break;if(!page.cursor||cursors.has(page.cursor))fail('Paginação do catálogo inválida.',503);cursors.add(page.cursor);cursor=page.cursor;
 }while(true);
 let next=0;await Promise.all(Array.from({length:Math.min(4,paths.length)},async()=>{while(next<paths.length){if(Date.now()>deadline){incomplete=true;break;}const path=paths[next++];try{const bytes=await readStored(sdk,path,options);if(bytes.length>131072)throw Error('large_manifest');result.push(validCloudManifest(JSON.parse(bytes.toString('utf8')),path));}catch{invalid++;incomplete=true;}}}));
 return {manifests:result.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),incomplete,invalid};
}
export async function listCloudBackups(options={}){const catalog=await cloudCatalog(options);return catalog.manifests.slice(0,Math.min(200,Math.max(1,options.limit||40)));}
export async function downloadCloudBackup(manifest,options={}){if(!own(manifest)||manifest.format!==RECOVERY_VERSION||manifest.status!=='complete'||!/^[a-f\d]{64}$/.test(manifest.cipherSha256||''))fail('Catálogo de recuperação inválido.');const sdk=await sdkFor(options),bytes=await readStored(sdk,manifest.path,options),result=decryptBackup(bytes,{key:options.key||process.env.BACKUP_ENCRYPTION_KEY,expectedSha256:manifest.cipherSha256});if(result.metadata.createdAt!==manifest.createdAt||result.metadata.keyId!==manifest.keyId||result.payloadSha256!==manifest.payloadSha256)fail('Os metadados do catálogo não correspondem ao arquivo autenticado.');return result;}
export async function recoveryStatus(db,options={}){
 options={...options,abortSignal:AbortSignal.timeout(options.catalogTimeoutMs??10000)};const sqlBackups=await listBackups(db,options),merged=new Map(sqlBackups.map(b=>[b.id,{...b,source:'database'}]));let cloudStorage={listingHealthy:false,error:'storage_unconfigured'},cloudCatalogStatus={healthy:false,error:'storage_unconfigured'};
 if(storageConfigured(options)){try{const usage=await remoteBackupUsage(await sdkFor(options),options);cloudStorage={listingHealthy:true,bytes:usage.bytes,objects:usage.objects};}catch{cloudStorage={listingHealthy:false,error:'remote_usage_unavailable'};}
 try{const catalog=await cloudCatalog(options);for(const m of catalog.manifests){if(merged.has(m.id))continue;merged.set(m.id,{id:m.id,day:m.day||m.createdAt.slice(0,10),mode:m.mode||'unknown',status:'complete',created_at:m.createdAt,completed_at:null,verified_at:null,source:'cloud',verifiedNow:false,cipher_sha256:m.cipherSha256,size_bytes:m.bytes,counts:m.counts,actor_name:'Catálogo preservado do armazenamento'});}cloudCatalogStatus={healthy:!catalog.incomplete,incomplete:catalog.incomplete,manifests:catalog.manifests.length,invalid:catalog.invalid};}catch{cloudCatalogStatus={healthy:false,incomplete:true,error:'cloud_catalog_unavailable'};}}
 const backups=[...merged.values()].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))).slice(0,Math.max(1,Math.min(100,options.limit||40))),latest=sqlBackups.find(b=>b.status==='complete');
 return {retention:{...RETENTION_PAUSED},cloudStorage,cloudCatalog:cloudCatalogStatus,configured:storageConfigured(options)&&Boolean(options.key||process.env.BACKUP_ENCRYPTION_KEY),provider:'Vercel Blob privado',encryption:'AES-256-GCM',retentionDays:RETENTION_DAYS,latestSuccess:latest||null,backups,automaticSchedule:'diário',sessionsRestored:false};
}
async function finish(db,id,value){const [row]=await db`SELECT geane_sheet.recovery_finish(${id}::uuid,${JSON.stringify(value)}::jsonb) AS result`;return row.result;}
const RETENTION_PAUSED={deleted:0,paused:true,reason:'migration_catalog_reconciliation_pending'};
export async function remoteBackupUsage(sdk,options={}){
 if(typeof sdk.list!=='function')fail('Não foi possível conferir o uso remoto dos backups.',503);
 let bytes=0,cursor;const cursors=new Set(),paths=new Set();
 try{do{
  const page=await sdk.list({...storeOptions(options),prefix:BACKUP_PREFIX,limit:1000,...(cursor?{cursor}:{})});
  if(!page||!Array.isArray(page.blobs)||typeof page.hasMore!=='boolean')throw Error('invalid_listing');
  for(const blob of page.blobs){if(typeof blob.pathname!=='string'||!blob.pathname.startsWith(BACKUP_PREFIX)||!Number.isSafeInteger(blob.size)||blob.size<0||paths.has(blob.pathname))throw Error('invalid_object');paths.add(blob.pathname);bytes+=blob.size;if(!Number.isSafeInteger(bytes))throw Error('invalid_total');}
  if(!page.hasMore)break;
  if(typeof page.cursor!=='string'||!page.cursor||cursors.has(page.cursor))throw Error('invalid_cursor');cursors.add(page.cursor);cursor=page.cursor;
 }while(true);}catch{fail('Não foi possível conferir o uso remoto dos backups.',503);}
 return {bytes,objects:paths.size};
}
export async function runBackup(db,options={}){
 if(!storageConfigured(options))fail('O armazenamento privado de backup ainda não está configurado.',503);const key=options.key||process.env.BACKUP_ENCRYPTION_KEY;keyBytes(key);const sdk=await sdkFor(options),mode=options.mode==='manual'?'manual':'daily',day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(options.now||new Date());
 const [started]=await db`SELECT geane_sheet.recovery_start(${day}::date,${mode},${options.actor?.id||null}::uuid,${options.actor?.name||'Rotina automática'}) AS result`,run=json(started.result);
 if(run.reused)return {ok:true,reused:true,backup:run.backup,retention:{...RETENTION_PAUSED}};if(run.busy)fail('Já existe um backup em execução. Aguarde sua conclusão.',409);if(run.limited)fail('O limite de backups deste dia foi atingido. As cópias existentes continuam preservadas.',429);
 const id=run.backup.id,path=BACKUP_PREFIX+id+'/backup.json.enc',manifestPath=BACKUP_PREFIX+id+'/manifest.json';let remoteComplete=false;const uploaded=[];
 try{
  const snapshot=await captureSnapshot(db),created=createBackup(snapshot,{key,now:options.now||new Date()});if(created.bytes.length>10*1024*1024)fail('O backup ultrapassa o limite de segurança de tamanho.');const metadata={...created.manifest,id,day,mode,status:'complete',verifiedAt:new Date().toISOString(),path,manifestPath,retentionDays:RETENTION_DAYS},manifestBytes=JSON.stringify(metadata);const usage=await remoteBackupUsage(sdk,options);if(usage.bytes+created.bytes.length+Buffer.byteLength(manifestBytes)>256*1024*1024)fail('O limite de armazenamento reservado para recuperação foi atingido.');
  await sdk.put(path,created.bytes,{...storeOptions(options),addRandomSuffix:false,allowOverwrite:false,contentType:'application/octet-stream'});uploaded.push(path);
  const stored=await readStored(sdk,path,options);decryptBackup(stored,{key,expectedSha256:created.manifest.cipherSha256});
  await sdk.put(manifestPath,manifestBytes,{...storeOptions(options),addRandomSuffix:false,allowOverwrite:false,contentType:'application/json'});uploaded.push(manifestPath);remoteComplete=true;
  const backup=await finish(db,id,{status:'complete',path,manifestPath,cipherSha256:metadata.cipherSha256,payloadSha256:metadata.payloadSha256,sizeBytes:metadata.bytes,payloadBytes:metadata.payloadBytes,counts:metadata.counts});
  const retention={...RETENTION_PAUSED};return {ok:true,reused:false,backup,retention};
 }catch(error){if(!remoteComplete&&uploaded.length&&typeof sdk.del==='function')await sdk.del(uploaded,storeOptions(options)).catch(()=>{});await finish(db,id,{status:'failed',errorCode:error.status===503?'storage_unconfigured':'backup_failed'}).catch(()=>{});throw error;}
}
export async function pruneBackups(db,options={}){const cutoff=new Date(options.now||Date.now());cutoff.setUTCDate(cutoff.getUTCDate()-RETENTION_DAYS);const rows=await db`SELECT id,coalesce(blob_path,'clinica-geane/recovery/'||id::text||'/backup.json.enc') AS blob_path,coalesce(manifest_path,'clinica-geane/recovery/'||id::text||'/manifest.json') AS manifest_path FROM geane_sheet.backup_runs WHERE (status='complete' AND completed_at<${cutoff.toISOString()}::timestamptz) OR (status='failed' AND created_at<${cutoff.toISOString()}::timestamptz) ORDER BY created_at LIMIT 100`,sdk=await sdkFor(options);let deleted=0;for(const row of rows){try{await sdk.del([safePath(row.blob_path),safePath(row.manifest_path)],storeOptions(options));await finish(db,row.id,{status:'deleted'});deleted++;}catch{return {deleted,incomplete:true};}}return {deleted,incomplete:false};}
export async function validateStoredBackup(db,id,options={}){
 if(!/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/.test(id||''))fail('Identificador de backup inválido.');
 const [row]=await db`SELECT * FROM geane_sheet.backup_runs WHERE id=${id}::uuid`;
 if(row&&row.status!=='complete')fail('Backup concluído não encontrado.',404);
 const sdk=await sdkFor(options);let decoded,sha256;
 if(row){const bytes=await readStored(sdk,row.blob_path,options);sha256=row.cipher_sha256;decoded=decryptBackup(bytes,{key:options.key||process.env.BACKUP_ENCRYPTION_KEY,expectedSha256:sha256});}
 else{const path=BACKUP_PREFIX+id+'/manifest.json',bytes=await readStored(sdk,path,options);if(bytes.length>131072)fail('Catálogo de recuperação inválido.');const manifest=validCloudManifest(JSON.parse(bytes.toString('utf8')),path);decoded=await downloadCloudBackup(manifest,{...options,sdk});sha256=manifest.cipherSha256;}
 const result={valid:true,id,sha256,source:row?'database':'cloud',verifiedNow:true,verification:decoded.verification};if(options.dryRun!==false)result.restore=await restoreDryRun(db,decoded.snapshot,{schema:options.schema});if(row)await finish(db,id,{status:'verified'});return result;
}
export async function restoreDryRun(db,snapshot,{schema=null,keepSchema=false}={}){const verification=validateBackup(snapshot);if(schema&&!/^geane_restore_[a-f\d]{24}$/.test(schema))fail('O ensaio deve usar um schema isolado de recuperação.');const [row]=await db`SELECT geane_sheet.recovery_dry_run(${JSON.stringify(snapshot)}::jsonb,${schema},${keepSchema}) AS result`;return {...json(row.result),originalHashesVerified:verification.originalHashesVerified,sessionsRestored:false};}
