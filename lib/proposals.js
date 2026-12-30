import {validDay} from './workflow.js';
import {clinicToday} from './suggestions.js';
import {offerTotals,validateOfferItems,chartMoneyCents,pricingForQuantity} from './offer-pricing.js';

const fail=(message,status=400)=>{const error=new Error(message);error.status=status;throw error;};
const text=(value,max=8000)=>typeof value==='string'&&value.length<=max;
const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
const same=(left,right)=>JSON.stringify(stable(left))===JSON.stringify(stable(right));

/** Campos do novo Planejamento (§5–8): vínculo com o plano de origem,
 * orçamento informado pela paciente, agrupamento comercial, personalização
 * da proposta, cláusula de contratação parcial, envio e créditos usados.
 * Nada aqui gera venda, cobrança ou saldo — só a confirmação da
 * contratação, pelo fluxo próprio, registra o comercial e o financeiro. */
export function validateProposalExtras(d,items,{today=clinicToday()}={}){
 const out={};
 if(d.planId!==undefined&&d.planId!==null){if(!uuid(d.planId))fail('Confira o planejamento desta proposta.');out.planId=d.planId;}
 if(d.patientBudget!==undefined&&d.patientBudget!==null){if(typeof d.patientBudget!=='number'||!Number.isFinite(d.patientBudget)||d.patientBudget<0||chartMoneyCents(d.patientBudget)/100!==d.patientBudget)fail('Confira o orçamento informado pela paciente.');out.patientBudget=d.patientBudget;}
 if(d.groups!==undefined){
  if(!Array.isArray(d.groups)||d.groups.length>20)fail('Confira os agrupamentos da proposta.');
  const itemIds=new Set(items.map(item=>item.id)),seen=new Set();
  out.groups=d.groups.map(group=>{
   if(!group||!uuid(group.id)||typeof group.name!=='string'||!group.name.trim()||group.name.length>240||group.description!==undefined&&!text(group.description,4000)||!Array.isArray(group.itemIds)||!group.itemIds.length||group.itemIds.length>40)fail('Confira o nome e os procedimentos de cada agrupamento da proposta.');
   for(const id of group.itemIds){if(!itemIds.has(id)||seen.has(id))fail('Cada procedimento aparece em um único agrupamento da proposta.');seen.add(id);}
   return {id:group.id,name:group.name.trim(),description:group.description||'',itemIds:[...group.itemIds]};
  });
 }
 if(d.presentation!==undefined){
  const p=d.presentation;
  if(!p||typeof p!=='object'||Array.isArray(p))fail('Confira a personalização da proposta.');
  for(const [key,max] of [['commercialTitle',240],['description',4000],['objectives',4000],['closingMessage',4000],['model',240]])if(p[key]!==undefined&&p[key]!==null&&!text(p[key],max))fail('Confira a personalização da proposta.');
  if(p.hideMl!==undefined&&typeof p.hideMl!=='boolean')fail('Confira a exibição dos detalhes técnicos na proposta.');
  out.presentation={...(p.commercialTitle?{commercialTitle:p.commercialTitle}:{}),...(p.description?{description:p.description}:{}),...(p.objectives?{objectives:p.objectives}:{}),...(p.closingMessage?{closingMessage:p.closingMessage}:{}),...(p.model?{model:p.model}:{}),hideMl:p.hideMl!==false};
 }
 if(d.discountValidUntil!==undefined&&d.discountValidUntil!==null){if(!validDay(d.discountValidUntil))fail('Confira a data de validade do desconto.');out.discountValidUntil=d.discountValidUntil;}
 if(d.partialClause!==undefined){if(!text(d.partialClause,8000))fail('Confira a cláusula de contratação parcial.');out.partialClause=d.partialClause;}
 if(d.partialMotive!==undefined){if(!text(d.partialMotive,1000))fail('Confira o motivo informado pela paciente.');out.partialMotive=d.partialMotive;}
 if(d.sentOn!==undefined&&d.sentOn!==null){if(!validDay(d.sentOn)||d.sentOn>today)fail('Confira a data de envio da proposta.');out.sentOn=d.sentOn;}
 if(d.sentChannel!==undefined&&d.sentChannel!==null){if(!['whatsapp','pdf','impresso'].includes(d.sentChannel))fail('Confira o canal de envio da proposta.');out.sentChannel=d.sentChannel;}
 if(d.creditsUsed!==undefined){
  if(!Array.isArray(d.creditsUsed)||d.creditsUsed.length>20)fail('Confira os créditos utilizados nesta proposta.');
  out.creditsUsed=d.creditsUsed.map(credit=>{if(!credit||!uuid(credit.creditId)||typeof credit.amount!=='number'||!Number.isFinite(credit.amount)||credit.amount<=0||chartMoneyCents(credit.amount)/100!==credit.amount)fail('Confira os créditos utilizados nesta proposta.');return {creditId:credit.creditId,amount:credit.amount};});
 }
 return out;
}

/** A proposal records an intention. It never posts a sale, cash or attendance. */
export function validateProposal(value,{today=clinicToday(),legacy=false}={}){
 const d=structuredClone(value);
 if(!text(d.title,240)||!d.title.trim()||d.notes!==undefined&&!text(d.notes)||d.scheduledOn&&!validDay(d.scheduledOn))fail('Confira o título, a data prevista e as observações do orçamento.');
 if(legacy){if(d.status!==undefined&&!['presented','approved','contracted','cancelled'].includes(d.status))fail('Confira a situação do orçamento anterior.');if(!validDay(d.presentedOn)||d.presentedOn>today)fail('Informe a data real de apresentação do orçamento.');}
 else if(!['draft','presented','approved','contracted','cancelled'].includes(d.status||'draft')||d.presentedOn&&!validDay(d.presentedOn)||d.presentedOn>today||['presented','approved','contracted'].includes(d.status)&&!d.presentedOn)fail('Informe a situação e a data real de apresentação do orçamento.');
 const items=validateOfferItems(d.items,{prices:true,requireItems:true}),totals=offerTotals({...d,items});
 for(const item of items){if(item.scheduledOn&&!validDay(item.scheduledOn)||item.status!==undefined&&!['pending','performed'].includes(item.status))fail('Confira a situação e a data prevista dos itens do orçamento.');item.status=item.status||'pending';}
 for(const item of items){
  if(item.unit!==undefined&&(!text(item.unit,40)||!item.unit.trim()))fail('Informe a unidade de medida de cada procedimento (mL, sessões, aplicações, frascos ou unidades).');
  if(item.region!==undefined&&!text(item.region,240))fail('Confira a região anatômica de cada procedimento.');
  if(item.priority!==undefined&&!['alta','média','baixa'].includes(item.priority))fail('Confira a prioridade clínica de cada procedimento.');
  if(item.planItemId!==undefined&&!uuid(item.planItemId))fail('Confira o vínculo do item com o planejamento.');
 }
 const extras=validateProposalExtras(d,items,{today});
 const base={title:d.title,presentedOn:d.presentedOn||null,notes:d.notes||'',items,...(legacy&&d.status!==undefined?{status:d.status}:{})};
 const modern=!legacy||['discountType','discountValue','discount','paymentMethod','installments','downPayment','scheduledOn','status'].some(key=>Object.hasOwn(d,key));
 if(!modern)return {...base,...extras};
 const downPayment=d.downPayment??0,installments=d.installments??1,paymentMethod=d.paymentMethod??'',feePassThrough=d.feePassThrough===true;if(d.feePassThrough!==undefined&&typeof d.feePassThrough!=='boolean')fail('Confira o repasse de taxas da proposta.');
 if(typeof downPayment!=='number'||!Number.isFinite(downPayment)||downPayment<0||chartMoneyCents(downPayment)>chartMoneyCents(totals.total)||!Number.isInteger(installments)||installments<1||installments>120||!text(paymentMethod,240))fail('Confira a entrada, as parcelas e a forma de pagamento prevista.');
 const remaining=chartMoneyCents(totals.total)-chartMoneyCents(downPayment),part=Math.floor(remaining/installments),residual=remaining%installments,installmentAmounts=Array.from({length:installments},(_,index)=>(part+(index<residual?1:0))/100);
 return {...base,...extras,...(!legacy?{mode:'proposal',status:d.status||'draft'}:{}),scheduledOn:d.scheduledOn||null,subtotal:totals.subtotal,discountType:totals.discountType,discountValue:totals.discountValue,discount:totals.discount,total:totals.total,paymentMethod,feePassThrough,installments,downPayment:chartMoneyCents(downPayment)/100,installmentAmount:installmentAmounts[0],installmentAmounts};
}

export function isRemovedBudget(entry){return entry?.kind==='budget'&&entry.archived===true;}
export function isRemovedBudgetEvent(event,ids){return Boolean(event?.kind?.startsWith('chart:')&&[event.payload?.before?.id,event.payload?.after?.id].some(id=>ids.has(id)));}
export const isProposal=entry=>entry?.kind==='budget'||entry?.kind==='planning'&&entry.data?.mode==='procedure-plan';
export function proposalQuote(entry,itemId){
 if(!isProposal(entry)||entry.archived||entry.data.status==='cancelled')fail('Orçamento não disponível para contratação.',409);
 const item=entry.data.items?.find(row=>row.id===itemId);
 if(!item||item.contractId||item.procedureId||['performed','completed','cancelled'].includes(item.status))fail('Este item já foi contratado, realizado ou removido. Atualize a ficha.',409);
 const totals=offerTotals(entry.data),line=totals.lines.find(row=>row.id===itemId);
 return {item,quotedAmount:line.total,source:{entryId:entry.id,itemId,quotedAmount:line.total,...(item.catalogId?{catalogId:item.catalogId}:{})}};
}

/** Links are written by the atomic contract/fulfillment operations only. */
export function assertProposalEdit(previous,next){
 if(!previous)return;
 for(const item of next.items||[]){const old=previous.items?.find(row=>row.id===item.id);for(const key of ['contractId','procedureId'])if((item[key]||null)!==(old?.[key]||null))fail('Preserve os vínculos dos itens; use a opção Contratar ou registrar realização.');if(item.status==='performed'&&old?.status!=='performed')fail('Registre a realização pelo atendimento; salvar o orçamento não realiza um procedimento.');}
 for(const old of previous.items||[])if((old.contractId||old.procedureId)&&!next.items?.some(item=>item.id===old.id))fail('Preserve os itens já contratados ou realizados.');
 if((previous.items||[]).some(item=>item.contractId||item.procedureId||['performed','completed'].includes(item.status))){
  const financialItems=items=>(items||[]).map(({notes,scheduledOn,...item})=>item);
  const terms=d=>({paymentMethod:d.paymentMethod||'',feePassThrough:d.feePassThrough===true,installments:d.installments??1,downPayment:d.downPayment??0});
  if(!same(financialItems(previous.items),financialItems(next.items))||!same(offerTotals(previous),offerTotals(next))||!same(terms(previous),terms(next)))fail('Os valores deste orçamento já foram contratados. Crie outro orçamento para novos itens.');
 }
}

export function validateProposalSource(value){
 if(!value||!uuid(value.entryId)||!uuid(value.itemId)||typeof value.quotedAmount!=='number'||!Number.isFinite(value.quotedAmount)||value.quotedAmount<0||value.quotedAmount>99999999999||value.catalogId!==undefined&&!text(value.catalogId,240))fail('Confira o vínculo da contratação com seu orçamento.');
 return {entryId:value.entryId,itemId:value.itemId,quotedAmount:chartMoneyCents(value.quotedAmount)/100,...(value.catalogId?{catalogId:value.catalogId}:{})};
}

export function assertProposalContract(quote,data){
 const item=quote.item,metadata=data.chartData;
 if(data.procedureKey!==item.procedureKey||Number(metadata.quantity??1)!==item.quantity)fail('Mantenha o procedimento e a quantidade do orçamento. Para outros itens, crie outro orçamento.');
 const original=pricingForQuantity(item,quote.quotedAmount);
 if(original){const actual=metadata.pricing,keys=['catalogId','name','listPrice','sessions','isCombo','source','quotedAt','catalogType','clubKind','procedureKey'];if(!actual||keys.some(key=>!same(actual[key],original[key])))fail('Preserve o catálogo, as sessões e o preço de tabela original deste orçamento. O valor combinado pode ser negociado.');}
}

/** Validate the selected items against the saved quote, not browser prices. */
export function proposalGroup(entry,ids){
 if(!Array.isArray(ids)||ids.length<2||ids.length>40||new Set(ids).size!==ids.length)throw Object.assign(Error('Selecione de 2 a 40 procedimentos diferentes.'),{status:400});
 const quotes=ids.map(id=>proposalQuote(entry,id));
 const items=quotes.map(({item,quotedAmount})=>{
  if((item.catalogType||item.pricing?.catalogType)==='annual-club')throw Object.assign(Error('Aprove clubes anuais separadamente para preservar a recorrência.'),{status:400});
  const quantity=item.quantity*(item.pricing?.sessions||1);
  if(!Number.isInteger(quantity)||quantity<1||quantity>1000)throw Object.assign(Error('Confira a quantidade de sessões do procedimento.'),{status:400});
  const isPackage=(item.catalogType||item.pricing?.catalogType)==='combo'||item.pricing?.isCombo===true;
  return {id:item.id,name:item.name,quantity,quotedAmount,procedureKey:item.procedureKey,isPackage,...(item.catalogId?{catalogId:item.catalogId}:{})};
 });
 return {items,amount:items.reduce((total,item)=>total+Math.round(item.quotedAmount*100),0)/100,source:quotes[0].source};
}
