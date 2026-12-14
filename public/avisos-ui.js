// Tela de Avisos — tudo que precisa de atenção em um só lugar.
// O sino do topbar (index.html) mostra a contagem; esta tela mostra a lista.
globalThis.GeaneAvisosUI = { install(B) {
  const $ = id => document.getElementById(id), esc = B.esc;
  const section = document.createElement('section');
  section.id = 'avisos-section'; section.className = 'avisos-section hidden';
  section.setAttribute('aria-label', 'Avisos da clínica');
  $('records-section').before(section);
  let active = false, clinical = null, finance = null, loading = null, stale = true, list = [];
  const KIND = {
    'tarefa-vencida': ['Tarefas vencidas', 'Não foi feito — enviar, remarcar ou descartar.'],
    'confirmar-hoje': ['Confirmar hoje', 'Atendimento marcado para hoje.'],
    'renovacao-clube': ['Renovação de clube', 'Vigência terminando — renovar ou conversar.'],
    'recebivel-vencido': ['Recebível vencido', 'Pagamento em aberto após o vencimento.'],
    'procedimento-vencido': ['Manutenção vencida', 'Procedimento sem retorno na data prevista.'],
  };
  const SEVERITY = { alta: 'Alta', media: 'Média', info: 'Info' };
  function paint() {
    const lib = globalThis.GeaneAvisosLib;
    list = lib ? lib.buildAvisos(lib.avisosInputs(clinical, finance)) : [];
    // Sino conta só os não lidos — mesma regra da gaveta (dashboard-ui),
    // com os ids lidos guardados neste navegador.
    let readIds = [];
    try { const saved = JSON.parse(localStorage.getItem('geane-avisos-read') || 'null'); if (Array.isArray(saved)) readIds = saved; } catch {}
    B.setBellCount?.(lib?.unreadCount ? lib.unreadCount(list, readIds) : list.length);
    const groups = {};
    for (const item of list) (groups[item.kind] ||= []).push(item);
    section.innerHTML = `<header class="grade-screen-head"><div><p>${list.length ? list.length + (list.length === 1 ? ' item precisa' : ' itens precisam') + ' da sua atenção.' : 'Nada pendente por aqui. Quando algo vencer ou precisar de confirmação, aparece aqui.'}</p></div><button type="button" class="btn secondary" data-avisos-refresh>Atualizar</button></header>`
      + (list.length ? Object.keys(KIND).filter(kind => groups[kind]).map(kind => `<section class="avisos-group" aria-label="${esc(KIND[kind][0])}"><header><h2>${esc(KIND[kind][0])} · ${groups[kind].length}</h2><p>${esc(KIND[kind][1])}</p></header><ul class="avisos-list">${groups[kind].map(item => `<li class="avisos-item" data-severity="${esc(item.severity)}"><span class="avisos-severity">${esc(SEVERITY[item.severity] || item.severity)}</span><div><strong>${esc(item.title)}</strong><small>${esc(item.detail)}</small></div>${item.kind === 'tarefa-vencida' ? `<span class="avisos-task-actions">${item.phone && item.canMessage ? `<a class="btn primary" target="_blank" rel="noopener" href="https://wa.me/${esc(String(item.phone).replace(/\D/g, ''))}${item.message ? '?text=' + encodeURIComponent(item.message) : ''}">WhatsApp</a>` : ''}<button type="button" class="btn secondary" data-avisos-task-done="${esc(item.taskId)}" data-version="${esc(item.taskVersion ?? '')}">Feito</button><button type="button" class="btn secondary" data-avisos-task-reschedule="${esc(item.taskId)}" data-version="${esc(item.taskVersion ?? '')}">Remarcar</button><button type="button" class="btn secondary" data-avisos-task-discard="${esc(item.taskId)}" data-version="${esc(item.taskVersion ?? '')}">Não vou fazer</button><span class="avisos-reschedule hidden" data-reschedule-box="${esc(item.taskId)}"><input type="date" aria-label="Nova data"><button type="button" class="btn primary" data-avisos-task-reschedule-confirm="${esc(item.taskId)}" data-version="${esc(item.taskVersion ?? '')}">Salvar data</button></span></span>` : item.kind === 'confirmar-hoje' ? '<button type="button" class="btn secondary" data-view="agenda">Abrir agenda</button>' : item.personId ? `<button type="button" class="btn secondary" data-avisos-patient="${esc(item.personId)}" data-avisos-tab="${esc({ 'recebivel-vencido': 'financeiro', 'renovacao-clube': 'clubs', 'procedimento-vencido': 'prontuario' }[item.kind] || 'relacionamento')}">Abrir paciente</button>` : ''}</li>`).join('')}</ul></section>`).join('') : '<p class="day-empty">Nenhum aviso no momento.</p>');
  }
  const rescheduleOpen = () => Boolean(section.querySelector('[data-reschedule-box]:not(.hidden)'));
  async function load(force = false) {
    if (loading) return loading;
    if (!force && clinical && finance && !stale) { paint(); return; }
    loading = Promise.all([
      B.api('relationship-state').catch(() => null),
      B.api('finance-state').catch(() => null),
    ]).then(([clinicalState, financeState]) => {
      if (clinicalState) clinical = clinicalState;
      if (financeState) finance = financeState;
      stale = false;
    }).catch(() => {}).finally(() => { loading = null; if (active) paint(); });
    return loading;
  }
  async function taskAction(id, version, payload, doneMessage) {
    try {
      await B.api('relationship-task', { id, version: version === '' ? undefined : Number(version), requestId: crypto.randomUUID(), ...payload });
      B.toast?.(doneMessage);
      stale = true; await load(true);
    } catch (error) { B.toast?.(error.message || 'Não foi possível salvar.'); }
  }
  section.addEventListener('click', event => {
    if (event.target.closest('[data-avisos-refresh]')) { void load(true); return; }
    const done = event.target.closest('[data-avisos-task-done]');
    if (done) { void taskAction(done.dataset.avisosTaskDone, done.dataset.version, { action: 'sent', date: new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }), manualRecord: true }, 'Feito — tarefa encerrada.'); return; }
    const discard = event.target.closest('[data-avisos-task-discard]');
    if (discard) { void taskAction(discard.dataset.avisosTaskDiscard, discard.dataset.version, { action: 'cancel', notes: 'Não vou fazer (decisão registrada nos Avisos).' }, 'Descartada — não vou fazer.'); return; }
    const reschedule = event.target.closest('[data-avisos-task-reschedule]');
    if (reschedule) { const box = section.querySelector(`[data-reschedule-box="${CSS.escape(reschedule.dataset.avisosTaskReschedule)}"]`); box?.classList.remove('hidden'); box?.querySelector('input')?.focus(); return; }
    const confirm = event.target.closest('[data-avisos-task-reschedule-confirm]');
    if (confirm) { const date = confirm.closest('[data-reschedule-box]')?.querySelector('input')?.value; if (!date) { B.toast?.('Escolha a nova data.'); return; } void taskAction(confirm.dataset.avisosTaskRescheduleConfirm, confirm.dataset.version, { action: 'later', date }, 'Remarcada para ' + date.split('-').reverse().join('/') + '.'); return; }
    const person = event.target.closest('[data-avisos-patient]');
    if (person) window.dispatchEvent(new CustomEvent('geane:open-patient', { detail: { personId: person.dataset.avisosPatient, tab: person.dataset.avisosTab || 'relacionamento' } }));
  });
  return {
    render(view) {
      active = view === 'avisos';
      section.classList.toggle('hidden', !active);
      if (!active) return false;
      $('page-title').textContent = $('breadcrumb').textContent = 'Avisos';
      $('page-subtitle').textContent = 'Tarefas vencidas, confirmações de hoje, renovações e recebíveis.';
      if (!clinical || !finance || stale) void load();
      else paint();
      return true;
    },
    refresh() { if (active && !rescheduleOpen()) return load(true); return Promise.resolve(); },
    // Auditoria 14/12/2026: com a caixa "Remarcar" aberta (data sendo
    // escolhida), a sincronização não pode repintar e fechar a caixa.
    canRefresh() { return !rescheduleOpen(); },
    hasUnsavedChanges() { return rescheduleOpen(); },
    invalidate() { stale = true; },
    clear() { clinical = null; finance = null; stale = true; list = []; section.replaceChildren(); },
  };
} };
