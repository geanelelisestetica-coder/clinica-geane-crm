/** Stable offer identities. Only actual attendance can fulfill an offer. */
const fold=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
const aliases={botox:'botox','toxina botulinica':'botox',preenchimento:'filler',filler:'filler',bioestimulador:'biostimulator',biostimulator:'biostimulator','limpeza de pele':'cleansing',cleansing:'cleansing',peeling:'peeling',microagulhamento:'microneedling',microneedling:'microneedling',capilar:'hair',hair:'hair'};
export function normalizeOffer(value){const text=fold(value);return aliases[text]??(/^catalog:[\w-]{1,80}$/.test(text)||/^name:.{2,160}$/.test(text)?text:null);}
export function relationshipOffer(entity={}){
 const explicit=entity.offer_key??entity.offerKey??entity.payload?.offer_key;
 if(explicit)return normalizeOffer(explicit);
 const key=aliases[fold(entity.procedure_key??entity.procedureKey)];if(key)return key;
 const pricing=entity.pricing??entity.chartData?.pricing??entity.data?.pricing;
 const catalogId=entity.catalogId??pricing?.catalogId;
 if(catalogId&&/^[\w-]{1,80}$/.test(catalogId))return 'catalog:'+fold(catalogId);
 const name=entity.procedure_name??entity.procedureName??entity.title??pricing?.name;
 return aliases[fold(name)]??(name&&fold(name).length>=2?'name:'+fold(name).slice(0,160):null);
}
const refusal=/\b(?:nao(?!\s+(?:so|somente|apenas)\b)|nem|sem\s+interesse|desinteressad[ao]|recus(?:a|ou)|desisti(?:u|r)|dispensa|contraindicad[ao])\b/;
export const interestDeclined=value=>refusal.test(fold(value));
export function interestOffers(value){const found=new Set();for(const clause of fold(value).split(/[\n;.!?,]+|\b(?:mas|porem|entretanto)\b|\be\s+(?=(?:quer|tem\s+interesse|gostaria|deseja|pretende)\b)/u)){if(refusal.test(clause))continue;for(const[label,key]of Object.entries(aliases))if(!/^(filler|biostimulator|cleansing|microneedling|hair)$/.test(label)&&new RegExp('(?:^|[^a-z])'+label+'(?:$|[^a-z])').test(clause))found.add(key);}return [...found];}
export function cadenceOffer(cadence={}, {procedure,quote,events=[],interest}={}){
 const saved=relationshipOffer(cadence);if(saved)return saved;
 const linked=relationshipOffer(procedure??quote??{});if(linked)return linked;
 const origin=events.find(event=>event.cadence_id===cadence.id&&event.kind==='start')?.payload?.request;
 const fromRequest=relationshipOffer(origin??{});if(fromRequest)return fromRequest;
 const candidates=interestOffers(origin?.offerName??origin?.interest??interest);return candidates.length===1?candidates[0]:null;
}
export function offerFulfilled(cadence={},procedures=[],today){
 if(!['interested','lead','quote','reactivation','manual'].includes(cadence.kind)||cadence.payload?.campaign===true)return false;
 const offer=relationshipOffer(cadence);if(!offer)return false;
 const origin=cadence.payload?.schedule_origin_on??cadence.started_on;
 if(!origin)return false;
 const region=fold(cadence.payload?.offer_region??'');
 return procedures.some(procedure=>{
  const catalogId=procedure.catalog_id??procedure.catalogId??procedure.pricing?.catalogId;
  const matches=relationshipOffer(procedure)===offer||catalogId&&normalizeOffer('catalog:'+catalogId)===offer;
  if(['cancelled','superseded'].includes(procedure.status)||!procedure.performed_on||procedure.performed_on>today||procedure.performed_on<origin||procedure.id===cadence.procedure_id||!matches)return false;
  if(region&&fold(procedure.region??procedure.treatment_region)!==region)return false;
  if(procedure.performed_on===origin&&(!cadence.created_at||!procedure.created_at||!Number.isFinite(Date.parse(cadence.created_at))||!Number.isFinite(Date.parse(procedure.created_at))||Date.parse(procedure.created_at)<Date.parse(cadence.created_at)))return false;
  return true;
 });
}

export function offerCompletions(procedures=[],appointments=[]){return [...procedures,...appointments.filter(visit=>['completed','attended'].includes(visit.status)).flatMap(visit=>(visit.completion_offers??[{}]).map(offer=>({...visit,...offer,id:'visit:'+visit.id+(offer.id?':'+offer.id:''),performed_on:visit.performed_on??visit.scheduled_on??visit.appointment_on,created_at:visit.completed_at??visit.created_at,procedure_key:normalizeOffer(offer.procedure_key??visit.procedure_key??visit.procedure_name)??offer.procedure_key??visit.procedure_key,status:'active'})))];}
