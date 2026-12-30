import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const chart=fs.readFileSync(new URL('../public/patient-chart-ui.js',import.meta.url),'utf8');
const proposal=fs.readFileSync(new URL('../public/proposal-ui.js',import.meta.url),'utf8');
test('sem totais mL/unidades/sessões/aplicações',()=>{assert.equal(chart.includes('Total ·'),false);assert.match(chart,/Registrar no atendimento/);assert.match(chart,/sessões definidas/);});
test('apresentar abre documento e PDF abre janela',()=>{assert.match(chart,/submitMode==='presented'&&savedId\?\{mode:'customize'/);assert.match(chart,/window\.open\('','_blank'\)/);assert.match(chart,/Imprimir \/ salvar PDF/);});
test('escolher não abre tudo fora',()=>{assert.match(proposal,/selectedIds:quotes\.filter/);assert.match(proposal,/isClub\(item\)\?'':'checked'/);});
test('quantidade não trava no planejado',()=>{assert.equal(chart.includes('ultrapassa o planejado'),false);});
