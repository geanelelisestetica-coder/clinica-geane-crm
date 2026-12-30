import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const ui=readFileSync(new URL('../public/patient-chart-documents-ui.js',import.meta.url),'utf8');

test('aba Sessões sumiu, assinados ficam na visão geral',()=>{
 assert.doesNotMatch(ui,/\['signatures','Sessões'\]/);
 assert.doesNotMatch(ui,/function signaturesView\(\)/);
 assert.doesNotMatch(ui,/Sessões de assinatura|Abrir sessão/);
 const overview=ui.slice(ui.indexOf('function overviewView()'),ui.indexOf('function anamnesisView()'));
 assert.match(overview,/Falta gerar/); assert.match(overview,/Falta assinar/);
 assert.match(overview,/signedDocumentsSection\(\)/);
});

test('só assinado completo, com Ver PDF Imprimir e evidências',()=>{
 const section=ui.slice(ui.indexOf('function signedDocumentsSection()'),ui.indexOf('function overviewView()'));
 assert.match(section,/Documentos assinados/);
 assert.match(section,/fullySigned/);
 assert.match(ui,/row\.data\.status==='signed'&&!\(row\.data\.signatories\|\|\[\]\)\.filter\(signatory=>signatory\.role!=='witness'\)\.some\(signatory=>signatory\.status!=='signed'\)/);
 assert.match(section,/Ver PDF/); assert.match(section,/data-doc-pdf/);
 assert.match(section,/Imprimir/); assert.match(section,/Relatório de evidências/);
 assert.match(section,/Verificar autenticidade/);
 assert.match(ui,/function openDocumentPdf\(row\)/);
 assert.match(ui,/findDoc\('pdf'\)/);
 // guia nova sem inline: CSS externo, clique ligado pelo opener
 assert.match(ui,/link rel="stylesheet" href="\/patient-chart\.css"/);
 assert.match(ui,/addEventListener\('click',\(\)=>win\.print\(\)\)/);
});
