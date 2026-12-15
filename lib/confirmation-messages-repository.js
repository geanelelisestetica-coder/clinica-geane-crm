// Modelo de confirmação de agenda + marcação "Mensagem enviada"
// (Geane, 15/12/2026): gravados no servidor para valer em todos os
// aparelhos. Mesmo padrão dos modelos de documento/regras: linhas em
// geane_sheet.clinic_catalog com prefixo próprio, versionadas e
// idempotentes por requestId via apply_clinic_catalog, filtradas da
// leitura do catálogo (lib/clinic-settings-repository.js).
import {createHash,randomUUID} from 'node:crypto';

export const CONFIRMATION_ROW_PREFIX='confirmacao-';
export const CONFIRMATION_TEMPLATE_ROW_ID='confirmacao-modelo';
export const CONFIRMATION_SENT_ROW_ID='confirmacao-enviadas';
export const isConfirmationCatalogRow=id=>String(id||'').startsWith(CONFIRMATION_ROW_PREFIX);
export const DEFAULT_CONFIRMATION_TEMPLATE='Olá, {nome}! Confirmando seu atendimento de {data} às {hora} — {procedimento}. Pode confirmar por aqui?';

const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const fail=(message,status=400)=>{const error=new Error(message);error.status=status;throw error;};
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;

export function validateConfirmationTemplate(data){
 const template=String(data?.template||'').trim();
 if(!template||template.length>600)fail('Confira o modelo da mensagem de confirmação.');
 return {template};
}

// Marcações antigas saem do mapa para a linha não crescer sem fim:
// confirmação é do dia; 60 dias de folga cobrem qualquer conferência.
export function pruneSentMap(sent,now=new Date()){
 const limit=new Date(now.getTime()-60*24*60*60*1000).toISOString();
 const out={};
 for(const [key,value] of Object.entries(sent&&typeof sent==='object'?sent:{})){
  if(typeof key==='string'&&key.length<=300&&typeof value==='string'&&value>=limit)out[key]=value;
 }
 return out;
}

export function validateConfirmationSent(data,now=new Date()){
 if(!data||typeof data!=='object'||Array.isArray(data))fail('Confira as marcações de mensagem enviada.');
 return {sent:pruneSentMap(data.sent,now)};
}

async function applyCatalogRow(db,{rowId,version,requestId,data,actor}){
 const fingerprint=createHash('sha256').update(JSON.stringify(stable({id:rowId,version,data}))).digest('hex');
 const payload={id:rowId,version,requestId,data,fingerprint,eventId:randomUUID(),actorName:actor?.actorName||'Equipe'};
 try{
  const [row]=await db`SELECT geane_sheet.apply_clinic_catalog(${JSON.stringify(payload)}::jsonb) AS result`;
  return row.result;
 }catch(error){
  if(error?.code==='40001')fail('Os dados mudaram em outra janela. Atualize antes de salvar.',409);
  throw error;
 }
}

export async function readConfirmationMessages(db){
 const rows=await db`SELECT id,version,data FROM geane_sheet.clinic_catalog WHERE id LIKE ${CONFIRMATION_ROW_PREFIX+'%'}`;
 const templateRow=(rows||[]).find(row=>row.id===CONFIRMATION_TEMPLATE_ROW_ID);
 const sentRow=(rows||[]).find(row=>row.id===CONFIRMATION_SENT_ROW_ID);
 let template=DEFAULT_CONFIRMATION_TEMPLATE;
 if(templateRow){try{template=validateConfirmationTemplate(templateRow.data||{}).template;}catch{}}
 let sent={};
 if(sentRow){try{sent=validateConfirmationSent(sentRow.data||{}).sent;}catch{}}
 return {template,templateVersion:templateRow?.version||0,sent,sentVersion:sentRow?.version||0};
}

function validateSaveRequest(body,label){
 if(!body||!uuid(body.requestId)||!Number.isInteger(body.version)||body.version<0)fail(`Atualize ${label} antes de salvar.`);
 return body;
}

export async function saveConfirmationTemplate(db,body,actor={}){
 validateSaveRequest(body,'o modelo');
 const data=validateConfirmationTemplate(body.data);
 const result=await applyCatalogRow(db,{rowId:CONFIRMATION_TEMPLATE_ROW_ID,version:body.version,requestId:body.requestId,data,actor});
 return {ok:true,result,...await readConfirmationMessages(db)};
}

export async function saveConfirmationSent(db,body,actor={}){
 validateSaveRequest(body,'as marcações');
 const data=validateConfirmationSent(body.data);
 const result=await applyCatalogRow(db,{rowId:CONFIRMATION_SENT_ROW_ID,version:body.version,requestId:body.requestId,data,actor});
 return {ok:true,result,...await readConfirmationMessages(db)};
}

const SAVE_LIMIT=60000;
async function readBody(request,label){
 const raw=await request.text();
 if(raw.length>SAVE_LIMIT)fail('O registro excede o limite permitido.',413);
 try{return JSON.parse(raw);}catch{fail(`Solicitação inválida (${label}).`);}
}

export async function confirmationMessagesRoute(db,action,request,actor={}){
 if(action==='clinic-confirmation'){
  if(request.method!=='GET')fail('Método não permitido.',405);
  return readConfirmationMessages(db);
 }
 if(request.method!=='POST')fail('Método não permitido.',405);
 if(action==='clinic-confirmation-template-save')return saveConfirmationTemplate(db,await readBody(request,'modelo'),actor);
 if(action==='clinic-confirmation-sent-save')return saveConfirmationSent(db,await readBody(request,'marcações'),actor);
 return null;
}
