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
 assert.match(ui,/doc-pending-row[\s\S]*doc-pending-info[\s\S]*doc-pending-actions[\s\S]*doc-pending-status/);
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

test('lista ocupa toda a largura do cartão, situação na borda direita',()=>{
 assert.match(css,/\.chart-section:has\(>\.doc-pending-list\)\{width:100%;max-width:none;box-sizing:border-box\}/);
 assert.match(css,/\.doc-pending-list\{[^}]*width:100%;max-width:none;[^}]*box-sizing:border-box\}/);
 assert.match(css,/\.doc-pending-row\{[^}]*width:100%;max-width:none;[^}]*box-sizing:border-box/);
 assert.match(css,/\.doc-pending-status\{[^}]*justify-self:end/);
});

test('anamnese preenchida é aguardando assinatura em toda lista',async()=>{
 const lib=await readFile(new URL('../public/documents-lib.js',import.meta.url),'utf8');
 assert.match(lib,/documentDisplayStatusLabel=data=>data\?\.category==='anamnesis'&&\['filled','reviewed'\]\.includes\(data\.status\)\?'Aguardando assinatura'/);
 assert.match(ui,/docStatusChip=row=>[\s\S]*?D\.documentDisplayStatusLabel\(row\.data\)/);
 // Só enviada para preencher não vira aguardando assinatura no ciclo.
 assert.match(lib,/status==='awaiting-fill'\?'awaiting-fill':anamnesisBase\.state/);
 assert.match(ui,/'awaiting-fill':'Aguardando preenchimento'/);
});
