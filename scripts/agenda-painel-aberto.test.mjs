import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { readFile } from 'node:fs/promises';

// Painel de ações do agendamento (bug relatado pela Geane em
// 13/12/2026 às 23:40): a telinha fechava sozinha, do nada. A
// sincronização em segundo plano (60 s, volta à aba, outra janela)
// repinta a Agenda e o innerHTML novo trazia o modal vazio/escondido.
// O painel só pode fechar em Fechar, Esc ou ao concluir uma ação.
// Dados 100% fictícios.

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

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
  const clinical = {
    today,
    patients: [{ id: 'p-sabrina', name: 'Sabrina Fictícia', phone: '31911112222', contracts: [], club_memberships: [], quotes: [] }],
    procedure_catalog: [{ label: 'Botox' }],
    agenda: [{ id: 'a1', personId: 'p-sabrina', patient: 'Sabrina Fictícia', title: 'Botox', kind: 'appointment', status: 'scheduled', on: today, time: '14:00', durationMinutes: 60, procedures: ['Botox'] }],
    waitlist: [], tasks: [],
  };
  const B = {
    esc: v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
    icon: () => '',
    state: () => ({}),
    session: () => ({ user: { username: 'previa' } }),
    canWrite: () => true,
    toast: () => {},
    navigate: () => {},
    api: async (action, body) => {
      calls.push({ action, body });
      if (action === 'relationship-state') return structuredClone(clinical);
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
  const modal = () => doc.querySelector('#grade-slot-modal');
  const panelOpen = () => Boolean(modal()) && !modal().classList.contains('hidden') && /Sabrina Fictícia/.test(modal().textContent);
  const openPanel = () => { click(doc.querySelector('[data-grade-slot="a1"]')); assert.equal(panelOpen(), true, 'painel abre ao clicar no agendamento'); };
  const sync = async () => { ui.refresh(); await new Promise(r => setTimeout(r, 30)); };
  return { dom, doc, ui, calls, click, modal, panelOpen, openPanel, sync };
}

test('sincronização em segundo plano não fecha o painel de ações', async () => {
  const { doc, ui, panelOpen, openPanel, sync } = await setup();
  openPanel();
  assert.match(doc.querySelector('#grade-slot-modal').textContent, /Confirmar presença/);
  await sync();
  assert.equal(panelOpen(), true, 'painel sobrevive à sincronização');
  assert.equal(doc.body.classList.contains('grade-modal-open'), true);
  ui.render('agenda');
  assert.equal(panelOpen(), true, 'painel sobrevive a re-render da tela');
  await sync();
  assert.equal(panelOpen(), true, 'e a outra sincronização também');
});

test('clicar fora não fecha; Fechar e Esc fecham', async () => {
  const { dom, doc, click, modal, panelOpen, openPanel } = await setup();
  openPanel();
  click(modal().querySelector('.grade-modal-backdrop'));
  assert.equal(panelOpen(), true, 'clique fora não fecha o painel');
  click([...modal().querySelectorAll('button')].find(b => b.textContent.trim() === 'Fechar'));
  assert.equal(panelOpen(), false, 'Fechar fecha');
  assert.equal(doc.body.classList.contains('grade-modal-open'), false);
  openPanel();
  doc.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.equal(panelOpen(), false, 'Esc fecha');
});

test('concluir uma ação fecha o painel', async () => {
  const { doc, calls, click, modal, panelOpen, openPanel } = await setup();
  openPanel();
  click(modal().querySelector('[data-agenda-action="confirm"]'));
  await new Promise(r => setTimeout(r, 30));
  assert.ok(calls.some(c => c.action === 'agenda-event-status' && c.body.status === 'confirmed'));
  assert.equal(panelOpen(), false, 'ação concluída fecha');
});

test('formulário aberto no modal também sobrevive à sincronização, com o digitado', async () => {
  const { doc, click, modal, openPanel, sync } = await setup();
  openPanel();
  click(modal().querySelector('[data-agenda-action="edit"]'));
  const title = doc.querySelector('#grade-event-form [name="title"]');
  assert.ok(title, 'formulário de edição abre');
  title.value = 'Botox editado fictício';
  await sync();
  const after = doc.querySelector('#grade-event-form [name="title"]');
  assert.ok(after, 'formulário continua aberto após sincronizar');
  assert.equal(after.value, 'Botox editado fictício', 'texto digitado preservado');
  assert.equal(modal().classList.contains('hidden'), false);
});
