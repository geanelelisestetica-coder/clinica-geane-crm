// Shared catalogue values are independent of any historical sale snapshot.
import { normalizeProcedureCadence, validatePricingSupplies, catalogClassificationOf, normalizeCatalogPlanFields, withCatalogClassification, typeForClassification, procedureCostCents, defaultPricingBasis } from './procedure-costing.js';
export const CLINIC_PRICING_SOURCE = 'clinic-catalog';
export const SKIN_CLUB_CATALOG_ID='club-skin';
export const SKIN_CLUB_NAME='Clube da Pele em Dia';
export const CLINIC_PROCEDURE_KEYS=['botox','filler','biostimulator','cleansing','peeling','microneedling','hair','other'];
const own=value=>value&&typeof value==='object'&&!Array.isArray(value);
const fail=message=>{const error=new Error(message);error.status=400;throw error;};
const text=(value,max=240)=>typeof value==='string'&&value.length<=max;
export const validCatalogId=value=>typeof value==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(value);
export function validateClinicCatalogItem(value){
 // Classificação (Avulso/Pacote/Plano de recorrência) e `type` histórico são
 // espelhos: quem salva pela Precificação manda a classificação; quem salva
 // pelas telas antigas manda só o type. Os dois caminhos convergem aqui.
 const classification=catalogClassificationOf(value);
 const type=typeForClassification(classification);
 if(!own(value)||!text(value.name)||!value.name.trim()||!CLINIC_PROCEDURE_KEYS.includes(value.procedureKey))fail('Informe o nome, o tipo e a categoria do procedimento.');
 if(value.price!==null&&(typeof value.price!=='number'||!Number.isFinite(value.price)||value.price<0||value.price>99999999999))fail('Informe um preço válido ou deixe sem preço definido.');
 if(value.sessions!==null&&(!Number.isInteger(value.sessions)||value.sessions<1||value.sessions>1000))fail('Informe de 1 a 1000 sessões ou deixe sem limite definido.');
 if(type==='combo'&&value.sessions===null)fail('Informe a quantidade de sessões do combo.');
 if(type==='annual-club'&&!['skin','botox','other'].includes(value.clubKind||'other'))fail('Confira o tipo do clube anual.');
 if(typeof value.active!=='boolean'||!text(value.description||'',4000))fail('Confira a situação e a descrição deste item.');
 const minutes=value.minutes==null?null:Number(value.minutes);
 if(minutes!==null&&(!Number.isInteger(minutes)||minutes<1||minutes>1440))fail('Informe o tempo do procedimento em minutos (1 a 1440).');
 const marginPercent=value.marginPercent==null?null:Number(value.marginPercent);
 if(marginPercent!==null&&(!Number.isFinite(marginPercent)||marginPercent<0||marginPercent>100))fail('Informe a margem do procedimento (0 a 100%).');
 const otherCostsCents=value.otherCostsCents==null?null:Number(value.otherCostsCents);
 if(otherCostsCents!==null&&(!Number.isInteger(otherCostsCents)||otherCostsCents<0||otherCostsCents>99999999999))fail('Informe os outros custos do procedimento em centavos.');
 const insumos=validatePricingSupplies(value.insumos??null);
 const cadencia=normalizeProcedureCadence(value.cadencia??null);
 const price=value.price===null?null:Math.round((value.price+Number.EPSILON)*100)/100;
 const planFields=normalizeCatalogPlanFields(value,{name:value.name.trim(),type,classification,clubKind:value.clubKind||null,price,sessions:value.sessions});
 return {name:value.name.trim(),type,procedureKey:value.procedureKey,price,sessions:type==='procedure'?null:value.sessions,clubKind:type==='annual-club'?(value.clubKind||'other'):null,description:value.description||'',active:value.deleted===true?false:value.active,minutes,marginPercent,otherCostsCents,insumos,cadencia,...planFields,...(value.deleted===true?{deleted:true}:{})};
}
function fallbackItem(item){
 const name=String(item.name||''),normalized=name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(),annual=/clube.*(?:pele|botox)/.test(normalized)||/^clube [23]x$/.test(normalized)||/^clube full face$/.test(normalized),combo=annual||Boolean(item.isCombo)||/combo/.test(normalized),hair=combo&&/capilar/.test(normalized);
 return {...item,version:0,type:annual?'annual-club':combo?'combo':'procedure',sessions:annual?null:item.sessions??(hair?8:combo?1:null),clubKind:annual?(/botox/.test(normalized)||/^clube [23]x$/.test(normalized)||/^clube full face$/.test(normalized)?'botox':'skin'):null,description:'',active:true,isCombo:combo};
}
const skinClubAliases=new Set(['clube da pele','clube pele em dia','clube da pele em dia','pele em dia']);
const catalogName=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ');

export function findClinicCatalogItem(items,id){
 const item=items.find(row=>row.id===id);
 if(item||id!=='procedure-027')return item;
 return items.find(row=>row.id===SKIN_CLUB_CATALOG_ID);
}

export function buildClinicCatalog(saved=[],published={items:[]}){
 const external=(published.items||[]).map(fallbackItem);
 const legacySkinClub=external.find(item=>skinClubAliases.has(catalogName(item.name)));
 const merged=new Map(external.filter(item=>!skinClubAliases.has(catalogName(item.name))).map(item=>[item.id,item]));
 // O "Clube da pele" do painel é o mesmo Clube da Pele em Dia: a composição
 // de insumos dele (14 itens, R$ 1.075,61) vem junto para o clube padrão,
 // senão o item publicado seria descartado como legado sem os insumos.
 // O Clube do Botox tem três planos no painel da Geane — "Clube 2x" e
 // "Clube 3x" (a composição delas só existe no navegador do computador
 // dela: o painel salva os dados só no navegador local, então o bundle
 // publicado não as traz) e "Full face" (plano novo, sem composição no
 // painel ainda; pode corresponder ao procedimento "Botox full face e
 // bruxismo" — confirmar quando a Geane mandar o JSON exportado).
 // NÃO inventar os insumos: as listas começam vazias e editáveis;
 // para preenchê-las, a Geane exporta o JSON do painel dela (Dados e
 // backup → exportar JSON) ou informa os insumos. Os nomes do painel
 // ("Clube 2x", "Clube 3x") são preservados no catálogo; a exibição
 // para ela usa "2 aplicações", "3 aplicações" e "Full face".
 const defaults=[{id:SKIN_CLUB_CATALOG_ID,name:SKIN_CLUB_NAME,type:'annual-club',procedureKey:'other',clubKind:'skin',sessions:null,price:legacySkinClub?.price??null,insumos:legacySkinClub?.insumos??null},{id:'club-botox-2x',name:'Clube 2x',type:'annual-club',procedureKey:'botox',clubKind:'botox',sessions:null,insumos:[]},{id:'club-botox-3x',name:'Clube 3x',type:'annual-club',procedureKey:'botox',clubKind:'botox',sessions:null,insumos:[]},{id:'club-botox-fullface',name:'Clube Full Face',type:'annual-club',procedureKey:'botox',clubKind:'botox',sessions:null,insumos:[]},{id:'combo-hair',name:'Combo capilar',type:'combo',procedureKey:'hair',clubKind:null,sessions:8}];
 for(const item of defaults)if(![...merged.values()].some(row=>catalogName(row.name)===catalogName(item.name)))merged.set(item.id,{price:null,...item,active:true,description:'',version:0,isCombo:true,source:CLINIC_PRICING_SOURCE});
 for(const row of saved){const data=row.data||row;
  // Apagar = lápide (deleted): some do catálogo e das escolhas novas sem
  // apagar a linha nem o histórico; também suprime o item publicado/default
  // de mesmo id, que senão reapareceria na leitura.
  if(data.deleted===true){merged.delete(row.id);continue;}
  merged.set(row.id,{...data,id:row.id,version:row.version||1,isCombo:data.type!=='procedure',source:CLINIC_PRICING_SOURCE});}
 // Leitura enriquecida (classificação/sessões/benefícios padrão) sem gravar
 // nem recadastrar: o item salvo continua o mesmo, por id e versão.
 return [...merged.values()].map(item=>withCatalogClassification(item)).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
}
export function clinicPricingPayload(items,notice='',pricingBasis){
 // Escolhas novas (contratação, orçamento, agenda): só itens ativos e não
 // apagados. Cada item leva o preço de custo calculado para a trava de
 // cobrança abaixo do custo (cortesia explícita libera).
 const basis=pricingBasis||defaultPricingBasis();
 return {items:items.filter(item=>item.active!==false&&item.deleted!==true).map(item=>({...item,isCombo:item.type!=='procedure',costCents:procedureCostCents(item,basis)})),source:CLINIC_PRICING_SOURCE,sourceMode:'clinic-catalog',notice:notice||'Catálogo compartilhado da clínica. O preço salvo em uma contratação permanece preservado.'};
}
export function catalogItemCostCents(item,pricingBasis){return item?procedureCostCents(item,pricingBasis||defaultPricingBasis()):null;}
