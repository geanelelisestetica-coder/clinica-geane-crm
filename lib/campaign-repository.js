import {createHash,randomUUID} from 'node:crypto';
import {readRelationship} from './relationship-repository.js';
import {DEFAULT_CAMPAIGN_ID,buildCampaignState,validateCampaignSettings,validateCampaignRecipientPatch,validateCampaignStageTransition} from './campaign-engine.js';
import {relationshipToday,validRelationshipDay} from './relationship-engine.js';
import {readPatientAliasContext} from './patient-deduplication.js';

export const CAMPAIGN_TABLES={campaigns:'campaigns',campaignRecipients:'campaign_recipients',campaignEvents:'campaign_events',campaignRequests:'campaign_requests'};
const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const own=value=>value&&typeof value==='object'&&!Array.isArray(value);
const fail=(message,status=400)=>{const error=new Error(message);error.status=status;throw error;};
const stable=value=>Array.isArray(value)?value.map(stable):own(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
const fingerprint=(action,body)=>createHash('sha256').update(JSON.stringify(stable({action,body}))).digest('hex');
const plain=value=>JSON.parse(JSON.stringify(value));
const campaignId=value=>{const id=value||DEFAULT_CAMPAIGN_ID;if(typeof id!=='string'||!/^[a-z0-9][a-z0-9-]{0,79}$/.test(id))fail('Escolha uma campanha válida.');return id;};
const operations={'campaign-sync':'sync','campaign-add':'add','campaign-recipient':'recipient','campaign-remove':'remove','campaign-sent':'sent','campaign-settings':'settings','campaign-close':'close'};

export function validateCampaignRequest(action,body,{today=relationshipToday()}={}){
 if(!operations[action]||!own(body)||!uuid(body.requestId))fail('Reabra a campanha antes de salvar.');const id=campaignId(body.campaignId);
 if(['campaign-recipient','campaign-remove','campaign-sent'].includes(action)&&(!uuid(body.id)||!Number.isInteger(body.version)||body.version<1))fail('Atualize a paciente na campanha antes de salvar.');
 if(['campaign-settings','campaign-close'].includes(action)&&(!Number.isInteger(body.version)||body.version<1))fail(action==='campaign-close'?'Atualize a campanha antes de encerrar.':'Atualize as mensagens da campanha antes de salvar.');
 const result={campaignId:id};
 if(action==='campaign-add'){if(!Array.isArray(body.personIds)||!body.personIds.length||body.personIds.length>1000||body.personIds.some(id=>!uuid(id)))fail('Selecione as pacientes no CRM para adicionar à campanha.');result.personIds=[...new Set(body.personIds)];}
 if(action==='campaign-recipient')result.patch=validateCampaignRecipientPatch(body.data);
 if(action==='campaign-settings')result.data=validateCampaignSettings(body.data);
 if(action==='campaign-sent'){
  if(!['contact','waiting','interested','scheduled','won','lost'].includes(body.stage)||!validRelationshipDay(body.sentOn)||body.sentOn>today||typeof body.message!=='string'||!body.message.trim()||body.message.length>8000)fail('Confirme a fase, a data real e a mensagem que você enviou.');
  if(body.nextOn!==undefined&&body.nextOn!==null&&(!validRelationshipDay(body.nextOn)||body.nextOn<=body.sentOn))fail('O próximo contato deve ocorrer depois da data do envio registrado.');
  result.sentOn=body.sentOn;result.nextOn=body.nextOn||null;result.message=body.message;
 }
 return result;
}

export async function readCampaign(db,{campaignId:chosen=DEFAULT_CAMPAIGN_ID,readState=readRelationship,today=relationshipToday()}={}){
 const id=campaignId(chosen),[relationship,rows]=await Promise.all([
  readState(db),db.transaction([
   db`SELECT id,version,data,created_at,updated_at FROM geane_sheet.campaigns ORDER BY id`,
   db`SELECT *,next_on::text AS next_on,appointment_on::text AS appointment_on,last_sent_on::text AS last_sent_on FROM geane_sheet.campaign_recipients r WHERE campaign_id=${id} AND to_jsonb(r)->>'merged_into' IS NULL ORDER BY created_at,id`,
   db`SELECT id,campaign_id,recipient_id,person_id,kind,actor_name,created_at,payload->'before'->>'stage' AS previous_stage,payload->'after'->>'stage' AS next_stage FROM geane_sheet.campaign_events WHERE campaign_id=${id} ORDER BY created_at DESC,id DESC LIMIT 500`,
  ],{readOnly:true,isolationLevel:'RepeatableRead'}),
 ]);
 return buildCampaignState({campaigns:plain(rows[0]),recipients:plain(rows[1]),events:plain(rows[2]),patients:relationship.patients||[],records:relationship.records||[]},{campaignId:id,today});
}

export async function mutateCampaign(db,action,body,actor={},options={}){
 const normalized=validateCampaignRequest(action,body,options),id=normalized.campaignId,fp=fingerprint(action,body),op=operations[action];
 const [prior]=await db`SELECT campaign_id,operation,fingerprint,result FROM geane_sheet.campaign_requests WHERE id=${body.requestId}::uuid`;
 if(prior){if(prior.campaign_id!==id||prior.operation!==op||prior.fingerprint!==fp)fail('Este envio já foi usado em outra alteração. Reabra a campanha.',409);return {ok:true,result:{...prior.result,replayed:true},state:await readCampaign(db,{...options,campaignId:id})};}
 const payload={campaignId:id,id:body.id,version:body.version,requestId:body.requestId,fingerprint:fp,eventId:randomUUID(),actorName:actor.actorName||'Acesso aberto',...(normalized.patch?{patch:normalized.patch}:{}),...(normalized.data?{data:normalized.data}:{}),...(action==='campaign-sent'?{stage:body.stage,sentOn:normalized.sentOn,nextOn:normalized.nextOn,message:normalized.message}:{})};
 if(['campaign-sync','campaign-add','campaign-sent','campaign-recipient'].includes(action)){
  const state=await readCampaign(db,{...options,campaignId:id});
  if(action==='campaign-recipient'&&normalized.patch?.stage){
   const recipient=state.recipients.find(recipient=>recipient.id===body.id);
   if(!recipient||recipient.removed)fail('Esta paciente não está mais disponível na campanha.',409);
   validateCampaignStageTransition(recipient.stage,normalized.patch.stage);
  }
  if(action==='campaign-sync')payload.candidates=state.patients.filter(patient=>patient.autoEligible).map(patient=>({id:randomUUID(),personId:patient.id,interests:patient.interests,evidence:patient.evidence,eventId:randomUUID()}));
  if(action==='campaign-add'){const candidates=[];for(const requestedId of normalized.personIds){let patient=state.patients.find(patient=>patient.id===requestedId);if(!patient){const {canonicalId}=await readPatientAliasContext(db,requestedId);patient=state.patients.find(patient=>patient.id===canonicalId);}if(!patient)fail('Uma das pacientes não foi encontrada no CRM. Atualize a campanha.',404);if(!candidates.some(row=>row.personId===patient.id))candidates.push({id:randomUUID(),personId:patient.id,interests:patient.interests,evidence:patient.evidence,eventId:randomUUID()});}payload.candidates=candidates;}
  if(state.campaign.active===false&&action==='campaign-sync')return {ok:true,result:{changed:0},state};
  if(state.campaign.active===false)fail('Esta campanha foi encerrada.',409);
  if(action==='campaign-sent'){const recipient=state.recipients.find(recipient=>recipient.id===body.id);if(!recipient||recipient.removed)fail('Esta paciente não está mais disponível na campanha.',409);if(recipient.version!==body.version||recipient.stage!==body.stage)fail('A fase ou a mensagem mudou em outra janela. Atualize a campanha.',409);if(!recipient.canContact)fail(recipient.blockedReason||'A preferência atual da paciente não permite contato.',403);if(['won','lost'].includes(recipient.stage))fail('Esta fase está encerrada. Altere a fase antes de registrar outro contato.',400);}
 }
 const [row]=await db`SELECT geane_sheet.apply_campaign(${op},${JSON.stringify(payload)}::jsonb) AS result`;
 return {ok:true,result:row.result,state:await readCampaign(db,{...options,campaignId:id})};
}

export async function campaignRoute(db,action,request,url,actor={},options={}){
 if(action==='campaign-state'){if(request.method!=='GET')fail('Método não permitido.',405);return readCampaign(db,{...options,campaignId:url.searchParams.get('campaignId')||url.searchParams.get('campaign')||DEFAULT_CAMPAIGN_ID});}
 if(!operations[action])fail('Operação da campanha não encontrada.',404);if(request.method!=='POST')fail('Método não permitido.',405);
 const raw=await request.text();if(raw.length>150000)fail('Esta alteração da campanha é muito grande.',413);let body;try{body=JSON.parse(raw);}catch{fail('Solicitação da campanha inválida.');}return mutateCampaign(db,action,body,actor,options);
}
