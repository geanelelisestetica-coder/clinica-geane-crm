import {calculateFinanceInstallment,calculateFinanceReceipts,validFinanceDay} from './finance-engine.js';
import {clubRenewal} from './botox-club.js';
import {contractSettlementBreakdown} from './contract-settlements.js';
import {isRecurringReceipt,recurringPaidProgress} from './recurring-payments.js';

const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const fail=message=>{throw Object.assign(new Error(message),{status:400});};
const positive=value=>Number.isInteger(value)&&value>0&&value<=1000;
const money=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0?Math.round(value*100):null;
const gross=value=>money(value)??0;
// I3: conta parcelas inteiras em centavos, com tolerância de 1 centavo para
// frações vindas de importação histórica (ex.: R$ 289,99 por 2x R$ 145,00
// conta 2 parcelas, e não 1 por causa de 1,9999... em float).
const countWholeInstallments=(totalCents,monthlyCents)=>monthlyCents>0?Math.floor((totalCents+1)/monthlyCents):0;

/** I2: intervalo de liberação do clube por plano, parametrizado aqui.
 * Antes, o intervalo vinha de comparação direta com o preço no meio da
 * lógica (R$ 145 a cada 6, R$ 210 a cada 4): se o preço do clube mudasse,
 * a liberação mudava em silêncio para full-payment/unconfirmed. Para criar
 * ou mudar um plano do clube, edite esta tabela — não mude a lógica abaixo.
 * Limite conhecido: hoje o plano só é distinguível pelo valor mensal, pois
 * o parcelamento não guarda um identificador de plano; o ideal (a decidir
 * com a Geane) é guardar um planId no protocolo/parcelamento e apontar
 * para ele aqui. Valores atuais mantidos como padrão. */
export const CLUB_RELEASE_CONFIG={
 skin:{every:1},
 botox:[
  {monthlyValueCents:14500,every:6},
  {monthlyValueCents:21000,every:4},
 ],
};
const active=row=>!row.archived&&!['cancelled','superseded'].includes(row.status??row.data?.status);
const scopeKey=(type,id)=>`${type}:${id}`;

/** A session is one clinical visit. Applied volume never changes its count. */
export function validateContractSession(body,{today}={}){
 if(!['contract','ledger','procedure'].includes(body.targetType)||!uuid(body.targetId)||typeof body.itemId!=='string'||!body.itemId||body.itemId.length>100)fail('Escolha o contrato e o procedimento desta ficha.');
 if(!['record','link','edit'].includes(body.mode)||!Number.isInteger(body.controlVersion)||body.controlVersion<0||!Number.isInteger(body.targetVersion)||body.targetVersion<1)fail('Atualize a contratação antes de registrar a sessão.');
 if(['amount','receiptData','additionalReceipts','payment','recordUsage'].some(key=>Object.hasOwn(body,key)))fail('Uma sessão utiliza a contratação existente e não cria venda ou recebimento.');
 if(body.mode!=='record'&&!uuid(body.procedureId))fail('Escolha um atendimento desta paciente.');
 if(body.replaceHistorical!==undefined&&typeof body.replaceHistorical!=='boolean')fail('Confira se a sessão já está incluída no histórico sem data.');
 if(body.mode==='link')return {mode:body.mode,targetType:body.targetType,targetId:body.targetId,itemId:body.itemId,procedureId:body.procedureId,replaceHistorical:body.replaceHistorical===true,...(body.confirmOpenInstallment===true?{confirmOpenInstallment:true}:{})};
 if(!validFinanceDay(body.performedOn)||today&&body.performedOn>today||typeof body.notes!=='string'||!body.notes.trim()||body.notes.length>5000)fail('Informe a data real e a descrição do procedimento realizado.');
 if(!['botox','filler','biostimulator','cleansing','peeling','microneedling','hair','other'].includes(body.procedureKey))fail('Confira o tipo do procedimento realizado.');
 if(body.volumeMl!=null&&(typeof body.volumeMl!=='number'||!Number.isFinite(body.volumeMl)||body.volumeMl<=0||body.volumeMl>1000000))fail('Informe um volume aplicado válido em mL ou deixe o campo vazio.');
 for(const key of ['product','lot','executor'])if(body[key]!==undefined&&(typeof body[key]!=='string'||body[key].length>240))fail('Confira produto, lote e executor da sessão.');
 if(body.guidanceDelivered!==undefined&&(typeof body.guidanceDelivered!=='string'||body.guidanceDelivered.length>5000))fail('Confira as orientações entregues na sessão.');
 if(body.mode==='edit'&&(!Number.isInteger(body.procedureVersion)||body.procedureVersion<1||!Number.isInteger(body.metadataVersion)||body.metadataVersion<1||!Number.isInteger(body.linkVersion)||body.linkVersion<1))fail('Atualize o atendimento antes de corrigir a sessão.');
 if(body.status!==undefined&&!['active','cancelled'].includes(body.status)||body.mode==='record'&&body.status==='cancelled')fail('Confira a situação da sessão.');
 return {mode:body.mode,targetType:body.targetType,targetId:body.targetId,itemId:body.itemId,procedureKey:body.procedureKey,performedOn:body.performedOn,notes:body.notes.trim(),volumeMl:body.volumeMl??null,product:body.product?.trim()||'',lot:body.lot?.trim()||'',executor:body.executor?.trim()||'',guidanceDelivered:body.guidanceDelivered?.trim()||'',status:body.status||'active',replaceHistorical:body.replaceHistorical===true,...(body.confirmOpenInstallment===true?{confirmOpenInstallment:true}:{})};
}

export function validateContractControl(data){
 if(!['contract','ledger','procedure'].includes(data.targetType)||!uuid(data.targetId))fail('Escolha a contratação desta ficha.');
 const scope={targetType:data.targetType,targetId:data.targetId};
 if(data.mode==='contract-use'){
  if(!uuid(data.procedureId)||typeof data.itemId!=='string'||!data.itemId||data.itemId.length>100||!positive(data.quantity))fail('Confira o atendimento, o item contratado e a quantidade.');
  return {mode:data.mode,...scope,procedureId:data.procedureId,itemId:data.itemId,quantity:data.quantity,linked:data.linked!==false};
 }
 if(data.mode==='contract-history'){
  if(typeof data.itemId!=='string'||!data.itemId||data.itemId.length>100||data.quantity!==0&&!positive(data.quantity))fail('Confira o procedimento e a quantidade de utilizações anteriores.');
  return {mode:data.mode,...scope,itemId:data.itemId,quantity:data.quantity};
 }
 if(typeof data.historyReviewed!=='boolean')fail('Informe se o histórico de utilizações foi conferido.');
 return {mode:'contract-control',...scope,...sessionTerms(data),historyReviewed:data.historyReviewed};
}

function sessionTerms(data){
 if(!Array.isArray(data.items)||!data.items.length||data.items.length>40||new Set(data.items.map(item=>item?.id)).size!==data.items.length)fail('Informe os procedimentos contratados.');
 const items=data.items.map(item=>{
  if(!item||typeof item.id!=='string'||!item.id||item.id.length>100||typeof item.name!=='string'||!item.name.trim()||item.name.length>200||!positive(item.quantity))fail('Informe o nome e a quantidade contratada de cada procedimento.');
  return {id:item.id,name:item.name.trim(),quantity:item.quantity,...(typeof item.procedureKey==='string'&&item.procedureKey?{procedureKey:item.procedureKey}:{}),...(typeof item.isPackage==='boolean'?{isPackage:item.isPackage}:{})};
 });
 const release=data.release??'unconfirmed';
 if(!['unconfirmed','immediate','full-payment','installments'].includes(release)||release==='installments'&&!positive(data.every))fail('Confira a regra de liberação.');
 const startOn=data.startOn||null,endOn=data.endOn||null;
 if(startOn&&!validFinanceDay(startOn)||endOn&&!validFinanceDay(endOn)||startOn&&endOn&&endOn<startOn)fail('Confira o início e a vigência reais da contratação.');
 return {items,release,...(release==='installments'?{every:data.every}:{}),startOn,endOn};
}

export function validateContractTerms(terms){
 if(!terms||!['single','items','package','continuity','other'].includes(terms.type))fail('Escolha o tipo da contratação.');
 const {items,release,every,startOn,endOn}=sessionTerms(terms);
 if(terms.type==='single'&&(items.length!==1||items[0].quantity!==1))fail('Informe um procedimento para a contratação avulsa.');
 // Tipo "Outro" (13/12/2026): cobrança que não é procedimento — ex.:
 // mensalidade de curso dividido, acerto. Entra no financeiro como as
 // demais (parcelas, recebimentos, a receber), sem sessões, sem termo e
 // sem contar como procedimento nas métricas.
 if(terms.type==='other'&&(items.length!==1||items[0].quantity!==1))fail('Informe o nome da cobrança do tipo Outro (ex.: Curso dividido).');
 if(release==='unconfirmed'||terms.type==='continuity'&&(!startOn||!endOn))fail('Informe a vigência e a regra de liberação.');
 const method=typeof terms.paymentMethod==='string'?terms.paymentMethod.trim():'';
 if(!method||method.length>200)fail('Informe a forma de pagamento combinada.');
 if(terms.courtesy!==undefined&&typeof terms.courtesy!=='boolean')fail('Confira a marcação de cortesia.');
 const pass=terms.feePassThrough;let feePassThrough;if(pass!==undefined){if(!pass||typeof pass!=='object'||Array.isArray(pass))fail('Confira o repasse de taxas do cartão.');const fields=['baseAmount','patientTotal','fee','percent','fixed','perInstallment'];if(fields.some(key=>typeof pass[key]!=='number'||!Number.isFinite(pass[key])||pass[key]<0)||pass.baseAmount<=0||pass.patientTotal<pass.baseAmount||Math.round((pass.patientTotal-pass.baseAmount)*100)!==Math.round(pass.fee*100)||!Number.isInteger(pass.installments)||pass.installments<1||pass.installments>120)fail('Confira o repasse de taxas do cartão.');feePassThrough={baseAmount:pass.baseAmount,patientTotal:pass.patientTotal,fee:pass.fee,percent:pass.percent,fixed:pass.fixed,installments:pass.installments,methodName:String(pass.methodName||'').slice(0,200),perInstallment:pass.perInstallment};}
 return {type:terms.type,items,release:terms.type==='other'?'immediate':release,...(every&&terms.type!=='other'?{every}:{}),startOn:terms.type==='other'?null:startOn,endOn:terms.type==='other'?null:endOn,paymentMethod:method,...(terms.courtesy===true?{courtesy:true}:{}),...(feePassThrough?{feePassThrough}:{})};
}
export const isOtherContract=data=>data?.terms?.type==='other';

/** Geane's rule (2026-12-07): only operator-guaranteed card installments
 * release sessions on approval — "cartão parcelado sem antecipação" and
 * "com antecipação" (the operator pays upfront). Patient-paid forms
 * (boleto, Pix, cash, recurring card charges) only release after the money
 * is confirmed received / the deposit is confirmed. */
export function releaseFormOf(row){
 const data=row?.data||{};
 if(data.cardSettlementLedgerId)return 'card-installments';
 const mode=data.receiptPlan?.mode;
 if(mode==='monthly'||mode==='advance')return 'card-installments';
 if(mode==='recurring')return 'card-recurring';
 return 'patient';
}
const foldText=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export function classifyPaymentFormText(text){
 const value=foldText(text);
 if(!value)return null;
 if(/recorrent/.test(value))return 'card-recurring';
 if(/cart/.test(value)&&!/deb/.test(value))return 'card-installments';
 return 'patient';
}

function creditApproved(row){
 const data=row.data;
 return Boolean(data?.cardSettlementLedgerId)||releaseFormOf(row)==='card-installments'&&gross(data.gross)>0;
}

function bankReceipts(rows,today){
 const deposits=[];
 for(const row of rows){
  if(row.data.receiptForecastLedgerId)continue;
  if(row.data.receiptPlan){
   try{for(const receipt of calculateFinanceReceipts(row.data,today))deposits.push({...receipt,rootId:row.id});}catch{}
  }else if(String(row.data.status).toLowerCase()==='recebido'&&validFinanceDay(row.data.date)&&money(row.data.net)!==null){
   deposits.push({rootId:row.id,number:1,receivedOn:row.data.date,gross:row.data.gross,net:row.data.net});
  }
 }
 return deposits;
}

/** Only stored IDs establish ownership. The catalogue label helps identify a plan. */
export function buildContractControl({entries=[],installments=[],revenue=[],procedures=[],today}={}){
 const chart=entries.filter(active),roots=revenue.filter(row=>active(row)&&!row.data.paymentReversal&&!row.data.duplicateOf);
 const cancelledContracts=new Set(entries.filter(row=>row.kind==='contract'&&!active(row)).map(row=>row.id));
 const ledgers=installments.filter(row=>active(row)&&!cancelledContracts.has(row.data.chartContractId)&&!cancelledContracts.has(row.data.context?.id)&&(roots.some(root=>root.id===row.data.cardSettlementRootId&&root.data.cardSettlementLedgerId===row.id)||
  !procedures.some(proc=>proc.id===row.data.chartProcedureId&&!active(proc))));
 const visits=procedures.filter(active),details=chart.filter(row=>row.kind==='procedure-detail');
 const findDetail=id=>details.find(row=>row.data.procedureId===id)?.data;
 const overview=[],claimedLedgers=new Set(),claimedProcedures=new Set();
 function add(type,source,ledger,metadata,relatedIds=[]){
  const targetId=source.id,scope=scopeKey(type,targetId),d=source.data,ld=ledger?.data,meta=metadata??{};
  if(ledger)claimedLedgers.add(ledger.id);
  for(const id of relatedIds)claimedProcedures.add(id);
  const plan=chart.find(row=>row.kind==='planning'&&row.data.mode==='contract-control'&&scopeKey(row.data.targetType,row.data.targetId)===scope);
  const historical=chart.filter(row=>row.kind==='planning'&&row.data.mode==='contract-history');
  const terms=type==='contract'?d.terms:null;
  const configured=plan?.data??(terms?{...terms,historyReviewed:true}:null),club=meta.protocol?.clubKind??ld?.contextSnapshot?.clubKind??null;
  const title=(type==='contract'?d.title:ld?.contextLabel||ld?.contextSnapshot?.label||ld?.description||meta.groupName||meta.name)?.trim()||'Contratação';
  const total=money(type==='contract'?d.amount:ld?.total??(source.amount==null?null:Number(source.amount)));
  const linkedRoots=roots.filter(row=>{
   const r=row.data;
   return !r.receiptForecastLedgerId&&(type==='contract'&&r.chartContractId===targetId||ledger&&[r.installmentId,r.chartContractInstallmentId,r.cardSettlementLedgerId].includes(ledger.id)||relatedIds.includes(r.crmProcedureId)||relatedIds.includes(r.chartProcedureId));
  });
  const receipts=bankReceipts(linkedRoots,today);
  const approvedGross=linkedRoots.filter(creditApproved).reduce((sum,row)=>sum+gross(row.data.gross),0);
  const recurringRoots=linkedRoots.filter(row=>isRecurringReceipt(row.data));
  const recurringProgress=recurringRoots.map(row=>recurringPaidProgress(row.data));
  const recurringApprovedGross=recurringProgress.reduce((sum,row)=>sum+row.gross,0);
  const recurringPaidInstallments=recurringProgress.reduce((sum,row)=>sum+row.count,0);
  // C4: só cobranças agendadas/pendentes contam como saldo em aberto e
  // atraso. Uma cobrança recusada (declined) não é dívida vencida: é uma
  // cobrança a renegociar, listada à parte em recurringDeclinedCharges.
  const recurringOutstanding=receipts.filter(row=>['scheduled','pending'].includes(row.chargeStatus));
  const recurringDeclined=receipts.filter(row=>row.chargeStatus==='declined');
  const recurringOverdue=recurringOutstanding.some(row=>row.chargeOn<today);
  const paidInFullByCard=total!==null&&total>0&&approvedGross>=total;
  const progress=ld?calculateFinanceInstallment(ld,today):null;
  const settlements=contractSettlementBreakdown(ld);
  const nonRecurringPaid=progress?money(progress.totalReceived):linkedRoots.filter(row=>!isRecurringReceipt(row.data)).reduce((sum,row)=>sum+(creditApproved(row)||Object.keys(row.data.receiptPlan?.confirmations||{}).length||String(row.data.status).toLowerCase()==='recebido'?gross(row.data.gross):0),0);
  const paidGross=paidInFullByCard?total:nonRecurringPaid===null?null:nonRecurringPaid+recurringApprovedGross;
  // Release counts money the patient already paid: approved card
  // installments (operator-guaranteed) plus approved recurring charges
  // plus confirmed patient payments. An approved recurring charge means
  // the patient's card was charged; the acquirer deposit delay is the
  // clinic's receivable from the operator (operatorDue), not a hold on
  // the session. A declined or scheduled charge does not release.
  // paidGross/paidInstallments keep their display meaning (what the
  // patient already paid or had approved).
  const releasePaidGross=paidInFullByCard?total:nonRecurringPaid===null?null:nonRecurringPaid+recurringApprovedGross;
  const balance=ld?.collectionPlan?.ownerAdjusted&&progress.balance!==null
   ?gross(progress.balance)+recurringOutstanding.reduce((sum,row)=>sum+gross(row.gross),0)
   :total===null||paidGross===null?null:Math.max(0,total-paidGross);
  const ledgerMonthlyValue=ld&&ld.installments>0?(gross(ld.total)-gross(ld.downPayment))/ld.installments:null;
  const recurringAmounts=[...new Set(receipts.filter(row=>row.chargeStatus).map(row=>gross(row.gross)))];
  const recurringMonthlyValue=recurringAmounts.length===1?recurringAmounts[0]:null;
  const monthlyValue=recurringMonthlyValue??ledgerMonthlyValue;
  const defaultEvery=club==='skin'?CLUB_RELEASE_CONFIG.skin.every:club==='botox'?(CLUB_RELEASE_CONFIG.botox.find(plan=>plan.monthlyValueCents===monthlyValue)?.every??null):null;
  const every=configured?.release==='installments'?configured.every:configured?null:defaultEvery;
  const equivalentEntry=Boolean(club&&ld&&!ld.installmentNumberOffset&&monthlyValue>0&&gross(ld.downPayment)===monthlyValue);
  const ledgerPaidInstallments=!ld||progress?.openBalance?0:recurringMonthlyValue&&recurringMonthlyValue!==ledgerMonthlyValue?countWholeInstallments(gross(progress?.totalReceived),recurringMonthlyValue):Math.max(0,(progress?.entitlementPaidCount??progress?.paidCount??0)+(ld.installmentNumberOffset||0)+(equivalentEntry?1:0));
  const paidInstallments=ld&&!progress?.openBalance||recurringRoots.length?ledgerPaidInstallments+recurringPaidInstallments:terms?0:null;
  const releasePaidInstallments=ld&&!progress?.openBalance||recurringRoots.length?ledgerPaidInstallments+recurringPaidInstallments:terms?0:null;
  const ledgerMonths=ld?(ld.contractInstallments??(ld.installments+((ld.installmentNumberOffset||equivalentEntry)?1:0))):0;
  const recurringMonths=recurringRoots.reduce((sum,row)=>sum+row.data.receiptPlan.installments,0);
  const clubQuantity=defaultEvery&&(ld||recurringMonths)?Math.floor((ledgerMonths+recurringMonths)/defaultEvery):null;
  // Quantidade em mL/U não é sessão (Duda, 16/12/2026): preenchimento de
  // 4 mL contratado sem sessionCount é 1 atendimento de 4 mL. Antes, a
  // quantidade da proposta virava 4 sessões e o cartão mostrava 1 de 4.
  const keyByName=name=>/preenchimento|filler|hialur/i.test(name||'')?'filler':/botox|toxina|terço superior|full face/i.test(name||'')?'botox':null;
  const metaKey=meta.procedureKey||d.procedureKey||keyByName(title);
  const quantity=meta.sessionCount??(type==='contract'&&!club?(['filler','botox'].includes(metaKey)?1:meta.quantity??1):clubQuantity);
  const protocolItems=Array.isArray(meta.items)&&meta.items.length?meta.items.map(item=>({id:item.id,name:item.name,quantity:item.sessionCount??item.quantity})):null;
  const baseItems=configured?.items??protocolItems??[{id:'primary',name:title,quantity:quantity??null}];
  const items=baseItems.map(item=>{
   const original=meta.items?.find(source=>source.id===item.id)||d.proposalItems?.find(source=>source.id===item.id)||item;
   const procedureKey=original?.procedureKey||meta.procedureKey||d.procedureKey||keyByName(item.name)||keyByName(title);
   const unit=procedureKey==='filler'?'mL':procedureKey==='botox'?'U':'sessões';
   // Botox (Geane, 30/12/2026): contrata por região/aplicação, sem
   // unidade fixa. Unidade só existe no atendimento, conforme a
   // necessidade — nunca saldo de U contratado.
   const contractedQuantity=procedureKey==='botox'?null:baseItems.length===1&&typeof meta.quantity==='number'&&meta.quantity>0?meta.quantity:item.quantity;
   const explicitSessions=original?.sessionCount??meta.sessionCount??null;
   const sessions=!club&&unit!=='sessões'&&explicitSessions==null&&(procedureKey==='botox'||item.quantity===contractedQuantity&&contractedQuantity>1)?1:item.quantity;
   return {...item,quantity:sessions,contractedQuantity,unit,isPackage:original?.isPackage===true||item.isPackage===true,...(procedureKey?{procedureKey}:{}),...(original?.catalogId?{catalogId:original.catalogId}:{})};
  });
  const knownQuantity=items.every(item=>positive(item.quantity)),count=knownQuantity?items.reduce((sum,item)=>sum+item.quantity,0):null;
  const release=configured?.release??(defaultEvery?'installments':type==='contract'?'full-payment':'unconfirmed');
  const unlocked=count===null?null:paidInFullByCard||release==='immediate'||terms&&total===0?count:release==='installments'&&releasePaidInstallments!==null?Math.min(count,Math.floor(releasePaidInstallments/every)):release==='full-payment'&&releasePaidGross!==null&&total!==null?(releasePaidGross>=total?count:0):null;
  const rootForms=[...new Set(linkedRoots.map(row=>releaseFormOf(row)))];
  const plannedForm=classifyPaymentFormText(ld?.plannedPaymentMethod??terms?.paymentMethod);
  const releaseForm=paidInFullByCard?'card-installments':rootForms.length===1?rootForms[0]:rootForms.length>1?'multiple':plannedForm;
  const releaseHold=paidInFullByCard?null
   :unlocked===0&&balance>0&&releaseForm==='patient'?'awaiting-payment'
   :null;
  const uses=[];
  const existingUsage=new Set();
  for(const session of chart.filter(row=>row.kind==='combo-session'&&['completed','attended'].includes(row.data.status))){
   for(const item of session.data.items||[]){
    if(!relatedIds.includes(item.procedureId))continue;
    existingUsage.add(item.procedureId);uses.push({procedureId:item.procedureId,on:session.data.performedOn,quantity:item.quantity||1,itemId:items[0].id,native:true});
   }
  }
  const fulfillment=visits.find(row=>row.id===(type==='contract'?d.procedureId:ld?.chartProcedureId));
  if(fulfillment&&!existingUsage.has(fulfillment.id)){
   existingUsage.add(fulfillment.id);uses.push({procedureId:fulfillment.id,on:fulfillment.performed_on,quantity:1,itemId:items[0].id,native:true});
  }
  const legacyBotox=ledger&&chart.find(row=>row.kind==='planning'&&row.data.mode==='botox-club'&&row.data.installmentId===ledger.id);
  if(legacyBotox)for(const appointment of chart.filter(row=>row.kind==='appointment'&&row.data.botoxClubId===legacyBotox.id&&['attended','completed'].includes(row.data.status))){
   if(appointment.data.procedureId&&existingUsage.has(appointment.data.procedureId))continue;
   if(appointment.data.procedureId)existingUsage.add(appointment.data.procedureId);
   uses.push({procedureId:appointment.data.procedureId,on:appointment.data.scheduledOn,quantity:1,itemId:items[0].id,native:true});
  }
  for(const link of chart.filter(row=>row.kind==='planning'&&row.data.mode==='contract-use'&&row.data.linked!==false&&scopeKey(row.data.targetType,row.data.targetId)===scope)){
   const visit=visits.find(row=>row.id===link.data.procedureId);
   if(visit&&!existingUsage.has(visit.id)){existingUsage.add(visit.id);uses.push({procedureId:visit.id,on:visit.performed_on,quantity:link.data.quantity,itemId:link.data.itemId,linkId:link.id,version:link.version});}
  }
  for(const usage of configured?.sessions??[]){
   if(!usage.cancelled)uses.push({sessionId:usage.id,on:usage.on,quantity:usage.quantity,itemId:usage.itemId});
  }
  for(const appointment of chart.filter(row=>row.kind==='appointment'&&['completed','attended'].includes(row.data.status))){
   const session=appointment.data.contractSession;
   if(session?.targetType!==type||session.targetId!==targetId||!items.some(item=>item.id===session.itemId))continue;
   if(appointment.data.procedureId&&existingUsage.has(appointment.data.procedureId))continue;
   uses.push({appointmentId:appointment.id,procedureId:appointment.data.procedureId,on:session.performedOn||appointment.data.scheduledOn,quantity:1,itemId:session.itemId});
  }
  for(const item of items){
   const history=historical.find(row=>row.data.itemId===item.id&&scopeKey(row.data.targetType,row.data.targetId)===scope)
    ??historical.find(row=>row.data.itemId===item.id&&row.data.targetType==='ledger'&&row.data.targetId===ledger?.id);
   if(!history)continue;
   const {quantity,targetType,targetId}=history.data;
   Object.assign(item,{historyQuantity:quantity,historyId:history.id,historyVersion:history.version,historyTargetType:targetType,historyTargetId:targetId});
   if(quantity>0)uses.push({historical:true,on:null,quantity,itemId:item.id});
  }
  // Uso em mL/U não é sessão: registrar 4 mL executados é 1 atendimento
  // com executedQuantity=4, nunca used=4 sessões (16/12/2026).
  if(!club)for(const use of uses){
   const item=items.find(row=>row.id===use.itemId);
   if(item&&item.unit&&item.unit!=='sessões'&&use.quantity>1){use.executedQuantity=use.quantity;use.executedUnit=item.unit;use.quantity=1;}
  }
  uses.sort((left,right)=>String(right.on||'').localeCompare(String(left.on||'')));
  const used=uses.reduce((sum,row)=>sum+row.quantity,0);
  let remainingReleased=unlocked;
  for(const item of items){
   item.used=uses.filter(use=>use.itemId===item.id).reduce((sum,use)=>sum+use.quantity,0);
   // Baixa parcial (Geane, 16/12/2026): comprou 4 mL, pode executar
   // 2 mL agora e 2 mL depois. O saldo é em mL, não em sessões:
   // executedQuantity soma os volumes dos atendimentos vinculados e
   // remainingQuantity é o que ainda pode executar. Registro antigo
   // sem volume conta como execução total, para não reabrir o que já
   // foi feito por inteiro.
   if(item.unit==='mL'&&item.contractedQuantity>0){
    item.executedQuantity=uses.filter(use=>use.itemId===item.id).reduce((sum,use)=>{
     const volume=use.executedQuantity??findDetail(use.procedureId)?.volumeMl;
     return sum+(typeof volume==='number'&&volume>0?volume:item.contractedQuantity);
    },0);
    item.remainingQuantity=Math.max(0,Math.round((item.contractedQuantity-item.executedQuantity)*100)/100);
   }
   if(item.unit==='U'){
    // Unidades usadas são registro do atendimento, sem saldo.
    item.executedQuantity=uses.filter(use=>use.itemId===item.id).reduce((sum,use)=>{
     const volume=use.executedQuantity??findDetail(use.procedureId)?.volumeMl;
     return sum+(typeof volume==='number'&&volume>0?volume:0);
    },0);
    item.remainingQuantity=null;
   }
   item.unlocked=remainingReleased===null?null:Math.min(item.quantity,remainingReleased);
   item.available=item.unlocked===null?null:Math.max(0,item.unlocked-item.used);
   if(remainingReleased!==null)remainingReleased-=item.unlocked;
  }
  const next=unlocked!==null&&every&&releasePaidInstallments!==null&&unlocked<count?(unlocked+1)*every-releasePaidInstallments:null;
  const planningItems=terms?.type==='items'||(Array.isArray(d.proposalItems)&&d.proposalItems.length>1);
  overview.push({targetId,targetType:type,targetVersion:source.version??1,title,club,planningItems,contractType:planningItems?'items':terms?.type??null,plannedPaymentMethod:ledger?.data?.plannedPaymentMethod??terms?.paymentMethod??null,ledgerId:ledger?.id??null,ledgerContextLinked:Boolean(ld?.context?.id||ld?.chartContractId||ld?.chartProcedureId),purchaseOn:d?.contractedOn||ld?.saleDate||meta.protocol?.startOn||null,
   startOn:configured?configured.startOn:meta.protocol?.startOn??meta.startOn??null,endOn:configured?configured.endOn:meta.protocol?.endOn??meta.endOn??null,
   renewal:club?clubRenewal({startOn:configured?configured.startOn:meta.protocol?.startOn??meta.startOn??null,endOn:configured?configured.endOn:meta.protocol?.endOn??meta.endOn??null},today):null,
   total:total===null?null:total/100,paid:paidGross===null?null:paidGross/100,balance:balance===null?null:balance/100,
   cash:receipts.filter(row=>row.receivedOn).reduce((sum,row)=>sum+gross(row.net),0)/100,receipts,paidInFullByCard,
   paymentMethods:[...new Set([ld?.paymentMethod,ld?.plannedPaymentMethod,...linkedRoots.filter(row=>gross(row.data.gross)>0).map(row=>row.data.paymentMethod),settlements.barterPaid>0?'Permuta':null].filter(Boolean))],
   ledgerVersion:ledger?.version??null,ledgerBalance:progress?.balance??null,ledgerDueOn:ld?.firstDueOn??null,
   acceptsSettlement:Boolean(ledger&&!ld.cardSettlementRootId&&ld.context?.id),canOpenBalance:Boolean(ledger&&!ld.cardSettlementRootId&&ld.context?.id&&(progress?.openBalance||ld.context.type!=='club'&&ld.contextSnapshot?.catalogType!=='annual-club')),openBalance:Boolean(progress?.openBalance),
   ...settlements,paidMoney:paidGross===null?null:Math.max(0,paidGross-gross(settlements.barterPaid))/100,
   paymentComponents:ld?.collectionPlan?.payments??[],
   overdue:!paidInFullByCard&&(progress?.status==='overdue'||recurringOverdue),recurringCharges:recurringOutstanding,recurringDeclinedCharges:recurringDeclined,paidInstallments,release,every,count,unlocked,used,releaseForm,releaseHold,
   available:unlocked===null?null:items.reduce((sum,item)=>sum+(item.available??0),0),next,items,uses,procedureIds:relatedIds,
   historyReviewed:configured?.historyReviewed??false,controlId:plan?.id??null,controlVersion:plan?.version??0});
 }
 for(const contract of chart.filter(row=>row.kind==='contract')){
  const related=details.filter(row=>row.data.contractId===contract.id).map(row=>row.data.procedureId);
  if(contract.data.procedureId&&!related.includes(contract.data.procedureId))related.push(contract.data.procedureId);
  const ledger=ledgers.find(row=>!claimedLedgers.has(row.id)&&(row.data.chartContractId===contract.id||['club','contract'].includes(row.data.context?.type)&&row.data.context.id===contract.id||related.includes(row.data.chartProcedureId)));
  add('contract',contract,ledger,contract.data.chartData,related);
 }
 for(const ledger of ledgers.filter(row=>!claimedLedgers.has(row.id))){
  const d=ledger.data,procedureId=d.chartProcedureId||(d.context?.type==='procedure'?d.context.id:null);
  const custom=chart.find(row=>row.kind==='planning'&&row.data.mode==='custom-protocol'&&(row.data.installmentId===ledger.id||d.context?.type==='protocol'&&d.context.id===row.id));
  const meta=findDetail(procedureId)??custom?.data;
  const related=procedureId?[procedureId,...details.filter(row=>meta?.groupId&&row.data.groupId===meta.groupId&&row.data.procedureId!==procedureId).map(row=>row.data.procedureId)]:[];
  add('ledger',ledger,ledger,meta,related);
 }
 for(const detail of details.filter(row=>row.data.protocol)){
  const proc=visits.find(row=>row.id===detail.data.procedureId);
  if(!proc||claimedProcedures.has(proc.id))continue;
  const related=[proc.id,...details.filter(row=>detail.data.groupId&&row.data.groupId===detail.data.groupId&&row.data.procedureId!==proc.id).map(row=>row.data.procedureId)];
  add('procedure',proc,null,detail.data,related);
 }
 const linked=new Set(overview.flatMap(row=>row.uses.map(use=>use.procedureId).filter(Boolean)));
 for(const detail of details)if(detail.data.contractId)linked.add(detail.data.procedureId);
 return {contracts:overview,unlinkedVisits:visits.filter(row=>!linked.has(row.id)).map(row=>({id:row.id,on:row.performed_on,procedureKey:row.procedure_key,name:findDetail(row.id)?.name||null}))};
}
