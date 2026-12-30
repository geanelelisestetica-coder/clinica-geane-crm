import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const chart=fs.readFileSync(new URL('../public/patient-chart-ui.js',import.meta.url),'utf8');
const css=fs.readFileSync(new URL('../public/patient-chart.css',import.meta.url),'utf8');
test('planejamento mostra planejado contratado falta com quantidade interna',()=>{
 assert.match(chart,/plan-partial-table/);
 assert.match(chart,/<th>Planejado<\/th><th>Já contratado<\/th><th>Falta contratar<\/th>/);
 assert.match(chart,/qty\(row\.planned,row\.unit\)/);
 assert.match(chart,/qty\(row\.contracted,row\.unit\)/);
 assert.match(chart,/qty\(row\.toContract,row\.unit\)/);
 assert.match(chart,/Nada, fechou tudo/);
});
test('data do planejamento e total falta orçamento em aberto',()=>{
 assert.match(chart,/Planejamento de \$\{plan\.created_at/);
 assert.match(chart,/Falta contratar · orçamento em aberto/);
 assert.match(chart,/totalRemaining/);
});
test('vender o que falta abre negociar só restante preenchido',()=>{
 assert.match(chart,/Vender o que falta/);
 assert.match(chart,/data-remaining="1"/);
 assert.match(chart,/remainingOnly:dataset\.remaining==='1'/);
 assert.match(chart,/quantity:row\?row\.toContract:0/);
 assert.match(chart,/só o que falta contratar deste planejamento, já preenchido/);
});
test('paciente continua sem mL no documento',()=>{
 assert.match(chart,/Sessões, unidades, aplicações e mL não aparecem/);
 assert.match(css,/\.plan-partial-table/);
});
