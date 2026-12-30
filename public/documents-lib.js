// Funções puras de Documentos/EstetikSign, sem DOM e sem Node: dá para
// testar em Node e usar no navegador. Carregado como script clássico; no
// Node, o lib importa o arquivo e lê globalThis.GeaneDocumentsLib.
(function () {

const own=value=>value&&typeof value==='object'&&!Array.isArray(value);
const fail=(message,status=400)=>{const error=new Error(message);error.status=status;throw error;};
const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const string=(value,max=8000)=>typeof value==='string'&&value.length<=max;
const required=(value,max=240)=>string(value,max)&&value.trim().length>0;
const day=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value+'T12:00:00'));
const optionalDay=value=>value===null||value===''||value===undefined||day(value);
const decimal=(value,max=99999999999)=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=max;
const stable=value=>Array.isArray(value)?value.map(stable):own(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
const plain=value=>JSON.parse(JSON.stringify(value));
const optionalText=(data,fields,max=8000)=>{for(const key of fields)if(data[key]!==undefined&&data[key]!==null&&!string(data[key],max))fail('Confira os textos do documento.');};
const maskDocument=value=>{const digits=String(value||'').replace(/\D/g,'');if(digits.length===11)return '***.'+digits.slice(3,6)+'.'+digits.slice(6,9)+'-**';if(digits.length>=4)return '***'+digits.slice(-4);return 'Não informado';};

// §4 — categorias. "Anexos diversos" recebe arquivos externos e versões
// físicas digitalizadas; as demais nascem de modelos ou de registros.
const DOCUMENT_CATEGORIES=[
 ['anamnesis','Anamneses'],
 ['contract','Contratos'],
 ['consent','Termos de consentimento'],
 ['addendum','Termos aditivos'],
 ['image-authorization','Autorizações de uso de imagem'],
 ['pre-guidance','Orientações pré-procedimento'],
 ['post-guidance','Orientações pós-procedimento'],
 ['prescription','Prescrições'],
 ['declaration','Declarações'],
 ['exam','Exames e laudos'],
 ['fiscal-note','Notas fiscais'],
 ['receipt','Recibos'],
 ['statement','Extratos financeiros'],
 ['proof','Comprovantes'],
 ['custom','Documentos personalizados'],
 ['attachment','Anexos diversos'],
];
const DOCUMENT_CATEGORY_IDS=DOCUMENT_CATEGORIES.map(([id])=>id);
const documentCategoryLabel=id=>DOCUMENT_CATEGORIES.find(([key])=>key===id)?.[1]||id||'Documento';
// Procedimento em português na tela (Geane, 30/12/2026): a chave interna
// continua curta, mas 'filler' nunca aparece e 'preenchimento' escrito
// em qualquer lugar liga com o mesmo termo.
const PROCEDURE_LABELS={botox:'Botox',filler:'Preenchimento',biostimulator:'Bioestimulador de colágeno',cleansing:'Limpeza de pele',peeling:'Peeling químico',microneedling:'Microagulhamento',hair:'Tratamento capilar',skinbooster:'Skinbooster',peim:'PEIM (escleroterapia)',intradermotherapy:'Intradermoterapia / mesoterapia','hydration-detox':'Hidratação profunda e detox de pele',other:'Outro procedimento'};
// Apelido em português e em inglês apontam para a mesma chave interna:
// procedimento contratado escrito em português ('Preenchimento labial',
// 'Terapia capilar', 'Escleroterapia') liga com o termo mesmo sem a
// chave certa, e chave em inglês nunca aparece na tela (Geane, 30/12/2026).
const PROCEDURE_ALIASES={preenchimento:'filler',preenchimentos:'filler',preenchedor:'filler',preenchedores:'filler',filler:'filler',toxina:'botox','toxina botulinica':'botox',botox:'botox',bioestimulador:'biostimulator','bioestimulador de colageno':'biostimulator',biostimulator:'biostimulator','limpeza de pele':'cleansing','limpeza facial':'cleansing',limpeza:'cleansing',cleansing:'cleansing',peeling:'peeling','peeling quimico':'peeling',microagulhamento:'microneedling',microagulhamentos:'microneedling',microneedling:'microneedling',capilar:'hair','terapia capilar':'hair','tratamento capilar':'hair','nutricao capilar':'hair',tricologia:'hair',hair:'hair',skinbooster:'skinbooster','skin booster':'skinbooster',peim:'peim',escleroterapia:'peim',intradermoterapia:'intradermotherapy',mesoterapia:'intradermotherapy',intradermotherapy:'intradermotherapy','hidratacao profunda':'hydration-detox','detox de pele':'hydration-detox',detox:'hydration-detox','hydration-detox':'hydration-detox',outro:'other',other:'other'};
const foldProcedureText=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const normalizeProcedureKey=value=>{const key=foldProcedureText(value);if(!key)return '';if(PROCEDURE_ALIASES[key])return PROCEDURE_ALIASES[key];const padded=' '+key+' ';const found=Object.keys(PROCEDURE_ALIASES).filter(alias=>alias.length>3&&padded.includes(' '+alias+' ')).sort((a,b)=>b.length-a.length)[0];return found?PROCEDURE_ALIASES[found]:key.replace(/ /g,'-');};
const procedureLabel=key=>PROCEDURE_LABELS[normalizeProcedureKey(key)]||String(key||'Procedimento');

// §23 — situação por categoria. Nem tudo é pendente de assinatura: alguns
// documentos exigem só preenchimento, revisão ou envio. Documento antigo
// não é automaticamente inválido.
const DOCUMENT_STATUSES=[
 ['draft','Rascunho'],
 ['awaiting-review','Aguardando revisão'],
 ['awaiting-fill','Aguardando preenchimento'],
 ['filled','Preenchido'],
 ['reviewed','Revisado'],
 ['awaiting-signature','Aguardando assinatura'],
 ['partially-signed','Parcialmente assinado'],
 ['signed','Assinado'],
 ['sent','Enviado'],
 ['read-confirmed','Leitura confirmada'],
 ['refused','Recusado'],
 ['needs-update','Necessita atualização'],
 ['cancelled','Cancelado'],
 ['superseded','Substituído'],
 ['archived','Arquivado'],
];
const DOCUMENT_STATUS_IDS=DOCUMENT_STATUSES.map(([id])=>id);
const documentStatusLabel=id=>DOCUMENT_STATUSES.find(([key])=>key===id)?.[1]||id||'Sem situação';
// Anamnese preenchida/revisada já só falta assinar: em toda lista ela é
// 'Aguardando assinatura', igual ao ciclo — nunca 'Preenchido' num lugar
// e 'aguardando assinatura' noutro (Geane, 30/12/2026). Só exibição;
// o status guardado continua filled/reviewed.
// Quem falta assinar de verdade (Geane, 30/12/2026): 'Parcialmente
// assinado' não diz nada. Olha os signatários pendentes; se a lista
// estiver velha, infere pelas assinaturas registradas.
const pendingSignatoryRoles=data=>{
 const signatories=(data?.signatories||[]).filter(row=>row.role!=='witness');
 const pending=signatories.filter(row=>row.status!=='signed').map(row=>row.role);
 if(pending.length)return [...new Set(pending)];
 const signed=new Set((data?.signatures||[]).map(row=>row.role||'patient'));
 return ['patient','professional'].filter(role=>!signed.has(role));
};
const professionalSignaturePending=data=>data?.status==='partially-signed'&&pendingSignatoryRoles(data).includes('professional')&&!pendingSignatoryRoles(data).includes('patient');
const documentDisplayStatusLabel=data=>{
 if(data?.category==='anamnesis'&&['filled','reviewed'].includes(data.status))return 'Aguardando assinatura da paciente';
 if(data?.status==='partially-signed'){
  const pending=pendingSignatoryRoles(data);
  if(pending.length===1&&pending[0]==='professional')return 'Aguardando assinatura do profissional';
  if(pending.length===1&&pending[0]==='patient')return 'Aguardando assinatura da paciente';
  return 'Aguardando assinaturas';
 }
 if(data?.status==='awaiting-signature')return 'Aguardando assinatura da paciente';
 return documentStatusLabel(data?.status);
};
// Situações que ainda pedem alguma ação da equipe ou da paciente.
const DOCUMENT_PENDING_STATUSES=['awaiting-review','awaiting-fill','awaiting-signature','partially-signed','needs-update'];
const DOCUMENT_SIGNABLE_STATUSES=['awaiting-signature','partially-signed','reviewed','filled'];

// §14 — finalidades da autorização de uso de imagem (Geane, 17/12/2026):
// o registro/acompanhamento clínico é OBRIGATÓRIO (respaldo clínico, faz
// parte do prontuário e não é pergunta); divulgação é opcional e vem como
// PERGUNTA de Sim ou Não por destino — responder Não nunca impede o
// atendimento.
const IMAGE_PURPOSES=[
 ['clinical','Registro e acompanhamento clínico (prontuário)'],
 ['social','Instagram da clínica (@geanelelis)'],
 ['website','Site da clínica'],
 ['before-after','Antes e depois nos destinos autorizados'],
 ['advertising','Materiais de divulgação da clínica'],
 ['classes','Aulas e cursos'],
 ['scientific','Publicações e apresentações científicas'],
];
const imagePurposeLabel=id=>IMAGE_PURPOSES.find(([key])=>key===id)?.[1]||id;
// Pergunta de Sim/Não de cada destino opcional (clínico não é pergunta).
const IMAGE_PURPOSE_QUESTIONS=[
 ['social','Você autoriza o uso da sua imagem no Instagram da clínica (@geanelelis), com publicação de fotos e vídeos do atendimento e do resultado?'],
 ['website','Você autoriza o uso da sua imagem no Site da clínica, com publicação de fotos e vídeos do atendimento e do resultado?'],
 ['before-after','Você autoriza o uso de Antes e depois nos destinos autorizados, ou seja, a comparação de imagens do antes e do depois somente nos destinos em que você responder Sim neste termo?'],
 ['advertising','Você autoriza o uso da sua imagem em Materiais de divulgação da clínica, impressos ou digitais, produzidos pela própria clínica para apresentar seus serviços?'],
 ['classes','Você autoriza o uso da sua imagem em Aulas e cursos ministrados pela profissional?'],
 ['scientific','Você autoriza o uso da sua imagem em Publicações e apresentações científicas?'],
];
const imagePurposeQuestion=id=>IMAGE_PURPOSE_QUESTIONS.find(([key])=>key===id)?.[1]||('Você autoriza: '+imagePurposeLabel(id)+'?');
const IMAGE_CLINICAL_MANDATORY='Registro e acompanhamento clínico (prontuário) — obrigatório: autorizo o registro de fotos e vídeos para acompanhar a evolução do tratamento, sem divulgação. Este uso faz parte do atendimento e do prontuário, como respaldo clínico da profissional e da paciente, e não depende de assinalar.';
const IMAGE_AUTHORIZATION_STATES=['granted','refused','pending'];

// EstetikSign §9 — signatários configuráveis. Cada um com identificação,
// função, aceite e evidências próprios.
const SIGNATORY_ROLES=[
 ['patient','Paciente'],
 ['professional','Profissional responsável'],
 ['clinic','Representante da clínica'],
 ['legal-guardian','Responsável legal'],
 ['witness','Testemunha'],
 ['payer','Terceiro contratante ou pagador'],
];
const signatoryRoleLabel=role=>SIGNATORY_ROLES.find(([key])=>key===role)?.[1]||role;

// EstetikSign §2 — modalidades. A presencial usa o dispositivo da clínica
// e não exige contato pessoal da paciente; a remota usa link temporário e
// código de uso único; a física é o papel digitalizado depois.
const SIGNATURE_MODALITIES=[
 ['estetiksign-presential','Eletrônica via EstetikSign · presencial'],
 ['estetiksign-remote','Eletrônica via EstetikSign · remota'],
 ['physical','Física digitalizada'],
 ['external','Assinada em outra plataforma'],
];
const signatureModalityLabel=id=>SIGNATURE_MODALITIES.find(([key])=>key===id)?.[1]||id||'Modalidade a conferir';

// Local, data e hora da assinatura (Geane, 30/12/2026 18:29): nada de
// linha vazia "Viçosa/MG, ____ de ____ de ____" / "Local e data: ____"
// no fim do documento. O bloco Assinaturas é DERIVADO dos metadados de
// cada assinatura registrada (modalidade, local/canal quando há fonte
// real, signedAt exato) — o corpo congelado/hash do assinado nunca é
// reescrito; corpo antigo com a linha vazia só perde a linha na
// exibição/PDF (apresentação derivada).
const EMPTY_SIGNATURE_PLACE_LINE=/^\s*(?:local\s+e\s+data|local|data)\s*:\s*_{3,}.*$|^\s*[^,\n]{0,60}?\/[A-Z]{2},?\s*_{2,}\s+de\s+_{3,}\s+de\s+_{2,}\.?\s*$|^\s*_{2,}\s+de\s+_{3,}\s+de\s+_{2,}\.?\s*$/i;
const isEmptySignaturePlaceLine=line=>EMPTY_SIGNATURE_PLACE_LINE.test(String(line||''));
function stripEmptySignaturePlaceLines(text){
 return String(text||'').split('\n').filter(line=>!isEmptySignaturePlaceLine(line)).join('\n').replace(/\n{3,}/g,'\n\n').trimEnd();
}
const documentDisplayBody=docOrText=>stripEmptySignaturePlaceLines(typeof docOrText==='string'?docOrText:(docOrText?.body||''));
function formatSignatureDateTime(signature){
 const sig=signature||{};
 // Papel: só a data real informada vale; hora nunca inventada (o
 // signedAt antigo de meio-dia era fabricado e não é exibido).
 if(sig.modality==='physical')return day(sig.signedOn)?fmtDay(sig.signedOn)+' · hora não registrada (assinatura em papel)':'data e hora não registradas';
 const raw=String(sig.signedAt||'').trim();
 const naive=/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(raw);
 if(naive)return naive[3]+'/'+naive[2]+'/'+naive[1]+' às '+naive[4]+':'+naive[5]+':'+(naive[6]||'00');
 const parsed=raw?new Date(raw):null;
 if(parsed&&!Number.isNaN(parsed.getTime())&&/[T ]\d{2}:\d{2}/.test(raw)){
  const parts=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(parsed);
  const get=type=>parts.find(part=>part.type===type)?.value||'';
  return get('day')+'/'+get('month')+'/'+get('year')+' às '+get('hour')+':'+get('minute')+':'+get('second');
 }
 if(day(sig.signedOn))return fmtDay(sig.signedOn)+' · hora não registrada';
 return 'data e hora não registradas';
}
function signaturePlaceLabel(signature,doc={}){
 const sig=signature||{};
 const recorded=String(sig.place||sig.location||sig.signedPlace||sig.city||'').trim();
 if(recorded)return recorded;
 if(sig.modality==='estetiksign-presential')return 'na clínica, em Viçosa/MG';
 if(sig.modality==='estetiksign-remote'){
  const channel=sig.channel||doc?.remoteLink?.channel||'';
  if(channel==='whatsapp')return 'assinado pelo link enviado no WhatsApp · local não registrado';
  if(channel==='email')return 'assinado pelo link enviado por e-mail · local não registrado';
  return 'assinado pelo link de assinatura · local não registrado';
 }
 if(sig.modality==='physical')return 'assinatura em papel digitalizada · local não registrado';
 if(sig.modality==='external')return 'assinado em outra plataforma · local não registrado';
 return 'local não registrado';
}
function signatureEvidenceLines(doc){
 const data=doc||{};
 const signatures=Array.isArray(data.signatures)?data.signatures:[];
 const signatories=Array.isArray(data.signatories)&&data.signatories.length?data.signatories:signatures.map(sig=>({role:sig.role||'patient',name:sig.name||''}));
 const used=new Set();
 const lines=signatories.map(signatory=>{
  const role=signatory.role||'patient';
  const sig=signatures.find(row=>(row.role||'patient')===role&&!used.has(row));
  if(sig)used.add(sig);
  const name=(sig?.name||signatory.name||'A definir').trim();
  if(!sig)return {role,name,signed:false,text:name+' ('+signatoryRoleLabel(role)+') — aguardando assinatura'};
  return {role,name,signed:true,signature:sig,text:name+' ('+signatoryRoleLabel(role)+') — '+signatureModalityLabel(sig.modality)+' · '+signaturePlaceLabel(sig,data)+' · '+formatSignatureDateTime(sig)};
 });
 for(const sig of signatures)if(!used.has(sig)){
  const role=sig.role||'patient';
  lines.push({role,name:sig.name||'',signed:true,signature:sig,text:(sig.name||'')+' ('+signatoryRoleLabel(role)+') — '+signatureModalityLabel(sig.modality)+' · '+signaturePlaceLabel(sig,data)+' · '+formatSignatureDateTime(sig)});
 }
 return lines;
}
const documentSignatureBlockText=doc=>'Assinaturas\n'+signatureEvidenceLines(doc).map(line=>'- '+line.text).join('\n');

// Campos dinâmicos (§6): de onde cada valor vem, sem recadastro.
const DOCUMENT_FIELD_SOURCES={
 patient:['name','cpf','document','birthDate','phone','email','address','legalGuardian'],
 clinic:['clinicName','clinicTradeName','clinicCnpj','clinicAddress','clinicPhone','clinicEmail','professionalName','professionalRegistration'],
 contract:['contractTitle','contractedItems','contractedOn','executionDeadline','sessionValidity','total','discount','finalAmount','paymentMethod','installments','installmentAmount','dueDates','downPayment','courtesies','notContractedItems','objectives','paymentTerms','specificConditions'],
 finance:['credits','barters','payerName','beneficiaryName'],
};
const DOCUMENT_FIELD_LABELS={
 name:'Nome da paciente',cpf:'CPF',document:'Documento de identificação',birthDate:'Data de nascimento',
 phone:'Telefone',email:'E-mail',address:'Endereço',legalGuardian:'Responsável legal',
 clinicName:'Razão social da clínica',clinicTradeName:'Nome comercial',clinicCnpj:'CNPJ',
 clinicAddress:'Endereço da clínica',clinicPhone:'Telefone/WhatsApp da clínica',clinicEmail:'E-mail da clínica (canal de privacidade)',professionalName:'Profissional responsável',professionalRegistration:'Registro profissional',
 contractTitle:'Contratação',contractedItems:'Serviços contratados',contractedOn:'Data da contratação',
 executionDeadline:'Validade das sessões',sessionValidity:'Validade das sessões',total:'Valor total antes do desconto',discount:'Desconto',finalAmount:'Valor final contratado',
 paymentTerms:'Forma e condições de pagamento',specificConditions:'Condições específicas da contratação',
 paymentMethod:'Forma de pagamento',installments:'Número de parcelas',installmentAmount:'Valor das parcelas',
 dueDates:'Vencimentos',downPayment:'Entrada',courtesies:'Cortesias',notContractedItems:'Não contratados',
 objectives:'Objetivos do tratamento',credits:'Créditos',barters:'Permutas',
 payerName:'Pagador',beneficiaryName:'Beneficiária',
};
const FIELD_PATTERN=/\{\{\s*([a-zA-Z]+)\s*\}\}/g;
const documentTemplateFields=body=>[...new Set([...String(body||'').matchAll(FIELD_PATTERN)].map(match=>match[1]))];
const moneyBRL=value=>Number(value||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const fmtDay=value=>{if(!value)return '';const [year,month,day]=String(value).slice(0,10).split('-');return year&&month&&day?day+'/'+month+'/'+year:String(value);};
// Documentos migrados (Geane, 13/12/2026): Agenda HOF e Clinicorp entram
// como histórico assinado preservado, nunca como documento novo do
// EstetikHub. O arquivo original não é recomprimido nem reescrito, porque
// qualquer alteração quebraria o hash/evidência da assinatura de origem.
// historicalOnly e countsForAnnualCycle são estruturais: mesmo uma
// anamnese ou termo antigo assinado continua pedindo assinatura nova no
// retorno, pelo ciclo anual.
const HISTORICAL_DOCUMENT_CATEGORIES=[
 ['anamnesis','Anamnese'],
 ['consent-toxin','Termo de toxina'],
 ['consent-filler','Termo de preenchimentos'],
 ['custom','Documento personalizado'],
 ['other','Outro documento'],
];
const HISTORICAL_DOCUMENT_CATEGORY_IDS=HISTORICAL_DOCUMENT_CATEGORIES.map(([id])=>id);
const historicalDocumentCategoryLabel=id=>HISTORICAL_DOCUMENT_CATEGORIES.find(([key])=>key===id)?.[1]||'Documento migrado';
const HISTORICAL_SOURCE_SYSTEMS=[
 ['agenda-hof','Agenda HOF'],
 ['clinicorp','Clinicorp'],
];
const HISTORICAL_SOURCE_SYSTEM_IDS=HISTORICAL_SOURCE_SYSTEMS.map(([id])=>id);
const historicalSourceSystemLabel=id=>HISTORICAL_SOURCE_SYSTEMS.find(([key])=>key===id)?.[1]||id||'Sistema anterior';
const HISTORICAL_SIGNATURE_STATUSES=[
 ['signed','Assinado'],
 ['awaiting-signature','Aguardando assinatura'],
 ['unsigned','Sem assinatura'],
 ['cancelled','Cancelado'],
 ['unknown','Assinatura a conferir'],
];
const historicalSignatureStatusLabel=id=>HISTORICAL_SIGNATURE_STATUSES.find(([key])=>key===id)?.[1]||'Assinatura a conferir';
const HISTORICAL_SIGNATURE_METHODS=[
 ['selfie-hash','Selfie + hash'],
 ['gov-br','Gov.br'],
 ['electronic','Assinatura eletrônica'],
 ['handwritten-scan','Assinatura manuscrita digitalizada'],
 ['paper','Papel digitalizado'],
 ['none','Sem assinatura'],
 ['unknown','Forma a conferir'],
];
const historicalSignatureMethodLabel=id=>HISTORICAL_SIGNATURE_METHODS.find(([key])=>key===id)?.[1]||'Forma a conferir';
const HISTORICAL_METADATA_FIELDS=['category','originalDocumentOn','originalCreatedOn','originalSignedOn','originalSignedAt','signatureStatus','signatureMethod','sourceSystem','sourcePatientId','sourceDocumentId','sourceHash','migratedOn','historicalOnly','countsForAnnualCycle','procedureKeys'];
const isHistoricalDocumentData=data=>Boolean(data&&(data.historicalOnly===true||data.sourceSystem||data.migratedOn||data.sourceDocumentId||data.sourceHash));
const historicalDateTime=value=>{
 if(value===null||value===undefined||value==='')return null;
 if(typeof value!=='string'||value.length>40)return false;
 const match=value.match(/^(\d{4}-\d{2}-\d{2})[T ]([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?(?:\.\d{1,3})?(Z|[+-]\d{2}:?\d{2})?$/);
 if(!match||!day(match[1]))return false;
 return {date:match[1],time:match[2]+':'+match[3],value};
};
function validateHistoricalDocumentMetadata(data,{today=null}={}){
 if(!own(data)||!isHistoricalDocumentData(data))return null;
 const d=plain(data);
 if(d.historicalOnly!==true||d.countsForAnnualCycle===true)fail('Documento migrado é somente histórico e não conta para o ciclo anual.');
 if(!HISTORICAL_DOCUMENT_CATEGORY_IDS.includes(d.category))fail('Informe a categoria do documento migrado.');
 if(!HISTORICAL_SOURCE_SYSTEM_IDS.includes(d.sourceSystem))fail('Informe se o documento migrado veio do Agenda HOF ou do Clinicorp.');
 if(!day(d.migratedOn)||today&&day(today)&&d.migratedOn>today)fail('Informe a data da migração do documento.');
 const originalDocumentOn=d.originalDocumentOn||d.originalCreatedOn||null;
 if(originalDocumentOn&&(!day(originalDocumentOn)||originalDocumentOn>d.migratedOn))fail('Confira a data original do documento migrado.');
 const signedAt=historicalDateTime(d.originalSignedAt);
 if(signedAt===false)fail('Confira a data e a hora originais da assinatura.');
 const originalSignedOn=d.originalSignedOn||signedAt?.date||null;
 if(originalSignedOn&&(!day(originalSignedOn)||originalSignedOn>d.migratedOn||signedAt&&signedAt.date!==originalSignedOn))fail('Confira a data original da assinatura.');
 const signatureStatus=d.signatureStatus||(originalSignedOn?'signed':'unknown');
 const signatureMethod=d.signatureMethod||(signatureStatus==='signed'?'unknown':'none');
 if(!HISTORICAL_SIGNATURE_STATUSES.some(([id])=>id===signatureStatus))fail('Confira a situação da assinatura do documento migrado.');
 if(!HISTORICAL_SIGNATURE_METHODS.some(([id])=>id===signatureMethod))fail('Confira a forma da assinatura do documento migrado.');
 if(signatureStatus==='signed'&&(!originalSignedOn||signatureMethod==='none'))fail('Documento migrado assinado precisa da data e da forma da assinatura.');
 if(signatureStatus!=='signed'&&originalSignedOn)fail('Confira a situação da assinatura: há data de assinatura registrada.');
 for(const key of ['sourcePatientId','sourceDocumentId'])if(d[key]!==undefined&&d[key]!==null&&d[key]!==''&&!required(String(d[key]),200))fail('Confira os identificadores de origem do documento migrado.');
 if(d.sourceHash!==undefined&&d.sourceHash!==null&&d.sourceHash!==''&&!/^[a-f\d]{32,128}$/i.test(String(d.sourceHash).trim()))fail('Confira o hash de origem do documento migrado.');
 let procedureKeys=Array.isArray(d.procedureKeys)?[...new Set(d.procedureKeys.map(key=>String(key).trim()).filter(Boolean))]:[];
 if(d.procedureKeys!==undefined&&(!Array.isArray(d.procedureKeys)||procedureKeys.length>20||procedureKeys.some(key=>!/^[a-z][a-z0-9-]{0,49}$/.test(key))))fail('Confira os procedimentos vinculados ao documento migrado.');
 if(!procedureKeys.length&&d.category==='consent-toxin')procedureKeys=['botox'];
 if(!procedureKeys.length&&d.category==='consent-filler')procedureKeys=['filler'];
 return {
  category:d.category,
  ...(originalDocumentOn?{originalDocumentOn}:{}),
  ...(originalSignedOn?{originalSignedOn}:{}),
  ...(signedAt?{originalSignedAt:signedAt.value}:{}),
  signatureStatus,signatureMethod,sourceSystem:d.sourceSystem,
  ...(d.sourcePatientId?{sourcePatientId:String(d.sourcePatientId).trim()}:{}),
  ...(d.sourceDocumentId?{sourceDocumentId:String(d.sourceDocumentId).trim()}:{}),
  ...(d.sourceHash?{sourceHash:String(d.sourceHash).trim().toLowerCase()}:{}),
  migratedOn:d.migratedOn,historicalOnly:true,countsForAnnualCycle:false,
  ...(procedureKeys.length?{procedureKeys}:{}),
 };
}
function historicalDocumentDedupKeys(data,{personId=''}={}){
 if(!isHistoricalDocumentData(data))return [];
 const prefix=personId?personId+':':'',keys=[];
 if(data.sourceDocumentId)keys.push(prefix+'source-id:'+data.sourceSystem+':'+String(data.sourceDocumentId).trim());
 if(data.sourceHash)keys.push(prefix+'source-hash:'+data.sourceSystem+':'+String(data.sourceHash).trim().toLowerCase());
 if(data.sha256)keys.push(prefix+'content-sha256:'+String(data.sha256).trim().toLowerCase());
 return keys;
}
function groupHistoricalDocuments(rows=[]){
 const groups=new Map(HISTORICAL_SOURCE_SYSTEMS.map(([id,label])=>[id,{sourceSystem:id,label,rows:[]}]));
 for(const row of rows||[]){
  const data=row?.data||row;
  if(!isHistoricalDocumentData(data)||row?.archived)continue;
  if(!groups.has(data.sourceSystem))groups.set(data.sourceSystem,{sourceSystem:data.sourceSystem,label:historicalSourceSystemLabel(data.sourceSystem),rows:[]});
  groups.get(data.sourceSystem).rows.push(row);
 }
 for(const group of groups.values())group.rows.sort((a,b)=>{
  const da=a.data||a,db=b.data||b;
  return String(db.originalSignedOn||db.originalDocumentOn||db.migratedOn||'').localeCompare(String(da.originalSignedOn||da.originalDocumentOn||da.migratedOn||''))
   ||String(da.title||da.filename||'').localeCompare(String(db.title||db.filename||''),'pt-BR');
 });
 return [...groups.values()].filter(group=>group.rows.length);
}
function historicalCycleNotes(rows=[]){
 const latest=new Map();
 for(const row of rows||[]){
  const data=row?.data||row;
  if(!isHistoricalDocumentData(data)||row?.archived||data.signatureStatus!=='signed'||!data.originalSignedOn)continue;
  const targets=data.category==='anamnesis'?['anamnesis']:(data.procedureKeys||[]);
  for(const target of targets){
   const current=latest.get(target),currentData=current?.data||current;
   if(!current||String(data.originalSignedOn)>String(currentData.originalSignedOn))latest.set(target,row);
  }
 }
 return [...latest.entries()].map(([target,row])=>{
  const data=row.data||row,source=historicalSourceSystemLabel(data.sourceSystem);
  return {
   target,documentId:row.id||null,title:data.title||historicalDocumentCategoryLabel(data.category),
   category:data.category,sourceSystem:data.sourceSystem,sourceLabel:source,
   signedOn:data.originalSignedOn,migratedOn:data.migratedOn||null,
   note:`Histórico assinado em ${fmtDay(data.originalSignedOn)} (${source}); não substitui ${target==='anamnesis'?'a anamnese nova':'o termo novo'} — colher assinatura no retorno.`,
  };
 }).sort((a,b)=>String(a.target).localeCompare(String(b.target)));
}
const formatFieldValue=(key,value)=>{
 if(value===null||value===undefined||value==='')return '';
 if(key==='birthDate'||key==='contractedOn'||key==='executionDeadline'||(key==='sessionValidity'&&/^\d{4}-\d{2}-\d{2}/.test(String(value))))return fmtDay(value);
 if(['total','discount','finalAmount','downPayment','installmentAmount'].includes(key))return moneyBRL(value);
 if(key==='contractedItems'||key==='notContractedItems')return (Array.isArray(value)?value:[]).map(item=>{if(!item||typeof item!=='object')return String(item);const quantity=Number(item.quantity??1);const itemValue=Number(item.unitPrice||0)>0?quantity*Number(item.unitPrice):0;return `${item.name||''}${item.region?' — '+item.region:''} (${quantity} ${item.unit||'un.'})${itemValue>0?' — '+moneyBRL(itemValue):''}`;}).join('; ');
 if(key==='dueDates')return (Array.isArray(value)?value:[]).map(date=>fmtDay(date)).join(', ');
 if(Array.isArray(value))return value.join('; ');
 return String(value);
};
function resolveDocumentFields(template,context={}){
 const missing=[];
 const values={};
 for(const key of documentTemplateFields(template?.body||'')){
  const source=Object.entries(DOCUMENT_FIELD_SOURCES).find(([,keys])=>keys.includes(key))?.[0];
  const value=source==='patient'?context.patient?.[key]:source==='clinic'?context.clinic?.[key]:source==='contract'?context.contract?.[key]:source==='finance'?context.finance?.[key]:undefined;
  if(value===null||value===undefined||value==='')missing.push(key);
  values[key]=formatFieldValue(key,value);
 }
 return {values,missing};
}
function renderDocumentBody(template,context={}){
 const {values,missing}=resolveDocumentFields(template,context);
 return {body:stripEmptySignaturePlaceLines(String(template?.body||'').replace(FIELD_PATTERN,(match,key)=>values[key]??'')),missing};
}

// §5 — biblioteca de modelos. Alterar um modelo nunca muda um documento já
// emitido ou assinado: o documento emitido guarda templateId + templateVersion
// + o corpo congelado.
function validateDocumentTemplate(data){
 if(!own(data))fail('Confira o modelo do documento.');
 const d=plain(data);
 if(!required(d.name,240)||!DOCUMENT_CATEGORY_IDS.includes(d.category))fail('Informe o nome e a categoria do modelo.');
 if(!required(d.body,200000))fail('Escreva o texto do modelo.');
 if(d.category==='anamnesis'){
  if(!Array.isArray(d.questions)||!d.questions.length||d.questions.length>200)fail('A anamnese precisa de ao menos uma pergunta.');
  const ids=new Set();
  for(const question of d.questions){
   if(!own(question)||!required(question.id,100)||ids.has(question.id)||!required(question.text,1000))fail('Confira as perguntas da anamnese.');
   ids.add(question.id);
   if(!['open','choice','yes-no','number','date','multi'].includes(question.type))fail('Confira o tipo de cada pergunta.');
   if(['choice','multi'].includes(question.type)&&(!Array.isArray(question.options)||question.options.length<2||question.options.length>30||question.options.some(option=>!required(option,240))))fail('Perguntas de escolha precisam de ao menos duas opções.');
   if(question.dependsOn&&(!required(question.dependsOn.questionId,100)||!required(String(question.dependsOn.value??''),240)))fail('Confira a condição da pergunta.');
   if(typeof question.required!=='boolean')fail('Informe se cada pergunta é obrigatória.');
  }
 }
 if(d.category==='consent'){
  if(d.procedureKeys!==undefined&&(!Array.isArray(d.procedureKeys)||d.procedureKeys.some(key=>typeof key!=='string'||!key.trim())))fail('Confira os procedimentos deste termo de consentimento.');
 }
 if(d.clauses!==undefined){
  if(!Array.isArray(d.clauses)||d.clauses.length>100)fail('Confira as cláusulas do modelo.');
  const ids=new Set();
  for(const clause of d.clauses){
   if(!own(clause)||!required(clause.id,100)||ids.has(clause.id)||!required(clause.title,240)||!required(clause.text,20000)||typeof clause.optional!=='boolean')fail('Confira as cláusulas do modelo.');
   ids.add(clause.id);
  }
 }
 if(d.signatureAreas!==undefined){
  if(!Array.isArray(d.signatureAreas)||d.signatureAreas.length>10)fail('Confira as áreas de assinatura do modelo.');
  for(const area of d.signatureAreas){
   if(!own(area)||!SIGNATORY_ROLES.some(([role])=>role===area.role)||!required(area.label,240))fail('Confira as áreas de assinatura do modelo.');
  }
 }
 optionalText(d,['description'],4000);
 optionalText(d,['header','footer','logoText'],1000);
 if(d.active!==undefined&&typeof d.active!=='boolean')fail('Confira a situação do modelo.');
 return {
  name:d.name.trim(),category:d.category,description:d.description||'',body:d.body,
  header:d.header||'',footer:d.footer||'',logoText:d.logoText||'',
  ...(d.procedureKeys?{procedureKeys:(d.procedureKeys||[]).map(key=>key.trim())}:{}),
  ...(d.category==='anamnesis'?{questions:d.questions.map(question=>({id:question.id,text:question.text.trim(),type:question.type,required:question.required,...(question.options?{options:question.options.map(option=>option.trim())}:{}),...(question.dependsOn?{dependsOn:{questionId:question.dependsOn.questionId,value:String(question.dependsOn.value)}}:{}),...(question.help?{help:question.help}:{})}))}:{}),
  clauses:(d.clauses||[]).map(clause=>({id:clause.id,title:clause.title.trim(),text:clause.text,optional:clause.optional})),
  signatureAreas:(d.signatureAreas||[{role:'patient',label:'Assinatura da paciente'}]).map(area=>({role:area.role,label:area.label.trim()})),
  active:d.active!==false,
 };
}

// §7–8 — contrato dinâmico gerado da contratação confirmada. Compara o
// planejamento recomendado com o contratado e, se parcial, sugere a cláusula
// de contratação parcial. Nunca presume o motivo: só registra o informado.
// Validade padrão das sessões: 1 ano contado da contratação, ajustável por
// contratação quando o procedimento ou plano pedir prazo diferente.
function defaultSessionValidity(contractedOn){
 const match=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(contractedOn||''));
 if(!match)return '';
 const year=Number(match[1])+1,month=Number(match[2]);
 const lastDay=new Date(Date.UTC(year,month,0)).getUTCDate();
 const day=Math.min(Number(match[3]),lastDay);
 return `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
}

// Contrato único do dia (Geane, 17/12/2026): procedimentos contratados
// juntos no mesmo dia entram num contrato só, com todos os itens.
function groupContractControlsByDay(controls=[]){
 const groups=new Map();
 for(const control of controls||[]){
  const on=String(control.purchaseOn||control.contractedOn||control.startOn||'').slice(0,10)||'sem-data';
  if(!groups.has(on))groups.set(on,{contractedOn:on==='sem-data'?'':on,controls:[],items:[],total:0});
  const group=groups.get(on);group.controls.push(control);
  group.total=Math.round((group.total+Number(control.total||0))*100)/100;
  for(const item of control.items||[])group.items.push({...item,id:(control.targetId||control.title||'contratacao')+':'+(item.id||item.name)});
 }
 return [...groups.values()];
}
// WhatsApp sempre no número da paciente; sem telefone válido, sem link
// genérico wa.me/?text (que abre escolha de contato).
function normalizeWhatsappPhone(phone){
 let digits=String(phone||'').replace(/\D/g,'');
 if(digits.startsWith('0055'))digits=digits.slice(2);
 if(digits.length===12&&digits.startsWith('0'))digits=digits.slice(1);
 if(digits.length===11&&digits.startsWith('0'))digits=digits.slice(1);
 // Celular antigo sem o 9: DDD + 8 dígitos começando em 6-9.
 if(digits.length===10&&/[6-9]/.test(digits[2]))digits=digits.slice(0,2)+'9'+digits.slice(2);
 if([10,11].includes(digits.length))digits='55'+digits;
 return /^55\d{10,11}$/.test(digits)?digits:'';
}
function whatsappHref(phone,message=''){
 const digits=normalizeWhatsappPhone(phone);
 return digits?'https://wa.me/'+digits+'?text='+encodeURIComponent(message):'';
}
// Contrato consolidado (Geane, 29/12/2026): "Forma e condições de
// pagamento" e "Condições específicas da contratação" são campos
// manuais por contrato, editáveis na conferência antes de aprovar e
// enviar. Podem vir pré-preenchidos só de fonte real do sistema
// (forma/parcelas registradas) e continuam editáveis; sem fonte,
// ficam vazios — nunca inventados. No texto da cliente, campo
// vazio some do quadro-resumo (sem linha em branco nem ____).
const CONTRACT_MANUAL_FIELDS=['paymentTerms','specificConditions'];
// Quadro-resumo simples (Geane, 30/12/2026): contratante completa
// quando houver fonte (nome, CPF, nascimento, telefone, e-mail e
// endereço), serviços, valores, pagamento, data e validade.
// Instrução de preenchimento
// entre parênteses e linha ____ são para quem preenche — nunca vão
// para o texto que a cliente vê. Campo vazio some do quadro;
// condições específicas só aparecem preenchidas; valor antes do
// desconto e desconto só aparecem com fonte real, sem inventar.
const CONTRACT_FIELD_LINES={
 name:'Paciente',cpf:'CPF',birthDate:'Data de nascimento',phone:'Telefone',
 email:'E-mail',address:'Endereço',clinicName:'Contratada',clinicCnpj:'CNPJ',
 professionalName:'Profissional responsável',professionalRegistration:'Registro profissional',
 contractTitle:'Contratação',contractedItems:'Serviços contratados',contractedOn:'Data da contratação',
 sessionValidity:'Validade das sessões',total:'Valor total antes do desconto',
 discount:'Desconto',finalAmount:'Valor final contratado',
 paymentTerms:'Forma e condições de pagamento',specificConditions:'Condições específicas da contratação',
};
// Rótulos antigos do quadro, para limpar contrato já gerado e ainda
// não assinado ao conferir/editar (assinado nunca passa por aqui).
const CONTRACT_LEGACY_LABELS=[
 [/^Nome:/m,'Paciente:'],
 [/^Modalidade e título:/m,'Contratação:'],
 [/^Procedimentos efetivamente contratados[^:\n]*:\n/m,'Serviços contratados: '],
 [/^Validade das sessões \(informar data de término\):/m,'Validade das sessões:'],
 [/^Valor total antes dos descontos:/m,'Valor total antes do desconto:'],
 [/^Descontos:/m,'Desconto:'],
 [/^Condições específicas da contratação \(se houver\):/m,'Condições específicas da contratação:'],
];
const escapeRegExp=value=>String(value).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
// Reescreve as linhas "Rótulo: valor" do quadro-resumo a partir dos
// campos conferidos/editados — inclusive quando o campo nasceu vazio
// (sem fonte) e ela preenche na revisão. Só mexe na primeira
// ocorrência de cada rótulo (o quadro-resumo), nunca nas cláusulas.
const normalizeContractText=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
// Geane, 30/12/2026: "Contratação" e "Serviços contratados" vinham com
// o mesmo texto. Quando o título só repete os serviços, ele some da
// tela e do quadro-resumo; o dado continua guardado em fields e o
// texto fica uma vez só, em Serviços contratados. Título diferente
// (ex.: Clube do Botox) continua aparecendo.
function isDuplicateContractTitle(fields={}){
 const title=normalizeContractText(fields.contractTitle),items=normalizeContractText(fields.contractedItems);
 return Boolean(title&&items&&(title===items||items.startsWith(title+' ')||items.includes(' '+title+' ')));
}
const parseMoneyText=value=>{const text=String(value??'').replace(/[^\d,.-]/g,'');if(!text)return null;const number=Number(text.includes(',')?text.replace(/\./g,'').replace(',','.'):text);return Number.isFinite(number)?number:null;};
function cleanContractSummary(text,fields={}){
 const at=text.search(/\nCLÁUSULA\s/);
 const head=at>=0?text.slice(0,at):text,rest=at>=0?text.slice(at):'';
 if(!head.includes('QUADRO-RESUMO'))return text;
 // Desconto só com fonte: sem desconto real, some também o valor
 // antes dele (seria só repetir o valor final). Com desconto e sem
 // valor antes, fica só o desconto — nada é calculado/inventado.
 const lineValue=label=>{const match=head.match(new RegExp('^'+escapeRegExp(label)+':\\s*(.*)$','m'));return match?match[1].trim():'';};
 const discountValue=parseMoneyText('discount' in fields?fields.discount:lineValue('Desconto'));
 const showDiscount=discountValue!==null&&discountValue>0;
 const lines=[];
 const seenLabels=new Set();
 const pushLine=line=>{
  const match=String(line).match(/^([^:\n]{2,80}):\s*(.+)$/);
  const label=match?match[1].trim():'';
  // Quadro é resumo: cada rótulo aparece uma vez só. Contrato já
  // gerado trazia a clínica sem rótulo e o campo clinicName inseria
  // "Contratada:" de novo — a cliente via Contratada duas vezes.
  if(label&&Object.values(CONTRACT_FIELD_LINES).includes(label)){
   if(seenLabels.has(label))return;
   seenLabels.add(label);
  }
  lines.push(line);
 };
 let section='';
 for(let line of head.split('\n')){
  const trimmed=line.trim();
  if(!trimmed)continue;
  if(['CONTRATANTE','CONTRATADA','CONTRATAÇÃO'].includes(trimmed)){section=trimmed;continue;}
  if(/^Objetivos do tratamento:/.test(trimmed))continue;
  // Contratante completa fica; contato/endereço da clínica sai do
  // quadro simples (a contratada fica curta: nome, CNPJ, profissional).
  if(section==='CONTRATADA'&&/^(Telefone|Telefone\/WhatsApp|E-mail|Endereço):/.test(trimmed))continue;
  if(/^Profissional responsável:/.test(trimmed)&&trimmed.includes(', registro ')){
   const [who,registration]=trimmed.split(', registro ');
   if(who.replace(/^Profissional responsável:\s*/,'').trim())pushLine(who.trim());
   if(registration.trim())pushLine('Registro profissional: '+registration.trim());
   continue;
  }
  // Linha da clínica sem rótulo no modelo antigo: "Nome (comercial)".
  if(trimmed&&!trimmed.includes(':')&&trimmed!=='CONTRATO DE PRESTAÇÃO DE SERVIÇOS ESTÉTICOS'&&trimmed!=='QUADRO-RESUMO DA CONTRATAÇÃO'){
   pushLine('Contratada: '+trimmed.replace(/\s*\([^)]*\)\s*$/,''));
   continue;
  }
  line=line.replace(/\s*_{3,}\s*$/,'').trimEnd();
  const match=line.match(/^([^:\n]{2,80}):\s*(.*)$/);
  if(match){
   const label=match[1].trim(),value=match[2].trim();
   if(!value||/^_+$/.test(value))continue;
   if(label==='Desconto'&&!showDiscount)continue;
   if(label==='Valor total antes do desconto'&&!showDiscount)continue;
   if(label==='Contratação'&&normalizeContractText(value)==='contratacao')continue;
  }
  pushLine(line);
 }
 return lines.join('\n').replace('CONTRATO DE PRESTAÇÃO DE SERVIÇOS ESTÉTICOS\n','CONTRATO DE PRESTAÇÃO DE SERVIÇOS ESTÉTICOS\n\n').replace('QUADRO-RESUMO DA CONTRATAÇÃO\n','QUADRO-RESUMO DA CONTRATAÇÃO\n\n').trimEnd()+'\n'+rest;
}
function applyContractFieldLines(body,fields={}){
 let text=String(body||'');
 for(const [pattern,label] of CONTRACT_LEGACY_LABELS)text=text.replace(pattern,label);
 if(isDuplicateContractTitle(fields))text=text.replace(/^Contratação:[^\n]*\n?/m,'');
 const order=Object.entries(CONTRACT_FIELD_LINES);
 for(const [key,label] of order){
  if(!(key in fields))continue;
  const value=String(fields[key]??'').trim();
  const pattern=new RegExp('^'+escapeRegExp(label)+':[^\\n]*(\\n|$)','m');
  if(pattern.test(text)){text=text.replace(pattern,value?label+': '+value+'$1':'');continue;}
  // Campo vazio some do quadro; ao preencher na conferência, a
  // linha volta na posição certa do quadro-resumo.
  if(!value||!text.includes('QUADRO-RESUMO'))continue;
  if(key==='contractTitle'&&(isDuplicateContractTitle(fields)||normalizeContractText(value)==='contratacao'))continue;
  const at=text.search(/\nCLÁUSULA\s/);
  const head=at>=0?text.slice(0,at):text,rest=at>=0?text.slice(at):'';
  const lines=head.split('\n');
  const myIndex=order.findIndex(([rowKey])=>rowKey===key);
  // Insere logo depois do rótulo anterior do quadro, não antes do
  // próximo: contrato antigo tem cabeçalhos de seção (CONTRATADA) e
  // linha da clínica sem rótulo entre um campo e outro — inserir
  // antes do próximo jogava telefone/e-mail/endereço da contratante
  // para dentro da seção da clínica, onde a limpeza os removia.
  let insertAt=lines.findIndex(line=>line.includes('QUADRO-RESUMO'))+1;
  for(let i=0;i<lines.length;i++){
   const found=order.findIndex(([,rowLabel])=>lines[i].startsWith(rowLabel+':'));
   if(found>=0&&found<myIndex)insertAt=i+1;
  }
  lines.splice(insertAt,0,label+': '+value);
  text=lines.join('\n')+rest;
 }
 return cleanContractSummary(text,fields);
}
// Frase que o contrato antigo gravava sozinho no campo manual.
// Campo manual é da Geane: sem fonte, vazio — essa frase nunca é
// fonte, então ela é limpa onde aparecer (geração e contrato antigo
// já gerado aguardando assinatura).
const INVENTED_SPECIFIC_CONDITIONS=/^sem condi[cç][oõ]es espec[ií]ficas/i;
const cleanSpecificConditions=value=>INVENTED_SPECIFIC_CONDITIONS.test(String(value||'').trim())?'':String(value||'');
// Contrato gerado antes do texto consolidado (29/12/2026) continua na
// ficha com corpo/cláusulas antigos e a anti-duplicação impede gerar
// outro. Ao conferir/editar um contrato ainda não assinado, o corpo
// nasce de novo do texto consolidado, com os campos já registrados e
// os manuais no quadro-resumo. Assinado nunca passa por aqui.
function refreshLegacyContract(doc,template=null){
 if(!doc||doc.category!=='contract')return doc;
 const fields={...(doc.fields||{})};
 fields.specificConditions=cleanSpecificConditions(fields.specificConditions);
 if(String(doc.body||'').includes('QUADRO-RESUMO DA CONTRATAÇÃO'))return {...doc,fields,body:stripEmptySignaturePlaceLines(applyContractFieldLines(doc.body,fields))};
 const model=template&&String(template.body||'').includes('QUADRO-RESUMO DA CONTRATAÇÃO')?template:defaultDocumentTemplates().find(row=>row.id==='tpl-contract');
 if(!model)return {...doc,fields};
 if(!fields.paymentTerms){
  const parts=[fields.paymentMethod,
   Number(fields.installments)>1?fields.installments+'x de '+fields.installmentAmount:'',
   fields.downPayment&&!/R\$\s*0,00/.test(fields.downPayment)?'entrada de '+fields.downPayment:'',
   fields.dueDates?'vencimento(s) em '+fields.dueDates:''].filter(Boolean);
  fields.paymentTerms=parts.join(' · ');
 }
 let body=String(model.body).replace(FIELD_PATTERN,(match,key)=>String(fields[key]??''));
 body=stripEmptySignaturePlaceLines(applyContractFieldLines(body,fields));
 const missingFields=[...new Set([...(doc.missingFields||[]),...CONTRACT_MANUAL_FIELDS])].filter(key=>!String(fields[key]||'').trim());
 return {...doc,fields,body,clauses:[],templateId:model.id,templateVersion:model.version,missingFields};
}
// Distrato e modelos personalizados (Geane, 29/12/2026): o modelo dela
// (Configurações > Documentos) tem partes de preenchimento manual —
// linhas com ____, {{placeholders}} sem fonte automática e
// [preencher]/[campo]. Ao gerar, cada parte vira um campo editável
// nomeado pelo rótulo antes dos dois-pontos na mesma linha (ex.:
// "Valor a devolver: ____" -> campo "Valor a devolver"), vazio por
// padrão e nunca inventado. Dados da ficha/clínica (nome, CPF,
// nascimento, telefone, e-mail, clínica, CNPJ, profissional) preenchem
// sozinhos — por {{placeholder}} ou pelo rótulo da linha — e continuam
// editáveis na conferência. Fluxo igual ao do contrato: conferir o
// documento inteiro (manuais no topo + texto integral editável),
// aprovar, enviar no WhatsApp; editar e reenviar antes de assinado
// gera nova versão e invalida o link anterior; assinado é imutável.
const MANUAL_TEMPLATE_PATTERN=/distrato|rescis|cancelamento/i;
const normalizeLabelText=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
const AUTOMATIC_FIELD_KEYS=[...DOCUMENT_FIELD_SOURCES.patient,...DOCUMENT_FIELD_SOURCES.clinic];
const AUTOMATIC_LABEL_KEYS={
 'nome':'name','nome da paciente':'name','nome completo':'name','paciente':'name','contratante':'name',
 'cpf':'cpf','cpf da paciente':'cpf','documento':'document','documento de identificacao':'document',
 'data de nascimento':'birthDate','nascimento':'birthDate',
 'telefone':'phone','telefone da paciente':'phone','whatsapp':'phone','whatsapp da paciente':'phone','celular':'phone',
 'e-mail':'email','email':'email','e-mail da paciente':'email','email da paciente':'email',
 'clinica':'clinicName','nome da clinica':'clinicName','razao social':'clinicName','razao social da clinica':'clinicName','contratada':'clinicName',
 'nome comercial':'clinicTradeName','cnpj':'clinicCnpj','cnpj da clinica':'clinicCnpj',
 'endereco':'address','endereco da paciente':'address','endereco da clinica':'clinicAddress','telefone da clinica':'clinicPhone','whatsapp da clinica':'clinicPhone',
 'e-mail da clinica':'clinicEmail','email da clinica':'clinicEmail',
 'profissional':'professionalName','profissional responsavel':'professionalName','responsavel tecnica':'professionalName',
 'registro profissional':'professionalRegistration',
};
const manualFieldSlug=value=>normalizeLabelText(value).replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,60)||'campo';
const humanizePlaceholder=key=>{const words=String(key||'').replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ').trim().toLowerCase();return words?words[0].toUpperCase()+words.slice(1):'Campo a preencher';};
const cleanManualLabel=value=>{
 let label=String(value||'').replace(/\s+/g,' ').trim();
 label=label.replace(/^[\s\-–—•*]+/,'').replace(/^\d+\s*[.)]\s*/,'').replace(/^[IVX]+\s*[.)-]\s*/i,'');
 label=label.replace(/\s*R\$$/,'').replace(/[:;,.]+$/,'').trim();
 // Rótulo completo, sem cortar na vírgula: "Saldo a reembolsar à
 // paciente, antes de eventual multa" é o nome do campo inteiro —
 // cortar no último trecho deixava "antes de eventual multa" na
 // conferência e ela não sabia de qual valor se tratava (29/12).
 if(label)label=label[0].toUpperCase()+label.slice(1);
 return label.slice(0,160);
};
// Rótulo da linha: o texto antes dos dois-pontos que antecedem o
// espaço em branco ("Valor a devolver: R$ ____" -> "Valor a devolver").
function manualLabelFromPrefix(prefix){
 const text=String(prefix||'');
 const colon=text.lastIndexOf(':');
 if(colon<0)return '';
 const before=text.slice(0,colon);
 const segment=before.split(/(?:\.\s|;\s)/).at(-1);
 return cleanManualLabel(segment);
}
const MANUAL_BLANK_PATTERN=/\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}|\[\s*(?:preencher|campo)\b([^\]]*)\]|_{3,}(?:\s*[/.\-]\s*_{2,})*/gi;
const MANUAL_DATE_PATTERN=/_{2,}\s+de\s+_{3,}\s+de\s+_{2,}/;
// Detecta as partes de preenchimento de um texto (corpo ou cláusula).
// Linha só de ____ é assinatura/decoração e fica fora, salvo quando a
// linha anterior é um rótulo terminado em dois-pontos.
function detectManualFieldOccurrences(text,{where='body',clauseIndex=null}={}){
 const lines=String(text||'').split('\n');
 const occurrences=[];
 let fallbackCount=0;
 const previousLine=index=>{for(let i=index-1;i>=0;i--)if(lines[i].trim())return lines[i];return '';};
 const nextLine=index=>{for(let i=index+1;i<lines.length;i++)if(lines[i].trim())return lines[i];return '';};
 lines.forEach((line,lineIndex)=>{
  if(isEmptySignaturePlaceLine(line))return;
  const dateMatch=line.match(MANUAL_DATE_PATTERN);
  const matches=dateMatch
   ?[{index:dateMatch.index,0:dateMatch[0],dateBlank:true}]
   :[...line.matchAll(MANUAL_BLANK_PATTERN)].map(match=>({index:match.index,0:match[0],placeholder:match[1]||null,bracket:match[2]!==undefined?match[2]:null}));
  // Linha "Rótulo:" em branco, sem sublinhado (modelo da Geane,
  // 29/12: "Serviços cancelados (...):" e "Serviços que permanecem
  // contratados, se houver:"): também é campo manual dedicado, não
  // só editável no texto integral. Só entra quando a linha seguinte
  // não é texto corrido — é outro rótulo, uma seção numerada, uma
  // linha com espaço em branco ou o fim do texto; título de seção
  // numerado ("2. Demonstrativo financeiro:") não vira campo.
  if(!matches.length&&/:\s*$/.test(line)&&!/assinatura/i.test(line)){
   const trimmed=line.trim();
   const next=nextLine(lineIndex).trim();
   const nextIsFieldOrSection=!next||/:\s*$/.test(next)||/^\d+\s*[.)]\s/.test(next)||MANUAL_BLANK_PATTERN.test(next);
   MANUAL_BLANK_PATTERN.lastIndex=0;
   if(trimmed.length>=4&&trimmed.length<=160&&!/^\d+\s*[.)]\s/.test(trimmed)&&nextIsFieldOrSection){
    matches.push({index:line.length,0:'',blankLine:true});
   }
  }
  for(const match of matches){
   const prefix=line.slice(0,match.index),suffix=line.slice(match.index+match[0].length);
   const onlyBlank=!prefix.trim()&&!suffix.trim();
   let label='',key=null,source='manual',groupKey=null,before=null;
   if(match.blankLine){
    label=cleanManualLabel(line.replace(/:\s*$/,''));
    groupKey='manual:'+normalizeLabelText(label);
    key='manual_'+manualFieldSlug(label);
   }else if(match.placeholder){
    if(AUTOMATIC_FIELD_KEYS.includes(match.placeholder)){
     key=match.placeholder;source='automatico';label=DOCUMENT_FIELD_LABELS[key]||humanizePlaceholder(key);groupKey='auto:'+key;
    }else if(DOCUMENT_FIELD_LABELS[match.placeholder]){
     // Placeholder conhecido mas sem fonte neste documento (ex.:
     // {{paymentTerms}} num distrato): campo manual com o rótulo dele.
     key=match.placeholder;label=manualLabelFromPrefix(prefix)||DOCUMENT_FIELD_LABELS[key];groupKey='manual:'+key;
    }else{
     label=manualLabelFromPrefix(prefix)||humanizePlaceholder(match.placeholder);
     key='manual_'+manualFieldSlug(label);groupKey='manual:'+normalizeLabelText(label);
    }
   }else if(match.bracket!==null&&match.bracket!==undefined){
    const inner=String(match.bracket||'').replace(/^[:\s-]+/,'').trim();
    label=manualLabelFromPrefix(prefix)||cleanManualLabel(inner);
    if(!label){fallbackCount++;label='Campo a preencher '+fallbackCount;groupKey='fallback:'+where+':'+clauseIndex+':'+lineIndex+':'+match.index;}
    else groupKey='manual:'+normalizeLabelText(label);
    key='manual_'+manualFieldSlug(label);
   }else if(match.dateBlank){
    label=manualLabelFromPrefix(prefix)||'Data';
    groupKey='manual:'+normalizeLabelText(label);
    key='manual_'+manualFieldSlug(label);
   }else{
    label=manualLabelFromPrefix(prefix);
    if(!label&&onlyBlank){
     const previous=previousLine(lineIndex);
     if(/:\s*$/.test(previous)&&!/assinatura/i.test(previous)){
      label=cleanManualLabel(previous.replace(/:\s*$/,''));
      before=previous;
     }
    }
    if(!label){
     // Sem rótulo: linha só de ____ é assinatura; espaço no meio da
     // frase vira campo nomeado pelo trecho anterior, sem agrupar.
     if(onlyBlank)continue;
     if(/assinatura/i.test(prefix))continue;
     const tail=cleanManualLabel(prefix.replace(/R\$\s*$/,'')).split(' ').filter(Boolean).slice(-6).join(' ');
     fallbackCount++;
     label=tail?tail[0].toUpperCase()+tail.slice(1):'Campo a preencher '+fallbackCount;
     groupKey='fallback:'+where+':'+clauseIndex+':'+lineIndex+':'+match.index;
     key='manual_'+manualFieldSlug(label)+'_'+fallbackCount;
    }else{
     groupKey='manual:'+normalizeLabelText(label);
     key='manual_'+manualFieldSlug(label);
    }
   }
   if(source==='manual'&&label){
    const automaticKey=AUTOMATIC_LABEL_KEYS[normalizeLabelText(label)];
    if(automaticKey){key=automaticKey;source='automatico';label=DOCUMENT_FIELD_LABELS[key]||label;groupKey='auto:'+key;}
   }
   if(/assinatura/i.test(label))continue;
   occurrences.push({key,label,source,groupKey,dateBlank:!!match.dateBlank,blankLine:!!match.blankLine,blank:match[0],prefix:match.blankLine?line.trimEnd()+' ':prefix,suffix,before,where,clauseIndex,lineIndex,start:match.index,end:match.index+match[0].length});
  }
 });
 return occurrences;
}
function groupManualFields(occurrences){
 const fields=[];const byGroup=new Map();const usedKeys=new Set();
 const ordered=[...occurrences.filter(occurrence=>!occurrence.dateBlank),...occurrences.filter(occurrence=>occurrence.dateBlank)];
 for(const occurrence of ordered){
  if(occurrence.dateBlank&&occurrence.label==='Data'){
   const dataField=fields.find(field=>field.source==='manual'&&normalizeLabelText(field.label).startsWith('data'));
   if(dataField)occurrence.groupKey='manual:'+normalizeLabelText(dataField.label);
  }
  let field=byGroup.get(occurrence.groupKey);
  if(!field){
   let key=occurrence.key;
   if(usedKeys.has(key)){let n=2;while(usedKeys.has(key+'_'+n))n++;key=key+'_'+n;}
   usedKeys.add(key);
   field={key,label:occurrence.label,source:occurrence.source,occurrences:[]};
   byGroup.set(occurrence.groupKey,field);fields.push(field);
  }
  occurrence.fieldKey=field.key;
  field.occurrences.push({prefix:occurrence.prefix,suffix:occurrence.suffix,...(occurrence.before?{before:occurrence.before}:{}),...(occurrence.blankLine?{blankLine:true}:{}),where:occurrence.where,...(occurrence.clauseIndex!==null&&occurrence.clauseIndex!==undefined?{clauseIndex:occurrence.clauseIndex}:{})});
 }
 return fields;
}
const isManualFieldsTemplate=template=>{
 if(!template)return false;
 const hay=normalizeLabelText((template.name||template.title||'')+' '+(template.category||''));
 if(MANUAL_TEMPLATE_PATTERN.test(hay))return true;
 if(['anamnesis','consent','image-authorization','contract'].includes(template.category))return false;
 const texts=[template.body||'',...(template.clauses||[]).map(clause=>clause.text||'')];
 return texts.some(text=>detectManualFieldOccurrences(text).some(occurrence=>occurrence.source==='manual'));
};
const isManualFieldsDocument=doc=>Boolean(doc&&doc.category!=='contract'&&(doc.manualFieldsDocument===true||(Array.isArray(doc.manualFields)&&doc.manualFields.length>0)));
const manualFieldLabel=(doc,key)=>(doc?.manualFields||[]).find(field=>field.key===key)?.label||DOCUMENT_FIELD_LABELS[key]||key;
function automaticFieldValue(key,patient,clinic){
 const clinicKeys={clinicName:'name',clinicTradeName:'tradeName',clinicCnpj:'cnpj',clinicAddress:'address',clinicPhone:'phone',clinicEmail:'email'};
 const value=DOCUMENT_FIELD_SOURCES.patient.includes(key)?patient?.[key]:(clinic?.[key]??clinic?.[clinicKeys[key]]);
 return formatFieldValue(key,value??'');
}
// Renderiza o texto do modelo com os valores: automático preenchido,
// manual vazio continua como linha em branco (____), nunca inventado.
function renderManualText(text,occurrences,fields){
 const lines=String(text||'').split('\n');
 const byLine=new Map();
 for(const occurrence of occurrences){
  if(!byLine.has(occurrence.lineIndex))byLine.set(occurrence.lineIndex,[]);
  byLine.get(occurrence.lineIndex).push(occurrence);
 }
 for(const [lineIndex,list] of byLine){
  let line=lines[lineIndex];
  for(const occurrence of [...list].sort((a,b)=>b.start-a.start)){
   const shown=String(fields[occurrence.fieldKey]??'').trim()||'____';
   line=occurrence.blankLine?line.trimEnd()+' '+shown:line.slice(0,occurrence.start)+shown+line.slice(occurrence.end);
  }
  lines[lineIndex]=line;
 }
 return lines.join('\n');
}
// Reaplica os campos conferidos/editados sobre o texto integral (que
// ela também pode ter editado): cada ocorrência é localizada pelo
// trecho antes/depois do espaço em branco na mesma linha.
function applyManualFields(body,clauses,manualFields,fields,previousFields={}){
 let text=String(body||'');
 const clauseTexts=(clauses||[]).map(clause=>({...clause}));
 const seen=new Map();
 for(const field of manualFields||[]){
  const shown=String(fields?.[field.key]??'').trim()||'____';
  const previous=String(previousFields?.[field.key]??'').trim();
  for(const occurrence of field.occurrences||[]){
   const signature=[occurrence.where||'body',occurrence.clauseIndex??'',occurrence.before||'',occurrence.prefix||'',occurrence.suffix||''].join('\u0001');
   const nth=seen.get(signature)||0;seen.set(signature,nth+1);
   const target=occurrence.where==='clause'&&clauseTexts[occurrence.clauseIndex]?clauseTexts[occurrence.clauseIndex].text:text;
   let updated=null;
   const middle=occurrence.suffix?'[\\s\\S]*?':'[^\\n]*?';
   const pattern=new RegExp((occurrence.before?escapeRegExp(occurrence.before)+'\\n':'^')+escapeRegExp(occurrence.prefix||'')+middle+escapeRegExp(occurrence.suffix||'')+'$','gm');
   const matches=[...target.matchAll(pattern)];
   const match=matches[nth]||matches[0];
   if(match){
    const head=(occurrence.before?occurrence.before+'\n':'')+(occurrence.prefix||'');
    updated=target.slice(0,match.index)+head+shown+(occurrence.suffix||'')+target.slice(match.index+match[0].length);
   }else if(previous&&previous!==shown&&target.includes(previous)){
    updated=target.replace(previous,()=>shown);
   }else{
    const labelPattern=new RegExp('^([^\\n]*'+escapeRegExp(field.label)+'\\s*:)[^\\n]*','m');
    if(labelPattern.test(target))updated=target.replace(labelPattern,(whole,head)=>head+' '+shown+(occurrence.suffix||''));
    else if(/_{3,}|\[\s*(?:preencher|campo)\b[^\]]*\]|\{\{[^}]+\}\}/.test(target))updated=target.replace(/_{3,}|\[\s*(?:preencher|campo)\b[^\]]*\]|\{\{[^}]+\}\}/,()=>shown);
   }
   if(updated===null)continue;
   if(occurrence.where==='clause'&&clauseTexts[occurrence.clauseIndex])clauseTexts[occurrence.clauseIndex].text=updated;
   else text=updated;
  }
 }
 return {body:stripEmptySignaturePlaceLines(text),clauses:clauseTexts.map(clause=>({...clause,text:stripEmptySignaturePlaceLines(clause.text)}))};
}
function buildManualFieldsDocument({template,patient={},clinic={},title=null,signatories=null,today=null}={}){
 if(!template||!required(template.body,200000))fail('Escolha o modelo do documento.');
 const templateBody=stripEmptySignaturePlaceLines(template.body);
 const templateClauses=(template.clauses||[]).map(clause=>({...clause,text:stripEmptySignaturePlaceLines(clause.text||'')}));
 const bodyOccurrences=detectManualFieldOccurrences(templateBody,{where:'body'});
 const clauseOccurrences=templateClauses.flatMap((clause,index)=>detectManualFieldOccurrences(clause.text||'',{where:'clause',clauseIndex:index}));
 const manualFields=groupManualFields([...bodyOccurrences,...clauseOccurrences]);
 const fields={};
 for(const field of manualFields)fields[field.key]=field.source==='automatico'?automaticFieldValue(field.key,patient,clinic):'';
 const category=['contract','consent','anamnesis','image-authorization'].includes(template.category)?'custom':(template.category||'custom');
 return {
  category,title:title||template.name||'Documento personalizado',
  templateId:template.id||null,templateVersion:template.version||null,
  status:'awaiting-review',manualFieldsDocument:true,documentVersion:1,
  fields,manualFields,
  missingFields:manualFields.filter(field=>!String(fields[field.key]||'').trim()).map(field=>field.key),
  body:renderManualText(templateBody,bodyOccurrences,fields),
  clauses:templateClauses.map((clause,index)=>({id:clause.id,title:clause.title,text:renderManualText(clause.text||'',clauseOccurrences.filter(occurrence=>occurrence.clauseIndex===index),fields),included:!clause.optional})),
  signatories:signatories||[
   {role:'patient',name:patient.name||'',document:patient.cpf||patient.document||'',status:'pending'},
   {role:'professional',name:clinic.professionalName||'',document:clinic.professionalRegistration||'',status:'pending'},
  ],
  signatures:[],modality:null,verificationCode:null,hash:null,
  versionHistory:[],audit:[{on:today||null,by:'Sistema',action:'gerado',note:'Documento gerado a partir do modelo '+(template.name||'personalizado')+', com campos manuais para conferir e preencher antes de enviar.'}],
 };
}

function buildContractDocument({patient={},clinic={},contract={},planning=null,ledger=null,template=null,today}={}){
 const plannedItems=(planning?.items||[]).map(item=>({id:item.id||item.planItemId||item.name,name:item.name,quantity:Number(item.quantity||1),unit:item.unit||'un.',unitPrice:Number(item.unitPrice||0)}));
 const contractedItems=(contract?.items||contract?.terms?.items||[]).map(item=>{const planned=(planning?.items||[]).find(row=>String(row.id||row.planItemId||row.name)===String(item.id||item.planItemId||item.name)||row.name===item.name);return {id:item.id||item.planItemId||item.name,name:item.name,quantity:Number(item.quantity||planned?.quantity||1),unit:item.unit||planned?.unit||'un.',unitPrice:Number(item.unitPrice||item.quotedAmount||planned?.unitPrice||0),region:item.region||planned?.region||''};});
 const plannedById=new Map(plannedItems.map(item=>[String(item.id),item]));
 const normName=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const sameItem=(a,b)=>String(a.id)===String(b.id)||String(a.id).endsWith(':'+String(b.id))||normName(a.name)===normName(b.name);
 // Quantidade só prova parcial na MESMA unidade: 4 mL planejados x
 // 1 atendimento contratado (Duda) não é "optou por não fazer tudo".
 const notContracted=plannedItems.filter(item=>{
  const contracted=contractedItems.find(row=>sameItem(row,item));
  if(!contracted)return true;
  return normName(contracted.unit)===normName(item.unit)&&Number(contracted.quantity)<Number(item.quantity);
 }).map(item=>{
  const contracted=contractedItems.find(row=>sameItem(row,item));
  const sameUnit=contracted&&normName(contracted.unit)===normName(item.unit);
  return {...item,quantity:sameUnit?Number(item.quantity)-Number(contracted.quantity):Number(item.quantity)};
 });
 const partial=notContracted.length>0;
 const contractedOn=contract.contractedOn||contract.purchaseOn||today||'';
 const sessionValidity=contract.terms?.sessionValidity||contract.sessionValidity||contract.terms?.endOn||contract.endOn||defaultSessionValidity(contractedOn);
 const executionDeadline=contract.terms?.endOn||contract.endOn||(/^\d{4}-\d{2}-\d{2}/.test(String(sessionValidity))?sessionValidity:defaultSessionValidity(contractedOn));
 const context={
  patient:{name:patient.name||'',cpf:patient.cpf||'',document:patient.document||'',birthDate:patient.birthDate||'',phone:patient.phone||'',email:patient.email||'',address:patient.address||'',legalGuardian:patient.legalGuardian||''},
  clinic:{clinicName:clinic.name||clinic.clinicName||'Clínica Geane',clinicTradeName:clinic.tradeName||clinic.clinicTradeName||'EstetikHub',clinicCnpj:clinic.cnpj||clinic.clinicCnpj||'',clinicAddress:clinic.address||clinic.clinicAddress||'',clinicPhone:clinic.phone||clinic.clinicPhone||'',clinicEmail:clinic.email||clinic.clinicEmail||'',professionalName:clinic.professionalName||'Dra. Geane Lelis',professionalRegistration:clinic.professionalRegistration||''},
  contract:{
   contractTitle:contract.title||'Contratação',
   contractedItems,contractedOn,
   executionDeadline,
   sessionValidity,
   // Sem fonte real de valor bruto/desconto, ficam vazios e editáveis
   // na conferência — o valor final é o contratado registrado.
   total:contract.total??null,discount:contract.discount??null,
   finalAmount:contract.finalAmount??contract.amount??contract.total??null,
   paymentMethod:contract.paymentSummary||contract.plannedPaymentMethod||ledger?.data?.paymentMethod||'',
   installments:contract.installmentsSummary??ledger?.data?.installments??contract.installments??null,
   installmentAmount:contract.installmentAmount??ledger?.data?.installmentAmount??null,
   dueDates:contract.dueDates||ledger?.data?.dueDates||[],
   downPayment:contract.downPayment??ledger?.data?.downPayment??null,
   courtesies:(contract.courtesies||[]).map(item=>typeof item==='string'?item:item.name||''),
   notContractedItems:notContracted,objectives:planning?.objectives||contract.objectives||[],
   // Manuais: pré-preenchimento só de fonte rastreável (resumo da
   // forma de pagamento registrada na contratação/financeiro).
   paymentTerms:contract.paymentTerms||contract.paymentSummary||'',
   specificConditions:cleanSpecificConditions(contract.specificConditions),
  },
  finance:{credits:[],barters:[],payerName:ledger?.data?.payerName||'',beneficiaryName:patient.name||''},
 };
 // Campos dinâmicos valem no corpo e nas cláusulas do modelo (ex.:
 // benefícios/cortesias); cláusulas opcionais nascem não incluídas e a
 // revisão do rascunho decide incluí-las.
 // Valor por item só aparece se fechar com o valor final contratado:
 // item único recebe o total do contrato; vários itens cuja soma não
 // fecha (ex.: preço velho do planejamento) saem sem valor, nunca com
 // número que contradiz o quadro-resumo.
 const finalValue=Number(context.contract.finalAmount);
 if(Number.isFinite(finalValue)&&finalValue>0&&contractedItems.length){
  const itemsSum=contractedItems.reduce((sum,item)=>sum+item.quantity*Number(item.unitPrice||0),0);
  if(Math.abs(itemsSum-finalValue)>0.01){
   if(contractedItems.length===1)contractedItems[0].unitPrice=finalValue/contractedItems[0].quantity;
   else for(const item of contractedItems)item.unitPrice=0;
  }
 }
 if(!context.contract.paymentTerms){
  const parts=[context.contract.paymentMethod,
   Number(context.contract.installments)>1?context.contract.installments+'x de '+moneyBRL(context.contract.installmentAmount):'',
   Number(context.contract.downPayment)>0?'entrada de '+moneyBRL(context.contract.downPayment):'',
   (context.contract.dueDates||[]).length?'vencimento(s) em '+context.contract.dueDates.map(date=>fmtDay(date)).join(', '):''].filter(Boolean);
  context.contract.paymentTerms=parts.join(' · ');
 }
 const templateClauses=template?.clauses||[];
 const fieldSource=template?{body:[template.body||'',...templateClauses.map(clause=>clause.text||'')].join('\n')}:null;
 const resolved=fieldSource?resolveDocumentFields(fieldSource,context):{values:{},missing:[]};
 const fillFields=text=>String(text||'').replace(FIELD_PATTERN,(match,key)=>resolved.values[key]??'');
 const manualFields={paymentTerms:context.contract.paymentTerms||'',specificConditions:context.contract.specificConditions||''};
 const missing=[...resolved.missing];
 if(template&&String(template.body||'').includes('Forma e condições de pagamento:')&&!manualFields.paymentTerms&&!missing.includes('paymentTerms'))missing.push('paymentTerms');
 const rendered={body:template?stripEmptySignaturePlaceLines(applyContractFieldLines(fillFields(template.body),{...resolved.values,...manualFields})):'',missing:missing.filter(key=>!['total','discount','specificConditions','birthDate','phone','email','address'].includes(key))};
 return {
  category:'contract',title:`Contrato — ${context.contract.contractTitle}`,
  templateId:template?.id||null,templateVersion:template?.version||null,
  status:'awaiting-review',contractId:contract.id||null,contractIds:contract.contractIds||(contract.id?[contract.id]:[]),contractedOn:contractedOn||null,
  fields:{...resolved.values,...Object.fromEntries(Object.entries(context.contract).map(([key,value])=>[key,formatFieldValue(key,value)])),...manualFields},
  body:rendered.body,missingFields:rendered.missing,
  clauses:templateClauses.map(clause=>({id:clause.id,title:clause.title,text:stripEmptySignaturePlaceLines(fillFields(clause.text)),included:!clause.optional})),
  partial:{isPartial:partial,notContracted,clause:null,motive:null},
  executionDeadline:context.contract.executionDeadline||null,
  signatories:[{role:'patient',name:patient.name||'',document:patient.cpf||patient.document||'',status:'pending'},{role:'professional',name:context.clinic.professionalName,document:context.clinic.professionalRegistration,status:'pending'}],
  signatures:[],modality:null,verificationCode:null,hash:null,
  contractVersion:1,versionHistory:[],audit:[{on:today||null,by:'Sistema',action:'gerado',note:'Contrato gerado da contratação confirmada no Planejamento.'}],
 };
}
const PARTIAL_CONTRACT_CLAUSE='DA CONTRATAÇÃO PARCIAL DO PLANEJAMENTO CLÍNICO — A paciente declara ter recebido os esclarecimentos sobre o planejamento clínico recomendado, com seus procedimentos, etapas e objetivos, e optou por contratar apenas parte dele, conforme os serviços descritos neste contrato. Foi informada sobre as limitações e as possíveis diferenças nos resultados do tratamento parcial em relação ao planejamento completo, e de que poderá contratar as demais etapas posteriormente, quando indicadas, sem obrigação de contratar o restante.';

// §10 — termo aditivo: nunca modifica o original em silêncio. O aditivo
// vincula-se ao documento de origem e preserva todas as versões.
function buildAddendumDocument({original,changes=[],title=null,template=null,today}={}){
 if(!own(original)||!required(original.id,100))fail('Escolha o documento original do termo aditivo.');
 if(!Array.isArray(changes)||!changes.length||changes.length>50)fail('Descreva ao menos uma alteração para o termo aditivo.');
 for(const change of changes)if(!own(change)||!required(change.description,2000))fail('Confira as alterações do termo aditivo.');
 return {
  category:'addendum',title:title||`Termo aditivo — ${original.title||'documento'}`,
  templateId:template?.id||null,templateVersion:template?.version||null,
  status:'awaiting-review',originalDocumentId:original.id,originalTitle:original.title||'',
  body:(template?.body||'')+`\n\nALTERAÇÕES\n${changes.map((change,index)=>(index+1)+'. '+change.description).join('\n')}`,
  changes:changes.map(change=>({description:change.description.trim(),...(change.field?{field:change.field}:{}),...(change.before!==undefined?{before:change.before}:{}),...(change.after!==undefined?{after:change.after}:{})})),
  signatories:(original.signatories||[]).map(signatory=>({...signatory,status:'pending'})),
  signatures:[],modality:null,verificationCode:null,hash:null,
  versionHistory:[],audit:[{on:today||null,by:'Sistema',action:'gerado',note:'Termo aditivo gerado a partir do documento original.'}],
 };
}

// Ciclo anual (Geane, 13/12/2026): anamnese completa e termo de cada
// procedimento são assinados 1x por ano. A cada sessão, a pergunta
// "algo mudou?" confirma as condições; mudança, vencimento ou
// procedimento novo geram atualização/termo novo. A validade é de
// 1 ano contado da assinatura, inclusive no dia do aniversário.
function addOneYear(value){
 if(!day(value))return null;
 const [year,month,date]=value.split('-').map(Number);
 const lastDay=new Date(Date.UTC(year+1,month,0)).getUTCDate();
 return String(year+1)+'-'+String(month).padStart(2,'0')+'-'+String(Math.min(date,lastDay)).padStart(2,'0');
}
function documentSignedOn(doc){
 const dates=(doc?.signatures||[]).map(signature=>signature?.signedOn).filter(value=>day(value)).sort();
 return dates.at(-1)||null;
}
function annualDocumentStatus(doc,today){
 if(!doc)return {state:'missing',signedOn:null,expiresOn:null,daysLeft:null};
 const signedOn=documentSignedOn(doc);
 if(!signedOn)return {state:'unsigned',signedOn:null,expiresOn:null,daysLeft:null,documentId:doc.id||null,title:doc.title||''};
 const expiresOn=addOneYear(signedOn);
 const daysLeft=day(today)?Math.round((Date.parse(expiresOn+'T00:00:00Z')-Date.parse(today+'T00:00:00Z'))/86400000):null;
 return {state:daysLeft===null?'current':daysLeft<0?'expired':daysLeft<=30?'expiring':'current',signedOn,expiresOn,daysLeft,documentId:doc.id||null,title:doc.title||''};
}
function annualDocumentCycle({documents=[],historicalDocuments=[],procedureKeys=[],today}={}){
 const docs=(documents||[]).filter(row=>!row.archived&&!['cancelled','superseded','archived'].includes(row.data?.status||row.status));
 const dataOf=row=>row.data||row;
 const latest=(rows)=>rows.sort((a,b)=>String(documentSignedOn(dataOf(b))||b.created_at||'').localeCompare(String(documentSignedOn(dataOf(a))||a.created_at||'')))[0]||null;
 const anamnesisRow=latest(docs.filter(row=>dataOf(row).category==='anamnesis'));
 const anamnesisBase=annualDocumentStatus(anamnesisRow?{...dataOf(anamnesisRow),id:anamnesisRow.id}:null,today);
 const anamnesis={...anamnesisBase,state:anamnesisRow&&dataOf(anamnesisRow).status==='awaiting-fill'?'awaiting-fill':anamnesisBase.state,title:anamnesisRow?dataOf(anamnesisRow).title||'Anamnese':'Anamnese'};
 const consents=[...new Set((procedureKeys||[]).map(normalizeProcedureKey).filter(Boolean))].map(procedureKey=>{
  const rows=docs.filter(row=>dataOf(row).category==='consent'&&(dataOf(row).procedureKeys||[]).map(normalizeProcedureKey).includes(procedureKey));
  const signedRow=latest(rows.filter(row=>dataOf(row).status==='signed'));
  const awaitingRow=latest(rows.filter(row=>['awaiting-signature','partially-signed'].includes(dataOf(row).status)));
  const status=annualDocumentStatus(signedRow?{...dataOf(signedRow),id:signedRow.id}:null,today);
  return {procedureKey,...status,awaitingDocumentId:awaitingRow?.id||null,needsTerm:!awaitingRow&&['missing','unsigned','expired','expiring'].includes(status.state)};
 });
 return {anamnesis,consents,historicalNotes:historicalCycleNotes(historicalDocuments)};
}

// §12 — termos de consentimento necessários conforme os procedimentos
// contratados ou previstos; evita duplicados (mesmo modelo, mesmo
// procedimento, versão vigente ou aguardando assinatura). Termo
// vencido, vencendo em até 30 dias ou procedimento novo volta a ser
// sugerido; forceRenew gera termo novo mesmo com termo vigente (usado
// quando a paciente relata mudança nas condições).
function suggestConsentTerms({contractedProcedureKeys=[],plannedProcedureKeys=[],templates=[],documents=[],today=null,forceRenew=false}={}){
 const needed=new Set([...(contractedProcedureKeys||[]),...(plannedProcedureKeys||[])].map(normalizeProcedureKey).filter(Boolean));
 const covered=new Set();
 for(const row of documents||[]){
  const doc=row?.data||row;
  if(doc.category!=='consent')continue;
  if(['awaiting-signature','partially-signed'].includes(doc.status)){
   for(const key of doc.procedureKeys||[])covered.add(doc.templateId+':'+normalizeProcedureKey(key));
  }else if(doc.status==='signed'&&!forceRenew){
   const status=annualDocumentStatus(doc,today);
   if(!today||status.state==='current')for(const key of doc.procedureKeys||[])covered.add(doc.templateId+':'+normalizeProcedureKey(key));
  }
 }
 return (templates||[])
  .filter(template=>template.category==='consent'&&template.active!==false)
  .flatMap(template=>[...new Set((template.procedureKeys||[]).map(normalizeProcedureKey))].filter(key=>needed.has(key)&&!covered.has(template.id+':'+key)).map(key=>({templateId:template.id,templateVersion:template.version||null,procedureKey:key,templateName:template.name})));
}


// Anti-duplicação de documentos (Geane, 17/12/2026: "olha o tanto de
// contrato" + termo de imagem duplicado na Maria Eduarda). Vale para
// TODAS as fichas: contrato é único por dia de contratação (ou pelos
// vínculos da contratação), termo de imagem aguardando assinatura é um
// só, TCLE é um por modelo+procedimento, anamnese aguardando
// preenchimento/assinatura é uma por modelo. Documento assinado nunca
// entra na limpeza — só duplicados ainda sem assinatura são arquivados,
// mantendo o mais avançado (parcial > aguardando > prévia > rascunho) e,
// no empate, o mais recente.
const DOCUMENT_DEDUP_UNSIGNED_STATUSES=['draft','awaiting-review','awaiting-fill','filled','reviewed','awaiting-signature','partially-signed','sent','needs-update'];
// Exclusão DEFINITIVA (Geane, 17/12/2026, caso Maria Eduarda em teste:
// apagar os documentos gerados errados e deixar só a anamnese, sem
// arquivar). Só documento ainda sem nenhuma assinatura pode sumir de
// vez — assinado e parcialmente assinado nunca — e a anamnese nunca
// entra na lista. A chave de exclusão é exigida no servidor.
const DOCUMENT_DELETE_UNSIGNED_STATUSES=['draft','awaiting-review','awaiting-fill','filled','reviewed','awaiting-signature','sent','needs-update','refused','cancelled','superseded','archived'];
function deletableUnsignedDocument(row){
 const data=row?.data||row||{};
 return data.category!=='anamnesis'
  &&DOCUMENT_DELETE_UNSIGNED_STATUSES.includes(data.status)
  &&!(data.signatures||[]).length;
}
function normalizeDocumentTitle(title){return String(title||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();}
function duplicateDocumentKey(data){
 if(!data||typeof data!=='object')return null;
 if(data.category==='contract'){
  if(data.contractedOn)return 'contract-day:'+String(data.contractedOn).slice(0,10);
  const ids=[...(data.contractIds||[]),data.contractId].filter(Boolean).sort();
  if(ids.length)return 'contract-ids:'+ids.join(',');
  return 'contract-title:'+normalizeDocumentTitle(data.title);
 }
 if(data.category==='image-authorization')return 'image-authorization';
 if(data.category==='consent'){
  const keys=[...new Set((data.procedureKeys||[]).map(normalizeProcedureKey))].sort();
  return 'consent:'+(data.templateId||normalizeDocumentTitle(data.title))+':'+keys.join(',');
 }
 if(data.category==='anamnesis')return 'anamnesis:'+(data.templateId||normalizeDocumentTitle(data.title));
 if(['pre-guidance','post-guidance'].includes(data.category)&&data.appointmentId)return data.category+':'+data.appointmentId;
 return null;
}
function duplicateDocumentRank(row){
 const data=row?.data||row||{};
 const base={'partially-signed':50,'awaiting-signature':40,'sent':40,'awaiting-review':30,'reviewed':30,'filled':30,'draft':20,'awaiting-fill':10,'needs-update':10}[data.status]||0;
 return base+(data.previewApprovedOn?5:0)+Math.min((data.signatures||[]).length,4);
}
function duplicateDocumentGroups(rows=[],{preferId=null}={}){
 const groups=new Map();
 for(const row of rows||[]){
  const data=row?.data||row;
  if(!data||row?.archived||!DOCUMENT_DEDUP_UNSIGNED_STATUSES.includes(data.status))continue;
  const key=duplicateDocumentKey(data);
  if(!key)continue;
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(row);
 }
 return [...groups.entries()].filter(([,group])=>group.length>1).map(([key,group])=>{
  const sorted=[...group].sort((a,b)=>
   (String(b.id)===String(preferId))-(String(a.id)===String(preferId))
   ||duplicateDocumentRank(b)-duplicateDocumentRank(a)
   ||String(b.created_at||'').localeCompare(String(a.created_at||''))
   ||String(b.id||'').localeCompare(String(a.id||'')));
  return {key,keep:sorted[0],archive:sorted.slice(1)};
 });
}
function dedupedCycleDocuments(rows=[]){
 const archiveIds=new Set(duplicateDocumentGroups(rows).flatMap(group=>group.archive.map(row=>row.id)));
 return (rows||[]).filter(row=>!archiveIds.has(row.id));
}

// §11 — anamnese: respostas preservadas, declarado × complementação
// profissional, atualização parcial com histórico, alertas sem diagnóstico
// ou contraindicação automática.
const ANAMNESIS_ALERT_FIELDS={
 allergies:['Alergias'],medications:['Medicamentos em uso'],conditions:['Condições de atenção'],incidents:['Intercorrências anteriores'],
};
function validateAnamnesisResponses(template,responses){
 if(!own(template)||template.category!=='anamnesis')fail('Escolha o modelo de anamnese.');
 if(!Array.isArray(responses))fail('Confira as respostas da anamnese.');
 const byId=new Map((template.questions||[]).map(question=>[question.id,question]));
 const answered=new Set();
 const normalized=[];
 for(const response of responses){
  const question=byId.get(response?.questionId);
  if(!own(response)||!question)fail('Confira as respostas da anamnese.');
  if(answered.has(question.id))fail('Responda cada pergunta uma só vez.');
  answered.add(question.id);
  const value=response.answer;
  if(question.type==='open'&&value!==undefined&&!string(value,8000))fail('Confira as respostas da anamnese.');
  if(question.type==='yes-no'&&value!==undefined&&!['sim','não','nao',''].includes(String(value).toLowerCase()))fail('Responda sim ou não.');
  if(question.type==='number'&&value!==undefined&&value!==''&&!Number.isFinite(Number(value)))fail('Confira os valores numéricos da anamnese.');
  if(question.type==='date'&&value!==undefined&&value!==''&&!day(String(value)))fail('Confira as datas da anamnese.');
  if(question.type==='choice'&&value!==undefined&&value!==''&&!question.options.includes(value))fail('Escolha uma das opções da pergunta.');
  if(question.type==='multi'&&value!==undefined&&(!Array.isArray(value)||value.some(option=>!question.options.includes(option))))fail('Escolha as opções da pergunta.');
  normalized.push({questionId:question.id,question:question.text,type:question.type,answer:value??''});
 }
 for(const question of template.questions||[]){
  if(!question.required)continue;
  // Pergunta condicional escondida não é obrigatória: ela nem é
  // enviada, e exigir a resposta travava o salvamento.
  if(question.dependsOn){
   const parent=responses.find(response=>response.questionId===question.dependsOn.questionId);
   const shown=parent&&String(parent.answer)===String(question.dependsOn.value);
   if(!shown)continue;
  }
  const response=normalized.find(row=>row.questionId===question.id);
  const value=response?.answer;
  if(!response||(Array.isArray(value)?!value.length:String(value??'').trim()===''))fail(`Responda a pergunta obrigatória: ${question.text}`);
 }
 return normalized;
}
// Alertas clínicos por contraindicação (Geane, 14/12/2026 — lista
// completa aprovada por ela, pesquisa em
// alertas-clinicos-contraindicacoes-2026-12-14.md): só aviso na ficha,
// nunca bloqueio de atendimento. severity 'contra' (⛔) é
// contraindicação para o procedimento indicado; 'warn' (⚠) é cautela.
function clinicalAlertsFromResponses(responses=[],today){
 const clinical=[],seen=new Set();
 const push=(kind,severity,label)=>{if(seen.has(kind))return;seen.add(kind);clinical.push({kind,severity,label});};
 const byId=id=>(responses||[]).find(response=>response.questionId===id);
 const yes=value=>/^sim$/i.test(String(value??'').trim());
 const answer=id=>byId(id)?.answer;
 const textOf=id=>String(answer(id)??'').trim();
 const multi=Array.isArray(answer('condicoes-saude'))?answer('condicoes-saude'):[];
 const has=option=>multi.includes(option);
 const allText=(responses||[]).map(response=>String(response.answer??'')).join(' ; ').toLowerCase();
 const meds=(textOf('medicamentos-em-uso')+' ; '+allText).toLowerCase();
 const fmtDay=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)?value.split('-').reverse().join('/'):'';
 const now=today&&/^\d{4}-\d{2}-\d{2}$/.test(today)?today:new Date().toISOString().slice(0,10);
 const daysSince=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)?Math.round((Date.parse(now)-Date.parse(value))/86400000):null;
 // Abelha/vespa → hialuronidase (já existia; reação forte reforça).
 const beeMentioned=(responses||[]).some(response=>/abelha|vespa/i.test(String(response.question||''))&&yes(response.answer)||/alerg/i.test(String(response.question||''))&&/abelha|vespa/i.test(String(response.answer??'')));
 if(yes(answer('alergia-abelha'))||beeMentioned)push('bee-allergy','warn','Alergia a picada de abelha/vespa — NÃO aplicar hialuronidase sem avaliação/teste');
 // Vacina recente (já existia) + risco em preenchimento.
 const vaccineDate=textOf('vacina-data');
 if(yes(answer('vacina'))||vaccineDate){
  const when=fmtDay(vaccineDate)?' em '+fmtDay(vaccineDate):'';
  push('recent-vaccine','warn','Vacina recente'+when+' — o botox pode não pegar bem; preenchimento: risco de reação inflamatória tardia');
 }
 // Gestação / amamentação / plano de engravidar (+ finasterida).
 const pregnant=yes(answer('gestante'))||has('Gravidez');
 const breastfeeding=yes(answer('amamentando'))||has('Amamentando');
 const planning=yes(answer('planeja-engravidar'));
 const finasteride=yes(answer('finasterida'))||/finasterida|dutasterida/.test(meds);
 if(pregnant)push('pregnancy','warn','Gestante — adiar procedimentos eletivos (injetáveis, peeling, microagulhamento, PEIM, capilar com ativos)');
 if(breastfeeding)push('breastfeeding','warn','Amamentando — adiar injetáveis e capilar com ativos');
 if(finasteride&&(pregnant||planning))push('finasteride-pregnancy','contra','Finasterida/dutasterida — proibido na gestação e para quem planeja engravidar');
 else if(planning)push('planning-pregnancy','warn','Planeja engravidar — atenção a ativos capilares (finasterida/dutasterida)');
 // Toxina: neuromuscular (⛔) e aminoglicosídeo/relaxante.
 if(yes(answer('doenca-neuromuscular'))||/miastenia|lambert|esclerose lateral|\bela\b/.test(allText))push('neuromuscular','contra','Doença neuromuscular — toxina botulínica contraindicada');
 if(yes(answer('aminoglicosideo'))||/gentamicina|amicacina|tobramicina|estreptomicina|neomicina|relaxante muscular/.test(meds))push('aminoglycoside','warn','Aminoglicosídeo/relaxante muscular em uso — potencializa a toxina');
 // Alergias: anestésico e componente do produto.
 if(yes(answer('alergia-anestesico'))||has('Alergia a anestésico')||/lidoca[ií]na|anest[eé]sico/.test(textOf('alergias-medicamentos').toLowerCase()))push('anesthetic-allergy','warn','Alergia a anestésico — conferir a composição do produto antes de aplicar');
 if(textOf('alergia-componente'))push('component-allergy','contra','Alergia a componente de produto estético ('+textOf('alergia-componente')+') — não aplicar o produto relacionado');
 // Infecção ativa / herpes.
 if(yes(answer('infeccao-area'))||yes(answer('herpes-crise-hoje')))push('active-infection','warn','Infecção/inflamação ativa na área — adiar injetáveis, microagulhamento, peeling e capilar até resolver');
 if(yes(answer('herpes-crises'))||has('Herpes'))push('herpes-history','warn','Herpes labial recorrente — considerar profilaxia antiviral antes de lábio, microagulhamento ou peeling perioral');
 // Autoimune em atividade / imunossupressão / câncer em tratamento.
 if(yes(answer('autoimune-atividade'))||has('Doença autoimune'))push('autoimmune','warn','Doença autoimune — adiar/avaliar com médico antes de bioestimulador, preenchimento, skinbooster, microagulhamento ou capilar');
 if(yes(answer('cancer-tratamento')))push('immunosuppression','warn','Imunossupressão/quimio/câncer em tratamento — avaliar antes de injetável, microagulhamento ou peeling');
 // Anticoagulante / coagulação.
 const anticoagulantName=textOf('anticoagulante-qual');
 if(yes(answer('anticoagulante'))||has('Uso de anticoagulante')||/marevan|varfarina|xarelto|rivaroxabana|eliquis|apixabana|pradaxa|dabigatrana|clopidogrel|aas|aspirina/.test(meds))push('anticoagulant','warn','Anticoagulante/antiagregante em uso'+(anticoagulantName?' ('+anticoagulantName+')':'')+' — risco de hematoma; nunca suspender por conta');
 if(yes(answer('coagulacao')))push('coagulopathy','warn','Distúrbio de coagulação — avaliar antes de injetáveis, microagulhamento ou PEIM');
 // PMMA/silicone prévio (⛔ sobrepor).
 if(yes(answer('pmma-silicone')))push('permanent-filler','contra','Preenchedor permanente prévio'+(textOf('pmma-onde')?' em '+textOf('pmma-onde'):'')+' — não sobrepor preenchimento/bioestimulador na mesma área');
 // Dentário invasivo recente (<2 semanas).
 const dentalDays=daysSince(textOf('dentario-data'));
 if(yes(answer('dentario-recente'))&&(dentalDays===null||dentalDays<14))push('recent-dental','warn','Procedimento dentário invasivo recente'+(fmtDay(textOf('dentario-data'))?' em '+fmtDay(textOf('dentario-data')):'')+' — aguardar 2 semanas para preenchimento/bioestimulador (risco de nódulo tardio)');
 // Queloide.
 if(yes(answer('queloides')))push('keloid','warn','Tendência a queloide/cicatriz hipertrófica — cautela com bioestimulador, microagulhamento, peeling e capilar');
 // Roacutan em uso ou término <6 meses.
 const roacutanDays=daysSince(textOf('roacutan-parou'));
 if(yes(answer('roacutan'))||has('Uso de Roacutan (isotretinoína)')){
  if(roacutanDays===null||roacutanDays<180)push('isotretinoin','warn','Roacutan em uso ou término há menos de 6 meses'+(fmtDay(textOf('roacutan-parou'))?' (parou em '+fmtDay(textOf('roacutan-parou'))+')':'')+' — aguardar 6 meses para microagulhamento/peeling');
 }
 // Diabetes descompensado.
 if(yes(answer('diabetes-descompensado')))push('diabetes','warn','Diabetes descompensado — avaliar cicatrização e PEIM (glicose)');
 // PEIM: trombose (⛔) e varizes.
 if(yes(answer('trombose')))push('thrombosis','contra','Histórico de trombose/embolia/trombofilia — PEIM só com liberação vascular');
 if(yes(answer('varizes')))push('varicose','warn','Varizes calibrosas/insuficiência venosa — avaliação vascular antes do PEIM');
 // Lipo de papada: disfagia/tireoide.
 if(yes(answer('disfagia-tireoide')))push('dysphagia-thyroid','warn','Disfagia ou problema de tireoide — cautela na lipo enzimática de papada');
 // Cirurgia programada <6 meses.
 if(yes(answer('cirurgia-programada')))push('planned-surgery','warn','Cirurgia plástica facial programada em menos de 6 meses — evitar bioestimulador antes');
 // Pele bronzeada / melasma ativo.
 if(yes(answer('pele-bronzeada')))push('sunburn-melasma','warn','Pele bronzeada/queimadura recente ou melasma ativo — risco de mancha; adiar peeling/microagulhamento');
 return clinical;
}
function anamnesisAlertsFromResponses(responses=[]){
 const alerts={allergies:[],medications:[],conditions:[],incidents:[],clinical:clinicalAlertsFromResponses(responses)};
 for(const response of responses||[]){
  const text=String(response.answer??'').trim();
  if(!text||response.type==='yes-no'||/^(sim|não|nao|nenhum|nenhuma|nada)$/i.test(text))continue;
  const label=String(response.question||'').toLowerCase();
  if(/alerg/.test(label))alerts.allergies.push(...text.split(';').map(item=>item.trim()).filter(Boolean));
  else if(/medicamento|rem[eé]dio/.test(label))alerts.medications.push(...text.split(';').map(item=>item.trim()).filter(Boolean));
  else if(/intercorr/.test(label))alerts.incidents.push(...text.split(';').map(item=>item.trim()).filter(Boolean));
  else if(/condi[cç][aã]o|doen[cç]a|sa[uú]de/.test(label))alerts.conditions.push(...text.split(';').map(item=>item.trim()).filter(Boolean));
 }
 return alerts;
}

// §13 — orientações: enviado não é lido. Registra envio e leitura quando
// disponível; o envio nunca é simulado.
function validateOrientationDelivery(data){
 if(!own(data))fail('Confira o envio da orientação.');
 if(!['whatsapp','email','link','print'].includes(data.channel))fail('Escolha o canal de envio da orientação.');
 if(!day(data.sentOn))fail('Informe a data de envio da orientação.');
 if(data.readOn!==undefined&&data.readOn!==null&&!day(data.readOn))fail('Confira a data de leitura da orientação.');
 if(data.readOn&&data.readOn<data.sentOn)fail('A leitura não pode ser anterior ao envio.');
 return {channel:data.channel,sentOn:data.sentOn,readOn:data.readOn||null,by:data.by||'',note:data.note||''};
}

// §14 — autorização de uso de imagem. Cada finalidade é independente; a
// recusa de divulgação nunca impede o atendimento.
function validateImageAuthorization(data){
 if(!own(data))fail('Confira a autorização de uso de imagem.');
 if(!own(data.purposes))fail('Informe as finalidades da autorização de imagem.');
 const purposes={};
 for(const [id] of IMAGE_PURPOSES){
  const state=data.purposes[id];
  if(state!==undefined&&!IMAGE_AUTHORIZATION_STATES.includes(state))fail('Confira cada finalidade da autorização de imagem.');
  purposes[id]=state||'pending';
 }
 // Clínico é obrigatório: nunca fica pendente/recusado, venha o que vier.
 purposes.clinical='granted';
 if(data.signedOn!==undefined&&data.signedOn!==null&&!day(data.signedOn))fail('Confira a data da assinatura da autorização de imagem.');
 if(data.expiresOn!==undefined&&data.expiresOn!==null&&!day(data.expiresOn))fail('Confira a validade da autorização de imagem.');
 if(data.signedOn&&data.expiresOn&&data.expiresOn<data.signedOn)fail('A validade da autorização de imagem deve alcançar a data da assinatura.');
 if(data.revokedOn!==undefined&&data.revokedOn!==null&&!day(data.revokedOn))fail('Confira a data da revogação.');
 optionalText(data,['notes','revokedReason'],2000);
 if(data.documentId!==undefined&&data.documentId!==null&&!uuid(data.documentId))fail('Confira o documento da autorização de imagem.');
 if(data.status!==undefined&&data.status!==null&&!['draft','pending','active','refused','expired','revoked'].includes(data.status))fail('Confira a situação da autorização de imagem.');
 if(data.signedBy!==undefined&&data.signedBy!==null&&!required(data.signedBy,240))fail('Confira quem assinou a autorização de imagem.');
 if(data.audit!==undefined&&!Array.isArray(data.audit))fail('Confira a auditoria da autorização de imagem.');
 return {purposes,version:data.version||1,...(data.term?{term:String(data.term)}:{}),signedOn:data.signedOn||null,expiresOn:data.expiresOn||null,documentId:data.documentId||null,revokedOn:data.revokedOn||null,revokedReason:data.revokedReason||'',notes:data.notes||'',status:data.status||'pending',signedBy:data.signedBy||'',audit:data.audit||[]};
}


// Termo de uso de imagem como DOCUMENTO (Geane, 14/12/2026): a autorização
// não é só uma caixinha no registro — nasce do modelo, com os destinos
// assinalados no próprio texto (destino não assinalado = não autorizado),
// prazo assinalado e assinatura da paciente. O registro de finalidades
// (image-authorization) continua existindo para leitura rápida, vinculado
// ao documento por documentId; o status da ficha deriva do documento
// assinado, e a revogação vale só para usos futuros.
const IMAGE_TERM_OPTIONS=[['1','1 (um) ano'],['2','2 (dois) anos'],['5','5 (cinco) anos'],['until-revoked','até revogação']];
const imageTermLabel=term=>IMAGE_TERM_OPTIONS.find(([id])=>id===String(term))?.[1]||'até revogação';
function addYears(value,years){
 if(!day(value)||!Number.isInteger(years)||years<1)return null;
 const [year,month,date]=value.split('-').map(Number);
 const lastDay=new Date(Date.UTC(year+years,month,0)).getUTCDate();
 return String(year+years)+'-'+String(month).padStart(2,'0')+'-'+String(Math.min(date,lastDay)).padStart(2,'0');
}
const imageTermExpiresOn=(signedOn,term)=>['1','2','5'].includes(String(term))?addYears(signedOn,Number(term)):null;
function markImageTermBody(body,purposes={},term='until-revoked'){
 const normalized={...purposes,clinical:'granted'};
 let marked=String(body||'');
 // Redações antigas (assinalar destino) viram a regra nova, inclusive em
 // modelo já editado/salvo.
 marked=marked
  .replace('somente nas finalidades e destinos assinalados abaixo. Destino não assinalado não está autorizado.','com o registro e acompanhamento clínico obrigatório abaixo e, para divulgação, somente nos destinos em que eu responder Sim. Destino respondido Não não está autorizado.')
  .replace('Finalidades e destinos autorizados\nAssinale somente o que autorizar:','Uso clínico obrigatório e perguntas de divulgação\nO uso para acompanhamento clínico é obrigatório. Para cada destino de divulgação, responda Sim ou Não:')
  .replace('autorizo somente os usos assinalados acima','autorizo o uso clínico obrigatório e somente os usos de divulgação em que respondi Sim acima');
 const seen=new Set();
 marked=marked.split('\n').map(line=>{
  const text=line.trim();
  // Linha do clínico: caixa antiga, pergunta antiga ou já obrigatória.
  if(text.includes('Registro e acompanhamento clínico')&&(text.startsWith('( )')||text.startsWith('(X)')||text.startsWith('Registro e acompanhamento')||text.startsWith('Você autoriza'))){
   if(seen.has('clinical'))return line;
   seen.add('clinical');return IMAGE_CLINICAL_MANDATORY;
  }
  // Destino opcional: caixa antiga "( ) Rótulo — ..." ou pergunta já no
  // formato novo "Você autoriza ...? ( ) Sim ( ) Não" (reassinalar ao
  // assinar pelo link desfaz o X anterior).
  const purpose=IMAGE_PURPOSES.find(([id,label])=>id!=='clinical'&&((text.startsWith('( )')||text.startsWith('(X)'))&&text.slice(3).trim().startsWith(label)||text.startsWith('Você autoriza')&&text.toLowerCase().includes(label.toLowerCase())));
  if(!purpose||seen.has(purpose[0]))return line;
  seen.add(purpose[0]);
  const state=normalized[purpose[0]];
  return `${imagePurposeQuestion(purpose[0])} (${state==='granted'?'X':' '}) Sim (${state==='refused'?'X':' '}) Não`;
 }).join('\n');
 const prazoRe=/\([ X]\) 1 \(um\) ano; \([ X]\) 2 \(dois\) anos; \([ X]\) 5 \(cinco\) anos; \([ X]\) até revogação/;
 if(prazoRe.test(marked)){
  marked=marked.replace(prazoRe,IMAGE_TERM_OPTIONS.map(([id,label])=>`(${String(term)===id?'X':' '}) ${label}`).join('; '));
 }else if(!marked.includes('Prazo assinalado neste termo:')){
  marked+=`\n\nPrazo assinalado neste termo: ${imageTermLabel(term)}, contado da assinatura, para os usos de divulgação respondidos Sim. A revogação vale para usos futuros de divulgação; os registros clínicos já feitos permanecem no prontuário.`;
 }
 if(seen.size<IMAGE_PURPOSES.length){
  // Modelo editado sem as linhas padrão: entra explícito no corpo, para o
  // documento nunca ficar ambíguo — clínico obrigatório + perguntas.
  const missing=IMAGE_PURPOSES.filter(([id])=>!seen.has(id));
  marked+=`\n\nUso clínico obrigatório e perguntas de divulgação\n${missing.map(([id])=>id==='clinical'?IMAGE_CLINICAL_MANDATORY:`${imagePurposeQuestion(id)} (${normalized[id]==='granted'?'X':' '}) Sim (${normalized[id]==='refused'?'X':' '}) Não`).join('\n')}\nDestino de divulgação respondido Não não está autorizado, e responder Não não impede o atendimento.`;
 }
 return marked;
}
function buildImageAuthorizationDocument({patient={},clinic={},template=null,purposes={},term='until-revoked',today=null,notes=''}={}){
 const normalized=validateImageAuthorization({purposes}).purposes;
 const chosenTerm=IMAGE_TERM_OPTIONS.some(([id])=>id===String(term))?String(term):'until-revoked';
 const context={
  patient:{name:patient.name||'',cpf:patient.cpf||'',document:patient.document||'',birthDate:patient.birthDate||'',phone:patient.phone||'',email:patient.email||'',address:patient.address||'',legalGuardian:patient.legalGuardian||''},
  clinic:{clinicName:clinic.name||clinic.clinicName||'Clínica Geane',clinicTradeName:clinic.tradeName||clinic.clinicTradeName||'EstetikHub',clinicCnpj:clinic.cnpj||clinic.clinicCnpj||'',clinicAddress:clinic.address||clinic.clinicAddress||'',clinicPhone:clinic.phone||clinic.clinicPhone||'',clinicEmail:clinic.email||clinic.clinicEmail||'',professionalName:clinic.professionalName||'Dra. Geane Lelis',professionalRegistration:clinic.professionalRegistration||''},
 };
 const rendered=template?renderDocumentBody(template,context):{body:'Termo de uso de imagem',missing:[]};
 const granted=IMAGE_PURPOSES.filter(([id])=>normalized[id]==='granted').map(([,label])=>label);
 return {
  category:'image-authorization',title:'Termo de uso de imagem',
  templateId:template?.id||null,templateVersion:template?.version||null,
  status:'awaiting-signature',
  body:markImageTermBody(rendered.body,normalized,chosenTerm),
  fields:{imagePurposes:granted.join('; ')||'Nenhum destino autorizado',imageTerm:imageTermLabel(chosenTerm)},
  missingFields:rendered.missing||[],
  imageAuthorization:{purposes:normalized,term:chosenTerm,termLabel:imageTermLabel(chosenTerm),expiresOn:null},
  clauses:(template?.clauses||[]).map(clause=>({title:clause.title,text:clause.text,included:!clause.optional})),
  signatories:[{role:'patient',name:patient.name||'',document:patient.cpf||patient.document||'',status:'pending'},{role:'professional',name:context.clinic.professionalName,document:context.clinic.professionalRegistration,status:'pending'}],
  signatures:[],modality:null,verificationCode:null,hash:null,
  versionHistory:[],notes:notes||'',
  audit:[{on:today||null,by:'Sistema',action:'gerado',note:'Termo de uso de imagem gerado: acompanhamento clínico obrigatório e divulgação como pergunta de Sim ou Não por destino.'}],
 };
}
// Status da autorização na ficha, derivado do documento (não só do
// registro): assinado vale com destinos e validade; aguardando assinatura
// não autoriza nada ainda; revogado/vencido aparecem como tal.
function imageAuthorizationStatus({authorizations=[],documents=[],today=null}={}){
 const auth=(authorizations||[]).filter(row=>!row.archived).sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')))[0]||null;
 const docs=(documents||[]).filter(row=>!row.archived&&(row.data?.category||row.category)==='image-authorization'&&!['cancelled','superseded','archived'].includes(row.data?.status||row.status))
  .sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));
 const linked=auth?.data?.documentId?docs.find(row=>row.id===auth.data.documentId):null;
 const signed=docs.find(row=>(row.data?.status||row.status)==='signed')||null;
 const pending=docs.find(row=>['awaiting-signature','partially-signed','awaiting-review','draft','filled','reviewed'].includes(row.data?.status||row.status))||null;
 const doc=linked||signed||pending||docs[0]||null;
 const docData=doc?.data||doc||null;
 const meta=docData?.imageAuthorization||{};
 const signedOn=docData&&docData.status==='signed'?(documentSignedOn(docData)||auth?.data?.signedOn||null):null;
 const term=meta.term||auth?.data?.term||null;
 const expiresOn=signedOn?imageTermExpiresOn(signedOn,term):(auth?.data?.expiresOn||null);
 const purposes=meta.purposes&&Object.keys(meta.purposes).length?validateImageAuthorization({purposes:meta.purposes}).purposes:(auth?.data?.purposes||{});
 const granted=IMAGE_PURPOSES.filter(([id])=>purposes[id]==='granted').map(([id,label])=>({id,label}));
 const refused=IMAGE_PURPOSES.filter(([id])=>purposes[id]==='refused').map(([id,label])=>({id,label}));
 let state='none';
 if(auth?.data?.revokedOn||auth?.data?.status==='revoked')state='revoked';
 else if(signedOn&&expiresOn&&today&&expiresOn<today)state='expired';
 else if(signedOn)state=granted.length?'active':'refused';
 else if(pending)state='pending-signature';
 else if(auth)state='registered-unsigned';
 return {state,auth,document:doc,documentId:doc?.id||auth?.data?.documentId||null,documentStatus:docData?.status||null,purposes,granted,refused,signedOn,expiresOn,term,termLabel:term?imageTermLabel(term):null,revokedOn:auth?.data?.revokedOn||null,revokedReason:auth?.data?.revokedReason||'',notes:auth?.data?.notes||''};
}

// Documento emitido (§3, §6–10, §19–21, §23, §25): o corpo é o instantâneo
// congelado do modelo preenchido; alterar o modelo não o altera. Um
// documento assinado só muda por nova versão ou aditivo.
function validatePatientDocument(data){
 if(!own(data))fail('Confira os dados do documento.');
 const d=plain(data);
 if(!required(d.title,240)||!DOCUMENT_CATEGORY_IDS.includes(d.category))fail('Informe o título e a categoria do documento.');
 if(!DOCUMENT_STATUS_IDS.includes(d.status||'draft'))fail('Escolha uma situação válida para o documento.');
 if(d.templateId!==undefined&&d.templateId!==null&&!required(d.templateId,100))fail('Confira o modelo do documento.');
 if(d.templateVersion!==undefined&&d.templateVersion!==null&&(!Number.isInteger(d.templateVersion)||d.templateVersion<1))fail('Confira a versão do modelo.');
 if(d.contractId!==undefined&&d.contractId!==null&&!uuid(d.contractId))fail('Confira o vínculo da contratação.');
 if(d.contractIds!==undefined&&(!Array.isArray(d.contractIds)||d.contractIds.length>50||d.contractIds.some(id=>!uuid(id))))fail('Confira os vínculos das contratações do contrato.');
 if(d.contractedOn!==undefined&&d.contractedOn!==null&&!day(d.contractedOn))fail('Confira a data da contratação.');
 if(d.previewApprovedOn!==undefined&&d.previewApprovedOn!==null&&!day(d.previewApprovedOn))fail('Confira a data de aprovação da prévia.');
 if(d.contractVersion!==undefined&&d.contractVersion!==null&&(!Number.isInteger(d.contractVersion)||d.contractVersion<1||d.contractVersion>999))fail('Confira a versão do contrato.');
 if(d.documentVersion!==undefined&&d.documentVersion!==null&&(!Number.isInteger(d.documentVersion)||d.documentVersion<1||d.documentVersion>999))fail('Confira a versão do documento.');
 if(d.manualFieldsDocument!==undefined&&typeof d.manualFieldsDocument!=='boolean')fail('Confira os campos manuais do documento.');
 if(d.manualFields!==undefined){
  if(!Array.isArray(d.manualFields)||d.manualFields.length>60)fail('Confira os campos manuais do documento.');
  for(const field of d.manualFields){
   if(!own(field)||!required(field.key,100)||!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(field.key)||!required(field.label,240)||!['manual','automatico'].includes(field.source))fail('Confira os campos manuais do documento.');
   if(field.occurrences!==undefined&&(!Array.isArray(field.occurrences)||field.occurrences.length>20||field.occurrences.some(occurrence=>!own(occurrence)||!string(occurrence.prefix||'',500)||!string(occurrence.suffix||'',500)||(occurrence.before!==undefined&&!string(occurrence.before,500))||!['body','clause'].includes(occurrence.where||'body')||(occurrence.clauseIndex!==undefined&&(!Number.isInteger(occurrence.clauseIndex)||occurrence.clauseIndex<0||occurrence.clauseIndex>100)))))fail('Confira os campos manuais do documento.');
  }
 }
 if(d.supersedesDocumentId!==undefined&&d.supersedesDocumentId!==null&&!uuid(d.supersedesDocumentId))fail('Confira o vínculo da versão anterior do contrato.');
 if(d.supersededByDocumentId!==undefined&&d.supersededByDocumentId!==null&&!uuid(d.supersededByDocumentId))fail('Confira o vínculo da nova versão do contrato.');
 if(d.procedureIds!==undefined&&(!Array.isArray(d.procedureIds)||d.procedureIds.some(id=>!uuid(id))))fail('Confira os procedimentos vinculados.');
 if(d.procedureKeys!==undefined&&(!Array.isArray(d.procedureKeys)||d.procedureKeys.length>20||d.procedureKeys.some(key=>typeof key!=='string'||!key.trim()||key.length>60)))fail('Confira os procedimentos deste termo de consentimento.');
 if(d.appointmentId!==undefined&&d.appointmentId!==null&&!uuid(d.appointmentId))fail('Confira o agendamento vinculado.');
 if(d.ledgerId!==undefined&&d.ledgerId!==null&&!uuid(d.ledgerId))fail('Confira o parcelamento vinculado.');
 if(d.executionDeadline!==undefined&&d.executionDeadline!==null&&!day(d.executionDeadline))fail('Confira a validade das sessões.');
 if(d.body!==undefined&&!string(d.body,200000))fail('Confira o texto do documento.');
 if(d.fields!==undefined&&!own(d.fields))fail('Confira os campos do documento.');
 if(d.clauses!==undefined){
  if(!Array.isArray(d.clauses)||d.clauses.length>100)fail('Confira as cláusulas do documento.');
  for(const clause of d.clauses)if(!own(clause)||!required(clause.title,240)||!required(clause.text,20000)||typeof clause.included!=='boolean')fail('Confira as cláusulas do documento.');
 }
 if(d.signatories!==undefined){
  if(!Array.isArray(d.signatories)||!d.signatories.length||d.signatories.length>10)fail('Informe ao menos um signatário.');
  for(const signatory of d.signatories){
   if(!own(signatory)||!SIGNATORY_ROLES.some(([role])=>role===signatory.role)||!required(signatory.name,240))fail('Confira os signatários do documento.');
   if(signatory.status&&!['pending','signed','refused'].includes(signatory.status))fail('Confira a situação de cada signatário.');
  }
 }
 if(d.signatures!==undefined){
  if(!Array.isArray(d.signatures)||d.signatures.length>10)fail('Confira as assinaturas do documento.');
  for(const signature of d.signatures){
   if(!own(signature)||!required(signature.name,240)||!required(signature.hash,64)||!SIGNATURE_MODALITIES.some(([id])=>id===signature.modality))fail('Confira as evidências de assinatura.');
   if(!day(signature.signedOn))fail('Confira a data da assinatura.');
   if(signature.selfieData!==undefined&&(typeof signature.selfieData!=='string'||signature.selfieData.length<2000||signature.selfieData.length>900000||!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(signature.selfieData)))fail('Confira a selfie registrada na assinatura.');
   if(signature.selfieHash!==undefined&&!/^[a-f0-9]{64}$/.test(signature.selfieHash))fail('Confira o hash da selfie da assinatura.');
  }
 }
 if(d.modality!==undefined&&d.modality!==null&&!SIGNATURE_MODALITIES.some(([id])=>id===d.modality))fail('Confira a modalidade de assinatura.');
 if(d.verificationCode!==undefined&&d.verificationCode!==null&&!required(d.verificationCode,40))fail('Confira o código de verificação.');
 if(d.hash!==undefined&&d.hash!==null&&!/^[a-f0-9]{64}$/.test(d.hash))fail('Confira o hash de integridade do documento.');
 if(d.status==='signed'&&!(d.signatures||[]).length)fail('Um documento assinado precisa de ao menos uma assinatura registrada.');
 if(d.responses!==undefined){
  if(!Array.isArray(d.responses)||d.responses.length>200)fail('Confira as respostas da anamnese.');
  for(const response of d.responses)if(!own(response)||!required(response.questionId,100)||!required(response.question,1000))fail('Confira as respostas da anamnese.');
 }
 if(d.alerts!==undefined&&!own(d.alerts))fail('Confira os alertas da anamnese.');
 if(d.deliveries!==undefined){
  if(!Array.isArray(d.deliveries)||d.deliveries.length>100)fail('Confira os envios da orientação.');
  for(const delivery of d.deliveries)validateOrientationDelivery(delivery);
 }
 if(d.remoteLink!==undefined&&d.remoteLink!==null){
  const link=d.remoteLink;
  if(!own(link)||!required(link.token,100)||!required(link.code,20)||!day(link.expiresOn)||!['whatsapp','email','link'].includes(link.channel)||!['active','used','expired','cancelled'].includes(link.status))fail('Confira o link de assinatura remota.');
 }
 if(d.imageAuthorization!==undefined&&d.imageAuthorization!==null){
  if(!own(d.imageAuthorization))fail('Confira os destinos do termo de uso de imagem.');
  validateImageAuthorization({purposes:d.imageAuthorization.purposes||{}});
  if(d.imageAuthorization.term!==undefined&&!IMAGE_TERM_OPTIONS.some(([id])=>id===String(d.imageAuthorization.term)))fail('Confira o prazo do termo de uso de imagem.');
  if(d.imageAuthorization.expiresOn!==undefined&&d.imageAuthorization.expiresOn!==null&&!day(d.imageAuthorization.expiresOn))fail('Confira a validade do termo de uso de imagem.');
 }
 optionalText(d,['notes','partialMotive','professionalNotes'],8000);
 if(d.partial!==undefined&&!own(d.partial))fail('Confira a cláusula de contratação parcial.');
 if(d.versionHistory!==undefined&&!Array.isArray(d.versionHistory))fail('Confira o histórico de versões do documento.');
 if(d.audit!==undefined&&!Array.isArray(d.audit))fail('Confira a auditoria do documento.');
 if(d.reviewedBy!==undefined&&d.reviewedBy!==null&&!required(d.reviewedBy,240))fail('Confira quem revisou o documento.');
 if(d.reviewedOn!==undefined&&d.reviewedOn!==null&&!day(d.reviewedOn))fail('Confira a data da revisão.');
 if(d.sentOn!==undefined&&d.sentOn!==null&&!day(d.sentOn))fail('Confira a data do envio da orientação.');
 if(d.sentChannel!==undefined&&d.sentChannel!==null&&!['whatsapp','email','link','print'].includes(d.sentChannel))fail('Confira o canal de envio da orientação.');
 if(d.readOn!==undefined&&d.readOn!==null&&!day(d.readOn))fail('Confira a data da leitura da orientação.');
 return {
  title:d.title.trim(),category:d.category,status:d.status||'draft',
  ...(d.templateId?{templateId:d.templateId}:{}),...(d.templateVersion?{templateVersion:d.templateVersion}:{}),
  ...(d.contractId?{contractId:d.contractId}:{}),...(d.contractIds?.length?{contractIds:[...new Set(d.contractIds)]}:{}),...(d.contractedOn?{contractedOn:d.contractedOn}:{}),...(d.previewApprovedOn?{previewApprovedOn:d.previewApprovedOn}:{}),...(d.previewApprovedBy?{previewApprovedBy:String(d.previewApprovedBy).trim()}:{}),
  ...(d.procedureIds?{procedureIds:d.procedureIds}:{}),
  ...(d.procedureKeys?.length?{procedureKeys:[...new Set(d.procedureKeys.map(key=>key.trim()))]}:{}),
  ...(d.appointmentId?{appointmentId:d.appointmentId}:{}),
  ...(d.ledgerId?{ledgerId:d.ledgerId}:{}),
  ...(d.executionDeadline?{executionDeadline:d.executionDeadline}:{}),
  body:d.body||'',fields:d.fields||{},
  clauses:(d.clauses||[]).map(clause=>({title:clause.title.trim(),text:clause.text,included:clause.included})),
  signatories:(d.signatories||[{role:'patient',name:'',status:'pending'}]).map(signatory=>({role:signatory.role,name:signatory.name.trim(),document:signatory.document||'',status:signatory.status||'pending',...(signatory.contact?{contact:signatory.contact}:{})})),
  signatures:(d.signatures||[]).map(signature=>({...signature})),
  modality:d.modality||null,verificationCode:d.verificationCode||null,hash:d.hash||null,
  ...(d.responses?{responses:d.responses}:{}),
  ...(d.alerts?{alerts:d.alerts}:{}),
  ...(d.deliveries?{deliveries:d.deliveries.map(delivery=>validateOrientationDelivery(delivery))}:{}),
  ...(d.remoteLink?{remoteLink:{...d.remoteLink}}:{}),
  ...(d.partial?{partial:{isPartial:!!d.partial.isPartial,notContracted:d.partial.notContracted||[],clause:d.partial.clause||null,motive:d.partial.motive||null}}:{}),
  ...(d.imageAuthorization?{imageAuthorization:{purposes:validateImageAuthorization({purposes:d.imageAuthorization.purposes||{}}).purposes,term:String(d.imageAuthorization.term||'until-revoked'),termLabel:imageTermLabel(d.imageAuthorization.term),expiresOn:d.imageAuthorization.expiresOn||null}}:{}),
  ...(d.originalDocumentId?{originalDocumentId:d.originalDocumentId}:{}),
  ...(d.contractVersion?{contractVersion:d.contractVersion}:{}),
  ...(d.documentVersion?{documentVersion:d.documentVersion}:{}),
  ...(d.manualFieldsDocument?{manualFieldsDocument:true}:{}),
  ...(d.manualFields?.length?{manualFields:d.manualFields.map(field=>({key:field.key,label:field.label.trim(),source:field.source,occurrences:(field.occurrences||[]).map(occurrence=>({prefix:occurrence.prefix||'',suffix:occurrence.suffix||'',...(occurrence.before?{before:occurrence.before}:{}),...(occurrence.blankLine?{blankLine:true}:{}),where:occurrence.where||'body',...(occurrence.clauseIndex!==undefined?{clauseIndex:occurrence.clauseIndex}:{})}))}))}:{}),
  ...(d.supersedesDocumentId?{supersedesDocumentId:d.supersedesDocumentId}:{}),
  ...(d.supersededByDocumentId?{supersededByDocumentId:d.supersededByDocumentId}:{}),
  ...(d.changes?{changes:d.changes}:{}),
  ...(d.missingFields?{missingFields:d.missingFields}:{}),
  ...(d.reviewedBy?{reviewedBy:d.reviewedBy.trim()}:{}),
  ...(d.reviewedOn?{reviewedOn:d.reviewedOn}:{}),
  ...(d.professionalNotes?{professionalNotes:d.professionalNotes}:{}),
  ...(d.sentOn?{sentOn:d.sentOn}:{}),
  ...(d.sentChannel?{sentChannel:d.sentChannel}:{}),
  ...(d.readOn?{readOn:d.readOn}:{}),
  versionHistory:d.versionHistory||[],audit:d.audit||[],notes:d.notes||'',
 };
}

// EstetikSign §18 — sessão única de preenchimento e assinatura: vários
// documentos numa só sessão, cada um com situação, aceite e evidências
// próprios. A autorização publicitária continua independente.
function validateSignatureSession(data){
 if(!own(data))fail('Confira a sessão de assinatura.');
 const d=plain(data);
 if(!required(d.title,240)||!['presential','remote'].includes(d.mode))fail('Informe o título e a modalidade da sessão.');
 if(!Array.isArray(d.documentIds)||!d.documentIds.length||d.documentIds.length>20||d.documentIds.some(id=>!uuid(id)))fail('Escolha os documentos desta sessão.');
 if(!own(d.signatory)||!required(d.signatory.name,240))fail('Informe quem vai assinar nesta sessão.');
 if(d.status!==undefined&&!['open','completed','cancelled','expired'].includes(d.status))fail('Confira a situação da sessão de assinatura.');
 if(d.professional!==undefined&&d.professional!==null&&!own(d.professional))fail('Confira o profissional da sessão.');
 if(d.remoteLink!==undefined&&d.remoteLink!==null){
  const link=d.remoteLink;
  if(!own(link)||!required(link.token,100)||!required(link.code,20)||!day(link.expiresOn)||!['whatsapp','email','link'].includes(link.channel)||!['active','used','expired','cancelled'].includes(link.status))fail('Confira o link de assinatura remota.');
 }
 if(d.events!==undefined&&!Array.isArray(d.events))fail('Confira o histórico da sessão de assinatura.');
 optionalText(d,['notes'],4000);
 return {
  title:d.title.trim(),mode:d.mode,status:d.status||'open',
  // Ciclo fácil (Geane, 14/12/2026): a sessão remota enviada no WhatsApp
  // guarda a finalidade — preencher a anamnese ou assinar os documentos
  // da contratação — para a página pública abrir o fluxo certo.
  purpose:['anamnesis','documents'].includes(d.purpose)?d.purpose:'documents',
  documentIds:d.documentIds,
  signatory:{name:d.signatory.name.trim(),document:d.signatory.document||'',role:d.signatory.role||'patient',...(d.signatory.contact?{contact:d.signatory.contact}:{})},
  professional:d.professional||null,
  ...(d.remoteLink?{remoteLink:{...d.remoteLink}}:{}),
  events:d.events||[],completedOn:d.completedOn||null,notes:d.notes||'',
 };
}

// EstetikSign §5–7 — integridade: o hash é calculado sobre o corpo
// congelado + modelo + signatários, e o código de verificação deriva dele.
// O hash sozinho, num banco editável, não é prova: a verificação confere
// também a versão apresentada e a cronologia de eventos.
function consumeRemoteLink(document,{token,code,today}={}){
 const doc=validatePatientDocument(document);
 const link=doc.remoteLink;
 if(!link)fail('Este documento não tem link de assinatura remota.');
 if(link.status==='cancelled')fail('O link de assinatura remota foi cancelado.');
 if(link.status==='used')fail('O código de uso único já foi utilizado.');
 if(link.status==='expired'||link.expiresOn<today)fail('O link de assinatura remota expirou. Envie um novo link.');
 if(link.token!==token||link.code!==String(code))fail('Código de uso único inválido. Confira o código enviado ao contato validado.');
 return {...doc,remoteLink:{...link,status:'used'}};
}
function remoteLinkExpired(document,today){
 const link=document?.remoteLink;
 return Boolean(link&&link.status==='active'&&link.expiresOn<today);
}

// §19 — assinatura física: PDF gerado, impresso, assinado no papel,
// digitalizado e anexado, com data e responsável pela conferência. Nunca
// atribui evidências eletrônicas a quem não passou pelo processo.
// Regra da Geane (13/12/2026): pedir nova assinatura é assunto da ficha
// aberta e do registro da sessão, nunca alerta/pendência global. Por isso
// o escopo padrão é 'global' e exclui anamnese/termo/contrato/autorização
// e link de assinatura; a ficha pede explicitamente scope:'chart'.
const SIGNATURE_PENDING_KINDS=['anamnesis','consent','contract','image-authorization','remote-link'];
function documentPendingItems({documents=[],historicalDocuments=[],authorizations=[],anamnesis=null,contracts=[],plans=[],appointments=[],today,scope='global'}={}){
 const items=[];
 const docs=(documents||[]).filter(row=>!row.archived);
 const active=docs.filter(row=>!['cancelled','superseded','archived'].includes(row.data?.status));
 const byCategory=new Map();
 for(const row of active)byCategory.set(row.data.category,(byCategory.get(row.data.category)||[]).concat(row));
 const contractedKeys=new Set();
 for(const contract of contracts||[])for(const item of contract.items||[]){const key=item.procedureKey&&item.procedureKey!=='other'?item.procedureKey:(item.name||item.procedureKey);if(key)contractedKeys.add(normalizeProcedureKey(key));}
 for(const plan of plans||[])for(const item of plan.items||[]){const key=item.procedureKey&&item.procedureKey!=='other'?item.procedureKey:(item.name||item.procedureKey);if(key)contractedKeys.add(normalizeProcedureKey(key));}
 const cycle=annualDocumentCycle({documents:docs,historicalDocuments,procedureKeys:[...contractedKeys],today});
 const signedConsent=new Set(cycle.consents.filter(row=>['current','expiring'].includes(row.state)).map(row=>row.procedureKey));
 // Anamnese: ciclo anual — ausente, sem assinatura, vencendo ou vencida.
 if(!anamnesis)items.push({kind:'anamnesis',label:'Anamnese ainda não preenchida',detail:'Preencha e assine antes da próxima avaliação. A anamnese vale por 1 ano.',action:'anamnesis'});
 else if(anamnesis.data?.status==='awaiting-fill')items.push({kind:'anamnesis',label:'Anamnese aguardando preenchimento',detail:'O link ou o preenchimento presencial ainda não foi concluído.',action:'anamnesis'});
 else if(anamnesis.data?.status==='needs-update')items.push({kind:'anamnesis',label:'Anamnese necessita atualização',detail:'As informações mudaram desde o último preenchimento.',action:'anamnesis'});
 else if(cycle.anamnesis.state==='expired')items.push({kind:'anamnesis',label:'Anamnese vencida — renovar',detail:`Assinada em ${fmtDay(cycle.anamnesis.signedOn)}, válida até ${fmtDay(cycle.anamnesis.expiresOn)}. Atualize e assine uma nova.`,action:'anamnesis'});
 else if(cycle.anamnesis.state==='expiring')items.push({kind:'anamnesis',label:'Anamnese vencendo — renovar',detail:`Assinada em ${fmtDay(cycle.anamnesis.signedOn)}, válida até ${fmtDay(cycle.anamnesis.expiresOn)}.`,action:'anamnesis'});
 else if(cycle.anamnesis.state==='unsigned')items.push({kind:'anamnesis',label:'Anamnese aguardando assinatura',detail:'A anamnese do ciclo anual precisa ser assinada pela paciente.',action:'anamnesis',documentId:anamnesis.id});
 // Contrato sem assinatura.
 for(const row of byCategory.get('contract')||[]){
  if(['awaiting-signature','partially-signed','awaiting-review'].includes(row.data.status))items.push({kind:'contract',label:`Contrato sem assinatura — ${row.data.title}`,detail:'Revise e solicite a assinatura antes do próximo procedimento.',documentId:row.id,action:'sign'});
 }
 // Termos de consentimento: procedimento novo, termo vencido ou
 // vencendo em até 30 dias pede termo novo para assinar.
 for(const row of cycle.consents){
  if(row.state==='expired')items.push({kind:'consent',label:`Termo vencido — renovar (${procedureLabel(row.procedureKey)})`,detail:`Assinado em ${fmtDay(row.signedOn)}, válido até ${fmtDay(row.expiresOn)}. Gere e assine um termo novo.`,action:'consent'});
  else if(row.state==='expiring')items.push({kind:'consent',label:`Termo vencendo — renovar (${procedureLabel(row.procedureKey)})`,detail:`Assinado em ${fmtDay(row.signedOn)}, válido até ${fmtDay(row.expiresOn)}.`,action:'consent'});
  else if(row.awaitingDocumentId)items.push({kind:'consent',label:`Termo aguardando assinatura — ${procedureLabel(row.procedureKey)}`,detail:'O termo novo já foi gerado. Colha a assinatura da paciente antes do procedimento.',action:'consent',documentId:row.awaitingDocumentId});
  else if(!signedConsent.has(row.procedureKey))items.push({kind:'consent',label:`Termo de consentimento pendente — ${procedureLabel(row.procedureKey)}`,detail:'Procedimento sem termo vigente assinado. Gere o termo e colha a assinatura.',action:'consent'});
 }
 // Termo de uso de imagem é documento assinável (Geane, 14/12/2026):
 // registro de caixinhas sem termo assinado continua pendente na ficha.
 // A divulgação é opcional — assinar recusando também encerra a pendência.
 const imageStatus=imageAuthorizationStatus({authorizations,documents:docs,today});
 if(imageStatus.state==='none')items.push({kind:'image-authorization',label:'Termo de uso de imagem não gerado',detail:'Gere o termo e colha a assinatura da paciente: acompanhamento clínico é obrigatório e divulgação ela responde Sim ou Não por destino.',action:'authorizations'});
 else if(imageStatus.state==='registered-unsigned')items.push({kind:'image-authorization',label:'Termo de uso de imagem sem assinatura',detail:'As finalidades estão registradas, mas falta o documento assinado. Gere o termo e colha a assinatura.',action:'authorizations'});
 else if(imageStatus.state==='pending-signature')items.push({kind:'image-authorization',label:'Termo de uso de imagem aguardando assinatura',detail:'O termo já foi gerado. Colha a assinatura da paciente, com Sim ou Não em cada destino de divulgação.',action:'authorizations',documentId:imageStatus.documentId});
 else if(imageStatus.state==='expired')items.push({kind:'image-authorization',label:'Termo de uso de imagem vencido — renovar',detail:`Assinado em ${fmtDay(imageStatus.signedOn)}, válido até ${fmtDay(imageStatus.expiresOn)}. Novos usos dependem de nova autorização.`,action:'authorizations'});
 // Orientações do próximo atendimento ainda não enviadas.
 const next=(appointments||[]).filter(row=>['scheduled','confirmed'].includes(row.data?.status)).sort((a,b)=>String(a.data.scheduledOn).localeCompare(String(b.data.scheduledOn)))[0];
 if(next){
  const sent=(byCategory.get('pre-guidance')||[]).some(row=>row.data.appointmentId===next.id&&(row.data.status==='sent'||row.data.status==='read-confirmed'));
  if(!sent)items.push({kind:'guidance',label:`Orientações pré-procedimento não enviadas — ${next.data.title}`,detail:'Envie antes do atendimento e registre a leitura quando disponível.',appointmentId:next.id,action:'guidance'});
 }
 // Documentos que precisam de atualização (divergência com a contratação).
 for(const row of active)if(row.data.status==='needs-update')items.push({kind:'document',label:`Documento necessita atualização — ${row.data.title}`,detail:'Os valores ou condições mudaram desde a emissão.',documentId:row.id,action:'review'});
 // Links remotos expirados.
 for(const row of active)if(row.data.remoteLink?.status==='active'&&remoteLinkExpired(row.data,today))items.push({kind:'remote-link',label:`Link de assinatura remota expirado — ${row.data.title}`,detail:'Envie um novo link com código de uso único.',documentId:row.id,action:'remote'});
 return scope==='chart'?items:items.filter(item=>!SIGNATURE_PENDING_KINDS.includes(item.kind));
}

// §9 + §30.5 — divergência entre o documento emitido e a contratação atual:
// valores ou condições mudaram depois da emissão. Identificar, nunca
// corrigir em silêncio.
function checkContractDivergences(document,contract={},ledger=null){
 const divergences=[];
 if(!own(document))return divergences;
 const fields=document.fields||{};
 const currentTotal=contract.total??contract.amount;
 if(currentTotal!==undefined&&currentTotal!==null&&fields.total&&moneyBRL(Number(currentTotal))!==fields.total)divergences.push({field:'total',label:'Valor contratado mudou desde a emissão',current:moneyBRL(Number(currentTotal)),documented:fields.total});
 const currentDeadline=contract.terms?.endOn||contract.endOn||'';
 if(currentDeadline&&document.executionDeadline&&currentDeadline!==document.executionDeadline)divergences.push({field:'executionDeadline',label:'Validade das sessões mudou desde a emissão',current:fmtDay(currentDeadline),documented:fmtDay(document.executionDeadline)});
 if(ledger?.data?.installments&&document.fields?.installments&&String(ledger.data.installments)!==String(document.fields.installments).replace(/\D/g,''))divergences.push({field:'installments',label:'Parcelamento mudou desde a emissão',current:String(ledger.data.installments)+' parcelas',documented:document.fields.installments});
 return divergences;
}

function validateDocumentAction(action,body){
 if(action==='patient-document-verify'){
  // Verificação por código (consulta da equipe): só o código basta.
  if(!own(body)||!required(body.code,40))fail('Informe o código de verificação.');
  return {};
 }
 if(!own(body)||!uuid(body.personId)||!uuid(body.requestId))fail('Atualize a ficha antes de salvar.');
 if(action==='patient-document-sign'){
  if(!uuid(body.documentId)||!Number.isInteger(body.documentVersion)||body.documentVersion<1)fail('Escolha o documento para assinar.');
  if(!own(body.signature)||!required(body.signature.name,240))fail('Informe quem está assinando.');
  return {};
 }
 if(action==='patient-document-remote-link'){
  if(!uuid(body.documentId)||!Number.isInteger(body.documentVersion)||body.documentVersion<1)fail('Escolha o documento para enviar o link.');
  if(!['whatsapp','email','link'].includes(body.channel))fail('Escolha o canal do link de assinatura remota.');
  return {};
 }
 if(action==='patient-document-remote-sign'){
  if(!uuid(body.documentId)||!required(body.token,100)||!required(body.code,20))fail('Informe o link e o código de uso único.');
  if(!own(body.signature)||!required(body.signature.name,240))fail('Informe quem está assinando.');
  return {};
 }
 if(action==='patient-document-physical'){
  if(!uuid(body.documentId)||!Number.isInteger(body.documentVersion)||body.documentVersion<1)fail('Escolha o documento da assinatura física.');
  if(!day(body.signedOn)||!required(body.checkedBy,240))fail('Informe a data e quem conferiu a versão assinada.');
  return {};
 }
 if(action==='patient-document-edit-resend'){
  if(!uuid(body.documentId)||!Number.isInteger(body.documentVersion)||body.documentVersion<1)fail('Confira o documento que será editado e reenviado.');
  if(!own(body.data))fail('Confira o texto corrigido do documento.');
  validatePatientDocument(body.data);
  return {};
 }
 if(action==='patient-document-addendum'){
  if(!uuid(body.originalDocumentId)||!Array.isArray(body.changes)||!body.changes.length)fail('Descreva as alterações do termo aditivo.');
  return {};
 }
 if(action==='patient-document-delete-unsigned'){
  const documents=body.documents;
  if(!Array.isArray(documents)||!documents.length||documents.length>100
   ||documents.some(row=>!own(row)||!uuid(row.id)||!Number.isInteger(row.version)||row.version<1)
   ||new Set(documents.map(row=>row.id)).size!==documents.length)fail('Confira os documentos sem assinatura que serão excluídos.');
  if(!required(body.key,80))fail('Informe a chave de exclusão.');
  return {};
 }
 fail('Operação de documentos não encontrada.',404);
}

// §5 — modelos padrão da clínica, fonte única da verdade. Conjunto
// harmonizado em 13/12/2026 a partir dos documentos reais da Geane
// (fichas de anamnese/avaliação, TCLEs, termo de uso de imagem, folhas
// de cuidados e contrato do Clube Pele em Dia), substituindo as 9
// minutas anteriores. Os documentos formam um arcabouço único e se
// referenciam: o contrato geral remete à ficha de anamnese e ao TCLE do
// procedimento; cada TCLE remete à folha de cuidados correspondente; a
// cláusula de LGPD é idêntica em todos; o uso de imagem para divulgação
// fica em termo separado, gratuito. Textos jurídicos são minutas
// sujeitas a revisão por advogado antes do uso oficial.
// Ids estáveis para os documentos já gerados continuarem vinculados ao
// modelo. A lista de modelos salvos (personalizados ou edições dos
// padrão) vive no repositório de modelos; aqui ficam só os padrões,
// usados como base.
const DOC_HEADER='Clínica Geane · EstetikHub';
const DOC_FOOTER='EstetikHub — Sua clínica, em um só lugar.';
const DOC_LOGO='EstetikHub';
const DOC_SIGNATURES=[{role:'patient',label:'Assinatura da paciente'},{role:'professional',label:'Assinatura da profissional'}];
// Cláusula de LGPD única, idêntica em todos os documentos (Geane,
// 13/12/2026): dados só com a equipe da clínica, guardados no sistema,
// prontuário por 5 anos. Minuta para revisão jurídica.
const DOC_LGPD=`Proteção de dados pessoais (LGPD)
A clínica coleta e trata dados pessoais e dados de saúde da paciente — cadastro, anamnese, prontuário, fotos clínicas, documentos assinados e dados de pagamento — para atendimento, acompanhamento clínico, cobrança e assinatura eletrônica, com base na execução do contrato e na tutela da saúde. Os dados ficam guardados no sistema da clínica (EstetikHub), com acesso restrito à equipe da clínica, e só são compartilhados quando estritamente necessário ao funcionamento do atendimento, como meios de pagamento e assinatura eletrônica. O prontuário é guardado por 5 (cinco) anos. A paciente pode pedir acesso, correção e, nos limites da lei, exclusão dos seus dados pelo canal de privacidade da clínica: {{clinicEmail}}. Fotos clínicas de prontuário servem ao acompanhamento do tratamento; o uso de imagem para divulgação só acontece com o termo específico de uso de imagem assinado.`;
// Blocos comuns dos TCLEs — mesma redação em todos os termos.
// A frase sobre insatisfação subjetiva (Geane, 13/12/2026) é minuta
// marcada para revisão jurídica antes do uso oficial.
const DOC_TCLE_RESULTADOS=`Resultados
Não há garantia de resultado específico. Os resultados variam conforme características individuais, condições de saúde, hábitos de vida e adesão aos cuidados orientados, e podem exigir sessões adicionais conforme avaliação profissional. A percepção estética é subjetiva e individual: a eventual insatisfação subjetiva com o resultado, por si só, não gera direito a reembolso dos procedimentos já realizados. Eventuais intercorrências serão avaliadas e conduzidas conforme o protocolo clínico e as orientações da profissional, incluindo, quando tecnicamente indicado por ela, procedimento corretivo sem custo adicional referente a esse procedimento corretivo, sem que isso represente garantia de resultado diverso.`;
const DOC_TCLE_EFEITOS_COLABORACAO=`Efeitos esperados, intercorrências e dever de colaboração
Os efeitos esperados e as sensações desagradáveis transitórias descritos neste termo — como vermelhidão, inchaço, hematomas, sensibilidade, dor ou desconforto temporários, quando previstos para o procedimento — fazem parte da resposta usual do organismo, tendem a regredir no prazo orientado e, por si só, não significam erro profissional nem complicação. Complicações e intercorrências são eventos diferentes do esperado, mais intensos, progressivos ou persistentes, e exigem avaliação da clínica.
O resultado também depende do dever de colaboração da paciente: seguir as orientações pré e pós-procedimento e a folha de cuidados entregue, comparecer aos retornos agendados, não omitir informações de saúde e comunicar prontamente qualquer adversidade, sintoma diferente, intenso ou persistente pelo canal indicado pela clínica — WhatsApp (31) 99312-6906. A ausência de comunicação e o não comparecimento aos retornos podem dificultar a avaliação e o acompanhamento da evolução.`;
const DOC_RETORNO_PROGRAMADO=`Retorno programado
Retorno é diferente de sessão: o retorno é uma avaliação de acompanhamento, sem custo, para verificar a evolução do procedimento já realizado, e não é uma nova sessão do tratamento. Por não ter valor próprio nem consumir sessão contratada, o retorno não gera reembolso, crédito, abatimento ou conversão em sessão caso não seja realizado.
Quando houver retorno programado, ele deve ser agendado, sempre que possível, no dia do procedimento, dentro do prazo indicado para o tratamento. Se a paciente faltar ou não puder comparecer, a clínica oferecerá novos horários dentro do prazo aplicável e registrará as ofertas feitas e as respostas recebidas. Decorrido esse prazo sem comparecimento por motivo da paciente, encerra-se o retorno programado nas condições contratadas. Esse encerramento não afasta o dever de assistência da clínica em intercorrências nem quando houver indicação clínica de avaliação.`;
const DOC_TCLE_AGENDAMENTO=`Agendamento, reagendamento e faltas
Remarcações devem ser pedidas com antecedência mínima de 24 (vinte e quatro) horas. A falta sem aviso prévio conta como sessão realizada, conforme o contrato de prestação de serviços. A validade das sessões é a definida na contratação, conforme o procedimento ou plano contratado; o prazo padrão é de 1 (um) ano, contado da contratação, salvo ajuste registrado no contrato. Adiamentos por indicação clínica ou de segurança não prejudicam a paciente.

${DOC_RETORNO_PROGRAMADO}`;
const DOC_BOTOX_RETORNO=`O retorno do botox deve ser realizado entre 15 e 30 dias após a aplicação; após 30 dias, o retorno não será realizado.`;
const DOC_TCLE_REEMBOLSO=`Cancelamento e reembolso
Em caso de cancelamento, as sessões já realizadas são descontadas proporcionalmente e, do valor das sessões não realizadas, são retidos somente o imposto já recolhido e a taxa de cartão/antecipação já incorrida sobre essa parte, quando o pagamento tiver sido no cartão — sem multa percentual. O restante é devolvido em até 30 (trinta) dias após a solicitação formal de cancelamento, preferencialmente pela mesma forma de pagamento. As regras completas estão no contrato de prestação de serviços. A paciente compromete-se a procurar a clínica antes de contestar qualquer cobrança junto à operadora do cartão; valores estornados referentes a sessões já realizadas continuam devidos.`;
const DOC_TCLE_FECHO=`Declaração e autorização
Declaro que li e entendi este termo, que todas as minhas dúvidas foram esclarecidas e que as informações prestadas na ficha de anamnese são verdadeiras e completas, sem omissão de doenças, medicamentos, alergias ou condições que possam afetar o procedimento. Estou ciente de que a omissão de informações pode comprometer a segurança e o resultado do tratamento, sendo de minha responsabilidade as consequências decorrentes. Comprometo-me a seguir as orientações pré e pós-procedimento, incluindo a folha de cuidados entregue, comparecer aos retornos agendados e comunicar prontamente qualquer intercorrência. Assim, autorizo a realização do procedimento.

Assinatura eletrônica e foro
Este termo pode ser assinado eletronicamente pelo EstetikSign, com a mesma validade da assinatura em papel, ficando uma via guardada no prontuário da paciente no sistema da clínica. Fica eleito o foro da comarca de Viçosa/MG para dirimir quaisquer controvérsias, observadas as regras legais aplicáveis à relação de consumo.`;
const tcleBody=(title,opening,sections)=>`Termo de consentimento livre e esclarecido — ${title}

Eu, {{name}}, CPF {{cpf}}, declaro que fui claramente informado(a) sobre o procedimento de ${opening}

${sections}

${DOC_TCLE_EFEITOS_COLABORACAO}

${DOC_TCLE_AGENDAMENTO}

${DOC_TCLE_REEMBOLSO}

${DOC_LGPD}

${DOC_TCLE_FECHO}`;
// Rodapé único das folhas de cuidados. Número confirmado pela Geane em
// 13/12/2026.
const DOC_CUIDADOS_RODAPE=`Canal para adversidades e intercorrências: comunique a clínica imediatamente pelo WhatsApp (31) 99312-6906 se surgir qualquer sintoma diferente, intenso, progressivo ou de maior duração do que o orientado. Não aguarde o retorno programado para relatar uma adversidade.`;
const cuidadosBody=(title,primeirasHoras,primeirosDias,extra='')=>`${title} — Cuidados pós-procedimento

Estas orientações complementam o termo de consentimento assinado e fazem parte do tratamento. Siga-as conforme orientado pela profissional.

Primeiras horas
${primeirasHoras}

Primeiros dias
${primeirosDias}${extra?'\n\n'+extra:''}

${DOC_CUIDADOS_RODAPE}`;
const DEFAULT_DOCUMENT_TEMPLATES=[
 // ── Anamneses e avaliações ──────────────────────────────────────────
 {id:'tpl-anamnesis-geral',version:4,name:'Ficha de anamnese (geral)',category:'anamnesis',description:'Avaliação inicial da paciente, para qualquer procedimento. Preenchida pela paciente e conferida na avaliação.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:`Ficha de anamnese — {{name}}

Preencha todas as informações abaixo com atenção. Suas respostas são fundamentais para garantir a segurança e a eficácia do tratamento. Os dados pessoais (nome, data de nascimento, CPF, contato e endereço) são os do cadastro da paciente no sistema da clínica.

Declaração de veracidade
Com a assinatura deste documento, comprometo-me com a veracidade das respostas apresentadas, isentando o estabelecimento por quaisquer infortúnios decorrentes de informações equivocadas ou omitidas. Declaro não ter omitido doenças, medicamentos, alergias ou condições que possam afetar os procedimentos.

${DOC_LGPD}`,clauses:[],questions:[
  {id:'queixa-principal',text:'Queixa principal — o que mais incomoda você hoje?',type:'open',required:true},
  {id:'procedimento-anterior',text:'Já fez procedimento estético?',type:'yes-no',required:true},
  {id:'procedimento-anterior-qual',text:'Qual procedimento já fez?',type:'open',required:false,dependsOn:{questionId:'procedimento-anterior',value:'Sim'}},
  {id:'ultimo-procedimento-data',text:'Data do último procedimento',type:'date',required:false,dependsOn:{questionId:'procedimento-anterior',value:'Sim'}},
  {id:'peso',text:'Ganha ou perde peso com facilidade?',type:'open',required:false},
  {id:'antecedentes-cirurgicos',text:'Possui antecedentes cirúrgicos?',type:'yes-no',required:false},
  {id:'antecedentes-cirurgicos-qual',text:'Quais cirurgias já fez?',type:'open',required:false,dependsOn:{questionId:'antecedentes-cirurgicos',value:'Sim'}},
  {id:'antecedentes-alergicos',text:'Possui antecedentes alérgicos?',type:'yes-no',required:true},
  {id:'alergias-medicamentos',text:'Alergias a medicamentos — quais?',type:'open',required:false,dependsOn:{questionId:'antecedentes-alergicos',value:'Sim'}},
  {id:'alergias-outras',text:'Outras alergias (látex, alimentos, cosméticos) — quais?',type:'open',required:false,dependsOn:{questionId:'antecedentes-alergicos',value:'Sim'}},
  {id:'alergia-abelha',text:'Tem alergia a picada de abelha?',type:'yes-no',required:false},
  {id:'antecedentes-oncologicos',text:'Possui antecedentes oncológicos?',type:'yes-no',required:false},
  {id:'antecedentes-oncologicos-qual',text:'Qual antecedente oncológico?',type:'open',required:false,dependsOn:{questionId:'antecedentes-oncologicos',value:'Sim'}},
  {id:'doenca-atual',text:'Possui alguma doença atual?',type:'yes-no',required:true},
  {id:'doenca-atual-qual',text:'Quais doenças atuais?',type:'open',required:false,dependsOn:{questionId:'doenca-atual',value:'Sim'}},
  {id:'historico-familiar',text:'Possui histórico de doenças na família?',type:'yes-no',required:false},
  {id:'historico-familiar-qual',text:'Quais doenças na família?',type:'open',required:false,dependsOn:{questionId:'historico-familiar',value:'Sim'}},
  {id:'condicoes-saude',text:'Condições de saúde — marque as que você possui',type:'multi',options:['Diabetes','Endócrino','Hipertensão','Cardíaco','Circulatório','Rinite/Sinusite','Dor de cabeça','Câncer','Herpes','Problema renal','Hipotireoidismo','Hipertireoidismo','Doença autoimune','Alergia','Hepatite','HIV/AIDS','Epilepsia','Asma','Alergia a anestésico','Uso de Roacutan (isotretinoína)','Uso de anticoagulante','Gravidez','Amamentando'],required:false},
  {id:'condicoes-outra',text:'Outra doença ou condição de saúde',type:'open',required:false},
  {id:'medicamento-uso',text:'Faz uso de algum medicamento?',type:'yes-no',required:true},
  {id:'medicamentos-em-uso',text:'Medicamentos em uso — quais?',type:'open',required:false,dependsOn:{questionId:'medicamento-uso',value:'Sim'}},
  {id:'queloides',text:'Possui propensão a desenvolver quelóides?',type:'yes-no',required:false},
  {id:'atividade-fisica',text:'Pratica atividade física?',type:'yes-no',required:false},
  {id:'atividade-fisica-frequencia',text:'Com qual frequência pratica atividade física?',type:'open',required:false,dependsOn:{questionId:'atividade-fisica',value:'Sim'}},
  {id:'fumante',text:'É fumante?',type:'yes-no',required:false},
  {id:'alcool',text:'Consome bebida alcoólica?',type:'yes-no',required:false},
  {id:'sono',text:'Sono regular?',type:'yes-no',required:false},
  {id:'sono-horas',text:'Quantas horas de sono por noite?',type:'open',required:false},
  {id:'agua',text:'Ingere quantos litros de água por dia?',type:'number',required:false},
  {id:'protetor-solar',text:'Usa protetor solar diariamente?',type:'yes-no',required:false},
  {id:'vacina',text:'Tomou vacina recentemente?',type:'yes-no',required:false},
  {id:'vacina-data',text:'Data da vacina',type:'date',required:false,dependsOn:{questionId:'vacina',value:'Sim'}},
  {id:'alergia-abelha-reacao',text:'A reação à picada de abelha/vespa foi forte (falta de ar, inchaço, hospital)?',type:'yes-no',required:false,dependsOn:{questionId:'alergia-abelha',value:'Sim'}},
  {id:'alergia-anestesico',text:'Tem alergia a anestésico (lidocaína)?',type:'yes-no',required:false},
  {id:'alergia-componente',text:'Alergia a algum produto estético já aplicado — qual?',type:'open',required:false},
  {id:'doenca-neuromuscular',text:'Tem doença neuromuscular (miastenia, ELA, Lambert-Eaton)?',type:'yes-no',required:false},
  {id:'aminoglicosideo',text:'Usa antibiótico aminoglicosídeo ou relaxante muscular?',type:'yes-no',required:false},
  {id:'anticoagulante',text:'Usa anticoagulante ou antiagregante (AAS, Marevan, Xarelto, Eliquis)?',type:'yes-no',required:false},
  {id:'anticoagulante-qual',text:'Qual anticoagulante/antiagregante usa?',type:'open',required:false,dependsOn:{questionId:'anticoagulante',value:'Sim'}},
  {id:'coagulacao',text:'Tem distúrbio de coagulação?',type:'yes-no',required:false},
  {id:'roacutan',text:'Usa ou usou Roacutan (isotretinoína)?',type:'yes-no',required:false},
  {id:'roacutan-parou',text:'Quando parou o Roacutan? (deixe vazio se ainda usa)',type:'date',required:false,dependsOn:{questionId:'roacutan',value:'Sim'}},
  {id:'pmma-silicone',text:'Já aplicou PMMA, silicone ou produto permanente?',type:'yes-no',required:false},
  {id:'pmma-onde',text:'Onde aplicou o produto permanente?',type:'open',required:false,dependsOn:{questionId:'pmma-silicone',value:'Sim'}},
  {id:'herpes-crises',text:'Tem crises de herpes labial?',type:'yes-no',required:false},
  {id:'herpes-crise-hoje',text:'Está em crise de herpes hoje?',type:'yes-no',required:false,dependsOn:{questionId:'herpes-crises',value:'Sim'}},
  {id:'infeccao-area',text:'Tem infecção ou inflamação ativa na área (acne inflamada, ferida, foliculite)?',type:'yes-no',required:false},
  {id:'dentario-recente',text:'Fez procedimento dentário invasivo nas últimas 2 semanas ou tem infecção dentária?',type:'yes-no',required:false},
  {id:'dentario-data',text:'Data do procedimento dentário',type:'date',required:false,dependsOn:{questionId:'dentario-recente',value:'Sim'}},
  {id:'trombose',text:'Já teve trombose, embolia ou trombofilia?',type:'yes-no',required:false},
  {id:'varizes',text:'Tem varizes calibrosas sem avaliação vascular?',type:'yes-no',required:false},
  {id:'disfagia-tireoide',text:'Tem dificuldade para engolir ou problema de tireoide?',type:'yes-no',required:false},
  {id:'cancer-tratamento',text:'Está em tratamento de câncer, quimioterapia ou usa imunossupressor?',type:'yes-no',required:false},
  {id:'autoimune-atividade',text:'Tem doença autoimune em atividade?',type:'yes-no',required:false},
  {id:'cirurgia-programada',text:'Tem cirurgia plástica facial programada nos próximos 6 meses?',type:'yes-no',required:false},
  {id:'gestante',text:'Está gestante?',type:'yes-no',required:false},
  {id:'amamentando',text:'Está amamentando?',type:'yes-no',required:false},
  {id:'planeja-engravidar',text:'Planeja engravidar?',type:'yes-no',required:false},
  {id:'finasterida',text:'Usa finasterida, dutasterida ou minoxidil (capilar)?',type:'yes-no',required:false},
  {id:'pele-bronzeada',text:'Pele bronzeada, queimadura solar recente ou melasma ativo?',type:'yes-no',required:false},
  {id:'diabetes-descompensado',text:'Diabetes descompensado?',type:'yes-no',required:false},
  {id:'vacina-qual',text:'Qual vacina tomou?',type:'open',required:false,dependsOn:{questionId:'vacina',value:'Sim'}},
  {id:'observacoes',text:'Observações',type:'open',required:false},
 ],procedureKeys:[],signatureAreas:DOC_SIGNATURES,active:true},
 {id:'tpl-anamnesis-capilar',version:2,name:'Ficha de tricologia (capilar)',category:'anamnesis',description:'Avaliação capilar: história da queda, hábitos, exame físico, tricoscopia e conclusão.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:`Ficha de tricologia — {{name}}

Paciente e data são os do atendimento registrado no sistema da clínica. A história (queda, afinamento, inflamação, hábitos e alimentação) é respondida pela paciente; exame físico, tricoscopia e conclusão são preenchidos pela profissional.

${DOC_LGPD}`,clauses:[],questions:[
  {id:'queda',text:'Queda acentuada',type:'choice',options:['Presente','Ausente'],required:false},
  {id:'queda-tempo',text:'Queda acentuada — há quanto tempo?',type:'open',required:false},
  {id:'queda-periodos',text:'Queda acentuada — tiveram períodos em que a queda cessou e depois voltou?',type:'choice',options:['Sim','Não','Não notou'],required:false},
  {id:'queda-fios-novos',text:'Queda acentuada — nota presença de fios novos?',type:'yes-no',required:false},
  {id:'queda-volume',text:'Queda acentuada — houve perda de volume?',type:'yes-no',required:false},
  {id:'queda-pelos',text:'Queda acentuada — há perda de pelos em outras partes do corpo?',type:'choice',options:['Sim','Não','Não notou'],required:false},
  {id:'queda-evento',text:'Queda acentuada — houve algum evento marcante que antecedeu a queda?',type:'open',required:false},
  {id:'afinamento',text:'Afinamento da haste',type:'choice',options:['Presente','Ausente'],required:false},
  {id:'afinamento-tempo',text:'Afinamento da haste — há quanto tempo?',type:'open',required:false},
  {id:'calvicie-familia',text:'Afinamento da haste — casos de calvície na família?',type:'yes-no',required:false},
  {id:'calvicie-parentesco',text:'Afinamento da haste — qual parentesco?',type:'open',required:false,dependsOn:{questionId:'calvicie-familia',value:'Sim'}},
  {id:'inflamacao',text:'Inflamação — marque o que sente',type:'multi',options:['Coceira','Dor','Ardência, queimação','Falta de sensibilidade','Sensibilidade exacerbada','Presença de caspa/descamação'],required:false},
  {id:'tipo-cabelo',text:'Tipo de cabelo e couro cabeludo',type:'choice',options:['Oleoso em 24h','Oleoso em 48h ou mais','Seco'],required:false},
  {id:'lavagem-frequencia',text:'Frequência de lavagem',type:'open',required:false},
  {id:'diagnostico-previo',text:'Diagnóstico prévio?',type:'yes-no',required:false},
  {id:'diagnostico-previo-qual',text:'Qual diagnóstico prévio?',type:'open',required:false,dependsOn:{questionId:'diagnostico-previo',value:'Sim'}},
  {id:'tratamento-previo',text:'Tratamento prévio?',type:'yes-no',required:false},
  {id:'tratamento-previo-qual',text:'Qual tratamento prévio?',type:'open',required:false,dependsOn:{questionId:'tratamento-previo',value:'Sim'}},
  {id:'tratamento-orientado',text:'O tratamento realizado foi orientado por um profissional?',type:'yes-no',required:false},
  {id:'tratamento-resultados',text:'Obteve resultados com o tratamento prévio?',type:'yes-no',required:false},
  {id:'calor-frequencia',text:'Uso de secador/chapinha/modelador de cachos — com qual frequência?',type:'open',required:false},
  {id:'alisamentos',text:'Faz alisamentos químicos?',type:'yes-no',required:false},
  {id:'alisamentos-qual',text:'Qual alisamento químico e com qual frequência?',type:'open',required:false,dependsOn:{questionId:'alisamentos',value:'Sim'}},
  {id:'cosmeticos',text:'Quais cosméticos usa no cabelo?',type:'open',required:false},
  {id:'penteados-tracao',text:'Usa penteados que causam tração?',type:'yes-no',required:false},
  {id:'tracao-dor',text:'Sente dor decorrente dessa tração?',type:'yes-no',required:false,dependsOn:{questionId:'penteados-tracao',value:'Sim'}},
  {id:'transplante',text:'Fez transplante capilar?',type:'yes-no',required:false},
  {id:'alimentacao',text:'Alimentação — café da manhã, almoço, jantar e lanches ao longo do dia',type:'open',required:false},
  {id:'proteinas',text:'Ingestão de proteínas',type:'choice',options:['Ok','Deficiente'],required:false},
  {id:'micronutrientes',text:'Ingestão de micronutrientes',type:'choice',options:['Ok','Deficiente'],required:false},
  {id:'pull-test',text:'Exame físico — pull test',type:'open',required:false},
  {id:'card-test',text:'Exame físico — card test',type:'open',required:false},
  {id:'tug-test',text:'Exame físico — tug test',type:'open',required:false},
  {id:'wash-test',text:'Exame físico — wash test',type:'open',required:false},
  {id:'tricoscopia-haste',text:'Tricoscopia — anomalias/fragilidades da haste',type:'choice',options:['Ausente','Presente'],required:false},
  {id:'tricoscopia-ostios',text:'Tricoscopia — óstios foliculares',type:'multi',options:['Normal','Preto','Branco','Amarelo','Vermelho','Cinza/azulado'],required:false},
  {id:'tricoscopia-epiderme',text:'Tricoscopia — epiderme peri/interfolicular',type:'multi',options:['Normal','Descamação ausente','Descamação difusa','Descamação localizada','Descamação perifolicular','Cor castanha','Cor rosa','Cor vermelha','Cor branca','Cor amarela','Cor azul/violáceo'],required:false},
  {id:'conclusao',text:'Conclusão',type:'open',required:false},
 ],procedureKeys:['hair'],signatureAreas:DOC_SIGNATURES,active:true},
 {id:'tpl-anamnesis-corporal',version:2,name:'Avaliação corporal',category:'anamnesis',description:'Classificação corporal e medidas (dobras, perimetria e IMC), preenchida pela profissional a cada medição.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:`Avaliação corporal — {{name}}

Paciente e data são os do atendimento registrado no sistema da clínica. Cada medição é um registro datado, para acompanhar a evolução ao longo do tratamento.

${DOC_LGPD}`,clauses:[],questions:[
  {id:'padrao',text:'Padrão',type:'choice',options:['Ectomorfo','Mesomorfo','Endomorfo'],required:false},
  {id:'distribuicao-gordura',text:'Distribuição de gordura',type:'choice',options:['Ginoide','Androide','Triângulo'],required:false},
  {id:'biotipo',text:'Biótipo',type:'choice',options:['Ampulheta','Triângulo invertido','Ampulheta inferior ou superior','Retângulo','Colher'],required:false},
  {id:'alteracoes-dermicas',text:'Alterações dérmicas — marque as presentes',type:'multi',options:['Flacidez tissular','Edema','Hematomas','Fibrose','Cicatrizes','Flacidez muscular','Estrias alba','Estrias rubra','Retrações da pele'],required:false},
  {id:'celulite-estagio',text:'Celulite — estágio da lesão',type:'choice',options:['Grau I','Grau II','Grau III','Grau IV'],required:false},
  {id:'consistencia-pele',text:'Consistência da pele',type:'choice',options:['Fibrosa','Flácida','Edematosa','Lipedema'],required:false},
  {id:'flacidez-corporal',text:'Flacidez corporal',type:'choice',options:['Grau I','Grau II','Grau III','Grau IV'],required:false},
  {id:'dobra-axilar',text:'Dobras cutâneas — axilar (mm)',type:'number',required:false},
  {id:'dobra-peitoral',text:'Dobras cutâneas — peitoral (mm)',type:'number',required:false},
  {id:'dobra-subescapular',text:'Dobras cutâneas — subescapular (mm)',type:'number',required:false},
  {id:'dobra-tricipital',text:'Dobras cutâneas — tricipital (mm)',type:'number',required:false},
  {id:'dobra-abdominal',text:'Dobras cutâneas — abdominal (mm)',type:'number',required:false},
  {id:'dobra-iliaca',text:'Dobras cutâneas — ilíaca (mm)',type:'number',required:false},
  {id:'dobra-coxa',text:'Dobras cutâneas — coxa anterior (mm)',type:'number',required:false},
  {id:'dobra-panturrilha',text:'Dobras cutâneas — panturrilha medial (mm)',type:'number',required:false},
  {id:'perimetria-braco',text:'Perimetria — braço (cm)',type:'number',required:false},
  {id:'perimetria-antebraco',text:'Perimetria — antebraço (cm)',type:'number',required:false},
  {id:'perimetria-punho',text:'Perimetria — punho (cm)',type:'number',required:false},
  {id:'perimetria-torax',text:'Perimetria — tórax (cm)',type:'number',required:false},
  {id:'perimetria-cintura',text:'Perimetria — cintura (cm)',type:'number',required:false},
  {id:'perimetria-abdome',text:'Perimetria — abdome (cm)',type:'number',required:false},
  {id:'perimetria-quadril',text:'Perimetria — quadril (cm)',type:'number',required:false},
  {id:'perimetria-coxa',text:'Perimetria — porção superior da coxa (cm)',type:'number',required:false},
  {id:'perimetria-panturrilha',text:'Perimetria — panturrilha (cm)',type:'number',required:false},
  {id:'perimetria-tornozelo',text:'Perimetria — tornozelo (cm)',type:'number',required:false},
  {id:'peso',text:'Peso (kg)',type:'number',required:false},
  {id:'altura',text:'Altura (m)',type:'number',required:false},
  {id:'massa-magra',text:'% massa magra',type:'number',required:false},
  {id:'gordura',text:'% gordura',type:'number',required:false},
  {id:'observacoes',text:'Observações',type:'open',required:false},
 ],procedureKeys:[],signatureAreas:DOC_SIGNATURES,active:true},
 {id:'tpl-anamnesis-pele',version:1,name:'Avaliação da pele',category:'anamnesis',description:'Avaliação da pele (acne, rugas, fototipo e demais itens), preenchida pela profissional.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:`Avaliação da pele — {{name}}

Paciente e data são os do atendimento registrado no sistema da clínica.

${DOC_LGPD}`,clauses:[],questions:[
  {id:'acne',text:'Acne — grau',type:'choice',options:['Grau I — comedogênica ou não inflamatória','Grau II — papulopustulosa','Grau III — nódulo-cística','Grau IV — conglobata','Grau V — fulminans'],required:false},
  {id:'rugas',text:'Rugas',type:'choice',options:['Tipo I — discreta','Tipo II — moderada','Tipo III — avançada','Tipo IV — grave'],required:false},
  {id:'rosacea',text:'Rosácea',type:'yes-no',required:false},
  {id:'flacidez',text:'Flacidez',type:'yes-no',required:false},
  {id:'oleosidade',text:'Oleosidade',type:'choice',options:['Alípica','Lipídica','Normal','Seborreica'],required:false},
  {id:'espessura',text:'Espessura da pele',type:'choice',options:['Espessa','Fina','Muito fina'],required:false},
  {id:'fototipo',text:'Fototipo',type:'choice',options:['1','2','3','4','5','6'],required:false},
  {id:'hidratacao',text:'Hidratação',type:'choice',options:['Desidratada','Normal'],required:false},
  {id:'sequelas',text:'Sequelas — marque as presentes',type:'multi',options:['Atrofia','Cicatriz'],required:false},
  {id:'manchas',text:'Manchas',type:'yes-no',required:false},
  {id:'observacoes',text:'Observações',type:'open',required:false},
 ],procedureKeys:[],signatureAreas:DOC_SIGNATURES,active:true},
 // ── Termos de consentimento (TCLE) ──────────────────────────────────
 {id:'tpl-consent-botox',version:3,name:'TCLE — Toxina botulínica',category:'consent',description:'Consentimento para aplicação de toxina botulínica.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:tcleBody('Toxina botulínica','toxina botulínica A, que consiste na aplicação de toxina botulínica A para controlar e corrigir o aparecimento de rugas pelo rosto e também proporcionar efeito lifting sem cirurgia. Os efeitos iniciais são observados em aproximadamente 1 a 3 dias depois de aplicado e os resultados serão vistos em até 15 dias. O retorno do botox deve ser realizado entre 15 e 30 dias após a aplicação; após 30 dias, o retorno não será realizado. A duração total dos efeitos da toxina é, em média, de 4 a 6 meses. Durante a avaliação feita pela profissional, o procedimento foi explicado e foram retiradas todas as minhas dúvidas a respeito dele.',`Contraindicações e informações que devo declarar
Mesmo com objetivos estéticos, a aplicação de toxina botulínica é um procedimento invasivo e, como tal, tem indicações e contraindicações que me foram apresentadas e verificadas pela profissional, em consulta prévia, na qual declaro não ter omitido nenhuma informação sobre meu estado de saúde, doenças prévias, cicatrização hipertrófica, gravidez, amamentação, idade, cirurgias anteriores, uso de medicações, implantes ou próteses, realização de outros tratamentos e alergias. Declaro não estar grávida ou amamentando. Um dia antes e um dia depois da aplicação, não deve ser ingerido nenhum medicamento com ação de relaxante muscular. Quem está em tratamento com antibióticos do tipo espectinomicina ou aminoglicosídeos, possui enfermidades neuromusculares ou infecção/sinais de inflamação nos locais de aplicação não deve ser submetido à aplicação de toxina botulínica.

Riscos, intercorrências e complicações possíveis
O tratamento é passível de reações adversas, usualmente observadas na primeira semana após a injeção e passageiras. Podem estar relacionadas ao princípio ativo, à aplicação ou a ambos. Como esperado em qualquer procedimento injetável, podem ocorrer dor no local de aplicação, inflamação, parestesia, hipoestesia, sensibilidade anormal à compressão, intumescimento/edema, eritema, infecção localizada, hemorragia e/ou ardor, cefaleia, ptose palpebral, náusea, tensão na pele, fraqueza muscular, dor facial e prurido no local da injeção. Após a aplicação, ou enquanto houver hematomas, a exposição da região ao sol poderá manchar a pele; é necessário aplicar filtro solar a partir do FPS 30, de 3 em 3 horas, enquanto houver hematomas. A exposição da área ao calor ou à pressão pontual pode interferir nas características e na distribuição do medicamento recém-aplicado e, consequentemente, no seu efeito. Compreendo que essas ocorrências, quando decorrentes do descumprimento das orientações, são de minha responsabilidade.

Cuidados e deveres da paciente
A elaboração do plano de tratamento depende e varia com os objetivos e as características individuais de cada paciente. Faz parte do plano que a paciente compareça às sessões e retornos, siga as orientações e precauções da folha de cuidados pós-procedimento entregue e comunique prontamente qualquer intercorrência.

${DOC_TCLE_RESULTADOS}`),clauses:[],questions:[],procedureKeys:['botox'],signatureAreas:DOC_SIGNATURES,active:true},
 {id:'tpl-consent-filler',version:3,name:'TCLE — Preenchimento com ácido hialurônico',category:'consent',description:'Consentimento para preenchimento e revolumização com ácido hialurônico injetável.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:tcleBody('Preenchimento e revolumização com ácido hialurônico injetável','preenchimento e revolumização com ácido hialurônico injetável. O ácido hialurônico é encontrado em todos os seres humanos, animais e em plantas. Os produtos utilizados para harmonizar o volume facial, ou preencher sulcos, são resultantes de fermentação biológica, sendo altamente purificados e hipoalergênicos. São indicados para melhorar a hidratação da pele, preencher sulcos faciais e readequar volumes faciais. O produto é injetado por meio de seringa e agulha estéreis, em profundidade adequada, aumentando o turgor da pele e/ou o volume da face. O gel contendo o ácido hialurônico é transparente e vem já envasado na seringa, em blister, próprio para uso. O produto é aplicado diretamente no local desejado, após assepsia.',`Contraindicações e informações que devo declarar
É de extrema importância que os seguintes fatores sejam informados antes da realização do procedimento: uso de medicamentos com ácido acetilsalicílico (como AAS, aspirina e similares); histórico de preenchimentos anteriores, especialmente com PMMA (polimetilmetacrilato); tratamentos prévios ou em andamento para tromboses, varizes ou outras alterações vasculares. Declaro que a ficha de anamnese foi devidamente preenchida, não tendo omitido ou suprimido qualquer dado quanto a doença preexistente de meu conhecimento.

Riscos, intercorrências e complicações possíveis
Como todo procedimento injetável, é possível que ocorram efeitos adversos leves e temporários, tais como equimoses (manchas roxas) nos pontos de aplicação e edemas (inchaço) de pequena intensidade. Esses efeitos são comuns, geralmente não causam desconforto significativo e tendem a desaparecer espontaneamente dentro de alguns dias. Embora pouco frequentes, é possível a ocorrência de reações adversas após o procedimento, como vermelhidão, edema localizado e, em alguns casos, edema persistente na região tratada. Uma condição específica, denominada ETIP (Edema Tardio Intermitente Persistente), pode ocorrer: trata-se de um inchaço que surge e desaparece de forma cíclica, podendo se manifestar semanas ou meses após a aplicação. O ETIP está frequentemente associado a processos infecciosos sistêmicos, como gripes, resfriados, infecções urinárias ou bacterianas em geral, que ativam o sistema imunológico e podem desencadear uma resposta inflamatória na região onde foi aplicado o preenchedor. Essa condição requer acompanhamento profissional, podendo demandar condutas específicas como uso de anti-inflamatórios, drenagens ou, eventualmente, hialuronidase. Em casos raros, pode haver obstrução de vasos sanguíneos por compressão ou embolização, o que configura uma situação de emergência. Os sinais clínicos podem incluir dor intensa, mudança na coloração da pele (palidez ou arroxeamento), aspecto marmorizado e redução da temperatura local. Nesses casos, é indicada a aplicação imediata de hialuronidase para dissolução do ácido hialurônico e liberação da área afetada, com o objetivo de restaurar o fluxo sanguíneo e evitar complicações graves, como necrose tecidual. Comprometo-me a comunicar imediatamente a clínica diante de qualquer um desses sinais.

Cuidados e deveres da paciente
Não massagear os locais de aplicação; o uso de protetor solar é recomendado; não se deitar sobre a área tratada por 12 horas. Comprometo-me a seguir rigorosamente todos os cuidados prescritos e a folha de cuidados pós-procedimento entregue, especialmente evitando me expor ao sol e às radiações ultravioletas em geral, e a comparecer aos retornos agendados.

${DOC_TCLE_RESULTADOS}
Reconheço ainda que o sucesso do procedimento depende tanto da técnica aplicada quanto do meu comprometimento com os cuidados indicados no pós-atendimento.`),clauses:[],questions:[],procedureKeys:['filler'],signatureAreas:DOC_SIGNATURES,active:true},
 {id:'tpl-consent-biostimulator',version:2,name:'TCLE — Bioestimulador de colágeno',category:'consent',description:'Consentimento para bioestimuladores de colágeno.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:tcleBody('Bioestimuladores de colágeno','bioestimulador de colágeno. Declaro que o procedimento, seus objetivos e benefícios me foram totalmente explicados pela profissional, não havendo da minha parte qualquer dúvida ou ponto que não tenha sido explicado para meu conhecimento e satisfação, e expresso minha concordância e espontânea vontade em submeter-me ao referido tratamento. Declaro ter entendido a natureza e as consequências da aplicação do produto, bem como atesto que os pontos abaixo descritos me foram detalhadamente explicados: 1) o bioestimulador de colágeno (substância bioestimuladora, biodegradável) é utilizado para melhoria da flacidez e correção volumétrica da área tratada; 2) o produto será injetado diretamente na região a ser tratada, e a bioestimulação é realizada por meio de pequenas aplicações que introduzem a substância no local, forçando o próprio organismo a aumentar a produção de colágeno; 3) a massagem pós-procedimento é parte do tratamento e deve ser realizada conforme a folha de cuidados entregue: massagear a área por 5 dias, 5 vezes ao dia, durante 5 minutos; 4) a duração dos resultados é variável, e o efeito ficará mais evidente após algum tempo do tratamento, dependendo das características individuais de cada paciente, de cada metabolismo e das áreas tratadas.',`Contraindicações e informações que devo declarar
Pessoas com alergia conhecida à hidroxiapatita de cálcio, policaprolactona ou ácido poli-L-láctico e com suscetibilidade a queloides e cicatrizes hipertróficas não podem ser submetidas a esse procedimento com os ativos poli-L-láctico e hidroxiapatita de cálcio. Também não devem ser submetidas a esse procedimento gestantes, mulheres em fase de amamentação e portadores de doença autoimune. O uso de substâncias à base de ácido acetilsalicílico (AAS, aspirina, Sonrisal e outros), vitamina E (em dose maior que 400 mg/dia) e ginkgo biloba pode favorecer a formação de pequenos hematomas no local da aplicação, e deve ser informado antes do procedimento.

Riscos, intercorrências e complicações possíveis
As reações adversas possíveis, logo após a aplicação, são sensações de incômodo, dor, peso, inchaço, hematoma (manchas roxas) e vermelhidão local, em geral transitórias e reversíveis. Pequenos hematomas podem aparecer e desaparecer em aproximadamente uma semana. Complicações não imediatas e raras são formação de granulomas (pequenos nódulos no local das aplicações, com ou sem inflamação associada), reações alérgicas, alteração na coloração nos locais e, muito raramente, distúrbios do sistema imunológico (hipersensibilidade, angioedema) e necrose no tecido (decomposição do tecido).

Cuidados e deveres da paciente
A elaboração do plano de tratamento depende e varia dos objetivos e das características individuais de cada paciente. Faz parte do plano que a paciente compareça às sessões e retornos, realize a massagem pós-procedimento conforme orientado (5 dias, 5 vezes ao dia, durante 5 minutos), siga as orientações e precauções da folha de cuidados entregue e comunique prontamente qualquer intercorrência.

${DOC_TCLE_RESULTADOS}`),clauses:[],questions:[],procedureKeys:['biostimulator'],signatureAreas:DOC_SIGNATURES,active:true},
 {id:'tpl-consent-microneedling',version:2,name:'TCLE — Microagulhamento',category:'consent',description:'Consentimento para microagulhamento (terapia de indução de colágeno).',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:tcleBody('Microagulhamento','microagulhamento — terapia de indução de colágeno: técnica realizada por meio de múltiplas perfurações na pele com a finalidade de gerar microlesões cutâneas e, consequentemente, induzir produção de colágeno.',`Contraindicações e informações que devo declarar
Mesmo com objetivos estéticos, o microagulhamento tem indicações e contraindicações que me foram apresentadas e verificadas pela profissional, em consulta prévia, na qual declaro não ter omitido nenhuma informação sobre meu estado de saúde, doenças prévias, cicatrização hipertrófica e/ou queloides, gravidez, amamentação, idade, cirurgias anteriores, uso de medicamentos, doenças infectocontagiosas, implantes ou próteses no local a ser realizado o procedimento, presença de lesões cancerígenas, psoríase, herpes, doenças autoimunes, realização de outros tratamentos e alergias. Declaro não estar grávida ou amamentando. Caso esteja em tratamento para discrasias sanguíneas (quando o sangue não coagula de forma adequada) e/ou em uso frequente de AAS (ácido acetilsalicílico), Marevan, Xarelto, Eliquis ou qualquer outro medicamento que cause alteração da cascata de coagulação, o procedimento não poderá ser realizado.

Riscos, intercorrências e complicações possíveis
O tratamento é passível de reações adversas, tais como desconforto, inchaço e vermelhidão local. Pode-se notar o aparecimento de vermelhidão, inchaço e coceira no local, reação do organismo decorrente do trauma de qualquer microperfuração, que regride nas primeiras horas ou em poucos dias, sem necessidade de tratamento específico. Durante o período de recuperação da pele, a exposição ao sol pode manchar a pele, como ocorre com qualquer lesão em recuperação exposta ao sol; é necessária a aplicação de filtro solar maior ou igual a FPS 30, de 3 em 3 horas, a partir de 24 horas após o procedimento. A exposição da área ao calor ou a ativos ácidos pode interferir no progresso de cicatrização e, consequentemente, no efeito esperado. Nos primeiros dias ou na primeira semana após o procedimento, poderá haver mudança mais considerável na coloração da área do procedimento, devido ao processo de cicatrização.

Cuidados e deveres da paciente
Assumo a responsabilidade pelos cuidados pós-microagulhamento, pois afirmo que recebi as instruções necessárias, comprometendo-me a segui-las corretamente, incluindo a folha de cuidados entregue. As principais recomendações são: 1) não lavar o local por pelo menos 4 horas e evitar atritos com a pele; 2) suspender qualquer cosmético que contenha ácidos em sua formulação por 15 dias, ou conforme orientação da Dra. Geane; 3) seguir as recomendações de home care; 4) evitar exposição solar e contato com vapores quentes; 5) não massagear ou manipular o local imediatamente após o procedimento. Caso surja qualquer intercorrência neste período, deverei entrar em contato com a profissional que realizou o procedimento e comparecer aos retornos agendados.

${DOC_TCLE_RESULTADOS}
O resultado será observado em dias ou semanas, dependendo das condições da minha pele, e o bom resultado fica condicionado à boa aderência da minha pele a fatores correlatos e aos cuidados pós-procedimento que realizarei conforme orientação.

Área(s) tratada(s): _______________________________________________`),clauses:[],questions:[],procedureKeys:['microneedling'],signatureAreas:DOC_SIGNATURES,active:true},
 {id:'tpl-consent-peeling',version:2,name:'TCLE — Peeling químico',category:'consent',description:'Consentimento para peeling químico.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:tcleBody('Peeling químico','peeling químico. Peeling é um termo que deriva do verbo "to peel", que em inglês significa descascar. Quando o agente indutor desta esfoliação é químico, damos o nome de peeling químico: técnica utilizada para melhorar a aparência da pele, na qual uma solução química é aplicada sobre a pele promovendo a descamação de suas camadas externas e estimulando sua renovação. É indicado para tratamento de várias alterações na pele, tais como acne ou cicatrizes de acne, manchas senis, rugas, sardas, pigmentação irregular da pele, pele áspera e descamativa, cicatrizes e pele danificada pelo sol (fotoenvelhecimento). Os peelings podem ser aplicados na face, mãos, colo, pescoço, braços, glúteos, pernas e abdômen. Antes do tratamento, pode ser necessário o preparo da pele com uso de produtos recomendados pela profissional, interrompido no momento oportuno. O peeling é realizado em consultório com ácidos em maiores concentrações, que podem ser utilizados individualmente ou em conjunto com outros ácidos. A profissional estabelecerá qual o peeling é mais adequado e o número de sessões necessárias.',`Contraindicações e informações que devo declarar
Antes do tratamento, a profissional deve ser avisada sobre cicatrizes anteriores alteradas, tratamento com radioterapia, possibilidade de gravidez ou se possuo herpes simples, já que esta pode ser reativada pelo tratamento. Declaro não ter omitido nenhuma informação sobre meu estado de saúde, doenças prévias, uso de medicamentos e produtos com ácidos, alergias, cirurgias anteriores e realização de outros tratamentos. Deve ser interrompido o uso de qualquer ácido prescrito anteriormente para uso domiciliar 3 dias antes da aplicação em consultório.

Riscos, intercorrências e complicações possíveis
Durante a aplicação do peeling, posso sentir ardor ou "pinicamento", que perduram por no máximo 5 minutos, mas logo cessam. Os peelings superficiais deixam a pele avermelhada após a sua retirada, com sensação de ressecamento, seguida de descamação que dura de 3 a 5 dias. Os peelings médios escurecem a pele após 48 horas de sua realização, formam crostas e descamam por 7 a 10 dias. As áreas tratadas podem ficar sensíveis, tensas ou secas, e podem parecer rosadas, vermelhas e ligeiramente inflamadas; a descamação pode persistir por até duas semanas e a pele não deve ser puxada. A exposição ao sol durante a recuperação pode manchar a pele, e o herpes simples pode ser reativado em pessoas predispostas.

Cuidados e deveres da paciente
O uso do filtro solar a partir do fator 30 é obrigatório e deve ser feito a cada 2 ou 3 horas. Comprometo-me a seguir corretamente as instruções recebidas e a folha de cuidados pós-procedimento entregue, comparecer aos retornos agendados e comunicar prontamente qualquer intercorrência.

${DOC_TCLE_RESULTADOS}

Área(s) tratada(s): _______________________________________________`),clauses:[],questions:[],procedureKeys:['peeling'],signatureAreas:DOC_SIGNATURES,active:true},
 {id:'tpl-consent-cleansing',version:2,name:'TCLE — Limpeza de pele',category:'consent',description:'Consentimento para limpeza de pele.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:tcleBody('Limpeza de pele','limpeza de pele, que consiste na higienização profunda da pele com a finalidade de remover impurezas, oleosidade excessiva, células mortas e comedões (cravos), promovendo melhora na textura e na luminosidade da pele. O procedimento pode envolver as seguintes etapas: assepsia da pele, esfoliação física ou química, emoliência para abertura dos poros, extração de comedões, aplicação de alta frequência, máscaras calmantes, máscaras de tratamento podendo oferecer hidratação e nutrição profunda (procedimento adicional), séruns e protetores solares. Fui informado(a) sobre todas as etapas e entendi que elas podem variar de acordo com a necessidade específica da minha pele, sendo definidas pela profissional responsável.',`Contraindicações e informações que devo declarar
Estou ciente de que a limpeza de pele, embora minimamente invasiva, pode apresentar contraindicações e reações adversas, as quais foram devidamente explicadas em consulta prévia, onde informei corretamente todo o meu histórico de saúde, alergias conhecidas, uso de medicamentos, doenças dermatológicas preexistentes (como rosácea, dermatite, psoríase, acne inflamatória ativa e herpes simples), bem como gravidez e lactação.

Riscos, intercorrências e complicações possíveis
Reações adversas possíveis incluem, mas não se limitam a: vermelhidão, sensibilidade, dor leve, formação de crostas superficiais, inchaço, pequenas lesões, manchas temporárias, reativação de herpes simples (em casos predispostos) e infecção localizada.

Cuidados e deveres da paciente
Estou ciente de que, após o procedimento: devo evitar exposição solar direta por no mínimo 72 horas; é obrigatório o uso de protetor solar com FPS mínimo de 50, reaplicado a cada 3 horas; não devo manipular ou espremer áreas tratadas; devo seguir rigorosamente as orientações da folha de cuidados pós-procedimento entregue e comparecer aos retornos agendados. Compreendo que o não cumprimento das orientações pode acarretar complicações ou reduzir a eficácia do tratamento, sendo tais consequências de minha responsabilidade.

${DOC_TCLE_RESULTADOS}
Tenho ciência de que os resultados da limpeza de pele são graduais e dependem de fatores individuais, como tipo de pele, cuidados domiciliares e adesão a tratamentos complementares, sendo o procedimento parte de um plano global de cuidados com a pele.`),clauses:[],questions:[],procedureKeys:['cleansing'],signatureAreas:DOC_SIGNATURES,active:true},
 {id:'tpl-consent-peim',version:2,name:'TCLE — Escleroterapia / PEIM',category:'consent',description:'Consentimento para escleroterapia (PEIM — procedimento estético injetável para microvasos).',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:tcleBody('Escleroterapia / PEIM (procedimento estético injetável para microvasos)','escleroterapia: tratamento destinado à eliminação de telangiectasias (microvasos) e veias reticulares, utilizando uma solução hipertônica de glicose a 75% com lidocaína no interior dos vasos, provocando um processo inflamatório, lesando sua camada endotelial, levando à fibrose e excluindo-o do trajeto da circulação.',`Contraindicações e informações que devo declarar
Mesmo com objetivos estéticos, o PEIM é um procedimento invasivo e, como tal, tem indicações e contraindicações que me foram apresentadas e verificadas em consulta prévia. Nesta, declaro não ter omitido nenhuma informação sobre meu estado de saúde, doenças prévias, problemas no processo de cicatrização, gravidez, amamentação, idade, cirurgias anteriores, medicações em uso, implantes ou próteses, alergias ou realização de outros tratamentos. Declaro não possuir nenhuma destas contraindicações: gravidez, longos períodos acamados, episódios de tromboflebites, trombose, diabetes descompensada, tumor maligno, doença da glândula suprarrenal, hepatite, cirrose, alergias, bronquite asmática e cardiopatias.

Riscos, intercorrências e complicações possíveis
Durante o procedimento, posso sentir o desconforto da picada da agulha e a sensação de ardor causada pela glicose, que será totalmente absorvida pelo organismo. Após a aplicação, pode ocorrer escurecimento dos microvasos, vermelhidão e pequeno inchaço local, resposta comum do organismo. Até duas semanas após a aplicação, ou enquanto houver hematomas, a exposição da área à luz solar poderá manchar a pele, como ocorre com qualquer hematoma exposto ao sol. Caso o tratamento ocorra em áreas expostas, é obrigatório o uso de protetor solar com fator maior ou igual a 30, de 3 em 3 horas, durante todo o tratamento ou enquanto houver hematomas. Durante o mesmo período, após cada aplicação, a exposição da área ao calor ou à pressão pontual pode interferir nas características e na distribuição do medicamento recém-aplicado e, consequentemente, no seu efeito. Compreendo que essas ocorrências, quando decorrentes do descumprimento das orientações, são de minha inteira responsabilidade.

Cuidados e deveres da paciente
A elaboração do plano de tratamento depende e varia dos objetivos e das características individuais de cada paciente. Faz parte do plano que a paciente compareça às sessões e retornos, siga as orientações e precauções da folha de cuidados pós-procedimento entregue e comunique prontamente qualquer intercorrência.

${DOC_TCLE_RESULTADOS}
O resultado varia conforme a resposta de cada organismo, podendo ser observado a partir do 15º dia, necessitando ou não de mais sessões, com intervalo de 15 a 30 dias.`),clauses:[],questions:[],procedureKeys:['peim'],signatureAreas:DOC_SIGNATURES,active:true},
 {id:'tpl-consent-intradermotherapy',version:2,name:'TCLE — Intradermoterapia / mesoterapia',category:'consent',description:'Consentimento para intradermoterapia/mesoterapia, com indicação marcada (inclui nutrição capilar).',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:tcleBody('Intradermoterapia / mesoterapia','intradermoterapia (mesoterapia), que consiste na aplicação de diversas injeções de substâncias farmacológicas diluídas, em pequenos volumes, diretamente na região a ser tratada. Durante a avaliação feita pela profissional, o procedimento foi explicado e foram retiradas todas as minhas dúvidas a respeito dele.',`Indicação do tratamento — marcar a(s) aplicável(is)
( ) Gordura localizada: necessidade de realizar todas as sessões indicadas para obter o resultado esperado, além de associar exercícios físicos e alimentação balanceada; podem ser necessárias mais sessões, e alimentação não balanceada e falta de exercícios físicos comprometem totalmente o tratamento.
( ) Lipo de papada: pequenas injeções de ativos lipolíticos que destruirão a gordura submentoniana. Após o procedimento, é normal inchaço e desconforto por cerca de 48h a 72h; em alguns casos, pode ocorrer formação de hematomas, que desaparecerão em torno de 1 a 2 semanas. Neste período, é crucial o uso de protetor solar e evitar a exposição solar. São necessárias, em média, de 4 a 6 sessões; a quantidade de sessões depende de vários fatores: quantidade de gordura submentoniana, idade, genética e hábitos de vida.
( ) Mesoterapia para melasma e hiperpigmentação pós-inflamatória: pequenas injeções contendo ativos despigmentantes que reduzirão a produção de melanina no local tratado. Após o procedimento, é normal inchaço, vermelhidão e desconforto por cerca de 48h a 72h; hematomas podem ocorrer e desaparecer em torno de 1 a 2 semanas. Neste período, é crucial o uso de protetor solar e evitar a exposição solar. São necessárias várias sessões, determinadas de acordo com o desempenho do organismo tratado.
( ) Mesoterapia para estrias: pequenas injeções contendo ativos farmacológicos, cujo principal objetivo é estimular a produção de colágeno e elastina local. Após o procedimento, é normal inchaço, vermelhidão e desconforto por cerca de 48h a 72h; hematomas podem ocorrer e desaparecer em torno de 1 a 2 semanas. Neste período, é crucial o uso de protetor solar e evitar a exposição solar. São necessárias várias sessões, determinadas de acordo com o desempenho do organismo tratado e do tipo de estria (rubra ou alba).
( ) Mesoterapia para celulite: pequenas injeções contendo ativos farmacológicos, cujo principal objetivo é reduzir a inflamação local, melhorar a circulação local, reduzir a quantidade de tecido adiposo e destruir as bandas de tecido fibrótico na pele e entre as células de gordura, melhorando o aspecto da pele. Após o procedimento, é normal inchaço, vermelhidão e desconforto por cerca de 48h a 72h; hematomas podem ocorrer e desaparecer em torno de 1 a 2 semanas. Neste período, é crucial o uso de protetor solar e evitar a exposição solar. São necessárias várias sessões, determinadas de acordo com o desempenho do organismo tratado, hábitos de vida e genética.
( ) Mesoterapia para nutrição capilar: pequenas injeções contendo ativos farmacológicos (vitaminas, sais minerais, fatores de crescimento etc.) no couro cabeludo, cujo principal objetivo é nutrir os bulbos capilares. Após o procedimento, é normal inchaço, dor ao toque e desconforto por cerca de 24h a 48h. Neste período, é crucial evitar a exposição solar. Recomenda-se lavar o cabelo somente 24h após a aplicação. São necessárias várias sessões, determinadas de acordo com o desempenho do organismo tratado, da genética e do bem-estar geral da paciente.
( ) Mesoterapia para cicatrizes de acne: pequenas injeções contendo ativos farmacológicos, cujo principal objetivo é estimular a produção de colágeno e elastina local. Após o procedimento, é normal inchaço, vermelhidão e desconforto por cerca de 48h a 72h; hematomas podem ocorrer e desaparecer em torno de 1 a 2 semanas. Neste período, é crucial o uso de protetor solar e evitar a exposição solar. São necessárias várias sessões, determinadas de acordo com o desempenho do organismo tratado.

Contraindicações e informações que devo declarar
Antes da realização do tratamento acima proposto, passei por uma avaliação, onde garanti não apresentar problemas de saúde que me impeçam de realizar o procedimento. Informo que me enquadro no perfil para realização do tratamento estético, não estando grávida e/ou em fase de amamentação e em perfeito estado de saúde física. Qualquer dado omitido ou inverídico relatado por mim durante a avaliação, que desencadeie qualquer problema de saúde durante ou após a realização do tratamento estético, é de minha responsabilidade.

Riscos, intercorrências e complicações possíveis
O procedimento e as possíveis complicações foram explicados e tive a oportunidade de fazer perguntas e tê-las respondidas de maneira clara e objetiva. Foi esclarecido que o objetivo do procedimento é uma melhoria na aparência, e não a perfeição; é possível que algumas imperfeições possam persistir e que o resultado possa não corresponder às minhas expectativas e metas. A profissional informou sobre os benefícios e riscos que podem vir a ocorrer e as indicações e contraindicações do procedimento estético, podendo haver efeitos incomuns, que variam de acordo com a sensibilidade da pele da paciente, tais como eritema (a pele pode ficar vermelha por até 5 dias após o tratamento), edemas e hematomas devido à ruptura de pequenos vasos durante a aplicação. Em caso de hematomas, não devo me expor ao sol, visando evitar possíveis manchas na pele; a exposição ao sol deve ocorrer somente após o sumiço do hematoma.

Cuidados e deveres da paciente
A elaboração do plano de tratamento depende e varia dos objetivos e das características individuais de cada paciente. Faz parte do plano que a paciente compareça às sessões e retornos, siga as orientações e precauções da folha de cuidados pós-procedimento entregue e comunique prontamente qualquer intercorrência.

${DOC_TCLE_RESULTADOS}

Área(s) tratada(s): _______________________________________________`),clauses:[],questions:[],procedureKeys:['intradermotherapy','hair'],signatureAreas:DOC_SIGNATURES,active:true},
 {id:'tpl-consent-hydration-detox',version:2,name:'TCLE — Hidratação profunda e detox de pele',category:'consent',description:'Consentimento para hidratação profunda e detox de pele.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:tcleBody('Hidratação profunda e detox de pele','hidratação profunda e detox de pele, procedimentos que têm como finalidade: hidratação profunda — restabelecer os níveis ideais de hidratação da pele, promovendo viço, elasticidade e luminosidade, através da aplicação de ativos hidratantes de alta performance; detox de pele — remover impurezas, toxinas e excesso de oleosidade, proporcionando limpeza profunda e estímulo da função metabólica da pele. Fui esclarecido(a) de que os procedimentos são não invasivos, realizados de forma segura e com produtos profissionais devidamente regularizados; de que os resultados podem variar conforme características individuais (tipo de pele, idade, hábitos de vida, uso de medicamentos etc.); de que, em alguns casos, podem ser necessárias múltiplas sessões para obtenção do resultado esperado; e de que os efeitos geralmente observados incluem melhora da textura, luminosidade, maciez e redução de oleosidade da pele.',`Contraindicações e informações que devo declarar
Declaro ter sido informado(a) de que não devo realizar estes procedimentos caso apresente feridas abertas, infecções cutâneas ou dermatites na área a ser tratada; esteja em tratamento dermatológico específico sem liberação médica; tenha histórico de alergia conhecida aos princípios ativos utilizados; ou esteja gestante ou amamentando sem autorização médica expressa. Comprometo-me a informar corretamente meu histórico de saúde, uso de medicamentos, alergias e condições específicas antes do procedimento.

Riscos, intercorrências e complicações possíveis
Compreendo que, apesar de serem considerados seguros, os procedimentos podem, eventualmente, causar hiperemia (vermelhidão transitória), sensação de calor ou formigamento local, descamação leve e alergias ou sensibilizações específicas aos produtos aplicados (embora sejam testados dermatologicamente). Caso alguma reação incomum ou severa aconteça, fui orientado(a) a comunicar imediatamente a clínica.

Cuidados e deveres da paciente
Comprometo-me a seguir todas as orientações da folha de cuidados pós-procedimento entregue, comparecer aos retornos agendados e comunicar prontamente qualquer intercorrência. Estou ciente de que este documento resguarda os direitos de ambas as partes, servindo como instrumento de boa-fé e segurança jurídica.

${DOC_TCLE_RESULTADOS}`),clauses:[],questions:[],procedureKeys:['hydration-detox'],signatureAreas:DOC_SIGNATURES,active:true},
 {id:'tpl-consent-skinbooster',version:2,name:'TCLE — Skinbooster (novo, para aprovação)',category:'consent',description:'NOVO — texto proposto no padrão harmonizado, aguardando aprovação da Geane e revisão jurídica. Consentimento para skinbooster.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:tcleBody('Skinbooster','skinbooster, procedimento de hidratação profunda injetável que consiste na aplicação de ácido hialurônico de baixa reticulação em pequenos pontos da pele, com a finalidade de melhorar a hidratação, o viço, a elasticidade e a textura da pele. O produto é aplicado por meio de seringa e agulha estéreis, após assepsia, em profundidade adequada. Durante a avaliação feita pela profissional, o procedimento foi explicado e foram retiradas todas as minhas dúvidas a respeito dele.',`Contraindicações e informações que devo declarar
Mesmo com objetivos estéticos, o skinbooster é um procedimento injetável e, como tal, tem indicações e contraindicações que me foram apresentadas e verificadas pela profissional, em consulta prévia, na qual declaro não ter omitido nenhuma informação sobre meu estado de saúde, doenças prévias, gravidez, amamentação, idade, cirurgias anteriores, uso de medicamentos, implantes ou próteses, realização de outros tratamentos e alergias, incluindo alergia conhecida ao ácido hialurônico. Declaro não estar grávida ou amamentando.

Riscos, intercorrências e complicações possíveis
Como todo procedimento injetável, podem ocorrer vermelhidão, pequenos hematomas, inchaço e sensibilidade local, em geral transitórios e reversíveis. Após a aplicação, ou enquanto houver hematomas, a exposição da região ao sol poderá manchar a pele; é necessário utilizar filtro solar e repassá-lo de 3 em 3 horas, principalmente se houver hematomas.

Cuidados e deveres da paciente
Não massagear o local por 24 horas; evitar maquiagens e cosméticos por 8 horas; não realizar exercícios físicos logo após, aguardando 8 horas; não entrar em piscina, mar, banheira, rio ou sauna por 24 horas. Comprometo-me a seguir as orientações da folha de cuidados pós-procedimento entregue, comparecer aos retornos agendados e comunicar prontamente qualquer intercorrência.

${DOC_TCLE_RESULTADOS}`),clauses:[],questions:[],procedureKeys:['skinbooster'],signatureAreas:DOC_SIGNATURES,active:true},
 // ── Uso de imagem (separado, específico por destino) ───────────────
 {id:'tpl-image-authorization',version:4,name:'Termo de uso de imagem',category:'image-authorization',description:'Acompanhamento clínico obrigatório (prontuário); divulgação opcional como pergunta de Sim ou Não por destino, gratuita, com prazo e revogação.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:`Termo de uso de imagem

Eu, {{name}}, paciente, portador(a) do RG nº {{document}} e CPF nº {{cpf}}, residente no endereço ____________________________________________________________, CEP ____________________, declaro que AUTORIZO, gratuitamente, o uso da minha imagem por {{professionalName}}, devidamente inscrita no Conselho Regional de Biomedicina 3ª região sob o nº {{professionalRegistration}}, com clínica localizada em {{clinicAddress}}, com o registro e acompanhamento clínico obrigatório abaixo e, para divulgação, somente nos destinos em que eu responder Sim. Destino respondido Não não está autorizado.

Uso clínico obrigatório e perguntas de divulgação
O uso para acompanhamento clínico é obrigatório. Para cada destino de divulgação, responda Sim ou Não:
Registro e acompanhamento clínico (prontuário) — obrigatório: autorizo o registro de fotos e vídeos para acompanhar a evolução do tratamento, sem divulgação. Este uso faz parte do atendimento e do prontuário, como respaldo clínico da profissional e da paciente, e não depende de assinalar.
Você autoriza o uso da sua imagem no Instagram da clínica (@geanelelis), com publicação de fotos e vídeos do atendimento e do resultado? ( ) Sim ( ) Não
Você autoriza o uso da sua imagem no Site da clínica, com publicação de fotos e vídeos do atendimento e do resultado? ( ) Sim ( ) Não
Você autoriza o uso de Antes e depois nos destinos autorizados, ou seja, a comparação de imagens do antes e do depois somente nos destinos em que você responder Sim neste termo? ( ) Sim ( ) Não
Você autoriza o uso da sua imagem em Materiais de divulgação da clínica, impressos ou digitais, produzidos pela própria clínica para apresentar seus serviços? ( ) Sim ( ) Não
Você autoriza o uso da sua imagem em Aulas e cursos ministrados pela profissional? ( ) Sim ( ) Não
Você autoriza o uso da sua imagem em Publicações e apresentações científicas? ( ) Sim ( ) Não

Prazo e revogação
Esta autorização de divulgação vale pelo prazo assinalado: ( ) 1 (um) ano; ( ) 2 (dois) anos; ( ) 5 (cinco) anos; ( ) até revogação, contados da assinatura, e pode ser revogada a qualquer tempo por comunicação escrita à clínica, inclusive pelo WhatsApp (31) 99312-6906. A revogação vale para usos futuros de divulgação: a partir do seu recebimento, a clínica não fará novas publicações nem novos usos da imagem nas finalidades revogadas. A revogação não afeta, por si só, o material já publicado de boa-fé antes do seu recebimento, sem prejuízo dos direitos previstos em lei e de eventual solicitação específica de remoção avaliada pela clínica, e não apaga os registros clínicos já feitos, que permanecem no prontuário pelo prazo de guarda. Encerrado o prazo sem renovação, novos usos de divulgação dependem de nova autorização.

Limites do uso
A presente autorização não permite modificar a minha imagem de forma enganosa, tampouco utilização que desrespeite a inviolabilidade da imagem (CF, art. 5º, inciso X) e a proteção de dados pessoais (Lei 13.709/18 — LGPD). Responder Não a qualquer destino de divulgação, ou revogar a divulgação depois, não impede o atendimento. O registro e acompanhamento clínico é obrigatório, como respaldo clínico, e fica restrito ao prontuário, sem divulgação.

${DOC_LGPD}

Por esta ser a expressão da minha vontade, declaro que autorizo o uso clínico obrigatório e somente os usos de divulgação em que respondi Sim acima, sem remuneração pelo uso autorizado. Este termo pode ser assinado eletronicamente pelo EstetikSign, com a mesma validade da assinatura em papel.`,clauses:[],questions:[],procedureKeys:[],signatureAreas:DOC_SIGNATURES,active:true},
 // ── Cuidados pós-procedimento ───────────────────────────────────────
 {id:'tpl-post-guidance-biostimulator',version:2,name:'Cuidados pós — Bioestimulador de colágeno',category:'post-guidance',description:'Folha de cuidados pós-procedimento do bioestimulador de colágeno.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:cuidadosBody('Bioestimulador de colágeno',`• Evitar maquiagens, fontes de calor e animais de estimação por 8 horas.
• Não realizar exercícios físicos logo após; aguardar 8 horas.
• Não entrar em piscina, mar, banheira, rio ou sauna por 24 horas.
• Lavar somente com água morna e sabonete líquido neutro.`,`• Evite se expor ao sol; utilize filtro solar todos os dias.
• Massagear a área por 5 dias, 5 vezes ao dia, durante 5 minutos.
• Em caso de aparecimento de hematomas ou inchaço, recomenda-se o uso de compressas geladas sobre a área.
• Não tome medicamentos como corticoides e anti-inflamatórios, salvo orientação profissional.
• Para potencializar os resultados, é fundamental manter a pele hidratada, aumentar a ingestão de água e utilizar o protetor solar com frequência.`,`Produto: ____________________ · Marca: ____________________ · Data da aplicação: ____/____/________
Conforme consulta, você será acompanhado(a) durante 3 meses para avaliação dos resultados: após 30, 60 e 90 dias, pode vir ao consultório para acompanhamento de resultados através de fotos de antes e depois.
Data do retorno após 30 dias: ____/____/________`),clauses:[],questions:[],procedureKeys:['biostimulator'],signatureAreas:[],active:true},
 {id:'tpl-post-guidance-botox',version:3,name:'Cuidados pós — Toxina botulínica',category:'post-guidance',description:'Folha de cuidados pós-procedimento da toxina botulínica.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:cuidadosBody('Toxina botulínica',`• Não massagear o local e evitar deitar nos 30 primeiros minutos.
• Evitar maquiagens, fontes de calor e animais de estimação por 8 horas.
• Não realizar exercícios físicos logo após; aguardar 2 horas.`,`• Evite se expor ao sol; utilize filtro solar todos os dias.
• Podem ocorrer: dor de cabeça, pequenos hematomas, sensação de repuxamento ou de face pesada.
• Não tome medicamentos como antibióticos e anti-inflamatórios, salvo orientação profissional.
• Evite ao máximo movimentar os músculos nos locais aplicados.
• O resultado se dará gradativamente com o passar dos dias e atinge o pico somente após 15 dias da aplicação.`,`${DOC_BOTOX_RETORNO} Esse retorno é para acompanhamento de resultados e averiguação de possível dose de reforço.
Data do retorno: ____/____/________`),clauses:[],questions:[],procedureKeys:['botox'],signatureAreas:[],active:true},
 {id:'tpl-post-guidance-skinbooster',version:2,name:'Cuidados pós — Skinbooster',category:'post-guidance',description:'Folha de cuidados pós-procedimento do skinbooster.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:cuidadosBody('Skinbooster',`• Não massagear o local por 24 horas.
• Evitar maquiagens e cosméticos por 8 horas.
• Não realizar exercícios físicos logo após; aguardar 8 horas.
• Não entrar em piscina, mar, banheira, rio ou sauna por 24 horas.`,`• Evite se expor ao sol; utilize filtro solar e repasse de 3 em 3 horas (principalmente se houver hematomas, pode manchar a pele).
• Podem ocorrer: vermelhidão, pequenos hematomas e inchaço.
• Lavar o local com água morna e sabonete líquido neutro.
• Em caso de incômodo, podem ser feitas compressas com gelo.
• Para potencializar os resultados, é fundamental manter a pele hidratada e aumentar a ingestão de água.`),clauses:[],questions:[],procedureKeys:['skinbooster'],signatureAreas:[],active:true},
 {id:'tpl-post-guidance-cleansing',version:2,name:'Cuidados pós — Limpeza de pele',category:'post-guidance',description:'Folha de cuidados pós-procedimento da limpeza de pele.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:cuidadosBody('Limpeza de pele',`• Evite produtos à base de ácidos nas primeiras 48 horas.
• Evitar maquiagens por 12 horas; caso utilize, retirar bem.
• Evite cutucar e colocar as mãos no rosto.
• Não entrar em piscina, mar, banheira, rio ou sauna por 24 horas.`,`• Evite exposição solar direta por no mínimo 72 horas; utilize protetor solar com FPS mínimo de 50 e repasse de 3 em 3 horas.
• Na primeira semana, não utilize esfoliantes físicos; eles podem lesionar a pele.
• Lavar o local com água morna e sabonete líquido neutro.
• Para potencializar os resultados, é fundamental manter a pele hidratada e aumentar a ingestão de água.`),clauses:[],questions:[],procedureKeys:['cleansing'],signatureAreas:[],active:true},
 {id:'tpl-post-guidance-intradermotherapy',version:2,name:'Cuidados pós — Intradermoterapia',category:'post-guidance',description:'Folha de cuidados pós-procedimento da intradermoterapia/mesoterapia.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:cuidadosBody('Intradermoterapia',`• Após o procedimento, é normal inchaço, vermelhidão e desconforto por cerca de 48h a 72h.
• Não realizar exercícios físicos logo após; aguardar 24 horas.
• Não entrar em piscina, mar, banheira, rio ou sauna por 24 horas.`,`• Em alguns casos, pode ocorrer a formação de hematomas, que desaparecerão em torno de 1 a 2 semanas.
• Evite se expor ao sol; utilize filtro solar e repasse de 3 em 3 horas (principalmente se houver hematomas, pode manchar a pele).
• Podem ocorrer: vermelhidão, pequenos hematomas e inchaço.
• Lavar o local com água morna e sabonete líquido neutro.
• Em caso de incômodo, podem ser feitas compressas com gelo.`),clauses:[],questions:[],procedureKeys:['intradermotherapy'],signatureAreas:[],active:true},
 {id:'tpl-post-guidance-hair',version:2,name:'Cuidados pós — Tratamento capilar',category:'post-guidance',description:'Folha de cuidados pós-procedimento do tratamento capilar.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:cuidadosBody('Tratamento capilar',`• Não lavar o cabelo por 24 horas.
• Evitar contato com pelo de animais e barba.
• Evitar exposição solar nos 3 primeiros dias.
• Não entrar em piscina, mar, banheira, rio ou sauna por 24 horas.`,`• Após o procedimento, é normal inchaço, dor ao toque e desconforto por cerca de 24h a 48h.
• Neste período, é crucial evitar a exposição solar.
• Para se obterem resultados satisfatórios, são necessárias várias sessões, a serem determinadas de acordo com o desempenho do organismo tratado, da genética e do bem-estar geral da paciente.`),clauses:[],questions:[],procedureKeys:['hair'],signatureAreas:[],active:true},
 {id:'tpl-post-guidance-microneedling',version:2,name:'Cuidados pós — Microagulhamento',category:'post-guidance',description:'Folha de cuidados pós-procedimento do microagulhamento.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:cuidadosBody('Microagulhamento',`• Não lavar o local por 4 horas.
• Evitar contato com pelo de animais e barba.
• Evitar exposição solar nos 3 primeiros dias.
• Não entrar em piscina, mar, banheira, rio ou sauna por 24 horas.`,`• Utilizar fórmula pós-procedimento conforme orientado.
• Evite se expor ao sol; utilize filtro solar e repasse de 3 em 3 horas.
• Suspender qualquer cosmético que contenha ácidos em sua formulação por 15 dias, ou conforme orientação da Dra. Geane.
• Cuidado com a ventilação de veículos anteriormente expostos ao sol por longo período.
• Sua pele foi lesionada; ela precisa de cuidados para se recuperar bem.`),clauses:[],questions:[],procedureKeys:['microneedling'],signatureAreas:[],active:true},
 {id:'tpl-post-guidance-peeling',version:2,name:'Cuidados pós — Peeling químico',category:'post-guidance',description:'Folha de cuidados pós-procedimento do peeling químico.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:cuidadosBody('Peeling químico',`• Lavar o local com sabonete neutro no horário indicado.
• Evitar contato com pelo de animais e barba.
• Utilizar fórmula pós-procedimento conforme orientado.
• Não entrar em piscina, mar, banheira, rio ou sauna por 24 horas.`,`• Evite se expor ao sol; utilize filtro solar e repasse de 3 em 3 horas.
• Evite exposição a fontes de calor (banho quente, secador com fluxo voltado para a pele, sauna, fogão, forno).
• A pele pode descamar em graus variáveis (brando, dificilmente perceptível, ou descamação intensa e contínua), dependendo do tratamento realizado e das condições da pele antes do procedimento. A descamação pode persistir por até duas semanas; não puxe a pele.
• As áreas tratadas podem ficar sensíveis, tensas ou secas, e podem parecer rosadas, vermelhas e ligeiramente inflamadas.
• Depilação com laser só após 30 dias da última aplicação do tratamento.
• Depilação com cera só estará liberada após 15 dias da última aplicação.
• Durante o tratamento com peeling, é liberada a depilação apenas com pinça.
• Depilação com linha somente em áreas onde não houver descamação.`),clauses:[],questions:[],procedureKeys:['peeling'],signatureAreas:[],active:true},
 {id:'tpl-post-guidance-filler',version:2,name:'Cuidados pós — Preenchimento',category:'post-guidance',description:'Folha de cuidados pós-procedimento do preenchimento.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:cuidadosBody('Preenchimento',`• Não massagear o local por 15 dias, evitando que o produto desloque.
• No preenchimento labial, não beijar por 2 dias e evitar usar canudinho.
• Não realizar exercícios físicos logo após; aguardar 8 horas.
• Não entrar em piscina, mar, banheira, rio ou sauna por 24 horas.`,`• Evite se expor ao sol; utilize filtro solar e repasse de 3 em 3 horas (principalmente se houver hematomas, pode manchar a pele).
• Podem ocorrer: vermelhidão, pequenos hematomas e inchaço.
• Lavar o local com água morna e sabonete líquido neutro.
• Em caso de incômodo, podem ser feitas compressas com gelo.
• Para potencializar os resultados, é fundamental manter a pele hidratada e aumentar a ingestão de água.`),clauses:[],questions:[],procedureKeys:['filler'],signatureAreas:[],active:true},
 {id:'tpl-post-guidance-peim',version:2,name:'Cuidados pós — PEIM',category:'post-guidance',description:'Folha de cuidados pós-procedimento do PEIM (escleroterapia).',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:cuidadosBody('PEIM',`• Não depilar as pernas 24 horas antes e 24 horas depois da sessão.
• Evitar atividade física até 24 horas depois.
• Não tomar banho quente até 24 horas depois.`,`• Evitar exposição a qualquer fonte de calor, principalmente nas primeiras 24 horas.
• Em caso de hematomas, utilizar 2 vezes ao dia pomada (Trombofob gel, Topcoide gel, Hirudoid ou Reparil) enquanto houver hematomas.
• Não se expor ao sol sem o uso de protetor solar com fator maior ou igual a 30, de 3 em 3 horas, durante todo o tratamento ou enquanto houver hematomas.`),clauses:[],questions:[],procedureKeys:['peim'],signatureAreas:[],active:true},
 {id:'tpl-post-guidance-hydration-detox',version:2,name:'Cuidados pós — Hidratação profunda e detox (novo, para aprovação)',category:'post-guidance',description:'NOVO — texto proposto no padrão harmonizado, aguardando aprovação da Geane. Folha de cuidados pós-procedimento da hidratação profunda e detox de pele.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:cuidadosBody('Hidratação profunda e detox de pele',`• Evitar maquiagens por 12 horas; caso utilize, retirar bem.
• Evite cutucar e colocar as mãos no rosto.
• Não entrar em piscina, mar, banheira, rio ou sauna por 24 horas.`,`• Evite se expor ao sol; utilize filtro solar todos os dias e repasse de 3 em 3 horas.
• Podem ocorrer: vermelhidão transitória, sensação de calor ou formigamento local e descamação leve.
• Lavar o local com água morna e sabonete líquido neutro.
• Para potencializar os resultados, é fundamental manter a pele hidratada e aumentar a ingestão de água.`),clauses:[],questions:[],procedureKeys:['hydration-detox'],signatureAreas:[],active:true},
 // ── Orientações pré-procedimento (mantida, harmonizada) ────────────
 {id:'tpl-pre-guidance-botox',version:3,name:'Orientações pré-procedimento — Toxina botulínica',category:'pre-guidance',description:'Orientações antes da aplicação de toxina botulínica.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:`Toxina botulínica — Orientações pré-procedimento

Estas orientações complementam o termo de consentimento (TCLE) do procedimento.

• Evite anti-inflamatórios e álcool nas 24 horas anteriores.
• Informe o uso de medicamentos, especialmente relaxantes musculares e antibióticos.
• Chegue com a pele limpa, sem maquiagem na região.
• Avise a clínica se estiver grávida, amamentando ou com infecção/inflamação nos locais de aplicação.

${DOC_CUIDADOS_RODAPE}`,clauses:[],questions:[],procedureKeys:['botox'],signatureAreas:[],active:true},
 // ── Contrato geral adaptável ────────────────────────────────────────
 {id:'tpl-contract',version:6,name:'Contrato de prestação de serviços estéticos',category:'contract',description:'Contrato consolidado (Geane, 29/12/2026) — quadro-resumo preenchido pela contratação, forma de pagamento e condições específicas editáveis por contrato na conferência antes do envio.',header:DOC_HEADER,footer:DOC_FOOTER,logoText:DOC_LOGO,body:`CONTRATO DE PRESTAÇÃO DE SERVIÇOS ESTÉTICOS

QUADRO-RESUMO DA CONTRATAÇÃO

Paciente: {{name}}
CPF: {{cpf}}
Data de nascimento: {{birthDate}}
Telefone: {{phone}}
E-mail: {{email}}
Endereço: {{address}}
Contratada: {{clinicName}}
CNPJ: {{clinicCnpj}}
Profissional responsável: {{professionalName}}
Registro profissional: {{professionalRegistration}}
Contratação: {{contractTitle}}
Serviços contratados: {{contractedItems}}
Data da contratação: {{contractedOn}}
Validade das sessões: {{sessionValidity}}
Valor total antes do desconto: {{total}}
Desconto: {{discount}}
Valor final contratado: {{finalAmount}}
Forma e condições de pagamento: {{paymentTerms}}
Condições específicas da contratação: {{specificConditions}}

CLÁUSULA 1ª – DO OBJETO
O presente contrato tem por objeto os serviços estéticos descritos no quadro-resumo, que integra este instrumento. A CONTRATADA disponibilizará profissionais habilitados e regularmente inscritos nos respectivos conselhos, observadas as normas técnicas, sanitárias e éticas aplicáveis.
§1º. Este contrato aplica-se à prestação de serviços estéticos contratados de forma avulsa, em pacotes de procedimentos ou em programas de recorrência, conforme a modalidade, os serviços e as condições descritos no quadro-resumo da contratação.
§2º. O planejamento e os intervalos têm caráter orientativo e podem ser adaptados por indicação da profissional, considerando avaliação, evolução e segurança. Mudanças no objeto contratado, número de sessões ou preço dependem de concordância expressa das partes, formalizada por aditivo. Procedimentos adicionais não serão cobrados sem autorização prévia.
§3º. A ficha de anamnese, o prontuário, o termo de consentimento livre e esclarecido (TCLE) específico de cada procedimento e as orientações de cuidados complementam este contrato. A assinatura deste instrumento não substitui a avaliação individual ou o TCLE. A autorização para divulgação de imagem é independente e facultativa.

CLÁUSULA 2ª – DAS OBRIGAÇÕES DO(A) CONTRATANTE
I. Informar de forma completa e atualizada o histórico de saúde, doenças, alergias, medicamentos, tratamentos anteriores e alterações relevantes à segurança.
II. Comparecer aos atendimentos e retornos agendados, informar impedimentos e observar as regras de remarcação deste contrato. Manter os dados de contato atualizados para receber comunicações sobre os atendimentos.
III. Seguir as orientações pré e pós-procedimento recebidas, inclusive os cuidados domiciliares, quando aplicáveis.
IV. Comunicar prontamente sintomas, eventos adversos ou intercorrências à clínica pelos canais oficiais.
V. Cumprir as condições financeiras pactuadas, sem prejuízo dos direitos previstos em lei.

CLÁUSULA 3ª – DAS OBRIGAÇÕES DA CONTRATADA
I. Realizar avaliação individual, esclarecer indicações, riscos, benefícios, limitações, alternativas e contraindicações antes de cada procedimento, e colher o consentimento específico.
II. Utilizar técnicas, ambiente, equipamentos e produtos adequados e regularizados quando exigido, dentro da habilitação profissional.
III. Acompanhar a evolução clínica, prestar assistência e orientar ou encaminhar o(a) CONTRATANTE quando houver necessidade clínica, inclusive em intercorrências.
IV. Reorganizar o cronograma por razões técnicas ou de segurança sem penalizar o(a) CONTRATANTE por adiamento de responsabilidade da clínica ou clinicamente indicado.
V. Manter registros fidedignos, protegidos e atualizados, fornecer acesso aos documentos nos termos da legislação e entregar cópia do contrato e dos termos assinados.
VI. Dar informações claras sobre os serviços e valores antes da contratação e sobre eventual alteração proposta.
VII. Registrar os atendimentos e procedimentos efetivamente prestados no prontuário, com identificação da profissional responsável. A clínica poderá solicitar à paciente a confirmação do comparecimento e do serviço realizado, sem que essa confirmação represente declaração de satisfação com o resultado ou renúncia a direitos.

CLÁUSULA 4ª – DOS RESULTADOS E LIMITAÇÕES
Procedimentos estéticos envolvem respostas individuais e limitações que serão explicadas em avaliação e no TCLE. Características biológicas, envelhecimento, condições clínicas e adesão às orientações podem influenciar a evolução. Não se promete resultado estético exato, durabilidade fixa ou ausência de intercorrências.
§1º. A insatisfação exclusivamente subjetiva, isoladamente considerada, não significa falha do serviço nem gera restituição automática. Isso não afasta os direitos legais quando houver defeito do serviço, descumprimento da oferta, dano ou falha de informação.
§2º. A clínica avaliará eventuais intercorrências, orientará o acompanhamento e proporá medidas clinicamente indicadas. Caso seja constatada falha na prestação do serviço pela clínica, serão respeitados os direitos previstos em lei, sem cobrança indevida ao(à) CONTRATANTE. Nenhum procedimento corretivo será imposto contra sua vontade.
§3º. Em situações que indiquem urgência ou emergência, o(a) CONTRATANTE deverá procurar assistência de urgência adequada, sem depender exclusivamente de resposta pelo WhatsApp. A clínica continuará prestando a orientação e assistência que lhe competirem.

CLÁUSULA 5ª – DO PAGAMENTO E DA LIBERAÇÃO DOS SERVIÇOS
I. O preço, os descontos, a forma de pagamento e os vencimentos, quando aplicáveis, são os definidos no quadro-resumo. Nos pacotes e clubes, o parcelamento é uma forma de pagamento do conjunto contratado e não corresponde necessariamente à compra de um procedimento por mês.
II. Nos clubes e demais contratações com pagamentos mensais ou diretamente à clínica, a liberação dos serviços seguirá as condições expressamente descritas no quadro-resumo. Quando houver liberação por valor quitado, considera-se o pagamento acumulado, descontando-se os valores dos serviços já utilizados. A realização dos procedimentos depende de avaliação clínica e do planejamento individualizado.
III. Nos pagamentos por cartão de crédito convencional, à vista ou parcelado, os serviços abrangidos pela transação aprovada serão considerados financeiramente quitados perante a clínica para fins de liberação. O pagamento das parcelas na fatura do cartão não condiciona a realização desses serviços. Quando houver outra forma de pagamento combinada, a parte restante seguirá as condições do quadro-resumo.
IV. Em caso de atraso de pagamento devido à clínica, poderá incidir multa de 2% sobre a parcela vencida e juros simples de 1% ao mês, calculados proporcionalmente aos dias de atraso, observados os limites legais.
V. Enquanto houver pagamento vencido e não regularizado, a clínica poderá suspender a liberação de serviços eletivos vinculados a valores não quitados. Não serão impedidos os serviços já pagos e liberados, nem a assistência clinicamente necessária. Após a regularização, serão restabelecidas as condições contratadas.
VI. Persistindo atraso superior a 30 dias, os valores vencidos e efetivamente devidos à clínica poderão ser encaminhados para cobrança e eventual inscrição em cadastros de proteção ao crédito, observadas as exigências legais. Não serão inscritos valores não vencidos, cancelados ou indevidos. Em caso de cancelamento, o saldo será recalculado antes de qualquer cobrança.

CLÁUSULA 6ª – DO AGENDAMENTO, REMARCAÇÕES, FALTAS E RETORNOS

I. Os atendimentos serão agendados de comum acordo, observando a disponibilidade da clínica, o planejamento individualizado e os intervalos clinicamente indicados.
II. As solicitações de cancelamento ou remarcação deverão ser realizadas com antecedência mínima de 24 horas, ressalvadas situações justificadas. Atrasos que comprometam a realização adequada e segura do procedimento poderão exigir novo agendamento.
III. O não comparecimento ou cancelamento fora do prazo será registrado como ausência, nunca como procedimento realizado. Poderá haver cobrança proporcional pela reserva do horário somente quando o valor ou critério tiver sido previamente informado e aceito nas condições específicas do quadro-resumo. Na ausência dessa previsão, não haverá cobrança. Serão consideradas situações justificadas e de força maior.
IV. Quando houver contraindicação ou necessidade de adiamento por indicação profissional ou responsabilidade da clínica, o atendimento será reorganizado sem prejuízo ao(à) CONTRATANTE.
V. Alguns procedimentos incluem retorno programado. Os retornos incluídos fazem parte da oferta contratada, e sua finalidade e prazo serão especificados no respectivo Termo de Consentimento Livre e Esclarecido (TCLE), antes do procedimento. O retorno destina-se ao acompanhamento da evolução clínica, podendo consistir exclusivamente em avaliação profissional, orientações e registros fotográficos ou documentais para o prontuário. Sua realização não implica obrigatoriedade de aplicação complementar ou de novo procedimento, os quais dependerão de indicação clínica e das condições contratadas.
VI. Quando houver retorno programado, o(a) CONTRATANTE deverá comparecer dentro do prazo estabelecido no TCLE. Na hipótese de não comparecimento, serão oferecidas, sempre que possível, alternativas de agendamento dentro do período previsto. O encerramento do prazo do retorno programado não afasta o dever de assistência da CONTRATADA diante de intercorrências ou necessidades clínicas.

CLÁUSULA 7ª – DA VIGÊNCIA, SUSPENSÃO E REORGANIZAÇÃO
I. O prazo de validade é o indicado no quadro-resumo, tendo como padrão 1 ano contado da contratação, salvo prazo expressamente pactuado. Os procedimentos devem observar os intervalos clínicos, a segurança e a disponibilidade de agenda.
II. A clínica oferecerá possibilidade razoável de atendimento durante a validade e informará, pelos canais cadastrados, o término próximo quando houver saldo não utilizado. Se o atraso decorrer da clínica ou de indicação clínica, o prazo será prorrogado ou suspenso pelo período necessário, conforme registro escrito.
III. Em gestação, alteração de saúde ou contraindicação, as partes registrarão a suspensão e o novo cronograma. O prazo voltará a correr quando houver possibilidade clínica de retomada, conforme avaliação e acordo. A paciente poderá, alternativamente, solicitar conversão do saldo não utilizado em crédito para outros serviços clinicamente indicados ou cancelamento nos termos da cláusula 8ª.
IV. A validade não será prorrogada automaticamente por falta de comparecimento ou por adiamento solicitado pelo(a) CONTRATANTE sem motivo clínico. Encerrado o prazo, eventual saldo não utilizado será apurado considerando os atendimentos disponibilizados, o motivo da não realização e as condições de cancelamento da cláusula 8ª, sem perda automática de valores pagos. Não haverá renovação automática sem aceite expresso de nova contratação.

CLÁUSULA 8ª – DO CANCELAMENTO E REEMBOLSO
I. O pedido de cancelamento, total ou parcial, deverá ser realizado por escrito pelos canais oficiais da clínica. A clínica confirmará o recebimento e informará o cálculo do saldo.
II. Em caso de cancelamento total, para calcular o valor a devolver, serão descontados dos valores efetivamente pagos os procedimentos já realizados, pelos valores definidos na contratação, e eventuais valores já devolvidos. No cancelamento parcial, o reembolso será limitado à parte efetivamente paga dos serviços cancelados e ainda não realizados, preservando os valores e as condições dos serviços que permanecerem contratados. A clínica apresentará o demonstrativo do cálculo.
III. Nos pagamentos por cartão de crédito convencional, o cálculo considerará o valor da transação aprovada, independentemente da quantidade de parcelas que o(a) CONTRATANTE já tenha pago na fatura. Nos pagamentos recorrentes ou diretamente à clínica, serão considerados somente os valores efetivamente quitados. Não será devolvido valor que não tenha sido pago.
IV. Em caso de desistência voluntária antes da conclusão dos serviços, será descontada multa compensatória de 10% (dez por cento), exclusivamente sobre o saldo a devolver, para compensar os custos administrativos e operacionais da contratação. A multa não incidirá sobre valores ainda não pagos e não será cobrada quando não houver saldo a restituir. Não será acumulada com outras cobranças destinadas a cobrir os mesmos custos.
V. O reembolso será providenciado em até 30 (trinta) dias da solicitação, respeitados os prazos menores previstos em lei. Nas compras por cartão, será solicitado o estorno total ou parcial da transação original. Quando o estorno não for possível, inclusive por término do prazo da operadora, a devolução poderá ser realizada via Pix, mediante acordo por escrito com o(a) titular do pagamento, conforme as regras do meio de pagamento, com entrega do comprovante.
VI. As cobranças futuras devidas diretamente à clínica referentes aos serviços cancelados serão interrompidas ou ajustadas. Os valores legitimamente devidos por procedimentos já realizados permanecem exigíveis, inclusive se houver contestação ou estorno da compra, após a devida apuração. O cancelamento será documentado por termo de cancelamento ou aditivo, sem impedir o recebimento da solicitação.
VII. Em caso de gestação ou condição de saúde que impeça a continuidade do tratamento, o(a) CONTRATANTE poderá optar pela suspensão do plano, uso do saldo em outros procedimentos clinicamente indicados ou cancelamento. Quando o serviço não puder ser realizado por contraindicação clínica comprovada ou por indicação da própria clínica, sem responsabilidade do(a) CONTRATANTE, o saldo correspondente aos serviços não realizados será devolvido sem multa, se essa for sua opção.
VIII. Mediante acordo com a clínica, o saldo dos procedimentos não realizados poderá ser convertido em crédito ou transferido a terceiro, respeitadas as condições clínicas e a privacidade das pessoas envolvidas.
IX. A multa não será aplicada em caso de descumprimento do contrato pela clínica ou nas demais situações em que a legislação assegure restituição integral. Nas contratações realizadas fora do estabelecimento, quando aplicável o direito de arrependimento de 7 dias, os valores pagos serão devolvidos integralmente, de imediato e sem retenções, nos termos do art. 49 do Código de Defesa do Consumidor.
X. A insatisfação subjetiva com o resultado estético ou a ocorrência de reações previsíveis, previamente informadas no TCLE, não caracteriza, por si só, falha na prestação do serviço. Eventuais reclamações serão analisadas individualmente, com base no contrato, no prontuário e nos registros do atendimento, sem limitar os direitos previstos em lei.

CLÁUSULA 9ª – DOS REGISTROS CLÍNICOS E DA PROTEÇÃO DE DADOS PESSOAIS
I. Dados cadastrais, informações de saúde, prontuário, registros fotográficos ou audiovisuais clinicamente necessários, documentos assinados e dados de pagamento serão tratados de acordo com suas finalidades: identificação, avaliação, atendimento, acompanhamento, documentação, cumprimento de obrigações legais, pagamentos e exercício regular de direitos. O tratamento observará a Lei 13.709/2018 (LGPD), utilizando as bases legais adequadas a cada finalidade e, para dados sensíveis de saúde, as hipóteses do art. 11 aplicáveis, inclusive tutela da saúde, obrigação legal e exercício regular de direitos.
II. A clínica manterá medidas de segurança e acesso restrito a pessoas autorizadas, com compartilhamento apenas quando necessário e autorizado pela legislação, inclusive prestadores indispensáveis ao funcionamento do sistema, assinatura ou pagamento.
III. O prontuário, inclusive os documentos que o integram, será conservado pelo prazo mínimo legal de 20 anos contados do último registro, conforme a Lei 13.787/2018, ressalvados prazos específicos, obrigações legais e situações que exijam conservação por período maior.
IV. Registros de imagem realizados para acompanhamento clínico não autorizam divulgação. O uso de imagem para publicidade depende de autorização específica, separada, facultativa, informada e delimitada quanto à finalidade, meio e prazo, sem condicionar o atendimento. A autorização poderá ser revogada para usos futuros, respeitadas as obrigações legais.
V. O(A) CONTRATANTE poderá solicitar informações sobre o tratamento de seus dados, acesso, correção e demais direitos nos limites legais, inclusive exclusão quando cabível, pelo canal de privacidade: {{clinicEmail}}.

CLÁUSULA 10ª – DA ASSINATURA E ENTREGA DE DOCUMENTOS
O contrato poderá ser assinado em papel ou eletronicamente, inclusive pelo EstetikSign, mediante procedimento que permita identificar os signatários, registrar o aceite e verificar a integridade do documento, conforme a legislação aplicável. As partes admitem o uso de meios eletrônicos idôneos de comprovação de autoria e integridade, conforme art. 10, §2º, da MP 2.200-2/2001.
§1º. A clínica conservará a versão assinada e os registros de aceite vinculados a ela e disponibilizará cópia íntegra ao(à) CONTRATANTE, inclusive impressa quando necessário.
§2º. Nenhuma alteração posterior substituirá silenciosamente o documento assinado. Qualquer mudança deverá ser formalizada mediante novo documento ou termo aditivo aceito pelas partes.

CLÁUSULA 11ª – DAS DISPOSIÇÕES FINAIS
O(A) CONTRATANTE declara ter tido acesso ao conteúdo do contrato, ao quadro-resumo e às condições financeiras antes de aceitar, com oportunidade para esclarecer dúvidas. A assinatura deste contrato não substitui a informação clínica e o consentimento específico de cada procedimento.
Em caso de questão não prevista, serão observadas a legislação aplicável, a boa-fé e a proteção dos direitos das partes. Nenhuma cláusula será interpretada como renúncia a direitos indisponíveis do(a) consumidor(a) ou exoneração indevida de responsabilidade.

CLÁUSULA 12ª – DO FORO
Eventuais divergências poderão ser resolvidas por acordo entre as partes ou pelo Judiciário. A comarca de Viçosa/MG poderá ser utilizada quando legalmente competente, respeitado o direito do(a) consumidor(a) de recorrer ao foro de seu domicílio, quando aplicável.

E, de comum acordo, as partes firmam o presente contrato.

______________________________________
CONTRATANTE – {{name}}

______________________________________
CONTRATADA – {{clinicName}}
Representante: {{professionalName}}`,clauses:[],questions:[],procedureKeys:[],signatureAreas:DOC_SIGNATURES,active:true},
];
function defaultDocumentTemplates(){
 return DEFAULT_DOCUMENT_TEMPLATES.map(row=>({...validateDocumentTemplate(row),id:row.id,version:row.version}));
}

// Anexar arquivo ao modelo (Geane 12/12/2026): o texto de um arquivo .txt,
// .md ou .docx (Word) vira o "Texto do modelo", para a clínica aproveitar
// os contratos, termos e anamneses que já tem prontos sem redigitar. O
// arquivo é lido no navegador e só o texto entra no modelo — nada do
// arquivo é guardado. PDF ainda não é lido automaticamente (o texto de um
// PDF não dá para extrair sem biblioteca externa, e o sistema não carrega
// scripts de fora): nesse caso a Geane manda o PDF no chat.
// O .docx é um zip: lê o diretório central, descompacta word/document.xml
// (deflate) e tira o texto dos parágrafos (<w:t>), sem depender de
// biblioteca externa. Função pura e assíncrona: dá para testar em Node.
const MODEL_FILE_LIMIT=2*1024*1024;
const MODEL_FILE_BODY_LIMIT=200000;
function checkModelFileText(text){
 const clean=String(text||'').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
 if(!clean)fail('Não encontrei texto neste arquivo.');
 if(clean.length>MODEL_FILE_BODY_LIMIT)fail('O texto do arquivo passa de 200 mil caracteres. Divida o arquivo em partes menores.');
 return clean;
}
function docxXmlToText(xml){
 const decode=text=>text.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&#(\d+);/g,(_,code)=>String.fromCodePoint(Number(code))).replace(/&#x([0-9a-fA-F]+);/g,(_,code)=>String.fromCodePoint(parseInt(code,16))).replace(/&amp;/g,'&');
 const lines=String(xml||'').split(/<\/w:p>/i).map(part=>{
  let text='';
  part.replace(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab[^>]*\/>|<w:br[^>]*\/>/gi,(match,run)=>{
   if(run!==undefined)text+=decode(run);
   else if(/^<w:tab/i.test(match))text+='\t';
   else text+='\n';
   return match;
  });
  return text;
 });
 return lines.join('\n\n').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}
async function extractDocxText(buffer){
 if(buffer.byteLength<22)fail('Não foi possível ler este arquivo Word.');
 const view=new DataView(buffer);
 let eocd=-1;
 for(let i=buffer.byteLength-22;i>=Math.max(0,buffer.byteLength-65557);i--){if(view.getUint32(i,true)===0x06054b50){eocd=i;break;}}
 if(eocd<0)fail('Não foi possível ler este arquivo Word.');
 const entries=view.getUint16(eocd+10,true);
 let offset=view.getUint32(eocd+16,true),xml=null;
 for(let n=0;n<entries;n++){
  if(offset+46>buffer.byteLength||view.getUint32(offset,true)!==0x02014b50)break;
  const method=view.getUint16(offset+10,true),compressedSize=view.getUint32(offset+20,true);
  const nameLength=view.getUint16(offset+28,true),extraLength=view.getUint16(offset+30,true),commentLength=view.getUint16(offset+32,true);
  const localOffset=view.getUint32(offset+42,true);
  const entryName=new TextDecoder().decode(new Uint8Array(buffer,offset+46,nameLength));
  offset+=46+nameLength+extraLength+commentLength;
  if(entryName!=='word/document.xml')continue;
  if(localOffset+30>buffer.byteLength||view.getUint32(localOffset,true)!==0x04034b50)fail('Não foi possível ler este arquivo Word.');
  const dataStart=localOffset+30+view.getUint16(localOffset+26,true)+view.getUint16(localOffset+28,true);
  if(dataStart+compressedSize>buffer.byteLength)fail('Não foi possível ler este arquivo Word.');
  let bytes=new Uint8Array(buffer,dataStart,compressedSize);
  if(method===8){
   if(typeof DecompressionStream==='undefined')fail('Este navegador não consegue ler arquivos Word. Envie um .txt ou mande o arquivo no chat.');
   const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
   bytes=new Uint8Array(await new Response(stream).arrayBuffer());
  }else if(method!==0)fail('Não foi possível ler este arquivo Word.');
  xml=new TextDecoder().decode(bytes);
  break;
 }
 if(!xml)fail('Não encontrei o texto neste arquivo Word.');
 return docxXmlToText(xml);
}
async function extractModelFileText(file){
 if(!file||typeof file.name!=='string'||!(file.arrayBuffer instanceof ArrayBuffer))fail('Escolha um arquivo .txt, .md ou .docx.');
 if(file.arrayBuffer.byteLength>MODEL_FILE_LIMIT)fail('O arquivo deve ter até 2 MB.');
 const name=file.name.toLowerCase();
 if(name.endsWith('.txt')||name.endsWith('.md'))return checkModelFileText(new TextDecoder('utf-8',{fatal:false}).decode(file.arrayBuffer));
 if(name.endsWith('.docx'))return checkModelFileText(await extractDocxText(file.arrayBuffer));
 fail('Envie um arquivo .txt, .md ou .docx. PDF ainda não é lido automaticamente — envie o PDF no chat que eu crio o modelo para você.');
}

  globalThis.GeaneDocumentsLib = {
    // Internos, usados pelo lib Node (hash, assinatura, link remoto).
    own,
    fail,
    uuid,
    string,
    required,
    day,
    optionalDay,
    decimal,
    stable,
    plain,
    optionalText,
    maskDocument,
    moneyBRL,
    fmtDay,
    formatFieldValue,
    DOCUMENT_CATEGORIES,
    DOCUMENT_CATEGORY_IDS,
    documentCategoryLabel,PROCEDURE_LABELS,normalizeProcedureKey,procedureLabel,
    DOCUMENT_STATUSES,
    DOCUMENT_STATUS_IDS,
    documentStatusLabel,
    documentDisplayStatusLabel,pendingSignatoryRoles,professionalSignaturePending,
    DOCUMENT_PENDING_STATUSES,
    DOCUMENT_SIGNABLE_STATUSES,
    IMAGE_PURPOSES,
    imagePurposeLabel,
    IMAGE_PURPOSE_QUESTIONS,
    imagePurposeQuestion,
    IMAGE_CLINICAL_MANDATORY,
    IMAGE_AUTHORIZATION_STATES,
    SIGNATORY_ROLES,
    signatoryRoleLabel,
    SIGNATURE_MODALITIES,
    signatureModalityLabel,
    isEmptySignaturePlaceLine,stripEmptySignaturePlaceLines,documentDisplayBody,formatSignatureDateTime,signaturePlaceLabel,signatureEvidenceLines,documentSignatureBlockText,
    DOCUMENT_FIELD_SOURCES,
    DOCUMENT_FIELD_LABELS,
    documentTemplateFields,
    resolveDocumentFields,
    renderDocumentBody,
    validateDocumentTemplate,
    defaultDocumentTemplates,
    extractModelFileText,
    MODEL_FILE_LIMIT,
    buildContractDocument,groupContractControlsByDay,whatsappHref,normalizeWhatsappPhone,CONTRACT_MANUAL_FIELDS,applyContractFieldLines,isDuplicateContractTitle,refreshLegacyContract,cleanSpecificConditions,
    detectManualFieldOccurrences,isManualFieldsTemplate,isManualFieldsDocument,manualFieldLabel,buildManualFieldsDocument,applyManualFields,
    PARTIAL_CONTRACT_CLAUSE,
    buildAddendumDocument,
    suggestConsentTerms,duplicateDocumentKey,duplicateDocumentGroups,dedupedCycleDocuments,DOCUMENT_DEDUP_UNSIGNED_STATUSES,DOCUMENT_DELETE_UNSIGNED_STATUSES,deletableUnsignedDocument,
    addOneYear,
    documentSignedOn,
    annualDocumentStatus,
    annualDocumentCycle,
    ANAMNESIS_ALERT_FIELDS,
    validateAnamnesisResponses,
    anamnesisAlertsFromResponses,clinicalAlertsFromResponses,
    validateOrientationDelivery,
    validateImageAuthorization,
    IMAGE_TERM_OPTIONS,imageTermLabel,imageTermExpiresOn,markImageTermBody,buildImageAuthorizationDocument,imageAuthorizationStatus,
    validatePatientDocument,
    validateSignatureSession,
    consumeRemoteLink,
    remoteLinkExpired,
    documentPendingItems,
    SIGNATURE_PENDING_KINDS,
    HISTORICAL_DOCUMENT_CATEGORIES,
    HISTORICAL_DOCUMENT_CATEGORY_IDS,
    historicalDocumentCategoryLabel,
    HISTORICAL_SOURCE_SYSTEMS,
    HISTORICAL_SOURCE_SYSTEM_IDS,
    historicalSourceSystemLabel,
    HISTORICAL_SIGNATURE_STATUSES,
    historicalSignatureStatusLabel,
    HISTORICAL_SIGNATURE_METHODS,
    historicalSignatureMethodLabel,
    HISTORICAL_METADATA_FIELDS,
    isHistoricalDocumentData,
    validateHistoricalDocumentMetadata,
    historicalDocumentDedupKeys,
    groupHistoricalDocuments,
    historicalCycleNotes,
    checkContractDivergences,
    validateDocumentAction,
  };
})();
