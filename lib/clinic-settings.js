// Shared catalogue values are independent of any historical sale snapshot.
export const CLINIC_PRICING_SOURCE='clinic-catalog';
export const SKIN_CLUB_CATALOG_ID='club-skin';
export const SKIN_CLUB_NAME='Clube da Pele em Dia';
export const CLINIC_PROCEDURE_KEYS=['botox','filler','biostimulator','cleansing','peeling','microneedling','hair','other'];
const own=value=>value&&typeof value==='object'&&!Array.isArray(value);
const fail=message=>{const error=new Error(message);error.status=400;throw error;};
const text=(value,max=240)=>typeof value==='string'&&value.length<=max;
export const validCatalogId=value=>typeof value==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(value);
export function validateClinicCatalogItem(value){
 if(!own(value)||!text(value.name)||!value.name.trim()||!['procedure','combo','annual-club'].includes(value.type)||!CLINIC_PROCEDURE_KEYS.includes(value.procedureKey))fail('Informe o nome, o tipo e a categoria do procedimento.');
 if(value.price!==null&&(typeof value.price!=='number'||!Number.isFinite(value.price)||value.price<0||value.price>99999999999))fail('Informe um preço válido ou deixe sem preço definido.');
 if(value.sessions!==null&&(!Number.isInteger(value.sessions)||value.sessions<1||value.sessions>1000))fail('Informe de 1 a 1000 sessões ou deixe sem limite definido.');
 if(value.type==='combo'&&value.sessions===null)fail('Informe a quantidade de sessões do combo.');
 if(value.type==='annual-club'&&!['skin','botox','other'].includes(value.clubKind||'other'))fail('Confira o tipo do clube anual.');
 if(typeof value.active!=='boolean'||!text(value.description||'',4000))fail('Confira a situação e a descrição deste item.');
 return {name:value.name.trim(),type:value.type,procedureKey:value.procedureKey,price:value.price===null?null:Math.round((value.price+Number.EPSILON)*100)/100,sessions:value.type==='procedure'?null:value.sessions,clubKind:value.type==='annual-club'?(value.clubKind||'other'):null,description:value.description||'',active:value.active};
}
function fallbackItem(item){
 const name=String(item.name||''),normalized=name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(),annual=/clube.*(?:pele|botox)/.test(normalized),combo=annual||Boolean(item.isCombo)||/combo/.test(normalized),hair=combo&&/capilar/.test(normalized);
 return {...item,version:0,type:annual?'annual-club':combo?'combo':'procedure',sessions:annual?null:item.sessions??(hair?8:combo?1:null),clubKind:annual?(/botox/.test(normalized)?'botox':'skin'):null,description:'',active:true,isCombo:combo};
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
 const defaults=[{id:SKIN_CLUB_CATALOG_ID,name:SKIN_CLUB_NAME,type:'annual-club',procedureKey:'other',clubKind:'skin',sessions:null,price:legacySkinClub?.price??null},{id:'club-botox',name:'Clube do Botox',type:'annual-club',procedureKey:'botox',clubKind:'botox',sessions:null},{id:'combo-hair',name:'Combo capilar',type:'combo',procedureKey:'hair',clubKind:null,sessions:8}];
 for(const item of defaults)if(![...merged.values()].some(row=>catalogName(row.name)===catalogName(item.name)))merged.set(item.id,{price:null,...item,active:true,description:'',version:0,isCombo:true,source:CLINIC_PRICING_SOURCE});
 for(const row of saved){const data=row.data||row;merged.set(row.id,{...data,id:row.id,version:row.version||1,isCombo:data.type!=='procedure',source:CLINIC_PRICING_SOURCE});}
 return [...merged.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
}
export function clinicPricingPayload(items,notice=''){
 return {items:items.filter(item=>item.active!==false).map(item=>({...item,isCombo:item.type!=='procedure'})),source:CLINIC_PRICING_SOURCE,sourceMode:'clinic-catalog',notice:notice||'Catálogo compartilhado da clínica. O preço salvo em uma contratação permanece preservado.'};
}
