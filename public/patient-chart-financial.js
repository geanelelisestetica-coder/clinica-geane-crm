/* The patient's treatment balance is distinct from the clinic's bank settlement. */
(function(){
 'use strict';
 const numeric=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0?value:typeof value==='string'&&/^\d+(?:\.\d+)?$/.test(value)&&Number.isFinite(Number(value))?Number(value):null;
 const cents=value=>{const n=numeric(value);return n===null?null:Math.round((n+Number.EPSILON)*100);};
 const fold=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
 const money=value=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(value);
 function exactSum(values){
  const parts=values.map(value=>{const [base,exponent='0']=String(value).toLowerCase().split('e'),[whole,fraction='']=base.split('.');let units=BigInt(whole+fraction),scale=fraction.length-Number(exponent);if(scale<0){units*=10n**BigInt(-scale);scale=0;}return {units,scale};});
  if(!parts.length)return 0;const scale=Math.max(...parts.map(part=>part.scale)),units=parts.reduce((sum,part)=>sum+part.units*10n**BigInt(scale-part.scale),0n),digits=String(units).padStart(scale+1,'0');return Number(scale?digits.slice(0,-scale)+'.'+digits.slice(-scale):digits);
 }
 const combine=(rows,key)=>rows.some(row=>row[key]===null)?null:key==='net'?exactSum(rows.map(row=>row[key])):rows.reduce((sum,row)=>sum+row[key],0);
 function recurringAuthorized(data){
  const calendar=data.receiptPlan?.calendar,total=cents(data.gross);
  if(!Array.isArray(calendar)||!calendar.length||total===null)return null;
  return calendar.reduce((paid,row,index)=>paid+(row.chargeStatus==='approved'?Math.floor(total/calendar.length)+(index<total%calendar.length?1:0):0),0);
 }
 function confirmedCash(root,receipts){
  const data=root.data||{};if(data.paymentReversal)return {gross:0,net:0};const gross=cents(data.gross),net=numeric(data.net),netCents=cents(data.net);
  if(!data.receiptPlan)return fold(data.status)==='recebido'?{gross,net}:{gross:0,net:0};
  const rootVersion=Number(root.version||0),rows=receipts.filter(row=>row.rootId===root.id&&(!rootVersion||!row.rootVersion||Number(row.rootVersion)===rootVersion)),slices=new Map();
  // Resolve current slice versions before checking confirmation. A pending
  // current slice must replace an older confirmed copy of that same slice.
  for(const row of rows){const n=Number(row.number),key=Number.isInteger(n)&&n>0?root.id+':'+n:row.id||root.id+':unknown',old=slices.get(key);if(!old||Number(row.rootVersion||0)>=Number(old.rootVersion||0))slices.set(key,row);}
  if(rows.length){const settled=[...slices.values()].filter(row=>row.receivedOn).map(row=>({gross:cents(row.gross),net:numeric(row.net)}));return {gross:combine(settled,'gross'),net:combine(settled,'net')};}
  const plan=data.receiptPlan,count=['monthly','recurring'].includes(plan.mode)?Number(plan.installments):1;
  if(!Number.isInteger(count)||count<1||count>1200)return {gross:null,net:null};
  const indexes=[...new Set(Object.keys(plan.confirmations||{}).map(Number).filter(n=>/^\d{4}-\d{2}-\d{2}$/.test(plan.confirmations[String(n)])&&Number.isInteger(n)&&n>=1&&n<=count))],portion=(total,n)=>Math.floor(total/count)+(n<=total%count?1:0);
  if(plan.calendar){const settled=indexes.map(n=>({gross:gross===null?null:portion(gross,n),net:numeric(plan.calendar[n-1]?.receivedNet)}));return {gross:combine(settled,'gross'),net:combine(settled,'net')};}
  const settled=indexes.map(n=>({gross:gross===null?null:portion(gross,n),net:gross===null||netCents===null||netCents>gross?null:(portion(gross,n)-portion(gross-netCents,n))/100}));return {gross:combine(settled,'gross'),net:combine(settled,'net')};
 }
 // Ledger progress describes the patient's debt history. It does not create cash.
 function installmentProgress(row){
  if(row.cardSettlement){const total=numeric(row.cardSettlement.data.gross);return {total,paid:total,balance:0};}
  const d=row.data||{},total=numeric(d.total),down=numeric(d.downPayment),count=Number.isInteger(d.installments)?d.installments:null,paidCount=Number.isInteger(d.paidCount)?d.paidCount:null,base={total,paid:null,balance:null};
  if(d.collectionPlan){const plan=d.collectionPlan,baseline=numeric(plan.baselineReceived);if(total===null||plan.version!==1||baseline===null||!Array.isArray(plan.payments)||plan.payments.some(payment=>numeric(payment.amount)===null))return base;const paid=exactSum([baseline,...plan.payments.filter(payment=>!payment.reversedOn).map(payment=>Number(payment.amount))]);return paid>total?base:{total,paid,balance:Math.max(0,Number((total-paid).toFixed(12)))};}
  if(total===null||down===null||down>total||!Number.isInteger(count)||count<1||!Number.isInteger(paidCount)||paidCount<0||paidCount>count)return base;
  let paid;
  if(d.schedule==='monthly'){
   if(!Array.isArray(d.installmentAmounts)||d.installmentAmounts.length!==count||d.installmentAmounts.some(value=>numeric(value)===null))return base;
   paid=exactSum([down,...d.installmentAmounts.slice(0,paidCount).map(Number)]);
  }else{
   const manual=d.installmentValueOverride!==null&&d.installmentValueOverride!==undefined&&d.installmentValueOverride!=='',part=manual?numeric(d.installmentValueOverride):(total-down)/count;
   if(part===null)return base;paid=!manual&&paidCount>=count?total:exactSum([down,Number((part*paidCount).toFixed(12))]);
  }
  return {total,paid,balance:Math.max(0,Number((total-paid).toFixed(12)))};
 }
 function build(detail={},entries=[],finance=null){
  if(!detail.patient?.person_id&&!detail.patient?.id)finance=null;
  const personId=detail.patient?.person_id||detail.patient?.id,metadata=new Map(),contracts=new Map(),procedures=new Map(),ledgers=new Map(),allRoots=new Map(),reversedRoots=new Map(),receiptProcedure=new Map(),receipts=[...(detail.financial?.receipts||[]),...(finance?.receipts||[])],procedureCandidates=new Map(),ledgerCandidates=new Map(),rootCandidates=new Map(),contextEntries=new Map();
  const put=(map,row)=>{const old=map.get(row.id);if(!old||Number(row.version||0)>=Number(old.version||0))map.set(row.id,row);};
  for(const row of entries||[])if(row.id&&(!personId||!row.person_id||row.person_id===personId))put(contextEntries,row);
  for(const row of entries||[])if(!row.archived&&row.kind==='procedure-detail'&&row.data?.procedureId&&(!personId||!row.person_id||row.person_id===personId)){const previous=metadata.get(row.data.procedureId);if(!previous||Number(row.version||0)>=Number(previous.version||0))metadata.set(row.data.procedureId,row);}
  for(const row of entries||[])if(row.id&&!row.archived&&row.kind==='contract'&&row.data?.status!=='cancelled'
   &&(!personId||!row.person_id||row.person_id===personId)
   &&!(detail.procedures||[]).some(proc=>proc.id===row.data?.procedureId&&proc.status==='cancelled'))put(contracts,row);
  for(const proc of detail.procedures||[])if(proc.id)put(procedureCandidates,proc);
  for(const proc of procedureCandidates.values())if(proc.status!=='cancelled'&&!proc.archived&&(!personId||!proc.person_id||proc.person_id===personId)){put(procedures,proc);if(proc.financeReceipt?.id)receiptProcedure.set(proc.financeReceipt.id,proc.id);}
  for(const row of [...(detail.financial?.installments||[]),...(finance?.installments||[]),...(finance?.archivedItems||[]).filter(row=>row.kind==='installment')])if(row?.id)put(ledgerCandidates,row);
  for(const row of ledgerCandidates.values()){
   const d=row.data||{},linkedPerson=d.personId||row.integration?.personId,procedureId=d.chartProcedureId||d.crmProcedureId||row.integration?.crmProcedureId;
   // A carteira de créditos não é uma contratação: o saldo livre não
   // entra no "Valor contratado" nem no saldo devedor da paciente.
   if(d.walletLedger===true)continue;
   if(row.id&&!row.archived&&(!personId||linkedPerson===personId||!linkedPerson&&(procedureId&&procedures.has(procedureId)||contracts.has(d.chartContractId))))put(ledgers,row);
  }
  for(const root of [...procedures.values()].map(proc=>proc.financeReceipt).concat(detail.financial?.items||[],finance?.revenue||[],(finance?.archivedItems||[]).filter(row=>row.kind==='revenue')))if(root?.id)put(rootCandidates,root);
  for(const root of rootCandidates.values()){
   const d=root.data||{},linkedPerson=d.personId||root.integration?.personId,procedureId=d.crmProcedureId||d.chartProcedureId||receiptProcedure.get(root.id),ledgerId=d.installmentId||d.chartProtocolInstallmentId||d.chartContractInstallmentId||d.cardSettlementLedgerId;
   if(!personId||linkedPerson===personId||!linkedPerson&&(contracts.has(d.chartContractId)||procedures.has(procedureId)||ledgers.has(ledgerId)||ledgers.has(d.cardSettlementLedgerId)||ledgers.has(d.chartProtocolInstallmentId)||[...ledgers.values()].some(row=>row.data?.initialReceiptId===root.id))){if(d.paymentReversal)put(reversedRoots,root);else if(!root.archived)put(allRoots,root);}
  }
  const ledgerLinks=row=>{
   const d=row.data||{},context=d.context,source=contextEntries.get(context?.id),fromProcedure=id=>{const procedure=procedures.get(id);if(!procedure)return {};const meta=metadata.get(id),contract=contracts.get(meta?.data?.contractId);return contract&&contract.data?.procedureId===id?{contractId:contract.id}:{procedureId:id};};
   if(d.chartContractId)return {contractId:d.chartContractId};if(d.chartProcedureId||d.crmProcedureId)return fromProcedure(d.chartProcedureId||d.crmProcedureId);
   if(context?.type==='procedure')return fromProcedure(context.id);
   if(['club','contract'].includes(context?.type)&&contracts.has(context.id))return {contractId:context.id};
   if(context?.type==='club'&&source?.kind==='procedure-detail'&&procedures.has(source.data?.procedureId)){
    if(source.data.contractId){const contract=contracts.get(source.data.contractId);return contract&&contract.data?.procedureId===source.data.procedureId?{contractId:contract.id}:{};}
    return {procedureId:source.data.procedureId};
   }
   return {};
  };
  const ledgerContract=row=>ledgerLinks(row).contractId;
  const rootMatchesLedger=(root,row)=>root.data?.cardSettlementLedgerId===row.id||root.data?.installmentId===row.id||root.data?.chartProtocolInstallmentId===row.id||root.data?.chartContractInstallmentId===row.id||ledgerContract(row)&&root.data?.chartContractId===ledgerContract(row)||row.data?.initialReceiptId===root.id;
  const rootsForLedger=row=>[...allRoots.values()].filter(root=>rootMatchesLedger(root,row)),reversalsForLedger=row=>[...reversedRoots.values()].filter(root=>rootMatchesLedger(root,row));
  const ledgerProcedure=row=>ledgerLinks(row).procedureId||row.data?.chartProcedureId||row.data?.crmProcedureId||row.integration?.crmProcedureId||rootsForLedger(row).concat(reversalsForLedger(row)).map(root=>root.data?.crmProcedureId||root.data?.chartProcedureId||receiptProcedure.get(root.id)).find(id=>procedures.has(id))||null;
  const ledgerState=new Map([...ledgers.values()].map(row=>[row.id,installmentProgress(row)])),attached=new Map();
  for(const ledger of ledgers.values()){const id=ledgerProcedure(ledger);if(procedures.has(id)){const rows=attached.get(id)||[];rows.push(ledger);attached.set(id,rows);}}
  const cashFor=roots=>combine(roots.map(root=>confirmedCash(root,receipts)),'net'),grossFor=roots=>combine(roots.map(root=>confirmedCash(root,receipts)),'gross');
  const registeredNetFor=roots=>{const active=roots.filter(root=>!root.data?.paymentReversal);return active.length?combine(active.map(root=>({net:numeric(root.data?.receiptForecastLedgerId?root.net:root.data?.net)})),'net'):null;};
  const labelFor=roots=>roots.map(root=>{const d=root.data||{},amount=numeric(d.receiptForecastLedgerId?root.gross:d.gross),count=d.receiptForecastLedgerId?1:Number(d.receiptPlan?.installments||0);return [amount===null?'Valor não informado':money(amount),String(d.paymentMethod||'Forma não informada'),count>1?'('+count+'x)':'',d.cardBrand||'',d.cardAuthorization?'aut. '+d.cardAuthorization:''].filter(Boolean).join(' ');}).join(' + ');
  const rows=[...procedures.values()].filter(proc=>!contracts.has(metadata.get(proc.id)?.data?.contractId||proc.chartData?.contractId)).map(proc=>{
   const meta=metadata.get(proc.id)?.data||proc.chartData||{},owned=attached.get(proc.id)||[],ownedIds=new Set(owned.map(row=>row.id)),states=owned.map(row=>ledgerState.get(row.id)),linkedRoots=owned.flatMap(rootsForLedger),roots=new Map();
   for(const root of allRoots.values())if(root.data?.crmProcedureId===proc.id||root.data?.chartProcedureId===proc.id||receiptProcedure.get(root.id)===proc.id||linkedRoots.some(link=>link.id===root.id))roots.set(root.id,root);
   const values=[...roots.values()],ledgerTotal=combine(states,'total'),originalTotal=cents(proc.amount),total=originalTotal!==null?originalTotal:owned.length&&ledgerTotal!==null?cents(ledgerTotal):null,confirmedGross=grossFor(values),cash=cashFor(values),declared=cents(meta.patientPaidAmount),ledgerPaid=combine(states,'paid');
   const reversals=[...reversedRoots.values()].filter(root=>root.data?.crmProcedureId===proc.id||root.data?.chartProcedureId===proc.id||receiptProcedure.get(root.id)===proc.id||owned.some(ledger=>rootMatchesLedger(root,ledger))),reversedGross=combine(reversals.map(root=>({gross:cents(root.data?.gross)})),'gross'),correctedDeclared=declared===null?null:reversedGross===null?null:Math.max(0,declared-reversedGross);
   let paid=correctedDeclared,paymentSource=correctedDeclared!==null?'declared':'unknown';
   if(owned.length){
    if(ledgerPaid!==null){const wholeContract=total!==null&&ledgerTotal!==null&&cents(ledgerTotal)>=total,coveredIds=new Set(linkedRoots.map(root=>root.id)),uncovered=values.filter(root=>!coveredIds.has(root.id)&&!wholeContract),additional=grossFor(uncovered),ledgerRecorded=additional===null?null:Math.max(cents(ledgerPaid)+additional,confirmedGross||0);if(ledgerRecorded!==null){const ledgerCorrected=owned.some(ledger=>reversalsForLedger(ledger).length);paid=ledgerCorrected||correctedDeclared===null?ledgerRecorded:Math.max(correctedDeclared,ledgerRecorded);paymentSource=!ledgerCorrected&&correctedDeclared!==null&&correctedDeclared>ledgerRecorded?'declared':'installment';}}
   }else if(correctedDeclared===null){const hasPayment=roots.size>0||reversals.length>0||total===0;paid=hasPayment?confirmedGross:null;paymentSource=hasPayment&&paid!==null?'confirmed':'unknown';}
   const revisedBalance=owned.some(row=>row.data?.collectionPlan?.ownerAdjusted)?combine(states,'balance'):null;
   return {id:proc.id,sourceType:'procedure',procedureId:proc.id,installmentIds:[...ownedIds],name:meta.name||proc.procedure_name||proc.procedure_key||'Procedimento',performedOn:proc.performed_on||null,total:total===null?null:total/100,paid:paid===null?null:paid/100,cashReceived:cash,registeredNet:registeredNetFor(values),balance:revisedBalance??(total===null||paid===null?null:Math.max(0,total-paid)/100),paymentSource,groupId:meta.groupId||null,groupName:meta.groupName||'',paymentLabel:labelFor(values)};
  });
  for(const contract of contracts.values()){
   const d=contract.data||{},linkedProcedure=[...procedures.values()].find(proc=>metadata.get(proc.id)?.data?.contractId===contract.id||proc.chartData?.contractId===contract.id),owned=[...ledgers.values()].filter(ledger=>ledgerContract(ledger)===contract.id),ledgerIds=new Set(owned.map(ledger=>ledger.id)),roots=[...allRoots.values()].filter(root=>root.data?.chartContractId===contract.id||ledgerIds.has(root.data?.installmentId)||ledgerIds.has(root.data?.chartContractInstallmentId)||ledgerIds.has(root.data?.cardSettlementLedgerId)||ledgerIds.has(root.data?.chartProtocolInstallmentId)),progress=owned.map(ledger=>ledgerState.get(ledger.id)),ledgerPaid=combine(progress,'paid'),total=cents(d.amount);
   // Autorizado é só a compra no cartão aprovada pela operadora:
   // receiptPlan monthly/advance com bruto maior que zero quita a
   // dívida da paciente na hora, e o líquido vira repasse pendente.
   // Forecast (previsão transferida ao parcelamento), duplicado e
   // pagamento excluído não autorizam nada; as demais formas só
   // contam pelo caixa confirmado.
   const notAuthorized=root=>Boolean(root.data?.receiptForecastLedgerId||root.data?.duplicateOf||root.data?.paymentReversal);
   const authorized=roots.filter(root=>root.data?.receiptPlan?.mode!=='recurring').map(root=>{const value=root.data||{};if(notAuthorized(root))return 0;const creditApproved=['monthly','advance'].includes(value.receiptPlan?.mode)&&numeric(value.gross)>0;return creditApproved?cents(value.gross):confirmedCash(root,receipts).gross;});
   const recurring=roots.filter(root=>root.data?.receiptPlan?.mode==='recurring'&&!notAuthorized(root)).map(root=>recurringAuthorized(root.data));
   const received=authorized.some(value=>value===null)?null:authorized.reduce((sum,value)=>sum+value,0),recurringPaid=recurring.some(value=>value===null)?null:recurring.reduce((sum,value)=>sum+value,0);
   let paid=owned.length?ledgerPaid===null?received:Math.max(cents(ledgerPaid),received||0):received;
   if(paid!==null&&recurringPaid!==null)paid+=recurringPaid;
   if(!roots.length&&!owned.length){const corrected=[...reversedRoots.values()].some(root=>root.data?.chartContractId===contract.id);paid=total===0||corrected?0:null;}
   const revisedBalance=owned.some(row=>row.data?.collectionPlan?.ownerAdjusted)?combine(progress,'balance'):null;
   const recurringBalance=roots.filter(root=>root.data?.receiptPlan?.mode==='recurring'&&!notAuthorized(root)).reduce((sum,root)=>sum+(cents(root.data.gross)||0),0)-(recurringPaid||0);
   const balance=revisedBalance===null?(total===null||paid===null?null:Math.max(0,total-paid)/100):revisedBalance+Math.max(0,recurringBalance)/100;
   const recordedRoots=roots.filter(root=>numeric(root.data?.gross)>0);
   rows.push({id:contract.id,sourceType:'contract',contractId:contract.id,procedureId:d.procedureId||linkedProcedure?.id||null,installmentIds:[...ledgerIds],name:d.title||d.chartData?.name||'Contratação',performedOn:d.performedOn||d.contractedOn||null,total:total===null?null:total/100,paid:paid===null?null:paid/100,balance,cashReceived:cashFor(roots),registeredNet:recordedRoots.length?registeredNetFor(recordedRoots):total===0?0:null,paymentSource:owned.length?'installment':paid===null?'unknown':'contract',groupId:d.chartData?.groupId||null,groupName:d.chartData?.groupName||'',paymentLabel:labelFor(recordedRoots)});
  }
  for(const ledger of ledgers.values())if(!contracts.has(ledgerContract(ledger))&&!procedures.has(ledgerProcedure(ledger))){
   const d=ledger.data||{},progress=ledgerState.get(ledger.id),roots=rootsForLedger(ledger),confirmed=grossFor(roots),paid=progress.paid===null?null:Math.max(cents(progress.paid),confirmed||0),total=cents(progress.total),count=Number(d.contractInstallments||d.installments||0),method=String(d.paymentMethod||'').trim();
   rows.push({id:ledger.id,sourceType:'installment',procedureId:null,installmentIds:[ledger.id],name:ledger.contextDisplay?.label||d.contextSnapshot?.label||d.contextLabel||d.description||'Parcelamento',performedOn:d.saleDate||null,total:total===null?null:total/100,paid:paid===null?null:paid/100,cashReceived:cashFor(roots),registeredNet:registeredNetFor(roots),balance:d.collectionPlan?.ownerAdjusted?progress.balance:total===null||paid===null?null:Math.max(0,total-paid)/100,paymentSource:paid===null?'unknown':'installment',groupId:null,groupName:'',paymentLabel:[method,count?count+' parcelas':''].filter(Boolean).join(' · ')});
  }
  rows.sort((a,b)=>String(b.performedOn||'').localeCompare(String(a.performedOn||''))||a.id.localeCompare(b.id));
  const sum=key=>rows.reduce((n,row)=>n+(row[key]===null?0:cents(row[key])||0),0)/100,countUnknown=key=>rows.filter(row=>row[key]===null).length,total=sum('total'),paid=sum('paid'),balance=sum('balance'),unknownTotalCount=countUnknown('total'),unknownPaidCount=countUnknown('paid'),unknownBalanceCount=countUnknown('balance'),paidPercentage=unknownTotalCount||unknownPaidCount?null:total>0?Math.round(paid/total*10000)/100:rows.length&&balance===0?100:null;
  return {rows,count:rows.length,contractCount:contracts.size,procedureCount:procedures.size,installmentCount:ledgers.size,standaloneInstallmentCount:rows.filter(row=>row.sourceType==='installment').length,total,paid,balance,registeredNet:exactSum(rows.filter(row=>row.registeredNet!==null).map(row=>row.registeredNet)),unknownRegisteredNetCount:countUnknown('registeredNet'),cashReceived:exactSum(rows.filter(row=>row.cashReceived!==null).map(row=>row.cashReceived)),unknownCashCount:countUnknown('cashReceived'),unknownTotalCount,unknownPaidCount,unknownBalanceCount,paidPercentage};
 }
 globalThis.GeaneChartFinancialSummary={build};
})();
