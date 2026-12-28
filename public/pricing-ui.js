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
  let basisDraft = null, drafts = new Map(), simulatorId = '', simulatorQty = 1, openId = null, newSupplies = [], classFilter = 'todos';
  // Auditoria 14/12/2026: a sincronização de ~60s repintava a
  // Precificação e apagava edição não salva. A foto do último estado
  // adotado do servidor é a referência do "tem edição pendente".
  let adoptedSnapshot = '';
  // Sub-abas (13/12/2026): abre só o que clicar, sem rolagem infinita.
  let subTab = 'procedimentos', savedPrices = new Map(), confirmAction = null, panelEntries = [];
  let supplyEditKey = null, supplyDeleteKey = null, supplySuggestions = [];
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
  // Classificação (13/12/2026): Avulso / Pacote / Plano de recorrência.
  // Os planos moram aqui, junto dos procedimentos, pela mesma conta.
  const CLASSIFICATIONS = [['avulso', 'Avulso'], ['pacote', 'Pacote'], ['plano-recorrencia', 'Plano de recorrência']];
  const classificationOf = draft => L()?.catalogClassificationOf?.(draft) || ({ combo: 'pacote', 'annual-club': 'plano-recorrencia' }[draft.type] || 'avulso');
  const classLabel = draft => CLASSIFICATIONS.find(([id]) => id === classificationOf(draft))?.[1] || 'Avulso';
  const classBadge = draft => `<span class="pricing-class-badge ${esc(classificationOf(draft))}">${esc(classLabel(draft))}</span>`;
  const enrich = item => { const base = { ...item, insumos: item.insumos || [], cadencia: item.cadencia || null }; return L()?.withCatalogClassification ? L().withCatalogClassification(base) : base; };
  const planOf = draft => draft.plan || { validityMonths: 12, monthlyPriceCents: null, paymentMethods: ['Pix mensal', 'Cartão de crédito', 'Recorrência'] };
  const birthdayOf = draft => draft.benefits?.birthdayCredit || L()?.defaultBirthdayCredit?.(draft) || { enabled: false, amountCents: 20000, validity: 'birthday-month', excludedProcedures: ['Limpeza de pele'] };

  function pricingOf(draft) {
    const lib = L();
    if (!lib || !basisDraft) return null;
    try {
      const input = {
        minutes: draft.minutes ?? null,
        marginPercent: draft.marginPercent ?? null,
        insumos: draft.insumos || [],
        otherCostsCents: draft.otherCostsCents ?? null,
        currentPriceCents: draft.price != null ? Math.round(Number(draft.price) * 100) : null,
      };
      // Com composição de avulsos, a precificação acompanha a composição
      // (28/12/2026): tempo, insumos e outros de cada avulso x quantidade.
      if (classificationOf(draft) !== 'avulso' && (draft.components || []).length && lib.componentsPlanPricing) {
        const rows = (draft.components || []).map(row => {
          const item = drafts.get(row.catalogId);
          return { name: item?.name || row.name, quantity: row.quantity, minutes: item?.minutes ?? null, insumos: item?.insumos || [], otherCostsCents: item?.otherCostsCents ?? null };
        });
        return lib.componentsPlanPricing(rows, { marginPercent: draft.marginPercent ?? 0, otherCostsCents: draft.otherCostsCents ?? null, currentPriceCents: input.currentPriceCents }, basisDraft);
      }
      // Pacote e plano: tempo e insumos são POR SESSÃO; a conta multiplica
      // pelas sessões e mostra custo das sessões x preço cobrado e margem.
      const sessions = Number(draft.sessions);
      if (classificationOf(draft) !== 'avulso' && Number.isInteger(sessions) && sessions >= 1 && lib.planPricingForProcedure) {
        return lib.planPricingForProcedure({ ...input, sessions }, basisDraft);
      }
      return lib.pricingForProcedure(input, basisDraft);
    } catch { return { ready: false, reason: 'Confira os valores do procedimento.' }; }
  }
  function calcHtml(draft) {
    const pricing = pricingOf(draft);
    if (!pricing) return '';
    if (!pricing.ready) return pricing.reason ? '<p class="pricing-calc-empty">' + esc(pricing.reason) + '</p>' : '';
    const line = (label, value, strong = false) => `<li${strong ? ' class="strong"' : ''}><span>${esc(label)}</span><strong>${esc(value)}</strong></li>`;
    return `<ul class="pricing-calc">
      ${line('Hora clínica', money(pricing.clinicalHourCents))}
      ${pricing.fromComponents ? pricing.breakdown.map(row => line(`${row.quantity}× ${row.name} · ${row.minutes} min + insumos`, money(row.baseCents))).join('') : ''}
      ${line(`Custo do tempo (C)${pricing.fromComponents ? ' da composição' : ''} · ${pricing.minutes} min`, money(pricing.timeCostCents))}
      ${line(pricing.fromComponents ? 'Insumos da composição (G)' : 'Insumos (G)', money(pricing.insumosCostCents))}
      ${line('Outros custos (O)', money(pricing.otherCostsCents))}
      ${pricing.taxParts.map(part => line(part.label + ' (' + Math.round(part.rate * 100) + '% de K)', money(part.amountCents))).join('')}
      ${line('Custo total (H)', money(pricing.totalCostCents), true)}
      ${line(`Margem (I) · ${pricing.marginPercent}%`, money(pricing.marginCents))}
      ${line('Preço sugerido (K)', money(pricing.suggestedPriceCents), true)}
      ${line('Preço atual (L)', pricing.currentPriceCents == null ? 'Não informado' : money(pricing.currentPriceCents))}
      ${line('Lucro atual (Q)', pricing.currentProfitCents == null ? '—' : money(pricing.currentProfitCents), true)}
      ${pricing.sessions ? `
      ${line('Custo por sessão (tempo + insumos + outros)', money(pricing.perSessionBaseCents))}
      ${line(`Custo das ${pricing.sessions} sessões`, money(pricing.sessionsBaseCents), true)}
      ${line('Preço cobrado', pricing.currentPriceCents == null ? 'Não informado' : money(pricing.currentPriceCents), true)}
      ${line('Margem do plano sobre o preço cobrado', pricing.chargedMarginCents == null ? '—' : `${money(pricing.chargedMarginCents)}${pricing.chargedMarginPercent != null ? ` · ${String(pricing.chargedMarginPercent).replace('.', ',')}%` : ''}`, true)}` : ''}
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
  /* Autocomplete de insumos (16/12/2026): digitar "canula" puxa o
     insumo já cadastrado em outro procedimento (sem acento/caixa) e
     selecionar preenche nome, unidade e custo unitário — sem redigitar
     nem chutar custo. Vale no detalhe, no novo procedimento e no painel. */
  const normalizeSupplySearch = text => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  function supplyCatalogEntries() {
    const byKey = new Map();
    for (const item of drafts.values()) for (const row of item.insumos || []) {
      const name = String(row.name || '').trim();
      if (!name) continue;
      const entry = { name, unit: row.unit || 'un.', unitCostCents: Number(row.unitCostCents) || 0,
        packagePriceCents: row.packagePriceCents ?? null, packageQuantity: row.packageQuantity ?? null, packageUnit: row.packageUnit || '' };
      byKey.set([normalizeSupplySearch(name), normalizeSupplySearch(entry.unit), entry.unitCostCents, entry.packagePriceCents, entry.packageQuantity].join('|'), entry);
    }
    return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }
  const supplyNameField = inputHtml => `<span class="pricing-supply-name-wrap">${inputHtml}<span class="pricing-supply-suggestions" data-supply-suggestions hidden role="listbox" aria-label="Insumos cadastrados"></span></span>`;
  function hideSupplySuggestions(input) {
    const box = input?.closest('.pricing-supply-name-wrap')?.querySelector('[data-supply-suggestions]');
    if (box) { box.hidden = true; box.innerHTML = ''; }
    input?.setAttribute('aria-expanded', 'false');
  }
  function showSupplySuggestions(input) {
    const box = input.closest('.pricing-supply-name-wrap')?.querySelector('[data-supply-suggestions]');
    if (!box) return;
    const query = normalizeSupplySearch(input.value);
    if (!query) { hideSupplySuggestions(input); return; }
    supplySuggestions = supplyCatalogEntries()
      .filter(entry => normalizeSupplySearch(entry.name).includes(query))
      .filter(entry => !(normalizeSupplySearch(entry.name) === query && input.dataset.field === 'supplyName'
        && drafts.get(input.dataset.item)?.insumos?.[Number(input.dataset.index)]?.unitCostCents === entry.unitCostCents))
      .slice(0, 8);
    if (!supplySuggestions.length) { hideSupplySuggestions(input); return; }
    box.innerHTML = supplySuggestions.map((entry, index) => `<button type="button" role="option" data-supply-suggestion="${index}"><strong>${esc(entry.name)}</strong><small>${esc(money(entry.unitCostCents))} / ${esc(entry.unit || 'un.')}</small></button>`).join('');
    box.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }
  function applySupplySuggestion(input, entry) {
    if (!input || !entry) return;
    input.value = entry.name;
    const row = input.closest('.pricing-supply-row');
    if (input.dataset.field === 'supplyName') {
      const draft = drafts.get(input.dataset.item);
      const supply = draft?.insumos?.[Number(input.dataset.index)];
      if (supply) {
        supply.name = entry.name; supply.unit = entry.unit; supply.unitCostCents = entry.unitCostCents;
        if (entry.packagePriceCents != null && entry.packageQuantity != null) {
          supply.packagePriceCents = entry.packagePriceCents; supply.packageQuantity = entry.packageQuantity; supply.packageUnit = entry.packageUnit;
        } else { delete supply.packagePriceCents; delete supply.packageQuantity; delete supply.packageUnit; }
      }
      const unit = row?.querySelector('[data-field="supplyUnit"]'); if (unit) unit.value = entry.unit;
      const cost = row?.querySelector('[data-field="supplyCost"]'); if (cost) cost.value = unitText(entry.unitCostCents);
      if (draft) refreshCalc(draft.id);
      row?.querySelector('[data-field="supplyQuantity"]')?.focus();
    } else if (input.dataset.newSupply === 'name') {
      const supply = newSupplies[Number(input.dataset.newSupplyIndex)];
      if (supply) { supply.name = entry.name; supply.unit = entry.unit; supply.unitCost = (entry.unitCostCents / 100).toFixed(2); }
      const unit = row?.querySelector('[data-new-supply="unit"]'); if (unit) unit.value = entry.unit;
      const cost = row?.querySelector('[data-new-supply="unitCost"]'); if (cost) cost.value = (entry.unitCostCents / 100).toFixed(2);
      row?.querySelector('[data-new-supply="quantity"]')?.focus();
    } else if (input.dataset.supplyNew === 'name') {
      const form = input.closest('[data-supply-add-form]');
      const set = (field, value) => { const el = form?.querySelector(`[data-supply-new="${field}"]`); if (el) el.value = value; };
      set('unit', entry.unit); set('cost', unitText(entry.unitCostCents));
      set('packageUnit', entry.packageUnit || ''); set('packagePrice', entry.packagePriceCents == null ? '' : moneyText(entry.packagePriceCents));
      set('packageQuantity', entry.packageQuantity ?? '');
      form?.querySelector('[data-supply-new="quantity"]')?.focus();
    }
    hideSupplySuggestions(input);
  }
  function suppliesHtml(draft) {
    return `<section class="pricing-supplies" aria-label="Insumos"><header><h4>Insumos</h4><span data-supply-total="${esc(draft.id)}">${esc(money(suppliesTotalCents(draft)))}</span></header>
        <div class="pricing-supply-head"><span>Insumo</span><span>Qtd.</span><span>Un.</span><span>Custo unit. (R$)</span><span></span></div>
        ${(draft.insumos || []).map((row, index) => `<div class="pricing-supply-row" data-supply-row="${esc(draft.id)}:${index}">
          ${supplyNameField(`<input type="text" aria-label="Nome do insumo" autocomplete="off" role="combobox" aria-expanded="false" aria-autocomplete="list" data-item="${esc(draft.id)}" data-field="supplyName" data-index="${index}" value="${esc(row.name)}" placeholder="Digite para buscar o insumo cadastrado">`)}
          <input type="number" min="0" step="0.5" aria-label="Quantidade" data-item="${esc(draft.id)}" data-field="supplyQuantity" data-index="${index}" value="${esc(row.quantity)}">
          <input type="text" aria-label="Unidade" data-item="${esc(draft.id)}" data-field="supplyUnit" data-index="${index}" value="${esc(row.unit || '')}" placeholder="un">
          <input type="text" inputmode="decimal" aria-label="Custo unitário em reais" data-item="${esc(draft.id)}" data-field="supplyCost" data-index="${index}" value="${esc(unitText(row.unitCostCents))}" placeholder="0,00">
          <button type="button" class="btn secondary" data-supply-remove="${esc(draft.id)}:${index}" aria-label="Remover insumo">✕</button>
        </div>`).join('')}
        <button type="button" class="btn secondary" data-supply-add="${esc(draft.id)}">Adicionar insumo</button>
      </section>`;
  }
  // Composição do clube/pacote pelos avulsos (28/12/2026): ela adiciona os
  // procedimentos avulsos com quantidade, vê a soma no avulso, o preço do
  // clube/pacote e o desconto/economia — e pode digitar o desconto % para
  // o preço se ajustar sozinho. O preço avulso exibido é o atual do
  // catálogo; o guardado na linha é só retrato de reserva.
  const componentsOf = draft => (draft.components || []).map(row => {
    const current = drafts.get(row.catalogId);
    const liveCents = current && current.price != null ? Math.round(Number(current.price) * 100) : null;
    return { ...row, name: current?.name || row.name, unitPriceCents: liveCents ?? row.unitPriceCents, priceChanged: liveCents !== null && liveCents !== row.unitPriceCents };
  });
  function componentsTotals(draft) {
    const lib = L();
    const priceCents = draft.price != null ? Math.round(Number(draft.price) * 100) : null;
    if (lib?.catalogComponentsTotals) {
      try { return lib.catalogComponentsTotals(componentsOf(draft), priceCents); } catch { /* cai no cálculo local */ }
    }
    const rows = componentsOf(draft).map(row => ({ ...row, subtotalCents: row.quantity * row.unitPriceCents }));
    const avulsoCents = rows.reduce((sum, row) => sum + row.subtotalCents, 0);
    const discountCents = priceCents === null ? null : avulsoCents - priceCents;
    return { rows, sessions: rows.reduce((sum, row) => sum + row.quantity, 0), avulsoCents, priceCents, discountCents, discountPercent: discountCents === null || !avulsoCents ? null : Math.round((discountCents / avulsoCents) * 1000) / 10 };
  }
  function componentsSummaryHtml(draft) {
    const totals = componentsTotals(draft);
    if (!totals.rows.length) return '<p class="pricing-help">Adicione os procedimentos avulsos para ver a soma, o desconto e precificar certo.</p>';
    const isPlan = classificationOf(draft) === 'plano-recorrencia';
    const months = planOf(draft).validityMonths || 12;
    const pct = totals.discountPercent == null ? '—' : String(totals.discountPercent).replace('.', ',') + '%';
    const line = (key, label, value, strong = false) => `<li${strong ? ' class="strong"' : ''}><span data-summary-label="${key}">${esc(label)}</span><strong data-summary-value="${key}">${esc(value)}</strong></li>`;
    const sessionsHint = draft.sessions != null && Number(draft.sessions) !== totals.sessions
      ? `<p class="pricing-help" data-summary-sessions-hint>A composição soma ${totals.sessions} ${totals.sessions === 1 ? 'sessão' : 'sessões'}; o campo “${isPlan ? 'Sessões em 1 ano de cuidado' : 'Número de sessões'}” segue ${esc(draft.sessions)} — ajuste lá se quiser igualar.</p>` : '';
    return `<ul class="pricing-calc" data-components-summary>
      ${line('avulso', `Soma no avulso (${totals.sessions} ${totals.sessions === 1 ? 'sessão' : 'sessões'})`, money(totals.avulsoCents), true)}
      ${line('price', isPlan ? 'Preço do plano (total cobrado)' : 'Preço do pacote', totals.priceCents === null ? 'Não informado' : money(totals.priceCents), true)}
      ${isPlan && totals.priceCents !== null ? line('monthly', `Equivale a ${months}× de`, money(Math.round(totals.priceCents / months)) + '/mês') : ''}
      ${line('discount', totals.discountCents != null && totals.discountCents < 0 ? 'Acréscimo sobre o avulso' : 'Desconto / economia da paciente', totals.discountCents === null ? 'Informe o preço acima' : `${money(Math.abs(totals.discountCents))} · ${pct}`, true)}
    </ul>${sessionsHint}
    <label class="pricing-field"><span>Quero dar este desconto sobre o avulso (%)</span><input type="number" min="0" max="100" step="0.5" inputmode="decimal" data-item="${esc(draft.id)}" data-field="componentsDiscountPercent" value="${totals.discountPercent == null ? '' : esc(String(totals.discountPercent))}" placeholder="Ex.: 15"></label>
    <p class="pricing-help">Digitar o desconto ajusta o preço ${isPlan ? 'do plano e o valor mensal' : 'do pacote'} na hora. Salvar grava a composição junto ${isPlan ? 'do plano' : 'do pacote'}.</p>`;
  }
  function componentsHtml(draft) {
    const classification = classificationOf(draft);
    if (classification === 'avulso') return '';
    const isPlan = classification === 'plano-recorrencia';
    const chosen = new Set((draft.components || []).map(row => row.catalogId));
    const options = [...drafts.values()]
      .filter(item => item.id !== draft.id && classificationOf(item) === 'avulso' && item.active !== false)
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    const totals = componentsTotals(draft);
    return `<section class="pricing-components" aria-label="Procedimentos avulsos ${isPlan ? 'do plano' : 'do pacote'}"><header><h4>Procedimentos avulsos ${isPlan ? 'do plano' : 'do pacote'}</h4><span data-components-total="${esc(draft.id)}">${esc(money(totals.avulsoCents))}</span></header>
      <div class="pricing-supply-head"><span>Procedimento avulso</span><span>Qtd.</span><span>Preço avulso</span><span>Subtotal</span><span></span></div>
      ${totals.rows.map((row, index) => `<div class="pricing-supply-row" data-component-row="${esc(draft.id)}:${index}">
        <span>${esc(row.name)}${row.priceChanged ? ' <small>(preço atual do catálogo)</small>' : ''}</span>
        <input type="number" min="1" max="1000" step="1" inputmode="numeric" aria-label="Quantidade de ${esc(row.name)}" data-item="${esc(draft.id)}" data-field="componentQuantity" data-index="${index}" value="${esc(row.quantity)}">
        <span>${esc(money(row.unitPriceCents))}</span>
        <strong data-component-subtotal="${esc(draft.id)}:${index}">${esc(money(row.subtotalCents))}</strong>
        <button type="button" class="btn secondary" data-component-remove="${esc(draft.id)}:${index}" aria-label="Remover ${esc(row.name)}">✕</button>
      </div>`).join('') || '<p class="pricing-help">Nenhum procedimento avulso adicionado ainda.</p>'}
      <div class="pricing-component-add">
        <select aria-label="Escolher procedimento avulso" data-component-select="${esc(draft.id)}">
          <option value="">Escolher procedimento avulso…</option>
          ${options.map(item => `<option value="${esc(item.id)}" ${chosen.has(item.id) ? 'disabled' : ''}>${esc(item.name)}${item.price != null ? ' · ' + esc(money(Math.round(Number(item.price) * 100))) : ' · sem preço'}${chosen.has(item.id) ? ' (já adicionado)' : ''}</option>`).join('')}
        </select>
        <button type="button" class="btn secondary" data-component-add="${esc(draft.id)}">Adicionar avulso</button>
      </div>
      <div data-components-summary-host="${esc(draft.id)}">${componentsSummaryHtml(draft)}</div>
    </section>`;
  }
  // O catálogo do painel chama os planos de "Clube 2x" e "Clube 3x"; a
  // exibição para a Geane usa "2 aplicações", "3 aplicações" e "Full face".
  const clubPlanDisplayName=name=>({'Clube 2x':'2 aplicações','Clube 3x':'3 aplicações','Clube Full Face':'Full face'}[name]||name);
  const priceChanged = draft => {
    if (!savedPrices.has(draft.id) || draft.price == null) return false;
    const saved = savedPrices.get(draft.id);
    return saved == null || Math.round(Number(draft.price) * 100) !== Math.round(Number(saved) * 100);
  };
  function confirmHtml(draft) {
    if (!confirmAction || confirmAction.id !== draft.id) return '';
    const price = draft.price != null ? money(Math.round(Number(draft.price) * 100)) : '—';
    const texts = {
      apply: [`Aplicar ${price} para novos cadastros e contratações a partir de agora?`, 'Contratos e orçamentos já feitos continuam no valor combinado. Só as próximas contratações usam o novo valor.', 'Confirmar aplicação'],
      delete: [`Apagar "${clubPlanDisplayName(draft.name)}" do catálogo?`, 'Só apaga se não houver histórico vinculado. Com histórico, nada é apagado: desative para sumir das escolhas novas mantendo o histórico.', 'Apagar procedimento'],
      deactivate: [`Desativar "${clubPlanDisplayName(draft.name)}"?`, 'Ele some de contratação, agenda e orçamento novos. O histórico fica intacto e dá para reativar quando quiser.', 'Desativar'],
    };
    const [title, body, ok] = texts[confirmAction.kind] || [];
    return `<div class="pricing-confirm" role="alertdialog" aria-label="${esc(title)}"><strong>${esc(title)}</strong><p>${esc(body)}</p><div><button type="button" class="btn primary" data-pricing-confirm-ok>${esc(ok)}</button><button type="button" class="btn secondary" data-pricing-confirm-cancel>Voltar</button></div></div>`;
  }
  function cardHtml(draft) {
    const pricing = pricingOf(draft);
    const classification = classificationOf(draft);
    const isPlan = classification === 'plano-recorrencia';
    const isPackage = classification === 'pacote';
    const plan = planOf(draft);
    const birthday = birthdayOf(draft);
    const badge = pricing?.needsReview ? 'Revisar preço' : pricing?.ready ? 'Precificado' : 'Sem cálculo';
    const perSession = classification !== 'avulso';
    const methods = L()?.PLAN_PAYMENT_METHODS || ['Pix mensal', 'Cartão de crédito', 'Recorrência', 'Boleto', 'Pix', 'Dinheiro'];
    return `<article class="pricing-card" data-pricing-card="${esc(draft.id)}">
      <header><div><h3>${esc(clubPlanDisplayName(draft.name))}</h3><p>${esc(keyLabel(draft.procedureKey))}${isPlan ? ' · cuidado planejado por 1 ano' : ''}</p></div><span class="pricing-badges">${classBadge(draft)}<span class="pricing-badge${pricing?.needsReview ? ' review' : ''}">${esc(badge)}</span></span></header>
      <div class="pricing-grid">
        <label class="pricing-field"><span>Nome</span><input type="text" maxlength="240" data-item="${esc(draft.id)}" data-field="name" value="${esc(draft.name)}"></label>
        <label class="pricing-field"><span>Classificação</span><select data-item="${esc(draft.id)}" data-field="classification">${CLASSIFICATIONS.map(([id, label]) => `<option value="${id}" ${id === classification ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select></label>
        <label class="pricing-field"><span>Categoria de acompanhamento</span><select data-item="${esc(draft.id)}" data-field="procedureKey">${PROCEDURE_KEYS.map(([id, label]) => `<option value="${id}" ${id === draft.procedureKey ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select></label>
        ${perSession ? `<label class="pricing-field"><span>${isPlan ? 'Sessões em 1 ano de cuidado' : 'Número de sessões'}</span><input type="number" min="1" max="1000" step="1" data-item="${esc(draft.id)}" data-field="sessions" value="${esc(draft.sessions ?? '')}" placeholder="Ex.: ${isPlan ? '3' : '6'}"></label>` : ''}
        ${isPlan ? `<label class="pricing-field"><span>Vigência (meses · padrão: 1 ano)</span><input type="number" min="1" max="60" step="1" data-item="${esc(draft.id)}" data-field="validityMonths" value="${esc(plan.validityMonths ?? 12)}"></label>
        <label class="pricing-field"><span>Valor mensal (R$)</span><input type="text" inputmode="decimal" data-item="${esc(draft.id)}" data-field="monthlyPrice" value="${esc(plan.monthlyPriceCents == null ? '' : moneyText(plan.monthlyPriceCents))}" placeholder="0,00"></label>` : ''}
        <label class="pricing-field"><span>${isPlan ? 'Valor total cobrado (R$)' : perSession ? 'Preço do pacote (R$)' : 'Preço atual (R$)'}</span><input type="text" inputmode="decimal" data-item="${esc(draft.id)}" data-field="price" value="${esc(draft.price == null ? '' : moneyText(Math.round(Number(draft.price) * 100)))}" placeholder="0,00"></label>
        <label class="pricing-field"><span>Tempo ${perSession ? 'por sessão ' : ''}(min)</span><input type="number" min="1" max="1440" step="1" data-item="${esc(draft.id)}" data-field="minutes" value="${esc(draft.minutes ?? '')}" placeholder="Ex.: 60"></label>
        <label class="pricing-field"><span>Margem (%)</span><input type="number" min="0" max="100" step="0.5" data-item="${esc(draft.id)}" data-field="marginPercent" value="${esc(draft.marginPercent ?? '')}" placeholder="20 a 45"></label>
        <label class="pricing-field"><span>Outros custos ${perSession ? 'por sessão ' : ''}(R$)</span><input type="text" inputmode="decimal" data-item="${esc(draft.id)}" data-field="otherCostsCents" value="${esc(draft.otherCostsCents == null ? '' : moneyText(draft.otherCostsCents))}" placeholder="0,00"></label>
      </div>
      ${isPlan ? `<fieldset class="pricing-plan-methods"><legend>Formas de pagamento aceitas</legend><div class="pricing-method-row">${methods.map(method => `<label class="pricing-method"><input type="checkbox" data-item="${esc(draft.id)}" data-field="paymentMethod" value="${esc(method)}" ${(plan.paymentMethods || []).includes(method) ? 'checked' : ''}> ${esc(method)}</label>`).join('')}</div>
      <p class="pricing-help">Mudar o plano vale para as novas contratações; quem já contratou continua nas condições combinadas.</p></fieldset>` : ''}
      ${componentsHtml(draft)}
      ${suppliesHtml(draft)}
      ${isPlan ? `<section class="pricing-benefits" aria-label="Benefícios do plano"><header><h4>Benefícios do plano</h4></header>
        <h5>Crédito de aniversário</h5>
        <p class="pricing-help">É aqui que a regra mora: mudar estes campos muda o selo em Relacionamento → Aniversariantes do mês e nos lembretes do Início.</p>
        <div class="pricing-grid">
          <label class="pricing-field"><span>Crédito ativo</span><select data-item="${esc(draft.id)}" data-field="birthdayEnabled"><option value="true" ${birthday.enabled ? 'selected' : ''}>Sim</option><option value="false" ${birthday.enabled ? '' : 'selected'}>Não</option></select></label>
          <label class="pricing-field"><span>Valor do crédito (R$)</span><input type="text" inputmode="decimal" data-item="${esc(draft.id)}" data-field="birthdayAmount" value="${esc(moneyText(birthday.amountCents ?? 20000))}" placeholder="200,00"></label>
          <label class="pricing-field"><span>Validade</span><select data-item="${esc(draft.id)}" data-field="birthdayValidity">${(L()?.BIRTHDAY_CREDIT_VALIDITIES || [{ id: 'birthday-month', label: 'Mês do aniversário' }, { id: 'birthday-week', label: 'Semana do aniversário' }, { id: 'birthday-day', label: 'Dia do aniversário' }]).map(row => `<option value="${esc(row.id)}" ${row.id === birthday.validity ? 'selected' : ''}>${esc(row.label)}</option>`).join('')}</select></label>
          <label class="pricing-field"><span>Procedimentos excluídos (separados por vírgula)</span><input type="text" data-item="${esc(draft.id)}" data-field="birthdayExcluded" value="${esc((birthday.excludedProcedures || []).join(', '))}" placeholder="Limpeza de pele"></label>
        </div>
        <p class="pricing-help">Vale em qualquer procedimento, menos os excluídos acima.</p>
      </section>` : ''}
      <section class="pricing-cadence" aria-label="Cadência"><header><h4>Cadência</h4><span>${esc(cadenceText(draft))}</span></header>
        <div class="pricing-grid">
          <label class="pricing-field"><span>Mensagens pós-procedimento (dias, separados por vírgula)</span><input type="text" data-item="${esc(draft.id)}" data-field="cadencePos" value="${esc(draft.cadencia?.posDias?.join(', ') ?? '')}" placeholder="Ex.: 1, 7, 30"></label>
          <label class="pricing-field"><span>Avisar que venceu (dias)</span><input type="number" min="0" max="730" step="1" data-item="${esc(draft.id)}" data-field="cadenceWarning" value="${esc(draft.cadencia?.avisoVencimentoDias ?? '')}" placeholder="Ex.: 120"></label>
          <label class="pricing-field"><span>Retorno (dias)</span><input type="number" min="0" max="730" step="1" data-item="${esc(draft.id)}" data-field="cadenceReturn" value="${esc(draft.cadencia?.retornoDias ?? '')}" placeholder="Ex.: 15"></label>
          <label class="pricing-field"><span>Nova sessão (dias)</span><input type="number" min="0" max="730" step="1" data-item="${esc(draft.id)}" data-field="cadenceSession" value="${esc(draft.cadencia?.novaSessaoDias ?? '')}" placeholder="Ex.: 150"></label>
        </div>
      </section>
      <details class="pricing-details" open><summary>Ver cálculo${isPlan ? ' do plano' : isPackage ? ' do pacote' : ''}</summary><div data-pricing-calc="${esc(draft.id)}">${calcHtml(draft)}</div></details>
      <footer class="pricing-card-actions">
        <button type="button" class="btn primary" data-pricing-save="${esc(draft.id)}">Salvar ${isPlan ? 'plano' : 'procedimento'}</button>
        ${priceChanged(draft) ? `<button type="button" class="btn pricing-apply" data-pricing-apply="${esc(draft.id)}">Aplicar novo valor (${esc(money(Math.round(Number(draft.price) * 100)))})</button>` : ''}
        <button type="button" class="btn secondary" data-pricing-toggle-active="${esc(draft.id)}">${draft.active === false ? 'Reativar' : 'Desativar'}</button>
        <button type="button" class="btn danger" data-pricing-delete="${esc(draft.id)}">Apagar</button>
        <p class="pricing-help">${draft.active === false ? 'Desativado: não aparece em contratação, agenda nem orçamento novos. O histórico fica intacto e dá para reativar.' : 'Desativar some das escolhas novas (contratação, agenda, orçamento) sem tocar no histórico. Apagar só é possível sem histórico vinculado; com histórico, só desativar.'}</p>
        ${confirmHtml(draft)}
      </footer>
    </article>`;
  }
  function reviewBanner() {
    const items = [...drafts.values()];
    const flagged = items.map(d => ({ draft: d, pricing: pricingOf(d) })).filter(({ pricing }) => pricing?.needsReview);
    if (!flagged.length) return '';
    return `<section class="pricing-review" role="alert"><h2>Preços para revisar · ${flagged.length}</h2><p>O preço sugerido está acima do preço atual nestes procedimentos:</p><ul>${flagged.map(({ draft, pricing }) => `<li><strong>${esc(draft.name)}</strong><span>atual ${esc(money(pricing.currentPriceCents))} → sugerido ${esc(money(pricing.suggestedPriceCents))} (${esc(money(pricing.suggestedPriceCents - pricing.currentPriceCents))} acima)</span></li>`).join('')}</ul></section>`;
  }
  /* Resumo da lista: cartão compacto que abre o detalhe do procedimento
     ao clicar. O detalhe (cardHtml) mostra tudo: tempo, margem, preço
     atual, preço sugerido, custo e cadência. */
  function summaryHtml(draft) {
    const pricing = pricingOf(draft);
    const suggested = pricing?.ready && Number.isFinite(pricing.suggestedPriceCents) ? money(pricing.suggestedPriceCents) : '—';
    const classification = classificationOf(draft);
    const isPlan = classification === 'plano-recorrencia';
    const current = draft.price != null ? money(Math.round(Number(draft.price) * 100)) : '—';
    const monthly = isPlan && planOf(draft).monthlyPriceCents != null ? money(planOf(draft).monthlyPriceCents) + '/mês' : null;
    const inactive = draft.active === false;
    const meta = [keyLabel(draft.procedureKey),
      classification !== 'avulso' && draft.sessions ? `${draft.sessions} ${draft.sessions === 1 ? 'sessão' : 'sessões'}${isPlan ? ' · cuidado de 1 ano' : ''}` : null].filter(Boolean).join(' · ');
    return `<article class="pricing-summary pricing-row${inactive ? ' inactive' : ''}"><button type="button" class="pricing-row-open" data-pricing-open="${esc(draft.id)}" aria-label="Abrir ${esc(clubPlanDisplayName(draft.name))}">
      <span class="pricing-row-name"><strong>${esc(clubPlanDisplayName(draft.name))}</strong><small>${esc(meta)}</small></span>
      <span class="pricing-row-badges">${classBadge(draft)}${inactive ? '<span class="pricing-badge off">Desativado</span>' : ''}${pricing?.needsReview ? '<span class="pricing-badge review">Revisar preço</span>' : ''}</span>
      <span class="pricing-row-cell"><small>Tempo</small><strong>${draft.minutes != null ? esc(draft.minutes) + ' min' + (classification !== 'avulso' ? '/sessão' : '') : '—'}</strong></span>
      <span class="pricing-row-cell"><small>${isPlan ? 'Total cobrado' : 'Preço atual'}${monthly ? ' · ' + esc(monthly) : ''}</small><strong>${esc(current)}</strong></span>
      <span class="pricing-row-cell"><small>Sugerido</small><strong>${esc(suggested)}</strong></span>
      <span class="pricing-row-cta" aria-hidden="true">›</span>
    </button></article>`;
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
    const items = [...drafts.values()];
    panelEntries = L()?.aggregateSupplies ? L().aggregateSupplies(items) : [];
    const rows = panelEntries.map((entry, index) => {
      const single = entry.costs.length === 1;
      const pkg = entry.packages?.length === 1 ? entry.packages[0] : null;
      const editing = supplyEditKey === entry.key;
      const deleting = supplyDeleteKey === entry.key;
      const head = `<div class="pricing-supply-panel-row">
        <span class="pricing-supply-panel-name"><strong>${esc(entry.name)}</strong><small>${esc(entry.usages.map(u => `${u.procedure} (${u.quantity} ${entry.unit || 'un.'})`).join(' · '))}</small></span>
        <span class="pricing-supply-panel-unit">${esc(entry.unit || 'un.')}</span>
        <span class="pricing-supply-panel-cost"><small>Custo por ${esc(entry.unit || 'un.')}</small><strong>${esc(single ? money(entry.costs[0]) : costLabel(new Set(entry.costs)))}</strong>${pkg ? `<small>${esc(pkg.packageUnit || 'embalagem')} com ${esc(pkg.packageQuantity)} ${esc(entry.unit || 'un.')} · ${esc(money(pkg.packagePriceCents))}</small>` : ''}</span>
        <button type="button" class="btn secondary" data-supply-panel-edit="${index}" aria-expanded="${editing}">${editing ? 'Fechar' : 'Editar'}</button>
      </div>`;
      if (deleting) return head + `<div class="pricing-confirm pricing-supply-delete" role="alertdialog" aria-label="Apagar ${esc(entry.name)}">
        <strong>Apagar "${esc(entry.name)}" de ${entry.usages.length} ${entry.usages.length === 1 ? 'procedimento' : 'procedimentos'}?</strong>
        <p>Ele sai da composição de: ${esc(entry.usages.map(u => u.procedure).join(', '))}. Os preços sugeridos recalculam sem ele. Não dá para desfazer pela tela.</p>
        <div><button type="button" class="btn danger" data-supply-panel-delete-ok="${index}">Apagar de ${entry.usages.length} ${entry.usages.length === 1 ? 'procedimento' : 'procedimentos'}</button>
        <button type="button" class="btn secondary" data-supply-panel-delete-cancel>Voltar</button></div></div>`;
      if (!editing) return head;
      return head + `<div class="pricing-supply-editor" data-supply-editor="${index}">
        <div class="pricing-grid">
          <label class="pricing-field"><span>Nome do insumo</span><input type="text" maxlength="120" data-supply-edit="name" value="${esc(entry.name)}"></label>
          <label class="pricing-field"><span>Unidade de consumo</span><input type="text" maxlength="20" data-supply-edit="unit" value="${esc(entry.unit || '')}" placeholder="unidade, ml, sessão…"></label>
          <label class="pricing-field"><span>Custo direto por ${esc(entry.unit || 'unidade')} (R$)${single ? '' : ' · hoje varia: ' + esc(costLabel(new Set(entry.costs)))}</span>
            <input type="text" inputmode="decimal" data-supply-edit="cost" value="${esc(single ? unitText(entry.costs[0]) : '')}" placeholder="0,00"></label>
        </div>
        <p class="pricing-supply-or">ou pela embalagem de compra — o sistema calcula o custo por ${esc(entry.unit || 'unidade')}</p>
        <div class="pricing-grid">
          <label class="pricing-field"><span>Unidade de compra</span><input type="text" maxlength="20" data-supply-edit="packageUnit" value="${esc(pkg?.packageUnit || '')}" placeholder="caixa, frasco, pacote…"></label>
          <label class="pricing-field"><span>Preço da embalagem (R$)</span><input type="text" inputmode="decimal" data-supply-edit="packagePrice" value="${esc(pkg ? moneyText(pkg.packagePriceCents) : '')}" placeholder="Ex.: 12,00"></label>
          <label class="pricing-field"><span>Quantidade contida (${esc(entry.unit || 'unidade')})</span><input type="number" min="0" step="any" inputmode="decimal" data-supply-edit="packageQuantity" value="${esc(pkg?.packageQuantity ?? '')}" placeholder="Ex.: 100"></label>
        </div>
        <p class="pricing-help" data-supply-package-result>${pkg ? `Custo calculado: ${esc(money(entry.costs[0]))} por ${esc(entry.unit || 'unidade')}.` : 'Preencha preço e quantidade da embalagem para calcular, ou use o custo direto acima.'}</p>
        <div class="pricing-supply-editor-actions">
          <button type="button" class="btn primary" data-supply-panel-save="${index}">Salvar insumo</button>
          <button type="button" class="btn danger" data-supply-panel-delete="${index}">Apagar insumo</button>
        </div>
        <p class="pricing-help">Salvar vale para todos os procedimentos que usam o insumo e recalcula os preços sugeridos.</p>
      </div>`;
    }).join('');
    const options = items.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
      .map(item => `<option value="${esc(item.id)}">${esc(clubPlanDisplayName(item.name))}</option>`).join('');
    return `<section class="pricing-supplies-panel" aria-label="Lista de insumos">
      <header><h2>Lista de insumos</h2><p>${panelEntries.length} ${panelEntries.length === 1 ? 'insumo' : 'insumos'} no catálogo. Editar vale para todos os procedimentos que usam o insumo e recalcula os preços sugeridos.</p></header>
      ${panelEntries.length ? `<div class="pricing-supply-panel-list">${rows}</div>` : '<p class="day-empty">Nenhum insumo cadastrado nos procedimentos.</p>'}
      <form class="pricing-supply-add" data-supply-add-form>
        <h3>Adicionar insumo novo</h3>
        <div class="pricing-grid">
          <label class="pricing-field"><span>Nome do insumo</span>${supplyNameField('<input type="text" data-supply-new="name" maxlength="120" autocomplete="off" role="combobox" aria-expanded="false" aria-autocomplete="list" placeholder="Digite para buscar ou cadastre novo">')}</label>
          <label class="pricing-field"><span>Unidade de consumo</span><input type="text" data-supply-new="unit" maxlength="20" placeholder="unidade, ml, sessão…"></label>
          <label class="pricing-field"><span>Custo direto por unidade (R$)</span><input type="text" inputmode="decimal" data-supply-new="cost" placeholder="0,00"></label>
          <label class="pricing-field"><span>Quantidade por sessão</span><input type="number" min="0" step="any" data-supply-new="quantity" value="1"></label>
          <label class="pricing-field"><span>Usar em (procedimento)</span><select data-supply-new="procedure">${options}</select></label>
        </div>
        <p class="pricing-supply-or">ou pela embalagem de compra — ex.: caixa com 100 agulhas</p>
        <div class="pricing-grid">
          <label class="pricing-field"><span>Unidade de compra</span><input type="text" data-supply-new="packageUnit" maxlength="20" placeholder="caixa, frasco, pacote…"></label>
          <label class="pricing-field"><span>Preço da embalagem (R$)</span><input type="text" inputmode="decimal" data-supply-new="packagePrice" placeholder="Ex.: 12,00"></label>
          <label class="pricing-field"><span>Quantidade contida</span><input type="number" min="0" step="any" inputmode="decimal" data-supply-new="packageQuantity" placeholder="Ex.: 100"></label>
        </div>
        <p class="pricing-help">O insumo entra na composição do procedimento escolhido e passa a aparecer nesta lista.</p>
        <button type="button" class="btn primary" data-supply-panel-add>Adicionar insumo</button>
      </form>
    </section>`;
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
    const allItems = [...drafts.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    const items = classFilter === 'todos' ? allItems : allItems.filter(draft => classificationOf(draft) === classFilter);
    const detail = openId ? drafts.get(openId) : null;
    const filterTabs = [['todos', 'Todos'], ['avulso', 'Avulsos'], ['pacote', 'Pacotes'], ['plano-recorrencia', 'Planos de recorrência']]
      .map(([id, label]) => `<button type="button" class="pricing-filter${classFilter === id ? ' on' : ''}" data-pricing-filter="${id}" aria-pressed="${classFilter === id}">${esc(label)} · ${id === 'todos' ? allItems.length : allItems.filter(draft => classificationOf(draft) === id).length}</button>`).join('');
    const subTabs = [['hora', 'Hora clínica'], ['insumos', 'Lista de insumos'], ['procedimentos', 'Procedimentos']]
      .map(([id, label]) => `<button type="button" class="pricing-subtab${subTab === id ? ' on' : ''}" data-pricing-subtab="${id}" aria-pressed="${subTab === id}">${esc(label)}</button>`).join('');
    const horaTab = `${basisHtml()}<section class="pricing-simulator" aria-label="Simulador"><header><h2>Simulador</h2><p>Quanto fatura e lucra com a quantidade projetada.</p></header><div data-pricing-simulator>${simulatorHtml()}</div></section>`;
    const procedimentosTab = `<div data-pricing-review>${reviewBanner()}</div><section aria-label="Procedimentos"><header class="pricing-list-head"><h2>Procedimentos</h2>${detail ? '' : '<button type="button" class="btn secondary" data-pricing-new>+ Novo procedimento ou plano</button>'}</header>${detail ? '' : `<div class="pricing-filters" role="group" aria-label="Filtrar por classificação">${filterTabs}</div>`}
    ${detail ? `<button type="button" class="btn secondary" data-pricing-back>← Voltar aos procedimentos</button>${cardHtml(detail)}` : `<div class="pricing-new hidden" data-pricing-new-form><label class="pricing-field"><span>Nome do procedimento</span><input type="text" data-pricing-new-name maxlength="120" placeholder="Ex.: Botox terço superior"></label><label class="pricing-field"><span>Classificação</span><select data-pricing-new-classification>${CLASSIFICATIONS.map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('')}</select></label><label class="pricing-field"><span>Categoria</span><select data-pricing-new-key>${PROCEDURE_KEYS.map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('')}</select></label><label class="pricing-field"><span>Sessões (pacote/plano)</span><input type="number" min="1" max="1000" step="1" inputmode="numeric" data-pricing-new-sessions placeholder="Ex.: 3"></label><label class="pricing-field"><span>Tempo (min)</span><input type="number" min="0" step="1" inputmode="numeric" data-pricing-new-minutes placeholder="Ex.: 60"></label><label class="pricing-field"><span>Margem (%)</span><input type="number" min="0" max="100" step="0.5" inputmode="decimal" data-pricing-new-margin placeholder="Ex.: 30"></label><label class="pricing-field"><span>Preço atual (R$)</span><input type="number" min="0" step="0.01" inputmode="decimal" data-pricing-new-price placeholder="Ex.: 450,00"></label><fieldset class="pricing-supplies"><legend class="pricing-field"><span>Composição de insumos</span></legend><div class="pricing-supply-head"><span>Insumo</span><span>Qtd.</span><span>Un.</span><span>Custo unit. (R$)</span><span></span></div>${newSupplies.map((supply, index) => `<div class="pricing-supply-row">${supplyNameField(`<input type="text" data-new-supply="name" data-new-supply-index="${index}" value="${esc(supply.name)}" placeholder="Digite para buscar o insumo cadastrado" maxlength="120" autocomplete="off" role="combobox" aria-expanded="false" aria-autocomplete="list">`)}<input type="number" min="0" step="any" inputmode="decimal" data-new-supply="quantity" data-new-supply-index="${index}" value="${esc(String(supply.quantity ?? ''))}"><input type="text" data-new-supply="unit" data-new-supply-index="${index}" value="${esc(supply.unit)}" maxlength="12"><input type="number" min="0" step="0.01" inputmode="decimal" data-new-supply="unitCost" data-new-supply-index="${index}" value="${esc(String(supply.unitCost ?? ''))}"><button type="button" class="btn danger" data-new-supply-remove="${index}" aria-label="Remover insumo">×</button></div>`).join('')}<button type="button" class="btn secondary" data-new-supply-add>Adicionar insumo</button></fieldset><div class="pricing-new-actions"><button type="button" class="btn secondary" data-pricing-new-cancel>← Voltar</button><button type="button" class="btn primary" data-pricing-new-save>Criar procedimento</button></div></div>
    ${items.length ? `<div class="pricing-list">${items.map(summaryHtml).join('')}</div>` : `<p class="day-empty">${allItems.length ? 'Nenhum item nesta classificação.' : 'Nenhum procedimento no catálogo.'}</p>`}`}</section>`;
    section.innerHTML = `<header class="grade-screen-head pricing-head"><div><h1>Precificação</h1><p>Hora clínica, insumos e procedimentos pela mesma conta.</p></div></header>
    <nav class="pricing-subtabs" aria-label="Precificação">${subTabs}</nav>
    <div id="pricing-notice" class="pricing-notice" hidden></div>
    ${subTab === 'hora' ? horaTab : subTab === 'insumos' ? suppliesPanelHtml() : procedimentosTab}`;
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
      if (badge) { badge.textContent = pricing?.needsReview ? 'Revisar preço' : pricing?.ready ? 'Precificado' : 'Sem cálculo'; badge.classList.toggle('review', Boolean(pricing?.needsReview)); }
      const cadence = card.querySelector('.pricing-cadence header span');
      if (cadence) cadence.textContent = cadenceText(draft);
    }
    const compHost = section.querySelector(`[data-components-summary-host="${CSS.escape(id)}"]`);
    if (compHost && document.activeElement?.dataset?.field !== 'componentsDiscountPercent') compHost.innerHTML = componentsSummaryHtml(draft);
    else if (compHost) {
      // Desconto em digitação: atualizar as linhas do resumo no lugar,
      // sem repintar (repintar perderia o foco) — resumo e campos juntos.
      const totals = componentsTotals(draft);
      const isPlan = classificationOf(draft) === 'plano-recorrencia';
      const months = planOf(draft).validityMonths || 12;
      const pct = totals.discountPercent == null ? '—' : String(totals.discountPercent).replace('.', ',') + '%';
      const set = (key, label, value) => { const l = compHost.querySelector(`[data-summary-label="${key}"]`); const v = compHost.querySelector(`[data-summary-value="${key}"]`); if (l && label != null) l.textContent = label; if (v && value != null) v.textContent = value; };
      set('avulso', `Soma no avulso (${totals.sessions} ${totals.sessions === 1 ? 'sessão' : 'sessões'})`, money(totals.avulsoCents));
      set('price', null, totals.priceCents === null ? 'Não informado' : money(totals.priceCents));
      set('monthly', null, totals.priceCents === null ? null : money(Math.round(totals.priceCents / months)) + '/mês');
      set('discount', totals.discountCents != null && totals.discountCents < 0 ? 'Acréscimo sobre o avulso' : 'Desconto / economia da paciente', totals.discountCents === null ? 'Informe o preço acima' : `${money(Math.abs(totals.discountCents))} · ${pct}`);
    }
    const compTotal = section.querySelector(`[data-components-total="${CSS.escape(id)}"]`);
    if (compTotal) compTotal.textContent = money(componentsTotals(draft).avulsoCents);
    componentsTotals(draft).rows.forEach((row, index) => {
      const sub = section.querySelector(`[data-component-subtotal="${CSS.escape(id)}:${index}"]`);
      if (sub) sub.textContent = money(row.subtotalCents);
    });
    const review = section.querySelector('[data-pricing-review]');
    if (review) review.innerHTML = reviewBanner();
    const simulator = section.querySelector('[data-pricing-simulator]');
    if (simulator) simulator.innerHTML = simulatorHtml();
  }
  function adoptState(state) {
    settings = state;
    basisDraft = clone(state.pricingBasis || basisDraft || L()?.defaultPricingBasis());
    drafts = new Map((state.items || []).map(item => [item.id, enrich(clone(item))]));
    savedPrices = new Map((state.items || []).map(item => [item.id, item.price ?? null]));
    adoptedSnapshot = draftsSnapshot();
  }
  function draftsSnapshot() {
    return JSON.stringify({ basis: basisDraft, items: [...drafts.values()] });
  }
  function hasUnsavedChanges() {
    if (!settings) return false;
    if (confirmAction || supplyEditKey || supplyDeleteKey || newSupplies.length) return true;
    return draftsSnapshot() !== adoptedSnapshot;
  }
  async function load(force = false) {
    if (loading) return loading;
    if (!force && settings && !stale) { paint(); return; }
    loading = B.api('clinic-settings').then(value => {
      adoptState(value);
      stale = false;
    }).catch(error => { notice(error.message || 'Não foi possível carregar os procedimentos.', true); }).finally(() => { loading = null; if (active) paint(); });
    return loading;
  }
  function itemData(draft) {
    const classification = classificationOf(draft);
    const type = L()?.typeForClassification?.(classification) || draft.type;
    return {
      name: draft.name, type, classification, procedureKey: draft.procedureKey,
      price: draft.price == null ? null : Number(draft.price),
      sessions: classification === 'avulso' ? null : (draft.sessions ?? null),
      clubKind: classification === 'plano-recorrencia' ? (draft.clubKind || 'other') : null,
      description: draft.description || '', active: draft.active !== false,
      minutes: draft.minutes ?? null, marginPercent: draft.marginPercent ?? null,
      otherCostsCents: draft.otherCostsCents ?? null, insumos: draft.insumos || [], cadencia: draft.cadencia ?? null,
      components: classification === 'avulso' ? [] : componentsOf(draft).map(({ catalogId, name, quantity, unitPriceCents }) => ({ catalogId, name, quantity, unitPriceCents })),
      plan: classification === 'avulso' ? null : planOf(draft),
      benefits: classification === 'plano-recorrencia' ? { birthdayCredit: birthdayOf(draft) } : null,
    };
  }
  async function saveItem(id, { noticeText = 'Procedimento salvo.' } = {}) {
    const draft = drafts.get(id);
    if (!draft || saving) return false;
    saving = true; notice('Salvando procedimento…');
    try {
      const result = await B.api('clinic-catalog-save', { id: draft.id, version: draft.version, requestId: crypto.randomUUID(), data: itemData(draft) });
      adoptState(result.state || settings);
      confirmAction = null;
      paint(); notice(noticeText);
      return true;
    } catch (error) { notice(error.message || 'Não foi possível salvar o procedimento.', true); return false; }
    finally { saving = false; }
  }
  async function deleteItem(id) {
    const draft = drafts.get(id);
    if (!draft || saving) return;
    saving = true; notice('Apagando procedimento…');
    try {
      const result = await B.api('clinic-catalog-delete', { id: draft.id, version: draft.version, requestId: crypto.randomUUID() });
      adoptState(result.state || settings);
      confirmAction = null; openId = null;
      paint(); notice(`"${clubPlanDisplayName(draft.name)}" apagado do catálogo.`);
    } catch (error) {
      confirmAction = null; paint();
      notice(error.message || 'Não foi possível apagar o procedimento.', true);
    } finally { saving = false; }
  }
  async function saveBasis() {
    if (saving || !basisDraft) return;
    saving = true; notice('Salvando base…');
    try {
      const result = await B.api('clinic-pricing-basis-save', { requestId: crypto.randomUUID(), version: settings.pricingBasisVersion || 0, data: basisDraft });
      adoptState(result.state || settings);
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
    if (target.dataset.supplyEdit === 'packagePrice' || target.dataset.supplyEdit === 'packageQuantity') {
      const editor = target.closest('[data-supply-editor]');
      const result = editor?.querySelector('[data-supply-package-result]');
      const price = parseMoney(editor?.querySelector('[data-supply-edit="packagePrice"]')?.value);
      const quantity = Number(String(editor?.querySelector('[data-supply-edit="packageQuantity"]')?.value || '').replace(',', '.'));
      const unit = editor?.querySelector('[data-supply-edit="unit"]')?.value.trim() || 'unidade';
      if (result) result.textContent = price != null && quantity > 0
        ? `Custo calculado: ${money(L().supplyUnitCostFromPackage(price, quantity))} por ${unit}.`
        : 'Preencha preço e quantidade da embalagem para calcular, ou use o custo direto acima.';
      return;
    }
    if (target.dataset.supplyNew === 'name') { showSupplySuggestions(target); return; }
    const newSupplyField = target.dataset.newSupply;
    if (newSupplyField !== undefined) {
      const row = newSupplies[Number(target.dataset.newSupplyIndex)];
      if (row) row[newSupplyField] = target.value;
      if (newSupplyField === 'name') showSupplySuggestions(target);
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
    if (field === 'name') draft.name = target.value;
    else if (field === 'procedureKey') draft.procedureKey = target.value;
    else if (field === 'classification') {
      draft.classification = target.value;
      draft.type = L()?.typeForClassification?.(target.value) || draft.type;
      if (target.value !== 'avulso' && !draft.sessions) draft.sessions = L()?.inferredPlanSessions?.(draft) || null;
      if (target.value === 'plano-recorrencia') { draft.plan = planOf(draft); draft.benefits = { birthdayCredit: birthdayOf(draft) }; if (!draft.clubKind) draft.clubKind = 'other'; }
      paint(); return;
    }
    else if (field === 'sessions') draft.sessions = target.value === '' ? null : Number(target.value);
    else if (field === 'validityMonths') { draft.plan = { ...planOf(draft), validityMonths: target.value === '' ? 12 : Number(target.value) }; }
    else if (field === 'monthlyPrice') {
      const monthly = parseMoney(target.value);
      const months = planOf(draft).validityMonths || 12;
      draft.plan = { ...planOf(draft), monthlyPriceCents: monthly };
      if (monthly != null) { draft.price = (monthly * months) / 100; const priceInput = section.querySelector(`[data-item="${CSS.escape(itemId)}"][data-field="price"]`); if (priceInput) priceInput.value = moneyText(monthly * months); }
    }
    else if (field === 'paymentMethod') {
      const current = new Set(planOf(draft).paymentMethods || []);
      if (target.checked) current.add(target.value); else current.delete(target.value);
      draft.plan = { ...planOf(draft), paymentMethods: [...current] };
      return;
    }
    else if (field?.startsWith('birthday')) {
      const credit = { ...birthdayOf(draft) };
      if (field === 'birthdayEnabled') credit.enabled = target.value === 'true';
      else if (field === 'birthdayAmount') credit.amountCents = parseMoney(target.value) ?? 0;
      else if (field === 'birthdayValidity') credit.validity = target.value;
      else if (field === 'birthdayExcluded') credit.excludedProcedures = target.value.split(',').map(part => part.trim()).filter(Boolean);
      draft.benefits = { birthdayCredit: credit };
      return;
    }
    else if (field === 'minutes') draft.minutes = target.value === '' ? null : Number(target.value);
    else if (field === 'price') {
      draft.price = target.value === '' ? null : Number(String(target.value).replace(/\s/g, '').replace(/\./g, '').replace(',', '.'));
      if (classificationOf(draft) === 'plano-recorrencia' && draft.price != null) {
        const months = planOf(draft).validityMonths || 12;
        draft.plan = { ...planOf(draft), monthlyPriceCents: Math.round((draft.price * 100) / months) };
        const monthlyInput = section.querySelector(`[data-item="${CSS.escape(itemId)}"][data-field="monthlyPrice"]`); if (monthlyInput) monthlyInput.value = moneyText(draft.plan.monthlyPriceCents);
      }
    }
    else if (field === 'marginPercent') draft.marginPercent = target.value === '' ? null : Number(target.value);
    else if (field === 'otherCostsCents') draft.otherCostsCents = parseMoney(target.value);
    else if (field === 'componentQuantity' && index !== null && draft.components?.[index]) {
      const quantity = Number(target.value);
      if (Number.isInteger(quantity) && quantity >= 1 && quantity <= 1000) {
        draft.components[index].quantity = quantity;
        // Sessões do clube/pacote NÃO são sobrescritas pela soma dos
        // avulsos (28/12: 3 sessões viravam 1 ao adicionar). O resumo
        // só sugere; quem muda o campo é ela.
      }
    }
    else if (field === 'componentsDiscountPercent') {
      const percent = Number(String(target.value).replace(',', '.'));
      const totals = componentsTotals(draft);
      if (Number.isFinite(percent) && percent >= 0 && percent <= 100 && totals.avulsoCents > 0) {
        const priceCents = Math.round(totals.avulsoCents * (1 - percent / 100));
        draft.price = priceCents / 100;
        const priceInput = section.querySelector(`[data-item="${CSS.escape(itemId)}"][data-field="price"]`);
        if (priceInput) priceInput.value = moneyText(priceCents);
        if (classificationOf(draft) === 'plano-recorrencia') {
          const months = planOf(draft).validityMonths || 12;
          draft.plan = { ...planOf(draft), monthlyPriceCents: Math.round(priceCents / months) };
          const monthlyInput = section.querySelector(`[data-item="${CSS.escape(itemId)}"][data-field="monthlyPrice"]`);
          if (monthlyInput) monthlyInput.value = moneyText(draft.plan.monthlyPriceCents);
        }
      }
    }
    else if (field === 'supplyName' && index !== null) draft.insumos[index].name = target.value;
    else if (field === 'supplyQuantity' && index !== null) draft.insumos[index].quantity = target.value === '' ? 0 : Number(target.value);
    else if (field === 'supplyUnit' && index !== null) draft.insumos[index].unit = target.value;
    else if (field === 'supplyCost' && index !== null) draft.insumos[index].unitCostCents = parseUnit(target.value) ?? 0;
    else if (field?.startsWith('cadence')) setCadence(draft, field, target.value);
    else return;
    refreshCalc(itemId);
    if (field === 'supplyName') showSupplySuggestions(target);
  });
  section.addEventListener('focusout', event => {
    if (event.target.matches?.('[data-field="supplyName"], [data-new-supply="name"], [data-supply-new="name"]'))
      setTimeout(() => hideSupplySuggestions(event.target), 150);
  });
  section.addEventListener('keydown', event => {
    const input = event.target.closest?.('[data-field="supplyName"], [data-new-supply="name"], [data-supply-new="name"]');
    if (!input) return;
    if (event.key === 'Escape') hideSupplySuggestions(input);
    if (event.key === 'ArrowDown') {
      const first = input.closest('.pricing-supply-name-wrap')?.querySelector('[data-supply-suggestion]');
      if (first) { event.preventDefault(); first.focus(); }
    }
  });
  section.addEventListener('change', event => {
    const target = event.target;
    // Ao sair do campo de preço, o botão "Aplicar novo valor" aparece.
    if (['price', 'monthlyPrice'].includes(target.dataset.field)) { paint(); return; }
    if (target.matches('[data-simulator="procedure"]')) { simulatorId = target.value; section.querySelector('[data-pricing-simulator]').innerHTML = simulatorHtml(); }
    if (target.matches('[data-simulator="quantity"]')) { simulatorQty = Number(target.value) || 1; section.querySelector('[data-pricing-simulator]').innerHTML = simulatorHtml(); }
  });
  section.addEventListener('click', async event => {
    const suggestion = event.target.closest('[data-supply-suggestion]');
    if (suggestion) {
      const input = suggestion.closest('.pricing-supply-name-wrap')?.querySelector('input');
      applySupplySuggestion(input, supplySuggestions[Number(suggestion.dataset.supplySuggestion)]);
      return;
    }
    const subtab = event.target.closest('[data-pricing-subtab]');
    if (subtab) { subTab = subtab.dataset.pricingSubtab; confirmAction = null; supplyEditKey = null; supplyDeleteKey = null; paint(); return; }
    const apply = event.target.closest('[data-pricing-apply]');
    if (apply) { confirmAction = { kind: 'apply', id: apply.dataset.pricingApply }; paint(); return; }
    const toggleActive = event.target.closest('[data-pricing-toggle-active]');
    if (toggleActive) {
      const draft = drafts.get(toggleActive.dataset.pricingToggleActive);
      if (!draft) return;
      if (draft.active === false) { draft.active = true; await saveItem(draft.id, { noticeText: `"${clubPlanDisplayName(draft.name)}" reativado: volta às escolhas novas.` }); }
      else { confirmAction = { kind: 'deactivate', id: draft.id }; paint(); }
      return;
    }
    const del = event.target.closest('[data-pricing-delete]');
    if (del) { confirmAction = { kind: 'delete', id: del.dataset.pricingDelete }; paint(); return; }
    if (event.target.closest('[data-pricing-confirm-cancel]')) { confirmAction = null; paint(); return; }
    if (event.target.closest('[data-pricing-confirm-ok]') && confirmAction) {
      const { kind, id } = confirmAction;
      const draft = drafts.get(id);
      if (!draft) { confirmAction = null; paint(); return; }
      if (kind === 'apply') {
        const price = draft.price != null ? money(Math.round(Number(draft.price) * 100)) : '—';
        await saveItem(id, { noticeText: `Novo valor aplicado: ${price} vale para novos cadastros e contratações a partir de agora. Contratos antigos intactos.` });
      } else if (kind === 'deactivate') {
        draft.active = false;
        await saveItem(id, { noticeText: `"${clubPlanDisplayName(draft.name)}" desativado: some das escolhas novas, histórico intacto.` });
      } else if (kind === 'delete') await deleteItem(id);
      return;
    }
    const supplyEdit = event.target.closest('[data-supply-panel-edit]');
    if (supplyEdit) {
      const entry = panelEntries[Number(supplyEdit.dataset.supplyPanelEdit)];
      supplyEditKey = entry && supplyEditKey !== entry.key ? entry.key : null;
      supplyDeleteKey = null; paint(); return;
    }
    const supplyDelete = event.target.closest('[data-supply-panel-delete]');
    if (supplyDelete) {
      const entry = panelEntries[Number(supplyDelete.dataset.supplyPanelDelete)];
      supplyDeleteKey = entry?.key || null; supplyEditKey = null; paint(); return;
    }
    if (event.target.closest('[data-supply-panel-delete-cancel]')) { supplyDeleteKey = null; paint(); return; }
    const saveSupplyChanges = async (changed, noticeText) => {
      saving = true; notice('Salvando insumo…');
      try {
        let state = settings;
        for (const item of changed) {
          const result = await B.api('clinic-catalog-save', { id: item.id, version: item.version, requestId: crypto.randomUUID(), data: itemData(item) });
          state = result.state || state;
        }
        supplyEditKey = null; supplyDeleteKey = null;
        adoptState(state); paint(); notice(noticeText);
      } catch (error) { notice(error.message || 'Não foi possível salvar o insumo.', true); }
      finally { saving = false; }
    };
    const supplyDeleteOk = event.target.closest('[data-supply-panel-delete-ok]');
    if (supplyDeleteOk) {
      const entry = panelEntries[Number(supplyDeleteOk.dataset.supplyPanelDeleteOk)];
      if (!entry || saving) return;
      const changed = L()?.removeSupply([...drafts.values()], { name: entry.name, unit: entry.unit }) || [];
      if (!changed.length) { notice('Insumo não encontrado nos procedimentos.', true); return; }
      await saveSupplyChanges(changed, `"${entry.name}" apagado de ${changed.length} ${changed.length === 1 ? 'procedimento' : 'procedimentos'}. Preços sugeridos recalculados.`);
      return;
    }
    const supplySave = event.target.closest('[data-supply-panel-save]');
    if (supplySave) {
      const index = Number(supplySave.dataset.supplyPanelSave);
      const entry = panelEntries[index];
      const editor = section.querySelector(`[data-supply-editor="${index}"]`);
      const read = field => editor?.querySelector(`[data-supply-edit="${field}"]`)?.value ?? '';
      if (!entry || !editor) return;
      const packagePrice = parseMoney(read('packagePrice'));
      const packageQuantity = Number(String(read('packageQuantity')).replace(',', '.'));
      const byPackage = packagePrice != null && packageQuantity > 0;
      if ((read('packagePrice').trim() || read('packageQuantity').trim()) && !byPackage) { notice('Para calcular pela embalagem, informe o preço e a quantidade contida.', true); return; }
      const cost = byPackage ? null : parseUnit(read('cost'));
      if (!byPackage && cost == null) { notice('Informe o custo direto ou o preço e a quantidade da embalagem.', true); return; }
      let changed;
      try {
        changed = L()?.applySupplyEdit([...drafts.values()], {
          name: entry.name, unit: entry.unit,
          newName: read('name').trim(), newUnit: read('unit').trim(),
          unitCostCents: cost,
          packagePriceCents: byPackage ? packagePrice : null,
          packageQuantity: byPackage ? packageQuantity : null,
          packageUnit: read('packageUnit').trim(),
        }) || [];
      } catch (error) { notice(error.message, true); return; }
      if (!changed.length) { notice('Insumo não encontrado nos procedimentos.', true); return; }
      const finalCost = changed[0].insumos.find(row => row.name === read('name').trim())?.unitCostCents;
      await saveSupplyChanges(changed, `Insumo "${read('name').trim()}" salvo: ${money(finalCost)} por ${read('unit').trim() || 'unidade'}, em ${changed.length} ${changed.length === 1 ? 'procedimento' : 'procedimentos'}. Preços sugeridos recalculados.`);
      return;
    }
    if (event.target.closest('[data-supply-panel-add]')) {
      const read = name => section.querySelector(`[data-supply-new="${name}"]`)?.value ?? '';
      const name = read('name').trim(), unit = read('unit').trim() || 'un.';
      const packagePrice = parseMoney(read('packagePrice'));
      const packageQuantity = Number(String(read('packageQuantity')).replace(',', '.'));
      const byPackage = packagePrice != null && packageQuantity > 0;
      if ((read('packagePrice').trim() || read('packageQuantity').trim()) && !byPackage) { notice('Para calcular pela embalagem, informe o preço e a quantidade contida.', true); return; }
      const cost = byPackage ? L().supplyUnitCostFromPackage(packagePrice, packageQuantity) : parseUnit(read('cost'));
      const quantity = Number(read('quantity')), procedureId = read('procedure');
      const draft = drafts.get(procedureId);
      if (!name || cost == null || !(quantity > 0) || !draft) { notice('Preencha nome, custo (direto ou pela embalagem), quantidade e o procedimento do insumo novo.', true); return; }
      draft.insumos = [...(draft.insumos || []), { id: 'insumo-' + Date.now(), name, quantity, unit, unitCostCents: cost,
        ...(byPackage ? { packagePriceCents: packagePrice, packageQuantity, packageUnit: read('packageUnit').trim() } : {}) }];
      await saveItem(draft.id, { noticeText: `Insumo "${name}" adicionado a "${clubPlanDisplayName(draft.name)}" a ${money(cost)} por ${unit}. Preço sugerido recalculado.` });
      return;
    }
    const filter = event.target.closest('[data-pricing-filter]');
    if (filter) { classFilter = filter.dataset.pricingFilter; paint(); return; }
    const save = event.target.closest('[data-pricing-save]');
    if (save) { await saveItem(save.dataset.pricingSave); return; }
    if (event.target.closest('[data-basis-save]')) { await saveBasis(); return; }
    const addComponent = event.target.closest('[data-component-add]');
    if (addComponent) {
      const draft = drafts.get(addComponent.dataset.componentAdd);
      const select = section.querySelector(`[data-component-select="${CSS.escape(addComponent.dataset.componentAdd)}"]`);
      const chosen = select?.value ? drafts.get(select.value) : null;
      if (!draft || !chosen) { notice('Escolha um procedimento avulso para adicionar.', true); return; }
      if ((draft.components || []).some(row => row.catalogId === chosen.id)) { notice('Esse procedimento já está na composição; ajuste a quantidade.', true); return; }
      draft.components = [...(draft.components || []), { catalogId: chosen.id, name: chosen.name, quantity: 1, unitPriceCents: chosen.price != null ? Math.round(Number(chosen.price) * 100) : 0 }];
      paint(); refreshCalc(draft.id);
      return;
    }
    const removeComponent = event.target.closest('[data-component-remove]');
    if (removeComponent) {
      const [id, rawIndex] = removeComponent.dataset.componentRemove.split(':');
      const draft = drafts.get(id);
      if (!draft) return;
      draft.components = (draft.components || []).filter((_, i) => i !== Number(rawIndex));
      paint(); refreshCalc(id);
      return;
    }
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
      const price = Number.isFinite(priceValue) && priceValue > 0 ? Math.round(priceValue * 100) / 100 : null;
      const insumos = newSupplies.filter(supply => String(supply.name || '').trim()).map(supply => ({ name: String(supply.name).trim(), quantity: Number(supply.quantity) || 0, unit: String(supply.unit || '').trim() || 'un.', unitCostCents: Math.round((Number(supply.unitCost) || 0) * 100) }));
      const id = 'proc-' + name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) + '-' + Date.now().toString(36);
      saving = true; notice('Criando procedimento…');
      try {
        const classification = section.querySelector('[data-pricing-new-classification]')?.value || 'avulso';
        const sessionsValue = Number(section.querySelector('[data-pricing-new-sessions]')?.value);
        const sessions = classification === 'avulso' ? null : (Number.isInteger(sessionsValue) && sessionsValue >= 1 ? sessionsValue : null);
        if (classification === 'pacote' && !sessions) { notice('Informe o número de sessões do pacote.', true); return; }
        const result = await B.api('clinic-catalog-save', { id, version: 0, requestId: crypto.randomUUID(), data: { name, type: L()?.typeForClassification?.(classification) || 'procedure', classification, procedureKey: key, price, sessions, clubKind: classification === 'plano-recorrencia' ? 'other' : null, description: '', active: true, minutes, marginPercent, otherCostsCents: null, insumos, cadencia: null } });
        adoptState(result.state || settings);
        newSupplies = []; openId = id;
        paint(); notice('Item criado. Preencha sessões, tempo, margem e insumos.');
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
    refresh() { if (active && !hasUnsavedChanges()) return load(true); return Promise.resolve(); },
    canRefresh() { return !saving && !hasUnsavedChanges(); },
    hasUnsavedChanges,
    invalidate() { stale = true; },
    clear() { settings = null; basisDraft = null; drafts = new Map(); stale = true; section.replaceChildren(); },
  };
} };
