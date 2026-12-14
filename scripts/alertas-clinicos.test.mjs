import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// Alertas clínicos completos (Geane aprovou todos em 14/12/2026):
// perguntas na anamnese geral v4, derivação com severidade
// (⛔ contraindicação do procedimento indicado × ⚠ cautela), legado
// (multi de condições, texto de medicamentos/alergias) e alertas
// temporários da sessão. Só aviso — nada bloqueia atendimento.
const lib=await readFile('public/documents-lib.js','utf8');
new Function(lib)();
const D={...globalThis.GeaneDocumentsLib,DEFAULT_DOCUMENT_TEMPLATES:globalThis.GeaneDocumentsLib.defaultDocumentTemplates()};
const R=(questionId,answer,question='')=>({questionId,question,answer});
const kinds=(responses,today='2026-12-14')=>D.clinicalAlertsFromResponses(responses,today);

test('modelo geral v4 tem todas as perguntas de alerta',()=>{
 const template=D.DEFAULT_DOCUMENT_TEMPLATES.find(row=>row.id==='tpl-anamnesis-geral');
 assert.equal(template.version,4);
 const ids=template.questions.map(question=>question.id);
 for(const id of ['alergia-abelha','alergia-abelha-reacao','vacina','vacina-data','vacina-qual','alergia-anestesico','alergia-componente','doenca-neuromuscular','aminoglicosideo','anticoagulante','anticoagulante-qual','coagulacao','roacutan','roacutan-parou','pmma-silicone','pmma-onde','herpes-crises','herpes-crise-hoje','infeccao-area','dentario-recente','dentario-data','trombose','varizes','disfagia-tireoide','cancer-tratamento','autoimune-atividade','cirurgia-programada','gestante','amamentando','planeja-engravidar','finasterida','pele-bronzeada','diabetes-descompensado'])assert.ok(ids.includes(id),id);
 assert.equal(new Set(ids).size,ids.length);
});

test('contraindicações ⛔ derivam com severidade contra',()=>{
 const alerts=kinds([
  R('doenca-neuromuscular','Sim'),R('pmma-silicone','Sim'),R('pmma-onde','lábios'),
  R('trombose','Sim'),R('alergia-componente','ácido hialurônico'),
  R('finasterida','Sim'),R('planeja-engravidar','Sim'),
 ]);
 const contra=alerts.filter(alert=>alert.severity==='contra').map(alert=>alert.kind);
 assert.deepEqual(contra.sort(),['component-allergy','finasteride-pregnancy','neuromuscular','permanent-filler','thrombosis']);
 assert.match(alerts.find(alert=>alert.kind==='permanent-filler').label,/lábios/);
});

test('alertas ⚠ derivam das perguntas dedicadas',()=>{
 const alerts=kinds([
  R('alergia-abelha','Sim'),R('vacina','Sim'),R('vacina-data','2026-12-10'),
  R('gestante','Sim'),R('amamentando','Sim'),R('aminoglicosideo','Sim'),
  R('alergia-anestesico','Sim'),R('infeccao-area','Sim'),R('herpes-crises','Sim'),
  R('autoimune-atividade','Sim'),R('cancer-tratamento','Sim'),
  R('anticoagulante','Sim'),R('anticoagulante-qual','Xarelto'),R('coagulacao','Sim'),
  R('dentario-recente','Sim'),R('dentario-data','2026-12-12'),R('queloides','Sim'),
  R('roacutan','Sim'),R('diabetes-descompensado','Sim'),R('varizes','Sim'),
  R('disfagia-tireoide','Sim'),R('cirurgia-programada','Sim'),R('pele-bronzeada','Sim'),
 ]);
 const got=alerts.map(alert=>alert.kind);
 for(const kind of ['bee-allergy','recent-vaccine','pregnancy','breastfeeding','aminoglycoside','anesthetic-allergy','active-infection','herpes-history','autoimmune','immunosuppression','anticoagulant','coagulopathy','recent-dental','keloid','isotretinoin','diabetes','varicose','dysphagia-thyroid','planned-surgery','sunburn-melasma'])assert.ok(got.includes(kind),kind);
 assert.match(alerts.find(alert=>alert.kind==='recent-vaccine').label,/10\/12\/2026/);
 assert.match(alerts.find(alert=>alert.kind==='anticoagulant').label,/Xarelto/);
});

test('legado: multi de condições e texto livre também alertam, sem duplicar',()=>{
 const alerts=kinds([
  R('condicoes-saude',['Gravidez','Herpes','Alergia a anestésico','Uso de Roacutan (isotretinoína)','Uso de anticoagulante','Doença autoimune']),
  R('medicamentos-em-uso','Marevan 5mg; gentamicina'),
  R('alergias-medicamentos','lidocaína','Alergias a medicamentos — quais?'),
  R('doenca-atual-qual','miastenia gravis'),
 ]);
 const got=alerts.map(alert=>alert.kind);
 for(const kind of ['pregnancy','herpes-history','anesthetic-allergy','isotretinoin','anticoagulant','autoimmune','aminoglycoside','neuromuscular'])assert.ok(got.includes(kind),kind);
 assert.equal(got.length,new Set(got).size);
});

test('prazos: dentário e Roacutan vencidos não alertam mais',()=>{
 assert.equal(kinds([R('dentario-recente','Sim'),R('dentario-data','2026-11-01')]).length,0);
 assert.equal(kinds([R('roacutan','Sim'),R('roacutan-parou','2026-01-01')]).length,0);
 assert.ok(kinds([R('roacutan','Sim'),R('roacutan-parou','2026-11-01')]).some(alert=>alert.kind==='isotretinoin'));
});

test('respostas negativas não geram alerta',()=>{
 assert.deepEqual(kinds([R('gestante','Não'),R('trombose','Não'),R('alergia-abelha','Não')]),[]);
});

test('telas mostram ⛔/⚠ e sessão registra alerta temporário',async()=>{
 const rel=await readFile('public/relationship-ui.js','utf8');
 const docs=await readFile('public/patient-chart-documents-ui.js','utf8');
 const css=await readFile('public/estetikhub.css','utf8');
 for(const source of [rel,docs])assert.match(source,/alert\.severity==='contra'\?'⛔':'⚠'/);
 assert.match(css,/\.doc-clinical-alert-contra\{/);
 assert.match(rel,/Alerta temporário até/);
 assert.match(rel,/temp-infeccao/);
 assert.match(rel,/temp-vacina/);
 assert.match(rel,/temp-dentario/);
 assert.match(rel,/temp-medicamento/);
});
