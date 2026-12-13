import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { readFile } from 'node:fs/promises';

// Busca de paciente no Novo atendimento (pedido da Geane, 13/12/2026):
// campo único, sugestões filtradas só conforme digita (nunca a lista
// inteira ao clicar), nova paciente sem sair da Agenda e a janela nunca
// fecha sozinha durante digitação/seleção. Dados 100% fictícios.

const patients = [
  { id: 'p-maria-eduarda', name: 'Maria Eduarda Fictícia', phone: '31911112222', contracts: [], club_memberships: [], quotes: [] },
  { id: 'p-maria-clara', name: 'Maria Clara Exemplo', phone: '31933334444', contracts: [], club_memberships: [], quotes: [] },
  { id: 'p-joana', name: 'Joana Sintética', phone: '31955556666', contracts: [], club_memberships: [], quotes: [] },
  ...Array.from({ length: 30 }, (_, i) => ({ id: `p-extra-${i}`, name: `Paciente Fictícia ${String(i).padStart(2, '0')}`, phone: '', contracts: [], club_memberships: [], quotes: [] })),
];

async function setup() {
  const dom = new JSDOM(`<!doctype html><body>
    <button id="alerts-bell"></button>
    <h1 id="page-title"></h1><span id="breadcrumb"></span><p id="page-subtitle"></p>
    <main class="main"><section id="records-section"></section></main>
  </body>`, { url: 'https://previa.local/', pretendToBeVisual: true });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.localStorage = dom.window.localStorage;
  globalThis.CustomEvent = dom.window.CustomEvent;
  globalThis.FormData = dom.window.FormData;
  if (!globalThis.GeaneAgendaGrade) await import('../public/agenda-grade-lib.js');
  const calls = [];
  const toasts = [];
  const clinical = {
    patients,
    procedure_catalog: [{ label: 'Preenchimento' }, { label: 'Botox' }],
    agenda: [], waitlist: [], tasks: [],
  };
  const B = {
    esc: v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    icon: () => '',
    state: () => ({}),
    session: () => ({ user: { username: 'previa' } }),
    canWrite: () => true,
    toast: msg => toasts.push(msg),
    navigate: () => {},
    api: async (action, body) => {
      calls.push({ action, body });
      if (action === 'relationship-state') return structuredClone(clinical);
      if (action === 'create') return { person_id: 'p-nova-criada', id: 'p-nova-criada' };
      return { ok: true };
    },
  };
  const js = await readFile(new URL('../public/dashboard-ui.js', import.meta.url), 'utf8');
  dom.window.eval(js);
  const ui = (dom.window.GeaneDashboardUI || globalThis.GeaneDashboardUI).install(B);
  ui.render('agenda');
  await new Promise(r => setTimeout(r, 30));
  ui.render('agenda');
  const doc = dom.window.document;
  const click = el => el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  click(doc.querySelector('[data-agenda-new]'));
  click(doc.querySelector('[data-agenda-new-kind="appointment"]'));
  const search = doc.querySelector('#grade-form-patient-search');
  assert.ok(search, 'campo de busca de paciente existe');
  const type = value => {
    search.value = value;
    search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  };
  const list = () => doc.querySelector('#grade-form-patient-list');
  const modalOpen = () => Boolean(doc.querySelector('#grade-event-form')) && !doc.querySelector('#grade-slot-modal').classList.contains('hidden');
  return { dom, doc, calls, toasts, search, type, list, modalOpen, click };
}

test('clicar no campo não abre lista nenhuma; digitar mostra só sugestões filtradas', async () => {
  const { dom, doc, search, type, list, modalOpen } = await setup();
  assert.equal(doc.querySelector('#grade-form-patient').value, '', 'nenhuma paciente pré-selecionada');
  search.dispatchEvent(new dom.window.Event('focus', { bubbles: true }));
  assert.equal(list().hidden, true, 'foco não abre a lista gigante');
  type('maria');
  assert.equal(list().hidden, false);
  const items = [...list().querySelectorAll('[data-patient-option]')];
  assert.equal(items.length, 3, '2 Marias + opção de nova paciente');
  assert.match(items[0].textContent, /Maria Clara Exemplo/);
  assert.match(items[0].textContent, /31933334444/, 'telefone na sugestão');
  assert.match(items[2].textContent, /Nova paciente: maria/);
  assert.equal(modalOpen(), true);
  type('paciente fictícia');
  assert.ok(list().querySelectorAll('[data-patient-option]').length <= 9, 'lista curta, nunca a base inteira');
  type('');
  assert.equal(list().hidden, true, 'apagar o texto esconde as sugestões');
  assert.equal(modalOpen(), true, 'janela continua aberta');
});

test('selecionar sugestão preenche a paciente e não fecha a janela', async () => {
  const { dom, doc, search, type, list, modalOpen } = await setup();
  type('eduarda');
  const item = list().querySelector('[data-patient-option="0"]');
  assert.match(item.textContent, /Maria Eduarda Fictícia/);
  item.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  assert.equal(search.value, 'Maria Eduarda Fictícia');
  assert.equal(doc.querySelector('#grade-form-patient').value, 'p-maria-eduarda');
  assert.equal(list().hidden, true);
  assert.equal(modalOpen(), true);
  // Clicar fora da lista (em outro campo) também não fecha nem apaga.
  type('maria');
  doc.querySelector('[name="title"]').dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  assert.equal(list().hidden, true);
  assert.equal(modalOpen(), true);
  assert.equal(search.value, 'maria', 'preenchimento preservado');
});

test('teclado: setas + Enter selecionam; Esc fecha só a lista', async () => {
  const { dom, doc, search, type, list, modalOpen } = await setup();
  type('maria');
  search.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
  search.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  assert.equal(doc.querySelector('#grade-form-patient').value, 'p-maria-eduarda');
  assert.equal(modalOpen(), true);
  type('joana');
  assert.equal(list().hidden, false);
  search.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.equal(list().hidden, true, 'Esc fecha só as sugestões');
  assert.equal(modalOpen(), true, 'formulário continua aberto');
});

test('nome inexistente oferece nova paciente e salva criando ao salvar', async () => {
  const { dom, doc, calls, search, type, list, modalOpen } = await setup();
  type('Zuleica Inventada');
  const items = [...list().querySelectorAll('[data-patient-option]')];
  assert.equal(items.length, 1);
  assert.match(items[0].textContent, /Nova paciente: Zuleica Inventada/);
  items[0].dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  assert.equal(doc.querySelector('#grade-form-new-patient').value, '1');
  assert.equal(doc.querySelector('#grade-form-new-name').value, 'Zuleica Inventada');
  assert.equal(doc.querySelector('#grade-form-new-fields').hidden, false, 'telefone opcional aparece');
  assert.equal(modalOpen(), true);
  doc.querySelector('[name="newPhone"]').value = '31977778888';
  const form = doc.querySelector('#grade-event-form');
  form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise(r => setTimeout(r, 30));
  const create = calls.find(c => c.action === 'create');
  assert.ok(create, 'cria a paciente ao salvar');
  assert.equal(create.body.cells[1], 'Zuleica Inventada');
  assert.equal(create.body.cells[2], '31977778888');
  const save = calls.find(c => c.action === 'agenda-appointment-save');
  assert.ok(save, 'salva o atendimento');
  assert.equal(save.body.personId, 'p-nova-criada');
});

test('salvar sem escolher paciente avisa e mantém a janela aberta', async () => {
  const { dom, doc, calls, toasts, type, modalOpen } = await setup();
  type('maria');
  const form = doc.querySelector('#grade-event-form');
  form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise(r => setTimeout(r, 30));
  assert.equal(calls.some(c => c.action === 'agenda-appointment-save'), false, 'não salva sem paciente');
  assert.ok(toasts.some(t => /Escolha a paciente/.test(t)));
  assert.equal(modalOpen(), true, 'janela não some');
});
