// Selfie da paciente ao assinar (Geane, 17/12/2026): foto de verdade no
// link e no presencial, guardada com hash junto da assinatura; sem selfie
// a paciente não assina; a profissional não repete a selfie dela.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {
 defaultDocumentTemplates, buildContractDocument, validatePatientDocument,
 applyDocumentSignature, validateSelfieData, selfieHashFor, verifyDocumentCode,
} from '../lib/patient-chart-documents.js';

const today='2026-12-17';
const patient={name:'Paciente Fictícia',cpf:'12345678901',phone:'31999990000'};
const clinic={name:'Clínica Fictícia',professionalName:'Dra. Geane Lelis'};
const selfieData='data:image/jpeg;base64,'+'S'.repeat(3000);
const signatureData='data:image/png;base64,'+'A'.repeat(200);

function awaitingDoc(){
 const template=defaultDocumentTemplates().find(row=>row.category==='contract');
 const contract={id:'30000000-0000-4000-8000-000000000099',contractedOn:today,amount:1000,items:[{name:'Botox',quantity:1,unitPrice:1000}],terms:{}};
 return validatePatientDocument({...buildContractDocument({patient,clinic,contract,planning:null,template,today}),status:'awaiting-signature'});
}
const base={name:patient.name,document:patient.cpf,professionalName:'Dra. Geane Lelis',identityConfirmed:true,acceptance:true,signatureData};

test('paciente sem selfie não assina — caixinha marcada não vale',()=>{
 const doc=awaitingDoc();
 assert.throws(()=>applyDocumentSignature(doc,{...base,photoCaptured:true},{today}),/selfie da paciente/);
 assert.throws(()=>applyDocumentSignature(doc,{...base,selfieData:'data:text/plain;base64,AAAA'},{today}),/selfie da paciente/);
 assert.throws(()=>validateSelfieData('data:image/jpeg;base64,'+'S'.repeat(100)),/selfie da paciente/);
});

test('selfie fica guardada com hash junto da assinatura e sobrevive à validação',()=>{
 const doc=awaitingDoc();
 const {data,evidence}=applyDocumentSignature({...doc,id:'doc-selfie'},{...base,selfieData},{today,ip:'127.0.0.1',userAgent:'celular'});
 const signature=data.signatures[0];
 assert.equal(signature.selfieData,selfieData);
 assert.equal(signature.selfieHash,selfieHashFor(selfieData));
 assert.match(signature.selfieHash,/^[a-f0-9]{64}$/);
 assert.equal(signature.photoCaptured,true);
 assert.ok(signature.selfieCapturedAt);
 assert.equal(evidence.selfieHash,signature.selfieHash);
 assert.match(data.audit.at(-1).note,/selfie registrada/);
 const roundTrip=validatePatientDocument(data);
 assert.equal(roundTrip.signatures[0].selfieData,selfieData);
 assert.throws(()=>validatePatientDocument({...data,signatures:[{...signature,selfieData:'lixo'}]}),/selfie registrada/);
});

test('profissional assina depois sem repetir a selfie da paciente',()=>{
 const doc=awaitingDoc();
 const first=applyDocumentSignature({...doc,id:'doc-selfie'},{...base,selfieData},{today});
 const second=applyDocumentSignature(first.data,{name:'Dra. Geane Lelis',document:'CRBM',role:'professional',professionalName:'Dra. Geane Lelis',identityConfirmed:true,acceptance:true,signatureData},{today});
 assert.equal(second.data.status,'signed');
 assert.equal(second.data.signatures[1].selfieData,undefined);
 const verified=verifyDocumentCode(second.data.verificationCode,[{id:'doc-selfie',data:second.data}]);
 assert.equal(verified.selfieRegistered,true);
 assert.ok(!('selfieData' in verified),'verificação pública nunca expõe a foto');
});

test('link público e presencial pedem a selfie só na câmera, sem galeria',async()=>{
 const [publicJs,chartUi,vercel]=await Promise.all([
  readFile('public/assinar.js','utf8'),
  readFile('public/patient-chart-documents-ui.js','utf8'),
  readFile('vercel.json','utf8'),
 ]);
 for(const source of [publicJs,chartUi]){
  assert.match(source,/getUserMedia\(\{video:\{facingMode:'user'\}/);
  assert.doesNotMatch(source,/Tirar\/escolher foto/,'sem galeria (Geane, 30/12/2026)');
  assert.match(source,/Tirar selfie/);
  assert.match(source,/selfieData/);
 }
 assert.match(publicJs,/if\(!selfieData\)return showError\('Tire sua selfie/);
 assert.match(chartUi,/role==='patient'&&!selfie\.data\(\)/);
 assert.match(chartUi,/doc-selfie-proof/,'relatório de evidências mostra a selfie');
 assert.match(vercel,/camera=\(self\)/);
});
