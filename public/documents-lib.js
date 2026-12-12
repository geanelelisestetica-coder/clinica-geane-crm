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
// Situações que ainda pedem alguma ação da equipe ou da paciente.
const DOCUMENT_PENDING_STATUSES=['awaiting-review','awaiting-fill','awaiting-signature','partially-signed','needs-update'];
const DOCUMENT_SIGNABLE_STATUSES=['awaiting-signature','partially-signed','reviewed','filled'];

// §14 — finalidades da autorização de uso de imagem, independentes entre si.
// A publicidade é facultativa: recusá-la nunca impede o atendimento.
const IMAGE_PURPOSES=[
 ['clinical','Registro e acompanhamento clínico'],
 ['social','Divulgação em redes sociais'],
 ['before-after','Antes e depois'],
 ['advertising','Materiais publicitários'],
 ['classes','Aulas'],
 ['scientific','Apresentações científicas'],
];
const imagePurposeLabel=id=>IMAGE_PURPOSES.find(([key])=>key===id)?.[1]||id;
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

// Campos dinâmicos (§6): de onde cada valor vem, sem recadastro.
const DOCUMENT_FIELD_SOURCES={
 patient:['name','cpf','document','birthDate','phone','email','legalGuardian'],
 clinic:['clinicName','clinicTradeName','clinicCnpj','clinicAddress','professionalName','professionalRegistration'],
 contract:['contractTitle','contractedItems','contractedOn','executionDeadline','total','discount','finalAmount','paymentMethod','installments','installmentAmount','dueDates','downPayment','courtesies','notContractedItems','objectives'],
 finance:['credits','barters','payerName','beneficiaryName'],
};
const DOCUMENT_FIELD_LABELS={
 name:'Nome da paciente',cpf:'CPF',document:'Documento de identificação',birthDate:'Data de nascimento',
 phone:'Telefone',email:'E-mail',legalGuardian:'Responsável legal',
 clinicName:'Razão social da clínica',clinicTradeName:'Nome comercial',clinicCnpj:'CNPJ',
 clinicAddress:'Endereço da clínica',professionalName:'Profissional responsável',professionalRegistration:'Registro profissional',
 contractTitle:'Contratação',contractedItems:'Serviços contratados',contractedOn:'Data da contratação',
 executionDeadline:'Prazo de execução',total:'Valor comercial',discount:'Descontos',finalAmount:'Valor final negociado',
 paymentMethod:'Forma de pagamento',installments:'Número de parcelas',installmentAmount:'Valor das parcelas',
 dueDates:'Vencimentos',downPayment:'Entrada',courtesies:'Cortesias',notContractedItems:'Não contratados',
 objectives:'Objetivos do tratamento',credits:'Créditos',barters:'Permutas',
 payerName:'Pagador',beneficiaryName:'Beneficiária',
};
const FIELD_PATTERN=/\{\{\s*([a-zA-Z]+)\s*\}\}/g;
const documentTemplateFields=body=>[...new Set([...String(body||'').matchAll(FIELD_PATTERN)].map(match=>match[1]))];
const moneyBRL=value=>Number(value||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const fmtDay=value=>{if(!value)return '';const [year,month,day]=String(value).slice(0,10).split('-');return year&&month&&day?day+'/'+month+'/'+year:String(value);};
const formatFieldValue=(key,value)=>{
 if(value===null||value===undefined||value==='')return '';
 if(key==='birthDate'||key==='contractedOn'||key==='executionDeadline')return fmtDay(value);
 if(['total','discount','finalAmount','downPayment','installmentAmount'].includes(key))return moneyBRL(value);
 if(key==='contractedItems'||key==='notContractedItems')return (Array.isArray(value)?value:[]).map(item=>`${item.name||item} (${item.quantity??1} ${item.unit||'un.'})`).join('; ');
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
 return {body:String(template?.body||'').replace(FIELD_PATTERN,(match,key)=>values[key]??''),missing};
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
function buildContractDocument({patient={},clinic={},contract={},planning=null,ledger=null,template=null,today}={}){
 const plannedItems=(planning?.items||[]).map(item=>({id:item.id||item.planItemId||item.name,name:item.name,quantity:Number(item.quantity||1),unit:item.unit||'un.',unitPrice:Number(item.unitPrice||0)}));
 const contractedItems=(contract?.items||contract?.terms?.items||[]).map(item=>{const planned=(planning?.items||[]).find(row=>String(row.id||row.planItemId||row.name)===String(item.id||item.planItemId||item.name)||row.name===item.name);return {id:item.id||item.planItemId||item.name,name:item.name,quantity:Number(item.quantity||planned?.quantity||1),unit:item.unit||planned?.unit||'un.',unitPrice:Number(item.unitPrice||item.quotedAmount||0)};});
 const plannedById=new Map(plannedItems.map(item=>[String(item.id),item]));
 const notContracted=plannedItems.filter(item=>{
  const contracted=contractedItems.find(row=>String(row.id)===String(item.id)||row.name===item.name);
  return !contracted||Number(contracted.quantity)<Number(item.quantity);
 }).map(item=>{
  const contracted=contractedItems.find(row=>String(row.id)===String(item.id)||row.name===item.name);
  return {...item,quantity:Number(item.quantity)-Number(contracted?.quantity||0)};
 });
 const partial=notContracted.length>0;
 const context={
  patient:{name:patient.name||'',cpf:patient.cpf||'',document:patient.document||'',birthDate:patient.birthDate||'',phone:patient.phone||'',email:patient.email||'',legalGuardian:patient.legalGuardian||''},
  clinic:{clinicName:clinic.name||'Clínica Geane',clinicTradeName:clinic.tradeName||'EstetikHub',clinicCnpj:clinic.cnpj||'',clinicAddress:clinic.address||'',professionalName:clinic.professionalName||'Dra. Geane Lelis',professionalRegistration:clinic.professionalRegistration||''},
  contract:{
   contractTitle:contract.title||'Contratação',
   contractedItems,contractedOn:contract.contractedOn||contract.purchaseOn||today||'',
   executionDeadline:contract.terms?.endOn||contract.endOn||'',
   total:contract.total??contract.amount??null,discount:contract.discount??0,
   finalAmount:contract.finalAmount??contract.amount??null,
   paymentMethod:contract.plannedPaymentMethod||ledger?.data?.paymentMethod||'',
   installments:ledger?.data?.installments??contract.installments??null,
   installmentAmount:ledger?.data?.installmentAmount??null,
   dueDates:ledger?.data?.dueDates||[],
   downPayment:ledger?.data?.downPayment??contract.downPayment??null,
   courtesies:(contract.courtesies||[]).map(item=>typeof item==='string'?item:item.name||''),
   notContractedItems:notContracted,objectives:planning?.objectives||[],
  },
  finance:{credits:[],barters:[],payerName:ledger?.data?.payerName||'',beneficiaryName:patient.name||''},
 };
 const rendered=template?renderDocumentBody(template,context):{body:'',missing:[]};
 return {
  category:'contract',title:`Contrato — ${context.contract.contractTitle}`,
  templateId:template?.id||null,templateVersion:template?.version||null,
  status:'awaiting-review',contractId:contract.id||null,
  fields:Object.fromEntries(Object.entries(context.contract).map(([key,value])=>[key,formatFieldValue(key,value)])),
  body:rendered.body,missingFields:rendered.missing,
  partial:{isPartial:partial,notContracted,clause:partial?PARTIAL_CONTRACT_CLAUSE:null,motive:null},
  executionDeadline:context.contract.executionDeadline||null,
  signatories:[{role:'patient',name:patient.name||'',document:patient.cpf||patient.document||'',status:'pending'},{role:'professional',name:context.clinic.professionalName,document:context.clinic.professionalRegistration,status:'pending'}],
  signatures:[],modality:null,verificationCode:null,hash:null,
  versionHistory:[],audit:[{on:today||null,by:'Sistema',action:'gerado',note:'Contrato gerado da contratação confirmada no Planejamento.'}],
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

// §12 — termos de consentimento necessários conforme os procedimentos
// contratados ou previstos; evita duplicados (mesmo modelo, mesmo
// procedimento, versão já assinada ou aguardando assinatura).
function suggestConsentTerms({contractedProcedureKeys=[],plannedProcedureKeys=[],templates=[],documents=[]}={}){
 const needed=new Set([...(contractedProcedureKeys||[]),...(plannedProcedureKeys||[])]);
 const signed=new Set();
 for(const row of documents||[]){
  const doc=row?.data||row;
  if(doc.category!=='consent'||!['signed','partially-signed','awaiting-signature'].includes(doc.status))continue;
  for(const key of doc.procedureKeys||[])signed.add(doc.templateId+':'+key);
 }
 return (templates||[])
  .filter(template=>template.category==='consent'&&template.active!==false)
  .flatMap(template=>(template.procedureKeys||[]).filter(key=>needed.has(key)&&!signed.has(template.id+':'+key)).map(key=>({templateId:template.id,templateVersion:template.version||null,procedureKey:key,templateName:template.name})));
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
  if(question.required&&!answered.has(question.id))fail(`Responda a pergunta obrigatória: ${question.text}`);
  if(question.dependsOn){
   const parent=responses.find(response=>response.questionId===question.dependsOn.questionId);
   const shown=parent&&String(parent.answer)===String(question.dependsOn.value);
   if(shown&&question.required&&!answered.has(question.id))fail(`Responda a pergunta obrigatória: ${question.text}`);
  }
 }
 return normalized;
}
function anamnesisAlertsFromResponses(responses=[]){
 const alerts={allergies:[],medications:[],conditions:[],incidents:[]};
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
 if(data.revokedOn!==undefined&&data.revokedOn!==null&&!day(data.revokedOn))fail('Confira a data da revogação.');
 optionalText(data,['notes','revokedReason'],2000);
 if(data.documentId!==undefined&&data.documentId!==null&&!uuid(data.documentId))fail('Confira o documento da autorização de imagem.');
 if(data.status!==undefined&&data.status!==null&&!['draft','pending','active','refused','expired','revoked'].includes(data.status))fail('Confira a situação da autorização de imagem.');
 if(data.signedBy!==undefined&&data.signedBy!==null&&!required(data.signedBy,240))fail('Confira quem assinou a autorização de imagem.');
 if(data.audit!==undefined&&!Array.isArray(data.audit))fail('Confira a auditoria da autorização de imagem.');
 return {purposes,version:data.version||1,signedOn:data.signedOn||null,documentId:data.documentId||null,revokedOn:data.revokedOn||null,revokedReason:data.revokedReason||'',notes:data.notes||'',status:data.status||'pending',signedBy:data.signedBy||'',audit:data.audit||[]};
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
 if(d.procedureIds!==undefined&&(!Array.isArray(d.procedureIds)||d.procedureIds.some(id=>!uuid(id))))fail('Confira os procedimentos vinculados.');
 if(d.appointmentId!==undefined&&d.appointmentId!==null&&!uuid(d.appointmentId))fail('Confira o agendamento vinculado.');
 if(d.ledgerId!==undefined&&d.ledgerId!==null&&!uuid(d.ledgerId))fail('Confira o parcelamento vinculado.');
 if(d.executionDeadline!==undefined&&d.executionDeadline!==null&&!day(d.executionDeadline))fail('Confira o prazo de execução.');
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
  ...(d.contractId?{contractId:d.contractId}:{}),
  ...(d.procedureIds?{procedureIds:d.procedureIds}:{}),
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
  ...(d.originalDocumentId?{originalDocumentId:d.originalDocumentId}:{}),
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
function documentPendingItems({documents=[],authorizations=[],anamnesis=null,contracts=[],plans=[],appointments=[],today}={}){
 const items=[];
 const docs=(documents||[]).filter(row=>!row.archived);
 const active=docs.filter(row=>!['cancelled','superseded','archived'].includes(row.data?.status));
 const byCategory=new Map();
 for(const row of active)byCategory.set(row.data.category,(byCategory.get(row.data.category)||[]).concat(row));
 const signedConsent=new Set(active.filter(row=>row.data.category==='consent'&&row.data.status==='signed').flatMap(row=>row.data.procedureKeys||[]));
 const contractedKeys=new Set();
 for(const contract of contracts||[])for(const item of contract.items||[])if(item.procedureKey)contractedKeys.add(item.procedureKey);
 for(const plan of plans||[])for(const item of plan.items||[])if(item.procedureKey)contractedKeys.add(item.procedureKey);
 // Anamnese ausente ou sem revisão recente.
 if(!anamnesis)items.push({kind:'anamnesis',label:'Anamnese ainda não preenchida',detail:'Preencha antes da próxima avaliação.',action:'anamnesis'});
 else if(anamnesis.data?.status==='awaiting-fill')items.push({kind:'anamnesis',label:'Anamnese aguardando preenchimento',detail:'O link ou o preenchimento presencial ainda não foi concluído.',action:'anamnesis'});
 else if(anamnesis.data?.status==='needs-update')items.push({kind:'anamnesis',label:'Anamnese necessita atualização',detail:'As informações mudaram desde o último preenchimento.',action:'anamnesis'});
 // Contrato sem assinatura.
 for(const row of byCategory.get('contract')||[]){
  if(['awaiting-signature','partially-signed','awaiting-review'].includes(row.data.status))items.push({kind:'contract',label:`Contrato sem assinatura — ${row.data.title}`,detail:'Revise e solicite a assinatura antes do próximo procedimento.',documentId:row.id,action:'sign'});
 }
 // Termos de consentimento necessários e ainda não assinados.
 for(const key of contractedKeys){
  if(!signedConsent.has(key))items.push({kind:'consent',label:`Termo de consentimento pendente — ${key}`,detail:'Identificado conforme os procedimentos contratados.',action:'consent'});
 }
 // Autorização de uso de imagem clínica pendente (a publicitária é opcional).
 const auth=(authorizations||[]).find(row=>!row.archived);
 if(!auth)items.push({kind:'image-authorization',label:'Autorização de uso de imagem não registrada',detail:'Registre as finalidades autorizadas e as recusadas.',action:'authorizations'});
 else if(auth.data?.purposes?.clinical==='pending')items.push({kind:'image-authorization',label:'Autorização de imagem clínica pendente',detail:'Defina se as fotografias podem ser usadas no registro clínico.',action:'authorizations'});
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
 return items;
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
 if(currentDeadline&&document.executionDeadline&&currentDeadline!==document.executionDeadline)divergences.push({field:'executionDeadline',label:'Prazo de execução mudou desde a emissão',current:fmtDay(currentDeadline),documented:fmtDay(document.executionDeadline)});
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
 if(action==='patient-document-addendum'){
  if(!uuid(body.originalDocumentId)||!Array.isArray(body.changes)||!body.changes.length)fail('Descreva as alterações do termo aditivo.');
  return {};
 }
 fail('Operação de documentos não encontrada.',404);
}

// §5 — modelos padrão da clínica, fonte única da verdade: os 7 modelos
// embutidos (contrato, 2 termos, autorização, 2 orientações) + as 3
// anamneses (geral, capilar e corporal — Geane, 11/12/2026). Ids estáveis
// para os documentos já gerados continuarem vinculados ao modelo. A
// lista de modelos salvos (personalizados ou edições dos padrão) vive no
// repositório de modelos; aqui ficam só os padrões, usados como base.
const DEFAULT_DOCUMENT_TEMPLATES=[
 {id:'tpl-contract',version:1,name:'Contrato de prestação de serviços estéticos',category:'contract',description:'',header:'Clínica Geane · EstetikHub',footer:'EstetikHub — Sua clínica, em um só lugar.',logoText:'EstetikHub',body:'Contrato de prestação de serviços estéticos\n\nContratante: {{name}} ({{document}}), doravante PACIENTE.\nContratada: {{clinicTradeName}} — {{clinicName}}, doravante CLÍNICA.\n\nServiços contratados: {{contractedItems}}.\nValor total: {{total}}.\nForma de pagamento: {{paymentMethod}}.\nParcelamento: {{installments}} parcelas de {{installmentAmount}}.\nPrazo de execução: até {{executionDeadline}}.\n\nO presente contrato registra os serviços efetivamente contratados nesta etapa. Serviços planejados e não contratados ({{notContractedItems}}) podem ser contratados depois, sem obrigação.',clauses:[{id:'c1',title:'Objeto',text:'Prestação dos serviços estéticos contratados, conforme o planejamento clínico aprovado.',optional:false},{id:'c2',title:'Prazo de execução',text:'Os serviços serão executados dentro do prazo de execução registrado, salvo reagendamento combinado.',optional:false},{id:'c3',title:'Cancelamento',text:'O cancelamento segue as condições combinadas na contratação, com registro por escrito.',optional:false},{id:'c4',title:'Substituição e transferência',text:'A substituição de procedimentos ou a transferência para outra pessoa segue avaliação clínica e registro por escrito.',optional:true},{id:'c5',title:'Obrigações da paciente',text:'Comparecer aos agendamentos, seguir as orientações pré e pós-procedimento e informar alterações de saúde.',optional:false}],questions:[],procedureKeys:[],active:true},
 {id:'tpl-consent-filler',version:1,name:'Termo de consentimento — Preenchimento com ácido hialurônico',category:'consent',description:'',header:'Clínica Geane · EstetikHub',footer:'EstetikHub — Sua clínica, em um só lugar.',logoText:'EstetikHub',body:'Termo de consentimento informado\n\nEu, {{name}}, declaro que recebi as informações sobre o preenchimento com ácido hialurônico, incluindo benefícios, riscos, cuidados pré e pós-procedimento e alternativas. Autorizo a realização do procedimento conforme o planejamento clínico.',clauses:[{id:'c1',title:'Riscos e cuidados',text:'Inchaço, hematoma e sensibilidade local são comuns e transitórios. Seguir as orientações pós-procedimento reduz os riscos.',optional:false}],questions:[],procedureKeys:['filler'],active:true},
 {id:'tpl-consent-botox',version:1,name:'Termo de consentimento — Botox',category:'consent',description:'',header:'Clínica Geane · EstetikHub',footer:'EstetikHub — Sua clínica, em um só lugar.',logoText:'EstetikHub',body:'Termo de consentimento informado\n\nEu, {{name}}, declaro que recebi as informações sobre a aplicação de toxina botulínica (Botox), incluindo benefícios, riscos, cuidados pré e pós-procedimento e alternativas. Autorizo a realização do procedimento conforme o planejamento clínico.',clauses:[{id:'c1',title:'Riscos e cuidados',text:'Dor leve no local, hematoma e assimetria temporária são possíveis. O efeito é temporário e a duração varia por pessoa.',optional:false}],questions:[],procedureKeys:['botox'],active:true},
 {id:'tpl-anamnesis-geral',version:1,name:'Anamnese geral',category:'anamnesis',description:'Avaliação inicial da paciente, para qualquer procedimento.',header:'Clínica Geane · EstetikHub',footer:'EstetikHub — Sua clínica, em um só lugar.',logoText:'EstetikHub',body:'Anamnese geral da paciente {{name}}.',clauses:[],questions:[
  {id:'q1',text:'Você tem alguma alergia conhecida (medicamentos, látex, alimentos)?',type:'open',required:true},
  {id:'q2',text:'Você usa algum medicamento atualmente?',type:'open',required:true},
  {id:'q3',text:'Já teve alguma intercorrência em procedimentos estéticos anteriores?',type:'yes-no',required:false},
  {id:'q4',text:'Descreva a intercorrência, se houver.',type:'open',required:false,dependsOn:{questionId:'q3',value:'Sim'}},
  {id:'q5',text:'Você tem alguma condição de saúde que a clínica deva conhecer (ex.: hipertensão, diabetes, gestação)?',type:'open',required:false},
  {id:'q6',text:'Você está gestante ou amamentando?',type:'yes-no',required:false}],procedureKeys:[],active:true},
 {id:'tpl-anamnesis-capilar',version:1,name:'Anamnese capilar',category:'anamnesis',description:'Avaliação antes de procedimentos capilares.',header:'Clínica Geane · EstetikHub',footer:'EstetikHub — Sua clínica, em um só lugar.',logoText:'EstetikHub',body:'Anamnese capilar da paciente {{name}}.',clauses:[],questions:[
  {id:'q1',text:'Você já fez algum procedimento capilar antes?',type:'choice',options:['Não','Transplante capilar','Micropigmentação','Química / progressiva','Outro'],required:false},
  {id:'q2',text:'Como você descreve seu couro cabeludo hoje?',type:'choice',options:['Normal','Oleoso','Seco','Sensível','Com descamação'],required:true},
  {id:'q3',text:'Você percebe queda de cabelo?',type:'yes-no',required:true},
  {id:'q4',text:'Há quanto tempo percebe a queda?',type:'choice',options:['Menos de 3 meses','De 3 a 6 meses','De 6 meses a 1 ano','Mais de 1 ano'],required:false,dependsOn:{questionId:'q3',value:'Sim'}},
  {id:'q5',text:'Você usa algum produto ou medicamento para o cabelo ou couro cabeludo? Qual?',type:'open',required:false},
  {id:'q6',text:'Você tem alguma alergia a produtos capilares (tintura, shampoo, cosméticos)?',type:'open',required:true},
  {id:'q7',text:'Você está gestante ou amamentando?',type:'yes-no',required:false}],procedureKeys:[],active:true},
 {id:'tpl-anamnesis-corporal',version:1,name:'Anamnese corporal',category:'anamnesis',description:'Avaliação antes de procedimentos corporais.',header:'Clínica Geane · EstetikHub',footer:'EstetikHub — Sua clínica, em um só lugar.',logoText:'EstetikHub',body:'Anamnese corporal da paciente {{name}}.',clauses:[],questions:[
  {id:'q1',text:'Você tem alguma alergia conhecida (medicamentos, látex, alimentos)?',type:'open',required:true},
  {id:'q2',text:'Você usa algum medicamento atualmente?',type:'open',required:true},
  {id:'q3',text:'Você já fez algum procedimento corporal antes?',type:'choice',options:['Não','Lipo enzimática','Drenagem linfática','Massagem modeladora','Outro'],required:false},
  {id:'q4',text:'Qual região do corpo você quer tratar?',type:'multi',options:['Abdômen','Flancos','Costas','Braços','Pernas','Glúteos'],required:true},
  {id:'q5',text:'Você tem alguma condição de saúde que a clínica deva conhecer (ex.: hipertensão, diabetes, gestação)?',type:'open',required:false},
  {id:'q6',text:'Você está gestante ou amamentando?',type:'yes-no',required:false},
  {id:'q7',text:'Você pratica atividade física?',type:'choice',options:['Não','1 a 2 vezes por semana','3 vezes ou mais por semana'],required:false}],procedureKeys:[],active:true},
 {id:'tpl-image-authorization',version:1,name:'Autorização de uso de imagem',category:'image-authorization',description:'',header:'Clínica Geane · EstetikHub',footer:'EstetikHub — Sua clínica, em um só lugar.',logoText:'EstetikHub',body:'Autorização de uso de imagem\n\nEu, {{name}}, autorizo o uso da minha imagem conforme as finalidades registradas nesta autorização, podendo revogá-la a qualquer momento.',clauses:[],questions:[],procedureKeys:[],active:true},
 {id:'tpl-pre-guidance-botox',version:1,name:'Orientações pré-procedimento — Botox',category:'pre-guidance',description:'',header:'Clínica Geane · EstetikHub',footer:'EstetikHub — Sua clínica, em um só lugar.',logoText:'EstetikHub',body:'Orientações pré-procedimento — Botox\n\nEvite anti-inflamatórios e álcool nas 24 horas anteriores. Informe o uso de medicamentos. Chegue com a pele limpa, sem maquiagem na região.',clauses:[],questions:[],procedureKeys:[],active:true},
 {id:'tpl-post-guidance-botox',version:1,name:'Orientações pós-procedimento — Botox',category:'post-guidance',description:'',header:'Clínica Geane · EstetikHub',footer:'EstetikHub — Sua clínica, em um só lugar.',logoText:'EstetikHub',body:'Orientações pós-procedimento — Botox\n\nNão deite nas 4 horas seguintes. Evite massagem na região por 24 horas. Atividade física leve após 24 horas.',clauses:[],questions:[],procedureKeys:[],active:true},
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
    documentCategoryLabel,
    DOCUMENT_STATUSES,
    DOCUMENT_STATUS_IDS,
    documentStatusLabel,
    DOCUMENT_PENDING_STATUSES,
    DOCUMENT_SIGNABLE_STATUSES,
    IMAGE_PURPOSES,
    imagePurposeLabel,
    IMAGE_AUTHORIZATION_STATES,
    SIGNATORY_ROLES,
    signatoryRoleLabel,
    SIGNATURE_MODALITIES,
    signatureModalityLabel,
    DOCUMENT_FIELD_SOURCES,
    DOCUMENT_FIELD_LABELS,
    documentTemplateFields,
    resolveDocumentFields,
    renderDocumentBody,
    validateDocumentTemplate,
    defaultDocumentTemplates,
    extractModelFileText,
    MODEL_FILE_LIMIT,
    buildContractDocument,
    PARTIAL_CONTRACT_CLAUSE,
    buildAddendumDocument,
    suggestConsentTerms,
    ANAMNESIS_ALERT_FIELDS,
    validateAnamnesisResponses,
    anamnesisAlertsFromResponses,
    validateOrientationDelivery,
    validateImageAuthorization,
    validatePatientDocument,
    validateSignatureSession,
    consumeRemoteLink,
    remoteLinkExpired,
    documentPendingItems,
    checkContractDivergences,
    validateDocumentAction,
  };
})();
