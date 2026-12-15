import { createHash, randomUUID } from 'node:crypto';
import { buildClinicCatalog, clinicPricingPayload, validCatalogId, validateClinicCatalogItem } from './clinic-settings.js';
import { DOCUMENT_TEMPLATE_ROW_PREFIX } from './document-templates-repository.js';
import { isRelationshipSettingsCatalogRow } from './relationship-settings-repository.js';
import { confirmationMessagesRoute, isConfirmationCatalogRow } from './confirmation-messages-repository.js';
import { PRICING_BASIS_CATALOG_ID, defaultPricingBasis, validatePricingBasis } from './procedure-costing.js';
import { readProcedurePricing } from './procedure-pricing.js';
export const CLINIC_SETTINGS_TABLES={clinicCatalog:'clinic_catalog',clinicCatalogEvents:'clinic_catalog_events',clinicCatalogRequests:'clinic_catalog_requests'};
const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const fail=(message,status=400)=>{const error=new Error(message);error.status=status;throw error;};
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
export async function readClinicSettings(db,{readPublished=readProcedurePricing}={}){
 const saved=await db`SELECT id,version,data,updated_at FROM geane_sheet.clinic_catalog ORDER BY id`;
 const basisRow=saved.find(row=>row.id===PRICING_BASIS_CATALOG_ID);
 let pricingBasis=defaultPricingBasis(),pricingBasisVersion=0;
 if(basisRow){try{pricingBasis=validatePricingBasis(basisRow.data);pricingBasisVersion=basisRow.version||0;}catch{pricingBasis=defaultPricingBasis();}}
 const catalogRows=saved.filter(row=>row.id!==PRICING_BASIS_CATALOG_ID&&!String(row.id||'').startsWith(DOCUMENT_TEMPLATE_ROW_PREFIX)&&!String(row.id||'').startsWith('agenda-')&&!isRelationshipSettingsCatalogRow(row.id)&&!isConfirmationCatalogRow(row.id));
 let published={items:[]},notice='';try{published=await readPublished();}catch{notice='A fonte de preços anterior está indisponível. Os itens compartilhados da clínica continuam disponíveis.';}
 return {items:buildClinicCatalog(JSON.parse(JSON.stringify(catalogRows)),published),notice,pricingBasis,pricingBasisVersion};
}
export async function readClinicProcedurePricing(db,options){const state=await readClinicSettings(db,options);return clinicPricingPayload(state.items,state.notice,state.pricingBasis);}
export function validateClinicCatalogRequest(body){
 if(!body||!uuid(body.requestId)||!validCatalogId(body.id)||!Number.isInteger(body.version)||body.version<0)fail('Atualize o catálogo antes de salvar.');
 return validateClinicCatalogItem(body.data);
}
export async function saveClinicCatalog(db,body,actor={},options){
 const data=validateClinicCatalogRequest(body),fingerprint=createHash('sha256').update(JSON.stringify(stable(body))).digest('hex'),payload={...body,data,fingerprint,eventId:randomUUID(),actorName:actor.actorName||'Equipe'};
 const [row]=await db`SELECT geane_sheet.apply_clinic_catalog(${JSON.stringify(payload)}::jsonb) AS result`;
 return {ok:true,result:row.result,state:await readClinicSettings(db,options)};
}
export function validatePricingBasisRequest(body){
 if(!body||!uuid(body.requestId)||!Number.isInteger(body.version)||body.version<0)fail('Atualize a base de precificação antes de salvar.');
 return validatePricingBasis(body.data);
}
export async function savePricingBasis(db,body,actor={},options){
 const data=validatePricingBasisRequest(body),fingerprint=createHash('sha256').update(JSON.stringify(stable(body))).digest('hex'),payload={id:PRICING_BASIS_CATALOG_ID,version:body.version,requestId:body.requestId,data,fingerprint,eventId:randomUUID(),actorName:actor.actorName||'Equipe'};
 const [row]=await db`SELECT geane_sheet.apply_clinic_catalog(${JSON.stringify(payload)}::jsonb) AS result`;
 return {ok:true,result:row.result,state:await readClinicSettings(db,options)};
}

// Apagar procedimento (13/12/2026): só sem histórico vinculado. Com
// histórico (contratação, orçamento, atendimento ou lançamento financeiro
// citando o item), apaga nada: a Geane desativa — some das escolhas novas
// e o histórico fica intacto. O apagar grava uma lápide (deleted) pelo
// mesmo caminho versionado do catálogo; nenhuma linha é removida do banco.
export async function catalogHistoryCount(db,id){
 const pattern='%"'+id+'"%';
 const [row]=await db`SELECT /*clinic_catalog_history*/ (SELECT count(*) FROM geane_sheet.patient_chart_entries WHERE data::text LIKE ${pattern}) + (SELECT count(*) FROM geane_sheet.finance_items WHERE data::text LIKE ${pattern}) AS count`;
 return Number(row?.count)||0;
}
export async function deleteClinicCatalog(db,body,actor={},options){
 if(!body||!uuid(body.requestId)||!validCatalogId(body.id)||!Number.isInteger(body.version)||body.version<0)fail('Atualize o catálogo antes de apagar.');
 const state=await readClinicSettings(db,options);
 const item=state.items.find(row=>row.id===body.id);
 if(!item)fail('Este procedimento já não está no catálogo.',404);
 if((item.version||0)!==body.version)fail('Este procedimento mudou em outra janela. Atualize a precificação antes de apagar.',409);
 const history=await catalogHistoryCount(db,body.id);
 if(history>0)fail(`"${item.name}" já tem histórico vinculado (${history} ${history===1?'registro':'registros'}), então não pode ser apagado. Desative o procedimento: ele some das escolhas novas e o histórico fica intacto.`,409);
 const data=validateClinicCatalogItem({...item,active:false,deleted:true});
 const fingerprint=createHash('sha256').update(JSON.stringify(stable({id:body.id,version:body.version,requestId:body.requestId,data}))).digest('hex');
 const payload={id:body.id,version:body.version,requestId:body.requestId,data,fingerprint,eventId:randomUUID(),actorName:actor.actorName||'Equipe'};
 const [row]=await db`SELECT geane_sheet.apply_clinic_catalog(${JSON.stringify(payload)}::jsonb) AS result`;
 return {ok:true,result:row.result,state:await readClinicSettings(db,options)};
}
export async function clinicSettingsRoute(db,action,request,url,actor={},options){
 if(action.startsWith('clinic-confirmation'))return confirmationMessagesRoute(db,action,request,actor);
 if(action==='clinic-settings'){if(request.method!=='GET')fail('Método não permitido.',405);return readClinicSettings(db,options);}
 if(action==='clinic-pricing-basis-save'){if(request.method!=='POST')fail('Método não permitido.',405);const raw=await request.text();if(raw.length>15000)fail('A base de precificação excede o limite permitido.',413);let body;try{body=JSON.parse(raw);}catch{fail('Solicitação de precificação inválida.');}return savePricingBasis(db,body,actor,options);}
 if(action==='clinic-catalog-delete'){if(request.method!=='POST')fail('Método não permitido.',405);const raw=await request.text();if(raw.length>15000)fail('O cadastro excede o limite permitido.',413);let body;try{body=JSON.parse(raw);}catch{fail('Solicitação de configuração inválida.');}return deleteClinicCatalog(db,body,actor,options);}
 if(action!=='clinic-catalog-save')fail('Configuração não encontrada.',404);if(request.method!=='POST')fail('Método não permitido.',405);
 const raw=await request.text();if(raw.length>15000)fail('O cadastro excede o limite permitido.',413);let body;try{body=JSON.parse(raw);}catch{fail('Solicitação de configuração inválida.');}return saveClinicCatalog(db,body,actor,options);
}
