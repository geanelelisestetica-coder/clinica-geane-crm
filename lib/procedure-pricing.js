import {chartMoneyCents,normalizeOfferPricing} from './offer-pricing.js';
export {pricingDiscountCents,pricingForQuantity} from './offer-pricing.js';

export const PRICING_SOURCE='https://painel-precificacao-geane.vercel.app/';
export const PRICING_NOTICE='Preços da versão publicada do painel. Alterações salvas apenas no navegador da precificação não são compartilhadas.';
const fail=(message,status=400)=>{const error=new Error(message);error.status=status;throw error;};
const own=value=>value&&typeof value==='object'&&!Array.isArray(value);
const text=value=>typeof value==='string'&&value.length>0&&value.length<=240;
const money=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=99999999999;
const sessions=value=>value===null||Number.isInteger(value)&&value>=1&&value<=1000;
// Parse data literals only. Never execute JavaScript fetched from another site.
// The published Vite bundle uses unquoted keys and plain template strings.
export function parsePublishedDataLiteral(source,start=0){
 let at=start,nodes=0;
 const ws=()=>{while(/\s/.test(source[at]||'')&&at<source.length)at++;};
 function string(){const quote=source[at++];let value='';while(at<source.length){const c=source[at++];if(c===quote)return value;if(quote==='`'&&c==='$'&&source[at]==='{')throw Error('Templates dinâmicos não são dados.');if(c!=='\\'){value+=c;continue;}const escaped=source[at++];const simple={n:'\n',r:'\r',t:'\t',b:'\b',f:'\f',v:'\v','0':'\0'};if(escaped==='u'||escaped==='x'){const count=escaped==='u'?4:2,hex=source.slice(at,at+count);if(!new RegExp('^[a-fA-F0-9]{'+count+'}$').test(hex))throw Error('Escape inválido.');value+=String.fromCharCode(parseInt(hex,16));at+=count;}else if(escaped==='\n'){}else value+=simple[escaped]??escaped;}throw Error('Texto incompleto.');}
 function value(depth){ws();if(++nodes>100000||depth>30)throw Error('Catálogo muito complexo.');const c=source[at];if(c==='"'||c==="'"||c==='`')return string();if(c==='['){at++;const result=[];ws();while(source[at]!==']'){result.push(value(depth+1));ws();if(source[at]===']')break;if(source[at++]!==',')throw Error('Lista inválida.');ws();}at++;return result;}if(c==='{'){at++;const result=Object.create(null);ws();while(source[at]!=='}'){let key;if(['"',"'",'`'].includes(source[at]))key=string();else{const match=/^[A-Za-z_$][\w$]*/.exec(source.slice(at));if(!match)throw Error('Chave inválida.');key=match[0];at+=key.length;}if(['__proto__','constructor','prototype'].includes(key)||Object.hasOwn(result,key))throw Error('Chave não permitida.');ws();if(source[at++]!==':')throw Error('Objeto inválido.');result[key]=value(depth+1);ws();if(source[at]==='}')break;if(source[at++]!==',')throw Error('Objeto inválido.');ws();}at++;return result;}const token=/^(?:-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|true|false|null)(?![\w$])/.exec(source.slice(at));if(!token)throw Error('Expressões não são dados.');at+=token[0].length;return token[0]==='null'?null:token[0]==='true'?true:token[0]==='false'?false:Number(token[0]);}
 const result=value(0);return {value:result,end:at};
}

export function extractPublishedPricing(bundle){
 const catalogAt=bundle.indexOf('procedureCatalog:['),pricingAt=bundle.indexOf('pricing:[');
 if(catalogAt<0||pricingAt<0)throw Error('Formato do painel de precificação mudou.');
 // O bundle traz o mesmo literal mais de uma vez (valores vazios ou trechos
 // de código). Vale a primeira ocorrência que parseia como lista não vazia.
 const firstList=name=>{let from=0;while(true){const at=bundle.indexOf(name+':[',from);if(at<0)return [];try{const parsed=parsePublishedDataLiteral(bundle,at+name.length+1);if(Array.isArray(parsed.value)&&parsed.value.length)return parsed.value;}catch{/* tenta a próxima ocorrência */}from=at+1;}};
 return {procedureCatalog:parsePublishedDataLiteral(bundle,catalogAt+'procedureCatalog:'.length).value,pricing:parsePublishedDataLiteral(bundle,pricingAt+'pricing:'.length).value,procedureCosts:firstList('procedureCosts')};
}

const normalizeName=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ');
// Composição de insumos do painel: o valor conhecido é o total da linha
// (quantidade × custo unitário). O custo unitário sai da divisão, com
// fração de centavo — igual ao que validatePricingSupplies aceita.
// Linhas com quantidade zero não entram (o validador exige quantidade > 0).
function compositionByName(costs){
 const map=new Map();
 for(const row of Array.isArray(costs)?costs:[]){
  if(!own(row)||!text(row.name)||!Array.isArray(row.items))continue;
  const insumos=[];
  for(const item of row.items){
   if(!own(item)||!text(item.material))continue;
   const quantity=Number(item.quantity),lineTotal=Number(item.excelExpectedCost);
   if(!Number.isFinite(quantity)||quantity<=0||!Number.isFinite(lineTotal)||lineTotal<0)continue;
   insumos.push({id:`insumo-${insumos.length+1}`,name:item.material.trim(),quantity:Math.round(quantity*100)/100,unit:typeof item.unit==='string'?item.unit.trim().slice(0,20):'',unitCostCents:Math.round(lineTotal*100/quantity*100)/100});
  }
  if(insumos.length)map.set(normalizeName(row.name),insumos);
 }
 return map;
}

// Only unambiguous existing follow-up categories are reused. Other services
// remain under evaluation instead of inheriting an unrelated clinical cadence.
export function pricingProcedureKey(name){
 const value=name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
 if(/^botox\b/.test(value))return 'botox';
 if(/^preenchimento$/.test(value))return 'filler';
 if(/^bioestimulador\b/.test(value))return 'biostimulator';
 if(value==='limpeza de pele')return 'cleansing';
 if(value==='peeling comum'||value==='lhalapeel')return 'peeling';
 if(value==='microagulhamento')return 'microneedling';
 if(value==='capilar')return 'hair';
 return 'other';
}

export function normalizePublishedPricing(model,{updatedAt=new Date().toISOString()}={}){
 if(!own(model)||!Array.isArray(model.procedureCatalog)||!Array.isArray(model.pricing)||model.pricing.length>500)throw Error('Catálogo de precificação inválido.');
 const compositions=compositionByName(model.procedureCosts);
 const minutesOf=row=>row.minutes==null?null:(Number.isInteger(row.minutes)&&row.minutes>=1&&row.minutes<=1440?row.minutes:null);
 const marginOf=row=>row.profitMargin==null?null:(typeof row.profitMargin==='number'&&Number.isFinite(row.profitMargin)&&row.profitMargin>=0&&row.profitMargin<=1?Math.round(row.profitMargin*10000)/100:null);
 const otherOf=row=>row.fixedCommission==null?null:(typeof row.fixedCommission==='number'&&Number.isFinite(row.fixedCommission)&&row.fixedCommission>=0?Math.round(row.fixedCommission*100):null);
 const items=[],ids=new Set(),names=new Set();
 for(const row of model.pricing){
  if(!own(row)||!text(row.name)||!Number.isInteger(row.sourceRow)||!money(row.currentPrice))throw Error('Linha de preço inválida.');
  if(row.minutes!=null&&minutesOf(row)===null)throw Error('Tempo do procedimento inválido.');
  if(row.profitMargin!=null&&marginOf(row)===null)throw Error('Margem do procedimento inválida.');
  if(row.fixedCommission!=null&&otherOf(row)===null)throw Error('Outros custos do procedimento inválidos.');
  const id='pricing-'+String(row.sourceRow).padStart(3,'0');if(ids.has(id))throw Error('Preço duplicado.');ids.add(id);
  names.add(row.name.trim().toLocaleLowerCase('pt-BR'));
  items.push({id,name:row.name.trim().replace(/\s+/g,' '),procedureKey:pricingProcedureKey(row.name),price:chartMoneyCents(row.currentPrice)/100,sessions:null,isCombo:false,source:PRICING_SOURCE,minutes:minutesOf(row),marginPercent:marginOf(row),otherCostsCents:otherOf(row),insumos:compositions.get(normalizeName(row.name))||[]});
 }
 for(const row of model.procedureCatalog){if(!own(row)||!text(row.name)||!Number.isInteger(row.sourceRow))throw Error('Procedimento de origem inválido.');if(names.has(row.name.trim().toLocaleLowerCase('pt-BR')))continue;const id='procedure-'+String(row.sourceRow).padStart(3,'0');if(ids.has(id))throw Error('Procedimento duplicado.');ids.add(id);names.add(row.name.trim().toLocaleLowerCase('pt-BR'));items.push({id,name:row.name.trim().replace(/\s+/g,' '),procedureKey:pricingProcedureKey(row.name),price:null,sessions:null,isCombo:false,source:PRICING_SOURCE,minutes:null,marginPercent:null,otherCostsCents:null,insumos:compositions.get(normalizeName(row.name))||[]});}
 if(!items.length)throw Error('Nenhum preço publicado.');
 return {items,source:PRICING_SOURCE,sourceMode:'published-catalog',notice:PRICING_NOTICE,updatedAt};
}

let cached=null,inflight=null;
export async function readProcedurePricing({fetchImpl=fetch,now=Date.now(),force=false}={}){
 if(!force&&cached&&now-cached.at<60000)return structuredClone(cached.value);
 if(inflight)return structuredClone(await inflight);
 inflight=(async()=>{
  const read=async(url,max)=>{const response=await fetchImpl(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)});if(!response.ok)throw Error('Fonte indisponível.');if(Number(response.headers.get('content-length'))>max)throw Error('Fonte muito grande.');const data=await response.text();if(data.length>max)throw Error('Fonte muito grande.');return data;};
  const html=await read(PRICING_SOURCE,1000000),scripts=[...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)].map(match=>new URL(match[1],PRICING_SOURCE)).filter(url=>url.origin===new URL(PRICING_SOURCE).origin&&/^\/assets\/[\w.-]+\.js$/.test(url.pathname));
  if(!scripts.length)throw Error('Arquivo de preços não encontrado.');
  for(const url of scripts.slice(0,4)){const bundle=await read(url.href,6000000);if(!bundle.includes('procedureCatalog:['))continue;const value=normalizePublishedPricing(extractPublishedPricing(bundle),{updatedAt:new Date(now).toISOString()});cached={at:now,value};return value;}
  throw Error('Catálogo não encontrado.');
 })();
 try{return structuredClone(await inflight);}catch{fail('Não foi possível consultar a precificação publicada. Os valores preenchidos foram mantidos. Tente novamente ou informe o valor manualmente.',503);}finally{inflight=null;}
}

export const validateProcedurePricing=normalizeOfferPricing;

export function validatePricingClinicalMetadata(data,procedure){
 const p=data.pricing;if(!p)return true;
 if(!money(procedure.amount)||chartMoneyCents(procedure.amount)!==chartMoneyCents(p.finalPrice))fail('O total do procedimento deve corresponder ao preço com desconto.');
 if(p.sessions!==(data.sessionCount??null)||p.isCombo!==Boolean(data.groupId))fail('Confira o combo e a quantidade de sessões contratadas.');
 return true;
}
