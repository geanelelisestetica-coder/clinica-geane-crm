import {randomUUID,createHash} from 'node:crypto';
import {addContractServiceCredit,cancelContractServiceCredit,approveContractServiceCredit,contractSettlementBreakdown,normalizeContractSettlement} from './contract-settlements.js';
import {gunzipSync} from 'node:zlib';
import {buildFinanceState,validateFinanceData,validateFinanceSettings,validFinanceDay,financeExpenseOccurrence,addFinanceMonths,financeToday,recordExpensePayment,recordFinancePayment,replanFinanceInstallment,calculateFinanceInstallment,calculateFinanceReceipts,reverseFinancePayment,financeReversiblePayments,openFinanceInstallment,validateSplitPayment,cancelFinanceClubInstallment} from './finance-engine.js';
import {normalizePaymentSettings} from './payment-settings.js';
import {adjustFinanceInstallment,INSTALLMENT_TERMS,installmentValueAt,installmentValueChanges} from './finance-engine.js';
import {isRecurringReceipt,nextBusinessDay,updateRecurringCharge} from './recurring-payments.js';
import {prepareFinanceContext,readFinanceContexts} from './finance-context.js';
export {readFinanceContexts};
import {displayClinicText} from './display-content.js';
import {csvText} from './core.js';
import {buildFinanceReceivables} from './finance-receivables.js';
import {financialPatients,projectFinancialItems,procedureFinanceValues,crmFinancialSummary,installmentPatientLinks,financeCommercialRows} from './integration.js';
const safeCsvText=rows=>csvText(rows.map(row=>row.map(cell=>{if(typeof cell==='number'&&Number.isFinite(cell))return cell;const text=displayClinicText(String(cell??''));return /^[\s\u0000-\u001f]*[=+@-]/.test(text)?"'"+text:text;})));
const uuid=v=>typeof v==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v);
const fail=(message,status=400)=>{const e=new Error(message);e.status=status;throw e;};
const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const plain=v=>JSON.parse(JSON.stringify(v));
const fingerprint=v=>createHash('sha256').update(JSON.stringify(stable(v))).digest('hex');
const REVENUE_MONEY_FIELDS=['quoted','sale','gross','net','feeOverride'];
const RECEIPT_TERMS=['date','paymentMethod','gross','net','feeOverride','paymentSnapshot'];
const equal=(a,b)=>JSON.stringify(stable(a??null))===JSON.stringify(stable(b??null));
const fmtTermMoney=value=>typeof value==='number'&&Number.isFinite(value)?new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(value):'—';
const fmtTermDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)?value.slice(8,10)+'/'+value.slice(5,7)+'/'+value.slice(0,4):value??'—';
/** Diferenças das condições do parcelamento para o histórico clicável:
 * campo, rótulo e valor antigo → valor novo, em texto legível. */
function termChangeEntries(original,revised){
 const entries=[];
 const field=(name,label,format)=>{if(!equal(original[name],revised[name]))entries.push({field:name,label,from:format(original[name]),to:format(revised[name])});};
 field('total','Valor total',fmtTermMoney);
 field('downPayment','Entrada recebida',fmtTermMoney);
 field('installments','Quantidade de parcelas',value=>value??'—');
 field('paidCount','Parcelas pagas',value=>value??'—');
 field('firstDueOn','Primeiro vencimento',fmtTermDay);
 field('installmentValueOverride','Valor por parcela',value=>value===null||value===undefined?'Dividido igualmente':fmtTermMoney(value));
 const oldChanges=installmentValueChanges(original),newChanges=installmentValueChanges(revised);
 for(const change of newChanges){
  const previous=oldChanges.find(item=>item.fromNumber===change.fromNumber);
  if(!previous)entries.push({field:'installmentValueChanges',label:`Mensalidade a partir da ${change.fromNumber}ª parcela`,from:fmtTermMoney(change.fromNumber>1?installmentValueAt(revised,change.fromNumber-1):installmentValueAt(original,change.fromNumber)),to:fmtTermMoney(change.value)});
  else if(previous.value!==change.value)entries.push({field:'installmentValueChanges',label:`Mensalidade a partir da ${change.fromNumber}ª parcela`,from:fmtTermMoney(previous.value),to:fmtTermMoney(change.value)});
 }
 for(const change of oldChanges)if(!newChanges.some(item=>item.fromNumber===change.fromNumber))entries.push({field:'installmentValueChanges',label:`Mensalidade a partir da ${change.fromNumber}ª parcela`,from:fmtTermMoney(change.value),to:fmtTermMoney(installmentValueAt(revised,change.fromNumber))});
 return entries;
}
const monetaryRevenue=data=>REVENUE_MONEY_FIELDS.some(key=>typeof data?.[key]==='number'&&data[key]>0);
/** Stable identities let retries replay both sides of a linked receipt. */
export function financeReceiptIdentity(value){const hex=createHash('sha256').update('geane-receipt:'+value).digest('hex');return hex.slice(0,8)+'-'+hex.slice(8,12)+'-5'+hex.slice(13,16)+'-a'+hex.slice(17,20)+'-'+hex.slice(20,32);}
export function validateRevenueWrite(data,previous=null,{correctReceipt=false}={}){
 const normalized=validateFinanceData('revenue',data),old=previous?.data||null;
 if(/\bpermuta\b/i.test(normalized.paymentMethod||'')&&(Number(normalized.gross)>0||Number(normalized.net)>0))fail('Registre a permuta como compensação no contrato, sem entrada de caixa.');
 if(normalized.paymentReversal&&!old?.paymentReversal||old?.paymentReversal&&!equal(normalized.paymentReversal,old.paymentReversal))fail('Use a ação Excluir pagamento para corrigir este recebimento com histórico.');
 if(old?.chartProtocolInstallmentId&&['gross','net','paymentMethod','date','feeOverride'].some(key=>!equal(normalized[key],old[key])))fail('Registre os próximos pagamentos do Pix na aba Parcelas para manter o saldo do protocolo.');
 if(old?.chartContractId&&!equal(normalized.gross,old.gross))fail('Preserve o valor deste pagamento da contratação. Registre novos valores pelo parcelamento vinculado.');
 const receiptChanged=old&&[...REVENUE_MONEY_FIELDS,'date','paymentMethod','status'].some(key=>!equal(normalized[key],old[key]));
 const requiresPlan=Boolean(normalized.receiptPlan)||(!old&&monetaryRevenue(normalized))||(receiptChanged&&(monetaryRevenue(normalized)||monetaryRevenue(old)));
 if(requiresPlan&&(!normalized.paymentMethod?.trim()||!normalized.receiptPlan))fail('Escolha a forma de recebimento e, no crédito, se haverá antecipação.');
 if(old?.receiptPlan){
  if(!normalized.receiptPlan)fail('Mantenha o plano de recebimento deste lançamento.');
  const confirmations=old.receiptPlan.confirmations||{};
  if(!correctReceipt){
   for(const [index,date]of Object.entries(confirmations))if(normalized.receiptPlan.confirmations?.[index]!==date)fail('Os recebimentos já confirmados devem ser preservados.');
   if(Object.keys(confirmations).length&&(RECEIPT_TERMS.some(key=>!equal(normalized[key],old[key]))||['mode','installments'].some(key=>!equal(normalized.receiptPlan[key],old.receiptPlan[key]))))fail('Este lançamento já tem recebimentos confirmados. Preserve as condições e os valores originais.');
  }
 }
 for(const date of Object.values(normalized.receiptPlan?.confirmations||{}))if(date>financeToday())fail('A data de um recebimento confirmado não pode estar no futuro.');
 return normalized;
}
export function financeSavePayload({id,version,data,requestId,kind='revenue'},actor={},previous=null){
 return {id,kind,version,data:kind==='revenue'?validateRevenueWrite(data,previous):validateFinanceData(kind,data),requestId,fingerprint:fingerprint({action:'finance-save',body:{id,version,kind,data,requestId}}),actorName:actor.actorName||'Acesso aberto',eventId:randomUUID()};
}
const EXPENSE_FIELDS=['date','description','category','amount','status','paymentMethod','notes'];
const hasOccurrence=body=>body.occurrenceMonth!==undefined;
const recurrenceColumns=row=>{const recurrence=row.data?.recurrence;if(row.recurrenceDetached)return ['Mensal (mês preservado)',recurrence?(recurrence.mode==='infinite'?'Infinita':recurrence.months+' meses'):'Encerrada',row.occurrenceMonth];return recurrence?['Mensal',recurrence.mode==='infinite'?'Infinita':recurrence.months+' meses',row.recurrenceIndex??1]:['Não recorrente','',''];};
function preservedExpenseOverrides(root){
 const result={};
 for(const [month,patch]of Object.entries(root.data.recurrenceOverrides||{})){
  let effective=financeExpenseOccurrence(root,month)?.data;
  if(!effective&&validFinanceDay(root.data.date)){
   const offset=(Number(month.slice(0,4))-Number(root.data.date.slice(0,4)))*12+Number(month.slice(5,7))-Number(root.data.date.slice(5,7));
   effective={...root.data,date:addFinanceMonths(root.data.date,offset),status:'A pagar',...patch};
  }
  // Saved months are financial history. Freeze their inherited values before
  // changing the series so a paid month keeps its original amount and date.
  result[month]=Object.fromEntries(EXPENSE_FIELDS.map(key=>[key,(effective||patch)[key]??null]));
 }
 return result;
}
function validateOccurrenceRequest(body){
 if(body.kind!=='expense'||!uuid(body.id)||typeof body.occurrenceMonth!=='string'||!validFinanceDay(body.occurrenceMonth+'-01')||body.occurrenceMonth<'2020-01'||body.occurrenceMonth>'2200-12')fail('Escolha um mês válido da despesa recorrente.');
 if(!body.data||typeof body.data!=='object'||Array.isArray(body.data))fail('Confira os dados da despesa deste mês.');
 // Recurrences may continue beyond the initial-entry date limit. Validate the
 // monthly date separately while keeping every other expense rule unchanged.
 if(Object.hasOwn(body.data,'date')&&(!validFinanceDay(body.data.date)||body.data.date.slice(0,7)!==body.occurrenceMonth))fail('A data da despesa deve permanecer no mês da recorrência.');
 validateFinanceData('expense',{...body.data,date:null,recurrence:null,recurrenceOverrides:undefined});
}
const download=(data,name,type)=>new Response(data,{headers:{'Content-Type':type,'Content-Disposition':`attachment; filename="${name}"`,'Cache-Control':'no-store'}});
export async function readFinance(db,options={}){
 const [items,settings,sources,people,records,procedures,quotes,proposals=[],deletedBudgetLinks=[]]=await db.transaction([
  db`SELECT id,kind,version,data,source_id,source_sheet,source_row,archived,created_at,updated_at FROM geane_sheet.finance_items ORDER BY created_at,id`,
  db`SELECT version,value FROM geane_sheet.finance_settings WHERE id='main'`,
  db`SELECT id,name,sha256,coverage-'nonemptyCellCoverage' AS coverage,imported_at FROM geane_sheet.finance_sources ORDER BY imported_at,id`,
  db`SELECT p.id,p.primary_record_id,p.identity_name,p.identity_phone,to_jsonb(p)->>'merged_into' AS merged_into FROM geane_sheet.people p ORDER BY p.id`,
  db`SELECT id,person_id,cells,archived,merged_into FROM geane_sheet.records ORDER BY created_at,id`,
  db`SELECT id,person_id,procedure_key,performed_on::text AS performed_on,amount,status FROM geane_sheet.relationship_procedures ORDER BY id`,
  db`SELECT id,person_id,presented_on::text AS presented_on,procedure_name,procedure_key,amount,status FROM geane_sheet.relationship_quotes ORDER BY id`,
  db`SELECT id,person_id,kind,data,version,archived,created_at FROM geane_sheet.patient_chart_entries WHERE kind='budget' OR kind='planning' AND data->>'mode'='procedure-plan' ORDER BY created_at,id`,
  db`SELECT person_id,result->'contractIds' AS "contractIds",result->'procedureIds' AS "procedureIds" FROM geane_sheet.patient_chart_requests WHERE operation='patient-chart-remove-budget' AND (result ? 'contractIds' OR result ? 'procedureIds')`,
 ],{readOnly:true,isolationLevel:'RepeatableRead'});
 const config=plain(settings[0]?.value||{}),chosen=options.month??config.selectedMonth;
 const contextIds=[...new Set(items.filter(item=>['protocol','club'].includes(item.data?.context?.type)).map(item=>item.data.context.id))],contextProcedures=[...new Set([...(procedures||[]).map(row=>row.id),...items.filter(item=>item.kind==='installment').map(item=>item.data?.chartProcedureId||(item.data?.context?.type==='procedure'?item.data.context.id:null)).filter(Boolean)])];
 // Both optional reads depend only on the transaction result, not on each other.
 const [contracts,contextEntries]=await Promise.all([
  db`SELECT id,person_id,kind,data,version,archived FROM geane_sheet.patient_chart_entries WHERE kind='contract' UNION ALL SELECT DISTINCT (result->>'id')::uuid,person_id,'contract','{"status":"cancelled"}'::jsonb,0,true FROM geane_sheet.patient_chart_requests WHERE operation='patient-chart-remove-contract' ORDER BY id`,
  contextIds.length||contextProcedures.length?db`SELECT id,person_id,kind,data,archived FROM geane_sheet.patient_chart_entries WHERE id=ANY(${contextIds}::uuid[]) OR kind='procedure-detail' AND data->>'procedureId'=ANY(${contextProcedures}::text[])`:[],
 ]);
 const patients=financialPatients(plain(people||[]),plain(records||[])),projected=projectFinancialItems(plain(items),{patients,procedures:plain(procedures||[]),contracts:plain(contracts),contextEntries:plain(contextEntries)});
 const commercialRows=financeCommercialRows(projected,{entries:plain(proposals),contracts:plain(contracts),quotes:plain(quotes||[]),procedures:plain(procedures||[]),contextEntries:plain(contextEntries),deletedBudgetLinks:plain(deletedBudgetLinks),patients,today:options.today||financeToday()});
 const state=buildFinanceState(projected,config,{...options,reportMonth:chosen,commercialRows});
 const crmQuotes=commercialRows.filter(row=>row.source!=='finance').map(row=>({presented_on:row.date,amount:row.quoted,closedAmount:row.sale,status:row.sale>0?'closed':'open'}));
 return {...state,...(options.includeCommercialRows?{commercialRows}:{}),receivables:buildFinanceReceivables(state),patients,installmentPatientLinks:installmentPatientLinks(projected),crmSummary:crmFinancialSummary({quotes:crmQuotes,procedures:plain(procedures||[]),year:state.year,month:state.month,today:state.today}),settingsVersion:settings[0]?.version??0,sources:plain(sources),integrationPolicy:{commercialMetrics:'financial-records-and-presented-quotes',unlinkedHistoricalExcluded:true,crmQuotesAreCash:false}};
}
export async function readPaymentSettings(db){
 const [row]=await db`SELECT version,value FROM geane_sheet.finance_settings WHERE id='main'`;
 return {settings:normalizePaymentSettings(row?.value?.paymentSettings||{}),version:row?.version??0};
}
const correctionPayload=(row,data,requestId,actor,requestFingerprint)=>({id:row.id,kind:row.kind,version:row.version,data,requestId,fingerprint:requestFingerprint||fingerprint({id:row.id,version:row.version,data,requestId}),actorName:actor.actorName||'Equipe',eventId:randomUUID()});
async function priorFinanceCorrection(db,requestId,requestFingerprint){const [prior]=await db`SELECT fingerprint,result FROM geane_sheet.finance_requests WHERE id=${requestId}::uuid`;if(!prior)return null;if(prior.fingerprint!==requestFingerprint)fail('Identificador já usado. Reabra o formulário.');return {result:{...prior.result,replayed:true}};}
async function applyFinanceCorrection(db,{main,operations=[],personId,reason}){const [row]=await db`SELECT geane_sheet.apply_finance_correction(${JSON.stringify({main,operations,personId,reason})}::jsonb) AS result`;return {result:row.result};}
async function mutateCardSettlement(db,body,actor){
 const requestFingerprint=fingerprint({action:'finance-card-settlement',body});
 const prior=await priorFinanceCorrection(db,body.requestId,requestFingerprint);if(prior)return prior;
 const [root]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE id=${body.id}::uuid`;
 if(!root||root.archived||root.kind!=='revenue'||root.data.paymentReversal||root.data.duplicateOf||root.data.receiptForecastLedgerId||!['monthly','advance'].includes(root.data.receiptPlan?.mode))fail('Controle de repasses não encontrado.',404);
 if(root.version!==body.version){
  const replay=await priorFinanceCorrection(db,body.requestId,requestFingerprint);if(replay)return replay;
  fail('Os repasses mudaram em outra janela. Atualize antes de salvar.',409);
 }
 const data=plain(root.data),plan=data.receiptPlan;
 if(!plan.calendar)plan.calendar=calculateFinanceReceipts(data).map(receipt=>({dueOn:receipt.dueOn,expectedNet:receipt.net,...(receipt.receivedOn?{receivedNet:receipt.net}:{})}));
 if(body.purchaseOn!==undefined)data.date=body.purchaseOn;
 else{
  const entry=plan.calendar[body.number-1];if(!entry)fail('Repasse não encontrado.',404);
  if(body.dueOn!==undefined)entry.dueOn=body.dueOn;
  if(body.expectedNet!==undefined)entry.expectedNet=body.expectedNet;
  if(body.advance!==undefined)entry.advance=body.advance;
  if(body.dueOn===null&&body.advance===true)entry.dueOn=nextBusinessDay(data.date);
  if(body.receivedOn!==undefined){
   plan.confirmations={...plan.confirmations,[body.number]:body.receivedOn};
   entry.receivedNet=body.receivedNet;
   // Divergência entre líquido previsto e recebido: classificada, nunca
   // presumida como taxa, e sem alterar a dívida da paciente (§11).
   if(body.divergenceReason!==undefined)entry.divergenceReason=body.divergenceReason||null;
   if(body.divergenceKind!==undefined)entry.divergenceKind=body.divergenceKind||null;
  }
 }
 data.status=Object.keys(plan.confirmations||{}).length===plan.calendar.length?'Recebido':'A receber';
 if(!data.paymentSnapshot&&data.feeOverride==null)data.net=plan.calendar.reduce((total,row)=>total+Math.round((row.expectedNet??row.receivedNet??0)*100),0)/100;
 validateFinanceData('revenue',data);
 const [row]=await db`SELECT geane_sheet.apply_finance('save',${JSON.stringify(correctionPayload(root,data,body.requestId,actor,requestFingerprint))}::jsonb) AS result`;
 return {result:row.result};
}
async function mutateRecurringCharge(db,body,actor){
 const requestFingerprint=fingerprint({action:'finance-recurring-charge',body}),prior=await priorFinanceCorrection(db,body.requestId,requestFingerprint);if(prior)return prior;
 const [root]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE id=${body.id}::uuid`;
 if(!root||root.archived||root.kind!=='revenue'||root.data.paymentReversal||!isRecurringReceipt(root.data))fail('Receita recorrente não encontrada.',404);
 if(root.version!==body.version){const replay=await priorFinanceCorrection(db,body.requestId,requestFingerprint);if(replay)return replay;fail('A cobrança mudou em outra janela. Atualize antes de salvar.',409);}
 if(body.operation==='charge'||body.operation==='purchase'){
  if(root.data.chartContractId){const [contract]=await db`SELECT data->>'status' AS status FROM geane_sheet.patient_chart_entries WHERE id=${root.data.chartContractId}::uuid AND person_id=${root.data.personId}::uuid`;if(contract?.status==='cancelled')fail('A venda foi cancelada. Confira os repasses das cobranças já aprovadas.',409);}
  if(String(root.data.status??'').trim().toLowerCase()==='cancelado')fail('A venda foi cancelada. Confira o histórico das cobranças.',409);
 }
 const data=body.operation==='purchase'?{...root.data,date:body.purchaseOn}:updateRecurringCharge(root.data,body,financeToday());
 validateFinanceData('revenue',data);
 const [row]=await db`SELECT geane_sheet.apply_finance('save',${JSON.stringify(correctionPayload(root,data,body.requestId,actor,requestFingerprint))}::jsonb) AS result`;
 return {result:row.result};
}
async function mutatePaymentCorrection(db,action,body,actor){
 const requestFingerprint=fingerprint({action,body}),prior=await priorFinanceCorrection(db,body.requestId,requestFingerprint);if(prior)return prior;
 const [selected]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE id=${body.id}::uuid`;if(!selected)fail('O pagamento não foi encontrado.',404);
 if(action!=='finance-receipt-unconfirm'&&(selected.data?.receiptPlan?.calendar||selected.data?.cardSettlementLedgerId||selected.data?.cardSettlementRootId))fail('Use o controle de repasses do cartão para corrigir o depósito.');
 if(selected.version!==body.version){const completed=await priorFinanceCorrection(db,body.requestId,requestFingerprint);if(completed)return completed;fail('O pagamento mudou em outra janela. Atualize antes de corrigir.',409);}
 if(action==='finance-receipt-unconfirm'){
  if(selected.kind!=='revenue'||selected.data.paymentReversal||!selected.data.receiptPlan?.confirmations?.[String(body.number)])fail('Esta entrada no caixa não está mais confirmada. Atualize os recebimentos.');
  if(selected.data.receiptPlan.mode==='immediate')fail('Use Excluir pagamento à vista para reabrir o saldo da paciente.');
  const confirmations={...selected.data.receiptPlan.confirmations},receivedOn=confirmations[String(body.number)];delete confirmations[String(body.number)];
  const plan=plain(selected.data.receiptPlan),entry=plan.calendar?.[body.number-1],receivedNet=entry?.receivedNet;
  if(entry)delete entry.receivedNet;
  const data={...selected.data,status:'A receber',receiptPlan:{...plan,confirmations},receiptConfirmationCorrections:[...(selected.data.receiptConfirmationCorrections||[]),{id:body.requestId,number:body.number,receivedOn,...(receivedNet!==undefined?{receivedNet}:{}),on:financeToday(),reason:body.reason}]};validateFinanceData('revenue',data);
  return applyFinanceCorrection(db,{main:correctionPayload(selected,data,body.requestId,actor,requestFingerprint),personId:selected.data.personId||null,reason:body.reason});
 }
 let ledger=selected.kind==='installment'?selected:null,receipt=selected.kind==='revenue'?selected:null;
 if(action==='finance-payment-reverse'&&!ledger||action==='finance-receipt-reverse'&&!receipt)fail('Escolha o pagamento ou a parcela que deseja corrigir.');
 if(receipt){if(receipt.data.paymentReversal)fail('Este pagamento já foi excluído. Consulte o histórico.');const ledgerId=receipt.data.installmentId||receipt.data.chartProtocolInstallmentId||receipt.data.chartContractInstallmentId;if(ledgerId)[ledger]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE id=${ledgerId}::uuid`;else [ledger]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE kind='installment' AND data->>'initialReceiptId'=${receipt.id} LIMIT 1`;}
 if(!ledger){const data={...receipt.data,paymentReversal:{id:body.requestId,on:financeToday(),reason:body.reason}};return applyFinanceCorrection(db,{main:correctionPayload(receipt,data,body.requestId,actor,requestFingerprint),personId:receipt.data.personId||null,reason:body.reason});}
 if(ledger.kind!=='installment')fail('O parcelamento do recebimento não foi encontrado.',409);if(body.ledgerVersion!==undefined&&body.ledgerVersion!==ledger.version)fail('O parcelamento mudou. Atualize antes de corrigir.',409);
 let selector={paymentId:body.paymentId,legacyNumber:body.legacyNumber,legacyDownPayment:body.legacyDownPayment};
 if(receipt||body.receiptId){const id=receipt?.id||body.receiptId,payment=financeReversiblePayments(ledger.data).find(row=>row.receiptId===id);if(payment)selector=payment.historical?{legacyNumber:payment.number,legacyDownPayment:payment.kind==='down-payment'}:{paymentId:payment.id};else if(receipt?.data.installmentReceipt?.startsWith('installment:'))selector={legacyNumber:Number(receipt.data.installmentReceipt.split(':')[1])};else if(receipt?.data.installmentReceipt?.startsWith('down-payment:')||ledger.data.initialReceiptId===id)selector={legacyDownPayment:true};else fail('Este recebimento não corresponde a uma parcela identificada do controle. Confira o histórico.');}
 const correction=reverseFinancePayment(ledger.data,{...selector,reversalId:body.requestId,reason:body.reason,reopenedDueOn:body.reopenedDueOn},financeToday()),payment=correction.payment,receiptIds=[payment.receiptId,correction.historical&&payment.kind==='down-payment'?ledger.data.initialReceiptId:null].filter(uuid),linked=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE kind='revenue' AND (id=ANY(${receiptIds}::uuid[]) OR data->>'installmentId'=${ledger.id})`;
 const targets=linked.filter(row=>receiptIds.includes(row.id)||correction.historical&&(payment.kind==='installment'?row.data.installmentReceipt==='installment:'+payment.number:row.data.installmentReceipt?.startsWith('down-payment:'))),operations=[];
 for(const row of targets){if(receipt&&row.id===receipt.id&&row.version!==receipt.version)fail('O recebimento mudou em outra janela. Atualize antes de corrigir.',409);const marker={id:body.requestId,on:financeToday(),reason:body.reason,ledgerId:ledger.id,paymentId:payment.id},data={...row.data,paymentReversal:marker},saveId=financeReceiptIdentity(body.requestId+':reverse:'+row.id);operations.push({op:'save',payload:correctionPayload(row,data,saveId,actor)});const primary=Number(row.data.sale||0)>0||row.data.crmProcedureId||row.id===row.data.chartContractId;if(!primary&&!row.archived){const requestId=financeReceiptIdentity(body.requestId+':archive:'+row.id);operations.push({op:'archive',payload:{id:row.id,kind:'revenue',version:row.version+1,archived:true,requestId,fingerprint:fingerprint({requestId,id:row.id,archived:true}),eventId:randomUUID(),actorName:actor.actorName||'Equipe'}});}}
 return applyFinanceCorrection(db,{main:correctionPayload(ledger,correction.data,body.requestId,actor,requestFingerprint),operations,personId:ledger.data.personId||null,reason:body.reason});
}
async function mutatePaymentConfiguration(db,body,actor){
 const requestFingerprint=fingerprint({action:'finance-payment-settings',body}),[prior]=await db`SELECT fingerprint,result FROM geane_sheet.finance_requests WHERE id=${body.requestId}::uuid`;
 if(prior){if(prior.fingerprint!==requestFingerprint)fail('Identificador já usado. Reabra o formulário.');return {result:{...prior.result,replayed:true}};}
 const [row]=await db`SELECT version,value FROM geane_sheet.finance_settings WHERE id='main'`,settings={...(row?.value||{}),year:row?.value?.year??Number(financeToday().slice(0,4)),paymentSettings:normalizePaymentSettings(body.settings)};
 validateFinanceSettings(settings);
 const payload={version:body.version,settings,requestId:body.requestId,fingerprint:requestFingerprint,actorName:actor.actorName||'Acesso aberto',eventId:randomUUID()};
 const [saved]=await db`SELECT geane_sheet.apply_finance(${'settings'},${JSON.stringify(payload)}::jsonb) AS result`;return {result:saved.result};
}
async function mutateExpensePayment(db,body,actor){
 const requestFingerprint=fingerprint({action:'finance-expense-payment',body});
 const prior=await priorFinanceCorrection(db,body.requestId,requestFingerprint);
 if(prior)return prior;
 const [root]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE id=${body.id}::uuid`;
 if(!root||root.kind!=='expense')fail('Despesa não encontrada.',404);
 if(root.version!==body.version){
  const completed=await priorFinanceCorrection(db,body.requestId,requestFingerprint);
  if(completed)return completed;
  fail('A despesa mudou em outra janela. Atualize antes de registrar o pagamento.',409);
 }
 const data=recordExpensePayment(root,{...body,paymentId:body.requestId});
 const payload=correctionPayload(root,data,body.requestId,actor,requestFingerprint);
 const [saved]=await db`SELECT geane_sheet.apply_finance(${'save'},${JSON.stringify(payload)}::jsonb) AS result`;
 return {result:saved.result};
}
async function assertProcedureCanCollect(db,procedureId){
 if(!procedureId)return;
 const [procedure]=await db`SELECT status FROM geane_sheet.relationship_procedures WHERE id=${procedureId}::uuid`;
 if(procedure?.status==='cancelled')fail('O procedimento foi cancelado. Consulte o histórico dos pagamentos confirmados.',409);
}
async function mutateInstallmentCollection(db,action,body,actor){
 const requestFingerprint=fingerprint({action,body}),[prior]=await db`SELECT fingerprint,result FROM geane_sheet.finance_requests WHERE id=${body.requestId}::uuid`;
 if(prior){if(prior.fingerprint!==requestFingerprint)fail('Identificador já usado. Reabra o formulário.');return {result:{...prior.result,replayed:true}};}
 const [root]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE id=${body.id}::uuid`;
 if(!root||root.kind!=='installment')fail('Parcelamento não encontrado.',404);if(root.data?.cardSettlementRootId)fail('Confirme o depósito em Repasses do cartão.');if(root.archived)fail('Restaure o parcelamento antes de alterar pagamentos.');if(root.version!==body.version){const [completed]=await db`SELECT fingerprint,result FROM geane_sheet.finance_requests WHERE id=${body.requestId}::uuid`;if(completed){if(completed.fingerprint!==requestFingerprint)fail('Identificador já usado. Reabra o formulário.');return {result:{...completed.result,replayed:true}};}fail('O parcelamento mudou em outra janela. Atualize antes de salvar.',409);}
 const receiptId=financeReceiptIdentity(root.id+':payment:'+body.requestId),payment=action==='finance-payment';
 // Pagamento combinado: cada parte vira uma linha de receita com a sua forma,
 // e o parcelamento registra um pagamento por parte, com o método de cada uma.
 const parts=payment&&body.additionalReceipts?.length?[body.receiptData,...body.additionalReceipts]:[body.receiptData];
 const partMethod=part=>part.paymentSnapshot?.methodName||part.paymentMethod||'Outro';
 const paymentIds=[body.requestId,financeReceiptIdentity(body.requestId+':part:2')];
 const receiptIds=[receiptId,financeReceiptIdentity(root.id+':payment:'+body.requestId+':part:2')];
 if(payment){
  if(typeof body.amount!=='number'||!body.receiptData)fail('O recebimento deve corresponder exatamente ao valor realmente pago.');
  if(parts.length>1)validateSplitPayment(parts,body.amount);
  else if(body.receiptData.gross!==body.amount)fail('O recebimento deve corresponder exatamente ao valor realmente pago.');
  for(const part of parts)if(part.receiptPlan?.mode==='immediate'&&!part.receiptPlan.confirmations?.['1'])fail('Confirme a data real de recebimento deste pagamento à vista.');
 }
 let data=root.data;
 if(payment){
  for(const [index,part] of parts.entries())data=recordFinancePayment(data,{amount:part.gross,paidOn:part.date,paymentId:paymentIds[index],receiptId:receiptIds[index],method:partMethod(part)},financeToday());
  if(body.replan)data=replanFinanceInstallment(data,body.replan,financeToday());
 }else if(action==='finance-club-cancel'){
  // Cancelar clube: encerra e cancela parcelas futuras, mantendo
  // pagamentos, devoluções e histórico (termHistory clicável).
  const before=calculateFinanceInstallment(root.data,financeToday());
  data=cancelFinanceClubInstallment(root.data,{reason:body.reason},financeToday());
  data.termHistory=[...(data.termHistory||[]),{id:body.requestId,on:financeToday(),at:financeToday()+'T'+new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date()),by:actor.actorId??actor.id??null,byName:actor.actorName||actor.name||'Equipe',changes:[
   {field:'clubStatus',label:'Clube',from:'Ativo',to:'Cancelado'},
   {field:'futureInstallments',label:'Parcelas futuras',from:String(data.clubCancellation.cancelledInstallments.length),to:'0 (canceladas)'},
   {field:'balance',label:'Saldo a cobrar',from:before.balance??'—',to:0}
  ]}];
  data=validateFinanceData('installment',data);
 }else{
  // Renegociação (§12): só o calendário em aberto é substituído; o
  // anterior fica em closedSchedules e a mudança entra no histórico
  // clicável, com quem alterou e quando. Pagamentos anteriores e
  // procedimentos contratados não mudam.
  const before=calculateFinanceInstallment(root.data,financeToday());
  data=replanFinanceInstallment(root.data,body,financeToday());
  const after=calculateFinanceInstallment(data,financeToday());
  data.termHistory=[...(data.termHistory||[]),{id:body.requestId,on:financeToday(),at:financeToday()+'T'+new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date()),by:actor.actorId??actor.id??null,byName:actor.actorName||actor.name||'Equipe',changes:[
   {field:'installments',label:'Parcelas restantes',from:String(Math.max(0,(before.installments??0)-(before.paidCount??0))),to:String(Math.max(0,(after.installments??0)-(after.paidCount??0)))},
   {field:'firstDueOn',label:'Primeiro vencimento',from:before.nextDueOn||'—',to:after.nextDueOn||'—'},
   {field:'balance',label:'Saldo renegociado',from:before.balance??'—',to:after.balance??'—'},
   ...(body.paymentMethod&&body.paymentMethod!==root.data.paymentMethod?[{field:'paymentMethod',label:'Forma de pagamento',from:root.data.paymentMethod||'Não informada',to:body.paymentMethod}]:[])
  ]}];
  data=validateFinanceData('installment',data);
 }
 const prepared=await prepareFinanceContext(db,data,root,body,actor);data=prepared.data;
 if(data.chartContractId){
  const [contract]=await db`SELECT data FROM geane_sheet.patient_chart_entries WHERE id=${data.chartContractId}::uuid AND kind='contract'`;
  if(contract?.data?.status==='cancelled')fail('A contratação foi cancelada.',409);
  await assertProcedureCanCollect(db,contract?.data?.procedureId);
 }else await assertProcedureCanCollect(db,data.chartProcedureId);
 const payload={id:root.id,kind:'installment',version:body.version,data,requestId:body.requestId,fingerprint:requestFingerprint,actorName:actor.actorName||'Acesso aberto',eventId:randomUUID()};
 if(!payment){
  const queries=[];if(prepared.catalogPayload)queries.push(db`SELECT geane_sheet.apply_clinic_catalog(${JSON.stringify(prepared.catalogPayload)}::jsonb) AS result`);
  queries.push(db`SELECT geane_sheet.apply_finance(${'save'},${JSON.stringify(payload)}::jsonb) AS result`);
  if(action==='finance-club-cancel'&&data.personId){
   // Encerra junto o contrato/plano do clube na ficha, na mesma
   // transação: sem isso o clube continuava ativo em Planos.
   const linked=await db`SELECT id,person_id,kind,version,data FROM geane_sheet.patient_chart_entries WHERE person_id=${data.personId}::uuid AND NOT archived AND ((kind='contract' AND (id::text=${data.chartContractId||''} OR id::text=${data.context?.id||''})) OR (kind='planning' AND data->>'mode'='botox-club' AND data->>'installmentId'=${root.id}))`;
   for(const entry of linked){
    if(entry.data?.status==='cancelled')continue;
    const notes=[entry.data?.notes,'Clube cancelado em '+financeToday()+': '+String(body.reason||'').trim()].filter(Boolean).join('\n');
    const chartPayload={personId:data.personId,id:entry.id,version:entry.version,kind:entry.kind,data:{...entry.data,status:'cancelled',notes},requestId:financeReceiptIdentity(body.requestId+':club-cancel:'+entry.id),fingerprint:fingerprint({action,entryId:entry.id,requestId:body.requestId}),eventId:randomUUID(),actorName:actor.actorName||'Acesso aberto',actorId:uuid(actor.actorId)?actor.actorId:null};
    queries.push(db`SELECT geane_sheet.apply_patient_chart(${'patient-chart-save'},${JSON.stringify(chartPayload)}::jsonb) AS result`);
   }
  }
  const result=await db.transaction(queries);return {result:result[prepared.catalogPayload?1:0][0].result};
 }
 const receipts=parts.map((part,index)=>{
  const receiptData={...part,patient:root.data.patient||'',procedure:root.data.description||'',sale:0,quoted:0,installmentId:root.id,installmentReceipt:'payment:'+body.requestId+(index?':part:'+(index+1):''),installmentPaymentId:paymentIds[index]};
  for(const key of ['personId','chartProcedureId','chartContractId']){if(root.data[key])receiptData[key]=root.data[key];else delete receiptData[key];}
  for(const key of ['context','contextLabel','contextSnapshot'])if(data[key])receiptData[key]=data[key];
  delete receiptData.crmProcedureId;delete receiptData.chartPaymentSplit;delete receiptData.chartProtocolInstallmentId;delete receiptData.chartContractInstallmentId;delete receiptData.additionalReceipts;
  return financeSavePayload({id:receiptIds[index],version:0,kind:'revenue',data:receiptData,requestId:financeReceiptIdentity(body.requestId+':receipt'+(index?':part:'+(index+1):''))},actor);
 });
 const queries=[];if(prepared.catalogPayload)queries.push(db`SELECT geane_sheet.apply_clinic_catalog(${JSON.stringify(prepared.catalogPayload)}::jsonb) AS result`);queries.push(db`SELECT geane_sheet.apply_finance(${'save'},${JSON.stringify(payload)}::jsonb) AS result`,...receipts.map(receipt=>db`SELECT geane_sheet.apply_finance(${'save'},${JSON.stringify(receipt)}::jsonb) AS result`));const results=await db.transaction(queries),offset=prepared.catalogPayload?1:0;
 return {result:{...results[offset][0].result,receipt:results[offset+1][0].result,...(receipts.length>1?{additionalReceipts:[results[offset+2][0].result]}:{}),paymentAmount:body.amount,balance:calculateFinanceInstallment(data).balance}};
}

const CONTRACT_SETTLEMENT_ACTIONS=new Set(['finance-contract-credit','finance-contract-settlement','finance-contract-open']);
async function mutateContractSettlement(db,action,body,actor){
 const requestFingerprint=fingerprint({action,body}),prior=await priorFinanceCorrection(db,body.requestId,requestFingerprint);
 if(prior)return prior;
 const [root]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE id=${body.id}::uuid`;
 if(!root||root.kind!=='installment'||root.archived||!root.data?.personId||!root.data?.context)fail('Escolha um saldo ativo, vinculado à ficha e à contratação.',404);
 if(root.data.cardSettlementRootId)fail('Este saldo é de repasses da operadora. Use Repasses do cartão.');
 if(root.version!==body.version){const replay=await priorFinanceCorrection(db,body.requestId,requestFingerprint);if(replay)return replay;fail('O saldo mudou em outra janela. Atualize antes de salvar.',409);}
 const prepared=await prepareFinanceContext(db,root.data,root,body,actor),today=financeToday();
 let data={...prepared.data,...root.data};
 if(data.chartContractId){
  const [contract]=await db`SELECT data,archived FROM geane_sheet.patient_chart_entries WHERE id=${data.chartContractId}::uuid AND kind='contract' AND person_id=${data.personId}::uuid`;
  if(!contract||contract.archived||contract.data?.status==='cancelled')fail('A contratação não está disponível para pagamentos.',409);
  await assertProcedureCanCollect(db,contract.data.procedureId);
 }else await assertProcedureCanCollect(db,data.chartProcedureId);
 const receipts=[];
 if(action==='finance-contract-open'){
  if(data.collectionPlan?.mode!=='open'&&(data.context?.type==='club'||data.contextSnapshot?.catalogType==='annual-club'))fail('Mantenha o calendário do clube para preservar a contagem das mensalidades. Você pode registrar pagamentos parciais e permutas.');
  data=openFinanceInstallment(data,{dueOn:body.dueOn??null},today);
 }else if(action==='finance-contract-credit'){
  data=body.cancelCreditId?cancelContractServiceCredit(data,{id:body.cancelCreditId,reason:body.reason},today):addContractServiceCredit(data,{...body.credit,id:financeReceiptIdentity(body.requestId+':service-credit')},today);
 }else{
  const parts=normalizeContractSettlement(body.components,today);
  for(const [index,part] of parts.entries()){
   const paymentId=financeReceiptIdentity(body.requestId+':settlement:'+index);
   if(part.kind==='barter'){
    const creditId=part.creditId||financeReceiptIdentity(paymentId+':service-credit');
    if(!part.creditId)data=addContractServiceCredit(data,{id:creditId,label:part.label,amount:part.amount,recordedOn:part.paidOn},today);
    data=recordFinancePayment(data,{...part,creditId,paymentId,receiptId:null},today);
    continue;
   }
   const receiptId=financeReceiptIdentity(paymentId+':receipt'),card=part.kind==='card';
   data=recordFinancePayment(data,{...part,paymentId,receiptId},today);
   const receiptData={patient:data.patient||'',procedure:data.description||'',personId:data.personId,date:part.paidOn,
    paymentMethod:part.method,gross:part.amount,net:part.net,sale:0,quoted:0,status:card?'A receber':'Recebido',
    installmentId:root.id,installmentReceipt:'payment:'+paymentId,installmentPaymentId:paymentId,
    receiptPlan:{version:1,mode:card?part.mode:'immediate',installments:card?part.installments:1,confirmations:card?{}:{1:part.paidOn},...(part.firstDueOn?{firstDueOn:part.firstDueOn}:{})}};
   for(const key of ['chartProcedureId','chartContractId','context','contextLabel','contextSnapshot'])if(data[key])receiptData[key]=data[key];
   receipts.push(financeSavePayload({id:receiptId,version:0,kind:'revenue',data:receiptData,requestId:financeReceiptIdentity(paymentId+':receipt-request')},actor));
  }
 }
 const payload=correctionPayload(root,validateFinanceData('installment',data),body.requestId,actor,requestFingerprint),queries=[];
 if(prepared.catalogPayload)queries.push(db`SELECT geane_sheet.apply_clinic_catalog(${JSON.stringify(prepared.catalogPayload)}::jsonb) AS result`);
 const offset=queries.length;
 queries.push(db`SELECT geane_sheet.apply_finance('save',${JSON.stringify(payload)}::jsonb) AS result`);
 for(const receipt of receipts)queries.push(db`SELECT geane_sheet.apply_finance('save',${JSON.stringify(receipt)}::jsonb) AS result`);
 const result=await db.transaction(queries);
 return {result:{...result[offset][0].result,balance:calculateFinanceInstallment(data,today).balance}};
}

const DEPOSIT_METHODS=['Pix','Dinheiro','Transferência','Boleto','Cartão de débito'];
const REFUND_METHODS=['Pix','Transferência','Dinheiro'];
const CREDIT_ORIGINS=['deposit','indication','bonus','voucher','barter','refund','transfer','overpayment','cancellation','other'];
const moneyCents=value=>Math.round((Number(value)+Number.EPSILON)*100);
const moneyAdd=(...values)=>values.reduce((sum,value)=>sum+moneyCents(value),0)/100;
/** A carteira da paciente é um parcelamento de saldo livre (plano aberto):
 * o total acumula os depósitos e cada crédito vive em settlementCredits,
 * o mesmo registro compartilhado com o Planejamento (§16). Sem calendário,
 * sem vencimento automático e sem duplicar receita ao usar o crédito. */
function walletLedgerBase({id,personId,patient,today}){
 return {personId,patient,description:'Carteira da paciente',saleDate:today,total:0,downPayment:0,installments:null,paidCount:0,firstDueOn:null,walletOf:personId,walletLedger:true,context:{type:'wallet',id},contextLabel:'Carteira da paciente',contextSnapshot:{type:'wallet',id,label:'Carteira da paciente'},
  collectionPlan:{version:1,mode:'open',baselineReceived:0,paidCountAtPlanStart:0,allocationStart:0,payments:[],entries:[],entitlementAmounts:[0],entitlementPaidBaseline:0,entitlementPaidCount:0,entitlementPaidAtConversion:0,originalTerms:{installments:null,paidCount:0,downPayment:0,firstDueOn:null,installmentValue:null,installmentNumberOffset:0}},
  settlementCredits:[]};
}
async function findWalletLedger(db,personId){
 const rows=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items`;
 return (rows||[]).find(row=>row.kind==='installment'&&!row.archived&&row.data?.walletLedger===true&&row.data?.walletOf===personId)||null;
}
async function mutatePatientDeposit(db,body,actor){
 const requestFingerprint=fingerprint({action:'finance-patient-deposit',body}),prior=await priorFinanceCorrection(db,body.requestId,requestFingerprint);
 if(prior)return prior;
 const today=financeToday();
 if(!uuid(body.personId))fail('Escolha uma paciente válida para o depósito.');
 if(typeof body.amount!=='number'||!Number.isFinite(body.amount)||body.amount<=0||moneyCents(body.amount)/100!==body.amount)fail('Informe o valor do depósito, maior que zero, com até duas casas decimais.');
 if(!DEPOSIT_METHODS.includes(body.method))fail('Escolha Pix, dinheiro, transferência, boleto ou cartão de débito para o depósito.');
 if(!validFinanceDay(body.paidOn)||body.paidOn>today)fail('Informe a data real do depósito, sem data futura.');
 if(body.note!==undefined&&(typeof body.note!=='string'||body.note.length>1000))fail('Confira a observação do depósito.');
 const patient=await linkedPatient(db,body.personId);
 const wallet=await findWalletLedger(db,body.personId);
 if(wallet&&wallet.version!==body.version){const replay=await priorFinanceCorrection(db,body.requestId,requestFingerprint);if(replay)return replay;fail('A carteira mudou em outra janela. Atualize antes de registrar o depósito.',409);}
 const paymentId=financeReceiptIdentity(body.requestId+':deposit-payment'),receiptId=financeReceiptIdentity(body.requestId+':deposit-receipt'),creditId=financeReceiptIdentity(body.requestId+':deposit-credit');
 let data,walletPayload;
 if(!wallet){
  const id=financeReceiptIdentity(body.requestId+':wallet');
  data=openFinanceInstallment({personId:body.personId,patient:patient.name,description:'Carteira da paciente',saleDate:body.paidOn,total:body.amount,downPayment:0,installments:1,paidCount:0,firstDueOn:body.paidOn,walletOf:body.personId,walletLedger:true,context:{type:'wallet',id},contextLabel:'Carteira da paciente',contextSnapshot:{type:'wallet',id,label:'Carteira da paciente'}},{dueOn:null},today);
  data=recordFinancePayment(data,{amount:body.amount,paidOn:body.paidOn,paymentId,receiptId,method:body.method},today);
  data=addContractServiceCredit(data,{id:creditId,label:'Depósito antecipado',amount:body.amount,recordedOn:body.paidOn,origin:'deposit'},today);
  walletPayload=correctionPayload({id,kind:'installment',version:0},data,body.requestId,actor,requestFingerprint);
 }else{
  data=plain(wallet.data);
  data.total=moneyAdd(data.total,body.amount);
  if(!data.collectionPlan)fail('A carteira está em formato antigo. Confira o parcelamento antes de registrar o depósito.',409);
  data.collectionPlan.entitlementAmounts=[moneyAdd(data.total,-(data.collectionPlan.baselineReceived||0))];
  data=recordFinancePayment(data,{amount:body.amount,paidOn:body.paidOn,paymentId,receiptId,method:body.method},today);
  data=addContractServiceCredit(data,{id:creditId,label:'Depósito antecipado',amount:body.amount,recordedOn:body.paidOn,origin:'deposit'},today);
  walletPayload=correctionPayload(wallet,data,body.requestId,actor,requestFingerprint);
 }
 const receiptData={date:body.paidOn,paymentMethod:body.method,gross:body.amount,net:body.amount,feeOverride:null,paymentSnapshot:null,receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{1:body.paidOn}},status:'Recebido',sale:0,quoted:0,installmentId:walletPayload.id,installmentReceipt:'deposit:'+body.requestId,installmentPaymentId:paymentId,personId:body.personId,patient:patient.name,procedure:'Depósito antecipado — carteira da paciente',...(body.note?{notes:body.note.trim()}:{})};
 const receipt=financeSavePayload({id:receiptId,version:0,kind:'revenue',data:receiptData,requestId:financeReceiptIdentity(body.requestId+':deposit-receipt-request')},actor);
 const results=await db.transaction([db`SELECT geane_sheet.apply_finance(${'save'},${JSON.stringify(walletPayload)}::jsonb) AS result`,db`SELECT geane_sheet.apply_finance(${'save'},${JSON.stringify(receipt)}::jsonb) AS result`]);
 return {result:{...results[0][0].result,receipt:results[1][0].result,walletId:walletPayload.id,creditAvailable:contractSettlementBreakdown(data).availableServiceCredit,deposited:body.amount}};
}
async function mutateCreditTransfer(db,body,actor){
 const requestFingerprint=fingerprint({action:'finance-credit-transfer',body}),prior=await priorFinanceCorrection(db,body.requestId,requestFingerprint);
 if(prior)return prior;
 const today=financeToday();
 if(!uuid(body.sourceLedgerId)||!uuid(body.creditId)||!uuid(body.destPersonId))fail('Escolha o crédito de origem e a paciente de destino.');
 if(typeof body.amount!=='number'||!Number.isFinite(body.amount)||body.amount<=0||moneyCents(body.amount)/100!==body.amount)fail('Informe o valor a transferir, maior que zero, com até duas casas decimais.');
 if(typeof body.reason!=='string'||!body.reason.trim()||body.reason.length>1000)fail('Informe o motivo da transferência.');
 const [source]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE id=${body.sourceLedgerId}::uuid`;
 if(!source||source.kind!=='installment'||source.archived)fail('O saldo de origem não foi encontrado.',404);
 if(source.version!==body.version){const replay=await priorFinanceCorrection(db,body.requestId,requestFingerprint);if(replay)return replay;fail('O saldo de origem mudou em outra janela. Atualize antes de transferir.',409);}
 const breakdown=contractSettlementBreakdown(source.data),credit=breakdown.serviceCredits.find(row=>row.id===body.creditId);
 if(!credit||credit.reversedOn||credit.status==='pending-approval')fail('Escolha um crédito ativo para transferir.');
 if(body.amount>credit.available+0.00000001)fail('O valor excede o saldo disponível deste crédito.');
 if(!source.data.personId)fail('O saldo de origem não tem paciente vinculada.');
 if(source.data.personId===body.destPersonId)fail('A transferência é entre pacientes diferentes.');
 const dest=await linkedPatient(db,body.destPersonId),origin=await linkedPatient(db,source.data.personId);
 const take=body.amount,record={id:body.requestId,creditId:body.creditId,amount:take,fromPersonId:source.data.personId,toPersonId:body.destPersonId,toName:dest.name,on:today,by:actor.actorName||'Equipe',reason:body.reason.trim()};
 let sourceData=plain(source.data);
 if(moneyCents(take)===moneyCents(credit.available)){
  if(credit.used>0.00000001)sourceData.settlementCredits=sourceData.settlementCredits.map(row=>row.id===body.creditId?{...row,amount:moneyAdd(row.amount,-take)}:row);
  else sourceData=cancelContractServiceCredit(sourceData,{id:body.creditId,reason:('Transferido para '+dest.name).slice(0,300)},today);
 }else sourceData.settlementCredits=sourceData.settlementCredits.map(row=>row.id===body.creditId?{...row,amount:moneyAdd(row.amount,-take)}:row);
 sourceData.creditTransfers=[...(sourceData.creditTransfers||[]),record];
 sourceData=validateFinanceData('installment',sourceData);
 let destWallet=await findWalletLedger(db,body.destPersonId),destData,destPayload;
 const destCredit={id:financeReceiptIdentity(body.requestId+':transfer-credit'),label:credit.label+' · transferência de '+(origin.name||'paciente'),amount:take,recordedOn:today,origin:credit.origin||'transfer',...(credit.restriction?{restriction:credit.restriction}:{}),sourceCreditId:credit.id,sourcePatientId:source.data.personId,sourcePatientName:origin.name||'',status:'active'};
 if(!destWallet){
  const id=financeReceiptIdentity(body.requestId+':dest-wallet');
  destData=walletLedgerBase({id,personId:body.destPersonId,patient:dest.name,today});
  destData=addContractServiceCredit(destData,destCredit,today);
  destData.creditTransfers=[record];
  destPayload=financeSavePayload({id,version:0,kind:'installment',data:destData,requestId:financeReceiptIdentity(body.requestId+':dest-wallet-request')},actor);
 }else{
  if(body.destWalletVersion!==undefined&&body.destWalletVersion!==destWallet.version){const replay=await priorFinanceCorrection(db,body.requestId,requestFingerprint);if(replay)return replay;fail('A carteira de destino mudou em outra janela. Atualize antes de transferir.',409);}
  destData=addContractServiceCredit(plain(destWallet.data),destCredit,today);
  destData.creditTransfers=[...(destData.creditTransfers||[]),record];
  destPayload=correctionPayload(destWallet,destData,financeReceiptIdentity(body.requestId+':dest-wallet-request'),actor);
 }
 const sourcePayload=correctionPayload(source,sourceData,body.requestId,actor,requestFingerprint);
 const results=await db.transaction([db`SELECT geane_sheet.apply_finance(${'save'},${JSON.stringify(sourcePayload)}::jsonb) AS result`,db`SELECT geane_sheet.apply_finance(${'save'},${JSON.stringify(destPayload)}::jsonb) AS result`]);
 return {result:{...results[0][0].result,destination:results[1][0].result,transferred:take,sourceAvailable:moneyAdd(credit.available,-take)}};
}
async function mutatePatientRefund(db,body,actor){
 const requestFingerprint=fingerprint({action:'finance-patient-refund',body}),prior=await priorFinanceCorrection(db,body.requestId,requestFingerprint);
 if(prior)return prior;
 const today=financeToday();
 if(!uuid(body.ledgerId))fail('Escolha o saldo para devolver.');
 if(typeof body.amount!=='number'||!Number.isFinite(body.amount)||body.amount<=0||moneyCents(body.amount)/100!==body.amount)fail('Informe o valor a devolver, maior que zero, com até duas casas decimais.');
 if(!REFUND_METHODS.includes(body.method))fail('Escolha Pix, transferência ou dinheiro para a devolução.');
 if(typeof body.reason!=='string'||!body.reason.trim()||body.reason.length>1000)fail('Informe o motivo da devolução.');
 const retention=body.retention??0,keepAsCredit=body.keepAsCredit??0;
 if(typeof retention!=='number'||!Number.isFinite(retention)||retention<0||moneyCents(retention)/100!==retention)fail('Informe a retenção com até duas casas decimais.');
 if(typeof keepAsCredit!=='number'||!Number.isFinite(keepAsCredit)||keepAsCredit<0||moneyCents(keepAsCredit)/100!==keepAsCredit||keepAsCredit>body.amount)fail('O valor mantido como crédito não pode superar a devolução.');
 if(retention>0&&(!body.retentionReason||typeof body.retentionReason!=='string'||!body.retentionReason.trim()||body.retentionReason.length>1000))fail('Justifique a retenção parcial.');
 const [ledger]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE id=${body.ledgerId}::uuid`;
 if(!ledger||ledger.kind!=='installment'||ledger.archived)fail('O saldo não foi encontrado.',404);
 if(ledger.version!==body.version){const replay=await priorFinanceCorrection(db,body.requestId,requestFingerprint);if(replay)return replay;fail('O saldo mudou em outra janela. Atualize antes de devolver.',409);}
 const personId=ledger.data.personId||ledger.data.walletOf;
 if(!personId)fail('O saldo não tem paciente vinculada.');
 const patient=await linkedPatient(db,personId);
 let data=plain(ledger.data);
 const refunds=[...(data.refunds||[])],refundedTotal=refunds.reduce((sum,row)=>moneyAdd(sum,row.amount||0,row.retention||0),0);
 let eligible,operations=[];
 const cashOut=moneyAdd(body.amount,-keepAsCredit);
 if(data.walletLedger===true){
  eligible=contractSettlementBreakdown(data).availableServiceCredit;
  if(body.amount>eligible+0.00000001)fail('O valor excede os créditos disponíveis na carteira.');
  if(keepAsCredit>0)fail('A devolução da carteira já é um crédito: devolva em dinheiro ou mantenha o saldo na carteira.');
  if(retention>0)fail('A retenção se aplica à devolução de uma contratação, não à carteira.');
  let remaining=body.amount;
  const credits=[...contractSettlementBreakdown(data).serviceCredits].filter(row=>!row.reversedOn&&row.available>0).sort((a,b)=>String(a.recordedOn||'').localeCompare(String(b.recordedOn||'')));
  for(const credit of credits){
   if(remaining<=0)break;
   const take=Math.min(credit.available,remaining);
   if(moneyCents(take)===moneyCents(credit.available)){
    if(credit.used>0.00000001)data.settlementCredits=data.settlementCredits.map(row=>row.id===credit.id?{...row,amount:moneyAdd(row.amount,-take)}:row);
    else data=cancelContractServiceCredit(data,{id:credit.id,reason:('Devolução em dinheiro — '+body.reason.trim()).slice(0,300)},today);
   }else data.settlementCredits=data.settlementCredits.map(row=>row.id===credit.id?{...row,amount:moneyAdd(row.amount,-take)}:row);
   remaining=moneyAdd(remaining,-take);
  }
 }else{
  const progress=calculateFinanceInstallment(data,today);
  if(progress.totalReceived===null)fail('O saldo desta contratação não permite calcular o valor devolvido.');
  eligible=moneyAdd(progress.totalReceived,-refundedTotal);
  if(body.amount+retention>eligible+0.00000001)fail('O valor a devolver mais a retenção excede o valor elegível.');
  if(keepAsCredit>0){
   let destWallet=await findWalletLedger(db,personId),destData,destPayload;
   const destCredit={id:financeReceiptIdentity(body.requestId+':refund-credit'),label:'Crédito — devolução de '+(data.description||'contratação'),amount:keepAsCredit,recordedOn:today,origin:'refund',status:'active'};
   if(!destWallet){
    const id=financeReceiptIdentity(body.requestId+':refund-wallet');
    destData=walletLedgerBase({id,personId,patient:patient.name,today});
    destData=addContractServiceCredit(destData,destCredit,today);
    destPayload=financeSavePayload({id,version:0,kind:'installment',data:destData,requestId:financeReceiptIdentity(body.requestId+':refund-wallet-request')},actor);
   }else{
    destData=addContractServiceCredit(plain(destWallet.data),destCredit,today);
    destPayload=correctionPayload(destWallet,destData,financeReceiptIdentity(body.requestId+':refund-wallet-request'),actor);
   }
   operations.push({op:'save',payload:destPayload});
  }
 }
 const refundRecord={id:body.requestId,amount:body.amount,cashOut,keepAsCredit,retention,method:body.method,reason:body.reason.trim(),...(retention>0?{retentionReason:body.retentionReason.trim()}:{}),on:today,by:actor.actorName||'Equipe'};
 data.refunds=[...refunds,refundRecord];
 data=validateFinanceData('installment',data);
 if(cashOut>0){
  const expenseData={date:today,description:'Devolução à paciente — '+(data.description||'contratação'),category:'Devoluções',amount:cashOut,status:'Pago',paymentMethod:body.method,notes:['Motivo: '+body.reason.trim(),retention>0?'Retenção: '+retention+' — '+body.retentionReason.trim():'',keepAsCredit>0?'Mantido como crédito: '+keepAsCredit:''].filter(Boolean).join(' | '),personId,patient:patient.name,refundLedgerId:ledger.id,refundRequestId:body.requestId};
  operations.push({op:'save',payload:financeSavePayload({id:financeReceiptIdentity(body.requestId+':refund-expense'),version:0,kind:'expense',data:expenseData,requestId:financeReceiptIdentity(body.requestId+':refund-expense-request')},actor)});
 }
 const result=await applyFinanceCorrection(db,{main:correctionPayload(ledger,data,body.requestId,actor,requestFingerprint),operations,personId,reason:'Devolução à paciente — '+body.reason.trim()});
 return {result:{...result.result,eligibleBefore:eligible,eligibleAfter:moneyAdd(eligible,-body.amount,-retention),cashOut,keepAsCredit}};
}
async function mutateCreditCreate(db,body,actor){
 const requestFingerprint=fingerprint({action:'finance-credit-create',body}),prior=await priorFinanceCorrection(db,body.requestId,requestFingerprint);
 if(prior)return prior;
 const today=financeToday();
 if(!uuid(body.personId))fail('Escolha uma paciente válida para o crédito.');
 const credit=body.credit||{};
 if(!credit||typeof credit.label!=='string'||!credit.label.trim()||credit.label.length>300)fail('Informe a descrição do crédito.');
 if(typeof credit.amount!=='number'||!Number.isFinite(credit.amount)||credit.amount<=0||moneyCents(credit.amount)/100!==credit.amount)fail('Informe o valor do crédito, maior que zero.');
 if(!CREDIT_ORIGINS.includes(credit.origin))fail('Informe a origem do crédito.');
 if(!validFinanceDay(credit.recordedOn)||credit.recordedOn>today)fail('Informe a data real do crédito, sem data futura.');
 if(credit.restriction!==undefined&&(typeof credit.restriction!=='string'||credit.restriction.length>500))fail('Confira a restrição do crédito.');
 const status=credit.status||'active';
 if(!['active','pending-approval'].includes(status))fail('Escolha se o crédito já está liberado ou pendente de aprovação.');
 if(['indication','bonus'].includes(credit.origin)&&status!=='pending-approval')fail('Indicação e bonificação só entram na carteira depois da aprovação.');
 if(status==='pending-approval'&&credit.approvedBy)fail('Um crédito pendente ainda não tem aprovação registrada.');
 const patient=await linkedPatient(db,body.personId);
 let wallet=null;
 if(body.ledgerId){const [row]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE id=${body.ledgerId}::uuid`;if(!row||row.kind!=='installment'||row.archived||row.data?.walletOf!==body.personId)fail('A carteira da paciente não foi encontrada.',404);wallet=row;}
 else wallet=await findWalletLedger(db,body.personId);
 const stored={id:financeReceiptIdentity(body.requestId+':credit'),label:credit.label.trim(),amount:credit.amount,recordedOn:credit.recordedOn,origin:credit.origin,status,...(credit.restriction?{restriction:credit.restriction.trim()}:{}),...(credit.sourcePatientId?{sourcePatientId:credit.sourcePatientId}:{}),...(credit.sourcePatientName?{sourcePatientName:credit.sourcePatientName.trim()}:{})};
 let data,payload;
 if(!wallet){
  const id=financeReceiptIdentity(body.requestId+':credit-wallet');
  data=walletLedgerBase({id,personId:body.personId,patient:patient.name,today});
  data=addContractServiceCredit(data,stored,today);
  payload=correctionPayload({id,kind:'installment',version:0},data,body.requestId,actor,requestFingerprint);
 }else{
  if(wallet.version!==body.version){const replay=await priorFinanceCorrection(db,body.requestId,requestFingerprint);if(replay)return replay;fail('A carteira mudou em outra janela. Atualize antes de registrar o crédito.',409);}
  data=addContractServiceCredit(plain(wallet.data),stored,today);
  payload=correctionPayload(wallet,data,body.requestId,actor,requestFingerprint);
 }
 const [row]=await db`SELECT geane_sheet.apply_finance(${'save'},${JSON.stringify(payload)}::jsonb) AS result`;
 return {result:{...row.result,walletId:payload.id,creditId:stored.id,status}};
}
async function mutateCreditApprove(db,body,actor){
 const requestFingerprint=fingerprint({action:'finance-credit-approve',body}),prior=await priorFinanceCorrection(db,body.requestId,requestFingerprint);
 if(prior)return prior;
 const today=financeToday();
 if(!uuid(body.ledgerId)||!uuid(body.creditId))fail('Escolha o crédito pendente.');
 if(typeof body.approved!=='boolean')fail('Informe se o crédito foi aprovado ou recusado.');
 if(body.approved===false&&(typeof body.reason!=='string'||!body.reason.trim()||body.reason.length>1000))fail('Informe o motivo da recusa.');
 const [ledger]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE id=${body.ledgerId}::uuid`;
 if(!ledger||ledger.kind!=='installment'||ledger.archived)fail('O saldo não foi encontrado.',404);
 if(ledger.version!==body.version){const replay=await priorFinanceCorrection(db,body.requestId,requestFingerprint);if(replay)return replay;fail('O saldo mudou em outra janela. Atualize antes de decidir.',409);}
 let data;
 if(body.approved)data=approveContractServiceCredit(plain(ledger.data),{id:body.creditId,approvedBy:body.approvedBy||actor.actorName||'Equipe'},today);
 else data=cancelContractServiceCredit(plain(ledger.data),{id:body.creditId,reason:body.reason.trim()},today);
 const [row]=await db`SELECT geane_sheet.apply_finance(${'save'},${JSON.stringify(correctionPayload(ledger,validateFinanceData('installment',data),body.requestId,actor,requestFingerprint))}::jsonb) AS result`;
 return {result:{...row.result,approved:body.approved}};
}
async function linkedPatient(db,id,{allowArchived=false}={}){
 if(!uuid(id))fail('Escolha uma paciente válida para vincular o recebimento.');
 const [people,records]=await db.transaction([
  db`SELECT p.id,p.primary_record_id,p.identity_name,p.identity_phone,to_jsonb(p)->>'merged_into' AS merged_into FROM geane_sheet.people p WHERE p.id=${id}::uuid`,
  db`SELECT id,person_id,cells,archived,merged_into FROM geane_sheet.records WHERE person_id=${id}::uuid ORDER BY created_at,id`,
 ],{readOnly:true,isolationLevel:'RepeatableRead'});
 if(people[0]?.merged_into)fail('Esta ficha foi unificada. Atualize a lista e escolha a ficha atual para preservar o vínculo.',409);
 const patient=financialPatients(people,records)[0];
 if(!patient||patient.id!==id||patient.archived&&!allowArchived)fail('A paciente não foi encontrada ou está arquivada. Atualize a lista antes de vincular.');
 return patient;
}
async function linkedProcedure(db,root){
 const id=root?.data?.crmProcedureId||root?.data?.chartProcedureId;if(!id)return null;
 const [procedure]=await db`SELECT id,person_id,procedure_key,amount,status FROM geane_sheet.relationship_procedures WHERE id=${id}::uuid`;
 if(!procedure)fail('O atendimento vinculado não foi encontrado. Preserve este lançamento e confira a ficha.',409);
 const patient=await linkedPatient(db,procedure.person_id,{allowArchived:true});
 const supplementary=Boolean(root.data.chartProcedureId&&!root.data.crmProcedureId),values=procedureFinanceValues(procedure,patient);
 if(supplementary){delete values.crmProcedureId;Object.assign(values,{sale:0,quoted:0,chartProcedureId:procedure.id});}
 return {procedure,patient,values,supplementary};
}
const receiptHasConfirmations=root=>Object.keys(root?.data?.receiptPlan?.confirmations||{}).length>0;
const editableReceipt=root=>root?.data?.receiptPlan?.mode==='immediate'&&!['installmentId','chartProtocolInstallmentId','chartContractId','chartPaymentSplit','receiptForecastLedgerId','paymentReversal'].some(key=>root.data[key]);
async function patientLinkData(db,data,root,body={}){
 const oldId=root?.data?.personId||null,explicit=Object.hasOwn(body,'patientLinkId');
 const nextId=explicit?(body.patientLinkId||null):root?oldId:(data.personId||null);
 if(explicit&&body.patientLinkId!==null&&!uuid(body.patientLinkId))fail('Escolha uma paciente válida ou remova o vínculo.');
 const normalized={...data};
 if(nextId){const patient=await linkedPatient(db,nextId,{allowArchived:nextId===oldId});normalized.personId=patient.id;if(!root||explicit||nextId!==oldId||!equal(data.patient,root.data.patient))normalized.patient=patient.name;}
 else delete normalized.personId;
 return normalized;
}
export function validateFinanceRequest(action,body){
 if(!body||typeof body!=='object'||Array.isArray(body)||!uuid(body.requestId))fail('Reabra o formulário para salvar com segurança.');
 if(!Number.isInteger(body.version)||body.version<0)fail('Atualize o financeiro antes de salvar.');
 if(CONTRACT_SETTLEMENT_ACTIONS.has(action)){
  if(!uuid(body.id))fail('Escolha o saldo vinculado à contratação.');
  if(action==='finance-contract-credit'&&body.cancelCreditId&&!uuid(body.cancelCreditId))fail('Escolha um crédito válido para corrigir.');
  return true;
 }
 if(action==='finance-patient-deposit'){
  if(!uuid(body.personId))fail('Escolha uma paciente válida para o depósito.');
  if(typeof body.amount!=='number'||!Number.isFinite(body.amount)||body.amount<=0)fail('Informe o valor do depósito.');
  if(!DEPOSIT_METHODS.includes(body.method))fail('Escolha Pix, dinheiro, transferência, boleto ou cartão de débito para o depósito.');
  if(!validFinanceDay(body.paidOn)||body.paidOn>financeToday())fail('Informe a data real do depósito, sem data futura.');
  if(body.note!==undefined&&(typeof body.note!=='string'||body.note.length>1000))fail('Confira a observação do depósito.');
  return true;
 }
 if(action==='finance-credit-transfer'){
  if(!uuid(body.sourceLedgerId)||!uuid(body.creditId)||!uuid(body.destPersonId))fail('Escolha o crédito de origem e a paciente de destino.');
  if(typeof body.amount!=='number'||!Number.isFinite(body.amount)||body.amount<=0)fail('Informe o valor a transferir.');
  if(typeof body.reason!=='string'||!body.reason.trim()||body.reason.length>1000)fail('Informe o motivo da transferência.');
  if(body.destWalletVersion!==undefined&&(!Number.isInteger(body.destWalletVersion)||body.destWalletVersion<0))fail('Atualize a carteira de destino antes de transferir.');
  return true;
 }
 if(action==='finance-patient-refund'){
  if(!uuid(body.ledgerId))fail('Escolha o saldo para devolver.');
  if(typeof body.amount!=='number'||!Number.isFinite(body.amount)||body.amount<=0)fail('Informe o valor a devolver.');
  if(!REFUND_METHODS.includes(body.method))fail('Escolha Pix, transferência ou dinheiro para a devolução.');
  if(typeof body.reason!=='string'||!body.reason.trim()||body.reason.length>1000)fail('Informe o motivo da devolução.');
  if(body.retention!==undefined&&(typeof body.retention!=='number'||body.retention<0))fail('Informe a retenção com valor válido.');
  if(body.keepAsCredit!==undefined&&(typeof body.keepAsCredit!=='number'||body.keepAsCredit<0))fail('Informe o valor mantido como crédito.');
  return true;
 }
 if(action==='finance-credit-create'){
  if(!uuid(body.personId))fail('Escolha uma paciente válida para o crédito.');
  if(body.ledgerId&&!uuid(body.ledgerId))fail('Escolha uma carteira válida para o crédito.');
  if(!body.credit||typeof body.credit!=='object'||Array.isArray(body.credit))fail('Informe os dados do crédito.');
  return true;
 }
 if(action==='finance-credit-approve'){
  if(!uuid(body.ledgerId)||!uuid(body.creditId)||typeof body.approved!=='boolean')fail('Escolha o crédito e informe a decisão.');
  if(body.approved===false&&(typeof body.reason!=='string'||!body.reason.trim()))fail('Informe o motivo da recusa.');
  return true;
 }
 if(action==='finance-recurring-charge'){
  if(!uuid(body.id)||!['purchase','charge','forecast','deposit'].includes(body.operation))fail('Confira a operação da cobrança recorrente.');
  if(body.operation==='purchase'){if(!validFinanceDay(body.purchaseOn)||body.purchaseOn>financeToday())fail('Confira a data da compra.');}
  else{
   if(!Number.isInteger(body.number)||body.number<1||body.number>120)fail('Escolha uma cobrança recorrente.');
   if(body.operation==='charge'&&(!validFinanceDay(body.chargeOn)||!['scheduled','approved','declined','pending'].includes(body.chargeStatus)||body.chargeStatus==='approved'&&!validFinanceDay(body.approvedOn)))fail('Confira a situação e as datas da cobrança.');
   if(body.operation==='forecast'&&(body.dueOn!==null&&!validFinanceDay(body.dueOn)||body.expectedNet!==null&&typeof body.expectedNet!=='number'||typeof body.advance!=='boolean'))fail('Confira a previsão de repasse.');
   if(body.operation==='deposit'&&(!validFinanceDay(body.receivedOn)||body.receivedOn>financeToday()||typeof body.receivedNet!=='number'))fail('Confira o depósito efetivo.');
  }
 }
 else if(action==='finance-card-settlement'){
  if(!uuid(body.id))fail('Escolha a receita dos repasses.');
  if(body.purchaseOn!==undefined){if(!validFinanceDay(body.purchaseOn)||body.purchaseOn>financeToday()||body.number!==undefined)fail('Confira a data da compra.');}
  else if(!Number.isInteger(body.number)||body.number<1||body.number>1200||
    body.dueOn!==undefined&&body.dueOn!==null&&!validFinanceDay(body.dueOn)||
    body.expectedNet!==undefined&&body.expectedNet!==null&&typeof body.expectedNet!=='number'||
    body.advance!==undefined&&typeof body.advance!=='boolean'||
    body.divergenceReason!==undefined&&(typeof body.divergenceReason!=='string'||body.divergenceReason.length>500)||
    body.divergenceKind!==undefined&&!['taxa','antecipacao','ajuste','retencao','outro'].includes(body.divergenceKind)||
    (body.receivedOn!==undefined||body.receivedNet!==undefined)&&(!validFinanceDay(body.receivedOn)||typeof body.receivedNet!=='number'))fail('Confira a previsão ou os dados reais do depósito.');
 }
 else if(action==='finance-payment-settings')normalizePaymentSettings(body.settings);
 else if(action==='finance-expense-payment'){
  if(!uuid(body.id)||body.occurrenceMonth!==undefined&&(!validFinanceDay(body.occurrenceMonth+'-01')||body.occurrenceMonth<'2020-01'||body.occurrenceMonth>'2200-12'))
   fail('Escolha uma despesa válida para pagar.');
 }
 else if(['finance-payment-reverse','finance-receipt-reverse','finance-receipt-unconfirm'].includes(action)){
  if(!uuid(body.id)||typeof body.reason!=='string'||!body.reason.trim()||body.reason.length>2000)fail('Escolha o pagamento e informe o motivo da correção.');
  if(action==='finance-receipt-unconfirm'&&(!Number.isInteger(body.number)||body.number<1||body.number>1200))fail('Escolha a entrada no caixa para desmarcar.');
 }else if(['finance-payment','finance-replan','finance-club-cancel'].includes(action)){
  if(!uuid(body.id))fail('Escolha um parcelamento válido.');
  if(action==='finance-payment'&&(typeof body.amount!=='number'||!Number.isFinite(body.amount)||body.amount<=0||!body.receiptData||isRecurringReceipt(body.receiptData)))fail('Informe o valor realmente pago e sua forma de recebimento.');
  if(action==='finance-club-cancel'&&(typeof body.reason!=='string'||!body.reason.trim()||body.reason.length>1000))fail('Informe o motivo do cancelamento do clube.');
  if(action==='finance-payment'&&body.additionalReceipts!==undefined&&(!Array.isArray(body.additionalReceipts)||body.additionalReceipts.length!==1||body.additionalReceipts.some(part=>!part||typeof part!=='object'||Array.isArray(part)||isRecurringReceipt(part))))fail('Informe a segunda forma do pagamento combinado.');
 }else if(action==='finance-settings'){
  validateFinanceSettings(body.settings);
 }else{
  if(body.id&&!uuid(body.id))fail('Lançamento inválido.');
  if(action==='finance-save'){
   if(!['revenue','expense','installment'].includes(body.kind))fail('Escolha o tipo de lançamento.');
   if(body.adjustTerms===true){
    if(body.kind!=='installment'||!uuid(body.id)||body.receiptData)fail('Abra um parcelamento existente para editar suas condições.');
    const draft={...body.data};
    for(const key of ['collectionPlan','settlementCredits','schedule','installmentAmounts'])delete draft[key];
    // The historical entry may exceed a newly discounted total.
    validateFinanceData('installment',{...draft,downPayment:null});
    validateFinanceData('installment',{downPayment:draft.downPayment});
   }else if(hasOccurrence(body))validateOccurrenceRequest(body);else validateFinanceData(body.kind,body.data);
  }else if(action==='finance-archive'){
   if(hasOccurrence(body))fail('Arquive a despesa inicial para arquivar toda a recorrência.');
   if(!uuid(body.id)||typeof body.archived!=='boolean')fail('Escolha o lançamento para arquivar ou restaurar.');
  }else fail('Operação financeira não encontrada.',404);
 }
 return true;
}
export async function mutateFinance(db,action,body,actor={}){
 validateFinanceRequest(action,body);
 if(CONTRACT_SETTLEMENT_ACTIONS.has(action))return mutateContractSettlement(db,action,body,actor);
 if(action==='finance-patient-deposit')return mutatePatientDeposit(db,body,actor);
 if(action==='finance-credit-transfer')return mutateCreditTransfer(db,body,actor);
 if(action==='finance-patient-refund')return mutatePatientRefund(db,body,actor);
 if(action==='finance-credit-create')return mutateCreditCreate(db,body,actor);
 if(action==='finance-credit-approve')return mutateCreditApprove(db,body,actor);
 if(action==='finance-recurring-charge')return mutateRecurringCharge(db,body,actor);
 if(action==='finance-card-settlement')return mutateCardSettlement(db,body,actor);
 if(action==='finance-payment-settings')return mutatePaymentConfiguration(db,body,actor);
 if(action==='finance-expense-payment')return mutateExpensePayment(db,body,actor);
 if(['finance-payment-reverse','finance-receipt-reverse','finance-receipt-unconfirm'].includes(action))return mutatePaymentCorrection(db,action,body,actor);
 if(['finance-payment','finance-replan','finance-club-cancel'].includes(action))return mutateInstallmentCollection(db,action,body,actor);
 const op=action==='finance-settings'?'settings':action==='finance-archive'?'archive':'save';
 const requestFingerprint=fingerprint({action,body});let data=body.data;
 let root=null,linkedReceipt=null,catalogPayload=null;
 if(action==='finance-save'&&['revenue','installment'].includes(body.kind)){
  if(body.data?.receiptPlan?.calendar&&!isRecurringReceipt(body.data)||body.data?.cardSettlementRootId||body.data?.cardSettlementLedgerId)fail('Use o controle de repasses do cartão para editar este lançamento.');
  if(isRecurringReceipt(body.data)&&body.data.receiptPlan.calendar.some(row=>row.chargeStatus==='approved'))fail('Registre as aprovações pelo controle das cobranças recorrentes.');
  // Read the idempotency result before current data: a completed request must
  // remain replayable after another edit or an archive operation.
  const [prior]=await db`SELECT fingerprint,result FROM geane_sheet.finance_requests WHERE id=${body.requestId}::uuid`;
  if(prior){if(prior.fingerprint!==requestFingerprint)fail('Identificador já usado. Reabra o formulário.');return {result:{...prior.result,replayed:true}};}
  if(body.id){[root]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE id=${body.id}::uuid`;
   if(!root&&body.version!==0)fail('Lançamento não encontrado.',404);
   if(root&&root.kind!==body.kind)fail('O tipo de lançamento não pode ser trocado.');
   if(root?.data?.receiptPlan?.calendar||root?.data?.cardSettlementLedgerId||root?.data?.cardSettlementRootId)fail('Use o controle de repasses do cartão para editar este lançamento.');
   if(root&&root.version!==body.version){
    // The first request may have committed between the replay lookup and
    // this row read. Prefer its completed result over stale-form validation.
    const [completed]=await db`SELECT fingerprint,result FROM geane_sheet.finance_requests WHERE id=${body.requestId}::uuid`;
    if(completed){if(completed.fingerprint!==requestFingerprint)fail('Identificador já usado. Reabra o formulário.');return {result:{...completed.result,replayed:true}};}
    fail('O lançamento mudou em outra janela. Atualize antes de salvar.',409);
   }
  }
  if(body.kind==='revenue'){
   const canonical=await linkedProcedure(db,root);
   if(canonical?.procedure.status==='cancelled')fail('O procedimento foi cancelado. Consulte o histórico dos pagamentos confirmados.',409);
   if(root?.data?.receiptForecastLedgerId&&!equal(data.receiptPlan?.confirmations,root.data.receiptPlan?.confirmations))
    fail('Registre os próximos pagamentos pelo parcelamento vinculado.',409);
   if(root?.data?.chartContractId){const [contract]=await db`SELECT id,person_id,data FROM geane_sheet.patient_chart_entries WHERE id=${root.data.chartContractId}::uuid AND kind='contract'`;if(!contract)fail('A contratação vinculada não foi encontrada. Preserve o histórico.',409);const owner=await linkedPatient(db,contract.person_id,{allowArchived:true}),sale=root.id===contract.id?contract.data.amount:0;if(Object.hasOwn(body,'patientLinkId')&&body.patientLinkId!==owner.id)fail('A paciente desta receita vem da contratação.');if(!equal(data.sale,sale)&&!equal(data.sale,root.data.sale))fail('O valor da venda vem da contratação. Edite-o na ficha.');data={...data,personId:owner.id,patient:owner.name,procedure:contract.data.title,sale,quoted:0};}
   if(canonical){
    if(Object.hasOwn(body,'patientLinkId')&&body.patientLinkId!==canonical.procedure.person_id)fail('A paciente desta receita vem do atendimento. Altere os dados na ficha do CRM.');
    for(const key of ['sale','patient','procedure'])if(!equal(data[key],canonical.values[key])&&!equal(data[key],root.data[key]))fail('O valor, a paciente e o procedimento desta receita vêm do atendimento. Altere esses dados no CRM.');
    if(canonical.supplementary&&Number(data.quoted||0)!==0)fail('Esta parte do pagamento não cria outro orçamento. Preserve o valor orçado em zero.');
    if(root.data.chartPaymentSplit&&!equal(data.gross,root.data.gross))fail('Preserve o valor bruto desta parte do pagamento para manter a soma das formas de recebimento.');
    data={...data,...canonical.values};
   }else data=await patientLinkData(db,data,root,body);
   if(root?.data?.installmentId){
    if(Object.hasOwn(body,'patientLinkId')&&body.patientLinkId!==(root.data.personId||null))fail('A paciente deste recebimento vem do parcelamento. Preserve o vínculo com a parcela registrada.');
    const [parent]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE id=${root.data.installmentId}::uuid`;
    if(!parent||parent.kind!=='installment')fail('O parcelamento deste recebimento não foi encontrado. Preserve o histórico e confira o vínculo.',409);
    const patient=parent.data.personId?await linkedPatient(db,parent.data.personId,{allowArchived:true}):null,patientName=patient?.name??parent.data.patient??root.data.patient;
    if(!equal(data.patient,patientName)&&!equal(data.patient,root.data.patient))fail('A paciente deste recebimento vem do parcelamento. Preserve os dados da parcela registrada.');
    data={...data,patient:patientName};if(patient)data.personId=patient.id;else delete data.personId;
    if(!equal(data.gross,root.data.gross))fail('O valor bruto deste pagamento vem da parcela registrada. Preserve o valor para manter o controle de parcelas consistente.');
    if(!equal(data.sale,0)&&!equal(data.sale,root.data.sale))fail('Um recebimento de parcela não é uma nova venda. Preserve o faturamento em zero.');
    data={...data,sale:0,quoted:0};
   }
   const previous=canonical?{...root,data:{...root.data,...canonical.values}}:root;
   data=validateRevenueWrite(data,previous,{correctReceipt:body.correctReceipt===true&&editableReceipt(root)});
   // Links are server-owned and survive edits from an older financial form.
   for(const key of ['crmProcedureId','chartProcedureId','chartContractId','chartContractInstallmentId','chartPaymentSplit','installmentId','installmentReceipt','installmentPaymentId','chartProtocolInstallmentId','paymentReversal','receiptConfirmationCorrections','receiptForecastLedgerId','duplicateOf']){if(root?.data?.[key]!==undefined)data[key]=root.data[key];else delete data[key];}
  }else{
   if(body.adjustTerms===true){
    if(!root)fail('Reabra o parcelamento para editar suas condições.',409);
    const original=root.data,changes=INSTALLMENT_TERMS.some(key=>!equal(data[key],original[key]));
    const revised=changes?adjustFinanceInstallment(original,data):original;
    if(changes){
     const termChanges=termChangeEntries(original,revised);
     if(termChanges.length)revised.termHistory=[...(original.termHistory||[]),{id:body.requestId,on:financeToday(),at:financeToday()+'T'+new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date()),by:actor.actorId??actor.id??null,byName:actor.actorName||actor.name||'Equipe',changes:termChanges}];
    }
    const editable=['description','saleDate','notes','context','patient','plannedPaymentMethod','plannedCard'];
    data={...revised,...Object.fromEntries(editable.filter(key=>Object.hasOwn(body.data,key)).map(key=>[key,body.data[key]]))};
    if(original.chartProcedureId||original.chartContractId){
     if(Object.hasOwn(body,'patientLinkId')&&body.patientLinkId!==original.personId)fail('A paciente é definida no registro de origem.');
     data.personId=original.personId;
    }
    data=await patientLinkData(db,data,root,body);
    if(!data.context&&!original.context&&!original.chartContractId&&!original.chartProcedureId&&equal(data.personId,original.personId)){
     const legacy=validateFinanceData('installment',data);
     return applyFinanceCorrection(db,{main:correctionPayload(root,legacy,body.requestId,actor,requestFingerprint),
      personId:data.personId||null,reason:'Ajuste de condições do parcelamento histórico'});
    }
    const prepared=await prepareFinanceContext(db,data,root,body,actor);
    data=validateFinanceData('installment',prepared.data);
    catalogPayload=prepared.catalogPayload;
   }else{
   if(data.chartContractId&&!root?.data?.chartContractId)fail('Crie o vínculo com a contratação pela ficha da paciente.');
   if(root?.data?.chartContractId){if(Object.hasOwn(body,'patientLinkId')&&body.patientLinkId!==root.data.personId)fail('A paciente deste parcelamento vem da contratação.');data={...data,chartContractId:root.data.chartContractId};}
   if(data.collectionPlan&&!root?.data?.collectionPlan)fail('Registre pagamentos e renegociações pela ação própria do parcelamento.');
   if(root?.data?.collectionPlan){if(['total','downPayment','installments','paidCount','firstDueOn','collectionPlan'].some(key=>!equal(data[key],root.data[key])))fail('Use Registrar pagamento ou Reorganizar saldo para manter o histórico deste parcelamento.');data={...data,collectionPlan:root.data.collectionPlan};}
   if(data.settlementCredits!==undefined&&!equal(data.settlementCredits,root?.data?.settlementCredits))fail('Altere os créditos de permuta pelo controle da contratação.');
   if(root?.data?.settlementCredits)data={...data,settlementCredits:root.data.settlementCredits};
   if(root?.data?.paymentCorrections)data={...data,paymentCorrections:root.data.paymentCorrections};else delete data.paymentCorrections;
   if(root?.data?.termHistory)data={...data,termHistory:root.data.termHistory};else delete data.termHistory;
   if(root?.data?.chartProcedureId){
    if(Object.hasOwn(body,'patientLinkId')&&body.patientLinkId!==root.data.personId)fail('A paciente deste parcelamento vem do protocolo. Preserve o vínculo com a ficha.');
    for(const key of ['chartProcedureId','initialReceiptId','contractInstallments','installmentNumberOffset','scheduleAnchorOn'])if(root.data[key]!==undefined)data={...data,[key]:root.data[key]};
    if(['total','installments','schedule','installmentAmounts','firstDueOn'].some(key=>!equal(data[key],root.data[key])))fail('Edite o valor e as condições do protocolo pelo atendimento para manter as parcelas vinculadas.');
   }
   data=await patientLinkData(db,data,root,body);
   const oldPaid=Number(root?.data?.paidCount||0),paid=Number(data.paidCount||0),paidDelta=paid-oldPaid;
   const downDelta=Number(data.downPayment||0)-Number(root?.data?.downPayment||0);
   if(paidDelta<0||downDelta<0)fail('Pagamentos já registrados não podem ser reduzidos nesta edição. Preserve o histórico financeiro.');
   if(paidDelta>1||paidDelta>0&&downDelta>0)fail('Registre um recebimento por vez: a entrada ou uma parcela.');
   if(root&&(oldPaid>0||paidDelta>0)&&['total','installments','installmentValueOverride',...(root.data.schedule==='monthly'?['schedule','installmentAmounts','firstDueOn','scheduleAnchorOn','installmentNumberOffset']:[])].some(key=>!equal(data[key],root.data[key])))fail('Preserve o total e as condições do parcelamento ao registrar pagamentos.');
   if(oldPaid>0&&downDelta>0)fail('A entrada não pode alterar o valor das parcelas que já foram pagas. Preserve o histórico deste parcelamento.');
   const isPayment=paidDelta===1||downDelta>0;
   if(isPayment&&!body.receiptData)fail('Escolha a forma de recebimento para registrar a entrada ou a parcela.');
   if(body.receiptData&&!isPayment)fail('Este recebimento deve corresponder a uma entrada nova ou à próxima parcela.');
   const prepared=await prepareFinanceContext(db,data,root,body,actor);data=prepared.data;catalogPayload=prepared.catalogPayload;
   if(body.receiptData){
    if(root?.archived)fail('Restaure o parcelamento antes de registrar outro recebimento.');
    const expected=downDelta>0?downDelta:buildFinanceState([{...root,kind:'installment',data:{...(root?.data||data),paidCount:oldPaid}}],{},{}).installments[0]?.nextAmount;
    // C3: o valor recebido é comparado em centavos inteiros, não em fração
    // de centavo: R$ 333,33 quita a parcela legada de R$ 1.000 em 3x.
    const centsEqual=(a,b)=>Math.round((a+Number.EPSILON)*100)===Math.round((b+Number.EPSILON)*100);
    if(typeof expected!=='number'||typeof body.receiptData.gross!=='number'||!centsEqual(body.receiptData.gross,expected))fail('O valor recebido deve corresponder à entrada ou à parcela registrada.');
    const parentId=root?.id||body.id||financeReceiptIdentity(body.requestId+':installment');
    const receiptKey=downDelta>0?'down-payment:'+Number(data.downPayment):'installment:'+paid;
    const receiptData={...body.receiptData,sale:0,quoted:0,installmentId:parentId,installmentReceipt:receiptKey};
    for(const key of ['crmProcedureId','chartProcedureId','chartPaymentSplit','personId'])delete receiptData[key];
    if(data.chartProcedureId)receiptData.chartProcedureId=data.chartProcedureId;
    if(data.personId){receiptData.personId=data.personId;receiptData.patient=data.patient;}
    linkedReceipt=financeSavePayload({id:financeReceiptIdentity(parentId+':'+receiptKey),version:0,requestId:financeReceiptIdentity(body.requestId+':receipt'),data:receiptData},actor);
    if(!body.id)body={...body,id:parentId};
   }
   }
  }
 }
 if(action==='finance-archive'){
  const [prior]=await db`SELECT fingerprint,result FROM geane_sheet.finance_requests WHERE id=${body.requestId}::uuid`;
  if(prior){if(prior.fingerprint!==requestFingerprint)fail('Identificador já usado. Reabra o formulário.');return {result:{...prior.result,replayed:true}};}
  [root]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE id=${body.id}::uuid`;
  if(root?.data?.receiptPlan?.calendar||root?.data?.cardSettlementLedgerId||root?.data?.cardSettlementRootId)fail('Consulte o controle de cobranças e repasses do cartão.');
  if(root?.data?.duplicateOf&&!body.archived)fail('Este lançamento duplicado foi conciliado com a venda original.');
  if(root?.kind==='expense'&&body.archived&&Object.keys(root.data.expenseSettlements||{}).length)
   fail('Esta despesa tem pagamentos registrados. Consulte o histórico.');
  if(root?.kind==='installment'&&!body.archived){if(!root.data?.personId||!root.data?.context)fail('Abra Editar e vincule a paciente e a oferta antes de restaurar este parcelamento.');await prepareFinanceContext(db,root.data,root,body,actor);}
  if(root?.data?.installmentId&&body.archived)fail('Este recebimento está ligado a uma parcela paga. Preserve o registro para não divergir do controle de parcelas.');
  const canonical=await linkedProcedure(db,root);
  if(canonical&&body.archived&&(canonical.procedure.status!=='cancelled'||receiptHasConfirmations(root)))fail('Esta receita está vinculada a um atendimento ativo ou tem créditos confirmados. Preserve o histórico financeiro.');
 }
 if(action==='finance-save'&&body.kind==='expense')data=Object.fromEntries(Object.entries(data).filter(([key])=>key!=='expenseSettlements'));
 if(action==='finance-save'&&body.kind==='expense'&&body.id){
  // Replay before inspecting a root that may have changed after the original
  // request. apply_finance also checks this inside its transaction.
  const [prior]=await db`SELECT fingerprint,result FROM geane_sheet.finance_requests WHERE id=${body.requestId}::uuid`;
  if(prior){if(prior.fingerprint!==requestFingerprint)fail('Identificador já usado. Reabra o formulário.');return {result:{...prior.result,replayed:true}};}
  const [root]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE id=${body.id}::uuid`;
  if(!root&&body.version!==0)fail('Lançamento não encontrado.',404);
  if(root&&root.kind!=='expense')fail('O tipo de lançamento não pode ser trocado.');
  // Keep the submitted version for apply_finance: its lock rejects stale
  // writes and can still replay a concurrent retry of the same request.
  if(hasOccurrence(body)){
   const occurrence=root&&!root.archived?financeExpenseOccurrence(root,body.occurrenceMonth):null;
   if(!occurrence)fail('Este mês não faz parte da despesa recorrente. Atualize o financeiro.');
   if(root.data.expenseSettlements?.[body.occurrenceMonth])fail('Esta ocorrência tem pagamentos registrados. Use Registrar pagamento para pagar o saldo.');
   const defaultOccurrence=financeExpenseOccurrence({...root,data:{...root.data,recurrenceOverrides:undefined}},body.occurrenceMonth),patch={};
   const effective={...occurrence.data,...Object.fromEntries(EXPENSE_FIELDS.filter(key=>Object.hasOwn(body.data,key)).map(key=>[key,body.data[key]]))};
   for(const key of EXPENSE_FIELDS)if(!defaultOccurrence||effective[key]!==defaultOccurrence.data[key])patch[key]=effective[key]??null;
   const overrides={...root.data.recurrenceOverrides};
   if(Object.keys(patch).length)overrides[body.occurrenceMonth]=patch;else delete overrides[body.occurrenceMonth];
   data=validateFinanceData('expense',{...root.data,recurrenceOverrides:overrides});
  }else if(root){
   // Monthly adjustments belong to the root and are retained when an older
   // client omits them or when the recurring duration is edited.
   if(root.data.expenseSettlements?.base&&['amount','date','status','paymentMethod'].some(key=>!equal(data[key],root.data[key])))
    fail('Preserve o valor, a data e o status originais desta despesa com pagamentos. Use Registrar pagamento para pagar o saldo.');
   data=validateFinanceData('expense',{...data,...(root.data.recurrenceOverrides?{recurrenceOverrides:preservedExpenseOverrides(root)}:{}),
    ...(root.data.expenseSettlements?{expenseSettlements:root.data.expenseSettlements}:{})});
  }
 }else if(hasOccurrence(body))fail('Escolha uma despesa recorrente existente.');
 const payload={id:body.id||randomUUID(),kind:body.kind,version:body.version,data,settings:body.settings,archived:body.archived,requestId:body.requestId,fingerprint:requestFingerprint,actorName:actor.actorName||'Acesso aberto',eventId:randomUUID()};
 if(linkedReceipt||catalogPayload){
  // Both security-definer RPCs run in one transaction. A stale counter, a
  // rejected receipt or a retry can never leave only one side committed.
  const queries=[];if(catalogPayload)queries.push(db`SELECT geane_sheet.apply_clinic_catalog(${JSON.stringify(catalogPayload)}::jsonb) AS result`);queries.push(db`SELECT geane_sheet.apply_finance(${op},${JSON.stringify(payload)}::jsonb) AS result`);if(linkedReceipt)queries.push(db`SELECT geane_sheet.apply_finance(${'save'},${JSON.stringify(linkedReceipt)}::jsonb) AS result`);const results=await db.transaction(queries),offset=catalogPayload?1:0;
  return {result:{...results[offset][0].result,...(linkedReceipt?{receipt:results[offset+1][0].result}:{})}};
 }
 const [row]=await db`SELECT geane_sheet.apply_finance(${op},${JSON.stringify(payload)}::jsonb) AS result`;
 return {result:row.result};
}
export async function financeSource(db,url){
 const id=url.searchParams.get('id');
 const rows=id?await db`SELECT * FROM geane_sheet.finance_sources WHERE id=${id}`:await db`SELECT * FROM geane_sheet.finance_sources ORDER BY imported_at DESC LIMIT 1`;
 const row=rows[0];if(!row)fail('Planilha financeira não encontrada.',404);
 if(url.searchParams.get('action')==='finance-original')return download(Buffer.from(row.original_base64,'base64'),'fluxo-atualizado-original.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
 const manifest=JSON.parse(gunzipSync(Buffer.from(row.manifest_gzip_base64,'base64'),{maxOutputLength:40*1024*1024}).toString('utf8'));
 const meta=sheet=>Object.fromEntries(Object.entries(sheet).filter(([k])=>k!=='cells'));
 const sheets=manifest.sheets.map(meta),name=url.searchParams.get('sheet'),sheet=manifest.sheets.find(s=>s.name===name)||manifest.sheets[0];
 const query=(url.searchParams.get('q')||'').toLocaleLowerCase('pt-BR'),includeBlank=url.searchParams.get('blank')==='1';
 const cells=sheet.cells.filter(c=>(includeBlank||c.isFormula||c.value!==null)&&(!query||JSON.stringify([c.address,c.value,c.formula,c.cached]).toLocaleLowerCase('pt-BR').includes(query)));
 const offset=Math.max(0,Math.floor(Number(url.searchParams.get('offset'))||0)),limit=Math.max(1,Math.min(500,Math.floor(Number(url.searchParams.get('limit'))||100)));
 const {nonemptyCellCoverage,...coverage}=row.coverage;
 return {source:{id:row.id,name:row.name,sha256:row.sha256,coverage,imported_at:row.imported_at},sheets,sheet:{...meta(sheet),cells:cells.slice(offset,offset+limit),totalCells:cells.length,offset,nextOffset:offset+limit<cells.length?offset+limit:null},definedNames:manifest.definedNames,calculation:manifest.calculation};
}
export function financeCsv(state,type='revenue',{all=false}={}){
 if(type==='annual'){
  const columns=[['label','Mês'],['goal','Meta do mês'],['workdays','Dias trabalhados'],['sales','Receita faturada'],['received','Receita recebida líquida'],['receivable','A receber'],['expenses','Despesas'],['paidExpenses','Despesas pagas'],['payable','A pagar'],['cashBalance','Saldo de caixa'],['cumulativeBalance','Saldo acumulado'],['appointments','Atendimentos'],['closed','Fechados'],['conversion','Aproveitamento'],['quoted','Valor orçado'],['closedValue','Valor fechado'],['ticket','Ticket médio'],['goalGap','Falta para meta'],['dailyGoal','Meta diária'],['weeklyGoal','Meta semanal'],['fees','Taxa cartão']];
  return safeCsvText([columns.map(c=>c[1]),...[...state.summary,{...state.annual,label:'Total do ano'}].map(row=>columns.map(([key])=>row[key]??''))]);
 }
 if(type==='receipts')return safeCsvText([
  ['Data do pagamento','Data prevista','Data confirmada','Paciente / descrição','Procedimento','Forma de recebimento','Modalidade','Parcela','Parcelas no cartão','Bruto','Taxa','Líquido','Status','Lançamento'],
  ...(state.receipts||[]).filter(row=>all||String(row.date||'').startsWith(`${state.year}-${String(state.month).padStart(2,'0')}`)).map(row=>[row.transactionOn,row.dueOn,row.receivedOn,row.patient,row.procedure,row.paymentMethod,row.receiptModeLabel,row.number,row.installments,row.gross,row.fee,row.net,row.status==='received'?'Recebido':'A receber',row.rootId]),
 ]);
 if(type==='report'){
  const extended=state.report.revenue.some(row=>row.hasReceiptPlan)||(state.report.receipts||[]).length>0,blankReceipt=extended?['','','','','','']:[];
  const columns=['Tipo','Data','Paciente / Fornecedor','Procedimento / Categoria','Valor orçado','Venda','Parcela no dia','Taxa','Líquido','Despesa','Status','Pagamento','Observações','Recorrência','Duração','Ocorrência'];
  if(extended)columns.push('Data do pagamento','Modalidade de recebimento','Parcela do cartão','Parcelas no cartão','Data prevista','Data confirmada');
  return safeCsvText([columns,
   ...state.report.revenue.map(row=>{const d=row.data;return [row.hasReceiptPlan?'Venda':'Receita',d.date,d.patient,d.procedure,d.quoted,d.sale,row.hasReceiptPlan?'':d.gross,row.hasReceiptPlan?'':row.fee,row.hasReceiptPlan?'':d.net,'',d.status,d.paymentMethod,d.notes,'','','',...(row.hasReceiptPlan?[d.date,row.receiptModeLabel,'',d.receiptPlan?.installments??'','','']:blankReceipt)];}),
   ...(state.report.receipts||[]).map(row=>['Recebimento',row.date,row.patient,row.procedure,'','',row.gross,row.fee,row.net,'',row.status==='received'?'Recebido':'A receber',row.paymentMethod,'','','','',row.transactionOn,row.receiptModeLabel,row.number,row.installments,row.dueOn,row.receivedOn]),
   ...state.report.expenses.map(row=>{const d=row.data;return ['Despesa',d.date,d.description,d.category,'','','','', '',d.amount,d.status,d.paymentMethod,d.notes,...recurrenceColumns(row),...blankReceipt];}),
  ]);
 }
 const kinds={revenue:['Data','Paciente / Descrição','Procedimento','Valor Orçado','Valor de Venda','Parcela Recebida no Dia','Taxa','Líquido Recebido','Status','Forma de Pagamento','Observações'],expense:['Data','Descrição / Fornecedor','Categoria','Valor','Status','Forma de Pagamento','Observações','Recorrência','Duração','Ocorrência'],installment:['Data da Venda','Paciente','Procedimento / Descrição','Valor Total','Entrada','Nº de Parcelas','Data da 1ª Parcela','Parcelas já Pagas','Valor da Parcela','Total Recebido','Saldo a Receber','Próxima Parcela','Vencimento da Próxima','Valor da Próxima','Status','Dias p/ Vencer']};
 const rows=type==='expense'?state.expenses:type==='installment'?state.installments:state.revenue;
 const period=row=>all||type==='installment'||String(row.data?.date||row.date||'').startsWith(`${state.year}-${String(state.month).padStart(2,'0')}`);
 const values=(row)=>{const d=row.data||row,c=row.computed||row;return type==='expense'?[d.date,d.description,d.category,d.amount,d.status,d.paymentMethod,d.notes,...recurrenceColumns(row)]:type==='installment'?[d.saleDate,d.patient,d.description,d.total,d.downPayment,d.installments,d.firstDueOn,d.paidCount,c.installmentValue,c.totalReceived,c.balance,c.nextLabel,c.nextDueOn,c.nextAmount,c.status,c.daysUntilDue]:[d.date,d.patient,d.procedure,d.quoted,d.sale,c.gross??d.gross,c.fee,c.net??d.net,d.status,d.paymentMethod,d.notes];};
 if(type==='revenue')return safeCsvText([[...kinds.revenue,'Modalidade de recebimento','Parcelas no cartão','Datas previstas','Recebimentos confirmados'],...rows.filter(period).map(row=>[...values(row),row.receiptModeLabel||'',row.data?.receiptPlan?.installments??'',...(row.hasReceiptPlan?[(row.receipts||[]).map(receipt=>receipt.number+': '+receipt.dueOn).join(' | '),(row.receipts||[]).filter(receipt=>receipt.receivedOn).map(receipt=>receipt.number+': '+receipt.receivedOn).join(' | ')]:['',''])])]);
 return safeCsvText([kinds[type]||kinds.revenue,...rows.filter(period).map(values)]);
}
export async function financeRoute(db,action,request,url,actor={}){
 if(['finance-state','finance-contexts','finance-source','finance-original','finance-export','finance-history'].includes(action)){
  if(request.method!=='GET')fail('Método não permitido.',405);
  if(action==='finance-contexts')return readFinanceContexts(db,url.searchParams.get('personId'));
  if(['finance-source','finance-original'].includes(action))fail('Esta visualização não está disponível.',410);
  if(action==='finance-history'){const id=url.searchParams.get('id');if(!uuid(id))fail('Lançamento inválido.');return {events:await db`SELECT * FROM geane_sheet.finance_events WHERE item_id=${id}::uuid ORDER BY created_at DESC,id LIMIT 100`};}
  const year=url.searchParams.has('year')?Number(url.searchParams.get('year')):undefined,month=url.searchParams.has('month')?Number(url.searchParams.get('month')):undefined;
  if(year!==undefined&&(!Number.isInteger(year)||year<1900||year>2200)||month!==undefined&&(!Number.isInteger(month)||month<1||month>12))fail('Escolha um mês e ano válidos.');
  const reportFrom=url.searchParams.get('reportFrom')??undefined,reportTo=url.searchParams.get('reportTo')??undefined;
  if(reportFrom!==undefined&&!validFinanceDay(reportFrom)||reportTo!==undefined&&!validFinanceDay(reportTo))fail('Escolha um período válido.');
  const state=await readFinance(db,{year,month,reportFrom,reportTo});
  return action==='finance-export'?download(financeCsv(state,url.searchParams.get('type')||'revenue',{all:url.searchParams.get('all')==='1'}),'financeiro-'+state.year+'-'+state.month+'.csv','text/csv; charset=utf-8'):state;
 }
 if(request.method!=='POST')fail('Método não permitido.',405);
 const raw=await request.text();if(raw.length>200000)fail('O lançamento é muito grande.',413);return mutateFinance(db,action,JSON.parse(raw),actor);
}
