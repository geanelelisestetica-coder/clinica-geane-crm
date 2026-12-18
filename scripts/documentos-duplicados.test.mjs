import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {duplicateDocumentKey,duplicateDocumentGroups,dedupedCycleDocuments} from '../lib/patient-chart-documents.js';
import {mutatePatientChart} from '../lib/patient-chart.js';

// Geane, 17/12/2026: Maria Eduarda com 6 contratos "Preenchimento" e
// 2 termos de uso de imagem aguardando assinatura. Anti-duplicação em
// todas as fichas: mantém um único, arquiva os demais sem assinatura.
const row=(id,data,created_at)=>({id,version:1,created_at,data});
const contracts=Array.from({length:6},(_,index)=>row('c'+index,{
 category:'contract',title:'Contrato — Preenchimento',status:'awaiting-signature',
 contractedOn:'2026-12-15',contractId:'11111111-1111-4111-8111-111111111111',
},'2026-12-15T1'+index+':00:00Z'));
const images=[0,1].map(index=>row('i'+index,{
 category:'image-authorization',title:'Termo de uso de imagem',status:'awaiting-signature',templateId:'tpl-imagem',
},'2026-12-15T2'+index+':00:00Z'));
const consent=row('t1',{category:'consent',title:'TCLE — Preenchimento',status:'awaiting-signature',templateId:'tpl-tcle',procedureKeys:['filler']},'2026-12-15T10:00:00Z');
const signedContract=row('c-signed',{category:'contract',title:'Contrato — Botox',status:'signed',contractedOn:'2026-11-01',signatures:[{name:'Paciente'}]},'2026-11-01T10:00:00Z');
const rows=[...contracts,...images,consent,signedContract];

const groups=duplicateDocumentGroups(rows);
assert.equal(groups.length,2,'contrato do dia + termo de imagem');
const contractGroup=groups.find(group=>group.key.startsWith('contract'));
assert.equal(contractGroup.keep.id,'c5','mantém o contrato mais recente aguardando');
assert.equal(contractGroup.archive.length,5,'arquiva 5 contratos duplicados');
const imageGroup=groups.find(group=>group.key==='image-authorization');
assert.equal(imageGroup.keep.id,'i1');
assert.equal(imageGroup.archive.length,1,'arquiva 1 termo de imagem duplicado');
assert.ok(!groups.flatMap(group=>[group.keep,...group.archive]).some(item=>item.id==='c-signed'),'assinado nunca entra na limpeza');

const cycle=dedupedCycleDocuments(rows.filter(item=>['contract','consent','image-authorization'].includes(item.data.category)));
assert.equal(cycle.filter(item=>item.data.category==='contract'&&item.data.status!=='signed').length,1,'ciclo mostra 1 contrato aguardando');
assert.equal(cycle.filter(item=>item.data.category==='image-authorization').length,1,'ciclo mostra 1 termo de imagem');

// Parcialmente assinado vence aguardando; prévia aprovada vence rascunho.
const partial=duplicateDocumentGroups([
 row('a',{category:'contract',title:'Contrato',status:'awaiting-signature',contractedOn:'2026-12-17'},'2026-12-17T12:00:00Z'),
 row('b',{category:'contract',title:'Contrato',status:'partially-signed',contractedOn:'2026-12-17'},'2026-12-17T09:00:00Z'),
]);
assert.equal(partial[0].keep.id,'b');
// Contrato de outro dia e aditivo não são duplicados.
assert.notEqual(
 duplicateDocumentKey({category:'contract',contractedOn:'2026-12-17'}),
 duplicateDocumentKey({category:'contract',contractedOn:'2026-12-18'}));
assert.equal(duplicateDocumentKey({category:'addendum',title:'Termo aditivo'}),null);
// TCLE mesmo modelo+procedimento duplica; procedimento diferente, não.
assert.equal(duplicateDocumentGroups([
 row('x',{category:'consent',status:'awaiting-signature',templateId:'tpl',procedureKeys:['filler']},'2026-12-17T09:00:00Z'),
 row('y',{category:'consent',status:'awaiting-signature',templateId:'tpl',procedureKeys:['filler']},'2026-12-17T10:00:00Z'),
]).length,1);

const ui=readFileSync(new URL('../public/patient-chart-documents-ui.js',import.meta.url),'utf8');
assert.match(ui,/Arquivar duplicados/);
assert.match(ui,/generatingDocuments/);
assert.match(ui,/pendingImage/,'gerar termo de imagem atualiza o aguardando, não cria outro');
assert.match(ui,/consentCreated/,'segundo passe não recria TCLE');
const server=readFileSync(new URL('../lib/patient-chart.js',import.meta.url),'utf8');
assert.match(server,/dedupePatientDocumentSave/);
assert.match(server,/duplicate:true/,'criar duplicado devolve o existente');
assert.match(server,/arquivamento-duplicado/);

// Servidor com banco fictício: criar o 7º contrato devolve o existente
// e arquiva os duplicados antigos (contratos + termo de imagem).
const personId='30000000-0000-4000-8000-000000000001';
const uuidOf=n=>'30000000-0000-4000-8000-0000000001'+String(n).padStart(2,'0');
const signatories=[{role:'patient',name:'Maria Eduarda Fictícia',status:'pending'}];
const entries=[
 ...Array.from({length:6},(_,index)=>({id:uuidOf(index),person_id:personId,kind:'patient-document',version:1,archived:false,created_at:'2026-12-15T1'+index+':00:00Z',data:{category:'contract',title:'Contrato — Preenchimento',status:'awaiting-signature',contractedOn:'2026-12-15',body:'Contrato fictício.',signatories,signatures:[],audit:[]}})),
 ...[0,1].map(index=>({id:uuidOf(10+index),person_id:personId,kind:'patient-document',version:1,archived:false,created_at:'2026-12-15T2'+index+':00:00Z',data:{category:'image-authorization',title:'Termo de uso de imagem',status:'awaiting-signature',templateId:'tpl-imagem',body:'Termo fictício.',signatories,signatures:[],audit:[]}})),
];
const db=async(strings,...values)=>{
 const sql=strings.join('?');
 if(sql.includes('patient_chart_requests'))return [];
 if(sql.includes('apply_patient_chart')){
  const payload=JSON.parse(values[1]);
  const existing=entries.find(item=>item.id===payload.id);
  if(existing){existing.data=payload.data;existing.version+=1;}
  else entries.push({id:payload.id,person_id:payload.personId,kind:payload.kind,version:1,archived:false,created_at:'2026-12-17T10:00:00Z',data:payload.data});
  return [{result:{id:payload.id,version:existing?existing.version:1}}];
 }
 if(sql.includes("kind='patient-document'"))return entries.filter(item=>item.kind==='patient-document'&&!item.archived);
 if(sql.includes('FROM geane_sheet.people'))return [{id:personId,merged_into:null}];
 if(sql.includes('patient_chart_entries'))return entries;
 return [];
};
db.transaction=async queries=>Promise.all(queries);
const result=await mutatePatientChart(db,'patient-chart-save',{
 personId,version:0,kind:'patient-document',requestId:uuidOf(99),
 data:{category:'contract',title:'Contrato — Preenchimento',status:'awaiting-review',contractedOn:'2026-12-15',body:'Contrato fictício novo.',signatories,signatures:[],audit:[]},
},{actorName:'Teste'});
assert.equal(result.result.duplicate,true,'não cria o 7º contrato');
assert.equal(entries.filter(item=>item.data.category==='contract').length,6,'nenhum contrato novo gravado');
assert.equal(entries.filter(item=>item.data.category==='contract'&&item.data.status==='awaiting-signature').length,1,'fica 1 contrato aguardando');
assert.equal(entries.filter(item=>item.data.category==='contract'&&item.data.status==='archived').length,5,'5 contratos duplicados arquivados');
assert.equal(entries.filter(item=>item.data.category==='image-authorization'&&item.data.status==='awaiting-signature').length,1,'fica 1 termo de imagem aguardando');
assert.equal(entries.filter(item=>item.data.category==='image-authorization'&&item.data.status==='archived').length,1,'termo de imagem duplicado arquivado');

console.log('documentos-duplicados: ok');
