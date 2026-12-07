import {validDay} from './workflow.js';
import {clinicToday} from './suggestions.js';
import {offerTotals,validateOfferItems,chartMoneyCents,pricingForQuantity} from './offer-pricing.js';

const fail=(message,status=400)=>{const error=new Error(message);error.status=status;throw error;};
const text=(value,max=8000)=>typeof value==='string'&&value.length<=max;
const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
const same=(left,right)=>JSON.stringify(stable(left))===JSON.stringify(stable(right));

/** A proposal records an intention. It never posts a sale, cash or attendance. */
export function validateProposal(value,{today=clinicToday(),legacy=false}={}){
 const d=structuredClone(value);
 if(!text(d.title,240)||!d.title.trim()||d.notes!==undefined&&!text(d.notes)||d.scheduledOn&&!validDay(d.scheduledOn))fail('Confira o título, a data prevista e as observações do orçamento.');
 if(legacy){if(d.status!==undefined&&!['presented','approved','cancelled'].includes(d.status))fail('Confira a situação do orçamento anterior.');if(!validDay(d.presentedOn)||d.presentedOn>today)fail('Informe a data real de apresentação do orçamento.');}
 else if(!['draft','presented','approved','cancelled'].includes(d.status||'draft')||d.presentedOn&&!validDay(d.presentedOn)||d.presentedOn>today||['presented','approved'].includes(d.status)&&!d.presentedOn)fail('Informe a situação e a data real de apresentação do orçamento.');
 const items=validateOfferItems(d.items,{prices:true,requireItems:true}),totals=offerTotals({...d,items});
 for(const item of items){if(item.scheduledOn&&!validDay(item.scheduledOn)||item.status!==undefined&&!['pending','performed'].includes(item.status))fail('Confira a situação e a data prevista dos itens do orçamento.');item.status=item.status||'pending';}
 const base={title:d.title,presentedOn:d.presentedOn||null,notes:d.notes||'',items,...(legacy&&d.status!==undefined?{status:d.status}:{})};
 const modern=!legacy||['discountType','discountValue','discount','paymentMethod','installments','downPayment','scheduledOn','status'].some(key=>Object.hasOwn(d,key));
 if(!modern)return base;
 const downPayment=d.downPayment??0,installments=d.installments??1,paymentMethod=d.paymentMethod??'';
 if(typeof downPayment!=='number'||!Number.isFinite(downPayment)||downPayment<0||chartMoneyCents(downPayment)>chartMoneyCents(totals.total)||!Number.isInteger(installments)||installments<1||installments>120||!text(paymentMethod,240))fail('Confira a entrada, as parcelas e a forma de pagamento prevista.');
 const remaining=chartMoneyCents(totals.total)-chartMoneyCents(downPayment),part=Math.floor(remaining/installments),residual=remaining%installments,installmentAmounts=Array.from({length:installments},(_,index)=>(part+(index<residual?1:0))/100);
 return {...base,...(!legacy?{mode:'proposal',status:d.status||'draft'}:{}),scheduledOn:d.scheduledOn||null,subtotal:totals.subtotal,discountType:totals.discountType,discountValue:totals.discountValue,discount:totals.discount,total:totals.total,paymentMethod,installments,downPayment:chartMoneyCents(downPayment)/100,installmentAmount:installmentAmounts[0],installmentAmounts};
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
  const terms=d=>({paymentMethod:d.paymentMethod||'',installments:d.installments??1,downPayment:d.downPayment??0});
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
  return {id:item.id,name:item.name,quantity,quotedAmount,procedureKey:item.procedureKey,...(item.catalogId?{catalogId:item.catalogId}:{})};
 });
 return {items,amount:items.reduce((total,item)=>total+Math.round(item.quotedAmount*100),0)/100,source:quotes[0].source};
}
