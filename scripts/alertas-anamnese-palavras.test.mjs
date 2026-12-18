import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
const css=await readFile('public/estetikhub.css','utf8');
// 17/12/2026: "Medicamentos", "Intercorrências" e "Anticoncepcional"
// quebravam no meio no cartão Alertas da anamnese (4 colunas estreitas
// + overflow-wrap:anywhere). Agora 2 colunas, 4 só com cartão largo.
test('alertas da anamnese: palavra não corta no meio',()=>{
 assert.match(css,/\.ficha-card\{container-type:inline-size\}/);
 assert.match(css,/\.ficha-alert-grid\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(css,/@container \(min-width:760px\)\{[^}]*\.ficha-alert-grid\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/s);
 assert.match(css,/\.ficha-alert-col>strong\{[^}]*overflow-wrap:break-word;word-break:normal;hyphens:none\}/);
 assert.doesNotMatch(css,/\.ficha-alert-col>strong\{[^}]*overflow-wrap:anywhere/);
});
