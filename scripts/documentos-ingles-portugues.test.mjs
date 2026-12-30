import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {normalizeProcedureKey,procedureLabel,suggestConsentTerms,documentPendingItems,defaultDocumentTemplates} from '../lib/patient-chart-documents.js';
const ui=await readFile(new URL('../public/patient-chart-documents-ui.js',import.meta.url),'utf8');

// Geane, 30/12/2026: filler era só exemplo — varrer todos os termos em
// inglês de procedimento/documento, traduzir na tela e linkar em português.
const CASES=[
 ['filler','Preenchimento','Preenchimento labial'],
 ['hair','Tratamento capilar','Terapia capilar'],
 ['cleansing','Limpeza de pele','Limpeza de pele'],
 ['microneedling','Microagulhamento','Microagulhamento'],
 ['biostimulator','Bioestimulador de colágeno','Bioestimulador de colágeno'],
 ['peeling','Peeling químico','Peeling químico'],
 ['botox','Botox','Toxina botulínica'],
 ['skinbooster','Skinbooster','Skinbooster'],
 ['peim','PEIM (escleroterapia)','Escleroterapia'],
 ['intradermotherapy','Intradermoterapia / mesoterapia','Mesoterapia para nutrição capilar'],
 ['hydration-detox','Hidratação profunda e detox de pele','Hidratação profunda e detox de pele'],
];

test('toda chave de procedimento dos modelos tem nome em português',()=>{
 const keys=new Set(defaultDocumentTemplates().flatMap(t=>t.procedureKeys||[]));
 for(const key of keys)assert.notEqual(procedureLabel(key),key,`sem tradução: ${key}`);
 for(const [key,label] of CASES)assert.equal(procedureLabel(key),label);
});

test('procedimento escrito em português liga com o termo',()=>{
 for(const [key,,written] of CASES){
  if(key==='intradermotherapy')continue; // nutrição capilar cai em capilar, mesmo termo
  assert.equal(normalizeProcedureKey(written),key,written);
 }
 assert.equal(normalizeProcedureKey('Preenchimento com ácido hialurônico na região de malar'),'filler');
 assert.equal(normalizeProcedureKey('preenchedor'),'filler');
 const templates=defaultDocumentTemplates().filter(t=>t.category==='consent');
 const suggested=suggestConsentTerms({contractedProcedureKeys:['Preenchimento labial','Terapia capilar','Escleroterapia'],templates,documents:[],today:'2026-12-30'});
 assert.deepEqual([...new Set(suggested.map(r=>r.procedureKey))].sort(),['filler','hair','peim']);
});

test('contratado sem chave, só pelo nome, pede o termo em português',()=>{
 const items=documentPendingItems({documents:[],contracts:[{items:[{procedureKey:'other',name:'Preenchimento labial'}]}],plans:[],today:'2026-12-30',scope:'chart'});
 assert.ok(items.some(item=>/Termo de consentimento pendente — Preenchimento/.test(item.label)));
 assert.ok(!items.some(item=>/\bfiller\b|\bhair\b|\bcleansing\b/.test(item.label)));
});

test('tela de documentos sem chave em inglês visível',()=>{
 assert.doesNotMatch(ui,/title:`\$\{template\.name\} — \$\{item\.procedureKey\}`/);
 assert.match(ui,/cleanDocTitle=.*\\bhair\\b.*Tratamento capilar/);
 assert.match(ui,/\['yes-no','Sim ou não'\]/);
 assert.match(ui,/map\(procLabel\)\.join\(', '\)/);
});
