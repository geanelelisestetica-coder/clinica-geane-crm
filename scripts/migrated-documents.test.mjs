import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {restrictClinicalData} from '../lib/access.js';
import {executeMigratedDocumentImport,planMigratedDocumentImport} from '../lib/migrated-documents.js';
import {
  CHART_DOCUMENT_LIMIT,
  CHART_HISTORICAL_DOCUMENT_LIMIT,
  validateChartData,
  validateChartRequest,
} from '../lib/patient-chart.js';
import {annualDocumentCycle,documentPendingItems} from '../lib/patient-chart-documents.js';

await import('../public/avisos-lib.js');
const Avisos=globalThis.GeaneAvisosLib;

const TODAY='2026-12-13';
const PERSON='00000000-0000-4000-8000-000000000101';
const OTHER_PERSON='00000000-0000-4000-8000-000000000102';

function pdfBytes(size=4096,marker='historico-ficticio'){
  const header=Buffer.from(`%PDF-1.4\n% ${marker}\n1 0 obj\n<< /Type /Catalog >>\nendobj\n`);
  const footer=Buffer.from('\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
  const filler=Buffer.alloc(Math.max(0,size-header.length-footer.length),0x20);
  return Buffer.concat([header,filler,footer]);
}
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');

function historicalItem(overrides={}){
  const bytes=overrides.bytes||pdfBytes();
  const {bytes:_bytes,...rest}=overrides;
  return {
    personId:PERSON,
    filename:'anamnese_assinada_ficticia.pdf',
    mime:'application/pdf',
    base64:bytes.toString('base64'),
    title:'Anamnese assinada — Agenda HOF',
    category:'anamnesis',
    originalDocumentOn:'2026-06-01',
    originalSignedOn:'2026-06-01',
    originalSignedAt:'2026-06-01T17:18:07-03:00',
    signatureStatus:'signed',
    signatureMethod:'selfie-hash',
    sourceSystem:'agenda-hof',
    sourcePatientId:'paciente-ficticia-agenda-hof',
    sourceDocumentId:'doc-ficticio-agenda-hof-1',
    sourceHash:'a'.repeat(64),
    migratedOn:TODAY,
    ...rest,
  };
}
function historicalData(overrides={}){
  const item=historicalItem(overrides);
  const {personId,...data}=item;
  return validateChartData('document',{...data,historicalOnly:true,countsForAnnualCycle:false},
    {today:TODAY,allowHistoricalDocument:true});
}

test('PDF migrado de ~3,5 MB é aceito intacto, com hash igual antes e depois',()=>{
  const bytes=pdfBytes(3_500_000,'anamnese-ficticia-3-5mb');
  const before=sha256(bytes);
  const data=historicalData({bytes});
  assert.equal(data.size,bytes.length);
  assert.ok(data.size>CHART_DOCUMENT_LIMIT);
  assert.ok(data.size<CHART_HISTORICAL_DOCUMENT_LIMIT);
  assert.equal(data.sha256,before);
  assert.equal(data.base64,bytes.toString('base64'));
  assert.equal(sha256(Buffer.from(data.base64,'base64')),before);
});

test('metadados históricos persistem normalizados e fora do ciclo anual',()=>{
  const data=historicalData({category:'consent-toxin',title:'Termo de toxina — Agenda HOF'});
  assert.equal(data.historicalOnly,true);
  assert.equal(data.countsForAnnualCycle,false);
  assert.deepEqual(data.procedureKeys,['botox']);
  assert.equal(data.sourceSystem,'agenda-hof');
  assert.equal(data.signatureMethod,'selfie-hash');
  assert.equal(data.originalSignedOn,'2026-06-01');
  assert.equal(data.migratedOn,TODAY);
  assert.equal(data.sourceDocumentId,'doc-ficticio-agenda-hof-1');
});

test('anexo comum acima de 2 MB e histórico acima de 10 MB são recusados',()=>{
  const common=pdfBytes(CHART_DOCUMENT_LIMIT+1024);
  assert.throws(()=>validateChartData('document',{
    filename:'grande.pdf',mime:'application/pdf',base64:common.toString('base64'),title:'Grande',
  },{today:TODAY}),/2 MB/);
  const huge=pdfBytes(CHART_HISTORICAL_DOCUMENT_LIMIT+1024);
  assert.throws(()=>historicalData({bytes:huge}),/10 MB/);
});

test('PDF falso e histórico sem autorização do importador são recusados',()=>{
  const fake=Buffer.from('isto nao e pdf');
  assert.throws(()=>historicalData({bytes:fake}),/formato|conteúdo/i);
  const item=historicalItem();
  const {personId,...data}=item;
  assert.throws(()=>validateChartData('document',{...data,historicalOnly:true,countsForAnnualCycle:false},
    {today:TODAY}),/importação/i);
});

test('documento migrado não satisfaz o ciclo anual nem elimina a pendência da ficha',()=>{
  const historical=[{id:'hist-1',kind:'document',data:historicalData()}];
  const cycle=annualDocumentCycle({documents:[],historicalDocuments:historical,procedureKeys:[],today:TODAY});
  assert.equal(cycle.anamnesis.state,'missing');
  assert.equal(cycle.historicalNotes.length,1);
  assert.match(cycle.historicalNotes[0].note,/Histórico assinado em 01\/06\/2026 \(Agenda HOF\)/);
  assert.match(cycle.historicalNotes[0].note,/colher assinatura no retorno/);

  const pending=documentPendingItems({
    documents:[],historicalDocuments:historical,authorizations:[{data:{purposes:{clinical:'authorized'}}}],
    contracts:[],plans:[],appointments:[],today:TODAY,scope:'chart',
  });
  assert.ok(pending.some(item=>item.kind==='anamnesis'));
});

test('termo migrado gera a nota pedida e mantém o termo novo pendente na ficha',()=>{
  const historical=[{id:'hist-2',kind:'document',data:historicalData({
    category:'consent-toxin',title:'Termo de toxina — Agenda HOF',sourceDocumentId:'doc-toxina-1',
  })}];
  const cycle=annualDocumentCycle({documents:[],historicalDocuments:historical,procedureKeys:['botox'],today:TODAY});
  assert.equal(cycle.consents[0].state,'missing');
  assert.equal(cycle.consents[0].needsTerm,true);
  assert.equal(cycle.historicalNotes[0].note,
    'Histórico assinado em 01/06/2026 (Agenda HOF); não substitui o termo novo — colher assinatura no retorno.');
});

test('regra da Geane: assinatura vencida não entra em pendência global nem nos Avisos',()=>{
  const expiredAnamnesis={
    id:'anam-1',data:{category:'anamnesis',status:'signed',signedOn:'2024-01-10',
      signatures:[{role:'patient',signedOn:'2024-01-10'}]},
  };
  const expiredConsent={
    id:'consent-1',data:{category:'consent',status:'signed',procedureKeys:['botox'],signedOn:'2024-01-10',
      signatures:[{role:'patient',signedOn:'2024-01-10'}]},
  };
  const input={
    documents:[expiredAnamnesis,expiredConsent],
    authorizations:[{data:{purposes:{clinical:'authorized'}}}],
    anamnesis:expiredAnamnesis,
    contracts:[{items:[{procedureKey:'botox'}]}],plans:[],appointments:[],today:TODAY,
  };
  const global=documentPendingItems(input);
  assert.ok(!global.some(item=>['anamnesis','consent','contract','image-authorization','remote-link'].includes(item.kind)));
  const chart=documentPendingItems({...input,scope:'chart'});
  assert.ok(chart.some(item=>item.kind==='anamnesis'&&/vencida/i.test(item.label)));
  assert.ok(chart.some(item=>item.kind==='consent'&&/vencido/i.test(item.label)));

  const avisos=Avisos.buildAvisos({
    today:TODAY,
    tasks:[
      {id:'t1',status:'pending',scheduled_on:'2026-12-01',display_name:'Anamnese vencida — renovar',patient_name:'Paciente Fictícia'},
      {id:'t2',status:'pending',scheduled_on:'2026-12-01',display_name:'Termo vencido — renovar',patient_name:'Paciente Fictícia'},
      {id:'t3',status:'pending',scheduled_on:'2026-12-01',display_name:'Retorno de botox',patient_name:'Paciente Fictícia'},
    ],
    signatureAlerts:[{title:'Anamnese vencida'}],
    documentPendencies:chart,
  });
  // Assinatura vencida nunca entra; tarefa vencida expira (13/12/2026).
  assert.equal(avisos.length,0);
});

test('importador em simulação separa prontos, duplicados e exceções sem expor conteúdo',()=>{
  const clinicorpBytes=pdfBytes(6000,'clinicorp-ficticio');
  const plan=planMigratedDocumentImport({
    today:TODAY,
    items:[
      historicalItem(),
      historicalItem({title:'Cópia do mesmo documento'}),
      historicalItem({
        bytes:clinicorpBytes,filename:'termo_clinicorp_ficticio.pdf',title:'Termo de preenchimentos — Clinicorp',
        category:'consent-filler',sourceSystem:'clinicorp',sourcePatientId:'paciente-ficticia-clinicorp',
        sourceDocumentId:'doc-ficticio-clinicorp-1',sourceHash:'b'.repeat(64),
        originalDocumentOn:'2025-03-10',originalSignedOn:'2025-03-10',
        originalSignedAt:'2025-03-10T10:00:00-03:00',signatureMethod:'electronic',
      }),
      historicalItem({personId:'',sourceDocumentId:'sem-paciente'}),
      historicalItem({bytes:Buffer.from('nao-pdf'),sourceDocumentId:'arquivo-invalido',sourceHash:'c'.repeat(64)}),
    ],
  });
  assert.equal(plan.ready.length,2);
  assert.equal(plan.duplicates.length,1);
  assert.equal(plan.exceptions.length,2);
  assert.equal(plan.report.dryRun,true);
  assert.equal(plan.report.ready.bySource['agenda-hof'],1);
  assert.equal(plan.report.ready.bySource.clinicorp,1);
  assert.ok(!JSON.stringify(plan.report).includes('base64'));
  assert.ok(!JSON.stringify(plan.report).includes(plan.ready[0].payload.data.base64.slice(0,80)));
});

test('duplicação por ID de origem, hash de origem e conteúdo é bloqueada',()=>{
  const existingData=historicalData();
  const existing=[{id:'existing-1',person_id:PERSON,kind:'document',data:existingData}];
  const byId=planMigratedDocumentImport({today:TODAY,existingEntries:existing,items:[
    historicalItem({bytes:pdfBytes(7000,'outro-conteudo'),sourceHash:'d'.repeat(64)}),
  ]});
  assert.equal(byId.ready.length,0);
  assert.equal(byId.exceptions.length,1);
  assert.match(byId.exceptions[0].reason,/mesmo ID de origem.*conteúdo diferente/i);

  const bySourceHash=planMigratedDocumentImport({today:TODAY,existingEntries:existing,items:[
    historicalItem({bytes:pdfBytes(7000,'outro-conteudo-2'),sourceDocumentId:'outro-id'}),
  ]});
  assert.equal(bySourceHash.duplicates.length,1);
  assert.match(bySourceHash.duplicates[0].reason,/hash de origem/);

  const byContent=planMigratedDocumentImport({today:TODAY,existingEntries:existing,items:[
    historicalItem({sourceDocumentId:'outro-id-2',sourceHash:'e'.repeat(64)}),
  ]});
  assert.equal(byContent.duplicates.length,1);
  assert.match(byContent.duplicates[0].reason,/SHA-256/);

  const otherPatient=planMigratedDocumentImport({today:TODAY,existingEntries:existing,items:[
    historicalItem({personId:OTHER_PERSON}),
  ]});
  assert.equal(otherPatient.ready.length,1);
});

test('simulação não grava; aplicação só ocorre fora do dry-run e por callback',async()=>{
  const plan=planMigratedDocumentImport({today:TODAY,items:[historicalItem()]});
  let calls=0;
  const simulated=await executeMigratedDocumentImport(plan,{apply:async()=>{calls++;}});
  assert.equal(simulated.dryRun,true);
  assert.equal(simulated.applied,0);
  assert.equal(calls,0);
  await assert.rejects(()=>executeMigratedDocumentImport(plan,{dryRun:false}),/função de gravação/);
  const applied=await executeMigratedDocumentImport(plan,{dryRun:false,apply:async payload=>{
    calls++;
    assert.equal(payload.kind,'document');
    assert.equal(payload.data.historicalOnly,true);
    return {result:'created'};
  }});
  assert.equal(applied.applied,1);
  assert.equal(calls,1);
});

test('somente administrador importa histórico; operador não recebe conteúdo nem origem',()=>{
  const item=historicalItem();
  const {personId,...data}=item;
  const body={personId:PERSON,id:'00000000-0000-4000-8000-000000000201',version:0,kind:'document',
    data:{...data,historicalOnly:true,countsForAnnualCycle:false},
    requestId:'00000000-0000-4000-8000-000000000202'};
  assert.throws(
    ()=>validateChartRequest('patient-chart-save',body,{allowHistoricalDocument:false}),
    /administrador/i,
  );
  const saved=validateChartRequest('patient-chart-save',body,{allowHistoricalDocument:true});
  assert.equal(saved.data.sourceSystem,'agenda-hof');

  const entries=[{id:'hist-1',kind:'document',data:historicalData({notes:'observação interna fictícia'})}];
  const restricted=restrictClinicalData(entries,'operator')[0].data;
  for(const field of ['base64','filename','notes','sourcePatientId','sourceDocumentId','sourceHash','sha256']){
    assert.equal(restricted[field],undefined,field);
  }
  assert.equal(restricted.title,'Anamnese assinada — Agenda HOF');
  assert.equal(restricted.sourceSystem,'agenda-hof');
  const admin=restrictClinicalData(entries,'admin')[0].data;
  assert.ok(admin.base64);
  assert.equal(admin.filename,'anamnese_assinada_ficticia.pdf');
  assert.ok(admin.sha256);
});
