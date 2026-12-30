import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildContractDocument,defaultDocumentTemplates,isDuplicateContractTitle,refreshLegacyContract} from '../lib/patient-chart-documents.js';
const texto='Preenchimento com ácido hialurônico na região de malar, olheiras, bigode chinês e marionete + Botox terço superior';
test('título igual aos serviços é duplicado; título diferente fica',()=>{
 assert.equal(isDuplicateContractTitle({contractTitle:texto,contractedItems:texto+' (1 un.)'}),true);
 assert.equal(isDuplicateContractTitle({contractTitle:'Clube do Botox',contractedItems:'Botox terço superior (3 sessões)'}),false);
});
test('contrato novo não repete o texto e não perde o dado',()=>{
 const template=defaultDocumentTemplates().find(row=>row.id==='tpl-contract');
 const doc=buildContractDocument({patient:{name:'Paciente Teste'},clinic:{professionalName:'Dra. Geane Lelis'},contract:{title:texto,contractedOn:'2026-12-30',amount:1000,items:[{name:texto,quantity:1,unit:'un.',unitPrice:1000}]},template,today:'2026-12-30'});
 assert.doesNotMatch(doc.body,/Modalidade e título:/);
 assert.equal(doc.body.split(texto).length-1,1,'texto uma vez só no contrato');
 assert.equal(doc.fields.contractTitle,texto,'dado guardado, só não exibido duplicado');
 assert.match(doc.fields.contractedItems,/Preenchimento/);
});
test('contrato já gerado: conferir remove a linha duplicada, mantém serviços',()=>{
 const doc=refreshLegacyContract({category:'contract',fields:{contractTitle:texto,contractedItems:texto},body:'QUADRO-RESUMO DA CONTRATAÇÃO\nModalidade e título: '+texto+'\nProcedimentos efetivamente contratados:\n'+texto});
 assert.doesNotMatch(doc.body,/Modalidade e título:/);
 assert.equal(doc.fields.contractTitle,texto);
});
test('tela Editar rascunho esconde Contratação duplicada, mantém Serviços',async()=>{
 const ui=await readFile(new URL('../public/patient-chart-documents-ui.js',import.meta.url),'utf8');
 assert.match(ui,/key==='contractTitle'&&D\.isDuplicateContractTitle/);
 assert.match(ui,/'contractedItems'/);
});
test('mensagem da anamnese é da secretária, sem diminutivo',async()=>{
 const ui=await readFile(new URL('../public/patient-chart-documents-ui.js',import.meta.url),'utf8');
 assert.match(ui,/Aqui é da clínica da Dra\. Geane 💛/);
 assert.match(ui,/É rápido e ajuda a Dra\. a cuidar de você do jeito certo:/);
 assert.match(ui,/Seu código é '\+code\+'\./);
 assert.doesNotMatch(ui,/Aqui é a Dra\. Geane|rapidinho|jeitinho|pra mim neste link/);
});
