// Modelos de documentos (§05, Geane 11/12/2026): moram em Configurações →
// Documentos e são lidos pela aba Documentos da paciente pelos mesmos
// registros. Persistência reutilizando geane_sheet.clinic_catalog com o
// prefixo "doc-template-" (sem migração nova); a leitura do catálogo
// ignora essas linhas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readDocumentTemplates,saveDocumentTemplate,documentTemplatesRoute,DOCUMENT_TEMPLATE_ROW_PREFIX} from '../lib/document-templates-repository.js';
import {readClinicSettings} from '../lib/clinic-settings-repository.js';
import {defaultDocumentTemplates} from '../lib/patient-chart-documents.js';

function fakeDb(){
 const rows=new Map(),requests=new Map();
 const db=async(parts,...values)=>{
  const sql=parts.join('?');
  if(sql.includes('apply_clinic_catalog')){
   const payload=JSON.parse(values[0]);
   const prior=requests.get(payload.requestId);
   if(prior){
    if(prior.catalog_id!==payload.id||prior.fingerprint!==payload.fingerprint){const error=new Error('Envio já utilizado em outra alteração.');error.code='22023';throw error;}
    return [{result:{...prior.result,replayed:true}}];
   }
   const row=rows.get(payload.id);
   if((row?.version||0)!==payload.version){const error=new Error('O item mudou em outra janela. Atualize antes de salvar');error.code='40001';throw error;}
   const version=(row?.version||0)+1;
   rows.set(payload.id,{id:payload.id,version,data:payload.data});
   const result={id:payload.id,version};
   requests.set(payload.requestId,{catalog_id:payload.id,fingerprint:payload.fingerprint,result});
   return [{result}];
  }
  if(sql.includes('FROM geane_sheet.clinic_catalog')){
   if(sql.includes('LIKE'))return [...rows.values()].filter(row=>row.id.startsWith(DOCUMENT_TEMPLATE_ROW_PREFIX)).map(row=>({...row}));
   if(sql.includes('WHERE id='))return rows.has(values[0])?[{...rows.get(values[0])}]:[];
   return [...rows.values()].map(row=>({...row}));
  }
  throw Error('Consulta inesperada: '+sql);
 };
 return {db,rows,requests};
}
const anamnesisData=(name,questions)=>({name,category:'anamnesis',description:'',header:'',footer:'',logoText:'',body:'Anamnese da paciente {{name}}.',clauses:[],questions,procedureKeys:[],active:true});

test('read devolve os 28 modelos padrão harmonizados, com as 4 anamneses/avaliações',async()=>{
 const {db}=fakeDb();
 const templates=await readDocumentTemplates(db);
 assert.equal(templates.length,28);
 assert.deepEqual(templates.filter(row=>row.category==='anamnesis').map(row=>row.name),['Avaliação corporal','Avaliação da pele','Ficha de anamnese (geral)','Ficha de tricologia (capilar)']);
 assert.equal(templates.find(row=>row.id==='tpl-anamnesis-geral').questions.length,63);
 assert.equal(templates.find(row=>row.id==='tpl-anamnesis-capilar').questions.length,38);
 assert.equal(templates.find(row=>row.id==='tpl-anamnesis-corporal').questions.length,30);
 assert.ok(templates.every(row=>row.standard));
 const guidance=templates.filter(row=>['post-guidance','pre-guidance'].includes(row.category));
 assert.ok(guidance.every(row=>row.body.includes('Canal para adversidades e intercorrências: comunique a clínica imediatamente pelo WhatsApp (31) 99312-6906')&&!row.body.includes('[conferir número]')));
 const consents=templates.filter(row=>row.category==='consent');
 assert.ok(consents.every(row=>row.body.includes('A falta sem aviso prévio conta como sessão realizada')&&row.body.includes('A validade das sessões é a definida na contratação, conforme o procedimento ou plano contratado; o prazo padrão é de 1 (um) ano, contado da contratação')));
 const microConsent=templates.find(row=>row.id==='tpl-consent-microneedling');
 const microCare=templates.find(row=>row.id==='tpl-post-guidance-microneedling');
 for(const row of [microConsent,microCare]){
  assert.match(row.body,/ácidos em sua formulação por 15 dias, ou conforme orientação da Dra\. Geane/);
  assert.doesNotMatch(row.body,/ácidos em sua formulação por 30 dias|\[conferir/);
 }
 const contract=templates.find(row=>row.id==='tpl-contract');
 assert.match(contract.body,/QUADRO-RESUMO DA CONTRATAÇÃO/);
 assert.match(contract.body,/Validade das sessões: \{\{sessionValidity\}\}/);assert.doesNotMatch(contract.body.split('CLÁUSULA')[0],/informar data de término|se houver|_{3,}/);
 assert.match(contract.body,/multa compensatória de 10% \(dez por cento\), exclusivamente sobre o saldo a devolver/);
 assert.doesNotMatch(contract.body,/conta como sessão realizada e será descontada/);
 const botoxReturn='O retorno do botox deve ser realizado entre 15 e 30 dias após a aplicação; após 30 dias, o retorno não será realizado.';
 for(const id of ['tpl-consent-botox','tpl-post-guidance-botox'])assert.ok(templates.find(row=>row.id===id).body.includes(botoxReturn),id);
 const geral=templates.find(row=>row.id==='tpl-anamnesis-geral');
 // Geane aprovou separar gestante de amamentando (14/12/2026).
 assert.ok(geral.questions.some(q=>q.id==='gestante')&&geral.questions.some(q=>q.id==='amamentando'));
 assert.ok(geral.questions.find(q=>q.id==='condicoes-saude').options.includes('Gravidez'));
 assert.ok(geral.questions.find(q=>q.id==='condicoes-saude').options.includes('Amamentando'));
 assert.deepEqual(templates.find(row=>row.id==='tpl-anamnesis-pele').questions.find(q=>q.id==='fototipo').options,['1','2','3','4','5','6']);
 assert.ok(templates.find(row=>row.id==='tpl-post-guidance-peim').body.includes('Topcoide gel'));
 assert.ok(templates.some(row=>row.id==='tpl-pre-guidance-botox'));
 for(const row of consents){
  assert.ok(row.body.includes('em até 30 (trinta) dias após a solicitação formal de cancelamento'),row.id);
  assert.ok(row.body.includes('a eventual insatisfação subjetiva com o resultado, por si só, não gera direito a reembolso dos procedimentos já realizados'),row.id);
 }
 assert.ok(contract.body.includes('em até 30 (trinta) dias da solicitação'));
});

test('salvar modelo novo de anamnese com alternativas e campo para escrever persiste e aparece na leitura',async()=>{
 const {db}=fakeDb();
 const data=anamnesisData('Anamnese teste',[
  {id:'q1',text:'Como você descreve sua pele hoje?',type:'choice',options:['Normal','Oleosa','Seca','Sensível'],required:true},
  {id:'q2',text:'Descreva o que mais te incomoda.',type:'open',required:false},
 ]);
 const saved=await saveDocumentTemplate(db,{requestId:randomUUID(),version:0,data},{actorName:'Teste'});
 assert.equal(saved.result.version,1);
 assert.ok(saved.result.id.startsWith('doc-template-'));
 const templates=await readDocumentTemplates(db);
 assert.equal(templates.length,29);
 const row=templates.find(item=>item.name==='Anamnese teste');
 assert.equal(row.standard,false);
 assert.equal(row.questions[0].type,'choice');
 assert.deepEqual(row.questions[0].options,['Normal','Oleosa','Seca','Sensível']);
 assert.equal(row.questions[1].type,'open');
});

test('editar um modelo padrão cria uma versão nova e a leitura passa a usar a edição',async()=>{
 const {db}=fakeDb();
 const base=defaultDocumentTemplates().find(row=>row.id==='tpl-anamnesis-geral');
 const edited={...base,questions:[...base.questions,{id:'q7',text:'Você já fez peeling antes?',type:'yes-no',required:false}]};
 // Primeira edição de um modelo padrão: a linha ainda não existe, então a
 // versão enviada é 0 (como um item novo do catálogo) e a linha nasce na v1.
 const saved=await saveDocumentTemplate(db,{id:'tpl-anamnesis-geral',requestId:randomUUID(),version:0,data:edited},{actorName:'Teste'});
 assert.equal(saved.result.version,1);
 const templates=await readDocumentTemplates(db);
 assert.equal(templates.length,28);
 const row=templates.find(item=>item.id==='tpl-anamnesis-geral');
 assert.equal(row.version,1);
 assert.equal(row.questions.length,base.questions.length+1);
 assert.equal(row.standard,true);
});

test('conflito de versão devolve 409 e o mesmo requestId não duplica',async()=>{
 const {db}=fakeDb();
 const data=anamnesisData('Anamnese teste',[{id:'q1',text:'Pergunta?',type:'open',required:true}]);
 await assert.rejects(()=>saveDocumentTemplate(db,{id:'tpl-anamnesis-geral',requestId:randomUUID(),version:99,data}),error=>error.status===409);
 const requestId=randomUUID(),templateId=randomUUID();
 const first=await saveDocumentTemplate(db,{id:templateId,requestId,version:0,data},{actorName:'Teste'});
 const second=await saveDocumentTemplate(db,{id:templateId,requestId,version:0,data},{actorName:'Teste'});
 assert.equal(second.result.id,first.result.id);
 assert.equal(second.result.version,first.result.version);
 assert.equal(second.result.replayed,true);
 const templates=await readDocumentTemplates(db);
 assert.equal(templates.filter(row=>row.name==='Anamnese teste').length,1);
});

test('validação rejeita anamnese sem perguntas, alternativa com uma opção e id padrão reservado',async()=>{
 const {db}=fakeDb();
 await assert.rejects(()=>saveDocumentTemplate(db,{requestId:randomUUID(),version:0,data:anamnesisData('Sem perguntas',[])}),error=>error.status===400);
 await assert.rejects(()=>saveDocumentTemplate(db,{requestId:randomUUID(),version:0,data:anamnesisData('Uma opção',[{id:'q1',text:'Escolha?',type:'choice',options:['Só uma'],required:true}])}),error=>error.status===400);
 await assert.rejects(()=>saveDocumentTemplate(db,{id:'tpl-falso',requestId:randomUUID(),version:0,data:anamnesisData('Id reservado',[{id:'q1',text:'Pergunta?',type:'open',required:true}])}),error=>error.status===400);
});

test('rota: GET lista, POST salva, método errado devolve 405 e ação desconhecida 404',async()=>{
 const {db}=fakeDb();
 const listed=await documentTemplatesRoute(db,'document-templates',{method:'GET'},new URL('http://127.0.0.1/api/data'),{});
 assert.equal(listed.templates.length,28);
 const data=anamnesisData('Anamnese rota',[{id:'q1',text:'Pergunta?',type:'open',required:true}]);
 const saved=await documentTemplatesRoute(db,'document-template-save',{method:'POST',text:async()=>JSON.stringify({requestId:randomUUID(),version:0,data})},new URL('http://127.0.0.1/api/data'),{});
 assert.equal(saved.result.version,1);
 assert.equal(saved.templates.length,29);
 await assert.rejects(()=>documentTemplatesRoute(db,'document-templates',{method:'POST'},new URL('http://127.0.0.1/api/data'),{}),error=>error.status===405);
 await assert.rejects(()=>documentTemplatesRoute(db,'document-template-save',{method:'POST',text:async()=>'x'.repeat(300001)},new URL('http://127.0.0.1/api/data'),{}),error=>error.status===413);
 await assert.rejects(()=>documentTemplatesRoute(db,'document-template-x',{method:'GET'},new URL('http://127.0.0.1/api/data'),{}),error=>error.status===404);
});

test('a leitura do catálogo ignora as linhas de modelos de documentos',async()=>{
 const {db,rows}=fakeDb();
 rows.set('procedure-001',{id:'procedure-001',version:1,data:{name:'Botox',type:'procedure',procedureKey:'botox',price:990,sessions:null,clubKind:null,description:'',active:true,minutes:null,marginPercent:null,otherCostsCents:null,insumos:null,cadencia:null}});
 rows.set('doc-template-tpl-anamnesis-geral',{id:'doc-template-tpl-anamnesis-geral',version:2,data:{name:'Anamnese geral',category:'anamnesis',body:'Anamnese geral.',questions:[{id:'q1',text:'Pergunta?',type:'open',required:true}]}});
 const state=await readClinicSettings(db,{readPublished:async()=>({items:[]})});
 assert.ok(state.items.some(item=>item.id==='procedure-001'));
 assert.ok(!state.items.some(item=>String(item.id||'').startsWith('doc-template-')));
 assert.ok(!state.items.some(item=>item.name==='Anamnese geral'));
});
