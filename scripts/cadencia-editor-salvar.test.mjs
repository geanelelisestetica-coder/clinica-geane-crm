import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {buildRelationshipState} from '../lib/relationship-engine.js';
import {saveClinicCatalog} from '../lib/clinic-settings-repository.js';

// Regressão 13/12/2026: o editor de cadência não salvava. A leitura do
// catálogo no relacionamento era "SELECT id,data" (sem version), o front
// mandava version 0 para item já salvo e o banco recusava com conflito
// ("O item mudou em outra janela"). O mock da prévia devolvia a linha
// inteira, mascarando o defeito.
test('leitura do catálogo no relacionamento traz a versão', async () => {
  const source = await readFile(new URL('../lib/relationship-repository.js', import.meta.url), 'utf8');
  assert.match(source, /SELECT id,version,data FROM geane_sheet\.clinic_catalog/);
});

function fakeDb(row) {
  return async (strings, ...values) => {
    const sql = strings.join('?');
    if (sql.includes('apply_clinic_catalog')) {
      const payload = JSON.parse(values[0]);
      if ((row.version ?? 0) !== payload.version) {
        const error = new Error('O item mudou em outra janela. Atualize antes de salvar');
        error.code = '40001';
        throw error;
      }
      row.data = payload.data;
      row.version++;
      return [{result: {id: row.id, version: row.version}}];
    }
    if (sql.includes('FROM geane_sheet.clinic_catalog')) return [structuredClone(row)];
    throw new Error('sql inesperado: ' + sql);
  };
}

const catalogRow = () => ({
  id: 'procedure-botox',
  version: 3,
  data: {name: 'Botox', type: 'procedure', procedureKey: 'botox', price: 990, sessions: null, clubKind: null, description: '', active: true, minutes: 30, marginPercent: 30, otherCostsCents: 0, insumos: [], cadencia: null},
});

test('salvar cadência de item existente persiste e recarrega', async () => {
  const row = catalogRow();
  const state = buildRelationshipState({clinicCatalog: [structuredClone(row)]}, '2026-12-13');
  const item = state.clinic_catalog.find(r => (r.data?.procedureKey ?? r.procedureKey) === 'botox');
  assert.equal(item.version, 3);
  const cadencia = {posDias: [1, 15], avisoVencimentoDias: null, retornoDias: 15, novaSessaoDias: null, passos: [{dias: 1, finalidade: 'acompanhamento', mensagem: null}, {dias: 15, finalidade: 'acompanhamento', mensagem: null}]};
  const out = await saveClinicCatalog(fakeDb(row), {id: item.id, version: item.version, requestId: randomUUID(), data: {...item.data, cadencia}}, {actorName: 'Teste'}, {readPublished: async () => ({items: []})});
  assert.equal(out.result.version, 4);
  assert.equal(row.data.cadencia.retornoDias, 15);
  // Recarregar: a cadência personalizada aparece no catálogo de procedimentos.
  const reloaded = buildRelationshipState({clinicCatalog: [structuredClone(row)]}, '2026-12-13');
  const entry = reloaded.procedure_catalog.find(p => p.id === 'botox');
  assert.equal(entry.cadence.retornoDias, 15);
  assert.deepEqual(entry.cadence.posDias, [1, 15]);
  // Voltar ao padrão também salva (cadencia null) com a versão nova.
  const item2 = reloaded.clinic_catalog.find(r => r.id === row.id);
  const reset = await saveClinicCatalog(fakeDb(row), {id: item2.id, version: item2.version, requestId: randomUUID(), data: {...item2.data, cadencia: null}}, {actorName: 'Teste'}, {readPublished: async () => ({items: []})});
  assert.equal(reset.result.version, 5);
  assert.equal(row.data.cadencia, null);
});
