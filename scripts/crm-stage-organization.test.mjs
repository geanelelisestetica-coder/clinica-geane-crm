import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CRM_STAGES} from '../lib/crm-stages.js';

const css = readFileSync(new URL('../public/relationship.css', import.meta.url), 'utf8');

test('cada fase do CRM tem cor própria (sem dica de ação na coluna)', () => {
  assert.equal(CRM_STAGES.length, 8);
  assert.equal(new Set(CRM_STAGES.map(stage => stage.id)).size, 8);
  for (const stage of CRM_STAGES) {
    assert.equal(typeof stage.label, 'string');
    assert.ok(stage.label.length > 0);
    // Limpeza das observações (dez/2026): as dicas de ação das colunas
    // do kanban foram removidas a pedido da Geane; fica só a cor.
    assert.equal(stage.action, undefined, `fase ${stage.id} ainda tem dica de ação`);
    // Selo da fase e ponto da coluna do quadro usam a cor própria da fase.
    assert.ok(css.includes(`.rel-crm-stage.rel-stage-${stage.id}{`),
      `selo sem cor própria para a fase ${stage.id}`);
    assert.ok(css.includes(`.rel-crm-board .rel-stage-${stage.id}{--stage-dot:`),
      `ponto da coluna sem cor própria para a fase ${stage.id}`);
  }
});

test('botão de WhatsApp mantém o verde de marca', () => {
  const chart = readFileSync(new URL('../public/patient-chart.css', import.meta.url), 'utf8');
  assert.ok(chart.includes('.chart-whatsapp{color:#fff;background:#075e54;border-color:#075e54}'));
  assert.ok(css.includes('.rel-board-action[data-rel-message]{background:#075e54;border-color:#075e54;color:#fff}'));
  assert.ok(css.includes('#rel-open-whatsapp{background:#075e54;border-color:#075e54;color:#fff}'));
});

test('menu Planos de Recorrência abre a área de planos de recorrência em vez de voltar para o Meu dia', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.ok(app.includes("'relationship-clubs'"), 'rota de clubes fora da lista de telas do app');
  const ui = readFileSync(new URL('../public/relationship-ui.js', import.meta.url), 'utf8');
  assert.ok(ui.includes('[WEEK,PATIENTS,BOARD,BIRTHDAYS,RULES,CLUBS].includes(view)'), 'render do relacionamento não aceita a tela de clubes');
});

test('filtro paciente x lead cabe sem cortar o texto', () => {
  // A versão anterior deste teste só conferia o texto da regra no
  // arquivo e passou com o defeito presente: .rel-filters
  // select{min-width:150px} perde em especificidade para a regra de
  // routine.css que fixa min-width:0. Aqui conferimos o vencedor
  // efetivo da cascata entre os dois arquivos (routine.css carrega
  // antes; relationship.css é carregado sob demanda, depois).
  const routine = readFileSync(new URL('../public/routine.css', import.meta.url), 'utf8');
  const stripComments = text => text.replace(/\/\*[\s\S]*?\*\//g, '');
  // Especificidade (ids, classes/atributos/pseudo-classes, elementos).
  // :is()/:has()/:not() valem a maior especificidade dos argumentos.
  const specificityOf = selector => {
    let ids = 0, classes = 0, elements = 0;
    const functional = /:(is|has|not)\(([^()]*)\)/g;
    let match;
    while ((match = functional.exec(selector)) !== null) {
      const best = match[2].split(',').map(part => specificityOf(part.trim())).sort((a, b) => (b[0] - a[0]) || (b[1] - a[1]) || (b[2] - a[2]))[0] || [0, 0, 0];
      ids += best[0]; classes += best[1]; elements += best[2];
    }
    const rest = selector.replace(/:(is|has|not)\([^()]*\)/g, '');
    ids += (rest.match(/#[\w-]+/g) || []).length;
    classes += (rest.match(/\.[\w-]+/g) || []).length;
    classes += (rest.match(/\[[^\]]+\]/g) || []).length;
    classes += (rest.match(/:(?!:)[\w-]+/g) || []).length;
    elements += (rest.match(/(^|[\s>+~])([a-zA-Z][\w-]*)/g) || []).length;
    return [ids, classes, elements];
  };
  const compare = (a, b) => (a[0] - b[0]) || (a[1] - b[1]) || (a[2] - b[2]);
  // Regras que atingem o select #rel-patient-type: o seletor precisa
  // mirar um select (o :has() do rótulo não conta — é o pai, não o
  // select) e alcançar os filtros ou o contexto denso.
  const rules = [];
  for (const [order, sheet] of [[0, routine], [1, css]]) {
    for (const match of stripComments(sheet).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = match[1].trim();
      if (selector.startsWith('@')) continue;
      const minWidth = match[2].match(/min-width:\s*(\d+)px/)?.[1];
      if (minWidth === undefined) continue;
      const target = selector.replace(/:has\([^()]*\)/g, '');
      if (!/(^|[\s>+~:(,])select(?=[\s>+~),:{]|$)/.test(target)) continue;
      if (!selector.includes('.rel-filters') && !selector.includes('dense-workspace')) continue;
      rules.push({selector, minWidth: Number(minWidth), spec: specificityOf(selector), order});
    }
  }
  assert.ok(rules.length > 0, 'nenhuma regra de largura mínima encontrada para o select do filtro');
  const winner = rules.sort((a, b) => compare(a.spec, b.spec) || (a.order - b.order)).at(-1);
  assert.ok(winner.minWidth >= 170, `largura mínima efetiva do filtro é ${winner.minWidth}px (regra vencedora: ${winner.selector}) — "Pacientes e leads" precisa de pelo menos 170px`);
  // O rótulo do filtro também precisa de largura para o select caber.
  const labelRule = css.match(/body\.dense-workspace \.rel-filters>label:has\(#rel-patient-type\)\{[^}]*\}/)?.[0];
  assert.ok(labelRule, 'regra do rótulo do filtro não encontrada');
  const labelWidth = Math.max(Number(labelRule.match(/flex:[^;]*?(\d+)px/)?.[1] || 0), Number(labelRule.match(/min-width:(\d+)px/)?.[1] || 0));
  assert.ok(labelWidth >= 170, `rótulo do filtro com ${labelWidth}px — "Pacientes e leads" precisa de pelo menos 170px`);
});

test('nome do paciente no quadro cabe em até duas linhas', () => {
  const rule = css.match(/body\.dense-workspace \.rel-board-card \.rel-name\{[^}]*\}/)?.[0];
  assert.ok(rule, 'regra do nome no cartão do quadro não encontrada');
  assert.ok(!rule.includes('white-space:nowrap'), 'nome em uma linha só corta nomes longos');
  assert.ok(!rule.includes('text-overflow:ellipsis'), 'nome não pode terminar em reticências');
  assert.ok(rule.includes('-webkit-line-clamp:2'), 'nome deve caber em até duas linhas');
  assert.ok(rule.includes('overflow-wrap:anywhere'), 'nome longo não pode estourar o cartão');
  // O cartão herda de .rel-patient-card um grid de 3 colunas (1fr 1.1fr auto).
  // Sem uma única coluna aqui, o cabeçalho fica espremido e o nome quebra
  // letra por letra na vertical — a correção de duas linhas não se aplica.
  const card = css.match(/body\.dense-workspace \.rel-crm-column \.rel-board-card\{[^}]*\}/)?.[0];
  assert.ok(card, 'regra do cartão do quadro não encontrada');
  assert.ok(card.includes('grid-template-columns:minmax(0,1fr)'), 'cartão do quadro precisa de uma única coluna para o nome ter largura');
  // Altura do cartão comporta nome em duas linhas + contexto + rodapé.
  const height = Number(css.match(/--board-card-height:calc\((\d+) \* var\(--board-unit\)\)/)?.[1]);
  assert.ok(height >= 155, `altura do cartão do quadro insuficiente para o nome em duas linhas: ${height}`);
});
