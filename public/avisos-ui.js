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
    'tarefa-vencida': ['Tarefa vencida', 'Ação atrasada de acompanhamento.'],
    'confirmar-hoje': ['Confirmar hoje', 'Atendimento marcado para hoje.'],
    'renovacao-clube': ['Renovação de clube', 'Vigência terminando — renovar ou conversar.'],
    'recebivel-vencido': ['Recebível vencido', 'Pagamento em aberto após o vencimento.'],
    'procedimento-vencido': ['Manutenção vencida', 'Procedimento sem retorno na data prevista.'],
  };
  const SEVERITY = { alta: 'Alta', media: 'Média', info: 'Info' };
  function paint() {
    const lib = globalThis.GeaneAvisosLib;
    list = lib ? lib.buildAvisos(lib.avisosInputs(clinical, finance)) : [];
    B.setBellCount?.(list.length);
    const groups = {};
    for (const item of list) (groups[item.kind] ||= []).push(item);
    section.innerHTML = `<header class="grade-screen-head"><div><p>${list.length ? list.length + (list.length === 1 ? ' item precisa' : ' itens precisam') + ' da sua atenção.' : 'Nada pendente por aqui. Quando algo vencer ou precisar de confirmação, aparece aqui.'}</p></div><button type="button" class="btn secondary" data-avisos-refresh>Atualizar</button></header>`
      + (list.length ? Object.keys(KIND).filter(kind => groups[kind]).map(kind => `<section class="avisos-group" aria-label="${esc(KIND[kind][0])}"><header><h2>${esc(KIND[kind][0])} · ${groups[kind].length}</h2><p>${esc(KIND[kind][1])}</p></header><ul class="avisos-list">${groups[kind].map(item => `<li class="avisos-item" data-severity="${esc(item.severity)}"><span class="avisos-severity">${esc(SEVERITY[item.severity] || item.severity)}</span><div><strong>${esc(item.title)}</strong><small>${esc(item.detail)}</small></div>${item.personId ? `<button type="button" class="btn secondary" data-avisos-patient="${esc(item.personId)}">Abrir paciente</button>` : item.kind === 'confirmar-hoje' ? '<button type="button" class="btn secondary" data-view="agenda">Abrir agenda</button>' : ''}</li>`).join('')}</ul></section>`).join('') : '<p class="day-empty">Nenhum aviso no momento.</p>');
  }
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
  section.addEventListener('click', event => {
    if (event.target.closest('[data-avisos-refresh]')) { void load(true); return; }
    const person = event.target.closest('[data-avisos-patient]');
    if (person) window.dispatchEvent(new CustomEvent('geane:open-patient', { detail: { personId: person.dataset.avisosPatient, tab: 'relationship' } }));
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
    refresh() { if (active) return load(true); return Promise.resolve(); },
    invalidate() { stale = true; },
    clear() { clinical = null; finance = null; stale = true; list = []; section.replaceChildren(); },
  };
} };
