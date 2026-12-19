import {createHash} from 'node:crypto';

const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const ddas=new Set('11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99'.split(' '));
const fold=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Brazilian national/country formats only; never guess DDD or short numbers. */
export function normalizedPatientPhone(value){
 let digits=String(value??'').replace(/\D/g,'');if(digits.startsWith('0055'))digits=digits.slice(2);
 if([12,13].includes(digits.length)&&digits.startsWith('55'))digits=digits.slice(2);
 if(![10,11].includes(digits.length)||!ddas.has(digits.slice(0,2)))return null;
 const area=digits.slice(0,2);let subscriber=digits.slice(2);
 if(/^(\d)\1+$/.test(subscriber))return null;
 if(subscriber.length===9){if(!subscriber.startsWith('9'))return null;}
 else if(/^[6-9]/.test(subscriber))subscriber='9'+subscriber;
 else if(!/^[2-5]/.test(subscriber))return null;
 return '55'+area+subscriber;
}
export function normalizedPatientCpf(value){
 const digits=String(value??'').replace(/\D/g,'');if(digits.length!==11||/^(\d)\1+$/.test(digits))return null;
 for(const length of [9,10]){let sum=0;for(let i=0;i<length;i++)sum+=Number(digits[i])*(length+1-i);const check=(sum*10)%11%10;if(check!==Number(digits[length]))return null;}return digits;
}

/** Unknown IDs return null. A cycle/dangling alias fails closed.
 * Otimização 19/12/2026: índice construído 1x por array `people`
 * (WeakMap por identidade do array, que é novo a cada requisição).
 * Antes, cada resolvePatientId reconstruía o Map e patientAliasIds
 * chamava resolve para cada pessoa: O(n³) no buildWorkflow (~1,4s). */
const aliasIndexCache=new WeakMap();
export function patientAliasIndex(people=[]){
 if(!Array.isArray(people))people=[];
 let index=aliasIndexCache.get(people);if(index)return index;
 const byId=new Map(people.map(p=>[p.id,p])),canonicalById=new Map(),aliasesByCanonical=new Map();
 const resolve=id=>{
  if(!uuid(id)||!byId.has(id))return null;
  if(canonicalById.has(id))return canonicalById.get(id);
  const seen=new Set(),path=[];let current=id;
  while(true){
   if(canonicalById.has(current)){const canonical=canonicalById.get(current);for(const step of path)canonicalById.set(step,canonical);return canonical;}
   if(seen.has(current))throw Error('Ciclo entre pacientes unificadas.');
   seen.add(current);path.push(current);
   const row=byId.get(current);if(!row)throw Error('Alias de paciente sem destino válido.');
   if(!row.merged_into){for(const step of path)canonicalById.set(step,current);return current;}
   current=row.merged_into;
  }
 };
 let groupsBuilt=false;
 const aliases=id=>{
  const canonical=resolve(id);if(!canonical)return [];
  if(!groupsBuilt){
   groupsBuilt=true;const members=new Map();
   for(const p of people){const c=resolve(p.id);if(!c)continue;if(!members.has(c))members.set(c,[]);if(p.id!==c)members.get(c).push(p.id);}
   for(const [c,ids] of members)aliasesByCanonical.set(c,[c,...ids.sort()]);
  }
  return [...(aliasesByCanonical.get(canonical)||[canonical])];
 };
 index={resolve,aliases};aliasIndexCache.set(people,index);return index;
}
export function resolvePatientId(people=[],id){return patientAliasIndex(people).resolve(id);}
export function patientAliasIds(people=[],id){return patientAliasIndex(people).aliases(id);}
export function patientAliasContext(people=[],id){const personIds=patientAliasIds(people,id);return {canonicalId:personIds[0]||null,personIds};}
/** to_jsonb keeps reads compatible with databases before the additive migration. */
export async function readPatientAliasContext(db,id){if(!uuid(id))return {canonicalId:null,personIds:[]};const people=await db`SELECT id,to_jsonb(p)->>'merged_into' AS merged_into FROM geane_sheet.people p ORDER BY id`;return patientAliasContext(people,id);}

export function auditPatientDuplicates({people=[],records=[],identities=[],clinicalCounts=[],profiles=[]}={}){
 const clinical=new Map(clinicalCounts.map(p=>[p.person_id,p.active_procedures||0])),byPhone=new Map(),invalid=[],skippedAliases=[];
 for(const person of people){
  if(person.merged_into){skippedAliases.push(person.id);continue;}
  const members=records.filter(r=>r.person_id===person.id&&!r.merged_into),active=members.filter(r=>!r.archived),pool=active.length?active:members,primary=pool.find(r=>r.id===person.primary_record_id)||pool[0];
  const phone=normalizedPatientPhone(primary?.cells?.[2]),phones=[...new Set(pool.map(r=>normalizedPatientPhone(r.cells?.[2])).filter(Boolean))];
  if(!primary||!phone){invalid.push({id:person.id,reason:!primary?'no_operational_record':'missing_or_invalid_current_phone'});continue;}
  const ownIdentity=identities.filter(row=>row.person_id===person.id&&!row.archived),cpfValues=ownIdentity.map(r=>String(r.cpf??'').trim()).filter(Boolean),validCpfs=[...new Set(cpfValues.map(normalizedPatientCpf).filter(Boolean))],birthDates=[...new Set(ownIdentity.map(r=>r.birth_date).filter(Boolean))],names=[...new Set(pool.map(r=>fold(r.cells?.[1])).filter(Boolean))];
  const candidate={id:person.id,version:person.version,personHash:person.audit_hash,name:primary.cells?.[1]||person.identity_name||'',phone,phones,names,primaryRecordId:primary.id,primaryRecordVersion:primary.version,recordIds:members.map(r=>r.id),recordVersions:members.map(r=>({id:r.id,version:r.version,hash:r.audit_hash})),active:active.length>0,clinicalCount:clinical.get(person.id)||0,cpfs:validCpfs,invalidCpf:cpfValues.some(v=>!normalizedPatientCpf(v)),birthDates,createdAt:person.created_at,profile:profiles.find(p=>p.person_id===person.id)||null};
  if(!byPhone.has(phone))byPhone.set(phone,[]);byPhone.get(phone).push(candidate);
 }
 const groups=[];
 for(const [phone,members]of [...byPhone].sort(([a],[b])=>a.localeCompare(b))){if(members.length<2)continue;
  const reasons=[],names=[...new Set(members.flatMap(m=>m.names))],cpfs=[...new Set(members.flatMap(m=>m.cpfs))],birthDates=[...new Set(members.flatMap(m=>m.birthDates))];
  if(members.some(m=>m.phones.length>1))reasons.push('multiple_current_phones');
  if(cpfs.length>1)reasons.push('conflicting_cpfs');
  if(members.some(m=>m.invalidCpf))reasons.push('invalid_cpf_requires_review');
  if(birthDates.length>1)reasons.push('conflicting_birth_dates');
  if(names.length>1&&!(cpfs.length===1&&members.every(m=>m.cpfs.includes(cpfs[0]))))reasons.push('different_names_shared_phone');
  const ordered=[...members].sort((a,b)=>b.clinicalCount-a.clinicalCount||Number(b.active)-Number(a.active)||String(a.createdAt||'').localeCompare(String(b.createdAt||''))||a.id.localeCompare(b.id)),canonical=ordered[0],aliases=ordered.slice(1);
  const group={phone,canonicalId:canonical.id,aliasIds:aliases.map(p=>p.id),status:reasons.length?'review':'safe',reasons,members:ordered};
  group.planHash=hash({phone,canonicalId:group.canonicalId,aliasIds:group.aliasIds,members:ordered.map(m=>({id:m.id,version:m.version,personHash:m.personHash,records:m.recordVersions,profileHash:m.profile?.audit_hash}))});groups.push(group);
 }
 return {format:'geane-patient-deduplication-plan-v1',createdAt:new Date().toISOString(),summary:{people:people.length,operationalPeople:people.length-skippedAliases.length,duplicatePhoneGroups:groups.length,safeGroups:groups.filter(g=>g.status==='safe').length,reviewGroups:groups.filter(g=>g.status==='review').length,safeAliases:groups.filter(g=>g.status==='safe').reduce((n,g)=>n+g.aliasIds.length,0),invalidOrMissingPhones:invalid.length},groups,invalid,skippedAliases};
}
