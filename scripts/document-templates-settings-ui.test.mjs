// Configurações → Documentos (§05, Geane 11/12/2026): lista os modelos da
// clínica, com criar/editar/duplicar/arquivar e o construtor de anamnese
// (alternativas ou campo para escrever, obrigatória/opcional, condicional).
// A aba Documentos da paciente lê os MESMOS registros, pelas mesmas ações
// (document-templates / document-template-save) — sem duplicidade.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
const scripts=Object.fromEntries(await Promise.all(['documents-lib','settings-ui'].map(async name=>[name,await readFile('public/'+name+'.js','utf8')])));
const esc=value=>String(value??'').replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),settle=()=>new Promise(resolve=>setTimeout(resolve,0));
function browser(t){const dom=new JSDOM('<!doctype html><body><aside class="sidebar"><nav></nav></aside><h1 id="page-title"></h1><p id="page-subtitle"></p><span id="breadcrumb"></span><button id="new-record"></button><button id="export"></button><div id="records-section"></div><div id="editor"></div></body>',{url:'http://127.0.0.1/',runScripts:'outside-only'}),w=dom.window;w.structuredClone=structuredClone;w.confirm=()=>true;w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 t.after(()=>w.close());return {w,d:w.document};}
async function setup(t){
 const {w,d}=browser(t);
 for(const name of ['documents-lib','settings-ui'])w.eval(scripts[name]);
 // Como a leitura de produção: modelos padrão sem edição têm versão 0.
 let templates=w.GeaneDocumentsLib.defaultDocumentTemplates().map(row=>({...row,version:0,standard:true}));
 const apiCalls=[];
 const B={
  esc,api:async(action,body)=>{apiCalls.push({action,body:body?structuredClone(body):undefined});
   if(action==='clinic-settings')return {items:[],notice:'',pricingBasis:{},pricingBasisVersion:0};
   if(action==='payment-settings')return {version:1,settings:{banks:[],methods:[]}};
   if(action==='document-templates')return {templates:structuredClone(templates)};
   if(action==='document-template-save'){
    const data=w.GeaneDocumentsLib.validateDocumentTemplate(body.data);
    const id=body.id||w.crypto.randomUUID(),version=(body.version||0)+1;
    const idx=templates.findIndex(row=>row.id===id),row={...data,id,version,standard:templates[idx]?.standard??false};
    if(idx>=0)templates[idx]=row;else templates.push(row);
    return {result:{id,version},templates:structuredClone(templates)};
   }
   throw Error('ação inesperada '+action);},
  canWrite:()=>true,toast:()=>{},icon:()=>'',state:()=>({session:{permissions:{manage:true}}}),
 };
 const ui=w.GeaneSettingsUI.install(B);
 ui.render('settings');await settle();await settle();
 const openDocuments=async()=>{d.querySelector('[data-settings-tab="documents"]').click();await settle();await settle();};
 return {w,d,ui,apiCalls,templates:()=>templates,openDocuments};
}
const change=(d,control)=>control.dispatchEvent(new d.defaultView.Event('change',{bubbles:true}));
const submit=(d,form)=>form.dispatchEvent(new d.defaultView.Event('submit',{bubbles:true,cancelable:true}));

test('a aba Documentos lista os 28 modelos harmonizados, com as 4 anamneses/avaliações e o resumo de perguntas',async t=>{
 const {d,openDocuments}=await setup(t);await openDocuments();
 assert.match(d.body.textContent,/Modelos de documentos/);
 assert.match(d.body.textContent,/28 modelos/);
 for(const name of ['Ficha de anamnese (geral)','Ficha de tricologia (capilar)','Avaliação corporal','Avaliação da pele'])assert.ok(d.body.textContent.includes(name),name);
 assert.match(d.body.textContent,/63 perguntas · 1 de alternativas · 18 para escrever/);
 assert.match(d.body.textContent,/38 perguntas · 11 de alternativas · 16 para escrever/);
 assert.match(d.body.textContent,/30 perguntas · 7 de alternativas · 1 para escrever/);
 assert.match(d.body.textContent,/Contrato de prestação de serviços estéticos/);
});

test('o filtro por categoria mostra só as anamneses e a busca acha por nome',async t=>{
 const {d,openDocuments}=await setup(t);await openDocuments();
 const category=d.querySelector('#settings-templates-category');category.value='anamnesis';change(d,category);await settle();
 assert.equal(d.querySelectorAll('[data-settings-template-edit]').length,4);
 assert.doesNotMatch(d.body.textContent,/Contrato de prestação de serviços estéticos/);
 category.value='';change(d,category);await settle();
 const search=d.querySelector('#settings-templates-search');search.value='capilar';search.dispatchEvent(new d.defaultView.Event('input',{bubbles:true}));await settle();
 assert.equal(d.querySelectorAll('[data-settings-template-edit]').length,1);
 assert.match(d.body.textContent,/Ficha de tricologia/);
});

test('criar anamnese nova com pergunta de alternativas e pergunta de texto livre salva pelo mesmo registro',async t=>{
 const {d,openDocuments,apiCalls,templates}=await setup(t);await openDocuments();
 d.querySelector('[data-settings-template-new]').click();await settle();
 const form=d.querySelector('#settings-template-form');assert(form);
 form.elements.name.value='Anamnese teste';
 form.elements.category.value='anamnesis';change(d,form.elements.category);await settle();
 assert.equal(form.querySelector('[data-template-questions]').hidden,false);
 // Trocar a categoria para anamnese já semeia uma pergunta em branco.
 assert.equal(form.querySelectorAll('[data-template-question]').length,1);
 form.elements['q-text-0'].value='Como você descreve sua pele hoje?';
 form.elements['q-type-0'].value='choice';change(d,form.elements['q-type-0']);await settle();
 form.elements['q-options-0'].value='Normal, Oleosa, Seca, Sensível';
 form.elements['q-required-0'].checked=true;
 form.querySelector('[data-template-add-question]').click();await settle();
 form.elements['q-text-1'].value='Descreva o que mais te incomoda.';
 form.elements['q-type-1'].value='open';change(d,form.elements['q-type-1']);await settle();
 submit(d,form);await settle();await settle();
 const save=apiCalls.find(call=>call.action==='document-template-save');assert(save);
 assert.equal(save.body.data.category,'anamnesis');
 assert.equal(save.body.data.questions.length,2);
 assert.equal(save.body.data.questions[0].type,'choice');
 assert.deepEqual(save.body.data.questions[0].options,['Normal','Oleosa','Seca','Sensível']);
 assert.equal(save.body.data.questions[0].required,true);
 assert.equal(save.body.data.questions[1].type,'open');
 assert.match(d.body.textContent,/Anamnese teste/);
 assert.match(d.body.textContent,/29 modelos/);
 assert.equal(templates().length,29);
});

test('editar a anamnese geral mostra as 63 perguntas e salva nova versão sem mudar os documentos emitidos',async t=>{
 const {d,openDocuments,apiCalls}=await setup(t);await openDocuments();
 d.querySelector('[data-settings-template-edit="tpl-anamnesis-geral"]').click();await settle();
 const form=d.querySelector('#settings-template-form');assert(form);
 assert.equal(form.querySelectorAll('[data-template-question]').length,63);
 assert.equal(form.elements['q-text-0'].value,'Queixa principal — o que mais incomoda você hoje?');
 assert.equal(form.elements['q-type-1'].value,'yes-no');
 form.elements['q-text-0'].value='Queixa principal — o que mais te incomoda hoje?';
 submit(d,form);await settle();await settle();
 const save=apiCalls.find(call=>call.action==='document-template-save');assert(save);
 assert.equal(save.body.id,'tpl-anamnesis-geral');
 assert.equal(save.body.version,0);
 assert.equal(save.body.data.questions[0].text,'Queixa principal — o que mais te incomoda hoje?');
 assert.equal(save.body.data.questions.length,63);
});

test('duplicar a ficha de tricologia cria uma cópia com as perguntas e id novo',async t=>{
 const {d,openDocuments,apiCalls,templates}=await setup(t);await openDocuments();
 d.querySelector('[data-settings-template-duplicate="tpl-anamnesis-capilar"]').click();await settle();
 const form=d.querySelector('#settings-template-form');assert(form);
 assert.equal(form.elements.name.value,'Ficha de tricologia (capilar) (cópia)');
 assert.equal(form.querySelectorAll('[data-template-question]').length,38);
 assert.equal(form.elements['q-text-0'].value,'Queda acentuada');
 submit(d,form);await settle();await settle();
 const save=apiCalls.find(call=>call.action==='document-template-save');assert(save);
 assert.notEqual(save.body.id,'tpl-anamnesis-capilar');
 assert.equal(save.body.data.questions.length,38);
 assert.equal(save.body.data.questions[10].dependsOn.questionId,'q10');
 assert.equal(templates().length,29);
});

test('arquivar um modelo salva active=false e o cartão some da lista sem mostrar inativos',async t=>{
 const {d,openDocuments,apiCalls}=await setup(t);await openDocuments();
 d.querySelector('[data-settings-template-toggle="tpl-pre-guidance-botox"]').click();await settle();
 d.querySelector('[data-confirm-ok]').click();await settle();await settle();
 const save=apiCalls.find(call=>call.action==='document-template-save');assert(save);
 assert.equal(save.body.id,'tpl-pre-guidance-botox');
 assert.equal(save.body.data.active,false);
 assert.equal(d.querySelector('[data-settings-template-edit="tpl-pre-guidance-botox"]'),null);
 assert.equal(d.querySelectorAll('[data-settings-template-edit]').length,27);
});

test('pergunta condicional: selecionar a pergunta anterior não volta para Sempre mostrar (Geane 17/12/2026)',async t=>{
 const {d,openDocuments,apiCalls}=await setup(t);await openDocuments();
 d.querySelector('[data-settings-template-new]').click();await settle();
 const form=d.querySelector('#settings-template-form');
 form.elements.name.value='Anamnese condicional teste';
 form.elements.category.value='anamnesis';change(d,form.elements.category);await settle();
 form.elements['q-text-0'].value='Já fez procedimento estético?';
 form.elements['q-type-0'].value='yes-no';change(d,form.elements['q-type-0']);await settle();
 form.querySelector('[data-template-add-question]').click();await settle();
 form.elements['q-text-1'].value='Qual procedimento já fez?';
 const select=form.elements['q-if-1'];
 // Só perguntas anteriores: "Sempre mostrar" + a pergunta 1 numerada.
 assert.equal(select.options.length,2);
 assert.match(select.options[1].textContent,/^1\. Já fez procedimento/);
 select.value=select.options[1].value;change(d,select);await settle();
 // Antes da correção, redesenhava com dependsOn nulo e voltava a "".
 assert.notEqual(form.elements['q-if-1'].value,'');
 assert.equal(form.elements['q-if-value-1'].value,'Sim');
 form.elements['q-if-value-1'].value='Não';change(d,form.elements['q-if-value-1']);await settle();
 assert.equal(form.elements['q-if-value-1'].value,'Não');
 submit(d,form);await settle();await settle();
 const save=apiCalls.find(call=>call.action==='document-template-save');assert(save);
 assert.equal(save.body.data.questions[1].dependsOn.value,'Não');
 assert.equal(save.body.data.questions[1].dependsOn.questionId,save.body.data.questions[0].id);
});
