const validId=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const cents=value=>Math.round(value*100);
const validAmount=value=>typeof value==='number'&&Number.isFinite(value)&&value>0&&value<=999999999999&&Math.abs(cents(value)/100-value)<0.00000001;
const labelOk=value=>typeof value==='string'&&value.trim().length>0&&value.length<=300;
const originOk=value=>value===undefined||typeof value==='string'&&value.trim().length>0&&value.length<=100;
const textOk=(value,max)=>value===undefined||value===null||typeof value==='string'&&value.length<=max;
const creditStatusOk=value=>value===undefined||['active','pending-approval'].includes(value);
const validDay=value=>{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'2020-01-01'||value>'2035-12-31')return false;
 const date=new Date(value+'T00:00:00Z');
 return Number.isFinite(+date)&&date.toISOString().slice(0,10)===value;
};
const fail=message=>{throw Object.assign(new Error(message),{status:400});};
// I5: líquido zero só é aceito com justificativa registrada; sem ela, o
// líquido precisa ser maior que zero (antes, net = 0 gerava recibo e
// previsão de repasse de R$ 0 sem nenhum alerta).
const zeroNetReason=value=>typeof value==='string'&&value.trim().length>0&&value.length<=500;
const requireNetOrReason=(net,reason,where)=>{
 if(net===0&&!zeroNetReason(reason))fail('Informe o líquido previsto maior que zero ou justifique o líquido zero '+where+'.');
};
const active=payment=>!payment.reversedOn;

/** Booked service credit is separate from a consumed part of the agreement. */
export function contractSettlementBreakdown(data={}){
 const payments=data.collectionPlan?.payments||[],credits=data.settlementCredits||[],byCredit=new Map();
 let barter=0;
 for(const payment of payments.filter(active)){
  if(payment.kind!=='barter')continue;
  barter+=cents(payment.amount);
  byCredit.set(payment.creditId,(byCredit.get(payment.creditId)||0)+cents(payment.amount));
 }
 const creditRows=credits.map(credit=>{
  const used=byCredit.get(credit.id)||0;
  // Crédito pendente de aprovação (indicação/bonificação) ainda não está
  // disponível: só entra na carteira depois da aprovação (§18).
  const pending=credit.status==='pending-approval';
  return {...credit,used:used/100,available:credit.reversedOn||pending?0:Math.max(0,cents(credit.amount)-used)/100};
 });
 return {barterPaid:barter/100,availableServiceCredit:creditRows.reduce((sum,row)=>sum+cents(row.available),0)/100,serviceCredits:creditRows};
}

export function validateServiceCredits(data){
 const credits=data.settlementCredits??[];
 if(!Array.isArray(credits)||credits.length>500)fail('Confira os créditos de serviços registrados.');
 const ids=new Set();
 for(const credit of credits){
  if(!credit||!validId(credit.id)||ids.has(credit.id)||!labelOk(credit.label)||!validAmount(credit.amount)||!(credit.historical===true&&credit.recordedOn===null)&&!validDay(credit.recordedOn))fail('Confira os créditos de serviços registrados.');
  if(credit.reversedOn&&(!validDay(credit.reversedOn)||!labelOk(credit.reason)))fail('Confira a correção do crédito de serviço.');
  if(!originOk(credit.origin)||!creditStatusOk(credit.status)||!textOk(credit.restriction,500)||!textOk(credit.approvedBy,200)||!textOk(credit.sourcePatientName,240)||credit.approvedOn!==undefined&&credit.approvedOn!==null&&!validDay(credit.approvedOn)||credit.sourceCreditId!==undefined&&credit.sourceCreditId!==null&&!validId(credit.sourceCreditId)||credit.sourcePatientId!==undefined&&credit.sourcePatientId!==null&&!validId(credit.sourcePatientId))fail('Confira a origem, a restrição e a aprovação deste crédito.');
  if(credit.status==='pending-approval'&&credit.approvedOn)fail('Um crédito pendente ainda não tem aprovação registrada.');
  ids.add(credit.id);
 }
 const payments=(data.collectionPlan?.payments||[]).filter(payment=>payment.kind==='barter');
 if(payments.some(payment=>!ids.has(payment.creditId)||payment.receiptId!==null))fail('Associe a compensação ao crédito de serviço correspondente.');
 const {serviceCredits}=contractSettlementBreakdown(data);
 if(serviceCredits.some(credit=>credit.used>credit.amount||credit.reversedOn&&credit.used>0||credit.status==='pending-approval'&&credit.used>0))fail('O crédito de serviço já está utilizado ou não cobre a compensação.');
 return true;
}

export function addContractServiceCredit(data,credit,today){
 if(!credit||!validId(credit.id)||!labelOk(credit.label)||!validAmount(credit.amount)||!validDay(credit.recordedOn)||credit.recordedOn>today)fail('Informe o serviço, o valor e a data real do crédito de permuta.');
 if(!originOk(credit.origin)||!creditStatusOk(credit.status)||!textOk(credit.restriction,500)||!textOk(credit.approvedBy,200)||!textOk(credit.sourcePatientName,240)||credit.sourceCreditId!==undefined&&credit.sourceCreditId!==null&&!validId(credit.sourceCreditId)||credit.sourcePatientId!==undefined&&credit.sourcePatientId!==null&&!validId(credit.sourcePatientId))fail('Confira a origem, a restrição e a aprovação deste crédito.');
 // Origem, restrição e rastreabilidade da transferência/indicação são
 // preservadas no crédito: a carteira é compartilhada entre Planejamento
 // e Financeiro e a natureza do crédito não pode se perder (§16/§19).
 const stored={id:credit.id,label:credit.label.trim(),amount:credit.amount,recordedOn:credit.recordedOn,
  ...(credit.origin?{origin:credit.origin.trim()}:{}),
  ...(credit.status?{status:credit.status}:{}),
  ...(credit.restriction?{restriction:credit.restriction.trim()}:{}),
  ...(credit.approvedBy?{approvedBy:credit.approvedBy.trim()}:{}),
  ...(credit.approvedOn?{approvedOn:credit.approvedOn}:{}),
  ...(credit.sourceCreditId?{sourceCreditId:credit.sourceCreditId}:{}),
  ...(credit.sourcePatientId?{sourcePatientId:credit.sourcePatientId}:{}),
  ...(credit.sourcePatientName?{sourcePatientName:credit.sourcePatientName.trim()}:{})};
 const next={...data,settlementCredits:[...(data.settlementCredits||[]),stored]};
 validateServiceCredits(next);
 return next;
}

/** Liberação em dois passos (§18): indicação/bonificação só entra na
 * carteira depois da aprovação de um usuário autorizado. Sem ela, o
 * crédito continua pendente e indisponível. */
export function approveContractServiceCredit(data,{id,approvedBy},today){
 const {serviceCredits}=contractSettlementBreakdown(data),credit=serviceCredits.find(row=>row.id===id);
 if(!credit||credit.reversedOn||credit.status!=='pending-approval'||!labelOk(approvedBy))fail('Escolha um crédito pendente e informe quem aprovou a liberação.');
 const next={...data,settlementCredits:data.settlementCredits.map(row=>row.id===id?{...row,status:'active',approvedBy:approvedBy.trim(),approvedOn:today}:row)};
 validateServiceCredits(next);
 return next;
}

export function cancelContractServiceCredit(data,{id,reason},today){
 const {serviceCredits}=contractSettlementBreakdown(data),credit=serviceCredits.find(row=>row.id===id);
 if(!credit||credit.reversedOn||!labelOk(reason))fail('Escolha o crédito e explique a correção.');
 if(credit.used>0)fail('Corrija a compensação já consumida antes de cancelar este crédito.');
 const next={...data,settlementCredits:data.settlementCredits.map(row=>row.id===id?{...row,reversedOn:today,reason:reason.trim()}:row)};
 validateServiceCredits(next);
 return next;
}

const directMethods=['Pix','Dinheiro','Transferência','Boleto','Cartão de débito'];
export function normalizeContractSettlement(parts,today){
 if(!Array.isArray(parts)||parts.length===0||parts.length>20)fail('Informe de 1 a 20 componentes do pagamento.');
 return parts.map(part=>{
  if(!part||!validAmount(part.amount)||!validDay(part.paidOn)||part.paidOn>today)fail('Informe o valor e a data real de cada componente.');
  const core={kind:part.kind,amount:part.amount,paidOn:part.paidOn};
  if(part.kind==='barter'){
   if(!validId(part.creditId)&&!labelOk(part.label))fail('Escolha um crédito ou descreva o serviço já consumido.');
   return {...core,...(validId(part.creditId)?{creditId:part.creditId}:{label:part.label.trim()})};
  }
  if(part.kind==='card'){
   const {net,installments,mode,firstDueOn}=part;
   if(!['monthly','advance'].includes(mode)||!Number.isInteger(installments)||installments<1||installments>1200||net!==0&&!validAmount(net)||net>part.amount||firstDueOn!=null&&(!validDay(firstDueOn)||firstDueOn<part.paidOn))fail('Confira o calendário e o líquido previsto da compra aprovada no cartão.');
   requireNetOrReason(net,part.zeroNetReason,'da compra no cartão');
   return {...core,method:'Cartão de crédito',net,mode,installments,firstDueOn:firstDueOn??null,...(net===0?{zeroNetReason:part.zeroNetReason.trim()}:{})};
  }
  if(part.kind!=='cash'||!directMethods.includes(part.method))fail('Escolha Pix, dinheiro, transferência, boleto ou cartão de débito para a parte em dinheiro.');
  const net=part.net??part.amount;
  if(net!==0&&!validAmount(net)||net>part.amount)fail('Informe o líquido real de cada entrada em dinheiro.');
  requireNetOrReason(net,part.zeroNetReason,'desta entrada em dinheiro');
  return {...core,method:part.method,net,...(net===0?{zeroNetReason:part.zeroNetReason.trim()}:{})};
 });
}
