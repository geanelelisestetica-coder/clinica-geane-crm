// Servidor: transições do Relacionamento que exigem checagens entre
// registros (pontos, recompensa de indicação, uso de cashback). Escritas
// simples passam pelo patient-chart-save genérico; aqui ficam só as ações
// dedicadas. Espelha lib/patient-chart-documents.js.
// Regras centrais: sem ganho ou recompensa duplicada; recompensa financeira
// de indicação vai para a carteira de créditos do Financeiro (crédito
// promocional, nunca entrada bancária); cashback é crédito promocional e
// nunca é contado como pontos E crédito sem regra expressa; cobranças
// financeiras nunca são automáticas.
import '../public/relationship-lib.js';

const R=globalThis.GeaneRelationshipLib;
const {validateRelationshipLoyaltyMovement,validateRelationshipCashback,referralRewardAmount,loyaltyBalance,cashbackBalance,decimal,plain,fail,uuid,own}=R;

export const RELATIONSHIP_ACTION_KINDS=[
 'patient-chart-relationship-loyalty','patient-chart-relationship-referral-release',
 'patient-chart-relationship-cashback-use',
];

export function validateRelationshipAction(action,body){
 if(!own(body)||!uuid(body.personId)||!uuid(body.requestId))fail('Atualize a ficha antes de salvar.');
 if(action==='patient-chart-relationship-loyalty'){
  if(!own(body.movement))fail('Informe a movimentação de pontos.');
  return {kind:'relationship-loyalty'};
 }
 if(action==='patient-chart-relationship-referral-release'){
  if(!uuid(body.referralId)||!Number.isInteger(body.referralVersion)||body.referralVersion<1)fail('Escolha a indicação para liberar a recompensa.');
  return {kind:'relationship-referral'};
 }
 if(action==='patient-chart-relationship-cashback-use'){
  if(!uuid(body.cashbackId)||!Number.isInteger(body.cashbackVersion)||body.cashbackVersion<1||!R.decimal(body.amount)||body.amount<=0)fail('Informe o cashback e o valor a utilizar.');
  return {kind:'relationship-cashback'};
 }
 fail('Operação de relacionamento não encontrada.',404);
}

// Movimentação de pontos com checagem contra os movimentos existentes:
// sem ganho duplicado para o mesmo procedimento e sem resgatar acima do
// saldo disponível. Devolve o movimento normalizado (sem gravar).
export function loyaltyMovementFor({movements=[],movement}={}){
 const normalized=R.validateRelationshipLoyaltyMovement(movement,{movements:movements.map(row=>row.data||row)});
 if(normalized.type==='redeem'&&normalized.points>0)fail('O resgate usa pontos com valor negativo.');
 return normalized;
}

// Liberação da recompensa de uma indicação já aprovada pela profissional.
// Devolve o crédito a criar na carteira (Financeiro) e a indicação
// atualizada. O Financeiro cria o crédito com origem "indication" — que
// vira pending-approval e é aprovado lá, sem entrada bancária.
export function referralReleaseFor({referral,contractAmount=null,today}={}){
 const data=R.plain(referral?.data||referral||{});
 if(data.rewardType==='none'||!data.rewardType)fail('Esta indicação não tem recompensa.');
 if(data.rewardType==='points'||data.rewardType==='courtesy'||data.rewardType==='benefit')fail('Recompensa de pontos, cortesia ou benefício é liberada pela ficha, sem passar pela carteira.');
 if(data.rewardStatus!=='approved')fail('Aprove a recompensa antes de liberar na carteira.');
 if(data.walletCreditId)fail('Esta recompensa já foi liberada na carteira.');
 const amount=R.referralRewardAmount(data,{contractAmount});
 if(!amount||amount<=0)fail('Confira o valor da recompensa antes de liberar.');
 return {
  credit:{label:'Indicação — '+(data.referredName||'indicada'),amount,recordedOn:today||null,origin:'indication',status:'pending-approval',restriction:''},
  referral:{...data,rewardStatus:'released'},
 };
}

// Uso do cashback: valida o valor contra o saldo restante deste registro
// (amount − usedAmount) e devolve o crédito promocional a criar na carteira
// e o registro atualizado. Uso parcial mantém o registro disponível com o
// restante; uso total marca como utilizado. O crédito é promocional —
// nunca é contado também como pontos sem regra expressa.
export function cashbackUseFor({cashback,amount,today}={}){
 const data=R.plain(cashback?.data||cashback||{});
 if(data.status!=='available')fail('Só é possível usar cashback disponível.');
 const remaining=Number(data.amount||0)-Number(data.usedAmount||0);
 if(!R.decimal(amount)||amount<=0||amount>remaining)fail('O valor a utilizar é maior que o cashback disponível.');
 const usedAmount=Number(data.usedAmount||0)+amount;
 const fullyUsed=usedAmount>=Number(data.amount||0);
 return {
  credit:{label:'Cashback — '+(data.campaignName||'campanha'),amount,recordedOn:today||null,origin:'bonus',status:'pending-approval',restriction:data.restriction||''},
  cashback:{...data,usedAmount,status:fullyUsed?'used':'available',usedOn:fullyUsed?today:data.usedOn||null},
 };
}

export function relationshipHistoryTitle(kind){
 return {
  'relationship-preferences':'Preferências de relacionamento',
  'relationship-tag':'Etiqueta',
  'relationship-loyalty':'Fidelidade — pontos',
  'relationship-referral':'Indicação',
  'relationship-survey':'Pesquisa de satisfação',
  'relationship-automation':'Automação',
  'relationship-cashback':'Cashback',
  'relationship-complaint':'Intercorrência',
  'relationship-interaction':'Interação',
  'relationship-opportunity':'Oportunidade',
 }[kind]||kind;
}
