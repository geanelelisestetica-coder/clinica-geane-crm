import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {
 defaultDocumentTemplates, buildImageAuthorizationDocument, markImageTermBody,
 validateSignatureSession,
} from '../lib/patient-chart-documents.js';
import {publicDocumentRoute} from '../lib/patient-chart.js';

const today=new Date().toISOString().slice(0,10);
const patient={name:'Paciente Fictícia',cpf:'12345678901',phone:'31999990000'};
const personId='30000000-0000-4000-8000-000000000001';
const sessionId='30000000-0000-4000-8000-000000000010';
const token='30000000-0000-4000-8000-000000000099';
const docId=n=>'30000000-0000-4000-8000-00000000002'+n;

// Banco fictício: responde às consultas da rota pública e aplica as
// gravações em memória, como o apply_patient_chart faria.
function fakeDb(entries){
 const db=async(strings,...values)=>{
  const sql=strings.join('?');
  if(sql.includes('clinic_catalog'))return [];
  if(sql.includes("kind='signature-session'"))return entries.filter(row=>row.kind==='signature-session'&&row.data.remoteLink?.token===values[0]);
  if(sql.includes("kind='patient-document'")&&sql.includes('ANY'))return entries.filter(row=>row.kind==='patient-document'&&values[1].includes(row.id));
  if(sql.includes("kind='image-authorization'"))return entries.filter(row=>row.kind==='image-authorization'&&row.data.documentId===values[1]);
  if(sql.includes('apply_patient_chart')){
   const payload=JSON.parse(values[1]);
   const row=entries.find(item=>item.id===payload.id);
   if(row){row.data=payload.data;row.version+=1;}
   else entries.push({id:payload.id,person_id:payload.personId,kind:payload.kind,version:1,data:payload.data});
   return [{result:{id:payload.id,version:row?row.version:1}}];
  }
  throw new Error('consulta não simulada: '+sql.slice(0,120));
 };
 return db;
}
const request=body=>new Request('https://clinica-geane.vercel.app/api/data?action=public-documents',{method:'POST',headers:{'content-type':'application/json','user-agent':'teste'},body:JSON.stringify(body)});
function sessionEntry(documentIds,purpose='documents'){
 return {id:sessionId,person_id:personId,kind:'signature-session',version:1,data:{title:'Documentos para assinar',mode:'remote',status:'open',purpose,documentIds,signatory:{name:patient.name,document:patient.cpf,role:'patient'},remoteLink:{token,code:'123456',expiresOn:'2999-12-31',channel:'whatsapp',contact:patient.phone,status:'active',createdOn:today},events:[]}};
}
const signatureData='data:image/png;base64,'+'A'.repeat(200);
const selfieData='data:image/jpeg;base64,'+'S'.repeat(3000);

test('sessão remota guarda a finalidade e o termo reassinala destinos',()=>{
 const session=validateSignatureSession({title:'Anamnese pelo WhatsApp',mode:'remote',purpose:'anamnesis',documentIds:[docId(1)],signatory:{name:patient.name}});
 assert.equal(session.purpose,'anamnesis');
 const template=defaultDocumentTemplates().find(row=>row.id==='tpl-image-authorization');
 const doc=buildImageAuthorizationDocument({patient,clinic:{name:'Clínica Fictícia'},template,purposes:{social:'granted'},term:'2',today});
 assert.match(doc.body,/Instagram da clínica.*\(X\) Sim \( \) Não/);
 const remarked=markImageTermBody(doc.body,{social:'pending',website:'granted'},'2');
 assert.match(remarked,/Instagram da clínica.*\( \) Sim \( \) Não/);
 assert.match(remarked,/Site da clínica.*\(X\) Sim \( \) Não/);
 assert.equal((remarked.match(/Prazo assinalado/g)||[]).length,0);
});

test('página pública: abrir o link mostra os documentos, código errado não assina, código certo assina tudo',async()=>{
 const template=defaultDocumentTemplates().find(row=>row.id==='tpl-image-authorization');
 const imageDoc=buildImageAuthorizationDocument({patient,clinic:{name:'Clínica Fictícia'},template,purposes:{},term:'until-revoked',today});
 const consent={category:'consent',title:'Termo de consentimento — toxina',status:'awaiting-signature',procedureKeys:['botox'],body:'Texto do TCLE fictício.',clauses:[],signatories:[{role:'patient',name:patient.name,document:patient.cpf,status:'pending'},{role:'professional',name:'Dra. Geane Lelis',document:'CRBM',status:'pending'}],signatures:[],versionHistory:[],audit:[]};
 const entries=[
  sessionEntry([docId(1),docId(2)]),
  {id:docId(1),person_id:personId,kind:'patient-document',version:1,data:consent},
  {id:docId(2),person_id:personId,kind:'patient-document',version:1,data:imageDoc},
  {id:docId(3),person_id:personId,kind:'image-authorization',version:1,data:{purposes:{},term:'until-revoked',status:'pending',documentId:docId(2),audit:[]}},
 ];
 const db=fakeDb(entries);
 const opened=await publicDocumentRoute(db,'public-documents',request({token}));
 assert.equal(opened.patientName,patient.name);
 assert.equal(opened.documents.length,2);
 assert.ok(opened.documents[1].imagePurposes.length>=5);
 await assert.rejects(
  publicDocumentRoute(db,'public-documents-sign',request({token,code:'000000',name:patient.name,document:patient.cpf,signatureData,selfieData,acceptedIds:[docId(1),docId(2)]})),
  /Código incorreto/);
 assert.equal(entries[1].data.status,'awaiting-signature');
 const result=await publicDocumentRoute(db,'public-documents-sign',request({token,code:'123456',name:patient.name,document:patient.cpf,signatureData,selfieData,acceptedIds:[docId(1),docId(2)],imagePurposes:{clinical:'refused',social:'granted',website:'refused','before-after':'refused',advertising:'refused',classes:'refused',scientific:'refused'}}));
 assert.equal(result.signed.length,2);
 assert.equal(entries[1].data.status,'partially-signed');
 assert.equal(entries[1].data.signatures[0].modality,'estetiksign-remote');
 assert.equal(entries[1].data.signatures[0].selfieData,selfieData);
 assert.match(entries[1].data.signatures[0].selfieHash,/^[a-f0-9]{64}$/);
 assert.match(entries[2].data.body,/Instagram da clínica.*\(X\) Sim/);
 assert.match(entries[2].data.body,/Registro e acompanhamento clínico \(prontuário\) — obrigatório/);
 assert.equal(entries[3].data.purposes.clinical,'granted');
 assert.equal(entries[3].data.status,'active');
 assert.equal(entries[3].data.purposes.social,'granted');
 assert.equal(entries[0].data.status,'completed');
 assert.equal(entries[0].data.remoteLink.status,'used');
 await assert.rejects(publicDocumentRoute(db,'public-documents',request({token})),/já foi utilizado/);
});

test('página pública: anamnese pelo WhatsApp preenche, gera alertas e assina',async()=>{
 const template=defaultDocumentTemplates().find(row=>row.category==='anamnesis');
 const anamnesis={category:'anamnesis',title:'Anamnese',templateId:template.id,templateVersion:template.version||null,status:'awaiting-fill',responses:[],signatories:[{role:'patient',name:patient.name,document:patient.cpf,status:'pending'}],signatures:[],body:'Anamnese registrada conforme o modelo '+template.name+'.',clauses:[],versionHistory:[],audit:[]};
 const entries=[sessionEntry([docId(1)],'anamnesis'),{id:docId(1),person_id:personId,kind:'patient-document',version:1,data:anamnesis}];
 const db=fakeDb(entries);
 const opened=await publicDocumentRoute(db,'public-documents',request({token}));
 assert.equal(opened.purpose,'anamnesis');
 assert.ok(opened.documents[0].questions.length>10);
 const responses=template.questions.map(question=>{
  let answer='';
  if(question.type==='yes-no')answer=question.id==='alergia-abelha'?'Sim':'Não';
  else if(question.type==='choice')answer=(question.options||[])[0]||'';
  else if(question.type==='multi')answer=[];
  else if(question.type==='date')answer='';
  else if(question.type==='number')answer='';
  else answer=question.required?'Resposta fictícia':'';
  return {questionId:question.id,answer};
 });
 const result=await publicDocumentRoute(db,'public-documents-sign',request({token,code:'123456',name:patient.name,document:patient.cpf,signatureData,selfieData,acceptedIds:[docId(1)],anamnesisResponses:responses}));
 assert.equal(result.signed.length,1);
 assert.equal(entries[1].data.status,'signed');
 assert.ok(entries[1].data.responses.length>10);
 assert.ok(JSON.stringify(entries[1].data.alerts).toLowerCase().includes('abelha'));
});

test('na ficha, o ciclo fácil gera contrato, TCLE e termo de imagem e envia no WhatsApp',async t=>{
 const scripts=await Promise.all(['documents-lib','patient-chart-documents-ui'].map(async name=>readFile('public/'+name+'.js','utf8')));
 const dom=new JSDOM('<!doctype html><body><div id="editor"></div><div id="host"></div></body>',{runScripts:'outside-only',url:'https://clinica-geane.vercel.app/'});
 t.after(()=>dom.window.close());
 const w=dom.window,d=w.document;w.structuredClone=structuredClone;
 for(const script of scripts)w.eval(script);
 const opened=[];
 w.open=url=>{opened.push(url);return null;};
 const esc=value=>String(value??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const editor=d.querySelector('#editor');editor.close=()=>{editor.innerHTML='';};
 const entries=[];
 const ui=w.GeanePatientDocumentsUI.install({
  esc,field:(name,control)=>`<label><span>${name}</span>${control}</label>`,
  input:(name,value='',type='text',attrs='')=>`<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}>`,
  textarea:(name,value='',rows=2)=>`<textarea name="${name}" rows="${rows}">${esc(value)}</textarea>`,
  options:(rows,selected)=>rows.map(([id,label])=>`<option value="${id}" ${id===selected?'selected':''}>${label}</option>`).join(''),
  button:(label,attrs='',primary=false)=>`<button type="button" class="btn ${primary?'primary':'secondary'}" ${attrs}>${label}</button>`,
  section:(title,actions,body)=>`<section><h3>${title}</h3>${actions||''}${body||''}</section>`,
  status:(kind,label)=>`<span>${label}</span>`,cardDetails:'',empty:text=>`<p>${text}</p>`,
  money:value=>'R$ '+value,fmt:value=>value||'',today:()=>today,icon:()=>'',
  modal:(title,html)=>{editor.innerHTML='<h3>'+title+'</h3>'+html;return true;},
  submit:()=>{},
  saved:async(action,body)=>{entries.push({id:body.id||('30000000-0000-4000-8000-0000000000'+(50+entries.length)),kind:body.kind,version:1,created_at:today+'T12:00:00Z',data:body.data});return {result:{id:body.id,version:1}};},
  api:async action=>action==='document-templates'?{templates:defaultDocumentTemplates()}:{},
  setTab:()=>{},toast:()=>{},canWrite:()=>true,editor,
  person:()=>({id:personId,name:patient.name,phone:patient.phone}),
  identityData:()=>({cpf:patient.cpf}),
  entries:kind=>entries.filter(row=>row.kind===kind),
  entry:id=>entries.find(row=>row.id===id),
  request:(row,kind,data)=>({personId,id:row?.id,version:row?.version||0,kind,data,requestId:'req'}),
  contractControls:()=>[{targetType:'contract',targetId:'30000000-0000-4000-8000-000000000777',title:'Botox — 3 aplicações',total:2400,purchaseOn:today,items:[{id:'i1',name:'Botox',quantity:3,unitPrice:800,procedureKey:'botox'}]}],
  financeInstallments:()=>[],
 });
 const host=d.querySelector('#host');
 const render=()=>{host.innerHTML=ui.render();};
 render();
 await new Promise(resolve=>setTimeout(resolve,0));
 render();
 assert.doesNotMatch(host.textContent,/Ciclo de documentos/);
 assert.match(host.textContent,/Falta gerar/);
 assert.match(host.textContent,/Falta assinar/);
 assert.match(host.textContent,/Documentos assinados/);
 assert.match(host.textContent,/Gerar documentos da contratação/);
 // Enviar anamnese mora na aba Anamnese (botão por tipo)
 ui.handleClick(host.querySelector('[data-doc-view="anamnesis"]'));render();
 assert.match(host.textContent,/Enviar anamnese no WhatsApp/);
 // Regressão 16/12/2026: window.open depois das gravações pode ser
 // bloqueado como pop-up. O envio precisa mostrar um link clicável.
 ui.handleClick(host.querySelector('[data-doc-cycle-anamnesis-wa]'));
 await new Promise(resolve=>setTimeout(resolve,0));
 const chooser=editor.querySelector('#doc-anamnesis-wa-form');
 assert.ok(chooser,'escolhe o tipo antes de gerar');
 assert.equal(chooser.elements.templateId.value,'tpl-anamnesis-geral','não específica = geral');
 await chooser.onsubmit({preventDefault(){}});
 const anamnesisSession=entries.find(row=>row.kind==='signature-session'&&row.data.purpose==='anamnesis');
 assert.ok(anamnesisSession,'sessão da anamnese criada');
 assert.ok(entries.some(row=>row.kind==='patient-document'&&row.data.category==='anamnesis'&&row.data.status==='awaiting-fill'&&row.data.templateId==='tpl-anamnesis-geral'));
 const anamnesisWa=editor.querySelector('[data-doc-cycle-open-wa]');
 assert.ok(anamnesisWa,'botão Abrir WhatsApp visível depois de gerar o link');
 assert.match(anamnesisWa.getAttribute('href'),/^https:\/\/wa\.me\/5531999990000\?text=/);
 assert.match(decodeURIComponent(anamnesisWa.getAttribute('href')),/Oi, [^!]+! Aqui é da clínica da Dra\. Geane/);
assert.match(decodeURIComponent(anamnesisWa.getAttribute('href')),/preenche sua anamnese neste link/);
assert.match(decodeURIComponent(anamnesisWa.getAttribute('href')),/Seu código é \d{6}/);
assert.doesNotMatch(decodeURIComponent(anamnesisWa.getAttribute('href')),/Aqui é da clínica da Dra\. Geane\. Para adiantar/);
 assert.match(decodeURIComponent(anamnesisWa.getAttribute('href')),/assinar\.html\?t=/);
 assert.equal(opened.length,0,'não depende de window.open assíncrono');
 const created=await ui.generateCycleDocuments({quiet:true});
 assert.ok(created>=3,'gerou contrato, TCLE e termo de imagem: '+created);
 const categories=entries.filter(row=>row.kind==='patient-document').map(row=>row.data.category);
 assert.ok(categories.includes('contract'));
 assert.ok(categories.includes('consent'));
 assert.ok(categories.includes('image-authorization'));
 const again=await ui.generateCycleDocuments({quiet:true});
 assert.equal(again,0,'não duplica documento já gerado');
 ui.handleClick(host.querySelector('[data-doc-view="overview"]'));render();
 assert.match(host.textContent,/Conferir documentos/);
 assert.match(host.textContent,/Enviar para assinar no WhatsApp/);
 // Sem aprovar a prévia, não envia.
 ui.handleClick(host.querySelector('[data-doc-cycle-send-wa]'));
 await new Promise(resolve=>setTimeout(resolve,0));
 assert.ok(!entries.some(row=>row.kind==='signature-session'&&row.data.purpose==='documents'),'bloqueia envio sem prévia aprovada');
 const contractEntry=entries.find(row=>row.kind==='patient-document'&&row.data.category==='contract');
 assert.equal(contractEntry.data.status,'awaiting-review');
 contractEntry.data={...contractEntry.data,status:'awaiting-signature',previewApprovedOn:today};
 render();
 ui.handleClick(host.querySelector('[data-doc-cycle-send-wa]'));
 await new Promise(resolve=>setTimeout(resolve,0));
 await new Promise(resolve=>setTimeout(resolve,0));
 const session=entries.find(row=>row.kind==='signature-session'&&row.data.purpose==='documents');
 assert.ok(session,'sessão remota criada');
 assert.ok(session.data.remoteLink.token);
 assert.equal(opened.length,0,'não depende de window.open assíncrono');
 const documentsWa=editor.querySelector('[data-doc-cycle-open-wa]');
 assert.ok(documentsWa,'botão Abrir WhatsApp visível para os documentos');
 assert.match(documentsWa.getAttribute('href'),/^https:\/\/wa\.me\/5531999990000\?text=/);
 assert.match(decodeURIComponent(documentsWa.getAttribute('href')),/assinar\.html\?t=/);
 assert.match(decodeURIComponent(documentsWa.getAttribute('href')),/código para concluir é: \d{6}/);
});
