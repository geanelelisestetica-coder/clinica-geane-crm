import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
await import('../public/documents-lib.js');const D=globalThis.GeaneDocumentsLib;
test('4 mL planejados x 1 atendimento contratado não vira parcial (Duda)',()=>{
 const doc=D.buildContractDocument({patient:{name:'Maria Eduarda'},contract:{title:'Preenchimento',total:1500,items:[{id:'x:1',name:'Preenchimento',quantity:1,unit:'un.'}]},planning:{items:[{id:'1',name:'Preenchimento',quantity:4,unit:'mL'}]},today:'2026-12-17'});
 assert.equal(doc.partial.isPartial,false);assert.equal(doc.partial.clause,null);
});
test('item planejado ausente continua parcial',()=>{
 const doc=D.buildContractDocument({contract:{title:'A',items:[{id:'1',name:'A',quantity:1,unit:'un.'}]},planning:{items:[{id:'1',name:'A',quantity:1,unit:'un.'},{id:'2',name:'B',quantity:1,unit:'un.'}]},today:'2026-12-17'});
 assert.equal(doc.partial.isPartial,true);
});
test('contrato novo não traz cláusula parcial e a conferência edita os campos',()=>{
 const doc=D.buildContractDocument({contract:{title:'A',items:[{id:'1',name:'A',quantity:1,unit:'un.'}]},planning:{items:[{id:'1',name:'A',quantity:1,unit:'un.'},{id:'2',name:'B',quantity:1,unit:'un.'}]},today:'2026-12-29'});
 assert.equal(doc.partial.clause,null);
 const ui=fs.readFileSync(new URL('../public/patient-chart-documents-ui.js',import.meta.url),'utf8');
 assert.match(ui,/Campos do contrato — pode editar/);assert.doesNotMatch(ui,/name="partialIncluded"/);assert.doesNotMatch(ui,/plans\.at\(-1\)/);
});
