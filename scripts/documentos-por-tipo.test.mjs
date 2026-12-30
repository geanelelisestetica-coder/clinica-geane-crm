import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {normalizeProcedureKey,procedureLabel,suggestConsentTerms,annualDocumentCycle,documentPendingItems} from '../lib/patient-chart-documents.js';
const ui=await readFile(new URL('../public/patient-chart-documents-ui.js',import.meta.url),'utf8');
const css=await readFile(new URL('../public/patient-chart.css',import.meta.url),'utf8');

test('documentos por tipo, visão geral simples',()=>{
 assert.match(ui,/\['overview','Visão geral'\],\['anamnesis','Anamnese'\],\['contracts','Autorização de imagem e contratos'\],\['terms','Termos'\],\['post','Recomendações pós-procedimento'\]/);
 assert.match(ui,/Falta gerar/); assert.match(ui,/Falta assinar/);
 assert.match(ui,/Gerar novo documento/); assert.match(ui,/Todas as fichas de anamnese/);
 assert.doesNotMatch(ui,/Um contrato novo a cada serviço contratado/);
 assert.match(ui,/Gerar termo — escolher qual/); assert.doesNotMatch(ui,/Termo vale por 1 ano depois de assinado/);
 assert.match(ui,/Gerar recomendação — escolher modelo/);
 assert.match(css,/\.doc-overview-grid\{[^}]*width:100%;max-width:none/);
});

test('preenchimento liga com o termo, sem filler na tela',()=>{
 assert.equal(normalizeProcedureKey('preenchimento'),'filler');
 assert.equal(normalizeProcedureKey('Filler'),'filler');
 assert.equal(procedureLabel('filler'),'Preenchimento');
 const templates=[{id:'tpl-consent-filler',name:'TCLE — Preenchimento',category:'consent',procedureKeys:['filler'],active:true}];
 assert.equal(suggestConsentTerms({contractedProcedureKeys:['preenchimento'],templates,documents:[],today:'2026-12-30'}).length,1);
 assert.equal(suggestConsentTerms({contractedProcedureKeys:['filler'],templates:[{...templates[0],procedureKeys:['preenchimento']}],documents:[],today:'2026-12-30'}).length,1);
 assert.doesNotMatch(ui,/procedimento \$\{esc\(item\.procedureKey\)\}/);
 assert.match(ui,/cleanDocTitle/);
});

test('termo assinado mostra validade de 1 ano',()=>{
 const doc={id:'d1',created_at:'2026-01-10',data:{category:'consent',title:'TCLE — Preenchimento',status:'signed',procedureKeys:['preenchimento'],signatures:[{signedOn:'2026-01-10'}]}};
 const cycle=annualDocumentCycle({documents:[doc],procedureKeys:['filler'],today:'2026-12-30'});
 assert.equal(cycle.consents[0].state,'expiring');
 assert.equal(cycle.consents[0].expiresOn,'2027-01-10');
 const pending=documentPendingItems({documents:[doc],contracts:[{items:[{procedureKey:'preenchimento'}]}],today:'2026-12-30',scope:'chart'});
 assert.ok(pending.some(item=>/Termo vencendo — renovar \(Preenchimento\)/.test(item.label)));
 assert.ok(!pending.some(item=>/filler/.test(item.label)));
});

test('termos só a lista de baixo, sem resumo duplicado em cima',()=>{
 const terms=ui.slice(ui.indexOf('function termsView()'),ui.indexOf('function postView()'));
 assert.match(terms,/docList\(rows\)/);
 assert.match(terms,/Gerar termo — escolher qual/);
 assert.doesNotMatch(terms,/cycle\.consents|fin-list|Sem assinatura/);
 // Outras abas sem a mesma duplicação: pós só lista, contratos só lista.
 const post=ui.slice(ui.indexOf('function postView()'),ui.indexOf('function signedDocumentHTML(row'));
 assert.match(post,/docList\(rows\)/); assert.doesNotMatch(post,/fin-list/);
 assert.match(css,/\.doc-pending-row\{display:grid;grid-template-columns:minmax\(240px,1fr\) auto auto/);
 assert.match(css,/\.doc-pending-actions\{[^}]*max-width:560px/);
});

test('ciclo de documentos em largura total, situação na borda direita',()=>{
 assert.match(css,/\.chart-section:has\(\.doc-cycle-step\)\{width:100%;max-width:none/);
 assert.match(css,/\.doc-cycle-step\{width:100%;max-width:none/);
 assert.match(css,/\.doc-cycle-list\{[^}]*width:100%;max-width:none/);
 assert.match(css,/\.doc-cycle-list li\{display:grid;grid-template-columns:minmax\(0,1fr\) auto auto;[^}]*width:100%/);
 assert.match(css,/\.doc-cycle-status\{justify-self:end;text-align:right/);
 assert.match(ui,/doc-cycle-doc/); assert.match(ui,/doc-cycle-status/);
});
