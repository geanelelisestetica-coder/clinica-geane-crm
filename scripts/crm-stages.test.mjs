import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyCrmStage} from '../lib/crm-stages.js';

const today = '2026-11-09';
const note = (text,on='2026-10-20',original='') => ({
  created_at:on, updated_at:on, cells:['','','',text,on], original_cells:['','','',original,on],
});
const phase = (patient={},context={}) => classifyCrmStage(patient,{today,...context}).id;

test('classifies clinical and commercial evidence across all eight phases', () => {
  assert.equal(phase({}, {records:[note('Indicação para conhecer a clínica.')]}),'new');
  assert.equal(phase({}, {records:[note('Chamou no WhatsApp e pediu avaliação.')]}),'conversation');
  assert.equal(phase({}, {records:[note('Tem orçamento em aberto.')]}),'negotiation');
  assert.equal(phase({appointments:[{status:'scheduled',scheduled_on:'2026-11-16'}]}),'scheduled');
  assert.equal(phase({}, {records:[note('Fez limpeza de pele, quer fazer mais.')]}),'active');
  assert.equal(phase({}, {records:[note('Botox já venceu.')]}),'expired');
  assert.equal(phase({}, {records:[note('Orçamento enviado, a cv morreu.')]}),'unresponsive');
  assert.equal(phase({contact_preference:'do_not_contact'}),'lost');
});

test('older imports are retained as evidence and can be superseded by a new response', () => {
  const records=[note('Tem interesse em botox.','2026-10-20','Parou de responder.')];
  assert.equal(phase({}, {records}),'unresponsive');
  assert.equal(phase({}, {records,tasks:[{response:'interested',response_on:'2026-11-05'}]}),'conversation');
  assert.equal(phase({}, {records:[note('Não respondeu.\n\n[Planilha atualizada — Planilha1]\nEstá em negociação.')] }),'negotiation');
});

test('no appointment is inferred from tentative, canceled or historical dates', () => {
  for (const text of ['Agendar em 16/11/2026','Agendada 16/11/2026, mas desmarcou','Agendada 16/10/2026','Perguntar se está agendada em 16/11/2026']) {
    assert.notEqual(phase({}, {records:[note(text)]}),'scheduled');
  }
  assert.equal(phase({}, {records:[note('Confirmada para dia 16/11/2026.')]}),'scheduled');
});

test('manual phase wins without changing the contact preference or clinical classification', () => {
  const patient={pipeline_stage:'Em conversa',category_id:'lost',contact_preference:'do_not_contact'};
  assert.equal(phase(patient),'conversation');
  assert.equal(patient.contact_preference,'do_not_contact');
  assert.equal(patient.category_id,'lost');
});

test('an open attached budget is considered but performed or cancelled items are ignored', () => {
  const budget=status=>({kind:'budget',data:{items:[{status}]}});
  assert.equal(phase({}, {entries:[budget('pending')]}),'negotiation');
  assert.equal(phase({}, {entries:[budget('performed'),budget('cancelled')]}),'new');
});
