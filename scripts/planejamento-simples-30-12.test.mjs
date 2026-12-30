import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {validateProcedurePlanning} from '../lib/patient-chart-planning.js';
const chart=fs.readFileSync(new URL('../public/patient-chart-ui.js',import.meta.url),'utf8');
test('sem barra de cima, só barra de baixo',()=>{
 assert.match(chart,/const planningNav=active=>'';/);
 for(const label of ['Novo planejamento','Editar planejamento','Negociar proposta','Consultar histórico','Consultar propostas salvas'])assert.ok(chart.includes(label),label);
 assert.equal(chart.includes("['landing','Planejamento Clínico']"),false);
 assert.equal(chart.includes("['history','Histórico de Planejamentos']"),false);
 assert.equal(chart.includes("['proposals','Propostas e Negociações']"),false);
});
test('nomes simples no fluxo',()=>{
 for(const bad of ['Contratações vinculadas','contratação vinculada','Carteira de créditos','Gerenciar contratação','Personalizar proposta','Agrupamento','Movimentações da contratação'])assert.equal(chart.includes(bad),false,bad);
 assert.ok(chart.includes("section('Já contratado'"));
 assert.ok(chart.includes('Créditos da paciente'));
});
test('editar planejamento registra no histórico',()=>{
 assert.match(chart,/data\.editHistory=\[/);
 assert.match(chart,/planEditSummary\(row\.data,data\)/);
 assert.match(chart,/Edições registradas/);
 const out=validateProcedurePlanning({mode:'procedure-plan',title:'Plano',status:'planned',items:[{id:'11111111-1111-4111-8111-111111111111',name:'Botox',procedureKey:'botox',region:'Terço superior',unit:'aplicações',quantity:1,unitPrice:990}],editHistory:[{editedOn:'2026-12-30',summary:'entrou: Botox'}]});
 assert.deepEqual(out.editHistory,[{editedOn:'2026-12-30',summary:'entrou: Botox'}]);
 assert.throws(()=>validateProcedurePlanning({mode:'procedure-plan',title:'Plano',status:'planned',items:[{id:'11111111-1111-4111-8111-111111111111',name:'Botox',procedureKey:'botox',region:'Terço superior',unit:'aplicações',quantity:1,unitPrice:990}],editHistory:[{editedOn:'30/12/2026'}]}),/registro de edições/);
});
test('apresentar gera PDF em nova guia e histórico baixa PDF',()=>{
 assert.match(chart,/pdfWin=window\.open\('','_blank'\)/);
 assert.match(chart,/printProposalDocument\(savedId,pdfWin\)/);
 assert.match(chart,/Baixar PDF · '/);
 assert.match(chart,/data-chart-print-proposal=/);
 assert.match(chart,/Plano individual, pensado só para você/);
 assert.match(chart,/Geane Lelis Estética Avançada/);
});
