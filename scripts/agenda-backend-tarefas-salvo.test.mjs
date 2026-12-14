import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {
  agendaRoute, extractAgendaCatalog, findAgendaConflicts, expandAgendaRecurrence,
  waitlistSuggestions, validateAppointmentInput,
} from '../lib/agenda.js';
import {
  buildRelationshipState, expireOverdueRelationshipTasks, isExpiredRelationshipTask,
  relationshipTaskSendDay,
} from '../lib/relationship-engine.js';
import {expireOverdueTasksInDatabase} from '../lib/relationship-repository.js';
import {validateChartData} from '../lib/patient-chart.js';

await import('../public/avisos-lib.js');
const {buildAvisos} = globalThis.GeaneAvisosLib;

const GEANE = '10000000-0000-4000-8000-000000000001';
const PATIENT = '20000000-0000-4000-8000-000000000002';
const PATIENT2 = '20000000-0000-4000-8000-000000000003';
const actor = {actorId: GEANE, actorName: 'Geane'};
const req = body => ({method: 'POST', text: async () => JSON.stringify(body)});
const call = (db, action, body) => agendaRoute(db, action, req(body), new URL('https://clinica.test/api/data'), actor);
const rid = n => `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

// Banco falso fiel ao contrato real: escrita só pelas funções apply_*
// (versionamento otimista + idempotência por requestId), leitura por SELECT.
function fakeDb() {
  const entries = new Map(), catalog = new Map(), people = new Set([PATIENT, PATIENT2]);
  const records = new Map(), chartRequests = new Map(), catalogRequests = new Map(), events = [];
  const fail = (message, code) => { const e = new Error(message); e.code = code; throw e; };
  async function applyChart(op, json) {
    const b = JSON.parse(json);
    if (!people.has(b.personId)) fail('Paciente não encontrada', 'P0002');
    const prior = chartRequests.get(b.requestId);
    if (prior) {
      if (prior.fingerprint !== b.fingerprint) fail('Identificador já usado', '22023');
      return [{result: {...prior.result, replayed: true}}];
    }
    const existing = entries.get(b.id);
    if (existing && existing.version !== b.version) fail('Mudou em outra janela', '40001');
    if (!existing && b.version !== 0) fail('Registro não encontrado', 'P0002');
    const entry = {id: b.id, person_id: b.personId, kind: b.kind, version: (existing?.version || 0) + 1, data: b.data, archived: false};
    entries.set(b.id, entry);
    const result = {id: entry.id, version: entry.version};
    chartRequests.set(b.requestId, {fingerprint: b.fingerprint, result});
    return [{result}];
  }
  async function applyCatalog(json) {
    const b = JSON.parse(json);
    const prior = catalogRequests.get(b.requestId);
    if (prior) {
      if (prior.catalog_id !== b.id || prior.fingerprint !== b.fingerprint) fail('Envio já utilizado', '22023');
      return [{result: {...prior.result, replayed: true}}];
    }
    const existing = catalog.get(b.id);
    if ((existing?.version || 0) !== b.version) fail('Mudou em outra janela', '40001');
    const row = {id: b.id, version: (existing?.version || 0) + 1, data: b.data};
    catalog.set(b.id, row);
    const result = {id: b.id, version: row.version};
    catalogRequests.set(b.requestId, {catalog_id: b.id, fingerprint: b.fingerprint, result});
    return [{result}];
  }
  const db = async (strings, ...values) => {
    const sql = strings.join('?');
    if (sql.includes('apply_patient_chart')) return applyChart(values[0], values[1]);
    if (sql.includes('apply_clinic_catalog')) return applyCatalog(values[0]);
    if (sql.includes('relationship_appointments')) return [];
    if (sql.includes('patient_chart_entries')) return [...entries.values()].filter(e => e.kind === 'appointment' && !e.archived);
    if (sql.includes('clinic_catalog')) return [...catalog.values()].filter(r => r.id.startsWith('agenda-'));
    if (sql.includes('FROM geane_sheet.people')) return people.has(values[0]) ? [{id: values[0]}] : [];
    if (sql.includes('FROM geane_sheet.records')) return records.has(values[0]) ? [{person_id: records.get(values[0])}] : [];
    throw new Error('SQL inesperado no teste: ' + sql);
  };
  db.query = async (text, params) => {
    if (!text.includes('INSERT INTO geane_sheet.relationship_events')) throw new Error('query inesperada: ' + text);
    for (let i = 0; i < params.length; i += 7) {
      events.push({id: params[i], person_id: params[i + 1], kind: 'task:expired', task_id: params[i + 2], payload: JSON.parse(params[i + 6])});
    }
    return [];
  };
  return {db, entries, catalog, events};
}

test('agenda: salva atendimento de paciente nova no domingo 20/12/2026, 2h, e reenvio não duplica', async () => {
  const {db, entries} = fakeDb();
  const body = {
    requestId: rid(1), personId: PATIENT,
    appointment: {title: 'Full face', scheduledOn: '2026-12-20', scheduledTime: '10:00', status: 'scheduled', notes: '', durationMinutes: 120, visitType: 'first', procedures: ['Full face'], professional: 'Dra. Geane Lelis', room: 'Sala 1'},
  };
  const saved = await call(db, 'agenda-appointment-save', body);
  assert.equal(saved.ok, true);
  assert.equal(entries.size, 1);
  const entry = [...entries.values()][0];
  assert.equal(entry.data.scheduledOn, '2026-12-20');
  assert.equal(entry.data.durationMinutes, 120);
  assert.equal(entry.data.visitType, 'first');
  const replay = await call(db, 'agenda-appointment-save', body);
  assert.equal(replay.result.replayed, true);
  assert.equal(entries.size, 1, 'mesmo requestId não cria outro atendimento');
});

test('agenda: editar, confirmar presença, chegada e cancelar com sugestão da lista de espera', async () => {
  const {db, entries} = fakeDb();
  const saved = await call(db, 'agenda-appointment-save', {
    requestId: rid(2), personId: PATIENT,
    appointment: {title: 'Botox', scheduledOn: '2026-12-16', scheduledTime: '14:00', status: 'scheduled', durationMinutes: 60, visitType: 'patient', procedures: ['Botox'], professional: '', room: ''},
  });
  const id = saved.result.id;
  await call(db, 'agenda-waitlist-save', {patient: 'Maria Espera', personId: PATIENT2, procedure: 'Botox', preferredOn: '2026-12-16', preferredTime: 'tarde', notes: ''});
  const edited = await call(db, 'agenda-appointment-save', {
    requestId: rid(3), personId: PATIENT,
    appointment: {id, title: 'Botox', scheduledOn: '2026-12-16', scheduledTime: '15:00', status: 'scheduled', durationMinutes: 90, visitType: 'patient', procedures: ['Botox'], professional: '', room: ''},
  });
  assert.equal(edited.result.version, 2);
  await call(db, 'agenda-event-status', {id, status: 'confirmed'});
  assert.equal(entries.get(id).data.status, 'confirmed');
  await call(db, 'agenda-event-status', {id, status: 'arrived'});
  assert.equal(entries.get(id).data.status, 'arrived');
  const cancelled = await call(db, 'agenda-event-cancel', {requestId: rid(4), id, reason: 'Paciente pediu para remarcar', noShow: false});
  assert.equal(entries.get(id).data.status, 'cancelled');
  assert.equal(entries.get(id).data.cancelReason, 'Paciente pediu para remarcar');
  assert.equal(cancelled.result.suggestions.length, 1);
  assert.equal(cancelled.result.suggestions[0].patient, 'Maria Espera');
  // Não compareceu também grava, sem sugestões.
  const again = await call(db, 'agenda-appointment-save', {
    requestId: rid(5), personId: PATIENT,
    appointment: {title: 'Retorno', scheduledOn: '2026-12-17', scheduledTime: '09:00', status: 'confirmed', durationMinutes: 30, visitType: 'return', procedures: [], professional: '', room: ''},
  });
  const noShow = await call(db, 'agenda-event-cancel', {requestId: rid(6), id: again.result.id, reason: 'Não veio', noShow: true});
  assert.equal(noShow.result.status, 'no_show');
  assert.deepEqual(noShow.result.suggestions, []);
});

test('agenda: conflito de horário bloqueia e allowOverlap autoriza o encaixe', async () => {
  const {db, entries} = fakeDb();
  await call(db, 'agenda-appointment-save', {
    requestId: rid(10), personId: PATIENT,
    appointment: {title: 'Botox', scheduledOn: '2026-12-16', scheduledTime: '14:00', status: 'scheduled', durationMinutes: 60, visitType: 'patient', procedures: [], professional: '', room: ''},
  });
  await assert.rejects(call(db, 'agenda-appointment-save', {
    requestId: rid(11), personId: PATIENT2,
    appointment: {title: 'Lábio', scheduledOn: '2026-12-16', scheduledTime: '14:30', status: 'scheduled', durationMinutes: 60, visitType: 'patient', procedures: [], professional: '', room: ''},
  }), /Conflito de horário/);
  assert.equal(entries.size, 1, 'conflito não grava');
  const encaixe = await call(db, 'agenda-appointment-save', {
    requestId: rid(12), personId: PATIENT2, allowOverlap: true,
    appointment: {title: 'Lábio', scheduledOn: '2026-12-16', scheduledTime: '14:30', status: 'scheduled', durationMinutes: 60, visitType: 'patient', procedures: [], professional: '', room: ''},
  });
  assert.equal(encaixe.ok, true);
  assert.equal(entries.size, 2);
  // Bloqueio de dia inteiro (férias) também conflita.
  await call(db, 'agenda-event-save', {
    requestId: rid(13), allowOverlap: true,
    event: {kind: 'vacation', on: '2026-12-28', endOn: '2027-01-04', title: 'Férias', professional: '', room: '', location: '', notes: '', private: false, blocksAvailability: true, recurrence: null},
  });
  await assert.rejects(call(db, 'agenda-appointment-save', {
    requestId: rid(14), personId: PATIENT,
    appointment: {title: 'Botox', scheduledOn: '2026-12-30', scheduledTime: '10:00', status: 'scheduled', durationMinutes: 60, visitType: 'patient', procedures: [], professional: '', room: ''},
  }), /Conflito de horário/);
});

test('agenda: eventos, recorrência materializada, reagendar série e lista de espera salvar/remover', async () => {
  const {db, catalog} = fakeDb();
  const block = await call(db, 'agenda-event-save', {
    requestId: rid(20),
    event: {kind: 'block', on: '2026-12-16', time: '12:00', durationMinutes: 60, title: 'Almoço', professional: '', room: '', location: '', notes: '', private: false, blocksAvailability: true, recurrence: {frequency: 'weekly', weekdays: [3], endOn: null, count: 3}},
  });
  assert.equal(block.result.occurrences.length, 3);
  assert.deepEqual(block.result.occurrences.map(o => o.on), ['2026-12-16', '2026-12-23', '2026-12-30']);
  const moved = await call(db, 'agenda-event-reschedule', {
    requestId: rid(21), id: block.result.occurrences[1].id, on: '2026-12-24', time: '13:00', scope: 'following', allowOverlap: false,
  });
  assert.equal(moved.result.moved.length, 2, 'este e os próximos');
  const {agendaEvents} = extractAgendaCatalog([...catalog.values()]);
  assert.deepEqual(agendaEvents.map(e => e.on), ['2026-12-16', '2026-12-24', '2026-12-31']);
  // Reagendar atendimento de paciente.
  const saved = await call(db, 'agenda-appointment-save', {
    requestId: rid(22), personId: PATIENT,
    appointment: {title: 'Avaliação', scheduledOn: '2026-12-18', scheduledTime: '09:00', status: 'scheduled', durationMinutes: 60, visitType: 'first', procedures: [], professional: '', room: ''},
  });
  const rescheduled = await call(db, 'agenda-event-reschedule', {requestId: rid(23), id: saved.result.id, on: '2026-12-19', time: '10:00', scope: 'single', allowOverlap: false});
  assert.equal(rescheduled.result.on, '2026-12-19');
  // Lista de espera: salvar, editar e remover (arquiva, não apaga).
  const wl = await call(db, 'agenda-waitlist-save', {patient: 'Ana', personId: PATIENT, procedure: 'Botox', preferredOn: null, preferredTime: 'manhã', notes: ''});
  await call(db, 'agenda-waitlist-save', {id: wl.result.id, patient: 'Ana', personId: PATIENT, procedure: 'Botox', preferredOn: '2026-12-19', preferredTime: 'manhã', notes: 'Prefere cedo'});
  assert.equal(extractAgendaCatalog([...catalog.values()]).waitlist.length, 1);
  await call(db, 'agenda-waitlist-remove', {id: wl.result.id});
  assert.equal(extractAgendaCatalog([...catalog.values()]).waitlist.length, 0);
  assert.ok([...catalog.values()].some(row => row.data.archived === true), 'remoção arquiva com registro');
});

test('agenda: validação e paciente inexistente não gravam', async () => {
  const {db, entries} = fakeDb();
  await assert.rejects(call(db, 'agenda-appointment-save', {requestId: rid(30), personId: PATIENT, appointment: {title: '', scheduledOn: '2026-12-20', scheduledTime: '10:00'}}), /textos/);
  await assert.rejects(call(db, 'agenda-appointment-save', {requestId: rid(31), personId: PATIENT, appointment: {title: 'Botox', scheduledOn: '20/12/2026', scheduledTime: '10:00'}}), /data/);
  await assert.rejects(call(db, 'agenda-appointment-save', {requestId: rid(32), personId: '99999999-0000-4000-8000-000000000099', appointment: {title: 'Botox', scheduledOn: '2026-12-20', scheduledTime: '10:00'}}), /não encontrada/);
  await assert.rejects(call(db, 'agenda-event-save', {requestId: rid(33), event: {kind: 'festa', on: '2026-12-20', title: 'X'}}), /tipo/);
  await assert.rejects(call(db, 'agenda-inexistente', {}), /não encontrada/);
  assert.equal(entries.size, 0);
  assert.throws(() => validateAppointmentInput({title: 'Botox', scheduledOn: '2026-12-20', scheduledTime: '25:00'}), /horário/);
});

test('agenda: estado do relacionamento traz atendimento com metadados, evento e lista de espera', async () => {
  const {db, entries, catalog} = fakeDb();
  await call(db, 'agenda-appointment-save', {
    requestId: rid(40), personId: PATIENT,
    appointment: {title: 'Botox', scheduledOn: '2026-12-20', scheduledTime: '10:00', status: 'confirmed', durationMinutes: 120, visitType: 'first', procedures: ['Botox'], professional: 'Dra. Geane Lelis', room: 'Sala 1', notes: 'Primeira vez'},
  });
  await call(db, 'agenda-event-save', {
    requestId: rid(41),
    event: {kind: 'personal', on: '2026-12-20', time: '18:00', durationMinutes: 60, title: 'Compromisso pessoal', professional: '', room: '', location: 'Casa', notes: 'segredo', private: true, blocksAvailability: true, recurrence: null},
  });
  await call(db, 'agenda-waitlist-save', {patient: 'Ana', personId: PATIENT, procedure: 'Botox', preferredOn: null, preferredTime: null, notes: ''});
  const {agendaEvents, waitlist} = extractAgendaCatalog([...catalog.values()]);
  const state = buildRelationshipState({
    people: [{id: PATIENT, primary_record_id: 'r1'}],
    records: [{id: 'r1', person_id: PATIENT, cells: ['', 'Paciente Teste', '31999990001', '', '', ''], archived: false}],
    chartActivities: [...entries.values()],
    agendaEvents, waitlist,
  }, '2026-12-13');
  const appointment = state.agenda.find(row => row.kind === 'appointment');
  assert.equal(appointment.on, '2026-12-20');
  assert.equal(appointment.durationMinutes, 120);
  assert.equal(appointment.visitType, 'first');
  assert.deepEqual(appointment.procedures, ['Botox']);
  assert.equal(appointment.notes, 'Primeira vez');
  assert.equal(state.agenda.find(row => row.kind === 'personal').title, 'Compromisso pessoal');
  assert.equal(state.waitlist.length, 1);
  const redacted = buildRelationshipState({
    people: [{id: PATIENT, primary_record_id: 'r1'}],
    records: [{id: 'r1', person_id: PATIENT, cells: ['', 'Paciente Teste', '', '', '', ''], archived: false}],
    chartActivities: [...entries.values()], agendaEvents, waitlist, viewerCanSeePrivate: false,
  }, '2026-12-13');
  assert.equal(redacted.agenda.find(row => row.kind === 'personal').title, 'Indisponível');
});

test('agenda: puros de conflito, recorrência e sugestões', () => {
  assert.deepEqual(expandAgendaRecurrence({frequency: 'weekly', weekdays: [1, 3], count: 4}, '2026-12-14'),
    ['2026-12-14', '2026-12-16', '2026-12-21', '2026-12-23']);
  const rows = [{id: 'a', on: '2026-12-16', time: '14:00', durationMinutes: 60, status: 'scheduled', blocksAvailability: true, title: 'Botox'}];
  assert.equal(findAgendaConflicts(rows, {id: 'b', on: '2026-12-16', time: '15:00', durationMinutes: 60}).length, 0, 'encostar não conflita');
  assert.equal(findAgendaConflicts(rows, {id: 'b', on: '2026-12-16', time: '14:59', durationMinutes: 60}).length, 1);
  assert.equal(findAgendaConflicts([{...rows[0], status: 'cancelled'}], {id: 'b', on: '2026-12-16', time: '14:30', durationMinutes: 60}).length, 0, 'cancelado libera');
  const suggestions = waitlistSuggestions([
    {id: '1', patient: 'Sem preferência', procedure: 'Botox'},
    {id: '2', patient: 'Dia certo', procedure: 'Botox', preferredOn: '2026-12-16', preferredTime: 'tarde'},
    {id: '3', patient: 'Outro dia', procedure: 'Botox', preferredOn: '2026-12-17'},
    {id: '4', patient: 'Manhã', procedure: 'Botox', preferredTime: 'manhã'},
  ], {on: '2026-12-16', time: '15:00'});
  assert.deepEqual(suggestions.map(s => s.patient), ['Dia certo', 'Sem preferência']);
  // Ficha preserva metadados da agenda ao editar o atendimento.
  const data = validateChartData('appointment', {
    title: 'Botox', scheduledOn: '2026-12-20', scheduledTime: '10:00', status: 'arrived',
    durationMinutes: 120, visitType: 'first', procedures: ['Botox'], professional: 'Dra. Geane Lelis', room: 'Sala 1',
  });
  assert.equal(data.status, 'arrived');
  assert.equal(data.durationMinutes, 120);
});

test('tarefas vencidas: ontem expira, hoje e futura ficam, enviada/cancelada/sem data não expiram', () => {
  const today = '2026-12-14'; // segunda-feira
  const tasks = [
    {id: 'ontem', status: 'pending', scheduled_on: '2026-12-11'}, // sexta: dia de envio passou
    {id: 'sabado', status: 'pending', scheduled_on: '2026-12-12'}, // sábado: envia segunda, ainda vale
    {id: 'hoje', status: 'pending', scheduled_on: '2026-12-14'},
    {id: 'futura', status: 'pending', scheduled_on: '2026-12-15'},
    {id: 'enviada', status: 'sent', scheduled_on: '2025-01-10', sent_on: '2025-01-10'},
    {id: 'cancelada', status: 'cancelled', scheduled_on: '2025-01-10'},
    {id: 'sem-data', status: 'pending', scheduled_on: null},
  ];
  const expired = expireOverdueRelationshipTasks(tasks, today);
  assert.deepEqual(expired.map(t => [t.id, t.status]), [
    ['ontem', 'expired'], ['sabado', 'pending'], ['hoje', 'pending'], ['futura', 'pending'],
    ['enviada', 'sent'], ['cancelada', 'cancelled'], ['sem-data', 'pending'],
  ]);
  assert.equal(relationshipTaskSendDay('2026-12-12'), '2026-12-14');
  assert.equal(relationshipTaskSendDay('2026-12-25'), '2026-12-28', 'Natal empurra para segunda');
  assert.equal(isExpiredRelationshipTask({status: 'pending', scheduled_on: '2025-06-01'}, today), true);
});

test('tarefas vencidas: estado sem vencidas nos contadores/grupos e legada/virtual não ressuscitam', () => {
  const today = '2026-12-14';
  const state = buildRelationshipState({
    people: [{id: PATIENT, primary_record_id: 'r1'}],
    records: [{id: 'r1', person_id: PATIENT, cells: ['', 'Paciente Teste', '31999990001', '', '', ''], archived: false}],
    tasks: [
      {id: 'legacy:r1', person_id: PATIENT, cadence_id: 'legacy-cadence:r1', kind: 'manual', step_key: 'manual', status: 'pending', scheduled_on: '2025-03-01', virtual_type: 'legacy'},
      {id: 'real-vencida', person_id: PATIENT, cadence_id: 'c1', kind: 'procedure', step_key: 'D1', status: 'pending', scheduled_on: '2025-03-02'},
      {id: 'real-hoje', person_id: PATIENT, cadence_id: 'c1', kind: 'procedure', step_key: 'D15', status: 'pending', scheduled_on: today},
    ],
    cadences: [{id: 'c1', person_id: PATIENT, kind: 'procedure', status: 'active', payload: {}}],
  }, today);
  assert.equal(state.counts.overdue, 0);
  assert.equal(state.groups.overdue.length, 0);
  assert.equal(state.tasks.find(t => t.id === 'legacy:r1').status, 'expired');
  assert.equal(state.tasks.find(t => t.id === 'real-vencida').status, 'expired');
  assert.equal(state.tasks.find(t => t.id === 'real-hoje').status, 'pending');
  assert.equal(state.patients[0].next_task.id, 'real-hoje');
  assert.equal(state.patients[0].pending_count, 1);
});

test('tarefas vencidas: Avisos ignora tarefa vencida, mas recebível e renovação continuam', () => {
  const list = buildAvisos({
    today: '2026-12-14',
    tasks: [{id: 't1', status: 'pending', scheduled_on: '2025-01-10', display_name: 'Pós-botox', patient_name: 'Ana', person_id: PATIENT}],
    receivables: [{id: 'r1', dueOn: '2026-12-01', status: 'pending', label: 'Parcela', personName: 'Ana', amountCents: 10000}],
    memberships: [{id: 'm1', name: 'Clube do Botox', endOn: '2026-12-20', personId: PATIENT, personName: 'Ana'}],
  });
  assert.deepEqual(list.map(item => item.kind), ['recebivel-vencido', 'renovacao-clube']);
});

test('tarefas vencidas: encerramento em lote registra evento uma única vez e só das vencidas', async () => {
  const {db, events} = fakeDb();
  const tasks = [
    {id: rid(50), person_id: PATIENT, cadence_id: rid(51), procedure_id: null, status: 'pending', scheduled_on: '2025-05-01', step_key: 'D1'},
    {id: rid(52), person_id: PATIENT, cadence_id: rid(51), procedure_id: null, status: 'pending', scheduled_on: '2026-12-14', step_key: 'D15'},
    {id: rid(53), person_id: PATIENT, cadence_id: rid(51), procedure_id: null, status: 'pending', scheduled_on: '2026-12-20', step_key: 'D30'},
  ];
  const first = await expireOverdueTasksInDatabase(db, {today: '2026-12-14', tasks, events: []});
  assert.equal(first.expired, 1);
  assert.equal(events.length, 1);
  assert.equal(events[0].task_id, rid(50));
  assert.match(events[0].payload.reason, /limpeza do backlog/);
  const second = await expireOverdueTasksInDatabase(db, {today: '2026-12-14', tasks, events});
  assert.equal(second.expired, 0, 'idempotente: não registra de novo');
  assert.equal(events.length, 1);
});

test('salvo: indicador aparece após POST bem-sucedido e não em leitura, login ou erro', async () => {
  const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  const nodes = new Map();
  let savedEl = null;
  const node = id => {
    if (id === 'saved-indicator') return savedEl;
    if (!nodes.has(id)) nodes.set(id, {textContent: '', classList: {contains: () => false, add() {}, remove() {}, toggle() {}}});
    return nodes.get(id);
  };
  const document = {
    hidden: false, getElementById: node, querySelectorAll: () => [], addEventListener() {},
    createElement: () => ({style: {}, setAttribute() {}, textContent: ''}),
    body: {appendChild(el) { savedEl = el; }, classList: {toggle() {}, contains: () => false}, dataset: {}},
  };
  const timers = new Map(); let serial = 0;
  const context = vm.createContext({
    document, window: {addEventListener() {}}, AbortController, console, URL, Intl, Date,
    crypto: {randomUUID: () => 'synthetic'}, localStorage: {getItem: () => null, setItem() {}},
    setTimeout: (f, ms) => { const id = ++serial; timers.set(id, {f, ms}); return id; },
    clearTimeout: id => timers.delete(id),
    fetch: async () => ({ok: true, status: 200, json: async () => ({ok: true})}),
  });
  vm.runInContext(source.slice(0, source.indexOf('const uiState=')), context);
  vm.runInContext('workspaceState={permissions:{write:true,manage:true}};', context);
  const run = code => vm.runInContext(code, context);
  await run("api('agenda-event-save',{event:{title:'Almoço'}})");
  assert.match(savedEl.textContent, /^Salvo ✓ \d{2}:\d{2}$/);
  const shown = savedEl.textContent;
  savedEl.textContent = '';
  await run("api('relationship-state')"); // leitura não dispara
  assert.equal(savedEl.textContent, '');
  await run("api('access-login',{username:'geane'})"); // login não dispara
  assert.equal(savedEl.textContent, '');
  await run("api('relationship-ai',{question:'oi'})"); // pergunta não é salvamento
  assert.equal(savedEl.textContent, '');
  context.fetch = async () => ({ok: false, status: 409, json: async () => ({error: 'Conflito de horário'})});
  await assert.rejects(run("api('agenda-event-save',{event:{}})"), /Conflito/);
  assert.equal(savedEl.textContent, '', 'erro não mostra Salvo');
  assert.ok(shown.startsWith('Salvo'));
});

test('correção 13/12: backlog expira, vencida nova fica visível em Avisos com Feito/Remarcar/Não vou fazer', async () => {
  const {buildRelationshipState, isExpiredRelationshipTask} = await import('../lib/relationship-engine.js');
  assert.equal(isExpiredRelationshipTask({status:'pending', scheduled_on:'2025-03-11'}, '2026-12-14'), true, 'backlog antigo');
  assert.equal(isExpiredRelationshipTask({status:'pending', scheduled_on:'2026-12-14'}, '2026-12-15'), false, 'vencida nova não expira');
  const state = buildRelationshipState({
    people:[{id:PATIENT, name:'Paciente Sintética', phone:'31999990000'}],
    records:[{id:rid(60), person_id:PATIENT, cells:['','Paciente Sintética','31999990000']}],
    tasks:[
      {id:rid(61), person_id:PATIENT, status:'pending', scheduled_on:'2025-03-11', step_key:'D1', kind:'procedure', version:1},
      {id:rid(62), person_id:PATIENT, status:'pending', scheduled_on:'2026-12-14', step_key:'D15', kind:'procedure', version:2},
    ],
  }, '2026-12-15');
  const nova = state.tasks.find(t=>t.id===rid(62));
  assert.equal(nova.status, 'pending'); assert.equal(nova.group, 'overdue');
  assert.equal(state.counts.overdue, 1);
  await import('../public/avisos-lib.js');
  const avisos = globalThis.GeaneAvisosLib.buildAvisos({today:'2026-12-15', tasks:state.tasks});
  const vencida = avisos.find(a=>a.kind==='tarefa-vencida');
  assert.ok(vencida && vencida.taskId===rid(62), 'vencida nova aparece em Avisos');
  assert.ok(!avisos.some(a=>a.taskId===rid(61)), 'backlog não aparece');
  const ui = await readFile(new URL('../public/avisos-ui.js', import.meta.url), 'utf8');
  for (const label of ['>Feito<','>Remarcar<','>Não vou fazer<','WhatsApp']) assert.ok(ui.includes(label), label);
  assert.ok(!ui.includes('joguei pra outro dia') && !ui.includes('não vou fazer mesmo'));
});

test('bancos e recebimentos: salvar não quebra sem paymentState e valores Sicoob normalizam', async () => {
  const {normalizePaymentSettings} = await import('../lib/payment-settings.js');
  const settings = normalizePaymentSettings({version:1,
    banks:[{id:'sicoob', name:'sicoob', active:true}],
    methods:[{id:'credito-sicoob', name:'Crédito sicoob', type:'credit', collection:'installments', mode:'monthly', bankId:'sicoob', active:true, maxInstallments:10,
      feeRules:[{from:1,to:1,percent:3.15,fixed:0,settlementDays:30},{from:2,to:6,percent:3.78,fixed:0,settlementDays:30},{from:7,to:21,percent:4.04,fixed:0,settlementDays:30}]}]});
  assert.equal(settings.methods[0].feeRules[1].percent, 3.78);
  const ui = await readFile(new URL('../public/settings-ui.js', import.meta.url), 'utf8');
  assert.ok(ui.includes('paymentState.version==null'), 'refaz a leitura da versão em vez de ler null');
  const pay = await readFile(new URL('../public/payment-simulator-ui.js', import.meta.url), 'utf8');
  assert.ok(pay.includes("type.value='credit'"), 'nome Crédito ajusta o Tipo para cartão de crédito');
});

test('taxas por parcela e bandeira: tabelas dos prints normalizam (estrutura, sem cadastrar por ela)', async () => {
  const {normalizePaymentSettings, simulatePayment} = await import('../lib/payment-settings.js');
  const rules = percents => percents.map((percent, i) => ({from:i+1, to:i+1, percent, fixed:0, settlementDays:1}));
  const settings = normalizePaymentSettings({version:1, banks:[{id:'sicoob', name:'sicoob', active:true}], methods:[
    {id:'smart-visa-master', name:'Maquininha Smart Visa/Master', type:'credit', collection:'installments', mode:'advance', bankId:'sicoob', active:true, maxInstallments:12,
     feeRules:rules([3.15,5.39,6.12,6.85,7.57,8.28,8.99,9.69,10.38,11.06,11.74,12.40])},
    {id:'smart-amex-elo', name:'Maquininha Smart Amex/Elo', type:'credit', collection:'installments', mode:'advance', bankId:'sicoob', active:true, maxInstallments:12,
     feeRules:rules([4.91,6.47,7.20,7.92,8.63,9.33,10.03,10.72,11.41,12.08,12.75,13.41])},
    {id:'link', name:'Link de pagamento', type:'credit', collection:'installments', mode:'advance', bankId:'sicoob', active:true, maxInstallments:12,
     feeRules:rules([4.20,6.09,7.01,7.91,8.80,9.67,12.59,13.42,14.25,15.06,15.87,16.66])},
    {id:'debito-visa-master', name:'Débito Visa/Master', type:'debit', collection:'once', mode:'immediate', bankId:'sicoob', active:true, maxInstallments:1,
     feeRules:[{from:1,to:1,percent:1.37,fixed:0,settlementDays:1}]},
  ]});
  assert.equal(settings.methods.length, 4);
  const sim = simulatePayment(settings, {methodId:'smart-visa-master', amount:1000, installments:12, paidOn:'2026-12-14'});
  assert.equal(sim.snapshot.percent, 12.40);
  const ui = await readFile(new URL('../public/payment-simulator-ui.js', import.meta.url), 'utf8');
  assert.ok(ui.includes('Faixas 1x a 12x (taxa por parcela)'));
});
