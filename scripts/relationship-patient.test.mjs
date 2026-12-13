// Relacionamento da paciente (§06, Geane 10/12/2026): regras centrais da
// lib pura e das transições do servidor — sem duplicidade, sem recompensa
// ou ponto duplicado, sem cobrança financeira automática, NPS como
// diferença percentual.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
 validateRelationshipAction, loyaltyMovementFor, referralReleaseFor, cashbackUseFor,
} from '../lib/patient-chart-relationship.js';
import {validateChartData, validateChartRequest} from '../lib/patient-chart.js';

await import('../public/relationship-lib.js');
const R = globalThis.GeaneRelationshipLib;
const today = '2026-11-08';
const personId = '40000000-0000-4000-8000-000000000001';
const requestId = '40000000-0000-4000-8000-000000000002';
const bioId = '40000000-0000-4000-8000-000000000003';
const botoxId = '40000000-0000-4000-8000-000000000004';

test('NPS é diferença percentual, não média', () => {
 const surveys = [
  {data: {kind: 'nps', score: 10}}, {data: {kind: 'nps', score: 9}},
  {data: {kind: 'nps', score: 8}}, {data: {kind: 'nps', score: 5}},
 ];
 const summary = R.npsSummary(surveys);
 assert.equal(summary.count, 4);
 assert.equal(summary.promoters, 2);
 assert.equal(summary.neutrals, 1);
 assert.equal(summary.detractors, 1);
 assert.equal(summary.nps, 25); // 50% promotoras − 25% detratoras
 assert.equal(R.npsBand(9), 'promoter');
 assert.equal(R.npsBand(7), 'neutral');
 assert.equal(R.npsBand(6), 'detractor');
});

test('automações financeiras são recusadas — cobrança nunca é automática', () => {
 for (const kind of ['finance-charge', 'payment-reminder', 'overdue-notice', 'collection']) {
  assert.throws(() => R.validateRelationshipAutomation({kind}), /nunca são automáticas/);
 }
 assert.equal(R.validateRelationshipAutomation({kind: 'birthday'}).kind, 'birthday');
});

test('intercorrência aberta pausa mensagens comerciais até a resolução', () => {
 const automation = {kind: 'benefits', status: 'active'};
 assert.equal(R.automationEffectiveStatus({automation}), 'active');
 assert.equal(R.automationEffectiveStatus({automation, hasOpenComplaint: true}), 'paused');
 assert.equal(R.automationEffectiveStatus({automation: {kind: 'post-procedure', status: 'active'}, hasOpenComplaint: true}), 'active');
 assert.equal(R.automationEffectiveStatus({automation, promoOptOut: true}), 'paused');
 assert.equal(R.automationEffectiveStatus({automation, contactPreference: 'do_not_contact'}), 'paused');
});

test('pontos: sem ganho duplicado para o mesmo procedimento e sem resgate acima do saldo', () => {
 const movements = [{data: {type: 'earn', points: 200, source: 'automatic', status: 'available', procedureId: botoxId}}];
 assert.throws(() => loyaltyMovementFor({movements, movement: {type: 'earn', points: 200, reason: 'Botox', source: 'automatic', procedureId: botoxId}}), /já foram registrados/);
 assert.throws(() => loyaltyMovementFor({movements, movement: {type: 'redeem', points: -300, reason: 'Resgate', source: 'manual'}}), /mais pontos do que o saldo/);
 const earned = loyaltyMovementFor({movements, movement: {type: 'earn', points: 50, reason: 'Pesquisa respondida', source: 'manual'}});
 assert.equal(earned.status, 'available');
 const redeemed = loyaltyMovementFor({movements, movement: {type: 'redeem', points: -150, reason: 'Resgate', source: 'manual'}});
 assert.equal(redeemed.points, -150);
 assert.deepEqual(R.loyaltyBalance([...movements, {data: earned}, {data: redeemed}]), {available: 100, pending: 0, used: 150});
});

test('recompensa de indicação: só libera depois da aprovação e nunca duas vezes', () => {
 const referral = {rewardType: 'fixed', rewardValue: 200, rewardStatus: 'pending-approval', referredName: 'Mariana Lopes'};
 assert.throws(() => referralReleaseFor({referral, today}), /Aprove a recompensa/);
 const released = referralReleaseFor({referral: {...referral, rewardStatus: 'approved'}, today});
 assert.equal(released.credit.amount, 200);
 assert.equal(released.credit.origin, 'indication');
 assert.equal(released.credit.status, 'pending-approval');
 assert.equal(released.referral.rewardStatus, 'released');
 assert.throws(() => referralReleaseFor({referral: {...referral, rewardStatus: 'approved', walletCreditId: 'x'}, today}), /já foi liberada/);
 const percent = referralReleaseFor({referral: {rewardType: 'percent', rewardValue: 10, rewardStatus: 'approved', referredName: 'Ana'}, contractAmount: 1890, today});
 assert.equal(percent.credit.amount, 189);
 assert.throws(() => referralReleaseFor({referral: {rewardType: 'points', rewardPoints: 80, rewardStatus: 'approved'}, today}), /sem passar pela carteira/);
});

test('cashback: uso parcial mantém o restante disponível; uso total marca como utilizado', () => {
 const cashback = {campaignName: 'Cashback preenchimento — 5%', amount: 45, status: 'available', usedAmount: 0, restriction: 'Válido para procedimentos'};
 assert.throws(() => cashbackUseFor({cashback, amount: 50, today}), /maior que o cashback disponível/);
 const partial = cashbackUseFor({cashback, amount: 20, today});
 assert.equal(partial.cashback.status, 'available');
 assert.equal(partial.cashback.usedAmount, 20);
 assert.equal(partial.credit.origin, 'bonus');
 assert.equal(partial.credit.status, 'pending-approval');
 const full = cashbackUseFor({cashback: partial.cashback, amount: 25, today});
 assert.equal(full.cashback.status, 'used');
 assert.equal(full.cashback.usedAmount, 45);
 assert.deepEqual(R.cashbackBalance([{data: cashback}]), {pending: 0, available: 45, used: 0});
 assert.deepEqual(R.cashbackBalance([{data: partial.cashback}]), {pending: 0, available: 25, used: 20});
});

test('WhatsApp não é simulado sem a integração oficial configurada', () => {
 assert.throws(() => R.validateRelationshipInteraction({type: 'whatsapp', subject: 'Confirmação', sentVia: 'whatsapp-api'}, {whatsappConfigured: false}), /não está configurada/);
 assert.equal(R.validateRelationshipInteraction({type: 'whatsapp', subject: 'Confirmação', sentVia: 'manual'}).sentVia, 'manual');
 assert.throws(() => R.validateRelationshipInteraction({type: 'complaint', subject: 'Dor'}), /Descreva o relato/);
});

test('modelo de mensagem rejeita campo dinâmico desconhecido e pré-visualiza os conhecidos', () => {
 assert.throws(() => R.validateMessageTemplate({name: 'Teste', category: 'clinical', body: 'Olá {{diagnostico}}'}), /desconhecido/);
 const rendered = R.renderMessageTemplate({body: 'Olá {{preferredName}}, sua consulta é {{appointmentDate}}.'}, {preferredName: 'Carla', appointmentDate: '03/12/2026'});
 assert.equal(rendered.text, 'Olá Carla, sua consulta é 03/12/2026.');
 assert.deepEqual(rendered.missing, []);
 assert.deepEqual(R.renderMessageTemplate({body: 'Oi {{preferredName}} — {{surveyLink}}'}, {preferredName: 'Carla'}).missing, ['surveyLink']);
});

test('oportunidades derivam dos registros: proposta pendente aparece, contratado não é nova venda', () => {
 const planItemId = '40000000-0000-4000-8000-000000000010';
 const planning = [{id: 'p1', data: {mode: 'procedure-plan', title: 'Rejuvenescimento Global', status: 'in_progress', items: [
  {id: planItemId, name: 'Preenchimento labial', procedureKey: 'filler', quantity: 1, unitPrice: 1890},
  {id: 'item-malar', name: 'Preenchimento malar', procedureKey: 'filler', quantity: 2, unitPrice: 1890},
 ]}}];
 const proposalItemId = '40000000-0000-4000-8000-000000000011';
 const budgets = [{id: 'b1', data: {mode: 'proposal', status: 'presented', presentedOn: '2026-10-26', items: [
  {id: proposalItemId, planItemId, name: 'Preenchimento labial', procedureKey: 'filler', quantity: 1, unitPrice: 1890, status: 'pending'},
 ]}}];
 const opps = R.relationshipOpportunities({planning, budgets, contracts: [], controls: [], procedures: [], appointments: [], clubs: [], today});
 assert.equal(opps.filter(item => item.kind === 'proposal-pending').length, 1);
 assert.equal(opps.filter(item => item.kind === 'planned-not-proposed').length, 1);
 assert.equal(opps.find(item => item.kind === 'proposal-pending').title, 'Preenchimento labial');
 // Depois de contratar o item da proposta, ele some das oportunidades.
 const contracts = [{data: {proposalItems: [{id: proposalItemId, name: 'Preenchimento labial', quantity: 1}]}}];
 const after = R.relationshipOpportunities({planning, budgets, contracts, controls: [], procedures: [], appointments: [], clubs: [], today});
 assert.equal(after.filter(item => item.kind === 'proposal-pending').length, 0);
 assert.equal(after.filter(item => item.kind === 'planned-not-proposed').length, 1);
});

test('régua pós-procedimento: passos do bioestimulador, vencido e janela de 60 dias', () => {
 const procedures = [
  {id: bioId, procedure_key: 'biostimulator', procedure_name: 'Bioestimulador de colágeno', performed_on: '2026-10-15', status: 'active'},
  {id: botoxId, procedure_key: 'botox', procedure_name: 'Botox', performed_on: '2026-08-03', status: 'active'},
 ];
 const interactions = [{data: {followUpKey: bioId + ':0'}}, {data: {followUpKey: bioId + ':7'}}];
 const steps = R.followUpSteps({procedures, interactions, today});
 assert.equal(steps.length, 4);
 assert.equal(steps[0].date, '2026-10-15');
 assert.equal(steps[0].status, 'done');
 assert.equal(steps[2].date, '2026-10-30');
 assert.equal(steps[2].status, 'overdue');
 assert.equal(steps[2].steps[0].label, 'Retorno — 15 dias');
 assert.equal(steps[3].date, '2026-11-14');
 assert.equal(steps[3].status, 'scheduled');
 // O botox de agosto está fora da janela de 60 dias e não gera passo vencido.
 assert.ok(!steps.some(step => step.procedures.includes('Botox')));
 const actions = R.relationshipNextActions({tasks: [], followUps: steps, surveys: [], referrals: [], clubs: [], today});
 assert.equal(actions[0].action, 'follow-up');
 assert.equal(actions[0].urgent, true);
});

test('validateChartData aceita os novos kinds e validateChartRequest roteia as ações dedicadas', () => {
 assert.equal(validateChartData('relationship-preferences', {channel: 'whatsapp', contactTime: 'afternoon', aestheticPreference: 'natural'}).channel, 'whatsapp');
 assert.deepEqual(validateChartData('relationship-preferences', {preferredName: 'Carla', channel: 'whatsapp', interests: ['skincare', 'autocuidado', 'maquiagem leve'], particularities: 'Prefere o período da tarde.', promoOptOut: false}).interests, ['skincare', 'autocuidado', 'maquiagem leve']);
 assert.throws(() => validateChartData('relationship-preferences', {channel: 'whatsapp', interests: 'skincare'}), /lista/);
 assert.throws(() => validateChartData('relationship-preferences', {channel: 'telegram'}), /canal de contato/);
 assert.equal(validateChartData('relationship-loyalty', {type: 'earn', points: 50, reason: 'Pesquisa', source: 'manual'}).points, 50);
 assert.throws(() => validateChartData('relationship-automation', {kind: 'finance-charge'}), /nunca são automáticas/);
 assert.equal(validateChartData('relationship-survey', {kind: 'nps', score: 9, status: 'responded'}).score, 9);
 assert.throws(() => validateChartData('relationship-survey', {kind: 'nps', score: 11}), /0 a 10/);
 assert.equal(validateChartRequest('patient-chart-relationship-loyalty', {personId, requestId, movement: {type: 'earn', points: 10, reason: 'x', source: 'manual'}}).kind, 'relationship-loyalty');
 assert.throws(() => validateChartRequest('patient-chart-relationship-referral-release', {personId, requestId}), /Escolha a indicação/);
 assert.throws(() => validateChartRequest('patient-chart-relationship-cashback-use', {personId, requestId, cashbackId: bioId, cashbackVersion: 1, amount: 0}), /Informe o cashback/);
 assert.throws(() => validateChartRequest('patient-chart-relationship-unknown', {personId, requestId}), /não encontrada/);
});
