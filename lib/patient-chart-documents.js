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

const {DOCUMENT_CATEGORIES, DOCUMENT_CATEGORY_IDS, documentCategoryLabel, PROCEDURE_LABELS, normalizeProcedureKey, procedureLabel, DOCUMENT_STATUSES, DOCUMENT_STATUS_IDS, documentStatusLabel, documentDisplayStatusLabel,pendingSignatoryRoles,professionalSignaturePending, DOCUMENT_PENDING_STATUSES, DOCUMENT_SIGNABLE_STATUSES, IMAGE_PURPOSES, imagePurposeLabel, IMAGE_PURPOSE_QUESTIONS, imagePurposeQuestion, IMAGE_CLINICAL_MANDATORY, IMAGE_AUTHORIZATION_STATES, SIGNATORY_ROLES, signatoryRoleLabel, SIGNATURE_MODALITIES, signatureModalityLabel, isEmptySignaturePlaceLine, stripEmptySignaturePlaceLines, documentDisplayBody, formatSignatureDateTime, signaturePlaceLabel, signatureEvidenceLines, documentSignatureBlockText, DOCUMENT_FIELD_SOURCES, DOCUMENT_FIELD_LABELS, documentTemplateFields, resolveDocumentFields, renderDocumentBody, validateDocumentTemplate, defaultDocumentTemplates, buildContractDocument, groupContractControlsByDay, whatsappHref, normalizeWhatsappPhone, CONTRACT_MANUAL_FIELDS, applyContractFieldLines, isDuplicateContractTitle, refreshLegacyContract, cleanSpecificConditions, detectManualFieldOccurrences, isManualFieldsTemplate, isManualFieldsDocument, manualFieldLabel, buildManualFieldsDocument, applyManualFields, PARTIAL_CONTRACT_CLAUSE, buildAddendumDocument, suggestConsentTerms,duplicateDocumentKey,duplicateDocumentGroups,dedupedCycleDocuments,DOCUMENT_DEDUP_UNSIGNED_STATUSES,DOCUMENT_DELETE_UNSIGNED_STATUSES,deletableUnsignedDocument, addOneYear, documentSignedOn, annualDocumentStatus, annualDocumentCycle, ANAMNESIS_ALERT_FIELDS, validateAnamnesisResponses, anamnesisAlertsFromResponses, validateOrientationDelivery, validateImageAuthorization, IMAGE_TERM_OPTIONS, imageTermLabel, imageTermExpiresOn, markImageTermBody, buildImageAuthorizationDocument, imageAuthorizationStatus, validatePatientDocument, validateSignatureSession, consumeRemoteLink, remoteLinkExpired, documentPendingItems, SIGNATURE_PENDING_KINDS, checkContractDivergences, validateDocumentAction, HISTORICAL_DOCUMENT_CATEGORIES, HISTORICAL_DOCUMENT_CATEGORY_IDS, historicalDocumentCategoryLabel, HISTORICAL_SOURCE_SYSTEMS, HISTORICAL_SOURCE_SYSTEM_IDS, historicalSourceSystemLabel, HISTORICAL_SIGNATURE_STATUSES, historicalSignatureStatusLabel, HISTORICAL_SIGNATURE_METHODS, historicalSignatureMethodLabel, HISTORICAL_METADATA_FIELDS, isHistoricalDocumentData, validateHistoricalDocumentMetadata, historicalDocumentDedupKeys, groupHistoricalDocuments, historicalCycleNotes, stable, plain, fail, required, uuid, day, optionalDay, decimal, string, own, optionalText, maskDocument, fmtDay, moneyBRL, formatFieldValue} = globalThis.GeaneDocumentsLib;

export {DOCUMENT_CATEGORIES, DOCUMENT_CATEGORY_IDS, documentCategoryLabel, PROCEDURE_LABELS, normalizeProcedureKey, procedureLabel, DOCUMENT_STATUSES, DOCUMENT_STATUS_IDS, documentStatusLabel, documentDisplayStatusLabel,pendingSignatoryRoles,professionalSignaturePending, DOCUMENT_PENDING_STATUSES, DOCUMENT_SIGNABLE_STATUSES, IMAGE_PURPOSES, imagePurposeLabel, IMAGE_PURPOSE_QUESTIONS, imagePurposeQuestion, IMAGE_CLINICAL_MANDATORY, IMAGE_AUTHORIZATION_STATES, SIGNATORY_ROLES, signatoryRoleLabel, SIGNATURE_MODALITIES, signatureModalityLabel, isEmptySignaturePlaceLine, stripEmptySignaturePlaceLines, documentDisplayBody, formatSignatureDateTime, signaturePlaceLabel, signatureEvidenceLines, documentSignatureBlockText, DOCUMENT_FIELD_SOURCES, DOCUMENT_FIELD_LABELS, documentTemplateFields, resolveDocumentFields, renderDocumentBody, validateDocumentTemplate, defaultDocumentTemplates, buildContractDocument, groupContractControlsByDay, whatsappHref, normalizeWhatsappPhone, CONTRACT_MANUAL_FIELDS, applyContractFieldLines, isDuplicateContractTitle, refreshLegacyContract, cleanSpecificConditions, detectManualFieldOccurrences, isManualFieldsTemplate, isManualFieldsDocument, manualFieldLabel, buildManualFieldsDocument, applyManualFields, PARTIAL_CONTRACT_CLAUSE, buildAddendumDocument, suggestConsentTerms,duplicateDocumentKey,duplicateDocumentGroups,dedupedCycleDocuments,DOCUMENT_DEDUP_UNSIGNED_STATUSES,DOCUMENT_DELETE_UNSIGNED_STATUSES,deletableUnsignedDocument, addOneYear, documentSignedOn, annualDocumentStatus, annualDocumentCycle, ANAMNESIS_ALERT_FIELDS, validateAnamnesisResponses, anamnesisAlertsFromResponses, validateOrientationDelivery, validateImageAuthorization, IMAGE_TERM_OPTIONS, imageTermLabel, imageTermExpiresOn, markImageTermBody, buildImageAuthorizationDocument, imageAuthorizationStatus, validatePatientDocument, validateSignatureSession, consumeRemoteLink, remoteLinkExpired, documentPendingItems, SIGNATURE_PENDING_KINDS, checkContractDivergences, validateDocumentAction, HISTORICAL_DOCUMENT_CATEGORIES, HISTORICAL_DOCUMENT_CATEGORY_IDS, historicalDocumentCategoryLabel, HISTORICAL_SOURCE_SYSTEMS, HISTORICAL_SOURCE_SYSTEM_IDS, historicalSourceSystemLabel, HISTORICAL_SIGNATURE_STATUSES, historicalSignatureStatusLabel, HISTORICAL_SIGNATURE_METHODS, historicalSignatureMethodLabel, HISTORICAL_METADATA_FIELDS, isHistoricalDocumentData, validateHistoricalDocumentMetadata, historicalDocumentDedupKeys, groupHistoricalDocuments, historicalCycleNotes};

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
  selfieRegistered:(doc.data.signatures||[]).some(row=>row.role==='patient'&&row.selfieHash),
  clinicName:'Clínica Geane · EstetikHub',
 };
}

// Selfie da paciente no momento de assinar (Geane, 17/12/2026): prova
// de quem estava ali, guardada junto da assinatura no documento — não é
// divulgação, não é reconhecimento biométrico e nunca vai para a página
// pública de verificação. A foto chega já reduzida pelo aparelho
// (JPEG até ~640px); aqui só conferimos formato/tamanho e calculamos o
// hash dela, para qualquer troca posterior ser detectável.
export const SELFIE_DATA_RE=/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
export function validateSelfieData(value){
 if(typeof value!=='string'||value.length<2000||value.length>900000||!SELFIE_DATA_RE.test(value))fail('Tire a selfie da paciente no momento de assinar para concluir.');
 return value;
}
export function selfieHashFor(value){return createHash('sha256').update(String(value)).digest('hex');}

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
 // Paciente: selfie de verdade, obrigatória — caixinha marcada sem foto
 // não vale mais. Profissional assina depois, sem repetir a selfie dela.
 const selfieData=role==='patient'?validateSelfieData(input.selfieData):(input.selfieData?validateSelfieData(input.selfieData):null);
 const selfieHash=selfieData?selfieHashFor(selfieData):null;
 // A assinatura desenhada é um data URL de PNG (milhares de caracteres):
 // o mínimo é 100, não o máximo — com required(...,100) toda assinatura
 // real era recusada no servidor.
 if(typeof input.signatureData!=='string'||input.signatureData.length<100)fail('Assine na área de assinatura antes de confirmar.');
 if(input.acceptance!==true)fail('A manifestação expressa de concordância é obrigatória para cada documento.');
 if(!required(input.professionalName,240))fail('Informe o profissional que acompanhou a assinatura.');
 if(input.modality&&!SIGNATURE_MODALITIES.some(([id])=>id===input.modality))fail('Confira a modalidade de assinatura.');
 const signedOn=today||new Date().toISOString().slice(0,10);
 const hash=documentHash({body:doc.body,fields:doc.fields,clauses:doc.clauses,templateId:doc.templateId,templateVersion:doc.templateVersion,signatories:doc.signatories.map(row=>({role:row.role,name:row.name}))});
 const signature={
  role,name:input.name.trim(),document:input.document.trim(),
  modality:input.modality||'estetiksign-presential',method:input.modality==='estetiksign-remote'?'link seguro com código de uso único':'conferência presencial com fotografia de identificação',
  signedOn,signedAt:now||new Date().toISOString(),
  // Local/canal com fonte real (30/12/2026): presencial é na clínica em
  // Viçosa/MG; remota guarda só o canal do link — cidade nunca inventada.
  place:(input.modality||'estetiksign-presential')==='estetiksign-presential'?'na clínica, em Viçosa/MG':(String(input.place||'').trim()||null),
  channel:input.channel||doc.remoteLink?.channel||null,
  ip:ip||'registrado pelo servidor',userAgent:userAgent||'dispositivo da clínica',
  professional:input.professionalName.trim(),photoCaptured:!!selfieData,documentAlternative:!selfieData&&input.documentAlternative===true,
  ...(selfieData?{selfieData,selfieHash,selfieCapturedAt:now||new Date().toISOString()}:{}),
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
  audit:[...doc.audit,{on:signedOn,by:input.professionalName.trim(),action:'assinatura',note:`${input.name.trim()} assinou como ${signatoryRoleLabel(role)}${selfieData?' com selfie registrada no momento da assinatura':''}.`}],
 };
 const evidence={
  documentId:document.id||null,title:doc.title,hash,verificationCode:data.verificationCode,
  signatory:{name:signature.name,documentMasked:maskDocument(signature.document),role},
  modality:signature.modality,signedOn,signedAt:signature.signedAt,place:signaturePlaceLabel(signature,doc),dateTime:formatSignatureDateTime(signature),ip:signature.ip,userAgent:signature.userAgent,
  professional:signature.professional,photoCaptured:signature.photoCaptured,
  selfieHash:signature.selfieHash||null,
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
  // Papel: data real informada, hora/local só se informados — nunca
  // meio-dia fabricado nem cidade presumida.
  signedOn:input.signedOn,signedAt:input.signedAt||null,place:String(input.place||'').trim()||null,channel:null,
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
