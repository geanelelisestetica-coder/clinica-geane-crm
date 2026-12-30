import {PROCEDURE_CATALOG} from './relationship-engine.js';
import {calculateFinanceInstallment,validFinanceDay} from './finance-engine.js';
import {offerTotals} from './offer-pricing.js';

const copy=value=>JSON.parse(JSON.stringify(value));
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const fold=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
function sumExact(values){
 const parts=values.filter(finite).map(value=>{const [base,e='0']=String(value).toLowerCase().split('e'),[whole,fraction='']=base.split('.');let units=BigInt(whole+fraction),scale=fraction.length-Number(e);if(scale<0){units*=10n**BigInt(-scale);scale=0;}return {units,scale};});
 if(!parts.length)return 0;const scale=Math.max(...parts.map(part=>part.scale)),total=parts.reduce((n,part)=>n+part.units*10n**BigInt(scale-part.scale),0n),negative=total<0n,digits=String(negative?-total:total).padStart(scale+1,'0');return Number((negative?'-':'')+(scale?digits.slice(0,-scale)+'.'+digits.slice(-scale):digits));
}

/** Identity comes only from an explicit UUID link, never a similar name. */
export function financialPatients(people=[],records=[]){
 return people.filter(person=>!person.merged_into).map(person=>{
  const own=records.filter(record=>record.person_id===person.id&&!record.merged_into),active=own.filter(record=>!record.archived),primary=active.find(record=>record.id===person.primary_record_id)||active[0]||own.find(record=>record.id===person.primary_record_id)||own[0];
  return {id:person.id,name:primary?.cells?.[1]??person.name??person.full_name??person.identity_name??'Paciente',phone:primary?.cells?.[2]??person.phone??person.identity_phone??'',archived:own.length?active.length===0:Boolean(person.archived)};
 }).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR',{sensitivity:'base'})||a.id.localeCompare(b.id));
}

export function procedureFinanceValues(procedure,patient){
 return {sale:procedure.amount===null||procedure.amount===undefined?null:Number(procedure.amount),patient:patient?.name??'',procedure:PROCEDURE_CATALOG.find(item=>item.id===procedure.procedure_key)?.label??procedure.procedure_name??procedure.procedure_key??'',personId:procedure.person_id,crmProcedureId:procedure.id};
}

/** Project current CRM identity/commercial values without updating saved rows. */
export function projectFinancialItems(items=[],{patients=[],procedures=[],contracts=[],contextEntries=[]}={}){
 const patientMap=new Map(patients.map(patient=>[patient.id,patient])),procedureMap=new Map(procedures.map(procedure=>[procedure.id,procedure])),contractMap=new Map(contracts.map(contract=>[contract.id,contract])),contextMap=new Map(contextEntries.map(entry=>[entry.id,entry])),itemMap=new Map(items.map(item=>[item.id,item]));
 const metadataByProcedure=new Map(contextEntries.filter(entry=>entry.kind==='procedure-detail'&&!entry.archived&&entry.data?.procedureId).map(entry=>[entry.data.procedureId,entry]));
 const procedureName=(procedure,fallback)=>{
  const detail=metadataByProcedure.get(procedure.id);
  if(!detail||detail.person_id!==procedure.person_id)return fallback;
  const data=detail.data;
  if(data.protocol?.type==='annual-club')return data.groupName||data.name||fallback;
  return data.catalogId||data.pricing?.catalogId?data.name||data.pricing?.name||fallback:fallback;
 };
 const canonicalLinks=item=>{
  const d=item.data||{},personId=d.personId,context=d.context,source=contextMap.get(context?.id),sameOwner=row=>row&&row.person_id===personId;
  const contractLink=id=>sameOwner(contractMap.get(id))?{chartContractId:id}:{};
  const procedureLink=id=>{const procedure=procedureMap.get(id);if(!sameOwner(procedure))return {};const metadata=metadataByProcedure.get(id),contract=metadata?.person_id===personId?contractMap.get(metadata.data?.contractId):null;return sameOwner(contract)&&contract.data?.procedureId===id?{chartContractId:contract.id}:{chartProcedureId:id};};
  if(d.chartContractId)return contractLink(d.chartContractId);
  if(d.chartProcedureId)return procedureLink(d.chartProcedureId);
  if(context?.type==='procedure')return procedureLink(context.id);
  if(['club','contract'].includes(context?.type)&&sameOwner(contractMap.get(context.id)))return contractLink(context.id);
  if(context?.type==='club'&&sameOwner(source)&&source.kind==='procedure-detail'){
   const procedure=procedureMap.get(source.data?.procedureId);if(!sameOwner(procedure))return {};
   if(source.data?.contractId){const contract=contractMap.get(source.data.contractId);return sameOwner(contract)&&contract.data?.procedureId===procedure.id?{chartContractId:contract.id}:{};}
   return {chartProcedureId:procedure.id};
  }
  return {};
 };
 const canonical=new Map(items.map(item=>[item.id,canonicalLinks(item)]));
 const cardLedgers=new Map();
 for(const root of items){
  const ledger=itemMap.get(root.data?.cardSettlementLedgerId);
  // Compra no cartão aprovada nem sempre tem calendar da operadora
  // gravado: sem calendar, o vínculo recíproco root <-> ledger, da
  // mesma paciente, com receiptPlan monthly/advance já identifica o
  // parcelamento como repasse da operadora, não dívida da paciente.
  // Forecast, duplicado e pagamento excluído nunca viram repasse.
  const plan=root.data?.receiptPlan;
  const approvedCard=Boolean(plan?.calendar)||['monthly','advance'].includes(plan?.mode);
  if(root.kind==='revenue'&&!root.archived&&approvedCard&&!root.data?.receiptForecastLedgerId&&!root.data?.duplicateOf&&!root.data?.paymentReversal&&root.data?.personId&&ledger?.kind==='installment'&&!ledger.archived&&ledger.data?.cardSettlementRootId===root.id&&root.data.personId===ledger.data?.personId){
   cardLedgers.set(ledger.id,{id:root.id,version:root.version,data:root.data});
  }
 }
 return items.map(original=>{
  const item=copy(original),d={...(item.data||{}),...canonical.get(item.id)},procedure=item.kind==='revenue'?procedureMap.get(d.crmProcedureId||item.id):null;
  const installmentId=d.installmentId||null,installment=installmentId?itemMap.get(installmentId):null;
  const parentLinks=installment?{...installment.data,...canonical.get(installment.id)}:{};
  if(parentLinks.chartProcedureId&&!d.chartProcedureId)d.chartProcedureId=parentLinks.chartProcedureId;
  if(parentLinks.chartContractId&&!d.chartContractId)d.chartContractId=parentLinks.chartContractId;
  const contract=contractMap.get(d.chartContractId);
  const supplementary=d.chartProcedureId?procedureMap.get(d.chartProcedureId):null;
  const personId=procedure?.person_id||supplementary?.person_id||contract?.person_id||(installment?(installment.data?.personId||null):(d.personId||null)),patient=patientMap.get(personId);
  const integration={type:procedure||d.crmProcedureId?'crm-procedure':d.chartProcedureId?'crm-procedure-receipt':installmentId?'installment-receipt':personId?'patient':null,personId,crmProcedureId:procedure?.id||d.crmProcedureId||null,...(d.chartProcedureId?{chartProcedureId:d.chartProcedureId}:{}),installmentId,lockedFields:[],archiveLocked:false};
  if(procedure){
   Object.assign(d,procedureFinanceValues(procedure,patient||{name:d.patient}));integration.lockedFields=['patient','procedure','sale'];integration.procedureStatus=procedure.status;
   d.procedure=procedureName(procedure,d.procedure);
   integration.archiveLocked=procedure.status!=='cancelled'||Object.keys(d.receiptPlan?.confirmations||{}).length>0;
  }else if(patient)d.patient=patient.name;
  if(d.chartContractId){const primary=item.kind==='revenue'&&item.id===d.chartContractId;integration.type=primary?'crm-contract':'crm-contract-receipt';integration.chartContractId=d.chartContractId;integration.lockedFields=['patient','procedure','sale','quoted'];integration.archiveLocked=true;if(personId)d.personId=personId;if(contract){if(item.kind==='revenue')Object.assign(d,{sale:primary?contract.data?.amount??d.sale:0,quoted:0,procedure:contract.data?.title||d.procedure});}else if(item.kind==='revenue'&&!primary){d.sale=0;d.quoted=0;}}
  if(d.chartPaymentSplit)integration.lockedFields.push('gross');
  if(d.chartProcedureId){
   d.sale=0;d.quoted=0;if(personId)d.personId=personId;
   if(supplementary)d.procedure=procedureName(supplementary,procedureFinanceValues(supplementary,patient||{name:d.patient}).procedure);
   integration.lockedFields=['patient','procedure','sale','quoted','gross'];integration.procedureStatus=supplementary?.status;
   integration.archiveLocked=!supplementary||supplementary.status!=='cancelled'||Object.keys(d.receiptPlan?.confirmations||{}).length>0;
   if(!supplementary)integration.issue='procedure-not-found';
  }
  if(installmentId){
   // This is collection of an existing debt, not a second sale. The original
   // transaction JSON remains intact for recovery/history and audit exports.
   d.sale=0;d.quoted=0;integration.lockedFields=['gross','sale','patient'];integration.archiveLocked=true;
   if(personId)d.personId=personId;else if(installment)delete d.personId;
   if(patient)d.patient=patient.name;else if(installment?.data?.patient!==undefined)d.patient=installment.data.patient;
  }
  if(d.crmProcedureId&&!procedure){integration.archiveLocked=true;integration.issue='procedure-not-found';}
  const delivered=contract?.data?.procedureId?procedureMap.get(contract.data.procedureId):null;
  const cardSettlement=cardLedgers.get(item.id);
  if(cardSettlement){item.cardSettlement=cardSettlement;d.saleDate=cardSettlement.data.date;integration.archiveLocked=true;}
  if(d.cardSettlementLedgerId)integration.archiveLocked=true;
  const contractCancelled=contract?.data?.status==='cancelled';
  const cancelled=!cardSettlement&&(contractCancelled||[procedure,supplementary,delivered].some(link=>link?.status==='cancelled'));
  if(cancelled){
   const plan=d.receiptPlan;
   const preserveBankSettlements=contractCancelled&&item.kind==='revenue'&&Number(d.gross)>0&&
    (['monthly','advance'].includes(plan?.mode)||plan?.mode==='recurring'&&plan.calendar?.some(charge=>charge.chargeStatus==='approved'));
   if(contractCancelled)integration.contractCancelled=true;
   if(!preserveBankSettlements)integration.procedureCancelled=true;
   if(item.kind==='installment')item.archived=true;
   if(item.kind==='revenue'){
    const received=!d.paymentReversal&&(d.receiptPlan
     ?Object.keys(d.receiptPlan.confirmations||{}).length>0
     :fold(d.status)==='recebido');
    d.sale=0;
    d.quoted=0;
    if(!preserveBankSettlements){
     if(d.receiptPlan||!received)d.status='Cancelado';
     if(!received)item.archived=true;
    }
   }
  }
  if(d.receiptForecastLedgerId)integration.receiptForecastLedgerId=d.receiptForecastLedgerId;
  if(d.duplicateOf){integration.archiveLocked=true;integration.duplicateOf=d.duplicateOf;}
  if(d.context){
   const current=contextMap.get(d.context.id),linked=current&&current.person_id===personId&&!current.archived?current.data:null;
   const linkedLabel=linked?.title||(d.context.type==='club'&&(linked?.groupName||linked?.name));
   item.contextDisplay={...d.context,label:linkedLabel||d.contextLabel||d.contextSnapshot?.label||d.description||'',pending:false};
  }else if(item.kind==='installment')item.contextDisplay={label:'Vincular oferta',pending:true};
  if(personId&&!patient)integration.issue='patient-not-found';
  item.data=d;item.integration=integration;return item;
 });
}

/** Counts describe explicit links only; displayed patient text never establishes identity. */
export function installmentPatientLinks(items=[]){
 const ledgers=items.filter(item=>item.kind==='installment'&&!item.archived),linked=ledgers.filter(item=>Boolean(item.integration?.personId||item.data?.personId)&&item.integration?.issue!=='patient-not-found');
 return {total:ledgers.length,linked:linked.length,unlinked:ledgers.length-linked.length};
}

/** Read-only commercial projection. A quote never becomes a financial item.
 * Only explicit item/contract/procedure IDs can identify a converted quote.
 */
export function financeCommercialRows(items=[],{entries=[],contracts=[],quotes=[],patients=[],procedures=[],contextEntries=[],deletedBudgetLinks=[],today}={}){
 const inactive=value=>['cancelled','cancelado','cancelada','estornado','superseded'].includes(fold(value));
 const revenues=items.filter(row=>row.kind==='revenue'&&!row.archived&&!row.data?.duplicateOf&&!inactive(row.data?.status));
 const patientMap=new Map(patients.map(row=>[row.id,row.name])),contractMap=new Map(contracts.filter(row=>!row.kind||row.kind==='contract').map(row=>[row.id,row])),procedureMap=new Map(procedures.map(row=>[row.id,row])),represented=new Set(),rows=[];
 const owner=row=>row.integration?.personId||row.data?.personId;
 const procedureLinks=new Map(),coveredContracts=new Set(),coveredProcedures=new Set();
 for(const link of deletedBudgetLinks){for(const id of link.contractIds||[])if(contractMap.get(id)?.person_id===link.person_id)coveredContracts.add(id);for(const id of link.procedureIds||[])if(procedureMap.get(id)?.person_id===link.person_id)coveredProcedures.add(id);}
 // Suppression includes withdrawn sources: a cancelled simulation must not return
 // as an inferred quote merely because its linked historical procedure remains.
 for(const entry of entries){if(!(entry.kind==='budget'||entry.kind==='planning'&&entry.data?.mode==='procedure-plan'))continue;for(const item of entry.data?.items||[]){
  if(item.contractId&&contractMap.get(item.contractId)?.person_id===entry.person_id)coveredContracts.add(item.contractId);
  if(item.procedureId&&procedureMap.get(item.procedureId)?.person_id===entry.person_id)coveredProcedures.add(item.procedureId);
 }}
 for(const contract of contractMap.values()){
  if(contract.data?.proposalSource)coveredContracts.add(contract.id);
  if(contract.data?.procedureId&&procedureMap.get(contract.data.procedureId)?.person_id===contract.person_id)procedureLinks.set(contract.data.procedureId,contract.id);
 }
 for(const entry of contextEntries){const d=entry.data||{},contractId=d.contractId||(d.contractSession?.targetType==='contract'?d.contractSession.targetId:null);if(entry.kind==='procedure-detail'&&!entry.archived&&procedureMap.get(d.procedureId)?.person_id===entry.person_id&&contractMap.get(contractId)?.person_id===entry.person_id)procedureLinks.set(d.procedureId,contractId);}
 const linkedRevenue=(row,personId,{contractId,procedureId}={})=>owner(row)===personId&&(contractId?row.data?.chartContractId===contractId||row.id===contractId:procedureId&&(row.data?.crmProcedureId===procedureId||row.data?.chartProcedureId===procedureId||row.id===procedureId));
 const saleProjection=(id,amount)=>({id,data:{sale:amount==null?null:Number(amount)}});
 const add=(id,source,personId,date,title,quoted,sales=[])=>{
  if(!validFinanceDay(date)||source!=='finance'&&today&&date>today||!finite(quoted)||quoted<=0)return;
  for(const sale of sales)represented.add(sale.id);
  rows.push({id,source,personId:personId||null,patient:patientMap.get(personId)||sales[0]?.data.patient||'Paciente não vinculada',date,title,quoted,financeIds:sales.filter(sale=>revenues.includes(sale)).map(sale=>sale.id),sale:sumExact(sales.map(row=>row.data.sale).filter(value=>finite(value)&&value>0))});
 };
 // Geane 30/12: vários orçamentos do mesmo planejamento são opções do
 // mesmo plano e não somam. No orçado entra só o mais recente de cada
 // planejamento; venda já fechada de orçamento anterior continua contando.
 const budgetGroups=new Map(),budgetWinner=new Map();
 for(const entry of entries){
  const d=entry.data||{};
  if(entry.kind!=='budget'||!d.planId||entry.archived||inactive(d.status)||d.status==='draft'||d.mode==='proposal'&&!['presented','approved'].includes(d.status)||!validFinanceDay(d.presentedOn))continue;
  const key=entry.person_id+'|'+d.planId,group=budgetGroups.get(key)||[];
  group.push(entry);budgetGroups.set(key,group);
  const when=row=>String(row.created_at||row.data?.presentedOn||'');
  if(!budgetWinner.get(key)||when(entry)>=when(budgetWinner.get(key)))budgetWinner.set(key,entry);
 }
 const supersededBudgets=new Set(),groupByWinner=new Map();
 for(const [key,group] of budgetGroups){const winner=budgetWinner.get(key);groupByWinner.set(winner.id,group);for(const entry of group)if(entry.id!==winner.id)supersededBudgets.add(entry.id);}
 for(const entry of entries){
  const d=entry.data||{};
  if(supersededBudgets.has(entry.id))continue;
  if(entry.archived||!(entry.kind==='budget'||entry.kind==='planning'&&d.mode==='procedure-plan')||inactive(d.status)||d.status==='draft'||d.mode==='proposal'&&!['presented','approved'].includes(d.status)||!validFinanceDay(d.presentedOn))continue;
  const groupEntries=groupByWinner.get(entry.id)||[entry];
  const groupItems=groupEntries.flatMap(ownerEntry=>(ownerEntry.data?.items||[]).map(item=>({item,ownerEntry})));
  let quoted;try{quoted=offerTotals(d).total;}catch{continue;}
  const sales=revenues.filter(row=>{
   const r=row.data||{};if((row.integration?.personId||r.personId)!==entry.person_id)return false;
   return groupItems.some(({item,ownerEntry})=>{
    const contract=contractMap.get(item.contractId),source=contract?.data?.proposalSource;
    const contracted=contract&&!contract.archived&&!inactive(contract.data?.status)&&contract.person_id===entry.person_id&&source?.entryId===ownerEntry.id&&(source.itemId===item.id||contract.data.proposalItems?.some(groupItem=>groupItem.id===item.id));
    return contracted&&row.id===contract.id&&r.chartContractId===contract.id||item.procedureId&&(r.crmProcedureId||row.id)===item.procedureId;
   });
  });
  // A recorded contract/procedure is a conversion even before any cash entry exists.
  for(const {item,ownerEntry} of groupItems){const contract=contractMap.get(item.contractId),source=contract?.data?.proposalSource,procedure=procedureMap.get(item.procedureId);
   if(contract&&!contract.archived&&!inactive(contract.data?.status)&&contract.person_id===entry.person_id&&source?.entryId===ownerEntry.id&&(source.itemId===item.id||contract.data.proposalItems?.some(groupItem=>groupItem.id===item.id))&&!sales.some(row=>row.id===contract.id))sales.push(saleProjection(contract.id,contract.data.amount));
   else if(!item.contractId&&procedure&&!inactive(procedure.status)&&procedure.person_id===entry.person_id&&!sales.some(row=>(row.data?.crmProcedureId||row.id)===procedure.id))sales.push(saleProjection(procedure.id,procedure.amount));
  }
  add(entry.id,'chart',entry.person_id,d.presentedOn,d.title||'Orçamento',quoted,sales);
  const added=rows.at(-1);if(added?.id===entry.id){
   const active=(d.items||[]).filter(item=>!['cancelled','rejected'].includes(item.status));
   const pending=active.filter(item=>!item.procedureId&&!['performed','completed'].includes(item.status)&&!item.contractId);
   if(entry.kind==='budget'&&Number.isInteger(entry.version))added.budgetVersion=entry.version;
   added.budgetCount=groupEntries.length;added.openItemCount=pending.length;added.pendingItemNames=pending.map(item=>item.name||'Item sem nome');
   added.quoteStatus=pending.length?(pending.length===active.length?'open':'partial'):'closed';
  }
 }
 for(const quote of quotes){
  if(inactive(quote.status))continue;
  const value=quote.amount==null?null:Number(quote.amount);
  add(quote.id,'relationship',quote.person_id,quote.presented_on,quote.procedure_name||quote.procedure_key||'Orçamento',value);
  const added=rows.at(-1);if(added?.id===quote.id){if(quote.status==='closed')added.sale=value;added.quoteStatus=quote.status==='closed'?'closed':'open';}
 }
 for(const contract of contractMap.values()){
  const d=contract.data||{},sales=revenues.filter(row=>linkedRevenue(row,contract.person_id,{contractId:contract.id}));
  // All collections for the same transaction are represented, but never summed as new sales.
  for(const row of sales)represented.add(row.id);
  if(contract.archived||inactive(d.status)||coveredContracts.has(contract.id))continue;
  const explicit=sales.find(row=>row.id===contract.id&&finite(row.data.quoted)&&row.data.quoted>0),quoted=explicit?.data.quoted??(d.amount==null?null:Number(d.amount));
  add(contract.id,'contract',contract.person_id,d.contractedOn,d.title||'Contratação',quoted,[]);
  const added=rows.at(-1);if(added?.id===contract.id&&added.source==='contract')Object.assign(added,{sale:d.amount==null?0:Number(d.amount),financeIds:sales.map(row=>row.id),contractId:contract.id,inferred:!explicit,quoteStatus:'closed',openItemCount:0});
 }
 for(const procedure of procedures){
  const sales=revenues.filter(row=>linkedRevenue(row,procedure.person_id,{procedureId:procedure.id}));for(const row of sales)represented.add(row.id);
  if(inactive(procedure.status)||procedure.archived||coveredProcedures.has(procedure.id)||procedureLinks.has(procedure.id))continue;
  const explicit=sales.find(row=>(row.id===procedure.id||row.data?.crmProcedureId===procedure.id)&&finite(row.data.quoted)&&row.data.quoted>0),quoted=explicit?.data.quoted??(procedure.amount==null?null:Number(procedure.amount));
  add(procedure.id,'procedure',procedure.person_id,procedure.performed_on,procedureFinanceValues(procedure).procedure||'Procedimento',quoted,[]);
  const added=rows.at(-1);if(added?.id===procedure.id&&added.source==='procedure')Object.assign(added,{sale:procedure.amount==null?0:Number(procedure.amount),financeIds:sales.map(row=>row.id),procedureId:procedure.id,inferred:!explicit,quoteStatus:'closed',openItemCount:0});
 }
 for(const row of revenues){
  if(represented.has(row.id))continue;const d=row.data||{};
  if(d.installmentId||d.chartProcedureId||d.chartContractId||d.receiptForecastLedgerId)continue;
  const explicit=finite(d.quoted)&&d.quoted>0,quoted=explicit?d.quoted:d.sale;
  add(row.id,'finance',owner(row),d.date,d.procedure||'Orçamento',quoted,[row]);
  const added=rows.at(-1);if(added?.id===row.id&&added.source==='finance'){added.inferred=!explicit;added.quoteStatus=d.sale>0?'closed':'open';added.openItemCount=d.sale>0?0:1;}
 }
 return rows.sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
}

/** CRM commercial activity is visible separately from financial cash totals. */
export function crmFinancialSummary({quotes=[],procedures=[],year,month,today}={}){
 const key=`${year}-${String(month).padStart(2,'0')}`;
 const inPeriod=value=>typeof value==='string'&&value.slice(0,7)===key&&(!today||value.slice(0,10)<=today);
 const currentQuotes=quotes.filter(row=>inPeriod(row.presented_on)),closed=currentQuotes.filter(row=>row.status==='closed'),performed=procedures.filter(row=>row.status!=='cancelled'&&inPeriod(row.performed_on));
 const amounts=rows=>rows.map(row=>row.amount===null||row.amount===undefined?null:Number(row.amount)).filter(value=>finite(value)&&value>=0);
 return {quotesCount:currentQuotes.length,quotedAmount:sumExact(amounts(currentQuotes)),closedQuotesCount:closed.length,closedQuotesAmount:sumExact(closed.map(row=>Number(row.closedAmount??row.amount)).filter(value=>finite(value)&&value>=0)),proceduresCount:performed.length,procedureAmount:sumExact(amounts(performed))};
}

/** A patient view sums linked transactions only, never historical name guesses. */
export function patientFinancialState(state,personId){
 const linked=row=>row.data?.personId===personId||row.integration?.personId===personId;
 const items=[...(state.revenue||[]),...(state.archivedItems||[]).filter(row=>row.kind==='revenue')].filter(linked),active=items.filter(row=>!row.archived),ids=new Set(active.map(row=>row.id));
 const receipts=(state.receipts||[]).filter(row=>ids.has(row.rootId)),received=receipts.filter(row=>row.receivedOn),pending=receipts.filter(row=>!row.receivedOn),legacy=active.filter(row=>!row.data.receiptPlan&&!row.data.paymentReversal),legacyReceived=legacy.filter(row=>fold(row.data.status)==='recebido'),legacyPending=legacy.filter(row=>fold(row.data.status)==='a receber');
 const ledgerMap=new Map();for(const row of [...(state.installments||[]),...(state.archivedItems||[]).filter(row=>row.kind==='installment')].filter(linked)){const old=ledgerMap.get(row.id);if(!old||Number(row.version||0)>=Number(old.version||0))ledgerMap.set(row.id,row);}
 const installments=[...ledgerMap.values()].map(row=>{const computed=row.cardSettlement?row.computed:calculateFinanceInstallment(row.data||{},state.today);return {...row,...computed,computed};}),activeLedgers=installments.filter(row=>!row.archived&&!row.cardSettlement),known=key=>activeLedgers.filter(row=>finite(row[key])),unknown=key=>activeLedgers.filter(row=>!finite(row[key])).length;
 const installmentSummary={count:activeLedgers.length,total:sumExact(known('total').map(row=>row.total)),paid:sumExact(known('totalReceived').map(row=>row.totalReceived)),balance:sumExact(known('balance').map(row=>row.balance)),unknownTotalCount:unknown('total'),unknownPaidCount:unknown('totalReceived'),unknownBalanceCount:unknown('balance')};
 // Paciente quitou no cartão = só falta o banco repassar, não é saldo
 // aberto da paciente. Pix/dinheiro/boleto não pago continua aberto.
 // Recorrente só vira repasse depois da cobrança aprovada.
 const bankPendingReceipt=row=>row.cardSettlement||['advance','monthly'].includes(row.mode)||row.mode==='recurring'&&row.chargeStatus==='approved';
 const legacyBank=row=>{const label=fold([row.data.paymentMethod,row.data.paymentSnapshot?.methodName].join(' '));return row.data.paymentSnapshot?.type==='credit'||(/credito|credit|cartao|card/.test(label)&&!/debito|debit/.test(label));};
 const patientPending=sumExact([...pending.filter(row=>!bankPendingReceipt(row)).map(row=>row.net),...legacyPending.filter(row=>!legacyBank(row)).map(row=>row.net??row.gross)]);
 const bankPending=sumExact([...pending.filter(bankPendingReceipt).map(row=>row.net),...legacyPending.filter(legacyBank).map(row=>row.net??row.gross)]);
 return {items,receipts,installments,installmentSummary,summary:{sales:sumExact(active.map(row=>row.sale)),gross:sumExact(active.map(row=>row.gross)),netReceived:sumExact([...received.map(row=>row.net),...legacyReceived.map(row=>row.net)]),netPending:sumExact([...pending.map(row=>row.net),...legacyPending.map(row=>row.net??row.gross)]),patientPending,bankPending,feesReceived:sumExact([...received.map(row=>row.fee),...legacyReceived.map(row=>row.fee)]),receiptsReceived:received.length+legacyReceived.length,receiptsPending:pending.length+legacyPending.length},unlinkedHistoricalExcluded:true};
}
