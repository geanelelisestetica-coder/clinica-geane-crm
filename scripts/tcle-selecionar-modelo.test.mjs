import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
const src=await readFile('public/patient-chart-documents-ui.js','utf8');
test('novo documento: trocar modelo TCLE não volta para o primeiro (bioestimulador)',()=>{
 assert.match(src,/templateId\.addEventListener\('change',\(\)=>\{const selected=/);
 assert.doesNotMatch(src,/templateId\.addEventListener\('change',\(\)=>\{form\.elements\.title\.value='';refreshTemplates/);
 assert.match(src,/if\(rows\.some\(template=>template\.id===previous\)\)form\.elements\.templateId\.value=previous/);
 assert.match(src,/consentModal\(chosen\)/);
});
