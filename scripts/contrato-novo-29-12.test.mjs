import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {defaultDocumentTemplates,refreshLegacyContract,buildContractDocument} from '../lib/patient-chart-documents.js';
import {mutatePatientChart} from '../lib/patient-chart.js';
import {readDocumentTemplates} from '../lib/document-templates-repository.js';

// Contrato consolidado (Geane, 29/12/2026): gerar → conferir o contrato
// inteiro → preencher os campos manuais → aprovar → enviar no WhatsApp
// → cliente viu erro: editar e reenviar nova versão (link anterior
// invalidado) → assinado imutável. Paciente e banco fictícios; o
// servidor é o código real (mutatePatientChart) sobre banco em memória.
const today=new Date().toISOString().slice(0,10);
const personId='30000000-0000-4000-8000-000000000001';
const contractTargetId='30000000-0000-4000-8000-000000000777';
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));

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

test('modelo salvo antigo não vence: leitura devolve o contrato consolidado',async()=>{
 const old={name:'Contrato antigo',category:'contract',body:'Contrato velho com multa de 20%.',clauses:[],active:true};
 const db=async()=>[{id:'doc-template-tpl-contract',version:7,data:old}];
 const templates=await readDocumentTemplates(db);
 const contract=templates.find(row=>row.id==='tpl-contract');
 assert.match(contract.body,/QUADRO-RESUMO DA CONTRATAÇÃO/);
 assert.match(contract.body,/multa compensatória de 10%/);
 assert.doesNotMatch(contract.body,/multa de 20%/);
 assert.equal(contract.version,7,'versão da linha salva preservada p/ concorrência');
});

test('clicando: gerar, conferir inteiro, manuais, aprovar, enviar, editar e reenviar, assinado bloqueia',async t=>{
 const scripts=await Promise.all(['documents-lib','patient-chart-documents-ui'].map(async name=>readFile('public/'+name+'.js','utf8')));
 const dom=new JSDOM('<!doctype html><body><div id="editor"></div><div id="host"></div></body>',{runScripts:'outside-only',url:'https://clinica-geane.vercel.app/'});
 t.after(()=>dom.window.close());
 const w=dom.window,d=w.document;w.structuredClone=structuredClone;
 for(const script of scripts)w.eval(script);
 const esc=value=>String(value??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const editor=d.querySelector('#editor');editor.close=()=>{editor.innerHTML='';};
 const entries=[];const db=fakeDb(entries);const toasts=[];const modalCalls=[];
 const saved=async(action,body,text)=>mutatePatientChart(db,action,body,{actorName:'Geane (teste)'});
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
  api:async action=>action==='document-templates'?{templates:defaultDocumentTemplates()}:{},
  setTab:()=>{},toast:message=>toasts.push(message),canWrite:()=>true,editor,
  person:()=>({id:personId,name:'Paciente Teste',phone:'31999990000'}),
  identityData:()=>({cpf:'12345678901',birthDate:'1990-05-10',intake:{email:'teste@exemplo.com'}}),
  entries:kind=>entries.filter(row=>row.kind===kind&&!row.archived),
  entry:id=>entries.find(row=>row.id===id),
  request:(row,kind,data)=>({personId,id:row?.id,version:row?.version||0,kind,data,requestId:crypto.randomUUID()}),
  contractControls:()=>[{targetType:'contract',targetId:contractTargetId,title:'Botox — 3 aplicações',total:2400,purchaseOn:today,items:[{id:'i1',name:'Botox terço superior',quantity:3,unit:'sessões',unitPrice:800,procedureKey:'botox'}]}],
  financeInstallments:()=>[],
 });
 const host=d.querySelector('#host');
 const render=()=>{host.innerHTML=ui.render();};
 const contracts=()=>entries.filter(row=>row.kind==='patient-document'&&row.data.category==='contract');

 // 1) Gerar: contrato único do dia, aguardando conferência, manuais vazios.
 const created=await ui.generateCycleDocuments({quiet:true});
 assert.ok(created>=1);
 assert.equal(contracts().length,1,'1 contrato do dia');
 const v1=contracts()[0];
 assert.equal(v1.data.status,'awaiting-review');
 assert.equal(v1.data.fields.paymentTerms,'','sem fonte = manual vazio, nunca inventado');
 assert.equal(v1.data.fields.specificConditions,'');
 assert.equal(v1.data.fields.total,'','sem fonte de bruto = vazio editável');
 assert.equal(v1.data.fields.discount,'','sem fonte de desconto = vazio editável');
 assert.match(v1.data.fields.finalAmount,/2\.400/);
 assert.match(v1.data.body,/Botox terço superior \(3 sessões\) — R\$\s2\.400,00/);
 assert.doesNotMatch(v1.data.body.split('CLÁUSULA')[0],/Forma e condições de pagamento:|_{3,}/,'manual vazio some do quadro, sem linha ____');
 assert.match(v1.data.body,/multa compensatória de 10% \(dez por cento\), exclusivamente sobre o saldo a devolver/);
 assert.match(v1.data.body,/prazo mínimo legal de 20 anos/);
 assert.doesNotMatch(v1.data.body,/optou por contratar apenas parte|multa de 20%/);
 assert.ok(v1.data.missingFields.includes('paymentTerms'));

 // Gerar de novo não duplica (anti-duplicação continua).
 assert.equal(await ui.generateCycleDocuments({quiet:true}),0);
 assert.equal(contracts().length,1);

 // 2) Conferir o contrato inteiro e preencher os manuais.
 render();
 ui.handleClick(host.querySelector('[data-doc-cycle-confer]'));
 const reviewButton=editor.querySelector('[data-doc-review]');
 assert.ok(reviewButton,'botão conferir contrato inteiro');
 ui.handleClick(reviewButton);
 const form=editor.querySelector('#doc-review-form');
 assert.ok(form,'tela de conferência aberta');
 assert.match(editor.textContent,/Conferir contrato inteiro antes de enviar/);
 assert.match(form.elements.body.value,/CLÁUSULA 12ª – DO FORO/,'texto integral visível/editável');
 assert.equal(form.elements['field-paymentTerms'].value,'');
 form.elements['field-paymentTerms'].value='Pix de R$ 1.200,00 hoje e R$ 1.200,00 em 30 dias, direto na clínica.';
 form.elements['field-specificConditions'].value='Liberação da 2ª sessão após a quitação da segunda parte.';
 form.elements['field-total'].value='R$ 2.640,00';
 form.elements['field-discount'].value='R$ 240,00';
 await form.onsubmit({preventDefault(){}});
 await tick();
 assert.equal(v1.data.status,'awaiting-signature','aprovado libera para enviar');
 assert.match(v1.data.body,/Forma e condições de pagamento: Pix de R\$ 1\.200,00 hoje/);
 assert.match(v1.data.body,/Condições específicas da contratação: Liberação da 2ª sessão/);
 assert.match(v1.data.body,/Valor total antes do desconto: R\$ 2\.640,00/);assert.match(v1.data.body,/Desconto: R\$ 240,00/);
 assert.doesNotMatch(v1.data.body.split('CLÁUSULA')[0],/Objetivos do tratamento:|se houver|_{3,}/);
 assert.ok(v1.data.previewApprovedOn);

 // 3) Enviar no WhatsApp da paciente (link 1).
 render();
 ui.handleClick(host.querySelector('[data-doc-cycle-send-wa]'));
 await tick();await tick();
 const session1=entries.find(row=>row.kind==='signature-session'&&row.data.purpose==='documents');
 assert.ok(session1,'sessão de assinatura criada');
 assert.ok(session1.data.documentIds.includes(v1.id));
 const token1=session1.data.remoteLink.token;
 const wa1=editor.querySelector('[data-doc-cycle-open-wa]');
 assert.match(wa1.getAttribute('href'),/^https:\/\/wa\.me\/5531999990000\?text=/);

 // 4) Cliente viu erro antes de assinar: editar e reenviar nova versão.
 render();
 const resendButton=host.querySelector('[data-doc-edit-resend]');
 assert.ok(resendButton,'botão Editar e reenviar no contrato aguardando');
 ui.handleClick(resendButton);
 const resendForm=editor.querySelector('#doc-review-form');
 assert.match(editor.textContent,/Editar e reenviar contrato/);
 resendForm.elements['field-paymentTerms'].value='Cartão de crédito em 3x de R$ 800,00, sem juros.';
 // Formulário "sujo" (ela digitou): salvar não pode pedir para
 // descartar alterações nem deixar o formulário velho aberto.
 editor.dataset.dirty='1';
 await resendForm.onsubmit({preventDefault(){}});
 await resendForm.onsubmit({preventDefault(){}}); // clique duplo não duplica
 await tick();await tick();await tick();
 assert.equal(contracts().length,2,'nova versão + anterior preservada');
 const old=contracts().find(row=>row.id===v1.id);
 const v2=contracts().find(row=>row.id!==v1.id);
 assert.equal(old.data.status,'superseded','anterior substituída, sem apagar histórico');
 assert.equal(old.data.supersededByDocumentId,v2.id);
 assert.ok(old.data.audit.some(row=>row.action==='substituido'));
 assert.equal(v2.data.status,'awaiting-signature');
 assert.equal(v2.data.contractVersion,2);
 assert.equal(v2.data.supersedesDocumentId,v1.id);
 assert.match(v2.data.body,/Forma e condições de pagamento: Cartão de crédito em 3x de R\$ 800,00/);
 assert.ok(!session1.data.documentIds.includes(v1.id),'link anterior não vale mais para o contrato antigo');
 const session2=entries.filter(row=>row.kind==='signature-session'&&row.data.purpose==='documents').at(-1);
 assert.notEqual(session2.id,session1.id,'reenvio gera link novo');
 assert.notEqual(session2.data.remoteLink.token,token1);
 assert.ok(session2.data.documentIds.includes(v2.id));
 assert.match(editor.textContent,/Enviar documentos no WhatsApp/,'tela trocou direto para o WhatsApp após salvar');
 assert.equal(modalCalls.at(-1).options?.force,true,'modal do WhatsApp força a troca, sem confirmar descarte');
 const active=contracts().filter(row=>!['superseded','archived','cancelled'].includes(row.data.status));
 assert.equal(active.length,1,'continua 1 contrato do dia ativo');

 // 5) Reload/persistência: re-render mostra a versão 2 com o manual corrigido.
 render();
 assert.match(host.textContent,/Contrato/);
 assert.equal(entries.find(row=>row.id===v2.id).data.fields.paymentTerms,'Cartão de crédito em 3x de R$ 800,00, sem juros.');

 // 6) Assinado é imutável: sem botão, servidor bloqueia editar/reenviar e gravar por cima.
 v2.data={...v2.data,status:'signed',signatures:[{role:'patient',name:'Paciente Teste',document:'12345678901',modality:'estetiksign-remote',signedOn:today,hash:'a'.repeat(64)}]};
 render();
 assert.equal(host.querySelector('[data-doc-edit-resend]'),null,'assinado não mostra Editar e reenviar');
 await assert.rejects(
  mutatePatientChart(db,'patient-document-edit-resend',{personId,documentId:v2.id,documentVersion:v2.version,requestId:crypto.randomUUID(),data:{...v2.data,status:'awaiting-signature',signatures:[]}},{actorName:'Teste'}),
  /já assinado não muda/);
 await assert.rejects(
  mutatePatientChart(db,'patient-chart-save',{personId,id:v2.id,version:v2.version,kind:'patient-document',requestId:crypto.randomUUID(),data:{...v2.data,body:v2.data.body+'\nAlteração escondida.'}},{actorName:'Teste'}),
  /já assinado não muda/);
 assert.doesNotMatch(v2.data.body,/Alteração escondida/);
});


test('validação 29/12: contrato antigo regenera no texto consolidado, manual vazio, item coerente',()=>{
 const template=defaultDocumentTemplates().find(row=>row.id==='tpl-contract');
 // Contrato gerado antes do texto novo, aguardando assinatura na ficha:
 // corpo/cláusulas antigos e a frase inventada no campo manual.
 const legacy={category:'contract',status:'awaiting-signature',templateId:'tpl-contract',templateVersion:3,
  body:'Contrato antigo\nCLÁUSULA 4ª – Valor e forma de pagamento\nCLÁUSULA 9ª – Riscos',
  clauses:[{title:'Valor e forma de pagamento',text:'...',included:true}],
  fields:{name:'Paciente Teste',contractTitle:'Botox',contractedItems:'Botox (1 sessões) — R$ 1,00',finalAmount:'R$ 360,00',
   paymentMethod:'Pix',specificConditions:'Sem condições específicas além das previstas neste contrato.'},
  missingFields:[]};
 const refreshed=refreshLegacyContract(legacy,template);
 assert.equal(refreshed.fields.specificConditions,'','manual sem fonte = vazio, nunca frase inventada');
 assert.match(refreshed.body,/QUADRO-RESUMO DA CONTRATAÇÃO/);
 assert.match(refreshed.body,/CLÁUSULA 4ª – DOS RESULTADOS E LIMITAÇÕES/);
 assert.match(refreshed.body,/CLÁUSULA 5ª – DO PAGAMENTO E DA LIBERAÇÃO DOS SERVIÇOS/);
 assert.match(refreshed.body,/CLÁUSULA 9ª – DOS REGISTROS CLÍNICOS/);
 assert.doesNotMatch(refreshed.body,/Valor e forma de pagamento|CLÁUSULA 9ª – Riscos/);
 assert.match(refreshed.body,/Forma e condições de pagamento: Pix/,'manual no quadro-resumo');
 assert.doesNotMatch(refreshed.body.split('CLÁUSULA')[0],/Condições específicas|se houver|_{3,}/);
 assert.deepEqual(refreshed.clauses,[]);
 assert.equal(refreshed.templateVersion,6);
 // Já consolidado: não regenera, só limpa a frase inventada se voltar.
 const again=refreshLegacyContract({...refreshed,fields:{...refreshed.fields,specificConditions:'Sem condições específicas além das previstas neste contrato.'}},template);
 assert.equal(again.body,refreshed.body);
 assert.equal(again.fields.specificConditions,'');

 // Item único com preço velho do planejamento (R$ 1) x final R$ 360:
 // o item recebe o total do contrato, sem contradizer o quadro-resumo.
 const single=buildContractDocument({patient:{name:'Paciente Teste'},clinic:{},template,today,
  contract:{title:'Botox',contractedOn:today,finalAmount:360,items:[{id:'i1',name:'Botox',quantity:1,unit:'sessões',unitPrice:1}]}});
 assert.match(single.body,/Botox \(1 sessões\) — R\$\s360,00/);
 assert.doesNotMatch(single.body,/R\$\s1,00/);
 // Vários itens cuja soma não fecha: saem sem valor, final manda.
 const multi=buildContractDocument({patient:{name:'Paciente Teste'},clinic:{},template,today,
  contract:{title:'Combo',contractedOn:today,finalAmount:360,items:[
   {id:'i1',name:'Botox',quantity:1,unit:'sessões',unitPrice:1},
   {id:'i2',name:'Limpeza',quantity:1,unit:'sessões',unitPrice:2}]}});
 assert.doesNotMatch(multi.body,/— R\$\s[12],00/);
 assert.match(multi.body,/Valor final contratado: R\$\s360,00/);
 // Soma fechando: valores por item continuam aparecendo.
 const coherent=buildContractDocument({patient:{name:'Paciente Teste'},clinic:{},template,today,
  contract:{title:'Combo',contractedOn:today,finalAmount:360,items:[
   {id:'i1',name:'Botox',quantity:1,unit:'sessões',unitPrice:200},
   {id:'i2',name:'Limpeza',quantity:1,unit:'sessões',unitPrice:160}]}});
 assert.match(coherent.body,/Botox \(1 sessões\) — R\$\s200,00/);
 assert.match(coherent.body,/Limpeza \(1 sessões\) — R\$\s160,00/);
});
