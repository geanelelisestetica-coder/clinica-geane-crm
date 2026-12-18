import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {
 defaultDocumentTemplates, buildImageAuthorizationDocument, imageAuthorizationStatus,
 validatePatientDocument, documentPendingItems, applyDocumentSignature,
} from '../lib/patient-chart-documents.js';

const today='2026-12-14';
const patient={name:'Paciente Fictícia',cpf:'12345678901',document:'MG-1',phone:'31999990000'};
const clinic={name:'Clínica Fictícia LTDA',tradeName:'EstetikHub',professionalName:'Dra. Geane Lelis',professionalRegistration:'CRBM 3ª região nº 13923',address:'Viçosa/MG'};
const template=defaultDocumentTemplates().find(row=>row.id==='tpl-image-authorization');
const purposes={clinical:'granted',social:'granted',website:'refused','before-after':'granted',advertising:'pending',classes:'refused',scientific:'pending'};

test('o termo nasce como documento com destinos e prazo assinalados no texto',()=>{
 const doc=buildImageAuthorizationDocument({patient,clinic,template,purposes,term:'2',today});
 assert.equal(doc.category,'image-authorization');
 assert.equal(doc.status,'awaiting-signature');
 assert.match(doc.body,/Registro e acompanhamento clínico \(prontuário\) — obrigatório/);
 assert.doesNotMatch(doc.body,/\([ X]\) Registro e acompanhamento clínico/);
 assert.match(doc.body,/Você autoriza o uso da sua imagem no Instagram da clínica \(@geanelelis\).*\? \(X\) Sim \( \) Não/);
 assert.match(doc.body,/Você autoriza o uso da sua imagem no Site da clínica.*\? \( \) Sim \(X\) Não/);
 assert.match(doc.body,/Você autoriza o uso de Antes e depois.*\? \(X\) Sim \( \) Não/);
 assert.match(doc.body,/Você autoriza o uso da sua imagem em Materiais de divulgação.*\? \( \) Sim \( \) Não/);
 assert.match(doc.body,/\(X\) 2 \(dois\) anos/);
 assert.match(doc.body,/Destino respondido Não não está autorizado/);
 assert.match(doc.body,/revogação vale para usos futuros/);
 const valid=validatePatientDocument(doc);
 assert.equal(valid.imageAuthorization.term,'2');
 assert.equal(valid.imageAuthorization.purposes.social,'granted');
 assert.equal(valid.imageAuthorization.purposes.website,'refused');
});

test('status deriva do documento: pendente não autoriza, assinado vale com validade, revogado e vencido aparecem',()=>{
 const doc=buildImageAuthorizationDocument({patient,clinic,template,purposes,term:'2',today});
 const row={id:'30000000-0000-4000-8000-000000000070',created_at:'2026-12-14T12:00:00Z',data:doc};
 let st=imageAuthorizationStatus({authorizations:[],documents:[row],today});
 assert.equal(st.state,'pending-signature');
 const signedData={...doc,status:'signed',signatures:[{role:'patient',name:patient.name,signedOn:'2026-12-14',modality:'estetiksign-presential',hash:'a'.repeat(64)}]};
 st=imageAuthorizationStatus({authorizations:[],documents:[{...row,data:signedData}],today});
 assert.equal(st.state,'active');
 assert.equal(st.signedOn,'2026-12-14');
 assert.equal(st.expiresOn,'2028-12-14');
 assert.deepEqual(st.granted.map(item=>item.id),['clinical','social','before-after']);
 st=imageAuthorizationStatus({authorizations:[{id:'a1',created_at:'2026-12-15T12:00:00Z',data:{purposes,status:'revoked',revokedOn:'2027-01-10',revokedReason:'Pediu para parar',documentId:row.id}}],documents:[{...row,data:signedData}],today:'2027-01-11'});
 assert.equal(st.state,'revoked');
 st=imageAuthorizationStatus({authorizations:[],documents:[{...row,data:signedData}],today:'2029-01-01'});
 assert.equal(st.state,'expired');
});

test('registro sem documento assinado continua pendente na ficha; termo assinado encerra',()=>{
 const auth={id:'a1',data:{purposes,status:'active',signedOn:today}};
 let items=documentPendingItems({documents:[],authorizations:[auth],today,scope:'chart'});
 assert.ok(items.some(item=>item.kind==='image-authorization'&&/sem assinatura/.test(item.label)));
 const doc=buildImageAuthorizationDocument({patient,clinic,template,purposes,term:'until-revoked',today});
 items=documentPendingItems({documents:[{id:'d1',data:doc}],authorizations:[auth],today,scope:'chart'});
 assert.ok(items.some(item=>item.kind==='image-authorization'&&/aguardando assinatura/.test(item.label)));
 const signed={...doc,status:'signed',signatures:[{role:'patient',name:patient.name,signedOn:today,modality:'estetiksign-presential',hash:'b'.repeat(64)}]};
 items=documentPendingItems({documents:[{id:'d1',data:signed}],authorizations:[auth],today,scope:'chart'});
 assert.ok(!items.some(item=>item.kind==='image-authorization'));
});

test('assinar o termo preserva destinos assinalados nas evidências',()=>{
 const doc=validatePatientDocument(buildImageAuthorizationDocument({patient,clinic,template,purposes,term:'1',today}));
 const base={name:patient.name,document:patient.cpf,professionalName:'Dra. Geane Lelis',identityConfirmed:true,selfieData:'data:image/jpeg;base64,'+'S'.repeat(3000),acceptance:true,signatureData:'data:image/png;base64,'+'A'.repeat(200)};
 const first=applyDocumentSignature({...doc,id:'doc-img'},base,{today});
 assert.equal(first.data.status,'partially-signed');
 assert.equal(first.data.imageAuthorization.purposes.social,'granted');
 const second=applyDocumentSignature(first.data,{...base,name:'Dra. Geane Lelis',document:'CRBM',role:'professional',signatureData:'data:image/png;base64,'+'B'.repeat(200)},{today});
 assert.equal(second.data.status,'signed');
 assert.match(second.data.body,/Instagram da clínica.*\(X\) Sim/);
});

test('na ficha, a aba gera o termo como documento e mostra o status',async t=>{
 const scripts=await Promise.all(['documents-lib','patient-chart-documents-ui'].map(async name=>readFile('public/'+name+'.js','utf8')));
 const dom=new JSDOM('<!doctype html><body><div id="editor"></div><div id="host"></div></body>',{runScripts:'outside-only'});
 t.after(()=>dom.window.close());
 const w=dom.window,d=w.document;
 w.structuredClone=structuredClone;
 for(const script of scripts)w.eval(script);
 const esc=value=>String(value??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const editor=d.querySelector('#editor');editor.close=()=>{editor.innerHTML='';};
 const writes=[];
 const entries=[];
 const ui=w.GeanePatientDocumentsUI.install({
  esc,field:(name,control)=>`<label><span>${name}</span>${control}</label>`,
  input:(name,value='',type='text',attrs='')=>`<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}>`,
  textarea:(name,value='',rows=2)=>`<textarea name="${name}" rows="${rows}">${esc(value)}</textarea>`,
  options:(rows,selected)=>rows.map(([id,label])=>`<option value="${id}" ${id===selected?'selected':''}>${label}</option>`).join(''),
  button:(label,attrs='',primary=false)=>`<button type="button" class="btn ${primary?'primary':'secondary'}" ${attrs}>${label}</button>`,
  section:(title,actions,body)=>`<section><h3>${title}</h3>${actions||''}${body||''}</section>`,
  status:(kind,label)=>`<span>${label}</span>`,cardDetails:'',empty:text=>`<p>${text}</p>`,
  money:value=>String(value),fmt:value=>value||'',today:()=>today,icon:()=>'',
  modal:(title,html)=>{editor.innerHTML=html;return true;},
  submit:(form,action,body)=>writes.push({action,body}),
  saved:async(action,body,message)=>{writes.push({action,body,message});entries.push({id:body.id||('entry-'+entries.length),kind:body.kind,version:1,created_at:today+'T12:00:00Z',data:body.data});return {result:{id:body.id,version:1}};},
  api:async action=>action==='document-templates'?{templates:defaultDocumentTemplates()}:{},
  setTab:()=>{},toast:()=>{},canWrite:()=>true,editor,
  person:()=>({id:'30000000-0000-4000-8000-000000000001',name:patient.name}),
  identityData:()=>({cpf:patient.cpf,document:patient.document,phone:patient.phone}),
  entries:kind=>entries.filter(row=>row.kind===kind),
  entry:id=>entries.find(row=>row.id===id),
  request:(row,kind,data)=>({personId:'30000000-0000-4000-8000-000000000001',id:row?.id,version:row?.version||0,kind,data,requestId:'req'}),
  contractControls:()=>[],financeInstallments:()=>[],
 });
 const host=d.querySelector('#host');
 const render=()=>{host.innerHTML=ui.render();};
 render();
 await new Promise(resolve=>setTimeout(resolve,0));
 host.querySelector('[data-doc-view="authorizations"]')?.click();
 ui.handleClick(host.querySelector('[data-doc-view="authorizations"]'));
 render();
 assert.match(host.textContent,/Sem termo de uso de imagem/);
 ui.handleClick(host.querySelector('[data-doc-auth-edit]'));
 const form=d.querySelector('#doc-auth-form');assert(form);
 assert.equal(form.elements['purpose-clinical'].value,'granted');
 assert.match(form.textContent,/Obrigatório/);
 assert.match(form.textContent,/Você autoriza o uso da sua imagem no Instagram/);
 form.elements['purpose-social'].value='granted';
 form.elements['purpose-website'].value='refused';
 form.elements.term.value='2';
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 await new Promise(resolve=>setTimeout(resolve,0));
 await new Promise(resolve=>setTimeout(resolve,0));
 assert.equal(writes.length,2);
 assert.equal(writes[0].body.kind,'patient-document');
 assert.equal(writes[0].body.data.category,'image-authorization');
 assert.match(writes[0].body.data.body,/Instagram da clínica.*\(X\) Sim/);
 assert.equal(writes[1].body.data.purposes.clinical,'granted');
 assert.equal(writes[1].body.kind,'image-authorization');
 assert.equal(writes[1].body.data.documentId,writes[0].body.id);
 render();
 assert.match(host.textContent,/Termo gerado, aguardando assinatura/);
 assert.match(host.textContent,/Assinar presencial/);
});

test('criar termos lista todos os termos mesmo sem procedimento contratado, incluindo o de imagem',async t=>{
 const scripts=await Promise.all(['documents-lib','patient-chart-documents-ui'].map(async name=>readFile('public/'+name+'.js','utf8')));
 const dom=new JSDOM('<!doctype html><body><div id="editor"></div><div id="host"></div></body>',{runScripts:'outside-only'});
 t.after(()=>dom.window.close());
 const w=dom.window,d=w.document;w.structuredClone=structuredClone;
 for(const script of scripts)w.eval(script);
 const esc=value=>String(value??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const editor=d.querySelector('#editor');editor.close=()=>{editor.innerHTML='';};
 const writes=[];
 const ui=w.GeanePatientDocumentsUI.install({
  esc,field:(name,control)=>`<label><span>${name}</span>${control}</label>`,
  input:(name,value='',type='text',attrs='')=>`<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}>`,
  textarea:(name,value='',rows=2)=>`<textarea name="${name}" rows="${rows}">${esc(value)}</textarea>`,
  options:(rows,selected)=>rows.map(([id,label])=>`<option value="${id}" ${id===selected?'selected':''}>${label}</option>`).join(''),
  button:(label,attrs='',primary=false)=>`<button type="button" class="btn ${primary?'primary':'secondary'}" ${attrs}>${label}</button>`,
  section:(title,actions,body)=>`<section><h3>${title}</h3>${actions||''}${body||''}</section>`,
  status:(kind,label)=>`<span>${label}</span>`,empty:text=>`<p>${text}</p>`,
  money:value=>String(value),fmt:value=>value||'',today:()=>today,icon:()=>'',
  modal:(title,html)=>{editor.innerHTML='<h3>'+title+'</h3>'+html;return true;},
  submit:(form,action,body)=>writes.push({action,body}),
  saved:async(action,body)=>{writes.push({action,body});return {result:{id:body.id,version:1}};},
  api:async action=>action==='document-templates'?{templates:defaultDocumentTemplates()}:{},
  setTab:()=>{},toast:()=>{},canWrite:()=>true,editor,
  person:()=>({id:'30000000-0000-4000-8000-000000000001',name:patient.name}),
  identityData:()=>({cpf:patient.cpf}),
  entries:()=>[],entry:()=>null,
  request:(row,kind,data)=>({kind,data}),
  contractControls:()=>[],financeInstallments:()=>[],
 });
 const host=d.querySelector('#host');host.innerHTML=ui.render();
 await new Promise(resolve=>setTimeout(resolve,0));
 const button=d.createElement('button');button.setAttribute('data-doc-new-consent','');host.append(button);
 ui.handleClick(button);
 await new Promise(resolve=>setTimeout(resolve,0));
 const form=d.querySelector('#doc-consent-form');assert(form,'modal de criar termos abriu');
 const boxes=form.querySelectorAll('input[type="checkbox"]');
 assert.ok(boxes.length>=10,'lista todos os termos, não só sugeridos: '+boxes.length);
 assert.match(form.textContent,/Termo de uso de imagem/);
 assert.match(form.textContent,/Criar termos selecionados/);
 // marca um termo qualquer e cria
 boxes[1].checked=true;
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 await new Promise(resolve=>setTimeout(resolve,0));
 await new Promise(resolve=>setTimeout(resolve,0));
 assert.ok(writes.some(write=>write.body.kind==='patient-document'&&write.body.data.category==='consent'));
});

test('clínico é obrigatório mesmo se vier recusado; rede social é pergunta Sim/Não, inclusive em modelo antigo editado',()=>{
 const refusedAll=buildImageAuthorizationDocument({patient,clinic,template,purposes:{clinical:'refused',social:'refused',website:'refused','before-after':'refused',advertising:'refused',classes:'refused',scientific:'refused'},term:'until-revoked',today});
 assert.equal(refusedAll.imageAuthorization.purposes.clinical,'granted');
 assert.match(refusedAll.body,/Registro e acompanhamento clínico \(prontuário\) — obrigatório/);
 assert.match(refusedAll.body,/Instagram da clínica.*\( \) Sim \(X\) Não/);
 const oldTemplate={...template,body:'Termo de uso de imagem\n\nAutorizo somente nas finalidades e destinos assinalados abaixo. Destino não assinalado não está autorizado.\n\nFinalidades e destinos autorizados\nAssinale somente o que autorizar:\n( ) Registro e acompanhamento clínico (prontuário) — fotos sem divulgação.\n( ) Instagram da clínica (@geanelelis) — publicação.\n( ) Site da clínica — publicação.\n( ) Antes e depois nos destinos autorizados acima — comparação.\n( ) Materiais de divulgação da clínica — materiais.\n( ) Aulas e cursos — uso em aulas.\n( ) Publicações e apresentações científicas — uso científico.'};
 const fromOld=buildImageAuthorizationDocument({patient,clinic,template:oldTemplate,purposes:{clinical:'pending',social:'granted'},term:'until-revoked',today});
 assert.match(fromOld.body,/acompanhamento clínico obrigatório/);
 assert.doesNotMatch(fromOld.body,/\([ X]\) Registro e acompanhamento/);
 assert.match(fromOld.body,/Você autoriza o uso da sua imagem no Instagram.*\(X\) Sim \( \) Não/);
 assert.match(fromOld.body,/Você autoriza o uso da sua imagem no Site da clínica.*\( \) Sim \( \) Não/);
});

test('assinatura presencial do termo: clínico marcado obrigatório e Sim/Não por destino, sem assinar sem responder',async t=>{
 const scripts=await Promise.all(['documents-lib','patient-chart-documents-ui'].map(async name=>readFile('public/'+name+'.js','utf8')));
 const dom=new JSDOM('<!doctype html><body><div id="editor"></div><div id="host"></div></body>',{runScripts:'outside-only'});
 t.after(()=>dom.window.close());
 const w=dom.window,d=w.document;
 w.structuredClone=structuredClone;
 w.requestAnimationFrame=callback=>setTimeout(callback,0);
 w.HTMLCanvasElement.prototype.getContext=function(){return {scale(){},fillRect(){},clearRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},lineWidth:0,lineCap:'',strokeStyle:'',fillStyle:''};};
 w.HTMLCanvasElement.prototype.toDataURL=()=>'data:image/png;base64,'+'A'.repeat(200);
 for(const script of scripts)w.eval(script);
 const esc=value=>String(value??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const editor=d.querySelector('#editor');editor.close=()=>{editor.innerHTML='';};
 const doc=buildImageAuthorizationDocument({patient,clinic,template,purposes:{clinical:'granted',social:'pending',website:'pending','before-after':'pending',advertising:'pending',classes:'pending',scientific:'pending'},term:'until-revoked',today});
 const docId='30000000-0000-4000-8000-000000000071';
 const entries=[{id:docId,kind:'patient-document',version:3,created_at:today+'T12:00:00Z',data:doc}];
 const writes=[],toasts=[];
 const ui=w.GeanePatientDocumentsUI.install({
  esc,field:(name,control)=>`<label><span>${name}</span>${control}</label>`,
  input:(name,value='',type='text',attrs='')=>`<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}>`,
  textarea:(name,value='',rows=2)=>`<textarea name="${name}" rows="${rows}">${esc(value)}</textarea>`,
  options:(rows,selected)=>rows.map(([id,label])=>`<option value="${id}" ${id===selected?'selected':''}>${label}</option>`).join(''),
  button:(label,attrs='',primary=false)=>`<button type="button" class="btn ${primary?'primary':'secondary'}" ${attrs}>${label}</button>`,
  section:(title,actions,body)=>`<section><h3>${title}</h3>${actions||''}${body||''}</section>`,
  status:(kind,label)=>`<span>${label}</span>`,empty:text=>`<p>${text}</p>`,
  money:value=>String(value),fmt:value=>value||'',today:()=>today,icon:()=>'',
  modal:(title,html)=>{editor.innerHTML=html;return true;},
  submit:(form,action,body)=>writes.push({action,body}),
  saved:async(action,body)=>{writes.push({action,body});return {result:{id:body.id,version:1}};},
  api:async action=>action==='document-templates'?{templates:defaultDocumentTemplates()}:{},
  setTab:()=>{},toast:message=>toasts.push(message),canWrite:()=>true,editor,
  person:()=>({id:'30000000-0000-4000-8000-000000000001',name:patient.name}),
  identityData:()=>({cpf:patient.cpf,document:patient.document,phone:patient.phone}),
  entries:kind=>entries.filter(row=>row.kind===kind),
  entry:id=>entries.find(row=>row.id===id),
  request:(row,kind,data)=>({personId:'30000000-0000-4000-8000-000000000001',id:row?.id,version:row?.version||0,kind,data,requestId:'req'}),
  contractControls:()=>[],financeInstallments:()=>[],
 });
 const host=d.querySelector('#host');host.innerHTML=ui.render();
 await new Promise(resolve=>setTimeout(resolve,0));
 const signButton=d.createElement('button');signButton.setAttribute('data-doc-sign',docId);host.append(signButton);
 ui.handleClick(signButton);
 const form=d.querySelector('#doc-sign-form');assert(form,'modal de assinatura presencial abriu');
 // Clínico: marcado obrigatório, sem seletor Sim/Não.
 assert.match(form.textContent,/Registro e acompanhamento clínico \(prontuário\) — obrigatório/);
 assert.match(form.textContent,/respaldo clínico/);
 assert.equal(form.querySelectorAll('input[name="purpose-clinical"]').length,0);
 // Divulgação: pergunta com Sim e Não para cada destino opcional.
 for(const id of ['social','website','before-after','advertising','classes','scientific']){
  assert.equal(form.querySelectorAll(`input[name="purpose-${id}"]`).length,2,id+' tem Sim e Não');
 }
 assert.match(form.textContent,/Você autoriza o uso da sua imagem no Instagram/);
 // Sem responder, não assina.
 form.elements.identityConfirmed.checked=true;
 form._selfieData='data:image/jpeg;base64,'+'S'.repeat(3000);
 form.elements.acceptance.checked=true;
 const canvas=d.querySelector('#doc-signature-canvas');
 canvas.dispatchEvent(new w.MouseEvent('pointerdown',{clientX:10,clientY:20,bubbles:true}));
 canvas.dispatchEvent(new w.MouseEvent('pointermove',{clientX:40,clientY:30,bubbles:true}));
 canvas.dispatchEvent(new w.MouseEvent('pointerup',{bubbles:true}));
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 assert.equal(writes.length,0,'sem Sim/Não em todos os destinos não salva');
 assert.match(toasts.at(-1),/Responda Sim ou Não/);
 // Respondendo tudo, as respostas vão junto da assinatura.
 const answers={social:'refused',website:'refused','before-after':'granted',advertising:'refused',classes:'refused',scientific:'granted'};
 for(const [id,value] of Object.entries(answers))form.querySelector(`input[name="purpose-${id}"][value="${value}"]`).checked=true;
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 assert.equal(writes.length,1);
 assert.equal(writes[0].action,'patient-document-sign');
 assert.equal(writes[0].body.documentId,docId);
 assert.deepEqual({...writes[0].body.imagePurposes},{clinical:'granted',...answers});
});
