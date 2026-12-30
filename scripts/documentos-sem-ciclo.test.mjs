import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const ui=readFileSync(new URL('../public/patient-chart-documents-ui.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/patient-chart.css',import.meta.url),'utf8');

test('ciclo de documentos repetitivo sumiu, fica só o de cima',()=>{
 assert.doesNotMatch(ui,/Ciclo de documentos/);
 assert.doesNotMatch(ui,/cycleEasySection|cycleStep|doc-cycle-step|doc-cycle-list/);
 assert.doesNotMatch(css,/doc-cycle-step|doc-cycle-list|doc-cycle-num/);
 const overview=ui.slice(ui.indexOf('function overviewView()'),ui.indexOf('function anamnesisView()'));
 assert.match(overview,/Falta gerar/);
 assert.match(overview,/Falta assinar/);
 assert.match(overview,/signedDocumentsSection\(\)/);
 // botões por tipo continuam
 assert.match(ui,/\['overview','Visão geral'\],\['anamnesis','Anamnese'\],\['contracts','Autorização de imagem e contratos'\],\['terms','Termos'\],\['post','Recomendações pós-procedimento'\],\['templates','Modelos'\]/);
});

test('sem perder Reenviar, Assinar aqui, Ver PDF, gerar e conferir',()=>{
 const overview=ui.slice(ui.indexOf('function overviewView()'),ui.indexOf('function anamnesisView()'));
 // ações que só moravam no ciclo foram para o topo da visão geral
 assert.match(overview,/Gerar documentos da contratação/);
 assert.match(overview,/data-doc-cycle-generate/);
 assert.match(overview,/Conferir documentos/);
 assert.match(overview,/data-doc-cycle-confer/);
 assert.match(overview,/Enviar para assinar no WhatsApp/);
 assert.match(overview,/data-doc-cycle-send-wa/);
 // linha do Falta assinar: Reenviar + Assinar aqui + Abrir
 assert.match(ui,/Reenviar no WhatsApp/);
 assert.match(ui,/Assinar aqui/);
 assert.match(overview,/docLineActions\(row\)/);
 // assinados com Ver PDF
 assert.match(ui,/Ver PDF/); assert.match(ui,/data-doc-pdf/);
 // enviar anamnese mora na aba Anamnese
 const anamnesis=ui.slice(ui.indexOf('function anamnesisView()'),ui.indexOf('function templatesView()'));
 assert.match(anamnesis,/Enviar anamnese no WhatsApp/);
 assert.match(anamnesis,/Reenviar no WhatsApp/);
 assert.match(anamnesis,/Assinar anamnese/);
});
