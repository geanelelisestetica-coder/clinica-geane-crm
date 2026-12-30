import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const ui=await readFile(new URL('../public/patient-chart-documents-ui.js',import.meta.url),'utf8');
const css=await readFile(new URL('../public/patient-chart.css',import.meta.url),'utf8');

test('aguardando assinatura é corpo da seção, não ação do título',()=>{
 assert.match(ui,/section\('Documentos aguardando assinatura','',pendingDocs\.length\?`<div class="doc-pending-list">/);
 assert.match(ui,/section\('Sessões de assinatura','',openSessions\.length\?`<div class="doc-pending-list">/);
 assert.match(ui,/section\('Documentos assinados','',signedDocs\.length\?`<div class="doc-pending-list">/);
 assert.doesNotMatch(ui,/section\('Documentos aguardando assinatura',pendingDocs/);
});

test('linha única: documento, situação e botões juntos',()=>{
 assert.match(ui,/doc-pending-row[\s\S]*doc-pending-info[\s\S]*doc-pending-status[\s\S]*doc-pending-actions/);
 assert.match(ui,/Assinar presencial<\/button>[\s\S]*Enviar no WhatsApp[\s\S]*Ver documento/);
 assert.match(css,/\.doc-pending-row\{display:grid;grid-template-columns:minmax\(0,1fr\) auto auto/);
 assert.match(css,/@media\(max-width:980px\)[\s\S]*\.doc-pending-actions\{grid-column:1\/-1/);
});

test('anamnese aguardando assinatura tem Reenviar no WhatsApp sem apagar respostas',()=>{
 // Reenvio da preenchida usa envio de assinatura (data-doc-remote),
 // nunca o fluxo de preenchimento que recria respostas vazias.
 assert.match(ui,/cycle\.anamnesis\.state==='unsigned'[\s\S]*?data-doc-remote="\$\{esc\(anamnesis\.id\)\}">Reenviar no WhatsApp/);
 assert.match(ui,/category==='anamnesis'&&D\.DOCUMENT_SIGNABLE_STATUSES\.includes\(row\.data\.status\)/);
 assert.match(ui,/row\.data\.category==='anamnesis'\?'Reenviar no WhatsApp':'Enviar no WhatsApp'/);
 // Aguardando preencher também reenvia pelo fluxo de preenchimento.
 assert.match(ui,/status==='awaiting-fill'\?'Reenviar no WhatsApp':'Enviar anamnese no WhatsApp'/);
});
