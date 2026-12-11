// Documentos da paciente + EstetikSign (§05, Geane 10/12/2026).
// A integração obrigatória com a Clicksign (§15–17 do descritivo 05) foi
// SUBSTITUÍDA pelo EstetikSign nativo: o sistema não depende de plataforma
// externa para assinar. Onde o descritivo diz "Clicksign", lê-se EstetikSign.
// Regras centrais: documentos nascem dos registros compartilhados
// (Planejamento/Financeiro/Prontuário) sem recadastro e sem duplicidade;
// emitir um documento nunca cria movimentação financeira; um documento
// assinado nunca é alterado em silêncio — alteração gera nova versão ou
// termo aditivo; a assinatura presencial não exige telefone ou e-mail
// pessoal da paciente; a fotografia de identificação não é reconhecimento
// biométrico automatizado; nada aqui é apresentado como ICP-Brasil ou
// assinatura qualificada.
import {createHash,randomUUID} from 'node:crypto';
import '../public/documents-lib.js';

const {DOCUMENT_CATEGORIES, DOCUMENT_CATEGORY_IDS, documentCategoryLabel, DOCUMENT_STATUSES, DOCUMENT_STATUS_IDS, documentStatusLabel, DOCUMENT_PENDING_STATUSES, DOCUMENT_SIGNABLE_STATUSES, IMAGE_PURPOSES, imagePurposeLabel, IMAGE_AUTHORIZATION_STATES, SIGNATORY_ROLES, signatoryRoleLabel, SIGNATURE_MODALITIES, signatureModalityLabel, DOCUMENT_FIELD_SOURCES, DOCUMENT_FIELD_LABELS, documentTemplateFields, resolveDocumentFields, renderDocumentBody, validateDocumentTemplate, buildContractDocument, PARTIAL_CONTRACT_CLAUSE, buildAddendumDocument, suggestConsentTerms, ANAMNESIS_ALERT_FIELDS, validateAnamnesisResponses, anamnesisAlertsFromResponses, validateOrientationDelivery, validateImageAuthorization, validatePatientDocument, validateSignatureSession, consumeRemoteLink, remoteLinkExpired, documentPendingItems, checkContractDivergences, validateDocumentAction, stable, plain, fail, required, uuid, day, optionalDay, decimal, string, own, optionalText, maskDocument, fmtDay, moneyBRL, formatFieldValue} = globalThis.GeaneDocumentsLib;

export {DOCUMENT_CATEGORIES, DOCUMENT_CATEGORY_IDS, documentCategoryLabel, DOCUMENT_STATUSES, DOCUMENT_STATUS_IDS, documentStatusLabel, DOCUMENT_PENDING_STATUSES, DOCUMENT_SIGNABLE_STATUSES, IMAGE_PURPOSES, imagePurposeLabel, IMAGE_AUTHORIZATION_STATES, SIGNATORY_ROLES, signatoryRoleLabel, SIGNATURE_MODALITIES, signatureModalityLabel, DOCUMENT_FIELD_SOURCES, DOCUMENT_FIELD_LABELS, documentTemplateFields, resolveDocumentFields, renderDocumentBody, validateDocumentTemplate, buildContractDocument, PARTIAL_CONTRACT_CLAUSE, buildAddendumDocument, suggestConsentTerms, ANAMNESIS_ALERT_FIELDS, validateAnamnesisResponses, anamnesisAlertsFromResponses, validateOrientationDelivery, validateImageAuthorization, validatePatientDocument, validateSignatureSession, consumeRemoteLink, remoteLinkExpired, documentPendingItems, checkContractDivergences, validateDocumentAction};

// Modelos padrão da clínica (§05): os 7 modelos embutidos, com ids estáveis
// para os documentos já gerados continuarem vinculados ao modelo.
// A persistência de modelos personalizados ainda não existe em produção
// (a prévia guarda os modelos só em memória, sem tabela no banco); até
// ela existir, a lista é esta e a criação/edição/arquivamento de modelos
// devolve uma mensagem clara em vez de 404. Não criar tabela nova aqui.
const DEFAULT_DOCUMENT_TEMPLATES=[
 {
  "name": "Contrato de prestação de serviços estéticos",
  "category": "contract",
  "description": "",
  "header": "Clínica Geane · EstetikHub",
  "footer": "EstetikHub — Sua clínica, em um só lugar.",
  "logoText": "EstetikHub",
  "body": "Contrato de prestação de serviços estéticos\n\nContratante: {{name}} ({{document}}), doravante PACIENTE.\nContratada: {{clinicTradeName}} — {{clinicName}}, doravante CLÍNICA.\n\nServiços contratados: {{contractedItems}}.\nValor total: {{total}}.\nForma de pagamento: {{paymentMethod}}.\nParcelamento: {{installments}} parcelas de {{installmentAmount}}.\nPrazo de execução: até {{executionDeadline}}.\n\nO presente contrato registra os serviços efetivamente contratados nesta etapa. Serviços planejados e não contratados ({{notContractedItems}}) podem ser contratados depois, sem obrigação.",
  "clauses": [
   {
    "id": "c1",
    "title": "Objeto",
    "text": "Prestação dos serviços estéticos contratados, conforme o planejamento clínico aprovado.",
    "optional": false
   },
   {
    "id": "c2",
    "title": "Prazo de execução",
    "text": "Os serviços serão executados dentro do prazo de execução registrado, salvo reagendamento combinado.",
    "optional": false
   },
   {
    "id": "c3",
    "title": "Cancelamento",
    "text": "O cancelamento segue as condições combinadas na contratação, com registro por escrito.",
    "optional": false
   },
   {
    "id": "c4",
    "title": "Substituição e transferência",
    "text": "A substituição de procedimentos ou a transferência para outra pessoa segue avaliação clínica e registro por escrito.",
    "optional": true
   },
   {
    "id": "c5",
    "title": "Obrigações da paciente",
    "text": "Comparecer aos agendamentos, seguir as orientações pré e pós-procedimento e informar alterações de saúde.",
    "optional": false
   }
  ],
  "questions": [],
  "procedureKeys": [],
  "active": true,
  "id": "tpl-contract",
  "version": 1
 },
 {
  "name": "Termo de consentimento — Preenchimento com ácido hialurônico",
  "category": "consent",
  "description": "",
  "header": "Clínica Geane · EstetikHub",
  "footer": "EstetikHub — Sua clínica, em um só lugar.",
  "logoText": "EstetikHub",
  "body": "Termo de consentimento informado\n\nEu, {{name}}, declaro que recebi as informações sobre o preenchimento com ácido hialurônico, incluindo benefícios, riscos, cuidados pré e pós-procedimento e alternativas. Autorizo a realização do procedimento conforme o planejamento clínico.",
  "clauses": [
   {
    "id": "c1",
    "title": "Riscos e cuidados",
    "text": "Inchaço, hematoma e sensibilidade local são comuns e transitórios. Seguir as orientações pós-procedimento reduz os riscos.",
    "optional": false
   }
  ],
  "questions": [],
  "procedureKeys": [
   "filler"
  ],
  "active": true,
  "id": "tpl-consent-filler",
  "version": 1
 },
 {
  "name": "Termo de consentimento — Botox",
  "category": "consent",
  "description": "",
  "header": "Clínica Geane · EstetikHub",
  "footer": "EstetikHub — Sua clínica, em um só lugar.",
  "logoText": "EstetikHub",
  "body": "Termo de consentimento informado\n\nEu, {{name}}, declaro que recebi as informações sobre a aplicação de toxina botulínica (Botox), incluindo benefícios, riscos, cuidados pré e pós-procedimento e alternativas. Autorizo a realização do procedimento conforme o planejamento clínico.",
  "clauses": [
   {
    "id": "c1",
    "title": "Riscos e cuidados",
    "text": "Dor leve no local, hematoma e assimetria temporária são possíveis. O efeito é temporário e a duração varia por pessoa.",
    "optional": false
   }
  ],
  "questions": [],
  "procedureKeys": [
   "botox"
  ],
  "active": true,
  "id": "tpl-consent-botox",
  "version": 1
 },
 {
  "name": "Anamnese — avaliação inicial",
  "category": "anamnesis",
  "description": "",
  "header": "Clínica Geane · EstetikHub",
  "footer": "EstetikHub — Sua clínica, em um só lugar.",
  "logoText": "EstetikHub",
  "body": "Anamnese — avaliação inicial da paciente {{name}}.",
  "clauses": [],
  "questions": [
   {
    "id": "q1",
    "text": "Você tem alguma alergia conhecida (medicamentos, látex, alimentos)?",
    "type": "open",
    "required": true
   },
   {
    "id": "q2",
    "text": "Você usa algum medicamento atualmente?",
    "type": "open",
    "required": true
   },
   {
    "id": "q3",
    "text": "Já teve alguma intercorrência em procedimentos estéticos anteriores?",
    "type": "yes-no",
    "required": false
   },
   {
    "id": "q4",
    "text": "Descreva a intercorrência, se houver.",
    "type": "open",
    "required": false,
    "dependsOn": {
     "questionId": "q3",
     "value": "Sim"
    }
   },
   {
    "id": "q5",
    "text": "Você tem alguma condição de saúde que a clínica deva conhecer (ex.: hipertensão, diabetes, gestação)?",
    "type": "open",
    "required": false
   },
   {
    "id": "q6",
    "text": "Você está gestante ou amamentando?",
    "type": "yes-no",
    "required": false
   }
  ],
  "procedureKeys": [],
  "active": true,
  "id": "tpl-anamnesis",
  "version": 1
 },
 {
  "name": "Autorização de uso de imagem",
  "category": "image-authorization",
  "description": "",
  "header": "Clínica Geane · EstetikHub",
  "footer": "EstetikHub — Sua clínica, em um só lugar.",
  "logoText": "EstetikHub",
  "body": "Autorização de uso de imagem\n\nEu, {{name}}, autorizo o uso da minha imagem conforme as finalidades registradas nesta autorização, podendo revogá-la a qualquer momento.",
  "clauses": [],
  "questions": [],
  "procedureKeys": [],
  "active": true,
  "id": "tpl-image-authorization",
  "version": 1
 },
 {
  "name": "Orientações pré-procedimento — Botox",
  "category": "pre-guidance",
  "description": "",
  "header": "Clínica Geane · EstetikHub",
  "footer": "EstetikHub — Sua clínica, em um só lugar.",
  "logoText": "EstetikHub",
  "body": "Orientações pré-procedimento — Botox\n\nEvite anti-inflamatórios e álcool nas 24 horas anteriores. Informe o uso de medicamentos. Chegue com a pele limpa, sem maquiagem na região.",
  "clauses": [],
  "questions": [],
  "procedureKeys": [],
  "active": true,
  "id": "tpl-pre-guidance-botox",
  "version": 1
 },
 {
  "name": "Orientações pós-procedimento — Botox",
  "category": "post-guidance",
  "description": "",
  "header": "Clínica Geane · EstetikHub",
  "footer": "EstetikHub — Sua clínica, em um só lugar.",
  "logoText": "EstetikHub",
  "body": "Orientações pós-procedimento — Botox\n\nNão deite nas 4 horas seguintes. Evite massagem na região por 24 horas. Atividade física leve após 24 horas.",
  "clauses": [],
  "questions": [],
  "procedureKeys": [],
  "active": true,
  "id": "tpl-post-guidance-botox",
  "version": 1
 }
];
export function defaultDocumentTemplates(){
 return DEFAULT_DOCUMENT_TEMPLATES.map(row=>({...validateDocumentTemplate(row),id:row.id,version:row.version}));
}

export function documentHash(body){
 const canonical=JSON.stringify(stable(body));
 return createHash('sha256').update(canonical).digest('hex');
}
export function verificationCodeFor(documentId,hash){
 const digest=createHash('sha256').update(documentId+':'+hash).digest('hex').toUpperCase();
 return 'EST-'+digest.slice(0,4)+'-'+digest.slice(4,8)+'-'+digest.slice(8,12);
}
export function verifyDocumentCode(code,documents=[]){
 const normalized=String(code||'').trim().toUpperCase();
 if(!/^EST-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/.test(normalized))fail('Informe o código de verificação no formato EST-XXXX-XXXX-XXXX.');
 const doc=(documents||[]).find(row=>String(row.data?.verificationCode||'').toUpperCase()===normalized&&row.data?.status==='signed');
 if(!doc)fail('Nenhum documento assinado foi encontrado com este código.',404);
 const signature=(doc.data.signatures||[]).at(-1)||{};
 // Página pública: sem foto, sem dados clínicos, sem CPF completo e sem
 // o conteúdo do documento.
 return {
  code:normalized,title:doc.data.title,category:doc.data.category,
  status:'signed',signedOn:signature.signedOn||null,
  signatoryName:signature.name||'',signatoryDocumentMasked:maskDocument(signature.document||''),
  modality:signature.modality||doc.data.modality||null,hash:doc.data.hash||null,
  clinicName:'Clínica Geane · EstetikHub',
 };
}

// EstetikSign §3–4 — assinatura presencial. Exige: conferência de
// identidade pela profissional, confirmação expressa, assinatura desenhada
// (dedo, mouse ou caneta) e aceite por documento. A assinatura antiga nunca
// é reutilizada automaticamente. A fotografia é evidência de identificação,
// não reconhecimento biométrico.
export function applyDocumentSignature(document,input,{today,now,ip='',userAgent='',actorName='Equipe'}={}){
 if(!own(document)||!own(input))fail('Confira os dados da assinatura.');
 const doc=validatePatientDocument(document);
 if(doc.status==='signed')fail('Este documento já está assinado.');
 if(['cancelled','superseded','archived'].includes(doc.status))fail('Este documento não aceita mais assinaturas.');
 if(!DOCUMENT_SIGNABLE_STATUSES.includes(doc.status)&&doc.status!=='sent')fail('Prepare o documento para assinatura antes de assinar.');
 const role=input.role||'patient';
 const signatory=doc.signatories.find(row=>row.role===role);
 if(!signatory)fail('Este documento não prevê este signatário.');
 if(signatory.status==='signed')fail('Este signatário já assinou este documento.');
 if(!required(input.name,240)||!required(input.document,100))fail('Informe o nome completo e o CPF ou documento de quem assina.');
 if(input.identityConfirmed!==true)fail('Confirme a conferência presencial da identidade antes de assinar.');
 if(input.photoCaptured!==true&&input.documentAlternative!==true)fail('Registre a fotografia de identificação no momento da assinatura ou a alternativa documental.');
 if(!required(input.signatureData,100))fail('Assine na área de assinatura antes de confirmar.');
 if(input.acceptance!==true)fail('A manifestação expressa de concordância é obrigatória para cada documento.');
 if(!required(input.professionalName,240))fail('Informe o profissional que acompanhou a assinatura.');
 if(input.modality&&!SIGNATURE_MODALITIES.some(([id])=>id===input.modality))fail('Confira a modalidade de assinatura.');
 const signedOn=today||new Date().toISOString().slice(0,10);
 const hash=documentHash({body:doc.body,fields:doc.fields,clauses:doc.clauses,templateId:doc.templateId,templateVersion:doc.templateVersion,signatories:doc.signatories.map(row=>({role:row.role,name:row.name}))});
 const signature={
  role,name:input.name.trim(),document:input.document.trim(),
  modality:input.modality||'estetiksign-presential',method:input.modality==='estetiksign-remote'?'link seguro com código de uso único':'conferência presencial com fotografia de identificação',
  signedOn,signedAt:now||new Date().toISOString(),
  ip:ip||'registrado pelo servidor',userAgent:userAgent||'dispositivo da clínica',
  professional:input.professionalName.trim(),photoCaptured:input.photoCaptured===true,documentAlternative:input.documentAlternative===true,
  acceptance:true,signatureData:String(input.signatureData).slice(0,200000),hash,
 };
 const signatures=[...doc.signatures,signature];
 const signatories=doc.signatories.map(row=>row.role===role?{...row,name:input.name.trim(),document:input.document.trim(),status:'signed'}:row);
 const requiredRoles=doc.signatories.filter(row=>row.role!=='witness').map(row=>row.role);
 const allSigned=requiredRoles.every(role=>signatories.find(row=>row.role===role)?.status==='signed');
 const data={
  ...doc,signatures,signatories,
  status:allSigned?'signed':'partially-signed',
  modality:signature.modality,hash,
  verificationCode:allSigned?verificationCodeFor(document.id||'',hash):doc.verificationCode,
  versionHistory:[...doc.versionHistory,{version:(doc.versionHistory.length||0)+1,on:signedOn,by:input.professionalName.trim(),note:`Assinatura de ${input.name.trim()} (${signature.modality==='estetiksign-remote'?'remota':'presencial'}).`}],
  audit:[...doc.audit,{on:signedOn,by:input.professionalName.trim(),action:'assinatura',note:`${input.name.trim()} assinou como ${signatoryRoleLabel(role)}.`}],
 };
 const evidence={
  documentId:document.id||null,title:doc.title,hash,verificationCode:data.verificationCode,
  signatory:{name:signature.name,documentMasked:maskDocument(signature.document),role},
  modality:signature.modality,signedOn,ip:signature.ip,userAgent:signature.userAgent,
  professional:signature.professional,photoCaptured:signature.photoCaptured,
  documentAlternative:signature.documentAlternative,acceptance:true,
  chronology:[{on:signedOn,event:'assinatura registrada'},{on:signedOn,event:'hash calculado'},{on:signedOn,event:'código de verificação emitido'}],
  note:'IP, fotografia e assinatura desenhada, isoladamente, não comprovam definitivamente a identidade.',
 };
 return {data,evidence};
}

// EstetikSign §8 — assinatura remota: link individual e temporário + código
// de uso único enviado a um contato previamente validado. Abrir o link não
// é assinar: só o código + aceite + assinatura concluem.
export function createRemoteLink({channel,contact='',daysValid=7,today}={}){
 if(!['whatsapp','email','link'].includes(channel))fail('Escolha o canal do link de assinatura remota.');
 if(channel!=='link'&&!required(contact,240))fail('Informe o contato validado para enviar o código de uso único.');
 if(!Number.isInteger(daysValid)||daysValid<1||daysValid>30)fail('O link remoto vale de 1 a 30 dias.');
 if(!day(today))fail('Confira a data de hoje.');
 const expires=new Date(today+'T12:00:00');
 expires.setDate(expires.getDate()+daysValid);
 const code=String(Math.floor(100000+Math.random()*900000));
 return {token:randomUUID(),code,expiresOn:expires.toISOString().slice(0,10),channel,contact:contact||'',status:'active',createdOn:today};
}
export function applyPhysicalSignature(document,input,{today}={}){
 if(!own(document)||!own(input))fail('Confira os dados da assinatura física.');
 const doc=validatePatientDocument(document);
 if(doc.status==='signed')fail('Este documento já está assinado.');
 if(['cancelled','superseded','archived'].includes(doc.status))fail('Este documento não aceita mais assinaturas.');
 if(!day(input.signedOn)||input.signedOn>(today||''))fail('Informe a data real da assinatura física.');
 if(!required(input.checkedBy,240))fail('Informe quem conferiu a versão assinada no papel.');
 if(!input.attachmentId&&!input.attachmentName)fail('Anexe a versão digitalizada assinada.');
 const role=input.role||'patient';
 const signatory=doc.signatories.find(row=>row.role===role);
 if(!signatory)fail('Este documento não prevê este signatário.');
 const hash=documentHash({body:doc.body,fields:doc.fields,clauses:doc.clauses,templateId:doc.templateVersion,physical:true});
 const signature={
  role,name:input.name||signatory.name,document:signatory.document||'',
  modality:'physical',method:'assinatura física digitalizada',
  signedOn:input.signedOn,signedAt:input.signedOn+'T12:00:00',
  ip:'não aplicável',userAgent:'papel digitalizado',
  professional:input.checkedBy.trim(),photoCaptured:false,documentAlternative:true,
  acceptance:true,signatureData:'',hash,
 };
 const signatures=[...doc.signatures,signature];
 const signatories=doc.signatories.map(row=>row.role===role?{...row,status:'signed'}:row);
 const requiredRoles=doc.signatories.filter(row=>row.role!=='witness').map(row=>row.role);
 const allSigned=requiredRoles.every(role=>signatories.find(row=>row.role===role)?.status==='signed');
 return {
  ...doc,signatures,signatories,
  status:allSigned?'signed':'partially-signed',modality:'physical',hash,
  verificationCode:allSigned?verificationCodeFor(document.id||'',hash):doc.verificationCode,
  ...(input.attachmentId?{physicalAttachmentId:input.attachmentId}:{}),
  ...(input.attachmentName?{physicalAttachmentName:input.attachmentName}:{}),
  versionHistory:[...doc.versionHistory,{version:(doc.versionHistory.length||0)+1,on:input.signedOn,by:input.checkedBy.trim(),note:'Versão física assinada anexada e conferida.'}],
  audit:[...doc.audit,{on:input.signedOn,by:input.checkedBy.trim(),action:'assinatura-fisica',note:'Assinatura física conferida e anexada.'}],
 };
}

// §24 — bloco de pendências: o que falta preparar para os tratamentos
// atuais. A autorização publicitária nunca bloqueia atendimento; a
// cobrança financeira nunca é automática (só aviso para conferência).
