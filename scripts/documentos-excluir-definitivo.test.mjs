import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {deletableUnsignedDocument,validateDocumentAction} from '../lib/patient-chart-documents.js';
import {mutatePatientChart} from '../lib/patient-chart.js';

// Geane, 17/12/2026: Maria Eduarda em teste — apagar definitivamente
// os documentos gerados errados, deixar só a anamnese, sem arquivar,
// com a chave de exclusão.
const doc=(category,status,extra={})=>({data:{category,title:category,status,signatures:[],...extra}});
assert.equal(deletableUnsignedDocument(doc('contract','awaiting-signature')),true);
assert.equal(deletableUnsignedDocument(doc('contract','archived')),true,'arquivado duplicado também some');
assert.equal(deletableUnsignedDocument(doc('image-authorization','awaiting-signature')),true);
assert.equal(deletableUnsignedDocument(doc('consent','awaiting-signature')),true);
assert.equal(deletableUnsignedDocument(doc('anamnesis','awaiting-signature')),false,'anamnese nunca entra');
assert.equal(deletableUnsignedDocument(doc('anamnesis','signed',{signatures:[{name:'Paciente'}]})),false);
assert.equal(deletableUnsignedDocument(doc('contract','signed',{signatures:[{name:'Paciente'}]})),false,'assinado nunca');
assert.equal(deletableUnsignedDocument(doc('contract','partially-signed',{signatures:[{name:'Paciente'}]})),false,'parcial nunca');
assert.equal(deletableUnsignedDocument(doc('contract','awaiting-signature',{signatures:[{name:'Paciente'}]})),false,'qualquer assinatura barra');
assert.equal(deletableUnsignedDocument(doc('contract','read-confirmed')),false);

const personId='30000000-0000-4000-8000-000000000001';
const uuidOf=n=>'30000000-0000-4000-8000-0000000001'+String(n).padStart(2,'0');
const anamnesis={id:uuidOf(1),person_id:personId,kind:'patient-document',version:2,archived:false,created_at:'2026-12-15T10:00:00Z',data:{category:'anamnesis',title:'Anamnese geral',status:'signed',body:'Anamnese fictícia.',signatories:[],signatures:[{name:'Paciente'}],audit:[]}};
const contract={id:uuidOf(2),person_id:personId,kind:'patient-document',version:1,archived:false,created_at:'2026-12-15T11:00:00Z',data:{category:'contract',title:'Contrato — Preenchimento',status:'awaiting-signature',body:'Contrato fictício.',signatories:[],signatures:[],audit:[]}};
const archivedContract={id:uuidOf(3),person_id:personId,kind:'patient-document',version:2,archived:false,created_at:'2026-12-15T12:00:00Z',data:{category:'contract',title:'Contrato — Preenchimento',status:'archived',body:'Contrato duplicado fictício.',signatories:[],signatures:[],audit:[]}};
const term={id:uuidOf(4),person_id:personId,kind:'patient-document',version:1,archived:false,created_at:'2026-12-15T13:00:00Z',data:{category:'image-authorization',title:'Termo de uso de imagem',status:'awaiting-signature',body:'Termo fictício.',signatories:[],signatures:[],audit:[]}};
const entries=[anamnesis,contract,archivedContract,term];
const requests=[];
const payloads=[];
const db=async(strings,...values)=>{
 const sql=strings.join('?');
 if(sql.includes('FROM geane_sheet.patient_chart_requests WHERE id='))return requests.filter(row=>row.id===values[0]);
 if(sql.includes('remove_unsigned_patient_documents')){
  const payload=JSON.parse(values[0]);payloads.push(payload);
  const ids=payload.documents.map(row=>row.id);
  for(let index=entries.length-1;index>=0;index--)if(ids.includes(entries[index].id))entries.splice(index,1);
  const result={deleted:ids.length,deletedIds:ids,linkedDeleted:1};
  requests.push({id:payload.requestId,person_id:payload.personId,operation:'patient-document-delete-unsigned',fingerprint:payload.fingerprint,result});
  return [{result}];
 }
 if(sql.includes("kind='patient-document'")&&sql.includes('ANY'))return entries.filter(row=>row.kind==='patient-document'&&values[1].includes(row.id));
 if(sql.includes('FROM geane_sheet.people'))return [{id:personId,merged_into:null}];
 if(sql.includes('patient_chart_entries'))return entries;
 return [];
};
db.transaction=async queries=>Promise.all(queries);

process.env.PATIENT_DELETION_KEY_HASH=createHash('sha256').update('chave-de-teste').digest('hex');
const body={personId,documents:[{id:contract.id,version:1},{id:archivedContract.id,version:2},{id:term.id,version:1}],key:'chave-de-teste',requestId:uuidOf(99)};
validateDocumentAction('patient-document-delete-unsigned',body);
assert.throws(()=>validateDocumentAction('patient-document-delete-unsigned',{...body,key:''}),/chave de exclusão/);
assert.throws(()=>validateDocumentAction('patient-document-delete-unsigned',{...body,documents:[]}),/Confira os documentos/);

// Sem ser admin, não exclui. Com chave errada, não exclui.
await assert.rejects(mutatePatientChart(db,'patient-document-delete-unsigned',body,{role:'staff'}),/administradora/);
await assert.rejects(mutatePatientChart(db,'patient-document-delete-unsigned',{...body,key:'errada'},{role:'admin'}),/Chave de exclusão inválida/);
// Anamnese na lista barra tudo, mesmo com chave certa.
await assert.rejects(mutatePatientChart(db,'patient-document-delete-unsigned',{...body,documents:[{id:anamnesis.id,version:2}]},{role:'admin'}),/anamnese não é excluída/);
assert.equal(entries.length,4,'nada apagado nas tentativas barradas');

const result=await mutatePatientChart(db,'patient-document-delete-unsigned',body,{role:'admin',actorName:'Teste'});
assert.equal(result.result.deleted,3);
assert.deepEqual(entries.map(row=>row.id),[anamnesis.id],'fica só a anamnese');
assert.ok(!JSON.stringify(payloads).includes('chave-de-teste'),'a chave nunca vai para o banco');
assert.ok(!JSON.stringify(requests).includes('chave-de-teste'),'a chave nunca fica gravada');

// Reenvio do mesmo pedido devolve o recibo, sem erro.
const replay=await mutatePatientChart(db,'patient-document-delete-unsigned',body,{role:'admin'});
assert.equal(replay.result.replayed,true);
assert.equal(replay.result.deleted,3);

const ui=readFileSync(new URL('../public/patient-chart-documents-ui.js',import.meta.url),'utf8');
assert.match(ui,/Excluir definitivamente sem assinatura/);
assert.match(ui,/Chave de exclusão/);
assert.match(ui,/patient-document-delete-unsigned/);
const migration=readFileSync(new URL('../database/08-excluir-documentos-sem-assinatura.sql',import.meta.url),'utf8');
assert.match(migration,/remove_unsigned_patient_documents/);
assert.match(migration,/category'='anamnesis'/);
assert.match(migration,/DELETE FROM relationship_events/,'histórico com cópia do documento some junto');
assert.match(migration,/GRANT ALL ON FUNCTION geane_sheet\.remove_unsigned_patient_documents\(jsonb\) TO geane_backend/);
const schema=readFileSync(new URL('../database/geane_sheet.sql',import.meta.url),'utf8');
assert.match(schema,/CREATE FUNCTION geane_sheet\.remove_unsigned_patient_documents/,'banco novo também tem a função');

console.log('documentos-excluir-definitivo: ok');
