// Procedimentos e precificação (Gestão) — fórmula do painel da clínica.
// Hora clínica = (custos fixos + lucro desejado) ÷ (dias × horas/dia).
// Preço sugerido K = ((tempo + insumos + outros) × (1 + margem)) ÷ (1 − 0,20 × (1 + margem)).
// Valores replicados do painel publicado, confirmados pela Geane em 08/12/2026
// (21 procedimentos + Clube da pele, com insumos). Taxa de cartão em 12% —
// valor máximo conservador, a pedido dela. O Glow 365 · Clube do Botox
// tem três planos no painel dela ("Clube 2x", "Clube 3x" e "Full face"),
// mas a composição só
// existe no navegador do computador dela: as listas começam vazias e
// editáveis — não inventar os insumos.
globalThis.GeanePricingUI = { install(B) {
  const $ = id => document.getElementById(id), esc = B.esc;
  const section = document.createElement('section');
  section.id = 'pricing-section'; section.className = 'pricing-section hidden';
  section.setAttribute('aria-label', 'Procedimentos e precificação');
  $('records-section').before(section);
  let active = false, settings = null, loading = null, stale = true, saving = false;
  let basisDraft = null, drafts = new Map(), simulatorId = '', simulatorQty = 1, openId = null, newSupplies = [];
  const L = () => globalThis.GeanePricingLib;
  const money = cents => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((cents ?? 0) / 100);
  const moneyText = cents => cents == null ? '' : (cents / 100).toFixed(2).replace('.', ',');
  const unitText = cents => {
    if (cents == null) return '';
    const value = cents / 100;
    return (Math.round(value * 1000) / 1000).toString().replace('.', ',');
  };
  const parseMoney = text => {
    if (text == null || String(text).trim() === '') return null;
    const number = Number(String(text).replace(/\s/g, '').replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(number) ? Math.round(number * 100) : null;
  };
  const parseUnit = text => {
    if (text == null || String(text).trim() === '') return null;
    const number = Number(String(text).replace(/\s/g, '').replace(',', '.'));
    return Number.isFinite(number) && number >= 0 ? Math.round(number * 100 * 100) / 100 : null;
  };
  const PROCEDURE_KEYS = [['botox', 'Botox'], ['filler', 'Preenchimento'], ['biostimulator', 'Bioestimulador'], ['cleansing', 'Limpeza de pele'], ['peeling', 'Peeling'], ['microneedling', 'Microagulhamento'], ['hair', 'Capilar'], ['other', 'Outros']];
  const keyLabel = key => PROCEDURE_KEYS.find(([id]) => id === key)?.[1] || 'Outros';
  const clone = value => JSON.parse(JSON.stringify(value ?? null));
  const notice = (text, error = false) => { const el = $('pricing-notice'); if (el) { el.textContent = text; el.className = 'pricing-notice' + (error ? ' error' : ''); el.hidden = !text; } else if (text) B.toast?.(text); };

  function pricingOf(draft) {
    const lib = L();
    if (!lib || !basisDraft) return null;
    try {
      return lib.pricingForProcedure({
        minutes: draft.minutes ?? null,
        marginPercent: draft.marginPercent ?? null,
        insumos: draft.insumos || [],
        otherCostsCents: draft.otherCostsCents ?? null,
        currentPriceCents: draft.price != null ? Math.round(Number(draft.price) * 100) : null,
      }, basisDraft);
    } catch { return { ready: false, reason: 'Confira os valores do procedimento.' }; }
  }
  function calcHtml(draft) {
    const pricing = pricingOf(draft);
    if (!pricing) return '';
    if (!pricing.ready) return pricing.reason ? '<p class="pricing-calc-empty">' + esc(pricing.reason) + '</p>' : '';
    const line = (label, value, strong = false) => `<li${strong ? ' class="strong"' : ''}><span>${esc(label)}</span><strong>${esc(value)}</strong></li>`;
    return `<ul class="pricing-calc">
      ${line('Hora clínica', money(pricing.clinicalHourCents))}
      ${line(`Custo do tempo (C) · ${pricing.minutes} min`, money(pricing.timeCostCents))}
      ${line('Insumos (G)', money(pricing.insumosCostCents))}
      ${line('Outros custos (O)', money(pricing.otherCostsCents))}
      ${pricing.taxParts.map(part => line(part.label + ' (' + Math.round(part.rate * 100) + '% de K)', money(part.amountCents))).join('')}
      ${line('Custo total (H)', money(pricing.totalCostCents), true)}
      ${line(`Margem (I) · ${pricing.marginPercent}%`, money(pricing.marginCents))}
      ${line('Preço sugerido (K)', money(pricing.suggestedPriceCents), true)}
      ${line('Preço atual (L)', pricing.currentPriceCents == null ? 'Não informado' : money(pricing.currentPriceCents))}
      ${line('Lucro atual (Q)', pricing.currentProfitCents == null ? '—' : money(pricing.currentProfitCents), true)}
    </ul>${pricing.needsReview ? '<p class="pricing-review-flag" role="alert">Preço para revisar: o sugerido está acima do atual.</p>' : ''}`;
  }
  function cadenceText(draft) {
    const c = draft.cadencia;
    if (!c) return 'Padrão da régua';
    const parts = [];
    if (c.posDias?.length) parts.push('pós: D' + c.posDias.join(', D'));
    if (c.avisoVencimentoDias != null) parts.push('aviso de vencimento: D' + c.avisoVencimentoDias);
    if (c.retornoDias != null) parts.push('retorno: D' + c.retornoDias);
    if (c.novaSessaoDias != null) parts.push('nova sessão: D' + c.novaSessaoDias);
    return parts.join(' · ') || 'Padrão da régua';
  }
  function suppliesTotalCents(draft) {
    const lib = L();
    if (!lib) return 0;
    try { return lib.suppliesCostCents(draft.insumos || []); } catch { return 0; }
  }
  function suppliesHtml(draft) {
    return `<section class="pricing-supplies" aria-label="Insumos"><header><h4>Insumos</h4><span data-supply-total="${esc(draft.id)}">${esc(money(suppliesTotalCents(draft)))}</span></header>
        <div class="pricing-supply-head"><span>Insumo</span><span>Qtd.</span><span>Un.</span><span>Custo unit. (R$)</span><span></span></div>
        ${(draft.insumos || []).map((row, index) => `<div class="pricing-supply-row" data-supply-row="${esc(draft.id)}:${index}">
          <input type="text" aria-label="Nome do insumo" data-item="${esc(draft.id)}" data-field="supplyName" data-index="${index}" value="${esc(row.name)}" placeholder="Ex.: Toxina">
          <input type="number" min="0" step="0.5" aria-label="Quantidade" data-item="${esc(draft.id)}" data-field="supplyQuantity" data-index="${index}" value="${esc(row.quantity)}">
          <input type="text" aria-label="Unidade" data-item="${esc(draft.id)}" data-field="supplyUnit" data-index="${index}" value="${esc(row.unit || '')}" placeholder="un">
          <input type="text" inputmode="decimal" aria-label="Custo unitário em reais" data-item="${esc(draft.id)}" data-field="supplyCost" data-index="${index}" value="${esc(unitText(row.unitCostCents))}" placeholder="0,00">
          <button type="button" class="btn secondary" data-supply-remove="${esc(draft.id)}:${index}" aria-label="Remover insumo">✕</button>
        </div>`).join('')}
        <button type="button" class="btn secondary" data-supply-add="${esc(draft.id)}">Adicionar insumo</button>
      </section>`;
  }
  // O catálogo do painel chama os planos de "Clube 2x" e "Clube 3x"; a
  // exibição para a Geane usa "2 aplicações", "3 aplicações" e "Full face".
  const clubPlanDisplayName=name=>({'Clube 2x':'2 aplicações','Clube 3x':'3 aplicações','Clube Full Face':'Full face'}[name]||name);
  function cardHtml(draft) {
    const pricing = pricingOf(draft);
    const isProcedure = draft.type === 'procedure';
    const badge = !isProcedure ? (draft.type === 'annual-club' ? 'Clube · não precificado' : 'Combo · preço de tabela') : (pricing?.needsReview ? 'Revisar preço' : pricing?.ready ? 'Precificado' : 'Sem cálculo');
    return `<article class="pricing-card" data-pricing-card="${esc(draft.id)}">
      <header><div><h3>${esc(clubPlanDisplayName(draft.name))}</h3><p>${esc(keyLabel(draft.procedureKey))}${draft.type === 'annual-club' ? ' · Clube anual' : draft.type === 'combo' ? ' · Combo' : ''}</p></div><span class="pricing-badge${pricing?.needsReview ? ' review' : ''}">${esc(badge)}</span></header>
      ${!isProcedure ? `<p><label class="pricing-field"><span>Preço de tabela (R$)</span><input type="text" inputmode="decimal" data-item="${esc(draft.id)}" data-field="price" value="${esc(draft.price == null ? '' : moneyText(Math.round(Number(draft.price) * 100)))}" placeholder="0,00"></label></p>${draft.type === 'annual-club' ? `${suppliesHtml(draft)}` : ''}` : `
      <div class="pricing-grid">
        <label class="pricing-field"><span>Tempo (min)</span><input type="number" min="1" max="1440" step="1" data-item="${esc(draft.id)}" data-field="minutes" value="${esc(draft.minutes ?? '')}" placeholder="Ex.: 60"></label>
        <label class="pricing-field"><span>Preço atual (R$)</span><input type="text" inputmode="decimal" data-item="${esc(draft.id)}" data-field="price" value="${esc(draft.price == null ? '' : moneyText(Math.round(Number(draft.price) * 100)))}" placeholder="0,00"></label>
        <label class="pricing-field"><span>Margem (%)</span><input type="number" min="0" max="100" step="0.5" data-item="${esc(draft.id)}" data-field="marginPercent" value="${esc(draft.marginPercent ?? '')}" placeholder="20 a 45"></label>
        <label class="pricing-field"><span>Outros custos (R$)</span><input type="text" inputmode="decimal" data-item="${esc(draft.id)}" data-field="otherCostsCents" value="${esc(draft.otherCostsCents == null ? '' : moneyText(draft.otherCostsCents))}" placeholder="0,00"></label>
      </div>
      ${suppliesHtml(draft)}
      <section class="pricing-cadence" aria-label="Cadência"><header><h4>Cadência</h4><span>${esc(cadenceText(draft))}</span></header>
        <div class="pricing-grid">
          <label class="pricing-field"><span>Mensagens pós-procedimento (dias, separados por vírgula)</span><input type="text" data-item="${esc(draft.id)}" data-field="cadencePos" value="${esc(draft.cadencia?.posDias?.join(', ') ?? '')}" placeholder="Ex.: 1, 7, 30"></label>
          <label class="pricing-field"><span>Avisar que venceu (dias)</span><input type="number" min="0" max="730" step="1" data-item="${esc(draft.id)}" data-field="cadenceWarning" value="${esc(draft.cadencia?.avisoVencimentoDias ?? '')}" placeholder="Ex.: 120"></label>
          <label class="pricing-field"><span>Retorno (dias)</span><input type="number" min="0" max="730" step="1" data-item="${esc(draft.id)}" data-field="cadenceReturn" value="${esc(draft.cadencia?.retornoDias ?? '')}" placeholder="Ex.: 15"></label>
          <label class="pricing-field"><span>Nova sessão (dias)</span><input type="number" min="0" max="730" step="1" data-item="${esc(draft.id)}" data-field="cadenceSession" value="${esc(draft.cadencia?.novaSessaoDias ?? '')}" placeholder="Ex.: 150"></label>
        </div>
      </section>
      <details class="pricing-details" open><summary>Ver cálculo</summary><div data-pricing-calc="${esc(draft.id)}">${calcHtml(draft)}</div></details>`}
      <footer><button type="button" class="btn primary" data-pricing-save="${esc(draft.id)}">Salvar procedimento</button></footer>
    </article>`;
  }
  function reviewBanner() {
    const items = [...drafts.values()].filter(d => d.type === 'procedure');
    const flagged = items.map(d => ({ draft: d, pricing: pricingOf(d) })).filter(({ pricing }) => pricing?.needsReview);
    if (!flagged.length) return '';
    return `<section class="pricing-review" role="alert"><h2>Preços para revisar · ${flagged.length}</h2><p>O preço sugerido está acima do preço atual nestes procedimentos:</p><ul>${flagged.map(({ draft, pricing }) => `<li><strong>${esc(draft.name)}</strong><span>atual ${esc(money(pricing.currentPriceCents))} → sugerido ${esc(money(pricing.suggestedPriceCents))} (${esc(money(pricing.suggestedPriceCents - pricing.currentPriceCents))} acima)</span></li>`).join('')}</ul></section>`;
  }
  /* Resumo da lista: cartão compacto que abre o detalhe do procedimento
     ao clicar. O detalhe (cardHtml) mostra tudo: tempo, margem, preço
     atual, preço sugerido, custo e cadência. */
  function summaryHtml(draft) {
    const pricing = pricingOf(draft);
    const suggested = pricing?.ready && Number.isFinite(pricing.suggestedPriceCents) ? money(pricing.suggestedPriceCents) : null;
    const isProcedure = draft.type === 'procedure';
    const badge = !isProcedure ? (draft.type === 'annual-club' ? 'Clube · não precificado' : 'Combo · preço de tabela') : (pricing?.needsReview ? 'Revisar preço' : pricing?.ready ? 'Precificado' : 'Sem cálculo');
    const current = draft.price != null ? money(Math.round(Number(draft.price) * 100)) : '—';
    return `<article class="pricing-card pricing-summary"><button type="button" class="pricing-summary-open" data-pricing-open="${draft.id}"><span class="pricing-summary-title">${esc(clubPlanDisplayName(draft.name))}${isProcedure ? '' : ` <span class="pricing-badge">${esc(badge)}</span>`}</span><span class="pricing-summary-meta">${esc(keyLabel(draft.procedureKey))}${draft.type === 'annual-club' ? ' · Clube anual' : draft.type === 'combo' ? ' · Combo' : ''} · ${draft.minutes != null ? esc(draft.minutes + ' min') : 'Sem tempo informado'}</span><span class="pricing-summary-values"><span>Atual <strong>${esc(current)}</strong></span><span>Sugerido <strong>${suggested ? esc(suggested) : '—'}</strong></span><span class="pricing-summary-cta">Ver detalhe →</span></span></button></article>`;
  }
  /* Painel geral de insumos: agrega os insumos de todos os procedimentos
     e clubes — custo unitário e em quais procedimentos cada um é usado. */
  function costLabel(costs) {
    const values = [...costs].filter(value => value > 0).sort((a, b) => a - b);
    if (!values.length) return '—';
    if (values.length === 1) return money(values[0]);
    return `${money(values[0])} a ${money(values[values.length - 1])}`;
  }
  function suppliesPanelHtml() {
    const byKey = new Map();
    for (const draft of drafts.values()) {
      for (const supply of draft.insumos || []) {
        const name = String(supply.name || '').trim();
        if (!name) continue;
        const key = `${name.toLowerCase()}|${supply.unit || ''}`;
        const entry = byKey.get(key) || { name, unit: supply.unit || '', costs: new Set(), usages: [] };
        entry.costs.add(Number(supply.unitCostCents) || 0);
        const usage = entry.usages.find(item => item.procedure === draft.name);
        if (usage) usage.quantity += Number(supply.quantity) || 0;
        else entry.usages.push({ procedure: draft.name, quantity: Number(supply.quantity) || 0 });
        byKey.set(key, entry);
      }
    }
    const entries = [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    return `<section class="pricing-supplies-panel"><h2>Painel geral de insumos</h2><p>${entries.length} ${entries.length === 1 ? 'insumo' : 'insumos'} no catálogo — custo unitário e onde cada um é usado.</p>${entries.length ? `<table class="pricing-supplies-table"><thead><tr><th>Insumo</th><th>Un.</th><th>Custo unit.</th><th>Usado em</th></tr></thead><tbody>${entries.map(entry => `<tr><td>${esc(entry.name)}</td><td>${esc(entry.unit || '—')}</td><td>${esc(costLabel(entry.costs))}</td><td>${entry.usages.map(usage => `${esc(usage.procedure)} (${esc(String(usage.quantity))} ${esc(entry.unit || 'un.')})`).join('<br>')}</td></tr>`).join('')}</tbody></table>` : '<p>Nenhum insumo cadastrado nos procedimentos.</p>'}</section>`;
  }
  function simulatorHtml() {
    const priced = [...drafts.values()].filter(d => { const p = pricingOf(d); return p?.ready && p.currentPriceCents != null && p.currentProfitCents != null; });
    if (!priced.length) return '';
    if (!simulatorId || !priced.some(d => d.id === simulatorId)) simulatorId = priced[0].id;
    const selected = priced.find(d => d.id === simulatorId);
    const pricing = pricingOf(selected);
    const result = L()?.simulateProcedureRevenue(pricing, simulatorQty);
    return `<div class="pricing-simulator-grid">
      <label class="pricing-field"><span>Procedimento</span><select data-simulator="procedure">${priced.map(d => `<option value="${esc(d.id)}" ${d.id === simulatorId ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label>
      <label class="pricing-field"><span>Quantidade projetada</span><input type="number" min="1" max="10000" step="1" data-simulator="quantity" value="${esc(simulatorQty)}"></label>
      <div class="pricing-simulator-result">${result ? `<p><span>Faturamento simulado</span><strong>${esc(money(result.revenueCents))}</strong></p><p><span>Lucro simulado</span><strong>${esc(money(result.profitCents))}</strong></p><p class="pricing-help">${esc(simulatorQty)} × preço atual ${esc(money(pricing.currentPriceCents))} · lucro atual ${esc(money(pricing.currentProfitCents))} por procedimento.</p>` : '<p>Confira a quantidade.</p>'}</div>
    </div>`;
  }
  function basisHtml() {
    const lib = L();
    const totals = basisDraft && lib ? lib.pricingBasisTotals(basisDraft) : null;
    const hour = totals ? lib.clinicalHourCents(basisDraft) : null;
    return `<section class="pricing-basis" aria-label="Base da hora clínica"><header><h2>Base da hora clínica</h2></header>
      <div class="pricing-basis-grid">
        <div><h3>Custos fixos do mês</h3>
          ${(basisDraft?.fixedCosts || []).map((row, index) => `<div class="pricing-cost-row">
            <input type="text" aria-label="Nome do custo fixo" data-basis-cost-name="${index}" value="${esc(row.name)}" placeholder="Ex.: Aluguel">
            <input type="text" inputmode="decimal" aria-label="Valor do custo fixo em reais" data-basis-cost-amount="${index}" value="${esc(moneyText(row.amountCents))}" placeholder="0,00">
            <button type="button" class="btn secondary" data-basis-cost-remove="${index}" aria-label="Remover custo fixo">✕</button>
          </div>`).join('')}
          <button type="button" class="btn secondary" data-basis-cost-add>Adicionar custo fixo</button>
          <p class="pricing-help">Total dos custos fixos: <strong>${esc(totals ? money(totals.fixedTotalCents) : '—')}</strong></p>
        </div>
        <div class="pricing-basis-side">
          <label class="pricing-field"><span>Lucro desejado do mês (R$)</span><input type="text" inputmode="decimal" data-basis="desiredProfit" value="${esc(moneyText(basisDraft?.desiredProfitCents))}" placeholder="0,00"></label>
          <label class="pricing-field"><span>Dias trabalhados por mês</span><input type="number" min="1" max="31" step="1" data-basis="daysPerMonth" value="${esc(basisDraft?.daysPerMonth ?? '')}"></label>
          <label class="pricing-field"><span>Horas trabalhadas por dia</span><input type="number" min="1" max="24" step="1" data-basis="hoursPerDay" value="${esc(basisDraft?.hoursPerDay ?? '')}"></label>
          <dl class="pricing-totals">
            <div><dt>Meta mensal</dt><dd>${esc(totals ? money(totals.monthlyGoalCents) : '—')}</dd></div>
            <div><dt>Horas produtivas no mês</dt><dd>${esc(totals ? String(totals.productiveHours) + ' h' : '—')}</dd></div>
            <div><dt>Hora clínica</dt><dd class="big">${esc(hour == null ? '—' : money(hour))}</dd></div>
          </dl>
          <button type="button" class="btn primary" data-basis-save>Salvar base</button>
        </div>
      </div></section>`;
  }
  function updateBasisTotals() {
    const lib = L();
    if (!lib || !basisDraft) return;
    let totals;
    try { totals = lib.pricingBasisTotals(basisDraft); } catch { return; }
    const hour = lib.clinicalHourCents(basisDraft);
    const host = section.querySelector('.pricing-totals');
    if (host) {
      const cells = host.querySelectorAll('dd');
      if (cells[0]) cells[0].textContent = money(totals.monthlyGoalCents);
      if (cells[1]) cells[1].textContent = totals.productiveHours + ' h';
      if (cells[2]) cells[2].textContent = hour == null ? '—' : money(hour);
    }
    const fixedTotal = section.querySelector('.pricing-basis .pricing-help strong');
    if (fixedTotal) fixedTotal.textContent = money(totals.fixedTotalCents);
    for (const id of drafts.keys()) refreshCalc(id);
  }
  function paint() {
    if (!settings) { section.innerHTML = '<p class="day-empty" role="status">Carregando procedimentos…</p>'; return; }
    const items = [...drafts.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    const detail = openId ? drafts.get(openId) : null;
    section.innerHTML = `<header class="grade-screen-head"><div><h1>Procedimentos e precificação</h1><p>Tempo, insumos, cadência e preço sugerido por procedimento — com a fórmula do painel da clínica.</p></div></header>
    <div id="pricing-notice" class="pricing-notice" hidden></div>
    ${basisHtml()}
    <div data-pricing-review>${reviewBanner()}</div>
    <section class="pricing-simulator" aria-label="Simulador"><header><h2>Simulador</h2><p>Quanto fatura e lucra com a quantidade projetada.</p></header><div data-pricing-simulator>${simulatorHtml()}</div></section>
    <section aria-label="Procedimentos"><header class="pricing-list-head"><h2>Procedimentos</h2>${detail ? '' : '<button type="button" class="btn secondary" data-pricing-new>Adicionar procedimento</button>'}</header>
    ${detail ? `<button type="button" class="btn secondary" data-pricing-back>← Voltar aos procedimentos</button>${cardHtml(detail)}` : `<div class="pricing-new hidden" data-pricing-new-form><label class="pricing-field"><span>Nome do procedimento</span><input type="text" data-pricing-new-name maxlength="120" placeholder="Ex.: Botox terço superior"></label><label class="pricing-field"><span>Categoria</span><select data-pricing-new-key>${PROCEDURE_KEYS.map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('')}</select></label><label class="pricing-field"><span>Tempo (min)</span><input type="number" min="0" step="1" inputmode="numeric" data-pricing-new-minutes placeholder="Ex.: 60"></label><label class="pricing-field"><span>Margem (%)</span><input type="number" min="0" max="100" step="0.5" inputmode="decimal" data-pricing-new-margin placeholder="Ex.: 30"></label><label class="pricing-field"><span>Preço atual (R$)</span><input type="number" min="0" step="0.01" inputmode="decimal" data-pricing-new-price placeholder="Ex.: 450,00"></label><fieldset class="pricing-supplies"><legend class="pricing-field"><span>Composição de insumos</span></legend><div class="pricing-supply-head"><span>Insumo</span><span>Qtd.</span><span>Un.</span><span>Custo unit. (R$)</span><span></span></div>${newSupplies.map((supply, index) => `<div class="pricing-supply-row"><input type="text" data-new-supply="name" data-new-supply-index="${index}" value="${esc(supply.name)}" placeholder="Ex.: Toxina botulínica" maxlength="120"><input type="number" min="0" step="any" inputmode="decimal" data-new-supply="quantity" data-new-supply-index="${index}" value="${esc(String(supply.quantity ?? ''))}"><input type="text" data-new-supply="unit" data-new-supply-index="${index}" value="${esc(supply.unit)}" maxlength="12"><input type="number" min="0" step="0.01" inputmode="decimal" data-new-supply="unitCost" data-new-supply-index="${index}" value="${esc(String(supply.unitCost ?? ''))}"><button type="button" class="btn danger" data-new-supply-remove="${index}" aria-label="Remover insumo">×</button></div>`).join('')}<button type="button" class="btn secondary" data-new-supply-add>Adicionar insumo</button></fieldset><div class="pricing-new-actions"><button type="button" class="btn secondary" data-pricing-new-cancel>← Voltar</button><button type="button" class="btn primary" data-pricing-new-save>Criar procedimento</button></div></div>
    ${items.length ? items.map(summaryHtml).join('') : '<p class="day-empty">Nenhum procedimento no catálogo.</p>'}`}</section>
    ${suppliesPanelHtml()}`;
  }
  function refreshCalc(id) {
    const draft = drafts.get(id);
    if (!draft) return;
    const host = section.querySelector(`[data-pricing-calc="${CSS.escape(id)}"]`);
    if (host) host.innerHTML = calcHtml(draft);
    const total = section.querySelector(`[data-supply-total="${CSS.escape(id)}"]`);
    if (total) total.textContent = money(suppliesTotalCents(draft));
    const card = section.querySelector(`[data-pricing-card="${CSS.escape(id)}"]`);
    if (card) {
      const badge = card.querySelector('.pricing-badge');
      const pricing = pricingOf(draft);
      if (badge) { badge.textContent = draft.type !== 'procedure' ? (draft.type === 'annual-club' ? 'Clube · não precificado' : 'Combo · preço de tabela') : (pricing?.needsReview ? 'Revisar preço' : pricing?.ready ? 'Precificado' : 'Sem cálculo'); badge.classList.toggle('review', Boolean(pricing?.needsReview)); }
      const cadence = card.querySelector('.pricing-cadence header span');
      if (cadence) cadence.textContent = cadenceText(draft);
    }
    const review = section.querySelector('[data-pricing-review]');
    if (review) review.innerHTML = reviewBanner();
    const simulator = section.querySelector('[data-pricing-simulator]');
    if (simulator) simulator.innerHTML = simulatorHtml();
  }
  async function load(force = false) {
    if (loading) return loading;
    if (!force && settings && !stale) { paint(); return; }
    loading = B.api('clinic-settings').then(value => {
      settings = value;
      basisDraft = clone(value.pricingBasis || L()?.defaultPricingBasis());
      drafts = new Map((value.items || []).map(item => [item.id, clone({ ...item, insumos: item.insumos || [], cadencia: item.cadencia || null })]));
      stale = false;
    }).catch(error => { notice(error.message || 'Não foi possível carregar os procedimentos.', true); }).finally(() => { loading = null; if (active) paint(); });
    return loading;
  }
  function itemData(draft) {
    return {
      name: draft.name, type: draft.type, procedureKey: draft.procedureKey,
      price: draft.price == null ? null : Number(draft.price),
      sessions: draft.sessions ?? null, clubKind: draft.clubKind ?? null,
      description: draft.description || '', active: draft.active !== false,
      minutes: draft.minutes ?? null, marginPercent: draft.marginPercent ?? null,
      otherCostsCents: draft.otherCostsCents ?? null, insumos: draft.insumos || [], cadencia: draft.cadencia ?? null,
    };
  }
  async function saveItem(id) {
    const draft = drafts.get(id);
    if (!draft || saving) return;
    saving = true; notice('Salvando procedimento…');
    try {
      const result = await B.api('clinic-catalog-save', { id: draft.id, version: draft.version, requestId: crypto.randomUUID(), data: itemData(draft) });
      settings = result.state || settings;
      basisDraft = clone(settings.pricingBasis || basisDraft);
      drafts = new Map((settings.items || []).map(item => [item.id, clone({ ...item, insumos: item.insumos || [], cadencia: item.cadencia || null })]));
      paint(); notice('Procedimento salvo.');
    } catch (error) { notice(error.message || 'Não foi possível salvar o procedimento.', true); }
    finally { saving = false; }
  }
  async function saveBasis() {
    if (saving || !basisDraft) return;
    saving = true; notice('Salvando base…');
    try {
      const result = await B.api('clinic-pricing-basis-save', { requestId: crypto.randomUUID(), version: settings.pricingBasisVersion || 0, data: basisDraft });
      settings = result.state || settings;
      basisDraft = clone(settings.pricingBasis || basisDraft);
      paint(); notice('Base da hora clínica salva.');
    } catch (error) { notice(error.message || 'Não foi possível salvar a base.', true); }
    finally { saving = false; }
  }
  function setCadence(draft, field, raw) {
    const value = raw === '' || raw == null ? null : Number(raw);
    const cadence = { ...(draft.cadencia || { posDias: null, avisoVencimentoDias: null, retornoDias: null, novaSessaoDias: null }) };
    if (field === 'cadencePos') {
      const days = String(raw || '').split(',').map(part => Number(part.trim())).filter(number => Number.isInteger(number) && number >= 0 && number <= 365);
      cadence.posDias = days.length ? [...new Set(days)].sort((a, b) => a - b) : null;
      // Os passos (finalidade e mensagem de cada etapa) acompanham os dias:
      // preserva o que já estava escrito para o mesmo dia, descarta o resto.
      const previous = draft.cadencia?.passos || [];
      cadence.passos = cadence.posDias ? cadence.posDias.map(dias => previous.find(step => step.dias === dias) || { dias, finalidade: null, mensagem: null }) : null;
    } else if (field === 'cadenceWarning') cadence.avisoVencimentoDias = value;
    else if (field === 'cadenceReturn') cadence.retornoDias = value;
    else if (field === 'cadenceSession') cadence.novaSessaoDias = value;
    draft.cadencia = (cadence.posDias || cadence.avisoVencimentoDias != null || cadence.retornoDias != null || cadence.novaSessaoDias != null) ? cadence : null;
  }
  section.addEventListener('input', event => {
    const target = event.target;
    /* Linhas de insumos do formulário de novo procedimento: guardam o
       valor digitado sem repintar (o repinte perderia o foco). */
    const newSupplyField = target.dataset.newSupply;
    if (newSupplyField !== undefined) {
      const row = newSupplies[Number(target.dataset.newSupplyIndex)];
      if (row) row[newSupplyField] = target.value;
      return;
    }
    if (target.matches('[data-basis]')) {
      const field = target.dataset.basis;
      if (field === 'desiredProfit') basisDraft.desiredProfitCents = parseMoney(target.value) ?? 0;
      else basisDraft[field] = target.value === '' ? null : Number(target.value);
      updateBasisTotals();
      return;
    }
    const costName = target.dataset.basisCostName, costAmount = target.dataset.basisCostAmount;
    if (costName !== undefined || costAmount !== undefined) {
      const index = Number(costName ?? costAmount);
      const row = basisDraft.fixedCosts[index];
      if (!row) return;
      if (costName !== undefined) row.name = target.value;
      if (costAmount !== undefined) row.amountCents = parseMoney(target.value) ?? 0;
      updateBasisTotals();
      return;
    }
    const itemId = target.dataset.item;
    if (!itemId || !drafts.has(itemId)) return;
    const draft = drafts.get(itemId);
    const field = target.dataset.field;
    const index = target.dataset.index !== undefined ? Number(target.dataset.index) : null;
    if (field === 'minutes') draft.minutes = target.value === '' ? null : Number(target.value);
    else if (field === 'price') draft.price = target.value === '' ? null : Number(String(target.value).replace(/\s/g, '').replace(/\./g, '').replace(',', '.'));
    else if (field === 'marginPercent') draft.marginPercent = target.value === '' ? null : Number(target.value);
    else if (field === 'otherCostsCents') draft.otherCostsCents = parseMoney(target.value);
    else if (field === 'supplyName' && index !== null) draft.insumos[index].name = target.value;
    else if (field === 'supplyQuantity' && index !== null) draft.insumos[index].quantity = target.value === '' ? 0 : Number(target.value);
    else if (field === 'supplyUnit' && index !== null) draft.insumos[index].unit = target.value;
    else if (field === 'supplyCost' && index !== null) draft.insumos[index].unitCostCents = parseUnit(target.value) ?? 0;
    else if (field?.startsWith('cadence')) setCadence(draft, field, target.value);
    else return;
    refreshCalc(itemId);
  });
  section.addEventListener('change', event => {
    const target = event.target;
    if (target.matches('[data-simulator="procedure"]')) { simulatorId = target.value; section.querySelector('[data-pricing-simulator]').innerHTML = simulatorHtml(); }
    if (target.matches('[data-simulator="quantity"]')) { simulatorQty = Number(target.value) || 1; section.querySelector('[data-pricing-simulator]').innerHTML = simulatorHtml(); }
  });
  section.addEventListener('click', async event => {
    const save = event.target.closest('[data-pricing-save]');
    if (save) { await saveItem(save.dataset.pricingSave); return; }
    if (event.target.closest('[data-basis-save]')) { await saveBasis(); return; }
    const addSupply = event.target.closest('[data-supply-add]');
    if (addSupply) {
      const draft = drafts.get(addSupply.dataset.supplyAdd);
      if (!draft) return;
      draft.insumos = [...(draft.insumos || []), { id: 'insumo-' + Date.now(), name: '', quantity: 1, unit: 'un', unitCostCents: 0 }];
      paint();
      section.querySelector(`[data-pricing-card="${CSS.escape(draft.id)}"] [data-supply-add]`)?.closest('.pricing-supplies')?.querySelector('input[data-field="supplyName"]:last-of-type')?.focus();
      return;
    }
    const removeSupply = event.target.closest('[data-supply-remove]');
    if (removeSupply) {
      const [id, rawIndex] = removeSupply.dataset.supplyRemove.split(':');
      const draft = drafts.get(id);
      if (!draft) return;
      draft.insumos = (draft.insumos || []).filter((_, i) => i !== Number(rawIndex));
      paint(); refreshCalc(id);
      return;
    }
    if (event.target.closest('[data-basis-cost-add]')) {
      basisDraft.fixedCosts = [...(basisDraft.fixedCosts || []), { id: 'custo-' + Date.now(), name: '', amountCents: 0 }];
      paint();
      return;
    }
    const removeCost = event.target.closest('[data-basis-cost-remove]');
    if (removeCost) {
      basisDraft.fixedCosts = (basisDraft.fixedCosts || []).filter((_, i) => i !== Number(removeCost.dataset.basisCostRemove));
      paint();
      return;
    }
    const open = event.target.closest('[data-pricing-open]');
    if (open) { openId = open.dataset.pricingOpen; paint(); section.querySelector('[data-pricing-back]')?.focus(); return; }
    if (event.target.closest('[data-pricing-back]')) { openId = null; paint(); return; }
    if (event.target.closest('[data-new-supply-add]')) {
      newSupplies.push({ name: '', quantity: 1, unit: 'un.', unitCost: '' });
      paint();
      const rows = section.querySelectorAll('[data-new-supply="name"]');
      rows[rows.length - 1]?.focus();
      return;
    }
    const removeNewSupply = event.target.closest('[data-new-supply-remove]');
    if (removeNewSupply) { newSupplies.splice(Number(removeNewSupply.dataset.newSupplyRemove), 1); paint(); return; }
    if (event.target.closest('[data-pricing-new]')) {
      section.querySelector('[data-pricing-new-form]')?.classList.toggle('hidden');
      return;
    }
    if (event.target.closest('[data-pricing-new-cancel]')) {
      section.querySelector('[data-pricing-new-form]')?.classList.add('hidden');
      return;
    }
    if (event.target.closest('[data-pricing-new-save]')) {
      const name = section.querySelector('[data-pricing-new-name]')?.value.trim();
      const key = section.querySelector('[data-pricing-new-key]')?.value || 'other';
      if (!name) { notice('Informe o nome do procedimento.', true); return; }
      const minutes = Number(section.querySelector('[data-pricing-new-minutes]')?.value) || null;
      const marginPercent = Number(section.querySelector('[data-pricing-new-margin]')?.value) || null;
      const priceValue = Number(section.querySelector('[data-pricing-new-price]')?.value);
      const price = Number.isFinite(priceValue) && priceValue > 0 ? Math.round(priceValue * 100) : null;
      const insumos = newSupplies.filter(supply => String(supply.name || '').trim()).map(supply => ({ name: String(supply.name).trim(), quantity: Number(supply.quantity) || 0, unit: String(supply.unit || '').trim() || 'un.', unitCostCents: Math.round((Number(supply.unitCost) || 0) * 100) }));
      const id = 'proc-' + name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) + '-' + Date.now().toString(36);
      saving = true; notice('Criando procedimento…');
      try {
        const result = await B.api('clinic-catalog-save', { id, version: 0, requestId: crypto.randomUUID(), data: { name, type: 'procedure', procedureKey: key, price, sessions: null, clubKind: null, description: '', active: true, minutes, marginPercent, otherCostsCents: null, insumos, cadencia: null } });
        settings = result.state || settings;
        basisDraft = clone(settings.pricingBasis || basisDraft);
        drafts = new Map((settings.items || []).map(item => [item.id, clone({ ...item, insumos: item.insumos || [], cadencia: item.cadencia || null })]));
        newSupplies = []; openId = id;
        paint(); notice('Procedimento criado. Preencha tempo, margem e insumos.');
      } catch (error) { notice(error.message || 'Não foi possível criar o procedimento.', true); }
      finally { saving = false; }
    }
  });
  return {
    render(view) {
      active = view === 'gestao';
      section.classList.toggle('hidden', !active);
      if (!active) return false;
      if (!settings || stale) void load();
      else paint();
      return true;
    },
    refresh() { if (active) return load(true); return Promise.resolve(); },
    invalidate() { stale = true; },
    clear() { settings = null; basisDraft = null; drafts = new Map(); stale = true; section.replaceChildren(); },
  };
} };
