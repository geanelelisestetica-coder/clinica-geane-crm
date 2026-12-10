import {validDay} from './workflow.js';
import {addFinanceMonths,calculateFinanceInstallment} from './finance-engine.js';
const uuid=v=>typeof v==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v);
const fail=(message,status=400)=>{const error=new Error(message);error.status=status;throw error;};
/** M6: o teto de 12 é o horizonte do clube, não um limite do parcelamento.
 * O Clube do Botox dura 12 meses por padrão (endOn = startOn + 12) e libera no máximo
 * 12/intervalMonths atendimentos (3 no plano de 4 meses, 2 no semestral);
 * por isso as parcelas pagas contam até 12 aqui. Já o linkedPaidBaseline
 * aceita 0–1200 porque é a contagem bruta do parcelamento vinculado, que
 * pode ter mais de 12 parcelas por outros motivos — o que passar de 12 não
 * libera atendimento extra do clube.
 * Fim da vigência explícito (Geane, 10/12/2026): quando o formulário informa
 * endOn, ele substitui o padrão de 12 meses (endOnExplicit=true); em branco,
 * o padrão continua valendo (endOnExplicit=false), sem afetar os planos
 * existentes. O fim explícito precisa ser igual ou posterior ao início. */
export const BOTOX_CLUB_MONTHS=12;
export function validateBotoxClub(value){
 if(!value||!['4-month','6-month'].includes(value.plan))fail('Escolha o plano do Glow 365 · Clube do Botox: 3 aplicações (a cada 4 meses) ou 2 aplicações (semestral).');
 if(!validDay(value.startOn)||!Number.isInteger(value.paidBaseline)||value.paidBaseline<0||value.paidBaseline>BOTOX_CLUB_MONTHS||!Number.isInteger(value.linkedPaidBaseline??0)||(value.linkedPaidBaseline??0)<0||(value.linkedPaidBaseline??0)>1200)fail('Confira a data do clube e as parcelas já pagas, de 0 a 12.');
 if(value.installmentId&&!uuid(value.installmentId)||typeof (value.notes??'')!=='string'||(value.notes||'').length>8000)fail('Confira o parcelamento e as observações do clube.');
 const explicitEnd=typeof value.endOn==='string'&&value.endOn!==''?value.endOn:null;
 if(explicitEnd&&!validDay(explicitEnd))fail('Confira o fim da vigência do clube.');
 if(explicitEnd&&explicitEnd<value.startOn)fail('O fim da vigência do clube precisa ser igual ou posterior ao início do contrato.');
 return {mode:'botox-club',title:'Clube do Botox',plan:value.plan,intervalMonths:value.plan==='4-month'?4:6,startOn:value.startOn,endOn:explicitEnd||addFinanceMonths(value.startOn,12),endOnExplicit:Boolean(explicitEnd),paidBaseline:value.paidBaseline,linkedPaidBaseline:value.installmentId?(value.linkedPaidBaseline??0):0,installmentId:value.installmentId||null,status:value.status==='cancelled'?'cancelled':'in_progress',notes:value.notes||'',items:[],scheduledOn:null};
}
export function botoxLinkedPaid(item){
 if(!item||item.archived||item.kind!=='installment')return 0;
 const d=item.data||{},paid=d.collectionPlan?calculateFinanceInstallment(d).entitlementPaidCount:d.paidCount,count=Number(paid||0)+Number(d.installmentNumberOffset||0);return Number.isInteger(count)&&count>=0?count:0;
}
export function botoxClubSummary(entries=[],installments=[]){
 const row=entries.filter(e=>!e.archived&&e.kind==='planning'&&e.data?.mode==='botox-club'&&e.data.status!=='cancelled').sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')))[0];if(!row)return null;
 const d=row.data,source=installments.find(i=>i.id===d.installmentId),sourceAvailable=!d.installmentId||Boolean(source&&!source.archived),paid=Math.min(BOTOX_CLUB_MONTHS,Math.max(0,Number(d.paidBaseline||0)+(d.installmentId?botoxLinkedPaid(source)-Number(d.linkedPaidBaseline||0):0))),interval=d.plan==='4-month'?4:6,unlocked=sourceAvailable?Math.floor(paid/interval):0;
 const appointments=entries.filter(e=>!e.archived&&e.kind==='appointment'&&e.data?.botoxClubId===row.id&&!['cancelled','missed'].includes(e.data.status)),used=[...new Set(appointments.map(e=>e.data.botoxClubCycle))],cycles=Array.from({length:12/interval},(_,index)=>{const cycle=index+1,appointment=appointments.find(e=>e.data.botoxClubCycle===cycle);return {cycle,requiredPaid:cycle*interval,status:appointment?'booked':cycle<=unlocked?'available':'locked',appointmentId:appointment?.id||null,scheduledOn:appointment?.data.scheduledOn||null,financialHold:appointment?.data.financialHold&&!appointment.data.financialHold.resolvedOn?appointment.data.financialHold:null,paymentCorrection:appointment?.data.paymentCorrection||null,attended:['attended','completed'].includes(appointment?.data.status)};});
 return {id:row.id,version:row.version,...d,paidCount:paid,sourceAvailable,unlocked,used:used.length,available:cycles.filter(c=>c.status==='available').length,financialHolds:cycles.filter(c=>c.financialHold).length,paymentCorrections:cycles.filter(c=>c.paymentCorrection).length,cycles};
}
/** Renovação dos clubes (doc §9). A vigência é anual; a renovação fica
 * pendente quando faltam 45 dias ou menos. Nada é renovado sozinho. */
export const CLUB_RENEWAL_WINDOW_DAYS=45;
/** Glow 365 É o Clube do Botox — um clube só, confirmado pela Geane em
 * 09/12/2026. Os planos dele são 2 aplicações, 3 aplicações e Full face.
 * O nome do clube aparece como "Glow 365 · Clube do Botox" porque ela usa
 * os dois nomes. O plano "Full face" pode corresponder à composição do
 * procedimento "Botox full face e bruxismo" do painel — confirmar quando a
 * Geane mandar o JSON exportado; nada foi presumido aqui. */
export const GLOW_365_STATUS='confirmed';
export const GLOW_365_NOTE='Glow 365 é o Clube do Botox — um clube só, com os planos 2 aplicações, 3 aplicações e Full face (confirmado pela Geane em 09/12/2026).';
export function clubRenewal({startOn,endOn}={},today){
 if(!validDay(endOn))return {status:'unknown',daysLeft:null,label:'Vigência a confirmar'};
 const days=Math.round((Date.parse(endOn+'T12:00:00Z')-Date.parse(today+'T12:00:00Z'))/86400000);
 if(days<0)return {status:'expired',daysLeft:days,label:'Vigência encerrada'};
 if(days<=CLUB_RENEWAL_WINDOW_DAYS)return {status:'renewal_soon',daysLeft:days,label:days===0?'Renovação pendente · vence hoje':days===1?'Renovação pendente · vence amanhã':'Renovação pendente · '+days+' dias restantes'};
 return {status:'active',daysLeft:days,label:'Ativo · '+days+' dias restantes'};
}
/** Resumo unificado de um clube anual a partir de uma linha de controle
 * de contrato (mesmo formato para o Clube do Botox e o Clube Pele em
 * Dia). Benefícios, descontos e brindes ainda não têm registro no
 * sistema: o controle deles depende de a Geane definir o que cada clube
 * oferece. */
export function annualClubSummary(row={},today){
 if(!row||!row.club)return null;
 const renewal=clubRenewal({startOn:row.startOn,endOn:row.endOn},today||new Date().toISOString().slice(0,10));
 return {kind:row.club,name:row.title||(row.club==='botox'?'Clube do Botox':row.club==='skin'?'Clube Pele em Dia':'Clube'),startOn:row.startOn||null,endOn:row.endOn||null,total:row.total??null,paid:row.paid??null,balance:row.balance??null,paidInstallments:row.paidInstallments??null,sessionsTotal:row.count??null,sessionsUsed:row.used??0,sessionsAvailable:row.available??null,renewal};
}
export function validateBotoxClubReferences(data,{entries=[],installments=[],currentId=null,personId}={}){
 if(data.mode==='botox-club'){
  if(entries.some(e=>e.id!==currentId&&!e.archived&&e.kind==='planning'&&e.data?.mode==='botox-club'&&e.data.status!=='cancelled'))fail('Esta paciente já tem um plano do Clube do Botox. Edite o plano existente.',409);
  const source=installments.find(i=>i.id===data.installmentId&&(!personId||i.data?.personId===personId));if(data.installmentId&&(!source||source.archived))fail('Escolha um parcelamento ativo vinculado a esta paciente.');
  if(data.installmentId&&data.linkedPaidBaseline!==botoxLinkedPaid(source))fail('As parcelas mudaram. Atualize a ficha e confira o total já pago.',409);
  const replaced=entries.map(e=>e.id===currentId?{...e,data}:e);if(!currentId)replaced.push({id:'new',kind:'planning',data});
  const summary=botoxClubSummary(replaced,installments);if(summary&&summary.cycles.some(c=>c.status==='booked'&&c.requiredPaid>summary.paidCount&&!c.financialHold&&!c.paymentCorrection&&!c.attended))fail('Preserve as parcelas necessárias para os atendimentos já liberados e agendados.');return true;
 }
 if(data.botoxClubId){
  const summary=botoxClubSummary(entries,installments);if(!summary||summary.id!==data.botoxClubId)fail('Plano do Clube do Botox não encontrado nesta ficha.');
  if(['cancelled','missed'].includes(data.status))return true;
  const cycle=summary.cycles.find(c=>c.cycle===data.botoxClubCycle),existing=entries.find(e=>e.id===currentId&&!e.archived&&e.kind==='appointment'&&!['cancelled','missed'].includes(e.data.status)&&e.data.botoxClubId===data.botoxClubId&&e.data.botoxClubCycle===data.botoxClubCycle),preserved=existing&&(existing.data.financialHold||existing.data.paymentCorrection||['attended','completed'].includes(existing.data.status));
  /** Aviso em vez de bloqueio (Geane, 09/12/2026): com mensalidade em
   * aberto, a sessão pode ser registrada quando a equipe confirma o aviso
   * no ato do registro (data.confirmOpenInstallment). Sem o sinal, a
   * liberação por parcelas continua valendo. Ciclo inexistente ou
   * parcelamento desvinculado nunca são liberados pela confirmação. */
  if(!cycle||!summary.sourceAvailable)fail('Este atendimento será liberado quando completar as parcelas do plano.');
  if(summary.paidCount<cycle.requiredPaid&&!preserved&&data.confirmOpenInstallment!==true)fail('Este atendimento será liberado quando completar as parcelas do plano.');
  if(cycle.appointmentId&&cycle.appointmentId!==currentId)fail('Este atendimento do clube já foi agendado. Edite o agendamento existente.',409);
 }
 return true;
}
