import test from 'node:test';
import assert from 'node:assert/strict';
import {agendaRoute, extractAgendaCatalog} from '../lib/agenda.js';
import {buildRelationshipState} from '../lib/relationship-engine.js';
import {applyLegacyAppointmentOverlays} from '../lib/relationship-repository.js';

// Itens sem horário da Agenda (bug relatado em 13/12/2026): agendamentos
// antigos da tabela relationship_appointments (só data, sem hora) davam
// "Item da agenda não encontrado" ao cancelar/editar, porque o backend
// novo só procurava no prontuário e nos eventos do catálogo. A correção
// grava a alteração como sobreposição no catálogo (agenda-legacy-<id>),
// sem migração SQL e sem tocar ficha/financeiro. Dados fictícios.

const GEANE = '10000000-0000-4000-8000-000000000001';
const PATIENT = '20000000-0000-4000-8000-000000000002';
const LEGACY_ID = '40000000-0000-4000-8000-000000000010';
const actor = {actorId: GEANE, actorName: 'Geane'};
const req = body => ({method: 'POST', text: async () => JSON.stringify(body)});
const call = (db, action, body) => agendaRoute(db, action, req(body), new URL('https://clinica.test/api/data'), actor);
const rid = n => `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function fakeDb() {
  const entries = new Map(), catalog = new Map(), people = new Set([PATIENT]);
  const legacy = new Map([[LEGACY_ID, {
    id: LEGACY_ID, person_id: PATIENT, quote_id: null, procedure_id: null,
    scheduled_on: '2026-12-16', scheduled_time: null, procedure_name: 'Botox',
    status: 'scheduled', notes: '',
  }]]);
  const chartRequests = new Map(), catalogRequests = new Map();
  const fail = (message, code) => { const e = new Error(message); e.code = code; throw e; };
  async function applyChart(op, json) {
    const b = JSON.parse(json);
    if (!people.has(b.personId)) fail('Paciente não encontrada', 'P0002');
    const prior = chartRequests.get(b.requestId);
    if (prior) return [{result: {...prior.result, replayed: true}}];
    const existing = entries.get(b.id);
    if (existing && existing.version !== b.version) fail('Mudou em outra janela', '40001');
    if (!existing && b.version !== 0) fail('Registro não encontrado', 'P0002');
    const entry = {id: b.id, person_id: b.personId, kind: b.kind, version: (existing?.version || 0) + 1, data: b.data, archived: false};
    entries.set(b.id, entry);
    const result = {id: entry.id, version: entry.version};
    chartRequests.set(b.requestId, {result});
    return [{result}];
  }
  async function applyCatalog(json) {
    const b = JSON.parse(json);
    const prior = catalogRequests.get(b.requestId);
    if (prior) return [{result: {...prior.result, replayed: true}}];
    const existing = catalog.get(b.id);
    if ((existing?.version || 0) !== b.version) fail('Mudou em outra janela', '40001');
    const row = {id: b.id, version: (existing?.version || 0) + 1, data: b.data};
    catalog.set(b.id, row);
    const result = {id: b.id, version: row.version};
    catalogRequests.set(b.requestId, {result});
    return [{result}];
  }
  const db = async (strings, ...values) => {
    const sql = strings.join('?');
    if (sql.includes('apply_patient_chart')) return applyChart(values[0], values[1]);
    if (sql.includes('apply_clinic_catalog')) return applyCatalog(values[0]);
    if (sql.includes('relationship_appointments')) return [...legacy.values()];
    if (sql.includes('patient_chart_entries')) return [...entries.values()].filter(e => e.kind === 'appointment' && !e.archived);
    if (sql.includes('clinic_catalog')) return [...catalog.values()].filter(r => r.id.startsWith('agenda-'));
    if (sql.includes('FROM geane_sheet.people')) return people.has(values[0]) ? [{id: values[0]}] : [];
    if (sql.includes('FROM geane_sheet.records')) return [];
    throw new Error('SQL inesperado no teste: ' + sql);
  };
  return {db, entries, catalog, legacy};
}

function agendaState({entries, catalog, legacy}) {
  const {agendaEvents, waitlist, legacyOverlays} = extractAgendaCatalog([...catalog.values()]);
  const appointments = applyLegacyAppointmentOverlays([...legacy.values()], legacyOverlays);
  return buildRelationshipState({
    people: [{id: PATIENT, primary_record_id: 'r1'}],
    records: [{id: 'r1', person_id: PATIENT, cells: ['', 'Sabrina Fictícia', '31911112222', '', '', ''], archived: false}],
    appointments,
    chartActivities: [...entries.values()],
    agendaEvents, waitlist,
  }, '2026-12-13');
}

test('cancelar item sem horário (antigo) funciona e some da agenda ativa', async () => {
  const ctx = fakeDb();
  // Agendamento com horário da mesma paciente, para garantir que fica.
  const timedSaved = await call(ctx.db, 'agenda-appointment-save', {
    requestId: rid(1), personId: PATIENT,
    appointment: {title: 'Botox', scheduledOn: '2026-12-16', scheduledTime: '14:00', status: 'scheduled', durationMinutes: 60, visitType: 'patient', procedures: ['Botox'], professional: '', room: ''},
  });
  const before = agendaState(ctx).agenda.filter(row => row.on === '2026-12-16');
  assert.equal(before.length, 2);
  assert.equal(before.find(row => row.id === LEGACY_ID).time, null, 'item antigo sem horário');

  const cancelled = await call(ctx.db, 'agenda-event-cancel', {requestId: rid(2), id: LEGACY_ID, reason: 'Apagar item sem horário', noShow: false});
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.result.status, 'cancelled');

  const after = agendaState(ctx).agenda.filter(row => row.on === '2026-12-16');
  const legacyRow = after.find(row => row.id === LEGACY_ID);
  assert.equal(legacyRow.status, 'cancelled', 'cancelado na leitura (filtro da tela esconde)');
  assert.equal(legacyRow.cancelReason, 'Apagar item sem horário');
  const timed = after.find(row => row.id === timedSaved.result.id);
  assert.equal(timed.time, '14:00');
  assert.equal(timed.status, 'scheduled', 'agendamento com horário permanece');
  // A linha antiga em si não é apagada nem alterada fisicamente.
  assert.equal(ctx.legacy.get(LEGACY_ID).status, 'scheduled');
});

test('editar e confirmar item sem horário (antigo) funciona', async () => {
  const ctx = fakeDb();
  await call(ctx.db, 'agenda-event-status', {requestId: rid(3), id: LEGACY_ID, status: 'confirmed'});
  let row = agendaState(ctx).agenda.find(r => r.id === LEGACY_ID);
  assert.equal(row.status, 'confirmed');

  const edited = await call(ctx.db, 'agenda-appointment-save', {
    requestId: rid(4), personId: PATIENT,
    appointment: {id: LEGACY_ID, title: 'Botox', scheduledOn: '2026-12-16', scheduledTime: '15:30', status: 'confirmed', durationMinutes: 60, visitType: 'patient', procedures: ['Botox'], professional: '', room: ''},
  });
  assert.equal(edited.ok, true);
  row = agendaState(ctx).agenda.find(r => r.id === LEGACY_ID);
  assert.equal(row.time, '15:30', 'edição grava o horário');
  assert.equal(row.status, 'confirmed');
  assert.equal(ctx.entries.size, 0, 'não cria atendimento duplicado no prontuário');

  const moved = await call(ctx.db, 'agenda-event-reschedule', {requestId: rid(5), id: LEGACY_ID, on: '2026-12-17', time: '10:00', scope: 'single'});
  assert.equal(moved.ok, true);
  row = agendaState(ctx).agenda.find(r => r.id === LEGACY_ID);
  assert.equal(row.on, '2026-12-17');
  assert.equal(row.time, '10:00');
});
