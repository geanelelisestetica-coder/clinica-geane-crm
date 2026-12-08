import test from 'node:test';import assert from 'node:assert/strict';
import {displayClinicText,displayClinicPayload} from '../lib/display-content.js';
test('hides provenance annotations while keeping the appointment and clinical facts exactly',()=>{const value='Membro do clube da pele\n\n[Dados da planilha — Planilha1, linha 212; ref abc123]\nProcedimento informado: Microagulhamento\nData prevista: 01/11/2026';assert.equal(displayClinicText(value),'Membro do clube da pele\n\nProcedimento informado: Microagulhamento\nData prevista: 01/11/2026');assert.equal(displayClinicText('Importado da planilha atualizada (Planilha1, linha 2)'),'');assert.equal(displayClinicText('Importado da planilha atualizada (Planilha1, linha 2); Produto A, lote 123. Pago R$ 300.'),'Produto A, lote 123. Pago R$ 300.');});
test('presentation preserves identifiers, exact money, drafts and the immutable input',()=>{const value={id:'abc',version:3,data:{personId:'person',net:1518.2675,notes:'Produto A.\n[Dados da planilha — Planilha2, linha 8]\nLote 123',collectionPlan:{payments:[{id:'payment',amount:300}]}},original_cells:['guardado'],source_row:212},before=structuredClone(value),result=displayClinicPayload(value);assert.deepEqual(value,before);assert.equal(result.id,'abc');assert.equal(result.data.net,1518.2675);assert.equal(result.data.notes,'Produto A.\nLote 123');assert.deepEqual(result.data.collectionPlan,value.data.collectionPlan);assert(!Object.hasOwn(result,'original_cells'));assert(!Object.hasOwn(result,'source_row'));});
test('clinical texts without origin references and files selected by the user are untouched',()=>{for(const value of ['Botox em 01/11/2026. Retornar em quatro meses.','Valor R$ 450; pago R$ 300; saldo R$ 150.','Confirmação presencial — não respondeu.'])assert.equal(displayClinicText(value),value);const result=displayClinicPayload({base64:'ZXhjZWw=',sha256:'planilha-id-value',requestId:'source-uuid',data:{title:'Termo de consentimento'}});assert.equal(result.base64,'ZXhjZWw=');assert.equal(result.sha256,'planilha-id-value');});
test('retired origin screens cannot expose documents through their former public endpoints',async()=>{const {default:api}=await import('../api/data.js');for(const action of ['original','original-values','finance-source','finance-original','data-backup']){const result=await api.fetch(new Request('https://clinic.example/api/data?action='+action));assert.equal(result.status,410);assert.deepEqual(await result.json(),{error:'Este recurso foi removido.'});}});
test('M11: a rewrite is logged with the rules that acted, and untouched text logs nothing',()=>{
 const logged=[];const originalInfo=console.info;console.info=(...args)=>{logged.push(args);};
 try{
  assert.equal(displayClinicText('Conforme planilha, retornar em 30 dias.'),'conforme o cadastro, retornar em 30 dias.');
  assert.equal(logged.length,1);
  assert.equal(logged[0][0],'display-content rewrite');
  assert.deepEqual(logged[0][1].rules,['source-to-cadastro']);
  assert.equal(logged[0][1].before,'Conforme planilha, retornar em 30 dias.'.length);
  assert.equal(logged[0][1].after,'conforme o cadastro, retornar em 30 dias.'.length);
  logged.length=0;
  assert.equal(displayClinicText('Importado da planilha. Fez botox em 01/11/2026.'),'Fez botox em 01/11/2026.');
  assert.deepEqual(logged[0][1].rules,['drop-imported-prefix']);
  logged.length=0;
  assert.equal(displayClinicText('Botox em 01/11/2026. Retornar em quatro meses.'),'Botox em 01/11/2026. Retornar em quatro meses.');
  assert.equal(logged.length,0);
  logged.length=0;
  assert.equal(displayClinicText('Paciente importada do arquivo Excel original.'),'Paciente cadastrada do cadastro.');
  assert.ok(logged[0][1].rules.includes('file-to-cadastro'));
  assert.ok(logged[0][1].rules.includes('imported-to-registered'));
  logged.length=0;
  assert.equal(displayClinicText('Veio do arquivo original.'),'Veio do arquivo de dados.');
  assert.deepEqual(logged[0][1].rules,['original-file-to-data-file']);
 }finally{console.info=originalInfo;}
});
