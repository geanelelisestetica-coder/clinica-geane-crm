import test from 'node:test';
import assert from 'node:assert/strict';
import {
 DOCUMENT_CATEGORIES, DOCUMENT_STATUSES, IMAGE_PURPOSES,
 validateDocumentTemplate, buildContractDocument, buildAddendumDocument,
 suggestConsentTerms, validateAnamnesisResponses, anamnesisAlertsFromResponses,
 validateImageAuthorization, validatePatientDocument, validateSignatureSession, defaultDocumentTemplates,
 documentHash, verificationCodeFor, verifyDocumentCode,
 applyDocumentSignature, createRemoteLink, consumeRemoteLink, remoteLinkExpired,
 applyPhysicalSignature, documentPendingItems, checkContractDivergences, annualDocumentCycle, addOneYear,
 resolveDocumentFields, renderDocumentBody, DOCUMENT_FIELD_LABELS,
} from '../lib/patient-chart-documents.js';

const today='2026-11-08';
const contractTemplate={
 id:'template-contract', version:2, name:'Contrato de prestação de serviços', category:'contract',
 body:'Contrato entre {{clinicTradeName}} e {{name}}, CPF {{cpf}}. Serviços: {{contractedItems}}. Valor final: {{finalAmount}}. Prazo: {{executionDeadline}}.',
 clauses:[{id:'c1',title:'Cancelamento',text:'Cancelamento com aviso prévio.',optional:false}],
 signatureAreas:[{role:'patient',label:'Assinatura da paciente'},{role:'professional',label:'Assinatura da profissional'}],
};
const planning={
 title:'Rejuvenescimento Global', objectives:['Suavizar o terço inferior'],
 items:[
  {id:'item-labial',name:'Preenchimento labial',quantity:1,unit:'mL',unitPrice:1890,procedureKey:'filler'},
  {id:'item-malar',name:'Preenchimento malar',quantity:2,unit:'mL',unitPrice:1890,procedureKey:'filler'},
  {id:'item-mandibula',name:'Preenchimento mandibular',quantity:4,unit:'mL',unitPrice:1790,procedureKey:'filler'},
 ],
};
const contract={
 id:'30000000-0000-4000-8000-000000000002', title:'Rejuvenescimento Global — mandíbula e lábios',
 contractedOn:'2026-10-26', amount:5196.5, total:5196.5, finalAmount:5196.5,
 items:[
  {id:'item-labial',name:'Preenchimento labial',quantity:1,unit:'mL',unitPrice:1890,procedureKey:'filler'},
  {id:'item-mandibula',name:'Preenchimento mandibular',quantity:2,unit:'mL',unitPrice:1790,procedureKey:'filler'},
 ],
 terms:{endOn:'2027-04-26'},
};
const patient={name:'Carla Fictícia',cpf:'12345678901',birthDate:'1990-05-10',phone:'31987654321',email:'carla@exemplo.com'};
const clinic={name:'Clínica Geane Lelis LTDA',tradeName:'EstetikHub',cnpj:'12345678000199',professionalName:'Dra. Geane Lelis',professionalRegistration:'CRBM-MG 12345'};

test('as categorias e situações cobrem o descritivo, sem classificar tudo como pendente de assinatura',()=>{
 assert.equal(DOCUMENT_CATEGORIES.length,16);
 assert.ok(DOCUMENT_CATEGORIES.some(([id])=>id==='anamnesis'));
 assert.ok(DOCUMENT_CATEGORIES.some(([id])=>id==='image-authorization'));
 assert.ok(DOCUMENT_STATUSES.some(([id])=>id==='filled'));
 assert.ok(DOCUMENT_STATUSES.some(([id])=>id==='read-confirmed'));
 assert.ok(DOCUMENT_STATUSES.some(([id])=>id==='needs-update'));
 assert.ok(!DOCUMENT_STATUSES.some(([id])=>id==='pending-signature'));
});

test('o modelo de anamnese exige perguntas válidas e tipos conhecidos',()=>{
 const valid=validateDocumentTemplate({name:'Anamnese inicial',category:'anamnesis',body:'Anamnese de {{name}}.',
  questions:[
   {id:'q1',text:'Você tem alguma alergia?',type:'yes-no',required:true},
   {id:'q2',text:'Quais alergias?',type:'open',required:false,dependsOn:{questionId:'q1',value:'sim'}},
   {id:'q3',text:'Medicamentos em uso',type:'multi',required:false,options:['Nenhum','Anticoagulante','Antibiótico']},
  ]});
 assert.equal(valid.questions.length,3);
 assert.throws(()=>validateDocumentTemplate({name:'X',category:'anamnesis',body:'x',questions:[]}),/ao menos uma pergunta/);
 assert.throws(()=>validateDocumentTemplate({name:'X',category:'anamnesis',body:'x',questions:[{id:'q1',text:'T?',type:'choice',required:true,options:['Só uma']}]}),/ao menos duas opções/);
 assert.throws(()=>validateDocumentTemplate({name:'X',category:'anamnesis',body:'x',questions:[{id:'q1',text:'T?',type:'escolha',required:true}]}),/tipo de cada pergunta/);
});

test('alterar o modelo não muda o documento emitido: o emitido guarda versão e corpo congelado',()=>{
 const template=validateDocumentTemplate({...contractTemplate,body:'Versão 2 do contrato.'});
 const doc=validatePatientDocument({title:'Contrato — Carla',category:'contract',status:'signed',templateId:template.id,templateVersion:2,body:'Versão 2 do contrato.',signatures:[{name:'Carla Fictícia',hash:'a'.repeat(64),modality:'estetiksign-presential',signedOn:'2026-11-08'}]});
 assert.equal(doc.templateVersion,2);
 assert.equal(doc.body,'Versão 2 do contrato.');
 assert.equal(doc.status,'signed');
});

test('o contrato gerado do planejamento preenche os campos dinâmicos e detecta a contratação parcial',()=>{
 const doc=buildContractDocument({patient,clinic,contract,planning,template:contractTemplate,today});
 assert.equal(doc.category,'contract');
 assert.equal(doc.status,'awaiting-review');
 assert.match(doc.body,/EstetikHub e Carla Fictícia/);
 assert.match(doc.body,/R\$\s5\.196,50/);
 assert.equal(doc.partial.isPartial,true);
 assert.equal(doc.partial.notContracted.length,2);
 assert.equal(doc.partial.notContracted.find(item=>item.name==='Preenchimento malar').quantity,2);
 assert.equal(doc.partial.notContracted.find(item=>item.name==='Preenchimento mandibular').quantity,2);
 assert.equal(doc.partial.clause,null,'contrato consolidado não traz a cláusula parcial antiga');
 assert.equal(doc.partial.motive,null);
 assert.deepEqual(doc.missingFields,[]);
 assert.equal(doc.executionDeadline,'2027-04-26');
 assert.equal(doc.fields.sessionValidity,'26/04/2027');
 assert.equal(DOCUMENT_FIELD_LABELS.sessionValidity,'Validade das sessões (informar data de término)');
 const defaultValidity=buildContractDocument({patient,clinic,contract:{...contract,terms:{}},planning,template:contractTemplate,today});
 assert.equal(defaultValidity.fields.sessionValidity,'26/10/2027');
 assert.equal(defaultValidity.executionDeadline,'2027-10-26');
});

test('a contratação integral não sugere cláusula parcial',()=>{
 const full={...contract,items:planning.items};
 const doc=buildContractDocument({patient,clinic,contract:full,planning,template:contractTemplate,today});
 assert.equal(doc.partial.isPartial,false);
 assert.equal(doc.partial.clause,null);
});

test('campos obrigatórios ausentes são identificados antes da emissão definitiva',()=>{
 const {values,missing}=resolveDocumentFields(contractTemplate,{patient:{name:'Carla'},clinic:{},contract:{}});
 assert.ok(missing.includes('cpf'));
 assert.ok(missing.includes('finalAmount'));
 assert.equal(values.name,'Carla');
 const rendered=renderDocumentBody(contractTemplate,{patient:{name:'Carla'},clinic:{clinicTradeName:'EstetikHub'},contract:{contractedItems:[],finalAmount:100,executionDeadline:'2027-01-01'}});
 assert.match(rendered.body,/EstetikHub e Carla/);
 assert.ok(rendered.missing.includes('cpf'));
});

test('os termos de consentimento são sugeridos por procedimento e não duplicam os já assinados',()=>{
 const templates=[
  {id:'t-botox',version:1,name:'Consentimento — Botox',category:'consent',active:true,procedureKeys:['botox']},
  {id:'t-filler',version:1,name:'Consentimento — Preenchimento',category:'consent',active:true,procedureKeys:['filler']},
 ];
 const documents=[{data:{category:'consent',status:'signed',templateId:'t-filler',procedureKeys:['filler']}}];
 const suggested=suggestConsentTerms({contractedProcedureKeys:['botox','filler'],templates,documents});
 assert.deepEqual(suggested.map(row=>row.templateId),['t-botox']);
 const none=suggestConsentTerms({contractedProcedureKeys:['botox'],templates:[{id:'t-botox',version:1,name:'X',category:'consent',active:false,procedureKeys:['botox']}],documents:[]});
 assert.deepEqual(none,[]);
});

test('a anamnese valida respostas, exige obrigatórias e extrai alertas sem diagnosticar',()=>{
 const template=validateDocumentTemplate({name:'Anamnese',category:'anamnesis',body:'x',questions:[
  {id:'q1',text:'Você tem alguma alergia?',type:'yes-no',required:true},
  {id:'q2',text:'Quais alergias? Liste separadas por ;',type:'open',required:false,dependsOn:{questionId:'q1',value:'sim'}},
  {id:'q3',text:'Medicamentos em uso',type:'open',required:false},
 ]});
 const responses=validateAnamnesisResponses(template,[
  {questionId:'q1',answer:'sim'},{questionId:'q2',answer:'Dipirona; Amoxicilina'},{questionId:'q3',answer:'Nenhum'},
 ]);
 assert.equal(responses.length,3);
 const alerts=anamnesisAlertsFromResponses(responses);
 assert.deepEqual(alerts.allergies,['Dipirona','Amoxicilina']);
 assert.deepEqual(alerts.medications,[]);
 assert.throws(()=>validateAnamnesisResponses(template,[{questionId:'q3',answer:'x'}]),/obrigatória/);
 assert.throws(()=>validateAnamnesisResponses(template,[{questionId:'q1',answer:'sim'},{questionId:'q1',answer:'não'}]),/uma só vez/);
});

test('a autorização de imagem é independente por finalidade e a recusa publicitária não impede o atendimento',()=>{
 const auth=validateImageAuthorization({purposes:{clinical:'granted',social:'refused',advertising:'refused',beforeAfter:'pending'}});
 assert.equal(auth.purposes.clinical,'granted');
 assert.equal(auth.purposes.advertising,'refused');
 assert.equal(auth.purposes.classes,'pending');
 assert.equal(IMAGE_PURPOSES.length,7);assert.equal(auth.purposes.website,'pending');assert.deepEqual(IMAGE_PURPOSES.map(([id])=>id),['clinical','social','website','before-after','advertising','classes','scientific']);
 assert.throws(()=>validateImageAuthorization({purposes:{clinical:'talvez'}}),/finalidade/);
});

test('a assinatura presencial exige conferência de identidade, foto ou alternativa, desenho e aceite',()=>{
 const doc=validatePatientDocument({...buildContractDocument({patient,clinic,contract,planning,template:contractTemplate,today}),status:'awaiting-signature'});
 const base={name:'Carla Fictícia',document:'12345678901',professionalName:'Dra. Geane Lelis',selfieData:'data:image/jpeg;base64,'+'S'.repeat(3000),signatureData:'data:image/png;base64,'+'A'.repeat(200),acceptance:true};
 assert.throws(()=>applyDocumentSignature(doc,{...base,identityConfirmed:false,photoCaptured:true},{today}),/conferência presencial/);
 assert.throws(()=>applyDocumentSignature(doc,{...base,identityConfirmed:true,selfieData:undefined},{today}),/selfie da paciente/);
 assert.throws(()=>applyDocumentSignature(doc,{...base,identityConfirmed:true,photoCaptured:true,acceptance:false},{today}),/manifestação expressa/);
 assert.throws(()=>applyDocumentSignature(doc,{...base,identityConfirmed:true,photoCaptured:true,signatureData:''},{today}),/Assine na área/);
 const {data,evidence}=applyDocumentSignature(doc,{...base,identityConfirmed:true,photoCaptured:true},{today,ip:'127.0.0.1',userAgent:'tablet-clinica'});
 assert.equal(data.status,'partially-signed');
 assert.equal(data.signatures.length,1);
 assert.match(data.signatures[0].hash,/^[a-f0-9]{64}$/);
 assert.equal(data.verificationCode,null);
 assert.equal(evidence.signatory.documentMasked,'***.456.789-**');
 assert.equal(evidence.note,'IP, fotografia e assinatura desenhada, isoladamente, não comprovam definitivamente a identidade.');
 const second=applyDocumentSignature({...data,id:'doc-1'},{name:'Dra. Geane Lelis',document:'CRBM-MG 12345',role:'professional',identityConfirmed:true,photoCaptured:true,professionalName:'Dra. Geane Lelis',signatureData:'data:image/png;base64,'+'B'.repeat(200),acceptance:true},{today});
 assert.equal(second.data.status,'signed');
 assert.match(second.data.verificationCode,/^EST-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/);
 assert.throws(()=>applyDocumentSignature(second.data,{...base,identityConfirmed:true,photoCaptured:true},{today}),/já está assinado/);
});

test('a assinatura antiga nunca é reutilizada: cada documento pede o desenho de novo',()=>{
 const doc=validatePatientDocument({...buildContractDocument({patient,clinic,contract,planning,template:contractTemplate,today}),status:'awaiting-signature'});
 assert.throws(()=>applyDocumentSignature(doc,{name:'Carla Fictícia',document:'12345678901',identityConfirmed:true,selfieData:'data:image/jpeg;base64,'+'S'.repeat(3000),professionalName:'Dra. Geane Lelis',acceptance:true},{today}),/Assine na área/);
});

test('o hash é determinístico e o código de verificação deriva dele',()=>{
 const hash=documentHash({body:'Contrato',fields:{total:'R$ 100,00'}});
 assert.equal(hash,documentHash({body:'Contrato',fields:{total:'R$ 100,00'}}));
 assert.match(hash,/^[a-f0-9]{64}$/);
 const code=verificationCodeFor('doc-1',hash);
 assert.equal(code,verificationCodeFor('doc-1',hash));
 assert.notEqual(code,verificationCodeFor('doc-2',hash));
});

test('a verificação pública não expõe foto, dados clínicos nem CPF completo',()=>{
 const doc=validatePatientDocument({...buildContractDocument({patient,clinic,contract,planning,template:contractTemplate,today}),status:'awaiting-signature'});
 const signed=applyDocumentSignature({...doc,id:'doc-1'},{name:'Carla Fictícia',document:'12345678901',identityConfirmed:true,selfieData:'data:image/jpeg;base64,'+'S'.repeat(3000),professionalName:'Dra. Geane Lelis',signatureData:'data:image/png;base64,'+'A'.repeat(200),acceptance:true},{today});
 const professional=applyDocumentSignature(signed.data,{name:'Dra. Geane Lelis',document:'CRBM-MG 12345',role:'professional',identityConfirmed:true,photoCaptured:true,professionalName:'Dra. Geane Lelis',signatureData:'data:image/png;base64,'+'B'.repeat(200),acceptance:true},{today});
 const result=verifyDocumentCode(professional.data.verificationCode,[{id:'doc-1',data:professional.data}]);
 assert.equal(result.title,'Contrato — Rejuvenescimento Global — mandíbula e lábios');
 assert.equal(result.signatoryName,'Dra. Geane Lelis');
 assert.equal(result.signatoryDocumentMasked,'***2345');
 assert.equal(result.hash,professional.data.hash);
 assert.ok(!('body' in result)&&!('photo' in result)&&!('responses' in result));
 assert.throws(()=>verifyDocumentCode('EST-0000-0000-0000',[{id:'doc-1',data:professional.data}]),/Nenhum documento assinado/);
 assert.throws(()=>verifyDocumentCode('codigo',[]),/formato EST/);
});

test('o link remoto tem código de uso único, expira e abrir não é assinar',()=>{
 const link=createRemoteLink({channel:'whatsapp',contact:'31987654321',daysValid:7,today});
 assert.equal(link.status,'active');
 assert.equal(link.expiresOn,'2026-11-15');
 assert.match(link.code,/^\d{6}$/);
 const doc=validatePatientDocument({...buildContractDocument({patient,clinic,contract,planning,template:contractTemplate,today}),remoteLink:link});
 assert.equal(remoteLinkExpired(doc,today),false);
 assert.equal(remoteLinkExpired(doc,'2026-11-16'),true);
 assert.throws(()=>consumeRemoteLink(doc,{token:link.token,code:'000000',today}),/Código de uso único inválido/);
 const consumed=consumeRemoteLink(doc,{token:link.token,code:link.code,today});
 assert.equal(consumed.remoteLink.status,'used');
 assert.throws(()=>consumeRemoteLink(consumed,{token:link.token,code:link.code,today}),/já foi utilizado/);
 const expiredDoc=validatePatientDocument({...buildContractDocument({patient,clinic,contract,planning,template:contractTemplate,today}),remoteLink:{...link,expiresOn:'2026-11-01'}});
 assert.throws(()=>consumeRemoteLink(expiredDoc,{token:link.token,code:link.code,today:'2026-11-08'}),/expirou/);
});

test('a assinatura física registra data, conferência e anexo sem atribuir evidências eletrônicas',()=>{
 const doc=validatePatientDocument(buildContractDocument({patient,clinic,contract,planning,template:contractTemplate,today}));
 const signed=applyPhysicalSignature({...doc,id:'doc-1'},{signedOn:'2026-11-07',checkedBy:'Dra. Geane Lelis',attachmentName:'contrato-assinado.pdf',name:'Carla Fictícia'},{today});
 assert.equal(signed.status,'partially-signed');
 assert.equal(signed.modality,'physical');
 assert.equal(signed.signatures[0].method,'assinatura física digitalizada');
 assert.equal(signed.signatures[0].ip,'não aplicável');
 assert.throws(()=>applyPhysicalSignature(doc,{signedOn:'2026-11-09',checkedBy:'Dra. Geane Lelis',attachmentName:'x.pdf'},{today}),/data real/);
});

test('o termo aditivo preserva o original e vincula as alterações',()=>{
 const original={id:'doc-1',title:'Contrato — Carla',signatories:[{role:'patient',name:'Carla',status:'signed'}]};
 const addendum=buildAddendumDocument({original,changes:[{description:'Prorrogar o prazo de execução para 30/06/2027.',field:'executionDeadline',before:'2027-04-26',after:'2027-06-30'}],today});
 assert.equal(addendum.category,'addendum');
 assert.equal(addendum.originalDocumentId,'doc-1');
 assert.equal(addendum.signatories[0].status,'pending');
 assert.match(addendum.body,/Prorrogar o prazo de execução/);
 assert.throws(()=>buildAddendumDocument({original,changes:[],today}),/ao menos uma alteração/);
});

test('na ficha, o bloco de pendências identifica anamnese, contrato, termos, imagem e orientações',()=>{
 const items=documentPendingItems({
  documents:[
   {id:'d1',archived:false,data:{category:'contract',status:'awaiting-signature',title:'Contrato — Carla'}},
   {id:'d2',archived:false,data:{category:'consent',status:'signed',templateId:'t-filler',procedureKeys:['filler'],signatures:[{role:'patient',signedOn:'2026-10-26'}]}},
  ],
  authorizations:[], anamnesis:null,
  contracts:[{items:[{procedureKey:'filler',name:'Preenchimento labial'},{procedureKey:'botox',name:'Botox'}]}],
  plans:[], appointments:[{id:'a1',data:{title:'Botox',status:'confirmed',scheduledOn:'2026-11-10'}}], today, scope:'chart',
 });
 const kinds=items.map(item=>item.kind);
 assert.ok(kinds.includes('anamnesis'));
 assert.ok(kinds.includes('contract'));
 assert.ok(kinds.includes('consent'));
 assert.ok(kinds.includes('image-authorization'));
 assert.ok(kinds.includes('guidance'));
 assert.ok(items.find(item=>item.kind==='consent'&&item.label.includes('botox')));
 assert.ok(!items.find(item=>item.kind==='consent'&&item.label.includes('filler')));
});

test('a divergência contrato × documento emitido é identificada, sem corrigir em silêncio',()=>{
 const doc=buildContractDocument({patient,clinic,contract,planning,template:contractTemplate,today});
 assert.deepEqual(checkContractDivergences(doc,contract),[]);
 const divergences=checkContractDivergences(doc,{...contract,total:6000,terms:{endOn:'2027-06-30'}});
 assert.equal(divergences.length,2);
 assert.ok(divergences.some(row=>row.field==='total'));
 assert.ok(divergences.some(row=>row.field==='executionDeadline'));
});

test('a sessão única reúne vários documentos com aceite próprio por documento',()=>{
 const session=validateSignatureSession({
  title:'Sessão de assinatura — Carla', mode:'presential',
  documentIds:['30000000-0000-4000-8000-000000000010','30000000-0000-4000-8000-000000000011'],
  signatory:{name:'Carla Fictícia',document:'12345678901'},
  professional:{name:'Dra. Geane Lelis'},
 });
 assert.equal(session.status,'open');
 assert.equal(session.documentIds.length,2);
 assert.throws(()=>validateSignatureSession({title:'X',mode:'presential',documentIds:[],signatory:{name:'Carla'}}),/documentos desta sessão/);
});

test('documento assinado preserva o corpo congelado e a validação impede assinatura sem evidência',()=>{
 assert.throws(()=>validatePatientDocument({title:'Contrato',category:'contract',status:'signed',body:'x',signatures:[]}),/ao menos uma assinatura/);
 const doc=validatePatientDocument({title:'Termo',category:'consent',status:'draft',body:'Texto do termo.',signatories:[{role:'patient',name:'Carla',status:'pending'}]});
 assert.equal(doc.status,'draft');
 assert.equal(doc.signatures.length,0);
});

test('a autorização de imagem preserva situação, quem assinou e auditoria',()=>{
 const auth=validateImageAuthorization({
  purposes:{clinical:'granted',social:'refused','before-after':'granted',advertising:'refused',classes:'pending',scientific:'pending'},
  status:'active',signedOn:'2026-10-26',expiresOn:'2028-10-26',signedBy:'Carla Fictícia',notes:'Autoriza uso clínico e antes/depois; recusa redes sociais e publicidade.',
  audit:[{on:'2026-10-26',by:'Equipe',action:'autorizacao-imagem',note:'Registrada por finalidade.'}],
 });
 assert.equal(auth.status,'active');
 assert.equal(auth.signedBy,'Carla Fictícia');assert.equal(auth.expiresOn,'2028-10-26');assert.throws(()=>validateImageAuthorization({purposes:{clinical:'granted'},signedOn:'2026-10-26',expiresOn:'2026-10-25'}),/validade/);
 assert.equal(auth.purposes.social,'refused');
 assert.equal(auth.audit.length,1);
 const revoked=validateImageAuthorization({...auth,status:'revoked',revokedOn:'2026-11-08',revokedReason:'Mudou de ideia'});
 assert.equal(revoked.status,'revoked');
 assert.equal(revoked.revokedReason,'Mudou de ideia');
 assert.throws(()=>validateImageAuthorization({purposes:{clinical:'granted'},status:'invalid'}),/situação da autorização/);
});


test('ajustes jurídicos: imagem específica, retorno registrado e TCLEs com colaboração',()=>{
 const templates=defaultDocumentTemplates();
 const image=templates.find(row=>row.id==='tpl-image-authorization');
 assert.equal(image.version,4);
 for(const phrase of ['Instagram da clínica (@geanelelis)','Site da clínica','Materiais de divulgação da clínica','Destino respondido Não não está autorizado','Registro e acompanhamento clínico (prontuário) — obrigatório','Você autoriza o uso da sua imagem no Instagram','Prazo e revogação','revogação vale para usos futuros','já publicado de boa-fé','respaldo clínico'])assert.match(image.body,new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
 assert.doesNotMatch(image.body,/gratuito e definitivo|sem restrição de prazo|quaisquer materiais|qualquer mídia/);
 const consents=templates.filter(row=>row.category==='consent');
 assert.equal(consents.length,10);
 for(const template of consents){
  for(const phrase of ['Efeitos esperados, intercorrências e dever de colaboração','não significam erro profissional','dever de colaboração da paciente','WhatsApp (31) 99312-6906','Retorno programado','agendado, sempre que possível, no dia do procedimento','registrará as ofertas feitas','encerra-se o retorno programado','não afasta o dever de assistência'])assert.ok(template.body.includes(phrase),template.id+' sem: '+phrase);
 }
 const botox=templates.find(row=>row.id==='tpl-consent-botox');
 assert.match(botox.body,/entre 15 e 30 dias/);assert.match(botox.body,/após 30 dias, o retorno não será realizado/);
 const contract=templates.find(row=>row.id==='tpl-contract');
 assert.equal(contract.version,4);
 for(const phrase of ['QUADRO-RESUMO DA CONTRATAÇÃO','Forma e condições de pagamento:','Condições específicas da contratação (se houver):','multa compensatória de 10% (dez por cento), exclusivamente sobre o saldo a devolver','prazo mínimo legal de 20 anos','finalidade e prazo serão especificados no respectivo Termo de Consentimento Livre e Esclarecido (TCLE)'])assert.ok(contract.body.includes(phrase),'contrato sem: '+phrase);
 const guidance=templates.filter(row=>['post-guidance','pre-guidance'].includes(row.category));
 assert.equal(guidance.length,12);
 for(const template of guidance)assert.ok(template.body.includes('Canal para adversidades e intercorrências: comunique a clínica imediatamente pelo WhatsApp (31) 99312-6906'),template.id);
});

test('ciclo anual: anamnese e termo valem 1 ano da assinatura, com aviso de vencimento',()=>{
 assert.equal(addOneYear('2026-02-28'),'2027-02-28');
 assert.equal(addOneYear('2028-02-29'),'2029-02-28');
 const documents=[
  {id:'a1',archived:false,created_at:'2025-12-20T12:00:00Z',data:{category:'anamnesis',status:'signed',title:'Anamnese',signatures:[{role:'patient',signedOn:'2025-12-20'}]}},
  {id:'c1',archived:false,created_at:'2025-12-20T12:00:00Z',data:{category:'consent',status:'signed',title:'Termo — Botox',templateId:'t-botox',procedureKeys:['botox'],signatures:[{role:'patient',signedOn:'2025-12-20'}]}},
 ];
 const expiring=annualDocumentCycle({documents,procedureKeys:['botox','filler'],today:'2026-12-13'});
 assert.equal(expiring.anamnesis.state,'expiring');
 assert.equal(expiring.anamnesis.signedOn,'2025-12-20');
 assert.equal(expiring.anamnesis.expiresOn,'2026-12-20');
 assert.equal(expiring.consents.find(row=>row.procedureKey==='botox').needsTerm,true);
 assert.equal(expiring.consents.find(row=>row.procedureKey==='filler').state,'missing');
 assert.equal(expiring.consents.find(row=>row.procedureKey==='filler').needsTerm,true);
 const expired=annualDocumentCycle({documents,procedureKeys:['botox'],today:'2026-12-21'});
 assert.equal(expired.anamnesis.state,'expired');
 assert.equal(expired.consents[0].state,'expired');
 const current=annualDocumentCycle({documents,procedureKeys:['botox'],today:'2026-06-01'});
 assert.equal(current.anamnesis.state,'current');
 assert.equal(current.consents[0].needsTerm,false);
});

test('termo vencido ou procedimento novo pede termo; vigente não duplica; mudança força renovação',()=>{
 const templates=[
  {id:'t-botox',version:1,name:'Consentimento — Botox',category:'consent',active:true,procedureKeys:['botox']},
  {id:'t-filler',version:1,name:'Consentimento — Preenchimento',category:'consent',active:true,procedureKeys:['filler']},
 ];
 const expired=[{data:{category:'consent',status:'signed',templateId:'t-botox',procedureKeys:['botox'],signatures:[{role:'patient',signedOn:'2025-01-10'}]}}];
 assert.deepEqual(suggestConsentTerms({contractedProcedureKeys:['botox','filler'],templates,documents:expired,today:'2026-12-13'}).map(row=>row.procedureKey),['botox','filler']);
 const current=[{data:{category:'consent',status:'signed',templateId:'t-botox',procedureKeys:['botox'],signatures:[{role:'patient',signedOn:'2026-06-01'}]}}];
 assert.deepEqual(suggestConsentTerms({contractedProcedureKeys:['botox'],templates,documents:current,today:'2026-12-13'}),[]);
 assert.deepEqual(suggestConsentTerms({contractedProcedureKeys:['botox'],templates,documents:current,today:'2026-12-13',forceRenew:true}).map(row=>row.procedureKey),['botox']);
 const awaiting=[...current,{data:{category:'consent',status:'awaiting-signature',templateId:'t-botox',procedureKeys:['botox']}}];
 assert.deepEqual(suggestConsentTerms({contractedProcedureKeys:['botox'],templates,documents:awaiting,today:'2026-12-13',forceRenew:true}),[]);
});

test('na ficha, pendências avisam anamnese e termo vencidos do ciclo anual',()=>{
 const items=documentPendingItems({
  documents:[
   {id:'a1',archived:false,data:{category:'anamnesis',status:'signed',title:'Anamnese',signatures:[{role:'patient',signedOn:'2025-01-10'}]}},
   {id:'c1',archived:false,data:{category:'consent',status:'signed',title:'Termo — Botox',templateId:'t-botox',procedureKeys:['botox'],signatures:[{role:'patient',signedOn:'2025-01-10'}]}},
  ],
  authorizations:[{data:{status:'active'}}],
  anamnesis:{id:'a1',data:{category:'anamnesis',status:'signed'}},
  contracts:[{items:[{procedureKey:'botox',name:'Botox'}]}],
  plans:[],appointments:[],today:'2026-12-13',scope:'chart',
 });
 assert.ok(items.some(item=>item.kind==='anamnesis'&&/vencida/i.test(item.label)));
 assert.ok(items.some(item=>item.kind==='consent'&&/vencido/i.test(item.label)));
});

test('documento da paciente preserva o vínculo do termo com o procedimento',()=>{
 const doc=validatePatientDocument({category:'consent',title:'TCLE — Botox',status:'awaiting-signature',procedureKeys:['botox','botox'],body:'Termo.',signatories:[{role:'patient',name:'Carla Fictícia',status:'pending'}],signatures:[]});
 assert.deepEqual(doc.procedureKeys,['botox']);
 assert.throws(()=>validatePatientDocument({category:'consent',title:'TCLE',status:'draft',procedureKeys:[''],body:'x'}),/procedimentos deste termo/);
});
