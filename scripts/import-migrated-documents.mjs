#!/usr/bin/env node
// Importador de documentos migrados — SIMULAÇÃO por padrão.
//
// Uso:
//   node scripts/import-migrated-documents.mjs manifesto.json
//   node scripts/import-migrated-documents.mjs manifesto.json --report relatorio.json
//   node scripts/import-migrated-documents.mjs manifesto.json --payload-out payloads.json
//
// Manifesto:
// {
//   "today": "2026-12-13",
//   "existingEntries": [ ... entradas kind=document já existentes ... ],
//   "items": [{
//     "personId": "uuid da paciente no EstetikHub",
//     "path": "arquivo.pdf",            // ou "base64": "..."
//     "filename": "anamnese.pdf",
//     "mime": "application/pdf",
//     "category": "anamnesis|consent-toxin|consent-filler|custom|other",
//     "sourceSystem": "agenda-hof|clinicorp",
//     "originalDocumentOn": "2026-06-01",
//     "originalSignedOn": "2026-06-01",
//     "originalSignedAt": "2026-06-01T17:18:07-03:00",
//     "signatureStatus": "signed",
//     "signatureMethod": "selfie-hash",
//     "sourcePatientId": "...", "sourceDocumentId": "...", "sourceHash": "...",
//     "migratedOn": "2026-12-13",
//     "expectedSha256": "..."           // opcional, confere o arquivo
//   }]
// }
//
// Este script nunca grava no banco nem em produção: ele simula, relata
// prontos/duplicados/exceções e, só se pedido, escreve os payloads
// prontos para a gravação aprovada. O relatório não contém o conteúdo
// dos arquivos.
import {readFile,writeFile} from 'node:fs/promises';
import {basename,dirname,resolve} from 'node:path';
import {planMigratedDocumentImport} from '../lib/migrated-documents.js';

const args=process.argv.slice(2);
const manifestPath=args.find(arg=>!arg.startsWith('--'));
const option=name=>{
  const index=args.indexOf(name);
  return index>=0?args[index+1]:null;
};
if(!manifestPath){
  console.error('Uso: node scripts/import-migrated-documents.mjs manifesto.json [--report relatorio.json] [--payload-out payloads.json]');
  process.exit(2);
}

const manifest=JSON.parse(await readFile(manifestPath,'utf8'));
const baseDir=dirname(resolve(manifestPath));
const items=[];
for(const item of manifest.items||[]){
  const next={...item};
  if(!next.base64&&next.path){
    const bytes=await readFile(resolve(baseDir,next.path));
    next.base64=bytes.toString('base64');
    next.filename=next.filename||basename(next.path);
  }
  delete next.path;
  items.push(next);
}

const plan=planMigratedDocumentImport({
  items,
  existingEntries:manifest.existingEntries||[],
  today:manifest.today||new Date().toISOString().slice(0,10),
});

const reportPath=option('--report');
if(reportPath)await writeFile(reportPath,JSON.stringify(plan.report,null,2)+'\n');
const payloadPath=option('--payload-out');
if(payloadPath){
  await writeFile(payloadPath,JSON.stringify(plan.ready.map(row=>row.payload),null,2)+'\n');
}
console.log(JSON.stringify(plan.report,null,2));
if(plan.exceptions.length)process.exitCode=1;
