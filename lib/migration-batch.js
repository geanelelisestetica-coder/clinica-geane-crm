// Migração Agenda HOF/Clinicorp em lote (17/12/2026, ordem da Geane:
// primeiro as ~62 pacientes que aparecem como Lead, depois os 169
// documentos). Funções puras de casamento — quem grava é a rota
// administrativa em patient-chart.js, sempre com dry-run antes.
import {createHash} from 'node:crypto';

export const normalizeMigrationName=value=>String(value??'')
  .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ');

export function normalizeMigrationPhone(value){
  let digits=String(value??'').replace(/\D/g,'');
  if((digits.length===12||digits.length===13)&&digits.startsWith('55'))digits=digits.slice(2);
  if(digits.length===11&&digits[2]==='0')digits=digits.slice(0,2)+digits.slice(3);
  return digits;
}
const phoneVariants=value=>{
  const phone=normalizeMigrationPhone(value),variants=new Set();
  if(phone.length>=10)variants.add(phone);
  // Falta do nono dígito (regra da Geane em 15/12): 10 dígitos casam
  // com a forma completa de 11 do mesmo DDD.
  if(phone.length===10)variants.add(phone.slice(0,2)+'9'+phone.slice(2));
  if(phone.length===11&&phone[2]==='9')variants.add(phone.slice(0,2)+phone.slice(3));
  return variants;
};

/** UUID determinístico (idempotência do lote: repetir não duplica). */
export function migrationUuid(seed){
  const hex=createHash('sha256').update(String(seed)).digest('hex');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-5${hex.slice(13,16)}-${(8+(parseInt(hex[16],16)%4)).toString(16)}${hex.slice(17,20)}-${hex.slice(20,32)}`;
}

function matchPatient(source,patients){
  const name=normalizeMigrationName(source.name??source._paciente??source.patientName);
  const byName=name?patients.filter(patient=>normalizeMigrationName(patient.name)===name):[];
  const variants=phoneVariants(source.phone??source.telefone);
  const byPhone=variants.size?patients.filter(patient=>{
    const own=phoneVariants(patient.phone);
    return [...variants].some(variant=>own.has(variant));
  }):[];
  if(byName.length>1)return {exception:'mais de uma ficha com esse nome'};
  if(byPhone.length>1)return {exception:'mais de uma ficha com esse telefone'};
  if(byName.length&&byPhone.length&&byName[0].id!==byPhone[0].id)
    return {exception:'nome e telefone apontam para fichas diferentes'};
  const patient=byName[0]??byPhone[0]??null;
  if(!patient)return {exception:'nenhuma ficha correspondente'};
  return {patient,via:byName.length?(byPhone.length?'nome+telefone':'nome'):'telefone'};
}

/**
 * Quem vira Paciente confirmada: casou com a fonte (Agenda HOF), a ficha
 * já existia antes da importação de 15/12/2026 e hoje aparece como Lead.
 * Ficha criada na própria importação (decisão dela: "cria como lead")
 * fica Lead; quem já é Paciente não muda.
 */
export function planConfirmedPatients({sourcePatients=[],patients=[],createdBefore='2026-12-15'}={}){
  const eligible=[],alreadyPatient=[],createdInImport=[],exceptions=[],seen=new Set();
  for(const source of sourcePatients){
    const label=String(source.name??'').trim();
    const {patient,via,exception}=matchPatient(source,patients);
    if(exception){exceptions.push({name:label,reason:exception});continue;}
    if(seen.has(patient.id))continue;
    seen.add(patient.id);
    if(patient.archived){exceptions.push({name:label,reason:'ficha arquivada'});continue;}
    if(patient.is_patient||patient.patient_type?.id==='patient'||patient.confirmed_patient){
      alreadyPatient.push({personId:patient.id,name:patient.name});continue;
    }
    const createdDay=String(patient.created_at??'').slice(0,10);
    if(!createdDay){exceptions.push({name:label,reason:'ficha sem data de criação para conferir'});continue;}
    if(createdDay>=createdBefore){createdInImport.push({personId:patient.id,name:patient.name,createdOn:createdDay});continue;}
    eligible.push({personId:patient.id,name:patient.name,via});
  }
  return {eligible,alreadyPatient,createdInImport,exceptions,
    counts:{source:sourcePatients.length,eligible:eligible.length,
      alreadyPatient:alreadyPatient.length,createdInImport:createdInImport.length,
      exceptions:exceptions.length}};
}

/** Casa cada documento do manifesto com uma ficha, pelo nome exato
 * normalizado (ou personId já resolvido). Sem chute: ambíguo vira exceção. */
export function planMigrationDocuments({items=[],patients=[]}={}){
  const matched=[],exceptions=[];
  for(const item of items){
    const label=String(item._paciente??item.patientName??item.sourcePatientId??'').trim();
    if(item.personId){
      const patient=patients.find(row=>row.id===item.personId);
      if(!patient){exceptions.push({name:label,title:item.title??'',reason:'personId não encontrado'});continue;}
      matched.push({item,personId:patient.id,name:patient.name,via:'personId'});continue;
    }
    const {patient,via,exception}=matchPatient({name:label},patients);
    if(exception){exceptions.push({name:label,title:item.title??'',reason:exception});continue;}
    if(patient.archived){exceptions.push({name:label,title:item.title??'',reason:'ficha arquivada'});continue;}
    matched.push({item,personId:patient.id,name:patient.name,via});
  }
  return {matched,exceptions,
    counts:{items:items.length,matched:matched.length,exceptions:exceptions.length}};
}
