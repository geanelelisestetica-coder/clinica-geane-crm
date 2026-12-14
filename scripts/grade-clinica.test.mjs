import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultPricingBasis, pricingBasisTotals, clinicalHourCents, validatePricingBasis,
  pricingForProcedure, simulateProcedureRevenue, normalizeProcedureCadence, normalizeCadenceSteps,
  cadenceStepFor, cadenceOverrideForCatalog, suppliesCostCents, PRICING_TAX_PARTS,
} from '../lib/procedure-costing.js';
import { buildClinicCatalog } from '../lib/clinic-settings.js';
import { PRICING_PANEL_SEED } from './pricing-panel-seed.mjs';
import { procedurePlan } from '../lib/relationship-engine.js';
await import('../public/avisos-lib.js');
const { buildAvisos, countAvisos, unreadAvisos, unreadCount, markAllReadIds } = globalThis.GeaneAvisosLib;
await import('../public/agenda-grade-lib.js');
const { slotIndex, eventDurationMinutes, eventSlotSpan, eventTone, eventToneLabel, weekFirstDay, monthCells, intervalLabel, addMonths, greeting, nextAppointment, initials, whatsappLink, isDay, addMinutes, endTime, agendaEventEnd, VISIT_TYPES, visitTypeOf, visitTypeLabel, overlaps, findConflicts, expandRecurrence, applyAgendaPrivacy, freeSlots, freeIntervals, gridLayout, AGENDA_EVENT_KINDS, normalizeAgendaEvent } = globalThis.GeaneAgendaGrade;
await import('../public/session-progress-lib.js');
const { formatSessionProgress } = globalThis.GeaneSessionProgress;
import { JSDOM } from 'jsdom';
import { readFile, readdir } from 'node:fs/promises';

// Composição do botox terço superior e nefertite, conforme o painel: os
// valores da lista são o total da linha; o custo unitário é linha ÷ quantidade.
const botoxSupplies = [
  ['Gase', 10, 'un', 6.4], ['Álcool', 10, 'ml', 1.5], ['Máscara', 1, 'un', 30],
  ['Clorexidina', 5, 'ml', 10], ['Touca', 1, 'un', 30], ['Luva', 4, 'un', 25],
  ['Lençol', 2, 'un', 270], ['Seringa 3 ml', 1, 'un', 33], ['Agulha 22g', 1, 'un', 12],
  ['Soro', 10, 'ml', 20], ['Seringa Botox', 4, 'un', 170], ['Toxina Nabota 200u', 55, 'un', 450],
].map(([name, quantity, unit, unitCostCents]) => ({ name, quantity, unit, unitCostCents }));

test('hora clínica: (custos fixos + lucro) ÷ horas do mês', () => {
  const totals = pricingBasisTotals(defaultPricingBasis());
  assert.equal(totals.fixedTotalCents, 508030);
  assert.equal(totals.monthlyGoalCents, 1508030);
  assert.equal(totals.productiveHours, 120);
  assert.equal(clinicalHourCents(defaultPricingBasis()), 12567);
});

test('fórmula do painel: botox terço superior e nefertite', () => {
  const pricing = pricingForProcedure({ minutes: 60, marginPercent: 40, insumos: botoxSupplies, currentPriceCents: 99000 });
  assert.equal(pricing.ready, true);
  assert.equal(pricing.timeCostCents, 12567);
  assert.equal(pricing.insumosCostCents, 26504);
  assert.equal(pricing.suggestedPriceCents, 75971);
  assert.deepEqual(pricing.taxParts.map(part => part.amountCents), [4558, 1519, 9117]);
  assert.equal(pricing.totalCostCents, 54265);
  assert.equal(pricing.marginCents, 21706);
  assert.equal(pricing.currentProfitCents, 44735);
  assert.equal(pricing.needsReview, false);
});

test('preços para revisar: sugerido maior que o atual', () => {
  const peim = pricingForProcedure({ minutes: 60, marginPercent: 20, insumos: [{ name: 'Insumos', quantity: 1, unit: 'un', unitCostCents: 1227 }], currentPriceCents: 20000 });
  assert.equal(peim.suggestedPriceCents, 21780);
  assert.equal(peim.totalCostCents, 18151);
  assert.equal(peim.needsReview, true);
  const limpeza = pricingForProcedure({ minutes: 90, marginPercent: 20, insumos: [{ name: 'Insumos', quantity: 1, unit: 'un', unitCostCents: 2697 }], currentPriceCents: 21000 });
  assert.equal(limpeza.suggestedPriceCents, 34023);
  assert.equal(limpeza.totalCostCents, 28352);
  assert.equal(limpeza.currentProfitCents, -7352);
  assert.equal(limpeza.needsReview, true);
});

test('sem tempo informado não há preço sugerido', () => {
  assert.equal(pricingForProcedure({ marginPercent: 40, insumos: [] }), null);
  const noMargin = pricingForProcedure({ minutes: 60, insumos: [] });
  assert.equal(noMargin.ready, false);
});

test('base inválida é rejeitada', () => {
  assert.throws(() => validatePricingBasis({ ...defaultPricingBasis(), daysPerMonth: 0 }), /dias trabalhados/);
  assert.throws(() => validatePricingBasis({ ...defaultPricingBasis(), fixedCosts: [{ id: 'x', name: 'X', amountCents: -1 }] }), /valor de cada custo fixo/);
});

test('simulador: faturamento e lucro por quantidade', () => {
  const pricing = pricingForProcedure({ minutes: 60, marginPercent: 40, insumos: botoxSupplies, currentPriceCents: 99000 });
  assert.deepEqual(simulateProcedureRevenue(pricing, 3), { quantity: 3, revenueCents: 297000, profitCents: 134205 });
  assert.equal(simulateProcedureRevenue(pricing, 0), null);
});

test('cadência: normalização e valores inválidos', () => {
  assert.deepEqual(
    normalizeProcedureCadence({ posDias: [7, 1, 1, 30], avisoVencimentoDias: 120, retornoDias: 15, novaSessaoDias: 150 }),
    { posDias: [1, 7, 30], avisoVencimentoDias: 120, retornoDias: 15, novaSessaoDias: 150, passos: null },
  );
  assert.equal(normalizeProcedureCadence({}), null);
  assert.equal(normalizeProcedureCadence(null), null);
  assert.throws(() => normalizeProcedureCadence({ posDias: [-1] }), /pós-procedimento/);
  assert.throws(() => normalizeProcedureCadence({ novaSessaoDias: 731 }), /cadência/);
});

test('cadência editada prevalece sobre a régua padrão no plano', () => {
  const procedure = { id: 'p1', procedure_key: 'botox', performed_on: '2026-11-01', status: 'active' };
  const standard = procedurePlan(procedure);
  assert.deepEqual(standard.steps.filter(step => step.step_key.startsWith('D')).map(step => step.step_key), ['D1', 'D15', 'D30', 'D90']);
  assert.equal(standard.maintenance_on, '2027-03-01');
  const custom = procedurePlan(procedure, { cadence: { posDias: [1, 7], retornoDias: 15, avisoVencimentoDias: 120, novaSessaoDias: 150 } });
  const byKey = Object.fromEntries(custom.steps.map(step => [step.step_key, step.scheduled_on]));
  assert.equal(byKey.D1, '2026-11-02');
  assert.equal(byKey.D7, '2026-11-08');
  assert.equal(byKey.return, '2026-11-16');
  assert.equal(byKey['expired-warning'], '2027-03-01');
  assert.equal(byKey.maintenance, '2027-03-31');
  assert.equal(custom.maintenance_on, '2027-03-31');
  assert.equal(custom.steps.some(step => step.step_key === 'D15'), false);
});

test('cadência do catálogo é encontrada pela chave do procedimento', () => {
  const catalog = [{ id: 'x', data: { procedureKey: 'botox', cadencia: { posDias: [1, 7] } } }];
  assert.deepEqual(cadenceOverrideForCatalog(catalog, 'botox'), { posDias: [1, 7], avisoVencimentoDias: null, retornoDias: null, novaSessaoDias: null, passos: null });
  assert.equal(cadenceOverrideForCatalog(catalog, 'peeling'), null);
  assert.equal(cadenceOverrideForCatalog([], 'botox'), null);
});

test('cadência editada: passos com finalidade e mensagem por etapa', () => {
  const cadence = normalizeProcedureCadence({ passos: [{ dias: 3, finalidade: 'assistencial', mensagem: 'Como está a recuperação?' }, { dias: 10, finalidade: 'manutencao', mensagem: '' }] });
  assert.deepEqual(cadence.posDias, [3, 10]);
  assert.deepEqual(cadence.passos, [{ dias: 3, finalidade: 'assistencial', mensagem: 'Como está a recuperação?' }, { dias: 10, finalidade: 'manutencao', mensagem: null }]);
  // Os dias das mensagens passam a ser os dias dos passos (fonte única).
  assert.deepEqual(normalizeProcedureCadence({ posDias: [1, 30], passos: [{ dias: 5, finalidade: null, mensagem: null }] }).posDias, [5]);
  assert.equal(cadenceStepFor(cadence, 3)?.finalidade, 'assistencial');
  assert.equal(cadenceStepFor(cadence, 10)?.mensagem, null);
  assert.equal(cadenceStepFor(cadence, 7), null);
  assert.equal(cadenceStepFor(null, 3), null);
  assert.throws(() => normalizeCadenceSteps([{ dias: 3 }, { dias: 3 }]), /mesmo dia/);
  assert.throws(() => normalizeCadenceSteps([{ dias: 3, finalidade: 'outra' }]), /finalidade/);
  assert.throws(() => normalizeCadenceSteps([{ dias: 400 }]), /dias/);
  assert.throws(() => normalizeCadenceSteps([]), /etapas/);
});

test('cadência editada: finalidade do passo vale no plano', () => {
  const procedure = { id: 'p1', procedure_key: 'botox', performed_on: '2026-11-01', status: 'active' };
  const custom = procedurePlan(procedure, { cadence: { passos: [{ dias: 3, finalidade: 'assistencial', mensagem: 'Como está a recuperação?' }, { dias: 10, finalidade: 'manutencao', mensagem: null }] } });
  const byKey = Object.fromEntries(custom.steps.map(step => [step.step_key, step]));
  assert.deepEqual(Object.keys(byKey).filter(key => key.startsWith('D')), ['D3', 'D10']);
  assert.equal(byKey.D3.purpose, 'assistencial');
  assert.equal(byKey.D10.purpose, 'manutencao');
  assert.equal(byKey.D3.scheduled_on, '2026-11-04');
});

test('avisos: tarefa vencida expira e não entra; confirmações, renovações, recebíveis e vencimentos agregam', () => {
  const input = {
    today: '2026-12-08',
    tasks: [
      { id: 't1', status: 'pending', scheduled_on: '2026-12-05', step_label: 'D30', patient_name: 'Ana', person_id: 'p1' },
      { id: 't2', status: 'pending', scheduled_on: '2026-12-09', step_label: 'D15', patient_name: 'Bia', person_id: 'p2' },
      { id: 't3', status: 'sent', scheduled_on: '2026-12-01', step_label: 'D1', patient_name: 'Cia', person_id: 'p3' },
    ],
    agenda: [
      { id: 'a1', on: '2026-12-08', status: 'scheduled', patient: 'Ana', title: 'Retorno', time: '14:00', personId: 'p1' },
      { id: 'a2', on: '2026-12-09', status: 'scheduled', patient: 'Bia', title: 'Avaliação', time: '10:00', personId: 'p2' },
    ],
    memberships: [
      { id: 'm1', name: 'Clube do Botox', endOn: '2026-12-20', personId: 'p1', personName: 'Ana' },
      { id: 'm2', name: 'Clube da Pele em Dia', endOn: '2027-03-01', personId: 'p2', personName: 'Bia' },
    ],
    receivables: [
      { id: 'r1', dueOn: '2026-12-01', status: 'pending', label: 'Parcela 2 de 3', personName: 'Ana', amountCents: 50000 },
      { id: 'r2', dueOn: '2026-12-01', status: 'paid', label: 'Parcela 1 de 3', personName: 'Ana', amountCents: 50000 },
    ],
    expiredProcedures: [
      { id: 'e1', maintenanceOn: '2026-12-08', procedureName: 'Botox', personId: 'p1', personName: 'Ana' },
    ],
  };
  const list = buildAvisos(input);
  assert.deepEqual(list.map(item => item.kind), ['recebivel-vencido', 'confirmar-hoje', 'procedimento-vencido', 'renovacao-clube']);
  assert.equal(countAvisos(input), 4);
  assert.equal(list.find(item => item.kind === 'renovacao-clube').title, 'Renovação do Clube do Botox em 12 dias');
  assert.equal(buildAvisos({ today: '2026-12-08' }).length, 0);
});

// Valores replicados do painel publicado, confirmados pela Geane em 08/12/2026:
// 21 procedimentos + Clube da pele. O Clube do Botox tem duas variantes no
// painel dela ("Clube 2x" e "Clube 3x"), mas só no navegador do computador
// dela — o seed publicado não as traz, então ficam com a lista vazia,
// editável, até ela exportar o JSON do painel.
test('seed do painel: 21 procedimentos com tempo, margem, preço e insumos', () => {
  const priced = PRICING_PANEL_SEED.filter(item => item.minutes != null);
  assert.equal(priced.length, 21);
  assert.equal(PRICING_PANEL_SEED.length, 22);
  for (const item of priced) {
    assert.ok(item.marginPercent >= 20 && item.marginPercent <= 45, `${item.name}: margem ${item.marginPercent}`);
    assert.ok(item.price > 0, `${item.name}: preço ${item.price}`);
    assert.ok((item.insumos || []).length > 0, `${item.name}: sem insumos`);
  }
  assert.equal(PRICING_PANEL_SEED.some(item => item.name.toLowerCase().includes('clube do botox')), false);
  assert.equal(PRICING_PANEL_SEED.some(item => /clube [23]x/i.test(item.name)), false);
});

test('seed do painel: botox confere com o painel; Peim e Limpeza para revisar', () => {
  const botox = PRICING_PANEL_SEED.find(item => item.name === 'Botox terço superior e nefertite');
  assert.equal(suppliesCostCents(botox.insumos), 26504);
  const pricing = pricingForProcedure({
    minutes: botox.minutes, marginPercent: botox.marginPercent, insumos: botox.insumos,
    otherCostsCents: botox.otherCostsCents ?? 0, currentPriceCents: Math.round(botox.price * 100),
  });
  assert.equal(pricing.suggestedPriceCents, 75971);
  assert.equal(pricing.totalCostCents, 54265);
  assert.equal(pricing.currentProfitCents, 44735);
  assert.equal(pricing.needsReview, false);
  const flagged = PRICING_PANEL_SEED
    .filter(item => item.minutes != null)
    .map(item => ({ item, pricing: pricingForProcedure({
      minutes: item.minutes, marginPercent: item.marginPercent, insumos: item.insumos,
      otherCostsCents: item.otherCostsCents ?? 0, currentPriceCents: Math.round(item.price * 100),
    }) }))
    .filter(({ pricing: p }) => p?.needsReview)
    .map(({ item }) => item.name);
  assert.deepEqual(flagged, ['Peim', 'Limpeza de pele']);
});

test('seed do painel: Clube da pele com 14 insumos e R$ 1.075,61, sem preço sugerido', () => {
  const clube = PRICING_PANEL_SEED.find(item => item.name === 'Clube da pele');
  assert.equal(clube.price, null);
  assert.equal(clube.insumos.length, 14);
  assert.equal(suppliesCostCents(clube.insumos), 107561);
});

test('taxa de cartão mantida em 12% (valor máximo, conservador)', () => {
  assert.deepEqual(PRICING_TAX_PARTS.map(part => [part.label, part.rate]), [['Imposto', 0.06], ['Inadimplência', 0.02], ['Cartão', 0.12]]);
});

test('catálogo com o seed: clube da pele leva a composição; sem duplicar o clube', () => {
  const catalog = buildClinicCatalog([], { items: PRICING_PANEL_SEED });
  assert.equal(catalog.filter(item => item.type === 'procedure').length, 21);
  const skin = catalog.find(item => item.id === 'club-skin');
  assert.equal(skin.name, 'Clube da Pele em Dia');
  assert.equal((skin.insumos || []).length, 14);
  assert.equal(suppliesCostCents(skin.insumos), 107561);
  const botox2x = catalog.find(item => item.id === 'club-botox-2x');
  const botox3x = catalog.find(item => item.id === 'club-botox-3x');
  assert.equal(botox2x.name, 'Clube 2x');
  assert.equal(botox3x.name, 'Clube 3x');
  assert.equal(botox2x.type, 'annual-club');
  assert.equal(botox3x.type, 'annual-club');
  assert.equal(botox2x.clubKind, 'botox');
  assert.equal(botox3x.clubKind, 'botox');
  // Listas vazias e editáveis: as composições do 2x/3x só existem no
  // navegador do computador da Geane — não inventar insumos aqui.
  assert.equal((botox2x.insumos || []).length, 0);
  assert.equal((botox3x.insumos || []).length, 0);
  assert.equal(catalog.find(item => item.id === 'club-botox'), undefined);
  assert.equal(catalog.find(item => item.name === 'Clube do Botox'), undefined);
  assert.equal(catalog.filter(item => item.name === 'Clube da pele').length, 0);
  const combo = catalog.find(item => item.id === 'combo-hair');
  assert.equal(combo.type, 'combo');
});

test('progresso de sessões: formato "x/y sessões realizadas", sem inventar sem total', () => {
  assert.equal(formatSessionProgress(1, 3), '1/3 sessões realizadas');
  assert.equal(formatSessionProgress(2, 3), '2/3 sessões realizadas');
  assert.equal(formatSessionProgress(0, 3), '0/3 sessões realizadas');
  assert.equal(formatSessionProgress(1, 1), '1/1 sessão realizada');
  assert.equal(formatSessionProgress(2, 2), '2/2 sessões realizadas');
  assert.equal(formatSessionProgress(null, 3), null);
  assert.equal(formatSessionProgress(1, null), null);
  assert.equal(formatSessionProgress(1, 0), null);
  assert.equal(formatSessionProgress(-1, 3), null);
});

test('agenda: blocos de 30 minutos das 09:00 às 18:00', () => {
  assert.equal(slotIndex('09:00'), 0);
  assert.equal(slotIndex('09:30'), 1);
  assert.equal(slotIndex('10:15'), 2);
  assert.equal(slotIndex('14:00'), 10);
  assert.equal(slotIndex('17:30'), 17);
  assert.equal(slotIndex('18:00'), null);
  assert.equal(slotIndex('08:30'), null);
  assert.equal(slotIndex(null), null);
  assert.equal(eventDurationMinutes({}), 60);
  assert.equal(eventDurationMinutes({ durationMinutes: 90 }), 90);
  assert.equal(eventDurationMinutes({ durationMinutes: 45 }), 60);
  assert.equal(eventSlotSpan({ time: '17:30', durationMinutes: 60 }), 1);
  assert.equal(eventSlotSpan({ time: '10:00', durationMinutes: 90 }), 3);
  assert.equal(eventSlotSpan({ time: null }), 0);
});

test('agenda: tons e rótulos dos eventos seguem o protótipo', () => {
  assert.equal(eventTone({ status: 'confirmed' }), 'confirmed');
  assert.equal(eventToneLabel({ status: 'confirmed' }), 'Confirmado');
  assert.equal(eventTone({ status: 'completed' }), 'done');
  assert.equal(eventToneLabel({ status: 'completed' }), 'Concluído');
  assert.equal(eventTone({ status: 'cancelled' }), 'blocked');
  assert.equal(eventToneLabel({ status: 'cancelled' }), 'Bloqueado');
  assert.equal(eventTone({ status: 'no_show' }), 'toconfirm');
  assert.equal(eventToneLabel({ status: 'no_show' }), 'A confirmar');
  assert.equal(eventTone({ status: 'scheduled' }), 'scheduled');
  assert.equal(eventTone({}), 'scheduled');
});

test('agenda: semana começa na segunda, mês com 42 células e rótulos em pt-BR', () => {
  assert.equal(weekFirstDay('2026-12-08'), '2026-12-07');
  assert.equal(weekFirstDay('2026-12-07'), '2026-12-07');
  const cells = monthCells(2026, 12);
  assert.equal(cells.length, 42);
  assert.equal(cells[0].date, '2026-11-30');
  assert.equal(cells[0].inMonth, false);
  assert.equal(cells[1].date, '2026-12-01');
  assert.equal(cells[1].inMonth, true);
  assert.equal(cells[41].date, '2027-01-10');
  assert.equal(intervalLabel('day', '2026-12-08'), 'terça-feira, 8 de dezembro');
  assert.equal(intervalLabel('week', '2026-12-08'), '7 de dez a 13 de dez');
  assert.equal(intervalLabel('month', '2026-12-08'), 'dezembro de 2026');
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
});

test('agenda: saudação, próximo atendimento, iniciais e link de WhatsApp', () => {
  assert.equal(greeting(9), 'Bom dia');
  assert.equal(greeting(15), 'Boa tarde');
  assert.equal(greeting(20), 'Boa noite');
  assert.equal(greeting(4), 'Boa noite');
  const rows = [
    { on: '2026-12-08', time: '14:00', status: 'scheduled', name: 'Tarde' },
    { on: '2026-12-08', time: '09:30', status: 'confirmed', name: 'Manhã' },
    { on: '2026-12-08', time: '08:00', status: 'completed', name: 'Feito' },
    { on: '2026-12-09', time: '09:00', status: 'scheduled', name: 'Amanhã' },
  ];
  assert.equal(nextAppointment(rows, '2026-12-08').name, 'Manhã');
  assert.equal(nextAppointment([], '2026-12-08'), null);
  assert.equal(initials('Marina Costa'), 'MC');
  assert.equal(initials('Geane'), 'GE');
  assert.equal(initials(''), '?');
  assert.equal(whatsappLink('31982770735', 'Olá'), 'https://wa.me/5531982770735?text=Ol%C3%A1');
  assert.equal(whatsappLink('', 'Olá'), null);
});

test('agenda: horário final, tipos de visita e tons novos', () => {
  assert.equal(isDay('2026-12-08'), true);
  assert.equal(isDay('2026-13-08'), false);
  assert.equal(isDay('08/12/2026'), false);
  assert.equal(addMinutes('09:00', 60), '10:00');
  assert.equal(addMinutes('17:30', 30), '18:00');
  assert.equal(addMinutes('23:30', 60), null);
  assert.equal(endTime('09:00', 60), '10:00');
  assert.equal(endTime('10:00', 90), '11:30');
  assert.equal(agendaEventEnd({ time: '10:00', durationMinutes: 60 }), '11:00');
  assert.equal(agendaEventEnd({ allDay: true }), null);
  assert.equal(visitTypeOf({ visitType: 'first' }), 'first');
  assert.equal(visitTypeOf({}), 'patient');
  assert.equal(visitTypeOf({ visitType: 'invalido' }), 'patient');
  assert.equal(visitTypeOf({ kind: 'personal' }), null);
  assert.equal(visitTypeLabel({ visitType: 'return' }), 'Retorno');
  assert.equal(VISIT_TYPES.first, 'Primeira consulta');
  assert.equal(eventTone({ kind: 'personal', status: 'active' }), 'personal');
  assert.equal(eventTone({ kind: 'professional', status: 'active' }), 'professional');
  assert.equal(eventTone({ kind: 'vacation', status: 'active' }), 'vacation');
  assert.equal(eventTone({ kind: 'block', status: 'active' }), 'blocked');
  assert.equal(eventTone({ status: 'arrived' }), 'arrived');
  assert.equal(eventTone({ status: 'in_progress' }), 'inprogress');
  assert.equal(eventToneLabel({ status: 'arrived' }), 'Paciente chegou');
  assert.equal(eventToneLabel({ status: 'in_progress' }), 'Em atendimento');
  assert.equal(eventToneLabel({ kind: 'vacation' }), 'Férias / Ausência');
});

test('agenda: conflitos de horário e horários livres', () => {
  const rows = [
    { id: 'a', kind: 'appointment', on: '2026-12-08', time: '10:00', durationMinutes: 60, status: 'confirmed' },
    { id: 'b', kind: 'block', on: '2026-12-08', time: '12:30', durationMinutes: 90, status: 'active' },
    { id: 'c', kind: 'appointment', on: '2026-12-08', time: '11:00', durationMinutes: 60, status: 'cancelled' },
    { id: 'd', kind: 'vacation', on: '2026-12-09', allDay: true, status: 'active' },
  ];
  assert.equal(overlaps(600, 660, 630, 690), true);
  assert.equal(overlaps(600, 660, 660, 720), false);
  assert.deepEqual(findConflicts(rows, { on: '2026-12-08', time: '10:30', durationMinutes: 30 }).map(row => row.id), ['a']);
  assert.deepEqual(findConflicts(rows, { on: '2026-12-08', time: '11:00', durationMinutes: 60 }), []);
  assert.deepEqual(findConflicts(rows, { on: '2026-12-08', time: '12:00', durationMinutes: 60 }).map(row => row.id), ['b']);
  assert.deepEqual(findConflicts(rows, { id: 'a', on: '2026-12-08', time: '10:00', durationMinutes: 60 }), []);
  assert.deepEqual(findConflicts(rows, { on: '2026-12-08', allDay: true }).map(row => row.id), ['a', 'b']);
  assert.equal(freeSlots(rows, '2026-12-08'), 13);
  assert.equal(freeSlots(rows, '2026-12-09'), 0);
  assert.equal(freeSlots(rows, '2026-12-10'), 18);
});

test('agenda: recorrência expande dias, semanas e meses', () => {
  assert.deepEqual(expandRecurrence({ frequency: 'weekly', endOn: '2026-12-31' }, '2026-11-02'),
    ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28']);
  assert.deepEqual(expandRecurrence({ frequency: 'daily', count: 3 }, '2026-11-02'),
    ['2026-11-02', '2026-11-03', '2026-11-04']);
  assert.deepEqual(expandRecurrence({ frequency: 'monthly', count: 2 }, '2026-11-15'),
    ['2026-11-15', '2026-12-15']);
  assert.deepEqual(expandRecurrence({ frequency: 'custom', weekdays: [1, 3, 5], endOn: '2026-11-08' }, '2026-11-02'),
    ['2026-11-02', '2026-11-04', '2026-11-06']);
  assert.deepEqual(expandRecurrence({ frequency: 'biweekly', count: 2 }, '2026-11-02'),
    ['2026-11-02', '2026-11-16']);
  assert.deepEqual(expandRecurrence(null, '2026-11-02'), ['2026-11-02']);
});

test('agenda: compromisso pessoal privado vira só "Indisponível" sem autorização', () => {
  const rows = [
    { id: 'p', kind: 'personal', on: '2026-12-08', time: '10:00', durationMinutes: 60, status: 'active', private: true, title: 'Consulta médica', location: 'Clínica X', notes: 'Levar exames', patient: 'Geane' },
    { id: 'a', kind: 'appointment', on: '2026-12-08', time: '14:00', durationMinutes: 60, status: 'confirmed', patient: 'Marina Costa', title: 'Botox' },
  ];
  const hidden = applyAgendaPrivacy(rows, false);
  assert.equal(hidden[0].title, 'Indisponível');
  assert.equal(hidden[0].patient, '');
  assert.equal(hidden[0].location, '');
  assert.equal(hidden[0].notes, '');
  assert.equal(hidden[0].redacted, true);
  assert.equal(hidden[1].title, 'Botox');
  const shown = applyAgendaPrivacy(rows, true);
  assert.equal(shown[0].title, 'Consulta médica');
});

test('agenda: evento de agenda é normalizado e rejeita dados inválidos', () => {
  const block = normalizeAgendaEvent({ kind: 'block', on: '2026-11-03', time: '12:30', durationMinutes: 90, title: 'Almoço' });
  assert.equal(block.kind, 'block');
  assert.equal(block.allDay, false);
  assert.equal(block.durationMinutes, 90);
  assert.equal(block.status, 'active');
  assert.equal(block.blocksAvailability, true);
  const vacation = normalizeAgendaEvent({ kind: 'vacation', on: '2026-12-24', endOn: '2026-12-26', title: 'Férias' });
  assert.equal(vacation.allDay, true);
  assert.equal(vacation.time, null);
  assert.equal(AGENDA_EVENT_KINDS.length, 4);
  assert.throws(() => normalizeAgendaEvent({ kind: 'reuniao', on: '2026-11-03', time: '10:00', title: 'X' }), /tipo válido/);
  assert.throws(() => normalizeAgendaEvent({ kind: 'block', on: '03/11/2026', time: '10:00', title: 'X' }), /data/);
  assert.throws(() => normalizeAgendaEvent({ kind: 'block', on: '2026-11-03', time: '10:00', title: '  ' }), /título/);
  assert.throws(() => normalizeAgendaEvent({ kind: 'block', on: '2026-11-03', time: '25:00', title: 'X' }), /horário/);
});

test('avisos: não lidos contam para o sino e "marcar todas como lidas" zera', () => {
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.equal(unreadCount(items, []), 3);
  assert.deepEqual(unreadAvisos(items, ['a']).map(item => item.id), ['b', 'c']);
  assert.equal(unreadCount(items, ['a', 'b', 'c']), 0);
  assert.deepEqual(markAllReadIds(items, ['a']).sort(), ['a', 'b', 'c']);
  assert.deepEqual(markAllReadIds([], ['a']), ['a']);
});

test('catálogo: "Clube 2x" e "Clube 3x" vindos do publicado viram clube anual de botox', () => {
  const catalog = buildClinicCatalog([], { items: [{ name: 'Clube 2x', type: 'procedure', price: 2400 }, { name: 'Clube 3x', type: 'procedure', price: 3600 }] });
  const two = catalog.find(item => item.name === 'Clube 2x');
  const three = catalog.find(item => item.name === 'Clube 3x');
  assert.equal(two.type, 'annual-club');
  assert.equal(two.clubKind, 'botox');
  assert.equal(three.type, 'annual-club');
  assert.equal(three.clubKind, 'botox');
  assert.equal(catalog.find(item => item.name === 'Clube do Botox'), undefined);
});

test('navegação: sete telas com Planos de Recorrência por último, após Avisos', async t => {
  const dom = new JSDOM('<!doctype html><body><div id="app"><aside class="sidebar"><nav></nav></aside><div class="workspace-main"><header class="topbar"><div>Clínica Geane</div><div class="topbar-right"></div></header><main class="main"><section class="page-heading"><h1 id="page-title"></h1><p id="page-subtitle"></p></section></main></div></div></body>', { runScripts: 'outside-only' });
  const w = dom.window, d = w.document;
  w.structuredClone = structuredClone;
  w.scrollTo = () => {};
  w.eval(await readFile('public/icons.js', 'utf8'));
  w.eval(await readFile('public/premium-ui.js', 'utf8'));
  t.after(() => w.close());
  const ui = w.GeanePremiumUI.install({ esc: value => String(value ?? ''), icon: name => w.GeaneIcons.icon(name), api: async () => ({ patients: [] }) });
  ui.finalizeNavigation();
  const items = [...d.querySelectorAll('.nav-primary .nav-item')];
  assert.deepEqual(items.map(el => [el.dataset.view, el.textContent.trim()]), [
    ['dashboard', 'Início'], ['agenda', 'Agenda'], ['relationship-patients', 'Pacientes'],
    ['relationship-week', 'Relacionamento'], ['gestao', 'Gestão'], ['avisos', 'Avisos'],
    ['relationship-clubs', 'Planos de Recorrência'],
  ]);
  ui.afterRender('relationship-clubs');
  assert.equal(d.querySelector('.nav-item[data-view="relationship-clubs"]').classList.contains('active'), true);
  assert.equal(d.querySelector('.nav-item[data-view="relationship-patients"]').classList.contains('active'), false);
  ui.afterRender('relationship-patients');
  assert.equal(d.querySelector('.nav-item[data-view="relationship-patients"]').classList.contains('active'), true);
  assert.equal(d.querySelector('.nav-item[data-view="relationship-clubs"]').classList.contains('active'), false);
});

// --- Correção da recaptura (09/12/2026): agenda, marca, relacionamento no
// celular, busca do topbar, renome para Planos de Recorrência, fusão
// Glow 365 · Clube do Botox e fluxo da ficha. ---

test('agenda: formato do compilado sem estilos inline (CSP style-src self)', async () => {
  const js = await readFile('public/dashboard-ui.js', 'utf8');
  for (const fn of ['function agendaWeekColumns(', 'function agendaDayTimeline(', 'function agendaCardTone(']) assert.ok(js.includes(fn), `sem ${fn}`);
  const start = js.indexOf('function paintAgenda(');
  const end = js.indexOf('function agendaNewMenu(');
  const body = js.slice(start, end);
  assert.equal(body.includes('style="'), false, 'agenda ainda usa style inline, bloqueado pela CSP');
  for (const attr of ['data-cols', 'data-agenda-daycol', 'ag-gblock', 'ag-legend', 'ag-grid', 'data-grade-slot-open']) assert.ok(body.includes(attr), `agenda sem ${attr}`);
  const css = await readFile('public/estetikhub.css', 'utf8');
  assert.ok(css.includes('.ag-grid[data-cols="7"]'));
  assert.ok(css.includes('.ag-gblock.ok'));
  assert.ok(css.includes('.ag-gblock.wait'));
  assert.ok(css.includes('.ag-gblock.new'));
});

test('agenda: semana e dia em grade de horários, status só pela cor', async () => {
  const js = await readFile('public/dashboard-ui.js', 'utf8');
  assert.equal(js.includes('function timeGrid('), false, 'grade de horários antiga ainda existe');
  assert.equal(js.includes('grade-kpis'), false, 'KPIs da agenda antiga ainda existem');
  for (const text of ['Semana de ', 'Livre — clique no espaço vazio para agendar', 'livres', '+ Agendar', 'WhatsApp']) assert.ok(js.includes(text), `agenda sem "${text}"`);
  const css = await readFile('public/grade-clinica.css', 'utf8');
  assert.ok(css.includes('.grade-new-menu'));
  assert.ok(css.includes('.grade-waitlist'));
});

test('agenda: "+ Agendar" com 5 opções e ações da API', async () => {
  const js = await readFile('public/dashboard-ui.js', 'utf8');
  for (const kind of ['appointment', 'block', 'personal', 'professional', 'vacation']) assert.ok(js.includes(`item('${kind}'`), `menu "+ Novo" sem ${kind}`);
  for (const mode of ['week','day','month']) assert.ok(js.includes(`tab('${mode}'`), `sem aba ${mode}`);
  for (const action of ['agenda-event-save', 'agenda-appointment-save', 'agenda-event-reschedule', 'agenda-event-cancel', 'agenda-event-status', 'agenda-waitlist-save', 'agenda-waitlist-remove']) assert.ok(js.includes(action), `sem chamada ${action}`);
  assert.ok(js.includes('openRescheduleConfirm'), 'sem confirmação de reagendamento');
  const settings = await readFile('public/settings-ui.js', 'utf8');
  assert.ok(settings.includes('data-settings-tab="agenda"'), 'Configurações sem aba Agenda');
  assert.ok(settings.includes('geane-agenda-settings'), 'Configurações da agenda sem persistência');
});

test('agenda: motor junta eventos, metadados e lista de espera', async () => {
  const { buildRelationshipState } = await import('../lib/relationship-engine.js');
  const db = {
    people: [{ id: 'p1', name: 'Marina Costa', primary_record_id: 'r1' }],
    records: [{ id: 'r1', person_id: 'p1', version: 1, cells: ['Em andamento', 'Marina Costa', '31999999999', '', '', ''] }],
    profiles: [{ id: 'p1', person_id: 'p1', version: 1 }],
    chartActivities: [{ id: 'a1', person_id: 'p1', kind: 'appointment', version: 1, archived: false, data: { title: 'Botox', scheduledOn: '2026-11-04', scheduledTime: '10:00', status: 'confirmed' } }],
    agendaEvents: [
      { id: 'e1', kind: 'block', on: '2026-11-04', time: '12:30', durationMinutes: 90, title: 'Almoço', status: 'active' },
      { id: 'e2', kind: 'personal', on: '2026-11-04', time: '18:30', durationMinutes: 60, title: 'Consulta médica', status: 'active', private: true },
    ],
    agendaEventMeta: { a1: { durationMinutes: 60, visitType: 'first', procedures: ['Botox'], professional: 'Dra. Geane Lelis', room: 'Sala 1', history: [] } },
    waitlist: [{ id: 'w1', patient: 'Sofia Martins', procedure: 'Botox' }],
  };
  const state = buildRelationshipState({ ...db, viewerCanSeePrivate: true }, '2026-11-04');
  const appointment = state.agenda.find(row => row.id === 'a1');
  assert.ok(appointment, 'atendimento não entrou na agenda');
  assert.equal(appointment.kind, 'appointment');
  assert.equal(appointment.visitType, 'first');
  assert.deepEqual(appointment.procedures, ['Botox']);
  assert.equal(appointment.durationMinutes, 60);
  assert.equal(state.agenda.find(row => row.id === 'e1').kind, 'block');
  assert.equal(state.waitlist.length, 1);
  const hidden = buildRelationshipState({ ...db, viewerCanSeePrivate: false }, '2026-11-04');
  const personal = hidden.agenda.find(row => row.id === 'e2');
  assert.equal(personal.title, 'Indisponível');
  assert.equal(personal.redacted, true);
});

test('agenda: cartão ocupa a largura total da tela', async () => {
  const css = await readFile('public/grade-clinica.css', 'utf8');
  assert.ok(css.includes('#routine-agenda{grid-template-columns:minmax(0,1fr)}'), 'a grade implícita de #routine-agenda encolhia o cartão para ~395px');
  // No modo semana em desktop o routine.css define 3 colunas com
  // especificidade maior — o cartão caía na primeira (1205/3 ≈ 395px).
  assert.ok(css.includes('body.dense-workspace[data-screen="agenda"] #routine-agenda[data-mode="week"]:not(.hidden){grid-template-columns:minmax(0,1fr)}'));
  // A grade semanal cabe na área visível (colunas flexíveis com piso de
  // 150px); o min-width não pode passar disso, senão a última coluna corta.
  assert.ok(css.includes('.grade-grid{min-width:calc(73px + var(--grade-days,1)*150px)}'));
});

test('CSP: nenhum style inline restante no JS do app', async () => {
  // A CSP (style-src 'self') bloqueia style inline: a barra da meta do mês
  // renderizava vazia e o funil/distribuição das Métricas também.
  const files = (await readdir('public')).filter((f) => f.endsWith('.js'));
  assert.ok(files.length > 10, 'esperava vários arquivos JS em public/');
  for (const file of files) {
    const src = await readFile('public/' + file, 'utf8');
    assert.ok(!src.includes('style="'), file + ' ainda tem style inline (bloqueado pela CSP)');
  }
  const css = await readFile('public/luxury.css', 'utf8');
  for (let p = 0; p <= 100; p += 5) {
    assert.ok(css.includes('[data-bar-width="' + p + '"]'), 'falta a regra de largura ' + p + '% das barras');
  }
  assert.ok(css.includes('.finance-card-heading--spaced{margin-top:24px}'));
});

test('marca: GL com 17px e branco, vencendo os .brand span dos temas', async () => {
  const css = await readFile('public/grade-clinica.css', 'utf8');
  assert.ok(css.includes('.brand .brand-mark{'), 'regra nua .brand-mark perde para .brand span (0,1,1)');
  assert.ok(/\.brand \.brand-mark\{[^}]*font:700 17px\/1/.test(css));
  assert.ok(/\.brand \.brand-mark\{[^}]*color:#fff/.test(css));
});

test('relacionamento no celular: grade da semana rola dentro do cartão', async () => {
  const css = await readFile('public/relationship.css', 'utf8');
  assert.ok(/\.rel-week-grid\{[^}]*min-width:0/.test(css));
  assert.ok(/\.rel-week-grid-scroll\{[^}]*overflow-x:auto;min-width:0/.test(css));
});

test('topbar no celular: busca escondida (troca de tema continua no Início)', async () => {
  const css = await readFile('public/grade-clinica.css', 'utf8');
  assert.ok(css.includes('.topbar .workspace-search{display:none}'));
});

test('catálogo: plano Full face do Glow 365 · Clube do Botox, com composição vazia e editável', () => {
  const catalog = buildClinicCatalog([], { items: [] });
  const fullface = catalog.find(item => item.id === 'club-botox-fullface');
  assert.equal(fullface.name, 'Clube Full Face');
  assert.equal(fullface.type, 'annual-club');
  assert.equal(fullface.clubKind, 'botox');
  assert.equal((fullface.insumos || []).length, 0);
  const fromPublished = buildClinicCatalog([], { items: [{ name: 'Clube Full Face', type: 'procedure', price: 1500 }] });
  const mapped = fromPublished.find(item => item.name === 'Clube Full Face');
  assert.equal(mapped.type, 'annual-club');
  assert.equal(mapped.clubKind, 'botox');
});

test('planos de recorrência: tela com o clube fundido e os três planos, sem lembretes escritos', async () => {
  const ui = await readFile('public/relationship-ui.js', 'utf8');
  assert.ok(ui.includes("view===CLUBS?'Planos de Recorrência'"));
  assert.ok(ui.includes('<h2>Glow 365 · Clube do Botox</h2>'));
  assert.ok(!ui.includes('são o mesmo clube, com os planos'));
  assert.ok(!ui.includes('Benefícios, descontos e brindes ainda não têm controle no sistema'));
  assert.ok(!ui.includes('Cobrança (Asaas)'));
  assert.ok(!ui.includes('cobrança do Asaas'));
  assert.ok(ui.includes('contrato, vigência e cobrança juntos por paciente.'));
  assert.ok(ui.includes("kind==='botox'?'Glow 365 · Clube do Botox'"));
  const pricing = await readFile('public/pricing-ui.js', 'utf8');
  assert.ok(pricing.includes("'Clube 2x':'2 aplicações','Clube 3x':'3 aplicações','Clube Full Face':'Full face'"));
});

test('ficha: seções no fluxo da Geane, nesta ordem', async () => {
  const ui = await readFile('public/relationship-ui.js', 'utf8');
  const tabs = ui.slice(ui.indexOf("tabs=[['dados','Dados da paciente']"));
  const order = ['Dados da paciente', 'Documentos', 'Avaliação e plano de tratamento', 'Financeiro', 'Execução'];
  let pos = -1;
  for (const label of order) {
    const at = tabs.indexOf(`'${label}'`, pos + 1);
    assert.ok(at > pos, `seção "${label}" fora de ordem na ficha`);
    pos = at;
  }
  assert.ok(ui.includes('dados:()=>personalPanel()'));
  assert.ok(ui.includes('documentos:()=>anamnesisPanel()'));
  assert.ok(ui.includes('planejamento:()=>'));
  assert.ok(ui.includes('execucao:()=>'));
  assert.ok(ui.includes('topSummary'));
});

// --- Gestão em abas (09/12/2026): Métricas / Financeiro / Precificação,
// detalhe do procedimento por clique, painel geral de insumos e
// adicionar procedimento com tempo, margem, preço atual e insumos. ---

test('gestão: três abas, Financeiro por padrão, última aba lembrada', async () => {
  const app = await readFile('public/app.js', 'utf8');
  assert.ok(app.includes("GESTAO_TAB_KEY='geane-gestao-tab-v2'"));
  assert.ok(app.includes("[['financeiro','Financeiro'],['metricas','Métricas'],['precificacao','Precificação']]"));
  assert.ok(app.includes('applyGestaoTab(gestaoTab())'));
  assert.ok(app.includes('delete document.body.dataset.gestaoTab'));
  assert.ok(app.includes("return 'financeiro'"));
  const css = await readFile('public/grade-clinica.css', 'utf8');
  assert.ok(css.includes('.gestao-tabs'));
  assert.ok(css.includes('body[data-gestao-tab="metricas"] #finance-section,body[data-gestao-tab="metricas"] #pricing-section{display:none!important}'));
  assert.ok(css.includes('body[data-gestao-tab="financeiro"] #priority-dashboard,body[data-gestao-tab="financeiro"] #pricing-section{display:none!important}'));
  assert.ok(css.includes('body[data-gestao-tab="precificacao"] #priority-dashboard,body[data-gestao-tab="precificacao"] #finance-section{display:none!important}'));
});

test('precificação: lista resumida abre o detalhe, com painel de insumos e novo procedimento completo', async () => {
  const ui = await readFile('public/pricing-ui.js', 'utf8');
  assert.ok(ui.includes('function summaryHtml(draft)'));
  assert.ok(ui.includes('data-pricing-open'));
  assert.ok(ui.includes('data-pricing-back'));
  assert.ok(ui.includes('openId = open.dataset.pricingOpen'));
  assert.ok(ui.includes('openId = null; paint()'));
  assert.ok(ui.includes('<details class="pricing-details" open>'));
  assert.ok(ui.includes('function suppliesPanelHtml()'));
  // Sub-abas e painel de insumos editável (13/12/2026, frente C).
  assert.ok(ui.includes('data-pricing-subtab'));
  assert.ok(ui.includes('Lista de insumos'));
  assert.ok(ui.includes('data-supply-panel-save'));
  assert.ok(ui.includes('data-supply-panel-add'));
  assert.ok(ui.includes('data-pricing-apply'));
  assert.ok(ui.includes('data-pricing-toggle-active'));
  assert.ok(ui.includes('data-pricing-delete'));
  assert.ok(ui.includes('data-pricing-new-minutes'));
  assert.ok(ui.includes('data-pricing-new-margin'));
  assert.ok(ui.includes('data-pricing-new-price'));
  assert.ok(ui.includes('data-new-supply-add'));
  assert.ok(ui.includes('data-new-supply="name"'));
  assert.ok(ui.includes('newSupplies = []; openId = id;'));
  const css = await readFile('public/grade-clinica.css', 'utf8');
  assert.ok(css.includes('.pricing-row-open'));
  assert.ok(css.includes('.pricing-supply-panel-row'));
  assert.ok(css.includes('.pricing-subtab'));
});

test('nomes das tarefas: display_name humano no Meu dia, nos Avisos e nos Contatos', async () => {
  const dashboard = await readFile('public/dashboard-ui.js', 'utf8');
  assert.ok(dashboard.includes("taskReason=task=>task.display_name||task.reason"));
  assert.ok(dashboard.includes("task.display_name||task.reason||task.procedure_name||task.step_label||'Acompanhamento'"));
  const avisos = await readFile('public/avisos-lib.js', 'utf8');
  assert.ok(avisos.includes("task.display_name || task.step_label || task.step_key || 'contato'"));
  const rel = await readFile('public/relationship-ui.js', 'utf8');
  assert.ok(rel.includes("<h3>${esc(t.display_name||t.reason||'Contato de relacionamento')}</h3>"));
  assert.ok(!rel.includes("${esc(t.step_label||t.step_key||'Próximo contato')}"));
  assert.ok(rel.includes("esc(next.display_name||next.reason||next.step_label||'Contato')"));
  assert.ok(rel.includes("esc(t.display_name||t.reason||'Contato de relacionamento')"));
});


test('agenda: intervalos livres e grade de horários', () => {
  const rows = [
    { id: 'a', kind: 'appointment', on: '2026-12-14', time: '10:00', durationMinutes: 120, status: 'confirmed' },
    { id: 'lunch', kind: 'block', on: '2026-12-14', time: '12:00', durationMinutes: 60, status: 'active' },
    { id: 'b', kind: 'appointment', on: '2026-12-14', time: '15:00', durationMinutes: 60, status: 'scheduled' },
    { id: 'c', kind: 'appointment', on: '2026-12-14', time: '13:30', durationMinutes: 30, status: 'cancelled' },
  ];
  // Expediente 09–18: livre 09–10, 13–15 (almoço fora), 16–18.
  assert.deepEqual(freeIntervals(rows, '2026-12-14').map(i => [i.startTime, i.endTime, i.minutes]),
    [['09:00', '10:00', 60], ['13:00', '15:00', 120], ['16:00', '18:00', 120]]);
  // Dia vazio: expediente inteiro livre. Dia cheio/férias: nada livre.
  assert.deepEqual(freeIntervals([], '2026-12-15').map(i => [i.startTime, i.endTime]), [['09:00', '18:00']]);
  assert.deepEqual(freeIntervals([{ id: 'v', kind: 'vacation', on: '2026-12-16', allDay: true, status: 'active' }], '2026-12-16'), []);
  assert.deepEqual(freeIntervals([{ id: 'f', kind: 'appointment', on: '2026-12-17', time: '09:00', durationMinutes: 240, status: 'confirmed' },
    { id: 'g', kind: 'appointment', on: '2026-12-17', time: '13:00', durationMinutes: 240, status: 'confirmed' },
    { id: 'h', kind: 'appointment', on: '2026-12-17', time: '17:00', durationMinutes: 60, status: 'confirmed' }], '2026-12-17'), []);
  // Grade: altura proporcional e faixas na sobreposição.
  const layout = gridLayout([
    { id: 'x', kind: 'appointment', on: '2026-12-14', time: '09:00', durationMinutes: 120, status: 'confirmed' },
    { id: 'y', kind: 'appointment', on: '2026-12-14', time: '09:30', durationMinutes: 30, status: 'scheduled' },
    { id: 'z', kind: 'appointment', on: '2026-12-14', time: '14:00', durationMinutes: 60, status: 'confirmed' },
  ], '2026-12-14');
  assert.deepEqual(layout.map(b => [b.row.id, b.top, b.height, b.lane, b.lanes]),
    [['x', 0, 120, 0, 2], ['y', 30, 30, 1, 2], ['z', 300, 60, 0, 1]]);
});

test('agenda: semana mostra os 7 dias, sábado agendável como dia normal', async () => {
  const js = await readFile('public/dashboard-ui.js', 'utf8');
  const weekStart = js.indexOf('function agendaWeekColumns(');
  const weekBody = js.slice(weekStart, js.indexOf('function agendaDayTimeline('));
  // Sem filtro por dia de funcionamento: segunda a domingo sempre.
  assert.equal(weekBody.includes('workingDays'), false, 'semana ainda filtra dias de funcionamento');
  assert.ok(weekBody.includes('length:7'), 'semana sem os 7 dias');
  // Fim de semana entra como agendável (clique no livre + total livre),
  // feriado continua indicado e sem clique.
  assert.ok(js.includes('const bookable=!holiday&&(working||weekend)'), 'fim de semana não é agendável');
  assert.ok(js.includes("ag-gcol${weekend?' weekend':''}"), 'coluna de fim de semana sem diferenciação');
  assert.ok(js.includes('G.changeDay(first,6)'), 'título da semana não vai até domingo');
  const css = await readFile('public/estetikhub.css', 'utf8');
  assert.ok(css.includes('.ag-gcol.weekend'), 'CSS sem coluna de fim de semana');
  assert.ok(css.includes('.ag-grid[data-cols="7"]'), 'CSS sem grade de 7 colunas');
});

test('agenda: clicar no bloco abre ações sem colisão de funções', async () => {
  const js = await readFile('public/dashboard-ui.js', 'utf8');
  // Regressão: duas funções openSlotModal faziam o clique no bloco quebrar.
  assert.equal((js.match(/function openSlotModal\(/g) || []).length, 1, 'openSlotModal duplicada');
  assert.ok(js.includes('function showSlotModal(modal)'), 'sem showSlotModal interna');
  assert.ok(js.includes('openSlotModal(slotBtn.dataset.gradeSlot)'), 'clique no bloco não abre as ações');
  for (const label of ['Confirmar presença', 'Abrir ficha', 'WhatsApp', 'Reagendar', 'Cancelar'])
    assert.ok(js.includes(label), `ações do bloco sem "${label}"`);
  assert.ok(js.includes("action('confirm','check','Confirmar presença','primary')"), 'confirmar presença não é ação principal');
  assert.ok(js.includes("B.api('agenda-event-status',{id,status:statusMap[action]})"), 'confirmar não grava o status');
});
