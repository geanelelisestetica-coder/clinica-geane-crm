import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mutatePatientChart } from '../lib/patient-chart.js';

// Caso Gisele (produção, 10/12/2026): contrato do clube com liberação
// "não confirmada" (available nulo) e 12ª parcela de R$ 155 em aberto.
// O servidor deve recusar o registro da sessão sem a confirmação do aviso.
const personId = '8bb3fa44-2d4f-4907-ae21-b842ad60cef5';
const contractId = 'ac4d07e9-c0f6-46b4-b2c3-00ed8cb43216';
const ledgerId = 'ac4d07e9-c0f6-46b4-b2c3-00ed8cb43217';
const planId = 'ac4d07e9-c0f6-46b4-b2c3-00ed8cb43218';

const entries11 = Array.from({ length: 11 }, (_, index) => ({
  id: 'e' + (index + 1), number: index + 1,
  dueOn: '2026-' + String(index + 1).padStart(2, '0') + '-16', amount: 145,
}));
const ledgerRow = {
  id: ledgerId, kind: 'installment', version: 1, archived: false,
  data: {
    personId, chartContractId: contractId, total: 1800, downPayment: 0,
    installments: 12, paidCount: 11, firstDueOn: '2026-01-16',
    installmentValueOverride: 155,
    collectionPlan: {
      version: 1, ownerAdjusted: true, baselineReceived: 1450,
      paidCountAtPlanStart: 11, allocationStart: 1, entitlementPaymentStart: 1,
      payments: [{ id: 'pay-nov', receiptId: 'rec-nov', amount: 155, paidOn: '2026-11-17',
        allocations: [{ entryId: 'e11', amount: 145 }, { entryId: 'e12', amount: 10 }] }],
      entries: [{ id: 'e12', number: 12, dueOn: '2026-12-16', amount: 195 }],
      closedSchedules: [{ allocationStart: 0, allocationEnd: 1, entries: entries11 }],
      entitlementAmounts: [195], entitlementPaidBaseline: 11, entitlementPaidCount: 11,
      originalTerms: { installments: 12, paidCount: 10, downPayment: 0, firstDueOn: '2026-01-16', installmentValue: 145, installmentNumberOffset: 0 },
    },
  },
};
const contractEntry = {
  id: contractId, kind: 'contract', version: 1, archived: false, person_id: personId,
  data: { title: 'Glow 365 · Clube do Botox', procedureKey: 'botox', contractedOn: '2026-01-16', amount: 1800, chartData: { name: 'Glow 365 · Clube do Botox' }, status: 'active' },
};
const controlEntry = {
  id: planId, kind: 'planning', version: 0, archived: false, person_id: personId,
  data: { mode: 'contract-control', targetType: 'contract', targetId: contractId, items: [{ id: 'botox', name: 'Botox', quantity: 2 }], release: 'unconfirmed', historyReviewed: true },
};

function stubDb() {
  const db = () => Promise.resolve([]);
  db.transaction = async () => [
    [{ id: personId, merged_into: null }],
    [contractEntry, controlEntry],
    [], [], [ledgerRow], [], [],
  ];
  return db;
}

const body = {
  personId, requestId: randomUUID(), mode: 'record', targetType: 'contract',
  targetId: contractId, itemId: 'botox', procedureKey: 'botox',
  performedOn: '2026-12-09', notes: 'Sessão fictícia com mensalidade em aberto',
  controlVersion: 0, targetVersion: 1,
};

test('servidor recusa sessão de contrato com mensalidade em aberto sem a confirmação do aviso', async () => {
  await assert.rejects(
    mutatePatientChart(stubDb(), 'patient-chart-contract-session', body),
    error => {
      assert.match(error.message, /mensalidade em aberto/);
      assert.equal(error.status, 400);
      return true;
    },
  );
});

test('com a confirmação do aviso, o guarda da mensalidade em aberto não barra o registro', async () => {
  // O banco falsificado não implementa a busca da paciente, então o fluxo
  // para depois do guarda — o que importa é que o erro NÃO é o do aviso.
  await assert.rejects(
    mutatePatientChart(stubDb(), 'patient-chart-contract-session', { ...body, confirmOpenInstallment: true }),
    error => {
      assert.doesNotMatch(error.message, /mensalidade em aberto/);
      return true;
    },
  );
});
