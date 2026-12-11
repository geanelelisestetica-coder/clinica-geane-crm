import { createHash, randomUUID } from 'node:crypto';
import { buildClinicCatalog, clinicPricingPayload, validCatalogId, validateClinicCatalogItem } from './clinic-settings.js';
import { DOCUMENT_TEMPLATE_ROW_PREFIX } from './document-templates-repository.js';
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
 const catalogRows=saved.filter(row=>row.id!==PRICING_BASIS_CATALOG_ID&&!String(row.id||'').startsWith(DOCUMENT_TEMPLATE_ROW_PREFIX));
 let published={items:[]},notice='';try{published=await readPublished();}catch{notice='A fonte de preços anterior está indisponível. Os itens compartilhados da clínica continuam disponíveis.';}
 return {items:buildClinicCatalog(JSON.parse(JSON.stringify(catalogRows)),published),notice,pricingBasis,pricingBasisVersion};
}
export async function readClinicProcedurePricing(db,options){const state=await readClinicSettings(db,options);return clinicPricingPayload(state.items,state.notice);}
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
export async function clinicSettingsRoute(db,action,request,url,actor={},options){
 if(action==='clinic-settings'){if(request.method!=='GET')fail('Método não permitido.',405);return readClinicSettings(db,options);}
 if(action==='clinic-pricing-basis-save'){if(request.method!=='POST')fail('Método não permitido.',405);const raw=await request.text();if(raw.length>15000)fail('A base de precificação excede o limite permitido.',413);let body;try{body=JSON.parse(raw);}catch{fail('Solicitação de precificação inválida.');}return savePricingBasis(db,body,actor,options);}
 if(action!=='clinic-catalog-save')fail('Configuração não encontrada.',404);if(request.method!=='POST')fail('Método não permitido.',405);
 const raw=await request.text();if(raw.length>15000)fail('O cadastro excede o limite permitido.',413);let body;try{body=JSON.parse(raw);}catch{fail('Solicitação de configuração inválida.');}return saveClinicCatalog(db,body,actor,options);
}
