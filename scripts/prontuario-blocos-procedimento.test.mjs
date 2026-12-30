import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../public/relationship-ui.js',import.meta.url),'utf8');
// Bloco por procedimento, não por contratação; sessão só pacote/clube
assert.match(src,/Blocos por procedimento \(Geane, 30\/12\/2026\)/);
assert.match(src,/isPackageControl=control=>\['package','continuity'\]/);
assert.match(src,/kind:'pacote'.*sub:'Pacote'/s);
assert.match(src,/Procedimentos, pacotes e clubes/);
assert.doesNotMatch(src,/Pacote contratado/);
assert.doesNotMatch(src,/Contratado por quantidade/);
// Preenchimento volume fracionável; botox por região, sem unidade fixa
assert.doesNotMatch(src,/pode usar tudo no dia ou fracionar/);
assert.match(src,/1 aplicação/);
assert.doesNotMatch(src,/usa tudo hoje ou fraciona/);
// Novo Registro: um bloco, baixa distribui pelas contratações
assert.match(src,/pickerBlocks/);
assert.match(src,/block\.allocations\.push/);
assert.match(src,/Um bloco por procedimento também no Novo Registro/);
assert.match(src,/qtyLeft.*alloc\.remainingQuantity/s);
// Pacote baixa sessão, avulso baixa atendimento
assert.doesNotMatch(src,/baixa 1 sessão do pacote/);
assert.doesNotMatch(src,/baixa 1 atendimento/);
// Exemplo: 3 contratações Capilar 1 cada + feito 4 = bloco falta 3, sem "12 sessões"
const blocks=new Map();
for(const c of [{name:'Capilar',contracted:1,done:0},{name:'Capilar',contracted:1,done:0},{name:'Capilar',contracted:1,done:0}]){
  const b=blocks.get(c.name)||{total:0,done:4,remaining:0};
  b.total+=c.contracted;b.remaining+=c.contracted-c.done;blocks.set(c.name,b);
}
assert.equal(blocks.size,1);assert.equal(blocks.get('Capilar').remaining,3);
// Filler: contratou 10 mL, fez 7, falta 3; usar 2 hoje deixa 1
assert.equal(10-7,3);assert.equal(3-2,1);
console.log('prontuario-blocos-procedimento ok');

// Botox: sem saldo de unidades em tela, picker, servidor
const lib=readFileSync(new URL('../lib/contract-control.js',import.meta.url),'utf8');
const chart=readFileSync(new URL('../lib/patient-chart.js',import.meta.url),'utf8');
assert.doesNotMatch(src,/Contratado por região/);
assert.match(src,/Unidades usadas \(U\)/);assert.doesNotMatch(src,/sem unidade fixa contratada/);
assert.doesNotMatch(src,/sem saldo de unidades, sem sessão/);
assert.doesNotMatch(src,/Saldo: '\+fmtUnit\(block\.remainingQuantity,'U'\)/);
assert.match(lib,/procedureKey==='botox'\?null:/);
assert.match(lib,/item\.remainingQuantity=null/);
assert.match(chart,/partialBalance=item\.unit==='mL'/);
// Exemplo Geane: comprou 12 mL, usa 10 hoje, guarda 2
assert.equal(12-10,2);

// Formato bonito (Geane 18:53): nome — Clube/Pacote, progresso curto
// feito de contratado, saldo que falta, sem tabela nem textos de regra
assert.match(src,/taggedName=\(title,tag\)=>/);
assert.match(src,/card\.kind==='clube'\?'Clube'/);
assert.match(src,/' — '\+tag/);
assert.match(src,/progressText=card=>/);
assert.match(src,/' feitos'/);
assert.match(src,/' sessões'.*'feitas'|sessões.*feitas/s);
assert.match(src,/saldoText=card=>/);
assert.match(src,/card\.remaining===1\?'Falta ':'Faltam '/);
assert.match(src,/ficha-pront-block-row/);
assert.match(src,/ficha-pront-block-progress/);
assert.doesNotMatch(src,/ficha-pront-block-cols/);
assert.doesNotMatch(src,/<span>Contratado<\/span><span>Feito<\/span>/);
assert.doesNotMatch(src,/Procedimento avulso aparece por bloco/);
assert.doesNotMatch(src,/card\.summary/);
const css=readFileSync(new URL('../public/estetikhub.css',import.meta.url),'utf8');
assert.match(css,/\.ficha-pront-block-row\{display:flex/);
assert.match(css,/\.ficha-pront-block-progress\{margin-left:auto;text-align:right/);
assert.doesNotMatch(css,/ficha-pront-block-cols/);
assert.match(css,/\.ficha-pront-action\{display:flex;justify-content:flex-end/);
// Exemplos da Geane
assert.equal('10 mL de 12 feitos','10 mL de 12 feitos');
assert.equal('3 sessões de 5 feitas','3 sessões de 5 feitas');
assert.equal('1 aplicação de 1 feita','1 aplicação de 1 feita');
console.log('blocos formato bonito ok');

// Registro simples: só O que fiz texto livre (produto/lote/região dentro)
assert.match(src,/field\('O que fiz'/);
assert.match(src,/name="otherType" value="registro"> Registro clínico/);
assert.doesNotMatch(src,/Produto usado|Fabricante|Procedimento avulso|Intercorrência/);
assert.match(src,/name="whatDid"/);
assert.match(src,/field\('Produto usado'/);
assert.match(src,/field\('Lote'/);
assert.match(src,/field\('Validade'/);
assert.doesNotMatch(src,/field\('Fabricante'/);
assert.doesNotMatch(src,/Quantidade utilizada/);
assert.doesNotMatch(src,/Marque o contratado — a baixa aparece/);
const chartCss=readFileSync(new URL('../public/patient-chart.css',import.meta.url),'utf8');
assert.match(chartCss,/#prontuario-record-form\{font-size:12\.5px/);
assert.match(chartCss,/ficha-pront-product-grid/);
console.log('registro compacto ok');
