import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {defaultDocumentTemplates,isManualFieldsTemplate,buildManualFieldsDocument,applyManualFields,validatePatientDocument} from '../lib/patient-chart-documents.js';
import {mutatePatientChart} from '../lib/patient-chart.js';

// Distrato com campos manuais editáveis (Geane, 29/12/2026): o modelo
// dela (Configurações > Documentos) tem ____, {{placeholders}} sem
// fonte e [preencher]/[campo]. Gerar -> conferir inteiro (manuais no
// topo, vazios sem inventar; automáticos da ficha/clínica editáveis)
// -> aprovar -> enviar no WhatsApp -> editar e reenviar nova versão
// (link anterior invalidado) -> assinado imutável no servidor.
// Modelo, paciente e banco fictícios; servidor é o código real
// (mutatePatientChart) sobre banco em memória.
const today=new Date().toISOString().slice(0,10);
const personId='30000000-0000-4000-8000-000000000001';
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));

const distratoTemplate={
 id:'tpl-distrato-teste',name:'Termo de distrato',category:'custom',version:1,active:true,
 description:'Modelo fictício realista para teste.',
 body:[
  'TERMO DE DISTRATO E RESCISÃO',
  '',
  'Paciente: {{name}}',
  'CPF: ____',
  'Data de nascimento: {{birthDate}}',
  'Telefone: ____',
  'E-mail: {{email}}',
  '',
  'Clínica: {{clinicName}}',
  'CNPJ: ____',
  'Profissional: {{professionalName}}',
  '',
  'As partes acordam o distrato da contratação, nos termos abaixo.',
  '',
  'Motivo do distrato: ____',
  'Procedimentos/sessões realizadas: [preencher]',
  'Procedimentos/sessões não realizadas: {{sessoesNaoRealizadas}}',
  'Valor pago: R$ ____',
  'Valor retido/multa: ____',
  'Valor a devolver: ____',
  'Forma de devolução: ____',
  'Prazo de devolução: [campo: prazo]',
  'Data do distrato: ____/____/____',
  '',
  'O valor a devolver será pago na forma e no prazo registrados acima, sem outros valores devidos entre as partes quanto aos serviços cancelados.',
  '',
  'Viçosa/MG, ____ de __________ de ______.',
  '',
  '________________________',
  'Assinatura da paciente',
  '',
  '________________________',
  'Assinatura da profissional',
 ].join('\n'),
 clauses:[],signatureAreas:[{role:'patient',label:'Assinatura da paciente'},{role:'professional',label:'Assinatura da profissional'}],
};
const patient={name:'Paciente Teste',cpf:'123.456.789-01',birthDate:'1990-05-10',phone:'31999990000',email:'teste@exemplo.com'};
const clinic={clinicName:'Clínica Teste LTDA',clinicCnpj:'59.430.636/0001-16',professionalName:'Dra. Geane Teste',professionalRegistration:'CRBM 00000'};

test('detecção: distrato e personalizado viram campos manuais; assinatura e contrato padrão ficam fora',()=>{
 assert.equal(isManualFieldsTemplate(distratoTemplate),true);
 assert.equal(isManualFieldsTemplate({name:'Termo de crédito',category:'custom',body:'Valor do crédito: ____'}),true,'personalizado com ____');
 assert.equal(isManualFieldsTemplate({name:'Termo aditivo',category:'addendum',body:'Nova validade: ____'}),true,'aditivo com ____');
 assert.equal(isManualFieldsTemplate(defaultDocumentTemplates().find(row=>row.id==='tpl-contract')),false,'contrato padrão tem fluxo próprio');
 const consent=defaultDocumentTemplates().find(row=>row.category==='consent');
 assert.equal(isManualFieldsTemplate(consent),false,'TCLE não entra no fluxo manual');

 const doc=buildManualFieldsDocument({template:distratoTemplate,patient,clinic,today});
 const manual=doc.manualFields.filter(field=>field.source==='manual');
 const automatic=doc.manualFields.filter(field=>field.source==='automatico');
 assert.deepEqual(manual.map(field=>field.label),[
  'Motivo do distrato','Procedimentos/sessões realizadas','Procedimentos/sessões não realizadas',
  'Valor pago','Valor retido/multa','Valor a devolver','Forma de devolução','Prazo de devolução','Data do distrato',
 ],'rótulos vêm da linha, na ordem do modelo; data por extenso entra no campo de data');
 assert.deepEqual(automatic.map(field=>field.key),['name','cpf','birthDate','phone','email','clinicName','clinicCnpj','professionalName']);
 for(const field of manual)assert.equal(doc.fields[field.key],'','manual nasce vazio, nunca inventado: '+field.label);
 assert.equal(doc.fields.name,'Paciente Teste');
 assert.equal(doc.fields.cpf,'123.456.789-01','CPF: ____ preenche da ficha pelo rótulo');
 assert.equal(doc.fields.birthDate,'10/05/1990');
 assert.equal(doc.fields.clinicCnpj,'59.430.636/0001-16','CNPJ: ____ preenche da clínica pelo rótulo');
 assert.equal(doc.status,'awaiting-review');
 assert.match(doc.body,/Motivo do distrato: ____/);
 assert.match(doc.body,/Valor pago: R\$ ____/);
 assert.match(doc.body,/Paciente: Paciente Teste/);
 assert.match(doc.body,/________________________\nAssinatura da paciente/,'linha de assinatura preservada, não vira campo');
 assert.equal(doc.missingFields.length,manual.length);
 assert.equal(validatePatientDocument(doc).manualFields.length,doc.manualFields.length,'manualFields sobrevive à validação do servidor');

 // Preencher reflete no corpo; limpar volta para a linha em branco.
 const fields={...doc.fields,manual_valor_a_devolver:'R$ 900,00',manual_data_do_distrato:'29/12/2026'};
 const applied=applyManualFields(doc.body,doc.clauses,doc.manualFields,fields,doc.fields);
 assert.match(applied.body,/Valor a devolver: R\$ 900,00/);
 assert.match(applied.body,/Data do distrato: 29\/12\/2026/);
 assert.doesNotMatch(applied.body,/Viçosa\/MG, ____/,'linha vazia local/data some (30/12 18:29); data/hora vão no bloco Assinaturas'); assert.doesNotMatch(doc.body,/Viçosa\/MG, ____/);
 const cleared=applyManualFields(applied.body,[],doc.manualFields,{...fields,manual_valor_a_devolver:''},fields);
 assert.match(cleared.body,/Valor a devolver: ____/);
});

function fakeDb(entries){
 const db=async(strings,...values)=>{
  const sql=strings.join('?');
  if(sql.includes('patient_chart_requests'))return [];
  if(sql.includes('apply_patient_chart')){
   const payload=JSON.parse(values[1]);
   const existing=entries.find(item=>item.id===payload.id);
   if(existing){existing.data=payload.data;existing.version+=1;}
   else entries.push({id:payload.id,person_id:payload.personId,kind:payload.kind,version:1,archived:false,created_at:today+'T12:00:00Z',data:payload.data});
   return [{result:{id:payload.id,version:existing?existing.version:1}}];
  }
  if(sql.includes("kind='signature-session'"))return entries.filter(item=>item.kind==='signature-session'&&!item.archived);
  if(sql.includes("kind='patient-document'")&&sql.includes('WHERE id=?'))return entries.filter(item=>item.id===values[0]&&item.kind==='patient-document'&&!item.archived);
  if(sql.includes("kind='patient-document'"))return entries.filter(item=>item.kind==='patient-document'&&!item.archived);
  if(sql.includes('FROM geane_sheet.people'))return [{id:personId,merged_into:null}];
  if(sql.includes('patient_chart_entries'))return entries;
  return [];
 };
 db.transaction=async queries=>Promise.all(queries);
 return db;
}

async function setupUi(t,templates){
 const scripts=await Promise.all(['documents-lib','patient-chart-documents-ui'].map(async name=>readFile('public/'+name+'.js','utf8')));
 const dom=new JSDOM('<!doctype html><body><div id="editor"></div><div id="host"></div></body>',{runScripts:'outside-only',url:'https://clinica-geane.vercel.app/'});
 t.after(()=>dom.window.close());
 const w=dom.window,d=w.document;w.structuredClone=structuredClone;
 for(const script of scripts)w.eval(script);
 const esc=value=>String(value??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const editor=d.querySelector('#editor');editor.close=()=>{editor.innerHTML='';};
 const entries=[];const db=fakeDb(entries);const toasts=[];const modalCalls=[];
 const saved=async(action,body)=>mutatePatientChart(db,action,body,{actorName:'Geane (teste)'});
 const ui=w.GeanePatientDocumentsUI.install({
  esc,field:(name,control)=>`<label><span>${name}</span>${control}</label>`,
  input:(name,value='',type='text',attrs='')=>`<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}>`,
  textarea:(name,value='',rows=2)=>`<textarea name="${name}" rows="${rows}">${esc(value)}</textarea>`,
  options:(rows,selected)=>rows.map(([id,label])=>`<option value="${id}" ${id===selected?'selected':''}>${label}</option>`).join(''),
  button:(label,attrs='',primary=false)=>`<button type="button" class="btn ${primary?'primary':'secondary'}" ${attrs}>${label}</button>`,
  section:(title,actions,body)=>`<section><h3>${title}</h3>${actions||''}${body||''}</section>`,
  status:(kind,label)=>`<span>${label}</span>`,cardDetails:'',empty:text=>`<p>${text}</p>`,
  money:value=>'R$ '+Number(value||0).toFixed(2),fmt:value=>value||'',today:()=>today,icon:()=>'',
  modal:(title,html,options)=>{modalCalls.push({title,options});if(editor.dataset.dirty&&!options?.force)return false;editor.innerHTML='<h3>'+title+'</h3>'+html;return true;},
  submit:async(form,action,body)=>{await saved(action,body);},
  saved,
  api:async action=>action==='document-templates'?{templates}:{},
  setTab:()=>{},toast:message=>toasts.push(message),canWrite:()=>true,editor,
  person:()=>({id:personId,name:patient.name,phone:patient.phone}),
  identityData:()=>({cpf:patient.cpf,birthDate:patient.birthDate,intake:{email:patient.email}}),
  entries:kind=>entries.filter(row=>row.kind===kind&&!row.archived),
  entry:id=>entries.find(row=>row.id===id),
  request:(row,kind,data)=>({personId,id:row?.id,version:row?.version||0,kind,data,requestId:crypto.randomUUID()}),
  contractControls:()=>[],financeInstallments:()=>[],
 });
 const host=d.querySelector('#host');
 return {w,d,ui,host,editor,entries,db,toasts,modalCalls,render:()=>{host.innerHTML=ui.render();}};
}

test('clicando: gerar do modelo, conferir inteiro, preencher, aprovar, WhatsApp, editar e reenviar, assinado bloqueia',async t=>{
 const {ui,host,editor,entries,db,modalCalls,render}=await setupUi(t,[distratoTemplate]);
 const docs=()=>entries.filter(row=>row.kind==='patient-document');

 // 1) Gerar a partir do modelo (Documentos > Modelos > Gerar).
 render();await tick();render();
 ui.handleClick(host.querySelector('[data-doc-view="templates"]'));render();
 const generateButton=host.querySelector('[data-doc-template-generate]');
 assert.ok(generateButton,'botão Gerar para esta paciente no modelo de distrato');
 ui.handleClick(generateButton);
 await tick();await tick();
 assert.equal(docs().length,1);
 const v1=docs()[0];
 assert.equal(v1.data.status,'awaiting-review','nasce aguardando conferência, não vai direto para assinar');
 assert.equal(v1.data.manualFieldsDocument,true);
 assert.equal(v1.data.fields.manual_valor_a_devolver,'','manual vazio');
 assert.equal(v1.data.fields.name,'Paciente Teste','automático preenchido');
 assert.match(v1.data.body,/Valor a devolver: ____/);

 // Servidor não deixa enviar/assinar antes de conferir e aprovar.
 await assert.rejects(
  mutatePatientChart(db,'patient-document-remote-link',{personId,documentId:v1.id,documentVersion:v1.version,channel:'whatsapp',contact:patient.phone,requestId:crypto.randomUUID()},{actorName:'Teste'}),
  /Confira o documento inteiro e aprove/);

 // 2) Conferir inteiro: manuais no topo, texto integral editável.
 const form=editor.querySelector('#doc-review-form');
 assert.ok(form,'gerar abre direto a conferência inteira');
 assert.match(editor.textContent,/Conferir distrato inteiro antes de enviar/);
 assert.match(form.elements.body.value,/TERMO DE DISTRATO E RESCISÃO/,'texto integral visível');
 const manualIndex=editor.innerHTML.indexOf('Campos para preencher');
 const automaticIndex=editor.innerHTML.indexOf('Dados da ficha e da clínica');
 const bodyIndex=editor.innerHTML.indexOf('Texto integral do distrato');
 assert.ok(manualIndex>-1&&manualIndex<automaticIndex&&automaticIndex<bodyIndex,'manuais no topo, automáticos depois, texto integral por último');
 assert.equal(form.elements['field-manual_motivo_do_distrato'].value,'');
 assert.equal(form.elements['field-name'].value,'Paciente Teste');
 form.elements['field-manual_motivo_do_distrato'].value='Mudança de cidade, a pedido da paciente.';
 form.elements['field-manual_procedimentos_sessoes_realizadas'].value='Botox terço superior, 1 de 3 sessões.';
 form.elements['field-manual_procedimentos_sessoes_nao_realizadas'].value='2 sessões de botox terço superior.';
 form.elements['field-manual_valor_pago'].value='R$ 2.640,00';
 form.elements['field-manual_valor_retido_multa'].value='R$ 880,00 (sessão realizada)';
 form.elements['field-manual_valor_a_devolver'].value='R$ 1.760,00';
 form.elements['field-manual_forma_de_devolucao'].value='Pix na chave da paciente.';
 form.elements['field-manual_prazo_de_devolucao'].value='Até 30 dias após a assinatura.';
 form.elements['field-manual_data_do_distrato'].value='29/12/2026';
 form.elements['field-email'].value='paciente.teste@exemplo.com';
 await form.onsubmit({preventDefault(){}});
 await tick();
 assert.equal(v1.data.status,'awaiting-signature','aprovado libera para enviar');
 assert.match(v1.data.body,/Motivo do distrato: Mudança de cidade/);
 assert.match(v1.data.body,/Valor a devolver: R\$ 1\.760,00/);
 assert.match(v1.data.body,/Prazo de devolução: Até 30 dias/);
 assert.match(v1.data.body,/E-mail: paciente\.teste@exemplo\.com/,'automático editado reflete no corpo');
 assert.doesNotMatch(v1.data.body,/Viçosa\/MG, ____/,'sem linha vazia local/data no distrato aprovado');
 assert.deepEqual(v1.data.missingFields,[]);
 assert.ok(v1.data.previewApprovedOn);

 // 3) Enviar no WhatsApp da paciente (link 1).
 render();
 const remoteButton=host.querySelector('[data-doc-remote]');
 assert.ok(remoteButton,'botão enviar no WhatsApp no distrato aprovado');
 ui.handleClick(remoteButton);
 await tick();await tick();
 const session1=entries.find(row=>row.kind==='signature-session'&&row.data.purpose==='documents');
 assert.ok(session1,'sessão de assinatura criada');
 assert.ok(session1.data.documentIds.includes(v1.id));
 const wa1=editor.querySelector('[data-doc-cycle-open-wa]');
 assert.match(wa1.getAttribute('href'),/^https:\/\/wa\.me\/5531999990000\?text=/,'WhatsApp direto da paciente');

 // 4) Cliente viu erro antes de assinar: editar e reenviar nova versão.
 render();
 const resendButton=host.querySelector('[data-doc-edit-resend]');
 assert.ok(resendButton,'botão Editar e reenviar no distrato aguardando');
 ui.handleClick(resendButton);
 const resendForm=editor.querySelector('#doc-review-form');
 assert.match(editor.textContent,/Editar e reenviar distrato/);
 assert.equal(resendForm.elements['field-manual_valor_a_devolver'].value,'R$ 1.760,00','manual preservado na nova versão');
 resendForm.elements['field-manual_valor_a_devolver'].value='R$ 1.700,00';
 editor.dataset.dirty='1';
 await resendForm.onsubmit({preventDefault(){}});
 await resendForm.onsubmit({preventDefault(){}}); // clique duplo não duplica
 await tick();await tick();await tick();
 assert.equal(docs().length,2,'nova versão + anterior preservada');
 const old=docs().find(row=>row.id===v1.id);
 const v2=docs().find(row=>row.id!==v1.id);
 assert.equal(old.data.status,'superseded','anterior substituída, sem apagar histórico');
 assert.equal(old.data.supersededByDocumentId,v2.id);
 assert.equal(v2.data.status,'awaiting-signature');
 assert.equal(v2.data.documentVersion,2);
 assert.equal(v2.data.supersedesDocumentId,v1.id);
 assert.match(v2.data.body,/Valor a devolver: R\$ 1\.700,00/);
 assert.match(v2.data.body,/Motivo do distrato: Mudança de cidade/,'demais manuais preservados');
 assert.equal(session1.data.status,'cancelled','link anterior invalidado para o distrato antigo');
 assert.equal(session1.data.remoteLink.status,'cancelled');
 const session2=entries.filter(row=>row.kind==='signature-session'&&row.data.purpose==='documents').at(-1);
 assert.notEqual(session2.id,session1.id,'reenvio gera link novo');
 assert.notEqual(session2.data.remoteLink.token,session1.data.remoteLink.token);
 assert.ok(session2.data.documentIds.includes(v2.id));
 assert.match(editor.textContent,/Enviar documentos no WhatsApp/,'tela trocou direto para o WhatsApp após salvar');
 assert.equal(modalCalls.at(-1).options?.force,true);

 // 5) Assinado é imutável: sem botão, servidor bloqueia editar/reenviar e gravar por cima.
 v2.data={...v2.data,status:'signed',signatures:[{role:'patient',name:patient.name,document:patient.cpf,modality:'estetiksign-remote',signedOn:today,hash:'a'.repeat(64)}]};
 render();
 assert.equal(host.querySelector('[data-doc-edit-resend]'),null,'assinado não mostra Editar e reenviar');
 await assert.rejects(
  mutatePatientChart(db,'patient-document-edit-resend',{personId,documentId:v2.id,documentVersion:v2.version,requestId:crypto.randomUUID(),data:{...v2.data,status:'awaiting-signature',signatures:[]}},{actorName:'Teste'}),
  /já assinado não muda/);
 await assert.rejects(
  mutatePatientChart(db,'patient-chart-save',{personId,id:v2.id,version:v2.version,kind:'patient-document',requestId:crypto.randomUUID(),data:{...v2.data,body:v2.data.body+'\nAlteração escondida.'}},{actorName:'Teste'}),
  /já assinado não muda/);
 await assert.rejects(
  mutatePatientChart(db,'patient-chart-save',{personId,id:v2.id,version:v2.version,kind:'patient-document',requestId:crypto.randomUUID(),data:{...v2.data,manualFieldsDocument:false,manualFields:[],fields:{...v2.data.fields,manual_valor_a_devolver:'R$ 1,00'}}},{actorName:'Teste'}),
  /já assinado não muda/,'remover a marca de campos manuais não fura a trava');
 assert.doesNotMatch(v2.data.body,/Alteração escondida/);
 // Arquivar sem mudar o conteúdo continua possível.
 await mutatePatientChart(db,'patient-chart-save',{personId,id:v2.id,version:v2.version,kind:'patient-document',requestId:crypto.randomUUID(),data:{...v2.data,status:'archived'}},{actorName:'Teste'});
 assert.equal(v2.data.status,'archived');
});

test('clicando: Novo documento com modelo de distrato abre a conferência inteira',async t=>{
 const {w,ui,host,editor,entries,render}=await setupUi(t,[distratoTemplate]);
 render();await tick();render();
 ui.handleClick(host.querySelector('[data-doc-new]'));
 const form=editor.querySelector('#doc-new-form');
 assert.ok(form,'modal Novo documento aberto');
 form.elements.category.value='custom';
 form.elements.category.dispatchEvent(new w.Event('change'));
 assert.equal(form.elements.templateId.value,'tpl-distrato-teste');
 assert.equal(form.elements.title.value,'Termo de distrato');
 await form.onsubmit({preventDefault(){}});
 await tick();await tick();
 const docs=entries.filter(row=>row.kind==='patient-document');
 assert.equal(docs.length,1);
 assert.equal(docs[0].data.status,'awaiting-review');
 assert.ok(editor.querySelector('#doc-review-form'),'conferência inteira aberta após gerar');
 assert.equal(editor.querySelector('#doc-review-form').elements['field-manual_valor_a_devolver'].value,'');
});

// Modelo igual ao da Geane (TERMO DE CANCELAMENTO, lido em produção
// 29/12): 16 campos manuais — 2 linhas "Rótulo:" em branco sem
// sublinhado (serviços cancelados/permanecem), 10 do demonstrativo
// financeiro e 4 da forma/prazo do acerto. Rótulos longos com
// vírgula entram inteiros, nunca cortados no último trecho.
const termoCancelamentoTemplate={
 id:'tpl-termo-cancelamento-teste',name:'TERMO DE CANCELAMENTO',category:'addendum',version:1,active:true,
 body:[
  'TERMO DE CANCELAMENTO E DISTRATO DE PRESTAÇÃO DE SERVIÇOS ESTÉTICOS',
  '',
  'Paciente/Contratante: {{name}}',
  'CPF: {{cpf}}',
  'Clínica/Contratada: {{clinicName}}',
  'CNPJ: {{clinicCnpj}}',
  'Profissional responsável: {{professionalName}}',
  'Registro profissional: {{professionalRegistration}}',
  '',
  '1. Objeto do distrato',
  'Serviços cancelados (descrição, quantidade, valor individual e saldo não realizado):',
  'Serviços que permanecem contratados, se houver:',
  '',
  '2. Demonstrativo financeiro',
  'Valor total contratado: R$ __________',
  'Valor total pago pela paciente: R$ __________',
  'Valor dos serviços efetivamente realizados: R$ __________',
  'Valor dos produtos/insumos utilizados e não recuperáveis: R$ __________',
  'Taxas de operadora/financeira não reembolsáveis: R$ __________',
  'Custos administrativos e de agendamento/reserva (quando previstos contratualmente): R$ __________',
  'Multa/penalidade contratual aplicável, quando aplicável (10% sobre o saldo a devolver): R$ __________',
  'Outros descontos fundamentados: R$ __________',
  'Saldo a reembolsar à paciente, antes de eventual multa: R$ __________',
  'Saldo remanescente devido pela paciente (se houver): R$ __________',
  '',
  '3. Critérios e transparência',
  'O demonstrativo acima considera somente valores comprovados e serviços efetivamente prestados.',
  '',
  '4. Forma e prazo do acerto',
  'forma e prazo de pagamento acordados: __________',
  'Dados para pagamento (chave PIX/banco/agência/conta/titular): __________',
  'Prazo e data prevista: __________',
  'Comprovante e quitação: __________',
  '',
  '5. Quitação e efeitos',
  'Com o pagamento do saldo, as partes dão quitação quanto aos serviços cancelados.',
 ].join('\n'),
 clauses:[],signatureAreas:[{role:'patient',label:'Assinatura da paciente'},{role:'professional',label:'Assinatura da profissional'}],
};
const termoManualLabels=[
 'Serviços cancelados (descrição, quantidade, valor individual e saldo não realizado)',
 'Serviços que permanecem contratados, se houver',
 'Valor total contratado','Valor total pago pela paciente','Valor dos serviços efetivamente realizados',
 'Valor dos produtos/insumos utilizados e não recuperáveis','Taxas de operadora/financeira não reembolsáveis',
 'Custos administrativos e de agendamento/reserva (quando previstos contratualmente)',
 'Multa/penalidade contratual aplicável, quando aplicável (10% sobre o saldo a devolver)',
 'Outros descontos fundamentados','Saldo a reembolsar à paciente, antes de eventual multa',
 'Saldo remanescente devido pela paciente (se houver)',
 'Forma e prazo de pagamento acordados',
 'Dados para pagamento (chave PIX/banco/agência/conta/titular)','Prazo e data prevista','Comprovante e quitação',
];

test('modelo igual ao dela: 16 campos manuais, rótulos completos, linha em branco sem sublinhado vira campo',()=>{
 const doc=buildManualFieldsDocument({template:termoCancelamentoTemplate,patient,clinic,today});
 const manual=doc.manualFields.filter(field=>field.source==='manual');
 assert.equal(manual.length,16,'14 com sublinhado + 2 linhas em branco dedicadas');
 assert.deepEqual(manual.map(field=>field.label),termoManualLabels,'rótulos completos, sem corte na vírgula e com maiúscula inicial');
 assert.deepEqual(doc.manualFields.filter(field=>field.source==='automatico').map(field=>field.key),
  ['name','cpf','clinicName','clinicCnpj','professionalName','professionalRegistration']);
 for(const field of manual)assert.equal(doc.fields[field.key],'','manual vazio: '+field.label);
 assert.match(doc.body,/Serviços cancelados \(descrição, quantidade, valor individual e saldo não realizado\): ____/);
 assert.match(doc.body,/Serviços que permanecem contratados, se houver: ____/);
 assert.equal(validatePatientDocument(doc).manualFields.length,doc.manualFields.length,'sobrevive à validação do servidor');
 const byLabel=Object.fromEntries(manual.map(field=>[field.label,field.key]));
 const fields={...doc.fields,
  [byLabel[termoManualLabels[0]]]:'Clube do Botox, 2 sessões não realizadas, saldo R$ 1.760,00.',
  [byLabel[termoManualLabels[1]]]:'Nenhum.',
  [byLabel[termoManualLabels[10]]]:'1.760,00'};
 const applied=applyManualFields(doc.body,doc.clauses,doc.manualFields,fields,doc.fields);
 assert.match(applied.body,/Serviços cancelados \(descrição, quantidade, valor individual e saldo não realizado\): Clube do Botox, 2 sessões não realizadas, saldo R\$ 1\.760,00\./);
 assert.match(applied.body,/Serviços que permanecem contratados, se houver: Nenhum\./);
 assert.match(applied.body,/Saldo a reembolsar à paciente, antes de eventual multa: R\$ 1\.760,00/);
 const cleared=applyManualFields(applied.body,[],doc.manualFields,{...fields,[byLabel[termoManualLabels[0]]]:''},fields);
 assert.match(cleared.body,/saldo não realizado\): ____/,'limpar volta para a linha em branco');
});

test('clicando: termo de cancelamento abre conferência com os 16 campos e aprova refletindo no corpo',async t=>{
 const {ui,host,editor,entries,render}=await setupUi(t,[termoCancelamentoTemplate]);
 render();await tick();render();
 ui.handleClick(host.querySelector('[data-doc-view="templates"]'));render();
 ui.handleClick(host.querySelector('[data-doc-template-generate]'));
 await tick();await tick();
 const docs=entries.filter(row=>row.kind==='patient-document');
 assert.equal(docs.length,1);
 const form=editor.querySelector('#doc-review-form');
 assert.ok(form,'conferência inteira aberta');
 for(const label of termoManualLabels)assert.ok(editor.textContent.includes(label),'campo dedicado na conferência: '+label);
 const cancelados=form.querySelector('[name^="field-manual_servicos_cancelados"]');
 const permanecem=form.querySelector('[name^="field-manual_servicos_que_permanecem"]');
 assert.ok(cancelados&&permanecem,'os 2 campos sem sublinhado existem como input dedicado');
 assert.equal(cancelados.value,'');
 cancelados.value='Clube do Botox, 2 sessões não realizadas.';
 permanecem.value='Nenhum.';
 await form.onsubmit({preventDefault(){}});
 await tick();
 assert.equal(docs[0].data.status,'awaiting-signature');
 assert.match(docs[0].data.body,/Serviços cancelados \(descrição, quantidade, valor individual e saldo não realizado\): Clube do Botox, 2 sessões não realizadas\./);
 assert.match(docs[0].data.body,/Serviços que permanecem contratados, se houver: Nenhum\./);
});
