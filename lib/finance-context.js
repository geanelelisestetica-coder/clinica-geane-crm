import {createHash,randomUUID} from 'node:crypto';
import {readClinicSettings} from './clinic-settings-repository.js';
import {findClinicCatalogItem,validateClinicCatalogItem} from './clinic-settings.js';
import {PROCEDURE_CATALOG} from './relationship-engine.js';
const fail=(message,status=400)=>{const error=new Error(message);error.status=status;throw error;};
const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
const same=(a,b)=>a?.type===b?.type&&a?.id===b?.id;
const requestId=value=>{const h=createHash('sha256').update('finance-context:'+value).digest('hex');return h.slice(0,8)+'-'+h.slice(8,12)+'-5'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32);};
export function normalizeFinanceContext(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||!['procedure','contract','club','campaign','catalog','protocol'].includes(value.type)||typeof value.id!=='string'||(value.type==='catalog'?!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(value.id):!uuid(value.id)))fail('Vincule o parcelamento a um procedimento, clube, protocolo ou campanha.');
 return {type:value.type,id:value.id};
}
/** Candidate ownership is explicit; displayed names never establish a link. */
export async function readFinanceContexts(db,personId,{readCatalog=readClinicSettings}={}){
 if(!uuid(personId))fail('Escolha a ficha da paciente antes de vincular a oferta.');
 const [people,procedures,entries,members]=await db.transaction([
  db`SELECT id,to_jsonb(p)->>'merged_into' AS merged_into FROM geane_sheet.people p WHERE id=${personId}::uuid`,
  db`SELECT id,person_id,procedure_key,status,performed_on::text FROM geane_sheet.relationship_procedures WHERE person_id=${personId}::uuid ORDER BY performed_on DESC,id`,
  db`SELECT id,person_id,kind,data,archived FROM geane_sheet.patient_chart_entries WHERE person_id=${personId}::uuid AND kind IN('contract','planning','procedure-detail') ORDER BY created_at DESC,id`,
  db`SELECT r.id,r.person_id,r.campaign_id,r.stage,r.removed,c.data AS campaign_data FROM geane_sheet.campaign_recipients r JOIN geane_sheet.campaigns c ON c.id=r.campaign_id WHERE r.person_id=${personId}::uuid ORDER BY r.created_at,r.id`,
 ],{readOnly:true,isolationLevel:'RepeatableRead'});
 if(!people.length)fail('A ficha da paciente não foi encontrada.',404);if(people[0].merged_into)fail('Esta ficha foi unificada. Atualize e escolha a ficha atual.',409);
 const catalog=await readCatalog(db),contexts=[];
 for(const row of procedures)contexts.push({personId,type:'procedure',id:row.id,label:PROCEDURE_CATALOG.find(item=>item.id===row.procedure_key)?.label||row.procedure_key,detail:row.performed_on,active:row.status!=='cancelled'});
 for(const row of entries){const d=row.data||{},protocol=d.chartData?.protocol||d.protocol;
  if(row.kind==='contract')contexts.push({personId,type:'contract',id:row.id,label:d.title||'Contratação',detail:d.contractedOn,active:!row.archived&&d.status!=='cancelled',catalogType:protocol?.type==='annual-club'?'annual-club':d.chartData?.sessionCount?'combo':'procedure',clubKind:protocol?.clubKind||null});
  if(d.mode==='botox-club'||protocol?.type==='annual-club')contexts.push({personId,type:'club',id:row.id,label:d.title||d.name||(d.mode==='botox-club'?'Clube do Botox':'Clube anual'),detail:d.mode==='botox-club'&&!d.installmentId?'Vincule um parcelamento na configuração do Clube do Botox':protocol?.startOn||d.startOn,active:!row.archived&&d.status!=='cancelled'&&(d.mode!=='botox-club'||Boolean(d.installmentId)),catalogType:'annual-club',clubKind:d.mode==='botox-club'?'botox':protocol?.clubKind||null,catalogId:d.chartData?.catalogId||d.chartData?.pricing?.catalogId||d.catalogId||d.pricing?.catalogId||null,procedureId:d.procedureId||null,...(d.mode==='botox-club'?{linkedLedgerId:d.installmentId||null}:{})});
  if(row.kind==='planning'&&d.mode==='custom-protocol')contexts.push({personId,type:'protocol',id:row.id,label:d.title||'Protocolo personalizado',detail:'Protocolo individual da paciente',active:!row.archived&&d.status!=='cancelled',catalogType:'procedure',clubKind:null,linkedLedgerId:d.installmentId||null});
 }
 for(const row of members)contexts.push({personId,type:'campaign',id:row.id,label:row.campaign_data?.name||row.campaign_id,detail:row.stage,active:!row.removed});
 for(const item of catalog.items||[])contexts.push({personId,type:'catalog',id:item.id,label:item.name,detail:item.type==='annual-club'?'Clube anual':item.type==='combo'?'Combo de sessões':'Procedimento',active:item.active!==false,catalogType:item.type,clubKind:item.clubKind||null,catalogVersion:item.version||0,catalogData:item});
 const clubs=contexts.filter(option=>option.type==='club'&&option.active);
 for(const option of contexts){
  const equivalent=clubs.find(club=>
   (option.type==='contract'&&option.id===club.id)
   || (option.type==='procedure'&&option.id===club.procedureId)
   || (option.type==='catalog'&&option.id===club.catalogId));
  if(equivalent)option.preferredClubId=equivalent.id;
 }
 return {personId,contexts};
}
export async function prepareFinanceContext(db,data,previous,body,actor={},options={}){
 const inferred=previous?.data?.chartContractId?{type:'contract',id:previous.data.chartContractId}:previous?.data?.chartProcedureId?{type:'procedure',id:previous.data.chartProcedureId}:null;
 let context=normalizeFinanceContext(data.context||previous?.data?.context||inferred);
 if(!uuid(data.personId))fail('Vincule o parcelamento à ficha da paciente antes de escolher a oferta.');
 let candidate,preservedClubBinding=false;
 if(context.type==='catalog'){
  const state=await (options.readCatalog||readClinicSettings)(db),item=findClinicCatalogItem(state.items,context.id);
  if(item){
   context={...context,id:item.id};
   candidate={label:item.name,active:item.active!==false,catalogType:item.type,clubKind:item.clubKind||null,catalogVersion:item.version||0,catalogData:item};
  }
 }
 else if(context.type==='procedure'){const [row]=await db`SELECT id,person_id,procedure_key,status,performed_on::text FROM geane_sheet.relationship_procedures WHERE id=${context.id}::uuid AND person_id=${data.personId}::uuid`;if(row){
  candidate={label:PROCEDURE_CATALOG.find(item=>item.id===row.procedure_key)?.label||row.procedure_key,active:row.status!=='cancelled',chartProcedureId:row.id,canonicalProcedureId:row.id};
  const [metadata]=await db`SELECT id,person_id,data FROM geane_sheet.patient_chart_entries WHERE person_id=${data.personId}::uuid AND kind='procedure-detail' AND data->>'procedureId'=${row.id} AND nullif(data->>'contractId','') IS NOT NULL`;
  if(metadata){const [contract]=await db`SELECT id,person_id,data FROM geane_sheet.patient_chart_entries WHERE id=${metadata.data.contractId}::uuid AND person_id=${data.personId}::uuid AND kind='contract'`;if(!contract||contract.data?.procedureId!==row.id)fail('A contratação e o atendimento devem ter o mesmo vínculo na ficha.',409);candidate.chartContractId=contract.id;delete candidate.chartProcedureId;}
 }}
 else if(context.type==='campaign'){const [row]=await db`SELECT r.id,r.person_id,r.stage,r.removed,r.campaign_id,c.data AS campaign_data FROM geane_sheet.campaign_recipients r JOIN geane_sheet.campaigns c ON c.id=r.campaign_id WHERE r.id=${context.id}::uuid AND r.person_id=${data.personId}::uuid`;if(row)candidate={label:row.campaign_data?.name||row.campaign_id,active:!row.removed};}
 else{const [row]=await db`SELECT id,person_id,kind,data,archived FROM geane_sheet.patient_chart_entries WHERE id=${context.id}::uuid AND person_id=${data.personId}::uuid`;if(row){const d=row.data||{},protocol=d.chartData?.protocol||d.protocol,valid=context.type==='contract'?row.kind==='contract':context.type==='protocol'?row.kind==='planning'&&d.mode==='custom-protocol':d.mode==='botox-club'||protocol?.type==='annual-club';if(valid){
  candidate={label:d.title||d.name||(d.mode==='botox-club'?'Clube do Botox':'Protocolo'),active:!row.archived&&d.status!=='cancelled',catalogType:context.type==='club'||protocol?.type==='annual-club'?'annual-club':context.type==='protocol'?'procedure':d.chartData?.sessionCount?'combo':'procedure',clubKind:d.mode==='botox-club'?'botox':protocol?.clubKind||null,linkedLedgerId:context.type==='protocol'||d.mode==='botox-club'?d.installmentId||null:null,chartContractId:row.kind==='contract'?row.id:null};
  preservedClubBinding=Boolean(d.mode==='botox-club'&&previous&&previous.id===body.id&&previous.data?.personId===data.personId&&same(previous.data.context,context));
  if(d.mode==='botox-club'&&!d.installmentId&&!preservedClubBinding)fail('Vincule um parcelamento na configuração do Clube do Botox antes de usar esta oferta.');
  if(row.kind==='contract'&&d.procedureId){const [procedure]=await db`SELECT id,person_id FROM geane_sheet.relationship_procedures WHERE id=${d.procedureId}::uuid AND person_id=${data.personId}::uuid`;if(!procedure)fail('O atendimento da contratação deve pertencer à mesma paciente.',409);candidate.canonicalProcedureId=procedure.id;}
  if(row.kind==='procedure-detail'){
   if(!uuid(d.procedureId))fail('O atendimento deste clube não foi encontrado. Confira o vínculo na ficha.',409);
   const [procedure]=await db`SELECT id,person_id FROM geane_sheet.relationship_procedures WHERE id=${d.procedureId}::uuid AND person_id=${data.personId}::uuid`;
   if(!procedure)fail('O atendimento deste clube deve pertencer à mesma paciente.',409);
   candidate.canonicalProcedureId=procedure.id;
   if(d.contractId){
    if(!uuid(d.contractId))fail('A contratação deste clube não foi encontrada. Confira o vínculo na ficha.',409);
    const [contract]=await db`SELECT id,person_id,kind,data FROM geane_sheet.patient_chart_entries WHERE id=${d.contractId}::uuid AND person_id=${data.personId}::uuid AND kind='contract'`;
    if(!contract||contract.data?.procedureId!==procedure.id)fail('A contratação e o atendimento deste clube devem ter o mesmo vínculo na ficha.',409);
    candidate.chartContractId=contract.id;
   }else candidate.chartProcedureId=procedure.id;
  }
  if(d.mode==='botox-club'&&(candidate.linkedLedgerId===(previous?.id||body.id)||preservedClubBinding)){
   const [owner]=await db`SELECT id,kind,data FROM geane_sheet.finance_items WHERE id=${previous?.id||body.id}::uuid AND kind='installment' AND data->>'personId'=${data.personId}`;
   if(!owner)fail('O parcelamento deste clube deve pertencer à mesma paciente.',409);
   if(owner.data.chartContractId){const [contract]=await db`SELECT id,person_id,data FROM geane_sheet.patient_chart_entries WHERE id=${owner.data.chartContractId}::uuid AND person_id=${data.personId}::uuid AND kind='contract'`;if(!contract)fail('A contratação deste clube não foi encontrada na ficha.',409);candidate.chartContractId=contract.id;if(contract.data?.procedureId){const [procedure]=await db`SELECT id,person_id FROM geane_sheet.relationship_procedures WHERE id=${contract.data.procedureId}::uuid AND person_id=${data.personId}::uuid`;if(!procedure)fail('O atendimento deste clube não foi encontrado na ficha.',409);candidate.canonicalProcedureId=procedure.id;}}
   else if(owner.data.chartProcedureId){const [procedure]=await db`SELECT id,person_id FROM geane_sheet.relationship_procedures WHERE id=${owner.data.chartProcedureId}::uuid AND person_id=${data.personId}::uuid`;if(!procedure)fail('O atendimento deste clube não foi encontrado na ficha.',409);candidate.chartProcedureId=procedure.id;candidate.canonicalProcedureId=procedure.id;}
  }
 }}}
 if(!candidate||!candidate.active&&!same(previous?.data?.context||inferred,context))fail('Escolha uma oferta real desta paciente ou um item disponível do catálogo.');
 if(candidate.linkedLedgerId&&candidate.linkedLedgerId!==(previous?.id||body.id)&&!preservedClubBinding)fail('Este protocolo já está vinculado a outro parcelamento. Confira o vínculo na ficha.');
 if(inferred&&(inferred.type==='contract'?candidate.chartContractId:candidate.canonicalProcedureId||candidate.chartProcedureId)!==inferred.id)fail('Este parcelamento vem de uma contratação ou procedimento da ficha. Preserve esse vínculo.');
 const keepSnapshot=same(previous?.data?.context,context)&&previous.data.contextSnapshot,contextSnapshot=keepSnapshot?previous.data.contextSnapshot:{...context,label:candidate.label,catalogType:candidate.catalogType||null,clubKind:candidate.clubKind||null},normalized={...data,context,contextLabel:keepSnapshot?previous.data.contextLabel||contextSnapshot.label:candidate.label,contextSnapshot};let catalogPayload=null;
 if(candidate.chartProcedureId)normalized.chartProcedureId=candidate.chartProcedureId;if(candidate.chartContractId)normalized.chartContractId=candidate.chartContractId;
 if(context.type==='catalog'&&candidate.catalogVersion===0){const catalogData=validateClinicCatalogItem(candidate.catalogData),id=requestId(body.requestId+':'+context.id),source={id:context.id,version:0,requestId:id,data:catalogData};catalogPayload={...source,fingerprint:createHash('sha256').update(JSON.stringify(stable(source))).digest('hex'),eventId:randomUUID(),actorName:actor.actorName||'Equipe'};}
 return {data:normalized,catalogPayload};
}
const normalizedLabel=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR');
/** Review exact unique offer labels only; patient identity always stays its UUID. */
export function reviewExactFinanceContexts(items,catalog){
 const options=new Map();for(const item of catalog.items||[]){if(item.active===false)continue;const key=normalizedLabel(item.name);options.set(key,[...(options.get(key)||[]),item]);}
 return items.filter(item=>item.kind==='installment'&&!item.archived&&!item.data?.context).map(item=>{const matches=options.get(normalizedLabel(item.data?.description))||[];return {id:item.id,version:item.version,personId:item.data?.personId||null,description:item.data?.description||'',context:matches.length===1&&uuid(item.data?.personId)?{type:'catalog',id:matches[0].id}:null,matchedLabel:matches.length===1?matches[0].name:null,requiresReview:matches.length!==1||!uuid(item.data?.personId)};});
}
