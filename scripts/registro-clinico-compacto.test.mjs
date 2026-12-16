import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const js=readFileSync(new URL('../public/relationship-ui.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/estetikhub.css',import.meta.url),'utf8');
const chartCss=readFileSync(new URL('../public/patient-chart.css',import.meta.url),'utf8');
assert.match(js,/rel-editor-sheet/);
// Opção B: uma folha só (sem etapa separada de seleção)
assert.equal((js.match(/compact:'sheet'/g)||[]).length,1);
assert.match(js,/tela única compacta/);
assert.match(js,/O que foi feito hoje\?/);
assert.match(js,/Salvar registro clínico/);
// Baixa do contratado visível antes de salvar, unidade clara
assert.match(js,/data-prontuario-deduction/);
assert.match(js,/baixa 1 sessão/);
assert.match(js,/Quantidade não vira sessão/);
assert.match(js,/volume, não sessões/);
assert.match(js,/unidades, não sessões/);
// Anti-duplicidade: aviso mesmo dia/título + confirmação + requestId estável
assert.match(js,/data-prontuario-duplicate/);
assert.match(js,/Salvar outro registro mesmo assim/);
assert.match(js,/formRequestId\+':'\+item\.key/);
// Detalhes secundários recolhidos
assert.match(js,/ficha-pront-more/);
assert.match(chartCss,/\.ficha-pront-deduction\{/);
assert.match(css,/rel-editor-sheet\[open\]\{width:min\(920px/);
assert.match(css,/rel-editor-sheet \.rel-form-actions\{position:sticky/);
console.log('registro-clinico-compacto ok');
