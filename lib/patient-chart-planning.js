import {validDay} from './workflow.js';
import {clinicToday} from './suggestions.js';
import {chartMoneyCents,chartLineAmount,offerTotals,validateOfferItems} from './offer-pricing.js';
export {chartMoneyCents,chartLineAmount,offerTotals,pricingForQuantity,validateOfferItems} from './offer-pricing.js';
const uuid=v=>typeof v==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v),own=v=>v&&typeof v==='object'&&!Array.isArray(v);
const fail=(message,status=400)=>{const e=new Error(message);e.status=status;throw e;};
const text=(v,max=8000)=>typeof v==='string'&&v.length<=max,required=(v,max=240)=>text(v,max)&&v.trim().length>0;
const number=(v,max=99999999999)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=max;
const keys=['botox','filler','biostimulator','cleansing','peeling','microneedling','hair','other'];
const cents=chartMoneyCents,money=v=>cents(v)/100;
/** Etapas do plano de tratamento (doc §10): inclui 'Aguardando decisão' e
 * 'Futuro' ao lado de Planejado, Em andamento, Concluído e Cancelado. */
export const PLAN_STEP_STATUSES=[['planned','Planejado'],['in_progress','Em andamento'],['awaiting-decision','Aguardando decisão'],['future','Futuro'],['completed','Concluído'],['cancelled','Cancelado']];
export const PLAN_STEP_STATUS_IDS=PLAN_STEP_STATUSES.map(([id])=>id);
/** Unidades aceitas nos itens do planejamento (§4): nunca somar unidades
 * incompatíveis (mL, sessões, frascos, aplicações, unidades de toxina). */
export const PLAN_ITEM_UNITS=['mL','sessões','aplicações','frascos','unidades'];
export const PLAN_ITEM_PRIORITIES=[['alta','Alta'],['média','Média'],['baixa','Baixa']];
const checkPlanItemExtras=item=>{
 if(item.unit!==undefined&&(typeof item.unit!=='string'||!item.unit.trim()||item.unit.length>40))fail('Informe a unidade de medida de cada procedimento (mL, sessões, aplicações, frascos ou unidades).');
 if(item.region!==undefined&&!text(item.region,240))fail('Confira a região anatômica de cada procedimento.');
 if(item.priority!==undefined&&!['alta','média','baixa'].includes(item.priority))fail('Confira a prioridade clínica de cada procedimento.');
 if(item.planItemId!==undefined&&!uuid(item.planItemId))fail('Confira o vínculo do item com o planejamento.');
};
/** Movimentações de saldo da contratação (§10–11): o registro é a auditoria
 * da movimentação; o dinheiro (crédito, devolução) continua no Financeiro,
 * no mesmo registro compartilhado — nunca uma segunda carteira. */
export const CONTRACT_MOVEMENT_TYPES=[['transfer','Transferir tratamento'],['convert-credit','Converter em crédito'],['replace','Substituir tratamento'],['cancel-balance','Cancelar saldo restante'],['cancel-refund','Cancelar e estornar'],['suspend','Suspender contratação'],['reactivate','Reativar contratação']];
export function validateContractMovement(value){
 if(!own(value))fail('Confira os dados da movimentação.');
 const d=structuredClone(value),type=d.movementType,wholeContract=['suspend','reactivate'].includes(type);
 if(!['contract','ledger','procedure'].includes(d.targetType)||!uuid(d.targetId))fail('Escolha a contratação desta movimentação.');
 if(!CONTRACT_MOVEMENT_TYPES.some(([id])=>id===type))fail('Escolha o tipo da movimentação.');
 if(!wholeContract){
  if(typeof d.itemId!=='string'||!d.itemId||d.itemId.length>100)fail('Escolha o procedimento contratado desta movimentação.');
  if(!Number.isInteger(d.quantity)||d.quantity<1||d.quantity>1000)fail('Informe a quantidade movimentada, sem ultrapassar o saldo disponível.');
 }
 if(typeof d.amount!=='number'||!Number.isFinite(d.amount)||d.amount<0||cents(d.amount)/100!==d.amount)fail('Confira o valor correspondente à movimentação.');
 if(!required(d.reason,1000))fail('Informe o motivo da movimentação.');
 if(d.notes!==undefined&&!text(d.notes,5000))fail('Confira as observações da movimentação.');
 const recordedOn=d.recordedOn||clinicToday();
 if(!validDay(recordedOn)||recordedOn>clinicToday())fail('Informe a data real da movimentação.');
 if(type==='transfer'&&(!uuid(d.destinationPersonId)||!required(d.destinationPersonName,240)))fail('Identifique a paciente de destino da transferência.');
 if(type==='replace'&&!required(d.destinationItemName,240))fail('Informe o procedimento ou protocolo de destino da substituição.');
 if(d.destinationAmount!==undefined&&d.destinationAmount!==null&&(!number(d.destinationAmount)||cents(d.destinationAmount)/100!==d.destinationAmount))fail('Confira o valor do procedimento ou protocolo de destino.');
 if(type==='convert-credit'&&d.creditId!==undefined&&d.creditId!==null&&!uuid(d.creditId))fail('Confira o crédito gerado por esta conversão.');
 if(type==='cancel-refund'&&!['solicitado','pendente','realizado'].includes(d.refundStatus||'solicitado'))fail('Confira a situação da devolução.');
 if(d.valueTreatment!==undefined&&!['credit','refund','to-define'].includes(d.valueTreatment))fail('Confira o destino do valor da movimentação.');
 return {mode:'contract-movement',targetType:d.targetType,targetId:d.targetId,movementType:type,...(wholeContract?{}:{itemId:d.itemId,quantity:d.quantity}),amount:money(d.amount),reason:d.reason.trim(),notes:d.notes||'',recordedOn,...(d.destinationPersonId?{destinationPersonId:d.destinationPersonId,destinationPersonName:d.destinationPersonName||''}:{}),...(d.destinationItemName?{destinationItemName:d.destinationItemName}:{}),...(d.destinationAmount!==undefined&&d.destinationAmount!==null?{destinationAmount:money(d.destinationAmount)}:{}),...(d.creditId?{creditId:d.creditId}:{}),...(type==='cancel-refund'?{refundStatus:d.refundStatus||'solicitado'}:{}),...(d.valueTreatment?{valueTreatment:d.valueTreatment}:{}),status:'confirmed'};
}
const followUpFields=item=>{if(item.followUpOn!==undefined&&item.followUpOn!==null&&!validDay(item.followUpOn))fail('Confira a data do follow-up da etapa do plano.');if(item.followUpNote!==undefined&&!text(item.followUpNote,500))fail('A observação do follow-up é muito longa.');};
export const comboSessionCapacity=data=>data.sessionCount??(data.protocol?.type==='annual-club'?1000:Number.isInteger(data.quantity)&&data.quantity>0?data.quantity:1);
export function validateProcedurePlanning(value){
 if(!own(value))fail('Confira os dados do planejamento.');const d=structuredClone(value),status=d.status==='in-progress'?'in_progress':d.status||'planned';
 if(!required(d.title)||d.scheduledOn&&!validDay(d.scheduledOn)||![...PLAN_STEP_STATUS_IDS].includes(status)||d.notes!==undefined&&!text(d.notes))fail('Confira o título, a data e a situação do planejamento.');
 if(d.followUpOn!==undefined&&d.followUpOn!==null&&!validDay(d.followUpOn)||d.followUpNote!==undefined&&!text(d.followUpNote,500))fail('Confira a data e a observação do follow-up da etapa.');
 if(d.items!==undefined&&(!Array.isArray(d.items)||d.items.length>60))fail('Confira os itens do planejamento.');
 // Campos do novo Planejamento Clínico (§4): rascunho, queixa principal,
 // objetivos terapêuticos, classificação e versão anterior (histórico de
 // versões preservado por sourcePlanId).
 if(d.draft!==undefined&&typeof d.draft!=='boolean')fail('Confira a situação do rascunho do planejamento.');
 if(d.complaint!==undefined&&!text(d.complaint,1000))fail('Confira a queixa principal do planejamento.');
 if(d.objectives!==undefined&&(!Array.isArray(d.objectives)||d.objectives.length>20||d.objectives.some(objective=>typeof objective!=='string'||objective.length>240)))fail('Confira os objetivos terapêuticos do planejamento.');
 if(d.classification!==undefined&&!text(d.classification,240))fail('Confira a classificação do planejamento.');
 if(d.sourcePlanId!==undefined&&d.sourcePlanId!==null&&!uuid(d.sourcePlanId))fail('Confira o planejamento anterior desta versão.');
 // Registro de edições do planejamento (Geane 30/12/2026): editar e
 // salvar deixa registro simples no histórico, sem apagar o anterior.
 if(d.editHistory!==undefined&&(!Array.isArray(d.editHistory)||d.editHistory.length>50||d.editHistory.some(edit=>!own(edit)||!validDay(edit.editedOn)||edit.summary!==undefined&&!text(edit.summary,500))))fail('Confira o registro de edições do planejamento.');
 const base={title:d.title,scheduledOn:d.scheduledOn||null,status,notes:d.notes||'',items:d.items||[],...(d.followUpOn?{followUpOn:d.followUpOn}:{}),...(d.followUpNote?{followUpNote:d.followUpNote}:{}),...(d.draft===true?{draft:true}:{}),...(d.complaint?{complaint:d.complaint}:{}),...(d.objectives?.length?{objectives:d.objectives.map(objective=>objective.trim()).filter(Boolean)}:{}),...(d.classification?{classification:d.classification}:{}),...(d.sourcePlanId?{sourcePlanId:d.sourcePlanId}:{}),...(d.editHistory?.length?{editHistory:d.editHistory.map(edit=>({editedOn:edit.editedOn,summary:String(edit.summary||'').slice(0,500)}))}:{})};
 if(d.mode!=='procedure-plan'){const seen=new Set();for(const item of base.items){if(!own(item)||!uuid(item.id)||seen.has(item.id)||!required(item.name)||item.quantity!==undefined&&(!number(item.quantity,10000)||item.quantity<=0)||item.notes!==undefined&&!text(item.notes)||item.status!==undefined&&![...PLAN_STEP_STATUS_IDS,'pending','in-progress'].includes(item.status))fail('Confira os itens e as quantidades do planejamento.');followUpFields(item);checkPlanItemExtras(item);seen.add(item.id);}return base;}
 for(const item of d.items||[])followUpFields(item);
 const staged=(d.items||[]).map(item=>PLAN_STEP_STATUS_IDS.includes(item.status)&&!['planned','in_progress','completed','cancelled'].includes(item.status)?{...item,status:'planned'}:item);
 const items=validateOfferItems(staged).map((item,index)=>{const original=d.items[index];checkPlanItemExtras(item);return {...item,...(PLAN_STEP_STATUS_IDS.includes(original.status)?{status:original.status}:{}),...(original.followUpOn?{followUpOn:original.followUpOn}:{}),...(original.followUpNote?{followUpNote:original.followUpNote}:{})};});if(items.some(item=>item.scheduledOn&&!validDay(item.scheduledOn)))fail('Confira a data prevista de cada procedimento.');const totals=offerTotals({...d,items}),downPayment=d.downPayment??0,installments=d.installments??1,paymentMethod=d.paymentMethod??'';
 if(!number(downPayment)||cents(downPayment)>cents(totals.total))fail('A entrada não pode ultrapassar o total planejado.');if(!Number.isInteger(installments)||installments<1||installments>120||!text(paymentMethod,240))fail('Confira a forma de pagamento e a quantidade de parcelas planejadas.');
 const remaining=cents(totals.total)-cents(downPayment),part=Math.floor(remaining/installments),residual=remaining%installments,installmentAmounts=Array.from({length:installments},(_,i)=>(part+(i<residual?1:0))/100);
 return {...base,items,mode:'procedure-plan',subtotal:totals.subtotal,discount:totals.discount,total:totals.total,discountType:totals.discountType,discountValue:totals.discountValue,discountPercent:totals.discountPercent,paymentMethod,installments,downPayment:money(downPayment),installmentAmount:installmentAmounts[0],installmentAmounts};
}

export function validateComboSession(value,{today=clinicToday()}={}){
 if(!own(value))fail('Confira os dados da sessão.');const d=structuredClone(value),status=d.status||'completed';
 if(!uuid(d.groupId)||!validDay(d.performedOn)||d.performedOn>today||d.performedTime&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(d.performedTime)||!['completed','cancelled'].includes(status)||d.notes!==undefined&&!text(d.notes)||d.sessionNumber!==undefined&&d.sessionNumber!==null&&(!Number.isInteger(d.sessionNumber)||d.sessionNumber<1||d.sessionNumber>1000)||!Array.isArray(d.items)||!d.items.length||d.items.length>60)fail('Informe o combo, o número da sessão, a data real e os procedimentos realizados.');
 const seen=new Set();for(const i of d.items){if(!own(i)||!uuid(i.procedureId)||seen.has(i.procedureId)||!Number.isInteger(i.quantity)||i.quantity<1||i.quantity>1000||i.notes!==undefined&&!text(i.notes)||i.product!==undefined&&!text(i.product)||i.guidanceDelivered!==undefined&&!text(i.guidanceDelivered)||['procedureName','lot','executor'].some(k=>i[k]!==undefined&&!text(i[k],240))||i.applicationUnits!==undefined&&i.applicationUnits!==null&&!number(i.applicationUnits,1000000))fail('Confira os procedimentos, produtos e quantidades usados na sessão.');seen.add(i.procedureId);}
 return {groupId:d.groupId,...(d.sessionNumber!=null?{sessionNumber:d.sessionNumber}:{}),performedOn:d.performedOn,performedTime:d.performedTime||'',status,notes:d.notes||'',items:d.items.map(i=>({procedureId:i.procedureId,quantity:i.quantity,notes:i.notes||'',procedureName:i.procedureName||'',product:i.product||'',lot:i.lot||'',executor:i.executor||'',guidanceDelivered:i.guidanceDelivered||'',applicationUnits:i.applicationUnits??null})),...(d.confirmOpenInstallment===true?{confirmOpenInstallment:true}:{})};
}

/** Mirror of the database guard for isolated UI tests; SQL remains authoritative. */
export function validateComboSessionReferences(data,{personId,entries=[],procedures=[],currentId=null}={}){
 if(data.status==='completed'&&data.sessionNumber!=null){
  const active=entries.filter(e=>!e.archived&&(!e.person_id||e.person_id===personId));
  if(active.some(e=>e.id!==currentId&&e.kind==='combo-session'&&e.data?.status==='completed'&&e.data.groupId===data.groupId&&e.data.sessionNumber===data.sessionNumber))fail('Esta sessão já foi realizada. Atualize o combo para conferir o histórico.',409);
  const capacity=Math.max(0,...active.filter(e=>e.kind==='procedure-detail'&&e.data?.groupId===data.groupId).map(e=>comboSessionCapacity(e.data)));
  if(data.sessionNumber>capacity)fail('O número da sessão ultrapassa a quantidade contratada do combo.');
 }
 const original=entries.find(e=>e.id===currentId&&e.kind==='combo-session'&&!e.archived&&e.data?.groupId===data.groupId&&(!e.person_id||e.person_id===personId)),current=original?.data.status==='completed'?original:null;
 const historicalEdit=Boolean(current&&data.status==='completed'&&data.items.every(i=>(current.data.items||[]).some(old=>old.procedureId===i.procedureId&&old.quantity>=i.quantity)));
 for(const item of data.items){
  const procedure=procedures.find(p=>p.id===item.procedureId&&(!p.person_id||p.person_id===personId)),meta=entries.find(e=>e.kind==='procedure-detail'&&e.data?.procedureId===item.procedureId&&(!e.person_id||e.person_id===personId));
  if(!procedure||!meta||meta.data.groupId!==data.groupId)fail('Todos os procedimentos da sessão devem pertencer a este combo e à mesma paciente.');
  if(original?.data.sessionNumber===1&&meta.data.contractId&&data.sessionNumber!==1)fail('Preserve o número da primeira sessão contratada.');
  if(data.status==='cancelled')continue;
  const startOn=meta.data.protocol?.startOn,unchangedHistoricalDate=Boolean(current&&current.data.performedOn===data.performedOn&&current.data.items?.some(old=>old.procedureId===item.procedureId&&old.quantity>=item.quantity));
  if(startOn&&data.performedOn<startOn&&!unchangedHistoricalDate)fail('A data da sessão deve ser a partir do início do protocolo contratado.');
  if(data.sessionNumber===1&&meta.data.contractId&&procedure.performed_on&&data.performedOn!==procedure.performed_on&&!unchangedHistoricalDate)fail('Para corrigir a data da primeira sessão, edite o primeiro atendimento da contratação.');
  if((meta.archived||procedure.status==='cancelled')&&!historicalEdit)fail('Este procedimento está cancelado ou foi removido do combo.');
  const delivered=entries.filter(e=>e.id!==currentId&&e.kind==='combo-session'&&!e.archived&&e.data?.status==='completed'&&(!e.person_id||e.person_id===personId)).reduce((sum,e)=>sum+(e.data.items||[]).filter(i=>i.procedureId===item.procedureId).reduce((n,i)=>n+i.quantity,0),0);
  if(delivered+item.quantity>comboSessionCapacity(meta.data))fail('A quantidade realizada ultrapassa o saldo contratado deste procedimento.');
 }
 return true;
}

export function comboSessionSummary(entries=[],procedures=undefined){
 const groups=new Map();for(const meta of entries.filter(e=>e.kind==='procedure-detail'&&!e.archived&&e.data?.groupId)){
  const d=meta.data,group=groups.get(d.groupId)||{groupId:d.groupId,name:d.groupName||'Combo de procedimentos',procedures:[],purchased:0,performed:0,remaining:0,sessionCount:0};
  const purchased=comboSessionCapacity(d),performed=entries.filter(e=>e.kind==='combo-session'&&!e.archived&&e.data?.status==='completed'&&e.data.groupId===d.groupId).reduce((sum,e)=>sum+(e.data.items||[]).filter(i=>i.procedureId===d.procedureId).reduce((n,i)=>n+i.quantity,0),0);
  const remaining=Math.max(0,purchased-performed),status=procedures?.find(p=>p.id===d.procedureId)?.status||'unknown',activeRemaining=status==='active'?remaining:0;
  group.procedures.push({procedureId:d.procedureId,name:d.name||'',purchased,performed,remaining,...(procedures?{status,activeRemaining}:{})});group.purchased+=purchased;group.performed+=performed;group.remaining+=remaining;if(procedures)group.activeRemaining=(group.activeRemaining||0)+activeRemaining;groups.set(d.groupId,group);
 }
 for(const group of groups.values())group.sessionCount=entries.filter(e=>e.kind==='combo-session'&&!e.archived&&e.data?.status==='completed'&&e.data.groupId===group.groupId).length;
 return [...groups.values()];
}

// Salvar o mesmo planejamento de novo atualiza o existente (Geane, 15/12/2026:
// histórico mostrava 3x o mesmo Glow up). Identidade = título + data prevista
// + itens (nome/quantidade/unidade/região), sem depender do id do formulário.
const planNorm=v=>String(v||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
export function procedurePlanSignature(data={}){
 if(data.mode!=='procedure-plan')return null;
 const items=(data.items||[]).map(i=>[planNorm(i.name||i.procedureName||i.procedureKey),Number(i.quantity||0),planNorm(i.unit),planNorm(i.region)].join('|')).sort();
 return [planNorm(data.title),data.scheduledOn||'',...items].join('::');
}
export function findDuplicateProcedurePlan(entries=[],data={}){
 const sig=procedurePlanSignature(data);if(!sig)return null;
 return entries.filter(e=>e.kind==='planning'&&!e.archived&&procedurePlanSignature(e.data)===sig)
  .sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')))[0]||null;
}
