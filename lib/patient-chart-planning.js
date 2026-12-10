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
const followUpFields=item=>{if(item.followUpOn!==undefined&&item.followUpOn!==null&&!validDay(item.followUpOn))fail('Confira a data do follow-up da etapa do plano.');if(item.followUpNote!==undefined&&!text(item.followUpNote,500))fail('A observação do follow-up é muito longa.');};
export const comboSessionCapacity=data=>data.sessionCount??(data.protocol?.type==='annual-club'?1000:Number.isInteger(data.quantity)&&data.quantity>0?data.quantity:1);
export function validateProcedurePlanning(value){
 if(!own(value))fail('Confira os dados do planejamento.');const d=structuredClone(value),status=d.status==='in-progress'?'in_progress':d.status||'planned';
 if(!required(d.title)||d.scheduledOn&&!validDay(d.scheduledOn)||![...PLAN_STEP_STATUS_IDS].includes(status)||d.notes!==undefined&&!text(d.notes))fail('Confira o título, a data e a situação do planejamento.');
 if(d.followUpOn!==undefined&&d.followUpOn!==null&&!validDay(d.followUpOn)||d.followUpNote!==undefined&&!text(d.followUpNote,500))fail('Confira a data e a observação do follow-up da etapa.');
 if(d.items!==undefined&&(!Array.isArray(d.items)||d.items.length>60))fail('Confira os itens do planejamento.');
 const base={title:d.title,scheduledOn:d.scheduledOn||null,status,notes:d.notes||'',items:d.items||[],...(d.followUpOn?{followUpOn:d.followUpOn}:{}),...(d.followUpNote?{followUpNote:d.followUpNote}:{})};
 if(d.mode!=='procedure-plan'){const seen=new Set();for(const item of base.items){if(!own(item)||!uuid(item.id)||seen.has(item.id)||!required(item.name)||item.quantity!==undefined&&(!number(item.quantity,10000)||item.quantity<=0)||item.notes!==undefined&&!text(item.notes)||item.status!==undefined&&![...PLAN_STEP_STATUS_IDS,'pending','in-progress'].includes(item.status))fail('Confira os itens e as quantidades do planejamento.');followUpFields(item);seen.add(item.id);}return base;}
 for(const item of d.items||[])followUpFields(item);
 const staged=(d.items||[]).map(item=>PLAN_STEP_STATUS_IDS.includes(item.status)&&!['planned','in_progress','completed','cancelled'].includes(item.status)?{...item,status:'planned'}:item);
 const items=validateOfferItems(staged).map((item,index)=>{const original=d.items[index];return {...item,...(PLAN_STEP_STATUS_IDS.includes(original.status)?{status:original.status}:{}),...(original.followUpOn?{followUpOn:original.followUpOn}:{}),...(original.followUpNote?{followUpNote:original.followUpNote}:{})};});if(items.some(item=>item.scheduledOn&&!validDay(item.scheduledOn)))fail('Confira a data prevista de cada procedimento.');const totals=offerTotals({...d,items}),downPayment=d.downPayment??0,installments=d.installments??1,paymentMethod=d.paymentMethod??'';
 if(!number(downPayment)||cents(downPayment)>cents(totals.total))fail('A entrada não pode ultrapassar o total planejado.');if(!Number.isInteger(installments)||installments<1||installments>120||!text(paymentMethod,240))fail('Confira a forma de pagamento e a quantidade de parcelas planejadas.');
 const remaining=cents(totals.total)-cents(downPayment),part=Math.floor(remaining/installments),residual=remaining%installments,installmentAmounts=Array.from({length:installments},(_,i)=>(part+(i<residual?1:0))/100);
 return {...base,items,mode:'procedure-plan',subtotal:totals.subtotal,discount:totals.discount,total:totals.total,discountType:totals.discountType,discountValue:totals.discountValue,discountPercent:totals.discountPercent,paymentMethod,installments,downPayment:money(downPayment),installmentAmount:installmentAmounts[0],installmentAmounts};
}

export function validateComboSession(value,{today=clinicToday()}={}){
 if(!own(value))fail('Confira os dados da sessão.');const d=structuredClone(value),status=d.status||'completed';
 if(!uuid(d.groupId)||!validDay(d.performedOn)||d.performedOn>today||d.performedTime&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(d.performedTime)||!['completed','cancelled'].includes(status)||d.notes!==undefined&&!text(d.notes)||d.sessionNumber!==undefined&&d.sessionNumber!==null&&(!Number.isInteger(d.sessionNumber)||d.sessionNumber<1||d.sessionNumber>1000)||!Array.isArray(d.items)||!d.items.length||d.items.length>60)fail('Informe o combo, o número da sessão, a data real e os procedimentos realizados.');
 const seen=new Set();for(const i of d.items){if(!own(i)||!uuid(i.procedureId)||seen.has(i.procedureId)||!Number.isInteger(i.quantity)||i.quantity<1||i.quantity>1000||i.notes!==undefined&&!text(i.notes)||i.product!==undefined&&!text(i.product)||['procedureName','lot'].some(k=>i[k]!==undefined&&!text(i[k],240))||i.applicationUnits!==undefined&&i.applicationUnits!==null&&!number(i.applicationUnits,1000000))fail('Confira os procedimentos, produtos e quantidades usados na sessão.');seen.add(i.procedureId);}
 return {groupId:d.groupId,...(d.sessionNumber!=null?{sessionNumber:d.sessionNumber}:{}),performedOn:d.performedOn,performedTime:d.performedTime||'',status,notes:d.notes||'',items:d.items.map(i=>({procedureId:i.procedureId,quantity:i.quantity,notes:i.notes||'',procedureName:i.procedureName||'',product:i.product||'',lot:i.lot||'',applicationUnits:i.applicationUnits??null})),...(d.confirmOpenInstallment===true?{confirmOpenInstallment:true}:{})};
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
