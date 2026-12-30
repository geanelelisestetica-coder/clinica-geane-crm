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
 assert.match(chart,/Orçamentos deste planejamento/);
 assert.match(chart,/data-chart-print-proposal=/);
 assert.match(chart,/Plano individual, pensado só para você/);
 assert.match(chart,/Geane Lelis Estética Avançada/);
});
test('correção validação: guia direta, modelo 5 estilizado, nome completo, botão sem corte',()=>{
 const negotiate=chart.slice(chart.indexOf('function bindNegotiateForm'),chart.indexOf('function bindCustomizeForm'));
 // guia abre no Negociar, no clique, antes do primeiro await do salvamento
 assert.ok(negotiate.includes("pdfWin=window.open('','_blank')"));
 assert.ok(negotiate.indexOf("pdfWin=window.open")<negotiate.indexOf('await savePlanningView'));
 assert.ok(negotiate.includes('printProposalDocument(savedId,pdfWin)'));
 // nome completo, nunca só primeiro nome
 assert.ok(chart.includes('Elaborado especialmente para ${esc(fullName)}'));
 assert.equal(chart.includes('Elaborado especialmente para ${esc(firstName)}'),false);
 // documento estilizado modelo 5 na guia/PDF (histórico usa a mesma função)
 // CSP style-src/script-src 'self' bloqueia <style>/onclick inline na guia
 // nova: visual mora no CSS externo, carregado por <link>.
 for(const token of ['Você economiza','planning-doc-saving','planning-doc-total'])assert.ok(chart.includes(token),token);
 const printDoc=chart.slice(chart.indexOf('function printProposalDocument'),chart.indexOf('function planningReviewView'));
 assert.ok(printDoc.includes('<link rel="stylesheet" href="/patient-chart.css">'));
 assert.equal(printDoc.includes('<style>'),false);
 assert.equal(printDoc.includes('onclick='),false);
 assert.ok(printDoc.includes("getElementById('planning-doc-print')"));
 assert.equal(negotiate.includes('<style>'),false);
 assert.ok(chart.includes("data-chart-print-proposal="));
 // barra de baixo quebra de linha, sem corte na direita
 assert.ok(chart.includes('chart-row-actions planning-actions'));
 const css=fs.readFileSync(new URL('../public/patient-chart.css',import.meta.url),'utf8');
 assert.match(css,/\.chart-row-actions\.planning-actions\{[^}]*flex-wrap:wrap/);
 assert.match(css,/\.chart-row-actions\.planning-actions>\.btn\{[^}]*min-width:0/);
 for(const token of ['@font-face','montserrat.woff2','print-color-adjust:exact','body.planning-doc-page','background:#F7F0E6','.planning-doc-toolbar','.planning-doc-wait','.planning-doc-total','.planning-doc-saving'])assert.ok(css.includes(token),token);
});
test('paciente não vê porcentagem de desconto no PDF nem no WhatsApp',()=>{
 const doc=chart.slice(chart.indexOf('function proposalDocumentHTML'),chart.indexOf('function planningCustomizeView'));
 const whats=chart.slice(chart.indexOf('function proposalWhatsAppText'),chart.indexOf('function sendProposalWhatsApp'));
 for(const part of [doc,whats]){assert.equal(part.includes('pct'),false);assert.equal(/Desconto[^<']*%/.test(part),false);}
 assert.ok(doc.includes('<span>Desconto</span>'));
 assert.ok(doc.includes('Total cheio')&&doc.includes('Total com desconto'));
 assert.ok(whats.includes("'Desconto: − '"));
 // interno da Geane continua podendo usar porcentagem
 assert.ok(chart.includes("['percent','Percentual (%)']"));
});
