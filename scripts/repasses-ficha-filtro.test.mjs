import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

await import('../public/avisos-lib.js');
const { buildAvisos } = globalThis.GeaneAvisosLib;

// Regressão 13/12/2026 (caso Camila Stanciole): recebível já recebido
// aparecia como "vencido" nos Avisos porque o filtro só excluía 'paid',
// mas os status reais são open/received/declined.
test('avisos: recebível recebido ou recusado não é vencido; aberto vencido é', () => {
  const list = buildAvisos({
    today: '2026-12-13',
    receivables: [
      { id: 'aberto', dueOn: '2026-12-01', status: 'open', label: 'Parcela', personName: 'Ana', amountCents: 21000 },
      { id: 'recebido', dueOn: '2026-02-14', status: 'received', label: 'Repasse', personName: 'Camila', amountCents: 21000 },
      { id: 'recusado', dueOn: '2026-12-01', status: 'declined', label: 'Cobrança', personName: 'Bia', amountCents: 21000 },
      { id: 'pago-legado', dueOn: '2026-12-01', status: 'paid', label: 'Parcela', personName: 'Ana', amountCents: 21000 },
      { id: 'futuro', dueOn: '2026-12-20', status: 'open', label: 'Parcela', personName: 'Ana', amountCents: 21000 },
    ],
  });
  assert.deepEqual(list.map(item => item.id), ['recebivel-vencido:aberto']);
});

// Regressão 13/12/2026: a aba "Repasses de cartão" da ficha listava
// compras de todas as pacientes (finance-state é global). O filtro por
// dona da ficha precisa existir em financeCardRows.
test('ficha: financeCardRows filtra receita pela dona da ficha', async () => {
  const source = await readFile(new URL('../public/patient-chart-ui.js', import.meta.url), 'utf8');
  const start = source.indexOf('function financeCardRows()');
  assert.ok(start >= 0);
  const body = source.slice(start, source.indexOf('\n}', start));
  assert.match(body, /ownerId!==person\(\)\?\.id/);
  assert.match(body, /foldName\(d\.patient\)!==foldName\(person\(\)\?\.name\)/);
});
