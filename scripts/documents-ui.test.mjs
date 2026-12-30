import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
const scripts=Object.fromEntries(await Promise.all(['settings-ui','payment-simulator-ui','receipt-ui','procedure-pricing-ui','offer-editor-ui','proposal-ui','botox-club-ui','patient-chart-financial','documents-lib','patient-chart-documents-ui','patient-chart-ui'].map(async name=>[name,await readFile('public/'+name+'.js','utf8')])));
const personId='30000000-0000-4000-8000-000000000001',contractId='30000000-0000-4000-8000-000000000002',ledgerId='30000000-0000-4000-8000-000000000003',creditId='30000000-0000-4000-8000-000000000004';
const settings={version:1,banks:[],methods:[{id:'pix',name:'Pix da clínica',type:'pix',collection:'once',mode:'immediate',active:true,bankId:null,maxInstallments:1,feeRules:[{from:1,to:1,percent:0,fixed:0,settlementDays:0}]}]};
const item={id:'programa',version:1,name:'Programa personalizado',type:'combo',price:450,sessions:8,procedureKey:'hair',clubKind:null,active:true,isCombo:true,description:'',source:'clinic-catalog'};
const esc=value=>String(value??'').replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',"'":'&#39;'}[c])),field=(name,control,help='')=>`<label class="rel-field"><span>${name}</span>${control}<small>${help}</small></label>`,settle=()=>new Promise(resolve=>setTimeout(resolve,0));
function browser(t){const dom=new JSDOM('<!doctype html><body><aside class="sidebar"><nav></nav></aside><h1 id="page-title"></h1><p id="page-subtitle"></p><span id="breadcrumb"></span><button id="new-record"></button><button id="export"></button><div id="records-section"></div><div id="editor"></div><p id="rel-editor-error"></p></body>',{runScripts:'outside-only'}),w=dom.window;w.structuredClone=structuredClone;w.confirm=()=>true;w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 w.HTMLCanvasElement.prototype.getContext=function(){return {scale(){},fillRect(){},clearRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},lineWidth:0,lineCap:'',strokeStyle:'',fillStyle:''};};
 w.HTMLCanvasElement.prototype.toDataURL=()=>'data:image/png;base64,assinatura';
 t.after(()=>w.close());return {w,d:w.document};}
const planId='30000000-0000-4000-8000-000000000021',proposalId='30000000-0000-4000-8000-000000000022';
const planItems=[
 {id:'30000000-0000-4000-8000-000000000031',name:'Preenchimento labial',procedureKey:'filler',quantity:1,unitPrice:1890,unit:'mL',region:'Lábios',priority:'alta'},
 {id:'30000000-0000-4000-8000-000000000032',name:'Preenchimento malar',procedureKey:'filler',quantity:2,unitPrice:1890,unit:'mL',region:'Malar',priority:'alta'},
 {id:'30000000-0000-4000-8000-000000000033',name:'Preenchimento mandibular',procedureKey:'filler',quantity:4,unitPrice:1790,unit:'mL',region:'Mandíbula',priority:'alta'},
 {id:'30000000-0000-4000-8000-000000000034',name:'Preenchimento de mento',procedureKey:'filler',quantity:2,unitPrice:1790,unit:'mL',region:'Mento',priority:'média'},
 {id:'30000000-0000-4000-8000-000000000035',name:'Protocolo Lumina Skin',procedureKey:'other',quantity:4,unitPrice:890,unit:'sessões',region:'Face',priority:'média'},
];
const plan={id:planId,kind:'planning',version:1,created_at:'2026-10-26T12:00:00Z',data:{mode:'procedure-plan',title:'Rejuvenescimento Global',scheduledOn:'2026-10-26',status:'in_progress',complaint:'Harmonização do rosto como um todo.',objectives:['Suavizar o terço inferior'],classification:'Full face',items:planItems,notes:'',subtotal:19970,discount:0,total:19970,discountType:'percent',discountValue:0,discountPercent:0,paymentMethod:'Pix',installments:1,downPayment:0,installmentAmount:19970,installmentAmounts:[19970]}};
const proposalItems=[
 {id:'30000000-0000-4000-8000-000000000041',planItemId:planItems[0].id,name:'Preenchimento labial',procedureKey:'filler',quantity:1,unitPrice:1890,unit:'mL',region:'Lábios',status:'pending',contractId},
 {id:'30000000-0000-4000-8000-000000000042',planItemId:planItems[1].id,name:'Preenchimento malar',procedureKey:'filler',quantity:1,unitPrice:1890,unit:'mL',region:'Malar',status:'pending'},
 {id:'30000000-0000-4000-8000-000000000043',planItemId:planItems[2].id,name:'Preenchimento mandibular',procedureKey:'filler',quantity:2,unitPrice:1790,unit:'mL',region:'Mandíbula',status:'pending',contractId},
 {id:'30000000-0000-4000-8000-000000000044',planItemId:planItems[4].id,name:'Protocolo Lumina Skin',procedureKey:'other',quantity:4,unitPrice:890,unit:'sessões',region:'Face',status:'pending'},
];
const proposal={id:proposalId,kind:'budget',version:2,created_at:'2026-10-26T12:00:00Z',data:{mode:'proposal',title:'Rejuvenescimento Global — proposta apresentada',status:'presented',presentedOn:'2026-10-26',planId,items:proposalItems,discountType:'percent',discountValue:5,paymentMethod:'Pix',installments:2,downPayment:1196.5,notes:'',subtotal:10920,discount:546,total:10374,discountPercent:5,installmentAmount:4588.75,installmentAmounts:[4588.75,4588.75]}};
const contract={id:contractId,kind:'contract',version:1,created_at:'2026-10-26T12:00:00Z',data:{title:'Rejuvenescimento Global — mandíbula e lábios',procedureKey:'other',contractedOn:'2026-10-26',amount:5196.5,chartData:{name:'Rejuvenescimento Global — mandíbula e lábios'},notes:'',status:'active',terms:{type:'package',items:[{id:proposalItems[0].id,name:'Preenchimento labial',quantity:1},{id:proposalItems[2].id,name:'Preenchimento mandibular',quantity:2}],release:'immediate',paymentMethod:'Pix'},proposalSource:{entryId:proposalId,itemId:proposalItems[0].id,quotedAmount:1795.5},proposalItems:[{id:proposalItems[0].id,name:'Preenchimento labial',quantity:1,quotedAmount:1795.5,procedureKey:'filler'},{id:proposalItems[2].id,name:'Preenchimento mandibular',quantity:2,quotedAmount:3401,procedureKey:'filler'}]}};
const control={targetType:'contract',targetId:contractId,targetVersion:1,controlVersion:0,controlId:null,title:'Rejuvenescimento Global — mandíbula e lábios',club:null,contractType:'package',total:5196.5,paid:1196.5,balance:4000,cash:1196.5,paidInstallments:0,release:'immediate',every:null,count:3,used:1,unlocked:3,available:2,next:null,paidInFullByCard:false,ledgerBalance:4000,ledgerId,ledgerVersion:1,receipts:[],items:[{id:proposalItems[0].id,name:'Preenchimento labial',quantity:1,used:0,unlocked:1,available:1,procedureKey:'filler'},{id:proposalItems[2].id,name:'Preenchimento mandibular',quantity:2,used:1,unlocked:2,available:1,procedureKey:'filler'}],uses:[],procedureIds:[],historyReviewed:true,checks:[],startOn:'2026-10-26',endOn:null,purchaseOn:'2026-10-26',plannedPaymentMethod:'Pix',serviceCredits:[{id:creditId,label:'Crédito — sessão de microagulhamento (permuta)',amount:300,used:0,available:300,recordedOn:'2026-11-05'}]};
const ledger={id:ledgerId,kind:'installment',version:1,data:{personId,description:'Parcelamento — Rejuvenescimento Global',total:5196.5,downPayment:1196.5,installments:2,installmentAmount:2000,paidCount:0,firstDueOn:'2026-11-08',paymentMethod:'Pix'}};
const appointmentId='30000000-0000-4000-8000-000000000050';
const appointment={id:appointmentId,kind:'appointment',version:1,created_at:'2026-10-26T12:00:00Z',data:{title:'Botox — 2ª aplicação do Clube do Botox',scheduledOn:'2026-12-03',scheduledTime:'14:00',status:'scheduled',notes:'2ª aplicação do plano de 3 aplicações.'}};
const contractDocId='30000000-0000-4000-8000-000000000051',consentDocId='30000000-0000-4000-8000-000000000052',anamnesisDocId='30000000-0000-4000-8000-000000000053',guidanceDocId='30000000-0000-4000-8000-000000000054',sessionDocId='30000000-0000-4000-8000-000000000055';
const contractDoc={id:contractDocId,kind:'patient-document',version:1,created_at:'2026-10-26T12:00:00Z',data:{category:'contract',title:'Contrato — Rejuvenescimento Global — mandíbula e lábios',templateId:'tpl-contract',templateVersion:1,status:'awaiting-signature',contractId,body:'Contrato entre EstetikHub e Paciente fictícia. Serviços: Preenchimento labial (1 mL); Preenchimento mandibular (2 mL). Valor total: R$ 5.196,50.',fields:{},clauses:[{title:'Objeto',text:'Prestação dos serviços.',included:true}],missingFields:['cpf','executionDeadline'],partial:{isPartial:true,notContracted:[{name:'Preenchimento malar',quantity:1},{name:'Preenchimento de mento',quantity:2}],clause:'Contratação parcial.',motive:null},signatories:[{role:'patient',name:'Paciente fictícia',document:'',status:'pending'},{role:'professional',name:'Dra. Geane Lelis',document:'',status:'pending'}],signatures:[],modality:null,verificationCode:null,hash:null,versionHistory:[],audit:[{on:'2026-10-26',by:'Sistema',action:'gerado',note:'Contrato gerado da contratação confirmada.'}]}};
const consentDoc={id:consentDocId,kind:'patient-document',version:1,created_at:'2026-10-26T12:00:00Z',data:{category:'consent',title:'Termo de consentimento — Preenchimento com ácido hialurônico — filler',templateId:'tpl-consent-filler',templateVersion:1,status:'awaiting-signature',procedureKeys:['filler'],body:'Eu, Paciente fictícia, autorizo o preenchimento.',clauses:[{title:'Riscos e cuidados',text:'Inchaço e hematoma são comuns.',included:true}],signatories:[{role:'patient',name:'Paciente fictícia',document:'',status:'pending'}],signatures:[],modality:null,verificationCode:null,hash:null,versionHistory:[],audit:[]}};
const anamnesisDoc={id:anamnesisDocId,kind:'patient-document',version:1,created_at:'2026-10-26T12:00:00Z',data:{category:'anamnesis',title:'Anamnese',templateId:'tpl-anamnesis',templateVersion:1,status:'reviewed',responses:[{questionId:'q1',question:'Você tem alguma alergia conhecida?',answer:'Dipirona — urticária; látex'},{questionId:'q2',question:'Você usa algum medicamento atualmente?',answer:'Losartana 50 mg, 1x ao dia; vitamina D 2.000 UI'},{questionId:'q3',question:'Já teve intercorrência em procedimentos anteriores?',answer:'Sim'},{questionId:'q4',question:'Descreva a intercorrência, se houver.',answer:'Hematoma leve após botox em 2025, resolvido sem intervenção.'},{questionId:'q5',question:'Você tem alguma condição de saúde?',answer:'Hipertensão arterial controlada'}],alerts:{allergies:['Dipirona — urticária','Látex'],medications:['Losartana 50 mg, 1x ao dia','Vitamina D 2.000 UI'],incidents:['Hematoma leve após botox em 2025, resolvido sem intervenção.'],conditions:['Hipertensão arterial controlada']},reviewedBy:'Dra. Geane Lelis',reviewedOn:'2026-10-26',professionalNotes:'Anamnese conferida na avaliação.',body:'Anamnese registrada.',clauses:[],signatories:[{role:'patient',name:'Paciente fictícia',document:'',status:'pending'}],signatures:[],modality:null,verificationCode:null,hash:null,versionHistory:[],audit:[]}};
const authDoc={id:'30000000-0000-4000-8000-000000000056',kind:'image-authorization',version:1,created_at:'2026-10-26T12:00:00Z',data:{purposes:{clinical:'granted',social:'refused','before-after':'granted',advertising:'refused',classes:'pending',scientific:'pending'},notes:'Autoriza uso clínico e antes/depois; recusa redes sociais e publicidade.',signedOn:'2026-10-26',signedBy:'Paciente fictícia',status:'active',revokedOn:null,revokedReason:null,audit:[]}};
const guidanceDoc={id:guidanceDocId,kind:'patient-document',version:1,created_at:'2026-11-30T12:00:00Z',data:{category:'pre-guidance',title:'Orientações pré-procedimento — Botox',templateId:'tpl-pre',templateVersion:1,status:'sent',appointmentId,body:'Evite anti-inflamatórios nas 24 horas anteriores.',clauses:[],signatories:[{role:'patient',name:'Paciente fictícia',document:'',status:'pending'}],signatures:[],modality:null,verificationCode:null,hash:null,sentOn:'2026-11-30',sentChannel:'whatsapp',readOn:null,versionHistory:[],audit:[]}};
const sessionDoc={id:sessionDocId,kind:'signature-session',version:1,created_at:'2026-10-26T12:00:00Z',data:{title:'Sessão de assinatura — Rejuvenescimento Global',mode:'presential',status:'open',documentIds:[contractDocId,consentDocId],signatory:{name:'Paciente fictícia',document:'',role:'patient'},events:[{on:'2026-10-26',by:'Equipe',action:'sessao-aberta',note:'Sessão aberta com 2 documento(s).'}]}};
const templates=[
 {id:'tpl-contract',version:1,name:'Contrato de prestação de serviços estéticos',category:'contract',body:'Contrato entre {{clinicTradeName}} e {{name}}, CPF {{cpf}}. Serviços: {{contractedItems}}. Valor total: {{total}}. Forma: {{paymentMethod}}. Parcelas: {{installments}} x {{installmentAmount}}. Prazo: {{executionDeadline}}. Não contratados: {{notContractedItems}}.',clauses:[{title:'Objeto',text:'Prestação dos serviços.',optional:false}],questions:[],procedureKeys:[],active:true},
 {id:'tpl-consent-filler',version:1,name:'Termo de consentimento — Preenchimento',category:'consent',body:'Eu, {{name}}, autorizo o preenchimento.',clauses:[],questions:[],procedureKeys:['filler'],active:true},
 {id:'tpl-anamnesis',version:1,name:'Anamnese — avaliação inicial',category:'anamnesis',body:'Anamnese de {{name}}.',clauses:[],questions:[{id:'q1',text:'Você tem alguma alergia conhecida?',type:'open',required:true},{id:'q2',text:'Você usa algum medicamento atualmente?',type:'open',required:true},{id:'q3',text:'Já teve intercorrência em procedimentos anteriores?',type:'yes-no',required:false},{id:'q4',text:'Descreva a intercorrência, se houver.',type:'open',required:false,dependsOn:{questionId:'q3',value:'Sim'}},{id:'q5',text:'Você tem alguma condição de saúde?',type:'open',required:false}],procedureKeys:[],active:true},
 {id:'tpl-image',version:1,name:'Autorização de uso de imagem',category:'image-authorization',body:'Eu, {{name}}, autorizo o uso da minha imagem.',clauses:[],questions:[],procedureKeys:[],active:true},
 {id:'tpl-pre',version:1,name:'Orientações pré-procedimento — Botox',category:'pre-guidance',body:'Evite anti-inflamatórios nas 24 horas anteriores.',clauses:[],questions:[],procedureKeys:[],active:true},
];
const fixtureEntries=[plan,proposal,contract,contractDoc,consentDoc,anamnesisDoc,authDoc,guidanceDoc,sessionDoc,appointment];
async function chartSetup(t,{entries=fixtureEntries,finance={installments:[ledger]},catalog=[item],contexts=[],askConfirmResult=true,chartState={contractControl:{contracts:[control],unlinkedVisits:[]}}}={}){const x=browser(t),{w,d}=x;for(const name of ['receipt-ui','payment-simulator-ui','procedure-pricing-ui','offer-editor-ui','proposal-ui','botox-club-ui','patient-chart-financial','documents-lib','patient-chart-documents-ui','patient-chart-ui'])w.eval(scripts[name]);const editor=d.querySelector('#editor');editor.close=()=>{editor.innerHTML='';};const writes=[],apiCalls=[],askCalls=[],detail={patient:{id:personId,name:'Paciente fictícia',profile_version:1},procedures:[],financial:{items:[],receipts:[]}},chart=w.GeanePatientChartUI.install({esc,field,money:value=>String(value),fmt:value=>value||'',today:()=>'2026-11-07',icon:()=>'',editor,dialog:d.body,detail:()=>detail,data:()=>({procedure_catalog:[]}),api:async(action,body)=>{apiCalls.push({action,body:body?structuredClone(body):undefined});if(!body){if(action.startsWith('patient-chart'))return {entries,history:[],...chartState};if(action==='document-templates')return {templates};if(action==='payment-settings')return {version:2,settings};if(action==='procedure-pricing')return {items:catalog,source:'clinic-catalog'};if(action.startsWith('finance-contexts'))return {contexts};if(action==='relationship-state')return {patients:[{id:'30000000-0000-4000-8000-000000000060',name:'Outra Paciente Fictícia'}]};}if(action.startsWith('patient-document-verify'))return {title:'Contrato — Rejuvenescimento Global',category:'contract',status:'signed',signatoryName:'Paciente fictícia',maskedDocument:'***2345',modality:'estetiksign-presential',signedOn:'2026-11-08',hash:'a'.repeat(64)};return finance;},modal:(title,html)=>{editor.innerHTML=html;return true;},submit:(form,action,body)=>writes.push({action,body}),saved:async(action,body)=>{writes.push({action,body});return {result:{id:'30000000-0000-4000-8000-000000000099',version:1}};},toast:()=>{},setTab:()=>{},askConfirm:async(message,okLabel)=>{askCalls.push({message,okLabel});return askConfirmResult;}});await chart.load(personId);const host=d.createElement('div');host.innerHTML=chart.documents();d.body.append(host);const render=()=>{host.innerHTML=chart.documents();chart.bindDocuments();};chart.bindDocuments();await settle();await settle();return {...x,chart,writes,apiCalls,askCalls,editor,host,render};}

test('a visão geral mostra indicadores, pendências e os documentos sem a cláusula parcial antiga',async t=>{
 const {host}=await chartSetup(t);
 assert.match(host.textContent,/Falta gerar/); assert.match(host.textContent,/Falta assinar/);
 assert.match(host.textContent,/Contrato — Rejuvenescimento Global/);
 assert.doesNotMatch(host.textContent,/Contratação parcial/);
 assert.match(host.textContent,/Gerar novo documento/);
 assert.match(host.textContent,/Contrato — Rejuvenescimento Global/);
 assert.match(host.textContent,/Termo de consentimento — Preenchimento/); assert.doesNotMatch(host.textContent,/filler/);
 assert.match(host.textContent,/Autorização de imagem e contratos/); assert.match(host.textContent,/Recomendações pós-procedimento/);
});

test('as cinco áreas abrem em telas próprias a partir da subnavegação',async t=>{
 const {host,render}=await chartSetup(t);
 host.querySelector('[data-doc-view="anamnesis"]').click();render();
 assert.match(host.textContent,/Anamnese/);
 assert.match(host.textContent,/Dipirona — urticária/);
 assert.match(host.textContent,/Losartana 50 mg/);
 assert.match(host.textContent,/Hematoma leve após botox/);
 assert.match(host.textContent,/Hipertensão arterial controlada/);
 host.querySelector('[data-doc-view="templates"]').click();render();
 assert.match(host.textContent,/Biblioteca de modelos/);
 assert.match(host.textContent,/Contrato de prestação de serviços estéticos/);
 host.querySelector('[data-doc-view="contracts"]').click();render(); assert.match(host.textContent,/Contratos/); assert.match(host.textContent,/Gerar contrato novo/);
 assert.match(host.textContent,/Termo de uso de imagem/);
 assert.match(host.textContent,/sem documento assinado/);
 assert.match(host.textContent,/Não — não autorizada/);
 assert.match(host.textContent,/Obrigatório — autorizado/);
 assert.equal(host.querySelector('[data-doc-view="signatures"]'),null,'aba Sessões sumiu');
 host.querySelector('[data-doc-view="overview"]').click();render();
 assert.match(host.textContent,/Documentos assinados/);
 assert.doesNotMatch(host.textContent,/Ciclo de documentos/);
 assert.match(host.textContent,/Falta gerar/);
});

test('gerar o contrato a partir da contratação mostra a prévia e os campos a conferir, sem cláusula parcial',async t=>{
 const {d,host,render,writes}=await chartSetup(t);
 host.querySelector('[data-doc-new]').click();
 const form=d.querySelector('#doc-new-form');assert(form);
 form.elements.category.value='contract';
 form.dispatchEvent(new d.defaultView.Event('submit',{bubbles:true,cancelable:true}));await settle();
 const contractForm=d.querySelector('#doc-contract-form');assert(contractForm);
 assert.doesNotMatch(contractForm.textContent,/Contratação parcial/);
 assert.match(contractForm.textContent,/Campos a conferir/);
 assert.match(contractForm.textContent,/Prévia dos campos personalizados/);
 contractForm.dispatchEvent(new d.defaultView.Event('submit',{bubbles:true,cancelable:true}));await settle();
 // Já existe contrato desta contratação na ficha: não duplica.
 assert.equal(writes.length,0);
});

test('preencher a anamnese salva respostas e alertas derivados',async t=>{
 const {d,host,render,writes}=await chartSetup(t);
 host.querySelector('[data-doc-view="anamnesis"]').click();render();
 host.querySelector('[data-doc-anamnesis-fill]').click();await settle();
 const form=d.querySelector('#doc-anamnesis-form');assert(form);
 form.elements['q-q1'].value='Dipirona — urticária; látex';
 form.elements['q-q2'].value='Losartana 50 mg, 1x ao dia';
 form.elements['q-q3'].value='Sim';
 form.querySelector('input[name="q-q3"][value="Sim"]').dispatchEvent(new d.defaultView.Event('change',{bubbles:true}));await settle();
 form.elements['q-q4'].value='Hematoma leve após botox em 2025.';
 form.elements['q-q5'].value='Hipertensão arterial controlada';
 form.dispatchEvent(new d.defaultView.Event('submit',{bubbles:true,cancelable:true}));await settle();
 assert.equal(writes.length,1);
 const {action,body}=writes[0];
 assert.equal(action,'patient-chart-save');assert.equal(body.kind,'patient-document');
 assert.equal(body.data.category,'anamnesis');assert.equal(body.data.status,'filled');
 assert.equal(body.data.responses.length,5);
 assert.deepEqual([...body.data.alerts.allergies],['Dipirona — urticária','látex']);
 assert.ok(body.data.alerts.medications.includes('Losartana 50 mg, 1x ao dia'));
});

test('a assinatura presencial exige identidade, selfie da paciente, aceite e desenho',async t=>{
 const {d,w,host,render,writes}=await chartSetup(t);
 host.querySelector(`[data-doc-sign="${contractDocId}"]`).click();await settle();
 const form=d.querySelector('#doc-sign-form');assert(form);
 assert.ok(d.querySelector('#doc-signature-canvas'));
 form.dispatchEvent(new d.defaultView.Event('submit',{bubbles:true,cancelable:true}));await settle();
 assert.equal(writes.length,0);
 form.elements.identityConfirmed.checked=true;
 form._selfieData='data:image/jpeg;base64,'+'S'.repeat(3000);
 form.elements.acceptance.checked=true;
 const canvas=d.querySelector('#doc-signature-canvas');
 canvas.dispatchEvent(new w.MouseEvent('pointerdown',{clientX:10,clientY:20,bubbles:true}));
 canvas.dispatchEvent(new w.MouseEvent('pointermove',{clientX:40,clientY:30,bubbles:true}));
 canvas.dispatchEvent(new w.MouseEvent('pointerup',{bubbles:true}));
 form.dispatchEvent(new d.defaultView.Event('submit',{bubbles:true,cancelable:true}));await settle();
 assert.equal(writes.length,1);
 const {action,body}=writes[0];
 assert.equal(action,'patient-document-sign');
 assert.equal(body.documentId,contractDocId);
 assert.equal(body.signature.identityConfirmed,true);
 assert.equal(body.signature.photoCaptured,true);
 assert.match(body.signature.selfieData,/^data:image\/jpeg;base64,S+$/);
 assert.equal(body.signature.signatureData,'data:image/png;base64,assinatura');
});

test('o link remoto e a assinatura física chegam ao servidor com os dados certos',async t=>{
 const {d,host,render,writes}=await chartSetup(t);
 host.querySelector('[data-doc-view="terms"]').click();render();
 host.querySelector(`[data-doc-remote="${consentDocId}"]`).click();await settle();
 assert.equal(writes.length,1);
 assert.equal(writes[0].action,'patient-chart-save');
 assert.equal(writes[0].body.kind,'signature-session');
 assert.equal(writes[0].body.data.remoteLink.channel,'whatsapp');
 host.querySelector(`[data-doc-physical="${consentDocId}"]`).click();await settle();
 const physicalForm=d.querySelector('#doc-physical-form');assert(physicalForm);
 physicalForm.elements.name.value='Paciente fictícia';
 physicalForm.elements.signedOn.value='2026-11-07';
 physicalForm.elements.checkedBy.value='Dra. Geane Lelis';
 physicalForm.elements.attachmentName.value='termo-assinado.pdf';
 physicalForm.dispatchEvent(new d.defaultView.Event('submit',{bubbles:true,cancelable:true}));await settle();
 assert.equal(writes.length,2);
 assert.equal(writes[1].action,'patient-document-physical');
 assert.equal(writes[1].body.attachmentName,'termo-assinado.pdf');
});

test('a verificação por código mostra só os dados públicos de autenticidade',async t=>{
 const {d,host,render}=await chartSetup(t);
 host.querySelector('[data-doc-verify]').click();await settle();
 const form=d.querySelector('#doc-verify-form');assert(form);
 form.elements.code.value='EST-0000-0000-0000';
 form.dispatchEvent(new d.defaultView.Event('submit',{bubbles:true,cancelable:true}));await settle();await settle();
 assert.match(d.querySelector('#doc-verify-result').textContent,/Documento autêntico/);
 assert.match(d.querySelector('#doc-verify-result').textContent,/Contrato — Rejuvenescimento Global/);
 assert.doesNotMatch(d.querySelector('#doc-verify-result').textContent,/12345678901/);
});


test('sem ciclo repetitivo: visão geral mostra falta assinar com Reenviar e Assinar aqui',async t=>{
 const {host,chart}=await chartSetup(t);
 assert.doesNotMatch(host.textContent,/Ciclo de documentos/);
 assert.match(host.textContent,/Falta assinar/);
 assert.match(host.textContent,/Reenviar no WhatsApp/);
 assert.match(host.textContent,/Assinar aqui/);
 const cycle=chart.documentsCycle();
 assert.equal(cycle.anamnesis.state,'unsigned');
 assert.equal(cycle.consents.find(row=>row.procedureKey==='filler').awaitingDocumentId,consentDocId);
});

test('mudança relatada abre atualização da anamnese como nova ficha para assinar, preservando a anterior',async t=>{
 const {d,chart,writes}=await chartSetup(t);
 await chart.openAnamnesisUpdate('Mudança registrada. Confira e assine.');
 const form=d.querySelector('#doc-anamnesis-form');
 assert(form);
 assert.match(form.textContent,/Mudança registrada\. Confira e assine\./);
 assert.match(form.textContent,/vale por 1 ano/i);
 form.dispatchEvent(new d.defaultView.Event('submit',{bubbles:true,cancelable:true}));
 await settle();
 assert.equal(writes.length,1);
 assert.equal(writes[0].body.kind,'patient-document');
 assert.equal(writes[0].body.data.category,'anamnesis');
 assert.equal(writes[0].body.data.status,'filled');
 assert.equal(writes[0].body.version,0);
 assert.equal(writes[0].body.id,undefined);
});

test('preparar termo não duplica termo que já aguarda assinatura',async t=>{
 const {chart,writes}=await chartSetup(t);
 const created=await chart.prepareConsentTerms({forceRenew:true});
 assert.equal(created,0);
 assert.equal(writes.length,0);
});

const migratedAgendaHof={id:'30000000-0000-4000-8000-000000000071',kind:'document',version:1,created_at:'2026-11-07T12:00:00Z',data:{filename:'anamnese_assinada_ficticia.pdf',mime:'application/pdf',size:3670016,sha256:'a'.repeat(64),title:'Anamnese assinada — Agenda HOF',notes:'',category:'anamnesis',originalDocumentOn:'2026-06-01',originalSignedOn:'2026-06-01',originalSignedAt:'2026-06-01T17:18:07-03:00',signatureStatus:'signed',signatureMethod:'selfie-hash',sourceSystem:'agenda-hof',sourcePatientId:'paciente-ficticia-agenda-hof',sourceDocumentId:'doc-ficticio-agenda-hof-1',sourceHash:'b'.repeat(64),migratedOn:'2026-11-07',historicalOnly:true,countsForAnnualCycle:false,procedureKeys:[]}};
const migratedClinicorp={id:'30000000-0000-4000-8000-000000000072',kind:'document',version:1,created_at:'2026-11-07T12:00:00Z',data:{filename:'termo_preenchimentos_clinicorp_ficticio.pdf',mime:'application/pdf',size:512000,sha256:'c'.repeat(64),title:'Termo de preenchimentos — Clinicorp',notes:'',category:'consent-filler',originalDocumentOn:'2025-03-10',originalSignedOn:'2025-03-10',originalSignedAt:'2025-03-10T10:00:00-03:00',signatureStatus:'signed',signatureMethod:'electronic',sourceSystem:'clinicorp',sourcePatientId:'paciente-ficticia-clinicorp',sourceDocumentId:'doc-ficticio-clinicorp-1',sourceHash:'d'.repeat(64),migratedOn:'2026-11-07',historicalOnly:true,countsForAnnualCycle:false,procedureKeys:['filler']}};
const regularAttachment={id:'30000000-0000-4000-8000-000000000073',kind:'document',version:1,created_at:'2026-11-07T12:00:00Z',data:{filename:'exame_ficticio.pdf',mime:'application/pdf',size:2048,sha256:'e'.repeat(64),title:'Exame fictício',notes:''}};

test('documentos migrados aparecem agrupados por origem, fora dos anexos comuns e sem exclusão casual',async t=>{
 const {host,chart}=await chartSetup(t,{entries:[...fixtureEntries,migratedAgendaHof,migratedClinicorp,regularAttachment]});
 assert.match(host.textContent,/Documentos migrados/);
 assert.match(host.textContent,/Agenda HOF · 1/);
 assert.match(host.textContent,/Clinicorp · 1/);
 assert.match(host.textContent,/Anamnese assinada — Agenda HOF/);
 assert.match(host.textContent,/Termo de preenchimentos — Clinicorp/);
 assert.match(host.textContent,/Assinado em 2026-06-01 às 17:18 · Selfie \+ hash/);
 assert.match(host.textContent,/Histórico assinado em 01\/06\/2026 \(Agenda HOF\); não substitui a anamnese nova — colher assinatura no retorno\./);
 assert.match(host.textContent,/Histórico assinado em 10\/03\/2025 \(Clinicorp\); não substitui o termo novo — colher assinatura no retorno\./);
 assert.match(host.textContent,/Exame fictício/);
 const migratedCards=[...host.querySelectorAll('[data-migrated-document]')];
 assert.equal(migratedCards.length,2);
 for(const card of migratedCards){
  assert.ok(card.querySelector('[data-chart-document-download]'));
  assert.equal(card.querySelector('[data-chart-archive]'),null);
 }
 // O histórico não satisfaz o ciclo: a anamnese atual continua aguardando
 // assinatura e o termo de preenchimento continua aguardando o novo.
 const cycle=chart.documentsCycle();
 assert.equal(cycle.anamnesis.state,'unsigned');
 assert.equal(cycle.historicalNotes.length,2);
 assert.ok(chart.documentPendingItems().some(item=>item.kind==='anamnesis'));
});

test('arquivar documento confirma no modal próprio, nunca no confirm nativo',async t=>{
 const {w,host,render,writes,askCalls}=await chartSetup(t);
 w.confirm=()=>{throw new Error('confirm nativo não pode ser usado');};
 host.querySelector('[data-doc-view="contracts"]').click();render(); const button=host.querySelector(`[data-doc-archive="${contractDocId}"]`);assert(button);
 button.click();await settle();await settle();
 assert.equal(askCalls.length,1);
 assert.match(askCalls[0].message,/Arquivar este documento\?/);
 assert.equal(askCalls[0].okLabel,'Arquivar documento');
 assert.equal(writes.length,1);
 assert.equal(writes[0].action,'patient-chart-save');
 assert.equal(writes[0].body.id,contractDocId);
 assert.equal(writes[0].body.data.status,'archived');
});

test('cancelar no modal próprio não arquiva o documento',async t=>{
 const {w,host,render,writes,askCalls}=await chartSetup(t,{askConfirmResult:false});
 w.confirm=()=>{throw new Error('confirm nativo não pode ser usado');};
 host.querySelector('[data-doc-view="contracts"]').click();render(); host.querySelector(`[data-doc-archive="${contractDocId}"]`).click();await settle();await settle();
 assert.equal(askCalls.length,1);
 assert.equal(writes.length,0);
});
