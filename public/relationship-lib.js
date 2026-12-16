// Funções puras do Relacionamento da paciente (§06, Geane 10/12/2026), sem
// DOM e sem Node: dá para testar em Node e usar no navegador. Carregado
// como script clássico; no Node, o lib importa o arquivo e lê
// globalThis.GeaneRelationshipLib.
// Regras centrais: mesmos registros, sem duplicidade — o Relacionamento lê
// Planejamento, Prontuário, Agenda, Financeiro e Documentos; créditos
// monetários continuam no Financeiro e aqui só são visualizados; cobranças
// financeiras NUNCA são automáticas; o WhatsApp não é simulado quando a
// integração oficial não está configurada; nenhuma recompensa, ponto,
// cashback ou mensagem é registrada duas vezes.
(function () {

const own=value=>value&&typeof value==='object'&&!Array.isArray(value);
const fail=(message,status=400)=>{const error=new Error(message);error.status=status;throw error;};
const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const string=(value,max=8000)=>typeof value==='string'&&value.length<=max;
const required=(value,max=240)=>string(value,max)&&value.trim().length>0;
const day=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value+'T12:00:00'));
const optionalDay=value=>value===null||value===''||value===undefined||day(value);
const decimal=(value,max=99999999999)=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=max;
const integer=(value,min=0,max=1000000)=>Number.isInteger(value)&&value>=min&&value<=max;
const stable=value=>Array.isArray(value)?value.map(stable):own(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
const plain=value=>JSON.parse(JSON.stringify(value));
const optionalText=(data,fields,max=8000)=>{for(const key of fields)if(data[key]!==undefined&&data[key]!==null&&!string(data[key],max))fail('Confira os textos do relacionamento.');};
const addDays=(iso,days)=>{const date=new Date(iso+'T12:00:00');date.setDate(date.getDate()+days);return date.toISOString().slice(0,10);};
const fold=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();

// §4 — preferências de relacionamento e atendimento personalizado. Não
// duplicam o Prontuário nem a classificação clínica; só o que é pertinente
// ao relacionamento. A preferência de contato (pode receber / pausar / não
// quer contato) continua no cadastro do CRM e não é reescrita aqui.
const RELATIONSHIP_CHANNELS=[['whatsapp','WhatsApp'],['phone','Telefone'],['email','E-mail'],['instagram','Instagram'],['presential','Presencial']];
const RELATIONSHIP_CHANNEL_IDS=RELATIONSHIP_CHANNELS.map(([id])=>id);
const relationshipChannelLabel=id=>RELATIONSHIP_CHANNELS.find(([key])=>key===id)?.[1]||id||'A combinar';
const RELATIONSHIP_CONTACT_TIMES=[['morning','Manhã'],['afternoon','Tarde'],['evening','Noite'],['any','Qualquer horário']];
const RELATIONSHIP_CONTACT_TIME_IDS=RELATIONSHIP_CONTACT_TIMES.map(([id])=>id);
const relationshipContactTimeLabel=id=>RELATIONSHIP_CONTACT_TIMES.find(([key])=>key===id)?.[1]||id||'A combinar';
const RELATIONSHIP_AESTHETIC_PREFERENCES=[['natural','Resultados naturais'],['perceptible','Resultados mais perceptíveis'],['undecided','A definir com a profissional']];
const RELATIONSHIP_AESTHETIC_PREFERENCE_IDS=RELATIONSHIP_AESTHETIC_PREFERENCES.map(([id])=>id);
const relationshipAestheticPreferenceLabel=id=>RELATIONSHIP_AESTHETIC_PREFERENCES.find(([key])=>key===id)?.[1]||id||'A definir';

// §5 — etiquetas. As automáticas (VIP, clubes, recorrente) derivam dos
// registros e não podem ser removidas à mão; as manuais são criadas pela
// equipe. Nunca transformam informações pessoais em julgamento subjetivo.
const RELATIONSHIP_TAG_COLORS=[['gold','#D4AF72'],['green','#5E8C61'],['blue','#5B7A99'],['amber','#C08A2D'],['rose','#B87A7A'],['gray','#8F8883']];
const RELATIONSHIP_TAG_COLOR_IDS=RELATIONSHIP_TAG_COLORS.map(([id])=>id);
const AUTOMATIC_TAG_LABELS={vip:'VIP',botox:'Clube do Botox',skin:'Clube da Pele em Dia',recurring:'Recorrente',referrer:'Indicadora',new:'Nova paciente',inTreatment:'Em tratamento',negotiating:'Em negociação'};
const automaticTagsFor=({totalSpent=0,clubBotox=false,clubSkin=false,procedures=[],referralsMade=0,firstVisitOn=null,today}={})=>{
 const tags=[];
 if(Number(totalSpent)>=20000)tags.push({id:'vip',label:AUTOMATIC_TAG_LABELS.vip,automatic:true});
 if(clubBotox)tags.push({id:'botox',label:AUTOMATIC_TAG_LABELS.botox,automatic:true});
 if(clubSkin)tags.push({id:'skin',label:AUTOMATIC_TAG_LABELS.skin,automatic:true});
 if((procedures||[]).filter(row=>row&&row.status!=='cancelled').length>=2)tags.push({id:'recurring',label:AUTOMATIC_TAG_LABELS.recurring,automatic:true});
 if(Number(referralsMade)>0)tags.push({id:'referrer',label:AUTOMATIC_TAG_LABELS.referrer,automatic:true});
 if(firstVisitOn&&today&&addDays(firstVisitOn,90)>=today)tags.push({id:'new',label:AUTOMATIC_TAG_LABELS.new,automatic:true});
 return tags;
};

// §7 — régua pós-procedimento. Começa da execução registrada no
// Prontuário, nunca da contratação ou do pagamento. A profissional configura
// e valida os prazos de cada procedimento; estes são os padrões.
const FOLLOW_UP_STEP_LABELS={0:'Orientações do dia do procedimento',1:'Bem-estar — 24 horas',7:'Evolução — 7 dias',15:'Retorno — 15 dias',30:'Avaliação de satisfação — 30 dias'};
const DEFAULT_FOLLOW_UP_RULES={
 botox:[0,1,7,15,30],filler:[0,1,7,30],microneedling:[0,7,15],
 hair:[0,7,30],biostimulator:[0,7,15,30],cleansing:[0,7],peeling:[0,7],other:[0,7],
};
const followUpRulesFor=(procedureKey,rules=DEFAULT_FOLLOW_UP_RULES)=>{
 const days=rules[procedureKey]||rules.other||[0,7];
 return days.map(daysAfter=>({days:daysAfter,label:FOLLOW_UP_STEP_LABELS[daysAfter]||('Acompanhamento — '+daysAfter+' dias')}));
};

// §10 — automações. Cobrança financeira nunca é automática: os tipos
// financeiros são recusados na validação e o sistema só avisa a
// profissional para conferência e autorização manual.
const RELATIONSHIP_AUTOMATION_KINDS=[
 ['birthday','Mensagem de aniversário'],['welcome','Boas-vindas'],['first-visit-thanks','Agradecimento pela primeira consulta'],
 ['appointment-confirmation','Confirmação de atendimento'],['appointment-reminder','Lembrete de atendimento'],
 ['post-procedure','Acompanhamento pós-procedimento'],['satisfaction','Pesquisa de satisfação'],
 ['maintenance','Retorno e manutenção'],['renewal','Renovação de recorrência'],
 ['relationship-anniversary','Aniversário de relacionamento'],['commemorative','Datas comemorativas'],
 ['benefits','Benefícios e recompensas'],['review-invite','Convite para avaliação'],
];
const RELATIONSHIP_AUTOMATION_KIND_IDS=RELATIONSHIP_AUTOMATION_KINDS.map(([id])=>id);
const relationshipAutomationKindLabel=id=>RELATIONSHIP_AUTOMATION_KINDS.find(([key])=>key===id)?.[1]||id;
const FORBIDDEN_AUTOMATION_KINDS=['finance-charge','payment-reminder','overdue-notice','collection'];
const RELATIONSHIP_AUTOMATION_STATUSES=[['active','Ativa'],['paused','Pausada']];
const relationshipAutomationStatusLabel=id=>RELATIONSHIP_AUTOMATION_STATUSES.find(([key])=>key===id)?.[1]||id;
const RELATIONSHIP_LOYALTY_STATUSES=[['available','Disponível'],['pending','Pendente'],['used','Utilizado'],['reversed','Estornado'],['approved','Aprovado']];
const RELATIONSHIP_LOYALTY_STATUS_IDS=RELATIONSHIP_LOYALTY_STATUSES.map(([id])=>id);
const relationshipLoyaltyStatusLabel=id=>RELATIONSHIP_LOYALTY_STATUSES.find(([key])=>key===id)?.[1]||id;

// §11 — biblioteca de mensagens. Campos dinâmicos com pré-visualização;
// administrativa, clínica e promocional são categorias distintas. Sem dados
// clínicos sensíveis em notificações visíveis a terceiros.
const MESSAGE_TEMPLATE_FIELDS=['name','preferredName','professionalName','clinicName','appointmentDate','appointmentTime','bookingLink','documentsLink','surveyLink','reviewLink','benefits','points'];
const MESSAGE_TEMPLATE_FIELD_LABELS={name:'Nome da paciente',preferredName:'Nome de preferência',professionalName:'Nome da profissional',clinicName:'Nome da clínica',appointmentDate:'Data do atendimento',appointmentTime:'Horário do atendimento',bookingLink:'Link de agendamento',documentsLink:'Link de documentos',surveyLink:'Link da pesquisa',reviewLink:'Link de avaliação',benefits:'Benefícios',points:'Pontos acumulados'};
const MESSAGE_TEMPLATE_CATEGORIES=[['administrative','Administrativa'],['clinical','Clínica'],['promotional','Promocional']];
const MESSAGE_TEMPLATE_CATEGORY_IDS=MESSAGE_TEMPLATE_CATEGORIES.map(([id])=>id);
const messageTemplateCategoryLabel=id=>MESSAGE_TEMPLATE_CATEGORIES.find(([key])=>key===id)?.[1]||id;
const DEFAULT_MESSAGE_TEMPLATES=[
 {id:'tpl-welcome',name:'Boas-vindas',category:'administrative',body:'Olá {{preferredName}}, seja bem-vinda à {{clinicName}}! Qualquer dúvida sobre o seu atendimento, pode me chamar por aqui.',active:true},
 {id:'tpl-post-procedure',name:'Pós-procedimento — orientações',category:'clinical',body:'Oi {{preferredName}}! Seguem as orientações do procedimento de hoje. Qualquer desconforto, me avise por aqui para avaliarmos juntas.',active:true},
 {id:'tpl-birthday',name:'Aniversário',category:'promotional',body:'Feliz aniversário, {{preferredName}}! Que seu novo ciclo seja leve e bonito. Temos um mimo esperando por você na {{clinicName}}.',active:true},
 {id:'tpl-satisfaction',name:'Pesquisa de satisfação',category:'administrative',body:'Oi {{preferredName}}, como foi sua experiência? Responda nossa pesquisa: {{surveyLink}} — sua opinião ajuda a cuidar ainda melhor de você.',active:true},
];
const DEFAULT_TAG_DEFINITIONS=[
 {id:'tag-fidelizada',label:'Fidelizada',color:'gold',automatic:false},
 {id:'tag-potencial-retorno',label:'Potencial retorno',color:'blue',automatic:false},
 {id:'tag-em-negociacao',label:'Em negociação',color:'amber',automatic:false},
 {id:'tag-em-tratamento',label:'Em tratamento',color:'green',automatic:false},
 {id:'tag-nova-paciente',label:'Nova paciente',color:'gray',automatic:false},
 {id:'tag-indicadora',label:'Indicadora',color:'rose',automatic:false},
];

// §12–14 — indicações, fidelidade e cashback.
const RELATIONSHIP_REWARD_TYPES=[['fixed','Valor fixo'],['percent','Percentual da contratação'],['custom','Valor personalizado'],['points','Pontos'],['courtesy','Cortesia'],['benefit','Benefício específico'],['none','Sem recompensa']];
const RELATIONSHIP_REWARD_TYPE_IDS=RELATIONSHIP_REWARD_TYPES.map(([id])=>id);
const relationshipRewardTypeLabel=id=>RELATIONSHIP_REWARD_TYPES.find(([key])=>key===id)?.[1]||id;
const RELATIONSHIP_REWARD_STATUSES=[['none','Sem recompensa'],['pending-approval','Aguardando aprovação'],['approved','Aprovada'],['released','Liberada na carteira'],['rejected','Recusada']];
const RELATIONSHIP_REWARD_STATUS_IDS=RELATIONSHIP_REWARD_STATUSES.map(([id])=>id);
const relationshipRewardStatusLabel=id=>RELATIONSHIP_REWARD_STATUSES.find(([key])=>key===id)?.[1]||id;
const RELATIONSHIP_REFERRAL_STATUSES=[['referred','Indicada'],['scheduled','Agendada'],['attended','Compareceu'],['converted','Virou paciente'],['lost','Não converteu']];
const RELATIONSHIP_REFERRAL_STATUS_IDS=RELATIONSHIP_REFERRAL_STATUSES.map(([id])=>id);
const relationshipReferralStatusLabel=id=>RELATIONSHIP_REFERRAL_STATUSES.find(([key])=>key===id)?.[1]||id;
const RELATIONSHIP_CASHBACK_STATUSES=[['pending','Pendente'],['available','Disponível'],['used','Utilizado'],['expired','Expirado'],['reversed','Estornado']];
const RELATIONSHIP_CASHBACK_STATUS_IDS=RELATIONSHIP_CASHBACK_STATUSES.map(([id])=>id);
const relationshipCashbackStatusLabel=id=>RELATIONSHIP_CASHBACK_STATUSES.find(([key])=>key===id)?.[1]||id;
const DEFAULT_LOYALTY_RULE={pointsPerReal:0.1,pointsPerAction:{referral:80,survey:20,review:30},minRedeem:50,description:'1 ponto a cada R$ 10 em procedimentos elegíveis. Resgate mínimo de 50 pontos.'};
const DEFAULT_CASHBACK_CAMPAIGNS=[{id:'cb-filler-5',name:'Cashback preenchimento — 5%',percent:5,procedureKeys:['filler'],active:true,releaseDays:30,combineWithPoints:false}];
const DEFAULT_RELATIONSHIP_SETTINGS={googleReviewUrl:'',loyaltyRule:DEFAULT_LOYALTY_RULE,cashbackCampaigns:DEFAULT_CASHBACK_CAMPAIGNS,surveyDelayDays:30,whatsappConfigured:false};

// §16–17 — pesquisas de satisfação e NPS. NPS é diferença percentual
// (% promotores − % detratores), nunca média simples.
const RELATIONSHIP_SURVEY_KINDS=[['nps','NPS — recomendação 0 a 10'],['score','Nota 0 a 10'],['stars','Estrelas'],['open','Perguntas abertas']];
const RELATIONSHIP_SURVEY_KIND_IDS=RELATIONSHIP_SURVEY_KINDS.map(([id])=>id);
const relationshipSurveyKindLabel=id=>RELATIONSHIP_SURVEY_KINDS.find(([key])=>key===id)?.[1]||id;
const npsBand=score=>score>=9?'promoter':score>=7?'neutral':'detractor';
const npsBandLabel=band=>({promoter:'Promotora',neutral:'Neutra',detractor:'Detratora'})[band]||band;
const npsSummary=surveys=>{
 const answered=(surveys||[]).filter(row=>row.data?.kind==='nps'&&Number.isInteger(row.data?.score));
 if(!answered.length)return {count:0,promoters:0,neutrals:0,detractors:0,nps:null};
 const promoters=answered.filter(row=>row.data.score>=9).length,detractors=answered.filter(row=>row.data.score<=6).length,neutrals=answered.length-promoters-detractors;
 return {count:answered.length,promoters,neutrals,detractors,nps:Math.round(promoters/answered.length*100-detractors/answered.length*100)};
};

// §8 — intercorrências. O sistema não diagnostica nem descarta complicações
// automaticamente; gera alerta prioritário, vincula ao atendimento e pausa
// as mensagens comerciais durante o acompanhamento.
const RELATIONSHIP_COMPLAINT_STATUSES=[['open','Aberta — aguardando avaliação'],['following','Em acompanhamento'],['resolved','Resolvida']];
const RELATIONSHIP_COMPLAINT_STATUS_IDS=RELATIONSHIP_COMPLAINT_STATUSES.map(([id])=>id);
const relationshipComplaintStatusLabel=id=>RELATIONSHIP_COMPLAINT_STATUSES.find(([key])=>key===id)?.[1]||id;

// §20 — tipos de interação do histórico. Eventos automáticos e manuais são
// identificados; nada é duplicado com o CRM.
const RELATIONSHIP_INTERACTION_TYPES=[
 ['call','Ligação'],['whatsapp','WhatsApp'],['email','E-mail'],['instagram','Instagram'],['presential','Presencial'],
 ['note','Anotação'],['manual-message','Mensagem registrada manualmente'],['complaint','Relato de intercorrência'],
 ['survey-response','Resposta de pesquisa'],['review-invite','Convite para avaliação'],['follow-up','Acompanhamento pós-procedimento'],
];
const RELATIONSHIP_INTERACTION_TYPE_IDS=RELATIONSHIP_INTERACTION_TYPES.map(([id])=>id);
const relationshipInteractionTypeLabel=id=>RELATIONSHIP_INTERACTION_TYPES.find(([key])=>key===id)?.[1]||id;

// §6 — oportunidades. Derivadas de Planejamento, Prontuário, Agenda e
// Financeiro; contratado/pago nunca aparece como nova venda do mesmo item.
const RELATIONSHIP_OPPORTUNITY_KINDS=[
 ['proposal-pending','Proposta aguardando decisão'],['planned-not-proposed','Planejado, sem proposta'],
 ['budget-open','Orçamento em aberto'],['contract-balance','Saldo contratado a realizar'],
 ['maintenance','Manutenção prevista'],['club-renewal','Renovação de plano'],
];
const RELATIONSHIP_OPPORTUNITY_KIND_IDS=RELATIONSHIP_OPPORTUNITY_KINDS.map(([id])=>id);
const relationshipOpportunityKindLabel=id=>RELATIONSHIP_OPPORTUNITY_KINDS.find(([key])=>key===id)?.[1]||id;

// ---- Validações de entrada (espelham o padrão de documents-lib) ----

function validateRelationshipPreferences(data){
 const d=plain(data||{});
 if(d.channel!==undefined&&!RELATIONSHIP_CHANNEL_IDS.includes(d.channel))fail('Escolha um canal de contato válido.');
 if(d.contactTime!==undefined&&!RELATIONSHIP_CONTACT_TIME_IDS.includes(d.contactTime))fail('Escolha um horário preferido válido.');
 if(d.aestheticPreference!==undefined&&!RELATIONSHIP_AESTHETIC_PREFERENCE_IDS.includes(d.aestheticPreference))fail('Escolha uma preferência estética válida.');
 optionalText(d,['preferredName','particularities','drink','environment','accessibility','notes'],8000);
 if(d.interests!==undefined&&!Array.isArray(d.interests))fail('Informe os interesses como uma lista.');
 if(Array.isArray(d.interests)&&d.interests.some(item=>typeof item!=='string'||item.length>120))fail('Confira os interesses informados.');
 return {
  preferredName:(d.preferredName||'').trim(),channel:d.channel||'whatsapp',contactTime:d.contactTime||'afternoon',
  aestheticPreference:d.aestheticPreference||'undecided',
  interests:(d.interests||[]).map(item=>String(item).trim()).filter(Boolean).slice(0,20),
  particularities:(d.particularities||'').trim(),drink:(d.drink||'').trim(),environment:(d.environment||'').trim(),
  accessibility:(d.accessibility||'').trim(),notes:(d.notes||'').trim(),
  promoOptOut:d.promoOptOut===true,
 };
}
function validateRelationshipTagDefinition(data){
 const d=plain(data||{});
 if(!required(d.label,60))fail('Informe o nome da etiqueta.');
 if(d.color!==undefined&&!RELATIONSHIP_TAG_COLOR_IDS.includes(d.color))fail('Escolha uma cor válida para a etiqueta.');
 return {label:d.label.trim(),color:d.color||'gold',automatic:false};
}
function validateRelationshipTagAssignment(data){
 const d=plain(data||{});
 if(!required(d.tagId,100))fail('Escolha a etiqueta.');
 if(d.tagLabel!==undefined&&!required(d.tagLabel,60))fail('Confira o nome da etiqueta.');
 return {tagId:String(d.tagId).trim(),tagLabel:(d.tagLabel||'').trim(),color:RELATIONSHIP_TAG_COLOR_IDS.includes(d.color)?d.color:'gold',assignedOn:d.assignedOn||null};
}
function validateRelationshipInteraction(data,{whatsappConfigured=false}={}){
 const d=plain(data||{});
 if(!RELATIONSHIP_INTERACTION_TYPE_IDS.includes(d.type))fail('Escolha um tipo de interação válido.');
 if(!required(d.subject,240))fail('Informe o assunto da interação.');
 if(d.type==='complaint'&&!required(d.notes,8000))fail('Descreva o relato da paciente para abrir o alerta de intercorrência.');
 if(d.sentVia==='whatsapp-api'&&!whatsappConfigured)fail('A integração oficial com o WhatsApp não está configurada. Registre o envio manualmente, sem simular mensagem enviada.');
 if(d.occurredOn!==undefined&&!day(d.occurredOn))fail('Confira a data da interação.');
 if(d.procedureId!==undefined&&d.procedureId!==null&&!uuid(d.procedureId))fail('Confira o procedimento vinculado.');
 if(d.appointmentId!==undefined&&d.appointmentId!==null&&!uuid(d.appointmentId))fail('Confira o agendamento vinculado.');
 optionalText(d,['notes','outcome'],8000);
 return {
  type:d.type,subject:d.subject.trim(),notes:(d.notes||'').trim(),outcome:(d.outcome||'').trim(),
  occurredOn:d.occurredOn||null,channel:d.channel||null,sentVia:d.sentVia||'manual',
  procedureId:d.procedureId||null,appointmentId:d.appointmentId||null,
  followUpKey:d.followUpKey||null,automatic:d.automatic===true,
 };
}
function loyaltyBalance(movements){
 let available=0,pending=0,used=0;
 for(const row of movements||[]){
  const data=row.data||row,points=Number(data.points)||0;
  if(data.status==='pending'){pending+=points;continue;}
  if(data.type==='redeem'){used+=Math.abs(points);available-=Math.abs(points);continue;}
  if(data.status==='reversed'){available-=Math.abs(points);continue;}
  if(data.status==='available'||data.status==='approved'||data.status==='used')available+=points;
 }
 return {available:Math.max(0,available),pending:Math.max(0,pending),used:Math.max(0,used)};
}
const loyaltyPointsFor=(amount,rule=DEFAULT_LOYALTY_RULE)=>Math.floor(Number(amount||0)*Number(rule?.pointsPerReal||0));
function validateRelationshipLoyaltyMovement(data,{movements=[],skipCrossChecks=false}={}){
 const d=plain(data||{});
 if(!['earn','redeem','adjust'].includes(d.type))fail('Escolha um tipo de movimentação de pontos válido.');
 if(!Number.isInteger(d.points)||d.points===0||Math.abs(d.points)>100000)fail('Informe os pontos como número inteiro diferente de zero.');
 if(d.type==='earn'&&d.points<0)fail('Pontos ganhos não podem ser negativos.');
 if(d.type==='redeem'&&d.points>0)fail('O resgate usa pontos com valor negativo.');
 if(!required(d.reason,240))fail('Informe o motivo da movimentação de pontos.');
 if(!['automatic','manual'].includes(d.source||'manual'))fail('Informe a origem dos pontos.');
 if(d.status!==undefined&&!['available','pending','used','reversed'].includes(d.status))fail('Confira a situação dos pontos.');
 if(!skipCrossChecks&&d.type==='earn'&&d.procedureId){
  const duplicate=(movements||[]).some(row=>(row.data||row).type==='earn'&&(row.data||row).procedureId===d.procedureId&&(row.data||row).status!=='reversed');
  if(duplicate)fail('Estes pontos já foram registrados para este procedimento.');
 }
 if(!skipCrossChecks&&d.type==='redeem'){
  const balance=loyaltyBalance(movements);
  if(Math.abs(d.points)>balance.available)fail('O resgate usa mais pontos do que o saldo disponível.');
 }
 optionalText(d,['notes'],8000);
 return {
  type:d.type,points:d.points,reason:d.reason.trim(),source:d.source||'manual',
  status:d.status||(d.type==='earn'&&d.source==='automatic'?'pending':'available'),
  procedureId:d.procedureId||null,relatedId:d.relatedId||null,notes:(d.notes||'').trim(),
  recordedOn:d.recordedOn||null,approvedBy:d.approvedBy||null,approvedOn:d.approvedOn||null,
 };
}
function referralRewardAmount(referral,{contractAmount=null}={}){
 const d=plain(referral||{});
 if(d.rewardType==='fixed'||d.rewardType==='custom')return Number(d.rewardValue)||0;
 if(d.rewardType==='percent')return Math.round((Number(contractAmount)||0)*Number(d.rewardValue||0))/100;
 return 0;
}
function validateRelationshipReferral(data){
 const d=plain(data||{});
 if(!required(d.referredName,120))fail('Informe o nome da pessoa indicada.');
 if(!RELATIONSHIP_REFERRAL_STATUS_IDS.includes(d.status||'referred'))fail('Confira a situação da indicação.');
 if(!RELATIONSHIP_REWARD_TYPE_IDS.includes(d.rewardType||'none'))fail('Escolha um tipo de recompensa válido.');
 if(!RELATIONSHIP_REWARD_STATUS_IDS.includes(d.rewardStatus||'none'))fail('Confira a situação da recompensa.');
 if((d.rewardType==='fixed'||d.rewardType==='custom')&&(!decimal(d.rewardValue)||d.rewardValue<=0))fail('Informe o valor da recompensa.');
 if(d.rewardType==='percent'&&(!decimal(d.rewardValue,100)||d.rewardValue<=0))fail('Informe o percentual da recompensa (até 100%).');
 if(d.rewardType==='points'&&(!Number.isInteger(d.rewardPoints)||d.rewardPoints<=0))fail('Informe os pontos da recompensa.');
 if(d.rewardStatus==='released'&&!d.walletCreditId)fail('A liberação precisa do crédito criado na carteira.');
 if(d.referredPersonId!==undefined&&d.referredPersonId!==null&&!uuid(d.referredPersonId))fail('Confira a ficha da pessoa indicada.');
 if(!optionalDay(d.referredOn)||!optionalDay(d.scheduledOn)||!optionalDay(d.attendedOn)||!optionalDay(d.convertedOn))fail('Confira as datas da indicação.');
 optionalText(d,['notes','rewardDescription'],8000);
 return {
  referredName:d.referredName.trim(),referredPersonId:d.referredPersonId||null,
  status:d.status||'referred',referredOn:d.referredOn||null,scheduledOn:d.scheduledOn||null,
  attendedOn:d.attendedOn||null,convertedOn:d.convertedOn||null,
  rewardType:d.rewardType||'none',rewardValue:d.rewardValue??null,rewardPoints:d.rewardPoints??null,
  rewardDescription:(d.rewardDescription||'').trim(),rewardStatus:d.rewardStatus||'none',
  walletCreditId:d.walletCreditId||null,notes:(d.notes||'').trim(),
 };
}
function validateRelationshipSurvey(data){
 const d=plain(data||{});
 if(!RELATIONSHIP_SURVEY_KIND_IDS.includes(d.kind))fail('Escolha um tipo de pesquisa válido.');
 if(d.kind==='nps'&&(!Number.isInteger(d.score)||d.score<0||d.score>10))fail('A nota do NPS vai de 0 a 10.');
 if(d.kind==='score'&&d.score!==undefined&&d.score!==null&&(!Number.isInteger(d.score)||d.score<0||d.score>10))fail('A nota vai de 0 a 10.');
 if(d.kind==='stars'&&d.score!==undefined&&d.score!==null&&(!Number.isInteger(d.score)||d.score<1||d.score>5))fail('As estrelas vão de 1 a 5.');
 if(!['sent','responded','expired'].includes(d.status||'sent'))fail('Confira a situação da pesquisa.');
 if(d.appointmentId!==undefined&&d.appointmentId!==null&&!uuid(d.appointmentId))fail('Confira o atendimento vinculado à pesquisa.');
 if(!optionalDay(d.sentOn)||!optionalDay(d.respondedOn))fail('Confira as datas da pesquisa.');
 if(d.answers!==undefined&&!Array.isArray(d.answers))fail('Confira as respostas da pesquisa.');
 if(d.followUp!==undefined&&d.followUp!==null){
  if(!own(d.followUp)||!['open','following','resolved'].includes(d.followUp.status||'open'))fail('Confira o acompanhamento da avaliação.');
 }
 optionalText(d,['templateName','comment'],8000);
 return {
  kind:d.kind,templateName:(d.templateName||'').trim(),score:d.score??null,
  answers:(d.answers||[]).map(answer=>({question:String(answer.question||'').slice(0,240),answer:String(answer.answer??'').slice(0,8000)})),
  comment:(d.comment||'').trim(),status:d.status||'sent',sentOn:d.sentOn||null,respondedOn:d.respondedOn||null,
  appointmentId:d.appointmentId||null,channel:d.channel||null,
  followUp:d.followUp?{status:d.followUp.status||'open',reason:String(d.followUp.reason||'').slice(0,1000),contactedOn:d.followUp.contactedOn||null,actions:String(d.followUp.actions||'').slice(0,2000),responsible:String(d.followUp.responsible||'').slice(0,120)}:null,
 };
}
function validateRelationshipAutomation(data){
 const d=plain(data||{});
 if(FORBIDDEN_AUTOMATION_KINDS.includes(d.kind))fail('Cobranças financeiras nunca são automáticas. O sistema avisa a profissional para conferir e autorizar manualmente.');
 if(!RELATIONSHIP_AUTOMATION_KIND_IDS.includes(d.kind))fail('Escolha um tipo de automação válido.');
 if(!['active','paused'].includes(d.status||'active'))fail('Confira a situação da automação.');
 if(d.frequencyDays!==undefined&&d.frequencyDays!==null&&(!Number.isInteger(d.frequencyDays)||d.frequencyDays<0||d.frequencyDays>365))fail('Informe o intervalo mínimo entre envios em dias.');
 if(!optionalDay(d.nextRunOn)||!optionalDay(d.lastRunOn))fail('Confira as datas da automação.');
 optionalText(d,['notes','templateId'],8000);
 return {kind:d.kind,status:d.status||'active',frequencyDays:d.frequencyDays??null,nextRunOn:d.nextRunOn||null,lastRunOn:d.lastRunOn||null,templateId:d.templateId||null,notes:(d.notes||'').trim()};
}
function automationEffectiveStatus({automation,hasOpenComplaint=false,promoOptOut=false,contactPreference='allowed'}={}){
 if(!automation)return 'paused';
 if(automation.status==='paused')return 'paused';
 if(contactPreference==='do_not_contact')return 'paused';
 if(promoOptOut&&['benefits','commemorative'].includes(automation.kind))return 'paused';
 if(hasOpenComplaint&&['benefits','commemorative','review-invite'].includes(automation.kind))return 'paused';
 return 'active';
}
function validateRelationshipCashback(data,{records=[]}={}){
 const d=plain(data||{});
 if(!required(d.campaignName,120))fail('Informe o nome da campanha de cashback.');
 if(!RELATIONSHIP_CASHBACK_STATUS_IDS.includes(d.status||'pending'))fail('Confira a situação do cashback.');
 if(!decimal(d.amount)||d.amount<=0)fail('Informe o valor do cashback.');
 if(d.percent!==undefined&&d.percent!==null&&(!decimal(d.percent,100)||d.percent<=0))fail('Informe o percentual do cashback (até 100%).');
 if(d.useAmount!==undefined&&d.useAmount!==null){
  if(!decimal(d.useAmount)||d.useAmount<=0)fail('Informe o valor a utilizar do cashback.');
  const available=cashbackBalance(records).available;
  if(d.useAmount>available)fail('O valor a utilizar é maior que o cashback disponível.');
 }
 if(d.usedAmount!==undefined&&d.usedAmount!==null&&(!decimal(d.usedAmount)||d.usedAmount>d.amount))fail('Confira o valor já utilizado do cashback.');
 if(d.status==='used'&&!d.walletCreditId)fail('O uso do cashback precisa do crédito criado na carteira.');
 if(d.contractId!==undefined&&d.contractId!==null&&!uuid(d.contractId))fail('Confira a contratação vinculada ao cashback.');
 if(!optionalDay(d.generatedOn)||!optionalDay(d.availableOn)||!optionalDay(d.usedOn)||!optionalDay(d.expiresOn))fail('Confira as datas do cashback.');
 optionalText(d,['notes','restriction'],8000);
 return {
  campaignId:d.campaignId||null,campaignName:d.campaignName.trim(),percent:d.percent??null,amount:d.amount,
  status:d.status||'pending',generatedOn:d.generatedOn||null,availableOn:d.availableOn||null,
  usedOn:d.usedOn||null,expiresOn:d.expiresOn||null,contractId:d.contractId||null,
  walletCreditId:d.walletCreditId||null,usedAmount:d.usedAmount||0,combineWithPoints:d.combineWithPoints===true,
  restriction:(d.restriction||'').trim(),notes:(d.notes||'').trim(),
 };
}
function cashbackBalance(records){
 let pending=0,available=0,used=0;
 for(const row of records||[]){
  const data=row.data||row,amount=Number(data.amount)||0,usedAmount=Number(data.usedAmount)||0;
  if(data.status==='pending')pending+=amount;
  else if(data.status==='available'){available+=Math.max(0,amount-usedAmount);used+=usedAmount;}
  else if(data.status==='used')used+=amount;
 }
 return {pending,available,used};
}
function validateRelationshipComplaint(data){
 const d=plain(data||{});
 if(!required(d.description,8000))fail('Descreva o relato da paciente para abrir o alerta de intercorrência.');
 if(!['open','following','resolved'].includes(d.status||'open'))fail('Confira a situação da intercorrência.');
 if(d.procedureId!==undefined&&d.procedureId!==null&&!uuid(d.procedureId))fail('Confira o procedimento vinculado.');
 if(d.appointmentId!==undefined&&d.appointmentId!==null&&!uuid(d.appointmentId))fail('Confira o agendamento vinculado.');
 if(!optionalDay(d.reportedOn))fail('Confira a data do relato.');
 optionalText(d,['conducts','professionalNotes'],8000);
 return {
  description:d.description.trim(),status:d.status||'open',reportedOn:d.reportedOn||null,
  procedureId:d.procedureId||null,appointmentId:d.appointmentId||null,
  conducts:(d.conducts||'').trim(),professionalNotes:(d.professionalNotes||'').trim(),
 };
}
function validateRelationshipOpportunity(data){
 const d=plain(data||{});
 if(!required(d.opportunityId,200))fail('Identifique a oportunidade.');
 if(!['open','snoozed','not-interested','done'].includes(d.status||'open'))fail('Confira a situação da oportunidade.');
 if(d.status==='snoozed'&&!day(d.snoozeUntil))fail('Informe até quando adiar a oportunidade.');
 optionalText(d,['reason'],1000);
 return {opportunityId:d.opportunityId.trim(),status:d.status||'open',snoozeUntil:d.snoozeUntil||null,reason:(d.reason||'').trim()};
}
function validateMessageTemplate(data){
 const d=plain(data||{});
 if(!required(d.name,120))fail('Informe o nome do modelo de mensagem.');
 if(!MESSAGE_TEMPLATE_CATEGORY_IDS.includes(d.category||'administrative'))fail('Escolha uma categoria válida para o modelo.');
 if(!required(d.body,8000))fail('Escreva o texto do modelo.');
 const used=[...String(d.body).matchAll(/\{\{(\w+)\}\}/g)].map(match=>match[1]);
 const unknown=used.filter(field=>!MESSAGE_TEMPLATE_FIELDS.includes(field));
 if(unknown.length)fail('Campo dinâmico desconhecido no modelo: '+unknown.join(', ')+'.');
 return {name:d.name.trim(),category:d.category||'administrative',body:d.body,active:d.active!==false};
}
function validateRelationshipSettings(data){
 const d=plain(data||{});
 if(d.googleReviewUrl!==undefined&&d.googleReviewUrl!==''&&!string(d.googleReviewUrl,500))fail('Confira o link de avaliação do Google.');
 const rule=d.loyaltyRule||{};
 if(rule.pointsPerReal!==undefined&&(!decimal(rule.pointsPerReal,10)||rule.pointsPerReal<=0))fail('Informe os pontos por real da regra de fidelidade.');
 if(rule.minRedeem!==undefined&&(!Number.isInteger(rule.minRedeem)||rule.minRedeem<0))fail('Informe o resgate mínimo de pontos.');
 if(d.surveyDelayDays!==undefined&&(!Number.isInteger(d.surveyDelayDays)||d.surveyDelayDays<0||d.surveyDelayDays>120))fail('Informe o prazo da pesquisa de satisfação em dias (0 a 120).');
 if(d.cashbackCampaigns!==undefined&&!Array.isArray(d.cashbackCampaigns))fail('Confira as campanhas de cashback.');
 return {
  googleReviewUrl:(d.googleReviewUrl||'').trim(),
  loyaltyRule:{pointsPerReal:rule.pointsPerReal??DEFAULT_LOYALTY_RULE.pointsPerReal,minRedeem:rule.minRedeem??DEFAULT_LOYALTY_RULE.minRedeem,pointsPerAction:{...(DEFAULT_LOYALTY_RULE.pointsPerAction),...(rule.pointsPerAction||{})},description:String(rule.description||DEFAULT_LOYALTY_RULE.description).slice(0,500)},
  cashbackCampaigns:(d.cashbackCampaigns||DEFAULT_CASHBACK_CAMPAIGNS).map(campaign=>({id:String(campaign.id||'').slice(0,100),name:String(campaign.name||'').slice(0,120),percent:campaign.percent??null,procedureKeys:Array.isArray(campaign.procedureKeys)?campaign.procedureKeys.filter(key=>typeof key==='string'): [],active:campaign.active!==false,releaseDays:Number.isInteger(campaign.releaseDays)?campaign.releaseDays:30,combineWithPoints:campaign.combineWithPoints===true})),
  surveyDelayDays:d.surveyDelayDays??DEFAULT_RELATIONSHIP_SETTINGS.surveyDelayDays,
  whatsappConfigured:d.whatsappConfigured===true,
 };
}
function renderMessageTemplate(template,fields={}){
 const body=String(template?.body||'');
 const missing=[];
 const text=body.replace(/\{\{(\w+)\}\}/g,(match,field)=>{
  const value=fields[field];
  if(value===undefined||value===null||value===''){missing.push(field);return match;}
  return String(value);
 });
 return {text,missing:[...new Set(missing)]};
}

// ---- Derivações (lêem os registros compartilhados, sem duplicar) ----

function relationshipOpportunities({planning=[],budgets=[],contracts=[],controls=[],procedures=[],appointments=[],clubs=[],today}={}){
 const list=[];
 const contractedProposalIds=new Set();
 for(const contract of contracts||[])for(const item of contract.data?.proposalItems||[])contractedProposalIds.add(item.id);
 const proposalByPlanId=new Map();
 for(const budget of budgets||[]){
  if(budget.data?.mode!=='proposal')continue;
  for(const item of budget.data?.items||[])if(item.planItemId)proposalByPlanId.set(item.planItemId,{budget,item});
 }
 const contractItemsByName=new Map();
 for(const contract of contracts||[])for(const item of contract.data?.proposalItems||[])contractItemsByName.set(fold(item.name),item);
 for(const plan of planning||[]){
  if(plan.data?.mode!=='procedure-plan')continue;
  if(!['planned','in_progress'].includes(plan.data?.status||'planned'))continue;
  for(const item of plan.data?.items||[]){
   const proposal=proposalByPlanId.get(item.id);
   const contractedQty=proposal&&contractedProposalIds.has(proposal.item.id)?Number(proposal.item.quantity)||0:0;
   const remaining=Number(item.quantity||0)-contractedQty;
   if(remaining<=0)continue;
   if(proposal){
    list.push({id:'proposal:'+item.id,kind:'proposal-pending',title:item.name,detail:'Na proposta apresentada em '+(proposal.budget.data?.presentedOn||'data a conferir')+', aguardando decisão. Falta contratar '+remaining+' '+(item.unit||'un.')+'.',amount:Number(item.unitPrice||0)*remaining,source:plan.data?.title||'Planejamento',priority:'alta',status:'open',dueOn:null});
   }else{
    list.push({id:'planned:'+item.id,kind:'planned-not-proposed',title:item.name,detail:'Planejado ('+remaining+' '+(item.unit||'un.')+'), ainda sem proposta apresentada.',amount:Number(item.unitPrice||0)*remaining,source:plan.data?.title||'Planejamento',priority:'média',status:'open',dueOn:null});
   }
  }
 }
 for(const budget of budgets||[]){
  if(budget.data?.mode==='proposal')continue;
  if(!['presented','pending','open'].includes(budget.data?.status||'presented'))continue;
  const total=(budget.data?.items||[]).reduce((sum,item)=>sum+Number(item.quantity||0)*Number(item.unitPrice||0),0);
  list.push({id:'budget:'+budget.id,kind:'budget-open',title:budget.data?.title||'Orçamento',detail:'Orçamento apresentado em '+(budget.data?.presentedOn||'data a conferir')+', aguardando decisão.',amount:total,source:'Orçamento',priority:'média',status:'open',dueOn:null});
 }
 for(const control of controls||[]){
  for(const item of control.items||[]){
   if(Number(item.available||0)<=0)continue;
   list.push({id:'balance:'+control.targetId+':'+item.id,kind:'contract-balance',title:item.name+' — saldo contratado',detail:Number(item.available)+' '+(item.unit||'un.')+' a realizar do contrato “'+(control.title||'')+'”. Não é uma nova venda.',amount:0,source:control.title||'Contratação',priority:'média',status:'open',dueOn:null});
  }
 }
 for(const procedure of procedures||[]){
  const maintenanceOn=procedure.computed_maintenance_on||procedure.maintenance_on;
  if(!maintenanceOn||procedure.status==='cancelled')continue;
  const within=addDays(today||'9999-12-31',45);
  if(maintenanceOn>within||maintenanceOn<addDays(today||'9999-12-31',-60))continue;
  const linked=(appointments||[]).some(row=>['scheduled','confirmed'].includes(row.data?.status)&&row.data?.scheduledOn===maintenanceOn);
  list.push({id:'maintenance:'+procedure.id,kind:'maintenance',title:'Manutenção — '+(procedure.procedure_name||procedure.procedure_key||'Procedimento'),detail:linked?'Prevista para '+maintenanceOn+' e já agendada.':'Prevista para '+maintenanceOn+'.',amount:0,source:'Prontuário',priority:maintenanceOn<(today||'')?'alta':'média',status:linked?'scheduled':'open',dueOn:maintenanceOn});
 }
 for(const club of clubs||[]){
  const endOn=club.data?.endOn;
  if(!endOn||club.data?.status!=='active')continue;
  if(endOn>addDays(today||'9999-12-31',60))continue;
  list.push({id:'renewal:'+club.id,kind:'club-renewal',title:'Renovação do plano',detail:'Vigência até '+endOn+'. Combine a renovação antes do fim do plano.',amount:0,source:'Planos de Recorrência',priority:'alta',status:'open',dueOn:endOn});
 }
 return list;
}
function followUpSteps({procedures=[],rules=DEFAULT_FOLLOW_UP_RULES,interactions=[],paused=false,today,windowDays=60}={}){
 const byDate=new Map();
 const earliest=today?addDays(today,-windowDays):null;
 for(const procedure of procedures||[]){
  if(!procedure.performed_on||procedure.status==='cancelled')continue;
  if(earliest&&String(procedure.performed_on)<earliest)continue;
  const key=procedure.procedure_key||'other';
  for(const step of followUpRulesFor(key,rules)){
   const date=addDays(procedure.performed_on,step.days);
   const followUpKey=procedure.id+':'+step.days;
   const done=(interactions||[]).some(row=>(row.data||row).followUpKey===followUpKey);
   const status=done?'done':paused?'paused':date<(today||'9999-12-31')?'overdue':'scheduled';
   const entry=byDate.get(date)||{date,procedures:[],steps:[],status:'scheduled'};
   entry.procedures.push(procedure.procedure_name||procedure.procedure_key||'Procedimento');
   entry.steps.push({procedureId:procedure.id,procedureKey:key,days:step.days,label:step.label,status,followUpKey});
   entry.status=entry.steps.some(item=>item.status==='overdue')?'overdue':entry.steps.every(item=>item.status==='done')?'done':entry.steps.some(item=>item.status==='paused')?'paused':'scheduled';
   byDate.set(date,entry);
  }
 }
 return [...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
function relationshipNextActions({tasks=[],followUps=[],surveys=[],referrals=[],clubs=[],today,limit=6}={}){
 const actions=[];
 for(const step of followUps||[]){
  if(step.status!=='overdue'&&step.status!=='scheduled')continue;
  if(step.status==='scheduled'&&step.date>addDays(today||'9999-12-31',7))continue;
  actions.push({label:'Acompanhamento pós-procedimento',detail:[...new Set(step.procedures)].join(' · ')+' — '+(step.status==='overdue'?'atrasado desde ':'previsto para ')+step.date,action:'follow-up',dueOn:step.date,urgent:step.status==='overdue'});
 }
 for(const task of tasks||[])actions.push({label:task.display_name||task.reason||task.step_label||'Contato',detail:'Contato programado para '+task.scheduled_on,action:'task',dueOn:task.scheduled_on,urgent:String(task.scheduled_on||'9999')<(today||'')});
 for(const survey of surveys||[]){
  const data=survey.data||survey;
  if(data.kind==='nps'&&Number.isInteger(data.score)&&data.score<=6&&data.followUp?.status!=='resolved')actions.push({label:'Avaliação negativa — acompanhar',detail:'NPS '+data.score+'/10'+(data.respondedOn?' em '+data.respondedOn:''),action:'survey',dueOn:data.respondedOn||data.sentOn||null,urgent:true});
 }
 for(const referral of referrals||[]){
  const data=referral.data||referral;
  if(data.rewardStatus==='pending-approval')actions.push({label:'Recompensa de indicação — aprovar',detail:'Indicação de '+(data.referredName||'')+' convertida',action:'referral',dueOn:data.convertedOn||null,urgent:false});
 }
 for(const club of clubs||[]){
  const endOn=club.data?.endOn;
  if(endOn&&club.data?.status==='active'&&endOn<=addDays(today||'9999-12-31',60))actions.push({label:'Renovação do plano',detail:'Vigência até '+endOn,action:'renewal',dueOn:endOn,urgent:endOn<=(today||'')});
 }
 return actions.sort((a,b)=>(b.urgent-a.urgent)||String(a.dueOn||'9999').localeCompare(String(b.dueOn||'9999'))).slice(0,limit);
}
function relationshipAlerts({complaints=[],surveys=[]}={}){
 const open=(complaints||[]).filter(row=>['open','following'].includes((row.data||row).status));
 const negative=(surveys||[]).filter(row=>{const data=row.data||row;return data.kind==='nps'&&Number.isInteger(data.score)&&data.score<=6&&data.followUp?.status!=='resolved';});
 return {complaints:open,negativeSurveys:negative};
}
function relationshipHistoryItems({detailHistory=[],chartHistory=[],interactions=[],surveys=[],referrals=[],loyalty=[],cashback=[],complaints=[]}={}){
 const items=[];
 for(const event of detailHistory||[])items.push({on:event.sent_on||event.occurred_at||event.created_at||'',kind:'crm',title:event.title||event.kind||'Registro do relacionamento',detail:event.description||event.notes||'',automatic:String(event.kind||'').startsWith('task:'),source:'CRM'});
 for(const event of chartHistory||[])items.push({on:String(event.created_at||'').slice(0,10),kind:'chart',title:event.title||event.kind||'Ficha atualizada',detail:'',automatic:false,source:'Ficha'});
 for(const row of interactions||[])items.push({on:(row.data||row).occurredOn||String(row.created_at||'').slice(0,10),kind:'interaction',title:(row.data||row).subject||'Interação',detail:(row.data||row).notes||'',automatic:Boolean((row.data||row).automatic),source:'Relacionamento'});
 for(const row of surveys||[]){const data=row.data||row;if(data.status==='responded')items.push({on:data.respondedOn||'',kind:'survey',title:'Pesquisa de satisfação — '+(data.kind==='nps'?'NPS '+data.score+'/10':relationshipSurveyKindLabel(data.kind)),detail:data.comment||'',automatic:false,source:'Relacionamento'});}
 for(const row of referrals||[]){const data=row.data||row;items.push({on:data.convertedOn||data.attendedOn||data.scheduledOn||data.referredOn||'',kind:'referral',title:'Indicação — '+(data.referredName||''),detail:relationshipReferralStatusLabel(data.status),automatic:false,source:'Relacionamento'});}
 for(const row of loyalty||[]){const data=row.data||row;items.push({on:data.recordedOn||String(row.created_at||'').slice(0,10),kind:'loyalty',title:'Pontos — '+data.reason,detail:(data.points>0?'+':'')+data.points+' pontos',automatic:data.source==='automatic',source:'Relacionamento'});}
 for(const row of cashback||[]){const data=row.data||row;items.push({on:data.generatedOn||'',kind:'cashback',title:'Cashback — '+data.campaignName,detail:relationshipCashbackStatusLabel(data.status),automatic:false,source:'Relacionamento'});}
 for(const row of complaints||[]){const data=row.data||row;items.push({on:data.reportedOn||'',kind:'complaint',title:'Relato de intercorrência',detail:relationshipComplaintStatusLabel(data.status),automatic:false,source:'Relacionamento'});}
 return items.filter(item=>item.on).sort((a,b)=>String(b.on).localeCompare(String(a.on)));
}

// Frente B (13/12/2026) — aniversariantes, crédito do Clube do Botox e
// Planos de Recorrência. Funções puras: leem o estado que já existe
// (pacientes com data de nascimento, club_memberships e o catálogo de
// procedimentos classificados como plano) sem inventar aniversário, membro
// ou regra. A regra do crédito mora nos Benefícios do plano (Precificação);
// aqui ela é só lida, com o padrão confirmado pela Geane como fallback:
// R$ 200, válido no mês do aniversário, qualquer procedimento menos
// limpeza de pele.
const BIRTHDAY_CREDIT_DEFAULT={amount:200,validity:'birthday-month',excluded:['limpeza de pele']};
const catalogData=item=>(item&&typeof item==='object'?(item.data&&typeof item.data==='object'?item.data:item):{});
const PLAN_CLASSIFICATIONS=['plano','plano-recorrencia','plano-de-recorrencia','recurrence-plan','annual-club','clube-anual'];
const isRecurrencePlanItem=item=>{
 const d=catalogData(item);
 if(d.archived||d.status==='archived'||d.active===false)return false;
 const classification=fold(d.classification??d.classificacao??d.classificationId??'').replace(/\s+/g,'-');
 if(PLAN_CLASSIFICATIONS.includes(classification))return true;
 return d.type==='annual-club'||d.catalogType==='annual-club';
};
const planKindOf=item=>{
 const d=catalogData(item),kind=d.clubKind??d.planKind??d.kind;
 if(kind==='botox'||kind==='skin')return kind;
 const name=fold(d.name??d.label??d.title??'');
 if(/glow|botox/.test(name))return 'botox';
 if(/pele em dia|clube da pele/.test(name))return 'skin';
 return 'other';
};
function birthdayCreditRule(catalog=[]){
 const items=(Array.isArray(catalog)?catalog:[]).filter(isRecurrencePlanItem);
 const botox=items.find(item=>planKindOf(item)==='botox');
 const d=catalogData(botox);
 const benefits=d.benefits??d.beneficios??d.planBenefits??d.beneficiosDoPlano??{};
 const credit=(benefits&&typeof benefits==='object'
  ?benefits.birthdayCredit??benefits.creditoAniversario??benefits.creditoDeAniversario??benefits.aniversario
  :null)??d.birthdayCredit??d.creditoAniversario??null;
 if(!credit||typeof credit!=='object')return {...BIRTHDAY_CREDIT_DEFAULT,excluded:[...BIRTHDAY_CREDIT_DEFAULT.excluded],source:'default'};
 const amount=Number(credit.amount??credit.valor??credit.value);
 const rawExcluded=credit.excludedProcedures??credit.procedimentosExcluidos??credit.excluded??credit.excecoes;
 const excluded=Array.isArray(rawExcluded)
  ?rawExcluded.map(row=>typeof row==='string'?row.trim():String(row?.name??row?.label??row?.title??'').trim()).filter(Boolean)
  :[...BIRTHDAY_CREDIT_DEFAULT.excluded];
 const validity=credit.validity??credit.validade;
 return {
  amount:Number.isFinite(amount)&&amount>0?amount:BIRTHDAY_CREDIT_DEFAULT.amount,
  validity:typeof validity==='string'&&validity.trim()?validity.trim():BIRTHDAY_CREDIT_DEFAULT.validity,
  excluded,
  source:'plan-benefits',
 };
}
const birthDateOf=patient=>{
 const value=patient?.birth_date??patient?.birthDate??patient?.date_of_birth??patient?.identity?.birthDate??patient?.identityData?.birthDate;
 if(!day(value))return null;
 const date=new Date(value+'T12:00:00Z');
 return date.toISOString().slice(0,10)===value?value:null;
};
const isBotoxClubMember=patient=>Boolean(patient?.club_botox)||(patient?.club_memberships||[]).some(m=>m&&m.kind==='botox'&&!m.archived&&m.status!=='cancelled'&&m.status!=='encerrado');
// Aniversariantes de um mês (year/month do seletor), por dia. Quem não tem
// data de nascimento cadastrada não aparece — a contagem volta em
// withoutBirthDate para a tela explicar a ausência. 29/02 em ano não
// bissexto é celebrado em 28/02 (adjusted=true).
function birthdaysForMonth(patients=[],year,month,todayIso){
 const rows=[],seen=new Set();let withBirthDate=0,withoutBirthDate=0;
 const lastDay=new Date(Date.UTC(year,month,0)).getUTCDate();
 for(const patient of Array.isArray(patients)?patients:[]){
  if(!patient||patient.archived)continue;
  const id=patient.id??patient.person_id;
  if(id&&seen.has(id))continue;
  if(id)seen.add(id);
  const birth=birthDateOf(patient);
  if(!birth){withoutBirthDate++;continue;}
  withBirthDate++;
  const birthMonth=Number(birth.slice(5,7)),birthDay=Number(birth.slice(8,10));
  if(birthMonth!==month)continue;
  const occurrenceDay=Math.min(birthDay,lastDay);
  const occurrence=`${year}-${String(month).padStart(2,'0')}-${String(occurrenceDay).padStart(2,'0')}`;
  const diffDays=day(todayIso)?Math.round((Date.parse(occurrence+'T12:00:00Z')-Date.parse(todayIso+'T12:00:00Z'))/86400000):null;
  rows.push({patient,birthDate:birth,day:occurrenceDay,occurrence,adjusted:occurrenceDay!==birthDay,diffDays,botoxClub:isBotoxClubMember(patient)});
 }
 rows.sort((a,b)=>a.day-b.day||String(a.patient.name||'').localeCompare(String(b.patient.name||''),'pt-BR',{sensitivity:'base'}));
 return {rows,withBirthDate,withoutBirthDate,lastDay};
}
// Planos de Recorrência: puxa dos procedimentos classificados como plano
// quando eles existem no catálogo (sem cadastro duplicado) e conta as
// pacientes pelos contratos/clubes atuais (club_memberships). Sem catálogo
// classificado, as variantes nascem das próprias memberships para a
// contagem continuar real. Nunca soma sessões a executar.
function recurrencePlans(catalog=[],patients=[]){
 const membersByKind=new Map(),closedByKind=new Map();
 for(const patient of Array.isArray(patients)?patients:[]){
  if(!patient||patient.archived)continue;
  for(const m of patient.club_memberships||[]){
   if(!m||m.archived||m.status==='cancelled')continue;
   const kind=m.kind==='botox'||m.kind==='skin'?m.kind:'other';
   // Clube completo é encerrado (Geane, 15/12/2026): não conta como
   // ativo, mas aparece em Planos com selo Encerrado.
   const bucket=m.status==='encerrado'?closedByKind:membersByKind;
   if(!bucket.has(kind))bucket.set(kind,[]);
   bucket.get(kind).push({patient,membership:m});
  }
 }
 // Sem memberships (estado antigo), os selos club_botox/club_skin ainda contam.
 if(!membersByKind.size){
  for(const patient of Array.isArray(patients)?patients:[]){
   if(!patient||patient.archived)continue;
   for(const [flag,kind]of[['club_botox','botox'],['club_skin','skin']]){
    if(!patient[flag])continue;
    if(!membersByKind.has(kind))membersByKind.set(kind,[]);
    membersByKind.get(kind).push({patient,membership:{kind,name:kind==='botox'?'Clube do Botox':'Clube da Pele em Dia'}});
   }
  }
 }
 const catalogPlans=(Array.isArray(catalog)?catalog:[]).filter(isRecurrencePlanItem);
 const kinds=[...new Set([...catalogPlans.map(planKindOf),...membersByKind.keys(),...closedByKind.keys()])]
  .sort((a,b)=>({botox:0,skin:1,other:2}[a]-{botox:0,skin:1,other:2}[b]));
 return kinds.map(kind=>{
  const members=membersByKind.get(kind)||[];
  const patientIds=new Set(members.map(row=>row.patient.id??row.patient.person_id??row.patient.name));
  const items=catalogPlans.filter(item=>planKindOf(item)===kind);
  // Contagem por variante (correção 13/12/2026, foto da Geane): o
  // casamento antigo era só por id do catálogo OU nº exato de sessões.
  // No Pele em Dia a variante do catálogo tem 11 sessões e os contratos
  // têm 12 (e um personalizado de 8), então a variante mostrava
  // "0 pacientes" com as 4 pacientes listadas logo abaixo. Agora cada
  // paciente é atribuída à variante mais correspondente (id, nome do
  // plano/contrato, nº de sessões, valor) e nenhuma fica órfã: com uma
  // variante só, todas contam nela; sem casamento em várias variantes,
  // entram numa linha "Variante não identificada no catálogo" para a
  // soma das variantes bater com o total do plano.
  const variantScore=(item,membership)=>{
   const d=catalogData(item);
   const sessions=Number(d.sessions??d.sessionCount??d.sessoes);
   const catalogId=membership.catalogId??membership.catalog_id??(String(membership.id||'').startsWith('club:')?String(membership.id).slice(5):null);
   let score=0;
   // Vínculo genérico (variante sem sessões, ex. "Clube do Botox") não
   // vence variante específica que casa sessões + total exato da
   // contratação (caso Ingrid: 3 sessões, R$ 2.640 = 3x novos).
   const specific=Number.isInteger(sessions)&&sessions>0;
   if(catalogId&&catalogId===item.id)score=Math.max(score,specific?100:30);
   // Apelidos antigos: membership "skin"/"botox" x variante "club-skin".
   const memberKey=fold(catalogId||membership.id||'');
   if(memberKey&&fold(item.id).endsWith('-'+memberKey))score=Math.max(score,20);
   const variantName=fold(d.name??d.label??d.title??'');
   for(const label of [membership.planLabel,membership.name]){
    const text=fold(label||'');
    if(!text||!variantName)continue;
    if(text===variantName)score=Math.max(score,80);
    else if(variantName.includes(text)||text.includes(variantName))score=Math.max(score,60);
   }
   if(Number.isInteger(sessions)&&sessions>0&&membership.sessionsTotal===sessions)score=Math.max(score,50);
   const labelSessions=/(\d+)\s*(?:aplicac|sess)/.exec(fold(membership.planLabel||''));
   if(labelSessions&&Number(labelSessions[1])===sessions)score=Math.max(score,40);
   const total=Number(d.price??d.totalPrice??d.valorTotal),memberTotal=Number(membership.total??membership.totalPrice??membership.price);
   if(total>0&&memberTotal>0&&Math.abs(total-memberTotal)<0.01)score=Math.max(score,specific&&membership.sessionsTotal===sessions?95:30);
   const memberMonthly=Number(membership.monthlyPrice),variantMonthly=Number(d.monthlyPrice??d.valorMensal??d.monthly);
   if(specific&&membership.sessionsTotal===sessions&&memberMonthly>0&&variantMonthly>0&&Math.abs(memberMonthly-variantMonthly)<0.01)score=Math.max(score,90);
   return score;
  };
  const assigned=new Map(); // paciente -> índice da variante (ou -1)
  if(items.length){
   const bestByPatient=new Map();
   for(const {patient,membership}of members){
    const pid=patient.id??patient.person_id??patient.name;
    items.forEach((item,index)=>{
     const score=variantScore(item,membership),current=bestByPatient.get(pid);
     if(!current||score>current.score)bestByPatient.set(pid,{index,score});
    });
   }
   for(const [pid,best]of bestByPatient)assigned.set(pid,best.score>0?best.index:(items.length===1?0:-1));
  }
  let variants=items.map((item,index)=>{
   const d=catalogData(item);
   return {
    id:item.id,name:String(d.name??d.label??d.title??'Plano de recorrência'),
    sessions:Number.isInteger(Number(d.sessions??d.sessionCount??d.sessoes))?Number(d.sessions??d.sessionCount??d.sessoes):null,
    monthlyPrice:Number(d.monthlyPrice??d.valorMensal??d.monthly)>0?Number(d.monthlyPrice??d.valorMensal??d.monthly):null,
    totalPrice:Number(d.price??d.totalPrice??d.valorTotal)>0?Number(d.price??d.totalPrice??d.valorTotal):null,
    validityMonths:Number(d.validityMonths??d.vigenciaMeses??d.validity_months)>0?Number(d.validityMonths??d.vigenciaMeses??d.validity_months):12,
    patients:[...assigned.values()].filter(value=>value===index).length,
    fromCatalog:true,
   };
  });
  const unmatched=[...assigned.values()].filter(value=>value===-1).length;
  if(unmatched)variants.push({id:'membership:'+kind+':sem-variante',name:'Variante não identificada no catálogo',sessions:null,monthlyPrice:null,totalPrice:null,validityMonths:12,patients:unmatched,fromCatalog:false,unmatched:true});
  if(!variants.length){
   const byLabel=new Map();
   for(const {patient,membership}of members){
    const label=membership.planLabel&&membership.planLabel!==membership.name?membership.planLabel:(membership.name||'Plano de recorrência');
    if(!byLabel.has(label))byLabel.set(label,{id:'membership:'+kind+':'+fold(label),name:label,sessions:Number.isInteger(membership.sessionsTotal)?membership.sessionsTotal:null,monthlyPrice:null,totalPrice:null,validityMonths:12,patientIds:new Set(),fromCatalog:false});
    byLabel.get(label).patientIds.add(patient.id??patient.person_id??patient.name);
   }
   variants=[...byLabel.values()].map(({patientIds:ids,...variant})=>({...variant,patients:ids.size}));
  }
  const title=kind==='botox'?'Glow 365 · Clube do Botox':kind==='skin'?'Clube da Pele em Dia':(variants[0]?.name||members[0]?.membership?.name||'Plano de recorrência');
  return {kind,title,patients:patientIds.size,members,closedMembers:closedByKind.get(kind)||[],variants,fromCatalog:items.length>0};
 });
}

globalThis.GeaneRelationshipLib={
 own,fail,uuid,string,required,day,optionalDay,decimal,integer,stable,plain,optionalText,addDays,fold,
 RELATIONSHIP_CHANNELS,RELATIONSHIP_CHANNEL_IDS,relationshipChannelLabel,
 RELATIONSHIP_CONTACT_TIMES,RELATIONSHIP_CONTACT_TIME_IDS,relationshipContactTimeLabel,
 RELATIONSHIP_AESTHETIC_PREFERENCES,RELATIONSHIP_AESTHETIC_PREFERENCE_IDS,relationshipAestheticPreferenceLabel,
 RELATIONSHIP_TAG_COLORS,RELATIONSHIP_TAG_COLOR_IDS,AUTOMATIC_TAG_LABELS,automaticTagsFor,
 FOLLOW_UP_STEP_LABELS,DEFAULT_FOLLOW_UP_RULES,followUpRulesFor,
 RELATIONSHIP_AUTOMATION_KINDS,RELATIONSHIP_AUTOMATION_KIND_IDS,relationshipAutomationKindLabel,
 FORBIDDEN_AUTOMATION_KINDS,RELATIONSHIP_AUTOMATION_STATUSES,relationshipAutomationStatusLabel,
 RELATIONSHIP_LOYALTY_STATUSES,RELATIONSHIP_LOYALTY_STATUS_IDS,relationshipLoyaltyStatusLabel,
 MESSAGE_TEMPLATE_FIELDS,MESSAGE_TEMPLATE_FIELD_LABELS,MESSAGE_TEMPLATE_CATEGORIES,MESSAGE_TEMPLATE_CATEGORY_IDS,messageTemplateCategoryLabel,
 DEFAULT_MESSAGE_TEMPLATES,DEFAULT_TAG_DEFINITIONS,
 RELATIONSHIP_REWARD_TYPES,RELATIONSHIP_REWARD_TYPE_IDS,relationshipRewardTypeLabel,
 RELATIONSHIP_REWARD_STATUSES,RELATIONSHIP_REWARD_STATUS_IDS,relationshipRewardStatusLabel,
 RELATIONSHIP_REFERRAL_STATUSES,RELATIONSHIP_REFERRAL_STATUS_IDS,relationshipReferralStatusLabel,
 RELATIONSHIP_CASHBACK_STATUSES,RELATIONSHIP_CASHBACK_STATUS_IDS,relationshipCashbackStatusLabel,
 DEFAULT_LOYALTY_RULE,DEFAULT_CASHBACK_CAMPAIGNS,DEFAULT_RELATIONSHIP_SETTINGS,
 RELATIONSHIP_SURVEY_KINDS,RELATIONSHIP_SURVEY_KIND_IDS,relationshipSurveyKindLabel,
 npsBand,npsBandLabel,npsSummary,
 RELATIONSHIP_COMPLAINT_STATUSES,RELATIONSHIP_COMPLAINT_STATUS_IDS,relationshipComplaintStatusLabel,
 RELATIONSHIP_INTERACTION_TYPES,RELATIONSHIP_INTERACTION_TYPE_IDS,relationshipInteractionTypeLabel,
 RELATIONSHIP_OPPORTUNITY_KINDS,RELATIONSHIP_OPPORTUNITY_KIND_IDS,relationshipOpportunityKindLabel,
 validateRelationshipPreferences,validateRelationshipTagDefinition,validateRelationshipTagAssignment,
 validateRelationshipInteraction,loyaltyBalance,loyaltyPointsFor,validateRelationshipLoyaltyMovement,
 referralRewardAmount,validateRelationshipReferral,validateRelationshipSurvey,
 validateRelationshipAutomation,automationEffectiveStatus,
 validateRelationshipCashback,cashbackBalance,validateRelationshipComplaint,
 validateRelationshipOpportunity,validateMessageTemplate,validateRelationshipSettings,
 renderMessageTemplate,relationshipOpportunities,followUpSteps,relationshipNextActions,
 relationshipAlerts,relationshipHistoryItems,
 BIRTHDAY_CREDIT_DEFAULT,isRecurrencePlanItem,planKindOf,birthdayCreditRule,
 birthDateOf,isBotoxClubMember,birthdaysForMonth,recurrencePlans,
};

})();
