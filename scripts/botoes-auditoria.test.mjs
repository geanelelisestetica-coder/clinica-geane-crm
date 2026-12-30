import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { readFile } from 'node:fs/promises';

// Auditoria de botões de 14/12/2026: cada clique corrigido tem um
// caminho exercitado aqui (jsdom, dados 100% fictícios). Itens cuja
// tela exige a ficha inteira (9–12) são prendidos por asserção de
// fonte no padrão exato que o handler espera.

const TODAY = '2026-12-14';
const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const tick = (ms = 40) => new Promise(r => setTimeout(r, ms));

async function dashboardSetup({ canWrite = true } = {}) {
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
  const clinical = {
    today: TODAY,
    patients: [
      { id: 'p-ana', name: 'Ana Fictícia', phone: '31911112222', contracts: [], club_memberships: [], quotes: [] },
      { id: 'p-bia', name: 'Bia Exemplo', phone: '31933334444', contracts: [], club_memberships: [], quotes: [] },
    ],
    procedure_catalog: [{ label: 'Botox' }, { label: 'Preenchimento' }],
    agenda: [
      { id: 'ev-ana', kind: 'appointment', personId: 'p-ana', patient: 'Ana Fictícia', title: 'Botox', procedures: ['Botox'], on: TODAY, time: '09:00', durationMinutes: 60, status: 'scheduled' },
      { id: 'ev-bia', kind: 'appointment', personId: 'p-bia', patient: 'Bia Exemplo', title: 'Preenchimento', procedures: ['Preenchimento'], on: TODAY, time: '10:00', durationMinutes: 60, status: 'confirmed' },
    ],
    waitlist: [{ id: 'wl-1', patient: 'Bia Exemplo', personId: 'p-bia', procedure: 'botox', preferredOn: TODAY, preferredTime: 'tarde', notes: 'Prefere o fim da tarde.' }],
    tasks: [],
  };
  const calls = [];
  const B = {
    esc, icon: () => '', state: () => ({}),
    session: () => ({ user: { username: 'previa' } }),
    canWrite: () => canWrite,
    toast: () => {}, navigate: () => {}, setBellCount: () => {},
    api: async (action, body) => {
      calls.push({ action, body });
      if (action === 'relationship-state') return structuredClone(clinical);
      return { ok: true, receivables: [], commercialRows: [], receipts: [] };
    },
  };
  const js = await readFile(new URL('../public/dashboard-ui.js', import.meta.url), 'utf8');
  dom.window.eval(js);
  const ui = (dom.window.GeaneDashboardUI || globalThis.GeaneDashboardUI).install(B);
  const doc = dom.window.document;
  const click = el => { assert.ok(el, 'elemento clicável existe'); el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); };
  return { dom, doc, ui, click, calls };
}

test('6. Início tem "+ Agendar" (handler do premium) e botão de tema', async () => {
  const { doc, ui } = await dashboardSetup();
  ui.render('dashboard');
  await tick();
  ui.render('dashboard');
  const schedule = doc.querySelector('#routine-today [data-workspace-schedule]');
  assert.ok(schedule, 'botão + Agendar no cabeçalho do Início');
  assert.match(schedule.textContent, /Agendar/);
  assert.equal(schedule.dataset.workspaceSchedule, TODAY);
  assert.equal(schedule.hidden, false);
  const theme = doc.querySelector('#routine-today [data-theme-toggle].eh-home-theme');
  assert.ok(theme, 'botão de tema alcançável a partir do Início');
  const css = await readFile(new URL('../public/grade-clinica.css', import.meta.url), 'utf8');
  assert.match(css, /\.eh-home-actions \.eh-home-theme\{display:none\}/);
  assert.match(css, /@media\(max-width:650px\)\{\s*\.eh-home-actions \.eh-home-theme\{display:inline-flex\}/);
});

test('1. Lista de espera → Agendar pré-seleciona paciente e procedimento', async () => {
  const { doc, ui, click } = await dashboardSetup();
  ui.render('agenda');
  await tick();
  ui.render('agenda');
  click(doc.querySelector('[data-agenda-waitlist-book="wl-1"]'));
  const form = doc.querySelector('#grade-event-form');
  assert.ok(form, 'formulário de agendamento aberto');
  assert.equal(doc.querySelector('#grade-form-patient-search').value, 'Bia Exemplo');
  assert.equal(doc.querySelector('#grade-form-patient').value, 'p-bia');
  const botox = form.querySelector('input[name="procedures"][value="Botox"]');
  assert.equal(botox.checked, true, 'procedimento da espera marcado (sem diferenciar caixa)');
  assert.equal(form.elements.title.value.toLowerCase(), 'botox');
  assert.equal(form.elements.time.value, '14:00');
  assert.match(form.elements.notes.value, /fim da tarde/);
});

test('2+8. Reagendar é fluxo próprio e Voltar do cancelar volta ao detalhe', async () => {
  const { dom, doc, ui, click } = await dashboardSetup();
  ui.render('agenda');
  await tick();
  ui.render('agenda');
  click(doc.querySelector('[data-grade-slot="ev-ana"]'));
  const reschedule = doc.querySelector('[data-agenda-action="reschedule"]');
  assert.ok(reschedule, 'Reagendar no detalhe');
  click(reschedule);
  const pick = doc.querySelector('#grade-reschedule-pick-form');
  assert.ok(pick, 'Reagendar abre escolha de data/hora, não o Editar');
  assert.equal(doc.querySelector('#grade-event-form'), null);
  pick.elements.newOn.value = '2026-12-15';
  pick.elements.newTime.value = '11:30';
  pick.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  assert.ok(doc.querySelector('#grade-reschedule-form'), 'confirmação de reagendamento (openRescheduleConfirm)');
  click(doc.querySelector('[data-grade-reschedule-back]'));
  assert.ok(doc.querySelector('[data-agenda-action="reschedule"]'), 'Manter como está volta ao detalhe');
  click(doc.querySelector('[data-agenda-action="cancel"]'));
  assert.ok(doc.querySelector('#grade-cancel-form'), 'formulário de cancelar aberto');
  click(doc.querySelector('[data-grade-cancel-back]'));
  assert.ok(doc.querySelector('[data-agenda-action="reschedule"]'), 'Voltar do cancelar volta ao detalhe, não fecha tudo');
  assert.equal(doc.querySelector('#grade-cancel-form'), null);
});

test('3. Sem permissão de escrita, modal e lista de espera escondem ações de escrita', async () => {
  const { doc, ui, click } = await dashboardSetup({ canWrite: false });
  ui.render('agenda');
  await tick();
  ui.render('agenda');
  assert.equal(doc.querySelector('[data-agenda-waitlist-add]'), null);
  assert.equal(doc.querySelector('[data-agenda-waitlist-book]'), null);
  assert.equal(doc.querySelector('[data-agenda-waitlist-remove]'), null);
  click(doc.querySelector('[data-grade-slot="ev-ana"]'));
  for (const action of ['confirm', 'reschedule', 'cancel', 'edit', 'noshow', 'arrived', 'start']) {
    assert.equal(doc.querySelector(`[data-agenda-action="${action}"]`), null, `sem ${action} para quem só lê`);
  }
  assert.ok(doc.querySelector('[data-agenda-action="chart"]'), 'Abrir ficha continua (leitura)');
});

test('5. Filtros da Agenda filtram ao digitar, com foco preservado', async () => {
  const { dom, doc, ui, click } = await dashboardSetup();
  ui.render('agenda');
  await tick();
  ui.render('agenda');
  click(doc.querySelector('[data-agenda-filters]'));
  const input = doc.querySelector('input[data-agenda-filter="patient"]');
  assert.ok(input, 'campo Paciente do filtro');
  input.focus();
  input.value = 'Bia';
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  await tick(300);
  assert.equal(doc.querySelector('[data-grade-slot="ev-ana"]'), null, 'Ana saiu da grade ao digitar');
  assert.ok(doc.querySelector('[data-grade-slot="ev-bia"]'), 'Bia continua');
  const again = doc.querySelector('input[data-agenda-filter="patient"]');
  assert.equal(again.value, 'Bia');
  assert.equal(doc.activeElement, again, 'foco volta para o campo depois de repintar');
});

async function avisosSetup() {
  const dom = new JSDOM(`<!doctype html><body>
    <h1 id="page-title"></h1><span id="breadcrumb"></span><p id="page-subtitle"></p>
    <main class="main"><section id="records-section"></section></main>
  </body>`, { url: 'https://previa.local/', pretendToBeVisual: true });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.localStorage = dom.window.localStorage;
  globalThis.CustomEvent = dom.window.CustomEvent;
  const clinical = {
    today: TODAY, tasks: [],
    agenda: [{ id: 'ev-1', on: TODAY, status: 'scheduled', patient: 'Ana Fictícia', personId: 'p-ana', title: 'Botox', time: '09:00' }],
    patients: [
      { id: 'p-bia', name: 'Bia Exemplo', club_memberships: [{ id: 'm-1', name: 'Clube do Botox', endOn: '2026-12-20' }], procedures: [] },
      { id: 'p-cris', name: 'Cris Sintética', club_memberships: [], procedures: [{ id: 'pr-1', procedure_name: 'Botox', computed_maintenance_on: '2026-12-10' }] },
    ],
  };
  const finance = { receivables: [{ id: 'r-1', dueOn: '2026-12-01', status: 'open', patient: 'Ana Fictícia', patientId: 'p-ana', gross: 210 }] };
  // Um aviso já lido: o sino tem que contar só os não lidos (4 no total, 3 novos).
  dom.window.localStorage.setItem('geane-avisos-read', JSON.stringify(['recebivel-vencido:r-1']));
  const bell = [];
  const B = {
    esc, toast: () => {}, setBellCount: n => bell.push(n),
    api: async action => action === 'relationship-state' ? structuredClone(clinical) : structuredClone(finance),
  };
  dom.window.eval(await readFile(new URL('../public/avisos-lib.js', import.meta.url), 'utf8'));
  dom.window.eval(await readFile(new URL('../public/avisos-ui.js', import.meta.url), 'utf8'));
  const ui = (dom.window.GeaneAvisosUI || globalThis.GeaneAvisosUI).install(B);
  const doc = dom.window.document;
  const opened = [];
  dom.window.addEventListener('geane:open-patient', e => opened.push(e.detail));
  return { dom, doc, ui, bell, opened };
}

test('4+7. Sino conta não lidos e Abrir paciente mapeia a aba por kind', async () => {
  const { doc, ui, bell, opened } = await avisosSetup();
  ui.render('avisos');
  await tick(60);
  assert.equal(bell.at(-1), 3, 'sino = não lidos (total 4, um já lido)');
  const byTab = tab => doc.querySelector(`[data-avisos-patient][data-avisos-tab="${tab}"]`);
  assert.ok(byTab('financeiro'), 'recebível vencido → financeiro');
  assert.ok(byTab('clubs'), 'renovação de clube → clubes (prontuário/execução)');
  assert.ok(byTab('prontuario'), 'procedimento vencido → prontuário');
  assert.ok(doc.querySelector('[data-view="agenda"]'), 'confirmar hoje → agenda');
  byTab('financeiro').dispatchEvent(new doc.defaultView.MouseEvent('click', { bubbles: true }));
  assert.deepEqual(opened.at(-1), { personId: 'p-ana', tab: 'financeiro' });
});

test('9. Modal Sessão de assinatura liga os 4 botões ao handleClick', async () => {
  const src = await readFile(new URL('../public/patient-chart-documents-ui.js', import.meta.url), 'utf8');
  assert.match(src, /ctx\.editor\?\.querySelectorAll\('\[data-doc-evidence\],\[data-doc-sign\],\[data-doc-remote\],\[data-doc-session-close\]'\)\.forEach\(button=>button\.addEventListener\('click',\(\)=>handleClick\(button\)\)\)/);
});

test('10. Abrir contratação usa o padrão manage + contract-id do planejamento', async () => {
  const src = await readFile(new URL('../public/proposal-ui.js', import.meta.url), 'utf8');
  assert.match(src, /data-chart-planning-view="manage" data-contract-id="\$\{esc\(item\.contractId\)\}">Abrir contratação/);
  assert.doesNotMatch(src, /data-chart-contract-view/);
});

test('11. Prontuário tem âncora execucao com o cartão completo dos clubes', async () => {
  const rel = await readFile(new URL('../public/relationship-ui.js', import.meta.url), 'utf8');
  assert.match(rel, /data-detail-section="execucao"><header><h3>Procedimentos, pacotes e clubes<\/h3><\/header>\$\{chart\.clubs\?\.\(\)\|\|''\}/);
  assert.match(rel, /data-detail-section="payments"/);
  assert.match(rel, /data-detail-section="contracts"/);
  const chart = await readFile(new URL('../public/patient-chart-ui.js', import.meta.url), 'utf8');
  assert.match(chart, /clubs:\(\)=>clubUI\?\.renderClubs\?\.\(\)\|\|''/);
});

test('12. Prioridade do planejamento marca só a opção certa', async () => {
  const src = await readFile(new URL('../public/patient-chart-ui.js', import.meta.url), 'utf8');
  assert.match(src, /\$\{\(item\.priority\|\|'média'\)===value\?'selected':''\}/);
  assert.doesNotMatch(src, /item\.priority\|\|'média'===value/);
});
