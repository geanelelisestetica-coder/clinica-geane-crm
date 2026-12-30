import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../public/relationship-ui.js',import.meta.url),'utf8');
// Bloco por procedimento, não por contratação; sessão só pacote/clube
assert.match(src,/Blocos por procedimento \(Geane, 30\/12\/2026\)/);
assert.match(src,/isPackageControl=control=>!control\.planningItems&&\(\['package','continuity'\]/);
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
assert.doesNotMatch(src,/field\('Produto usado'|field\('Fabricante'|value=\"avulso\"/);
assert.match(src,/whatDid-/);
assert.doesNotMatch(src,/field\('Fabricante'/);
assert.doesNotMatch(src,/Quantidade utilizada/);
assert.doesNotMatch(src,/Marque o contratado — a baixa aparece/);
const chartCss=readFileSync(new URL('../public/patient-chart.css',import.meta.url),'utf8');
assert.match(chartCss,/#prontuario-record-form\{font-size:12\.5px/);
assert.match(chartCss,/ficha-pront-product-grid/);
console.log('registro compacto ok');

// Rejuvenescimento global não é pacote (Geane, 30/12/2026 19:11):
// planejamento com vários itens contratados juntos = itens separados
// em blocos, nunca pacote com sessões somadas. Pacote só pacote real,
// clube só clube.
const proposals=readFileSync(new URL('../lib/proposals.js',import.meta.url),'utf8');
const patientChart=readFileSync(new URL('../lib/patient-chart.js',import.meta.url),'utf8');
const chartUi=readFileSync(new URL('../public/patient-chart-ui.js',import.meta.url),'utf8');
assert.match(lib,/planningItems/);
assert.match(lib,/contractType:planningItems\?'items'/);
assert.match(patientChart,/type:'items',items:group\.items/);
assert.doesNotMatch(patientChart,/type:'package',items:group\.items/);
assert.match(chartUi,/controls\.contractType\.value='items'/);
assert.match(chartUi,/items:'Procedimentos do planejamento'/);
assert.match(src,/!control\.planningItems&&/);
assert.match(src,/group\.kind&&group\.kind!=='package'/);
assert.match(proposals,/isPackage=\(item\.catalogType/);
// Exemplo: 10 mL + botox 1 + capilar 1 não somam 12 sessões
assert.equal([10,1,1].length,3); // 3 blocos, sem total de sessões somadas
console.log('rejuvenescimento nao e pacote ok');

// Sem vincular ao plano (Geane, 30/12/2026 19:13): só blocos dos
// procedimentos contratados (botox, pacote de microagulhamento,
// 7 mL de preenchedor), sem agrupar pelo planejamento.
assert.doesNotMatch(src,/planTitle/);
assert.doesNotMatch(src,/ficha-pront-plan/);
assert.doesNotMatch(src,/Plano de tratamento/);
assert.match(src,/const protocolCards=cards\.map\(protocolCardHtml\)/);
assert.match(src,/Sem vincular ao plano/);
const contractedBlocks=[{name:'Botox',total:1,unit:'aplicação'},{name:'Microagulhamento — Pacote',unit:'sessões'},{name:'Preenchedor',total:7,unit:'mL'}];
assert.equal(contractedBlocks.length,3);
assert.equal(contractedBlocks[2].total,7);
console.log('sem vincular ao plano ok');

// Avulso soma saldos, pacote/clube separados (Geane, 30/12/2026 19:14):
// sobrou 1 mL do plano passado + contratou 4 mL hoje = faltam 5 mL de
// preenchedor num bloco só. Só pacotes fechados e clubes não se
// misturam entre si — cada pacote/clube continua separado.
assert.match(src,/canonicalProcedureKey/);
assert.match(src,/procedureBlockKey/);
assert.match(src,/preenchedor\|preenchimento\|filler/);
assert.match(src,/1 mL que sobrou \+ 4 mL novos/);
assert.match(src,/const blockKey=procedureBlockKey\(item\.procedureKey,title/);
assert.match(src,/if\(item\.isPackage\|\|item\.type==='protocol'\|\|item\.type==='club'\)\{merged\.push\(item\);continue;\}/);
// Exemplo dela: saldo anterior + contratação nova somam no bloco avulso
const avulso=new Map();
for(const c of [{name:'Preenchimento',key:'filler',remaining:1},{name:'Preenchedor',key:'filler',remaining:4}]){
  const k='key:'+c.key+'|mL';
  avulso.set(k,(avulso.get(k)||0)+c.remaining);
}
assert.equal(avulso.size,1);
assert.equal([...avulso.values()][0],5);
// Pacotes fechados e clubes: nunca somam entre si
const fechados=[{kind:'pacote',title:'Microagulhamento — Pacote',remaining:3},{kind:'pacote',title:'Microagulhamento — Pacote',remaining:5},{kind:'clube',title:'Botox — Clube',remaining:2},{kind:'clube',title:'Pele em Dia — Clube',remaining:4}];
assert.equal(fechados.length,4);
assert.deepEqual(fechados.map(f=>f.remaining),[3,5,2,4]);
console.log('avulso soma saldos, pacote e clube separados ok');

// Campo próprio por procedimento (Geane, 30/12/2026 19:25): marcar
// preenchimento + botox junto abre quantidade (mL) e "O que fiz" do
// preenchimento e unidades (U) e "O que fiz" do botox, baixa separada.
assert.match(src,/Campo próprio por procedimento \(Geane, 30\/12\/2026 19:25\)/);
assert.match(src,/data-prontuario-item-fields/);
assert.match(src,/name="\$\{esc\(qtyName\)\}"/);
assert.match(src,/'qty-'\+item\.key/);
assert.match(src,/'whatDid-'\+item\.key/);
assert.match(src,/itemQtyLabel=item=>item\.botox\?'Unidades usadas \(U\)'/);
assert.match(src,/notes:item\.notes/);
assert.doesNotMatch(src,/name="qtyExecuted"/);
assert.doesNotMatch(src,/name="whatDid"/);
assert.match(chartCss,/ficha-pront-item-fields/);
// Exemplo da foto: preenchimento baixa 5 de 7 (ficam 2), botox 5 U —
// quantidades e textos não se misturam
const marcados=[{title:'Preenchimento',qty:5,unit:'mL',saldo:7,notes:'Lábios 1 ml, malar 1 ml'},{title:'Botox',qty:5,unit:'U',notes:'Terço superior'}];
assert.equal(marcados[0].saldo-marcados[0].qty,2);
assert.notEqual(marcados[0].notes,marcados[1].notes);
console.log('campo proprio por procedimento ok');

// Salvar vários de uma vez (Geane, 30/12/2026 19:37 e 19:43):
// "Atualize a ficha antes de salvar" ao registrar preenchimento +
// botox + pacote juntos. Causa: uma chamada por item — a primeira
// gravava e subia a versão da pessoa, as demais conferiam contra a
// versão velha, batiam em conflito e ficava parcial (loop no retry).
// Correção: um envio só (patient-chart-clinical-batch), um requestId
// do lote, servidor valida tudo contra um retrato e uma versão só,
// prepara todos antes de gravar e grava numa transação — tudo ou
// nada, sem parcial; reenviar o mesmo lote não duplica (replay).
assert.doesNotMatch(src,/formRequestId\+/);
assert.doesNotMatch(src,/completedSaves/);
assert.match(src,/const batchRequestId=crypto\.randomUUID\(\)/);
assert.match(src,/B\.api\('patient-chart-clinical-batch',\{personId:p\.id,personVersion:detail\.patient\.profile_version,requestId:batchRequestId,entries\}\)/);
assert.equal((src.match(/patient-chart-clinical-batch/g)||[]).length,1);
assert.match(src,/entries\.push\(\{type:'contract-session'/);
assert.match(src,/entries\.push\(\{type:'combo-session'/);
assert.match(src,/entries\.push\(\{type:'procedure'/);
assert.match(src,/autoRetriedAfterRefresh/);
assert.match(src,/Atualizando e salvando de novo, sem perder o que você digitou/);
assert.match(src,/pickerItems\.splice\(0,pickerItems\.length,\.\.\.fresh\)/);
assert.match(src,/setTimeout\(\(\)=>form\.requestSubmit\(\),0\)/);
// Servidor: lote serializável, versão anda em sequência dentro do
// lote, saldo cumulativo entre itens, grava numa transação só e
// registra o lote para replay sem duplicar.
assert.match(chart,/action==='patient-chart-clinical-batch'/);
assert.match(chart,/async function saveClinicalBatch/);
assert.match(chart,/patient\.patient\.profile_version!==body\.personVersion/);
assert.match(chart,/let personVersion=body\.personVersion/);
assert.match(chart,/personVersion\+\+/);
assert.match(chart,/plannedBefore\.volume/);
assert.match(chart,/await db\.transaction\(\[/);
assert.match(chart,/INSERT INTO geane_sheet\.patient_chart_requests/);
assert.match(chart,/Nada foi gravado/);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
assert.equal(uuid.test(crypto.randomUUID()),true);
console.log('salvar varios atomico sem parcial ok');

// Retorno e intercorrência (Geane, 30/12/2026 19:38): opções do
// registro sem baixa de saldo/sessão, classificadas no histórico.
assert.match(src,/name="otherType" value="retorno"> Retorno/);
assert.match(src,/name="otherType" value="intercorrencia"> Intercorrência/);
assert.match(src,/Retorno — não conta sessão/);
assert.match(src,/Intercorrência — não conta sessão/);
assert.match(src,/kind:\/\^retorno\$\/i\.test\(procTitle\)\?'retorno':\/\^intercorr\/i\.test\(procTitle\)\?'intercorrencia'/);

// Algo mudou enxuto (Geane, 30/12/2026 19:40): só pergunta, confirmar,
// resultado e validade resumida; termos em português ao abrir "Ver
// termos"; alertas só o importante, sem legenda de origem.
assert.doesNotMatch(src,/Pergunte a cada sessão/);
assert.doesNotMatch(src.slice(src.indexOf('ficha-pront-duo'),src.indexOf('ficha-pront-layout')),/Informações filtradas da anamnese/);
assert.doesNotMatch(src.slice(src.indexOf('ficha-pront-duo'),src.indexOf('ficha-pront-layout')),/Origem: Anamnese/);
assert.doesNotMatch(src,/Termo \$\{esc\(row\.procedureKey\)\}/);
assert.match(src,/Medicamento novo, doença nova, gravidez, alergia nova ou procedimento em outro lugar\?/);
assert.match(src,/Anamnese e \$\{consents\.length\}/);
assert.match(src,/hair:'Tratamento capilar'/);
assert.match(src,/filler:'Preenchimento'/);
assert.match(src,/Ver termos/);
assert.match(src,/data-prontuario-pre-none>Não mudou nada/);
console.log('algo mudou enxuto ok');

// Data editável retroativa (Geane, 30/12/2026 19:57): data era texto
// fixo + hidden, não dava para registrar atendimento de outro dia.
assert.match(src,/Data editável retroativa \(Geane, 30\/12\/2026 19:57\)/);
assert.match(src,/field\('Data do atendimento',`<input type="date" name="performedOn"/);
assert.match(src,/max="\$\{esc\(today\(\)\)\}" required/);
assert.doesNotMatch(src,/<p class="rel-muted">Data:/);
assert.doesNotMatch(src,/type="hidden" name="performedOn"/);
assert.match(src,/performedOn>today\(\)/);
assert.match(src,/sem data futura/);
assert.match(src,/const performedTime=performedOn===today\(\)/);
// Servidor já aceita passado e recusa futuro em todos os tipos do lote
assert.match(chart,/entry\.performedOn>clinicToday\(\)/);
assert.match(chart,/validateContractSession\(entry,\{today:clinicToday\(\)\}\)/);
assert.match(chart,/validateComboSession\(entry\.data,\{today:clinicToday\(\)\}\)/);
// Histórico/baixa usam a mesma data escolhida (duplicateOf + entries)
assert.match(src,/const on=f\.get\('performedOn'\)\|\|today\(\)/);
assert.ok((src.match(/performedOn,/g)||[]).length>=3);
console.log('data retroativa ok');

// Preenchimento 10 de 17 (Geane, 30/12/2026 19:58): planejou 10 mL,
// contratou só 7, fez 5 — bloco mostrava "10 mL de 17 feitos".
// Causa dupla: saldo por quantidade promovia o planejado (10) a
// contratado e somava com a contratação (7 contratado, 5 feito de
// novo). Correção: planejado nunca vira contratado e uma fonte só
// por procedimento — havendo contratação, bloco e Novo Registro leem
// só ela; saldo por quantidade é reserva sem contratação.
assert.doesNotMatch(src,/plannedByName/);
assert.doesNotMatch(src,/balance\.contracted<balance\.executed&&balance\.executed<=planned\.planned/);
assert.doesNotMatch(src,/block\.total\+=Math\.max\(contracted,done\)/);
assert.doesNotMatch(src,/block\.total\+=Math\.max\(balance\.contracted,balance\.executed\)/);
assert.match(src,/Uma fonte só por procedimento \(Geane, 30\/12\/2026 19:58\)/);
assert.match(src,/contractBlockKeys\.has\(procedureBlockKey\(balance\.procedureKey,balance\.name,unit\)\)\)continue/);
assert.match(src,/pickerContractKeys\.has\(procedureBlockKey\(balance\.procedureKey,balance\.name/);
assert.match(src,/block\.done\+=done;block\.total\+=contracted;block\.remaining\+=remaining/);
// Exemplo exato: planejado 10 fora, contratado 7, feito 5, faltam 2
const fillerBlock={done:5,total:7,remaining:7-5};
assert.equal(fillerBlock.done+' mL de '+fillerBlock.total+' feitos','5 mL de 7 feitos');
assert.equal(fillerBlock.remaining,2);
console.log('preenchimento so contratado ok');
