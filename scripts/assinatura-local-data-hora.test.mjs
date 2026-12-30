import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {defaultDocumentTemplates,buildManualFieldsDocument,applyManualFields,detectManualFieldOccurrences,stripEmptySignaturePlaceLines,documentDisplayBody,formatSignatureDateTime,signaturePlaceLabel,signatureEvidenceLines,documentSignatureBlockText,applyDocumentSignature,applyPhysicalSignature} from '../lib/patient-chart-documents.js';

// Local/data/hora automáticos da assinatura (Geane, 30/12/2026 18:29):
// sem linha vazia "Viçosa/MG, ____ de ____ de ____" / "Local e data:
// ____"; bloco Assinaturas derivado dos metadados reais de cada
// signatário; aguardando mostra aguardando; assinado imutável (corpo
// congelado/hash intactos, só apresentação derivada); local/hora nunca
// inventados sem fonte.
const selfieData='data:image/jpeg;base64,'+'A'.repeat(3000);
const signatureData='data:image/png;base64,'+'B'.repeat(500);
const baseDoc=(over={})=>({category:'contract',title:'Contrato — teste',status:'awaiting-signature',
 body:'Texto do contrato.\n\nLocal e data: ______________________________________\n\n____\nCONTRATANTE',fields:{},clauses:[],
 signatories:[{role:'patient',name:'Paciente Teste',document:'123',status:'pending'},{role:'professional',name:'Dra. Geane Lelis',document:'CRBM',status:'pending'}],
 signatures:[],modality:null,verificationCode:null,hash:null,versionHistory:[],audit:[],...over});

test('templates padrão sem linha vazia local/data (contrato, termos, anamneses, imagem)',()=>{
 for(const tpl of defaultDocumentTemplates()){
  assert.doesNotMatch(tpl.body,/Viçosa\/MG, ____/,tpl.id);
  assert.doesNotMatch(tpl.body,/Local e data: ____/,tpl.id);
 }
});

test('strip só apresentação: linha vazia some, linha preenchida e Data do distrato ficam',()=>{
 const text='A\n\nViçosa/MG, ____ de ____________________ de ________.\n\nB\nLocal e data: ______________________________________\n\nData do distrato: 29/12/2026\nViçosa/MG, 29 de dezembro de 2026.';
 const out=stripEmptySignaturePlaceLines(text);
 assert.doesNotMatch(out,/____/);
 assert.match(out,/Data do distrato: 29\/12\/2026/);
 assert.match(out,/Viçosa\/MG, 29 de dezembro de 2026\./);
});

test('aguardando: sem linha vazia, bloco mostra aguardando por signatário',()=>{
 const doc=baseDoc();
 assert.doesNotMatch(documentDisplayBody(doc),/Local e data/);
 const lines=signatureEvidenceLines(doc);
 assert.equal(lines.length,2);
 assert.match(lines[0].text,/Paciente Teste \(Paciente\) — aguardando assinatura/);
 assert.match(lines[1].text,/Dra\. Geane Lelis \(Profissional responsável\) — aguardando assinatura/);
 assert.match(documentSignatureBlockText(doc),/^Assinaturas\n- /);
});

test('presencial: clínica Viçosa/MG + data e hora exatas (America/Sao_Paulo)',()=>{
 const {data}=applyDocumentSignature({id:'doc-1',...baseDoc()},
  {name:'Paciente Teste',document:'123',role:'patient',identityConfirmed:true,acceptance:true,professionalName:'Dra. Geane Lelis',selfieData,signatureData},
  {today:'2026-12-30',now:'2026-12-30T21:29:05.000Z'});
 const sig=data.signatures[0];
 assert.equal(sig.place,'na clínica, em Viçosa/MG');
 assert.equal(formatSignatureDateTime(sig),'30/12/2026 às 18:29:05');
 const lines=signatureEvidenceLines(data);
 assert.match(lines[0].text,/Eletrônica via EstetikSign · presencial · na clínica, em Viçosa\/MG · 30\/12\/2026 às 18:29:05/);
 assert.match(lines[1].text,/aguardando assinatura/,'profissional ainda pendente');
});

test('remota WhatsApp: sem inventar cidade, mostra link/canal + hora exata',()=>{
 const doc=baseDoc({remoteLink:{token:'t',code:'123456',expiresOn:'2027-01-06',channel:'whatsapp',status:'active'}});
 const {data}=applyDocumentSignature({id:'doc-2',...doc},
  {name:'Paciente Teste',document:'123',role:'patient',modality:'estetiksign-remote',channel:'whatsapp',identityConfirmed:true,acceptance:true,professionalName:'Equipe da clínica',selfieData,signatureData},
  {today:'2026-12-30',now:'2026-12-30T23:05:10.000Z'});
 const sig=data.signatures[0];
 assert.equal(sig.place,null);
 assert.equal(sig.channel,'whatsapp');
 assert.match(signaturePlaceLabel(sig,data),/link enviado no WhatsApp · local não registrado/);
 assert.doesNotMatch(signatureEvidenceLines(data)[0].text,/Viçosa/);
 assert.match(signatureEvidenceLines(data)[0].text,/30\/12\/2026 às 20:05:10/);
});

test('remota antiga sem canal/local: local não registrado, hora do signedAt',()=>{
 const sig={name:'Paciente Teste',role:'patient',modality:'estetiksign-remote',signedOn:'2026-12-29',signedAt:'2026-12-29T15:00:00.000Z',hash:'a'.repeat(64)};
 assert.equal(signaturePlaceLabel(sig,{}),'assinado pelo link de assinatura · local não registrado');
 assert.equal(formatSignatureDateTime(sig),'29/12/2026 às 12:00:00');
});

test('física/papel: data real, hora e local nunca inventados',()=>{
 const data=applyPhysicalSignature({id:'doc-3',...baseDoc()},
  {name:'Paciente Teste',role:'patient',signedOn:'2026-12-28',checkedBy:'Dra. Geane Lelis',attachmentName:'contrato.pdf'},
  {today:'2026-12-30'});
 const sig=data.signatures[0];
 assert.equal(sig.signedAt,null);
 assert.equal(sig.place,null);
 assert.equal(formatSignatureDateTime(sig),'28/12/2026 · hora não registrada (assinatura em papel)');
 // signedAt antigo fabricado (meio-dia) também não vira hora exibida
 assert.equal(formatSignatureDateTime({...sig,signedAt:'2026-12-28T12:00:00'}),'28/12/2026 · hora não registrada (assinatura em papel)');
 assert.match(signaturePlaceLabel(sig,data),/papel digitalizada · local não registrado/);
});

test('sem signedAt: só a data, hora não registrada (não inventa)',()=>{
 assert.equal(formatSignatureDateTime({modality:'estetiksign-presential',signedOn:'2026-12-30'}),'30/12/2026 · hora não registrada');
 assert.equal(formatSignatureDateTime({}),'data e hora não registradas');
});

test('assinado imutável: corpo congelado/hash intactos, exibição derivada sem linha vazia',()=>{
 const signed=baseDoc({status:'signed',hash:'f'.repeat(64),
  signatories:[{role:'patient',name:'Paciente Teste',status:'signed'},{role:'professional',name:'Dra. Geane Lelis',status:'signed'}],
  signatures:[
   {name:'Paciente Teste',role:'patient',modality:'estetiksign-presential',signedOn:'2026-12-30',signedAt:'2026-12-30T21:29:05.000Z',hash:'a'.repeat(64)},
   {name:'Dra. Geane Lelis',role:'professional',modality:'estetiksign-presential',signedOn:'2026-12-30',signedAt:'2026-12-30T21:30:00.000Z',hash:'b'.repeat(64)}]});
 const before=JSON.stringify(signed);
 const shown=documentDisplayBody(signed);
 const block=documentSignatureBlockText(signed);
 assert.equal(JSON.stringify(signed),before,'registro não é reescrito');
 assert.doesNotMatch(shown,/Local e data/);
 assert.match(block,/Paciente Teste.*na clínica, em Viçosa\/MG · 30\/12\/2026 às 18:29:05/);
 assert.match(block,/Dra\. Geane Lelis.*30\/12\/2026 às 18:30:00/);
});

test('distrato/modelo manual salvo: linha local/data não vira campo nem corpo',()=>{
 const template={id:'tpl-x',name:'Termo de cancelamento',category:'custom',version:1,
  body:'TERMO DE CANCELAMENTO\n\nValor a devolver: ____\n\nViçosa/MG, ____ de __________ de ______.\n\nLocal e data: ______________________________________\n\n____\nAssinatura da paciente',
  clauses:[],signatureAreas:[{role:'patient',label:'Assinatura da paciente'}]};
 const occurrences=detectManualFieldOccurrences(template.body);
 assert.ok(!occurrences.some(o=>/local|data/i.test(o.label)),'sem campo manual local/data');
 const doc=buildManualFieldsDocument({template,patient:{name:'Paciente Teste'},clinic:{professionalName:'Dra. Geane Lelis'},today:'2026-12-30'});
 assert.doesNotMatch(doc.body,/Viçosa\/MG, ____|Local e data/);
 assert.match(doc.body,/Valor a devolver: ____/);
 const applied=applyManualFields(doc.body+'\n\nLocal e data: ______________________________________',[],doc.manualFields,doc.fields,doc.fields);
 assert.doesNotMatch(applied.body,/Local e data/);
});

test('UI/PDF/página pública usam exibição derivada e bloco Assinaturas',async()=>{
 const ui=await readFile(new URL('../public/patient-chart-documents-ui.js',import.meta.url),'utf8');
 assert.match(ui,/documentDisplayBody\(d\)/);
 assert.match(ui,/signatureEvidenceLines\(d\)/);
 assert.match(ui,/signaturePlaceLabel\(sig,row\.data\)/);
 const pub=await readFile(new URL('../public/assinar.js',import.meta.url),'utf8');
 assert.match(pub,/stripPlaceLine\(doc\.body\)/);
 const server=await readFile(new URL('../lib/patient-chart.js',import.meta.url),'utf8');
 assert.match(server,/body:documentDisplayBody\(d\)/);
 assert.match(server,/channel:link\.channel/);
});
