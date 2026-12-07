import test from 'node:test';
import assert from 'node:assert/strict';
import {importedOfferSourcesForRecords, matchImportedOffers} from '../lib/imported-offer-matching.js';

const catalog = [
  {id: 'botox-small', name: 'Botox área pequena', type: 'procedure', procedureKey: 'botox'},
  {id: 'botox-full', name: 'Botox full face e bruxismo', type: 'procedure', procedureKey: 'botox'},
  {id: 'limpeza', name: 'Limpeza de pele', type: 'procedure', procedureKey: 'cleansing'},
  {id: 'peim', name: 'PEIM', type: 'procedure', procedureKey: 'other'},
  {id: 'lhala-ghk', name: 'Lhalapeel + GHK', type: 'procedure', procedureKey: 'other'},
  {id: 'lhala', name: 'Lhalapeel', type: 'procedure', procedureKey: 'peeling'},
  {id: 'old-skin', name: 'Clube da Pele', type: 'annual-club', clubKind: 'skin', procedureKey: 'other'},
  {id: 'club-skin', name: 'Clube da Pele em Dia', type: 'annual-club', clubKind: 'skin', procedureKey: 'other'},
  {id: 'premium', name: 'Clube da Pele Premium', type: 'annual-club', clubKind: 'skin', procedureKey: 'other'},
  {id: 'club-botox', name: 'Clube do Botox', type: 'annual-club', clubKind: 'botox', procedureKey: 'botox'},
  {id: 'laser', name: 'Laser', type: 'procedure', procedureKey: 'other', active: false},
];
const record = (id, interest='', notes='') => ({id, source_id: 'xlsx-a', source_row: 11, original_cells: ['', '', '', notes, '', interest]});
const row = (fields={}) => ({sourceId: 'csv-a', row: 8, sourceRecordIds: ['r1'], category: 'Ativo', procedure: 'Botox',
  notes: '', date: '2026-10-08', asOf: '2026-10-26', ...fields});
const summarize = results => results.map(r => [r.catalogId ?? r.procedureKey, r.status, r.date ?? null]);

test('links exact catalogue variants and falls back to the existing category for a generic reference', () => {
  assert.deepEqual(summarize(matchImportedOffers([record('one', 'Botox; Botox área pequena + Limpeza de pele')], catalog)), [
    ['botox', 'interest', null], ['botox-small', 'interest', null], ['limpeza', 'interest', null],
  ]);
  assert.deepEqual(summarize(matchImportedOffers([record('one', 'Lhalapeel + GHK')], catalog)), [['lhala-ghk', 'interest', null]]);
});

test('unifies old skin club synonyms and preserves a distinct premium club', () => {
  const results = matchImportedOffers([record('one', 'Clube da Pele', 'Entrou no Clube da Pele em Dia. Pediu proposta do Clube da Pele Premium.')], catalog);
  assert.deepEqual(summarize(results), [['club-skin', 'membership', null], ['premium', 'quote', null]]);
  assert.ok(results[0].sourceRecordIds.includes('one'));
  assert.deepEqual(summarize(matchImportedOffers([record('one', 'Clube do Botox')], catalog)), [['club-botox', 'interest', null]]);
});

test('does not use names or telephone to associate archived source rows to patients', () => {
  const records = [{id: 'r1', source_id: 'prior', source_row: 3}, {id: 'r2', source_id: 'csv-a', source_row: 9}];
  const sources = [{id: 'csv-a', sheet_name: 'Planilha (26/10/2026)', sheet_meta: {patientSheet: true,
    matchedRecords: [{row: 8, recordId: 'r1', personId: 'p1'}, {row: 10, recordId: 'else', personId: 'p1'}],
    originalTypedValues: [8,9,10].map(index => ({row: index, values: ['Nome', 'Telefone', 'Ativo', '', 'PEIM', {date:'2026-10-08'}, 'Anotação']}))}}];
  const found = importedOfferSourcesForRecords(records, sources);
  assert.deepEqual(found.map(entry => [entry.row, entry.sourceRecordIds, entry.date, entry.asOf]), [
    [8, ['r1'], '2026-10-08', '2026-10-26'], [9, ['r2'], '2026-10-08', '2026-10-26'],
  ]);
  assert.ok(!JSON.stringify(found).includes('Telefone'));
});

test('does not call a historical procedure performed just because a date exists', () => {
  const bare = matchImportedOffers([], catalog, {imports: [row({procedure: 'PEIM'})]});
  assert.deepEqual(summarize(bare), [['peim', 'reference', null]]);
  const sameDay = {id:'existing', status:'active', procedure_key:'botox', performed_on:'2026-10-08',
    notes:'Importado da planilha atualizada (Planilha1, linha 8).'};
  assert.deepEqual(summarize(matchImportedOffers([], catalog, {imports: [row()], recordedProcedures:[sameDay]})), [['botox','performed','2026-10-08']]);
  for (const notes of ['Agendou para o mês seguinte.', 'Pediu orçamento do Botox.', 'Fez Botox em outra clínica.', 'Desmarcou e não veio.']) {
    assert.ok(!matchImportedOffers([], catalog, {imports: [row({notes})], recordedProcedures:[sameDay]}).some(r => r.status === 'performed'), notes);
  }
  assert.ok(!matchImportedOffers([], catalog, {imports: [row({category: 'Interessado'})], recordedProcedures:[sameDay]}).some(r => r.status === 'performed'));
  assert.ok(!matchImportedOffers([], catalog, {imports: [row()], recordedProcedures:[{...sameDay, status:'cancelled'}]}).some(r => r.status === 'performed'));
});

test('uses explicit completion, appointment and quote evidence independently', () => {
  const results = matchImportedOffers([record('one', '', 'Fez Botox em 20/09/2026 e quer Limpeza de pele. Pediu orçamento do PEIM.')], catalog, {
    imports: [row({procedure:'Botox área pequena', date:'2026-11-13'})],
  });
  assert.deepEqual(summarize(results), [
    ['botox','performed','2026-09-20'], ['limpeza','interest',null], ['peim','quote',null], ['botox-small','scheduled','2026-11-13'],
  ]);
  const mixed = matchImportedOffers([], catalog, {imports:[row({procedure:'Botox + PEIM'})]});
  assert.ok(mixed.every(r => r.status === 'reference' && !r.date));
});

test('only imports source evidence and ignores negation, inactive catalogue choices and descriptions without an offer', () => {
  const manual = {id:'manual', cells:['','','','Fez Botox','','PEIM']};
  const existing = record('one', 'Não quer Botox; Laser; avaliação', 'Gostaria de conhecer o Clube da Pele; não realizou Limpeza de pele.');
  existing.cells = ['', '', '', 'Fez PEIM manualmente', '', 'PEIM'];
  assert.deepEqual(summarize(matchImportedOffers([manual,existing],catalog)), [['club-skin','interest',null]]);
});
