import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

// Anamnese bonita + alertas clínicos (Geane, 14/12/2026): cartões em
// duas colunas, bolinha para marcar (radio/checkbox), progresso no
// rodapé; alergia a picada de abelha → não aplicar hialuronidase;
// vacina recente → o botox pode não pegar bem. Só aviso, sem bloqueio.
const lib=await readFile('public/documents-lib.js','utf8');
const ui=await readFile('public/patient-chart-documents-ui.js','utf8');
const esc=value=>String(value??'').replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',"'":'&#39;'}[c]));
const field=(name,control,help='')=>`<label class="rel-field"><span>${name}</span>${control}${help?`<small>${help}</small>`:''}</label>`;
const settle=()=>new Promise(resolve=>setTimeout(resolve,0));

const template={id:'tpl-anamnesis-geral',version:3,name:'Ficha de anamnese (geral)',category:'anamnesis',body:'Anamnese de {{name}}.',clauses:[],procedureKeys:[],active:true,questions:[
 {id:'queixa-principal',text:'Queixa principal — o que mais incomoda você hoje?',type:'open',required:true},
 {id:'antecedentes-alergicos',text:'Possui antecedentes alérgicos?',type:'yes-no',required:true},
 {id:'alergia-abelha',text:'Tem alergia a picada de abelha?',type:'yes-no',required:false},
 {id:'condicoes-saude',text:'Condições de saúde — marque as que você possui',type:'multi',options:['Diabetes','Hipertensão','Herpes','Asma'],required:false},
 {id:'vacina',text:'Tomou vacina recentemente?',type:'yes-no',required:false},
 {id:'vacina-data',text:'Data da vacina',type:'date',required:false,dependsOn:{questionId:'vacina',value:'Sim'}},
]};

function setup(t){
 const dom=new JSDOM('<!doctype html><body><div id="editor"></div></body>',{runScripts:'outside-only'}),w=dom.window;
 w.structuredClone=structuredClone;w.confirm=()=>true;
 t.after(()=>w.close());
 w.eval(lib);w.eval(ui);
 const editor=w.document.querySelector('#editor'),writes=[];
 const docs=w.GeanePatientDocumentsUI.install({
  esc,field,input:(name,value='',type='text',extra='')=>`<input name="${name}" type="${type}" value="${esc(value)}" ${extra}>`,
  textarea:(name,value='',rows=3)=>`<textarea name="${name}" rows="${rows}">${esc(value)}</textarea>`,
  options:(rows,selected)=>rows.map(([value,label])=>`<option value="${esc(value)}" ${value===selected?'selected':''}>${esc(label)}</option>`).join(''),
  button:(label,attr,primary)=>`<button type="button" class="btn ${primary?'primary':'secondary'}" ${attr}>${label}</button>`,
  section:(title,actions,body)=>`<section><h3>${title}</h3>${actions||''}${body||''}</section>`,
  status:(kind,label)=>`<span>${label}</span>`,cardDetails:(label,body)=>body?`<details><summary>${label}</summary>${body}</details>`:'',
  empty:text=>`<p>${text}</p>`,money:value=>String(value),fmt:value=>value?String(value).slice(0,10).split('-').reverse().join('/'):'',today:()=>'2026-12-14',
  canWrite:()=>true,person:()=>({id:'paciente-ficticia',name:'Maria Fictícia da Silva',phone:''}),identityData:()=>({}),
  entries:()=>[],contractControls:()=>[],financeInstallments:()=>[],
  api:async action=>action==='document-templates'?{templates:[template]}:{},
  modal:(title,html)=>{editor.innerHTML=html;return true;},
  submit:(form,action,body)=>writes.push({action,body}),
  saved:async()=>({result:{id:'x',version:1}}),toast:()=>{},setTab:()=>{},
  request:(row,kind,data)=>({personId:'paciente-ficticia',id:row?.id,version:row?.version||0,kind,data}),
  editor:{close:()=>{editor.innerHTML='';}},
 });
 return {w,d:w.document,docs,editor,writes};
}

test('anamnese em cartões com bolinhas, progresso e alertas clínicos salvos',async t=>{
 const {w,d,docs,writes}=setup(t);
 await docs.openAnamnesisUpdate('');
 const form=d.querySelector('#doc-anamnesis-form');assert(form);
 assert.match(form.textContent,/Maria Fictícia da Silva/);
 assert.equal(form.querySelectorAll('.doc-q').length,7); // 6 perguntas + complementação
 assert.equal(form.querySelectorAll('input[type="radio"][name="q-alergia-abelha"]').length,2);
 assert.equal(form.querySelectorAll('input[type="checkbox"][name="q-condicoes-saude"]').length,4);
 assert.equal(form.querySelector('select[name="q-antecedentes-alergicos"]'),null);
 assert.match(form.querySelector('.doc-progress-text').textContent,/0 de 2 obrigatórias/);
 // Data da vacina só aparece com "Sim".
 assert.equal(form.querySelector('[data-doc-question="vacina-data"]').style.display,'none');
 const mark=(name,value)=>{const input=form.querySelector(`input[name="${name}"][value="${value}"]`);input.checked=true;input.dispatchEvent(new w.Event('change',{bubbles:true}));};
 form.elements['q-queixa-principal'].value='Olhar cansado';
 form.elements['q-queixa-principal'].dispatchEvent(new w.Event('input',{bubbles:true}));
 mark('q-antecedentes-alergicos','Sim');
 mark('q-alergia-abelha','Sim');
 mark('q-condicoes-saude','Herpes');mark('q-condicoes-saude','Asma');
 mark('q-vacina','Sim');
 assert.notEqual(form.querySelector('[data-doc-question="vacina-data"]').style.display,'none');
 form.elements['q-vacina-data'].value='2026-12-10';
 assert.match(form.querySelector('.doc-progress-text').textContent,/2 de 2 obrigatórias/);
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();
 assert.equal(writes.length,1);
 const {body}=writes[0];
 assert.equal(body.kind,'patient-document');assert.equal(body.data.category,'anamnesis');
 const answer=id=>body.data.responses.find(row=>row.questionId===id)?.answer;
 assert.equal(answer('alergia-abelha'),'Sim');
 assert.deepEqual([...answer('condicoes-saude')],['Herpes','Asma']);
 assert.equal(answer('vacina-data'),'2026-12-10');
 assert.deepEqual([...body.data.alerts.clinical].map(alert=>alert.label),[
  'Alergia a picada de abelha/vespa — NÃO aplicar hialuronidase sem avaliação/teste',
  'Vacina recente em 10/12/2026 — o botox pode não pegar bem; preenchimento: risco de reação inflamatória tardia',
  'Herpes labial recorrente — considerar profilaxia antiviral antes de lábio, microagulhamento ou peeling perioral',
 ]);
});

test('alertas derivados também de respostas antigas, sem bloquear',async t=>{
 const {w}=setup(t);
 const D=w.GeaneDocumentsLib;
 assert.deepEqual([...D.clinicalAlertsFromResponses([
  {questionId:'alergias-outras',question:'Outras alergias — quais?',answer:'picada de abelha'},
 ])].map(alert=>alert.kind),['bee-allergy']);
 assert.deepEqual([...D.clinicalAlertsFromResponses([
  {questionId:'vacina',question:'Tomou vacina recentemente?',answer:'Sim'},
 ])].map(alert=>alert.label),['Vacina recente — o botox pode não pegar bem; preenchimento: risco de reação inflamatória tardia']);
 assert.deepEqual([...D.clinicalAlertsFromResponses([
  {questionId:'alergia-abelha',question:'Tem alergia a picada de abelha?',answer:'Não'},
  {questionId:'vacina',question:'Tomou vacina recentemente?',answer:'Não'},
 ])],[]);
});

test('modelo geral padrão traz as perguntas de abelha e data da vacina',async t=>{
 const {w}=setup(t);
 const geral=w.GeaneDocumentsLib.defaultDocumentTemplates().find(row=>row.id==='tpl-anamnesis-geral');
 const ids=geral.questions.map(question=>question.id);
 assert.ok(ids.includes('alergia-abelha'));
 assert.ok(ids.includes('vacina-data'));
 assert.equal(geral.questions.find(question=>question.id==='vacina-data').dependsOn.questionId,'vacina');
});

test('pergunta condicional obrigatória escondida não trava o salvar',async t=>{
 // Bug 14/12/2026: "Não tá salvando a anamnese" com 5 de 5 respondidas.
 // Campo escondido com required bloqueava o envio no navegador sem
 // nenhum aviso; agora ele nasce desabilitado e a validação ignora.
 const conditional={...template,questions:[...template.questions,
  {id:'alergia-qual',text:'Qual alergia?',type:'open',required:true,dependsOn:{questionId:'antecedentes-alergicos',value:'Sim'}}]};
 const dom=new JSDOM('<!doctype html><body><div id="editor"></div></body>',{runScripts:'outside-only'}),w=dom.window;
 w.structuredClone=structuredClone;w.confirm=()=>true;t.after(()=>w.close());
 w.eval(lib);w.eval(ui);
 const editor=w.document.querySelector('#editor'),writes=[],toasts=[];
 const docs=w.GeanePatientDocumentsUI.install({
  esc,field,input:(name,value='',type='text',extra='')=>`<input name="${name}" type="${type}" value="${esc(value)}" ${extra}>`,
  textarea:(name,value='',rows=3)=>`<textarea name="${name}" rows="${rows}">${esc(value)}</textarea>`,
  options:(rows,selected)=>rows.map(([value,label])=>`<option value="${esc(value)}" ${value===selected?'selected':''}>${esc(label)}</option>`).join(''),
  button:(label,attr,primary)=>`<button type="button" class="btn ${primary?'primary':'secondary'}" ${attr}>${label}</button>`,
  section:(title,actions,body)=>`<section><h3>${title}</h3>${actions||''}${body||''}</section>`,
  status:(kind,label)=>`<span>${label}</span>`,cardDetails:(label,body)=>body?`<details><summary>${label}</summary>${body}</details>`:'',
  empty:text=>`<p>${text}</p>`,money:value=>String(value),fmt:value=>value,today:()=>'2026-12-14',
  canWrite:()=>true,person:()=>({id:'paciente-ficticia',name:'Maria Fictícia',phone:''}),identityData:()=>({}),
  entries:()=>[],contractControls:()=>[],financeInstallments:()=>[],
  api:async action=>action==='document-templates'?{templates:[conditional]}:{},
  modal:(title,html)=>{editor.innerHTML=html;return true;},
  submit:(form,action,body)=>writes.push({action,body}),
  saved:async()=>({result:{id:'x',version:1}}),toast:message=>toasts.push(message),setTab:()=>{},
  request:(row,kind,data)=>({personId:'paciente-ficticia',id:row?.id,version:row?.version||0,kind,data}),
  editor:{close:()=>{editor.innerHTML='';}},
 });
 await docs.openAnamnesisUpdate('');
 const form=w.document.querySelector('#doc-anamnesis-form');
 const mark=(name,value)=>{const input=form.querySelector(`input[name="${name}"][value="${value}"]`);input.checked=true;input.dispatchEvent(new w.Event('change',{bubbles:true}));};
 form.elements['q-queixa-principal'].value='Olhar cansado';
 mark('q-antecedentes-alergicos','Não'); // esconde a condicional obrigatória
 const hidden=form.querySelector('[data-doc-question="alergia-qual"]');
 assert.equal(hidden.style.display,'none');
 assert.equal(hidden.querySelector('textarea').disabled,true);
 assert.equal(form.checkValidity(),true);
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();
 assert.equal(writes.length,1);
 // E obrigatória visível sem resposta avisa, sem salvar.
 form.elements['q-queixa-principal'].value='';
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();
 assert.equal(writes.length,1);
 assert.match(toasts.at(-1),/pergunta obrigatória: Queixa principal/);
 // Validação compartilhada: escondida não exige, visível vazia exige.
 const D=w.GeaneDocumentsLib;
 assert.ok(D.validateAnamnesisResponses(conditional,[
  {questionId:'queixa-principal',answer:'x'},{questionId:'antecedentes-alergicos',answer:'Não'}]));
 assert.throws(()=>D.validateAnamnesisResponses(conditional,[
  {questionId:'queixa-principal',answer:'x'},{questionId:'antecedentes-alergicos',answer:'Sim'}]),/Qual alergia/);
});
