// Modelos de mensagens, etiquetas e regras do Relacionamento da ficha
// (auditoria 14/12/2026): a aba Relacionamento → "Modelos e regras"
// chamava 6 ações que não existiam no servidor (caminho vazio — leitura
// 405, gravação 404). Estas ações são a implementação real.
//
// Armazenamento (sem migração nova): mesmo padrão dos modelos de
// documento (lib/document-templates-repository.js) — linhas em
// geane_sheet.clinic_catalog com prefixos próprios, versionadas e
// idempotentes por requestId via apply_clinic_catalog. Os prefixos são
// filtrados da leitura do catálogo de procedimentos
// (lib/clinic-settings-repository.js) e do estado de relacionamento
// (lib/relationship-repository.js), para nunca aparecerem como itens do
// catálogo. Os padrões (modelos/etiquetas/regras) vêm de
// public/relationship-lib.js e valem com versão 0 até a primeira edição,
// como nos modelos de documento.
import {createHash,randomUUID} from 'node:crypto';
import '../public/relationship-lib.js';

const {
 DEFAULT_MESSAGE_TEMPLATES,DEFAULT_TAG_DEFINITIONS,DEFAULT_RELATIONSHIP_SETTINGS,
 validateMessageTemplate,validateRelationshipTagDefinition,validateRelationshipSettings,
} = globalThis.GeaneRelationshipLib;

export const RELATIONSHIP_TEMPLATE_ROW_PREFIX='rel-template-';
export const RELATIONSHIP_TAGDEF_ROW_PREFIX='rel-tagdef-';
export const RELATIONSHIP_SETTINGS_ROW_ID='rel-settings-main';
export const RELATIONSHIP_SETTINGS_ROW_PREFIXES=[RELATIONSHIP_TEMPLATE_ROW_PREFIX,RELATIONSHIP_TAGDEF_ROW_PREFIX,'rel-settings-'];
export const isRelationshipSettingsCatalogRow=id=>RELATIONSHIP_SETTINGS_ROW_PREFIXES.some(prefix=>String(id||'').startsWith(prefix));

const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const fail=(message,status=400)=>{const error=new Error(message);error.status=status;throw error;};
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
const validRowId=(value,defaults)=>typeof value==='string'&&value.length>0&&(uuid(value)||defaults.some(row=>row.id===value));

// Gravação versionada/idempotente pelo mesmo contrato do catálogo:
// apply_clinic_catalog confere o requestId antes da versão (reenvio
// devolve o resultado original) e a versão vira 409 em conflito.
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

async function readRows(db,prefix){
 const saved=await db`SELECT id,version,data FROM geane_sheet.clinic_catalog WHERE id LIKE ${prefix+'%'}`;
 return saved||[];
}

// Padrões com versão 0 + linhas salvas por cima (linha inválida é
// ignorada, o padrão continua valendo — mesmo cuidado dos documentos).
function mergeDefaults(defaults,saved,prefix,validate){
 const byId=new Map(defaults.map(row=>[row.id,{...structuredClone(row),version:0,standard:true}]));
 for(const row of saved){
  const id=String(row.id||'').slice(prefix.length);
  if(!id)continue;
  let data;try{data=validate(row.data||{});}catch{continue;}
  byId.set(id,{...data,id,version:row.version||1,standard:defaults.some(item=>item.id===id)});
 }
 return [...byId.values()];
}

export async function readRelationshipTemplates(db){
 const templates=mergeDefaults(DEFAULT_MESSAGE_TEMPLATES,await readRows(db,RELATIONSHIP_TEMPLATE_ROW_PREFIX),RELATIONSHIP_TEMPLATE_ROW_PREFIX,validateMessageTemplate);
 return templates.sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
}

export async function readRelationshipTagDefinitions(db){
 const definitions=mergeDefaults(DEFAULT_TAG_DEFINITIONS,await readRows(db,RELATIONSHIP_TAGDEF_ROW_PREFIX),RELATIONSHIP_TAGDEF_ROW_PREFIX,validateRelationshipTagDefinition);
 return definitions.sort((a,b)=>a.label.localeCompare(b.label,'pt-BR'));
}

export async function readRelationshipSettings(db){
 const [row]=await db`SELECT id,version,data FROM geane_sheet.clinic_catalog WHERE id=${RELATIONSHIP_SETTINGS_ROW_ID}`;
 if(!row)return {...structuredClone(DEFAULT_RELATIONSHIP_SETTINGS),version:0};
 try{return {...validateRelationshipSettings(row.data||{}),version:row.version||1};}
 catch{return {...structuredClone(DEFAULT_RELATIONSHIP_SETTINGS),version:row.version||1};}
}

function validateSaveRequest(body,defaults,label){
 if(!body||!uuid(body.requestId)||!Number.isInteger(body.version)||body.version<0)fail(`Atualize ${label} antes de salvar.`);
 if(!validRowId(body.id,defaults))fail(`Confira ${label}.`);
 return body;
}

export async function saveRelationshipTemplate(db,body,actor={}){
 validateSaveRequest(body,DEFAULT_MESSAGE_TEMPLATES,'os modelos');
 const data=validateMessageTemplate(body.data);
 const result=await applyCatalogRow(db,{rowId:RELATIONSHIP_TEMPLATE_ROW_PREFIX+body.id,version:body.version,requestId:body.requestId,data,actor});
 return {ok:true,result,templates:await readRelationshipTemplates(db)};
}

export async function saveRelationshipTagDefinition(db,body,actor={}){
 validateSaveRequest(body,DEFAULT_TAG_DEFINITIONS,'as etiquetas');
 const data=validateRelationshipTagDefinition(body.data);
 const result=await applyCatalogRow(db,{rowId:RELATIONSHIP_TAGDEF_ROW_PREFIX+body.id,version:body.version,requestId:body.requestId,data,actor});
 return {ok:true,result,definitions:await readRelationshipTagDefinitions(db)};
}

// A interface salva as regras sem id/versão (é um registro único da
// clínica): a versão atual é lida aqui, na hora de gravar. Se outra
// janela salvar no meio, apply_clinic_catalog recusa com 409.
export async function saveRelationshipSettings(db,body,actor={}){
 if(!body||!uuid(body.requestId))fail('Atualize as regras antes de salvar.');
 const data=validateRelationshipSettings(body.data);
 const current=await readRelationshipSettings(db);
 const version=Number.isInteger(body.version)&&body.version>=0?body.version:current.version;
 const result=await applyCatalogRow(db,{rowId:RELATIONSHIP_SETTINGS_ROW_ID,version,requestId:body.requestId,data,actor});
 return {ok:true,result,settings:await readRelationshipSettings(db)};
}

const SAVE_LIMIT=60000;
async function readBody(request,label){
 const raw=await request.text();
 if(raw.length>SAVE_LIMIT)fail(`O registro excede o limite permitido.`,413);
 try{return JSON.parse(raw);}catch{fail(`Solicitação inválida (${label}).`);}
}

export async function relationshipSettingsRoute(db,action,request,actor={}){
 if(action==='relationship-templates'){
  if(request.method!=='GET')fail('Método não permitido.',405);
  return {templates:await readRelationshipTemplates(db)};
 }
 if(action==='relationship-tag-definitions'){
  if(request.method!=='GET')fail('Método não permitido.',405);
  return {definitions:await readRelationshipTagDefinitions(db)};
 }
 if(action==='relationship-settings'){
  if(request.method!=='GET')fail('Método não permitido.',405);
  return {settings:await readRelationshipSettings(db)};
 }
 if(request.method!=='POST')fail('Método não permitido.',405);
 if(action==='relationship-templates-save')return saveRelationshipTemplate(db,await readBody(request,'modelo'),actor);
 if(action==='relationship-tag-definitions-save')return saveRelationshipTagDefinition(db,await readBody(request,'etiqueta'),actor);
 if(action==='relationship-settings-save')return saveRelationshipSettings(db,await readBody(request,'regras'),actor);
 return null;
}
