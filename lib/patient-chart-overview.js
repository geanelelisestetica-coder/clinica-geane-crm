import {calculateFinanceInstallment,calculateFinanceReceipts,financeReversiblePayments} from './finance-engine.js';

const live=row=>!row.archived&&!['cancelled','superseded'].includes(row.status??row.data?.status);
const cents=value=>typeof value==='number'&&Number.isFinite(value)?Math.round(value*100):0;
const sum=rows=>rows.reduce((n,value)=>n+cents(value),0)/100;
const day=value=>value?String(value).slice(0,10):null;
const key=row=>row.targetType+':'+row.targetId;
const complete=status=>['completed','attended'].includes(status);

function installmentTimeline(ledger,history,progress,roots,receipts,today){
 const terms=ledger?.data,plan=terms?.collectionPlan;
 const rows=new Map();
 const pending=new Map((progress?.remainingSchedule??[]).map(entry=>[entry.id,entry]));
 if(terms&&!progress?.openBalance&&progress?.balance!=null){
  const original=plan?.originalTerms??terms;
  const first=original.firstDueOn;
  const originalTerms={...terms,...original,collectionPlan:undefined,installments:original.installments,firstDueOn:first};
  for(const payment of history.filter(item=>item.historical&&!item.reversedOn&&item.number)){
   const {nextDueOn}=calculateFinanceInstallment({...originalTerms,paidCount:payment.number-1},today);
   rows.set(payment.number,{number:payment.number,dueOn:nextDueOn,amount:payment.amount,remaining:0});
  }
  if(plan){
   for(const schedule of plan.closedSchedules??[]){
    for(const entry of schedule.entries){
     const paid=sum(history.filter(payment=>!payment.reversedOn).flatMap(payment=>(payment.allocations??[]).filter(a=>a.entryId===entry.id).map(a=>a.amount)));
     if(paid>=entry.amount&&entry.number)rows.set(entry.number,{...entry,remaining:0});
    }
   }
   for(const [index,entry] of plan.entries.entries()){
    const number=entry.number??plan.paidCountAtPlanStart+index+1;
    rows.set(number,{...entry,number,remaining:pending.get(entry.id)?.remaining??0});
   }
  }else for(let index=0;index<terms.installments;index++){
   const entry=calculateFinanceInstallment({...terms,paidCount:index},today);
   rows.set(index+1,{number:index+1+Number(terms.installmentNumberOffset||0),dueOn:entry.nextDueOn,amount:entry.nextAmount,remaining:index<terms.paidCount?0:entry.nextAmount});
  }
  // A entrada faz parte do total recebido e do valor contratado, mas nunca
  // aparecia no calendário: só as parcelas eram listadas e a soma delas
  // ficava menor que o total (ex.: 4x210 = 840 contra total de 1680 com
  // entrada de 840). A entrada é paga na venda, por construção do modelo.
  if(Number(terms.downPayment)>0)rows.set(0,{number:0,dueOn:day(terms.saleDate),amount:Number(terms.downPayment),remaining:0,downPayment:true});
 }
 const rootById=new Map(roots.map(root=>[root.id,root.data]));
 const payments=history.filter(item=>!item.reversedOn).map(item=>{
  const receipt=rootById.get(item.receiptId);
  return {amount:item.amount,on:item.paidOn||receipt?.date||null,method:item.kind==='barter'?'Permuta':item.method||receipt?.paymentMethod||null,number:item.number||null,...(item.historical?{historical:true}:{})};
 });
 const accounted=new Set(history.map(item=>item.receiptId).filter(Boolean));
 for(const root of roots){
  const data=root.data;
  if(accounted.has(root.id)||!(data.gross>0))continue;
  if(data.receiptPlan?.mode==='recurring'){
   for(const receipt of receipts.filter(item=>item.rootId===root.id&&item.chargeStatus==='approved'))payments.push({amount:receipt.gross,on:receipt.approvedOn||null,method:data.paymentMethod,number:receipt.number});
  }else if(['monthly','advance'].includes(data.receiptPlan?.mode)||receipts.some(item=>item.rootId===root.id&&item.receivedOn)||String(data.status).toLowerCase()==='recebido'){
   // Historic ledgers may already summarize receipts that never received an allocation ID.
   const historic=payments.find(item=>!item.on&&item.amount===data.gross&&item.number===Number(/^installment:(\d+)$/.exec(data.installmentReceipt||'')?.[1]));
   if(historic)Object.assign(historic,{on:data.date,method:data.paymentMethod});
   else payments.push({amount:data.gross,on:data.date||null,method:data.paymentMethod,number:null,...(['monthly','advance'].includes(data.receiptPlan?.mode)?{cardInstallments:data.receiptPlan.installments}:{})});
  }
 }
 const recurring=receipts.filter(item=>item.chargeStatus).map(item=>({number:item.number,dueOn:item.chargeOn,amount:item.gross,remaining:item.chargeStatus==='approved'?0:item.gross,recurring:true}));
 const card=receipts.filter(item=>!item.chargeStatus&&['monthly','advance'].includes(rootById.get(item.rootId)?.receiptPlan?.mode))
  .map(item=>({number:item.number,dueOn:item.dueOn,amount:item.gross,receivedOn:item.receivedOn,net:item.net}));
 const cardPurchases=roots.filter(root=>['monthly','advance'].includes(root.data.receiptPlan?.mode)&&root.data.gross>0)
  .map(root=>({installments:root.data.receiptPlan.installments,amount:root.data.gross,on:root.data.date,method:root.data.paymentMethod}));
 const undocumented=payments.filter(item=>item.historical&&!item.on&&!item.method).length;
 return {cardPurchases,undocumented,schedule:[...[...rows.values()].sort((a,b)=>a.number-b.number),...recurring],payments:payments.filter(item=>!item.historical||item.on||item.method).map(({historical,...item})=>item).sort((a,b)=>String(b.on||'').localeCompare(String(a.on||''))),card,
  parcelled:(terms?.installments??0)>1||recurring.length>1||cardPurchases.some(item=>item.installments>1)};
}

/** A read model for the patient chart; never changes a ledger or its calculations. */
export function buildPatientChartOverview({entries=[],procedures=[],installments=[],revenue=[],contractControl={contracts:[]},legacyAppointments=[],today}={}){
 const chart=entries.filter(row=>!row.archived),contracts=contractControl.contracts??[];
 const plans=chart.filter(row=>row.kind==='planning'),metadata=new Map(chart.filter(row=>row.kind==='procedure-detail').map(row=>[row.data.procedureId,row.data]));
 const contractForProcedure=id=>contracts.find(row=>row.procedureIds.includes(id)||row.uses.some(use=>use.procedureId===id));
 const contractForAppointment=data=>contracts.find(row=>data.contractSession?.targetType===row.targetType&&data.contractSession.targetId===row.targetId
  ||row.targetType==='contract'&&row.targetId===data.contractId
  ||data.procedureId&&contractForProcedure(data.procedureId)?.targetId===row.targetId
  ||data.botoxClubId&&plans.some(plan=>plan.id===data.botoxClubId&&plan.data.installmentId===row.ledgerId));
 const appointments=[...chart.filter(row=>row.kind==='appointment').map(row=>{
  const data=row.data,owner=contractForAppointment(data);
  return {id:row.id,source:'chart',on:day(data.scheduledOn),time:data.scheduledTime||'',title:data.title,status:data.status,procedureId:data.procedureId||null,contractKey:owner?key(owner):null,contractTitle:owner?.title??null,contractSession:data.contractSession??null};
 }),...legacyAppointments.map(row=>{
  const owner=row.procedure_id?contractForProcedure(row.procedure_id):null;
  return {id:row.id,source:'relationship',on:day(row.scheduled_on),time:row.scheduled_time||'',title:row.title||row.procedure_name||'Agendamento importado',status:row.status,procedureId:row.procedure_id||null,contractKey:owner?key(owner):null,contractTitle:owner?.title??null};
 })].sort((a,b)=>String(a.on).localeCompare(String(b.on))||a.time.localeCompare(b.time));
 const visits=procedures.map(row=>{
  const owner=contractForProcedure(row.id),meta=metadata.get(row.id);
  return {id:row.id,on:day(row.performed_on),title:meta?.name||row.procedure_name||row.procedure_key,status:row.status,
   procedureKey:row.procedure_key,imported:row.imported===true||/importad[oa] da planilha/i.test(row.notes||''),contractKey:owner?key(owner):null,contractTitle:owner?.title??null};
 });
 const cards=contracts.map(row=>{
  const ledger=installments.find(item=>item.id===row.ledgerId),progress=ledger?calculateFinanceInstallment(ledger.data,today):null;
  const ownedAppointments=appointments.filter(item=>item.contractKey===key(row));
  const checks=[],add=(code,message)=>{if(!checks.some(check=>check.code===code))checks.push({code,message});};
  if(!row.historyReviewed)add('history','Confirme as utilizações anteriores deste contrato.');
  if(row.count===null)add('quantity','Confirme quais procedimentos e quantidades foram contratados.');
  if(row.unlocked===null||row.release==='unconfirmed')add('release','Confirme a regra de liberação dos procedimentos.');
  if(row.club&&(!row.startOn||!row.endOn))add('validity','Confirme o início e a vigência do contrato.');
  const clubPlan=plans.find(plan=>plan.data.mode==='botox-club'&&plan.data.installmentId===row.ledgerId);
  if(clubPlan&&((row.startOn&&row.startOn!==clubPlan.data.startOn)||(row.endOn&&row.endOn!==clubPlan.data.endOn)))add('conflicting-validity','As datas do contrato e do acompanhamento do clube são diferentes. Confirme a vigência.');
  const completed=ownedAppointments.filter(item=>complete(item.status));
  const conflicts=completed.filter(appointment=>visits.some(visit=>visit.status==='cancelled'&&(visit.id===appointment.procedureId||row.club==='botox'&&visit.procedureKey==='botox'&&visit.on===appointment.on)));
  if(conflicts.length)add('cancelled-completed','Há atendimento concluído e procedimento cancelado na mesma referência. Confira os registros antes de confirmar as sessões disponíveis.');
  if([...completed.map(item=>({...item,on:item.contractSession?.performedOn||item.on})),...row.uses].some(item=>item.on&&(row.startOn&&item.on<row.startOn||row.endOn&&item.on>row.endOn)))add('outside-validity','Há atendimento registrado fora da vigência informada. Confirme a data e o vínculo.');
  const otherVisits=(contractControl.unlinkedVisits??[]).filter(visit=>row.club==='botox'?visit.procedureKey==='botox':row.club==='skin'?['cleansing','peeling','microneedling'].includes(visit.procedureKey):false);
  if(otherVisits.length)add('unlinked-visits','Há procedimentos realizados sem contrato vinculado. Confira se pertencem a esta contratação.');
  if(row.count!==null&&(row.used>row.count||row.unlocked!==null&&row.used>row.unlocked))add('usage','As utilizações registradas excedem a quantidade contratada ou liberada. Confira o histórico.');
  const rootIds=new Set(row.receipts.map(receipt=>receipt.rootId));
  const roots=revenue.filter(root=>live(root)&&!root.data.paymentReversal&&!root.data.duplicateOf&&(rootIds.has(root.id)||row.ledgerId&&root.data.installmentId===row.ledgerId||row.targetType==='contract'&&root.data.chartContractId===row.targetId));
  const bank=new Map();
  for(const root of roots){
   if(root.data.receiptForecastLedgerId)continue;
   try{for(const receipt of calculateFinanceReceipts(root.data,today))bank.set(root.id+':'+receipt.number,{...receipt,rootId:root.id});}catch{/* The existing read model retains a warning for incomplete payment data. */}
  }
  for(const receipt of row.receipts)bank.set(receipt.rootId+':'+receipt.number,receipt);
  const bankPending=[...bank.values()].filter(receipt=>!receipt.receivedOn&&(!receipt.chargeStatus||receipt.chargeStatus==='approved'));
  const operatorReceipts=bankPending.filter(receipt=>row.paidInFullByCard||roots.some(root=>root.id===receipt.rootId&&(root.data.cardSettlementLedgerId||['monthly','advance'].includes(root.data.receiptPlan?.mode)||['credit','debit'].includes(root.data.paymentSnapshot?.type)||/cart[aã]o de d[eé]bito/i.test(root.data.paymentMethod||'')||root.data.receiptPlan?.mode==='recurring'&&receipt.chargeStatus==='approved')));
  let schedule=progress?.remainingSchedule??[];
  if(progress&&!schedule.length&&progress.balance>0&&Number.isInteger(ledger.data.installments)&&!progress.openBalance){
   // Ask the existing engine for each remaining installment; keep its 30-day/monthly convention.
   for(let paid=ledger.data.paidCount;paid<ledger.data.installments;paid++){
    const item=calculateFinanceInstallment({...ledger.data,paidCount:paid},today);
    schedule.push({number:item.nextNumber,dueOn:item.nextDueOn,remaining:item.nextAmount});
   }
  }
  if(progress?.openBalance&&!schedule.length&&progress.balance>0)schedule=[{number:null,dueOn:progress.nextDueOn,remaining:progress.balance}];
  const patientEntries=row.paidInFullByCard?[]:schedule;
  const recurring=(row.recurringCharges??[]).map(receipt=>({number:receipt.number,dueOn:receipt.chargeOn||receipt.dueOn,remaining:receipt.gross}));
  const debt=[...patientEntries,...recurring];
  const remaining=item=>Math.max(0,item.remaining??item.amount??0);
  const withoutDate=Math.max(0,(cents(row.balance)-cents(sum(debt.map(remaining))))/100);
  if(withoutDate>0)debt.push({number:null,dueOn:null,remaining:withoutDate});
  const patientDue={overdue:sum(debt.filter(item=>item.dueOn&&item.dueOn<today).map(remaining)),today:sum(debt.filter(item=>item.dueOn===today).map(remaining)),future:sum(debt.filter(item=>item.dueOn>today).map(remaining)),undated:sum(debt.filter(item=>!item.dueOn).map(remaining)),entries:debt};
  let history=[];
  if(ledger&&progress?.totalReceived!=null)try{history=financeReversiblePayments(ledger.data,today);}catch{/* A historical balance can exist without a complete payment calendar. */}
  const historicalPaid=ledger?.data.collectionPlan?.baselineReceived??(progress?.totalReceived??0)-sum(history.filter(payment=>!payment.historical&&!payment.reversedOn).map(payment=>payment.amount));
  const active=!row.endOn||row.endOn>=today||checks.some(check=>check.code==='conflicting-validity');
  const items=row.items.map(item=>{
   const scheduled=ownedAppointments.filter(appointment=>['scheduled','confirmed'].includes(appointment.status)
    &&(appointment.contractSession?.itemId===item.id||!appointment.contractSession&&row.items.length===1)).length;
   return {...item,scheduled,pending:item.quantity==null?null:Math.max(0,item.quantity-item.used),
    bookable:checks.length||item.available==null?null:active?Math.max(0,item.available-scheduled):0};
  });
  const pendingSessions=items.length&&items.every(item=>item.pending!=null)
   ?items.reduce((total,item)=>total+item.pending,0):null;
  const sessionProgress={
   contracted:row.count,performed:row.used,pending:pendingSessions,
   scheduled:items.reduce((total,item)=>total+item.scheduled,0),
   completed:pendingSessions===0,
  };
  return {...row,items,sessionProgress,contractKey:key(row),checks,active,availabilityStatus:checks.length?'review':'confirmed',confirmedAvailable:checks.length?null:row.available,
   patientDue,operatorDue:{amount:operatorReceipts.some(receipt=>receipt.net==null)?null:sum(operatorReceipts.map(receipt=>receipt.net)),count:operatorReceipts.length,entries:operatorReceipts},
   paymentHistory:history,linkedReceipts:roots.map(root=>({id:root.id,on:root.data.date,amount:root.data.gross,net:root.data.net,method:root.data.paymentMethod,installmentId:root.data.installmentId||null})).sort((a,b)=>String(a.on||'').localeCompare(String(b.on||''))||a.id.localeCompare(b.id)),historicalPaid,
   installmentTimeline:installmentTimeline(ledger,history,progress,roots,[...bank.values()],today),
   appointments:ownedAppointments,conflictingRecordIds:conflicts.map(item=>item.id)};
 });
 return {contracts:cards,appointments,visits};
}
