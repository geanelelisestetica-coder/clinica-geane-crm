import {validRelationshipDay,relationshipToday} from './relationship-engine.js';

export const DEFAULT_CAMPAIGN_ID='black-friday-2026';
export const CAMPAIGN_STAGES=[{id:'contact',label:'Entrar em contato',terminal:false},{id:'waiting',label:'Aguardando resposta',terminal:false},{id:'interested',label:'Demonstrou interesse',terminal:false},{id:'scheduled',label:'Agendou',terminal:false},{id:'won',label:'Fechou',terminal:true},{id:'lost',label:'Sem interesse nesta campanha',terminal:true}];
/** M7: transições permitidas do funil. Não dá para pular de contact direto
 * para won sem passar por scheduled; 'lost' é sempre permitido a partir de
 * uma fase não encerrada (a paciente pode desistir a qualquer momento), e
 * fases encerradas (won/lost) não mudam mais de fase. */
export const CAMPAIGN_STAGE_TRANSITIONS={
 contact:['waiting','interested','lost'],
 waiting:['contact','interested','scheduled','lost'],
 interested:['waiting','scheduled','lost'],
 scheduled:['interested','won','lost'],
 won:[],
 lost:[],
};
export function validateCampaignStageTransition(fromStage,toStage){
 if(!fromStage||fromStage===toStage)return true;
 const allowed=CAMPAIGN_STAGE_TRANSITIONS[fromStage]||[];
 if(allowed.includes(toStage))return true;
 const label=id=>CAMPAIGN_STAGES.find(stage=>stage.id===id)?.label||id;
 fail(`A fase não pode pular de ${label(fromStage)} direto para ${label(toStage)}. Próximas fases possíveis: ${allowed.map(label).join(', ')||'nenhuma — esta fase está encerrada'}.`);
}
export const DEFAULT_CAMPAIGN={id:DEFAULT_CAMPAIGN_ID,name:'Black Friday 2026',active:true,templates:{contact:'Olá, {primeiro_nome}! Aqui é da Clínica Geane. Estamos organizando a campanha de Black Friday e lembramos do seu interesse em {interesse}. Você gostaria de conversar sobre as condições e tirar suas dúvidas?',waiting:'Olá, {primeiro_nome}! Passando para saber se conseguiu ver nossa mensagem sobre a Black Friday da Clínica Geane. Se quiser, podemos conversar sobre {interesse}.',interested:'Olá, {primeiro_nome}! Que bom saber do seu interesse em {interesse}. Qual seria um bom momento para conversarmos sobre a avaliação e as condições da campanha?',scheduled:'Olá, {primeiro_nome}! Estamos à disposição para esclarecer suas dúvidas sobre o agendamento e {interesse}. Se precisar ajustar alguma informação, fale com a Clínica Geane.',won:'Olá, {primeiro_nome}! Obrigada pela confiança na Clínica Geane. Ficamos à disposição para orientar os próximos passos combinados com você.',lost:'Olá, {primeiro_nome}! Obrigada por nos responder. Registramos sua decisão sobre esta campanha e seguimos à disposição quando você quiser conversar.'}};
const fold=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const own=value=>value&&typeof value==='object'&&!Array.isArray(value);
const stageIds=new Set(CAMPAIGN_STAGES.map(stage=>stage.id));
const fail=(message,status=400)=>{const error=new Error(message);error.status=status;throw error;};
const text=(value,max)=>typeof value==='string'&&value.length<=max;
const optionalDay=value=>value===null||validRelationshipDay(value);
const labels={botox:'Botox',biostimulator:'Bioestimulador'};
const patterns={botox:/\b(?:botox|toxina(?:\s+botulinica)?)\b/g,biostimulator:/\b(?:bio(?:\s*estimulador(?:es)?|estimulacao)?|bioestimulacao)\b/g};
const interestIntent=/\b(?:interess(?:e|ada|ado|adas|ados)|quer(?:o|em)?|gostaria|deseja?|pretend(?:e|o)|busca|procura|orcamento|cotacao|avaliar|avalia[cç]ao)\b/;
const negative=/\b(?:nao(?!\s+(?:so|somente|apenas)\b)|nem|sem\s+interesse|desinteressad[ao]|recus(?:a|ou)|desisti(?:u|r)|dispensa|contraindicad[ao])\b/;
const historical=/\b(?:ja\s+(?:fez|fiz|realizou|aplicou)|realizad[oa]|aplicad[oa]|fez|fiz|retorno|pos(?:[\s-]*procedimento)?|manutencao)\b/;

/** Dedicated interest fields imply interest; notes require an explicit intention. */
export function campaignInterestEvidence(patient,records=[]){
 const personId=patient?.person_id||patient?.id,ownRecords=records.filter(record=>record.person_id===personId&&!record.archived&&!record.merged_into),sources=[];
 for(const record of ownRecords){sources.push({recordId:record.id,field:'interest',text:String(record.cells?.[5]||'')});sources.push({recordId:record.id,field:'notes',text:String(record.cells?.[3]||'')});}
 if(!ownRecords.length){sources.push({recordId:null,field:'interest',text:String(patient?.interest||'')});sources.push({recordId:null,field:'notes',text:String(patient?.notes||'')});}
 const evidence=[],found=new Set();
 for(const source of sources){for(const clause of source.text.split(/[\n;.!?,]+|\b(?:mas|por[eé]m|entretanto)\b|\be\s+(?=(?:quer|tem\s+interesse|gostaria|deseja|pretende)\b)/iu)){const normalized=fold(clause).trim();if(!normalized)continue;
  for(const [key,pattern]of Object.entries(patterns)){pattern.lastIndex=0;for(const match of normalized.matchAll(pattern)){const prefix=normalized.slice(0,match.index),suffix=normalized.slice(match.index+match[0].length),nearBefore=prefix.slice(-110),nearAfter=suffix.slice(0,55),negated=negative.test(nearBefore)||/^\s*(?:[-:]\s*)?(?:nao|sem\s+interesse|recusad[oa])\b/.test(nearAfter),hasIntent=interestIntent.test(nearBefore)||/^\s*(?:[-:]\s*)?(?:tem\s+interesse|interessad[oa]|quer|deseja)\b/.test(nearAfter);
   if(negated||source.field==='notes'&&!hasIntent||source.field==='interest'&&historical.test(nearBefore+nearAfter)&&!hasIntent)continue;
   found.add(key);if(evidence.length<40&&!evidence.some(row=>row.recordId===source.recordId&&row.field===source.field&&row.procedureKey===key&&row.text===clause.trim().slice(0,600)))evidence.push({recordId:source.recordId,field:source.field,procedureKey:key,text:clause.trim().slice(0,600)});
  }}
 }}
 return {interests:['botox','biostimulator'].filter(key=>found.has(key)),evidence};
}

export function campaignContactPolicy(patient={}){
 if(patient.archived)return {allowed:false,enroll:false,reason:'Paciente arquivada.'};
 if(patient.special_offer_only===true||patient.lost===true||patient.contact_preference==='do_not_contact'||patient.category_id==='lost'||patient.category?.id==='lost')return {allowed:false,enroll:false,reason:'A preferência atual da paciente não permite contato.'};
 return {allowed:true,enroll:true,reason:''};
}
export function campaignPhone(value){let digits=String(value??'').replace(/\D/g,'');if([10,11].includes(digits.length))digits='55'+digits;if(!/^55[1-9]\d(?:9\d{8}|[2-8]\d{7})$/.test(digits)||/^(\d)\1+$/.test(digits.slice(4)))return '';return digits;}
export function personalizeCampaignMessage(template,patient,interests=[]){const name=String(patient?.name||'').trim(),interest=interests.map(key=>labels[key]||key).join(' e ')||String(patient?.interest||'').trim()||'os cuidados que você procura';return String(template||'').replace(/\{(name|nome|primeiro_nome|interesse)\}/g,(_,key)=>key==='primeiro_nome'?name.split(/\s+/)[0]||'':key==='interesse'?interest:name);}
export function validateCampaignSettings(value){
 if(!own(value)||!Object.keys(value).length||Object.keys(value).some(key=>!['name','active','templates'].includes(key)))fail('Confira os dados e as mensagens da campanha.');
 const out={};if(value.name!==undefined){if(!text(value.name,240)||!value.name.trim())fail('Informe o nome da campanha.');out.name=value.name.trim();}if(value.active!==undefined){if(typeof value.active!=='boolean')fail('Confira a situação da campanha.');out.active=value.active;}
 if(value.templates!==undefined){if(!own(value.templates)||Object.keys(value.templates).some(key=>!stageIds.has(key))||Object.values(value.templates).some(value=>!text(value,8000)))fail('Confira as mensagens de cada fase da campanha.');out.templates={...value.templates};}
 return out;
}
export function validateCampaignRecipientPatch(value,{fromStage}={}){
 if(!own(value)||!Object.keys(value).length||Object.keys(value).some(key=>!['stage','draft','draftStage','drafts','nextOn','appointmentOn','notes'].includes(key)))fail('Confira a fase, a mensagem e as datas desta paciente.');
 const out={};if(value.stage!==undefined){if(!stageIds.has(value.stage))fail('Escolha uma fase válida da campanha.');if(fromStage!==undefined)validateCampaignStageTransition(fromStage,value.stage);out.stage=value.stage;}
 for(const key of ['nextOn','appointmentOn'])if(value[key]!==undefined){if(!optionalDay(value[key]))fail('Informe uma data válida ou deixe o campo vazio.');out[key]=value[key];}
 if(value.notes!==undefined){if(!text(value.notes,8000))fail('A observação deve ter até 8.000 caracteres.');out.notes=value.notes;}
 if(value.drafts!==undefined){if(!own(value.drafts)||Object.keys(value.drafts).some(key=>!stageIds.has(key))||Object.values(value.drafts).some(value=>!text(value,8000)))fail('Confira os rascunhos das mensagens de cada fase.');out.drafts={...value.drafts};}
 if(value.draft!==undefined){if(!text(value.draft,8000)||!stageIds.has(value.draftStage||value.stage))fail('Escolha a fase da mensagem e confira o texto.');out.drafts={...(out.drafts||{}),[value.draftStage||value.stage]:value.draft};}
 return out;
}

export function buildCampaignState({campaigns=[],recipients=[],events=[],patients=[],records=[]},{campaignId=DEFAULT_CAMPAIGN_ID,today=relationshipToday()}={}){
 const configs=campaigns.map(row=>({...DEFAULT_CAMPAIGN,...row.data,id:row.id,version:row.version,templates:{...DEFAULT_CAMPAIGN.templates,...row.data?.templates}}));if(!configs.some(row=>row.id===DEFAULT_CAMPAIGN_ID))configs.push({...DEFAULT_CAMPAIGN,version:0});const campaign=configs.find(row=>row.id===campaignId);if(!campaign)fail('Campanha não encontrada.',404);
 const personMap=new Map(patients.map(patient=>[patient.person_id||patient.id,patient]));
 const rows=recipients.filter(row=>row.campaign_id===campaignId).map(row=>{const personId=row.person_id,patient=personMap.get(personId),policy=patient?campaignContactPolicy(patient):{allowed:false,reason:'A paciente não foi encontrada no CRM.'},phone=campaignPhone(patient?.phone),interests=row.interests||[],drafts=row.drafts||{},stage=row.stage,definition=CAMPAIGN_STAGES.find(item=>item.id===stage),template=drafts[stage]?.trim()?drafts[stage]:campaign.templates[stage],message=personalizeCampaignMessage(template,patient,interests),blockedReason=!policy.allowed?policy.reason:!phone?'Confira o telefone desta paciente.':'',canContact=campaign.active!==false&&!blockedReason&&!row.removed,phaseSent=row.sent_by_stage?.[stage]?.on||(row.last_sent_stage===stage?row.last_sent_on:null),nextOn=row.next_on?String(row.next_on).slice(0,10):null,requiresDate=['waiting','scheduled'].includes(stage),due=(!requiresDate||Boolean(nextOn))&&(!nextOn||nextOn<=today),alreadySent=Boolean(phaseSent&&(!nextOn||nextOn<String(phaseSent).slice(0,10))),sentTodayWithoutFollowUp=String(row.last_sent_on||'').slice(0,10)===today&&!nextOn,queueEligible=Boolean(campaign.active&&!row.removed&&!definition?.terminal&&canContact&&due&&!alreadySent&&!sentTodayWithoutFollowUp);
  return {id:row.id,version:row.version,personId,name:patient?.name||'Paciente não encontrada',phone:patient?.phone||'',stage,stageLabel:definition?.label||stage,removed:row.removed,source:row.source,interests,evidence:row.evidence||[],drafts,message,nextOn,appointmentOn:row.appointment_on?String(row.appointment_on).slice(0,10):null,notes:row.notes||'',lastSentOn:row.last_sent_on?String(row.last_sent_on).slice(0,10):null,lastSentStage:row.last_sent_stage||null,sentByStage:row.sent_by_stage||{},canContact,blockedReason,whatsappUrl:canContact?'https://wa.me/'+phone+'?text='+encodeURIComponent(message):'',callUrl:canContact?'tel:+'+phone:'',due,alreadySent,queueEligible,createdAt:row.created_at,updatedAt:row.updated_at};
 }).sort((a,b)=>String(a.createdAt||'').localeCompare(String(b.createdAt||''))||String(a.id).localeCompare(String(b.id)));
 const active=rows.filter(row=>!row.removed),queue=rows.filter(row=>row.queueEligible),byStage=Object.fromEntries(CAMPAIGN_STAGES.map(stage=>[stage.id,active.filter(row=>row.stage===stage.id).length]));
 const options=patients.map(patient=>{const id=patient.person_id||patient.id,member=rows.find(row=>row.personId===id),policy=campaignContactPolicy(patient),evidence=campaignInterestEvidence(patient,records);return {id,name:patient.name,phone:patient.phone,interest:patient.interest||'',interests:evidence.interests,evidence:evidence.evidence,archived:Boolean(patient.archived),blockedReason:policy.allowed?(campaignPhone(patient.phone)?'':'Confira o telefone desta paciente.'):policy.reason,enrolled:Boolean(member&&!member.removed),removed:Boolean(member?.removed),autoEligible:campaign.active!==false&&policy.enroll&&evidence.interests.length>0};}).sort((a,b)=>String(a.name).localeCompare(String(b.name),'pt-BR')||a.id.localeCompare(b.id));
 return {campaigns:configs,campaign,stages:CAMPAIGN_STAGES,recipients:rows,queue,queueIds:queue.map(row=>row.id),summary:{total:active.length,byStage,ready:queue.length,blocked:active.filter(row=>row.blockedReason).length,removed:rows.length-active.length},patients:options,history:events.filter(event=>event.campaign_id===campaignId),today};
}
