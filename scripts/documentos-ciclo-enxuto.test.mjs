import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
await import('../public/documents-lib.js');
const D=globalThis.GeaneDocumentsLib;
const ui=readFileSync(new URL('../public/patient-chart-documents-ui.js',import.meta.url),'utf8');
const rel=readFileSync(new URL('../public/relationship-ui.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/patient-chart.css',import.meta.url),'utf8');
const premium=readFileSync(new URL('../public/premium-ui.js',import.meta.url),'utf8');
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const backend=readFileSync(new URL('../lib/patient-chart.js',import.meta.url),'utf8');

test('parcialmente assinado diz quem falta de verdade',()=>{
 assert.equal(D.documentDisplayStatusLabel({status:'partially-signed',signatories:[{role:'patient',status:'signed'},{role:'professional',status:'pending'}]}),'Aguardando assinatura do profissional');
 assert.equal(D.documentDisplayStatusLabel({status:'partially-signed',signatories:[{role:'patient',status:'pending'},{role:'professional',status:'signed'}]}),'Aguardando assinatura da paciente');
 // lista velha: infere pelas assinaturas
 assert.equal(D.documentDisplayStatusLabel({status:'partially-signed',signatories:[],signatures:[{role:'patient'}]}),'Aguardando assinatura do profissional');
 assert.equal(D.professionalSignaturePending({status:'partially-signed',signatories:[{role:'patient',status:'signed'},{role:'professional',status:'pending'}]}),true);
 assert.equal(D.professionalSignaturePending({status:'partially-signed',signatories:[{role:'patient',status:'pending'},{role:'professional',status:'signed'}]}),false);
});

test('visão geral e ciclo sem textinhos, linha com Reenviar Assinar aqui Abrir',()=>{
 assert.doesNotMatch(ui,/Só o que falta, sem rodeio/);
 assert.doesNotMatch(ui,/O caminho fácil, numa tela só/);
 assert.doesNotMatch(ui,/Procedimento sem termo vigente assinado\. Gere/);
 assert.match(ui,/Reenviar no WhatsApp/);
 assert.match(ui,/Assinar aqui/);
 assert.doesNotMatch(ui,/Preciso assinar/);
 assert.doesNotMatch(rel,/Preciso assinar/);
 assert.doesNotMatch(ui,/'Assinaturas'/);
 assert.doesNotMatch(ui,/\['signatures','Sessões'\]/);
 assert.match(premium,/\['documentos','Documentos','file'\]/);
 assert.match(app,/documentos:relationshipBundle/);
 assert.match(rel,/DOCS='documentos'/);
 assert.match(rel,/patient-chart-documents-pending/);
 assert.match(rel,/Aguardando assinatura do profissional \(\$\{rows\.length\}\)/);
 assert.match(rel,/data-rel-doc-sign/);
 assert.match(backend,/patient-chart-documents-pending/);
 assert.match(backend,/professionalSignaturePending\(row\.data\)/);
 assert.match(css,/\.doc-cycle-row-actions/);
 assert.doesNotMatch(ui,/Assinatura da paciente',signState/);
});
