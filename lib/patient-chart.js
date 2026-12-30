import {createHash,randomUUID,timingSafeEqual} from 'node:crypto';
import {validDay} from './workflow.js';
import {clinicToday} from './suggestions.js';
import {procedurePlanForCatalog} from './relationship-engine.js';
import {readRelationship,getRelationshipPatient,validateRelationshipBody,relationshipFingerprint} from './relationship-repository.js';
import {financeReceiptIdentity,financeSavePayload} from './finance-repository.js';
import {validateProcedurePlanning,validateComboSession,validateComboSessionReferences,comboSessionSummary,chartMoneyCents,chartLineAmount,validateContractMovement,findDuplicateProcedurePlan} from './patient-chart-planning.js';
import {validateProcedurePricing,validatePricingClinicalMetadata} from './procedure-pricing.js';
import {validateChartProtocol,chartProtocolInstallmentData,chartProcedureInstallmentData} from './patient-chart-protocol.js';
import {validateBotoxClub,botoxClubSummary,validateBotoxClubReferences} from './botox-club.js';
import {correctFinanceInstallmentTotal} from './finance-engine.js';
import {prepareContractPayment,prepareContractPriceCorrection} from './patient-chart-contract-payment.js';
import {relationshipOffer} from './relationship-offers.js';
import {validateProposal,proposalQuote,proposalGroup,assertProposalEdit,validateProposalSource,isProposal,assertProposalContract} from './proposals.js';
import {isRemovedBudget,isRemovedBudgetEvent} from './proposals.js';
import {validateOfferItems} from './offer-pricing.js';
import {validCatalogId,findClinicCatalogItem,catalogItemCostCents} from './clinic-settings.js';
import {readClinicSettings} from './clinic-settings-repository.js';
import {checkPriceAgainstCost} from './procedure-costing.js';
import {buildContractControl,validateContractControl,validateContractTerms,validateContractSession} from './contract-control.js';
import {buildPatientChartOverview} from './patient-chart-overview.js';
import {professionalSignaturePending,validatePatientDocument,validateImageAuthorization,validateSignatureSession,validateDocumentAction,applyDocumentSignature,createRemoteLink,consumeRemoteLink,applyPhysicalSignature,buildAddendumDocument,verifyDocumentCode,duplicateDocumentKey,duplicateDocumentGroups,DOCUMENT_DEDUP_UNSIGNED_STATUSES,deletableUnsignedDocument,defaultDocumentTemplates,isHistoricalDocumentData,validateHistoricalDocumentMetadata,validateAnamnesisResponses,anamnesisAlertsFromResponses,markImageTermBody,IMAGE_PURPOSES,imagePurposeQuestion,imageTermLabel,isManualFieldsDocument,stripEmptySignaturePlaceLines,documentDisplayBody} from './patient-chart-documents.js';
import {readDocumentTemplates} from './document-templates-repository.js';
import {mutateFinance} from './finance-repository.js';
import {planConfirmedPatients,planMigrationDocuments,migrationUuid} from './migration-batch.js';
import {validateRelationshipAction,loyaltyMovementFor,referralReleaseFor,cashbackUseFor,relationshipHistoryTitle} from './patient-chart-relationship.js';
import '../public/relationship-lib.js';
const {validateRelationshipPreferences,validateRelationshipTagAssignment,validateRelationshipLoyaltyMovement,validateRelationshipReferral,validateRelationshipSurvey,validateRelationshipAutomation,validateRelationshipCashback,validateRelationshipComplaint,validateRelationshipInteraction,validateRelationshipOpportunity}=globalThis.GeaneRelationshipLib;

export const PATIENT_CHART_TABLES={patientChartEntries:'patient_chart_entries',patientChartRequests:'patient_chart_requests'};
export const CHART_DOCUMENT_LIMIT=2*1024*1024;
export const CHART_HISTORICAL_DOCUMENT_LIMIT=10*1024*1024;
export const CHART_DOCUMENT_TOTAL_LIMIT=20*1024*1024;
export const CHART_HISTORICAL_DOCUMENT_TOTAL_LIMIT=100*1024*1024;
const uuid=v=>typeof v==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v);
const own=v=>v&&typeof v==='object'&&!Array.isArray(v);
const fail=(message,status=400)=>{const e=new Error(message);e.status=status;throw e;};
const string=(v,max=8000)=>typeof v==='string'&&v.length<=max;
const required=(v,max=240)=>string(v,max)&&v.trim().length>0;
const decimal=(v,max=99999999999)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=max;
const optionalDay=v=>v===null||v===''||v===undefined||validDay(v);
const time=v=>v===null||v===''||v===undefined||typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const stable=v=>Array.isArray(v)?v.map(stable):own(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
export const chartFingerprint=(action,body)=>createHash('sha256').update(JSON.stringify(stable({action,body}))).digest('hex');
const kindAlias=kind=>({profile:'identity',plan:'planning'}[kind]||kind);
const plain=v=>JSON.parse(JSON.stringify(v));
const procedureKeys=['botox','filler','biostimulator','cleansing','peeling','microneedling','hair','other'];
const optionalText=(d,fields,max=8000)=>{for(const k of fields)if(d[k]!==undefined&&!string(d[k],max))fail('Confira os textos da ficha.');};

export function validateChartClinicalMetadata(data,procedure){
 validatePricingClinicalMetadata(data,data.contractId?{...procedure,amount:data.contractAmount}:procedure);
 if(data.patientPaidAmount!==null&&data.patientPaidAmount!==undefined&&(procedure.amount===null||procedure.amount===undefined||data.patientPaidAmount>Number(procedure.amount)))fail('O valor pago pela paciente não pode ultrapassar o total do procedimento.');
 if(data.returnOn&&data.returnOn<String(procedure.performed_on).slice(0,10))fail('O retorno deve ocorrer a partir da data do procedimento.');
 return true;
}

export function validateChartData(kind,value,{today=clinicToday(),allowHistoricalDocument=false}={}){
 if(!own(value))fail('Confira os dados desta seção.');const d=plain(value);kind=kindAlias(kind);
 if(kind==='identity'){
  if(d.cpf!==undefined&&(!string(d.cpf,18)||d.cpf.replace(/\D/g,'').length&&!/^\d{11}$/.test(d.cpf.replace(/\D/g,''))))fail('Informe o CPF com 11 dígitos ou deixe vazio.');
  if(!['active','inactive'].includes(d.status||'active'))fail('Escolha uma situação válida para a paciente.');
  if(!optionalDay(d.birthDate)||d.birthDate&&d.birthDate>today)fail('Confira a data de nascimento.');optionalText(d,['notes']);
  if(d.confirmedPatient!==undefined&&typeof d.confirmedPatient!=='boolean')fail('Confira o tipo da ficha (paciente ou lead).');
  if(d.confirmedPatientSource!==undefined&&d.confirmedPatientSource!==null&&!['agenda-hof','clinicorp','manual'].includes(d.confirmedPatientSource))fail('Confira a origem da confirmação de paciente.');
  if(!optionalDay(d.confirmedPatientOn))fail('Confira a data da confirmação de paciente.');
  return {cpf:d.cpf||'',status:d.status||'active',birthDate:d.birthDate||null,notes:d.notes||'',...(d.confirmedPatient===true?{confirmedPatient:true,confirmedPatientSource:d.confirmedPatientSource||'manual',confirmedPatientOn:d.confirmedPatientOn||today}:{})};
 }
 if(kind==='appointment'){
  if(!required(d.title)||!validDay(d.scheduledOn)||!time(d.scheduledTime)||!['scheduled','confirmed','arrived','in_progress','completed','cancelled','missed','no_show'].includes(d.status||'scheduled')||d.procedureId&&!uuid(d.procedureId))fail('Informe o agendamento, a data, o horário e a situação.');
  // Metadados da Agenda (duração, tipo de visita, procedimentos,
  // profissional, sala, histórico) moram no próprio atendimento; editar
  // pela ficha não pode apagá-los.
  if(d.durationMinutes!==undefined&&d.durationMinutes!==null&&(!Number.isInteger(d.durationMinutes)||d.durationMinutes<5||d.durationMinutes>720))fail('Confira a duração prevista do atendimento.');
  if(d.visitType!==undefined&&!['first','return','patient'].includes(d.visitType))fail('Confira o tipo de atendimento.');
  if(d.procedures!==undefined&&(!Array.isArray(d.procedures)||d.procedures.length>30||d.procedures.some(item=>typeof item!=='string'||item.length>200)))fail('Confira os procedimentos do atendimento.');
  optionalText(d,['professional','room','cancelReason'],240);
  if(d.history!==undefined&&(!Array.isArray(d.history)||d.history.length>60||d.history.some(item=>!own(item))))fail('Confira o histórico do atendimento.');
  if(d.botoxClubId&&(!uuid(d.botoxClubId)||!Number.isInteger(d.botoxClubCycle)||d.botoxClubCycle<1||d.botoxClubCycle>3))fail('Confira o atendimento liberado do Clube do Botox.');
  if(d.contractId&&!uuid(d.contractId))fail('Confira o vínculo da contratação.');
  if(d.status==='completed'&&!d.contractSession&&d.scheduledOn>today)fail('Um atendimento futuro deve permanecer agendado. Informe a realização na data real.');
  let contractSession;
  if(d.contractSession!==undefined){
   const session=d.contractSession;
   if(!own(session)||!['contract','ledger','procedure'].includes(session.targetType)||!uuid(session.targetId)||!required(session.itemId,100)
    ||d.botoxClubId||d.contractId&&(session.targetType!=='contract'||d.contractId!==session.targetId))fail('Confira o vínculo da sessão contratada.');
   if(d.status==='completed'&&(!validDay(session.performedOn)||session.performedOn>today))fail('Informe a data real da realização.');
   optionalText(session,['product','lot','executor'],240);optionalText(session,['guidanceDelivered']);
   contractSession={targetType:session.targetType,targetId:session.targetId,itemId:session.itemId,...(d.status==='completed'?{performedOn:session.performedOn,product:session.product||'',lot:session.lot||'',executor:session.executor||'',guidanceDelivered:session.guidanceDelivered||''}:{})};
  }
  optionalText(d,['notes']);return {title:d.title,scheduledOn:d.scheduledOn,scheduledTime:d.scheduledTime||'',status:d.status==='missed'?'no_show':d.status||'scheduled',notes:d.notes||'',procedureId:d.procedureId||null,...(d.durationMinutes!=null?{durationMinutes:d.durationMinutes}:{}),...(d.visitType?{visitType:d.visitType}:{}),...(d.procedures?{procedures:d.procedures}:{}),...(d.professional?{professional:d.professional}:{}),...(d.room?{room:d.room}:{}),...(d.cancelReason?{cancelReason:d.cancelReason}:{}),...(d.history?{history:d.history}:{}),...(d.contractId?{contractId:d.contractId}:{}),...(d.botoxClubId?{botoxClubId:d.botoxClubId,botoxClubCycle:d.botoxClubCycle}:{}),...(contractSession?{contractSession}:{}),...(d.confirmOpenInstallment===true?{confirmOpenInstallment:true}:{})};
 }
 if(kind==='contract'){
  if(!required(d.title)||!procedureKeys.includes(d.procedureKey)||!validDay(d.contractedOn)||d.contractedOn>today||!decimal(d.amount)||!own(d.chartData)||!['active','performed','cancelled'].includes(d.status||'active'))fail('Informe o procedimento, a data da contratação e o valor combinado.');
  if(d.procedureId&&(!uuid(d.procedureId)||!validDay(d.performedOn)||d.performedOn>today))fail('Confira a realização vinculada à contratação.');
  optionalText(d,['notes']);const chartData=validateChartData('procedure-detail',{...d.chartData,procedureId:'00000000-0000-4000-8000-000000000001'},{today});delete chartData.procedureId;delete chartData.contractId;delete chartData.contractAmount;
  const terms=d.terms===undefined?null:validateContractTerms(d.terms);
  validatePricingClinicalMetadata(chartData,{amount:terms?.feePassThrough?terms.feePassThrough.baseAmount:d.amount});
  if(terms?.feePassThrough&&Math.round(d.amount*100)!==Math.round(terms.feePassThrough.patientTotal*100))fail('O total da paciente deve ser o valor com a taxa repassada.');
  if(terms?.endOn&&terms.endOn<d.contractedOn)fail('A vigência deve alcançar a data da contratação.');
  return {title:d.title,procedureKey:d.procedureKey,offer_key:relationshipOffer({procedureKey:d.procedureKey,pricing:chartData.pricing,procedureName:d.title}),contractedOn:d.contractedOn,amount:d.amount,chartData,notes:d.notes||'',status:d.status||'active',...(terms?{terms}:{}),...(d.procedureId?{procedureId:d.procedureId,performedOn:d.performedOn}:{}),...(d.proposalSource?{proposalSource:validateProposalSource(d.proposalSource)}:{})};
 }
 if(kind==='budget'){
  return validateProposal(d,{today,legacy:d.mode!=='proposal'});
 }
 if(kind==='planning'){
  if(d.mode==='botox-club')return validateBotoxClub(d);
  if(['contract-control','contract-use','contract-history'].includes(d.mode))return validateContractControl(d);
  if(d.mode==='contract-movement')return validateContractMovement(d);
  if(d.mode==='custom-protocol'){
   if(!required(d.title)||!['draft','planned','in_progress','completed','cancelled'].includes(d.status||'draft')||!optionalDay(d.startOn)||!optionalDay(d.endOn)||d.startOn&&d.endOn&&d.endOn<d.startOn||d.sessionCount!=null&&(!Number.isInteger(d.sessionCount)||d.sessionCount<1||d.sessionCount>1000)||d.installmentId&&!uuid(d.installmentId)||!Array.isArray(d.items)||d.items.length>60)fail('Confira o nome, as sessões e os prazos do protocolo individual.');
   if(!d.items.length&&!['draft','cancelled'].includes(d.status||'draft'))fail('Adicione os procedimentos antes de concluir o preenchimento do protocolo.');optionalText(d,['notes']);const ids=new Set();
   for(const item of d.items){if(!own(item)||!uuid(item.id)||ids.has(item.id)||!required(item.name)||!procedureKeys.includes(item.procedureKey||'other')||!decimal(item.quantity,1000000)||item.quantity<=0||item.sessionCount!=null&&(!Number.isInteger(item.sessionCount)||item.sessionCount<1||item.sessionCount>1000)||!optionalDay(item.scheduledOn)||item.frequencyDays!=null&&(!Number.isInteger(item.frequencyDays)||item.frequencyDays<1||item.frequencyDays>3650))fail('Confira os procedimentos, quantidades e prazos do protocolo.');optionalText(item,['product','notes']);ids.add(item.id);}
   const catalogItems=validateOfferItems(d.items.map(item=>({...item,procedureKey:item.procedureKey||'other'})),{prices:false,requireItems:false});
   return {mode:'custom-protocol',title:d.title,procedureKey:'other',status:d.status||'draft',sessionCount:d.sessionCount??null,startOn:d.startOn||null,endOn:d.endOn||null,installmentId:d.installmentId||null,notes:d.notes||'',items:d.items.map((item,index)=>({id:item.id,name:item.name,procedureKey:item.procedureKey||'other',quantity:item.quantity,sessionCount:item.sessionCount??null,scheduledOn:item.scheduledOn||null,frequencyDays:item.frequencyDays??null,product:item.product||'',notes:item.notes||'',...(catalogItems[index].catalogId?{catalogId:catalogItems[index].catalogId}:{}),...(catalogItems[index].pricing?{pricing:catalogItems[index].pricing}:{})}))};
  }
  return validateProcedurePlanning(d);
 }
 if(kind==='combo-session')return validateComboSession(d,{today});
 if(kind==='procedure-detail'){
  if(d.volumeMl!=null&&(!decimal(d.volumeMl,1000000)||d.volumeMl<=0))fail('Confira o volume aplicado em mL.');
  if(d.contractSession&&(!own(d.contractSession)||!['contract','ledger','procedure'].includes(d.contractSession.targetType)||!uuid(d.contractSession.targetId)||!required(d.contractSession.itemId,100)))fail('Confira o item contratado desta sessão.');
  if(d.contractId&&(!uuid(d.contractId)||!decimal(d.contractAmount)))fail('Confira o valor e o vínculo da contratação.');
  if(!uuid(d.procedureId)||d.quantity!==undefined&&(!decimal(d.quantity,10000)||d.quantity<=0)||d.sessionCount!==undefined&&d.sessionCount!==null&&(!Number.isInteger(d.sessionCount)||d.sessionCount<1||d.sessionCount>1000)||d.applicationUnits!==undefined&&d.applicationUnits!==null&&!decimal(d.applicationUnits,1000000)||d.patientPaidAmount!==undefined&&d.patientPaidAmount!==null&&!decimal(d.patientPaidAmount)||!time(d.performedTime)||!optionalDay(d.returnOn)||d.groupId&&!uuid(d.groupId))fail('Confira os detalhes e o vínculo do procedimento.');
  optionalText(d,['name','product','lot','groupName','professional'],240);optionalText(d,['notes','guidanceDelivered']);
  const pricing=validateProcedurePricing(d.pricing),protocol=validateChartProtocol(d.protocol);
  if(d.catalogId!=null&&(!validCatalogId(d.catalogId)||pricing&&pricing.catalogId!==d.catalogId))fail('Confira o vínculo com o item do catálogo.');
  if(protocol&&!d.groupId)fail('Vincule o protocolo a um combo ou clube na ficha.');
  if(protocol?.paymentMethod==='pix'&&protocol.installments>1&&d.patientPaidAmount!==undefined&&d.patientPaidAmount!==null)fail('O valor pago neste protocolo é calculado pelas parcelas confirmadas.');
  return {procedureId:d.procedureId,name:d.name||'',professional:d.professional||'',quantity:d.quantity??1,sessionCount:d.sessionCount??null,applicationUnits:d.applicationUnits??null,patientPaidAmount:d.patientPaidAmount??null,product:d.product||'',lot:d.lot||'',guidanceDelivered:d.guidanceDelivered||'',performedTime:d.performedTime||'',returnOn:d.returnOn||null,groupId:d.groupId||null,groupName:d.groupName||'',notes:d.notes||'',...(d.volumeMl!=null?{volumeMl:d.volumeMl}:{}),...(d.contractSession?{contractSession:{targetType:d.contractSession.targetType,targetId:d.contractSession.targetId,itemId:d.contractSession.itemId}}:{}),...(d.contractId?{contractId:d.contractId,contractAmount:d.contractAmount}:{}),...(pricing?{pricing}:{}),...(d.catalogId?{catalogId:d.catalogId}:{}),...(protocol?{protocol}:{})};
 }
 if(kind==='document'){
  const filename=d.filename??d.name,mime=d.mime??d.mimeType;
  const historical=isHistoricalDocumentData(d)?validateHistoricalDocumentMetadata(d,{today}):null;
  if(historical&&!allowHistoricalDocument)fail('Documento migrado só pode ser incluído pela importação histórica do administrador.',403);
  const limit=historical?CHART_HISTORICAL_DOCUMENT_LIMIT:CHART_DOCUMENT_LIMIT,limitLabel=historical?'10 MB':'2 MB';
  if(!required(filename,200)||/[\x00-\x1f\\/]/.test(filename)||!['application/pdf','image/jpeg','image/png','image/webp'].includes(mime)||typeof d.base64!=='string'||!d.base64.length||d.base64.length%4!==0||d.base64.length>Math.ceil(limit/3)*4)fail(`Anexe um PDF ou uma imagem JPG, PNG ou WebP de até ${limitLabel}.`);
  const bytes=Buffer.from(d.base64,'base64');if(!bytes.length||bytes.length>limit||bytes.toString('base64')!==d.base64)fail(`Arquivo inválido ou maior que ${limitLabel}.`);
  const matches=mime==='application/pdf'?bytes.subarray(0,5).toString()==='%PDF-':mime==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:mime==='image/png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP';if(!matches)fail('O conteúdo do arquivo não corresponde ao formato informado.');
  optionalText(d,['notes']);optionalText(d,['title'],240);return {filename,mime,base64:d.base64,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),title:d.title||filename,notes:d.notes||'',...(historical||{})};
 }
 if(kind==='fiscal-note'){
  // Nota fiscal registrada/anexada externamente (§24): integração com o
  // emissor fiscal é futura e não é simulada aqui.
  if(!required(d.number,100)||!validDay(d.issuedOn)||d.issuedOn>today||!decimal(d.amount)||!required(d.issuer,240)||!required(d.taker,240)||!['pendente','emitida','em processamento','cancelada','substituída','dispensada'].includes(d.status||'pendente'))fail('Informe número, data de emissão, valor, prestador, tomador e situação da nota fiscal.');
  if(d.contractId&&!uuid(d.contractId)||d.ledgerId&&!uuid(d.ledgerId)||d.documentId&&!uuid(d.documentId))fail('Confira o vínculo da nota fiscal.');
  optionalText(d,['notes']);
  return {number:d.number.trim(),issuedOn:d.issuedOn,amount:d.amount,issuer:d.issuer.trim(),taker:d.taker.trim(),status:d.status||'pendente',...(d.contractId?{contractId:d.contractId}:{}),...(d.ledgerId?{ledgerId:d.ledgerId}:{}),...(d.documentId?{documentId:d.documentId}:{}),notes:d.notes||''};
 }
 if(kind==='payment-promise'){
  // Promessa de pagamento (§14): registra o combinado sem alterar o
  // vencimento original e sem disparar cobrança automática.
  if(!decimal(d.amount)||d.amount<=0||!validDay(d.dueOn)||!validDay(d.createdOn||today)||!['pending','fulfilled','cancelled'].includes(d.status||'pending'))fail('Informe o valor, a data combinada e a situação da promessa de pagamento.');
  if(d.ledgerId&&!uuid(d.ledgerId))fail('Confira o vínculo da promessa de pagamento.');
  optionalText(d,['note','method'],500);
  return {amount:d.amount,dueOn:d.dueOn,createdOn:d.createdOn||today,status:d.status||'pending',...(d.method?{method:d.method}:{}),...(d.note?{note:d.note}:{}),...(d.ledgerId?{ledgerId:d.ledgerId}:{})};
 }
 if(kind==='patient-document'){
  // Documento emitido (§05): o corpo é o instantâneo congelado do modelo
  // preenchido; alterar o modelo não o altera. Assinado só muda por nova
  // versão ou termo aditivo. A anamnese é um patient-document de categoria
  // 'anamnesis', com respostas estruturadas e alertas derivados.
  if(d.category==='anamnesis'&&d.responses!==undefined&&d.templateId){
   // As respostas são validadas contra o modelo no editor; aqui só se
   // garante a forma mínima para não aceitar lixo no banco.
   if(!Array.isArray(d.responses)||d.responses.length>200)fail('Confira as respostas da anamnese.');
  }
  return validatePatientDocument(d);
 }
 if(kind==='image-authorization')return validateImageAuthorization(d);
 if(kind==='signature-session')return validateSignatureSession(d);
 if(kind==='relationship-preferences')return validateRelationshipPreferences(d);
 if(kind==='relationship-tag')return validateRelationshipTagAssignment(d);
 if(kind==='relationship-loyalty')return validateRelationshipLoyaltyMovement(d,{skipCrossChecks:true});
 if(kind==='relationship-referral')return validateRelationshipReferral(d);
 if(kind==='relationship-survey')return validateRelationshipSurvey(d);
 if(kind==='relationship-automation')return validateRelationshipAutomation(d);
 if(kind==='relationship-cashback')return validateRelationshipCashback(d);
 if(kind==='relationship-complaint')return validateRelationshipComplaint(d);
 if(kind==='relationship-interaction')return validateRelationshipInteraction(d,{whatsappConfigured:false});
 if(kind==='relationship-opportunity')return validateRelationshipOpportunity(d);
 fail('Seção da ficha não encontrada.');
}

export function validateChartRequest(action,body,{allowHistoricalDocument=false}={}){
 if(!own(body)||!uuid(body.personId)||!uuid(body.requestId))fail('Atualize a ficha antes de salvar.');
 if(action.startsWith('patient-document-'))return validateDocumentAction(action,body);
 if(action.startsWith('patient-chart-relationship-'))return validateRelationshipAction(action,body);
 if(action==='patient-chart-remove-contract'){
  if(!uuid(body.id))fail('Escolha a contratação da ficha.');
  return {};
 }
 if(action==='patient-chart-remove-budget'){
  if(!uuid(body.id)||!Number.isInteger(body.version)||body.version<1)fail('Atualize o orçamento antes de excluir.');
  return {};
 }
 if(action==='patient-chart-contract-session'){validateContractSession(body,{today:clinicToday()});return {kind:'planning'};}
 if(action==='patient-chart-clinical-batch'){
  // Salvar vários procedimentos de uma vez (Geane, 30/12/2026 19:43):
  // um envio só, uma versão da ficha, tudo ou nada. Antes cada item era
  // uma chamada: o primeiro gravava e mudava a versão, os demais
  // batiam em conflito ("Atualize a ficha") e ficava parcial.
  if(!Number.isInteger(body.personVersion)||body.personVersion<0||!Array.isArray(body.entries)||!body.entries.length||body.entries.length>20)fail('Confira os procedimentos do registro antes de salvar.');
  for(const entry of body.entries){
   if(!own(entry))fail('Confira os procedimentos do registro antes de salvar.');
   if(entry.type==='contract-session'){if(entry.mode!=='record'||entry.replaceHistorical)fail('Confira os procedimentos do registro antes de salvar.');validateContractSession(entry,{today:clinicToday()});}
   else if(entry.type==='procedure'){if(!procedureKeys.includes(entry.procedureKey)||!validDay(entry.performedOn)||entry.performedOn>clinicToday()||typeof entry.notes!=='string'||entry.notes.length>5000||!own(entry.chartData))fail('Confira os procedimentos do registro antes de salvar.');}
   else if(entry.type==='combo-session'){validateComboSession(entry.data,{today:clinicToday()});}
   else fail('Confira os procedimentos do registro antes de salvar.');
  }
  return {kind:'planning'};
 }
 if(action==='patient-chart-contract-price'){
  if(!uuid(body.id)||!uuid(body.ledgerId)||!Number.isInteger(body.version)||body.version<1||!Number.isInteger(body.ledgerVersion)||body.ledgerVersion<1||!decimal(body.amount)||chartMoneyCents(body.amount)/100!==body.amount||!required(body.reason,1000)||!string(body.notes))fail('Confira o valor e o motivo da correção.');
  return {kind:'contract'};
 }
 if(action==='patient-chart-cancel-contract'){
  if(!uuid(body.id)||!Number.isInteger(body.version)||body.version<1||typeof body.reason!=='string'||!body.reason.trim()||body.reason.length>1000||!own(body.impact))fail('Confira o contrato, o impacto e o motivo do cancelamento.');
  return {kind:'contract'};
 }
 if(['patient-chart-save','patient-chart-archive','patient-chart-perform','patient-chart-contract','patient-chart-contract-perform','patient-chart-proposal-contract'].includes(action)){
  if(body.id&&!uuid(body.id)||!Number.isInteger(body.version)||body.version<0)fail('Atualize esta seção antes de salvar.');
  if(!['patient-chart-save','patient-chart-contract'].includes(action)&&!uuid(body.id))fail('Escolha o registro da ficha.');
 }
 if(action==='patient-chart-save'){if(body.kind==='contract')fail('Registre a contratação pela opção de venda para manter os vínculos financeiros.');return {kind:kindAlias(body.kind),data:validateChartData(body.kind,body.data,{allowHistoricalDocument})};}
 if(action==='patient-chart-proposal-group'){
  if(!uuid(body.id)||!Number.isInteger(body.version)||body.version<1||!Array.isArray(body.itemIds)||body.itemIds.length<2||body.itemIds.length>40||new Set(body.itemIds).size!==body.itemIds.length||!body.itemIds.every(uuid))fail('Selecione os procedimentos disponíveis no orçamento.');
  return {kind:'contract',data:validateChartData('contract',body.data)};
 }
 if(action==='patient-chart-contract'||action==='patient-chart-proposal-contract'){
  if(action==='patient-chart-proposal-contract'&&!uuid(body.itemId))fail('Escolha um item disponível no orçamento.');
  return {kind:'contract',data:validateChartData('contract',body.data)};
 }
 if(action==='patient-chart-contract-perform'&&(!own(body.procedure)||!validDay(body.procedure.performedOn)||body.procedure.performedOn>clinicToday()))fail('Informe a data real e os detalhes do atendimento realizado.');
 if(action==='patient-chart-perform'&&(!uuid(body.itemId)||!own(body.procedure)))fail('Escolha um item pendente e confira o procedimento realizado.');
 if(!['patient-chart-save','patient-chart-archive','patient-chart-perform','patient-chart-procedure','patient-chart-contract','patient-chart-contract-perform','patient-chart-proposal-contract'].includes(action))fail('Operação da ficha não encontrada.',404);
 return {};
}

export async function readPatientChart(db,personId){
 if(!uuid(personId))fail('Paciente inválida.');
 const [[person],entries,history,procedures,installments,revenue,legacyAppointments]=await db.transaction([
  db`SELECT id,to_jsonb(p)->>'merged_into' AS merged_into FROM geane_sheet.people p WHERE id=${personId}::uuid`,
  db`SELECT id,person_id,kind,version,CASE WHEN kind='document' THEN data-'base64' ELSE data END AS data,archived,created_at,updated_at FROM geane_sheet.patient_chart_entries WHERE person_id=${personId}::uuid ORDER BY created_at,id`,
  db`SELECT id,kind,actor_name,payload,created_at AS occurred_at FROM geane_sheet.relationship_events WHERE person_id IN (WITH RECURSIVE aliases AS (SELECT id FROM geane_sheet.people WHERE id=${personId}::uuid UNION SELECT p.id FROM geane_sheet.people p JOIN aliases a ON to_jsonb(p)->>'merged_into'=a.id::text) SELECT id FROM aliases) AND kind LIKE 'chart:%' ORDER BY created_at DESC,id DESC LIMIT 100`,
  db`SELECT p.id,p.person_id,p.status,p.procedure_key,p.performed_on::text AS performed_on,p.amount,
     (COALESCE(p.notes,'') ILIKE '%importado da planilha%' OR EXISTS(SELECT 1 FROM geane_sheet.relationship_events e
      WHERE e.person_id=p.person_id AND e.procedure_id=p.id AND (e.payload->'request' ? 'importDedupKey' OR e.actor_name ILIKE 'Importação%'))) AS imported
     FROM geane_sheet.relationship_procedures p WHERE p.person_id=${personId}::uuid ORDER BY p.id`,
  db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items f WHERE kind='installment' AND data->>'personId'=${personId} AND NOT EXISTS (SELECT 1 FROM geane_sheet.patient_chart_requests r WHERE r.person_id=${personId}::uuid AND r.operation='patient-chart-remove-contract' AND r.result->>'id' IN(f.data->>'chartContractId',f.data->'context'->>'id'))`,
  db`SELECT r.id,r.kind,r.data,r.archived FROM geane_sheet.finance_items r WHERE r.kind='revenue' AND
    (r.data->>'personId'=${personId} OR (NULLIF(r.data->>'personId','') IS NULL AND EXISTS(
       SELECT 1 FROM geane_sheet.finance_items i WHERE i.kind='installment' AND i.data->>'personId'=${personId}
        AND i.id::text IN(r.data->>'installmentId',r.data->>'chartContractInstallmentId',r.data->>'cardSettlementLedgerId'))))`,
  db`SELECT id,procedure_id,procedure_name,scheduled_on::text AS scheduled_on,status,to_jsonb(a)->>'scheduled_time' AS scheduled_time
     FROM geane_sheet.relationship_appointments a WHERE person_id=${personId}::uuid ORDER BY scheduled_on,id`,
 ],{readOnly:true,isolationLevel:'RepeatableRead'});
 if(!person)fail('Paciente não encontrada.',404);if(person.merged_into)return readPatientChart(db,person.merged_into);const publicEntries=plain(entries).map(e=>e.kind==='document'?{...e,data:Object.fromEntries(Object.entries(e.data).filter(([k])=>k!=='base64'))}:e);
 const inputs={entries:publicEntries,procedures:plain(procedures??[]),installments:plain(installments??[]),revenue:plain(revenue??[]),today:clinicToday()};
 const contractControl=buildContractControl(inputs);
 const removedBudgetIds=new Set(publicEntries.filter(isRemovedBudget).map(row=>row.id));
 return {personId,entries:publicEntries.filter(row=>!removedBudgetIds.has(row.id)),history:plain(history).filter(event=>!isRemovedBudgetEvent(event,removedBudgetIds)),comboSummary:comboSessionSummary(publicEntries,inputs.procedures),botoxClub:botoxClubSummary(publicEntries,inputs.installments),contractControl,
  patientOverview:buildPatientChartOverview({...inputs,contractControl,legacyAppointments:plain(legacyAppointments??[])})};
}

async function prepareProcedure(db,raw,actor,requestId,personId,chartData,contractContext=null,sessionContext=false){
 const body={...raw,personId,requestId};validateRelationshipBody('relationship-procedure',body);
 const state=await readRelationship(db),patient=state.patients.find(p=>p.person_id===personId);if(!patient)fail('Paciente não encontrada.',404);
 const id=body.id||financeReceiptIdentity(requestId+':chart-procedure'),old=state._data.procedures.find(p=>p.id===body.id&&p.person_id===personId),cadence=state._data.cadences.find(c=>c.procedure_id===id);
 if(body.id&&!old)fail('Procedimento não encontrado nesta ficha.',404);
 const [savedMeta]=await db`SELECT id,version,data FROM geane_sheet.patient_chart_entries WHERE person_id=${personId}::uuid AND kind='procedure-detail' AND data->>'procedureId'=${id} AND NOT archived`;
 if(chartData.contractSession&&!sessionContext&&!savedMeta?.data.contractSession)fail('Registre a sessão pelo procedimento da contratação.');
 if(savedMeta?.data.contractSession){
  if(body.amount!==0||body.receiptData||body.additionalReceipts?.length)fail('Os pagamentos desta sessão pertencem à contratação. Não registre outra venda ou recebimento.');
  chartData={...chartData,contractSession:savedMeta.data.contractSession};
 }
 if(savedMeta&&(!Number.isInteger(body.chartVersion)||body.chartVersion!==savedMeta.version))fail('Os detalhes do atendimento mudaram. Atualize a ficha antes de salvar.',409);
 let contract=contractContext;
 if(savedMeta?.data?.contractId){const [linked]=await db`SELECT id,data FROM geane_sheet.patient_chart_entries WHERE id=${savedMeta.data.contractId}::uuid AND person_id=${personId}::uuid AND kind='contract' AND NOT archived`;if(!linked)fail('A contratação deste atendimento não está disponível.');contract=linked;}
 if(chartData.contractId&&!contract)fail('Vincule o atendimento pela contratação original.');
 if(contract){if(body.receiptData||body.additionalReceipts?.length)fail('Os recebimentos deste atendimento pertencem à contratação. Confira o Financeiro.');if(body.procedureKey!==contract.data.procedureKey||body.performedOn<contract.data.contractedOn)fail('Mantenha o procedimento contratado e uma data de realização a partir da contratação.');body.amount=contract.data.amount;chartData={...contract.data.chartData,...chartData,pricing:contract.data.chartData.pricing,protocol:contract.data.chartData.protocol,groupId:contract.data.chartData.groupId,groupName:contract.data.chartData.groupName,sessionCount:contract.data.chartData.sessionCount,patientPaidAmount:null,contractId:contract.id,contractAmount:contract.data.amount};}
 if(contract)chartData.catalogId=contract.data.chartData.catalogId;
 if(!contract&&!Object.hasOwn(chartData,'catalogId')&&savedMeta?.data?.catalogId)chartData.catalogId=savedMeta.data.catalogId;
 const metadata=validateChartData('procedure-detail',{...chartData,...(!Object.hasOwn(chartData,'protocol')&&savedMeta?.data?.protocol?{protocol:savedMeta.data.protocol}:{}),procedureId:id});
 if(metadata.protocol?.paymentMethod==='card-recurring'&&!contract)fail('Registre primeiro a contratação com as cobranças recorrentes e depois vincule o atendimento.');
 validateChartClinicalMetadata(metadata,{amount:body.amount,performed_on:body.performedOn});
 if(metadata.protocol?.paymentMethod==='pix'&&metadata.protocol.installments>1&&body.additionalReceipts?.length)fail('No Pix parcelado, registre os recebimentos pela aba Parcelas para manter o saldo do protocolo.');
 const origin=validDay(cadence?.payload?.schedule_skip_before_on)?cadence.payload.schedule_skip_before_on:[state._planning.skipBeforeOn,clinicToday()].filter(Boolean).sort().at(-1);
 const payload={...(cadence?.payload||{}),schedule_skip_before_on:origin,offer_key:relationshipOffer({procedureKey:body.procedureKey,pricing:metadata.pricing,procedureName:metadata.name})};
 const plan=procedurePlanForCatalog({id,person_id:personId,procedure_key:body.procedureKey,performed_on:body.performedOn,maintenance_on:body.maintenanceOn||null,amount:body.amount??null,notes:body.notes||'',manual_steps:body.manualSteps||[],status:body.status||'active'},state._data.clinicCatalog,{skipBeforeOn:origin});
 if(!contract&&body.amount>0&&!old&&!body.receiptData)fail('Informe a forma de recebimento para registrar o valor do procedimento.');
 if(body.additionalReceipts!==undefined&&(!Array.isArray(body.additionalReceipts)||body.additionalReceipts.length>10||body.additionalReceipts.some(p=>!own(p))))fail('Confira as formas adicionais de pagamento.');
 if(body.id&&body.additionalReceipts?.length)fail('Edite os recebimentos adicionais existentes pelo Financeiro.');
 if(body.additionalReceipts?.length&&!body.receiptData)fail('Informe primeiro a forma principal de recebimento.');
 let receipt=null,originalReceipt=null,standaloneInstallmentPlan=false;if(body.receiptData){const [previous]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE id=${id}::uuid`;originalReceipt=previous;
  if(previous&&(previous.kind!=='revenue'||previous.archived))fail('Confira a receita vinculada no Financeiro.',409);if((previous?.version||0)!==Number(body.receiptVersion||0))fail('O recebimento mudou em outra janela. Atualize a ficha.',409);
  if(previous?.data?.chartPaymentSplit&&Number(body.receiptData.gross)!==Number(previous.data.gross))fail('Preserve o valor desta parte do pagamento. Edite apenas as condições e confirmações no Financeiro.');
  const receiptData={...body.receiptData,patient:patient.name,procedure:body.procedureKey,sale:body.amount,crmProcedureId:id,personId};
  if(metadata.protocol){
   const p=metadata.protocol,credit=['card','card-anticipated'].includes(p.paymentMethod);
   if(credit&&(receiptData.receiptPlan?.mode!==(p.paymentMethod==='card'?'monthly':'advance')||receiptData.receiptPlan?.installments!==p.installments))fail('O recebimento no cartão deve manter as parcelas e a antecipação escolhidas no protocolo.');
   if(p.paymentMethod==='pix'&&p.installments>1){
    if(!/pix/i.test(receiptData.paymentMethod||''))fail('Registre o primeiro pagamento do protocolo como Pix.');
    // An unconfirmed initial Pix is a planned installment, not a second debt
    // in the primary sales record. Its debt is held by the linked ledger.
    if(!receiptData.receiptPlan?.confirmations?.['1'])Object.assign(receiptData,{gross:0,net:0,feeOverride:null,status:'A receber'});
   }
  }
  for(const key of ['chartProcedureId','chartPaymentSplit','installmentId','installmentReceipt','chartProtocolInstallmentId','receiptForecastLedgerId'])delete receiptData[key];
  if(previous?.data?.receiptForecastLedgerId)receiptData.receiptForecastLedgerId=previous.data.receiptForecastLedgerId;
  if(body.additionalReceipts?.length||previous?.data?.chartPaymentSplit)receiptData.chartPaymentSplit=true;
  if(metadata.protocol?.paymentMethod==='pix'&&metadata.protocol.installments>1&&body.amount>0)receiptData.chartProtocolInstallmentId=financeReceiptIdentity(id+':protocol-installment');
  // Standalone procedure sold on patient-paid installments: the launch form
  // asks the count and first due date once. Card installments keep their
  // receipt plan and never use this path.
  if(!metadata.protocol&&!savedMeta?.data?.protocol&&Number(body.receiptData.installmentCount)>1){
   if(body.receiptData.receiptPlan?.mode!=='immediate')fail('As parcelas do cartão usam o plano de recebimento do cartão. Informe as parcelas do procedimento somente para Pix, boleto, dinheiro ou transferência.');
   if(!body.receiptData.installmentFirstDueOn||body.receiptData.installmentFirstDueOn<body.performedOn)fail('Informe o primeiro vencimento do parcelamento, na data do procedimento ou depois.');
   const firstConfirmed=receiptData.receiptPlan?.confirmations?.['1']&&Number(receiptData.gross)>0;
   if(!(firstConfirmed&&Number(receiptData.gross)>=Number(body.amount))){
    standaloneInstallmentPlan=true;
    // An unconfirmed first installment is a planned installment, not a
    // second debt in the primary sales record. Its debt is held by the
    // linked ledger, like the Pix protocol.
    if(!receiptData.receiptPlan?.confirmations?.['1'])Object.assign(receiptData,{gross:0,net:0,feeOverride:null,status:'A receber'});
   }
  }
  receipt=financeSavePayload({id,version:previous?.version||0,data:receiptData,requestId:financeReceiptIdentity(requestId+':chart-receipt')},actor,previous);
 }
 const additionalReceipts=(body.additionalReceipts||[]).map((data,index)=>{const safe={...data,patient:patient.name,procedure:body.procedureKey,sale:0,quoted:0,chartProcedureId:id,personId,chartPaymentSplit:true};for(const key of ['crmProcedureId','installmentId','installmentReceipt'])delete safe[key];return financeSavePayload({id:financeReceiptIdentity(requestId+':chart-extra:'+index),version:0,data:safe,requestId:financeReceiptIdentity(requestId+':chart-extra-request:'+index)},actor);});
 if(additionalReceipts.length&&[receipt,...additionalReceipts].reduce((sum,r)=>sum+chartMoneyCents(r.data.gross),0)>chartMoneyCents(body.amount))fail('A soma dos recebimentos não pode ultrapassar o valor do procedimento.');
 const clinical={...body,entityId:id,cadenceId:cadence?.id||financeReceiptIdentity(requestId+':chart-cadence'),cadencePayload:payload,steps:plan.steps,maintenanceOn:plan.maintenance_on,amount:body.amount??null,eventId:randomUUID(),actorName:actor.actorName||'Acesso aberto',actorId:uuid(actor.actorId)?actor.actorId:null,initialContactPreference:patient.relationship_profile?.contact_preference||'allowed'};
 clinical.fingerprint=relationshipFingerprint('procedure',body);
 let protocolInstallment=null;
 if(!contract&&(metadata.protocol?.paymentMethod==='pix'&&metadata.protocol.installments>1&&body.amount>0||savedMeta?.data?.protocol?.paymentMethod==='pix'&&savedMeta.data.protocol.installments>1&&old?.amount>0)){
  const ledgerId=financeReceiptIdentity(id+':protocol-installment'),[previous]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE id=${ledgerId}::uuid`;
  if(previous&&(previous.kind!=='installment'||previous.archived))fail('Confira o parcelamento vinculado ao protocolo no Financeiro.',409);
  if(previous&&metadata.protocol?.paymentMethod!=='pix')fail('Preserve a forma Pix do protocolo com parcelamento vinculado. Confira as condições no Financeiro.');
  let data=chartProtocolInstallmentData({protocol:metadata.protocol,total:body.amount,personId,patient:patient.name,procedureId:id,name:metadata.groupName||metadata.name,receipt:previous?null:receipt?.data,receiptId:id});
  if(previous){
   if(!data)fail('Preserve o parcelamento vinculado ao protocolo.');
   if(receipt&&Number(receipt.data.gross)!==Number(originalReceipt?.data?.gross||0))fail('Registre os próximos pagamentos do Pix na aba Parcelas para manter o saldo do protocolo.');
   const oldProtocol=savedMeta?.data?.protocol;
   const valueChanged=Number(old?.amount)!==Number(body.amount);
   const scheduleChanged=oldProtocol?.installments!==metadata.protocol.installments||oldProtocol?.firstDueOn!==metadata.protocol.firstDueOn||oldProtocol?.startOn!==metadata.protocol.startOn;
   const hasHistory=Boolean(previous.data.collectionPlan||Number(previous.data.paidCount||0)>0||Number(previous.data.downPayment||0)>0);
   if(scheduleChanged&&hasHistory)fail('Use Reorganizar saldo para mudar o calendário de um protocolo com pagamentos.');
   if(!scheduleChanged&&valueChanged)data=correctFinanceInstallmentTotal(previous.data,body.amount);
   if(!scheduleChanged&&!valueChanged)data=null;
  }
  if(data)protocolInstallment=financeSavePayload({id:ledgerId,kind:'installment',version:previous?.version||0,data,requestId:financeReceiptIdentity(requestId+':protocol-installment')},actor,previous);
 }
 if(!contract&&standaloneInstallmentPlan&&body.amount>0){
  const ledgerId=financeReceiptIdentity(id+':procedure-installment'),[previous]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE id=${ledgerId}::uuid`;
  if(previous&&(previous.kind!=='installment'||previous.archived))fail('Confira o parcelamento vinculado ao procedimento no Financeiro.',409);
  let data=chartProcedureInstallmentData({installments:Number(body.receiptData.installmentCount),firstDueOn:body.receiptData.installmentFirstDueOn,paymentMethod:body.receiptData.paymentMethod,total:body.amount,personId,patient:patient.name,procedureId:id,name:metadata.name,saleDate:body.performedOn,receipt:previous?null:receipt?.data,receiptId:id});
  if(previous){
   if(!data)fail('Preserve o parcelamento vinculado ao procedimento.');
   if(receipt&&Number(receipt.data.gross)!==Number(originalReceipt?.data?.gross||0))fail('Registre os próximos pagamentos do procedimento na aba Parcelas para manter o saldo.');
   const valueChanged=Number(old?.amount)!==Number(body.amount);
   const scheduleChanged=previous.data.contractInstallments!==Number(body.receiptData.installmentCount)||previous.data.scheduleAnchorOn!==body.receiptData.installmentFirstDueOn;
   const hasHistory=Boolean(previous.data.collectionPlan||Number(previous.data.paidCount||0)>0||Number(previous.data.downPayment||0)>0);
   if(scheduleChanged&&hasHistory)fail('Use Reorganizar saldo para mudar o calendário de um procedimento com pagamentos.');
   if(!scheduleChanged&&valueChanged)data=correctFinanceInstallmentTotal(previous.data,body.amount);
   if(!scheduleChanged&&!valueChanged)data=null;
  }
  if(data)protocolInstallment=financeSavePayload({id:ledgerId,kind:'installment',version:previous?.version||0,data,requestId:financeReceiptIdentity(requestId+':procedure-installment')},actor,previous);
 }
 return {clinical,receipt,additionalReceipts,metadata,metadataId:savedMeta?.id||financeReceiptIdentity(id+':chart-detail'),metadataVersion:body.chartVersion??0,...(protocolInstallment?{protocolInstallment}:{})};
}

async function prepareContractSession(db,body,actor,fingerprint,{current:givenCurrent=null,planned=null}={}){
 const data=validateContractSession(body,{today:clinicToday()}),current=givenCurrent||await readPatientChart(db,body.personId);
 if(current.personId!==body.personId)fail('Abra a ficha atual antes de registrar a sessão.',409);
 const control=current.contractControl.contracts.find(row=>row.targetType===data.targetType&&row.targetId===data.targetId),item=control?.items.find(row=>row.id===data.itemId);
 if(!control||!item)fail('O procedimento não pertence mais a esta contratação. Atualize a ficha.',409);
 if(control.controlVersion!==body.controlVersion||control.targetVersion!==body.targetVersion)fail('A contratação mudou. Atualize a ficha e confira os dados da sessão antes de salvar.',409);
 // Aviso em vez de bloqueio (Geane, 10/12/2026, rodada 5): com saldo em
 // aberto no contrato, a sessão só é registrada com a confirmação do
 // aviso. O servidor não confia só na tela: a liberação "não
 // confirmada" (available nulo) também passa por aqui.
 const openInstallment=(Number(control.balance)>0||Number(control.ledgerBalance)>0)&&!control.paidInFullByCard;
 if(data.mode!=='edit'&&data.status!=='cancelled'&&openInstallment&&data.confirmOpenInstallment!==true)fail('Esse paciente tem uma mensalidade em aberto. Confirme o aviso para registrar a sessão.');
 const procedureId=data.mode==='record'?financeReceiptIdentity(financeReceiptIdentity(body.requestId+':session-clinical')+':chart-procedure'):body.procedureId;
 const linkId=financeReceiptIdentity(`${body.personId}:contract-use:${procedureId}`);
 const previous=current.entries.find(row=>row.id===linkId);
 const patient=await getRelationshipPatient(db,body.personId),visit=patient.procedures.find(row=>row.id===procedureId),metadata=current.entries.find(row=>row.kind==='procedure-detail'&&row.data.procedureId===procedureId&&!row.archived);
 if(data.mode==='edit'){
  if(!visit||!metadata?.data.contractSession||!previous||previous.data.linked===false||previous.data.targetType!==data.targetType||previous.data.targetId!==data.targetId||previous.data.itemId!==data.itemId)fail('Abra a sessão no contrato original para corrigi-la.',409);
  if(visit.version!==body.procedureVersion||metadata.version!==body.metadataVersion||previous.version!==body.linkVersion)fail('Esta sessão mudou em outra janela. Atualize a ficha antes de salvar.',409);
  if(body.replaceHistorical)fail('Esta sessão já está contabilizada. Não abata o histórico novamente.');
 }else if(data.mode==='link'&&!current.contractControl.unlinkedVisits.some(row=>row.id===procedureId)){
  fail('Este atendimento já tem um contrato vinculado. Confira o vínculo na ficha.',409);
 }
 const replaces=data.replaceHistorical?1:0;
 if(replaces&&!(item.historyQuantity>0))fail('O histórico sem data mudou. Atualize a ficha antes de vincular esta sessão.',409);
 const alreadyUsed=data.mode==='edit'&&visit.status!=='cancelled'?1:0;
 // Baixa parcial em mL: mesmo com 1 atendimento já registrado, se ainda há saldo (ex.: 2 de 4 mL), pode registrar o restante depois.
 const partialBalance=item.unit==='mL'&&item.remainingQuantity>0; // botox: unidade é do atendimento, sem saldo contratado
 // No lote, os itens anteriores do mesmo envio já contam no saldo:
 // validar contra o retrato inicial somando o que o lote já baixou.
 const plannedKey=data.targetType+':'+data.targetId+':'+data.itemId,plannedBefore=planned?.get(plannedKey)||{count:0,volume:0};
 if(data.status!=='cancelled'&&data.mode==='record'&&partialBalance&&data.volumeMl!=null&&data.volumeMl+plannedBefore.volume>item.remainingQuantity+(alreadyUsed?Number(metadata?.data.volumeMl||0):0))fail('A quantidade ultrapassa o saldo contratado de '+item.remainingQuantity+' '+item.unit+'. Confira antes de salvar.');
 if(data.status!=='cancelled'&&item.quantity!=null&&item.used+plannedBefore.count-alreadyUsed+1-replaces>item.quantity&&!partialBalance)fail('Todas as sessões deste item já foram utilizadas. Confira o histórico antes de acrescentar outra.');
 const on=data.mode==='link'?visit?.performed_on:data.performedOn,start=control.startOn||control.purchaseOn;
 if(!on||on>clinicToday()||start&&on<start||control.endOn&&on>control.endOn)fail('Informe a data real dentro da vigência conhecida da contratação.');
 const payloads=[];
 if(data.mode!=='link'){
  const clinicalId=financeReceiptIdentity(body.requestId+':session-clinical');
  const raw={...(data.mode==='edit'?{id:procedureId,version:body.procedureVersion,chartVersion:body.metadataVersion,maintenanceOn:visit.maintenance_on,manualSteps:visit.manual_steps}:{}),procedureKey:data.procedureKey,performedOn:data.performedOn,notes:data.notes,status:data.status,amount:0,personVersion:body.personVersion};
  const chartData={...(metadata?.data||{}),name:item.name,quantity:1,volumeMl:data.volumeMl,product:data.product,lot:data.lot,professional:data.executor,guidanceDelivered:data.guidanceDelivered,contractSession:{targetType:data.targetType,targetId:data.targetId,itemId:data.itemId},...(item.catalogId?{catalogId:item.catalogId}:{})};
  if(data.volumeMl===null)delete chartData.volumeMl;
  const prepared=await prepareProcedure(db,raw,actor,clinicalId,body.personId,chartData,null,true);
  const payload={personId:body.personId,id:prepared.metadataId,requestId:clinicalId,fingerprint:chartFingerprint('contract-session-clinical',{...data,procedureId}),eventId:randomUUID(),actorName:actor.actorName||'Acesso aberto',actorId:uuid(actor.actorId)?actor.actorId:null,...prepared};
  payloads.push({op:'patient-chart-procedure',payload});
 }
 if(replaces){
  // Fora do lote (o lote só aceita registro novo): grava na hora, como antes.
  await mutatePatientChart(db,'patient-chart-save',{personId:body.personId,id:item.historyId,version:item.historyVersion,requestId:financeReceiptIdentity(body.requestId+':replace-history'),kind:'planning',data:{mode:'contract-history',targetType:item.historyTargetType,targetId:item.historyTargetId,itemId:data.itemId,quantity:item.historyQuantity-1}},actor);
 }
 const link=validateContractControl({mode:'contract-use',targetType:data.targetType,targetId:data.targetId,itemId:data.itemId,procedureId,quantity:1,linked:true});
 const payload={personId:body.personId,id:linkId,version:previous?.version??0,kind:'planning',data:link,requestId:body.requestId,fingerprint,eventId:randomUUID(),actorName:actor.actorName||'Acesso aberto',actorId:uuid(actor.actorId)?actor.actorId:null};
 payloads.push({op:'patient-chart-save',payload});
 if(planned)planned.set(plannedKey,{count:plannedBefore.count+1,volume:Math.round((plannedBefore.volume+(data.volumeMl||0))*100)/100});
 return {payloads,procedureId};
}
async function saveContractSession(db,body,actor,fingerprint){
 const {payloads,procedureId}=await prepareContractSession(db,body,actor,fingerprint);
 let saved=null;
 for(const {op,payload} of payloads)[saved]=await db`SELECT geane_sheet.apply_patient_chart(${op},${JSON.stringify(payload)}::jsonb) AS result`;
 return {ok:true,result:{...saved.result,procedureId},chart:await readPatientChart(db,body.personId),detail:await getRelationshipPatient(db,body.personId)};
}
// Lote clínico atômico (Geane, 30/12/2026 19:43): todos os procedimentos
// marcados (preenchimento + botox + pacote, retorno, intercorrência)
// num envio só. Valida tudo contra um retrato só da ficha e uma versão
// só da pessoa; prepara todos os registros antes de gravar qualquer um
// e grava dentro da transação serializável de quem chama — se um item
// falhar, nenhum fica gravado (sem parcial) e tentar de novo com o
// mesmo requestId não duplica (replay pelo registro do lote).
async function saveClinicalBatch(db,body,actor,fingerprint){
 const current=await readPatientChart(db,body.personId);
 if(current.personId!==body.personId)fail('Abra a ficha atual antes de registrar.',409);
 const patient=await getRelationshipPatient(db,body.personId);
 if(patient.patient.profile_version!==body.personVersion)fail('A ficha mudou em outra janela. Atualize a ficha antes de salvar.',409);
 const planned=new Map(),payloads=[];
 // Cada registro de procedimento gravado sobe a versão da pessoa em 1
 // no banco; dentro do lote a versão anda junto, em sequência, em vez
 // de cada item conferir contra a versão velha e bater em conflito.
 let personVersion=body.personVersion;
 for(const [index,entry] of body.entries.entries()){
  const childRequestId=financeReceiptIdentity(body.requestId+':batch:'+index+':'+entry.type);
  if(entry.type==='contract-session'){
   const entryBody={...entry,personId:body.personId,requestId:childRequestId,personVersion};
   const prepared=await prepareContractSession(db,entryBody,actor,chartFingerprint('patient-chart-contract-session',entryBody),{current,planned});
   payloads.push(...prepared.payloads);personVersion++;
  }else if(entry.type==='procedure'){
   const entryBody={...entry,personId:body.personId,personVersion};
   const prepared=await prepareProcedure(db,entryBody,actor,financeReceiptIdentity(childRequestId+':procedure'),body.personId,entry.chartData||{});
   payloads.push({op:'patient-chart-procedure',payload:{personId:body.personId,id:financeReceiptIdentity(childRequestId+':entry'),version:0,requestId:childRequestId,fingerprint:chartFingerprint('patient-chart-procedure',entryBody),eventId:randomUUID(),actorName:actor.actorName||'Acesso aberto',actorId:uuid(actor.actorId)?actor.actorId:null,...prepared}});
   personVersion++;
  }else{
   const data=validateComboSession(entry.data,{today:clinicToday()});
   const procedures=await db`SELECT id,person_id,status,performed_on::text AS performed_on FROM geane_sheet.relationship_procedures WHERE person_id=${body.personId}::uuid`;
   validateComboSessionReferences(data,{entries:current.entries,procedures:plain(procedures),currentId:null,personId:body.personId});
   payloads.push({op:'patient-chart-save',payload:{personId:body.personId,id:financeReceiptIdentity(childRequestId+':combo'),version:0,kind:'combo-session',data,requestId:childRequestId,fingerprint:chartFingerprint('patient-chart-save',{personId:body.personId,kind:'combo-session',data}),eventId:randomUUID(),actorName:actor.actorName||'Acesso aberto',actorId:uuid(actor.actorId)?actor.actorId:null}});
  }
 }
 const result={saved:body.entries.length};
 // Uma transação só para gravar tudo (dentro da serializável de quem
 // chama, quando houver): falhou um item, volta tudo, sem parcial.
 await db.transaction([
  ...payloads.map(({op,payload})=>db`SELECT geane_sheet.apply_patient_chart(${op},${JSON.stringify(payload)}::jsonb) AS result`),
  db`INSERT INTO geane_sheet.patient_chart_requests(id,person_id,operation,fingerprint,result) VALUES(${body.requestId}::uuid,${body.personId}::uuid,${'patient-chart-clinical-batch'},${fingerprint},${JSON.stringify(result)}::jsonb)`,
 ]);
 return {ok:true,result,chart:await readPatientChart(db,body.personId),detail:await getRelationshipPatient(db,body.personId)};
}

/** Aviso em vez de bloqueio no registro de utilização (Geane, 09/12/2026):
 * com mensalidade em aberto (available === 0), a utilização pode ser
 * registrada quando a equipe confirma o aviso no ato do registro
 * (confirmOpenInstallment). A confirmação nunca amplia o contratado: vale
 * até as sessões restantes do item. Sem o sinal, a disponibilidade
 * financeira continua valendo. O pagamento segue em aberto. */
export function validateRecordUsageQuantity(use,item,{confirmOpenInstallment=false}={}){
 if(!item||!Number.isInteger(use?.quantity)||use.quantity<1)fail('Confira o atendimento, o item contratado e a quantidade.');
 const remaining=item.quantity==null?null:Math.max(0,item.quantity-item.used);
 if(confirmOpenInstallment&&item.available===0){
  if(remaining===null||use.quantity>remaining)fail('A quantidade ultrapassa as sessões contratadas restantes.');
 }else if(item.available===null||use.quantity>item.available)fail('A quantidade ultrapassa a disponibilidade financeira do item.');
 return true;
}

// Exclusão DEFINITIVA de documentos sem assinatura (Geane, 17/12/2026,
// caso Maria Eduarda em teste: apagar os gerados errados, deixar só a
// anamnese, sem arquivar). Mesma chave de exclusão da ficha, só admin,
// anamnese e documento assinado/parcial nunca entram. A função SQL
// (database/08-excluir-documentos-sem-assinatura.sql) apaga o documento,
// o registro de autorização de imagem pendente vinculado, sessões de
// assinatura que só reuniam esses documentos e os eventos do histórico
// que guardavam cópia do documento — some de verdade, não arquiva.
export function verifyDeletionKey(key){
 const expected=process.env.PATIENT_DELETION_KEY_HASH;
 if(!/^[a-f0-9]{64}$/.test(expected||''))fail('A chave de exclusão ainda não foi configurada.',503);
 const supplied=createHash('sha256').update(typeof key==='string'?key.trim():'').digest();
 if(!timingSafeEqual(supplied,Buffer.from(expected,'hex')))fail('Chave de exclusão inválida.',403);
 return true;
}
async function deleteUnsignedPatientDocuments(db,body,actor,fingerprint){
 const ids=body.documents.map(row=>row.id);
 const rows=await db`SELECT id,version,data FROM geane_sheet.patient_chart_entries WHERE person_id=${body.personId}::uuid AND kind='patient-document' AND id=ANY(${ids}::uuid[])`;
 if(rows.length!==ids.length)fail('Documento não encontrado nesta ficha. Atualize a ficha antes de excluir.',404);
 for(const expected of body.documents){
  const row=rows.find(item=>item.id===expected.id);
  if(row.version!==expected.version)fail('Um documento mudou em outra janela. Atualize a ficha antes de excluir.',409);
  if(row.data.category==='anamnesis')fail('A anamnese não é excluída por aqui.',409);
  if(!deletableUnsignedDocument(row))fail('Só documento ainda sem nenhuma assinatura pode ser excluído definitivamente. Documento assinado fica no prontuário.',409);
 }
 const payload={personId:body.personId,documents:body.documents,requestId:body.requestId,fingerprint};
 let saved;
 try{
  [saved]=await db`SELECT geane_sheet.remove_unsigned_patient_documents(${JSON.stringify(payload)}::jsonb) AS result`;
 }catch(error){
  if(error.code==='42883')fail('A exclusão definitiva ainda não foi liberada no banco. Aplique a migração 08 antes de tentar de novo.',503);
  if(error.code==='P0002')fail('Documento não encontrado nesta ficha. Atualize a ficha antes de excluir.',404);
  if(['40001','23503','40P01','55P03'].includes(error.code))fail(error.message||'Um documento mudou em outra janela. Atualize a ficha antes de excluir.',409);
  throw error;
 }
 return {ok:true,result:saved.result,chart:await readPatientChart(db,body.personId)};
}

async function mutatePatientDocument(db,action,body,actor,fingerprint){
 // Transições de Documentos/EstetikSign (§05): a assinatura nunca é
 // simulada — a validação e o hash acontecem aqui, no servidor, sobre o
 // corpo congelado do documento. O documento assinado só muda por nova
 // versão ou termo aditivo.
 const today=clinicToday();
 const readDocument=async(id)=>{
  const [row]=await db`SELECT id,version,data FROM geane_sheet.patient_chart_entries WHERE id=${id}::uuid AND person_id=${body.personId}::uuid AND kind='patient-document' AND NOT archived`;
  if(!row)fail('Documento não encontrado nesta ficha.',404);
  return row;
 };
 const apply=async(row,data)=>{
  const payload={personId:body.personId,id:row.id,version:row.version,kind:'patient-document',data:validateChartData('patient-document',data),requestId:body.requestId,fingerprint,eventId:randomUUID(),actorName:actor.actorName||'Acesso aberto',actorId:uuid(actor.actorId)?actor.actorId:null};
  const [saved]=await db`SELECT geane_sheet.apply_patient_chart(${'patient-chart-save'},${JSON.stringify(payload)}::jsonb) AS result`;
  return {ok:true,result:saved.result,chart:await readPatientChart(db,body.personId)};
 };
 // Termo de imagem assinado presencialmente (Geane, 17/12/2026): a
 // paciente responde Sim ou Não em cada destino de divulgação na tela de
 // assinar; o acompanhamento clínico é obrigatório (respaldo/prontuário)
 // e nunca vem como pergunta. As respostas entram no corpo ANTES da
 // assinatura, para o hash cobrir o texto já marcado — igual ao link
 // remoto. Sem resposta em algum destino, não assina.
 const withImagePurposes=(data,by)=>{
  if(data.category!=='image-authorization')return data;
  if(!own(body.imagePurposes))fail('Responda Sim ou Não em cada pergunta de divulgação do termo de uso de imagem.');
  const purposes=validateImageAuthorization({purposes:body.imagePurposes}).purposes;
  if(IMAGE_PURPOSES.some(([id])=>id!=='clinical'&&!['granted','refused'].includes(purposes[id])))fail('Responda Sim ou Não em cada pergunta de divulgação do termo de uso de imagem.');
  const term=data.imageAuthorization?.term||'until-revoked';
  return {...data,body:markImageTermBody(data.body,purposes,term),imageAuthorization:{purposes,term,termLabel:imageTermLabel(term),expiresOn:null},fields:{...(data.fields||{}),imagePurposes:IMAGE_PURPOSES.filter(([id])=>purposes[id]==='granted').map(([,label])=>label).join('; ')||'Nenhum destino autorizado',imageTerm:imageTermLabel(term)},audit:[...(data.audit||[]),{on:today,by,action:'destinos-assinalados',note:'Termo de imagem respondido pela paciente antes de assinar: acompanhamento clínico obrigatório e Sim ou Não em cada destino de divulgação.'}]};
 };
 // Depois de assinar, o registro de finalidades vinculado acompanha o
 // documento (mesmo cuidado do link remoto): respostas, prazo e, quando o
 // documento fecha assinado, data/status ativos na ficha.
 const syncImageAuthorization=async(documentId,data)=>{
  if(data.category!=='image-authorization')return;
  const [auth]=await db`SELECT id,version,data FROM geane_sheet.patient_chart_entries WHERE person_id=${body.personId}::uuid AND kind='image-authorization' AND NOT archived AND data->>'documentId'=${documentId} ORDER BY created_at DESC LIMIT 1`;
  if(!auth)return;
  const purposes=data.imageAuthorization?.purposes||{};
  const signed=data.status==='signed';
  const patientSignature=(data.signatures||[]).find(signature=>signature.role==='patient');
  const authData={...auth.data,purposes,term:data.imageAuthorization?.term||auth.data.term,signedBy:auth.data.signedBy||patientSignature?.name||'Paciente',signedOn:signed?today:(auth.data.signedOn||null),status:signed?'active':(auth.data.status||'pending'),audit:[...(auth.data.audit||[]),{on:today,by:actor.actorName||'Equipe',action:signed?'termo-imagem-assinado':'destinos-assinalados',note:signed?'Termo de uso de imagem assinado presencialmente pela paciente.':'Destinos do termo de imagem respondidos pela paciente na assinatura presencial; aguardando concluir as assinaturas.'}]};
  const payload={personId:body.personId,id:auth.id,version:auth.version,kind:'image-authorization',data:validateChartData('image-authorization',authData),requestId:financeReceiptIdentity(body.requestId+':image-auth'),fingerprint:chartFingerprint('image-auth-sync',{documentId,seed:body.requestId}),eventId:randomUUID(),actorName:actor.actorName||'Acesso aberto',actorId:uuid(actor.actorId)?actor.actorId:null};
  await db`SELECT geane_sheet.apply_patient_chart(${'patient-chart-save'},${JSON.stringify(payload)}::jsonb) AS result`;
 };
 if(action==='patient-document-addendum'){
  const original=await readDocument(body.originalDocumentId);
  const data=buildAddendumDocument({original:{id:original.id,...original.data},changes:body.changes,template:body.templateId?{id:body.templateId,body:body.templateBody||''}:null,today});
  const payload={personId:body.personId,id:financeReceiptIdentity(body.requestId+':addendum'),version:0,kind:'patient-document',data:validateChartData('patient-document',data),requestId:body.requestId,fingerprint,eventId:randomUUID(),actorName:actor.actorName||'Acesso aberto',actorId:uuid(actor.actorId)?actor.actorId:null};
  const [saved]=await db`SELECT geane_sheet.apply_patient_chart(${'patient-chart-save'},${JSON.stringify(payload)}::jsonb) AS result`;
  return {ok:true,result:saved.result,chart:await readPatientChart(db,body.personId)};
 }
 const row=await readDocument(body.documentId);
 if(action==='patient-document-edit-resend'){
  // Cliente viu erro antes de assinar: gera NOVA versão do contrato ou
  // do documento com campos manuais (distrato/modelo personalizado,
  // 29/12/2026), a anterior fica substituída (histórico/audit
  // preservados) e o link já enviado deixa de valer para ela.
  // Assinado (ou com alguma assinatura) é imutável — correção só por
  // novo documento/aditivo.
  const isContract=row.data.category==='contract';
  const noun=isContract?'Contrato':'Documento',nounLower=isContract?'contrato':'documento';
  if(!isContract&&!isManualFieldsDocument(row.data))fail('Editar e reenviar vale para o contrato ou documento com campos manuais ainda não assinado.',409);
  if(row.version!==body.documentVersion)fail('O '+nounLower+' mudou em outra janela. Atualize a ficha antes de continuar.',409);
  if((row.data.signatures||[]).length||['signed','partially-signed'].includes(row.data.status))fail(noun+' já assinado não muda. Correção só por novo documento ou termo aditivo.',409);
  if(['cancelled','superseded','archived'].includes(row.data.status))fail('Este '+nounLower+' já foi substituído ou arquivado. Abra a versão atual na ficha.',409);
  const next=validateChartData('patient-document',body.data);
  if(next.category!==row.data.category||(next.signatures||[]).length)fail('Confira o texto corrigido do '+nounLower+'.');
  const newId=financeReceiptIdentity(body.requestId+':contract-resend');
  const contractVersion=(row.data.contractVersion||1)+1;
  const documentVersion=(row.data.documentVersion||row.data.contractVersion||1)+1;
  const applyEntry=async(id,version,kind,data,seed)=>{
   const payload={personId:body.personId,id,version,kind,data:validateChartData(kind,data),requestId:financeReceiptIdentity(body.requestId+':'+seed),fingerprint:chartFingerprint('contract-edit-resend',{id,seed,requestId:body.requestId}),eventId:randomUUID(),actorName:actor.actorName||'Acesso aberto',actorId:uuid(actor.actorId)?actor.actorId:null};
   const [saved]=await db`SELECT geane_sheet.apply_patient_chart(${'patient-chart-save'},${JSON.stringify(payload)}::jsonb) AS result`;
   return saved.result;
  };
  const newData={...next,status:'awaiting-signature',...(isContract?{contractVersion}:{documentVersion}),supersedesDocumentId:row.id,signatures:[],modality:null,verificationCode:null,hash:null,previewApprovedOn:today,previewApprovedBy:next.previewApprovedBy||actor.actorName||'Equipe',reviewedOn:today,reviewedBy:next.reviewedBy||actor.actorName||'Equipe',versionHistory:[...(row.data.versionHistory||[]),{version:isContract?contractVersion:documentVersion,on:today,by:actor.actorName||'Equipe',note:'Nova versão do '+nounLower+' gerada após correção antes da assinatura; versão anterior substituída e link anterior invalidado.'}],audit:[...(row.data.audit||[]),{on:today,by:actor.actorName||'Equipe',action:'editar-e-reenviar',note:noun+' corrigido antes da assinatura e aprovado para reenviar. A versão anterior foi substituída, sem apagar o histórico.'}]};
  const result=await applyEntry(newId,0,'patient-document',newData,'new');
  await applyEntry(row.id,row.version,'patient-document',{...row.data,status:'superseded',supersededByDocumentId:newId,audit:[...(row.data.audit||[]),{on:today,by:actor.actorName||'Equipe',action:'substituido',note:'Versão substituída por '+nounLower+' corrigido antes da assinatura. Link anterior invalidado; histórico preservado.'}]},'old');
  const sessions=await db`SELECT id,version,data FROM geane_sheet.patient_chart_entries WHERE person_id=${body.personId}::uuid AND kind='signature-session' AND NOT archived`;
  for(const session of sessions||[]){
   const ids=session.data.documentIds||[];
   if(session.data.status!=='open'||!ids.includes(row.id))continue;
   const remaining=ids.filter(id=>id!==row.id);
   const data=remaining.length
    ?{...session.data,documentIds:remaining,events:[...(session.data.events||[]),{on:today,by:actor.actorName||'Equipe',action:'contrato-substituido',note:noun+' corrigido saiu deste link; nova versão será reenviada em link novo.'}]}
    :{...session.data,status:'cancelled',remoteLink:session.data.remoteLink?{...session.data.remoteLink,status:'cancelled'}:session.data.remoteLink,events:[...(session.data.events||[]),{on:today,by:actor.actorName||'Equipe',action:'link-invalidado',note:'Link invalidado: '+nounLower+' corrigido antes da assinatura e reenviado em nova versão.'}]};
   await applyEntry(session.id,session.version,'signature-session',data,'session:'+session.id);
  }
  return {ok:true,result:{id:newId,version:result?.version||1,...(isContract?{contractVersion}:{documentVersion})},chart:await readPatientChart(db,body.personId)};
 }
 if((row.data.category==='contract'||isManualFieldsDocument(row.data))&&['draft','awaiting-review'].includes(row.data.status))fail(row.data.category==='contract'?'Aprove a prévia do contrato antes de enviar para a paciente assinar.':'Confira o documento inteiro e aprove antes de enviar para a paciente assinar.',409);
 if(row.version!==body.documentVersion)fail('O documento mudou em outra janela. Atualize a ficha antes de continuar.',409);
 if(action==='patient-document-sign'){
  // Só a paciente responde os destinos; a profissional assina depois sem
  // poder trocar as respostas dela.
  const prepared=(body.signature?.role||'patient')==='patient'?withImagePurposes(row.data,'Paciente (presencial)'):row.data;
  const {data,evidence}=applyDocumentSignature({id:row.id,...prepared},{...body.signature,modality:body.signature.modality||'estetiksign-presential'},{today,actorName:actor.actorName});
  const result=await apply(row,data);
  await syncImageAuthorization(row.id,data);
  return {...result,chart:await readPatientChart(db,body.personId),evidence};
 }
 if(action==='patient-document-remote-link'){
  const link=createRemoteLink({channel:body.channel,contact:body.contact||'',daysValid:body.daysValid||7,today});
  const data={...row.data,remoteLink:link,status:row.data.status==='draft'?'awaiting-signature':row.data.status,audit:[...(row.data.audit||[]),{on:today,by:actor.actorName||'Equipe',action:'link-remoto',note:`Link de assinatura remota enviado por ${body.channel}. Abrir o link não é assinar.`}]};
  return apply(row,data);
 }
 if(action==='patient-document-remote-sign'){
  const consumed=consumeRemoteLink({id:row.id,...row.data},{token:body.token,code:body.code,today});
  const prepared=withImagePurposes(consumed,'Paciente (link remoto)');
  const {data,evidence}=applyDocumentSignature({id:row.id,...prepared},{...body.signature,modality:'estetiksign-remote',identityConfirmed:true,documentAlternative:false,professionalName:body.signature.professionalName||'Equipe da clínica'},{today,actorName:actor.actorName});
  const result=await apply(row,data);
  await syncImageAuthorization(row.id,data);
  return {...result,chart:await readPatientChart(db,body.personId),evidence};
 }
 if(action==='patient-document-physical'){
  const data=applyPhysicalSignature({id:row.id,...row.data},{...body,role:body.role||'patient'},{today});
  return apply(row,data);
 }
 fail('Operação de documentos não encontrada.',404);
}


// Trava de custo (13/12/2026): contratação nova de item do catálogo não
// pode ficar abaixo do preço de custo, a não ser com "cortesia" marcada
// explicitamente. Tipo "Outro" não é procedimento e fica fora da trava.
// Contratos antigos (edição/correção) nunca são reprecificados aqui.
const brl=cents=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(cents/100);
export async function assertContractAboveCost(db,data,{enforceActive=false}={}){
 if(!data||data.terms?.type==='other'||data.terms?.courtesy===true||data.chartData?.pricing?.courtesy===true)return true;
 const catalogId=data.chartData?.catalogId||data.chartData?.pricing?.catalogId;
 if(!catalogId)return true;
 const state=await readClinicSettings(db);
 const item=findClinicCatalogItem(state.items,catalogId);
 if(!item)return true;
 if(enforceActive&&item.active===false)fail(`"${item.name}" está desativado e não aparece nas escolhas novas. Reative na Precificação para contratar.`,409);
 const costCents=catalogItemCostCents(item,state.pricingBasis);
 const check=checkPriceAgainstCost({amountCents:Math.round(Number(data.amount)*100),costCents});
 if(!check.ok)fail(`Valor abaixo do preço de custo: "${item.name}" custa ${brl(check.costCents)} e o valor contratado é ${brl(check.amountCents)}. Ajuste o valor ou marque "cortesia" explicitamente para prosseguir.`);
 return true;
}


// Anti-duplicação de documentos em TODAS as fichas (Geane, 17/12/2026).
// Criar contrato/termo de imagem/TCLE/anamnese que já existe aguardando
// assinatura devolve o existente em vez de criar outro; duplicados antigos
// ainda sem assinatura são arquivados (histórico preservado) mantendo um
// único. Documento assinado nunca é arquivado por esta limpeza; contrato
// já assinado também arquiva cópias sem assinatura do mesmo dia/vínculo.
async function archiveDuplicateDocuments(db,body,actor,rows,{preferId=null,extraArchive=[]}={}){
 const extras=new Map();
 for(const group of duplicateDocumentGroups(rows,{preferId}))for(const row of group.archive)extras.set(row.id,row);
 for(const row of extraArchive)extras.set(row.id,row);
 const archived=[];
 for(const row of extras.values()){
  const data=validateChartData('patient-document',{...row.data,status:'archived',audit:[...(row.data.audit||[]),{on:clinicToday(),by:'Sistema',action:'arquivamento-duplicado',note:'Documento duplicado arquivado automaticamente; mantido um único documento aguardando assinatura. Histórico preservado.'}]});
  const payload={personId:body.personId,id:row.id,version:row.version,kind:'patient-document',data,requestId:financeReceiptIdentity(body.requestId+':dedup-archive:'+row.id),fingerprint:chartFingerprint('patient-chart-save',{personId:body.personId,id:row.id,kind:'patient-document',data}),eventId:randomUUID(),actorName:actor.actorName||'Acesso aberto',actorId:uuid(actor.actorId)?actor.actorId:null};
  await db`SELECT geane_sheet.apply_patient_chart(${'patient-chart-save'},${JSON.stringify(payload)}::jsonb) AS result`;
  archived.push(row.id);
 }
 return archived;
}
async function dedupePatientDocumentSave(db,body,actor,payload){
 const rows=await db`SELECT id,version,data,created_at FROM geane_sheet.patient_chart_entries WHERE person_id=${body.personId}::uuid AND kind='patient-document' AND NOT archived`;
 const existing=body.id?rows.find(row=>row.id===body.id):null;
 // Assinado é imutável no servidor também para o distrato/modelo com
 // campos manuais (29/12/2026), não só para o contrato: gravar por
 // cima com corpo/campos diferentes é recusado; arquivar sem mudar o
 // conteúdo continua possível.
 if(existing&&(existing.data.category==='contract'||isManualFieldsDocument(existing.data))&&((existing.data.signatures||[]).length||['signed','partially-signed'].includes(existing.data.status))){
  const sameContent=existing.data.body===payload.data.body&&JSON.stringify(existing.data.fields||{})===JSON.stringify(payload.data.fields||{})&&JSON.stringify(existing.data.manualFields||[])===JSON.stringify(payload.data.manualFields||[])&&JSON.stringify(existing.data.signatures||[])===JSON.stringify(payload.data.signatures||[]);
  if(!sameContent||![existing.data.status,'archived'].includes(payload.data.status))fail((existing.data.category==='contract'?'Contrato':'Documento')+' já assinado não muda. Correção só por novo documento ou termo aditivo.',409);
 }
 const key=duplicateDocumentKey(payload.data);
 if(!existing&&key&&DOCUMENT_DEDUP_UNSIGNED_STATUSES.includes(payload.data.status)){
  const sameKey=rows.filter(row=>duplicateDocumentKey(row.data)===key);
  const signedContract=payload.data.category==='contract'?sameKey.find(row=>row.data.status==='signed'):null;
  if(signedContract){
   await archiveDuplicateDocuments(db,body,actor,rows,{extraArchive:sameKey.filter(row=>DOCUMENT_DEDUP_UNSIGNED_STATUSES.includes(row.data.status))});
   return {duplicate:signedContract};
  }
  const unsigned=sameKey.filter(row=>DOCUMENT_DEDUP_UNSIGNED_STATUSES.includes(row.data.status));
  if(unsigned.length){
   const groups=duplicateDocumentGroups(rows);
   const group=groups.find(row=>row.key===key);
   const keep=group?.keep||unsigned.sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')))[0];
   await archiveDuplicateDocuments(db,body,actor,rows,{preferId:keep.id});
   return {duplicate:keep};
  }
 }
 const inactive=['archived','cancelled','superseded'].includes(payload.data.status);
 await archiveDuplicateDocuments(db,body,actor,inactive?rows.filter(row=>row.id!==payload.id):rows,{preferId:existing&&!inactive?payload.id:null});
 return {};
}

export async function mutatePatientChart(db,action,body,actor={}){
 const actorRole=actor.user?.role||actor.role,normalized=validateChartRequest(action,body,{allowHistoricalDocument:actorRole==='admin'});
 // A chave de exclusão nunca entra no fingerprint gravado.
 const {key:_deletionKey,...fingerprintBody}=body||{},fingerprint=chartFingerprint(action,fingerprintBody);
 if(action==='patient-document-delete-unsigned'){
  if(actorRole!=='admin')fail('Só a administradora pode excluir documentos definitivamente.',403);
  verifyDeletionKey(body.key);
 }
 if((action==='patient-chart-contract-session'||action==='patient-chart-clinical-batch'||action==='patient-chart-save'&&normalized.kind==='appointment'&&normalized.data.contractSession)&&db.serializable){
  try{return await db.serializable(scoped=>mutatePatientChart(scoped,action,body,actor));}
  catch(error){if(['patient-chart-contract-session','patient-chart-clinical-batch'].includes(action)&&['40001','40P01'].includes(error.code))fail('A ficha mudou durante o salvamento. Nada foi gravado — confira os dados e tente salvar de novo.',409);throw error;}
 }
 const operation=action==='patient-document-delete-unsigned'?action:['patient-chart-cancel-contract','patient-chart-contract-session','patient-chart-relationship-loyalty','patient-chart-relationship-referral-release','patient-chart-relationship-cashback-use'].includes(action)||action.startsWith('patient-document-')?'patient-chart-save':action;
 if(action.startsWith('patient-chart-relationship-'))return mutatePatientRelationship(db,action,body,actor,fingerprint);
 const [prior]=await db`SELECT person_id,operation,fingerprint,result FROM geane_sheet.patient_chart_requests WHERE id=${body.requestId}::uuid`;
 if(prior){if(prior.person_id!==body.personId||prior.operation!==operation||prior.fingerprint!==fingerprint)fail('Este envio já foi usado em outra alteração. Reabra a ficha.',409);return {ok:true,result:{...prior.result,replayed:true},chart:await readPatientChart(db,body.personId),...(['patient-chart-perform','patient-chart-procedure','patient-chart-contract','patient-chart-contract-perform','patient-chart-proposal-contract','patient-chart-proposal-group','patient-chart-contract-price','patient-chart-contract-session','patient-chart-clinical-batch'].includes(action)?{detail:await getRelationshipPatient(db,body.personId)}:{})};}
 if(action==='patient-chart-contract-session')return saveContractSession(db,body,actor,fingerprint);
 if(action==='patient-chart-clinical-batch')return saveClinicalBatch(db,body,actor,fingerprint);
 if(action==='patient-document-delete-unsigned')return deleteUnsignedPatientDocuments(db,body,actor,fingerprint);
 if(action.startsWith('patient-document-')&&action!=='patient-document-verify')return mutatePatientDocument(db,action,body,actor,fingerprint);
 let planId=body.id,planVersion=body.version??0;
 if(action==='patient-chart-save'&&normalized.kind==='planning'&&normalized.data.mode==='procedure-plan'&&!body.id){
  const existing=await db`SELECT id,version,kind,data,archived,created_at FROM geane_sheet.patient_chart_entries WHERE person_id=${body.personId}::uuid AND kind='planning' AND NOT archived`;
  const dup=findDuplicateProcedurePlan(existing,normalized.data);
  if(dup){planId=dup.id;planVersion=dup.version;}
 }
 const payload={personId:body.personId,id:planId||randomUUID(),version:planVersion,kind:normalized.kind,data:normalized.data,requestId:body.requestId,fingerprint,eventId:randomUUID(),actorName:actor.actorName||'Acesso aberto',actorId:uuid(actor.actorId)?actor.actorId:null};
 if(action==='patient-chart-save'&&normalized.kind==='patient-document'){
  const {duplicate}=await dedupePatientDocumentSave(db,body,actor,payload);
  if(duplicate)return {ok:true,result:{id:duplicate.id,version:duplicate.version,duplicate:true},chart:await readPatientChart(db,body.personId)};
 }

 if(action==='patient-chart-remove-contract'){
  try{
   const [{result}]=await db`SELECT geane_sheet.remove_chart_contract(${JSON.stringify(payload)}::jsonb) AS result`;
   return {ok:true,result,chart:await readPatientChart(db,body.personId)};
  }catch(error){
   if(error.code==='P0002')fail('Contratação não encontrada nesta ficha.',404);
   throw error;
  }
 }
 if(action==='patient-chart-remove-budget'){
  try{
   const [{result}]=await db`SELECT geane_sheet.remove_chart_budget(${JSON.stringify(payload)}::jsonb) AS result`;
   return {ok:true,result,chart:await readPatientChart(db,body.personId)};
  }catch(error){
   if(error.code==='P0002')fail('Orçamento não encontrado nesta ficha.',404);
   if(error.code==='23503')fail('Não foi possível excluir o orçamento. Nenhum registro foi alterado.',409);
   if(['40001','40P01'].includes(error.code))fail('O orçamento mudou. Atualize a ficha antes de excluir.',409);
   throw error;
  }
 }
 if(action==='patient-chart-contract-price'){
  const [agreement]=await db`SELECT * FROM geane_sheet.patient_chart_entries WHERE id=${body.id}::uuid AND person_id=${body.personId}::uuid AND kind='contract' AND NOT archived`;
  if(!agreement||!['active','performed'].includes(agreement.data.status))fail('Escolha uma contratação em uso nesta ficha.',404);
  if(agreement.version!==body.version)fail('A contratação mudou. Reabra a edição do valor.',409);
  const [ledger,sale]=await db.transaction([
   db`SELECT id,version,data,archived FROM geane_sheet.finance_items WHERE kind='installment' AND NOT archived AND data->>'personId'=${body.personId} AND data->>'chartContractId'=${body.id}`,
   db`SELECT id,version,data,archived FROM geane_sheet.finance_items WHERE id=${body.id}::uuid AND kind='revenue' AND NOT archived AND data->>'personId'=${body.personId} AND data->>'chartContractId'=${body.id}`
  ],{readOnly:true,isolationLevel:'RepeatableRead'});
  if(ledger.length!==1||sale.length!==1||ledger[0].id!==body.ledgerId)fail('Confira o parcelamento da contratação antes de corrigir o valor.',409);
  if(ledger[0].version!==body.ledgerVersion)fail('O saldo mudou. Reabra a edição para conferir os pagamentos recentes.',409);
  const adjustment=prepareContractPriceCorrection({agreement,ledger:ledger[0],sale:sale[0],amount:body.amount,requestId:body.requestId,actor});
  adjustment.data.notes=body.notes;
  validateChartData('contract',adjustment.data);
  const [row]=await db`SELECT geane_sheet.apply_chart_contract_price(${JSON.stringify({...payload,...adjustment,reason:body.reason.trim()})}::jsonb) AS result`;
  return {ok:true,result:row.result,chart:await readPatientChart(db,body.personId),detail:await getRelationshipPatient(db,body.personId)};
 }
 if(action==='patient-chart-cancel-contract'){
  const current=await readPatientChart(db,body.personId);
  if(current.personId!==body.personId)fail('Abra a ficha atual antes de cancelar.',409);
  const agreement=current.entries.find(row=>row.id===body.id&&row.kind==='contract'&&!row.archived);
  const control=current.contractControl.contracts.find(row=>row.targetId===body.id&&row.targetType==='contract');
  if(!agreement||!control||!['active','performed'].includes(agreement.data.status))fail('Esta venda já foi cancelada ou não está mais disponível.',409);
  if(agreement.version!==body.version)fail('A contratação mudou. Atualize a ficha antes de cancelar.',409);
  const impact={total:control.total,balance:control.balance,cash:control.cash,used:control.used,
   pendingDeposits:control.receipts.filter(row=>!row.receivedOn&&(!row.chargeStatus||row.chargeStatus==='approved')).length,
   scheduled:current.entries.filter(row=>row.kind==='appointment'&&!row.archived&&row.data.contractId===body.id&&['scheduled','confirmed'].includes(row.data.status)).length};
  if(JSON.stringify(stable(body.impact))!==JSON.stringify(stable(impact)))fail('Os valores ou atendimentos mudaram. Reabra a conferência antes de cancelar.',409);
  const notes=[agreement.data.notes,`Cancelamento da venda em ${clinicToday()}: ${body.reason.trim()}`].filter(Boolean).join('\n');
  payload.data={...agreement.data,status:'cancelled',notes};
  const [row]=await db`SELECT geane_sheet.apply_patient_chart(${operation},${JSON.stringify(payload)}::jsonb) AS result`;
  return {ok:true,result:row.result,chart:await readPatientChart(db,body.personId)};
 }
 if(action==='patient-chart-save'&&normalized.kind==='planning'&&normalized.data.mode==='contract-history'){
  const data=normalized.data,current=await readPatientChart(db,body.personId);
  if(current.personId!==body.personId)fail('Abra a ficha atual antes de alterar o histórico.',409);
  const control=current.contractControl.contracts.find(row=>row.targetId===data.targetId&&row.targetType===data.targetType||data.targetType==='ledger'&&row.ledgerId===data.targetId);
  const item=control?.items.find(row=>row.id===data.itemId);
  if(!item)fail('Escolha um item desta contratação.',409);
  const id=financeReceiptIdentity(`${body.personId}:contract-history:${data.targetType}:${data.targetId}:${data.itemId}`);
  if(item.historyId&&item.historyId!==id||body.id&&body.id!==id||(item.historyVersion??0)!==payload.version)fail('O histórico mudou. Atualize a ficha antes de salvar.',409);
  payload.id=id;
 }
 if(action==='patient-chart-save'&&normalized.kind==='planning'&&['contract-control','contract-use'].includes(normalized.data.mode)){
  const data=normalized.data,current=await readPatientChart(db,body.personId);
  if(current.personId!==body.personId)fail('Abra a ficha atual antes de alterar o vínculo.',409);
  const control=current.contractControl.contracts.find(row=>row.targetId===data.targetId&&row.targetType===data.targetType);
  if(!control)fail('A contratação não está mais disponível nesta ficha.',409);
  payload.id=financeReceiptIdentity(data.mode==='contract-control'?`${body.personId}:contract-control:${data.targetType}:${data.targetId}`:`${body.personId}:contract-use:${data.procedureId}`);
  if(body.id&&body.id!==payload.id)fail('Atualize a ficha antes de salvar.',409);
  const previous=current.entries.find(row=>row.id===payload.id);
  if((previous?.version??0)!==payload.version)fail('O vínculo ou a configuração mudou. Atualize a ficha.',409);
  if(data.mode==='contract-control'){
   if(control.uses.some(use=>!data.items.some(item=>item.id===use.itemId)))fail('Mantenha os itens que já têm utilizações vinculadas.');
   const sessions=previous?.data.sessions??[];
   if(body.recordUsage!==undefined){
    const use=body.recordUsage,item=control.items.find(row=>row.id===use?.itemId);
    if(!control.historyReviewed)fail('Confira as utilizações anteriores antes de registrar uma nova.');
    validateRecordUsageQuantity(use,item,{confirmOpenInstallment:body.confirmOpenInstallment===true});
    const start=control.startOn||control.purchaseOn;
    if(!validDay(use.on)||use.on>clinicToday()||start&&use.on<start||control.endOn&&use.on>control.endOn)fail('Informe a data real da utilização dentro da vigência conhecida.');
    if(sessions.length>=1000)fail('Este contrato atingiu o limite de utilizações.');
    payload.data={...previous.data,sessions:[...sessions,{id:body.requestId,itemId:use.itemId,on:use.on,quantity:use.quantity}]};
   }else if(body.cancelUsageId!==undefined){
    if(!previous||!sessions.some(use=>use.id===body.cancelUsageId&&!use.cancelled))fail('Utilização não encontrada neste contrato.',404);
    payload.data={...previous.data,sessions:sessions.map(use=>use.id===body.cancelUsageId?{...use,cancelled:true}:use)};
   }else if(sessions.length)payload.data.sessions=sessions;
  }else if(data.linked){
   if(!current.contractControl.unlinkedVisits.some(row=>row.id===data.procedureId)||!control.items.some(item=>item.id===data.itemId))fail('Escolha um atendimento sem outro vínculo e um item deste contrato.');
  }else if(!previous||previous.data.linked===false||previous.data.targetId!==data.targetId||previous.data.targetType!==data.targetType){
   fail('O atendimento não está mais vinculado a esta contratação.',409);
  }
 }
 if (action === 'patient-chart-save' && normalized.kind === 'identity' && body.id) {
  const [previous] = await db`SELECT data FROM geane_sheet.patient_chart_entries
    WHERE id=${body.id}::uuid AND person_id=${body.personId}::uuid AND kind='identity' AND NOT archived`;
  if (previous?.data?.intake) payload.data.intake = previous.data.intake;
 }
 if(action==='patient-chart-save'&&isProposal({kind:normalized.kind,data:normalized.data})){
  const [previous]=body.id?await db`SELECT id,kind,data FROM geane_sheet.patient_chart_entries WHERE id=${body.id}::uuid AND person_id=${body.personId}::uuid`:[];
  if(previous)assertProposalEdit(previous.data,normalized.data);
  else if(normalized.data.items.some(item=>item.contractId||item.procedureId||item.status==='performed'))fail('Um novo orçamento deve conter somente itens pendentes.');
 }

 if(action==='patient-chart-proposal-group'){
  const [entry]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.patient_chart_entries WHERE id=${body.id}::uuid AND person_id=${body.personId}::uuid`;
  if(!entry||!isProposal(entry))fail('Orçamento não encontrado nesta ficha.',404);
  if(entry.version!==body.version)fail('O orçamento mudou em outra janela. Atualize a ficha.',409);
  const group=proposalGroup(entry,body.itemIds),client=normalized.data;
  if(body.appointment||client.status!=='active'||client.amount!==(client.terms?.feePassThrough?.patientTotal??group.amount)||client.procedureId||client.chartData.pricing||client.chartData.protocol||client.chartData.groupId||!['items','package'].includes(client.terms?.type))fail('Confira os procedimentos, o total e as condições do orçamento.');
  const terms=validateContractTerms({...client.terms,type:'items',items:group.items}),data={...client,procedureKey:'other',terms,proposalSource:group.source,proposalItems:group.items};
  const contractId=financeReceiptIdentity(body.requestId+':group'),requestId=financeReceiptIdentity(body.requestId+':group-contract'),patient=await getRelationshipPatient(db,body.personId);
  const contract={...payload,id:contractId,version:0,data,requestId,eventId:randomUUID(),fingerprint:chartFingerprint('proposal-group-child',{requestId,data})};
  Object.assign(contract,await prepareContractPayment({body:{...body,data},contractId,personId:body.personId,patient:patient.patient,actor}));
  const [saved]=await db`SELECT geane_sheet.apply_chart_proposal_group(${JSON.stringify({...payload,contract,itemIds:body.itemIds})}::jsonb) AS result`;
  return {ok:true,result:saved.result,chart:await readPatientChart(db,body.personId),detail:await getRelationshipPatient(db,body.personId)};
 }
 if(action==='patient-chart-proposal-contract'){
  const [proposal]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.patient_chart_entries WHERE id=${body.id}::uuid AND person_id=${body.personId}::uuid`;
  if(!proposal||!isProposal(proposal))fail('Orçamento não encontrado nesta ficha.',404);
  if(proposal.version!==body.version)fail('O orçamento mudou em outra janela. Atualize a ficha.',409);
  const quote=proposalQuote(proposal,body.itemId),data={...normalized.data,proposalSource:quote.source};
  if(quote.item.catalogId)data.chartData={...data.chartData,catalogId:quote.item.catalogId};
  if(data.status!=='active'||data.procedureId||data.procedureKey!==quote.item.procedureKey)fail('Mantenha o procedimento do orçamento e registre a realização após o atendimento.');
  assertProposalContract(quote,data);
  await assertContractAboveCost(db,data);
  if(data.chartData.groupId){const [used]=await db`SELECT id FROM geane_sheet.patient_chart_entries WHERE person_id=${body.personId}::uuid AND NOT archived AND (data->>'groupId'=${data.chartData.groupId} OR data->'chartData'->>'groupId'=${data.chartData.groupId}) LIMIT 1`;if(used)fail('Crie um novo protocolo para esta contratação.');}
  const contractId=financeReceiptIdentity(body.requestId+':proposal-contract'),contractRequestId=financeReceiptIdentity(body.requestId+':proposal-contract-request'),patient=await getRelationshipPatient(db,body.personId);
  const contract={...payload,id:contractId,version:0,data,requestId:contractRequestId,fingerprint:chartFingerprint('proposal-contract-child',{requestId:body.requestId,source:quote.source,data}),eventId:randomUUID()};
  Object.assign(contract,await prepareContractPayment({db,body:{...body,data},contractId,personId:body.personId,patient:patient.patient,actor}));
  if(body.appointment){const appointment=validateChartData('appointment',{...body.appointment,title:data.title,status:'scheduled',contractId});if(appointment.scheduledOn<data.contractedOn)fail('O agendamento deve ocorrer a partir da contratação.');contract.appointment={id:financeReceiptIdentity(body.requestId+':proposal-appointment'),data:appointment};}
  const [row]=await db`SELECT geane_sheet.apply_chart_proposal_contract(${JSON.stringify({...payload,itemId:body.itemId,contract})}::jsonb) AS result`;
  return {ok:true,result:row.result,chart:await readPatientChart(db,body.personId),detail:await getRelationshipPatient(db,body.personId)};
 }
 if(action==='patient-chart-save'&&normalized.kind==='planning'&&normalized.data.mode==='custom-protocol'&&normalized.data.installmentId){const [ledger]=await db`SELECT id,data FROM geane_sheet.finance_items WHERE id=${normalized.data.installmentId}::uuid AND kind='installment' AND NOT archived`;if(!ledger||ledger.data?.personId!==body.personId)fail('O parcelamento do protocolo deve pertencer à mesma paciente.');}
 if(['patient-chart-contract','patient-chart-contract-perform'].includes(action)){
  if(!body.id)payload.id=financeReceiptIdentity(body.requestId+':contract');
  const [previous]=body.id?await db`SELECT id,kind,version,data,archived FROM geane_sheet.patient_chart_entries WHERE id=${body.id}::uuid AND person_id=${body.personId}::uuid`:[];
  if(body.id&&(!previous||previous.kind!=='contract'||previous.archived))fail('Contratação não encontrada nesta ficha.',404);
  if(previous&&previous.version!==body.version)fail('A contratação mudou em outra janela. Atualize a ficha.',409);
  if(action==='patient-chart-contract'){
   if(previous){if(JSON.stringify(stable({...previous.data,notes:''}))!==JSON.stringify(stable({...normalized.data,notes:''})))fail('As condições contratadas são preservadas. Edite os recebimentos pelo Financeiro.');}
   else{
    if(normalized.data.proposalSource)fail('Contrate o item pelo orçamento para preservar seu vínculo.');
    if(normalized.data.status!=='active'||normalized.data.procedureId)fail('Uma contratação nova deve aguardar a realização.');
    if(normalized.data.chartData.groupId){const [used]=await db`SELECT id FROM geane_sheet.patient_chart_entries WHERE person_id=${body.personId}::uuid AND NOT archived AND (data->>'groupId'=${normalized.data.chartData.groupId} OR data->'chartData'->>'groupId'=${normalized.data.chartData.groupId}) LIMIT 1`;if(used)fail('Crie um novo protocolo para esta contratação.');}
    if(normalized.data.terms?.release==='installments'&&body.payment?.collection==='open')fail('Defina um parcelamento para liberar sessões por parcelas quitadas.');
    await assertContractAboveCost(db,normalized.data,{enforceActive:true});
    const patient=await getRelationshipPatient(db,body.personId);Object.assign(payload,await prepareContractPayment({db,body:{...body,data:normalized.data},contractId:payload.id,personId:body.personId,patient:patient.patient,actor}));
    if(body.appointment){
     const terms=normalized.data.terms;
     const selected=terms?.items.find(item=>item.id===(body.appointment.itemId||terms.items[0].id));
     if(terms&&!selected)fail('Escolha um procedimento desta contratação para agendar.');
     const contractSession=selected?{targetType:'contract',targetId:payload.id,itemId:selected.id}:undefined;
     const d=validateChartData('appointment',{...body.appointment,contractSession,title:selected?.name||normalized.data.title,status:'scheduled',contractId:payload.id});
     if(d.scheduledOn<normalized.data.contractedOn)fail('O agendamento deve ocorrer a partir da contratação.');
     if(terms){
      const [control]=buildContractControl({entries:[{id:payload.id,kind:'contract',data:normalized.data}],installments:payload.installment?[payload.installment]:[],
       revenue:[payload.receipt,...(payload.additionalReceipts??[])],today:clinicToday()}).contracts;
      if(!control?.items.find(item=>item.id===selected.id)?.available)fail('Este procedimento ainda não está liberado para agendar.');
      if(terms.startOn&&d.scheduledOn<terms.startOn||terms.endOn&&d.scheduledOn>terms.endOn)fail('Escolha uma data dentro da vigência da contratação.');
     }
     payload.appointment={id:financeReceiptIdentity(body.requestId+':contract-appointment'),data:d};
    }
   }
  }else{
   if(previous.data.status!=='active'||previous.data.procedureId)fail('Esta contratação já foi realizada ou cancelada. Atualize a ficha.',409);
   const current=await readPatientChart(db,body.personId);
   const control=current.contractControl.contracts.find(row=>row.targetType==='contract'&&row.targetId===previous.id);
   if(previous.data.terms)fail('Registre a realização pelo procedimento correspondente em Atendimentos.',409);
   // Aviso em vez de bloqueio (Geane, 10/12/2026, rodada 5): com saldo em
   // aberto, a realização pede a confirmação do aviso. A confirmação
   // também destrava o bloqueio de liberação quando o saldo em aberto é
   // a causa dele; sem saldo em aberto, o bloqueio continua valendo.
   const openInstallment=control&&(Number(control.balance)>0||Number(control.ledgerBalance)>0)&&!control.paidInFullByCard;
   if(openInstallment&&body.confirmOpenInstallment!==true)fail('Esse paciente tem uma mensalidade em aberto. Confirme o aviso para registrar a sessão.');
   if(control?.controlId&&control.available===0&&!(openInstallment&&body.confirmOpenInstallment===true))fail('Ainda não há procedimento financeiramente liberado nesta contratação. Confira a regra de liberação e os pagamentos.');
   const clinicalRequest=financeReceiptIdentity(body.requestId+':contract-clinical'),raw={...body.procedure,procedureKey:previous.data.procedureKey,amount:previous.data.amount,personVersion:body.personVersion};delete raw.receiptData;delete raw.additionalReceipts;
   if(body.procedure.receiptData||body.procedure.additionalReceipts?.length)fail('A realização mantém os recebimentos da contratação e não cria uma segunda venda.');
   const prepared=await prepareProcedure(db,raw,actor,clinicalRequest,body.personId,{...previous.data.chartData,...body.procedure.chartData},previous);
   payload.fulfillment={...prepared,personId:body.personId,id:prepared.clinical.entityId,version:0,requestId:clinicalRequest,fingerprint:chartFingerprint('contract-clinical',{contractId:previous.id,procedure:raw}),eventId:randomUUID(),actorName:payload.actorName,actorId:payload.actorId};
   if(prepared.metadata.groupId){const d=prepared.metadata;payload.firstSession={id:financeReceiptIdentity(body.requestId+':contract-first-session'),requestId:financeReceiptIdentity(body.requestId+':contract-session-request'),data:validateComboSession({groupId:d.groupId,sessionNumber:1,performedOn:raw.performedOn,performedTime:d.performedTime,status:'completed',notes:raw.notes||'',items:[{procedureId:prepared.clinical.entityId,quantity:1,procedureName:d.name||previous.data.title,product:d.product,lot:d.lot,executor:d.professional||'',guidanceDelivered:d.guidanceDelivered||'',applicationUnits:d.applicationUnits,notes:raw.notes||''}]})};}
  }
  const [row]=await db`SELECT geane_sheet.apply_chart_contract(${action},${JSON.stringify(payload)}::jsonb) AS result`;
  return {ok:true,result:row.result,chart:await readPatientChart(db,body.personId),detail:await getRelationshipPatient(db,body.personId)};
 }
 if(action==='patient-chart-save'&&(normalized.data?.mode==='botox-club'||normalized.data?.botoxClubId)){
  const current=await readPatientChart(db,body.personId),installments=await db`SELECT id,kind,data,archived FROM geane_sheet.finance_items WHERE kind='installment' AND data->>'personId'=${body.personId}`;
  validateBotoxClubReferences(normalized.data,{entries:current.entries,installments:plain(installments),currentId:body.id,personId:body.personId});
 }
 if(action==='patient-chart-save'&&normalized.kind==='appointment'&&normalized.data.contractId&&['scheduled','confirmed'].includes(normalized.data.status)){
  const [agreement]=await db`SELECT data FROM geane_sheet.patient_chart_entries WHERE id=${normalized.data.contractId}::uuid AND person_id=${body.personId}::uuid AND kind='contract' AND NOT archived`;
  if(!agreement||agreement.data.status==='cancelled')fail('O agendamento precisa de uma contratação ativa nesta ficha.',409);
  if(agreement.data.terms&&!normalized.data.contractSession)fail('Escolha um procedimento desta contratação para agendar.');
 }
 if(action==='patient-chart-save'&&normalized.kind==='appointment'&&normalized.data.contractSession){
  const data=normalized.data,session=data.contractSession,current=await readPatientChart(db,body.personId);
  const row=current.patientOverview.contracts.find(item=>item.targetId===session.targetId&&item.targetType===session.targetType);
  const item=row?.items.find(item=>item.id===session.itemId);
  if(!item||current.personId!==body.personId)fail('Escolha um procedimento desta contratação.',409);
  const previous=current.entries.find(entry=>entry.id===body.id&&entry.kind==='appointment');
  const oldSession=previous?.data.contractSession;
  if(previous&&(!oldSession||oldSession.targetId!==session.targetId||oldSession.targetType!==session.targetType||oldSession.itemId!==session.itemId))fail('O procedimento deste agendamento mudou. Atualize a ficha.',409);
  if(['scheduled','confirmed','completed'].includes(data.status)){
   const before=previous?.data.status;
   const ownBooking=['scheduled','confirmed'].includes(before),ownCompleted=before==='completed';
   const date=session.performedOn||data.scheduledOn,start=row.startOn||row.purchaseOn;
   if(start&&date<start||row.endOn&&date>row.endOn)fail('Informe uma data dentro da vigência da contratação.');
   const needsCapacity=!ownCompleted&&!ownBooking;
   if(needsCapacity&&!(item.bookable>0)||ownCompleted&&data.status!=='completed'&&item.bookable==null)fail('A sessão ainda não está disponível. Confira a liberação e os agendamentos.',409);
  }
 }
 if(action==='patient-chart-save'&&normalized.kind==='combo-session'){
  const current=await readPatientChart(db,body.personId),procedures=await db`SELECT id,person_id,status,performed_on::text AS performed_on FROM geane_sheet.relationship_procedures WHERE person_id=${body.personId}::uuid`;
  validateComboSessionReferences(normalized.data,{entries:current.entries,procedures:plain(procedures),currentId:body.id,personId:body.personId});
  if(normalized.data.status==='completed'){
   const priorSession=current.entries.find(row=>row.id===body.id&&row.kind==='combo-session'&&row.data.status==='completed');
   for(const control of current.contractControl.contracts.filter(row=>row.controlId&&row.available!==null)){
    const units=items=>(items??[]).filter(item=>control.procedureIds.includes(item.procedureId)).reduce((sum,item)=>sum+item.quantity,0);
    if(units(normalized.data.items)-units(priorSession?.data.items)>control.available)fail('A quantidade registrada ultrapassa a liberação financeira desta contratação.');
   }
   // Liberação "não confirmada" (available nulo) com saldo em aberto: o
   // aviso da tela é reforçado aqui; sem a confirmação, não registra.
   for(const control of current.contractControl.contracts.filter(row=>row.controlId&&row.available===null&&(Number(row.balance)>0||Number(row.ledgerBalance)>0)&&!row.paidInFullByCard)){
    const units=items=>(items??[]).filter(item=>control.procedureIds.includes(item.procedureId)).reduce((sum,item)=>sum+item.quantity,0);
    if(units(normalized.data.items)-units(priorSession?.data.items)>0&&normalized.data.confirmOpenInstallment!==true)fail('Esse paciente tem uma mensalidade em aberto. Confirme o aviso para registrar a sessão.');
   }
  }
 }
 if(action==='patient-chart-save'&&normalized.kind==='procedure-detail'){
  const [procedure]=await db`SELECT id,person_id,amount,performed_on::text AS performed_on FROM geane_sheet.relationship_procedures WHERE id=${normalized.data.procedureId}::uuid AND person_id=${body.personId}::uuid`;
  if(!procedure)fail('O procedimento deve pertencer à mesma paciente.');validateChartClinicalMetadata(normalized.data,procedure);
  const previous=body.id?(await db`SELECT data FROM geane_sheet.patient_chart_entries WHERE id=${body.id}::uuid AND person_id=${body.personId}::uuid AND kind='procedure-detail'`)[0]:null;
  if((normalized.data.contractId||null)!==(previous?.data?.contractId||null))fail('Preserve o vínculo original da contratação deste atendimento.');
  if(JSON.stringify(normalized.data.contractSession||null)!==JSON.stringify(previous?.data?.contractSession||null))fail('Preserve o contrato e o item original da sessão.');
  if(previous?.data?.catalogId&&!Object.hasOwn(body.data,'catalogId'))payload.data.catalogId=previous.data.catalogId;
  if(previous?.data?.protocol&&!Object.hasOwn(body.data,'protocol'))payload.data.protocol=previous.data.protocol;
  else if(JSON.stringify(validateChartProtocol(previous?.data?.protocol))!==JSON.stringify(normalized.data.protocol||null))fail('Edite as condições do protocolo pelo atendimento para manter o parcelamento vinculado.');
 }
 if(action==='patient-chart-perform'){
  const [budget]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.patient_chart_entries WHERE id=${body.id}::uuid AND person_id=${body.personId}::uuid`;
  if(!budget||budget.kind!=='budget'||budget.archived)fail('Orçamento não encontrado nesta ficha.',404);if(budget.version!==body.version)fail('O orçamento mudou em outra janela. Atualize a ficha.',409);
  if(budget.data.mode==='proposal')fail('Contrate este item pelo orçamento e registre a realização após o atendimento.');
  const {item,quotedAmount}=proposalQuote(budget,body.itemId);
  payload.itemId=body.itemId;Object.assign(payload,await prepareProcedure(db,{...body.procedure,id:undefined,version:undefined,procedureKey:item.procedureKey,amount:quotedAmount,personVersion:body.personVersion},actor,financeReceiptIdentity(body.requestId+':perform'),body.personId,{name:item.name,quantity:item.quantity,...body.procedure.chartData,...(item.catalogId?{catalogId:item.catalogId}:{})}));
 }else if(action==='patient-chart-procedure')Object.assign(payload,await prepareProcedure(db,body,actor,financeReceiptIdentity(body.requestId+':procedure'),body.personId,body.chartData||{}));
 let row;
 if(payload.protocolInstallment){
  const results=await db.transaction([
   db`SELECT geane_sheet.apply_patient_chart(${action},${JSON.stringify(payload)}::jsonb) AS result`,
   db`SELECT geane_sheet.apply_finance(${'save'},${JSON.stringify(payload.protocolInstallment)}::jsonb) AS result`,
  ]);
  row={result:{...results[0][0].result,protocolInstallment:results[1][0].result}};
 }else [row]=await db`SELECT geane_sheet.apply_patient_chart(${operation},${JSON.stringify(payload)}::jsonb) AS result`;
 return {ok:true,result:row.result,chart:await readPatientChart(db,body.personId),...(['patient-chart-perform','patient-chart-procedure'].includes(action)?{detail:await getRelationshipPatient(db,body.personId)}:{})};
}

export async function mutatePatientRelationship(db,action,body,actor,fingerprint){
 // Transições do Relacionamento (§06): pontos, liberação de recompensa de
 // indicação e uso de cashback exigem checagens entre registros — sem ganho
 // ou recompensa duplicada; a recompensa financeira vira crédito promocional
 // na carteira do Financeiro (nunca entrada bancária) e é aprovada lá.
 const today=clinicToday();
 const readEntry=async(id,kind)=>{
  const [row]=await db`SELECT id,version,data FROM geane_sheet.patient_chart_entries WHERE id=${id}::uuid AND person_id=${body.personId}::uuid AND kind=${kind} AND NOT archived`;
  if(!row)fail('Registro de relacionamento não encontrado nesta ficha.',404);
  return row;
 };
 const saveEntry=async(id,version,kind,data)=>{
  const payload={personId:body.personId,id,version,kind,data:validateChartData(kind,data),requestId:body.requestId,fingerprint,eventId:randomUUID(),actorName:actor.actorName||'Acesso aberto',actorId:uuid(actor.actorId)?actor.actorId:null};
  const [saved]=await db`SELECT geane_sheet.apply_patient_chart(${'patient-chart-save'},${JSON.stringify(payload)}::jsonb) AS result`;
  return saved.result;
 };
 const walletVersion=async()=>{
  const [wallet]=await db`SELECT version FROM geane_sheet.finance_items WHERE kind='installment' AND NOT archived AND data->>'walletLedger'='true' AND data->>'walletOf'=${body.personId}`;
  return wallet?wallet.version:0;
 };
 if(action==='patient-chart-relationship-loyalty'){
  const movements=await db`SELECT id,data FROM geane_sheet.patient_chart_entries WHERE person_id=${body.personId}::uuid AND kind='relationship-loyalty' AND NOT archived`;
  const data=loyaltyMovementFor({movements:movements||[],movement:{...body.movement,recordedOn:body.movement.recordedOn||today}});
  const result=await saveEntry(financeReceiptIdentity(body.requestId+':loyalty'),0,'relationship-loyalty',data);
  return {ok:true,result,chart:await readPatientChart(db,body.personId)};
 }
 if(action==='patient-chart-relationship-referral-release'){
  const row=await readEntry(body.referralId,'relationship-referral');
  if(row.version!==body.referralVersion)fail('A indicação mudou em outra janela. Atualize a ficha antes de continuar.',409);
  const {credit,referral}=referralReleaseFor({referral:row.data,today});
  const creditResult=await mutateFinance(db,'finance-credit-create',{personId:body.personId,version:await walletVersion(),credit,requestId:financeReceiptIdentity(body.requestId+':credit')},actor);
  const result=await saveEntry(row.id,row.version,'relationship-referral',{...referral,walletCreditId:creditResult.result.creditId});
  return {ok:true,result,credit:creditResult.result,chart:await readPatientChart(db,body.personId)};
 }
 if(action==='patient-chart-relationship-cashback-use'){
  const row=await readEntry(body.cashbackId,'relationship-cashback');
  if(row.version!==body.cashbackVersion)fail('O cashback mudou em outra janela. Atualize a ficha antes de continuar.',409);
  const {credit,cashback}=cashbackUseFor({cashback:row.data,amount:body.amount,today});
  const creditResult=await mutateFinance(db,'finance-credit-create',{personId:body.personId,version:await walletVersion(),credit,requestId:financeReceiptIdentity(body.requestId+':credit')},actor);
  const result=await saveEntry(row.id,row.version,'relationship-cashback',{...cashback,walletCreditId:creditResult.result.creditId});
  return {ok:true,result,credit:creditResult.result,chart:await readPatientChart(db,body.personId)};
 }
 fail('Operação de relacionamento não encontrada.',404);
}


// Ciclo fácil de documentos (Geane, 14/12/2026): a paciente recebe no
// WhatsApp um link individual (token da sessão de assinatura remota) e,
// na página pública /assinar.html, preenche a anamnese ou lê e assina os
// documentos da contratação — sem login. Abrir o link não assina nada:
// concluir exige o código de 6 dígitos enviado junto, o aceite de cada
// documento e a assinatura desenhada. O token é um UUID e o código tem
// trava de tentativas; a resposta pública nunca expõe a ficha inteira,
// só os documentos daquela sessão.
async function readPublicSession(db,token){
 if(!uuid(token))fail('Link inválido. Peça um novo link à clínica.',404);
 const [row]=await db`SELECT id,person_id,version,data FROM geane_sheet.patient_chart_entries WHERE kind='signature-session' AND NOT archived AND data->'remoteLink'->>'token'=${token}`;
 if(!row)fail('Link não encontrado. Peça um novo link à clínica.',404);
 const link=row.data.remoteLink||{};
 if(link.status==='used'||row.data.status==='completed')fail('Este link já foi utilizado. Se precisar, peça um novo à clínica.',410);
 if(link.status==='cancelled'||row.data.status==='cancelled')fail('Este link foi cancelado. Peça um novo link à clínica.',410);
 if(link.expiresOn<clinicToday())fail('Este link expirou. Peça um novo link à clínica.',410);
 return row;
}
async function readPublicDocuments(db,session){
 const ids=session.data.documentIds||[];
 if(!ids.length)return [];
 const rows=await db`SELECT id,version,data,created_at FROM geane_sheet.patient_chart_entries WHERE person_id=${session.person_id}::uuid AND kind='patient-document' AND NOT archived AND id=ANY(${ids}::uuid[])`;
 const byId=new Map(rows.map(row=>[row.id,row]));
 return ids.map(id=>byId.get(id)).filter(Boolean);
}
async function savePublicEntry(db,session,row,kind,data,requestSeed){
 const payload={personId:session.person_id,id:row.id,version:row.version,kind,data:validateChartData(kind,data),requestId:financeReceiptIdentity(requestSeed),fingerprint:chartFingerprint('public-documents',{id:row.id,seed:requestSeed}),eventId:randomUUID(),actorName:'Paciente (link remoto)',actorId:null};
 const [saved]=await db`SELECT geane_sheet.apply_patient_chart(${'patient-chart-save'},${JSON.stringify(payload)}::jsonb) AS result`;
 return saved.result;
}
export async function publicDocumentRoute(db,action,request){
 if(request.method!=='POST')fail('Método não permitido.',405);
 const text=await request.text();
 if(text.length>1500000)fail('Envio muito grande. Confira e tente de novo.',413);
 let body;try{body=JSON.parse(text);}catch{fail('Solicitação inválida.');}
 const session=await readPublicSession(db,body?.token);
 const today=clinicToday();
 if(action==='public-documents'){
  const docs=await readPublicDocuments(db,session);
  const documents=[];
  for(const row of docs){
   const d=row.data;
   const item={id:row.id,title:d.title,category:d.category,status:d.status,body:documentDisplayBody(d),clauses:(d.clauses||[]).filter(clause=>clause.included).map(clause=>({title:clause.title,text:stripEmptySignaturePlaceLines(clause.text)}))};
   if(d.category==='image-authorization'){
    item.imagePurposes=IMAGE_PURPOSES.map(([id,label])=>({id,label,mandatory:id==='clinical',question:id==='clinical'?null:imagePurposeQuestion(id),state:id==='clinical'?'granted':(d.imageAuthorization?.purposes?.[id]||'pending')}));
    item.imageTerm=d.imageAuthorization?.termLabel||imageTermLabel(d.imageAuthorization?.term);
   }
   if(d.category==='anamnesis'&&d.status==='awaiting-fill'){
    const templates=await readDocumentTemplates(db);
    const template=templates.find(row=>row.id===d.templateId)||templates.find(row=>row.category==='anamnesis');
    item.questions=(template?.questions||[]).map(question=>({id:question.id,text:question.text,type:question.type||'open',options:question.options||[],required:question.required===true,...(question.dependsOn?{dependsOn:question.dependsOn}:{})}));
    item.templateName=template?.name||'Anamnese';
   }
   documents.push(item);
  }
  return {ok:true,patientName:session.data.signatory?.name||'',purpose:session.data.purpose||'documents',expiresOn:session.data.remoteLink?.expiresOn||null,documents};
 }
 if(action==='public-documents-sign'){
  const link=session.data.remoteLink||{};
  const attempts=(session.data.events||[]).filter(event=>event.action==='codigo-invalido').length;
  if(attempts>=10)fail('Muitas tentativas com código errado. Peça um novo link à clínica.',429);
  if(String(body.code||'').trim()!==String(link.code||'')){
   const data={...session.data,events:[...(session.data.events||[]),{on:today,by:'Paciente (link remoto)',action:'codigo-invalido',note:'Código de uso único incorreto na página pública.'}]};
   await savePublicEntry(db,session,session,'signature-session',data,'public-code:'+session.id+':'+attempts);
   fail('Código incorreto. Confira o código de 6 dígitos enviado pela clínica.',401);
  }
  const name=String(body.name||'').trim(),document=String(body.document||'').trim();
  if(!name||!document)fail('Informe seu nome completo e CPF ou documento.');
  if(typeof body.signatureData!=='string'||body.signatureData.length<100)fail('Assine na área de assinatura antes de confirmar.');
  const accepted=new Set(Array.isArray(body.acceptedIds)?body.acceptedIds:[]);
  const docs=await readPublicDocuments(db,session);
  const pending=docs.filter(row=>!['signed','cancelled','superseded','archived'].includes(row.data.status));
  if(!pending.length)fail('Não há documentos aguardando assinatura neste link.',410);
  const signed=[];
  for(const row of pending){
   if(!accepted.has(row.id))fail('Leia e aceite cada documento antes de assinar: '+row.data.title);
   let data={...row.data};
   if(data.category==='anamnesis'&&data.status==='awaiting-fill'){
    const templates=await readDocumentTemplates(db);
    const template=templates.find(item=>item.id===data.templateId)||templates.find(item=>item.category==='anamnesis');
    if(!template)fail('Modelo de anamnese não encontrado. Avise a clínica.',500);
    const responses=validateAnamnesisResponses(template,body.anamnesisResponses||[]);
    data={...data,status:'filled',responses,alerts:anamnesisAlertsFromResponses(responses),audit:[...(data.audit||[]),{on:today,by:'Paciente (link remoto)',action:'anamnesis-preenchida',note:'Anamnese preenchida pela paciente pelo link do WhatsApp.'}]};
   }
   if(data.category==='image-authorization'&&own(body.imagePurposes)){
    const purposes=validateImageAuthorization({purposes:body.imagePurposes}).purposes;
    // Divulgação é pergunta: cada destino opcional precisa de Sim ou Não.
    if(IMAGE_PURPOSES.some(([id])=>id!=='clinical'&&!['granted','refused'].includes(purposes[id])))fail('Responda Sim ou Não em cada pergunta de divulgação do termo de uso de imagem.');
    const term=data.imageAuthorization?.term||'until-revoked';
    data={...data,body:markImageTermBody(data.body,purposes,term),imageAuthorization:{purposes,term,termLabel:imageTermLabel(term),expiresOn:null},fields:{...(data.fields||{}),imagePurposes:IMAGE_PURPOSES.filter(([id])=>purposes[id]==='granted').map(([,label])=>label).join('; ')||'Nenhum destino autorizado',imageTerm:imageTermLabel(term)},audit:[...(data.audit||[]),{on:today,by:'Paciente (link remoto)',action:'destinos-assinalados',note:'Termo de imagem respondido pela paciente antes de assinar: acompanhamento clínico obrigatório e Sim ou Não em cada destino de divulgação.'}]};
   }
   if(data.category==='contract'&&['draft','awaiting-review'].includes(data.status))fail('A prévia deste contrato ainda não foi aprovada pela clínica. Fale com a clínica antes de assinar.',409);
   if(['draft','awaiting-review','awaiting-fill'].includes(data.status))data={...data,status:'awaiting-signature'};
   const result=applyDocumentSignature({id:row.id,...data},{name,document,role:'patient',modality:'estetiksign-remote',channel:link.channel||'whatsapp',identityConfirmed:true,documentAlternative:false,selfieData:body.selfieData,signatureData:body.signatureData,acceptance:true,professionalName:'Equipe da clínica'},{today,actorName:'Paciente (link remoto)',ip:request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||'',userAgent:request.headers.get('user-agent')||''});
   await savePublicEntry(db,session,row,'patient-document',result.data,'public-sign:'+session.id+':'+row.id);
   signed.push({id:row.id,title:row.data.title,status:result.data.status});
   if(row.data.category==='image-authorization'){
    const [auth]=await db`SELECT id,version,data FROM geane_sheet.patient_chart_entries WHERE person_id=${session.person_id}::uuid AND kind='image-authorization' AND NOT archived AND data->>'documentId'=${row.id} ORDER BY created_at DESC LIMIT 1`;
    if(auth){
     const purposes=result.data.imageAuthorization?.purposes||{};
     const decided=Object.values(purposes).filter(value=>value!=='pending');
     const authData={...auth.data,purposes,term:result.data.imageAuthorization?.term||auth.data.term,signedOn:today,status:'active',audit:[...(auth.data.audit||[]),{on:today,by:'Paciente (link remoto)',action:'termo-imagem-assinado',note:'Termo de uso de imagem assinado pela paciente pelo link do WhatsApp.'}]};
     await savePublicEntry(db,session,auth,'image-authorization',authData,'public-image-auth:'+session.id+':'+row.id);
    }
   }
  }
  const sessionData={...session.data,status:'completed',completedOn:today,remoteLink:{...link,status:'used'},events:[...(session.data.events||[]),{on:today,by:'Paciente (link remoto)',action:'sessao-concluida',note:signed.length+' documento(s) assinado(s) pelo link do WhatsApp.'}]};
  await savePublicEntry(db,session,session,'signature-session',sessionData,'public-session-done:'+session.id);
  return {ok:true,signed};
 }
 fail('Operação não encontrada.',404);
}


// Migração em lote (17/12/2026): ~62 pacientes como Lead e 169 documentos
// históricos. Só administrador, dry-run por padrão — gravar exige
// dryRun:false explícito depois de conferir as contagens do dry-run.
async function migrationBatchRoute(db,action,body,actor){
 const actorRole=actor.user?.role||actor.role;
 if(actorRole!=='admin')fail('Somente o administrador pode rodar a migração em lote.',403);
 const dryRun=body.dryRun!==false;
 const state=await readRelationship(db);
 const patients=state.patients??[];
 if(action==='patient-chart-migration-patients'){
  const sourcePatients=Array.isArray(body.sourcePatients)?body.sourcePatients:[];
  if(!sourcePatients.length||sourcePatients.length>400)fail('Informe a lista de pacientes da fonte (até 400).');
  const plan=planConfirmedPatients({sourcePatients,patients,createdBefore:validDay(body.createdBefore)?body.createdBefore:'2026-12-15'});
  if(dryRun)return {ok:true,dryRun:true,...plan};
  const applied=[],failures=[];
  for(const row of plan.eligible){
   try{
    const [identity]=await db`SELECT id,version,data FROM geane_sheet.patient_chart_entries WHERE person_id=${row.personId}::uuid AND kind='identity' AND NOT archived`;
    await mutatePatientChart(db,'patient-chart-save',{
     personId:row.personId,id:identity?.id,version:identity?.version??0,
     requestId:migrationUuid('confirmed-patient:agenda-hof:'+row.personId),
     kind:'identity',
     data:{...(identity?.data??{}),confirmedPatient:true,confirmedPatientSource:'agenda-hof',confirmedPatientOn:clinicToday()},
    },actor);
    applied.push(row);
   }catch(error){failures.push({name:row.name,reason:error.message});}
  }
  return {ok:true,dryRun:false,counts:{...plan.counts,applied:applied.length,failures:failures.length},
   applied,alreadyPatient:plan.alreadyPatient,createdInImport:plan.createdInImport,
   exceptions:plan.exceptions,failures};
 }
 // Documentos históricos do manifesto, em lotes pequenos (base64).
 const items=Array.isArray(body.items)?body.items:[];
 if(!items.length||items.length>10)fail('Envie de 1 a 10 documentos por lote.');
 const plan=planMigrationDocuments({items,patients});
 const ready=[],duplicates=[];
 for(const row of plan.matched){
  const item=row.item;
  const sha=typeof item.base64==='string'&&item.base64
    ?createHash('sha256').update(Buffer.from(item.base64,'base64')).digest('hex'):null;
  const existing=await db`SELECT id,data->>'sha256' AS sha256,data->>'sourceHash' AS source_hash,data->>'sourceDocumentId' AS source_document_id,data->>'sourceSystem' AS source_system FROM geane_sheet.patient_chart_entries WHERE person_id=${row.personId}::uuid AND kind='document' AND NOT archived`;
  const duplicate=existing.some(entry=>
    (sha&&entry.sha256===sha)||
    (item.sourceHash&&entry.source_hash===item.sourceHash)||
    (item.sourceDocumentId&&entry.source_document_id===item.sourceDocumentId&&entry.source_system===item.sourceSystem));
  if(duplicate)duplicates.push({name:row.name,title:item.title??'',reason:'já gravado nesta ficha (hash/origem)'});
  else ready.push({...row,sha});
 }
 if(dryRun)return {ok:true,dryRun:true,
  counts:{...plan.counts,ready:ready.length,duplicates:duplicates.length},
  ready:ready.map(row=>({name:row.name,title:row.item.title??'',via:row.via})),
  duplicates,exceptions:plan.exceptions};
 const applied=[],failures=[];
 for(const row of ready){
  const {_paciente,_bytes,personId:_ignored,path:_path,expectedSha256:_expected,...data}=row.item;
  try{
   await mutatePatientChart(db,'patient-chart-save',{
    personId:row.personId,
    id:migrationUuid('migrated-document:'+row.personId+':'+(row.sha??data.sourceDocumentId??data.filename)),
    version:0,
    requestId:migrationUuid('migrated-document-request:'+row.personId+':'+(row.sha??data.sourceDocumentId??data.filename)),
    kind:'document',
    data:{...data,historicalOnly:true,countsForAnnualCycle:false},
   },actor);
   applied.push({name:row.name,title:data.title??''});
  }catch(error){failures.push({name:row.name,title:data.title??'',reason:error.message});}
 }
 return {ok:true,dryRun:false,
  counts:{...plan.counts,ready:ready.length,duplicates:duplicates.length,applied:applied.length,failures:failures.length},
  applied,duplicates,exceptions:plan.exceptions,failures};
}

export async function patientChartRoute(db,action,request,url,actor={}){
 if(action==='patient-chart-documents-pending'){
  // Documentos (menu lateral, Geane 30/12/2026): só o que falta a
  // profissional assinar, de todas as pacientes, sem corpo do documento.
  if(request.method!=='GET')fail('Método não permitido.',405);
  const rows=await db`SELECT e.id,e.person_id,e.data,e.created_at,
    (SELECT r.cells->>1 FROM geane_sheet.records r WHERE r.person_id=e.person_id AND NOT r.archived AND r.merged_into IS NULL ORDER BY r.created_at,r.id LIMIT 1) AS patient_name
    FROM geane_sheet.patient_chart_entries e
    WHERE e.kind='patient-document' AND NOT e.archived AND e.data->>'status'='partially-signed'
    ORDER BY e.created_at,e.id`;
  const items=plain(rows).filter(row=>professionalSignaturePending(row.data)).map(row=>({
   id:row.id,personId:row.person_id,patientName:row.patient_name||'Paciente',
   title:String(row.data.title||'Documento').replace(/\s*[—-]\s*hair\b/gi,' — Tratamento capilar').replace(/\bfiller\b/gi,'Preenchimento'),
   category:row.data.category||'',createdAt:row.created_at,
  }));
  return {items};
 }
 if(action==='patient-chart'){if(request.method!=='GET')fail('Método não permitido.',405);return readPatientChart(db,url.searchParams.get('personId')||url.searchParams.get('id'));}
 if(action==='patient-chart-document'){
  if(request.method!=='GET')fail('Método não permitido.',405);if((actor.user?.role||actor.role)!=='admin')fail('Somente o administrador pode baixar documentos da ficha.',403);let personId=url.searchParams.get('personId');const id=url.searchParams.get('id');if(!uuid(personId)||!uuid(id))fail('Documento inválido.');const {readPatientAliasContext}=await import('./patient-deduplication.js');const {canonicalId}=await readPatientAliasContext(db,personId);if(!canonicalId)fail('Paciente não encontrada.',404);personId=canonicalId;
  const [entry]=await db`SELECT data FROM geane_sheet.patient_chart_entries WHERE person_id=${personId}::uuid AND id=${id}::uuid AND kind='document' AND NOT archived`;
  if(!entry)fail('Documento não encontrado nesta ficha.',404);return {document:plain(entry.data)};
 }
 if(action==='patient-document-verify'){
  // Verificação de autenticidade EstetikSign (§7): consulta da equipe por
  // código. A página pública, sem autenticação, é um passo seguinte e
  // precisa de rota própria; aqui a resposta já não expõe foto, dados
  // clínicos, CPF completo nem o conteúdo do documento.
  if(request.method!=='GET')fail('Método não permitido.',405);
  const code=String(url.searchParams.get('code')||'').trim().toUpperCase();
  if(!code)fail('Informe o código de verificação.');
  const [entry]=await db`SELECT id,data FROM geane_sheet.patient_chart_entries WHERE kind='patient-document' AND NOT archived AND data->>'verificationCode'=${code}`;
  if(!entry)fail('Nenhum documento assinado foi encontrado com este código.',404);
  return verifyDocumentCode(code,[{id:entry.id,data:entry.data}]);
 }
 if(action==='document-templates'){
  // Biblioteca de modelos (§05): os 7 modelos padrão da clínica. A
  // persistência de modelos personalizados ainda não existe em produção.
  if(request.method!=='GET')fail('Método não permitido.',405);
  return {templates:defaultDocumentTemplates()};
 }
 if(action==='document-template-save'){
  // Sem persistência de modelos personalizados neste hotfix: a criação,
  // edição e arquivamento de modelos devolvem uma mensagem clara em vez
  // de 404. Os modelos padrão continuam disponíveis para gerar e assinar.
  if(request.method!=='POST')fail('Método não permitido.',405);
  fail('A edição de modelos ainda não salva nesta versão. Use um dos modelos padrão da clínica para gerar o documento.');
 }
 if(request.method!=='POST')fail('Método não permitido.',405);
 if(action==='patient-chart-migration-patients'||action==='patient-chart-migration-documents'){
  const text=await request.text();
  if(text.length>32*1024*1024)fail('Lote grande demais. Envie menos documentos por vez.',413);
  let body;try{body=JSON.parse(text);}catch{fail('Solicitação inválida.');}
  return migrationBatchRoute(db,action,body,actor);
 }
 const actorRole=actor.user?.role||actor.role;
 if(action==='patient-document-delete-unsigned'){
  const origin=request.headers?.get?.('origin');
  if(origin&&origin!==url.origin)fail('Origem da requisição não reconhecida.',403);
  const text=await request.text();
  if(text.length>20000)fail('Solicitação grande demais.',413);
  let body;try{body=JSON.parse(text);}catch{fail('Solicitação inválida.');}
  return mutatePatientChart(db,action,body,actor);
 }
 const bodyLimit=action==='patient-chart-save'&&actorRole==='admin'?Math.ceil(CHART_HISTORICAL_DOCUMENT_LIMIT/3)*4+200000:3000000;const text=await request.text();if(text.length>bodyLimit)fail(actorRole==='admin'?'O arquivo ultrapassa o limite de 10 MB para documento migrado.':'O arquivo ultrapassa o limite de 2 MB.',413);let body;try{body=JSON.parse(text);}catch{fail('Solicitação inválida.');}return mutatePatientChart(db,action,body,actor);
}
